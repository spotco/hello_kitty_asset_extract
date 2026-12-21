import * as THREE from '../web_character_viewer/vendor/three.module.js';

import { EventBus } from './core/events.js';
import { DEFAULT_SAVE_KEY, SaveManager, reconcileWorldLayout } from './core/save.js';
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
import { CozyCameraRig } from './world/camera_rig.js';
import { AreaManager } from './world/area_manager.js';

import { CLOUDBERRY_COVE_AREA } from './world/areas/cloudberry_cove.js';
import { COTTAGE_INTERIOR_AREA } from './world/areas/cottage_interior.js';

import { ITEMS } from './content/items.js';
import { NPCS } from './content/npcs.js';
import { QUESTS } from './content/quests.js';
import { STAR_CATCH_ACTIVITY } from './content/activities.js';
import { createTropicalMusicBoxPack } from './content/packs/tropical_music_box.js';

// --- 0. Parse URL Playtest / Automation Parameters ---
const urlParams = new URLSearchParams(window.location.search);
const debugMode = isDebugEnabled(window.location.search);
const customSaveKey = urlParams.get('saveKey') || DEFAULT_SAVE_KEY;
const forceFallbackProps = urlParams.get('fallback') === '1' || urlParams.get('fallback') === 'true';
const forcedTimePhase = urlParams.get('time'); // morning | day | golden | starlight
const startFresh = urlParams.get('fresh') === '1';

const isMobileViewport = () => window.innerWidth <= 768 || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
const prefersReducedMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

// --- 1. Core Systems (Events, Versioned Save, Clock, Registry, Features, Assets) ---
const events = new EventBus();
const saveManager = new SaveManager({ key: customSaveKey });
const initialSave = reconcileWorldLayout(startFresh ? saveManager.reset() : saveManager.load());
const clock = new GameClock(initialSave, events);
clock.checkRealtimeRollover();

const registry = new ContentRegistry();
registry.registerItems(ITEMS);
registry.registerNpcs(NPCS);
registry.registerQuests(QUESTS);
registry.registerArea(CLOUDBERRY_COVE_AREA);
registry.registerArea(COTTAGE_INTERIOR_AREA);
registry.registerActivity(STAR_CATCH_ACTIVITY);

const sound = new SoundEngine(initialSave.settings.muted);
const assets = new AssetManager({ forceProceduralFallback: forceFallbackProps });
registerProceduralPropFallbacks(assets);

const gameState = new GameState({ saveManager, registry, events, initialData: initialSave });

// Live getter guarantees `features.saveData` ALWAYS references the active save after reset/import!
const areaHooks = [];
const features = new FeatureManager({
  getSaveData: () => gameState.data,
  urlOverrides: FeatureManager.parseUrlOverrides(window.location.search),
  events,
});
features.registerPack(createTropicalMusicBoxPack({ THREE }));
features.applyEnabledPacks({ registry, assets, areaHooks });

/**
 * Centralized save replacement (PR #2 follow-up fix):
 * Guarantees `gameState.data`, `clock.data`, and `features.saveData` always reference
 * the exact same replacement save object after reset or import.
 */
function replaceActiveSave(nextData) {
  const reconciled = reconcileWorldLayout(nextData);
  gameState.replaceData(reconciled);
  clock.data = reconciled;
  features.setSaveData(reconciled);
  return reconciled;
}

if (forcedTimePhase) {
  const phaseMins = { morning: 9 * 60, day: 13 * 60 + 25, golden: 18 * 60 + 15, starlight: 21 * 60 + 30 };
  if (forcedTimePhase in phaseMins) {
    gameState.data.clock.mode = 'cozy';
    gameState.data.clock.minutesOfDay = phaseMins[forcedTimePhase];
  }
}

// --- 2. Three.js Renderer, Scene & Cozy Camera Rig ---
const canvas = document.getElementById('gameCanvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const mobileStart = isMobileViewport();
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobileStart ? 1.5 : 2.0));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(37, window.innerWidth / window.innerHeight, 0.1, 140);
const cameraRig = new CozyCameraRig(camera, { modeIndex: gameState.data.settings.cameraMode || 0 });
cameraRig.reducedMotion = prefersReducedMotion();

// --- 3. World, Player, Gameplay Systems & Cozy UI ---
const shadowTex = createBlobShadowTexture();
const player = new CinnamorollController(scene, shadowTex, { events });
player.reducedMotion = prefersReducedMotion();
const dialogue = new DialogueEngine({ registry, gameState, events });
const interactions = new InteractionSystem(events);
const placement = new PlacementSystem({ scene, assets, gameState, events, sound });
const activities = new ActivityRunner({ registry, scene, assets, gameState, events, sound });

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

// Input state (declared early so UI & travel hooks can clear held input cleanly)
const keys = new Set();
let spaceHeld = false;
let jumpBtnHeld = false;
let walkTarget = null;
let steerPointerId = null;
let pointerDownPos = { x: 0, y: 0 };
let isDraggingSteer = false;
const dragSteerVec = new THREE.Vector3();
let dragSteerMag = 0;

function clearAllHeldInput({ keepWalkTarget = false } = {}) {
  keys.clear();
  spaceHeld = false;
  jumpBtnHeld = false;
  steerPointerId = null;
  isDraggingSteer = false;
  dragSteerVec.set(0, 0, 0);
  dragSteerMag = 0;
  if (!keepWalkTarget) {
    walkTarget = null;
    targetRing.visible = false;
  }
}

function handleJumpButtonDown() {
  if (!areaManager.currentAreaDef?.allowFly && areaManager.currentAreaDef?.allowJump === false) {
    ui.notify('Too cozy to jump or fly indoors — step outside!', 2.2);
    return;
  }
  if (placement.isPlacing()) return;
  jumpBtnHeld = true;
  player.queueJumpPress();
}

function handleJumpButtonUp() {
  jumpBtnHeld = false;
}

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
    onJumpPointerDown: () => handleJumpButtonDown(),
    onJumpPointerUp: () => handleJumpButtonUp(),
    onToggleFly: () => handleJumpButtonDown(),
    onInteract: () => triggerPrimaryInteract(),
    onStartPlace: (itemId, itemDef) => placement.startPlacing(itemId, itemDef),
    onConfirmPlace: () => {
      if (areaManager.currentAreaDef) {
        const res = placement.confirm(areaManager.currentAreaDef.id);
        if (res) ui.notify('🏡 Decoration placed and saved!', 2.4);
      }
    },
    onCancelActivity: () => activities.cancel(),
    onSetEmote: (emote) => {
      player.setEmote(emote);
      gameState.setEmote(emote);
    },
    onSelectOutfit: async (outfit) => {
      await equipOutfit(outfit, { burst: true });
    },
    onCycleCamera: () => {
      const modeName = cameraRig.cycleMode();
      gameState.data.settings.cameraMode = cameraRig.modeIndex;
      gameState.touch();
      ui.notify(`📷 Camera: ${modeName}`, 1.8);
    },
    onExportSave: () => saveManager.exportJson(gameState.data),
    onImportSave: (rawJson) => {
      const res = saveManager.safeImportJson(rawJson);
      if (res.ok) {
        const reconciled = replaceActiveSave(res.data);
        const targetArea = registry.getArea(reconciled.player.areaId) ? reconciled.player.areaId : 'cloudberry_cove';
        travelToArea(targetArea, {
          customPos: [reconciled.player.position[0], reconciled.player.position[2], reconciled.player.yaw || 0],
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
  const fresh = replaceActiveSave(saveManager.reset());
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
  isMobile: mobileStart,
  notify: (msg, dur) => ui.notify(msg, dur),
});

// --- 4. Area Travel, Outfit Equip, Locomotion Events & Activity Hooks ---
let isTransitioning = false;

function snapCameraToPlayer() {
  const isInterior = Boolean(areaManager.currentAreaDef && !areaManager.currentAreaDef.outdoorLighting);
  const gy = areaManager.currentEnv?.getGroundHeight?.(player.root.position.x, player.root.position.z);
  cameraRig.snap({
    x: player.root.position.x,
    y: player.root.position.y,
    z: player.root.position.z,
    groundY: Number.isFinite(gy) ? gy : player.root.position.y,
    isInterior,
  });
}

async function travelToArea(areaId, { spawnId = 'default', customPos = null, fade = true } = {}) {
  if (isTransitioning) return;
  isTransitioning = true;
  clearAllHeldInput();
  placement.cancel();
  if (activities.isRunning()) activities.cancel();
  sound.playPortal();

  const sameAreaFastTravel =
    areaManager.currentAreaDef &&
    areaManager.currentAreaDef.id === areaId &&
    areaManager.currentEnv &&
    (spawnId !== 'default' || customPos !== null || areaId === 'cloudberry_cove');

  const run = async () => {
    cameraRig.clearOcclusionFades();
    if (sameAreaFastTravel && areaManager.currentAreaDef.id === areaId && !customPos) {
      // Fast-travel to a district arrival anchor inside the already-loaded unified island
      const def = areaManager.currentAreaDef;
      const sp = def.spawns[spawnId] || def.spawns.default || [0, 4.0, 0];
      const gy = areaManager.currentEnv.getGroundHeight(sp[0], sp[1]) ?? 0;
      player.setPosition(sp[0], gy, sp[1], sp[2] ?? 0);
      const distId = areaManager.currentEnv.getDistrictAt ? areaManager.currentEnv.getDistrictAt(sp[0], sp[1]) : areaId;
      player.loco.districtId = distId;
      gameState.data.player.districtId = distId;
      ui._applyDistrictLabel(def, distId);
    } else {
      await areaManager.loadArea(areaId, { spawnId, player, customPos });
    }
    ui.setFlyButtonState(player.locomotionMode);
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

function triggerPrimaryInteract() {
  if (placement.isPlacing()) {
    if (areaManager.currentAreaDef) {
      const res = placement.confirm(areaManager.currentAreaDef.id);
      if (res) ui.notify('🏡 Decoration placed and saved!', 2.4);
    }
    return;
  }
  if (interactions.trigger()) return;
  walkTarget = null;
  targetRing.visible = false;
  player.triggerAction('Cinnamoroll_Wave', 1.7, 'EmoteB');
}

events.on('area:requestTravel', ({ areaId, spawnId }) => {
  travelToArea(areaId, { spawnId, fade: true });
});
events.on('dialogue:requestStart', ({ npcId }) => {
  clearAllHeldInput();
  dialogue.startNpcDialogue(npcId);
});
events.on('dialogue:opened', () => clearAllHeldInput());
events.on('activity:requestStart', ({ activityId }) => {
  if (!areaManager.currentAreaDef?.outdoorLighting) {
    ui.notify('Step outside onto Cloudberry Island to play!', 3.0);
    return;
  }
  activities.start(activityId, {
    getGroundHeight: (x, z) => areaManager.currentEnv.getGroundHeight(x, z),
    getPlayBounds: (id) => areaManager.currentEnv.getPlayBounds(id || activityId),
  });
});

events.on('player:flightStarted', () => {
  gameState.data.player.flying = true;
  gameState.touch();
  sound.playOutfitSparkle();
});
events.on('player:landed', () => {
  if (gameState.data.player.flying) {
    gameState.data.player.flying = false;
    gameState.touch();
  }
});
events.on('player:districtEntered', ({ to }) => {
  gameState.data.player.districtId = to;
  if (to === 'starlight_beach') {
    gameState.setFlag('visited_beach', true);
  }
});

// --- BGM: district/area music switching (see Game/core/audio.js + docs/audio/) ---
// District classification reuses the authoritative env.getDistrictAt(x, z)
// (terrain.getIslandDistrictAt) — no hardcoded district coordinates here.
const DISTRICT_TO_BGM = {
  cloudberry_cove: 'overworld',
  starlight_beach: 'starlight_beach',
  blossom_garden: 'blossom_garden',
  cloudrest_heights: 'cloudrest_heights',
};
const BGM_DWELL_MS = 1500; // hysteresis: a new district must persist this long before switching
let bgmTrack = null;
let bgmPendingTrack = null;
let bgmPendingSince = 0;
let bgmLastAreaId = null;

function desiredBgmTrack() {
  const areaId = areaManager.currentAreaDef?.id;
  if (!areaId) return null;
  if (areaId === 'cottage_interior') return 'inside_house';
  if (areaId !== 'cloudberry_cove') return 'overworld';
  const district = areaManager.currentEnv?.getDistrictAt?.(player.root.position.x, player.root.position.z);
  return DISTRICT_TO_BGM[district] || 'overworld';
}

function updateBgm() {
  const desired = desiredBgmTrack();
  if (!desired) return;
  const areaId = areaManager.currentAreaDef?.id;
  // Area changes are discrete (fade/travel), so switch immediately.
  if (areaId !== bgmLastAreaId) {
    bgmLastAreaId = areaId;
    bgmPendingTrack = null;
    if (desired !== bgmTrack) {
      bgmTrack = desired;
      sound.setMusicTrack(desired);
    }
    return;
  }
  if (desired === bgmTrack) {
    bgmPendingTrack = null;
    return;
  }
  // District borders are continuous: require the new district to persist.
  const now = performance.now();
  if (bgmPendingTrack !== desired) {
    bgmPendingTrack = desired;
    bgmPendingSince = now;
    return;
  }
  if (now - bgmPendingSince >= BGM_DWELL_MS) {
    bgmTrack = desired;
    bgmPendingTrack = null;
    sound.setMusicTrack(desired);
  }
}

// Unlock/resume Web Audio on the first user gesture (autoplay policy).
window.addEventListener('pointerdown', () => sound.unlockAudio(), { once: true });
window.addEventListener('keydown', () => sound.unlockAudio(), { once: true });

// Duck BGM under the melody-chime activity (it IS the audio) and dialogue.
events.on('activity:started', ({ activityId }) => {
  if (activityId === 'tmb.melody_chime') sound.setBgmDucked(true);
});
events.on('activity:finished', ({ activityId }) => {
  if (activityId === 'tmb.melody_chime') sound.setBgmDucked(false);
});
events.on('activity:cancelled', ({ activityId }) => {
  if (activityId === 'tmb.melody_chime') sound.setBgmDucked(false);
});
events.on('dialogue:opened', () => sound.setBgmDucked(true));
events.on('dialogue:closed', () => sound.setBgmDucked(false));

// --- 5. Input Handling (Keyboard + Independent Multitouch Drag-Steer & Jump + Tap-to-Walk) ---
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const STEER_DEADZONE_PX = 18;
const STEER_MAX_RADIUS_PX = 64;

function raycastGround(clientX, clientY) {
  const targets = areaManager.currentEnv?.raycastGroundTargets || (areaManager.currentEnv?.groundMesh ? [areaManager.currentEnv.groundMesh] : []);
  if (!targets.length) return null;
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(targets, false);
  return hits.length > 0 ? hits[0].point : null;
}

canvas.addEventListener('pointerdown', (e) => {
  if (ui.isBlockingInput()) return;
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  // Track only one steering pointer on the canvas so a second finger can press #btnFly independently!
  if (steerPointerId !== null) return;
  steerPointerId = e.pointerId;
  isDraggingSteer = false;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  dragSteerVec.set(0, 0, 0);
  dragSteerMag = 0;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // ignore synthetic events
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (steerPointerId === null || e.pointerId !== steerPointerId || ui.isBlockingInput()) return;
  const dx = e.clientX - pointerDownPos.x;
  const dy = e.clientY - pointerDownPos.y;
  const dist = Math.hypot(dx, dy);
  if (dist > STEER_DEADZONE_PX) {
    isDraggingSteer = true;
    walkTarget = null;
    targetRing.visible = false;
    const mag = Math.min(1, (dist - STEER_DEADZONE_PX) / (STEER_MAX_RADIUS_PX - STEER_DEADZONE_PX));
    dragSteerMag = Math.max(0.2, mag);
    dragSteerVec.set((dx / dist) * dragSteerMag, 0, (dy / dist) * dragSteerMag);
  }
});

const endSteerPointer = (e, cancelled = false) => {
  if (steerPointerId === null || (e.pointerId !== undefined && e.pointerId !== steerPointerId)) return;
  steerPointerId = null;
  const wasDragging = isDraggingSteer;
  isDraggingSteer = false;
  dragSteerVec.set(0, 0, 0);
  dragSteerMag = 0;

  if (!cancelled && !wasDragging && !ui.isBlockingInput()) {
    const pt = raycastGround(e.clientX, e.clientY);
    if (pt && areaManager.currentEnv) {
      const gy = areaManager.currentEnv.getGroundHeight(pt.x, pt.z);
      if (gy !== null && Number.isFinite(gy)) {
        if (placement.isPlacing()) {
          placement.setPreviewAt(pt.x, gy, pt.z);
          const res = placement.confirm(areaManager.currentAreaDef.id);
          if (res) ui.notify('🏡 Decoration placed and saved!', 2.4);
        } else if (areaManager.currentEnv.isWalkable(pt.x, pt.z)) {
          walkTarget = new THREE.Vector3(pt.x, gy, pt.z);
          targetRing.position.set(pt.x, gy + 0.04, pt.z);
          targetRing.visible = true;
        }
      }
    }
  }
};

canvas.addEventListener('pointerup', (e) => endSteerPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endSteerPointer(e, true));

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

  if (code === 'Space') {
    if (!e.repeat) {
      spaceHeld = true;
      if (!areaManager.currentAreaDef?.allowFly && areaManager.currentAreaDef?.allowJump === false) {
        ui.notify('Too cozy to jump or fly indoors — step outside!', 2.2);
      } else if (!placement.isPlacing()) {
        player.queueJumpPress();
      }
    }
    return;
  }

  if (e.repeat) return;
  if (code === 'KeyE' || code === 'Enter') triggerPrimaryInteract();
  else if (code === 'KeyR' && placement.isPlacing()) placement.rotate(Math.PI / 4);
  else if (code === 'KeyQ') { clearAllHeldInput(); ui.openModal('quests'); }
  else if (code === 'KeyB' || code === 'KeyI') { clearAllHeldInput(); ui.openModal('bag'); }
  else if (code === 'KeyO') { clearAllHeldInput(); ui.openModal('outfits'); }
  else if (code === 'KeyM') { clearAllHeldInput(); ui.openModal('map'); }
  else if (code === 'KeyC') {
    const modeName = cameraRig.cycleMode();
    gameState.data.settings.cameraMode = cameraRig.modeIndex;
    gameState.touch();
    ui.notify(`📷 Camera: ${modeName}`, 1.8);
  }
  else if (code === 'KeyF') player.triggerAction('Cinnamoroll_Dance', 2.4, 'EmoteC');
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space') spaceHeld = false;
});
window.addEventListener('blur', () => clearAllHeldInput());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearAllHeldInput();
});

// --- 6. Main Game Loop & Position Auto-Save ---
let posSaveTimer = 0;
function persistPlayerPosition(immediate = false) {
  gameState.data.player.position = [
    Number(player.root.position.x.toFixed(2)),
    Number(player.root.position.y.toFixed(2)),
    Number(player.root.position.z.toFixed(2)),
  ];
  gameState.data.player.yaw = Number(player.yaw.toFixed(2));
  gameState.data.player.districtId = player.loco.districtId || gameState.data.player.areaId;
  if (immediate) saveManager.saveNow(gameState.data);
  else saveManager.scheduleSave(gameState.data, 450);
}

const frameClock = new THREE.Clock();
const moveVec = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(frameClock.getDelta(), 0.10);
  const elapsed = frameClock.elapsedTime;

  clock.update(dt);
  ui.update(dt);

  const blockedByUi = ui.isBlockingInput() || isTransitioning;
  if (blockedByUi) {
    spaceHeld = false;
    jumpBtnHeld = false;
  }

  moveVec.set(0, 0, 0);
  let wantsJog = false;

  if (!blockedByUi) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) moveVec.z -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) moveVec.z += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) moveVec.x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) moveVec.x += 1;

    if (moveVec.lengthSq() > 0) {
      moveVec.normalize();
      walkTarget = null;
      targetRing.visible = false;
      wantsJog = keys.has('ShiftLeft') || keys.has('ShiftRight');
    } else if (isDraggingSteer && dragSteerVec.lengthSq() > 0.001) {
      moveVec.copy(dragSteerVec);
      wantsJog = dragSteerMag >= 0.75; // Outer 75-100% of steering radius triggers jog
    } else if (walkTarget) {
      const dx = walkTarget.x - player.root.position.x;
      const dz = walkTarget.z - player.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.34 || player.loco.blockedTime >= 0.35) {
        walkTarget = null;
        targetRing.visible = false;
      } else {
        const slow = Math.min(1, dist / 0.95);
        moveVec.set((dx / dist) * slow, 0, (dz / dist) * slow);
        wantsJog = dist > 4.2;
      }
    }
  }

  const allowJump = Boolean(areaManager.currentAreaDef?.allowJump !== false && !placement.isPlacing());
  const allowFly = Boolean(areaManager.currentAreaDef?.allowFly && !placement.isPlacing());

  player.update(
    dt,
    elapsed,
    {
      moveX: moveVec.x,
      moveZ: moveVec.z,
      jog: wantsJog,
      jumpHeld: !blockedByUi && (spaceHeld || jumpBtnHeld),
      allowJump,
      allowFly,
    },
    areaManager.currentEnv,
  );

  ui.setFlyButtonState(player.locomotionMode);
  areaManager.update(dt, elapsed, player.root.position);
  updateBgm();

  if (placement.isPlacing() && areaManager.currentEnv) {
    placement.updatePreview(player.root.position, player.yaw, areaManager.currentEnv.getGroundHeight);
  }

  interactions.update(player.root.position, areaManager.getAllInteractables(), {
    disabled: blockedByUi || placement.isPlacing(),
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

  // Cozy Camera Rig update
  const isInterior = Boolean(areaManager.currentAreaDef && !areaManager.currentAreaDef.outdoorLighting);
  cameraRig.setInterior(isInterior);
  const gy = areaManager.currentEnv?.getGroundHeight?.(player.root.position.x, player.root.position.z);
  cameraRig.update(dt, {
    playerX: player.root.position.x,
    playerY: player.root.position.y,
    playerZ: player.root.position.z,
    vx: player.loco.vx,
    vz: player.loco.vz,
    groundY: Number.isFinite(gy) ? gy : player.root.position.y,
    areaEnv: areaManager.currentEnv,
  });

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  const cap = isMobileViewport() ? 1.5 : 2.0;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener('beforeunload', () => persistPlayerPosition(true));

// --- 7. Bootstrap ---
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
    ui.setFlyButtonState(player.locomotionMode);
  }
  snapCameraToPlayer();
  updateBgm();

  ui.setLoading(false);
  ui.refreshHud();
  if (saveManager.lastLoadStatus.status !== 'ok') {
    ui.notify(`⚠️ ${saveManager.lastLoadStatus.warning} (Backup preserved.)`, 5.0);
  } else {
    ui.notify('☁️ Welcome to Cloudberry Island! Press Space to jump, hold to glide, or double-tap to fly!', 4.6);
  }

  // Initialize gated Developer Playtest Tools (UI & window.__DEBUG__ ONLY mount when ?debug=1)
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
    replaceActiveSave,
    snapCameraToPlayer,
  });
  if (debugMode) {
    debugTools.mountOverlay();
    window.__DEBUG__ = debugTools.createApi();
  }

  // Expose read-only runtime telemetry & handle for tests / observation
  window.__GAME__ = {
    registry,
    features,
    events,
    saveManager,
    clock,
    state: gameState,
    assets,
    player,
    camera,
    cameraRig,
    renderer,
    areaManager,
    dialogue,
    interactions,
    placement,
    activities,
    ui,
    travelToArea,
    replaceActiveSave,
    equipOutfitById: async (id) => {
      const o = cinnamorollOutfits.find((x) => x.id === id);
      if (o) await equipOutfit(o, { burst: true });
    },
    getState: () => {
      const env = areaManager.currentEnv;
      // BGM telemetry (read-only; no audio state is mutated by tests).
      const bgm = {
        track: bgmTrack,
        desiredTrack: sound._desiredTrack ?? null,
        currentTrack: sound._currentTrack ?? null,
        muted: sound.muted,
        ducked: sound._bgmDucked ?? false,
      };
      const px = player.root.position.x;
      const py = player.root.position.y;
      const pz = player.root.position.z;
      const gy = env?.getGroundHeight?.(px, pz);
      return {
        areaId: areaManager.currentAreaDef?.id,
        districtId: player.loco.districtId || areaManager.currentAreaDef?.id,
        pos: [Number(px.toFixed(3)), Number(py.toFixed(3)), Number(pz.toFixed(3))],
        vel: [Number(player.loco.vx.toFixed(3)), Number(player.loco.vy.toFixed(3)), Number(player.loco.vz.toFixed(3))],
        groundY: Number.isFinite(gy) ? Number(gy.toFixed(3)) : null,
        surfaceType: player.loco.surfaceType,
        locomotionMode: player.locomotionMode,
        anim: player.activeActionName,
        flying: player.isFlying,
        hoverHeight: Number(player.hoverHeight.toFixed(3)),
        cameraMode: cameraRig.getModeName(),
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
        plots: areaManager.listPlots().map((p) => ({ plotId: p.plotId, claimedBy: p.claimedBy })),
        debugEnabled: debugMode,
        nearestPrompt: interactions.activeTarget?.label || null,
        rendererMemory: {
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
        },
        lastDisposalStats: areaManager.lastDisposalStats,
        bgm,
      };
    },
  };

  animate();
}

init().catch((err) => {
  console.error(err);
  ui.setLoading(true, `Failed to start: ${err.message}`);
});
