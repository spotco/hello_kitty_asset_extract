import * as THREE from '../../web_character_viewer/vendor/three.module.js';

/**
 * Cozy Camera Rig — Fixed-yaw illustrated-postcard framing with independent
 * frame-rate-independent exponential damping channels, elevation-aware pitch,
 * smooth 350ms mode blends, mobile portrait adaptation, and per-instance
 * occlusion fading + boom shortening (WORLD_AND_GAME_DESIGN.md Section 1.8).
 */

export const CAMERA_MODES = [
  {
    name: 'Cozy',
    offset: new THREE.Vector3(0, 8.4, 11.6),
    lookOffset: new THREE.Vector3(0, 0.45, -1.65),
    fov: 37,
  },
  {
    name: 'Close',
    offset: new THREE.Vector3(0, 5.4, 7.6),
    lookOffset: new THREE.Vector3(0, 0.60, -0.55),
    fov: 37,
  },
  {
    name: 'Scenic',
    offset: new THREE.Vector3(0, 11.4, 15.2),
    lookOffset: new THREE.Vector3(0, 0.30, -2.10),
    fov: 37,
  },
];

export const INTERIOR_CAMERA_MODE = {
  name: 'Interior',
  offset: new THREE.Vector3(0, 6.4, 8.8),
  lookOffset: new THREE.Vector3(0, 0.55, -0.45),
  fov: 37,
};

const LAMBDA = {
  HORIZONTAL: 7.5,
  TERRAIN_Y: 5.5,
  AIRBORNE_Y: 3.5,
  LOOK_AHEAD: 4.5,
  PITCH: 4.2,
  OBSTRUCTION_APPROACH: 18.0,
  OBSTRUCTION_RECOVERY: 4.0,
};

function expAlpha(lambda, dt) {
  return 1 - Math.exp(-lambda * Math.max(0, dt));
}

export class CozyCameraRig {
  constructor(camera, { modeIndex = 0 } = {}) {
    this.camera = camera;
    this.modeIndex = modeIndex % CAMERA_MODES.length;
    this.isInterior = false;
    this.reducedMotion = false;

    // Mode blend state (~350ms)
    this._modeBlendT = 1.0;
    this._modeBlendDuration = 0.35;
    this._fromOffset = CAMERA_MODES[this.modeIndex].offset.clone();
    this._fromLookOffset = CAMERA_MODES[this.modeIndex].lookOffset.clone();
    this._curOffset = CAMERA_MODES[this.modeIndex].offset.clone();
    this._curLookOffset = CAMERA_MODES[this.modeIndex].lookOffset.clone();

    // Independent damped tracking channels
    this.trackX = 0;
    this.trackZ = 0;
    this.trackGroundY = 0;
    this.trackAirY = 0;
    this.lookAheadX = 0;
    this.lookAheadZ = 0;
    this.pitchOffsetRad = 0;
    this.boomFactor = 1.0;

    // Working vectors
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._rayOrigin = new THREE.Vector3();
    this._rayDir = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();

    // Per-instance occlusion fade overrides: Object3D -> { opacity, clones: Map<Mesh, { orig, fade }> }
    this._fadedOccluders = new Map();
    this._occluderScratchBox = new THREE.Box3();
    this._occluderScratchSphere = new THREE.Sphere();
  }

  getModeName() {
    return this.isInterior ? INTERIOR_CAMERA_MODE.name : CAMERA_MODES[this.modeIndex].name;
  }

  setMode(index, { instant = false } = {}) {
    const nextIdx = ((index % CAMERA_MODES.length) + CAMERA_MODES.length) % CAMERA_MODES.length;
    if (nextIdx === this.modeIndex && !instant) return;
    this._fromOffset.copy(this._curOffset);
    this._fromLookOffset.copy(this._curLookOffset);
    this.modeIndex = nextIdx;
    this._modeBlendT = instant ? 1.0 : 0.0;
    if (instant) {
      const target = this.isInterior ? INTERIOR_CAMERA_MODE : CAMERA_MODES[this.modeIndex];
      this._curOffset.copy(target.offset);
      this._curLookOffset.copy(target.lookOffset);
    }
  }

  cycleMode() {
    this.setMode((this.modeIndex + 1) % CAMERA_MODES.length);
    return CAMERA_MODES[this.modeIndex].name;
  }

  setInterior(isInterior) {
    this.isInterior = Boolean(isInterior);
  }

  /**
   * Immediately snap camera to player pose (used on spawn, teleport, area transition).
   */
  snap({ x, y, z, groundY = y, isInterior = this.isInterior } = {}) {
    this.isInterior = Boolean(isInterior);
    const target = this.isInterior ? INTERIOR_CAMERA_MODE : CAMERA_MODES[this.modeIndex];
    this._curOffset.copy(target.offset);
    this._curLookOffset.copy(target.lookOffset);
    this._fromOffset.copy(target.offset);
    this._fromLookOffset.copy(target.lookOffset);
    this._modeBlendT = 1.0;

    this.trackX = x;
    this.trackZ = z;
    this.trackGroundY = Number.isFinite(groundY) ? groundY : y;
    this.trackAirY = Math.max(0, y - this.trackGroundY);
    this.lookAheadX = 0;
    this.lookAheadZ = 0;
    this.pitchOffsetRad = 0;
    this.boomFactor = 1.0;
    this.clearOcclusionFades();

    this._applyPose(this.camera.aspect || 1.6);
  }

  _getPortraitFactors(aspect) {
    if (!Number.isFinite(aspect) || aspect >= 0.75) {
      return { boomMult: 1.0, fov: 37, lookAheadMult: 1.0, feetShiftY: 0 };
    }
    // Smooth ramp as aspect narrows from 0.75 down to 0.44 (typical 390x844 ≈ 0.462)
    const t = Math.max(0, Math.min(1, (0.75 - aspect) / 0.30));
    return {
      boomMult: 1.0 + t * 0.20,          // up to +20% boom distance
      fov: 37 + t * 5.0,                 // up to 42 deg vertical FOV
      lookAheadMult: 1.0 - t * 0.30,     // reduce forward look-ahead by 30%
      feetShiftY: t * 0.35,              // keep feet comfortably around 60-66% viewport height above dock
    };
  }

  _applyPose(aspect) {
    const pf = this._getPortraitFactors(aspect);
    if (Math.abs(this.camera.fov - pf.fov) > 0.05) {
      this.camera.fov = pf.fov;
      this.camera.updateProjectionMatrix();
    }

    const baseY = this.trackGroundY + this.trackAirY * 0.35;

    // Apply elevation-aware pitch adjustment (±6 deg) by tilting offset vector around X
    const offY = this._curOffset.y * pf.boomMult * this.boomFactor;
    const offZ = this._curOffset.z * pf.boomMult * this.boomFactor;
    const cosP = Math.cos(this.pitchOffsetRad);
    const sinP = Math.sin(this.pitchOffsetRad);
    const rotY = offY * cosP - offZ * sinP;
    const rotZ = offY * sinP + offZ * cosP;

    const focusX = this.isInterior ? this.trackX * 0.35 : this.trackX + this.lookAheadX;
    const focusZ = this.isInterior ? this.trackZ * 0.28 : this.trackZ + this.lookAheadZ;

    this._desiredPos.set(
      focusX + this._curOffset.x,
      baseY + Math.max(2.2, rotY),
      focusZ + Math.max(3.2, rotZ),
    );
    this._desiredLook.set(
      focusX + this._curLookOffset.x,
      baseY + this._curLookOffset.y + pf.feetShiftY,
      focusZ + this._curLookOffset.z,
    );

    this.camera.position.copy(this._desiredPos);
    this.camera.lookAt(this._desiredLook);
  }

  update(dt, { playerX, playerY, playerZ, vx = 0, vz = 0, groundY = playerY, areaEnv = null } = {}) {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    const aspect = this.camera.aspect || 1.6;
    const pf = this._getPortraitFactors(aspect);

    // 1. Mode transition blend (~350ms)
    const targetMode = this.isInterior ? INTERIOR_CAMERA_MODE : CAMERA_MODES[this.modeIndex];
    if (this._modeBlendT < 1.0) {
      this._modeBlendT = Math.min(1.0, this._modeBlendT + safeDt / this._modeBlendDuration);
      const s = this._modeBlendT * this._modeBlendT * (3 - 2 * this._modeBlendT);
      this._curOffset.lerpVectors(this._fromOffset, targetMode.offset, s);
      this._curLookOffset.lerpVectors(this._fromLookOffset, targetMode.lookOffset, s);
    } else {
      this._curOffset.copy(targetMode.offset);
      this._curLookOffset.copy(targetMode.lookOffset);
    }

    // 2. Independent damped tracking channels
    const aH = expAlpha(LAMBDA.HORIZONTAL, safeDt);
    const aG = expAlpha(LAMBDA.TERRAIN_Y, safeDt);
    const aA = expAlpha(LAMBDA.AIRBORNE_Y, safeDt);
    const aL = expAlpha(LAMBDA.LOOK_AHEAD, safeDt);
    const aP = expAlpha(LAMBDA.PITCH, safeDt);

    this.trackX += (playerX - this.trackX) * aH;
    this.trackZ += (playerZ - this.trackZ) * aH;

    const validGroundY = Number.isFinite(groundY) ? groundY : playerY;
    const airDisp = Math.max(0, playerY - validGroundY);
    this.trackGroundY += (validGroundY - this.trackGroundY) * aG;
    this.trackAirY += (airDisp - this.trackAirY) * aA;

    // 3. Movement look-ahead (up to 0.85m, reduced 30% on portrait, 0 when reducedMotion)
    let targetLaX = 0;
    let targetLaZ = 0;
    if (!this.isInterior && !this.reducedMotion) {
      const spd = Math.hypot(vx, vz);
      if (spd > 0.35) {
        const mag = Math.min(0.85, (spd / 5.45) * 0.85) * pf.lookAheadMult;
        targetLaX = (vx / spd) * mag;
        targetLaZ = (vz / spd) * mag;
      }
    }
    this.lookAheadX += (targetLaX - this.lookAheadX) * aL;
    this.lookAheadZ += (targetLaZ - this.lookAheadZ) * aL;

    // 4. Elevation gradient pitch adjustment (±6 deg, sampled 3m ahead & behind)
    let targetPitch = 0;
    if (!this.isInterior && !this.reducedMotion && areaEnv && typeof areaEnv.getGroundHeight === 'function') {
      const hNorth = areaEnv.getGroundHeight(playerX, playerZ - 3.0);
      const hSouth = areaEnv.getGroundHeight(playerX, playerZ + 3.0);
      if (Number.isFinite(hNorth) && Number.isFinite(hSouth)) {
        const slope = (hNorth - hSouth) / 6.0;
        const maxRad = (6 * Math.PI) / 180;
        targetPitch = Math.max(-maxRad, Math.min(maxRad, -slope * 0.28));
      }
    }
    this.pitchOffsetRad += (targetPitch - this.pitchOffsetRad) * aP;

    // 5. Occlusion management (fading canopies/roof + boom shortening against solids)
    const desiredBoomFactor = this._evaluateOcclusion(
      playerX,
      playerY + 0.95,
      playerZ,
      areaEnv,
      pf,
      safeDt,
    );
    const boomLambda = desiredBoomFactor < this.boomFactor ? LAMBDA.OBSTRUCTION_APPROACH : LAMBDA.OBSTRUCTION_RECOVERY;
    this.boomFactor += (desiredBoomFactor - this.boomFactor) * expAlpha(boomLambda, safeDt);

    this._applyPose(aspect);
  }

  _evaluateOcclusion(targetX, targetY, targetZ, areaEnv, pf, dt) {
    const occluders = areaEnv?.fadeOccluders || [];
    const solidOccluders = areaEnv?.solidOccluders || [];

    // Compute un-shortened desired camera position
    const baseY = this.trackGroundY + this.trackAirY * 0.35;
    const focusX = this.isInterior ? this.trackX * 0.35 : this.trackX + this.lookAheadX;
    const focusZ = this.isInterior ? this.trackZ * 0.28 : this.trackZ + this.lookAheadZ;
    const camX = focusX + this._curOffset.x;
    const camY = baseY + this._curOffset.y * pf.boomMult;
    const camZ = focusZ + this._curOffset.z * pf.boomMult;

    this._rayOrigin.set(targetX, targetY, targetZ);
    this._rayDir.set(camX - targetX, camY - targetY, camZ - targetZ);
    const totalDist = this._rayDir.length();
    if (totalDist < 0.1) return 1.0;
    this._rayDir.divideScalar(totalDist);

    // A. Fade intervening foliage/canopies & designated foreground roof toward 20% opacity
    const hitSet = new Set();
    const camRadius = 0.55;
    for (const obj of occluders) {
      if (!obj || !obj.visible) continue;
      this._occluderScratchBox.setFromObject(obj);
      if (this._occluderScratchBox.isEmpty()) continue;
      this._occluderScratchBox.getBoundingSphere(this._occluderScratchSphere);
      const c = this._occluderScratchSphere.center;
      const r = this._occluderScratchSphere.radius + camRadius;

      // Project sphere center onto ray segment [0.8, totalDist - 0.5]
      const vx = c.x - targetX;
      const vy = c.y - targetY;
      const vz = c.z - targetZ;
      const proj = vx * this._rayDir.x + vy * this._rayDir.y + vz * this._rayDir.z;
      if (proj < 0.6 || proj > totalDist - 0.4) continue;
      const px = targetX + this._rayDir.x * proj;
      const py = targetY + this._rayDir.y * proj;
      const pz = targetZ + this._rayDir.z * proj;
      const distSq = (c.x - px) ** 2 + (c.y - py) ** 2 + (c.z - pz) ** 2;
      if (distSq <= r * r) {
        hitSet.add(obj);
      }
    }

    // Apply / step opacity on hit vs clearing occluders (per-instance cloned materials ONLY)
    const fadeInStep = expAlpha(14.0, dt);  // reaches ~20% well within 200ms
    const fadeOutStep = expAlpha(5.0, dt);  // restores within ~0.8s

    for (const obj of hitSet) {
      let rec = this._fadedOccluders.get(obj);
      if (!rec) {
        rec = this._createInstanceFadeRecord(obj);
        this._fadedOccluders.set(obj, rec);
      }
      rec.opacity += (0.20 - rec.opacity) * fadeInStep;
      this._applyFadeOpacity(rec, rec.opacity);
    }

    for (const [obj, rec] of Array.from(this._fadedOccluders.entries())) {
      if (hitSet.has(obj)) continue;
      rec.opacity += (1.0 - rec.opacity) * fadeOutStep;
      if (rec.opacity >= 0.98) {
        this._restoreInstanceFadeRecord(rec);
        this._fadedOccluders.delete(obj);
      } else {
        this._applyFadeOpacity(rec, rec.opacity);
      }
    }

    // B. Boom shortening against genuinely solid geometry (preserve >= 3.2m)
    let desiredFactor = 1.0;
    if (solidOccluders.length > 0 && !this.isInterior) {
      this._raycaster.set(this._rayOrigin, this._rayDir);
      this._raycaster.near = 0.5;
      this._raycaster.far = totalDist;
      const hits = this._raycaster.intersectObjects(solidOccluders, true);
      if (hits.length > 0) {
        const safeDist = Math.max(3.2, hits[0].distance - 0.35);
        desiredFactor = Math.max(3.2 / totalDist, Math.min(1.0, safeDist / totalDist));
      }
    }

    return desiredFactor;
  }

  _createInstanceFadeRecord(rootObj) {
    const entries = [];
    rootObj.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const origMats = Array.isArray(child.material) ? child.material : [child.material];
      const clonedMats = origMats.map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.depthWrite = false;
        c.userData = { ...(c.userData || {}), _sharedTemplateResource: false };
        return c;
      });
      entries.push({
        mesh: child,
        original: child.material,
        cloned: Array.isArray(child.material) ? clonedMats : clonedMats[0],
        clonedList: clonedMats,
      });
      child.material = Array.isArray(child.material) ? clonedMats : clonedMats[0];
    });
    return { opacity: 1.0, entries };
  }

  _applyFadeOpacity(rec, opacity) {
    for (const e of rec.entries) {
      for (const mat of e.clonedList) {
        mat.opacity = opacity;
      }
    }
  }

  _restoreInstanceFadeRecord(rec) {
    for (const e of rec.entries) {
      e.mesh.material = e.original;
      for (const mat of e.clonedList) {
        mat.dispose();
      }
    }
    rec.entries.length = 0;
  }

  clearOcclusionFades() {
    for (const rec of this._fadedOccluders.values()) {
      this._restoreInstanceFadeRecord(rec);
    }
    this._fadedOccluders.clear();
  }
}
