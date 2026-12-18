import * as THREE from '../web_character_viewer/vendor/three.module.js';

import { EventBus } from './core/events.js';
import { DEFAULT_SAVE_KEY, SaveManager } from './core/save.js';
import { ContentRegistry } from './core/registry.js';
import { FeatureManager } from './core/features.js';
import { GameClock } from './core/clock.js';
import { GameState } from './core/game_state.js';
import { SoundEngine } from './core/audio.js';
import { AssetManager } from './core/assets.js';

import { DialogueEngine } from './systems/dialogue.js';
import { InteractionSystem } from './systems/interaction.js';
import { PlacementSystem } from './systems/placement.js';
import { ActivityRunner } from './systems/activities.js';
import { DebugTools, isDebugEnabled } from './systems/debug.js';
import { GameUI } from './systems/ui.js';

import { createBlobShadowTexture, registerProceduralPropFallbacks } from './world/prop_builders.js';
import { CinnamorollController } from './world/character.js';
import { AreaManager } from './world/area_manager.js';

import { CLOUDBERRY_COVE_AREA } from './world/areas/cloudberry_cove.js';
import { COTTAGE_INTERIOR_AREA } from './world/areas/cottage_interior.js';
import { STARLIGHT_BEACH_AREA } from './world/areas/starlight_beach.js';

import { ITEMS } from './content/items.js';
import { NPCS } from './content/npcs.js';
import { QUESTS } from './content/quests.js';
import { STAR_CATCH_ACTIVITY } from './content/activities.js';
import { createTropicalMusicBoxPack } from './content/packs/tropical_music_box.js';
import { createLuckyLanternPack } from './content/packs/lucky_lantern_festival.js';

// --- 0. Parse URL Playtest / Automation Parameters ---
const urlParams = new URLSearchParams(window.location.search);
const debugMode = isDebugEnabled(window.location.search);
const customSaveKey = urlParams.get('saveKey') || DEFAULT_SAVE_KEY;
const forceFallbackProps = urlParams.get('fallback') === '1' || urlParams.get('fallback') === 'true';
const forcedTimePhase = urlParams.get('time'); // morning | day | golden | starlight
const startFresh = urlParams.get('fresh') === '1';

// --- 1. Core Systems (Events, Versioned Save, Clock, Registry, Features, Assets) ---
const events = new EventBus();
const saveManager = new SaveManager({ key: customSaveKey });
const initialSave = startFresh ? saveManager.reset() : saveManager.load();
const clock = new GameClock(initialSave, events);
clock.checkRealtimeRollover();

const registry = new ContentRegistry();
registry.registerItems(ITEMS);
registry.registerNpcs(NPCS);
registry.registerQuests(QUESTS);
registry.registerArea(CLOUDBERRY_COVE_AREA);
registry.registerArea(COTTAGE_INTERIOR_AREA);
registry.registerArea(STARLIGHT_BEACH_AREA);
registry.registerActivity(STAR_CATCH_ACTIVITY);

const sound = new SoundEngine(initialSave.settings.muted);
const assets = new AssetManager({ forceProceduralFallback: forceFallbackProps });
registerProceduralPropFallbacks(assets);

// Apply enabled isolated content packs (respecting ?disable=<id> & persisted save overrides)
const areaHooks = [];
const features = new FeatureManager({
  saveData: initialSave,
  urlOverrides: FeatureManager.parseUrlOverrides(window.location.search),
  events,
});
features.registerPack(createTropicalMusicBoxPack({ THREE }));
features.registerPack(createLuckyLanternPack({ THREE }));
features.applyEnabledPacks({ registry, assets, areaHooks });

const gameState = new GameState({ saveManager, registry, events, initialData: initialSave });

if (forcedTimePhase) {
  const phaseMins = { morning: 9 * 60, day: 13 * 60 + 25, golden: 18 * 60 + 15, starlight: 21 * 60 + 30 };
  if (forcedTimePhase in phaseMins) {
    gameState.data.clock.mode = 'cozy';
    gameState.data.clock.minutesOfDay = phaseMins[forcedTimePhase];
  }
}

// --- 3. Three.js Renderer, Scene & Animal Crossing Elevated Camera ---
const canvas = document.getElementById('gameCanvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(37, window.innerWidth / window.innerHeight, 0.1, 140);

const CAMERA_MODES = [
  { name: 'Cozy', offset: new THREE.Vector3(0, 8.4, 11.6), lookOffset: new THREE.Vector3(0, 0.45, -1.65) },
  { name: 'Close', offset: new THREE.Vector3(0, 5.4, 7.6), lookOffset: new THREE.Vector3(0, 0.6, -0.55) },
  { name: 'Scenic', offset: new THREE.Vector3(0, 11.4, 15.2), lookOffset: new THREE.Vector3(0, 0.3, -2.1) },
];
let cameraModeIdx = gameState.data.settings.cameraMode || 0;

// --- 4. World, Player, Gameplay Systems & Cozy UI ---
const shadowTex = createBlobShadowTexture();
const player = new CinnamorollController(scene, shadowTex);
const dialogue = new DialogueEngine({ registry, gameState, events });
const interactions = new InteractionSystem(events);
const placement = new PlacementSystem({ scene, assets, gameState, events, sound });
const activities = new ActivityRunner({ registry, scene, gameState, events, sound });

// Ground walk target ring
const targetRing = new THREE.Mesh(
  new THREE.RingGeometry(0.24, 0.36, 28),
  new THREE.MeshBasicMaterial({
    color: 0xff8bb7,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
targetRing.rotation.x = -Math.PI / 2;
targetRing.visible = false;
scene.add(targetRing);

let cinnamorollOutfits = [];

const ui = new GameUI({
  registry,
  gameState,
  clock,
  events,
  dialogue,
  sound,
  placement,
  features,
  callbacks: {
    onToggleFly: () => toggleFlyMode(),
    onInteract: () => triggerPrimaryInteract(),
    onStartPlace: (itemId, itemDef) => placement.startPlacing(itemId, itemDef),
    onConfirmPlace: () => {
      if (areaManager.currentAreaDef) {
        const res = placement.confirm(areaManager.currentAreaDef.id);
        if (res) ui.notify('🏡 Decoration placed and saved!', 2.4);
      }
    },
    onCancelActivity: () => activities.cancel(),
    getActivityTitle: () => activities.currentDef?.title || null,
    onSetEmote: (emote) => {
      player.setEmote(emote);
      gameState.setEmote(emote);
    },
    onSelectOutfit: async (outfit) => {
      await equipOutfit(outfit, { burst: true });
    },
    onCycleCamera: () => {
      cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
      gameState.data.settings.cameraMode = cameraModeIdx;
      gameState.touch();
      ui.notify(`📷 Camera: ${CAMERA_MODES[cameraModeIdx].name}`, 1.8);
    },
    onExportSave: () => saveManager.exportJson(gameState.data),
    onImportSave: (rawJson) => {
      const res = saveManager.safeImportJson(rawJson);
      if (res.ok) {
        gameState.replaceData(res.data);
        clock.data = res.data;
        const targetArea = registry.getArea(res.data.player.areaId) ? res.data.player.areaId : 'cloudberry_cove';
        travelToArea(targetArea, {
          customPos: [res.data.player.position[0], res.data.player.position[2], res.data.player.yaw || 0],
          fade: false,
        });
      }
      return res;
    },
    onResetSave: async () => {
      await resetToFresh();
    },
  },
});

async function resetToFresh() {
  const fresh = saveManager.reset();
  gameState.replaceData(fresh);
  clock.data = fresh;
  await travelToArea(fresh.player.areaId, {
    customPos: [fresh.player.position[0], fresh.player.position[2], fresh.player.yaw],
    fade: false,
  });
  const defOutfit = cinnamorollOutfits.find((o) => o.id === 'default') || cinnamorollOutfits[0];
  if (defOutfit) await equipOutfit(defOutfit, { burst: false, silent: true });
  ui.notify('✨ Island reset back to sunny Day 1!', 3.0);
}

const areaManager = new AreaManager({
  scene,
  registry,
  assets,
  gameState,
  clock,
  events,
  sound,
  shadowTex,
  areaHooks,
  notify: (msg, dur) => ui.notify(msg, dur),
});

// --- 5. Area Travel, Outfit Equip, Fly & Activity Hooks ---
let isTransitioning = false;
const camCurrentPos = new THREE.Vector3(0, 8.4, 12.0);
const camCurrentLook = new THREE.Vector3(0, 0.45, -1.3);

function snapCameraToPlayer() {
  const cfg = CAMERA_MODES[cameraModeIdx];
  const isInterior = areaManager.currentAreaDef && !areaManager.currentAreaDef.outdoorLighting;
  const off = isInterior ? new THREE.Vector3(0, 6.4, 8.8) : cfg.offset;
  camCurrentPos.copy(player.root.position).add(off);
  camCurrentLook.copy(player.root.position).add(cfg.lookOffset);
  camera.position.copy(camCurrentPos);
  camera.lookAt(camCurrentLook);
}

async function travelToArea(areaId, { spawnId = 'default', customPos = null, fade = true } = {}) {
  if (isTransitioning) return;
  isTransitioning = true;
  walkTarget = null;
  targetRing.visible = false;
  placement.cancel();
  if (activities.isRunning()) activities.cancel();
  sound.playPortal();

  const run = async () => {
    await areaManager.loadArea(areaId, { spawnId, player, customPos });
    ui.setFlyButtonState(player.isFlying);
    snapCameraToPlayer();
    persistPlayerPosition(true);
  };

  try {
    if (fade) await ui.withFade(run);
    else await run();
  } finally {
    isTransitioning = false;
  }
}

async function equipOutfit(outfit, { burst = true, silent = false } = {}) {
  if (player.isLoadingOutfit) return;
  let glbUrl = outfit.glb;
  if (!outfit.extracted) {
    ui.notify(`✂️ Tailoring ${outfit.label}…`, 8.0);
    const resp = await fetch(`/api/extract?name=cinnamoroll&outfit=${encodeURIComponent(outfit.id)}`, {
      method: 'POST',
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      ui.notify(`Couldn't extract ${outfit.label}`, 3.0);
      return;
    }
    outfit.extracted = true;
  }
  await player.loadOutfit(glbUrl, outfit.id, { burst });
  gameState.setEquippedOutfit(outfit.id);
  if (burst) sound.playOutfitSparkle();
  if (!silent) {
    const label = outfit.id === 'default' ? 'Little Sailor' : outfit.label;
    ui.notify(`👗 Wearing ${label}!`, 2.4);
  }
}

function toggleFlyMode() {
  if (!areaManager.currentAreaDef?.allowFly) {
    ui.notify('Too cozy to fly indoors — try flying outside!', 2.2);
    return;
  }
  const flying = player.toggleFly(null, { allowFly: true });
  gameState.data.player.flying = flying;
  gameState.touch();
  ui.setFlyButtonState(flying);
  if (flying) sound.playOutfitSparkle();
}

function triggerPrimaryInteract() {
  if (placement.isPlacing()) {
    if (areaManager.currentAreaDef) {
      const res = placement.confirm(areaManager.currentAreaDef.id);
      if (res) ui.notify('🏡 Decoration placed and saved!', 2.4);
    }
    return;
  }
  if (interactions.trigger()) return;
  // Friendly wave if nothing is in interaction range!
  walkTarget = null;
  targetRing.visible = false;
  player.triggerAction('Cinnamoroll_Wave', 1.7, 'EmoteB');
}

events.on('area:requestTravel', ({ areaId, spawnId }) => {
  travelToArea(areaId, { spawnId, fade: true });
});
events.on('dialogue:requestStart', ({ npcId }) => {
  walkTarget = null;
  targetRing.visible = false;
  dialogue.startNpcDialogue(npcId);
});
events.on('activity:requestStart', ({ activityId }) => {
  if (!areaManager.currentAreaDef?.outdoorLighting) {
    ui.notify('Step outside to Cloudberry Cove or Starlight Beach to play!', 3.0);
    return;
  }
  activities.start(activityId, {
    getGroundHeight: (x, z) => areaManager.currentEnv.getGroundHeight(x, z),
    getPlayBounds: () => areaManager.currentEnv.getPlayBounds(),
  });
});

// --- 6. Input Handling (Keyboard + Click/Tap-to-walk + Hold-Drag Steer) ---
const keys = new Set();
let walkTarget = null;
let isPointerDown = false;
let pointerDownPos = { x: 0, y: 0 };
let isDraggingSteer = false;
const dragSteerVec = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();

function raycastGround(clientX, clientY) {
  if (!areaManager.currentEnv?.groundMesh) return null;
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(areaManager.currentEnv.groundMesh, false);
  return hits.length > 0 ? hits[0].point : null;
}

canvas.addEventListener('pointerdown', (e) => {
  if (ui.isBlockingInput()) return;
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  isPointerDown = true;
  isDraggingSteer = false;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  dragSteerVec.set(0, 0, 0);
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!isPointerDown || ui.isBlockingInput()) return;
  const dx = e.clientX - pointerDownPos.x;
  const dy = e.clientY - pointerDownPos.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 18) {
    isDraggingSteer = true;
    walkTarget = null;
    targetRing.visible = false;
    const mag = Math.min(1, dist / 72);
    dragSteerVec.set((dx / dist) * mag, 0, (dy / dist) * mag);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!isPointerDown) return;
  isPointerDown = false;
  if (!isDraggingSteer && !ui.isBlockingInput()) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt) {
      if (placement.isPlacing()) {
        placement.setPreviewAt(pt.x, areaManager.currentEnv.getGroundHeight(pt.x, pt.z), pt.z);
        const res = placement.confirm(areaManager.currentAreaDef.id);
        if (res) ui.notify('🏡 Decoration placed and saved!', 2.4);
      } else {
        walkTarget = new THREE.Vector3(pt.x, areaManager.currentEnv.getGroundHeight(pt.x, pt.z), pt.z);
        targetRing.position.set(pt.x, walkTarget.y + 0.04, pt.z);
        targetRing.visible = true;
      }
    }
  }
  isDraggingSteer = false;
  dragSteerVec.set(0, 0, 0);
});

canvas.addEventListener('pointercancel', () => {
  isPointerDown = false;
  isDraggingSteer = false;
  dragSteerVec.set(0, 0, 0);
});

window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') {
    if (e.key === 'Escape') ui.closeModal();
    return;
  }
  const code = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    e.preventDefault();
  }
  keys.add(code);

  if (code === 'Escape') {
    if (dialogue.isOpen()) dialogue.close();
    else if (ui.activeModal) ui.closeModal();
    else if (placement.isPlacing()) placement.cancel();
    return;
  }
  if (ui.isBlockingInput()) return;

  if (code === 'KeyE' || code === 'Enter') triggerPrimaryInteract();
  else if (code === 'Space') toggleFlyMode();
  else if (code === 'KeyR' && placement.isPlacing()) placement.rotate(Math.PI / 4);
  else if (code === 'KeyQ') ui.openModal('quests');
  else if (code === 'KeyB' || code === 'KeyI') ui.openModal('bag');
  else if (code === 'KeyO') ui.openModal('outfits');
  else if (code === 'KeyM') ui.openModal('map');
  else if (code === 'KeyF') player.triggerAction('Cinnamoroll_Dance', 2.4, 'EmoteC');
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  isPointerDown = false;
  isDraggingSteer = false;
  dragSteerVec.set(0, 0, 0);
});

// --- 7. Main Game Loop & Position Auto-Save ---
let posSaveTimer = 0;
function persistPlayerPosition(immediate = false) {
  gameState.data.player.position = [
    Number(player.root.position.x.toFixed(2)),
    Number(player.root.position.y.toFixed(2)),
    Number(player.root.position.z.toFixed(2)),
  ];
  gameState.data.player.yaw = Number(player.yaw.toFixed(2));
  if (immediate) saveManager.saveNow(gameState.data);
  else saveManager.scheduleSave(gameState.data, 450);
}

const frameClock = new THREE.Clock();
const moveVec = new THREE.Vector3();
const desiredCamPos = new THREE.Vector3();
const desiredCamLook = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(frameClock.getDelta(), 0.05);
  const elapsed = frameClock.elapsedTime;

  clock.update(dt);
  ui.update(dt);

  moveVec.set(0, 0, 0);
  if (!ui.isBlockingInput() && !isTransitioning) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) moveVec.z -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) moveVec.z += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) moveVec.x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) moveVec.x += 1;

    if (moveVec.lengthSq() > 0) {
      moveVec.normalize();
      walkTarget = null;
      targetRing.visible = false;
    } else if (isDraggingSteer && dragSteerVec.lengthSq() > 0.001) {
      moveVec.copy(dragSteerVec);
    } else if (walkTarget) {
      const dx = walkTarget.x - player.root.position.x;
      const dz = walkTarget.z - player.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.34) {
        walkTarget = null;
        targetRing.visible = false;
      } else {
        const slow = Math.min(1, dist / 1.15);
        moveVec.set((dx / dist) * slow, 0, (dz / dist) * slow);
      }
    }
  }

  const isSprinting =
    keys.has('ShiftLeft') ||
    keys.has('ShiftRight') ||
    (walkTarget !== null && Math.hypot(walkTarget.x - player.root.position.x, walkTarget.z - player.root.position.z) > 4.2);

  player.update(dt, elapsed, moveVec, isSprinting, areaManager.currentEnv);
  areaManager.update(dt, elapsed, player.root.position);

  if (placement.isPlacing() && areaManager.currentEnv) {
    placement.updatePreview(player.root.position, player.yaw, areaManager.currentEnv.getGroundHeight);
  }

  interactions.update(player.root.position, areaManager.getAllInteractables(), {
    disabled: ui.isBlockingInput() || placement.isPlacing() || isTransitioning,
  });

  if (activities.isRunning()) {
    activities.update(dt, elapsed, player.root.position, player.hoverHeight);
  }

  if (targetRing.visible) {
    const s = 0.88 + Math.sin(elapsed * 7.0) * 0.14;
    targetRing.scale.set(s, s, 1);
  }

  // Periodic position persistence while exploring
  if (player.speed > 0.2) {
    posSaveTimer += dt;
    if (posSaveTimer >= 1.2) {
      posSaveTimer = 0;
      persistPlayerPosition(false);
    }
  }

  // Smooth Animal Crossing camera follow
  const cfg = CAMERA_MODES[cameraModeIdx];
  const isInterior = areaManager.currentAreaDef && !areaManager.currentAreaDef.outdoorLighting;
  const offset = isInterior ? new THREE.Vector3(0, 6.4, 8.8) : cfg.offset;
  desiredCamPos.copy(player.root.position).add(offset);
  desiredCamPos.y += player.hoverHeight * 0.45;
  desiredCamLook.copy(player.root.position).add(cfg.lookOffset);
  desiredCamLook.y += player.hoverHeight * 0.55;

  const camLerp = 1 - Math.exp(-5.5 * dt);
  camCurrentPos.lerp(desiredCamPos, camLerp);
  camCurrentLook.lerp(desiredCamLook, camLerp);
  camera.position.copy(camCurrentPos);
  camera.lookAt(camCurrentLook);

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener('beforeunload', () => persistPlayerPosition(true));

// --- 8. Bootstrap ---
async function init() {
  ui.setLoading(true, 'Loading local HKIA props & Cinnamoroll outfits…');
  await assets.loadPropsIndex();

  try {
    const resp = await fetch('/api/characters');
    if (resp.ok) {
      const payload = await resp.json();
      const cin = (payload.characters || []).find((c) => c.key === 'cinnamoroll' || c.slug === 'cinnamoroll');
      if (cin && Array.isArray(cin.outfits)) {
        cinnamorollOutfits = cin.outfits;
      }
    }
  } catch (err) {
    console.warn('Could not load outfits API:', err);
  }

  if (!cinnamorollOutfits.length) {
    cinnamorollOutfits = [
      { id: 'default', label: 'Default', glb: '/extracted/characters/cinnamoroll/character.glb', extracted: true },
    ];
  }
  ui.setOutfitsCatalog(cinnamorollOutfits);

  // Restore saved area, position, outfit, emote, and flight state
  const savedPlayer = gameState.data.player;
  const startArea = registry.getArea(savedPlayer.areaId) ? savedPlayer.areaId : 'cloudberry_cove';
  const startOutfit = cinnamorollOutfits.find((o) => o.id === savedPlayer.outfitId) || cinnamorollOutfits[0];

  ui.setLoading(true, `Entering ${registry.getArea(startArea).name}…`);
  await areaManager.loadArea(startArea, {
    player,
    customPos: [savedPlayer.position[0], savedPlayer.position[2], savedPlayer.yaw || 0],
  });
  player.setEmote(savedPlayer.emote || 'EmoteA');
  await player.loadOutfit(startOutfit.glb, startOutfit.id, { burst: false });
  if (savedPlayer.flying && areaManager.currentAreaDef?.allowFly) {
    player.toggleFly(true, { allowFly: true });
    ui.setFlyButtonState(true);
  }
  snapCameraToPlayer();

  ui.setLoading(false);
  ui.refreshHud();
  if (saveManager.lastLoadStatus.status !== 'ok') {
    ui.notify(`⚠️ ${saveManager.lastLoadStatus.warning} (Backup preserved.)`, 5.0);
  } else {
    ui.notify('☁️ Welcome to Cloudberry Cove! Walk up to Pekkle or forage glowing Cloudberries!', 4.4);
  }

  // Initialize gated Developer Playtest Tools (UI ONLY mounts when ?debug=1)
  const debugTools = new DebugTools({
    registry,
    events,
    saveManager,
    clock,
    gameState,
    features,
    assets,
    player,
    areaManager,
    dialogue,
    interactions,
    placement,
    activities,
    ui,
    travelToArea,
    equipOutfitById: async (id) => {
      const o = cinnamorollOutfits.find((x) => x.id === id);
      if (o) await equipOutfit(o, { burst: true });
    },
    resetToFresh,
  });
  if (debugMode) {
    debugTools.mountOverlay();
    window.__DEBUG__ = debugTools.createApi();
  }

  // Expose clean debug/test handle for future agents & browser smoke tests
  window.__GAME__ = {
    registry,
    features,
    events,
    saveManager,
    clock,
    state: gameState,
    assets,
    player,
    areaManager,
    dialogue,
    interactions,
    placement,
    activities,
    ui,
    travelToArea,
    equipOutfitById: async (id) => {
      const o = cinnamorollOutfits.find((x) => x.id === id);
      if (o) await equipOutfit(o, { burst: true });
    },
    walkTo: (x, z) => {
      walkTarget = new THREE.Vector3(x, areaManager.currentEnv.getGroundHeight(x, z), z);
      targetRing.position.set(x, walkTarget.y + 0.04, z);
      targetRing.visible = true;
    },
    interact: triggerPrimaryInteract,
    toggleFly: toggleFlyMode,
    getState: () => ({
      areaId: areaManager.currentAreaDef?.id,
      pos: player.root.position.toArray().map((v) => Number(v.toFixed(2))),
      anim: player.activeActionName,
      flying: player.isFlying,
      outfit: player.currentOutfitId,
      pearls: gameState.getPearls(),
      inventory: { ...gameState.data.inventory },
      quests: {
        active: Object.keys(gameState.data.quests.active),
        completed: [...gameState.data.quests.completed],
      },
      placedCount: gameState.getPlacedProps(areaManager.currentAreaDef?.id || 'cloudberry_cove').length,
      extractedPropsLoaded: assets._propIndex.size,
      fallbackMode: Boolean(assets.forceProceduralFallback),
      missingAssets: assets.missingAssetDiagnostics.slice(),
      features: features.listPacks(),
      debugEnabled: debugMode,
      nearestPrompt: interactions.activeTarget?.label || null,
    }),
  };

  animate();
}

init().catch((err) => {
  console.error(err);
  ui.setLoading(true, `Failed to start: ${err.message}`);
});
