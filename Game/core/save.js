/**
 * Versioned persistent SaveManager with schema migration pipeline,
 * pluggable Storage adapter (defaults to localStorage), and JSON import/export.
 */
export const SAVE_SCHEMA_VERSION = 1;
export const DEFAULT_SAVE_KEY = 'cozy_island_save_v1';

export function createDefaultSaveData() {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    player: {
      areaId: 'cloudberry_cove',
      position: [0, 0, 0.35],
      yaw: 0,
      outfitId: 'default',
      emote: 'EmoteA',
      flying: false,
      pearls: 25,
      unlockedOutfits: [
        'default',
        'hotcocoa',
        'chef',
        'detective',
        'royal',
        'spookycelebration_lolita',
      ],
      sandboxUnlockAll: false,
    },
    inventory: {
      cinnamoroll_planter: 1,
      cinnamoroll_sign: 1,
    },
    friendship: {
      pekkle: { points: 10, talkedToday: false, giftedToday: false },
      hellokitty: { points: 15, talkedToday: false, giftedToday: false },
      pompompurin: { points: 10, talkedToday: false, giftedToday: false },
      mymelody: { points: 10, talkedToday: false, giftedToday: false },
    },
    quests: {
      active: {},
      completed: [],
    },
    world: {
      flags: {},
      collectedSpawns: {}, // { areaId: { spawnId: dayNumber } }
      placedProps: {
        cloudberry_cove: [
          {
            uid: 'starter_bench_1',
            itemId: 'meadow_bench',
            x: -3.2,
            z: 2.35,
            rotY: 0.45,
          },
        ],
        cottage_interior: [
          { uid: 'home_rug_1', itemId: 'cinnamoroll_rug', x: 0, z: 0.4, rotY: 0 },
          { uid: 'home_bed_1', itemId: 'dreamy_bed', x: -3.1, z: -2.3, rotY: 0 },
          { uid: 'home_plush_1', itemId: 'dreamy_plush', x: 2.6, z: -2.0, rotY: -0.55 },
          { uid: 'home_lamp_1', itemId: 'cinnamoroll_lamptable', x: 3.3, z: -0.2, rotY: -0.4 },
          { uid: 'home_fireplace_1', itemId: 'cottage_fireplace', x: 0.0, z: -3.55, rotY: 0 },
        ],
        starlight_beach: [],
      },
    },
    clock: {
      day: 1,
      minutesOfDay: 13 * 60 + 25, // Cozy 1:25 PM sunny start (matching Cloudberry Cove reference!)
      mode: 'cozy', // 'cozy' (gentle game clock) | 'realtime'
    },
    activities: {
      bestScores: {},
    },
    settings: {
      muted: false,
      cameraMode: 0,
    },
  };
}

// Keys whose object values are dynamic user maps (never re-inject deleted starter entries on reload!)
const DYNAMIC_MAP_PATHS = new Set([
  'inventory',
  'quests.active',
  'world.flags',
  'world.collectedSpawns',
  'world.placedProps',
  'activities.bestScores',
]);

function deepMergeDefaults(defaults, raw, path = '') {
  if (Array.isArray(defaults)) {
    return Array.isArray(raw) ? raw.slice() : defaults.slice();
  }
  if (defaults && typeof defaults === 'object') {
    if (DYNAMIC_MAP_PATHS.has(path) && raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return structuredCloneSafe(raw);
    }
    const out = {};
    const src = raw && typeof raw === 'object' ? raw : {};
    for (const key of Object.keys(defaults)) {
      const childPath = path ? `${path}.${key}` : key;
      out[key] =
        key in src
          ? deepMergeDefaults(defaults[key], src[key], childPath)
          : deepMergeDefaults(defaults[key], undefined, childPath);
    }
    // Preserve extra keys contributed by future content packs / mods
    for (const key of Object.keys(src)) {
      if (!(key in out)) {
        out[key] = structuredCloneSafe(src[key]);
      }
    }
    return out;
  }
  return raw !== undefined ? raw : defaults;
}

export function structuredCloneSafe(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Schema migrations keyed by source version -> returns version + 1 data.
 * Future agents add a migration function here whenever SAVE_SCHEMA_VERSION increments.
 */
const MIGRATIONS = {
  0: (old) => ({
    ...old,
    schemaVersion: 1,
  }),
};

export function migrateSaveData(raw) {
  if (!raw || typeof raw !== 'object') {
    return createDefaultSaveData();
  }
  let data = structuredCloneSafe(raw);
  let ver = Number.isInteger(data.schemaVersion) ? data.schemaVersion : 0;
  while (ver < SAVE_SCHEMA_VERSION) {
    const fn = MIGRATIONS[ver];
    if (!fn) break;
    data = fn(data);
    ver = Number.isInteger(data.schemaVersion) ? data.schemaVersion : ver + 1;
  }
  const merged = deepMergeDefaults(createDefaultSaveData(), data);
  merged.schemaVersion = SAVE_SCHEMA_VERSION;
  return merged;
}

export class SaveManager {
  constructor({ storage = null, key = DEFAULT_SAVE_KEY } = {}) {
    this.key = key;
    this.storage = storage || (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
    this._saveTimer = null;
  }

  load() {
    if (!this.storage) return createDefaultSaveData();
    try {
      const rawText = this.storage.getItem(this.key);
      if (!rawText) return createDefaultSaveData();
      const parsed = JSON.parse(rawText);
      return migrateSaveData(parsed);
    } catch {
      return createDefaultSaveData();
    }
  }

  saveNow(data) {
    if (!this.storage) return false;
    try {
      data.schemaVersion = SAVE_SCHEMA_VERSION;
      data.updatedAt = new Date().toISOString();
      this.storage.setItem(this.key, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  scheduleSave(data, delayMs = 250) {
    if (!this.storage) return;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.saveNow(data);
    }, delayMs);
  }

  reset() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    const fresh = createDefaultSaveData();
    if (this.storage) {
      this.storage.removeItem(this.key);
      this.saveNow(fresh);
    }
    return fresh;
  }

  exportJson(data) {
    return JSON.stringify(data, null, 2);
  }

  importJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    const migrated = migrateSaveData(parsed);
    this.saveNow(migrated);
    return migrated;
  }
}
