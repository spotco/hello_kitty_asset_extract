/**
 * Pure-JS declarative area manifests (spawns, portals, forage spawns, flags).
 * Shared by both the 3D Three.js area builders and Node.js content validation / unit tests!
 */
export const AREA_MANIFESTS = {
  cloudberry_cove: {
    id: 'cloudberry_cove',
    name: 'Cloudberry Cove',
    icon: '🏡',
    allowFly: true,
    outdoorLighting: true,
    spawns: {
      default: [0, 0.35, 0],
      from_cottage: [0, -1.75, 0],
      from_beach: [0, 13.6, Math.PI],
    },
    forageSpawns: [
      { id: 'cove_berry_1', itemId: 'cloudberry', x: -3.8, z: -1.1, pearlBonus: 2 },
      { id: 'cove_berry_2', itemId: 'cloudberry', x: 5.5, z: -3.2, pearlBonus: 2 },
      { id: 'cove_berry_3', itemId: 'cloudberry', x: -4.4, z: 7.4, pearlBonus: 2 },
      { id: 'cove_berry_4', itemId: 'cloudberry', x: 5.6, z: 5.8, pearlBonus: 2 },
      { id: 'cove_berry_5', itemId: 'cloudberry', x: -6.4, z: -5.4, pearlBonus: 2 },
    ],
    portals: [
      {
        id: 'portal_cottage',
        x: 0,
        z: -2.75,
        radius: 1.5,
        label: 'Enter Cinnamoroll’s Cottage',
        icon: '🚪',
        targetArea: 'cottage_interior',
        targetSpawn: 'default',
      },
      {
        id: 'portal_beach',
        x: 0,
        z: 18.4,
        radius: 1.9,
        label: 'Sail to Starlight Beach',
        icon: '🏖️',
        targetArea: 'starlight_beach',
        targetSpawn: 'from_cove',
      },
    ],
  },

  cottage_interior: {
    id: 'cottage_interior',
    name: "Cinnamoroll's Cottage",
    icon: '🛋️',
    allowFly: false,
    outdoorLighting: false,
    interiorPalette: {
      sky: 0xffeef6,
      fog: 0xffeef6,
      sun: 0xfff3de,
      sunInt: 1.18,
      hemiSky: 0xfff8f2,
      hemiInt: 1.35,
    },
    spawns: {
      default: [0, 3.05, Math.PI],
    },
    forageSpawns: [],
    portals: [
      {
        id: 'portal_exit_cottage',
        x: 0,
        z: 3.85,
        radius: 1.35,
        label: 'Step Outside to Cloudberry Cove',
        icon: '🌿',
        targetArea: 'cloudberry_cove',
        targetSpawn: 'from_cottage',
      },
    ],
  },

  starlight_beach: {
    id: 'starlight_beach',
    name: 'Starlight Beach',
    icon: '🏖️',
    allowFly: true,
    outdoorLighting: true,
    spawns: {
      default: [0, 1.5, 0],
      from_cove: [0, -10.8, 0],
    },
    forageSpawns: [
      { id: 'beach_shell_1', itemId: 'seashell', x: -5.4, z: 3.2, pearlBonus: 3 },
      { id: 'beach_shell_2', itemId: 'seashell', x: 5.8, z: 2.8, pearlBonus: 3 },
      { id: 'beach_shell_3', itemId: 'seashell', x: 0.4, z: 7.4, pearlBonus: 3 },
      { id: 'beach_starfish_1', itemId: 'starfish', x: -4.2, z: 6.5, pearlBonus: 3 },
      { id: 'beach_starfish_2', itemId: 'starfish', x: 4.9, z: -4.6, pearlBonus: 3 },
      { id: 'beach_sanddollar_1', itemId: 'sanddollar', x: -6.2, z: -2.4, pearlBonus: 4 },
    ],
    portals: [
      {
        id: 'portal_return_cove',
        x: 0,
        z: -16.8,
        radius: 1.9,
        label: 'Sail back to Cloudberry Cove',
        icon: '🏡',
        targetArea: 'cloudberry_cove',
        targetSpawn: 'from_beach',
      },
    ],
  },
};

export const ALL_AREA_MANIFESTS = Object.values(AREA_MANIFESTS);
