/* Headless smoke test + screenshot capture for Neon Pong. */
import { chromium } from 'playwright-core';
import { createServer } from './serve.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'screenshots');

let failures = 0;
function check(cond, label, extra = '') {
  if (cond) console.log(`  ok  ${label}`);
  else {
    failures += 1;
    console.log(`FAIL  ${label} ${extra}`);
  }
}

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/?debug`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });

function wireErrors(page, bucket) {
  page.on('pageerror', (err) => bucket.push(`pageerror: ${err.stack || err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') bucket.push(`console: ${msg.text()}`);
  });
  page.on('requestfailed', (req) => bucket.push(`requestfailed: ${req.url()} ${req.failure()?.errorText}`));
}

const state = (page) => page.evaluate(() => window.__neonPong.state);
const dbg = (page) => page.evaluate(() => ({
  state: window.__neonPong.state,
  scores: window.__neonPong.scores,
  ball: window.__neonPong.ball,
  paddles: window.__neonPong.paddles,
  W: window.__neonPong.W,
  H: window.__neonPong.H,
  rally: window.__neonPong.rally,
  longestRally: window.__neonPong.longestRally,
  totalHits: window.__neonPong.totalHits,
  config: window.__neonPong.config,
}));
const waitState = (page, states, timeout = 8000) => page.waitForFunction(
  (list) => list.includes(window.__neonPong.state),
  Array.isArray(states) ? states : [states],
  { timeout }
);

async function canvasVariance(page) {
  return page.evaluate(() => {
    const c = document.getElementById('game');
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let min = 255;
    let max = 0;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4 * 997) {
      const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      min = Math.min(min, v);
      max = Math.max(max, v);
      sum += v;
      n += 1;
    }
    return { min, max, avg: sum / n, n };
  });
}

async function boxFits(page, selector, containerSelector, tolerance = 1.5) {
  return page.evaluate(([sel, cont, tol]) => {
    const el = document.querySelector(sel);
    const co = document.querySelector(cont).getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      fits: r.top >= co.top - tol && r.bottom <= co.bottom + tol && r.left >= co.left - tol && r.right <= co.right + tol,
      el: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height },
      co: { top: co.top, bottom: co.bottom, left: co.left, right: co.right, width: co.width, height: co.height },
      scroll: el.scrollHeight > el.clientHeight + 1,
    };
  }, [selector, containerSelector, tolerance]);
}

/* ============================ Desktop ============================ */
console.log('\nDesktop 1440x900');
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  wireErrors(page, errors);

  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__neonPong && window.__neonPong.state === 'menu');
  await page.waitForTimeout(350);

  let d = await dbg(page);
  check(d.state === 'menu', 'boots into menu');
  check(d.W === 1000 + 0 || d.W > 800, 'logical field sized', JSON.stringify({ W: d.W, H: d.H }));

  const frameBox = await page.locator('#frame').boundingBox();
  check(frameBox.width > 900 && frameBox.height > 500, 'frame fits desktop nicely', JSON.stringify(frameBox));

  const fit = await boxFits(page, '.menu-panel', '#menuOverlay');
  check(fit.fits, 'menu panel fits frame on desktop', JSON.stringify(fit));
  check(!fit.scroll, 'menu has no scroll on desktop');

  const px = await canvasVariance(page);
  check(px.max - px.min > 30, 'canvas is rendering content', JSON.stringify(px));

  await page.screenshot({ path: path.join(SHOTS, 'menu-desktop.png') });

  // Start 1P game
  await page.click('#playBtn');
  await waitState(page, ['play', 'serve']);
  d = await dbg(page);
  check(d.config.mode === '1p' && d.config.difficulty === 'normal' && d.config.targetScore === 11, 'default match config');
  check(d.paddles.left.ai === false && d.paddles.right.ai === true, '1P: human left, CPU right');
  check(await page.locator('#menuOverlay').isHidden(), 'menu hidden after Play');

  // Bot plays by tracking the ball with the mouse (left half of canvas)
  const fb = await page.locator('#frame').boundingBox();
  let shotTaken = false;
  let bestHits = 0;
  let last = await dbg(page);
  const startT = Date.now();
  while (Date.now() - startT < 7000) {
    const cur = await dbg(page);
    if (cur.state !== 'play' && cur.state !== 'serve' && cur.state !== 'point') break;
    const yCss = fb.y + Math.min(0.97, Math.max(0.03, cur.ball.y / cur.H)) * fb.height;
    await page.mouse.move(fb.x + fb.width * 0.12, yCss);
    if (cur.totalHits > bestHits) {
      bestHits = cur.totalHits;
      if (!shotTaken && cur.rally >= 1) {
        await page.screenshot({ path: path.join(SHOTS, 'game-desktop.png') });
        shotTaken = true;
      }
    }
    if (cur.totalHits >= 6) break;
    last = cur;
    await page.waitForTimeout(25);
  }
  d = await dbg(page);
  check(d.totalHits >= 3, 'rallies happen with mouse control', `hits=${d.totalHits} rally=${d.rally} state=${d.state}`);
  check(d.longestRally >= 2, 'both paddles return the ball', `longestRally=${d.longestRally}`);

  const scoreTextL = await page.locator('#scoreL').textContent();
  const scoreTextR = await page.locator('#scoreR').textContent();
  check(scoreTextL === String(d.scores.L) && scoreTextR === String(d.scores.R), 'scoreboard matches game state', `${scoreTextL}-${scoreTextR} vs ${JSON.stringify(d.scores)}`);

  // Pause / resume
  await page.keyboard.press('KeyP');
  check((await state(page)) === 'paused', 'P pauses game');
  check(await page.locator('#pauseOverlay').isVisible(), 'pause overlay visible');
  await page.keyboard.press('KeyP');
  check(['play', 'serve', 'point'].includes(await state(page)), 'P resumes game');
  check(await page.locator('#pauseOverlay').isHidden(), 'pause overlay hidden');

  // Pause → Restart → Quit
  await page.click('#pauseBtn');
  check((await state(page)) === 'paused', 'pause button pauses');
  await page.click('#restartBtn');
  await waitState(page, ['serve', 'play']);
  d = await dbg(page);
  check(d.scores.L === 0 && d.scores.R === 0, 'restart resets the score');
  await page.click('#pauseBtn');
  await page.click('#quitBtn');
  await waitState(page, 'menu');
  check(await page.locator('#menuOverlay').isVisible(), 'quit returns to menu');

  // 2P mode + keyboard controls
  await page.click('.seg[data-mode="2p"]');
  check(await page.locator('#difficultyGroup').isHidden(), 'difficulty hidden in 2P');
  check((await page.locator('#tagR').textContent()) === 'P2', '2P scoreboard label');
  await page.click('#playBtn');
  await waitState(page, ['serve', 'play']);
  await page.waitForTimeout(150);
  const before = await dbg(page);
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(220);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(220);
  await page.keyboard.up('KeyS');
  const after = await dbg(page);
  check(before.paddles.left.ai === false && before.paddles.right.ai === false, '2P: both paddles human');
  check(after.paddles.right.y < before.paddles.right.y - 20, 'ArrowUp moves P2 paddle up', `${before.paddles.right.y.toFixed(1)} -> ${after.paddles.right.y.toFixed(1)}`);
  check(after.paddles.left.y > before.paddles.left.y + 20, 'S moves P1 paddle down', `${before.paddles.left.y.toFixed(1)} -> ${after.paddles.left.y.toFixed(1)}`);

  // Back to menu, first-to-7, then force a win via debug hook to test the win flow
  await page.keyboard.press('Escape');
  await page.click('#quitBtn');
  await waitState(page, 'menu');
  await page.click('.seg[data-mode="1p"]');
  await page.click('.seg[data-target="7"]');
  await page.click('#playBtn');
  await waitState(page, ['serve', 'play']);
  for (let i = 0; i < 7; i++) {
    await waitState(page, ['play', 'serve', 'point']);
    const cur = await dbg(page);
    if (!['play', 'serve'].includes(cur.state)) {
      await waitState(page, ['play', 'serve'], 4000);
    }
    await page.evaluate(() => window.__neonPong.score('L'));
    await page.waitForTimeout(60);
  }
  await waitState(page, 'over', 6000);
  await page.waitForTimeout(250);
  const overVisible = await page.locator('#overOverlay').isVisible();
  check(overVisible, 'game over overlay appears');
  check((await page.locator('#overTitle').textContent()) === 'You win!', 'win title', await page.locator('#overTitle').textContent());
  check((await page.locator('#overScore').textContent()) === '7 – 0', 'final score shown', await page.locator('#overScore').textContent());
  const overFit = await boxFits(page, '#overOverlay .dialog-panel', '#frame');
  check(overFit.fits, 'result panel fits frame', JSON.stringify(overFit.el));
  await page.screenshot({ path: path.join(SHOTS, 'win-desktop.png') });

  await page.click('#againBtn');
  await waitState(page, ['serve', 'play']);
  d = await dbg(page);
  check(d.scores.L === 0 && d.scores.R === 0 && d.config.targetScore === 7, 'play again resets with same settings');

  check(errors.length === 0, 'no console/page errors on desktop', errors.join(' | '));
  await context.close();
}

/* ============================ Mobile portrait ============================ */
console.log('\nMobile portrait 390x844');
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  const errors = [];
  wireErrors(page, errors);

  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__neonPong && window.__neonPong.state === 'menu');
  await page.waitForTimeout(300);

  let d = await dbg(page);
  check(d.W < d.H, 'portrait field is tall', JSON.stringify({ W: d.W, H: d.H }));

  const overflow = await page.evaluate(() => ({
    docW: document.documentElement.scrollWidth,
    winW: window.innerWidth,
    docH: document.documentElement.scrollHeight,
    winH: window.innerHeight,
  }));
  check(overflow.docW <= overflow.winW + 1, 'no horizontal overflow', JSON.stringify(overflow));

  const fbox = await page.locator('#frame').boundingBox();
  check(fbox.y >= 0 && fbox.y + fbox.height <= 844, 'frame inside viewport vertically', JSON.stringify(fbox));
  const fit = await boxFits(page, '.menu-panel', '#menuOverlay');
  check(fit.fits, 'menu panel fits portrait frame', JSON.stringify(fit));
  check(!fit.scroll, 'menu has no scroll on portrait');

  await page.screenshot({ path: path.join(SHOTS, 'menu-mobile.png') });

  await page.tap('#playBtn');
  await waitState(page, ['serve', 'play']);
  await page.waitForTimeout(120);

  // Touch drag on left half moves P1 paddle upward
  const fb = await page.locator('#frame').boundingBox();
  const before = await dbg(page);
  const tx = fb.x + fb.width * 0.2;
  const tyStart = fb.y + fb.height * 0.72;
  const tyEnd = fb.y + fb.height * 0.2;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: tyStart, id: 1 }] });
  for (let i = 1; i <= 6; i++) {
    const y = tyStart + ((tyEnd - tyStart) * i) / 6;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tx, y, id: 1 }] });
    await page.waitForTimeout(25);
  }
  const mid = await dbg(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check(mid.paddles.left.y < before.paddles.left.y - 40, 'touch drag moves P1 paddle up', `${before.paddles.left.y.toFixed(1)} -> ${mid.paddles.left.y.toFixed(1)}`);

  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, 'game-mobile.png') });

  // Scorebar should not cause horizontal overflow
  const barOverflow = await page.evaluate(() => {
    const bar = document.getElementById('scorebar');
    return { sw: bar.scrollWidth, cw: bar.clientWidth };
  });
  check(barOverflow.sw <= barOverflow.cw + 1, 'scorebar fits width', JSON.stringify(barOverflow));

  check(errors.length === 0, 'no console/page errors on mobile', errors.join(' | '));
  await context.close();
}

/* ============================ Mobile landscape ============================ */
console.log('\nMobile landscape 844x390');
{
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = [];
  wireErrors(page, errors);

  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__neonPong && window.__neonPong.state === 'menu');
  await page.waitForTimeout(300);
  const fbox = await page.locator('#frame').boundingBox();
  check(fbox.y + fbox.height <= 390, 'landscape frame fits vertically', JSON.stringify(fbox));
  const fit = await boxFits(page, '.menu-panel', '#menuOverlay');
  check(fit.fits, 'landscape menu fits frame', JSON.stringify(fit) + ` scroll=${fit.scroll}`);
  const px = await canvasVariance(page);
  check(px.max - px.min > 20, 'landscape canvas draws', JSON.stringify(px));
  await page.screenshot({ path: path.join(SHOTS, 'menu-landscape.png') });

  await page.locator('#playBtn').click();
  await waitState(page, ['serve', 'play']);
  check(errors.length === 0, 'no console/page errors on landscape', errors.join(' | '));
  await context.close();
}

await browser.close();
server.close();

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
