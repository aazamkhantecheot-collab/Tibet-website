export const CHAPTERS = [
  { id: 'nalanda', number: '01', name: 'Nalanda', start: 0 },
  { id: 'himachal', number: '02', name: 'Himalaya', start: .62, entry: .645 },
  { id: 'tibet', number: '03', name: 'Tibet map', start: .80, entry: .840 },
  { id: 'potala', number: '04', name: 'Potala Palace', start: .945, entry: .970 },
];

// Give the mountain approach, partial turn and peak reveal, maps, and Palace their own
// viewing time while retaining the physical scroll pace for Buddha and Nalanda.
const MOUNTAIN_START = .62;
const MOUNTAIN_SCROLL_WEIGHT = 3.2;
const MAP_START = .80;
const MAP_SCROLL_WEIGHT = 2.8;
const MAP_DISTANCE = MOUNTAIN_START + (MAP_START - MOUNTAIN_START) * MOUNTAIN_SCROLL_WEIGHT;
const POTALA_START = .945;
const POTALA_SCROLL_WEIGHT = 8;
const POTALA_DISTANCE = MAP_DISTANCE + (POTALA_START - MAP_START) * MAP_SCROLL_WEIGHT;
export const JOURNEY_SCROLL_SCALE = POTALA_DISTANCE + (1 - POTALA_START) * POTALA_SCROLL_WEIGHT;
const unit = (value) => Math.min(1, Math.max(0, value));

export function storyProgressForScroll(progress) {
  const distance = unit(progress) * JOURNEY_SCROLL_SCALE;
  if (distance <= MOUNTAIN_START) return distance;
  if (distance <= MAP_DISTANCE) return MOUNTAIN_START + (distance - MOUNTAIN_START) / MOUNTAIN_SCROLL_WEIGHT;
  if (distance <= POTALA_DISTANCE) return MAP_START + (distance - MAP_DISTANCE) / MAP_SCROLL_WEIGHT;
  return unit(POTALA_START + (distance - POTALA_DISTANCE) / POTALA_SCROLL_WEIGHT);
}

export function scrollProgressForStory(progress) {
  const p = unit(progress);
  if (p <= MOUNTAIN_START) return p / JOURNEY_SCROLL_SCALE;
  if (p <= MAP_START) return (MOUNTAIN_START + (p - MOUNTAIN_START) * MOUNTAIN_SCROLL_WEIGHT) / JOURNEY_SCROLL_SCALE;
  if (p <= POTALA_START) return (MAP_DISTANCE + (p - MAP_START) * MAP_SCROLL_WEIGHT) / JOURNEY_SCROLL_SCALE;
  return (POTALA_DISTANCE + (p - POTALA_START) * POTALA_SCROLL_WEIGHT) / JOURNEY_SCROLL_SCALE;
}

export const NALANDA_BEATS = [
  { id: 'introduction', start: 0 },
  { id: 'establish', start: .16 },
  { id: 'campus', start: .235 },
  { id: 'community', start: .325 },
  { id: 'disciplines', start: .415 },
  { id: 'exchange', start: .505 },
  { id: 'departure', start: .575 },
];

export function chapterAt(progress) {
  return [...CHAPTERS].reverse().find((chapter) => progress >= chapter.start)?.id || 'nalanda';
}

export function nalandaBeatAt(progress) {
  return [...NALANDA_BEATS].reverse().find((beat) => progress >= beat.start)?.id || 'establish';
}
