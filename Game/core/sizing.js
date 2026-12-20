/**
 * Pure-JS asset sizing & normalization math (zero Three.js / DOM dependencies).
 * Shared by AssetManager, content validation, and Node unit tests.
 */

export const VALID_SIZING_MODES = new Set([
  'height',
  'width',
  'footprint',
  'maxDimension',
  'native',
  'uniform',
]);

/**
 * Canonical pickup sizing rules from WORLD_AND_GAME_DESIGN.md Section 2.6.
 */
export const CANONICAL_PICKUP_SIZING = {
  seashell: { mode: 'footprint', target: 0.475, maxHeight: 0.225 },
  sanddollar: { mode: 'footprint', target: 0.425, maxHeight: 0.20 },
  starfish: { mode: 'maxDimension', target: 0.45, flatOnGround: true },
  cinnamon_roll: { mode: 'footprint', target: 0.38, maxHeight: 0.22 },
  starpickupvisual: { mode: 'maxDimension', target: 0.44 },
  stardustpickupvisual: { mode: 'maxDimension', target: 0.26 },
  cloudberry: { mode: 'maxDimension', target: 0.38 },
};

/**
 * Validate a sizing descriptor. Returns { ok, errors }.
 */
export function validateSizing(sizing) {
  const errors = [];
  if (!sizing || typeof sizing !== 'object') {
    return { ok: false, errors: ['Sizing must be an object.'] };
  }
  if (!VALID_SIZING_MODES.has(sizing.mode)) {
    errors.push(`Unsupported sizing mode '${sizing.mode}'.`);
  }
  if (sizing.mode !== 'native') {
    if (typeof sizing.target !== 'number' || !Number.isFinite(sizing.target) || sizing.target <= 0) {
      errors.push(`Sizing mode '${sizing.mode}' requires a finite positive numeric target.`);
    }
  }
  if (sizing.maxHeight !== undefined && sizing.maxHeight !== null) {
    if (typeof sizing.maxHeight !== 'number' || !Number.isFinite(sizing.maxHeight) || sizing.maxHeight <= 0) {
      errors.push('sizing.maxHeight must be a finite positive number when specified.');
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Resolve explicit sizing object from either modern `sizing` config, canonical pickup
 * defaults, or legacy `targetHeight` / `scale` options.
 */
export function resolveSizingSpec(propSlug, options = {}) {
  if (options.sizing) {
    return options.sizing;
  }
  if (options.targetHeight != null) {
    return { mode: 'height', target: options.targetHeight };
  }
  if (propSlug && CANONICAL_PICKUP_SIZING[propSlug]) {
    return CANONICAL_PICKUP_SIZING[propSlug];
  }
  return { mode: 'native' };
}

/**
 * Compute uniform scale multiplier for a measured bounding box `{ x: width, y: height, z: depth }`.
 * Never silently clamps legitimate large correction factors (e.g., starfish ~51.43x).
 */
export function computeUniformScale(size, sizing) {
  const check = validateSizing(sizing);
  if (!check.ok) {
    throw new Error(`Invalid prop sizing: ${check.errors.join(' ')}`);
  }

  if (sizing.mode === 'native') return 1;
  if (sizing.mode === 'uniform') return sizing.target;

  const w = Number(size?.x);
  const h = Number(size?.y);
  const d = Number(size?.z);

  if (!Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(d)) {
    throw new Error('Invalid prop bounds: non-finite dimensions');
  }

  const dimensions = {
    height: h,
    width: w,
    footprint: Math.max(w, d),
    maxDimension: Math.max(w, h, d),
  };

  const basis = dimensions[sizing.mode];
  if (!Number.isFinite(basis) || basis <= 1e-6) {
    throw new Error(`Invalid prop sizing basis for mode '${sizing.mode}' (basis=${basis})`);
  }

  let scale = sizing.target / basis;

  if (sizing.maxHeight != null && h > 1e-6) {
    scale = Math.min(scale, sizing.maxHeight / h);
  }

  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(`Invalid prop scale (${scale})`);
  }

  return scale;
}

/**
 * Determine rotation needed to orient the thinnest axis vertically (+Y) for flat ground placement
 * (e.g., starfish exported standing vertically with depth = 0.001m).
 * Returns `{ axis: 'none' | 'x' | 'z', angle: number, orientedSize: { x, y, z } }`.
 */
export function computeFlatGroundOrientation(size) {
  const w = Number(size?.x) || 0;
  const h = Number(size?.y) || 0;
  const d = Number(size?.z) || 0;

  // Already flat (Y is strictly the smallest or tied-smallest dimension)
  if (h <= w + 1e-6 && h <= d + 1e-6) {
    return { axis: 'none', angle: 0, orientedSize: { x: w, y: h, z: d } };
  }
  // Z is thinnest -> rotate around X by -PI/2 so Z becomes Y
  if (d <= w) {
    return { axis: 'x', angle: -Math.PI / 2, orientedSize: { x: w, y: d, z: h } };
  }
  // X is thinnest -> rotate around Z by PI/2 so X becomes Y
  return { axis: 'z', angle: Math.PI / 2, orientedSize: { x: h, y: w, z: d } };
}
