/**
 * Feature Pack: `pack.lucky_lantern_festival`
 * A cozy lantern gathering event in Cloudberry Cove:
 *   - Timed "Lucky Lantern Hunt" activity: chase floating golden lanterns.
 *   - Placeable `bb_lantern_visual` decoration discovered via the asset catalog.
 *   - A Pekkle quest rewarding pearls, friendship, and a lantern of your own.
 *   - An ambient glowing lantern shrine with an interactable that launches the hunt.
 *
 * The pack is fully isolated: `?disable=pack.lucky_lantern_festival` removes all
 * runtime content without touching the player's dormant save state (flags, items,
 * quest completions, or placed decorations).
 */

export const LUCKY_LANTERN_PACK_ID = 'pack.lucky_lantern_festival';

export const LUCKY_LANTERN_ITEMS = [
  {
    id: 'lucky_lantern.glowing_lantern',
    name: 'Lucky Lantern',
    icon: '🏮',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'bb_lantern_visual',
    targetHeight: 0.72,
    colliderRadius: 0.36,
    description: 'A warm little lantern from the Luck & Lantern festival. Place it around the cove!',
  },
];

export const LUCKY_LANTERN_QUESTS = [
  {
    id: 'lucky_lantern.festival_glow',
    title: 'Glow of Good Fortune',
    giverNpcId: 'pekkle',
    summary: 'Gather 8 glowing lucky lanterns in Cloudberry Cove during the Lantern Hunt.',
    objectives: [
      {
        id: 'lucky_lantern_gather',
        type: 'activity_score',
        activityId: 'lucky_lantern.lantern_hunt',
        target: 8,
        label: 'Gather 8 glowing lanterns in one Lantern Hunt',
      },
    ],
    rewards: {
      pearls: 24,
      friendship: 18,
      items: [{ id: 'lucky_lantern.glowing_lantern', count: 1 }],
    },
    dialogue: {
      offerText:
        'The Luck & Lantern festival lights are drifting all over the cove! Can you round up 8 glowing lanterns before they fade?',
      acceptLabel: '🏮 I’ll gather the glow!',
      acceptedText: 'Walk or fly through the floating lanterns to gather them — aim for at least 8!',
      reminderText: 'The lanterns are still out there! Gather 8 before the timer runs out.',
      readyText: 'Your lantern hunt was the brightest in the cove! Here’s a lantern to keep and place!',
      turnInLabel: '🏮 Accept Glowing Lantern',
      completedText: 'Place your Lucky Lantern from the Bag and watch it glow all night! 🏮',
    },
  },
];

/**
 * Timed 3D minigame built from the same ActivityRunner contract as Cloud Star Catch,
 * but with lantern-specific floating motion, a lucky combo bonus, and a score objective.
 */
export function createLanternHuntActivity({ THREE = null } = {}) {
  return {
    id: 'lucky_lantern.lantern_hunt',
    title: 'Lucky Lantern Hunt',
    subtitle: 'Gather floating lucky lanterns before the festival glow fades!',
    createInstance({ scene, state, sound, finish, getGroundHeight, getPlayBounds }) {
      if (!THREE || !scene) return null;
      const group = new THREE.Group();
      scene.add(group);

      const lanternGeo = new THREE.CylinderGeometry(0.2, 0.22, 0.36, 10);
      const glowGeo = new THREE.SphereGeometry(0.1, 8, 8);
      const haloGeo = new THREE.RingGeometry(0.26, 0.38, 20);
      const palette = [0xffc46b, 0xff91a8, 0xffd9f0, 0xa8e6ff];
      const lanterns = [];
      const bounds = getPlayBounds ? getPlayBounds() : { radius: 9.5, centerX: 0, centerZ: 0 };

      let score = 0;
      let combo = 0;
      let timeLeft = 32;
      let finished = false;

      const spawnLantern = (idx) => {
        const a = Math.random() * Math.PI * 2;
        const r = 2.2 + Math.random() * Math.max(3.5, bounds.radius - 2.5);
        const x = bounds.centerX + Math.cos(a) * r;
        const z = bounds.centerZ + Math.sin(a) * r;
        const gy = getGroundHeight ? getGroundHeight(x, z) : 0;
        const color = palette[idx % palette.length];
        const hoverY = 0.75 + (idx % 4) * 0.22;

        const holder = new THREE.Group();
        holder.position.set(x, gy, z);

        const body = new THREE.Mesh(
          lanternGeo,
          new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.75,
            roughness: 0.35,
          }),
        );
        body.position.y = hoverY;
        holder.add(body);

        const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
        glow.position.y = hoverY;
        glow.scale.set(0.7, 1.35, 0.7);
        holder.add(glow);

        const halo = new THREE.Mesh(
          haloGeo,
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.5,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = 0.05;
        holder.add(halo);

        group.add(holder);
        lanterns.push({ holder, body, x, z, gy, hoverY, phase: Math.random() * Math.PI * 2 });
      };

      const finishHunt = () => {
        if (finished) return;
        finished = true;
        const pearls = Math.max(6, score * 3 + Math.floor(combo / 3));
        state.setFlag('lucky_lantern.hunt_completed', true);
        finish({
          score,
          pearls,
          message: `Lucky Lantern Hunt finished! Gathered ${score} lantern(s) · +${pearls} Pearls! 🏮`,
        });
      };

      return {
        lanterns,
        start() {
          for (let i = 0; i < 7; i++) spawnLantern(i);
        },
        update(dt, elapsed, playerPos, playerHover) {
          if (finished) return;
          timeLeft -= dt;

          for (let i = lanterns.length - 1; i >= 0; i--) {
            const l = lanterns[i];
            l.body.rotation.y = elapsed * 1.8 + l.phase;
            l.body.position.y = l.hoverY + Math.sin(elapsed * 2.6 + l.phase) * 0.15;
            l.holder.children[1].position.y = l.body.position.y;

            const distXZ = Math.hypot(playerPos.x - l.x, playerPos.z - l.z);
            const playerMidY = playerPos.y + playerHover + 0.65;
            const lanternY = l.gy + l.body.position.y;
            if (distXZ < 1.15 && Math.abs(playerMidY - lanternY) < 1.35) {
              group.remove(l.holder);
              lanterns.splice(i, 1);
              score += 1;
              combo += 1;
              if (sound) sound.playPickup(score);
              spawnLantern(score + 7);
            }
          }

          if (timeLeft <= 0) finishHunt();
        },
        getHudState() {
          return {
            title: 'Lucky Lantern Hunt',
            statusText: `Time remaining: ${Math.max(0, Math.ceil(timeLeft))}s`,
            pills: [
              { text: `🏮 ${score} Lanterns`, accent: 'yellow' },
              { text: combo >= 3 ? `✨ Lucky x${combo}` : `⏳ ${Math.max(0, Math.ceil(timeLeft))}s`, accent: 'mint' },
            ],
            progress: { current: Math.min(score, 8), max: 8 },
            score,
            timeLeft: Math.max(0, Math.ceil(timeLeft)),
          };
        },
        finishEarly: () => finishHunt(),
        dispose() {
          scene.remove(group);
          lanternGeo.dispose();
          glowGeo.dispose();
          haloGeo.dispose();
        },
      };
    },
  };
}

export function createLuckyLanternPack({ THREE = null } = {}) {
  return {
    id: LUCKY_LANTERN_PACK_ID,
    name: 'Lucky Lantern Festival',
    description: 'Adds a floating lantern hunt, a Pekkle festival quest, a placeable lucky lantern, and a glowing cove shrine.',
    defaultEnabled: true,
    register({ registry, assets, areaHooks }) {
      registry.registerItems(LUCKY_LANTERN_ITEMS);
      registry.registerQuests(LUCKY_LANTERN_QUESTS);
      registry.registerActivity(createLanternHuntActivity({ THREE }));

      // Procedural fallback: a small glowing lantern for `?fallback=1` / missing GLB.
      if (assets && THREE) {
        assets.registerProceduralFallback('bb_lantern_visual', () => {
          const g = new THREE.Group();
          const body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.21, 0.34, 10),
            new THREE.MeshStandardMaterial({
              color: 0xffb867,
              emissive: 0xff9a3c,
              emissiveIntensity: 0.6,
              roughness: 0.4,
            }),
          );
          body.position.y = 0.2;
          body.castShadow = true;
          g.add(body);
          const glow = new THREE.Mesh(
            new THREE.SphereGeometry(0.07, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xfff3c4 }),
          );
          glow.position.y = 0.2;
          g.add(glow);
          const cap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.22, 0.22, 0.04, 10),
            new THREE.MeshStandardMaterial({ color: 0x8c5a3c, roughness: 0.6 }),
          );
          cap.position.y = 0.39;
          g.add(cap);
          return g;
        });
      }

      // Ambient glowing lantern shrine in Cloudberry Cove.
      if (areaHooks) {
        areaHooks.push({
          areaId: 'cloudberry_cove',
          async mount({ areaContainer, assets: am, getGroundHeight, addInteractable, addCollider, events }) {
            const x = -1.9;
            const z = 1.35;
            const gy = getGroundHeight(x, z);
            const prop = await am.createPropInstance('bb_lantern_visual', { targetHeight: 0.72 });
            prop.position.set(x, gy, z);
            prop.rotation.y = 0.35;
            areaContainer.add(prop);
            addCollider({ x, z, r: 0.4 });
            addInteractable({
              id: 'lucky_lantern_cove_shrine',
              x,
              z,
              radius: 1.8,
              label: 'Start Lucky Lantern Hunt',
              icon: '🏮',
              priority: 2,
              onInteract: () => {
                events.emit('activity:requestStart', { activityId: 'lucky_lantern.lantern_hunt' });
              },
            });
          },
        });
      }
    },
  };
}
