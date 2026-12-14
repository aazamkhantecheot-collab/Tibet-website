import * as THREE from 'three';
import { samplePotalaArrivalCamera, POTALA_REVEAL_START } from './PotalaExperience';
import { WORLD_MAP_IMAGE, worldMapVariants } from './worldMapAsset';

export const TIBET_DETAIL_IMAGE = Object.freeze({
  url: '/project-assets/maps/tibet-gold-lhasa-approved.png',
  width: 1536, height: 1024,
  // Optical centre of the ivory Lhasa ring in the approved artwork, not a new
  // geographic claim about this illustrative, non-georeferenced map.
  lhasaX: 847.5, lhasaY: 718.5,
});

// All motion is sampled from scroll, including both light transitions. Seeking or
// reversing the document therefore produces the same pose as playing it forward.
const ease = (value) => {
  const t = THREE.MathUtils.clamp(value, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const beat = (progress, start, end) => ease((progress - start) / (end - start));
const pulse = (progress, start, peakIn, peakOut, end) => beat(progress, start, peakIn) * (1 - beat(progress, peakOut, end));

function mapMaterial(texture = null, options = {}) {
  return new THREE.MeshBasicMaterial({
    map: texture, transparent: true, opacity: 0, depthWrite: false,
    toneMapped: false, fog: false, ...options,
  });
}

function createGlow(prominent = false) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (prominent) {
    gradient.addColorStop(0, 'rgba(255,255,244,1)');
    gradient.addColorStop(.12, 'rgba(255,249,222,.92)');
    gradient.addColorStop(.32, 'rgba(255,225,155,.52)');
    gradient.addColorStop(.62, 'rgba(241,177,49,.10)');
  } else {
    gradient.addColorStop(0, 'rgba(255,248,212,.75)');
    gradient.addColorStop(.22, 'rgba(255,219,126,.36)');
    gradient.addColorStop(.55, 'rgba(241,177,49,.10)');
  }
  gradient.addColorStop(1, 'rgba(241,177,49,0)');
  context.fillStyle = gradient; context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, fog: false });
}

export function buildTibetMapJourney(scene, { renderer, compact = false } = {}) {
  const group = new THREE.Group(); group.position.set(0, 1.7, -143);
  const loader = new THREE.TextureLoader();
  const anisotropy = Math.min(8, renderer?.capabilities.getMaxAnisotropy() ?? 4);
  const configureTexture = (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    return texture;
  };
  const variants = worldMapVariants(renderer?.capabilities.maxTextureSize ?? 8192, compact);
  const worldMaterial = mapMaterial();
  const worldMap = { ready: false, url: null, width: 0 };
  const pendingTextures = new Set();
  let cancelled = false;
  const loadWorldMap = (index = 0) => {
    const variant = variants[index];
    if (cancelled || !variant) return;
    const texture = loader.load(variant.url, (loaded) => {
      pendingTextures.delete(loaded);
      if (cancelled) { loaded.dispose(); return; }
      worldMaterial.map = loaded; worldMaterial.needsUpdate = true;
      Object.assign(worldMap, { ready: true, url: variant.url, width: variant.width });
    }, undefined, () => {
      pendingTextures.delete(texture); texture.dispose();
      if (!cancelled) loadWorldMap(index + 1);
    });
    configureTexture(texture); pendingTextures.add(texture);
  };
  loadWorldMap();
  const detailTexture = loader.load(TIBET_DETAIL_IMAGE.url);
  configureTexture(detailTexture);

  const worldWidth = 48; const worldHeight = worldWidth * WORLD_MAP_IMAGE.height / WORLD_MAP_IMAGE.width;
  const worldPlane = new THREE.Mesh(new THREE.PlaneGeometry(worldWidth, worldHeight), worldMaterial);
  worldPlane.position.set(0, 2.35, -.62); worldPlane.renderOrder = 1; group.add(worldPlane);

  // Pixel anchors measured in the supplied images, not inferred geographic bounds.
  const tibet = new THREE.Vector3(
    (WORLD_MAP_IMAGE.tibetX / WORLD_MAP_IMAGE.width - .5) * worldWidth,
    2.35 + (.5 - WORLD_MAP_IMAGE.tibetY / WORLD_MAP_IMAGE.height) * worldHeight,
    -.54,
  );
  const worldGlowMaterial = createGlow();
  const worldGlow = new THREE.Sprite(worldGlowMaterial);
  worldGlow.position.copy(tibet); worldGlow.scale.set(4.4, 3.2, 1); worldGlow.renderOrder = 2; group.add(worldGlow);

  const detailRoot = new THREE.Group(); detailRoot.position.copy(tibet); detailRoot.position.z += .08;
  const detailWidth = 6; const detailHeight = detailWidth * TIBET_DETAIL_IMAGE.height / TIBET_DETAIL_IMAGE.width;
  const detailGeometry = new THREE.PlaneGeometry(detailWidth, detailHeight);
  const detailMaterial = mapMaterial(detailTexture, { side: THREE.DoubleSide });
  const detailPlane = new THREE.Mesh(detailGeometry, detailMaterial);
  detailPlane.name = 'tibet-detail-map';
  detailPlane.renderOrder = 4; detailRoot.add(detailPlane);
  // Two shallow alpha-shaped layers give the transparent map an actual raised edge.
  const backingMaterials = [];
  for (let layer = 0; layer < 2; layer += 1) {
    const material = mapMaterial(detailTexture, { color: 0x54280e, side: THREE.DoubleSide });
    const backing = new THREE.Mesh(detailGeometry, material);
    backing.position.set(.014 * (layer + 1), -.027 * (layer + 1), -.025 * (layer + 1));
    backing.renderOrder = 3; detailRoot.add(backing); backingMaterials.push(material);
  }
  group.add(detailRoot);

  // One anchor drives both the light and the camera. The approved artwork now
  // includes the Lhasa label itself, so do not draw a second text overlay.
  const lhasa = new THREE.Vector3(
    (TIBET_DETAIL_IMAGE.lhasaX / TIBET_DETAIL_IMAGE.width - .5) * detailWidth,
    (.5 - TIBET_DETAIL_IMAGE.lhasaY / TIBET_DETAIL_IMAGE.height) * detailHeight,
    .045,
  );
  const cityMarker = new THREE.Group(); cityMarker.name = 'lhasa-marker'; cityMarker.position.copy(lhasa);
  const cityGlowMaterial = createGlow(true);
  const cityGlow = new THREE.Sprite(cityGlowMaterial); cityGlow.name = 'lhasa-marker-glow';
  cityGlow.position.z = .005; cityGlow.scale.set(.28, .28, 1); cityGlow.renderOrder = 5; cityMarker.add(cityGlow);
  const pointMaterial = new THREE.MeshBasicMaterial({ color: 0xffffef, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false });
  const point = new THREE.Mesh(new THREE.SphereGeometry(.026, 16, 12), pointMaterial);
  point.name = 'lhasa-light-core'; point.renderOrder = 7; cityMarker.add(point);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xfff7da, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.041, .005, 8, 40), ringMaterial);
  ring.name = 'lhasa-marker-ring'; ring.renderOrder = 6; cityMarker.add(ring);
  detailRoot.add(cityMarker);

  scene.add(group); group.updateMatrixWorld(true);
  const worldFocus = new THREE.Vector3(0, 4.05, -143.62);
  const worldCamera = new THREE.Vector3();
  const tibetFocus = tibet.clone().add(group.position);
  const detailCamera = new THREE.Vector3();
  const lhasaFocus = new THREE.Vector3(); const lhasaCamera = new THREE.Vector3();
  const palaceFocus = new THREE.Vector3();
  const palaceStart = new THREE.Vector3(); const palaceEnd = new THREE.Vector3();
  let detailDistance = 8;
  const state = { fov: 39, exposure: 0, palaceVisible: false, palaceBlend: 0, detailBlend: 0 };

  const resize = (aspect) => {
    const fit = (width, height, fov, margin = 1.08) => Math.max(height, width / aspect) * .5 * margin / Math.tan(THREE.MathUtils.degToRad(fov / 2));
    worldCamera.copy(worldFocus).z += fit(worldWidth, worldHeight, 39);
    detailDistance = fit(detailWidth, detailHeight, 34, 1.18);
    detailCamera.copy(tibetFocus).z += detailDistance;
    samplePotalaArrivalCamera(aspect, palaceStart, palaceEnd, palaceFocus);
  };

  const update = (progress, time, camera, look) => {
    const entry = beat(progress, .80, .835);
    const worldZoom = beat(progress, .855, .884);
    // Hand over under the existing light before the flat overview is magnified
    // beyond its native resolution. The detailed map and Lhasa sequence stay intact.
    const detailReveal = beat(progress, .871, .883);
    const lhasaZoom = beat(progress, .909, .935);
    const cityPassage = beat(progress, .938, .950);
    const palaceArrival = beat(progress, .951, .963);
    const palaceSwap = progress >= POTALA_REVEAL_START;
    const entryLight = pulse(progress, .795, .804, .807, .832);
    const detailLight = pulse(progress, .866, .875, .881, .895);
    const cityLight = pulse(progress, .935, .943, .948, .960);
    state.exposure = Math.max(entryLight, detailLight * .82, cityLight);
    state.palaceVisible = palaceSwap;
    state.palaceBlend = beat(progress, POTALA_REVEAL_START, .960);
    state.detailBlend = detailReveal;

    group.visible = progress >= .80 && progress < .955;
    worldPlane.visible = worldMap.ready && detailReveal < .999;
    worldMaterial.opacity = entry * (1 - detailReveal);
    worldGlowMaterial.opacity = entry * (1 - detailReveal) * (.2 + worldZoom * .3);
    detailRoot.visible = detailReveal > .001 && !palaceSwap;
    detailRoot.rotation.set(THREE.MathUtils.lerp(-.07, -.025, lhasaZoom), THREE.MathUtils.lerp(.04, -.015, lhasaZoom), -.006);
    detailRoot.scale.setScalar(THREE.MathUtils.lerp(.52, 1, detailReveal));
    detailMaterial.opacity = detailReveal * (1 - cityPassage);
    backingMaterials.forEach((material) => { material.opacity = detailMaterial.opacity * .45; });
    // A clearly visible 2.2-second pulse around the otherwise static printed dot.
    // The ring grows as it brightens; the small halo stays local to Lhasa, and
    // the original dot/label remain readable throughout the dim phase.
    const markerPulse = .5 - .5 * Math.cos(time * Math.PI * 2 / 2200);
    pointMaterial.opacity = detailMaterial.opacity * (.08 + markerPulse * .92);
    ringMaterial.opacity = detailMaterial.opacity * (.06 + markerPulse * .94);
    cityGlowMaterial.opacity = detailMaterial.opacity * (.025 + markerPulse * .95);
    ring.scale.setScalar(.8 + markerPulse * .85);
    const glowSize = .28 + markerPulse * .08;
    cityGlow.scale.set(glowSize, glowSize, 1);
    group.updateMatrixWorld(true);
    lhasaFocus.copy(lhasa); detailRoot.localToWorld(lhasaFocus);
    lhasaCamera.copy(lhasaFocus).add(new THREE.Vector3(.10, .07, 2.7));

    // The entry pose is handled by the Himalayan bridge until it reaches the atlas.
    if (progress >= .835) {
      camera.position.lerpVectors(worldCamera, detailCamera, worldZoom);
      look.lerpVectors(worldFocus, tibetFocus, worldZoom);
      state.fov = THREE.MathUtils.lerp(39, 34, worldZoom);
      if (lhasaZoom > 0) {
        camera.position.lerpVectors(detailCamera, lhasaCamera, lhasaZoom);
        look.lerpVectors(tibetFocus, lhasaFocus, lhasaZoom);
        state.fov = THREE.MathUtils.lerp(34, 29, lhasaZoom);
      }
      // Relocate between the two scene coordinates only while the light covers the
      // whole viewport. This avoids a fast flight through the Palace's geometry.
      if (palaceSwap) {
        camera.position.lerpVectors(palaceStart, palaceEnd, palaceArrival);
        look.copy(palaceFocus); state.fov = 35;
      }
    }
    return state;
  };

  group.userData = {
    worldFocus, worldCamera, resize, update, worldMap,
    cancel: () => { cancelled = true; pendingTextures.forEach((texture) => texture.dispose()); pendingTextures.clear(); },
  };
  return group;
}
