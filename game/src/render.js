// render.js — everything the player sees in Sunrise Summit Karts.
//
// A segmented pseudo-3D road (projected segment by segment, far to near)
// under a hand-drawn dawn: a huge low sun, layered teal mountain
// silhouettes, a sea of cloud below the ridge, striped balloons, festival
// flag strings and pine forest. Karts are drawn as chunky rear-view
// sprites with helmets, spoilers, number plates and boost flames. The HUD
// is deliberately oversized — position, lap, speed and the held item must
// read at a glance, even shrunk to a thumbnail.

import {
  SEGMENT_LENGTH, ROAD_WIDTH, CAMERA_HEIGHT, CAMERA_DEPTH, PLAYER_Z,
  DRAW_DISTANCE, FOG_DENSITY, TOTAL_LAPS, segmentAtDistance, wrappedDelta,
} from './track.js';
import { MAX_SPEED, rankRacers } from './kart.js';
import { ITEM_CATALOGUE } from './items.js';

export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 800;

const PALETTE = {
  skyTop: '#79c7d4',
  skyMid: '#cdeac0',
  skyLow: '#ffe3ae',
  horizon: '#ffb36b',
  sunCore: '#fff3c4',
  sunEdge: '#ff9a3c',
  mountainFar: '#7fb3b0',
  mountainMid: '#4a8a86',
  mountainNear: '#2c665e',
  cloud: '#fff7e8',
  ridgeLight: '#3d9a7c',
  ridgeDark: '#348a6e',
  asphaltLight: '#f4e5c3',
  asphaltDark: '#ecd9b2',
  rumbleRed: '#d8402a',
  rumbleCream: '#fff6e0',
  laneLine: '#e88a3c',
  pineDark: '#17594a',
  pineMid: '#1f7a5e',
  pineLight: '#2e9e7b',
  ink: '#3a2418',
  cream: '#fff8ea',
  bannerRed: '#e8402a',
  bannerOrange: '#ff8a2a',
  bannerTeal: '#1f9e8f',
  fog: [255, 214, 160],
};

const FONT = '"Trebuchet MS", "Segoe UI", Verdana, sans-serif';

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function mixWithFog(hex, fogAmount) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = clamp(fogAmount, 0, 0.92);
  const mixed = [r, g, b].map((channel, i) => Math.round(channel + (PALETTE.fog[i] - channel) * f));
  return `rgb(${mixed[0]},${mixed[1]},${mixed[2]})`;
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function outlinedText(ctx, text, x, y, font, fill, outline, lineWidth, align = 'center') {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (outline) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = outline;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------------------
// The dawn sky: gradient, sun with halo, mountain layers, cloud sea, balloons
// ---------------------------------------------------------------------------

function drawMountainLayer(ctx, baseY, peakHeight, colour, offset, seed) {
  // A rolling ridge line: alternating summits and saddles with heights from
  // a fixed pseudo-random sequence, joined by curves so it reads as layered
  // mountains rather than a row of identical triangles.
  const span = VIEW_WIDTH + 320;
  const step = span / 11;
  const shift = ((offset % step) + step) % step;
  const points = [];
  for (let i = -1; i <= 12; i++) {
    const summit = i % 2 === 0;
    const variation = 0.5 + 0.5 * Math.sin(seed * 3.7 + i * 2.39) * Math.cos(seed + i * 1.31);
    const height = summit
      ? peakHeight * (0.62 + variation * 0.55)
      : peakHeight * (0.16 + variation * 0.22);
    points.push({ x: -160 + i * step - shift, y: baseY - height, summit });
  }
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-180, VIEW_HEIGHT);
  ctx.lineTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  ctx.lineTo(VIEW_WIDTH + 180, VIEW_HEIGHT);
  ctx.closePath();
  ctx.fill();
  // Pale dawn caps on the tallest summits.
  ctx.fillStyle = 'rgba(255,243,214,0.85)';
  for (const point of points) {
    if (!point.summit || baseY - point.y < peakHeight * 0.92) continue;
    const capW = peakHeight * 0.16;
    ctx.beginPath();
    ctx.moveTo(point.x - capW, point.y + peakHeight * 0.17);
    ctx.lineTo(point.x, point.y + 2);
    ctx.lineTo(point.x + capW, point.y + peakHeight * 0.17);
    ctx.lineTo(point.x + capW * 0.4, point.y + peakHeight * 0.11);
    ctx.lineTo(point.x, point.y + peakHeight * 0.19);
    ctx.lineTo(point.x - capW * 0.4, point.y + peakHeight * 0.11);
    ctx.closePath();
    ctx.fill();
  }
}

function drawBalloon(ctx, x, y, scale, stripeA, stripeB, bob) {
  const yy = y + Math.sin(bob) * 7;
  ctx.save();
  ctx.translate(x, yy);
  ctx.scale(scale, scale);
  // Envelope with vertical festival stripes.
  ctx.beginPath();
  ctx.ellipse(0, 0, 34, 42, 0, 0, Math.PI * 2);
  ctx.clip();
  const stripes = [stripeA, '#fff6e0', stripeB, '#fff6e0', stripeA];
  stripes.forEach((colour, i) => {
    ctx.fillStyle = colour;
    ctx.fillRect(-34 + i * 13.6, -44, 13.6, 88);
  });
  ctx.restore();
  ctx.save();
  ctx.translate(x, yy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = 'rgba(58,36,24,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-16, 34); ctx.lineTo(-9, 56);
  ctx.moveTo(16, 34); ctx.lineTo(9, 56);
  ctx.stroke();
  ctx.fillStyle = '#8a5a34';
  roundedRectPath(ctx, -11, 55, 22, 15, 3);
  ctx.fill();
  ctx.restore();
}

function drawDawnSky(ctx, state) {
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_HEIGHT * 0.72);
  sky.addColorStop(0, PALETTE.skyTop);
  sky.addColorStop(0.42, PALETTE.skyMid);
  sky.addColorStop(0.72, PALETTE.skyLow);
  sky.addColorStop(1, PALETTE.horizon);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);

  // The huge low sun, centre stage, with a warm halo and short rays.
  const sunX = VIEW_WIDTH * 0.5 - state.skyOffset * 0.35;
  const sunY = VIEW_HEIGHT * 0.46;
  const halo = ctx.createRadialGradient(sunX, sunY, 40, sunX, sunY, 360);
  halo.addColorStop(0, 'rgba(255,214,130,0.85)');
  halo.addColorStop(0.45, 'rgba(255,170,90,0.35)');
  halo.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 380, sunY - 380, 760, 760);
  ctx.save();
  ctx.translate(sunX, sunY);
  ctx.rotate(state.timeSeconds * 0.02);
  ctx.fillStyle = 'rgba(255,190,100,0.5)';
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.beginPath();
    ctx.moveTo(118, -13);
    ctx.lineTo(168, 0);
    ctx.lineTo(118, 13);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const sunDisc = ctx.createRadialGradient(sunX, sunY - 30, 20, sunX, sunY, 118);
  sunDisc.addColorStop(0, PALETTE.sunCore);
  sunDisc.addColorStop(0.75, '#ffd98a');
  sunDisc.addColorStop(1, PALETTE.sunEdge);
  ctx.fillStyle = sunDisc;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 116, 0, Math.PI * 2);
  ctx.fill();

  // Layered ridges sliding past at different rates (parallax).
  drawMountainLayer(ctx, VIEW_HEIGHT * 0.56, 190, PALETTE.mountainFar, state.skyOffset * 0.6, 3.1);
  drawMountainLayer(ctx, VIEW_HEIGHT * 0.62, 150, PALETTE.mountainMid, state.hillOffset * 1.4, 7.7);

  // Festival balloons drifting over the cloud sea.
  drawBalloon(ctx, 178 - state.skyOffset * 0.22, 196, 1.05, PALETTE.bannerRed, PALETTE.bannerOrange, state.timeSeconds * 0.7);
  drawBalloon(ctx, 1085 - state.skyOffset * 0.3, 158, 0.82, PALETTE.bannerTeal, PALETTE.bannerOrange, state.timeSeconds * 0.55 + 2);
  drawBalloon(ctx, 905 - state.skyOffset * 0.18, 268, 0.55, PALETTE.bannerOrange, PALETTE.bannerRed, state.timeSeconds * 0.8 + 4);

  drawMountainLayer(ctx, VIEW_HEIGHT * 0.665, 86, PALETTE.mountainNear, state.hillOffset * 3.2, 12.3);

  // The sea of cloud the ridge floats on: overlapping cream puffs lapping
  // at the base of the nearest mountains.
  ctx.fillStyle = PALETTE.cloud;
  for (let i = -1; i < 14; i++) {
    const cx = i * 108 - ((state.hillOffset * 2.2 % 108) + 108) % 108;
    const cy = VIEW_HEIGHT * 0.645 + Math.sin(i * 1.9) * 8;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 88, 27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + 46, cy + 13, 72, 21, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Road segments, roadside scenery, item crates and festival arches
// ---------------------------------------------------------------------------

function projectPoint(point, cameraX, cameraY, cameraZ, position) {
  point.camera.x = (point.world.x || 0) - cameraX;
  point.camera.y = (point.world.y || 0) - cameraY;
  point.camera.z = (point.world.z || 0) - position;
  point.screen.scale = CAMERA_DEPTH / Math.max(1, point.camera.z);
  point.screen.x = Math.round(VIEW_WIDTH / 2 + point.screen.scale * point.camera.x * VIEW_WIDTH / 2);
  point.screen.y = Math.round(VIEW_HEIGHT / 2 - point.screen.scale * point.camera.y * VIEW_HEIGHT / 2);
  point.screen.w = Math.round(point.screen.scale * ROAD_WIDTH * VIEW_WIDTH / 2);
}

function drawRoadSegment(ctx, segment) {
  const p1 = segment.p1.screen;
  const p2 = segment.p2.screen;
  const fog = segment.fog;
  const shade = segment.shade;

  // The teal ridge the road runs along, banded for speed sensation.
  ctx.fillStyle = mixWithFog(shade ? PALETTE.ridgeLight : PALETTE.ridgeDark, fog);
  ctx.fillRect(0, p2.y, VIEW_WIDTH, p1.y - p2.y);

  // Rumble strips: festival red and cream.
  const rumble1 = p1.w / 7;
  const rumble2 = p2.w / 7;
  polygon(ctx, p1.x - p1.w - rumble1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - rumble2, p2.y,
    mixWithFog(shade ? PALETTE.rumbleRed : PALETTE.rumbleCream, fog));
  polygon(ctx, p1.x + p1.w + rumble1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + rumble2, p2.y,
    mixWithFog(shade ? PALETTE.rumbleRed : PALETTE.rumbleCream, fog));

  // Cream asphalt.
  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y,
    mixWithFog(shade ? PALETTE.asphaltLight : PALETTE.asphaltDark, fog));

  // The chequered start / finish line.
  if (segment.index === 0 || segment.index === 1) {
    const squares = 8;
    for (let i = 0; i < squares; i++) {
      const t1 = -1 + (2 / squares) * i;
      const t2 = -1 + (2 / squares) * (i + 1);
      const dark = (i + segment.index) % 2 === 0;
      polygon(ctx,
        p1.x + p1.w * t1, p1.y, p1.x + p1.w * t2, p1.y,
        p2.x + p2.w * t2, p2.y, p2.x + p2.w * t1, p2.y,
        mixWithFog(dark ? '#33302c' : '#fffdf4', fog));
    }
    return;
  }

  // Lane dashes in burnt orange, on alternate bands.
  if (shade) {
    const lane1 = p1.w / 34;
    const lane2 = p2.w / 34;
    for (const laneX of [-1 / 3, 1 / 3]) {
      polygon(ctx,
        p1.x + p1.w * laneX - lane1, p1.y, p1.x + p1.w * laneX + lane1, p1.y,
        p2.x + p2.w * laneX + lane2, p2.y, p2.x + p2.w * laneX - lane2, p2.y,
        mixWithFog(PALETTE.laneLine, fog));
    }
  }
}

function drawPineTree(ctx, x, groundY, height, tint) {
  const trunkW = height * 0.055;
  ctx.fillStyle = '#6e4526';
  ctx.fillRect(x - trunkW / 2, groundY - height * 0.16, trunkW, height * 0.16);
  const layers = [
    { w: 0.52, y: 0.10, colour: PALETTE.pineDark },
    { w: 0.42, y: 0.34, colour: PALETTE.pineMid },
    { w: 0.31, y: 0.56, colour: tint > 0.5 ? PALETTE.pineLight : PALETTE.pineMid },
    { w: 0.19, y: 0.76, colour: PALETTE.pineLight },
  ];
  for (const layer of layers) {
    const halfW = height * layer.w / 2;
    const baseY = groundY - height * layer.y;
    const topY = baseY - height * 0.34;
    ctx.fillStyle = layer.colour;
    ctx.beginPath();
    ctx.moveTo(x - halfW, baseY);
    ctx.lineTo(x, topY);
    ctx.lineTo(x + halfW, baseY);
    ctx.closePath();
    ctx.fill();
    // Dawn rim light on the sunward edge.
    ctx.strokeStyle = 'rgba(255,170,90,0.65)';
    ctx.lineWidth = Math.max(1, height * 0.012);
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x + halfW, baseY);
    ctx.stroke();
  }
}

function drawRoadsideSprite(ctx, sprite, destX, destY, scale) {
  const unit = scale * VIEW_WIDTH / 2; // pixels per world unit at this depth
  if (sprite.kind === 'pine') {
    drawPineTree(ctx, destX, destY, unit * 2500 * sprite.scale, sprite.tint);
  } else if (sprite.kind === 'rock') {
    const w = unit * 900 * sprite.scale;
    const h = w * 0.55;
    ctx.fillStyle = '#8d8578';
    ctx.beginPath();
    ctx.moveTo(destX - w / 2, destY);
    ctx.lineTo(destX - w * 0.28, destY - h);
    ctx.lineTo(destX + w * 0.12, destY - h * 1.15);
    ctx.lineTo(destX + w / 2, destY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,220,170,0.5)';
    ctx.beginPath();
    ctx.moveTo(destX - w * 0.28, destY - h);
    ctx.lineTo(destX + w * 0.12, destY - h * 1.15);
    ctx.lineTo(destX + w * 0.2, destY - h * 0.55);
    ctx.lineTo(destX - w * 0.1, destY - h * 0.5);
    ctx.closePath();
    ctx.fill();
  } else if (sprite.kind === 'lantern') {
    const h = unit * 1250;
    ctx.strokeStyle = '#5a3d24';
    ctx.lineWidth = Math.max(1.5, unit * 55);
    ctx.beginPath();
    ctx.moveTo(destX, destY);
    ctx.lineTo(destX, destY - h);
    ctx.stroke();
    const glow = ctx.createRadialGradient(destX, destY - h, 1, destX, destY - h, unit * 330);
    glow.addColorStop(0, 'rgba(255,220,140,0.95)');
    glow.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(destX, destY - h, unit * 330, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffdf8a';
    ctx.beginPath();
    ctx.ellipse(destX, destY - h, unit * 105, unit * 135, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.bannerRed;
    ctx.lineWidth = Math.max(1, unit * 30);
    ctx.stroke();
  } else if (sprite.kind === 'crowd') {
    const h = Math.min(unit * 860, 168);
    const colours = ['#e8402a', '#ff8a2a', '#1f9e8f', '#f5c542', '#2a7fd4', '#e85d9e'];
    for (let i = 0; i < 6; i++) {
      const cx = destX + (i - 2.5) * h * 0.34;
      const bounce = Math.abs(Math.sin(i * 2.1)) * h * 0.06;
      ctx.fillStyle = colours[(i + Math.floor(sprite.tint * 6)) % colours.length];
      roundedRectPath(ctx, cx - h * 0.13, destY - h * 0.52 - bounce, h * 0.26, h * 0.52, h * 0.09);
      ctx.fill();
      ctx.fillStyle = '#f2c79b';
      ctx.beginPath();
      ctx.arc(cx, destY - h * 0.66 - bounce, h * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// A glowing pickup crate with a little sun emblem, bobbing over the asphalt.
function drawItemCrate(ctx, destX, destY, scale, timeSeconds, lane) {
  const unit = scale * VIEW_WIDTH / 2;
  const size = unit * 780;
  if (size < 4) return;
  const bob = Math.sin(timeSeconds * 3.2 + lane * 5) * size * 0.07;
  const cy = destY - size * 0.62 + bob;
  // Ground glow.
  ctx.fillStyle = 'rgba(255,190,80,0.35)';
  ctx.beginPath();
  ctx.ellipse(destX, destY - size * 0.04, size * 0.55, size * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  const crate = ctx.createLinearGradient(destX, cy - size / 2, destX, cy + size / 2);
  crate.addColorStop(0, '#ffd98a');
  crate.addColorStop(0.55, '#ffb84d');
  crate.addColorStop(1, '#f08a2a');
  ctx.fillStyle = crate;
  roundedRectPath(ctx, destX - size / 2, cy - size / 2, size, size, size * 0.16);
  ctx.fill();
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = Math.max(1.5, size * 0.055);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(184,90,20,0.8)';
  ctx.lineWidth = Math.max(1, size * 0.035);
  roundedRectPath(ctx, destX - size * 0.36, cy - size * 0.36, size * 0.72, size * 0.72, size * 0.1);
  ctx.stroke();
  drawSunEmblem(ctx, destX, cy, size * 0.24, '#fff8ea', '#e8402a');
}

function drawSunEmblem(ctx, x, y, radius, fill, edge) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = edge;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(radius * 1.05, -radius * 0.22);
    ctx.lineTo(radius * 1.55, 0);
    ctx.lineTo(radius * 1.05, radius * 0.22);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSapSlick(ctx, destX, destY, scale) {
  const unit = scale * VIEW_WIDTH / 2;
  const w = unit * 1050;
  if (w < 5) return;
  ctx.fillStyle = 'rgba(196,138,20,0.9)';
  ctx.beginPath();
  ctx.ellipse(destX, destY - w * 0.03, w / 2, w * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,226,140,0.85)';
  ctx.beginPath();
  ctx.ellipse(destX - w * 0.14, destY - w * 0.055, w * 0.2, w * 0.035, -0.2, 0, Math.PI * 2);
  ctx.fill();
}

// Festival flags strung across the road, or the big start gantry.
function drawBannerArch(ctx, segment, isGantry) {
  const p = segment.p1.screen;
  const unit = p.scale * VIEW_WIDTH / 2;
  const height = unit * (isGantry ? 2650 : 2050);
  if (height < 14) return;
  const leftX = p.x - p.w * 1.22;
  const rightX = p.x + p.w * 1.22;
  const topY = p.y - height;
  ctx.strokeStyle = '#6e4526';
  ctx.lineWidth = Math.max(2, unit * 70);
  ctx.beginPath();
  ctx.moveTo(leftX, p.y);
  ctx.lineTo(leftX, topY);
  ctx.moveTo(rightX, p.y);
  ctx.lineTo(rightX, topY);
  ctx.stroke();

  if (isGantry) {
    // Chequered beam with a cream name board.
    const beamH = height * 0.17;
    const squares = 16;
    for (let i = 0; i < squares; i++) {
      const sx = leftX + ((rightX - leftX) / squares) * i;
      ctx.fillStyle = i % 2 ? '#33302c' : '#fffdf4';
      ctx.fillRect(sx, topY, (rightX - leftX) / squares + 1, beamH * 0.45);
      ctx.fillStyle = i % 2 ? '#fffdf4' : '#33302c';
      ctx.fillRect(sx, topY + beamH * 0.45, (rightX - leftX) / squares + 1, beamH * 0.45);
    }
    const boardW = (rightX - leftX) * 0.62;
    const boardH = beamH * 1.5;
    ctx.fillStyle = PALETTE.cream;
    roundedRectPath(ctx, p.x - boardW / 2, topY + beamH * 0.95, boardW, boardH, boardH * 0.22);
    ctx.fill();
    ctx.strokeStyle = PALETTE.bannerRed;
    ctx.lineWidth = Math.max(2, boardH * 0.07);
    ctx.stroke();
    if (boardH > 17) {
      const boardFontSize = Math.min(boardH * 0.58, boardW * 0.104);
      outlinedText(ctx, 'SUNRISE SUMMIT', p.x, topY + beamH * 0.95 + boardH / 2,
        `900 ${boardFontSize}px ${FONT}`, PALETTE.bannerRed, null, 0);
    }
  }

  // The sagging string of triangular flags.
  const stringY = topY + (isGantry ? height * 0.34 : 0);
  const sag = height * 0.13;
  ctx.strokeStyle = 'rgba(58,36,24,0.6)';
  ctx.lineWidth = Math.max(1, unit * 26);
  ctx.beginPath();
  ctx.moveTo(leftX, stringY);
  ctx.quadraticCurveTo(p.x, stringY + sag * 2, rightX, stringY);
  ctx.stroke();
  const flagColours = [PALETTE.bannerRed, PALETTE.bannerOrange, PALETTE.bannerTeal, '#f5c542'];
  const flagCount = 13;
  for (let i = 0; i < flagCount; i++) {
    const t = (i + 0.5) / flagCount;
    const fx = leftX + (rightX - leftX) * t;
    const fy = stringY + sag * 2 * (1 - Math.pow(2 * t - 1, 2)) * 0.92;
    const fw = (rightX - leftX) / flagCount * 0.82;
    const fh = height * 0.13;
    ctx.fillStyle = flagColours[i % flagColours.length];
    ctx.beginPath();
    ctx.moveTo(fx - fw / 2, fy);
    ctx.lineTo(fx + fw / 2, fy);
    ctx.lineTo(fx, fy + fh);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// The karts themselves: chunky rear-view sprites with real character
// ---------------------------------------------------------------------------

function drawKart(ctx, racer, centreX, groundY, width, timeSeconds, options = {}) {
  const w = width;
  const h = w * 0.74;
  const bounce = Math.abs(Math.sin(timeSeconds * 17 + racer.bouncePhase)) * h * 0.016 * (options.bounce ?? 1);
  const tilt = (options.tilt ?? racer.steerVisual * 0.05) + (racer.drifting ? racer.driftDirection * 0.09 : 0);
  const spinAngle = racer.spinSeconds > 0 ? Math.sin((1.9 - racer.spinSeconds) * 9) * 0.85 : 0;

  ctx.save();
  ctx.translate(centreX, groundY - h * 0.42);
  ctx.rotate(tilt + spinAngle);
  ctx.translate(-centreX, -(groundY - h * 0.42));

  // Soft shadow on the cream asphalt.
  ctx.fillStyle = 'rgba(90,50,20,0.32)';
  ctx.beginPath();
  ctx.ellipse(centreX, groundY - h * 0.015, w * 0.52, h * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();

  const baseY = groundY - bounce;

  // Boost flames first, so the kart body overlaps their roots.
  if (racer.boostSeconds > 0) {
    for (const side of [-1, 1]) {
      const flameX = centreX + side * w * 0.13;
      const flameY = baseY - h * 0.13;
      const flicker = 0.85 + Math.sin(timeSeconds * 42 + side * 2) * 0.3;
      const flameLength = h * 0.52 * flicker;
      const flame = ctx.createLinearGradient(flameX, flameY, flameX, flameY + flameLength);
      flame.addColorStop(0, '#fff3c4');
      flame.addColorStop(0.4, '#ffb84d');
      flame.addColorStop(1, 'rgba(232,64,42,0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(flameX - w * 0.055, flameY);
      ctx.quadraticCurveTo(flameX, flameY + flameLength, flameX + w * 0.055, flameY);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Rear wheels: big, black, cream-hubbed. Front wheels peek out ahead.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#2b2622';
    roundedRectPath(ctx, centreX + side * w * 0.40 - w * 0.105, baseY - h * 0.40, w * 0.21, h * 0.40, w * 0.07);
    ctx.fill();
    ctx.fillStyle = '#f7ead0';
    ctx.beginPath();
    ctx.arc(centreX + side * w * 0.40, baseY - h * 0.20, w * 0.052, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = racer.kartColour;
    ctx.beginPath();
    ctx.arc(centreX + side * w * 0.40, baseY - h * 0.20, w * 0.026, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a332e';
    roundedRectPath(ctx, centreX + side * w * 0.335 - w * 0.06, baseY - h * 0.52, w * 0.12, h * 0.26, w * 0.045);
    ctx.fill();
  }

  // Spoiler wing behind the driver, on two struts.
  ctx.fillStyle = racer.kartDeepColour;
  ctx.fillRect(centreX - w * 0.30, baseY - h * 0.66, w * 0.055, h * 0.20);
  ctx.fillRect(centreX + w * 0.245, baseY - h * 0.66, w * 0.055, h * 0.20);
  roundedRectPath(ctx, centreX - w * 0.44, baseY - h * 0.74, w * 0.88, h * 0.115, h * 0.05);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,246,224,0.9)';
  ctx.fillRect(centreX - w * 0.44, baseY - h * 0.74, w * 0.88, h * 0.032);

  // Bodywork: side pods and the rounded rear deck.
  const body = ctx.createLinearGradient(centreX, baseY - h * 0.62, centreX, baseY);
  body.addColorStop(0, racer.kartColour);
  body.addColorStop(1, racer.kartDeepColour);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(centreX - w * 0.40, baseY - h * 0.10);
  ctx.quadraticCurveTo(centreX - w * 0.44, baseY - h * 0.46, centreX - w * 0.26, baseY - h * 0.55);
  ctx.lineTo(centreX + w * 0.26, baseY - h * 0.55);
  ctx.quadraticCurveTo(centreX + w * 0.44, baseY - h * 0.46, centreX + w * 0.40, baseY - h * 0.10);
  ctx.quadraticCurveTo(centreX, baseY + h * 0.015, centreX - w * 0.40, baseY - h * 0.10);
  ctx.closePath();
  ctx.fill();
  // Cream racing stripe over the deck.
  ctx.fillStyle = 'rgba(255,246,224,0.92)';
  ctx.beginPath();
  ctx.moveTo(centreX - w * 0.075, baseY - h * 0.55);
  ctx.lineTo(centreX + w * 0.075, baseY - h * 0.55);
  ctx.lineTo(centreX + w * 0.105, baseY - h * 0.08);
  ctx.lineTo(centreX - w * 0.105, baseY - h * 0.08);
  ctx.closePath();
  ctx.fill();

  // Number plate and twin exhausts.
  ctx.fillStyle = '#fffdf4';
  roundedRectPath(ctx, centreX - w * 0.115, baseY - h * 0.40, w * 0.23, h * 0.24, w * 0.035);
  ctx.fill();
  ctx.strokeStyle = racer.kartDeepColour;
  ctx.lineWidth = Math.max(1.5, w * 0.012);
  ctx.stroke();
  if (w > 56) {
    outlinedText(ctx, String(racer.id + 1), centreX, baseY - h * 0.275,
      `900 ${h * 0.21}px ${FONT}`, racer.kartDeepColour, null, 0);
  }
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#57504a';
    ctx.beginPath();
    ctx.arc(centreX + side * w * 0.13, baseY - h * 0.10, w * 0.042, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#241f1c';
    ctx.beginPath();
    ctx.arc(centreX + side * w * 0.13, baseY - h * 0.10, w * 0.024, 0, Math.PI * 2);
    ctx.fill();
  }

  // Seat, driver torso and arms reaching for the wheel.
  ctx.fillStyle = '#43302a';
  roundedRectPath(ctx, centreX - w * 0.20, baseY - h * 0.72, w * 0.40, h * 0.34, w * 0.09);
  ctx.fill();
  ctx.fillStyle = racer.kartDeepColour;
  roundedRectPath(ctx, centreX - w * 0.155, baseY - h * 0.68, w * 0.31, h * 0.30, w * 0.08);
  ctx.fill();
  ctx.strokeStyle = racer.kartDeepColour;
  ctx.lineWidth = w * 0.075;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(centreX + side * w * 0.14, baseY - h * 0.62);
    ctx.quadraticCurveTo(centreX + side * w * 0.27, baseY - h * 0.60, centreX + side * w * 0.20, baseY - h * 0.50);
    ctx.stroke();
    ctx.fillStyle = '#f2c79b';
    ctx.beginPath();
    ctx.arc(centreX + side * w * 0.20, baseY - h * 0.50, w * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }

  // Helmet with a racing stripe and a dawn glint.
  const helmetY = baseY - h * 0.84;
  const helmetR = w * 0.165;
  ctx.fillStyle = racer.helmetColour;
  ctx.beginPath();
  ctx.arc(centreX, helmetY, helmetR, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(centreX, helmetY, helmetR, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = racer.stripeColour;
  ctx.fillRect(centreX - helmetR * 0.30, helmetY - helmetR, helmetR * 0.60, helmetR * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(centreX - helmetR * 0.42, helmetY - helmetR * 0.45, helmetR * 0.34, helmetR * 0.18, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(58,36,24,0.35)';
  ctx.lineWidth = Math.max(1, w * 0.008);
  ctx.beginPath();
  ctx.arc(centreX, helmetY, helmetR, 0, Math.PI * 2);
  ctx.stroke();

  // Pine shield bubble.
  if (racer.shieldSeconds > 0) {
    ctx.fillStyle = 'rgba(46,158,123,0.16)';
    ctx.strokeStyle = 'rgba(46,158,123,0.75)';
    ctx.lineWidth = Math.max(2, w * 0.016);
    ctx.beginPath();
    ctx.ellipse(centreX, baseY - h * 0.46, w * 0.60, h * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.ellipse(centreX, baseY - h * 0.46, w * 0.60, h * 0.62, 0, Math.PI * 1.15, Math.PI * 1.55);
    ctx.stroke();
  }

  ctx.restore();

  // Name tag for rivals big enough to read.
  if (options.nameTag && w > 84) {
    const tagY = groundY - h * 1.13;
    ctx.font = `900 ${Math.max(13, w * 0.105)}px ${FONT}`;
    const tagW = ctx.measureText(racer.name).width + 20;
    ctx.fillStyle = 'rgba(58,36,24,0.72)';
    roundedRectPath(ctx, centreX - tagW / 2, tagY - w * 0.075, tagW, w * 0.15, w * 0.07);
    ctx.fill();
    outlinedText(ctx, racer.name, centreX, tagY, ctx.font, '#fff8ea', null, 0);
  }
}

// ---------------------------------------------------------------------------
// Assembling one frame of the race
// ---------------------------------------------------------------------------

export function drawRaceScene(ctx, state) {
  drawDawnSky(ctx, state);
  const { segments, trackLength, player } = state;
  const position = state.cameraDistance;
  const baseSegment = segmentAtDistance(segments, position);
  const basePercent = (((position % SEGMENT_LENGTH) + SEGMENT_LENGTH) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const cameraPull = state.cameraPull ?? PLAYER_Z;
  const playerSegment = segmentAtDistance(segments, position + cameraPull);
  const playerPercent = ((((position + cameraPull) % SEGMENT_LENGTH) + SEGMENT_LENGTH) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerY = playerSegment.p1.world.y + (playerSegment.p2.world.y - playerSegment.p1.world.y) * playerPercent;
  const cameraHeight = CAMERA_HEIGHT + (state.cameraHeightExtra || 0);
  const cameraX = state.cameraLateral * ROAD_WIDTH;

  // Which racers stand on which segment, for back-to-front drawing.
  const racersBySegment = new Map();
  for (const racer of state.racers) {
    if (racer.isPlayer && !state.projectPlayerKart) continue;
    const delta = wrappedDelta(trackLength, position, racer.distance);
    if (delta < SEGMENT_LENGTH * 0.4 || delta > DRAW_DISTANCE * SEGMENT_LENGTH) continue;
    const segIndex = segmentAtDistance(segments, racer.distance).index;
    if (!racersBySegment.has(segIndex)) racersBySegment.set(segIndex, []);
    racersBySegment.get(segIndex).push({ racer, delta });
  }

  let maxY = VIEW_HEIGHT;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  const drawnSegments = [];

  for (let n = 0; n < DRAW_DISTANCE; n++) {
    const segment = segments[(baseSegment.index + n) % segments.length];
    segment.looped = segment.index < baseSegment.index;
    segment.fog = 1 - Math.exp(-FOG_DENSITY * Math.pow(n / DRAW_DISTANCE, 2) * 2.2);
    segment.clip = maxY;
    const loopOffset = segment.looped ? trackLength : 0;
    projectPoint(segment.p1, cameraX - x, playerY + cameraHeight, 0, position - loopOffset);
    projectPoint(segment.p2, cameraX - x - dx, playerY + cameraHeight, 0, position - loopOffset);
    x += dx;
    dx += segment.curve;
    if (segment.p1.camera.z <= CAMERA_DEPTH || segment.p2.screen.y >= segment.p1.screen.y || segment.p2.screen.y >= maxY) {
      continue;
    }
    drawRoadSegment(ctx, segment);
    drawnSegments.push(segment);
    maxY = segment.p1.screen.y;
  }

  // Scenery, crates, arches and rival karts, far to near.
  for (let n = drawnSegments.length - 1; n >= 0; n--) {
    const segment = drawnSegments[n];
    const p = segment.p1.screen;
    ctx.save();
    if (segment.clip < VIEW_HEIGHT) {
      ctx.beginPath();
      ctx.rect(0, 0, VIEW_WIDTH, segment.clip);
      ctx.clip();
    }
    for (const sprite of segment.sprites) {
      const destX = p.x + p.scale * sprite.offset * ROAD_WIDTH * VIEW_WIDTH / 2;
      if (destX < -420 || destX > VIEW_WIDTH + 420) continue;
      ctx.globalAlpha = 1 - segment.fog * 0.5;
      drawRoadsideSprite(ctx, sprite, destX, p.y, p.scale);
      ctx.globalAlpha = 1;
    }
    for (const slick of segment.sapSlicks) {
      const destX = p.x + p.scale * slick.lane * ROAD_WIDTH * VIEW_WIDTH / 2;
      drawSapSlick(ctx, destX, p.y, p.scale);
    }
    for (const box of segment.itemBoxes) {
      if (box.taken) continue;
      const destX = p.x + p.scale * box.lane * ROAD_WIDTH * VIEW_WIDTH / 2;
      drawItemCrate(ctx, destX, p.y, p.scale, state.timeSeconds, box.lane);
    }
    if (segment.banner) drawBannerArch(ctx, segment, false);
    if (segment.gantry) drawBannerArch(ctx, segment, true);

    const here = racersBySegment.get(segment.index);
    if (here) {
      here.sort((a, b) => b.delta - a.delta);
      for (const { racer } of here) {
        const percent = (((racer.distance % SEGMENT_LENGTH) + SEGMENT_LENGTH) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
        const scale = segment.p1.screen.scale + (segment.p2.screen.scale - segment.p1.screen.scale) * percent;
        const roadX = segment.p1.screen.x + (segment.p2.screen.x - segment.p1.screen.x) * percent;
        const roadY = segment.p1.screen.y + (segment.p2.screen.y - segment.p1.screen.y) * percent;
        const destX = roadX + scale * racer.x * ROAD_WIDTH * VIEW_WIDTH / 2;
        const kartWidth = clamp(scale * 860 * VIEW_WIDTH / 2, 6, 430);
        ctx.globalAlpha = 1 - segment.fog * 0.35;
        drawKart(ctx, racer, destX, roadY, kartWidth, state.timeSeconds, { nameTag: !state.projectPlayerKart });
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  // Drift smoke and boost sparks, in screen space around the player kart.
  for (const particle of state.particles) {
    ctx.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1) * 0.75;
    ctx.fillStyle = particle.colour;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The player's own kart, big at the bottom of the frame while racing.
  if (!state.projectPlayerKart) {
    const speedPercent = player.speed / MAX_SPEED;
    const kartWidth = 322 + speedPercent * 14;
    const kartX = VIEW_WIDTH / 2 + player.steerVisual * 34;
    const kartY = VIEW_HEIGHT - 26 + speedPercent * 8;
    drawKart(ctx, player, kartX, kartY, kartWidth, state.timeSeconds, {
      bounce: 0.4 + speedPercent,
    });
    state.playerScreenX = kartX;
    state.playerScreenY = kartY;
  }

  // Speed lines streaming past while boosting.
  if (player.boostSeconds > 0 && !state.projectPlayerKart) {
    ctx.strokeStyle = 'rgba(255,248,234,0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2 + state.timeSeconds * 2.4;
      const inner = 430 + Math.sin(state.timeSeconds * 31 + i * 7) * 60;
      const cx = VIEW_WIDTH / 2 + Math.cos(angle) * inner * 1.25;
      const cy = VIEW_HEIGHT * 0.52 + Math.sin(angle) * inner * 0.72;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * 74, cy + Math.sin(angle) * 44);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// HUD: position, lap, clock, minimap, speed and the held-item slot
// ---------------------------------------------------------------------------

function drawHudPill(ctx, x, y, width, height) {
  ctx.fillStyle = 'rgba(255,248,234,0.92)';
  roundedRectPath(ctx, x, y, width, height, height * 0.32);
  ctx.fill();
  ctx.strokeStyle = PALETTE.bannerRed;
  ctx.lineWidth = 4;
  ctx.stroke();
}

function formatRaceTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function drawItemIcon(ctx, item, x, y, size) {
  const catalogue = ITEM_CATALOGUE[item];
  if (item === 'sunburst') {
    drawSunEmblem(ctx, x, y, size * 0.30, '#fff3c4', catalogue.colour);
  } else if (item === 'pine-shield') {
    ctx.fillStyle = catalogue.colour;
    ctx.beginPath();
    ctx.moveTo(x, y - size * 0.42);
    ctx.quadraticCurveTo(x + size * 0.36, y - size * 0.30, x + size * 0.34, y + size * 0.02);
    ctx.quadraticCurveTo(x + size * 0.30, y + size * 0.34, x, y + size * 0.46);
    ctx.quadraticCurveTo(x - size * 0.30, y + size * 0.34, x - size * 0.34, y + size * 0.02);
    ctx.quadraticCurveTo(x - size * 0.36, y - size * 0.30, x, y - size * 0.42);
    ctx.fill();
    drawPineTree(ctx, x, y + size * 0.30, size * 0.62, 1);
  } else if (item === 'sap-slick') {
    ctx.fillStyle = catalogue.colour;
    ctx.beginPath();
    ctx.ellipse(x, y + size * 0.16, size * 0.40, size * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0b8';
    ctx.beginPath();
    ctx.ellipse(x - size * 0.12, y + size * 0.10, size * 0.16, size * 0.05, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = catalogue.deepColour;
    ctx.beginPath();
    ctx.moveTo(x, y - size * 0.44);
    ctx.quadraticCurveTo(x + size * 0.17, y - size * 0.08, x + size * 0.13, y + size * 0.06);
    ctx.quadraticCurveTo(x, y + size * 0.16, x - size * 0.13, y + size * 0.06);
    ctx.quadraticCurveTo(x - size * 0.17, y - size * 0.08, x, y - size * 0.44);
    ctx.fill();
  }
}

function drawMinimap(ctx, state, x, y, size) {
  ctx.fillStyle = 'rgba(58,36,24,0.55)';
  roundedRectPath(ctx, x, y, size, size * 0.86, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,248,234,0.85)';
  ctx.lineWidth = 3;
  ctx.stroke();
  const pad = size * 0.11;
  const toScreen = (point) => ({
    x: x + pad + point.x * (size - pad * 2),
    y: y + pad * 0.8 + point.y * (size * 0.86 - pad * 1.6),
  });
  ctx.strokeStyle = '#fff8ea';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  state.minimap.forEach((point, i) => {
    const s = toScreen(point);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.stroke();
  // Start line tick.
  const start = toScreen(state.minimap[0]);
  ctx.fillStyle = PALETTE.bannerRed;
  ctx.fillRect(start.x - 3, start.y - 8, 6, 16);
  // Every kart as a dot in its own colour; the player ringed in white.
  for (const racer of state.racers) {
    const wrapped = ((racer.distance % state.trackLength) + state.trackLength) % state.trackLength;
    const pointIndex = Math.floor(wrapped / SEGMENT_LENGTH / 4) % state.minimap.length;
    const s = toScreen(state.minimap[pointIndex]);
    ctx.fillStyle = racer.kartColour;
    ctx.beginPath();
    ctx.arc(s.x, s.y, racer.isPlayer ? 8 : 5.5, 0, Math.PI * 2);
    ctx.fill();
    if (racer.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
}

export function drawRaceHud(ctx, state) {
  const { player } = state;
  const position = rankRacers(state.racers).indexOf(player) + 1;
  const lap = clamp(Math.floor(Math.max(0, player.distance) / state.trackLength) + 1, 1, TOTAL_LAPS);

  // Position, huge, top left.
  drawHudPill(ctx, 26, 24, 196, 104);
  outlinedText(ctx, `${position}`, 86, 66, `900 72px ${FONT}`, PALETTE.bannerRed, null, 0);
  outlinedText(ctx, '/ 8', 168, 76, `900 40px ${FONT}`, PALETTE.ink, null, 0);
  outlinedText(ctx, position === 1 ? 'LEADING!' : 'POSITION', 124, 112, `900 21px ${FONT}`, PALETTE.ink, null, 0);

  // Lap and race clock, top centre.
  drawHudPill(ctx, VIEW_WIDTH / 2 - 168, 24, 336, 104);
  outlinedText(ctx, `LAP ${lap}/${TOTAL_LAPS}`, VIEW_WIDTH / 2, 62, `900 52px ${FONT}`, PALETTE.ink, null, 0);
  outlinedText(ctx, formatRaceTime(state.raceSeconds), VIEW_WIDTH / 2, 108, `900 30px ${FONT}`, '#b85a14', null, 0);

  // Minimap, top right.
  drawMinimap(ctx, state, VIEW_WIDTH - 236, 24, 210);

  // Held item slot, bottom left, with its key hint.
  const slotX = 26, slotY = VIEW_HEIGHT - 176, slotSize = 128;
  ctx.fillStyle = player.heldItem ? 'rgba(255,248,234,0.95)' : 'rgba(58,36,24,0.45)';
  roundedRectPath(ctx, slotX, slotY, slotSize, slotSize, 24);
  ctx.fill();
  ctx.strokeStyle = player.heldItem ? ITEM_CATALOGUE[player.heldItem].colour : 'rgba(255,248,234,0.6)';
  ctx.lineWidth = 6;
  ctx.stroke();
  if (player.heldItem) {
    drawItemIcon(ctx, player.heldItem, slotX + slotSize / 2, slotY + slotSize * 0.42, 92);
    outlinedText(ctx, ITEM_CATALOGUE[player.heldItem].name, slotX + slotSize / 2, slotY + slotSize * 0.86,
      `900 21px ${FONT}`, PALETTE.ink, null, 0);
    ctx.fillStyle = PALETTE.bannerRed;
    roundedRectPath(ctx, slotX + slotSize - 30, slotY - 16, 46, 36, 10);
    ctx.fill();
    outlinedText(ctx, 'E', slotX + slotSize - 7, slotY + 3, `900 24px ${FONT}`, '#fff8ea', null, 0);
  } else {
    outlinedText(ctx, 'ITEM', slotX + slotSize / 2, slotY + slotSize / 2 - 14, `900 26px ${FONT}`, 'rgba(255,248,234,0.85)', null, 0);
    outlinedText(ctx, 'grab a crate', slotX + slotSize / 2, slotY + slotSize / 2 + 20, `700 19px ${FONT}`, 'rgba(255,248,234,0.75)', null, 0);
  }
  if (player.shieldSeconds > 0) {
    outlinedText(ctx, `SHIELD ${Math.ceil(player.shieldSeconds)}s`, slotX + slotSize / 2, slotY - 26,
      `900 24px ${FONT}`, '#17624c', '#fff8ea', 5);
  }

  // Speedometer, bottom right.
  const kmh = Math.round((player.speed / MAX_SPEED) * 148);
  drawHudPill(ctx, VIEW_WIDTH - 262, VIEW_HEIGHT - 150, 236, 124);
  outlinedText(ctx, `${kmh}`, VIEW_WIDTH - 178, VIEW_HEIGHT - 96, `900 72px ${FONT}`,
    player.boostSeconds > 0 ? PALETTE.bannerOrange : PALETTE.ink, null, 0);
  outlinedText(ctx, 'km/h', VIEW_WIDTH - 82, VIEW_HEIGHT - 76, `900 28px ${FONT}`, PALETTE.ink, null, 0);
  // Boost / drift charge bar under the number.
  const barX = VIEW_WIDTH - 240, barY = VIEW_HEIGHT - 52, barW = 192;
  ctx.fillStyle = 'rgba(58,36,24,0.25)';
  roundedRectPath(ctx, barX, barY, barW, 14, 7);
  ctx.fill();
  const charge = player.boostSeconds > 0 ? 1 : clamp(player.driftCharge / 1.2, 0, 1);
  if (charge > 0) {
    ctx.fillStyle = player.boostSeconds > 0 ? PALETTE.bannerOrange : '#2a7fd4';
    roundedRectPath(ctx, barX, barY, barW * charge, 14, 7);
    ctx.fill();
  }

  // Centre banner messages: FINAL LAP!, SUNBURST!, and friends.
  if (state.bannerMessage && state.timeSeconds < state.bannerUntil) {
    const bannerAge = state.timeSeconds - (state.bannerStartedAt ?? 0);
    const pop = 1 + Math.max(0, 0.22 - bannerAge) * 1.1;
    outlinedText(ctx, state.bannerMessage, VIEW_WIDTH / 2, 218,
      `900 ${Math.round(72 * pop)}px ${FONT}`, '#fff8ea', PALETTE.bannerRed, 14);
  }
  if (state.muted) {
    outlinedText(ctx, 'MUTED (M)', VIEW_WIDTH - 130, 176, `900 22px ${FONT}`, '#fff8ea', PALETTE.ink, 5);
  }
}

// ---------------------------------------------------------------------------
// Cover, countdown, pause and finish overlays
// ---------------------------------------------------------------------------

export function drawCoverOverlay(ctx, state) {
  // Title block: one hook, readable in two seconds at thumbnail size.
  outlinedText(ctx, 'SUNRISE SUMMIT', VIEW_WIDTH / 2, 86, `900 104px ${FONT}`, '#fff8ea', PALETTE.bannerRed, 18);
  outlinedText(ctx, 'K A R T S', VIEW_WIDTH / 2, 176, `900 84px ${FONT}`, '#ffd98a', '#b84a14', 15);
  outlinedText(ctx, 'Dawn racing above the clouds — drift, boost, finish first!',
    VIEW_WIDTH / 2, 240, `700 30px ${FONT}`, '#fff8ea', 'rgba(58,36,24,0.85)', 7);

  // START button, bottom right, clear of the grid.
  const button = state.startButton;
  const pulse = 1 + Math.sin(state.timeSeconds * 4) * 0.025;
  ctx.save();
  ctx.translate(button.x + button.w / 2, button.y + button.h / 2);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = PALETTE.bannerRed;
  roundedRectPath(ctx, -button.w / 2, -button.h / 2, button.w, button.h, button.h / 2);
  ctx.fill();
  ctx.strokeStyle = '#fff8ea';
  ctx.lineWidth = 6;
  ctx.stroke();
  outlinedText(ctx, '▶  START RACE', 0, 2, `900 44px ${FONT}`, '#fff8ea', null, 0);
  ctx.restore();

  // Controls card, bottom left.
  ctx.fillStyle = 'rgba(58,36,24,0.68)';
  roundedRectPath(ctx, 26, VIEW_HEIGHT - 158, 452, 132, 20);
  ctx.fill();
  const lines = [
    '↑ / W  accelerate      ↓ / S  brake',
    '← → / A D  steer       SHIFT  drift → boost',
    'E  use item            P  pause    M  mute',
  ];
  lines.forEach((line, i) => {
    outlinedText(ctx, line, 50, VIEW_HEIGHT - 122 + i * 40, `700 25px ${FONT}`, '#fff8ea', null, 0, 'left');
  });
}

export function drawCountdownOverlay(ctx, state) {
  const remaining = state.countdownSeconds;
  const label = remaining > 0.35 ? String(Math.ceil(remaining - 0.35)) : 'GO!';
  const fraction = remaining - Math.floor(remaining);
  const scale = 1 + Math.max(0, fraction - 0.7) * 0.9;
  ctx.fillStyle = 'rgba(58,36,24,0.18)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  outlinedText(ctx, label, VIEW_WIDTH / 2, VIEW_HEIGHT * 0.40,
    `900 ${Math.round(190 * scale)}px ${FONT}`, label === 'GO!' ? '#2e9e7b' : '#fff8ea',
    label === 'GO!' ? '#fff8ea' : PALETTE.bannerRed, 24);
  outlinedText(ctx, 'Hold ↑ to launch — grab a crate, drift the bends!',
    VIEW_WIDTH / 2, VIEW_HEIGHT * 0.40 + 150, `700 30px ${FONT}`, '#fff8ea', 'rgba(58,36,24,0.85)', 7);
}

export function drawPauseOverlay(ctx) {
  ctx.fillStyle = 'rgba(58,36,24,0.55)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  outlinedText(ctx, 'PAUSED', VIEW_WIDTH / 2, VIEW_HEIGHT * 0.42, `900 96px ${FONT}`, '#fff8ea', PALETTE.bannerRed, 16);
  outlinedText(ctx, 'P / Esc to keep racing    ·    R to restart', VIEW_WIDTH / 2, VIEW_HEIGHT * 0.42 + 92,
    `700 30px ${FONT}`, '#fff8ea', null, 0);
}

const PLACE_WORDS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export function drawFinishOverlay(ctx, state) {
  ctx.fillStyle = 'rgba(58,36,24,0.42)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  const panelX = VIEW_WIDTH / 2 - 360;
  const panelY = 62;
  const panelW = 720;
  const panelH = 676;
  ctx.fillStyle = 'rgba(255,248,234,0.97)';
  roundedRectPath(ctx, panelX, panelY, panelW, panelH, 34);
  ctx.fill();
  ctx.strokeStyle = PALETTE.bannerRed;
  ctx.lineWidth = 7;
  ctx.stroke();

  const standings = rankRacers(state.racers);
  const playerPlace = standings.indexOf(state.player) + 1;
  drawSunEmblem(ctx, VIEW_WIDTH / 2 - 316, panelY + 84, 30, '#ffd98a', PALETTE.bannerOrange);
  drawSunEmblem(ctx, VIEW_WIDTH / 2 + 316, panelY + 84, 30, '#ffd98a', PALETTE.bannerOrange);
  outlinedText(ctx, playerPlace === 1 ? '🏆 YOU WIN!' : `FINISH — ${PLACE_WORDS[playerPlace - 1]}`,
    VIEW_WIDTH / 2, panelY + 82, `900 72px ${FONT}`,
    playerPlace === 1 ? '#d84f1e' : PALETTE.ink, null, 0);
  outlinedText(ctx, `Sunrise Summit · ${TOTAL_LAPS} laps · your time ${formatRaceTime(state.player.finishedAtSeconds ?? state.raceSeconds)}`,
    VIEW_WIDTH / 2, panelY + 140, `700 27px ${FONT}`, '#8a5a34', null, 0);

  standings.forEach((racer, i) => {
    const rowY = panelY + 196 + i * 52;
    if (racer.isPlayer) {
      ctx.fillStyle = 'rgba(255,184,77,0.4)';
      roundedRectPath(ctx, panelX + 36, rowY - 24, panelW - 72, 48, 14);
      ctx.fill();
    }
    outlinedText(ctx, PLACE_WORDS[i], panelX + 96, rowY, `900 34px ${FONT}`,
      i === 0 ? '#d84f1e' : PALETTE.ink, null, 0);
    ctx.fillStyle = racer.kartColour;
    roundedRectPath(ctx, panelX + 156, rowY - 15, 52, 30, 9);
    ctx.fill();
    ctx.fillStyle = racer.helmetColour;
    ctx.beginPath();
    ctx.arc(panelX + 182, rowY - 16, 13, 0, Math.PI * 2);
    ctx.fill();
    outlinedText(ctx, racer.name, panelX + 238, rowY, `900 34px ${FONT}`, PALETTE.ink, null, 0, 'left');
    const timeText = racer.finishedAtSeconds !== null
      ? formatRaceTime(racer.finishedAtSeconds)
      : `+${Math.max(0.1, (TOTAL_LAPS * state.trackLength - racer.distance) / (MAX_SPEED * 0.82)).toFixed(1)}s`;
    outlinedText(ctx, timeText, panelX + panelW - 70, rowY, `700 30px ${FONT}`, '#8a5a34', null, 0, 'right');
  });

  const button = state.restartButton;
  ctx.fillStyle = PALETTE.bannerRed;
  roundedRectPath(ctx, button.x, button.y, button.w, button.h, button.h / 2);
  ctx.fill();
  ctx.strokeStyle = '#fff8ea';
  ctx.lineWidth = 5;
  ctx.stroke();
  outlinedText(ctx, '↻  RACE AGAIN  (R)', button.x + button.w / 2, button.y + button.h / 2 + 2,
    `900 36px ${FONT}`, '#fff8ea', null, 0);
}
