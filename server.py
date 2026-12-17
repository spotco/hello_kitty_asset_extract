#!/usr/bin/env python3
from __future__ import annotations

import http.server
import json
import os
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path

PORT = int(os.environ.get("PORT", "5173"))
ROOT = Path(__file__).parent.resolve()
INDEX_PATH = ROOT / "extracted" / "characters" / "index.json"
PROPS_INDEX_PATH = ROOT / "extracted" / "props" / "index.json"
ENV_CATALOG_PATH = ROOT / "reports" / "env_asset_catalog.json"
OUTFITS_PATH = ROOT / "reports" / "npc_outfits.json"

sys.path.insert(0, str(ROOT / "scripts"))
try:
    from character_catalog import CHARACTER_CATALOG
except Exception:
    CHARACTER_CATALOG = {}


def load_npc_outfits_map() -> dict[str, list[dict]]:
    try:
        payload = json.loads(OUTFITS_PATH.read_text(encoding="utf-8"))
        outfits = payload.get("outfits", {})
        if isinstance(outfits, dict):
            return outfits
    except Exception:
        pass
    return {}


def build_characters_payload(raw_index: dict) -> dict:
    raw_entries = raw_index.get("characters", [])
    by_slug = {e.get("slug"): e for e in raw_entries if isinstance(e, dict) and e.get("slug")}
    by_key_outfit: dict[tuple[str, str], dict] = {}
    for entry in raw_entries:
        if not isinstance(entry, dict):
            continue
        key = entry.get("key") or entry.get("slug") or ""
        outfit = (entry.get("outfit") or "default").lower()
        if key:
            by_key_outfit[(key, outfit)] = entry

    npc_outfits = load_npc_outfits_map()

    # Group extracted entries into one clean row per base character, with all outfits attached!
    grouped_keys: list[str] = []
    seen_keys: set[str] = set()
    for entry in raw_entries:
        key = entry.get("key") or entry.get("slug") or ""
        if key and key not in seen_keys:
            seen_keys.add(key)
            grouped_keys.append(key)

    characters: list[dict] = []
    for key in grouped_keys:
        base_entry = by_key_outfit.get((key, "default")) or next(
            (e for e in raw_entries if (e.get("key") or e.get("slug")) == key),
            None,
        )
        if base_entry is None:
            continue

        spec = CHARACTER_CATALOG.get(key, {})
        base_name = spec.get("display_name") or base_entry.get("baseName") or base_entry.get("name") or key

        # Merge official NPC outfits with any extracted variants
        official = npc_outfits.get(key, [])
        outfits_payload: list[dict] = []
        seen_oids: set[str] = set()

        def append_outfit(oid: str, label: str, piece_count: int = 0) -> None:
            if oid in seen_oids:
                return
            seen_oids.add(oid)
            slug = key if oid == "default" else f"{key}__{oid}"
            ex = by_key_outfit.get((key, oid)) or by_slug.get(slug)
            glb_file = ROOT / "extracted" / "characters" / slug / "character.glb"
            is_extracted = bool(ex is not None and glb_file.is_file())
            outfits_payload.append(
                {
                    "id": oid,
                    "label": label,
                    "slug": slug,
                    "extracted": is_extracted,
                    "pieceCount": piece_count,
                    "glb": ex["glb"] if is_extracted else f"/extracted/characters/{slug}/character.glb",
                    "triangleCount": ex.get("triangleCount") if is_extracted else None,
                    "textureCount": ex.get("textureCount") if is_extracted else None,
                    "boneCount": ex.get("boneCount") if is_extracted else None,
                    "sizeKB": ex.get("sizeKB") if is_extracted else None,
                    "emotes": ex.get("emotes", []) if is_extracted else [],
                    "animationCount": ex.get("animationCount") if is_extracted else None,
                }
            )

        # Always guarantee 'default' is first
        default_official = next((o for o in official if o.get("id") == "default"), None)
        append_outfit("default", "Default", len(default_official.get("pieces", [])) if default_official else 0)
        for o in official:
            oid = o.get("id")
            if oid and oid != "default":
                append_outfit(oid, o.get("label") or oid, len(o.get("pieces", [])))

        # Include any extra extracted outfits not in official list
        for (ek, eo), ex in by_key_outfit.items():
            if ek == key and eo not in seen_oids:
                append_outfit(eo, ex.get("outfitLabel") or eo)

        extracted_outfit_count = sum(1 for o in outfits_payload if o["extracted"])
        characters.append(
            {
                **base_entry,
                "name": base_name,
                "key": key,
                "slug": base_entry.get("slug", key),
                "outfits": outfits_payload,
                "outfitCount": len(outfits_payload),
                "extractedOutfitCount": extracted_outfit_count,
            }
        )

    characters.sort(key=lambda c: c.get("name", "").lower())

    catalog = [
        {
            "key": key,
            "name": spec["display_name"],
            "style": spec["style"],
            "outfitCount": len(npc_outfits.get(key, [])),
        }
        for key, spec in sorted(CHARACTER_CATALOG.items(), key=lambda kv: kv[1]["display_name"].lower())
    ]

    return {"characters": characters, "catalog": catalog}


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
            self.send_json(200, build_characters_payload(self.read_index()))
            return
        if parsed.path == "/api/props":
            self.send_json(200, self.read_props_index())
            return
        if parsed.path == "/api/catalog":
            self.handle_catalog_get(parsed)
            return
        super().do_GET()

    def handle_catalog_get(self, parsed):
        try:
            from asset_catalog import load_catalog, search_catalog
            payload = load_catalog()
            params = urllib.parse.parse_qs(parsed.query)
            q = (params.get("q") or [""])[0]
            cat = (params.get("category") or [""])[0]
            tag = (params.get("tag") or [""])[0]
            ext_only = (params.get("extracted") or [""])[0] in ("1", "true", "yes")
            limit = min(500, max(1, int((params.get("limit") or ["60"])[0] or 60)))
            matches = search_catalog(payload, query=q, category=cat, tag=tag, extracted_only=ext_only, limit=limit)
            self.send_json(
                200,
                {
                    "totalAssets": payload.get("totalAssets", 0),
                    "extractedCount": payload.get("extractedCount", 0),
                    "categoryCounts": payload.get("categoryCounts", {}),
                    "count": len(matches),
                    "assets": matches,
                },
            )
        except Exception as exc:
            self.send_json(500, {"error": str(exc)})

    def do_POST(self):
        parsed = urllib.parse.parse_qs if False else urllib.parse.urlparse(self.path)
        if parsed.path == "/api/extract_prop":
            params = urllib.parse.parse_qs(parsed.query)
            target = ((params.get("target") or [None])[0] or "").strip()
            if not target or not re.fullmatch(r"[A-Za-z0-9_\-]+", target):
                self.send_error(400, "Invalid or missing target parameter")
                return
            cmd = [sys.executable, "scripts/asset_catalog.py", "extract", target]
            proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8")
            logs = ["$ " + " ".join(cmd[1:])]
            if proc.stdout:
                logs.extend(line for line in proc.stdout.splitlines() if line.strip())
            if proc.stderr:
                logs.extend(line for line in proc.stderr.splitlines() if line.strip())
            self.send_json(200 if proc.returncode == 0 else 500, {"ok": proc.returncode == 0, "target": target, "log": logs})
            return
        if parsed.path != "/api/extract":
            self.send_error(404)
            return

        params = urllib.parse.parse_qs(parsed.query)
        character_name = (params.get("name") or [None])[0]
        outfit = ((params.get("outfit") or ["default"])[0] or "default").strip().lower()
        if not character_name or not re.fullmatch(r"[A-Za-z0-9_\- ]+", character_name):
            self.send_error(400, "Invalid or missing name parameter")
            return
        if not re.fullmatch(r"[a-z0-9_\-]+", outfit):
            self.send_error(400, "Invalid outfit parameter")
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
                    "outfit": outfit,
                    "log": logs,
                },
            )
            return

        payload = build_characters_payload(self.read_index())
        self.send_json(
            200,
            {
                "ok": True,
                "name": character_name,
                "outfit": outfit,
                "log": logs,
                "characters": payload["characters"],
            },
        )

    def read_index(self) -> dict:
        try:
            return json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {"characters": []}

    def read_props_index(self) -> dict:
        try:
            return json.loads(PROPS_INDEX_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {"props": []}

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
