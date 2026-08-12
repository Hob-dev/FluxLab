from unittest import TestCase

import numpy as np

from backend.field_line_cache import clear_field_line_cache
from backend import material_solver
from backend.main import (
    Magnet,
    Sensor,
    SimulationRequest,
    SimulationRequestContext,
    SoftMagneticBody,
    simulate,
)
from backend.material_solver import clear_material_cache, material_cache_stats
from backend.simulation_jobs import JobContext, SimulationJobRegistry


def permanent_magnet() -> Magnet:
    return Magnet(
        id="magnet",
        name="Magnet",
        shape="cuboid",
        position=[0, 0, 0],
        rotation=[0, 0, 0],
        dimensions=[3, 3, 2],
        remanence=1000,
    )


def soft_plate(**overrides) -> SoftMagneticBody:
    values = {
        "id": "plate",
        "name": "Plate",
        "position": [0, 0, 4],
        "rotation": [0, 0, 0],
        "dimensions": [8, 8, 1],
        "relativePermeability": 100,
        "materialId": "custom-linear",
        "saturationReferenceT": 1.5,
        "coercivityApm": 80,
        "referenceTemperatureC": 20,
    }
    values.update(overrides)
    return SoftMagneticBody(**values)


class SimulationPerformanceContractTests(TestCase):
    def setUp(self):
        clear_material_cache()
        clear_field_line_cache()

    def test_hidden_vector_plane_skips_payload_without_changing_sensor_field(self):
        common = {
            "magnets": [permanent_magnet()],
            "sensors": [Sensor(id="probe", name="Probe", position=[0, 0, 5], rotation=[0, 0, 0])],
            "field_lines": False,
        }
        visible = simulate(SimulationRequest(**common, vector_plane=True))
        hidden = simulate(SimulationRequest(**common, vector_plane=False))

        self.assertEqual(hidden["plane"], {"points": [], "vectors": [], "magnitudes": []})
        np.testing.assert_allclose(
            hidden["sensor_fields"]["probe"]["global"],
            visible["sensor_fields"]["probe"]["global"],
            rtol=1e-12,
            atol=1e-12,
        )

    def test_sensor_only_change_reuses_exact_field_lines(self):
        first = simulate(SimulationRequest(
            magnets=[permanent_magnet()],
            sensors=[Sensor(id="probe", name="Probe", position=[0, 0, 5], rotation=[0, 0, 0])],
            vector_plane=False,
            field_lines=True,
        ))
        second = simulate(SimulationRequest(
            magnets=[permanent_magnet()],
            sensors=[Sensor(id="probe", name="Probe", position=[1, 0, 5], rotation=[0, 0, 0])],
            vector_plane=False,
            field_lines=True,
        ))

        self.assertFalse(first["diagnostics"]["field_line_cache_hit"])
        self.assertTrue(second["diagnostics"]["field_line_cache_hit"])
        self.assertEqual(second["lines"], first["lines"])

    def test_material_cache_reattaches_ids_and_saturation_diagnostics(self):
        first = simulate(SimulationRequest(
            magnets=[permanent_magnet()],
            soft_bodies=[soft_plate()],
            vector_plane=False,
            field_lines=False,
        ))
        changed_metadata = simulate(SimulationRequest(
            magnets=[permanent_magnet()],
            soft_bodies=[soft_plate(id="renamed", name="Renamed", saturationReferenceT=0.001)],
            vector_plane=False,
            field_lines=False,
        ))

        self.assertFalse(first["material_solver"]["cache_hit"])
        self.assertTrue(changed_metadata["material_solver"]["cache_hit"])
        self.assertEqual(changed_metadata["soft_material_results"][0]["id"], "renamed")
        self.assertEqual(changed_metadata["soft_material_results"][0]["validity"], "outside_linear_model")

    def test_motion_material_solution_is_transient(self):
        result = simulate(SimulationRequest(
            magnets=[permanent_magnet()],
            soft_bodies=[soft_plate()],
            vector_plane=False,
            field_lines=False,
            request_context=SimulationRequestContext(
                client_id="test-client",
                sequence=1,
                purpose="motion",
                run_id="test-run",
            ),
        ))

        self.assertEqual(result["diagnostics"]["cache_policy"], "transient")
        self.assertEqual(material_cache_stats()["entries"], 0)

    def test_material_timing_shim_is_numerically_transparent(self):
        if not material_solver.TIMING_THREADS_BYPASSED:
            self.skipTest("The compatibility shim is intentionally limited to material-response 0.4.0")
        request = SimulationRequest(
            magnets=[permanent_magnet()],
            soft_bodies=[soft_plate()],
            sensors=[Sensor(id="probe", name="Probe", position=[0, 0, 6], rotation=[0, 0, 0])],
            resolution=7,
            field_lines=True,
        )

        try:
            material_solver.demag_module.timelog = material_solver.ORIGINAL_TIMELOG
            clear_material_cache()
            clear_field_line_cache()
            baseline = simulate(request)
        finally:
            material_solver.demag_module.timelog = material_solver._silent_timelog
        clear_material_cache()
        clear_field_line_cache()
        optimized = simulate(request)

        np.testing.assert_allclose(
            optimized["sensor_fields"]["probe"]["global"],
            baseline["sensor_fields"]["probe"]["global"],
            rtol=1e-10,
            atol=1e-12,
        )
        np.testing.assert_allclose(
            optimized["plane"]["vectors"],
            baseline["plane"]["vectors"],
            rtol=1e-10,
            atol=1e-12,
        )
        self.assertEqual(optimized["lines"], baseline["lines"])
        for field in ("mean_polarization_t", "peak_polarization_t"):
            self.assertAlmostEqual(
                optimized["soft_material_results"][0][field],
                baseline["soft_material_results"][0][field],
                delta=abs(baseline["soft_material_results"][0][field]) * 1e-10 + 1e-12,
            )


class SimulationJobRegistryTests(TestCase):
    def test_latest_live_sequence_wins_and_run_cancellation_is_explicit(self):
        registry = SimulationJobRegistry()
        old = JobContext(client_id="client", sequence=4, purpose="live", run_id="drag")
        new = JobContext(client_id="client", sequence=5, purpose="live", run_id="drag")

        registry.register(old)
        registry.register(new)

        self.assertTrue(registry.is_cancelled(old))
        self.assertFalse(registry.is_cancelled(new))
        registry.cancel("client", "drag")
        self.assertTrue(registry.is_cancelled(new))
