/**
 * Pure-JS Deterministic Fixed-Timestep Locomotion Simulation (zero Three.js / DOM dependencies).
 * Implements the v1 state machine (GROUNDED, RISING, FALLING, GLIDING, HOVERING),
 * exact tuning constants from WORLD_AND_GAME_DESIGN.md Section 1.3, terrain/slope/step
 * handling, collision integration, and discrete gameplay events.
 */
import {
  CollisionWorld,
  DEFAULT_PLAYER_HEIGHT,
  DEFAULT_PLAYER_RADIUS,
  resolveHorizontalMove,
} from './collision.js';
import { MAX_WALKABLE_SLOPE_COS } from './terrain.js';

export const LOCOMOTION_CONFIG = Object.freeze({
  FIXED_DT: 1 / 120,
  MAX_FRAME_DT: 0.10,

  WALK_SPEED: 3.35,
  JOG_SPEED: 5.45,
  FLY_SPEED: 6.40,
  GLIDE_SPEED_CAP: 5.80,

  GROUND_ACCEL: 32.0,
  GROUND_BRAKE: 40.0,
  AIR_ACCEL: 18.0,
  FLY_ACCEL: 24.0,
  FLY_BRAKE: 28.0,

  JUMP_IMPULSE: 6.00,
  GRAVITY: 18.00,
  TERMINAL_FALL_SPEED: 12.00,
  GLIDE_DESCENT_SPEED: 1.50,

  COYOTE_TIME: 0.110,
  JUMP_BUFFER_TIME: 0.130,
  GLIDE_HOLD_THRESHOLD: 0.180,
  DOUBLE_TAP_WINDOW: 0.300,

  HOVER_CLEARANCE: 0.68,
  HOVER_MAX_ASCENT: 3.80,
  HOVER_MAX_DESCENT: 2.80,

  PLAYER_RADIUS: DEFAULT_PLAYER_RADIUS,
  PLAYER_HEIGHT: DEFAULT_PLAYER_HEIGHT,
  MAX_WALKABLE_SLOPE_DEG: 35,
  MAX_AUTO_STEP: 0.22,
  GROUND_ADHESION_DIST: 0.16,
  MAX_TURN_RATE_RAD: (720 * Math.PI) / 180,
});

function shortestAngleDelta(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function approachVelocity2D(vx, vz, targetVx, targetVz, maxDelta) {
  const dx = targetVx - vx;
  const dz = targetVz - vz;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxDelta || dist <= 1e-8) {
    return { vx: targetVx, vz: targetVz };
  }
  const scale = maxDelta / dist;
  return { vx: vx + dx * scale, vz: vz + dz * scale };
}

/**
 * Create a clean plain-data locomotion state.
 */
export function createLocomotionState({
  x = 0,
  y = 0,
  z = 0,
  yaw = 0,
  mode = 'GROUNDED',
  surfaceType = 'grass',
  districtId = 'cloudberry_cove',
} = {}) {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    mode,
    surfaceType,
    districtId,

    // Previous tick transform for render interpolation
    prevX: x,
    prevY: y,
    prevZ: z,
    prevYaw: yaw,

    // Timers & transition flags
    coyoteTimer: mode === 'GROUNDED' ? LOCOMOTION_CONFIG.COYOTE_TIME : 0,
    jumpBufferTimer: 0,
    timeSinceLastJumpPress: Infinity,
    jumpHoldDuration: 0,
    pressConsumedByFlight: false,
    airTime: 0,
    blockedTime: 0,

    // Last valid grounded recovery anchor
    lastValidX: x,
    lastValidY: y,
    lastValidZ: z,

    // Fixed-step accumulator
    accumulator: 0,
    alpha: 1,
  };
}

/**
 * Resolve collision world from environment (supports CollisionWorld or raw collider array).
 */
function getCollisionWorld(env) {
  if (!env) return null;
  if (env.collisionWorld instanceof CollisionWorld) return env.collisionWorld;
  if (Array.isArray(env.colliders)) return new CollisionWorld(env.colliders);
  return null;
}

function safeGroundHeight(env, x, z) {
  if (!env || typeof env.getGroundHeight !== 'function') return 0;
  const h = env.getGroundHeight(x, z);
  return h !== null && Number.isFinite(h) ? h : null;
}

function safeGroundNormal(env, x, z) {
  if (!env || typeof env.getGroundNormal !== 'function') return { x: 0, y: 1, z: 0 };
  const n = env.getGroundNormal(x, z);
  if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y) || !Number.isFinite(n.z)) {
    return { x: 0, y: 1, z: 0 };
  }
  return n;
}

function safeIsWalkable(env, x, z) {
  if (!env || typeof env.isWalkable !== 'function') return true;
  return Boolean(env.isWalkable(x, z));
}

function safeSurfaceType(env, x, z) {
  if (!env || typeof env.getSurfaceType !== 'function') return 'grass';
  return env.getSurfaceType(x, z) || 'grass';
}

function safeDistrictAt(env, x, z) {
  if (!env || typeof env.getDistrictAt !== 'function') return 'cloudberry_cove';
  return env.getDistrictAt(x, z) || 'cloudberry_cove';
}

/**
 * Perform a single deterministic physics substep of duration `dt` (typically 1/120 s).
 * Mutates nothing in `input` or `env`, updates `state` in place (and returns `{ state, events }`).
 */
export function stepLocomotion(state, input = {}, env = {}, dt = LOCOMOTION_CONFIG.FIXED_DT) {
  const cfg = LOCOMOTION_CONFIG;
  const events = [];

  if (!Number.isFinite(dt) || dt <= 0) {
    return { state, events };
  }

  // Snapshot previous state for render interpolation
  state.prevX = state.x;
  state.prevY = state.y;
  state.prevZ = state.z;
  state.prevYaw = state.yaw;

  const allowJump = input.allowJump !== undefined ? Boolean(input.allowJump) : true;
  const allowFly = input.allowFly !== undefined ? Boolean(input.allowFly) : true;
  const jumpPressed = Boolean(input.jumpPressed);
  const jumpHeld = Boolean(input.jumpHeld);

  // If flight is disallowed (e.g. indoors / decorating), exit hovering cleanly
  if (!allowFly && state.mode === 'HOVERING') {
    state.mode = 'FALLING';
    state.vy = Math.min(state.vy, 0);
  }
  if (!allowJump && (state.mode === 'GLIDING' || state.mode === 'RISING')) {
    state.mode = 'FALLING';
  }

  // Advance timers
  if (state.timeSinceLastJumpPress < 10) {
    state.timeSinceLastJumpPress += dt;
  }
  if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }
  if (state.mode === 'GROUNDED') {
    state.coyoteTimer = cfg.COYOTE_TIME;
    state.airTime = 0;
  } else {
    state.airTime += dt;
    if (state.coyoteTimer > 0) {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }
  }

  if (jumpHeld) {
    state.jumpHoldDuration += dt;
  } else {
    state.jumpHoldDuration = 0;
    state.pressConsumedByFlight = false;
  }

  // --- 1. Handle Jump / Glide / Double-Tap Hover / Land State Transitions ---
  const triggerJump = () => {
    state.mode = 'RISING';
    state.vy = cfg.JUMP_IMPULSE;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
    state.timeSinceLastJumpPress = 0;
    state.jumpHoldDuration = 0;
    state.pressConsumedByFlight = false;
    events.push({ type: 'jumpStarted', x: state.x, y: state.y, z: state.z });
  };

  if (jumpPressed) {
    if (state.mode === 'HOVERING') {
      // Rule 6 & 7: Cancel sustained flight; cannot queue landing jump
      state.mode = 'FALLING';
      state.vy = Math.min(state.vy, 0);
      state.jumpBufferTimer = 0;
      state.timeSinceLastJumpPress = Infinity;
      state.pressConsumedByFlight = true;
    } else if (state.mode === 'GROUNDED') {
      if (allowJump) {
        triggerJump();
      }
    } else {
      // Airborne (RISING, FALLING, GLIDING)
      if (state.mode === 'FALLING' && state.coyoteTimer > 0 && allowJump) {
        // Coyote jump accepted immediately
        triggerJump();
      } else if (allowFly && state.timeSinceLastJumpPress <= cfg.DOUBLE_TAP_WINDOW) {
        // Rule 4: Second distinct press within 300ms activates sustained flight
        state.mode = 'HOVERING';
        state.vy = Math.max(state.vy, 0);
        state.jumpBufferTimer = 0;
        state.timeSinceLastJumpPress = Infinity;
        state.pressConsumedByFlight = true;
        events.push({ type: 'flightStarted', x: state.x, y: state.y, z: state.z });
      } else if (allowJump) {
        // Queue landing jump buffer & start double-tap timer
        state.jumpBufferTimer = cfg.JUMP_BUFFER_TIME;
        state.timeSinceLastJumpPress = 0;
      }
    }
  }

  // Consume buffered jump if grounded
  if (state.mode === 'GROUNDED' && state.jumpBufferTimer > 0 && allowJump) {
    triggerJump();
  }

  // Glide entry/exit rules (Rules 2 & 3)
  if (state.mode === 'FALLING' && jumpHeld && !state.pressConsumedByFlight && allowJump) {
    if (state.jumpHoldDuration >= cfg.GLIDE_HOLD_THRESHOLD) {
      state.mode = 'GLIDING';
      events.push({ type: 'glideStarted', x: state.x, y: state.y, z: state.z });
    }
  } else if (state.mode === 'GLIDING' && !jumpHeld) {
    state.mode = 'FALLING';
  }

  // --- 2. Compute Normalized Horizontal Movement Input & Target Velocity ---
  const rawX = Number(input.moveX) || 0;
  const rawZ = Number(input.moveZ) || 0;
  const rawMag = Math.hypot(rawX, rawZ);
  const clampedMag = Math.min(1, rawMag);
  const hasInput = clampedMag > 0.02;
  const dirX = hasInput ? rawX / rawMag : 0;
  const dirZ = hasInput ? rawZ / rawMag : 0;

  let maxSpeed = input.jog ? cfg.JOG_SPEED : cfg.WALK_SPEED;
  if (state.mode === 'HOVERING') {
    maxSpeed = cfg.FLY_SPEED;
  } else if (state.mode === 'GLIDING') {
    maxSpeed = Math.min(cfg.GLIDE_SPEED_CAP, input.jog ? cfg.GLIDE_SPEED_CAP : cfg.WALK_SPEED * 1.15);
  } else if (state.mode === 'RISING' || state.mode === 'FALLING') {
    maxSpeed = input.jog ? cfg.JOG_SPEED : cfg.WALK_SPEED;
  }

  // Project desired horizontal direction onto walkable tangent plane when grounded
  let targetVx = dirX * maxSpeed * clampedMag;
  let targetVz = dirZ * maxSpeed * clampedMag;
  if (state.mode === 'GROUNDED' && hasInput) {
    const n = safeGroundNormal(env, state.x, state.z);
    // Tangent vector in direction (dirX, 0, dirZ): ty = -(dirX*nx + dirZ*nz)/ny
    if (n.y > 0.1) {
      const ty = -(dirX * n.x + dirZ * n.z) / n.y;
      const tLen = Math.hypot(dirX, ty, dirZ);
      if (tLen > 1e-6) {
        // Horizontal component of normalized surface-speed vector
        const horizScale = 1 / tLen;
        targetVx = dirX * horizScale * maxSpeed * clampedMag;
        targetVz = dirZ * horizScale * maxSpeed * clampedMag;
      }
    }
  }

  let accelRate;
  if (state.mode === 'GROUNDED') {
    accelRate = hasInput ? cfg.GROUND_ACCEL : cfg.GROUND_BRAKE;
  } else if (state.mode === 'HOVERING') {
    accelRate = hasInput ? cfg.FLY_ACCEL : cfg.FLY_BRAKE;
  } else {
    // RISING, FALLING, GLIDING
    accelRate = hasInput ? cfg.AIR_ACCEL : cfg.AIR_ACCEL * 0.45;
  }

  const nextVel = approachVelocity2D(state.vx, state.vz, targetVx, targetVz, accelRate * dt);
  state.vx = nextVel.vx;
  state.vz = nextVel.vz;

  // Enforce glide speed cap
  if (state.mode === 'GLIDING') {
    const hSpd = Math.hypot(state.vx, state.vz);
    if (hSpd > cfg.GLIDE_SPEED_CAP) {
      const s = cfg.GLIDE_SPEED_CAP / hSpd;
      state.vx *= s;
      state.vz *= s;
    }
  }

  // --- 3. Horizontal Displacement + Multi-Primitive Collision Sweep ---
  const intendedDx = state.vx * dt;
  const intendedDz = state.vz * dt;
  const intendedLen = Math.hypot(intendedDx, intendedDz);

  const cw = getCollisionWorld(env);
  const isAirborne = state.mode !== 'GROUNDED';
  let candX = state.x + intendedDx;
  let candZ = state.z + intendedDz;

  if (cw) {
    const colRes = resolveHorizontalMove({
      x: state.x,
      z: state.z,
      dx: intendedDx,
      dz: intendedDz,
      vx: state.vx,
      vz: state.vz,
      world: cw,
      radius: cfg.PLAYER_RADIUS,
      footY: state.y,
      playerHeight: cfg.PLAYER_HEIGHT,
      isFlying: isAirborne,
    });
    candX = colRes.x;
    candZ = colRes.z;
    state.vx = colRes.vx;
    state.vz = colRes.vz;
  }

  // Optional legacy area clamp fallback if provided
  if (env && typeof env.clampPosition === 'function') {
    const clamped = env.clampPosition(candX, candZ, state.mode === 'HOVERING');
    candX = clamped.x;
    candZ = clamped.z;
  }

  // --- 4. Terrain Walkability, Slope Limit, Automatic Step & Water Guard ---
  const isCandidateAllowed = (tx, tz) => {
    const gy = safeGroundHeight(env, tx, tz);
    if (gy === null) return { ok: false };
    const surf = safeSurfaceType(env, tx, tz);
    const onDeck = Boolean(env && typeof env.getDeckAt === 'function' && env.getDeckAt(tx, tz));
    // Water outside authored shallow-edge and bridge surfaces remains inaccessible in v1
    if (surf === 'water' && !onDeck) return { ok: false };

    if (state.mode === 'GROUNDED') {
      if (!safeIsWalkable(env, tx, tz)) return { ok: false };
      const dy = gy - state.y;
      if (dy > cfg.MAX_AUTO_STEP + 1e-4) return { ok: false };
      if (dy > 0.005) {
        const n = safeGroundNormal(env, tx, tz);
        if (n.y < MAX_WALKABLE_SLOPE_COS - 1e-4) return { ok: false };
      }
      return { ok: true, gy };
    }
    // Airborne: allowed over any non-water, in-bounds terrain (or deck)
    return { ok: true, gy };
  };

  let acceptedX = candX;
  let acceptedZ = candZ;
  let groundCheck = isCandidateAllowed(candX, candZ);

  if (!groundCheck.ok) {
    // Try preserving lateral motion along X or Z axis, or sliding perpendicular to terrain slope
    const tryX = isCandidateAllowed(candX, state.z);
    const tryZ = isCandidateAllowed(state.x, candZ);
    if (tryX.ok && (!tryZ.ok || Math.abs(candX - state.x) >= Math.abs(candZ - state.z))) {
      acceptedX = candX;
      acceptedZ = state.z;
      state.vz = 0;
      groundCheck = tryX;
    } else if (tryZ.ok) {
      acceptedX = state.x;
      acceptedZ = candZ;
      state.vx = 0;
      groundCheck = tryZ;
    } else {
      // Try tangent slide perpendicular to steep hill normal
      const n = safeGroundNormal(env, candX, candZ);
      const nhLen = Math.hypot(n.x, n.z);
      let slid = false;
      if (nhLen > 1e-4) {
        const nx = n.x / nhLen;
        const nz = n.z / nhLen;
        const dx = candX - state.x;
        const dz = candZ - state.z;
        const dot = dx * nx + dz * nz;
        if (dot < 0) {
          const sx = state.x + (dx - nx * dot);
          const sz = state.z + (dz - nz * dot);
          const trySlide = isCandidateAllowed(sx, sz);
          if (trySlide.ok) {
            acceptedX = sx;
            acceptedZ = sz;
            const vDot = state.vx * nx + state.vz * nz;
            if (vDot < 0) {
              state.vx -= nx * vDot;
              state.vz -= nz * vDot;
            }
            groundCheck = trySlide;
            slid = true;
          }
        }
      }
      if (!slid) {
        acceptedX = state.x;
        acceptedZ = state.z;
        state.vx = 0;
        state.vz = 0;
        const curGy = safeGroundHeight(env, state.x, state.z);
        groundCheck = { ok: curGy !== null, gy: curGy };
      }
    }
  }

  // Track blocked progress (useful for cancelling blocked tap-to-walk after 350ms)
  const actualMoved = Math.hypot(acceptedX - state.x, acceptedZ - state.z);
  if (hasInput && intendedLen > 1e-4 && actualMoved < intendedLen * 0.15) {
    state.blockedTime += dt;
  } else {
    state.blockedTime = 0;
  }

  state.x = acceptedX;
  state.z = acceptedZ;

  // --- 5. Vertical Kinematics & Ground Contact ---
  let groundY = groundCheck.gy !== undefined && groundCheck.gy !== null
    ? groundCheck.gy
    : safeGroundHeight(env, state.x, state.z);

  // Last-valid-grounded safety recovery if terrain query ever fails numerically
  if (groundY === null || !Number.isFinite(groundY)) {
    state.x = state.lastValidX;
    state.y = state.lastValidY;
    state.z = state.lastValidZ;
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.mode = 'GROUNDED';
    groundY = state.lastValidY;
  }

  if (state.mode === 'GROUNDED') {
    const dy = groundY - state.y;
    if (dy < -cfg.GROUND_ADHESION_DIST) {
      // Stepped off a ledge larger than adhesion distance -> enter FALLING with coyote time
      state.mode = 'FALLING';
      state.vy = 0;
      state.coyoteTimer = cfg.COYOTE_TIME;
    } else {
      state.y = groundY;
      state.vy = 0;
    }
  } else if (state.mode === 'HOVERING') {
    const targetY = groundY + cfg.HOVER_CLEARANCE;
    const rawVy = (targetY - state.y) * 9.0;
    state.vy = Math.max(-cfg.HOVER_MAX_DESCENT, Math.min(cfg.HOVER_MAX_ASCENT, rawVy));
    state.y += state.vy * dt;
    if (state.y < groundY) {
      state.y = groundY;
      state.vy = Math.max(0, state.vy);
    }
  } else if (state.mode === 'GLIDING') {
    // Ease vertical velocity toward -1.50 m/s
    const glideLerp = 1 - Math.exp(-14.0 * dt);
    const nextVy = state.vy + (-cfg.GLIDE_DESCENT_SPEED - state.vy) * glideLerp;
    state.y += 0.5 * (state.vy + nextVy) * dt;
    state.vy = nextVy;
  } else {
    // RISING or FALLING: exact constant-acceleration midpoint integration
    const nextVy = Math.max(-cfg.TERMINAL_FALL_SPEED, state.vy - cfg.GRAVITY * dt);
    state.y += 0.5 * (state.vy + nextVy) * dt;
    state.vy = nextVy;

    if (state.mode === 'RISING' && state.vy <= 0) {
      state.mode = 'FALLING';
      // Check immediate glide entry if player held jump through apex
      if (jumpHeld && !state.pressConsumedByFlight && allowJump && state.jumpHoldDuration >= cfg.GLIDE_HOLD_THRESHOLD) {
        state.mode = 'GLIDING';
        events.push({ type: 'glideStarted', x: state.x, y: state.y, z: state.z });
      }
    }
  }

  // Landing check for FALLING / GLIDING
  if ((state.mode === 'FALLING' || state.mode === 'GLIDING') && state.y <= groundY + 0.002) {
    // Prevent landing inside a solid collider (e.g. descending directly onto a low obstacle that becomes active)
    const blockedAtGround = cw
      ? cw.isBlocked(state.x, state.z, {
          radius: cfg.PLAYER_RADIUS,
          footY: groundY,
          playerHeight: cfg.PLAYER_HEIGHT,
          isFlying: false,
        })
      : false;
    const walkableHere = safeIsWalkable(env, state.x, state.z);

    if (blockedAtGround || !walkableHere) {
      // Recover safely to last valid grounded position
      state.x = state.lastValidX;
      state.y = state.lastValidY;
      state.z = state.lastValidZ;
      state.vx = 0;
      state.vy = 0;
      state.vz = 0;
      state.mode = 'GROUNDED';
      state.pressConsumedByFlight = false;
      events.push({ type: 'landed', impactSpeed: 0, x: state.x, y: state.y, z: state.z });
    } else {
      const impactSpeed = Math.abs(state.vy);
      state.y = groundY;
      state.vy = 0;
      state.mode = 'GROUNDED';
      state.coyoteTimer = cfg.COYOTE_TIME;
      state.pressConsumedByFlight = false;
      events.push({ type: 'landed', impactSpeed, x: state.x, y: state.y, z: state.z });

      // Consume buffered jump immediately on landing
      if (state.jumpBufferTimer > 0 && allowJump) {
        triggerJump();
      }
    }
  }

  // Never sink below ground
  if (state.y < groundY) {
    state.y = groundY;
  }

  // Record last valid grounded anchor
  if (state.mode === 'GROUNDED' && safeIsWalkable(env, state.x, state.z)) {
    const blocked = cw
      ? cw.isBlocked(state.x, state.z, {
          radius: cfg.PLAYER_RADIUS,
          footY: state.y,
          playerHeight: cfg.PLAYER_HEIGHT,
          isFlying: false,
        })
      : false;
    if (!blocked) {
      state.lastValidX = state.x;
      state.lastValidY = state.y;
      state.lastValidZ = state.z;
    }
  }

  // --- 6. Smooth Character Facing (max 720 deg/s) ---
  const horizSpd = Math.hypot(state.vx, state.vz);
  if (hasInput || horizSpd > 0.25) {
    const faceX = hasInput ? dirX : state.vx / horizSpd;
    const faceZ = hasInput ? dirZ : state.vz / horizSpd;
    const targetYaw = Math.atan2(faceX, faceZ);
    const delta = shortestAngleDelta(state.yaw, targetYaw);
    const maxStepYaw = cfg.MAX_TURN_RATE_RAD * dt;
    if (Math.abs(delta) <= maxStepYaw) {
      state.yaw = targetYaw;
    } else {
      state.yaw += Math.sign(delta) * maxStepYaw;
    }
  }

  // --- 7. Surface & District Change Events ---
  const nextSurface = safeSurfaceType(env, state.x, state.z);
  if (nextSurface !== state.surfaceType) {
    const prev = state.surfaceType;
    state.surfaceType = nextSurface;
    events.push({ type: 'surfaceChanged', from: prev, to: nextSurface });
  }
  const nextDistrict = safeDistrictAt(env, state.x, state.z);
  if (nextDistrict !== state.districtId) {
    const prev = state.districtId;
    state.districtId = nextDistrict;
    events.push({ type: 'districtEntered', from: prev, to: nextDistrict });
  }

  return { state, events };
}

/**
 * Advance locomotion across a variable render frame `frameDt` using the fixed 1/120 s accumulator.
 * Clamps `frameDt` to 0.10 s, consumes edge-triggered `jumpPressed` on the first substep only,
 * and returns `{ steps, events, interpolated }`.
 */
export function advanceLocomotionFrame(state, input, env, frameDt) {
  const cfg = LOCOMOTION_CONFIG;
  const clampedDt = Math.max(0, Math.min(cfg.MAX_FRAME_DT, Number(frameDt) || 0));
  state.accumulator += clampedDt;

  const allEvents = [];
  let steps = 0;
  let pendingJumpPress = Boolean(input?.jumpPressed);

  while (state.accumulator >= cfg.FIXED_DT - 1e-9) {
    const stepInput = pendingJumpPress ? { ...input, jumpPressed: true } : { ...input, jumpPressed: false };
    pendingJumpPress = false;
    const { events } = stepLocomotion(state, stepInput, env, cfg.FIXED_DT);
    for (const ev of events) allEvents.push(ev);
    state.accumulator = Math.max(0, state.accumulator - cfg.FIXED_DT);
    steps += 1;
  }

  // If frameDt was very tiny (< 1/120s) and jumpPressed occurred, preserve it for next frame via jumpBuffer/caller
  const alpha = Math.max(0, Math.min(1, state.accumulator / cfg.FIXED_DT));
  state.alpha = alpha;

  const yawDelta = shortestAngleDelta(state.prevYaw, state.yaw);
  const interpolated = {
    x: state.prevX + (state.x - state.prevX) * alpha,
    y: state.prevY + (state.y - state.prevY) * alpha,
    z: state.prevZ + (state.z - state.prevZ) * alpha,
    yaw: state.prevYaw + yawDelta * alpha,
  };

  return { steps, events: allEvents, interpolated, unconsumedJumpPress: pendingJumpPress };
}
