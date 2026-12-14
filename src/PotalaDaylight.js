import * as THREE from 'three';

// Neutral, unsaturated outdoor reflection field in scene-linear radiance.
// It is an authored daylight approximation, not a measured Lhasa HDR capture.
export function potalaDaylightRadiance(x, y, z) {
  const length = Math.hypot(x, y, z) || 1;
  x /= length; y /= length; z /= length;
  const ground = [.24, .23, .21], horizon = [.85, .82, .76], zenith = [.72, .74, .75];
  const t = Math.pow(Math.abs(y), .45);
  const end = y < 0 ? ground : zenith;
  const sunDot = Math.max(0, x * -.496 + y * .744 + z * .444);
  const sun = 5 * Math.pow(sunDot, 150);
  return horizon.map((v, i) => v * (1 - t) + end[i] * t + sun * [1, .97, .90][i]);
}

// Inverse of Three's equirectUv: v=asin(y)/PI+.5. DataTexture.flipY=false,
// so the first row is ground (-Y), not zenith; u=.5 points toward +X.
export function potalaEquirectDirection(u, v) {
  const theta = Math.PI * v, phi = Math.PI * 2 * u;
  return [-Math.sin(theta) * Math.cos(phi), -Math.cos(theta), -Math.sin(theta) * Math.sin(phi)];
}

export function createPotalaDaylight(renderer) {
  const width = 256, height = 128, pixels = new Float32Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const rgb = potalaDaylightRadiance(...potalaEquirectDirection((col + .5) / width, (row + .5) / height));
      pixels.set([...rgb, 1], (row * width + col) * 4);
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const result = pmrem.fromEquirectangular(texture);
  pmrem.dispose(); texture.dispose();
  return result;
}
