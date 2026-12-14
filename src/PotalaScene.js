import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

export const POTALA_ASSET_URL = '/project-assets/models/potala-v3-exterior.glb';
export const POTALA_SCALE = .18;
export const POTALA_POSITION = Object.freeze([3.5, 12, -102]);
export const POTALA_FOCUS = Object.freeze([3.5, 17, -99.3]);

// Frame the authored foreground, not the ±3000-unit background basin. The GLB
// already uses glTF's Y-up axes and faces +Z; an extra Blender-axis rotation
// would put the palace on its back.
export function samplePotalaCamera(aspect, start, end) {
  const safeAspect = Math.max(.25, Number.isFinite(aspect) ? aspect : 1);
  const fit = Math.max(30, 52 / safeAspect) * .54 / Math.tan(THREE.MathUtils.degToRad(35 / 2));
  const distance = Math.max(63, fit + 18);
  const focus = new THREE.Vector3(...POTALA_FOCUS);
  end.copy(focus).add(new THREE.Vector3(distance * .27, distance * .30, distance));
  start.copy(focus).add(new THREE.Vector3(distance * .29, distance * .32, distance + 8));
}

const closedImages = new WeakSet();
const releaseResource = (label, release) => {
  try { release(); return true; }
  catch (error) { console.error(`Potala ${label} cleanup failed.`, error); return false; }
};

// ImageBitmaps are not released by Texture.dispose(). Several glTF textures may
// share one bitmap, so close each image once, independently of the GPU texture.
export function disposePotalaModel(root) {
  const geometries = new Set(); const materials = new Set(); const textures = new Set();
  const images = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => {
      if (!material) return;
      materials.add(material);
      Object.values(material).forEach((value) => { if (value?.isTexture) textures.add(value); });
    });
  });
  geometries.forEach((geometry) => releaseResource('geometry', () => geometry.dispose()));
  materials.forEach((material) => releaseResource('material', () => material.dispose()));
  const collectImage = (image) => {
    if (Array.isArray(image)) image.forEach(collectImage);
    else if (image && typeof image.close === 'function') images.add(image);
  };
  textures.forEach((texture) => {
    collectImage(texture.source?.data);
    collectImage(texture.image);
    releaseResource('texture', () => texture.dispose());
  });
  images.forEach((image) => {
    if (closedImages.has(image)) return;
    if (releaseResource('image', () => image.close())) closedImages.add(image);
  });
}

export function buildPotalaScene(scene, {
  onFailure, onStateChange, loader, parser,
  fetchImpl = globalThis.fetch?.bind(globalThis), desktop = true,
} = {}) {
  const group = new THREE.Group();
  group.name = 'Potala / saved Blender environment';
  group.position.set(...POTALA_POSITION);
  group.scale.setScalar(POTALA_SCALE);
  group.visible = false;
  const state = {
    ready: false, loading: false, failed: false, cancelled: false,
    status: 'idle', phase: 'idle', progress: 0,
    loadedBytes: 0, totalBytes: null, error: null,
  };
  group.userData = state;
  let active = null;
  let attached = null;
  let desktopShadows = Boolean(desktop);

  const snapshot = () => Object.freeze(Object.fromEntries([
    'status', 'phase', 'progress', 'loadedBytes', 'totalBytes', 'error',
    'ready', 'loading', 'failed', 'cancelled',
  ].map((key) => [key, state[key]])));

  // UI subscribers must not turn a successful decode into an asset error, nor
  // cause an unhandled rejection. Report their exception separately.
  const notify = (callback, value) => {
    if (!callback) return;
    try { callback(value); }
    catch (error) { console.error('Potala state subscriber failed.', error); }
  };
  const emit = () => notify(onStateChange, snapshot());
  const setStatus = (status, phase = status) => {
    state.status = status;
    state.phase = phase;
    state.ready = status === 'ready';
    state.loading = status === 'loading';
    state.failed = status === 'error';
    state.cancelled = status === 'cancelled';
  };
  const current = (attempt) => active === attempt && !state.cancelled && !attempt.settled;
  const settle = (attempt, ready) => {
    if (attempt.settled) return;
    attempt.settled = true;
    if (active === attempt) active = null;
    attempt.resolve(ready);
  };
  const configureModel = (model) => {
    model.traverse((object) => {
        if (!object.isMesh) return;
        object.receiveShadow = true;
        // The complete basin is many times larger than the useful shadow area.
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        // GLTFLoader sanitizes node names (spaces/slashes), while material IDs
        // remain stable. Classify the mobile silhouette by actual material.
        object.castShadow = desktopShadows
          ? /^(Palace|Roofscape|Access|Neighborhood|Reference_v3|Microdetail_v3)/.test(object.name)
          : /^(Palace|Access)/.test(object.name) && materials.some((material) => /^potala_(whitewash|red_ochre|stone)$/.test(material?.name || ''));
        materials.forEach((material) => {
          if (!material) return;
          // Preserve the authored albedo, normals, roughness, and secondary UVs.
          Object.values(material).forEach((value) => { if (value?.isTexture) value.anisotropy = 4; });
        });
    });
  };
  const fail = (attempt, error) => {
    if (!current(attempt)) { settle(attempt, false); return; }
    state.error = error instanceof Error ? error.message : String(error || 'The palace could not be loaded.');
    setStatus('error');
    settle(attempt, false);
    // A failed HTTP response can still have an unread body in flight.
    attempt.controller.abort();
    emit();
    // Compatibility callback is an asset-local notification; the host must not
    // wire this to its global WebGL/canvas failure path.
    notify(onFailure, error);
  };
  const accept = (attempt, gltf) => {
    const model = gltf?.scene;
    if (!current(attempt)) {
      if (model && model !== attached) disposePotalaModel(model);
      settle(attempt, false);
      return;
    }
    if (!model?.isObject3D) { fail(attempt, new Error('The palace asset contains no scene.')); return; }
    try {
      model.name = 'Potala / palace, traditional quarter and valley';
      configureModel(model);
      group.add(model);
      attached = model;
    } catch (error) {
      model.removeFromParent();
      disposePotalaModel(model);
      fail(attempt, error);
      return;
    }
    state.error = null;
    state.progress = 1;
    setStatus('ready');
    settle(attempt, true);
    emit();
  };
  const progress = (attempt, loaded, total) => {
    if (!current(attempt)) return;
    state.loadedBytes = Number.isFinite(loaded) ? Math.max(0, loaded) : 0;
    state.totalBytes = Number.isFinite(total) && total > 0 ? total : null;
    state.progress = state.totalBytes === null ? null : Math.min(.99, state.loadedBytes / state.totalBytes);
    // A streamed response may have thousands of chunks. Keep React-facing
    // notifications to roughly percentage steps (or 256KiB without a total).
    const bucket = state.totalBytes ? Math.floor(state.progress * 100) : Math.floor(state.loadedBytes / 262144);
    if (bucket !== attempt.progressBucket || state.loadedBytes === state.totalBytes) {
      attempt.progressBucket = bucket;
      emit();
    }
  };
  const fetchAndParse = async (attempt) => {
    if (typeof fetchImpl !== 'function') throw new Error('Model downloads are unavailable in this browser.');
    const response = await fetchImpl(POTALA_ASSET_URL, { signal: attempt.controller.signal, credentials: 'same-origin' });
    if (!current(attempt)) return null;
    if (!response.ok) throw new Error(`Palace download failed (HTTP ${response.status}).`);
    const length = Number(response.headers?.get('content-length'));
    const total = Number.isFinite(length) && length > 0 ? length : null;
    let buffer;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      attempt.reader = reader;
      const chunks = [];
      let loaded = 0;
      try {
        while (current(attempt)) {
          const { done, value } = await reader.read();
          if (!current(attempt)) return null;
          if (done) break;
          chunks.push(value);
          loaded += value.byteLength;
          progress(attempt, loaded, total);
        }
      } finally {
        attempt.reader = null;
        reader.releaseLock();
      }
      if (!current(attempt)) return null;
      const data = new Uint8Array(loaded);
      let offset = 0;
      chunks.forEach((chunk) => { data.set(chunk, offset); offset += chunk.byteLength; });
      buffer = data.buffer;
    } else {
      buffer = await response.arrayBuffer();
      if (!current(attempt)) return null;
      progress(attempt, buffer.byteLength, total);
    }
    if (!current(attempt)) return null;
    state.phase = 'decode';
    state.loadedBytes = buffer.byteLength;
    state.progress = state.totalBytes === null ? null : .99;
    emit();
    return new Promise((resolve, reject) => {
      // GLTF parsing (including image decoding) cannot be interrupted. accept()
      // disposes a decoded result that arrives after cancellation instead.
      // Own one decoder per parse attempt. Do not kill its workers on cancel:
      // doing so strands pending Three.js decode promises. Release it as soon
      // as parsing settles, including a cancelled parse's late completion.
      const draco = parser ? null : new DRACOLoader().setDecoderPath('/project-assets/draco/').setWorkerLimit(2);
      const gltfParser = parser || new GLTFLoader().setDRACOLoader(draco);
      const success = (gltf) => { draco?.dispose(); resolve(gltf); };
      const failure = (error) => { draco?.dispose(); reject(error); };
      try {
        gltfParser.parse(buffer, POTALA_ASSET_URL.slice(0, POTALA_ASSET_URL.lastIndexOf('/') + 1), success, failure);
      } catch (error) { failure(error); }
    });
  };
  state.load = () => {
    if (state.ready || state.loading || state.failed || state.cancelled) return active?.promise || Promise.resolve(state.ready);
    const attempt = { controller: new AbortController(), settled: false, progressBucket: -1 };
    attempt.promise = new Promise((resolve) => { attempt.resolve = resolve; });
    active = attempt;
    state.error = null;
    state.loadedBytes = 0;
    state.totalBytes = null;
    state.progress = null;
    setStatus('loading', 'download');
    emit();
    if (!current(attempt)) return attempt.promise;
    if (loader) {
      try {
        attempt.request = loader.load(POTALA_ASSET_URL,
          (gltf) => accept(attempt, gltf),
          (event) => progress(attempt, event?.loaded, event?.lengthComputable === false ? null : event?.total),
          (error) => fail(attempt, error));
      } catch (error) { fail(attempt, error); }
    } else {
      fetchAndParse(attempt).then((gltf) => { if (gltf) accept(attempt, gltf); }).catch((error) => fail(attempt, error));
    }
    return attempt.promise;
  };
  state.retry = () => {
    if (!state.failed || state.cancelled) return active?.promise || Promise.resolve(state.ready);
    setStatus('idle');
    state.error = null;
    state.progress = 0;
    return state.load();
  };
  state.cancel = () => {
    if (state.cancelled) return;
    const attempt = active;
    setStatus('cancelled');
    group.visible = false;
    if (attempt) {
      attempt.controller.abort();
      if (attempt.reader) Promise.resolve(attempt.reader.cancel()).catch(() => {});
      try { attempt.request?.abort?.(); }
      catch (error) { console.error('Potala request cancellation failed.', error); }
      settle(attempt, false);
    }
    if (attached) {
      attached.removeFromParent();
      disposePotalaModel(attached);
      attached = null;
    }
    emit();
  };
  state.setDesktop = (value) => {
    desktopShadows = Boolean(value);
    if (attached) configureModel(attached);
  };
  scene.add(group);
  emit();
  return group;
}
