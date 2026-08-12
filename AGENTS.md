# FluxLab Agent Guide

This file is the working guide for coding agents modifying this repository. Read it before changing the simulator. The user-facing overview remains in `README.md`; historical work is recorded in `timeline.md`.

## What this repository is

FluxLab is a local interactive simulator for permanent-magnet arrangements and magnetic sensors. It exists because the Texas Instruments Magnetic Sense Simulator is oriented around a single magnet and TI sensor parts. FluxLab supports multiple cylinder and cuboid magnets, multiple independent sensor probes, combined-field visualization, and datasheet-level Hall-effect and TMR output models.

The application has two processes:

1. A React/Three.js interface renders the scene and owns editable project state.
2. A Python/FastAPI service uses Magpylib to calculate the magnetic field, vector planes, and field-line paths.

The Python service is authoritative for magnetic-field values. The frontend converts those values into the output representation of the selected Hall or TMR model.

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
│   ├── project-file.ts        # Named version-7 save/open codec and legacy migration
│   ├── project-file.test.ts   # Project round-trip, naming, and migration tests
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

GitHub project-library state is optional and local-service-backed. The Settings General tab connects one `owner/repository`; the Version history tab operates only on the active project's stable `projectId`. The header Open action is a modal chooser, not a direct file-input trigger: it refreshes and lists repository projects when connected, shows a Connect to GitHub route into the existing General settings when disconnected, and always retains a local JSON-file path. Both repository and local opening confirm before replacing workspace state, and successful loads close the chooser. Keep scene shortcuts inert while this modal is open. While connected, Save sends the normalized project snapshot to the backend, which stores it in `projects/<projectId>/<projectName>.json`, omits identical commits by comparing content without `savedAt`, commits changes, and attempts a push. The project ID directory is the stable identity; renaming a project renames the JSON file while directory-scoped history and restore keep working. Older `project.fluxlab.json` files migrate on the next save. A failed push keeps the local commit and is recoverable through Push now. The `.version-list` timeline owns its vertical overflow through a responsive maximum height and remains keyboard-focusable; do not move long-history scrolling back to the complete Settings sidebar. Restore reads the applicable historical JSON with `git show` and loads it as unsaved workspace state; it never resets or rewrites Git history. `loadedProjectVersionCommit` separately tracks the checkpoint loaded into the workspace: Version history marks repository HEAD as Latest, marks that source checkpoint as Loaded, and must offer Restore latest whenever those commits differ. Saving or opening the repository's current project advances the loaded marker to that project's newest commit. JSON export remains separate.

`app/motion-simulation.ts` owns deterministic scene-object motion interpolation. The viewport has a Start/End pose switch: Start edits the canonical transforms and End projects every object's motion target into the scene, so the same gizmos can edit either endpoint. A run captures each permanent magnet, soft plate, and sensor package as frame 1, then linearly interpolates all objects to their independent end transforms; the final requested frame reaches every target exactly. Playback advances through cached per-frame solves, so the geometry, field visualization, sensing-center positions, and sensor readouts correspond to the same visible frame. Project motion data is UI state and does not change the backend API schema.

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
- `POST /api/simulate`: accepts magnets, sensors, plane configuration, resolution, field-line and vector-plane flags, plus optional request sequencing context. Responses add stage timings and cache diagnostics without removing existing fields.
- `POST /api/simulation-jobs/cancel`: cooperatively cancels later stages for a client/run ID.
- `GET /api/project-library/status`: accepts `mode=local|full`; local mode reads only the connection record, while full mode checks GitHub CLI identity and ahead/behind state without exposing credentials.
- `POST /api/project-library/connect` and `/disconnect`: clone or create one explicit GitHub repository and manage FluxLab's connection record.
- `POST /api/project-library/checkpoint`: write, deduplicate, commit, and attempt to push one project snapshot.
- `GET /api/project-library/history/{project_id}` and `POST /api/project-library/restore`: list or read only commits for that stable project path.
- `GET /api/project-library/projects` and `/projects/{project_id}`: list or open current snapshots from the shared repository.
- `POST /api/project-library/push` and `/sync`: retry outgoing commits or pull remote history using the configured upstream.

The frontend runs at `http://127.0.0.1:3000` and calls the API directly. CORS accepts only the local `localhost` and `127.0.0.1` frontend origins because the service can perform explicit local Git operations. Revisit origin policy and API addressing before exposing the service through Tailscale or another host.

If the request or response schema changes, update the Pydantic models in `backend/main.py` and TypeScript types/call sites in `app/simulator.tsx` together.

## Project JSON format

The current saved format is version 7 and contains:

- `name`: the user-facing project name shown in the header and used for the downloaded JSON filename
- `projectId`: an optional stable ID used as the Git repository path; legacy files receive a new ID when opened
- `savedAt`: an optional ISO timestamp written by new saves and shown beside the project name
- `magnets`: array of magnet records
- `softBodies`: array of rectangular soft-magnetic bodies and resolved material snapshots
- `sensors`: array of independently configured probes
- `view`: field-plane choice, offset, the viewport's millimetre translation-snap increment, and its degree-based rotation-snap increment
- `motion`: shared frame count plus a target position and rotation keyed by permanent-magnet, soft-body, or sensor ID

The Save button always opens a naming dialog prefilled with the active project name. Disconnected saves download JSON; connected saves checkpoint the stable project path and receive the backend's authoritative timestamp. Opening a file or Git version restores its timestamp. New and unsaved projects, plus older files without `savedAt`, leave the header's saved-time area blank. New workspaces begin as `Untitled`; opening an older unnamed file derives a readable name from its filename. Each magnet stores `materialId`, `gradeId`, `remanenceBand`, `temperatureC`, and the calculated `remanence`. Each sensor stores its selected datasheet model and, where applicable, its device range option and `packageVariant`; TMAG5170 sensors may also store `hallRanges` as independent X/Y/Z full-scale values. DRV5055 records without package metadata deliberately resolve to DBZ SOT-23. Motion targets remain separate from each object's current transform so frame 1 and the configured final frame remain distinct. The importer intentionally accepts versions 1-6, including older single-`sensor` files and former generic Hall/TMR IDs; files without translation or rotation snapping receive the 0.5 mm and 5° defaults respectively. Older TMAG5170 files receive three copies of their former common `hallRange`. Older projects receive motion targets equal to their imported object transforms. It validates range and package values against the selected part and restores a model-appropriate default when an older setting is incompatible. Magnets without material metadata are imported as `custom`, preserving their exact old remanence instead of silently assigning a grade. Preserve these migrations when evolving the file format, or add an explicit migration function.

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
.\.venv\Scripts\python.exe -m unittest backend.test_main backend.test_project_library -v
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

For UI changes, verify adding, selecting, editing, and deleting both magnets and probes, and check the browser console for errors.

## Modeling boundaries

The current analytical model assumes permanent magnets in air with uniform magnetization and quasi-static motion. Grade selection and a reversible linear Br temperature correction can change the assigned rigid polarization, but the model does not calculate whether that polarization remains physically stable. It does not model:

- nearby steel, ferrites, or arbitrary permeability boundaries
- magnetic shielding
- material saturation or nonlinear B-H curves
- magnetic hysteresis in the magnetic circuit
- eddy currents and transient electromagnetic coupling
- magnet-to-magnet demagnetization or changed operating points
- sensor loading of the field

Use an FEM tool such as FEMM, COMSOL, or Ansys Maxwell when those effects matter. Do not imply that adding visual detail makes the analytical result equivalent to FEM.

## Known architecture constraints

- The authoritative backend is Python and cannot be deployed as-is in the Cloudflare Worker frontend. A hosted build needs a separately hosted Python API, a compatible service binding, or a different physics runtime.
- GitHub project history is also a local-service capability: a hosted frontend alone cannot access desktop Git, GitHub CLI credentials, or `%USERPROFILE%\.fluxlab`. A remotely hosted version needs a separately authenticated server-side repository service.
- `.openai/hosting.json`, `worker/`, `db/`, `drizzle/`, and `examples/d1/` largely come from the Sites starter. D1 and R2 are disabled, and no database is required by FluxLab today.
- The main interactive UI remains in a large `simulator.tsx`; benchmark records are already extracted to `reference-benchmarks.ts`. If the UI grows, prefer extracting physics API types, scene components, and project serialization into focused modules without changing behavior.
- The 3D scene uses metre-scale Three.js coordinates even though UI values are millimetres. The camera near plane must remain much smaller than the scene (`0.0001` currently); a larger default near plane clips the entire scene.
- Full field-line recomputation is debounced by 160 ms. Preserve responsive previews when adding expensive calculations.
- Performance baselines and the reproducible runner live in `performance/`. Preserve permanent-only values to 1e-12, soft-material values to 1e-10 relative tolerance, and exact cached line coordinates. Keep the material cache bounded by entries and solved cells.

## Agent change checklist

Before finishing a change:

1. Confirm working-tree scope with `git status --short` and preserve unrelated user edits.
2. Keep UI units and backend SI conversion consistent.
3. Update TypeScript and Pydantic schemas together.
4. Preserve version-1/single-sensor and version-2/3 project import compatibility.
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
