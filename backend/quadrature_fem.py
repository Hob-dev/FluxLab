"""CPU Newton FEM with constitutive values at matching integration sites.

No spatial susceptibility projection: the residual and exact differential
tensor use the actual potential gradient at every volume quadrature point.
No native code compilation or GPU runtime. Private dependency adapter remains
guarded to material-response 0.13.0 by the shared model construction.
"""
from time import perf_counter, process_time
from copy import deepcopy
import magpylib as magpy
import magpylib_material_response as response
import ngsolve as ng
import numpy as np
from ngsolve.comp import IntegrationRuleSpace

from backend.nonlinear_fem import AppliedMagnetModel, AppliedMagnetSolution, AnalyticalSolution
from magpylib_material_response.fem._geometry import parts_of
from backend.fem_optimizations import MaterialBatches, inner_forcing, operator_consistency_error


def constitutive(part, q, return_tangent=True):
    """J(q), dJ/dq for q=mu0 H in T, including fixed polarization."""
    if part.curve is None:
        return q@part.chi.T+part.polarization, np.broadcast_to(part.chi, (len(q),3,3)).copy() if return_tangent else None
    curve = part.curve
    magnitude = np.linalg.norm(q, axis=1)
    h = magnitude/magpy.mu_0
    j = curve.polarization(h)
    safe = np.where(magnitude > 1e-20, magnitude, 1.)
    secant = np.where(magnitude > 1e-20, j/safe, curve.chi0)
    if not return_tangent:
        return secant[:,None]*q+part.polarization, None
    slope = curve._J(np.minimum(h, curve.H_last), 1)/magpy.mu_0
    slope[h >= curve.H_last] = 0.
    direction = q/safe[:,None]
    tangent = secant[:,None,None]*np.eye(3)+(slope-secant)[:,None,None]*direction[:,:,None]*direction[:,None,:]
    return secant[:,None]*q+part.polarization, tangent


def constitutive_energy(part, q, primitive=None):
    """Convex potential whose exact q derivative is the same J(q) above."""
    if part.curve is None:
        return .5*np.einsum("ni,ij,nj->n", q, part.chi, q)+q@part.polarization
    curve = part.curve
    h = np.linalg.norm(q, axis=1)/magpy.mu_0
    primitive = curve._J.antiderivative() if primitive is None else primitive
    value = primitive(np.minimum(h, curve.H_last))-primitive(0.)
    value += curve.J_last*np.maximum(h-curve.H_last,0.)
    return magpy.mu_0*value+q@part.polarization


class QuadratureSolution(AppliedMagnetSolution):
    def __deepcopy__(self, memo):
        shared = ("_model", "_gf", "_lift", "_chi", "_baseline_form", "_baseline_pre")
        new = type(self).__new__(type(self))
        memo[id(self)] = new
        for name, value in self.__dict__.items():
            new.__dict__[name] = value if name in shared else deepcopy(value, memo)
        return new

    def _field(self, field, observers):
        result = super()._field(field, observers)
        model = self._model
        scaled = (observers-model.center)/model.length
        inside = np.linalg.norm(scaled, axis=1) < model.radius
        if not inside.any():
            return result
        selected = np.flatnonzero(inside)
        mapped = model.locate(scaled[inside], np.zeros(3))
        owners = np.asarray(model.mesh.MaterialCF({f"part{i}": i for i in range(len(model.parts))}, default=-1)(mapped)).ravel().astype(int)
        q_cf = -ng.grad(self._gf)-ng.grad(self._lift)
        q = np.asarray(q_cf(mapped)).reshape(-1,3)
        for i, part in enumerate(model.parts):
            mask = owners == i
            if not mask.any():
                continue
            j, _ = constitutive(part, q[mask], return_tangent=False)
            value = q[mask]-model.B_ext+model.B_shown
            if field == "B":
                value = value+j
            elif field == "J":
                value = j
            elif field == "M":
                value = j/magpy.mu_0
            elif field == "H":
                value = value/magpy.mu_0
            result[selected[mask]] = value
        return result

    def volume_diagnostics(self):
        if hasattr(self, "_volume_diagnostics_cache"):
            return self._volume_diagnostics_cache
        model = self._model
        rows = []
        q_cf = -ng.grad(self._gf)-ng.grad(self._lift)
        for i, part in enumerate(model.parts):
            region = model.mesh.Materials(f"part{i}")
            space = IntegrationRuleSpace(model.mesh, order=2*self.order+4, definedon=region)
            rules = space.GetIntegrationRules()
            mapped = model.mesh.MapToAllElements(rules, region)
            q = np.asarray(q_cf(mapped)).reshape(-1,3)
            j, _ = constitutive(part, q, return_tangent=False)
            h = np.linalg.norm(q, axis=1)/magpy.mu_0
            norm_j = np.linalg.norm(j, axis=1)
            measure = ng.dx(definedon=region, intrules=rules)
            values = ng.GridFunction(space)
            values.vec.FV().NumPy()[:] = norm_j
            volume = float(ng.Integrate(ng.CF(1)*measure, model.mesh))
            mean = float(ng.Integrate(values*measure, model.mesh)/volume)
            coverage = h > part.curve.H_last if part.curve is not None else np.zeros(len(h), dtype=bool)
            if part.curve is not None:
                expected = part.curve.polarization(h)
                residual = np.abs(np.linalg.norm(j-part.polarization, axis=1)-expected)
            else:
                residual = np.linalg.norm(j-(q@part.chi.T+part.polarization), axis=1)
            values.vec.FV().NumPy()[:] = coverage
            volume_outside = float(ng.Integrate(values*measure, model.mesh)/volume)
            coordinates = np.asarray(ng.CF((ng.x,ng.y,ng.z))(mapped)).reshape(-1,3)
            worst = int(np.argmax(h))
            rows.append({"part_index": i, "sample_count": len(h), "maximum_h_am": float(h.max(initial=0)),
                "maximum_j_t": float(norm_j.max(initial=0)), "mean_j_t": mean,
                "volume_mm3": volume*model.length**3*1e9,
                "curve_last_h_am": float(part.curve.H_last) if part.curve is not None else None,
                "outside_curve_fraction": float(np.mean(coverage)), "outside_curve_volume_fraction": volume_outside,
                "quadrature_order": 2*self.order+4,
                "constitutive_residual_max_t": float(residual.max(initial=0)), "constitutive_residual_p95_t": float(np.quantile(residual, .95)),
                "constitutive_check_basis": "same exact J(H) law as residual; agreement by construction, not independent validation",
                "maximum_h_position_mm": ((coordinates[worst]*model.length+model.center)*1000).tolist()})
        self._volume_diagnostics_cache = rows
        return rows


def solve_quadrature(collection, order=3, *, maxh=None, edge_layers=3, observers=None,
                     observer_maxh=None, solver_tol=1e-9, max_iter=5000,
                     nonlinear_tol=1e-8, max_newton=50, progress=None,
                     permanent_sources=(), prepared_model=None, initial_solution=None, max_dofs=2_000_000,
                     preconditioner_mode="cell_tangent", line_search="energy", check_jacobian=False,
                     static_condensation=True, compensate_lift=True,
                     optimize_material=False, adaptive_inner=False, solution_transfer=False,
                     material_batch_size=65536, transfer_method="interpolate", guard_transfer=True,
                     maximum_forcing=.01):
    if response.__version__ != "0.13.0":
        raise RuntimeError("Quadrature FEM adapter requires material-response 0.13.0")
    if not 0 < nonlinear_tol < 1 or max_newton < 1 or order < 1 or int(order) != order:
        raise ValueError("Invalid quadrature FEM convergence controls")
    if preconditioner_mode not in ("cell_tangent", "frozen"):
        raise ValueError("Unknown quadrature preconditioner")
    if line_search not in ("energy", "residual"):
        raise ValueError("Unknown quadrature line search")
    if transfer_method not in ("h1", "interpolate"):
        raise ValueError("Unknown solution transfer method")
    if not solver_tol <= maximum_forcing <= .5:
        raise ValueError("Invalid inexact Newton forcing bound")
    parts, _, currents = parts_of(collection)
    if currents:
        raise ValueError("Current-free magnetostatics only")
    if any(not np.allclose(part.chi, part.chi.T, rtol=0, atol=1e-12)
           or np.linalg.eigvalsh(part.chi).min() < -1e-12 for part in parts):
        raise ValueError("Quadrature FEM requires symmetric nonnegative susceptibility")
    if all(part.curve is None and not np.any(part.chi) for part in parts):
        return AnalyticalSolution(collection, permanent_sources)
    adaptive_requested = adaptive_inner
    # A purely linear constitutive law has a constant Jacobian: intentionally
    # inexact corrections only create avoidable extra outer assemblies.
    adaptive_inner = adaptive_inner and any(part.curve is not None for part in parts)
    if prepared_model is None:
        model = AppliedMagnetModel(collection, permanent_sources, maxh=maxh, edge_layers=edge_layers,
            observers=observers, observer_maxh=observer_maxh)
    else:
        model = prepared_model
        model.permanent_sources = tuple(permanent_sources)
        model.check_permanent_clearance()
    started, cpu_started = perf_counter(), process_time()
    model.curve(order)
    mesh = model.mesh
    fes = ng.Periodic(ng.H1(mesh, order=order))
    if fes.ndof > max_dofs:
        raise ValueError(f"CPU FEM needs {fes.ndof:,} DOFs; limit is {max_dofs:,}")
    if progress:
        progress({"stage": "mesh_ready", "elements": mesh.ne, "dofs": fes.ndof})
    u, v = fes.TnT()
    potential = ng.GridFunction(fes)
    flux, surface_measure, lift = model._two_potentials(order, solver_tol, max_iter)
    region = model._magnets()
    space = IntegrationRuleSpace(mesh, order=2*order+4, definedon=region)
    rules = space.GetIntegrationRules()
    measure = ng.dx(definedon=region, intrules=rules)
    mapped = mesh.MapToAllElements(rules, region)
    owners = np.asarray(mesh.MaterialCF({f"part{i}": i for i in range(len(model.parts))}, default=-1)(mapped)).ravel().astype(
        np.int16 if optimize_material else int)
    q_cf = -ng.grad(potential)-ng.grad(lift)
    j_components = [ng.GridFunction(space) for _ in range(3)]
    tensor_components = [ng.GridFunction(space) for _ in range(9)]
    j_cf = ng.CF(tuple(j_components))
    tensor_cf = ng.CF(tuple(tensor_components), dims=(3,3))
    laplace = ng.BilinearForm(fes)
    laplace += ng.grad(u)*ng.grad(v)*ng.dx+u*v/model.radius*ng.ds("gammak")
    rhs = ng.LinearForm(fes)
    rhs += (j_cf-ng.grad(lift))*ng.grad(v)*measure-flux*v*surface_measure
    fixed_rhs = ng.LinearForm(fes)
    fixed_rhs += -ng.grad(lift)*ng.grad(v)*measure-flux*v*surface_measure
    energy_values = ng.GridFunction(space)
    tangent = ng.BilinearForm(fes, condense=static_condensation)
    tangent += ng.grad(u)*ng.grad(v)*ng.dx+u*v/model.radius*ng.ds("gammak")
    # Pinned NGSolve's SIMD matrix assembly does not agree with scalar Apply
    # for this integration-site tensor (FL-FEM-IR-SIMD-001). Scalar integration
    # preserves the exact same rule/law and is guarded by a full-step residual.
    material_tangent = ng.SymbolicBFI((tensor_cf*ng.grad(u))*ng.grad(v), definedon=region, simd_evaluate=False)
    for element_type, rule in rules.items():
        material_tangent.SetIntegrationRule(element_type,rule)
    tangent += material_tangent
    # Only the PRECONDITIONER uses cell-average differential tensors. The
    # residual and Jacobian above retain every integration-point value. Positive
    # weighted averages preserve SPD, avoiding the IR-space/BDDC native assembly
    # incompatibility without changing the solved constitutive equations.
    if preconditioner_mode == "cell_tangent":
        cell_space = ng.L2(mesh, order=0)
        cell_dofs = np.array([cell_space.GetDofNrs(element)[0] for element in mesh.Elements()])
        volumes = np.asarray(ng.Integrate(ng.CF(1)*measure, mesh, element_wise=True))
        cell_components = [ng.GridFunction(cell_space) for _ in range(9)]
        cell_tensor = ng.CF(tuple(cell_components), dims=(3,3))
        pre_form = ng.BilinearForm(fes, condense=static_condensation)
        pre_form += ((ng.Id(3)+cell_tensor)*ng.grad(u))*ng.grad(v)*ng.dx+u*v/model.radius*ng.ds("gammak")
        current_pre = ng.Preconditioner(pre_form, "bddc")
    projector = ng.Projector(fes.FreeDofs(), True)
    work = potential.vec.CreateVector()
    old = potential.vec.CreateVector()
    residual = potential.vec.CreateVector()
    assembly_seconds = linear_seconds = 0.
    jacobian_relative_error = None
    batches = MaterialBatches(model.parts, q_cf, mapped, owners, j_components,
        tensor_components, energy_values, constitutive, constitutive_energy,
        material_batch_size) if optimize_material else None
    assembled_action = potential.vec.CreateVector()
    coupling_projector = ng.Projector(fes.FreeDofs(coupling=True), True)
    linear_iterations, inner_tolerances, operator_errors = [], [], []
    transferred = False
    transfer_seconds = 0.
    transfer_residual = cold_residual = None
    transfer_energy = cold_energy = None
    cross_mesh = initial_solution is not None and (initial_solution._model is not model or initial_solution.order != order)
    transfer_pre = ng.Preconditioner(laplace,"bddc") if cross_mesh and solution_transfer and transfer_method == "h1" else None

    def update_material(tensor=False):
        if batches is not None:
            batches.update(tensor)
            return
        q = np.asarray(q_cf(mapped)).reshape(-1,3)
        j = np.zeros_like(q)
        derivative = np.zeros((len(q),3,3)) if tensor else None
        for i, part in enumerate(model.parts):
            mask = owners == i
            values, diff = constitutive(part, q[mask], return_tangent=tensor)
            j[mask] = values
            if tensor:
                derivative[mask] = diff
        for k, component in enumerate(j_components):
            component.vec.FV().NumPy()[:] = j[:,k]
        if tensor:
            for k, component in enumerate(tensor_components):
                component.vec.FV().NumPy()[:] = derivative.reshape(-1,9)[:,k]

    def residual_norm():
        update_material()
        rhs.Assemble()
        residual.data = projector*(laplace.mat*potential.vec-rhs.vec)
        return float(ng.Norm(residual))

    def energy_value():
        if batches is not None:
            batches.update_energy()
            return float(.5*ng.InnerProduct(potential.vec,laplace.mat*potential.vec)
                -ng.InnerProduct(potential.vec,fixed_rhs.vec)+ng.Integrate(energy_values*measure,mesh))
        q = np.asarray(q_cf(mapped)).reshape(-1,3)
        values = np.zeros(len(q))
        for i, part in enumerate(model.parts):
            mask = owners == i
            values[mask] = constitutive_energy(part, q[mask])
        energy_values.vec.FV().NumPy()[:] = values
        return float(.5*ng.InnerProduct(potential.vec,laplace.mat*potential.vec)
            -ng.InnerProduct(potential.vec,fixed_rhs.vec)+ng.Integrate(energy_values*measure,mesh))

    def linear_step(form, pre, right, target, tolerance=solver_tol):
        nonlocal linear_seconds
        before = perf_counter()
        condensed = right.CreateVector()
        condensed.data = right+form.harmonic_extension_trans*right if static_condensation else right
        cg = ng.CGSolver(form.mat, pre.mat, tol=tolerance, maxiter=max_iter)
        target.data = cg*condensed
        if static_condensation:
            target.data += form.harmonic_extension*target
            target.data += form.inner_solve*condensed
        if cg.residuals and cg.residuals[-1] > tolerance*cg.residuals[0]:
            raise RuntimeError("Quadrature FEM linear residual failed")
        if static_condensation:
            # Reconstruct the full assembled action from the Schur residual.
            # Interior equations are satisfied by harmonic/inner recovery.
            assembled_action.data = right+coupling_projector*(form.mat*target-condensed)
        else:
            assembled_action.data = projector*(form.mat*target)
        linear_seconds += perf_counter()-before
        return int(cg.iterations)

    def cold_start():
        mu, _ = model.coefficients(None)
        mu_cf = mesh.MaterialCF(mu, default=ng.Id(3))
        initial = ng.BilinearForm(fes, condense=static_condensation)
        initial += (mu_cf*ng.grad(u))*ng.grad(v)*ng.dx+u*v/model.radius*ng.ds("gammak")
        initial_rhs = ng.LinearForm(fes)
        remanent = mesh.MaterialCF({f"part{i}": ng.CF(tuple(p.polarization)) for i,p in enumerate(model.parts)}, default=ng.CF((0,0,0)))
        initial_rhs += (remanent-mu_cf*ng.grad(lift))*ng.grad(v)*ng.dx(definedon=region)-flux*v*surface_measure
        initial_pre = ng.Preconditioner(initial, "bddc")
        initial.Assemble()
        initial_rhs.Assemble()
        linear_step(initial, initial_pre, initial_rhs.vec, potential.vec)
        if batches:
            batches.invalidate()
        return initial, initial_pre

    with ng.TaskManager():
        laplace.Assemble()
        fixed_rhs.Assemble()
        if initial_solution is not None:
            if initial_solution._model is not model or initial_solution.order != order:
                if not solution_transfer:
                    raise ValueError("Warm start requires the identical mesh/order")
                previous = initial_solution._model
                if (not np.allclose(previous.center, model.center, atol=1e-14, rtol=0)
                    or not np.isclose(previous.length, model.length, atol=1e-14, rtol=0)
                    or not np.isclose(previous.radius, model.radius, atol=1e-14, rtol=0)):
                    raise ValueError("Solution transfer requires the same physical coordinate frame")
                before = perf_counter()
                if transfer_method == "h1":
                    # Energy projection avoids the artificial interface
                    # gradients introduced by unrelated-mesh nodal averaging.
                    target = ng.LinearForm(fes)
                    target += ng.grad(initial_solution._gf)*ng.grad(v)*ng.dx
                    target += initial_solution._gf*v/model.radius*ng.ds("gammak")
                    target.Assemble()
                    projection = ng.CGSolver(laplace.mat,transfer_pre.mat,tol=solver_tol,maxiter=max_iter)
                    potential.vec.data = projection*target.vec
                    if projection.residuals and projection.residuals[-1] > solver_tol*projection.residuals[0]:
                        raise RuntimeError("H1 transfer projection failed")
                else:
                    potential.Set(initial_solution._gf, use_simd=False)
                transfer_seconds += perf_counter()-before
                transferred = True
            else:
                potential.vec.data = initial_solution._gf.vec
            if compensate_lift:
                # The soft-region unknown is total potential MINUS the current
                # applied-field boundary lift. Copying old coefficients alone
                # changes the represented material H abruptly when that lift
                # changes. Preserve the old material field as the initial guess;
                # the shared boundary DOFs provide its continuous air extension.
                correction = ng.GridFunction(fes)
                if transferred:
                    # In steel, transfer TOTAL potential together. Separately
                    # projecting the reduced unknown and its boundary-only lift
                    # onto unrelated meshes destroys their cancellation. Set
                    # material DOFs (including shared interface DOFs) from the
                    # combined field, preserving the air's reduced potential.
                    correction.Set(initial_solution._gf+initial_solution._lift-lift,
                        definedon=region,use_simd=False)
                    material_dofs = np.zeros(fes.ndof,dtype=bool)
                    material_names = {f"part{i}" for i in range(len(model.parts))}
                    for element in mesh.Elements():
                        if element.mat in material_names:
                            dofs = np.asarray(fes.GetDofNrs(element))
                            material_dofs[dofs[dofs >= 0]] = True
                    potential.vec.FV().NumPy()[material_dofs] = correction.vec.FV().NumPy()[material_dofs]
                else:
                    correction.Set(initial_solution._lift-lift,definedon=region,use_simd=False)
                    potential.vec.data += correction.vec
            if preconditioner_mode == "frozen":
                if transferred:
                    raise ValueError("Cross-mesh transfer requires the cell-tangent preconditioner")
                initial = initial_solution._baseline_form
                initial_pre = initial_solution._baseline_pre
            if transferred and guard_transfer:
                candidate = potential.vec.CreateVector()
                candidate.data = potential.vec
                transfer_residual = residual_norm()
                transfer_energy = energy_value()
                initial, initial_pre = cold_start()
                cold_residual = residual_norm()
                cold_energy = energy_value()
                # Compare both guesses in the SAME target-space equations.
                # Neither norm alone reliably predicts Newton work. Require
                # improvement in BOTH as a conservative screen: the cluster
                # residual-only trial took 34 vs 22 cold Newton updates.
                if (np.isfinite(transfer_energy) and transfer_residual < cold_residual
                    and transfer_energy < cold_energy):
                    potential.vec.data = candidate
                    if batches:
                        batches.invalidate()
                else:
                    transferred = False
                if progress:
                    progress({"stage":"transfer", "selected":transferred,
                        "transfer_residual":transfer_residual,"cold_residual":cold_residual,
                        "transfer_energy":transfer_energy,"cold_energy":cold_energy,
                        "projection_seconds":transfer_seconds})
        else:
            initial, initial_pre = cold_start()
        if preconditioner_mode != "frozen":
            # Initial/projection matrices and BDDC factors are not used by
            # cell-tangent Newton. Keeping them through every update needlessly
            # retained gigabytes on the real refined cluster.
            initial = initial_pre = None
        transfer_pre = None
        target = projection = candidate = correction = None
        history = []
        full_linear_residuals = []
        converged = False
        current_energy = None
        last_inner_tolerance = solver_tol
        for iteration in range(max_newton):
            norm = residual_norm()
            history.append(norm)
            if progress:
                progress({"stage": "newton", "iteration": iteration, "residual": norm, "seconds": perf_counter()-started})
            if not np.isfinite(norm):
                raise RuntimeError("Nonfinite quadrature residual")
            if norm <= max(1e-14, history[0]*nonlinear_tol) and last_inner_tolerance <= solver_tol:
                converged = True
                break
            before = perf_counter()
            update_material(tensor=True)
            tangent.Assemble()
            if check_jacobian:
                probe = potential.vec.CreateVector()
                action = potential.vec.CreateVector()
                difference = potential.vec.CreateVector()
                probe.data = potential.vec
                step = 1e-7
                potential.vec.data = (1+step)*probe
                if batches:
                    batches.invalidate()
                residual_norm()
                difference.data = residual
                potential.vec.data = (1-step)*probe
                if batches:
                    batches.invalidate()
                residual_norm()
                difference.data = (1/(2*step))*(difference-residual)
                potential.vec.data = probe
                if batches:
                    batches.invalidate()
                residual_norm()
                update_material(tensor=True)
                tangent.Apply(probe,action)
                action.data = projector*action
                error = float(ng.Norm(difference-action)/max(ng.Norm(action),1e-20))
                jacobian_relative_error = max(jacobian_relative_error or 0.,error)
                if progress:
                    progress({"stage": "jacobian_check", "relative_error": jacobian_relative_error})
                if jacobian_relative_error > 1e-4:
                    raise RuntimeError(f"FEM Jacobian directional derivative failed: {jacobian_relative_error:g}")
            if preconditioner_mode == "cell_tangent":
                for source, component in zip(tensor_components, cell_components, strict=True):
                    integral = np.asarray(ng.Integrate(source*measure, mesh, element_wise=True))
                    component.vec.FV().NumPy()[cell_dofs] = np.divide(integral, volumes,
                        out=np.zeros_like(integral), where=volumes > 0)
                pre_form.Assemble()
            assembly_seconds += perf_counter()-before
            if progress:
                progress({"stage": "jacobian", "iteration": iteration, "assembly_seconds": perf_counter()-before})
            before = perf_counter()
            forcing = inner_forcing(history, solver_tol, nonlinear_tol, maximum_forcing) if adaptive_inner else solver_tol
            tolerance = min(solver_tol if forcing <= solver_tol else forcing*.1, .01)
            count = 0
            action = work.CreateVector()
            # CG measures a preconditioned norm. Confirm the requested forcing
            # in the full equation and retry tighter if those norms differ.
            for retry in range(8):
                count += linear_step(tangent, current_pre if preconditioner_mode == "cell_tangent" else initial_pre,
                    residual, work, tolerance)
                tangent.Apply(work,action)
                action.data = projector*action
                consistency = operator_consistency_error(action.FV().NumPy(), assembled_action.FV().NumPy(), float(ng.Norm(residual)))
                operator_errors.append(consistency)
                error = float(ng.Norm(action-residual)/max(ng.Norm(residual),1e-20))
                if error <= max(1e-5, forcing):
                    break
                tolerance *= .1
            else:
                raise RuntimeError("Inexact Newton forcing failed after tighter retries")
            full_linear_residuals.append(error)
            if not adaptive_inner and error > 1e-5:
                raise RuntimeError(f"Full Newton step directional residual failed: {error:g}")
            linear_iterations.append(count)
            inner_tolerances.append(tolerance)
            last_inner_tolerance = tolerance
            if progress:
                progress({"stage": "linear_solve", "iteration": iteration, "iterations": count, "linear_seconds": perf_counter()-before})
            old.data = potential.vec
            old_energy = (current_energy if optimize_material and current_energy is not None else energy_value()) if line_search == "energy" else None
            descent = float(ng.InnerProduct(residual,work))
            if line_search == "energy" and (not np.isfinite(old_energy) or descent <= 0):
                raise RuntimeError("Quadrature Newton direction is not energy descending")
            accepted = False
            for exponent in range(20):
                scale = 2.**(-exponent)
                potential.vec.data = old-scale*work
                if batches:
                    batches.invalidate()
                candidate = energy_value() if line_search == "energy" else residual_norm()
                target = old_energy-1e-4*scale*descent if line_search == "energy" else norm*(1-1e-4*scale)
                # Near convergence, resolve roundoff with the independently
                # computed residual rather than accepting an energy increase.
                roundoff = line_search == "energy" and abs(candidate-old_energy) <= 1e-13*max(abs(old_energy),1e-20)
                if np.isfinite(candidate) and (candidate < target or roundoff and residual_norm() < norm):
                    accepted = True
                    current_energy = candidate if line_search == "energy" else None
                    break
            if not accepted:
                potential.vec.data = old
                if batches:
                    batches.invalidate()
                raise RuntimeError("Quadrature Newton line search failed")
            if progress:
                progress({"stage": "line_search", "iteration": iteration, "scale": scale})
    if not converged:
        raise RuntimeError("Quadrature Newton iteration did not converge")
    solved = QuadratureSolution(model, order, potential, fes.ndof,
        {"mesh": 0. if prepared_model is not None else model.mesh_seconds, "assemble": assembly_seconds,
         "solve": linear_seconds, "nonlinear_total": perf_counter()-started, "cpu": process_time()-cpu_started}, lift=lift)
    solved.nonlinear_residuals = history
    solved.full_linear_residuals = full_linear_residuals
    solved.nonlinear_converged = converged
    solved.warm_started = initial_solution is not None and (not cross_mesh or transferred)
    solved.lift_compensated = solved.warm_started and compensate_lift
    solved.solved_by = "direct_quadrature_cpu_fem"
    solved.line_search = line_search
    solved.jacobian_relative_error = jacobian_relative_error
    solved.optimization_diagnostics = {"material_batches": optimize_material, "adaptive_inner": adaptive_inner,
        "adaptive_inner_requested": adaptive_requested,
        "solution_transferred": transferred, "transfer_seconds": transfer_seconds,
        "transfer_method": transfer_method if transferred else None,
        "transfer_attempted": cross_mesh and solution_transfer,
        "transfer_initial_residual": transfer_residual, "cold_initial_residual": cold_residual,
        "transfer_initial_energy": transfer_energy, "cold_initial_energy": cold_energy,
        "transfer_guard_metric": "target_residual_and_energy" if guard_transfer else None,
        "unused_initial_factors_released": preconditioner_mode != "frozen",
        "material_batch_size": material_batch_size if optimize_material else None,
        "material_evaluation_seconds": batches.material_seconds if batches else None,
        "energy_evaluation_seconds": batches.energy_seconds if batches else None,
        "material_calls": batches.material_calls if batches else None,
        "energy_calls": batches.energy_calls if batches else None,
        "gradient_calls": batches.gradient_calls if batches else None,
        "maximum_forcing": maximum_forcing,
        "linear_iterations": linear_iterations, "inner_tolerances": inner_tolerances,
        "operator_consistency_errors": operator_errors}
    solved._baseline_form = initial if preconditioner_mode == "frozen" else None
    solved._baseline_pre = initial_pre if preconditioner_mode == "frozen" else None
    return solved
