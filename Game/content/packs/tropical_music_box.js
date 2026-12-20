/**
 * Sample Isolated Content Pack: `pack.tropical_music_box`
 * Migrated onto the Named Expansion Plot API (`cove.music_nook` at `(3.2, 7.4)`).
 * Demonstrates the complete future-agent creator workflow:
 *   1. Claims reserved plot `cove.music_nook` via `ctx.areaManager.claimPlot(...)`
 *   2. Registers namespaced item, quest, untimed melody activity (flexible Activity HUD),
 *      and procedural fallback for `crafted_tropicalmusicbox`.
 *   3. Can be toggled OFF via `?disable=pack.tropical_music_box` or Settings/Dev Tools,
 *      leaving a clean natural garden clearing with zero leftover shrine, collider, quest,
 *      activity, or UI while preserving dormant save progress.
 */

export const TROPICAL_MUSIC_BOX_PACK_ID = 'pack.tropical_music_box';
export const TROPICAL_MUSIC_BOX_PLOT_ID = 'cove.music_nook';

export const TROPICAL_MUSIC_BOX_ITEMS = [
  {
    id: 'tmb.tropical_music_box',
    name: 'Tropical Music Box',
    icon: '🎶',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'crafted_tropicalmusicbox',
    sizing: { mode: 'height', target: 0.92 },
    colliderRadius: 0.38,
    description: 'Hand-crafted beach music box with a dancing Nul figurine inside.',
  },
];

export const TROPICAL_MUSIC_BOX_QUESTS = [
  {
    id: 'tmb.sound_of_the_cove',
    title: 'Melody of the Cove',
    giverNpcId: 'pekkle',
    summary: 'Play all 5 sunny notes on the Tropical Music Box in Cloudberry Cove.',
    objectives: [
      {
        id: 'tmb_play_melody',
        type: 'flag',
        flag: 'tmb.played_full_melody',
        label: 'Complete the 5-note Tropical Melody Chime',
      },
    ],
    rewards: {
      pearls: 20,
      friendship: 15,
      items: [{ id: 'tmb.tropical_music_box', count: 1 }],
    },
    dialogue: {
      offerText:
        'Did you spot that cute Tropical Music Box in the sunny music nook south of the plaza? Try playing all 5 chimes on it!',
      acceptLabel: 'Ooh, I’ll play a tune!',
      acceptedText: 'Walk up to the Tropical Music Box (or launch it from Explore) and chime all 5 notes!',
      reminderText: 'Play all 5 chimes on the Tropical Music Box to finish the tune!',
      readyText: 'That little island melody was SO relaxing!! Here — take your very own Tropical Music Box!',
      turnInLabel: '🎶 Accept Tropical Music Box',
      completedText: 'Place it in your Cottage or on the beach anytime from your Bag! 🎶',
    },
  },
];

/**
 * Untimed, non-score-based cozy minigame proving the flexible Activity HUD!
 */
export function createMelodyChimeActivity() {
  const MELODY_NOTES = [
    { name: 'C5', freq: 523.25 },
    { name: 'E5', freq: 659.25 },
    { name: 'G5', freq: 783.99 },
    { name: 'A5', freq: 880.0 },
    { name: 'C6', freq: 1046.5 },
  ];

  return {
    id: 'tmb.melody_chime',
    title: 'Tropical Melody Chime',
    subtitle: 'Tap Play Note to chime a relaxing 5-note island tune (no timer!)',
    createInstance({ state, sound, finish }) {
      let step = 0;
      let done = false;

      const playNext = () => {
        if (done) return;
        const note = MELODY_NOTES[step];
        if (sound && note) {
          sound.playTone(note.freq, { duration: 0.32, type: 'triangle', volume: 0.1 });
          sound.playTone(note.freq * 1.5, { duration: 0.25, type: 'sine', volume: 0.05, delay: 0.06 });
        }
        step += 1;
        if (step >= MELODY_NOTES.length) {
          done = true;
          state.setFlag('tmb.played_full_melody', true);
          finish({
            score: MELODY_NOTES.length,
            pearls: 10,
            message: 'Played the full Tropical Melody! Earned +10 Pearls! 🎶',
          });
        }
      };

      return {
        start() {},
        update() {},
        getHudState() {
          const nextNote = MELODY_NOTES[step]?.name || '✓';
          return {
            title: 'Tropical Melody Chime',
            pills: [{ text: `🎵 ${step}/${MELODY_NOTES.length} Notes`, accent: 'mint' }],
            progress: { current: step, max: MELODY_NOTES.length },
            primaryAction: done ? null : { label: `Play ${nextNote}`, onClick: playNext },
          };
        },
        playNextNote: playNext,
        dispose() {},
      };
    },
  };
}

export function mountTropicalMusicBox(ctx) {
  const plot = ctx.areaManager.claimPlot({
    plotId: TROPICAL_MUSIC_BOX_PLOT_ID,
    ownerId: TROPICAL_MUSIC_BOX_PACK_ID,
    footprintRadius: 0.75,
    height: 1.10,
    tags: ['music'],
  });

  plot.placeProp({
    slug: 'crafted_tropicalmusicbox',
    localX: 0,
    localZ: 0,
    footprintRadius: 0.45,
    sizing: { mode: 'height', target: 0.92 },
  });

  plot.addCollider({
    type: 'circle',
    localX: 0,
    localZ: 0,
    r: 0.38,
    blocksFlight: false,
    height: 0.92,
  });

  plot.addInteractable({
    id: 'tmb.music_box_shrine',
    localX: 0,
    localZ: 0,
    radius: 1.85,
    label: 'Play Tropical Music Box',
    icon: '🎶',
    priority: 2,
    activityId: 'tmb.melody_chime',
    onInteract: () => {
      ctx.events.emit('activity:requestStart', { activityId: 'tmb.melody_chime' });
    },
  });

  return () => plot.dispose();
}

export function createTropicalMusicBoxPack({ THREE = null } = {}) {
  return {
    id: TROPICAL_MUSIC_BOX_PACK_ID,
    name: 'Tropical Music Box',
    description: 'Adds the discoverable Tropical Music Box decoration, 5-note chill melody activity, and cove music nook.',
    defaultEnabled: true,
    register({ registry, assets, areaHooks }) {
      registry.registerItems(TROPICAL_MUSIC_BOX_ITEMS);
      registry.registerQuests(TROPICAL_MUSIC_BOX_QUESTS);
      registry.registerActivity(createMelodyChimeActivity());

      // Register procedural fallback for `crafted_tropicalmusicbox` if Three.js is available
      if (assets && THREE) {
        assets.registerProceduralFallback('crafted_tropicalmusicbox', () => {
          const g = new THREE.Group();
          const base = new THREE.Mesh(
            new THREE.BoxGeometry(0.56, 0.32, 0.56),
            new THREE.MeshStandardMaterial({ color: 0x9ce2ef, roughness: 0.5 }),
          );
          base.position.y = 0.16;
          base.castShadow = true;
          g.add(base);

          const trim = new THREE.Mesh(
            new THREE.BoxGeometry(0.60, 0.06, 0.60),
            new THREE.MeshStandardMaterial({ color: 0xffe49c, roughness: 0.45 }),
          );
          trim.position.y = 0.32;
          g.add(trim);

          const lid = new THREE.Mesh(
            new THREE.BoxGeometry(0.54, 0.05, 0.48),
            new THREE.MeshStandardMaterial({ color: 0xb7e48b, roughness: 0.55 }),
          );
          lid.position.set(0, 0.56, -0.24);
          lid.rotation.x = 1.15;
          lid.castShadow = true;
          g.add(lid);

          const noteStem = new THREE.Mesh(
            new THREE.CylinderGeometry(0.03, 0.03, 0.34, 8),
            new THREE.MeshStandardMaterial({ color: 0xff8bb7, emissive: 0xff6da5, emissiveIntensity: 0.25 }),
          );
          noteStem.position.set(0.06, 0.52, 0);
          g.add(noteStem);

          const noteHead = new THREE.Mesh(
            new THREE.SphereGeometry(0.10, 10, 10),
            new THREE.MeshStandardMaterial({ color: 0xff8bb7, emissive: 0xff6da5, emissiveIntensity: 0.25 }),
          );
          noteHead.position.set(0, 0.40, 0);
          g.add(noteHead);
          return g;
        });
      }

      // Mount cleanly onto the reserved Named Expansion Plot `cove.music_nook`
      if (areaHooks) {
        areaHooks.push({
          areaId: 'cloudberry_cove',
          packId: TROPICAL_MUSIC_BOX_PACK_ID,
          plotId: TROPICAL_MUSIC_BOX_PLOT_ID,
          mount(ctx) {
            return mountTropicalMusicBox(ctx);
          },
        });
      }
    },
  };
}
