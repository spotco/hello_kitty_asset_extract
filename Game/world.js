import * as THREE from '../web_character_viewer/vendor/three.module.js';

export const ISLAND_RADIUS = 17.5;

/**
 * Gentle cozy hill elevation for Cloudberry Cove (flat around the cottage & central plaza,
 * tapering gently down toward the sandy shoreline & ocean).
 */
export function getGroundHeight(x, z) {
  // Flat wooden pier extending south into the cove
  if (Math.abs(x) < 1.55 && z >= 13.0 && z <= 19.8) {
    return 0.14;
  }
  const dist = Math.hypot(x, z);
  if (dist <= 11.5) {
    return 0.0;
  }
  if (dist >= ISLAND_RADIUS) {
    return -0.95;
  }
  const t = (dist - 11.5) / (ISLAND_RADIUS - 11.5);
  const smooth = t * t * (3 - 2 * t);
  return -0.95 * smooth;
}

/**
 * Check if a point (x, z) is walkable on the island or wooden pier.
 */
export function isOnPier(x, z) {
  return Math.abs(x) < 1.25 && z >= 12.2 && z <= 19.2;
}

/**
 * Paint a lush 2048x2048 pastel storybook meadow + winding sandy path texture.
 */
function createIslandGroundTexture() {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Map world (-R..+R) to canvas (0..size)
  const worldSpan = ISLAND_RADIUS * 2.08;
  const toPx = (wx, wz) => [
    ((wx / worldSpan) + 0.5) * size,
    ((wz / worldSpan) + 0.5) * size,
  ];
  const scalePx = size / worldSpan;

  // 1. Base sandy beach outer ring + soft mint-lime grass inner island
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

  // 2. Soft painted sunlight & pastel clover mottling on grass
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
    const isLight = rand() > 0.42;
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, isLight ? 'rgba(210, 250, 165, 0.34)' : 'rgba(116, 198, 108, 0.22)');
    g.addColorStop(1, 'rgba(180, 235, 140, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle decorative tiny grass tufts
  ctx.strokeStyle = 'rgba(105, 185, 95, 0.32)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 240; i++) {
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

  // 3. Winding sandy-cream storybook paths (matching Cloudberry Cove screenshot!)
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

  // Main N-S path: Cottage Door -> Central Plaza -> South Pier
  const mainPath = [
    [0.0, -3.2],
    [0.0, -0.8],
    [0.15, 2.2],
    [-0.1, 6.0],
    [0.0, 10.2],
    [0.0, 13.8],
  ];
  // East curve path: Plaza -> Pekkle's corner -> East flower meadow -> loops behind cottage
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
  // Cozy southwest picnic spur
  const westSpur = [
    [-0.1, 5.2],
    [-3.8, 6.0],
    [-7.0, 5.4],
  ];
  // Southeast garden spur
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

  // Outer warm golden edge
  allPaths.forEach(([pts, w]) => strokePath(pts, w + 0.34, 'rgba(224, 198, 138, 0.85)'));
  // Main warm cream path fill
  allPaths.forEach(([pts, w]) => strokePath(pts, w, '#F7E7BD'));
  // Inner sunlit highlight
  allPaths.forEach(([pts, w]) => strokePath(pts, w * 0.56, 'rgba(255, 248, 224, 0.6)'));

  // Soft circular central plaza right in front of the cottage (where Cinnamoroll starts!)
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

  // Warm little pebbles along the paths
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

/**
 * Paint scalloped pastel-pink dome roof shingles matching game_screenshot_1.jpg!
 */
function createScallopedRoofTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F29BB9';
  ctx.fillRect(0, 0, size, size);

  const cols = 10;
  const rows = 10;
  const cw = size / cols;
  const ch = size / rows;

  const tones = ['#F8AEC7', '#F29AB8', '#EC8EAD', '#FBB9D0'];
  for (let r = 0; r <= rows; r++) {
    const y = r * ch;
    const xOffset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const x = c * cw + xOffset;
      const tone = tones[(r * 3 + c + 16) % tones.length];
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.arc(x, y, cw * 0.55, 0, Math.PI * 2);
      ctx.fill();

      // Subtle darker scallop bottom rim
      ctx.strokeStyle = 'rgba(205, 108, 144, 0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, cw * 0.52, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();

      // Soft highlight dot on top of shingle
      ctx.fillStyle = 'rgba(255, 236, 244, 0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y - cw * 0.14, cw * 0.22, cw * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/**
 * Paint sparkling pastel turquoise ocean wave texture.
 */
function createWaterTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#89D8F2';
  ctx.fillRect(0, 0, size, size);

  // Soft aqua mottling
  let s = 1337;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 45; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 28 + rand() * 56;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() > 0.5 ? 'rgba(176, 238, 255, 0.42)' : 'rgba(104, 198, 232, 0.32)');
    g.addColorStop(1, 'rgba(137, 216, 242, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized white sparkle wave dashes (just like game_screenshot_1.jpg!)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  for (let i = 0; i < 54; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 14 + rand() * 34;
    const h = 3.5 + rand() * 3.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h * 0.5);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

function createBlobShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(62, 114, 78, 0.38)');
  g.addColorStop(0.55, 'rgba(62, 114, 78, 0.18)');
  g.addColorStop(1, 'rgba(62, 114, 78, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addBlobShadow(parent, shadowTex, radius, yOffset = 0.025) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = yOffset;
  parent.add(mesh);
  return mesh;
}

function createHeartGeometry(scale = 0.25) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.35 * scale);
  shape.bezierCurveTo(0.45 * scale, 0.0, 0.52 * scale, 0.52 * scale, 0.22 * scale, 0.62 * scale);
  shape.bezierCurveTo(0.05 * scale, 0.67 * scale, 0, 0.48 * scale, 0, 0.38 * scale);
  shape.bezierCurveTo(0, 0.48 * scale, -0.05 * scale, 0.67 * scale, -0.22 * scale, 0.62 * scale);
  shape.bezierCurveTo(-0.52 * scale, 0.52 * scale, -0.45 * scale, 0.0, 0, -0.35 * scale);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.08 * scale,
    bevelEnabled: true,
    bevelThickness: 0.03 * scale,
    bevelSize: 0.025 * scale,
    bevelSegments: 2,
  });
}

/**
 * Build the iconic pink scalloped-roof cottage from game_screenshot_1.jpg!
 */
function buildCottage(shadowTex) {
  const group = new THREE.Group();
  const roofTex = createScallopedRoofTexture();

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xe6c89d, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.78 });
  const roofRimMat = new THREE.MeshStandardMaterial({ color: 0xf49ec0, roughness: 0.8 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x80d4d6, roughness: 0.65 });
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0xfff8ec, roughness: 0.8 });
  const heartMat = new THREE.MeshStandardMaterial({ color: 0xf896ba, roughness: 0.55 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf7ce5b, roughness: 0.42, metalness: 0.15 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff3ba,
    emissive: 0xffe484,
    emissiveIntensity: 0.25,
    roughness: 0.35,
  });

  // Ground shadow & stone doorstep
  addBlobShadow(group, shadowTex, 3.6, 0.02);

  const step = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.14, 24), trimMat);
  step.position.set(0, 0.07, 2.25);
  step.scale.set(1.15, 1, 0.62);
  step.receiveShadow = true;
  group.add(step);

  // Rounded cream cottage body
  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(2.42, 2.52, 0.36, 28), trimMat);
  baseRing.position.y = 0.18;
  baseRing.castShadow = true;
  baseRing.receiveShadow = true;
  group.add(baseRing);

  const walls = new THREE.Mesh(new THREE.CylinderGeometry(2.34, 2.4, 2.0, 28), wallMat);
  walls.position.y = 1.24;
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(walls);

  // Iconic plump pink mushroom/scalloped dome roof!
  const roofDome = new THREE.Mesh(
    new THREE.SphereGeometry(2.85, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.54),
    roofMat,
  );
  roofDome.position.y = 1.98;
  roofDome.scale.set(1.0, 0.92, 1.0);
  roofDome.castShadow = true;
  roofDome.receiveShadow = true;
  group.add(roofDome);

  // Scalloped roof overhang brim
  const roofBrim = new THREE.Mesh(new THREE.TorusGeometry(2.74, 0.22, 12, 32), roofRimMat);
  roofBrim.rotation.x = Math.PI / 2;
  roofBrim.position.y = 2.02;
  roofBrim.castShadow = true;
  group.add(roofBrim);

  // Cute cozy brick chimney on the back-right of the roof
  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 1.15, 0.62),
    new THREE.MeshStandardMaterial({ color: 0xd29c78, roughness: 0.85 }),
  );
  chimney.position.set(1.45, 3.85, -0.75);
  chimney.rotation.z = -0.14;
  chimney.castShadow = true;
  group.add(chimney);

  const chimneyCap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.76), wallMat);
  chimneyCap.position.set(1.52, 4.44, -0.75);
  chimneyCap.rotation.z = -0.14;
  group.add(chimneyCap);

  // Front arched doorway + pastel turquoise door + pink heart plaque
  const porchArch = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.55, 20), doorFrameMat);
  porchArch.rotation.x = Math.PI / 2;
  porchArch.position.set(0, 1.48, 2.18);
  porchArch.castShadow = true;
  group.add(porchArch);

  const porchBox = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.48, 0.55), doorFrameMat);
  porchBox.position.set(0, 0.74, 2.18);
  porchBox.castShadow = true;
  group.add(porchBox);

  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.42, 0.14), doorMat);
  doorPanel.position.set(0, 0.78, 2.44);
  group.add(doorPanel);

  const doorArch = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.14, 20), doorMat);
  doorArch.rotation.x = Math.PI / 2;
  doorArch.position.set(0, 1.48, 2.44);
  group.add(doorArch);

  // Pink heart medallion on the turquoise door
  const doorHeartBack = new THREE.Mesh(createHeartGeometry(0.62), doorFrameMat);
  doorHeartBack.position.set(0, 1.24, 2.5);
  group.add(doorHeartBack);

  const doorHeart = new THREE.Mesh(createHeartGeometry(0.46), heartMat);
  doorHeart.position.set(0, 1.26, 2.54);
  group.add(doorHeart);

  // Golden doorknob
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), goldMat);
  knob.position.set(0.44, 0.88, 2.56);
  group.add(knob);

  // Round dormer attic window above the door + cute pink bow!
  const atticFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.48, 20), doorFrameMat);
  atticFrame.rotation.x = Math.PI / 2;
  atticFrame.position.set(0, 2.74, 2.48);
  atticFrame.castShadow = true;
  group.add(atticFrame);

  const atticGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.52, 20), windowGlassMat);
  atticGlass.rotation.x = Math.PI / 2;
  atticGlass.position.set(0, 2.74, 2.5);
  group.add(atticGlass);

  // Window crossbars
  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.88, 0.56), doorFrameMat);
  barV.position.set(0, 2.74, 2.51);
  group.add(barV);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.56), doorFrameMat);
  barH.position.set(0, 2.74, 2.51);
  group.add(barH);

  // Cute pink bow under the attic window
  const bowL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), heartMat);
  bowL.scale.set(1.3, 0.8, 0.55);
  bowL.position.set(-0.2, 2.18, 2.76);
  bowL.rotation.z = 0.25;
  group.add(bowL);
  const bowR = bowL.clone();
  bowR.position.x = 0.2;
  bowR.rotation.z = -0.25;
  group.add(bowR);
  const bowC = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), heartMat);
  bowC.position.set(0, 2.18, 2.8);
  group.add(bowC);

  // Two cozy side windows with pastel flowerboxes
  for (const side of [-1, 1]) {
    const angle = side * 0.72;
    const winGroup = new THREE.Group();
    winGroup.position.set(Math.sin(angle) * 2.32, 1.32, Math.cos(angle) * 2.32);
    winGroup.rotation.y = angle;

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.88, 0.16), doorFrameMat);
    winGroup.add(frame);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.7, 0.2), windowGlassMat);
    winGroup.add(glass);

    const box = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.24, 0.34), trimMat);
    box.position.set(0, -0.52, 0.14);
    winGroup.add(box);

    const flowerColors = [0xffa6c9, 0xfff3a8, 0x9de6f6];
    for (let i = -1; i <= 1; i++) {
      const bush = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x7fd47c, roughness: 0.85 }),
      );
      bush.position.set(i * 0.28, -0.35, 0.18);
      winGroup.add(bush);
      const fl = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 8, 8),
        new THREE.MeshStandardMaterial({ color: flowerColors[i + 1], roughness: 0.7 }),
      );
      fl.position.set(i * 0.28, -0.24, 0.24);
      winGroup.add(fl);
    }
    group.add(winGroup);
  }

  // Festive colorful fairy garland lights around the roof brim (matching screenshot 1!)
  const bulbColors = [0xff7da8, 0xffe46b, 0x7ae3f7, 0x9ef098, 0xff9b71];
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI * 0.65 + (i / 15) * Math.PI * 1.3;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 10, 10),
      new THREE.MeshStandardMaterial({
        color: bulbColors[i % bulbColors.length],
        emissive: bulbColors[i % bulbColors.length],
        emissiveIntensity: 0.45,
        roughness: 0.35,
      }),
    );
    bulb.position.set(Math.sin(a) * 2.74, 1.88 + Math.sin(i * 1.7) * 0.06, Math.cos(a) * 2.74);
    group.add(bulb);
  }

  return group;
}

/**
 * Build a chunky, fluffy pastel tree (either Cherry-Blossom Pink or Mint-Lime Green).
 */
function buildStylizedTree(variant, scale, shadowTex) {
  const group = new THREE.Group();
  const isPink = variant === 'pink';

  addBlobShadow(group, shadowTex, 1.75 * scale, 0.02);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xa2745a, roughness: 0.92 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 1.75, 12), trunkMat);
  trunk.position.y = 0.85;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  const foliageColors = isPink ? [0xf6b2d2, 0xfbc6df, 0xe89bc0] : [0x8cd978, 0xa2e587, 0x7bc96b];
  const puffs = [
    [0, 2.55, 0, 1.28, 0],
    [-0.78, 2.12, 0.32, 0.92, 1],
    [0.82, 2.16, 0.25, 0.88, 2],
    [0.08, 2.2, -0.72, 0.95, 2],
    [-0.25, 3.12, 0.12, 0.85, 1],
  ];

  const foliageGroup = new THREE.Group();
  puffs.forEach(([x, y, z, r, ci]) => {
    const mat = new THREE.MeshStandardMaterial({ color: foliageColors[ci], roughness: 0.82 });
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), mat);
    puff.position.set(x, y, z);
    puff.scale.set(1.06, 0.94, 1.04);
    puff.castShadow = true;
    puff.receiveShadow = true;
    foliageGroup.add(puff);
  });

  // Little white blossom accents on pink trees (just like screenshot 1!)
  if (isPink) {
    const blossomMat = new THREE.MeshStandardMaterial({ color: 0xfffafc, roughness: 0.7 });
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffe478, roughness: 0.6 });
    const spots = [
      [-0.7, 2.32, 1.06],
      [0.65, 2.5, 0.98],
      [-0.1, 3.25, 0.85],
      [0.95, 1.98, 0.72],
      [-1.08, 2.02, 0.68],
    ];
    spots.forEach(([bx, by, bz]) => {
      const fl = new THREE.Group();
      fl.position.set(bx, by, bz);
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), blossomMat);
      petal.scale.set(1.3, 1.3, 0.45);
      fl.add(petal);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), centerMat);
      dot.position.z = 0.05;
      fl.add(dot);
      foliageGroup.add(fl);
    });
  }

  group.add(foliageGroup);
  group.scale.setScalar(scale);
  return { group, foliageGroup };
}

/**
 * Festive mini pine tree with yellow star & red ribbon bows (right next to cottage in screenshot 1!).
 */
function buildFestivePine(shadowTex) {
  const group = new THREE.Group();
  addBlobShadow(group, shadowTex, 1.1, 0.02);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 0.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x9b6d52, roughness: 0.9 }),
  );
  trunk.position.y = 0.25;
  trunk.castShadow = true;
  group.add(trunk);

  const pineMat = new THREE.MeshStandardMaterial({ color: 0x3fa376, roughness: 0.82 });
  const tiers = [
    [0.88, 0.95, 0.86],
    [0.68, 0.85, 1.48],
    [0.46, 0.74, 2.04],
  ];
  tiers.forEach(([r, h, y]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 14), pineMat);
    cone.position.y = y;
    cone.castShadow = true;
    cone.receiveShadow = true;
    group.add(cone);
  });

  // Yellow star topper
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffdf5c,
    emissive: 0xffc83b,
    emissiveIntensity: 0.3,
    roughness: 0.4,
  });
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), starMat);
  star.position.y = 2.52;
  star.scale.set(1.0, 1.15, 0.45);
  star.castShadow = true;
  group.add(star);

  // Cute ornaments
  const ornColors = [0xff5c7a, 0xffdf6b, 0x8be7ff, 0xff94c2];
  for (let i = 0; i < 12; i++) {
    const tier = i % 3;
    const angle = i * 1.65;
    const rad = [0.72, 0.52, 0.34][tier];
    const y = [0.76, 1.38, 1.92][tier];
    const orn = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 10),
      new THREE.MeshStandardMaterial({ color: ornColors[i % ornColors.length], roughness: 0.4 }),
    );
    orn.position.set(Math.cos(angle) * rad, y, Math.sin(angle) * rad);
    group.add(orn);
  }

  return { group, star };
}

/**
 * Pink heart mailbox on a wooden post (interactive!).
 */
function buildMailbox(shadowTex) {
  const group = new THREE.Group();
  addBlobShadow(group, shadowTex, 0.55, 0.02);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0xa97a5b, roughness: 0.88 });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0xffeef4, roughness: 0.65 });
  const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf48fb4, roughness: 0.6 });
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xe25878, roughness: 0.55 });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.95, 10), woodMat);
  post.position.y = 0.47;
  post.castShadow = true;
  group.add(post);

  const head = new THREE.Group();
  head.position.y = 1.05;

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.38, 0.68), boxMat);
  body.castShadow = true;
  head.add(body);

  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.68, 14), pinkMat);
  top.rotation.x = Math.PI / 2;
  top.position.y = 0.18;
  top.castShadow = true;
  head.add(top);

  const heart = new THREE.Mesh(createHeartGeometry(0.24), flagMat);
  heart.position.set(0, 0.02, 0.358);
  head.add(heart);

  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.12), flagMat);
  flag.position.set(0.28, 0.16, 0.05);
  flag.rotation.z = -0.25;
  head.add(flag);

  group.add(head);
  return { group, head, flag };
}

/**
 * White picket fence segment with cozy corner bushes.
 */
function buildPicketFence(length = 2.5) {
  const group = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfffaf2, roughness: 0.78 });
  const postCount = Math.max(3, Math.round(length / 0.46));
  const step = length / (postCount - 1);

  for (let i = 0; i < postCount; i++) {
    const x = -length / 2 + i * step;
    const picket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.68, 0.08), whiteMat);
    picket.position.set(x, 0.34, 0);
    picket.castShadow = true;
    picket.receiveShadow = true;
    group.add(picket);

    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 4), whiteMat);
    tip.rotation.y = Math.PI / 4;
    tip.position.set(x, 0.76, 0);
    group.add(tip);
  }

  for (const railY of [0.22, 0.52]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(length + 0.1, 0.08, 0.06), whiteMat);
    rail.position.set(0, railY, -0.04);
    rail.castShadow = true;
    group.add(rail);
  }

  return group;
}

/**
 * Cozy wooden pier extending into the southern turquoise cove (like the bottom of screenshot 1!).
 */
function buildWoodenPier() {
  const group = new THREE.Group();
  const plankMat = new THREE.MeshStandardMaterial({ color: 0xd9a878, roughness: 0.85 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0xa6774f, roughness: 0.9 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf4e3be, roughness: 0.85 });

  // Planks from z = 12.8 to z = 19.6
  for (let z = 13.0; z <= 19.5; z += 0.54) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.14, 0.44), plankMat);
    plank.position.set(0, 0.07, z);
    plank.castShadow = true;
    plank.receiveShadow = true;
    group.add(plank);
  }

  // Side beams
  for (const sx of [-1.1, 1.1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 7.0), postMat);
    beam.position.set(sx, -0.06, 16.25);
    group.add(beam);
  }

  // Mooring posts
  for (const z of [13.5, 16.3, 19.3]) {
    for (const sx of [-1.32, 1.32]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.55, 10), postMat);
      post.position.set(sx, -0.18, z);
      post.castShadow = true;
      group.add(post);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 10), ropeMat);
      cap.position.set(sx, 0.6, z);
      group.add(cap);
    }
  }

  return group;
}

/**
 * Cozy pastel picnic table & toadstool stools on the western meadow.
 */
function buildPicnicSpot(shadowTex) {
  const group = new THREE.Group();
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.8 });
  const pinkTopMat = new THREE.MeshStandardMaterial({ color: 0xf896ba, roughness: 0.65 });
  const mintTopMat = new THREE.MeshStandardMaterial({ color: 0x8be0cf, roughness: 0.65 });
  const dotMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });

  const makeStool = (x, z, r, h, topMat) => {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    addBlobShadow(s, shadowTex, r * 1.1, 0.02);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.52, h, 12), stemMat);
    stem.position.y = h * 0.5;
    stem.castShadow = true;
    s.add(stem);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.92, 0.18, 16), topMat);
    cap.position.y = h + 0.05;
    cap.castShadow = true;
    cap.receiveShadow = true;
    s.add(cap);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 8, 8), dotMat);
      dot.scale.set(1, 0.35, 1);
      dot.position.set(Math.cos(a) * r * 0.55, h + 0.13, Math.sin(a) * r * 0.55);
      s.add(dot);
    }
    return s;
  };

  group.add(makeStool(0, 0, 0.62, 0.52, pinkTopMat));
  group.add(makeStool(-1.05, 0.35, 0.34, 0.34, mintTopMat));
  group.add(makeStool(1.02, 0.25, 0.34, 0.34, mintTopMat));

  // Tiny teapot on the table
  const pot = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x9ce2f8, roughness: 0.4 }),
  );
  pot.position.set(0.05, 0.76, 0.02);
  pot.castShadow = true;
  group.add(pot);

  return group;
}

/**
 * Scatter adorable low-poly wildflowers & bushes across the meadow.
 */
function buildMeadowFlowersAndBushes(scene, shadowTex) {
  const flowerColors = [0xffffff, 0xffb3d1, 0xfff2a6, 0xb2e8ff];
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x67c46a, roughness: 0.85 });
  const centerMat = new THREE.MeshStandardMaterial({ color: 0xffd95c, roughness: 0.6 });
  const bushColors = [0x6fd07c, 0x84dc84, 0x5cc474];

  // Bushes near cottage & meadow edges
  const bushSpots = [
    [-3.4, -3.5, 0.42],
    [-2.8, -3.3, 0.32],
    [3.1, -3.5, 0.44],
    [3.6, -3.3, 0.34],
    [4.4, -3.5, 0.38],
    [-6.2, -2.6, 0.52],
    [6.5, 2.2, 0.48],
    [-5.2, 8.6, 0.55],
    [5.6, 8.4, 0.5],
  ];
  bushSpots.forEach(([x, z, r], idx) => {
    const b = new THREE.Group();
    b.position.set(x, getGroundHeight(x, z), z);
    addBlobShadow(b, shadowTex, r * 1.15, 0.02);
    const mat = new THREE.MeshStandardMaterial({ color: bushColors[idx % bushColors.length], roughness: 0.85 });
    const main = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
    main.position.y = r * 0.72;
    main.scale.set(1.15, 0.88, 1.05);
    main.castShadow = true;
    b.add(main);
    const side = new THREE.Mesh(new THREE.SphereGeometry(r * 0.72, 10, 8), mat);
    side.position.set(r * 0.6, r * 0.52, r * 0.25);
    side.castShadow = true;
    b.add(side);
    scene.add(b);
  });

  // Scattered wildflowers (keep clear of the central sandy paths)
  let seed = 8842;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const petalGeo = new THREE.SphereGeometry(0.09, 7, 6);
  const centerGeo = new THREE.SphereGeometry(0.055, 7, 6);
  const stemGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.18, 5);

  for (let i = 0; i < 62; i++) {
    const a = rand() * Math.PI * 2;
    const rad = 2.7 + Math.sqrt(rand()) * 10.6;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    // Skip right on top of the cottage or straight center path
    if (Math.hypot(x, z + 5.8) < 3.6) continue;
    if (Math.abs(x) < 1.35 && z > -2.5 && z < 13.5) continue;
    if (Math.hypot(x, z - 0.2) < 2.6) continue;

    const fg = new THREE.Group();
    fg.position.set(x, getGroundHeight(x, z), z);
    const stem = new THREE.Mesh(stemGeo, stemMat);
    stem.position.y = 0.08;
    fg.add(stem);

    const pMat = new THREE.MeshStandardMaterial({
      color: flowerColors[Math.floor(rand() * flowerColors.length)],
      roughness: 0.7,
    });
    const petals = new THREE.Mesh(petalGeo, pMat);
    petals.position.y = 0.18;
    petals.scale.set(1.5, 0.42, 1.5);
    fg.add(petals);

    const center = new THREE.Mesh(centerGeo, centerMat);
    center.position.y = 0.21;
    fg.add(center);
    scene.add(fg);
  }
}

/**
 * Build floating cherry-blossom petals drifting peacefully over Cloudberry Cove.
 */
function buildFloatingPetals(scene) {
  const count = 42;
  const petals = [];
  const geo = new THREE.PlaneGeometry(0.14, 0.1);
  const mats = [
    new THREE.MeshBasicMaterial({ color: 0xffd0e5, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    new THREE.MeshBasicMaterial({ color: 0xfff5fa, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
  ];

  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(geo, mats[i % mats.length]);
    const angle = Math.random() * Math.PI * 2;
    const rad = Math.random() * 14.0;
    mesh.position.set(Math.cos(angle) * rad, 0.8 + Math.random() * 5.2, Math.sin(angle) * rad);
    mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    scene.add(mesh);
    petals.push({
      mesh,
      phase: Math.random() * Math.PI * 2,
      speedY: 0.22 + Math.random() * 0.22,
      driftX: 0.18 + Math.random() * 0.2,
      driftZ: 0.1 + Math.random() * 0.16,
    });
  }
  return petals;
}

/**
 * Create the complete Cloudberry Cove 3D world and return colliders, interactables, and update hook.
 */
export function buildCloudberryCove(scene) {
  const shadowTex = createBlobShadowTexture();
  const colliders = [];
  const interactables = [];
  const swayingTrees = [];

  // 1. Soft pastel sky background & gentle turquoise-sky horizon fog
  scene.background = new THREE.Color(0xbcebfa);
  scene.fog = new THREE.Fog(0xc4eefb, 26, 62);

  // 2. Warm storybook daylight lighting (bright pastel fill, soft shadows)
  const hemi = new THREE.HemisphereLight(0xf6fcff, 0x9bd688, 1.38);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff7e6, 1.35);
  sun.position.set(11, 19, 13);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 52;
  const d = 19;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 4;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xd9f2ff, 0.42);
  rim.position.set(-10, 8, -12);
  scene.add(rim);

  // 3. Sparkling Turquoise Ocean Plane surrounding the entire cove
  const waterTex = createWaterTexture();
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160),
    new THREE.MeshStandardMaterial({
      map: waterTex,
      roughness: 0.35,
      metalness: 0.05,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.58;
  water.receiveShadow = true;
  scene.add(water);

  // Soft white shoreline foam ring around the island
  const foam = new THREE.Mesh(
    new THREE.RingGeometry(ISLAND_RADIUS - 1.15, ISLAND_RADIUS + 0.35, 64),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = -0.54;
  scene.add(foam);

  // 4. Sculpted Island Ground Mesh (with painted meadow & sandy paths)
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
      const smooth = t * t * (3 - 2 * t);
      vy = -1.1 * smooth;
    }
    posAttr.setY(i, vy);
  }
  terrainGeo.computeVertexNormals();

  const groundMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  groundMesh.receiveShadow = true;
  groundMesh.name = 'IslandGround';
  scene.add(groundMesh);

  // 5. Pink Scalloped-Roof Cottage (positioned at (0, 0, -5.8), facing south toward Cinnamoroll!)
  const cottage = buildCottage(shadowTex);
  cottage.position.set(0, 0, -5.8);
  scene.add(cottage);
  colliders.push({ x: 0, z: -5.8, r: 3.05, label: 'cottage' });
  interactables.push({
    id: 'cottage',
    x: 0,
    z: -2.6,
    radius: 1.55,
    message: 'Home sweet home at Cloudberry Cove!',
  });

  // 6. Festive mini pine tree right beside the cottage left front (matching screenshot 1!)
  const pine = buildFestivePine(shadowTex);
  pine.group.position.set(-2.65, 0, -3.45);
  scene.add(pine.group);
  colliders.push({ x: -2.65, z: -3.45, r: 0.95 });

  // 7. White picket fences flanking the cottage
  const fenceLeft = buildPicketFence(2.6);
  fenceLeft.position.set(-4.3, 0, -3.7);
  scene.add(fenceLeft);
  colliders.push({ x: -4.3, z: -3.7, r: 1.1 });

  const fenceRight = buildPicketFence(2.6);
  fenceRight.position.set(4.1, 0, -3.7);
  scene.add(fenceRight);
  colliders.push({ x: 4.1, z: -3.7, r: 1.1 });

  // 8. Pink heart mailbox on the right side of the cottage path (interactive!)
  const mailbox = buildMailbox(shadowTex);
  mailbox.group.position.set(2.55, 0, -3.0);
  mailbox.group.rotation.y = -0.28;
  scene.add(mailbox.group);
  colliders.push({ x: 2.55, z: -3.0, r: 0.55 });
  interactables.push({
    id: 'mailbox',
    x: 2.55,
    z: -2.35,
    radius: 1.45,
    message: 'New postcard from Hello Kitty! "Let\'s bake cinnamon rolls!"',
    onTrigger: () => {
      mailbox.bounce = 1.0;
    },
  });

  // 9. Pastel Pink & Mint Fluffy Trees ringing Cloudberry Cove (matching screenshot 1 framing!)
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
    scene.add(t.group);
    swayingTrees.push({ foliage: t.foliageGroup, phase: idx * 0.9 });
    colliders.push({ x, z, r: 0.92 * sc });
  });

  // 10. Cozy Wooden Pier extending south into the turquoise cove
  const pier = buildWoodenPier();
  scene.add(pier);
  interactables.push({
    id: 'pier',
    x: 0,
    z: 18.2,
    radius: 1.9,
    message: 'Sparkling cove breeze! Press Space or tap Fly to soar!',
  });

  // 11. Toadstool Picnic Spot on the western meadow
  const picnic = buildPicnicSpot(shadowTex);
  picnic.position.set(-7.2, getGroundHeight(-7.2, 5.4), 5.4);
  scene.add(picnic);
  colliders.push({ x: -7.2, z: 5.4, r: 0.95 });
  interactables.push({
    id: 'picnic',
    x: -7.2,
    z: 5.4,
    radius: 2.1,
    message: 'Tea time! Fresh warm cinnamon rolls & sky-blue tea.',
  });

  // 12. Wildflowers, bushes, and drifting sakura petals
  buildMeadowFlowersAndBushes(scene, shadowTex);
  const petals = buildFloatingPetals(scene);

  // 13. Cute walk-target ring (for click/tap-to-walk)
  const targetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.36, 28),
    new THREE.MeshBasicMaterial({
      color: 0xff8bb7,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.visible = false;
  scene.add(targetRing);

  return {
    groundMesh,
    shadowTex,
    colliders,
    interactables,
    targetRing,
    update(dt, elapsed) {
      // Gentle shimmering ocean scroll
      waterTex.offset.x = (elapsed * 0.018) % 1;
      waterTex.offset.y = Math.sin(elapsed * 0.25) * 0.025;

      // Subtle breathing foam ring
      const foamPulse = 1.0 + Math.sin(elapsed * 1.4) * 0.012;
      foam.scale.set(foamPulse, foamPulse, 1);

      // Gentle breeze sway on tree canopies
      for (const t of swayingTrees) {
        t.foliage.rotation.z = Math.sin(elapsed * 1.15 + t.phase) * 0.024;
        t.foliage.rotation.x = Math.cos(elapsed * 0.9 + t.phase) * 0.016;
      }

      // Gentle twinkle spin on festive pine star
      pine.star.rotation.y = elapsed * 0.8;

      // Mailbox happy bounce when visited
      if (mailbox.bounce > 0) {
        mailbox.bounce = Math.max(0, mailbox.bounce - dt * 2.2);
        const b = Math.sin(mailbox.bounce * Math.PI * 3) * mailbox.bounce * 0.14;
        mailbox.head.position.y = 1.05 + Math.abs(b);
        mailbox.head.rotation.z = b * 1.2;
      }

      // Drifting sakura petals
      for (const p of petals) {
        p.mesh.position.y -= p.speedY * dt;
        p.mesh.position.x += Math.sin(elapsed * 0.9 + p.phase) * p.driftX * dt;
        p.mesh.position.z += Math.cos(elapsed * 0.7 + p.phase) * p.driftZ * dt;
        p.mesh.rotation.x += dt * 0.9;
        p.mesh.rotation.y += dt * 1.1;
        if (p.mesh.position.y < 0.08) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * 13.5;
          p.mesh.position.set(Math.cos(a) * r, 4.6 + Math.random() * 2.0, Math.sin(a) * r);
        }
      }

      // Walk target ring pulse
      if (targetRing.visible) {
        const s = 0.88 + Math.sin(elapsed * 7.0) * 0.14;
        targetRing.scale.set(s, s, 1);
      }
    },
  };
}
