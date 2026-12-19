import test from 'node:test';
import assert from 'node:assert/strict';

import { EventBus } from '../Game/core/events.js';
import { ContentRegistry } from '../Game/core/registry.js';
import { FeatureManager } from '../Game/core/features.js';
import { SaveManager } from '../Game/core/save.js';
import { GameState } from '../Game/core/game_state.js';
import { validateRegistry } from '../Game/core/validator.js';

import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { QUESTS } from '../Game/content/quests.js';
import { ALL_AREA_MANIFESTS } from '../Game/content/areas_manifest.js';
import {
  LANTERN_FESTIVAL_PACK_ID,
  LANTERN_FESTIVAL_ACTIVITY_ID,
  LANTERN_FESTIVAL_QUEST_ID,
  LANTERN_FESTIVAL_ITEMS,
  LANTERN_FESTIVAL_QUESTS,
  LANTERN_FESTIVAL_CONFIG,
  createLanternFestivalState,
  spawnLantern,
  updateLanternFestival,
  finishLanternFestival,
} from '../Game/content/packs/lantern_festival_logic.js';
import { createLanternFestivalPack } from '../Game/content/packs/lantern_festival.js';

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

// Deterministic RNG: cycles through a fixed sequence so tests are reproducible.
function seededRng(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

const BOUNDS = { centerX: 0, centerZ: 0.5, radius: 9.2 };
const ground = () => 0;

function buildSession(packEnabled, storage = new MemoryStorage()) {
  const events = new EventBus();
  const sm = new SaveManager({ storage, key: 'test_lantern_festival' });
  const data = sm.load();
  const registry = new ContentRegistry();
  registry.registerItems(ITEMS);
  registry.registerNpcs(NPCS);
  registry.registerQuests(QUESTS);
  ALL_AREA_MANIFESTS.forEach((a) => registry.registerArea(a));
  registry.registerActivity({ id: 'star_catch', title: 'Cloud Star Catch' });
  const features = new FeatureManager({
    saveData: data,
    urlOverrides: new Map([[LANTERN_FESTIVAL_PACK_ID, packEnabled]]),
    events,
  });
  features.registerPack(createLanternFestivalPack());
  features.applyEnabledPacks({ registry });
  const state = new GameState({ saveManager: sm, registry, events, initialData: data });
  return { storage, events, registry, features, state, sm };
}

test('Lantern festival pack registers namespaced items, quest, and activity and validates', () => {
  const { registry } = buildSession(true);
  assert.equal(registry.getItem('lf.lucky_pillow').propSlug, 'luckandlanterns_lucky_pillow_visual');
  assert.equal(registry.getItem('lf.silver_lantern').propSlug, 'silverlanternvisual');
  assert.equal(registry.getItem('lf.stardust').giftable, true);
  assert.equal(registry.getQuest(LANTERN_FESTIVAL_QUEST_ID).giverNpcId, 'pompompurin');
  assert.equal(registry.getActivity(LANTERN_FESTIVAL_ACTIVITY_ID).id, LANTERN_FESTIVAL_ACTIVITY_ID);
  assert.equal(LANTERN_FESTIVAL_ITEMS.length, 10);
  assert.equal(LANTERN_FESTIVAL_QUESTS.length, 1);
  const report = validateRegistry(registry);
  assert.equal(report.ok, true, report.errors.join('; '));
});

test('Lantern festival pack is fully absent when disabled (core still validates)', () => {
  const { registry } = buildSession(false);
  assert.equal(registry.getItem('lf.lucky_pillow'), null);
  assert.equal(registry.getQuest(LANTERN_FESTIVAL_QUEST_ID), null);
  assert.equal(registry.getActivity(LANTERN_FESTIVAL_ACTIVITY_ID), null);
  assert.equal(validateRegistry(registry).ok, true);
});

test('Lanterns spawn on cadence, rise, sway, and escape when uncaught', () => {
  const state = createLanternFestivalState();
  const rng = seededRng([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  // Player parked far away so nothing is caught.
  const farPlayer = { x: 100, y: 0, z: 100 };
  const events = updateLanternFestival(state, 0.2, farPlayer, 0, rng, BOUNDS, ground);
  assert.ok(events.some((e) => e.type === 'spawned'), 'first lantern should spawn immediately');
  assert.equal(state.active.length, 1);
  const first = state.active[0];
  assert.ok(first.y > LANTERN_FESTIVAL_CONFIG.startHeight, 'lantern should rise');
  assert.ok(first.x !== first.baseX || first.z !== first.baseZ, 'lantern should sway');

  // Fast-forward past the escape height with a tiny rise speed override.
  state.active[0].riseSpeed = 100;
  const escapeEvents = updateLanternFestival(state, 0.2, farPlayer, 0, rng, BOUNDS, ground);
  assert.ok(escapeEvents.some((e) => e.type === 'escaped'), 'uncaught lantern should escape');
  assert.equal(state.missed, 1);
  assert.equal(state.active.length, 0);
});

test('Catching a lantern scores, fills the Wish Meter, and golden lanterns are worth triple', () => {
  const state = createLanternFestivalState();
  const rng = seededRng([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  updateLanternFestival(state, 0.1, { x: 0, y: 0, z: 0 }, 0, rng, BOUNDS, ground);
  assert.equal(state.active.length, 1);
  const lantern = state.active[0];
  lantern.golden = true;
  lantern.value = LANTERN_FESTIVAL_CONFIG.goldenValue;
  // Stand exactly under the lantern at catch height.
  const events = updateLanternFestival(state, 0.1, { x: lantern.x, y: lantern.y - 0.65, z: lantern.z }, 0, rng, BOUNDS, ground);
  assert.ok(events.some((e) => e.type === 'caught'), 'lantern under player should be caught');
  assert.equal(state.score, 3);
  assert.equal(state.wishPoints, 3);
  assert.equal(state.caught, 1);
  assert.equal(state.goldenCaught, 1);
});

test('Filling the Wish Meter grants a wish and ends the festival early with bonus pearls', () => {
  const state = createLanternFestivalState();
  const rng = seededRng([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  state.nextSpawnAt = 999; // suppress auto-spawns so each iteration catches exactly one lantern
  // Force 8 wish points via direct catches.
  for (let i = 0; i < 8; i++) {
    const lantern = spawnLantern(state, rng, BOUNDS, ground);
    lantern.golden = false;
    lantern.value = 1;
    const events = updateLanternFestival(state, 0.05, { x: lantern.x, y: lantern.y - 0.65, z: lantern.z }, 0, rng, BOUNDS, ground);
    assert.ok(events.some((e) => e.type === 'caught'));
  }
  assert.equal(state.wishPoints, 8);
  assert.equal(state.wishGranted, true);
  assert.equal(state.finished, true);
  assert.ok(state.timeLeft > 0, 'wish should end the festival before the timer runs out');
  const summary = finishLanternFestival(state);
  assert.equal(summary.wishGranted, true);
  assert.equal(summary.score, 8);
  assert.equal(summary.pearls, LANTERN_FESTIVAL_CONFIG.basePearls + 8 * LANTERN_FESTIVAL_CONFIG.pearlPerPoint + LANTERN_FESTIVAL_CONFIG.wishBonusPearls);
  assert.match(summary.message, /WISH GRANTED/);
});

test('Timer expiry finishes the festival without a wish and awards base pearls', () => {
  const state = createLanternFestivalState();
  const rng = seededRng([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  const farPlayer = { x: 100, y: 0, z: 100 };
  let lastEvents = [];
  for (let t = 0; t < LANTERN_FESTIVAL_CONFIG.duration + 1; t += 0.5) {
    lastEvents = updateLanternFestival(state, 0.5, farPlayer, 0, rng, BOUNDS, ground);
    if (state.finished) break;
  }
  assert.equal(state.finished, true);
  assert.equal(state.wishGranted, false);
  assert.ok(lastEvents.some((e) => e.type === 'finished'));
  const summary = finishLanternFestival(state);
  assert.equal(summary.wishGranted, false);
  assert.equal(summary.pearls, LANTERN_FESTIVAL_CONFIG.basePearls + state.score * LANTERN_FESTIVAL_CONFIG.pearlPerPoint);
});

test('Quest completes from a recorded activity score and awards all 8 festival treasures', () => {
  const { state } = buildSession(true);
  assert.equal(state.startQuest(LANTERN_FESTIVAL_QUEST_ID), true);
  assert.equal(state.getQuestStatus(LANTERN_FESTIVAL_QUEST_ID), 'active');
  state.recordActivityScore(LANTERN_FESTIVAL_ACTIVITY_ID, 6);
  assert.equal(state.getQuestStatus(LANTERN_FESTIVAL_QUEST_ID), 'ready');
  const res = state.completeQuest(LANTERN_FESTIVAL_QUEST_ID);
  assert.equal(res.ok, true);
  for (const itemId of ['lf.lucky_pillow', 'lf.lucky_seat', 'lf.days24_lantern', 'lf.jack_o_lantern', 'lf.silver_lantern', 'lf.pedestal_lantern', 'lf.lantern_chest', 'lf.ccourt_star']) {
    assert.equal(state.getItemCount(itemId), 1, `expected 1x ${itemId}`);
  }
  assert.ok(state.data.player.unlockedOutfits.includes('friendshipfestival_50s'));
});

test('Disabling the lantern pack preserves dormant quest, flags, and placed treasures', () => {
  const storage = new MemoryStorage();
  const s1 = buildSession(true, storage);
  s1.state.startQuest(LANTERN_FESTIVAL_QUEST_ID);
  s1.state.recordActivityScore(LANTERN_FESTIVAL_ACTIVITY_ID, 6);
  assert.equal(s1.state.completeQuest(LANTERN_FESTIVAL_QUEST_ID).ok, true);
  s1.state.setFlag('lf.wish_granted', true);
  const placed = s1.state.placeDecoration('starlight_beach', 'lf.lucky_pillow', 1.0, 1.0, 0);
  assert.ok(placed);

  const s2 = buildSession(false, storage);
  assert.equal(s2.registry.getItem('lf.lucky_pillow'), null);
  assert.ok(s2.state.data.quests.completed.includes(LANTERN_FESTIVAL_QUEST_ID));
  assert.equal(s2.state.data.world.flags['lf.wish_granted'], true);
  assert.ok(s2.state.getPlacedProps('starlight_beach').some((p) => p.uid === placed.uid));
  assert.equal(s2.state.data.activities.bestScores[LANTERN_FESTIVAL_ACTIVITY_ID], 6);
});
