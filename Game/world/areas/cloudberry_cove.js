import * as THREE from '../../../web_character_viewer/vendor/three.module.js';
import { AREA_MANIFESTS } from '../../content/areas_manifest.js';
import {
  addBlobShadow,
  buildCottage,
  buildFestivePine,
  buildFloatingPetals,
  buildMailbox,
  buildPicketFence,
  buildPicnicSpot,
  buildStylizedTree,
  buildWoodenPier,
  createWaterTexture,
  placeGlbProp,
} from '../prop_builders.js';

const ISLAND_RADIUS = 17.5;

function getGroundHeight(x, z) {
  if (Math.abs(x) < 1.55 && z >= 13.0 && z <= 19.8) return 0.14;
  const dist = Math.hypot(x, z);
  if (dist <= 11.5) return 0.0;
  if (dist >= ISLAND_RADIUS) return -0.95;
  const t = (dist - 11.5) / (ISLAND_RADIUS - 11.5);
  return -0.95 * (t * t * (3 - 2 * t));
}

function isOnPier(x, z) {
  return Math.abs(x) < 1.25 && z >= 12.2 && z <= 19.2;
}

function createIslandGroundTexture() {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const worldSpan = ISLAND_RADIUS * 2.08;
  const toPx = (wx, wz) => [((wx / worldSpan) + 0.5) * size, ((wz / worldSpan) + 0.5) * size];
  const scalePx = size / worldSpan;

  ctx.fillStyle = '#F5DFAD';
  ctx.fillRect(0, 0, size, size);

  const grassGrad = ctx.createRadialGradient(size * 0.5, size * 0.46, size * 0.06, size * 0.5, size * 0.5, size * 0.46);
  grassGrad.addColorStop(0.0, '#B5EC96');
  grassGrad.addColorStop(0.58, '#A1E385');
  grassGrad.addColorStop(0.84, '#92DA79');
  grassGrad.addColorStop(0.92, '#D9E59E');
  grassGrad.addColorStop(1.0, '#F5DFAD');
  ctx.fillStyle = grassGrad;
  ctx.fillRect(0, 0, size, size);

  let seed = 4217;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 110; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * (ISLAND_RADIUS - 2.6);
    const [px, py] = toPx(Math.cos(angle) * rad, Math.sin(angle) * rad);
    const r = (0.7 + rand() * 2.2) * scalePx;
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, rand() > 0.42 ? 'rgba(210, 250, 165, 0.34)' : 'rgba(116, 198, 108, 0.22)');
    g.addColorStop(1, 'rgba(180, 235, 140, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(105, 185, 95, 0.32)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 220; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = 2.0 + Math.sqrt(rand()) * (ISLAND_RADIUS - 4.0);
    const [px, py] = toPx(Math.cos(angle) * rad, Math.sin(angle) * rad);
    ctx.beginPath();
    ctx.moveTo(px - 6, py + 4);
    ctx.lineTo(px - 9, py - 5);
    ctx.moveTo(px, py + 4);
    ctx.lineTo(px, py - 7);
    ctx.moveTo(px + 6, py + 4);
    ctx.lineTo(px + 9, py - 5);
    ctx.stroke();
  }

  const strokePath = (points, widthWorld, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = widthWorld * scalePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach(([wx, wz], idx) => {
      const [px, py] = toPx(wx, wz);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();
  };

  const mainPath = [
    [0.0, -3.2],
    [0.0, -0.8],
    [0.15, 2.2],
    [-0.1, 6.0],
    [0.0, 10.2],
    [0.0, 13.8],
  ];
  const eastPath = [
    [0.2, 0.2],
    [3.2, -0.1],
    [6.6, -1.6],
    [8.8, -5.0],
    [7.4, -8.8],
    [3.2, -10.5],
    [-2.5, -10.6],
    [-7.2, -8.6],
    [-8.8, -4.4],
    [-6.6, -0.8],
    [-3.2, 0.2],
    [-0.2, 0.2],
  ];
  const westSpur = [
    [-0.1, 5.2],
    [-3.8, 6.0],
    [-7.0, 5.4],
  ];
  const eastSpur = [
    [0.1, 5.8],
    [4.0, 6.4],
    [7.4, 5.2],
  ];

  const allPaths = [
    [eastPath, 1.75],
    [westSpur, 1.45],
    [eastSpur, 1.45],
    [mainPath, 2.15],
  ];
  allPaths.forEach(([pts, w]) => strokePath(pts, w + 0.34, 'rgba(224, 198, 138, 0.85)'));
  allPaths.forEach(([pts, w]) => strokePath(pts, w, '#F7E7BD'));
  allPaths.forEach(([pts, w]) => strokePath(pts, w * 0.56, 'rgba(255, 248, 224, 0.6)'));

  const [plazaX, plazaY] = toPx(0, 0.2);
  const plazaR = 2.65 * scalePx;
  const plazaGrad = ctx.createRadialGradient(plazaX, plazaY, plazaR * 0.2, plazaX, plazaY, plazaR);
  plazaGrad.addColorStop(0, '#FDF1CE');
  plazaGrad.addColorStop(0.82, '#F7E7BD');
  plazaGrad.addColorStop(0.95, 'rgba(224, 198, 138, 0.78)');
  plazaGrad.addColorStop(1, 'rgba(224, 198, 138, 0)');
  ctx.fillStyle = plazaGrad;
  ctx.beginPath();
  ctx.arc(plazaX, plazaY, plazaR, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 65; i++) {
    const a = rand() * Math.PI * 2;
    const rad = 0.6 + rand() * 2.2;
    const [px, py] = toPx(Math.cos(a) * rad, 0.2 + Math.sin(a) * rad);
    ctx.fillStyle = rand() > 0.5 ? 'rgba(220, 194, 146, 0.55)' : 'rgba(255, 252, 242, 0.65)';
    ctx.beginPath();
    ctx.ellipse(px, py, 5 + rand() * 7, 3.5 + rand() * 5, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const CLOUDBERRY_COVE_AREA = {
  ...AREA_MANIFESTS.cloudberry_cove,
  async build({ shadowTex, notify, assets }) {
    const root = new THREE.Group();
    const colliders = [];
    const extraInteractables = [];
    const swayingTrees = [];

    // Ocean & foam
    const waterTex = createWaterTexture('#89D8F2');
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.35, metalness: 0.05 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.58;
    water.receiveShadow = true;
    root.add(water);

    const foam = new THREE.Mesh(
      new THREE.RingGeometry(ISLAND_RADIUS - 1.15, ISLAND_RADIUS + 0.35, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }),
    );
    foam.rotation.x = -Math.PI / 2;
    foam.position.y = -0.54;
    root.add(foam);

    // Sculpted Island Ground
    const groundTex = createIslandGroundTexture();
    const terrainSize = ISLAND_RADIUS * 2.08;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 72, 72);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const dist = Math.hypot(vx, vz);
      let vy = 0;
      if (dist > 11.5) {
        const t = Math.min(1, (dist - 11.5) / (ISLAND_RADIUS - 11.5));
        vy = -1.1 * (t * t * (3 - 2 * t));
      }
      posAttr.setY(i, vy);
    }
    terrainGeo.computeVertexNormals();
    const groundMesh = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.94, metalness: 0.0 }),
    );
    groundMesh.receiveShadow = true;
    root.add(groundMesh);

    // Pink Scalloped-Roof Cottage
    const cottage = buildCottage(shadowTex);
    cottage.position.set(0, 0, -5.8);
    root.add(cottage);
    colliders.push({ x: 0, z: -5.8, r: 2.95, blocksFlight: true });

    // Glowing welcome mat ring at the cottage door
    const doorGlow = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 24),
      new THREE.MeshBasicMaterial({ color: 0x8ef2e0, transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false }),
    );
    doorGlow.rotation.x = -Math.PI / 2;
    doorGlow.position.set(0, 0.04, -2.75);
    root.add(doorGlow);

    // Festive mini pine
    const pine = buildFestivePine(shadowTex);
    pine.group.position.set(-2.65, 0, -3.45);
    root.add(pine.group);
    colliders.push({ x: -2.65, z: -3.45, r: 0.95 });

    // Picket fences
    const fenceLeft = buildPicketFence(2.6);
    fenceLeft.position.set(-4.3, 0, -3.7);
    root.add(fenceLeft);
    colliders.push({ x: -4.3, z: -3.7, r: 1.1 });

    const fenceRight = buildPicketFence(2.6);
    fenceRight.position.set(4.1, 0, -3.7);
    root.add(fenceRight);
    colliders.push({ x: 4.1, z: -3.7, r: 1.1 });

    // Interactive Pink Heart Mailbox
    const mailbox = buildMailbox(shadowTex);
    mailbox.group.position.set(2.55, 0, -3.0);
    mailbox.group.rotation.y = -0.28;
    root.add(mailbox.group);
    colliders.push({ x: 2.55, z: -3.0, r: 0.55 });
    extraInteractables.push({
      id: 'cove_mailbox',
      x: 2.55,
      z: -2.3,
      radius: 1.55,
      label: 'Check Pink Mailbox',
      icon: '💌',
      priority: 1,
      onInteract: () => {
        mailbox.bounce = 1.0;
        notify('💌 Postcard from Hello Kitty: "Come visit Starlight Beach down the southern pier!"');
      },
    });

    // Pastel Trees
    const treeSpecs = [
      ['pink', -5.9, -6.2, 1.18],
      ['green', -8.0, -3.1, 1.05],
      ['pink', -5.4, 2.7, 1.08],
      ['green', 4.4, -7.8, 1.15],
      ['pink', 6.4, -5.6, 1.25],
      ['green', 9.2, -1.8, 1.04],
      ['pink', 8.2, 3.6, 1.12],
      ['green', -9.4, 3.2, 1.12],
      ['pink', -7.2, 8.8, 1.06],
      ['green', 6.8, 8.8, 1.08],
      ['pink', -2.6, -12.1, 1.14],
      ['green', 1.8, -12.3, 1.05],
    ];
    treeSpecs.forEach(([variant, x, z, sc], idx) => {
      const t = buildStylizedTree(variant, sc, shadowTex);
      t.group.position.set(x, getGroundHeight(x, z), z);
      t.group.rotation.y = idx * 1.15;
      root.add(t.group);
      swayingTrees.push({ foliage: t.foliageGroup, phase: idx * 0.9 });
      colliders.push({ x, z, r: 0.92 * sc });
    });

    // Southern wooden pier to Starlight Beach
    const pier = buildWoodenPier(13.0, 19.5);
    root.add(pier);

    // Pier glowing portal ring
    const pierGlow = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.76, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd966, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
    );
    pierGlow.rotation.x = -Math.PI / 2;
    pierGlow.position.set(0, 0.19, 18.4);
    root.add(pierGlow);

    // Picnic spot
    const picnic = buildPicnicSpot(shadowTex);
    picnic.position.set(-7.2, getGroundHeight(-7.2, 5.4), 5.4);
    root.add(picnic);
    colliders.push({ x: -7.2, z: 5.4, r: 0.95 });

    // Bushes & wildflowers
    const bushColors = [0x6fd07c, 0x84dc84, 0x5cc474];
    [
      [-3.4, -3.5, 0.42],
      [-2.8, -3.3, 0.32],
      [3.1, -3.5, 0.44],
      [3.6, -3.3, 0.34],
      [4.4, -3.5, 0.38],
      [-6.2, -2.6, 0.52],
      [6.5, 2.2, 0.48],
    ].forEach(([x, z, r], idx) => {
      const b = new THREE.Group();
      b.position.set(x, getGroundHeight(x, z), z);
      addBlobShadow(b, shadowTex, r * 1.15, 0.02);
      const mat = new THREE.MeshStandardMaterial({ color: bushColors[idx % bushColors.length], roughness: 0.85 });
      const main = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
      main.position.y = r * 0.72;
      main.scale.set(1.15, 0.88, 1.05);
      main.castShadow = true;
      b.add(main);
      root.add(b);
    });

    const flowerColors = [0xffffff, 0xffb3d1, 0xfff2a6, 0xb2e8ff];
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x67c46a, roughness: 0.85 });
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffd95c, roughness: 0.6 });
    const petalGeo = new THREE.SphereGeometry(0.09, 7, 6);
    const centerGeo = new THREE.SphereGeometry(0.055, 7, 6);
    const stemGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.18, 5);
    let seed = 8842;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 56; i++) {
      const a = rand() * Math.PI * 2;
      const rad = 2.7 + Math.sqrt(rand()) * 10.4;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      if (Math.hypot(x, z + 5.8) < 3.6 || (Math.abs(x) < 1.35 && z > -2.5 && z < 13.5) || Math.hypot(x, z - 0.2) < 2.6) {
        continue;
      }
      const fg = new THREE.Group();
      fg.position.set(x, getGroundHeight(x, z), z);
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.08;
      fg.add(stem);
      const petals = new THREE.Mesh(
        petalGeo,
        new THREE.MeshStandardMaterial({ color: flowerColors[Math.floor(rand() * flowerColors.length)], roughness: 0.7 }),
      );
      petals.position.y = 0.18;
      petals.scale.set(1.5, 0.42, 1.5);
      fg.add(petals);
      const center = new THREE.Mesh(centerGeo, centerMat);
      center.position.y = 0.21;
      fg.add(center);
      root.add(fg);
    }

    const petals = buildFloatingPetals(root, 36, 13.5);

    // --- Extracted HKIA GLB scenery (GLB-first, procedural fallback via AssetManager) ---
    // Real trees replace the stylized ring at the same spots where possible.
    await placeGlbProp(assets, root, colliders, 'cherrytree_adult', -5.9, -6.2, { getGroundHeight, targetHeight: 3.5, rotY: 0.4, colliderR: 0.9 });
    await placeGlbProp(assets, root, colliders, 'appletree_adult', 6.4, -5.6, { getGroundHeight, targetHeight: 3.5, rotY: 1.2, colliderR: 0.9 });
    await placeGlbProp(assets, root, colliders, 'gm_tree_large', -8.0, -3.1, { getGroundHeight, targetHeight: 3.3, rotY: 2.1, colliderR: 0.8 });
    await placeGlbProp(assets, root, colliders, 'gm_tree_cherryblossom_dry', 8.2, 3.6, { getGroundHeight, targetHeight: 3.1, rotY: 0.9, colliderR: 0.8 });
    await placeGlbProp(assets, root, colliders, 'decor_cloud_tree_pink', -7.2, 8.8, { getGroundHeight, targetHeight: 2.5, rotY: 1.7, colliderR: 0.7 });
    await placeGlbProp(assets, root, colliders, 'decor_cloud_tree_aqua', 6.8, 8.8, { getGroundHeight, targetHeight: 2.5, rotY: 2.6, colliderR: 0.7 });
    // Foliage, rocks, fences & lanterns around the plaza / paths.
    await placeGlbProp(assets, root, colliders, 'bb_foliage_bush_var01', -6.2, -2.6, { getGroundHeight, targetHeight: 0.77, rotY: 0.3, colliderR: 1.0 });
    await placeGlbProp(assets, root, colliders, 'bb_foliage_bush_var01', 6.5, 2.2, { getGroundHeight, targetHeight: 0.77, rotY: 1.9, colliderR: 1.0 });
    await placeGlbProp(assets, root, colliders, 'bb_foliage_rockmid_01', -9.4, 3.2, { getGroundHeight, targetHeight: 1.6, rotY: 0.5, colliderR: 1.8 });
    await placeGlbProp(assets, root, colliders, 'bb_foliage_rockmid_01', 9.2, -1.8, { getGroundHeight, targetHeight: 1.6, rotY: 2.4, colliderR: 1.8 });
    await placeGlbProp(assets, root, colliders, 'bb_fenceironlong', -4.3, -3.7, { getGroundHeight, targetHeight: 1.25, rotY: Math.PI / 2, colliderR: 1.1 });
    await placeGlbProp(assets, root, colliders, 'bb_fenceironlong', 4.1, -3.7, { getGroundHeight, targetHeight: 1.25, rotY: Math.PI / 2, colliderR: 1.1 });
    await placeGlbProp(assets, root, colliders, 'decor_teagarden_stonefence_module', -3.4, -3.5, { getGroundHeight, targetHeight: 0.96, rotY: 0.2, colliderR: 0.5 });
    await placeGlbProp(assets, root, colliders, 'decor_teagarden_stonefence_module', 3.1, -3.5, { getGroundHeight, targetHeight: 0.96, rotY: -0.15, colliderR: 0.5 });
    await placeGlbProp(assets, root, colliders, 'bb_lantern_visual', -2.6, -1.6, { getGroundHeight, targetHeight: 3.6, rotY: 0.6, colliderR: 0.4 });
    await placeGlbProp(assets, root, colliders, 'bb_lantern_visual', 2.6, -1.6, { getGroundHeight, targetHeight: 3.6, rotY: -0.6, colliderR: 0.4 });
    await placeGlbProp(assets, root, colliders, 'bb_lantern_visual', 0, 9.6, { getGroundHeight, targetHeight: 3.6, rotY: Math.PI, colliderR: 0.4 });
    // Entrance arch over the main path, benches by the plaza, daisies in the meadow.
    await placeGlbProp(assets, root, colliders, 'bb_entrance_arch', 0, 2.2, { getGroundHeight, targetHeight: 1.3, rotY: 0, colliderR: 0.5 });
    await placeGlbProp(assets, root, colliders, 'decor_ccourt_bench', -3.2, 0.6, { getGroundHeight, targetHeight: 1.36, rotY: 0.5, colliderR: 0.9 });
    await placeGlbProp(assets, root, colliders, 'decor_ccourt_bench', 3.2, 0.6, { getGroundHeight, targetHeight: 1.36, rotY: -0.5, colliderR: 0.9 });
    await placeGlbProp(assets, root, colliders, 'decor_teagarden_swingingbench', -7.2, 6.6, { getGroundHeight, targetHeight: 2.4, rotY: 0.3, colliderR: 1.0 });
    await placeGlbProp(assets, root, colliders, 'flower_daisy_bloom', -4.4, 7.4, { getGroundHeight, targetHeight: 0.78, rotY: 0.2 });
    await placeGlbProp(assets, root, colliders, 'flower_daisy_bloom', 5.6, 5.8, { getGroundHeight, targetHeight: 0.78, rotY: 1.1 });
    await placeGlbProp(assets, root, colliders, 'flower_daisy_bloom', -3.8, -1.1, { getGroundHeight, targetHeight: 0.78, rotY: 2.0 });
    await placeGlbProp(assets, root, colliders, 'flower_daisy_bloom', 5.5, -3.2, { getGroundHeight, targetHeight: 0.78, rotY: 2.8 });

    return {
      root,
      groundMesh,
      colliders,
      extraInteractables,
      getGroundHeight,
      clampPosition(x, z, isFlying) {
        const maxDist = isFlying ? ISLAND_RADIUS + 2.0 : ISLAND_RADIUS - 3.6;
        const dist = Math.hypot(x, z);
        if (!isOnPier(x, z) && dist > maxDist) {
          if (!isFlying && Math.abs(x) < 1.25 && z > 11.5 && z <= 19.2) {
            return { x, z };
          }
          const s = maxDist / dist;
          return { x: x * s, z: z * s };
        }
        return { x, z };
      },
      getPlayBounds() {
        return { centerX: 0, centerZ: 1.5, radius: 9.8 };
      },
      update(dt, elapsed) {
        waterTex.offset.x = (elapsed * 0.018) % 1;
        waterTex.offset.y = Math.sin(elapsed * 0.25) * 0.025;
        const fp = 1.0 + Math.sin(elapsed * 1.4) * 0.012;
        foam.scale.set(fp, fp, 1);
        pine.star.rotation.y = elapsed * 0.8;
        doorGlow.scale.setScalar(0.95 + Math.sin(elapsed * 3.0) * 0.07);
        pierGlow.scale.setScalar(0.95 + Math.sin(elapsed * 3.0 + 1.2) * 0.07);

        for (const t of swayingTrees) {
          t.foliage.rotation.z = Math.sin(elapsed * 1.15 + t.phase) * 0.024;
          t.foliage.rotation.x = Math.cos(elapsed * 0.9 + t.phase) * 0.016;
        }
        if (mailbox.bounce > 0) {
          mailbox.bounce = Math.max(0, mailbox.bounce - dt * 2.2);
          const b = Math.sin(mailbox.bounce * Math.PI * 3) * mailbox.bounce * 0.14;
          mailbox.head.position.y = 1.05 + Math.abs(b);
          mailbox.head.rotation.z = b * 1.2;
        }
        for (const p of petals) {
          p.mesh.position.y -= p.speedY * dt;
          p.mesh.position.x += Math.sin(elapsed * 0.9 + p.phase) * p.driftX * dt;
          p.mesh.position.z += Math.cos(elapsed * 0.7 + p.phase) * p.driftZ * dt;
          p.mesh.rotation.x += dt * 0.9;
          p.mesh.rotation.y += dt * 1.1;
          if (p.mesh.position.y < 0.08) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.random() * p.radius;
            p.mesh.position.set(Math.cos(a) * r, 4.6 + Math.random() * 2.0, Math.sin(a) * r);
          }
        }
      },
    };
  },
};
