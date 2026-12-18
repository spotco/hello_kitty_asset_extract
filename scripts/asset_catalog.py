from __future__ import annotations

import argparse
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from common import BUNDLES_ROOT, EXTRACTED, REPORTS, BundleResolver, load_unitypy, safe_name, write_json
from extract_prop_glb import CURATED_PROPS, extract_prop

CATALOG_PATH = REPORTS / "env_asset_catalog.json"
PROPS_INDEX_PATH = EXTRACTED / "props" / "index.json"

# Bundle prefixes/tokens that are avatar clothing, UI, cutscenes, or non-environmental helpers
SKIP_PREFIXES = (
    "l_basicstyle_",
    "l_ministyle_",
    "l_chonkstyle_",
    "l_badtzstyle_",
    "l_aggretsukostyle_",
    "l_tophatstyle_",
    "l_bigchallengesstyle_",
    "l_nulstyle_",
    "l_shared_eyemeshset_",
    "l_shared_eyeplatetexture_",
    "l_shared_mouthmeshset_",
    "l_shared_mouthplatetexture_",
    "l_shared_headaccessory_",
    "l_shared_faceaccessory_",
    "l_shared_bodyaccessory_",
    "l_magicalgirl_",
    "l_avatar_",
    "l_ui_",
    "l_icon_",
    "l_vfx_",
    "l_fx_",
    "l_sfx_",
    "l_dialogue_",
)

SKIP_SUBSTRINGS = (
    "cutscene",
    "timeline",
    "animation",
    "animator",
    "shader",
    "material",
    "_tex",
    "_texture",
    "portrait",
    "tutorial",
    "collider",
    "navmesh",
    "skybox",
    "lightmap",
    "reflection",
)

# Environmental classification rules (ordered by specificity)
CATEGORY_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("pickup", ("pickup", "seashell", "starfish", "sanddollar", "berry", "fruit", "mushroom", "cinnamonroll", "food_", "cake", "pie", "soda", "coffee")),
    ("vegetation", ("tree", "bush", "foliage", "flower", "plant", "fern", "grass", "coral", "seaweed", "kelp", "lily", "vine", "cactus", "palm", "hedge", "planter")),
    ("furniture", ("bed", "chair", "armchair", "table", "desk", "bench", "sofa", "couch", "dresser", "cabinet", "shelf", "shelving", "ottoman", "stool", "nightstand", "fireplace", "mirror", "rug", "lamp", "clock", "bookcase", "bath", "wardrobe", "furn")),
    ("structure", ("house", "cabin", "cottage", "hut", "shop", "cafe", "bridge", "arch", "gate", "fence", "dock", "pier", "gazebo", "tower", "tent", "stall", "fountain", "statue", "well", "windmill", "mailbox", "sign", "sandwichboard")),
    ("decor", ("decor_", "plush", "gift", "lantern", "balloon", "garland", "banner", "trophy", "pillow", "candle", "vase", "basket", "wreath", "musicbox", "toy", "ornament")),
    ("scenery", ("rock", "boulder", "cliff", "crystal", "gem", "shell", "log", "stump", "driftwood", "barrel", "crate", "boat", "canoe", "umbrella", "hammock", "campfire")),
]

THEME_KEYWORDS: dict[str, tuple[str, ...]] = {
    "cinnamoroll": ("cinnamoroll", "cinna"),
    "hellokitty": ("hellokitty", "kitty"),
    "mymelody": ("mymelody", "melody"),
    "kuromi": ("kuromi",),
    "pompompurin": ("pompom",),
    "keroppi": ("keroppi",),
    "pochacco": ("pochacco",),
    "chococat": ("chococat",),
    "tuxedosam": ("tuxedosam",),
    "badtzmaru": ("badtz",),
    "hangyodon": ("hangyodon",),
    "kawaii": ("kawaii",),
    "dreamy": ("dreamy", "cloud", "star"),
    "cottage": ("cottage", "cozy"),
    "coastal": ("coastal", "beach", "ocean", "coral", "sea", "sand", "island"),
    "meadow": ("meadow", "garden", "flower", "blossom", "apple", "berry"),
    "spooky": ("spooky", "swamp", "bog", "halloween", "witch"),
    "city": ("city", "ct_", "cafe", "urban"),
    "festive": ("give", "winter", "snow", "holiday", "luck", "lantern", "bday", "party"),
    "crystal": ("ccourt", "crystal", "gem", "amethyst", "citrine"),
}


def _classify_bundle(bundle_name: str) -> tuple[str, list[str], list[str]] | None:
    low = bundle_name.lower()
    if not low.startswith("l_"):
        return None
    if any(low.startswith(p) for p in SKIP_PREFIXES):
        return None
    if any(sub in low for sub in SKIP_SUBSTRINGS):
        return None

    # Strip l_ prefix and optional trailing _8hex hash for clean tokenization
    stem = re.sub(r"_[0-9a-f]{8}$", "", low[2:])
    tokens = [t for t in re.split(r"[_\-]+", stem) if t and len(t) > 1]

    category = None
    for cat, kws in CATEGORY_RULES:
        if any(kw in low for kw in kws):
            category = cat
            break
    if category is None:
        return None

    themes: list[str] = []
    for theme, kws in THEME_KEYWORDS.items():
        if any(kw in low for kw in kws):
            themes.append(theme)

    # Build deduplicated semantic tags from category + themes + meaningful tokens
    stop_tokens = {"decor", "furniture", "visual", "prop", "asset", "assets", "var01", "var02", "var03", "prefab", "bb", "ci", "ct"}
    tags = list(dict.fromkeys([category] + themes + [t for t in tokens if t not in stop_tokens and not t.isdigit()]))
    return category, themes, tags[:12]


def _make_stable_id(bundle_name: str, curated_by_bundle: dict[str, str]) -> str:
    if bundle_name in curated_by_bundle:
        return curated_by_bundle[bundle_name]
    stem = bundle_name[2:] if bundle_name.startswith("l_") else bundle_name
    stem = re.sub(r"_[0-9a-f]{8}$", "", stem)
    return safe_name(stem.lower())


def _load_extracted_props_map() -> dict[str, dict[str, Any]]:
    by_bundle: dict[str, dict[str, Any]] = {}
    by_slug: dict[str, dict[str, Any]] = {}
    if PROPS_INDEX_PATH.is_file():
        try:
            payload = json.loads(PROPS_INDEX_PATH.read_text(encoding="utf-8"))
            for p in payload.get("props", []):
                if not isinstance(p, dict):
                    continue
                slug = p.get("slug")
                bundle = p.get("bundle")
                if slug:
                    glb_exists = (EXTRACTED / "props" / slug / "prop.glb").is_file()
                    thumb_exists = (EXTRACTED / "props" / slug / "thumb.png").is_file()
                    p = {
                        **p,
                        "extracted": glb_exists,
                        "thumb": f"/extracted/props/{slug}/thumb.png" if thumb_exists else None,
                    }
                    by_slug[slug] = p
                    if bundle:
                        by_bundle[bundle] = p
        except Exception:
            pass
    return {"by_bundle": by_bundle, "by_slug": by_slug}


def build_or_update_catalog(*, catalog_path: Path = CATALOG_PATH) -> dict[str, Any]:
    """
    Fast incremental indexer scanning local HKIA bundles for environmental/prop assets.
    Merges extracted metadata (dimensions, animations, glb, thumbnails) without touching the game folder.
    """
    t0 = time.monotonic()
    if not BUNDLES_ROOT.is_dir():
        raise FileNotFoundError(f"Bundles root not found: {BUNDLES_ROOT}")

    curated_by_bundle = {cfg["bundle"]: slug for slug, cfg in CURATED_PROPS.items()}
    extracted_maps = _load_extracted_props_map()
    by_bundle = extracted_maps["by_bundle"]
    by_slug = extracted_maps["by_slug"]

    entries: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    category_counts: dict[str, int] = {}

    for p in sorted(BUNDLES_ROOT.iterdir(), key=lambda x: x.name):
        if not p.is_file():
            continue
        bname = p.name
        classified = _classify_bundle(bname)
        if classified is None and bname not in curated_by_bundle and bname not in by_bundle:
            continue
        category, themes, tags = classified if classified is not None else ("prop", [], ["prop"])

        asset_id = _make_stable_id(bname, curated_by_bundle)
        if asset_id in seen_ids:
            asset_id = safe_name(bname[2:].lower())
        seen_ids.add(asset_id)

        curated_meta = CURATED_PROPS.get(asset_id)
        ext = by_bundle.get(bname) or by_slug.get(asset_id)
        label = (
            (curated_meta["label"] if curated_meta else None)
            or (ext.get("label") if ext else None)
            or asset_id.replace("_", " ").title()
        )
        cat_final = (curated_meta["category"] if curated_meta else None) or category
        category_counts[cat_final] = category_counts.get(cat_final, 0) + 1

        entries.append(
            {
                "id": asset_id,
                "label": label,
                "bundle": bname,
                "category": cat_final,
                "themes": themes,
                "tags": tags,
                "curated": asset_id in CURATED_PROPS,
                "extracted": bool(ext and ext.get("extracted")),
                "glb": ext.get("glb") if (ext and ext.get("extracted")) else None,
                "thumb": ext.get("thumb") if ext else None,
                "dimensions": ext.get("dimensions") if ext else None,
                "triangleCount": ext.get("triangleCount") if ext else None,
                "textureCount": ext.get("textureCount") if ext else None,
                "meshCount": ext.get("meshCount") if ext else None,
                "animationClips": ext.get("animationClips", []) if ext else [],
            }
        )

    payload = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "bundlesRoot": str(BUNDLES_ROOT),
        "totalAssets": len(entries),
        "extractedCount": sum(1 for e in entries if e["extracted"]),
        "categoryCounts": dict(sorted(category_counts.items())),
        "assets": entries,
    }
    write_json(catalog_path, payload)
    print(
        f"Indexed {len(entries)} environmental assets ({payload['extractedCount']} extracted) "
        f"in {time.monotonic() - t0:.2f}s -> {catalog_path}"
    )
    return payload


def load_catalog(*, rebuild: bool = False) -> dict[str, Any]:
    if not rebuild and CATALOG_PATH.is_file():
        try:
            payload = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
            if isinstance(payload, dict) and isinstance(payload.get("assets"), list):
                return payload
        except Exception:
            pass
    return build_or_update_catalog()


def search_catalog(
    payload: dict[str, Any],
    *,
    query: str = "",
    category: str = "",
    tag: str = "",
    extracted_only: bool = False,
    limit: int = 25,
) -> list[dict[str, Any]]:
    q_tokens = [t for t in re.split(r"\s+", (query or "").strip().lower()) if t]
    cat_low = (category or "").strip().lower()
    tag_low = (tag or "").strip().lower()

    results: list[tuple[int, dict[str, Any]]] = []
    for item in payload.get("assets", []):
        if extracted_only and not item.get("extracted"):
            continue
        if cat_low and item.get("category", "").lower() != cat_low:
            continue
        if tag_low and tag_low not in [t.lower() for t in item.get("tags", [])] and tag_low not in [
            t.lower() for t in item.get("themes", [])
        ]:
            continue

        haystack = " ".join(
            [
                item.get("id", ""),
                item.get("label", ""),
                item.get("bundle", ""),
                item.get("category", ""),
                " ".join(item.get("tags", [])),
                " ".join(item.get("themes", [])),
            ]
        ).lower()
        if q_tokens and not all(tok in haystack for tok in q_tokens):
            continue

        # Rank extracted & curated & exact ID prefix matches highest
        score = 0
        if item.get("extracted"):
            score += 4
        if item.get("curated"):
            score += 2
        if q_tokens and any(item.get("id", "").startswith(tok) for tok in q_tokens):
            score += 3
        results.append((score, item))

    results.sort(key=lambda pair: (-pair[0], pair[1].get("id", "")))
    return [item for _, item in results[: max(1, limit)]]


def main() -> int:
    parser = argparse.ArgumentParser(description="Searchable local HKIA environmental asset catalog CLI.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_index = sub.add_parser("index", help="Build or refresh reports/env_asset_catalog.json incrementally.")
    p_index.add_argument(
        "--refresh",
        action="store_true",
        help="Rebuild/refresh reports/env_asset_catalog.json from local bundles and extracted props.",
    )

    p_search = sub.add_parser("search", help="Search environmental assets by keyword, category, or tag.")
    p_search.add_argument("query", nargs="*", help="Keyword(s) to match.")
    p_search.add_argument("--category", default="", help="Filter by category (furniture, vegetation, structure, pickup, decor, scenery).")
    p_search.add_argument("--tag", default="", help="Filter by tag/theme (e.g. cinnamoroll, coastal, meadow, cottage).")
    p_search.add_argument("--extracted-only", action="store_true", help="Only list already-extracted assets.")
    p_search.add_argument("--limit", type=int, default=25, help="Max results to show.")
    p_search.add_argument("--json", action="store_true", help="Output structured JSON for agent consumption.")

    p_ext = sub.add_parser("extract", help="Extract one or more assets by catalog ID or bundle name and refresh catalog.")
    p_ext.add_argument("targets", nargs="+", help="Catalog asset ID(s) or UnityFS bundle name(s).")

    sub.add_parser("stats", help="Print catalog category and extraction summary.")

    args = parser.parse_args()

    if args.cmd == "index":
        payload = build_or_update_catalog()
        print("Categories:", json.dumps(payload["categoryCounts"]))
        return 0

    if args.cmd == "stats":
        payload = load_catalog()
        print(json.dumps({k: payload[k] for k in ("totalAssets", "extractedCount", "categoryCounts", "generatedAt")}, indent=2))
        return 0

    if args.cmd == "search":
        payload = load_catalog()
        matches = search_catalog(
            payload,
            query=" ".join(args.query),
            category=args.category,
            tag=args.tag,
            extracted_only=args.extracted_only,
            limit=args.limit,
        )
        if args.json:
            print(json.dumps({"count": len(matches), "assets": matches}, indent=2))
        else:
            print(f"Found {len(matches)} asset(s):")
            for a in matches:
                dims = a.get("dimensions")
                d_str = f"{dims['width']}x{dims['height']}x{dims['depth']}m" if dims else "-"
                st = "GLB" if a.get("extracted") else "raw"
                print(f"  [{st:3s}] {a['id']:36s} {a['category']:11s} {d_str:18s} ({a['bundle']})")
        return 0

    if args.cmd == "extract":
        payload = load_catalog()
        by_id = {a["id"]: a for a in payload.get("assets", [])}
        by_bundle = {a["bundle"]: a for a in payload.get("assets", [])}
        UnityPy = load_unitypy()
        resolver = BundleResolver(UnityPy)
        for target in args.targets:
            rec = by_id.get(target) or by_bundle.get(target)
            bname = rec["bundle"] if rec else target
            slug = rec["id"] if rec else None
            cat = rec["category"] if rec else "prop"
            label = rec["label"] if rec else None
            extract_prop(bname, resolver, slug=slug, label=label, category=cat)
        build_or_update_catalog()
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
