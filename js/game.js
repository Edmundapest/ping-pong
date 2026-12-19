import { createAudio } from './audio.js';

/* ------------------------------------------------------------------ *
 *  Neon Pong — a fast, satisfying table-tennis duel.
 *  Pure canvas + DOM, no dependencies. Physics runs on a fixed 120 Hz
 *  step so collisions stay stable even when the ball gets fast.
 * ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const audio = createAudio();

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
const hintsEl = document.getElementById('hints');
const hintMoveEl = document.getElementById('hintMove');
const soundBtn = document.getElementById('soundBtn');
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

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const PALETTE = {
  lime: '#c6ff3d',
  cyan: '#45e6ff',
  limeRgb: '198,255,61',
  cyanRgb: '69,230,255',
  confetti: ['#c6ff3d', '#45e6ff', '#ffffff', '#ffe066', '#ff7ab8'],
};

const CFG = {
  ballR: 9,
  paddleW: 16,
  paddleHFactor: 0.2,
  insetFactor: 0.028,
  ballSpeed: 500,
  speedUp: 1.045,
  maxSpeed: 1320,
  maxBounce: 1.05, // radians (~60°)
  winBy: 2,
  minAspect: 0.633,
  maxAspect: 1.9,
};

const AI = {
  easy: { speed: 340, err: 100, react: 0.2 },
  normal: { speed: 470, err: 50, react: 0.11 },
  hard: { speed: 635, err: 20, react: 0.05 },
};

const DIFF_LABEL = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
const PREFS_KEY = 'neon-pong-prefs';

/* ------------------------------ state ------------------------------ */

let W = 1000;
let H = 620;
let cssW = 1000;
let cssH = 620;
let laidOut = false;
let scaleV = 1; // vertical speed scale (H / 620)

let state = 'menu'; // menu | serve | play | point | paused | over
let prevState = 'serve';

let mode = '1p'; // '1p' | '2p'
let difficulty = 'normal';
let targetScore = 11;

let scores = { L: 0, R: 0 };
let serveDir = -1;
let serveTimer = 0;
let pointTimer = 0;
let pendingOver = false;
let winner = null;
let rally = 0;
let longestRally = 0;
let totalHits = 0;

const left = { side: 'L', x: 0, y: 0, w: CFG.paddleW, h: 124, vy: 0, pointer: null, isAI: true, flash: 0, aiTarget: null, aiClock: 0 };
const right = { side: 'R', x: 0, y: 0, w: CFG.paddleW, h: 124, vy: 0, pointer: null, isAI: true, flash: 0, aiTarget: null, aiClock: 0 };
const ball = { x: 500, y: 310, vx: 0, vy: 0, r: CFG.ballR, speed: CFG.ballSpeed, inPlay: false, trail: [], pulse: 0 };

let particles = [];
let shake = 0;

const keys = new Set();
const activePointers = new Map(); // pointerId -> 'L' | 'R'

/* ------------------------------ helpers ------------------------------ */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rand = (a, b) => a + Math.random() * (b - a);

/* ------------------------------ layout ------------------------------ */

function layout() {
  const cs = getComputedStyle(stage);
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const scoreH = scorebar.offsetHeight || 54;
  const gap = 10;

  const availW = Math.max(260, stage.clientWidth - padX);
  const availH = Math.max(220, stage.clientHeight - padY - scoreH - gap);

  let w = availW;
  let h = availH;
  const aspect = w / h;
  if (aspect > CFG.maxAspect) w = h * CFG.maxAspect;
  else if (aspect < CFG.minAspect) h = w / CFG.minAspect;

  const nCssW = Math.max(260, Math.floor(w));
  const nCssH = Math.max(240, Math.floor(h));
  if (laidOut && nCssW === cssW && nCssH === cssH) return;

  const prevW = W;
  const prevH = H;
  cssW = nCssW;
  cssH = nCssH;

  if (cssW >= cssH) {
    H = 620;
    W = Math.round(620 * (cssW / cssH));
  } else {
    W = 620;
    H = Math.round(620 * (cssH / cssW));
  }
  scaleV = H / 620;

  play.style.width = cssW + 'px';
  frame.style.width = cssW + 'px';
  frame.style.height = cssH + 'px';
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);

  const sx = W / prevW;
  const sy = H / prevH;
  const inset = Math.max(26, W * CFG.insetFactor);
  for (const pad of [left, right]) {
    pad.w = CFG.paddleW;
    pad.h = Math.round(clamp(H * CFG.paddleHFactor, 92, 200));
    pad.x = pad.side === 'L' ? inset : W - inset - pad.w;
    if (laidOut) {
      pad.y = clamp(pad.y * sy, pad.h / 2, H - pad.h / 2);
      if (pad.pointer != null) pad.pointer = clamp(pad.pointer * sy, pad.h / 2, H - pad.h / 2);
    } else {
      pad.y = H / 2;
    }
  }

  if (laidOut) {
    ball.x *= sx;
    ball.y *= sy;
  } else {
    ball.x = W / 2;
    ball.y = H / 2;
  }
  ball.x = clamp(ball.x, 0, W);
  ball.y = clamp(ball.y, 0, H);
  ball.r = CFG.ballR;
  ball.trail.length = 0;
  particles.length = 0;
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

/* ------------------------------ HUD ------------------------------ */

function updateHUDLabels() {
  const cpuLabel = `CPU · ${DIFF_LABEL[difficulty]}`;
  tagLEl.textContent = mode === '2p' ? 'P1' : 'YOU';
  tagREl.textContent = mode === '2p' ? 'P2' : cpuLabel;
  updateMidHud();
  updateHints();
}

function updateHints() {
  hintMoveEl.innerHTML = mode === '2p'
    ? 'P1 <kbd>W</kbd>/<kbd>S</kbd> · P2 <kbd>↑</kbd>/<kbd>↓</kbd> · touch halves'
    : 'Move <kbd>W</kbd>/<kbd>S</kbd>, <kbd>↑</kbd>/<kbd>↓</kbd>, or mouse &amp; touch';
}

function updateMidHud() {
  if (state === 'menu') {
    matchInfoEl.textContent = `FIRST TO ${targetScore}`;
    matchInfoEl.classList.remove('hot');
    return;
  }
  const l = scores.L;
  const r = scores.R;
  const matchPoint = (l >= targetScore - 1 && l - r >= 1) || (r >= targetScore - 1 && r - l >= 1);
  if (matchPoint) {
    matchInfoEl.textContent = 'MATCH POINT';
    matchInfoEl.classList.add('hot');
  } else if (rally >= 4) {
    matchInfoEl.textContent = `RALLY ${rally}`;
    matchInfoEl.classList.toggle('hot', rally >= 10);
  } else {
    matchInfoEl.textContent = `FIRST TO ${targetScore}`;
    matchInfoEl.classList.remove('hot');
  }
}

function flashScore(el) {
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

/* ------------------------------ overlays ------------------------------ */

function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function hideAllOverlays() {
  hide(menuOverlay);
  hide(pauseOverlay);
  hide(overOverlay);
}

/* ------------------------------ prefs ------------------------------ */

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
  updateHUDLabels();
  savePrefs();
}

/* ------------------------------ game flow ------------------------------ */

function resetPaddles() {
  left.y = H / 2;
  right.y = H / 2;
  left.vy = 0;
  right.vy = 0;
  left.pointer = null;
  right.pointer = null;
  left.flash = 0;
  right.flash = 0;
  left.aiTarget = null;
  right.aiTarget = null;
  left.aiClock = 0;
  right.aiClock = 0;
  activePointers.clear();
}

function queueServe(dir, delay) {
  ball.x = W / 2;
  ball.y = H / 2 + rand(-H * 0.08, H * 0.08);
  ball.vx = 0;
  ball.vy = 0;
  ball.speed = CFG.ballSpeed;
  ball.inPlay = false;
  ball.trail.length = 0;
  ball.pulse = 0;
  serveDir = dir;
  serveTimer = delay;
  rally = 0;
  updateMidHud();
}

function startMatch(playSound = true) {
  if (playSound) { audio.unlock(); audio.click(); }
  hideAllOverlays();
  winner = null;
  pendingOver = false;
  scores.L = 0;
  scores.R = 0;
  scoreLEl.textContent = '0';
  scoreREl.textContent = '0';
  scoreLEl.classList.remove('pop');
  scoreREl.classList.remove('pop');
  rally = 0;
  longestRally = 0;
  totalHits = 0;
  left.isAI = false;
  right.isAI = mode === '1p';
  resetPaddles();
  particles.length = 0;
  shake = 0;
  keys.clear();
  updateHUDLabels();
  queueServe(Math.random() < 0.5 ? -1 : 1, 0.85);
  state = 'serve';
  frame.classList.add('playing');
  pauseBtn.disabled = false;
  pauseBtn.setAttribute('aria-label', 'Pause game');
  pauseBtn.title = 'Pause (P)';
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function enterMenu(playSound = true) {
  if (playSound) audio.click();
  hideAllOverlays();
  show(menuOverlay);
  state = 'menu';
  frame.classList.remove('playing');
  pauseBtn.disabled = true;
  pauseBtn.setAttribute('aria-label', 'Pause game');
  scores.L = 0;
  scores.R = 0;
  scoreLEl.textContent = '0';
  scoreREl.textContent = '0';
  scoreLEl.classList.remove('pop');
  scoreREl.classList.remove('pop');
  left.isAI = true;
  right.isAI = true;
  resetPaddles();
  particles.length = 0;
  shake = 0;
  keys.clear();
  totalHits = 0;
  longestRally = 0;
  winner = null;
  pendingOver = false;
  updateHUDLabels();
  queueServe(Math.random() < 0.5 ? -1 : 1, 0.6);
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

const activeState = () => state === 'play' || state === 'serve' || state === 'point';

function pauseGame() {
  if (!activeState()) return;
  prevState = state;
  state = 'paused';
  keys.clear();
  show(pauseOverlay);
  frame.classList.remove('playing');
  pauseBtn.setAttribute('aria-label', 'Resume game');
  pauseBtn.title = 'Resume (P)';
  audio.click();
}

function resumeGame() {
  if (state !== 'paused') return;
  state = prevState;
  hide(pauseOverlay);
  keys.clear();
  if (activeState()) frame.classList.add('playing');
  pauseBtn.setAttribute('aria-label', 'Pause game');
  pauseBtn.title = 'Pause (P)';
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  audio.click();
}

function showGameOver() {
  const leftWon = winner === 'L';
  const is1p = mode === '1p';
  overKicker.textContent = is1p ? (leftWon ? 'YOU WIN' : 'YOU LOSE') : 'MATCH OVER';
  overTitle.textContent = is1p
    ? (leftWon ? 'You win!' : 'CPU wins')
    : (leftWon ? 'Player 1 wins' : 'Player 2 wins');
  overTitle.classList.toggle('lose', is1p && !leftWon);
  overScore.textContent = `${scores.L} – ${scores.R}`;
  overStats.textContent = `Longest rally ${longestRally} · ${totalHits} hit${totalHits === 1 ? '' : 's'}`;
  show(overOverlay);
  frame.classList.remove('playing');
  pauseBtn.disabled = true;
  pauseBtn.setAttribute('aria-label', 'Pause game');
}

/* ------------------------------ serve / point ------------------------------ */

function launchBall(isDemo) {
  const speed = CFG.ballSpeed;
  const angle = rand(-0.4, 0.4); // ±23°
  ball.vx = serveDir * Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
  ball.speed = speed;
  ball.inPlay = true;
  ball.pulse = 0.5;
  ball.trail.length = 0;
  if (isDemo) {
    state = 'menu';
  } else {
    state = 'play';
    audio.serve();
    burst(ball.x, ball.y, 8, PALETTE.lime, 0, 70, 0.7);
  }
}

function resetDemoBall() {
  queueServe(Math.random() < 0.5 ? -1 : 1, 0.45);
}

function handleScore(scorer) {
  const leftScored = scorer === 'L';
  if (leftScored) scores.L += 1;
  else scores.R += 1;

  const el = leftScored ? scoreLEl : scoreREl;
  el.textContent = String(scores[scorer]);
  flashScore(el);

  const exitX = leftScored ? W : 0;
  const exitY = clamp(ball.y, 0, H);
  const dirX = leftScored ? -1 : 1;
  burst(exitX, exitY, 26, leftScored ? PALETTE.lime : PALETTE.cyan, dirX, 230, 1.25);

  ball.inPlay = false;
  ball.vx = 0;
  ball.vy = 0;
  ball.trail.length = 0;

  const s = scores[scorer];
  const o = scores[scorer === 'L' ? 'R' : 'L'];
  rally = 0;
  updateMidHud();

  if (s >= targetScore && s - o >= CFG.winBy) {
    winner = scorer;
    pendingOver = true;
    pointTimer = 0.95;
    shake = Math.max(shake, 9);
    audio.win();
    confetti();
  } else {
    pendingOver = false;
    pointTimer = 0.8;
    serveDir = leftScored ? 1 : -1; // serve toward whoever conceded
    shake = Math.max(shake, 5);
    audio.score();
  }
  state = 'point';
}

function afterPoint() {
  if (pendingOver) {
    state = 'over';
    pendingOver = false;
    showGameOver();
  } else {
    queueServe(serveDir, 0.8);
    state = 'serve';
  }
}

/* ------------------------------ physics ------------------------------ */

function wallBounce(x, y, demo) {
  if (demo) {
    burst(x, y, 3, PALETTE.lime, 0, 70, 0.5);
    return;
  }
  burst(x, y, 7, PALETTE.lime, 0, 100, 0.7);
  audio.wall(clamp(ball.speed / CFG.maxSpeed, 0, 1));
  shake = Math.max(shake, 1.3);
}

function checkPaddle(pad, prevX, prevY, demo) {
  if (!ball.inPlay) return false;
  const r = ball.r;
  const face = pad.side === 'L' ? pad.x + pad.w : pad.x;
  const movingToward = pad.side === 'L' ? ball.vx < 0 : ball.vx > 0;
  if (!movingToward) return false;

  const prevEdge = pad.side === 'L' ? prevX - r : prevX + r;
  const currEdge = pad.side === 'L' ? ball.x - r : ball.x + r;
  const crossed = pad.side === 'L'
    ? (prevEdge >= face && currEdge <= face)
    : (prevEdge <= face && currEdge >= face);
  if (!crossed) return false;

  const denom = currEdge - prevEdge;
  const t = denom !== 0 ? clamp((face - prevEdge) / denom, 0, 1) : 0;
  const hitY = prevY + (ball.y - prevY) * t;
  const half = pad.h / 2;
  const reach = half + r * 0.5;
  if (hitY < pad.y - reach || hitY > pad.y + reach) return false;

  const rel = clamp((hitY - pad.y) / half, -1, 1);
  const dir = pad.side === 'L' ? 1 : -1;
  const speed = Math.min(ball.speed * CFG.speedUp, CFG.maxSpeed);
  const angle = rel * CFG.maxBounce;

  let vy = Math.sin(angle) * speed + clamp(pad.vy * 0.17, -280, 280);
  const maxVy = speed * 0.86;
  vy = clamp(vy, -maxVy, maxVy);
  const vx = dir * Math.sqrt(Math.max(speed * speed - vy * vy, 1));

  ball.speed = speed;
  ball.vx = vx;
  ball.vy = vy;
  ball.x = face + dir * (r + 0.5);
  ball.y = hitY;
  ball.pulse = 0.6;
  pad.flash = 1;

  const color = pad.side === 'L' ? PALETTE.lime : PALETTE.cyan;

  if (demo) {
    burst(face, hitY, 4, color, dir, 90, 0.6);
  } else {
    rally += 1;
    totalHits += 1;
    if (rally > longestRally) longestRally = rally;
    updateMidHud();
    const power = clamp((speed - CFG.ballSpeed) / (CFG.maxSpeed - CFG.ballSpeed), 0, 1);
    burst(face, hitY, 10 + Math.round(power * 10), color, dir, 120 + power * 260, 1);
    shake = Math.max(shake, 2 + power * 4.5);
    audio.hit(power);
  }
  return true;
}

function advanceBall(dt, demo) {
  if (!ball.inPlay) return;
  const prevX = ball.x;
  const prevY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  const r = ball.r;

  // Top / bottom walls
  if (ball.y - r < 0) {
    ball.y = clamp(r + (r - ball.y), r, H - r);
    ball.vy = Math.abs(ball.vy);
    wallBounce(ball.x, 0, demo);
  } else if (ball.y + r > H) {
    ball.y = clamp(H - r - (ball.y + r - H), r, H - r);
    ball.vy = -Math.abs(ball.vy);
    wallBounce(ball.x, H, demo);
  }

  // Paddles
  if (!checkPaddle(left, prevX, prevY, demo)) {
    checkPaddle(right, prevX, prevY, demo);
  }

  // Scoring
  if (ball.x + r < -4) {
    if (demo) resetDemoBall();
    else handleScore('R');
  } else if (ball.x - r > W + 4) {
    if (demo) resetDemoBall();
    else handleScore('L');
  }

  if (ball.inPlay) {
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 26) ball.trail.shift();
  }
}

/* ------------------------------ AI ------------------------------ */

function aiPredictY(planeX) {
  if (!ball.inPlay) return null;
  const approaching = (planeX < ball.x && ball.vx < 0) || (planeX > ball.x && ball.vx > 0);
  if (!approaching) return null;
  const t = (planeX - ball.x) / ball.vx;
  if (t <= 0 || t > 7) return null;
  let y = ball.y + ball.vy * t;
  const top = ball.r;
  const bottom = H - ball.r;
  const span = bottom - top;
  if (span <= 0) return H / 2;
  const period = span * 2;
  let m = (y - top) % period;
  if (m < 0) m += period;
  if (m > span) m = period - m;
  return top + m;
}

function updateAI(pad, dt) {
  const conf = state === 'menu' ? AI.easy : AI[difficulty];
  pad.aiClock -= dt;
  const planeX = pad.side === 'L' ? pad.x + pad.w + ball.r : pad.x - ball.r;

  if (pad.aiClock <= 0) {
    pad.aiClock = conf.react * rand(0.75, 1.3);
    const pred = aiPredictY(planeX);
    if (pred != null) {
      pad.aiTarget = pred + rand(-1, 1) * conf.err;
    } else {
      pad.aiTarget = H / 2 + (ball.y - H / 2) * 0.16;
    }
  }

  const target = clamp(pad.aiTarget ?? H / 2, pad.h / 2, H - pad.h / 2);
  const maxSpeed = conf.speed * scaleV;
  const prevY = pad.y;
  const step = maxSpeed * dt;
  pad.y += clamp(target - pad.y, -step, step);
  pad.y = clamp(pad.y, pad.h / 2, H - pad.h / 2);
  pad.vy = dt > 0 ? (pad.y - prevY) / dt : 0;
}

/* ------------------------------ movement ------------------------------ */

function movePaddles(dt) {
  for (const pad of [left, right]) {
    if (pad.isAI) {
      updateAI(pad, dt);
      continue;
    }
    const prevY = pad.y;
    if (pad.pointer != null) {
      const k = 1 - Math.exp(-dt * 30);
      pad.y += (pad.pointer - pad.y) * k;
    } else {
      let dir = 0;
      if (pad.side === 'L') {
        if (keys.has('KeyW')) dir -= 1;
        if (keys.has('KeyS')) dir += 1;
        if (mode === '1p') {
          if (keys.has('ArrowUp')) dir -= 1;
          if (keys.has('ArrowDown')) dir += 1;
        }
      } else {
        if (keys.has('ArrowUp')) dir -= 1;
        if (keys.has('ArrowDown')) dir += 1;
      }
      if (dir !== 0) pad.y += dir * 860 * scaleV * dt;
    }
    pad.y = clamp(pad.y, pad.h / 2, H - pad.h / 2);
    pad.vy = dt > 0 ? (pad.y - prevY) / dt : 0;
  }
}

/* ------------------------------ fixed-step update ------------------------------ */

function step(dt) {
  if (state === 'paused' || state === 'over') return;

  if (state === 'point') {
    pointTimer -= dt;
    movePaddles(dt);
    if (pointTimer <= 0) afterPoint();
    return;
  }

  if (state === 'serve' || (state === 'menu' && !ball.inPlay)) {
    serveTimer -= dt;
    movePaddles(dt);
    if (serveTimer <= 0) launchBall(state === 'menu');
    return;
  }

  // 'play', or 'menu' demo with a live ball
  movePaddles(dt);
  if (ball.inPlay) advanceBall(dt, state === 'menu');
}

/* ------------------------------ effects ------------------------------ */

function trimParticles() {
  if (particles.length > 520) particles.splice(0, particles.length - 520);
}

function burst(x, y, count, color, dirX = 0, force = 150, lifeScale = 1) {
  const n = reduceMotion ? Math.max(2, Math.ceil(count * 0.3)) : count;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const sp = force * (0.18 + Math.random() * 0.95);
    const life = (0.22 + Math.random() * 0.45) * lifeScale;
    particles.push({
      x, y,
      vx: Math.cos(a) * sp + dirX * force * 0.55,
      vy: Math.sin(a) * sp,
      gravity: 70,
      dragAmt: 2.4,
      life,
      max: life,
      size: 1.4 + Math.random() * 3,
      color: Math.random() < 0.24 ? '#ffffff' : color,
      shape: Math.random() < 0.38 ? 'spark' : 'dot',
    });
  }
  trimParticles();
}

function confetti() {
  const n = reduceMotion ? 24 : 140;
  for (let i = 0; i < n; i++) {
    const life = rand(1.6, 3.0);
    particles.push({
      x: Math.random() * W,
      y: -12 - Math.random() * H * 0.25,
      vx: rand(-140, 140),
      vy: rand(60, 300),
      gravity: 260,
      dragAmt: 0.35,
      life,
      max: life,
      size: rand(5, 11),
      color: PALETTE.confetti[(Math.random() * PALETTE.confetti.length) | 0],
      shape: 'confetti',
      rot: Math.random() * TAU,
      vr: rand(-11, 11),
    });
  }
  trimParticles();
}

function updateEffects(dt) {
  shake = Math.max(0, shake - dt * 30);
  left.flash = Math.max(0, left.flash - dt * 4.5);
  right.flash = Math.max(0, right.flash - dt * 4.5);
  ball.pulse = Math.max(0, ball.pulse - dt * 2.4);
  if (!particles.length) return;
  let w = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) continue;
    p.vy += (p.gravity || 0) * dt;
    const drag = Math.exp(-(p.dragAmt ?? 1.6) * dt);
    p.vx *= drag;
    p.vy *= drag;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.vr) p.rot += p.vr * dt;
    particles[w++] = p;
  }
  particles.length = w;
}

/* ------------------------------ rendering ------------------------------ */

function roundRectPath(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawBackground() {
  ctx.fillStyle = '#05070c';
  ctx.fillRect(-48, -48, W + 96, H + 96);

  const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.72);
  g.addColorStop(0, 'rgba(198, 255, 61, 0.06)');
  g.addColorStop(0.5, 'rgba(198, 255, 61, 0)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Dotted grid
  const step = 46;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.beginPath();
  for (let x = step / 2; x < W; x += step) {
    for (let y = step / 2; y < H; y += step) {
      ctx.moveTo(x + 1.3, y);
      ctx.arc(x, y, 1.3, 0, TAU);
    }
  }
  ctx.fill();

  // Inset border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 1;
  ctx.strokeRect(12.5, 12.5, W - 25, H - 25);

  // Net
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 14]);
  ctx.beginPath();
  ctx.moveTo(W / 2, 22);
  ctx.lineTo(W / 2, H - 22);
  ctx.stroke();
  ctx.restore();

  // Center circle
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, Math.min(W, H) * 0.17, 0, TAU);
  ctx.stroke();

  // Side glows
  ctx.fillStyle = 'rgba(198, 255, 61, 0.055)';
  ctx.fillRect(0, 0, 4, H);
  ctx.fillStyle = 'rgba(69, 230, 255, 0.055)';
  ctx.fillRect(W - 4, 0, 4, H);
}

function drawPaddle(pad, color, rgb) {
  const top = pad.y - pad.h / 2;
  ctx.save();
  ctx.shadowColor = `rgba(${rgb}, 0.9)`;
  ctx.shadowBlur = 16 + pad.flash * 26;
  ctx.fillStyle = color;
  roundRectPath(pad.x, top, pad.w, pad.h, pad.w / 2);
  ctx.fill();
  ctx.restore();

  // Inner highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  const hh = Math.max(4, pad.h - pad.w * 1.4);
  roundRectPath(pad.x + pad.w * 0.28, top + pad.w * 0.7, pad.w * 0.22, hh, pad.w * 0.11);
  ctx.fill();

  if (pad.flash > 0) {
    ctx.save();
    ctx.globalAlpha = pad.flash * 0.85;
    ctx.fillStyle = '#ffffff';
    roundRectPath(pad.x, top, pad.w, pad.h, pad.w / 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawBall(t) {
  if (!ball.inPlay) {
    const waiting = state === 'serve' || (state === 'menu' && serveTimer > 0);
    if (!waiting) return;
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    ctx.save();
    ctx.shadowColor = PALETTE.lime;
    ctx.shadowBlur = 20;
    ctx.fillStyle = '#f6ffdf';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = `rgba(198, 255, 61, ${0.16 + pulse * 0.26})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 20 + pulse * 12, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = `rgba(198, 255, 61, ${0.07 + pulse * 0.1})`;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 34 + pulse * 18, 0, TAU);
    ctx.stroke();

    if (state === 'serve') {
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = '#97a2b5';
      ctx.font = '800 11px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('G E T   R E A D Y', W / 2, ball.y + 78);
      ctx.restore();
    }
    return;
  }

  // Trail
  const trail = ball.trail;
  if (trail.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = PALETTE.lime;
    for (let i = 0; i < trail.length; i++) {
      const p = trail[i];
      const k = (i + 1) / trail.length;
      ctx.globalAlpha = k * 0.11;
      ctx.beginPath();
      ctx.arc(p.x, p.y, ball.r * (0.25 + k * 0.85), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // Pulse ring after a hit
  if (ball.pulse > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, ball.pulse) * 0.45;
    ctx.strokeStyle = PALETTE.lime;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r + (1 - ball.pulse) * 26, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Ball
  ctx.save();
  ctx.shadowColor = 'rgba(198, 255, 61, 0.95)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#eaffb5';
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.r, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(ball.x - 2.2, ball.y - 2.4, ball.r * 0.46, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawParticles() {
  if (!particles.length) return;
  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const a = clamp(p.life / p.max, 0, 1);
    if (p.shape === 'confetti') {
      ctx.save();
      ctx.globalAlpha = Math.min(1, a * 1.5);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      ctx.restore();
    } else if (p.shape === 'spark') {
      ctx.globalAlpha = a;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.size * 0.55);
      ctx.lineCap = 'round';
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const len = p.size * 2.4;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - (p.vx / sp) * len, p.y - (p.vy / sp) * len);
      ctx.stroke();
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function render(t) {
  const sh = reduceMotion ? 0 : shake;
  const sx = sh ? rand(-1, 1) * sh : 0;
  const sy = sh ? rand(-1, 1) * sh : 0;

  ctx.save();
  ctx.translate(sx, sy);
  drawBackground();
  drawPaddle(left, PALETTE.lime, PALETTE.limeRgb);
  drawPaddle(right, PALETTE.cyan, PALETTE.cyanRgb);
  drawBall(t);
  drawParticles();
  ctx.restore();
}

/* ------------------------------ main loop ------------------------------ */

const STEP = 1 / 120;
let lastFrame = performance.now();
let acc = 0;

function frameLoop(now) {
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (dt > 0.1) dt = 0.1;
  if (dt < 0) dt = 0;

  if (state !== 'paused') {
    if (state !== 'over') {
      acc += dt;
      let steps = 0;
      while (acc >= STEP && steps < 10) {
        step(STEP);
        acc -= STEP;
        steps += 1;
        if (state === 'paused' || state === 'over') {
          acc = 0;
          break;
        }
      }
      if (steps >= 10) acc = 0;
    }
    updateEffects(dt);
  }

  render(now / 1000);
  requestAnimationFrame(frameLoop);
}

/* ------------------------------ input ------------------------------ */

function eventPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * W,
    y: ((e.clientY - rect.top) / rect.height) * H,
  };
}

frame.addEventListener('pointerdown', (e) => {
  if (!activeState()) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const p = eventPos(e);
  const side = mode === '2p' && p.x >= W / 2 ? 'R' : 'L';
  const pad = side === 'L' ? left : right;
  if (pad.isAI) return;
  const lift = e.pointerType === 'touch' ? 46 : 0;
  pad.pointer = clamp(p.y - lift, pad.h / 2, H - pad.h / 2);
  activePointers.set(e.pointerId, side);
  try { frame.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  if (state === 'serve' && serveTimer > 0) serveTimer = 0;
  e.preventDefault();
});

frame.addEventListener('pointermove', (e) => {
  const isTouch = e.pointerType === 'touch';
  let side;
  if (isTouch) {
    side = activePointers.get(e.pointerId);
    if (!side) return;
  } else {
    if (!activeState()) return;
    const p0 = eventPos(e);
    side = mode === '2p' && p0.x >= W / 2 ? 'R' : 'L';
  }
  const pad = side === 'L' ? left : right;
  if (pad.isAI) return;
  const p = eventPos(e);
  const lift = isTouch ? 46 : 0;
  pad.pointer = clamp(p.y - lift, pad.h / 2, H - pad.h / 2);
});

function releasePointer(e) {
  const side = activePointers.get(e.pointerId);
  if (!side) return;
  activePointers.delete(e.pointerId);
  if (e.pointerType === 'touch') {
    const pad = side === 'L' ? left : right;
    pad.pointer = null;
  }
}
frame.addEventListener('pointerup', releasePointer);
frame.addEventListener('pointercancel', releasePointer);
frame.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse') {
    left.pointer = null;
    right.pointer = null;
  }
});

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const code = e.code;

  if (code === 'KeyM') {
    if (!e.repeat) toggleSound();
    return;
  }

  if (code === 'KeyP' || code === 'Escape') {
    if (e.repeat) return;
    if (state === 'paused') {
      e.preventDefault();
      resumeGame();
    } else if (activeState()) {
      e.preventDefault();
      pauseGame();
    }
    return;
  }

  const confirm = code === 'Enter' || code === 'NumpadEnter' || code === 'Space';
  const buttonFocused = document.activeElement && document.activeElement.tagName === 'BUTTON';

  if (state === 'menu') {
    if (confirm && !buttonFocused) {
      e.preventDefault();
      if (!e.repeat) startMatch();
    }
    return;
  }
  if (state === 'over') {
    if (confirm && !buttonFocused) {
      e.preventDefault();
      if (!e.repeat) startMatch();
    }
    return;
  }
  if (state === 'paused') {
    if (confirm && !buttonFocused) {
      e.preventDefault();
      if (!e.repeat) resumeGame();
    }
    return;
  }

  // Active play
  if (['ArrowUp', 'ArrowDown', 'Space', 'KeyW', 'KeyS'].includes(code)) e.preventDefault();

  if (code === 'Space') {
    if (!e.repeat && state === 'serve' && serveTimer > 0) serveTimer = 0;
    return;
  }

  if (code === 'KeyW' || code === 'KeyS') {
    left.pointer = null;
    keys.add(code);
  } else if (code === 'ArrowUp' || code === 'ArrowDown') {
    if (mode === '2p') right.pointer = null;
    else left.pointer = null;
    keys.add(code);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  if (activeState()) pauseGame();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && activeState()) pauseGame();
});

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

/* ------------------------------ buttons ------------------------------ */

function toggleSound() {
  audio.setMuted(!audio.muted);
  syncSoundBtn();
  if (!audio.muted) audio.click();
}

function syncSoundBtn() {
  soundBtn.classList.toggle('muted', audio.muted);
  soundBtn.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  soundBtn.title = audio.muted ? 'Unmute (M)' : 'Mute (M)';
}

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

pauseBtn.addEventListener('click', () => {
  if (state === 'paused') resumeGame();
  else pauseGame();
});

/* ------------------------------ boot ------------------------------ */

loadPrefs();
syncMenu();
syncSoundBtn();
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
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

/* Test / debugging hook — only with ?debug in the URL. */
if (new URLSearchParams(location.search).has('debug')) {
  window.__neonPong = {
    get state() { return state; },
    get scores() { return { ...scores }; },
    get config() { return { mode, difficulty, targetScore }; },
    get ball() { return { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy, inPlay: ball.inPlay, speed: ball.speed }; },
    get paddles() { return { left: { y: left.y, h: left.h, ai: left.isAI }, right: { y: right.y, h: right.h, ai: right.isAI } }; },
    get W() { return W; },
    get H() { return H; },
    get rally() { return rally; },
    get longestRally() { return longestRally; },
    get totalHits() { return totalHits; },
    score(side) {
      if (state === 'play' || state === 'serve' || state === 'point') {
        if (state === 'serve') { state = 'play'; ball.inPlay = true; }
        handleScore(side === 'L' ? 'L' : 'R');
        return true;
      }
      return false;
    },
  };
}
