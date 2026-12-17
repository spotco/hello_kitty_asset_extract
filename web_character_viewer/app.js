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
let activeSlug = null;
let currentEmotes = [];
let isScrubbing = false;

const EMOTE_REGEX = /_Emote([A-Za-z0-9]+)$/;

function setStatus(message) {
  statusEl.textContent = message;
}

function setAnimationStatus(message) {
  animationStatusEl.textContent = message;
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

function populateEmotes(root, entryEmotes) {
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
  const defaultEmote = currentEmotes.includes('EmoteA') ? 'EmoteA' : currentEmotes[0];
  emoteSelectEl.value = defaultEmote;
  emoteControlEl.hidden = false;
  applyEmote(defaultEmote);
}

function prepareMaterials(root) {
  root.traverse((object) => {
    if (!object.isMesh) {
      return;
    }
    // Disable frustum culling on skinned meshes so animations never pop out of view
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
  // Front-3/4 view looking at character face
  camera.position.copy(center).add(new THREE.Vector3(distance * 0.25, distance * 0.14, distance));
  camera.near = Math.max(radius / 100, 0.01);
  camera.far = Math.max(radius * 25, 100);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
}

function populateAnimations(animations) {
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
  setAnimationStatus(`${animations.length} animation clip(s) loaded.`);
}

function playSelectedAnimation() {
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
  nextAction.paused = false;
  nextAction.timeScale = Number(speedSliderEl.value) || 1.0;

  if (currentAction && currentAction !== nextAction) {
    currentAction.fadeOut(0.18);
    nextAction.fadeIn(0.18).play();
  } else {
    if (currentAction) {
      currentAction.stop();
    }
    nextAction.play();
  }
  currentAction = nextAction;
  setAnimationStatus(`Playing: ${clip.name || 'unnamed clip'}`);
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

async function loadCharacter(entry) {
  activeSlug = entry.slug;
  setStatus(`Loading ${entry.name}…`);
  emptyStateEl.hidden = true;
  disposeCurrentModel();
  renderCharacterList();

  try {
    const url = `${entry.glb}?t=${Date.now()}`;
    const gltf = await loader.loadAsync(url);
    currentRoot = gltf.scene;
    currentRoot.name = entry.name;
    scene.add(currentRoot);

    prepareMaterials(currentRoot);
    populateEmotes(currentRoot, entry.emotes);

    currentClips = gltf.animations || [];
    currentMixer = currentClips.length ? new THREE.AnimationMixer(currentRoot) : null;
    populateAnimations(currentClips);

    const skeletonTarget = currentRoot.getObjectByProperty('type', 'SkinnedMesh');
    if (skeletonTarget) {
      currentSkeletonHelper = new THREE.SkeletonHelper(currentRoot);
      currentSkeletonHelper.visible = skeletonEl.checked;
      scene.add(currentSkeletonHelper);
    }

    applyWireframe(wireframeEl.checked);
    updateSkeletonVisibility();
    fitCameraToObject(currentRoot);

    const partsInfo = [
      `${(entry.triangleCount || 0).toLocaleString()} tris`,
      `${entry.boneCount || 0} bones`,
      `${entry.textureCount || 0} textures`,
      `${currentClips.length} anims`,
    ];
    if (entry.sizeKB) {
      partsInfo.push(`${entry.sizeKB} KB`);
    }
    modelBadgeEl.innerHTML = `<strong>${entry.name}</strong>${partsInfo.join(' · ')}`;
    modelBadgeEl.hidden = false;

    setStatus(`Loaded ${entry.name}`);
    if (currentClips.length) {
      playSelectedAnimation();
    }
  } catch (error) {
    console.error(error);
    emptyStateEl.hidden = false;
    emptyStateEl.textContent = 'Failed to load character GLB.';
    setStatus(`Failed to load ${entry.name}`);
    setAnimationStatus(String(error));
  }
}

function renderCharacterList() {
  const query = searchEl.value.trim().toLowerCase();
  const filtered = characterEntries.filter((entry) => {
    return (
      !query ||
      entry.name.toLowerCase().includes(query) ||
      entry.slug.toLowerCase().includes(query) ||
      (entry.style || '').toLowerCase().includes(query)
    );
  });

  characterListEl.innerHTML = '';
  characterCountEl.textContent = `${filtered.length} of ${characterEntries.length} extracted character(s)`;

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
    if (entry.slug === activeSlug) {
      button.classList.add('is-active');
    }
    const styleLabel = (entry.style || '').replace('style', '');
    const animCount = entry.animationCount ?? (entry.animationNames || []).length;
    button.innerHTML = `
      <div class="character-item__top">
        <span class="character-item__name">${entry.name}</span>
        ${styleLabel ? `<span class="character-item__pill">${styleLabel}</span>` : ''}
      </div>
      <div class="character-item__meta">${(entry.triangleCount || 0).toLocaleString()} tris · ${entry.textureCount || 0} tex · ${animCount} anims</div>
    `;
    button.addEventListener('click', () => {
      loadCharacter(entry);
    });
    characterListEl.append(button);
  });
}

function renderCatalogSelect() {
  catalogSelectEl.innerHTML = '';
  catalogEntries.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = `${item.key}|default`;
    opt.textContent = item.name;
    catalogSelectEl.append(opt);
    if (item.hasMagical) {
      const mOpt = document.createElement('option');
      mOpt.value = `${item.key}|magical`;
      mOpt.textContent = `${item.name} (Magical Girl)`;
      catalogSelectEl.append(mOpt);
    }
  });
  extractBtnEl.disabled = !catalogEntries.length;
}

async function triggerExtract() {
  const raw = catalogSelectEl.value;
  if (!raw) {
    return;
  }
  const [key, outfit] = raw.split('|');
  extractBtnEl.disabled = true;
  setStatus(`Extracting ${key} (${outfit})…`);
  try {
    const resp = await fetch(`/api/extract?name=${encodeURIComponent(key)}&outfit=${encodeURIComponent(outfit)}`, {
      method: 'POST',
    });
    const payload = await resp.json();
    if (!resp.ok || !payload.ok) {
      throw new Error((payload.log || []).slice(-3).join(' | ') || `HTTP ${resp.status}`);
    }
    characterEntries = (payload.characters || []).sort((a, b) => a.name.localeCompare(b.name));
    renderCharacterList();
    const targetSlug = outfit === 'magical' ? `${key}_magical` : key;
    const newlyExtracted = characterEntries.find((c) => c.slug === targetSlug) || characterEntries.find((c) => c.key === key);
    if (newlyExtracted) {
      await loadCharacter(newlyExtracted);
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
      const initial = characterEntries.find((c) => c.slug === 'cinnamoroll') || characterEntries[0];
      await loadCharacter(initial);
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
document.getElementById('resetCamera').addEventListener('click', () => {
  if (currentRoot) {
    fitCameraToObject(currentRoot);
  }
});
document.getElementById('playAnimation').addEventListener('click', playSelectedAnimation);
document.getElementById('pauseAnimation').addEventListener('click', pauseAnimation);
document.getElementById('stopAnimation').addEventListener('click', stopAnimation);
animationSelectEl.addEventListener('change', () => {
  if (currentClips.length) {
    playSelectedAnimation();
  }
});
loopEl.addEventListener('change', () => {
  if (currentAction) {
    playSelectedAnimation();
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
