import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { addBlobShadow } from './prop_builders.js';
import { NpcActor } from './character.js';

/**
 * AreaManager — mounts/unmounts Areas, spawns data-driven NPCs, daily forageables,
 * portals, and persistent placed HKIA/procedural decorations, and manages scene lighting.
 */
export class AreaManager {
  constructor({ scene, registry, assets, gameState, clock, events, sound, shadowTex, notify, areaHooks = [] }) {
    this.scene = scene;
    this.registry = registry;
    this.assets = assets;
    this.state = gameState;
    this.clock = clock;
    this.events = events;
    this.sound = sound;
    this.shadowTex = shadowTex;
    this.notify = notify;
    this.areaHooks = areaHooks;

    this.currentAreaDef = null;
    this.currentEnv = null;
    this.areaContainer = new THREE.Group();
    this.scene.add(this.areaContainer);

    // Persistent lighting rig updated per area & time-of-day
    this.hemiLight = new THREE.HemisphereLight(0xf6fcff, 0x9bd688, 1.38);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.35);
    this.sunLight.position.set(11, 19, 13);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 52;
    const d = 19;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.radius = 4;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xd9f2ff, 0.42);
    this.rimLight.position.set(-10, 8, -12);
    this.scene.add(this.rimLight);

    // Dynamic world entities inside current area
    this.npcs = [];
    this.forageNodes = new Map(); // spawnId -> { group, def, interactable }
    this.placedNodes = new Map(); // uid -> { group, entry, collider, interactable }
    this.dynamicInteractables = [];

    // React to state changes (prop placement/removal, quest updates, new day respawns)
    this.events.on('world:propPlaced', ({ areaId, entry }) => {
      if (this.currentAreaDef && this.currentAreaDef.id === areaId) {
        this._spawnPlacedProp(entry);
      }
    });
    this.events.on('world:propRemoved', ({ areaId, uid }) => {
      if (this.currentAreaDef && this.currentAreaDef.id === areaId) {
        this._removePlacedProp(uid);
      }
    });
    this.events.on('clock:phase', () => this.applyLighting());
    this.events.on('clock:newDay', () => {
      if (this.currentAreaDef) {
        this._refreshForageables();
      }
    });
    this.events.on('state:changed', () => this.refreshNpcQuestBeacons());
  }

  async loadArea(areaId, { spawnId = 'default', player = null, customPos = null } = {}) {
    const def = this.registry.getArea(areaId);
    if (!def) throw new Error(`Unknown area '${areaId}'`);

    // Clear previous area
    this._clearCurrentArea();

    this.currentAreaDef = def;
    this.currentEnv = await def.build({ shadowTex: this.shadowTex, notify: this.notify, assets: this.assets });
    this.areaContainer.add(this.currentEnv.root);

    // Register area's static extra interactables (like mailbox)
    for (const inter of this.currentEnv.extraInteractables || []) {
      this.dynamicInteractables.push(inter);
    }

    // Register portals
    for (const portal of def.portals || []) {
      this.dynamicInteractables.push({
        id: portal.id,
        x: portal.x,
        z: portal.z,
        radius: portal.radius || 1.6,
        label: portal.label,
        icon: portal.icon || '✨',
        priority: 2,
        onInteract: () => {
          this.events.emit('area:requestTravel', {
            areaId: portal.targetArea,
            spawnId: portal.targetSpawn || 'default',
          });
        },
      });
    }

    // Spawn data-driven NPCs belonging to this area
    for (const npcDef of this.registry.getAllNpcs()) {
      if (npcDef.areaId !== areaId) continue;
      const gy = this.currentEnv.getGroundHeight(npcDef.position[0], npcDef.position[1]);
      const actor = new NpcActor(this.areaContainer, this.shadowTex, npcDef, gy);
      this.npcs.push(actor);
      this.currentEnv.colliders.push({ x: npcDef.position[0], z: npcDef.position[1], r: 0.62 });
      this.dynamicInteractables.push({
        id: `npc_${npcDef.id}`,
        x: npcDef.position[0],
        z: npcDef.position[1],
        radius: 2.35,
        label: `Talk to ${npcDef.name}`,
        icon: '💬',
        priority: 3,
        onInteract: () => {
          this.events.emit('dialogue:requestStart', { npcId: npcDef.id });
        },
      });
    }
    this.refreshNpcQuestBeacons();

    // Spawn forageables not yet collected today
    await this._refreshForageables();

    // Spawn persistent placed decorations for this area
    const placedList = this.state.getPlacedProps(areaId);
    for (const entry of placedList) {
      await this._spawnPlacedProp(entry);
    }

    // Run optional feature-pack area hooks (e.g. Tropical Music Box shrine)
    for (const hook of this.areaHooks) {
      if (hook.areaId !== areaId || typeof hook.mount !== 'function') continue;
      await hook.mount({
        areaId,
        areaContainer: this.areaContainer,
        assets: this.assets,
        events: this.events,
        getGroundHeight: (x, z) => this.currentEnv.getGroundHeight(x, z),
        addInteractable: (inter) => this.dynamicInteractables.push(inter),
        addCollider: (col) => this.currentEnv.colliders.push(col),
      });
    }

    // Position player at requested spawn (or restored saved coordinates)
    if (player) {
      const sp = customPos || def.spawns[spawnId] || def.spawns.default || [0, 0, 0];
      const gy = this.currentEnv.getGroundHeight(sp[0], sp[1]);
      player.setPosition(sp[0], gy, sp[1], sp[2] ?? 0);
      if (!def.allowFly && player.isFlying) {
        player.toggleFly(false, { allowFly: false });
      }
    }

    // Persist current area
    this.state.data.player.areaId = areaId;
    if (areaId === 'cottage_interior') {
      this.state.setFlag('visited_cottage', true);
    }
    if (areaId === 'starlight_beach') {
      this.state.setFlag('visited_beach', true);
    }
    this.applyLighting();
    this.events.emit('area:loaded', { areaId, def });
  }

  _clearCurrentArea() {
    while (this.areaContainer.children.length > 0) {
      this.areaContainer.remove(this.areaContainer.children[0]);
    }
    this.npcs = [];
    this.forageNodes.clear();
    this.placedNodes.clear();
    this.dynamicInteractables = [];
    this.currentEnv = null;
    this.currentAreaDef = null;
  }

  applyLighting() {
    if (!this.currentAreaDef) return;
    const pal = this.currentAreaDef.outdoorLighting
      ? this.clock.getLightingPalette()
      : this.currentAreaDef.interiorPalette || this.clock.getLightingPalette();

    this.scene.background = new THREE.Color(pal.sky);
    this.scene.fog = new THREE.Fog(pal.fog, 26, 62);
    this.sunLight.color.setHex(pal.sun);
    this.sunLight.intensity = pal.sunInt;
    this.hemiLight.color.setHex(pal.hemiSky);
    this.hemiLight.intensity = pal.hemiInt;
  }

  refreshNpcQuestBeacons() {
    const allQuests = this.registry.getAllQuests();
    for (const actor of this.npcs) {
      let indicator = null;
      const qids = new Set(actor.def.questIds || []);
      for (const q of allQuests) {
        if (q.giverNpcId === actor.def.id) qids.add(q.id);
      }
      for (const qid of qids) {
        const st = this.state.getQuestStatus(qid);
        if (st === 'ready') {
          indicator = 'ready';
          break;
        }
        const q = this.registry.getQuest(qid);
        const prereqOk = !q?.requiresQuest || this.state.getQuestStatus(q.requiresQuest) === 'completed';
        if (st === 'available' && prereqOk) {
          indicator = 'available';
        }
      }
      actor.setQuestIndicator(indicator);
    }
  }

  async _refreshForageables() {
    if (!this.currentAreaDef || !this.currentEnv) return;
    const areaId = this.currentAreaDef.id;
    for (const spawn of this.currentAreaDef.forageSpawns || []) {
      if (this.forageNodes.has(spawn.id)) continue;
      if (this.state.isSpawnCollectedToday(areaId, spawn.id)) continue;

      const itemDef = this.registry.getItem(spawn.itemId);
      if (!itemDef) continue;

      const holder = new THREE.Group();
      const gy = this.currentEnv.getGroundHeight(spawn.x, spawn.z);
      holder.position.set(spawn.x, gy, spawn.z);
      addBlobShadow(holder, this.shadowTex, 0.42, 0.02);

      // Gentle glowing sparkle ring beneath forageable so players spot it easily
      const glow = new THREE.Mesh(
        new THREE.RingGeometry(0.28, 0.42, 20),
        new THREE.MeshBasicMaterial({
          color: 0xffd6ec,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.03;
      holder.add(glow);

      const propVisual = await this.assets.createPropInstance(itemDef.propSlug || itemDef.id, {
        targetHeight: itemDef.targetHeight || 0.45,
        scale: 1.0,
      });
      propVisual.position.y = 0.06;
      holder.add(propVisual);

      // Bail if area switched while loading asynchronously
      if (!this.currentAreaDef || this.currentAreaDef.id !== areaId) return;
      this.areaContainer.add(holder);

      const interactable = {
        id: `forage_${spawn.id}`,
        x: spawn.x,
        z: spawn.z,
        radius: 1.55,
        label: `Pick up ${itemDef.name}`,
        icon: itemDef.icon || '✨',
        priority: 4,
        enabled: true,
        onInteract: () => {
          const ok = this.state.collectWorldSpawn(areaId, spawn.id, spawn.itemId, 1, spawn.pearlBonus || 0);
          if (!ok) return;
          interactable.enabled = false;
          this.areaContainer.remove(holder);
          this.forageNodes.delete(spawn.id);
          this.sound.playPickup(Math.floor(Math.random() * 5));
          const bonus = spawn.pearlBonus ? ` (+${spawn.pearlBonus} Pearls)` : '';
          this.notify(`${itemDef.icon || '✨'} Collected ${itemDef.name}!${bonus}`);
        },
      };
      this.dynamicInteractables.push(interactable);
      this.forageNodes.set(spawn.id, { group: holder, visual: propVisual, glow, phase: Math.random() * Math.PI * 2, interactable });
    }
  }

  async _spawnPlacedProp(entry) {
    if (!this.currentAreaDef || !this.currentEnv) return;
    if (this.placedNodes.has(entry.uid)) return;
    const itemDef = this.registry.getItem(entry.itemId);
    if (!itemDef) return;
    const areaId = this.currentAreaDef.id;

    const holder = new THREE.Group();
    const gy = this.currentEnv.getGroundHeight(entry.x, entry.z);
    holder.position.set(entry.x, gy, entry.z);
    holder.rotation.y = entry.rotY || 0;

    const visual = await this.assets.createPropInstance(itemDef.propSlug || itemDef.id, {
      targetHeight: itemDef.targetHeight || null,
      scale: itemDef.worldScale || 1.0,
    });
    if (!this.currentAreaDef || this.currentAreaDef.id !== areaId) return;
    holder.add(visual);
    this.areaContainer.add(holder);

    let collider = null;
    if (itemDef.colliderRadius && itemDef.colliderRadius > 0) {
      collider = { x: entry.x, z: entry.z, r: itemDef.colliderRadius, uid: entry.uid };
      this.currentEnv.colliders.push(collider);
    }

    const interactable = {
      id: `placed_${entry.uid}`,
      x: entry.x,
      z: entry.z,
      radius: 1.55,
      label: `Pick up ${itemDef.name}`,
      icon: '📦',
      priority: 0,
      enabled: true,
      onInteract: () => {
        const removed = this.state.pickupDecoration(areaId, entry.uid);
        if (removed) {
          this.sound.playPickup(1);
          this.notify(`📦 Stowed ${itemDef.name} back into your Bag.`);
        }
      },
    };
    this.dynamicInteractables.push(interactable);
    this.placedNodes.set(entry.uid, { group: holder, entry, collider, interactable });
  }

  _removePlacedProp(uid) {
    const rec = this.placedNodes.get(uid);
    if (!rec) return;
    this.areaContainer.remove(rec.group);
    rec.interactable.enabled = false;
    if (rec.collider && this.currentEnv) {
      const idx = this.currentEnv.colliders.indexOf(rec.collider);
      if (idx !== -1) this.currentEnv.colliders.splice(idx, 1);
    }
    this.placedNodes.delete(uid);
  }

  getAllInteractables() {
    return this.dynamicInteractables;
  }

  update(dt, elapsed, playerPos) {
    if (this.currentEnv && typeof this.currentEnv.update === 'function') {
      this.currentEnv.update(dt, elapsed);
    }
    for (const npc of this.npcs) {
      npc.update(dt, elapsed, playerPos);
    }
    for (const node of this.forageNodes.values()) {
      node.visual.position.y = 0.08 + Math.sin(elapsed * 2.8 + node.phase) * 0.07;
      node.visual.rotation.y = elapsed * 1.1 + node.phase;
      node.glow.scale.setScalar(0.92 + Math.sin(elapsed * 3.4 + node.phase) * 0.1);
    }
  }
}
