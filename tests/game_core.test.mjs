import test from 'node:test';
import assert from 'node:assert/strict';

import { EventBus } from '../Game/core/events.js';
import { SaveManager, SAVE_SCHEMA_VERSION, createDefaultSaveData, migrateSaveData } from '../Game/core/save.js';
import { ContentRegistry } from '../Game/core/registry.js';
import { GameClock } from '../Game/core/clock.js';
import { GameState } from '../Game/core/game_state.js';
import { DialogueEngine } from '../Game/systems/dialogue.js';

import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { QUESTS } from '../Game/content/quests.js';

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

function createHarness() {
  const storage = new MemoryStorage();
  const events = new EventBus();
  const registry = new ContentRegistry();
  registry.registerItems(ITEMS);
  registry.registerNpcs(NPCS);
  registry.registerQuests(QUESTS);
  const saveManager = new SaveManager({ storage });
  const data = saveManager.load();
  const clock = new GameClock(data, events);
  const state = new GameState({ saveManager, registry, events, initialData: data });
  const dialogue = new DialogueEngine({ registry, gameState: state, events });
  return { storage, events, registry, saveManager, clock, state, dialogue };
}

test('SaveManager persists state across reload and migrates legacy v0 saves', () => {
  const storage = new MemoryStorage();
  const legacy = {
    schemaVersion: 0,
    player: { pearls: 77, outfitId: 'royal' },
    inventory: { cloudberry: 4 },
    customModData: { favoriteTea: 'chamomile' },
  };
  storage.setItem('cozy_island_save_v1', JSON.stringify(legacy));

  const sm = new SaveManager({ storage });
  const loaded = sm.load();
  assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(loaded.player.pearls, 77);
  assert.equal(loaded.player.outfitId, 'royal');
  assert.equal(loaded.inventory.cloudberry, 4);
  assert.equal(loaded.customModData.favoriteTea, 'chamomile');
  assert.ok(Array.isArray(loaded.world.placedProps.cottage_interior));

  // Verify JSON export/import round-trip
  const exported = sm.exportJson(loaded);
  const reimported = sm.importJson(exported);
  assert.equal(reimported.player.pearls, 77);
  assert.equal(reimported.player.outfitId, 'royal');
});

test('End-to-end slice: forage Cloudberries -> accept & complete Pekkle quest -> unlock outfit & persist', () => {
  const { storage, registry, state, dialogue } = createHarness();
  const initialPearls = state.getPearls();

  // 1. Talk to Pekkle -> offered Cloudberry Picnic quest
  const vm1 = dialogue.startNpcDialogue('pekkle');
  assert.equal(vm1.speaker, 'Pekkle');
  assert.ok(vm1.choices[0].action.type === 'start_quest');

  // Accept quest
  dialogue.choose(0);
  assert.equal(state.getQuestStatus('pekkle_cloudberries'), 'active');
  dialogue.close();

  // 2. Forage 3 Cloudberries (each spawn only collectible once per day)
  assert.equal(state.collectWorldSpawn('cloudberry_cove', 'cove_berry_1', 'cloudberry', 1, 2), true);
  assert.equal(state.collectWorldSpawn('cloudberry_cove', 'cove_berry_1', 'cloudberry', 1, 2), false);
  assert.equal(state.collectWorldSpawn('cloudberry_cove', 'cove_berry_2', 'cloudberry', 1, 2), true);
  assert.equal(state.collectWorldSpawn('cloudberry_cove', 'cove_berry_3', 'cloudberry', 1, 2), true);
  assert.equal(state.getItemCount('cloudberry'), 3);
  assert.equal(state.getQuestStatus('pekkle_cloudberries'), 'ready');

  // 3. Turn in quest to Pekkle via dialogue
  const vmReady = dialogue.startNpcDialogue('pekkle');
  assert.equal(vmReady.choices[0].action.type, 'complete_quest');
  dialogue.choose(0);

  assert.equal(state.getQuestStatus('pekkle_cloudberries'), 'completed');
  assert.equal(state.getItemCount('cloudberry'), 0);
  assert.equal(state.getItemCount('cinnamon_roll'), 1);
  assert.equal(state.getItemCount('cottage_lamp'), 1);
  assert.equal(state.isOutfitUnlocked('teagarden_dressoutfit'), true);
  assert.equal(state.getPearls(), initialPearls + 6 + 30);

  // 4. Simulate browser reload from same storage -> progress retained!
  const sm2 = new SaveManager({ storage });
  const reloadedData = sm2.load();
  const state2 = new GameState({ saveManager: sm2, registry, events: new EventBus(), initialData: reloadedData });
  assert.equal(state2.getQuestStatus('pekkle_cloudberries'), 'completed');
  assert.equal(state2.isOutfitUnlocked('teagarden_dressoutfit'), true);
  assert.equal(state2.getItemCount('cottage_lamp'), 1);
});

test('Gift-giving increases NPC friendship and awards Pearls', () => {
  const { state, dialogue } = createHarness();
  state.addItem('cinnamon_roll', 1);
  const before = state.getFriendship('hellokitty').points;
  const pearlsBefore = state.getPearls();

  const res = state.giveGiftToNpc('hellokitty', 'cinnamon_roll');
  assert.equal(res.ok, true);
  assert.equal(res.isFav, true);
  assert.equal(state.getItemCount('cinnamon_roll'), 0);
  assert.equal(state.getFriendship('hellokitty').points, before + 20);
  assert.equal(state.getPearls(), pearlsBefore + 12);

  // Also test dialogue gift branch shows giftable items
  state.addItem('seashell', 2);
  const vm = dialogue.startNpcDialogue('mymelody');
  // Decline quest offer to reach hub
  dialogue.choose(1);
  const hub = dialogue.getViewModel();
  const giftIdx = hub.choices.findIndex((c) => c.next === 'gift_picker');
  assert.ok(giftIdx >= 0);
  const picker = dialogue.choose(giftIdx);
  assert.ok(picker.choices.some((c) => c.action && c.action.itemId === 'seashell'));
});

test('Persistent decoration placement, pickup, and My Melody decorating quest', () => {
  const { storage, registry, state } = createHarness();
  state.startQuest('mymelody_decorate');
  assert.equal(state.getQuestStatus('mymelody_decorate'), 'active');

  const initialPlanters = state.getItemCount('cinnamoroll_planter');
  assert.ok(initialPlanters >= 1);

  const placed = state.placeDecoration('cloudberry_cove', 'cinnamoroll_planter', 1.5, 2.5, 0.785);
  assert.ok(placed);
  assert.equal(state.getItemCount('cinnamoroll_planter'), initialPlanters - 1);
  assert.equal(state.getQuestStatus('mymelody_decorate'), 'ready');

  // Verify placed prop survives reload
  const sm2 = new SaveManager({ storage });
  const state2 = new GameState({ saveManager: sm2, registry, events: new EventBus(), initialData: sm2.load() });
  assert.ok(state2.getPlacedProps('cloudberry_cove').some((p) => p.uid === placed.uid));

  // Pickup returns item to inventory
  const removed = state2.pickupDecoration('cloudberry_cove', placed.uid);
  assert.equal(removed.itemId, 'cinnamoroll_planter');
  assert.equal(state2.getItemCount('cinnamoroll_planter'), initialPlanters);
});

test('GameClock day rollover respawns daily forageables and resets daily NPC flags', () => {
  const { clock, state } = createHarness();
  state.collectWorldSpawn('cloudberry_cove', 'cove_berry_1', 'cloudberry', 1, 2);
  assert.equal(state.isSpawnCollectedToday('cloudberry_cove', 'cove_berry_1'), true);

  state.data.friendship.pekkle.talkedToday = true;
  clock.advanceToNextDay();
  assert.equal(clock.day, 2);
  assert.equal(state.isSpawnCollectedToday('cloudberry_cove', 'cove_berry_1'), false);
  assert.equal(state.data.friendship.pekkle.talkedToday, false);
});

test('Outfit Pearl purchase & activity high score completion', () => {
  const { state } = createHarness();
  assert.equal(state.isOutfitUnlocked('ccourt_wings'), false);
  assert.equal(state.purchaseOutfit('ccourt_wings', 45), false); // starts with 25 pearls
  state.addPearls(30);
  assert.equal(state.purchaseOutfit('ccourt_wings', 45), true);
  assert.equal(state.isOutfitUnlocked('ccourt_wings'), true);

  state.startQuest('pompom_starcatch');
  assert.equal(state.getQuestStatus('pompom_starcatch'), 'active');
  state.recordActivityScore('star_catch', 6);
  assert.equal(state.getQuestStatus('pompom_starcatch'), 'ready');
});
