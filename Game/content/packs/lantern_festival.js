/**
 * Feature Pack: `pack.lantern_festival` — "Lantern Sky Festival" 🏮
 *
 * A brand-new, unique festival activity built from real HKIA assets:
 *   1. Discovered via `python scripts/asset_catalog.py search lantern`
 *      (`bb_lantern_visual`, `silverlanternvisual`, `decor_days24_lantern`,
 *      `decor_spoo23_pedestal_lantern`, `crafted_jackolantern`,
 *      `silverlanterntreasurechestvisual`, `luckandlanterns_lucky_*`,
 *      `decor_ccourt_star`, `decor_cloud_twinstar`,
 *      `bday_cinnamoroll_balloonsthemed`, `stardustpickupvisual`,
 *      `starpickupvisual`) and extracted with `asset_catalog.py extract`.
 *   2. Registers 10 namespaced items (8 placeable festival treasures + 2
 *      giftable forageables), a Pompompurin quest, and a timed 3D activity
 *      where paper lanterns rise, sway, and drift away — catch them before
 *      they escape, fill the Wish Meter (8 points) to grant a wish early.
 *   3. Mounts a real-HKIA festival plaza on Starlight Beach: twin-star arch,
 *      balloon arch, lantern poles, and a glowing shrine interactable.
 *   4. Can be toggled OFF via `?disable=pack.lantern_festival` or Settings
 *      without breaking core, portals, or deleting player save progress
 *      (dormant state preserved!). Every prop has a procedural fallback so
 *      `?fallback=1` works with zero local files.
 *
 * Pure simulation lives in `lantern_festival_logic.js` (Node-testable);
 * this file only adapts it to Three.js rendering + the pack contract.
 * THREE is injected (never imported at module top) so Node validation can
 * load this pack without a WebGL runtime — same pattern as the music box.
 */
import {
  LANTERN_FESTIVAL_PACK_ID,
  LANTERN_FESTIVAL_ACTIVITY_ID,
  LANTERN_FESTIVAL_ITEMS,
  LANTERN_FESTIVAL_QUESTS,
  LANTERN_FESTIVAL_CONFIG,
  createLanternFestivalState,
  updateLanternFestival,
  finishLanternFestival,
} from './lantern_festival_logic.js';

export {
  LANTERN_FESTIVAL_PACK_ID,
  LANTERN_FESTIVAL_ACTIVITY_ID,
  LANTERN_FESTIVAL_ITEMS,
  LANTERN_FESTIVAL_QUESTS,
};

const LANTERN_COLORS = [0xff9ec8, 0xffd166, 0x8be7ff, 0xc9b3ff, 0xff8a80, 0xa8e6a1];
const GOLDEN_COLOR = 0xffc93c;

function buildLanternMesh(THREE, golden) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: golden ? GOLDEN_COLOR : LANTERN_COLORS[Math.floor(Math.random() * LANTERN_COLORS.length)],
    emissive: golden ? GOLDEN_COLOR : 0xffb84d,
    emissiveIntensity: golden ? 0.85 : 0.45,
    roughness: 0.45,
  });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), bodyMat);
  body.scale.set(1, 1.18, 1);
  body.castShadow = true;
  group.add(body);

  const capMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.7 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.09, 10), capMat);
  top.position.y = 0.42;
  group.add(top);
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.09, 10), capMat);
  bottom.position.y = -0.42;
  group.add(bottom);

  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(0.52, 12, 10),
    new THREE.MeshBasicMaterial({ color: golden ? GOLDEN_COLOR : 0xffd9a0, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  group.add(glow);

  if (golden) {
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({ color: GOLDEN_COLOR, emissive: GOLDEN_COLOR, emissiveIntensity: 0.9, roughness: 0.2 }),
    );
    star.position.y = 0.62;
    group.add(star);
  }
  return group;
}

export function createLanternSkyFestivalActivity({ THREE = null } = {}) {
  return {
    id: LANTERN_FESTIVAL_ACTIVITY_ID,
    title: 'Lantern Sky Festival',
    subtitle: 'Catch rising paper lanterns before they drift away — fill the Wish Meter!',
    createInstance({ scene, state, sound, getGroundHeight, getPlayBounds, finish }) {
      const group = new THREE.Group();
      scene.add(group);
      const sim = createLanternFestivalState();
      const bounds = getPlayBounds ? getPlayBounds() : { centerX: 0, centerZ: 0.5, radius: 9.2 };
      const ground = getGroundHeight || (() => 0);
      const meshes = new Map(); // lantern.id -> THREE.Group

      const syncMeshes = () => {
        const seen = new Set();
        for (const lantern of sim.active) {
          seen.add(lantern.id);
          let mesh = meshes.get(lantern.id);
          if (!mesh) {
            mesh = buildLanternMesh(THREE, lantern.golden);
            meshes.set(lantern.id, mesh);
            group.add(mesh);
          }
          mesh.position.set(lantern.x, lantern.gy + lantern.y, lantern.z);
          mesh.rotation.y += 0.02;
        }
        for (const [id, mesh] of meshes) {
          if (!seen.has(id)) {
            group.remove(mesh);
            meshes.delete(id);
          }
        }
      };

      return {
        start() {},
        update(dt, elapsed, playerPos, playerHover) {
          if (sim.finished) return;
          const events = updateLanternFestival(sim, dt, playerPos, playerHover, Math.random, bounds, ground);
          for (const ev of events) {
            if (ev.type === 'caught') {
              sound.playPickup(sim.caught + (ev.lantern.golden ? 3 : 0));
              if (ev.lantern.golden) sound.playOutfitSparkle();
            } else if (ev.type === 'escaped') {
              sound.playTone(220, { duration: 0.18, type: 'sine', volume: 0.05, slideTo: 160 });
            } else if (ev.type === 'wish') {
              sound.playQuestFanfare();
            }
          }
          syncMeshes();
          if (sim.finished) {
            const summary = finishLanternFestival(sim);
            state.setFlag(LANTERN_FESTIVAL_CONFIG.wishFlag, sim.wishGranted);
            state.setFlag(LANTERN_FESTIVAL_CONFIG.bestScoreFlag, sim.score);
            finish(summary);
          }
        },
        getHudState() {
          return {
            title: 'Lantern Sky Festival',
            score: sim.score,
            timeLeft: Math.max(0, Math.ceil(sim.timeLeft)),
            pills: [
              { text: `🏮 ${sim.caught} caught`, accent: 'mint' },
              {
                text: `✨ Wish ${Math.min(sim.wishPoints, LANTERN_FESTIVAL_CONFIG.wishThreshold)}/${LANTERN_FESTIVAL_CONFIG.wishThreshold}`,
                accent: sim.wishGranted ? 'primary' : undefined,
              },
              { text: `⭐ ${sim.goldenCaught} golden` },
            ],
            progress: { current: Math.min(sim.wishPoints, LANTERN_FESTIVAL_CONFIG.wishThreshold), max: LANTERN_FESTIVAL_CONFIG.wishThreshold },
            statusText: sim.wishGranted
              ? '✨ Wish granted!'
              : sim.active.length
                ? `${sim.active.length} lantern(s) rising…`
                : 'Lanterns rising…',
          };
        },
        // Test helper (mirrors the melody pack's playNextNote pattern)
        getSimState() {
          return { ...sim, active: sim.active.map((l) => ({ ...l })) };
        },
        dispose() {
          scene.remove(group);
          meshes.clear();
        },
      };
    },
  };
}

function registerLanternFestivalFallbacks(THREE, assets) {
  const pole = (color, height = 3.6) => () => {
    const g = new THREE.Group();
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.12, height, 8),
      new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.8 }),
    );
    post.position.y = height / 2;
    post.castShadow = true;
    g.add(post);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 12, 10),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.45 }),
    );
    lamp.position.y = height + 0.3;
    lamp.scale.set(1, 1.18, 1);
    g.add(lamp);
    return g;
  };
  const star = (color) => () => {
    const g = new THREE.Group();
    const s = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.5, 0),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, roughness: 0.3 }),
    );
    s.position.y = 0.55;
    s.scale.set(1, 1.2, 0.55);
    s.castShadow = true;
    g.add(s);
    return g;
  };
  const pillow = (color) => () => {
    const g = new THREE.Group();
    const p = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.3, 0.95),
      new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
    );
    p.position.y = 0.15;
    p.castShadow = true;
    g.add(p);
    return g;
  };
  const lanternBall = (color, r = 0.42) => () => {
    const g = new THREE.Group();
    const b = new THREE.Mesh(
      new THREE.SphereGeometry(r, 14, 12),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, roughness: 0.45 }),
    );
    b.position.y = r;
    b.scale.set(1, 1.18, 1);
    b.castShadow = true;
    g.add(b);
    return g;
  };

  assets.registerProceduralFallback('bb_lantern_visual', pole(0xffd166));
  assets.registerProceduralFallback('bb_lantern_off', pole(0x9a8f7a));
  assets.registerProceduralFallback('silverlanternvisual', pole(0xdfe9f5, 1.1));
  assets.registerProceduralFallback('decor_days24_lantern', lanternBall(0xff9ec8));
  assets.registerProceduralFallback('decor_spoo23_pedestal_lantern', pole(0xffb84d, 2.5));
  assets.registerProceduralFallback('crafted_jackolantern', lanternBall(0xff9a3c, 0.5));
  assets.registerProceduralFallback('silverlanterntreasurechestvisual', () => {
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.4, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.8 }),
    );
    box.position.y = 0.2;
    box.castShadow = true;
    g.add(box);
    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.14, 0.42),
      new THREE.MeshStandardMaterial({ color: 0xdfe9f5, roughness: 0.4, metalness: 0.5 }),
    );
    lid.position.y = 0.47;
    g.add(lid);
    return g;
  });
  assets.registerProceduralFallback('luckandlanterns_lucky_pillow_visual', pillow(0xffd166));
  assets.registerProceduralFallback('luckandlanterns_lucky_seat_visual', () => {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.14, 0.8),
      new THREE.MeshStandardMaterial({ color: 0xff9ec8, roughness: 0.85 }),
    );
    seat.position.y = 0.45;
    seat.castShadow = true;
    g.add(seat);
    for (const [x, z] of [[-0.38, -0.32], [0.38, -0.32], [-0.38, 0.32], [0.38, 0.32]]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 0.45, 8),
        new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.8 }),
      );
      leg.position.set(x, 0.225, z);
      g.add(leg);
    }
    return g;
  });
  assets.registerProceduralFallback('decor_ccourt_star', star(0xffe46b));
  assets.registerProceduralFallback('decor_cloud_twinstar', () => {
    const g = new THREE.Group();
    for (const x of [-1.2, 1.2]) {
      const s = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.55, 0),
        new THREE.MeshStandardMaterial({ color: 0xffe46b, emissive: 0xffe46b, emissiveIntensity: 0.5, roughness: 0.3 }),
      );
      s.position.set(x, 1.1, 0);
      s.scale.set(1, 1.2, 0.55);
      s.castShadow = true;
      g.add(s);
    }
    return g;
  });
  assets.registerProceduralFallback('bday_cinnamoroll_balloonsthemed', () => {
    const g = new THREE.Group();
    const colors = [0xff9ec8, 0x8be7ff, 0xffe46b, 0xc9b3ff, 0xa8e6a1];
    colors.forEach((color, i) => {
      const b = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 12, 10),
        new THREE.MeshStandardMaterial({ color, roughness: 0.35 }),
      );
      const a = (i / colors.length) * Math.PI * 2;
      b.position.set(Math.cos(a) * 1.1, 1.5 + (i % 2) * 0.35, Math.sin(a) * 1.1);
      b.scale.set(1, 1.15, 1);
      b.castShadow = true;
      g.add(b);
    });
    return g;
  });
  assets.registerProceduralFallback('stardustpickupvisual', star(0xffe46b));
  assets.registerProceduralFallback('starpickupvisual', star(0xffd166));
}

export function createLanternFestivalPack({ THREE = null } = {}) {
  return {
    id: LANTERN_FESTIVAL_PACK_ID,
    name: 'Lantern Sky Festival',
    description:
      'Adds the Lantern Sky Festival activity, Pompompurin quest, 10 festival treasures, and a real-HKIA lantern plaza on Starlight Beach.',
    defaultEnabled: true,
    register({ registry, assets, areaHooks }) {
      registry.registerItems(LANTERN_FESTIVAL_ITEMS);
      registry.registerQuests(LANTERN_FESTIVAL_QUESTS);
      registry.registerActivity(createLanternSkyFestivalActivity({ THREE }));

      if (assets && THREE) {
        registerLanternFestivalFallbacks(THREE, assets);
      }

      if (areaHooks) {
        areaHooks.push({
          areaId: 'starlight_beach',
          async mount({ areaContainer, assets: am, getGroundHeight, addInteractable, addCollider, events }) {
            // Festival plaza: twin-star arch + balloon arch framing the shrine.
            const arch = await am.createPropInstance('decor_cloud_twinstar', { targetHeight: 2.7 });
            arch.position.set(0, getGroundHeight(0, 2.2), 2.2);
            areaContainer.add(arch);
            addCollider({ x: 0, z: 2.2, r: 1.6 });

            const balloons = await am.createPropInstance('bday_cinnamoroll_balloonsthemed', { targetHeight: 2.6 });
            balloons.position.set(-3.4, getGroundHeight(-3.4, 1.2), 1.2);
            balloons.rotation.y = 0.6;
            areaContainer.add(balloons);
            addCollider({ x: -3.4, z: 1.2, r: 1.3 });

            // Lantern poles flanking the plaza (real HKIA bb_lantern_visual).
            for (const [x, z, rot] of [[-2.2, 3.4, 0.4], [2.2, 3.4, -0.4], [-2.2, -1.6, -0.3], [2.2, -1.6, 0.3]]) {
              const pole = await am.createPropInstance('bb_lantern_visual', { targetHeight: 3.6 });
              pole.position.set(x, getGroundHeight(x, z), z);
              pole.rotation.y = rot;
              areaContainer.add(pole);
              addCollider({ x, z, r: 0.45 });
            }

            // Glowing shrine: the festival start point.
            const shrine = await am.createPropInstance('silverlanternvisual', { targetHeight: 1.06 });
            shrine.position.set(0, getGroundHeight(0, 0.6), 0.6);
            areaContainer.add(shrine);
            addCollider({ x: 0, z: 0.6, r: 1.2 });

            addInteractable({
              id: 'lf_festival_shrine',
              x: 0,
              z: 0.6,
              radius: 2.1,
              label: 'Start Lantern Sky Festival',
              icon: '🏮',
              priority: 2,
              onInteract: () => {
                events.emit('activity:requestStart', { activityId: LANTERN_FESTIVAL_ACTIVITY_ID });
              },
            });
          },
        });
      }
    },
  };
}
