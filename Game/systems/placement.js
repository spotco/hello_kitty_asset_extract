import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { resolveSizingSpec } from '../core/sizing.js';
import { disposeObjectTree } from '../world/disposal.js';

/**
 * PlacementSystem — lets players place, rotate, and pick up unlocked HKIA / procedural
 * decorations in any area, with a soft glowing placement ring preview and persistent saves.
 */
export class PlacementSystem {
  constructor({ scene, assets, gameState, events, sound }) {
    this.scene = scene;
    this.assets = assets;
    this.state = gameState;
    this.events = events;
    this.sound = sound;

    this.activeItemId = null;
    this.rotY = 0;
    this.previewGroup = new THREE.Group();
    this.previewGroup.visible = false;
    this.scene.add(this.previewGroup);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 28),
      new THREE.MeshBasicMaterial({
        color: 0x62d9b8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.previewGroup.add(this.ring);

    this._previewModel = null;
    this.previewPos = new THREE.Vector3();
  }

  isPlacing() {
    return this.activeItemId !== null;
  }

  async startPlacing(itemId, itemDef) {
    this.cancel();
    if (!itemDef || !itemDef.placeable) return false;
    if (this.state.getItemCount(itemId) <= 0) return false;

    this.activeItemId = itemId;
    this.rotY = 0;
    this.previewGroup.visible = true;

    const propSlug = itemDef.propSlug || itemId;
    const sizing = resolveSizingSpec(propSlug, {
      sizing: itemDef.sizing,
      targetHeight: itemDef.targetHeight,
    });
    const model = await this.assets.createPropInstance(propSlug, {
      sizing,
      scale: itemDef.worldScale || 1.0,
    });
    // Soft translucent ghost look for placement preview
    model.traverse((o) => {
      if (o.isMesh && o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        o.material = mats.map((m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.72;
          return c;
        });
        if (o.material.length === 1) o.material = o.material[0];
      }
    });
    if (this.activeItemId !== itemId) return false;
    this._previewModel = model;
    this.previewGroup.add(model);
    this.events.emit('placement:started', { itemId, itemDef });
    return true;
  }

  rotate(deltaRad = Math.PI / 4) {
    this.rotY = (this.rotY + deltaRad) % (Math.PI * 2);
    if (this._previewModel) {
      this._previewModel.rotation.y = this.rotY;
    }
  }

  updatePreview(playerPos, playerYaw, getGroundHeight) {
    if (!this.isPlacing()) return;
    const aheadX = playerPos.x + Math.sin(playerYaw) * 1.65;
    const aheadZ = playerPos.z + Math.cos(playerYaw) * 1.65;
    const y = getGroundHeight ? getGroundHeight(aheadX, aheadZ) : 0;
    this.previewPos.set(aheadX, y, aheadZ);
    this.previewGroup.position.copy(this.previewPos);
    if (this._previewModel) {
      this._previewModel.rotation.y = this.rotY;
    }
  }

  setPreviewAt(x, y, z) {
    if (!this.isPlacing()) return;
    this.previewPos.set(x, y, z);
    this.previewGroup.position.copy(this.previewPos);
  }

  confirm(areaId) {
    if (!this.isPlacing()) return null;
    const itemId = this.activeItemId;
    const placed = this.state.placeDecoration(areaId, itemId, this.previewPos.x, this.previewPos.z, this.rotY);
    if (placed) {
      this.sound.playPlaceProp();
    }
    this.cancel();
    return placed;
  }

  cancel() {
    if (this._previewModel) {
      this.previewGroup.remove(this._previewModel);
      disposeObjectTree(this._previewModel);
      this._previewModel = null;
    }
    this.previewGroup.visible = false;
    const was = this.activeItemId;
    this.activeItemId = null;
    if (was) {
      this.events.emit('placement:ended', { itemId: was });
    }
  }
}
