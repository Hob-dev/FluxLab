import unittest

import magpylib as magpy
import numpy as np
from scipy.spatial.transform import Rotation

from backend.force_stress import cylinder_air_surface, stress_force


class MaxwellStressTests(unittest.TestCase):
    def test_invalid_surface_parameters_are_rejected(self):
        for kwargs in ({"angular": 64.5}, {"order": 24.5}, {"offset": 0}, {"offset": float("nan")}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                cylinder_air_surface(.002, .0015, [0, 0, 0], np.eye(3), **kwargs)
        for matrix in (np.diag([2, 1, 1]), np.diag([-1, 1, 1]), np.full((3, 3), float("nan"))):
            with self.subTest(matrix=matrix), self.assertRaises(ValueError):
                cylinder_air_surface(.002, .0015, [0, 0, 0], matrix)

    def test_uniform_field_has_no_net_closed_surface_force_or_torque(self):
        surface = cylinder_air_surface(.002, .0015, [0, 0, 0], np.eye(3))
        F, T = stress_force(lambda pts: np.tile([.03, -.02, .01], (len(pts), 1)), surface)
        np.testing.assert_allclose(F, 0, atol=1e-14)
        np.testing.assert_allclose(T, 0, atol=1e-17)

    def test_magnet_pair_agrees_with_independent_volume_gradient_force(self):
        moving = magpy.magnet.Cylinder(dimension=(.002, .0015), polarization=(0, 0, 1.195), meshing=8000)
        fixed = magpy.magnet.Cylinder(dimension=(.002, .0015), polarization=(0, 0, 1.195), position=(0, 0, -.0016))
        expected, _ = magpy.getFT(fixed, moving, eps=2e-8)
        for clearance in [2.5e-5, 5e-5, 7.5e-5]:
            surface = cylinder_air_surface(.002, .0015, moving.position, moving.orientation.as_matrix(), clearance, angular=128, order=48)
            F, _ = stress_force(lambda pts: magpy.getB([fixed, moving], pts, sumup=True), surface,
                lambda pts: magpy.getB(moving, pts))
            np.testing.assert_allclose(F, expected, atol=np.linalg.norm(expected) * .002, rtol=0)

    def test_uniform_drive_torque_matches_moment_cross_field(self):
        moving = magpy.magnet.Cylinder(dimension=(.002, .0015), polarization=(0, 0, 1.195),
            position=[.003, -.004, .002], orientation=Rotation.from_euler("xyz", [17, -23, 41], degrees=True))
        B = np.array([.02, .01, 0])
        surface = cylinder_air_surface(.002, .0015, moving.position, moving.orientation.as_matrix(), offset=.0002, angular=128, order=48)
        F, T = stress_force(lambda pts: magpy.getB(moving, pts) + B, surface,
            lambda pts: magpy.getB(moving, pts))
        expected = np.cross(moving.orientation.apply(moving.polarization) * moving.volume / magpy.mu_0, B)
        np.testing.assert_allclose(F, 0, atol=1e-10)
        np.testing.assert_allclose(T, expected, atol=np.linalg.norm(expected) * 1e-5, rtol=0)
