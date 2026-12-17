# Hello Kitty Island Adventure Asset Extraction & 3D Viewer

Extract fully rigged, textured, and **animated** character models from **Hello Kitty Island Adventure** (Unity 6 `6000.0.78f1`, Steam build) into self-contained `.glb` files and inspect/animate them in a local Three.js web viewer.

- **Game path**: `C:\Program Files (x86)\Steam\steamapps\common\Hello Kitty Island Adventure`
- **Bundles path**: `Hello Kitty_Data\StreamingAssets\aa\StandaloneWindows64\` (extensionless UnityFS bundles)
- **Safety**: Never writes to or modifies the game installation folder; all outputs live inside this repository (`reports/` and `extracted/`).

## Setup

```powershell
python -m pip install -r requirements.txt
```

## Build the CAB Dependency Index (~1–10s)

Instead of scanning every object in all 15,316 bundles, `common.py` builds a fast header-only UnityFS CAB index (`reports\cab_index.json`) so cross-bundle Unity `PPtr` dependencies resolve 1-to-1 via `SerializedFile.externals`:

```powershell
python scripts\inventory_assets.py --cab-only
```

*(Running the extractor automatically builds `reports\cab_index.json` if it doesn't exist yet.)*

## Extract Characters

List available characters in the curated catalog:

```powershell
python scripts\extract_character_glb.py --list
```

Extract a single character or specific official NPC outfit (full unified skeleton, textures with dye-palette compositing, live-switchable Emote A–E face plates, mounted accessories/capes/wings, and decoded Unity animations):

```powershell
python scripts\extract_character_glb.py --name cinnamoroll
python scripts\extract_character_glb.py --name cinnamoroll --list-outfits
python scripts\extract_character_glb.py --name cinnamoroll --outfit spookycelebration_lolita
python scripts\extract_character_glb.py --name cinnamoroll --all-outfits
python scripts\extract_character_glb.py --name hellokitty --outfit ccourt_wings
```

Extract all 19 curated Sanrio characters at once (~20 seconds):

```powershell
python scripts\extract_character_glb.py --all
```

Outputs are written to `extracted\characters\<slug>\character.glb` (self-contained GLB with embedded PNGs and animations), `textures\*.png`, `metadata.json`, and `extracted\characters\index.json`.

## Run the Web Character Viewer

```powershell
python server.py
```

Then open **<http://localhost:5173/web_character_viewer/>**.

Viewer features:
- Sidebar with search, BodyStyle tags, outfit counts, triangle/texture/animation stats, and on-demand extraction (`POST /api/extract`)
- **Live Outfit Switcher** in the top toolbar (`‹` / `›` buttons, dropdown with 317 official NPC outfits across 18 characters including all 31 Cinnamoroll outfits, `[` / `]` hotkeys, automatic on-demand extraction for unextracted `⚡` outfits, preserving camera, animation timestamp, and expression)
- Real decoded Unity animation playback with clip selector, timeline scrubber, speed control (`0.25x`–`2.0x`), play/pause/stop, loop, and smooth crossfades
- Live **Expression (Emote A–E)** switcher for eye & mouth face plates
- Turntable auto-rotate, Wireframe, Skeleton helper, and Reset camera controls
