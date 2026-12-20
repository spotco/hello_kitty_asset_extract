import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CANONICAL_PICKUP_SIZING,
  computeFlatGroundOrientation,
  computeUniformScale,
  validateSizing,
} from '../Game/core/sizing.js';
import { PlotManager, plotLocalToWorld, validatePlotsSpatially } from '../Game/core/plots.js';
import { getSharedIslandTerrain, ISLAND_DECKS, ISLAND_PATHS } from '../Game/core/terrain.js';
import { AREA_MANIFESTS } from '../Game/content/areas_manifest.js';
import {
  APPROVED_V1_PROP_SLUGS,
  ISLAND_PLOTS,
  ISLAND_SCENERY,
  ISLAND_WALKWAY_MODULES,
  buildIslandCoreColliders,
} from '../Game/content/world_layout.js';
import { ITEMS } from '../Game/content/items.js';
import { NPCS } from '../Game/content/npcs.js';
import { validateWorldSpatially } from '../Game/core/validator.js';
import { mountTropicalMusicBox } from '../Game/content/packs/tropical_music_box.js';

test('Canonical pickup scale normalization matches measured HKIA dimensions', () => {
  // Exact measured dimensions from extracted/props/index.json (WORLD_AND_GAME_DESIGN.md Section 2.6)
  const measured = {
    seashell: { x: 0.552, y: 0.126, z: 0.552 },
    sanddollar: { x: 0.614, y: 0.161, z: 0.605 },
    starfish: { x: 0.007, y: 0.007, z: 0.001 },
    cinnamon_roll: { x: 1.114, y: 0.369, z: 1.134 },
    starpickupvisual: { x: 0.746, y: 0.721, z: 0.239 },
    stardustpickupvisual: { x: 0.438, y: 0.602, z: 0.438 },
  };

  // Seashell: 1.25x enriched footprint 0.475 ± 0.005m, height ≈ 0.1084m
  const shellScale = computeUniformScale(measured.seashell, CANONICAL_PICKUP_SIZING.seashell);
  assert.ok(Math.abs(Math.max(measured.seashell.x, measured.seashell.z) * shellScale - 0.475) <= 0.005);
  assert.ok(Math.abs(measured.seashell.y * shellScale - 0.1084) <= 0.005);

  // Sanddollar: 1.25x enriched footprint 0.425 ± 0.005m
  const dollarScale = computeUniformScale(measured.sanddollar, CANONICAL_PICKUP_SIZING.sanddollar);
  assert.ok(Math.abs(Math.max(measured.sanddollar.x, measured.sanddollar.z) * dollarScale - 0.425) <= 0.005);

  // Starfish: orient flat on sand (thin 0.001 axis vertical) and scale ~64.2857x (never clamped!) -> maxDim 0.45m
  const starOrient = computeFlatGroundOrientation(measured.starfish);
  assert.equal(starOrient.axis, 'x');
  assert.equal(starOrient.orientedSize.y, 0.001);
  const starScale = computeUniformScale(starOrient.orientedSize, CANONICAL_PICKUP_SIZING.starfish);
  assert.ok(Math.abs(starScale - 64.2857) < 0.01, `Expected ~64.29x starfish scale, got ${starScale}`);
  const finalStarMax = Math.max(
    starOrient.orientedSize.x * starScale,
    starOrient.orientedSize.y * starScale,
    starOrient.orientedSize.z * starScale,
  );
  assert.ok(Math.abs(finalStarMax - 0.45) <= 0.005);

  // Cinnamon roll: footprint 0.38 ± 0.005m
  const rollScale = computeUniformScale(measured.cinnamon_roll, CANONICAL_PICKUP_SIZING.cinnamon_roll);
  assert.ok(Math.abs(Math.max(measured.cinnamon_roll.x, measured.cinnamon_roll.z) * rollScale - 0.38) <= 0.005);

  // Star & Stardust pickups
  const starPickScale = computeUniformScale(measured.starpickupvisual, CANONICAL_PICKUP_SIZING.starpickupvisual);
  assert.ok(Math.abs(Math.max(measured.starpickupvisual.x, measured.starpickupvisual.y, measured.starpickupvisual.z) * starPickScale - 0.44) <= 0.005);

  const dustScale = computeUniformScale(measured.stardustpickupvisual, CANONICAL_PICKUP_SIZING.stardustpickupvisual);
  assert.ok(Math.abs(Math.max(measured.stardustpickupvisual.x, measured.stardustpickupvisual.y, measured.stardustpickupvisual.z) * dustScale - 0.26) <= 0.005);

  // Invalid sizing configurations rejected cleanly
  assert.equal(validateSizing({ mode: 'bogus', target: 1 }).ok, false);
  assert.equal(validateSizing({ mode: 'height', target: -1 }).ok, false);
  assert.throws(() => computeUniformScale({ x: 0, y: 0, z: 0 }, { mode: 'footprint', target: 0.4 }));
});

test('Authoritative terrain queries, normals, bridge seams (0.05m intervals), and primary path grades', () => {
  const terrain = getSharedIslandTerrain();

  // Out of bounds returns explicit null
  assert.equal(terrain.getGroundHeight(999, 999), null);
  assert.equal(terrain.getGroundNormal(999, 999), null);
  assert.equal(terrain.isWalkable(999, 999), false);

  // Check unit normals and finite heights across island
  for (let x = -18; x <= 28; x += 2) {
    for (let z = -18; z <= 10; z += 2) {
      const h = terrain.getGroundHeight(x, z);
      const n = terrain.getGroundNormal(x, z);
      assert.ok(Number.isFinite(h));
      const nLen = Math.hypot(n.x, n.y, n.z);
      assert.ok(Math.abs(nLen - 1.0) <= 1e-4, `Normal not unit length at (${x},${z}): ${nLen}`);
    }
  }

  // Bridge seam continuity at 0.05m intervals across full usable width (z in [1.9, 4.1])
  const bridge = ISLAND_DECKS[0];
  for (let z = 1.9; z <= 4.1 + 1e-6; z += 0.05) {
    const westIn = terrain.getGroundHeight(bridge.minX - 0.04, z);
    const westOn = terrain.getGroundHeight(bridge.minX + 0.04, z);
    const eastOn = terrain.getGroundHeight(bridge.maxX - 0.04, z);
    const eastOut = terrain.getGroundHeight(bridge.maxX + 0.04, z);
    assert.ok(Math.abs(westIn - westOn) <= 0.03, `West bridge seam jump at z=${z.toFixed(2)}: ${westIn} vs ${westOn}`);
    assert.ok(Math.abs(eastOut - eastOn) <= 0.03, `East bridge seam jump at z=${z.toFixed(2)}: ${eastOut} vs ${eastOn}`);
  }

  // All primary path grades remain <= 15 degrees
  for (const pathDef of ISLAND_PATHS) {
    for (let i = 0; i < pathDef.points.length - 1; i++) {
      const a = pathDef.points[i];
      const b = pathDef.points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist < 0.1) continue;
      const gradeDeg = (Math.atan2(Math.abs(b.y - a.y), dist) * 180) / Math.PI;
      assert.ok(gradeDeg <= 15.0, `Path '${pathDef.id}' segment ${i} grade ${gradeDeg.toFixed(1)}° > 15°`);
    }
  }
});

test('Named Expansion Plot API enforces reservations, conflicts, bounds, transforms, and full disposal', () => {
  const terrain = getSharedIslandTerrain();
  const addedColliders = [];
  const addedInteractables = [];
  const addedProps = [];

  const pm = new PlotManager(ISLAND_PLOTS, {
    getGroundHeight: (x, z) => terrain.getGroundHeight(x, z),
    placeProp: (rec) => { addedProps.push(rec); return Promise.resolve(rec); },
    removeProp: (rec) => {
      const i = addedProps.indexOf(rec);
      if (i !== -1) addedProps.splice(i, 1);
    },
    addCollider: (c) => addedColliders.push(c),
    removeCollider: (c) => {
      const i = addedColliders.indexOf(c);
      if (i !== -1) addedColliders.splice(i, 1);
    },
    addInteractable: (inter) => addedInteractables.push(inter),
    removeInteractable: (inter) => {
      const i = addedInteractables.indexOf(inter);
      if (i !== -1) addedInteractables.splice(i, 1);
    },
  });

  // Querying & filtering plots
  assert.equal(pm.listPlots().length, 4);
  assert.equal(pm.listPlots({ districtId: 'cloudberry_cove' }).length, 1);
  assert.equal(pm.listPlots({ tags: ['music'] }).length, 2);

  // Reserved plot rejects unauthorized owner
  assert.throws(
    () => pm.claimPlot({ plotId: 'cove.music_nook', ownerId: 'pack.intruder', footprintRadius: 0.5, height: 1.0 }),
    /reserved/,
  );

  // Authorized music box mount succeeds at (3.2, 7.4) with approach (1.65, 7.4)
  const disposeMusicBox = mountTropicalMusicBox({
    areaManager: pm,
    events: { emit() {} },
  });
  assert.equal(addedProps.length, 1);
  assert.equal(addedColliders.length, 1);
  assert.equal(addedInteractables.length, 1);
  assert.equal(addedInteractables[0].id, 'tmb.music_box_shrine');
  assert.ok(Math.abs(addedProps[0].worldX - 3.2) < 1e-4 && Math.abs(addedProps[0].worldZ - 7.4) < 1e-4);

  const musicPlot = pm.getPlot('cove.music_nook');
  const approach = plotLocalToWorld(musicPlot, 0, musicPlot.clearance.interactionDistance);
  assert.ok(Math.abs(approach.x - 1.65) < 0.01 && Math.abs(approach.z - 7.4) < 0.01);

  // Idempotent re-claim by same owner succeeds
  const handleAgain = pm.claimPlot({
    plotId: 'cove.music_nook',
    ownerId: 'pack.tropical_music_box',
    footprintRadius: 0.75,
    height: 1.1,
    tags: ['music'],
  });
  assert.equal(handleAgain.plotId, 'cove.music_nook');

  // Unreserved plot conflict, footprint overflow, height overflow & out-of-bounds prop rejection
  const picnicHandle = pm.claimPlot({
    plotId: 'garden.picnic',
    ownerId: 'pack.picnic_a',
    footprintRadius: 1.5,
    height: 1.8,
    tags: ['picnic'],
  });
  assert.throws(
    () => pm.claimPlot({ plotId: 'garden.picnic', ownerId: 'pack.picnic_b', footprintRadius: 1.0, height: 1.0 }),
    /already claimed/,
  );
  assert.throws(
    () => pm.claimPlot({ plotId: 'heights.stargazer', ownerId: 'pack.huge', footprintRadius: 9.0, height: 1.0 }),
    /exceeds usable plot radius/,
  );
  assert.throws(
    () => pm.claimPlot({ plotId: 'heights.stargazer', ownerId: 'pack.tall', footprintRadius: 1.0, height: 10.0 }),
    /exceeds clearance\.maxHeight/,
  );
  assert.throws(
    () => picnicHandle.placeProp({ slug: 'meadow_bench', localX: 2.1, localZ: 0, footprintRadius: 0.5 }),
    /bounds violation/,
  );

  // Disposing music box removes ALL props, colliders, interactables, and releases claim cleanly!
  disposeMusicBox();
  assert.equal(addedProps.length, 0);
  assert.equal(addedColliders.length, 0);
  assert.equal(addedInteractables.length, 0);
  assert.equal(pm.getPlot('cove.music_nook').isClaimed, false);

  picnicHandle.dispose();
  assert.equal(pm.getPlot('garden.picnic').isClaimed, false);
});

test('Unified island layout passes full spatial grounding, plot exclusion, and approved-slug checks', () => {
  const terrain = getSharedIslandTerrain();
  const coreColliders = buildIslandCoreColliders(terrain);

  // Spatial validation passes cleanly
  const report = validateWorldSpatially({
    areaManifest: AREA_MANIFESTS.cloudberry_cove,
    terrain,
    coreColliders,
    npcs: NPCS,
  });
  assert.equal(report.ok, true, `Spatial validation errors:\n${report.errors.join('\n')}`);
  assert.equal(validatePlotsSpatially({ plots: ISLAND_PLOTS, coreColliders, terrain }).length, 0);

  // Every placed scenery prop & walkway slug is strictly verified (never l_shared_foliage_bushpalm_var1)
  const usedSlugs = new Set();
  for (const s of ISLAND_SCENERY) {
    assert.ok(APPROVED_V1_PROP_SLUGS.has(s.slug), `Unapproved scenery slug '${s.slug}'`);
    assert.notEqual(s.slug, 'l_shared_foliage_bushpalm_var1');
    usedSlugs.add(s.slug);
    const gy = terrain.getGroundHeight(s.x, s.z);
    assert.ok(gy !== null && Number.isFinite(gy), `Scenery '${s.id}' at (${s.x},${s.z}) has invalid terrain height`);
  }
  for (const w of ISLAND_WALKWAY_MODULES) {
    assert.ok(APPROVED_V1_PROP_SLUGS.has(w.slug), `Unapproved walkway slug '${w.slug}'`);
    usedSlugs.add(w.slug);
  }
  for (const it of ITEMS) {
    if (it.propSlug) {
      assert.ok(APPROVED_V1_PROP_SLUGS.has(it.propSlug), `Unapproved item slug '${it.propSlug}'`);
      usedSlugs.add(it.propSlug);
    }
  }

  // Every approved slug (except pure procedural 'cloudberry') exists in local extracted/props/index.json when present
  const propsIdxPath = path.resolve(process.cwd(), 'extracted/props/index.json');
  if (fs.existsSync(propsIdxPath)) {
    const idx = JSON.parse(fs.readFileSync(propsIdxPath, 'utf-8'));
    const extractedSlugs = new Set((idx.props || []).map((p) => p.slug));
    for (const slug of usedSlugs) {
      if (slug === 'cloudberry') continue;
      assert.ok(extractedSlugs.has(slug), `Used slug '${slug}' is missing from extracted/props/index.json`);
    }
  }

  // Every approved slug has a registered procedural fallback in prop_builders.js or tropical_music_box.js
  const propBuildersSrc = fs.readFileSync(path.resolve(process.cwd(), 'Game/world/prop_builders.js'), 'utf-8');
  const musicBoxSrc = fs.readFileSync(path.resolve(process.cwd(), 'Game/content/packs/tropical_music_box.js'), 'utf-8');
  const combinedFallbackSrc = `${propBuildersSrc}\n${musicBoxSrc}`;
  for (const slug of APPROVED_V1_PROP_SLUGS) {
    assert.ok(
      combinedFallbackSrc.includes(`'${slug}'`),
      `Missing procedural fallback registration for approved slug '${slug}'`,
    );
  }
});
