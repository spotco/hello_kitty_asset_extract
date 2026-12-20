/**
 * Data-driven NPC definitions — unified Cloudberry Island district placement, GLB visual,
 * favorite gifts, quest links, and branching dialogue options.
 */
export const NPCS = [
  {
    id: 'pekkle',
    name: 'Pekkle',
    role: 'Cloudberry Cove Neighbor',
    glbUrl: '/extracted/characters/pekkle/character.glb',
    scale: 1.28,
    areaId: 'cloudberry_cove',
    districtId: 'cloudberry_cove',
    position: [4.15, -0.65],
    approach: [2.85, -0.35],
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
          'Cross the wooden bridge east to visit Hello Kitty & Pompompurin at Starlight Beach, climb west through Blossom Garden to the Cloudrest Heights gazebo, or step through your mint door to decorate!',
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
    districtId: 'cloudberry_cove',
    position: [-5.3, 4.9],
    approach: [-4.0, 4.35],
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
    areaId: 'cloudberry_cove',
    districtId: 'starlight_beach',
    position: [19.2, 1.4],
    approach: [19.8, 2.75],
    baseYaw: 0.35,
    favoriteItems: ['seashell', 'cinnamon_roll', 'cloudberry'],
    questIds: ['hellokitty_shells'],
    greeting: () =>
      'Welcome to Starlight Beach, Cinnamoroll! The ocean breeze across the bridge is wonderful for baking and shell-hunting!',
    favoriteGiftLine: 'Aww, thank you so much, Cinnamoroll! You can never have too many sweet friends! 🎀',
    branches: [
      {
        label: '🏡 Head back to Cloudberry Cove',
        action: { type: 'travel', areaId: 'cloudberry_cove', spawnId: 'default' },
      },
    ],
  },
  {
    id: 'pompompurin',
    name: 'Pompompurin',
    role: 'Beach Chill Captain',
    glbUrl: '/extracted/characters/pompompurin/character.glb',
    scale: 1.18,
    areaId: 'cloudberry_cove',
    districtId: 'starlight_beach',
    position: [25.6, 2.6],
    approach: [24.2, 3.0],
    baseYaw: -0.65,
    favoriteItems: ['cinnamon_roll', 'starfish', 'sanddollar'],
    questIds: ['pompom_starcatch'],
    greeting: () =>
      'Hiii Cinnamoroll~ Nothing beats listening to the waves, catching floating sky stars in the south clearing, and taking a cozy nap!',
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
