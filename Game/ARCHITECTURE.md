# Cozy Island (`Game/`) — Architecture & Future-Agent Extension Guide

A lightweight, zero-build ES-module Three.js game foundation built for indefinite creative expansion. Core simulation logic (`Game/core/` and `Game/systems/dialogue.js`) has **zero Three.js or DOM dependencies**, so it is directly unit-tested in Node.js (`node --test tests/game_core.test.mjs`).

---

## Folder Map

```text
Game/
├── index.html & styles.css      # Responsive desktop + mobile/touch HUD & modal shell
├── main.js                      # Thin bootstrap: registers content packs & runs game loop
├── core/
│   ├── events.js                # EventBus pub/sub
│   ├── save.js                  # Versioned SaveManager (localStorage + JSON export/import + migrations)
│   ├── registry.js              # Central ContentRegistry (items, NPCs, quests, areas, activities)
│   ├── clock.js                 # GameClock (day/time phases, lighting palettes, daily rollover)
│   ├── game_state.js            # Inventory, Pearls, Friendship, Quests, Outfits, Placed Props, Flags
│   ├── audio.js                 # Zero-dependency Web Audio cozy synth chimes
│   └── assets.js                # GLB loader & cache with automatic procedural fallbacks
├── systems/
│   ├── dialogue.js              # Data-driven branching DialogueEngine (quests, gifts, actions)
│   ├── interaction.js           # Proximity context prompt system ([E] / tap)
│   ├── placement.js             # Persistent decoration placement & rotation
│   ├── activities.js            # Pluggable minigame ActivityRunner
│   └── ui.js                    # Shared HUD, modals, dialogue, wardrobe, bag, map, settings
├── world/
│   ├── character.js             # Playable CinnamorollController & data-driven NpcActor
│   ├── area_manager.js          # Multi-area loading, fade transitions, forageables, placed props
│   ├── prop_builders.js         # Shared textures, cottage/trees/pier builders & procedural fallbacks
│   └── areas/
│       ├── cloudberry_cove.js   # Main island hub (cottage portal, pier portal, Cloudberries)
│       ├── cottage_interior.js  # Decoratable indoor sanctuary
│       └── starlight_beach.js   # Crescent beach (Seashells/Starfish, Hello Kitty, Pompompurin)
└── content/
    ├── items.js                 # Forageables, treats, placeable HKIA furniture/decorations
    ├── npcs.js                  # Data-driven NPCs, favorite gifts, quests, dialogue branches
    ├── quests.js                # Declarative multi-objective quests & rewards
    └── activities.js            # Pluggable minigames (Cloud Star Catch)
```

---

## Extension Recipes (Plug In Without Rewriting Core)

### 1. Add a New Item or Placeable Decoration
Add an object to `Game/content/items.js`:
```js
{
  id: 'starry_lantern',
  name: 'Starry Lantern',
  icon: '🏮',
  category: 'decoration',
  giftable: false,
  placeable: true,
  propSlug: 'starry_lantern', // matches extracted/props/<slug>/prop.glb if present
  targetHeight: 1.4,
  colliderRadius: 0.45,
  description: 'Soft glowing beach lantern.',
}
```
Optionally register a procedural fallback in `registerProceduralPropFallbacks(assets)` (`Game/world/prop_builders.js`) so it still renders if proprietary local GLBs aren't extracted.

### 2. Add a New NPC & Branching Quest
1. Add the NPC to `Game/content/npcs.js` (`id`, `name`, `glbUrl`, `areaId`, `position`, `favoriteItems`, `questIds`, `branches`).
2. Add the quest to `Game/content/quests.js` (`id`, `title`, `giverNpcId`, `objectives`, `rewards`, `dialogue`).
   - Supported objective types out of the box: `collect` (inventory count), `flag` (world flag), `place_area` (placed prop count in an area), `activity_score` (minigame high score).
   - Rewards automatically grant `pearls`, `friendship`, `items`, `outfits`, and `flag`.
3. `AreaManager` automatically spawns the NPC in its `areaId`, displays a floating `!` / `?` quest beacon above its head, and wires `[E] Talk to <Name>` into `DialogueEngine`.

### 3. Add a New Area / Scene
Create `Game/world/areas/my_area.js` exporting an Area definition:
```js
export const MY_AREA = {
  id: 'gemstone_meadow',
  name: 'Gemstone Meadow',
  icon: '💎',
  allowFly: true,
  outdoorLighting: true,
  spawns: { default: [0, 0, 0] },
  forageSpawns: [{ id: 'gem_1', itemId: 'cloudberry', x: 3, z: -2, pearlBonus: 3 }],
  portals: [{ id: 'back_cove', x: 0, z: 8, radius: 1.6, label: 'Back to Cloudberry Cove', targetArea: 'cloudberry_cove', targetSpawn: 'default' }],
  build({ shadowTex, notify, assets }) {
    return { root, groundMesh, colliders, extraInteractables: [], getGroundHeight: () => 0, clampPosition: (x, z) => ({ x, z }), getPlayBounds: () => ({ centerX: 0, centerZ: 0, radius: 8 }), update(dt, elapsed) {} };
  },
};
```
Register it in `Game/main.js` with `registry.registerArea(MY_AREA)`. It immediately appears in the **Explore / Map** drawer, supports portal transitions, forageables, NPCs, and persistent placed decorations!

### 4. Add a New Activity / Minigame
Create an activity object with `id`, `title`, `subtitle`, and `createInstance({ scene, state, events, sound, getGroundHeight, getPlayBounds, finish })` returning `{ start(), update(dt, elapsed, playerPos, playerHover), getHudState(), dispose() }`, then register via `registry.registerActivity(...)`. It automatically appears in the Explore menu and can be launched from any NPC dialogue branch via `{ type: 'start_activity', activityId }`.

---

## Local HKIA Prop & Character Asset Workflow

**Never modify the installed game folder.** All extracted assets live under gitignored `extracted/`:

```powershell
# Extract curated cozy furniture, decorations & pickups -> extracted/props/<slug>/prop.glb
python scripts/extract_prop_glb.py --curated

# Extract any specific local HKIA prop bundle
python scripts/extract_prop_glb.py --bundle l_decor_dreamy_armchair --slug dreamy_armchair

# Extract characters / outfits -> extracted/characters/<slug>/character.glb
python scripts/extract_character_glb.py --name cinnamoroll --all-outfits
```

`server.py` exposes `GET /api/props` and `GET /api/characters`. `AssetManager.createPropInstance(slug)` automatically loads `/extracted/props/<slug>/prop.glb` when present and falls back cleanly to procedural Three.js geometry otherwise.

---

## Save Compatibility & Schema Migrations

- Saves live in `localStorage` under `cozy_island_save_v1` with `schemaVersion: 1` (`Game/core/save.js`).
- `migrateSaveData(raw)` runs sequential version migrations (`MIGRATIONS[v] -> v + 1`) and deep-merges missing default keys while preserving any custom keys added by future content packs.
- To evolve the save schema safely: increment `SAVE_SCHEMA_VERSION`, add a `MIGRATIONS[oldVersion]` transformer, and add a regression test in `tests/game_core.test.mjs`.
