# CPU solver continuation checkpoint

## Latest verified state — 2026-11-20 evening

The real CPU Periphery project completed every one of its 20 preview frames,
played to frame 20, and scrubbed 1/10/20 from the prepared cache. Field lines
were enabled; console error capture was empty. Frame 10 J peak/mean was
1.6579/0.0621 T; frame 20 1.1361/0.0425 T. START still explicitly reports its
sharp-edge source-range extrapolation. This is a working numerical simulation,
not completed physical or force qualification.

FL-POSE-EULER-CONVENTION-001 is now fixed in app/scene-rotation.ts and motion
quaternions: Three intrinsic ZYX matches unchanged SciPy extrinsic xyz. Three
independent mixed-axis tests pass. All actual 20-frame/ten-body physical poses
match the earlier frontend export to 8.3267e-17; no saved transforms changed.
HMR after that repair intentionally reset the in-memory prepared cache.

Latest full tests: 81 frontend, 64 backend; lint, production build and git diff
--check pass (existing chunk/line-ending warnings). Original project SHA256 is
76f821fe0eb5a25fb541945e06e4777ed64d7249fac05bad8a3607d873929631.

API8003 PID33312/private native child33592 (wrapper13948) and frontend3002
session80054 remain the owned CPU test services. Original3000/8000 are untouched.
Browser finalClusterTab at3002 has the separate v2 CPU project; currentTab is
the untouched original tab. No standalone numerical jobs remain active.

The live cancellation test passed: refined END (p4, 27,210 elements/712,963
DOFs) was interrupted by selecting START after Newton step2. Obsolete work
returned409; subsequent START and END previews returned200, retained good
fields, reused material caches and re-enabled refinement. The new refinement
guard uses a unique run ID, abort signal and sequence check. The fresh END
refinement completed at about 21:50 PST: residual6.5893e-14 after22 updates,
UI solve1113954.3ms, J peak/mean1.279774/.0425104T. A subsequent strict API
validation reused it and passed15,699,255-site source coverage (Hmax708.195A/m,
zero outside sites/volume), with two finite virtual observer vectors. It remains
source_covered_mesh_not_qualified: no force-convergence or physical-bench pass.
The screenshot is outputs/cpu-cluster-final-20261120.jpg. The CPU tab is marked
deliverable at its saved END pose with the refined result. CUA completion_summary
was sent; do not repeat browser work merely to reverify it. All20 motion frames
were genuinely completed earlier, then HMR cleared that temporary cache.
No standalone numerical jobs remain. Original services/projects are untouched.
No GPU/cloud/WSL/security work, costs, uploads or commits. Working CPU-version
delivery is distinct from the deliberately still-pending physical qualification.

## Historical checkpoint notes (not live handles)

The remaining notes below are historical, not current runtime state.
Latest runtime update at 20:47 PST: API8003 PID33312 (fresh launcher, no reload)
and private native worker33592 (stub13948, parent33312) run the latest scalar
quadrature, full-step guard, lift-compensated warm start and API scene lease.
Frontend3002/session80054 remains. Browser `finalClusterTab` is a newly created
v2 recovery-fixture tab, doing a cold START solve (request4ea7de..., iteration7
at last poll); prepare all20 after it finishes. Original tab1/3000 and services
3000/8000 remain untouched. The previous motion attempt was cancelled in the UI
and retained the last successful field; no completed updated20 is claimed.
Current standalone job49323 is the full SIX-test quadrature suite (sphere tests
plus differential/energy, IR storage integral, nonuniform full-Jacobian/operator,
condensation, warm isolation and lift compensation). Earlier real worker test
55977 passed pose/cache/cancellation/old-state isolation with lift compensation.
No cluster analysis job is still running. Completed scalar p3/h2 report24856 is
periphery-fem-start-quadrature-scalar-h2-cpu-20261120.json (322.79s); it agrees
with same-mesh symbolic forces to about0.0011%, but strict coverage FAILS:
Hmax740817A/m, source203108, 0.010624% sites /0.000060317% volume out of source.
Do not hide that edge extrapolation. P2 trial54779 completed but misses the10%
preview target (~15.8% South force); it is NOT enabled. All64 backend/78 frontend,
11 analysis/five hinge tests, lint/build and physical geometry/package checks
pass. New source docs/timeline record this checkpoint; full browser20/playback,
refinement/fallback and final delivery remain. No external writes/cloud/security
changes or commits. All older handles below are historical, not live.
Update at 2026-11-20 20:27 PST: the exact-quadrature candidate's SIMD tensor
matrix assembly failed an independent full Newton-step residual (0.542939
relative), despite a converged matrix CG solve. Named FL-FEM-IR-SIMD-001. Scalar
SymbolicBFI integration with the identical quadrature/law repairs the reproduced
nonuniform-plate regression; eight Newton updates reach 5.45e-10 residual.
Finite-difference Jacobian checks, full equation checks and condensed/uncondensed
field equivalence pass on that fixture. Full-step residual checks now run in
every candidate solve. The older incomplete local/frozen/energy trials are not
passing results; cancellation evidence is in outputs/cpu-obsolete-trials-cancelled-20261120.json.
Current scalar START cluster job is session 24856, output
periphery-fem-start-quadrature-scalar-h2-cpu-20261120.json, at iteration 2.
Candidate full test job 13957 is running. Old jobs 5528/39920/56103/18903 ended
or were cancelled; do not resume them. Worker is still symbolic by default;
FLUXLAB_FEM_ENGINE=quadrature is for opt-in tests until actual cluster checks pass.
New worker diagnostics use the exact integration-site audit for peak, mean,
coverage and warning state, avoiding initial-susceptibility reporting. Fixed
optional solverGeometry absent-property round-trip regression; full 78 frontend
and 62 backend tests, lint and build pass. Actual new-candidate 20-frame browser
run remains pending. Original services/projects are unchanged.
Latest goal allows CPU or GPU and asks for a working magnet/steel FluxLab with
cluster testing and no user intervention while the user sleeps. No remote GPU,
cloud costs/uploads, WSL continuation, Warp attempts, security changes or Fusion
edits. Worktree is dirty on `ai/cad-assembly-import`; preserve all user work.

## Critical qualification correction

The direct Newton START h=.25 -> .125 mm study passed the original eight
sampled/force gates: maximum force-vector change 0.130619%, cardinal spread
0.162980%, near-face material-law residual max 0.000005682 T. Reports are
`outputs/periphery-fem-start-direct-p3-h025-cpu-20261120.json`,
`...h0125...json` and `...direct-h025-h0125-checks...json`.

However, the live worker's more exhaustive volume quadrature found H past the
finite source-data range. The old eight-gate pass is NOT full material
qualification. `force_quality.py` now additionally requires volume-quadrature
constitutive/coverage audits; historical reports lacking these cannot pass the
new checks. Do not hide/ignore corner points or relax the gates.

Normal live/motion previews now explicitly report
`outside_characterized_curve` and the package's documented constant-J
saturation-tail assumption **inside** the self-consistent solve (not a
post-solve clamp). Benchmark/validation-purpose requests reject both this and
linear saturation extrapolation. Synthetic policy tests prove strict failure
does not evict a cached preview. These warnings do not turn an extrapolated
result into a validated force prediction. The original Modelica data/coefficient
law has NOT been fitted, shifted or extended to make a test pass.

The same published empirical function has a maximum monotone J at
B=2.5270692273 T / H=223839.5 A/m, versus the retained table ending at 2.5 T /
203107.879 A/m. This was calculated independently for diagnosis, not activated
as a material-data change. Actual stock/bench validation remains pending.

## Implementation state

- `backend/nonlinear_fem.py`: verified direct-constitutive symbolic Newton path
  and analytical-permanent/fixed-soft-mesh variant; CG is default. Separate
  Magpylib 6.3.0 / material-response 0.13.0 / NGSolve 6.2.2608 environment.
- `backend/nonlinear_worker.py` + `nonlinear_client.py`: private JSON-lines CPU
  worker bridge, complete-scene SI fields, source/mesh caching, warm starts,
  cancellation at iteration boundaries, volume checks and explicit data-domain
  warnings. API imports no NGSolve. Original Magpylib-5 path is unchanged when
  CPU mode is off or the scene has no soft matter.
- `backend/nonlinear_geometry.py`: optional exact single-solid STEP and explicit
  physical cylinder snapshots, validated against displayed envelopes. V8 fields
  `solverGeometry` are additive. Original transforms and accepted hinge/seating
  motion remain unchanged. Four rotations/all five magnetic bodies pass 1e-12.
- Separate portable project:
  `~/Downloads/FluxLab-Periphery-D3p2-20261119/Periphery-D3p2-N35-CPU-nonlinear-v2.fluxlab` (local fixture, not distributed).
  Original D3.2 file/master are intact. Generated local-only recovery fixture:
  `/assets/recovered-cpu-test-Periphery-D3p2-exact-v2.json`.
- `start-cpu-simulator.ps1` is an opt-in, no-install, no-kill Development launcher
  on 3002/8003. Duplicate launch tested at 0.47 s; fresh launch not yet tested.
  `NEXT_PUBLIC_FLUXLAB_API`, `FLUXLAB_FRONTEND_PORT`,
  `FLUXLAB_NONLINEAR_CPU=1`, `FLUXLAB_FEM_THREADS` are process-local settings.

## Performance alternative still under verification

Actual stage timing: symbolic nonlinear Jacobian assembly about 31-38 s versus
CG about 1.4-2 s at roughly 249k DOFs. Do not chase GPU or matrix factorization
as the presumed bottleneck.

`backend/quadrature_fem.py` is a new, NOT-YET-ACTIVATED exact integration-site
Newton path: vectorized original PCHIP J(H) and its analytic differential tensor
at matching Gauss rules, with no spatial susceptibility projection. It evaluates
reported material J directly from the solved gradient. Independent differential
finite-difference tests and exact nonlinear sphere controls at .05/.5/.9 T pass
the same 1% gate. Local-preconditioner sphere control took 45 s total under
competing load; frozen initial-BDDC preconditioner control took 50 s. No native
C++ compilation or GPU was used. Direct BDDC on the custom IR tensor form caused
a contained native access violation during an early isolated test; the current
route uses a separately assembled constant baseline preconditioner and compiled
**evaluation steps only**, not native compilation. Do not enable it until the
cluster force/field and actual worker/motion checks pass. Two experimental sparse
and deep-expression optimizations were rejected/removed; retained cancellation
and failed-equivalence evidence is in ignored outputs. In particular, expression
equivalence failed one component by 1.6237e-12 T against the unchanged 1e-12
absolute gate. It was not counted as passing.

The current quadrature candidate has a full-volume diagnostic method with the
same `2*order+4` rule as its residual, exact weighted mean, sampled peak,
source-domain and volume fractions, and an explicit by-construction material-law
consistency label. It is NOT wired into Worker yet. Worker material_diagnostics
must get these values from that method before activation (the old symbolic
`model.polarization(...chi)` is not this candidate's exact J evaluator).

## Live handles at this checkpoint

- API `76307`, PID 8648, 8003, no reload, CPU enabled, four worker threads.
  It loaded before some later source edits. Its current private worker is the
  symbolic route; do not mistake its runtime for the latest candidate. Restart
  only owned test workers/APIs after verifying PID/command/parent and closing
  created test tabs. Original 3000/8000 services are untouched and must stay so.
- Frontend `80054`, 3002, HMR, API environment 8003.
- Standalone `61393`: START, symbolic symmetric-CG experiment, p3/h2, no magnet
  observers; output `periphery-fem-start-worker-preview-symmetric-cpu-20261120.json`.
  At last poll iteration 15, residual 4.52e-5, ~1603 s. Its code predates later
  volume-audit additions; retain report but do not claim full source coverage.
- Standalone `39920`: END, symbolic p3/h1.25, no magnet observers; output
  `periphery-fem-end-worker-preview-cpu-20261120.json`. At last poll iteration
  12, residual 8.72e-4, ~1707 s. Same old-audit caveat.
- Standalone `5528`: START quadrature p3/h2, **earlier local-preconditioner**
  variant, output `periphery-fem-start-quadrature-h2-cpu-20261120.json`. Last
  poll iteration 5, residual .00883, ~180 s. It loaded the earlier volume
  diagnostic rule (2p+2), so do not count that audit as complete 2p+4 coverage.
- `17252` finished exit 0: two candidate tests, including three sphere subcases.
  `94658` finished exit 0: earlier local-preconditioner sphere test, 45.208 s.
  `29833` finished exit 1: removed deep-expression equivalence trial.
- Browser CUA initialized. Browser id 2 (IAB), original persistent tab 1 at
  3000, `currentTab` binding is its CUA wrapper. Active created test tab is
  `finalClusterTab` at 3002 with v2 recovery fixture. `browser` binding is the
  IAB browser. **No completion_summary yet**: browser testing is still in
  progress. On compaction, call cua.rewriteDocumentation before continuing.
  File-chooser automation stalled; using the existing local recovery loader.

## Verification and next work

Earlier full checks: 61 backend, 77 frontend, lint/build pass. After additions:
five bridge tests + six affected performance tests pass, eleven analysis tests
pass, optional geometry round trip test passes (frontend total should now be
78), two synthetic policy tests pass, actual warm-start/old-field isolation
worker test passes. Re-run full suites after final edits; do not claim 62/78
until actually run. Latest build still has its pre-existing large-chunk warning.

Next: poll live handles; finish quadrature cluster comparison; wire candidate
only if verified; test real CPU worker poses/caching/cancellation and all 20
browser motion frames/playback/scrubbing. Confirm field lines/arrows/sensors use
the same full scene field. Record explicit extrapolation warnings/strict QA
failures, not fake physical qualification. Finish launch/save/open regression,
docs/timeline and user-facing browser proof. Keep goal active until a working
version and actual cluster test are achieved. No Git commit/push was requested.
