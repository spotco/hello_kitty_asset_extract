#!/usr/bin/env node
/**
 * Content Registry Validator CLI (`npm run test:validate`).
 * Validates core content + enabled feature packs AND verifies disabled-pack integrity.
 */
import { ContentRegistry } from '../Game/core/registry.js';
import { FeatureManager } from '../Game/core/features.js';
import { validateRegistry } from '../Game/core/validator.js';
import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { QUESTS } from '../Game/content/quests.js';
import { ALL_AREA_MANIFESTS } from '../Game/content/areas_manifest.js';
import { createTropicalMusicBoxPack, TROPICAL_MUSIC_BOX_PACK_ID } from '../Game/content/packs/tropical_music_box.js';
import { createLanternFestivalPack, LANTERN_FESTIVAL_PACK_ID } from '../Game/content/packs/lantern_festival.js';

function buildRegistry({ enableSamplePack = true, enableLanternFestival = true } = {}) {
  const registry = new ContentRegistry();
  registry.registerItems(ITEMS);
  registry.registerNpcs(NPCS);
  registry.registerQuests(QUESTS);
  ALL_AREA_MANIFESTS.forEach((a) => registry.registerArea(a));
  // Register pure metadata descriptor for Star Catch activity (3D build lives in activities.js)
  registry.registerActivity({ id: 'star_catch', title: 'Cloud Star Catch' });

  const features = new FeatureManager({
    urlOverrides: new Map([
      [TROPICAL_MUSIC_BOX_PACK_ID, enableSamplePack],
      [LANTERN_FESTIVAL_PACK_ID, enableLanternFestival],
    ]),
  });
  features.registerPack(createTropicalMusicBoxPack());
  features.registerPack(createLanternFestivalPack());
  features.applyEnabledPacks({ registry });
  return registry;
}

const fullResult = validateRegistry(buildRegistry({ enableSamplePack: true, enableLanternFestival: true }));
const coreOnlyResult = validateRegistry(buildRegistry({ enableSamplePack: false, enableLanternFestival: false }));

console.log('=== Content Validation (All Packs Enabled) ===');
console.log('Summary:', JSON.stringify(fullResult.summary));
if (fullResult.warnings.length) {
  console.log('Warnings:\n  ' + fullResult.warnings.join('\n  '));
}
if (!fullResult.ok) {
  console.error('ERRORS:\n  ' + fullResult.errors.join('\n  '));
  process.exit(1);
}

console.log('\n=== Content Validation (Sample Pack Disabled) ===');
console.log('Summary:', JSON.stringify(coreOnlyResult.summary));
if (!coreOnlyResult.ok) {
  console.error('ERRORS:\n  ' + coreOnlyResult.errors.join('\n  '));
  process.exit(1);
}

console.log('\nOK: All content registries and feature-toggle configurations are valid.');
