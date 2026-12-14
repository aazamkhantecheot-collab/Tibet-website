import * as THREE from 'three';

// Only the Everest geometry is borrowed. A small depth target lets soft powder
// dissolve at terrain contact without rendering the rest of the journey twice.
export function createHimalayaWeatherDepth() {
  const scene = new THREE.Scene();
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  material.colorWrite = false;
  scene.overrideMaterial = material;
  let target = null;
  let source = null;
  let proxy = null;
  let disposed = false;
  const debugStats = { passes: 0, terrainDrawCalls: 0, terrainTriangles: 0, width: 0, height: 0, scale: .5 };

  function releaseTarget() {
    if (!target) return;
    // RenderTarget disposal can also dispose its attached depth texture inside
    // a live renderer. Detach first so this owner releases each object once.
    const depth = target.depthTexture;
    target.depthTexture = null;
    target.dispose();
    depth.dispose();
    target = null;
  }

  return {
    debugStats,
    get target() { return target; },
    resize(width, height, compact = false) {
      if (disposed) return;
      const scale = compact ? .35 : .5;
      const w = Math.max(1, Math.round((Number.isFinite(width) ? width : 1) * scale));
      const h = Math.max(1, Math.round((Number.isFinite(height) ? height : 1) * scale));
      if (target?.width === w && target?.height === h) return;
      releaseTarget();
      const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      depth.name = 'Himalaya soft-weather terrain depth';
      depth.minFilter = depth.magFilter = THREE.NearestFilter;
      target = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        depthBuffer: true, stencilBuffer: false, depthTexture: depth,
        generateMipmaps: false,
      });
      target.texture.name = 'Himalaya depth-pass colour attachment';
      debugStats.width = w; debugStats.height = h; debugStats.scale = scale;
    },
    render(renderer, camera, mountain, active = true) {
      debugStats.terrainDrawCalls = 0; debugStats.terrainTriangles = 0;
      if (disposed || !active || !target || !mountain?.userData.ready || !mountain.children.length) return null;
      if (source !== mountain) {
        if (proxy) scene.remove(proxy);
        mountain.updateWorldMatrix(true, true);
        proxy = mountain.clone(true);
        proxy.name = 'Borrowed Everest depth geometry';
        proxy.matrixAutoUpdate = false;
        proxy.visible = true;
        scene.add(proxy);
        source = mountain;
      }
      mountain.updateWorldMatrix(true, false);
      proxy.matrix.copy(mountain.matrixWorld);
      const previousTarget = renderer.getRenderTarget();
      const previousAutoClear = renderer.autoClear;
      const previousXR = renderer.xr?.enabled;
      try {
        renderer.autoClear = true;
        if (renderer.xr) renderer.xr.enabled = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        debugStats.passes += 1;
        debugStats.terrainDrawCalls = renderer.info.render.calls;
        debugStats.terrainTriangles = renderer.info.render.triangles;
      } finally {
        renderer.setRenderTarget(previousTarget);
        renderer.autoClear = previousAutoClear;
        if (renderer.xr) renderer.xr.enabled = previousXR;
      }
      return target.depthTexture;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      releaseTarget();
      material.dispose();
      scene.clear();
      // The proxy shares the supplied model's geometry and materials.
      // Their lifetime belongs to buildEverestScene, never this helper.
      proxy = source = null;
    },
  };
}
