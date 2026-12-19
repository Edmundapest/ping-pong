/* Tiny WebAudio synth — every sound is generated, no audio files. */
const MUTE_KEY = 'neon-pong-muted';

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;

  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch (_) { /* storage unavailable */ }

  function ensure() {
    if (muted) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.24;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (_) {
      return null;
    }
  }

  function tone({ freq = 440, to = null, dur = 0.08, type = 'sine', gain = 0.5, delay = 0 }) {
    const c = ensure();
    if (!c) return;
    try {
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (_) { /* ignore audio failures */ }
  }

  return {
    get muted() { return muted; },

    unlock() {
      if (!muted) ensure();
    },

    setMuted(value) {
      muted = !!value;
      try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (_) { /* ignore */ }
      if (!muted) ensure();
    },

    hit(power = 0) {
      const p = Math.max(0, Math.min(1, power));
      tone({ freq: 290 + p * 240, to: 180 + p * 120, dur: 0.075, type: 'triangle', gain: 0.5 + p * 0.22 });
      tone({ freq: 110 + p * 55, to: 70, dur: 0.1, type: 'sine', gain: 0.32 });
    },

    wall(strength = 0.3) {
      const s = Math.max(0, Math.min(1, strength));
      tone({ freq: 180 + s * 70, to: 110, dur: 0.055, type: 'sine', gain: 0.26 });
    },

    serve() {
      tone({ freq: 500, to: 700, dur: 0.07, type: 'sine', gain: 0.28 });
      tone({ freq: 760, to: 980, dur: 0.05, type: 'sine', gain: 0.14, delay: 0.045 });
    },

    score() {
      tone({ freq: 330, to: 175, dur: 0.17, type: 'triangle', gain: 0.42 });
      tone({ freq: 660, to: 500, dur: 0.09, type: 'sine', gain: 0.18, delay: 0.02 });
    },

    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        tone({ freq, dur: 0.24, type: 'triangle', gain: 0.3, delay: i * 0.105 });
      });
      tone({ freq: 130.81, dur: 0.5, type: 'sine', gain: 0.26, delay: 0.1 });
    },

    click() {
      tone({ freq: 640, to: 860, dur: 0.045, type: 'sine', gain: 0.2 });
    },
  };
}
