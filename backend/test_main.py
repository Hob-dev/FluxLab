from unittest import TestCase

import numpy as np

from backend.main import Magnet, Sensor, SimulationRequest, simulate


class SensorSamplingTests(TestCase):
    def test_magnet_material_metadata_is_accepted_with_computed_remanence(self):
        magnet = Magnet(
            id="magnet",
            name="N35 magnet",
            shape="cylinder",
            position=[0, 0, 0],
            rotation=[0, 0, 0],
            dimensions=[5, 3],
            remanence=1195,
            materialId="ndfeb-sintered",
            gradeId="N35",
            remanenceBand="average",
            temperatureC=20,
        )

        self.assertEqual(magnet.materialId, "ndfeb-sintered")
        self.assertEqual(magnet.gradeId, "N35")
        self.assertEqual(magnet.remanence, 1195)

    def test_rotated_sensing_offset_changes_world_observer(self):
        request = SimulationRequest(
            magnets=[],
            sensors=[
                Sensor(
                    id="probe",
                    name="probe",
                    position=[1, 2, 3],
                    rotation=[0, 0, 90],
                    sensing_offset=[1, 0, 0],
                )
            ],
            field_lines=False,
        )

        result = simulate(request)

        np.testing.assert_allclose(result["sensor_fields"]["probe"]["sample_position"], [1, 3, 3], atol=1e-10)

    def test_offset_observer_changes_sampled_field(self):
        magnet = Magnet(
            id="magnet",
            name="magnet",
            shape="cuboid",
            position=[0, 0, 0],
            rotation=[0, 0, 0],
            dimensions=[3, 3, 2],
            remanence=1000,
        )
        request = SimulationRequest(
            magnets=[magnet],
            sensors=[
                Sensor(id="center", name="center", position=[0, 0, 4], rotation=[0, 0, 0]),
                Sensor(id="offset", name="offset", position=[0, 0, 4], rotation=[0, 0, 0], sensing_offset=[1, 0, 0]),
            ],
            field_lines=False,
        )

        fields = simulate(request)["sensor_fields"]

        self.assertFalse(np.allclose(fields["center"]["global"], fields["offset"]["global"]))
        np.testing.assert_allclose(fields["offset"]["sample_position"], [1, 0, 4])
