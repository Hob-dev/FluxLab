"""Sourced reversible B-H approximations for the isolated CPU FEM service.

This is not measured stock-specific steel data and contains no force fitting.
Imported/local linear material snapshots remain linear unless explicitly listed.
"""
import numpy as np
from magpylib_material_response import BHCurve
import magpylib as magpy

MODEL_SOURCE = "https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/Steel/AISI_1008.mo"
LAW_SOURCE = "https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/mu_rApprox.mo"


def aisi1008_curve():
    """Unmodified Modelica 4.1.0 coefficients, restricted to monotone J(H)."""
    b = np.r_[0., np.geomspace(1e-6, .05, 80), np.linspace(.051, 2.5, 1000)]
    u = b / 1.17
    relative_mu = 1 + (199 + 8100*u)/(1+2.59*u+u**10)
    h = b/(magpy.mu_0*relative_mu)
    j = b-magpy.mu_0*h
    if np.any(np.diff(h) <= 0) or np.any(np.diff(j) < 0):
        raise ValueError("Nonmonotone source B-H law")
    return BHCurve(H=h, B=b)


def resolve_response(body):
    if body["materialId"] == "aisi-1008-linear-screening":
        return aisi1008_curve(), {
            "mode": "nonlinear_bh", "sources": [MODEL_SOURCE, LAW_SOURCE],
            "assumption": "Generic reversible AISI 1008 approximation, not supplier-specific or bench validated",
        }
    return float(body["relativePermeability"])-1., {
        "mode": "linear_fem", "sources": [body.get("sourceUrl", "")],
        "assumption": "Constant-permeability snapshot; saturation is not modeled for this material",
    }
