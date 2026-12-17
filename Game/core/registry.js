/**
 * Central ContentRegistry — future agents plug in items, NPCs, quests, areas,
 * props, activities, and daily schedules here without modifying core loops.
 */
export class ContentRegistry {
  constructor() {
    this.items = new Map();
    this.npcs = new Map();
    this.quests = new Map();
    this.areas = new Map();
    this.activities = new Map();
    this.props = new Map();
  }

  registerItem(def) {
    this.items.set(def.id, def);
    return this;
  }

  registerItems(list) {
    list.forEach((d) => this.registerItem(d));
    return this;
  }

  registerNpc(def) {
    this.npcs.set(def.id, def);
    return this;
  }

  registerNpcs(list) {
    list.forEach((d) => this.registerNpc(d));
    return this;
  }

  registerQuest(def) {
    this.quests.set(def.id, def);
    return this;
  }

  registerQuests(list) {
    list.forEach((d) => this.registerQuest(d));
    return this;
  }

  registerArea(def) {
    this.areas.set(def.id, def);
    return this;
  }

  registerActivity(def) {
    this.activities.set(def.id, def);
    return this;
  }

  registerProp(def) {
    this.props.set(def.id, def);
    return this;
  }

  getItem(id) {
    return this.items.get(id) || null;
  }

  getNpc(id) {
    return this.npcs.get(id) || null;
  }

  getQuest(id) {
    return this.quests.get(id) || null;
  }

  getArea(id) {
    return this.areas.get(id) || null;
  }

  getActivity(id) {
    return this.activities.get(id) || null;
  }

  getAllItems() {
    return Array.from(this.items.values());
  }

  getAllNpcs() {
    return Array.from(this.npcs.values());
  }

  getAllQuests() {
    return Array.from(this.quests.values());
  }

  getAllAreas() {
    return Array.from(this.areas.values());
  }

  getAllActivities() {
    return Array.from(this.activities.values());
  }
}
