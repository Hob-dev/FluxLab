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

    def test_multi_site_sensor_samples_each_die_and_returns_package_average(self):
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
                Sensor(
                    id="dual-die",
                    name="dual-die",
                    position=[0, 0, 4],
                    rotation=[0, 0, 0],
                    sensing_offsets=[[-0.5, 0, 0], [0.5, 0, 0]],
                )
            ],
            field_lines=False,
        )

        field = simulate(request)["sensor_fields"]["dual-die"]

        self.assertEqual(len(field["channel_fields"]), 2)
        np.testing.assert_allclose(field["channel_fields"][0]["sample_position"], [-0.5, 0, 4])
        np.testing.assert_allclose(field["channel_fields"][1]["sample_position"], [0.5, 0, 4])
        np.testing.assert_allclose(field["sample_position"], [0, 0, 4])
        np.testing.assert_allclose(
            field["global"],
            np.mean([channel["global"] for channel in field["channel_fields"]], axis=0),
        )

    def test_ti_tmag5253_slide_by_reference_is_close_to_published_peak_field(self):
        sensor = Sensor(
            id="tmag5253",
            name="TI TMAG5253 BA3 reference sensor",
            position=[0, 0, 0],
            rotation=[0, 0, 0],
            sensing_offset=[0, 0, 0.07],
        )

        peak_fields = []
        for x in (-3.1, 3.1):
            magnet = Magnet(
                id="magnet",
                name="TI 5 mm N52 slide magnet",
                shape="cuboid",
                position=[x, 0, 5.7],
                rotation=[0, 90, 0],
                dimensions=[5, 5, 5],
                remanence=1441.3,
                materialId="ndfeb-sintered",
                gradeId="N52",
                remanenceBand="average",
                temperatureC=25,
            )
            request = SimulationRequest(magnets=[magnet], sensors=[sensor], field_lines=False)
            peak_fields.append(simulate(request)["sensor_fields"]["tmag5253"]["local"][2])

        np.testing.assert_allclose(peak_fields, [-66.197, 66.197], atol=0.05)
        self.assertTrue(all(abs(abs(field) - 80) / 80 < 0.2 for field in peak_fields))
