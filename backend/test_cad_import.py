from __future__ import annotations

import asyncio
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import gmsh
import numpy as np
from fastapi import UploadFile

from backend.cad_import import CadImportError, import_step_bytes
from backend.main import import_cad


def _write_two_body_step(path: Path) -> None:
    gmsh.initialize(["fluxlab-cad-test"], run=False)
    try:
        gmsh.option.setNumber("General.Terminal", 0)
        gmsh.model.add("FluxLab STEP fixture")
        box = gmsh.model.occ.addBox(-5, -4, -2, 10, 8, 4)
        cylinder = gmsh.model.occ.addCylinder(12, 0, -2, 0, 0, 4, 3)
        gmsh.model.occ.synchronize()
        gmsh.model.setEntityName(3, box, "ABS housing")
        gmsh.model.setEntityName(3, cylinder, "N35 magnet")
        gmsh.write(str(path))
    finally:
        gmsh.finalize()


class CadImportTests(unittest.TestCase):
    def test_step_assembly_produces_closed_display_and_physics_meshes(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.step"
            _write_two_body_step(path)
            imported = import_step_bytes(path.name, path.read_bytes())

        self.assertEqual(imported["format"], "step")
        self.assertEqual(imported["unit"], "mm")
        self.assertEqual(imported["body_count"], 2)
        self.assertEqual(len(imported["sha256"]), 64)
        self.assertGreater(imported["triangle_count"], 0)
        self.assertGreater(imported["preview_cell_count"], 0)
        self.assertGreater(imported["refined_cell_count"], imported["preview_cell_count"])

        volumes = sorted(body["volume_mm3"] for body in imported["bodies"])
        self.assertTrue(np.isclose(volumes[0], np.pi * 3**2 * 4, rtol=1e-5))
        self.assertTrue(np.isclose(volumes[1], 10 * 8 * 4, rtol=1e-5))
        for body in imported["bodies"]:
            self.assertTrue(body["diagnostics"]["closed"])
            self.assertEqual(body["diagnostics"]["open_edge_count"], 0)
            self.assertGreater(len(body["surface_mesh"]["vertices"]), 3)
            self.assertGreater(len(body["surface_mesh"]["triangles"]), 3)
            self.assertGreater(body["physics_meshes"]["preview"]["cell_count"], 3)
            self.assertGreater(body["physics_meshes"]["refined"]["cell_count"], 3)
        json.dumps(imported, allow_nan=False)

    def test_rejects_unsupported_and_empty_files(self):
        with self.assertRaisesRegex(CadImportError, "STEP"):
            import_step_bytes("part.stl", b"solid part")
        with self.assertRaisesRegex(CadImportError, "empty"):
            import_step_bytes("part.step", b"")

    def test_http_import_runs_gmsh_outside_fastapi_worker_threads(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.step"
            _write_two_body_step(path)
            upload = UploadFile(filename=path.name, file=BytesIO(path.read_bytes()))
            response = asyncio.run(import_cad(upload))
        self.assertEqual(response["body_count"], 2)


if __name__ == "__main__":
    unittest.main()
