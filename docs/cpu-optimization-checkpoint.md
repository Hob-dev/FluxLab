# CPU optimization implementation checkpoint

## FINAL handoff — 2026-11-21 13:12PST

Implementation/numerical verification finished. PERFORMANCE ROLLOUT IS STILL
OPT-IN: reference remains default. No live services, user projects, Fusion,
drivers/security/cloud/dependencies or Git commits/pushes were changed.
No numerical/test jobs remain active. Main3000/8000 and CPU3002/8003 are healthy
old live instances and were deliberately not restarted; CPU8003 health still
has no optimizer-mode marker. Use a normal owned-instance restart or unused
ports to activate -Optimizations optimized, never kill unrelated listeners.

Read docs/cpu-solver-optimization.md for the authoritative completed report,
raw artifact names, failed/cancelled trials and explicit qualification limits.
Frozen reference file SHA256 remains
A08C7BB3548BA9746B4510B20C6754C208860FBEE0C6F2066BCF6BA9FE38B0C7.
Original Periphery project SHA remains
76f821fe0eb5a25fb541945e06e4777ed64d7249fac05bad8a3607d873929631.

Final production policy requires BOTH lower target-space residual and energy
before using a cross-quality transfer; the residual-only v4 trial was accurate
but regressed22->34updates and3418->4261CPU-seconds, so the poor Periphery seed
is now rejected. Correctly project TOTAL material potential before subtracting
the new lift and replacing material/shared-interface DOFs. Same-quality accepted
cache states are preferred over projection. Pure-linear laws use fixed inner
precision. Material batches/gradient cache and native-factor release stay exact.
Failed strict/cancelled states do not replace accepted ownership; LRU eviction
clears an extra prepared owner. No mesh/order/quadrature/law changes.

Final START (no transfer):363.778s raw wall/806.703CPU-s/2915.23MiB sampled peak,
vs original309.740s/1042.609CPU-s/5716.36MiB. Numerical deltas vs independent
cold tight reference: B1.43e-15T/F2.53e-14N. Old-default Bdelta2.42e-11T.
Refined residual-only experiment1791.701s/4261.453CPU-s/7778.44MiB vs original
1238.938s/3418.172CPU-s/13596.82MiB. Preview445.275s and independent-reference
polish53.178s separately charged. B1.31e-15T/F3.75e-15N vs frozen equations;
also matches an independent cold optimized root to5.14e-16T/1.51e-15N.
Final guarded-cold refined fallback was NOT retimed end-to-end. Warm control
69.366->68.597s, peak5013.65->2917.53MiB (earlier revision). No universal speedup.

Resumed tests were contended: another app started11:45:27 and used4.6CPUcores
at12:35; left untouched. Thus current wall comparisons are NOT matched-load
speed qualifications. Early same-load START revision improved309.740->272.701s
but predates final factor cleanup. Keep all these scopes distinct.

Validation:81frontend/65backend/15analysis/5hinge PASS; ten optimizer controls
covered through full/targeted runs, original6FEM,4cache/ownership,2coverage,
2real private-worker checks PASS. Final guarded fixture explicitly asserts
transfer accepted and five vs eight updates; forced H1/interpolate also passed.
Lint/build/compileall/whitespace PASS (existingchunk and line-ending warnings).
Extra ad-hoc old-default component-bound heuristic was mathematically invalid
and removed; failed report preserved. ORIGINAL strict numerical gates unchanged.

No browser work occurred in this request, so no CUA completion summary is due.
Physical force/mesh/stock-steel qualification and START source-edge coverage
warnings remain exactly as before. No all20-optimized-frame or bench claim.
Historical in-progress handles below are obsolete; do NOT resume them.

User request 2026-11-21: implement solution transfer, adaptive inner tolerances
and material/memory optimizations; test the real cluster against the current
solver. No GPU/cloud/security changes, project/Fusion edits, commits or pushes.
Repository remains dirty on ai/cad-assembly-import; preserve earlier work.

## Latest12:40PST — accepted final transfer; desktop contention confirmed

CURRENT exec42748 PS14572/native20944: END v4 accepted corrected transfer.
Initial residual.00997275 vs cold.0595554, projection7.04s. At update12,
residual.00137219, elapsed871.94s. Output prefix ...transfer-v4-20261121.
No other numerical job active. Queued final pipeline is NOW exec39545,
waiting PS14572 (NOT old39545/38204 alternatives): v4 compare -> final START
combined -> START compare -> new linear + cross-transfer tests -> real worker2
-> full backend (now65 after added health test) -> compileall.
Any failure stops pipeline. Mode defaults remain reference; no service restart.

IMPORTANT performance qualification: read-only2s CPU sample at12:35PST found
Fortnite using4.609cores and solver1.917 of8logicalCPUs. Process start11:45:27,
AFTER original02:00–04:21 baselines. It was left untouched; do not stop/reprioritize
or ask user to intervene. Evidence outputs/fem-opt-desktop-contention-20261121.json.
Resumed wall times are NOT controlled same-load speedup/regression measurements.
Report raw wall/CPU/memory with that caveat. Keep optimized mode OPT-IN pending
clean performance qualification, even if numerical gates pass. Original early
START comparison predated this contention but is an earlier optimizer revision.

Final source transfer algorithm: interpolate old reduced potential in air;
replace material/shared-interface DOFs with projection of old TOTAL potential
(old gf+old lift) minus target lift, preserving cancellation. Guard is restored
original lower TARGET-EQUATION RESIDUAL (energy retained only diagnostic/line
search). No output/convergence/mesh/material acceptance limits were changed.
The energy-selection v3 trial aborted before a target result; its reports stay.
Nine controls+old6+ownership3+coverage2 passed; final pure-linear control pending.
Full81front/64backend/15analysis/5hinge +lint/build passed earlier (existingchunk
warning). New health-mode test adds a65th backend test; queued final run covers it.

No browser work this turn (no UI change). Main3000/8000 and CPU3002/8003 remain
old live services, untouched. Originalproject/Fusion/security unchanged. Need
finish final numeric/tests, report/README/AGENTS/timeline, syntax/whitespace;
be explicit no physical force qualification and no clean final speed claim.

## Latest12:21PST — final rerun in progress

Final total-potential transfer reduces actual cluster initial residual to.009973
vs cold.05956. V3 energy-selection experiment rejected it (energy ranks air/gauge
and stiff material error differently); --require-transfer stopped that run
WITHOUT a target result. Its .seed.json and .failure.json remain. This was an
INITIAL-GUESS experiment, not a failed final-root accuracy result.

Restored ORIGINAL lower-target-equation-residual guard after fixing transfer;
energy remains diagnostic/line-search-only. Final convergence/output gates are
UNCHANGED. New9 mathematical controls passed before that selection-rule restore;
small fixture was accepted under both criteria. A tenth pure-linear control
and cross-transfer control are queued for after timings.

ACTIVE numerical exec42748, PS14572/native20944: final END v4 preview seed ->
refined transfer -> independent frozen-reference equation polish. Prefix
outputs/fem-opt-end-refined-transfer-v4-20261121. Seed update8/171s at12:21PST.
No other CPU jobs active. Do not change numeric source during timings.
Queued exec39545 waits PS14572 then:
1 v4 compare with explicit .verification.json, original old-default baseline;
2 final START combined (outputs/fem-opt-start-final-combined-20261121.json);
3 compare to tight START + old-default START separately;
4 new linear + cross-transfer controls, real worker2, full backend64, compileall.
Any failed gate stops that pipeline. Sessions2567/38204 are finished; the latter
stopped because v3 had no completed target JSON, correctly not counting a pass.

Full81 frontend/64 backend/15 analysis/five hinge + lint/build PASS earlier in
session2567 (before the new pure-linear adaptive-disable branch). Original6
controls PASS89.95s, new9 PASS132.02s, ownership3/coverage2 PASS. Real optimized
worker2 PASS70.11s before linear safeguard. Geometry CLI PASS all five magnetic
bodies/four rotations/1e-12. The only added numerical change since those suites
outside cross-transfer selection is disabling inexact inner solves for purely
linear laws (constant Jacobian); it needs the queued new focused and worker tests.

V3 optimized preview seed completed479.391s, CPU933.797s, peak2925.29MiB;
not a refined result, no speed claim from it. All original default/candidate
failed reports remain. No service/project/Fusion/security changes or commits.
Modes still reference by default. CPU3002/8003 and main3000/8000 untouched.
Need final comparisons, remaining tests, README/AGENTS/report/timeline update,
syntax/whitespace and optional health/API smoke. No browser work this task.

## Latest12:09PST (current authoritative handles)

V2 interpolation transfer also rejected: residual.2374, energy.001577 vs
cold.05956 / -5.755e-5. Stopped ONLY owned numerical child14704 after verifying
its exact benchmark command, at12:00:53; no completed target pass claimed.
outputs/fem-opt-end-refined-transfer-v2-20261121.cancelled.json preserves this.

Root fix: transfer TOTAL material potential (old gf+old lift) together, minus
new lift, replacing material/shared-interface DOFs while preserving air's
reduced potential. Separate global-old-gf and regional-lift projections lost
their cancellation. This fix now passes forced interpolate AND H1 tests, and
the small guarded nonlinear transfer starts residual.01862 vs cold.39528,
five vs eight updates, strict fields pass. Original6 controls PASS89.95s;
new9 controls PASS132.02s, policy3 PASS, coverage-policy2 PASS. Queue13641
then stopped because verify_cpu_geometry requires a project argument; later
tests from that queue were NOT run. Corrected continuation is session2567.

Session2567: geometry project CLI PASS (five bodies/four rotations/1e-12),
real optimized private worker2 PASS70.11s incl cancellation/cache/old-state
isolation. Full backend64, analysis15, hinge5, frontend81, lint and build PASS
(exit-code-gated pipeline reached benchmark; build retains old chunk warning).
During the worker test, pure-linear law showed avoidable extra inexact Newton
updates, so source now disables adaptive INNER iterations when no part has a
nonlinear curve, retaining exact material batching. A tenth focused test was
added; it and real worker2 must be rerun after the benchmark. Other9 nonlinear
controls are unchanged by that branch.

CURRENT NUMERICAL: same session2567 now runs final END refined v3, prefix
outputs/fem-opt-end-refined-transfer-v3-20261121, with --require-transfer,
--seed-mode optimized, --reference-polish. Seed started12:08PST, update1/29s
at12:08:29. No other numerical jobs active. Full tests finished BEFORE timing.
Do not launch CPU tests concurrently. Source numerical files frozen now.
Original CPU3002/8003 and main3000/8000 services still untouched/old runtime.

Next: finish v3, compare against original refined reference using explicit
--verification-report ...v3.verification.json (frozen equations independently
polished from candidate root, not a second cold solve; separate cost). If good,
time final START combined against already-completed tight START reference,
then new linear test + real worker2, final docs/timeline, syntax/whitespace/API
smoke/default activation decision. No browser needed (no UI changes).

## Latest11:52PST — continuation after user interruption

User interrupted at03:30PST, then said continue at11:45PST. Background pipeline
33619 completed04:20; regression queue26646 stopped on a comparison FAIL, so
NONE of its later regressions ran. Do not count them as passes.

- END refined reference completed1238.938s total, peak13596.82MiB,22 updates.
- First H1 transfer trial was WORSE:1403.287s plus437.437s preview seed;
  guard rejected projected residual.09883 vs cold.05956. Projection alone227s.
  Peak11201.77MiB. Field/material gates vs old-inner1e-8 reference FAIL
  (B8.06e-12T; Jpeak2.18e-9T delta), force/torque/coverage equivalence PASS.
  Reports fem-opt-end-refined-reference/transfer/comparison-20261121.json.
- Warm frame19 pair PASSES all gates:69.366s reference vs68.597s optimized,
  sampled peak5013.65 vs2917.53MiB, field delta1.88e-15T. Preview seed costs
  are separately480.43/564.15s. Do not claim significant warm speedup.

New source corrections (not yet enabled): default cross-mesh method is cheap
interpolation, H1 optional projection now transfers old continuous unknown then
applies proper shared-interface lift correction (not interior-gradient-only).
Guard chooses lower actual convex energy, since unrelated-mesh Euclidean
residual noise was a poor initial-state metric. Release UNUSED initial and
projection BDDC/matrix references before Newton in cell-tangent mode. Keep the
same equations/mesh/quadrature/laws. Optimized mode remains opt-in/reference
default until final testing.

Reference harness now always recomputes the applied-field lift at1e-10 during
verification, even if nonlinear residual had already passed. Optional candidate
--reference-polish independently solves the frozen equations from the candidate
root; its cost/initialization are explicit, NOT a fresh cold verification. The
comparator accepts explicit --verification-report and verifies identity and
absolute convergence without widening gates. Old failed reports are preserved.

ACTIVE numerical exec22924: END preview seed (optimized) then refined v2 cheap
transfer plus separate frozen-reference polish. Output prefix
outputs/fem-opt-end-refined-transfer-v2-20261121. Seed at Newton3/77.7s11:51PST.
No other numerical job active. Do not run CPU tests during its timing.

New 8 optimization controls PASS77.28s (93351), including independent nonlinear
spheres. After that, a ninth test was added to force both transfer methods on
small fixture; not run yet. Three worker ownership-policy tests now PASS.151s
after fixing their mock factory to return independent Magpylib parts (initial
mock reused an already parented Cuboid; not a production bug).
Full old6/new9/policy/API/frontend/backend/lint/build still need final run.
No service/project/Fusion/security changes or commits/pushes. Main3000/8000 and
owned CPU3002/8003 remain running old code. Original project SHA unchanged.

## Latest at03:15PST (supersedes historical job handles below)

START revised cached combined PASSES all gates. Reports:
outputs/fem-opt-start-reference-verification-20261121.json,
outputs/fem-opt-start-cached-combined-20261121.json and its comparison.
Measured total447.415s reference at matched tighter controls vs272.701s
optimized; old-default reference-v3 total309.740s. Peak6065.80/3534.25MiB
matched, old-default5716.36MiB. B max7.49e-16T/F6.05e-14N vs tight root;
old-default B delta2.42e-11T. One paired observation, not median/p95.

CURRENT active exec33619 is a serial PowerShell pipeline:
1 END refined old-default reference (started03:09PST, Newton5 at326s);
2 END refined optimized transfer, with END preview reference preparation;
3 frame19 warm reference at verification precision, seeded by preview20;
4 frame19 warm combined candidate, separately seeded by preview20.
All outputs prefix outputs/fem-opt-...-20261121.json. No other numerical job
should run concurrently. Source numerical files are frozen during this pair.
Session58411 finished; do not poll it (unknown ID after completion).

New tools/analysis/verify_worker_optimization_policy.py (3 mocked policy tests)
and test_cluster_optimizations.py (3 comparison-evidence tests) are written,
NOT run yet. Latest original six quadrature controls still predate q cache;
new seven passed with q cache. Run all after timed pair, plus real worker in
optimized mode, full backend/frontend/lint/build. Launcher now normalizes
case-insensitive PS options and verifies all identity/mode fields at readiness.
Defaults remain reference; no service activation/restart has happened.
New docs/cpu-solver-optimization.md records START evidence and pending work.
Original project SHA confirmed unchanged at03:14PST. CPU AMD9800X3D8cores,
RAM31.11GiB. Main3000/8000 and CPU3002/8003 untouched/old runtime.

## Code implemented, not yet enabled by default

- backend/quadrature_reference.py preserves the complete previous scalar
  quadrature solver before these edits. Do not modify it to improve comparisons.
- backend/fem_optimizations.py: bounded material batches (default65536 sites),
  cached material energy antiderivatives, prepartitioned owners, and inexact
  Newton forcing. No integration sites/order or material law changes.
- backend/quadrature_fem.py: optional exact batching/energy reuse, adaptive CG
  tolerances with terminal fixed-precision steps, independent1e-5 assembled vs
  full-operator consistency check even when intermediate solves are inexact.
  Supports cross-mesh/order transfer using interpolation or H1 projection,
  compensating applied-field lifts. A guard computes the original cold-start
  residual too and chooses transfer only when better. Quality meshes remain
  p3/h2mm and p4/h1.6mm with the same2p+4 integration.
- Worker/launcher accept FLUXLAB_FEM_OPTIMIZATIONS=reference|optimized (launcher
  -Optimizations). Default remains reference until cluster gates pass. Optimized
  mode uses nonlinear_tol1e-11, stricter than the old1e-8 default; this is needed
  for strict output equivalence, not a relaxed accuracy gate. Transfer keys omit
  only unused legacy physicsVertices/tetrahedra/quality, retaining actual
  surface/snapshot/material/pose. Failed strict solves no longer replace the
  prepared state; evicted prepared owners are released.

## Preliminary controls and failures

Exact batched point values/tangents/energies match the original at1e-14 on mixed
linear/nonlinear, zero-field and saturation-tail arrays. The nonuniform fixture
at old stopping precision differs after adaptive iteration by~7.66e-11T; the
strict rtol1e-10/atol1e-12 field gate correctly failed. With BOTH reference and
candidate converged at nonlinear_tol1e-11, maximum difference is2.95e-14T and
the same gate passes. Do not hide the old-default discrepancy or compare loose
and tight roots as if bit-identical. An attempted native broken-SIMD injection
ended its isolated unittest process (session58423 exit1); it was NOT a pass.
The replacement test injects discrepancy into the numeric consistency guard;
the solver's native SIMD tensor path remains disabled.

Simple interpolation was slower on the small cross-mesh fixture (15 vs8 Newton
updates). H1 projection reduced it to11, but was still slower. Therefore the
new transfer guard must be tested; do not assume transfer always wins. The most
recent transfer fixture passes strict fields after tightening both final roots,
but that run predates adding the cold-vs-transfer guard. Re-run the six new
controls plus the original six quadrature controls before enabling anything.

## Live jobs / artifacts at 02:21 PST

- Latest02:54PST: active serial pair is session58411: START reference at
  verification precision (linear1e-10/nonlinear1e-11) followed by revised
  combined candidate. Output names fem-opt-start-reference-verification-20261121
  and fem-opt-start-cached-combined-20261121.json. No other CPU job is active.
  New seven controls pass (67116,19.14s), including cross-mesh gradient identity.
  MaterialBatches now keeps one full vector gradient for native parallel
  evaluation, reuses it across J/tangent/energy at identical potential, eagerly
  computes J+tangent once, and explicitly invalidates on ALL potential changes.
  Large transient3x3 tensors remain batched65536 sites. Inexact forcing max was
  reduced from.1 to.01 after real-cluster iteration tradeoffs; worker optimized
  precision is linear1e-10/nonlinear1e-11. Defaults remain reference pending
  successful comparisons. Do not modify numerical source during paired runs.

- Completed first real paired trial (19126): reference-v3 core308.94s +.80s
  model prep, peak5716.36MiB; old combined core297.44s +.82s model prep,
  peak3361.83MiB (about41% lower), only3.8% observed wall gain because18 vs14
  Newton updates offset cheaper inner solves. Force/torque/material/coverage
  gates pass, but field gate FAILS: max1.32034e-12T vs separately polished
  reference at old linear1e-8 precision (vs original default only8.1771e-13T).
  This failed trial is NOT enabled or presented as passing. Preserve JSONs
  fem-opt-start-reference-v3, fem-opt-start-combined and its comparison.
  Applied-potential solves also need higher precision for a stable tight
  reference; latest pair uses the frozen unchanged reference implementation at
  the same stronger controls as the candidate. Original-default stats/data
  remain separate; comparator --default-reference can report both deltas.

- Update02:35PST: clean START reference-v2 completed numerical solve307.72s
  and saved outputs/fem-opt-start-reference-v2-20261121.default.json, but the
  later mesh fingerprint assumed uniform tetrahedra and failed on mixed
  tetra/prism/etc cells. Failure JSON is preserved; no completed comparison is
  claimed. Fixed mixed-element hashing and moved mesh construction/fingerprint
  BEFORE the expensive solve. Two actual cluster mesh-only smoke runs match
  exactly:74e767c781a813dce8b0e5bf3234bf18a7e0b5684fe31809a4897e92a1b09c54,
  21,022 elements; ~.8s mesh prep. Fresh serial START reference-v3 -> combined
  benchmark is now running (new session in tool result). All prior numerical
  sessions have finished. The comparator charges separate model-preparation
  time and verifies35 probes, all4 force vectors, torques, material and source
  coverage. Do not treat a reporting failure as a solver failure or a pass.

- Update02:27PST: old six quadrature controls pass (session3352,74.96s). New six
  optimization controls pass (46348,18.74s), plus latest exact saturation-tail
  and independent operator-guard checks. H1 transfer on the small fixture was
  slower, so cross-quality transfer now compares its residual with the original
  cold linear guess and rejects the worse initial state. The guarded fixture
  passes strict fields; no forced-transfer speed claim. First cluster reference
  solve reached317.43s but its report's second Collection construction failed
  AFTER the solve/measurements;81316 is failed harness evidence, not a passing
  comparison. Fixed Collection reuse, and reference polishing now derives an
  absolute target from the cold initial norm to avoid demanding sub-roundoff
  warm convergence. The frozen reference implementation is unchanged.
  A clean serial START reference-v2 -> combined benchmark has now started;
  its new exec session is recorded in the adjacent tool result. No CPU controls
  will run concurrently with that paired timing. Comparator enforces identical
  project/mesh/quality and strict fields, forces, torque, materials and coverage.

- Session81316: real cluster START/preview/reference, at Newton10 /233s.
  Output outputs/fem-opt-start-reference-20261121.json, preserving raw old
  default run and a separately timed tighter reference polish. It overlapped
  a one-thread transfer unit test for~12seconds at its beginning, so use it for
  accuracy/screening, not an uncontaminated final speed claim. Repeat a serial
  paired reference for final performance reporting. No other numerical job is
  active now; controls43159/98524 failed as described;33976 transfer test passed.
- Original live3000/8000 and CPU3002/8003 remain untouched/running older code.
  Do not kill original services. Only activate/restart owned CPU services after
  testing and checking idle/ownership; no source reload has happened yet.
- tools/analysis/export_cpu_benchmark_scenes.py ran in .venv to export all40
  real-Pydantic normalized preview/refined requests. Artifact:
  outputs/cpu-v2-normalized-scenes-20261121.json. Do not import backend.main in
  the isolated CPU env (FastAPI intentionally absent there).
- tools/analysis/profile_cluster_optimizations.py runs a fresh-process config,
  records native working set (100ms sampling), wall/CPU, source/mesh hashes,
  fields at35 fixed probes, four Maxwell-stress force/torque vectors, material
  audits, and old-default vs tightly polished reference data separately. It
  refuses overwrite. Modes reference/material/adaptive/combined/transfer.
  Use --initial-frame20 --initial-quality preview --quality refined --frame20
  to compare the real preview-to-refined workflow, charging preview separately.
- Original project SHA remains76f821fe0eb5a25fb541945e06e4777ed64d7249fac05bad8a3607d873929631.
  CPU v2 project and actual frontend transforms are unchanged under Downloads
  FluxLab-Periphery-D3p2-20261119 and outputs/cpu-v2-motion-transforms-rotation-fixed-20261120.json.

Next: finish initial baseline; run new controls alone, then serial cluster
START/middle/END comparisons and refined END transfer comparison. Keep original
default and tight-reference accuracy deltas distinct, check exact mesh hashes,
all four forces, coverage warnings and numerical gates. Do not fit materials,
change poses/mesh quality or relax tests. Record timing sample counts honestly;
single paired runs are observations, not statistically established speedups.
Finish worker/cache/cancel/API regression, frontend/backend tests, docs/timeline
and (if browser used) proof screenshot plus CUA completion summary. No browser
work has begun during this optimization task; previous CUA summary is complete.
