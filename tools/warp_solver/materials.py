"""SI, reversible isotropic B-H laws for the isolated Warp solver prototype.

No hysteresis, parameter fitting, saturation clamps, or extrapolation. The
reference implementation deliberately has no dependency on Warp or Magpylib.
"""
from __future__ import annotations

from dataclasses import dataclass
import numpy as np

MU0 = 4e-7 * np.pi
MODEL_SOURCE = "https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/Steel/AISI_1008.mo"
FORMULA_SOURCE = "https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/mu_rApprox.mo"


@dataclass(frozen=True)
class BHTable:
    h: np.ndarray
    b: np.ndarray
    name: str
    source: str
    condition: str
    measured: bool = False

    def __post_init__(self):
        h, b = np.array(self.h, dtype=np.float64, copy=True), np.array(self.b, dtype=np.float64, copy=True)
        if h.ndim != 1 or b.shape != h.shape or len(h) < 2:
            raise ValueError("B-H table must contain matching one-dimensional arrays")
        if not np.all(np.isfinite(h)) or not np.all(np.isfinite(b)) or h[0] != 0 or b[0] != 0:
            raise ValueError("B-H table must be finite and start at H=B=0")
        if np.any(np.diff(h) <= 0) or np.any(np.diff(b) / np.diff(h) < MU0 * (1 - 1e-12)):
            raise ValueError("Require increasing H and nondecreasing soft-material polarization")
        if not all((self.name, self.source, self.condition)):
            raise ValueError("Material identity, provenance and condition are required")
        h.setflags(write=False)
        b.setflags(write=False)
        object.__setattr__(self, "h", h)
        object.__setattr__(self, "b", b)

    @property
    def j(self):
        return self.b - MU0 * self.h

    def evaluate(self, fields):
        """Return vector J [T] and differential dJ/dH [T m/A]."""
        fields = np.asarray(fields, dtype=np.float64)
        if fields.shape[-1:] != (3,) or not np.all(np.isfinite(fields)):
            raise ValueError("H must be finite three-vectors in A/m")
        length = np.linalg.norm(fields, axis=-1)
        if np.any(length > self.h[-1]):
            raise ValueError("Field exceeds characterized B-H table; extrapolation is prohibited")
        index = np.clip(np.searchsorted(self.h, length, side="right") - 1, 0, len(self.h) - 2)
        slope = np.diff(self.j)[index] / np.diff(self.h)[index]
        magnitude = self.j[index] + slope * (length - self.h[index])
        # At H=0 use the isotropic initial tangent, never a division by zero.
        secant = np.divide(magnitude, length, out=np.array(slope, copy=True), where=length > 0)
        direction = np.divide(fields, length[..., None], out=np.zeros_like(fields), where=length[..., None] > 0)
        tangent = secant[..., None, None] * np.eye(3) + (slope - secant)[..., None, None] * direction[..., :, None] * direction[..., None, :]
        return secant[..., None] * fields, tangent

    def polarization_primitive(self, magnitude):
        """Integral of J(h) dh, used to independently differentiate the energy."""
        magnitude = np.asarray(magnitude, dtype=np.float64)
        if np.any(magnitude < 0) or np.any(magnitude > self.h[-1]) or not np.all(np.isfinite(magnitude)):
            raise ValueError("Energy query outside characterized B-H table")
        integral = np.r_[0, np.cumsum(np.diff(self.h) * (self.j[1:] + self.j[:-1]) / 2)]
        i = np.clip(np.searchsorted(self.h, magnitude, side="right") - 1, 0, len(self.h) - 2)
        delta = magnitude - self.h[i]
        return integral[i] + self.j[i] * delta + .5 * np.diff(self.j)[i] / np.diff(self.h)[i] * delta**2


def aisi1008():
    # Preserve the existing source interval; its empirical fit eventually ceases
    # to be monotone in J. It must not be extended into that region.
    b = np.r_[0., np.geomspace(1e-6, .05, 80), np.linspace(.051, 2.5, 1000)]
    u = b / 1.17
    mu_r = 1 + (199 + 8100 * u) / (1 + 2.59 * u + u**10)
    return BHTable(b / (MU0 * mu_r), b, "AISI 1008 — generic Modelica reference", MODEL_SOURCE,
        "Generic reference; supplier, laser-cut edges, heat treatment and temperature are uncharacterized")


def linear(mu_r=1., maximum_h=1e9):
    if not np.isfinite(mu_r) or mu_r < 1 or not np.isfinite(maximum_h) or maximum_h <= 0:
        raise ValueError("Require finite mu_r >= 1 and a positive H bound")
    return BHTable([0, maximum_h], [0, MU0 * mu_r * maximum_h], f"Analytic mu_r={mu_r:g}",
        "Analytic verification fixture, not a measured material", "Isotropic linear verification only")
