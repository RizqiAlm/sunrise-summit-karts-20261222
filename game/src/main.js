// main.js — Sunrise Summit Karts: game flow, input and the race loop.
//
// Eight karts, three laps of a mountain-ridge circuit at dawn. The player
// starts at the back of the grid, drifts the festival bends to charge
// boosts, grabs item crates (Sunburst Boost, Pine Shield, Sap Slick) and
// fights seven rival drivers to the chequered gantry.
//
// Controls: arrows / WASD to drive, Shift or Space to drift, E (or Ctrl,
// or click) to use an item, P/Esc pause, M mute, R restart. Holding the
// mouse button also accelerates. Sound starts on the first interaction.
//
// Staged scenes for screenshots live behind ?shot=cover|race|boost|finish
// (deterministic renders of the real game), and ?autopilot=1 drives the
// player's kart itself so a headless run can prove the race is finishable.

import {
  buildSummitTrack, segmentAtDistance, makeSeededRandom,
  SEGMENT_LENGTH, TOTAL_LAPS,
} from './track.js';
import {
  createStartingGrid, updatePlayerKart, rankRacers, racePositionOf,
  lapForDistance, hasFinishedRace, MAX_SPEED,
} from './kart.js';
import { assignRivalTemperaments, updateRivalKart, dealRivalPickup } from './ai.js';
import {
  checkRoadPickups, dealItemForPosition, useHeldItem, applySpinOut,
  ITEM_CATALOGUE,
} from './items.js';
import { createSummitAudio } from './audio.js';
import {
  VIEW_WIDTH, VIEW_HEIGHT, drawRaceScene, drawRaceHud,
  drawCoverOverlay, drawCountdownOverlay, drawPauseOverlay, drawFinishOverlay,
} from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_WIDTH;
canvas.height = VIEW_HEIGHT;
const statusLine = document.getElementById('status');

const track = buildSummitTrack();
const audio = createSummitAudio();
const raceRandom = makeSeededRandom(987654321);

const RACE_CAMERA_PULL = 1450;   // camera sits this far behind the player kart
const COVER_CAMERA_PULL = 2650;  // pulled back so the whole grid is in frame

const state = {
  mode: 'cover',               // cover | countdown | racing | finished
  paused: false,
  segments: track.segments,
  trackLength: track.trackLength,
  minimap: track.minimap,
  racers: createStartingGrid(),
  player: null,
  cameraDistance: 0,
  cameraLateral: 0,
  cameraPull: COVER_CAMERA_PULL,
  cameraHeightExtra: 260,
  projectPlayerKart: true,
  timeSeconds: 0,
  raceSeconds: 0,
  countdownSeconds: 0,
  lastCountdownBeep: 4,
  skyOffset: 0,
  hillOffset: 0,
  particles: [],
  bannerMessage: '',
  bannerUntil: 0,
  muted: false,
  startButton: { x: VIEW_WIDTH - 452, y: VIEW_HEIGHT - 150, w: 392, h: 92 },
  restartButton: { x: VIEW_WIDTH / 2 - 210, y: VIEW_HEIGHT - 148, w: 420, h: 78 },
  playerScreenX: VIEW_WIDTH / 2,
  playerScreenY: VIEW_HEIGHT - 26,
  previousPlayerLap: 1,
  previousPlayerPosition: 8,
  bumpCooldownSeconds: 0,
  autopilot: false,
  frozenForScreenshot: false,
};
state.player = state.racers[0];
assignRivalTemperaments(state.racers, raceRandom);

const heldKeys = new Set();
let mouseHeld = false;

function announce(message) {
  statusLine.textContent = message;
}

function showBanner(message, seconds = 1.9) {
  state.bannerMessage = message;
  state.bannerStartedAt = state.timeSeconds;
  state.bannerUntil = state.timeSeconds + seconds;
}

// Resets the field to the grid and (optionally) starts the countdown.
function resetRace(startCountdown) {
  state.racers = createStartingGrid();
  state.player = state.racers[0];
  assignRivalTemperaments(state.racers, raceRandom);
  for (const segment of state.segments) {
    segment.sapSlicks.length = 0;
    for (const box of segment.itemBoxes) box.taken = false;
  }
  state.particles = [];
  state.raceSeconds = 0;
  state.paused = false;
  state.previousPlayerLap = 1;
  state.previousPlayerPosition = 8;
  state.bannerMessage = '';
  if (startCountdown) {
    state.mode = 'countdown';
    state.countdownSeconds = 3.35;
    state.lastCountdownBeep = 4;
    announce('Countdown. Three laps of Sunrise Summit.');
  } else {
    state.mode = 'cover';
  }
  updateCamera(0);
}

function updateCamera(dt) {
  const player = state.player;
  if (state.mode === 'cover') {
    state.cameraPull = COVER_CAMERA_PULL;
    state.cameraHeightExtra = 300;
    state.projectPlayerKart = true;
    state.cameraLateral = 0;
  } else if (state.mode === 'countdown') {
    const progress = 1 - Math.max(0, state.countdownSeconds) / 3.35;
    state.cameraPull = COVER_CAMERA_PULL + (RACE_CAMERA_PULL - COVER_CAMERA_PULL) * progress;
    state.cameraHeightExtra = 300 * (1 - progress);
    state.projectPlayerKart = true;
    state.cameraLateral = player.x * progress;
  } else {
    state.cameraPull = RACE_CAMERA_PULL;
    state.cameraHeightExtra = 0;
    state.projectPlayerKart = false;
    state.cameraLateral = player.x;
  }
  // The camera lives inside one lap: wrap its distance so segment world
  // coordinates (which restart each lap) always project ahead of it.
  const rawCamera = player.distance - state.cameraPull;
  state.cameraDistance = ((rawCamera % state.trackLength) + state.trackLength) % state.trackLength;

  // Parallax: bends sweep the sun and ridges sideways.
  const segment = segmentAtDistance(state.segments, player.distance);
  const speedPercent = player.speed / MAX_SPEED;
  state.skyOffset += segment.curve * speedPercent * dt * 16;
  state.hillOffset += segment.curve * speedPercent * dt * 34;
}

function spawnParticles(x, y, count, colour, spread, size, life) {
  for (let i = 0; i < count; i++) {
    state.particles.push({
      x: x + (raceRandom() - 0.5) * spread,
      y: y + (raceRandom() - 0.5) * spread * 0.4,
      vx: (raceRandom() - 0.5) * 130,
      vy: -40 - raceRandom() * 110,
      size: size * (0.6 + raceRandom() * 0.8),
      colour,
      life: life * (0.6 + raceRandom() * 0.7),
      maxLife: life,
    });
  }
  if (state.particles.length > 260) state.particles.splice(0, state.particles.length - 260);
}

function updateParticles(dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const particle = state.particles[i];
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy -= 60 * dt;
    particle.size += 26 * dt;
    if (particle.life <= 0) state.particles.splice(i, 1);
  }
}

function playerInput() {
  if (state.autopilot) return autopilotInput();
  return {
    left: heldKeys.has('ArrowLeft') || heldKeys.has('KeyA'),
    right: heldKeys.has('ArrowRight') || heldKeys.has('KeyD'),
    accelerate: heldKeys.has('ArrowUp') || heldKeys.has('KeyW') || mouseHeld,
    brake: heldKeys.has('ArrowDown') || heldKeys.has('KeyS'),
    drift: heldKeys.has('ShiftLeft') || heldKeys.has('ShiftRight') || heldKeys.has('Space'),
  };
}

// A competent stand-in driver: hunts crates, dodges rivals and sap, drifts
// the sharp bends and spends items sensibly. Used by ?autopilot=1 to prove
// the full race can be driven to the finish.
function autopilotInput() {
  const player = state.player;
  let targetLane = 0;
  const curveAhead = segmentAtDistance(state.segments, player.distance + SEGMENT_LENGTH * 14).curve;
  targetLane = Math.max(-0.7, Math.min(0.7, curveAhead * 0.13));
  if (!player.heldItem) {
    for (let i = 3; i < 46; i += 2) {
      const seg = segmentAtDistance(state.segments, player.distance + i * SEGMENT_LENGTH);
      const crate = seg.itemBoxes.find((box) => !box.taken);
      if (crate) { targetLane = crate.lane; break; }
    }
  }
  for (const rival of state.racers) {
    if (rival.isPlayer) continue;
    const gap = rival.distance - player.distance;
    if (gap > 0 && gap < SEGMENT_LENGTH * 3.4 && Math.abs(rival.x - targetLane) < 0.45) {
      targetLane += rival.x > targetLane ? -0.6 : 0.6;
    }
  }
  for (let i = 1; i < 12; i++) {
    const seg = segmentAtDistance(state.segments, player.distance + i * SEGMENT_LENGTH);
    for (const slick of seg.sapSlicks) {
      if (slick.ownerId !== player.id && Math.abs(targetLane - slick.lane) < 0.5) {
        targetLane = slick.lane > 0 ? slick.lane - 0.85 : slick.lane + 0.85;
      }
    }
  }
  targetLane = Math.max(-0.88, Math.min(0.88, targetLane));
  if (player.heldItem === 'sunburst' || player.heldItem === 'pine-shield') usePlayerItem();
  if (player.heldItem === 'sap-slick') {
    const rivalBehind = state.racers.some((r) => !r.isPlayer
      && player.distance - r.distance > 0 && player.distance - r.distance < SEGMENT_LENGTH * 9);
    if (rivalBehind) usePlayerItem();
  }
  const laneDelta = targetLane - player.x;
  return {
    left: laneDelta < -0.07,
    right: laneDelta > 0.07,
    accelerate: true,
    brake: Math.abs(curveAhead) > 4.1 && player.speed > MAX_SPEED * 0.94,
    drift: Math.abs(curveAhead) > 3.1 && Math.abs(laneDelta) > 0.22,
  };
}

function usePlayerItem() {
  if (state.mode !== 'racing' || state.paused) return;
  const used = useHeldItem(state.segments, state.player);
  if (!used) return;
  if (used === 'sunburst-fired') {
    audio.playSunburstBoost();
    showBanner('SUNBURST!');
    spawnParticles(state.playerScreenX, state.playerScreenY - 40, 26, '#ffb84d', 150, 9, 0.7);
  } else if (used === 'shield-raised') {
    audio.playPineShield();
    showBanner('PINE SHIELD!');
  } else if (used === 'sap-dropped') {
    audio.playSapDrop();
    showBanner('SAP SLICK!');
  }
}

// Kart-to-kart contact: a shove sideways and a scrub of speed, unless a
// pine shield absorbs it. Rivals also jostle each other apart.
function resolveKartContact(dt) {
  state.bumpCooldownSeconds = Math.max(0, state.bumpCooldownSeconds - dt);
  const racers = state.racers;
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      const gap = Math.abs(a.distance - b.distance);
      const lateral = Math.abs(a.x - b.x);
      if (gap < SEGMENT_LENGTH * 1.25 && lateral < 0.40) {
        const push = (a.x <= b.x ? -1 : 1) * dt * 2.6;
        a.x += push;
        b.x -= push;
        const faster = a.speed > b.speed ? a : b;
        const slower = faster === a ? b : a;
        if (faster.speed - slower.speed > MAX_SPEED * 0.12) {
          if (faster.shieldSeconds <= 0) faster.speed = slower.speed + MAX_SPEED * 0.10;
          if ((a.isPlayer || b.isPlayer) && state.bumpCooldownSeconds <= 0) {
            audio.playKartBump();
            state.bumpCooldownSeconds = 0.6;
            spawnParticles(state.playerScreenX, state.playerScreenY - 90, 10, '#fff3d6', 170, 7, 0.45);
          }
        }
      }
    }
  }
}

function handlePickupEvents(racer, events) {
  if (events.pickedUpCrate && !racer.heldItem) {
    const position = racePositionOf(state.racers, racer);
    if (racer.isPlayer) {
      racer.heldItem = dealItemForPosition(position, raceRandom);
      audio.playPickupChime();
      showBanner(`${ITEM_CATALOGUE[racer.heldItem].name}!`, 1.4);
      spawnParticles(state.playerScreenX, state.playerScreenY - 130, 20, '#ffd98a', 190, 8, 0.65);
      announce(`Picked up ${ITEM_CATALOGUE[racer.heldItem].name}. Press E to use it.`);
    } else {
      dealRivalPickup(racer, position, raceRandom);
    }
  }
  if (events.hitSapSlick) {
    const outcome = applySpinOut(racer);
    if (racer.isPlayer) {
      if (outcome === 'shield-absorbed') {
        showBanner('SHIELD SAVED YOU!');
        audio.playPineShield();
      } else if (outcome === 'spun-out') {
        showBanner('SAP SPIN!');
        audio.playSapSplat();
        spawnParticles(state.playerScreenX, state.playerScreenY - 60, 24, '#e8b93c', 210, 10, 0.8);
      }
    }
  }
}

function updateRace(dt) {
  state.raceSeconds += dt;
  const player = state.player;
  const previousDistances = new Map(state.racers.map((r) => [r.id, r.distance]));

  const events = [];
  const drive = updatePlayerKart(player, state.segments, playerInput(), dt, events);
  for (const event of events) {
    if (event === 'drift-boost-released') {
      audio.playDriftBoost();
      showBanner('DRIFT BOOST!', 1.2);
    } else if (event === 'fished-from-clouds') {
      showBanner('BACK ON THE RIDGE!', 1.5);
      audio.playKartBump();
    }
  }
  if (player.drifting) {
    const rearY = state.playerScreenY - 18;
    spawnParticles(state.playerScreenX - 118, rearY, 2, '#f7ead0', 46, 11, 0.55);
    spawnParticles(state.playerScreenX + 118, rearY, 2, '#f7ead0', 46, 11, 0.55);
    if (player.driftCharge > 0.55) {
      spawnParticles(state.playerScreenX, rearY, 2, '#7fd4ff', 200, 6, 0.35);
    }
  }
  if (drive.offRoad && player.speed > MAX_SPEED * 0.3) {
    spawnParticles(state.playerScreenX, state.playerScreenY - 10, 2, '#c9b18a', 190, 10, 0.5);
  }

  for (const racer of state.racers) {
    if (racer.isPlayer) continue;
    updateRivalKart(racer, state.segments, {
      racers: state.racers,
      player,
      raceSeconds: state.raceSeconds,
      random: raceRandom,
      onItemUsed: () => {},
    }, dt);
  }

  resolveKartContact(dt);

  for (const racer of state.racers) {
    const pickupEvents = checkRoadPickups(
      state.segments, racer, previousDistances.get(racer.id), state.raceSeconds,
    );
    handlePickupEvents(racer, pickupEvents);
    racer.lap = lapForDistance(racer.distance, state.trackLength);
    if (racer.finishedAtSeconds === null && hasFinishedRace(racer, state.trackLength)) {
      racer.finishedAtSeconds = state.raceSeconds;
      racer.finishPlace = state.racers.filter((r) => r.finishedAtSeconds !== null).length;
    }
  }

  // Lap and position announcements for the player.
  if (player.lap > state.previousPlayerLap) {
    state.previousPlayerLap = player.lap;
    if (player.lap === TOTAL_LAPS) showBanner('FINAL LAP!', 2.2);
    else showBanner(`LAP ${player.lap}!`, 1.8);
    audio.playLapBell();
    announce(`Lap ${player.lap} of ${TOTAL_LAPS}.`);
  }
  const position = racePositionOf(state.racers, player);
  if (position === 1 && state.previousPlayerPosition > 1 && state.raceSeconds > 4) {
    showBanner('IN THE LEAD!', 1.6);
  }
  state.previousPlayerPosition = position;

  if (player.finishedAtSeconds !== null && state.mode === 'racing') {
    state.mode = 'finished';
    const place = rankRacers(state.racers).indexOf(player) + 1;
    audio.playFinishFanfare(place === 1);
    announce(`Finished in position ${place} of 8. Press R to race again.`);
  }
  audio.updateEngineSound(player.speed / MAX_SPEED, state.mode === 'racing');
}

function updateCountdown(dt) {
  state.countdownSeconds -= dt;
  const beep = Math.ceil(state.countdownSeconds - 0.35);
  if (beep !== state.lastCountdownBeep && beep >= 0) {
    state.lastCountdownBeep = beep;
    audio.playCountdownBeep(beep === 0);
  }
  if (state.countdownSeconds <= 0) {
    state.mode = 'racing';
    state.raceSeconds = 0;
    showBanner('GO!', 1.1);
    announce('Go! Race to the finish over three laps.');
  }
}

function draw() {
  drawRaceScene(ctx, state);
  if (state.mode === 'cover') {
    drawCoverOverlay(ctx, state);
  } else if (state.mode === 'countdown') {
    drawRaceHud(ctx, state);
    drawCountdownOverlay(ctx, state);
  } else if (state.mode === 'racing') {
    drawRaceHud(ctx, state);
    if (state.paused) drawPauseOverlay(ctx);
  } else if (state.mode === 'finished') {
    drawFinishOverlay(ctx, state);
  }
}

// Fixed-step simulation so handling feels identical on every display.
const STEP_SECONDS = 1 / 60;
let lastTimestamp = performance.now();
let accumulated = 0;

function frame(timestamp) {
  requestAnimationFrame(frame);
  let elapsed = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;
  if (state.frozenForScreenshot) {
    draw();
    return;
  }
  elapsed = Math.min(elapsed, 0.12);
  accumulated += elapsed;
  const stepsPerFrame = state.autopilot ? 12 : 1;
  while (accumulated >= STEP_SECONDS) {
    accumulated -= STEP_SECONDS;
    for (let s = 0; s < stepsPerFrame; s++) {
      state.timeSeconds += STEP_SECONDS;
      if (!state.paused) {
        if (state.mode === 'countdown') updateCountdown(STEP_SECONDS);
        else if (state.mode === 'racing') updateRace(STEP_SECONDS);
        else if (state.mode === 'finished') {
          // Rivals cruise home behind the results panel.
          for (const racer of state.racers) {
            if (!racer.isPlayer) {
              updateRivalKart(racer, state.segments, {
                racers: state.racers, player: state.player,
                raceSeconds: state.raceSeconds, random: raceRandom, onItemUsed: () => {},
              }, STEP_SECONDS);
            }
          }
          state.player.speed = Math.max(0, state.player.speed - MAX_SPEED * 0.25 * STEP_SECONDS);
          state.player.distance += state.player.speed * STEP_SECONDS;
          audio.updateEngineSound(state.player.speed / MAX_SPEED, state.player.speed > 400);
        }
        updateParticles(STEP_SECONDS);
      }
      updateCamera(STEP_SECONDS);
    }
  }
  draw();
}

// ---------------------------------------------------------------------------
// Input: keyboard and mouse
// ---------------------------------------------------------------------------

function startRaceFromCover() {
  audio.ensureAudioStarted();
  resetRace(true);
}

window.addEventListener('keydown', (event) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(event.code)) {
    event.preventDefault();
  }
  audio.ensureAudioStarted();
  if (event.repeat) return;
  heldKeys.add(event.code);

  if (event.code === 'KeyM') {
    state.muted = audio.toggleMute();
    return;
  }
  if (state.mode === 'cover' && ['Enter', 'Space', 'ArrowUp', 'KeyW'].includes(event.code)) {
    startRaceFromCover();
    return;
  }
  if ((event.code === 'KeyP' || event.code === 'Escape') && state.mode === 'racing') {
    state.paused = !state.paused;
    return;
  }
  if (event.code === 'KeyR' && state.mode !== 'cover') {
    resetRace(true);
    return;
  }
  if (['KeyE', 'ControlLeft', 'ControlRight'].includes(event.code)) {
    usePlayerItem();
  }
});
window.addEventListener('keyup', (event) => heldKeys.delete(event.code));
window.addEventListener('blur', () => {
  heldKeys.clear();
  mouseHeld = false;
  if (state.mode === 'racing') state.paused = true;
});

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (VIEW_WIDTH / rect.width),
    y: (event.clientY - rect.top) * (VIEW_HEIGHT / rect.height),
  };
}

function pointInButton(point, button) {
  return point.x >= button.x && point.x <= button.x + button.w
    && point.y >= button.y && point.y <= button.y + button.h;
}

canvas.addEventListener('pointerdown', (event) => {
  audio.ensureAudioStarted();
  const point = canvasPoint(event);
  if (state.mode === 'cover' && pointInButton(point, state.startButton)) {
    startRaceFromCover();
    return;
  }
  if (state.mode === 'finished' && pointInButton(point, state.restartButton)) {
    resetRace(true);
    return;
  }
  if (state.mode === 'racing' && !state.paused) {
    if (state.player.heldItem) usePlayerItem();
    mouseHeld = true;
  }
});
window.addEventListener('pointerup', () => { mouseHeld = false; });

// Keep the 1280x800 stage letterboxed and centred in any window.
function fitCanvasToWindow() {
  const scale = Math.min(window.innerWidth / VIEW_WIDTH, window.innerHeight / VIEW_HEIGHT);
  canvas.style.width = `${Math.floor(VIEW_WIDTH * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_HEIGHT * scale)}px`;
  canvas.style.left = '50%';
  canvas.style.top = '50%';
  canvas.style.transform = 'translate(-50%, -50%)';
  document.body.style.background = 'linear-gradient(#79c7d4, #ffb36b)';
}
window.addEventListener('resize', fitCanvasToWindow);
fitCanvasToWindow();

// ---------------------------------------------------------------------------
// Staged screenshot scenes and the autopilot test hook
// ---------------------------------------------------------------------------

function stageScreenshotScene(kind) {
  state.frozenForScreenshot = true;
  state.timeSeconds = 12.4;
  resetRace(false);
  const player = state.player;
  const place = (racer, distance, x, speed) => {
    racer.distance = distance;
    racer.x = x;
    racer.speed = speed;
    racer.steerVisual = 0;
  };

  if (kind === 'cover') {
    state.mode = 'cover';
    updateCamera(0);
    return;
  }
  if (kind === 'race') {
    // Mid-race drift through the Pine Switchback, crates ahead, lap two.
    state.mode = 'racing';
    state.raceSeconds = 41.6;
    const base = state.trackLength + 284 * SEGMENT_LENGTH;
    place(player, base, 0.30, MAX_SPEED * 0.84);
    player.drifting = true;
    player.driftDirection = -1;
    player.driftCharge = 0.95;
    player.steerVisual = -1;
    player.heldItem = 'sunburst';
    place(state.racers[1], base + 1750, -0.42, MAX_SPEED * 0.86);
    place(state.racers[2], base + 940, -0.58, MAX_SPEED * 0.83);
    place(state.racers[3], base - 950, 0.55, MAX_SPEED * 0.82);
    place(state.racers[4], base - 2100, -0.3, MAX_SPEED * 0.8);
    place(state.racers[5], base - 3400, 0.2, MAX_SPEED * 0.78);
    place(state.racers[6], base - 4800, -0.55, MAX_SPEED * 0.76);
    place(state.racers[7], base - 6300, 0.45, MAX_SPEED * 0.74);
    state.skyOffset = 26;
    state.hillOffset = 54;
    for (let i = 0; i < 26; i++) {
      state.particles.push({
        x: VIEW_WIDTH / 2 - 150 + raceRandom() * 300,
        y: VIEW_HEIGHT - 66 + raceRandom() * 34,
        vx: 0, vy: 0, size: 7 + raceRandom() * 15,
        colour: '#f7ead0', life: 0.5, maxLife: 0.6,
      });
    }
    updateCamera(0);
    return;
  }
  if (kind === 'boost') {
    // Sunburst fired on the final approach to the chequered gantry.
    state.mode = 'racing';
    state.raceSeconds = 71.2;
    const base = TOTAL_LAPS * state.trackLength - 2700;
    place(player, base, -0.18, MAX_SPEED * 1.46);
    player.boostSeconds = 1.8;
    player.steerVisual = 0.25;
    place(state.racers[1], base + 980, 0.52, MAX_SPEED * 0.95);
    place(state.racers[2], base - 1500, -0.55, MAX_SPEED * 0.9);
    place(state.racers[3], base - 2900, 0.3, MAX_SPEED * 0.88);
    place(state.racers[4], base - 4300, -0.25, MAX_SPEED * 0.86);
    place(state.racers[5], base - 5800, 0.6, MAX_SPEED * 0.84);
    place(state.racers[6], base - 7300, -0.5, MAX_SPEED * 0.82);
    place(state.racers[7], base - 8900, 0.15, MAX_SPEED * 0.8);
    showBanner('SUNBURST!', 10);
    state.skyOffset = -18;
    state.hillOffset = -38;
    updateCamera(0);
    return;
  }
  if (kind === 'finish') {
    // The results panel after a win, rivals' times behind.
    state.mode = 'finished';
    state.raceSeconds = 74.3;
    const finishDistance = TOTAL_LAPS * state.trackLength;
    place(player, finishDistance + 2900, 0, MAX_SPEED * 0.4);
    player.finishedAtSeconds = 74.3;
    const rivalTimes = [76.1, 77.4, 79.0, 80.6, 82.3, 84.1, 86.0];
    rivalTimes.forEach((time, i) => {
      const racer = state.racers[i + 1];
      place(racer, finishDistance + 5400 - i * 520, -0.5 + (i % 3) * 0.5, MAX_SPEED * 0.4);
      racer.finishedAtSeconds = time;
    });
    updateCamera(0);
  }
}

const query = new URLSearchParams(window.location.search);
const shotKind = query.get('shot');
if (shotKind) {
  stageScreenshotScene(shotKind);
} else if (query.get('autopilot') === '1') {
  state.autopilot = true;
  resetRace(false);
  state.mode = 'racing';
  state.raceSeconds = 0;
  updateCamera(0);
} else {
  resetRace(false);
}

// Debug/test hook: lets a headless run read the race state (mode, lap,
// position, standings) without reaching into module scope.
window.__summitState = state;
window.__summitStandings = () => rankRacers(state.racers).map((racer) => ({
  name: racer.name,
  distance: Math.round(racer.distance),
  lap: racer.lap,
  finishedAtSeconds: racer.finishedAtSeconds,
}));

requestAnimationFrame(frame);
