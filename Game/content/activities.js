import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { CANONICAL_PICKUP_SIZING } from '../core/sizing.js';
import { disposeObjectTree } from '../world/disposal.js';

/**
 * Pluggable Activity: "Cloud Star Catch"
 * Centered on the southern Starlight Beach clearing `(22, 7.5)` with radius `4.25 m`.
 * Uses verified `starpickupvisual` (0.44m) and `stardustpickupvisual` (0.26m) burst feedback
 * (with procedural fallbacks in `?fallback=1`).
 */
export const STAR_CATCH_ACTIVITY = {
  id: 'star_catch',
  title: 'Cloud Star Catch',
  subtitle: 'Walk, Jump, or Fly through glowing pastel stars on Starlight Beach!',
  createInstance({ scene, assets, sound, getGroundHeight, getPlayBounds, finish }) {
    const group = new THREE.Group();
    scene.add(group);

    const ringGeo = new THREE.RingGeometry(0.26, 0.38, 22);
    const palette = [0xffe46b, 0xff9ec8, 0x8be7ff, 0xc9b3ff];

    const stars = [];
    const bursts = [];
    const bounds = getPlayBounds ? getPlayBounds('star_catch') : { centerX: 22.0, centerZ: 7.5, radius: 4.25 };

    let score = 0;
    let timeLeft = 28.0;
    let finished = false;
    let disposed = false;

    const spawnDustBurst = async (x, y, z) => {
      if (!assets || disposed) return;
      try {
        const dust = await assets.createPropInstance('stardustpickupvisual', {
          sizing: CANONICAL_PICKUP_SIZING.stardustpickupvisual,
        });
        if (disposed) {
          disposeObjectTree(dust);
          return;
        }
        dust.position.set(x, y, z);
        group.add(dust);
        bursts.push({ obj: dust, life: 0, maxLife: 0.48 });
      } catch {
        // optional feedback
      }
    };

    const spawnStar = (idx) => {
      const a = Math.random() * Math.PI * 2;
      const r = 0.8 + Math.random() * Math.max(1.5, bounds.radius - 0.85);
      const x = bounds.centerX + Math.cos(a) * r;
      const z = bounds.centerZ + Math.sin(a) * r;
      const rawGy = getGroundHeight ? getGroundHeight(x, z) : 0.55;
      const gy = Number.isFinite(rawGy) ? rawGy : 0.55;
      // Mix of walkable height (0.72m) and jump/hover height (1.35m)
      const hoverY = idx % 3 === 0 ? 1.35 : 0.72;
      const color = palette[idx % palette.length];

      const holder = new THREE.Group();
      holder.position.set(x, gy, z);

      const starContainer = new THREE.Group();
      starContainer.position.y = hoverY;
      holder.add(starContainer);

      const shadowRing = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.52,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      shadowRing.rotation.x = -Math.PI / 2;
      shadowRing.position.y = 0.04;
      holder.add(shadowRing);

      group.add(holder);
      const entry = { holder, starMesh: starContainer, x, z, gy, hoverY, phase: Math.random() * Math.PI * 2, alive: true };
      stars.push(entry);

      if (assets) {
        assets
          .createPropInstance('starpickupvisual', { sizing: CANONICAL_PICKUP_SIZING.starpickupvisual })
          .then((visual) => {
            if (disposed || !entry.alive) {
              disposeObjectTree(visual);
              return;
            }
            starContainer.add(visual);
          })
          .catch(() => {});
      }
    };

    return {
      start() {
        for (let i = 0; i < 7; i++) {
          spawnStar(i);
        }
      },
      update(dt, elapsed, playerPos, playerHover) {
        if (finished || disposed) return;
        timeLeft -= dt;

        for (let i = bursts.length - 1; i >= 0; i--) {
          const b = bursts[i];
          b.life += dt;
          if (b.life >= b.maxLife) {
            group.remove(b.obj);
            disposeObjectTree(b.obj);
            bursts.splice(i, 1);
            continue;
          }
          const t = b.life / b.maxLife;
          b.obj.position.y += dt * 1.1;
          b.obj.rotation.y += dt * 4.5;
          b.obj.scale.setScalar(1 + t * 0.45);
        }

        for (let i = stars.length - 1; i >= 0; i--) {
          const s = stars[i];
          s.starMesh.rotation.y = elapsed * 2.2 + s.phase;
          s.starMesh.position.y = s.hoverY + Math.sin(elapsed * 3.2 + s.phase) * 0.12;

          const distXZ = Math.hypot(playerPos.x - s.x, playerPos.z - s.z);
          const playerMidY = playerPos.y + playerHover + 0.65;
          const starY = s.gy + s.starMesh.position.y;
          if (distXZ < 1.18 && Math.abs(playerMidY - starY) < 1.38) {
            s.alive = false;
            group.remove(s.holder);
            disposeObjectTree(s.holder);
            stars.splice(i, 1);
            score += 1;
            sound.playPickup(score);
            spawnDustBurst(s.x, starY, s.z);
            spawnStar(score + 7);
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
        disposed = true;
        for (const s of stars) s.alive = false;
        scene.remove(group);
        disposeObjectTree(group);
        ringGeo.dispose();
        stars.length = 0;
        bursts.length = 0;
      },
    };
  },
};
