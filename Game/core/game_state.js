/**
 * GameState — unified, serializable gameplay state & rules:
 * Inventory, Currency (Pearls), Friendship, Quests, Outfits, World Flags,
 * Forageable Spawn Tracking, and Persistent Placed Decorations.
 * Emits events on EventBus and auto-schedules saves via SaveManager.
 */
export class GameState {
  constructor({ saveManager, registry, events, initialData = null }) {
    this.saveManager = saveManager;
    this.registry = registry;
    this.events = events;
    this.data = initialData || saveManager.load();

    // Daily rollover resets daily talk/gift flags and respawns forageables
    this.events.on('clock:newDay', () => {
      for (const npcState of Object.values(this.data.friendship)) {
        npcState.talkedToday = false;
        npcState.giftedToday = false;
      }
      this.touch();
    });
  }

  touch({ immediate = false } = {}) {
    if (immediate) {
      this.saveManager.saveNow(this.data);
    } else {
      this.saveManager.scheduleSave(this.data);
    }
    this.events.emit('state:changed', { state: this.data });
  }

  replaceData(newData) {
    this.data = newData;
    this.events.emit('state:reloaded', { state: this.data });
    this.events.emit('state:changed', { state: this.data });
  }

  // --- Currency (Pearls) ---
  getPearls() {
    return this.data.player.pearls || 0;
  }

  addPearls(amount, reason = '') {
    if (!amount) return this.getPearls();
    this.data.player.pearls = Math.max(0, (this.data.player.pearls || 0) + amount);
    this.events.emit('currency:changed', { pearls: this.data.player.pearls, delta: amount, reason });
    this.touch();
    return this.data.player.pearls;
  }

  spendPearls(amount, reason = '') {
    if (amount <= 0) return true;
    if (this.getPearls() < amount) return false;
    this.data.player.pearls -= amount;
    this.events.emit('currency:changed', { pearls: this.data.player.pearls, delta: -amount, reason });
    this.touch();
    return true;
  }

  // --- Inventory ---
  getItemCount(itemId) {
    return this.data.inventory[itemId] || 0;
  }

  addItem(itemId, qty = 1, reason = '') {
    if (qty <= 0) return 0;
    const next = (this.data.inventory[itemId] || 0) + qty;
    this.data.inventory[itemId] = next;
    this.events.emit('inventory:changed', { itemId, delta: qty, count: next, reason });
    this.syncQuestProgress();
    this.touch();
    return next;
  }

  removeItem(itemId, qty = 1, reason = '') {
    if (qty <= 0) return true;
    const cur = this.getItemCount(itemId);
    if (cur < qty) return false;
    const next = cur - qty;
    if (next <= 0) {
      delete this.data.inventory[itemId];
    } else {
      this.data.inventory[itemId] = next;
    }
    this.events.emit('inventory:changed', { itemId, delta: -qty, count: next, reason });
    this.syncQuestProgress();
    this.touch();
    return true;
  }

  getInventoryEntries() {
    return Object.entries(this.data.inventory)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({ id, count, def: this.registry.getItem(id) }))
      .filter((e) => e.def !== null);
  }

  // --- Outfits ---
  isOutfitUnlocked(outfitId) {
    if (this.data.player.sandboxUnlockAll || outfitId === 'default') return true;
    return this.data.player.unlockedOutfits.includes(outfitId);
  }

  unlockOutfit(outfitId, { silent = false } = {}) {
    if (!this.data.player.unlockedOutfits.includes(outfitId)) {
      this.data.player.unlockedOutfits.push(outfitId);
      if (!silent) {
        this.events.emit('outfit:unlocked', { outfitId });
      }
      this.touch();
      return true;
    }
    return false;
  }

  purchaseOutfit(outfitId, pricePearls) {
    if (this.isOutfitUnlocked(outfitId)) return true;
    if (!this.spendPearls(pricePearls, `outfit:${outfitId}`)) return false;
    this.unlockOutfit(outfitId);
    return true;
  }

  setEquippedOutfit(outfitId) {
    this.data.player.outfitId = outfitId;
    this.events.emit('outfit:equipped', { outfitId });
    this.touch({ immediate: true });
  }

  setEmote(emote) {
    this.data.player.emote = emote;
    this.touch();
  }

  // --- Friendship ---
  getFriendship(npcId) {
    if (!this.data.friendship[npcId]) {
      this.data.friendship[npcId] = { points: 0, talkedToday: false, giftedToday: false };
    }
    const entry = this.data.friendship[npcId];
    const level = Math.min(5, Math.floor(entry.points / 25) + 1);
    const nextThreshold = level * 25;
    return { ...entry, level, nextThreshold };
  }

  addFriendship(npcId, delta, reason = '') {
    const before = this.getFriendship(npcId);
    const entry = this.data.friendship[npcId];
    entry.points = Math.max(0, entry.points + delta);
    const after = this.getFriendship(npcId);
    this.events.emit('friendship:changed', {
      npcId,
      delta,
      points: after.points,
      level: after.level,
      leveledUp: after.level > before.level,
      reason,
    });
    this.touch();
    return after;
  }

  giveGiftToNpc(npcId, itemId) {
    const npc = this.registry.getNpc(npcId);
    const item = this.registry.getItem(itemId);
    if (!npc || !item) return { ok: false, reason: 'invalid' };
    if (!this.removeItem(itemId, 1, `gift:${npcId}`)) {
      return { ok: false, reason: 'missing_item' };
    }
    const isFav = Array.isArray(npc.favoriteItems) && npc.favoriteItems.includes(itemId);
    const pts = isFav ? 20 : 10;
    const pearlBonus = isFav ? 12 : 6;
    const prev = this.getFriendship(npcId);
    const after = this.addFriendship(npcId, pts, `gift:${itemId}`);
    this.data.friendship[npcId].giftedToday = true;
    this.addPearls(pearlBonus, `gift_return:${npcId}`);
    this.events.emit('npc:gifted', { npcId, itemId, isFav, pts, pearlBonus, leveledUp: after.level > prev.level });
    this.touch();
    return { ok: true, isFav, pts, pearlBonus, level: after.level, leveledUp: after.level > prev.level };
  }

  // --- World Flags & Forageables ---
  getFlag(key, fallback = false) {
    return key in this.data.world.flags ? this.data.world.flags[key] : fallback;
  }

  setFlag(key, value = true) {
    this.data.world.flags[key] = value;
    this.events.emit('world:flag', { key, value });
    this.syncQuestProgress();
    this.touch();
  }

  isSpawnCollectedToday(areaId, spawnId) {
    const areaMap = this.data.world.collectedSpawns[areaId];
    if (!areaMap) return false;
    return areaMap[spawnId] === this.data.clock.day;
  }

  collectWorldSpawn(areaId, spawnId, itemId, qty = 1, pearlBonus = 0) {
    if (this.isSpawnCollectedToday(areaId, spawnId)) return false;
    if (!this.data.world.collectedSpawns[areaId]) {
      this.data.world.collectedSpawns[areaId] = {};
    }
    this.data.world.collectedSpawns[areaId][spawnId] = this.data.clock.day;
    this.addItem(itemId, qty, `forage:${areaId}:${spawnId}`);
    if (pearlBonus > 0) this.addPearls(pearlBonus, `forage:${spawnId}`);
    this.events.emit('world:collected', { areaId, spawnId, itemId, qty });
    this.touch({ immediate: true });
    return true;
  }

  // --- Placed Decorations (Persistent per Area!) ---
  getPlacedProps(areaId) {
    if (!this.data.world.placedProps[areaId]) {
      this.data.world.placedProps[areaId] = [];
    }
    return this.data.world.placedProps[areaId];
  }

  placeDecoration(areaId, itemId, x, z, rotY = 0) {
    const item = this.registry.getItem(itemId);
    if (!item || !item.placeable) return null;
    if (!this.removeItem(itemId, 1, `place:${areaId}`)) return null;
    const entry = {
      uid: `prop_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      itemId,
      x: Number(x.toFixed(3)),
      z: Number(z.toFixed(3)),
      rotY: Number(rotY.toFixed(3)),
    };
    this.getPlacedProps(areaId).push(entry);
    this.setFlag('placed_any_decoration', true);
    this.events.emit('world:propPlaced', { areaId, entry });
    this.syncQuestProgress();
    this.touch({ immediate: true });
    return entry;
  }

  pickupDecoration(areaId, uid) {
    const list = this.getPlacedProps(areaId);
    const idx = list.findIndex((p) => p.uid === uid);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    this.addItem(removed.itemId, 1, `pickup_placed:${areaId}`);
    this.events.emit('world:propRemoved', { areaId, uid, itemId: removed.itemId });
    this.touch({ immediate: true });
    return removed;
  }

  // --- Quests ---
  getQuestStatus(questId) {
    if (this.data.quests.completed.includes(questId)) return 'completed';
    if (this.data.quests.active[questId]) {
      return this.areQuestObjectivesMet(questId) ? 'ready' : 'active';
    }
    return 'available';
  }

  startQuest(questId) {
    const def = this.registry.getQuest(questId);
    if (!def) return false;
    if (this.getQuestStatus(questId) !== 'available') return false;
    this.data.quests.active[questId] = {
      startedDay: this.data.clock.day,
      progress: {},
    };
    this.syncQuestProgress();
    this.events.emit('quest:started', { questId, def });
    this.touch({ immediate: true });
    return true;
  }

  getObjectiveProgress(questId, obj) {
    if (obj.type === 'collect') {
      const cur = this.getItemCount(obj.itemId);
      return { current: Math.min(cur, obj.count), target: obj.count, done: cur >= obj.count };
    }
    if (obj.type === 'flag') {
      const done = Boolean(this.getFlag(obj.flag, false));
      return { current: done ? 1 : 0, target: 1, done };
    }
    if (obj.type === 'place_area') {
      const count = this.getPlacedProps(obj.areaId).length;
      const target = obj.count || 1;
      return { current: Math.min(count, target), target, done: count >= target };
    }
    if (obj.type === 'activity_score') {
      const best = this.data.activities.bestScores[obj.activityId] || 0;
      return { current: Math.min(best, obj.target), target: obj.target, done: best >= obj.target };
    }
    return { current: 0, target: 1, done: false };
  }

  areQuestObjectivesMet(questId) {
    const def = this.registry.getQuest(questId);
    if (!def || !this.data.quests.active[questId]) return false;
    return (def.objectives || []).every((obj) => this.getObjectiveProgress(questId, obj).done);
  }

  syncQuestProgress() {
    for (const questId of Object.keys(this.data.quests.active)) {
      const def = this.registry.getQuest(questId);
      if (!def) continue;
      const prog = {};
      for (const obj of def.objectives || []) {
        prog[obj.id] = this.getObjectiveProgress(questId, obj);
      }
      this.data.quests.active[questId].progress = prog;
    }
  }

  completeQuest(questId) {
    const def = this.registry.getQuest(questId);
    if (!def || !this.areQuestObjectivesMet(questId)) return { ok: false };

    // Consume required collect items if marked consumeOnComplete (default true)
    for (const obj of def.objectives || []) {
      if (obj.type === 'collect' && obj.consume !== false) {
        this.removeItem(obj.itemId, obj.count, `quest:${questId}`);
      }
    }

    delete this.data.quests.active[questId];
    if (!this.data.quests.completed.includes(questId)) {
      this.data.quests.completed.push(questId);
    }

    const rewards = def.rewards || {};
    if (rewards.pearls) this.addPearls(rewards.pearls, `quest:${questId}`);
    if (rewards.friendship && def.giverNpcId) {
      this.addFriendship(def.giverNpcId, rewards.friendship, `quest:${questId}`);
    }
    for (const itemReward of rewards.items || []) {
      this.addItem(itemReward.id, itemReward.count || 1, `quest:${questId}`);
    }
    for (const outfitId of rewards.outfits || []) {
      this.unlockOutfit(outfitId);
    }
    if (rewards.flag) {
      this.setFlag(rewards.flag, true);
    }

    this.events.emit('quest:completed', { questId, def, rewards });
    this.touch({ immediate: true });
    return { ok: true, rewards };
  }

  recordActivityScore(activityId, score) {
    const prev = this.data.activities.bestScores[activityId] || 0;
    const isBest = score > prev;
    if (isBest) {
      this.data.activities.bestScores[activityId] = score;
    }
    this.syncQuestProgress();
    this.touch({ immediate: true });
    return { best: Math.max(prev, score), isBest };
  }
}
