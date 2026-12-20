import * as THREE from '../../web_character_viewer/vendor/three.module.js';

export function createBlobShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Soft radial lavender-slate contact shadow (#55455F, opacity 0.22)
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(85, 69, 95, 0.22)');
  g.addColorStop(0.58, 'rgba(85, 69, 95, 0.11)');
  g.addColorStop(1, 'rgba(85, 69, 95, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function addBlobShadow(parent, shadowTex, radius, yOffset = 0.015) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = yOffset;
  parent.add(mesh);
  return mesh;
}

export function createHeartGeometry(scale = 0.25) {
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

export function createFivePointStarGeometry(outerR = 0.22, innerR = 0.10, depth = 0.07) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: outerR * 0.08,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * Lightweight gradient sky dome synced to GameClock skyTop / horizon / starlight.
 */
export function buildSkyDome(radius = 115) {
  const geo = new THREE.SphereGeometry(radius, 28, 18);
  const uniforms = {
    uTopColor: { value: new THREE.Color(0x84d7f4) },
    uHorizonColor: { value: new THREE.Color(0xe6faf5) },
    uStarAmount: { value: 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform float uStarAmount;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        float h = clamp(vWorldDir.y * 1.35 + 0.12, 0.0, 1.0);
        float grad = smoothstep(0.0, 0.88, h);
        vec3 col = mix(uHorizonColor, uTopColor, grad);

        if (uStarAmount > 0.01 && vWorldDir.y > 0.12) {
          vec2 cell = floor(vWorldDir.xz / max(0.18, vWorldDir.y) * 28.0);
          float r = hash(cell);
          if (r > 0.968) {
            float sparkle = (r - 0.968) / 0.032;
            col += vec3(1.0, 0.96, 0.85) * sparkle * uStarAmount * smoothstep(0.12, 0.45, vWorldDir.y);
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  return {
    mesh,
    setPalette(pal) {
      if (!pal) return;
      uniforms.uTopColor.value.setHex(pal.skyTop ?? pal.sky ?? 0x84d7f4);
      uniforms.uHorizonColor.value.setHex(pal.horizon ?? pal.fog ?? 0xe6faf5);
      uniforms.uStarAmount.value = Math.max(0, ((pal.lanternGlow ?? 0) - 0.72) / 0.28);
    },
  };
}

export function createScallopedRoofTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F3A2BE';
  ctx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  const tones = ['#F8B3CC', '#F29FBA', '#EE96B4', '#FBBDD3'];

  for (let r = 0; r <= rows; r++) {
    const y = r * ch;
    const xOffset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const x = c * cw + xOffset;
      ctx.fillStyle = tones[(r * 3 + c + 16) % tones.length];
      ctx.beginPath();
      ctx.arc(x, y, cw * 0.56, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(204, 114, 148, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, cw * 0.52, 0.16 * Math.PI, 0.84 * Math.PI);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 240, 246, 0.28)';
      ctx.beginPath();
      ctx.ellipse(x, y - cw * 0.14, cw * 0.22, cw * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1.8);
  return tex;
}

export function createWaterTexture(baseHex = '#62C8CE') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  let s = 1337;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 48; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 30 + rand() * 64;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() > 0.5 ? 'rgba(190, 246, 252, 0.34)' : 'rgba(64, 168, 198, 0.26)');
    g.addColorStop(1, 'rgba(112, 206, 214, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Softened horizontal shimmer streaks (~35% lower opacity for natural water reflections)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 14 + rand() * 32;
    const h = 2.6 + rand() * 2.6;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h * 0.5);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  return tex;
}

export function buildCottage(shadowTex) {
  const group = new THREE.Group();
  const roofTex = createScallopedRoofTexture();

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xe6c89d, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.78 });
  const roofRimMat = new THREE.MeshStandardMaterial({ color: 0xf4a2c2, roughness: 0.8 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x7fd6d6, roughness: 0.62 });
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0xfff8ec, roughness: 0.8 });
  const heartMat = new THREE.MeshStandardMaterial({ color: 0xf896ba, roughness: 0.55 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf7ce5b, roughness: 0.42, metalness: 0.15 });
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: 0xffd996,
    emissiveIntensity: 0.22,
    roughness: 0.32,
  });

  addBlobShadow(group, shadowTex, 2.85, 0.015);

  const step = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.14, 24), trimMat);
  step.position.set(0, 0.07, 2.25);
  step.scale.set(1.15, 1, 0.62);
  step.receiveShadow = true;
  group.add(step);

  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.48, 0.36, 28), trimMat);
  baseRing.position.y = 0.18;
  baseRing.castShadow = true;
  baseRing.receiveShadow = true;
  group.add(baseRing);

  const walls = new THREE.Mesh(new THREE.CylinderGeometry(2.30, 2.36, 2.0, 28), wallMat);
  walls.position.y = 1.24;
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(walls);

  // Foreground-fadeable roof subtree
  const roofGroup = new THREE.Group();
  const roofDome = new THREE.Mesh(
    new THREE.SphereGeometry(2.80, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.54),
    roofMat,
  );
  roofDome.position.y = 1.98;
  roofDome.scale.set(1.0, 0.90, 1.0);
  roofDome.castShadow = true;
  roofDome.receiveShadow = true;
  roofGroup.add(roofDome);

  const roofBrim = new THREE.Mesh(new THREE.TorusGeometry(2.70, 0.21, 12, 32), roofRimMat);
  roofBrim.rotation.x = Math.PI / 2;
  roofBrim.position.y = 2.02;
  roofBrim.castShadow = true;
  roofGroup.add(roofBrim);

  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.60, 1.12, 0.60),
    new THREE.MeshStandardMaterial({ color: 0xd29c78, roughness: 0.85 }),
  );
  chimney.position.set(1.42, 3.82, -0.72);
  chimney.rotation.z = -0.14;
  chimney.castShadow = true;
  roofGroup.add(chimney);

  const chimneyCap = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.16, 0.74), wallMat);
  chimneyCap.position.set(1.49, 4.40, -0.72);
  chimneyCap.rotation.z = -0.14;
  roofGroup.add(chimneyCap);

  group.add(roofGroup);

  const porchArch = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.55, 20), doorFrameMat);
  porchArch.rotation.x = Math.PI / 2;
  porchArch.position.set(0, 1.48, 2.15);
  porchArch.castShadow = true;
  group.add(porchArch);

  const porchBox = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.48, 0.55), doorFrameMat);
  porchBox.position.set(0, 0.74, 2.15);
  porchBox.castShadow = true;
  group.add(porchBox);

  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.42, 0.14), doorMat);
  doorPanel.position.set(0, 0.78, 2.41);
  group.add(doorPanel);

  const doorArch = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.14, 20), doorMat);
  doorArch.rotation.x = Math.PI / 2;
  doorArch.position.set(0, 1.48, 2.41);
  group.add(doorArch);

  const doorHeartBack = new THREE.Mesh(createHeartGeometry(0.62), doorFrameMat);
  doorHeartBack.position.set(0, 1.24, 2.47);
  group.add(doorHeartBack);

  const doorHeart = new THREE.Mesh(createHeartGeometry(0.46), heartMat);
  doorHeart.position.set(0, 1.26, 2.51);
  group.add(doorHeart);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), goldMat);
  knob.position.set(0.44, 0.88, 2.53);
  group.add(knob);

  const atticFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.48, 20), doorFrameMat);
  atticFrame.rotation.x = Math.PI / 2;
  atticFrame.position.set(0, 2.74, 2.44);
  atticFrame.castShadow = true;
  roofGroup.add(atticFrame);

  const atticGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.52, 20), windowGlassMat);
  atticGlass.rotation.x = Math.PI / 2;
  atticGlass.position.set(0, 2.74, 2.46);
  roofGroup.add(atticGlass);

  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.84, 0.56), doorFrameMat);
  barV.position.set(0, 2.74, 2.47);
  roofGroup.add(barV);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.07, 0.56), doorFrameMat);
  barH.position.set(0, 2.74, 2.47);
  roofGroup.add(barH);

  const bowL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), heartMat);
  bowL.scale.set(1.3, 0.8, 0.55);
  bowL.position.set(-0.2, 2.18, 2.72);
  bowL.rotation.z = 0.25;
  roofGroup.add(bowL);
  const bowR = bowL.clone();
  bowR.position.x = 0.2;
  bowR.rotation.z = -0.25;
  roofGroup.add(bowR);
  const bowC = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), heartMat);
  bowC.position.set(0, 2.18, 2.76);
  roofGroup.add(bowC);

  for (const side of [-1, 1]) {
    const angle = side * 0.72;
    const winGroup = new THREE.Group();
    winGroup.position.set(Math.sin(angle) * 2.28, 1.32, Math.cos(angle) * 2.28);
    winGroup.rotation.y = angle;

    winGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.86, 0.16), doorFrameMat));
    winGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.68, 0.20), windowGlassMat));

    const box = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.24, 0.34), trimMat);
    box.position.set(0, -0.52, 0.14);
    winGroup.add(box);

    const flowerColors = [0xffa6c9, 0xfff3a8, 0x9de6f6];
    for (let i = -1; i <= 1; i++) {
      const bush = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 10, 8),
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

  const bulbMats = [];
  const bulbColors = [0xff7da8, 0xffe46b, 0x7ae3f7, 0x9ef098, 0xff9b71];
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI * 0.65 + (i / 15) * Math.PI * 1.3;
    const bMat = new THREE.MeshStandardMaterial({
      color: bulbColors[i % bulbColors.length],
      emissive: bulbColors[i % bulbColors.length],
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    bulbMats.push(bMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), bMat);
    bulb.position.set(Math.sin(a) * 2.70, 1.88 + Math.sin(i * 1.7) * 0.06, Math.cos(a) * 2.70);
    roofGroup.add(bulb);
  }

  group.userData.windowGlassMat = windowGlassMat;
  group.userData.bulbMats = bulbMats;
  group.userData.roofGroup = roofGroup;
  return group;
}

export function buildMailbox(shadowTex) {
  const group = new THREE.Group();
  addBlobShadow(group, shadowTex, 0.50, 0.02);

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
  return { group, head, flag, bounce: 0 };
}

/**
 * Helper to create stylized branching fruit/blossom/cloud tree procedural fallbacks
 * with tapered trunks, side branches, and layered irregular crowns (never plain spheres!).
 */
function buildFallbackCanopyTree({
  trunkColor = 0x9b6d52,
  crownColors = [0xf7b8d5, 0xfdcce3, 0xeb9ec2],
  accentColor = 0xfff8fc,
  height = 3.6,
  spread = 1.15,
} = {}) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: trunkColor, roughness: 0.9 });

  // Tapered main trunk
  const trunkH = height * 0.48;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.30, trunkH, 10), trunkMat);
  trunk.position.y = trunkH * 0.5;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Two organic side branches
  for (const [bx, bz, rz, rx] of [
    [-0.28, 0.12, 0.48, 0.15],
    [0.26, -0.14, -0.45, -0.18],
  ]) {
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, trunkH * 0.55, 8), trunkMat);
    br.position.set(bx, trunkH * 0.85, bz);
    br.rotation.set(rx, 0, rz);
    br.castShadow = true;
    g.add(br);
  }

  // Layered irregular canopy clusters (dodecahedrons for crisp faceted cozy charm)
  const canopyBaseY = trunkH * 1.05;
  const clusters = [
    [0, canopyBaseY + 0.55, 0, 1.05 * spread, 0.78, 0],
    [-0.68 * spread, canopyBaseY + 0.18, 0.25, 0.74 * spread, 0.72, 1],
    [0.70 * spread, canopyBaseY + 0.22, -0.15, 0.72 * spread, 0.70, 2],
    [0.06, canopyBaseY + 0.15, -0.62 * spread, 0.76 * spread, 0.72, 1],
    [-0.18, canopyBaseY + 1.08, 0.10, 0.66 * spread, 0.68, 2],
  ];
  for (const [cx, cy, cz, r, sy, ci] of clusters) {
    const m = new THREE.Mesh(
      new THREE.DodecahedronGeometry(r, 1),
      new THREE.MeshStandardMaterial({ color: crownColors[ci % crownColors.length], roughness: 0.84 }),
    );
    m.position.set(cx, cy, cz);
    m.scale.set(1.08, sy, 1.04);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  if (accentColor != null) {
    const accMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.65 });
    const dots = [
      [-0.55, canopyBaseY + 0.35, 0.68],
      [0.52, canopyBaseY + 0.55, 0.62],
      [-0.12, canopyBaseY + 1.15, 0.52],
      [0.64, canopyBaseY + 0.12, 0.45],
    ];
    for (const [ax, ay, az] of dots) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), accMat);
      dot.position.set(ax * spread, ay, az * spread);
      g.add(dot);
    }
  }
  return g;
}

function buildFallbackPalm(height = 4.6) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xb78862, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x62cb7e, roughness: 0.78 });
  const cocoMat = new THREE.MeshStandardMaterial({ color: 0x8f5f42, roughness: 0.85 });

  const segs = 7;
  const segH = (height * 0.82) / segs;
  let topX = 0;
  let topY = 0;
  for (let i = 0; i < segs; i++) {
    const rTop = 0.22 - i * 0.018;
    const rBot = 0.26 - i * 0.018;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, segH * 1.08, 9), trunkMat);
    const lean = Math.sin((i / segs) * 1.15) * 0.45;
    seg.position.set(lean, segH * (i + 0.5), 0);
    seg.rotation.z = -i * 0.055;
    seg.castShadow = true;
    g.add(seg);
    topX = lean;
    topY = segH * (i + 1);
  }

  const crown = new THREE.Group();
  crown.position.set(topX + 0.08, topY, 0);
  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const a = (i / frondCount) * Math.PI * 2;
    const frond = new THREE.Group();
    frond.rotation.y = a;
    // Graceful arched tapered leaf segments instead of rectangular planks
    const seg1 = new THREE.Mesh(new THREE.SphereGeometry(0.68, 8, 6), leafMat);
    seg1.scale.set(1.25, 0.14, 0.46);
    seg1.position.set(0.62, 0.12, 0);
    seg1.rotation.z = 0.18;
    seg1.castShadow = true;
    frond.add(seg1);
    const seg2 = new THREE.Mesh(new THREE.SphereGeometry(0.56, 8, 6), leafMat);
    seg2.scale.set(1.25, 0.11, 0.34);
    seg2.position.set(1.38, -0.14, 0);
    seg2.rotation.z = -0.44;
    seg2.castShadow = true;
    frond.add(seg2);
    crown.add(frond);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const coco = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), cocoMat);
    coco.position.set(Math.cos(a) * 0.18, -0.18, Math.sin(a) * 0.18);
    crown.add(coco);
  }
  g.add(crown);
  return g;
}

/**
 * Register rich, recognizable procedural fallbacks for EVERY approved v1 HKIA prop slug.
 * Guaranteed zero broken assets or error cubes in `?fallback=1`.
 */
export function registerProceduralPropFallbacks(assets) {
  // --- District Trees & Vegetation ---
  assets.registerProceduralFallback('cherrytree_adult', () =>
    buildFallbackCanopyTree({
      trunkColor: 0x8e604b,
      crownColors: [0xf7b2d2, 0xfdcce3, 0xee97c0],
      accentColor: 0xfff8fc,
      height: 3.6,
      spread: 1.15,
    }),
  );
  assets.registerProceduralFallback('appletree_adult', () =>
    buildFallbackCanopyTree({
      trunkColor: 0x996d50,
      crownColors: [0x82d272, 0x9be284, 0x6ec062],
      accentColor: 0xff6e7a,
      height: 3.5,
      spread: 1.12,
    }),
  );
  assets.registerProceduralFallback('gm_tree_large', () =>
    buildFallbackCanopyTree({
      trunkColor: 0x856048,
      crownColors: [0x6fbc6c, 0x82cf7a, 0x5da85e],
      accentColor: null,
      height: 4.0,
      spread: 1.05,
    }),
  );
  assets.registerProceduralFallback('decor_cloud_tree_pink', () =>
    buildFallbackCanopyTree({
      trunkColor: 0xd9c2e8,
      crownColors: [0xffcfe6, 0xffe4f2, 0xf7b6d8],
      accentColor: 0xfff3a8,
      height: 2.8,
      spread: 0.95,
    }),
  );
  assets.registerProceduralFallback('decor_cloud_tree_aqua', () =>
    buildFallbackCanopyTree({
      trunkColor: 0xc2d8ee,
      crownColors: [0xb4eef5, 0xd8f8fc, 0x94dfeb],
      accentColor: 0xfff6c2,
      height: 2.8,
      spread: 0.95,
    }),
  );
  assets.registerProceduralFallback('gm_tree_palm_l_alive', () => buildFallbackPalm(6.0));
  assets.registerProceduralFallback('gm_tree_palm_m_alive', () => buildFallbackPalm(4.8));
  assets.registerProceduralFallback('gm_tree_palm_s_alive', () => buildFallbackPalm(3.4));

  assets.registerProceduralFallback('bb_foliage_bush_var01', () => {
    const g = new THREE.Group();
    const mats = [
      new THREE.MeshStandardMaterial({ color: 0x72cc76, roughness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: 0x8be086, roughness: 0.85 }),
    ];
    [
      [0, 0.30, 0, 0.42, 0],
      [-0.34, 0.24, 0.14, 0.32, 1],
      [0.32, 0.25, -0.10, 0.34, 1],
    ].forEach(([x, y, z, r, mi]) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), mats[mi]);
      m.position.set(x, y, z);
      m.scale.set(1.15, 0.78, 1.05);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    });
    return g;
  });

  assets.registerProceduralFallback('bb_flower_box', () => {
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.38, 1.85),
      new THREE.MeshStandardMaterial({ color: 0xfff3e0, roughness: 0.8 }),
    );
    box.position.y = 0.19;
    box.castShadow = true;
    g.add(box);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x7bd47a, roughness: 0.85 });
    const flColors = [0xffa6c9, 0xfff0a0, 0x9de6f6];
    for (let i = -2; i <= 2; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), bushMat);
      b.position.set(0, 0.44, i * 0.34);
      g.add(b);
      const fl = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 6),
        new THREE.MeshStandardMaterial({ color: flColors[(i + 4) % 3], roughness: 0.65 }),
      );
      fl.position.set((i % 2) * 0.12, 0.60, i * 0.34);
      g.add(fl);
    }
    return g;
  });

  assets.registerProceduralFallback('flower_daisy_bloom', () => {
    const g = new THREE.Group();
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x67c46a, roughness: 0.85 });
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xfffafc, roughness: 0.65 });
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffd95c, roughness: 0.55 });
    for (const [ox, oz, h] of [
      [0, 0, 0.32],
      [-0.14, 0.10, 0.25],
      [0.14, -0.08, 0.27],
    ]) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, h, 5), stemMat);
      stem.position.set(ox, h * 0.5, oz);
      g.add(stem);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.03, 9), petalMat);
      head.position.set(ox, h, oz);
      g.add(head);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 7, 6), centerMat);
      dot.position.set(ox, h + 0.025, oz);
      g.add(dot);
    }
    return g;
  });

  // --- Rocks ---
  assets.registerProceduralFallback('bb_foliage_rockmid_01', () => {
    const g = new THREE.Group();
    const mat1 = new THREE.MeshStandardMaterial({ color: 0xc9c2bc, roughness: 0.92 });
    const mat2 = new THREE.MeshStandardMaterial({ color: 0xb7b0aa, roughness: 0.94 });
    const main = new THREE.Mesh(new THREE.DodecahedronGeometry(1.0, 1), mat1);
    main.scale.set(1.25, 0.62, 1.0);
    main.position.y = 0.52;
    main.castShadow = true;
    main.receiveShadow = true;
    g.add(main);
    const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 1), mat2);
    sub.scale.set(1.1, 0.55, 0.95);
    sub.position.set(0.75, 0.32, 0.42);
    sub.castShadow = true;
    sub.receiveShadow = true;
    g.add(sub);
    return g;
  });

  // --- Garden & Heights Landmarks ---
  assets.registerProceduralFallback('decor_spri24_sakurapond', () => {
    const g = new THREE.Group();
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xd9cec6, roughness: 0.88 });
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x76d6df, roughness: 0.28, metalness: 0.08 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.24, 10, 24), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.18;
    rim.castShadow = true;
    rim.receiveShadow = true;
    g.add(rim);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.12, 24), waterMat);
    pool.position.y = 0.14;
    pool.receiveShadow = true;
    g.add(pool);
    const lilyMat = new THREE.MeshStandardMaterial({ color: 0x6ec97a, roughness: 0.75 });
    const lotusMat = new THREE.MeshStandardMaterial({ color: 0xffb2d2, roughness: 0.6 });
    for (const [lx, lz] of [[-0.55, 0.35], [0.58, -0.30], [0.15, 0.68]]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 12), lilyMat);
      pad.position.set(lx, 0.21, lz);
      g.add(pad);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), lotusMat);
      fl.position.set(lx, 0.26, lz);
      g.add(fl);
    }
    const sapling = buildFallbackCanopyTree({
      trunkColor: 0x8e604b,
      crownColors: [0xf7b2d2, 0xfdcce3],
      accentColor: 0xffffff,
      height: 2.3,
      spread: 0.65,
    });
    sapling.position.set(-0.95, 0.15, -0.85);
    g.add(sapling);
    return g;
  });

  assets.registerProceduralFallback('decor_jamj26_well', () => {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xd9cfc4, roughness: 0.9 });
    const wood = new THREE.MeshStandardMaterial({ color: 0xa67452, roughness: 0.85 });
    const roof = new THREE.MeshStandardMaterial({ color: 0xe98aa8, roughness: 0.78 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.78, 16), stone);
    base.position.y = 0.39;
    base.castShadow = true;
    g.add(base);
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.08, 14),
      new THREE.MeshStandardMaterial({ color: 0x68cce0, roughness: 0.3 }),
    );
    water.position.y = 0.76;
    g.add(water);
    for (const sx of [-0.62, 0.62]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.35, 8), wood);
      post.position.set(sx, 1.32, 0);
      post.castShadow = true;
      g.add(post);
    }
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.08, 0.68, 4), roof);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 2.15;
    cap.castShadow = true;
    g.add(cap);
    return g;
  });

  assets.registerProceduralFallback('decor_teagarden_swingingbench', () => {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xc99366, roughness: 0.82 });
    const cushion = new THREE.MeshStandardMaterial({ color: 0xffd2e4, roughness: 0.75 });
    for (const sx of [-0.95, 0.95]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.0, 8), wood);
      post.position.set(sx, 1.0, 0);
      post.castShadow = true;
      g.add(post);
    }
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.18), wood);
    topBar.position.y = 2.02;
    topBar.castShadow = true;
    g.add(topBar);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.12, 0.56), cushion);
    seat.position.y = 0.52;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.48, 0.1), cushion);
    back.position.set(0, 0.80, -0.24);
    g.add(back);
    return g;
  });

  assets.registerProceduralFallback('decor_teagarden_stonefence_module', () => {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xe6ddd2, roughness: 0.88 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xf4bfd4, roughness: 0.75 });
    for (const sx of [-0.52, 0.52]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.88, 0.28), stone);
      p.position.set(sx, 0.44, 0);
      p.castShadow = true;
      g.add(p);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.10, 0.34), trim);
      cap.position.set(sx, 0.90, 0);
      g.add(cap);
    }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.68, 0.20), stone);
    wall.position.y = 0.34;
    wall.castShadow = true;
    g.add(wall);
    return g;
  });

  assets.registerProceduralFallback('decor_ccourt_gazebo', () => {
    const g = new THREE.Group();
    const marble = new THREE.MeshStandardMaterial({ color: 0xfaf5ff, roughness: 0.72 });
    const lav = new THREE.MeshStandardMaterial({ color: 0xd9c2f5, roughness: 0.65 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffe48a, roughness: 0.4, metalness: 0.15 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.92, 0.32, 6), marble);
    base.position.y = 0.16;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.75, 10), marble);
      col.position.set(Math.cos(a) * 1.45, 1.65, Math.sin(a) * 1.45);
      col.castShadow = true;
      g.add(col);
    }
    const lowerRoof = new THREE.Mesh(new THREE.ConeGeometry(2.05, 1.15, 6), lav);
    lowerRoof.position.y = 3.55;
    lowerRoof.castShadow = true;
    g.add(lowerRoof);
    const upperRoof = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.72, 6), marble);
    upperRoof.position.y = 4.25;
    g.add(upperRoof);
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), gold);
    finial.position.y = 4.78;
    g.add(finial);
    return g;
  });

  assets.registerProceduralFallback('decor_ccourt_bench', () => {
    const g = new THREE.Group();
    const frame = new THREE.MeshStandardMaterial({ color: 0xf5eeff, roughness: 0.7 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0xd9c2f5, roughness: 0.75 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 0.66), seatMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.54, 0.12), frame);
    back.position.set(0, 0.82, -0.28);
    back.castShadow = true;
    g.add(back);
    for (const sx of [-0.78, 0.78]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.58), frame);
      leg.position.set(sx, 0.24, 0);
      g.add(leg);
    }
    return g;
  });

  assets.registerProceduralFallback('decor_ccourt_star', () => {
    const g = new THREE.Group();
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.40, 0.45, 12),
      new THREE.MeshStandardMaterial({ color: 0xf8f0ff, roughness: 0.7 }),
    );
    ped.position.y = 0.225;
    ped.castShadow = true;
    g.add(ped);
    const star = new THREE.Mesh(
      createFivePointStarGeometry(0.34, 0.15, 0.12),
      new THREE.MeshStandardMaterial({
        color: 0xffe896,
        emissive: 0xffd25a,
        emissiveIntensity: 0.42,
        roughness: 0.3,
      }),
    );
    star.position.y = 0.78;
    star.castShadow = true;
    g.add(star);
    return g;
  });

  assets.registerProceduralFallback('decor_cloud_floorstar_pink', () => {
    const g = new THREE.Group();
    const star = new THREE.Mesh(
      createFivePointStarGeometry(0.95, 0.48, 0.05),
      new THREE.MeshStandardMaterial({ color: 0xffc6e0, roughness: 0.75 }),
    );
    star.rotation.x = -Math.PI / 2;
    star.position.y = 0.04;
    star.receiveShadow = true;
    g.add(star);
    return g;
  });

  // --- Bridge / Dock Walkway Deck ---
  assets.registerProceduralFallback('bb_dock_walkwaywood_var01', () => {
    const g = new THREE.Group();
    const plankMat = new THREE.MeshStandardMaterial({ color: 0xdba978, roughness: 0.84 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xa6764f, roughness: 0.9 });
    // Matches measured GLB proportions 2.988 (width) x 0.42 (height) x 3.666 (depth)
    const plankCount = 9;
    const depth = 3.666;
    const stepZ = depth / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const z = -depth * 0.5 + (i + 0.5) * stepZ;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.12, stepZ * 0.84), plankMat);
      plank.position.set(0, 0.36, z);
      plank.castShadow = true;
      plank.receiveShadow = true;
      g.add(plank);
    }
    for (const sx of [-1.22, 1.22]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, depth), beamMat);
      beam.position.set(sx, 0.16, 0);
      beam.castShadow = true;
      g.add(beam);
    }
    return g;
  });

  // --- Lamps & Lanterns ---
  const buildLanternPost = (poleColor, shadeColor, h = 2.45) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.11, h * 0.76, 10),
      new THREE.MeshStandardMaterial({ color: poleColor, roughness: 0.82 }),
    );
    pole.position.y = h * 0.38;
    pole.castShadow = true;
    g.add(pole);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 10),
      new THREE.MeshStandardMaterial({
        color: shadeColor,
        emissive: 0xffd275,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      }),
    );
    core.position.y = h * 0.84;
    g.add(core);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 0.26, 12),
      new THREE.MeshStandardMaterial({ color: poleColor, roughness: 0.75 }),
    );
    cap.position.y = h * 0.95;
    g.add(cap);
    return g;
  };

  assets.registerProceduralFallback('cottage_lamp', () => buildLanternPost(0xc29268, 0xffe6aa, 2.45));
  assets.registerProceduralFallback('decor_coastal_lampstanding', () => buildLanternPost(0x88b9c2, 0xfff0be, 2.45));
  assets.registerProceduralFallback('bb_lantern_visual', () => buildLanternPost(0x9b7a62, 0xffe49e, 2.55));
  assets.registerProceduralFallback('decor_days24_lantern', () => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.22, 0.16, 10),
      new THREE.MeshStandardMaterial({ color: 0xb88b6d, roughness: 0.85 }),
    );
    base.position.y = 0.08;
    g.add(base);
    const globe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.34, 12),
      new THREE.MeshStandardMaterial({
        color: 0xffe8b5,
        emissive: 0xffca66,
        emissiveIntensity: 0.58,
        roughness: 0.35,
      }),
    );
    globe.position.y = 0.33;
    g.add(globe);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: 0xe895b4, roughness: 0.72 }),
    );
    cap.position.y = 0.58;
    g.add(cap);
    return g;
  });

  // --- Pickups & Collectibles (Normalized via CANONICAL_PICKUP_SIZING!) ---
  assets.registerProceduralFallback('cloudberry', () => {
    const g = new THREE.Group();
    const berryMat = new THREE.MeshStandardMaterial({
      color: 0xff82b2,
      emissive: 0xff5a98,
      emissiveIntensity: 0.24,
      roughness: 0.35,
    });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x67cc74, roughness: 0.75 });
    [
      [0, 0.24, 0, 0.15],
      [-0.11, 0.16, 0.07, 0.12],
      [0.11, 0.16, 0.06, 0.12],
      [0.0, 0.17, -0.10, 0.12],
    ].forEach(([x, y, z, r]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), berryMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), leafMat);
      leaf.scale.set(1.4, 0.25, 0.7);
      leaf.position.set(Math.cos(a) * 0.14, 0.07, Math.sin(a) * 0.14);
      leaf.rotation.y = -a;
      g.add(leaf);
    }
    return g;
  });

  // Ribbed fan-shaped seashell (flat on sand, height << footprint)
  assets.registerProceduralFallback('seashell', () => {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffcfe2,
      emissive: 0xffa6ca,
      emissiveIntensity: 0.14,
      roughness: 0.38,
    });
    const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.08, 0.08, 7, 1, false, 0, Math.PI), mat);
    fan.position.y = 0.04;
    fan.castShadow = true;
    g.add(fan);
    return g;
  });

  // Rounded five-arm radial starfish resting flat on sand
  assets.registerProceduralFallback('starfish', () => {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffa66b, roughness: 0.55 });
    const center = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.04, 10), mat);
    center.position.y = 0.025;
    g.add(center);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const arm = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.20, 6), mat);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = a;
      arm.position.set(Math.cos(a) * 0.11, 0.03, -Math.sin(a) * 0.11);
      g.add(arm);
    }
    return g;
  });

  assets.registerProceduralFallback('sanddollar', () => {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.20, 0.21, 0.045, 18),
      new THREE.MeshStandardMaterial({ color: 0xfff5dc, roughness: 0.62 }),
    );
    disc.position.y = 0.024;
    g.add(disc);
    return g;
  });

  assets.registerProceduralFallback('cinnamon_roll', () => {
    const g = new THREE.Group();
    const roll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.20, 0.22, 0.15, 16),
      new THREE.MeshStandardMaterial({ color: 0xd9a06c, roughness: 0.7 }),
    );
    roll.position.y = 0.075;
    g.add(roll);
    const icing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.19, 0.04, 16),
      new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.4 }),
    );
    icing.position.y = 0.16;
    g.add(icing);
    return g;
  });

  // Extruded five-point star for Star Catch activity
  assets.registerProceduralFallback('starpickupvisual', () => {
    const g = new THREE.Group();
    const star = new THREE.Mesh(
      createFivePointStarGeometry(0.22, 0.10, 0.06),
      new THREE.MeshStandardMaterial({
        color: 0xffe46b,
        emissive: 0xffca42,
        emissiveIntensity: 0.45,
        roughness: 0.28,
      }),
    );
    star.position.y = 0.22;
    star.castShadow = true;
    g.add(star);
    return g;
  });

  assets.registerProceduralFallback('stardustpickupvisual', () => {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xb6eeff,
      emissive: 0x8be0ff,
      emissiveIntensity: 0.6,
      roughness: 0.25,
    });
    for (const [x, y, z, r] of [
      [0, 0.13, 0, 0.09],
      [-0.09, 0.18, 0.06, 0.05],
      [0.08, 0.09, -0.06, 0.06],
    ]) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), mat);
      m.position.set(x, y, z);
      g.add(m);
    }
    return g;
  });

  // --- Placeable Decorations & Cottage Furniture ---
  assets.registerProceduralFallback('cinnamoroll_planter', () => {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.32, 0.44, 14),
      new THREE.MeshStandardMaterial({ color: 0x9ce2ff, roughness: 0.65 }),
    );
    pot.position.y = 0.22;
    pot.castShadow = true;
    g.add(pot);
    const bush = new THREE.Mesh(
      new THREE.SphereGeometry(0.40, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x80d87c, roughness: 0.8 }),
    );
    bush.position.y = 0.56;
    bush.castShadow = true;
    g.add(bush);
    return g;
  });

  assets.registerProceduralFallback('cinnamoroll_sign', () => {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xd9a77a, roughness: 0.8 });
    const face = new THREE.MeshStandardMaterial({ color: 0xfff8f2, roughness: 0.7 });
    const boardF = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.96, 0.08), wood);
    boardF.position.set(0, 0.52, 0.14);
    boardF.rotation.x = -0.18;
    boardF.castShadow = true;
    g.add(boardF);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.78, 0.09), face);
    panel.position.set(0, 0.54, 0.15);
    panel.rotation.x = -0.18;
    g.add(panel);
    const boardB = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.96, 0.08), wood);
    boardB.position.set(0, 0.52, -0.14);
    boardB.rotation.x = 0.18;
    g.add(boardB);
    return g;
  });

  assets.registerProceduralFallback('meadow_bench', () => {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xd7a474, roughness: 0.82 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 0.58), wood);
    seat.position.y = 0.46;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.44, 0.10), wood);
    back.position.set(0, 0.74, -0.24);
    back.castShadow = true;
    g.add(back);
    for (const sx of [-0.72, 0.72]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.46, 0.52), wood);
      leg.position.set(sx, 0.23, 0);
      g.add(leg);
    }
    return g;
  });

  assets.registerProceduralFallback('cinnamoroll_rug', () => {
    const g = new THREE.Group();
    const rug = new THREE.Mesh(
      new THREE.CylinderGeometry(1.65, 1.65, 0.04, 28),
      new THREE.MeshStandardMaterial({ color: 0xc4ecff, roughness: 0.92 }),
    );
    rug.position.y = 0.02;
    rug.receiveShadow = true;
    g.add(rug);
    return g;
  });

  assets.registerProceduralFallback('dreamy_bed', () => {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.36, 2.2),
      new THREE.MeshStandardMaterial({ color: 0xb59ef4, roughness: 0.72 }),
    );
    frame.position.y = 0.24;
    frame.castShadow = true;
    g.add(frame);
    const quilt = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 0.22, 1.65),
      new THREE.MeshStandardMaterial({ color: 0x8dbdff, roughness: 0.85 }),
    );
    quilt.position.set(0, 0.48, 0.22);
    g.add(quilt);
    const pillow = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.2, 0.45),
      new THREE.MeshStandardMaterial({ color: 0xfff3fb, roughness: 0.85 }),
    );
    pillow.position.set(0, 0.54, -0.72);
    g.add(pillow);
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.96, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xffc2e2, roughness: 0.7 }),
    );
    head.position.set(0, 0.66, -1.06);
    head.castShadow = true;
    g.add(head);
    return g;
  });

  assets.registerProceduralFallback('cottage_fireplace', () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 1.45, 0.78),
      new THREE.MeshStandardMaterial({ color: 0xdec2a7, roughness: 0.88 }),
    );
    body.position.y = 0.725;
    body.castShadow = true;
    g.add(body);
    const hearth = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.68, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xffa652, emissive: 0xff7b29, emissiveIntensity: 0.55 }),
    );
    hearth.position.set(0, 0.38, 0.35);
    g.add(hearth);
    const mantel = new THREE.Mesh(
      new THREE.BoxGeometry(1.76, 0.16, 0.92),
      new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.8 }),
    );
    mantel.position.y = 1.48;
    g.add(mantel);
    return g;
  });

  const buildPlush = () => {
    const g = new THREE.Group();
    const wool = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xd9c2ff, roughness: 0.9 }),
    );
    wool.position.y = 0.36;
    wool.castShadow = true;
    g.add(wool);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xfff5ec, roughness: 0.8 }),
    );
    head.position.set(0, 0.44, 0.3);
    g.add(head);
    return g;
  };
  assets.registerProceduralFallback('dreamy_plush', buildPlush);
  assets.registerProceduralFallback('dreamy_lamb', buildPlush);

  assets.registerProceduralFallback('cinnamoroll_armchair', () => {
    const g = new THREE.Group();
    const fabric = new THREE.MeshStandardMaterial({ color: 0xaee3ff, roughness: 0.78 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.46, 0.92), fabric);
    base.position.y = 0.23;
    base.castShadow = true;
    g.add(base);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.68, 0.22), fabric);
    back.position.set(0, 0.68, -0.35);
    back.castShadow = true;
    g.add(back);
    return g;
  });

  assets.registerProceduralFallback('cinnamoroll_ottoman', () => {
    const g = new THREE.Group();
    const pouf = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.44, 0.34, 18),
      new THREE.MeshStandardMaterial({ color: 0xc2ecff, roughness: 0.8 }),
    );
    pouf.position.y = 0.17;
    pouf.castShadow = true;
    g.add(pouf);
    return g;
  });

  assets.registerProceduralFallback('cinnamoroll_lamptable', () => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xffc6df, roughness: 0.7 }),
    );
    base.position.y = 0.36;
    base.castShadow = true;
    g.add(base);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.26, 0.38, 12),
      new THREE.MeshStandardMaterial({ color: 0xbfe9ff, emissive: 0x9bd7ff, emissiveIntensity: 0.25 }),
    );
    cap.position.y = 0.86;
    g.add(cap);
    return g;
  });
}
