// audio.js — every sound in Sunrise Summit Karts, synthesised live with
// WebAudio: no audio files, nothing loaded. The engine is a pair of
// detuned oscillators whose pitch follows the kart's speed; pickups,
// boosts, bumps, the countdown and the finish jingle are short composed
// blips. Sound only starts after the player's first interaction (browser
// autoplay rules) and M mutes everything.

export function createSummitAudio() {
  let context = null;
  let masterGain = null;
  let engineOscillator = null;
  let engineHarmonic = null;
  let engineGain = null;
  let engineFilter = null;
  let muted = false;

  // Created lazily on the first click or key press.
  function ensureAudioStarted() {
    if (context) {
      if (context.state === 'suspended') context.resume();
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    context = new AudioCtor();
    masterGain = context.createGain();
    masterGain.gain.value = muted ? 0 : 0.55;
    masterGain.connect(context.destination);

    // The little kart engine: a buzzy sawtooth plus a square harmonic,
    // low-passed so it putters rather than screams.
    engineOscillator = context.createOscillator();
    engineOscillator.type = 'sawtooth';
    engineHarmonic = context.createOscillator();
    engineHarmonic.type = 'square';
    engineFilter = context.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    engineGain = context.createGain();
    engineGain.gain.value = 0;
    engineOscillator.connect(engineFilter);
    engineHarmonic.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);
    engineOscillator.start();
    engineHarmonic.start();
  }

  // Called every frame with 0..1 speed (above 1 while boosting).
  function updateEngineSound(speedPercent, racing) {
    if (!context || !engineOscillator) return;
    const now = context.currentTime;
    const pitch = 62 + speedPercent * 185;
    engineOscillator.frequency.setTargetAtTime(pitch, now, 0.05);
    engineHarmonic.frequency.setTargetAtTime(pitch * 2.02, now, 0.05);
    engineFilter.frequency.setTargetAtTime(500 + speedPercent * 1600, now, 0.08);
    engineGain.gain.setTargetAtTime(racing ? 0.055 + speedPercent * 0.05 : 0, now, 0.09);
  }

  function playTone(frequency, startDelay, duration, type, volume, slideTo) {
    if (!context) return;
    const start = context.currentTime + startDelay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(masterGain);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }

  function playNoiseBurst(startDelay, duration, volume, filterFrequency) {
    if (!context) return;
    const start = context.currentTime + startDelay;
    const buffer = context.createBuffer(1, context.sampleRate * duration, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFrequency;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    source.start(start);
  }

  return {
    ensureAudioStarted,
    updateEngineSound,
    toggleMute() {
      muted = !muted;
      if (masterGain) masterGain.gain.value = muted ? 0 : 0.55;
      return muted;
    },
    isMuted: () => muted,
    // Item crate grabbed: a bright two-note chime.
    playPickupChime() {
      playTone(880, 0, 0.14, 'triangle', 0.22);
      playTone(1318, 0.09, 0.22, 'triangle', 0.22);
    },
    // Sunburst fired: rising whoosh and a warm major chord.
    playSunburstBoost() {
      playNoiseBurst(0, 0.55, 0.16, 900);
      playTone(523, 0, 0.5, 'triangle', 0.16, 1046);
      playTone(784, 0.05, 0.5, 'triangle', 0.12, 1568);
    },
    // Pine shield raised: a soft wooden thunk and shimmer.
    playPineShield() {
      playTone(392, 0, 0.25, 'sine', 0.24, 587);
      playTone(1175, 0.06, 0.35, 'sine', 0.1);
    },
    // Sap slick dropped behind the kart.
    playSapDrop() {
      playTone(330, 0, 0.22, 'sine', 0.2, 165);
    },
    // Kart meets sap (or a rival): a sticky splat and a wobble.
    playSapSplat() {
      playNoiseBurst(0, 0.3, 0.22, 420);
      playTone(220, 0, 0.4, 'square', 0.12, 110);
    },
    playKartBump() {
      playNoiseBurst(0, 0.16, 0.2, 300);
      playTone(140, 0, 0.2, 'triangle', 0.22, 90);
    },
    // Drift released with charge: a short turbo chirp.
    playDriftBoost() {
      playNoiseBurst(0, 0.35, 0.12, 1400);
      playTone(659, 0, 0.32, 'triangle', 0.14, 1318);
    },
    playCountdownBeep(final) {
      playTone(final ? 1046 : 587, 0, final ? 0.55 : 0.22, 'square', 0.14);
    },
    playLapBell() {
      playTone(1568, 0, 0.5, 'sine', 0.18);
      playTone(2093, 0.12, 0.6, 'sine', 0.14);
    },
    // Finish: a little sunrise fanfare, major and unhurried.
    playFinishFanfare(won) {
      const notes = won ? [523, 659, 784, 1046, 784, 1046] : [523, 659, 784, 659];
      notes.forEach((note, i) => playTone(note, i * 0.16, 0.5, 'triangle', 0.2));
      playTone(262, 0, 1.2, 'sine', 0.12);
    },
  };
}
