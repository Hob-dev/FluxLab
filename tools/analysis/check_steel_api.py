"""Read-only current-project smoke test against an isolated updated API instance."""
import gzip
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen

from periphery_linear_mesh_probe import request_for, ROOT


if __name__ == "__main__":
    project = json.loads(gzip.decompress(Path(sys.argv[1]).read_bytes()))
    steel = next(b for b in project["cadAssemblies"][0]["bodies"] if b["name"] == "Steel")
    payload = request_for(project, steel["physicsMeshes"]["refined"], 1).model_dump()
    request = Request("http://127.0.0.1:8002/api/simulate", json.dumps(payload).encode(), {"Content-Type": "application/json"})
    with urlopen(request, timeout=120) as response:
        result = json.load(response)
    assert result["soft_material_results"][0]["mesh_volume_check"] == "fail"
    assert result["soft_material_results"][0]["convergence_status"] == "not_checked"
    assert any("physics-mesh volume" in warning for warning in result["material_solver"]["warnings"])
    (ROOT / "outputs/periphery-updated-api-smoke.json").write_text(json.dumps(result, indent=2))
    print(json.dumps({"materials": result["soft_material_results"], "solver": result["material_solver"]}, indent=2))
