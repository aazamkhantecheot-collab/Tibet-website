import * as THREE from 'three';

export const POTALA_REVEAL_START = .945;
export const POTALA_SETTLED = .963;
export const POTALA_LOADING_HOLD = .934;

// A delayed asset holds at the readable Lhasa map. If it arrives after a seek,
// play the covered handoff once rather than attaching into an exposed camera.
export function createPotalaRevealGate() {
  let wasReady = false;
  let arrivalAt = null;
  return (requested, ready, time) => {
    const progress = THREE.MathUtils.clamp(requested, 0, 1);
    if (!ready) {
      wasReady = false;
      arrivalAt = null;
      return Math.min(progress, POTALA_LOADING_HOLD);
    }
    if (!wasReady && progress > POTALA_LOADING_HOLD) arrivalAt = time;
    wasReady = true;
    if (progress < POTALA_LOADING_HOLD) arrivalAt = null;
    if (arrivalAt === null) return progress;
    const t = THREE.MathUtils.clamp((time - arrivalAt) / 1100, 0, 1);
    if (t === 1) { arrivalAt = null; return progress; }
    return Math.min(progress, THREE.MathUtils.lerp(POTALA_LOADING_HOLD, .970, t));
  };
}

export const POTALA_VIEW_LABELS = Object.freeze({
  palace: 'Palace', detail: 'Palace detail', neighborhood: 'Neighborhood', gardens: 'Rear gardens',
});

export function samplePotalaView(aspect, view, position, target) {
  const a = Math.max(.25, Number.isFinite(aspect) ? aspect : 1);
  const fit = (width, minimum) => Math.max(minimum, width * .53 / (a * Math.tan(THREE.MathUtils.degToRad(17.5))) + 5);
  if (view === 'neighborhood') {
    target.set(12.2, 13.1, -86.4);
    const distance = fit(6.5, 16);
    position.copy(target).add(new THREE.Vector3(distance * .32, distance * .14, distance));
  } else if (view === 'gardens') {
    target.set(7.8, 13, -115.5);
    const distance = fit(8, 18);
    position.copy(target).add(new THREE.Vector3(-distance * .35, distance * .43, -distance));
  } else if (view === 'detail') {
    target.set(3.6, 20.0, -104.7);
    const distance = fit(11, 25);
    position.copy(target).add(new THREE.Vector3(distance * .12, distance * .08, distance));
  } else {
    target.set(3.7, 17.8, -100.7);
    const distance = fit(29.5, 46);
    position.copy(target).add(new THREE.Vector3(distance * .16, distance * .20, distance));
  }
  return 35;
}

export function samplePotalaArrivalCamera(aspect, start, end, target) {
  samplePotalaView(aspect, 'palace', end, target);
  start.copy(end).add(new THREE.Vector3(1, 1.5, 6));
}

export const shouldRenderJourney = ({disposed, hidden, intersecting}) => !disposed && !hidden && intersecting;

// Keep ~2% fog at the fitted foreground target. Portrait cameras pull back
// much farther; a fixed density made the same palace six times foggier.
export function potalaFogDensity(targetDistance) {
  const distance = Number.isFinite(targetDistance) ? Math.max(24, targetDistance) : 47.5;
  return THREE.MathUtils.clamp(.003 * 47.5 / distance, .00055, .006);
}

// Visibility follows the palace chapter, never a camera-side threshold. The
// renderer can frustum-cull the pond, but must not remove water during orbit.
export const potalaWaterVisible = palaceVisible => Boolean(palaceVisible);

export function createPotalaControls() {
  return { enabled: false, preset: 'palace', revision: 0, yaw: 0, zoom: 1, retry: 0 };
}
