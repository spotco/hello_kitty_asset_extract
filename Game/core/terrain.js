/**
 * Pure-JS Authoritative Terrain & Surface Contract (zero Three.js / DOM dependencies).
 * Both Three.js rendering and deterministic physics / Node validation sample the EXACT
 * same triangulated heightfield and walkable deck definitions.
 */

export const MAX_WALKABLE_SLOPE_DEG = 35;
export const MAX_WALKABLE_SLOPE_COS = Math.cos((MAX_WALKABLE_SLOPE_DEG * Math.PI) / 180);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Polynomial smooth minimum (for blending organic land masses cleanly).
 */
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/**
 * Signed distance to an axis-aligned ellipse (approx Euclidean near boundary).
 */
function sdEllipse(x, z, cx, cz, rx, rz) {
  const nx = (x - cx) / rx;
  const nz = (z - cz) / rz;
  const d = Math.hypot(nx, nz);
  return (d - 1.0) * Math.min(rx, rz);
}

/**
 * Distance from point (x, z) to polyline and interpolated parameter along polyline.
 */
function closestPointOnPolyline(x, z, pts) {
  let bestDistSq = Infinity;
  let bestY = null;
  let bestWidth = 2.0;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    let t = 0;
    if (lenSq > 1e-8) {
      t = clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1);
    }
    const qx = a.x + abx * t;
    const qz = a.z + abz * t;
    const dx = x - qx;
    const dz = z - qz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestY = lerp(a.y, b.y, t);
      bestWidth = lerp(a.w ?? 2.4, b.w ?? 2.4, t);
    }
  }
  return { dist: Math.sqrt(bestDistSq), y: bestY, width: bestWidth };
}

/**
 * Authored main paths across Cloudberry Island.
 * Shared by terrain profiling, path surface classification, and canvas texture painting.
 */
export const ISLAND_PATHS = [
  {
    id: 'home_promenade',
    surface: 'path',
    points: [
      { x: 0.0, z: -2.9, y: 1.60, w: 2.6 },
      { x: 0.0, z: 1.0, y: 1.60, w: 3.4 },
      { x: 0.0, z: 4.0, y: 1.60, w: 3.2 },
      { x: 0.0, z: 6.4, y: 1.60, w: 2.4 },
    ],
  },
  {
    id: 'music_nook_spur',
    surface: 'path',
    points: [
      { x: 0.0, z: 6.0, y: 1.60, w: 2.2 },
      { x: 1.5, z: 7.2, y: 1.60, w: 2.0 },
      { x: 3.2, z: 7.4, y: 1.60, w: 2.0 },
    ],
  },
  {
    id: 'cove_to_bridge',
    surface: 'path',
    points: [
      { x: 0.0, z: 1.0, y: 1.60, w: 3.0 },
      { x: 3.6, z: 2.1, y: 1.48, w: 2.8 },
      { x: 6.0, z: 2.8, y: 1.24, w: 2.6 },
      { x: 7.8, z: 3.0, y: 1.00, w: 2.6 },
      { x: 8.3, z: 3.0, y: 1.00, w: 2.6 },
    ],
  },
  {
    id: 'bridge_to_beach',
    surface: 'sand_path',
    points: [
      { x: 15.0, z: 3.0, y: 1.00, w: 2.6 },
      { x: 15.5, z: 3.0, y: 1.00, w: 2.6 },
      { x: 17.8, z: 3.0, y: 0.72, w: 2.8 },
      { x: 20.0, z: 3.0, y: 0.56, w: 3.0 },
      { x: 22.0, z: 3.0, y: 0.55, w: 3.0 },
      { x: 26.2, z: 3.0, y: 0.56, w: 2.6 },
      { x: 28.0, z: 3.0, y: 0.62, w: 2.5 },
    ],
  },
  {
    id: 'beach_star_clearing',
    surface: 'sand_path',
    points: [
      { x: 22.0, z: 3.0, y: 0.55, w: 2.8 },
      { x: 22.0, z: 5.5, y: 0.55, w: 2.8 },
      { x: 22.0, z: 7.5, y: 0.55, w: 3.2 },
    ],
  },
  {
    id: 'beach_shell_stage_spur',
    surface: 'sand_path',
    points: [
      { x: 22.0, z: 3.0, y: 0.55, w: 2.4 },
      { x: 24.4, z: -0.2, y: 0.55, w: 2.2 },
      { x: 25.8, z: -2.4, y: 0.55, w: 2.2 },
      { x: 27.0, z: -3.0, y: 0.55, w: 2.2 },
    ],
  },
  {
    id: 'cove_to_garden',
    surface: 'path',
    points: [
      { x: 0.0, z: 1.0, y: 1.60, w: 3.0 },
      { x: -3.5, z: 2.1, y: 1.82, w: 2.7 },
      { x: -6.8, z: 2.3, y: 2.16, w: 2.5 },
      { x: -10.0, z: 2.0, y: 2.50, w: 2.5 },
    ],
  },
  {
    id: 'garden_picnic_spur',
    surface: 'path',
    points: [
      { x: -10.0, z: 2.0, y: 2.50, w: 2.2 },
      { x: -10.0, z: 4.8, y: 2.50, w: 2.2 },
      { x: -10.0, z: 7.0, y: 2.50, w: 2.4 },
    ],
  },
  {
    id: 'garden_ascent',
    surface: 'path',
    points: [
      { x: -10.0, z: 2.0, y: 2.50, w: 2.4 },
      { x: -10.4, z: -1.4, y: 2.95, w: 2.3 },
      { x: -10.2, z: -4.8, y: 3.48, w: 2.3 },
      { x: -10.6, z: -8.2, y: 4.02, w: 2.3 },
      { x: -11.0, z: -11.0, y: 4.50, w: 2.5 },
      { x: -11.0, z: -13.8, y: 4.50, w: 2.5 },
      { x: -11.0, z: -15.2, y: 4.50, w: 2.6 },
    ],
  },
  {
    id: 'ridge_loop',
    surface: 'path',
    points: [
      { x: -11.0, z: -11.0, y: 4.50, w: 2.6 },
      { x: -6.2, z: -11.8, y: 4.08, w: 2.6 },
      { x: -1.8, z: -12.1, y: 3.68, w: 2.6 },
      { x: 2.0, z: -12.0, y: 3.40, w: 2.8 },
      { x: 7.5, z: -11.5, y: 2.98, w: 2.7 },
      { x: 13.0, z: -10.4, y: 2.50, w: 2.6 },
      { x: 18.0, z: -9.0, y: 2.00, w: 2.6 },
      { x: 20.0, z: -5.2, y: 1.44, w: 2.6 },
      { x: 21.0, z: -1.4, y: 0.92, w: 2.6 },
      { x: 22.0, z: 3.0, y: 0.55, w: 2.8 },
    ],
  },
  {
    id: 'heights_stargazer_spur',
    surface: 'path',
    points: [
      { x: 2.0, z: -12.0, y: 3.40, w: 2.2 },
      { x: 2.6, z: -14.3, y: 3.40, w: 2.2 },
      { x: 3.0, z: -16.5, y: 3.40, w: 2.2 },
    ],
  },
];

/**
 * Authored flat elevation pads beneath structures, spawns, NPCs, activity clearings, and plots.
 */
export const ELEVATION_PADS = [
  // Cloudberry Cove (Home, Y = 1.60)
  { id: 'cottage', x: 0.0, z: -5.8, y: 1.60, innerR: 4.0, outerR: 6.4 },
  { id: 'home_plaza', x: 0.0, z: 1.0, y: 1.60, innerR: 4.4, outerR: 6.8 },
  { id: 'home_spawn', x: 0.0, z: 4.0, y: 1.60, innerR: 2.8, outerR: 5.0 },
  { id: 'plot_music_nook', x: 3.2, z: 7.4, y: 1.60, innerR: 2.45, outerR: 4.4 },
  { id: 'npc_pekkle', x: 4.15, z: -0.65, y: 1.60, innerR: 1.5, outerR: 2.8 },
  { id: 'npc_mymelody', x: -5.3, z: 4.9, y: 1.85, innerR: 1.3, outerR: 2.4 },

  // Blossom Garden (West orchard, Y = 2.50 -> 4.50)
  { id: 'garden_entrance', x: -10.0, z: 2.0, y: 2.50, innerR: 2.4, outerR: 4.6 },
  { id: 'plot_garden_picnic', x: -10.0, z: 7.0, y: 2.50, innerR: 3.35, outerR: 5.4 },
  { id: 'sakura_pond', x: -14.2, z: -4.0, y: 2.85, innerR: 2.6, outerR: 4.8 },

  // Cloudrest Heights (Northern overlook, Y = 4.50 -> 3.40)
  { id: 'upper_garden', x: -11.0, z: -11.0, y: 4.50, innerR: 2.6, outerR: 5.2 },
  { id: 'heights_gazebo', x: -11.0, z: -16.0, y: 4.50, innerR: 3.4, outerR: 5.8 },
  { id: 'ridge_mid', x: 2.0, z: -12.0, y: 3.40, innerR: 2.8, outerR: 5.6 },
  { id: 'plot_stargazer', x: 3.0, z: -16.5, y: 3.40, innerR: 2.6, outerR: 4.8 },
  { id: 'coastal_descent', x: 18.0, z: -9.0, y: 2.00, innerR: 2.2, outerR: 4.8 },

  // Bridge landings (kept cleanly west/east of deck edges so zero sand pokes through bridge planks!)
  { id: 'bridge_west', x: 7.2, z: 3.0, y: 1.00, innerR: 1.05, outerR: 2.4 },
  { id: 'bridge_east', x: 16.15, z: 3.0, y: 1.00, innerR: 1.05, outerR: 2.4 },

  // Starlight Beach (Eastern shore, Y = 0.55)
  { id: 'beach_center', x: 22.0, z: 3.0, y: 0.55, innerR: 3.6, outerR: 6.2 },
  { id: 'beach_star_clearing', x: 22.0, z: 7.5, y: 0.55, innerR: 4.7, outerR: 6.8 },
  { id: 'plot_shell_stage', x: 27.0, z: -3.0, y: 0.55, innerR: 2.8, outerR: 4.8 },
  { id: 'npc_hellokitty', x: 19.2, z: 1.4, y: 0.55, innerR: 1.5, outerR: 3.0 },
  { id: 'npc_pompompurin', x: 25.6, z: 2.6, y: 0.55, innerR: 1.5, outerR: 3.0 },
  { id: 'pier_landing', x: 28.6, z: 3.0, y: 0.66, innerR: 0.95, outerR: 2.1 },
];

/**
 * Walkable authored decks / bridges resolved BEFORE underlying terrain.
 */
export const ISLAND_DECKS = [
  {
    id: 'inlet_bridge',
    minX: 7.90,
    maxX: 15.44,
    minZ: 1.55,
    maxZ: 4.45,
    y: 1.00,
    surfaceType: 'wood_deck',
    districtId: 'starlight_beach',
  },
  {
    id: 'beach_pier',
    minX: 29.35,
    maxX: 33.10,
    minZ: 1.65,
    maxZ: 4.35,
    y: 0.68,
    surfaceType: 'wood_deck',
    districtId: 'starlight_beach',
  },
];

/**
 * Evaluate the continuous authored land mask SDF (negative = inside island land, positive = water).
 */
export function evalIslandCoastSdf(x, z) {
  // Smooth union of the 3 authored land masses from Section 2.3
  const westMeadow = sdEllipse(x, z, -4.0, -1.0, 14.0, 16.0);
  const northRidge = sdEllipse(x, z, 1.0, -13.0, 22.0, 8.2);
  const eastBeach = sdEllipse(x, z, 22.0, 2.0, 10.2, 14.2);

  let land = smin(westMeadow, northRidge, 3.8);
  land = smin(land, eastBeach, 3.6);

  // Subtle deterministic organic coastline ripples (keeps island silhouette painterly, not geometric)
  const wave =
    Math.sin(x * 0.21 + z * 0.14) * 0.55 +
    Math.cos(x * 0.13 - z * 0.24) * 0.42;
  land += wave * 0.65;

  // Carve the southern inlet between meadow and beach north to Z ≈ -5
  // Banks at Z = 3 lie cleanly near X = 8.0 and X = 15.34 (center X = 11.67, half-width = 3.67)
  const inletCenter = 11.67 + Math.sin(clamp((z + 5) * 0.2, -1, 2)) * 0.22;
  const inletHalfW = z > -5 ? lerp(2.15, 3.67, smoothstep(-5.5, 2.5, z)) : 2.15;
  const inletDx = Math.abs(x - inletCenter) - inletHalfW;
  const inletDz = -5.2 - z; // negative when z > -5.2 (inside inlet)
  const inletSdf = Math.max(inletDx, inletDz);

  // Subtract inlet from land using smooth max: land = max(land, -inletSdf)
  const k = 1.4;
  const h = Math.max(k - Math.abs(land - -inletSdf), 0) / k;
  land = Math.max(land, -inletSdf) + h * h * k * 0.25;

  // Keep bridge abutments and expansion plot headlands firmly dry on land
  const westBankPad = Math.hypot(x - 7.7, (z - 3.0) * 1.15) - 2.3;
  const eastBankPad = Math.hypot(x - 15.65, (z - 3.0) * 1.15) - 2.3;
  const musicNookHeadland = Math.hypot(x - 3.2, z - 7.4) - 5.2;
  const picnicHeadland = Math.hypot(x + 10.0, z - 7.0) - 6.8;
  const stargazerHeadland = Math.hypot(x - 3.0, z + 16.5) - 5.2;
  const shellStageHeadland = Math.hypot(x - 27.0, z + 3.0) - 5.4;
  land = smin(land, westBankPad, 1.0);
  land = smin(land, eastBankPad, 1.0);
  land = smin(land, musicNookHeadland, 1.4);
  land = smin(land, picnicHeadland, 1.6);
  land = smin(land, stargazerHeadland, 1.4);
  land = smin(land, shellStageHeadland, 1.4);

  return land;
}

/**
 * Evaluate the analytical target ground elevation at (x, z) before grid discretization.
 */
export function evalAnalyticalTerrainHeight(x, z) {
  const coastSdf = evalIslandCoastSdf(x, z);

  // Base regional elevation smoothly transitioning across biomes
  // West/North-West rises toward 4.5m; Home meadow sits at 1.6m; East beach sits at 0.55m
  const beachBlend = smoothstep(10.5, 19.5, x) * smoothstep(-10.5, -2.5, z);
  const northRidgeBlend = smoothstep(-5.5, -13.5, z) * smoothstep(21.0, 9.0, x);
  const westGardenBlend = smoothstep(-4.5, -11.5, x) * smoothstep(9.5, -1.5, z);
  const heightsPeak = smoothstep(-3.0, -10.5, x) * smoothstep(-6.0, -12.5, z);

  let baseH = 1.60;
  baseH = lerp(baseH, 2.55, westGardenBlend * 0.92);
  baseH = lerp(baseH, 3.40, northRidgeBlend * 0.88);
  baseH = lerp(baseH, 4.50, heightsPeak * 0.92);
  baseH = lerp(baseH, 0.55, beachBlend);

  // Gentle organic meadow undulation (suppressed on flat pads and paths)
  const undulation = (Math.sin(x * 0.26) * Math.cos(z * 0.23) + Math.sin((x + z) * 0.17) * 0.5) * 0.11;
  let h = baseH + undulation;

  // Apply authored path elevation profiles (smoothly feathered)
  let pathWTotal = 0;
  let pathHTotal = 0;
  for (const path of ISLAND_PATHS) {
    const res = closestPointOnPolyline(x, z, path.points);
    const halfW = res.width * 0.5;
    if (res.dist < halfW + 2.4) {
      const w = 1 - smoothstep(halfW * 0.65, halfW + 2.4, res.dist);
      pathWTotal += w;
      pathHTotal += res.y * w;
    }
  }
  if (pathWTotal > 1e-4) {
    const blend = clamp(pathWTotal, 0, 1);
    h = lerp(h, pathHTotal / pathWTotal, blend * 0.94);
  }

  // Apply authored flat support pads (structures, plots, spawns, NPCs, bridge landings)
  let padWTotal = 0;
  let padHTotal = 0;
  let padMaxW = 0;
  for (const pad of ELEVATION_PADS) {
    const d = Math.hypot(x - pad.x, z - pad.z);
    if (d < pad.outerR) {
      const w = 1 - smoothstep(pad.innerR, pad.outerR, d);
      padWTotal += w;
      padHTotal += pad.y * w;
      if (w > padMaxW) padMaxW = w;
    }
  }
  if (padWTotal > 1e-4) {
    h = lerp(h, padHTotal / padWTotal, clamp(padMaxW, 0, 1));
  }

  // Shoreline & seabed falloff based on coastSdf:
  // coastSdf <= -2.6 => full inland height
  // coastSdf in [-2.6, 0.0] => gentle bank / wet sand down to Y = 0.10
  // coastSdf > 0.0 => shallow-to-deep seabed down to -1.15
  if (coastSdf > -2.6) {
    if (coastSdf <= 0.0) {
      // Smooth bank tapering toward shoreline
      // Preserve bridge abutment height at exact bank edges!
      const nearWestBridge = Math.hypot(x - 8.0, z - 3.0) < 1.8;
      const nearEastBridge = Math.hypot(x - 15.34, z - 3.0) < 1.8;
      const nearPier = Math.hypot(x - 27.9, z - 3.0) < 1.7;
      if (!nearWestBridge && !nearEastBridge && !nearPier) {
        const t = smoothstep(-2.6, 0.0, coastSdf);
        h = lerp(h, 0.08, t);
      } else {
        const t = smoothstep(-0.9, 0.45, coastSdf);
        h = lerp(h, 0.08, t);
      }
    } else {
      const t = smoothstep(0.0, 3.4, coastSdf);
      h = lerp(0.08, -1.18, t);
    }
  }

  // Ensure the inlet channel cleanly dips underwater beneath the entire bridge deck span
  // so zero sand pokes through the planks while abutments at x <= 7.95 & x >= 15.39 stay at Y = 1.00
  if (x > 8.15 && x < 15.20 && z > -4.8 && z < 11.5) {
    const midInlet = smoothstep(8.15, 9.25, x) * smoothstep(15.20, 14.10, x) * smoothstep(-4.8, -2.2, z);
    h = lerp(h, -0.82, midInlet);
  }
  // Dip eastern shoreline cleanly under the outer beach pier planks
  if (x > 29.65 && z > 0.8 && z < 5.2) {
    const pierDip = smoothstep(29.65, 30.8, x) * smoothstep(0.8, 1.8, z) * smoothstep(5.2, 4.2, z);
    h = lerp(h, -0.55, pierDip);
  }

  return h;
}

/**
 * Authoritative district classification on Cloudberry Island.
 */
export function getIslandDistrictAt(x, z) {
  if (x >= 13.2 && z > -7.8) return 'starlight_beach';
  if (z <= -9.8 && x < 16.0) return 'cloudrest_heights';
  if (x <= -7.2 && z > -9.8) return 'blossom_garden';
  return 'cloudberry_cove';
}

/**
 * Triangulated Heightfield Terrain implementing the authoritative surface contract:
 *   getGroundHeight(x, z)
 *   getGroundNormal(x, z)
 *   isWalkable(x, z)
 *   getSurfaceType(x, z)
 *   getDistrictAt(x, z)
 *   getDeckAt(x, z)
 *   buildMeshArrays() -> { positions, uvs, colors, indices, cols, rows }
 */
export class CloudberryIslandTerrain {
  constructor({
    minX = -26,
    maxX = 36,
    minZ = -24,
    maxZ = 18,
    cellSize = 0.35,
    decks = ISLAND_DECKS,
  } = {}) {
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
    this.cellSize = cellSize;
    this.decks = decks;

    this.cols = Math.round((maxX - minX) / cellSize);
    this.rows = Math.round((maxZ - minZ) / cellSize);
    this.width = this.cols * cellSize;
    this.depth = this.rows * cellSize;
    this.maxX = this.minX + this.width;
    this.maxZ = this.minZ + this.depth;

    this.vertCols = this.cols + 1;
    this.vertRows = this.rows + 1;
    this.heights = new Float32Array(this.vertCols * this.vertRows);

    for (let r = 0; r < this.vertRows; r++) {
      const z = this.minZ + r * this.cellSize;
      for (let c = 0; c < this.vertCols; c++) {
        const x = this.minX + c * this.cellSize;
        this.heights[r * this.vertCols + c] = evalAnalyticalTerrainHeight(x, z);
      }
    }
  }

  isInBounds(x, z) {
    return Number.isFinite(x) && Number.isFinite(z) && x >= this.minX && x <= this.maxX && z >= this.minZ && z <= this.maxZ;
  }

  getDeckAt(x, z) {
    for (const d of this.decks) {
      if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
        return d;
      }
    }
    return null;
  }

  _sampleHeightfieldTriangle(x, z) {
    if (!this.isInBounds(x, z)) return null;
    const fx = (x - this.minX) / this.cellSize;
    const fz = (z - this.minZ) / this.cellSize;
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor(fx)));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor(fz)));
    const u = clamp(fx - c, 0, 1);
    const v = clamp(fz - r, 0, 1);

    const vc = this.vertCols;
    const h00 = this.heights[r * vc + c];
    const h10 = this.heights[r * vc + (c + 1)];
    const h01 = this.heights[(r + 1) * vc + c];
    const h11 = this.heights[(r + 1) * vc + (c + 1)];
    const cs = this.cellSize;

    // Exact same diagonal split as buildMeshArrays():
    // Triangle A (u + v <= 1): (0,0), (0,1), (1,0)
    // Triangle B (u + v >  1): (1,0), (0,1), (1,1)
    let y;
    let dhdx;
    let dhdz;
    if (u + v <= 1.0) {
      y = h00 + u * (h10 - h00) + v * (h01 - h00);
      dhdx = (h10 - h00) / cs;
      dhdz = (h01 - h00) / cs;
    } else {
      y = h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
      dhdx = (h11 - h01) / cs;
      dhdz = (h11 - h10) / cs;
    }

    // Normal = normalize(-dhdx, 1, -dhdz)
    const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
    return {
      y,
      normal: { x: -dhdx * invLen, y: invLen, z: -dhdz * invLen },
    };
  }

  /**
   * Authoritative ground height at (x, z). Resolves walkable decks/bridges BEFORE underlying terrain.
   * Returns `null` if outside the supported world.
   */
  getGroundHeight(x, z) {
    if (!this.isInBounds(x, z)) return null;
    const deck = this.getDeckAt(x, z);
    if (deck) return deck.y;
    const sample = this._sampleHeightfieldTriangle(x, z);
    return sample ? sample.y : null;
  }

  /**
   * Authoritative unit surface normal at (x, z). Returns `{ x, y, z }` or `null` outside bounds.
   */
  getGroundNormal(x, z) {
    if (!this.isInBounds(x, z)) return null;
    const deck = this.getDeckAt(x, z);
    if (deck) return { x: 0, y: 1, z: 0 };
    const sample = this._sampleHeightfieldTriangle(x, z);
    return sample ? sample.normal : null;
  }

  /**
   * Authoritative surface classification at (x, z).
   */
  getSurfaceType(x, z) {
    if (!this.isInBounds(x, z)) return 'void';
    const deck = this.getDeckAt(x, z);
    if (deck) return deck.surfaceType || 'wood_deck';

    const sample = this._sampleHeightfieldTriangle(x, z);
    if (!sample) return 'void';
    const y = sample.y;

    if (y < 0.08) return 'water';
    if (y < 0.22) return 'wet_sand';

    // Check authored paths
    for (const p of ISLAND_PATHS) {
      const res = closestPointOnPolyline(x, z, p.points);
      if (res.dist <= res.width * 0.52) {
        return p.surface === 'sand_path' ? 'sand' : 'path';
      }
    }

    const district = getIslandDistrictAt(x, z);
    if (district === 'starlight_beach' || y < 0.78) return 'sand';
    if (district === 'cloudrest_heights' && y >= 3.2) return 'meadow_high';
    return 'grass';
  }

  /**
   * Authoritative walkability check: above water threshold and slope <= 35 deg (or on deck).
   */
  isWalkable(x, z) {
    if (!this.isInBounds(x, z)) return false;
    const deck = this.getDeckAt(x, z);
    if (deck) return true;
    const sample = this._sampleHeightfieldTriangle(x, z);
    if (!sample) return false;
    if (sample.y < 0.14) return false;
    return sample.normal.y >= MAX_WALKABLE_SLOPE_COS - 1e-4;
  }

  getDistrictAt(x, z) {
    return getIslandDistrictAt(x, z);
  }

  /**
   * Generate exact indexed triangle buffers matching `_sampleHeightfieldTriangle`.
   */
  buildMeshArrays() {
    const vCount = this.vertCols * this.vertRows;
    const positions = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const vc = this.vertCols;

    for (let r = 0; r < this.vertRows; r++) {
      const z = this.minZ + r * this.cellSize;
      const v = r / this.rows;
      for (let c = 0; c < this.vertCols; c++) {
        const x = this.minX + c * this.cellSize;
        const u = c / this.cols;
        const idx = r * vc + c;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = this.heights[idx];
        positions[idx * 3 + 2] = z;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = 1 - v;
      }
    }

    const indices = new Uint32Array(this.cols * this.rows * 6);
    let ptr = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i00 = r * vc + c;
        const i10 = r * vc + (c + 1);
        const i01 = (r + 1) * vc + c;
        const i11 = (r + 1) * vc + (c + 1);
        // Triangle A: (0,0), (0,1), (1,0) — CCW looking down (+Y normal)
        indices[ptr++] = i00;
        indices[ptr++] = i01;
        indices[ptr++] = i10;
        // Triangle B: (1,0), (0,1), (1,1) — CCW looking down (+Y normal)
        indices[ptr++] = i10;
        indices[ptr++] = i01;
        indices[ptr++] = i11;
      }
    }

    return {
      positions,
      uvs,
      indices,
      cols: this.cols,
      rows: this.rows,
      minX: this.minX,
      maxX: this.maxX,
      minZ: this.minZ,
      maxZ: this.maxZ,
      width: this.width,
      depth: this.depth,
    };
  }
}

/**
 * Authoritative flat interior room surface contract (for `cottage_interior`).
 */
export class FlatRoomTerrain {
  constructor({ halfW = 4.7, halfD = 4.2, floorY = 0, districtId = 'cottage_interior', surfaceType = 'wood_floor' } = {}) {
    this.halfW = halfW;
    this.halfD = halfD;
    this.floorY = floorY;
    this.districtId = districtId;
    this.surfaceType = surfaceType;
  }

  isInBounds(x, z) {
    return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) <= this.halfW && Math.abs(z) <= this.halfD;
  }

  getGroundHeight(x, z) {
    return this.isInBounds(x, z) ? this.floorY : null;
  }

  getGroundNormal(x, z) {
    return this.isInBounds(x, z) ? { x: 0, y: 1, z: 0 } : null;
  }

  isWalkable(x, z) {
    return this.isInBounds(x, z);
  }

  getSurfaceType(x, z) {
    return this.isInBounds(x, z) ? this.surfaceType : 'void';
  }

  getDistrictAt() {
    return this.districtId;
  }
}

// Singleton shared island terrain instance (deterministic, read-only once constructed)
let _cachedIslandTerrain = null;
export function getSharedIslandTerrain() {
  if (!_cachedIslandTerrain) {
    _cachedIslandTerrain = new CloudberryIslandTerrain();
  }
  return _cachedIslandTerrain;
}
