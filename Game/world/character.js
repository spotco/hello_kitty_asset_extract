import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { GLTFLoader } from '../../web_character_viewer/vendor/GLTFLoader.js';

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
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.spawnSparkle(
        x + Math.cos(a) * 0.45,
        y + 0.45 + Math.random() * 0.7,
        z + Math.sin(a) * 0.45,
        colors[i % colors.length],
        1.15,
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
  constructor(scene, shadowTex) {
    this.scene = scene;
    this.loader = new GLTFLoader();
    this.particles = new ParticleSystem(scene);

    this.root = new THREE.Group();
    this.root.position.set(0, 0, 0.35);
    this.scene.add(this.root);

    this.visualHolder = new THREE.Group();
    this.root.add(this.visualHolder);

    this.shadowBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.42, 1.42),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.03;
    this.root.add(this.shadowBlob);

    this.model = null;
    this.mixer = null;
    this.actions = new Map();
    this.activeActionName = null;
    this.currentOutfitId = 'default';
    this.currentEmote = 'EmoteA';
    this.isLoadingOutfit = false;

    this.yaw = 0;
    this.speed = 0;
    this.walkSpeed = 3.35;
    this.jogSpeed = 5.45;
    this.flySpeed = 6.4;
    this.isFlying = false;
    this.hoverHeight = 0;
    this.stepTimer = 0;

    this.actionAnim = null;
    this.actionTimeLeft = 0;
  }

  setPosition(x, y, z, yaw = null) {
    this.root.position.set(x, y, z);
    if (yaw !== null) {
      this.yaw = yaw;
      this.visualHolder.rotation.y = yaw;
    }
    this.speed = 0;
  }

  async loadOutfit(glbUrl, outfitId = 'default', { burst = false } = {}) {
    this.isLoadingOutfit = true;
    try {
      const gltf = await new Promise((resolve, reject) => {
        this.loader.load(glbUrl, resolve, undefined, reject);
      });

      if (this.model) {
        this.visualHolder.remove(this.model);
      }
      if (this.mixer) {
        this.mixer.stopAllAction();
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
          this.root.position.y + this.hoverHeight,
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

  toggleFly(forceState = null, { allowFly = true } = {}) {
    const next = forceState !== null ? Boolean(forceState) : !this.isFlying;
    this.isFlying = allowFly ? next : false;
    this.actionAnim = null;
    this.actionTimeLeft = 0;
    if (this.isFlying) {
      this.particles.spawnOutfitBurst(this.root.position.x, this.root.position.y + 0.3, this.root.position.z);
    }
    return this.isFlying;
  }

  triggerAction(clipName, durationSec = 2.0, tempEmote = null) {
    if (!this.actions.has(clipName)) return false;
    this.actionAnim = clipName;
    this.actionTimeLeft = durationSec;
    this.playStateClip(clipName, 0.16);
    if (tempEmote && this.model) applyEmoteToRoot(this.model, tempEmote);
    return true;
  }

  playStateClip(preferredName, fadeSec = 0.18, timeScale = 1.0) {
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

  update(dt, elapsed, inputVec, isSprinting, areaEnv) {
    const moveMag = Math.min(1, Math.hypot(inputVec.x, inputVec.z));
    const isMoving = moveMag > 0.04;

    if (isMoving) {
      if (this.actionAnim) {
        this.actionAnim = null;
        this.actionTimeLeft = 0;
        if (this.model) applyEmoteToRoot(this.model, this.currentEmote);
      }

      const maxSpd = this.isFlying ? this.flySpeed : isSprinting ? this.jogSpeed : this.walkSpeed;
      const targetSpeed = maxSpd * moveMag;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 12);

      const nx = inputVec.x / Math.max(moveMag, 1e-4);
      const nz = inputVec.z / Math.max(moveMag, 1e-4);
      let nextX = this.root.position.x + nx * this.speed * dt;
      let nextZ = this.root.position.z + nz * this.speed * dt;

      // Area-defined walkable clamp (island + pier, rectangular interior room, crescent beach)
      if (areaEnv && typeof areaEnv.clampPosition === 'function') {
        const clamped = areaEnv.clampPosition(nextX, nextZ, this.isFlying);
        nextX = clamped.x;
        nextZ = clamped.z;
      }

      // Circular colliders
      const colliders = areaEnv?.colliders || [];
      const playerRadius = 0.54;
      for (const c of colliders) {
        if (this.isFlying && !c.blocksFlight) continue;
        const dx = nextX - c.x;
        const dz = nextZ - c.z;
        const d = Math.hypot(dx, dz);
        const minD = c.r + playerRadius;
        if (d < minD && d > 1e-5) {
          const push = (minD - d) / d;
          nextX += dx * push;
          nextZ += dz * push;
        }
      }

      this.root.position.x = nextX;
      this.root.position.z = nextZ;

      const targetYaw = Math.atan2(nx, nz);
      const deltaYaw = shortestAngleDelta(this.yaw, targetYaw);
      this.yaw += deltaYaw * Math.min(1, dt * 12);

      const targetBank = this.isFlying ? THREE.MathUtils.clamp(-deltaYaw * 0.28, -0.25, 0.25) : 0;
      this.visualHolder.rotation.z += (targetBank - this.visualHolder.rotation.z) * Math.min(1, dt * 8);
    } else {
      this.speed += (0 - this.speed) * Math.min(1, dt * 14);
      this.visualHolder.rotation.z += (0 - this.visualHolder.rotation.z) * Math.min(1, dt * 8);
    }

    const groundY = areaEnv && areaEnv.getGroundHeight ? areaEnv.getGroundHeight(this.root.position.x, this.root.position.z) : 0;
    const targetHover = this.isFlying ? 0.68 + Math.sin(elapsed * 3.2) * 0.12 : 0.0;
    this.hoverHeight += (targetHover - this.hoverHeight) * Math.min(1, dt * 7);

    this.root.position.y = groundY;
    this.visualHolder.position.y = this.hoverHeight;
    this.visualHolder.rotation.y = this.yaw;

    const shadowScale = Math.max(0.55, 1.0 - this.hoverHeight * 0.35);
    this.shadowBlob.scale.setScalar(shadowScale);

    if (this.actionAnim) {
      this.actionTimeLeft -= dt;
      if (this.actionTimeLeft <= 0) {
        this.actionAnim = null;
        if (this.model) applyEmoteToRoot(this.model, this.currentEmote);
      }
    }

    if (!this.actionAnim) {
      if (this.isFlying) {
        if (this.speed > 4.6) this.playStateClip('Cinnamoroll_FastFly', 0.18, 1.15);
        else if (this.speed > 0.45) this.playStateClip('Cinnamoroll_FlySlow', 0.2, 1.2);
        else this.playStateClip('Cinnamoroll_FloatIdle', 0.22, 1.0);
      } else if (this.speed > 3.9) {
        this.playStateClip('Jog', 0.14, 1.08);
      } else if (this.speed > 0.35) {
        this.playStateClip('Walk', 0.16, Math.max(0.85, this.speed / 2.6));
      } else {
        this.playStateClip('Cinnamoroll_Idle', 0.2, 1.0);
      }
    }

    if (this.speed > 0.6) {
      this.stepTimer += dt * (this.isFlying ? 6.5 : this.speed * 1.45);
      if (this.stepTimer >= 1.0) {
        this.stepTimer = 0;
        const backX = -Math.sin(this.yaw) * 0.32;
        const backZ = -Math.cos(this.yaw) * 0.32;
        if (this.isFlying) {
          const colors = [0xffb8db, 0xa8e6ff, 0xfff0a0];
          this.particles.spawnSparkle(
            this.root.position.x + backX + (Math.random() - 0.5) * 0.35,
            this.root.position.y + this.hoverHeight + 0.35,
            this.root.position.z + backZ + (Math.random() - 0.5) * 0.35,
            colors[Math.floor(Math.random() * colors.length)],
            0.78,
          );
        } else {
          this.particles.spawnPuff(
            this.root.position.x + backX + (Math.random() - 0.5) * 0.24,
            groundY,
            this.root.position.z + backZ + (Math.random() - 0.5) * 0.24,
            0xfffaf0,
            isSprinting ? 1.1 : 0.82,
          );
        }
      }
    }

    if (this.mixer) this.mixer.update(dt);
    this.particles.update(dt);
  }
}

/**
 * Data-driven NpcActor with floating pastel quest beacon (! available / ? ready)
 * and proximity greeting behavior.
 */
export class NpcActor {
  constructor(parentGroup, shadowTex, def, groundY = 0) {
    this.def = def;
    this.baseYaw = def.baseYaw || 0;
    this.yaw = this.baseYaw;
    this.isGreeting = false;
    this.mixer = null;
    this.actions = new Map();
    this.activeClip = null;

    this.root = new THREE.Group();
    this.root.position.set(def.position[0], groundY, def.position[1]);
    parentGroup.add(this.root);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 1.25),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    this.root.add(shadow);

    // Floating quest indicator beacon above NPC head
    this.beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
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
      },
      undefined,
      () => {},
    );
  }

  setQuestIndicator(mode) {
    // mode: 'ready' (pink sparkle), 'available' (sunny gold), or null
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
    if (this.beacon.visible) {
      this.beacon.position.y = 1.98 + Math.sin(elapsed * 3.8) * 0.1;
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
}
