# CPU nonlinear-solver optimization study — 2026-11-21

This change optimizes the optional CPU quadrature FEM worker. The default
Magpylib-5/linear service is unchanged. No GPU runtime, driver, security policy,
dependency installation, cloud service, project geometry, material curve,
magnet polarization, motion target, mesh quality or integration rule was changed.

Implementation and numerical verification are complete; **performance rollout
remains opt-in**. Exact material/memory work saves substantial solve memory.
The large-cluster residual-only transfer trial was numerically correct but
slower and used more CPU. The final conservative guard rejects that seed.
Clean final performance qualification remains pending; existing live services
were not restarted.

## Implemented mechanisms

1. **Solution transfer:** reuse a same-mesh solution with applied-field lift
   compensation; across preview/refined meshes, interpolate the previous
   reduced air potential. Inside material, project the **combined total
   potential** (`old unknown + old lift`) and subtract the target lift, replacing
   material and shared-interface degrees of freedom together. Separate
   projections destroy the cancellation of the old decomposition on unrelated
   meshes. H1 projection of the air unknown is an explicit alternative.
   Compare the nonlinear equation residuals of transfer and the original cold
   linear guess on the same target mesh. The final conservative rule requires
   **both lower residual and lower energy**; neither alone reliably predicted
   work in the actual cluster. Otherwise use the original cold guess.
   Transfer is an initial
   guess, never a replacement for converging the target problem. The small
   fixture initially showed slower interpolation; this is why a guard exists.
2. **Adaptive inner solves:** use bounded residual-history forcing for
   intermediate conjugate-gradient corrections (maximum 0.01). Check the full
   equation after each inner solve, tighten/retry when the preconditioned norm
   is insufficient, and use fixed precision near convergence. Keep a separate
   `1e-5` assembly/operator identity guard; intentionally loose intermediate
   solves must not mask the earlier integration-site SIMD defect.
3. **Exact material/memory work:** batch constitutive tensors in 65,536-site
   chunks instead of creating several whole-volume `N × 3 × 3` arrays; retain
   one bulk-evaluated vector gradient, reuse it for J, tangent and energy at the
   same potential, and invalidate it on every potential update. Prepartition
   material owners and cache the unchanged PCHIP energy antiderivative. All
   quadrature sites and the exact original law remain present.
4. **Ownership:** retain at most two accepted worker states under the existing
   1,500,000-DOF budget, except one oversized current state. Failed strict or
   cancelled solves do not replace the last accepted transfer source. Eviction
   also releases a prepared-state pointer that would otherwise outlive its LRU
   owner. Quality-specific legacy voxel arrays do not invalidate a mesh built
   from the unchanged exact surface/STEP snapshot.
5. **Native initialization factors:** release cold-start/projection matrices,
   BDDC factors and scratch functions before cell-tangent Newton work. Those
   factors have no role in the subsequent iteration; retaining them until the
   function returned unnecessarily overlapped their allocation with Newton's
   matrices. The optional frozen-preconditioner path still keeps its factors.
6. **Quality-aware accepted cache:** prefer an already accepted target-order
   mesh/field from the bounded cache over cross-quality projection. A recent
   refined result no longer hides an available preview needed by the next edit.

Adaptive forcing is used only when at least one constitutive law is nonlinear.
Purely linear materials retain fixed-precision inner solves: their Jacobian is
constant, and loose corrections would merely create extra outer assemblies.

`backend/quadrature_reference.py` freezes the previous implementation. Do not
edit it to improve comparisons. The fallback selector is
`FLUXLAB_FEM_OPTIMIZATIONS=reference`; optimized mode is selected explicitly with
`start-cpu-simulator.ps1 -Optimizations optimized` during qualification. The
normal reference engine's numerical defaults remain `1e-8` inner/nonlinear;
optimized mode uses `1e-10` inner and `1e-11` nonlinear terminal controls. The
stronger terminal controls were necessary to meet the strict output comparison,
not a relaxation of any field or force gate.

## Fixture and measurement contract

The untouched Periphery CPU v2 project has four D3.2 × 1.5 mm N35 magnets
(Br 1.195 T), the exact 904.812741 mm³ steel solid and the existing 20-frame
hinge-plus-seating motion. There are no physical sensor objects in this project.
The study uses 35 fixed **virtual** B probes and all four magnet force/torque
vectors, integrated on the same 50 µm-offset air surfaces (64 angular × 24 Gauss
quadrature). It verifies that those surfaces contain no material polarization.
Input hashes and actual frontend-exported transforms are recorded in each JSON.

Preview retains p3/h2 mm; refined retains p4/h1.6 mm; both retain three edge
layers and integration order `2p + 4`. Identical target mesh hashes, DOFs,
element counts and probe positions are required. Timing runs are sequential,
fresh-process, four NGSolve threads, OMP/OpenBLAS one thread. They are single
paired observations, not median/p95 claims or controlled hardware guarantees.

**Important resumed-run contention:** a read-only two-second process-CPU sample
at 12:35 PST found a competing foreground application using about 4.61 of the
eight CPU cores while the FEM job used about 1.92. Its recorded start time was
11:45:27 PST, after the 02:00–04:21 baseline runs. It was left untouched. Thus
resumed wall times must not be advertised as matched-load speedups or regressions
against the earlier baselines. Raw CPU time and sampled memory are still
reported, but this is not a controlled CPU/cache-bandwidth experiment. The
optimizer remains opt-in pending clean performance qualification.

Measured time includes the FEM core plus separately measured model construction.
It excludes diagnostic sampling, force integration and reference verification;
mesh fingerprint preflight/curving is also outside this timing. Preview seed
preparation and any independent reference polish are reported separately. Memory
is working set sampled every 100 ms **during the timed solve**, not whole-app
peak memory, a retained-heap measurement or proof that every leak is eliminated.

Comparison gates against a separately tightened, unchanged reference are:

- B: relative `1e-10`, absolute `1e-12 T`.
- Force components: relative `1e-10`, absolute `1e-10 N`.
- Torque: relative `1e-10`, absolute `1e-12 N m`.
- J peak/mean: relative `1e-10`, absolute `1e-12 T`.
- H peak: relative `1e-10`, absolute `1e-6 A/m`.
- Source-exceedance site and volume fractions: relative `1e-10`, absolute `1e-12`.

The source-coverage comparison gate means **equivalent exceedance fractions**,
not that those fractions are zero or that the physical material data covers a
scene. START retains its explicit out-of-source-range warning.

Original-default output differences are also reported, rather than equating a
loosely stopped Newton root with a much more tightly converged one.

## Early same-load START observation

This earlier optimizer revision predates the final initialization-factor cleanup
and the resumed desktop contention. It is not the final-source benchmark.

| START / preview | Old defaults | Reference at matched tighter controls | Optimized |
|---|---:|---:|---:|
| Measured FEM + construction | 309.740 s | 447.415 s | 272.701 s |
| Solve CPU time | 1042.61 s | 1290.19 s | 793.77 s |
| Sampled solve peak working set | 5716.36 MiB | 6065.80 MiB | 3534.25 MiB |
| Newton updates | 14 | 15 | 16 |

The optimized observation is **12.0% faster than the old defaults**, or 39.0%
faster (1.64× throughput) at matched tighter controls. Solve-phase peak working
set is 38.2% lower than the old defaults, or 41.7% lower at matched controls.
Maximum difference from the tight reference is `7.49e-16 T` at the probes,
`6.05e-14 N` in force components and `9.00e-17 N m` in torque. All comparison
gates pass. Maximum probe difference from old defaults is `2.42e-11 T`.

This is **not** a claim that the provisional force is physically correct.
START retains the original sharp-edge source-range extrapolation and warning.

## Completed final cluster measurements

| Case | Original wall | Measured candidate wall | Solve CPU seconds, original → candidate | Sampled solve peak MiB, original → candidate |
|---|---:|---:|---:|---:|
| START preview, final cold optimizer | 309.740 s | 363.778 s* | 1042.61 → 806.70 | 5716.36 → 2915.23 |
| END refined, residual-only transfer experiment | 1238.938 s | 1791.701 s* | 3418.17 → 4261.45 | 13596.82 → 7778.44 |
| Warm preview frame19, early matched pair | 69.366 s | 68.597 s | 163.88 → 147.00 | 5013.65 → 2917.53 |

`*` The resumed candidates ran with the confirmed competing foreground load;
these wall columns are not clean matched-load speed comparisons. START uses
49.0% less sampled solve memory; refined uses 42.8% less. START CPU time falls
22.6%, whereas the transferred refined trial uses 24.7% MORE CPU and 34 versus
22 Newton updates. That is a real iteration/work regression, not something to
attribute solely to scheduling. Warm elapsed time is essentially unchanged,
with 41.8% less sampled solve memory.

The refined experiment separately prepared a preview in 445.275 s (CPU931.25 s,
peak2938.72 MiB). Its frozen-reference equation verification took another
53.178 s, initialized from the candidate root, not cold. Neither cost is hidden
in the refined column. No universal speedup is claimed.

START passes all original strict field/force/torque/material/exceedance
equivalence gates against an independently cold-solved tight reference:
maximum B difference `1.43e-15 T`, force component `2.53e-14 N`, torque
`2.04e-17 N m`. Its difference from the old loose defaults is `2.42e-11 T`.
END passes the same strict gates against the separately solved frozen-reference
equations: B `1.31e-15 T`, force `3.75e-15 N`, torque `4.86e-18 N m`. It also
matches the earlier **independently cold-started optimized** root to `5.14e-16 T`
and `1.51e-15 N`; that additional control is not mislabeled as a cold frozen-
reference run. Difference from original defaults is `8.06e-12 T` / `3.26e-11 N`.
These numbers describe numerical agreement, not physical measurement accuracy.

**Final policy after this experiment:** accept transfer only when BOTH target
residual and energy improve. Thus the known poor Periphery seed is rejected,
while the independent nonlinear fixture still accepts transfer and converges
in five rather than eight updates with strict fields passing. The final
guarded-cold refined fallback was not retimed end-to-end; the 1791.701 s number
belongs to the explicitly accepted residual-only experiment, not a claimed
production-policy speed. Reference mode remains the default.

Raw successful comparisons are `outputs/fem-opt-start-final-comparison-v2-20261121.json`
and `outputs/fem-opt-end-refined-comparison-v5-20261121.json`; previous failed
comparisons, cancellations and source/mesh hashes remain alongside them.

An extra experimental compatibility diagnostic incorrectly tried to turn the
old global residual tolerances into component-wise field-error bounds. The
independent tight START control disproved that assumption: candidate and tight
reference agree to1.43e-15 T while both differ from old loose defaults. That
unsupported diagnostic was removed, with its failed report preserved. The
ORIGINAL strict comparison limits above were never widened. Old-default deltas
remain explicit rather than being hidden or presented as physical error bars.

Final validation: 81 frontend, 65 backend, 15 analysis and five hinge tests;
ten optimizer controls covered across full/targeted runs, six original FEM
controls, four cache/ownership policy checks, two coverage-policy checks and
two real private-worker integration tests. The focused final transfer test
asserts that transfer is actually selected (not merely a successful cold
fallback). Lint, production build, compilation and final whitespace checks
pass; the build retains its existing large-chunk warning. No browser/UI change
was needed. Physical force convergence and bench validation are still pending.

## Retained failed trials

The first combined trial used small native gradient-evaluation chunks without
gradient reuse, a looser forcing cap and old inner precision. It used 3361.83
MiB versus 5716.36 MiB but gave only about 3.8% wall improvement. Its probe gate
failed (`1.32034e-12 T` maximum difference from its independently polished
reference); force/torque/material/coverage gates passed. It was not enabled.
The revision retains native bulk gradient evaluation and caches its result,
uses a 0.01 forcing cap and tighter applied-potential/terminal solves. No gate
was widened. Failed harness runs and the unsafe native-SIMD injection that
ended an isolated test process are preserved as failures, never counted as
passing solver evidence; the numeric operator-guard test avoids that path.

The first full refined transfer trial also failed performance: 1403.287 s
versus 1238.938 s for the current default reference, plus a separately charged
437.437 s preview seed. Its H1 projection cost 227.267 s and produced residual
0.09883 versus cold 0.05956, so the residual guard rejected it. Peak sampled
solve memory was 11201.77 versus 13596.82 MiB. Force/torque/source-exceedance
equivalence passed; field and material-peak checks failed (B maximum
`8.06e-12 T`, peak-J delta `2.18e-9 T`). That comparison used the original
`1e-8` applied-field precision versus optimized `1e-10` precision; a small final
Newton residual had incorrectly caused the reference harness to skip tightening
the applied-field lift. The revised harness always recomputes that lift when
needed. Original reports and failures are preserved.

The first H1 formulation also corrected only an interior lift-gradient term,
omitting the shared-interface scalar correction used by same-mesh warm starts.
The revision transfers the continuous unknown first, applies the proper lift
correction, defaults to cheaper interpolation and uses the convex energy rather
than mesh-dependent Euclidean residual noise to choose its starting state.
That energy-based selection was an intermediate experiment. Once
total-potential transfer repaired the cancellation defect, the actual
cluster transfer residual fell to 0.009973 versus cold 0.05956. The energy metric
still ranked that state worse, so this initialization-only experiment was
rejected and stopped without a target result. The final rule restores the
original lower target-equation residual criterion for the measured v4 trial.
After that trial regressed in iteration/CPU work, the FINAL conservative rule
requires improvement in BOTH metrics. This changes initial-guess selection
only; all final convergence and output-comparison gates are unchanged.
The first interpolation-only revision still separately projected its two
canceling components. Its energy guard rejected residual 0.23742 versus cold
0.05956. That redundant cold fallback was cancelled after initialization and is
recorded as a cancelled diagnostic, not a completed timing/accuracy result.
Transferring total material potential together fixes this on the independent
nonuniform fixture: initial residual 0.01862 versus cold 0.39528; five versus
eight updates; strict field equivalence passes. Final cluster verification is
recorded separately below when complete.

The first warm frame-19 comparison passes every gate: 69.366 s reference versus
68.597 s optimized (no meaningful established speedup), with sampled solve
peaks 5013.65 versus 2917.53 MiB, a 41.8% reduction. Maximum B difference is
`1.88e-15 T`; force-component difference is `9.27e-15 N`. Those runs predate the
native-initialization-factor release. Their independent preview seed costs are
480.43/564.15 s and are not hidden in the incremental frame timings.

An explicit `--reference-polish` can independently solve the frozen reference
equations starting from a candidate root at the matched applied-field precision.
Its separately recorded time, initialization and absolute convergence check are
reported honestly: it is **not a second cold solve**. `--verification-report`
allows that separately identified reference-equation result to be used for
strict numerical comparison while preserving the original cold baseline time
and original-default output differences.

## Reproduction

Named fixes: `FL-FEM-TRANSFER-LIFT-001` (preserve total-potential cancellation),
`FL-FEM-INIT-FACTORS-LIFETIME-001` (release unused native factors),
`FL-FEM-QUALITY-CACHE-001` (reuse an accepted target-quality state),
`FL-FEM-LINEAR-INEXACT-001` (avoid extra inexact iterations for constant laws),
and test-harness `FL-FEM-REFERENCE-PRECISION-001` (verify the applied-field lift
at the declared precision, not merely the final Newton residual).

Use `.venv` to normalize the project with the actual API schema:

```powershell
.\.venv\Scripts\python.exe tools/analysis/export_cpu_benchmark_scenes.py PROJECT.fluxlab TRANSFORMS.json outputs/SCENES.json
```

Use the isolated CPU environment for sequential numerical runs:

```powershell
.\.venv-material-validation\Scripts\python.exe tools/analysis/profile_cluster_optimizations.py PROJECT.fluxlab TRANSFORMS.json outputs/reference.json --mode reference --frame 1
.\.venv-material-validation\Scripts\python.exe tools/analysis/profile_cluster_optimizations.py PROJECT.fluxlab TRANSFORMS.json outputs/optimized.json --mode combined --frame 1
.\.venv-material-validation\Scripts\python.exe tools/analysis/compare_cluster_optimizations.py outputs/reference.json outputs/optimized.json outputs/comparison.json
```

For refinement add `--quality refined --frame 20`; for preview-to-refined
transfer add `--mode transfer --initial-frame 20 --initial-quality preview`.
`--accuracy verification` measures the reference at the optimized terminal
controls. `--default-reference` keeps a separate original-default report in a
comparison. Scripts refuse to overwrite evidence and reject incomplete runs.

## Remaining physical limitations

This study tests numerical equivalence and performance, not force mesh
convergence, measured stock-steel B-H data, hysteresis, physical bench agreement,
contact dynamics or a hardware-qualified magnet diameter. Preview START still
exceeds the sourced H range in a tiny sharp-edge region. END source coverage
does not by itself establish force accuracy. See `steel-force-validation.md`.

The remaining work is clean, uncontended performance qualification and further
transfer/globalization tuning, not a claim that the material/force physics has
been bench-qualified. Use `start-cpu-simulator.ps1 -Optimizations optimized` only
as an explicit choice. Existing occupied services are never killed by the
launcher; choose unused `-WebPort/-ApiPort` values or stop/restart the owned CPU
instance normally. `-Optimizations reference` remains the default/fallback.
