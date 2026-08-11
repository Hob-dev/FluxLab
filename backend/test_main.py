from unittest import TestCase

import numpy as np
from scipy.spatial.transform import Rotation

from pydantic import ValidationError

from backend.main import Magnet, Sensor, SimulationRequest, SoftMagneticBody, build_sources, field_line_seed_points, sample_field, simulate
from backend.material_solver import _allocate_cells, clear_material_cache


class FieldLineSeedTests(TestCase):
    def test_seed_budget_is_distributed_across_four_visible_magnets(self):
        magnets = [
            Magnet(
                id=f"magnet-{index}",
                name=f"magnet {index}",
                shape="cylinder",
                position=position,
                rotation=rotation,
                dimensions=[2, 1.5],
            )
            for index, (position, rotation) in enumerate(
                (
                    ([7.75, 0, 1], [0, 90, 0]),
                    ([-7.75, 0, 1], [0, -90, 0]),
                    ([0, -7.75, 1], [90, 0, 0]),
                    ([0, 7.75, 1], [-90, 0, 0]),
                ),
                start=1,
            )
        ]

        seeds = field_line_seed_points(magnets)

        self.assertEqual(seeds.shape, (24, 3))
        for index, magnet in enumerate(magnets):
            group = seeds[index * 6:(index + 1) * 6]
            rotation = Rotation.from_euler("xyz", magnet.rotation, degrees=True)
            expected_center = np.asarray(magnet.position) + rotation.apply([0, 0, magnet.dimensions[-1] * 0.6])
            np.testing.assert_allclose(np.mean(group, axis=0), expected_center, atol=1e-10)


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

    def test_ti_tmag5253_slide_by_reference_is_close_to_figure_9_6_peak(self):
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
        # Figure 9-6 visually peaks at about 72 mT. Table 9-2's +/-80 mT
        # value is the design maximum, not an exact sampled curve point.
        self.assertTrue(all(abs(abs(field) - 72) / 72 < 0.1 for field in peak_fields))

    def test_ti_tmag5253_head_on_reference_tracks_figure_9_9_curve(self):
        sensor = Sensor(
            id="tmag5253",
            name="TI TMAG5253 BA3 head-on sensor",
            position=[0, 0, 0],
            rotation=[0, 0, 0],
            sensing_offset=[0, 0, 0.07],
        )

        fields = []
        for magnet_center_z in (12.7, 10.2, 7.7):
            magnet = Magnet(
                id="magnet",
                name="TI 5 mm N45 head-on magnet",
                shape="cuboid",
                position=[0, 0, magnet_center_z],
                rotation=[0, 0, 0],
                dimensions=[5, 5, 5],
                remanence=1341.9,
                materialId="ndfeb-sintered",
                gradeId="N45",
                remanenceBand="average",
                temperatureC=25,
            )
            request = SimulationRequest(magnets=[magnet], sensors=[sensor], field_lines=False)
            fields.append(simulate(request)["sensor_fields"]["tmag5253"]["local"][2])

        np.testing.assert_allclose(fields, [13.182, 25.367, 57.950], atol=0.05)
        # Figure 9-9 visually reads about 13, 24, and 56 mT at the three
        # gaps. Table 9-3 says 80 to 13 mT, but its 5 mm number conflicts
        # with the application curve and is not treated as a plotted point.
        for field, curve_read in zip(fields, (13, 24, 56)):
            self.assertLess(abs(field - curve_read) / curve_read, 0.07)

    def test_ti_drv5055_fitted_reference_reproduces_published_maximum(self):
        sensor = Sensor(
            id="drv5055",
            name="TI DRV5055 A3 fitted sensor",
            position=[0, 0, 0],
            rotation=[0, 0, 0],
            sensing_offset=[0, 0, -0.09],
        )

        endpoint_fields = []
        for x in (-6, 6):
            magnet = Magnet(
                id="magnet",
                name="TI 15 mm fitted slide magnet",
                shape="cuboid",
                position=[x, 0, 5.176],
                rotation=[0, 90, 0],
                dimensions=[5, 5, 15],
                remanence=1187.83,
                materialId="ndfeb-sintered",
                gradeId="N35",
                remanenceBand="average",
                temperatureC=25,
            )
            request = SimulationRequest(magnets=[magnet], sensors=[sensor], field_lines=False)
            endpoint_fields.append(simulate(request)["sensor_fields"]["drv5055"]["local"][2])

        np.testing.assert_allclose(endpoint_fields, [-75.006, 75.006], atol=0.05)

    def test_ti_tmag5170_quad_reference_preserves_pitch_and_airgap(self):
        sensors = []
        for index, center_x in enumerate((-37.5, -12.5, 12.5, 37.5), start=1):
            sensors.append(Sensor(
                id=f"sensor-{index}",
                name=f"TI TMAG5170 sensor {index}",
                position=[center_x + 0.27, 0.04, 0],
                rotation=[0, 0, 0],
                sensing_offset=[-0.27, -0.04, 0.23],
            ))
        magnet = Magnet(
            id="magnet",
            name="TI N45-1350 encoder disc",
            shape="cylinder",
            position=[-37.5, 0, -16.47],
            rotation=[0, 0, 0],
            dimensions=[25, 3],
            remanence=1341.9,
            materialId="ndfeb-sintered",
            gradeId="N45",
            remanenceBand="average",
            temperatureC=25,
        )

        fields = simulate(SimulationRequest(magnets=[magnet], sensors=sensors, field_lines=False))["sensor_fields"]
        centers = np.asarray([fields[f"sensor-{index}"]["sample_position"] for index in range(1, 5)])

        np.testing.assert_allclose(np.diff(centers[:, 0]), [25, 25, 25], atol=1e-10)
        self.assertAlmostEqual(centers[0, 2] - (magnet.position[2] + 1.5), 15.2)
        self.assertAlmostEqual(fields["sensor-1"]["local"][2], 34.846, places=3)

        magnet.position[0] = -50
        endpoint_fields = simulate(SimulationRequest(
            magnets=[magnet], sensors=sensors, field_lines=False,
        ))["sensor_fields"]
        self.assertAlmostEqual(endpoint_fields["sensor-1"]["local"][0], 16.658, places=3)
        # TI Figure 4-6 is plot-only. Its observed peaks are approximately
        # 29 mT on Z and 14 mT magnitude on X; keep this as a loose trend
        # check rather than presenting curve readings as tabulated truth.
        self.assertLess(abs(fields["sensor-1"]["local"][2] - 29) / 29, 0.25)
        self.assertLess(abs(abs(endpoint_fields["sensor-1"]["local"][0]) - 14) / 14, 0.25)


class SoftMagneticMaterialTests(TestCase):
    def setUp(self):
        clear_material_cache()

    @staticmethod
    def magnet():
        return Magnet(
            id="magnet",
            name="source",
            shape="cuboid",
            position=[0, 0, 4],
            rotation=[0, 0, 0],
            dimensions=[4, 4, 2],
            remanence=1200,
        )

    @staticmethod
    def plate(relative_permeability=2500):
        return SoftMagneticBody(
            id="plate",
            name="430FR plate",
            position=[0, 0, 0],
            rotation=[0, 0, 0],
            dimensions=[12, 12, 1],
            materialId="cartech-430fr",
            relativePermeability=relative_permeability,
            saturationReferenceT=1.5,
            coercivityAm=200,
        )

    @staticmethod
    def sensor():
        return Sensor(id="probe", name="probe", position=[0, 0, -2], rotation=[0, 0, 0])

    def test_permanent_only_scene_preserves_direct_magpylib_path(self):
        magnet = self.magnet()
        sensor = self.sensor()
        result = simulate(SimulationRequest(
            magnets=[magnet], sensors=[sensor], field_lines=False, resolution=7,
        ))
        direct = sample_field(build_sources([magnet]), np.asarray([sensor.position]))[0]
        np.testing.assert_allclose(result["sensor_fields"]["probe"]["global"], direct, rtol=0, atol=1e-12)
        self.assertEqual(result["material_solver"]["mode"], "permanent_only")

    def test_relative_permeability_one_has_zero_induced_polarization(self):
        result = simulate(SimulationRequest(
            magnets=[self.magnet()],
            soft_bodies=[self.plate(relative_permeability=1)],
            sensors=[self.sensor()],
            field_lines=False,
        ))

        body = result["soft_material_results"][0]
        self.assertAlmostEqual(body["peak_polarization_t"], 0.0, places=12)
        self.assertEqual(body["validity"], "valid")

    def test_soft_plate_changes_field_and_returns_diagnostics(self):
        baseline = simulate(SimulationRequest(
            magnets=[self.magnet()], sensors=[self.sensor()], field_lines=False,
        ))
        with_plate = simulate(SimulationRequest(
            magnets=[self.magnet()],
            soft_bodies=[self.plate()],
            sensors=[self.sensor()],
            field_lines=False,
        ))

        baseline_bz = baseline["sensor_fields"]["probe"]["global"][2]
        plate_bz = with_plate["sensor_fields"]["probe"]["global"][2]
        self.assertNotAlmostEqual(baseline_bz, plate_bz, places=4)
        self.assertGreater(with_plate["material_solver"]["cell_count"], 0)
        self.assertIn(with_plate["soft_material_results"][0]["validity"], {
            "valid", "near_limit", "outside_linear_model",
        })

    def test_material_solution_cache_ignores_sensor_position(self):
        first = simulate(SimulationRequest(
            magnets=[self.magnet()],
            soft_bodies=[self.plate()],
            sensors=[self.sensor()],
            field_lines=False,
        ))
        moved_sensor = self.sensor().model_copy(update={"position": [1, 0, -2]})
        second = simulate(SimulationRequest(
            magnets=[self.magnet()],
            soft_bodies=[self.plate()],
            sensors=[moved_sensor],
            plane="xz",
            field_lines=False,
        ))

        self.assertFalse(first["material_solver"]["cache_hit"])
        self.assertTrue(second["material_solver"]["cache_hit"])
        self.assertEqual(second["material_solver"]["solve_ms"], 0)

    def test_invalid_plate_dimensions_are_rejected(self):
        with self.assertRaises(ValidationError):
            SoftMagneticBody.model_validate(
                {**self.plate().model_dump(), "dimensions": [10, 10, 0]}
            )
        with self.assertRaises(ValidationError):
            SoftMagneticBody.model_validate(
                {**self.plate().model_dump(), "dimensions": [10, float("nan"), 1]}
            )
        with self.assertRaises(ValidationError):
            SoftMagneticBody.model_validate(
                {**self.plate().model_dump(), "relativePermeability": 0.999}
            )

    def test_nonphysical_metadata_changes_reuse_material_solution(self):
        first = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[self.plate()], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        renamed = self.plate().model_copy(update={"name": "renamed plate", "notes": "new note"})
        second = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[renamed], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        self.assertFalse(first["material_solver"]["cache_hit"])
        self.assertTrue(second["material_solver"]["cache_hit"])

    def test_quality_cell_caps_hold_for_multiple_high_aspect_plates(self):
        bodies = [
            {
                **self.plate().model_dump(),
                "id": f"plate-{index}",
                "dimensions": dimensions,
            }
            for index, dimensions in enumerate(
                ([80, 8, 0.4], [8, 80, 0.4], [35, 35, 0.2], [4, 4, 20])
            )
        ]
        preview = _allocate_cells(bodies, "preview")
        refined = _allocate_cells(bodies, "refined")
        self.assertLessEqual(sum(int(np.prod(divisions)) for divisions in preview), 128)
        self.assertLessEqual(sum(int(np.prod(divisions)) for divisions in refined), 512)
        self.assertTrue(all(np.all(divisions >= 1) for divisions in preview + refined))

    def test_multiple_plates_interact_and_geometry_changes_invalidate_cache(self):
        left = self.plate().model_copy(update={"id": "left", "position": [-3, 0, 0], "dimensions": [5, 8, 1]})
        right = self.plate().model_copy(update={"id": "right", "position": [3, 0, 0], "dimensions": [5, 8, 1]})
        first = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[left, right], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        repeated = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[left, right], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        moved = simulate(SimulationRequest(
            magnets=[self.magnet()],
            soft_bodies=[left, right.model_copy(update={"position": [4, 0, 0], "rotation": [0, 15, 0]})],
            sensors=[self.sensor()], field_lines=False, resolution=7,
        ))
        self.assertEqual(len(first["soft_material_results"]), 2)
        self.assertFalse(first["material_solver"]["cache_hit"])
        self.assertTrue(repeated["material_solver"]["cache_hit"])
        self.assertFalse(moved["material_solver"]["cache_hit"])
        self.assertNotAlmostEqual(
            first["sensor_fields"]["probe"]["global"][2],
            moved["sensor_fields"]["probe"]["global"][2],
            places=6,
        )

    def test_saturation_reference_only_labels_and_never_clamps_solution(self):
        initial = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[self.plate()], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        peak = initial["soft_material_results"][0]["peak_polarization_t"]
        near_plate = self.plate().model_copy(update={"saturationReferenceT": peak / 0.8})
        outside_plate = self.plate().model_copy(update={"saturationReferenceT": peak / 1.1})
        near = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[near_plate], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        outside = simulate(SimulationRequest(
            magnets=[self.magnet()], soft_bodies=[outside_plate], sensors=[self.sensor()],
            field_lines=False, resolution=7,
        ))
        self.assertEqual(near["soft_material_results"][0]["validity"], "near_limit")
        self.assertEqual(outside["soft_material_results"][0]["validity"], "outside_linear_model")
        self.assertAlmostEqual(
            near["sensor_fields"]["probe"]["global"][2],
            outside["sensor_fields"]["probe"]["global"][2],
            places=12,
        )
