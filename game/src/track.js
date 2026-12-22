// track.js — the Sunrise Summit circuit itself.
//
// The ridge road is a classic segmented pseudo-3D track: a long list of
// short segments, each with a curve amount and a height, projected every
// frame by render.js. This module only describes the road — where it bends,
// where it climbs, where the pines, festival banners, item boxes and the
// start gantry stand — so the shape of the lap can be read at a glance.
//
// The lap climbs away from the start gantry into the sunrise, switchbacks
// through a pine forest, crosses a cloud-sea viaduct, dives down the far
// shoulder and sweeps home under the festival flags. Three laps of it make
// a race of a little over a minute.

export const SEGMENT_LENGTH = 200;      // world units per road segment
export const RUMBLE_LENGTH = 3;         // segments per rumble-strip colour band
export const ROAD_WIDTH = 2150;         // half-width of the cream asphalt
export const CAMERA_HEIGHT = 1180;      // camera height above the road surface
export const CAMERA_DEPTH = 0.84;       // 1 / tan(fieldOfView / 2)
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH; // camera to player kart
export const DRAW_DISTANCE = 170;       // segments drawn ahead of the camera
export const FOG_DENSITY = 4.2;         // dawn haze swallowing the far road
export const TOTAL_LAPS = 3;
export const RACER_COUNT = 8;

// Deterministic little random generator so roadside scenery, item rows and
// staged screenshots are identical on every load (no Math.random in layout).
export function makeSeededRandom(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function easeInOut(a, b, percent) {
  return a + (b - a) * ((-Math.cos(percent * Math.PI) / 2) + 0.5);
}

function easeIn(a, b, percent) {
  return a + (b - a) * percent * percent;
}

function easeOut(a, b, percent) {
  return a + (b - a) * (1 - (1 - percent) * (1 - percent));
}

// One road segment with its two projected end points (filled in per frame).
function makeSegment(index, curve, y1, y2) {
  return {
    index,
    curve,
    p1: { world: { x: 0, y: y1, z: index * SEGMENT_LENGTH }, camera: {}, screen: {} },
    p2: { world: { x: 0, y: y2, z: (index + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
    sprites: [],      // roadside scenery: { kind, offset, scale, tint }
    itemBoxes: [],    // pickup crates standing on the asphalt: { lane, taken, respawnAt }
    sapSlicks: [],    // dropped traps waiting on the road: { lane, ownerId }
    banner: false,    // festival flag string stretched across the road
    gantry: false,    // the big start / finish arch
    fog: 0,
    clip: 0,
    looped: false,
    shade: Math.floor(index / RUMBLE_LENGTH) % 2,
  };
}

// Builds the whole summit lap and returns { segments, trackLength, minimap }.
export function buildSummitTrack() {
  const segments = [];
  let lastY = 0;

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push(makeSegment(n, curve, lastY, y));
    lastY = y;
  }

  // A stretch of road that eases into a bend (and a climb), holds it, then
  // eases back out — the building block every corner below is made from.
  function addRoad(enter, hold, leave, curve, heightDelta) {
    const startY = lastY;
    const endY = startY + heightDelta;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) {
      addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    }
    for (let n = 0; n < hold; n++) {
      addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    }
    for (let n = 0; n < leave; n++) {
      addSegment(easeOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
    }
  }

  function addStraight(length, heightDelta = 0) {
    addRoad(length / 3, length / 3, length / 3, 0, heightDelta);
  }

  // --- The lap, corner by corner -------------------------------------------
  // Start straight under the gantry, climbing gently into the sunrise.
  addStraight(72, 260);
  // Dawn Bend: a long right-hander over the cloud sea.
  addRoad(34, 46, 34, 2.1, 420);
  addStraight(42, 120);
  // Pine Switchback: hard left between the teal pines.
  addRoad(30, 44, 30, -3.4, 300);
  // A short crest, then the road tips downhill.
  addStraight(36, -180);
  // Festival Sweep: fast right under strings of flags.
  addRoad(36, 52, 36, 2.8, -260);
  // The Viaduct: flat and narrow-feeling above the clouds, gentle left.
  addRoad(40, 60, 40, -1.5, -60);
  addStraight(48, -140);
  // Hairpin of the Pines: the tightest corner on the mountain.
  addRoad(26, 40, 26, -4.6, -320);
  // Climbing esses, left then right, back toward the light.
  addRoad(28, 34, 28, 3.2, 240);
  addRoad(28, 34, 28, -3.0, 220);
  addStraight(54, 160);
  // Summit Curve: a broad right around the highest shoulder.
  addRoad(38, 54, 38, 2.4, -200);
  // The long dive home, easing left as the gantry comes into view.
  addRoad(34, 48, 34, -2.0, -420);
  addStraight(66, -lastY); // settle exactly back to start height

  const trackLength = segments.length * SEGMENT_LENGTH;

  decorateRoadside(segments);
  placeItemBoxRows(segments);
  placeFestivalBanners(segments);
  segments[4].gantry = true; // start / finish arch just ahead of the grid

  return { segments, trackLength, minimap: buildMinimapOutline(segments) };
}

// Pines, rocks, signposts and lanterns scattered along both verges, denser
// in the forest corners and sparse on the exposed viaduct.
function decorateRoadside(segments) {
  const random = makeSeededRandom(20261222);
  for (let i = 8; i < segments.length; i++) {
    const seg = segments[i];
    const exposed = i > 430 && i < 580; // the cloud-sea viaduct stretch
    const roll = random();
    if (!exposed && roll < 0.62) {
      const side = random() < 0.5 ? -1 : 1;
      seg.sprites.push({
        kind: 'pine',
        offset: side * (1.55 + random() * 2.6),
        scale: 0.85 + random() * 0.9,
        tint: random(),
      });
      if (random() < 0.45) {
        seg.sprites.push({
          kind: 'pine',
          offset: -side * (1.7 + random() * 2.4),
          scale: 0.7 + random() * 0.8,
          tint: random(),
        });
      }
    } else if (roll < 0.72) {
      seg.sprites.push({
        kind: 'rock',
        offset: (random() < 0.5 ? -1 : 1) * (1.45 + random() * 1.4),
        scale: 0.6 + random() * 0.7,
        tint: random(),
      });
    } else if (roll < 0.8) {
      seg.sprites.push({
        kind: 'lantern',
        offset: (random() < 0.5 ? -1.28 : 1.28),
        scale: 1,
        tint: random(),
      });
    }
    // Cheering crowd clusters near the start and the festival sweep.
    if (i > 70 && i < segments.length - 90 && ((i % 97 === 0 && i < 220) || i % 131 === 0)) {
      seg.sprites.push({ kind: 'crowd', offset: -1.9, scale: 1, tint: random() });
      seg.sprites.push({ kind: 'crowd', offset: 1.9, scale: 1, tint: random() });
    }
  }
}

// Rows of three glowing pickup crates across the road, spaced so a driver
// meets one every few corners and must choose a lane to grab one.
function placeItemBoxRows(segments) {
  const rowsAt = [150, 300, 455, 610, 760, 905];
  for (const at of rowsAt) {
    const seg = segments[at % segments.length];
    for (const lane of [-0.62, 0, 0.62]) {
      seg.itemBoxes.push({ lane, taken: false, respawnAt: 0 });
    }
  }
}

// Strings of red, orange and teal festival flags across the road.
function placeFestivalBanners(segments) {
  for (let i = 40; i < segments.length; i += 64) {
    segments[i].banner = true;
  }
}

// The segment containing world distance z (wrapping around the lap).
export function segmentAtDistance(segments, z) {
  const trackLength = segments.length * SEGMENT_LENGTH;
  const wrapped = ((z % trackLength) + trackLength) % trackLength;
  return segments[Math.floor(wrapped / SEGMENT_LENGTH) % segments.length];
}

// Shortest signed distance from a to b along the looping track.
export function wrappedDelta(trackLength, from, to) {
  let delta = (to - from) % trackLength;
  if (delta > trackLength / 2) delta -= trackLength;
  if (delta < -trackLength / 2) delta += trackLength;
  return delta;
}

// A closed outline of the lap for the HUD minimap: a hand-shaped summit
// loop (start straight at the bottom, switchbacks top-left, the viaduct
// sweeping down the right) sampled evenly so kart dots can be placed by
// segment index. A literal integration of the curve amounts self-crosses
// into an unreadable pretzel at HUD size; this reads at a glance.
function buildMinimapOutline(segments) {
  const controlLoop = [
    { x: 0.46, y: 0.94 }, { x: 0.74, y: 0.88 }, { x: 0.92, y: 0.66 },
    { x: 0.94, y: 0.38 }, { x: 0.78, y: 0.16 }, { x: 0.56, y: 0.10 },
    { x: 0.42, y: 0.24 }, { x: 0.24, y: 0.14 }, { x: 0.10, y: 0.34 },
    { x: 0.16, y: 0.58 }, { x: 0.30, y: 0.74 }, { x: 0.24, y: 0.90 },
  ];
  const sampleCount = Math.ceil(segments.length / 4);
  const points = [];
  for (let i = 0; i < sampleCount; i++) {
    const around = (i / sampleCount) * controlLoop.length;
    const a = controlLoop[Math.floor(around) % controlLoop.length];
    const b = controlLoop[(Math.floor(around) + 1) % controlLoop.length];
    const t = around - Math.floor(around);
    const smooth = t * t * (3 - 2 * t);
    points.push({
      x: a.x + (b.x - a.x) * smooth,
      y: a.y + (b.y - a.y) * smooth,
      segment: i * 4,
    });
  }
  return points;
}

// Interpolated road height at a world distance, for the camera and karts.
export function roadHeightAt(segments, z) {
  const seg = segmentAtDistance(segments, z);
  const percent = ((z % SEGMENT_LENGTH) + SEGMENT_LENGTH) % SEGMENT_LENGTH / SEGMENT_LENGTH;
  return seg.p1.world.y + (seg.p2.world.y - seg.p1.world.y) * percent;
}
