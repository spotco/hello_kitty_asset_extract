import * as THREE from '../../../web_character_viewer/vendor/three.module.js';
import {
  addBlobShadow,
  buildFloatingPetals,
  buildPalmTree,
  buildStylizedTree,
  buildWoodenPier,
  createWaterTexture,
} from '../prop_builders.js';

const BEACH_RADIUS = 16.5;

function getGroundHeight(x, z) {
  if (Math.abs(x) < 1.55 && z <= -11.8 && z >= -18.5) return 0.14;
  const dist = Math.hypot(x, z);
  if (dist <= 10.5) return 0.0;
  if (dist >= BEACH_RADIUS) return -0.9;
  const t = (dist - 10.5) / (BEACH_RADIUS - 10.5);
  return -0.9 * (t * t * (3 - 2 * t));
}

function createBeachTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Warm creamy pastel beach sand + aqua shallow rim
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.48, size * 0.08, size * 0.5, size * 0.5, size * 0.49);
  grad.addColorStop(0.0, '#FFF5D9');
  grad.addColorStop(0.55, '#FAE7BC');
  grad.addColorStop(0.84, '#F1D69F');
  grad.addColorStop(0.95, '#BFECEB');
  grad.addColorStop(1.0, '#8ADFF0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Soft tidal sparkle swirls & pebbles
  let s = 3199;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 85; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * size * 0.42;
    const px = size * 0.5 + Math.cos(a) * r;
    const py = size * 0.5 + Math.sin(a) * r;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 252, 240, 0.55)' : 'rgba(225, 195, 140, 0.32)';
    ctx.beginPath();
    ctx.ellipse(px, py, 6 + rand() * 14, 4 + rand() * 9, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft sandy grass oasis patch near the back north ridge
  const oasisGrad = ctx.createRadialGradient(size * 0.5, size * 0.28, 10, size * 0.5, size * 0.28, size * 0.2);
  oasisGrad.addColorStop(0, 'rgba(164, 232, 138, 0.72)');
  oasisGrad.addColorStop(0.75, 'rgba(164, 232, 138, 0.35)');
  oasisGrad.addColorStop(1, 'rgba(164, 232, 138, 0)');
  ctx.fillStyle = oasisGrad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const STARLIGHT_BEACH_AREA = {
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
  build({ shadowTex }) {
    const root = new THREE.Group();
    const colliders = [];
    const swayingTrees = [];

    // Turquoise tropical ocean
    const waterTex = createWaterTexture('#78DBF0');
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.3, metalness: 0.06 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.52;
    water.receiveShadow = true;
    root.add(water);

    const foam = new THREE.Mesh(
      new THREE.RingGeometry(BEACH_RADIUS - 1.2, BEACH_RADIUS + 0.4, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false }),
    );
    foam.rotation.x = -Math.PI / 2;
    foam.position.y = -0.48;
    root.add(foam);

    // Sculpted Sandy Island Mesh
    const beachTex = createBeachTexture();
    const terrainGeo = new THREE.PlaneGeometry(BEACH_RADIUS * 2.08, BEACH_RADIUS * 2.08, 64, 64);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const dist = Math.hypot(vx, vz);
      let vy = 0;
      if (dist > 10.5) {
        const t = Math.min(1, (dist - 10.5) / (BEACH_RADIUS - 10.5));
        vy = -1.05 * (t * t * (3 - 2 * t));
      }
      posAttr.setY(i, vy);
    }
    terrainGeo.computeVertexNormals();
    const groundMesh = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({ map: beachTex, roughness: 0.92 }),
    );
    groundMesh.receiveShadow = true;
    root.add(groundMesh);

    // Northern boardwalk pier back to Cloudberry Cove
    const northPier = buildWoodenPier(-18.2, -12.0);
    root.add(northPier);

    const pierGlow = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.76, 24),
      new THREE.MeshBasicMaterial({ color: 0x8ef2e0, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }),
    );
    pierGlow.rotation.x = -Math.PI / 2;
    pierGlow.position.set(0, 0.19, -16.8);
    root.add(pierGlow);

    // Pastel Beach Umbrella & Blanket centerpiece
    const umbrella = new THREE.Group();
    umbrella.position.set(-0.2, 0, -4.4);
    addBlobShadow(umbrella, shadowTex, 1.9, 0.02);
    const blanket = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.04, 1.8),
      new THREE.MeshStandardMaterial({ color: 0xffb7d5, roughness: 0.9 }),
    );
    blanket.position.set(0.5, 0.02, 0.7);
    blanket.rotation.y = 0.18;
    blanket.receiveShadow = true;
    umbrella.add(blanket);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.07, 2.5, 10),
      new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.7 }),
    );
    pole.position.y = 1.25;
    pole.castShadow = true;
    umbrella.add(pole);

    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.85, 0.72, 10),
      new THREE.MeshStandardMaterial({ color: 0x88dcff, roughness: 0.65 }),
    );
    canopy.position.y = 2.45;
    canopy.castShadow = true;
    umbrella.add(canopy);
    root.add(umbrella);
    colliders.push({ x: -0.2, z: -4.4, r: 0.45 });

    // Tropical Palms + Pink Blossom trees framing Starlight Beach
    const palms = [
      [-6.5, -5.8, 1.15],
      [6.4, -6.2, 1.1],
      [-8.4, 1.4, 1.08],
      [8.2, 1.8, 1.12],
      [-5.8, 8.2, 1.0],
      [6.1, 7.8, 1.05],
    ];
    palms.forEach(([x, z, sc], idx) => {
      const p = buildPalmTree(sc, shadowTex);
      p.group.position.set(x, getGroundHeight(x, z), z);
      p.group.rotation.y = idx * 1.2;
      root.add(p.group);
      swayingTrees.push({ foliage: p.foliageGroup, phase: idx * 0.8 });
      colliders.push({ x, z, r: 0.75 * sc });
    });

    const pinkTree = buildStylizedTree('pink', 1.05, shadowTex);
    pinkTree.group.position.set(-4.2, getGroundHeight(-4.2, -7.8), -7.8);
    root.add(pinkTree.group);
    swayingTrees.push({ foliage: pinkTree.foliageGroup, phase: 2.1 });
    colliders.push({ x: -4.2, z: -7.8, r: 0.95 });

    // Sparkling coastal tidepool rocks
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xd9d2cc, roughness: 0.9 });
    [
      [8.8, -2.5, 0.9],
      [9.4, -1.7, 0.55],
      [-9.2, -3.4, 0.85],
    ].forEach(([rx, rz, rr]) => {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rr, 1), rockMat);
      rock.position.set(rx, getGroundHeight(rx, rz) + rr * 0.4, rz);
      rock.scale.set(1.2, 0.72, 1.0);
      rock.castShadow = true;
      root.add(rock);
      colliders.push({ x: rx, z: rz, r: rr * 0.95 });
    });

    const sparkles = buildFloatingPetals(root, 26, 12.5);

    return {
      root,
      groundMesh,
      colliders,
      extraInteractables: [],
      getGroundHeight,
      clampPosition(x, z, isFlying) {
        const onNorthPier = Math.abs(x) < 1.25 && z <= -10.5 && z >= -17.8;
        if (onNorthPier) return { x, z };
        const maxDist = isFlying ? BEACH_RADIUS + 2.0 : BEACH_RADIUS - 3.6;
        const dist = Math.hypot(x, z);
        if (dist > maxDist) {
          const s = maxDist / dist;
          return { x: x * s, z: z * s };
        }
        return { x, z };
      },
      getPlayBounds() {
        return { centerX: 0, centerZ: 0.5, radius: 9.2 };
      },
      update(dt, elapsed) {
        waterTex.offset.x = (elapsed * 0.022) % 1;
        waterTex.offset.y = Math.sin(elapsed * 0.3) * 0.03;
        const fp = 1.0 + Math.sin(elapsed * 1.5) * 0.014;
        foam.scale.set(fp, fp, 1);
        pierGlow.scale.setScalar(0.95 + Math.sin(elapsed * 3.0) * 0.07);

        for (const t of swayingTrees) {
          t.foliage.rotation.z = Math.sin(elapsed * 1.35 + t.phase) * 0.032;
        }
        for (const p of sparkles) {
          p.mesh.position.y -= p.speedY * dt;
          p.mesh.position.x += Math.sin(elapsed * 0.9 + p.phase) * p.driftX * dt;
          p.mesh.rotation.y += dt * 1.4;
          if (p.mesh.position.y < 0.08) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.random() * p.radius;
            p.mesh.position.set(Math.cos(a) * r, 4.4 + Math.random() * 1.8, Math.sin(a) * r);
          }
        }
      },
    };
  },
};
