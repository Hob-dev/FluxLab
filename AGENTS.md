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
│   ├── sensor-models.ts       # Datasheet definitions and deterministic transfer functions
│   ├── sensor-models.test.ts  # Node tests for Hall/TMR calculations and range handling
│   ├── globals.css            # Complete FluxLab visual system and responsive layout
│   ├── page.tsx               # App route and page metadata
│   ├── layout.tsx             # Root document, fonts, and site metadata
│   └── chatgpt-auth.ts        # Unused Sites starter helper; not part of FluxLab runtime
├── backend/
│   ├── main.py                # FastAPI schema, Magpylib adapter, sampling, field-line tracing
│   ├── test_main.py           # Physics tests for rotated sensing-center observers
│   └── requirements.txt       # Pinned Python runtime dependencies
├── build/
│   └── sites-vite-plugin.ts   # Bundled Sites/Vite integration
├── worker/
│   └── index.ts               # Vinext/Cloudflare Worker entry point for the web frontend
├── db/                        # Empty optional Drizzle database scaffold
├── drizzle/                   # Empty migration metadata scaffold
├── examples/d1/               # Optional starter example; not used by FluxLab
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

All sensor sensing centers are sent in one request and evaluated as a batch. The frontend supplies the model's package-center-relative `sensing_offset`; the backend rotates that offset with the package, adds it to the package position, samples there, and then rotates the global field into the sensor's local coordinate frame. The API returns a dictionary keyed by sensor ID:

```json
{
  "sensor_fields": {
    "sensor-1": {
      "local": [0.0, 0.0, -90.8],
      "global": [0.0, 0.0, -90.8],
      "sample_position": [-0.27, -0.04, -3.77]
    }
  }
}
```

Sensors are observers and do not alter or consume the field. Adding probes therefore does not change the magnetic solution.

### Vector planes and field lines

`plane_points()` creates an XY, XZ, or YZ observer grid. The current frontend requests a 28 mm span with a 13-by-13 grid.

`trace_lines()` numerically follows the normalized combined field in both directions from seeds placed around visible magnets. These lines are visualization paths, not separate physical objects interacting with one another. Current performance limits are intentional:

- at most five magnets contribute field-line seeds
- at most 24 seed points
- 90 integration steps in each direction
- integration is vectorized across active paths

Changing these limits can make live editing noticeably slower. Measure response time before increasing them.

## Frontend state and sensor models

`app/simulator.tsx` contains the current product in one client component.

- `magnets` and `sensors` are independent arrays.
- Object IDs identify list items, selected objects, API results, and saved project records.
- Selecting a sensor changes the bottom readout to that sensor. If no sensor is selected, the first sensor is used. If none exist, the readout shows dashes.
- New probes are offset in Y so they do not initially overlap.
- Clicking a sensor package in 3D or its scene-list entry selects it.

`app/sensor-models.ts` contains the two currently qualified part models:

- TI TMAG5170 A1: three-axis Hall field model; selectable ±25/±50/±100 mT range; signed fast-mode 12-bit codes stored in the upper bits of a 16-bit two's-complement result; DGK VSSOP-8 body/lead envelope; and the datasheet Hall-center location.
- TDK TAD2141-BIDB: two-axis TMR angle model; 12-bit encoder result; ideal internal sine/cosine bridge diagnostics; 20–80 mT normal, 80–120 mT extended, and 200 mT absolute-maximum checks; and the TSSOP-16 package envelope.

The TDK datasheet does not specify die-center depth, so FluxLab documents and uses the package geometric center. The TDK operating-field table assumes zero vertical field; a nonzero Bz is reported as unqualified rather than assigned an invented tolerance. Datasheet error, noise, temperature, and timing values are not randomized into either output.

These are deterministic transfer-function models, not semiconductor, magnetic tunnel junction, amplifier-noise, or Monte Carlo simulations. When adding a real part:

1. use the manufacturer's current datasheet;
2. retain its source URL and operating range;
3. distinguish typical values from guaranteed limits;
4. state whether a value was specified, fitted, or assumed;
5. add range and saturation behavior rather than extrapolating indefinitely.

## API contract

The service runs at `http://127.0.0.1:8000`.

- `GET /api/health`: returns status, engine name, and Magpylib version.
- `POST /api/simulate`: accepts magnets, sensors, plane configuration, resolution, and a field-line flag.

The frontend runs at `http://127.0.0.1:3000` and calls the API directly. CORS is currently open because this is a local development application. Tighten it before exposing the service beyond localhost.

If the request or response schema changes, update the Pydantic models in `backend/main.py` and TypeScript types/call sites in `app/simulator.tsx` together.

## Project JSON format

The current saved format is version 3 and contains:

- `magnets`: array of magnet records
- `sensors`: array of independently configured probes
- `view`: field-plane choice and offset

Each sensor stores its selected datasheet model and the TMAG5170 range setting. The importer intentionally accepts the older single `sensor` format, version-2 arrays, and maps the former generic Hall/TMR IDs to the two qualified models. Preserve backward compatibility when evolving the file format, or add an explicit migration function.

## Running and validating

Recommended local start on Windows:

```powershell
.\start-simulator.ps1
```

This creates `.venv` on first run, installs Python requirements, starts Uvicorn on port 8000, and starts the web interface on port 3000.

Useful checks:

```powershell
npm run lint
npm run build
npm test
.\.venv\Scripts\python.exe -m unittest backend.test_main -v
Invoke-RestMethod http://127.0.0.1:8000/api/health
```

`npm test` runs the focused Node sensor-transfer tests and the production build. The Python command covers rotated sensing offsets and field changes at displaced observers. For physics changes, also verify at least:

- one magnet gives a finite field with the expected sign on its axis;
- two identical colocated sources give twice the field;
- rotating a sensor changes local components but not the global vector;
- multiple probes return separately keyed results;
- an empty magnet list returns zero vectors;
- an empty sensor list still permits plane and field-line calculation.

For UI changes, verify adding, selecting, editing, and deleting both magnets and probes, and check the browser console for errors.

## Modeling boundaries

The current analytical model assumes permanent magnets in air with rigid, uniform magnetization and quasi-static motion. It does not model:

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
- `.openai/hosting.json`, `worker/`, `db/`, `drizzle/`, and `examples/d1/` largely come from the Sites starter. D1 and R2 are disabled, and no database is required by FluxLab today.
- The whole interactive product is in one large `simulator.tsx`. If it grows, prefer extracting physics API types, scene components, project serialization, and sensor transfer models into focused modules without changing behavior.
- The 3D scene uses metre-scale Three.js coordinates even though UI values are millimetres. The camera near plane must remain much smaller than the scene (`0.0001` currently); a larger default near plane clips the entire scene.
- Full field-line recomputation is debounced by 160 ms. Preserve responsive previews when adding expensive calculations.

## Agent change checklist

Before finishing a change:

1. Confirm working-tree scope with `git status --short` and preserve unrelated user edits.
2. Keep UI units and backend SI conversion consistent.
3. Update TypeScript and Pydantic schemas together.
4. Preserve version-1/single-sensor project import compatibility.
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

Use concise, outcome-oriented commit subjects. Do not rewrite or squash existing history unless the user explicitly asks.
