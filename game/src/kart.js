// kart.js — kart physics and the eight racers on the grid.
//
// Every racer (the player and the seven rivals) is the same shape of
// object: a total distance travelled along the looping track, a lateral
// position x where -1..1 is the asphalt, a speed, and timers for boost,
// shield, spin and drift. Ranking, laps and the minimap all read those
// same fields, so the race logic never has to guess where anyone is.

import { SEGMENT_LENGTH, TOTAL_LAPS, segmentAtDistance } from './track.js';

export const MAX_SPEED = 9200;                 // world units per second
export const BOOST_MAX_SPEED = MAX_SPEED * 1.52;
export const ACCELERATION = MAX_SPEED / 3.6;
export const BRAKING = -MAX_SPEED * 0.95;
export const COASTING = -MAX_SPEED / 7;
export const OFFROAD_DECELERATION = -MAX_SPEED * 0.85;
export const OFFROAD_SPEED_LIMIT = MAX_SPEED / 3.4;
export const CENTRIFUGAL_FORCE = 0.30;         // how hard bends throw you wide
export const STEERING_RATE = 2.35;             // lateral speed at full pace
export const FALL_OFF_EDGE = 2.35;             // beyond this, off the ridge

// The grid: names, kart colours and helmet colours for all eight racers.
// Original festival racers — no borrowed characters anywhere.
export const RACER_ROSTER = [
  { name: 'YOU', kart: '#e8402a', kartDeep: '#b02a18', helmet: '#fff3d6', stripe: '#e8402a', skill: 1.0 },
  { name: 'MIRA', kart: '#1f9e8f', kartDeep: '#147065', helmet: '#ffe9a8', stripe: '#1f9e8f', skill: 0.964 },
  { name: 'JUNO', kart: '#f5a623', kartDeep: '#c47d10', helmet: '#2a4d8f', stripe: '#f5a623', skill: 0.956 },
  { name: 'PICO', kart: '#7c4dbd', kartDeep: '#5a3590', helmet: '#ffd9ec', stripe: '#7c4dbd', skill: 0.949 },
  { name: 'SORA', kart: '#2a7fd4', kartDeep: '#1a5a9e', helmet: '#ffffff', stripe: '#2a7fd4', skill: 0.942 },
  { name: 'TAMO', kart: '#4da33a', kartDeep: '#35702a', helmet: '#ffdf6b', stripe: '#4da33a', skill: 0.935 },
  { name: 'LINA', kart: '#e85d9e', kartDeep: '#b83a76', helmet: '#d6f5ff', stripe: '#e85d9e', skill: 0.928 },
  { name: 'RUE', kart: '#5b6b7a', kartDeep: '#3d4a56', helmet: '#ffb36b', stripe: '#5b6b7a', skill: 0.920 },
];

// A fresh racer placed on the start grid: two columns, staggered rows,
// player at the back so the whole field is there to overtake.
export function createRacerOnGrid(id) {
  const roster = RACER_ROSTER[id];
  const gridRow = Math.floor((7 - id) / 2);       // player (id 0) starts last
  const gridColumn = (7 - id) % 2;
  return {
    id,
    name: roster.name,
    kartColour: roster.kart,
    kartDeepColour: roster.kartDeep,
    helmetColour: roster.helmet,
    stripeColour: roster.stripe,
    skill: roster.skill,
    isPlayer: id === 0,
    distance: -gridRow * SEGMENT_LENGTH * 3.1,    // behind the start line
    x: gridColumn === 0 ? -0.46 : 0.46,
    speed: 0,
    lap: 1,
    heldItem: null,
    boostSeconds: 0,
    shieldSeconds: 0,
    spinSeconds: 0,
    driftCharge: 0,
    drifting: false,
    driftDirection: 0,
    steerVisual: 0,       // -1..1, how hard the kart leans for the renderer
    bouncePhase: id * 1.7,
    finishedAtSeconds: null,
    finishPlace: null,
    // Rival-only driving temperament, filled in by ai.js.
    lanePreference: 0,
    aggression: 0.5,
    itemCooldownSeconds: 4 + id,
  };
}

export function createStartingGrid() {
  return RACER_ROSTER.map((_, id) => createRacerOnGrid(id));
}

// Current lap (1-based) from total distance; the grid sits before the line.
export function lapForDistance(distance, trackLength) {
  if (distance < 0) return 1;
  return Math.min(TOTAL_LAPS, Math.floor(distance / trackLength) + 1);
}

export function hasFinishedRace(racer, trackLength) {
  return racer.distance >= TOTAL_LAPS * trackLength;
}

// Live ranking: finished racers by finish time, then everyone else by
// distance travelled. Returns a new array, best first.
export function rankRacers(racers) {
  return [...racers].sort((a, b) => {
    if (a.finishedAtSeconds !== null && b.finishedAtSeconds !== null) {
      return a.finishedAtSeconds - b.finishedAtSeconds;
    }
    if (a.finishedAtSeconds !== null) return -1;
    if (b.finishedAtSeconds !== null) return 1;
    return b.distance - a.distance;
  });
}

export function racePositionOf(racers, racer) {
  return rankRacers(racers).indexOf(racer) + 1;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// Advances the player's kart one fixed step. `input` carries the held keys;
// `events` collects things main.js should celebrate (drift boost released,
// fell off the ridge) so physics stays free of sound and banner code.
export function updatePlayerKart(racer, segments, input, dt, events) {
  const playerSegment = segmentAtDistance(segments, racer.distance);
  const speedPercent = racer.speed / MAX_SPEED;
  const boosting = racer.boostSeconds > 0;
  const topSpeed = boosting ? BOOST_MAX_SPEED : MAX_SPEED;
  const startX = racer.x;

  // Steering: full authority grows with speed, so the kart feels planted.
  const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const steeringAuthority = STEERING_RATE * dt * (0.35 + 0.65 * Math.min(1, speedPercent));
  racer.steerVisual += (steerInput - racer.steerVisual) * Math.min(1, dt * 10);

  // Drift: hold Shift/Space while steering at speed. The kart slides,
  // charges a boost, and fires it when the drift is released cleanly.
  const wantsDrift = input.drift && steerInput !== 0 && racer.speed > MAX_SPEED * 0.45 && racer.spinSeconds <= 0;
  if (wantsDrift && !racer.drifting) {
    racer.drifting = true;
    racer.driftDirection = steerInput;
    racer.driftCharge = 0;
  }
  if (racer.drifting) {
    if (!input.drift || racer.speed < MAX_SPEED * 0.3) {
      if (racer.driftCharge > 0.55) {
        racer.boostSeconds = Math.max(racer.boostSeconds, 0.7 + racer.driftCharge * 0.8);
        events.push('drift-boost-released');
      }
      racer.drifting = false;
      racer.driftCharge = 0;
    } else {
      racer.driftCharge = Math.min(1.6, racer.driftCharge + dt);
      racer.x += racer.driftDirection * steeringAuthority * 1.55;
    }
  }
  if (!racer.drifting) {
    racer.x += steerInput * steeringAuthority;
  }

  // Bends throw the kart toward the outside; drifting resists the throw.
  const centrifugal = CENTRIFUGAL_FORCE * (racer.drifting ? 0.45 : 1);
  racer.x -= steeringAuthority * speedPercent * playerSegment.curve * centrifugal;

  // Throttle, brake and coast.
  if (racer.spinSeconds > 0) {
    racer.speed += BRAKING * 0.55 * dt;
  } else if (input.accelerate || boosting) {
    racer.speed += ACCELERATION * (boosting ? 1.7 : 1) * dt;
  } else if (input.brake) {
    racer.speed += BRAKING * dt;
  } else {
    racer.speed += COASTING * dt;
  }

  // Off the cream asphalt the ridge gravel drags hard — and past the edge
  // the kart tumbles into the cloud sea and is fished back to the road.
  const offRoad = Math.abs(racer.x) > 1.02;
  if (offRoad && racer.speed > OFFROAD_SPEED_LIMIT) {
    racer.speed += OFFROAD_DECELERATION * dt;
  }
  if (Math.abs(racer.x) > FALL_OFF_EDGE) {
    racer.x = clamp(startX, -0.7, 0.7);
    racer.speed = MAX_SPEED * 0.28;
    racer.drifting = false;
    racer.driftCharge = 0;
    events.push('fished-from-clouds');
  }

  racer.speed = clamp(racer.speed, 0, topSpeed);
  racer.distance += racer.speed * dt;
  tickRacerTimers(racer, dt);
  return { offRoad, speedPercent: racer.speed / MAX_SPEED };
}

// Shared countdown timers for boost, shield and spin.
export function tickRacerTimers(racer, dt) {
  racer.boostSeconds = Math.max(0, racer.boostSeconds - dt);
  racer.shieldSeconds = Math.max(0, racer.shieldSeconds - dt);
  racer.spinSeconds = Math.max(0, racer.spinSeconds - dt);
}
