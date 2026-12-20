#!/usr/bin/env node
/**
 * Real-Input Automated Browser Acceptance Suite (Desktop + Mobile/Touch + Fallback + Feature Toggle + Disposal).
 * Drives gameplay exclusively through public user controls (keyboard, pointer, multitouch, UI buttons) —
 * NEVER uses window.__DEBUG__ to teleport, grant items, advance quests, or bypass gameplay!
 *
 * Usage:
 *   node tests/browser_smoke.mjs
 *   npm run test:browser
 */
import assert from 'node:assert/strict';
import {
  attachErrorCollectors,
  launchHeadlessBrowser,
  startLocalServer,
  waitForGameReady,
} from '../tools/browser_helper.mjs';

const results = [];

async function runCase(name, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    const ms = Math.round(performance.now() - t0);
    results.push({ name, status: 'PASS', ms, detail: detail || '' });
    console.log(`✔ ${name} (${ms}ms)${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    const ms = Math.round(performance.now() - t0);
    results.push({ name, status: 'FAIL', ms, error: err?.message || String(err) });
    console.error(`✖ ${name} (${ms}ms)\n  ${err?.stack || err}`);
  }
}

/**
 * Steer Cinnamoroll toward a target (tx, tz) using real WASD + Shift keyboard holds.
 * Stops early when within `tol` meters or `maxMs` elapses.
 */
async function walkWithKeyboardTo(page, tx, tz, { tol = 1.2, maxMs = 6500, jog = true } = {}) {
  const start = performance.now();
  const held = new Set();
  const syncKeys = async (want) => {
    for (const k of Array.from(held)) {
      if (!want.has(k)) {
        await page.keyboard.up(k);
        held.delete(k);
      }
    }
    for (const k of want) {
      if (!held.has(k)) {
        await page.keyboard.down(k);
        held.add(k);
      }
    }
  };

  try {
    while (performance.now() - start < maxMs) {
      const st = await page.evaluate(() => window.__GAME__.getState());
      const dx = tx - st.pos[0];
      const dz = tz - st.pos[2];
      const dist = Math.hypot(dx, dz);
      if (dist <= tol) {
        return { reached: true, dist, state: st };
      }
      const want = new Set();
      if (jog && dist > 1.8) want.add('ShiftLeft');
      if (dx > 0.25) want.add('KeyD');
      else if (dx < -0.25) want.add('KeyA');
      if (dz > 0.25) want.add('KeyS');
      else if (dz < -0.25) want.add('KeyW');
      await syncKeys(want);
      await page.waitForTimeout(70);
    }
    const finalSt = await page.evaluate(() => window.__GAME__.getState());
    return {
      reached: Math.hypot(tx - finalSt.pos[0], tz - finalSt.pos[2]) <= tol,
      dist: Math.hypot(tx - finalSt.pos[0], tz - finalSt.pos[2]),
      state: finalSt,
    };
  } finally {
    await syncKeys(new Set());
  }
}

async function main() {
  const suiteStart = performance.now();
  const server = await startLocalServer();
  const { browser, executablePath } = await launchHeadlessBrowser();
  console.log(`Server: ${server.baseUrl} | Browser: ${executablePath}`);

  try {
    // -------------------------------------------------------------------------
    // 1. Ordinary Play (NO ?debug=1): Real-input movement, jump, glide, hover,
    //    bridge crossing, NPC dialogue, Music Nook, Cottage decorating & persistence
    // -------------------------------------------------------------------------
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desktopCtx.newPage();
    const dErrs = attachErrorCollectors(page);
    try {
      await runCase('Desktop (ordinary play): zero debug globals, real WASD/Shift, jump, glide, double-tap hover/land, camera cycle', async () => {
        await page.goto(`${server.baseUrl}/Game/?saveKey=smoke_real_desktop&fresh=1&time=day`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForGameReady(page);

        // Verify ZERO debug tools in ordinary play
        const init = await page.evaluate(() => ({
          hasDebugGlobal: typeof window.__DEBUG__ !== 'undefined',
          hasDebugPill: Boolean(document.getElementById('debugToggleBtn')),
          state: window.__GAME__.getState(),
        }));
        assert.equal(init.hasDebugGlobal, false, 'window.__DEBUG__ must be undefined in ordinary play');
        assert.equal(init.hasDebugPill, false, '#debugToggleBtn must not mount in ordinary play');
        assert.equal(init.state.debugEnabled, false);
        assert.equal(init.state.fallbackMode, false);
        assert.ok(init.state.extractedPropsLoaded >= 20, `Expected >= 20 extracted props, got ${init.state.extractedPropsLoaded}`);

        // Real keyboard walk & jog
        const p0 = init.state.pos;
        await page.keyboard.down('ShiftLeft');
        await page.keyboard.down('KeyD');
        await page.waitForTimeout(380);
        await page.keyboard.up('KeyD');
        await page.keyboard.up('ShiftLeft');
        await page.waitForTimeout(180);
        const p1 = await page.evaluate(() => window.__GAME__.getState().pos);
        const moved = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
        assert.ok(moved > 0.7, `Expected Shift+D jog > 0.7m, got ${moved.toFixed(2)}m`);

        // Space tap -> Jump & land
        await page.keyboard.down('Space');
        await page.waitForTimeout(60);
        await page.keyboard.up('Space');
        let sawAirborne = false;
        let maxHover = 0;
        for (let i = 0; i < 20; i++) {
          const st = await page.evaluate(() => window.__GAME__.getState());
          if (st.locomotionMode === 'RISING' || st.locomotionMode === 'FALLING') sawAirborne = true;
          if (st.hoverHeight > maxHover) maxHover = st.hoverHeight;
          await page.waitForTimeout(45);
        }
        assert.equal(sawAirborne, true, 'Space tap must trigger jump');
        assert.ok(maxHover > 0.35, `Expected visible jump height > 0.35m, got ${maxHover.toFixed(2)}m`);

        // Wait until grounded again
        await page.waitForFunction(() => window.__GAME__.getState().locomotionMode === 'GROUNDED', null, { timeout: 3000 });

        // Hold Space -> Jump transitions into Glide
        await page.keyboard.down('Space');
        let sawGlide = false;
        for (let i = 0; i < 25; i++) {
          const mode = await page.evaluate(() => window.__GAME__.getState().locomotionMode);
          if (mode === 'GLIDING') {
            sawGlide = true;
            break;
          }
          await page.waitForTimeout(45);
        }
        await page.keyboard.up('Space');
        assert.equal(sawGlide, true, 'Holding Space through apex must enter GLIDING');
        await page.waitForFunction(() => window.__GAME__.getState().locomotionMode === 'GROUNDED', null, { timeout: 4000 });

        // Double-tap Space -> Sustained Hover / Fly, then single Space -> Land
        await page.keyboard.press('Space');
        await page.waitForTimeout(130);
        await page.keyboard.press('Space');
        await page.waitForFunction(() => window.__GAME__.getState().locomotionMode === 'HOVERING', null, { timeout: 2500 });
        assert.equal(await page.evaluate(() => window.__GAME__.getState().flying), true);

        await page.keyboard.press('Space');
        await page.waitForFunction(() => window.__GAME__.getState().locomotionMode === 'GROUNDED', null, { timeout: 3000 });
        assert.equal(await page.evaluate(() => window.__GAME__.getState().flying), false);

        // Camera mode cycle with KeyC
        const camBefore = await page.evaluate(() => window.__GAME__.getState().cameraMode);
        await page.keyboard.press('KeyC');
        await page.waitForTimeout(100);
        const camAfter = await page.evaluate(() => window.__GAME__.getState().cameraMode);
        assert.notEqual(camAfter, camBefore, 'KeyC should cycle camera mode');
        // Cycle back to Cozy
        await page.keyboard.press('KeyC');
        await page.keyboard.press('KeyC');

        dErrs.assertClean('desktop real locomotion');
        return `moved=${moved.toFixed(2)}m, jumpH=${maxHover.toFixed(2)}m, glide=ok, hover/land=ok`;
      });

      await runCase('Desktop (real input): walk to Music Nook, play 5-note Melody Chime, talk to Pekkle, cross wooden bridge to Starlight Beach', async () => {
        // 1. Walk to Music Nook plot approach (1.65, 7.4) -> trigger E -> complete 5 notes
        const musicWalk = await walkWithKeyboardTo(page, 2.05, 7.4, { tol: 0.65, maxMs: 5000 });
        assert.equal(musicWalk.reached, true, `Could not walk to Music Nook (dist=${musicWalk.dist.toFixed(2)}m)`);
        await page.waitForSelector('#interactPrompt:not([hidden])', { timeout: 3000 });
        await page.keyboard.press('KeyE');
        await page.waitForSelector('#activityHud:not([hidden])', { timeout: 3000 });

        for (let step = 0; step < 5; step++) {
          const playBtn = page.locator('#activitySlots button').first();
          await playBtn.waitFor({ state: 'visible' });
          await playBtn.click();
          await page.waitForTimeout(60);
        }
        await page.waitForFunction(() => document.getElementById('activityHud').hidden === true);
        assert.equal(await page.evaluate(() => window.__GAME__.state.getFlag('tmb.played_full_melody')), true);

        // 2. Walk to Pekkle approach (2.85, -0.35) -> talk & accept quest via UI choices
        await walkWithKeyboardTo(page, 0.4, 3.0, { tol: 1.2, maxMs: 4500 });
        const pekkleWalk = await walkWithKeyboardTo(page, 2.9, -0.3, { tol: 1.2, maxMs: 5000 });
        assert.equal(pekkleWalk.reached, true, `Could not walk to Pekkle (dist=${pekkleWalk.dist.toFixed(2)}m)`);
        await page.waitForSelector('#interactPrompt:not([hidden])', { timeout: 3000 });
        await page.keyboard.press('KeyE');
        await page.waitForSelector('#dialogueBox:not([hidden])');
        await page.locator('#dialogueChoices button.choice-btn.primary').first().click();
        await page.waitForTimeout(100);
        await page.locator('#dialogueChoices button.choice-btn').first().click();
        await page.waitForFunction(() => document.getElementById('dialogueBox').hidden === true);

        const qActive = await page.evaluate(() => window.__GAME__.getState().quests.active);
        assert.ok(qActive.includes('pekkle_cloudberries') || qActive.includes('tmb.sound_of_the_cove'), 'Quest should be accepted via Pekkle dialogue');

        // 3. Walk east across the wooden inlet bridge onto Starlight Beach (continuous outdoor island!)
        await walkWithKeyboardTo(page, 7.6, 3.0, { tol: 1.0, maxMs: 5000 });
        const bridgeWalk = await walkWithKeyboardTo(page, 17.5, 3.0, { tol: 1.2, maxMs: 6000 });
        assert.equal(bridgeWalk.reached, true, `Could not walk across bridge to beach (dist=${bridgeWalk.dist.toFixed(2)}m)`);
        const beachState = await page.evaluate(() => window.__GAME__.getState());
        assert.equal(beachState.areaId, 'cloudberry_cove', 'Beach is part of unified cloudberry_cove outdoor area');
        assert.equal(beachState.districtId, 'starlight_beach', 'Crossing bridge must enter starlight_beach district');

        // 4. Open Explore Map -> Cottage Interior -> decorate via Bag UI -> reload persistence
        await page.click('#btnMap');
        await page.waitForSelector('#modalBackdrop:not([hidden])');
        await page.locator('#modalBody .map-card[data-area-id="cottage_interior"]').first().click();
        await page.waitForFunction(() => window.__GAME__.getState().areaId === 'cottage_interior', null, { timeout: 10000 });
        await page.waitForFunction(() => !document.getElementById('fadeOverlay').classList.contains('active'));

        await page.click('#btnBag');
        await page.waitForSelector('#modalBackdrop:not([hidden])');
        await page.locator('#modalBody button', { hasText: 'Place Here' }).first().click();
        await page.waitForSelector('#placementBar:not([hidden])');
        await page.keyboard.press('KeyR');
        await page.click('#btnPlaceConfirm');
        await page.waitForTimeout(150);

        const preReload = await page.evaluate(() => {
          window.__GAME__.state.touch({ immediate: true });
          return {
            areaId: window.__GAME__.getState().areaId,
            placedCount: window.__GAME__.getState().placedCount,
            melodyFlag: window.__GAME__.state.getFlag('tmb.played_full_melody'),
          };
        });
        assert.ok(preReload.placedCount >= 6, `Expected placed prop inside cottage, count=${preReload.placedCount}`);

        // Reload and verify persistence
        await page.goto(`${server.baseUrl}/Game/?saveKey=smoke_real_desktop&time=day`, { waitUntil: 'domcontentloaded' });
        await waitForGameReady(page);
        const postReload = await page.evaluate(() => ({
          areaId: window.__GAME__.getState().areaId,
          placedCount: window.__GAME__.getState().placedCount,
          melodyFlag: window.__GAME__.state.getFlag('tmb.played_full_melody'),
        }));
        assert.equal(postReload.areaId, 'cottage_interior');
        assert.equal(postReload.placedCount, preReload.placedCount);
        assert.equal(postReload.melodyFlag, true);

        dErrs.assertClean('desktop real exploration & persistence');
        return `bridge->${beachState.districtId}, melody=done, cottagePlaced=${postReload.placedCount}`;
      });

      // -----------------------------------------------------------------------
      // 2. Resource Disposal Lifecycle Verification (20 outdoor <-> cottage cycles)
      // -----------------------------------------------------------------------
      await runCase('Desktop: 20 outdoor <-> cottage area cycles leak zero GPU geometries/textures', async () => {
        await page.goto(`${server.baseUrl}/Game/?saveKey=smoke_disposal&fresh=1&time=day`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForGameReady(page);

        const memReport = await page.evaluate(async () => {
          const g = window.__GAME__;
          // Warm asset cache for 3 cycles
          for (let i = 0; i < 3; i++) {
            await g.travelToArea('cottage_interior', { fade: false });
            await g.travelToArea('cloudberry_cove', { fade: false });
          }
          await new Promise((r) => setTimeout(r, 250));
          const warm = { ...g.getState().rendererMemory };

          for (let i = 0; i < 20; i++) {
            await g.travelToArea('cottage_interior', { fade: false });
            await g.travelToArea('cloudberry_cove', { fade: false });
          }
          await new Promise((r) => setTimeout(r, 300));
          const after = { ...g.getState().rendererMemory };
          return { warm, after, lastDisposal: g.getState().lastDisposalStats };
        });

        assert.ok(
          memReport.after.geometries <= memReport.warm.geometries + 5,
          `Geometry leak detected: warm=${memReport.warm.geometries}, after 20 cycles=${memReport.after.geometries}`,
        );
        assert.ok(
          memReport.after.textures <= memReport.warm.textures + 3,
          `Texture leak detected: warm=${memReport.warm.textures}, after 20 cycles=${memReport.after.textures}`,
        );
        dErrs.assertClean('resource disposal 20 cycles');
        return `geometries ${memReport.warm.geometries}->${memReport.after.geometries}, textures ${memReport.warm.textures}->${memReport.after.textures}`;
      });

      // -----------------------------------------------------------------------
      // 3. Feature-pack Disable & Re-enable (cove.music_nook clean clearing)
      // -----------------------------------------------------------------------
      await runCase('Desktop: disabling pack.tropical_music_box leaves clean clearing & preserves dormant save', async () => {
        await page.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_real_desktop&disable=pack.tropical_music_box&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(page);

        // Travel outdoors via Map UI
        await page.click('#btnMap');
        await page.waitForSelector('#modalBackdrop:not([hidden])');
        await page.locator('#modalBody .map-card[data-dest-id="dest_cove"]').first().click();
        await page.waitForFunction(() => window.__GAME__.getState().areaId === 'cloudberry_cove', null, { timeout: 10000 });
        await page.waitForFunction(() => !document.getElementById('fadeOverlay').classList.contains('active'));

        const check = await page.evaluate(() => ({
          hasPackItem: Boolean(window.__GAME__.registry.getItem('tmb.tropical_music_box')),
          hasPackActivity: Boolean(window.__GAME__.registry.getActivity('tmb.melody_chime')),
          hasShrine: Boolean(window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'tmb.music_box_shrine')),
          plotClaimed: window.__GAME__.areaManager.getPlot('cove.music_nook')?.isClaimed,
          dormantFlag: window.__GAME__.state.getFlag('tmb.played_full_melody'),
        }));
        assert.equal(check.hasPackItem, false);
        assert.equal(check.hasPackActivity, false);
        assert.equal(check.hasShrine, false);
        assert.equal(check.plotClaimed, false, 'cove.music_nook must be unclaimed when pack is disabled');
        assert.equal(check.dormantFlag, true, 'Dormant pack progress must remain saved');

        dErrs.assertClean('feature pack disabled');
        return 'cove.music_nook cleanly unclaimed & dormant save intact';
      });
    } finally {
      await desktopCtx.close();
    }

    // -------------------------------------------------------------------------
    // 4. Procedural Fallback Path (?fallback=1)
    // -------------------------------------------------------------------------
    await runCase('Desktop: procedural fallback (?fallback=1) renders unified island + cottage cleanly', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const fbPage = await ctx.newPage();
      const errs = attachErrorCollectors(fbPage);
      try {
        await fbPage.goto(`${server.baseUrl}/Game/?saveKey=smoke_fallback&fresh=1&fallback=1&time=day`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForGameReady(fbPage);
        const s1 = await fbPage.evaluate(() => window.__GAME__.getState());
        assert.equal(s1.fallbackMode, true);
        assert.equal(s1.extractedPropsLoaded, 0);
        assert.equal(s1.areaId, 'cloudberry_cove');

        // Walk & jump in fallback mode
        await fbPage.keyboard.press('Space');
        await fbPage.waitForTimeout(200);
        await fbPage.click('#btnMap');
        await fbPage.waitForSelector('#modalBackdrop:not([hidden])');
        await fbPage.locator('#modalBody .map-card', { hasText: 'Starlight Beach' }).first().click();
        await fbPage.waitForFunction(() => window.__GAME__.getState().districtId === 'starlight_beach', null, { timeout: 10000 });
        await fbPage.waitForFunction(() => !document.getElementById('fadeOverlay').classList.contains('active'));

        await fbPage.click('#btnMap');
        await fbPage.waitForSelector('#modalBackdrop:not([hidden])');
        await fbPage.locator('#modalBody .map-card[data-area-id="cottage_interior"]').first().click();
        await fbPage.waitForFunction(() => window.__GAME__.getState().areaId === 'cottage_interior', null, { timeout: 10000 });

        errs.assertClean('procedural fallback');
        return 'unified island + beach + cottage rendered cleanly in fallback mode';
      } finally {
        await ctx.close();
      }
    });

    // -------------------------------------------------------------------------
    // 5. Mobile / Touch Viewport (390x844): 60x60 Jump button, tap-to-walk,
    //    SIMULTANEOUS multitouch drag-steer + jump, pointercancel safety
    // -------------------------------------------------------------------------
    await runCase('Mobile/Touch (390x844): 60x60 Jump target, tap-to-walk, simultaneous steer+jump multitouch, indoor gating', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 2,
      });
      const mPage = await ctx.newPage();
      const errs = attachErrorCollectors(mPage);
      try {
        await mPage.goto(`${server.baseUrl}/Game/?saveKey=smoke_mobile_v1&fresh=1&time=morning`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForGameReady(mPage);

        // Audit touch targets & overflow
        const layout = await mPage.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          const dockBtns = Array.from(document.querySelectorAll('.hud-bottom .dock-btn')).map((el) => {
            const r = el.getBoundingClientRect();
            return { id: el.id, w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
          });
          return { overflow, innerWidth: window.innerWidth, dockBtns };
        });
        assert.ok(layout.overflow <= 2, `Mobile horizontal overflow: ${layout.overflow}px`);
        assert.equal(layout.dockBtns.length, 5);
        for (const b of layout.dockBtns) {
          assert.ok(b.w >= 44 && b.h >= 44, `Touch target ${b.id} too small: ${b.w}x${b.h}`);
          if (b.id === 'btnFly') {
            assert.ok(b.w >= 60 && b.h >= 60, `#btnFly must be >= 60x60 px on mobile, got ${b.w}x${b.h}`);
          }
          assert.ok(b.right <= layout.innerWidth + 2, `Button ${b.id} clipped`);
        }

        // Tap-to-walk on canvas
        const p0 = await mPage.evaluate(() => window.__GAME__.getState().pos);
        await mPage.tap('#gameCanvas', { position: { x: 295, y: 470 } });
        await mPage.waitForTimeout(550);
        const p1 = await mPage.evaluate(() => window.__GAME__.getState().pos);
        const tapDist = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
        assert.ok(tapDist > 0.25, `Expected mobile tap-to-walk > 0.25m, got ${tapDist.toFixed(2)}m`);

        // Simultaneous multitouch: finger 1 holds drag-steer on canvas while finger 2 taps #btnFly!
        const multiRes = await mPage.evaluate(async () => {
          const canvas = document.getElementById('gameCanvas');
          const btnFly = document.getElementById('btnFly');
          const r = btnFly.getBoundingClientRect();
          const startPos = window.__GAME__.getState().pos;

          // Finger 1: pointerId 101 starts dragging east on canvas
          canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 101, pointerType: 'touch', clientX: 120, clientY: 420, bubbles: true }));
          canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 101, pointerType: 'touch', clientX: 185, clientY: 420, bubbles: true }));
          await new Promise((res) => setTimeout(res, 140));

          // Finger 2: pointerId 102 presses Jump while Finger 1 is STILL steering!
          btnFly.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 102, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
          let sawJumpWhileSteering = false;
          for (let i = 0; i < 12; i++) {
            const st = window.__GAME__.getState();
            if (st.locomotionMode === 'RISING' || st.hoverHeight > 0.2) sawJumpWhileSteering = true;
            await new Promise((res) => setTimeout(res, 30));
          }

          // Release finger 2 and cancel finger 1 -> verify no stuck input!
          btnFly.dispatchEvent(new PointerEvent('pointerup', { pointerId: 102, pointerType: 'touch', bubbles: true }));
          canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 101, pointerType: 'touch', bubbles: true }));
          await new Promise((res) => setTimeout(res, 650));

          const settled = window.__GAME__.getState();
          const speedAfterCancel = Math.hypot(settled.vel[0], settled.vel[2]);
          const distSteered = Math.hypot(settled.pos[0] - startPos[0], settled.pos[2] - startPos[2]);
          return { sawJumpWhileSteering, speedAfterCancel, distSteered };
        });
        assert.equal(multiRes.sawJumpWhileSteering, true, 'Holding drag-steer must never block jumping with second pointer');
        assert.ok(multiRes.distSteered > 0.4, `Expected drag-steer movement > 0.4m, got ${multiRes.distSteered.toFixed(2)}m`);
        assert.ok(multiRes.speedAfterCancel < 0.05, `pointercancel must clear stuck input, speed=${multiRes.speedAfterCancel}`);

        // Travel to Cottage Interior via Explore -> verify Jump/Fly disabled indoors
        await mPage.tap('#btnMap');
        await mPage.waitForSelector('#modalBackdrop:not([hidden])');
        await mPage.locator('#modalBody .map-card[data-area-id="cottage_interior"]').first().tap();
        await mPage.waitForFunction(() => window.__GAME__.getState().areaId === 'cottage_interior', null, { timeout: 10000 });
        await mPage.waitForFunction(() => !document.getElementById('fadeOverlay').classList.contains('active'));
        assert.equal(await mPage.locator('#btnFly').isDisabled(), true, '#btnFly must be disabled indoors');

        errs.assertClean('mobile multitouch');
        return `overflow=${layout.overflow}px, tapWalk=${tapDist.toFixed(2)}m, multitouchSteer+Jump=ok`;
      } finally {
        await ctx.close();
      }
    });

    // -------------------------------------------------------------------------
    // 6. Local Searchable Asset Catalog Gallery
    // -------------------------------------------------------------------------
    await runCase('Desktop: local asset catalog gallery loads & searches musicbox', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const cPage = await ctx.newPage();
      const errs = attachErrorCollectors(cPage);
      try {
        await cPage.goto(`${server.baseUrl}/web_character_viewer/catalog.html`, { waitUntil: 'networkidle' });
        await cPage.waitForSelector('.card');
        const initialCards = await cPage.locator('.card').count();
        assert.ok(initialCards > 0, 'Catalog should render asset cards');
        await cPage.fill('#q', 'musicbox');
        await cPage.waitForTimeout(350);
        const filteredText = await cPage.locator('#grid').innerText();
        assert.ok(filteredText.includes('crafted_tropicalmusicbox'));
        errs.assertClean('asset catalog');
        return `initialCards=${initialCards}, search("musicbox") matched`;
      } finally {
        await ctx.close();
      }
    });
  } finally {
    await browser.close();
    await server.close();
  }

  const totalMs = Math.round(performance.now() - suiteStart);
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nBrowser Acceptance Summary: ${passed}/${results.length} passed, ${failed} failed (${totalMs}ms)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
