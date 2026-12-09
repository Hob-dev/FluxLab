"""Bounded exact material evaluation and inexact-Newton controls (CPU only)."""
from time import perf_counter
import numpy as np


def operator_consistency_error(actual, assembled, right_norm):
    """Check assembly identity separately from the chosen inner accuracy."""
    error = float(np.linalg.norm(np.asarray(actual)-np.asarray(assembled))/max(right_norm,1e-20))
    if not np.isfinite(error) or error > 1e-5:
        raise RuntimeError(f"Newton assembled/operator consistency failed: {error:g}")
    return error


def inner_forcing(history, fixed_tolerance, nonlinear_tolerance, maximum=.01):
    """Eisenstat-Walker-style forcing, with fixed-precision terminal updates.

    This changes only intermediate linear work, never the final nonlinear gate.
    The near-solution region uses the original fixed tolerance.
    """
    current, initial = history[-1], history[0]
    if current <= max(1e-14, initial*max(1e-4, np.sqrt(nonlinear_tolerance))):
        return fixed_tolerance
    ratio = current/history[-2] if len(history) > 1 else 1.
    return max(fixed_tolerance, min(maximum, .9*ratio**1.5, .5*np.sqrt(current/initial)))


class MaterialBatches:
    """Same constitutive law/sites/order, without whole-scene NumPy tensors.

    NGSolve's integration-site coefficient arrays remain unchanged. Only the
    transient evaluations are batched; no quadrature points are dropped.
    """
    def __init__(self, parts, q_cf, mapped, owners, j_components,
                 tensor_components, energy_values, constitutive, energy, batch_size=65536):
        if not isinstance(batch_size, int) or not 256 <= batch_size <= 262144:
            raise ValueError("Material batch size must be 256..262144")
        self.parts, self.q_cf, self.mapped = parts, q_cf, mapped
        self.j = [component.vec.FV().NumPy() for component in j_components]
        self.tensor = [component.vec.FV().NumPy() for component in tensor_components]
        self.energy_values = energy_values.vec.FV().NumPy()
        self.constitutive, self.energy = constitutive, energy
        self.primitives = {id(part.curve): part.curve._J.antiderivative()
            for part in parts if part.curve is not None}
        self.batches = []
        for start in range(0, len(owners), batch_size):
            stop = min(start+batch_size, len(owners))
            local = owners[start:stop]
            groups = []
            for owner in np.unique(local):
                if owner < 0 or owner >= len(parts):
                    raise ValueError("Material integration site has no owner")
                index = None if np.all(local == owner) else np.flatnonzero(local == owner)
                groups.append((int(owner), index))
            self.batches.append((start, stop, groups))
        self.batch_size = batch_size
        self.material_seconds = self.energy_seconds = 0.
        self.material_calls = self.energy_calls = 0
        self.gradient_calls = 0
        self.gradient = None
        self.material_valid = self.tensor_valid = False

    def invalidate(self):
        self.gradient = None
        self.material_valid = self.tensor_valid = False

    def gradient_values(self):
        if self.gradient is None:
            # Keep ONE vector field, rather than many full 3x3 temporaries.
            # A single native evaluation retains NGSolve's parallelism; reuse
            # it for J, tangent and energy while the potential is unchanged.
            self.gradient = np.asarray(self.q_cf(self.mapped)).reshape(-1,3)
            self.gradient_calls += 1
        return self.gradient

    def update(self, tensor=False):
        if self.material_valid and self.tensor_valid:
            return
        before = perf_counter()
        gradient = self.gradient_values()
        for start, stop, groups in self.batches:
            q = gradient[start:stop]
            for owner, index in groups:
                local = q if index is None else q[index]
                j, differential = self.constitutive(self.parts[owner], local, return_tangent=True)
                for k, target in enumerate(self.j):
                    if index is None:
                        target[start:stop] = j[:, k]
                    else:
                        target[start:stop][index] = j[:, k]
                if differential is not None:
                    differential = differential.reshape(-1, 9)
                    for k, target in enumerate(self.tensor):
                        if index is None:
                            target[start:stop] = differential[:, k]
                        else:
                            target[start:stop][index] = differential[:, k]
        self.material_seconds += perf_counter()-before
        self.material_calls += 1
        self.material_valid = self.tensor_valid = True

    def update_energy(self):
        before = perf_counter()
        gradient = self.gradient_values()
        for start, stop, groups in self.batches:
            q = gradient[start:stop]
            for owner, index in groups:
                part = self.parts[owner]
                values = self.energy(part, q if index is None else q[index],
                    primitive=self.primitives.get(id(part.curve)))
                if index is None:
                    self.energy_values[start:stop] = values
                else:
                    self.energy_values[start:stop][index] = values
        self.energy_seconds += perf_counter()-before
        self.energy_calls += 1
