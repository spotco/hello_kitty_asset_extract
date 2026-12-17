import * as THREE from '../web_character_viewer/vendor/three.module.js';
import { buildCloudberryCove, getGroundHeight } from './world.js';
import { CinnamorollController, FriendNpc } from './character.js';

// --- DOM elements ---
const canvas = document.getElementById('gameCanvas');
const clockText = document.getElementById('clockText');
const activeOutfitLabel = document.getElementById('activeOutfitLabel');
const outfitChip = document.getElementById('outfitChip');
const speechBubble = document.getElementById('speechBubble');
const speechText = document.getElementById('speechText');
const loadingOverlay = document.getElementById('loadingOverlay');
const loadingSub = document.getElementById('loadingSub');

const btnWave = document.getElementById('btnWave');
const btnDance = document.getElementById('btnDance');
const btnCamera = document.getElementById('btnCamera');
const cameraLabel = document.getElementById('cameraLabel');
const btnOutfits = document.getElementById('btnOutfits');
const btnFly = document.getElementById('btnFly');
const flyLabel = document.getElementById('flyLabel');

const wardrobeBackdrop = document.getElementById('wardrobeBackdrop');
const wardrobeGrid = document.getElementById('wardrobeGrid');
const wardrobeSubtitle = document.getElementById('wardrobeSubtitle');
const outfitSearch = document.getElementById('outfitSearch');
const btnCloseWardrobe = document.getElementById('btnCloseWardrobe');
const emoteChips = Array.from(document.querySelectorAll('.emote-chip'));

// --- Three.js Renderer, Scene & Animal Crossing Perspective Camera ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();

// Animal Crossing signature elevated telephoto-ish lens (FOV 36-38 gives that cozy rolling diorama look!)
const camera = new THREE.PerspectiveCamera(37, window.innerWidth / window.innerHeight, 0.1, 140);

const CAMERA_MODES = [
  { name: 'Cozy', offset: new THREE.Vector3(0, 8.6, 11.8), lookOffset: new THREE.Vector3(0, 0.45, -1.75) },
  { name: 'Close', offset: new THREE.Vector3(0, 5.4, 7.6), lookOffset: new THREE.Vector3(0, 0.6, -0.55) },
  { name: 'Scenic', offset: new THREE.Vector3(0, 11.5, 15.6), lookOffset: new THREE.Vector3(0, 0.3, -2.2) },
];
let cameraModeIdx = 0;

// --- Build Cloudberry Cove World ---
const world = buildCloudberryCove(scene);
const player = new CinnamorollController(scene, world.shadowTex);

// Place friendly Pekkle by the eastern garden path (echoing the yellow duck in screenshot 1!)
const pekkle = new FriendNpc(scene, world.shadowTex, {
  glbUrl: '/extracted/characters/pekkle/character.glb',
  x: 4.15,
  z: -0.65,
  baseYaw: -0.65,
  scale: 1.28,
  name: 'Pekkle',
});
world.colliders.push({ x: 4.15, z: -0.65, r: 0.6 });
world.interactables.push({
  id: 'pekkle',
  x: 4.15,
  z: -0.65,
  radius: 2.35,
  message: 'Pekkle: "Hey Cinnamoroll! Beautiful sunny day in Cloudberry Cove!"',
});

// Snap camera initially right behind Cinnamoroll so the cottage frames nicely behind him
const camCurrentPos = player.root.position.clone().add(CAMERA_MODES[0].offset);
const camCurrentLook = player.root.position.clone().add(CAMERA_MODES[0].lookOffset);
camera.position.copy(camCurrentPos);
camera.lookAt(camCurrentLook);

// --- Live Clock (matching screenshot 1) ---
function updateClock() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const hour = now.getHours();
  const icon = hour >= 6 && hour < 19 ? '☀️' : '🌙';
  clockText.textContent = `${icon} ${timeStr}`;
}
updateClock();
setInterval(updateClock, 15000);

// --- Cozy Speech Bubble Helper ---
let speechTimer = 0;
let lastInteractId = null;

function showSpeech(text, duration = 3.2) {
  speechText.textContent = text;
  speechBubble.hidden = false;
  speechTimer = duration;
}

// --- Input State: Keyboard + Click-to-Walk + Drag-to-Steer ---
const keys = new Set();
let walkTarget = null; // THREE.Vector3 when player clicks/taps ground
let isPointerDown = false;
let pointerDownPos = { x: 0, y: 0 };
let isDraggingSteer = false;
let dragSteerVec = new THREE.Vector3();

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();

function setPointerTarget(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(world.groundMesh, false);
  if (hits.length > 0) {
    const pt = hits[0].point;
    walkTarget = new THREE.Vector3(pt.x, getGroundHeight(pt.x, pt.z), pt.z);
    world.targetRing.position.set(pt.x, walkTarget.y + 0.04, pt.z);
    world.targetRing.visible = true;
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (!wardrobeBackdrop.hidden) return;
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  isPointerDown = true;
  isDraggingSteer = false;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  dragSteerVec.set(0, 0, 0);
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!isPointerDown) return;
  const dx = e.clientX - pointerDownPos.x;
  const dy = e.clientY - pointerDownPos.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 18) {
    isDraggingSteer = true;
    walkTarget = null;
    world.targetRing.visible = false;
    const maxDrag = 72;
    const mag = Math.min(1, dist / maxDrag);
    dragSteerVec.set((dx / dist) * mag, 0, (dy / dist) * mag);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!isPointerDown) return;
  isPointerDown = false;
  if (!isDraggingSteer) {
    setPointerTarget(e.clientX, e.clientY);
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
  // Ignore shortcuts while typing in outfit search
  if (document.activeElement === outfitSearch) {
    if (e.key === 'Escape') closeWardrobe();
    return;
  }
  const code = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    e.preventDefault();
  }
  keys.add(code);

  if (code === 'Space') {
    toggleFlyMode();
  } else if (code === 'KeyE') {
    triggerWave();
  } else if (code === 'KeyF') {
    triggerDance();
  } else if (code === 'KeyC') {
    cycleCameraMode();
  } else if (code === 'KeyO') {
    if (wardrobeBackdrop.hidden) openWardrobe();
    else closeWardrobe();
  } else if (code === 'Escape' && !wardrobeBackdrop.hidden) {
    closeWardrobe();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  isPointerDown = false;
  isDraggingSteer = false;
  dragSteerVec.set(0, 0, 0);
});

// --- Action Controls ---
function toggleFlyMode() {
  const flying = player.toggleFly();
  btnFly.classList.toggle('active', flying);
  flyLabel.textContent = flying ? 'Land' : 'Fly';
  showSpeech(flying ? 'Cinnamoroll took off! Wheee! ☁️' : 'Soft landing on Cloudberry Cove!', 2.2);
}

function triggerWave() {
  walkTarget = null;
  world.targetRing.visible = false;
  player.triggerAction('Cinnamoroll_Wave', 1.8, 'EmoteB');
  showSpeech('Cinnamoroll waves hello! 💙', 2.0);
}

let danceToggle = false;
function triggerDance() {
  walkTarget = null;
  world.targetRing.visible = false;
  danceToggle = !danceToggle;
  const clip = danceToggle ? 'Cinnamoroll_Dance' : 'Cinnamoroll_Celebrate';
  player.triggerAction(clip, 2.6, 'EmoteC');
  showSpeech(danceToggle ? 'Happy little dance! 🎵' : 'Yay! Celebration time! ✨', 2.4);
}

function cycleCameraMode() {
  cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
  cameraLabel.textContent = CAMERA_MODES[cameraModeIdx].name;
}

btnFly.addEventListener('click', toggleFlyMode);
btnWave.addEventListener('click', triggerWave);
btnDance.addEventListener('click', triggerDance);
btnCamera.addEventListener('click', cycleCameraMode);

// --- Wardrobe Drawer (31 Official Cinnamoroll Outfits) ---
let cinnamorollOutfits = [];

function pickOutfitEmoji(id, label) {
  const s = `${id} ${label}`.toLowerCase();
  if (s.includes('default')) return '⚓';
  if (s.includes('wing') || s.includes('fairy') || s.includes('ccourt')) return '🦋';
  if (s.includes('lion') || s.includes('luck')) return '🦁';
  if (s.includes('magical')) return '🪄';
  if (s.includes('spooky') || s.includes('kuromi')) return '🎀';
  if (s.includes('cocoa')) return '☕';
  if (s.includes('chef')) return '👨‍🍳';
  if (s.includes('royal') || s.includes('prince')) return '👑';
  if (s.includes('detective')) return '🔎';
  if (s.includes('tea')) return '🍵';
  if (s.includes('50s') || s.includes('friendship')) return '👓';
  if (s.includes('city')) return '🧢';
  if (s.includes('race') || s.includes('track')) return '🏁';
  if (s.includes('armor') || s.includes('imagination')) return '🛡️';
  if (s.includes('sunshine')) return '🌺';
  if (s.includes('jam') || s.includes('blueberry')) return '🫐';
  if (s.includes('sci')) return '🚀';
  if (s.includes('give') || s.includes('sweater') || s.includes('winter')) return '❄️';
  return '✨';
}

function renderWardrobe() {
  const query = (outfitSearch.value || '').trim().toLowerCase();
  wardrobeGrid.innerHTML = '';

  const filtered = cinnamorollOutfits.filter(
    (o) => !query || o.label.toLowerCase().includes(query) || o.id.toLowerCase().includes(query),
  );
  wardrobeSubtitle.textContent = `${cinnamorollOutfits.length} official Cinnamoroll outfits · tap to wear live`;

  filtered.forEach((outfit) => {
    const isWearing = outfit.id === player.currentOutfitId;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `outfit-card${isWearing ? ' wearing' : ''}`;
    card.dataset.outfitId = outfit.id;

    const badge = document.createElement('span');
    badge.className = 'outfit-badge';
    badge.textContent = isWearing ? '✓ Wearing' : outfit.extracted ? '✓ Mine' : '⚡ Extract';

    const emoji = document.createElement('span');
    emoji.className = 'outfit-emoji';
    emoji.textContent = pickOutfitEmoji(outfit.id, outfit.label);

    const name = document.createElement('span');
    name.className = 'outfit-name';
    name.textContent = outfit.id === 'default' ? 'Little Sailor (Default)' : outfit.label;

    card.append(badge, emoji, name);
    card.addEventListener('click', () => selectOutfit(outfit));
    wardrobeGrid.append(card);
  });
}

async function selectOutfit(outfit) {
  if (player.isLoadingOutfit) return;
  let glbUrl = outfit.glb;

  if (!outfit.extracted) {
    showSpeech(`Tailoring ${outfit.label}…`, 8.0);
    const resp = await fetch(`/api/extract?name=cinnamoroll&outfit=${encodeURIComponent(outfit.id)}`, {
      method: 'POST',
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      showSpeech(`Couldn't extract ${outfit.label}`, 3.0);
      return;
    }
    outfit.extracted = true;
  }

  await player.loadOutfit(glbUrl, outfit.id, { burst: true });
  const niceName = outfit.id === 'default' ? 'Little Sailor' : outfit.label;
  activeOutfitLabel.textContent = niceName;
  renderWardrobe();
  closeWardrobe();
  showSpeech(`Wearing ${niceName}! ✨`, 2.6);
}

function openWardrobe() {
  renderWardrobe();
  wardrobeBackdrop.hidden = false;
}

function closeWardrobe() {
  wardrobeBackdrop.hidden = true;
}

btnOutfits.addEventListener('click', openWardrobe);
outfitChip.addEventListener('click', openWardrobe);
btnCloseWardrobe.addEventListener('click', closeWardrobe);
wardrobeBackdrop.addEventListener('click', (e) => {
  if (e.target === wardrobeBackdrop) closeWardrobe();
});
outfitSearch.addEventListener('input', renderWardrobe);

emoteChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    const emote = chip.dataset.emote;
    emoteChips.forEach((c) => c.classList.toggle('active', c === chip));
    player.setEmote(emote);
  });
});

// --- Main Game Loop ---
const clock = new THREE.Clock();
const moveVec = new THREE.Vector3();
const desiredCamPos = new THREE.Vector3();
const desiredCamLook = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  // 1. Gather movement input (keyboard takes priority, then drag-steer, then click-to-walk)
  moveVec.set(0, 0, 0);
  if (keys.has('KeyW') || keys.has('ArrowUp')) moveVec.z -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) moveVec.z += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) moveVec.x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) moveVec.x += 1;

  const hasKeyboardMove = moveVec.lengthSq() > 0;
  if (hasKeyboardMove) {
    moveVec.normalize();
    walkTarget = null;
    world.targetRing.visible = false;
  } else if (isDraggingSteer && dragSteerVec.lengthSq() > 0.001) {
    moveVec.copy(dragSteerVec);
  } else if (walkTarget) {
    const dx = walkTarget.x - player.root.position.x;
    const dz = walkTarget.z - player.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.34) {
      walkTarget = null;
      world.targetRing.visible = false;
    } else {
      const slowDown = Math.min(1, dist / 1.15);
      moveVec.set((dx / dist) * slowDown, 0, (dz / dist) * slowDown);
    }
  }

  const isSprinting =
    keys.has('ShiftLeft') ||
    keys.has('ShiftRight') ||
    (walkTarget !== null &&
      Math.hypot(walkTarget.x - player.root.position.x, walkTarget.z - player.root.position.z) > 4.2);

  // 2. Update world, Cinnamoroll, and Pekkle
  world.update(dt, elapsed);
  player.update(dt, elapsed, moveVec, isSprinting, world.colliders);
  pekkle.update(dt, player.root.position);

  // 3. Check proximity to cozy interactive spots
  let nearSpot = null;
  for (const spot of world.interactables) {
    const d = Math.hypot(player.root.position.x - spot.x, player.root.position.z - spot.z);
    if (d < spot.radius) {
      nearSpot = spot;
      break;
    }
  }
  if (nearSpot && nearSpot.id !== lastInteractId) {
    lastInteractId = nearSpot.id;
    if (nearSpot.onTrigger) nearSpot.onTrigger();
    showSpeech(nearSpot.message, 3.6);
  } else if (!nearSpot) {
    lastInteractId = null;
  }

  // Speech bubble timer
  if (speechTimer > 0) {
    speechTimer -= dt;
    if (speechTimer <= 0) {
      speechBubble.hidden = true;
    }
  }

  // 4. Smooth Animal Crossing follow camera
  const camCfg = CAMERA_MODES[cameraModeIdx];
  desiredCamPos.copy(player.root.position).add(camCfg.offset);
  desiredCamPos.y += player.hoverHeight * 0.45;
  desiredCamLook.copy(player.root.position).add(camCfg.lookOffset);
  desiredCamLook.y += player.hoverHeight * 0.55;

  const camLerp = 1 - Math.exp(-5.5 * dt);
  camCurrentPos.lerp(desiredCamPos, camLerp);
  camCurrentLook.lerp(desiredCamLook, camLerp);
  camera.position.copy(camCurrentPos);
  camera.lookAt(camCurrentLook);

  renderer.render(scene, camera);
}

// --- Resize Handling ---
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Bootstrap ---
async function init() {
  try {
    loadingSub.textContent = 'Fetching Cinnamoroll & 31 outfits…';
    const resp = await fetch('/api/characters');
    if (resp.ok) {
      const payload = await resp.json();
      const cin = (payload.characters || []).find((c) => c.key === 'cinnamoroll' || c.slug === 'cinnamoroll');
      if (cin && Array.isArray(cin.outfits)) {
        cinnamorollOutfits = cin.outfits;
      }
    }
  } catch (err) {
    console.warn('Could not load outfit list:', err);
  }

  if (!cinnamorollOutfits.length) {
    cinnamorollOutfits = [
      { id: 'default', label: 'Default', glb: '/extracted/characters/cinnamoroll/character.glb', extracted: true },
    ];
  }

  const startOutfit = cinnamorollOutfits.find((o) => o.id === 'default') || cinnamorollOutfits[0];
  loadingSub.textContent = 'Placing Cinnamoroll in Cloudberry Cove…';
  await player.loadOutfit(startOutfit.glb, startOutfit.id);
  activeOutfitLabel.textContent = startOutfit.id === 'default' ? 'Little Sailor' : startOutfit.label;

  loadingOverlay.hidden = true;
  showSpeech('Welcome to Cloudberry Cove! Walk with WASD or click the ground!', 4.2);

  // Expose debug handle for automated / interactive verification
  window.__GAME__ = {
    player,
    world,
    camera,
    selectOutfitById: async (id) => {
      const o = cinnamorollOutfits.find((x) => x.id === id);
      if (o) await selectOutfit(o);
    },
    walkTo: (x, z) => {
      walkTarget = new THREE.Vector3(x, getGroundHeight(x, z), z);
      world.targetRing.position.set(x, walkTarget.y + 0.04, z);
      world.targetRing.visible = true;
    },
    toggleFly: toggleFlyMode,
    openWardrobe,
    closeWardrobe,
    getState: () => ({
      pos: player.root.position.toArray().map((v) => Number(v.toFixed(2))),
      yaw: Number(player.yaw.toFixed(2)),
      anim: player.activeActionName,
      flying: player.isFlying,
      outfit: player.currentOutfitId,
      outfitCount: cinnamorollOutfits.length,
    }),
  };

  animate();
}

init().catch((err) => {
  console.error(err);
  loadingSub.textContent = `Failed to start: ${err.message}`;
});
