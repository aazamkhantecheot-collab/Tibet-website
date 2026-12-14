import * as THREE from 'three';

// Counts are allocated once. Compact mode changes the draw count, not buffers.
// Volumes and flake sizes are in the Everest scene's world units (radius ~64).
const SNOW_LAYERS = [
  { name: 'near', count: 160, compactCount: 48, volume: [26, 20, 26], shell: [0, 12], size: [.018, .054], opacity: .70 },
  { name: 'mid', count: 1100, compactCount: 360, volume: [112, 82, 112], shell: [9, 52], size: [.028, .070], opacity: .56 },
  { name: 'far', count: 1600, compactCount: 532, volume: [260, 170, 260], shell: [43, 120], size: [.0385, .105], opacity: .34 },
];
const WIND_DIRECTION = new THREE.Vector3(1, 0, -.22).normalize();
const WIND_CROSS = new THREE.Vector3(.22, 0, 1).normalize();

// A cubed raised sine produces a long lull and a rounded, shorter gust crest.
// Its finite Fourier expansion gives us an exact integral for every frame rate.
function gustPulse(time, frequency, phase) {
  return Math.pow((1 + Math.sin(time * frequency + phase)) * .5, 3);
}

function gustPulseIntegral(time, frequency, phase) {
  const angle = time * frequency + phase;
  return (5 / 16) * time
    + (15 / (32 * frequency)) * (Math.cos(phase) - Math.cos(angle))
    - (3 / (32 * frequency)) * (Math.sin(2 * angle) - Math.sin(2 * phase))
    + (1 / (96 * frequency)) * (Math.cos(3 * angle) - Math.cos(3 * phase));
}

const SNOW_VERTEX = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform float uWorldScale;
  uniform vec3 uWind;
  uniform vec3 uWindTravel;
  uniform vec3 uCameraPosition;
  uniform vec3 uVolume;
  uniform vec2 uShell;
  uniform vec2 uSize;
  uniform float uIntensity;
  uniform float uGust;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  varying float vStreak;

  void main() {
    float seed = aSeed.w;
    float fallSpeed = mix(.52, 1.02, fract(seed * 13.71));
    float windResponse = mix(.88, 1.12, fract(seed * 7.93));
    vec3 trajectory = aSeed.xyz * uVolume + uWindTravel * windResponse;
    trajectory.y -= uTime * fallSpeed * uWorldScale;
    // Small, bounded eddies change individual flakes without a second wind field.
    trajectory.x += (sin(uTime * .95 + seed * 61.0) * .20
      + sin(uTime * 1.73 + seed * 19.0) * .07) * uWorldScale;
    trajectory.z += (cos(uTime * .73 + seed * 47.0) * .16
      + sin(uTime * 1.31 + seed * 37.0) * .06) * uWorldScale;

    // Camera movement changes only which periodic copy is used. Between recycles
    // a flake's world trajectory is independent of the camera and scroll value.
    vec3 halfVolume = uVolume * .5;
    vec3 relative = mod(trajectory - uCameraPosition + halfVolume, uVolume) - halfVolume;
    vec3 worldCenter = uCameraPosition + relative;
    vec4 viewCenter = viewMatrix * vec4(worldCenter, 1.0);
    float distanceToCamera = length(relative);
    vec3 boundary = abs(relative) / halfVolume;
    float edge = max(boundary.x, max(boundary.y, boundary.z));
    float fade = 1.0 - smoothstep(.76, .995, edge);
    fade *= 1.0 - smoothstep(uShell.y * .72, uShell.y, distanceToCamera);
    fade *= smoothstep(uShell.x, max(uShell.x + 3.0 * uWorldScale, 3.0 * uWorldScale), distanceToCamera);
    // Remove near-lens flashes, including quads crossing the camera plane.
    fade *= smoothstep(1.1 * uWorldScale, 2.7 * uWorldScale, distanceToCamera);
    fade *= smoothstep(.45 * uWorldScale, 1.7 * uWorldScale, -viewCenter.z);

    vec3 worldVelocity = uWind * windResponse;
    worldVelocity.y -= fallSpeed * uWorldScale;
    vec2 screenVelocity = (viewMatrix * vec4(worldVelocity, 0.0)).xy;
    vec2 driftAxis = screenVelocity / max(length(screenVelocity), .001);
    // A fixed fallback is safe when looking almost directly along the wind.
    driftAxis = normalize(driftAxis + vec2(.0001, -.0001));
    vec2 crossAxis = vec2(-driftAxis.y, driftAxis.x);
    float width = mix(uSize.x, uSize.y, pow(fract(seed * 19.37), 1.5));
    // The rare near flakes stay small even when close to the lens.
    width = min(width, max(-viewCenter.z, .01) * .0025);
    float streak = step(.84, fract(seed * 31.73));
    float lengthRatio = mix(mix(.9, 1.65, fract(seed * 11.17)), 2.5 + uGust * 1.3, streak);
    float flakeAngle = sin(uTime * .26 + seed * 17.0) * .3 * (1.0 - streak);
    vec2 flakeAxis = driftAxis * cos(flakeAngle) + crossAxis * sin(flakeAngle);
    vec2 flakeCross = vec2(-flakeAxis.y, flakeAxis.x);
    viewCenter.xy += flakeCross * position.x * width + flakeAxis * position.y * width * lengthRatio;

    vUv = uv;
    vSeed = seed;
    vStreak = streak;
    vAlpha = fade * uOpacity * uIntensity * mix(.48, 1.0, fract(seed * 23.41))
      * mix(.88, 1.14, uGust);
    gl_Position = projectionMatrix * viewCenter;
  }
`;

const SNOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  varying float vStreak;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float angle = atan(p.y, p.x);
    float irregularEdge = 1.0 + .13 * sin(angle * 5.0 + vSeed * 37.0)
      + .09 * sin(angle * 3.0 - vSeed * 29.0);
    // A matte, irregular fleck with a soft edge rather than a glowing disc.
    float flake = 1.0 - smoothstep(.57, .98, length(p) * irregularEdge);
    float streak = (1.0 - smoothstep(.18, .95, abs(p.x)))
      * (1.0 - smoothstep(.44, 1.0, abs(p.y)));
    float alpha = mix(flake, streak, vStreak) * vAlpha;
    if (alpha < .003) discard;
    gl_FragColor = vec4(uColor * mix(.84, 1.0, vSeed), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// A stable setup-time generator keeps the same field on resize and remount.
function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function createSnowGeometry(count, seed) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  const random = seededRandom(seed);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = random();
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;
  return geometry;
}

/**
 * Scene-owned snow and shared wind. The group starts hidden; its owner controls
 * chapter visibility and calls update only while the Himalaya chapter is active.
 * update(camera, progress, deltaSeconds, boundsInfo) never changes the camera.
 * Weather time advances independently of progress, including reverse scrolling.
 */
export function createHimalayaWeather({ compact = false } = {}) {
  const group = new THREE.Group();
  group.name = 'Himalaya wind and snow';
  group.visible = false;
  const state = {
    time: 0, wind: new THREE.Vector3(), windTravel: new THREE.Vector3(), gust: 0, intensity: .76,
  };
  group.userData.state = state;

  const cameraPosition = new THREE.Vector3();
  const windTravel = state.windTravel;
  let disposed = false;
  let worldScale = 1;
  const layers = SNOW_LAYERS.map((definition, index) => {
    const uniforms = {
      uTime: { value: 0 },
      uWorldScale: { value: 1 },
      uWind: { value: state.wind },
      uWindTravel: { value: windTravel },
      uCameraPosition: { value: cameraPosition },
      uVolume: { value: new THREE.Vector3(...definition.volume) },
      uShell: { value: new THREE.Vector2(...definition.shell) },
      uSize: { value: new THREE.Vector2(...definition.size) },
      uIntensity: { value: state.intensity },
      uGust: { value: 0 },
      uOpacity: { value: definition.opacity },
      uColor: { value: new THREE.Color('#dce4e9') },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SNOW_VERTEX,
      fragmentShader: SNOW_FRAGMENT,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      fog: false,
      toneMapped: true,
    });
    const geometry = createSnowGeometry(definition.count, 0x4817 + index * 971);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `Himalaya ${definition.name} snow`;
    mesh.frustumCulled = false; // Vertex shader positions are already world-space.
    mesh.renderOrder = 3 - index; // Far, mid, near; underneath the entry exposure.
    mesh.userData.desktopCount = definition.count;
    mesh.userData.compactCount = definition.compactCount;
    group.add(mesh);
    return { definition, geometry, material, uniforms };
  });

  function updateWind() {
    const time = state.time;
    // Two unequal smooth gust envelopes avoid a uniform repeating wind cycle.
    const broadGust = gustPulse(time, .44, -.9);
    const shortGust = gustPulse(time, .73, 1.3);
    state.gust = broadGust * .75 + shortGust * .25;
    const speed = 1.5 + broadGust * 2.4 + shortGust * .8;
    const crossWind = .16 * Math.sin(time * .67 + .8) + .08 * Math.sin(time * 1.13 + .4);
    state.wind.copy(WIND_DIRECTION).multiplyScalar(speed)
      .addScaledVector(WIND_CROSS, crossWind).multiplyScalar(worldScale);
    const travel = 1.5 * time + 2.4 * gustPulseIntegral(time, .44, -.9)
      + .8 * gustPulseIntegral(time, .73, 1.3);
    const crossTravel = (.16 / .67) * (Math.cos(.8) - Math.cos(time * .67 + .8))
      + (.08 / 1.13) * (Math.cos(.4) - Math.cos(time * 1.13 + .4));
    windTravel.copy(WIND_DIRECTION).multiplyScalar(travel)
      .addScaledVector(WIND_CROSS, crossTravel).multiplyScalar(worldScale);
  }

  group.userData.update = (camera, progress = 0, delta = 0, boundsInfo = {}) => {
    if (disposed) return;
    const dt = Number.isFinite(delta) ? THREE.MathUtils.clamp(delta, 0, .05) : 0;
    state.time += dt;
    const progressValue = Number.isFinite(progress) ? THREE.MathUtils.clamp(progress, 0, 1) : 0;
    state.intensity = .76 + .10 * THREE.MathUtils.smoothstep(progressValue, .08, .58)
      + .14 * THREE.MathUtils.smoothstep(progressValue, .68, 1);
    const radius = boundsInfo?.radius;
    worldScale = Number.isFinite(radius) ? THREE.MathUtils.clamp(radius / 64, .25, 4) : 1;
    updateWind();
    if (camera?.isCamera) camera.getWorldPosition(cameraPosition);
    layers.forEach(({ definition, uniforms }) => {
      uniforms.uTime.value = state.time;
      uniforms.uWorldScale.value = worldScale;
      uniforms.uGust.value = state.gust;
      uniforms.uIntensity.value = state.intensity;
      uniforms.uVolume.value.set(...definition.volume).multiplyScalar(worldScale);
      uniforms.uShell.value.set(...definition.shell).multiplyScalar(worldScale);
      uniforms.uSize.value.set(...definition.size).multiplyScalar(worldScale);
    });
  };
  group.userData.setCompact = (nextCompact) => {
    if (disposed) return;
    layers.forEach(({ definition, geometry }) => {
      geometry.instanceCount = nextCompact ? definition.compactCount : definition.count;
    });
  };
  group.userData.dispose = () => {
    if (disposed) return;
    disposed = true;
    group.visible = false;
    layers.forEach(({ geometry, material }) => {
      geometry.dispose();
      material.dispose();
    });
  };

  updateWind();
  group.userData.setCompact(compact);
  return group;
}
