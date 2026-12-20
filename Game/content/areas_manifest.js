/**
 * Pure-JS declarative area manifests (spawns, portals, districts, plots, forage spawns, flags).
 * Shared by both the 3D Three.js area builders and Node.js content validation / unit tests!
 */
import { ISLAND_DISTRICTS, ISLAND_PLOTS } from './world_layout.js';

export const AREA_MANIFESTS = {
  cloudberry_cove: {
    id: 'cloudberry_cove',
    name: 'Cloudberry Cove',
    icon: '🏡',
    allowFly: true,
    allowJump: true,
    outdoorLighting: true,
    districts: ISLAND_DISTRICTS,
    plots: ISLAND_PLOTS,
    spawns: {
      default: [0.0, 4.0, 0],
      from_cottage: [0.0, -1.55, 0],
      from_beach: [0.0, 4.0, 0],
      blossom_garden: [-10.0, 2.0, Math.PI],
      cloudrest_heights: [-11.0, -11.8, Math.PI],
      starlight_beach: [22.0, 3.0, 0],
    },
    exploreDestinations: [
      {
        id: 'dest_cove',
        areaId: 'cloudberry_cove',
        districtId: 'cloudberry_cove',
        spawnId: 'default',
        name: 'Cloudberry Cove',
        icon: '🏡',
        subtitle: 'Home plaza, Cinnamoroll’s cottage, Pekkle & My Melody',
      },
      {
        id: 'dest_garden',
        areaId: 'cloudberry_cove',
        districtId: 'blossom_garden',
        spawnId: 'blossom_garden',
        name: 'Blossom Garden',
        icon: '🌸',
        subtitle: 'Sakura pond, western orchard & winding climb',
      },
      {
        id: 'dest_heights',
        areaId: 'cloudberry_cove',
        districtId: 'cloudrest_heights',
        spawnId: 'cloudrest_heights',
        name: 'Cloudrest Heights',
        icon: '☁️',
        subtitle: 'Crystal gazebo overlook & northern ridge vista',
      },
      {
        id: 'dest_beach',
        areaId: 'cloudberry_cove',
        districtId: 'starlight_beach',
        spawnId: 'starlight_beach',
        name: 'Starlight Beach',
        icon: '🏖️',
        subtitle: 'Inlet bridge, palms, shells, Hello Kitty & Pompompurin',
      },
    ],
    forageSpawns: [
      // Cloudberry Cove & Blossom Garden accessible orchard/path berries
      { id: 'cove_berry_1', itemId: 'cloudberry', districtId: 'cloudberry_cove', x: -3.2, z: -0.6, pearlBonus: 2 },
      { id: 'cove_berry_2', itemId: 'cloudberry', districtId: 'cloudberry_cove', x: 5.0, z: 3.4, pearlBonus: 2 },
      { id: 'cove_berry_3', itemId: 'cloudberry', districtId: 'cloudberry_cove', x: -2.4, z: 5.8, pearlBonus: 2 },
      { id: 'cove_berry_4', itemId: 'cloudberry', districtId: 'blossom_garden', x: -8.6, z: 2.8, pearlBonus: 2 },
      { id: 'cove_berry_5', itemId: 'cloudberry', districtId: 'blossom_garden', x: -11.0, z: -3.6, pearlBonus: 2 },
      { id: 'cove_berry_6', itemId: 'cloudberry', districtId: 'cloudrest_heights', x: -3.5, z: -12.0, pearlBonus: 2 },
      // Starlight Beach properly scaled shells, starfish & sand dollars on accessible sand
      { id: 'beach_shell_1', itemId: 'seashell', districtId: 'starlight_beach', x: 18.2, z: 4.8, pearlBonus: 3 },
      { id: 'beach_shell_2', itemId: 'seashell', districtId: 'starlight_beach', x: 24.4, z: 5.2, pearlBonus: 3 },
      { id: 'beach_shell_3', itemId: 'seashell', districtId: 'starlight_beach', x: 21.0, z: 9.8, pearlBonus: 3 },
      { id: 'beach_starfish_1', itemId: 'starfish', districtId: 'starlight_beach', x: 19.6, z: 8.6, pearlBonus: 3 },
      { id: 'beach_starfish_2', itemId: 'starfish', districtId: 'starlight_beach', x: 25.4, z: 8.4, pearlBonus: 3 },
      { id: 'beach_sanddollar_1', itemId: 'sanddollar', districtId: 'starlight_beach', x: 22.8, z: -0.4, pearlBonus: 4 },
    ],
    portals: [
      {
        id: 'portal_cottage',
        x: 0.0,
        z: -2.75,
        approach: [0.0, -1.85],
        radius: 1.55,
        label: 'Enter Cinnamoroll’s Cottage',
        icon: '🚪',
        targetArea: 'cottage_interior',
        targetSpawn: 'default',
      },
    ],
  },

  cottage_interior: {
    id: 'cottage_interior',
    name: "Cinnamoroll's Cottage",
    icon: '🛋️',
    allowFly: false,
    allowJump: false,
    outdoorLighting: false,
    plots: [],
    interiorPalette: {
      sky: 0xffeef6,
      skyTop: 0xffeef6,
      horizon: 0xfff8f2,
      fog: 0xffeef6,
      sun: 0xfff3de,
      sunInt: 1.35,
      hemiSky: 0xfff8f2,
      hemiInt: 1.45,
      rimInt: 0.35,
      fogNear: 20,
      fogFar: 60,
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
        approach: [0, 3.05],
        radius: 1.35,
        label: 'Step Outside to Cloudberry Cove',
        icon: '🌿',
        targetArea: 'cloudberry_cove',
        targetSpawn: 'from_cottage',
      },
    ],
  },
};

export const ALL_AREA_MANIFESTS = Object.values(AREA_MANIFESTS);
