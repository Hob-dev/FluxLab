from __future__ import annotations
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Lock
from unittest.mock import patch

import magpylib as magpy
import numpy as np

from backend.material_solver import MaterialSceneSolution
from backend.nonlinear_client import nonlinear_enabled, solve_cpu_materials, NonlinearWorkerError, cpu_worker
from fastapi import HTTPException
from backend.main import Magnet, SoftMagneticBody, Sensor, SimulationRequest, simulate, CadCylinderGeometry, CadStepGeometry, health
from backend.simulation_jobs import simulation_jobs


class CpuBridgeTests(unittest.TestCase):
    def test_health_reports_explicit_optimizer_mode_without_starting_worker(self):
        with patch.dict(os.environ, {"FLUXLAB_NONLINEAR_CPU":"1","FLUXLAB_FEM_ENGINE":"quadrature",
            "FLUXLAB_FEM_OPTIMIZATIONS":"optimized"}), patch.object(cpu_worker,"start") as start:
            status = health()
            self.assertTrue(status["nonlinear_cpu"])
            self.assertEqual(status["nonlinear_engine"],"quadrature")
            self.assertEqual(status["nonlinear_optimizations"],"optimized")
            start.assert_not_called()
        with patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(health()["nonlinear_optimizations"])

    def test_invalid_physical_geometry_is_rejected(self):
        with self.assertRaises(ValueError):
            CadCylinderGeometry(kind="cylinder", centerMm=[0,0,0], axis=[0,0,0], diameterMm=3.2, heightMm=1.5)
        with self.assertRaises(ValueError):
            CadStepGeometry(kind="step", text="not a STEP file", originMm=[0,0,0])

    def test_cpu_mode_is_explicit_and_does_not_import_native_solver(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(nonlinear_enabled())
        with patch.dict(os.environ, {"FLUXLAB_NONLINEAR_CPU": "1"}):
            self.assertTrue(nonlinear_enabled())

    def test_worker_source_is_the_complete_si_field_not_an_extra_induced_source(self):
        def rpc(method, **payload):
            if method == "solve":
                return {"key": "exact-scene", "bodies": [], "solver": {"mode": "cpu_fem"}}
            self.assertEqual(payload["key"], "exact-scene")
            points = np.asarray(payload["points"])
            return {"field": (points+[.01, .02, .03]).tolist()}
        with patch("backend.nonlinear_client.cpu_worker.call", side_effect=rpc):
            result = solve_cpu_materials({"magnets": []})
            actual = magpy.getB(result.sources, [[.001, .002, .003], [0, 0, 0]], sumup=True)
            np.testing.assert_allclose(actual, [[.011, .022, .033], [.01, .02, .03]], rtol=0, atol=1e-15)

    def test_api_routes_soft_scene_and_preserves_rotated_sensor_units(self):
        source = magpy.misc.CustomSource(field_func=lambda field, observers:
            np.tile([.001, .002, .003], (len(observers), 1)) if field == "B" else None)
        answer = MaterialSceneSolution((source,), (), {"mode": "cpu_fem"})
        request = SimulationRequest(magnets=[Magnet(id="m", name="Magnet", shape="cylinder",
            dimensions=[3.2, 1.5], position=[0, 0, 0], rotation=[0, 0, 0])],
            soft_bodies=[SoftMagneticBody(id="s", name="Plate", dimensions=[10, 10, 1],
                position=[0, 0, -2], rotation=[0, 0, 0], materialId="aisi-1008-linear-screening",
                relativePermeability=2082.436333783092, saturationReferenceT=1.6)],
            sensors=[Sensor(id="probe", name="Probe", position=[0, 0, 3], rotation=[0, 0, 90], sensing_offset=[1, 0, 0])],
            vector_plane=False, field_lines=False)
        with patch("backend.main.nonlinear_enabled", return_value=True), patch("backend.main.solve_cpu_materials", return_value=answer) as worker:
            response = simulate(request)
        self.assertEqual(worker.call_count, 1)
        np.testing.assert_allclose(response["sensor_fields"]["probe"]["global"], [1, 2, 3], atol=1e-12)
        np.testing.assert_allclose(response["sensor_fields"]["probe"]["local"], [2, -1, 3], atol=1e-12)
        np.testing.assert_allclose(response["sensor_fields"]["probe"]["sample_position"], [0, 1, 3], atol=1e-12)

    def test_permanent_only_scene_never_starts_cpu_worker(self):
        with patch("backend.main.nonlinear_enabled", return_value=True), patch("backend.main.solve_cpu_materials") as worker:
            simulate(SimulationRequest(magnets=[], vector_plane=False, field_lines=False))
        worker.assert_not_called()

    def test_public_cpu_simulations_own_state_through_field_sampling(self):
        entered, resume, all_registered = Event(), Event(), Event()
        registration_lock = Lock()
        registered = []
        register = simulation_jobs.register

        def tracked_register(context):
            register(context)
            with registration_lock:
                registered.append(context)
                if len(registered) == 3:
                    all_registered.set()

        def answer(scene, should_cancel):
            index = worker.call_count

            def field(field, observers):
                if field != "B":
                    return None
                # CustomSource's constructor makes a two-point contract probe;
                # pause only real one-sensor sampling, after solve has returned.
                if index == 1 and len(observers) == 1:
                    entered.set()
                    if not resume.wait(3):
                        raise RuntimeError("Test sampling release timed out")
                return np.tile([.001,.002,.003],(len(observers),1))

            return MaterialSceneSolution((magpy.misc.CustomSource(field_func=field),),(),{"mode":"cpu_fem"})

        request = SimulationRequest(magnets=[],soft_bodies=[SoftMagneticBody(id="lease",name="Plate",
            dimensions=[4,4,1],position=[0,0,0],rotation=[0,0,0],materialId="custom-linear",
            relativePermeability=4,saturationReferenceT=1.6)],
            sensors=[Sensor(id="probe",name="Probe",position=[0,0,3],rotation=[0,0,0])],
            vector_plane=False,field_lines=False)
        with patch("backend.main.nonlinear_enabled",return_value=True), \
             patch("backend.main.solve_cpu_materials",side_effect=answer) as worker, \
             patch.object(simulation_jobs,"register",side_effect=tracked_register), ThreadPoolExecutor(max_workers=3) as pool:
            first = pool.submit(simulate,request)
            try:
                self.assertTrue(entered.wait(2))
                others = [pool.submit(simulate,request) for _ in range(2)]
                self.assertTrue(all_registered.wait(2))
                self.assertEqual(worker.call_count,1,"Another scene entered while the first still sampled its FEM state")
            finally:
                resume.set()
            for result in [first,*others]:
                np.testing.assert_allclose(result.result(timeout=3)["sensor_fields"]["probe"]["global"],[1,2,3],atol=1e-12)
            self.assertEqual(worker.call_count,3)

    def test_sampling_failure_has_typed_response_and_releases_scene_lease(self):
        def failing_field(field,observers):
            if field == "B" and len(observers) == 1:
                raise NonlinearWorkerError("Synthetic sampling failure")
            return np.zeros_like(observers) if field == "B" else None
        answer = MaterialSceneSolution((magpy.misc.CustomSource(field_func=failing_field),),(),{"mode":"cpu_fem"})
        request = SimulationRequest(magnets=[],soft_bodies=[SoftMagneticBody(id="failure",name="Plate",
            dimensions=[4,4,1],position=[0,0,0],rotation=[0,0,0],materialId="custom-linear",
            relativePermeability=4,saturationReferenceT=1.6)],
            sensors=[Sensor(id="probe",name="Probe",position=[0,0,3],rotation=[0,0,0])],
            vector_plane=False,field_lines=False)
        with patch("backend.main.nonlinear_enabled",return_value=True), patch("backend.main.solve_cpu_materials",return_value=answer):
            with self.assertRaises(HTTPException) as failed:
                simulate(request)
            self.assertEqual(failed.exception.status_code,422)
            self.assertIn("previous result retained",failed.exception.detail)
        self.assertTrue(cpu_worker.scene_lock.acquire(blocking=False))
        cpu_worker.scene_lock.release()


if __name__ == "__main__":
    unittest.main()
