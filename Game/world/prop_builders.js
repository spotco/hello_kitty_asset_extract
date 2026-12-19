import * as THREE from '../../web_character_viewer/vendor/three.module.js';

export function createBlobShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(62, 114, 78, 0.36)');
  g.addColorStop(0.55, 'rgba(62, 114, 78, 0.16)');
  g.addColorStop(1, 'rgba(62, 114, 78, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function addBlobShadow(parent, shadowTex, radius, yOffset = 0.025) {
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

export function createScallopedRoofTexture() {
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
      ctx.fillStyle = tones[(r * 3 + c + 16) % tones.length];
      ctx.beginPath();
      ctx.arc(x, y, cw * 0.55, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(205, 108, 144, 0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, cw * 0.52, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();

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

export function createWaterTexture(baseHex = '#89D8F2') {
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

export function buildCottage(shadowTex) {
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

  addBlobShadow(group, shadowTex, 3.6, 0.02);

  const step = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.14, 24), trimMat);
  step.position.set(0, 0.07, 2.25);
  step.scale.set(1.15, 1, 0.62);
  step.receiveShadow = true;
  group.add(step);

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

  const roofDome = new THREE.Mesh(
    new THREE.SphereGeometry(2.85, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.54),
    roofMat,
  );
  roofDome.position.y = 1.98;
  roofDome.scale.set(1.0, 0.92, 1.0);
  roofDome.castShadow = true;
  roofDome.receiveShadow = true;
  group.add(roofDome);

  const roofBrim = new THREE.Mesh(new THREE.TorusGeometry(2.74, 0.22, 12, 32), roofRimMat);
  roofBrim.rotation.x = Math.PI / 2;
  roofBrim.position.y = 2.02;
  roofBrim.castShadow = true;
  group.add(roofBrim);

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

  const doorHeartBack = new THREE.Mesh(createHeartGeometry(0.62), doorFrameMat);
  doorHeartBack.position.set(0, 1.24, 2.5);
  group.add(doorHeartBack);

  const doorHeart = new THREE.Mesh(createHeartGeometry(0.46), heartMat);
  doorHeart.position.set(0, 1.26, 2.54);
  group.add(doorHeart);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), goldMat);
  knob.position.set(0.44, 0.88, 2.56);
  group.add(knob);

  const atticFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.48, 20), doorFrameMat);
  atticFrame.rotation.x = Math.PI / 2;
  atticFrame.position.set(0, 2.74, 2.48);
  atticFrame.castShadow = true;
  group.add(atticFrame);

  const atticGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.52, 20), windowGlassMat);
  atticGlass.rotation.x = Math.PI / 2;
  atticGlass.position.set(0, 2.74, 2.5);
  group.add(atticGlass);

  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.88, 0.56), doorFrameMat);
  barV.position.set(0, 2.74, 2.51);
  group.add(barV);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.56), doorFrameMat);
  barH.position.set(0, 2.74, 2.51);
  group.add(barH);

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

  for (const side of [-1, 1]) {
    const angle = side * 0.72;
    const winGroup = new THREE.Group();
    winGroup.position.set(Math.sin(angle) * 2.32, 1.32, Math.cos(angle) * 2.32);
    winGroup.rotation.y = angle;

    winGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.88, 0.16), doorFrameMat));
    winGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.7, 0.2), windowGlassMat));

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

export function buildStylizedTree(variant, scale, shadowTex) {
  const group = new THREE.Group();
  const isPink = variant === 'pink';

  addBlobShadow(group, shadowTex, 1.75 * scale, 0.02);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.44, 1.75, 12),
    new THREE.MeshStandardMaterial({ color: 0xa2745a, roughness: 0.92 }),
  );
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
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(r, 18, 14),
      new THREE.MeshStandardMaterial({ color: foliageColors[ci], roughness: 0.82 }),
    );
    puff.position.set(x, y, z);
    puff.scale.set(1.06, 0.94, 1.04);
    puff.castShadow = true;
    puff.receiveShadow = true;
    foliageGroup.add(puff);
  });

  if (isPink) {
    const blossomMat = new THREE.MeshStandardMaterial({ color: 0xfffafc, roughness: 0.7 });
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffe478, roughness: 0.6 });
    [
      [-0.7, 2.32, 1.06],
      [0.65, 2.5, 0.98],
      [-0.1, 3.25, 0.85],
      [0.95, 1.98, 0.72],
      [-1.08, 2.02, 0.68],
    ].forEach(([bx, by, bz]) => {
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

export function buildPalmTree(scale, shadowTex) {
  const group = new THREE.Group();
  addBlobShadow(group, shadowTex, 1.5 * scale, 0.02);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xb78862, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6dd188, roughness: 0.78 });
  const cocoMat = new THREE.MeshStandardMaterial({ color: 0x8f5f42, roughness: 0.85 });

  // Slightly curved segmented trunk
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.24 - i * 0.02, 0.28 - i * 0.02, 0.56, 10), trunkMat);
    seg.position.set(Math.sin(i * 0.16) * 0.22, 0.28 + i * 0.48, 0);
    seg.rotation.z = -i * 0.04;
    seg.castShadow = true;
    group.add(seg);
  }

  const foliageGroup = new THREE.Group();
  foliageGroup.position.set(0.32, 3.1, 0);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), leafMat);
    frond.scale.set(1.35, 0.2, 0.46);
    frond.position.set(Math.cos(a) * 0.9, -0.08, Math.sin(a) * 0.9);
    frond.rotation.y = -a;
    frond.rotation.z = -0.35;
    frond.castShadow = true;
    foliageGroup.add(frond);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const coco = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), cocoMat);
    coco.position.set(Math.cos(a) * 0.22, -0.24, Math.sin(a) * 0.22);
    foliageGroup.add(coco);
  }
  group.add(foliageGroup);
  group.scale.setScalar(scale);
  return { group, foliageGroup };
}

export function buildFestivePine(shadowTex) {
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
  [
    [0.88, 0.95, 0.86],
    [0.68, 0.85, 1.48],
    [0.46, 0.74, 2.04],
  ].forEach(([r, h, y]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 14), pineMat);
    cone.position.y = y;
    cone.castShadow = true;
    cone.receiveShadow = true;
    group.add(cone);
  });

  const star = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24, 0),
    new THREE.MeshStandardMaterial({ color: 0xffdf5c, emissive: 0xffc83b, emissiveIntensity: 0.3, roughness: 0.4 }),
  );
  star.position.y = 2.52;
  star.scale.set(1.0, 1.15, 0.45);
  star.castShadow = true;
  group.add(star);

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

export function buildMailbox(shadowTex) {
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
  return { group, head, flag, bounce: 0 };
}

export function buildPicketFence(length = 2.5) {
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

export function buildWoodenPier(zStart = 13.0, zEnd = 19.5) {
  const group = new THREE.Group();
  const plankMat = new THREE.MeshStandardMaterial({ color: 0xd9a878, roughness: 0.85 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0xa6774f, roughness: 0.9 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf4e3be, roughness: 0.85 });

  for (let z = zStart; z <= zEnd; z += 0.54) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.14, 0.44), plankMat);
    plank.position.set(0, 0.07, z);
    plank.castShadow = true;
    plank.receiveShadow = true;
    group.add(plank);
  }

  const len = zEnd - zStart + 0.5;
  const midZ = (zStart + zEnd) * 0.5;
  for (const sx of [-1.1, 1.1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, len), postMat);
    beam.position.set(sx, -0.06, midZ);
    group.add(beam);
  }

  for (const z of [zStart + 0.5, midZ, zEnd - 0.2]) {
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

export function buildPicnicSpot(shadowTex) {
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

  const pot = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x9ce2f8, roughness: 0.4 }),
  );
  pot.position.set(0.05, 0.76, 0.02);
  pot.castShadow = true;
  group.add(pot);
  return group;
}

export function buildFloatingPetals(parent, count = 38, radius = 14) {
  const petals = [];
  const geo = new THREE.PlaneGeometry(0.14, 0.1);
  const mats = [
    new THREE.MeshBasicMaterial({ color: 0xffd0e5, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    new THREE.MeshBasicMaterial({ color: 0xfff5fa, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
  ];

  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(geo, mats[i % mats.length]);
    const angle = Math.random() * Math.PI * 2;
    const rad = Math.random() * radius;
    mesh.position.set(Math.cos(angle) * rad, 0.8 + Math.random() * 5.2, Math.sin(angle) * rad);
    mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    parent.add(mesh);
    petals.push({
      mesh,
      phase: Math.random() * Math.PI * 2,
      speedY: 0.22 + Math.random() * 0.22,
      driftX: 0.18 + Math.random() * 0.2,
      driftZ: 0.1 + Math.random() * 0.16,
      radius,
    });
  }
  return petals;
}

/**
 * Place an extracted HKIA GLB prop (with procedural fallback) into an area root.
 * Grounds the prop at getGroundHeight(x, z), optionally auto-scales to targetHeight,
 * and registers a circular collider when colliderR is given. Returns the visual
 * group (or null when no AssetManager is available).
 */
export async function placeGlbProp(assets, root, colliders, slug, x, z, { getGroundHeight, targetHeight = null, scale = 1.0, rotY = 0, colliderR = null } = {}) {
  if (!assets) return null;
  const visual = await assets.createPropInstance(slug, { targetHeight, scale });
  visual.position.set(x, getGroundHeight(x, z), z);
  visual.rotation.y = rotY;
  root.add(visual);
  if (colliderR) colliders.push({ x, z, r: colliderR });
  return visual;
}

/**
 * Register procedural fallbacks for EVERY collectible & placeable prop in AssetManager.
 * If local HKIA extracted GLBs exist under `/extracted/props/`, those load automatically;
 * otherwise these cute procedural models render cleanly with zero errors!
 */
export function registerProceduralPropFallbacks(assets) {
  // Glowing Cloudberry cluster (forageable)
  assets.registerProceduralFallback('cloudberry', () => {
    const g = new THREE.Group();
    const berryMat = new THREE.MeshStandardMaterial({
      color: 0xff82b2,
      emissive: 0xff5a98,
      emissiveIntensity: 0.28,
      roughness: 0.35,
    });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x67cc74, roughness: 0.75 });
    const spots = [
      [0, 0.26, 0, 0.16],
      [-0.12, 0.17, 0.08, 0.13],
      [0.12, 0.17, 0.06, 0.13],
      [0.0, 0.18, -0.11, 0.13],
    ];
    spots.forEach(([x, y, z, r]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), berryMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), leafMat);
      leaf.scale.set(1.4, 0.25, 0.7);
      leaf.position.set(Math.cos(a) * 0.16, 0.08, Math.sin(a) * 0.16);
      leaf.rotation.y = -a;
      g.add(leaf);
    }
    return g;
  });

  assets.registerProceduralFallback('seashell', () => {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.34, 12),
      new THREE.MeshStandardMaterial({ color: 0xffc7de, emissive: 0xffa8cb, emissiveIntensity: 0.18, roughness: 0.4 }),
    );
    shell.rotation.z = Math.PI * 0.38;
    shell.position.y = 0.18;
    shell.castShadow = true;
    g.add(shell);
    return g;
  });

  assets.registerProceduralFallback('starfish', () => {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffa96b, roughness: 0.55 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const arm = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.32, 6), mat);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = a;
      arm.position.set(Math.cos(a) * 0.12, 0.08, -Math.sin(a) * 0.12);
      g.add(arm);
    }
    return g;
  });

  assets.registerProceduralFallback('sanddollar', () => {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.06, 18),
      new THREE.MeshStandardMaterial({ color: 0xfff5dc, roughness: 0.65 }),
    );
    disc.position.y = 0.05;
    g.add(disc);
    return g;
  });

  assets.registerProceduralFallback('cinnamon_roll', () => {
    const g = new THREE.Group();
    const roll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.24, 0.18, 16),
      new THREE.MeshStandardMaterial({ color: 0xd9a06c, roughness: 0.7 }),
    );
    roll.position.y = 0.09;
    g.add(roll);
    const icing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16),
      new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.4 }),
    );
    icing.position.y = 0.19;
    g.add(icing);
    return g;
  });

  assets.registerProceduralFallback('cinnamoroll_planter', () => {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.32, 0.48, 14),
      new THREE.MeshStandardMaterial({ color: 0x9ce2ff, roughness: 0.65 }),
    );
    pot.position.y = 0.24;
    pot.castShadow = true;
    g.add(pot);
    const bush = new THREE.Mesh(
      new THREE.SphereGeometry(0.44, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x80d87c, roughness: 0.8 }),
    );
    bush.position.y = 0.66;
    bush.castShadow = true;
    g.add(bush);
    return g;
  });

  assets.registerProceduralFallback('meadow_bench', () => {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xd7a474, roughness: 0.82 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.56), wood);
    seat.position.y = 0.46;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.45, 0.1), wood);
    back.position.set(0, 0.76, -0.24);
    back.castShadow = true;
    g.add(back);
    return g;
  });

  assets.registerProceduralFallback('cottage_lamp', () => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.12, 1.35, 10),
      new THREE.MeshStandardMaterial({ color: 0xc29268, roughness: 0.8 }),
    );
    pole.position.y = 0.68;
    pole.castShadow = true;
    g.add(pole);
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 0.42, 14),
      new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0xffd275, emissiveIntensity: 0.35, roughness: 0.5 }),
    );
    shade.position.y = 1.48;
    g.add(shade);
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

  assets.registerProceduralFallback('dreamy_lamb', () => {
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
  });

  // --- Extracted scenery fallbacks (GLB-first; these render when ?fallback=1) ---
  assets.registerProceduralFallback('gm_tree_palm_m_alive', () => buildPalmTree(1.0, null).group);
  assets.registerProceduralFallback('gm_tree_palm_l_alive', () => buildPalmTree(1.35, null).group);
  assets.registerProceduralFallback('cherrytree_adult', () => buildStylizedTree('pink', 1.1, null).group);
  assets.registerProceduralFallback('appletree_adult', () => buildStylizedTree('green', 1.1, null).group);
  assets.registerProceduralFallback('gm_tree_large', () => buildStylizedTree('green', 1.0, null).group);
  assets.registerProceduralFallback('gm_tree_cherryblossom_dry', () => buildStylizedTree('pink', 1.0, null).group);
  assets.registerProceduralFallback('decor_cloud_tree_pink', () => buildStylizedTree('pink', 0.85, null).group);
  assets.registerProceduralFallback('decor_cloud_tree_aqua', () => buildStylizedTree('green', 0.85, null).group);
  assets.registerProceduralFallback('bb_foliage_bush_var01', () => {
    const g = new THREE.Group();
    const bush = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x6fd07c, roughness: 0.85 }),
    );
    bush.position.y = 0.55;
    bush.scale.set(1.25, 0.85, 1.05);
    bush.castShadow = true;
    g.add(bush);
    return g;
  });
  assets.registerProceduralFallback('bb_foliage_rockmid_01', () => {
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.1, 1),
      new THREE.MeshStandardMaterial({ color: 0xd9d2cc, roughness: 0.9 }),
    );
    rock.position.y = 0.45;
    rock.scale.set(1.25, 0.7, 1.0);
    rock.castShadow = true;
    return rock;
  });
  assets.registerProceduralFallback('bb_entrance_arch', () => {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.8 });
    for (const sx of [-1.45, 1.45]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.3, 0.28), mat);
      post.position.set(sx, 0.65, 0);
      post.castShadow = true;
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 0.28), mat);
    beam.position.y = 1.42;
    beam.castShadow = true;
    g.add(beam);
    return g;
  });
  assets.registerProceduralFallback('bb_fenceironlong', () => buildPicketFence(3.0));
  assets.registerProceduralFallback('decor_teagarden_stonefence_module', () => buildPicketFence(1.23));
  assets.registerProceduralFallback('decor_teagarden_stonebridge', () => {
    const g = new THREE.Group();
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.18, 2.7),
      new THREE.MeshStandardMaterial({ color: 0xd9c9a8, roughness: 0.9 }),
    );
    deck.position.y = 0.55;
    deck.castShadow = true;
    g.add(deck);
    for (const sx of [-1.35, 1.35]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.7, 2.7), deck.material);
      rail.position.set(sx, 0.95, 0);
      rail.castShadow = true;
      g.add(rail);
    }
    return g;
  });
  assets.registerProceduralFallback('decor_ccourt_bench', () => {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xd7a474, roughness: 0.82 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 0.9), wood);
    seat.position.y = 0.5;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.55, 0.1), wood);
    back.position.set(0, 0.85, -0.4);
    back.castShadow = true;
    g.add(back);
    return g;
  });
  assets.registerProceduralFallback('decor_teagarden_swingingbench', () => {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xd7a474, roughness: 0.82 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.17, 0.12, 1.0), wood);
    seat.position.y = 0.55;
    seat.castShadow = true;
    g.add(seat);
    for (const sx of [-1.0, 1.0]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 10), wood);
      post.position.set(sx, 1.2, 0);
      post.castShadow = true;
      g.add(post);
    }
    return g;
  });
  assets.registerProceduralFallback('flower_daisy_bloom', () => {
    const g = new THREE.Group();
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.025, 0.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x67c46a, roughness: 0.85 }),
    );
    stem.position.y = 0.25;
    g.add(stem);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }),
    );
    head.position.y = 0.55;
    head.scale.set(1.4, 0.5, 1.4);
    g.add(head);
    return g;
  });
  assets.registerProceduralFallback('bb_lantern_visual', () => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.1, 3.2, 10),
      new THREE.MeshStandardMaterial({ color: 0x8a6a4f, roughness: 0.85 }),
    );
    pole.position.y = 1.6;
    pole.castShadow = true;
    g.add(pole);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0xffd275, emissiveIntensity: 0.5, roughness: 0.4 }),
    );
    lamp.position.y = 3.35;
    g.add(lamp);
    return g;
  });
  assets.registerProceduralFallback('bb_dock_walkwaywood_var01', () => buildWoodenPier(0, 3.6));
  assets.registerProceduralFallback('ct_dock', () => buildWoodenPier(0, 6.5));
  assets.registerProceduralFallback('gm_bridge_new', () => {
    const g = new THREE.Group();
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 0.3, 3.0),
      new THREE.MeshStandardMaterial({ color: 0xd9a878, roughness: 0.85 }),
    );
    deck.position.y = 0.15;
    deck.castShadow = true;
    g.add(deck);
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
