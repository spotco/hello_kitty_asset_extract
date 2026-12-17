import * as THREE from '../../web_character_viewer/vendor/three.module.js';

/**
 * Pluggable Activity: "Cloud Star Catch"
 * Spawns glowing pastel stars floating around the active area for 28 seconds.
 * Walk or Fly (Space) through them to score combo chimes and earn Pearls!
 */
export const STAR_CATCH_ACTIVITY = {
  id: 'star_catch',
  title: 'Cloud Star Catch',
  subtitle: 'Walk or Fly through glowing pastel stars!',
  createInstance({ scene, sound, getGroundHeight, getPlayBounds, finish }) {
    const group = new THREE.Group();
    scene.add(group);

    const starGeo = new THREE.OctahedronGeometry(0.32, 0);
    const ringGeo = new THREE.RingGeometry(0.24, 0.34, 20);
    const palette = [0xffe46b, 0xff9ec8, 0x8be7ff, 0xc9b3ff];

    const stars = [];
    const bounds = getPlayBounds ? getPlayBounds() : { radius: 9.5, centerX: 0, centerZ: 0 };

    let score = 0;
    let timeLeft = 28.0;
    let finished = false;

    const spawnStar = (idx) => {
      const a = Math.random() * Math.PI * 2;
      const r = 1.8 + Math.random() * Math.max(3.5, bounds.radius - 2.2);
      const x = bounds.centerX + Math.cos(a) * r;
      const z = bounds.centerZ + Math.sin(a) * r;
      const gy = getGroundHeight ? getGroundHeight(x, z) : 0;
      // Mix of walkable height (0.7) and fun flying height (1.35)
      const hoverY = idx % 3 === 0 ? 1.3 : 0.72;
      const color = palette[idx % palette.length];

      const holder = new THREE.Group();
      holder.position.set(x, gy, z);

      const starMesh = new THREE.Mesh(
        starGeo,
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.45,
          roughness: 0.25,
        }),
      );
      starMesh.position.y = hoverY;
      starMesh.scale.set(1, 1.15, 0.55);
      holder.add(starMesh);

      const shadowRing = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      shadowRing.rotation.x = -Math.PI / 2;
      shadowRing.position.y = 0.04;
      holder.add(shadowRing);

      group.add(holder);
      stars.push({ holder, starMesh, x, z, gy, hoverY, phase: Math.random() * Math.PI * 2 });
    };

    return {
      start() {
        for (let i = 0; i < 8; i++) {
          spawnStar(i);
        }
      },
      update(dt, elapsed, playerPos, playerHover) {
        if (finished) return;
        timeLeft -= dt;

        for (let i = stars.length - 1; i >= 0; i--) {
          const s = stars[i];
          s.starMesh.rotation.y = elapsed * 2.4 + s.phase;
          s.starMesh.position.y = s.hoverY + Math.sin(elapsed * 3.4 + s.phase) * 0.14;

          const distXZ = Math.hypot(playerPos.x - s.x, playerPos.z - s.z);
          const playerMidY = playerPos.y + playerHover + 0.65;
          const starY = s.gy + s.starMesh.position.y;
          if (distXZ < 1.15 && Math.abs(playerMidY - starY) < 1.35) {
            group.remove(s.holder);
            stars.splice(i, 1);
            score += 1;
            sound.playPickup(score);
            spawnStar(score + 8);
          }
        }

        if (timeLeft <= 0) {
          finished = true;
          const pearls = Math.max(5, score * 3);
          finish({
            score,
            pearls,
            message: `Cloud Star Catch finished! Caught ${score} star(s) · +${pearls} Pearls!`,
          });
        }
      },
      getHudState() {
        return {
          title: 'Cloud Star Catch',
          score,
          timeLeft: Math.max(0, Math.ceil(timeLeft)),
        };
      },
      dispose() {
        scene.remove(group);
        starGeo.dispose();
        ringGeo.dispose();
      },
    };
  },
};
