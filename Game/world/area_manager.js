import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { PlotManager } from '../core/plots.js';
import { resolveSizingSpec } from '../core/sizing.js';
import { addBlobShadow } from './prop_builders.js';
import { NpcActor } from './character.js';
import { ResourceScope, disposeObjectTree } from './disposal.js';

/**
 * AreaManager — mounts/unmounts Areas with explicit GPU resource ownership & disposal,
 * exposes the Named Expansion Plot API (listPlots, getPlot, claimPlot, releasePlot),
 * spawns data-driven NPCs, properly scaled forageables, portals, and persistent decorations,
 * and manages coordinated time-of-day lighting & stabilized shadow projection.
 */
export class AreaManager {
  constructor({ scene, registry, assets, gameState, clock, events, sound, shadowTex, notify, areaHooks = [], isMobile = false }) {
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
    this.isMobile = Boolean(isMobile);

    this.currentAreaDef = null;
    this.currentEnv = null;
    this.plotManager = new PlotManager([]);
    this._areaScope = null;
    this._hookDisposers = [];
    this._loadGen = 0;
    this.lastDisposalStats = null;

    this.areaContainer = new THREE.Group();
    this.scene.add(this.areaContainer);

    // Persistent lighting rig updated per area & time-of-day
    this.hemiLight = new THREE.HemisphereLight(0xf6fcff, 0x9bd688, 1.80);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e2, 2.15);
    this.sunLight.position.set(12, 22, 14);
    this.sunLight.castShadow = true;
    const shadowRes = this.isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 70;
    this._shadowHalfExtent = 19;
    this.sunLight.shadow.camera.left = -this._shadowHalfExtent;
    this.sunLight.shadow.camera.right = this._shadowHalfExtent;
    this.sunLight.shadow.camera.top = this._shadowHalfExtent;
    this.sunLight.shadow.camera.bottom = -this._shadowHalfExtent;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.radius = 3;
    this._sunOffset = new THREE.Vector3(12, 22, 14);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0xd9f2ff, 0.40);
    this.rimLight.position.set(-10, 8, -12);
    this.scene.add(this.rimLight);

    // Dynamic world entities inside current area
    this.npcs = [];
    this.forageNodes = new Map(); // spawnId -> { group, visual, glow, phase, interactable, flat }
    this.placedNodes = new Map(); // uid -> { group, entry, collider, interactable }
    this._plotPropMeshes = new Map(); // record -> THREE.Object3D
    this.dynamicInteractables = [];

    // React to state changes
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
    this.events.on('clock:tick', () => this.applyLighting());
    this.events.on('clock:newDay', () => {
      if (this.currentAreaDef) {
        this._refreshForageables();
      }
    });
    this.events.on('state:changed', () => this.refreshNpcQuestBeacons());
  }

  // --- Named Expansion Plot API (Section 2.7) ---
  listPlots(filter = {}) {
    return this.plotManager.listPlots(filter);
  }

  getPlot(plotId) {
    return this.plotManager.getPlot(plotId);
  }

  claimPlot(spec) {
    return this.plotManager.claimPlot(spec);
  }

  releasePlot(plotId, ownerId = null) {
    return this.plotManager.releasePlot(plotId, ownerId);
  }

  _addColliderToCurrentEnv(col) {
    if (!this.currentEnv || !col) return col;
    if (typeof this.currentEnv.addCollider === 'function') {
      return this.currentEnv.addCollider(col);
    }
    this.currentEnv.colliders.push(col);
    return col;
  }

  _removeColliderFromCurrentEnv(col) {
    if (!this.currentEnv || !col) return false;
    if (typeof this.currentEnv.removeCollider === 'function') {
      return this.currentEnv.removeCollider(col);
    }
    const idx = this.currentEnv.colliders.indexOf(col);
    if (idx !== -1) {
      this.currentEnv.colliders.splice(idx, 1);
      return true;
    }
    return false;
  }

  async loadArea(areaId, { spawnId = 'default', player = null, customPos = null } = {}) {
    const def = this.registry.getArea(areaId);
    if (!def) throw new Error(`Unknown area '${areaId}'`);

    // 1. Invalidate any pending async construction and dispose previous area cleanly
    const gen = ++this._loadGen;
    const isCancelled = () => gen !== this._loadGen;
    this._clearCurrentArea();

    this.currentAreaDef = def;
    const scope = new ResourceScope(`area:${areaId}`, { skipTextures: new Set([this.shadowTex]) });
    this._areaScope = scope;

    this.currentEnv = def.build({
      shadowTex: this.shadowTex,
      notify: this.notify,
      assets: this.assets,
      isCancelled,
      isMobile: this.isMobile,
    });
    scope.trackObject(this.currentEnv.root);
    this.areaContainer.add(this.currentEnv.root);

    // Initialize PlotManager for this area's declarative expansion plots
    this.plotManager = new PlotManager(def.plots || [], {
      getGroundHeight: (x, z) => this.currentEnv?.getGroundHeight?.(x, z),
      placeProp: (record, isPlotDisposed) => {
        const holder = new THREE.Group();
        holder.position.set(record.worldX, record.worldY, record.worldZ);
        holder.rotation.y = record.worldYaw || 0;
        this.areaContainer.add(holder);
        this._plotPropMeshes.set(record, holder);

        return this.assets
          .createPropInstance(record.slug, {
            sizing: record.sizing,
            targetHeight: record.targetHeight,
            scale: record.scale ?? 1.0,
            flatOnGround: record.flatOnGround,
          })
          .then((inst) => {
            if (isCancelled() || (typeof isPlotDisposed === 'function' && isPlotDisposed())) {
              disposeObjectTree(inst, { skipTextures: new Set([this.shadowTex]) });
              return null;
            }
            holder.add(inst);
            return inst;
          });
      },
      removeProp: (record) => {
        const holder = this._plotPropMeshes.get(record);
        if (holder) {
          this.areaContainer.remove(holder);
          disposeObjectTree(holder, { skipTextures: new Set([this.shadowTex]) });
          this._plotPropMeshes.delete(record);
        }
      },
      addCollider: (col) => this._addColliderToCurrentEnv(col),
      removeCollider: (col) => this._removeColliderFromCurrentEnv(col),
      addInteractable: (inter) => {
        this.dynamicInteractables.push(inter);
      },
      removeInteractable: (inter) => {
        inter.enabled = false;
        const idx = this.dynamicInteractables.indexOf(inter);
        if (idx !== -1) this.dynamicInteractables.splice(idx, 1);
      },
    });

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
      const gy = this.currentEnv.getGroundHeight(npcDef.position[0], npcDef.position[1]) ?? 0;
      const actor = new NpcActor(this.areaContainer, this.shadowTex, npcDef, gy, { isCancelled });
      this.npcs.push(actor);
      scope.trackObject(actor.root);
      this._addColliderToCurrentEnv({
        id: `npc_col_${npcDef.id}`,
        type: 'circle',
        x: npcDef.position[0],
        z: npcDef.position[1],
        r: 0.56,
        minY: gy,
        maxY: gy + 1.8,
        blocksFlight: true,
        ownerId: `npc:${npcDef.id}`,
      });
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
    await this._refreshForageables(gen);
    if (isCancelled()) return;

    // Spawn persistent placed decorations for this area
    const placedList = this.state.getPlacedProps(areaId);
    for (const entry of placedList) {
      await this._spawnPlacedProp(entry, gen);
      if (isCancelled()) return;
    }

    // Run optional feature-pack area hooks (with Plot API + cleanup tracking)
    for (const hook of this.areaHooks) {
      if (hook.areaId !== areaId || typeof hook.mount !== 'function') continue;
      const disposer = await hook.mount({
        areaId,
        areaManager: this,
        areaContainer: this.areaContainer,
        assets: this.assets,
        events: this.events,
        getGroundHeight: (x, z) => this.currentEnv.getGroundHeight(x, z),
        addInteractable: (inter) => this.dynamicInteractables.push(inter),
        addCollider: (col) => this._addColliderToCurrentEnv(col),
      });
      if (isCancelled()) {
        if (typeof disposer === 'function') disposer();
        return;
      }
      if (typeof disposer === 'function') {
        this._hookDisposers.push(disposer);
      }
    }

    // Position player at requested spawn (or restored saved coordinates)
    if (player) {
      const sp = customPos || def.spawns[spawnId] || def.spawns.default || [0, 0, 0];
      const gy = this.currentEnv.getGroundHeight(sp[0], sp[1]) ?? 0;
      player.setPosition(sp[0], gy, sp[1], sp[2] ?? 0);
      if (!def.allowFly && player.isFlying) {
        player.toggleFly(false, { allowFly: false });
      }
      const distId = this.currentEnv.getDistrictAt ? this.currentEnv.getDistrictAt(sp[0], sp[1]) : areaId;
      player.loco.districtId = distId;
      this.state.data.player.districtId = distId;
      this._updateShadowTarget(sp[0], gy, sp[1]);
    }

    // Persist current area & discovery flags
    this.state.data.player.areaId = areaId;
    if (areaId === 'cottage_interior') {
      this.state.setFlag('visited_cottage', true);
    }
    this.applyLighting();
    this.events.emit('area:loaded', {
      areaId,
      def,
      districtId: player?.loco?.districtId || areaId,
    });
  }

  /**
   * Deterministic area teardown following WORLD_AND_GAME_DESIGN.md Section 3.10:
   * 1. Dispose active hooks & plot handles
   * 2. Unregister interactions & colliders
   * 3. Stop/uncache NPC animation mixers
   * 4. Remove scene objects
   * 5. Dispose area-owned geometries, materials & textures once (preserving shared AssetManager templates)
   */
  _clearCurrentArea() {
    // Dispose active hooks first
    for (let i = this._hookDisposers.length - 1; i >= 0; i--) {
      try {
        this._hookDisposers[i]();
      } catch {
        // ignore
      }
    }
    this._hookDisposers.length = 0;

    // Release any remaining plot claims
    if (this.plotManager) {
      this.plotManager.releaseAll();
    }
    this._plotPropMeshes.clear();

    // Dispose NPC animation mixers
    for (const npc of this.npcs) {
      npc.dispose();
    }
    this.npcs = [];

    // Dispose forageable & placed prop holders explicitly
    const skipTex = new Set([this.shadowTex]);
    const extraStats = { geometries: 0, materials: 0, textures: 0 };
    const accumulate = (s) => {
      extraStats.geometries += s.geometries;
      extraStats.materials += s.materials;
      extraStats.textures += s.textures;
    };

    for (const node of this.forageNodes.values()) {
      this.areaContainer.remove(node.group);
      accumulate(disposeObjectTree(node.group, { skipTextures: skipTex }));
    }
    this.forageNodes.clear();

    for (const rec of this.placedNodes.values()) {
      this.areaContainer.remove(rec.group);
      accumulate(disposeObjectTree(rec.group, { skipTextures: skipTex }));
    }
    this.placedNodes.clear();

    // Remove remaining children from areaContainer
    while (this.areaContainer.children.length > 0) {
      this.areaContainer.remove(this.areaContainer.children[0]);
    }

    // Dispose area scope (terrain, paths, water, sky, cottage, scenery wrappers, NPCs)
    if (this._areaScope) {
      const scopeStats = this._areaScope.dispose();
      accumulate(scopeStats);
      this._areaScope = null;
    }

    this.lastDisposalStats = extraStats;
    this.dynamicInteractables = [];
    this.currentEnv = null;
    this.currentAreaDef = null;
  }

  applyLighting() {
    if (!this.currentAreaDef) return;
    const pal = this.currentAreaDef.outdoorLighting
      ? this.clock.getLightingPalette()
      : this.currentAreaDef.interiorPalette || this.clock.getLightingPalette();

    this.scene.background = new THREE.Color(pal.sky ?? pal.skyTop ?? 0x84d7f4);
    this.scene.fog = new THREE.Fog(pal.fog ?? pal.sky, pal.fogNear ?? 26, pal.fogFar ?? 68);
    this.sunLight.color.setHex(pal.sun);
    this.sunLight.intensity = pal.sunInt;
    this.hemiLight.color.setHex(pal.hemiSky ?? 0xf6fcff);
    if (pal.hemiGround != null) {
      this.hemiLight.groundColor.setHex(pal.hemiGround);
    }
    this.hemiLight.intensity = pal.hemiInt;
    this.rimLight.intensity = pal.rimInt ?? 0.42;

    if (Array.isArray(pal.sunDir)) {
      this._sunOffset.set(pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]);
    }
    if (this.currentEnv && typeof this.currentEnv.applyLighting === 'function') {
      this.currentEnv.applyLighting(pal);
    }
  }

  _updateShadowTarget(px, py, pz) {
    // Snap shadow frustum center to shadow-map texel increments to eliminate shadow shimmering!
    const shadowRes = this.sunLight.shadow.mapSize.x || 2048;
    const worldPerTexel = (this._shadowHalfExtent * 2) / shadowRes;
    const sx = Math.round(px / worldPerTexel) * worldPerTexel;
    const sz = Math.round(pz / worldPerTexel) * worldPerTexel;
    this.sunLight.target.position.set(sx, py, sz);
    this.sunLight.position.set(
      sx + this._sunOffset.x,
      py + this._sunOffset.y,
      sz + this._sunOffset.z,
    );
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

  async _refreshForageables(gen = this._loadGen) {
    if (!this.currentAreaDef || !this.currentEnv) return;
    const areaId = this.currentAreaDef.id;
    const skipTex = new Set([this.shadowTex]);

    for (const spawn of this.currentAreaDef.forageSpawns || []) {
      if (this.forageNodes.has(spawn.id)) continue;
      if (this.state.isSpawnCollectedToday(areaId, spawn.id)) continue;

      const itemDef = this.registry.getItem(spawn.itemId);
      if (!itemDef) continue;

      const holder = new THREE.Group();
      const gy = this.currentEnv.getGroundHeight(spawn.x, spawn.z) ?? 0;
      holder.position.set(spawn.x, gy, spawn.z);
      addBlobShadow(holder, this.shadowTex, 0.28, 0.015);

      const glow = new THREE.Mesh(
        new THREE.RingGeometry(0.22, 0.33, 18),
        new THREE.MeshBasicMaterial({
          color: spawn.districtId === 'starlight_beach' ? 0xffe4a8 : 0xffd6ec,
          transparent: true,
          opacity: 0.50,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.025;
      holder.add(glow);

      const slug = itemDef.propSlug || itemDef.id;
      const sizing = resolveSizingSpec(slug, {
        sizing: itemDef.sizing,
        targetHeight: itemDef.targetHeight,
      });
      const propVisual = await this.assets.createPropInstance(slug, {
        sizing,
        scale: 1.0,
        flatOnGround: Boolean(sizing.flatOnGround),
      });

      // Bail cleanly if area switched while loading asynchronously
      if (gen !== this._loadGen || !this.currentAreaDef || this.currentAreaDef.id !== areaId) {
        disposeObjectTree(holder, { skipTextures: skipTex });
        disposeObjectTree(propVisual, { skipTextures: skipTex });
        return;
      }

      const isFlatPickup = slug === 'seashell' || slug === 'sanddollar' || slug === 'starfish';
      const baseLift = isFlatPickup ? 0.025 : 0.04;
      propVisual.position.y = baseLift;
      holder.add(propVisual);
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
          disposeObjectTree(holder, { skipTextures: skipTex });
          this.forageNodes.delete(spawn.id);
          this.sound.playPickup(Math.floor(Math.random() * 5));
          const bonus = spawn.pearlBonus ? ` (+${spawn.pearlBonus} Pearls)` : '';
          this.notify(`${itemDef.icon || '✨'} Collected ${itemDef.name}!${bonus}`);
        },
      };
      this.dynamicInteractables.push(interactable);
      this.forageNodes.set(spawn.id, {
        group: holder,
        visual: propVisual,
        glow,
        baseLift,
        isFlatPickup,
        phase: (spawn.x * 0.7 + spawn.z * 1.1) % (Math.PI * 2),
        interactable,
      });
    }
  }

  async _spawnPlacedProp(entry, gen = this._loadGen) {
    if (!this.currentAreaDef || !this.currentEnv) return;
    if (this.placedNodes.has(entry.uid)) return;
    const itemDef = this.registry.getItem(entry.itemId);
    if (!itemDef) return;
    const areaId = this.currentAreaDef.id;
    const skipTex = new Set([this.shadowTex]);

    const holder = new THREE.Group();
    const gy = this.currentEnv.getGroundHeight(entry.x, entry.z) ?? 0;
    holder.position.set(entry.x, gy, entry.z);
    holder.rotation.y = entry.rotY || 0;

    const slug = itemDef.propSlug || itemDef.id;
    const sizing = resolveSizingSpec(slug, {
      sizing: itemDef.sizing,
      targetHeight: itemDef.targetHeight,
    });
    const visual = await this.assets.createPropInstance(slug, {
      sizing,
      scale: itemDef.worldScale || 1.0,
    });
    if (gen !== this._loadGen || !this.currentAreaDef || this.currentAreaDef.id !== areaId) {
      disposeObjectTree(visual, { skipTextures: skipTex });
      return;
    }
    holder.add(visual);
    this.areaContainer.add(holder);

    let collider = null;
    if (itemDef.colliderRadius && itemDef.colliderRadius > 0) {
      collider = this._addColliderToCurrentEnv({
        id: `placed_${entry.uid}`,
        type: 'circle',
        x: entry.x,
        z: entry.z,
        r: itemDef.colliderRadius,
        minY: gy,
        maxY: gy + 1.4,
        blocksFlight: false,
        ownerId: `placed:${entry.uid}`,
      });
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
    disposeObjectTree(rec.group, { skipTextures: new Set([this.shadowTex]) });
    rec.interactable.enabled = false;
    if (rec.collider) {
      this._removeColliderFromCurrentEnv(rec.collider);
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
    if (playerPos) {
      this._updateShadowTarget(playerPos.x, playerPos.y, playerPos.z);
    }
    for (const npc of this.npcs) {
      npc.update(dt, elapsed, playerPos);
    }
    for (const node of this.forageNodes.values()) {
      if (node.isFlatPickup) {
        // Beach shells/starfish stay naturally grounded with subtle sparkle ring pulse
        node.visual.position.y = node.baseLift + Math.sin(elapsed * 2.2 + node.phase) * 0.012;
      } else {
        node.visual.position.y = node.baseLift + Math.sin(elapsed * 2.6 + node.phase) * 0.04;
        node.visual.rotation.y = elapsed * 0.9 + node.phase;
      }
      node.glow.scale.setScalar(0.92 + Math.sin(elapsed * 3.0 + node.phase) * 0.09);
    }
  }
}
