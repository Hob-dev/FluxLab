"""Unexecuted Warp 1.19 kernels for a conforming P1/P2 tetrahedral prototype.

Import only from the explicit offline runner. Never import into live FastAPI.
These are new FluxLab kernels, not NVIDIA's constant-permeability example.
"""
import warp as wp

MU0 = wp.constant(wp.float64(1.2566370614359173e-6))
wp.set_module_options({"enable_backward": False, "fast_math": False})


@wp.func
def material_response(h: wp.vec3d, knots: wp.array(dtype=wp.float64), polarization: wp.array(dtype=wp.float64)):
    length = wp.length(h)
    low = int(0)
    high = knots.shape[0] - 1
    while high - low > 1:
        middle = (low + high) // 2
        if knots[middle] <= length:
            low = middle
        else:
            high = middle
    slope = (polarization[high] - polarization[low]) / (knots[high] - knots[low])
    secant = slope
    direction = wp.vec3d(wp.float64(0.0))
    if length > wp.float64(0.0):
        magnitude = polarization[low] + slope * (length - knots[low])
        secant = magnitude / length
        direction = h / length
    differential = secant * wp.identity(n=3, dtype=wp.float64) + (slope - secant) * wp.outer(direction, direction)
    return secant * h, differential


@wp.kernel
def fixed_sphere_sources(
    points: wp.array(dtype=wp.vec3d), centers: wp.array(dtype=wp.vec3d), radii: wp.array(dtype=wp.float64),
    polarization: wp.array(dtype=wp.vec3d), uniform: wp.vec3d, output: wp.array(dtype=wp.vec3d),
):
    i = wp.tid()
    h = uniform
    for m in range(centers.shape[0]):
        delta = points[i] - centers[m]
        distance = wp.length(delta)
        if distance <= radii[m]:
            h -= polarization[m] / (wp.float64(3.0) * MU0)
        else:
            n = delta / distance
            ratio = radii[m] / distance
            h += ratio * ratio * ratio / (wp.float64(3.0) * MU0) * (wp.float64(3.0) * n * wp.dot(n, polarization[m]) - polarization[m])
    output[i] = h


@wp.kernel
def evaluate_cells(
    cells: wp.array2d(dtype=int), gradients: wp.array3d(dtype=wp.vec3d), volumes: wp.array2d(dtype=wp.float64),
    steel: wp.array(dtype=int), source_h: wp.array2d(dtype=wp.vec3d), fixed_j: wp.array(dtype=wp.vec3d), potential: wp.array(dtype=wp.float64),
    knots: wp.array(dtype=wp.float64), table_j: wp.array(dtype=wp.float64),
    h_out: wp.array2d(dtype=wp.vec3d), j_out: wp.array2d(dtype=wp.vec3d), tensor: wp.array2d(dtype=wp.mat33d),
    residual: wp.array(dtype=wp.float64), diagonal: wp.array(dtype=wp.float64), invalid: wp.array(dtype=int),
):
    e, q = wp.tid()
    gradient = wp.vec3d(wp.float64(0.0))
    for a in range(cells.shape[1]):
        gradient += potential[cells[e, a]] * gradients[e, q, a]
    h = source_h[e, q] - gradient
    j = wp.vec3d(wp.float64(0.0))
    differential = wp.mat33d(wp.float64(0.0))
    length = wp.length(h)
    if not wp.isfinite(length):
        wp.atomic_max(invalid, 0, 1)
    elif steel[e] != 0:
        if length > knots[knots.shape[0] - 1]:
            # Placeholder is discarded by the caller; never accept this trial.
            wp.atomic_max(invalid, 0, 1)
        else:
            j, differential = material_response(h, knots, table_j)
    h_out[e, q] = h
    j_out[e, q] = j
    tensor[e, q] = wp.identity(n=3, dtype=wp.float64) + differential / MU0
    for a in range(cells.shape[1]):
        node = cells[e, a]
        g = gradients[e, q, a]
        wp.atomic_add(residual, node, volumes[e, q] * wp.dot(g, gradient - (j + fixed_j[e]) / MU0))
        wp.atomic_add(diagonal, node, volumes[e, q] * wp.dot(g, tensor[e, q] * g))


@wp.kernel
def finish_residual(boundary: wp.array(dtype=int), residual: wp.array(dtype=wp.float64), diagonal: wp.array(dtype=wp.float64)):
    i = wp.tid()
    if boundary[i] != 0:
        residual[i] = wp.float64(0.0)
        diagonal[i] = wp.float64(1.0)
    else:
        diagonal[i] = wp.float64(1.0) / diagonal[i]


@wp.kernel
def jacobian_cells(
    cells: wp.array2d(dtype=int), gradients: wp.array3d(dtype=wp.vec3d), volumes: wp.array2d(dtype=wp.float64),
    tensor: wp.array2d(dtype=wp.mat33d), boundary: wp.array(dtype=int),
    x: wp.array(dtype=wp.float64), result: wp.array(dtype=wp.float64),
):
    e, q = wp.tid()
    gradient = wp.vec3d(wp.float64(0.0))
    for a in range(cells.shape[1]):
        node = cells[e, a]
        if boundary[node] == 0:
            gradient += x[node] * gradients[e, q, a]
    flux = tensor[e, q] * gradient
    for a in range(cells.shape[1]):
        node = cells[e, a]
        if boundary[node] == 0:
            wp.atomic_add(result, node, volumes[e, q] * wp.dot(gradients[e, q, a], flux))


@wp.kernel
def combine_matvec(
    boundary: wp.array(dtype=int), x: wp.array(dtype=wp.float64), y: wp.array(dtype=wp.float64),
    cell_result: wp.array(dtype=wp.float64), alpha: wp.float64, beta: wp.float64, z: wp.array(dtype=wp.float64),
):
    i = wp.tid()
    value = cell_result[i]
    if boundary[i] != 0:
        value = x[i]
    z[i] = alpha * value + beta * y[i]


@wp.kernel
def scaled_add(a: wp.array(dtype=wp.float64), b: wp.array(dtype=wp.float64), scale: wp.float64, out: wp.array(dtype=wp.float64)):
    i = wp.tid()
    out[i] = a[i] + scale * b[i]


@wp.kernel
def stress_traction(
    fields: wp.array(dtype=wp.vec3d), baseline: wp.array(dtype=wp.vec3d), normals: wp.array(dtype=wp.vec3d),
    weights: wp.array(dtype=wp.float64), positions: wp.array(dtype=wp.vec3d), origin: wp.vec3d,
    force: wp.array(dtype=wp.vec3d), torque: wp.array(dtype=wp.vec3d),
):
    # The caller must prove this is a CLOSED AIR surface, not a steel face.
    i = wp.tid()
    b, b0, n = fields[i], baseline[i], normals[i]
    traction = (b * wp.dot(b, n) - wp.float64(.5) * wp.dot(b, b) * n)
    traction -= b0 * wp.dot(b0, n) - wp.float64(.5) * wp.dot(b0, b0) * n
    df = weights[i] / MU0 * traction
    wp.atomic_add(force, 0, df)
    wp.atomic_add(torque, 0, wp.cross(positions[i] - origin, df))
