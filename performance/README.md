# FluxLab desktop performance fixtures

`desktop-baseline.json` is the immutable pre-optimization reference captured on the target Windows desktop. `backend_profile.py` exercises the default scene, eight magnets, 25 sensors, one and four soft plates, all four TI reference project files, and 20-frame motion both with and without lines. It records warm median, p95, response size, CPU time, working set, and backend stage timings.

Run from the repository root with:

```powershell
.\.venv\Scripts\python.exe performance\backend_profile.py
```

The script writes `latest-backend-profile.json`. Browser GPU measurements use the test-only `?fluxlabPerf=1` URL; `window.__fluxlabViewportDiagnostics()` then reports renderer memory, calls, primitive counts, and shader-program count. The hook does not exist in normal sessions and is never serialized into projects.
