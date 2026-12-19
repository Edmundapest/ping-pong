/* Pure-logic unit tests for physics + table-tennis rules (no browser needed). */
import {
  solveShot, solveServe, stepBall, predictLanding, BALL_R, TABLE, NET, G,
} from '../js/physics.js';
import {
  createMatch, serverFor, onServeStruck, onRallyHit, onNetTouch,
  onTableBounce, onOffTable, awardPoint, isDeuce,
} from '../js/rules.js';

let failures = 0;
function check(cond, label, extra = '') {
  if (cond) console.log(`  ok  ${label}`);
  else { failures += 1; console.log(`FAIL  ${label} ${extra}`); }
}

function simulate(ball, { maxT = 3, dt = 1 / 240, stopAfterBounce = 0, stopOnOff = true } = {}) {
  const events = [];
  let apex = ball.y;
  for (let t = 0; t < maxT; t += dt) {
    const ev = stepBall(ball, dt);
    apex = Math.max(apex, ball.y);
    if (ev) {
      events.push({ ...ev, t });
      if (stopOnOff && ev.type === 'off') break;
      if (stopAfterBounce && events.filter((e) => e.type === 'bounce').length >= stopAfterBounce) break;
    }
  }
  return { events, apex };
}

/* ------------------------------ rules ------------------------------ */
console.log('\nRules: serve rotation');
{
  const m = createMatch({ target: 11, initialServer: 'P' });
  const seq = [];
  for (let i = 0; i < 24; i++) {
    seq.push(serverFor(m));
    awardPoint(m, i % 2 === 0 ? 'P' : 'C');
  }
  // 0-1 -> P, 2-3 -> C, 4-5 -> P, 6-7 -> C, 8-9 -> P, 10-11 (10-10 deuce) alternating
  const expected = ['P', 'P', 'C', 'C', 'P', 'P', 'C', 'C', 'P', 'P', 'C', 'C', 'P', 'P', 'C', 'C', 'P', 'P', 'C', 'C', 'P', 'C', 'P', 'C'];
  check(JSON.stringify(seq) === JSON.stringify(expected), 'serve alternates every 2 points, every 1 at deuce', JSON.stringify(seq));
}

console.log('\nRules: win by two');
{
  const m = createMatch({ target: 7, initialServer: 'P' });
  for (let i = 0; i < 6; i++) { awardPoint(m, 'P'); awardPoint(m, 'C'); }
  check(m.scores.P === 6 && m.scores.C === 6 && isDeuce(m), 'reaches 6-6 deuce');
  check(awardPoint(m, 'P') === null && m.winner === null, '7-6 is not a win');
  check(awardPoint(m, 'C') === null && m.winner === null, '7-7 not a win');
  check(awardPoint(m, 'P') === null && m.winner === null, '8-7 not a win');
  check(awardPoint(m, 'P') === 'P' && m.winner === 'P', '9-7 wins by two');
}

console.log('\nRules: serve legality');
{
  // Legal serve: own bounce then diagonal receiver half (far receiver right half = x < 0)
  let m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  let r = onTableBounce(m, 0.45, 0.8);
  check(r.kind === 'continue' && r.event === 'serve-bounce' && m.bouncesSinceHit === 1, 'serve own-side bounce counts');
  r = onTableBounce(m, -0.45, -0.8);
  check(r.kind === 'continue' && r.event === 'serve-complete' && m.isServe === false && m.lastBounceSide === 'C', 'legal diagonal serve completes');
  check(m.scores.P === 0 && m.scores.C === 0, 'legal serve awards no point');

  // Far server serving to near receiver (near right half = x > 0)
  m = createMatch({ target: 11 });
  onServeStruck(m, 'C');
  onTableBounce(m, -0.4, -0.8);
  r = onTableBounce(m, 0.4, 0.8);
  check(r.kind === 'continue' && r.event === 'serve-complete', 'far server legal diagonal serve');

  // Not diagonal: far receiver's right half is x < 0, so x > 0 is a fault
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  onTableBounce(m, 0.4, 0.8);
  r = onTableBounce(m, 0.4, -0.8);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'serve-not-diagonal', 'serve into wrong half is a fault');

  // No bounce on server side
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  r = onTableBounce(m, -0.4, -0.8);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'serve-no-own-bounce', 'serve without own-side bounce is a fault');

  // Twice on server side
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  onTableBounce(m, 0.4, 0.8);
  r = onTableBounce(m, 0.2, 0.5);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'serve-wrong-side', 'two bounces on server half is a fault');

  // Let: net touched + otherwise legal serve
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  onNetTouch(m);
  onTableBounce(m, 0.4, 0.8);
  r = onTableBounce(m, -0.4, -0.8);
  check(r.kind === 'let', 'net-cord legal serve is a let');
  check(m.scores.P === 0 && m.scores.C === 0, 'let awards no point');

  // Net touched but wrong half: fault, not let
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  onNetTouch(m);
  onTableBounce(m, 0.4, 0.8);
  r = onTableBounce(m, 0.4, -0.8);
  check(r.kind === 'point' && r.winner === 'C', 'net-touched serve into wrong half is a fault');

  // Serve misses table
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  r = onOffTable(m);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'serve-out', 'serve off the table is a fault');
}

console.log('\nRules: rally legality');
{
  // Ball must not bounce on the hitter's own half
  let m = createMatch({ target: 11 });
  onRallyHit(m, 'P');
  let r = onTableBounce(m, 0.3, 0.4);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'own-half', 'ball bouncing on own half loses the point');

  // Valid bounce on opponent half, then second bounce -> hitter wins
  m = createMatch({ target: 11 });
  onRallyHit(m, 'P');
  r = onTableBounce(m, -0.3, -0.9);
  check(r.kind === 'continue' && r.event === 'bounce' && m.bouncesSinceHit === 1, 'good rally bounce on opponent half');
  r = onTableBounce(m, -0.2, -0.9);
  check(r.kind === 'point' && r.winner === 'P' && r.reason === 'no-return', 'second bounce loses for receiver');

  // Receiver returns after one bounce
  m = createMatch({ target: 11 });
  onRallyHit(m, 'P');
  onTableBounce(m, -0.3, -0.9);
  onRallyHit(m, 'C');
  check(m.lastHitter === 'C' && m.bouncesSinceHit === 0 && m.lastBounceSide === null, 'return resets bounce tracking');
  r = onTableBounce(m, 0.4, 0.7);
  check(r.kind === 'continue', 'return bouncing on the other half is good');

  // Shot misses the table entirely -> opponent gets the point
  m = createMatch({ target: 11 });
  onRallyHit(m, 'P');
  r = onOffTable(m);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'out', 'shot missing the table loses the point');

  // Shot bounces once, receiver never returns -> hitter gets point
  m = createMatch({ target: 11 });
  onRallyHit(m, 'P');
  onTableBounce(m, -0.3, -0.9);
  r = onOffTable(m);
  check(r.kind === 'point' && r.winner === 'P' && r.reason === 'no-return', 'unreturned good shot wins the point');

  // Net touch in rally, falls back on hitter's side -> own-half fault
  m = createMatch({ target: 11 });
  onRallyHit(m, 'P');
  onNetTouch(m);
  r = onTableBounce(m, 0.1, 0.3);
  check(r.kind === 'point' && r.winner === 'C' && r.reason === 'own-half', 'net-touched shot falling back loses the point');

  // Serve completed, receiver hits -> rally continues normally
  m = createMatch({ target: 11 });
  onServeStruck(m, 'P');
  onTableBounce(m, 0.4, 0.8);
  onTableBounce(m, -0.4, -0.8);
  r = onTableBounce(m, -0.2, -0.9);
  check(r.kind === 'point' && r.winner === 'P' && r.reason === 'no-return', 'serve leave: second bounce on receiver side loses');
}

/* ------------------------------ physics ------------------------------ */
const S = 1 / 240;

console.log('\nPhysics: solveShot accuracy');
{
  const scenarios = [
    ['drive mid', { x: 0.3, y: 0.22, z: 1.0 }, 0.45, -1.02, { speed: 9.2, spin: 1.8, netClear: 0.035 }],
    ['drive low', { x: -0.5, y: 0.06, z: 0.55 }, -0.4, -1.02, { speed: 9.2, spin: 1.8, netClear: 0.035 }],
    ['drive deep', { x: 0.6, y: 0.4, z: 1.55 }, -0.5, -1.02, { speed: 9.2, spin: 1.8, netClear: 0.035 }],
    ['loop mid', { x: 0, y: 0.2, z: 1.0 }, -0.3, -1.12, { speed: 7.4, spin: 5.6, netClear: 0.06 }],
    ['smash high', { x: 0.1, y: 0.5, z: 1.1 }, 0.4, -0.88, { speed: 14.2, spin: 0.6, netClear: 0.02 }],
    ['far drive', { x: -0.2, y: 0.2, z: -1.0 }, 0.3, 1.02, { speed: 9.2, spin: 1.8, netClear: 0.035 }],
    ['far loop', { x: 0.4, y: 0.1, z: -0.8 }, -0.5, 1.12, { speed: 7.4, spin: 5.6, netClear: 0.06 }],
  ];
  for (const [name, from, tx, tz, opts] of scenarios) {
    const v = solveShot(from, tx, tz, opts);
    const ball = { x: from.x, y: from.y, z: from.z, vx: v.vx, vy: v.vy, vz: v.vz, spin: v.spin, inPlay: true };
    const { events } = simulate(ball, { stopAfterBounce: 1 });
    const first = events[0];
    const ok = first && first.type === 'bounce' && Math.abs(first.x - tx) < 0.22 && Math.abs(first.z - tz) < 0.22;
    check(ok, `${name} lands on target`, first ? JSON.stringify({ type: first.type, x: +first.x.toFixed(2), z: +first.z.toFixed(2), targetX: tx, targetZ: tz }) : 'no event');
  }
}

console.log('\nPhysics: topspin loop flies higher than a drive');
{
  const from = { x: 0, y: 0.2, z: 1.0 };
  const vd = solveShot(from, 0, -1.02, { speed: 9.2, spin: 1.8, netClear: 0.035 });
  const vl = solveShot(from, 0, -1.12, { speed: 7.4, spin: 5.6, netClear: 0.06 });
  const bd = { x: 0, y: from.y, z: from.z, vx: vd.vx, vy: vd.vy, vz: vd.vz, spin: vd.spin };
  const bl = { x: 0, y: from.y, z: from.z, vx: vl.vx, vy: vl.vy, vz: vl.vz, spin: vl.spin };
  const rd = simulate(bd, { stopAfterBounce: 1 });
  const rl = simulate(bl, { stopAfterBounce: 1 });
  check(rl.apex > rd.apex + 0.05, 'loop apex above drive apex', `loop=${rl.apex.toFixed(2)} drive=${rd.apex.toFixed(2)}`);
  check(TABLE.halfW > 0.7 && NET.height > 0.15 && BALL_R === 0.02, 'real-world dimensions in use');
}

console.log('\nPhysics: serve solver');
{
  const cases = [
    ['near centre', { x0: 0.45, z0: 1.52, targetX: -0.45, targetZ: -0.85 }],
    ['near corner', { x0: 0.7, z0: 1.52, targetX: -0.7, targetZ: -0.85 }],
    ['near short', { x0: 0.25, z0: 1.52, targetX: -0.25, targetZ: -0.85 }],
    ['far centre', { x0: -0.45, z0: -1.52, targetX: 0.45, targetZ: 0.85 }],
    ['far hard', { x0: -0.6, z0: -1.52, targetX: 0.6, targetZ: 0.85, spin: 1.4 }],
  ];
  for (const [name, cfg] of cases) {
    const v = solveServe(cfg);
    const sign = Math.sign(cfg.z0);
    const ball = { x: cfg.x0, y: 0.32, z: cfg.z0, vx: v.vx, vy: v.vy, vz: v.vz, spin: v.spin };
    const { events } = simulate(ball, { stopAfterBounce: 2 });
    const b = events.filter((e) => e.type === 'bounce');
    const netHit = events.some((e) => e.type === 'net');
    const b1 = b[0], b2 = b[1];
    const ok = b1 && b2 && b1.z * sign > 0 && b2.z * sign < 0 && !netHit
      && Math.abs(b2.x - cfg.targetX) < 0.2 && Math.abs(b2.z - cfg.targetZ) < 0.22;
    check(!!ok, `${name} serve lands legally on target`, b1 ? `b1=(${b1.x.toFixed(2)},${b1.z.toFixed(2)}) b2=${b2 ? `(${b2.x.toFixed(2)},${b2.z.toFixed(2)})` : 'none'} net=${netHit}` : 'no bounce');
  }
}

console.log('\nPhysics: net & predictions');
{
  // Dead net
  const dead = { x: 0, y: 0.14, z: 0.15, vx: 0, vy: 0, vz: -5, spin: 0 };
  const r1 = simulate(dead, { maxT: 0.3, dt: S });
  const netEv = r1.events.find((e) => e.type === 'net');
  check(!!netEv && netEv.cord === false, 'low ball into net is a dead net');
  check(dead.z > 0, 'dead net drops back on the hitter side', `z=${dead.z.toFixed(2)}`);

  // Cord: clips tape and trickles over
  const cord = { x: 0, y: 0.168, z: 0.15, vx: 0, vy: 0, vz: -5, spin: 0 };
  const r2 = simulate(cord, { maxT: 0.3, dt: S });
  const cordEv = r2.events.find((e) => e.type === 'net');
  check(!!cordEv && cordEv.cord === true, 'ball clipping the tape is a net cord');
  check(cord.z < 0, 'net cord trickles over to the other side', `z=${cord.z.toFixed(2)}`);

  // Landing marker prediction matches actual bounce
  const v = solveShot({ x: 0.2, y: 0.25, z: 1.0 }, -0.4, -1.0, { speed: 9.2, spin: 1.8, netClear: 0.035 });
  const live = { x: 0.2, y: 0.25, z: 1.0, vx: v.vx, vy: v.vy, vz: v.vz, spin: v.spin, inPlay: true };
  const pred = predictLanding(live);
  const sim = cloneForSim(live);
  const { events } = simulate(sim, { stopAfterBounce: 1 });
  const bounce = events.find((e) => e.type === 'bounce');
  check(!!pred && !!bounce && Math.abs(pred.x - bounce.x) < 0.05 && Math.abs(pred.z - bounce.z) < 0.05, 'predictLanding matches real bounce', pred ? `pred=(${pred.x.toFixed(2)},${pred.z.toFixed(2)}) real=(${bounce.x.toFixed(2)},${bounce.z.toFixed(2)})` : 'no pred');
}

function cloneForSim(b) {
  return { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, spin: b.spin, inPlay: b.inPlay };
}

console.log(`\n${failures === 0 ? 'ALL LOGIC TESTS PASSED' : `${failures} LOGIC TEST(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
