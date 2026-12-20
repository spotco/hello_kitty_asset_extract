/**
 * Content Registry & Spatial World Validator — pure JS (zero Three.js / DOM dependencies).
 * Detects duplicate IDs, broken cross-references, invalid item sizing specs, invalid quest
 * objectives/rewards, broken portal/spawn/district links, plot clearance violations,
 * collider/spawn clearance issues, and verifies both portal BFS and 0.20m spatial walkability
 * reachability across the unified island.
 */
import { validateSizing } from './sizing.js';
import { validatePlotsSpatially, getPlotApproachPoint } from './plots.js';
import { CollisionWorld, DEFAULT_PLAYER_RADIUS, normalizeCollider } from './collision.js';
import { LOCOMOTION_CONFIG } from './locomotion.js';

const VALID_OBJECTIVE_TYPES = new Set(['collect', 'flag', 'place_area', 'activity_score']);

export function validateContent({
  items = [],
  npcs = [],
  quests = [],
  areas = [],
  activities = [],
  startAreaId = 'cloudberry_cove',
} = {}) {
  const errors = [];
  const warnings = [];

  const checkDuplicates = (list, kind) => {
    const map = new Map();
    for (const entry of list) {
      if (!entry || !entry.id) {
        errors.push(`[${kind}] Entry is missing required 'id'.`);
        continue;
      }
      if (map.has(entry.id)) {
        errors.push(`[${kind}] Duplicate id '${entry.id}'.`);
      } else {
        map.set(entry.id, entry);
      }
    }
    return map;
  };

  const itemMap = checkDuplicates(items, 'item');
  const npcMap = checkDuplicates(npcs, 'npc');
  const questMap = checkDuplicates(quests, 'quest');
  const areaMap = checkDuplicates(areas, 'area');
  const activityMap = checkDuplicates(activities, 'activity');

  // 1. Validate Items & Sizing specs
  for (const item of itemMap.values()) {
    if (!item.name) errors.push(`[item:${item.id}] Missing required 'name'.`);
    if (item.placeable && !item.propSlug) {
      warnings.push(`[item:${item.id}] Placeable item has no explicit 'propSlug' (will default to item.id).`);
    }
    if (item.sizing) {
      const sz = validateSizing(item.sizing);
      if (!sz.ok) {
        errors.push(`[item:${item.id}] Invalid sizing: ${sz.errors.join(' ')}`);
      }
    }
  }

  // 2. Validate Areas, Spawns, Districts, Plots, Forageables, and Portals
  const globalPlotIds = new Set();
  for (const area of areaMap.values()) {
    if (!area.name) errors.push(`[area:${area.id}] Missing required 'name'.`);
    const spawns = area.spawns || {};
    if (!spawns.default) {
      errors.push(`[area:${area.id}] Missing 'spawns.default' entry.`);
    }

    const districtIds = area.districts ? new Set(Object.keys(area.districts)) : null;

    for (const dest of area.exploreDestinations || []) {
      if (!dest.areaId || !areaMap.has(dest.areaId)) {
        errors.push(`[area:${area.id}] exploreDestination '${dest.id}' references unknown area '${dest.areaId}'.`);
      } else {
        const tArea = areaMap.get(dest.areaId);
        const spKey = dest.spawnId || 'default';
        if (!tArea.spawns || !(spKey in tArea.spawns)) {
          errors.push(`[area:${area.id}] exploreDestination '${dest.id}' targets missing spawn '${spKey}'.`);
        }
      }
      if (districtIds && dest.districtId && !districtIds.has(dest.districtId)) {
        errors.push(`[area:${area.id}] exploreDestination '${dest.id}' references unknown district '${dest.districtId}'.`);
      }
    }

    for (const plot of area.plots || []) {
      if (!plot.plotId) {
        errors.push(`[area:${area.id}] Plot missing 'plotId'.`);
        continue;
      }
      if (globalPlotIds.has(plot.plotId)) {
        errors.push(`[area:${area.id}] Duplicate global plotId '${plot.plotId}'.`);
      }
      globalPlotIds.add(plot.plotId);
      if (districtIds && !districtIds.has(plot.districtId)) {
        errors.push(`[area:${area.id}] Plot '${plot.plotId}' references unknown district '${plot.districtId}'.`);
      }
    }

    const seenForage = new Set();
    for (const sp of area.forageSpawns || []) {
      if (!sp.id) errors.push(`[area:${area.id}] Forage spawn missing 'id'.`);
      else if (seenForage.has(sp.id)) errors.push(`[area:${area.id}] Duplicate forage spawn id '${sp.id}'.`);
      seenForage.add(sp.id);
      if (!itemMap.has(sp.itemId)) {
        errors.push(`[area:${area.id}] Forage spawn '${sp.id}' references unknown item '${sp.itemId}'.`);
      }
      if (districtIds && sp.districtId && !districtIds.has(sp.districtId)) {
        errors.push(`[area:${area.id}] Forage spawn '${sp.id}' references unknown district '${sp.districtId}'.`);
      }
    }
    for (const portal of area.portals || []) {
      if (!portal.id) errors.push(`[area:${area.id}] Portal missing 'id'.`);
      const target = areaMap.get(portal.targetArea);
      if (!target) {
        errors.push(`[area:${area.id}] Portal '${portal.id}' targets unknown area '${portal.targetArea}'.`);
        continue;
      }
      const spawnKey = portal.targetSpawn || 'default';
      if (!target.spawns || !(spawnKey in target.spawns)) {
        errors.push(
          `[area:${area.id}] Portal '${portal.id}' targets missing spawn '${spawnKey}' in area '${portal.targetArea}'.`,
        );
      }
    }
  }

  // 3. Validate NPCs
  for (const npc of npcMap.values()) {
    if (!npc.name) errors.push(`[npc:${npc.id}] Missing required 'name'.`);
    const area = areaMap.get(npc.areaId);
    if (!area) {
      errors.push(`[npc:${npc.id}] Placed in unknown area '${npc.areaId}'.`);
    } else if (npc.districtId && area.districts && !(npc.districtId in area.districts)) {
      errors.push(`[npc:${npc.id}] Placed in unknown district '${npc.districtId}' of area '${npc.areaId}'.`);
    }
    for (const fav of npc.favoriteItems || []) {
      if (!itemMap.has(fav)) {
        errors.push(`[npc:${npc.id}] Favorite item '${fav}' does not exist in items registry.`);
      }
    }
    for (const qid of npc.questIds || []) {
      if (!questMap.has(qid)) {
        errors.push(`[npc:${npc.id}] References unknown quest '${qid}'.`);
      }
    }
    for (const br of npc.branches || []) {
      if (!br.label) errors.push(`[npc:${npc.id}] Dialogue branch missing 'label'.`);
      if (br.action?.type === 'start_activity' && !activityMap.has(br.action.activityId)) {
        errors.push(`[npc:${npc.id}] Dialogue branch references unknown activity '${br.action.activityId}'.`);
      }
      if (br.action?.type === 'travel') {
        const target = areaMap.get(br.action.areaId);
        if (!target) {
          errors.push(`[npc:${npc.id}] Dialogue branch travel targets unknown area '${br.action.areaId}'.`);
        } else if (br.action.spawnId && !(br.action.spawnId in (target.spawns || {}))) {
          errors.push(
            `[npc:${npc.id}] Dialogue branch travel targets missing spawn '${br.action.spawnId}' in '${br.action.areaId}'.`,
          );
        }
      }
    }
  }

  // 4. Validate Quests, Objectives & Rewards
  for (const q of questMap.values()) {
    if (!q.title) errors.push(`[quest:${q.id}] Missing required 'title'.`);
    if (q.giverNpcId && !npcMap.has(q.giverNpcId)) {
      errors.push(`[quest:${q.id}] giverNpcId '${q.giverNpcId}' does not exist.`);
    }
    if (q.requiresQuest && !questMap.has(q.requiresQuest)) {
      errors.push(`[quest:${q.id}] requiresQuest '${q.requiresQuest}' does not exist.`);
    }
    if (!Array.isArray(q.objectives) || q.objectives.length === 0) {
      errors.push(`[quest:${q.id}] Quest must define at least one objective.`);
    } else {
      const seenObj = new Set();
      for (const obj of q.objectives) {
        if (!obj.id) errors.push(`[quest:${q.id}] Objective missing 'id'.`);
        else if (seenObj.has(obj.id)) errors.push(`[quest:${q.id}] Duplicate objective id '${obj.id}'.`);
        seenObj.add(obj.id);

        if (!VALID_OBJECTIVE_TYPES.has(obj.type)) {
          errors.push(`[quest:${q.id}] Objective '${obj.id}' has unknown type '${obj.type}'.`);
          continue;
        }
        if (obj.type === 'collect') {
          if (!itemMap.has(obj.itemId)) {
            errors.push(`[quest:${q.id}] Objective '${obj.id}' references unknown item '${obj.itemId}'.`);
          }
          if (!(Number(obj.count) > 0)) {
            errors.push(`[quest:${q.id}] Objective '${obj.id}' must have count > 0.`);
          }
        } else if (obj.type === 'flag') {
          if (!obj.flag) errors.push(`[quest:${q.id}] Flag objective '${obj.id}' missing 'flag' name.`);
        } else if (obj.type === 'place_area') {
          if (!areaMap.has(obj.areaId)) {
            errors.push(`[quest:${q.id}] Objective '${obj.id}' references unknown area '${obj.areaId}'.`);
          }
        } else if (obj.type === 'activity_score') {
          if (!activityMap.has(obj.activityId)) {
            errors.push(`[quest:${q.id}] Objective '${obj.id}' references unknown activity '${obj.activityId}'.`);
          }
          if (!(Number(obj.target) > 0)) {
            errors.push(`[quest:${q.id}] Objective '${obj.id}' must have target > 0.`);
          }
        }
      }
    }

    const rewards = q.rewards || {};
    if (rewards.pearls !== undefined && (typeof rewards.pearls !== 'number' || rewards.pearls < 0)) {
      errors.push(`[quest:${q.id}] rewards.pearls must be a non-negative number.`);
    }
    for (const ri of rewards.items || []) {
      if (!itemMap.has(ri.id)) {
        errors.push(`[quest:${q.id}] Reward item '${ri.id}' does not exist.`);
      }
      if (ri.count !== undefined && !(Number(ri.count) > 0)) {
        errors.push(`[quest:${q.id}] Reward item '${ri.id}' has invalid count '${ri.count}'.`);
      }
    }
  }

  // 5. Area Reachability Graph (BFS from startAreaId across portals & NPC travel actions)
  if (areaMap.size > 0) {
    if (!areaMap.has(startAreaId)) {
      errors.push(`[world] Start area '${startAreaId}' is not registered.`);
    } else {
      const visited = new Set([startAreaId]);
      const queue = [startAreaId];
      while (queue.length > 0) {
        const curId = queue.shift();
        const area = areaMap.get(curId);
        for (const p of area?.portals || []) {
          if (areaMap.has(p.targetArea) && !visited.has(p.targetArea)) {
            visited.add(p.targetArea);
            queue.push(p.targetArea);
          }
        }
        for (const npc of npcMap.values()) {
          if (npc.areaId !== curId) continue;
          for (const br of npc.branches || []) {
            if (br.action?.type === 'travel' && areaMap.has(br.action.areaId) && !visited.has(br.action.areaId)) {
              visited.add(br.action.areaId);
              queue.push(br.action.areaId);
            }
          }
        }
      }

      for (const area of areaMap.values()) {
        if (visited.has(area.id)) continue;
        if (area.secret || area.gated) {
          warnings.push(`[area:${area.id}] Intentionally gated/secret area (not directly reachable via open portals).`);
        } else {
          errors.push(
            `[area:${area.id}] Unreachable from '${startAreaId}' via portals (add a portal or mark 'secret: true' / 'gated: true').`,
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      items: itemMap.size,
      npcs: npcMap.size,
      quests: questMap.size,
      areas: areaMap.size,
      activities: activityMap.size,
      plots: globalPlotIds.size,
    },
  };
}

export function validateRegistry(registry, options = {}) {
  return validateContent({
    items: registry.getAllItems(),
    npcs: registry.getAllNpcs(),
    quests: registry.getAllQuests(),
    areas: registry.getAllAreas(),
    activities: registry.getAllActivities(),
    ...options,
  });
}

/**
 * Spatial World Validation (Section 5.4):
 * Validates spawn clearances, NPC & portal approach clearances, plot spacing/pads/exclusions,
 * and runs a 0.20m raster flood-fill BFS from the home spawn to confirm every required landmark,
 * NPC, forageable, bridge crossing, plot approach, and northern ridge loop is reachable on foot!
 */
export function validateWorldSpatially({
  areaManifest,
  terrain,
  coreColliders = [],
  extraColliders = [],
  npcs = [],
  resolution = 0.20,
} = {}) {
  const errors = [];
  const allColliders = [
    ...coreColliders.map((c, i) => normalizeCollider(c, i)),
    ...extraColliders.map((c, i) => normalizeCollider(c, coreColliders.length + i)),
  ].filter(Boolean);

  // Include NPC personal-space colliders when checking world navigation
  const navColliders = allColliders.slice();
  for (const npc of npcs) {
    if (npc.areaId !== areaManifest.id) continue;
    const gy = terrain.getGroundHeight(npc.position[0], npc.position[1]) ?? 0;
    navColliders.push(
      normalizeCollider({
        id: `npc_nav_${npc.id}`,
        type: 'circle',
        x: npc.position[0],
        z: npc.position[1],
        r: 0.56,
        minY: gy,
        maxY: gy + 1.8,
        blocksFlight: true,
        ownerId: `npc:${npc.id}`,
      }),
    );
  }

  const navWorld = new CollisionWorld(navColliders);
  const coreWorld = new CollisionWorld(coreColliders);

  // 1. Validate plots against terrain and core colliders
  const plotErrors = validatePlotsSpatially({
    plots: areaManifest.plots || [],
    coreColliders,
    terrain,
  });
  errors.push(...plotErrors);

  // 2. Validate spawns & arrival anchors (distanceToNearestSolid >= 0.54 + 0.15 = 0.69m)
  for (const [spawnId, sp] of Object.entries(areaManifest.spawns || {})) {
    const [sx, sz] = sp;
    const gy = terrain.getGroundHeight(sx, sz);
    if (gy === null || !terrain.isWalkable(sx, sz)) {
      errors.push(`[spawn:${spawnId}] (${sx}, ${sz}) is not on walkable terrain.`);
      continue;
    }
    const cl = navWorld.minClearance(sx, sz, { radius: DEFAULT_PLAYER_RADIUS, footY: gy, isFlying: false });
    if (cl < 0.14) {
      errors.push(`[spawn:${spawnId}] (${sx}, ${sz}) too close to solid collider (extra clearance=${cl.toFixed(3)}m < 0.15m).`);
    }
  }

  // 3. Validate NPC ground anchors and approaches
  for (const npc of npcs) {
    if (npc.areaId !== areaManifest.id) continue;
    const [nx, nz] = npc.position;
    const gy = terrain.getGroundHeight(nx, nz);
    if (gy === null || !terrain.isWalkable(nx, nz)) {
      errors.push(`[npc:${npc.id}] Standing position (${nx}, ${nz}) is not walkable.`);
    }
    const [ax, az] = npc.approach || [nx, nz + 1.25];
    const agy = terrain.getGroundHeight(ax, az);
    if (agy === null || !terrain.isWalkable(ax, az)) {
      errors.push(`[npc:${npc.id}] Approach point (${ax}, ${az}) is not walkable.`);
    } else {
      const cl = coreWorld.minClearance(ax, az, { radius: DEFAULT_PLAYER_RADIUS, footY: agy, isFlying: false });
      if (cl < 0.10) {
        errors.push(`[npc:${npc.id}] Approach (${ax}, ${az}) blocked by solid collider (clearance=${cl.toFixed(3)}m).`);
      }
      const distToNpc = Math.hypot(ax - nx, az - nz);
      if (distToNpc > 2.35) {
        errors.push(`[npc:${npc.id}] Approach point is outside interaction radius (${distToNpc.toFixed(2)}m > 2.35m).`);
      }
    }
  }

  // 4. Rasterize walkable grid at 0.20m resolution & flood-fill BFS from home spawn (without corner cutting)
  const cols = Math.ceil((terrain.maxX - terrain.minX) / resolution);
  const rows = Math.ceil((terrain.maxZ - terrain.minZ) / resolution);
  const inflatedRadius = DEFAULT_PLAYER_RADIUS + 0.05;
  const passable = new Uint8Array(cols * rows);
  const heights = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    const wz = terrain.minZ + (r + 0.5) * resolution;
    for (let c = 0; c < cols; c++) {
      const wx = terrain.minX + (c + 0.5) * resolution;
      const idx = r * cols + c;
      const gy = terrain.getGroundHeight(wx, wz);
      if (gy === null || !terrain.isWalkable(wx, wz)) {
        heights[idx] = NaN;
        continue;
      }
      const cl = navWorld.minClearance(wx, wz, { radius: inflatedRadius, footY: gy, isFlying: false });
      if (cl < 0) {
        heights[idx] = NaN;
        continue;
      }
      passable[idx] = 1;
      heights[idx] = gy;
    }
  }

  const toCell = (wx, wz) => [
    Math.min(cols - 1, Math.max(0, Math.floor((wx - terrain.minX) / resolution))),
    Math.min(rows - 1, Math.max(0, Math.floor((wz - terrain.minZ) / resolution))),
  ];

  const [startX, startZ] = areaManifest.spawns.default;
  const [sc, sr] = toCell(startX, startZ);
  const visited = new Uint8Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;

  if (passable[sr * cols + sc]) {
    visited[sr * cols + sc] = 1;
    queue[tail++] = sr * cols + sc;
  } else {
    errors.push(`[spatial_bfs] Start spawn (${startX}, ${startZ}) is not passable in navigation grid.`);
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const maxStep = LOCOMOTION_CONFIG.MAX_AUTO_STEP;

  while (head < tail) {
    const cur = queue[head++];
    const cr = Math.floor(cur / cols);
    const cc = cur - cr * cols;
    const ch = heights[cur];

    for (const [dc, dr] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (visited[nIdx] || !passable[nIdx]) continue;
      const nh = heights[nIdx];
      if (Math.abs(nh - ch) > maxStep) continue;
      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }

  const isReachableNear = (wx, wz, searchRad = 0.65) => {
    const [cx, cz] = toCell(wx, wz);
    const radCells = Math.ceil(searchRad / resolution);
    for (let dr = -radCells; dr <= radCells; dr++) {
      for (let dc = -radCells; dc <= radCells; dc++) {
        const nc = cx + dc;
        const nr = cz + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        if (visited[nr * cols + nc]) return true;
      }
    }
    return false;
  };

  // Verify required reachable targets on foot (Section 5.4)
  const checkTarget = (label, x, z, rad = 0.65) => {
    if (!isReachableNear(x, z, rad)) {
      errors.push(`[spatial_bfs] Unreachable on foot from home spawn: ${label} at (${x.toFixed(2)}, ${z.toFixed(2)}).`);
    }
  };

  for (const npc of npcs) {
    if (npc.areaId !== areaManifest.id) continue;
    const [ax, az] = npc.approach || npc.position;
    checkTarget(`NPC ${npc.id} approach`, ax, az, 0.8);
  }

  for (const sp of areaManifest.forageSpawns || []) {
    checkTarget(`forage ${sp.id}`, sp.x, sp.z, 1.1);
  }

  for (const p of areaManifest.portals || []) {
    const [ax, az] = p.approach || [p.x, p.z];
    checkTarget(`portal ${p.id}`, ax, az, 0.8);
  }

  for (const [spawnId, sp] of Object.entries(areaManifest.spawns || {})) {
    checkTarget(`spawn ${spawnId}`, sp[0], sp[1], 0.6);
  }

  for (const plot of areaManifest.plots || []) {
    const ap = getPlotApproachPoint(plot);
    checkTarget(`plot ${plot.plotId} approach`, ap.x, ap.z, 0.7);
  }

  // Key route & landmark waypoints (bridge landings, star clearing, garden ascent, ridge loop)
  checkTarget('bridge west landing', 8.0, 3.0, 0.5);
  checkTarget('bridge center', 11.67, 3.0, 0.5);
  checkTarget('bridge east landing', 15.34, 3.0, 0.5);
  checkTarget('beach star_catch clearing', 22.0, 7.5, 0.6);
  checkTarget('garden sakura pond overlook', -11.0, -4.0, 0.7);
  checkTarget('heights gazebo approach', -11.0, -13.8, 0.7);
  checkTarget('northern ridge midpoint', 2.0, -12.0, 0.7);
  checkTarget('coastal descent path', 18.0, -9.0, 0.7);

  return {
    ok: errors.length === 0,
    errors,
    reachableCells: tail,
  };
}
