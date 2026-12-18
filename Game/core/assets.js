import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { GLTFLoader } from '../../web_character_viewer/vendor/GLTFLoader.js';

/**
 * Reusable AssetManager — caches loaded GLBs, discovers locally extracted HKIA props
 * via /api/props, normalizes grounding & shadows, and falls back gracefully to
 * procedural builders whenever proprietary local assets are absent.
 */
export class AssetManager {
  constructor({ forceProceduralFallback = false } = {}) {
    this.loader = new GLTFLoader();
    this._propTemplates = new Map();
    this._propIndex = new Map(); // slug -> metadata
    this._characterCache = new Map();
    this._proceduralFallbacks = new Map();
    this.forceProceduralFallback = Boolean(forceProceduralFallback);
    this.missingAssetDiagnostics = [];
  }

  registerProceduralFallback(propSlug, builderFn) {
    this._proceduralFallbacks.set(propSlug, builderFn);
  }

  async loadPropsIndex() {
    if (this.forceProceduralFallback) return;
    try {
      const resp = await fetch('/api/props');
      if (!resp.ok) return;
      const payload = await resp.json();
      for (const entry of payload.props || []) {
        if (entry && entry.slug && entry.glb) {
          this._propIndex.set(entry.slug, entry);
        }
      }
    } catch {
      // Offline / static host without /api/props: procedural fallbacks will be used cleanly
    }
  }

  hasExtractedProp(propSlug) {
    return this._propIndex.has(propSlug);
  }

  async loadGltf(url) {
    return new Promise((resolve, reject) => {
      this.loader.load(url, resolve, undefined, reject);
    });
  }

  /**
   * Instantiate a 3D prop (trying locally extracted HKIA GLB first, then procedural fallback).
   * Automatically grounds the prop so its bounding box bottom rests at local y = 0.
   */
  async createPropInstance(propSlug, { targetHeight = null, scale = 1.0 } = {}) {
    const meta = this.forceProceduralFallback ? null : this._propIndex.get(propSlug);
    if (meta) {
      try {
        let template = this._propTemplates.get(propSlug);
        if (!template) {
          const gltf = await this.loadGltf(meta.glb);
          template = gltf.scene;
          this._normalizePropTemplate(template);
          this._propTemplates.set(propSlug, template);
        }
        const clone = template.clone(true);
        const wrapper = new THREE.Group();
        wrapper.add(clone);
        if (targetHeight && template.userData.naturalHeight > 0.01) {
          const autoScale = (targetHeight / template.userData.naturalHeight) * scale;
          wrapper.scale.setScalar(autoScale);
        } else {
          wrapper.scale.setScalar(scale);
        }
        wrapper.userData.assetSource = 'hkia_glb';
        wrapper.userData.propSlug = propSlug;
        return wrapper;
      } catch (err) {
        this._recordMissingAsset(propSlug, `glb_load_failed:${err?.message || 'error'}`);
      }
    } else if (!this.forceProceduralFallback) {
      this._recordMissingAsset(propSlug, 'not_extracted_locally');
    }

    const fb = this._proceduralFallbacks.get(propSlug);
    const mesh = fb ? fb() : this._buildGenericFallback(propSlug);
    mesh.scale.multiplyScalar(scale);
    mesh.userData.assetSource = fb ? 'procedural_fallback' : 'generic_fallback';
    mesh.userData.propSlug = propSlug;
    return mesh;
  }

  _recordMissingAsset(propSlug, reason) {
    if (this.missingAssetDiagnostics.some((d) => d.propSlug === propSlug)) return;
    this.missingAssetDiagnostics.push({ propSlug, reason, hasProceduralFallback: this._proceduralFallbacks.has(propSlug) });
  }

  _normalizePropTemplate(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Shift geometry root so bottom sits at y = 0 and centered in X/Z
    root.position.set(-center.x, -box.min.y, -center.z);
    root.userData.naturalHeight = size.y || 1;
    root.userData.naturalRadius = Math.max(size.x, size.z) * 0.5 || 0.5;

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const hasTrans = mats.some((m) => m && m.transparent);
      obj.castShadow = !hasTrans;
      obj.receiveShadow = true;
      mats.filter(Boolean).forEach((mat) => {
        if (mat.transparent) {
          mat.depthWrite = false;
        }
      });
    });
  }

  _buildGenericFallback() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.45, 14),
      new THREE.MeshStandardMaterial({ color: 0xf7b2cf, roughness: 0.7 }),
    );
    box.position.y = 0.225;
    box.castShadow = true;
    g.add(box);
    return g;
  }
}
