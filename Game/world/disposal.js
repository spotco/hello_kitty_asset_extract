/**
 * Three.js Resource Ownership & Disposal helpers.
 * Tracks area-owned geometries, materials, textures, and render targets and disposes
 * each resource at most once while protecting shared AssetManager template GPU resources.
 */

const TEXTURE_MATERIAL_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
  'specularMap',
];

export function markSharedTemplateResources(root) {
  if (!root || typeof root.traverse !== 'function') return;
  root.traverse((obj) => {
    if (obj.geometry) {
      obj.geometry.userData = obj.geometry.userData || {};
      obj.geometry.userData._sharedTemplateResource = true;
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        m.userData = m.userData || {};
        m.userData._sharedTemplateResource = true;
        for (const k of TEXTURE_MATERIAL_KEYS) {
          const tex = m[k];
          if (tex && typeof tex === 'object') {
            tex.userData = tex.userData || {};
            tex.userData._sharedTemplateResource = true;
          }
        }
      }
    }
  });
}

/**
 * Dispose all owned GPU resources inside an Object3D subtree exactly once.
 * Skips resources flagged with `userData._sharedTemplateResource = true` unless `includeShared = true`.
 */
export function disposeObjectTree(root, { includeShared = false, skipTextures = null } = {}) {
  const stats = { geometries: 0, materials: 0, textures: 0 };
  if (!root || typeof root.traverse !== 'function') return stats;

  const disposedGeo = new Set();
  const disposedMat = new Set();
  const disposedTex = new Set();

  const shouldDispose = (res) => {
    if (!res || typeof res.dispose !== 'function') return false;
    if (!includeShared && res.userData && res.userData._sharedTemplateResource) return false;
    return true;
  };

  root.traverse((obj) => {
    if (obj.geometry && !disposedGeo.has(obj.geometry)) {
      if (shouldDispose(obj.geometry)) {
        disposedGeo.add(obj.geometry);
        obj.geometry.dispose();
        stats.geometries += 1;
      }
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || disposedMat.has(mat)) continue;
        // Dispose textures referenced by owned materials (unless explicitly preserved, e.g. shared shadowTex)
        for (const k of TEXTURE_MATERIAL_KEYS) {
          const tex = mat[k];
          if (!tex || disposedTex.has(tex)) continue;
          if (skipTextures && skipTextures.has(tex)) continue;
          if (shouldDispose(tex)) {
            disposedTex.add(tex);
            tex.dispose();
            stats.textures += 1;
          }
        }
        if (shouldDispose(mat)) {
          disposedMat.add(mat);
          mat.dispose();
          stats.materials += 1;
        }
      }
    }
  });

  return stats;
}

/**
 * Scoped resource tracker for an Area or Feature Pack lifecycle.
 */
export class ResourceScope {
  constructor(name = 'scope', { skipTextures = null } = {}) {
    this.name = name;
    this.skipTextures = skipTextures || new Set();
    this._cleanups = [];
    this._roots = [];
    this._mixers = [];
    this._disposed = false;
  }

  trackObject(obj) {
    if (obj) this._roots.push(obj);
    return obj;
  }

  trackMixer(mixer, root = null) {
    if (mixer) this._mixers.push({ mixer, root });
    return mixer;
  }

  addCleanup(fn) {
    if (typeof fn === 'function') this._cleanups.push(fn);
  }

  dispose() {
    if (this._disposed) {
      return { geometries: 0, materials: 0, textures: 0, cleanups: 0 };
    }
    this._disposed = true;

    let cleanups = 0;
    for (let i = this._cleanups.length - 1; i >= 0; i--) {
      try {
        this._cleanups[i]();
      } catch {
        // best-effort cleanup
      }
      cleanups += 1;
    }
    this._cleanups.length = 0;

    for (const { mixer, root } of this._mixers) {
      try {
        mixer.stopAllAction();
        if (root && typeof mixer.uncacheRoot === 'function') {
          mixer.uncacheRoot(root);
        }
      } catch {
        // ignore
      }
    }
    this._mixers.length = 0;

    const totals = { geometries: 0, materials: 0, textures: 0, cleanups };
    for (const r of this._roots) {
      const s = disposeObjectTree(r, { includeShared: false, skipTextures: this.skipTextures });
      totals.geometries += s.geometries;
      totals.materials += s.materials;
      totals.textures += s.textures;
    }
    this._roots.length = 0;
    return totals;
  }
}
