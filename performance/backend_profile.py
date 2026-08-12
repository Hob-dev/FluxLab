"""Reproducible desktop backend fixtures for FluxLab performance regression work."""

from __future__ import annotations

import ctypes
from datetime import datetime, timezone
import gc
import json
from pathlib import Path
import platform
from statistics import median
import subprocess
import sys
from time import perf_counter, process_time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import magpylib
from magpylib_material_response import __version__ as material_response_version

from backend.main import SimulationRequest, simulate
from backend.material_solver import clear_material_cache, material_cache_stats
from backend.field_line_cache import clear_field_line_cache


def working_set_mb() -> float | None:
    if platform.system() != "Windows":
        return None
    class Counters(ctypes.Structure):
        _fields_ = [
            ("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong),
            ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
            ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
            ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t),
        ]
    counters = Counters()
    counters.cb = ctypes.sizeof(counters)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    get_memory_info = kernel32.K32GetProcessMemoryInfo
    get_memory_info.argtypes = [ctypes.c_void_p, ctypes.POINTER(Counters), ctypes.c_ulong]
    get_memory_info.restype = ctypes.c_int
    handle = kernel32.GetCurrentProcess()
    if not get_memory_info(handle, ctypes.byref(counters), counters.cb):
        return None
    return counters.WorkingSetSize / 1024 / 1024


def magnet(index: int = 0) -> dict:
    return {
        "id": f"magnet-{index}", "name": f"Magnet {index}", "shape": "cuboid",
        "position": [(index % 4 - 1.5) * 5, (index // 4 - 0.5) * 5, 0],
        "rotation": [0, 0, index * 15], "dimensions": [3, 3, 2],
        "remanence": 1195, "polarity": 1, "visible": True,
    }


def sensor(index: int = 0) -> dict:
    return {
        "id": f"sensor-{index}", "name": f"Sensor {index}",
        "position": [(index % 5 - 2) * 2, (index // 5 - 2) * 2, -4],
        "rotation": [0, 0, 0],
    }


def soft_plate(index: int = 0) -> dict:
    return {
        "id": f"plate-{index}", "name": f"Plate {index}",
        "position": [(index % 2 - 0.5) * 12, (index // 2 - 0.5) * 12, 4],
        "rotation": [0, 0, 0], "dimensions": [8, 8, 1], "visible": True,
        "materialId": "custom-linear", "relativePermeability": 100,
        "saturationReferenceT": 1.5, "coercivityApm": 80, "referenceTemperatureC": 20,
    }


def request(magnets: list[dict], sensors: list[dict], soft: list[dict] | None = None, *, lines=False) -> SimulationRequest:
    return SimulationRequest.model_validate({
        "magnets": magnets, "sensors": sensors, "soft_bodies": soft or [],
        "plane": "xy", "plane_offset": 0, "span": 28, "resolution": 13,
        "field_lines": lines, "vector_plane": True, "material_quality": "preview",
        "request_context": {"purpose": "benchmark"},
    })


def benchmark_requests() -> dict[str, SimulationRequest]:
    fixtures: dict[str, SimulationRequest] = {
        "default": request([magnet(0), magnet(1)], [sensor(0)]),
        "eight_magnets": request([magnet(i) for i in range(8)], [sensor(0)]),
        "twenty_five_sensors": request([magnet(0), magnet(1)], [sensor(i) for i in range(25)]),
        "one_soft_plate": request([magnet(0)], [sensor(0)], [soft_plate(0)]),
        "four_soft_plates": request([magnet(0)], [sensor(0)], [soft_plate(i) for i in range(4)]),
    }
    for path in sorted((ROOT / "examples").glob("ti-*.json")):
        project = json.loads(path.read_text(encoding="utf-8"))
        view = project.get("view", {})
        fixtures[f"reference_{path.stem}"] = SimulationRequest.model_validate({
            "magnets": project.get("magnets", []), "sensors": project.get("sensors", []),
            "soft_bodies": project.get("softBodies", []), "plane": view.get("plane", "xy"),
            "plane_offset": view.get("planeOffset", 0), "span": 28, "resolution": 13,
            "field_lines": False, "material_quality": "preview",
            "request_context": {"purpose": "benchmark"},
        })
    return fixtures


def percentile95(values: list[float]) -> float:
    return sorted(values)[max(0, int(len(values) * 0.95 + 0.999) - 1)]


def measure(name: str, fixture: SimulationRequest, samples: int = 5) -> dict:
    simulate(fixture)
    times: list[float] = []
    cpu: list[float] = []
    sizes: list[int] = []
    latest = None
    for _ in range(samples):
        started = perf_counter(); cpu_started = process_time()
        latest = simulate(fixture)
        cpu.append((process_time() - cpu_started) * 1000)
        times.append((perf_counter() - started) * 1000)
        sizes.append(len(json.dumps(latest, separators=(",", ":")).encode()))
    return {
        "name": name, "warm_median_ms": median(times), "warm_p95_ms": percentile95(times),
        "cpu_median_ms": median(cpu), "response_bytes_median": median(sizes),
        "working_set_mb": working_set_mb(), "stages_ms": latest["diagnostics"]["stages_ms"],
    }


def motion(lines: bool) -> dict:
    base = request([magnet(0), magnet(1)], [sensor(0)], lines=lines)
    started = perf_counter(); cpu_started = process_time(); sizes = 0
    for frame in range(20):
        frame_request = base.model_copy(deep=True)
        frame_request.magnets[0].position[0] += frame * 1.5 / 19
        result = simulate(frame_request)
        sizes += len(json.dumps(result, separators=(",", ":")).encode())
    return {
        "frames": 20, "field_lines": lines, "wall_ms": (perf_counter() - started) * 1000,
        "cpu_ms": (process_time() - cpu_started) * 1000, "response_bytes": sizes,
        "working_set_mb": working_set_mb(),
    }


def cache_stress() -> dict:
    clear_material_cache()
    # Populate the bounded cache and let NumPy/SciPy establish their allocator
    # high-water marks before measuring retained growth. The acceptance gate is
    # explicitly "after cache warm-up", not process-cold allocation cost.
    for index in range(40):
        plate = soft_plate(0)
        plate["position"] = [index * 0.07, 0, 4]
        simulate(request([magnet(0)], [sensor(0)], [plate]))
    gc.collect()
    warmed_working_set = working_set_mb()

    samples: list[float] = []
    for index in range(100):
        plate = soft_plate(0)
        plate["position"] = [(index + 40) * 0.07, 0, 4]
        simulate(request([magnet(0)], [sensor(0)], [plate]))
        gc.collect()
        current = working_set_mb()
        if current is not None: samples.append(current)
    final = samples[-20:]
    return {
        "warmup_solves": 40,
        "solves": 100,
        "cache": material_cache_stats(),
        "working_set_after_warmup_mb": warmed_working_set,
        "working_set_start_mb": samples[0] if samples else None,
        "working_set_end_mb": samples[-1] if samples else None,
        "final_twenty_range_mb": max(final) - min(final) if final else None,
        "final_twenty_growth_mb": final[-1] - final[0] if final else None,
    }


def command_version(command: list[str]) -> str:
    try: return subprocess.check_output(command, text=True, stderr=subprocess.STDOUT).strip()
    except Exception as error: return f"unavailable: {error}"


def main() -> None:
    clear_material_cache(); clear_field_line_cache()
    output = {
        "recorded_at": datetime.now(timezone.utc).isoformat(),
        "environment": {
            "platform": platform.platform(), "processor": platform.processor(),
            "python": platform.python_version(), "node": command_version(["npx.cmd", "-y", "node@22", "--version"]),
            "magpylib": magpylib.__version__, "magpylib_material_response": material_response_version,
        },
        "fixtures": [measure(name, fixture) for name, fixture in benchmark_requests().items()],
        "motion": [motion(False), motion(True)],
        "cache_stress": cache_stress(),
    }
    destination = ROOT / "performance" / "latest-backend-profile.json"
    destination.write_text(json.dumps(output, indent=2), encoding="utf-8")
    print(destination)


if __name__ == "__main__":
    main()
