import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { GLTFLoader } from '../../web_character_viewer/vendor/GLTFLoader.js';
import {
  LOCOMOTION_CONFIG,
  advanceLocomotionFrame,
  createLocomotionState,
} from '../core/locomotion.js';
import { disposeObjectTree } from './disposal.js';

const EMOTE_REGEX = /_Emote([A-Za-z0-9]+)$/;

export function prepareCharacterModel(root) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    if (obj.isSkinnedMesh) {
      obj.frustumCulled = false;
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const hasTransparent = mats.some((m) => m && m.transparent);
    obj.castShadow = !hasTransparent;
    obj.receiveShadow = true;

    mats.filter(Boolean).forEach((mat) => {
      if (mat.transparent) {
        mat.depthWrite = false;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        mat.polygonOffsetUnits = -1;
        obj.renderOrder = 2;
      }
    });
  });
}

export function applyEmoteToRoot(root, emoteName) {
  if (!root || !emoteName) return;
  root.traverse((obj) => {
    const match = EMOTE_REGEX.exec(obj.name || '');
    if (!match) return;
    const tag = `Emote${match[1]}`;
    const active = tag === emoteName;
    obj.visible = active;
    obj.scale.setScalar(active ? 1 : 0);
  });
}

function shortestAngleDelta(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.puffGeo = new THREE.SphereGeometry(0.11, 8, 8);
    this.starGeo = new THREE.OctahedronGeometry(0.1, 0);
  }

  spawnPuff(x, y, z, color = 0xffffff, scale = 1.0) {
    if (this.particles.length > 32) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, depthWrite: false });
    const mesh = new THREE.Mesh(this.puffGeo, mat);
    mesh.position.set(x, y + 0.08, z);
    mesh.scale.setScalar(0.55 * scale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 0.45,
      vy: 0.45 + Math.random() * 0.35,
      vz: (Math.random() - 0.5) * 0.45,
      life: 0,
      maxLife: 0.48 + Math.random() * 0.18,
      baseScale: scale,
      spin: 0,
    });
  }

  spawnSparkle(x, y, z, color = 0xffc4e1, scale = 1.0) {
    if (this.particles.length > 40) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false });
    const mesh = new THREE.Mesh(this.starGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0.9 + Math.random() * 1.1,
      vz: (Math.random() - 0.5) * 1.4,
      life: 0,
      maxLife: 0.65 + Math.random() * 0.25,
      baseScale: scale,
      spin: 5.5,
    });
  }

  spawnOutfitBurst(x, y, z) {
    const colors = [0xffa9cf, 0x9ce2ff, 0xffe885, 0xffffff];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.spawnSparkle(
        x + Math.cos(a) * 0.45,
        y + 0.45 + Math.random() * 0.7,
        z + Math.sin(a) * 0.45,
        colors[i % colors.length],
        1.1,
      );
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.y += p.spin * dt;
      p.mesh.scale.setScalar(p.baseScale * (0.55 + t * 0.65) * (1 - t * 0.65));
      p.mesh.material.opacity = (1 - t) * 0.78;
    }
  }
}

export class CinnamorollController {
  constructor(scene, shadowTex, { events = null } = {}) {
    this.scene = scene;
    this.events = events;
    this.loader = new GLTFLoader();
    this.particles = new ParticleSystem(scene);

    this.root = new THREE.Group();
    this.root.position.set(0, 1.6, 4.0);
    this.scene.add(this.root);

    this.visualHolder = new THREE.Group();
    this.root.add(this.visualHolder);

    this.shadowBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 1.18),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.015;
    this.root.add(this.shadowBlob);

    this.model = null;
    this.mixer = null;
    this.actions = new Map();
    this.activeActionName = null;
    this.currentOutfitId = 'default';
    this.currentEmote = 'EmoteA';
    this.isLoadingOutfit = false;

    // Authoritative fixed-timestep locomotion state
    this.loco = createLocomotionState({ x: 0, y: 1.6, z: 4.0, yaw: 0 });
    this.yaw = 0;
    this.speed = 0;
    this.hoverHeight = 0; // height above local ground (used by activities & HUD)
    this.stepTimer = 0;

    // Procedural animation springs on visualHolder ONLY (never affects authoritative physics)
    this._scaleY = 1.0;
    this._targetScaleY = 1.0;
    this._takeoffSquashTimer = 0;
    this._landSquashTimer = 0;
    this._landSquashAmount = 0;
    this._visualPitch = 0;
    this._visualBank = 0;
    this._prevYawForBank = 0;
    this.reducedMotion = false;

    this.actionAnim = null;
    this.actionTimeLeft = 0;
    this._queuedJumpPress = false;
  }

  get isFlying() {
    return this.loco.mode === 'HOVERING';
  }

  get locomotionMode() {
    return this.loco.mode;
  }

  setPosition(x, y, z, yaw = null) {
    const safeY = Number.isFinite(y) ? y : 0;
    const nextYaw = yaw !== null ? yaw : this.yaw;
    this.loco = createLocomotionState({
      x,
      y: safeY,
      z,
      yaw: nextYaw,
      mode: 'GROUNDED',
      surfaceType: this.loco.surfaceType,
      districtId: this.loco.districtId,
    });
    this.root.position.set(x, safeY, z);
    this.yaw = nextYaw;
    this._prevYawForBank = nextYaw;
    this.visualHolder.position.set(0, 0, 0);
    this.visualHolder.rotation.set(0, nextYaw, 0);
    this.visualHolder.scale.set(1, 1, 1);
    this.speed = 0;
    this.hoverHeight = 0;
    this._queuedJumpPress = false;
  }

  async loadOutfit(glbUrl, outfitId = 'default', { burst = false } = {}) {
    this.isLoadingOutfit = true;
    try {
      const gltf = await new Promise((resolve, reject) => {
        this.loader.load(glbUrl, resolve, undefined, reject);
      });

      if (this.model) {
        this.visualHolder.remove(this.model);
        if (this.mixer) {
          this.mixer.stopAllAction();
          this.mixer.uncacheRoot(this.model);
        }
        disposeObjectTree(this.model, { includeShared: false });
      }

      const model = gltf.scene;
      model.scale.setScalar(1.42);
      prepareCharacterModel(model);
      applyEmoteToRoot(model, this.currentEmote);

      this.model = model;
      this.visualHolder.add(model);
      this.currentOutfitId = outfitId;

      this.mixer = new THREE.AnimationMixer(model);
      this.actions.clear();
      (gltf.animations || []).forEach((clip) => {
        this.actions.set(clip.name, this.mixer.clipAction(clip));
      });

      this.activeActionName = null;
      this.playStateClip(this.isFlying ? 'Cinnamoroll_FloatIdle' : 'Cinnamoroll_Idle', 0.0);

      if (burst) {
        this.particles.spawnOutfitBurst(
          this.root.position.x,
          this.root.position.y + 0.2,
          this.root.position.z,
        );
      }
      return true;
    } finally {
      this.isLoadingOutfit = false;
    }
  }

  setEmote(emoteName) {
    this.currentEmote = emoteName;
    if (this.model) applyEmoteToRoot(this.model, emoteName);
  }

  /**
   * Direct flight mode setter (used on restore from save or indoor enforcement).
   */
  toggleFly(forceState = null, { allowFly = true } = {}) {
    const next = forceState !== null ? Boolean(forceState) : !this.isFlying;
    const enabled = allowFly ? next : false;
    this.actionAnim = null;
    this.actionTimeLeft = 0;
    if (enabled) {
      this.loco.mode = 'HOVERING';
      this.loco.vy = 0;
      this.particles.spawnOutfitBurst(this.root.position.x, this.root.position.y + 0.3, this.root.position.z);
    } else if (this.loco.mode === 'HOVERING') {
      this.loco.mode = 'FALLING';
      this.loco.vy = 0;
    }
    return this.isFlying;
  }

  triggerAction(clipName, durationSec = 2.0, tempEmote = null) {
    if (!this.actions.has(clipName)) return false;
    this.actionAnim = clipName;
    this.actionTimeLeft = durationSec;
    this.playStateClip(clipName, 0.14);
    if (tempEmote && this.model) applyEmoteToRoot(this.model, tempEmote);
    return true;
  }

  playStateClip(preferredName, fadeSec = 0.12, timeScale = 1.0) {
    if (!this.mixer || this.actions.size === 0) return;

    let targetName = preferredName;
    if (!this.actions.has(targetName)) {
      const fallbacks = {
        Cinnamoroll_Idle: ['Idle'],
        Walk: ['Jog', 'Cinnamoroll_Idle'],
        Jog: ['Walk', 'Cinnamoroll_Idle'],
        Cinnamoroll_FloatIdle: ['Cinnamoroll_Idle', 'Idle'],
        Cinnamoroll_FlySlow: ['Cinnamoroll_FloatIdle', 'Walk'],
        Cinnamoroll_FastFly: ['Cinnamoroll_FlySlow', 'Jog'],
      };
      for (const fb of fallbacks[preferredName] || []) {
        if (this.actions.has(fb)) {
          targetName = fb;
          break;
        }
      }
    }

    const nextAction = this.actions.get(targetName);
    if (!nextAction) return;
    if (this.activeActionName === targetName) {
      nextAction.timeScale = timeScale;
      return;
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.timeScale = timeScale;
    nextAction.setEffectiveWeight(1.0);
    nextAction.play();

    if (this.activeActionName && this.actions.has(this.activeActionName)) {
      const prev = this.actions.get(this.activeActionName);
      if (fadeSec > 0) prev.crossFadeTo(nextAction, fadeSec, false);
      else prev.stop();
    }
    this.activeActionName = targetName;
  }

  /**
   * Queue an edge-triggered jump/glide/hover/land button press so no press is lost on sub-8ms frames.
   */
  queueJumpPress() {
    this._queuedJumpPress = true;
  }

  update(dt, elapsed, inputState, areaEnv) {
    const moveX = Number(inputState?.moveX) || 0;
    const moveZ = Number(inputState?.moveZ) || 0;
    const isMovingInput = Math.hypot(moveX, moveZ) > 0.04;
    const jumpPressed = Boolean(inputState?.jumpPressed) || this._queuedJumpPress;
    this._queuedJumpPress = false;

    if (isMovingInput && this.actionAnim) {
      this.actionAnim = null;
      this.actionTimeLeft = 0;
      if (this.model) applyEmoteToRoot(this.model, this.currentEmote);
    }

    const res = advanceLocomotionFrame(
      this.loco,
      {
        moveX,
        moveZ,
        jog: Boolean(inputState?.jog),
        jumpPressed,
        jumpHeld: Boolean(inputState?.jumpHeld),
        allowJump: inputState?.allowJump !== false,
        allowFly: inputState?.allowFly !== false,
      },
      areaEnv,
      dt,
    );

    if (res.unconsumedJumpPress) {
      this._queuedJumpPress = true;
    }

    // Handle discrete locomotion events (procedural squash/stretch + particles + EventBus)
    for (const ev of res.events) {
      if (ev.type === 'jumpStarted') {
        this._takeoffSquashTimer = 0.06;
        this.particles.spawnPuff(ev.x, ev.y, ev.z, 0xfffaf2, 1.0);
      } else if (ev.type === 'flightStarted') {
        this.particles.spawnOutfitBurst(ev.x, ev.y + 0.3, ev.z);
      } else if (ev.type === 'landed') {
        const comp = Math.min(0.07, (ev.impactSpeed || 0) * 0.009);
        if (comp > 0.01) {
          this._landSquashAmount = comp;
          this._landSquashTimer = 0.11;
          this.particles.spawnPuff(ev.x, ev.y, ev.z, 0xfff5e8, 0.9);
        }
      }
      if (this.events) {
        this.events.emit(`player:${ev.type}`, ev);
      }
    }

    // Authoritative interpolated physics transform
    const interp = res.interpolated;
    this.root.position.set(interp.x, interp.y, interp.z);
    this.yaw = interp.yaw;
    this.speed = Math.hypot(this.loco.vx, this.loco.vz);

    const rawGroundY = areaEnv && areaEnv.getGroundHeight ? areaEnv.getGroundHeight(interp.x, interp.z) : 0;
    const groundY = Number.isFinite(rawGroundY) ? rawGroundY : interp.y;
    this.hoverHeight = Math.max(0, interp.y - groundY);

    // Shadow stays grounded 0.015m above terrain beneath player and scales gently with altitude
    this.shadowBlob.position.y = groundY - interp.y + 0.015;
    const shadowScale = Math.max(0.5, 1.0 - this.hoverHeight * 0.30);
    this.shadowBlob.scale.setScalar(shadowScale);

    // --- Restrained procedural animation on visualHolder ONLY (Section 1.5) ---
    const mode = this.loco.mode;

    // Hover bob `sin(t * 3.2) * 0.08` on visualHolder only
    const bobOffset = !this.reducedMotion && mode === 'HOVERING' ? Math.sin(elapsed * 3.2) * 0.08 : 0;
    this.visualHolder.position.y = bobOffset;

    // Squash / stretch
    let targetSy = 1.0;
    if (!this.reducedMotion) {
      if (this._takeoffSquashTimer > 0) {
        this._takeoffSquashTimer = Math.max(0, this._takeoffSquashTimer - dt);
        targetSy = 0.95;
      } else if (mode === 'RISING') {
        const ascentFrac = Math.max(0, Math.min(1, this.loco.vy / LOCOMOTION_CONFIG.JUMP_IMPULSE));
        targetSy = 1.0 + 0.04 * ascentFrac;
      } else if (this._landSquashTimer > 0) {
        this._landSquashTimer = Math.max(0, this._landSquashTimer - dt);
        targetSy = 1.0 - this._landSquashAmount * (this._landSquashTimer / 0.11);
      }
    }
    this._scaleY += (targetSy - this._scaleY) * Math.min(1, dt * 22);
    const invXz = 1 / Math.sqrt(Math.max(0.85, this._scaleY));
    this.visualHolder.scale.set(invXz, this._scaleY, invXz);

    // Forward pitch (glide up to 9 deg, rising anticipation 4 deg)
    let targetPitch = 0;
    if (!this.reducedMotion) {
      if (mode === 'GLIDING') {
        targetPitch = (9 * Math.PI) / 180;
      } else if (mode === 'RISING') {
        targetPitch = -(4 * Math.PI) / 180;
      } else if (mode === 'HOVERING' && this.speed > 0.5) {
        targetPitch = Math.min((6 * Math.PI) / 180, (this.speed / LOCOMOTION_CONFIG.FLY_SPEED) * ((6 * Math.PI) / 180));
      }
    }
    this._visualPitch += (targetPitch - this._visualPitch) * Math.min(1, dt * 10);

    // Flight turn bank (up to 7 deg)
    const yawRate = dt > 1e-4 ? shortestAngleDelta(this._prevYawForBank, this.yaw) / dt : 0;
    this._prevYawForBank = this.yaw;
    const maxBank = (7 * Math.PI) / 180;
    const targetBank =
      !this.reducedMotion && (mode === 'HOVERING' || mode === 'GLIDING')
        ? THREE.MathUtils.clamp(-yawRate * 0.06, -maxBank, maxBank)
        : 0;
    this._visualBank += (targetBank - this._visualBank) * Math.min(1, dt * 10);

    this.visualHolder.rotation.order = 'YXZ';
    this.visualHolder.rotation.y = this.yaw;
    this.visualHolder.rotation.x = this._visualPitch;
    this.visualHolder.rotation.z = this._visualBank;

    // Action emote timer
    if (this.actionAnim) {
      this.actionTimeLeft -= dt;
      if (this.actionTimeLeft <= 0) {
        this.actionAnim = null;
        if (this.model) applyEmoteToRoot(this.model, this.currentEmote);
      }
    }

    // Verified clip selection (Section 1.5, 120ms ground crossfade, 90-160ms air crossfade)
    if (!this.actionAnim) {
      if (mode === 'HOVERING') {
        if (this.speed > 4.6) this.playStateClip('Cinnamoroll_FastFly', 0.14, 1.15);
        else if (this.speed > 0.45) this.playStateClip('Cinnamoroll_FlySlow', 0.14, 1.18);
        else this.playStateClip('Cinnamoroll_FloatIdle', 0.16, 1.0);
      } else if (mode === 'GLIDING') {
        this.playStateClip('Cinnamoroll_FlySlow', 0.11, 1.05);
      } else if (mode === 'RISING' || mode === 'FALLING') {
        this.playStateClip('Cinnamoroll_FloatIdle', 0.10, 1.0);
      } else if (this.speed > 3.9) {
        this.playStateClip('Jog', 0.12, 1.06);
      } else if (this.speed > 0.35) {
        this.playStateClip('Walk', 0.12, Math.max(0.85, this.speed / 2.6));
      } else {
        this.playStateClip('Cinnamoroll_Idle', 0.14, 1.0);
      }
    }

    // Footstep puffs & flight sparkles
    if (this.speed > 0.65 && (mode === 'GROUNDED' || mode === 'HOVERING' || mode === 'GLIDING')) {
      this.stepTimer += dt * (mode !== 'GROUNDED' ? 5.2 : this.speed * 1.4);
      if (this.stepTimer >= 1.0) {
        this.stepTimer = 0;
        const backX = -Math.sin(this.yaw) * 0.32;
        const backZ = -Math.cos(this.yaw) * 0.32;
        if (mode !== 'GROUNDED') {
          const colors = [0xffb8db, 0xa8e6ff, 0xfff0a0];
          this.particles.spawnSparkle(
            interp.x + backX + (Math.random() - 0.5) * 0.32,
            interp.y + 0.32,
            interp.z + backZ + (Math.random() - 0.5) * 0.32,
            colors[Math.floor(Math.random() * colors.length)],
            0.72,
          );
        } else {
          this.particles.spawnPuff(
            interp.x + backX + (Math.random() - 0.5) * 0.22,
            groundY,
            interp.z + backZ + (Math.random() - 0.5) * 0.22,
            this.loco.surfaceType === 'sand' ? 0xffecc8 : 0xfffaf0,
            this.speed > 4.0 ? 1.05 : 0.78,
          );
        }
      }
    }

    if (this.mixer) this.mixer.update(dt);
    this.particles.update(dt);
  }
}

/**
 * Data-driven NpcActor with floating pastel quest beacon (! available / ? ready),
 * varied idle phases, proximity greeting, and clean mixer disposal.
 */
export class NpcActor {
  constructor(parentGroup, shadowTex, def, groundY = 0, { isCancelled = null } = {}) {
    this.def = def;
    this.baseYaw = def.baseYaw || 0;
    this.yaw = this.baseYaw;
    this.isGreeting = false;
    this.mixer = null;
    this.actions = new Map();
    this.activeClip = null;
    this.model = null;
    this._disposed = false;
    this._phaseOffset = ((def.position[0] * 1.7 + def.position[1] * 2.3) % 6.28 + 6.28) % 6.28;

    this.root = new THREE.Group();
    this.root.position.set(def.position[0], groundY, def.position[1]);
    parentGroup.add(this.root);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.06, 1.06),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    this.root.add(shadow);

    this.beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.17, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffe066,
        emissive: 0xffc633,
        emissiveIntensity: 0.55,
        roughness: 0.3,
      }),
    );
    this.beacon.position.y = 1.95;
    this.beacon.scale.set(0.85, 1.25, 0.85);
    this.beacon.visible = false;
    this.root.add(this.beacon);

    const loader = new GLTFLoader();
    loader.load(
      def.glbUrl,
      (gltf) => {
        if (this._disposed || (typeof isCancelled === 'function' && isCancelled())) {
          disposeObjectTree(gltf.scene, { includeShared: false });
          return;
        }
        const model = gltf.scene;
        model.scale.setScalar(def.scale || 1.25);
        prepareCharacterModel(model);
        applyEmoteToRoot(model, 'EmoteA');
        this.model = model;
        this.root.add(model);

        this.mixer = new THREE.AnimationMixer(model);
        (gltf.animations || []).forEach((clip) => {
          this.actions.set(clip.name, this.mixer.clipAction(clip));
        });
        this.playClip('Idle', 0);
        // Varied starting idle phase so NPCs never move in robotic unison
        if (this.mixer) this.mixer.update(this._phaseOffset * 0.25);
      },
      undefined,
      () => {},
    );
  }

  setQuestIndicator(mode) {
    if (!mode) {
      this.beacon.visible = false;
      return;
    }
    this.beacon.visible = true;
    const color = mode === 'ready' ? 0xff7db4 : 0xffe066;
    this.beacon.material.color.setHex(color);
    this.beacon.material.emissive.setHex(color);
  }

  playClip(name, fade = 0.25) {
    if (!this.mixer) return;
    let chosen = name;
    if (!this.actions.has(chosen)) {
      chosen =
        Array.from(this.actions.keys()).find((k) => k.toLowerCase().includes(name.toLowerCase())) ||
        Array.from(this.actions.keys())[0];
    }
    if (!chosen || chosen === this.activeClip) return;
    const next = this.actions.get(chosen);
    next.reset().setEffectiveWeight(1).play();
    if (this.activeClip && this.actions.has(this.activeClip)) {
      this.actions.get(this.activeClip).crossFadeTo(next, fade, false);
    }
    this.activeClip = chosen;
  }

  update(dt, elapsed, playerPos) {
    if (this._disposed) return;
    if (this.beacon.visible) {
      this.beacon.position.y = 1.98 + Math.sin(elapsed * 3.8 + this._phaseOffset) * 0.1;
      this.beacon.rotation.y = elapsed * 2.2;
    }
    if (!this.model) return;

    const dx = playerPos.x - this.root.position.x;
    const dz = playerPos.z - this.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 3.2) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw += shortestAngleDelta(this.yaw, targetYaw) * Math.min(1, dt * 6);
      if (!this.isGreeting) {
        this.isGreeting = true;
        this.playClip('Wave', 0.25);
        applyEmoteToRoot(this.model, 'EmoteB');
      }
    } else {
      this.yaw += shortestAngleDelta(this.yaw, this.baseYaw) * Math.min(1, dt * 3);
      if (this.isGreeting) {
        this.isGreeting = false;
        this.playClip('Idle', 0.3);
        applyEmoteToRoot(this.model, 'EmoteA');
      }
    }
    this.model.rotation.y = this.yaw;
    if (this.mixer) this.mixer.update(dt);
  }

  dispose() {
    this._disposed = true;
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.model && typeof this.mixer.uncacheRoot === 'function') {
        this.mixer.uncacheRoot(this.model);
      }
      this.mixer = null;
    }
    this.actions.clear();
  }
}
