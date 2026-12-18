/**
 * Sample Isolated Content Pack: `pack.tropical_music_box`
 * Demonstrates the complete future-agent creator workflow:
 *   1. Discovered via `python scripts/asset_catalog.py search musicbox` (`crafted_tropicalmusicbox`)
 *   2. Registers namespaced item, quest, untimed melody activity (using flexible Activity HUD),
 *      and an interactive shrine prop in Cloudberry Cove.
 *   3. Can be toggled OFF via `?disable=pack.tropical_music_box` or Settings/Dev Tools without
 *      breaking core, portals, or deleting player save progress (dormant state preserved!).
 */

export const TROPICAL_MUSIC_BOX_PACK_ID = 'pack.tropical_music_box';

export const TROPICAL_MUSIC_BOX_ITEMS = [
  {
    id: 'tmb.tropical_music_box',
    name: 'Tropical Music Box',
    icon: '🎶',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'crafted_tropicalmusicbox',
    targetHeight: 0.78,
    colliderRadius: 0.45,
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
        'Did you spot that cute Tropical Music Box by the sunny garden path? Try playing all 5 chimes on it!',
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
        // Helper for keyboard / automated tests
        playNextNote: playNext,
        dispose() {},
      };
    },
  };
}

export function createTropicalMusicBoxPack({ THREE = null } = {}) {
  return {
    id: TROPICAL_MUSIC_BOX_PACK_ID,
    name: 'Tropical Music Box',
    description: 'Adds the discoverable Tropical Music Box decoration, 5-note chill melody activity, and cove shrine.',
    defaultEnabled: true,
    register({ registry, assets, areaHooks }) {
      registry.registerItems(TROPICAL_MUSIC_BOX_ITEMS);
      registry.registerQuests(TROPICAL_MUSIC_BOX_QUESTS);
      registry.registerActivity(createMelodyChimeActivity());

      // Register procedural fallback for `crafted_tropicalmusicbox` if Three.js is available
      if (assets && THREE) {
        assets.registerProceduralFallback('crafted_tropicalmusicbox', () => {
          const g = new THREE.Group();
          const box = new THREE.Mesh(
            new THREE.CylinderGeometry(0.32, 0.36, 0.28, 8),
            new THREE.MeshStandardMaterial({ color: 0x9ce2ef, roughness: 0.55 }),
          );
          box.position.y = 0.14;
          box.castShadow = true;
          g.add(box);
          const lid = new THREE.Mesh(
            new THREE.CylinderGeometry(0.3, 0.3, 0.06, 8),
            new THREE.MeshStandardMaterial({ color: 0xb7e48b, roughness: 0.6 }),
          );
          lid.position.set(0, 0.45, -0.22);
          lid.rotation.x = 1.1;
          g.add(lid);
          const fig = new THREE.Mesh(
            new THREE.SphereGeometry(0.11, 10, 10),
            new THREE.MeshStandardMaterial({ color: 0x6cd19b, roughness: 0.5 }),
          );
          fig.position.y = 0.34;
          g.add(fig);
          return g;
        });
      }

      // Attach an optional ambient world prop & interactable in Cloudberry Cove
      if (areaHooks) {
        areaHooks.push({
          areaId: 'cloudberry_cove',
          async mount({ areaContainer, assets: am, getGroundHeight, addInteractable, addCollider, events }) {
            const x = 2.45;
            const z = 2.65;
            const gy = getGroundHeight(x, z);
            const prop = await am.createPropInstance('crafted_tropicalmusicbox', { targetHeight: 0.78 });
            prop.position.set(x, gy, z);
            prop.rotation.y = -0.5;
            areaContainer.add(prop);
            addCollider({ x, z, r: 0.48 });
            addInteractable({
              id: 'tmb_cove_shrine',
              x,
              z,
              radius: 1.75,
              label: 'Play Tropical Music Box',
              icon: '🎶',
              priority: 2,
              onInteract: () => {
                events.emit('activity:requestStart', { activityId: 'tmb.melody_chime' });
              },
            });
          },
        });
      }
    },
  };
}
