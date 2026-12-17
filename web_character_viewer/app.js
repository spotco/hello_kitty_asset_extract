import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const canvas = document.getElementById('viewerCanvas');
const statusEl = document.getElementById('status');
const emptyStateEl = document.getElementById('emptyState');
const modelBadgeEl = document.getElementById('modelBadge');
const characterCountEl = document.getElementById('characterCount');
const characterListEl = document.getElementById('characterList');
const searchEl = document.getElementById('characterSearch');
const catalogSelectEl = document.getElementById('catalogSelect');
const extractBtnEl = document.getElementById('extractBtn');
const outfitControlEl = document.getElementById('outfitControl');
const outfitSelectEl = document.getElementById('outfitSelect');
const outfitCounterEl = document.getElementById('outfitCounter');
const prevOutfitBtn = document.getElementById('prevOutfit');
const nextOutfitBtn = document.getElementById('nextOutfit');
const animationSelectEl = document.getElementById('animationSelect');
const animationStatusEl = document.getElementById('animationStatus');
const animationTimeEl = document.getElementById('animationTime');
const scrubSliderEl = document.getElementById('scrubSlider');
const speedSliderEl = document.getElementById('speedSlider');
const speedValueEl = document.getElementById('speedValue');
const wireframeEl = document.getElementById('toggleWireframe');
const skeletonEl = document.getElementById('toggleSkeleton');
const autoRotateEl = document.getElementById('toggleAutoRotate');
const loopEl = document.getElementById('loopToggle');
const emoteControlEl = document.getElementById('emoteControl');
const emoteSelectEl = document.getElementById('emoteSelect');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 500);
camera.position.set(0, 1.1, 3.2);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.autoRotateSpeed = 2.0;
controls.target.set(0, 0.7, 0);

// Studio 3-point lighting for crisp, vibrant Sanrio colors
scene.add(new THREE.HemisphereLight(0xfff8f0, 0x38465a, 1.25));
const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
keyLight.position.set(3.5, 6.0, 5.0);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xc8e4ff, 0.65);
fillLight.position.set(-4.0, 3.0, 2.5);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0xffd6ec, 0.55);
rimLight.position.set(0.0, 3.5, -5.0);
scene.add(rimLight);

const grid = new THREE.GridHelper(6, 12, 0x4b5868, 0x2c3440);
grid.position.y = -0.002;
scene.add(grid);

const loader = new GLTFLoader();
const clock = new THREE.Clock();

let characterEntries = [];
let catalogEntries = [];
let currentRoot = null;
let currentMixer = null;
let currentClips = [];
let currentAction = null;
let currentSkeletonHelper = null;
let activeKey = null;
let activeOutfitId = 'default';
let currentEmotes = [];
let isScrubbing = false;
let outfitBusy = false;

const EMOTE_REGEX = /_Emote([A-Za-z0-9]+)$/;

function setStatus(message) {
  statusEl.textContent = message;
}

function setAnimationStatus(message) {
  animationStatusEl.textContent = message;
}

function getActiveCharacter() {
  return characterEntries.find((c) => c.key === activeKey) || null;
}

function updateRendererSize() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    return;
  }
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
}

function disposeCurrentModel() {
  if (currentSkeletonHelper) {
    scene.remove(currentSkeletonHelper);
    currentSkeletonHelper = null;
  }
  if (currentRoot) {
    scene.remove(currentRoot);
    currentRoot.traverse((object) => {
      if (object.isMesh) {
        object.geometry?.dispose?.();
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        mats.filter(Boolean).forEach((m) => {
          m.map?.dispose?.();
          m.dispose?.();
        });
      }
    });
  }
  currentRoot = null;
  currentMixer = null;
  currentClips = [];
  currentAction = null;
  currentEmotes = [];
  animationSelectEl.innerHTML = '';
  emoteControlEl.hidden = true;
  emoteSelectEl.innerHTML = '';
  modelBadgeEl.hidden = true;
  scrubSliderEl.disabled = true;
  scrubSliderEl.value = '0';
  animationTimeEl.textContent = '0.00s / 0.00s';
}

function applyWireframe(enabled) {
  if (!currentRoot) {
    return;
  }
  currentRoot.traverse((object) => {
    if (!object.isMesh) {
      return;
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.filter(Boolean).forEach((material) => {
      material.wireframe = enabled;
      material.needsUpdate = true;
    });
  });
}

function updateSkeletonVisibility() {
  if (currentSkeletonHelper) {
    currentSkeletonHelper.visible = skeletonEl.checked;
  }
}

function applyEmote(selectedEmote) {
  if (!currentRoot) {
    return;
  }
  currentRoot.traverse((object) => {
    const match = EMOTE_REGEX.exec(object.name || '');
    if (!match) {
      return;
    }
    const tag = `Emote${match[1]}`;
    const active = tag === selectedEmote;
    object.visible = active;
    object.scale.set(active ? 1 : 0, active ? 1 : 0, active ? 1 : 0);
  });
}

function populateEmotes(root, entryEmotes, preferredEmote = null) {
  const found = new Set(entryEmotes || []);
  root.traverse((object) => {
    const match = EMOTE_REGEX.exec(object.name || '');
    if (match) {
      found.add(`Emote${match[1]}`);
    }
  });
  currentEmotes = Array.from(found).sort();
  emoteSelectEl.innerHTML = '';
  if (currentEmotes.length <= 1) {
    emoteControlEl.hidden = true;
    return;
  }
  currentEmotes.forEach((emote) => {
    const opt = document.createElement('option');
    opt.value = emote;
    opt.textContent = emote.replace('Emote', 'Emote ');
    emoteSelectEl.append(opt);
  });
  const chosen =
    (preferredEmote && currentEmotes.includes(preferredEmote) && preferredEmote) ||
    (currentEmotes.includes('EmoteA') ? 'EmoteA' : currentEmotes[0]);
  emoteSelectEl.value = chosen;
  emoteControlEl.hidden = false;
  applyEmote(chosen);
}

function populateOutfits(character, selectedOutfitId) {
  const outfits = character?.outfits || [];
  outfitSelectEl.innerHTML = '';
  if (outfits.length <= 1) {
    outfitControlEl.hidden = true;
    return;
  }
  outfits.forEach((outfit, idx) => {
    const opt = document.createElement('option');
    opt.value = outfit.id;
    const prefix = outfit.extracted ? '' : '⚡ ';
    opt.textContent = `${prefix}${outfit.label}`;
    outfitSelectEl.append(opt);
    if (outfit.id === selectedOutfitId) {
      outfitCounterEl.textContent = `${idx + 1}/${outfits.length}`;
    }
  });
  outfitSelectEl.value = selectedOutfitId;
  const activeIdx = Math.max(0, outfits.findIndex((o) => o.id === selectedOutfitId));
  outfitCounterEl.textContent = `${activeIdx + 1}/${outfits.length}`;
  outfitControlEl.hidden = false;
}

function prepareMaterials(root) {
  root.traverse((object) => {
    if (!object.isMesh) {
      return;
    }
    if (object.isSkinnedMesh) {
      object.frustumCulled = false;
    }
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    mats.filter(Boolean).forEach((mat) => {
      if (mat.transparent) {
        mat.depthWrite = false;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        mat.polygonOffsetUnits = -1;
        object.renderOrder = 2;
      }
    });
  });
}

function fitCameraToObject(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((object) => {
    if (!object.isMesh || !object.visible) {
      return;
    }
    if (object.scale.x === 0 && object.scale.y === 0 && object.scale.z === 0) {
      return;
    }
    box.expandByObject(object);
  });
  if (box.isEmpty()) {
    box.setFromObject(root);
  }
  if (box.isEmpty()) {
    return;
  }
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x * 0.82, size.y, size.z, 0.5);
  const distance = (radius / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) * 1.05;
  camera.position.copy(center).add(new THREE.Vector3(distance * 0.25, distance * 0.14, distance));
  camera.near = Math.max(radius / 100, 0.01);
  camera.far = Math.max(radius * 25, 100);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
}

function populateAnimations(animations, preferredIndex = 0) {
  animationSelectEl.innerHTML = '';
  if (!animations.length) {
    const option = document.createElement('option');
    option.textContent = 'No animations';
    option.value = '';
    animationSelectEl.append(option);
    animationSelectEl.disabled = true;
    scrubSliderEl.disabled = true;
    setAnimationStatus('This GLB does not contain animation clips.');
    return;
  }

  animationSelectEl.disabled = false;
  scrubSliderEl.disabled = false;
  animations.forEach((clip, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    const dur = clip.duration ? ` (${clip.duration.toFixed(2)}s)` : '';
    option.textContent = `${clip.name || `Animation ${index + 1}`}${dur}`;
    animationSelectEl.append(option);
  });
  const clamped = Math.max(0, Math.min(preferredIndex, animations.length - 1));
  animationSelectEl.value = String(clamped);
  setAnimationStatus(`${animations.length} animation clip(s) loaded.`);
}

function playSelectedAnimation({ startTime = 0, paused = false, crossfade = true } = {}) {
  if (!currentMixer || !currentClips.length) {
    return;
  }
  const clip = currentClips[Number(animationSelectEl.value) || 0];
  if (!clip) {
    return;
  }
  const nextAction = currentMixer.clipAction(clip);
  nextAction.reset();
  nextAction.setLoop(loopEl.checked ? THREE.LoopRepeat : THREE.LoopOnce, loopEl.checked ? Infinity : 1);
  nextAction.clampWhenFinished = !loopEl.checked;
  nextAction.paused = paused;
  nextAction.timeScale = Number(speedSliderEl.value) || 1.0;

  if (crossfade && currentAction && currentAction !== nextAction) {
    currentAction.fadeOut(0.18);
    nextAction.fadeIn(0.18).play();
  } else {
    if (currentAction) {
      currentAction.stop();
    }
    nextAction.play();
  }
  if (startTime > 0 && clip.duration > 0) {
    nextAction.time = startTime % clip.duration;
    currentMixer.update(0);
  }
  currentAction = nextAction;
  setAnimationStatus(paused ? `Paused: ${clip.name}` : `Playing: ${clip.name || 'unnamed clip'}`);
}

function pauseAnimation() {
  if (currentAction) {
    currentAction.paused = !currentAction.paused;
    setAnimationStatus(currentAction.paused ? 'Animation paused.' : 'Animation resumed.');
  }
}

function stopAnimation() {
  if (currentAction) {
    currentAction.stop();
    currentAction = null;
    scrubSliderEl.value = '0';
    animationTimeEl.textContent = '0.00s / 0.00s';
    setAnimationStatus('Animation stopped (rest pose).');
  }
}

async function loadCharacter(entry, outfitId = 'default', { preserveView = false } = {}) {
  // Capture current state when switching outfits on the same character
  const sameChar = preserveView && entry.key === activeKey && currentRoot !== null;
  const savedState = sameChar
    ? {
        camPos: camera.position.clone(),
        camTarget: controls.target.clone(),
        clipIdx: Number(animationSelectEl.value) || 0,
        animTime: currentAction ? currentAction.time : 0,
        animPaused: currentAction ? currentAction.paused : false,
        emote: emoteSelectEl.value || null,
      }
    : null;

  activeKey = entry.key;
  activeOutfitId = outfitId;
  populateOutfits(entry, outfitId);
  renderCharacterList();

  let outfitInfo = (entry.outfits || []).find((o) => o.id === outfitId) || {
    id: outfitId,
    label: outfitId === 'default' ? 'Default' : outfitId,
    extracted: outfitId === 'default',
    glb: entry.glb,
    triangleCount: entry.triangleCount,
    textureCount: entry.textureCount,
    boneCount: entry.boneCount,
    sizeKB: entry.sizeKB,
    emotes: entry.emotes,
  };

  // Auto-extract unextracted outfit on demand!
  if (!outfitInfo.extracted) {
    outfitBusy = true;
    outfitSelectEl.disabled = true;
    prevOutfitBtn.disabled = true;
    nextOutfitBtn.disabled = true;
    setStatus(`Extracting ${entry.name} — ${outfitInfo.label}…`);
    try {
      const resp = await fetch(
        `/api/extract?name=${encodeURIComponent(entry.key)}&outfit=${encodeURIComponent(outfitId)}`,
        { method: 'POST' },
      );
      const payload = await resp.json();
      if (!resp.ok || !payload.ok) {
        throw new Error((payload.log || []).slice(-3).join(' | ') || `HTTP ${resp.status}`);
      }
      characterEntries = (payload.characters || []).sort((a, b) => a.name.localeCompare(b.name));
      entry = characterEntries.find((c) => c.key === activeKey) || entry;
      outfitInfo = (entry.outfits || []).find((o) => o.id === outfitId) || outfitInfo;
      populateOutfits(entry, outfitId);
      renderCharacterList();
    } catch (err) {
      console.error(err);
      setStatus(`Failed to extract ${outfitInfo.label}: ${err.message}`);
      outfitBusy = false;
      outfitSelectEl.disabled = false;
      prevOutfitBtn.disabled = false;
      nextOutfitBtn.disabled = false;
      return;
    } finally {
      outfitBusy = false;
      outfitSelectEl.disabled = false;
      prevOutfitBtn.disabled = false;
      nextOutfitBtn.disabled = false;
    }
  }

  const labelSuffix = outfitInfo.id === 'default' ? '' : ` — ${outfitInfo.label}`;
  setStatus(`Loading ${entry.name}${labelSuffix}…`);
  emptyStateEl.hidden = true;
  disposeCurrentModel();

  try {
    const url = `${outfitInfo.glb}?t=${Date.now()}`;
    const gltf = await loader.loadAsync(url);
    currentRoot = gltf.scene;
    currentRoot.name = `${entry.name}${labelSuffix}`;
    scene.add(currentRoot);

    prepareMaterials(currentRoot);
    populateEmotes(currentRoot, outfitInfo.emotes || entry.emotes, savedState?.emote || null);

    currentClips = gltf.animations || [];
    currentMixer = currentClips.length ? new THREE.AnimationMixer(currentRoot) : null;
    populateAnimations(currentClips, savedState ? savedState.clipIdx : 0);

    const skeletonTarget = currentRoot.getObjectByProperty('type', 'SkinnedMesh');
    if (skeletonTarget) {
      currentSkeletonHelper = new THREE.SkeletonHelper(currentRoot);
      currentSkeletonHelper.visible = skeletonEl.checked;
      scene.add(currentSkeletonHelper);
    }

    applyWireframe(wireframeEl.checked);
    updateSkeletonVisibility();

    if (savedState) {
      camera.position.copy(savedState.camPos);
      controls.target.copy(savedState.camTarget);
      controls.update();
    } else {
      fitCameraToObject(currentRoot);
    }

    const tris = outfitInfo.triangleCount ?? entry.triangleCount ?? 0;
    const bones = outfitInfo.boneCount ?? entry.boneCount ?? 0;
    const texs = outfitInfo.textureCount ?? entry.textureCount ?? 0;
    const sizeKB = outfitInfo.sizeKB ?? entry.sizeKB;
    const partsInfo = [
      `${tris.toLocaleString()} tris`,
      `${bones} bones`,
      `${texs} textures`,
      `${currentClips.length} anims`,
    ];
    if (sizeKB) {
      partsInfo.push(`${sizeKB} KB`);
    }
    const outfitLine = outfitInfo.id === 'default' ? '' : `<span class="badge-outfit">${outfitInfo.label}</span>`;
    modelBadgeEl.innerHTML = `<strong>${entry.name}${outfitLine ? ` · ${outfitInfo.label}` : ''}</strong>${partsInfo.join(' · ')}`;
    modelBadgeEl.hidden = false;

    setStatus(`Loaded ${entry.name}${labelSuffix}`);
    if (currentClips.length) {
      playSelectedAnimation({
        startTime: savedState ? savedState.animTime : 0,
        paused: savedState ? savedState.animPaused : false,
        crossfade: false,
      });
    }
  } catch (error) {
    console.error(error);
    emptyStateEl.hidden = false;
    emptyStateEl.textContent = 'Failed to load character GLB.';
    setStatus(`Failed to load ${entry.name}${labelSuffix}`);
    setAnimationStatus(String(error));
  }
}

async function stepOutfit(delta) {
  if (outfitBusy) {
    return;
  }
  const ch = getActiveCharacter();
  const outfits = ch?.outfits || [];
  if (outfits.length <= 1) {
    return;
  }
  const idx = outfits.findIndex((o) => o.id === activeOutfitId);
  const nextIdx = (idx + delta + outfits.length) % outfits.length;
  await loadCharacter(ch, outfits[nextIdx].id, { preserveView: true });
}

function renderCharacterList() {
  const query = searchEl.value.trim().toLowerCase();
  const filtered = characterEntries.filter((entry) => {
    return (
      !query ||
      entry.name.toLowerCase().includes(query) ||
      entry.key.toLowerCase().includes(query) ||
      (entry.style || '').toLowerCase().includes(query)
    );
  });

  characterListEl.innerHTML = '';
  characterCountEl.textContent = `${filtered.length} of ${characterEntries.length} character(s)`;

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'character-item__meta';
    empty.textContent = 'No matching extracted characters.';
    characterListEl.append(empty);
    return;
  }

  filtered.forEach((entry) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'character-item';
    if (entry.key === activeKey) {
      button.classList.add('is-active');
    }
    const styleLabel = (entry.style || '').replace('style', '');
    const animCount = entry.animationCount ?? (entry.animationNames || []).length;
    const outfitCount = entry.outfitCount || (entry.outfits || []).length || 1;
    const outfitBadge = outfitCount > 1 ? ` · ${outfitCount} outfits` : '';
    button.innerHTML = `
      <div class="character-item__top">
        <span class="character-item__name">${entry.name}</span>
        ${styleLabel ? `<span class="character-item__pill">${styleLabel}</span>` : ''}
      </div>
      <div class="character-item__meta">${(entry.triangleCount || 0).toLocaleString()} tris · ${animCount} anims${outfitBadge}</div>
    `;
    button.addEventListener('click', () => {
      loadCharacter(entry, 'default', { preserveView: false });
    });
    characterListEl.append(button);
  });
}

function renderCatalogSelect() {
  catalogSelectEl.innerHTML = '';
  catalogEntries.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = item.key;
    opt.textContent = item.outfitCount ? `${item.name} (${item.outfitCount} outfits)` : item.name;
    catalogSelectEl.append(opt);
  });
  extractBtnEl.disabled = !catalogEntries.length;
}

async function triggerExtract() {
  const key = catalogSelectEl.value;
  if (!key) {
    return;
  }
  extractBtnEl.disabled = true;
  setStatus(`Extracting ${key}…`);
  try {
    const resp = await fetch(`/api/extract?name=${encodeURIComponent(key)}&outfit=default`, {
      method: 'POST',
    });
    const payload = await resp.json();
    if (!resp.ok || !payload.ok) {
      throw new Error((payload.log || []).slice(-3).join(' | ') || `HTTP ${resp.status}`);
    }
    characterEntries = (payload.characters || []).sort((a, b) => a.name.localeCompare(b.name));
    renderCharacterList();
    const newlyExtracted = characterEntries.find((c) => c.key === key);
    if (newlyExtracted) {
      await loadCharacter(newlyExtracted, 'default');
    } else {
      setStatus(`Extracted ${key}`);
    }
  } catch (err) {
    console.error(err);
    setStatus(`Extract failed: ${err.message}`);
  } finally {
    extractBtnEl.disabled = false;
  }
}

async function loadIndex() {
  setStatus('Loading character index…');
  try {
    const response = await fetch('/api/characters');
    const payload = await response.json();
    characterEntries = (payload.characters || []).sort((a, b) => a.name.localeCompare(b.name));
    catalogEntries = payload.catalog || [];
    renderCharacterList();
    renderCatalogSelect();

    if (!characterEntries.length) {
      emptyStateEl.hidden = false;
      emptyStateEl.textContent = 'No extracted characters yet. Pick one below and click Extract!';
      setStatus('No extracted characters found');
    } else {
      const initial = characterEntries.find((c) => c.key === 'cinnamoroll') || characterEntries[0];
      await loadCharacter(initial, 'default');
    }
  } catch (error) {
    console.error(error);
    emptyStateEl.hidden = false;
    emptyStateEl.textContent = 'Failed to load character index.';
    setStatus('Failed to load index');
  }
}

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();
  controls.autoRotate = autoRotateEl.checked;
  controls.update();

  if (currentMixer && !isScrubbing) {
    currentMixer.update(delta);
  }
  if (currentAction) {
    const clip = currentAction.getClip();
    const dur = clip?.duration || 0;
    const t = dur > 0 ? currentAction.time % dur : 0;
    if (!isScrubbing && dur > 0) {
      scrubSliderEl.value = String(t / dur);
    }
    animationTimeEl.textContent = `${t.toFixed(2)}s / ${dur.toFixed(2)}s`;
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', updateRendererSize);
searchEl.addEventListener('input', renderCharacterList);
extractBtnEl.addEventListener('click', triggerExtract);
wireframeEl.addEventListener('change', () => applyWireframe(wireframeEl.checked));
skeletonEl.addEventListener('change', updateSkeletonVisibility);
emoteSelectEl.addEventListener('change', () => applyEmote(emoteSelectEl.value));
outfitSelectEl.addEventListener('change', () => {
  const ch = getActiveCharacter();
  if (ch && !outfitBusy) {
    loadCharacter(ch, outfitSelectEl.value, { preserveView: true });
  }
});
prevOutfitBtn.addEventListener('click', () => stepOutfit(-1));
nextOutfitBtn.addEventListener('click', () => stepOutfit(1));
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) {
    return;
  }
  if (e.key === '[') {
    stepOutfit(-1);
  } else if (e.key === ']') {
    stepOutfit(1);
  }
});
document.getElementById('resetCamera').addEventListener('click', () => {
  if (currentRoot) {
    fitCameraToObject(currentRoot);
  }
});
document.getElementById('playAnimation').addEventListener('click', () => playSelectedAnimation());
document.getElementById('pauseAnimation').addEventListener('click', pauseAnimation);
document.getElementById('stopAnimation').addEventListener('click', stopAnimation);
animationSelectEl.addEventListener('change', () => {
  if (currentClips.length) {
    playSelectedAnimation();
  }
});
loopEl.addEventListener('change', () => {
  if (currentAction) {
    playSelectedAnimation({ startTime: currentAction.time, crossfade: false });
  }
});
speedSliderEl.addEventListener('input', () => {
  const val = Number(speedSliderEl.value) || 1.0;
  speedValueEl.textContent = `${val.toFixed(2)}x`;
  if (currentAction) {
    currentAction.timeScale = val;
  }
});
scrubSliderEl.addEventListener('pointerdown', () => {
  isScrubbing = true;
});
scrubSliderEl.addEventListener('pointerup', () => {
  isScrubbing = false;
});
scrubSliderEl.addEventListener('input', () => {
  if (!currentAction || !currentMixer) {
    return;
  }
  const dur = currentAction.getClip()?.duration || 0;
  const targetTime = (Number(scrubSliderEl.value) || 0) * dur;
  currentAction.time = targetTime;
  currentMixer.update(0);
  animationTimeEl.textContent = `${targetTime.toFixed(2)}s / ${dur.toFixed(2)}s`;
});

updateRendererSize();
loadIndex();
animate();
