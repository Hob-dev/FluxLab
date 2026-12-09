"""Maxwell-stress quadrature on a cylinder enclosing a magnet, entirely in air.

Unlike differentiating a C0 finite-element potential twice, this reads only B.
The caller must establish that the closed surface crosses no magnetic material.
All lengths are metres, fields tesla, forces newtons and torques newton-metres.
"""
from dataclasses import dataclass
from numbers import Integral
from typing import Callable

import numpy as np
from numpy.polynomial.legendre import leggauss
from scipy.constants import mu_0


@dataclass(frozen=True)
class StressSurface:
    points: np.ndarray
    normals: np.ndarray
    area_weights: np.ndarray
    origin: np.ndarray


def cylinder_air_surface(diameter: float, length: float, center, rotation,
                         offset: float = 5e-5, angular: int = 64, order: int = 24) -> StressSurface:
    if not all(np.isfinite(v) and v > 0 for v in (diameter, length, offset)):
        raise ValueError("Cylinder and air-clearance dimensions must be positive finite SI lengths")
    if not isinstance(angular, Integral) or not isinstance(order, Integral) or not 16 <= angular <= 512 or not 4 <= order <= 128:
        raise ValueError("Bounded stress quadrature requires 16-512 angular and 4-128 Gauss nodes")
    r, half_length = diameter / 2 + offset, length / 2 + offset
    phi = np.arange(angular) * (2 * np.pi / angular)
    cosine, sine = np.cos(phi), np.sin(phi)
    nodes, weights = leggauss(order)
    z, wz = nodes * half_length, weights * half_length
    radius, wr = (nodes + 1) * r / 2, weights * r / 2
    side = np.array([[r * c, r * s, zz] for zz in z for c, s in zip(cosine, sine)])
    side_normals = np.tile(np.column_stack([cosine, sine, np.zeros(angular)]), (order, 1))
    side_weights = np.repeat(wz * r * 2 * np.pi / angular, angular)
    points, normals, areas = [side], [side_normals], [side_weights]
    for sign in (-1, 1):
        points.append(np.array([[rr * c, rr * s, sign * half_length] for rr in radius for c, s in zip(cosine, sine)]))
        normals.append(np.tile([0, 0, sign], (order * angular, 1)))
        areas.append(np.repeat(wr * radius * 2 * np.pi / angular, angular))
    matrix, origin = np.asarray(rotation, dtype=float), np.asarray(center, dtype=float)
    if matrix.shape != (3, 3) or origin.shape != (3,) or not np.isfinite(matrix).all() or not np.isfinite(origin).all():
        raise ValueError("Expected one 3-D rotation and one centre")
    if not np.allclose(matrix.T @ matrix, np.eye(3), atol=1e-12, rtol=0) or not np.isclose(np.linalg.det(matrix), 1, atol=1e-12, rtol=0):
        raise ValueError("Surface rotation must be a proper orthonormal rotation, not scale or reflection")
    return StressSurface(np.vstack(points) @ matrix.T + origin,
        np.vstack(normals) @ matrix.T, np.concatenate(areas), origin)


def cuboid_air_surface(dimensions, center, rotation, offset=5e-5, order=24):
    """Tensor-product Gauss rule on all six outward-oriented faces."""
    half = np.asarray(dimensions) / 2 + offset
    nodes, weights = leggauss(order)
    points, normals, areas = [], [], []
    for dim in range(3):
        a, b = (dim+1) % 3, (dim+2) % 3
        u, v = np.meshgrid(nodes*half[a], nodes*half[b], indexing="ij")
        for sign in (-1, 1):
            p = np.zeros((u.size, 3))
            p[:, dim], p[:, a], p[:, b] = sign*half[dim], u.ravel(), v.ravel()
            normal = np.zeros_like(p)
            normal[:, dim] = sign
            points.append(p)
            normals.append(normal)
            areas.append(np.outer(weights, weights).ravel()*half[a]*half[b])
    return StressSurface(np.vstack(points) @ rotation.T + center, np.vstack(normals) @ rotation.T,
                         np.concatenate(areas), np.asarray(center))


def stress_force(field: Callable[[np.ndarray], np.ndarray], surface: StressSurface,
                 subtract_field: Callable[[np.ndarray], np.ndarray] | None = None):
    def traction(values):
        B = np.asarray(values, dtype=float)
        if B.shape != surface.points.shape or not np.isfinite(B).all():
            raise ValueError("Field callback must return one finite tesla vector per surface point")
        return (B * np.einsum("ij,ij->i", B, surface.normals)[:, None]
            - .5 * np.einsum("ij,ij->i", B, B)[:, None] * surface.normals) / mu_0
    force_density = traction(field(surface.points))
    if subtract_field is not None:
        force_density -= traction(subtract_field(surface.points))
    dF = force_density * surface.area_weights[:, None]
    return dF.sum(axis=0), np.cross(surface.points - surface.origin, dF).sum(axis=0)
