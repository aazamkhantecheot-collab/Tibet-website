import * as THREE from 'three';

const DEFAULT_CENTER = new THREE.Vector3(0, 28, -101);
const SUN_OFFSET = new THREE.Vector3(-95, 65, 45);
const SKY_VERTEX = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = `
  uniform float uTime;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uLowerSky;
  uniform vec3 uSunTint;
  uniform vec3 uSunDirection;
  uniform vec3 uCloudLight;
  uniform vec3 uCloudShade;
  uniform vec2 uWindFlow;
  uniform float uWeatherIntensity;
  varying vec3 vDirection;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise21(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), f.x),
      mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + vec2(1.0)), f.x), f.y);
  }
  void main() {
    vec3 direction = normalize(vDirection);
    float elevation = direction.y;
    vec3 sky = mix(uHorizon, uZenith, smoothstep(-0.025, 0.72, elevation));
    sky = mix(uLowerSky, sky, smoothstep(-0.32, 0.035, elevation));

    // Diffuse light through overcast cloud, aligned with the chapter's sun rig.
    float sunFacing = max(dot(direction, uSunDirection), 0.0);
    float sunHaze = pow(sunFacing, 4.0) * 0.10;
    sky = mix(sky, uSunTint, sunHaze);

    // Two soft overcast ceilings move at different apparent depths in one pass.
    // Both advect with the exact shared world-wind integral, never scroll time.
    vec2 projected = direction.xz / (max(elevation, -0.02) + 0.40);
    vec2 flow = uWindFlow * 0.014;
    vec2 upperUV = projected * 1.55 - flow * 0.43;
    float upperCloud = noise21(upperUV) * 0.64
      + noise21(upperUV * 2.06 + 7.3) * 0.36;
    float ceiling = smoothstep(0.22, 0.77, upperCloud);
    float horizonMask = smoothstep(-0.14, 0.12, elevation);
    vec3 ceilingColor = mix(uCloudShade, uCloudLight, ceiling * 0.8 + 0.2);
    sky = mix(sky, ceilingColor, horizonMask * (0.67 + uWeatherIntensity * 0.08));

    vec2 lowerUV = projected * vec2(3.2, 4.8) - flow;
    float lowerCloud = noise21(lowerUV + 17.0) * 0.65
      + noise21(lowerUV * 2.16 - flow * 0.37 - 4.7) * 0.35;
    float veil = smoothstep(0.36, 0.79, lowerCloud);
    vec3 lowerColor = mix(uCloudShade * 0.94, uCloudLight * 0.98,
      smoothstep(0.28, 0.70, lowerCloud));
    sky = mix(sky, lowerColor, veil * horizonMask * 0.36);

    float fineCloud = noise21(projected * vec2(8.0, 14.0) - flow * 1.9 + 43.0);
    float softWisps = smoothstep(0.48, 0.83, fineCloud) * veil;
    sky = mix(sky, uCloudLight, softWisps * horizonMask * 0.10);
    // The low horizon remains hazed, with no hard cloud-plane edge.
    sky = mix(sky, uHorizon, (1.0 - smoothstep(0.0, 0.18, elevation)) * 0.20);

    gl_FragColor = vec4(sky, 1.0);
    #include <colorspace_fragment>
  }
`;

const RIDGE_VERTEX = `
  varying float vHeight;
  void main() {
    vHeight = position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIDGE_FRAGMENT = `
  uniform vec3 uRidgeColor;
  uniform vec3 uHazeColor;
  uniform float uOpacity;
  varying float vHeight;
  void main() {
    // Valleys dissolve into pale atmospheric haze rather than a hard ground rim.
    float height = smoothstep(-0.18, 0.55, vHeight);
    vec3 color = mix(uHazeColor, uRidgeColor, height * 0.32);
    gl_FragColor = vec4(color, uOpacity);
    #include <colorspace_fragment>
  }
`;

function makeRidgeGeometry(layer) {
  const segments = 240;
  const positions = new Float32Array((segments + 1) * 6);
  const indices = [];
  const phase = layer * 2.13;
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    // A continuous, irregular horizon; no isolated procedural foreground peaks.
    const broad = Math.sin(angle * 5 + phase) * 0.085 + Math.sin(angle * 9 - phase) * 0.06;
    const crags = Math.abs(Math.sin(angle * 19 + phase)) * 0.062
      + Math.sin(angle * 37 - phase * 0.7) * 0.027
      + Math.sin(angle * 61 + phase) * 0.012;
    const height = 0.24 + broad + crags + layer * 0.035;
    const radius = 2.75 + layer * 0.72;
    const offset = i * 6;
    positions.set([Math.cos(angle) * radius, -0.8, Math.sin(angle) * radius], offset);
    positions.set([Math.cos(angle) * radius, height, Math.sin(angle) * radius], offset + 3);
    if (i < segments) {
      const vertex = i * 2;
      indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Lightweight atmosphere around the supplied Everest model. The returned group
 * is scene-owned: toggle its visibility with the Himalaya chapter. It does not
 * change the scene background, global fog, renderer, or existing light rig.
 *
 * update(camera, progress, time, boundsInfo, weatherState?) accepts a world-space
 * center Vector3, radius (number), and base (world-space y, optional). The optional
 * shared weather state supplies monotonic time and world wind. Progress is 0–1.
 */
export function createHimalayaEnvironment() {
  const group = new THREE.Group();
  group.name = 'Himalaya atmospheric environment';

  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: new THREE.Color('#7f8995') },
      uHorizon: { value: new THREE.Color('#bec5cd') },
      uLowerSky: { value: new THREE.Color('#a5adb7') },
      uSunTint: { value: new THREE.Color('#d8dde3') },
      uSunDirection: { value: SUN_OFFSET.clone().normalize() },
      uCloudLight: { value: new THREE.Color('#c6cdd4') },
      uCloudShade: { value: new THREE.Color('#7e8997') },
      uWindFlow: { value: new THREE.Vector2() },
      uWeatherIntensity: { value: 0.8 },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMaterial);
  sky.name = 'High altitude sky and cirrus';
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  group.add(sky);

  const ridges = new THREE.Group();
  ridges.name = 'Distant atmospheric ridge horizons';
  const ridgeColors = ['#94a6b3', '#a5b6c2', '#b6c4ce'];
  for (let layer = 2; layer >= 0; layer -= 1) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uRidgeColor: { value: new THREE.Color(ridgeColors[layer]) },
        uHazeColor: { value: new THREE.Color('#bfccd5') },
        uOpacity: { value: 1 },
      },
      vertexShader: RIDGE_VERTEX,
      fragmentShader: RIDGE_FRAGMENT,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const ridge = new THREE.Mesh(makeRidgeGeometry(layer), material);
    ridge.name = `Distant ridge layer ${layer + 1}`;
    ridges.add(ridge);
  }
  group.add(ridges);

  const center = DEFAULT_CENTER.clone();
  let disposed = false;
  let previousTime = null;
  group.userData.update = (camera, progress = 0, time = 0, boundsInfo = {}, weatherState) => {
    if (disposed || !camera) return;
    const sourceCenter = boundsInfo.center;
    if (sourceCenter?.isVector3) center.copy(sourceCenter);
    else if (Array.isArray(sourceCenter)) center.fromArray(sourceCenter);
    else if (sourceCenter && Number.isFinite(sourceCenter.x)) center.set(sourceCenter.x, sourceCenter.y, sourceCenter.z);
    else center.copy(DEFAULT_CENTER);

    const radius = Number.isFinite(boundsInfo.radius) ? Math.max(8, boundsInfo.radius) : 64;
    const base = Number.isFinite(boundsInfo.base) ? boundsInfo.base : center.y - radius * 0.42;
    ridges.position.set(center.x, base, center.z);
    ridges.scale.setScalar(radius);
    // Near the summit, silhouette cards read as flat walls. Let that far
    // horizon dissolve into the sky before the close orbits expose it.
    const highAltitude = THREE.MathUtils.smoothstep(camera.position.y, base + radius * .32, base + radius * .44);
    ridges.children.forEach((ridge) => { ridge.material.uniforms.uOpacity.value = 1 - highAltitude; });
    ridges.visible = highAltitude < .999;
    sky.position.copy(camera.position);
    // Stay inside the existing camera frustum, including tighter mobile cameras.
    sky.scale.setScalar(Math.max(1, Math.min(480, camera.far * 0.87)));
    const sourceTime = Number.isFinite(weatherState?.time) ? weatherState.time : time;
    const nextTime = Number.isFinite(sourceTime) ? Math.max(skyMaterial.uniforms.uTime.value, sourceTime) : skyMaterial.uniforms.uTime.value;
    const delta = previousTime === null ? 0 : THREE.MathUtils.clamp(nextTime - previousTime, 0, 0.1);
    previousTime = nextTime;
    skyMaterial.uniforms.uTime.value = nextTime;
    const wind = weatherState?.wind;
    const windTravel = weatherState?.windTravel;
    const flow = skyMaterial.uniforms.uWindFlow.value;
    if (Number.isFinite(windTravel?.x) && Number.isFinite(windTravel?.z)) {
      flow.set(windTravel.x, windTravel.z);
    } else {
      flow.x += (Number.isFinite(wind?.x) ? wind.x : 1.2) * delta;
      flow.y += (Number.isFinite(wind?.z) ? wind.z : -0.264) * delta;
    }
    skyMaterial.uniforms.uWeatherIntensity.value = THREE.MathUtils.clamp(
      Number.isFinite(weatherState?.intensity) ? weatherState.intensity : 0.8, 0, 1,
    );
  };
  group.userData.dispose = () => {
    if (disposed) return;
    disposed = true;
    group.traverse((object) => {
      object.geometry?.dispose();
      if (object.material) object.material.dispose();
    });
  };
  group.userData.sunDirection = skyMaterial.uniforms.uSunDirection.value.clone();
  group.userData.update(null);
  return group;
}
