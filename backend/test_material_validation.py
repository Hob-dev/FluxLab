from unittest import TestCase

import magpylib as magpy
import numpy as np
from magpylib_material_response.demag import apply_demag
from magpylib_material_response.meshing import mesh_Cuboid

from backend.main import Magnet, Sensor, SimulationRequest, SoftMagneticBody, build_sources, simulate
from backend.material_solver import clear_material_cache
from backend.material_validation import ansys_reference_metrics


class PublishedReferenceTests(TestCase):
    def test_64_element_solution_is_within_two_percent_rms_of_ansys(self):
        metrics = ansys_reference_metrics(64)
        self.assertLess(metrics.relative_rmse, 0.02)

    def test_mesh_refinement_converges_toward_ansys(self):
        coarse = ansys_reference_metrics(8)
        refined = ansys_reference_metrics(64)
        self.assertLess(refined.relative_rmse, coarse.relative_rmse)


class FluxLabConvergenceTests(TestCase):
    @staticmethod
    def _exact_mesh_reference(magnet: Magnet, plate: SoftMagneticBody, points_mm, divisions):
        permanent = build_sources([magnet])
        cuboid = magpy.magnet.Cuboid(
            position=np.asarray(plate.position) / 1000,
            dimension=np.asarray(plate.dimensions) / 1000,
            polarization=(0, 0, 0),
        )
        cells = list(mesh_Cuboid(cuboid, divisions).sources_all)
        external = magpy.getB(permanent, np.asarray([cell.position for cell in cells]), sumup=True)
        for cell, field in zip(cells, external, strict=True):
            cell.H_ext = field
        solved = apply_demag(
            magpy.Collection(*cells, override_parent=True),
            susceptibility=[plate.relativePermeability - 1] * len(cells),
            pairs_matching=True,
            min_log_time=0.05,
        )
        return np.asarray(
            magpy.getB([*permanent, *solved.sources_all], np.asarray(points_mm) / 1000, sumup=True)
        ) * 1000

    def test_preview_sensor_field_is_within_ten_percent_of_refined(self):
        magnet = Magnet(
            id="magnet", name="magnet", shape="cuboid", position=[0, 0, 4],
            rotation=[0, 0, 0], dimensions=[4, 4, 2], remanence=1200,
        )
        plate = SoftMagneticBody(
            id="plate", name="plate", position=[0, 0, 0], rotation=[0, 0, 0],
            dimensions=[12, 12, 1], materialId="cartech-430fr",
            relativePermeability=2500, saturationReferenceT=1.5,
        )
        sensor = Sensor(id="probe", name="probe", position=[0, 0, -2], rotation=[0, 0, 0])

        clear_material_cache()
        preview = simulate(SimulationRequest(
            magnets=[magnet], soft_bodies=[plate], sensors=[sensor],
            material_quality="preview", field_lines=False, resolution=7,
        ))
        refined = simulate(SimulationRequest(
            magnets=[magnet], soft_bodies=[plate], sensors=[sensor],
            material_quality="refined", field_lines=False, resolution=7,
        ))
        preview_bz = preview["sensor_fields"]["probe"]["global"][2]
        refined_bz = refined["sensor_fields"]["probe"]["global"][2]
        self.assertLess(abs(preview_bz - refined_bz) / abs(refined_bz), 0.1)
        self.assertGreater(refined["material_solver"]["cell_count"], preview["material_solver"]["cell_count"])

    def test_mirrored_scene_preserves_axial_field_magnitude(self):
        plate = SoftMagneticBody(
            id="plate", name="plate", position=[0, 0, 0], rotation=[0, 0, 0],
            dimensions=[10, 10, 1], materialId="tdk-n87",
            relativePermeability=2200, saturationReferenceT=0.49,
        )
        sensor = Sensor(id="probe", name="probe", position=[0, 0, -2], rotation=[0, 0, 0])
        fields = []
        for x in (-2, 2):
            magnet = Magnet(
                id="magnet", name="magnet", shape="cuboid", position=[x, 0, 4],
                rotation=[0, 0, 0], dimensions=[3, 3, 2], remanence=1000,
            )
            result = simulate(SimulationRequest(
                magnets=[magnet], soft_bodies=[plate], sensors=[sensor],
                field_lines=False, resolution=7,
            ))
            fields.append(result["sensor_fields"]["probe"]["global"])
        self.assertAlmostEqual(fields[0][2], fields[1][2], places=6)
        self.assertAlmostEqual(fields[0][0], -fields[1][0], places=6)

    def test_refined_solution_is_within_two_percent_of_256_cell_reference(self):
        magnet = Magnet(
            id="magnet", name="magnet", shape="cuboid", position=[0, 0, 6],
            rotation=[0, 0, 0], dimensions=[3, 3, 2], remanence=1000,
        )
        plate = SoftMagneticBody(
            id="plate", name="plate", position=[0, 0, 0], rotation=[0, 0, 0],
            dimensions=[8, 8, 4], materialId="custom-linear",
            relativePermeability=500, saturationReferenceT=10,
        )
        points = [[0, 0, -4], [1, 0, -4], [2, 0, -4], [0, 2, -4], [1, 1, -4]]
        sensors = [
            Sensor(id=f"probe-{index}", name="probe", position=point, rotation=[0, 0, 0])
            for index, point in enumerate(points)
        ]
        clear_material_cache()
        refined = simulate(SimulationRequest(
            magnets=[magnet], soft_bodies=[plate], sensors=sensors,
            material_quality="refined", field_lines=False, resolution=7,
        ))
        calculated = np.asarray([
            refined["sensor_fields"][sensor.id]["global"] for sensor in sensors
        ])
        reference = self._exact_mesh_reference(magnet, plate, points, [8, 8, 4])
        relative_errors = np.linalg.norm(calculated - reference, axis=1) / np.linalg.norm(reference, axis=1)
        self.assertLess(float(np.max(relative_errors)), 0.02)
        self.assertEqual(int(np.prod([8, 8, 4])), 256)

    def test_large_plate_approaches_high_permeability_image_solution(self):
        relative_permeability = 1000
        magnet = Magnet(
            id="magnet", name="magnet", shape="cuboid", position=[0, 0, 4],
            rotation=[0, 0, 0], dimensions=[2, 2, 2], remanence=1000,
        )
        plate = SoftMagneticBody(
            id="plate", name="large plate", position=[0, 0, -5], rotation=[0, 0, 0],
            dimensions=[20, 20, 10], materialId="custom-linear",
            relativePermeability=relative_permeability, saturationReferenceT=10,
        )
        sensor = Sensor(id="probe", name="probe", position=[0, 0, 2], rotation=[0, 0, 0])
        clear_material_cache()
        calculated = simulate(SimulationRequest(
            magnets=[magnet], soft_bodies=[plate], sensors=[sensor],
            material_quality="refined", field_lines=False, resolution=7,
        ))["sensor_fields"]["probe"]["global"][2]

        image_factor = (relative_permeability - 1) / (relative_permeability + 1)
        image = magnet.model_copy(update={
            "id": "image", "position": [0, 0, -4], "remanence": magnet.remanence * image_factor,
        })
        analytic_limit = simulate(SimulationRequest(
            magnets=[magnet, image], sensors=[sensor], field_lines=False, resolution=7,
        ))["sensor_fields"]["probe"]["global"][2]
        self.assertLess(abs(calculated - analytic_limit) / abs(analytic_limit), 0.01)
