#!/usr/bin/env node
/**
 * Content Registry & Spatial World Validator CLI (`npm run test:validate`).
 * Validates core content + enabled feature packs AND disabled-pack integrity,
 * including Named Expansion Plots, sizing modes, districts, and 0.20m spatial walkability BFS!
 */
import { ContentRegistry } from '../Game/core/registry.js';
import { FeatureManager } from '../Game/core/features.js';
import { PlotManager } from '../Game/core/plots.js';
import { getSharedIslandTerrain } from '../Game/core/terrain.js';
import { validateRegistry, validateWorldSpatially } from '../Game/core/validator.js';
import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { QUESTS } from '../Game/content/quests.js';
import { ALL_AREA_MANIFESTS, AREA_MANIFESTS } from '../Game/content/areas_manifest.js';
import { buildIslandCoreColliders } from '../Game/content/world_layout.js';
import {
  createTropicalMusicBoxPack,
  TROPICAL_MUSIC_BOX_PACK_ID,
} from '../Game/content/packs/tropical_music_box.js';

function runValidationPass({ enableSamplePack = true } = {}) {
  const registry = new ContentRegistry();
  registry.registerItems(ITEMS);
  registry.registerNpcs(NPCS);
  registry.registerQuests(QUESTS);
  ALL_AREA_MANIFESTS.forEach((a) => registry.registerArea(a));
  registry.registerActivity({ id: 'star_catch', title: 'Cloud Star Catch' });

  const areaHooks = [];
  const features = new FeatureManager({
    urlOverrides: new Map([[TROPICAL_MUSIC_BOX_PACK_ID, enableSamplePack]]),
  });
  features.registerPack(createTropicalMusicBoxPack());
  features.applyEnabledPacks({ registry, areaHooks });

  const regReport = validateRegistry(registry);

  // Run spatial validation on the unified Cloudberry Island, mounting active areaHooks via PlotManager!
  const terrain = getSharedIslandTerrain();
  const coreColliders = buildIslandCoreColliders(terrain);
  const extraColliders = [];
  const plotManager = new PlotManager(AREA_MANIFESTS.cloudberry_cove.plots, {
    getGroundHeight: (x, z) => terrain.getGroundHeight(x, z),
    addCollider: (c) => extraColliders.push(c),
    removeCollider: (c) => {
      const idx = extraColliders.indexOf(c);
      if (idx !== -1) extraColliders.splice(idx, 1);
    },
  });

  const hookErrors = [];
  for (const hook of areaHooks) {
    if (hook.areaId !== 'cloudberry_cove') continue;
    try {
      hook.mount({
        areaId: 'cloudberry_cove',
        areaManager: plotManager,
        events: { emit() {} },
      });
    } catch (err) {
      hookErrors.push(`[hook:${hook.packId || 'unknown'}] ${err.message}`);
    }
  }

  const spatialReport = validateWorldSpatially({
    areaManifest: AREA_MANIFESTS.cloudberry_cove,
    terrain,
    coreColliders,
    extraColliders,
    npcs: registry.getAllNpcs(),
  });

  const errors = [...regReport.errors, ...hookErrors, ...spatialReport.errors];
  return {
    ok: errors.length === 0,
    errors,
    warnings: regReport.warnings,
    summary: {
      ...regReport.summary,
      reachableCells: spatialReport.reachableCells,
      activePlotClaims: plotManager.listPlots().filter((p) => p.isClaimed).length,
    },
  };
}

const fullResult = runValidationPass({ enableSamplePack: true });
const coreOnlyResult = runValidationPass({ enableSamplePack: false });

console.log('=== Content & Spatial Validation (All Packs Enabled) ===');
console.log('Summary:', JSON.stringify(fullResult.summary));
if (fullResult.warnings.length) {
  console.log('Warnings:\n  ' + fullResult.warnings.join('\n  '));
}
if (!fullResult.ok) {
  console.error('ERRORS:\n  ' + fullResult.errors.join('\n  '));
  process.exit(1);
}

console.log('\n=== Content & Spatial Validation (Sample Pack Disabled) ===');
console.log('Summary:', JSON.stringify(coreOnlyResult.summary));
if (!coreOnlyResult.ok) {
  console.error('ERRORS:\n  ' + coreOnlyResult.errors.join('\n  '));
  process.exit(1);
}

console.log('\nOK: All content registries, Named Expansion Plots, and 0.20m spatial walkability checks are valid.');
