import { createAudio } from './audio.js?v=3';
import {
  solveShot,
  solveServe,
  stepBall,
  predictLanding,
  predictForReceiver,
  cloneBall,
  BALL_R,
  TABLE,
  NET,
} from './physics.js?v=3';
import {
  createMatch,
  serverFor,
  onServeStruck,
  onRallyHit,
  onNetTouch,
  onTableBounce,
  onOffTable,
  awardPoint,
  other,
  isDeuce,
} from './rules.js?v=3';

/* ------------------------------------------------------------------ *
 *  TOPSPIN — real table tennis in the browser.
 *  A perspective-projected 3D court (2.74 m × 1.525 m, net at 15.25 cm)
 *  with fixed-step 240 Hz ball physics, topspin, legal diagonal serves,
 *  net cords, deuce / win-by-2 scoring and a CPU opponent.
 * ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const audio = createAudio();

/* ------------------------------ DOM ------------------------------ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const stage = document.getElementById('stage');
const play = document.getElementById('play');
const frame = document.getElementById('frame');
const scorebar = document.getElementById('scorebar');
const scoreLEl = document.getElementById('scoreL');
const scoreREl = document.getElementById('scoreR');
const tagLEl = document.getElementById('tagL');
const tagREl = document.getElementById('tagR');
const matchInfoEl = document.getElementById('matchInfo');
const serveInfoEl = document.getElementById('serveInfo');
const hintMainEl = document.getElementById('hintMain');
const soundBtn = document.getElementById('soundBtn');
const spinBtn = document.getElementById('spinBtn');
const pauseBtn = document.getElementById('pauseBtn');
const menuOverlay = document.getElementById('menuOverlay');
const pauseOverlay = document.getElementById('pauseOverlay');
const overOverlay = document.getElementById('overOverlay');
const difficultyGroup = document.getElementById('difficultyGroup');
const playBtn = document.getElementById('playBtn');
const resumeBtn = document.getElementById('resumeBtn');
const restartBtn = document.getElementById('restartBtn');
const quitBtn = document.getElementById('quitBtn');
const againBtn = document.getElementById('againBtn');
const menuBtn = document.getElementById('menuBtn');
const overKicker = document.getElementById('overKicker');
const overTitle = document.getElementById('overTitle');
const overScore = document.getElementById('overScore');
const overStats = document.getElementById('overStats');
const pauseInfo = document.getElementById('pauseInfo');
const callout = document.getElementById('callout');
const calloutTitle = document.getElementById('calloutTitle');
const calloutSub = document.getElementById('calloutSub');

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------ constants ------------------------------ */

const PALETTE = {
  lime: '#c6ff3d',
  cyan: '#45e6ff',
  confetti: ['#c6ff3d', '#45e6ff', '#ffffff', '#ffe066', '#ff7ab8'],
};

const PAD_REACH_HUMAN = 0.34;
const PAD_MAX_X = 0.95;

const SHOTS = {
  drive: { label: 'Drive', speed: 9.2, spin: 1.8, netClear: 0.035, depth: 1.02 },
  loop: { label: 'Loop', speed: 7.4, spin: 5.6, netClear: 0.06, depth: 1.12 },
  smash: { label: 'Smash', speed: 14.2, spin: 0.6, netClear: 0.02, depth: 0.88 },
};

const AI_CFG = {
  easy: { speed: 1.15, reach: 0.24, react: 0.32, posError: 0.17, aimError: 0.3, mistake: 0.12, power: 0.85, smashProb: 0.02, loopProb: 0.2, serveDelay: 1.25 },
  normal: { speed: 1.55, reach: 0.26, react: 0.2, posError: 0.1, aimError: 0.17, mistake: 0.055, power: 1.0, smashProb: 0.14, loopProb: 0.38, serveDelay: 0.95 },
  hard: { speed: 2.05, reach: 0.28, react: 0.1, posError: 0.045, aimError: 0.09, mistake: 0.02, power: 1.1, smashProb: 0.3, loopProb: 0.5, serveDelay: 0.8 },
};

const DIFF_LABEL = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };

const REASONS = {
  'serve-no-own-bounce': 'Serve must bounce on your own side first',
  'serve-wrong-side': 'Serve landed on the server\u2019s side',
  'serve-not-diagonal': 'Serve must land diagonally in the receiver\u2019s right half',
  'serve-out': 'Serve missed the table',
  'own-half': 'Ball bounced on the hitter\u2019s own side',
  'no-return': 'No return \u2014 it bounced twice',
  'out': 'Ball missed the table',
  'odd-bounce': 'Fault',
};

const PREFS_KEY = 'topspin-prefs';

/* ------------------------------ state ------------------------------ */

let W = 1200;
let H = 750;
let cssW = 1200;
let cssH = 750;
let laidOut = false;

// Camera: behind and above the near player, looking at the table.
const CAM = { x: 0, y: 1.62, z: 4.35 };
const LOOK = { x: 0, y: 0.3, z: -0.4 };
const camB = (() => {
  let fx = LOOK.x - CAM.x;
  let fy = LOOK.y - CAM.y;
  let fz = LOOK.z - CAM.z;
  const fl = Math.hypot(fx, fy, fz);
  fx /= fl; fy /= fl; fz /= fl;
  // right = normalize(cross(forward, worldUp))
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz);
  rx /= rl; rz /= rl;
  // up = cross(right, forward)
  const ux = 0 * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - 0 * fx;
  return { fx, fy, fz, rx, ry: 0, rz, ux, uy, uz };
})();

let focal = 1200;
let centerY = 375;
let paddleDepth = 3.1;

let ui = 'menu'; // menu | playing | paused | over
let phase = 'demo'; // demo | serveWait | toss | rally | point | over

let mode = '1p';
let difficulty = 'normal';
let targetScore = 11;

let match = createMatch({ target: 11, initialServer: 'P' });
let server = 'P';
let pointResolved = false;
let lastPoint = null;
let pendingAfterPoint = null;
let pointTimer = 0;
let tossTimer = 0;
let tossDuration = 0.42;
let tossData = null;
let serveTimer = 0;

let rallyHits = 0;
let longestRally = 0;
let totalHits = 0;
let armedLoop = false;

let hitCooldown = { P: 0, C: 0 };
let landingPrediction = null;
let predictionTimer = 0;

let aiState = { targetX: 0, reactTimer: 0, swingCooldown: 0 };

const nearPad = { side: 'P', x: 0, isAI: false, swing: 0, reach: PAD_REACH_HUMAN };
const farPad = { side: 'C', x: 0, isAI: true, swing: 0, reach: 0.27 };

const ball = { x: 0, y: 0.3, z: 1.5, vx: 0, vy: 0, vz: 0, spin: 0, inPlay: false, trail: [] };

let particles = [];
let shake = 0;

let calloutTimer = 0;
let calloutPersistent = false;

let demoResetTimer = 0;
let demoLastHitter = 'P';
let demoBounced = false;
let demoBounceSide = null;

const keys = new Set();
const activePointers = new Map(); // pointerId -> 'P' | 'C'

/* ------------------------------ utils ------------------------------ */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rand = (a, b) => a + Math.random() * (b - a);

/* ------------------------------ projection ------------------------------ */

function rawNdc(x, y, z) {
  const dx = x - CAM.x;
  const dy = y - CAM.y;
  const dz = z - CAM.z;
  const cx = dx * camB.rx + dy * camB.ry + dz * camB.rz;
  const cy = dx * camB.ux + dy * camB.uy + dz * camB.uz;
  const d = dx * camB.fx + dy * camB.fy + dz * camB.fz;
  return { ux: cx, uy: cy, d };
}

function project(x, y, z) {
  const n = rawNdc(x, y, z);
  const d = Math.max(0.18, n.d);
  return {
    x: W / 2 + (n.ux / d) * focal,
    y: centerY - (n.uy / d) * focal,
    d: n.d,
    s: focal / d,
  };
}

function layout() {
  const cs = getComputedStyle(stage);
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const scoreH = scorebar.offsetHeight || 56;
  const gap = 10;

  const availW = Math.max(260, stage.clientWidth - padX);
  const availH = Math.max(220, stage.clientHeight - padY - scoreH - gap);

  let w = availW;
  let h = availH;
  const aspect = w / h;
  const MIN_A = 0.6;
  const MAX_A = 1.9;
  if (aspect > MAX_A) w = h * MAX_A;
  else if (aspect < MIN_A) h = w / MIN_A;

  const nCssW = Math.max(260, Math.floor(w));
  const nCssH = Math.max(240, Math.floor(h));
  if (laidOut && nCssW === cssW && nCssH === cssH) return;

  cssW = nCssW;
  cssH = nCssH;
  W = 1200;
  H = Math.round(1200 / (cssW / cssH));

  play.style.width = cssW + 'px';
  frame.style.width = cssW + 'px';
  frame.style.height = cssH + 'px';
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);

  // Auto-fit focal length & vertical centre so the court + players sit nicely
  // in either landscape or portrait, without clipping the paddles.
  const portrait = H > W * 1.05;
  const probe = [
    [-0.7625, 0, 1.37], [0.7625, 0, 1.37],
    [-0.95, 0.42, 1.52], [0.95, 0.42, 1.52],
    [-0.95, 0.5, -1.5], [0.95, 0.5, -1.5],
    [-0.915, 0.1525, 0], [0.915, 0.1525, 0],
    [0, 1.43, -1.84], [0, 1.15, -0.2],
    [0, 0.05, 1.55], [0, 0, 1.37],
  ];
  let maxAbsUx = 0.01;
  let uyTop = -Infinity;
  let uyBottom = Infinity;
  for (const [x, y, z] of probe) {
    const n = rawNdc(x, y, z);
    const ux = n.ux / n.d;
    const uy = n.uy / n.d;
    maxAbsUx = Math.max(maxAbsUx, Math.abs(ux));
    uyTop = Math.max(uyTop, uy);
    uyBottom = Math.min(uyBottom, uy);
  }
  const desiredW = W * (portrait ? 0.95 : 0.93);
  const desiredH = H * (portrait ? 0.72 : 0.82);
  const focalW = desiredW / (2 * maxAbsUx);
  const focalH = desiredH / (uyTop - uyBottom);
  focal = Math.min(focalW, focalH);
  const targetCenterY = H * (portrait ? 0.46 : 0.49);
  centerY = targetCenterY + ((uyTop + uyBottom) / 2) * focal;
  paddleDepth = rawNdc(0, 0.42, 1.5).d;
  laidOut = true;
}

let layoutRaf = 0;
function requestLayout() {
  if (layoutRaf) return;
  layoutRaf = requestAnimationFrame(() => {
    layoutRaf = 0;
    layout();
  });
}

/* ------------------------------ HUD / overlays ------------------------------ */

function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function hideAllOverlays() {
  hide(menuOverlay);
  hide(pauseOverlay);
  hide(overOverlay);
}

function flashScore(el) {
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

function updateScoreDom() {
  scoreLEl.textContent = String(match.scores.P);
  scoreREl.textContent = String(match.scores.C);
}

function updateMid() {
  const l = match.scores.P;
  const r = match.scores.C;
  let main = `FIRST TO ${match.target}`;
  if (ui !== 'menu' && ui !== 'over') {
    if (isDeuce(match)) {
      main = 'DEUCE';
    } else if ((l >= match.target - 1 && l - r >= 1) || (r >= match.target - 1 && r - l >= 1)) {
      main = 'MATCH POINT';
    }
  }
  matchInfoEl.textContent = main;
  matchInfoEl.classList.toggle('hot', main === 'DEUCE' || main === 'MATCH POINT');
}

function updateServeInfo() {
  if (ui === 'menu' || ui === 'over') {
    serveInfoEl.textContent = ui === 'over' ? 'GAME' : '';
    serveInfoEl.className = 'serve-info';
    return;
  }
  let label;
  if (mode === '1p') label = server === 'P' ? 'YOUR SERVE' : 'CPU SERVES';
  else label = server === 'P' ? 'P1 SERVES' : 'P2 SERVES';
  serveInfoEl.textContent = label;
  serveInfoEl.className = 'serve-info ' + (server === 'P' ? 'yours' : 'away');
}

function updateHudLabels() {
  const is1p = mode === '1p';
  tagLEl.textContent = is1p ? 'YOU' : 'P1';
  tagREl.textContent = is1p ? `CPU · ${DIFF_LABEL[difficulty]}` : 'P2';
  hintMainEl.innerHTML = is1p
    ? 'Move mouse or <kbd>A</kbd>/<kbd>D</kbd> · swing <kbd>Space</kbd> or click · <kbd>Shift</kbd> = topspin'
    : 'P1 <kbd>A</kbd>/<kbd>D</kbd> · <kbd>F</kbd> swing · <kbd>G</kbd> loop &nbsp;|&nbsp; P2 <kbd>←</kbd>/<kbd>→</kbd> · <kbd>Enter</kbd> swing · <kbd>.</kbd> loop';
  updateMid();
  updateServeInfo();
}

function showCallout(title, sub = '', kind = 'info', duration = 1100) {
  calloutTitle.textContent = title;
  calloutSub.textContent = sub || '';
  callout.dataset.kind = kind;
  callout.classList.add('show');
  if (duration > 0) {
    calloutTimer = duration / 1000;
    calloutPersistent = false;
  } else {
    calloutTimer = 0;
    calloutPersistent = true;
  }
}

function clearCallout() {
  callout.classList.remove('show');
  calloutTimer = 0;
  calloutPersistent = false;
}

function syncSoundBtn() {
  soundBtn.classList.toggle('muted', audio.muted);
  soundBtn.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  soundBtn.title = audio.muted ? 'Unmute (M)' : 'Mute (M)';
}

function toggleSound() {
  audio.setMuted(!audio.muted);
  syncSoundBtn();
  if (!audio.muted) audio.click();
}

function syncSpinBtn() {
  spinBtn.classList.toggle('is-active', armedLoop);
  spinBtn.setAttribute('aria-pressed', armedLoop ? 'true' : 'false');
  spinBtn.title = armedLoop ? 'Topspin loop armed — press T or Shift to drive' : 'Arm topspin loop (T)';
}

function toggleArmedLoop(force) {
  armedLoop = typeof force === 'boolean' ? force : !armedLoop;
  syncSpinBtn();
  audio.click();
}

/* ------------------------------ prefs & menu ------------------------------ */

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (p.mode === '1p' || p.mode === '2p') mode = p.mode;
    if (p.difficulty === 'easy' || p.difficulty === 'normal' || p.difficulty === 'hard') difficulty = p.difficulty;
    if ([7, 11, 21].includes(p.targetScore)) targetScore = p.targetScore;
  } catch (_) { /* ignore */ }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ mode, difficulty, targetScore }));
  } catch (_) { /* ignore */ }
}

function syncMenu() {
  document.querySelectorAll('.seg[data-mode]').forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  document.querySelectorAll('.seg[data-diff]').forEach((b) => {
    const on = b.dataset.diff === difficulty;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  document.querySelectorAll('.seg[data-target]').forEach((b) => {
    const on = Number(b.dataset.target) === targetScore;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  difficultyGroup.classList.toggle('hidden', mode === '2p');
  updateHudLabels();
  savePrefs();
}

/* ------------------------------ match flow ------------------------------ */

function serveOriginX(side) {
  if (side === 'P') return clamp(nearPad.x, 0.22, 0.7);
  return clamp(farPad.x, -0.7, -0.22);
}

function setupServe(serverSide) {
  server = serverSide;
  phase = 'serveWait';
  pointResolved = false;
  pendingAfterPoint = null;
  match.isServe = true;
  match.lastHitter = server;
  match.bouncesSinceHit = 0;
  match.lastBounceSide = null;
  match.netTouched = false;
  match.serveNetTouched = false;
  ball.inPlay = false;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.spin = 0;
  ball.trail.length = 0;
  landingPrediction = null;
  predictionTimer = 0;
  hitCooldown.P = 0;
  hitCooldown.C = 0;
  aiState = { targetX: 0, reactTimer: 0, swingCooldown: 0 };

  const sign = server === 'P' ? 1 : -1;

  if (server === 'P') {
    nearPad.x = clamp(0, 0.22, 0.7);
    farPad.x = 0;
  } else if (farPad.isAI) {
    farPad.x = -rand(0.3, 0.58);
    nearPad.x = 0;
  } else {
    farPad.x = clamp(0, -0.7, -0.22);
    nearPad.x = 0;
  }

  ball.x = serveOriginX(server);
  ball.y = 0.2;
  ball.z = sign * 1.52;

  serveTimer = server === 'C' && farPad.isAI ? AI_CFG[difficulty].serveDelay : 0;
  tossTimer = 0;

  if (server === 'P') {
    showCallout('YOUR SERVE', 'Slide to aim · tap or press Space to serve', 'serve', 0);
  } else if (farPad.isAI) {
    showCallout('CPU SERVES', 'Diagonal serve incoming', 'away', 0);
  } else {
    showCallout('P2 SERVES', 'Move ←/→ · press Enter to serve', 'away', 0);
  }
  updateServeInfo();
  updateMid();
}

function beginToss(serverSide) {
  if (phase !== 'serveWait') return;
  phase = 'toss';
  tossTimer = tossDuration;
  const sign = serverSide === 'P' ? 1 : -1;
  const ox = serveOriginX(serverSide);
  let tx = -ox;
  let tz = -sign * 0.85;

  if (serverSide === 'C' && farPad.isAI) {
    const conf = AI_CFG[difficulty];
    tx = clamp(-ox + rand(-1, 1) * conf.aimError * 0.35, 0.18, 0.72);
    tz = -sign * rand(0.78, 0.96);
    farPad.x = ox;
  } else if (serverSide === 'P') {
    nearPad.x = ox;
  } else {
    farPad.x = ox;
  }

  tossData = { side: serverSide, ox, tx, tz, sign };
  ball.x = ox;
  ball.y = 0.2;
  ball.z = sign * 1.52;
  ball.inPlay = false;
  ball.trail.length = 0;
  const pad = serverSide === 'P' ? nearPad : farPad;
  pad.swing = 0.45;
  clearCallout();
  audio.toss();
}

function updateTossBall(p) {
  const { ox, sign } = tossData;
  ball.x = ox;
  ball.z = sign * 1.52;
  ball.y = 0.2 + 0.82 * p * (1 - p) + 0.12 * p;
}

function strikeServe() {
  const { side, ox, tx, tz, sign } = tossData;
  const spin = 1.1;
  const v = solveServe({ x0: ox, y0: 0.32, z0: sign * 1.52, targetX: tx, targetZ: tz, spin });
  ball.x = ox;
  ball.y = 0.32;
  ball.z = sign * 1.52;
  ball.vx = v.vx;
  ball.vy = v.vy;
  ball.vz = v.vz;
  ball.spin = v.spin;
  ball.inPlay = true;
  ball.trail.length = 0;

  onServeStruck(match, side);
  phase = 'rally';
  pointResolved = false;
  rallyHits = 0;
  hitCooldown[side] = 0.25;
  const pad = side === 'P' ? nearPad : farPad;
  pad.swing = 1;
  audio.serve();
  spawnBurst(ball.x, ball.y, ball.z, 8, side === 'P' ? PALETTE.lime : PALETTE.cyan, v.vx, v.vy, v.vz, 0.8);
  landingPrediction = null;
  predictionTimer = 0;
  clearCallout();
  updateServeInfo();
}

function startMatch(playSound = true) {
  if (playSound) { audio.unlock(); audio.click(); }
  hideAllOverlays();
  clearCallout();
  const initialServer = mode === '1p' ? 'P' : (Math.random() < 0.5 ? 'P' : 'C');
  match = createMatch({ target: targetScore, initialServer });
  updateScoreDom();
  scoreLEl.classList.remove('pop');
  scoreREl.classList.remove('pop');

  nearPad.isAI = false;
  farPad.isAI = mode === '1p';
  nearPad.reach = PAD_REACH_HUMAN;
  farPad.reach = AI_CFG[difficulty].reach;
  nearPad.x = 0;
  farPad.x = 0;
  nearPad.swing = 0;
  farPad.swing = 0;
  hitCooldown = { P: 0, C: 0 };
  rallyHits = 0;
  longestRally = 0;
  totalHits = 0;
  particles.length = 0;
  ball.trail.length = 0;
  shake = 0;
  armedLoop = false;
  syncSpinBtn();
  keys.clear();
  activePointers.clear();

  ui = 'playing';
  frame.classList.add('playing');
  pauseBtn.disabled = false;
  pauseBtn.setAttribute('aria-label', 'Pause game');
  pauseBtn.title = 'Pause (P)';
  updateHudLabels();
  setupServe(serverFor(match));
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  lastFrame = performance.now();
  acc = 0;
}

function enterMenu(playSound = true) {
  if (playSound) audio.click();
  hideAllOverlays();
  show(menuOverlay);
  clearCallout();
  ui = 'menu';
  phase = 'demo';
  frame.classList.remove('playing');
  pauseBtn.disabled = true;
  pauseBtn.setAttribute('aria-label', 'Pause game');
  match = createMatch({ target: targetScore, initialServer: 'P' });
  updateScoreDom();
  scoreLEl.classList.remove('pop');
  scoreREl.classList.remove('pop');
  nearPad.isAI = true;
  farPad.isAI = true;
  nearPad.x = 0;
  farPad.x = 0;
  nearPad.swing = 0;
  farPad.swing = 0;
  keys.clear();
  activePointers.clear();
  particles.length = 0;
  shake = 0;
  landingPrediction = null;
  setupDemo();
  updateHudLabels();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function setupDemo() {
  ball.inPlay = false;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.spin = 0;
  ball.x = 0.35;
  ball.y = 0.26;
  ball.z = 1.3;
  ball.trail.length = 0;
  demoResetTimer = 0.6;
  demoLastHitter = 'P';
  demoBounced = false;
  demoBounceSide = null;
}

function pauseGame() {
  if (ui !== 'playing') return;
  ui = 'paused';
  keys.clear();
  pauseInfo.textContent = `${mode === '1p' ? `vs CPU · ${DIFF_LABEL[difficulty]}` : '2 players'} · first to ${match.target} · win by 2`;
  show(pauseOverlay);
  frame.classList.remove('playing');
  pauseBtn.setAttribute('aria-label', 'Resume game');
  pauseBtn.title = 'Resume (P)';
  audio.click();
}

function resumeGame() {
  if (ui !== 'paused') return;
  ui = 'playing';
  hide(pauseOverlay);
  frame.classList.add('playing');
  pauseBtn.setAttribute('aria-label', 'Pause game');
  pauseBtn.title = 'Pause (P)';
  keys.clear();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  audio.click();
  lastFrame = performance.now();
  acc = 0;
}

function winnerTitle(winner, isGameOver) {
  const prefix = isGameOver ? 'GAME' : 'POINT';
  if (mode === '1p') return winner === 'P' ? `${prefix} · YOU` : `${prefix} · CPU`;
  return winner === 'P' ? `${prefix} · P1` : `${prefix} · P2`;
}

function resolvePoint(winner, reason) {
  if (pointResolved) return;
  pointResolved = true;
  lastPoint = { winner, reason };
  const over = awardPoint(match, winner);
  if (winner === 'P') { scoreLEl.textContent = String(match.scores.P); flashScore(scoreLEl); }
  else { scoreREl.textContent = String(match.scores.C); flashScore(scoreREl); }
  phase = 'point';
  pointTimer = over ? 1.35 : 1.1;
  pendingAfterPoint = over ? 'over' : 'serve';
  shake = Math.max(shake, over ? 5 : 3);
  updateMid();
  const title = winnerTitle(winner, over);
  const kind = winner === 'P' ? 'point' : 'away';
  if (over) {
    audio.win();
    confetti();
    showCallout(title, `${match.scores.P} – ${match.scores.C}`, 'win', 1300);
  } else {
    audio.point();
    showCallout(title, REASONS[reason] || '', kind, 1050);
  }
}

function afterPointDelay() {
  const action = pendingAfterPoint;
  pendingAfterPoint = null;
  if (action === 'over') {
    ui = 'over';
    phase = 'over';
    showGameOver();
  } else if (action === 'let') {
    setupServe(server);
  } else {
    setupServe(serverFor(match));
  }
}

function showGameOver() {
  const leftWon = match.winner === 'P';
  const is1p = mode === '1p';
  overKicker.textContent = is1p ? (leftWon ? 'YOU WIN' : 'YOU LOSE') : 'MATCH OVER';
  overTitle.textContent = is1p
    ? (leftWon ? 'You win!' : 'CPU wins')
    : (leftWon ? 'Player 1 wins' : 'Player 2 wins');
  overTitle.classList.toggle('lose', is1p && !leftWon);
  overScore.textContent = `${match.scores.P} – ${match.scores.C}`;
  overStats.textContent = `Longest rally ${longestRally} · ${totalHits} return${totalHits === 1 ? '' : 's'}`;
  show(overOverlay);
  frame.classList.remove('playing');
  pauseBtn.disabled = true;
  updateMid();
  updateServeInfo();
}

/* ------------------------------ rule results ------------------------------ */

function handleRuleResult(res) {
  if (!res || res.kind === 'continue') return;
  if (res.kind === 'let') {
    pointResolved = true;
    phase = 'point';
    pointTimer = 0.95;
    pendingAfterPoint = 'let';
    audio.let();
    showCallout('LET', 'Serve clipped the net — replay the serve', 'info', 950);
    return;
  }
  if (res.kind === 'point') {
    resolvePoint(res.winner, res.reason);
  }
}

function stepBallWithRules(dt) {
  if (!ball.inPlay) return;
  const ev = stepBall(ball, dt);
  if (!ev) return;
  if (ev.type === 'net') {
    onNetTouch(match);
    audio.net(ev.cord);
    spawnBurst(ev.x, Math.max(0.03, ev.y), 0.02, ev.cord ? 6 : 9, '#e3edf8', 0, 0.5, 0, 0.55);
    return;
  }
  if (ev.type === 'bounce') {
    const side = ev.z >= 0 ? 'P' : 'C';
    const res = onTableBounce(match, ev.x, ev.z);
    audio.bounce();
    spawnBurst(ev.x, 0.03, ev.z, 5, side === 'P' ? PALETTE.cyan : PALETTE.lime, 0, 0.7, 0, 0.5);
    handleRuleResult(res);
    return;
  }
  if (ev.type === 'off') {
    const res = onOffTable(match);
    handleRuleResult(res);
  }
}

/* ------------------------------ hitting ------------------------------ */

function canReceive(side) {
  if (ui !== 'playing' || phase !== 'rally' || pointResolved || !ball.inPlay) return false;
  if (match.isServe) return false;
  if (match.bouncesSinceHit < 1 || match.lastBounceSide !== side) return false;
  const sign = side === 'P' ? 1 : -1;
  if (ball.z * sign <= 0.02) return false;
  if (ball.y < 0.04 || ball.y > 1.35) return false;
  if (Math.abs(ball.z) > 2.3) return false;
  return true;
}

function registerHit(side, targetX, targetZ, type, speedMul = 1) {
  const sign = side === 'P' ? 1 : -1;
  const spec = SHOTS[type];
  const pad = side === 'P' ? nearPad : farPad;

  const v = solveShot(
    { x: ball.x, y: ball.y, z: ball.z },
    targetX,
    targetZ,
    { speed: spec.speed * speedMul, spin: spec.spin, netClear: spec.netClear }
  );
  ball.vx = v.vx;
  ball.vy = v.vy;
  ball.vz = v.vz;
  ball.spin = v.spin;

  onRallyHit(match, side);
  pointResolved = false;
  phase = 'rally';
  rallyHits += 1;
  totalHits += 1;
  if (rallyHits > longestRally) longestRally = rallyHits;

  pad.swing = 1;
  hitCooldown[side] = 0.2;
  landingPrediction = null;
  predictionTimer = 0;
  clearCallout();

  const speed = Math.hypot(v.vx, v.vy, v.vz);
  audio.hit(type, speed);
  spawnBurst(
    ball.x, ball.y, ball.z,
    type === 'smash' ? 18 : type === 'loop' ? 12 : 9,
    side === 'P' ? PALETTE.lime : PALETTE.cyan,
    v.vx, v.vy, v.vz,
    type === 'smash' ? 1.3 : 1
  );
  if (type === 'smash') shake = Math.max(shake, 3.2);
  updateMid();
  return true;
}

function humanHit(side, loop) {
  const pad = side === 'P' ? nearPad : farPad;
  const can = canReceive(side) && ball.y >= 0.04;
  const reach = PAD_REACH_HUMAN;
  const inReach = Math.abs(ball.x - pad.x) <= reach;
  if (can && inReach) {
    const off = clamp((ball.x - pad.x) / reach, -1, 1);
    const type = loop ? 'loop' : (ball.y > 0.36 ? 'smash' : 'drive');
    const targetX = clamp(-off * 0.66 + rand(-0.012, 0.012), -0.72, 0.72);
    const depth = SHOTS[type].depth + rand(-0.03, 0.03);
    const targetZ = -(side === 'P' ? 1 : -1) * depth;
    return registerHit(side, targetX, targetZ, type, 1);
  }
  return false;
}

function attemptHumanHit(side, loop) {
  if (ui !== 'playing' || phase !== 'rally') return false;
  const pad = side === 'P' ? nearPad : farPad;
  if (pad.isAI) return false;
  if (hitCooldown[side] > 0) return false;
  pad.swing = Math.max(pad.swing, 0.55);
  const ok = humanHit(side, loop);
  if (!ok) {
    hitCooldown[side] = 0.15;
    audio.whiff();
  }
  return ok;
}

/* ------------------------------ AI ------------------------------ */

function aiThink(dt) {
  if (phase !== 'rally') return;
  const conf = AI_CFG[difficulty];
  const pad = farPad;
  const side = 'C';

  aiState.swingCooldown = Math.max(0, aiState.swingCooldown - dt);

  if (canReceive(side)) {
    // Ball has already bounced on the far side: track it directly.
    aiState.targetX = clamp(ball.x + ball.vx * 0.035, -PAD_MAX_X, PAD_MAX_X);
  } else {
    aiState.reactTimer -= dt;
    if (aiState.reactTimer <= 0) {
      aiState.reactTimer = conf.react * rand(0.75, 1.3);
      const pred = predictForReceiver(ball, side);
      if (pred) {
        aiState.targetX = clamp(pred.x + rand(-1, 1) * conf.posError, -PAD_MAX_X, PAD_MAX_X);
      } else {
        aiState.targetX = clamp(ball.x * 0.15 - 0.04, -0.4, 0.4);
      }
    }
  }

  const maxStep = conf.speed * dt;
  pad.x += clamp(aiState.targetX - pad.x, -maxStep, maxStep);
  pad.x = clamp(pad.x, -PAD_MAX_X, PAD_MAX_X);

  if (aiState.swingCooldown > 0) return;

  const isReceiver = canReceive(side);
  if (isReceiver && ball.y >= 0.085 && Math.abs(ball.x - pad.x) <= conf.reach) {
    aiState.swingCooldown = 0.22;
    const sign = 1; // hitting toward the near side (positive z)
    const oppPad = nearPad;
    let type = 'drive';
    const r = Math.random();
    if (ball.y > 0.36 && r < conf.smashProb) type = 'smash';
    else if (r < conf.loopProb) type = 'loop';

    let targetX = (oppPad.x >= 0 ? -1 : 1) * rand(0.28, 0.62) + rand(-1, 1) * conf.aimError;
    let depth = SHOTS[type].depth + rand(-0.06, 0.06);
    if (Math.random() < conf.mistake) {
      if (Math.random() < 0.5) targetX = (Math.random() < 0.5 ? 1 : -1) * 0.9;
      else depth = 1.58;
    }
    targetX = clamp(targetX, -0.9, 0.9);
    const targetZ = -(side === 'P' ? 1 : -1) * depth; // C hits toward +z
    void sign;
    registerHit(side, targetX, targetZ, type, conf.power);
  }
}

/* ------------------------------ paddles & input movement ------------------------------ */

function updatePaddles(dt) {
  // Near player (always human)
  let dir = 0;
  if (keys.has('KeyA')) dir -= 1;
  if (keys.has('KeyD')) dir += 1;
  if (mode === '1p') {
    if (keys.has('ArrowLeft')) dir -= 1;
    if (keys.has('ArrowRight')) dir += 1;
  }
  if (dir !== 0) nearPad.x += dir * 2.6 * dt;

  // Far player (human only in 2P)
  if (!farPad.isAI) {
    let d2 = 0;
    if (keys.has('ArrowLeft')) d2 -= 1;
    if (keys.has('ArrowRight')) d2 += 1;
    if (d2 !== 0) farPad.x += d2 * 2.6 * dt;
  }

  // Serving-side constraints (serve from your right half)
  if (phase === 'serveWait' || phase === 'toss') {
    if (server === 'P') nearPad.x = clamp(nearPad.x, 0.22, 0.7);
    if (server === 'C' && !farPad.isAI) farPad.x = clamp(farPad.x, -0.7, -0.22);
  }

  nearPad.x = clamp(nearPad.x, -PAD_MAX_X, PAD_MAX_X);
  farPad.x = clamp(farPad.x, -PAD_MAX_X, PAD_MAX_X);
}

/* ------------------------------ demo mode ------------------------------ */

function stepDemo(dt) {
  // Paddles lazily follow the ball
  for (const pad of [nearPad, farPad]) {
    const target = clamp(ball.x * 0.85 + (pad.side === 'P' ? 0.05 : -0.05), -0.8, 0.8);
    pad.x += clamp(target - pad.x, -1.9 * dt, 1.9 * dt);
    pad.x = clamp(pad.x, -PAD_MAX_X, PAD_MAX_X);
  }

  if (!ball.inPlay) {
    demoResetTimer -= dt;
    if (demoResetTimer <= 0) {
      const sx = rand(-0.45, 0.45);
      const tx = rand(-0.5, 0.5);
      const tz = -rand(0.72, 1.05);
      const v = solveShot({ x: sx, y: 0.3, z: 1.15 }, tx, tz, { speed: 7.6, spin: 3.2, netClear: 0.07 });
      ball.x = sx;
      ball.y = 0.3;
      ball.z = 1.15;
      ball.vx = v.vx;
      ball.vy = v.vy;
      ball.vz = v.vz;
      ball.spin = v.spin;
      ball.inPlay = true;
      ball.trail.length = 0;
      demoLastHitter = 'P';
      demoBounced = false;
      demoBounceSide = null;
    }
    return;
  }

  const ev = stepBall(ball, dt);
  if (ev) {
    if (ev.type === 'bounce') {
      const side = ev.z >= 0 ? 'P' : 'C';
      spawnBurst(ev.x, 0.03, ev.z, 4, side === 'P' ? PALETTE.cyan : PALETTE.lime, 0, 0.7, 0, 0.5);
      if (side === demoLastHitter || demoBounced) {
        ball.inPlay = false;
        demoResetTimer = 0.45;
        return;
      }
      demoBounced = true;
      demoBounceSide = side;
    } else if (ev.type === 'net') {
      spawnBurst(ev.x, Math.max(0.03, ev.y), 0.02, 6, '#e3edf8', 0, 0.5, 0, 0.5);
      if (!ev.cord) {
        ball.inPlay = false;
        demoResetTimer = 0.4;
      }
    } else if (ev.type === 'off') {
      ball.inPlay = false;
      demoResetTimer = 0.45;
    }
  }

  ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
  if (ball.trail.length > 34) ball.trail.shift();

  if (ball.inPlay && demoBounced) {
    const side = demoBounceSide;
    const pad = side === 'P' ? nearPad : farPad;
    if (ball.y >= 0.1 && ball.y <= 0.95 && Math.abs(ball.x - pad.x) <= 0.3) {
      const sign = side === 'P' ? 1 : -1;
      const tx = rand(-0.55, 0.55);
      const tz = -sign * rand(0.72, 1.05);
      const v = solveShot({ x: ball.x, y: ball.y, z: ball.z }, tx, tz, { speed: 7.4, spin: 3.4, netClear: 0.07 });
      ball.vx = v.vx;
      ball.vy = v.vy;
      ball.vz = v.vz;
      ball.spin = v.spin;
      demoLastHitter = side;
      demoBounced = false;
      demoBounceSide = null;
      pad.swing = 1;
      spawnBurst(ball.x, ball.y, ball.z, 5, side === 'P' ? PALETTE.lime : PALETTE.cyan, v.vx, v.vy, v.vz, 0.8);
    }
  }
}

/* ------------------------------ fixed step ------------------------------ */

function step(dt) {
  if (ui === 'menu') {
    stepDemo(dt);
    return;
  }
  if (ui !== 'playing') return;

  hitCooldown.P = Math.max(0, hitCooldown.P - dt);
  hitCooldown.C = Math.max(0, hitCooldown.C - dt);
  if (calloutTimer > 0) {
    calloutTimer -= dt;
    if (calloutTimer <= 0) {
      if (!calloutPersistent) callout.classList.remove('show');
    }
  }

  if (phase === 'serveWait') {
    updatePaddles(dt);
    if (server === 'P') {
      ball.x = serveOriginX('P');
      ball.y = 0.2;
      ball.z = 1.52;
    } else if (!farPad.isAI) {
      ball.x = serveOriginX('C');
      ball.y = 0.2;
      ball.z = -1.52;
    }
    if (server === 'C' && farPad.isAI) {
      serveTimer -= dt;
      if (serveTimer <= 0) beginToss('C');
    }
    return;
  }

  if (phase === 'toss') {
    updatePaddles(dt);
    tossTimer -= dt;
    const p = clamp(1 - tossTimer / tossDuration, 0, 1);
    updateTossBall(p);
    if (tossTimer <= 0) strikeServe();
    return;
  }

  if (phase === 'point') {
    updatePaddles(dt);
    if (ball.inPlay) {
      const ev = stepBall(ball, dt);
      if (ev && ev.type === 'bounce') {
        spawnBurst(ev.x, 0.03, ev.z, 3, '#dff3ff', 0, 0.6, 0, 0.45);
      }
      ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
      if (ball.trail.length > 34) ball.trail.shift();
    }
    pointTimer -= dt;
    if (pointTimer <= 0) afterPointDelay();
    return;
  }

  if (phase === 'over') return;

  // Rally
  updatePaddles(dt);
  if (farPad.isAI) aiThink(dt);
  if (ball.inPlay) stepBallWithRules(dt);
  if (ball.inPlay) {
    ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
    if (ball.trail.length > 34) ball.trail.shift();
  }
  predictionTimer -= dt;
  if (predictionTimer <= 0) {
    predictionTimer = 0.055;
    landingPrediction = ball.inPlay && phase === 'rally' ? predictLanding(ball) : null;
  }
}

/* ------------------------------ particles ------------------------------ */

function trimParticles() {
  if (particles.length > 420) particles.splice(0, particles.length - 420);
}

function spawnBurst(x, y, z, count, color, vx = 0, vy = 0, vz = 0, scale = 1) {
  const n = reduceMotion ? Math.max(2, Math.ceil(count * 0.35)) : count;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const el = Math.random() * Math.PI - Math.PI / 2;
    const sp = rand(0.4, 2.0) * scale;
    const life = rand(0.22, 0.5) * (0.6 + scale * 0.5);
    particles.push({
      x, y, z,
      vx: Math.cos(a) * Math.cos(el) * sp + vx * 0.06,
      vy: Math.sin(el) * sp * 0.6 + 0.45 + vy * 0.035,
      vz: Math.sin(a) * Math.cos(el) * sp + vz * 0.06,
      life,
      max: life,
      size: rand(0.006, 0.015) * scale,
      color: Math.random() < 0.24 ? '#ffffff' : color,
      gravity: -4.5,
    });
  }
  trimParticles();
}

function confetti() {
  const n = reduceMotion ? 24 : 130;
  for (let i = 0; i < n; i++) {
    const life = rand(2.2, 3.8);
    particles.push({
      x: rand(-1.4, 1.4),
      y: rand(1.4, 2.9),
      z: rand(-1.6, 1.6),
      vx: rand(-0.25, 0.25),
      vy: rand(-0.25, 0.35),
      vz: rand(-0.25, 0.25),
      life,
      max: life,
      size: rand(0.02, 0.04),
      color: PALETTE.confetti[(Math.random() * PALETTE.confetti.length) | 0],
      gravity: -1.3,
      confetti: true,
      rot: rand(0, TAU),
      vr: rand(-7, 7),
    });
  }
  trimParticles();
}

function updateEffects(dt) {
  shake = Math.max(0, shake - dt * 20);
  nearPad.swing = Math.max(0, nearPad.swing - dt * 4.5);
  farPad.swing = Math.max(0, farPad.swing - dt * 4.5);
  if (!particles.length) return;
  let w = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) continue;
    p.vy += p.gravity * dt;
    const drag = Math.exp(-0.7 * dt);
    p.vx *= drag;
    p.vy *= drag;
    p.vz *= drag;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.vr) p.rot += p.vr * dt;
    particles[w++] = p;
  }
  particles.length = w;
}

/* ------------------------------ rendering ------------------------------ */

function roundedRectPath(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function polyPath(points) {
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function drawBackdrop() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#04060b');
  g.addColorStop(0.55, '#070b12');
  g.addColorStop(1, '#0a1018');
  ctx.fillStyle = g;
  ctx.fillRect(-60, -60, W + 120, H + 120);

  const rg = ctx.createRadialGradient(W * 0.5, H * 0.2, 0, W * 0.5, H * 0.2, W * 0.55);
  rg.addColorStop(0, 'rgba(69, 230, 255, 0.09)');
  rg.addColorStop(0.5, 'rgba(198, 255, 61, 0.035)');
  rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
}

function drawFloor() {
  const fy = -0.76;
  const corners = [project(-6, fy, -5.5), project(6, fy, -5.5), project(6, fy, 4.05), project(-6, fy, 4.05)];
  ctx.save();
  polyPath(corners);
  ctx.fillStyle = '#070c14';
  ctx.fill();
  ctx.clip();

  // Floor grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.034)';
  ctx.lineWidth = 1;
  for (let x = -4; x <= 4; x += 0.5) {
    const a = project(x, fy, -5.5);
    const b = project(x, fy, 4.05);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  for (let z = -5; z <= 4; z += 0.5) {
    const a = project(-6, fy, z);
    const b = project(6, fy, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Court spotlight
  ctx.fillStyle = 'rgba(96, 180, 230, 0.045)';
  ctx.beginPath();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const p = project(Math.cos(a) * 2.5, fy, -0.1 + Math.sin(a) * 2.5);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTable() {
  const hw = TABLE.halfW;
  const hl = TABLE.halfL;
  const apron = -0.035;

  // Legs (far to near)
  const legPositions = [
    [-0.66, -1.2], [0.66, -1.2], [-0.66, 1.2], [0.66, 1.2],
  ];
  ctx.fillStyle = '#08131e';
  for (const [lx, lz] of legPositions) {
    const a = project(lx - 0.035, apron, lz);
    const b = project(lx + 0.035, apron, lz);
    const c = project(lx + 0.035, -0.76, lz);
    const d = project(lx - 0.035, -0.76, lz);
    polyPath([a, b, c, d]);
    ctx.fill();
  }

  // Aprons (table thickness)
  ctx.fillStyle = '#0b2030';
  polyPath([project(-hw, 0, hl), project(hw, 0, hl), project(hw, apron, hl), project(-hw, apron, hl)]);
  ctx.fill();
  polyPath([project(-hw, 0, -hl), project(-hw, 0, hl), project(-hw, apron, hl), project(-hw, apron, -hl)]);
  ctx.fill();
  polyPath([project(hw, 0, hl), project(hw, 0, -hl), project(hw, apron, -hl), project(hw, apron, hl)]);
  ctx.fill();

  // Table surface
  const nL = project(-hw, 0, hl);
  const nR = project(hw, 0, hl);
  const fR = project(hw, 0, -hl);
  const fL = project(-hw, 0, -hl);
  const g = ctx.createLinearGradient(0, nL.y, 0, fL.y);
  g.addColorStop(0, '#16405a');
  g.addColorStop(0.55, '#0e2c40');
  g.addColorStop(1, '#0a2132');
  polyPath([nL, nR, fR, fL]);
  ctx.fillStyle = g;
  ctx.fill();

  // Subtle centre sheen
  const c = project(0, 0, 0);
  const rgr = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, Math.max(120, nR.x - nL.x) * 0.5);
  rgr.addColorStop(0, 'rgba(198, 255, 61, 0.07)');
  rgr.addColorStop(1, 'rgba(198, 255, 61, 0)');
  ctx.save();
  polyPath([nL, nR, fR, fL]);
  ctx.clip();
  ctx.fillStyle = rgr;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // White lines
  ctx.fillStyle = 'rgba(232, 244, 255, 0.82)';
  const line = 0.02;
  const rect = (x0, x1, z0, z1) => {
    polyPath([project(x0, 0, z0), project(x1, 0, z0), project(x1, 0, z1), project(x0, 0, z1)]);
    ctx.fill();
  };
  rect(-hw, -hw + line, -hl, hl);
  rect(hw - line, hw, -hl, hl);
  rect(-hw, hw, hl - line, hl);
  rect(-hw, hw, -hl, -hl + line);
  rect(-0.007, 0.007, -hl, hl);

  // Table edge glint
  ctx.strokeStyle = 'rgba(190, 230, 255, 0.28)';
  ctx.lineWidth = 1.4;
  polyPath([nL, nR, fR, fL]);
  ctx.stroke();
}

function drawNet() {
  const nw = NET.halfW;
  const nh = NET.height;
  const bL = project(-nw, 0, 0);
  const bR = project(nw, 0, 0);
  const tR = project(nw, nh, 0);
  const tL = project(-nw, nh, 0);
  const pMid = project(0, nh / 2, 0);
  const g = ctx.createLinearGradient(0, tL.y, 0, bL.y);
  g.addColorStop(0, 'rgba(190, 220, 245, 0.16)');
  g.addColorStop(1, 'rgba(120, 160, 190, 0.06)');
  polyPath([bL, bR, tR, tL]);
  ctx.fillStyle = g;
  ctx.fill();

  // Mesh
  ctx.save();
  ctx.strokeStyle = 'rgba(215, 235, 255, 0.2)';
  ctx.lineWidth = 1;
  for (let x = -0.9; x <= 0.901; x += 0.075) {
    const a = project(x, 0, 0);
    const b = project(x, nh, 0);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  for (const y of [0.045, 0.09, 0.125]) {
    const a = project(-nw, y, 0);
    const b = project(nw, y, 0);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();

  // Top tape
  ctx.save();
  ctx.shadowColor = 'rgba(220, 240, 255, 0.6)';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = 'rgba(244, 250, 255, 0.94)';
  ctx.lineWidth = Math.max(2.5, pMid.s * 0.012);
  ctx.beginPath();
  ctx.moveTo(tL.x, tL.y);
  ctx.lineTo(tR.x, tR.y);
  ctx.stroke();
  ctx.restore();

  // Posts
  ctx.strokeStyle = '#cfe2f2';
  ctx.lineWidth = Math.max(4, pMid.s * 0.022);
  ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    const bot = project(sx * nw, 0, 0);
    const top = project(sx * nw, nh + 0.012, 0);
    ctx.beginPath();
    ctx.moveTo(bot.x, bot.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
  }
}

function drawTableRing(x, z, radius, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const p = project(x + Math.cos(a) * radius, 0.006, z + Math.sin(a) * radius);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawWorldDashedLine(a, b, color) {
  const p1 = project(a.x, a.y, a.z);
  const p2 = project(b.x, b.y, b.z);
  ctx.save();
  ctx.setLineDash([7, 8]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  ctx.restore();
}

function drawMarkers(t) {
  if (ui !== 'playing') return;
  const pulse = 0.5 + 0.5 * Math.sin(t * 7);

  // Predicted bounce on the table
  if (phase === 'rally' && ball.inPlay && landingPrediction) {
    const lp = landingPrediction;
    const color = lp.side === 'P' ? PALETTE.cyan : PALETTE.lime;
    drawTableRing(lp.x, lp.z, 0.07 + pulse * 0.014, color, 0.72);
    const c = project(lp.x, 0.006, lp.z);
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c.x, c.y, Math.max(1.8, 0.012 * c.s), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Serve guide for human servers
  if (phase === 'serveWait' && (server === 'P' || !farPad.isAI)) {
    const sign = server === 'P' ? 1 : -1;
    const ox = serveOriginX(server);
    const tx = -ox;
    const tz = -sign * 0.85;
    drawWorldDashedLine(
      { x: ball.x, y: ball.y, z: ball.z },
      { x: tx, y: BALL_R, z: tz },
      'rgba(198, 255, 61, 0.4)'
    );
    drawTableRing(tx, tz, 0.075 + pulse * 0.012, server === 'P' ? PALETTE.lime : PALETTE.cyan, 0.9);
    drawTableRing(ox * 0.45, sign * 0.82, 0.05, '#ffffff', 0.35);
  }

  // Aim reticle for the human receiver
  if (phase === 'rally' && ball.inPlay && !match.isServe) {
    const receiver = other(match.lastHitter);
    const receiverIsHuman = receiver === 'P' || (receiver === 'C' && !farPad.isAI);
    if (receiverIsHuman) {
      const pad = receiver === 'P' ? nearPad : farPad;
      const reach = PAD_REACH_HUMAN;
      const off = clamp((ball.x - pad.x) / reach, -1, 1);
      const targetX = clamp(-off * 0.66, -0.72, 0.72);
      const type = armedLoop ? 'loop' : (ball.y > 0.36 ? 'smash' : 'drive');
      const targetZ = (receiver === 'P' ? -1 : 1) * SHOTS[type].depth;
      drawTableRing(targetX, targetZ, 0.062 + pulse * 0.01, '#ffffff', 0.6);
      const c = project(targetX, 0.006, targetZ);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      const r = Math.max(4, 0.022 * c.s);
      ctx.beginPath();
      ctx.moveTo(c.x - r, c.y);
      ctx.lineTo(c.x + r, c.y);
      ctx.moveTo(c.x, c.y - r * 0.6);
      ctx.lineTo(c.x, c.y + r * 0.6);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawBallShadow() {
  if (ball.y < -0.5) return;
  const onTable = Math.abs(ball.x) <= TABLE.halfW + 0.03 && Math.abs(ball.z) <= TABLE.halfL + 0.03;
  const groundY = onTable ? 0.004 : -0.756;
  const p = project(ball.x, groundY, ball.z);
  if (p.d <= 0.2) return;
  const h = Math.max(0, ball.y - (onTable ? 0 : -0.76));
  const alpha = clamp(0.44 - h * 0.34, 0.06, 0.44) * (onTable ? 1 : 0.5);
  const rad = 0.034 * p.s * (1 + h * 0.45);
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, rad * 1.3, rad * 0.58, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawFarAvatarBody() {
  if (ui === 'menu') return;
  if (mode === '1p' && ui === 'over') { /* still draw */ }
  const bodyX = clamp(ball.x * 0.06 + farPad.x * 0.22, -0.5, 0.5);
  const torso = project(bodyX, 0.74, -1.86);
  const head = project(bodyX, 1.25, -1.84);
  if (torso.d <= 0.2 || head.d <= 0.2) return;
  const s = torso.s;

  ctx.save();
  roundedRectPath(torso.x - 0.24 * s, torso.y - 0.34 * s, 0.48 * s, 0.78 * s, 0.17 * s);
  ctx.fillStyle = '#111b28';
  ctx.fill();
  ctx.strokeStyle = 'rgba(69, 230, 255, 0.2)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Neck + head
  ctx.fillStyle = '#16212f';
  ctx.fillRect(head.x - 0.055 * head.s, head.y + 0.1 * head.s, 0.11 * head.s, 0.14 * head.s);
  ctx.beginPath();
  ctx.arc(head.x, head.y, 0.155 * head.s, 0, TAU);
  ctx.fillStyle = '#1a2637';
  ctx.fill();
  ctx.strokeStyle = 'rgba(69, 230, 255, 0.32)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Headband accent
  ctx.strokeStyle = 'rgba(69, 230, 255, 0.7)';
  ctx.lineWidth = Math.max(2, 0.034 * head.s);
  ctx.beginPath();
  ctx.arc(head.x, head.y - 0.015 * head.s, 0.155 * head.s, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();
  ctx.restore();
}

function drawFarPaddle(t) {
  if (ui === 'menu') return;
  const bodyX = clamp(ball.x * 0.06 + farPad.x * 0.22, -0.5, 0.5);
  const pulse = Math.sin(Math.min(1, 1 - farPad.swing) * Math.PI);
  const zP = -1.5 + 0.22 * pulse;
  const yP = 0.37 + 0.03 * Math.sin(t * 2.1) - 0.05 * pulse;
  const p = project(farPad.x, yP, zP);
  if (p.d <= 0.2) return;
  const s = p.s;
  const tilt = clamp(farPad.x * 0.35, -0.35, 0.35) - 0.25 * pulse;

  // Arm from shoulder to paddle handle
  const sh = project(bodyX + 0.2 * Math.sign(farPad.x || 1), 0.95, -1.8);
  ctx.save();
  ctx.strokeStyle = '#162333';
  ctx.lineWidth = Math.max(3, 0.055 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sh.x, sh.y);
  ctx.lineTo(p.x + 0.02 * s, p.y + 0.13 * s);
  ctx.stroke();

  // Paddle handle
  ctx.translate(p.x, p.y);
  ctx.rotate(tilt);
  ctx.fillStyle = '#0d1722';
  roundedRectPath(-0.018 * s, 0.085 * s, 0.036 * s, 0.11 * s, 0.014 * s);
  ctx.fill();
  // Paddle face
  ctx.shadowColor = 'rgba(69, 230, 255, 0.9)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = PALETTE.cyan;
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.085 * s, 0.105 * s, 0, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.ellipse(-0.026 * s, -0.034 * s, 0.024 * s, 0.052 * s, -0.35, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawNearPaddle() {
  const pulse = Math.sin(Math.min(1, 1 - nearPad.swing) * Math.PI);
  const zP = 1.52 - 0.24 * pulse;
  const yP = 0.41 + 0.045 * pulse;
  const p = project(nearPad.x, yP, zP);
  if (p.d <= 0.2) return;
  const s = p.s;
  const tilt = clamp(nearPad.x * 0.16, -0.28, 0.28) + pulse * (nearPad.x >= 0 ? -0.32 : 0.32);
  const handle = project(nearPad.x, yP - 0.15, zP + 0.03);

  ctx.save();
  // Forearm hint from the bottom edge
  ctx.strokeStyle = '#111c2a';
  ctx.lineWidth = Math.max(6, 0.085 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(handle.x + (nearPad.x >= 0 ? 0.17 : -0.17) * s, Math.min(H + 20, handle.y + 0.4 * s));
  ctx.lineTo(handle.x, handle.y);
  ctx.stroke();

  ctx.translate(p.x, p.y);
  ctx.rotate(tilt);
  // Handle
  ctx.fillStyle = '#141f16';
  roundedRectPath(-0.022 * s, 0.085 * s, 0.044 * s, 0.12 * s, 0.016 * s);
  ctx.fill();
  // Rubber face
  ctx.shadowColor = 'rgba(198, 255, 61, 0.92)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = PALETTE.lime;
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.098 * s, 0.12 * s, 0, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;
  // Highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.ellipse(-0.032 * s, -0.04 * s, 0.026 * s, 0.06 * s, -0.35, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawTrail() {
  const trail = ball.trail;
  if (!trail.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = PALETTE.lime;
  for (let i = 0; i < trail.length; i++) {
    const q = trail[i];
    const p = project(q.x, q.y, q.z);
    if (p.d <= 0.2) continue;
    const k = (i + 1) / trail.length;
    ctx.globalAlpha = k * 0.16;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.2, 0.014 * p.s * k), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBall(t) {
  const p = project(ball.x, ball.y, ball.z);
  if (p.d <= 0.2) return;
  const rpx = Math.max(2.6, BALL_R * p.s * 1.42);

  ctx.save();
  ctx.shadowColor = 'rgba(214, 255, 150, 0.95)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#f4ffd9';
  ctx.beginPath();
  ctx.arc(p.x, p.y, rpx, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(p.x - rpx * 0.3, p.y - rpx * 0.32, rpx * 0.42, 0, TAU);
  ctx.fill();
  ctx.restore();

  // "Hit now" ring when the near player can reach the ball
  if (ui === 'playing' && canReceive('P') && Math.abs(ball.x - nearPad.x) <= PAD_REACH_HUMAN) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 14);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.4 + pulse * 0.45})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rpx + 9 + pulse * 3, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

function drawParticles() {
  if (!particles.length) return;
  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const q = particles[i];
    const p = project(q.x, q.y, q.z);
    if (p.d <= 0.2) continue;
    const a = clamp(q.life / q.max, 0, 1);
    const r = Math.max(1, q.size * p.s);
    if (q.confetti) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, a * 1.5);
      ctx.translate(p.x, p.y);
      ctx.rotate(q.rot || 0);
      ctx.fillStyle = q.color;
      ctx.fillRect(-r, -r * 0.55, r * 2, r * 1.1);
      ctx.restore();
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * (0.45 + a * 0.55), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function render(t) {
  const sh = reduceMotion ? 0 : shake;
  const ox = sh ? rand(-1, 1) * sh : 0;
  const oy = sh ? rand(-1, 1) * sh : 0;

  ctx.save();
  ctx.translate(ox, oy);
  drawBackdrop();
  drawFloor();
  drawFarAvatarBody();
  drawTable();
  drawMarkers(t);
  drawBallShadow();
  drawTrail();
  drawFarPaddle(t);
  if (ball.z < 0) drawBall(t);
  drawNet();
  if (ball.z >= 0 && ball.z <= 1.45) drawBall(t);
  drawNearPaddle();
  if (ball.z > 1.45) drawBall(t);
  drawParticles();
  ctx.restore();
}

/* ------------------------------ main loop ------------------------------ */

const STEP = 1 / 240;
let lastFrame = performance.now();
let acc = 0;

function frameLoop(now) {
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (dt > 0.1) dt = 0.1;
  if (dt < 0) dt = 0;

  if (ui !== 'paused') {
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 16) {
      step(STEP);
      acc -= STEP;
      steps += 1;
      if (ui === 'paused') { acc = 0; break; }
    }
    if (steps >= 16) acc = 0;
    updateEffects(dt);
  }

  render(now / 1000);
  requestAnimationFrame(frameLoop);
}

/* ------------------------------ pointer input ------------------------------ */

function pointerWorldX(clientX) {
  const rect = canvas.getBoundingClientRect();
  const px = ((clientX - rect.left) / rect.width) * W;
  return ((px - W / 2) / focal) * paddleDepth;
}

function pointerSide(e) {
  if (mode === '1p') return 'P';
  const rect = canvas.getBoundingClientRect();
  return e.clientY < rect.top + rect.height * 0.5 ? 'C' : 'P';
}

function servingHuman() {
  if (server === 'P') return true;
  return !farPad.isAI;
}

frame.addEventListener('pointerdown', (e) => {
  if (ui !== 'playing') return;
  if (e.target && e.target.closest('button')) return;
  if (e.pointerType === 'mouse' && e.button === 1) return;

  const side = pointerSide(e);
  const pad = side === 'P' ? nearPad : farPad;
  if (!pad.isAI) pad.x = clamp(pointerWorldX(e.clientX), -PAD_MAX_X, PAD_MAX_X);
  activePointers.set(e.pointerId, side);
  try { frame.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }

  if (phase === 'serveWait') {
    if (side !== server && mode === '2p') { /* wrong half */ }
    if (servingHuman() && (mode === '1p' || side === server)) {
      beginToss(server);
    }
    e.preventDefault();
    return;
  }

  if (phase === 'rally') {
    const loop = e.shiftKey || armedLoop || e.button === 2;
    if (mode === '1p') attemptHumanHit('P', loop);
    else attemptHumanHit(side, loop);
  }
  e.preventDefault();
});

frame.addEventListener('pointermove', (e) => {
  if (ui !== 'playing') return;
  const isTouch = e.pointerType === 'touch';
  let side;
  if (isTouch) {
    side = activePointers.get(e.pointerId);
    if (!side) return;
  } else {
    side = pointerSide(e);
  }
  const pad = side === 'P' ? nearPad : farPad;
  if (pad.isAI) return;
  pad.x = clamp(pointerWorldX(e.clientX), -PAD_MAX_X, PAD_MAX_X);
});

function releasePointer(e) {
  activePointers.delete(e.pointerId);
}
frame.addEventListener('pointerup', releasePointer);
frame.addEventListener('pointercancel', releasePointer);
frame.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

/* ------------------------------ keyboard input ------------------------------ */

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const code = e.code;

  if (code === 'KeyM') {
    if (!e.repeat) toggleSound();
    return;
  }
  if (code === 'KeyT') {
    if (!e.repeat) toggleArmedLoop();
    return;
  }
  if (code === 'KeyP' || code === 'Escape') {
    if (e.repeat) return;
    if (ui === 'paused') {
      e.preventDefault();
      resumeGame();
    } else if (ui === 'playing') {
      e.preventDefault();
      pauseGame();
    }
    return;
  }

  const confirm = code === 'Enter' || code === 'NumpadEnter' || code === 'Space';
  const buttonFocused = document.activeElement && document.activeElement.tagName === 'BUTTON';

  if (ui === 'menu') {
    if (confirm && !buttonFocused) {
      e.preventDefault();
      if (!e.repeat) startMatch();
    }
    return;
  }
  if (ui === 'over') {
    if (confirm && !buttonFocused) {
      e.preventDefault();
      if (!e.repeat) startMatch();
    }
    return;
  }
  if (ui === 'paused') {
    if (confirm && !buttonFocused) {
      e.preventDefault();
      if (!e.repeat) resumeGame();
    }
    return;
  }

  // Playing
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) e.preventDefault();

  // Serve
  if (phase === 'serveWait') {
    if (!e.repeat && (code === 'Space' || code === 'KeyF' || code === 'Enter')) {
      const wantsServe = mode === '1p' ? code === 'Space' : (server === 'P' ? (code === 'Space' || code === 'KeyF') : (code === 'Enter' || code === 'Space'));
      if (wantsServe && servingHuman()) beginToss(server);
    }
    if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(code)) keys.add(code);
    return;
  }
  if (phase === 'toss' || phase === 'point') {
    if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(code)) keys.add(code);
    return;
  }
  if (phase !== 'rally') return;

  // Rally swings / movement
  if (!e.repeat) {
    const loopMod = e.shiftKey || armedLoop;
    if (code === 'Space' || code === 'KeyF' || code === 'KeyX') {
      attemptHumanHit('P', loopMod);
    } else if (code === 'KeyZ' || code === 'KeyG') {
      attemptHumanHit('P', true);
    } else if (mode === '2p' && (code === 'Enter' || code === 'NumpadEnter')) {
      attemptHumanHit('C', loopMod);
    } else if (mode === '2p' && (code === 'Period' || code === 'RightShift')) {
      attemptHumanHit('C', true);
    }
  }
  if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(code)) keys.add(code);
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  if (ui === 'playing') pauseGame();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && ui === 'playing') pauseGame();
});

/* ------------------------------ buttons ------------------------------ */

document.querySelectorAll('.seg[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    mode = btn.dataset.mode;
    audio.unlock();
    audio.click();
    syncMenu();
  });
});

document.querySelectorAll('.seg[data-diff]').forEach((btn) => {
  btn.addEventListener('click', () => {
    difficulty = btn.dataset.diff;
    audio.unlock();
    audio.click();
    syncMenu();
  });
});

document.querySelectorAll('.seg[data-target]').forEach((btn) => {
  btn.addEventListener('click', () => {
    targetScore = Number(btn.dataset.target);
    audio.unlock();
    audio.click();
    syncMenu();
  });
});

playBtn.addEventListener('click', () => startMatch());
resumeBtn.addEventListener('click', () => resumeGame());
restartBtn.addEventListener('click', () => startMatch());
quitBtn.addEventListener('click', () => enterMenu());
againBtn.addEventListener('click', () => startMatch());
menuBtn.addEventListener('click', () => enterMenu());

soundBtn.addEventListener('click', () => {
  audio.unlock();
  toggleSound();
});

spinBtn.addEventListener('click', () => {
  audio.unlock();
  toggleArmedLoop();
});

pauseBtn.addEventListener('click', () => {
  if (ui === 'paused') resumeGame();
  else pauseGame();
});

/* ------------------------------ boot ------------------------------ */

loadPrefs();
syncMenu();
syncSoundBtn();
syncSpinBtn();
layout();
enterMenu(false);

window.addEventListener('resize', requestLayout);
window.addEventListener('orientationchange', requestLayout);
if ('ResizeObserver' in window) {
  new ResizeObserver(requestLayout).observe(stage);
}

requestAnimationFrame((now) => {
  lastFrame = now;
  requestAnimationFrame(frameLoop);
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // When a newer worker replaces an older one, reload once so the page
      // is fully served by the fresh version (guarded against loops).
      if (reloaded || !hadController) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js?v=3', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  });
}

/* Test / debugging hook — only with ?debug in the URL. */
if (new URLSearchParams(location.search).has('debug')) {
  window.__tt = {
    get state() {
      return {
        ui,
        phase,
        server,
        mode,
        difficulty,
        targetScore,
        armedLoop,
        scores: { ...match.scores },
        winner: match.winner,
        isServe: match.isServe,
        lastHitter: match.lastHitter,
        bouncesSinceHit: match.bouncesSinceHit,
        lastBounceSide: match.lastBounceSide,
        ball: {
          x: ball.x, y: ball.y, z: ball.z,
          vx: ball.vx, vy: ball.vy, vz: ball.vz, spin: ball.spin, inPlay: ball.inPlay,
        },
        paddles: {
          P: { x: nearPad.x, isAI: nearPad.isAI },
          C: { x: farPad.x, isAI: farPad.isAI },
        },
        rallies: { current: rallyHits, longest: longestRally, total: totalHits },
        canReceiveP: canReceive('P'),
        canReceiveC: canReceive('C'),
        inReachP: Math.abs(ball.x - nearPad.x) <= PAD_REACH_HUMAN,
        inReachC: Math.abs(ball.x - farPad.x) <= AI_CFG[difficulty].reach,
        landing: landingPrediction,
        lastPoint,
        W, H, focal, centerY,
      };
    },
    clientXForWorldX(worldX) {
      const rect = canvas.getBoundingClientRect();
      const px = W / 2 + (worldX / paddleDepth) * focal;
      return rect.left + (px / W) * rect.width;
    },
    frameRect() {
      const r = frame.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    },
    scorePoint(side) {
      if (ui !== 'playing' || !['serveWait', 'toss', 'rally'].includes(phase)) return false;
      resolvePoint(side === 'C' ? 'C' : 'P', 'test');
      return true;
    },
    skipDelay() {
      if (phase === 'point') pointTimer = 0.01;
    },
    setArmedLoop(v) {
      armedLoop = !!v;
      syncSpinBtn();
    },
    serveTarget() {
      if (phase !== 'serveWait') return null;
      const ox = serveOriginX(server);
      return { x: -ox, z: -(server === 'P' ? 1 : -1) * 0.85 };
    },
  };
}
