#!/usr/bin/env python3
from __future__ import annotations

import http.server
import json
import subprocess
import sys
import urllib.parse
from pathlib import Path

PORT = 5173
ROOT = Path(__file__).parent.resolve()
INDEX_PATH = ROOT / "extracted" / "characters" / "index.json"

sys.path.insert(0, str(ROOT / "scripts"))
try:
    from character_catalog import CHARACTER_CATALOG
except Exception:
    CHARACTER_CATALOG = {}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/") or parsed.path.startswith("/extracted/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/":
            self.send_response(302)
            self.send_header("Location", "/web_character_viewer/")
            self.end_headers()
            return
        if parsed.path == "/api/characters":
            payload = self.read_index()
            payload["catalog"] = [
                {
                    "key": key,
                    "name": spec["display_name"],
                    "style": spec["style"],
                    "hasMagical": "prefab_bundle" in spec and "MagicalGirl" in spec.get("exclude_go_substrings", []),
                }
                for key, spec in sorted(CHARACTER_CATALOG.items(), key=lambda kv: kv[1]["display_name"].lower())
            ]
            self.send_json(200, payload)
            return
        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/api/extract":
            self.send_error(404)
            return

        params = urllib.parse.parse_qs(parsed.query)
        character_name = (params.get("name") or [None])[0]
        outfit = (params.get("outfit") or ["default"])[0]
        if outfit not in ("default", "magical"):
            outfit = "default"
        if not character_name:
            self.send_error(400, "Missing name parameter")
            return

        cmd = [
            sys.executable,
            "scripts/extract_character_glb.py",
            "--name",
            character_name,
            "--outfit",
            outfit,
        ]
        logs = ["$ " + " ".join(cmd[1:])]
        proc = subprocess.run(
            cmd,
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        if proc.stdout:
            logs.extend(line for line in proc.stdout.splitlines() if line.strip())
        if proc.stderr:
            logs.extend(line for line in proc.stderr.splitlines() if line.strip())
        if proc.returncode != 0:
            self.send_json(
                500,
                {
                    "ok": False,
                    "returncode": proc.returncode,
                    "name": character_name,
                    "log": logs,
                },
            )
            return

        self.send_json(
            200,
            {
                "ok": True,
                "name": character_name,
                "outfit": outfit,
                "log": logs,
                "characters": self.read_index().get("characters", []),
            },
        )

    def read_index(self) -> dict:
        try:
            return json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {"characters": []}

    def send_json(self, status: int, payload: dict):
        data = json.dumps(payload, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        try:
            path = str(args[0]).split()[1] if args else ""
            if path.startswith("/api/") or not path.startswith("/extracted/"):
                super().log_message(fmt, *args)
        except Exception:
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    server = Server(("", PORT), Handler)
    print(f"Serving on http://localhost:{PORT}/  -  Ctrl+C to stop", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
