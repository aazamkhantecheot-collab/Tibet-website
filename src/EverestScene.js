import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const clamp = (n) => THREE.MathUtils.clamp(n, 0, 1);
const smoother = (n) => { const t = clamp(n); return t * t * t * (t * (t * 6 - 15) + 10); };

function visibleBounds(root) {
  const bounds = new THREE.Box3();
  root.traverse((object) => {
    if (!object.isMesh || !object.visible) return;
    object.geometry.computeBoundingBox();
    bounds.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
  });
  return bounds;
}

function disposeModel(root) {
  const geometries = new Set(); const materials = new Set(); const textures = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => materials.add(material));
  });
  materials.forEach((material) => { Object.values(material).forEach((value) => { if (value?.isTexture) textures.add(value); }); material.dispose(); });
  textures.forEach((texture) => texture.dispose()); geometries.forEach((geometry) => geometry.dispose());
}

// The camera rail is calibrated to the supplied Everest scan and reference views.
// Position and gaze are analytic in scroll progress: the terrain grid is never
// sampled while scrolling, so mesh-cell changes cannot kick the camera target.
function createCameraPath(model, bounds) {
  const size = bounds.getSize(new THREE.Vector3());
  const summit = new THREE.Vector3(0, -Infinity, 0); const vertex = new THREE.Vector3();
  model.traverse((object) => {
    if (!object.isMesh || !object.visible) return;
    const position = object.geometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld);
      if (vertex.y > summit.y) summit.copy(vertex);
    }
  });
  const scanScale = size.x / 128;
  const opening = summit.clone().addScaledVector(new THREE.Vector3(-45.49323541868221, 1.16297521975409, 46.86646580375643), scanScale);
  const openingLook = summit.clone().add(new THREE.Vector3(-1.5, -2.5, 2));
  const openingRadius = Math.hypot(opening.x - summit.x, opening.z - summit.z);
  const openingAngle = Math.atan2(opening.x - summit.x, opening.z - summit.z);
  // Original close framing and dark-face endpoint, measured from this GLB.
  const closeRadius = 18 * scanScale;
  const closeAngle = Math.atan2(7.05203100626291, 16.56106453965767);
  const closeHeight = summit.y - size.y * .12;
  const closeLook = summit.clone().add(new THREE.Vector3(0, -size.y * .075, 0));
  const neighbour = summit.clone().addScaledVector(new THREE.Vector3(5.43501501627662, -2.53772851059314, 24.10649761404388), scanScale);
  const valleyHeight = summit.y - size.y * .26;
  const entryHeight = summit.y - size.y * .140382407808;
  const revealHeight = summit.y + size.y * .48;
  // An asymmetric C2 lift gains height before passing the near ridge. Rise and
  // turn overlap gently so their joins do not stop and restart the whole camera.
  const lift = (value) => { const u = clamp(value); return u * u * u * (20 + u * (-45 + u * (36 - 10 * u))); };
  // Match angular velocity through the approach/orbit join instead of easing
  // both sides to a halt. Endpoint acceleration is zero on both quintic spans.
  const turn = (from, to, value, startTangent, endTangent) => {
    const u = clamp(value); const u3 = u * u * u; const u4 = u3 * u; const u5 = u4 * u;
    return THREE.MathUtils.lerp(from, to, smoother(u))
      + startTangent * (u - 6 * u3 + 8 * u4 - 3 * u5)
      + endTangent * (-4 * u3 + 7 * u4 - 3 * u5);
  };
  return {
    summit,
    sample(t, position, look, aspect = 1.6) {
      const p = clamp(t);
      const travel = clamp(p / .40);
      const radius = closeRadius + (openingRadius - closeRadius) * Math.pow(1 - travel, 2.5);
      const angle = p < .40
        ? turn(openingAngle, closeAngle, (p - .20) / .20, 0, 8 * .20)
        : turn(closeAngle, closeAngle + Math.PI, (p - .40) / .35, 8 * .35, 0);
      // Keep the visible entry low enough to retain the foreground ridge, then
      // descend beyond it before the uninterrupted rise to the main mountain.
      const entryDescent = smoother(p / .035);
      const valleyDescent = smoother((p - .12) / .06);
      const upwardLift = lift((p - .18) / .28);
      const finalLift = smoother((p - .71) / .29);
      const height = THREE.MathUtils.lerp(opening.y, entryHeight, entryDescent)
        + (valleyHeight - entryHeight) * valleyDescent
        + (closeHeight - valleyHeight) * upwardLift
        + (revealHeight - closeHeight) * finalLift;
      position.set(summit.x + Math.sin(angle) * radius, height, summit.z + Math.cos(angle) * radius);
      look.lerpVectors(openingLook, closeLook, smoother((p - .12) / .28));
      look.lerp(neighbour, smoother((p - .74) / .26));
      return THREE.MathUtils.lerp(aspect < .8 ? 49 : 40, aspect < .8 ? 48 : 38, smoother((p - .18) / .24));
    },
  };
}

export function buildEverestScene(scene) {
  const group = new THREE.Group(); group.visible = false;
  const center = new THREE.Vector3(0, 28, -101);
  let path = null;
  group.userData = {
    ready: false, loading: false, cancelled: false, failed: false,
    center, radius: 64, base: 13, summit: new THREE.Vector3(12, 43, -118),
    sampleCamera(t, position, look, aspect) {
      if (path) return path.sample(t, position, look, aspect);
      position.set(-28, 40, -76); look.set(12, 40, -118);
      return aspect < .8 ? 49 : 40;
    },
  };
  group.userData.load = () => {
    const state = group.userData;
    if (state.loading || state.ready || state.cancelled || state.failed) return;
    state.loading = true;
    new GLTFLoader().load('/project-assets/models/everest.glb', (gltf) => {
      if (state.cancelled) { disposeModel(gltf.scene); return; }
      const model = gltf.scene;
      model.traverse((object) => {
        if (!object.isMesh) return;
        // Only the untextured cut-base is hidden; all four real terrain chunks stay.
        if (object.material?.name === 'material_0' && !object.material.map) object.visible = false;
        object.castShadow = false; object.receiveShadow = false;
        if (object.material?.map) object.material.map.anisotropy = 4;
      });
      model.updateMatrixWorld(true);
      const initial = visibleBounds(model); const sourceSize = initial.getSize(new THREE.Vector3());
      model.scale.multiplyScalar(128 / Math.max(sourceSize.x, sourceSize.z));
      model.updateMatrixWorld(true);
      model.position.add(center.clone().sub(visibleBounds(model).getCenter(new THREE.Vector3())));
      model.updateMatrixWorld(true);
      const bounds = visibleBounds(model);
      state.radius = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) * .5;
      state.base = bounds.min.y;
      path = createCameraPath(model, bounds); state.summit.copy(path.summit);
      group.add(model); state.ready = true; state.loading = false;
    }, undefined, () => { state.failed = true; state.loading = false; });
  };
  scene.add(group); return group;
}
