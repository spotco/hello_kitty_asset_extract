from __future__ import annotations

import csv
import json
import re
import struct
import time
import warnings
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
GAME_ROOT = Path(r"C:\Program Files (x86)\Steam\steamapps\common\Hello Kitty Island Adventure")
BUNDLES_ROOT = GAME_ROOT / "Hello Kitty_Data" / "StreamingAssets" / "aa" / "StandaloneWindows64"
UNITY_VERSION = "6000.0.78f1"
REPORTS = ROOT / "reports"
EXTRACTED = ROOT / "extracted"
CAB_INDEX_PATH = REPORTS / "cab_index.json"


def load_unitypy():
    try:
        import UnityPy  # type: ignore

        warnings.filterwarnings("ignore")
        UnityPy.config.FALLBACK_UNITY_VERSION = UNITY_VERSION
        return UnityPy
    except ImportError as exc:
        raise SystemExit("UnityPy not installed. Run: pip install UnityPy") from exc


def safe_name(text: str) -> str:
    text = re.sub(r"[^A-Za-z0-9._-]+", "_", text)
    return text.strip("._") or "unnamed"


def write_csv(path: Path, rows: list[dict], fieldnames: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def iter_bundles():
    """Yield all Unity bundle file paths in BUNDLES_ROOT (supports both Unity 6 extensionless and legacy .bundle files)."""
    if not BUNDLES_ROOT.is_dir():
        return
    for path in sorted(BUNDLES_ROOT.iterdir()):
        if not path.is_file():
            continue
        if path.suffix in {".terrain_meshes", ".json", ".txt", ".hash", ".bin"}:
            continue
        yield path


def resolve_bundle_path(bundle_name: str) -> Path:
    normalized = bundle_name.strip()
    candidates = [
        BUNDLES_ROOT / normalized,
        BUNDLES_ROOT / f"{normalized}.bundle",
    ]
    if normalized.lower().endswith(".bundle"):
        candidates.append(BUNDLES_ROOT / normalized[:-7])
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(f"Bundle not found: {bundle_name} (under {BUNDLES_ROOT})")


def read_unityfs_cabs(path: Path) -> list[str]:
    """Read only the UnityFS header + directory table to list internal CAB names without decompressing asset blocks."""
    import lz4.block  # type: ignore

    with path.open("rb") as handle:
        data = handle.read(4096)
        if not data.startswith(b"UnityFS\x00"):
            return []
        pos = 8
        version = struct.unpack_from(">I", data, pos)[0]
        pos += 4
        pos = data.index(b"\x00", pos) + 1  # unity_version
        pos = data.index(b"\x00", pos) + 1  # unity_revision
        size, csize, ucsize, flags = struct.unpack_from(">QIII", data, pos)
        pos += 20
        if version >= 7:
            pos = (pos + 15) & ~15
        if csize == 0 or ucsize == 0 or csize > 32_000_000 or ucsize > 64_000_000:
            return []
        if flags & 0x80:
            handle.seek(size - csize)
            comp = handle.read(csize)
        else:
            if pos + csize > len(data):
                handle.seek(pos)
                comp = handle.read(csize)
            else:
                comp = data[pos : pos + csize]

    ctype = flags & 0x3F
    if ctype == 0:
        info = comp
    elif ctype in (2, 3):
        info = lz4.block.decompress(comp, uncompressed_size=ucsize)
    else:
        return []

    ipos = 16  # uncompressedDataHash
    block_count = struct.unpack_from(">I", info, ipos)[0]
    ipos += 4 + block_count * 10
    node_count = struct.unpack_from(">I", info, ipos)[0]
    ipos += 4
    cabs: list[str] = []
    for _ in range(node_count):
        ipos += 20  # offset(8), size(8), flags(4)
        end = info.index(b"\x00", ipos)
        name = info[ipos:end].decode("utf-8", "ignore")
        if name and not name.endswith(".resS") and not name.endswith(".resource"):
            cabs.append(name)
        ipos = end + 1
    return cabs


def load_or_build_cab_index(cache_path: Path | None = None, *, rebuild: bool = False) -> dict[str, str]:
    """Return a mapping of internal Unity CAB name -> bundle filename under BUNDLES_ROOT."""
    target = cache_path or CAB_INDEX_PATH
    if not rebuild and target.is_file():
        try:
            payload = json.loads(target.read_text(encoding="utf-8"))
            if isinstance(payload, dict) and payload.get("bundles_root") == str(BUNDLES_ROOT) and isinstance(payload.get("cabs"), dict):
                return payload["cabs"]
        except Exception:
            pass

    if not BUNDLES_ROOT.is_dir():
        raise SystemExit(f"Bundles directory not found: {BUNDLES_ROOT}")

    t0 = time.monotonic()
    bundles = list(iter_bundles())
    cabs: dict[str, str] = {}
    for path in bundles:
        try:
            for cab in read_unityfs_cabs(path):
                cabs[cab] = path.name
        except Exception:
            continue
    elapsed = time.monotonic() - t0
    print(f"Built CAB index for {len(bundles)} bundles ({len(cabs)} CABs) in {elapsed:.2f}s -> {target}")
    write_json(
        target,
        {
            "bundles_root": str(BUNDLES_ROOT),
            "unity_version": UNITY_VERSION,
            "bundle_count": len(bundles),
            "cab_count": len(cabs),
            "cabs": cabs,
        },
    )
    return cabs


def load_inventory_index(path: Path | None = None, *, object_types: set[str] | None = None) -> dict[int, list[dict[str, str]]]:
    inventory_path = path or (REPORTS / "bundle_inventory.csv")
    if not inventory_path.is_file():
        return {}

    index: dict[int, list[dict[str, str]]] = {}
    with inventory_path.open("r", newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            object_type = (row.get("object_type") or "").strip()
            if object_types and object_type not in object_types:
                continue
            try:
                path_id = int((row.get("path_id") or "0").strip() or "0")
            except ValueError:
                continue
            index.setdefault(path_id, []).append(
                {
                    "bundle_hash": (row.get("bundle_hash") or "").strip(),
                    "object_type": object_type,
                    "object_name": (row.get("object_name") or "").strip(),
                    "path_id": str(path_id),
                }
            )
    return index


def pptr_path_id(pptr: Any) -> int:
    try:
        return int(getattr(pptr, "m_PathID", 0) or 0)
    except Exception:
        return 0


def pptr_file_id(pptr: Any) -> int:
    try:
        return int(getattr(pptr, "m_FileID", 0) or 0)
    except Exception:
        return 0


class BundleResolver:
    """Resolves Unity PPtrs across bundles using exact SerializedFile.externals -> CAB index lookup."""

    def __init__(self, UnityPy: Any, cab_index: dict[str, str] | None = None, inventory_path: Path | None = None):
        self.UnityPy = UnityPy
        self.cab_index = cab_index if cab_index is not None else load_or_build_cab_index()
        self.inventory_index = load_inventory_index(inventory_path) if inventory_path and inventory_path.is_file() else {}
        self.env_cache: dict[str, Any] = {}
        self.object_index_cache: dict[str, dict[int, Any]] = {}
        self.object_data_cache: dict[tuple[str, int], Any | None] = {}

    def load_bundle(self, bundle_name: str):
        env = self.env_cache.get(bundle_name)
        if env is not None:
            return env
        bundle_path = resolve_bundle_path(bundle_name)
        env = self.UnityPy.load(str(bundle_path))
        self.env_cache[bundle_name] = env
        return env

    def bundle_objects(self, bundle_name: str) -> dict[int, Any]:
        objects = self.object_index_cache.get(bundle_name)
        if objects is not None:
            return objects
        env = self.load_bundle(bundle_name)
        objects = {obj.path_id: obj for obj in env.objects}
        self.object_index_cache[bundle_name] = objects
        return objects

    def get_object_from_bundle(self, bundle_name: str, path_id: int) -> Any | None:
        return self.bundle_objects(bundle_name).get(path_id)

    def read_object_from_bundle(self, bundle_name: str, path_id: int) -> Any | None:
        cache_key = (bundle_name, path_id)
        if cache_key in self.object_data_cache:
            return self.object_data_cache[cache_key]
        obj = self.get_object_from_bundle(bundle_name, path_id)
        if obj is None:
            self.object_data_cache[cache_key] = None
            return None
        try:
            data = obj.read()
        except Exception:
            data = None
        self.object_data_cache[cache_key] = data
        return data

    def resolve_external_bundle_name(self, pptr: Any) -> str | None:
        file_id = pptr_file_id(pptr)
        if file_id <= 0:
            return None
        assets_file = getattr(pptr, "assetsfile", None) or getattr(pptr, "assets_file", None)
        externals = getattr(assets_file, "externals", None) if assets_file is not None else None
        if not externals or file_id > len(externals):
            return None
        ext_path = getattr(externals[file_id - 1], "path", "") or ""
        cab = ext_path.rsplit("/", 1)[-1]
        return self.cab_index.get(cab)

    def read_pptr(self, pptr: Any, expected_types: set[str] | None = None) -> Any | None:
        path_id = pptr_path_id(pptr)
        if not path_id:
            return None

        file_id = pptr_file_id(pptr)
        if file_id == 0:
            try:
                return pptr.read()
            except Exception:
                return None

        bundle_name = self.resolve_external_bundle_name(pptr)
        if bundle_name:
            obj = self.get_object_from_bundle(bundle_name, path_id)
            if obj is not None and (not expected_types or obj.type.name in expected_types):
                data = self.read_object_from_bundle(bundle_name, path_id)
                if data is not None:
                    return data

        # Fallback to inventory CSV if provided
        for candidate in self.inventory_index.get(path_id, []):
            if expected_types and candidate["object_type"] not in expected_types:
                continue
            try:
                data = self.read_object_from_bundle(candidate["bundle_hash"], path_id)
                if data is not None:
                    return data
            except Exception:
                continue

        try:
            return pptr.read()
        except Exception:
            return None
