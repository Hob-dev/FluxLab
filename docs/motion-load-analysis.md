# Magnetic loads along a prescribed motion

Prepare a motion with a magnet selected in **Force & torque analysis**. The
ordinary viewport, sensors, frame count, cancel, refinement and playback still
use the same motion pipeline. Measurement is off by default. A successful
preparation publishes all frames atomically; a failed refinement keeps the
previous prepared result. Output rows belong to the session and can be exported
as CSV; study settings do not modify the project's saved geometry or motion.
**Define hinge motion** is a distinct, explicit edit to a native magnet's
end target: its world pivot, unit axis and signed travel are saved in the project.

## What is measured

- Net force (N) and intrinsic torque about the physical magnet center.
- World-space torque about the chosen pivot, in N·mm:
  `T_pivot = 1000 T_center[N·m] + (center_mm − pivot_mm) × force_N`.
- Signed right-hand component about the selected axis: `dot(T_pivot, unit_axis)`.
  For a commanded hinge rotation, **restoring** is this component multiplied by
  `−sign(commanded_angle)`. Positive opposes pressing; negative assists it.
- By default the graph uses angle when a hinge or an aligned single-axis
  rotation exists. Generic multi-axis or translation paths plot against motion
  progress instead. Generic axis angles are relative to Start, unwrapped with
  adjacent frame increments assumed smaller than 180°; use enough frames.
- During a saved seating translation the reference pivot travels with the body.
  Signed axis torque remains available vs progress, but the angle plot omits
  sliding frames and no restoring-rotation value is assigned to them.
- A single-target study can hold the rest of the scene at Start. Objects with
  the same saved pivot/axis/angle/seating vector travel with the target; this
  is not a general CAD assembly constraint solver. CSV contains the vectors,
  world pivot/center, axis, progress, phase, angle, method, and material flags.

## Solvers and limitations

Permanent-only: external-source Magpylib volume force and torque, 4,000 target
mesh points (requested), 20 nm finite-difference step, excluding self-field.
Cylinders/cuboids and validated physical CAD cylinder snapshots are supported;
unsnapshotted arbitrary CAD magnets cannot be used as targets. Magnet-only
motion loads require physical cylinder snapshots for any additional CAD
magnet sources as well. Do not interpret interpenetrating solids as physical
contacts. A lone magnet has zero self-load.

Steel: CPU worker uses the **same solved field** as the frame. One closed 50 µm
air surface encloses the target; Maxwell stress of the total field minus the
target-only self-stress yields net load from steel **and the other magnets**.
Cylinder rule: 64 azimuthal × 24 Gauss nodes; box: 24 × 24 per face. An expanded
solid is checked for overlap with other magnetic bodies and the sampled surface
must be free of polarization. Insufficient clearance fails the study rather
than producing a misleading value. Material extrapolation warnings accompany
the frame; neither force nor torque mesh convergence is implied. Linear steel
previews deliberately do not produce a substitute torque curve. Operating
conditions and the material caveats in `steel-force-validation.md` still apply.

These are quasistatic loads, not a contact/friction/inertia model. They do not
predict operating time, impact or the force at a finger without its moment arm.

## Verification (2026-12-01)

- Browser: 20 frames with an ordinary 25° rotation; playback reached the final
  frame (0.32255 N·mm projected torque) and CSV contained 20 rows. A separately
  authored −20° hinge with offset pivot and single-group motion reported
  +0.5168 N·mm restoring torque at its last frame. These are UI test fixtures.
- Real eight-magnet reference: restored all eight 2 × 1.5 mm N35 magnets in
  memory, enabled them all, and used their saved ordinary pose interpolation.
  Measured 2West about its reconstructed equivalent world pivot
  (−6.539590, 0, −1.422309) mm and axis (0, −1, 0).
  Across 20 poses signed torque fell in magnitude from −9.219337 to −0.839757
  N·mm. Historical all-eight endpoints were −9.216630 and −0.839285 N·mm
  (differences <0.06%). This is not a one-key-only press or a measured bench curve.
- Steel prototype: independently checked exact STEP clearance of the expanded
  integration envelopes for 4 magnets × 20 saved poses. Minimum remaining gap
  was 0.0499 mm. Reprojecting the previously solved force/centroid-torque vectors
  for all four levers at both endpoints reproduced their archived hinge vectors.
  This is geometry and post-processing validation, **not** a fresh steel solve.
- Attempted the real single-West steel study. Windows Application Control
  blocked Netgen's native OpenCascade dependency while initializing the CPU
  FEM worker (4551). No new cluster steel frame, torque curve or bench match
  was obtained. Keep this gate open until the private worker and cluster test
  run on a supported installation. No policy change or GPU fallback was used.

`tools/analysis/verify_motion_load_reference.py --steel-project <v2.fluxlab>`
repeats the reference/replay with the local archived artifacts.
`tools/analysis/verify_cluster_motion_load.py <v2.fluxlab> <normalized-scenes.json>
--frames 1 10 20` uses the actual CPU API implementation and solves one key with
the other magnetic objects at Start. Set `FLUXLAB_NONLINEAR_CPU=1` and
`FLUXLAB_FEM_ENGINE=quadrature` in a functioning CPU installation. Pass every
desired frame explicitly for a full run. Neither script edits the project.

## West-only torque comparison (2026-12-02)

Only the West moving magnet is advanced; all other magnetic objects remain
active at their Start transforms. The eight-magnet reference uses the original
Ø2 × 1.5 mm N35 dimensions. A fresh 20-frame run gives **9.21934 N·mm**
restoring torque at 0°, **2.49000 N·mm** near 5.92° and **0.8388 N·mm**
at 12.5°. The complete data is in `outputs/2West-one-key-20261202.json`.
The old project has no authored hinge: it follows its saved interpolation,
and torques refer to its reconstructed equivalent hinge line.

For the Ø3.2 × 1.5 mm steel-cluster project, frame 1 is the same geometry
whether one key or all four will subsequently move. The archived full-scene
preview `outputs/fem-opt-start-reference-v3-20261121.json` (project SHA256
`70400a8b60f7bed76b82de0a89a314481d29a462ded8e4649f695416625e79fe`,
frame 1) yields **8.15329 N·mm** opposing the press after projecting the
centroid torque plus the moment of the net force onto Magnet W's hinge.
This is an archived preview, not a mesh-converged result. No later frame
from the all-keys-moving run is a valid West-only result.

Run `tools/analysis/run_west_comparison.py NEW_OUTPUT.json` for the magnet
reference, or also pass `--steel-project <v2.fluxlab>` in a working nonlinear
CPU environment. The paired comparison matches by angle, not frame index.
It retains all raw frame loads but excludes the steel project's final four
translation-only frames from the restoring-torque-versus-rotation comparison.

On this Windows installation, Code Integrity enforcement event 3077
(record 411, Dec 1, 20:36:49 PST) identifies the blocked file as
`TKGeomAlgo.dll` from `netgen-occt==7.8.1`, under the
`VerifiedAndReputableDesktop` policy. The installed DLL is unsigned; its
bytes match the official pinned PyPI wheel. Reinstalling the same wheel does
not change its signature. No Windows security settings were changed.
