// items.js — the three pickup items of Sunrise Summit Karts and the rules
// for grabbing and using them.
//
// Driving through a glowing crate on the road deals one item, weighted by
// race position: leaders mostly get defence, trailers get speed, so a race
// stays alive to the last corner without ever feeling rigged.
//
//   Sunburst Boost — a stored sunrise: 2.4 seconds of extra top speed
//                    with flames and speed lines.
//   Pine Shield    — a bubble of pine-green light for 9 seconds that
//                    shrugs off sap slicks and rival bumps.
//   Sap Slick      — a puddle of golden pine sap dropped behind the kart;
//                    the next rival through it spins and loses speed.

import { segmentAtDistance, SEGMENT_LENGTH } from './track.js';

export const ITEM_SUNBURST = 'sunburst';
export const ITEM_PINE_SHIELD = 'pine-shield';
export const ITEM_SAP_SLICK = 'sap-slick';

export const ITEM_CATALOGUE = {
  [ITEM_SUNBURST]: {
    name: 'SUNBURST',
    tagline: 'Boost!',
    colour: '#ff8a2a',
    deepColour: '#d84f1e',
  },
  [ITEM_PINE_SHIELD]: {
    name: 'PINE SHIELD',
    tagline: 'Protected',
    colour: '#2e9e7b',
    deepColour: '#17624c',
  },
  [ITEM_SAP_SLICK]: {
    name: 'SAP SLICK',
    tagline: 'Dropped!',
    colour: '#e8b93c',
    deepColour: '#a87c14',
  },
};

// Weighted deal: position 1 is defensive, position 8 is mostly boost.
export function dealItemForPosition(position, random) {
  const boostChance = 0.18 + (position - 1) * 0.085;   // 18% .. 78%
  const shieldChance = 0.52 - (position - 1) * 0.045;  // 52% .. 20%
  const roll = random();
  if (roll < boostChance) return ITEM_SUNBURST;
  if (roll < boostChance + shieldChance) return ITEM_PINE_SHIELD;
  return ITEM_SAP_SLICK;
}

// Checks whether a racer crossing distance z this frame runs over an item
// crate or a sap slick. Returns { pickedUp } / { hitSap } events for the
// caller to celebrate or suffer. Crates respawn a few seconds after use so
// the whole field can fight over the same row lap after lap.
export function checkRoadPickups(segments, racer, previousDistance, nowSeconds) {
  const events = { pickedUpCrate: false, hitSapSlick: false };
  const fromSegment = Math.floor(previousDistance / SEGMENT_LENGTH);
  const toSegment = Math.floor(racer.distance / SEGMENT_LENGTH);
  for (let s = fromSegment; s <= toSegment; s++) {
    const seg = segments[((s % segments.length) + segments.length) % segments.length];
    for (const box of seg.itemBoxes) {
      if (box.taken && nowSeconds >= box.respawnAt) box.taken = false;
      if (!box.taken && Math.abs(racer.x - box.lane) < 0.34) {
        box.taken = true;
        box.respawnAt = nowSeconds + 6;
        events.pickedUpCrate = true;
      }
    }
    for (let i = seg.sapSlicks.length - 1; i >= 0; i--) {
      const slick = seg.sapSlicks[i];
      if (slick.ownerId !== racer.id && Math.abs(racer.x - slick.lane) < 0.36) {
        seg.sapSlicks.splice(i, 1);
        events.hitSapSlick = true;
      }
    }
  }
  return events;
}

// Drops a sap slick on the road a kart-length behind the racer.
export function dropSapSlickBehind(segments, racer) {
  const behind = segmentAtDistance(segments, racer.distance - SEGMENT_LENGTH * 1.6);
  behind.sapSlicks.push({ lane: racer.x, ownerId: racer.id });
  if (behind.sapSlicks.length > 3) behind.sapSlicks.shift();
}

// Applies a used item to its owner. Returns a short event name so main.js
// can play the matching sound and banner message.
export function useHeldItem(segments, racer) {
  if (!racer.heldItem) return null;
  const item = racer.heldItem;
  racer.heldItem = null;
  if (item === ITEM_SUNBURST) {
    racer.boostSeconds = Math.max(racer.boostSeconds, 2.4);
    return 'sunburst-fired';
  }
  if (item === ITEM_PINE_SHIELD) {
    racer.shieldSeconds = Math.max(racer.shieldSeconds, 9);
    return 'shield-raised';
  }
  if (item === ITEM_SAP_SLICK) {
    dropSapSlickBehind(segments, racer);
    return 'sap-dropped';
  }
  return null;
}

// What happens when a racer meets sap or a hard bump: a shield absorbs it,
// otherwise the kart spins, scrubs speed and wobbles for two seconds.
export function applySpinOut(racer) {
  if (racer.shieldSeconds > 0) {
    racer.shieldSeconds = 0;
    return 'shield-absorbed';
  }
  if (racer.spinSeconds > 0) return 'already-spinning';
  racer.spinSeconds = 1.9;
  racer.speed *= 0.32;
  racer.boostSeconds = 0;
  return 'spun-out';
}
