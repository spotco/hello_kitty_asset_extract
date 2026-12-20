import * as THREE from '../../../web_character_viewer/vendor/three.module.js';
import { AREA_MANIFESTS } from '../../content/areas_manifest.js';
import {
  ISLAND_PLOTS,
  ISLAND_SCENERY,
  ISLAND_WALKWAY_MODULES,
  buildIslandCoreColliders,
} from '../../content/world_layout.js';
import { CollisionWorld } from '../../core/collision.js';
import {
  ISLAND_PATHS,
  evalIslandCoastSdf,
  getIslandDistrictAt,
  getSharedIslandTerrain,
} from '../../core/terrain.js';
import {
  addBlobShadow,
  buildCottage,
  buildMailbox,
  buildSkyDome,
  createWaterTexture,
} from '../prop_builders.js';
import { disposeObjectTree } from '../disposal.js';

function createLanternGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 224, 146, 0.72)');
  g.addColorStop(0.45, 'rgba(255, 204, 118, 0.28)');
  g.addColorStop(1, 'rgba(255, 190, 100, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Paint the authoritative multi-biome island texture matching the exact heightfield UV span,
 * feathered paths, elevation bands, wet shoreline, and quiet plot clearings.
 */
function createUnifiedIslandTexture(terrain) {
  const texW = 2048;
  const texH = 1408;
  const canvas = document.createElement('canvas');
  canvas.width = texW;
  canvas.height = texH;
  const ctx = canvas.getContext('2d');

  const toPx = (wx, wz) => [
    ((wx - terrain.minX) / terrain.width) * texW,
    ((wz - terrain.minZ) / terrain.depth) * texH,
  ];
  const scaleX = texW / terrain.width;
  const scaleZ = texH / terrain.depth;
  const scaleAvg = (scaleX + scaleZ) * 0.5;

  // 1. Pixel-level biome & elevation ground painting at half-res then upscaled smoothly
  const mapW = 512;
  const mapH = 352;
  const off = document.createElement('canvas');
  off.width = mapW;
  off.height = mapH;
  const octx = off.getContext('2d');
  const img = octx.createImageData(mapW, mapH);
  const d = img.data;

  const mixRgb = (a, b, t) => {
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    return [a[0] + (b[0] - a[0]) * c, a[1] + (b[1] - a[1]) * c, a[2] + (b[2] - a[2]) * c];
  };

  const COL_DEEP_BED = [104, 192, 200];
  const COL_SHALLOW_SAND = [188, 220, 200];
  const COL_WET_SAND = [220, 188, 142];
  const COL_DRY_SAND = [245, 223, 184];     // #F5DFB8 warm enriched beach sand
  const COL_COVE_GRASS = [168, 217, 139];   // #A8D98B richer cozy meadow grass
  const COL_GARDEN_GRASS = [150, 206, 130];
  const COL_HEIGHTS_GRASS = [168, 220, 174];
  const COL_SLOPE_CLIFF = [188, 178, 162];

  for (let py = 0; py < mapH; py++) {
    const wz = terrain.minZ + (py / (mapH - 1)) * terrain.depth;
    for (let px = 0; px < mapW; px++) {
      const wx = terrain.minX + (px / (mapW - 1)) * terrain.width;
      const sample = terrain._sampleHeightfieldTriangle(wx, wz);
      const y = sample ? sample.y : -1;
      const ny = sample ? sample.normal.y : 1;
      const dist = getIslandDistrictAt(wx, wz);

      // Subtle deterministic organic mottled variation
      const noise = Math.sin(wx * 0.65 + wz * 0.45) * 0.5 + Math.cos(wx * 0.35 - wz * 0.72) * 0.5;

      let rgb;
      if (y < -0.18) {
        rgb = COL_DEEP_BED;
      } else if (y < 0.06) {
        rgb = mixRgb(COL_DEEP_BED, COL_SHALLOW_SAND, (y + 0.18) / 0.24);
      } else if (y < 0.22) {
        rgb = mixRgb(COL_SHALLOW_SAND, COL_WET_SAND, (y - 0.06) / 0.16);
      } else if (dist === 'starlight_beach' || y < 0.85) {
        // Layered peach-cream beach sand
        const sandT = Math.min(1, Math.max(0, (y - 0.22) / 0.35));
        rgb = mixRgb(COL_WET_SAND, COL_DRY_SAND, sandT);
        // Subtle transition to grassy meadow where beach meets coastal descent in north
        if (wz < -5.0 && y > 0.95) {
          const gT = Math.min(1, (y - 0.95) / 0.8);
          rgb = mixRgb(rgb, COL_COVE_GRASS, gT);
        }
      } else {
        // Choose biome meadow base
        const gardenT = Math.max(0, Math.min(1, (-wx - 4.0) / 8.0));
        const heightsT = Math.max(0, Math.min(1, (y - 2.9) / 1.4));
        let meadow = mixRgb(COL_COVE_GRASS, COL_GARDEN_GRASS, gardenT);
        meadow = mixRgb(meadow, COL_HEIGHTS_GRASS, heightsT);
        // Blend sand rim near low elevations (0.85 - 1.25m)
        if (y < 1.25) {
          const rimT = (y - 0.85) / 0.40;
          rgb = mixRgb(COL_DRY_SAND, meadow, rimT);
        } else {
          rgb = meadow;
        }
        // Subtle stone/terrace tint on steeper slopes (between terraces)
        if (ny < 0.92) {
          const slopeT = Math.min(1, (0.92 - ny) / 0.16);
          rgb = mixRgb(rgb, COL_SLOPE_CLIFF, slopeT * 0.55);
        }
      }

      const delta = noise * 6.5;
      const idx = (py * mapW + px) * 4;
      d[idx] = Math.max(0, Math.min(255, Math.round(rgb[0] + delta)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(rgb[1] + delta)));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(rgb[2] + delta * 0.8)));
      d[idx + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, texW, texH);

  // 2. Deterministic organic meadow mottling, garden petals & beach sand ripples
  let seed = 4217;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 240; i++) {
    const wx = terrain.minX + rand() * terrain.width;
    const wz = terrain.minZ + rand() * terrain.depth;
    const gy = terrain.getGroundHeight(wx, wz);
    if (gy === null || gy < 0.25) continue;
    const dist = getIslandDistrictAt(wx, wz);
    const [px, py] = toPx(wx, wz);
    const r = (0.7 + rand() * 1.9) * scaleAvg;
    const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
    if (dist === 'starlight_beach') {
      grad.addColorStop(0, rand() > 0.5 ? 'rgba(255, 250, 232, 0.36)' : 'rgba(229, 195, 144, 0.24)');
      grad.addColorStop(1, 'rgba(250, 229, 186, 0)');
    } else if (dist === 'blossom_garden') {
      grad.addColorStop(0, rand() > 0.45 ? 'rgba(255, 206, 228, 0.24)' : 'rgba(130, 198, 120, 0.22)');
      grad.addColorStop(1, 'rgba(148, 212, 134, 0)');
    } else if (dist === 'cloudrest_heights') {
      grad.addColorStop(0, rand() > 0.5 ? 'rgba(232, 222, 255, 0.26)' : 'rgba(182, 240, 224, 0.22)');
      grad.addColorStop(1, 'rgba(172, 230, 184, 0)');
    } else {
      grad.addColorStop(0, rand() > 0.45 ? 'rgba(210, 248, 166, 0.28)' : 'rgba(122, 198, 108, 0.20)');
      grad.addColorStop(1, 'rgba(166, 225, 138, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Feathered organic paths (following ISLAND_PATHS, brighter center, soft irregular edges)
  const strokeFeatheredPath = (pts, widthScale, color, blurPx = 0) => {
    ctx.save();
    if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const [ax, ay] = toPx(a.x, a.z);
      const [bx, by] = toPx(b.x, b.z);
      const w = ((a.w + b.w) * 0.5) * widthScale * scaleAvg;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.restore();
  };

  for (const p of ISLAND_PATHS) {
    if (p.surface === 'sand_path') {
      strokeFeatheredPath(p.points, 1.05, 'rgba(255, 244, 212, 0.55)', 6);
      strokeFeatheredPath(p.points, 0.65, 'rgba(255, 250, 232, 0.65)', 3);
    } else {
      strokeFeatheredPath(p.points, 1.16, 'rgba(222, 198, 152, 0.58)', 7);
      strokeFeatheredPath(p.points, 0.92, '#F7E9C8', 2);
      strokeFeatheredPath(p.points, 0.52, 'rgba(255, 250, 236, 0.62)', 2);
    }
  }

  // Soft home plaza apron & stepping stones
  const [plazaX, plazaY] = toPx(0, 1.0);
  const plazaR = 3.1 * scaleAvg;
  const plazaGrad = ctx.createRadialGradient(plazaX, plazaY, plazaR * 0.15, plazaX, plazaY, plazaR);
  plazaGrad.addColorStop(0, '#FDF3D7');
  plazaGrad.addColorStop(0.75, 'rgba(247, 233, 200, 0.92)');
  plazaGrad.addColorStop(1, 'rgba(247, 233, 200, 0)');
  ctx.fillStyle = plazaGrad;
  ctx.beginPath();
  ctx.arc(plazaX, plazaY, plazaR, 0, Math.PI * 2);
  ctx.fill();

  // Gentle paving pebbles & fallen blossom petals along paths
  for (const p of ISLAND_PATHS) {
    for (let i = 0; i < p.points.length - 1; i++) {
      const a = p.points[i];
      const b = p.points[i + 1];
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        const t = (s + rand() * 0.8) / steps;
        const wx = a.x + (b.x - a.x) * t + (rand() - 0.5) * 1.4;
        const wz = a.z + (b.z - a.z) * t + (rand() - 0.5) * 1.4;
        const [px, py] = toPx(wx, wz);
        const dist = getIslandDistrictAt(wx, wz);
        if (dist === 'blossom_garden' && rand() > 0.45) {
          ctx.fillStyle = 'rgba(255, 196, 222, 0.68)';
          ctx.beginPath();
          ctx.ellipse(px, py, 4.5, 3, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(222, 200, 162, 0.52)' : 'rgba(255, 252, 242, 0.58)';
          ctx.beginPath();
          ctx.ellipse(px, py, 5 + rand() * 6, 3.5 + rand() * 4.5, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // Soft natural clearing beds at Named Expansion Plots
  for (const plot of ISLAND_PLOTS) {
    const [cx, cy] = toPx(plot.x, plot.z);
    const pr = plot.radius * scaleAvg;
    const g = ctx.createRadialGradient(cx, cy, pr * 0.15, cx, cy, pr);
    if (plot.districtId === 'starlight_beach') {
      g.addColorStop(0, 'rgba(255, 248, 226, 0.65)');
      g.addColorStop(1, 'rgba(255, 248, 226, 0)');
    } else {
      g.addColorStop(0, 'rgba(252, 244, 220, 0.72)');
      g.addColorStop(0.8, 'rgba(246, 232, 196, 0.48)');
      g.addColorStop(1, 'rgba(246, 232, 196, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle tide pool sheen near western beach rocks
  for (const [tx, tz, tr] of [[16.2, 6.2, 1.4], [28.6, 8.2, 1.2]]) {
    const [px, py] = toPx(tx, tz);
    const r = tr * scaleAvg;
    const g = ctx.createRadialGradient(px, py, r * 0.1, px, py, r);
    g.addColorStop(0, 'rgba(130, 224, 234, 0.62)');
    g.addColorStop(0.7, 'rgba(164, 232, 236, 0.35)');
    g.addColorStop(1, 'rgba(164, 232, 236, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Build subtle translucent #DFFFF5 shoreline foam ribbon (width ~0.18-0.30m, opacity 0.45)
 * following the authored island coastline & inlet (`evalIslandCoastSdf ≈ 0`).
 */
function buildCoastlineFoamMesh(terrain) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let py = 0; py < size; py++) {
    const wz = terrain.minZ + (py / (size - 1)) * terrain.depth;
    for (let px = 0; px < size; px++) {
      const wx = terrain.minX + (px / (size - 1)) * terrain.width;
      const sdf = evalIslandCoastSdf(wx, wz);
      // Organic foam ribbon centered at sdf ≈ 0.16 with half-width 0.11..0.16m (full width 0.22..0.32m)
      const ripple = Math.sin(wx * 0.95 + wz * 0.72) * 0.09 + Math.cos(wx * 0.55 - wz * 1.05) * 0.07;
      const halfWidth = 0.125 + Math.sin(wx * 0.4 + wz * 0.35) * 0.03;
      const dist = Math.abs(sdf - 0.16 - ripple);
      let foamAlpha = 0;
      if (dist < halfWidth) {
        const inner = 1 - dist / halfWidth;
        foamAlpha = inner * inner * 0.45;
      }
      // Subtle translucent shallow turquoise tint just offshore (sdf in [0.05, 2.2])
      const shallow = sdf > 0.02 && sdf < 2.4 ? Math.max(0, 1 - Math.abs(sdf - 0.85) / 1.55) * 0.18 : 0;
      const idx = (py * size + px) * 4;
      if (foamAlpha >= shallow && foamAlpha > 0.005) {
        // #DFFFF5 pastel mint-white shoreline foam
        d[idx] = 223;
        d[idx + 1] = 255;
        d[idx + 2] = 245;
        d[idx + 3] = Math.round(foamAlpha * 255);
      } else {
        d[idx] = 178;
        d[idx + 1] = 244;
        d[idx + 2] = 246;
        d[idx + 3] = Math.round(shallow * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(terrain.width, terrain.depth),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 1.0, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((terrain.minX + terrain.maxX) * 0.5, 0.025, (terrain.minZ + terrain.maxZ) * 0.5);
  return mesh;
}

/**
 * Build subtle distant island silhouettes on the horizon for postcard depth.
 */
function buildDistantIslands(parent) {
  const mat1 = new THREE.MeshStandardMaterial({ color: 0x8cc8b8, roughness: 0.95 });
  const mat2 = new THREE.MeshStandardMaterial({ color: 0xa4d2c6, roughness: 0.95 });
  const specs = [
    [-46, -42, 16, 4.2, 10, mat1],
    [48, -46, 20, 5.4, 12, mat2],
    [54, 18, 12, 3.2, 9, mat1],
  ];
  for (const [x, z, rx, ry, rz, mat] of specs) {
    const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), mat);
    mound.scale.set(rx, ry, rz);
    mound.position.set(x, -0.15, z);
    parent.add(mound);
  }
}

/**
 * Build bridge railing posts, top rails, and center timber joining strip matching
 * the authoritative bridge railing colliders (`z = 1.64` & `z = 4.36`, deck `Y = 1.00`).
 */
function buildBridgeDetails(parent) {
  const postMat = new THREE.MeshStandardMaterial({ color: 0x9c6e4b, roughness: 0.88 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xd9a878, roughness: 0.84 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf4e3be, roughness: 0.85 });

  // Center timber joining strip concealing seam between west & east deck modules at X = 11.67
  const seamStrip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 2.94), postMat);
  seamStrip.position.set(11.67, 0.99, 3.0);
  seamStrip.receiveShadow = true;
  parent.add(seamStrip);

  // Subtle abutment ramp timbers at west (X=8.0) and east (X=15.34) seams
  for (const ax of [8.02, 15.32]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 2.92), postMat);
    cap.position.set(ax, 0.985, 3.0);
    cap.receiveShadow = true;
    parent.add(cap);
  }

  // Railing posts & top timber rails on north (z=1.64) and south (z=4.36)
  const postXs = [8.25, 10.0, 11.67, 13.34, 15.09];
  for (const sz of [1.64, 4.36]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(7.05, 0.11, 0.12), railMat);
    rail.position.set(11.67, 1.72, sz);
    rail.castShadow = true;
    parent.add(rail);

    for (const px of postXs) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 1.65, 8), postMat);
      post.position.set(px, 1.02, sz);
      post.castShadow = true;
      parent.add(post);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.07, 8), ropeMat);
      cap.position.set(px, 1.86, sz);
      parent.add(cap);
    }
  }

  // Short beach pier end-posts cleanly positioned along outer pier edges
  for (const sz of [1.82, 4.18]) {
    for (const px of [29.8, 32.85]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.55, 8), postMat);
      post.position.set(px, 0.48, sz);
      post.castShadow = true;
      parent.add(post);
    }
  }
}

/**
 * Restrained drifting curved blossom petals near orchard & cove (capped <= 40 desktop / <= 20 mobile).
 */
function buildOrchardPetals(parent, terrain, isMobile = false) {
  const count = isMobile ? 16 : 28;
  const petals = [];
  const geo = new THREE.PlaneGeometry(0.13, 0.09);
  const mats = [
    new THREE.MeshBasicMaterial({ color: 0xffcce2, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
    new THREE.MeshBasicMaterial({ color: 0xfff5fa, side: THREE.DoubleSide, transparent: true, opacity: 0.74 }),
  ];

  // Anchor petals softly around Blossom Garden and Cloudberry Cove cherry trees
  const centers = [
    [-12.5, -2.5, 5.5],
    [-4.8, -5.5, 4.5],
    [4.8, -5.8, 4.2],
  ];

  let seed = 9103;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const [cx, cz, rad] = centers[i % centers.length];
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * rad;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const gy = terrain.getGroundHeight(x, z) ?? 1.6;
    const mesh = new THREE.Mesh(geo, mats[i % mats.length]);
    mesh.position.set(x, gy + 0.6 + rand() * 3.6, z);
    mesh.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    parent.add(mesh);
    petals.push({
      mesh,
      cx,
      cz,
      rad,
      phase: rand() * Math.PI * 2,
      speedY: 0.20 + rand() * 0.16,
      driftX: 0.16 + rand() * 0.14,
      driftZ: 0.10 + rand() * 0.12,
    });
  }
  return petals;
}

export const CLOUDBERRY_COVE_AREA = {
  ...AREA_MANIFESTS.cloudberry_cove,
  build({ shadowTex, notify, assets, isCancelled = () => false, isMobile = false }) {
    const terrain = getSharedIslandTerrain();
    const root = new THREE.Group();
    const colliders = buildIslandCoreColliders(terrain);
    const collisionWorld = new CollisionWorld(colliders);
    const extraInteractables = [];
    const fadeOccluders = [];
    const solidOccluders = [];
    const swayingProps = [];
    const lanternGlowMaterials = [];
    const lanternShadeMaterials = [];
    const lanternPoolMeshes = [];
    let latestPalette = null;

    // 1. Gradient Sky Dome
    const skyDome = buildSkyDome(115);
    root.add(skyDome.mesh);

    // 2. Stylized Ocean Plane + Irregular Coastline Foam + Distant Islands
    const waterTex = createWaterTexture('#59C6CC');
    const waterMat = new THREE.MeshStandardMaterial({
      map: waterTex,
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.06,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(210, 210), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(3, 0.0, -3);
    water.receiveShadow = true;
    root.add(water);

    const foamMesh = buildCoastlineFoamMesh(terrain);
    root.add(foamMesh);

    buildDistantIslands(root);

    // 3. Authoritative Triangulated Terrain Mesh (exact 1:1 match with terrain.getGroundHeight!)
    const meshArrays = terrain.buildMeshArrays();
    const terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(meshArrays.positions, 3));
    terrainGeo.setAttribute('uv', new THREE.BufferAttribute(meshArrays.uvs, 2));
    terrainGeo.setIndex(new THREE.BufferAttribute(meshArrays.indices, 1));
    terrainGeo.computeVertexNormals();

    const groundTex = createUnifiedIslandTexture(terrain);
    const groundMesh = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.93, metalness: 0.0 }),
    );
    groundMesh.receiveShadow = true;
    root.add(groundMesh);

    // 4. Mushroom Cottage at (0, gy, -5.8) — dominant Home landmark
    const cottageY = terrain.getGroundHeight(0, -5.8) ?? 1.60;
    const cottage = buildCottage(shadowTex);
    cottage.position.set(0, cottageY, -5.8);
    root.add(cottage);
    if (cottage.userData.roofGroup) {
      fadeOccluders.push(cottage.userData.roofGroup);
    }

    // Welcoming mint door glow ring on cottage doorstep
    const doorY = terrain.getGroundHeight(0, -2.75) ?? 1.60;
    const doorGlow = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.64, 24),
      new THREE.MeshBasicMaterial({
        color: 0x8ef2e0,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    doorGlow.rotation.x = -Math.PI / 2;
    doorGlow.position.set(0, doorY + 0.035, -2.75);
    root.add(doorGlow);

    // Interactive Pink Heart Mailbox beside cottage
    const mailboxY = terrain.getGroundHeight(2.55, -3.35) ?? 1.60;
    const mailbox = buildMailbox(shadowTex);
    mailbox.group.position.set(2.55, mailboxY, -3.35);
    mailbox.group.rotation.y = -0.28;
    root.add(mailbox.group);
    extraInteractables.push({
      id: 'cove_mailbox',
      x: 2.55,
      z: -2.45,
      radius: 1.55,
      label: 'Check Pink Mailbox',
      icon: '💌',
      priority: 1,
      onInteract: () => {
        mailbox.bounce = 1.0;
        notify('💌 Postcard from Hello Kitty: "Walk across the wooden bridge east to Starlight Beach, or climb through Blossom Garden to the Cloudrest gazebo!"');
      },
    });

    // 5. Bridge & Pier Structural Details + Walkway Deck Modules (`bb_dock_walkwaywood_var01`)
    buildBridgeDetails(root);

    // Subtle ground-click deck colliders for raycasting tap-to-walk on bridge & pier
    const bridgeClickPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(7.54, 2.90),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    bridgeClickPlane.rotation.x = -Math.PI / 2;
    bridgeClickPlane.position.set(11.67, 1.005, 3.0);
    root.add(bridgeClickPlane);

    const pierClickPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 2.70),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    pierClickPlane.rotation.x = -Math.PI / 2;
    pierClickPlane.position.set(31.25, 0.685, 3.0);
    root.add(pierClickPlane);

    // Soft warm #FFCB83 local point lights for twilight/starlight (budget <= 4 desktop, <= 2 mobile;
    // positioned at lamps near cottage, plaza junction & bridge so no harsh doorway pink hotspot occurs)
    const duskLights = [];
    const lampLightCoords = isMobile
      ? [
          [-2.95, 3.45, -1.9],
          [6.1, 3.25, 0.85],
        ]
      : [
          [-2.95, 3.45, -1.9],
          [6.1, 3.25, 0.85],
          [7.5, 2.75, 1.25],
          [16.0, 2.75, 1.25],
        ];
    for (const [lx, ly, lz] of lampLightCoords) {
      const pl = new THREE.PointLight(0xffcb83, 0.0, 4.5, 2);
      pl.position.set(lx, ly, lz);
      root.add(pl);
      duskLights.push(pl);
    }

    const lanternGlowTex = createLanternGlowTexture();
    const sceneryGroup = new THREE.Group();
    root.add(sceneryGroup);

    // 6. Instantiate Verified Walkway Decks (`bb_dock_walkwaywood_var01`) aligned to exact top Y
    if (assets) {
      for (const mod of ISLAND_WALKWAY_MODULES) {
        assets
          .createPropInstance(mod.slug, { sizing: { mode: 'native' } })
          .then((inst) => {
            if (isCancelled()) {
              disposeObjectTree(inst);
              return;
            }
            inst.rotation.y = mod.yaw;
            inst.updateMatrixWorld(true);
            // Measure actual deck top Y offset separately instead of guessing origin!
            const box = new THREE.Box3().setFromObject(inst);
            const topOffset = Number.isFinite(box.max.y) ? box.max.y : 0.42;
            inst.position.set(mod.x, mod.targetTopY - topOffset, mod.z);
            sceneryGroup.add(inst);
          })
          .catch(() => {});
      }

      // 7. Instantiate all Verified HKIA District Scenery Props from ISLAND_SCENERY
      for (let i = 0; i < ISLAND_SCENERY.length; i++) {
        const spec = ISLAND_SCENERY[i];
        assets
          .createPropInstance(spec.slug, { sizing: spec.sizing })
          .then((inst) => {
            if (isCancelled()) {
              disposeObjectTree(inst);
              return;
            }
            const gy = terrain.getGroundHeight(spec.x, spec.z) ?? 0;
            const holder = new THREE.Group();
            holder.position.set(spec.x, gy, spec.z);
            holder.rotation.y = spec.yaw || 0;
            holder.add(inst);
            sceneryGroup.add(holder);

            // Soft grounded radial blob shadow (~85% of object's footprint, 0.015m above terrain)
            if (spec.slug !== 'flower_daisy_bloom' && spec.slug !== 'decor_cloud_floorstar_pink') {
              const ms = inst.userData?.measuredSize;
              const footRadius = ms ? Math.max(ms.x, ms.z) * 0.5 : (spec.collider?.r ?? 0.6);
              const shadowR = Math.max(0.28, Math.min(2.1, footRadius * 0.85));
              addBlobShadow(holder, shadowTex, shadowR, 0.015);
            }

            if (spec.canopyFade) {
              fadeOccluders.push(holder);
            }
            if (spec.sway) {
              swayingProps.push({ obj: inst, phase: i * 0.93 });
            }
            if (spec.lanternGlow) {
              // Make actual lamp shade / lantern glass meshes glow warmly (#FFD996, up to 1.4 at starlight!)
              const isShadeOrGlass = (matName, meshName, slug) => {
                const n = `${matName || ''} ${meshName || ''}`.toLowerCase();
                if (slug === 'decor_coastal_lampstanding') return true;
                if (slug === 'decor_ccourt_star') return true;
                return n.includes('shade') || n.includes('light') || n.includes('glass') || n.includes('globe') || n.includes('core');
              };
              const curGlow = latestPalette?.lanternGlow ?? 0.08;
              inst.traverse((child) => {
                if (!child.isMesh || !child.material) return;
                const isArr = Array.isArray(child.material);
                const mats = isArr ? child.material : [child.material];
                let changed = false;
                const cloned = mats.map((m) => {
                  if (!m || !m.emissive || !isShadeOrGlass(m.name, child.name, spec.slug)) return m;
                  changed = true;
                  const c = m.clone();
                  c.userData = { ...(c.userData || {}), _sharedTemplateResource: false };
                  c.emissive = new THREE.Color(0xffd996);
                  const isFullBody = spec.slug === 'decor_coastal_lampstanding';
                  c.userData._maxEmissive = isFullBody ? 0.62 : 1.4;
                  c.emissiveIntensity = curGlow > 0.25 ? ((curGlow - 0.25) / 0.75) * c.userData._maxEmissive : 0.06;
                  lanternShadeMaterials.push(c);
                  return c;
                });
                if (changed) {
                  child.material = isArr ? cloned : cloned[0];
                }
              });

              // Subtle warm ground pool beneath lamp
              const poolMat = new THREE.MeshBasicMaterial({
                map: lanternGlowTex,
                transparent: true,
                opacity: 0.05 + curGlow * 0.52,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              });
              const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), poolMat);
              pool.rotation.x = -Math.PI / 2;
              pool.position.y = 0.03;
              holder.add(pool);
              lanternPoolMeshes.push(poolMat);

              const bulbMat = new THREE.MeshBasicMaterial({
                color: 0xffd996,
                transparent: true,
                opacity: curGlow > 0.3 ? 0.14 + curGlow * 0.42 : 0.0,
                depthWrite: false,
              });
              const bulbH = spec.sizing?.target ? spec.sizing.target * 0.82 : 1.6;
              const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), bulbMat);
              orb.position.y = bulbH;
              holder.add(orb);
              lanternGlowMaterials.push(bulbMat);
            }
          })
          .catch(() => {});
      }
    }

    // 8. Capped Orchard Petals (<= 28 desktop / <= 16 mobile)
    const petals = buildOrchardPetals(root, terrain, isMobile);

    return {
      root,
      groundMesh,
      raycastGroundTargets: [groundMesh, bridgeClickPlane, pierClickPlane],
      terrain,
      colliders,
      collisionWorld,
      extraInteractables,
      fadeOccluders,
      solidOccluders,
      getGroundHeight: (x, z) => terrain.getGroundHeight(x, z),
      getGroundNormal: (x, z) => terrain.getGroundNormal(x, z),
      isWalkable: (x, z) => terrain.isWalkable(x, z),
      getSurfaceType: (x, z) => terrain.getSurfaceType(x, z),
      getDistrictAt: (x, z) => terrain.getDistrictAt(x, z),
      getDeckAt: (x, z) => terrain.getDeckAt(x, z),
      addCollider(col) {
        const added = collisionWorld.add(col);
        if (added) colliders.push(added);
        return added;
      },
      removeCollider(col) {
        if (!col) return false;
        const idx = colliders.indexOf(col);
        if (idx !== -1) colliders.splice(idx, 1);
        return collisionWorld.removeById(col.id);
      },
      getPlayBounds(activityId) {
        if (activityId === 'star_catch') {
          return { centerX: 22.0, centerZ: 7.5, radius: 4.25 };
        }
        return { centerX: 0, centerZ: 1.5, radius: 8.5 };
      },
      applyLighting(pal) {
        if (!pal) return;
        latestPalette = pal;
        skyDome.setPalette(pal);
        if (pal.waterBase != null) {
          waterMat.color.setHex(pal.waterBase).lerp(new THREE.Color(0xffffff), 0.36);
        }
        const glow = pal.lanternGlow ?? 0.08;
        const nightFactor = Math.max(0, Math.min(1, (glow - 0.25) / 0.75));
        if (cottage.userData.windowGlassMat) {
          cottage.userData.windowGlassMat.emissive.setHex(0xffd996);
          cottage.userData.windowGlassMat.emissiveIntensity = 0.18 + nightFactor * 1.22;
        }
        // Restrained warm eave bulbs (no harsh doorway pink hotspot)
        for (const bm of cottage.userData.bulbMats || []) {
          bm.emissiveIntensity = 0.22 + nightFactor * 0.42;
        }
        for (const sm of lanternShadeMaterials) {
          const maxE = sm.userData?._maxEmissive ?? 1.4;
          sm.emissiveIntensity = 0.06 + nightFactor * (maxE - 0.06);
        }
        for (const m of lanternPoolMeshes) {
          m.opacity = 0.05 + nightFactor * 0.56;
        }
        for (const m of lanternGlowMaterials) {
          m.opacity = nightFactor > 0.05 ? 0.12 + nightFactor * 0.42 : 0.0;
        }
        for (const pl of duskLights) {
          pl.intensity = nightFactor * 2.2;
        }
      },
      update(dt, elapsed) {
        waterTex.offset.x = (elapsed * 0.015) % 1;
        waterTex.offset.y = Math.sin(elapsed * 0.24) * 0.022;
        foamMesh.position.y = 0.028 + Math.sin(elapsed * 1.35) * 0.008;
        doorGlow.scale.setScalar(0.95 + Math.sin(elapsed * 3.0) * 0.07);

        for (const s of swayingProps) {
          s.obj.rotation.z = Math.sin(elapsed * 1.15 + s.phase) * 0.018;
          s.obj.rotation.x = Math.cos(elapsed * 0.85 + s.phase) * 0.012;
        }

        if (mailbox.bounce > 0) {
          mailbox.bounce = Math.max(0, mailbox.bounce - dt * 2.2);
          const b = Math.sin(mailbox.bounce * Math.PI * 3) * mailbox.bounce * 0.14;
          mailbox.head.position.y = 1.05 + Math.abs(b);
          mailbox.head.rotation.z = b * 1.2;
        }

        for (const p of petals) {
          p.mesh.position.y -= p.speedY * dt;
          p.mesh.position.x += Math.sin(elapsed * 0.85 + p.phase) * p.driftX * dt;
          p.mesh.position.z += Math.cos(elapsed * 0.65 + p.phase) * p.driftZ * dt;
          p.mesh.rotation.x += dt * 0.85;
          p.mesh.rotation.y += dt * 1.05;
          const gy = terrain.getGroundHeight(p.mesh.position.x, p.mesh.position.z) ?? 1.5;
          if (p.mesh.position.y < gy + 0.08) {
            const a = ((elapsed * 1.3 + p.phase) % (Math.PI * 2));
            const r = (0.3 + ((p.phase * 1.7) % 0.7)) * p.rad;
            const nx = p.cx + Math.cos(a) * r;
            const nz = p.cz + Math.sin(a) * r;
            const ngy = terrain.getGroundHeight(nx, nz) ?? 2.0;
            p.mesh.position.set(nx, ngy + 3.4 + (p.phase % 1.4), nz);
          }
        }
      },
    };
  },
};
