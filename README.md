# FluxLab

FluxLab is a local, interactive multi-magnet simulator for Hall-effect and TMR sensor experiments. Magpylib computes the magnetic field; the web interface provides the 3D scene, live controls, field visualization, and datasheet-level sensor interpretation.

## Included in this version

- Multiple cylinder and cuboid permanent magnets
- Live position, rotation, geometry, and polarity controls
- Manufacturer grade selection for sintered NdFeB, SmCo, bonded NdFeB, AlNiCo, ceramic, and rubber/flexible magnets
- Low/average/high grade remanence plus reversible temperature correction from a 20 °C baseline
- Direct move and rotate handles in the XYZ scene
- Multi-magnet motion runs with per-magnet end position/rotation, a shared frame count, pause/resume/replay, and manual frame stepping
- Combined 3D field lines and XY/XZ/YZ vector planes
- Multiple independently movable and rotatable sensor probes with local X/Y/Z readouts
- TI TMAG5170 A1 signed 12-bit Hall model with selectable ±25/±50/±100 mT range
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
- A four-case reference benchmark library with direct, geometry-only, and fitted comparisons
- Save and open FluxLab project JSON files

## Start the simulator

Open PowerShell in this folder and run:

```powershell
.\start-simulator.ps1
```

Then open `http://localhost:3000`. The script starts both the Magpylib physics service and the web interface.

## Real-world reference benchmarks

Use the **Reference benchmarks** dropdown in the left sidebar to replace the scene with one of four reproducible TI cases:

- **TMAG5253 slide-by — Direct:** N52 5 x 5 x 5 mm magnet, 20 mm travel, 3.0 mm package air gap, and a published +/-80 mT peak. With no gap fitting, FluxLab predicts +/-66.2 mT.
- **TMAG5253 head-on — Direct:** N45 5 x 5 x 5 mm magnet moving from a 10 mm to 5 mm surface gap, with published endpoint fields of 13 mT and 80 mT. FluxLab predicts 13.18 mT and 57.95 mT.
- **TMAG5170 quad encoder — Geometry:** four 3D Hall sensors on 25 mm centers above a 25 mm x 3 mm N45 disc, with a 15.2 mm Hall-center air gap and 100 mm travel. TI publishes the measured fields as a plot rather than a numeric table, so FluxLab recreates the geometry and range envelope without claiming a numeric error.
- **DRV5055 slide-by — Fitted:** 15 x 5 x 5 mm NdFeB magnet, 12 mm travel, and a published +/-75 mT maximum. Because TI omits magnet grade and air gap, FluxLab assumes average N35 and fits the gap; this is a reproduction case, not an independent validation.

Each case has live sweep controls, published-versus-simulated metrics where numeric targets exist, an assumption note, and a direct link to the source. Importable copies live in `examples/`.

## Model boundary

The current solver models permanent magnets in air with uniform magnetization and quasi-static motion. Material grade and temperature set that fixed polarization through the datasheet remanence and reversible temperature coefficient. Published coercivity is displayed as a reference limit, but FluxLab does not calculate a load line, irreversible demagnetization, nearby steel, magnetic shielding, nonlinear permeability, saturation, hysteresis, eddy currents, or magnetic aging. Those cases require a finite-element/material solver.

The Hall and TMR outputs are deterministic system-level transfer models based on the manufacturers' published behavior. Datasheet accuracy, offset, noise, temperature drift, and timing limits are reported where applicable but are not injected as random error. They are not semiconductor or tunnel-junction device simulations.

## Main files

- `app/motion-simulation.ts` — multi-magnet transform capture, frame interpolation, and project-data normalization
- `app/simulator.tsx` — interactive application, 3D scene, and sensor output panels
- `app/reference-benchmarks.ts` — benchmark catalog, scene geometry, sweep points, and provenance labels
- `app/magnet-materials.ts` — manufacturer grade catalog and temperature/remanence calculations
- `app/sensor-models.ts` — datasheet provenance, package geometry, and transfer calculations
- `backend/main.py` — Magpylib API, vector sampling, and field-line tracing
- `backend/requirements.txt` — Python dependencies
- `start-simulator.ps1` — local launcher
