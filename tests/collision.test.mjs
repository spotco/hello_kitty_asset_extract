import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CollisionWorld,
  DEFAULT_PLAYER_RADIUS,
  resolveHorizontalMove,
} from '../Game/core/collision.js';

const R = DEFAULT_PLAYER_RADIUS;

test('Jogging diagonally into a straight wall preserves >= 95% tangential velocity', () => {
  // Straight vertical wall at x = 2.0 (box with halfX=0.25 -> left face at x=1.75)
  const world = new CollisionWorld([
    { id: 'wall_east', type: 'box', x: 2.0, z: 0, halfX: 0.25, halfZ: 10, yaw: 0 },
  ]);

  const dt = 1 / 120;
  const speed = 5.45;
  const dirX = Math.SQRT1_2;
  const dirZ = Math.SQRT1_2;
  let x = 1.1;
  let z = 0;
  let vx = dirX * speed;
  let vz = dirZ * speed;

  for (let i = 0; i < 60; i++) {
    vx = dirX * speed;
    vz = dirZ * speed;
    const res = resolveHorizontalMove({ x, z, dx: vx * dt, dz: vz * dt, vx, vz, world, radius: R });
    x = res.x;
    z = res.z;
    vx = res.vx;
    vz = res.vz;
    assert.ok(res.minClearance >= -0.003, `Clearance violated: ${res.minClearance}`);
  }

  const expectedTangential = dirZ * speed;
  assert.ok(vz >= expectedTangential * 0.95, `Expected tangential vz >= ${expectedTangential * 0.95}, got ${vz}`);
  assert.ok(z > 1.5, `Expected smooth slide along wall, z=${z}`);
});

test('Convex corner slides smoothly without snagging', () => {
  const world = new CollisionWorld([
    { id: 'pillar', type: 'box', x: 0, z: 0, halfX: 1.0, halfZ: 1.0, yaw: 0 },
  ]);
  const dt = 1 / 120;
  let x = -1.6;
  let z = 1.4;
  for (let i = 0; i < 120; i++) {
    const res = resolveHorizontalMove({ x, z, dx: 4.5 * dt, dz: -1.6 * dt, vx: 4.5, vz: -1.6, world, radius: R });
    x = res.x;
    z = res.z;
    assert.ok(res.minClearance >= -0.003);
  }
  assert.ok(x > 1.2, `Expected to slide cleanly past convex corner, x=${x}`);
});

test('Concave corner stops without oscillation and reverses immediately on next step', () => {
  const world = new CollisionWorld([
    { id: 'wall_n', type: 'box', x: 0, z: -2.0, halfX: 4, halfZ: 0.25, yaw: 0 },
    { id: 'wall_e', type: 'box', x: 2.0, z: 0, halfX: 0.25, halfZ: 4, yaw: 0 },
  ]);
  const dt = 1 / 120;
  let x = 0.8;
  let z = -0.8;
  const history = [];

  for (let i = 0; i < 80; i++) {
    const res = resolveHorizontalMove({ x, z, dx: 4.0 * dt, dz: -4.0 * dt, vx: 4.0, vz: -4.0, world, radius: R });
    x = res.x;
    z = res.z;
    assert.ok(res.minClearance >= -0.003);
    if (i > 55) history.push([x, z]);
  }

  // Should be settled without oscillation
  const first = history[0];
  const last = history[history.length - 1];
  assert.ok(Math.hypot(last[0] - first[0], last[1] - first[1]) < 0.005, 'Concave corner must settle without oscillation');

  // Reverse immediately on the very next simulation step
  const rev = resolveHorizontalMove({ x, z, dx: -3.5 * dt, dz: 3.5 * dt, vx: -3.5, vz: 3.5, world, radius: R });
  assert.ok(rev.x < x - 0.01 && rev.z > z + 0.01, 'Must reverse out of concave corner on next step');
});

test('Rounded fence endpoints and adjacent fence seams have no snagging or jitter', () => {
  const world = new CollisionWorld([
    { id: 'fence_a', type: 'segment', ax: -2, az: 0, bx: 0, bz: 0, radius: 0.15 },
    { id: 'fence_b', type: 'segment', ax: 0, az: 0, bx: 2, bz: 0, radius: 0.15 },
  ]);
  const dt = 1 / 120;
  let x = -2.8;
  let z = 0.72;
  for (let i = 0; i < 200; i++) {
    const res = resolveHorizontalMove({ x, z, dx: 4.0 * dt, dz: -0.6 * dt, vx: 4.0, vz: -0.6, world, radius: R });
    const jumpDist = Math.hypot(res.x - x, res.z - z);
    assert.ok(jumpDist < 0.08, `No launch/teleport expected across fence seam, step=${jumpDist}`);
    assert.ok(res.minClearance >= -0.003);
    x = res.x;
    z = res.z;
  }
  assert.ok(x > 2.4, `Should pass both fence segments smoothly, x=${x}`);
});

test('1.40m corridor is traversable and 1.00m corridor blocks entry', () => {
  const dt = 1 / 120;
  const testCorridor = (width) => {
    const halfGap = width * 0.5;
    const world = new CollisionWorld([
      { id: 'left_wall', type: 'box', x: -(halfGap + 0.5), z: 0, halfX: 0.5, halfZ: 2.0, yaw: 0 },
      { id: 'right_wall', type: 'box', x: +(halfGap + 0.5), z: 0, halfX: 0.5, halfZ: 2.0, yaw: 0 },
    ]);
    let x = 0;
    let z = 3.0;
    for (let i = 0; i < 240; i++) {
      const res = resolveHorizontalMove({ x, z, dx: 0, dz: -4.5 * dt, vx: 0, vz: -4.5, world, radius: R });
      x = res.x;
      z = res.z;
    }
    return z;
  };

  assert.ok(testCorridor(1.40) < -2.2, '1.40m corridor must be reliably traversable');
  // Front rounded corners at x=±0.50, z=2.00 stop a R=0.54 circle at z = 2.0 + sqrt(0.54^2 - 0.50^2) ≈ 2.204m
  const blockedZ = testCorridor(1.00);
  assert.ok(blockedZ >= 2.18, `1.00m corridor must block player (diameter 1.08m), stopped at z=${blockedZ.toFixed(3)}`);
});

test('Initial overlap inside two obstacles resolves cleanly via MTV', () => {
  const world = new CollisionWorld([
    { id: 'c1', type: 'circle', x: -0.2, z: 0, r: 0.8 },
    { id: 'c2', type: 'circle', x: 0.2, z: 0, r: 0.8 },
  ]);
  const res = resolveHorizontalMove({ x: 0, z: 0.1, dx: 0, dz: 0, world, radius: R });
  assert.equal(res.hadInitialPenetration, true);
  assert.equal(res.stillPenetrating, false);
  assert.ok(res.minClearance >= -0.003, `Expected clean MTV separation, clearance=${res.minClearance}`);
});

test('Flight vertical clearance passes over eligible low object but remains blocked by cottage wall', () => {
  const world = new CollisionWorld([
    { id: 'low_fence', type: 'box', x: 0, z: 0, halfX: 2.0, halfZ: 0.2, yaw: 0, minY: 0, maxY: 0.85, blocksFlight: false },
    { id: 'cottage', type: 'circle', x: 0, z: -4.0, r: 2.0, minY: 0, maxY: 5.0, blocksFlight: true },
  ]);
  const dt = 1 / 120;

  // Grounded at y=0 -> blocked by low fence
  let zGround = 1.2;
  for (let i = 0; i < 60; i++) {
    const res = resolveHorizontalMove({ x: 0, z: zGround, dx: 0, dz: -4.0 * dt, world, radius: R, footY: 0, isFlying: false });
    zGround = res.z;
  }
  assert.ok(zGround > 0.7, `Grounded player must be blocked by low fence, z=${zGround}`);

  // Flying at y=1.05 (> 0.85 + 0.05) -> clears low fence, then stops at cottage wall!
  let zFly = 1.2;
  for (let i = 0; i < 200; i++) {
    const res = resolveHorizontalMove({ x: 0, z: zFly, dx: 0, dz: -6.4 * dt, world, radius: R, footY: 1.05, isFlying: true });
    zFly = res.z;
  }
  assert.ok(zFly < -0.5, `Flying player must clear low fence, z=${zFly}`);
  assert.ok(zFly > -1.55, `Flying player must still be blocked by cottage wall, z=${zFly}`);
});

test('Rapid movement at maximum speed never tunnels through thin walls', () => {
  const world = new CollisionWorld([
    { id: 'thin_rail', type: 'segment', ax: -4, az: 0, bx: 4, bz: 0, radius: 0.08 },
  ]);
  // Large single displacement attempting to cross thin_rail from z=+1.5 to z=-1.5
  const res = resolveHorizontalMove({ x: 0, z: 1.5, dx: 0, dz: -3.0, vx: 0, vz: -12, world, radius: R });
  assert.ok(res.z >= 0.08 + R - 0.005, `Must never tunnel across thin segment, z=${res.z}`);
  assert.ok(res.minClearance >= -0.003);
});
