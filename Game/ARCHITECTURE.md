# Cozy Island (`Game/`) — Architecture & Future-Agent Playbook

A lightweight, zero-build ES-module Three.js game foundation built for indefinite creative expansion. Core simulation logic (`Game/core/*`, `Game/systems/dialogue.js`, `Game/content/areas_manifest.js`, `Game/content/world_layout.js`) has **zero Three.js or DOM dependencies**, so it runs directly in Node.js (`npm test`, `npm run test:validate`).

For full design goals, mathematical acceptance criteria, and the v1 -> future vision roadmap, see [`Game/WORLD_AND_GAME_DESIGN.md`](./WORLD_AND_GAME_DESIGN.md).

---

## Future-Agent Playbook (End-to-End Creator Workflow)

When adding a new feature, prop, quest, NPC, district activity, or decoration set, follow this 8-step loop:

1. **Discover local assets** (3,911+ indexed HKIA environmental/prop bundles):
   ```powershell
   python scripts/asset_catalog.py index                # ~0.3s incremental scan
   python scripts/asset_catalog.py search musicbox      # filter by name/tag/category
   python scripts/asset_catalog.py extract <asset_id>   # extract GLB -> extracted/props/<id>/
   node tools/render_prop_thumbs.mjs                    # render 256x256 PNG thumbs
   ```
   Or browse visually at `http://localhost:5173/web_character_viewer/catalog.html` (with live search & 1-click extraction).
2. **Pass the Anti-Convergence Rubric first** (see below): design within one of the 6 future-agent content lanes and verify your activity differs from existing activities in at least **3 of 5 interaction dimensions**. Never clone `star_catch` or create another timed floating-pickup collector.
3. **Isolate as a Feature Pack & claim a Named Expansion Plot**:
   - Place new content in a self-contained pack under `Game/content/packs/<pack_name>.js` with namespaced IDs (`mypack.item`, `mypack.quest`, `mypack.activity`).
   - Claim a curated scenic clearing via `ctx.areaManager.claimPlot(...)` instead of hardcoding world coordinates, and return `() => plot.dispose()` from your area hook so disabling the pack leaves zero lingering props, colliders, interactables, or UI.
   - Use explicit `sizing: { mode: 'height'|'width'|'footprint'|'maxDimension'|'native'|'uniform', target, maxHeight?, flatOnGround? }` rules and register a recognizable procedural fallback via `assets.registerProceduralFallback(slug, builder)` so `?fallback=1` stays asset-free and attractive.
   - Reference example: [`Game/content/packs/tropical_music_box.js`](./content/packs/tropical_music_box.js).
4. **Use shared UI components**: Reuse `Game/ui/components.js` (`createCozyButton`, `createCozyBadge`, `createCozyTabs`, `createCozyPanel`, `createCozyItemCard`, `renderFlexibleActivityHud`) and tokens in `Game/styles.css`. See [`Game/ui/STYLE_GUIDE.md`](./ui/STYLE_GUIDE.md).
5. **Validate content registries & 0.20m spatial walkability**:
   ```powershell
   npm run test:validate
   ```
   Checks duplicate IDs, broken cross-references, item sizing configs, Named Expansion Plot spacing/pad/exclusion invariants, NPC/spawn/portal clearances, portal reachability, and a 0.20m spatial walkability BFS across the entire island — both with all packs ON and isolated packs OFF.
6. **Run deterministic Node unit & simulation tests**:
   ```powershell
   npm test
   ```
   Runs fixed-timestep locomotion physics tests, multi-primitive collision solver tests, terrain/bridge/plot/pickup-scale tests, content validator tests, save schema migration & reference-identity tests, real-time calendar rollover tests, and dormant feature-pack continuity tests.
7. **Playtest & run real-input Playwright acceptance**:
   - Ordinary playtest: `http://localhost:5173/Game/?saveKey=dev_try&fresh=1&time=day`
   - Gated Dev Tools playtest: `http://localhost:5173/Game/?debug=1&saveKey=dev_try&fresh=1&time=day`
   - Real-input automated browser acceptance (desktop keyboard/jump/glide/hover/bridge + mobile multitouch + fallback + feature toggle + 20-cycle resource disposal):
     ```powershell
     npm run test:browser
     ```
8. **Capture, visually inspect & deliver cleanly**:
   ```powershell
   npm run screenshots
   node tools/capture_screenshots.mjs --mode fallback --out reports/screenshots/fallback --compare reports/screenshots/latest
   ```
   Inspect desktop (`1280×800`) and mobile (`390×844`) PNGs in gitignored `reports/screenshots/`. Verify `git status` contains ZERO proprietary extracted files (`extracted/`, `reports/`, `node_modules/` are gitignored). Never write to the installed Steam game folder.

---

## Unified Island World & Districts

Cloudberry Island (`areaId: 'cloudberry_cove'`) is a single contiguous handcrafted multi-biome island with four connected districts walkable in a continuous loop without loading screens, plus Cinnamoroll's decoratable interior (`areaId: 'cottage_interior'`, `9.4 × 8.4m`):

| District (`districtId`) | Role & Elevation | Principal Landmarks & NPCs | Named Expansion Plot |
|---|---|---|---|
| `cloudberry_cove` | Home meadow (`Y ≈ 1.60`) | Mushroom cottage, heart mailbox, Pekkle, My Melody | `cove.music_nook` `(3.2, 7.4)` — reserved by `pack.tropical_music_box` |
| `blossom_garden` | Western orchard (`Y ≈ 2.50–4.0`) | Sakura pond, storybook well, swinging bench, stone fences, winding ascent | `garden.picnic` `(-10.0, 7.0)` |
| `cloudrest_heights` | Northern overlook (`Y ≈ 4.50–3.40`) | Crystal gazebo, pink/aqua cloud trees, crystal star, ocean vista | `heights.stargazer` `(3.0, -16.5)` |
| `starlight_beach` | Eastern shore (`Y ≈ 0.55`) | Wooden inlet bridge (`Y = 1.00`), short pier, palms, Hello Kitty, Pompompurin, properly scaled shells/starfish, `star_catch` clearing `(22, 7.5)` | `beach.shell_stage` `(27.0, -3.0)` |

---

## Folder Map

```text
Game/
├── index.html & styles.css      # Responsive desktop + mobile/touch HUD (62px contextual Jump/Glide/Land)
├── main.js                      # Thin bootstrap: URL flags, centralized save replacement, real inputs, loop
├── ui/
│   ├── components.js            # Shared cozy UI primitives & diffed flexible Activity HUD
│   └── STYLE_GUIDE.md           # Tokens, responsive touch rules, component examples
├── core/                        # Pure-JS simulation & contracts (zero Three.js / DOM deps except assets.js)
│   ├── locomotion.js            # Fixed-step (1/120s) state machine: GROUNDED/RISING/FALLING/GLIDING/HOVERING
│   ├── collision.js             # Multi-primitive (circle/box/segment) 4m-grid sweep & slide solver
│   ├── terrain.js               # Authoritative barycentric heightfield, decks, walkability & districts
│   ├── plots.js                 # Named Expansion Plot registry, validation, claim/release & transforms
│   ├── sizing.js                # Explicit prop sizing modes (height/width/footprint/maxDimension/native/uniform)
│   ├── events.js                # EventBus pub/sub
│   ├── save.js                  # Versioned SaveManager, WORLD_LAYOUT_VERSION=2 reconciliation, backups
│   ├── registry.js              # Central ContentRegistry (items, NPCs, quests, areas, activities)
│   ├── validator.js             # Content integrity, plot invariants & 0.20m spatial walkability BFS
│   ├── features.js              # Feature-pack flag manager with live saveData binding (dormant save safe)
│   ├── clock.js                 # GameClock (coordinated sky/fog/water/light palettes + smooth blends)
│   ├── game_state.js            # Inventory, Pearls, Friendship, Quests, Outfits, Props, Flags
│   ├── audio.js                 # Zero-dependency Web Audio cozy synth chimes
│   └── assets.js                # Immutable GLB template cache, explicit sizing & procedural fallbacks
├── systems/
│   ├── dialogue.js              # Pure-JS branching DialogueEngine (quests, gifts, actions)
│   ├── interaction.js           # Proximity context prompt system ([E] / tap)
│   ├── placement.js             # Persistent decoration placement & rotation
│   ├── activities.js            # Pluggable minigame ActivityRunner (timed & untimed)
│   ├── debug.js                 # Strictly gated ?debug=1 Dev Drawer & window.__DEBUG__ API
│   └── ui.js                    # Shared HUD, modals, dialogue, wardrobe, bag, district map, settings
├── world/
│   ├── character.js             # CinnamorollController (locomotion + 16 clips + procedural feel) & NpcActor
│   ├── camera_rig.js            # Fixed-yaw CozyCameraRig (damping, portrait framing, per-instance occlusion)
│   ├── disposal.js              # Scoped GPU ResourceScope & disposeObjectTree (preserves shared templates)
│   ├── area_manager.js          # Area lifecycle, PlotManager bridge, generation tokens, disposal, shadows
│   ├── prop_builders.js         # Sky dome, mushroom cottage, mailbox & full v1 procedural fallbacks
│   └── areas/
│       ├── cloudberry_cove.js   # Unified Cloudberry Island 3D builder driven by terrain.js & world_layout.js
│       └── cottage_interior.js  # Decoratable 9.4 x 8.4m indoor sanctuary with FlatRoomTerrain + wall colliders
└── content/
    ├── world_layout.js          # Pure-JS districts, 4 named plots, verified scenery specs & core colliders
    ├── areas_manifest.js        # Pure-JS area manifests (spawns, portals, forageables, Explore destinations)
    ├── items.js                 # Forageables (canonical pickup sizing), treats, placeable furniture
    ├── npcs.js                  # Data-driven NPCs with district placement, approaches & quests
    ├── quests.js                # Declarative multi-objective quests & rewards
    ├── activities.js            # Cloud Star Catch on Starlight Beach (starpickupvisual + stardustpickupvisual)
    └── packs/
        └── tropical_music_box.js # Sample isolated pack claiming `cove.music_nook` via Plot API
```

---

## Named Expansion Plot API

Feature packs claim curated scenic clearings instead of editing world coordinates directly:

```js
export function mountMyPack(ctx) {
  const plot = ctx.areaManager.claimPlot({
    plotId: 'garden.picnic',
    ownerId: 'pack.my_picnic',
    footprintRadius: 1.6,
    height: 2.1,
    tags: ['picnic'],
  });

  plot.placeProp({
    slug: 'meadow_bench',
    localX: 0,
    localZ: 0,
    footprintRadius: 0.9,
    sizing: { mode: 'width', target: 1.85 },
  });

  plot.addCollider({
    type: 'box',
    localX: 0,
    localZ: 0,
    halfX: 0.9,
    halfZ: 0.45,
    height: 0.9,
    blocksFlight: false,
  });

  plot.addInteractable({
    id: 'my_picnic.spot',
    localX: 0,
    localZ: 0.8,
    radius: 1.8,
    label: 'Arrange Picnic',
    icon: '🧺',
    onInteract: () => ctx.events.emit('activity:requestStart', { activityId: 'my_picnic.arrange' }),
  });

  return () => plot.dispose();
}
```

Available methods on `areaManager`:
- `areaManager.listPlots({ districtId, tags, onlyAvailable })`
- `areaManager.getPlot(plotId)`
- `areaManager.claimPlot({ plotId, ownerId, footprintRadius, height, tags })` -> returns scoped handle (`toWorld`, `groundAt`, `placeProp`, `addCollider`, `addInteractable`, `addCleanup`, `dispose`)
- `areaManager.releasePlot(plotId, ownerId)`

---

## Future-Agent Content Lanes & Anti-Convergence Rubric

Future packs should expand Cloudberry Island along these **6 distinct content lanes**:

1. **Environmental puzzles and secrets** — *Observe, interpret, arrange, reveal* (e.g., shadow alignment ornaments, wind-chime sequence clues, fountain routing).
2. **NPC hangouts, routines and quests** — *Visit, converse, accompany, choose, remember* (personality-driven shared moments with Sanrio friends).
3. **Untimed cozy activities** — *Compose, tend, prepare, experiment, relax* (bouquet harmony, cinnamon-roll decorating, melody composition, tea tray prep — no countdown pressure).
4. **Scenic photography** — *Frame, pose, discover, capture* (postcard viewpoints, lighting/composition goals).
5. **Unlockable landmarks and seasonal plaza takeovers** — *Restore, decorate, transform, celebrate* (persistent visual changes on claimed clearings without blocking paths).
6. **Furniture and wardrobe sets** — *Collect, combine, personalize, display* (coherent cottage & outfit collections).

### Anti-Convergence Rubric (Mandatory Before Adding an Activity)

**Do not clone `star_catch`.** Never create another timed shell, lantern, star, or floating-item collection minigame. Before implementing any new activity, verify its 5-part interaction signature:
1. **Primary verb** (what the player actually does)
2. **Decision** (what meaningful choice or inference the player makes)
3. **Spatial structure** (where and how the interaction unfolds)
4. **Completion condition** (what ends the experience)
5. **Reward** (what visibly changes afterward)

A new activity **must differ in at least 3 of 5 dimensions**, including either the **primary verb** or **decision**, and must have a clean disabled state that leaves the island fully navigable.

---

## URL Playtest & Automation Parameters

| Parameter | Purpose |
|---|---|
| `?debug=1` (or `localStorage.cozy_debug=1`) | Mounts the collapsible `🛠️ Dev` drawer and `window.__DEBUG__` API. **Zero debug UI or globals exist in ordinary play.** |
| `?saveKey=<name>` | Isolates `localStorage` save slot for playtesting or Playwright runs without touching the default save. |
| `?fresh=1` | Resets the targeted `saveKey` to a clean starter save on load. |
| `?fallback=1` | Forces procedural prop fallbacks (skips `/extracted/props/` GLBs) to verify asset-free rendering. |
| `?time=morning\|day\|golden\|starlight` | Locks initial cozy lighting phase for deterministic screenshots and testing. |
| `?disable=<packId>` / `?enable=<packId>` | Overrides feature-pack enablement for testing pack isolation & dormant save preservation. |

---

## Save Compatibility, Safety & Migrations

- Saves live in `localStorage` under `cozy_island_save_v1` (or `?saveKey=...`) with `schemaVersion: 1` and `world.layoutVersion: 2` (`Game/core/save.js`).
- `replaceActiveSave(nextData)` in `Game/main.js` keeps `gameState.data`, `clock.data`, and `features.saveData` strictly bound to the exact same active save object across load, reset, and import.
- `reconcileWorldLayout(data)` safely migrates older starter-island saves (`layoutVersion < 2` or removed standalone `starlight_beach` area) onto unified Cloudberry Island coordinates while preserving pearls, outfits, quests, inventory, and cottage furniture.
- **Corruption & future-version safety**: Corrupt JSON or unsupported newer `schemaVersion` stores a non-destructive backup (`__backup_corrupt` / `__backup_future_vN`) and reports a warning banner. `safeImportJson(raw)` validates imports before applying them.
