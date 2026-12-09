# FluxLab Agent Guide

This file is the working guide for coding agents modifying this repository. Read it before changing the simulator. The user-facing overview remains in `README.md`; historical work is recorded in `timeline.md`.

## What this repository is

FluxLab is a local interactive simulator for permanent-magnet arrangements, linear soft-magnetic materials, imported CAD assemblies, and magnetic sensors. It exists because the Texas Instruments Magnetic Sense Simulator is oriented around a single magnet and TI sensor parts. FluxLab supports native cylinder/cuboid magnets, native soft plates, closed solid bodies imported from Fusion through STEP, multiple independent sensor probes, combined-field visualization, and datasheet-level Hall-effect and TMR output models.

The application has two processes:

1. A React/Three.js interface renders the scene and owns editable project state.
2. A Python/FastAPI service uses Magpylib to calculate the magnetic field, vector planes, and field-line paths.

The Python service is authoritative for magnetic-field values. The frontend converts those values into the output representation of the selected Hall or TMR model.

## Motion-load analysis

The optional `motion_load` observation on `/api/simulate` measures one visible
permanent magnet at the same pose as the fields. Keep it out of the material
cache key and project JSON; authored hinges already round-trip via motion
targets. No field-only request should run a force integration. Preserve the
distinction between right-hand signed axis torque and positive resistance to
the commanded direction, the physical center vs. CAD origin, and rotation vs.
seating-only translation. Do not silently substitute linear steel forces for
FEM, or infer a dynamic snap from prescribed motion. See
`docs/motion-load-analysis.md` for methods, units, limitations and reproducible checks.

## Repository layout

```text
.
├── AGENTS.md                  # This guide for agents
├── README.md                  # User-facing overview and startup instructions
├── timeline.md                # Chronological project history
├── start-simulator.ps1        # Starts Python API and local web interface
├── app/
│   ├── simulator.tsx          # Main client UI, scene state, 3D rendering, sensor panels
│   ├── reference-benchmarks.ts # Benchmark geometry, provenance, and sweep definitions
│   ├── motion-simulation.ts   # Magnet, soft-body, and sensor frame interpolation and normalization
│   ├── motion-simulation.test.ts # Node tests for concurrent start/end transforms
│   ├── keyboard-shortcuts.ts # Device-local shortcut normalization, matching, and defaults
│   ├── keyboard-shortcuts.test.ts # Shortcut safety, conflict, and default regressions
│   ├── scene-clipboard.ts     # Immutable scene-object paste IDs, names, and transform offsets
│   ├── scene-clipboard.test.ts # Clipboard cloning and motion-target regressions
│   ├── scene-history.ts       # Bounded immutable scene Undo/Redo, sharing unchanged CAD meshes
│   ├── scene-history.test.ts  # Drag grouping, restoration, branching, bounds and CAD sharing tests
│   ├── cad-assembly.ts        # Imported assembly/body types, mesh validation, and role assignment
│   ├── cad-assembly.test.ts   # CAD parsing, material assignment, and round-trip regressions
│   ├── project-file.ts        # Named version-8 save/open codec and legacy migration
│   ├── project-file.test.ts   # Project round-trip, naming, and migration tests
│   ├── project-package.ts     # Gzip .fluxlab package writer and legacy JSON reader
│   ├── project-package.test.ts # Portable-package compatibility regressions
│   ├── github-project-library.ts # Typed local Git/GitHub project-library API client
│   ├── magnet-materials.ts    # Manufacturer magnet grades and temperature/remanence model
│   ├── magnet-materials.test.ts # Node tests for catalog integrity and temperature math
│   ├── sensor-models.ts       # Datasheet definitions and deterministic transfer functions
│   ├── sensor-models.test.ts  # Node tests for Hall/TMR calculations and range handling
│   ├── globals.css            # Complete FluxLab visual system and responsive layout
│   ├── page.tsx               # App route and page metadata
│   ├── layout.tsx             # Root document, fonts, and site metadata
│   └── chatgpt-auth.ts        # Unused Sites starter helper; not part of FluxLab runtime
├── backend/
│   ├── main.py                # FastAPI schema, Magpylib adapter, sampling, field-line tracing
│   ├── test_main.py           # Physics tests for rotated sensing-center observers
│   ├── cad_import.py          # STEP/OpenCASCADE import and bounded surface/tetra meshes
│   ├── test_cad_import.py     # CAD topology, limits, and process-isolation regressions
│   ├── test_cad_physics.py    # Imported permanent/soft-body field regressions
│   ├── project_library.py     # Safe GitHub-backed project storage, commits, sync, and restore
│   ├── test_project_library.py # Isolated local/bare-Git project-library regressions
│   └── requirements.txt       # Pinned Python runtime dependencies
├── build/
│   └── sites-vite-plugin.ts   # Bundled Sites/Vite integration
├── worker/
│   └── index.ts               # Vinext/Cloudflare Worker entry point for the web frontend
├── db/                        # Empty optional Drizzle database scaffold
├── drizzle/                   # Empty migration metadata scaffold
├── examples/                  # Importable direct, geometry, and fitted TI benchmarks
│   └── d1/                    # Optional starter example; not used by FluxLab
├── public/                    # Static icons
├── .openai/hosting.json       # Sites capability declaration; D1 and R2 are currently disabled
├── package.json               # Frontend dependencies and validation commands
├── vite.config.ts             # Vinext, Sites, and Cloudflare local configuration
└── tsconfig.json              # Strict TypeScript configuration
```

Generated and local-only directories such as `node_modules/`, `.venv/`, `.vinext/`, `.wrangler/`, `work/`, and `outputs/` are ignored and must not be committed.

## Important dependencies

### Python physics service

- `magpylib==5.2.3`: analytical magnetic-field engine.
- `fastapi==0.139.0`: HTTP API and Pydantic request validation.
- `uvicorn[standard]==0.51.0`: local ASGI server.
- `gmsh==4.15.2`: OpenCASCADE STEP import plus display-surface and tetrahedral-volume meshing.
- `python-multipart==0.0.20`: bounded multipart uploads for the STEP import endpoint.
- `magpylib-material-response==0.4.0`: linear Method-of-Moments induced-magnetization solver for native plates and imported soft bodies.
- Magpylib installs and uses NumPy, SciPy, Matplotlib, and Plotly transitively. FluxLab directly imports NumPy and SciPy's `Rotation` class.
- Git and GitHub CLI are executable dependencies for the optional project library. Authentication comes from `gh auth login`; never return or persist its token in frontend state or project JSON.

### Web interface

- React `19.2.6` and React DOM `19.2.6`.
- Next `16.2.6` through Vinext `0.0.50`.
- Three.js `0.185.x`, React Three Fiber `9.6.x`, and Drei `10.7.x` for the XYZ scene and manipulation controls.
- Tailwind/PostCSS tooling is installed, although most product styling is explicit CSS in `app/globals.css`.
- Vite `8.0.13` and Cloudflare/Vinext tooling build the web surface.

The package requires Node `>=22.13.0`. The machine that originally created the repo had Node 20 as its default, so package scripts explicitly invoke `npx -y node@22`. Preserve that behavior unless the runtime environment is deliberately standardized on Node 22 or newer.

## How Magpylib is used

All Magpylib integration is in `backend/main.py`.

### Unit contract

The UI and JSON project format use engineering-friendly units:

- positions and dimensions: millimetres
- remanence/polarization: millitesla
- rotation: degrees using XYZ Euler order
- returned field: millitesla

Magpylib 5 uses SI units. `build_sources()` converts millimetres to metres and millitesla to tesla. `sample_field()` converts observer coordinates to metres and returned tesla values back to millitesla. Do not remove or duplicate these conversions.

### Magnet construction

- Cylinder magnets map to `magpy.magnet.Cylinder` with `(diameter, height)` dimensions.
- Cuboid magnets map to `magpy.magnet.Cuboid` with `(x, y, z)` dimensions.
- A magnet's unrotated polarization is local `+Z` or `-Z`, selected by `polarity`.
- `Rotation.from_euler("xyz", ..., degrees=True)` applies the object's orientation.
- Hidden magnets are omitted from the source list.

Imported STEP bodies are different from native primitives. `backend/cad_import.py` runs Gmsh/OpenCASCADE in a dedicated process because Gmsh installs signal handlers and cannot be initialized safely in FastAPI's Windows worker thread. It imports closed volumes in millimetres, preserves each body's assembly placement, recenters its vertices around a local transform, and emits one display surface plus preview/refined tetrahedral meshes. Keep the import limits and process isolation in place; do not call Gmsh directly from the request worker or browser.

An imported permanent magnet maps to `magpy.magnet.TriangularMesh`. Its per-body material snapshot supplies remanence, temperature-adjusted polarization, local magnetization axis, and polarity. Imported soft bodies are decomposed into native `magpy.magnet.Tetrahedron` cells in `backend/material_solver.py`; they participate in the same joint linear Method-of-Moments solve as native cuboid cells. Do not replace them with generic triangle meshes: Magpylib 5.2.3's triangle-mesh barycenter is surface weighted and is not the tetrahedral volume centroid used for collocation (FL-CAD-CELL-CENTROID-001). A nonmagnetic/structural imported body is intentionally render-only, since ABS, PLA, PETG, aluminum, and brass have negligible effect in this magnetostatic model. `ignored` bodies are omitted from both rendering and physics.

Every imported soft body has preview and refined meshes generated at import time. The simulator sends only the requested quality. The combined caps are 640 cells for preview and 2560 for refined CAD/native scenes, and solve diagnostics identify `tetrahedral_cad` versus `cuboid_grid`. Results outside the material's saturation reference remain visible as linear extrapolations; never clamp them to mimic nonlinear behavior.

### Field superposition and sensors

`sample_field()` calls `magpy.getB(sources, observers, sumup=True)`. `sumup=True` is essential: every observer receives the vector sum of all visible magnets.

All sensor sensing centers are sent in one request and evaluated as a batch. The frontend supplies a model's package-center-relative `sensing_offset` or `sensing_offsets`; the backend rotates every offset with the package, adds it to the package position, samples all sites, and then rotates the global fields into the sensor's local coordinate frame. Single-site parts retain one channel entry. Multi-die parts also receive an aggregate package field equal to the vector mean of their physical sites. The API returns a dictionary keyed by sensor ID:

```json
{
  "sensor_fields": {
    "sensor-1": {
      "local": [0.0, 0.0, -90.8],
      "global": [0.0, 0.0, -90.8],
      "sample_position": [-0.27, -0.04, -3.77],
      "channel_fields": [
        {
          "local": [0.0, 0.0, -90.8],
          "global": [0.0, 0.0, -90.8],
          "sample_position": [-0.27, -0.04, -3.77]
        }
      ]
    }
  }
}
```

Sensors are observers and do not alter or consume the field. Adding probes therefore does not change the magnetic solution.

### Vector planes and field lines

`plane_points()` creates an XY, XZ, or YZ observer grid. The current frontend requests a 28 mm span with a 13-by-13 grid, but sends `vector_plane: false` and skips the stage completely while field arrows are hidden.

`trace_lines()` numerically follows the normalized combined field in both directions from seeds placed around visible magnets. These lines are visualization paths, not separate physical objects interacting with one another. Current performance limits are intentional:

- at most five magnets contribute field-line seeds
- at most 24 seed points
- 90 integration steps in each direction
- integration is vectorized across active paths

Changing these limits can make live editing noticeably slower. Measure response time before increasing them. Exact line paths have a separate bounded LRU keyed only by magnetic/material geometry and tracer configuration, so sensor-only and plane-only edits reuse them.

`backend/simulation_jobs.py` owns additive page-client sequencing and explicit run cancellation. Live requests are latest-wins per client; obsolete work is rejected before the material lock or between sensors, planes, and line tracing. `apply_demag` is synchronous and may finish before cancellation is observed. `backend/material_solver.py` contains a version-guarded 0.4.0 timing compatibility shim and a dual-limited 32-entry/4096-cell cache. Do not broaden the shim to another dependency version without a numerical-equivalence test.

## Frontend state, magnet materials, and sensor models

`app/simulator.tsx` contains the main product UI. Reusable benchmark definitions and scene records live in `app/reference-benchmarks.ts`.

GitHub project-library state is optional and local-service-backed. The Settings General tab connects one `owner/repository`; the Version history tab operates only on the active project's stable `projectId`. The header Open action is a modal chooser, not a direct file-input trigger: it refreshes and lists repository projects when connected, shows a Connect to GitHub route into the existing General settings when disconnected, and always retains a local `.fluxlab`/legacy JSON path. Both repository and local opening confirm before replacing workspace state, and successful loads close the chooser. Keep scene shortcuts inert while this modal is open. While connected, Save sends the normalized project snapshot to the backend, which stores it in `projects/<projectId>/<projectName>.json`, omits identical commits by comparing content without `savedAt`, commits changes, and attempts a push. The project ID directory is the stable identity; renaming a project renames the JSON file while directory-scoped history and restore keep working. CAD mesh arrays are externalized as content-addressed `assets/<sha256>.cadmesh.json` files and rehydrated on open/restore so ordinary material or transform checkpoints do not duplicate geometry. Older `project.fluxlab.json` files migrate on the next save. A failed push keeps the local commit and is recoverable through Push now. The `.version-list` timeline owns its vertical overflow through a responsive maximum height and remains keyboard-focusable; do not move long-history scrolling back to the complete Settings sidebar. Restore reads the applicable historical JSON with `git show` and loads it as unsaved workspace state; it never resets or rewrites Git history. `loadedProjectVersionCommit` separately tracks the checkpoint loaded into the workspace: Version history marks repository HEAD as Latest, marks that source checkpoint as Loaded, and must offer Restore latest whenever those commits differ. Saving or opening the repository's current project advances the loaded marker to that project's newest commit. Disconnected export is a gzip-compressed `.fluxlab` package; the decoder remains compatible with legacy JSON.

`app/motion-simulation.ts` owns deterministic scene-object motion interpolation. The viewport has a Start/End pose switch: Start edits the canonical transforms and End projects every object's motion target into the scene, so the same gizmos can edit either endpoint. A run captures each native permanent magnet, native soft plate, imported CAD body, and sensor package as frame 1. Ordinary targets linearly interpolate to independent end transforms; an imported CAD target may instead carry additive `hinge` metadata (`pivot`, normalized `axis`, and signed `angleDeg`) and follow an exact circular arc with quaternion-composed orientation. Bodies sharing that hinge metadata remain rigidly aligned. Manual endpoint edits clear the hinge and deliberately restore ordinary independent interpolation. The final requested frame reaches every target exactly. Playback advances through cached per-frame solves, so the geometry, field visualization, sensing-center positions, and sensor readouts correspond to the same visible frame. Project motion data is UI state and does not change the backend API schema.

`tools/fusion-exporter/FluxLabFusionExporter.py` is the fallback for flattened Fusion STEP files. Periphery's hinge is the lower radius-0.9 mm cross-axis at Z = -6.1 mm, not the duplicated Z = 2.9 mm feature. Project each face origin along its axis to symmetric cardinal pivot coordinates. `rear_stop_contact()` still verifies fixed-hinge edge contact near +15.2845°; parallel normals at +12.5° leave a 0.318 mm offset and are not contact. At the user's explicit request for fully flush rear seating, `rear_stop_flush()` now computes the minimal normal translation that closes that offset, verifies coplanar finite-face overlap, and generates targets with optional `hinge.seatingTranslation`. The start remains unchanged. `transformAlongHinge()` eases the rotation through the first 80% of the run, then eases the world-space translation through the final 20%; Python `hinge_frame_pose()` must use the identical phases in clearance checks. Use one shared transform for each lever/magnet pair. Targets without seating metadata retain their original fixed-hinge timing. Keep the inspector's seating vector and explicit non-fixed-hinge/contact-physics warning; do not claim the CAD hinge stays fixed during the seating slide. Project v8 preserves the optional vector, including Save/Open and motion-cache invalidation. Run `python -m unittest discover -s tools/fusion-exporter -p "test_*.py" -v` for fixed-contact, flush plane, cardinal, continuity, and unreachable-stop regressions. Surface-in-solid checks remain diagnostic; coincident tessellation boundaries can count as tiny overlap and are not a structural-contact model. Material names in CAD are not authoritative magnetic specifications; keep the N35 and generic AISI 1008/1018 assignments documented as assumptions until manufacturing data is supplied.

- `magnets` and `sensors` are independent arrays.
- Object IDs identify list items, selected objects, API results, and saved project records.
- Selecting a sensor changes the bottom readout to that sensor. If no sensor is selected, the first sensor is used. If none exist, the readout shows dashes.
- New probes are offset in Y so they do not initially overlap.
- Clicking a sensor package in 3D or its scene-list entry selects it.
- Selected sensors use the same directly attached Move/Rotate gizmo and millimetre translation snap as magnets and soft plates. Sensor start/end transforms are interpolated during prepared motion playback, and the backend samples the transformed sensing sites at every frame.
- The header settings gear toggles `settingsOpen`. While true, the General, Viewport, Keybinds, and Version history tabs replace the entire right inspector without changing `selectedId`; object selection may continue behind them, and closing Settings reveals the inspector for the most recently selected object. Viewport settings owns project-persisted `translationSnapMm` and `rotationSnapDeg` controls plus the complete visualization group (`showLines`, `showArrows`, `showSensitiveAxes`, conditional `showMeshDebug`, `plane`, and `planeOffset`); do not restore competing transform or Visualization controls to the scene overlays or left sidebar. `getSensorSensitiveAxes()` is the authoritative mapping from a datasheet model to its local sensing directions. The optional two-ended guides are anchored at every physical sensing offset, inherit the package transform, use red/green/blue for local X/Y/Z, and deliberately have raycasting disabled. Move step is 0.01–100 mm and Rotate step is 0.1–180° with a 5° default. Three.js `TransformControls.rotationSnap` consumes radians, so convert the saved degree value exactly once at the component boundary for permanent magnets, soft bodies, and sensors. Keep future preferences inside this takeover instead of adding competing panels.
- `liveFieldLinesWhileDragging` is a versioned device-local preference and defaults off. During a drag, preserve existing lines with reduced opacity, request fields without line tracing, and run one exact trace on release. It is not project state. The vector plane is one shaft `BufferGeometry` plus one instanced cone mesh; do not restore per-arrow primitives. The Canvas uses `frameloop="demand"`. The `?fluxlabPerf=1` diagnostics hook is test-only and must stay absent from ordinary sessions and project files.
- Light is the default interface theme and Dark is the only alternate theme. The selection is the device-local `fluxlab-theme` browser preference, applied as `data-theme` on the root document and bootstrapped in `app/layout.tsx` to prevent a light flash. It must not be added to project JSON or Git checkpoints.
- Copy object, Paste object, Add object, Delete object, and Quick save default to Ctrl+C, Ctrl+V, Ctrl+A, Ctrl+D, and Ctrl+S. The configurable values live in the versioned device-local `fluxlab-keybinds` browser preference, not project JSON; normalization must retain backward compatibility with stored settings that predate newer actions and migrate the former Ctrl+Shift+A Add object default once. Add object opens the modal picker for cylinder/cuboid permanent magnets, soft plates, and sensor probes, replacing the old Scene objects add-button grid. Copy stores a deep-cloned scene object plus its independent motion target in session memory. Paste creates a new ID and collision-free copy name, offsets both endpoints by +2 mm on X (cascading another 2 mm for repeated pastes), and selects the copy. Delete removes the selected object and its motion target, including switch-state cleanup for sensor probes. Quick save reuses the header save pipeline: it saves immediately once `lastSavedAt` establishes a saved project identity, but opens the existing naming dialog for a new or unsaved project. Do not trigger object shortcuts from inputs, text areas, select controls, editable content, or another open project/add-object dialog, and do not paste into an active prepared-motion cache. Quick save deliberately remains available while a form control is focused; the editable-target guard preserves ordinary Ctrl+A Select All and Ctrl+D browser behavior inside fields.
- The header New project action uses a confirmation dialog, aborts active live/motion solves, generates a new `projectId`, and restores the default two-magnet/one-sensor scene plus default view, motion, benchmark, validation, sensor-switch, and scene-clipboard state. It deliberately preserves GitHub connection/library records and the device-local theme and keybinds.

`app/magnet-materials.ts` is the authoritative frontend catalog for magnet selection. It contains manufacturer-sourced grades for sintered NdFeB, SmCo, compression-bonded NdFeB, AlNiCo, ceramic ferrite, and rubber/flexible ferrite. Each grade records the published remanence range, normal coercivity HcB, intrinsic coercivity HcJ/Hci, reversible Br temperature coefficient, continuous working-temperature limit, reference temperature, provenance URL, and whether the values are a range or typical-only.

For a manufacturer range, the remanence selector maps low to the published minimum, average to the midpoint, and high to the published maximum. Typical-only flexible-magnet grades deliberately map all three choices to the same published typical value. Values published at 23 °C are first normalized to the 20 °C baseline. Runtime remanence is then calculated as:

```text
Br(T) = Br(20 °C) × [1 + (alphaBr / 100) × (T - 20 °C)]
```

The calculated millitesla value is stored in each magnet's `remanence` field and is the polarization sent to Magpylib. This is a reversible linear temperature correction only. HcB, HcJ, and maximum working temperature are reported to the user, but they do not alter the field because FluxLab has no load-line, nonlinear material, hysteresis, or irreversible-demagnetization solver. Keep that distinction explicit when adding grades.

`app/sensor-models.ts` contains the ten currently qualified part models:

- TI TMAG5170 A1: three-axis Hall field model; independently selectable X/Y/Z ±25/±50/±100 mT ranges; signed fast-mode 12-bit codes stored in the upper bits of a 16-bit two's-complement result; DGK VSSOP-8 body/lead envelope; and the datasheet Hall-center location.
- TI TMAG5253 BA: low-power Z-axis linear Hall model; 3.3 V ratiometric output; selectable BA1/BA2/BA3/BA4 ±20/±40/±80/±160 mT ranges; output headroom; and the centered X2SON-4 Hall-element depth.
- TI TMAG5231 A1C: low-power omnipolar Z-axis Hall switch; typical 1.8 mT operate and 1.2 mT release thresholds; stateful hysteresis; active-low push-pull output; 10 Hz/1.3 µA operating point; and the SOT-23 Hall-element depth.
- TI TMAG5133 D5D: dual-unipolar in-plane Hall switch; independent active-low +Bx and −Bx outputs; typical 3.0 mT operate and 2.2 mT release thresholds; 20 Hz/1.8 µA operation; X1LGA-4 envelope; and the published Hall-element position.
- TI TMAG5134 B5D: concentrator-assisted dual-unipolar in-plane Hall switch; independent active-low +Bx and −Bx outputs; typical 1.3 mT operate and 0.9 mT release thresholds; 20 Hz/1.4 µA operation; X1LGA-4 envelope; and the published Hall-element position.
- TI DRV5055 A3 family model: Z-axis ratiometric linear Hall output; selectable A1/A2/A3/A4 range and sensitivity options; selectable 3.3 V or 5 V transfer with supply-scaled quiescent voltage, sensitivity, and output headroom; 20 kHz bandwidth; and selectable DBZ SOT-23 or LPG TO-92 mechanical packages. The TO-92 resolver uses a 4.00 x 3.15 x 1.62 mm displayed body, 1.27 mm lead pitch, and local Hall offset `(0, +0.035, +0.220) mm` derived from TI Figure 6-5. Its published 15.1–15.5 mm leads render shortened to 4 mm because installed length is assembly-specific.
- MDT TMR2584S: Z-axis full-bridge TMR model; signed −0.5 mV/V/G differential sensitivity; ±20 mT linearity range; ±30 mT typical saturation field; ±400 mT absolute maximum; SOT23-5 envelope; and a documented package-center sensing assumption because no numeric active-depth offset is published.
- Allegro CT130: Z-axis full-bridge TMR model; 0.08 mV/V/G differential sensitivity magnitude; ±150 mT public operating range; 0.8 mm × 0.5 mm × 0.25 mm WLFOP envelope; and the published 0.175 mm active-area depth. The public short-form sheet does not define output polarity, so FluxLab explicitly assumes +Bz produces positive Vdiff.
- TDK TAD2141-BIDB: two-axis TMR angle model; 12-bit encoder result; ideal internal sine/cosine bridge diagnostics; 20–80 mT normal, 80–120 mT extended, and 200 mT absolute-maximum checks; and the TSSOP-16 package envelope.
- TDK TAS8240-BAAA: redundant analog two-axis TMR model; two sensing sites separated by 0.85 mm; four Wheatstone bridge outputs arranged as two SIN/COS pairs; 1.5 Vp-p ideal output; field qualification and angle-error reporting; and a TSSOP-16 package envelope.

The TAD2141 and TMR2584S datasheets do not specify a numeric die-center depth, so FluxLab documents and uses the package geometric center. TAS8240 is sampled at both published physical sites; bridges 1/2 use site 1 and bridges 3/4 use site 2. TDK operating-field tables assume an in-plane field; a nonzero Bz is reported as unqualified rather than assigned an invented tolerance. The CT130 public sheet does not disclose a saturation or absolute-maximum field, so its ideal transfer clips at the published ±150 mT operating boundary without claiming that the physical bridge saturates there. Datasheet error, noise, temperature, and timing values are not randomized into the outputs.

Package variants share one electrical transfer model but may have different bodies, pin layouts, sensing axes, and active-site coordinates. Always pass a sensor through `resolveSensorDefinition()` in both the Three.js package renderer and the `/api/simulate` request builder; otherwise the gold observer point and the field actually sampled can disagree. An absent or invalid variant must preserve the model's declared default for backward compatibility.

These are deterministic transfer-function models, not semiconductor, magnetic tunnel junction, amplifier-noise, or Monte Carlo simulations. When adding a real part:

1. use the manufacturer's current datasheet;
2. retain its source URL and operating range;
3. distinguish typical values from guaranteed limits;
4. state whether a value was specified, fitted, or assumed;
5. add range and saturation behavior rather than extrapolating indefinitely.

## Reference benchmarks

The left sidebar has a dedicated benchmark dropdown backed by `app/reference-benchmarks.ts`. Keep the provenance labels semantically distinct:

- `Direct` is reserved for published geometry paired with an exact numeric target and no fitted parameters. No current catalog case uses this label.
- `Curve` means the geometry is published and the comparison target is an explicitly approximate visual reading from a manufacturer plot. The TMAG5253 slide-by case predicts 66.197 mT magnitude against about 72 mT in Figure 9-6. The head-on case predicts 13.182, 25.367, and 57.950 mT against about 13, 24, and 56 mT in Figure 9-9. Preserve the notes about the datasheet tables' +/-80 mT design/range statements; do not present those as exact plotted points.
- `Geometry` means the mechanical setup is fully recreated but no table-grade numeric error is claimed. The TMAG5170 quad case uses four sensing centers at 25 mm pitch, a 25 mm x 3 mm N45 disc, 15.2 mm Hall-center air gap, 100 mm travel, and the published independent X +/-25 mT and Z +/-50 mT ranges. Figure 4-6 provides only a measured plot; the ideal FluxLab peaks are roughly 19–20% above visual readings from that plot.
- `Fitted` means at least one unpublished parameter was chosen to reproduce the target. The DRV5055 case assumes average N35 at 25 C and fits a 2.116 mm package-top gap to TI's +/-75 mT endpoint. It must never be described as independent validation.

Each definition supplies magnets, sensors, selected probe, plane, moving axis, sweep samples, source link, comparison labels, and an assumption note. Add new cases there rather than branching the UI. Importable copies live in `examples/`, and a top-level `reference.id` restores the matching comparison card. Backend regressions in `backend/test_main.py` lock the expected fields and the quad pitch/air-gap construction.

The first benchmark loaded during a browser session snapshots the current workspace through `app/benchmark-session.ts`. Switching directly to another benchmark preserves that original snapshot. **Remove benchmark and restore workspace** restores scene objects, selection, visualization settings, transform controls, sensor switch states, and motion targets/step count, then triggers a fresh physics solve. Opening a project deliberately clears the temporary snapshot because the imported file becomes the new authoritative workspace. Benchmark snapshots are session memory only and are not written into project JSON.

## API contract

The service runs at `http://127.0.0.1:8000`.

- `GET /api/health`: returns status, engine name, and Magpylib version.
- `POST /api/cad/import`: accepts one bounded multipart `.step`/`.stp` upload and returns closed body records with local transforms, display surfaces, preview/refined tetrahedral meshes, bounds, volume, topology diagnostics, and timings. The async route dispatches to a one-process executor; preserve that boundary.
- `POST /api/simulate`: accepts native magnets/soft bodies, `cad_bodies`, sensors, plane configuration, resolution, field-line and vector-plane flags, plus optional request sequencing context. Responses add induced-material results, stage timings, and cache diagnostics without removing existing fields.
- `POST /api/simulation-jobs/cancel`: cooperatively cancels later stages for a client/run ID.
- `GET /api/project-library/status`: accepts `mode=local|full`; local mode reads only the connection record, while full mode checks GitHub CLI identity and ahead/behind state without exposing credentials.
- `POST /api/project-library/connect` and `/disconnect`: clone or create one explicit GitHub repository and manage FluxLab's connection record.
- `POST /api/project-library/checkpoint`: write, deduplicate, commit, and attempt to push one project snapshot.
- `GET /api/project-library/history/{project_id}` and `POST /api/project-library/restore`: list or read only commits for that stable project path.
- `GET /api/project-library/projects` and `/projects/{project_id}`: list or open current snapshots from the shared repository.
- `POST /api/project-library/push` and `/sync`: retry outgoing commits or pull remote history using the configured upstream.

The frontend runs at `http://127.0.0.1:3000` and calls the API directly. CORS accepts only the local `localhost` and `127.0.0.1` frontend origins because the service can perform explicit local Git operations. Revisit origin policy and API addressing before exposing the service through Tailscale or another host.

If the request or response schema changes, update the Pydantic models in `backend/main.py` and TypeScript types/call sites in `app/simulator.tsx` together.

## Project and package format

The current normalized project format is version 8. Disconnected export wraps it in a gzip-compressed `.fluxlab` file; local open detects gzip by its header and still accepts legacy plain JSON. Repository checkpoints retain readable JSON metadata while externalizing large CAD meshes. The normalized project contains:

- `name`: the user-facing project name shown in the header and used for the downloaded `.fluxlab` filename
- `projectId`: an optional stable ID used as the Git repository path; legacy files receive a new ID when opened
- `savedAt`: an optional ISO timestamp written by new saves and shown beside the project name
- `magnets`: array of magnet records
- `softBodies`: array of rectangular soft-magnetic bodies and resolved material snapshots
- `cadAssemblies`: imported source metadata and per-body surface/physics meshes, role, resolved magnet/soft/structural material snapshot, visibility, and current transform
- `sensors`: array of independently configured probes
- `view`: field-plane choice, offset, the viewport's millimetre translation-snap increment, and its degree-based rotation-snap increment
- `motion`: shared frame count plus a target position and rotation keyed by native magnet, native soft body, imported CAD body, or sensor ID

The Save button always opens a naming dialog prefilled with the active project name. Disconnected saves download `.fluxlab`; connected saves checkpoint the stable project path and receive the backend's authoritative timestamp. Opening a file or Git version restores its timestamp. New and unsaved projects, plus older files without `savedAt`, leave the header's saved-time area blank. New workspaces begin as `Untitled`; opening an older unnamed file derives a readable name from its filename. Each magnet stores `materialId`, `gradeId`, `remanenceBand`, `temperatureC`, and the calculated `remanence`. Each sensor stores its selected datasheet model and, where applicable, its device range option and `packageVariant`; TMAG5170 sensors may also store `hallRanges` as independent X/Y/Z full-scale values. DRV5055 records without package metadata deliberately resolve to DBZ SOT-23. Motion targets remain separate from each object's current transform so frame 1 and the configured final frame remain distinct. The importer intentionally accepts versions 1-7, including older single-`sensor` files and former generic Hall/TMR IDs; those versions receive an empty `cadAssemblies` array without changing existing results. Files without translation or rotation snapping receive the 0.5 mm and 5° defaults respectively. Older TMAG5170 files receive three copies of their former common `hallRange`. Older projects receive motion targets equal to their imported object transforms. It validates range and package values against the selected part and restores a model-appropriate default when an older setting is incompatible. Magnets without material metadata are imported as `custom`, preserving their exact old remanence instead of silently assigning a grade. Preserve these migrations when evolving the file format, or add an explicit migration function.

Reference examples may add a top-level `reference.id`. The optional metadata restores the matching benchmark comparison panel when a reference project is saved and reopened; ordinary projects omit it.

## Running and validating

Recommended local start on Windows:

```powershell
.\start-simulator.ps1
```

This creates `.venv` on first run, installs Python requirements only when their hash changes, builds production assets only when frontend inputs change, starts Uvicorn on port 8000, and starts the web interface on port 3000. `-Mode Development` explicitly enables HMR. The production wrapper works around Vinext 0.0.50's Windows nested-static-path issue by serving `dist/client/assets` on the public port and proxying server-rendered requests to a private Vinext port.

Useful checks:

```powershell
npm run lint
npm run build
npm test
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py" -v
Invoke-RestMethod http://127.0.0.1:8000/api/health
```

`npm test` runs the focused Node magnet-material, sensor-transfer, and motion-interpolation tests plus the production build. The Python command covers accepted magnet material metadata, rotated sensing offsets, field changes at displaced observers, and multi-site aggregation. For physics changes, also verify at least:

- one magnet gives a finite field with the expected sign on its axis;
- two identical colocated sources give twice the field;
- rotating a sensor changes local components but not the global vector;
- multiple probes return separately keyed results;
- a multi-die probe returns each physical site plus the correct package mean;
- an empty magnet list returns zero vectors;
- an empty sensor list still permits plane and field-line calculation.
- an imported closed cuboid magnet agrees with the equivalent native cuboid at observation points;
- an imported soft body with relative permeability 1 adds no induced field;
- imported CAD survives project/package and Git asset round trips without mesh duplication.

For UI changes, verify adding, selecting, editing, and deleting both magnets and probes, and check the browser console for errors.

## Modeling boundaries

The opt-in CPU worker is an exception to the default linear material path below:
it evaluates the sourced reversible isotropic AISI 1008 law nonlinearly. Other
presets remain linear. It still excludes hysteresis, contact dynamics and
irreversible permanent-magnet demagnetization; source-domain warnings and strict
force-quality gates must remain visible. Use start-cpu-simulator.ps1 on 3002/8003.

The current model assumes uniformly magnetized permanent bodies and quasi-static motion. Grade selection and a reversible linear Br temperature correction can change the assigned rigid polarization, but the model does not calculate whether that polarization remains physically stable. Native and imported soft materials use a static, isotropic, linear induced-magnetization approximation. It does not model:

- nonlinear saturation or nonlinear B-H curves (the UI reports saturation-reference validity only)
- magnetic hysteresis in the magnetic circuit
- eddy currents and transient electromagnetic coupling
- magnet-to-magnet demagnetization or changed operating points
- sensor loading of the field
- mechanical contact, structural deformation, or force/torque

Linear steel/ferrite geometry can alter the FluxLab field through the material-response solve, including imported arbitrary closed solids, but this is not a nonlinear FEM solution. Use an FEM tool such as FEMM, COMSOL, or Ansys Maxwell when the omitted effects matter. Do not imply that adding visual detail makes the analytical result equivalent to FEM.

## Known architecture constraints

- CPU optimizer implementation/verification (2026-11-21): read docs/cpu-solver-optimization.md and the final header in docs/cpu-optimization-checkpoint.md. Frozen pre-change solver is backend/quadrature_reference.py; reference remains default and live services were NOT restarted. FLUXLAB_FEM_OPTIMIZATIONS=optimized opts into exact bounded material batches/gradient reuse, nonlinear-only inexact inner solves, release of unused initial/projection factors, target-quality accepted-cache reuse and guarded transfer. Transfer MUST project combined total material potential before reconstructing the new lifted unknown; separate projections lose cancellation (FL-FEM-TRANSFER-LIFT-001). Require BOTH lower target residual and energy: the residual-only Periphery trial matched fields but regressed from22 to34 Newton updates. Final guard rejects it; do not advertise its29.9min as a production-policy speed. START/end strict mathematical comparisons pass, with sampled solve-memory reductions49%/43%; original-vs-tighter-root deltas are explicit. Resumed timings were contended by another app using4.6CPUcores, starting11:45 after baseline runs; leave other apps untouched and keep clean performance qualification pending. New65backend/81frontend/15analysis/5hinge tests, numerical/policy/private-worker checks, lint/build pass (existingchunkwarning). Preserve failed/cancelled experiments and old-default deltas; do NOT derive pointwise field bounds from global/preconditioned residual tolerance. Material/geometry/quality and physical force-validation limits are unchanged; no GPU/security/cloud changes, commits or pushes.

- `FL-POSE-EULER-CONVENTION-001` (fixed 2026-11-20): this recovered CAD branch rendered intrinsic XYZ while Python/project angles are extrinsic xyz. A [90,0,90] probe reproduced viewer -Y versus backend +X for local +Z. app/scene-rotation.ts now supplies Three intrinsic ZYX to all scene object roots; motion quaternions/extraction use the same Rz Ry Rx contract. Stored angles, backend physics and project versions are unchanged. Independent mixed-axis basis, world-gizmo serialization and hinge-composition tests pass. The actual 20-frame/ten-body Periphery transforms match the earlier export to 8.33e-17; that single-axis project was not physically changed. Do not restore default XYZ or migrate stored values.

- CPU delivery checkpoint (2026-11-20 evening, supersedes pending-live statements below): all20 actual Periphery preview frames prepared, played and scrubbed at1/10/20 with combined lines. Frame10 J peak/mean1.6579/.0621T; frame20 1.1361/.0425T. Actual refined END completed at712,963DOFs, residual6.5893e-14; strict material/virtual-observer API validation passed with Jpeak1.279774T, Hmax708.195A/m and zero outside-source sites/volume. The cold refined UI solve took18.6min, not a speed benchmark. START still reports sharp-edge source extrapolation, and live mesh-force convergence/bench qualification remain unestablished. Final console errors were empty. 81frontend/64backend tests, lint/build pass. HMR after the rotation repair reset only the temporary prepared cache; every stored pose is unchanged. FL-REFINE-STALE-RESULT-001 has unique run cancellation, abort/sequence guards and result-derived quality labels; a real interrupted refinement returned409 and subsequent START/END previews returned200. CPU tab3002 is marked deliverable at refined END; CUA completion_summary already sent. Original3000/8000, projects and Fusion are untouched. Read docs/cpu-solver-checkpoint.md for evidence and limitations.

- CPU continuation update (2026-11-20 20:47 PST): read the checkpoint's new header and `docs/steel-force-validation.md`. Exact integration-site scalar Newton is opt-in with `start-cpu-simulator.ps1 -Engine quadrature` on 3002/8003; permanent-only/default services stay unchanged. FL-FEM-IR-SIMD-001 reproduced a 0.542939 full-step residual despite a converged matrix solve; explicit scalar integration and an always-on full Newton equation check repair it. FL-FEM-WARM-LIFT-001 compensates a changed applied-potential boundary lift before warm starting (nonuniform nonlinear test: nine updates to three, same final fields). FL-FEM-STATE-LIFETIME-001 adds a cancellable API scene lease over solve AND all sampling; three concurrent request and typed sampling-failure/unlock tests pass. The current cluster p3/h2 result agrees with the same-mesh independent symbolic formulation within about 0.0011%, but volume Hmax 740817 A/m exceeds source 203108 A/m at sharp edges (0.010624% of sites, 0.000060317% of volume). It is explicitly extrapolated, not hardware-qualified. A faster p2 trial misses 10% preview agreement (South ~15.8%) and was not enabled. Keep p3/p4 qualities, all source data, geometry and force gates unchanged. Full 64 backend, 78 frontend, 11 analysis and five hinge tests pass across latest runs; actual updated 20-frame browser completion is still pending. Only owned test services were restarted after closing their test tabs; original projects/Fusion and 3000/8000 remain untouched. No Warp/cloud/security work, commits or pushes.

- Latest CPU handoff: read `docs/cpu-solver-checkpoint.md` before continuing. The earlier START eight-gate pass was followed by a stricter live volume-quadrature source-range failure; it is not full qualification. Strict QA now includes volume audits, while normal preview extrapolation is explicitly labeled, never claimed validated. A faster exact quadrature-point candidate passes derivative/sphere controls but is not activated yet. Current worker source/runtime differ during development; preserve active jobs, original services and uncommitted work. Full current status and live handles are in that checkpoint.

- CPU continuation checkpoint (2026-11-20 evening; supersedes the GPU-only objective in older notes): the active goal explicitly permits CPU or GPU, requires a working magnet/steel version and cluster testing, and asks for no user intervention while the user sleeps. No remote spending, WSL continuation, native Warp retries, security changes or unrelated application shutdowns. `backend/nonlinear_fem.py` is an isolated 0.13.0/NGSolve direct-constitutive Newton formulation; do not import it into the Magpylib-5 API process. `nonlinear_worker.py` owns it through private JSON-lines pipes; `nonlinear_client.py` is the API bridge. Opt-in `FLUXLAB_NONLINEAR_CPU=1`; original production services remain unchanged. New development services are 3002/8003, not a restart-policy bypass of 3000/8000. AISI 1008 uses unmodified Modelica coefficients in nonlinear_materials.py; all other snapshots remain linear. Never silently fit force targets, clamp outputs, relax the declared quality gates or substitute a hysteretic measured branch for the reversible law. Exact sphere controls pass at .05/.5/.9 T; initial direct cluster and applied-magnet/fixed-soft-mesh formulations agree near 1.69 N/lever, but finer convergence/live motion remain pending. Fixes in the new route: exact no-response bypass, bounded triangle/observer arrays (250,000 pairs), full-scene rather than additive-induction worker fields, SI/rotated sensor regressions, warm starts and immutable old-pose field snapshots. `solverGeometry` is optional/additive v8 CAD data, validated against the display envelope: physical cylinder snapshots preserve exact CAD centers rather than float-STL bounds; exact STEP stores text/origin, never an arbitrary file path. The CPU Periphery v2 package is separate from the original under Downloads/FluxLab-Periphery-D3p2-20261119; no Fusion writes. Private test worker restarts were used after closing its temporary browser tab, with original APIs/apps untouched. Full 61 backend/77 frontend tests, lint/build passed before the latest optional-geometry additions; four-rotation physical-geometry checks and the real warm-start worker test pass afterward. Re-run full checks after remaining edits. Read docs/steel-force-validation.md and latest timeline, preserve failed reports and do not mark the goal complete before live cluster and numerical checks finish.

- GPU goal / WSL checkpoint (2026-11-20 morning): user set an active goal "just work until we have a working version" following the proposed local WSL2 GPU-service plan. The initial System32 stub would not bootstrap, so installed official Microsoft WSL 3.0.5 x64 via the documented MSI route; verified release SHA256 `2313efc5873e3f8552f42e77f950fabd913c0289078fa89d2100f3421a525eaa`, valid Microsoft Corporation signature, user-approved UAC and MSI exit 0. `wsl --version` now succeeds (3.0.5.0 / kernel 6.18.58.1-1), but the installation reports required component changes need reboot. No reboot or confirmed Linux/GPU execution occurred. User then requested a different plan instead of reboot and declined remote GPU rental. Stop further WSL setup pending clarification of whether the objection is reboot timing or WSL itself. No cloud spending/uploads or security changes are authorized. Read-only status confirms SAC/antivirus/real-time protection all On; native Windows Warp block is unchanged. Keep full GPU/FluxLab goal active and incomplete; do not call WSL installation or CPU-reference tests a working GPU version. Preserve installer/log in ignored outputs/installers and see tools/warp_solver/README.md. Existing source work and user projects remain untouched.

- Warp runtime authorization/block update (2026-11-19, 22:34 PST; supersedes the earlier user-imposed runtime restriction below): user explicitly said to proceed with local testing. A single `warp.init()` attempt failed loading `.venv-warp-validation/Lib/site-packages/warp/bin/warp.dll`, WinError 4551. Code Integrity event 3077 at 22:28:13 PST confirms policy `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`; SHA256 `958E7E9B3E3FD03D508079E13C2E4768EFAE41CA5C56432D9415F28EAC2F8EC1`, Authenticode NotSigned. No kernel/JIT/GPU benchmark ran. User authorization is no longer the blocker; Windows policy is. Do not disable controls, relocate/rename/rebuild binaries or try other packages to evade this block. Normal Windows/security-admin review is required before another native attempt. Read-only evidence is captured in ignored `outputs/warp-runtime-policy-block-20261119.json`; live services, projects, solver dependencies and security settings are unchanged. No separate computer is inherently required by the solver design. Native/Warp/CAD/physical qualification remains pending.

- Warp foundation checkpoint (2026-11-19 evening): the user selected NVIDIA Warp with real-world accuracy first and explicitly requested that native runtime testing stay OFF this PC, including CPU-only Warp tests because the standard Windows wheel initializes the CUDA driver. New `tools/warp_solver/` is an isolated, unactivated float64 P1/P2 tetrahedral nonlinear scalar-potential prototype, with separate fixed permanent polarization and sourced isotropic B-H laws. Do not import it into live FastAPI yet, call `warp.init()`, execute/JIT its kernels here, resume the old cuDSS probe, or bypass application-control policy. `.venv-warp-validation` is ignored and contains pinned packages; only independent NumPy/SciPy/Gmsh reference checks ran. Fifteen equation/input tests pass without even importing Warp. P1 sphere studies FAIL the unchanged 1% gate (21.52%, 11.07%, 7.42%); P2 coarse FAILS at 1.40%, then P2/0.75 mm reaches 0.564% at 8-radius air boundary and 0.347% at 12 radii for 0.05 T excitation. These are CPU-reference results, not Warp execution or CAD/force/physical qualification. Direct J(H) evaluation makes constitutive agreement true by construction; require independent flux/interface, analytic, mesh/domain, force and bench checks before claiming accuracy. Full status, evidence paths, restrictions and remaining work are in `tools/warp_solver/README.md`. Preserve previous failed start-FEM reports; no new result has repaired or qualified Periphery's start force. The user already chose seamless same-scene magnets/steel handling, superseding the earlier unanswered-product-choice note below.

- Latest steel checkpoint (2026-11-19, 12:06 PST; supersedes in-progress notes below): the 0.125 mm start-interface FEM study completed at 90,071 elements / 792,444 DOFs. Force-vector refinement change is only 0.1302%, but worst near-face constitutive error is 0.61521 T against the fixed 0.11224 T maximum; p95 is 0.01308 T and passes. Overall START qualification FAILS; END passes the previously declared sampled/last-refinement gates. Named this observed experimental-route failure FL-FEM-CONSTITUTIVE-001 (not a proven upstream defect). Worst point is near the West top edge at (-8.55, -0.33333, -0.01) mm. Keep every failed report and do not qualify the approximately 1.69 N start force just because force integration converged. A version-guarded damping/depth experiment changes numerical iteration only, not material data or tolerance; its exact-sphere test passes but its cluster run was cancelled without a result. All heavy numerical jobs ended; no nonlinear solver is integrated in the live UI. Further accurate-analysis work needs targeted edge/material-order or energy-based FEM treatment, fixed-gate verification, and a product choice about a separate slow accurate mode versus replacing interactive calculations. User preference was requested asynchronously and is unanswered at this checkpoint. See docs/steel-force-validation.md and the final timeline row. Existing source fixes are tested; main services require a normal restart to activate them, and the earlier rejected restart must not be bypassed. Validation: 57 backend tests, 77 frontend tests, ten analysis tests, three isolated material tests across the original and added control runs, lint/build and whitespace/compilation checks passed. No claim of completed steel qualification or physical validation.

- Steel verification continuation (2026-11-19): FL-CAD-CELL-CENTROID-001 is also fixed: use native Tetrahedron cells, whose barycenter is the volume centroid; a skewed/rotated tetra test preserves external fields while correcting collocation. A complete CAD-scene rigid rotation/translation and the real HTTP/ASGI JSON response now have regressions. The isolated end FEM order-4 h=2.0-to-1.6 mm check passes the declared endpoint gates (max force-vector change 1.325%, cardinal spread 1.118%; 0.11577-0.11707 N end attraction). This is last-refinement agreement, not an asymptotic GCI error bound. The completed start order-3 run FAILS near-face constitutive checks (5.73 T interpolated peak, 3.85 T maximum residual), despite settled iteration and plausible cell-centre samples. Do not accept centroid-only saturation checks. Local-interface start refinements remain in progress. All 57 backend tests and nine analysis tests pass; failed physical/numerical studies are distinct from regression success. `force_quality.py` is executable, exits nonzero on failure, and requires separate named audits for all four magnets. No nonlinear solver has been activated in the main UI.

- Steel verification work (2026-11-19) is documented in `docs/steel-force-validation.md`. New tested source fixes are FL-CAD-CACHE-001 (content-hash actual CAD surface/tetra geometry, never sourceId/cell count alone), FL-CAD-SEED-001 (seed at transformed local bounds centre), and FL-CAD-MEAN-001 (volume-weighted polarization magnitude). `/api/simulate` additively accepts `cadVolumeMm3` and returns separate mesh-volume agreement diagnostics, with a 1% volume-only gate and explicit convergence-not-checked state. Reattach diagnostic CAD volume on cache hits, excluding it from the physical cache key. Do not equate volume agreement with force convergence. The old 372-cell prototype mesh fails volume by 12.62%; true-STEP meshes fix volume to about 0.16% but still fail the old linear cell solve. The optional `.venv-material-validation` uses pinned material-response 0.13.0 / Magpylib 6.3.0 / NGSolve, separately from live 0.4.0. It follows the sourced AISI 1008 B-H curve, not a clamp or fitted permeability. Direct finite-difference FEM forces failed; `backend/force_stress.py` provides independently tested air-surface Maxwell stress quadrature, while `tools/analysis/force_quality.py` keeps explicit per-direction/per-endpoint numerical gates. Cluster force convergence is still in progress, not passed. Keep failed reports. The service restart was rejected by execution policy; original main processes remain on 3000/8000, updated test API on 8002. The browser project was backed up locally. Do not imply the offline FEM route is integrated in the live viewport or silently bypass the restart restriction.

- Periphery prototype revision (2026-11-19): local Fusion MCP work created a separate unsaved native copy and exported revised STEP/F3D plus a portable `Periphery D3.2 N35 prototype` project under `Downloads/FluxLab-Periphery-D3p2-20261119`. All four actual magnets are now 3.2 x 1.5 mm N35, with 3.4 mm pockets and 0.2 mm total diametral clearance. `d290` is driven by new diameter/clearance parameters; the four extrusion lengths are bound to 1.5 mm; a final cylindrical-face offset removes the pocket allowance from physical magnet bodies. Original centers, housing, steel, AISI 1008 snapshot and all 20-frame hinge/seating targets are retained. The original cloud master is unmodified. Guarded one-off scripts and MCP error/retry caveats live in `tools/fusion-mcp/README.md`; portable regeneration/field/STEP/codec checks live in `tools/fusion-exporter/`. No starting BRep intersections or new feature-health failures were found (original Fillet1 state 3 remains). Revised surfaces are closed and analytic-cylinder field error is <0.018% at tested points; these checks do NOT qualify force or structural strength. Preserve FL-CAD-FORCE-001 warnings and clipping-allowed seating. Historical notes below about unchanged 2.2 mm CAD proxies refer to the original projects, not this separate prototype.

- `FL-CAD-AXIS-LABEL-001` (observed, not fixed 2026-11-19): `cadAxisKey` in `app/simulator.tsx` uses exact component equality to classify imported magnetization vectors, then displays +Z for unrecognized vectors. Fusion cardinal axes can contain roundoff (e.g. North `[-6.48e-16,-1,0]`), so the inspector can falsely show +Z although saved properties and backend requests retain the correct inward vector. The new prototype's real frontend round-trip verifies every axis is preserved. Do not "repair" physics by changing these to the displayed +Z. A later UI fix should classify near-cardinal directions with a justified angular tolerance and explicitly display custom directions instead of silently labeling them +Z.

- `FL-EDIT-UNDO-001` (fixed 2026-11-19): this branch had no scene Undo/Redo action or stack. `app/scene-history.ts` now retains at most 50 immutable snapshots of magnets, soft bodies, CAD assemblies, sensors, motion targets and step count. Use structural sharing; never clone/serialize CAD meshes per drag. Value-identical updates do not record history; selection and pose switches update context only. The layout effect defers recording during `transformDragging`, making each completed drag one edit. An explicit reset revision ensures New/Open/benchmark reset works even if no tracked scene values changed. Restore aborts obsolete work, clears prepared frames and switch states, restores selection/pose context, and requests fresh physics. Local keybind storage v5 adds configurable Ctrl+Z / Ctrl+Shift+Z and preserves v4 custom Add object bindings; missing new shortcuts must not reset older custom Ctrl+Z bindings. Keep shortcuts inert in editable fields/modals and while dragging/preparing/playing. History is session memory only, separate from project v8 and Git history. The user's accidental Housing Z=3.7 mm / Steel Z=-2.5 mm displacements were restored to their saved zero transforms. A separate portable recovery copy is under ignored `outputs/periphery-restored-before-undo.fluxlab`; original project files remain intact.

- `FL-VIEW-DRAG-SELECT-001` (observed, not fixed 2026-11-19): releasing a successful viewport gizmo drag can issue a mesh click and select a different body under the release point. A browser test moved Housing X from 0 to 3.3 mm and then selected Lever E on release. Scene history still records one edit and restores the correct housing transform. Do not confuse this selection click-through with a failed drag or failed undo; address it separately with input/selection regressions. Standalone TypeScript checking also still reports pre-existing TransformControls nullable-ref, sensor lead tuple and Cloudflare ambient-type errors; lint, model tests and the production build pass independently.

- The completed AISI 1008 diameter screen (2026-11-18, ignored `outputs/periphery-1008-sizing.json`) tested 2.0 and 2.6–3.5 mm at fixed N35/1.5 mm length and saved motion. All-four/equal-four-metric RMS picks 3.2 mm, 13.79% error, but this is NOT a hardware recommendation. Start attraction ranges 1.230–1.595 N and end 0.10741–0.11652 N; preview/refined start changes by 59–129% and end by 31–43%. Peak polarization 23.79/3.162 T exceeds the 1.6 T engineering guard at both endpoints. UI was reopened on `Downloads/Periphery-key-cluster-1008.fluxlab`, with AISI 1008 assigned and a refined current-frame solve verified; only its steel snapshot changed. Original CAD proxies remain 2.2 mm and physical diameter trials exist only in the analysis. Original `Downloads/Periphery-key-cluster.fluxlab` is preserved. Do not confuse preview/refined field regression passes on simple fixtures with force qualification of this CAD assembly.

- AISI 1008 screening preset (`aisi-1008-linear-screening`): Modelica 4.1.0's AISI_1008 curve parameters yield secant mu_r = 2082.436333783092 at B = 1.0 T. The current solver freezes that value; do not imply a nonlinear or supplier-specific material solve. Its 1.6 T diagnostic reference is an engineering guard, not measured saturation. Coercivity 0 explicitly means unknown/unused in this model, not a physically zero coercivity; reference temperature 20 C is assumed and no thermal correction is available. `tools/analysis/periphery_1008_sizing.py` changes the material snapshot in a separate project copy and screens all four endpoint force metrics/per-lever results without moving objects or changing their stored geometry. Magnets are physically 2.0 x 1.5 mm even though the original CAD pocket proxies remain 2.2 mm. All diameter tests are transient analysis geometry, not pocket edits. Preserve the original project and failed validity/convergence diagnostics; do not call the best screen a qualified manufactured diameter.

- `FL-CAD-FORCE-001` (Periphery force study, 2026-11-18): the Fusion fallback's coarse voxel-to-tetrahedron meshes are not force-qualified. The steel CAD volume is 904.813 mm³, versus 1035.440 mm³ preview and 1019.005 mm³ refined. The refined 6-by-7 lateral layout also breaks cardinal symmetry. The user confirmed the 2.2 mm Fusion magnet bodies are clearance proxies for actual 2.0-by-1.5 mm magnets; the analysis rescales only magnetic geometry in memory and now defaults to that physical diameter. Actual 2 mm refined start-force magnitudes range from 0.455 to 0.662 N despite equivalent cardinal geometry; East changes from 0.176 N preview to 0.606 N refined. Force quadrature at 500 versus 1000 targets changes by less than 0.01%, so the dominant failure is the material discretization, not integration finesse. The linear solve reports 25.06 T peak polarization against its assumed 1.6 T reference. Do not present these extrapolated, unconverged forces or diameters fitted to them as hardware-qualified. Read-only scripts in `tools/analysis/` reproduce the restored eight-magnet reference, current CAD forces, size trials, and audits without changing a project. The old reference was recovered from a later steel-study save: explicitly reset its enlarged 2West to 2 mm and omit soft plates when reproducing the requested eight 2-by-1.5 mm N35 baseline. Current-force estimates include the saved prescribed seating slide, not a confirmed real-life hinge. The open project's original 2.2 mm CAD source bodies remain unchanged by these scripts.

- The authoritative backend is Python and cannot be deployed as-is in the Cloudflare Worker frontend. A hosted build needs a separately hosted Python API, a compatible service binding, or a different physics runtime.
- GitHub project history is also a local-service capability: a hosted frontend alone cannot access desktop Git, GitHub CLI credentials, or `%USERPROFILE%\.fluxlab`. A remotely hosted version needs a separately authenticated server-side repository service.
- `.openai/hosting.json`, `worker/`, `db/`, `drizzle/`, and `examples/d1/` largely come from the Sites starter. D1 and R2 are disabled, and no database is required by FluxLab today.
- The main interactive UI remains in a large `simulator.tsx`; benchmark records are already extracted to `reference-benchmarks.ts`. If the UI grows, prefer extracting physics API types, scene components, and project serialization into focused modules without changing behavior.
- The 3D scene uses metre-scale Three.js coordinates even though UI values are millimetres. The camera near plane must remain much smaller than the scene (`0.0001` currently); a larger default near plane clips the entire scene.
- Full field-line recomputation is debounced by 160 ms. Preserve responsive previews when adding expensive calculations.
- Performance baselines and the reproducible runner live in `performance/`. Preserve permanent-only values to 1e-12, soft-material values to 1e-10 relative tolerance, and exact cached line coordinates. Keep the material cache bounded by entries and solved cells.
- STEP import is a local Python-service capability and is unavailable to a frontend-only hosted deployment. Gmsh/OpenCASCADE is process-global; keep imports serialized in the dedicated process executor. Version 8 portable packages can be large despite gzip, while repository saves deduplicate meshes through content-addressed assets.

## Agent change checklist

Before finishing a change:

1. Confirm working-tree scope with `git status --short` and preserve unrelated user edits.
2. Keep UI units and backend SI conversion consistent.
3. Update TypeScript and Pydantic schemas together.
4. Preserve version-1 through version-7 import compatibility, including single-sensor and pre-CAD projects.
5. Keep sensor datasheet provenance visible.
6. Run `npm run lint` and `npm run build`.
7. Exercise affected API behavior and interactive controls.
8. Do not commit `.venv`, caches, logs, generated previews, `work/`, or `outputs/`.
9. Append completed work to `timeline.md` with local timestamps and evidence notes.

## Git history at the time of this guide

- `e3d9cf2` — Build interactive multi-magnet sensor simulator
- `83f0b88` — Support multiple independent sensor probes
- `87e5583` — Document repository architecture and project timeline
- `481c8f2` — Merge the GitHub repository's initial main branch before publishing local history
- `cbaf3c3` — Implement qualified Hall/TMR datasheet sensor models
- `5e62374` — Add datasheet magnet material models
- `929c240` — Add interactive scene view cube
- `ac3840f` — Fix ViewCube camera navigation
- `c819f76` — Remove ViewCube from simulator
- `8a87a06` — Document ViewCube archival
- `ab2f2e6` — Add Hall and TMR sensor catalog models

Use concise, outcome-oriented commit subjects. Do not rewrite or squash existing history unless the user explicitly asks.
