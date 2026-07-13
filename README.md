# FluxLab

FluxLab is a local, interactive multi-magnet simulator for Hall-effect and TMR sensor experiments. Magpylib computes the magnetic field; the web interface provides the 3D scene, live controls, field visualization, and datasheet-level sensor interpretation.

## Included in this version

- Multiple cylinder and cuboid permanent magnets
- Live position, rotation, geometry, and polarity controls
- Manufacturer grade selection for sintered NdFeB, SmCo, bonded NdFeB, AlNiCo, ceramic, and rubber/flexible magnets
- Low/average/high grade remanence plus reversible temperature correction from a 20 °C baseline
- Direct move and rotate handles in the XYZ scene
- Combined 3D field lines and XY/XZ/YZ vector planes
- Multiple independently movable and rotatable sensor probes with local X/Y/Z readouts
- TI TMAG5170 A1 signed 12-bit Hall model with selectable ±25/±50/±100 mT range
- TI TMAG5253 BA low-power Z-axis linear Hall model with four ratiometric range options
- TI TMAG5231 A1C low-power SOT-23 omnipolar Hall switch with stateful hysteresis
- TI DRV5055 A3 SOT-23 Z-axis linear Hall model with selectable sensitivity/range
- TDK TAD2141-BIDB 12-bit TMR angle model with normal, extended, and invalid field regions
- TDK TAS8240-BAAA redundant analog TMR angle model with two physical sensing sites and four bridge outputs
- Datasheet package envelopes, pin/pad spans, local axes, and single- or multi-site sensing-center sampling
- Live digital Hall, analog Hall, Hall-switch hysteresis, and TMR sine/cosine diagnostic graphs
- A reusable TI TMAG5253 slide-by reference benchmark with a live published-versus-simulated comparison
- Save and open FluxLab project JSON files

## Start the simulator

Open PowerShell in this folder and run:

```powershell
.\start-simulator.ps1
```

Then open `http://localhost:3000`. The script starts both the Magpylib physics service and the web interface.

## Real-world reference benchmark

Select **Load TI TMAG5253 reference** under Scene objects to recreate the typical slide-by application from the [TI TMAG5253 datasheet](https://www.ti.com/lit/ds/symlink/tmag5253.pdf). TI specifies an N52 5 x 5 x 5 mm magnet, 20 mm of travel, a 3.0 mm gap from the package top to the magnet, a 0.13 mm Hall-element depth, a TMAG5253BA3 sensor at 3.3 V, and approximately ±80 mT peak field at 25 °C.

FluxLab uses those dimensions directly, with average catalog N52 remanence corrected to 25 °C; no distance is fitted to the result. The analytical model predicts a peak near x = ±3.1 mm of approximately ±66.2 mT, about 17% below TI's ±80 mT example, and predicts about 0.657 V / 2.643 V at those two peaks with a 1.650 V centered zero crossing. The -10, -3.1, 0, +3.1, and +10 mm buttons sample the published travel. The same project is available as `examples/ti-tmag5253-slide-by.json` for import or external inspection.

## Model boundary

The current solver models permanent magnets in air with uniform magnetization and quasi-static motion. Material grade and temperature set that fixed polarization through the datasheet remanence and reversible temperature coefficient. Published coercivity is displayed as a reference limit, but FluxLab does not calculate a load line, irreversible demagnetization, nearby steel, magnetic shielding, nonlinear permeability, saturation, hysteresis, eddy currents, or magnetic aging. Those cases require a finite-element/material solver.

The Hall and TMR outputs are deterministic system-level transfer models based on the manufacturers' published behavior. Datasheet accuracy, offset, noise, temperature drift, and timing limits are reported where applicable but are not injected as random error. They are not semiconductor or tunnel-junction device simulations.

## Main files

- `app/simulator.tsx` — interactive application, 3D scene, and sensor output panels
- `app/magnet-materials.ts` — manufacturer grade catalog and temperature/remanence calculations
- `app/sensor-models.ts` — datasheet provenance, package geometry, and transfer calculations
- `backend/main.py` — Magpylib API, vector sampling, and field-line tracing
- `backend/requirements.txt` — Python dependencies
- `start-simulator.ps1` — local launcher
