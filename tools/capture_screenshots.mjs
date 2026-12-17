#!/usr/bin/env node
/**
 * Standardized Screenshot-Based Visual Verification Harness.
 * Captures deterministic, named screenshots of representative areas, menus, activities,
 * debug tools, asset catalog, and mobile viewports into gitignored `reports/screenshots/`.
 *
 * Usage:
 *   node tools/capture_screenshots.mjs
 *   node tools/capture_screenshots.mjs --mode local --out reports/screenshots/local
 *   node tools/capture_screenshots.mjs --mode fallback --out reports/screenshots/fallback
 *   node tools/capture_screenshots.mjs --mode local --out reports/screenshots/run2 --compare reports/screenshots/local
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

async function settleFrames(page, ms = 250) {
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

  console.log(`\nComparison vs baseline (${baselineDir}):`);
  if (base.mode !== currentManifest.mode) {
    console.log(`  ℹ️  Asset mode differs: baseline="${base.mode}" vs current="${currentManifest.mode}" (expected visual differences).`);
  }

  for (const shot of currentManifest.shots) {
    const prev = baseMap.get(shot.name);
    if (!prev) {
      rows.push({ name: shot.name, status: 'new' });
      console.log(`  + ${shot.name}: NEW`);
      continue;
    }
    const exactMatch = prev.sha256 === shot.sha256;
    const sizeDeltaPct = Number((((shot.bytes - prev.bytes) / Math.max(1, prev.bytes)) * 100).toFixed(1));
    const status = exactMatch ? 'identical' : Math.abs(sizeDeltaPct) > 25 ? 'large_delta' : 'changed';
    rows.push({ name: shot.name, status, sizeDeltaPct });
    console.log(
      `  ${exactMatch ? '=' : '~'} ${shot.name}: ${status} (size delta ${sizeDeltaPct >= 0 ? '+' : ''}${sizeDeltaPct}%)`,
    );
  }
  return {
    baselineDir,
    baselineMode: base.mode,
    currentMode: currentManifest.mode,
    rows,
  };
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
    // 1. Desktop (1280x800) Game Views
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

      // Hide transient welcome toast for clean framing & place player cleanly in front of garden
      await dPage.evaluate(async () => {
        document.getElementById('speechBubble').hidden = true;
        await window.__DEBUG__.teleport('cloudberry_cove', 0.2, 4.1, 0.0);
        window.__DEBUG__.setPhase('day');
      });
      await settleFrames(dPage, 300);

      const gameMeta = await dPage.evaluate(() => {
        const s = window.__GAME__.getState();
        return {
          viewport: '1280x800',
          extractedPropsLoaded: s.extractedPropsLoaded,
          fallbackMode: s.fallbackMode,
        };
      });

      // Shot 1: Cloudberry Cove outdoor overview
      await snap(dPage, opts.outDir, 'desktop_cloudberry_cove', { ...gameMeta, area: 'cloudberry_cove' }, shots);

      // Shot 2: Pekkle NPC Dialogue UI
      await dPage.evaluate(async () => {
        const pekkle = window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'npc_pekkle');
        if (pekkle) await window.__DEBUG__.teleport('cloudberry_cove', pekkle.x, pekkle.z + 1.15, Math.PI);
      });
      await dPage.waitForSelector('#interactPrompt:not([hidden])');
      await dPage.keyboard.press('KeyE');
      await dPage.waitForSelector('#dialogueBox:not([hidden])');
      await settleFrames(dPage, 180);
      await snap(dPage, opts.outDir, 'desktop_pekkle_dialogue', { ...gameMeta, area: 'cloudberry_cove', ui: 'dialogue' }, shots);
      await dPage.evaluate(() => window.__GAME__.dialogue.close());
      await settleFrames(dPage, 100);

      // Shot 3: Tropical Melody Chime untimed flexible Activity HUD
      await dPage.evaluate(async () => {
        await window.__DEBUG__.teleport('cloudberry_cove', 2.45, 3.65, Math.PI);
        window.__DEBUG__.startActivity('tmb.melody_chime');
      });
      await dPage.waitForSelector('#activityHud:not([hidden])');
      // Play 2 notes so progress bar shows 40% filled
      await dPage.locator('#activitySlots button').first().click();
      await dPage.waitForTimeout(80);
      await dPage.locator('#activitySlots button').first().click();
      await settleFrames(dPage, 180);
      await snap(dPage, opts.outDir, 'desktop_melody_chime_hud', { ...gameMeta, area: 'cloudberry_cove', ui: 'activity_untimed' }, shots);
      await dPage.click('#btnActivityCancel');
      await settleFrames(dPage, 100);

      // Shot 4: Cozy Cottage Interior
      await dPage.evaluate(async () => {
        await window.__DEBUG__.teleport('cottage_interior', 0, 1.4, 0);
      });
      await settleFrames(dPage, 320);
      await snap(dPage, opts.outDir, 'desktop_cottage_interior', { ...gameMeta, area: 'cottage_interior' }, shots);

      // Shot 5: Starlight Beach with timed Star Catch Activity HUD
      await dPage.evaluate(async () => {
        await window.__DEBUG__.teleport('starlight_beach', 0, 2.2, 0);
        window.__DEBUG__.setPhase('golden');
        window.__DEBUG__.startActivity('star_catch');
      });
      await dPage.waitForSelector('#activityHud:not([hidden])');
      await settleFrames(dPage, 300);
      await snap(dPage, opts.outDir, 'desktop_starlight_beach_activity', { ...gameMeta, area: 'starlight_beach', ui: 'activity_timed' }, shots);
      await dPage.click('#btnActivityCancel');
      await settleFrames(dPage, 100);

      // Shot 6: Wardrobe Modal
      await dPage.evaluate(() => window.__DEBUG__.setPhase('day'));
      await dPage.click('#btnOutfits');
      await dPage.waitForSelector('#modalBackdrop:not([hidden])');
      await settleFrames(dPage, 200);
      await snap(dPage, opts.outDir, 'desktop_wardrobe', { ...gameMeta, ui: 'wardrobe' }, shots);
      await dPage.click('#btnCloseModal');
      await settleFrames(dPage, 100);

      // Shot 7: Gated Developer Debug Drawer (?debug=1)
      await dPage.evaluate(async () => {
        await window.__DEBUG__.teleport('cloudberry_cove', 0.2, 4.1, 0);
      });
      await dPage.click('#debugToggleBtn');
      await dPage.waitForSelector('#debugDrawer:not([hidden])');
      await settleFrames(dPage, 180);
      await snap(dPage, opts.outDir, 'desktop_debug_drawer', { ...gameMeta, ui: 'debug_drawer' }, shots);

      dErrs.assertClean(`desktop screenshots (${opts.mode})`);
    } finally {
      await dCtx.close();
    }

    // -------------------------------------------------------------------------
    // 2. Desktop Local Asset Catalog Gallery (Extracted Props + Thumbnails)
    // -------------------------------------------------------------------------
    const cCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cPage = await cCtx.newPage();
    const cErrs = attachErrorCollectors(cPage);
    try {
      await cPage.goto(`${server.baseUrl}/web_character_viewer/catalog.html`, { waitUntil: 'networkidle' });
      await cPage.waitForSelector('.card');
      await cPage.check('#extOnly');
      await cPage.waitForTimeout(350);
      await snap(
        cPage,
        opts.outDir,
        'desktop_asset_catalog',
        { viewport: '1280x800', ui: 'asset_catalog', fallbackMode: opts.mode === 'fallback' },
        shots,
      );
      cErrs.assertClean('asset catalog screenshot');
    } finally {
      await cCtx.close();
    }

    // -------------------------------------------------------------------------
    // 3. Mobile / Touch Viewport (390x844, ordinary play — NO debug UI!)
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
      await settleFrames(mPage, 300);

      const mobMeta = await mPage.evaluate(() => {
        const s = window.__GAME__.getState();
        return {
          viewport: '390x844@2x',
          extractedPropsLoaded: s.extractedPropsLoaded,
          fallbackMode: s.fallbackMode,
        };
      });

      // Shot 9: Mobile Cloudberry Cove
      await snap(mPage, opts.outDir, 'mobile_cloudberry_cove', { ...mobMeta, area: 'cloudberry_cove' }, shots);

      // Shot 10: Mobile Wardrobe sheet
      await mPage.tap('#btnOutfits');
      await mPage.waitForSelector('#modalBackdrop:not([hidden])');
      await settleFrames(mPage, 220);
      await snap(mPage, opts.outDir, 'mobile_wardrobe', { ...mobMeta, ui: 'wardrobe' }, shots);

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
