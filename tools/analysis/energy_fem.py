"""Compatibility entry point for the independently verified CPU formulation."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.nonlinear_fem import (  # noqa: E402,F401
    AppliedMagnetModel, AppliedMagnetSolution, AnalyticalSolution, solve_energy,
)
