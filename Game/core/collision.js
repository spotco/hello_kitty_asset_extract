/**
 * Pure-JS Horizontal Collision Solver (zero Three.js / DOM dependencies).
 * Supports circle, oriented box, and rounded segment primitives with vertical bounds,
 * flight clearance policy, 4m uniform spatial grid, MTV initial penetration resolution,
 * and swept multi-iteration sliding without snagging or tunneling.
 */

export const DEFAULT_PLAYER_RADIUS = 0.54;
export const DEFAULT_PLAYER_HEIGHT = 1.40;
export const SEPARATION_MARGIN = 0.002;
export const SPATIAL_GRID_CELL_SIZE = 4.0;
export const MAX_SLIDE_ITERATIONS = 6;

let _autoIdCounter = 0;

/**
 * Normalize legacy `{ x, z, r }` and modern typed colliders into canonical shape records.
 */
export function normalizeCollider(raw, fallbackIndex = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type || 'circle';
  const id = String(raw.id || raw.uid || `col_${type}_${fallbackIndex}_${++_autoIdCounter}`);
  const base = {
    id,
    type,
    minY: raw.minY !== undefined && raw.minY !== null ? Number(raw.minY) : -Infinity,
    maxY: raw.maxY !== undefined && raw.maxY !== null ? Number(raw.maxY) : Infinity,
    blocksFlight: raw.blocksFlight !== undefined ? Boolean(raw.blocksFlight) : true,
    ownerId: raw.ownerId || null,
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
  };

  if (type === 'circle') {
    const x = Number(raw.x);
    const z = Number(raw.z);
    const r = Number(raw.r ?? raw.radius ?? 0);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(r) || r < 0) return null;
    return { ...base, x, z, r };
  }

  if (type === 'box') {
    const x = Number(raw.x);
    const z = Number(raw.z);
    const halfX = Number(raw.halfX);
    const halfZ = Number(raw.halfZ);
    const yaw = Number(raw.yaw || 0);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(halfX) ||
      !Number.isFinite(halfZ) ||
      halfX <= 0 ||
      halfZ <= 0
    ) {
      return null;
    }
    return { ...base, x, z, halfX, halfZ, yaw, cosYaw: Math.cos(yaw), sinYaw: Math.sin(yaw) };
  }

  if (type === 'segment') {
    const ax = Number(raw.ax);
    const az = Number(raw.az);
    const bx = Number(raw.bx);
    const bz = Number(raw.bz);
    const radius = Number(raw.radius ?? raw.r ?? 0.15);
    if (
      !Number.isFinite(ax) ||
      !Number.isFinite(az) ||
      !Number.isFinite(bx) ||
      !Number.isFinite(bz) ||
      !Number.isFinite(radius) ||
      radius < 0
    ) {
      return null;
    }
    return { ...base, ax, az, bx, bz, radius };
  }

  return null;
}

/**
 * Compute world-space XZ bounding box of a normalized collider.
 */
export function getColliderBounds(c) {
  if (c.type === 'circle') {
    return { minX: c.x - c.r, maxX: c.x + c.r, minZ: c.z - c.r, maxZ: c.z + c.r };
  }
  if (c.type === 'segment') {
    return {
      minX: Math.min(c.ax, c.bx) - c.radius,
      maxX: Math.max(c.ax, c.bx) + c.radius,
      minZ: Math.min(c.az, c.bz) - c.radius,
      maxZ: Math.max(c.az, c.bz) + c.radius,
    };
  }
  if (c.type === 'box') {
    const ac = Math.abs(c.cosYaw ?? Math.cos(c.yaw || 0));
    const as = Math.abs(c.sinYaw ?? Math.sin(c.yaw || 0));
    const ex = c.halfX * ac + c.halfZ * as;
    const ez = c.halfX * as + c.halfZ * ac;
    return { minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez };
  }
  return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
}

/**
 * Evaluate exact signed distance and outward unit normal from a collider surface to point (px, pz).
 * Returns `{ sdf, nx, nz }` where `sdf` is distance to collider surface (before subtracting player radius).
 */
export function evalColliderSdf(px, pz, c) {
  if (c.type === 'circle') {
    const dx = px - c.x;
    const dz = pz - c.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-8) {
      return { sdf: dist - c.r, nx: dx / dist, nz: dz / dist };
    }
    return { sdf: -c.r, nx: 1, nz: 0 };
  }

  if (c.type === 'segment') {
    const abx = c.bx - c.ax;
    const abz = c.bz - c.az;
    const abLenSq = abx * abx + abz * abz;
    let t = 0;
    if (abLenSq > 1e-10) {
      t = ((px - c.ax) * abx + (pz - c.az) * abz) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const qx = c.ax + abx * t;
    const qz = c.az + abz * t;
    const dx = px - qx;
    const dz = pz - qz;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-8) {
      return { sdf: dist - c.radius, nx: dx / dist, nz: dz / dist };
    }
    // Point lies directly on segment spine -> pick deterministic perpendicular normal
    const len = Math.sqrt(abLenSq);
    if (len > 1e-8) {
      return { sdf: -c.radius, nx: -abz / len, nz: abx / len };
    }
    return { sdf: -c.radius, nx: 1, nz: 0 };
  }

  if (c.type === 'box') {
    const cos = c.cosYaw ?? Math.cos(c.yaw || 0);
    const sin = c.sinYaw ?? Math.sin(c.yaw || 0);
    const dx = px - c.x;
    const dz = pz - c.z;
    // Transform into local box space (matching Three.js Y-rotation: wx = lx*cos + lz*sin, wz = -lx*sin + lz*cos)
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const qx = Math.abs(lx) - c.halfX;
    const qz = Math.abs(lz) - c.halfZ;

    let sdf;
    let nlx = 0;
    let nlz = 0;

    if (qx > 0 || qz > 0) {
      const ox = qx > 0 ? qx : 0;
      const oz = qz > 0 ? qz : 0;
      sdf = Math.hypot(ox, oz);
      if (sdf > 1e-8) {
        nlx = ox > 0 ? (lx >= 0 ? ox : -ox) / sdf : 0;
        nlz = oz > 0 ? (lz >= 0 ? oz : -oz) / sdf : 0;
      } else {
        nlx = Math.abs(lx) >= Math.abs(lz) ? (lx >= 0 ? 1 : -1) : 0;
        nlz = nlx === 0 ? (lz >= 0 ? 1 : -1) : 0;
      }
    } else {
      // Strictly inside box -> nearest face normal
      if (qx >= qz) {
        sdf = qx;
        nlx = lx >= 0 ? 1 : -1;
        nlz = 0;
      } else {
        sdf = qz;
        nlx = 0;
        nlz = lz >= 0 ? 1 : -1;
      }
    }

    // Rotate local normal back to world space
    const nx = nlx * cos + nlz * sin;
    const nz = -nlx * sin + nlz * cos;
    return { sdf, nx, nz };
  }

  return { sdf: Infinity, nx: 1, nz: 0 };
}

/**
 * Signed distance from a point to a collider's surface (positive outside, negative inside).
 */
export function signedDistanceToCollider(px, pz, collider) {
  const c = collider.cosYaw !== undefined || collider.type === 'circle' || collider.type === 'segment'
    ? collider
    : normalizeCollider(collider);
  if (!c) return Infinity;
  return evalColliderSdf(px, pz, c).sdf;
}

/**
 * Check whether a collider is vertically active for an actor at `footY`.
 */
export function isColliderActiveForActor(c, { footY = 0, playerHeight = DEFAULT_PLAYER_HEIGHT, isFlying = false } = {}) {
  if (!c || c.enabled === false) return false;
  if (c.blocksFlight !== false) {
    // Solid full-height or flight-blocking collider: active whenever vertical spans overlap OR flying
    if (isFlying) return true;
    return footY <= c.maxY + 0.05 && footY + playerHeight >= c.minY;
  }
  // Low / fly-over-permitted collider (`blocksFlight: false`)
  if (Number.isFinite(c.maxY) && footY > c.maxY + 0.05) {
    return false;
  }
  if (Number.isFinite(c.minY) && footY + playerHeight < c.minY) {
    return false;
  }
  return true;
}

/**
 * Uniform 4m spatial grid for fast collision broadphase.
 */
export class CollisionWorld {
  constructor(colliders = [], { cellSize = SPATIAL_GRID_CELL_SIZE } = {}) {
    this.cellSize = cellSize;
    this.colliders = [];
    this._byId = new Map();
    this._cells = new Map();
    this._dirty = false;
    if (Array.isArray(colliders)) {
      for (let i = 0; i < colliders.length; i++) {
        this.add(colliders[i], i);
      }
    }
  }

  _cellKey(cx, cz) {
    return `${cx},${cz}`;
  }

  add(rawCollider, idxHint = this.colliders.length) {
    const c = normalizeCollider(rawCollider, idxHint);
    if (!c) return null;
    this.colliders.push(c);
    this._byId.set(c.id, c);
    this._insertIntoGrid(c);
    return c;
  }

  removeById(id) {
    const idx = this.colliders.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.colliders.splice(idx, 1);
    this._byId.delete(id);
    this._rebuildGrid();
    return true;
  }

  removeByOwner(ownerId) {
    const before = this.colliders.length;
    this.colliders = this.colliders.filter((c) => c.ownerId !== ownerId);
    if (this.colliders.length !== before) {
      this._byId.clear();
      for (const c of this.colliders) this._byId.set(c.id, c);
      this._rebuildGrid();
    }
    return before - this.colliders.length;
  }

  _insertIntoGrid(c) {
    const b = getColliderBounds(c);
    const cs = this.cellSize;
    const minCx = Math.floor(b.minX / cs);
    const maxCx = Math.floor(b.maxX / cs);
    const minCz = Math.floor(b.minZ / cs);
    const maxCz = Math.floor(b.maxZ / cs);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = this._cellKey(cx, cz);
        let bucket = this._cells.get(key);
        if (!bucket) {
          bucket = [];
          this._cells.set(key, bucket);
        }
        bucket.push(c);
      }
    }
  }

  _rebuildGrid() {
    this._cells.clear();
    for (const c of this.colliders) {
      this._insertIntoGrid(c);
    }
  }

  queryAabb(minX, minZ, maxX, maxZ) {
    const cs = this.cellSize;
    const minCx = Math.floor(minX / cs);
    const maxCx = Math.floor(maxX / cs);
    const minCz = Math.floor(minZ / cs);
    const maxCz = Math.floor(maxZ / cs);
    const seen = new Set();
    const out = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this._cells.get(this._cellKey(cx, cz));
        if (!bucket) continue;
        for (const c of bucket) {
          if (!seen.has(c)) {
            seen.add(c);
            out.push(c);
          }
        }
      }
    }
    // Deterministic collider-ID ordering
    out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return out;
  }

  /**
   * Minimum signed clearance across all active colliders at (px, pz).
   */
  minClearance(px, pz, { radius = DEFAULT_PLAYER_RADIUS, footY = 0, playerHeight = DEFAULT_PLAYER_HEIGHT, isFlying = false } = {}) {
    const pad = radius + 4.0;
    const nearby = this.queryAabb(px - pad, pz - pad, px + pad, pz + pad);
    let minC = Infinity;
    for (const c of nearby) {
      if (!isColliderActiveForActor(c, { footY, playerHeight, isFlying })) continue;
      const { sdf } = evalColliderSdf(px, pz, c);
      const cl = sdf - radius;
      if (cl < minC) minC = cl;
    }
    return minC;
  }

  /**
   * Check whether a point is obstructed by any active collider (for landing / spawn safety).
   */
  isBlocked(px, pz, opts = {}) {
    return this.minClearance(px, pz, opts) < -0.003;
  }
}

/**
 * Compute earliest time-of-impact t in [0, 1] for moving point `p0` by `(dx, dz)` against
 * expanded collider `c` (expanded by `radius`). Uses exact 1-Lipschitz sphere-tracing.
 * Returns `{ t, nx, nz }` or `null` if no inward contact occurs along [0, 1].
 */
function sweepPointAgainstCollider(px, pz, dx, dz, c, radius) {
  const distTotal = Math.hypot(dx, dz);
  if (distTotal <= 1e-8) return null;
  const dirX = dx / distTotal;
  const dirZ = dz / distTotal;

  const startEval = evalColliderSdf(px, pz, c);
  const startCl = startEval.sdf - radius;

  // Already touching or slightly penetrating at start
  if (startCl <= SEPARATION_MARGIN * 0.5) {
    const inward = dirX * startEval.nx + dirZ * startEval.nz;
    if (inward < -1e-6) {
      return { t: 0, nx: startEval.nx, nz: startEval.nz };
    }
    // Moving tangent or away from surface -> no hit from this collider
    return null;
  }

  // Sphere-trace along segment (1-Lipschitz guarantees zero tunneling)
  let s = 0;
  for (let step = 0; step < 28; step++) {
    const curX = px + dirX * s;
    const curZ = pz + dirZ * s;
    const ev = evalColliderSdf(curX, curZ, c);
    const cl = ev.sdf - radius;

    if (cl <= SEPARATION_MARGIN * 0.5) {
      const inward = dirX * ev.nx + dirZ * ev.nz;
      if (inward < -1e-6) {
        const safeS = Math.max(0, s - SEPARATION_MARGIN);
        return { t: safeS / distTotal, nx: ev.nx, nz: ev.nz };
      }
      // Grazing parallel without moving inward -> step slightly forward
      s += 0.01;
      if (s >= distTotal) return null;
      continue;
    }

    const advance = Math.max(cl, 0.0005);
    if (s + advance >= distTotal) {
      // Check exact endpoint to guard numerical precision
      const endEval = evalColliderSdf(px + dx, pz + dz, c);
      if (endEval.sdf - radius < 0) {
        // Binary search exact contact in [s, distTotal]
        let lo = s;
        let hi = distTotal;
        for (let b = 0; b < 14; b++) {
          const mid = (lo + hi) * 0.5;
          const mEv = evalColliderSdf(px + dirX * mid, pz + dirZ * mid, c);
          if (mEv.sdf - radius <= SEPARATION_MARGIN * 0.5) hi = mid;
          else lo = mid;
        }
        const hitEv = evalColliderSdf(px + dirX * hi, pz + dirZ * hi, c);
        const inward = dirX * hitEv.nx + dirZ * hitEv.nz;
        if (inward < -1e-6) {
          return { t: Math.max(0, lo) / distTotal, nx: hitEv.nx, nz: hitEv.nz };
        }
      }
      return null;
    }
    s += advance;
  }

  return null;
}

/**
 * Resolve initial overlapping penetrations via iterative Minimum Translation Vector (MTV).
 */
function resolvePenetrations(x, z, nearby, { radius, footY, playerHeight, isFlying }) {
  let px = x;
  let pz = z;
  let hadPenetration = false;

  for (let pass = 0; pass < 8; pass++) {
    let deepest = 0;
    let bestNx = 0;
    let bestNz = 0;
    for (const c of nearby) {
      if (!isColliderActiveForActor(c, { footY, playerHeight, isFlying })) continue;
      const ev = evalColliderSdf(px, pz, c);
      const cl = ev.sdf - radius;
      if (cl < deepest) {
        deepest = cl;
        bestNx = ev.nx;
        bestNz = ev.nz;
      }
    }
    if (deepest >= -0.0005) break;
    hadPenetration = true;
    const push = -deepest + SEPARATION_MARGIN;
    px += bestNx * push;
    pz += bestNz * push;
  }

  return { x: px, z: pz, hadPenetration };
}

/**
 * Sweep and slide a circle actor `(x, z)` by intended displacement `(dx, dz)` through a CollisionWorld
 * (or plain array of raw colliders).
 *
 * Returns `{ x, z, vx, vz, hitCount, contacts, hadInitialPenetration, stillPenetrating }`.
 */
export function resolveHorizontalMove({
  x,
  z,
  dx,
  dz,
  vx = 0,
  vz = 0,
  world,
  radius = DEFAULT_PLAYER_RADIUS,
  footY = 0,
  playerHeight = DEFAULT_PLAYER_HEIGHT,
  isFlying = false,
  maxIterations = MAX_SLIDE_ITERATIONS,
}) {
  const cw = world instanceof CollisionWorld ? world : new CollisionWorld(Array.isArray(world) ? world : []);

  const pad = radius + Math.hypot(dx, dz) + 2.0;
  const minX = Math.min(x, x + dx) - pad;
  const maxX = Math.max(x, x + dx) + pad;
  const minZ = Math.min(z, z + dz) - pad;
  const maxZ = Math.max(z, z + dz) + pad;
  const nearby = cw.queryAabb(minX, minZ, maxX, maxZ);

  const actorOpts = { radius, footY, playerHeight, isFlying };

  // Step 7: Resolve any initial penetration via MTV before sweeping
  const initRes = resolvePenetrations(x, z, nearby, actorOpts);
  let px = initRes.x;
  let pz = initRes.z;
  let remX = dx;
  let remZ = dz;
  let outVx = vx;
  let outVz = vz;

  const contacts = [];
  const prevNormals = [];

  for (let iter = 0; iter < maxIterations; iter++) {
    const remLen = Math.hypot(remX, remZ);
    if (remLen <= 1e-6) break;

    let earliestT = 2.0;
    let hitCol = null;
    let hitNx = 0;
    let hitNz = 0;

    for (const c of nearby) {
      if (!isColliderActiveForActor(c, actorOpts)) continue;
      const hit = sweepPointAgainstCollider(px, pz, remX, remZ, c, radius);
      if (!hit) continue;
      // Deterministic tie-break by collider ID (nearby is already sorted by id)
      if (hit.t < earliestT - 1e-5) {
        earliestT = hit.t;
        hitCol = c;
        hitNx = hit.nx;
        hitNz = hit.nz;
      }
    }

    if (!hitCol || earliestT > 1.0) {
      px += remX;
      pz += remZ;
      remX = 0;
      remZ = 0;
      break;
    }

    // Advance to earliest contact (retaining separation margin)
    const advT = Math.max(0, Math.min(1, earliestT));
    px += remX * advT;
    pz += remZ * advT;

    // Tiny separation guard along normal
    const postEv = evalColliderSdf(px, pz, hitCol);
    const postCl = postEv.sdf - radius;
    if (postCl < SEPARATION_MARGIN) {
      const nudge = SEPARATION_MARGIN - postCl;
      px += postEv.nx * nudge;
      pz += postEv.nz * nudge;
    }

    contacts.push({ id: hitCol.id, nx: hitNx, nz: hitNz, t: advT });

    const leftFrac = 1 - advT;
    remX *= leftFrac;
    remZ *= leftFrac;

    // Remove inward component of remaining movement and velocity
    const dotRem = remX * hitNx + remZ * hitNz;
    if (dotRem < 0) {
      remX -= hitNx * dotRem;
      remZ -= hitNz * dotRem;
    }
    const dotVel = outVx * hitNx + outVz * hitNz;
    if (dotVel < 0) {
      outVx -= hitNx * dotVel;
      outVz -= hitNz * dotVel;
    }

    // Concave corner check: if sliding along this plane pushes back into an earlier contact plane, stop cleanly
    let trapped = false;
    for (const pn of prevNormals) {
      const cross = Math.abs(pn.nx * hitNz - pn.nz * hitNx);
      if (cross > 0.05) {
        const dotPrev = remX * pn.nx + remZ * pn.nz;
        if (dotPrev < -1e-5) {
          remX = 0;
          remZ = 0;
          outVx = 0;
          outVz = 0;
          trapped = true;
          break;
        }
      }
    }
    prevNormals.push({ nx: hitNx, nz: hitNz });
    if (trapped) break;
  }

  // Final penetration guard
  const finalGuard = resolvePenetrations(px, pz, nearby, actorOpts);
  px = finalGuard.x;
  pz = finalGuard.z;

  // Verify final minimum clearance
  let finalMinCl = Infinity;
  for (const c of nearby) {
    if (!isColliderActiveForActor(c, actorOpts)) continue;
    const cl = evalColliderSdf(px, pz, c).sdf - radius;
    if (cl < finalMinCl) finalMinCl = cl;
  }

  return {
    x: px,
    z: pz,
    vx: outVx,
    vz: outVz,
    hitCount: contacts.length,
    contacts,
    hadInitialPenetration: initRes.hadPenetration,
    stillPenetrating: finalMinCl < -0.003,
    minClearance: finalMinCl,
  };
}
