"""Small local streamable-HTTP MCP client for user-requested Fusion CAD work.

Uses one scoped session per invocation. Never retries a mutation automatically.
Fusion scripts are checked-in files and their hashes are recorded in outputs.
"""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:27182/mcp")
    parser.add_argument("--tool", default="fusion_mcp_execute")
    parser.add_argument("--arguments", default="{}")
    parser.add_argument("--script", type=Path)
    parser.add_argument("--read-only", action="store_true")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    headers = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
    serial = 0

    def rpc(method, params=None, notification=False):
        nonlocal serial
        serial += 1
        payload = {"jsonrpc": "2.0", "method": method}
        if not notification:
            payload["id"] = serial
        if params is not None:
            payload["params"] = params
        with urlopen(Request(args.url, data=json.dumps(payload).encode(), headers=headers), timeout=120) as response:
            session = response.headers.get("MCP-Session-Id")
            if session:
                headers["MCP-Session-Id"] = session
            body = response.read().decode()
            if not body:
                return None
            if response.headers.get("Content-Type", "").startswith("text/event-stream"):
                messages = [json.loads(line[5:].strip()) for line in body.splitlines() if line.startswith("data:")]
                result = next(item for item in messages if item.get("id") == serial)
            else:
                result = json.loads(body)
            if "error" in result:
                raise RuntimeError(json.dumps(result["error"]))
            return result["result"]

    arguments = json.loads(args.arguments)
    script_hash = None
    if args.script:
        script = args.script.read_text(encoding="utf-8")
        script_hash = sha256(script.encode()).hexdigest()
        arguments = {"featureType": "script", "object": {"script": script, "readOnly": args.read_only}}
    try:
        rpc("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "FluxLab CAD bridge", "version": "1.0.0"}})
        headers["MCP-Protocol-Version"] = "2025-03-26"
        rpc("notifications/initialized", notification=True)
        result = rpc("tools/call", {"name": args.tool, "arguments": arguments})
        record = {"tool": args.tool, "scriptSha256": script_hash, "readOnly": args.read_only if args.script else None, "result": result}
        rendered = json.dumps(record, indent=2, ensure_ascii=False)
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(rendered, encoding="utf-8")
        if not args.quiet:
            print(rendered)
        elif args.output:
            print(args.output)
        failed = bool(result.get("isError"))
        for content in result.get("content", []):
            if content.get("type") != "text":
                continue
            try:
                inner = json.loads(content.get("text", ""))
            except json.JSONDecodeError:
                continue
            if isinstance(inner, dict) and (inner.get("success") is False or "error" in inner):
                failed = True
        if failed:
            raise RuntimeError("Fusion returned a tool error; see the recorded response. No automatic mutation retry was attempted.")
    finally:
        if "MCP-Session-Id" in headers:
            try:
                with urlopen(Request(args.url, headers=headers, method="DELETE"), timeout=10):
                    pass
            except HTTPError as error:
                if error.code not in (404, 405):
                    raise


if __name__ == "__main__":
    main()
