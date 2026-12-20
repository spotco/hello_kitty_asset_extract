/**
 * Pure-JS Named Expansion Plot Manager & Validation (zero Three.js / DOM dependencies).
 * Implements WORLD_AND_GAME_DESIGN.md Sections 2.7 and 5.4.
 */
import { signedDistanceToCollider, normalizeCollider } from './collision.js';

export const VALID_GROUND_RULES = new Set(['terrain', 'surface', 'fixed']);

/**
 * Transform local plot coordinates (localX, localZ) into world (x, z) using plot origin & facingYaw.
 * Local +Z is the plot's facing direction.
 */
export function plotLocalToWorld(plot, localX = 0, localZ = 0) {
  const yaw = Number(plot.facingYaw || 0);
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  return {
    x: plot.x + localX * cosYaw + localZ * sinYaw,
    z: plot.z - localX * sinYaw + localZ * cosYaw,
  };
}

/**
 * Compute world-space approach anchor point in front of a plot (along its facing +Z axis).
 */
export function getPlotApproachPoint(plot) {
  const dist = Number(plot.clearance?.interactionDistance ?? (plot.radius + 0.5));
  return plotLocalToWorld(plot, 0, dist);
}

/**
 * Validate a single plot definition's schema fields.
 */
export function validatePlotDefinition(plot) {
  const errors = [];
  if (!plot || typeof plot !== 'object') {
    return ['Plot definition must be an object.'];
  }
  if (!plot.plotId || typeof plot.plotId !== 'string') {
    errors.push('Plot missing string plotId.');
  }
  if (!plot.districtId || typeof plot.districtId !== 'string') {
    errors.push(`[plot:${plot.plotId}] Missing districtId.`);
  }
  if (!Number.isFinite(plot.x) || !Number.isFinite(plot.z)) {
    errors.push(`[plot:${plot.plotId}] Invalid x/z coordinates.`);
  }
  if (!Number.isFinite(plot.radius) || plot.radius <= 0) {
    errors.push(`[plot:${plot.plotId}] radius must be a positive number.`);
  }
  const rule = plot.ground?.rule || 'terrain';
  if (!VALID_GROUND_RULES.has(rule)) {
    errors.push(`[plot:${plot.plotId}] Unsupported ground rule '${rule}'.`);
  }
  const outerMargin = Number(plot.clearance?.outerMargin ?? 0.6);
  if (!Number.isFinite(outerMargin) || outerMargin < 0) {
    errors.push(`[plot:${plot.plotId}] Invalid clearance.outerMargin.`);
  }
  return errors;
}

/**
 * PlotManager — manages declarative expansion plots for an active Area.
 * Bridges pure-JS validation with runtime hooks (placeProp, addCollider, addInteractable, dispose).
 */
export class PlotManager {
  constructor(plotDefs = [], runtimeHooks = {}) {
    this._plots = new Map();
    this._claims = new Map(); // plotId -> { ownerId, handle, spec, resources }
    this._hooks = runtimeHooks; // { getGroundHeight, placeProp, addCollider, addInteractable, removeProp, removeCollider, removeInteractable }

    for (const def of plotDefs) {
      this.registerPlot(def);
    }
  }

  registerPlot(def) {
    const errs = validatePlotDefinition(def);
    if (errs.length) {
      throw new Error(errs.join(' '));
    }
    if (this._plots.has(def.plotId)) {
      throw new Error(`Duplicate plotId '${def.plotId}'`);
    }
    this._plots.set(def.plotId, {
      ...def,
      facingYaw: Number(def.facingYaw || 0),
      tags: Array.isArray(def.tags) ? def.tags.slice() : [],
      ground: {
        rule: 'terrain',
        offset: 0,
        maxSlopeDeg: 3,
        maxHeightDelta: 0.06,
        ...(def.ground || {}),
      },
      clearance: {
        outerMargin: 0.6,
        maxHeight: 3.0,
        approachWidth: 1.8,
        approachDepth: 2.2,
        interactionDistance: (def.radius || 1.5) + 0.4,
        ...(def.clearance || {}),
      },
      reserved: def.reserved ? { ...def.reserved } : null,
    });
    return this;
  }

  getPlot(plotId) {
    const def = this._plots.get(plotId);
    if (!def) return null;
    const active = this._claims.get(plotId);
    return {
      ...def,
      claimedBy: active ? active.ownerId : null,
      isClaimed: Boolean(active),
    };
  }

  listPlots({ districtId = null, tags = null, onlyAvailable = false } = {}) {
    const out = [];
    for (const def of this._plots.values()) {
      if (districtId && def.districtId !== districtId) continue;
      if (Array.isArray(tags) && tags.length > 0) {
        const hasAll = tags.every((t) => def.tags.includes(t));
        if (!hasAll) continue;
      }
      const active = this._claims.get(def.plotId);
      if (onlyAvailable && active) continue;
      out.push({
        ...def,
        claimedBy: active ? active.ownerId : null,
        isClaimed: Boolean(active),
      });
    }
    return out;
  }

  /**
   * Claim a named plot and receive a scoped placement handle.
   * Enforces reservation ownership, single active owner, idempotent re-claim,
   * tag compatibility, footprint radius, and maxHeight invariants.
   */
  claimPlot({ plotId, ownerId, footprintRadius = 0, height = 0, tags = [] } = {}) {
    if (!plotId || !this._plots.has(plotId)) {
      throw new Error(`Plot claim failed: unknown plotId '${plotId}'.`);
    }
    if (!ownerId || typeof ownerId !== 'string') {
      throw new Error(`Plot claim failed for '${plotId}': ownerId is required.`);
    }

    const def = this._plots.get(plotId);

    // Reservation check
    if (def.reserved && def.reserved.owner && def.reserved.owner !== ownerId) {
      throw new Error(
        `Plot claim rejected: '${plotId}' is reserved for '${def.reserved.owner}' (requested by '${ownerId}').`,
      );
    }

    // Active ownership / idempotent re-claim check
    const existing = this._claims.get(plotId);
    if (existing) {
      if (existing.ownerId === ownerId) {
        return existing.handle;
      }
      throw new Error(
        `Plot claim conflict: '${plotId}' is already claimed by '${existing.ownerId}' (requested by '${ownerId}').`,
      );
    }

    // Geometry footprint & height checks
    const fp = Number(footprintRadius);
    const ht = Number(height);
    if (!Number.isFinite(fp) || fp < 0 || fp > def.radius + 1e-6) {
      throw new Error(
        `Plot claim rejected for '${plotId}': footprintRadius (${fp}m) exceeds usable plot radius (${def.radius}m).`,
      );
    }
    const maxH = def.clearance?.maxHeight ?? Infinity;
    if (!Number.isFinite(ht) || ht < 0 || ht > maxH + 1e-6) {
      throw new Error(
        `Plot claim rejected for '${plotId}': height (${ht}m) exceeds clearance.maxHeight (${maxH}m).`,
      );
    }

    // Tag compatibility check (if claim specifies required tags, plot must match at least all requested tags)
    if (Array.isArray(tags) && tags.length > 0) {
      const missing = tags.filter((t) => !def.tags.includes(t));
      if (missing.length > 0) {
        throw new Error(
          `Plot claim rejected for '${plotId}': missing required tag(s) [${missing.join(', ')}].`,
        );
      }
    }

    const ownedProps = [];
    const ownedColliders = [];
    const ownedInteractables = [];
    const ownedCleanups = [];
    let disposed = false;

    const assertLive = () => {
      if (disposed) {
        throw new Error(`Cannot operate on disposed plot handle '${plotId}' (owner '${ownerId}').`);
      }
    };

    const hooks = this._hooks;
    const claimsMap = this._claims;

    const resolveGroundY = (wx, wz) => {
      const rule = def.ground?.rule || 'terrain';
      const offset = Number(def.ground?.offset || 0);
      if (rule === 'fixed' && Number.isFinite(def.ground?.y)) {
        return def.ground.y + offset;
      }
      if (typeof hooks.getGroundHeight === 'function') {
        const h = hooks.getGroundHeight(wx, wz);
        if (h !== null && Number.isFinite(h)) return h + offset;
      }
      return (def.targetY ?? 0) + offset;
    };

    const originY = resolveGroundY(def.x, def.z);

    const validateLocalBounds = (localX, localZ, objRadius = 0, label = 'object') => {
      const dist = Math.hypot(localX, localZ) + Math.max(0, objRadius);
      if (dist > def.radius + 1e-5) {
        throw new Error(
          `Plot '${plotId}' bounds violation: ${label} at (${localX}, ${localZ}) with radius ${objRadius}m extends to ${dist.toFixed(3)}m > plot radius ${def.radius}m.`,
        );
      }
    };

    const handle = {
      plotId,
      districtId: def.districtId,
      ownerId,
      origin: Object.freeze({ x: def.x, y: originY, z: def.z }),
      facingYaw: def.facingYaw,
      radius: def.radius,

      toWorld(localX = 0, localZ = 0) {
        return plotLocalToWorld(def, localX, localZ);
      },

      groundAt(localX = 0, localZ = 0) {
        const w = plotLocalToWorld(def, localX, localZ);
        return resolveGroundY(w.x, w.z);
      },

      placeProp(spec) {
        assertLive();
        const lx = Number(spec.localX || 0);
        const lz = Number(spec.localZ || 0);
        const r = Number(spec.footprintRadius ?? 0);
        validateLocalBounds(lx, lz, r, `prop '${spec.slug}'`);

        const w = plotLocalToWorld(def, lx, lz);
        const gy = resolveGroundY(w.x, w.z) + Number(spec.yOffset || 0);
        const yaw = def.facingYaw + Number(spec.localYaw || 0);
        const record = { ...spec, worldX: w.x, worldY: gy, worldZ: w.z, worldYaw: yaw, ownerId, plotId };
        ownedProps.push(record);

        if (typeof hooks.placeProp === 'function') {
          return hooks.placeProp(record, () => disposed);
        }
        return Promise.resolve(record);
      },

      addCollider(spec) {
        assertLive();
        const type = spec.type || 'circle';
        const lx = Number(spec.localX || 0);
        const lz = Number(spec.localZ || 0);
        let objRadius = 0;
        let worldCol;

        if (type === 'circle') {
          const r = Number(spec.r ?? spec.radius ?? 0.35);
          objRadius = r;
          validateLocalBounds(lx, lz, objRadius, 'circle collider');
          const w = plotLocalToWorld(def, lx, lz);
          const gy = resolveGroundY(w.x, w.z);
          worldCol = {
            id: spec.id || `${plotId}_${ownerId}_col_${ownedColliders.length}`,
            type: 'circle',
            x: w.x,
            z: w.z,
            r,
            minY: spec.minY ?? gy,
            maxY: spec.maxY ?? (spec.height != null ? gy + spec.height : Infinity),
            blocksFlight: spec.blocksFlight !== undefined ? Boolean(spec.blocksFlight) : false,
            ownerId,
            enabled: true,
          };
        } else if (type === 'box') {
          const halfX = Number(spec.halfX || 0.4);
          const halfZ = Number(spec.halfZ || 0.4);
          objRadius = Math.hypot(halfX, halfZ);
          validateLocalBounds(lx, lz, objRadius, 'box collider');
          const w = plotLocalToWorld(def, lx, lz);
          const gy = resolveGroundY(w.x, w.z);
          worldCol = {
            id: spec.id || `${plotId}_${ownerId}_col_${ownedColliders.length}`,
            type: 'box',
            x: w.x,
            z: w.z,
            halfX,
            halfZ,
            yaw: def.facingYaw + Number(spec.localYaw || 0),
            minY: spec.minY ?? gy,
            maxY: spec.maxY ?? (spec.height != null ? gy + spec.height : Infinity),
            blocksFlight: spec.blocksFlight !== undefined ? Boolean(spec.blocksFlight) : false,
            ownerId,
            enabled: true,
          };
        } else if (type === 'segment') {
          const ax = Number(spec.localAx || 0);
          const az = Number(spec.localAz || 0);
          const bx = Number(spec.localBx || 0);
          const bz = Number(spec.localBz || 0);
          const radius = Number(spec.radius || 0.15);
          validateLocalBounds(ax, az, radius, 'segment start');
          validateLocalBounds(bx, bz, radius, 'segment end');
          const wa = plotLocalToWorld(def, ax, az);
          const wb = plotLocalToWorld(def, bx, bz);
          const gy = resolveGroundY((wa.x + wb.x) * 0.5, (wa.z + wb.z) * 0.5);
          worldCol = {
            id: spec.id || `${plotId}_${ownerId}_col_${ownedColliders.length}`,
            type: 'segment',
            ax: wa.x,
            az: wa.z,
            bx: wb.x,
            bz: wb.z,
            radius,
            minY: spec.minY ?? gy,
            maxY: spec.maxY ?? (spec.height != null ? gy + spec.height : Infinity),
            blocksFlight: spec.blocksFlight !== undefined ? Boolean(spec.blocksFlight) : false,
            ownerId,
            enabled: true,
          };
        } else {
          throw new Error(`Unsupported collider type '${type}' in plot '${plotId}'.`);
        }

        const normalized = normalizeCollider(worldCol);
        ownedColliders.push(normalized);
        if (typeof hooks.addCollider === 'function') {
          hooks.addCollider(normalized);
        }
        return normalized;
      },

      addInteractable(spec) {
        assertLive();
        const lx = Number(spec.localX || 0);
        const lz = Number(spec.localZ || 0);
        validateLocalBounds(lx, lz, 0, `interactable '${spec.id}'`);
        const w = plotLocalToWorld(def, lx, lz);
        const inter = {
          ...spec,
          x: w.x,
          z: w.z,
          radius: Number(spec.radius || 1.75),
          ownerId,
          plotId,
          enabled: true,
        };
        ownedInteractables.push(inter);
        if (typeof hooks.addInteractable === 'function') {
          hooks.addInteractable(inter);
        }
        return inter;
      },

      addCleanup(fn) {
        assertLive();
        if (typeof fn === 'function') ownedCleanups.push(fn);
      },

      dispose: () => {
        if (disposed) return false;
        disposed = true;
        for (let i = ownedCleanups.length - 1; i >= 0; i--) {
          try {
            ownedCleanups[i]();
          } catch {
            // ignore
          }
        }
        ownedCleanups.length = 0;

        for (const inter of ownedInteractables) {
          inter.enabled = false;
          if (typeof hooks.removeInteractable === 'function') {
            hooks.removeInteractable(inter);
          }
        }
        ownedInteractables.length = 0;

        for (const col of ownedColliders) {
          col.enabled = false;
          if (typeof hooks.removeCollider === 'function') {
            hooks.removeCollider(col);
          }
        }
        ownedColliders.length = 0;

        for (const prop of ownedProps) {
          if (typeof hooks.removeProp === 'function') {
            hooks.removeProp(prop);
          }
        }
        ownedProps.length = 0;

        const cur = claimsMap.get(plotId);
        if (cur && cur.ownerId === ownerId) {
          claimsMap.delete(plotId);
        }
        return true;
      },
    };

    this._claims.set(plotId, {
      ownerId,
      handle,
      spec: { footprintRadius: fp, height: ht, tags: tags.slice() },
      ownedProps,
      ownedColliders,
      ownedInteractables,
    });

    return handle;
  }

  releasePlot(plotId, ownerId = null) {
    const rec = this._claims.get(plotId);
    if (!rec) return false;
    if (ownerId && rec.ownerId !== ownerId) {
      throw new Error(`Cannot release plot '${plotId}': owned by '${rec.ownerId}', not '${ownerId}'.`);
    }
    return rec.handle.dispose();
  }

  releaseAll() {
    const ids = Array.from(this._claims.keys());
    for (const id of ids) {
      const rec = this._claims.get(id);
      if (rec) rec.handle.dispose();
    }
  }
}

/**
 * Pure-JS spatial validation for all declared plots against terrain, each other, and core colliders.
 * Enforces WORLD_AND_GAME_DESIGN.md Section 5.4 invariants.
 */
export function validatePlotsSpatially({ plots = [], coreColliders = [], terrain = null } = {}) {
  const errors = [];
  const seen = new Set();

  for (const p of plots) {
    const schemaErrs = validatePlotDefinition(p);
    errors.push(...schemaErrs);
    if (p?.plotId) {
      if (seen.has(p.plotId)) errors.push(`[plot:${p.plotId}] Duplicate plotId.`);
      seen.add(p.plotId);
    }
  }

  // Pairwise plot spacing: distance(a, b) >= ra + ma + rb + mb
  for (let i = 0; i < plots.length; i++) {
    for (let j = i + 1; j < plots.length; j++) {
      const a = plots[i];
      const b = plots[j];
      const ma = Number(a.clearance?.outerMargin ?? 0.6);
      const mb = Number(b.clearance?.outerMargin ?? 0.6);
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      const minDist = a.radius + ma + b.radius + mb;
      if (dist < minDist - 1e-4) {
        errors.push(
          `[plot:${a.plotId}] Overlaps plot '${b.plotId}' envelope (dist=${dist.toFixed(2)}m < required ${minDist.toFixed(2)}m).`,
        );
      }
    }
  }

  // Core collider exclusion: signedDistance(plotCenter, collider) >= plotRadius + outerMargin
  const normColliders = coreColliders.map((c, idx) => normalizeCollider(c, idx)).filter(Boolean);
  for (const p of plots) {
    const margin = Number(p.clearance?.outerMargin ?? 0.6);
    const reqDist = p.radius + margin;
    for (const col of normColliders) {
      if (col.enabled === false) continue;
      if (col.ownerId && p.reserved?.owner && col.ownerId === p.reserved.owner) continue;
      const sdf = signedDistanceToCollider(p.x, p.z, col);
      if (sdf < reqDist - 1e-3) {
        errors.push(
          `[plot:${p.plotId}] Core collider '${col.id}' intrudes into plot envelope (sdf=${sdf.toFixed(2)}m < ${reqDist.toFixed(2)}m).`,
        );
      }
    }

    // Terrain level pad & approach validation
    if (terrain && (p.ground?.rule || 'terrain') === 'terrain') {
      const centerY = terrain.getGroundHeight(p.x, p.z);
      if (centerY === null || !terrain.isWalkable(p.x, p.z)) {
        errors.push(`[plot:${p.plotId}] Center (${p.x}, ${p.z}) is not on walkable terrain.`);
      } else {
        const maxDelta = Number(p.ground?.maxHeightDelta ?? 0.06);
        const maxSlope = Number(p.ground?.maxSlopeDeg ?? 3);
        const minCos = Math.cos(((maxSlope + 0.5) * Math.PI) / 180);
        // Sample 8 ring points at plot radius
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          const sx = p.x + Math.cos(ang) * p.radius;
          const sz = p.z + Math.sin(ang) * p.radius;
          const sy = terrain.getGroundHeight(sx, sz);
          const sn = terrain.getGroundNormal(sx, sz);
          if (sy === null || !terrain.isWalkable(sx, sz)) {
            errors.push(`[plot:${p.plotId}] Perimeter point (${sx.toFixed(2)}, ${sz.toFixed(2)}) is not walkable.`);
          } else {
            if (Math.abs(sy - centerY) > maxDelta + 0.015) {
              errors.push(
                `[plot:${p.plotId}] Terrain height delta at perimeter (${Math.abs(sy - centerY).toFixed(3)}m) exceeds maxHeightDelta (${maxDelta}m).`,
              );
            }
            if (sn && sn.y < minCos) {
              const deg = (Math.acos(Math.min(1, sn.y)) * 180) / Math.PI;
              errors.push(
                `[plot:${p.plotId}] Terrain slope at perimeter (${deg.toFixed(1)}°) exceeds maxSlopeDeg (${maxSlope}°).`,
              );
            }
          }
        }
      }

      // Check approach point
      const ap = getPlotApproachPoint(p);
      if (!terrain.isWalkable(ap.x, ap.z)) {
        errors.push(`[plot:${p.plotId}] Approach point (${ap.x.toFixed(2)}, ${ap.z.toFixed(2)}) is not walkable.`);
      }
      for (const col of normColliders) {
        if (col.enabled === false) continue;
        if (col.ownerId && p.reserved?.owner && col.ownerId === p.reserved.owner) continue;
        const sdf = signedDistanceToCollider(ap.x, ap.z, col);
        if (sdf < 0.64) {
          errors.push(
            `[plot:${p.plotId}] Approach point (${ap.x.toFixed(2)}, ${ap.z.toFixed(2)}) blocked by collider '${col.id}' (sdf=${sdf.toFixed(2)}m).`,
          );
        }
      }
    }
  }

  return errors;
}
