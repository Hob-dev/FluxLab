"""Deterministic contact regressions; no Fusion installation/files required."""

import math
import unittest

import numpy as np

from build_fluxlab_project import rear_stop_contact, rear_stop_flush, rodrigues, hinge_frame_pose


def rear_faces(cardinal_angle=0, stop_x=12.1):
    lever = np.array([
        [10.4, -2.5, -6.1], [10.4, 2.5, -6.1],
        [10.4, 2.5, 9], [10.4, -2.5, 9],
    ], dtype=float)
    bottom_x = stop_x - 7 * math.tan(math.radians(12.5))
    housing = np.array([
        [bottom_x, -2.5, -7], [bottom_x, 2.5, -7],
        [stop_x, 2.5, 0], [stop_x, -2.5, 0],
    ], dtype=float)
    cardinal_rotation = rodrigues([0, 0, 1], cardinal_angle)
    lever = lever @ cardinal_rotation.T
    housing = housing @ cardinal_rotation.T
    pivot = cardinal_rotation @ np.array([9.5, 0, -6.1])
    axis = cardinal_rotation @ np.array([0, 1, 0])
    return (
        (lever, np.array([[0, 1, 2], [0, 2, 3]])),
        (housing, np.array([[0, 2, 1], [0, 3, 2]])),
        pivot.tolist(), axis.tolist(),
    )


class RearStopContactTests(unittest.TestCase):
    def test_parallel_faces_do_not_mean_contact(self):
        result = rear_stop_contact(*rear_faces())
        self.assertAlmostEqual(result["parallelAngleDeg"], 12.5, places=10)
        self.assertAlmostEqual(result["parallelClearanceMm"], .31808797348939777, places=10)
        self.assertAlmostEqual(result["angleDeg"], 15.284508470459505, places=10)
        self.assertLess(abs(result["endpointClearanceMm"]), 1e-12)
        np.testing.assert_allclose(result["contactPointMm"], [12.1, 0, 0], atol=1e-8)
        self.assertEqual(result["contactType"], "edge_to_face")

    def test_all_cardinal_hinges_reach_the_same_contact(self):
        for angle in [0, 90, 180, 270]:
            with self.subTest(cardinal_angle=angle):
                lever, housing, pivot, axis = rear_faces(angle)
                result = rear_stop_contact(lever, housing, pivot, axis)
                self.assertAlmostEqual(result["angleDeg"], 15.284508470459505, places=9)
                point = np.array(result["contactPointMm"])
                normal = rodrigues([0, 0, 1], angle) @ np.array([1, 0, 0])
                original_point = lever[0][0]
                for delta, expected_sign in [(-.01, 1), (.01, -1)]:
                    rotation = rodrigues(axis, result["angleDeg"] + delta)
                    rotated_point = np.array(pivot) + rotation @ (original_point - pivot)
                    gap = (point - rotated_point) @ (rotation @ normal)
                    self.assertGreater(gap * expected_sign, 0)

    def test_unreachable_stop_does_not_silently_choose_an_angle(self):
        with self.assertRaisesRegex(ValueError, "No rear-stop contact"):
            rear_stop_contact(*rear_faces(stop_x=30))

    def test_flush_seating_closes_every_rear_plane_point_in_all_directions(self):
        for cardinal in [0, 90, 180, 270]:
            with self.subTest(cardinal_angle=cardinal):
                lever, housing, pivot, axis = rear_faces(cardinal)
                result = rear_stop_flush(lever, housing, pivot, axis)
                self.assertAlmostEqual(result["angleDeg"], 12.5, places=9)
                self.assertAlmostEqual(result["seatingDistanceMm"], .31808797348939777, places=9)
                self.assertLess(result["maximumRearPlaneGapMm"], 1e-12)
                self.assertFalse(result["fixedHinge"])
                self.assertEqual(result["contactType"], "coplanar_face_to_face")
                rotation, translation = hinge_frame_pose(pivot, axis, result["angleDeg"], 0, result["seatingTranslationMm"])
                np.testing.assert_allclose(lever[0] @ rotation.T + translation, lever[0], atol=1e-12)
                rotation, translation = hinge_frame_pose(pivot, axis, result["angleDeg"], 1, result["seatingTranslationMm"])
                normal = rodrigues([0, 0, 1], cardinal) @ np.array([math.cos(math.radians(12.5)), 0, -math.sin(math.radians(12.5))])
                seated = lever[0] @ rotation.T + translation
                np.testing.assert_allclose((seated - housing[0][0]) @ normal, 0, atol=1e-9)

    def test_seating_is_a_continuous_rigid_second_phase(self):
        lever, housing, pivot, axis = rear_faces()
        result = rear_stop_flush(lever, housing, pivot, axis)
        previous = None
        for progress in np.linspace(0, 1, 201):
            rotation, translation = hinge_frame_pose(pivot, axis, result["angleDeg"], progress, result["seatingTranslationMm"])
            points = lever[0] @ rotation.T + translation
            self.assertAlmostEqual(np.linalg.norm(points[0] - points[2]), np.linalg.norm(lever[0][0] - lever[0][2]), places=10)
            if progress <= .8:
                np.testing.assert_allclose(np.array(pivot) @ rotation.T + translation, pivot, atol=1e-10)
            if previous is not None:
                self.assertLess(float(np.linalg.norm(points - previous, axis=1).max()), .04)
            previous = points


if __name__ == "__main__":
    unittest.main()
