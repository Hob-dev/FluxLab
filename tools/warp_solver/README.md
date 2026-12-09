# Accuracy-first Warp magnetic-solver prototype

## Local platform checkpoint — 2026-11-20

The active goal is a working GPU-backed FluxLab version, not merely a passing
kernel demo. The user initially authorized the proposed local WSL2 route.
Installed Microsoft's official WSL 3.0.5 x64 MSI after verifying SHA256
`2313efc5873e3f8552f42e77f950fabd913c0289078fa89d2100f3421a525eaa`
and its valid Microsoft Corporation Authenticode signature. The user approved
the Windows elevation prompt; installer exit code was 0. WSL reports version
3.0.5.0 and kernel 6.18.58.1-1. Its installation command reports required Windows
component changes will not take effect until a reboot. No reboot was initiated
and no Linux distribution/GPU runtime has been verified running.

When asked to save work and reboot, the user requested a different plan, then
declined the proposed remote GPU rental. Stop further WSL setup or launch
attempts pending clarification. Do not rent cloud hardware, upload CAD, incur
costs, alter security settings or substitute another backend without authority.
Smart App Control, antivirus and real-time protection remain On. Native Windows
Warp remains blocked as described below. No GPU result exists yet. The full
goal remains active and incomplete; installation is progress, not completion.
Installer and log are preserved under ignored `outputs/installers/`.

The next missing choice is whether the objection is to rebooting now or to
WSL itself. A later ordinary reboot would allow the supported WSL route to be
tested without replacing Windows; rejecting WSL entirely requires a different
authorized execution platform or solving the native-Windows trust blocker.

Status on 2026-11-19: **isolated research code, not enabled in FluxLab**.
NVIDIA Warp 1.19.0 is the selected implementation foundation. After initially
requesting no runtime testing, the user explicitly authorized proceeding on
this PC. One initialization attempt at 22:28 PST failed before kernel execution:
Windows Application Control blocked the native `warp.dll` with WinError 4551.
Code Integrity event 3077 names policy
`{0283ac0f-fff1-49ae-ada1-8a933130cad6}` and the exact library. Authenticode reports
the file as unsigned. This is now a confirmed policy blocker, not an assumption
that the RTX 5070 is unsuitable or that another computer is inherently needed.

Do not disable security controls, rename/move/rebuild binaries to evade the
policy, retry alternate packages as a bypass, or resume the blocked cuDSS probe.
Normal Windows/security-admin review is required before another native attempt.
The standard Windows Warp runtime initializes CUDA even for CPU work. Loading
JIT-generated modules has not been reached and may need separate review.
Evidence is in ignored `outputs/warp-runtime-policy-block-20261119.json`.
No Warp kernel has been executed or JIT-compiled, and no GPU speedup is known.

An ignored `.venv-warp-validation` contains pinned application dependencies for
independent NumPy/SciPy/Gmsh checks. No GPU work, driver changes, service restart,
project edits, or live-API activation took place. Live FluxLab still uses its
existing Magpylib/linear material solver, including its documented limitations.

## Implemented foundation

- A finite, monotone, isotropic B-H table with provenance and delivery-condition
  metadata. Inputs are SI: metres, A/m, tesla and scalar potential in amperes.
- AISI 1008 from the same Modelica 4.1.0 curve used in the prior investigation,
  not a new fitted permeability or a supplier-specific measured curve.
- Vector polarization and its full differential tensor, including the
  well-defined isotropic zero-field limit. No clamp or silent extrapolation.
- Conforming tetrahedral P1 and P2 potential degrees of freedom, explicit
  air/material regions, boundary constraints, volume/gradient checks and caps.
  P2 potential uses ten nodes per cell; geometry remains faceted, first-order.
- An independent NumPy/SciPy energy/residual/Jacobian implementation, damped
  Newton iteration, line search, curve-coverage rejection and failure exits.
- Draft float64 Warp kernels for nonlinear material evaluation, residuals,
  matrix-free Jacobian products, diagonal preconditioning, fixed sphere source
  fields and closed-air-surface Maxwell-stress traction reduction.
- An opt-in Warp orchestrator which keeps cell fields/tensors and iterative
  vectors on the chosen device. It synchronizes scalar diagnostics with Python.
  It is unexecuted source, not a proven GPU-resident end-to-end application.
- Independent fixed polarization per tetrahedron, separate from induced J.
  This permits meshed permanent regions once a conforming whole-domain mesh
  exists. Soft and permanent regions must not overlap. Do not double-count a
  permanent magnet as both an analytic source and meshed fixed polarization.

`solve_warp()` rejects calls before importing Warp unless the caller explicitly
opts into runtime execution. Nothing in the current FastAPI service imports it.
There is deliberately no UI switch advertising an unqualified accurate solver.

## Formulation and independent checks

For current-free magnetostatics let `H = H_source - grad(phi)`. In a soft region,
`J = J(|H|) H/|H|` comes from the characterized B-H law. Fixed permanent
polarization `J_fixed` is a separate source. The normalized variational
functional is:

```text
E(phi) = integral [ |grad(phi)|²/2 - J_fixed·grad(phi)/mu0
                   + (integral from 0 to |H| of J(h) dh)/mu0 ] dV
R_i    = integral grad(N_i)·[grad(phi) - (J + J_fixed)/mu0] dV
A_ij   = integral grad(N_i)·[I + (dJ/dH)/mu0]·grad(N_j) dV
```

The stored reference `energy` is this normalized functional, NOT a reported
assembly energy in joules and NOT yet a qualified mechanical-work calculation.
Force must be independently checked using a closed surface wholly in air and
an energy/virtual-work cross-check with consistent source conventions.

The current outer boundary fixes the *correction* potential to zero. It is a
finite-domain approximation, not an exact open boundary. A larger-domain study
is mandatory. P1 centroid sampling and P2 positive quadrature do not imply CAD
field or force convergence. Quadrature order 3 uses a positive 27-point Duffy
rule; tests integrate the corresponding polynomial moments exactly.

Pointwise J is evaluated directly from H. Consequently a zero pointwise
constitutive mismatch is by construction, NOT independent proof of correct
fields. Future acceptance also requires normal-flux/interface checks, mesh and
domain refinement, analytic solutions and force comparisons. This is essential
to avoid repeating FL-FEM-CONSTITUTIVE-001 under a different output definition.

## Reproducible CPU-only verification

These commands do not import or initialize Warp:

```powershell
.\.venv-warp-validation\Scripts\python.exe -m unittest discover -s tools/warp_solver -p test_contract.py -v
.\.venv-warp-validation\Scripts\python.exe -m tools.warp_solver.verify --field-order 2 --surface-h-mm 0.75 --domain-radii 12 --output outputs/new-warp-reference-sphere.json
```

Reports refuse to overwrite old evidence, preserve numerical failures, disallow
nonfinite JSON and return nonzero if the fixed 1% sphere gate fails. Each report
explicitly records `warpExecuted: false`, `gpuExecuted: false`,
`qualified: false` and `physicalValidation: pending`.

For a 5 mm-radius nonlinear AISI 1008 sphere in 0.05 T uniform excitation, the
independent exact demagnetizing equation is `J = J_law((B_applied - J/3)/mu0)`.
Its axial solution is 0.1495165531 T. Numerical comparisons use the complete
volume-mean J vector, including unwanted transverse components.

| Potential | Surface h | Air-box half-width | Cells | Mean-vector error | Fixed 1% gate |
|---|---:|---:|---:|---:|---|
| P1 | 1.5 mm | 8 sphere radii | 4,015 | 21.5202% | FAIL |
| P1 | 0.75 mm | 8 radii | 12,115 | 11.0689% | FAIL |
| P1 | 0.375 mm | 8 radii | 60,966 | 7.4229% | FAIL |
| P2 | 1.5 mm | 8 radii | 4,015 | 1.3983% | FAIL |
| P2 | 0.75 mm | 8 radii | 12,115 | 0.5644% | PASS for this check only |
| P2 | 0.75 mm | 12 radii | 15,853 | 0.3468% | PASS for this check only |

The P2/0.75 mm/8-radii quadrature increase from 4 to 27 points changes the mean
vector by about 4.1e-10 relative; this checks only that sphere case. Increasing
the air-domain size changes the result by about 0.22%, illustrating why a
settled Newton iteration alone is insufficient. Mesh changes are controlled
discretization changes, not alterations to material data or acceptance limits.
All P1 and coarse-P2 failures are retained under ignored `outputs/`.

At 0.1 T excitation, the P2/0.75 mm/12-radii case also passes the same single-
sphere gate with 0.3469% vector error (expected axial J 0.2993428891 T,
computed mean axial J 0.3003809773 T). This is still a low-field material case,
not verification of saturation, contact-scale forces or the Periphery assembly.

Fifteen independent contract/equation tests pass: source and induced field
separation, material derivatives, energy/residual/Jacobian finite differences,
P2 basis reproduction, positive quadrature moments, rigid covariance, mu_r=1,
invalid inputs, exact permanent-sphere fields and runtime opt-in isolation.
None is a Warp-kernel execution test. Python compilation is syntax checking,
not Warp JIT compilation. No GPU speedup has been measured.

## Required work before live use

1. After normal policy review permits the runtime here, or on another authorized
   machine, compile and execute every kernel;
   compare residuals, Jacobian actions, fields and converged results to the
   independent reference in float64. No fallback disguised as a GPU test.
2. Validate meshed and analytic permanent sources against Magpylib and analytic
   cases, including real cylinders/cuboids and arbitrary imported CAD bodies.
   The current analytic GPU source kernel supports spheres only; never replace
   a cylinder or CAD magnet with a dipole/sphere silently.
3. Complete higher-excitation continuation, multi-material tables, robust
   preconditioning, cancellation and resource bounds. Current sphere CLI is
   deliberately restricted to 0 < applied field <= 0.1 T.
4. Qualify curved geometry, mesh refinement, quadrature and open-boundary
   treatment. Implement GPU field lookup, field-line integration and the
   force-surface sampling pipeline; a traction reduction kernel is not the
   complete force calculation.
5. Repeat the unchanged Periphery start/end force studies, including actual
   D3.2 x 1.5 mm N35 geometry and the accepted hinge/seating motion. Preserve
   fixed existing force/contour/symmetry/near-face gates. Test individual lever
   actuation as well as all-four simultaneous poses. Old failing start forces
   are not golden reference values and must not be fitted to.
6. Integrate behind the same scene/API only after qualification. Preserve local
   sensor axes and sensing sites, units, project compatibility, last successful
   result, and explicit solver/uncertainty status. Keep interactive and accurate
   results clearly identified until their equivalence is demonstrated.
7. Compare against measured field and force-versus-gap/angle data. Record actual
   magnet dimensions/remanence, steel grade AND delivered condition, coating,
   gaps, temperature, instrument uncertainty and repeats. Laser cutting, cold
   work and annealing can make a generic grade curve unrepresentative. Do not
   tune permeability or magnet dimensions to hide a failed test. Retain the
   existing physical gate: within 10% or combined measurement uncertainty,
   whichever is larger, with correct direction and trends.

Until then the correct status is **reference equations partly verified; Warp
execution, CAD force qualification and physical bench validation pending**.
Hysteresis, eddy currents, magnetic aging, structural contact and permanent-
magnet irreversible demagnetization are not implemented by this prototype.

## Primary sources

- [Warp 1.19 FEM documentation](https://nvidia.github.io/warp/v1.19/domain_modules/fem.html)
- [Warp's magnetostatics example](https://github.com/NVIDIA/warp/blob/v1.19.0/warp/examples/fem/example_magnetostatics.py)
- [Warp tetrahedral quadrature implementation](https://github.com/NVIDIA/warp/blob/v1.19.0/warp/_src/fem/geometry/element.py)
- [Warp runtime initialization](https://github.com/NVIDIA/warp/blob/v1.19.0/warp/native/warp.cpp)
- [Microsoft App Control event meanings](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations)
- [Modelica AISI 1008 parameters](https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/Steel/AISI_1008.mo)
- [Modelica permeability formula](https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/mu_rApprox.mo)

Warp is the numerical execution framework, not a manufacturer-certified steel
model. This prototype does not inherit magnetic accuracy from its framework.
