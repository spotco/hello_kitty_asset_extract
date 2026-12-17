/**
 * Content Registry Validator — detects duplicate IDs, broken cross-references,
 * invalid quest objectives/rewards, broken portal/spawn links, and unreachable areas
 * (respecting intentional `secret: true` or `gated: true` areas).
 * Pure JS: runs identically in Node CLI (`tools/validate_content.mjs`) and unit tests.
 */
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

  // 1. Validate Items
  for (const item of itemMap.values()) {
    if (!item.name) errors.push(`[item:${item.id}] Missing required 'name'.`);
    if (item.placeable && !item.propSlug) {
      warnings.push(`[item:${item.id}] Placeable item has no explicit 'propSlug' (will default to item.id).`);
    }
  }

  // 2. Validate Areas, Spawns, Forageables, and Portals
  for (const area of areaMap.values()) {
    if (!area.name) errors.push(`[area:${area.id}] Missing required 'name'.`);
    const spawns = area.spawns || {};
    if (!spawns.default) {
      errors.push(`[area:${area.id}] Missing 'spawns.default' entry.`);
    }
    const seenForage = new Set();
    for (const sp of area.forageSpawns || []) {
      if (!sp.id) errors.push(`[area:${area.id}] Forage spawn missing 'id'.`);
      else if (seenForage.has(sp.id)) errors.push(`[area:${area.id}] Duplicate forage spawn id '${sp.id}'.`);
      seenForage.add(sp.id);
      if (!itemMap.has(sp.itemId)) {
        errors.push(`[area:${area.id}] Forage spawn '${sp.id}' references unknown item '${sp.itemId}'.`);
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
    if (!areaMap.has(npc.areaId)) {
      errors.push(`[npc:${npc.id}] Placed in unknown area '${npc.areaId}'.`);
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
