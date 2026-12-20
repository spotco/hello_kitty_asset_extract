#!/usr/bin/env node
/**
 * Standardized Screenshot-Based Visual Verification Harness for Cozy Island v1.
 * Captures deterministic, named screenshots across all 4 districts, atmosphere phases,
 * cottage interior, fallback mode, mobile portrait, and the 3 critique showcase PNGs
 * into gitignored `reports/screenshots/`.
 *
 * Usage:
 *   node tools/capture_screenshots.mjs --mode local --out reports/screenshots/v1_neon
 *   node tools/capture_screenshots.mjs --mode fallback --out reports/screenshots/v1_neon_fallback
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  attachErrorCollectors,
  launchHeadlessBrowser,
  startLocalServer,
  waitForGameReady,
} from './browser_helper.mjs';

function parseArgs(argv) {
  const out = {
    mode: 'local', // 'local' | 'fallback'
    outDir: null,
    compareDir: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode' && argv[i + 1]) out.mode = argv[++i];
    else if (a === '--out' && argv[i + 1]) out.outDir = argv[++i];
    else if (a === '--compare' && argv[i + 1]) out.compareDir = argv[++i];
  }
  if (!['local', 'fallback'].includes(out.mode)) {
    throw new Error(`Invalid --mode "${out.mode}". Expected "local" or "fallback".`);
  }
  if (!out.outDir) {
    out.outDir = path.join(REPO_ROOT, 'reports', 'screenshots', out.mode === 'fallback' ? 'fallback' : 'latest');
  } else if (!path.isAbsolute(out.outDir)) {
    out.outDir = path.join(REPO_ROOT, out.outDir);
  }
  if (out.compareDir && !path.isAbsolute(out.compareDir)) {
    out.compareDir = path.join(REPO_ROOT, out.compareDir);
  }
  return out;
}

async function settleFrames(page, ms = 320) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))),
  );
  if (ms > 0) await page.waitForTimeout(ms);
}

async function snap(page, outDir, name, meta, shots) {
  const filePath = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: filePath, type: 'png' });
  const buf = fs.readFileSync(filePath);
  if (buf.length < 2000) {
    throw new Error(`Screenshot ${name}.png looks empty/corrupt (${buf.length} bytes)`);
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
  const entry = {
    name,
    file: `${name}.png`,
    bytes: buf.length,
    sha256,
    ...meta,
  };
  shots.push(entry);
  console.log(`  📸 ${entry.file} (${(buf.length / 1024).toFixed(1)} KB, sha=${sha256})`);
  return entry;
}

function compareWithBaseline(currentManifest, baselineDir) {
  const basePath = path.join(baselineDir, 'manifest.json');
  if (!fs.existsSync(basePath)) {
    console.warn(`⚠️  Compare skipped: baseline manifest not found at ${basePath}`);
    return null;
  }
  const base = JSON.parse(fs.readFileSync(basePath, 'utf-8'));
  const baseMap = new Map((base.shots || []).map((s) => [s.name, s]));
  const rows = [];

  for (const shot of currentManifest.shots) {
    const prev = baseMap.get(shot.name);
    if (!prev) {
      rows.push({ name: shot.name, status: 'new' });
      continue;
    }
    const exactMatch = prev.sha256 === shot.sha256;
    const sizeDeltaPct = Number((((shot.bytes - prev.bytes) / Math.max(1, prev.bytes)) * 100).toFixed(1));
    const status = exactMatch ? 'identical' : Math.abs(sizeDeltaPct) > 25 ? 'large_delta' : 'changed';
    rows.push({ name: shot.name, status, sizeDeltaPct });
  }
  return { baselineDir, baselineMode: base.mode, currentMode: currentManifest.mode, rows };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.outDir, { recursive: true });
  const t0 = performance.now();

  const server = await startLocalServer();
  const { browser } = await launchHeadlessBrowser();
  const shots = [];
  const fallbackQs = opts.mode === 'fallback' ? '&fallback=1' : '';

  console.log(`Capturing screenshots (mode=${opts.mode}) -> ${opts.outDir}`);

  try {
    // -------------------------------------------------------------------------
    // 1. Desktop (1280x800) Unified Island Viewpoints + Critique Showcase Shots
    // -------------------------------------------------------------------------
    const dCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const dPage = await dCtx.newPage();
    const dErrs = attachErrorCollectors(dPage);
    try {
      await dPage.goto(
        `${server.baseUrl}/Game/?saveKey=shot_${opts.mode}_desktop&fresh=1&debug=1&time=day${fallbackQs}`,
        { waitUntil: 'domcontentloaded' },
      );
      await waitForGameReady(dPage);
      // Give async HKIA GLB scenery a moment to finish loading cleanly before first shot
      await settleFrames(dPage, 900);

      const moveToView = async (areaId, x, z, yaw = 0, phase = 'day', camMode = 0) => {
        await dPage.evaluate(async ({ areaId, x, z, yaw, phase, camMode }) => {
          document.getElementById('speechBubble').hidden = true;
          const dbgBtn = document.getElementById('debugToggleBtn');
          if (dbgBtn) dbgBtn.hidden = true;
          window.__GAME__.cameraRig.setMode(camMode, { instant: true });
          await window.__DEBUG__.teleport(areaId, x, z, yaw);
          window.__DEBUG__.setPhase(phase);
        }, { areaId, x, z, yaw, phase, camMode });
        await settleFrames(dPage, 350);
      };

      const gameMeta = await dPage.evaluate(() => {
        const s = window.__GAME__.getState();
        return {
          viewport: '1280x800',
          extractedPropsLoaded: s.extractedPropsLoaded,
          fallbackMode: s.fallbackMode,
        };
      });

      // Shot 1: Fresh Cloudberry Cove / Cottage arrival (Cozy mode, Day)
      await moveToView('cloudberry_cove', 0.0, 4.0, 0.0, 'day', 0);
      await snap(dPage, opts.outDir, '01_cove_overview', { ...gameMeta, district: 'cloudberry_cove' }, shots);

      // Shot 2: Blossom Garden & Sakura Pond reveal
      await moveToView('cloudberry_cove', -10.4, -1.6, -0.5, 'day', 0);
      await snap(dPage, opts.outDir, '02_blossom_garden', { ...gameMeta, district: 'blossom_garden' }, shots);

      // Shot 3: Cloudrest Heights Gazebo Overlook
      await moveToView('cloudberry_cove', -10.8, -11.8, Math.PI, 'day', 0);
      await snap(dPage, opts.outDir, '03_cloudrest_heights', { ...gameMeta, district: 'cloudrest_heights' }, shots);

      // Shot 4: Starlight Beach Bridge, Palms, NPCs & Fixed-Scale Shells/Starfish
      await moveToView('cloudberry_cove', 18.6, 4.6, 0.3, 'day', 0);
      await snap(dPage, opts.outDir, '04_starlight_beach_bridge', { ...gameMeta, district: 'starlight_beach' }, shots);

      // Shot 5: Starlight Beach Star Catch Activity (Golden Hour)
      await moveToView('cloudberry_cove', 22.0, 7.2, 0.0, 'golden', 0);
      await dPage.evaluate(() => window.__DEBUG__.startActivity('star_catch'));
      await dPage.waitForSelector('#activityHud:not([hidden])');
      await settleFrames(dPage, 400);
      await snap(dPage, opts.outDir, '05_beach_star_catch', { ...gameMeta, district: 'starlight_beach', phase: 'golden' }, shots);
      await dPage.click('#btnActivityCancel');
      await settleFrames(dPage, 150);

      // Shot 6: Music Nook plot & Tropical Music Box
      await moveToView('cloudberry_cove', 1.65, 7.4, Math.PI / 2, 'day', 1);
      await snap(dPage, opts.outDir, '06_music_nook', { ...gameMeta, district: 'cloudberry_cove', plot: 'cove.music_nook' }, shots);

      // Shot 7: Cottage Interior
      await moveToView('cottage_interior', 0.0, 1.5, 0.0, 'day', 0);
      await snap(dPage, opts.outDir, '07_cottage_interior', { ...gameMeta, area: 'cottage_interior' }, shots);

      // Shot 8: Golden Hour atmosphere across Cove & Bridge
      await moveToView('cloudberry_cove', 6.5, 4.2, 0.4, 'golden', 2);
      await snap(dPage, opts.outDir, '08_golden_hour', { ...gameMeta, phase: 'golden' }, shots);

      // Shot 9: Starlight atmosphere with glowing lanterns & cottage lights
      await moveToView('cloudberry_cove', 0.2, 4.6, 0.0, 'starlight', 0);
      await snap(dPage, opts.outDir, '09_starlight_night', { ...gameMeta, phase: 'starlight' }, shots);

      // --- 3 Dedicated Critique Showcase Shots (local mode) ---
      if (opts.mode === 'local') {
        // critique_overview.png: Wide Scenic overview showing cottage, blooming trees, garden rise, bridge & beach
        await moveToView('cloudberry_cove', 3.4, 2.2, 0.15, 'day', 2);
        await snap(dPage, opts.outDir, 'critique_overview', { ...gameMeta, showcase: 'overview' }, shots);

        // critique_scale.png: Close/Cozy scale shot showing Hello Kitty + Cinnamoroll + palms + bridge + fixed-scale shells/starfish
        await moveToView('cloudberry_cove', 21.0, 5.4, 0.0, 'day', 0);
        await snap(dPage, opts.outDir, 'critique_scale', { ...gameMeta, showcase: 'scale' }, shots);

        // critique_atmosphere.png: Starlight atmosphere with glowing warm lamp shades, cottage windows, turquoise water & bridge
        await moveToView('cloudberry_cove', 3.4, 2.2, 0.25, 'starlight', 2);
        await snap(dPage, opts.outDir, 'critique_atmosphere', { ...gameMeta, showcase: 'atmosphere' }, shots);
      }

      dErrs.assertClean(`desktop screenshots (${opts.mode})`);
    } finally {
      await dCtx.close();
    }

    // -------------------------------------------------------------------------
    // 2. Mobile Portrait Viewport (390x844, ordinary play — NO debug UI!)
    // -------------------------------------------------------------------------
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mPage = await mCtx.newPage();
    const mErrs = attachErrorCollectors(mPage);
    try {
      await mPage.goto(
        `${server.baseUrl}/Game/?saveKey=shot_${opts.mode}_mobile&fresh=1&time=day${fallbackQs}`,
        { waitUntil: 'domcontentloaded' },
      );
      await waitForGameReady(mPage);
      await mPage.evaluate(() => {
        document.getElementById('speechBubble').hidden = true;
      });
      await settleFrames(mPage, 700);

      const mobMeta = await mPage.evaluate(() => {
        const s = window.__GAME__.getState();
        return {
          viewport: '390x844@2x',
          extractedPropsLoaded: s.extractedPropsLoaded,
          fallbackMode: s.fallbackMode,
        };
      });

      await snap(mPage, opts.outDir, '10_mobile_cove', { ...mobMeta, district: 'cloudberry_cove' }, shots);
      mErrs.assertClean(`mobile screenshots (${opts.mode})`);
    } finally {
      await mCtx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }

  const manifest = {
    mode: opts.mode,
    timestamp: new Date().toISOString(),
    durationMs: Math.round(performance.now() - t0),
    shotCount: shots.length,
    shots,
  };

  if (opts.compareDir) {
    manifest.comparison = compareWithBaseline(manifest, opts.compareDir);
  }

  const manifestPath = path.join(opts.outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`\nCaptured ${shots.length} screenshots (${opts.mode} mode) in ${manifest.durationMs}ms -> ${manifestPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
