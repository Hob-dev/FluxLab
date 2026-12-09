"""Direct constitutive CPU FEM, loaded only by the optional isolated worker.

Geometry, curved meshes and Kelvin open-boundary mapping are provided by the
version-pinned material-response Model. Unlike its log-chi projection iteration,
this formulation evaluates the B-H response directly from the potential gradient
at the quadrature points of the nonlinear residual and its Jacobian.

Current-free models only. No altered source material data or force fitting.
"""
from __future__ import annotations

from time import perf_counter, process_time
import numpy as np
import ngsolve as ng
import magpylib as magpy
import magpylib_material_response as response
from magpylib_material_response.fem._solve import FemSolution, Model
from magpylib_material_response.fem._geometry import parts_of, solid, _corners


def analytical_field(sources, field, points, pair_limit=250_000):
    """Bound triangle/observer temporary arrays without changing field math."""
    points = np.asarray(points, dtype=float).reshape(-1, 3)
    cost = sum(len(source.faces) if isinstance(source, magpy.magnet.TriangularMesh) else 1 for source in sources)
    result = np.zeros_like(points)
    if not cost:
        return result
    chunk = max(1, pair_limit//cost)
    getter = {"B": magpy.getB, "H": magpy.getH, "J": magpy.getJ, "M": magpy.getM}[field]
    for start in range(0, len(points), chunk):
        result[start:start+chunk] = np.asarray(getter(sources, points[start:start+chunk], sumup=True)).reshape(-1, 3)
    return result


def volume_quadrature_audit(solved):
    """Check every volume quadrature site, not only coarse centroid probes."""
    if hasattr(solved, "volume_diagnostics"):
        return solved.volume_diagnostics()
    if not hasattr(solved, "_model"):
        return []
    model = solved._model
    j_cf = model.polarization(solved._gf, solved._lift, solved._chi)
    h_cf = ng.CF(tuple(model.B_ext))-ng.grad(solved._gf) if solved._lift is None else -ng.grad(solved._gf)-ng.grad(solved._lift)
    rule = ng.IntegrationRule(ng.ET.TET, 2*solved.order+2)
    result = []
    for i, part in enumerate(model.parts):
        region = model.mesh.Materials(f"part{i}")
        mapped = model.mesh.MapToAllElements({ng.ET.TET: rule}, region)
        h = np.linalg.norm(np.asarray(h_cf(mapped)).reshape(-1,3), axis=1)/magpy.mu_0
        j = np.linalg.norm(np.asarray(j_cf(mapped)).reshape(-1,3), axis=1)
        where = int(np.argmax(h))
        coordinates = np.asarray(ng.CF((ng.x,ng.y,ng.z))(mapped)).reshape(-1,3)
        residual = np.abs(j-part.curve.polarization(h)) if part.curve is not None else np.zeros_like(h)
        result.append({"part_index": i, "sample_count": len(h), "maximum_h_am": float(h.max(initial=0)),
            "maximum_j_t": float(j.max(initial=0)), "curve_last_h_am": float(part.curve.H_last) if part.curve is not None else None,
            "outside_curve_fraction": float(np.mean(h > part.curve.H_last)) if part.curve is not None else 0.,
            "constitutive_residual_max_t": float(residual.max(initial=0)),
            "constitutive_residual_p95_t": float(np.quantile(residual, .95)),
            "maximum_h_position_mm": ((coordinates[where]*model.length+model.center)*1000).tolist()})
    return result


class AnalyticalSolution(magpy.Collection):
    """Exactly preserve the no-induced-response path, without meshing air."""

    def __init__(self, collection, permanent_sources):
        sources = collection.sources_all if hasattr(collection, "sources_all") else [collection]
        super().__init__(*(source.copy() for source in [*sources, *(permanent_sources or [])]))
        self.solved_by = "analytical_no_induced_response"
        self.ndof = self.elements = 0
        self.seconds = {"mesh": 0., "assemble": 0., "solve": 0.}
        self.nonlinear_residuals = [0.]
        self.nonlinear_converged = True


class AppliedMagnetModel(Model):
    """Mesh only soft matter; evaluate disjoint permanent sources analytically.

    The existing total/reduced scalar-potential interface projection is also
    valid for current-free permanent sources outside the soft regions. No fake
    current objects or modifications of the dependency are used.
    """

    def __init__(self, collection, permanent_sources, **kwargs):
        self.permanent_sources = tuple(permanent_sources)
        super().__init__(collection, **kwargs)
        if self.currents:
            raise ValueError("Applied-magnet FEM does not support current sources")
        self.check_permanent_clearance()

    def check_permanent_clearance(self):
        """The applied field has no sources inside steel: reject intersections."""
        for source in self.permanent_sources:
            corners = _corners(source)
            lower, upper = corners.min(axis=0), corners.max(axis=0)
            magnet_shape = None
            for part in self.parts:
                if np.any(upper <= part.bounds[0]) or np.any(part.bounds[1] <= lower):
                    continue
                if magnet_shape is None:
                    magnet_shape = solid(source, self.center, self.length)
                soft_shape = solid(part.source, self.center, self.length)
                intersection = (magnet_shape*soft_shape).mass
                if intersection > 1e-9*min(magnet_shape.mass, soft_shape.mass):
                    raise ValueError("Permanent magnet intersects soft matter; the prescribed geometry is not a valid disjoint magnetic model")

    def applied(self, scaled_points):
        points = np.asarray(scaled_points) * self.length + self.center
        result = np.tile(self.B_ext, (len(points), 1))
        if self.permanent_sources:
            result += analytical_field(self.permanent_sources, "B", points)
        return result


class AppliedMagnetSolution(FemSolution):
    """Full field: FEM in soft matter, analytical magnets plus correction in air."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._permanent_sources = tuple(source.copy() for source in self._model.permanent_sources)
        self.moment += sum((np.asarray(source.dipole_moment) for source in self._permanent_sources), start=np.zeros(3))

    def _field(self, field, observers):
        result = super()._field(field, observers)
        model = self._model
        scaled = (observers - model.center) / model.length
        air = np.linalg.norm(scaled, axis=1) >= model.radius
        inside = ~air
        if inside.any():
            air[inside] = model.in_air(model.locate(scaled[inside], np.zeros(3)))
        # H inside a permanent magnet is not B/mu0. Ask Magpylib for the
        # requested quantity instead of applying an air-only conversion there.
        if air.any() and self._permanent_sources:
            result[air] += analytical_field(self._permanent_sources, field, observers[air])
        return result


def _curve_coefficient(part, field, cache):
    magnitude = ng.sqrt(ng.InnerProduct(field, field) + 1e-30)
    key = id(part.curve)
    if key not in cache:
        last = float(response.fem._solve.MU0 * part.curve.H_last)
        samples = np.r_[0., np.geomspace(last * 1e-9, last, 6000)]
        chi = part.curve.chi(samples)
        cache[key] = (ng.BSpline(2, [0., *samples], [float(c) for c in chi]), last, float(part.curve.J_last))
    spline, last, last_j = cache[key]
    # This is BHCurve's documented constant-J tail, evaluated DURING the
    # nonlinear solve, never a post-solve clamp. Always audit/report source-data
    # extrapolation; strict validation must reject it rather than claim coverage.
    return ng.IfPos(magnitude - last, last_j / magnitude, spline(magnitude))


def solve_energy(collection, order=3, *, maxh=None, edge_layers=3, observers=None,
                 observer_maxh=None, solver_tol=1e-9, max_iter=5000,
                 nonlinear_tol=1e-8, max_newton=50, progress=None,
                 permanent_sources=None, prepared_model=None, initial_solution=None,
                 max_dofs=2_000_000, linear_method="cg"):
    if response.__version__ != "0.13.0":
        raise RuntimeError("Energy FEM geometry adapter is guarded to material-response 0.13.0")
    if not 0 < nonlinear_tol < 1 or max_newton < 1:
        raise ValueError("Invalid nonlinear convergence controls")
    if linear_method not in ("cg", "sparsecholesky"):
        raise ValueError("Unknown CPU linear solver")
    parts, _, currents = parts_of(collection)
    if any(not np.allclose(part.chi, part.chi.T, rtol=0, atol=1e-12) for part in parts):
        raise ValueError("The energy formulation requires symmetric susceptibility tensors")
    if not currents and all(part.curve is None and not np.any(part.chi) for part in parts):
        return AnalyticalSolution(collection, permanent_sources)
    options = dict(maxh=maxh, edge_layers=edge_layers, observers=observers, observer_maxh=observer_maxh)
    if prepared_model is not None:
        if not isinstance(prepared_model, AppliedMagnetModel) or permanent_sources is None:
            raise ValueError("Mesh reuse requires an applied-magnet model and explicit sources")
        model = prepared_model
        model.permanent_sources = tuple(permanent_sources)
        model.check_permanent_clearance()
    else:
        model = Model(collection, **options) if permanent_sources is None else AppliedMagnetModel(collection, permanent_sources, **options)
    if model.currents:
        raise ValueError("The direct energy formulation currently supports current-free magnetostatics only")
    started = perf_counter()
    cpu_started = process_time()
    model.curve(order)
    mesh = model.mesh
    fes = ng.Periodic(ng.H1(mesh, order=order))
    if fes.ndof > max_dofs:
        raise ValueError(f"CPU FEM needs {fes.ndof:,} degrees of freedom; safe limit is {max_dofs:,}. Simplify the soft geometry.")
    u, v = fes.TnT()
    potential = ng.GridFunction(fes)
    if progress:
        progress({"stage": "mesh_ready", "elements": mesh.ne, "dofs": fes.ndof, "seconds": perf_counter()-started})
    applied = ng.CF(tuple(model.B_ext))
    cache = {}
    lift = None
    flux = surface_measure = None
    if permanent_sources is not None:
        flux, surface_measure, lift = model._two_potentials(order, solver_tol, max_iter)

    def coefficients(value):
        field = applied - ng.grad(value) if lift is None else -ng.grad(value)-ng.grad(lift)
        mu, source = {}, {}
        for i, part in enumerate(model.parts):
            if part.curve is None:
                susceptibility = ng.CF(tuple(part.chi.ravel()), dims=(3, 3))
            else:
                susceptibility = _curve_coefficient(part, field, cache) * ng.Id(3)
            mu[f"part{i}"] = ng.Id(3) + susceptibility
            source[f"part{i}"] = (susceptibility * applied if lift is None else ng.CF((0, 0, 0))) + ng.CF(tuple(part.polarization))
        return mesh.MaterialCF(mu, default=ng.Id(3)), mesh.MaterialCF(source, default=ng.CF((0, 0, 0)))

    # Start from the true initial-slope linear problem, not a zero/invalid
    # susceptibility. The nonlinear iteration remains checked independently.
    initial_mu, initial_source = model.coefficients(None)
    mu_cf = mesh.MaterialCF(initial_mu, default=ng.Id(3))
    src_cf = mesh.MaterialCF(initial_source, default=ng.CF((0, 0, 0)))
    initial = ng.BilinearForm(fes, condense=True, symmetric=linear_method == "sparsecholesky")
    initial += (mu_cf * ng.grad(u)) * ng.grad(v) * ng.dx
    initial += u*v/model.radius * ng.ds("gammak")
    initial_rhs = ng.LinearForm(fes)
    initial_rhs += src_cf * ng.grad(v) * ng.dx
    if lift is not None:
        permanent = mesh.MaterialCF({f"part{i}": ng.CF(tuple(part.polarization)) for i, part in enumerate(model.parts)}, default=ng.CF((0, 0, 0)))
        # Replace the uniform-source RHS with the total-potential lift and
        # analytical surface flux. The lift is zero in air.
        initial_rhs = ng.LinearForm(fes)
        initial_rhs += (permanent-mu_cf*ng.grad(lift)) * ng.grad(v) * ng.dx(definedon=model._magnets())
        initial_rhs += -flux*v*surface_measure
    initial_pre = ng.Preconditioner(initial, "bddc") if linear_method == "cg" else None
    work = potential.vec.CreateVector()
    assemble_seconds = linear_seconds = 0.

    def linear_step(form, preconditioner, rhs, output):
        nonlocal linear_seconds
        before = perf_counter()
        condensed = rhs.CreateVector()
        condensed.data = rhs + form.harmonic_extension_trans * rhs
        if linear_method == "sparsecholesky":
            free = fes.FreeDofs(coupling=True)
            inverse = form.mat.Inverse(freedofs=free, inverse="sparsecholesky")
            output.data = inverse*condensed
            check = condensed.CreateVector()
            check.data = ng.Projector(free, True)*(condensed-form.mat*output)
            scale = condensed.CreateVector()
            scale.data = ng.Projector(free, True)*condensed
            if ng.Norm(check) > max(1e-14, solver_tol*ng.Norm(scale)):
                raise RuntimeError("CPU sparse-Cholesky residual failed")
            iterations = 1
        else:
            cg = ng.CGSolver(form.mat, preconditioner.mat, tol=solver_tol, maxiter=max_iter)
            output.data = cg * condensed
            if cg.residuals and not cg.residuals[-1] <= solver_tol * cg.residuals[0]:
                raise RuntimeError("Energy FEM inner linear residual failed")
            iterations = int(cg.iterations)
        output.data += form.harmonic_extension * output
        output.data += form.inner_solve * condensed
        linear_seconds += perf_counter()-before
        return iterations

    with ng.TaskManager():
        if initial_solution is None:
            before = perf_counter()
            initial.Assemble()
            initial_rhs.Assemble()
            assemble_seconds += perf_counter()-before
            linear_step(initial, initial_pre, initial_rhs.vec, potential.vec)
        else:
            if initial_solution._model is not model or initial_solution.order != order or len(initial_solution._gf.vec) != len(potential.vec):
                raise ValueError("Warm start must use the exact same FEM mesh and polynomial order")
            potential.vec.data = initial_solution._gf.vec
    mu, source = coefficients(u)
    equation = ng.BilinearForm(fes, condense=True, symmetric=linear_method == "sparsecholesky")
    integrand = (mu * ng.grad(u) - source) * ng.grad(v)
    equation += integrand * ng.dx(bonus_intorder=4)
    if lift is not None:
        equation += (mu*ng.grad(lift))*ng.grad(v)*ng.dx(definedon=model._magnets(), bonus_intorder=4)
        equation += flux*v*surface_measure
    equation += u*v/model.radius * ng.ds("gammak")
    preconditioner = ng.Preconditioner(equation, "bddc") if linear_method == "cg" else None
    residual = potential.vec.CreateVector()
    candidate_residual = potential.vec.CreateVector()
    old = potential.vec.CreateVector()
    projector = ng.Projector(fes.FreeDofs(), True)
    history = []
    converged = False
    with ng.TaskManager():
        for iteration in range(max_newton):
            equation.Apply(potential.vec, residual)
            residual.data = projector * residual
            norm = float(ng.Norm(residual))
            history.append(norm)
            if progress:
                progress({"iteration": iteration, "residual": norm, "seconds": perf_counter()-started})
            if not np.isfinite(norm):
                raise RuntimeError("Nonfinite direct constitutive residual")
            if norm <= max(1e-14, history[0] * nonlinear_tol):
                converged = True
                break
            before = perf_counter()
            equation.AssembleLinearization(potential.vec)
            assemble_seconds += perf_counter()-before
            if progress:
                progress({"stage": "jacobian", "iteration": iteration, "assembly_seconds": perf_counter()-before})
            before = perf_counter()
            count = linear_step(equation, preconditioner, residual, work)
            if progress:
                progress({"stage": "linear_solve", "iteration": iteration, "iterations": count, "linear_seconds": perf_counter()-before})
            old.data = potential.vec
            accepted = False
            for exponent in range(20):
                scale = 2.**(-exponent)
                potential.vec.data = old - scale * work
                equation.Apply(potential.vec, candidate_residual)
                candidate_residual.data = projector * candidate_residual
                trial_norm = float(ng.Norm(candidate_residual))
                if np.isfinite(trial_norm) and trial_norm < norm * (1-1e-4*scale):
                    accepted = True
                    break
            if not accepted:
                potential.vec.data = old
                raise RuntimeError("Direct constitutive Newton line search failed")
    if not converged:
        raise RuntimeError("Direct constitutive Newton iteration did not converge")
    field = applied-ng.grad(potential) if lift is None else -ng.grad(potential)-ng.grad(lift)
    pointwise_chi = mesh.MaterialCF({f"part{i}": _curve_coefficient(part, field, cache)
        for i, part in enumerate(model.parts) if part.curve is not None}, default=0.)
    result_type = FemSolution if lift is None else AppliedMagnetSolution
    solved = result_type(model, order, potential, fes.ndof,
        {"mesh": 0. if prepared_model is not None else model.mesh_seconds, "assemble": assemble_seconds,
         "solve": linear_seconds, "nonlinear_total": perf_counter()-started, "cpu": process_time()-cpu_started}, chi=pointwise_chi, lift=lift)
    solved.solved_by = "direct_constitutive_energy_fem"
    solved.nonlinear_residuals = history
    solved.nonlinear_converged = converged
    solved.warm_started = initial_solution is not None
    solved.linear_method = linear_method
    return solved
