# Cozy Island (`Game/`) — Architecture & Future-Agent Playbook

A lightweight, zero-build ES-module Three.js game foundation built for indefinite creative expansion. Core simulation logic (`Game/core/`, `Game/systems/dialogue.js`, `Game/content/areas_manifest.js`) has **zero Three.js or DOM dependencies**, so it runs directly in Node.js (`npm test`, `npm run test:validate`).

---

## Future-Agent Playbook (End-to-End Creator Workflow)

When adding a new feature, prop, quest, NPC, area, or activity, follow this 8-step loop:

1. **Discover local assets** (3,911+ indexed HKIA environmental/prop bundles):
   ```powershell
   python scripts/asset_catalog.py index --refresh      # ~0.3s incremental scan
   python scripts/asset_catalog.py search musicbox      # filter by name/tag/category
   python scripts/asset_catalog.py extract <asset_id>   # extract GLB -> extracted/props/<id>/
   node tools/render_prop_thumbs.mjs                    # render 256x256 PNG thumbs
   ```
   Or browse visually at `http://localhost:5173/web_character_viewer/catalog.html` (with live search & 1-click extraction).
2. **Invent & isolate**: Put new content into a self-contained feature pack under `Game/content/packs/<pack_name>.js` with namespaced IDs (e.g., `mypack.item_id`, `mypack.quest_id`, `mypack.activity_id`) and a `defaultEnabled: true` pack definition. Always register a lightweight procedural fallback via `assets.registerProceduralFallback(slug, builder)` so the pack works even without local HKIA files (`?fallback=1`).
   - Reference example: [`Game/content/packs/tropical_music_box.js`](./content/packs/tropical_music_box.js).
3. **Use shared UI components**: Reuse `Game/ui/components.js` (`createCozyButton`, `createCozyBadge`, `createCozyTabs`, `createCozyPanel`, `createCozyItemCard`, `renderFlexibleActivityHud`) and tokens in `Game/styles.css`. See [`Game/ui/STYLE_GUIDE.md`](./ui/STYLE_GUIDE.md).
4. **Validate content registries**:
   ```powershell
   npm run test:validate
   ```
   Checks duplicate IDs, broken item/NPC/quest/area/activity/portal/spawn references, invalid objectives/rewards, and BFS area reachability (supporting `secret: true` / `gated: true`), both with all packs ON and isolated packs OFF.
5. **Run unit & migration tests**:
   ```powershell
   npm test
   ```
   Runs core gameplay simulation, content validator tests, save schema migration & corruption recovery tests, real-time calendar rollover tests, and dormant feature-pack continuity tests.
6. **Playtest with gated Dev Tools & Playwright**:
   - Interactive browser playtest: `http://localhost:5173/Game/?debug=1&saveKey=dev_try&fresh=1&time=day`
   - Automated browser smoke tests (desktop + mobile/touch + fallback + feature toggle):
     ```powershell
     npm run test:browser
     ```
7. **Capture & inspect visual verification screenshots**:
   ```powershell
   npm run screenshots                                                             # local assets -> reports/screenshots/latest/
   node tools/capture_screenshots.mjs --mode fallback --out reports/screenshots/fallback --compare reports/screenshots/latest
   ```
   Inspect key desktop (`1280×800`) and mobile (`390×844`) PNGs in gitignored `reports/screenshots/` to verify layout, framing, UI overlap, and fallback silhouettes.
8. **Deliver cleanly**: Verify `git status` contains ZERO proprietary extracted files (`extracted/`, `reports/env_asset_catalog.json`, `reports/screenshots/`, `node_modules/` are all gitignored). Never write to the installed Steam game folder.

---

## Folder Map

```text
Game/
├── index.html & styles.css      # Responsive desktop + mobile/touch HUD & modal shell
├── main.js                      # Thin bootstrap: URL flags, packs, game loop, gated debug tools
├── ui/
│   ├── components.js            # Shared cozy UI primitives & diffed flexible Activity HUD
│   └── STYLE_GUIDE.md           # Tokens, responsive touch rules, component examples
├── core/
│   ├── events.js                # EventBus pub/sub
│   ├── save.js                  # Versioned SaveManager (safeImportJson, backups, migrations)
│   ├── registry.js              # Central ContentRegistry (items, NPCs, quests, areas, activities)
│   ├── validator.js             # Content integrity & reachability validator
│   ├── features.js              # Namespaced content-pack flag manager (dormant save safe)
│   ├── clock.js                 # GameClock (cozy/realtime modes, daily calendar rollover)
│   ├── game_state.js            # Inventory, Pearls, Friendship, Quests, Outfits, Props, Flags
│   ├── audio.js                 # Zero-dependency Web Audio cozy synth chimes
│   └── assets.js                # GLB loader & cache with procedural fallbacks + diagnostics
├── systems/
│   ├── dialogue.js              # Data-driven branching DialogueEngine (quests, gifts, actions)
│   ├── interaction.js           # Proximity context prompt system ([E] / tap)
│   ├── placement.js             # Persistent decoration placement & rotation
│   ├── activities.js            # Pluggable minigame ActivityRunner (timed & untimed)
│   ├── debug.js                 # Strictly gated ?debug=1 Dev Drawer & window.__DEBUG__ API
│   └── ui.js                    # Shared HUD, modals, dialogue, wardrobe, bag, map, settings
├── world/
│   ├── character.js             # Playable CinnamorollController & data-driven NpcActor
│   ├── area_manager.js          # Multi-area loading, fade transitions, areaHooks, props
│   ├── prop_builders.js         # Shared textures, cottage/trees/pier builders & procedural fallbacks
│   └── areas/
│       ├── cloudberry_cove.js   # Main island hub (cottage portal, pier portal, Cloudberries)
│       ├── cottage_interior.js  # Decoratable indoor sanctuary
│       └── starlight_beach.js   # Crescent beach (Seashells/Starfish, Hello Kitty, Pompompurin)
└── content/
    ├── areas_manifest.js        # Pure-JS area manifests (spawns, portals, forageables) for Node validation
    ├── items.js                 # Forageables, treats, placeable HKIA furniture/decorations
    ├── npcs.js                  # Data-driven NPCs, favorite gifts, quests, dialogue branches
    ├── quests.js                # Declarative multi-objective quests & rewards
    ├── activities.js            # Pluggable minigames (Cloud Star Catch)
    └── packs/
        └── tropical_music_box.js # Sample isolated content pack (pack.tropical_music_box)
```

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

## Extension Recipes (Plug In Without Rewriting Core)

### 1. Isolated Feature Pack (Recommended Default)
Create `Game/content/packs/<my_pack>.js` exporting `createMyPack({ THREE = null } = {})`:
```js
export function createMyPack({ THREE = null } = {}) {
  return {
    id: 'pack.my_pack',
    name: 'My Cozy Pack',
    description: 'Adds a prop, quest, and chill activity.',
    defaultEnabled: true,
    register({ registry, assets, areaHooks }) {
      registry.registerItems([/* namespaced items */]);
      registry.registerQuests([/* namespaced quests with giverNpcId */]);
      registry.registerActivity(/* timed or untimed activity */);
      if (assets && THREE) {
        assets.registerProceduralFallback('my_prop_slug', () => new THREE.Group());
      }
      if (areaHooks) {
        areaHooks.push({
          areaId: 'cloudberry_cove',
          async mount({ areaContainer, assets: am, getGroundHeight, addInteractable, addCollider, events }) {
            // Optional world prop / shrine spawn
          },
        });
      }
    },
  };
}
```
Register it in `Game/main.js` and `tools/validate_content.mjs` with `features.registerPack(...)`. Players can toggle it in Settings or via `?disable=pack.my_pack`; disabling removes its items/quests/activities/hooks cleanly while preserving any saved flags/inventory/scores as dormant data.

### 2. Adding a New Area / Scene
1. Add the area's pure-JS manifest (`id`, `name`, `spawns`, `portals`, `forageSpawns`, optional `secret: true` or `gated: true`) to `Game/content/areas_manifest.js` so `tools/validate_content.mjs` validates all portal & spawn links in Node without Three.js.
2. Create `Game/world/areas/<my_area>.js` spreading `...AREA_MANIFESTS.<my_area>` plus its `build({ shadowTex, notify, assets })` method, and register via `registry.registerArea(...)` in `Game/main.js`.

### 3. Flexible Activity HUD (Timed or Untimed)
Return any combination of fields from `instance.getHudState()`:
- Timed score minigames: `{ title, score, timeLeft }`
- Untimed/chill/puzzle/melody minigames: `{ title, pills: [{ text, accent }], progress: { current, max }, primaryAction: { label, onClick } }`
`renderFlexibleActivityHud` in `Game/ui/components.js` diffs state signatures automatically so buttons remain stable across frames.

---

## Save Compatibility, Safety & Migrations

- Saves live in `localStorage` under `cozy_island_save_v1` (or `?saveKey=...`) with `schemaVersion: 1` (`Game/core/save.js`).
- `migrateSaveData(raw)` runs sequential version migrations (`MIGRATIONS[v] -> v + 1`), preserves custom/pack keys, and never resurrects explicitly deleted inventory items or removed feature-pack state.
- **Corruption & future-version safety**: Loading corrupt JSON or an unsupported newer `schemaVersion` never silently wipes user data — `SaveManager.load()` stores a non-destructive backup (`<key>__backup_corrupt` or `<key>__backup_future_vN`) and reports a warning banner. `safeImportJson(raw)` validates imports before applying them.
- **Real-time calendar rollover**: `GameClock.checkRealtimeRollover()` detects calendar date changes (`YYYY-MM-DD`) in `realtime` mode and triggers `clock:newDay` so daily forageables and NPC chat flags refresh reliably.
- To evolve the schema safely: increment `SAVE_SCHEMA_VERSION`, add `MIGRATIONS[oldVersion]`, and add a fixture test in `tests/save_migration.test.mjs`.
