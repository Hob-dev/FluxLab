import unittest
from unittest.mock import patch
import magpylib as magpy
import numpy as np
from fastapi import HTTPException
from pydantic import ValidationError

from backend.main import MotionLoadRequest, SimulationRequest, simulate
from backend.motion_load import load_record, cad_cylinder
from backend.material_solver import MaterialSceneSolution
from backend.force_stress import cuboid_air_surface, stress_force
from scipy.spatial.transform import Rotation


def magnet(id, z, shape="cylinder"):
    return dict(id=id, name=id, shape=shape, position=[0,0,z], rotation=[0,0,0],
                dimensions=[2,1.5] if shape=="cylinder" else [2,2,1.5], remanence=1195)


def run(magnets, **opts):
    return simulate(SimulationRequest(magnets=magnets, field_lines=False, vector_plane=False, **opts))


class MotionLoadTests(unittest.TestCase):
    def test_one_magnet_no_self_force_and_no_overhead_by_default(self):
        with patch("backend.main.permanent_load",side_effect=AssertionError):
            self.assertNotIn("motion_load",run([magnet("a",2)]))
        row = run([magnet("a",2),dict(magnet("hidden",0),visible=False)],motion_load={"target_id":"a","axis":[1,0,0]})["motion_load"]
        self.assertEqual(row["force_n"],[0,0,0])
        self.assertEqual(row["axis_torque_nmm"],0)

    def test_pair_pivot_lever_arm_sign_and_world_translation(self):
        for shift in (0,4):
            magnets=[magnet("fixed",shift),magnet("moving",shift+1.6)]
            row = run(magnets,motion_load={"target_id":"moving","axis":[0,2,0],"pivot_mm":[-1,0,shift+1.6]})["motion_load"]
            self.assertLess(row["force_n"][2],-1)
            self.assertAlmostEqual(row["axis_torque_nmm"],-row["force_n"][2],places=9)
            np.testing.assert_allclose(row["centroid_torque_nmm"],0,atol=1e-9)

    def test_pivot_shift_and_axis_reversal_in_three_dimensions(self):
        req={"target_id":"m","axis":[0,0,-3],"pivot_mm":[1,1,3]}
        row=load_record(req,np.array([.003,.001,.003]),[0,2,0],[0,0,.001],"fixture")
        self.assertEqual(row["pivot_torque_nmm"],[0,0,5])
        self.assertEqual(row["axis_torque_nmm"],-5)

    def test_reject_bad_target_bad_axis_and_linear_steel(self):
        for ids in ([],[magnet("b",0)],[magnet("a",0),magnet("a",2)]):
            with self.assertRaises(HTTPException):
                run(ids,motion_load={"target_id":"a","axis":[0,0,1]})
        for axis in ([0,0,0],[float("nan"),0,0]):
            with self.assertRaises(ValidationError):
                MotionLoadRequest(target_id="a",axis=axis)
        with patch("backend.main.nonlinear_enabled",return_value=False), self.assertRaisesRegex(HTTPException,"CPU simulator"):
            run([magnet("a",2)],motion_load={"target_id":"a","axis":[0,1,0]},soft_bodies=[dict(
                id="p",name="plate",position=[0,0,0],rotation=[0,0,0],dimensions=[4,4,1],materialId="steel",
                relativePermeability=10,saturationReferenceT=1.6)])

    def test_cuboid_stress_torque_matches_independent_moment_cross_B(self):
        r=Rotation.from_euler("xyz",[17,23,-42],degrees=True)
        m=magpy.magnet.Cuboid(position=[.001,-.003,.002],dimension=[.002,.001,.0015],
            orientation=r,polarization=[0,0,1.195])
        surface=cuboid_air_surface(m.dimension,m.position,r.as_matrix(),offset=.00025,order=36)
        B=np.array([.02,-.01,.005])
        f,t=stress_force(lambda p:magpy.getB(m,p)+B,surface,lambda p:magpy.getB(m,p))
        np.testing.assert_allclose(f,0,atol=1e-12)
        np.testing.assert_allclose(t,np.cross(r.apply(m.polarization)*m.volume/magpy.mu_0,B),atol=1e-11)

    def test_api_uses_requested_fem_wrench_once_and_rejects_missing_result(self):
        plate=dict(id="p",name="plate",position=[0,0,0],rotation=[0,0,0],dimensions=[4,4,1],
                   materialId="steel",relativePermeability=10,saturationReferenceT=1.6)
        req={"target_id":"a","axis":[0,1,0],"pivot_mm":[1,2,3]}
        measured=load_record(req,[.001,.002,.003],[0,0,-2],[0,.003,0],"fem_air_stress")
        with patch("backend.main.nonlinear_enabled",return_value=True), patch("backend.main.solve_cpu_materials") as worker, \
                patch("backend.main.permanent_load",side_effect=AssertionError):
            worker.return_value=MaterialSceneSolution((),(),{"mode":"cpu_fem"},measured)
            self.assertEqual(run([magnet("a",2)],soft_bodies=[plate],motion_load=req)["motion_load"],measured)
            self.assertEqual(worker.call_count,1)
            self.assertEqual(worker.call_args.args[0]["motion_load"],req)
            worker.return_value=MaterialSceneSolution((),(),{"mode":"cpu_fem"})
            with self.assertRaisesRegex(HTTPException,"did not provide"):
                run([magnet("a",2)],soft_bodies=[plate],motion_load=req)

    def test_cad_physical_center_is_not_object_origin(self):
        body=dict(solverGeometry=dict(kind="cylinder",centerMm=[5,0,1],axis=[1,0,0],diameterMm=2,heightMm=1.5),
            surfaceVertices=[[5+x,y,1+z] for x in [-.75,.75] for y,z in [(1,0),(-1,0),(0,1),(0,-1)]],
            magnetizationDirection=[1,0,0],name="cad",position=[1,2,3],rotation=[0,0,90],remanence=1195,polarity=1)
        target=cad_cylinder(body)
        np.testing.assert_allclose(target.position*1000,[1,7,4])
        np.testing.assert_allclose(target.orientation.apply(target.polarization),[0,1.195,0],atol=1e-12)
        body["solverGeometry"]["heightMm"]=1
        with self.assertRaisesRegex(ValueError,"does not match"):
            cad_cylinder(body)
