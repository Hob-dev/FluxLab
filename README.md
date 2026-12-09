# FluxLab

FluxLab is a local, interactive magnetic-system simulator for permanent magnets, linear soft-magnetic plates, and Hall-effect/TMR sensor experiments. Magpylib computes permanent-magnet fields, `magpylib-material-response` solves induced plate magnetization, and the web interface provides the 3D scene, motion controls, field visualization, and datasheet-level sensor interpretation.

## Included in this version

- Multiple cylinder and cuboid permanent magnets
- Multiple movable rectangular soft-magnetic plates with position, rotation, dimensions, visibility, duplication, and deletion
- Fusion/STEP part and assembly import with preserved solid-body placement, per-body material assignment, and arbitrary closed-mesh rendering
- Imported bodies can be permanent magnets with selectable grade/temperature/local magnetization axis, induced soft magnetic materials, ABS/PLA/PETG/aluminum/brass structure, or ignored geometry
- Gmsh/OpenCASCADE display triangulation plus preview/refined tetrahedral soft-material meshes; imported permanent magnets use Magpylib `TriangularMesh`
- Sourced presets for CarTech Electrical Iron, Carpenter 430FR, Silicon Core Iron B-FM, Hiperco 50, HyMu 80, and TDK N87 ferrite, plus custom linear materials
- Preview/refined Method-of-Moments meshes, geometry/material solution caching, and per-plate saturation-validity diagnostics
- Live position, rotation, geometry, and polarity controls
- Manufacturer grade selection for sintered NdFeB, SmCo, bonded NdFeB, AlNiCo, ceramic, and rubber/flexible magnets
- Low/average/high grade remanence plus reversible temperature correction from a 20 °C baseline
- Direct move and rotate handles in the XYZ scene with a configurable millimetre movement increment
- Viewport Start/End pose switching plus project-persisted Move and Rotate snapping for editing every magnet, soft plate, and sensor endpoint in place
- Precomputed magnet, soft-plate, and sensor motion runs with independent end transforms, shared frame count, progress/cancellation, refinement, pause/resume/replay, and manual scrubbing
- Combined permanent-plus-induced 3D field lines, XY/XZ/YZ vector planes, and optional sensor-local sensitive-axis guides
- Multiple independently movable and rotatable sensor probes with the same snapped viewport gizmos and local X/Y/Z readouts
- TI TMAG5170 A1 signed 12-bit Hall model with independently selectable X/Y/Z ±25/±50/±100 mT ranges
- TI TMAG5253 BA low-power Z-axis linear Hall model with four ratiometric range options
- TI TMAG5231 A1C low-power SOT-23 omnipolar Hall switch with stateful hysteresis
- TI TMAG5133 D5D and TMAG5134 B5D in-plane X-axis Hall switches with independent +Bx/−Bx outputs and stateful hysteresis
- TI DRV5055 A3 Z-axis linear Hall model with selectable DBZ SOT-23 or LPG TO-92 package, sensitivity/range, and 3.3 V or 5 V ratiometric supply
- MDT TMR2584S Z-axis differential TMR bridge with separate ±20 mT linear, ±30 mT saturation, and ±400 mT absolute-maximum regions
- Allegro CT130 wide-range Z-axis differential TMR bridge with a ±150 mT operating range and WLFOP active-area depth
- TDK TAD2141-BIDB 12-bit TMR angle model with normal, extended, and invalid field regions
- TDK TAS8240-BAAA redundant analog TMR angle model with two physical sensing sites and four bridge outputs
- Datasheet package envelopes, pin/pad spans, local axes, and single- or multi-site sensing-center sampling
- Live digital Hall, analog Hall, Hall-switch hysteresis, linear TMR bridge, and TMR sine/cosine diagnostic graphs
- A four-case reference benchmark library with curve-read, geometry-only, and fitted comparisons
- CSV fixture-measurement import with replicate statistics and simulated-versus-measured comparisons
- Named version 8 project save/open, active project names and last-saved times in the header, and migration from versions 1-7
- Unified Open project dialog for browsing the connected repository or choosing a compressed `.fluxlab` package or legacy JSON file from the computer
- Confirmed New project action in the header for returning to a fresh Untitled default workspace
- Header settings gear with General, Viewport, Keybinds, and Version history sections that preserve the active object inspector while open; Viewport contains movement and field-visualization controls
- Device-persistent Light and Dark interface themes under Settings → General
- Configurable Undo, Redo, Copy, Paste, Add object, Delete object, and Quick save shortcuts under Settings → Keybinds; Undo/Redo default to Ctrl+Z / Ctrl+Shift+Z
- Optional GitHub project library with one repository for every project, deduplicated version checkpoints and CAD mesh assets, push/sync status, non-destructive restore, and explicit `.fluxlab` export
- Demand-rendered 3D viewport with batched vector arrows, bounded magnetic caches, cancellable/coalesced live requests, and release-time field-line updates during dragging

The DRV5055 package selector changes more than its appearance: FluxLab uses the chosen package's body dimensions and datasheet Hall-center offset when it samples the magnetic field. The LPG TO-92 model uses a 4.00 × 3.15 × 1.62 mm displayed body, 1.27 mm lead pitch, and a local sensing offset of `(0, +0.035, +0.220) mm` derived from TI Figure 6-5. TI specifies 15.1–15.5 mm supplied leads; the 3D scene renders them trimmed to 4 mm because installed lead length depends on the PCB assembly. Existing projects without package metadata continue to use DBZ SOT-23.

## Start the simulator

### Optional CPU nonlinear-steel mode (2026-11-20)

The optional CPU path now evaluates a sourced, reversible AISI 1008 B-H law
directly at integration points in a damped-Newton finite-element residual/Jacobian. It uses the
separately pinned `backend/requirements-nonlinear.txt` environment; the existing
Magpylib-5/linear runtime is unchanged. No GPU, WSL, cloud service, security
exception or reboot is needed for this path.

`FLUXLAB_NONLINEAR_CPU=1` enables the private CPU worker for soft-material API
requests. `FLUXLAB_NONLINEAR_PYTHON` optionally selects its isolated Python;
the local default is `.venv-material-validation/Scripts/python.exe`.
`NEXT_PUBLIC_FLUXLAB_API` selects a test frontend's API, while
`FLUXLAB_FRONTEND_PORT` restricts that API's CORS origin to the matching loopback
port. The current development test is on 3002/8003; original 3000/8000 services
were not replaced. This is not yet the default production startup path.

With the existing isolated environment installed, run
`./start-cpu-simulator.ps1` (the default is `-Engine quadrature`) to open the opt-in development
service at `http://127.0.0.1:3002`. The launcher performs no dependency installs,
security changes or process killing; incompatible occupied ports are reported.
It verifies workspace/engine identity before reusing an API. The symbolic
comparison engine remains available with `-Engine symbolic`.

Permanent fields are analytical; only soft matter is meshed. The worker retains
native solutions in memory, reuses an unchanged soft mesh, warm-starts subsequent
poses, compensates the changed applied-potential lift, bounds cached solutions,
and rejects failed nonlinear solves. Normal previews show explicit warnings for
source-curve extrapolation; benchmark/validation requests reject it. The
documented constant-J tail is part of the self-consistent equation, not a
post-solve magnetization clamp. It never double-counts permanent fields. Other material
presets still use their linear snapshots and retain saturation warnings; do not
claim nonlinear curves for materials without sourced data.

Portable version-8 CAD bodies can additionally retain validated `solverGeometry`
snapshots (a physical cylinder or an exact single-solid STEP plus its immutable
import origin). Display geometry, object positions and motion are unchanged.
The generated Periphery CPU project contains the confirmed D3.2 x 1.5 mm magnets
and the original exact steel solid; the original project is preserved.

Exact nonlinear-sphere checks pass at 0.05/0.5/0.9 T. Nonuniform-plate tests also
check the full Newton equation, finite-difference Jacobian and warm/fresh fields.
The pinned NGSolve integration-site SIMD tensor assembly failed that stronger
test; scalar integration repairs it without changing quadrature or material data.
Independent formulations agree to about 0.0011% at the same coarse cluster mesh.
Coarse p3 start attraction is 1.60–1.64 N/lever; interface-refined studies give
about 1.69 N. The latter's original eight sampled/force gates pass, but stricter
volume checks reveal out-of-source-range sharp-edge regions, so full material
qualification does not pass. A faster p2 trial misses the preview accuracy target
(up to about 15.8% force error) and is not enabled. The real Periphery cluster's
20 preview frames have been prepared, played to completion and scrubbed at
frames 1, 10 and 20 in the browser, with combined field lines enabled. Physical
validation remains pending. See
[steel-force-validation.md](docs/steel-force-validation.md). Do not treat these
provisional forces as a hardware-qualified magnet recommendation.

The viewport and motion quaternions now use the same extrinsic XYZ convention
as the existing Python/project contract (Three.js intrinsic ZYX). Mixed-axis
viewer, gizmo and hinge regressions pass without migrating saved angles. All
20 poses of this single-axis-hinge Periphery project remain equivalent within
1e-12. Refining a current frame is geometry-scoped: changing the pose cancels
obsolete refinement, and a late response cannot replace the newer scene.

The actual refined END also completed in the UI (712,963 DOFs), followed by a
strict API material-coverage check and two finite virtual-observer checks.
Peak/mean J is 1.2798/0.04251 T, with no sampled source-range exceedance. This
does not establish mesh-converged force or physical accuracy. Its cold desktop
refinement took about 18.6 minutes; cached playback is smooth, but accurate
CPU preparation is not instantaneous. See the detailed report for limitations.

CPU optimization measurements and reproduction commands are documented in
[CPU solver optimization](docs/cpu-solver-optimization.md). The implementation
adds guarded preview/refined solution transfer, adaptive intermediate linear
tolerances and bounded exact material evaluation with gradient reuse. It does
not coarsen meshes, reduce integration sites or change magnetic/material data.
The pre-optimization implementation remains available through
`start-cpu-simulator.ps1 -Optimizations reference` for comparisons.
Reference remains the default. Explicit `-Optimizations optimized` enables the
new guarded path; existing live instances were not restarted. Cluster tests
show about49% less sampled START solve memory and43% less in the refined
experiment, with strict numerical agreement. The transferred refined trial
needed MORE Newton/CPU work; the final guard rejects that poor seed. Resumed
wall timings were also affected by a competing foreground application, so no
general speedup or physical accuracy claim is made. The report preserves raw
times, failures, separate preview/verification costs and remaining limitations.

Open PowerShell in this folder and run:

```powershell
.\start-simulator.ps1
```

Then open `http://localhost:3000`. The default **Production** mode reuses unchanged Python dependencies and frontend assets, starts both services, repairs partial starts, and safely reuses a healthy existing FluxLab instance. A Windows compatibility proxy serves production client assets while Vinext handles server rendering. For frontend development with HMR, run:

```powershell
.\start-simulator.ps1 -Mode Development
```

The launcher never stops a process it cannot identify as belonging to this workspace. A duplicate healthy launch returns immediately.

## Desktop performance behavior

The field plane uses one batched line geometry and one instanced cone mesh rather than 169 independent `ArrowHelper` objects. The canvas renders on demand while idle, and temporary debug/selection geometries are explicitly disposed. When **Settings â†’ Viewport â†’ Visualization â†’ Live field lines while dragging** is off (the default), existing lines remain faintly visible while an object is manipulated, sensor fields and vector arrows continue to update, and one exact field-line solve runs on release. The preference is device-local and is not written into project JSON.

The API skips the 13 Ã— 13 vector plane whenever arrows are hidden, coalesces obsolete live requests, supports explicit motion-run cancellation, and caches exact line paths independently of sensor and plane edits. Soft-material timing workers are bypassed only for the pinned `magpylib-material-response==0.4.0` version after numerical-equivalence regression testing. Material cache entries are bounded by both 32 scenes and 4096 solved cells; motion-frame material solutions remain transient.

Reproducible Windows fixtures and the original baseline are in `performance/`. Run `.\.venv\Scripts\python.exe performance\backend_profile.py` to profile the default scene, eight magnets, 25 sensors, one/four soft plates, all four reference cases, 20-frame motion, and a 100-scene cache stress run. Add `?fluxlabPerf=1` to the local URL only during testing to expose `window.__fluxlabViewportDiagnostics()`; normal sessions do not install the hook.

## GitHub project history

Open **Settings → General** and choose **Connect to GitHub**. Enter a repository as `owner/repository`; FluxLab can create it as a private repository when it does not already exist. This local integration uses Git and the account already authenticated through [GitHub CLI](https://cli.github.com/). If needed, run `gh auth login` once on the desktop before connecting. GitHub credentials and tokens are never sent to the web interface.

FluxLab clones the connected repository below `%USERPROFILE%\.fluxlab\repositories` and stores every project in a stable `projects/<projectId>/` folder. The JSON metadata file uses the project name, such as `projects/<projectId>/NewCluster.json`; renaming a project renames that file without losing the folder's version history. Imported CAD meshes are written once as content-addressed `assets/<sha256>.cadmesh.json` files inside that project folder, so ordinary transform or material edits do not duplicate thousands of vertices in every checkpoint. Read and restore hydrate those assets before returning a project to the browser. Older `project.fluxlab.json` snapshots remain readable and migrate to the friendly filename on the next save. The header **Open** button presents one chooser: connected users can open any repository project, and everyone can choose a compressed `.fluxlab` package or legacy JSON file from their computer. When GitHub is disconnected, the repository area links directly to the existing connection form in Settings → General. Both opening paths warn before replacing the workspace. While connected, **Save project** creates a deduplicated Git commit and attempts to push it instead of downloading another numbered file. **Settings → Version history** lists every project in the repository and the active project's commits; the version timeline becomes its own keyboard-focusable scrolling region when many checkpoints are present, so the project picker and surrounding history controls remain in place. Opening another project or restoring a version asks before replacing unsaved workspace state. The newest checkpoint is labeled **Latest**, the workspace source is labeled **Loaded**, and after loading an older checkpoint the newest row exposes **Restore latest**. Restore never deletes newer commits. Save an older restored workspace to create a new checkpoint. **Sync** pulls remote history, **Push now** retries local commits that were not pushed, and **Export .fluxlab** remains available as a compressed portable backup. Disconnecting removes only FluxLab's connection record and leaves both the clone and GitHub repository intact.

If FluxLab is not connected, Save downloads a gzip-compressed `.fluxlab` package. Existing JSON projects still open. Calculated field data and precomputed motion-frame caches are not written to the project repository.

The **Themes** section under **Settings → General** provides the default **Light** appearance and a **Dark** appearance for low-light work. The choice is remembered by that browser and applies to the complete interface and 3D viewport, but it is intentionally excluded from project JSON so collaborators can use their own display preference.

The **Keybinds** section starts with **Ctrl+C** for Copy object, **Ctrl+V** for Paste object, **Ctrl+A** for Add object, **Ctrl+D** for Delete object, and **Ctrl+S** for Quick save. Add object opens a focused picker for cylinder magnets, cuboid magnets, soft-magnetic plates, sensor probes, and Fusion/STEP assemblies; choosing one closes the picker, adds the object or starts its import, and selects it for editing. This picker replaces the former permanent add buttons at the bottom of Scene objects. Copy captures the selected object together with its configured motion-end transform. Paste gives the copy a new scene ID and name, offsets both its start and end positions by 2 mm along X so it is visible, selects it, and cascades later pastes by another 2 mm. Delete removes the selected scene object through the same immediate-delete path as the inspector button. Quick save writes another GitHub version when the project library is connected or downloads an updated `.fluxlab` package when it is not. An unsaved project opens the normal naming dialog instead. Object shortcuts do not run while focus is in an input, text area, or select menu, so Ctrl+A retains normal Select All behavior while editing a value; Quick save remains available from a focused field. Paste is temporarily unavailable while prepared motion frames are active; choose a Start or End motion pose to clear that cache first. Custom keybinds are stored only in the current browser under `fluxlab-keybinds` and are not added to project data.

Use **New project** in the header to replace the current workspace with FluxLab's default two-magnet and one-sensor scene. FluxLab always asks for confirmation because unsaved workspace changes are discarded. The new workspace is named `Untitled` and receives a new project identity; existing downloaded project files, GitHub versions, the GitHub connection, and the selected interface theme are not changed.

## Measuring torque during motion

Under **Motion simulation → Force & torque analysis**, choose a visible magnet.
Use its center, a custom world-space pivot/axis, or the saved hinge. Check
**Move only this magnet** to hold other bodies at Start (members of the same
saved joint still move). Other magnets remain active field sources. Prepare
the preview, then play or scrub it. Inspect signed axis torque, restoring torque
for hinges, XYZ loads, and export all frames to CSV. Ordinary simulation still
defaults to fields only. To create a hinge on a cylinder/cuboid, select the
magnet and choose **End transform → Define hinge motion**.

Magnet-only studies use the standard API; studies with steel require the
optional CPU FEM runtime. This is prescribed motion, not a dynamics engine.
See [motion load analysis](docs/motion-load-analysis.md) for sign conventions,
geometry limits, validation and the Periphery comparison.

## Scene undo and redo

Scene **Undo (Ctrl+Z)** and **Redo (Ctrl+Shift+Z)** restore object edits for native magnets, soft plates, imported CAD bodies, and sensors, including their motion endpoints and frame count. A complete viewport drag is one undo step; value-identical updates and selecting objects or switching Start/End do not create edits. A new edit clears the redo branch. History stores up to 50 immutable scene snapshots, sharing unchanged CAD meshes rather than copying their vertex arrays on every move. It lives only in this browser session, resets on New/Open and benchmark load/removal, and never rewrites saved files or Git commits. Undo/Redo leave normal text-field editing intact and are blocked while dragging, preparing, or playing motion; restoring a scene edit clears any prepared frame cache and recalculates fields. Both shortcuts are configurable under Settings → Keybinds. Older device-local bindings migrate to version 5 without changing existing custom shortcuts; when an older shortcut already uses Ctrl+Z, Undo receives a non-conflicting fallback.

## Fusion and STEP assemblies

Export a Fusion component or assembly as `.step` or `.stp`, then choose **Add object → Fusion / STEP assembly**. FluxLab uses OpenCASCADE through Gmsh to preserve each closed solid body, its assembly placement, and a display surface mesh. The import review lists every body independently before it enters the scene. Assign each body as:

- **Permanent magnet** — choose the magnet material, grade, remanence band, temperature, local magnetization axis, and polarity. FluxLab evaluates the closed surface with Magpylib's `TriangularMesh` field model.
- **Soft magnetic** — choose a sourced or custom linear material. FluxLab tetrahedralizes the volume at preview and refined quality and solves the interacting induced magnetization with the existing Method-of-Moments service.
- **Nonmagnetic structure** — label the body as ABS, PLA, PETG, aluminum, brass, or another structural material. It remains visible and movable but does not alter the static magnetic field.
- **Ignored** — keep the body out of both rendering and physics without deleting its imported record.

Imported bodies use the same Start/End transforms, viewport gizmos, motion preparation, field lines, sensors, copy/paste, visibility, and deletion behavior as native objects. Name-based suggestions can preselect obvious magnet, steel, and plastic bodies, but the review is authoritative and never infers magnetic properties from CAD geometry alone.

For Fusion assemblies whose STEP export has flattened component names or omitted joints, the optional `tools/fusion-exporter/FluxLabFusionExporter.py` script exports each named solid, its analytic cylindrical-face metadata, and an assembly manifest directly from Fusion. `tools/fusion-exporter/build_fluxlab_project.py` converts that manifest into a portable version-8 project. The Periphery conversion uses the lower 0.9 mm cross-axis at Z = -6.1 mm. Matching the housing's 12.5° slope leaves a measured 0.318 mm rear gap; fixed-hinge first contact occurs at about 15.2845° and touches only an edge. The generated project instead implements the user's requested flush seating: each rigid lever/magnet pair eases through the 12.5° rotation over the first 80% of motion, then translates normally toward the housing over the final 20%. The approximately 0.318 mm slide is 0.31055 mm radially outward plus 0.06885 mm downward. Starting assembly geometry is unchanged; the final rear planes coincide over their overlapping area. Diagnostics record normal mismatch, maximum plane gap, finite face overlap, and any surface penetration. This is prescribed kinematics, not a fixed-hinge mechanism, contact dynamics, or simulated compliance.

Exact hinge targets are additive motion metadata. Ordinary objects still interpolate their independent position and Euler rotation linearly. A hinge target rotates both orientation and translation around its imported world-space pivot with Rodrigues/quaternion math, so a lever and embedded magnet keep their relative placement at every prepared frame. An optional `seatingTranslation` adds the explicitly labeled two-phase flush seating described above; targets without it retain their original fixed-hinge interpolation. Editing an imported body's endpoint manually intentionally converts it back to an ordinary independent target.

STEP is the supported CAD interchange format in this release. STL is intentionally excluded because it normally loses assembly hierarchy and solid-body semantics. Imports are limited to 50 MB, 64 closed bodies, 250,000 display triangles, and bounded preview/refined tetrahedral meshes. Re-edit detailed geometry in Fusion and reimport it; FluxLab is not a CAD modeler. Imported soft materials remain subject to the same linear-model saturation diagnostics as native plates.

## Real-world reference benchmarks

The standalone `tools/analysis/periphery_force_comparison.py` study compares the recovered eight 2 × 1.5 mm N35 reference with the imported Periphery steel assembly without editing either project. The user confirmed that the Fusion 2.2 mm magnet bodies are clearance proxies for actual 2.0 × 1.5 mm magnets; the analysis defaults to the physical 2.0 mm diameter and rescales only magnetic geometry in memory. The old pair reproduces about 1.352 N at the start and 0.1201 N at the end. Current CAD steel forces and diameter trials remain **screening-only**: the coarse fallback soft meshes fail force convergence and cardinal symmetry, and the linear steel solution exceeds its saturation reference. These failures are tracked as `FL-CAD-FORCE-001` in `AGENTS.md`. Do not select a production magnet from those fitted forces until a geometry-conforming converged material solve, actual steel characterization, and physical validation are available. The current study includes the saved prescribed seating slide; it is not a confirmation of the mechanism's real hinge path.

Use the **Reference benchmarks** dropdown in the left sidebar to replace the scene with one of four reproducible TI cases:

- **TMAG5253 slide-by — Curve:** N52 5 x 5 x 5 mm magnet, 20 mm travel, 3.0 mm package air gap, and no fitted distance. TI Figure 9-6 visually peaks near 72 mT while Table 9-2 lists +/-80 mT as the design maximum; FluxLab predicts 66.197 mT magnitude, about 8.1% below the plotted peak. TI's plotted Bz sign is opposite FluxLab's local +Z convention, so the card compares magnitude.
- **TMAG5253 head-on — Curve:** N45 5 x 5 x 5 mm magnet moving from a 10 mm to 5 mm surface gap. TI Figure 9-9 visually reads about 13, 24, and 56 mT at 10, 7.5, and 5 mm; FluxLab predicts 13.182, 25.367, and 57.950 mT, differences of about 1.4%, 5.7%, and 3.5%. Table 9-3 separately says 80 mT to 13 mT, which conflicts with its own plotted 5 mm point and is not silently substituted for the curve.
- **TMAG5170 quad encoder — Geometry:** four 3D Hall sensors on 25 mm centers above a 25 mm x 3 mm N45 disc, with a 15.2 mm Hall-center air gap and 100 mm travel. The benchmark now applies TI's independent +/-25 mT X and +/-50 mT Z ranges. TI Figure 4-6 is plot-only; FluxLab's ideal aligned Z peak is 34.846 mT versus roughly 29 mT measured, and its endpoint X magnitude is 16.658 mT versus roughly 14 mT measured. These approximate 19–20% differences are trend checks, not table-grade accuracy claims.
- **DRV5055 slide-by — Fitted:** 15 x 5 x 5 mm NdFeB magnet, 12 mm travel, and a published +/-75 mT maximum. Because TI omits magnet grade and air gap, FluxLab assumes average N35 and fits the gap; this is a reproduction case, not an independent validation.

Each case has live sweep controls, published-versus-simulated metrics where numeric targets exist, an assumption note, and a direct link to the source. When the first benchmark is loaded, FluxLab keeps an in-memory snapshot of the current workspace. **Remove benchmark and restore workspace** returns the magnets, soft bodies, sensors, selection, visualization settings, viewport controls, and motion configuration that existed before benchmark testing; switching between benchmark cases does not overwrite that snapshot. Importable copies live in `examples/`.

## Soft magnetic plates

Use **Add soft plate** to place a gray cuboid in the scene. Its inspector separates sourced manufacturer presets from custom linear materials and exposes the plate dimensions and both current and motion-end transforms. The viewport's **Motion pose** switch shows the complete Start or End arrangement, and viewport gizmo edits are written to the active endpoint. **Settings → Viewport** contains a saved Move step for millimetre translation snapping and a saved Rotate step for angular snapping around every gizmo axis. Rotate step defaults to 5°, accepts 0.1–180°, and applies consistently to permanent magnets, soft plates, and sensor probes. The same tab contains Field lines, Vector plane, Sensor sensitive axes, optional material-mesh debug, plane orientation, and plane-offset controls; these visualization controls no longer occupy the left scene sidebar. Sensitive-axis guides use two-ended arrows anchored at each physical sensing site and rotate with the package: local X is red, Y is green, and Z is blue. FluxLab meshes all visible plates and solves their mutual induced magnetization in the field of every visible permanent magnet. Moving a sensor or changing a visualization reuses the solved material state; changing magnetic geometry, material, motion targets, or quality invalidates it.

Interactive solves target about 96 cells with a 128-cell cap. **Refine current frame** and **Refine all frames** target about 384 cells with a 512-cell cap. Each plate reports mean and peak induced polarization, cell count, and percentage of its saturation reference. Results are marked `near_limit` at 75% and `outside_linear_model` at 100%; values are never clamped to imitate saturation.

The feature is mathematically verified against the dependency's bundled ANSYS reference case. Physical status remains **bench validation pending** until fixture measurements are imported and pass. Download the CSV template from the validation panel or use `examples/soft-material-bench-template.csv`; the repeatable fixture and acceptance protocol are documented in `docs/soft-magnetic-validation.md`.

Material values and limitations are stored with each catalog entry. Launch sources are the [Carpenter soft-magnetic/ferritic comparison](https://www.carpentertechnology.com/blog/ferritic-stainless-steels-for-electromechanical-devices), [Hiperco 50 product data](https://www.carpentertechnology.com/alloy-finder/Hiperco-50), [HyMu 80 annealing guidance](https://www.carpentertechnology.com/blog/controlling-annealing-and-magnetic-treatment-parameters), and [TDK N87 material data](https://www.tdk-electronics.tdk.com/download/528882/3226013b0ed82a6a2af3666f537cbf83/pdf-n87.pdf). The backend pins [`magpylib-material-response==0.4.0`](https://github.com/magpylib/magpylib-material-response); `start-simulator.ps1` synchronizes the Python environment before launch.

**AISI 1008 low-carbon steel (linear screening)** is also available. Its constant relative permeability, 2082.4363, is independently calculated at B = 1.0 T from the [Modelica 4.1.0 AISI_1008 parameters](https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/Steel/AISI_1008.mo) using the library's [mu_rApprox function](https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/mu_rApprox.mo); it is not fitted to a target force. Freezing that secant value does **not** implement the nonlinear curve. The 1.6 T diagnostic reference is a retained conservative engineering warning threshold, not a measured saturation property. Coercivity is unpublished by this source and stored as an explicitly unused zero placeholder; 20 C is an assumed reference without temperature compensation. This is generic reference data, not certification of SendCutSend/Nox stock, rolling, cutting, forming, or annealing condition. A supplier's grade availability alone does not characterize its magnetic B-H behavior.

`tools/analysis/periphery_1008_sizing.py` writes a separate material-updated Periphery project, leaving the original intact. It screens joint changes of all four magnet diameters at fixed N35 remanence, 1.5 mm length, centers, steel geometry, and saved motion, against the recovered magnet-pair's four endpoint metrics. It preserves per-lever results rather than hiding cardinal mesh disagreement in an average and repeats the best screening candidate at preview quality to expose convergence failure. Output is expressly **not production sizing** while FL-CAD-FORCE-001 and saturation validity fail. The exported project changes only material properties; CAD magnet diameters and clearance pockets remain untouched.

The 2026-11-18 AISI 1008 screen tested physical diameters 2.0 mm and 2.6–3.5 mm in 0.1 mm increments. The smallest equally weighted RMS relative error across the four endpoint metrics and four levers was at **3.2 mm** (13.79%); this is a prototype candidate only. Its per-lever start attraction was 1.230–1.595 N and end attraction 0.10741–0.11652 N, versus the old West pair's 1.35268/0.120145 N. Start chord resistance was 1.20457–1.56246 N and end chord return 0.10576–0.11467 N, versus 1.18719/0.119296 N. The 3.2 mm candidate still fails convergence: refined start attraction is 59–129% higher than preview across the four levers; end attraction is 31–43% higher. Peak linear polarization is 23.79 T at the start and 3.162 T at the end. These are model-invalid predictions, not measured or credible physical saturation levels. Do not manufacture production pockets based on this numerical optimum. Changing only the sourced constant permeability does not repair the discretization or provide nonlinear saturation physics.

### Periphery resized-magnet prototype (2026-11-19)

The separate `Periphery D3.2 N35 prototype` revises the actual Fusion geometry:
four **3.2 mm diameter × 1.5 mm N35 magnets**, with **3.4 mm lever pockets**
(0.2 mm total diametral clearance). Magnet centers, steel/housing, AISI 1008
screening properties, and the accepted 20-frame hinge-plus-seating targets are
unchanged. Original F3D/STEP backups and separate revised F3D/STEP/FluxLab files
are in the desktop's `Downloads/FluxLab-Periphery-D3p2-20261119` folder.

Native BRep starting-pose interference found no intersections. All revised STL
surfaces are closed. The four magnet meshes agree with analytical cylinders to
0.018% at the tested axial points; all 20 rigid frame transforms and the real
frontend portable-project round trip pass. Independent OpenCASCADE STEP reimport
recovers ten solids, with complex-solid volume differences below Fusion's
published VeryHighCalculationAccuracy tolerance of 0.01%; magnet volumes agree
within 1e-10 relative. This does not qualify steel forces or printed lever strength.
The live browser prepared and played both 20-frame preview and refined runs
(96/372 steel cells) with field lines temporarily disabled. Field lines were then
restored and the displayed End pose solved at refined quality. There are no
sensor probes in this assembly. The unchanged original cloud design was not saved
over, and no repository checkpoint or push was performed.
The clipping-allowed prescribed seating remains; it is not structural contact.
Guarded local revision scripts and verification details are documented in
`tools/fusion-mcp/README.md`. No production magnet-size claim is made.

## Model boundary

NVIDIA Warp is the selected foundation for an accuracy-first nonlinear solver
prototype under [tools/warp_solver](tools/warp_solver/README.md). It is not enabled
in the application. Independent CPU-reference sphere checks reach 0.35% error
for one configuration; this is not verification of the unexecuted Warp kernels,
Periphery forces, or real hardware. The user subsequently authorized runtime
testing here, but Windows Application Control blocked Warp's native `warp.dll`
before kernel execution (WinError 4551 / event 3077). Normal policy review is
required; no GPU speedup or physical qualification is claimed.

The 2026-11-19 steel audit and corrected CAD cache/seed/cell-centroid/mean diagnostics are
documented in [Steel-force verification](docs/steel-force-validation.md).
The optional CPU service above is integrated with the viewport, but has not
replaced the default linear startup path. The old projected-material start
constitutive failure is repaired by direct response evaluation. Full steel
qualification still fails the stricter source-coverage checks near ideal sharp
edges; force convergence and physical validation are separate requirements.
No warning is suppressed or fitted away. See the report for retained failures.

Permanent magnets use uniform fixed polarization in a quasi-static model. Material grade and temperature set that polarization through datasheet remanence and its reversible temperature coefficient. Native soft plates use interacting cuboid cells; imported soft solids use interacting tetrahedral surface cells. Both use static, isotropic, linear susceptibility. The model reports proximity to a catalog saturation reference, but does not clamp magnetization or solve a nonlinear B-H curve. It excludes hysteresis, soft-material remanence, eddy currents and frequency-dependent loss, force/torque, heating, structural contact, load-line demagnetization, and magnetic aging. Configurations outside the linear-valid range require a nonlinear FEM solver.

The Hall and TMR outputs are deterministic system-level transfer models based on the manufacturers' published behavior. Datasheet accuracy, offset, noise, temperature drift, and timing limits are reported where applicable but are not injected as random error. They are not semiconductor or tunnel-junction device simulations.

## Main files

- `app/motion-simulation.ts` — scene-object transform capture and frame interpolation
- `app/keyboard-shortcuts.ts` — configurable shortcut normalization, matching, formatting, and safe persistence defaults
- `app/scene-clipboard.ts` — immutable scene-object copy naming and start/end transform offset behavior
- `app/scene-history.ts` — bounded session-only Undo/Redo with shared CAD meshes and drag grouping
- `app/cad-assembly.ts` — imported assembly/body types, safe mesh parsing, and per-role material assignment
- `app/project-file.ts` — named version-8 project serialization, legacy migration, and safe package filenames
- `app/project-package.ts` — compressed `.fluxlab` export plus legacy JSON decoding
- `app/github-project-library.ts` — typed GitHub project-library API client
- `app/simulator.tsx` — interactive application, 3D scene, and sensor output panels
- `app/soft-magnetic-materials.ts` — soft-body types, catalog adapter, custom materials, and project migration
- `app/bench-validation.ts` — fixture CSV parsing, replicate statistics, and acceptance calculations
- `app/reference-benchmarks.ts` — benchmark catalog, scene geometry, sweep points, and provenance labels
- `app/magnet-materials.ts` — manufacturer grade catalog and temperature/remanence calculations
- `app/sensor-models.ts` — datasheet provenance, package geometry, and transfer calculations
- `backend/main.py` — Magpylib API, vector sampling, and field-line tracing
- `backend/cad_import.py` — isolated STEP/OpenCASCADE import, display triangulation, and tetrahedral physics meshes
- `backend/project_library.py` — GitHub CLI connection, stable project storage, checkpoints, synchronization, history, and restore
- `backend/material_solver.py` — soft-body meshing, Method-of-Moments solve, caching, and validity diagnostics
- `backend/material_validation.py` — reproducible ANSYS reference/convergence comparison
- `backend/requirements.txt` — Python dependencies
- `data/soft-magnetic-materials.json` — shared sourced soft-material catalog
- `docs/soft-magnetic-validation.md` — physical fixture and CSV validation protocol
- `start-simulator.ps1` — local launcher
