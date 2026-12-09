"""Inspect the old point-matched CAD interaction operator, without fitting it."""
import json
from pathlib import Path
import sys

import numpy as np
from scipy.linalg import eigvals, eigvalsh
import magpylib as magpy
from magpylib_material_response.demag import demag_tensor

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from backend.material_solver import _cad_tetra_cells

mesh = json.loads((ROOT / "outputs/periphery-conforming-meshes.json").read_text())["meshes"][0]["mesh"]
cells = _cad_tetra_cells({"name": "Steel", "physics_mesh": mesh, "rotation": [0, 0, 0], "position": [0, 0, 0]})
n = len(cells)
T = demag_tensor(cells, pairs_matching=False, split=1) * magpy.mu_0
T = T.swapaxes(2, 3).reshape((3 * n, 3 * n)).T
eigenvalues = eigvals(T)
root_weights = np.sqrt(np.tile([c.volume for c in cells], 3))
weighted = root_weights[:, None] * T / root_weights[None, :]
energy = (weighted + weighted.T) / 2
maximum_energy_eigenvalue = eigvalsh(energy, subset_by_index=[3 * n - 1, 3 * n - 1])[0]
result = {"cells": n, "method": "old volume-cell centre collocation", "maxRealEigenvalue": float(eigenvalues.real.max()),
    "positiveRealEigenvalues": int((eigenvalues.real > 1e-10).sum()),
    "maxVolumeWeightedSymmetricEigenvalue": float(maximum_energy_eigenvalue),
    "sourcePermeability": 2082.436333783092,
    "nearestLinearSystemEigenvalueToZeroMagnitude": float(np.min(np.abs(1 - 2081.436333783092 * eigenvalues))),
    "note": "A positive volume-weighted symmetric energy mode is a collocation-discretization warning, not physical saturation. No eigenvalue clipping/regularization is applied."}
(ROOT / "outputs/periphery-tetra-operator-audit.json").write_text(json.dumps(result, indent=2))
print(json.dumps(result, indent=2), flush=True)
