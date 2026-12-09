"""Normalize project poses with the real API schema in the Magpylib-5 env."""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
from verify_motion_scene_hashes import frame_request

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("project",type=Path)
    p.add_argument("transforms",type=Path)
    p.add_argument("output",type=Path)
    args=p.parse_args()
    raw=args.project.read_bytes()
    frames=json.loads(args.transforms.read_text())
    assert frames["projectSha256"] == sha256(raw).hexdigest()
    project=json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
    result={"projectSha256":frames["projectSha256"],"scenes":{
        f"{quality}-{row['frame']}":frame_request(project,row["transforms"],quality)
        for quality in ("preview","refined") for row in frames["frames"]}}
    with args.output.open("x",encoding="utf-8") as output:
        json.dump(result,output,separators=(",",":"),allow_nan=False)
    print(json.dumps({"output":str(args.output),"scenes":len(result["scenes"])}))
