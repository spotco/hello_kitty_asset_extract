import * as THREE from '../../web_character_viewer/vendor/three.module.js';
import { GLTFLoader } from '../../web_character_viewer/vendor/GLTFLoader.js';
import {
  computeFlatGroundOrientation,
  computeUniformScale,
  resolveSizingSpec,
  validateSizing,
} from './sizing.js';
import { markSharedTemplateResources } from '../world/disposal.js';

const BIOME_MATERIAL_TINTS = {
  cherrytree_adult: {
    CT_FruitTree_Canopy_Cherry: { color: 0xffb7d4, roughness: 0.86 },
    CT_FruitTree_Leaves_Cherry: { color: 0xffc6de, roughness: 0.86 },
  },
  appletree_adult: {
    CT_FruitTree_Canopy_Apple: { color: 0x8de07a, roughness: 0.86 },
    CT_FruitTree_Leaves_Apple: { color: 0x9ee88c, roughness: 0.86 },
  },
  decor_cloud_tree_pink: {
    CI_Cloud_Pink: { color: 0xffcce4, roughness: 0.84 },
    CI_Cloud_Small: { color: 0xffe2f0, roughness: 0.84 },
    // Replace bright cobalt planter pot material with dreamy cream-lavender
    CI_Sparkle_Pink: { replacePotColor: 0xe6dcf7, roughness: 0.78 },
    _mesh_Shared_PlantPot_Med: { replacePotColor: 0xe6dcf7, roughness: 0.78 },
  },
  decor_cloud_tree_aqua: {
    CI_Cloud_Aqua: { color: 0xb4eff8, roughness: 0.84 },
    CI_Cloud_Small: { color: 0xd8f8fc, roughness: 0.84 },
    CI_Sparkle_Aqua: { replacePotColor: 0xd8eef5, roughness: 0.78 },
    _mesh_Shared_PlantPot_Med: { replacePotColor: 0xd8eef5, roughness: 0.78 },
  },
  gm_tree_palm_l_alive: {
    Shared_TreePalm_Var02_Mat: { roughness: 0.85, palmFrondTint: 0x83c96b },
  },
  gm_tree_palm_m_alive: {
    Shared_TreePalm_Var02_Mat: { roughness: 0.85, palmFrondTint: 0x83c96b },
  },
  gm_tree_palm_s_alive: {
    Shared_TreePalm_Var02_Mat: { roughness: 0.85, palmFrondTint: 0x83c96b },
  },
  cottage_lamp: {
    Decor_Furniture_Cottage_LampStanding_Shade_A: { color: 0xfff2d8, roughness: 0.72 },
    Decor_Furniture_Cottage_LampStanding_Light: { color: 0xffe49e, emissive: 0xffd996, emissiveIntensity: 0.45 },
  },
};

/**
 * Reusable AssetManager — caches loaded GLBs, discovers locally extracted HKIA props
 * via /api/props, normalizes grounding & explicit sizing modes (height, width, footprint,
 * maxDimension, native, uniform, optional maxHeight, flatOnGround), keeps cached templates
 * immutable, and falls back gracefully to procedural builders whenever proprietary local
 * assets are absent or invalid.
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

  hasProceduralFallback(propSlug) {
    return this._proceduralFallbacks.has(propSlug);
  }

  listRegisteredFallbacks() {
    return Array.from(this._proceduralFallbacks.keys());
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
   * Automatically grounds the prop so its bounding box bottom rests at local y = 0 and applies
   * explicit sizing rules (`sizing: { mode, target, maxHeight, flatOnGround }`).
   */
  async createPropInstance(propSlug, options = {}) {
    const scaleMult = options.scale !== undefined && options.scale !== null ? Number(options.scale) : 1.0;
    if (!Number.isFinite(scaleMult) || scaleMult <= 0) {
      throw new Error(`Invalid scale multiplier (${options.scale}) for prop '${propSlug}'`);
    }

    const sizing = resolveSizingSpec(propSlug, options);
    const check = validateSizing(sizing);
    if (!check.ok) {
      throw new Error(`Invalid sizing for prop '${propSlug}': ${check.errors.join(' ')}`);
    }

    const flatOnGround = Boolean(options.flatOnGround ?? sizing.flatOnGround);
    const meta = this.forceProceduralFallback ? null : this._propIndex.get(propSlug);

    if (meta) {
      try {
        let template = this._propTemplates.get(propSlug);
        if (!template) {
          const gltf = await this.loadGltf(meta.glb);
          template = this._prepareImmutableTemplate(gltf.scene, propSlug);
          this._propTemplates.set(propSlug, template);
        }
        const clone = template.clone(true);
        const wrapper = this._wrapAndSizeInstance(clone, template.userData.naturalSize, sizing, scaleMult, flatOnGround);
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
    const rawMesh = fb ? fb() : this._buildGenericFallback(propSlug);
    const measured = this._normalizeAndMeasureRaw(rawMesh);
    const wrapper = this._wrapAndSizeInstance(rawMesh, measured.size, sizing, scaleMult, flatOnGround);
    wrapper.userData.assetSource = fb ? 'procedural_fallback' : 'generic_fallback';
    wrapper.userData.propSlug = propSlug;
    return wrapper;
  }

  _recordMissingAsset(propSlug, reason) {
    if (this.missingAssetDiagnostics.some((d) => d.propSlug === propSlug)) return;
    this.missingAssetDiagnostics.push({
      propSlug,
      reason,
      hasProceduralFallback: this._proceduralFallbacks.has(propSlug),
    });
  }

  _normalizeAndMeasureRaw(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) {
      throw new Error('Prop bounding box is empty');
    }
    const size = box.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.x) || !Number.isFinite(size.y) || !Number.isFinite(size.z)) {
      throw new Error('Prop bounding box is non-finite');
    }
    if (Math.max(size.x, size.y, size.z) <= 1e-6) {
      throw new Error('Prop bounding box is degenerate');
    }
    const center = box.getCenter(new THREE.Vector3());
    // Shift child geometry root so bottom sits at y = 0 and centered in X/Z
    root.position.set(root.position.x - center.x, root.position.y - box.min.y, root.position.z - center.z);
    root.updateMatrixWorld(true);
    return { size: { x: size.x, y: size.y, z: size.z } };
  }

  _prepareImmutableTemplate(sceneRoot, propSlug) {
    // Wrap inside an immutable container so template's own transform stays identity and never mutates
    const container = new THREE.Group();
    container.name = `template_${propSlug}`;
    container.add(sceneRoot);
    const { size } = this._normalizeAndMeasureRaw(sceneRoot);

    const tintRules = BIOME_MATERIAL_TINTS[propSlug] || null;

    sceneRoot.traverse((obj) => {
      if (!obj.isMesh) return;
      const isArray = Array.isArray(obj.material);
      const mats = isArray ? obj.material : [obj.material];
      const hasTrans = mats.some((m) => m && m.transparent);
      obj.castShadow = !hasTrans;
      obj.receiveShadow = true;
      const nextMats = mats.map((mat) => {
        if (!mat) return mat;
        if (mat.transparent) {
          mat.depthWrite = false;
        }
        if (tintRules) {
          const rule = tintRules[mat.name] || tintRules[`_mesh_${obj.name}`];
          if (rule) {
            if (rule.replacePotColor != null) {
              return new THREE.MeshStandardMaterial({
                color: rule.replacePotColor,
                roughness: rule.roughness ?? 0.78,
                metalness: 0.04,
              });
            }
            if (rule.color != null && mat.color) mat.color.setHex(rule.color);
            if (rule.roughness != null) mat.roughness = rule.roughness;
            if (rule.emissive != null && mat.emissive) mat.emissive.setHex(rule.emissive);
            if (rule.emissiveIntensity != null) mat.emissiveIntensity = rule.emissiveIntensity;
            // Harmonize palm frond canopy toward #83C96B via smooth height-blended vertex tint while preserving warm caramel trunks
            if (rule.palmFrondTint != null && obj.geometry && obj.geometry.attributes?.position) {
              const geo = obj.geometry;
              geo.computeBoundingBox();
              const posAttr = geo.attributes.position;
              const minY = geo.boundingBox.min.y;
              const spanY = Math.max(1e-4, geo.boundingBox.max.y - minY);
              const frondCol = new THREE.Color(rule.palmFrondTint);
              // Blend toward frondCol softly (keeping texture detail) above 56% height
              const targetR = 0.35 + frondCol.r * 0.65;
              const targetG = 0.35 + frondCol.g * 0.65;
              const targetB = 0.35 + frondCol.b * 0.65;
              const existingCol = geo.attributes.color;
              const colors = new Float32Array(posAttr.count * 3);
              for (let i = 0; i < posAttr.count; i++) {
                const normY = (posAttr.getY(i) - minY) / spanY;
                const t = Math.max(0, Math.min(1, (normY - 0.54) / 0.14));
                const baseR = existingCol ? existingCol.getX(i) : 1;
                const baseG = existingCol ? existingCol.getY(i) : 1;
                const baseB = existingCol ? existingCol.getZ(i) : 1;
                colors[i * 3] = baseR * (1 + (targetR - 1) * t);
                colors[i * 3 + 1] = baseG * (1 + (targetG - 1) * t);
                colors[i * 3 + 2] = baseB * (1 + (targetB - 1) * t);
              }
              geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
              mat.vertexColors = true;
              mat.needsUpdate = true;
            }
          }
        }
        return mat;
      });
      obj.material = isArray ? nextMats : nextMats[0];
    });

    markSharedTemplateResources(container);

    container.userData.naturalSize = Object.freeze({ x: size.x, y: size.y, z: size.z });
    container.userData.naturalHeight = size.y;
    container.userData.naturalRadius = Math.max(size.x, size.z) * 0.5;
    return container;
  }

  _wrapAndSizeInstance(instanceRoot, naturalSize, sizing, scaleMult, flatOnGround) {
    const orientGroup = new THREE.Group();
    orientGroup.add(instanceRoot);

    let effectiveSize = naturalSize;
    if (flatOnGround) {
      const orient = computeFlatGroundOrientation(naturalSize);
      if (orient.axis === 'x') {
        orientGroup.rotation.x = orient.angle;
      } else if (orient.axis === 'z') {
        orientGroup.rotation.z = orient.angle;
      }
      orientGroup.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(orientGroup);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      orientGroup.position.set(-center.x, -box.min.y, -center.z);
      effectiveSize = { x: size.x, y: size.y, z: size.z };
    }

    const baseScale = computeUniformScale(effectiveSize, sizing);
    const finalScale = baseScale * scaleMult;

    const wrapper = new THREE.Group();
    wrapper.add(orientGroup);
    wrapper.scale.setScalar(finalScale);
    wrapper.userData.measuredSize = {
      x: effectiveSize.x * finalScale,
      y: effectiveSize.y * finalScale,
      z: effectiveSize.z * finalScale,
    };
    wrapper.userData.appliedScale = finalScale;
    return wrapper;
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
