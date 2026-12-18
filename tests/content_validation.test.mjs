import test from 'node:test';
import assert from 'node:assert/strict';

import { EventBus } from '../Game/core/events.js';
import { ContentRegistry } from '../Game/core/registry.js';
import { FeatureManager } from '../Game/core/features.js';
import { SaveManager } from '../Game/core/save.js';
import { GameState } from '../Game/core/game_state.js';
import { validateContent, validateRegistry } from '../Game/core/validator.js';

import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { QUESTS } from '../Game/content/quests.js';
import { ALL_AREA_MANIFESTS } from '../Game/content/areas_manifest.js';
import { createTropicalMusicBoxPack, TROPICAL_MUSIC_BOX_PACK_ID } from '../Game/content/packs/tropical_music_box.js';
import { createLuckyLanternPack, LUCKY_LANTERN_PACK_ID } from '../Game/content/packs/lucky_lantern_festival.js';

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

test('Real repository content validates with zero errors both with sample pack ON and OFF', () => {
  for (const enabled of [true, false]) {
    const registry = new ContentRegistry();
    registry.registerItems(ITEMS);
    registry.registerNpcs(NPCS);
    registry.registerQuests(QUESTS);
    ALL_AREA_MANIFESTS.forEach((a) => registry.registerArea(a));
    registry.registerActivity({ id: 'star_catch', title: 'Cloud Star Catch' });

    const features = new FeatureManager({
      urlOverrides: new Map([
        [TROPICAL_MUSIC_BOX_PACK_ID, enabled],
        [LUCKY_LANTERN_PACK_ID, enabled],
      ]),
    });
    features.registerPack(createTropicalMusicBoxPack());
    features.registerPack(createLuckyLanternPack());
    features.applyEnabledPacks({ registry });

    const report = validateRegistry(registry);
    assert.equal(report.ok, true, `Validation failed (enabled=${enabled}): ${report.errors.join('; ')}`);
    assert.equal(Boolean(registry.getItem('tmb.tropical_music_box')), enabled);
    assert.equal(Boolean(registry.getQuest('tmb.sound_of_the_cove')), enabled);
    assert.equal(Boolean(registry.getItem('lucky_lantern.glowing_lantern')), enabled);
    assert.equal(Boolean(registry.getQuest('lucky_lantern.festival_glow')), enabled);
    assert.equal(Boolean(registry.getActivity('lucky_lantern.lantern_hunt')), enabled);
  }
});

test('Validator detects duplicate IDs, broken references, invalid objectives, and unreachable areas', () => {
  const report = validateContent({
    items: [
      { id: 'berry', name: 'Berry' },
      { id: 'berry', name: 'Duplicate Berry' },
    ],
    npcs: [
      {
        id: 'pal',
        name: 'Pal',
        areaId: 'missing_area',
        favoriteItems: ['ghost_item'],
        questIds: ['ghost_quest'],
        branches: [{ label: 'Play', action: { type: 'start_activity', activityId: 'missing_act' } }],
      },
    ],
    quests: [
      {
        id: 'bad_q',
        title: 'Broken Quest',
        giverNpcId: 'nobody',
        objectives: [{ id: 'o1', type: 'collect', itemId: 'ghost_item', count: 0 }],
        rewards: { pearls: -10, items: [{ id: 'ghost_item', count: 1 }] },
      },
    ],
    areas: [
      {
        id: 'cloudberry_cove',
        name: 'Cove',
        spawns: { default: [0, 0, 0] },
        portals: [{ id: 'p1', targetArea: 'secret_room', targetSpawn: 'missing_spawn' }],
      },
      { id: 'secret_room', name: 'Secret', secret: true, spawns: { default: [0, 0, 0] } },
      { id: 'orphan_island', name: 'Orphan', spawns: { default: [0, 0, 0] } },
    ],
    activities: [],
  });

  assert.equal(report.ok, false);
  const joined = report.errors.join('\n');
  assert.match(joined, /Duplicate id 'berry'/);
  assert.match(joined, /unknown area 'missing_area'/);
  assert.match(joined, /Favorite item 'ghost_item'/);
  assert.match(joined, /unknown quest 'ghost_quest'/);
  assert.match(joined, /unknown activity 'missing_act'/);
  assert.match(joined, /missing spawn 'missing_spawn'/);
  assert.match(joined, /must have count > 0/);
  assert.match(joined, /rewards\.pearls must be a non-negative/);
  assert.match(joined, /orphan_island.*Unreachable/);

  // Secret area without a valid portal should NOT be flagged as an unreachable error
  assert.doesNotMatch(joined, /secret_room.*Unreachable/);
});

test('Disabling a feature pack preserves dormant player progress without data loss and restores cleanly', () => {
  const storage = new MemoryStorage();

  // Session 1: Pack ENABLED — player finishes quest, gets Tropical Music Box, places one, keeps another
  const buildSession = (packEnabled) => {
    const events = new EventBus();
    const sm = new SaveManager({ storage, key: 'test_feature_dormancy' });
    const data = sm.load();
    const registry = new ContentRegistry();
    registry.registerItems(ITEMS);
    registry.registerNpcs(NPCS);
    registry.registerQuests(QUESTS);
    ALL_AREA_MANIFESTS.forEach((a) => registry.registerArea(a));
    registry.registerActivity({ id: 'star_catch', title: 'Cloud Star Catch' });

    const features = new FeatureManager({
      saveData: data,
      urlOverrides: new Map([
        [TROPICAL_MUSIC_BOX_PACK_ID, packEnabled],
        [LUCKY_LANTERN_PACK_ID, packEnabled],
      ]),
      events,
    });
    features.registerPack(createTropicalMusicBoxPack());
    features.registerPack(createLuckyLanternPack());
    features.applyEnabledPacks({ registry });
    const state = new GameState({ saveManager: sm, registry, events, initialData: data });
    return { sm, registry, features, state };
  };

  const s1 = buildSession(true);
  s1.state.startQuest('tmb.sound_of_the_cove');
  s1.state.setFlag('tmb.played_full_melody', true);
  assert.equal(s1.state.completeQuest('tmb.sound_of_the_cove').ok, true);
  s1.state.addItem('tmb.tropical_music_box', 1); // now has 2
  const placed = s1.state.placeDecoration('cottage_interior', 'tmb.tropical_music_box', 1.0, 1.0, 0);
  assert.ok(placed);
  assert.equal(s1.state.getItemCount('tmb.tropical_music_box'), 1);

  // Session 2: Pack DISABLED — save loads cleanly, core works, dormant items/quests/props are untouched!
  const s2 = buildSession(false);
  assert.equal(s2.registry.getItem('tmb.tropical_music_box'), null);
  assert.equal(s2.state.getInventoryEntries().some((e) => e.id === 'tmb.tropical_music_box'), false);
  // Raw save STILL preserves dormant progress!
  assert.equal(s2.state.data.inventory['tmb.tropical_music_box'], 1);
  assert.ok(s2.state.data.quests.completed.includes('tmb.sound_of_the_cove'));
  assert.ok(s2.state.getPlacedProps('cottage_interior').some((p) => p.uid === placed.uid));
  // Playing core game while pack disabled saves without erasing dormant fields
  s2.state.addPearls(10);
  s2.sm.saveNow(s2.state.data);

  // Session 3: Pack RE-ENABLED — player's music box, quest completion, and placed prop are all right back!
  const s3 = buildSession(true);
  assert.equal(s3.state.getItemCount('tmb.tropical_music_box'), 1);
  assert.equal(s3.state.getQuestStatus('tmb.sound_of_the_cove'), 'completed');
  assert.ok(s3.state.getPlacedProps('cottage_interior').some((p) => p.uid === placed.uid));
});

test('Lucky Lantern Festival pack registers isolated content and preserves dormant lantern progress', () => {
  const storage = new MemoryStorage();

  const buildSession = (packEnabled) => {
    const events = new EventBus();
    const sm = new SaveManager({ storage, key: 'test_lucky_lantern_dormancy' });
    const data = sm.load();
    const registry = new ContentRegistry();
    registry.registerItems(ITEMS);
    registry.registerNpcs(NPCS);
    registry.registerQuests(QUESTS);
    ALL_AREA_MANIFESTS.forEach((a) => registry.registerArea(a));
    registry.registerActivity({ id: 'star_catch', title: 'Cloud Star Catch' });

    const features = new FeatureManager({
      saveData: data,
      urlOverrides: new Map([[LUCKY_LANTERN_PACK_ID, packEnabled]]),
      events,
    });
    features.registerPack(createLuckyLanternPack());
    features.applyEnabledPacks({ registry });
    const state = new GameState({ saveManager: sm, registry, events, initialData: data });
    return { sm, registry, features, state };
  };

  // Session 1: pack enabled — hunt the lanterns, finish the quest, place the reward.
  const s1 = buildSession(true);
  assert.ok(s1.registry.getItem('lucky_lantern.glowing_lantern'));
  assert.ok(s1.registry.getActivity('lucky_lantern.lantern_hunt'));
  s1.state.startQuest('lucky_lantern.festival_glow');
  s1.state.setFlag('lucky_lantern.hunt_completed', true);
  s1.state.recordActivityScore('lucky_lantern.lantern_hunt', 8);
  assert.equal(s1.state.completeQuest('lucky_lantern.festival_glow').ok, true);
  const placed = s1.state.placeDecoration('cloudberry_cove', 'lucky_lantern.glowing_lantern', 2.5, 0, -2.5);
  assert.ok(placed);

  // Session 2: pack disabled — content is unregistered but dormant save data survives.
  const s2 = buildSession(false);
  assert.equal(s2.registry.getItem('lucky_lantern.glowing_lantern'), null);
  assert.equal(s2.registry.getActivity('lucky_lantern.lantern_hunt'), null);
  assert.ok(s2.state.data.quests.completed.includes('lucky_lantern.festival_glow'));
  assert.ok(s2.state.getPlacedProps('cloudberry_cove').some((p) => p.uid === placed.uid));
  s2.state.addPearls(10);
  s2.sm.saveNow(s2.state.data);

  // Session 3: pack re-enabled — the player's lantern & quest progress are intact.
  const s3 = buildSession(true);
  assert.equal(s3.state.getQuestStatus('lucky_lantern.festival_glow'), 'completed');
  assert.ok(s3.state.getPlacedProps('cloudberry_cove').some((p) => p.uid === placed.uid));
});
