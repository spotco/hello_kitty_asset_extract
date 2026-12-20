import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LOCOMOTION_CONFIG,
  advanceLocomotionFrame,
  createLocomotionState,
  stepLocomotion,
} from '../Game/core/locomotion.js';
import { getSharedIslandTerrain } from '../Game/core/terrain.js';

function flatEnv(y = 0) {
  return {
    getGroundHeight: () => y,
    getGroundNormal: () => ({ x: 0, y: 1, z: 0 }),
    isWalkable: () => true,
    getSurfaceType: () => 'grass',
    getDistrictAt: () => 'cloudberry_cove',
    colliders: [],
  };
}

test('Idle on level ground for 60s has <= 0.001m drift', () => {
  const state = createLocomotionState({ x: 1.5, y: 0, z: -2.0 });
  const env = flatEnv(0);
  const dt = LOCOMOTION_CONFIG.FIXED_DT;
  for (let i = 0; i < 60 * 120; i++) {
    stepLocomotion(state, {}, env, dt);
  }
  const drift = Math.hypot(state.x - 1.5, state.y - 0, state.z + 2.0);
  assert.ok(drift <= 0.001, `Expected drift <= 0.001m, got ${drift}`);
});

test('Walk (3.35), jog (5.45), fly (6.40) speeds, diagonal parity, accel <= 0.18s & brake <= 0.40m', () => {
  const env = flatEnv(0);
  const dt = LOCOMOTION_CONFIG.FIXED_DT;

  // Walk
  const sWalk = createLocomotionState();
  for (let i = 0; i < 120; i++) stepLocomotion(sWalk, { moveX: 1, moveZ: 0 }, env, dt);
  assert.ok(Math.abs(Math.hypot(sWalk.vx, sWalk.vz) - 3.35) <= 0.01);

  // Diagonal walk matches cardinal within 0.1%
  const sDiag = createLocomotionState();
  for (let i = 0; i < 120; i++) stepLocomotion(sDiag, { moveX: 1, moveZ: 1 }, env, dt);
  const diagSpd = Math.hypot(sDiag.vx, sDiag.vz);
  assert.ok(Math.abs(diagSpd - 3.35) / 3.35 <= 0.001, `Diagonal speed mismatch: ${diagSpd}`);

  // Jog + accel timing <= 0.18s
  const sJog = createLocomotionState();
  let tToJog = null;
  for (let i = 1; i <= 120; i++) {
    stepLocomotion(sJog, { moveX: 0, moveZ: -1, jog: true }, env, dt);
    if (tToJog === null && Math.hypot(sJog.vx, sJog.vz) >= 5.44) {
      tToJog = i * dt;
    }
  }
  assert.ok(Math.abs(Math.hypot(sJog.vx, sJog.vz) - 5.45) <= 0.01);
  assert.ok(tToJog !== null && tToJog <= 0.18, `Expected jog accel <= 0.18s, got ${tToJog}s`);

  // Braking distance from jog <= 0.40m
  const brakeStartZ = sJog.z;
  for (let i = 0; i < 120; i++) stepLocomotion(sJog, { moveX: 0, moveZ: 0 }, env, dt);
  const brakeDist = Math.abs(sJog.z - brakeStartZ);
  assert.ok(brakeDist <= 0.40, `Expected jog braking distance <= 0.40m, got ${brakeDist.toFixed(3)}m`);

  // Flight speed 6.40 m/s
  const sFly = createLocomotionState({ mode: 'HOVERING', y: 0.68 });
  for (let i = 0; i < 180; i++) stepLocomotion(sFly, { moveX: 1, moveZ: 0 }, env, dt);
  assert.ok(Math.abs(Math.hypot(sFly.vx, sFly.vz) - 6.40) <= 0.01);
});

test('Level jump apex ~1.00m at ~0.333s and total duration ~0.667s', () => {
  const state = createLocomotionState({ y: 0 });
  const env = flatEnv(0);
  const dt = LOCOMOTION_CONFIG.FIXED_DT;

  let maxH = 0;
  let apexT = 0;
  let landT = 0;
  let sawJumpEvent = false;
  let sawLandEvent = false;

  for (let i = 0; i < 200; i++) {
    const t = i * dt;
    const { events } = stepLocomotion(state, { jumpPressed: i === 0, jumpHeld: false }, env, dt);
    if (events.some((e) => e.type === 'jumpStarted')) sawJumpEvent = true;
    if (state.y > maxH) {
      maxH = state.y;
      apexT = (i + 1) * dt;
    }
    if (events.some((e) => e.type === 'landed')) {
      sawLandEvent = true;
      landT = (i + 1) * dt;
      break;
    }
  }

  assert.equal(sawJumpEvent, true);
  assert.equal(sawLandEvent, true);
  assert.ok(Math.abs(maxH - 1.00) <= 0.03, `Expected apex 1.00±0.03m, got ${maxH.toFixed(4)}m`);
  assert.ok(Math.abs(apexT - 0.333) <= 0.012, `Expected time to apex 0.333±0.012s, got ${apexT.toFixed(4)}s`);
  assert.ok(Math.abs(landT - 0.667) <= 0.020, `Expected total duration 0.667±0.020s, got ${landT.toFixed(4)}s`);
});

test('Coyote time accepts jump at 100ms after stepping off ledge and rejects at 125ms', () => {
  const ledgeEnv = {
    getGroundHeight: (x) => (x <= 1.0 ? 2.0 : 0.0),
    getGroundNormal: () => ({ x: 0, y: 1, z: 0 }),
    isWalkable: () => true,
    getSurfaceType: () => 'grass',
    getDistrictAt: () => 'cloudberry_cove',
    colliders: [],
  };
  const dt = LOCOMOTION_CONFIG.FIXED_DT;

  const runCoyote = (delayMs) => {
    const s = createLocomotionState({ x: 0.95, y: 2.0, z: 0 });
    let fellTicks = -1;
    let jumped = false;
    for (let i = 0; i < 120; i++) {
      if (s.mode === 'FALLING' && fellTicks < 0) fellTicks = 0;
      else if (fellTicks >= 0) fellTicks += 1;

      const pressNow = fellTicks === Math.round((delayMs / 1000) / dt);
      const { events } = stepLocomotion(s, { moveX: 1, jumpPressed: pressNow }, ledgeEnv, dt);
      if (events.some((e) => e.type === 'jumpStarted')) {
        jumped = true;
        break;
      }
    }
    return jumped;
  };

  assert.equal(runCoyote(100), true, 'Coyote input at 100ms must be accepted');
  assert.equal(runCoyote(125), false, 'Coyote input at 125ms must be rejected');
});

test('Jump buffer accepts input 120ms before landing exactly once and rejects 150ms before landing', () => {
  const env = flatEnv(0);
  const dt = LOCOMOTION_CONFIG.FIXED_DT;

  // Drop from height where exact landing occurs after a known time
  const testBuffer = (leadTimeSec) => {
    // Free-fall from y = 2.0m takes sqrt(2*2/18) = 0.4714s
    const totalFall = Math.sqrt((2 * 2.0) / 18.0);
    const pressTick = Math.round((totalFall - leadTimeSec) / dt);
    const s = createLocomotionState({ x: 0, y: 2.0, z: 0, mode: 'FALLING' });
    s.coyoteTimer = 0;
    let jumpEvents = 0;
    for (let i = 0; i < Math.round((totalFall + 0.15) / dt); i++) {
      const { events } = stepLocomotion(s, { jumpPressed: i === pressTick }, env, dt);
      jumpEvents += events.filter((e) => e.type === 'jumpStarted').length;
    }
    return jumpEvents;
  };

  assert.equal(testBuffer(0.120), 1, 'Buffered jump 120ms before landing must fire exactly once');
  assert.equal(testBuffer(0.150), 0, 'Buffered jump 150ms before landing must expire before landing');
});

test('Held glide settles to -1.50 m/s, double-tap activates hover at 0.68m, and press while hovering lands without buffered jump', () => {
  const env = flatEnv(0);
  const dt = LOCOMOTION_CONFIG.FIXED_DT;

  // 1. Hold Space through jump -> enters GLIDING and settles to -1.50 +/- 0.05 m/s
  const sGlide = createLocomotionState({ y: 4.0 });
  const highEnv = {
    ...env,
    getGroundHeight: (x) => (x < 0.2 ? 4.0 : 0.0),
  };
  let enteredGlide = false;
  let settledVy = 0;
  for (let i = 0; i < 240; i++) {
    const { events } = stepLocomotion(
      sGlide,
      { moveX: 1, jumpPressed: i === 0, jumpHeld: true },
      highEnv,
      dt,
    );
    if (events.some((e) => e.type === 'glideStarted')) enteredGlide = true;
    if (sGlide.mode === 'GLIDING' && i > 120) {
      settledVy = sGlide.vy;
    }
  }
  assert.equal(enteredGlide, true, 'Holding jump through apex must enter GLIDING');
  assert.ok(Math.abs(settledVy - -1.50) <= 0.05, `Expected glide descent -1.50±0.05, got ${settledVy.toFixed(3)}`);

  // 2. Double-tap Space within 300ms -> HOVERING at 0.68 +/- 0.03m clearance
  const sHover = createLocomotionState({ y: 0 });
  let sawFlight = false;
  for (let i = 0; i < 240; i++) {
    const press = i === 0 || i === 18; // 150ms apart
    const { events } = stepLocomotion(sHover, { jumpPressed: press, jumpHeld: false }, env, dt);
    if (events.some((e) => e.type === 'flightStarted')) sawFlight = true;
  }
  assert.equal(sawFlight, true, 'Double-tap within 300ms must emit flightStarted');
  assert.equal(sHover.mode, 'HOVERING');
  assert.ok(
    Math.abs(sHover.y - 0.68) <= 0.03,
    `Expected sustained hover clearance 0.68±0.03m, got ${sHover.y.toFixed(3)}m`,
  );

  // 3. Press Space while hovering -> cancels flight to FALLING and does NOT re-jump on landing!
  let jumpsAfterCancel = 0;
  for (let i = 0; i < 160; i++) {
    const { events } = stepLocomotion(sHover, { jumpPressed: i === 0, jumpHeld: false }, env, dt);
    jumpsAfterCancel += events.filter((e) => e.type === 'jumpStarted').length;
  }
  assert.equal(sHover.mode, 'GROUNDED');
  assert.equal(jumpsAfterCancel, 0, 'Cancelling flight must not queue a landing jump');
});

test('Fixed-step accumulator replay at 30, 60, and 120 render FPS matches within 0.01m', () => {
  const env = flatEnv(0);
  const runAtFps = (fps) => {
    const s = createLocomotionState({ x: 0, y: 0, z: 0 });
    const frameDt = 1 / fps;
    const totalFrames = fps * 2; // 2.0 seconds exact
    for (let f = 0; f < totalFrames; f++) {
      const t = Number((f * frameDt).toFixed(6));
      const moveX = t < 1.0 ? 1 : 0.4;
      const moveZ = t < 1.0 ? -0.5 : 1.0;
      const jog = t >= 0.5 && t < 1.5;
      advanceLocomotionFrame(s, { moveX, moveZ, jog }, env, frameDt);
    }
    return { x: s.x, y: s.y, z: s.z };
  };

  const r30 = runAtFps(30);
  const r60 = runAtFps(60);
  const r120 = runAtFps(120);

  assert.ok(Math.hypot(r30.x - r120.x, r30.z - r120.z) <= 0.01);
  assert.ok(Math.hypot(r60.x - r120.x, r60.z - r120.z) <= 0.01);
});

test('Automatic 0.20m step is traversable while discontinuous 0.25m step is rejected', () => {
  const dt = LOCOMOTION_CONFIG.FIXED_DT;
  const makeStepEnv = (stepH) => ({
    getGroundHeight: (x) => (x >= 1.0 ? stepH : 0),
    getGroundNormal: () => ({ x: 0, y: 1, z: 0 }),
    isWalkable: () => true,
    getSurfaceType: () => 'grass',
    getDistrictAt: () => 'cloudberry_cove',
    colliders: [],
  });

  const sOk = createLocomotionState({ x: 0.5, y: 0, z: 0 });
  for (let i = 0; i < 120; i++) stepLocomotion(sOk, { moveX: 1 }, makeStepEnv(0.20), dt);
  assert.ok(sOk.x > 1.2 && Math.abs(sOk.y - 0.20) < 0.01, `Expected to climb 0.20m step, pos=(${sOk.x}, ${sOk.y})`);

  const sBlock = createLocomotionState({ x: 0.5, y: 0, z: 0 });
  for (let i = 0; i < 120; i++) stepLocomotion(sBlock, { moveX: 1 }, makeStepEnv(0.25), dt);
  assert.ok(sBlock.x < 1.02, `Expected 0.25m discontinuous step to block walking, x=${sBlock.x}`);
});

test('Indoors (allowJump=false, allowFly=false) disables jumping & hovering and emits districtEntered outdoors', () => {
  const env = flatEnv(0);
  const dt = LOCOMOTION_CONFIG.FIXED_DT;
  const s = createLocomotionState();
  for (let i = 0; i < 30; i++) {
    stepLocomotion(s, { jumpPressed: i === 0 || i === 10, jumpHeld: true, allowJump: false, allowFly: false }, env, dt);
  }
  assert.equal(s.mode, 'GROUNDED');
  assert.equal(s.y, 0);

  // Walking across the bridge on real Cloudberry Island emits districtEntered to starlight_beach and never falls!
  const terrain = getSharedIslandTerrain();
  const sBridge = createLocomotionState({
    x: 7.4,
    y: terrain.getGroundHeight(7.4, 3.0),
    z: 3.0,
    districtId: terrain.getDistrictAt(7.4, 3.0),
  });
  let sawBeachDistrict = false;
  let everFell = false;
  for (let i = 0; i < 300; i++) {
    const { events } = stepLocomotion(sBridge, { moveX: 1, jog: true }, terrain, dt);
    if (sBridge.mode === 'FALLING') everFell = true;
    if (events.some((e) => e.type === 'districtEntered' && e.to === 'starlight_beach')) {
      sawBeachDistrict = true;
    }
  }
  assert.equal(everFell, false, 'Bridge crossing must never enter FALLING state');
  assert.equal(sawBeachDistrict, true, 'Crossing bridge must emit districtEntered -> starlight_beach');
  assert.ok(sBridge.x > 16.0, `Expected to cross east of bridge, x=${sBridge.x.toFixed(2)}`);
});
