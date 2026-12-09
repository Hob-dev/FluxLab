# Periphery steel-force verification

This work tests the unchanged four-magnet D3.2 x 1.5 mm N35 prototype, AISI
1008 steel solid, and accepted start/end motion. It must not fit geometry or
permeability to reproduce the old eight-magnet forces. Numerical verification is
not physical bench validation or characterization of a supplier's steel.

## Corrected implementation defects

- **FL-POSE-EULER-CONVENTION-001:** scene roots and hinge quaternions on this
  recovered branch used a different Euler convention from the Python API.
  Three.js intrinsic ZYX now matches the unchanged SciPy extrinsic xyz contract.
  Independent mixed-axis/gizmo/hinge tests pass. All 20 saved Periphery frame
  matrices/positions remain equivalent within 1e-12; no project migration or
  geometry edits were used to repair the viewer.
- **FL-REFINE-STALE-RESULT-001:** current-frame refinement lacked an abort signal
  and sequence guard, so changing the pose during a long solve could display an
  old result over new geometry. It now has a unique run ID, explicit cancellation
  and response-identity checks. Quality labels follow the displayed result rather
  than an unrelated last-refined flag. This is a frontend lifecycle repair, not
  a changed numerical method. A live END refinement interrupted at Newton step 2
  by selecting START returns 409 for obsolete work; the subsequent START and
  END previews both return 200, reuse the cache and re-enable refinement.
  The previous successful field remains visible and no stale refined result
  replaces the new pose.
- **FL-FEM-IR-SIMD-001:** the new integration-point candidate's SIMD tensor
  matrix assembly solved its assembled system but missed the original full
  Newton equation by 0.542939 relative in a nonuniform nonlinear plate. Sphere
  and linear-plate controls alone did not catch it. Scalar `SymbolicBFI`
  integration with identical quadrature repairs the regression; every Newton
  update now checks the full operator equation. This is a pinned-adapter
  observation, not a claim of a proven upstream defect. The unactivated failed
  trials and cancellations remain in ignored outputs.
- **FL-FEM-WARM-LIFT-001:** the reduced/total-potential formulation's boundary
  lift changes as magnets move. Copying only the old unknown abruptly changes
  the initial material H. Subtracting the lift change in the new global H1
  coefficients preserves the old material field as the next initial guess,
  without changing the equations or moving objects. The nonlinear plate
  regression reduces nine updates to three and matches an independent fresh
  solve; old-pose fields remain unchanged to 1e-12.
- **FL-FEM-STATE-LIFETIME-001:** per-RPC serialization alone allowed another
  browser simulation to evict a material state between field-line samples.
  A cancellable API scene lease now covers solve plus all observation stages.
  The three-concurrent-request regression pauses real sampling and confirms no
  other scene enters until it is released. Sampling failures have a typed 422
  response and release the lease rather than permanently blocking later work.
- CPU material diagnostics now use the same exact integration-site evaluator
  and audit as the solve, not the symbolic model's initial permeability. Peak,
  volume-weighted mean and source coverage agree with that audit. The inspector
  distinguishes saved linear properties from the active nonlinear law.

- **FL-CAD-CACHE-001:** the material cache formerly identified permanent CAD
  geometry only by `sourceId`, and soft meshes by `sourceId` plus cell count.
  Two different geometries could therefore reuse the same magnetic sources and
  material solution. Cache keys now hash the actual vertices/topology; line keys
  also include the actual seed positions. Tests first reproduced the failures,
  then verified cache invalidation and equality with uncached solves.
- **FL-CAD-SEED-001:** imported magnets with world-space vertices and a zero
  transform seeded lines at the assembly origin. Seeds now follow the transformed
  local surface-bounds centre, without changing magnet physics.
- **FL-CAD-MEAN-001:** unequal tetrahedra were given equal weight in the reported
  mean polarization. The mean magnitude is now weighted by cell volume.
- **FL-CAD-CELL-CENTROID-001:** Magpylib 5.2.3's generic triangle-mesh barycenter
  is surface-area weighted, which is not a tetrahedral volume cell's centroid.
  The material-response package samples at that property. Native `Tetrahedron`
  cells now provide the exact volume centroid. A skewed/rotated tetrahedron test
  reproduced the wrong observer location, then verified the corrected centroid
  and unchanged external field for identical uniform polarization. This repair
  alone does not qualify the coarse point-cell solve; fitted-mesh start peaks
  still reach approximately 20-65 T and remain explicitly invalid.
- The API accepts optional `cadVolumeMm3`. A separate 1% mesh-volume check warns
  about volume mismatch, and cached diagnostics reattach current metadata. This
  check is explicitly not force convergence; no single solve proves convergence.

Existing project version 8, magnetic units, linear saturation warnings, cell
caps, and legacy API callers remain supported. No B-H or saturation change has
been installed into the live 0.4.0 solver.

## Geometry and linear-solver audit

The saved fallback steel mesh contains 1035.44 mm3 (preview) and 1019.00 mm3
(refined), compared with 904.813 mm3 CAD volume. An independent Gmsh/OpenCASCADE
steel-only STEP mesh reduces the volume error to approximately 0.16-0.17% at
333, 606 and 728 tetrahedra. Only the geometry error improves: the old point-cell
linear solver still predicts 24-78 T peak polarization at the start, worsening
under refinement. These meshes must not be substituted and labeled force-valid.

Reproduce with `tools/analysis/periphery_conforming_mesh.py` and
`periphery_linear_mesh_probe.py`. Generated reports and exact steel-only STEP
are under ignored `outputs/`. Original project and CAD files remain intact.

## Isolated nonlinear 3D FEM route

The optional verification environment is deliberately separate from FluxLab:

```powershell
.\.venv\Scripts\python.exe -m venv .venv-material-validation
.\.venv-material-validation\Scripts\python.exe -m pip install -r tools/analysis/material-validation-requirements.txt
.\.venv-material-validation\Scripts\python.exe tools/analysis/verify_nonlinear_materials.py
```

It pins Magpylib 6.3.0, material-response 0.13.0, NGSolve 6.2.2608, NumPy 2.5.5,
SciPy 1.18.1 and Gmsh 4.15.2. Do not install these over the live `.venv` without
a separate compatibility and integration review.

`periphery_nonlinear_fem.py` reads the exact steel STEP, uses the physical magnet
dimensions, and applies the saved rigid transforms. The B-H table is generated
from [Modelica 4.1.0 AISI_1008](https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/Steel/AISI_1008.mo)
and [mu_rApprox](https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/mu_rApprox.mo),
retaining the monotonically magnetizing range through B=2.5 T. Beyond that, the
empirical fit eventually turns J downward and must not be used as an infinite-
field law. Every run reports whether samples exceed the retained table. This is
a generic source curve, not a measurement of SendCutSend/Nox stock. The old 1.6 T
engineering guard is reported unchanged; it is not silently raised to make a
linear result pass.

A passing nonlinear material check does not mean the steel is unsaturated or
that a linear model is valid. It means the nonlinear solution follows the
retained constitutive curve within the declared numerical tolerances. Local
saturation, if predicted consistently by that curve, must remain visible.

The solver is independently checked on a sphere, whose uniform polarization
satisfies `J = curve(B_applied/mu0 - J/(3*mu0))`. The initial order-3 / 3 mm run
failed a fixed 1% gate at 0.5 T by 1.75%. Order 4 / 2 mm passes the same gate for
0.05, 0.5 and 0.9 T. The tolerance was not relaxed.

See upstream [nonlinear materials](https://magpylib-material-response.readthedocs.io/en/stable/guide/saturation.html)
and [exact-STEP FEM](https://magpylib-material-response.readthedocs.io/en/stable/guide/fem.html).

## Force integration and acceptance

Direct finite differences of the FEM field failed the force-quadrature and
gradient-step checks. The failed JSON reports remain available. A C0 FEM
potential does not provide a smoothly differentiable B field at every crossed
element boundary; those forces are not accepted.

`backend/force_stress.py` instead integrates the magnetostatic Maxwell stress
over a closed cylindrical surface entirely in air:

`T = (B B^T - |B|^2 I / 2) / mu0`, `F = integral(T n dA)`.

For the steel-only contribution it subtracts the stress of the analytically
computed permanent-magnet-only field, rather than treating the whole solved
field as an external source on itself. The module passes independent native-
magnet force comparisons to a fixed 0.2% tolerance at three surface clearances,
uniform-field zero-force tests, and the known moment-cross-field torque.
The method and the need for air evaluation are described in [COMSOL's force
theory](https://doc.comsol.com/6.3/doc/com.comsol.help.acdc/acdc_ug_theory.05.76.html).

`tools/analysis/force_quality.py` declares gates separately from the solver:

- At most 2% changes in every force magnitude, chord projection and force vector
  under discretization refinement, for all four magnets and both endpoints.
- At most 2% cardinal force-magnitude spread.
- At most 1% change at the last surface-quadrature refinement.
- At most 2% change between air clearances 25, 50 and 75 micrometres; sampled J
  must be zero on all force surfaces.
- No unsettled nonlinear-iteration warning or curve extrapolation at sampled
  centroids and near-face points.
- Constitutive residual p95 <=1% and maximum <=5% of the table's last J, checked
  at both conforming mesh centres and 10,000 near-face probes.

Missing evidence fails a gate. Do not average away a failing direction, relax a
tolerance to accept a result, clamp polarization, or alter steel/magnets to pass.
Near-face probes are sampled diagnostics, not a proof of the global maximum.
Torque vectors are included in the raw reports for investigation, but the
declared convergence gates apply to force vectors/magnitudes and their chord
projections; torque has not been independently convergence-qualified.

### Completed endpoint checks

The initial order-3 to order-4 end-position comparison failed the 2% force
change gate: South changed by approximately 3.1%. That failed report is retained.
A subsequent order-4 mesh with maximum size reduced from 2.0 to 1.6 mm passes
all the declared endpoint gates. It has 43,164 elements / 1,036,254 degrees of
freedom, versus 39,357 / 970,162. The maximum last-refinement force-vector
change is 1.325%, cardinal magnitude spread is 1.118%, final quadrature change
is at most 0.501%, and air-contour variation is at most 1.586%.

| End-position result | North | East | South | West |
|---|---:|---:|---:|---:|
| Steel attraction (N) | 0.11645 | 0.11577 | 0.11612 | 0.11707 |
| Return along endpoint chord (N) | 0.11474 | 0.11400 | 0.11438 | 0.11536 |

The end run's sampled near-face peak J is 0.5874 T; there are no sampled points
beyond the source curve, and the constitutive-residual checks pass. Reports:
`outputs/periphery-fem-nonlinear-end-p4-h1p6-mst.json` and
`outputs/periphery-fem-end-h2-h1p6-checks.json`. Solve time was 516 s / wall
time 536 s with one solver thread and another CPU-heavy application active.
This is a last-refinement check, not an asymptotic convergence/GCI error bound;
the element-count growth at this step is small.

The start-position order-3 run passes the force integration checks but fails
the near-face material check: a 5.73 T interpolated J and a 3.85 T maximum
constitutive residual were missed by coarse centroid-only samples. Its output
is **not qualified**, even though the nonlinear iteration itself settled.
Local interface-refinement studies are in progress. The separate 100-point
mesh-refinement patch does not replace the unchanged 10,000 validation probes.

The completed start h=0.25 mm interface run (58,657 elements / 575,045 degrees
of freedom) reduces the near-face peak from 5.73 to 2.353 T, and maximum
constitutive residual from 3.85 to 0.2753 T. It still FAILS the fixed maximum
limit of 0.11224 T and p95 limit of 0.02245 T (observed p95 0.02527 T).
Forces alone agree closely, approximately 1.693-1.696 N, but cannot be qualified
by ignoring the material failure. Solve/wall time was 1442/1459 s under CPU
contention. A 0.125 mm interface-refinement run is testing the remaining error.
The slower order-4/0.25 mm trial was stopped before completion in favor of
h-refining the material-response discretization (whose log-chi degree remains
fixed at one in upstream 0.13.0). Cancelled trials are not numerical passes.

### Final checkpoint: start still fails (2026-11-19)

The h=0.125 mm interface run completed with 90,071 elements / 792,444 degrees
of freedom, 1814 s solve time. Nonlinear iteration settled, and all force gates
pass against the h=0.25 mm run: maximum vector change 0.1302%, magnitude/chord
changes at most 0.060%, and cardinal spread 0.1629%. Nevertheless its material
check FAILS. Near-face p95 residual improves to 0.01308 T, but the maximum
increases to 0.61521 T, above the unchanged 0.11224 T limit. The worst sample is
near the West top edge, (-8.55, -0.33333, -0.01) mm: computed J=2.22889 T versus
approximately 1.61368 T from the source curve at H=3396.63 A/m. The sampled
near-face peak is 2.33350 T; 0.6% of those points exceed the original 1.6 T
linear-screening guard. No sampled H exceeds the source table.

| Final declared check | Start | End |
|---|---:|---:|
| Largest force-vector refinement change | 0.1302% (pass) | 1.325% (pass) |
| Near-face material residual, p95 | 0.01308 T (pass) | 0.01093 T (pass) |
| Near-face material residual, maximum | 0.61521 T (**fail**) | 0.04154 T (pass) |
| Overall endpoint qualification | **FAIL** | Pass at declared sampled/last-refinement gates |

This is tracked as **FL-FEM-CONSTITUTIVE-001**, an observed near-interface
constitutive-consistency failure in the experimental verification route, not a
proven upstream software defect. Settled iteration and converged integrated
force do not prove pointwise constitutive accuracy. More mesh cells alone have
not resolved the worst-point error. Targeted edge refinement and/or higher-order
or energy-based nonlinear material discretization need investigation under the
same limits before the route can be enabled as trustworthy steel analysis.

A separate version-guarded numerical experiment used damping 0.3 / Anderson
depth 12 instead of upstream 0.7 / 6, with identical curve, iteration tolerance
0.001 and 70-solve cap. It passes the independent exact nonlinear-sphere test.
Its cluster trial was stopped, without accepting a result, after the completed
default run demonstrated that the remaining failure is spatial constitutive
accuracy rather than merely an unsettled iteration. All heavy numerical jobs
have ended. Main application services remain untouched.

Evidence: `outputs/periphery-fem-nonlinear-start-p3-local0125-mst.json` and
`outputs/periphery-fem-start-local025-local0125-checks.json`. The raw start
forces (approximately 1.693-1.696 N) remain unqualified, despite their small
mesh-to-mesh changes. No production diameter recommendation, full-cluster pass,
or physical bench validation follows from this work. The current FluxLab
viewport still uses the old linear engine; only the tested implementation
repairs and explicit diagnostics are ready in the source, pending restart.

Re-run comparisons with `python tools/analysis/force_quality.py COARSE.json
FINE.json --output CHECKS.json`; failure exits with status 1. Every cardinal
direction must have its own audit. Missing or repeated audits cannot pass.
New numerical reports refuse to overwrite prior evidence, reject nonfinite
JSON results, and preserve solve exceptions separately as `.failure.json`.

The live FluxLab application still uses its explicitly linear model; isolated
FEM reports must never be described as an already integrated live nonlinear
viewport solver. Start and end must both pass before the full cluster comparison
can be qualified.

### Reproducing this specific CAD study

The scripts below are Periphery-specific diagnostic tools, not a general
imported-assembly force API. Work from the repository root and keep original
projects untouched. The project argument must be the actual D3.2 prototype,
not the original D2.2 clearance bodies. Use new output names for new trials.

```powershell
$prototype = Join-Path $HOME "Downloads/FluxLab-Periphery-D3p2-20261119"
.\.venv\Scripts\python.exe tools/analysis/periphery_conforming_mesh.py "$prototype/Periphery-D3p2-N35-prototype.step" --targets 250 500 1000 --output outputs/periphery-conforming-meshes.json --steel-step outputs/periphery-steel-exact.step
$env:OMP_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = '1'
.\.venv-material-validation\Scripts\python.exe tools/analysis/periphery_nonlinear_fem.py "$prototype/Periphery-D3p2-N35-prototype.fluxlab" outputs/periphery-steel-exact.step --progress 0 --order 3 --maxh-mm 2 --interface-maxh-mm 0.25 --threads 1 --output outputs/new-start-study.json
```

Omit `--interface-maxh-mm` to reproduce the original coarse-interface study.
Use `--progress 1` for the accepted end geometry. Surface quadrature, constitutive
probes and acceptance tolerances stay fixed across these mesh changes. The
STEP extraction intentionally refuses to overwrite an existing steel export.

## Direct-constitutive CPU continuation (2026-11-20)

The latest objective allows CPU rather than requiring a GPU. A separate pinned
worker now provides an opt-in API/viewport integration on loopback 8003/3002;
the original 8000/3000 application remains unchanged. The text below about the
original restart restriction remains historical evidence, not a reason to retry
that rejected action.

`backend/nonlinear_fem.py` replaces the experimental spatial log-susceptibility
projection with direct J(H) evaluation in the quadrature residual and its
automatic Jacobian. Damped Newton steps are checked by residual-decreasing line
search and inner CG convergence. Original material coefficients and declared
force/constitutive acceptance thresholds are unchanged. The package's pinned
geometry, curved mesh and Kelvin open-boundary adapter is reused; this is not a
claimed upstream-package bug fix.

- Exact sphere at applied 0.05/0.5/0.9 T passes the unchanged 1% gate.
- START direct p3/interface 0.25 mm: 58,657 elements, 575,045 DOFs;
  attraction N/E/S/W = 1.69458/1.69515/1.69250/1.69554 N. Worst sampled
  near-face constitutive residual = 0.000005785 T, versus the previous failing
  0.61521 T. No sampled point exceeds the retained source-curve H coverage.
- The independent total/reduced-potential formulation meshes only steel and
  evaluates permanent sources analytically. START p3/interface 0.25 mm:
  45,500 elements, 418,872 DOFs; attraction N/E/S/W =
  1.69512/1.69359/1.69494/1.69461 N. Worst sampled near-face material-law
  residual = 0.000005725 T. This is cross-formulation agreement, not a substitute
  for the still-running finer-mesh comparison.
- A real private-pipe worker test on a small mu_r=4 plate passes pose-change,
  old-result isolation, volume and finite-field checks. Fresh/warm solve examples
  took 5.395/3.617 s with one CPU thread during competing cluster work. These
  are not representative cluster timings or a performance benchmark.
- The long studies contain a roughly ten-hour clock/host-pause gap. Their raw
  elapsed times must not be advertised as active solver performance. New output
  records separate assembly, linear-solve, nonlinear-total and CPU time.

New-route issues found and corrected: `FL-FEM-NULL-RESPONSE-001` (several uT of
spurious transverse field for mu_r=1, fixed with exact analytical bypass),
`FL-FEM-CAD-SOURCE-BATCH-001` (unbounded face/observer temporary arrays, fixed
with tested bounded batches), and `FL-FEM-STEP-BOUND-001` (tuple multiplication
instead of numeric unit conversion in the new STEP adapter, caught and fixed
before qualification). Physical cylinder snapshots use exact CAD bounding
centers, avoiding float-STL center drift; four rotations for all five magnetic
bodies pass field equivalence to 1e-12. None of these changes moves visible
objects or changes the prescribed hinge/seating motion.

The optional v8 `solverGeometry` keeps exact steel STEP and explicit physical
cylinder snapshots in the portable project. The original user file is intact.
CPU-worker matrices/native fields are process-local and never pickled. Only two
solved states are retained, bounded by DOFs except for a single current large
state; observers reuse solved material rather than triggering another solve.

Material-data cross-check: visually inspected pages 2-3 of Fermilab TM-1197,
"B vs. H Curves for 1008 and 1020 Steels" (July 1983), from the
[institutional mirror](https://inspirehep.net/files/66c6db5d62727f8b9c5e38339360d3cb).
It describes two machined toroidal samples per grade, prepared away from flame
cutting. Table 1 has a nonzero B intercept at H=0 and stops at B=1.9 T. It is
not silently substituted, shifted or extrapolated into the zero-origin
reversible Modelica law. Actual cut-stock material/temperature/magnetic-history
and bench validation remain unresolved uncertainties.

The completed START h=.25-to-.125 comparison passes the original eight gates:
maximum force-vector change 0.130619%, cardinal spread 0.162980%, worst sampled
near-face material-law residual 5.68217e-6 T. This is not a full qualification:
the later, denser volume audit finds out-of-source-range points. Historical
reports without that audit fail the newly mandatory coverage/volume gates.

The exact-quadrature p3/h2 current-scene study has 21,022 elements / 249,377 DOFs
and 8,057,148 material integration sites. Hmax is 740,817 A/m versus the source
limit 203,108 A/m, near an ideal sharp top edge. About 0.010624% of sites and
0.000060317% of integrated steel volume exceed the supplied data. The peak J
is 2.244767 T; mean is 0.096595 T. No corner points are omitted, no geometry is
rounded without authorization, and no source curve is fitted or extended.
The package's constant-J tail is solved self-consistently and labeled as
extrapolation in previews; strict benchmark/validation requests reject it.

Same-mesh scalar quadrature forces agree with the independent symbolic route
within about 0.0011%; coarse attraction N/E/S/W is
1.637525/1.617067/1.601461/1.616713 N. The coarse solve took 322.79 s under
competing CPU work, not a controlled performance benchmark. A p2 screening trial
is faster but misses the 10% preview comparison target against the finer
reference (South about 15.8%); p3 preview quality is retained. Force quadrature,
mesh agreement and source coverage remain separate gates.

The real CPU Periphery project completed all 20 preview frames in the browser,
then played to frame 20 and scrubbed to frames 1, 10 and 20 without new solves.
Combined field lines were enabled. Frame 10 peak/mean J was 1.6579/0.0621 T;
frame 20 was 1.1361/0.0425 T (maximum H about 478 A/m, within the source data).
The last frame's material solve displayed 50.969 s under the current desktop
load; this is an observed solve, not a controlled speed benchmark. No sensor
probes exist in this CAD project, so empty sensor readouts are intentional.
Development HMR after the rotation repair reset the temporary frame cache;
the project and physical poses were unchanged. Keep every failed report;
direct material-law agreement is true by construction and is not independent
proof of force accuracy. Physical validation remains pending.

The real refined END subsequently completed in the UI: 27,210 total elements,
712,963 DOFs, 7,119 steel tetrahedra. The nonlinear residual reached
6.5893e-14 after 22 updates. The UI's complete cold solve displayed
1,113,954.3 ms (about 18.6 minutes); nonlinear work was 1,102.80 s. These are
observed current-desktop timings, not a controlled speed benchmark.

The subsequent strict validation-purpose API call reused that state and passed
material coverage. Its 15,699,255 integration sites have Hmax 708.195 A/m,
peak J 1.279774 T, mean J 0.0425104 T and zero out-of-source sites/volume.
The volume discrepancy is 1.4133e-7 relative. Two explicitly virtual observers
return finite local/global vectors without adding sensor objects to the project.
Evidence is in ignored outputs/cpu-v2-refined-end-api-validation-20261120.json;
the repeatable command is tools/analysis/validate_cpu_endpoint.py. The response
is deliberately qualified source_covered_mesh_not_qualified. No live-worker
mesh-force convergence or physical bench pass is implied. Final browser console
errors were empty, and outputs/cpu-cluster-final-20261120.jpg shows the refined
state, source coverage and explicit Force convergence: Not established label.

### Historical runtime activation checkpoint

Unit tests and an updated API on port 8002 verify the source changes. A requested
restart of the existing main services was rejected by execution policy, so the
original processes on 3000/8000 were left intact. The current project was backed
up through the browser to `Downloads/Periphery D3.2 N35 prototype.fluxlab`.
Restart FluxLab normally to activate code changes; do not kill unrelated
processes or bypass the policy. No Git checkpoint/push or Fusion edit is part of
this verification work.
