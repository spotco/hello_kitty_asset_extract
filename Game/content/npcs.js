/**
 * Data-driven NPC definitions — schedule/area placement, GLB visual, favorite gifts,
 * quest links, and branching dialogue options.
 */
export const NPCS = [
  {
    id: 'pekkle',
    name: 'Pekkle',
    role: 'Cloudberry Cove Neighbor',
    glbUrl: '/extracted/characters/pekkle/character.glb',
    scale: 1.28,
    areaId: 'cloudberry_cove',
    position: [4.15, -0.65],
    baseYaw: -0.65,
    favoriteItems: ['cloudberry', 'cinnamon_roll'],
    questIds: ['pekkle_cloudberries'],
    greeting: (friend) =>
      friend.level >= 2
        ? 'Hey bestie Cinnamoroll! The cloudberries smell extra sweet today — wanna go explore?'
        : 'Hey Cinnamoroll! Beautiful sunny day in Cloudberry Cove, huh?',
    favoriteGiftLine: 'Whoa, for me?! That’s my absolute favorite! Thank you, Cinnamoroll!',
    normalGiftLine: 'Aww, thanks a bunch! I’ll treasure this!',
    branches: [
      {
        label: '🗺️ Where should I explore?',
        responseText:
          'Try stepping through your turquoise cottage door to decorate inside, or stroll down the southern wooden pier to visit Hello Kitty & Pompompurin at Starlight Beach!',
      },
      {
        label: '✨ Play Cloud Star Catch!',
        accent: 'primary',
        action: { type: 'start_activity', activityId: 'star_catch' },
      },
    ],
  },
  {
    id: 'mymelody',
    name: 'My Melody',
    role: 'Cozy Decorator',
    glbUrl: '/extracted/characters/mymelody/character.glb',
    scale: 1.22,
    areaId: 'cloudberry_cove',
    position: [-5.3, 4.9],
    baseYaw: 0.72,
    favoriteItems: ['cloudberry', 'cinnamon_roll'],
    questIds: ['mymelody_decorate'],
    greeting: () =>
      'Hello Cinnamoroll! Everything looks so pretty when we place planters and lamps around the cove and inside your cottage!',
    favoriteGiftLine: 'Oh my goodness, how sweet of you! You always know how to brighten my day! 💖',
    branches: [
      {
        label: '🏡 How do I decorate?',
        responseText:
          'Open your Bag, tap "Place" on any decoration like your Cinnamoroll Planter or Cafe Sign, press R to rotate, and click or press E to place it! Everything stays saved!',
      },
    ],
  },
  {
    id: 'hellokitty',
    name: 'Hello Kitty',
    role: 'Starlight Beach Baker',
    glbUrl: '/extracted/characters/hellokitty/character.glb',
    scale: 1.22,
    areaId: 'starlight_beach',
    position: [-2.8, -1.6],
    baseYaw: 0.45,
    favoriteItems: ['seashell', 'cinnamon_roll', 'cloudberry'],
    questIds: ['hellokitty_shells'],
    greeting: () =>
      'Welcome to Starlight Beach, Cinnamoroll! The ocean breeze is wonderful for baking and shell-hunting!',
    favoriteGiftLine: 'Aww, thank you so much, Cinnamoroll! You can never have too many sweet friends! 🎀',
    branches: [
      {
        label: '🏡 Head back to Cloudberry Cove',
        action: { type: 'travel', areaId: 'cloudberry_cove', spawnId: 'from_beach' },
      },
    ],
  },
  {
    id: 'pompompurin',
    name: 'Pompompurin',
    role: 'Beach Chill Captain',
    glbUrl: '/extracted/characters/pompompurin/character.glb',
    scale: 1.18,
    areaId: 'starlight_beach',
    position: [3.6, -0.4],
    baseYaw: -0.6,
    favoriteItems: ['cinnamon_roll', 'starfish', 'sanddollar'],
    questIds: ['pompom_starcatch'],
    greeting: () =>
      'Hiii Cinnamoroll~ Nothing beats listening to the waves, catching floating sky stars, and taking a cozy nap!',
    favoriteGiftLine: 'Yaaay!! Thank you, Cinnamoroll! That makes me want to do a happy little wiggle! 🍮',
    branches: [
      {
        label: '⭐ Start Cloud Star Catch!',
        accent: 'primary',
        action: { type: 'start_activity', activityId: 'star_catch' },
      },
    ],
  },
];
