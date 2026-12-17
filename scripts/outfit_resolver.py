from __future__ import annotations

import json
import re
import struct
import time
from pathlib import Path
from typing import Any

from anim_decoder import unity_euler_deg_to_quat
from character_catalog import CHARACTER_CATALOG
from common import BUNDLES_ROOT, REPORTS, BundleResolver, load_unitypy, write_json

OUTFITS_CACHE_PATH = REPORTS / "npc_outfits.json"
OUTFITS_SCHEMA_VERSION = 2

# Map our catalog character keys -> exact NpcDefinitionAsset m_Name in `definitions`.
CHARACTER_NPC_DEFS: dict[str, str] = {
    "cinnamoroll": "npc_cinnamoroll.NpcDefinitionAsset",
    "hellokitty": "npc_kitty.NpcDefinitionAsset",
    "mymelody": "npc_mymelody.NpcDefinitionAsset",
    "kuromi": "npc_kuromi.NpcDefinitionAsset",
    "chococat": "npc_chococat.NpcDefinitionAsset",
    "pompompurin": "npc_pompom.NpcDefinitionAsset",
    "keroppi": "npc_keroppi.NpcDefinitionAsset",
    "pochacco": "npc_pochacco.NpcDefinitionAsset",
    "tuxedosam": "npc_tuxedosam.NpcDefinitionAsset",
    "hangyodon": "npc_hangyodon.NpcDefinitionAsset",
    "pekkle": "npc_pekkle.NpcDefinitionAsset",
    "badtzmaru": "npc_badtz.NpcDefinitionAsset",
    "retsuko": "npc_retsuko.NpcDefinitionAsset",
    "kiki": "npc_kiki.NpcDefinitionAsset",
    "lala": "npc_lala.NpcDefinitionAsset",
    "tophat": "npc_tophat.NpcDefinitionAsset",
    "bigchallenges": "npc_bigchallenges.NpcDefinitionAsset",
    "cogimyun": "npc_cogimyun.NpcDefinitionAsset",
}

STYLE_ASSET_PREFIX: dict[str, str] = {
    "ministyle": "MiniStyle_",
    "basicstyle": "BasicStyle_",
    "chonkstyle": "ChonkStyle_",
    "badtzstyle": "BadtzStyle_",
    "aggretsukostyle": "AggretsukoStyle_",
    "tophatstyle": "TophatStyle_",
    "bigchallengesstyle": "BigChallengesStyle_",
}

NICE_OUTFIT_LABELS: dict[str, str] = {
    "default": "Default",
    "friendshipfestival": "Friendship Festival",
    "friendshipfestival_50s": "Friendship Festival (50s)",
    "jamjamboree": "Jam Jamboree",
    "jamjamboree_blueberry": "Jam Jamboree (Blueberry)",
    "jamjamboree_farmhouse": "Jam Jamboree (Farmhouse)",
    "spookycelebration_lolita": "Spooky Lolita",
    "spookycelebration_kuromified": "Spooky (Kuromified)",
    "hk50": "50th Anniversary",
    "giveandgathersweater": "Give & Gather Sweater",
    "giveandgather_gold": "Give & Gather (Gold)",
    "giveandgather_midwinter": "Give & Gather (Midwinter)",
    "happyhaven": "Happy Haven Days",
    "imaginationcelebration": "Imagination Armor",
    "sunshinecelebration": "Sunshine Celebration",
    "ww_magical": "Magical Girl",
    "chef": "Chef",
    "frilly": "Frilly Bows",
    "royal": "Royal Prince",
    "detective": "Detective",
    "hotcocoa": "Hot Cocoa",
    "cityfashion": "City Fashion",
    "lighttimejubilee_aurora": "Lighttime Jubilee (Aurora)",
    "monthofmeh_ziphoodie": "Month of Meh (Zip Hoodie)",
    "teagarden_dressoutfit": "Tea Garden (Dress)",
    "teagarden_suitoutfit": "Tea Garden (Suit)",
    "scificrew": "Sci-Fi Crew",
    "racingtracksuit": "Racing Tracksuit",
    "luckandlantern_lucky": "Luck & Lanterns (Lion)",
    "ccourt": "Crystal Court Fairy",
    "ccourt_wings": "Crystal Court Fairy + Wings",
}


def format_outfit_label(outfit_id: str) -> str:
    if outfit_id in NICE_OUTFIT_LABELS:
        return NICE_OUTFIT_LABELS[outfit_id]
    parts = [p for p in re.split(r"[_\-]+", outfit_id) if p]
    return " ".join(p.upper() if p in {"hk50", "ww", "ct", "cds"} else p.capitalize() for p in parts) or outfit_id


def infer_slot(piece_name: str, asset_name: str) -> str:
    combined = f"{piece_name} {asset_name}".lower()
    if "headaccessory" in combined or "headaccesory" in combined:
        return "headaccessory"
    if "faceaccessory" in combined:
        return "faceaccessory"
    if "bodyaccessory" in combined:
        return "bodyaccessory"
    if "fullbody" in combined:
        return "fullbody"
    if "shirt" in combined:
        return "shirt"
    if "pants" in combined:
        return "pants"
    return "other"


def parse_head_mount_table(env: Any, head_def_name: str | None = None) -> dict[str, Any]:
    """
    Parse ALL mount entries from a Unity HeadDefinition MonoBehaviour:
      - eye: {pos, rot, scale}
      - mouth: {pos, rot, scale}
      - head_default: {pos, rot, scale}
      - face_default: {pos, rot, scale}
      - accessory_mounts: dict[accessory_asset_name_lower, {pos, rot, scale, group, slot_id}]
    All pos/rot/scale are returned in Unity local space under jnt_head.
    """
    eye_labels = (b"EyeDefault", b"EyesDefault", b"EyeMeshSetDefault")
    mouth_labels = (b"MouthDefault", b"MouthMeshSetDefault")
    acc_start_labels = (b"HeadDefault", b"HeadAccessoryDefault", b"FaceDefault", b"FaceAccessoryDefault")

    go_names: dict[int, str] = {}
    if head_def_name:
        for obj in env.objects:
            if obj.type.name == "GameObject":
                try:
                    go_names[obj.path_id] = getattr(obj.read(), "m_Name", "") or ""
                except Exception:
                    pass

    target_bytes = head_def_name.encode("ascii") if head_def_name else None
    chosen_raw: bytes | None = None
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        raw = obj.get_raw_data()
        if head_def_name is not None:
            go_pid = struct.unpack_from("<q", raw, 4)[0] if len(raw) >= 12 else 0
            gname = go_names.get(go_pid, "")
            if gname != head_def_name and (target_bytes is None or target_bytes not in raw[:256]):
                continue
        if any(lbl in raw for lbl in acc_start_labels + eye_labels + mouth_labels):
            chosen_raw = raw
            break

    result: dict[str, Any] = {"accessory_mounts": {}}
    if chosen_raw is None:
        return result

    raw = chosen_raw
    # 1. Eye & Mouth mounts (stored in cm with X sign inverted vs jnt_head local space)
    for kind, labels, expected_bid in (("eye", eye_labels, 19), ("mouth", mouth_labels, 20)):
        for label in labels:
            idx = raw.find(label)
            if idx < 4:
                continue
            if struct.unpack_from("<I", raw, idx - 4)[0] != len(label):
                continue
            aligned = (idx + len(label) + 3) & ~3
            if aligned + 48 > len(raw):
                continue
            bid, _, _ = struct.unpack_from("<III", raw, aligned)
            if bid != expected_bid:
                continue
            px, py, pz, _, _, _, sx, sy, sz = struct.unpack_from("<9f", raw, aligned + 12)
            result[kind] = {
                "pos": [-px / 100.0, py / 100.0, pz / 100.0],
                "rot": [0.5, -0.5, 0.5, 0.5],
                "scale": [sx or 1.0, sy or 1.0, sz or 1.0],
            }
            break

    # 2. HeadDefault / HeadAccessoryDefault / FaceDefault / FaceAccessoryDefault + all per-accessory mount override groups!
    start_idx: int | None = None
    for lbl in acc_start_labels:
        pos = raw.find(lbl)
        if pos >= 4 and struct.unpack_from("<I", raw, pos - 4)[0] == len(lbl):
            if start_idx is None or pos < start_idx:
                start_idx = pos
    if start_idx is None:
        return result

    cur = start_idx - 4
    while cur + 16 < len(raw):
        slen = struct.unpack_from("<I", raw, cur)[0]
        if not (2 <= slen <= 64 and cur + 4 + slen <= len(raw)):
            break
        raw_s = raw[cur + 4 : cur + 4 + slen]
        if not all(32 <= b < 127 for b in raw_s):
            break
        gname = raw_s.decode("ascii")
        pos = (cur + 4 + slen + 3) & ~3
        if pos + 12 > len(raw):
            break
        slot_id, is_def, count = struct.unpack_from("<III", raw, pos)
        if slot_id > 40 or is_def > 1 or count > 500:
            break
        pos += 12
        overrides: list[str] = []
        ok = True
        for _ in range(count):
            if pos + 4 > len(raw):
                ok = False
                break
            olen = struct.unpack_from("<I", raw, pos)[0]
            if not (1 <= olen <= 128 and pos + 4 + olen <= len(raw)):
                ok = False
                break
            overrides.append(raw[pos + 4 : pos + 4 + olen].decode("ascii", "ignore").strip())
            pos = (pos + 4 + olen + 3) & ~3
        if not ok or pos + 36 > len(raw):
            break
        px, py, pz, rx, ry, rz, sx, sy, sz = struct.unpack_from("<9f", raw, pos)
        rot_q = list(unity_euler_deg_to_quat(rx, ry, rz))
        entry = {
            "group": gname,
            "slot_id": slot_id,
            "pos": [px, py, pz],
            "rot": rot_q,
            "rot_deg": [rx, ry, rz],
            "scale": [sx or 1.0, sy or 1.0, sz or 1.0],
        }
        if gname in ("HeadDefault", "HeadAccessoryDefault") or (slot_id == 6 and is_def == 1):
            result["head_default"] = entry
        elif gname in ("FaceDefault", "FaceAccessoryDefault") or (slot_id == 7 and is_def == 1):
            result["face_default"] = entry
        for ov in overrides:
            if ov:
                result["accessory_mounts"][ov.lower()] = entry
        # Also allow matching by group name (e.g. 'CinnamorollPrinceHat')
        result["accessory_mounts"][gname.lower()] = entry

        # Advance past 9 floats (36) + 6 floats (24) + GUID string + 12 bytes
        pos += 60
        if pos + 4 > len(raw):
            break
        glen = struct.unpack_from("<I", raw, pos)[0]
        if glen <= 64 and pos + 4 + glen <= len(raw):
            pos = (pos + 4 + glen + 3) & ~3
        pos += 12
        cur = pos

    return result


def parse_body_mount_table(env: Any, body_def_names: list[str] | tuple[str, ...]) -> dict[str, Any]:
    """
    Parse BodyDefault and all per-accessory BodyAccessory mount override groups from `networkedprototypes`
    (e.g. MiniStyle_BodyShape_Cinnamoroll, falling back to MiniStyle_BodyShape_Default).
    All pos/rot/scale are returned in Unity local space under jnt_torso.
    """
    go_names: dict[int, str] = {}
    for obj in env.objects:
        if obj.type.name == "GameObject":
            try:
                go_names[obj.path_id] = getattr(obj.read(), "m_Name", "") or ""
            except Exception:
                pass

    by_go_name: dict[str, bytes] = {}
    body_labels = (b"BodyDefault", b"BodyAccessoryDefault")
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        raw = obj.get_raw_data()
        if not any(lbl in raw for lbl in body_labels) or len(raw) < 32:
            continue
        go_pid = struct.unpack_from("<q", raw, 4)[0]
        gname = go_names.get(go_pid, "")
        if gname:
            by_go_name[gname] = raw

    chosen_raw: bytes | None = None
    chosen_name: str = ""
    for cand in body_def_names:
        if cand and cand in by_go_name:
            chosen_raw = by_go_name[cand]
            chosen_name = cand
            break
    if chosen_raw is None and len(by_go_name) == 1:
        chosen_name, chosen_raw = next(iter(by_go_name.items()))

    result: dict[str, Any] = {"source": chosen_name, "accessory_mounts": {}}
    if chosen_raw is None:
        return result

    raw = chosen_raw
    idx: int | None = None
    for lbl in body_labels:
        pos = raw.find(lbl)
        if pos >= 4 and struct.unpack_from("<I", raw, pos - 4)[0] == len(lbl):
            if idx is None or pos < idx:
                idx = pos
    if idx is None:
        return result

    cur = idx - 4
    while cur + 16 < len(raw):
        slen = struct.unpack_from("<I", raw, cur)[0]
        if not (2 <= slen <= 64 and cur + 4 + slen <= len(raw)):
            break
        raw_s = raw[cur + 4 : cur + 4 + slen]
        if not all(32 <= b < 127 for b in raw_s):
            break
        gname = raw_s.decode("ascii")
        pos = (cur + 4 + slen + 3) & ~3
        if pos + 12 > len(raw):
            break
        slot_id, is_def, count = struct.unpack_from("<III", raw, pos)
        if slot_id > 40 or is_def > 1 or count > 500:
            break
        pos += 12
        overrides: list[str] = []
        ok = True
        for _ in range(count):
            if pos + 4 > len(raw):
                ok = False
                break
            olen = struct.unpack_from("<I", raw, pos)[0]
            if not (1 <= olen <= 128 and pos + 4 + olen <= len(raw)):
                ok = False
                break
            overrides.append(raw[pos + 4 : pos + 4 + olen].decode("ascii", "ignore").strip())
            pos = (pos + 4 + olen + 3) & ~3
        if not ok or pos + 36 > len(raw):
            break
        px, py, pz, rx, ry, rz, sx, sy, sz = struct.unpack_from("<9f", raw, pos)
        rot_q = list(unity_euler_deg_to_quat(rx, ry, rz))
        entry = {
            "group": gname,
            "slot_id": slot_id,
            "pos": [px, py, pz],
            "rot": rot_q,
            "rot_deg": [rx, ry, rz],
            "scale": [sx or 1.0, sy or 1.0, sz or 1.0],
        }
        if gname in ("BodyDefault", "BodyAccessoryDefault") or (slot_id == 8 and is_def == 1):
            result["body_default"] = entry
        if slot_id == 8:
            for ov in overrides:
                if ov:
                    result["accessory_mounts"][ov.lower()] = entry
            result["accessory_mounts"][gname.lower()] = entry

        pos += 60
        if pos + 4 > len(raw):
            break
        glen = struct.unpack_from("<I", raw, pos)[0]
        if glen <= 64 and pos + 4 + glen <= len(raw):
            pos = (pos + 4 + glen + 3) & ~3
        pos += 12
        cur = pos

    return result


def load_dye_palettes(resolver: BundleResolver) -> dict[int, dict[str, Any]]:
    """
    Parse `deferredserviceconfigs` -> `Default.DyeDataServiceConfig` into:
      {dye_id: {"name": str, "colors": [[r, g, b, a], ...]}} (5 palette colors per dye).
    """
    try:
        env = resolver.load_bundle("deferredserviceconfigs")
    except FileNotFoundError:
        return {}

    raw: bytes | None = None
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        data = obj.get_raw_data()
        if b"Default.DyeDataServiceConfig" in data[:96]:
            raw = data
            break
    if raw is None or len(raw) < 128:
        return {}

    off = 60
    n_dyes = struct.unpack_from("<I", raw, off)[0]
    off += 4
    dye_ids = list(struct.unpack_from(f"<{n_dyes}I", raw, off))
    off += 4 * n_dyes
    vn_dyes = struct.unpack_from("<I", raw, off)[0]
    off += 4
    dye_defs: dict[int, tuple[str, tuple[int, ...]]] = {}
    for did in dye_ids[:vn_dyes]:
        sids = struct.unpack_from("<5I", raw, off)
        off += 20
        slen = struct.unpack_from("<I", raw, off)[0]
        off += 4
        dname = raw[off : off + slen].decode("utf-8", "ignore").strip()
        off = (off + slen + 3) & ~3
        a1 = struct.unpack_from("<I", raw, off)[0]
        off += 4 + 4 * a1
        a2 = struct.unpack_from("<I", raw, off)[0]
        off += 4 + 4 * a2
        dye_defs[did] = (dname, sids)

    n_swatches = struct.unpack_from("<I", raw, off)[0]
    off += 4
    sw_ids = list(struct.unpack_from(f"<{n_swatches}I", raw, off))
    off += 4 * n_swatches
    vn_swatches = struct.unpack_from("<I", raw, off)[0]
    off += 4
    swatches: dict[int, list[float]] = {}
    for sid in sw_ids[:vn_swatches]:
        r, g, b, a = struct.unpack_from("<4f", raw, off)
        off += 16
        slen = struct.unpack_from("<I", raw, off)[0]
        off += 4
        off = (off + slen + 3) & ~3
        swatches[sid] = [round(r, 4), round(g, 4), round(b, 4), round(a, 4)]

    palettes: dict[int, dict[str, Any]] = {}
    for did, (dname, sids) in dye_defs.items():
        colors = [swatches.get(sid, [1.0, 1.0, 1.0, 1.0]) for sid in sids]
        palettes[did] = {"name": dname, "colors": colors}
    return palettes


def build_npc_outfits_index(resolver: BundleResolver, *, cache_path: Path | None = None) -> dict[str, list[dict[str, Any]]]:
    """
    Parse every NPC's official outfits from `definitions` (`NpcDefinitionAsset -> InventoryItemDefinitionAsset ->
    AvatarOutfitCollection -> Outfit pieces + dye_id -> exact bundle + prefab GameObject path_id + palette colors`).
    """
    t0 = time.monotonic()
    dye_palettes = load_dye_palettes(resolver)
    env_def = resolver.load_bundle("definitions")

    mb_raw: dict[int, bytes] = {}
    mb_name: dict[int, str] = {}
    def_container: dict[str, int] = {}
    def_obj_types: dict[int, str] = {}

    for obj in env_def.objects:
        def_obj_types[obj.path_id] = obj.type.name
        if obj.type.name == "AssetBundle":
            ab = obj.read()
            for k, v in getattr(ab, "m_Container", []) or []:
                pid = int(getattr(v.asset, "m_PathID", 0) or 0)
                if k and pid:
                    # Prefer GameObject over MonoBehaviour if GUID appears twice
                    if k not in def_container or def_obj_types.get(pid) == "GameObject":
                        def_container[k] = pid
        elif obj.type.name == "MonoBehaviour":
            raw = obj.get_raw_data()
            mb_raw[obj.path_id] = raw
            if len(raw) >= 32:
                nlen = struct.unpack_from("<I", raw, 28)[0]
                if 1 <= nlen <= 200 and 32 + nlen <= len(raw):
                    mb_name[obj.path_id] = raw[32 : 32 + nlen].decode("utf-8", "ignore").strip()

    # Second pass on def_container to ensure GameObject wins when discovered after AssetBundle
    for obj in env_def.objects:
        if obj.type.name == "AssetBundle":
            ab = obj.read()
            for k, v in getattr(ab, "m_Container", []) or []:
                pid = int(getattr(v.asset, "m_PathID", 0) or 0)
                if k and pid and def_obj_types.get(pid) == "GameObject":
                    def_container[k] = pid

    name_to_pid = {n: pid for pid, n in mb_name.items()}
    all_bundles = sorted(p.name for p in BUNDLES_ROOT.iterdir() if p.is_file())
    bundle_set = set(all_bundles)
    bundle_container_cache: dict[str, dict[str, int]] = {}

    def get_bundle_container(bname: str) -> dict[str, int]:
        cached = bundle_container_cache.get(bname)
        if cached is not None:
            return cached
        mapping: dict[str, int] = {}
        try:
            benv = resolver.load_bundle(bname)
            obj_types = {o.path_id: o.type.name for o in benv.objects}
            for o in benv.objects:
                if o.type.name == "AssetBundle":
                    for k, v in getattr(o.read(), "m_Container", []) or []:
                        pid = int(getattr(v.asset, "m_PathID", 0) or 0)
                        if k and pid and (k not in mapping or obj_types.get(pid) == "GameObject"):
                            mapping[k] = pid
        except Exception:
            pass
        bundle_container_cache[bname] = mapping
        return mapping

    def follow_mb_refs(raw: bytes) -> list[tuple[int, str]]:
        seen: set[int] = set()
        out: list[tuple[int, str]] = []
        for off in range(28, len(raw) - 8, 4):
            pid = struct.unpack_from("<q", raw, off)[0]
            if pid and pid in mb_name and pid not in seen:
                seen.add(pid)
                out.append((pid, mb_name[pid]))
        return out

    def follow_collection_pieces(raw: bytes) -> list[tuple[int, str, int]]:
        """Extract (piece_path_id, piece_name, dye_id) from an AvatarOutfitCollection MonoBehaviour."""
        seen: set[int] = set()
        out: list[tuple[int, str, int]] = []
        for off in range(28, len(raw) - 7, 4):
            pid = struct.unpack_from("<q", raw, off)[0]
            if pid and pid in mb_name and pid not in seen:
                seen.add(pid)
                dye_id = struct.unpack_from("<I", raw, off + 8)[0] if off + 12 <= len(raw) else 0
                if dye_id not in dye_palettes:
                    dye_id = 0
                out.append((pid, mb_name[pid], dye_id))
        return out

    def resolve_asset_bundle(asset_name: str, guids: list[str]) -> tuple[str | None, int]:
        # 1. Check definitions AssetBundle container directly for any prefab GUID!
        for g in guids:
            pid = def_container.get(g)
            if pid and def_obj_types.get(pid) == "GameObject":
                return "definitions", pid

        # 2. Exact l_<lowercase> bundle
        low = "l_" + asset_name.lower()
        if low in bundle_set:
            cont = get_bundle_container(low)
            for g in guids:
                if g in cont:
                    return low, cont[g]
            return low, next(iter(cont.values()), 0)

        # 3. Truncated prefix match (Addressables truncates long names at ~35-39 chars + _8hex)
        for plen in (39, 35, 31, 27):
            if len(low) < plen:
                continue
            pref = low[:plen]
            cands = [b for b in all_bundles if b.startswith(pref)]
            if not cands:
                continue
            if guids:
                gset = set(guids)
                for c in cands:
                    cont = get_bundle_container(c)
                    hit = next((cont[g] for g in guids if g in cont), None)
                    if hit is not None:
                        return c, hit
            if len(cands) == 1:
                cont = get_bundle_container(cands[0])
                return cands[0], next(iter(cont.values()), 0)
        return None, 0

    outfits_by_char: dict[str, list[dict[str, Any]]] = {}

    for char_key, npc_def_name in CHARACTER_NPC_DEFS.items():
        spec = CHARACTER_CATALOG.get(char_key)
        if spec is None:
            continue
        style_prefix = STYLE_ASSET_PREFIX.get(spec["style"], "")
        npc_pid = name_to_pid.get(npc_def_name)
        if npc_pid is None:
            continue

        item_refs = [(pid, n) for pid, n in follow_mb_refs(mb_raw[npc_pid]) if n.startswith("item_npcoutfit_")]
        char_outfits: list[dict[str, Any]] = []
        seen_ids: set[str] = set()

        for item_pid, item_name in item_refs:
            # Strip item_npcoutfit_<npcprefix>_ and .InventoryItemDefinitionAsset
            stem = item_name.replace(".InventoryItemDefinitionAsset", "")
            parts = stem.split("_", 3)
            outfit_id = parts[3] if len(parts) >= 4 else stem
            outfit_id = re.sub(r"[^a-z0-9_]+", "_", outfit_id.lower()).strip("_") or "outfit"
            if outfit_id in seen_ids:
                continue
            seen_ids.add(outfit_id)

            cols = [(cpid, cn) for cpid, cn in follow_mb_refs(mb_raw[item_pid]) if "AvatarOutfitCollection" in cn]
            pieces: list[dict[str, Any]] = []
            for cpid, _ in cols:
                for ppid, pname, dye_id in follow_collection_pieces(mb_raw[cpid]):
                    if "balloon" in pname.lower():
                        continue
                    sub_refs = follow_mb_refs(mb_raw[ppid])
                    # Prefer this character's BodyStyle prefix (e.g. MiniStyle_) or Shared_!
                    preferred_subs = [
                        (spid, sn)
                        for spid, sn in sub_refs
                        if (style_prefix and sn.startswith(style_prefix)) or sn.startswith("Shared_")
                    ]
                    if not preferred_subs:
                        preferred_subs = [
                            (spid, sn)
                            for spid, sn in sub_refs
                            if any(sn.startswith(p) for p in STYLE_ASSET_PREFIX.values())
                        ]
                    for spid, sname in preferred_subs:
                        guids = re.findall(r"[0-9a-f]{32}", mb_raw[spid].decode("ascii", "ignore"))
                        bname, go_pid = resolve_asset_bundle(sname, guids)
                        if bname is not None:
                            piece_entry: dict[str, Any] = {
                                "slot": infer_slot(pname, sname),
                                "piece_name": pname,
                                "asset_name": sname,
                                "bundle": bname,
                                "prefab_go_pid": go_pid,
                            }
                            if dye_id and dye_id in dye_palettes:
                                piece_entry["dye_id"] = dye_id
                                piece_entry["dye_name"] = dye_palettes[dye_id]["name"]
                                piece_entry["palette_colors"] = dye_palettes[dye_id]["colors"]
                            pieces.append(piece_entry)
                            break

            char_outfits.append(
                {
                    "id": outfit_id,
                    "label": format_outfit_label(outfit_id),
                    "item_name": item_name,
                    "pieces": pieces,
                }
            )

        # Ensure 'default' is first if present
        char_outfits.sort(key=lambda o: (0 if o["id"] == "default" else 1, o["label"].lower()))
        outfits_by_char[char_key] = char_outfits

    target = cache_path or OUTFITS_CACHE_PATH
    write_json(
        target,
        {
            "schema_version": OUTFITS_SCHEMA_VERSION,
            "bundles_root": str(BUNDLES_ROOT),
            "character_count": len(outfits_by_char),
            "total_outfits": sum(len(v) for v in outfits_by_char.values()),
            "dye_palette_count": len(dye_palettes),
            "outfits": outfits_by_char,
        },
    )
    print(f"Built NPC outfits index ({sum(len(v) for v in outfits_by_char.values())} outfits across {len(outfits_by_char)} characters, {len(dye_palettes)} dye palettes) in {time.monotonic()-t0:.2f}s -> {target}")
    return outfits_by_char


def load_or_build_npc_outfits(resolver: BundleResolver | None = None, *, rebuild: bool = False) -> dict[str, list[dict[str, Any]]]:
    if not rebuild and OUTFITS_CACHE_PATH.is_file():
        try:
            payload = json.loads(OUTFITS_CACHE_PATH.read_text(encoding="utf-8"))
            if (
                isinstance(payload, dict)
                and payload.get("schema_version") == OUTFITS_SCHEMA_VERSION
                and payload.get("bundles_root") == str(BUNDLES_ROOT)
                and isinstance(payload.get("outfits"), dict)
            ):
                return payload["outfits"]
        except Exception:
            pass
    if resolver is None:
        UnityPy = load_unitypy()
        resolver = BundleResolver(UnityPy)
    return build_npc_outfits_index(resolver)


if __name__ == "__main__":
    UnityPy = load_unitypy()
    r = BundleResolver(UnityPy)
    data = load_or_build_npc_outfits(r, rebuild=True)
    for k, outfits in sorted(data.items()):
        print(f"  {k:16s}: {len(outfits):2d} outfits")
