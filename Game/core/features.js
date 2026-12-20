/**
 * Lightweight Feature / Content-Pack enable-disable manager.
 * Allows future agents to ship isolated features with namespaced IDs and safe defaults.
 * Disabling a pack omits its runtime registrations while preserving all player save data
 * (items, quests, flags, placed decorations) as dormant state so nothing is ever lost.
 */
export class FeatureManager {
  constructor({ saveData = null, getSaveData = null, urlOverrides = null, events = null } = {}) {
    this._saveData = saveData;
    this._getSaveData = typeof getSaveData === 'function' ? getSaveData : null;
    this.events = events;
    this.urlOverrides = urlOverrides || new Map(); // id -> boolean
    this.packs = new Map();
    this.applied = new Set();
  }

  get saveData() {
    return this._getSaveData ? this._getSaveData() : this._saveData;
  }

  set saveData(nextData) {
    this._saveData = nextData;
  }

  setSaveData(nextData) {
    this._saveData = nextData;
  }

  static parseUrlOverrides(searchString = '') {
    const map = new Map();
    if (!searchString) return map;
    const params = new URLSearchParams(searchString);
    const parseList = (raw, val) => {
      if (!raw) return;
      for (const id of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
        map.set(id, val);
      }
    };
    parseList(params.get('disable'), false);
    parseList(params.get('enable'), true);
    return map;
  }

  registerPack(pack) {
    if (!pack || !pack.id) throw new Error('Feature pack requires an id');
    if (this.packs.has(pack.id)) {
      throw new Error(`Duplicate feature pack id '${pack.id}'`);
    }
    this.packs.set(pack.id, {
      defaultEnabled: true,
      description: '',
      ...pack,
    });
    return this;
  }

  isEnabled(packId) {
    const pack = this.packs.get(packId);
    if (!pack) return false;
    if (this.urlOverrides.has(packId)) {
      return Boolean(this.urlOverrides.get(packId));
    }
    const persisted = this.saveData?.features;
    if (persisted && packId in persisted) {
      return Boolean(persisted[packId]);
    }
    return Boolean(pack.defaultEnabled);
  }

  setEnabled(packId, enabled) {
    if (!this.packs.has(packId)) return false;
    const val = Boolean(enabled);
    this.urlOverrides.delete(packId);
    if (this.saveData) {
      if (!this.saveData.features || typeof this.saveData.features !== 'object') {
        this.saveData.features = {};
      }
      this.saveData.features[packId] = val;
    }
    if (this.events) {
      this.events.emit('feature:toggled', { packId, enabled: val });
    }
    return true;
  }

  applyEnabledPacks(ctx) {
    const enabledIds = [];
    for (const [id, pack] of this.packs.entries()) {
      if (!this.isEnabled(id)) continue;
      if (this.applied.has(id)) continue;
      if (typeof pack.register === 'function') {
        pack.register(ctx);
      }
      this.applied.add(id);
      enabledIds.push(id);
    }
    return enabledIds;
  }

  listPacks() {
    return Array.from(this.packs.values()).map((p) => ({
      id: p.id,
      name: p.name || p.id,
      description: p.description || '',
      enabled: this.isEnabled(p.id),
      defaultEnabled: Boolean(p.defaultEnabled),
    }));
  }
}
