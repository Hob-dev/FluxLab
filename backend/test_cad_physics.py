from __future__ import annotations

import asyncio
import json
import unittest

import numpy as np
import magpylib as magpy
from scipy.spatial.transform import Rotation

from backend.main import (
    CadMagneticBody,
    Magnet,
    Sensor,
    SimulationRequest,
    build_cad_permanent_sources,
    build_sources,
    field_line_seed_points,
    sample_field,
    simulate,
    app,
)
from backend.material_solver import clear_material_cache, _body_result, _cad_tetra_cells
from backend.field_line_cache import clear_field_line_cache


CUBE_VERTICES = [
    [-2.5, -2.0, -1.5],
    [2.5, -2.0, -1.5],
    [2.5, 2.0, -1.5],
    [-2.5, 2.0, -1.5],
    [-2.5, -2.0, 1.5],
    [2.5, -2.0, 1.5],
    [2.5, 2.0, 1.5],
    [-2.5, 2.0, 1.5],
]

CUBE_TRIANGLES = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6],
    [3, 0, 4], [3, 4, 7],
]

TETRA_VERTICES = [
    [-1.0, -1.0, -1.0],
    [1.0, -1.0, -1.0],
    [-1.0, 1.0, -1.0],
    [-1.0, -1.0, 1.0],
]


class CadPermanentMagnetTests(unittest.TestCase):
    def test_cad_line_seeds_follow_mesh_center_not_just_the_body_origin(self):
        body = CadMagneticBody(id="offset", sourceId="same", name="Offset CAD", role="permanent_magnet",
            position=[2, 3, 4], rotation=[0, 0, 90], boundsDimensions=[5, 4, 3],
            surfaceVertices=(np.array(CUBE_VERTICES) + [10, 0, 0]).tolist(), surfaceTriangles=CUBE_TRIANGLES,
            magnetizationDirection=[0, 0, 1])
        seeds = field_line_seed_points([], [body])
        np.testing.assert_allclose(seeds.mean(axis=0), [2, 13, 4 + 5 * .55], atol=1e-12)

    def test_imported_cuboid_surface_matches_native_cuboid_field(self):
        native = Magnet(
            id="native",
            name="native",
            shape="cuboid",
            position=[1, -2, 0.5],
            rotation=[10, 20, 30],
            dimensions=[5, 4, 3],
            remanence=1195,
        )
        cad = CadMagneticBody(
            id="cad",
            sourceId="fixture-cube",
            name="CAD cube",
            role="permanent_magnet",
            position=native.position,
            rotation=native.rotation,
            boundsDimensions=native.dimensions,
            surfaceVertices=CUBE_VERTICES,
            surfaceTriangles=CUBE_TRIANGLES,
            remanence=native.remanence,
            magnetizationDirection=[0, 0, 1],
        )
        points = np.asarray([[0, 0, 8], [3, -1, 6], [-4, 2, 5]], dtype=float)
        expected = sample_field(build_sources([native]), points)
        actual = sample_field(build_cad_permanent_sources([cad]), points)
        np.testing.assert_allclose(actual, expected, rtol=2e-11, atol=2e-11)


class CadSoftMaterialTests(unittest.TestCase):
    def setUp(self):
        clear_material_cache()
        clear_field_line_cache()

    def test_unequal_cells_use_volume_weighted_polarization_mean(self):
        cells = [
            magpy.magnet.Cuboid(dimension=(.001, .001, .001), polarization=(0, 0, 1)),
            magpy.magnet.Cuboid(dimension=(.002, .002, .002), polarization=(0, 0, 2)),
        ]
        result = _body_result({"id": "steel", "name": "Steel", "shape": "cad", "saturationReferenceT": 1.6}, cells, 2, None)
        self.assertAlmostEqual(result["mean_polarization_t"], 17 / 9, places=12)
        self.assertEqual(result["peak_polarization_t"], 2)
        self.assertEqual(result["validity"], "outside_linear_model")
        self.assertEqual(result["mean_polarization_basis"], "volume_weighted_magnitude")

    def test_cad_tetra_collocation_uses_volume_centroid_and_preserves_geometry_field(self):
        vertices = np.array([[0, 0, 0], [4, 0, 0], [0, 2, 0], [0, 0, 1]], dtype=float)
        rotation = Rotation.from_euler("xyz", [20, -10, 35], degrees=True)
        body = {"name": "Skew tetra", "position": [3, -2, 1], "rotation": [20, -10, 35],
            "physics_mesh": {"vertices": vertices.tolist(), "tetrahedra": [[0, 1, 2, 3]]}}
        cell, = _cad_tetra_cells(body)
        expected = rotation.apply(vertices.mean(axis=0) / 1000) + np.array(body["position"]) / 1000
        np.testing.assert_allclose(cell.barycenter, expected, rtol=0, atol=1e-14)
        cell.polarization = [.1, -.2, .3]
        surface = magpy.magnet.TriangularMesh(vertices=vertices / 1000,
            faces=[[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]],
            polarization=cell.polarization, position=np.array(body["position"]) / 1000, orientation=rotation)
        observers = np.array([[.01, .01, .01], [-.01, .004, .007]])
        np.testing.assert_allclose(cell.getB(observers), surface.getB(observers), atol=1e-12, rtol=1e-11)

    def _request(self, relative_permeability: float) -> SimulationRequest:
        return SimulationRequest(
            magnets=[Magnet(
                id="driver",
                name="driver",
                shape="cuboid",
                position=[0, 0, -4],
                rotation=[0, 0, 0],
                dimensions=[3, 3, 2],
                remanence=1000,
            )],
            cad_bodies=[CadMagneticBody(
                id="steel",
                sourceId="fixture-tetra",
                name="CAD steel tetrahedron",
                role="soft_magnetic",
                position=[0, 0, 0],
                rotation=[0, 0, 0],
                boundsDimensions=[2, 2, 2],
                physicsVertices=TETRA_VERTICES,
                tetrahedra=[[0, 1, 2, 3]],
                relativePermeability=relative_permeability,
                saturationReferenceT=2.0,
            )],
            sensors=[Sensor(id="probe", name="probe", position=[0, 0, 5], rotation=[0, 0, 0])],
            vector_plane=False,
            field_lines=False,
        )

    def test_mu_r_one_cad_body_adds_no_induced_field(self):
        baseline = simulate(SimulationRequest(
            magnets=self._request(1).magnets,
            sensors=self._request(1).sensors,
            vector_plane=False,
            field_lines=False,
        ))
        with_body = simulate(self._request(1))
        np.testing.assert_allclose(
            with_body["sensor_fields"]["probe"]["global"],
            baseline["sensor_fields"]["probe"]["global"],
            rtol=1e-12,
            atol=1e-12,
        )
        self.assertEqual(with_body["soft_material_results"][0]["mesh_kind"], "tetrahedral_cad")
        self.assertEqual(with_body["soft_material_results"][0]["peak_polarization_t"], 0)

    def test_cad_soft_material_changes_field_and_reports_validity(self):
        baseline = simulate(self._request(1))["sensor_fields"]["probe"]["global"]
        result = simulate(self._request(25))
        field = result["sensor_fields"]["probe"]["global"]
        self.assertFalse(np.allclose(field, baseline))
        self.assertEqual(result["soft_material_results"][0]["cell_count"], 1)
        self.assertEqual(result["soft_material_results"][0]["mesh_volume_check"], "unavailable")
        self.assertIn(result["soft_material_results"][0]["validity"], {"valid", "near_limit", "outside_linear_model"})
        self.assertEqual(result["material_solver"]["mode"], "linear_material_response")

    def test_complete_cad_soft_scene_is_rotation_and_translation_covariant(self):
        request = self._request(25)
        original = simulate(request)["sensor_fields"]["probe"]
        transformed = request.model_copy(deep=True)
        rotation = Rotation.from_euler("xyz", [28, -41, 73], degrees=True)
        shift = np.array([7, -3, 11])
        for obj in [*transformed.magnets, *transformed.cad_bodies, *transformed.sensors]:
            obj.position = (rotation.apply(obj.position) + shift).tolist()
            obj.rotation = (rotation * Rotation.from_euler("xyz", obj.rotation, degrees=True)).as_euler("xyz", degrees=True).tolist()
        result = simulate(transformed)["sensor_fields"]["probe"]
        np.testing.assert_allclose(result["global"], rotation.apply(original["global"]), rtol=1e-10, atol=1e-10)
        np.testing.assert_allclose(result["local"], original["local"], rtol=1e-10, atol=1e-10)

    def test_http_response_retains_cad_mesh_diagnostics_and_finite_fields(self):
        request = self._request(25)
        request.cad_bodies[0].cadVolumeMm3 = 4 / 3
        # Exercise the real HTTP/ASGI routing and JSON codecs without adding an
        # optional TestClient dependency to the desktop runtime requirements.
        messages = []
        async def receive():
            return {"type": "http.request", "body": request.model_dump_json().encode(), "more_body": False}
        async def send(message):
            messages.append(message)
        scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
            "path": "/api/simulate", "raw_path": b"/api/simulate", "query_string": b"", "root_path": "",
            "scheme": "http", "headers": [(b"content-type", b"application/json")],
            "client": ("127.0.0.1", 12345), "server": ("127.0.0.1", 8000)}
        asyncio.run(app(scope, receive, send))
        self.assertEqual(next(m["status"] for m in messages if m["type"] == "http.response.start"), 200)
        result = json.loads(b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body"))
        self.assertEqual(result["soft_material_results"][0]["mesh_volume_check"], "pass")
        self.assertEqual(result["soft_material_results"][0]["convergence_status"], "not_checked")
        self.assertTrue(np.isfinite(result["sensor_fields"]["probe"]["local"]).all())

    def test_changed_cad_permanent_geometry_invalidates_material_cache_with_same_source_id(self):
        first_request = self._request(25)
        first_request.magnets = []
        first_request.cad_bodies.append(CadMagneticBody(id="magnet", sourceId="fusion-body-7", name="Magnet",
            role="permanent_magnet", position=[0, 0, -4], rotation=[0, 0, 0], boundsDimensions=[5, 4, 3],
            surfaceVertices=CUBE_VERTICES, surfaceTriangles=CUBE_TRIANGLES, remanence=1195))
        first = simulate(first_request)
        changed = first_request.model_copy(deep=True)
        changed.cad_bodies[-1].surfaceVertices = (np.array(CUBE_VERTICES) * [1.4, 1.4, 1]).tolist()
        second = simulate(changed)
        self.assertFalse(first["material_solver"]["cache_hit"])
        self.assertFalse(second["material_solver"]["cache_hit"])
        clear_material_cache()
        cold = simulate(changed)
        np.testing.assert_allclose(second["sensor_fields"]["probe"]["global"], cold["sensor_fields"]["probe"]["global"], rtol=1e-12, atol=1e-12)

    def test_changed_cad_soft_mesh_invalidates_cache_even_with_identical_cell_count(self):
        request = self._request(25)
        first = simulate(request)
        changed = request.model_copy(deep=True)
        changed.cad_bodies[0].physicsVertices = (np.array(TETRA_VERTICES) * 1.25).tolist()
        second = simulate(changed)
        self.assertFalse(first["material_solver"]["cache_hit"])
        self.assertFalse(second["material_solver"]["cache_hit"])
        clear_material_cache()
        cold = simulate(changed)
        np.testing.assert_allclose(second["sensor_fields"]["probe"]["global"], cold["sensor_fields"]["probe"]["global"], rtol=1e-12, atol=1e-12)

    def test_mesh_volume_metadata_is_reported_and_recomputed_on_cache_hit(self):
        request = self._request(25)
        request.cad_bodies[0].cadVolumeMm3 = 2
        first = simulate(request)
        self.assertEqual(first["soft_material_results"][0]["mesh_volume_check"], "fail")
        self.assertTrue(any("physics-mesh volume" in warning for warning in first["material_solver"]["warnings"]))
        changed = request.model_copy(deep=True)
        changed.cad_bodies[0].cadVolumeMm3 = 4 / 3
        second = simulate(changed)
        self.assertTrue(second["material_solver"]["cache_hit"])
        self.assertEqual(second["soft_material_results"][0]["mesh_volume_check"], "pass")
        self.assertEqual(second["soft_material_results"][0]["convergence_status"], "not_checked")
        self.assertFalse(any("physics-mesh volume" in warning for warning in second["material_solver"]["warnings"]))
        np.testing.assert_array_equal(first["sensor_fields"]["probe"]["global"], second["sensor_fields"]["probe"]["global"])

    def test_cad_bounds_only_change_reuses_material_but_not_field_lines(self):
        request = self._request(25)
        request.magnets = []
        request.cad_bodies.append(CadMagneticBody(id="magnet", sourceId="fusion-body-7", name="Magnet",
            role="permanent_magnet", position=[0, 0, -4], rotation=[0, 0, 0], boundsDimensions=[5, 4, 3],
            surfaceVertices=CUBE_VERTICES, surfaceTriangles=CUBE_TRIANGLES, remanence=1195))
        request.field_lines = True
        first = simulate(request)
        changed = request.model_copy(deep=True)
        changed.cad_bodies[-1].boundsDimensions = [6, 4, 3]
        second = simulate(changed)
        self.assertTrue(second["material_solver"]["cache_hit"])
        self.assertFalse(second["diagnostics"]["field_line_cache_hit"])
        self.assertNotEqual(first["lines"], second["lines"])
        third = simulate(changed)
        self.assertTrue(third["diagnostics"]["field_line_cache_hit"])
        self.assertEqual(second["lines"], third["lines"])


if __name__ == "__main__":
    unittest.main()
