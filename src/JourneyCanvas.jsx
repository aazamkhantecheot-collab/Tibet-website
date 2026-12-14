import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildTibetMapJourney } from './TibetMapJourney';
import { buildEverestScene } from './EverestScene';
import { createHimalayaEnvironment } from './HimalayaEnvironment';
import { createHimalayaWeather } from './HimalayaWeather';
import { createHimalayaWeatherAtmosphere } from './HimalayaWeatherAtmosphere';
import { createHimalayaWeatherDepth } from './HimalayaWeatherDepth';
import { buildPotalaScene, POTALA_FOCUS } from './PotalaScene';
import { createPotalaRevealGate, samplePotalaView, shouldRenderJourney, potalaFogDensity, potalaWaterVisible } from './PotalaExperience';
import { createPotalaDaylight } from './PotalaDaylight';

const ROUTE_POINTS = [
  [0, 1.72, 17], [0, 1.72, 11], [0, 1.76, 4], [0, 1.82, -5], [0, 2.3, -13],
  [-3.5, 3.7, -22], [-8, 5.8, -35], [2, 8.8, -49], [-4, 12.8, -63], [7, 16.5, -79],
  [1, 18.4, -94], [-2, 18.2, -106], [3, 16.6, -119], [0, 13.5, -132],
].map(([x, y, z]) => new THREE.Vector3(x, y, z));

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smooth = (value) => { const v = clamp(value); return v * v * (3 - 2 * v); };

function disposeObject(root) {
  const geometries = new Set(); const materials = new Set(); const textures = new Set(); const images = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => materials.add(material));
  });
  geometries.forEach((geometry) => geometry.dispose?.());
  materials.forEach((material) => {
    Object.values(material).forEach((value) => { if (value?.isTexture) textures.add(value); });
    material.dispose?.();
  });
  textures.forEach((texture) => { if (texture.source?.data) images.add(texture.source.data); texture.dispose?.(); });
  images.forEach((image) => image.close?.());
}

function sharedMaterial(color, roughness = .86, metalness = 0, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...options });
}

// Values below are measured base-colour references for non-metallic building materials
// (Brick .262/.095/.061, Clay .256/.118/.091, Sand .440/.386/.231) from
// physicallybased.info. Texture detail is kept in separate maps so colour, normal and
// roughness remain in their correct PBR colour spaces.
const PBR_REFERENCE = {
  brick: new THREE.Color(.262, .095, .061),
  clay: new THREE.Color(.256, .118, .091),
  sand: new THREE.Color(.440, .386, .231),
};

function loadPbrTextureSet(renderer) {
  const loader = new THREE.TextureLoader();
  const configure = (url, repeat, isColour = false) => {
    const texture = loader.load(url);
    texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    if (isColour) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  return {
    brick: {
      color: configure('/project-assets/textures/ambientcg/Bricks094_1K-JPG_Color.jpg', [4, 2], true),
      normal: configure('/project-assets/textures/ambientcg/Bricks094_1K-JPG_NormalGL.jpg', [4, 2]),
      roughness: configure('/project-assets/textures/ambientcg/Bricks094_1K-JPG_Roughness.jpg', [4, 2]),
    },
    ground: {
      color: configure('/project-assets/textures/ambientcg/Ground099_1K-JPG_Color.jpg', [32, 32], true),
      normal: configure('/project-assets/textures/ambientcg/Ground099_1K-JPG_NormalGL.jpg', [32, 32]),
      roughness: configure('/project-assets/textures/ambientcg/Ground099_1K-JPG_Roughness.jpg', [32, 32]),
    },
  };
}

function markForShadows(root) {
  root.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return root;
}

function makeArch(group, x, z, facing, materials) {
  const pillarGeometry = new THREE.BoxGeometry(.78, 3.45, .78);
  const wedgeGeometry = new THREE.BoxGeometry(.48, .56, .78);
  [-1, 1].forEach((side) => {
    const pillar = new THREE.Mesh(pillarGeometry, materials.brick);
    pillar.position.set(x + side * 1.72, -1.02, z);
    pillar.rotation.y = facing;
    group.add(pillar);
  });
  for (let i = 0; i < 11; i += 1) {
    const angle = Math.PI - (Math.PI * i) / 10;
    const wedge = new THREE.Mesh(wedgeGeometry, i % 3 ? materials.brick : materials.sand);
    wedge.position.set(x + Math.cos(angle) * 1.74, .38 + Math.sin(angle) * 1.74, z);
    wedge.rotation.z = angle - Math.PI / 2;
    wedge.rotation.y = facing;
    group.add(wedge);
  }
}

function buildNalanda(scene) {
  const group = new THREE.Group();
  const materials = {
    brick: sharedMaterial(0x82432f, .92), brickDark: sharedMaterial(0x4e2b20, .96), brickLight: sharedMaterial(0xa66142, .9),
    sandstone: sharedMaterial(0xaf8964, .96), clay: sharedMaterial(0x5d3b2a, .98), ink: sharedMaterial(0x2b1a14, .88), parchment: sharedMaterial(0xd1a364, .92),
  };
  const bevel = (width, height, depth, material, radius = .04) => new THREE.Mesh(new THREE.BoxGeometry(width, height, depth, 1, 1, 1), material);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(34, 42, 28, 34), materials.clay);
  const groundPosition = ground.geometry.attributes.position;
  for (let i = 0; i < groundPosition.count; i += 1) groundPosition.setZ(i, Math.sin(i * 1.71) * .035 + Math.cos(i * .37) * .025);
  ground.geometry.computeVertexNormals(); ground.rotation.x = -Math.PI / 2; ground.position.set(0, -2.8, 0); group.add(ground);

  // A low, paved inner court provides a stable scale reference and accepts the sun's long shadows.
  const courtBase = bevel(17.4, .35, 23.5, materials.brickDark); courtBase.position.set(0, -2.57, -1); group.add(courtBase);
  const stepOne = bevel(18.4, .22, 24.4, materials.sandstone); stepOne.position.set(0, -2.83, -1); group.add(stepOne);
  const paverGeometry = new THREE.BoxGeometry(1.02, .055, 1.34);
  const paverCount = 168; const pavers = new THREE.InstancedMesh(paverGeometry, materials.sandstone, paverCount); const paverMatrix = new THREE.Matrix4(); const paverColor = new THREE.Color();
  let paverIndex = 0;
  for (let row = 0; row < 14; row += 1) for (let column = 0; column < 12; column += 1) {
    const x = -5.95 + column * 1.08 + (row % 2 ? .16 : 0); const z = 7.4 - row * 1.36;
    paverMatrix.compose(new THREE.Vector3(x, -2.35 + Math.sin((row + 4) * (column + 3)) * .012, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ((row * 7 + column * 3) % 5 - 2) * .008, 0)), new THREE.Vector3(.96, 1, .96));
    pavers.setMatrixAt(paverIndex, paverMatrix); paverColor.setHex([0xa9825d, 0x907052, 0xb18b65][(row * 3 + column) % 3]); pavers.setColorAt(paverIndex, paverColor); paverIndex += 1;
  }
  pavers.instanceMatrix.needsUpdate = true; pavers.instanceColor.needsUpdate = true; group.add(pavers);

  // Two receding cloisters use repeated, slightly varied brick bays rather than an abstract box lattice.
  const pillarGeometry = new THREE.BoxGeometry(.82, 4.15, .9); const capGeometry = new THREE.BoxGeometry(1.12, .2, 1.16);
  const archBlockGeometry = new THREE.BoxGeometry(.68, .42, .9);
  const addCloisterBay = (side, z, bayIndex) => {
    [-1.42, 1.42].forEach((offset, index) => {
      const pillar = new THREE.Mesh(pillarGeometry, index === 0 ? materials.brick : materials.brickLight);
      pillar.position.set(side * 8.25, -.46, z + offset); group.add(pillar);
      const cap = new THREE.Mesh(capGeometry, materials.sandstone); cap.position.set(side * 8.25, 1.68, z + offset); group.add(cap);
    });
    for (let segment = 0; segment < 9; segment += 1) {
      const angle = Math.PI - (Math.PI * segment) / 8; const arch = new THREE.Mesh(archBlockGeometry, segment % 3 === 0 ? materials.brickLight : materials.brick);
      arch.position.set(side * 8.25, 1.72 + Math.sin(angle) * 1.42, z + Math.cos(angle) * 1.42);
      arch.rotation.x = angle - Math.PI / 2; arch.rotation.y = Math.PI / 2; group.add(arch);
    }
  };
  [-1, 1].forEach((side) => [7.2, 3.4, -.4, -4.2, -8].forEach((z, index) => addCloisterBay(side, z, index)));
  [-1, 1].forEach((side) => { const eave = bevel(1.24, .3, 19.2, materials.brickDark); eave.position.set(side * 8.25, 3.36, -.4); group.add(eave); });

  // The exit has a deep frame and a visible masonry backing so the camera has a destination.
  const rearBacking = bevel(18.8, 4.85, .75, materials.brickDark); rearBacking.position.set(0, -.38, -13.7); group.add(rearBacking);
  const gatePillars = [-1, 1].map((side) => {
    const pillar = bevel(1.35, 5.0, 1.08, materials.brick); pillar.position.set(side * 3.0, -.18, -13.25); group.add(pillar); return pillar;
  });
  const gateLintel = bevel(7.0, .72, 1.1, materials.brickLight); gateLintel.position.set(0, 2.06, -13.25); group.add(gateLintel);
  const gateOpening = bevel(4.4, 3.95, .12, materials.ink); gateOpening.position.set(0, -.05, -12.84); group.add(gateOpening);
  [0, 1, 2, 3].forEach((course) => {
    const brick = bevel(1.45, .28, .25, course % 2 ? materials.brickLight : materials.brick); brick.position.set(-1.65 + course * 1.1, 2.58 + Math.sin(course) * .05, -12.72); group.add(brick);
  });
  const facadeTransforms = [];
  for (let row = 0; row < 15; row += 1) for (let column = 0; column < 18; column += 1) {
    const x = -8.45 + column * .99 + (row % 2 ? .38 : 0); const y = -2.28 + row * .295;
    if (Math.abs(x) < 2.5 && y < 1.9) continue;
    facadeTransforms.push({ x, y, rotation: ((row * 11 + column * 7) % 5 - 2) * .008, color: [0x63382a, 0x75432f, 0x88503a][(row * 5 + column * 3) % 3] });
  }
  const facade = new THREE.InstancedMesh(new THREE.BoxGeometry(.94, .265, .12), materials.brick, facadeTransforms.length); const facadeMatrix = new THREE.Matrix4(); const facadeColor = new THREE.Color();
  facadeTransforms.forEach((brick, index) => { facadeMatrix.compose(new THREE.Vector3(brick.x, brick.y, -13.285), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, brick.rotation, 0)), new THREE.Vector3(1, 1, 1)); facade.setMatrixAt(index, facadeMatrix); facadeColor.setHex(brick.color); facade.setColorAt(index, facadeColor); });
  facade.instanceMatrix.needsUpdate = true; facade.instanceColor.needsUpdate = true; group.add(facade);

  [-5.35, 5.35].forEach((x, index) => {
    const platform = bevel(3.45, .54, 2.75, materials.sandstone); platform.position.set(x, -2.05, -1.75); group.add(platform);
    // Small static manuscript stacks acknowledge learning without turning knowledge into floating decoration.
    for (let book = 0; book < 3; book += 1) {
      const volume = bevel(.85 + book * .08, .12, 1.18, book % 2 ? materials.parchment : materials.brickDark); volume.position.set(x + (book - 1) * .18, -1.68 + book * .14, -1.7 + (index ? -.12 : .12)); volume.rotation.y = (book - 1) * .08; group.add(volume);
    }
  });
  // These small procedural figures and condition layers let the same location change over
  // scroll time; we never replace the courtyard with a separate image or scene.
  const scholars = new THREE.Group(); const robeMaterials = [sharedMaterial(0x9e542f, .94), sharedMaterial(0xbd8a35, .92), sharedMaterial(0x6e342a, .96)];
  [[-4.8, -2.02, 1.2], [-3.9, -2.02, .4], [3.7, -2.02, -2.8], [4.8, -2.02, -3.4], [-1.3, -2.02, -6.1], [1.1, -2.02, -7.3], [5.6, -2.02, 3.6], [-6.2, -2.02, 4.6]].forEach(([x, y, z], index) => {
    const scholar = new THREE.Group(); const robe = new THREE.Mesh(new THREE.ConeGeometry(.24, .9, 7), robeMaterials[index % robeMaterials.length]); const head = new THREE.Mesh(new THREE.SphereGeometry(.16, 9, 7), materials.sandstone);
    robe.position.y = .36; head.position.y = .92; scholar.add(robe, head); scholar.position.set(x, y, z); scholar.rotation.y = index * 1.31; scholars.add(scholar);
  });
  const condition = new THREE.Group(); const fires = new THREE.Group(); const rubble = new THREE.Group();
  [[-5.8, -2.1, -4.8], [2.5, -2.05, -9.1], [6.7, -2.1, 1.2], [-1.2, -2.08, -12.2]].forEach(([x, y, z], index) => {
    const flameMaterial = new THREE.MeshBasicMaterial({ color: index % 2 ? 0xff8b2f : 0xffc04f, transparent: true, opacity: 0, depthWrite: false }); const flame = new THREE.Mesh(new THREE.ConeGeometry(.38 + index * .04, 1.5 + index * .25, 6), flameMaterial); flame.position.set(x, y + .75, z); fires.add(flame);
    const glow = new THREE.PointLight(0xff6c28, 0, 6); glow.position.set(x, y + 1.2, z); fires.add(glow);
  });
  for (let i = 0; i < 42; i += 1) {
    const brick = new THREE.Mesh(new THREE.BoxGeometry(.45 + (i % 3) * .14, .18, .28 + (i % 4) * .09), i % 4 ? materials.brickDark : materials.brickLight);
    brick.position.set(-7.6 + ((i * 1.71) % 15.1), -2.08 + (i % 3) * .1, -10.4 + ((i * 2.13) % 7.8)); brick.rotation.set((i % 4) * .12, i * .53, (i % 5) * .08); rubble.add(brick);
  }
  condition.add(fires, rubble); group.add(scholars, condition); group.userData = { scholars, fires, rubble, brickMaterials: [materials.brick, materials.brickDark, materials.brickLight, materials.sandstone] };
  scene.add(group);
  return markForShadows(group);
}

function buildNalandaGLB(scene) {
  const group = new THREE.Group();
  group.userData.frame = { ready: false, center: new THREE.Vector3(0, 18, 0), radius: 75 };
  const loader = new GLTFLoader();
  loader.load('/project-assets/models/nalanda-textured.glb', (gltf) => {
    if (group.userData.cancelled) { disposeObject(gltf.scene); return; }
    const model = gltf.scene;
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.receiveShadow = true;
      object.castShadow = window.innerWidth >= 700 && /central_shrine|stairs/i.test(object.name);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => { if (material) material.envMapIntensity = .42; });
    });
    group.add(model);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    group.userData.frame = { ready: true, center: bounds.getCenter(new THREE.Vector3()), radius: Math.max(size.x, size.z) * .5 };
  }, undefined, () => { group.userData.failed = true; });
  scene.add(group);
  return group;
}

function buildBuddha(scene, camera) {
  const group = new THREE.Group();
  group.userData = { ready: false, cancelled: false, chest: new THREE.Vector3(0, 11, 0), materials: [], rays: [] };
  const loader = new GLTFLoader();
  loader.load('/project-assets/models/buddha.glb', (gltf) => {
    if (group.userData.cancelled) { disposeObject(gltf.scene); return; }
    const model = gltf.scene;
    const sourceBounds = new THREE.Box3().setFromObject(model);
    const sourceSize = sourceBounds.getSize(new THREE.Vector3());
    const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
    // The supplied scan arrives in large source units. Normalize its height so the
    // opening can share one camera and lighting scale with Nalanda.
    const scale = 22 / Math.max(sourceSize.y, .001);
    model.scale.setScalar(scale);
    model.position.copy(sourceCenter).multiplyScalar(-scale);
    model.position.y += sourceSize.y * scale * .5;
    // Settle the statue into the lower composition instead of leaving it visually
    // suspended in the empty stage.
    model.position.y -= .85;
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = window.innerWidth >= 700;
      object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        if (!material) return;
        material.envMapIntensity = .72;
        group.userData.materials.push(material);
      });
    });
    group.add(model);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    // This is the supplied red-marked Swastik position, calibrated from the normalized
    // model frame. The positive-z face is the opening-camera side; the model is not
    // altered and the target stays on the original chest symbol.
    const swastikTarget = new THREE.Vector3(center.x, bounds.min.y + size.y * .55, bounds.max.z + .18);
    const chest = swastikTarget;
    group.userData.chest.copy(swastikTarget);

    // A quiet aureole frames the complete Buddha. It uses restrained lotus accents and
    // diffuse radial light rather than a literal or mechanical-looking circular graphic.
    const chakra = new THREE.Group();
    const outerPetals = new THREE.Group();
    const innerPetals = new THREE.Group();
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0);
    petalShape.bezierCurveTo(.52, .42, .72, 1.35, 0, 2.22);
    petalShape.bezierCurveTo(-.72, 1.35, -.52, .42, 0, 0);
    const petalGeometry = new THREE.ExtrudeGeometry(petalShape, { depth: .11, bevelEnabled: true, bevelSegments: 2, bevelSize: .035, bevelThickness: .035, curveSegments: 16 });
    const haloMaterial = new THREE.MeshStandardMaterial({ color: 0xd59c45, emissive: 0x5c3009, emissiveIntensity: .48, metalness: .5, roughness: .42, transparent: true, opacity: .58, depthWrite: false, side: THREE.DoubleSide });
    const innerHaloMaterial = new THREE.MeshStandardMaterial({ color: 0xf0c36d, emissive: 0x71400d, emissiveIntensity: .42, metalness: .42, roughness: .46, transparent: true, opacity: .42, depthWrite: false, side: THREE.DoubleSide });
    const haloRingMaterial = new THREE.MeshStandardMaterial({ color: 0xf4c56b, emissive: 0x8b5116, emissiveIntensity: .58, metalness: .58, roughness: .31 });
    const innerRingMaterial = haloRingMaterial.clone(); innerRingMaterial.emissiveIntensity = .32;
    for (let index = 0; index < 18; index += 1) {
      const angle = (index / 18) * Math.PI * 2;
      const petal = new THREE.Mesh(petalGeometry, haloMaterial);
      const radius = 8.96;
      petal.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      petal.rotation.z = angle - Math.PI / 2;
      petal.scale.setScalar(.36);
      outerPetals.add(petal);
    }
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2;
      const petal = new THREE.Mesh(petalGeometry, innerHaloMaterial);
      petal.position.set(Math.cos(angle) * 7.84, Math.sin(angle) * 7.84, .14);
      petal.rotation.z = angle - Math.PI / 2;
      petal.scale.setScalar(.23);
      innerPetals.add(petal);
    }
    innerPetals.rotation.z = Math.PI / 12;
    const haloGlowMaterial = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, uniforms: { opacity: { value: .1 }, time: { value: 0 }, lightColor: { value: new THREE.Color(0xfff3c6) }, warmColor: { value: new THREE.Color(0xffb13d) } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'varying vec2 vUv; uniform float opacity; uniform float time; uniform vec3 lightColor; uniform vec3 warmColor; void main(){ vec2 p=(vUv-.5)*2.; float r=length(p); float a=atan(p.y,p.x); float core=pow(max(0.,1.-r),2.45)*.82; float corona=smoothstep(1.,.48,r)*smoothstep(.22,.84,r)*.28; float thin=pow(max(0.,.5+.5*sin(a*72.+.37-time*.018)),34.)*smoothstep(1.,.08,r)*.72; float broad=pow(max(0.,.5+.5*sin(a*20.-.53+time*.009)),14.)*smoothstep(1.,.17,r)*.28; float alpha=(core+corona+thin+broad)*opacity; float warmth=clamp(.18+thin*.72+broad*.26+r*.22,0.,1.); gl_FragColor=vec4(mix(lightColor,warmColor,warmth),alpha); }' });
    const chakraGlow = new THREE.Mesh(new THREE.CircleGeometry(9.22, 64), haloGlowMaterial);
    chakraGlow.position.set(0, .55, -.16);
    const auraGlowMaterial = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, uniforms: { opacity: { value: .1 }, time: { value: 0 }, lightColor: { value: new THREE.Color(0xff9a25) }, outerColor: { value: new THREE.Color(0x6a330d) } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'varying vec2 vUv; uniform float opacity; uniform float time; uniform vec3 lightColor; uniform vec3 outerColor; void main(){ vec2 p=(vUv-.5)*2.; float r=length(p); float a=atan(p.y,p.x); float haze=pow(max(0.,1.-r),1.28)*.24; float longRays=pow(max(0.,.5+.5*sin(a*46.+.19-time*.006)),21.)*smoothstep(1.,.06,r)*.58; float broadRays=pow(max(0.,.5+.5*sin(a*13.-.41+time*.004)),10.)*smoothstep(1.,.10,r)*.24; float fade=1.-smoothstep(.72,1.,r)*.65; float alpha=(haze+longRays+broadRays)*fade*opacity; gl_FragColor=vec4(mix(lightColor,outerColor,smoothstep(.28,1.,r)),alpha); }' });
    const auraGlow = new THREE.Mesh(new THREE.CircleGeometry(17.2, 112), auraGlowMaterial);
    auraGlow.position.set(0, .55, -.24);
    const wheelSpokes = new THREE.Group();
    const spokeMaterial = new THREE.MeshBasicMaterial({ color: 0xd8a14a, transparent: true, opacity: .20, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let index = 0; index < 8; index += 1) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(.055, 7.25, .035), spokeMaterial);
      spoke.rotation.z = (index / 8) * Math.PI;
      spoke.position.z = -.12;
      wheelSpokes.add(spoke);
    }
    const chakraRing = new THREE.Mesh(new THREE.TorusGeometry(8.92, .105, 10, 112), haloRingMaterial);
    chakraRing.position.z = -.08; chakraRing.rotation.set(.035, -.10, 0);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(7.35, .052, 8, 96), innerRingMaterial);
    innerRing.position.z = -.07; innerRing.rotation.set(-.06, .14, 0);
    const orbitingBeads = new THREE.Group(); const beadMaterial = new THREE.MeshStandardMaterial({ color: 0xe9b55c, emissive: 0x714010, emissiveIntensity: .65, metalness: .68, roughness: .26 });
    for (let index = 0; index < 16; index += 1) {
      const angle = (index / 16) * Math.PI * 2;
      const bead = new THREE.Mesh(new THREE.SphereGeometry(index % 2 ? .105 : .14, 12, 8), beadMaterial);
      bead.position.set(Math.cos(angle) * 8.92, Math.sin(angle) * 8.92, -.02 + (index % 2) * .06);
      orbitingBeads.add(bead);
    }
    // Keep the authored petal groups available but remove their leaf-like silhouette.
    outerPetals.visible = false; innerPetals.visible = false;
    wheelSpokes.visible = false; chakraRing.visible = false; innerRing.visible = false; orbitingBeads.visible = false;
    chakra.add(auraGlow, chakraGlow, wheelSpokes, chakraRing, innerRing, orbitingBeads, outerPetals, innerPetals);
    const haloLight = new THREE.PointLight(0xffd88b, .82, 26, 2);
    haloLight.position.set(0, 0, .7);
    chakra.add(haloLight);
    const auraLight = new THREE.PointLight(0xffefbb, .12, 24, 2);
    auraLight.position.set(0, 1.5, -.1);
    chakra.add(auraLight);
    const particlePositions = new Float32Array(300 * 3); const particleColors = new Float32Array(300 * 3);
    for (let index = 0; index < 300; index += 1) {
      const seed = Math.sin(index * 91.73) * 43758.5453; const random = seed - Math.floor(seed);
      const randomB = Math.sin((index + 31) * 51.17) * 17312.9 % 1;
      const angle = random * Math.PI * 2; const radius = .9 + Math.abs(randomB) * 15.1;
      particlePositions[index * 3] = Math.cos(angle) * radius;
      particlePositions[index * 3 + 1] = Math.sin(angle) * radius;
      const depthSeed = Math.sin((index + 73) * 27.19) * 15431.1; const depthRandom = depthSeed - Math.floor(depthSeed);
      particlePositions[index * 3 + 2] = -.38 - depthRandom * 1.75;
      const warmth = index % 5 === 0 ? 1 : .26;
      particleColors[index * 3] = .62 + warmth * .38;
      particleColors[index * 3 + 1] = .28 + warmth * .66;
      particleColors[index * 3 + 2] = .06 + warmth * .42;
    }
    const particleGeometry = new THREE.BufferGeometry(); particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3)); particleGeometry.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));
    const particleMaterial = new THREE.PointsMaterial({ size: .10, vertexColors: true, transparent: true, opacity: .78, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    const chakraParticles = new THREE.Points(particleGeometry, particleMaterial); chakra.add(chakraParticles);
    chakra.position.set(center.x, bounds.min.y + size.y * .5, bounds.min.z - .62);
    group.add(chakra);

    const glow = new THREE.Group(); const rayMaterials = [];
    // The Swastik is right-of-centre in the extreme chest framing. Offset the
    // camera-space aura to its true centre instead of assuming screen centre.
    glow.position.set(.008, -.004, 0);
    const lightVertex = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
    const coreMaterial = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide, uniforms: { opacity: { value: 0 }, lightColor: { value: new THREE.Color(0xffd883) } }, vertexShader: lightVertex, fragmentShader: 'varying vec2 vUv; uniform float opacity; uniform vec3 lightColor; void main(){ float d=length(vUv-.5)*2.; float a=pow(max(0.,1.-d),2.)*opacity; gl_FragColor=vec4(lightColor,a); }' });
    const coreGlow = new THREE.Mesh(new THREE.PlaneGeometry(.13, .13), coreMaterial); coreGlow.position.z = -1.04; coreGlow.renderOrder = 4; glow.add(coreGlow);
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2;
      const rayMaterial = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide, uniforms: { opacity: { value: 0 }, lightColor: { value: new THREE.Color(0xfff0b5) } }, vertexShader: lightVertex, fragmentShader: 'varying vec2 vUv; uniform float opacity; uniform vec3 lightColor; void main(){ float side=pow(max(0.,1.-abs(vUv.x-.5)*2.),1.8); float falloff=pow(max(0.,1.-vUv.y),1.45); float a=side*falloff*opacity; gl_FragColor=vec4(lightColor,a); }' });
      const length = index % 2 ? .17 : .24; const ray = new THREE.Mesh(new THREE.PlaneGeometry(index % 2 ? .022 : .032, length), rayMaterial);
      ray.position.set(Math.cos(angle) * length * .5, Math.sin(angle) * length * .5, -1.05);
      ray.rotation.z = angle - Math.PI / 2; ray.renderOrder = 5;
      glow.add(ray); group.userData.rays.push(ray); rayMaterials.push(rayMaterial);
    }
    camera.add(glow);
    // The symbol gets a physically placed, warm fill above its surface.  The transparent
    // aura only softens the edge of that illumination; it is not a flat, cartoon badge.
    const bloomCanvas = document.createElement('canvas'); bloomCanvas.width = 256; bloomCanvas.height = 256;
    const bloomContext = bloomCanvas.getContext('2d'); const bloomGradient = bloomContext.createRadialGradient(128, 128, 0, 128, 128, 128);
    bloomGradient.addColorStop(0, 'rgba(255,255,238,1)'); bloomGradient.addColorStop(.08, 'rgba(255,244,195,.88)'); bloomGradient.addColorStop(.28, 'rgba(255,188,76,.34)'); bloomGradient.addColorStop(.62, 'rgba(222,116,30,.055)'); bloomGradient.addColorStop(1, 'rgba(0,0,0,0)');
    bloomContext.fillStyle = bloomGradient; bloomContext.fillRect(0, 0, 256, 256);
    const bloomTexture = new THREE.CanvasTexture(bloomCanvas); bloomTexture.colorSpace = THREE.SRGBColorSpace;
    const swastikAuraMaterial = new THREE.SpriteMaterial({ map: bloomTexture, color: 0xffe3ad, transparent: true, opacity: .34, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    const swastikAura = new THREE.Sprite(swastikAuraMaterial);
    swastikAura.position.copy(chest).add(new THREE.Vector3(0, .035, .32)); swastikAura.scale.setScalar(1.45); swastikAura.renderOrder = 8; group.add(swastikAura);
    // A broad, feathered spotlight and local point source illuminate the actual scan,
    // rather than relying on the transparent aura alone.
    const chestLight = new THREE.SpotLight(0xffedbe, 0, 18, .48, .97, 2); chestLight.position.copy(chest).add(new THREE.Vector3(0, .18, 7)); chestLight.target.position.copy(chest); group.add(chestLight, chestLight.target);
    const chestAuraLight = new THREE.PointLight(0xffc56f, 0, 6.5, 2); chestAuraLight.position.copy(chest).add(new THREE.Vector3(0, .22, .9)); group.add(chestAuraLight);
    group.userData.chakra = chakra; group.userData.chakraGlow = chakraGlow; group.userData.auraGlow = auraGlow; group.userData.chakraGlowMaterial = haloGlowMaterial; group.userData.auraGlowMaterial = auraGlowMaterial; group.userData.chakraParticles = chakraParticles; group.userData.chakraParticleMaterial = particleMaterial; group.userData.wheelSpokes = wheelSpokes; group.userData.spokeMaterial = spokeMaterial; group.userData.orbitingBeads = orbitingBeads; group.userData.beadMaterial = beadMaterial; group.userData.chakraRing = chakraRing; group.userData.innerRing = innerRing; group.userData.outerPetals = outerPetals; group.userData.innerPetals = innerPetals; group.userData.aureoleMaterial = haloMaterial; group.userData.innerAureoleMaterial = innerHaloMaterial; group.userData.ringMaterial = haloRingMaterial; group.userData.innerRingMaterial = innerRingMaterial; group.userData.haloLight = haloLight; group.userData.auraLight = auraLight; group.userData.glow = glow; group.userData.glowMaterial = coreMaterial; group.userData.rayMaterials = rayMaterials; group.userData.chestLight = chestLight; group.userData.chestAuraLight = chestAuraLight; group.userData.swastikAura = swastikAura; group.userData.swastikAuraMaterial = swastikAuraMaterial;
    group.userData.ready = true;
  }, undefined, () => { group.userData.failed = true; });
  scene.add(group);
  return group;
}

function buildNalandaEnvironment(scene, pbrTextures) {
  const group = new THREE.Group();
  group.userData = { ready: false };
  const loader = new GLTFLoader();
  // Version the authored environment so a rebuilt GLB cannot be hidden behind a
  // stale browser cache during local visual review.
  loader.load('/project-assets/models/nalanda-environment.glb?v=green-03', (gltf) => {
    if (group.userData.cancelled) { disposeObject(gltf.scene); return; }
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      // Desktop can afford the three consolidated alpha-cutout canopy draws in
      // the shadow pass; compact devices retain the cheaper branch/masonry shade.
      object.receiveShadow = true;
      object.castShadow = window.innerWidth >= 700 && /foreground|terrace|wall|bark|brick|sandstone/i.test(object.name);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        if (!material) return;
        material.envMapIntensity = .22;
        if (/^MAT_Nalanda_Leaf_/i.test(material.name)) {
          // Alpha testing gives leaf cards real depth occlusion, instead of rendering
          // a stack of translucent rectangles when the camera moves through the grove.
          material.alphaTest = .38;
          material.transparent = false; material.depthWrite = true;
          material.side = THREE.DoubleSide; material.roughness = .95; material.metalness = 0;
          material.color.setRGB(1.02, 1.10, .98);
          material.emissive?.set(0x000000); material.emissiveIntensity = 0;
          if (material.map) {
            material.map.colorSpace = THREE.SRGBColorSpace;
            material.map.anisotropy = 4;
          }
          object.castShadow = window.innerWidth >= 700;
          object.receiveShadow = false;
          material.needsUpdate = true;
        }
        if (/^MAT_Nalanda_Ground_Planting$/i.test(material.name)) {
          material.color.set(0x8ca66a);
          material.emissive?.set(0x000000); material.emissiveIntensity = 0;
          material.needsUpdate = true;
        }
        if (/brick/i.test(material.name)) {
          material.color.copy(PBR_REFERENCE.brick);
          material.metalness = 0; material.roughness = 1;
          material.map = pbrTextures.brick.color;
          material.normalMap = pbrTextures.brick.normal;
          material.normalScale.set(.34, .34);
          material.roughnessMap = pbrTextures.brick.roughness;
          material.needsUpdate = true;
        }
        if (/earth_ochre|earth_sunlit|path_earth/i.test(material.name)) {
          // The ambientCG colour map already carries the measured surface colour.
          // Keeping Blender's dark export tint here multiplied the map and made the
          // extended foreground read as a black band at a shallow camera angle.
          material.color.set(0xffffff);
          material.map = pbrTextures.ground.color;
          material.normalMap = pbrTextures.ground.normal;
          material.normalScale.set(.16, .16);
          material.roughnessMap = pbrTextures.ground.roughness;
          material.roughness = 1;
          material.metalness = 0;
          // Low dawn bounce keeps the Blender foreground legible as terrain rather
          // than allowing it to collapse into the dark world-stage at frame bottom.
          material.emissive.set(0x3a1c0c);
          material.emissiveMap = pbrTextures.ground.color;
          material.emissiveIntensity = .22;
          material.needsUpdate = true;
        }
      });
    });
    group.add(gltf.scene);
    group.userData.ready = true;
  }, undefined, () => { group.userData.failed = true; });
  scene.add(group);
  return group;
}

function buildNalandaAtmosphere(scene, pbrTextures) {
  const group = new THREE.Group();
  // This is a terrain ring, rather than a second plane under the model. Its inner edge
  // aligns with the exported site footprint, hiding the artificial slab boundary.
  const terrainShape = new THREE.Shape(); const outer = 330; const edgeX = 75.1; const edgeZ = 56.1;
  terrainShape.moveTo(-outer, -outer); terrainShape.lineTo(-outer, outer); terrainShape.lineTo(outer, outer); terrainShape.lineTo(outer, -outer); terrainShape.closePath();
  const campusHole = new THREE.Path();
  campusHole.moveTo(-edgeX, -edgeZ); campusHole.lineTo(edgeX, -edgeZ); campusHole.lineTo(edgeX, edgeZ); campusHole.lineTo(-edgeX, edgeZ); campusHole.closePath();
  terrainShape.holes.push(campusHole);
  const terrainGeometry = new THREE.ShapeGeometry(terrainShape, 12); terrainGeometry.rotateX(-Math.PI / 2);
  const soilCanvas = document.createElement('canvas'); soilCanvas.width = 128; soilCanvas.height = 128;
  const soilContext = soilCanvas.getContext('2d'); soilContext.fillStyle = '#a77c46'; soilContext.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) for (let x = 0; x < 128; x += 2) {
    const noise = Math.sin(x * .39 + y * .23) + Math.cos(x * .17 - y * .31);
    const shade = Math.round(94 + noise * 9);
    soilContext.fillStyle = `rgba(${shade + 42},${shade + 19},${shade - 7},.22)`; soilContext.fillRect(x, y, 2, 2);
  }
  const soilTexture = new THREE.CanvasTexture(soilCanvas); soilTexture.colorSpace = THREE.SRGBColorSpace; soilTexture.wrapS = THREE.RepeatWrapping; soilTexture.wrapT = THREE.RepeatWrapping; soilTexture.repeat.set(9, 9);
  // This sits safely beneath the GLB's lowest ground (-0.64). It bridges any tiny
  // underside gaps between the supplied campus base and the separate outer-world
  // asset, without covering or modifying the historic model itself.
  const subgrade = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), new THREE.MeshStandardMaterial({ color: 0xffffff, map: pbrTextures.ground.color, normalMap: pbrTextures.ground.normal, normalScale: new THREE.Vector2(.2, .2), roughnessMap: pbrTextures.ground.roughness, roughness: 1, metalness: 0, emissive: new THREE.Color(0x3a1c0c), emissiveMap: pbrTextures.ground.color, emissiveIntensity: .22 }));
  // Meet the supplied campus slab just below its top surface. At the previous -1.18
  // elevation, the camera's lowest rays passed under this support ground and exposed
  // the empty lower hemisphere of the sky instead of the authored approach terrain.
  subgrade.rotation.x = -Math.PI / 2; subgrade.position.y = .04; subgrade.receiveShadow = true; group.add(subgrade);
  const earth = new THREE.Mesh(terrainGeometry, new THREE.MeshStandardMaterial({ color: PBR_REFERENCE.clay, map: soilTexture, roughness: .99, metalness: 0 }));
  earth.position.y = .015;
  earth.receiveShadow = true;
  // The ring extends the site into a real ground plane. Its central cut-out leaves the
  // supplied model untouched while removing the hard, floating edge at the horizon.
  // The Blender environment is the primary ground layer. Retain this ultra-light
  // procedural ground only as a fallback if that optional asset cannot load.
  earth.visible = false;
  group.add(earth);

  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(0x55586a) },
      horizon: { value: new THREE.Color(0xc8875c) },
      glow: { value: new THREE.Color(0xf3c887) },
    },
    vertexShader: `varying vec3 vPosition; void main() { vPosition = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 glow; varying vec3 vPosition;
      void main() {
        vec3 direction = normalize(vPosition);
        float height = clamp(direction.y * .72 + .44, 0.0, 1.0);
        vec3 colour = mix(horizon, zenith, smoothstep(.08, .92, height));
        float sunHaze = pow(max(0.0, 1.0 - abs(direction.y - .09) * 2.5), 4.0) * .26;
        gl_FragColor = vec4(mix(colour, glow, sunHaze), 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(440, 28, 18), skyMaterial);
  sky.renderOrder = -3;
  group.add(sky);
  // This landscape sits far behind the reconstruction and participates in depth testing:
  // it gives the horizon photographed atmospheric detail while the Blender trees remain
  // the only 3D trees around the campus. It is intentionally not camera-locked, so the
  // camera route keeps real parallax instead of exposing a page-background card.
  const backdropTexture = new THREE.TextureLoader().load('/project-assets/images/nalanda-dawn-bihar-v1.png');
  backdropTexture.colorSpace = THREE.SRGBColorSpace;
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 292),
    new THREE.MeshBasicMaterial({ map: backdropTexture, color: 0xffffff, transparent: true, opacity: .84, depthWrite: false, fog: false, toneMapped: false }),
  );
  // The plate carries the distant woodland; feather its perimeter into the 3D
  // terrain and sky rather than exposing a rectangular photographic boundary.
  backdrop.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float plateEdgeAlpha = smoothstep(0.10, 0.18, vMapUv.y)
        * smoothstep(0.0, 0.055, vMapUv.x)
        * smoothstep(0.0, 0.055, 1.0 - vMapUv.x)
        * smoothstep(0.0, 0.12, 1.0 - vMapUv.y);
      diffuseColor.a *= plateEdgeAlpha;
    `);
  };
  backdrop.material.customProgramCacheKey = () => 'nalanda-woodland-edge-fade-v2';
  backdrop.position.set(0, 96, -232);
  backdrop.renderOrder = -2;
  // A single cylindrical forest layer avoids the rectangular double-exposure band
  // produced where this full photographic plate overlapped the low woodland crop.
  // Keep the source holder for the shared texture and existing daylight opacity curve.
  backdrop.visible = false;
  group.add(backdrop);
  // The camera makes a complete campus orbit. A low, sun-free crop of the same
  // photograph continues the woodland around the sides and rear at one draw call.
  // The same sun-free layer covers arrival, side and rear views without stacking plates.
  const woodlandTexture = backdropTexture.clone();
  woodlandTexture.wrapS = THREE.MirroredRepeatWrapping;
  // An even number of mirrored tiles also matches the two ends of the full ring.
  woodlandTexture.repeat.set(4, .25); woodlandTexture.offset.set(0, .11);
  const woodlandMaterial = new THREE.MeshBasicMaterial({
    map: woodlandTexture, side: THREE.BackSide, transparent: true, opacity: 1,
    depthWrite: false, fog: false, toneMapped: false,
  });
  woodlandMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWoodlandUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWoodlandUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWoodlandUv;')
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        float forestHeightFade = smoothstep(0.0, 0.22, vWoodlandUv.y)
          * (1.0 - smoothstep(0.65, 1.0, vWoodlandUv.y));
        diffuseColor.a *= forestHeightFade;
      `);
  };
  woodlandMaterial.customProgramCacheKey = () => 'nalanda-woodland-orbit-band-v4';
  const woodlandWrap = new THREE.Mesh(new THREE.CylinderGeometry(290, 290, 80, 96, 1, true), woodlandMaterial);
  woodlandWrap.position.y = 20; woodlandWrap.renderOrder = -2;
  group.add(woodlandWrap);
  group.userData.sky = sky;
  group.userData.backdrop = backdrop;
  group.userData.woodlandWrap = woodlandWrap;
  // The Blender environment is the ground source for this authored journey. Keeping
  // the old procedural ring above it would expose a dark, flat foreground shelf.
  group.userData.fallback = [];
  scene.add(group);
  return group;
}

export default function JourneyCanvas({ worldRef, onFailure, onPotalaState, onPotalaVisible, potalaControlsRef, reduceMotion, inspecting }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    if (reduceMotion) return undefined;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: 'high-performance' }); } catch { onFailure?.(); return undefined; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 700 ? 1 : 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.13;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x17242b); scene.fog = new THREE.FogExp2(0x17242b, .012);
    const camera = new THREE.PerspectiveCamera(48, 1, .1, 700); scene.add(camera);
    const hemi = new THREE.HemisphereLight(0xffe0af, 0x231812, .88); scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffc47a, 3.7); sun.position.set(-38, 48, 24); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .01; sun.shadow.radius = 2;
    sun.shadow.camera.left = -95; sun.shadow.camera.right = 95; sun.shadow.camera.top = 95; sun.shadow.camera.bottom = -95; sun.shadow.camera.near = 1; sun.shadow.camera.far = 250;
    sun.target.position.set(0, 12, -8); scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(0x8aa0b3, .88); rim.position.set(42, 25, -58); scene.add(rim);
    // Render straight to the canvas on every GPU. The composited grade was a desktop-only
    // failure point; colour is already handled through ACES tone mapping and the focused
    // vignette is the reliable CSS overlay above this canvas.
    const route = new THREE.CatmullRomCurve3(ROUTE_POINTS.map((point) => point.clone()), false, 'centripetal');
    const pbrTextures = loadPbrTextureSet(renderer);
    const buddha = buildBuddha(scene, camera);
    // A soft, responsive key light creates real material changes as the viewer moves
    // the pointer. It is intentionally restrained so the opening stays devotional.
    const buddhaKey = new THREE.PointLight(0xffe3bd, .62, 36, 2);
    scene.add(buddhaKey);
    const nalanda = buildNalandaGLB(scene); const nalandaEnvironment = buildNalandaEnvironment(scene, pbrTextures); const nalandaAtmosphere = buildNalandaAtmosphere(scene, pbrTextures); const mountain = buildEverestScene(scene); const potala = buildPotalaScene(scene, { onStateChange: onPotalaState, desktop: window.innerWidth >= 700 }); const archive = buildTibetMapJourney(scene, { renderer, compact: window.innerWidth < 700 });
    const potalaFocus = new THREE.Vector3(...POTALA_FOCUS);
    const gatePotalaReveal = createPotalaRevealGate();
    const previousTouchAction = canvas.style.touchAction;
    const orbit = new OrbitControls(camera, canvas);
    orbit.enabled = false; orbit.enableDamping = false; orbit.enablePan = false;
    canvas.style.touchAction = 'pan-y';
    orbit.minDistance = 10; orbit.maxDistance = 240;
    orbit.minPolarAngle = .18; orbit.maxPolarAngle = Math.PI * .485;
    const inspectionPosition = new THREE.Vector3(); const inspectionTarget = new THREE.Vector3();
    let inspectingLastFrame = false; let inspectionRevision = -1; let retryRevision = 0; let palaceUiVisible = false;
    onPotalaVisible?.(false);
    const saveInspectionPose = () => { if (orbit.enabled) { inspectionPosition.copy(camera.position); inspectionTarget.copy(orbit.target); } };
    orbit.addEventListener('change', saveInspectionPose);
    const inspectKeys = (event) => {
      if (!potalaControlsRef.current.enabled) return;
      if (event.key === 'ArrowLeft') potalaControlsRef.current.yaw += .2;
      else if (event.key === 'ArrowRight') potalaControlsRef.current.yaw -= .2;
      else if (event.key === '+' || event.key === '=') potalaControlsRef.current.zoom *= .8;
      else if (event.key === '-') potalaControlsRef.current.zoom *= 1.25;
      else return;
      event.preventDefault();
    };
    canvas.addEventListener('keydown', inspectKeys);
    // Capture a daylight environment once for metal/water reflections. It is not
    // recreated in the render loop or used to change the earlier journey worlds.
    let palaceEnvironment = null; let pondSurfaces = null;
    const createPalaceEnvironment = () => {
      if (palaceEnvironment) return;
      palaceEnvironment = createPotalaDaylight(renderer);
      const reflective = new Set();
      potala.traverse((object) => {
        (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => {
          if (material && (material.metalness > .5 || material.transmission > .5)) reflective.add(material);
        });
      });
      reflective.forEach((material) => {
        material.envMap = palaceEnvironment.texture;
        material.envMapIntensity = material.metalness > .5 ? .85 : .45;
        material.needsUpdate = true;
      });
    };
    const mountainAtmosphere = createHimalayaEnvironment(); scene.add(mountainAtmosphere);
    const mountainWeather = createHimalayaWeather({ compact: window.innerWidth < 700 });
    const mountainWeatherAtmosphere = createHimalayaWeatherAtmosphere({ compact: window.innerWidth < 700 });
    const mountainWeatherDepth = createHimalayaWeatherDepth();
    const weatherViewport = new THREE.Vector2();
    scene.add(mountainWeather, mountainWeatherAtmosphere);
    // A camera-attached flash keeps the handoff physically coherent: the scene is not
    // cross-faded as a flat card, it is briefly overwhelmed by light from the chest.
    // The first layer retains the concentrated source, bloom and lens glint around
    // the Swastik. A second layer below it is a real exposure wash: it reaches every
    // edge of the display while the camera changes worlds, so no later chapter can
    // pop through the light before the scene has been established.
    const transitionGlowMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { intensity: { value: 0 }, time: { value: 0 }, whiteGold: { value: new THREE.Color(0xffffed) }, outerGold: { value: new THREE.Color(0xffbd5a) } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'varying vec2 vUv; uniform float intensity; uniform float time; uniform vec3 whiteGold; uniform vec3 outerGold; void main(){ vec2 p=vUv-vec2(.505,.525); p.x*=1.78; float r=length(p); float core=exp(-r*r*52.); float bloom=exp(-r*r*4.4); float glint=exp(-abs(p.y)*36.)*exp(-abs(p.x)*1.05); float breathing=.96+.04*sin(time*.9); float alpha=(core*.92+bloom*.34+glint*.18)*intensity*breathing; gl_FragColor=vec4(mix(outerGold,whiteGold,core+.35*bloom),alpha); }' });
    const transitionGlow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), transitionGlowMaterial); transitionGlow.position.z = -1.02; transitionGlow.renderOrder = 10; camera.add(transitionGlow);
    const exposureWashMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.NormalBlending, uniforms: { wash: { value: 0 }, time: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'varying vec2 vUv; uniform float wash; uniform float time; void main(){ vec2 p=(vUv-vec2(.505,.525))*vec2(1.78,1.); float r=length(p); float centre=1.-smoothstep(.18,1.48,r); float pulse=.985+.015*sin(time*.8); vec3 ember=vec3(.62,.28,.07); vec3 ivory=vec3(1.,.985,.89); vec3 colour=mix(ember,ivory,pow(clamp(wash,0.,1.),.32)); float alpha=wash*(.80+.20*centre)*pulse; gl_FragColor=vec4(colour,alpha); }' });
    const exposureWash = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), exposureWashMaterial); exposureWash.position.z = -1.01; exposureWash.renderOrder = 11; camera.add(exposureWash);
    const particlesGeo = new THREE.BufferGeometry(); const count = window.innerWidth < 700 ? 90 : 260; const particlePositions = new Float32Array(count * 3);
    // These points follow the camera in Nalanda. Keep them away from the lens:
    // the old sequence put point 209 at (0, 0, -2), producing a large centre square.
    for (let i = 0; i < count; i += 1) { particlePositions[i * 3] = ((i * 19) % 47) - 23; particlePositions[i * 3 + 1] = ((i * 7) % 20) - 3; particlePositions[i * 3 + 2] = -12 - ((i * 13) % 150); }
    particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const dustCanvas = document.createElement('canvas'); dustCanvas.width = dustCanvas.height = 32;
    const dustContext = dustCanvas.getContext('2d');
    const dustGradient = dustContext.createRadialGradient(16, 16, 0, 16, 16, 16);
    dustGradient.addColorStop(0, 'rgba(255,255,255,1)');
    dustGradient.addColorStop(.35, 'rgba(255,255,255,.45)');
    dustGradient.addColorStop(1, 'rgba(255,255,255,0)');
    dustContext.fillStyle = dustGradient; dustContext.fillRect(0, 0, 32, 32);
    const dustTexture = new THREE.CanvasTexture(dustCanvas);
    const particles = new THREE.Points(particlesGeo, new THREE.PointsMaterial({ map: dustTexture, alphaTest: .01, color: 0xf0d3a5, size: .07, transparent: true, opacity: .55, depthWrite: false })); scene.add(particles);
    const warmSky = new THREE.Color(0xc8875c); const coldSky = new THREE.Color(0x253a48); const warmLight = new THREE.Color(0xf7d499); const coldLight = new THREE.Color(0xbfd4df); const warmSun = new THREE.Color(0xffc883); const coldSun = new THREE.Color(0xf0dfbd);
    const nalandaHorizonDawn = new THREE.Color(0xb96e43); const nalandaHorizonDay = new THREE.Color(0xdca06a); const nalandaZenithDawn = new THREE.Color(0x4e4250); const nalandaZenithDay = new THREE.Color(0x697888);
    const cameraPoint = new THREE.Vector3(); const cameraTangent = new THREE.Vector3(); const look = new THREE.Vector3(); const passFocus = new THREE.Vector3(); const mountainCamera = new THREE.Vector3(); const mountainFocus = new THREE.Vector3();
    // Nalanda follows the marked camera grammar: a straight, front-facing push from A
    // to B; a vertical lift from B to C; one close 360° orbit; then a descent to a
    // different terminal architectural view for the Himalaya hand-off. Every pose stays
    // on the centre axis until the orbit begins, so this reads as an arrival rather than
    // a distant model turntable.
    const nalandaA = new THREE.Vector3(0, 9.5, 108); const nalandaB = new THREE.Vector3(0, 7.5, 74); const nalandaC = new THREE.Vector3(0, 36, 74); const nalandaD = new THREE.Vector3(0, 8.5, 63);
    const nalandaFocusA = new THREE.Vector3(0, 10.5, 4); const nalandaFocusB = new THREE.Vector3(0, 11, -2); const nalandaFocusC = new THREE.Vector3(0, 16, -7); const nalandaFocusD = new THREE.Vector3(0, 11, -4);
    const orbitCenter = new THREE.Vector3(0, 16, -7); const orbitRadius = 81; const orbitStart = Math.PI / 2;
    const nalandaExitCamera = nalandaD.clone(); const nalandaFocusExit = nalandaFocusD.clone();
    const { worldFocus, worldCamera } = archive.userData;
    const pointerTarget = new THREE.Vector2(); const pointerCurrent = new THREE.Vector2();
    let frame = 0; let current = 0; let last = performance.now(); let paused = document.hidden; let disposed = false;
    let intersecting = true; let shadowChapter = ''; let rendered = 0; let statsAt = last; let statsFrames = 0;
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect(); if (!width || !height) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, width < 700 ? 1 : 1.5)); renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = true;
      const shadowSize = width < 700 ? 1024 : 2048;
      if (sun.shadow.mapSize.x !== shadowSize) {
        sun.shadow.map?.dispose(); sun.shadow.map = null;
        sun.shadow.mapSize.set(shadowSize, shadowSize);
      }
      canvas.dataset.shadowQuality = width < 700 ? 'low' : 'high';
      potala.userData.setDesktop(width >= 700);
      mountainWeather.userData.setCompact(width < 700);
      mountainWeatherAtmosphere.userData.setCompact(width < 700);
      renderer.getDrawingBufferSize(weatherViewport);
      mountainWeatherDepth.resize(weatherViewport.x, weatherViewport.y, width < 700);
      renderer.shadowMap.needsUpdate = true;
      camera.aspect = width / height; camera.updateProjectionMatrix();
      archive.userData.resize(camera.aspect);
      inspectionRevision = -1;
    };
    const resume = () => { if (!frame && shouldRenderJourney({disposed, hidden: paused, intersecting})) { last = performance.now(); statsAt = last; statsFrames = 0; frame = requestAnimationFrame(render); } };
    const visibility = () => { paused = document.hidden; if (paused) { cancelAnimationFrame(frame); frame = 0; } else resume(); };
    const viewportObserver = new IntersectionObserver(([entry]) => {
      intersecting = entry.isIntersecting;
      // A sticky canvas can receive an obsolete offscreen entry while Chrome
      // restores a portrait scroll position. Reconcile that entry with its actual
      // visible bounds so the already-loaded map is not left permanently paused.
      if (!intersecting) {
        const bounds = canvas.getBoundingClientRect();
        intersecting = bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.top < window.innerHeight && bounds.right > 0 && bounds.left < window.innerWidth;
      }
      canvas.dataset.inViewport = String(intersecting);
      if (!intersecting) { cancelAnimationFrame(frame); frame = 0; } else resume();
    }, {threshold: 0});
    viewportObserver.observe(canvas);
    const contextLost = (event) => { event.preventDefault(); cancelAnimationFrame(frame); frame = 0; onFailure?.(); };
    const pointerMove = (event) => {
      pointerTarget.set((event.clientX / Math.max(window.innerWidth, 1) - .5) * 2, (event.clientY / Math.max(window.innerHeight, 1) - .5) * 2);
    };
    const pointerLeave = () => pointerTarget.set(0, 0);
    const pointerOut = (event) => { if (!event.relatedTarget) pointerLeave(); };
    const render = (time) => {
      if (!shouldRenderJourney({disposed, hidden: paused, intersecting})) { frame = 0; return; }
      const delta = Math.min(.05, (time - last) / 1000); last = time;
      pointerCurrent.lerp(pointerTarget, 1 - Math.exp(-delta * 3.2));
      const requested = worldRef.current?.progress;
      const target = Number.isFinite(requested) ? clamp(requested) : 0;
      if (potalaControlsRef.current.retry !== retryRevision) { retryRevision = potalaControlsRef.current.retry; potala.userData.retry(); }
      // Lenis already gives the document a cinematic, damped scroll signal. Sampling that
      // value directly keeps the semantic copy and the camera on the same frame.
      current = target;
      // Begin the scan while the Nalanda sequence is finishing, rather than revealing
      // a procedural stand-in while the real mountain is downloading.
      if (current >= .30) mountain.userData.load?.();
      const introEnd = .18; const nalandaChapterT = clamp((current - introEnd) / (.62 - introEnd));
      const pathT = current < .62 ? 0 : clamp(.31 + ((current - .62) / .38) * .66, .31, .97);
      route.getPointAt(pathT, cameraPoint); route.getTangentAt(pathT, cameraTangent); look.copy(cameraPoint).addScaledVector(cameraTangent, 7.5);
      look.y += .35 + Math.sin(pathT * Math.PI * 3) * .18;
      const nalandaReveal = 1 - smooth((current - .61) / .035);
      const passReveal = smooth((current - .62) / .07) * (1 - smooth((current - .765) / .05));
      const mapEntry = smooth((current - .80) / .035);
      passFocus.set(cameraPoint.x * .12, cameraPoint.y + 2.7, cameraPoint.z - 20);
      let nalandaFov = 34;
      const introZoom = smooth((current - .015) / .085); const lightPassage = smooth((current - .095) / .075);
      if (current < introEnd) {
        const chest = buddha.userData.chest;
        camera.position.lerpVectors(new THREE.Vector3(0, 13.2, 43), new THREE.Vector3(chest.x, chest.y, chest.z + 7.4), introZoom);
        // Frame the opening view slightly lower, leaving the head ornament clear of the header.
        // The close-up endpoint remains the exact chest / Swastik target.
        look.lerpVectors(new THREE.Vector3(0, 11.4, 0), chest, introZoom);
        nalandaFov = THREE.MathUtils.lerp(30, 19, introZoom);
      } else if (current < .62) {
        const nalandaT = nalandaChapterT;
        if (nalandaT < .07) {
          camera.position.copy(nalandaA);
          look.copy(nalandaFocusA);
          nalandaFov = 30;
        } else if (nalandaT < .27) {
          const stage = smooth((nalandaT - .07) / .20);
          camera.position.lerpVectors(nalandaA, nalandaB, stage);
          look.lerpVectors(nalandaFocusA, nalandaFocusB, stage);
          nalandaFov = THREE.MathUtils.lerp(30, 27, stage);
        } else if (nalandaT < .42) {
          const stage = smooth((nalandaT - .27) / .15);
          camera.position.lerpVectors(nalandaB, nalandaC, stage);
          look.lerpVectors(nalandaFocusB, nalandaFocusC, stage);
          nalandaFov = THREE.MathUtils.lerp(27, 29, stage);
        } else if (nalandaT < .66) {
          const stage = smooth((nalandaT - .42) / .24);
          const angle = orbitStart + stage * Math.PI * 2;
          camera.position.set(orbitCenter.x + Math.cos(angle) * orbitRadius, 34.5 + Math.sin(stage * Math.PI) * 2.2, orbitCenter.z + Math.sin(angle) * orbitRadius);
          look.copy(nalandaFocusC);
          nalandaFov = 28;
        } else if (nalandaT < .80) {
          const stage = smooth((nalandaT - .66) / .14);
          camera.position.lerpVectors(nalandaC, nalandaB, stage);
          look.lerpVectors(nalandaFocusC, nalandaFocusB, stage);
          nalandaFov = THREE.MathUtils.lerp(28, 27, stage);
        } else {
          const stage = smooth((nalandaT - .80) / .20);
          camera.position.lerpVectors(nalandaB, nalandaD, stage);
          look.lerpVectors(nalandaFocusB, nalandaFocusD, stage);
          nalandaFov = THREE.MathUtils.lerp(27, 26, stage);
        }
      } else {
        look.lerp(nalandaFocusExit, nalandaReveal * .62);
      }
      look.lerp(passFocus, passReveal * .6);
      if (current >= .62) camera.position.copy(cameraPoint);
      const handoff = smooth((current - .62) / .1);
      if (current >= .62 && current < .72) {
        camera.position.lerpVectors(nalandaExitCamera, cameraPoint, handoff);
        look.lerpVectors(nalandaFocusExit, passFocus, handoff);
      }
      // One continuous route mixes aerial, descending and walking-height shots.
      // Its final pose is also the map bridge's start, so no generic path leaks in.
      const mountainT = clamp((current - .62) / .175);
      let mountainFov = 40;
      if (current >= .62 && current < .806) {
        mountainFov = mountain.userData.sampleCamera(mountainT, mountainCamera, mountainFocus, camera.aspect);
        camera.position.copy(mountainCamera); look.copy(mountainFocus);
      }
      if (mapEntry > 0) {
        mountain.userData.sampleCamera(1, mountainCamera, mountainFocus, camera.aspect);
        camera.position.lerpVectors(mountainCamera, worldCamera, mapEntry);
        look.lerpVectors(mountainFocus, worldFocus, mapEntry);
        if (current >= .806) { camera.position.copy(worldCamera); look.copy(worldFocus); }
      }
      const palaceProgress = gatePotalaReveal(current, potala.userData.ready, time);
      const mapFrame = archive.userData.update(palaceProgress, time, camera, look);
      const inspection = potalaControlsRef.current;
      const inspectionEnabled = inspection.enabled && potala.userData.ready && mapFrame.palaceVisible;
      orbit.enabled = inspectionEnabled;
      canvas.style.touchAction = inspectionEnabled ? 'none' : 'pan-y';
      const nextPalaceUiVisible = potala.userData.ready && mapFrame.palaceVisible && palaceProgress >= .963;
      if (nextPalaceUiVisible !== palaceUiVisible) { palaceUiVisible = nextPalaceUiVisible; onPotalaVisible?.(palaceUiVisible); }
      if (inspectionEnabled) {
        if (!inspectingLastFrame || inspectionRevision !== inspection.revision) {
          samplePotalaView(camera.aspect, inspection.preset, inspectionPosition, inspectionTarget);
          inspectionRevision = inspection.revision;
          inspection.zoom = 1; inspection.yaw = 0;
        }
        if (inspection.zoom !== 1 || inspection.yaw !== 0) {
          const offset = inspectionPosition.clone().sub(inspectionTarget);
          offset.multiplyScalar(inspection.zoom).applyAxisAngle(new THREE.Vector3(0,1,0), inspection.yaw);
          offset.setLength(THREE.MathUtils.clamp(offset.length(), orbit.minDistance, orbit.maxDistance));
          inspectionPosition.copy(inspectionTarget).add(offset);
          inspection.zoom = 1; inspection.yaw = 0;
        }
        camera.position.copy(inspectionPosition); orbit.target.copy(inspectionTarget); orbit.update();
        look.copy(orbit.target);
      }
      inspectingLastFrame = inspectionEnabled;
      // Give the initial wide Buddha composition some camera-space depth. This fades
      // before the chest close-up so the existing Swastik remains fully centred.
      const cameraParallax = current < introEnd ? 1 - smooth((introZoom - .58) / .42) : 0;
      if (cameraParallax > 0) {
        camera.position.x += pointerCurrent.x * .58 * cameraParallax;
        camera.position.y -= pointerCurrent.y * .34 * cameraParallax;
        look.x += pointerCurrent.x * .12 * cameraParallax;
        look.y -= pointerCurrent.y * .07 * cameraParallax;
      }
      camera.lookAt(look);
      let fov = current < .62 ? nalandaFov : mountainFov;
      // Keep the campus and its framing trees readable in portrait. A fixed
      // desktop vertical lens otherwise turns the mobile shot into a cropped wall.
      if (current >= introEnd && current < .62 && camera.aspect < 1.1) {
        const campusFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * 1.1 / camera.aspect));
        const campusFit = 1 - smooth((current - .60) / .02);
        fov = THREE.MathUtils.lerp(fov, Math.min(75, campusFov), campusFit);
      }
      if (mapEntry > 0) fov = THREE.MathUtils.lerp(mountainFov, 39, mapEntry);
      if (current >= .806 && current < .835) fov = 39;
      if (current >= .835) fov = mapFrame.fov;
      if (Math.abs(camera.fov - fov) > .001) { camera.fov = fov; camera.updateProjectionMatrix(); }
      const cold = smooth((current - .61) / .18); const archiveT = smooth((current - .80) / .035); const archiveSky = new THREE.Color(0xffffff).lerp(new THREE.Color(0xb6c7d2), mapFrame.palaceBlend);
      scene.background.lerpColors(warmSky, coldSky, cold); scene.background.lerp(archiveSky, archiveT);
      if (current < introEnd) scene.background.set(0x07080a);
      scene.fog.color.copy(scene.background); scene.fog.density = (current < .62 ? .0042 : .004 + cold * .006 - smooth((current - .5) / .2) * .003 + archiveT * .002);
      // Portrait framing pulls back farther; keep atmospheric transmission
      // comparable instead of burying the smaller palace behind extra fog.
      if (mapFrame.palaceVisible) scene.fog.density = THREE.MathUtils.lerp(scene.fog.density, potalaFogDensity(camera.position.distanceTo(look)), mapFrame.palaceBlend);
      renderer.toneMappingExposure = THREE.MathUtils.lerp(1.13, .90, mapFrame.palaceBlend);
      if (mapFrame.palaceVisible) createPalaceEnvironment();
      scene.environment = mapFrame.palaceVisible ? palaceEnvironment?.texture : null;
      scene.environmentIntensity = .06;
      if (potala.userData.ready && !pondSurfaces) {
        pondSurfaces = [];
        potala.traverse((object) => {
          if (object.isMesh && (Array.isArray(object.material) ? object.material : [object.material]).some((material) => material?.transmission > 0)) pondSurfaces.push(object);
        });
      }
      pondSurfaces?.forEach((object) => { object.visible = potalaWaterVisible(mapFrame.palaceVisible); });
      hemi.color.lerpColors(warmLight, coldLight, cold); sun.color.lerpColors(warmSun, coldSun, cold);
      // Keep adjacent worlds mutually exclusive at the chapter boundary. Rendering both
      // even briefly exposes the Himalayan silhouettes through Nalanda's courtyard.
      buddha.visible = current < introEnd; if (buddha.userData.glow) buddha.userData.glow.visible = current < introEnd;
      buddhaKey.visible = current < introEnd && buddha.userData.ready;
      nalanda.visible = current >= introEnd && current < .62; nalandaEnvironment.visible = current >= introEnd && current < .62; nalandaAtmosphere.visible = current >= introEnd && current < .62; mountain.visible = current >= .62 && current < .806; potala.visible = mapFrame.palaceVisible && potala.userData.ready;
      if (current >= .72) potala.userData.load();
      mountainAtmosphere.visible = mountain.visible;
      const weatherActive = mountain.visible && mountain.userData.ready;
      mountainWeather.visible = weatherActive;
      mountainWeatherAtmosphere.visible = weatherActive;
      if (weatherActive) {
        mountainWeather.userData.update(camera, mountainT, delta, mountain.userData);
        mountainWeatherAtmosphere.userData.bindTerrain(mountain);
        mountainWeatherAtmosphere.userData.update(camera, mountainT, mountainWeather.userData.state, mountain.userData);
      }
      if (mountainAtmosphere.visible) {
        const weatherState = mountainWeather.userData.state;
        const weatherLight = mountainWeatherAtmosphere.userData.lighting;
        mountainAtmosphere.userData.update(camera, mountainT, weatherState.time, mountain.userData, weatherState);
        scene.fog.color.copy(weatherLight.fogColor); scene.fog.density = weatherLight.fogDensity;
      }
      if (buddha.userData.ready) {
        // The model moves separately from the camera: this creates genuine depth and
        // changing perspective, while fading out before the chest close-up.
        const modelParallax = current < introEnd ? 1 - smooth((introZoom - .74) / .26) : 0;
        buddha.rotation.y = pointerCurrent.x * .105 * modelParallax;
        buddha.rotation.x = -pointerCurrent.y * .038 * modelParallax;
        buddha.position.set(pointerCurrent.x * .34 * modelParallax, -pointerCurrent.y * .16 * modelParallax, 0);
        const chest = buddha.userData.chest;
        buddhaKey.position.set(chest.x + pointerCurrent.x * 7.5, chest.y + 4.8 - pointerCurrent.y * 4.2, chest.z + 12);
        buddhaKey.intensity = (.56 + Math.abs(pointerCurrent.x) * .12 + Math.abs(pointerCurrent.y) * .07) * modelParallax;
        // The aureole breathes and turns almost imperceptibly behind the statue, keeping
        // its light devotional rather than mechanical.
        const haloTime = time * .001;
        // Gentle layered motion keeps the existing sacred sunburst alive without turning it into a mechanical wheel.
        buddha.userData.chakra.rotation.z = haloTime * .006;
        buddha.userData.chakra.rotation.x = Math.sin(haloTime * .22) * .006;
        buddha.userData.chakra.scale.setScalar(1 + Math.sin(haloTime * .42) * .009);
        buddha.userData.auraGlow.rotation.z = haloTime * .010;
        buddha.userData.chakraGlow.rotation.z = -haloTime * .004;
        buddha.userData.auraGlow.scale.setScalar(1.10 + Math.sin(haloTime * .42) * .006);
        buddha.userData.chakraGlow.scale.setScalar(1.04 + Math.sin(haloTime * .52) * .005);
        // A restrained Dharma-wheel motion gives the circular layer a real 3D purpose.
        buddha.userData.wheelSpokes.rotation.z = haloTime * .018;
        buddha.userData.orbitingBeads.rotation.z = haloTime * .055;
        const haloPulse = Math.sin(haloTime * .66) * .055;
        buddha.userData.aureoleMaterial.emissiveIntensity = .48 + haloPulse;
        buddha.userData.innerAureoleMaterial.emissiveIntensity = .42 - haloPulse * .45;
        buddha.userData.ringMaterial.emissiveIntensity = .58 + haloPulse * .85;
        buddha.userData.innerRingMaterial.emissiveIntensity = .32 + haloPulse * .5;
        buddha.userData.spokeMaterial.opacity = .18 + haloPulse * .45;
        buddha.userData.beadMaterial.emissiveIntensity = .62 + haloPulse * .8;
        buddha.userData.chakraGlowMaterial.uniforms.time.value = haloTime;
        buddha.userData.chakraGlowMaterial.uniforms.opacity.value = .56 + haloPulse * .42;
        buddha.userData.auraGlowMaterial.uniforms.time.value = haloTime;
        buddha.userData.auraGlowMaterial.uniforms.opacity.value = .48 + haloPulse * .34;
        buddha.userData.chakraParticles.rotation.z = -haloTime * .018;
        buddha.userData.chakraParticles.rotation.x = Math.sin(haloTime * .23) * .025;
        buddha.userData.chakraParticleMaterial.opacity = .76 + haloPulse * .28;
        buddha.userData.haloLight.intensity = .88 + haloPulse * .55;
        buddha.userData.auraLight.intensity = .12 + haloPulse * .20;
        // A quiet ember makes the sacred symbol legible from the first frame. On the
        // scroll-in it becomes a stronger radiance whose rays open into Nalanda.
        const rayScale = 1 + lightPassage * .75;
        buddha.userData.glow.scale.setScalar(rayScale);
        // Keep the camera-space core subordinate to the local chest illumination so it
        // cannot turn into an off-centre white hotspot at the closest camera pose.
        buddha.userData.glowMaterial.uniforms.opacity.value = .34 + lightPassage * .55;
        buddha.userData.rayMaterials.forEach((material) => { material.uniforms.opacity.value = lightPassage * .9; });
        const chestPulse = .96 + Math.sin(haloTime * 1.1) * .04;
        // Before scrolling there is only a faint warm reflection on the chest. It blooms
        // progressively as the camera arrives, rather than switching on like an icon.
        buddha.userData.swastikAuraMaterial.opacity = (.34 + lightPassage * .58) * chestPulse;
        buddha.userData.swastikAura.scale.setScalar(1.45 + lightPassage * .72);
        buddha.userData.chestLight.intensity = .58 + lightPassage * 2.45;
        buddha.userData.chestAuraLight.intensity = (.32 + lightPassage * 2.28) * chestPulse;
      }
      // A brief warm-white overexposure is the final consequence of the growing chest
      // light. This makes the passage into Nalanda feel like a camera responding to a
      // real bright source, not a graphic cut.
      const flashRise = smooth((current - .11) / .04);
      const flashRelease = 1 - smooth((current - .19) / .035);
      // Conceal the world swap, then clear the lens before the foreground ridge
      // fills the opening shot instead of bleaching its snow and rock detail.
      const mountainEntryLight = smooth((current - .610) / .010) * (1 - smooth((current - .620) / .006));
      const exposure = Math.max(flashRise * flashRelease, mapFrame.exposure, mountainEntryLight);
      transitionGlowMaterial.uniforms.intensity.value = Math.pow(exposure, .82);
      transitionGlowMaterial.uniforms.time.value = time * .001;
      exposureWashMaterial.uniforms.wash.value = Math.pow(exposure, .72);
      exposureWashMaterial.uniforms.time.value = time * .001;
      // Canvas cannot cover the semantic HTML layer (copy, navigation and progress
      // rail). Mirror the exposure there so the viewer experiences one whole-display
      // flash instead of seeing text or a header float above the world swap.
      document.documentElement.style.setProperty('--journey-exposure', String(Math.pow(exposure, .72)));
      // Do not show a flat procedural ring once Blender's layered environment is ready;
      // it remains a resilience fallback for failed or delayed asset loads.
      nalandaAtmosphere.userData.fallback?.forEach((object) => { object.visible = !nalandaEnvironment.userData.ready; });
      nalandaAtmosphere.userData.sky.position.copy(camera.position);
      // Let the daylight open as the camera gains height. It is a restrained lighting
      // change, but it gives the orbit a different emotional register from the arrival.
      const nalandaLightT = smooth((nalandaChapterT - .22) / .55);
      if (current < .62) {
        sun.position.set(-38 + nalandaLightT * 14, 33 + nalandaLightT * 25, 28 - nalandaLightT * 12);
        sun.intensity = 3.15 + nalandaLightT * .75;
        hemi.color.set(0xd4dfc7); hemi.intensity = .86 + nalandaLightT * .22;
        const skyUniforms = nalandaAtmosphere.userData.sky.material.uniforms;
        skyUniforms.horizon.value.lerpColors(nalandaHorizonDawn, nalandaHorizonDay, nalandaLightT);
        skyUniforms.zenith.value.lerpColors(nalandaZenithDawn, nalandaZenithDay, nalandaLightT);
        const backdrop = nalandaAtmosphere.userData.backdrop;
        backdrop.position.x = camera.position.x * .035;
        backdrop.material.opacity = .76 + nalandaLightT * .12;
        // Keep the woodland body opaque. A globally translucent forest revealed
        // the terrain/sky boundary underneath as a straight pale horizontal band.
        // The shader alone feathers the top and the roots below the ground plane.
        nalandaAtmosphere.userData.woodlandWrap.material.opacity = 1;
        sun.target.position.set(0, 12, -8); hemi.groundColor.set(0x4a4932); rim.intensity = .88;
      } else if (current < .806) {
        const weatherLight = mountainWeatherAtmosphere.userData.lighting;
        sun.position.copy(mountain.userData.center).add(weatherLight.sunOffset);
        sun.target.position.copy(mountain.userData.center); sun.color.copy(weatherLight.sunColor); sun.intensity = weatherLight.sunIntensity;
        hemi.color.copy(weatherLight.skyColor); hemi.groundColor.copy(weatherLight.groundColor); hemi.intensity = weatherLight.skyIntensity;
        rim.intensity = weatherLight.rimIntensity;
      } else if (mapFrame.palaceVisible) {
        sun.position.set(-40, 85, -25); sun.target.position.set(3.5, 18, -102);
        sun.color.set(0xfff3df); sun.intensity = 3.1;
        hemi.color.set(0xd3e0e7); hemi.intensity = .70; hemi.groundColor.set(0x75654c); rim.intensity = .25;
      } else { sun.target.position.set(0, 12, -8); sun.intensity = 3.3; hemi.intensity = 1.05; hemi.groundColor.set(0x231812); rim.intensity = .88; }
      particles.rotation.y = time * .000012;
      particles.visible = current < .62 || (current >= .806 && !mapFrame.palaceVisible);
      if (current < .62) {
        // Keep dust in camera space so it catches the light in front of the lens rather
        // than behaving like a distant decorative field.
        particles.position.copy(camera.position); particles.quaternion.copy(camera.quaternion);
        particles.material.opacity = .18;
      } else {
        particles.quaternion.identity(); particles.position.set(0, 0, cameraPoint.z * .035);
        particles.material.opacity = .35 + cold * .22;
      }
      canvas.style.opacity = '1';
      const chapter = mapFrame.palaceVisible ? 'potala' : current < .62 ? 'nalanda' : current < .806 ? 'mountain' : 'map';
      renderer.shadowMap.autoUpdate = chapter !== 'potala';
      if (chapter !== shadowChapter) {
        const extent = chapter === 'potala' ? 36 : 95;
        sun.shadow.camera.left = -extent; sun.shadow.camera.right = extent;
        sun.shadow.camera.top = extent; sun.shadow.camera.bottom = -extent;
        sun.shadow.camera.updateProjectionMatrix();
        renderer.shadowMap.needsUpdate = true; shadowChapter = chapter;
      }
      const weatherDepth = mountainWeatherDepth.render(renderer, camera, mountain, weatherActive);
      mountainWeatherAtmosphere.userData.setDepth(weatherDepth, weatherViewport.x, weatherViewport.y, camera.near, camera.far);
      renderer.render(scene, camera); frame = requestAnimationFrame(render);
      rendered += 1; statsFrames += 1;
      canvas.dataset.renderCount = String(rendered);
      canvas.dataset.shadowEnabled = String(renderer.shadowMap.enabled);
      canvas.dataset.palaceReady = String(potala.userData.ready);
      canvas.dataset.palaceVisible = String(potala.visible);
      canvas.dataset.inspecting = String(inspectionEnabled);
      canvas.dataset.pondVisibleCount = String(pondSurfaces?.filter(object => object.visible).length ?? 0);
      canvas.dataset.weatherActive = String(weatherActive);
      if (time - statsAt >= 1000) {
        canvas.dataset.weatherTime = mountainWeather.userData.state.time.toFixed(3);
        canvas.dataset.weatherGust = mountainWeather.userData.state.gust.toFixed(3);
        canvas.dataset.weatherWind = mountainWeather.userData.state.wind.toArray().map(value => value.toFixed(3)).join(',');
        canvas.dataset.weatherQuality = window.innerWidth < 700 ? 'low' : 'high';
        canvas.dataset.fps = (statsFrames * 1000 / (time - statsAt)).toFixed(1);
        canvas.dataset.drawCalls = String(renderer.info.render.calls);
        canvas.dataset.weatherDepthDrawCalls = String(mountainWeatherDepth.debugStats.terrainDrawCalls);
        canvas.dataset.totalDrawCalls = String(renderer.info.render.calls + mountainWeatherDepth.debugStats.terrainDrawCalls);
        canvas.dataset.triangles = String(renderer.info.render.triangles);
        canvas.dataset.exposure = renderer.toneMappingExposure.toFixed(2);
        canvas.dataset.fogDensity = scene.fog.density.toFixed(5);
        canvas.dataset.palaceTargetDistance = camera.position.distanceTo(look).toFixed(4);
        canvas.dataset.foregroundFogFactor = (1 - Math.exp(-Math.pow(scene.fog.density * camera.position.distanceTo(look), 2))).toFixed(5);
        statsAt = time; statsFrames = 0;
      }
    };
    resize(); render(performance.now()); window.addEventListener('resize', resize); document.addEventListener('visibilitychange', visibility); canvas.addEventListener('webglcontextlost', contextLost, false);
    // Window-level Pointer Events keep the interaction alive above HTML copy and work
    // for touch devices too. Releasing a touch, leaving the document, or losing focus
    // gently returns the composition to rest through the eased pointerCurrent value.
    window.addEventListener('pointermove', pointerMove, { passive: true }); window.addEventListener('pointerdown', pointerMove, { passive: true }); window.addEventListener('pointerup', pointerLeave, { passive: true }); window.addEventListener('pointercancel', pointerLeave, { passive: true }); window.addEventListener('blur', pointerLeave); document.addEventListener('pointerout', pointerOut);
    return () => {
      potala.userData.cancel();
      archive.userData.cancel();
      mountainWeatherDepth.dispose();
      mountainWeatherAtmosphere.userData.dispose();
      mountainWeather.userData.dispose();
      mountainAtmosphere.userData.dispose();
      particles.material.dispose(); dustTexture.dispose();
      viewportObserver.disconnect(); orbit.removeEventListener('change', saveInspectionPose); orbit.dispose(); canvas.style.touchAction = previousTouchAction; canvas.removeEventListener('keydown', inspectKeys); palaceEnvironment?.dispose();
      disposed = true; document.documentElement.style.removeProperty('--journey-exposure'); buddha.userData.cancelled = true; nalanda.userData.cancelled = true; nalandaEnvironment.userData.cancelled = true; mountain.userData.cancelled = true; cancelAnimationFrame(frame); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', visibility); canvas.removeEventListener('webglcontextlost', contextLost); window.removeEventListener('pointermove', pointerMove); window.removeEventListener('pointerdown', pointerMove); window.removeEventListener('pointerup', pointerLeave); window.removeEventListener('pointercancel', pointerLeave); window.removeEventListener('blur', pointerLeave); document.removeEventListener('pointerout', pointerOut); particlesGeo.dispose(); transitionGlow.geometry.dispose(); transitionGlowMaterial.dispose(); exposureWash.geometry.dispose(); exposureWashMaterial.dispose(); scene.remove(buddhaKey); if (buddha.userData.glow) { camera.remove(buddha.userData.glow); disposeObject(buddha.userData.glow); } disposeObject(buddha); disposeObject(nalanda); disposeObject(nalandaEnvironment); disposeObject(nalandaAtmosphere); disposeObject(mountain); disposeObject(potala); disposeObject(archive);
      // Strict Mode can reuse this GL context; clear unpack flags before its next renderer.
      renderer.resetState(); renderer.dispose();
    };
  }, [onFailure, onPotalaState, onPotalaVisible, potalaControlsRef, reduceMotion, worldRef]);
  return <canvas className="journey-canvas" ref={canvasRef} aria-hidden={!inspecting} role={inspecting ? 'img' : undefined} tabIndex={inspecting ? 0 : -1} aria-label={inspecting ? 'Interactive Potala Palace. Drag to orbit; use arrow keys to rotate and plus or minus to zoom. Escape returns to the journey.' : undefined} />;
}
