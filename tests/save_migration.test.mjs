import test from 'node:test';
import assert from 'node:assert/strict';

import { EventBus } from '../Game/core/events.js';
import {
  SaveManager,
  SAVE_SCHEMA_VERSION,
  WORLD_LAYOUT_VERSION,
  createDefaultSaveData,
  migrateSaveData,
  reconcileWorldLayout,
} from '../Game/core/save.js';
import { FeatureManager } from '../Game/core/features.js';
import { GameClock } from '../Game/core/clock.js';
import { GameState } from '../Game/core/game_state.js';
import { ContentRegistry } from '../Game/core/registry.js';
import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { QUESTS } from '../Game/content/quests.js';
import { createTropicalMusicBoxPack, TROPICAL_MUSIC_BOX_PACK_ID } from '../Game/content/packs/tropical_music_box.js';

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

// Representative schema fixtures
const FIXTURE_V0_LEGACY = {
  schemaVersion: 0,
  player: {
    areaId: 'starlight_beach',
    position: [2.5, 0, -1.2],
    outfitId: 'ccourt_wings',
    pearls: 112,
    unlockedOutfits: ['default', 'ccourt_wings'],
  },
  inventory: {
    // Starter cinnamoroll_planter intentionally deleted (must NOT resurrect!)
    seashell: 3,
  },
  quests: {
    active: { hellokitty_shells: { startedDay: 1, progress: {} } },
    completed: ['pekkle_cloudberries'],
  },
  world: {
    flags: { visited_beach: true, custom_secret_door: true },
    collectedSpawns: { cloudberry_cove: { cove_berry_1: 1 } },
    placedProps: {
      cloudberry_cove: [{ uid: 'custom_1', itemId: 'cottage_lamp', x: 1.2, z: 2.3, rotY: 0.5 }],
      cottage_interior: [],
    },
  },
  futureModNamespace: { highScore: 9001, badge: 'star_baker' },
};

const FIXTURE_FUTURE_V99 = {
  schemaVersion: 99,
  player: { pearls: 9999, areaId: 'cloud_palace' },
  inventory: { star_fragment: 12 },
};

test('v0 legacy fixture migrates cleanly to current schema without resurrecting deleted inventory or losing custom keys', () => {
  const migrated = migrateSaveData(FIXTURE_V0_LEGACY, { strict: true });
  assert.equal(migrated.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(migrated.player.areaId, 'starlight_beach');
  assert.equal(migrated.player.outfitId, 'ccourt_wings');
  assert.equal(migrated.player.pearls, 112);

  // Deleted starter item must NOT come back
  assert.equal(migrated.inventory.cinnamoroll_planter, undefined);
  assert.equal(migrated.inventory.seashell, 3);

  // Quests, placements, flags, and custom keys preserved
  assert.deepEqual(migrated.quests.completed, ['pekkle_cloudberries']);
  assert.ok(migrated.quests.active.hellokitty_shells);
  assert.equal(migrated.world.placedProps.cloudberry_cove.length, 1);
  assert.equal(migrated.world.placedProps.cottage_interior.length, 0);
  assert.equal(migrated.world.flags.custom_secret_door, true);
  assert.deepEqual(migrated.futureModNamespace, { highScore: 9001, badge: 'star_baker' });

  // Newly added v1 fields populated with safe defaults
  assert.deepEqual(migrated.features, {});
  assert.equal(migrated.clock.lastRealDate, null);
});

test('Unsupported newer schema version (v99) recovers safely on load and preserves a backup without silent loss', () => {
  const storage = new MemoryStorage();
  const rawFuture = JSON.stringify(FIXTURE_FUTURE_V99);
  storage.setItem('test_save_future', rawFuture);

  const sm = new SaveManager({ storage, key: 'test_save_future' });
  const loaded = sm.load();

  assert.equal(sm.lastLoadStatus.status, 'unsupported_future_version');
  assert.equal(sm.lastLoadStatus.backupKey, 'test_save_future__backup_future_v99');
  assert.equal(storage.getItem('test_save_future__backup_future_v99'), rawFuture);
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
});

test('Corrupt localStorage JSON recovers cleanly and preserves raw backup', () => {
  const storage = new MemoryStorage();
  storage.setItem('test_save_corrupt', '{not valid json!!!');

  const sm = new SaveManager({ storage, key: 'test_save_corrupt' });
  const loaded = sm.load();

  assert.equal(sm.lastLoadStatus.status, 'corrupt_recovered');
  assert.equal(storage.getItem('test_save_corrupt__backup_corrupt'), '{not valid json!!!');
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
});

test('safeImportJson rejects malformed, non-object, empty, and future-version inputs without overwriting active save', () => {
  const storage = new MemoryStorage();
  const sm = new SaveManager({ storage, key: 'test_safe_import' });
  const active = createDefaultSaveData();
  active.player.pearls = 88;
  sm.saveNow(active);

  assert.equal(sm.safeImportJson('').ok, false);
  assert.equal(sm.safeImportJson('{broken').code, 'INVALID_JSON');
  assert.equal(sm.safeImportJson('[1, 2, 3]').ok, false);
  assert.equal(sm.safeImportJson(JSON.stringify(FIXTURE_FUTURE_V99)).code, 'UNSUPPORTED_FUTURE_VERSION');

  // Active save remains completely untouched!
  const reloaded = sm.load();
  assert.equal(reloaded.player.pearls, 88);

  // Valid legacy import succeeds cleanly
  const okRes = sm.safeImportJson(JSON.stringify(FIXTURE_V0_LEGACY));
  assert.equal(okRes.ok, true);
  assert.equal(sm.load().player.pearls, 112);
});

test('Realtime clock mode triggers daily rollover on calendar date change and respawns forageables', () => {
  const storage = new MemoryStorage();
  const events = new EventBus();
  const registry = new ContentRegistry();
  registry.registerItems(ITEMS);
  registry.registerNpcs(NPCS);
  registry.registerQuests(QUESTS);
  const sm = new SaveManager({ storage, key: 'test_realtime' });
  const data = sm.load();
  data.clock.mode = 'realtime';
  data.clock.lastRealDate = '2026-12-17';

  const clock = new GameClock(data, events);
  const state = new GameState({ saveManager: sm, registry, events, initialData: data });

  // Collect berry & talk to Pekkle on Day 1 (2026-12-17)
  state.collectWorldSpawn('cloudberry_cove', 'cove_berry_1', 'cloudberry', 1, 2);
  state.data.friendship.pekkle.talkedToday = true;
  assert.equal(state.isSpawnCollectedToday('cloudberry_cove', 'cove_berry_1'), true);

  // Same calendar day -> no rollover
  assert.equal(clock.checkRealtimeRollover(new Date(2026, 11, 17, 23, 55)), false);
  assert.equal(clock.day, 1);

  // Next calendar day -> triggers rollover, respawns forageables, resets talkedToday
  let newDayEvents = 0;
  events.on('clock:newDay', () => (newDayEvents += 1));
  assert.equal(clock.checkRealtimeRollover(new Date(2026, 11, 18, 0, 5)), true);
  assert.equal(newDayEvents, 1);
  assert.equal(clock.day, 2);
  assert.equal(data.clock.lastRealDate, '2026-12-18');
  assert.equal(state.isSpawnCollectedToday('cloudberry_cove', 'cove_berry_1'), false);
  assert.equal(state.data.friendship.pekkle.talkedToday, false);
});

test('PR #2 regression: save reset & import keep gameState, clock.data, and features.saveData referencing the exact replacement save object', () => {
  const storage = new MemoryStorage();
  const events = new EventBus();
  const registry = new ContentRegistry();
  registry.registerItems(ITEMS);
  registry.registerNpcs(NPCS);
  registry.registerQuests(QUESTS);

  const sm = new SaveManager({ storage, key: 'test_save_ref_identity' });
  const initial = sm.load();
  const clock = new GameClock(initial, events);
  const state = new GameState({ saveManager: sm, registry, events, initialData: initial });
  const features = new FeatureManager({ getSaveData: () => state.data, events });
  features.registerPack(createTropicalMusicBoxPack());
  features.applyEnabledPacks({ registry });

  const replaceActiveSave = (nextData) => {
    const reconciled = reconcileWorldLayout(nextData);
    state.replaceData(reconciled);
    clock.data = reconciled;
    features.setSaveData(reconciled);
    return reconciled;
  };

  assert.strictEqual(features.saveData, state.data);
  assert.strictEqual(clock.data, state.data);

  // 1. Reset save -> all references point to new reset save object, and feature mutations persist in it
  const resetObj = replaceActiveSave(sm.reset());
  assert.strictEqual(features.saveData, resetObj);
  assert.strictEqual(clock.data, resetObj);
  assert.strictEqual(state.data, resetObj);
  assert.notStrictEqual(resetObj, initial);

  features.setEnabled(TROPICAL_MUSIC_BOX_PACK_ID, false);
  state.setFlag('tmb.played_full_melody', true);
  assert.equal(resetObj.features[TROPICAL_MUSIC_BOX_PACK_ID], false);
  const exportedAfterReset = JSON.parse(sm.exportJson(state.data));
  assert.equal(exportedAfterReset.features[TROPICAL_MUSIC_BOX_PACK_ID], false);
  assert.equal(exportedAfterReset.world.flags['tmb.played_full_melody'], true);

  // 2. Import save -> all references immediately switch to imported save object
  const backup = createDefaultSaveData();
  backup.player.pearls = 321;
  backup.features[TROPICAL_MUSIC_BOX_PACK_ID] = true;
  const imp = sm.safeImportJson(JSON.stringify(backup));
  assert.equal(imp.ok, true);

  const importedObj = replaceActiveSave(imp.data);
  assert.strictEqual(features.saveData, importedObj);
  assert.strictEqual(clock.data, importedObj);
  assert.strictEqual(state.data, importedObj);
  assert.equal(features.isEnabled(TROPICAL_MUSIC_BOX_PACK_ID), true);

  // Mutating pack toggle after import updates the replacement object & exports cleanly
  features.setEnabled(TROPICAL_MUSIC_BOX_PACK_ID, false);
  assert.equal(importedObj.features[TROPICAL_MUSIC_BOX_PACK_ID], false);
  const exportedAfterImport = JSON.parse(sm.exportJson(state.data));
  assert.equal(exportedAfterImport.player.pearls, 321);
  assert.equal(exportedAfterImport.features[TROPICAL_MUSIC_BOX_PACK_ID], false);
});

test('Incompatible old starter-island layout reconciles safely onto unified Cloudberry Island v2', () => {
  const legacyBeachSave = migrateSaveData(FIXTURE_V0_LEGACY, { strict: true });
  legacyBeachSave.world.layoutVersion = 1;
  const reconciled = reconcileWorldLayout(legacyBeachSave);

  assert.equal(reconciled.world.layoutVersion, WORLD_LAYOUT_VERSION);
  assert.equal(reconciled.player.areaId, 'cloudberry_cove');
  assert.equal(reconciled.player.districtId, 'starlight_beach');
  assert.deepEqual(reconciled.player.position, [22, 0.55, 3]);
  assert.equal(reconciled.player.pearls, 112);
  assert.deepEqual(reconciled.quests.completed, ['pekkle_cloudberries']);
});
