# Local Fusion MCP CAD revision

These are guarded, Periphery-specific scripts for the user's local Fusion MCP at
`http://127.0.0.1:27182/mcp`. They are not a general CAD editor or part of the
FluxLab API. `client.py` initializes one streamable-HTTP MCP session, executes
one tool, records its result/script hash, detects nested tool errors, and closes
the session. It never retries a mutation automatically.

The 2026-11-19 prototype sequence was:

1. Inspect the active design, sketches, dimensions, native solids and feature health.
2. Export original F3D/STEP backups and import the archive into a separate unsaved
   document. Do not edit or cloud-save over the master.
3. Set Sketch25 `d290` to `fluxlabMagnetDiameter + fluxlabPocketDiametralClearance`:
   3.2 + 0.2 = 3.4 mm pockets. Bind the four magnet lengths to 1.5 mm.
4. Offset only the four derived magnet cylindrical faces inward by 0.1 mm,
   producing actual 3.2 mm magnets rather than clearance-sized proxies.
5. Verify pocket volume changes, unchanged centers, exact magnet volumes, unchanged
   housing/steel, body count, feature health and starting-pose interference.
6. Export separate prototype STEP/F3D plus per-body STL/JSON.
7. Use `../fusion-exporter/revise_periphery_project.py` to replace the eight revised
   lever/magnet surfaces in the preserved project, retaining all motion, materials
   and the unchanged steel mesh. The output is a separate gzip `.fluxlab` project.

The scripts deliberately refuse unexpected document/geometry state or an existing
export folder. A failure can occur after partial success: inspect the saved result
and current Fusion document before doing anything further. For example, the first
working-copy call created its backups/new document, then failed on a prohibited
root-component rename; that operation was not repeated.

Paths and parameter names are specific to this inspected design. Review them for
any future assembly. Never assume a body named Magnet is the physical magnet: the
original 2.2 mm bodies represented clearance for 2.0 mm magnets.

Validation helpers in `../fusion-exporter/`:

- `validate_periphery_prototype.py`: preserved materials/motion, unchanged steel,
  analytic-cylinder field comparison and all-frame rigid covariance.
- `validate_project_roundtrip.mjs`: the actual frontend gzip/project codec. JSON
  changes signed zero to zero; only this numerical identity is permitted in the
  strict round-trip comparison.
- `validate_step_export.py`: independent OpenCASCADE reimport of all ten STEP
  solids. It uses Fusion's published VeryHigh property accuracy (0.01%) rather
  than claiming exact mass properties for complex spline solids. The original
  arbitrary 0.001 mm³ absolute gate failed for Housing by 0.0856 mm³; the recorded
  difference is 0.00299%, within the source accuracy. Analytic magnet volumes keep
  a stricter 1e-10 relative gate; center error is below 0.001 mm.

The resulting 3.2 mm size is an unqualified prototype candidate, not a production
force recommendation. FL-CAD-FORCE-001 and nonlinear-saturation limitations remain.
Starting interference checks and prescribed seating do not certify structural
strength, fit, contact, a fixed hinge during seating, or real switch feel.
