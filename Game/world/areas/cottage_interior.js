import * as THREE from '../../../web_character_viewer/vendor/three.module.js';
import { AREA_MANIFESTS } from '../../content/areas_manifest.js';
import { CollisionWorld } from '../../core/collision.js';
import { FlatRoomTerrain } from '../../core/terrain.js';
import { createHeartGeometry } from '../prop_builders.js';

function createPlankFloorTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F5DFC2';
  ctx.fillRect(0, 0, size, size);

  const plankH = size / 8;
  const shades = ['#F6E2C6', '#F1D7B6', '#F8E6CE', '#EED1AC'];
  for (let r = 0; r < 8; r++) {
    ctx.fillStyle = shades[r % shades.length];
    ctx.fillRect(0, r * plankH, size, plankH - 2);
    ctx.fillStyle = 'rgba(176, 134, 96, 0.25)';
    ctx.fillRect(0, (r + 1) * plankH - 2, size, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createWallpaperTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFF7F0';
  ctx.fillRect(0, 0, size, size);

  const stripeW = size / 12;
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#FFEFF6' : '#EDF8FF';
    ctx.fillRect(i * stripeW, 0, stripeW, size);
  }
  ctx.fillStyle = '#FFF5E6';
  ctx.fillRect(0, size * 0.68, size, size * 0.32);
  ctx.fillStyle = '#E5CCB0';
  ctx.fillRect(0, size * 0.67, size, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

export const COTTAGE_INTERIOR_AREA = {
  ...AREA_MANIFESTS.cottage_interior,
  build() {
    const root = new THREE.Group();
    const roomW = 9.4;
    const roomD = 8.4;
    const halfW = roomW / 2;
    const halfD = roomD / 2;
    const wallH = 4.4;

    const terrain = new FlatRoomTerrain({ halfW, halfD, floorY: 0, districtId: 'cottage_interior', surfaceType: 'wood_floor' });

    // Perimeter wall segment colliders (keeps Cinnamoroll smoothly inside 9.4 x 8.4m room)
    const colliders = [
      { id: 'cottage_wall_north', type: 'segment', ax: -halfW, az: -halfD, bx: halfW, bz: -halfD, radius: 0.18, blocksFlight: true },
      { id: 'cottage_wall_south', type: 'segment', ax: -halfW, az: halfD + 0.12, bx: halfW, bz: halfD + 0.12, radius: 0.12, blocksFlight: true },
      { id: 'cottage_wall_west', type: 'segment', ax: -halfW, az: -halfD, bx: -halfW, bz: halfD, radius: 0.18, blocksFlight: true },
      { id: 'cottage_wall_east', type: 'segment', ax: halfW, az: -halfD, bx: halfW, bz: halfD, radius: 0.18, blocksFlight: true },
    ];
    const collisionWorld = new CollisionWorld(colliders);

    // Warm wood floor
    const floorTex = createPlankFloorTexture();
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(roomW, roomD),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }),
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    root.add(groundMesh);

    // Cozy pastel striped walls (back + left + right — front stays open for Animal Crossing diorama camera)
    const wallTex = createWallpaperTexture();
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.88 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xebd3b8, roughness: 0.8 });

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(roomW + 0.3, wallH, 0.28), wallMat);
    backWall.position.set(0, wallH / 2, -halfD - 0.14);
    backWall.receiveShadow = true;
    root.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, wallH, roomD + 0.3), wallMat);
    leftWall.position.set(-halfW - 0.14, wallH / 2, 0);
    leftWall.receiveShadow = true;
    root.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, wallH, roomD + 0.3), wallMat);
    rightWall.position.set(halfW + 0.14, wallH / 2, 0);
    rightWall.receiveShadow = true;
    root.add(rightWall);

    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(roomW + 0.1, 0.24, 0.1), trimMat);
    backTrim.position.set(0, 0.12, -halfD + 0.04);
    root.add(backTrim);

    // Two sunlit pastel windows on the back wall flanking the fireplace
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
    const skyGlassMat = new THREE.MeshStandardMaterial({
      color: 0xc2f0ff,
      emissive: 0xaee6ff,
      emissiveIntensity: 0.38,
      roughness: 0.3,
    });
    for (const wx of [-2.85, 2.85]) {
      const win = new THREE.Group();
      win.position.set(wx, 2.35, -halfD + 0.06);
      win.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.35, 0.12), frameMat));
      win.add(new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.12, 0.15), skyGlassMat));
      win.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.18, 0.18), frameMat));
      win.add(new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.08, 0.18), frameMat));
      root.add(win);
    }

    // Pastel welcome mat at the front exit
    const matMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.05, 1.05),
      new THREE.MeshStandardMaterial({ color: 0x8adbd8, roughness: 0.85 }),
    );
    matMesh.position.set(0, 0.025, 3.72);
    matMesh.receiveShadow = true;
    root.add(matMesh);

    const heartMat = new THREE.Mesh(
      createHeartGeometry(0.42),
      new THREE.MeshStandardMaterial({ color: 0xff9bc2, roughness: 0.6 }),
    );
    heartMat.rotation.x = -Math.PI / 2;
    heartMat.position.set(0, 0.06, 3.78);
    root.add(heartMat);

    // Warm golden ambient point light inside the cottage
    const warmLight = new THREE.PointLight(0xffe7c2, 0.9, 14);
    warmLight.position.set(0, 3.4, -1.0);
    root.add(warmLight);

    return {
      root,
      groundMesh,
      raycastGroundTargets: [groundMesh],
      terrain,
      colliders,
      collisionWorld,
      extraInteractables: [],
      fadeOccluders: [],
      solidOccluders: [],
      getGroundHeight: (x, z) => terrain.getGroundHeight(x, z),
      getGroundNormal: (x, z) => terrain.getGroundNormal(x, z),
      isWalkable: (x, z) => terrain.isWalkable(x, z),
      getSurfaceType: (x, z) => terrain.getSurfaceType(x, z),
      getDistrictAt: (x, z) => terrain.getDistrictAt(x, z),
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
      getPlayBounds() {
        return { centerX: 0, centerZ: 0, radius: 3.4 };
      },
      applyLighting() {},
      update() {},
    };
  },
};
