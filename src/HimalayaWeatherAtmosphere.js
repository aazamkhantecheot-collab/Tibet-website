import * as THREE from 'three';

const MAX_PUFFS = 54;
const COMPACT_PUFFS = 30;
const DEFAULT_CENTER = new THREE.Vector3(0, 28, -101);
const DEFAULT_WIND = new THREE.Vector3(1.2, 0, -0.264);
const SUN_OFFSET = new THREE.Vector3(-95, 65, 45);

// World positions on the supplied scan. Most emitters now occupy the approach,
// valleys and both sides of the orbit; summit spindrift is a supporting layer.
const EMITTERS = [
  [11.956, 43.10, -117.7416],
  [17.391, 40.57, -93.635],
];
const SLOPES = [
  [-32, 29, -85], [-20, 31, -81], [-12, 30, -94], [-5, 34, -103],
  [0, 35, -111], [8, 35, -101], [19, 34, -107], [28, 32, -119],
  [19, 35, -130], [8, 33, -133], [-4, 31, -124], [2, 34, -118],
  [15, 33, -84], [28, 30, -91], [-22, 29, -114], [37, 27, -105],
];
const HEIGHT_RESOLUTION = 96;

const NOISE = `
  float hwHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float hwNoise(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    // Quintic interpolation keeps slope and curvature continuous at cell joins.
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hwHash(cell), hwHash(cell + vec2(1.0, 0.0)), f.x),
      mix(hwHash(cell + vec2(0.0, 1.0)), hwHash(cell + vec2(1.0)), f.x), f.y);
  }
  vec2 hwCurveFlow(vec2 p) {
    // Broad, smoothly varying bends remove the straight value-grid character.
    // This warp travels with the powder field rather than changing with time.
    vec2 bend = vec2(hwNoise(p * 0.37 + vec2(3.7, 8.1)),
      hwNoise(p * 0.37 + vec2(-6.2, 1.4))) - 0.5;
    return p + bend * 0.68;
  }
`;

const MIST_VERTEX = `
  attribute vec3 aAnchor;
  attribute vec4 aShape;
  attribute vec4 aPhase;
  attribute vec3 aVariation;
  uniform float uTime;
  uniform float uGust;
  uniform vec3 uWind;
  uniform vec3 uWindTravel;
  uniform vec3 uCenter;
  uniform float uScale;
  uniform sampler2D uTerrainHeight;
  uniform vec4 uTerrainBounds;
  uniform float uHasTerrain;
  varying vec2 vMistUv;
  varying vec3 vMistWorld;
  varying vec2 vMistHeightUV;
  varying float vMistViewDepth;
  varying float vMistOpacity;
  varying float vMistSeed;

  float terrainHeight(vec2 worldXZ) {
    vec2 uv = (worldXZ - uTerrainBounds.xy) / uTerrainBounds.zw;
    vec2 grid = clamp(uv, vec2(0.0), vec2(1.0)) * ${HEIGHT_RESOLUTION.toFixed(1)} - 0.5;
    vec2 cell = floor(grid);
    vec2 f = fract(grid);
    vec2 sampleUV = (cell + 0.5) / ${HEIGHT_RESOLUTION.toFixed(1)};
    vec2 texel = vec2(1.0 / ${HEIGHT_RESOLUTION.toFixed(1)});
    // Manual bilinear filtering also works without float-linear texture support.
    float a = texture2D(uTerrainHeight, sampleUV).r;
    float b = texture2D(uTerrainHeight, sampleUV + vec2(texel.x, 0.0)).r;
    float c = texture2D(uTerrainHeight, sampleUV + vec2(0.0, texel.y)).r;
    float d = texture2D(uTerrainHeight, sampleUV + texel).r;
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 windDirection = normalize(vec3(uWind.x, 0.0, uWind.z) + vec3(0.0001, 0.0, 0.0));
    vec3 crosswind = vec3(-windDirection.z, 0.0, windDirection.x);
    vec2 prevailing = normalize(vec2(1.0, -0.22));
    float distanceTravelled = dot(uWindTravel.xz, prevailing) / uScale;
    float age = fract(distanceTravelled * aPhase.z / aPhase.y + aPhase.x);
    float ridge = aVariation.z;
    vec3 center = uCenter + (aAnchor - vec3(0.0, 28.0, -101.0)) * uScale;
    center += vec3(prevailing.x, 0.0, prevailing.y) * (age - 0.5) * aPhase.y * uScale;
    float crossTravel = dot(uWindTravel.xz, vec2(-prevailing.y, prevailing.x));
    center += vec3(-prevailing.y, 0.0, prevailing.x) * crossTravel * 0.65;
    center += crosswind * sin(age * 5.2 + aPhase.w) * aVariation.x * uScale;
    float groundHeight = terrainHeight(center.xz);
    float loft = (aShape.w + sin(age * 3.4 + aPhase.w) * 0.25) * uScale;
    float followingHeight = groundHeight + loft + ridge * age * 1.4 * uScale;
    center.y = mix(center.y + loft, followingHeight, uHasTerrain);
    center.y = mix(center.y, max(center.y, aAnchor.y + loft), ridge);

    // All ribbons billboard around terrain-following, world-anchored centers.
    // Scene-depth fading softens their intersection with the actual scan.
    vec3 viewWind = mat3(viewMatrix) * windDirection;
    vec2 along = normalize(viewWind.xy + vec2(0.001, 0.025));
    float angle = aVariation.y;
    along = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * along;
    vec2 across = vec2(-along.y, along.x);
    float expansion = 0.88 + age * 0.24;
    vec2 offset = along * position.x * aShape.x + across * position.y * aShape.y;
    vec3 cameraRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 cameraUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vMistWorld = center + (cameraRight * offset.x + cameraUp * offset.y) * expansion * uScale;
    vec4 viewCenter = viewMatrix * vec4(center, 1.0);
    viewCenter.xy += offset * expansion * uScale;
    gl_Position = projectionMatrix * viewCenter;
    vMistHeightUV = (vMistWorld.xz - uTerrainBounds.xy) / uTerrainBounds.zw;
    vMistViewDepth = -viewCenter.z;

    float lifeFade = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.83, 1.0, age));
    float cameraDistance = length(viewCenter.xyz);
    float nearFade = smoothstep(1.0 * uScale, 4.0 * uScale, cameraDistance);
    float farFade = 1.0 - smoothstep(145.0 * uScale, 240.0 * uScale, cameraDistance);
    vec2 heightUV = (center.xz - uTerrainBounds.xy) / uTerrainBounds.zw;
    float boundsFade = smoothstep(0.0, 0.045, heightUV.x) * smoothstep(0.0, 0.045, heightUV.y)
      * (1.0 - smoothstep(0.955, 1.0, heightUV.x)) * (1.0 - smoothstep(0.955, 1.0, heightUV.y));
    vMistOpacity = aShape.z * lifeFade * nearFade * farFade
      * mix(1.0, boundsFade, uHasTerrain) * (0.8 + uGust * 0.4);
    vMistUv = uv;
    vMistSeed = aPhase.w;
  }
`;

const MIST_FRAGMENT = `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  uniform vec3 uWindTravel;
  uniform float uScale;
  uniform float uHasTerrain;
  uniform sampler2D uSceneDepth;
  uniform vec2 uViewport;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uHasDepth;
  varying vec2 vMistUv;
  varying vec3 vMistWorld;
  varying vec2 vMistHeightUV;
  varying float vMistViewDepth;
  varying float vMistOpacity;
  varying float vMistSeed;
  ${NOISE}
  void main() {
    vec2 p = vMistUv * 2.0 - 1.0;
    // Curved, tapered ribbons with holes, not a uniform elliptical fog stamp.
    float bend = sin(vMistUv.x * 6.5 + vMistSeed) * 0.16;
    bend += (hwNoise(vec2(vMistUv.x * 4.0, vMistSeed)) - 0.5) * 0.22;
    float edgeX = 1.0 - smoothstep(0.40, 1.0, abs(p.x));
    float edgeY = exp(-pow((p.y - bend) * 2.05, 2.0));
    edgeY *= 1.0 - smoothstep(0.72, 1.0, abs(p.y));
    vec2 flowing = (vMistWorld.xz - uWindTravel.xz) / uScale;
    vec2 prevailing = normalize(vec2(1.0, -0.22));
    vec2 crosswind = vec2(-prevailing.y, prevailing.x);
    vec2 fieldUV = vec2(dot(flowing, prevailing) * 0.13,
      dot(flowing, crosswind) * 0.48 + vMistWorld.y * 0.11 / uScale);
    fieldUV = hwCurveFlow(fieldUV);
    float field = hwNoise(fieldUV) * 0.68 + hwNoise(fieldUV * vec2(1.7, 1.1) + 14.7) * 0.32;
    float breakup = hwNoise(vMistUv * vec2(5.2, 3.1) - vec2(uTime * 0.035, 0.0) + vMistSeed);
    float ribbon = smoothstep(0.23, 0.71, field) * (0.54 + breakup * 0.46);
    float boundsFade = smoothstep(0.0, 0.035, vMistHeightUV.x) * smoothstep(0.0, 0.035, vMistHeightUV.y)
      * (1.0 - smoothstep(0.965, 1.0, vMistHeightUV.x)) * (1.0 - smoothstep(0.965, 1.0, vMistHeightUV.y));
    float alpha = edgeX * edgeY * ribbon * vMistOpacity * uIntensity
      * mix(1.0, boundsFade, uHasTerrain);
    if (uHasDepth > 0.5) {
      float sceneDepth = texture2D(uSceneDepth, gl_FragCoord.xy / uViewport).r;
      float sceneDistance = uCameraNear * uCameraFar
        / max(0.00001, uCameraFar - (uCameraFar - uCameraNear) * sceneDepth);
      alpha *= smoothstep(0.0, max(0.8, uScale * 1.6), sceneDistance - vMistViewDepth);
    }
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(uColor, min(alpha, 0.42));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const TERRAIN_VERTEX_DECLARATIONS = `
  varying vec3 vHimalayaWeatherWorld;
  varying float vHimalayaWeatherUp;
`;

const TERRAIN_FRAGMENT_DECLARATIONS = `
  varying vec3 vHimalayaWeatherWorld;
  varying float vHimalayaWeatherUp;
  uniform float uHimalayaWeatherTime;
  uniform float uHimalayaWeatherIntensity;
  uniform vec2 uHimalayaWeatherFlow;
  uniform vec2 uHimalayaWeatherDirection;
  uniform vec2 uHimalayaWeatherHeight;
  uniform float uHimalayaWeatherScale;
  uniform float uHimalayaWeatherGust;
  ${NOISE}
`;

const TERRAIN_COLOR = `
  // Two long, broken powder fronts advect through world space. Their height
  // contribution wraps the same pattern around steep faces instead of excluding
  // dark rock. The detailed original map remains visible between and under bands.
  vec2 hwAcross = vec2(-uHimalayaWeatherDirection.y, uHimalayaWeatherDirection.x);
  vec2 hwPoint = (vHimalayaWeatherWorld.xz - uHimalayaWeatherFlow) / uHimalayaWeatherScale;
  float hwY = vHimalayaWeatherWorld.y / uHimalayaWeatherScale;
  vec2 hwUV = vec2(dot(hwPoint, uHimalayaWeatherDirection) * 0.13,
    dot(hwPoint, hwAcross) * 0.48 + hwY * 0.11);
  vec2 hwCurve = hwCurveFlow(hwUV) - hwUV;
  hwUV += hwCurve;
  float hwMain = hwNoise(hwUV) * 0.68 + hwNoise(hwUV * vec2(1.7, 1.1) + 14.7) * 0.32;
  float hwFront = smoothstep(0.34, 0.71, hwMain);
  vec2 hwSecondPoint = (vHimalayaWeatherWorld.xz - uHimalayaWeatherFlow * 0.67) / uHimalayaWeatherScale;
  vec2 hwSecondUV = vec2(dot(hwSecondPoint, uHimalayaWeatherDirection) * 0.085 + 19.3,
    dot(hwSecondPoint, hwAcross) * 0.31 - hwY * 0.085);
  hwSecondUV += hwCurve * 0.55;
  float hwSecond = smoothstep(0.42, 0.76, hwNoise(hwSecondUV));
  float hwHoles = 0.58 + hwNoise(hwUV * vec2(2.1, 1.6) + 7.4) * 0.42;
  float hwDrift = clamp((hwFront * 0.92 + hwSecond * 0.38) * hwHoles, 0.0, 1.0);
  float hwLuminance = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float hwAltitude = 0.82 + smoothstep(uHimalayaWeatherHeight.x, uHimalayaWeatherHeight.y, vHimalayaWeatherWorld.y) * 0.18;
  float hwExposure = 0.84 + smoothstep(-0.15, 0.85, vHimalayaWeatherUp) * 0.16;
  float hwStrength = hwDrift * hwAltitude * hwExposure * uHimalayaWeatherIntensity
    * (0.34 + uHimalayaWeatherGust * 0.08);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.97, 1.0), hwStrength);
  // Local light scattered by moving powder also reads in the shaded black face.
  // This is applied to emission later, only inside the broken advecting fronts.
  float hwScatter = hwDrift * hwDrift * uHimalayaWeatherIntensity
    * (0.034 + uHimalayaWeatherGust * 0.012) * (1.0 - hwLuminance * 0.45);
  float hwCloud = hwNoise((vHimalayaWeatherWorld.xz - uHimalayaWeatherFlow * 0.62) * 0.065 / uHimalayaWeatherScale);
  diffuseColor.rgb *= 1.0 - smoothstep(0.39, 0.85, hwCloud) * 0.055 * uHimalayaWeatherIntensity;
`;

function seededRandom(seed = 1949) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function makeMistGeometry() {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(quad.getIndex().clone());
  geometry.setAttribute('position', quad.getAttribute('position').clone());
  geometry.setAttribute('uv', quad.getAttribute('uv').clone());
  quad.dispose();
  const anchors = new Float32Array(MAX_PUFFS * 3);
  const shapes = new Float32Array(MAX_PUFFS * 4);
  const phases = new Float32Array(MAX_PUFFS * 4);
  const variations = new Float32Array(MAX_PUFFS * 3);
  const random = seededRandom();
  for (let i = 0; i < MAX_PUFFS; i += 1) {
    // Interleave the whole route in both quality tiers. About four fifths of
    // the budget is broad low powder; only a fifth is summit spindrift.
    const ridge = i % 5 === 0;
    const source = ridge ? EMITTERS[Math.floor(i / 5) % 2] : SLOPES[(i * 7) % SLOPES.length];
    const jitter = ridge ? 0.75 : 2.5;
    anchors.set([source[0] + (random() - 0.5) * jitter,
      source[1] + (random() - 0.5) * 0.3,
      source[2] + (random() - 0.5) * jitter], i * 3);
    shapes.set([ridge ? 5.0 + random() * 4.5 : 9.0 + random() * 9.0,
      ridge ? 1.2 + random() * 1.2 : 1.3 + random() * 1.5,
      ridge ? 0.32 + random() * 0.12 : 0.38 + random() * 0.16,
      ridge ? 0.35 + random() * 0.5 : 0.95 + random() * 1.0], i * 4);
    phases.set([random(), ridge ? 13 + random() * 9 : 20 + random() * 14,
      ridge ? 1.0 + random() * 0.12 : 0.92 + random() * 0.16, random() * Math.PI * 2], i * 4);
    variations.set([ridge ? 0.25 : 0.55, (random() - 0.5) * 0.28, ridge ? 1 : 0], i * 3);
  }
  geometry.setAttribute('aAnchor', new THREE.InstancedBufferAttribute(anchors, 3));
  geometry.setAttribute('aShape', new THREE.InstancedBufferAttribute(shapes, 4));
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 4));
  geometry.setAttribute('aVariation', new THREE.InstancedBufferAttribute(variations, 3));
  geometry.instanceCount = MAX_PUFFS;
  return geometry;
}

// Rasterize a small top-surface height field once when the real scan is bound.
// It is weather-owned and is used only to keep drifting air close to the terrain;
// it neither changes nor replaces any supplied mesh, map, or camera geometry.
function fillTerrainHeight(meshes, texture, boundsUniform) {
  const bounds = new THREE.Box3();
  meshes.forEach((mesh) => {
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
  });
  if (bounds.isEmpty()) return false;
  const spanX = Math.max(bounds.max.x - bounds.min.x, 1);
  const spanZ = Math.max(bounds.max.z - bounds.min.z, 1);
  const resolution = HEIGHT_RESOLUTION;
  const data = new Float32Array(resolution * resolution).fill(-Infinity);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const gridX = (x) => (x - bounds.min.x) / spanX * resolution - 0.5;
  const gridZ = (z) => (z - bounds.min.z) / spanZ * resolution - 0.5;
  meshes.forEach((mesh) => {
    const positions = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    if (!positions) return;
    const count = index ? index.count : positions.count;
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld);
      const ax = gridX(a.x); const az = gridZ(a.z);
      const bx = gridX(b.x); const bz = gridZ(b.z);
      const cx = gridX(c.x); const cz = gridZ(c.z);
      const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(denominator) < 0.000001) continue;
      const minX = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
      const maxX = Math.min(resolution - 1, Math.floor(Math.max(ax, bx, cx)));
      const minZ = Math.max(0, Math.ceil(Math.min(az, bz, cz)));
      const maxZ = Math.min(resolution - 1, Math.floor(Math.max(az, bz, cz)));
      for (let z = minZ; z <= maxZ; z += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / denominator;
          const wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / denominator;
          const wc = 1 - wa - wb;
          if (wa < -0.0001 || wb < -0.0001 || wc < -0.0001) continue;
          const offset = z * resolution + x;
          data[offset] = Math.max(data[offset], wa * a.y + wb * b.y + wc * c.y);
        }
      }
    }
  });
  // Fill tiny raster holes from neighbouring samples, bounded to six sweeps.
  for (let pass = 0; pass < 6; pass += 1) {
    const source = data.slice();
    let missing = 0;
    for (let z = 0; z < resolution; z += 1) {
      for (let x = 0; x < resolution; x += 1) {
        const offset = z * resolution + x;
        if (Number.isFinite(source[offset])) continue;
        let sum = 0; let neighbours = 0;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (x + dx < 0 || x + dx >= resolution || z + dz < 0 || z + dz >= resolution) continue;
            const value = source[(z + dz) * resolution + x + dx];
            if (Number.isFinite(value)) { sum += value; neighbours += 1; }
          }
        }
        if (neighbours) data[offset] = sum / neighbours;
        else missing += 1;
      }
    }
    if (!missing) break;
  }
  for (let i = 0; i < data.length; i += 1) if (!Number.isFinite(data[i])) data[i] = bounds.min.y;
  texture.image = { data, width: resolution, height: resolution };
  texture.needsUpdate = true;
  boundsUniform.set(bounds.min.x, bounds.min.z, spanX, spanZ);
  return true;
}

/** Mountain-owned mist, surface weather and a chapter-local lighting profile.
 * No camera, scene fog, lights, maps or external assets are mutated here.
 */
export function createHimalayaWeatherAtmosphere({ compact = false } = {}) {
  const group = new THREE.Group();
  group.name = 'Himalaya ridge spindrift and weather atmosphere';
  group.visible = false;
  const geometry = makeMistGeometry();
  const wind = DEFAULT_WIND.clone();
  const windTravel = new THREE.Vector3();
  const flow = new THREE.Vector2();
  const direction = new THREE.Vector2(wind.x, wind.z).normalize();
  const heightTexture = new THREE.DataTexture(
    new Float32Array(HEIGHT_RESOLUTION * HEIGHT_RESOLUTION).fill(28),
    HEIGHT_RESOLUTION, HEIGHT_RESOLUTION, THREE.RedFormat, THREE.FloatType,
  );
  heightTexture.name = 'Weather-owned terrain height field';
  heightTexture.minFilter = THREE.NearestFilter;
  heightTexture.magFilter = THREE.NearestFilter;
  heightTexture.generateMipmaps = false;
  heightTexture.needsUpdate = true;
  const uniforms = {
    uTime: { value: 0 },
    uGust: { value: 0 },
    uWind: { value: wind },
    uWindTravel: { value: windTravel },
    uCenter: { value: DEFAULT_CENTER.clone() },
    uScale: { value: 1 },
    uIntensity: { value: 0.8 },
    uColor: { value: new THREE.Color('#d4dce3') },
    uTerrainHeight: { value: heightTexture },
    uTerrainBounds: { value: new THREE.Vector4(-64, -165, 128, 128) },
    uHasTerrain: { value: 0 },
    uSceneDepth: { value: null },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 700 },
    uHasDepth: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    fog: false,
  });
  const mist = new THREE.Mesh(geometry, material);
  mist.name = 'Broad moving slope powder and ridge spindrift ribbons';
  mist.frustumCulled = false;
  group.add(mist);

  const terrainUniforms = {
    uHimalayaWeatherTime: uniforms.uTime,
    uHimalayaWeatherIntensity: uniforms.uIntensity,
    uHimalayaWeatherFlow: { value: flow },
    uHimalayaWeatherDirection: { value: direction },
    uHimalayaWeatherHeight: { value: new THREE.Vector2(18, 36) },
    uHimalayaWeatherScale: uniforms.uScale,
    uHimalayaWeatherGust: uniforms.uGust,
  };
  const lighting = {
    sunOffset: SUN_OFFSET.clone(),
    sunColor: new THREE.Color('#dce5ec'),
    sunIntensity: 1.32,
    skyColor: new THREE.Color('#c6cdd4'),
    skyIntensity: 1.25,
    groundColor: new THREE.Color('#747d80'),
    rimIntensity: 0.31,
    fogColor: new THREE.Color('#bec5cd'),
    fogDensity: 0.0077,
  };
  const terrainHooks = new Map();
  const heightRoots = new WeakSet();
  let disposed = false;
  let previousTime = null;
  let smoothGust = 0;

  group.userData.lighting = lighting;
  group.userData.debugStats = {
    maxPuffs: MAX_PUFFS, activePuffs: MAX_PUFFS, mistDrawCalls: 1,
    terrainMaterialCount: 0, heightFieldBuilds: 0, heightFieldResolution: HEIGHT_RESOLUTION,
  };
  group.userData.setCompact = (value) => {
    if (disposed) return;
    geometry.instanceCount = value ? COMPACT_PUFFS : MAX_PUFFS;
    group.userData.debugStats.activePuffs = geometry.instanceCount;
  };
  group.userData.setCompact(compact);

  // The scene owns this optional depth texture and its render target. It is
  // sampled here only; disposal and resizing remain with the scene helper.
  group.userData.setDepth = (texture, width, height, near, far) => {
    if (disposed) return;
    const valid = texture?.isTexture && Number.isFinite(width) && width > 0
      && Number.isFinite(height) && height > 0 && Number.isFinite(near) && near > 0
      && Number.isFinite(far) && far > near;
    uniforms.uSceneDepth.value = valid ? texture : null;
    uniforms.uHasDepth.value = valid ? 1 : 0;
    if (valid) {
      uniforms.uViewport.value.set(width, height);
      uniforms.uCameraNear.value = near;
      uniforms.uCameraFar.value = far;
    }
  };

  group.userData.bindTerrain = (mountain) => {
    if (disposed || !mountain?.traverse) return;
    const sampleMeshes = [];
    mountain.traverse((object) => {
      if (!object.isMesh) return;
      if (!heightRoots.has(mountain) && object.visible && object.geometry?.getAttribute('position')) sampleMeshes.push(object);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((terrainMaterial) => {
        if (!terrainMaterial?.isMeshStandardMaterial || terrainHooks.has(terrainMaterial)) return;
        const previousHook = terrainMaterial.onBeforeCompile;
        const previousCacheKey = terrainMaterial.customProgramCacheKey;
        // Three's default key reads onBeforeCompile; capture its original source.
        const defaultCacheKey = previousCacheKey === THREE.Material.prototype.customProgramCacheKey;
        const originalKey = defaultCacheKey ? previousHook.toString() : null;
        const hook = function weatherTerrainCompile(shader, renderer) {
          previousHook.call(this, shader, renderer);
          if (!shader.vertexShader.includes('#include <worldpos_vertex>')
            || !shader.vertexShader.includes('#include <defaultnormal_vertex>')
            || !shader.fragmentShader.includes('#include <color_fragment>')) return;
          Object.assign(shader.uniforms, terrainUniforms);
          shader.vertexShader = TERRAIN_VERTEX_DECLARATIONS + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace('#include <defaultnormal_vertex>', `
            #include <defaultnormal_vertex>
            vHimalayaWeatherUp = inverseTransformDirection(transformedNormal, viewMatrix).y;
          `).replace('#include <worldpos_vertex>', `
            #include <worldpos_vertex>
            vec4 hwWorldPosition = vec4(transformed, 1.0);
            #ifdef USE_BATCHING
              hwWorldPosition = batchingMatrix * hwWorldPosition;
            #endif
            #ifdef USE_INSTANCING
              hwWorldPosition = instanceMatrix * hwWorldPosition;
            #endif
            vHimalayaWeatherWorld = (modelMatrix * hwWorldPosition).xyz;
          `);
          shader.fragmentShader = TERRAIN_FRAGMENT_DECLARATIONS + shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
            #include <color_fragment>
            ${TERRAIN_COLOR}
          `).replace('#include <emissivemap_fragment>', `
            #include <emissivemap_fragment>
            totalEmissiveRadiance += vec3(0.62, 0.74, 0.84) * hwScatter;
          `);
        };
        const cacheKey = function weatherTerrainCacheKey() {
          const inherited = defaultCacheKey ? originalKey : previousCacheKey.call(this);
          return `${inherited}|himalaya-world-weather-v3-smooth-wind`;
        };
        terrainHooks.set(terrainMaterial, { previousHook, previousCacheKey, hook, cacheKey });
        terrainMaterial.onBeforeCompile = hook;
        terrainMaterial.customProgramCacheKey = cacheKey;
        terrainMaterial.needsUpdate = true;
      });
    });
    if (sampleMeshes.length) {
      mountain.updateWorldMatrix(true, true);
      if (fillTerrainHeight(sampleMeshes, heightTexture, uniforms.uTerrainBounds.value)) {
        uniforms.uHasTerrain.value = 1;
        heightRoots.add(mountain);
        group.userData.debugStats.heightFieldBuilds += 1;
      }
    }
    group.userData.debugStats.terrainMaterialCount = terrainHooks.size;
  };

  group.userData.update = (camera, progress = 0, state = {}, boundsInfo = {}) => {
    if (disposed || !camera) return;
    const nextTime = Number.isFinite(state.time) ? Math.max(uniforms.uTime.value, state.time) : uniforms.uTime.value;
    const delta = previousTime === null ? 0 : THREE.MathUtils.clamp(nextTime - previousTime, 0, 0.1);
    previousTime = nextTime;
    uniforms.uTime.value = nextTime;
    if (state.wind?.isVector3 && [state.wind.x, state.wind.y, state.wind.z].every(Number.isFinite)) wind.copy(state.wind);
    if (state.windTravel?.isVector3 && [state.windTravel.x, state.windTravel.y, state.windTravel.z].every(Number.isFinite)) {
      windTravel.copy(state.windTravel);
    } else {
      windTravel.addScaledVector(wind, delta);
    }
    flow.set(windTravel.x, windTravel.z);
    // Keep the texture basis fixed. Rotating a world noise basis with each gust
    // would change every texel at once; the full shared travel vector already
    // carries the changing wind direction through the advecting field.
    const gust = THREE.MathUtils.clamp(Number.isFinite(state.gust) ? state.gust : 0, 0, 1);
    smoothGust += (gust - smoothGust) * (1 - Math.exp(-delta * 0.8));
    uniforms.uGust.value = smoothGust;
    uniforms.uIntensity.value = THREE.MathUtils.clamp(Number.isFinite(state.intensity) ? state.intensity : 0.8, 0, 1);
    const center = boundsInfo.center;
    if (center?.isVector3) uniforms.uCenter.value.copy(center);
    else if (Array.isArray(center)) uniforms.uCenter.value.fromArray(center);
    else if (center && [center.x, center.y, center.z].every(Number.isFinite)) uniforms.uCenter.value.set(center.x, center.y, center.z);
    else uniforms.uCenter.value.copy(DEFAULT_CENTER);
    const radius = Number.isFinite(boundsInfo.radius) ? Math.max(8, boundsInfo.radius) : 64;
    const base = Number.isFinite(boundsInfo.base) ? boundsInfo.base : 13;
    uniforms.uScale.value = radius / 64;
    terrainUniforms.uHimalayaWeatherHeight.value.set(base + radius * 0.08, base + radius * 0.36);
    // Weather moves during idle; its light response is deliberately very slow.
    // Only these live values are copied into the chapter's existing light rig.
    lighting.sunIntensity = 1.32 - smoothGust * 0.055;
    lighting.skyIntensity = 1.25 + smoothGust * 0.024;
    lighting.rimIntensity = 0.31 - smoothGust * 0.012;
    lighting.fogDensity = 0.0077 + smoothGust * 0.00035;
  };

  group.userData.dispose = () => {
    if (disposed) return;
    disposed = true;
    terrainHooks.forEach(({ previousHook, previousCacheKey, hook, cacheKey }, terrainMaterial) => {
      if (terrainMaterial.onBeforeCompile === hook) terrainMaterial.onBeforeCompile = previousHook;
      if (terrainMaterial.customProgramCacheKey === cacheKey) terrainMaterial.customProgramCacheKey = previousCacheKey;
      terrainMaterial.needsUpdate = true;
    });
    terrainHooks.clear();
    geometry.dispose();
    material.dispose();
    heightTexture.dispose();
    group.userData.debugStats.terrainMaterialCount = 0;
  };
  return group;
}
