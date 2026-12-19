/**
 * Lantern Sky Festival — pure gameplay logic (zero Three.js / DOM dependencies).
 *
 * Lanterns rise from the beach, sway on the breeze, and drift away if nobody
 * catches them. Catching a lantern scores points and fills the Wish Meter;
 * golden lanterns are worth triple. Fill the Wish Meter (8 points) to grant
 * a wish and end the festival early in a shower of sparkles — or let the
 * 45-second timer run out for a normal finish.
 *
 * This module is intentionally framework-free so `npm test` can drive the
 * full simulation deterministically with a seeded RNG, exactly like the
 * core simulation tests do for quests and saves.
 */

export const LANTERN_FESTIVAL_PACK_ID = 'pack.lantern_festival';
export const LANTERN_FESTIVAL_ACTIVITY_ID = 'lf.lantern_sky_festival';
export const LANTERN_FESTIVAL_QUEST_ID = 'lf.lantern_sky_festival';

export const LANTERN_FESTIVAL_CONFIG = Object.freeze({
  duration: 45,
  spawnInterval: 1.1,
  maxActive: 6,
  riseSpeed: 0.95,
  startHeight: 0.7,
  escapeHeight: 7.4,
  catchRadiusXZ: 1.3,
  catchWindowY: 1.6,
  goldenChance: 0.18,
  goldenValue: 3,
  normalValue: 1,
  wishThreshold: 8,
  basePearls: 8,
  pearlPerPoint: 2,
  wishBonusPearls: 25,
  wishFlag: 'lf.wish_granted',
  bestScoreFlag: 'lf.best_score',
});

export const LANTERN_FESTIVAL_ITEMS = [
  {
    id: 'lf.lucky_pillow',
    name: 'Lucky Lantern Pillow',
    icon: '🏮',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'luckandlanterns_lucky_pillow_visual',
    targetHeight: 0.32,
    colliderRadius: 0.5,
    description: 'A squishy Luck & Lanterns pillow for cozy festival naps.',
  },
  {
    id: 'lf.lucky_seat',
    name: 'Lucky Lantern Seat',
    icon: '🪑',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'luckandlanterns_lucky_seat_visual',
    targetHeight: 0.51,
    colliderRadius: 0.5,
    description: 'A tiny festival seat with a lucky lantern motif.',
  },
  {
    id: 'lf.days24_lantern',
    name: 'Days 24 Lantern',
    icon: '🏮',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'decor_days24_lantern',
    targetHeight: 0.88,
    colliderRadius: 0.45,
    description: 'A hand-painted festival lantern that glows at dusk.',
  },
  {
    id: 'lf.jack_o_lantern',
    name: "Crafted Jack-o'-Lantern",
    icon: '🎃',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'crafted_jackolantern',
    targetHeight: 1.09,
    colliderRadius: 0.55,
    description: 'A cheerfully carved pumpkin lantern from the festival fair.',
  },
  {
    id: 'lf.silver_lantern',
    name: 'Silver Lantern',
    icon: '🏮',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'silverlanternvisual',
    targetHeight: 1.06,
    colliderRadius: 1.2,
    description: 'A wide silver festival lantern that lights up the whole plaza.',
  },
  {
    id: 'lf.pedestal_lantern',
    name: 'Pedestal Lantern',
    icon: '🕯️',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'decor_spoo23_pedestal_lantern',
    targetHeight: 2.53,
    colliderRadius: 0.55,
    description: 'A tall pedestal lantern for grand festival entrances.',
  },
  {
    id: 'lf.lantern_chest',
    name: 'Silver Lantern Treasure Chest',
    icon: '🧰',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'silverlanterntreasurechestvisual',
    targetHeight: 1.06,
    colliderRadius: 0.45,
    description: 'A treasure chest trimmed with silver lanterns — what could be inside?',
  },
  {
    id: 'lf.ccourt_star',
    name: 'Crystal Court Star',
    icon: '⭐',
    category: 'decoration',
    giftable: false,
    placeable: true,
    propSlug: 'decor_ccourt_star',
    targetHeight: 1.04,
    colliderRadius: 0.5,
    description: 'A sparkling Crystal Court star from the festival sky.',
  },
  {
    id: 'lf.stardust',
    name: 'Stardust',
    icon: '✨',
    category: 'forage',
    giftable: true,
    placeable: false,
    propSlug: 'stardustpickupvisual',
    targetHeight: 0.6,
    description: 'A pinch of festival stardust — friends love a sprinkle of magic.',
  },
  {
    id: 'lf.star_pickup',
    name: 'Festival Star',
    icon: '⭐',
    category: 'forage',
    giftable: true,
    placeable: false,
    propSlug: 'starpickupvisual',
    targetHeight: 0.72,
    description: 'A bright festival star that fell from the lantern sky.',
  },
];

export const LANTERN_FESTIVAL_QUESTS = [
  {
    id: LANTERN_FESTIVAL_QUEST_ID,
    title: 'Lantern Sky Festival',
    giverNpcId: 'pompompurin',
    summary: 'Catch at least 6 rising lanterns in the Lantern Sky Festival at Starlight Beach!',
    objectives: [
      {
        id: 'catch_6_lanterns',
        type: 'activity_score',
        activityId: LANTERN_FESTIVAL_ACTIVITY_ID,
        target: 6,
        label: 'Score 6+ in the Lantern Sky Festival',
      },
    ],
    rewards: {
      pearls: 60,
      friendship: 25,
      items: [
        { id: 'lf.lucky_pillow', count: 1 },
        { id: 'lf.lucky_seat', count: 1 },
        { id: 'lf.days24_lantern', count: 1 },
        { id: 'lf.jack_o_lantern', count: 1 },
        { id: 'lf.silver_lantern', count: 1 },
        { id: 'lf.pedestal_lantern', count: 1 },
        { id: 'lf.lantern_chest', count: 1 },
        { id: 'lf.ccourt_star', count: 1 },
      ],
      outfits: ['friendshipfestival_50s'],
    },
    dialogue: {
      offerText:
        'Cinnamoroll!! The Lantern Sky Festival is tonight at Starlight Beach! Paper lanterns rise into the sky and drift away — catch 6 of them and I’ll shower you with festival treasures!',
      acceptLabel: 'Let’s light up the sky! 🏮',
      acceptedText:
        'Head to the lantern plaza on Starlight Beach and tap the glowing shrine! Catch lanterns before they float away — golden ones are worth triple!',
      reminderText:
        'The lanterns are rising! Catch at least 6 before they drift away — fill the Wish Meter for a bonus!',
      readyText:
        'Whoaaa, you caught so many lanterns!! The whole sky is glowing because of you! Ready for your festival treasure?',
      turnInLabel: '🏮 Claim Festival Treasure',
      completedText:
        'Here’s your whole festival haul — a Lucky Pillow, Lucky Seat, lanterns, a treasure chest, a Crystal Court Star, Pearls, and the Friendship Festival 50s outfit! ✨',
    },
  },
];

export function createLanternFestivalState(config = LANTERN_FESTIVAL_CONFIG) {
  return {
    config,
    elapsed: 0,
    timeLeft: config.duration,
    score: 0,
    wishPoints: 0,
    caught: 0,
    goldenCaught: 0,
    missed: 0,
    spawned: 0,
    nextSpawnAt: 0,
    nextId: 1,
    active: [],
    finished: false,
    wishGranted: false,
  };
}

export function spawnLantern(state, rng = Math.random, bounds = { centerX: 0, centerZ: 0.5, radius: 9.2 }, getGroundHeight = () => 0) {
  const cfg = state.config;
  const angle = rng() * Math.PI * 2;
  const radius = 1.8 + rng() * Math.max(3.5, bounds.radius - 3.3);
  const x = bounds.centerX + Math.cos(angle) * radius;
  const z = bounds.centerZ + Math.sin(angle) * radius;
  const golden = rng() < cfg.goldenChance;
  const lantern = {
    id: state.nextId++,
    baseX: x,
    baseZ: z,
    x,
    z,
    gy: getGroundHeight(x, z),
    y: cfg.startHeight,
    age: 0,
    riseSpeed: cfg.riseSpeed * (0.88 + rng() * 0.24),
    swayPhase: rng() * Math.PI * 2,
    swayAmp: 0.25 + rng() * 0.25,
    swayFreq: 1.2 + rng() * 0.8,
    golden,
    value: golden ? cfg.goldenValue : cfg.normalValue,
  };
  state.active.push(lantern);
  state.spawned += 1;
  return lantern;
}

export function updateLanternFestival(
  state,
  dt,
  playerPos = { x: 0, y: 0, z: 0 },
  playerHover = 0,
  rng = Math.random,
  bounds = { centerX: 0, centerZ: 0.5, radius: 9.2 },
  getGroundHeight = () => 0,
) {
  const events = [];
  if (state.finished || dt <= 0) return events;
  const cfg = state.config;

  state.elapsed += dt;
  state.timeLeft = Math.max(0, cfg.duration - state.elapsed);

  // Spawn rising lanterns on a steady cadence until the timer runs out.
  while (state.nextSpawnAt <= state.elapsed && state.active.length < cfg.maxActive && state.elapsed < cfg.duration) {
    const lantern = spawnLantern(state, rng, bounds, getGroundHeight);
    events.push({ type: 'spawned', lantern });
    state.nextSpawnAt += cfg.spawnInterval;
  }

  const playerMidY = playerPos.y + playerHover + 0.65;
  for (let i = state.active.length - 1; i >= 0; i--) {
    const lantern = state.active[i];
    lantern.age += dt;
    lantern.y = cfg.startHeight + lantern.riseSpeed * lantern.age;
    lantern.x = lantern.baseX + Math.sin(state.elapsed * lantern.swayFreq + lantern.swayPhase) * lantern.swayAmp;
    lantern.z = lantern.baseZ + Math.cos(state.elapsed * lantern.swayFreq * 0.8 + lantern.swayPhase) * lantern.swayAmp * 0.6;

    const distXZ = Math.hypot(playerPos.x - lantern.x, playerPos.z - lantern.z);
    if (distXZ < cfg.catchRadiusXZ && Math.abs(playerMidY - lantern.y) < cfg.catchWindowY) {
      state.active.splice(i, 1);
      state.score += lantern.value;
      state.wishPoints += lantern.value;
      state.caught += 1;
      if (lantern.golden) state.goldenCaught += 1;
      events.push({ type: 'caught', lantern });
      continue;
    }
    if (lantern.y > cfg.escapeHeight) {
      state.active.splice(i, 1);
      state.missed += 1;
      events.push({ type: 'escaped', lantern });
    }
  }

  if (!state.wishGranted && state.wishPoints >= cfg.wishThreshold) {
    state.wishGranted = true;
    events.push({ type: 'wish' });
  }

  if (state.wishGranted || state.timeLeft <= 0) {
    state.finished = true;
    events.push({ type: 'finished' });
  }
  return events;
}

export function finishLanternFestival(state) {
  const cfg = state.config;
  const pearls = cfg.basePearls + state.score * cfg.pearlPerPoint + (state.wishGranted ? cfg.wishBonusPearls : 0);
  const message = state.wishGranted
    ? `✨ WISH GRANTED! You caught ${state.caught} lantern(s) (${state.goldenCaught} golden) and filled the Wish Meter! +${pearls} Pearls!`
    : `Lantern Sky Festival finished! Caught ${state.caught} lantern(s) (${state.goldenCaught} golden) · +${pearls} Pearls!`;
  return { score: state.score, pearls, message, wishGranted: state.wishGranted, bestScore: state.score };
}
