# HKIA Asset Extraction — Agent Notes

## Project Goal
Extract rigged, textured, and animated character assets from **Hello Kitty Island Adventure** into self-contained GLB files and display/animate them in a Three.js web viewer.

**Never write to the game folder.** All output goes to `E:\dev\hello_kitty_asset_extract\`.

---

## Current Environment (Resurrected for Unity 6 Steam Build)

| Item | Value |
|---|---|
| Game path | `C:\Program Files (x86)\Steam\steamapps\common\Hello Kitty Island Adventure` |
| Bundles root | `Hello Kitty_Data\StreamingAssets\aa\StandaloneWindows64\` |
| Game build | `build=1503` (`steam_update_cu8_7`), **15,316** extensionless UnityFS bundles |
| Unity version | **`6000.0.78f1`** (bundles strip internal version strings, so `FALLBACK_UNITY_VERSION` is required) |
| Python libs | `UnityPy 1.25.0`, `Pillow 12.2.0`, `lz4` |
| Web framework | Three.js r164 (`web_character_viewer/vendor/`) |

**Critical UnityPy setup** (handled by `scripts/common.py:load_unitypy()`):
```python
import warnings, UnityPy
warnings.filterwarnings("ignore")
UnityPy.config.FALLBACK_UNITY_VERSION = "6000.0.78f1"
```

---

## Architecture & Key Breakthroughs

### 1. Exact CAB Dependency Resolution (`scripts/common.py`)
- Unity 6 HKIA Addressables bundles are extensionless UnityFS files (`l_ministyle_head_cinnamoroll`, `networkedprototypes`, `definitions`, `d_*`, `p_assets_avatar_*`, etc.).
- `read_unityfs_cabs()` parses only the UnityFS header + LZ4 blocksInfo directory table across all 15,316 bundles in ~1–10s and caches `CAB-... -> bundle_name` in `reports/cab_index.json`.
- `BundleResolver.read_pptr()` resolves any external Unity `PPtr` (`m_FileID > 0`) deterministically via `pptr.assetsfile.externals[m_FileID - 1].path` -> `cab_index` -> exact bundle & `path_id` (note UnityPy 1.25 uses `pptr.assetsfile`, no underscore).

### 2. Real Unified BodyStyle Skeletons & Skinning (`scripts/extract_character_glb.py`, `scripts/character_catalog.py`)
- Every HKIA character shares a BodyStyle skeleton (`jnt_root` hierarchy) from its `l_<style>_avatarcharacter_visual` (or `p_assets_avatar_chonkstyle_*`) bundle or assembled `l_magicalgirl_*` prefab:
  - `ministyle`: Cinnamoroll, Keroppi, Pochacco, Pekkle
  - `basicstyle`: Hello Kitty, My Melody, Kuromi, Chococat, Retsuko, Kiki, Lala
  - `chonkstyle`: Pompompurin, Tuxedosam, Hangyodon, Cogimyun
  - `badtzstyle`: Badtz-Maru
  - `aggretsukostyle`: Aggretsuko (Metal Mode)
  - `tophatstyle`: TOPHAT
  - `bigchallengesstyle`: Big Challenges
- **Unity 1-bone-per-vertex optimization**: Some head/tail meshes omit the `BlendWeight` vertex channel (`m_BoneWeights` empty) while keeping `BlendIndices` (`dimension=1`). The exporter synthesizes `WEIGHTS_0 = (1, 0, 0, 0)` for those meshes so heads & tails skin cleanly (`bind_err = 0.0000`).
- **MeshFilter-only avatar parts**: Parts like `l_chonkstyle_head_pompompurin` carry `m_BindPose` + vertex weights without a `SkinnedMeshRenderer`. The exporter matches each inverse bind matrix directly against `world_rows[joint] * invBind ≈ Identity` (`max_err = 0.00000`) to recover the exact joint list.
- **Wrapper bundle materials**: When an `l_*` wrapper bundle's `MeshFilter` references an FBX mesh in a `d_*` bundle whose `SkinnedMeshRenderer` uses generic `Lit`, the exporter prefers the wrapper `MeshRenderer`'s non-generic material (e.g. `BigChallengesStyle_BodyShape_Default`).

### 3. Face Plates & Live Emote Switching
- Face plates (`Shared_EyeMeshSet_*`, `Shared_MouthMeshSet_*`) and head accessories (`HelloKittyBow`, `TropicalFlower`, etc.) are mounted directly under `jnt_head` so they follow head animations.
- Mount offsets come either from assembled prefabs (`l_magicalgirl_*`) or by parsing `HeadDefinition` MonoBehaviour raw bytes (`EyeDefault`/`EyesDefault`/`EyeMeshSetDefault` = `bone_id 19`, `MouthDefault`/`MouthMeshSetDefault` = `bone_id 20`, stored in cm with X negated -> `(-px/100, py/100, pz/100)`, `rot = (0.5, -0.5, 0.5, 0.5)`).
- World-space eye/mouth meshes (Aggretsuko, TOPHAT, Big Challenges — detected via `min_y > 0.35`) are mounted under `jnt_head` via `inv(world_matrix[jnt_head])`.
- All `EmoteA`–`EmoteE` meshes are exported under the mount with `EmoteA` at scale `[1,1,1]` and `EmoteB`–`E` at `[0,0,0]` so external viewers render cleanly while the web viewer switches expressions live.

### 4. Real Unity Animation Decoding (`scripts/anim_decoder.py`)
- HKIA character clips are **Generic Transform** clips (not Humanoid MuscleClips!), storing `Transform` (`typeID=4`) `m_LocalPosition` (`attr=1`), `m_LocalRotation` (`attr=2`), `m_LocalScale` (`attr=3`), and `Euler` (`attr=4`) curves in `m_MuscleClip.m_Clip.data` (`m_StreamedClip` Hermite cubics `((c0*dt + c1)*dt + c2)*dt + c3`, `m_DenseClip`, `m_ConstantClip`).
- `m_ClipBindingConstant.genericBindings[i].path` is the CRC32 hash of the bone's relative transform path under the character root — 100% of bone bindings match the BodyStyle rig.
- Unity->glTF conversion mirrors X (`pos: (-x, y, z)`, `rot: (x, -y, -z, w)` with sign continuity across frames).

### 5. Official NPC Outfits, Dye Palettes & BodyAccessory Mounts (`scripts/outfit_resolver.py`, `scripts/extract_character_glb.py`)
- `outfit_resolver.py` parses `definitions` (`NpcDefinitionAsset -> item_npcoutfit_*.InventoryItemDefinitionAsset -> *.AvatarOutfitCollection -> Outfit pieces + dye_id`) and `deferredserviceconfigs` (`Default.DyeDataServiceConfig`, 1,398 dye palettes / 568 swatches), caching **317 official outfits across 18 characters** (including all **31 Cinnamoroll outfits**) in `reports/npc_outfits.json`.
- **Dye-palette compositing**: Dyeable pieces with `_PatternMap` (`_P`) textures are composited in-memory with Pillow `ImageChops` (`R -> c1, G -> c2, B -> c3, 1-A -> c4`, unmasked -> base) using either the outfit's `dye_id` palette or baked material `_PaletteColor1..5` (and shared `_PatternMap` across sibling translucent/iridescent sub-materials like `CCourtFairyDress`).
- **Exact URP surface opacity**: `register_material()` respects Unity's `_Surface`, `_DstBlend`, `_AlphaClip`, and `m_CustomRenderQueue` flags so opaque materials (`_Surface == 0.0`) whose `_BaseMap` alpha contains non-transparency data (e.g. `CTLogoCap`, `WWMagicalTiaraHexagon`) stay opaque instead of punching holes.
- **Head/Face/Body accessory mounts**: `parse_head_mount_table()` parses `HeadDefault`, `FaceDefault`, and all per-hat/glasses overrides under `jnt_head`; `parse_body_mount_table()` parses `BodyDefault` and per-cape/wings overrides (`LUCK27CinnamorollCape`, `CCourtPointyWings`, etc.) from `networkedprototypes` under `jnt_torso`. Self-contained skinned capes/wings with their own local `jnt_root` are mounted under `jnt_torso` in an isolated bone subtree (`add_mounted_skinned_accessory()`) so they never collide with the character's ground `jnt_root`.

### 6. Watch-outs
- Never call `obj.read()` broadly on `MonoBehaviour` objects (hangs UnityPy); read raw bytes with `obj.get_raw_data()` when inspecting MonoBehaviours.
- Keep `extract_character_glb.py` self-contained: PNG textures are both saved to `extracted/characters/<slug>/textures/` and embedded as GLB `bufferView` images (`mimeType: "image/png"`).
- In Three.js, transparent face-plate materials use `depthWrite = false`, `polygonOffset`, and `renderOrder = 2` to prevent z-fighting against head geometry; `SkinnedMesh.frustumCulled = false` prevents culling during wide animations.

---

## Repo Layout

```
E:\dev\hello_kitty_asset_extract\
├── AGENTS.md                  # Agent notes (this file)
├── README.md                  # Usage guide
├── requirements.txt           # UnityPy, Pillow, lz4
├── server.py                  # Dev HTTP server (port 5173): /api/characters, /api/extract
├── scripts\
│   ├── common.py              # Unity 6 config, fast CAB indexer, BundleResolver
│   ├── anim_decoder.py        # Unity StreamedClip/DenseClip/ConstantClip -> glTF decoder
│   ├── character_catalog.py   # BodyStyle rigs, animation bundles, 19-character Sanrio catalog
│   ├── outfit_resolver.py     # Official NPC outfit index (317 outfits), dye palettes, Head/Body mount parsers
│   ├── extract_character_glb.py # Rigged + animated multi-part GLB exporter (with --outfit / --all-outfits)
│   ├── inventory_assets.py    # Fast --cab-only indexer & optional full CSV inventory
│   └── inspect_cinnamoroll_parts.py # Legacy single-bundle inspection tool
├── web_character_viewer\      # Three.js r164 character viewer (live outfits, anims, scrub, emotes, extract UI)
├── reports\                   # cab_index.json & npc_outfits.json (gitignored), inspection JSONs
└── extracted\characters\      # Exported GLBs, PNG textures, metadata, index.json (gitignored)
```
