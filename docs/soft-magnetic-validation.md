# Soft Magnetic Material Validation

FluxLab v1 uses a linear susceptibility model. This protocol checks whether that approximation is useful for a specific plate, magnet, and air-gap range. It does not measure hysteresis, core loss, force, or a nonlinear B-H curve.

## Fixture

Use a rigid nonmagnetic fixture with:

- one characterized cuboid permanent magnet with known dimensions, grade/remanence, and magnetization direction;
- interchangeable flat material coupons with measured X/Y/Z dimensions and documented grade, condition, and heat treatment;
- PLA, acrylic, brass, or another nonmagnetic spacer stack with measured thickness;
- a calibrated three-axis gaussmeter or Hall probe whose active location is known;
- a caliper or micrometer, a temperature reading, and repeatable mechanical datums.

Keep ferromagnetic fasteners, tools, tables, and loudspeaker magnets away from the fixture. Record the complete fixture even when only one field axis is compared.

## Measurement procedure

1. Warm the probe according to its manufacturer instructions and zero it in the fixture without the test magnet.
2. Measure the permanent magnet and coupon dimensions. Record the magnetization direction and all center positions relative to the FluxLab XYZ origin.
3. Measure an air-only baseline before installing the coupon.
4. Install the coupon without changing the magnet or probe datum.
5. Record at least five measurements for every geometry. Remove and replace the coupon between replicates when mounting repeatability is part of the uncertainty.
6. Repeat at multiple magnet gaps and at least two coupon thicknesses where possible.
7. Record temperature and an uncertainty that includes probe accuracy, positioning repeatability, and dimensional tolerance.
8. Enter each replicate as one CSV row. Rows with the same `case_id` must describe the same geometry and measured axis.

The included `examples/soft-material-bench-template.csv` contains the required schema. Positions are millimetres, rotations are XYZ Euler degrees, field values are millitesla, and `axis` is `x`, `y`, or `z` in the rotated probe coordinate system.

## Acceptance

FluxLab groups replicates by `case_id`, rejects replicate rows whose fixture geometry differs, runs one refined solve for each case, and reports the measured mean, sample standard deviation, absolute error, percentage error, field-direction agreement, pass status, and a measured-versus-simulated plot. The CSV sensor position is the calibrated probe's active point; package-center offsets used by the interactive semiconductor models are intentionally disabled for fixture comparison.

A case passes when the absolute error is no larger than the greater of:

- 10% of the measured mean magnitude; or
- the stated measurement uncertainty.

Only cases whose plate remains below the linear-model saturation warning should be treated as quantitative validation. Correct direction and the ordering of results with gap and thickness are also required. Do not tune a sourced preset silently to force a pass; create a clearly named custom material with the fitted permeability, source, condition, and notes.

## Mathematical reference

Run:

```powershell
.\.venv\Scripts\python.exe -m backend.material_validation
```

This reproduces the `magpylib-material-response` soft-cuboid example at increasing mesh sizes and compares Bx/Bz against the package's bundled ANSYS dataset. The automated test requires the 64-target-element result to be within 2% relative RMS of ANSYS and requires refinement to improve on the coarse result.

The recorded August 1, 2026 reference run was:

| Target per body | Actual cells | Relative RMS error vs ANSYS | Maximum absolute error |
|---:|---:|---:|---:|
| 8 | 16 | 2.787% | 4.636 mT |
| 32 | 66 | 1.853% | 3.014 mT |
| 64 | 127 | 1.074% | 1.773 mT |
| 128 | 253 | 0.825% | 1.375 mT |

Additional automated limits compare FluxLab's refined mesh at five defined observation points against an independently assembled exact 8 x 8 x 4 (256-cell) mesh and require less than 2% vector error. A 20 x 20 x 10 mm, relative-permeability-1000 plate is also compared with the high-permeability infinite-half-space image solution; the total axial field must agree within 1%.

The application test suite separately checks permanent-only regression behavior, μr=1 behavior, cache reuse and invalidation, multiple interacting plates, mirrored-scene symmetry, transformed geometry, mesh caps, validation warnings, and preview-versus-refined convergence.
