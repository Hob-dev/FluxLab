# FluxLab 2 magnetic sandbox delivery plan

FluxLab 2 will be a local desktop workbench where you can import an assembly, assign materials, attach parts, push or release them, and measure what happens. Static fields, freely falling magnets, constrained mechanisms, and several interacting assemblies will use the same world. A frame count, a lever, and even motion itself are all optional.

**Delivery commitment:** the capabilities below are release requirements, not descriptions of features that already exist. A capability stays open until its acceptance tests pass. A physically validated result applies to the tested material, geometry and operating range; it does not certify every object carrying the same material name.

## 1. Build the world and the live workbench

Start with a native Godot desktop application and a solver that can also run without a window. Use Godot/Jolt as the initial rigid-body implementation, subject to millimeter-scale contact tests. Keep FluxLab 1 usable as a reference; do not rewrite existing projects in place.

- Store exact geometry, stable part and instance IDs, material assignments, mass and inertia, starting poses and velocities, joints, attachments, loads and probes in an engine-independent project. Use SI units internally; display convenient units such as mm, mT and N·mm. The renderer and solvers must use the same resolved poses.
- Separate **visible**, **physically active**, and **fixed in place**. A hidden steel housing can affect the field; a fixed magnet can attract a free magnet. Assemblies group parts for editing, not for magnetic isolation.
- Ship **Run, Pause, Single step, Reset, Grab, and Release**. Grabbing prescribes a pose; applying a load leaves the resulting motion up to physics. Advance simulation time independently of display refresh. Show simulation time, wall time, and their ratio. In accurate mode, slow or pause physical time while awaiting a valid field solution; keep the controls responsive. Never advance under a force from an obsolete configuration.

**Gate:** move a probe around a stationary magnet without starting a dynamics run. Drop a free body under gravity and compare its position and velocity to free fall before impact. Then introduce a second, fixed magnet: the released magnet must translate and, in an off-axis fixture, rotate without an authored endpoint. Run the same saved experiment headlessly and at two viewport refresh rates; compare trajectories at equal simulated times. Test 2 mm bodies and a 0.1 mm clearance at successively smaller timesteps; do not enlarge a collider or close a physical gap to make the animation look right.

## 2. Import STEP and fix arbitrary bodies together

Import user-supplied STEP parts and whole assemblies through a CAD kernel. Preserve source units, exact solids, instance hierarchy, names and placements where supplied. Derive rendering and collision meshes separately. Identify flattened assemblies, invalid solids and unresolved references. Ask for missing magnetization, material or joint definitions rather than guessing from names.

**Fix together** takes two selected bodies in their current poses and locks their relative translation and rotation. No touching faces, coincident origins or snapping required. Treat them mechanically as a rigid assembly with combined mass and inertia, but keep their material regions, magnetic sources and sensor sites distinct. Transfer each force at its actual point of application and include its moment about the assembly. **Unfix** preserves pose and, during motion, each part's instantaneous rigid-body velocity. This is an ideal bond; it predicts neither adhesive stress nor failure.

**Gate:** import a multi-part Fusion fixture with a Ø2.2 mm pocket and a distinct Ø2.0 mm magnet. Glue the magnet into an ABS lever with a deliberate 0.1 mm gap. Confirm the gap, polarity and dimensions survive rotation, Save/Open and detachment. Run that same magnet loose, glued to a free carrier, and glued to a hinged carrier. Verify the off-center magnetic load moves or turns the carrier as predicted. Reject conflicting constraints with a useful explanation.

## 3. Apply forces where the user chooses

Provide two load tools. **Point force:** select a body, click anywhere on its surface or enter an exact body-local point, and set a signed vector or magnitude and direction in newtons. **Face or patch pressure:** select a whole face or mark a bounded portion, enter pressure in pascals, and display the selected area, resultant force and moment. Integrate over the actual selected area; on a curved surface, different surface normals need not yield parallel forces.

Keep the point or patch attached to the body as it moves. Let the user choose a **world-fixed** direction (push downward), a **body-fixed** direction, or **surface normal** for a pressure. Distinguish normal pressure from a directed distributed load. Draw the load and its line of action. Support push and pull, mouse-held application and release, persistent constant loads, and saved force or pressure profiles such as ramp–hold–release against simulation time.

**Gate:** a perpendicular 0.5 N push at 10 mm from a hinge gives 5 N·mm; at 2 mm it gives 1 N·mm; a force directed through the pivot gives zero hinge moment. A uniform 10 kPa pressure on a flat 50 mm² patch gives 0.5 N at its area centroid and the corresponding moment, independent of render tessellation. Rotate the body 90° and check direction modes; release a live load and verify it vanishes. Replay a saved ramp and reproduce its motion. With a lever initially held against its rest stop by magnetic preload, a weaker opposing moment must not drive it open; a sufficient moment may lift it off the stop.

## 4. Qualify magnetic materials on CPU and GPU

Start with an analytical CPU reference for supported permanent magnets; qualify a field solver for finite material bodies, including nonlinear steel and soft ferrite. Allow the same scene to contain magnets with specified grade and magnetization direction, sourced soft-material curves with condition and temperature, and structural materials such as ABS. Assign magnetic and mechanical properties independently. Return local fields, sensor outputs, net body force and torque, with the solver, material assumptions, and validity attached.

The sandbox must run without a dedicated compute GPU. On supported hardware it must also perform **magnetic calculations on the GPU**, not only render the viewport. First port and benchmark batched permanent-magnet fields and loads. Then accelerate the measured bottleneck in the nonlinear solve and qualify a mixed magnet/steel case. The CPU may still handle meshing, orchestration or mechanics. Show the actual backend per stage; an unavailable GPU may fall back to CPU with notice, but CPU fallback does not pass the GPU release gate.

**Gates before claiming accuracy:**

- Freeze fixtures, absolute and relative error budgets, test hardware, and runtime targets *before* tuning. Use absolute tolerances near zero. Verify analytical controls, symmetry, action/reaction for isolated bodies, and force/torque under rotation and translation. Compare GPU and CPU fields, loads, and trajectories; record memory and end-to-end time, including transfers.
- For nonlinear steel and ferrite, refine mesh and timestep independently where relevant. Verify **the reported observable** (force, torque or probe field), cross-check representative loads against virtual work, and flag excursions beyond the supplied material curve. Attraction alone is insufficient evidence that torque is accurate.
- Compare qualified cases with fixtures: calibrated Hall probe for fields; force gauge at a measured point and direction for loads. Record specimen condition, gap, temperature, uncertainty and raw readings. Distinguish **preview**, **numerically verified**, and **bench validated**. If the material data, hardware or physical measurements are missing, keep the corresponding claim open. A copper-tube drop requiring eddy-current braking must be flagged as unsupported until a transient induction model passes its own tests.

## 5. Deliver assembly studies without sacrificing live interaction

Build instruments for field at a point, sensor voltage, force on a body, torque about a chosen axis, clearance, position and velocity. Record a live interaction or run a repeatable headless study from the same project. Save solver settings, loads, geometry/material revisions and completed samples. An interrupted study must resume without silently mixing revisions. Never reuse an isolated key's response curve for a changed multi-key pose unless the approximation has been qualified for that range.

**Release demonstration:** on a clean desktop installation, run the blank-workbench static and free-motion cases, then import a whole key cluster. Push an outer lever at two different locations, operate the center key according to its actual constraints, and press two keys at once. Compare all sensor channels, including unpressed neighbors. Instantiate a second cluster and verify interactions across the assembly boundary. Save, close, reopen, and repeat a load profile. Compare West against the eight-magnet reference as **one regression**, not as the definition of the product.

## Delivery order and release evidence

1. **CPU workbench:** headless world format, first three live interactions, scale and timestep checks.
2. **CAD and interaction:** STEP, material and joint assignment, fix/unfix, point forces, surface loads and recorded inputs.
3. **Magnetic qualification:** CPU reference fixtures, nonlinear materials, mesh convergence and physical fixtures. Establish an end-to-end baseline for GPU work.
4. **GPU and live performance:** qualify actual compute paths on named hardware. Report interactive input latency separately from simulated seconds per wall-clock second. Preserve a responsive, cancellable slow accurate mode.
5. **Desktop release:** clean-machine installer and solver self-test, mixed-assembly demonstration, project round-trip, saved-study replay and published pass/fail matrix. Record unsupported effects and unqualified material conditions alongside supported ones.

Milestones may ship as explicitly labeled previews. The release described here is complete only when the CPU, GPU, STEP, attachment, local-load, live-dynamics and material qualification gates all have reproducible evidence.
