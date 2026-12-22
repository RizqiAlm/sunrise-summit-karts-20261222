// ai.js — the seven rival drivers.
//
// Each rival has a skill (their natural pace), a preferred lane, and an
// aggression that decides how late they brake for bends. They read the
// road ahead, ease off for sharp curves, wander between lanes to hunt item
// crates and dodge sap, use the items they pick up, and rubber-band very
// gently toward the player so the pack stays in sight without ever
// teleporting or obviously cheating.

import { SEGMENT_LENGTH, segmentAtDistance } from './track.js';
import { MAX_SPEED, BOOST_MAX_SPEED, tickRacerTimers } from './kart.js';
import { dealItemForPosition, useHeldItem } from './items.js';

// Gives every rival its temperament at the start of a race.
export function assignRivalTemperaments(racers, random) {
  for (const racer of racers) {
    if (racer.isPlayer) continue;
    racer.lanePreference = -0.62 + random() * 1.24;
    racer.aggression = 0.35 + random() * 0.6;
    racer.wanderPhase = random() * Math.PI * 2;
    racer.itemCooldownSeconds = 5 + random() * 9;
  }
}

// How sharp the road gets over the next stretch, for braking decisions.
function sharpestCurveAhead(segments, distance, lookAheadSegments) {
  let sharpest = 0;
  for (let i = 2; i < lookAheadSegments; i += 3) {
    const seg = segmentAtDistance(segments, distance + i * SEGMENT_LENGTH);
    sharpest = Math.max(sharpest, Math.abs(seg.curve));
  }
  return sharpest;
}

// The lane a rival wants right now: their preference, drifting slowly,
// pulled toward a nearby item crate when empty-handed, and away from any
// sap slick or kart directly ahead.
function desiredLaneForRival(racer, segments, racers, raceSeconds) {
  let lane = racer.lanePreference + Math.sin(raceSeconds * 0.35 + racer.wanderPhase) * 0.28;

  if (!racer.heldItem) {
    for (let i = 4; i < 42; i += 2) {
      const seg = segmentAtDistance(segments, racer.distance + i * SEGMENT_LENGTH);
      const crate = seg.itemBoxes.find((box) => !box.taken);
      if (crate) {
        lane = crate.lane;
        break;
      }
    }
  }
  for (let i = 1; i < 14; i++) {
    const seg = segmentAtDistance(segments, racer.distance + i * SEGMENT_LENGTH);
    for (const slick of seg.sapSlicks) {
      if (slick.ownerId !== racer.id && Math.abs(lane - slick.lane) < 0.5) {
        lane = slick.lane > 0 ? slick.lane - 0.85 : slick.lane + 0.85;
      }
    }
  }
  for (const other of racers) {
    if (other === racer) continue;
    const gap = other.distance - racer.distance;
    if (gap > 0 && gap < SEGMENT_LENGTH * 3.2 && Math.abs(other.x - lane) < 0.42) {
      lane += other.x > lane ? -0.55 : 0.55; // swing out to overtake
    }
  }
  return Math.max(-0.88, Math.min(0.88, lane));
}

// Advances one rival kart. `context` carries the field and race clock so
// rubber-banding and item use can see the whole race.
export function updateRivalKart(racer, segments, context, dt) {
  const { racers, player, raceSeconds, random, onItemUsed } = context;
  const curveAhead = sharpestCurveAhead(segments, racer.distance, 26);

  // Natural pace, trimmed for bends the rival is not brave enough for.
  let targetSpeed = MAX_SPEED * racer.skill;
  const bendLimit = MAX_SPEED * (1.02 - Math.max(0, curveAhead - 1.6) * 0.11 * (1.25 - racer.aggression));
  targetSpeed = Math.min(targetSpeed, Math.max(MAX_SPEED * 0.48, bendLimit));

  // Gentle rubber-banding: far behind the player they find a little pace,
  // far ahead they ease off a touch. Capped so skill still decides races.
  const gapToPlayer = player.distance - racer.distance;
  const rubberBand = Math.max(-0.045, Math.min(0.04, gapToPlayer / (SEGMENT_LENGTH * 260)));
  targetSpeed *= 1 + rubberBand;

  if (racer.boostSeconds > 0) targetSpeed = BOOST_MAX_SPEED * racer.skill;
  if (racer.spinSeconds > 0) targetSpeed = MAX_SPEED * 0.16;

  const acceleration = racer.speed < targetSpeed ? MAX_SPEED / 3.4 : -MAX_SPEED * 0.8;
  racer.speed += acceleration * dt;
  racer.speed = Math.max(0, Math.min(BOOST_MAX_SPEED, racer.speed));

  // Steering toward the desired lane, leaning for the renderer.
  const lane = desiredLaneForRival(racer, segments, racers, raceSeconds);
  const laneDelta = lane - racer.x;
  const steerStep = Math.max(-1.9 * dt, Math.min(1.9 * dt, laneDelta * 2.4 * dt));
  racer.x += steerStep;
  racer.steerVisual += (Math.max(-1, Math.min(1, laneDelta * 2)) - racer.steerVisual) * Math.min(1, dt * 6);
  racer.drifting = Math.abs(laneDelta) > 0.55 && curveAhead > 3 && racer.speed > MAX_SPEED * 0.6;
  racer.driftDirection = laneDelta > 0 ? 1 : -1;

  racer.distance += racer.speed * dt;
  tickRacerTimers(racer, dt);

  // Rivals use what they pick up after a believable delay.
  racer.itemCooldownSeconds -= dt;
  if (racer.heldItem && racer.itemCooldownSeconds <= 0 && racer.spinSeconds <= 0) {
    const used = useHeldItem(segments, racer);
    racer.itemCooldownSeconds = 7 + random() * 8;
    if (used && onItemUsed) onItemUsed(racer, used);
  }
}

// When a rival grabs a crate they are dealt an item by their position,
// exactly like the player.
export function dealRivalPickup(racer, position, random) {
  if (!racer.heldItem) {
    racer.heldItem = dealItemForPosition(position, random);
    racer.itemCooldownSeconds = Math.max(racer.itemCooldownSeconds, 1.6 + random() * 2.5);
  }
}
