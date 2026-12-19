/* Tiny WebAudio synth — every table-tennis sound is generated, no audio files. */
const MUTE_KEY = 'topspin-muted';

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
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
        master.gain.value = 0.26;
        master.connect(ctx.destination);
        // 0.4s of white noise for hits / nets / whiffs
        const len = Math.floor(ctx.sampleRate * 0.4);
        noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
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
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), t0 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (_) { /* ignore audio errors */ }
  }

  function hiss({ dur = 0.05, gain = 0.2, freq = 2200, q = 1.2, delay = 0, type = 'bandpass' }) {
    const c = ensure();
    if (!c || !noise) return;
    try {
      const t0 = c.currentTime + delay;
      const src = c.createBufferSource();
      src.buffer = noise;
      const filter = c.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    } catch (_) { /* ignore */ }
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

    /** Blade contact: rubbery "tok" + a low body thump. */
    hit(type = 'drive', speed = 9) {
      const p = Math.max(0.6, Math.min(1.3, speed / 9));
      const up = type === 'loop' ? 1.12 : type === 'smash' ? 0.82 : 1;
      const base = (330 + p * 120) * up;
      tone({ freq: base, to: base * 0.45, dur: type === 'smash' ? 0.11 : 0.075, type: 'triangle', gain: 0.42 + p * 0.14 });
      tone({ freq: 118 + p * 30, to: 62, dur: 0.09, type: 'sine', gain: 0.28 });
      hiss({ dur: type === 'smash' ? 0.06 : 0.035, gain: type === 'smash' ? 0.24 : 0.15, freq: 2400, q: 1.4 });
    },

    /** Ball bouncing on the table surface. */
    bounce() {
      tone({ freq: 250, to: 150, dur: 0.045, type: 'sine', gain: 0.24 });
      hiss({ dur: 0.02, gain: 0.07, freq: 1800, q: 1.5 });
    },

    net(cord = false) {
      if (cord) {
        tone({ freq: 620, to: 380, dur: 0.07, type: 'sine', gain: 0.2 });
        hiss({ dur: 0.06, gain: 0.16, freq: 900, q: 0.8 });
      } else {
        tone({ freq: 120, to: 62, dur: 0.14, type: 'sine', gain: 0.32 });
        hiss({ dur: 0.1, gain: 0.22, freq: 700, q: 0.6 });
      }
    },

    toss() {
      tone({ freq: 420, to: 560, dur: 0.09, type: 'sine', gain: 0.1 });
    },

    serve() {
      tone({ freq: 280, to: 140, dur: 0.06, type: 'triangle', gain: 0.34 });
      hiss({ dur: 0.03, gain: 0.12, freq: 2300, q: 1.3 });
    },

    whiff() {
      hiss({ dur: 0.1, gain: 0.13, freq: 1200, q: 0.7 });
      tone({ freq: 240, to: 120, dur: 0.09, type: 'sine', gain: 0.06 });
    },

    point() {
      tone({ freq: 330, to: 190, dur: 0.16, type: 'triangle', gain: 0.36 });
      tone({ freq: 660, to: 520, dur: 0.09, type: 'sine', gain: 0.16, delay: 0.03 });
    },

    let() {
      tone({ freq: 520, dur: 0.1, type: 'sine', gain: 0.18 });
      tone({ freq: 780, dur: 0.12, type: 'sine', gain: 0.14, delay: 0.11 });
    },

    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        tone({ freq, dur: 0.26, type: 'triangle', gain: 0.3, delay: i * 0.11 });
      });
      tone({ freq: 130.81, dur: 0.55, type: 'sine', gain: 0.26, delay: 0.12 });
    },

    click() {
      tone({ freq: 640, to: 880, dur: 0.04, type: 'sine', gain: 0.16 });
    },
  };
}
