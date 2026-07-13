# FluxLab

FluxLab is a local, interactive multi-magnet simulator for Hall-effect and TMR sensor experiments. Magpylib computes the magnetic field; the web interface provides the 3D scene, live controls, field visualization, and datasheet-level sensor interpretation.

## Included in this version

- Multiple cylinder and cuboid permanent magnets
- Live position, rotation, geometry, polarity, and remanence controls
- Direct move and rotate handles in the XYZ scene
- Combined 3D field lines and XY/XZ/YZ vector planes
- Multiple independently movable and rotatable sensor probes with local X/Y/Z readouts
- TI TMAG5170 A1 signed 12-bit Hall model with selectable ±25/±50/±100 mT range
- TDK TAD2141-BIDB 12-bit TMR angle model with normal, extended, and invalid field regions
- Datasheet package envelopes, pin spans, local axes, and physical sensing-center sampling
- Live Hall transfer and TMR sine/cosine diagnostic graphs
- Save and open FluxLab project JSON files

## Start the simulator

Open PowerShell in this folder and run:

```powershell
.\start-simulator.ps1
```

Then open `http://localhost:3000`. The script starts both the Magpylib physics service and the web interface.

## Model boundary

The current solver models permanent magnets in air with fixed magnetization and quasi-static motion. It does not model nearby steel, magnetic shielding, nonlinear permeability, saturation, hysteresis in the magnetic circuit, eddy currents, or magnet-to-magnet demagnetization. Those cases require a finite-element solver.

The Hall and TMR outputs are deterministic system-level transfer models based on the manufacturers' published behavior. Datasheet accuracy, offset, noise, temperature drift, and timing limits are reported where applicable but are not injected as random error. They are not semiconductor or tunnel-junction device simulations.

## Main files

- `app/simulator.tsx` — interactive application, 3D scene, and sensor output panels
- `app/sensor-models.ts` — datasheet provenance, package geometry, and transfer calculations
- `backend/main.py` — Magpylib API, vector sampling, and field-line tracing
- `backend/requirements.txt` — Python dependencies
- `start-simulator.ps1` — local launcher
