# FluxLab

FluxLab is a local, interactive magnetic-system simulator for permanent magnets, linear soft-magnetic plates, and Hall-effect/TMR sensor experiments. Magpylib computes permanent-magnet fields, `magpylib-material-response` solves induced plate magnetization, and the web interface provides the 3D scene, motion controls, field visualization, and datasheet-level sensor interpretation.

## Included in this version

- Multiple cylinder and cuboid permanent magnets
- Multiple movable rectangular soft-magnetic plates with position, rotation, dimensions, visibility, duplication, and deletion
- Sourced presets for CarTech Electrical Iron, Carpenter 430FR, Silicon Core Iron B-FM, Hiperco 50, HyMu 80, and TDK N87 ferrite, plus custom linear materials
- Preview/refined Method-of-Moments meshes, geometry/material solution caching, and per-plate saturation-validity diagnostics
- Live position, rotation, geometry, and polarity controls
- Manufacturer grade selection for sintered NdFeB, SmCo, bonded NdFeB, AlNiCo, ceramic, and rubber/flexible magnets
- Low/average/high grade remanence plus reversible temperature correction from a 20 °C baseline
- Direct move and rotate handles in the XYZ scene with a configurable millimetre movement increment
- Viewport Start/End pose switching for editing every magnet, soft plate, and sensor endpoint in place
- Precomputed magnet, soft-plate, and sensor motion runs with independent end transforms, shared frame count, progress/cancellation, refinement, pause/resume/replay, and manual scrubbing
- Combined permanent-plus-induced 3D field lines and XY/XZ/YZ vector planes
- Multiple independently movable and rotatable sensor probes with the same snapped viewport gizmos and local X/Y/Z readouts
- TI TMAG5170 A1 signed 12-bit Hall model with independently selectable X/Y/Z ±25/±50/±100 mT ranges
- TI TMAG5253 BA low-power Z-axis linear Hall model with four ratiometric range options
- TI TMAG5231 A1C low-power SOT-23 omnipolar Hall switch with stateful hysteresis
- TI TMAG5133 D5D and TMAG5134 B5D in-plane X-axis Hall switches with independent +Bx/−Bx outputs and stateful hysteresis
- TI DRV5055 A3 SOT-23 Z-axis linear Hall model with selectable sensitivity/range and 3.3 V or 5 V ratiometric supply
- MDT TMR2584S Z-axis differential TMR bridge with separate ±20 mT linear, ±30 mT saturation, and ±400 mT absolute-maximum regions
- Allegro CT130 wide-range Z-axis differential TMR bridge with a ±150 mT operating range and WLFOP active-area depth
- TDK TAD2141-BIDB 12-bit TMR angle model with normal, extended, and invalid field regions
- TDK TAS8240-BAAA redundant analog TMR angle model with two physical sensing sites and four bridge outputs
- Datasheet package envelopes, pin/pad spans, local axes, and single- or multi-site sensing-center sampling
- Live digital Hall, analog Hall, Hall-switch hysteresis, linear TMR bridge, and TMR sine/cosine diagnostic graphs
- A four-case reference benchmark library with curve-read, geometry-only, and fitted comparisons
- CSV fixture-measurement import with replicate statistics and simulated-versus-measured comparisons
- Named version 7 project JSON save/open, active project names in the header, and migration from versions 1-6

## Start the simulator

Open PowerShell in this folder and run:

```powershell
.\start-simulator.ps1
```

Then open `http://localhost:3000`. The script starts both the Magpylib physics service and the web interface.

## Real-world reference benchmarks

Use the **Reference benchmarks** dropdown in the left sidebar to replace the scene with one of four reproducible TI cases:

- **TMAG5253 slide-by — Curve:** N52 5 x 5 x 5 mm magnet, 20 mm travel, 3.0 mm package air gap, and no fitted distance. TI Figure 9-6 visually peaks near 72 mT while Table 9-2 lists +/-80 mT as the design maximum; FluxLab predicts 66.197 mT magnitude, about 8.1% below the plotted peak. TI's plotted Bz sign is opposite FluxLab's local +Z convention, so the card compares magnitude.
- **TMAG5253 head-on — Curve:** N45 5 x 5 x 5 mm magnet moving from a 10 mm to 5 mm surface gap. TI Figure 9-9 visually reads about 13, 24, and 56 mT at 10, 7.5, and 5 mm; FluxLab predicts 13.182, 25.367, and 57.950 mT, differences of about 1.4%, 5.7%, and 3.5%. Table 9-3 separately says 80 mT to 13 mT, which conflicts with its own plotted 5 mm point and is not silently substituted for the curve.
- **TMAG5170 quad encoder — Geometry:** four 3D Hall sensors on 25 mm centers above a 25 mm x 3 mm N45 disc, with a 15.2 mm Hall-center air gap and 100 mm travel. The benchmark now applies TI's independent +/-25 mT X and +/-50 mT Z ranges. TI Figure 4-6 is plot-only; FluxLab's ideal aligned Z peak is 34.846 mT versus roughly 29 mT measured, and its endpoint X magnitude is 16.658 mT versus roughly 14 mT measured. These approximate 19–20% differences are trend checks, not table-grade accuracy claims.
- **DRV5055 slide-by — Fitted:** 15 x 5 x 5 mm NdFeB magnet, 12 mm travel, and a published +/-75 mT maximum. Because TI omits magnet grade and air gap, FluxLab assumes average N35 and fits the gap; this is a reproduction case, not an independent validation.

Each case has live sweep controls, published-versus-simulated metrics where numeric targets exist, an assumption note, and a direct link to the source. When the first benchmark is loaded, FluxLab keeps an in-memory snapshot of the current workspace. **Remove benchmark and restore workspace** returns the magnets, soft bodies, sensors, selection, visualization settings, viewport controls, and motion configuration that existed before benchmark testing; switching between benchmark cases does not overwrite that snapshot. Importable copies live in `examples/`.

## Soft magnetic plates

Use **Add soft plate** to place a gray cuboid in the scene. Its inspector separates sourced manufacturer presets from custom linear materials and exposes the plate dimensions and both current and motion-end transforms. The viewport's **Motion pose** switch shows the complete Start or End arrangement, and viewport gizmo edits are written to the active endpoint. FluxLab meshes all visible plates and solves their mutual induced magnetization in the field of every visible permanent magnet. Moving a sensor or changing a visualization reuses the solved material state; changing magnetic geometry, material, motion targets, or quality invalidates it.

Interactive solves target about 96 cells with a 128-cell cap. **Refine current frame** and **Refine all frames** target about 384 cells with a 512-cell cap. Each plate reports mean and peak induced polarization, cell count, and percentage of its saturation reference. Results are marked `near_limit` at 75% and `outside_linear_model` at 100%; values are never clamped to imitate saturation.

The feature is mathematically verified against the dependency's bundled ANSYS reference case. Physical status remains **bench validation pending** until fixture measurements are imported and pass. Download the CSV template from the validation panel or use `examples/soft-material-bench-template.csv`; the repeatable fixture and acceptance protocol are documented in `docs/soft-magnetic-validation.md`.

Material values and limitations are stored with each catalog entry. Launch sources are the [Carpenter soft-magnetic/ferritic comparison](https://www.carpentertechnology.com/blog/ferritic-stainless-steels-for-electromechanical-devices), [Hiperco 50 product data](https://www.carpentertechnology.com/alloy-finder/Hiperco-50), [HyMu 80 annealing guidance](https://www.carpentertechnology.com/blog/controlling-annealing-and-magnetic-treatment-parameters), and [TDK N87 material data](https://www.tdk-electronics.tdk.com/download/528882/3226013b0ed82a6a2af3666f537cbf83/pdf-n87.pdf). The backend pins [`magpylib-material-response==0.4.0`](https://github.com/magpylib/magpylib-material-response); `start-simulator.ps1` synchronizes the Python environment before launch.

## Model boundary

Permanent magnets use uniform fixed polarization in a quasi-static model. Material grade and temperature set that polarization through datasheet remanence and its reversible temperature coefficient. Soft plates use static, isotropic, linear susceptibility and interacting cuboid cells. The model reports proximity to a catalog saturation reference, but does not clamp magnetization or solve a nonlinear B-H curve. It excludes hysteresis, soft-material remanence, eddy currents and frequency-dependent loss, force/torque, heating, structural contact, load-line demagnetization, and magnetic aging. Configurations outside the linear-valid range require a nonlinear FEM solver.

The Hall and TMR outputs are deterministic system-level transfer models based on the manufacturers' published behavior. Datasheet accuracy, offset, noise, temperature drift, and timing limits are reported where applicable but are not injected as random error. They are not semiconductor or tunnel-junction device simulations.

## Main files

- `app/motion-simulation.ts` — scene-object transform capture and frame interpolation
- `app/project-file.ts` — named version-7 project serialization, migration, and safe download filenames
- `app/simulator.tsx` — interactive application, 3D scene, and sensor output panels
- `app/soft-magnetic-materials.ts` — soft-body types, catalog adapter, custom materials, and project migration
- `app/bench-validation.ts` — fixture CSV parsing, replicate statistics, and acceptance calculations
- `app/reference-benchmarks.ts` — benchmark catalog, scene geometry, sweep points, and provenance labels
- `app/magnet-materials.ts` — manufacturer grade catalog and temperature/remanence calculations
- `app/sensor-models.ts` — datasheet provenance, package geometry, and transfer calculations
- `backend/main.py` — Magpylib API, vector sampling, and field-line tracing
- `backend/material_solver.py` — soft-body meshing, Method-of-Moments solve, caching, and validity diagnostics
- `backend/material_validation.py` — reproducible ANSYS reference/convergence comparison
- `backend/requirements.txt` — Python dependencies
- `data/soft-magnetic-materials.json` — shared sourced soft-material catalog
- `docs/soft-magnetic-validation.md` — physical fixture and CSV validation protocol
- `start-simulator.ps1` — local launcher
