from __future__ import annotations

import argparse
import json as json_mod
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from anim_decoder import unity_to_gltf_quat, unity_to_gltf_vec3
from common import BUNDLES_ROOT, EXTRACTED, BundleResolver, load_unitypy, pptr_path_id, safe_name, write_json
from extract_character_glb import (
    GENERIC_MATERIAL_NAMES,
    BundleSceneIndex,
    GltfBuilder,
    _is_vfx_or_helper_name,
    _mul_rows,
    _trs_to_rows,
    pack_glb,
    quat_from_obj,
    vec3_from_obj,
)

# Curated cozy props, furniture, and forageable pickups from local HKIA Unity 6 bundles.
# Extracted locally into gitignored `extracted/props/<slug>/prop.glb` with procedural fallbacks in `Game/`.
CURATED_PROPS: dict[str, dict[str, Any]] = {
    "cinnamoroll_armchair": {
        "bundle": "l_decor_cinnamoroll_armchair",
        "label": "Cinnamoroll Armchair",
        "category": "furniture",
    },
    "cinnamoroll_lamptable": {
        "bundle": "l_decor_cinnamoroll_lamptable",
        "label": "Cinnamoroll Lamp Table",
        "category": "furniture",
    },
    "cinnamoroll_rug": {
        "bundle": "l_decor_cinnamoroll_floor_rug",
        "label": "Cinnamoroll Floor Rug",
        "category": "furniture",
    },
    "cinnamoroll_planter": {
        "bundle": "l_decor_cinnamoroll_planter",
        "label": "Cinnamoroll Flower Planter",
        "category": "decoration",
    },
    "cinnamoroll_ottoman": {
        "bundle": "l_decor_cinnamoroll_ottoman",
        "label": "Cinnamoroll Ottoman",
        "category": "furniture",
    },
    "cinnamoroll_sign": {
        "bundle": "l_decor_cinnamoroll_sandwichboard",
        "label": "Cafe Sandwich Board",
        "category": "decoration",
    },
    "dreamy_bed": {
        "bundle": "l_decor_dreamy_bed",
        "label": "Dreamy Cloud Bed",
        "category": "furniture",
    },
    "cottage_fireplace": {
        "bundle": "l_decor_cottage_fireplace",
        "label": "Cozy Cottage Fireplace",
        "category": "furniture",
    },
    "cottage_lamp": {
        "bundle": "l_decor_cottage_lampstanding",
        "label": "Cottage Standing Lamp",
        "category": "decoration",
    },
    "meadow_bench": {
        "bundle": "l_decor_furniture_meadow_bench",
        "label": "Meadow Garden Bench",
        "category": "decoration",
    },
    "dreamy_plush": {
        "bundle": "l_crafted_lambplushdreamy",
        "label": "Dreamy Lamb Plush",
        "category": "decoration",
    },
    "seashell": {
        "bundle": "l_pickup_seashell",
        "label": "Sparkling Seashell",
        "category": "pickup",
    },
    "starfish": {
        "bundle": "l_pickup_starfish",
        "label": "Sunny Starfish",
        "category": "pickup",
    },
    "sanddollar": {
        "bundle": "l_pickup_sanddollar",
        "label": "Sand Dollar",
        "category": "pickup",
    },
    "cinnamon_roll": {
        "bundle": "l_cinnamonrollpickupvisual",
        "label": "Warm Cinnamon Roll",
        "category": "pickup",
    },
}


def _find_prefab_root_transform(env: Any, scene: BundleSceneIndex, resolver: BundleResolver | None = None) -> int | None:
    """Locate the primary prefab root GameObject Transform (preferring full multi-mesh non-Lit prefabs)."""
    container_pids: set[int] = set()
    for obj in env.objects:
        if obj.type.name != "AssetBundle":
            continue
        ab = obj.read()
        for _, v in getattr(ab, "m_Container", []) or []:
            pid = int(getattr(v.asset, "m_PathID", 0) or 0)
            if pid in scene.go_to_transform:
                container_pids.add(scene.go_to_transform[pid])

    candidates = list(dict.fromkeys(list(container_pids) + list(scene.children.get(0, []))))
    if not candidates:
        return None

    def score_root(t_pid: int) -> tuple[int, int, int, int]:
        desc = scene.collect_descendant_go_pids(t_pid)
        name = (scene.transform_name(t_pid) or "").lower()
        real_mr = 0
        total_mr = 0
        for _, mr in scene.mrs:
            if pptr_path_id(mr.m_GameObject) in desc:
                total_mr += 1
                if resolver is not None:
                    mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(mr, "m_Materials", []) or []]
                    if any(m is not None and (getattr(m, "m_Name", "") or "") not in GENERIC_MATERIAL_NAMES for m in mats):
                        real_mr += 1
                else:
                    real_mr += 1
        not_custom = 0 if "custom" in name else 1
        in_container = 1 if t_pid in container_pids else 0
        return (1 if real_mr > 0 else 0, real_mr, not_custom, in_container)

    candidates.sort(key=score_root, reverse=True)
    return candidates[0]


def _is_prop_helper(name: str) -> bool:
    low = (name or "").lower()
    if _is_vfx_or_helper_name(low):
        return True
    return any(tok in low for tok in ("collision", "hitbox", "trigger", "placement", "bounds", "footprint", "shadow"))


def extract_prop(
    bundle_name: str,
    resolver: BundleResolver,
    *,
    slug: str | None = None,
    label: str | None = None,
    category: str = "prop",
) -> dict[str, Any]:
    out_slug = safe_name((slug or bundle_name.removeprefix("l_")).lower())
    out_dir = EXTRACTED / "props" / out_slug
    out_dir.mkdir(parents=True, exist_ok=True)
    if (out_dir / "textures").is_dir():
        shutil.rmtree(out_dir / "textures")

    env = resolver.load_bundle(bundle_name)
    scene = BundleSceneIndex(env)
    root_t_pid = _find_prefab_root_transform(env, scene, resolver)
    desc_gos = scene.collect_descendant_go_pids(root_t_pid) if root_t_pid is not None else None

    builder = GltfBuilder(out_dir, resolver)
    builder.nodes[0]["name"] = out_slug

    # Map GameObject -> MeshRenderer (preferring non-generic materials)
    mr_by_go: dict[int, Any] = {}
    for _, mr in scene.mrs:
        gpid = pptr_path_id(mr.m_GameObject)
        if desc_gos is not None and gpid not in desc_gos:
            continue
        mr_by_go[gpid] = mr

    # Also support SkinnedMeshRenderers if a prop only uses SMRs
    smr_by_go: dict[int, Any] = {}
    for _, smr in scene.smrs:
        gpid = pptr_path_id(smr.m_GameObject)
        if desc_gos is not None and gpid not in desc_gos:
            continue
        smr_by_go[gpid] = smr

    attached = 0

    def walk_transform(t_pid: int, parent_idx: int, is_root: bool) -> None:
        nonlocal attached
        tr = scene.transforms.get(t_pid)
        if tr is None:
            return
        gpid = pptr_path_id(tr.m_GameObject)
        gname = scene.go_names.get(gpid, "") or out_slug
        if _is_prop_helper(gname):
            return

        if is_root:
            lp, lr, ls = [0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0]
        else:
            lp = unity_to_gltf_vec3(vec3_from_obj(getattr(tr, "m_LocalPosition", None), (0.0, 0.0, 0.0)))
            lr = unity_to_gltf_quat(quat_from_obj(getattr(tr, "m_LocalRotation", None)))
            ls = vec3_from_obj(getattr(tr, "m_LocalScale", None), (1.0, 1.0, 1.0))

        mr = mr_by_go.get(gpid)
        mf = scene.go_to_mf.get(gpid)
        smr = smr_by_go.get(gpid)
        mesh = None
        mats: list[Any] = []
        if mr is not None and mf is not None:
            mesh = resolver.read_pptr(mf.m_Mesh, {"Mesh"})
            mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(mr, "m_Materials", []) or []]
        elif smr is not None:
            mesh = resolver.read_pptr(smr.m_Mesh, {"Mesh"})
            mats = [resolver.read_pptr(mp, {"Material"}) for mp in getattr(smr, "m_Materials", []) or []]

        if mesh is not None and not _is_prop_helper(getattr(mesh, "m_Name", "")):
            # Skip raw FBX Lit duplicates if non-Lit renderers exist elsewhere
            is_only_lit = bool(mats) and all(m is None or (getattr(m, "m_Name", "") or "") in GENERIC_MATERIAL_NAMES for m in mats)
            if not is_only_lit or attached == 0:
                cur_idx = builder.add_static_attachment(
                    gname,
                    mesh,
                    mats,
                    parent_node_idx=parent_idx,
                    translation=lp,
                    rotation=lr,
                    scale=ls,
                )
                attached += 1
            else:
                cur_idx = builder.add_node(gname, parent_idx=parent_idx, translation=lp, rotation=lr, scale=ls)
        else:
            cur_idx = builder.add_node(gname, parent_idx=parent_idx, translation=lp, rotation=lr, scale=ls)

        for cpid in scene.children.get(t_pid, []):
            walk_transform(cpid, cur_idx, False)

    if root_t_pid is not None:
        walk_transform(root_t_pid, 0, True)

    if attached == 0:
        raise RuntimeError(f"No renderable meshes found in prop bundle '{bundle_name}'")

    gltf_json, bin_data = builder.finalize()
    glb_bytes = pack_glb(gltf_json, bin_data)
    glb_path = out_dir / "prop.glb"
    glb_path.write_bytes(glb_bytes)

    # Compute overall world-space dimensions from node transforms + mesh POSITION accessor min/max
    builder.recompute_world_matrices()
    wx_min = wy_min = wz_min = float("inf")
    wx_max = wy_max = wz_max = float("-inf")
    for n_idx, node in enumerate(builder.nodes):
        m_idx = node.get("mesh")
        if m_idx is None:
            continue
        wrows = builder.node_world_rows.get(n_idx)
        if wrows is None:
            continue
        for prim in builder.meshes[m_idx].get("primitives", []):
            pos_acc_idx = prim.get("attributes", {}).get("POSITION")
            if pos_acc_idx is None:
                continue
            acc = builder.accessors[pos_acc_idx]
            lo = acc.get("min")
            hi = acc.get("max")
            if not lo or not hi:
                continue
            for cx in (lo[0], hi[0]):
                for cy in (lo[1], hi[1]):
                    for cz in (lo[2], hi[2]):
                        tx = wrows[0][0] * cx + wrows[0][1] * cy + wrows[0][2] * cz + wrows[0][3]
                        ty = wrows[1][0] * cx + wrows[1][1] * cy + wrows[1][2] * cz + wrows[1][3]
                        tz = wrows[2][0] * cx + wrows[2][1] * cy + wrows[2][2] * cz + wrows[2][3]
                        wx_min = min(wx_min, tx)
                        wx_max = max(wx_max, tx)
                        wy_min = min(wy_min, ty)
                        wy_max = max(wy_max, ty)
                        wz_min = min(wz_min, tz)
                        wz_max = max(wz_max, tz)

    if wx_min < float("inf"):
        dimensions = {
            "width": round(wx_max - wx_min, 3),
            "height": round(wy_max - wy_min, 3),
            "depth": round(wz_max - wz_min, 3),
        }
    else:
        dimensions = {"width": 0.0, "height": 0.0, "depth": 0.0}

    # Inspect any AnimationClip names bundled alongside the prop
    anim_clips: list[str] = []
    for obj in env.objects:
        if obj.type.name == "AnimationClip":
            try:
                cname = (getattr(obj.read(), "m_Name", "") or "").strip()
                if cname and cname != "Take 001" and cname not in anim_clips:
                    anim_clips.append(cname)
            except Exception:
                pass

    thumb_path = out_dir / "thumb.png"
    entry = {
        "slug": out_slug,
        "label": label or out_slug.replace("_", " ").title(),
        "category": category,
        "bundle": bundle_name,
        "glb": f"/extracted/props/{out_slug}/prop.glb",
        "thumb": f"/extracted/props/{out_slug}/thumb.png" if thumb_path.is_file() else None,
        "dimensions": dimensions,
        "animationClips": anim_clips,
        "vertexCount": builder.total_vertices,
        "triangleCount": builder.total_triangles,
        "textureCount": len(builder.texture_cache),
        "meshCount": attached,
        "sizeKB": round(len(glb_bytes) / 1024.0, 1),
        "exportedAt": datetime.now(timezone.utc).isoformat(),
    }
    write_json(out_dir / "metadata.json", entry)
    update_props_index(entry)
    print(
        f"  + prop '{out_slug}' ({bundle_name}): {entry['triangleCount']} tris, {entry['textureCount']} tex, "
        f"{dimensions['width']}x{dimensions['height']}x{dimensions['depth']}m, {entry['sizeKB']} KB"
    )
    return entry


def update_props_index(entry: dict[str, Any]) -> None:
    index_path = EXTRACTED / "props" / "index.json"
    payload = {"props": []}
    if index_path.exists():
        try:
            payload = json_mod.loads(index_path.read_text(encoding="utf-8"))
        except Exception:
            payload = {"props": []}
    props = [p for p in payload.get("props", []) if p.get("slug") != entry["slug"]]
    props.append(entry)
    props.sort(key=lambda p: p.get("slug", ""))
    payload["props"] = props
    write_json(index_path, payload)


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract static HKIA furniture/decor/pickup props to GLB.")
    parser.add_argument("--curated", action="store_true", help="Extract the curated cozy island prop pack.")
    parser.add_argument("--bundle", help="Extract a specific UnityFS prop bundle by name.")
    parser.add_argument("--slug", help="Optional output slug override for --bundle.")
    parser.add_argument("--list", action="store_true", help="List curated props and exit.")
    args = parser.parse_args()

    if args.list:
        for slug, cfg in sorted(CURATED_PROPS.items()):
            print(f"  {slug:24s}  {cfg['category']:12s}  {cfg['bundle']}")
        return 0

    if not args.curated and not args.bundle:
        parser.error("Provide --curated, --bundle <name>, or --list")

    if not BUNDLES_ROOT.is_dir():
        raise SystemExit(f"Bundles directory not found: {BUNDLES_ROOT}")

    UnityPy = load_unitypy()
    resolver = BundleResolver(UnityPy)

    if args.curated:
        ok = 0
        for slug, cfg in CURATED_PROPS.items():
            try:
                extract_prop(cfg["bundle"], resolver, slug=slug, label=cfg["label"], category=cfg["category"])
                ok += 1
            except Exception as exc:
                print(f"  ! FAILED prop '{slug}' ({cfg['bundle']}): {exc}")
        print(f"\nExtracted {ok}/{len(CURATED_PROPS)} curated props -> {EXTRACTED / 'props'}")
        return 0

    extract_prop(args.bundle, resolver, slug=args.slug)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
