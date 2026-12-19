/* Headless end-to-end smoke test + screenshots for Topspin (table tennis). */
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

const getState = (page) => page.evaluate(() => window.__tt.state);
const waitPhase = (page, phases, timeout = 9000) => page.waitForFunction(
  (list) => list.includes(window.__tt.state.phase),
  Array.isArray(phases) ? phases : [phases],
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
    return { min, max, avg: +(sum / n).toFixed(1), n };
  });
}

async function boxFits(page, selector, containerSelector, tolerance = 1.5) {
  return page.evaluate(([sel, cont, tol]) => {
    const el = document.querySelector(sel);
    const co = document.querySelector(cont).getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      fits: r.top >= co.top - tol && r.bottom <= co.bottom + tol && r.left >= co.left - tol && r.right <= co.right + tol,
      el: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) },
      co: { top: Math.round(co.top), bottom: Math.round(co.bottom), left: Math.round(co.left), right: Math.round(co.right) },
      scroll: el.scrollHeight > el.clientHeight + 1,
    };
  }, [selector, containerSelector, tolerance]);
}

async function botRally(page, { seconds = 9, maxHits = 8, touch = false, cdp = null, shot = 'game-desktop.png' } = {}) {
  const t0 = Date.now();
  let best = { current: 0, longest: 0, total: 0 };
  let screenshotted = false;
  const fr = await page.evaluate(() => window.__tt.frameRect());
  while (Date.now() - t0 < seconds * 1000) {
    const s = await getState(page);
    if (s.ui !== 'playing') break;
    if (s.phase === 'serveWait' && s.server === 'P') {
      if (touch && cdp) {
        const x = fr.x + fr.w * 0.5;
        const y = fr.y + fr.h * 0.82;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.keyboard.press('Space');
      }
      await page.waitForTimeout(120);
      continue;
    }
    if (s.phase === 'rally') {
      const cx = await page.evaluate((wx) => window.__tt.clientXForWorldX(wx), s.ball.x);
      const cy = fr.y + fr.h * 0.78;
      if (touch && cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
        if (s.canReceiveP && s.inReachP && s.ball.y >= 0.05) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy, id: 1 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        }
      } else {
        await page.mouse.move(cx, cy);
        if (s.canReceiveP && s.inReachP && s.ball.y >= 0.05) {
          await page.keyboard.press('Space');
        }
      }
      if (s.rallies.current >= 2 && !screenshotted) {
        await page.screenshot({ path: path.join(SHOTS, shot) });
        screenshotted = true;
      }
      best = {
        current: Math.max(best.current, s.rallies.current),
        longest: Math.max(best.longest, s.rallies.longest),
        total: Math.max(best.total, s.rallies.total),
      };
      if (best.total >= maxHits) break;
    }
    await page.waitForTimeout(22);
  }
  return { best, screenshotted };
}

/* ============================ Desktop ============================ */
console.log('\nDesktop 1440x900');
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  wireErrors(page, errors);

  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__tt && window.__tt.state.ui === 'menu');
  await page.waitForTimeout(450);

  let s = await getState(page);
  check(s.ui === 'menu' && s.phase === 'demo', 'boots into menu demo');
  check('phase' in s && s.mode === '1p' && s.difficulty === 'normal' && s.targetScore === 11, 'default config');

  const frameBox = await page.locator('#frame').boundingBox();
  check(frameBox.width > 900 && frameBox.height > 450, 'court frame fills desktop', JSON.stringify({ w: Math.round(frameBox.width), h: Math.round(frameBox.height) }));

  const fit = await boxFits(page, '.menu-panel', '#menuOverlay');
  check(fit.fits, 'menu panel fits inside frame', JSON.stringify(fit));
  check(!fit.scroll, 'menu has no scrollbar on desktop');

  const px = await canvasVariance(page);
  check(px.max - px.min > 30, 'canvas renders the court', JSON.stringify(px));

  await page.screenshot({ path: path.join(SHOTS, 'menu-desktop.png') });

  // Start match: 1P, human serves first
  await page.click('#playBtn');
  await waitPhase(page, 'serveWait');
  s = await getState(page);
  check(s.ui === 'playing' && s.server === 'P' && s.paddles.P.isAI === false && s.paddles.C.isAI === true, '1P match starts with human serve');
  check(s.ball.z > 1.4 && s.ball.x >= 0.21, 'serve ball placed behind end line in right half', JSON.stringify({ x: +s.ball.x.toFixed(2), z: +s.ball.z.toFixed(2) }));
  check(await page.locator('#menuOverlay').isHidden(), 'menu hidden after Play');

  // Serve with Space -> toss -> rally; verify the human serve is legal
  await page.keyboard.press('Space');
  await waitPhase(page, 'rally', 4000);
  await page.waitForFunction(() => !window.__tt.state.isServe || window.__tt.state.scores.P + window.__tt.state.scores.C > 0, null, { timeout: 4000 });
  s = await getState(page);
  check(s.scores.P === 0 && s.scores.C === 0, 'first serve is legal (no fault)', JSON.stringify(s.scores));

  // Human bot rally
  const { best } = await botRally(page, { seconds: 11, maxHits: 7 });
  s = await getState(page);
  check(best.total >= 3, 'real rallies happen against the CPU', JSON.stringify(best));
  check(best.longest >= 2, 'both sides return the ball', JSON.stringify(best));
  const domL = await page.locator('#scoreL').textContent();
  const domR = await page.locator('#scoreR').textContent();
  check(domL === String(s.scores.P) && domR === String(s.scores.C), 'scoreboard matches match state', `${domL}-${domR} vs ${JSON.stringify(s.scores)}`);

  // Screenshot fallback if bot didn't capture
  if (!s.ball.inPlay || s.phase !== 'rally') {
    await page.screenshot({ path: path.join(SHOTS, 'game-desktop.png') });
  }

  // Pause / resume / restart / quit
  await page.keyboard.press('KeyP');
  check((await getState(page)).ui === 'paused', 'P pauses');
  check(await page.locator('#pauseOverlay').isVisible(), 'pause overlay visible');
  await page.keyboard.press('KeyP');
  check((await getState(page)).ui === 'playing', 'P resumes');
  await page.click('#pauseBtn');
  check((await getState(page)).ui === 'paused', 'pause button pauses');
  await page.click('#restartBtn');
  await waitPhase(page, 'serveWait');
  s = await getState(page);
  check(s.scores.P === 0 && s.scores.C === 0 && s.server === 'P', 'restart resets the match');
  await page.click('#pauseBtn');
  await page.click('#quitBtn');
  await page.waitForFunction(() => window.__tt.state.ui === 'menu');
  check(await page.locator('#menuOverlay').isVisible(), 'quit returns to menu');

  // Serve rotation + win-by-2 flow (first to 7) using the debug point helper
  await page.click('.seg[data-target="7"]');
  await page.click('#playBtn');
  await waitPhase(page, 'serveWait');

  async function forcePoint(side) {
    await page.waitForFunction(() => ['serveWait', 'rally', 'toss'].includes(window.__tt.state.phase), null, { timeout: 5000 });
    await page.evaluate((sd) => window.__tt.scorePoint(sd), side);
    await page.waitForFunction(() => window.__tt.state.phase === 'point', null, { timeout: 2000 });
    await page.evaluate(() => window.__tt.skipDelay());
    await page.waitForFunction(() => window.__tt.state.phase !== 'point', null, { timeout: 3000 });
  }

  s = await getState(page);
  check(s.server === 'P', 'P serves at 0-0');
  await forcePoint('P'); // 1-0
  s = await getState(page);
  check(s.scores.P === 1 && s.server === 'P', 'same server for second point (1-0)');
  await forcePoint('P'); // 2-0
  s = await getState(page);
  check(s.scores.P === 2 && s.server === 'C', 'server switches after two points (2-0)', `server=${s.server}`);
  check(s.phase === 'serveWait', 'CPU now has the serve');
  // Let the CPU actually serve and complete a legal serve
  await page.waitForFunction(() => window.__tt.state.phase === 'rally', null, { timeout: 5000 });
  await page.waitForFunction(() => !window.__tt.state.isServe || window.__tt.state.scores.P + window.__tt.state.scores.C > 2, null, { timeout: 4000 });
  s = await getState(page);
  check(s.scores.P === 2 && s.scores.C === 0, 'CPU serve is legal');
  await forcePoint('C'); // 2-1
  s = await getState(page);
  check(s.scores.C === 1 && s.server === 'C', 'CPU keeps serve for point two');
  await page.keyboard.press('KeyP');
  await page.click('#quitBtn');
  await page.waitForFunction(() => window.__tt.state.ui === 'menu');

  // Fresh match to 7, first to 7 win by 2
  await page.click('#playBtn');
  await waitPhase(page, 'serveWait');
  for (let i = 0; i < 7; i++) await forcePoint('P');
  await page.waitForFunction(() => window.__tt.state.ui === 'over', null, { timeout: 5000 });
  await page.waitForTimeout(200);
  s = await getState(page);
  check(s.scores.P === 7 && s.scores.C === 0 && s.winner === 'P', 'first to 7 ends the match', JSON.stringify(s.scores));
  check(await page.locator('#overOverlay').isVisible(), 'game-over overlay visible');
  check((await page.locator('#overTitle').textContent()) === 'You win!', 'win title');
  check((await page.locator('#overScore').textContent()) === '7 – 0', 'final score displayed');
  const ofit = await boxFits(page, '#overOverlay .dialog-panel', '#frame');
  check(ofit.fits, 'result panel fits frame', JSON.stringify(ofit.el));
  await page.screenshot({ path: path.join(SHOTS, 'win-desktop.png') });

  await page.click('#againBtn');
  await waitPhase(page, 'serveWait');
  s = await getState(page);
  check(s.scores.P === 0 && s.scores.C === 0 && s.targetScore === 7, 'Play again resets with same settings');
  await page.keyboard.press('KeyP');
  await page.click('#quitBtn');
  await page.waitForFunction(() => window.__tt.state.ui === 'menu');

  // 2P mode
  await page.click('.seg[data-mode="2p"]');
  check(await page.locator('#difficultyGroup').isHidden(), 'difficulty hidden in 2P');
  check((await page.locator('#tagR').textContent()) === 'P2', '2P label shown');
  await page.click('#playBtn');
  await waitPhase(page, 'serveWait');
  s = await getState(page);
  check(s.paddles.P.isAI === false && s.paddles.C.isAI === false, '2P: both paddles human');
  // Serve with the correct player's key
  if (s.server === 'P') await page.keyboard.press('KeyF');
  else await page.keyboard.press('Enter');
  await waitPhase(page, 'rally', 4000);
  await page.waitForTimeout(60);
  const before = await getState(page);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(220);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(220);
  await page.keyboard.up('KeyD');
  const after = await getState(page);
  check(after.paddles.C.x > before.paddles.C.x + 0.15, 'ArrowRight moves P2 paddle', `${before.paddles.C.x.toFixed(2)} -> ${after.paddles.C.x.toFixed(2)}`);
  check(after.paddles.P.x > before.paddles.P.x + 0.15, 'D moves P1 paddle', `${before.paddles.P.x.toFixed(2)} -> ${after.paddles.P.x.toFixed(2)}`);
  await page.keyboard.press('KeyP');
  await page.click('#quitBtn');
  await page.waitForFunction(() => window.__tt.state.ui === 'menu');
  await page.click('.seg[data-mode="1p"]');

  // Topspin lock button
  await page.click('#spinBtn');
  check(await page.locator('#spinBtn').evaluate((el) => el.classList.contains('is-active')), 'TOPSPIN button arms loop');
  await page.click('#spinBtn');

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
  const cdp = await context.newCDPSession(page);

  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__tt && window.__tt.state.ui === 'menu');
  await page.waitForTimeout(400);

  let s = await getState(page);
  check(s.W === 1200 && s.H > 1200, 'portrait logical canvas is tall', JSON.stringify({ W: s.W, H: s.H }));

  const overflow = await page.evaluate(() => ({
    docW: document.documentElement.scrollWidth,
    winW: window.innerWidth,
    docH: document.documentElement.scrollHeight,
    winH: window.innerHeight,
  }));
  check(overflow.docW <= overflow.winW + 1, 'no horizontal overflow', JSON.stringify(overflow));

  const fbox = await page.locator('#frame').boundingBox();
  check(fbox.y >= 0 && fbox.y + fbox.height <= 844, 'frame inside viewport', JSON.stringify({ y: Math.round(fbox.y), h: Math.round(fbox.height) }));
  const fit = await boxFits(page, '.menu-panel', '#menuOverlay');
  check(fit.fits, 'menu panel fits portrait frame', JSON.stringify(fit));
  check(!fit.scroll, 'menu has no scroll on portrait');

  await page.screenshot({ path: path.join(SHOTS, 'menu-mobile.png') });

  await page.tap('#playBtn');
  await waitPhase(page, 'serveWait');
  await page.waitForTimeout(120);

  // Tap to serve (touch)
  const fr = await page.evaluate(() => window.__tt.frameRect());
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fr.x + fr.w * 0.5, y: fr.y + fr.h * 0.8, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await waitPhase(page, 'rally', 4000);

  // Drag paddle right during rally
  const before = await getState(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fr.x + fr.w * 0.3, y: fr.y + fr.h * 0.75, id: 2 }] });
  for (let i = 1; i <= 5; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: fr.x + fr.w * (0.3 + 0.08 * i), y: fr.y + fr.h * 0.75, id: 2 }] });
    await page.waitForTimeout(20);
  }
  const mid = await getState(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check(mid.paddles.P.x > before.paddles.P.x + 0.1, 'touch drag moves paddle right', `${before.paddles.P.x.toFixed(2)} -> ${mid.paddles.P.x.toFixed(2)}`);

  const { best } = await botRally(page, { seconds: 10, maxHits: 4, touch: true, cdp, shot: 'game-mobile.png' });
  check(best.total >= 1, 'touch rallies work', JSON.stringify(best));

  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOTS, 'game-mobile.png') });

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
  await page.waitForFunction(() => window.__tt && window.__tt.state.ui === 'menu');
  await page.waitForTimeout(350);

  const fbox = await page.locator('#frame').boundingBox();
  check(fbox.y + fbox.height <= 390, 'landscape frame fits vertically', JSON.stringify({ y: Math.round(fbox.y), h: Math.round(fbox.height) }));
  const fit = await boxFits(page, '.menu-panel', '#menuOverlay');
  check(fit.fits, 'landscape menu fits frame', JSON.stringify(fit));
  const px = await canvasVariance(page);
  check(px.max - px.min > 20, 'landscape canvas draws', JSON.stringify(px));
  await page.screenshot({ path: path.join(SHOTS, 'menu-landscape.png') });

  await page.locator('#playBtn').click();
  await waitPhase(page, 'serveWait');
  await page.locator('#frame').tap({ position: { x: 300, y: 200 } });
  await waitPhase(page, 'rally', 4000);
  check(errors.length === 0, 'no console/page errors on landscape', errors.join(' | '));
  await context.close();
}

await browser.close();
server.close();

console.log(`\n${failures === 0 ? 'ALL SMOKE CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
