import * as THREE from '../web_character_viewer/vendor/three.module.js';
import { GLTFLoader } from '../web_character_viewer/vendor/GLTFLoader.js';
import { getGroundHeight, isOnPier, ISLAND_RADIUS } from './world.js';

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

/**
 * Tiny soft dust puffs behind footsteps & pastel sparkles while flying / swapping outfits.
 */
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

/**
 * Playable Cinnamoroll controller with Animal Crossing movement, Fly toggle, live outfits, and emotes.
 */
export class CinnamorollController {
  constructor(scene, shadowTex) {
    this.scene = scene;
    this.loader = new GLTFLoader();
    this.particles = new ParticleSystem(scene);

    // Root container positioned on the island
    this.root = new THREE.Group();
    this.root.position.set(0, 0, 0.35);
    this.scene.add(this.root);

    // Visual holder inside root (for hover offset & gentle tilt when turning)
    this.visualHolder = new THREE.Group();
    this.root.add(this.visualHolder);

    // Soft blob shadow pinned directly to ground beneath Cinnamoroll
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

    // Movement & locomotion state
    this.yaw = 0; // 0 = facing +Z (toward camera, matching screenshot 1!)
    this.speed = 0;
    this.walkSpeed = 3.2;
    this.jogSpeed = 5.3;
    this.flySpeed = 6.2;
    this.isFlying = false;
    this.hoverHeight = 0;
    this.stepTimer = 0;

    // One-shot emote action lock (e.g., Wave / Dance / Celebrate)
    this.actionAnim = null;
    this.actionTimeLeft = 0;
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
        const action = this.mixer.clipAction(clip);
        this.actions.set(clip.name, action);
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
    if (this.model) {
      applyEmoteToRoot(this.model, emoteName);
    }
  }

  toggleFly(forceState = null) {
    this.isFlying = forceState !== null ? Boolean(forceState) : !this.isFlying;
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
    if (tempEmote && this.model) {
      applyEmoteToRoot(this.model, tempEmote);
    }
    return true;
  }

  playStateClip(preferredName, fadeSec = 0.18, timeScale = 1.0) {
    if (!this.mixer || this.actions.size === 0) return;

    // Fallback chain if a clip name isn't present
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
      if (fadeSec > 0) {
        prev.crossFadeTo(nextAction, fadeSec, false);
      } else {
        prev.stop();
      }
    }
    this.activeActionName = targetName;
  }

  update(dt, elapsed, inputVec, isSprinting, colliders) {
    const moveMag = Math.min(1, Math.hypot(inputVec.x, inputVec.z));
    const isMoving = moveMag > 0.04;

    if (isMoving) {
      // Cancel emote pose smoothly when the player starts walking
      if (this.actionAnim) {
        this.actionAnim = null;
        this.actionTimeLeft = 0;
        if (this.model) applyEmoteToRoot(this.model, this.currentEmote);
      }

      const maxSpd = this.isFlying ? this.flySpeed : (isSprinting ? this.jogSpeed : this.walkSpeed);
      const targetSpeed = maxSpd * moveMag;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 12);

      // Move horizontally
      const nx = inputVec.x / Math.max(moveMag, 1e-4);
      const nz = inputVec.z / Math.max(moveMag, 1e-4);
      let nextX = this.root.position.x + nx * this.speed * dt;
      let nextZ = this.root.position.z + nz * this.speed * dt;

      // Keep inside walkable island / wooden pier boundary (flying gets a little extra ocean freedom!)
      const maxIslandDist = this.isFlying ? ISLAND_RADIUS + 2.2 : ISLAND_RADIUS - 3.6;
      const dist = Math.hypot(nextX, nextZ);
      if (!isOnPier(nextX, nextZ) && dist > maxIslandDist) {
        // Allow smooth entry onto the southern pier if aligned with it
        if (!this.isFlying && Math.abs(nextX) < 1.25 && nextZ > 11.5 && nextZ <= 19.2) {
          // On the pier!
        } else {
          const clampScale = maxIslandDist / dist;
          nextX *= clampScale;
          nextZ *= clampScale;
        }
      }

      // Gentle circular collision pushout against cottage, trees, fence, mailbox
      if (!this.isFlying) {
        const playerRadius = 0.56;
        for (const c of colliders) {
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
      } else {
        // Even while flying, don't clip through the cottage roof
        const dx = nextX - 0;
        const dz = nextZ + 5.8;
        const d = Math.hypot(dx, dz);
        if (d < 3.45 && d > 1e-5) {
          const push = (3.45 - d) / d;
          nextX += dx * push;
          nextZ += dz * push;
        }
      }

      this.root.position.x = nextX;
      this.root.position.z = nextZ;

      // Smooth yaw turn toward movement direction
      const targetYaw = Math.atan2(nx, nz);
      const deltaYaw = shortestAngleDelta(this.yaw, targetYaw);
      this.yaw += deltaYaw * Math.min(1, dt * 12);

      // Cute slight bank when turning while flying
      const targetBank = this.isFlying ? THREE.MathUtils.clamp(-deltaYaw * 0.28, -0.25, 0.25) : 0;
      this.visualHolder.rotation.z += (targetBank - this.visualHolder.rotation.z) * Math.min(1, dt * 8);
    } else {
      this.speed += (0 - this.speed) * Math.min(1, dt * 14);
      this.visualHolder.rotation.z += (0 - this.visualHolder.rotation.z) * Math.min(1, dt * 8);
    }

    // Apply yaw and ground height + flying hover bob
    const groundY = getGroundHeight(this.root.position.x, this.root.position.z);
    const targetHover = this.isFlying ? 0.68 + Math.sin(elapsed * 3.2) * 0.12 : 0.0;
    this.hoverHeight += (targetHover - this.hoverHeight) * Math.min(1, dt * 7);

    this.root.position.y = groundY;
    this.visualHolder.position.y = this.hoverHeight;
    this.visualHolder.rotation.y = this.yaw;

    // Shadow blob shrinks slightly & softens when hovering higher
    const shadowScale = Math.max(0.55, 1.0 - this.hoverHeight * 0.35);
    this.shadowBlob.scale.setScalar(shadowScale);

    // Animation selection
    if (this.actionAnim) {
      this.actionTimeLeft -= dt;
      if (this.actionTimeLeft <= 0) {
        this.actionAnim = null;
        if (this.model) applyEmoteToRoot(this.model, this.currentEmote);
      }
    }

    if (!this.actionAnim) {
      if (this.isFlying) {
        if (this.speed > 4.6) {
          this.playStateClip('Cinnamoroll_FastFly', 0.18, 1.15);
        } else if (this.speed > 0.45) {
          this.playStateClip('Cinnamoroll_FlySlow', 0.2, 1.2);
        } else {
          this.playStateClip('Cinnamoroll_FloatIdle', 0.22, 1.0);
        }
      } else if (this.speed > 3.9) {
        this.playStateClip('Jog', 0.14, 1.08);
      } else if (this.speed > 0.35) {
        this.playStateClip('Walk', 0.16, Math.max(0.85, this.speed / 2.6));
      } else {
        this.playStateClip('Cinnamoroll_Idle', 0.2, 1.0);
      }
    }

    // Footstep puffs (ground) or pastel sparkles (flying)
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

    if (this.mixer) {
      this.mixer.update(dt);
    }
    this.particles.update(dt);
  }
}

/**
 * Friendly Sanrio neighbor NPC (Pekkle by the eastern cottage path — echoing the cute yellow duck in screenshot 1!).
 */
export class FriendNpc {
  constructor(scene, shadowTex, { glbUrl, x, z, baseYaw = -0.55, scale = 1.32, name = 'Pekkle' }) {
    this.scene = scene;
    this.name = name;
    this.baseYaw = baseYaw;
    this.yaw = baseYaw;
    this.isWaving = false;
    this.mixer = null;
    this.actions = new Map();
    this.activeClip = null;

    this.root = new THREE.Group();
    this.root.position.set(x, getGroundHeight(x, z), z);
    scene.add(this.root);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 1.25),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    this.root.add(shadow);

    const loader = new GLTFLoader();
    loader.load(
      glbUrl,
      (gltf) => {
        const model = gltf.scene;
        model.scale.setScalar(scale);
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
      () => {
        // Optional NPC — fail silently if not extracted
      },
    );
  }

  playClip(name, fade = 0.25) {
    if (!this.mixer) return;
    let chosen = name;
    if (!this.actions.has(chosen)) {
      chosen = Array.from(this.actions.keys()).find((k) => k.toLowerCase().includes(name.toLowerCase())) || Array.from(this.actions.keys())[0];
    }
    if (!chosen || chosen === this.activeClip) return;
    const next = this.actions.get(chosen);
    next.reset().setEffectiveWeight(1).play();
    if (this.activeClip && this.actions.has(this.activeClip)) {
      this.actions.get(this.activeClip).crossFadeTo(next, fade, false);
    }
    this.activeClip = chosen;
  }

  update(dt, playerPos) {
    if (!this.model) return;
    const dx = playerPos.x - this.root.position.x;
    const dz = playerPos.z - this.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 3.1) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw += shortestAngleDelta(this.yaw, targetYaw) * Math.min(1, dt * 6);
      if (!this.isWaving) {
        this.isWaving = true;
        this.playClip('Wave', 0.25);
        applyEmoteToRoot(this.model, 'EmoteB');
      }
    } else {
      this.yaw += shortestAngleDelta(this.yaw, this.baseYaw) * Math.min(1, dt * 3);
      if (this.isWaving) {
        this.isWaving = false;
        this.playClip('Idle', 0.3);
        applyEmoteToRoot(this.model, 'EmoteA');
      }
    }
    this.model.rotation.y = this.yaw;
    if (this.mixer) this.mixer.update(dt);
  }
}
