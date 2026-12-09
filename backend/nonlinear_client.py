"""CPU worker bridge without importing NGSolve into the live Magpylib-5 API."""
from __future__ import annotations

import atexit
import json
import os
from pathlib import Path
from queue import Empty, Queue
import subprocess
from threading import Lock, Thread
from time import monotonic
from uuid import uuid4

import magpylib as magpy
import numpy as np

from backend.material_solver import MaterialSceneSolution, MaterialSolveCancelled

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = "FLUXLAB_FEM_RPC "


def nonlinear_enabled():
    return os.environ.get("FLUXLAB_NONLINEAR_CPU", "0") == "1"


class NonlinearWorkerError(RuntimeError):
    pass


class CpuWorkerClient:
    def __init__(self, python=None):
        self.python = Path(python or os.environ.get("FLUXLAB_NONLINEAR_PYTHON", str(ROOT/".venv-material-validation/Scripts/python.exe")))
        self.process = None
        self.lock = Lock()
        # A public simulation owns its private FEM states until all sensor,
        # plane and line sampling is finished, not just until solve() returns.
        self.scene_lock = Lock()
        self.messages = Queue()
        self.last_progress = None
        self.log = None

    def _read(self, process, messages):
        for line in process.stdout:
            start = line.find(PROTOCOL)
            if start >= 0:
                try:
                    messages.put(json.loads(line[start+len(PROTOCOL):]))
                except ValueError:
                    messages.put({"error": "Malformed CPU worker response"})
        messages.put({"error": f"CPU FEM worker exited ({process.poll()})"})

    def start(self):
        if self.process is not None and self.process.poll() is None:
            return
        if not self.python.is_file():
            raise NonlinearWorkerError("Optional CPU FEM Python runtime is missing; the standard permanent-magnet solver is unchanged")
        self.messages = Queue()
        (ROOT/".tmp").mkdir(exist_ok=True)
        if self.log is not None:
            self.log.close()
        self.log = (ROOT/".tmp/nonlinear-worker.log").open("a", encoding="utf-8")
        env = {**os.environ, "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1", "PYTHONUNBUFFERED": "1"}
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        self.process = subprocess.Popen([str(self.python), "-u", "-m", "backend.nonlinear_worker"], cwd=ROOT,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.log, text=True, encoding="utf-8",
            env=env, creationflags=flags)
        Thread(target=self._read, args=(self.process, self.messages), daemon=True).start()
        try:
            ready = self.messages.get(timeout=30)
        except Empty as error:
            raise NonlinearWorkerError("CPU FEM worker startup timed out; see .tmp/nonlinear-worker.log") from error
        if not ready.get("ready") or not ready.get("cpu_only"):
            raise NonlinearWorkerError(ready.get("error", "Invalid CPU FEM startup response"))

    def _send(self, value):
        try:
            self.process.stdin.write(json.dumps(value, allow_nan=False, separators=(",", ":"))+"\n")
            self.process.stdin.flush()
        except (OSError, ValueError) as error:
            raise NonlinearWorkerError("CPU FEM worker pipe closed; the last successful field is retained") from error

    def call(self, method, *, should_cancel=None, **payload):
        while not self.lock.acquire(timeout=.1):
            if should_cancel and should_cancel():
                raise MaterialSolveCancelled("Obsolete request was removed before CPU FEM")
        try:
            if should_cancel and should_cancel():
                raise MaterialSolveCancelled("Obsolete request was removed before CPU FEM")
            self.start()
            request_id = uuid4().hex
            self.last_progress = {"request_id": request_id, "stage": method, "started": monotonic()}
            self._send({"id": request_id, "method": method, **payload})
            cancelled = False
            while True:
                if not cancelled and should_cancel and should_cancel():
                    self._send({"method": "cancel", "cancel_id": request_id})
                    cancelled = True
                try:
                    message = self.messages.get(timeout=.1)
                except Empty:
                    if self.process.poll() is not None:
                        raise NonlinearWorkerError("CPU FEM worker stopped; see .tmp/nonlinear-worker.log")
                    continue
                if message.get("id") not in (request_id, None):
                    continue
                if "progress" in message:
                    self.last_progress = {**self.last_progress, **message["progress"]}
                    continue
                if cancelled or "obsolete_simulation_request" in message.get("error", ""):
                    raise MaterialSolveCancelled("CPU FEM request cancelled between numerical iterations")
                if "error" in message:
                    raise NonlinearWorkerError(message["error"])
                if "result" in message:
                    return message["result"]
        finally:
            self.lock.release()

    def close(self):
        # Only this private child is owned here. Never stop another API, browser,
        # application, or an unrelated native solver.
        if self.process is not None and self.process.poll() is None:
            try:
                self.process.stdin.close()
            except OSError:
                pass
        if self.log is not None:
            self.log.close()


cpu_worker = CpuWorkerClient()
atexit.register(cpu_worker.close)


def solve_cpu_materials(scene, should_cancel=None):
    result = cpu_worker.call("solve", scene=scene, should_cancel=should_cancel)
    key = result["key"]

    def field_func(field, observers):
        if field != "B":
            return None
        values = cpu_worker.call("sample", key=key, points=np.asarray(observers, dtype=float).reshape(-1, 3).tolist(),
            should_cancel=should_cancel)
        return np.asarray(values["field"], dtype=float)

    # The worker returns the COMPLETE scene field; do not add permanent sources
    # a second time. Observer coordinates/fields here are strictly SI.
    source = magpy.misc.CustomSource(field_func=field_func)
    return MaterialSceneSolution((source,), tuple(result["bodies"]), result["solver"], result.get("motion_load"))
