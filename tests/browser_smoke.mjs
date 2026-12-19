#!/usr/bin/env node
/**
 * Automated Browser Gameplay Smoke Tests (Desktop + Mobile/Touch + Fallback + Feature Toggle).
 * Runs headless Playwright against an isolated local `server.py` instance with deterministic saves.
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

async function main() {
  const suiteStart = performance.now();
  const server = await startLocalServer();
  const { browser, executablePath } = await launchHeadlessBrowser();
  console.log(`Server: ${server.baseUrl} | Browser: ${executablePath}`);

  try {
    // -------------------------------------------------------------------------
    // 1. Ordinary play gating: ZERO debug UI without ?debug=1
    // -------------------------------------------------------------------------
    await runCase('Desktop: ordinary play hides debug tools completely', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const errs = attachErrorCollectors(page);
      try {
        await page.goto(`${server.baseUrl}/Game/?saveKey=smoke_ordinary&fresh=1&time=day`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForGameReady(page);
        const check = await page.evaluate(() => ({
          hasDebugGlobal: typeof window.__DEBUG__ !== 'undefined',
          hasDebugPill: Boolean(document.getElementById('debugToggleBtn')),
          hasDebugDrawer: Boolean(document.getElementById('debugDrawer')),
          debugEnabled: window.__GAME__.getState().debugEnabled,
        }));
        assert.equal(check.hasDebugGlobal, false, 'window.__DEBUG__ must be undefined in ordinary play');
        assert.equal(check.hasDebugPill, false, '#debugToggleBtn must not mount in ordinary play');
        assert.equal(check.hasDebugDrawer, false, '#debugDrawer must not mount in ordinary play');
        assert.equal(check.debugEnabled, false);
        errs.assertClean('ordinary play');
        return 'no debug globals or DOM mounted';
      } finally {
        await ctx.close();
      }
    });

    // -------------------------------------------------------------------------
    // 2. Desktop full gameplay slice + sample pack + reload persistence
    // -------------------------------------------------------------------------
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const desktopPage = await desktopCtx.newPage();
    const desktopErrs = attachErrorCollectors(desktopPage);
    try {
      await runCase('Desktop (1280x800): load local assets, move, forage, quest, sample pack, place, travel, wardrobe, reload', async () => {
        await desktopPage.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_desktop&fresh=1&debug=1&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(desktopPage);

        // Verify local assets & debug tools mounted
        const initState = await desktopPage.evaluate(() => ({
          state: window.__GAME__.getState(),
          hasDebug: Boolean(window.__DEBUG__),
          hasDebugBtn: Boolean(document.getElementById('debugToggleBtn')),
        }));
        assert.equal(initState.hasDebug, true, 'window.__DEBUG__ should exist when ?debug=1');
        assert.equal(initState.hasDebugBtn, true, '#debugToggleBtn should mount when ?debug=1');
        assert.equal(initState.state.fallbackMode, false);
        assert.ok(
          initState.state.extractedPropsLoaded >= 15,
          `Expected >= 15 local extracted props, got ${initState.state.extractedPropsLoaded}`,
        );

        // Toggle Dev Drawer open & closed cleanly
        await desktopPage.click('#debugToggleBtn');
        await desktopPage.waitForSelector('#debugDrawer:not([hidden])');
        await desktopPage.click('#debugToggleBtn');

        // Movement via keyboard WASD
        const startPos = initState.state.pos;
        await desktopPage.keyboard.down('KeyD');
        await desktopPage.waitForTimeout(420);
        await desktopPage.keyboard.up('KeyD');
        const movedPos = await desktopPage.evaluate(() => window.__GAME__.getState().pos);
        const distMoved = Math.hypot(movedPos[0] - startPos[0], movedPos[2] - startPos[2]);
        assert.ok(distMoved > 0.35, `Expected WASD movement > 0.35m, got ${distMoved.toFixed(2)}m`);

        // Forage a Cloudberry in Cloudberry Cove
        const foragePos = await desktopPage.evaluate(() => {
          const t = window.__GAME__.areaManager.dynamicInteractables.find(
            (x) => x.id.startsWith('forage_') && x.enabled !== false,
          );
          return t ? [t.x, t.z] : null;
        });
        assert.ok(foragePos, 'Expected at least one forage target in Cloudberry Cove');
        await desktopPage.evaluate(async ([x, z]) => {
          await window.__DEBUG__.teleport('cloudberry_cove', x, z);
        }, foragePos);
        await desktopPage.waitForTimeout(160);
        await desktopPage.keyboard.press('KeyE');
        await desktopPage.waitForTimeout(150);
        const afterForage = await desktopPage.evaluate(() => window.__GAME__.getState());
        assert.ok((afterForage.inventory.cloudberry || 0) >= 1, 'Foraging should add a Cloudberry');
        assert.ok(afterForage.pearls > initState.state.pearls, 'Foraging should award Pearls');

        // Talk to Pekkle via NPC interaction -> accept quest -> gather remaining Cloudberries -> turn in
        const pekklePos = await desktopPage.evaluate(() => {
          const t = window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'npc_pekkle');
          return t ? [t.x, t.z + 1.1] : null;
        });
        assert.ok(pekklePos, 'Expected Pekkle NPC target in Cloudberry Cove');
        await desktopPage.evaluate(async ([x, z]) => {
          await window.__DEBUG__.teleport('cloudberry_cove', x, z);
        }, pekklePos);
        await desktopPage.waitForTimeout(150);
        await desktopPage.keyboard.press('KeyE');
        await desktopPage.waitForSelector('#dialogueBox:not([hidden])');
        // Click primary accept quest button
        await desktopPage.locator('#dialogueChoices button.choice-btn.primary').first().click();
        await desktopPage.waitForTimeout(100);
        // Close accepted dialogue
        await desktopPage.locator('#dialogueChoices button.choice-btn').first().click();

        const questStarted = await desktopPage.evaluate(() =>
          window.__GAME__.getState().quests.active.includes('pekkle_cloudberries'),
        );
        assert.equal(questStarted, true, 'pekkle_cloudberries should be active after accepting');

        // Grant remaining Cloudberries via debug API & turn in via Pekkle dialogue
        await desktopPage.evaluate(() => window.__DEBUG__.grantItem('cloudberry', 3));
        await desktopPage.waitForSelector('#interactPrompt:not([hidden])');
        await desktopPage.keyboard.press('KeyE');
        await desktopPage.waitForSelector('#dialogueBox:not([hidden])');
        await desktopPage.locator('#dialogueChoices button.choice-btn.primary').first().click();
        await desktopPage.waitForTimeout(100);
        await desktopPage.locator('#dialogueChoices button.choice-btn').first().click();
        await desktopPage.waitForFunction(() => document.getElementById('dialogueBox').hidden === true);

        const afterQuest = await desktopPage.evaluate(() => ({
          state: window.__GAME__.getState(),
          outfits: window.__GAME__.state.data.player.unlockedOutfits,
        }));
        assert.ok(
          afterQuest.state.quests.completed.includes('pekkle_cloudberries'),
          'pekkle_cloudberries should be completed',
        );
        assert.ok(afterQuest.state.inventory.cottage_lamp >= 1, 'Quest should award cottage_lamp');
        assert.ok(
          afterQuest.outfits.includes('teagarden_dressoutfit'),
          'Quest should unlock teagarden_dressoutfit',
        );

        // Test sample isolated content pack (`pack.tropical_music_box`) untimed flexible Activity HUD!
        const shrinePos = await desktopPage.evaluate(() => {
          const t = window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'tmb_cove_shrine');
          return t ? [t.x, t.z + 1.0] : null;
        });
        assert.ok(shrinePos, 'Expected Tropical Music Box shrine from pack.tropical_music_box');
        await desktopPage.evaluate(async ([x, z]) => {
          await window.__DEBUG__.teleport('cloudberry_cove', x, z);
        }, shrinePos);
        await desktopPage.waitForSelector('#interactPrompt:not([hidden])');
        await desktopPage.keyboard.press('KeyE');
        await desktopPage.waitForSelector('#activityHud:not([hidden])');

        // Play all 5 notes via the flexible Activity HUD button
        for (let step = 0; step < 5; step++) {
          const playBtn = desktopPage.locator('#activitySlots button').first();
          await playBtn.waitFor({ state: 'visible' });
          await playBtn.click();
          await desktopPage.waitForTimeout(60);
        }
        await desktopPage.waitForFunction(() => document.getElementById('activityHud').hidden === true);
        const playedMelody = await desktopPage.evaluate(() =>
          window.__GAME__.state.getFlag('tmb.played_full_melody'),
        );
        assert.equal(playedMelody, true, 'Completing Tropical Melody Chime should set tmb.played_full_melody');

        // Travel to Cottage Interior & place Cottage Lamp via Bag UI
        await desktopPage.evaluate(() => window.__DEBUG__.teleport('cottage_interior'));
        await desktopPage.waitForTimeout(200);
        await desktopPage.click('#btnBag');
        await desktopPage.waitForSelector('#modalBackdrop:not([hidden])');
        await desktopPage.locator('#modalBody button', { hasText: 'Place Here' }).first().click();
        await desktopPage.waitForSelector('#placementBar:not([hidden])');
        await desktopPage.click('#btnPlaceConfirm');
        await desktopPage.waitForTimeout(120);
        const cottagePlaced = await desktopPage.evaluate(() => window.__GAME__.getState().placedCount);
        assert.ok(cottagePlaced >= 1, `Expected >= 1 placed decoration in cottage, got ${cottagePlaced}`);

        // Travel to Starlight Beach, toggle Fly, start & cancel Star Catch activity
        await desktopPage.evaluate(() => window.__DEBUG__.teleport('starlight_beach'));
        await desktopPage.waitForTimeout(200);
        await desktopPage.click('#btnFly');
        const isFlying = await desktopPage.evaluate(() => window.__GAME__.getState().flying);
        assert.equal(isFlying, true, 'Fly button should activate flying');
        await desktopPage.click('#btnFly');

        await desktopPage.evaluate(() => window.__DEBUG__.startActivity('star_catch'));
        await desktopPage.waitForSelector('#activityHud:not([hidden])');
        await desktopPage.click('#btnActivityCancel');
        await desktopPage.waitForFunction(() => document.getElementById('activityHud').hidden === true);

        // Open Wardrobe & equip unlocked Tea Garden outfit (auto-closes modal)
        await desktopPage.click('#btnOutfits');
        await desktopPage.waitForSelector('#modalBackdrop:not([hidden])');
        await desktopPage.locator('#modalBody .outfit-card', { hasText: 'Tea Garden' }).first().click();
        await desktopPage.waitForFunction(
          () => window.__GAME__.getState().outfit === 'teagarden_dressoutfit',
          null,
          { timeout: 10000 },
        );
        await desktopPage.waitForFunction(() => document.getElementById('modalBackdrop').hidden === true);

        // Flush save and capture pre-reload snapshot
        const preReload = await desktopPage.evaluate(() => {
          window.__GAME__.state.touch({ immediate: true });
          return {
            ...window.__GAME__.getState(),
            cottageProps: window.__GAME__.state.getPlacedProps('cottage_interior').length,
            melodyFlag: window.__GAME__.state.getFlag('tmb.played_full_melody'),
          };
        });

        // Reload page (keeping same isolated saveKey, no fresh=1) and verify persistence!
        await desktopPage.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_desktop&debug=1&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(desktopPage);
        const postReload = await desktopPage.evaluate(() => ({
          ...window.__GAME__.getState(),
          cottageProps: window.__GAME__.state.getPlacedProps('cottage_interior').length,
          melodyFlag: window.__GAME__.state.getFlag('tmb.played_full_melody'),
        }));

        assert.equal(postReload.areaId, 'starlight_beach', 'Area should persist across reload');
        assert.equal(postReload.pearls, preReload.pearls, 'Pearls should persist across reload');
        assert.equal(postReload.outfit, 'teagarden_dressoutfit', 'Equipped outfit should persist across reload');
        assert.ok(postReload.quests.completed.includes('pekkle_cloudberries'), 'Completed quest should persist');
        assert.equal(postReload.cottageProps, preReload.cottageProps, 'Placed cottage props should persist');
        assert.equal(postReload.melodyFlag, true, 'Pack flag should persist across reload');

        desktopErrs.assertClean('desktop full E2E');
        return `props=${initState.state.extractedPropsLoaded}, pearls=${postReload.pearls}, placed=${postReload.cottageProps}, outfit=${postReload.outfit}`;
      });

      // -----------------------------------------------------------------------
      // 3. Feature-toggle disable & re-enable preserves dormant save continuity
      // -----------------------------------------------------------------------
      await runCase('Desktop: disabling pack.tropical_music_box removes pack cleanly & preserves dormant save', async () => {
        await desktopPage.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_desktop&debug=1&disable=pack.tropical_music_box&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(desktopPage);
        await desktopPage.evaluate(() => window.__DEBUG__.teleport('cloudberry_cove'));
        await desktopPage.waitForTimeout(150);

        const disabledCheck = await desktopPage.evaluate(() => ({
          hasPackItem: Boolean(window.__GAME__.registry.getItem('tmb.tropical_music_box')),
          hasPackActivity: Boolean(window.__GAME__.registry.getActivity('tmb.melody_chime')),
          hasShrine: Boolean(
            window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'tmb_cove_shrine'),
          ),
          dormantFlagStillSaved: window.__GAME__.state.getFlag('tmb.played_full_melody'),
          coreQuestStillDone: window.__GAME__.getState().quests.completed.includes('pekkle_cloudberries'),
        }));
        assert.equal(disabledCheck.hasPackItem, false, 'Pack item must not register when disabled');
        assert.equal(disabledCheck.hasPackActivity, false, 'Pack activity must not register when disabled');
        assert.equal(disabledCheck.hasShrine, false, 'Pack shrine must not spawn when disabled');
        assert.equal(disabledCheck.dormantFlagStillSaved, true, 'Dormant pack save flag must be preserved');
        assert.equal(disabledCheck.coreQuestStillDone, true, 'Core quest state must remain intact');

        // Re-enable and verify pack returns cleanly
        await desktopPage.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_desktop&debug=1&enable=pack.tropical_music_box&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(desktopPage);
        const reenabledCheck = await desktopPage.evaluate(() => ({
          hasPackItem: Boolean(window.__GAME__.registry.getItem('tmb.tropical_music_box')),
          hasShrine: Boolean(
            window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'tmb_cove_shrine'),
          ),
          flagStillTrue: window.__GAME__.state.getFlag('tmb.played_full_melody'),
        }));
        assert.equal(reenabledCheck.hasPackItem, true);
        assert.equal(reenabledCheck.hasShrine, true);
        assert.equal(reenabledCheck.flagStillTrue, true);
        desktopErrs.assertClean('feature toggle');
        return 'pack cleanly unloaded and restored with dormant state intact';
      });
    } finally {
      await desktopCtx.close();
    }

    // -------------------------------------------------------------------------
    // 3b. Lantern Sky Festival pack: plaza mounts, activity runs, quest completes
    // -------------------------------------------------------------------------
    await runCase('Desktop: Lantern Sky Festival pack mounts plaza, runs activity, completes quest', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const errs = attachErrorCollectors(page);
      try {
        await page.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_lantern&fresh=1&debug=1&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(page);

        const packCheck = await page.evaluate(() => ({
          hasItem: Boolean(window.__GAME__.registry.getItem('lf.lucky_pillow')),
          hasQuest: Boolean(window.__GAME__.registry.getQuest('lf.lantern_sky_festival')),
          hasActivity: Boolean(window.__GAME__.registry.getActivity('lf.lantern_sky_festival')),
        }));
        assert.equal(packCheck.hasItem, true, 'Lantern pack item must register');
        assert.equal(packCheck.hasQuest, true, 'Lantern pack quest must register');
        assert.equal(packCheck.hasActivity, true, 'Lantern pack activity must register');

        await page.evaluate(() => window.__DEBUG__.teleport('starlight_beach'));
        await page.waitForTimeout(300);
        const shrine = await page.evaluate(() =>
          window.__GAME__.areaManager.dynamicInteractables.find((x) => x.id === 'lf_festival_shrine'),
        );
        assert.ok(shrine, 'Festival shrine interactable must mount on Starlight Beach');

        await page.evaluate(() => window.__DEBUG__.startActivity('lf.lantern_sky_festival'));
        await page.waitForSelector('#activityHud:not([hidden])');
        await page.waitForFunction(
          () => window.__GAME__.activities.current?.getSimState?.().active.length > 0,
          null,
          { timeout: 10000 },
        );
        const sim = await page.evaluate(() => window.__GAME__.activities.current.getSimState());
        assert.ok(sim.active.length >= 1, 'Lanterns should be rising during the festival');
        assert.ok(sim.timeLeft > 0 && sim.timeLeft <= 45, `Festival timer should be running, got ${sim.timeLeft}`);

        // Catch the first lantern by teleporting under it at catch height.
        await page.evaluate(() => {
          const lantern = window.__GAME__.activities.current.getSimState().active[0];
          window.__DEBUG__.teleport('starlight_beach', lantern.x, lantern.z);
        });
        await page.waitForFunction(
          () => window.__GAME__.activities.current?.getSimState?.().caught >= 1,
          null,
          { timeout: 10000 },
        );
        const caught = await page.evaluate(() => window.__GAME__.activities.current.getSimState());
        assert.ok(caught.caught >= 1, 'Teleporting under a lantern should catch it');
        assert.ok(caught.score >= 1, 'Catching a lantern should score');

        await page.click('#btnActivityCancel');
        await page.waitForFunction(() => document.getElementById('activityHud').hidden === true);

        // Quest completes from a recorded score and awards the festival treasures.
        await page.evaluate(() => {
          window.__GAME__.state.startQuest('lf.lantern_sky_festival');
          window.__GAME__.state.recordActivityScore('lf.lantern_sky_festival', 6);
        });
        const questResult = await page.evaluate(() => window.__GAME__.state.completeQuest('lf.lantern_sky_festival'));
        assert.equal(questResult.ok, true, 'Lantern quest should complete at score 6');
        const rewards = await page.evaluate(() => ({
          pillow: window.__GAME__.state.getItemCount('lf.lucky_pillow'),
          chest: window.__GAME__.state.getItemCount('lf.lantern_chest'),
          outfit: window.__GAME__.state.data.player.unlockedOutfits.includes('friendshipfestival_50s'),
        }));
        assert.equal(rewards.pillow, 1, 'Quest should award the Lucky Pillow');
        assert.equal(rewards.chest, 1, 'Quest should award the Lantern Chest');
        assert.equal(rewards.outfit, true, 'Quest should unlock the Friendship Festival outfit');

        errs.assertClean('lantern festival pack');
        return `lanterns=${sim.active.length}, caught=${caught.caught}, score=${caught.score}`;
      } finally {
        await ctx.close();
      }
    });

    // -------------------------------------------------------------------------
    // 4. Procedural Fallback Path (?fallback=1 — zero local props required)
    // -------------------------------------------------------------------------
    await runCase('Desktop: procedural fallback path (?fallback=1) works across all 3 areas', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const errs = attachErrorCollectors(page);
      try {
        await page.goto(
          `${server.baseUrl}/Game/?saveKey=smoke_fallback&fresh=1&fallback=1&debug=1&time=day`,
          { waitUntil: 'domcontentloaded' },
        );
        await waitForGameReady(page);
        const s1 = await page.evaluate(() => window.__GAME__.getState());
        assert.equal(s1.fallbackMode, true);
        assert.equal(s1.extractedPropsLoaded, 0);
        assert.equal(s1.areaId, 'cloudberry_cove');

        await page.evaluate(() => window.__DEBUG__.teleport('cottage_interior'));
        await page.waitForTimeout(150);
        assert.equal(await page.evaluate(() => window.__GAME__.getState().areaId), 'cottage_interior');

        await page.evaluate(() => window.__DEBUG__.teleport('starlight_beach'));
        await page.waitForTimeout(150);
        assert.equal(await page.evaluate(() => window.__GAME__.getState().areaId), 'starlight_beach');

        errs.assertClean('procedural fallback');
        return '3/3 areas loaded cleanly with procedural meshes';
      } finally {
        await ctx.close();
      }
    });

    // -------------------------------------------------------------------------
    // 5. Mobile / Touch Viewport Suite (390x844, hasTouch: true)
    // -------------------------------------------------------------------------
    await runCase('Mobile/Touch (390x844): responsive HUD, touch targets, tap-to-walk, menus, travel', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      const errs = attachErrorCollectors(page);
      try {
        await page.goto(`${server.baseUrl}/Game/?saveKey=smoke_mobile&fresh=1&time=day`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForGameReady(page);

        // Layout fit & touch target size audit
        const layout = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          const dockBtns = Array.from(document.querySelectorAll('.hud-bottom .dock-btn')).map((el) => {
            const r = el.getBoundingClientRect();
            return { id: el.id, w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
          });
          return { overflow, innerWidth: window.innerWidth, dockBtns };
        });
        assert.ok(layout.overflow <= 2, `Mobile horizontal overflow detected: ${layout.overflow}px`);
        assert.equal(layout.dockBtns.length, 5, 'Expected 5 bottom dock buttons');
        for (const b of layout.dockBtns) {
          assert.ok(b.w >= 44 && b.h >= 44, `Touch target ${b.id} too small: ${b.w}x${b.h}`);
          assert.ok(b.right <= layout.innerWidth + 2, `Touch button ${b.id} clipped right edge`);
        }

        // Tap on ground canvas -> Cinnamoroll walks toward tap
        const beforePos = await page.evaluate(() => window.__GAME__.getState().pos);
        await page.tap('#gameCanvas', { position: { x: 300, y: 480 } });
        await page.waitForTimeout(550);
        const afterTapPos = await page.evaluate(() => window.__GAME__.getState().pos);
        const tapDist = Math.hypot(afterTapPos[0] - beforePos[0], afterTapPos[2] - beforePos[2]);
        assert.ok(tapDist > 0.25, `Expected mobile tap-to-walk movement > 0.25m, got ${tapDist.toFixed(2)}m`);

        // Toggle Fly outdoors on mobile
        await page.tap('#btnFly');
        assert.equal(await page.evaluate(() => window.__GAME__.getState().flying), true);
        await page.tap('#btnFly');
        assert.equal(await page.evaluate(() => window.__GAME__.getState().flying), false);

        // Tap Quests, Outfits, Explore -> travel to Cottage Interior
        await page.tap('#btnQuests');
        await page.waitForSelector('#modalBackdrop:not([hidden])');
        await page.tap('#btnCloseModal');

        await page.tap('#btnOutfits');
        await page.waitForSelector('#modalBackdrop:not([hidden])');
        await page.tap('#btnCloseModal');

        await page.tap('#btnMap');
        await page.waitForSelector('#modalBackdrop:not([hidden])');
        await page.locator('#modalBody .map-card', { hasText: 'Cottage' }).first().tap();
        await page.waitForFunction(
          () => window.__GAME__.getState().areaId === 'cottage_interior',
          null,
          { timeout: 10000 },
        );
        // Verify fade finishes and Fly is properly disabled indoors
        await page.waitForFunction(
          () => !document.getElementById('fadeOverlay').classList.contains('active'),
        );
        const flyDisabledIndoors = await page.locator('#btnFly').isDisabled();
        assert.equal(flyDisabledIndoors, true, 'Fly button should be disabled indoors');

        errs.assertClean('mobile touch');
        return `overflow=${layout.overflow}px, tapWalk=${tapDist.toFixed(2)}m, 5 touch buttons >=44px`;
      } finally {
        await ctx.close();
      }
    });

    // -------------------------------------------------------------------------
    // 6. Local Searchable Asset Catalog Gallery (/web_character_viewer/catalog.html)
    // -------------------------------------------------------------------------
    await runCase('Desktop: local asset catalog gallery loads & searches musicbox', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const errs = attachErrorCollectors(page);
      try {
        await page.goto(`${server.baseUrl}/web_character_viewer/catalog.html`, {
          waitUntil: 'networkidle',
        });
        await page.waitForSelector('.card');
        const initialCards = await page.locator('.card').count();
        assert.ok(initialCards > 0, 'Catalog should render asset cards');

        await page.fill('#q', 'musicbox');
        await page.waitForTimeout(350);
        const filteredText = await page.locator('#grid').innerText();
        assert.ok(
          filteredText.includes('crafted_tropicalmusicbox'),
          'Searching musicbox should display crafted_tropicalmusicbox',
        );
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
  console.log(`\nBrowser Smoke Summary: ${passed}/${results.length} passed, ${failed} failed (${totalMs}ms)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
