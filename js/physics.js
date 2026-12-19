/* Table-tennis physics in metres / seconds.
 * Table surface is y = 0, net at z = 0, near (human) side is z > 0.
 * x is screen-right, y is up, z is toward the camera / near player.
 */
export const G = 9.81;
export const TABLE = { halfW: 0.7625, halfL: 1.37 };
export const NET = { height: 0.1525, halfW: 0.915 };
export const BALL_R = 0.02;
export const TABLE_SPIN_RESTITUTION = 0.022; // topspin lowers bounce height
export const TABLE_SPIN_KICK = 0.028; // topspin adds forward speed after bounce

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function cloneBall(ball) {
  return {
    x: ball.x, y: ball.y, z: ball.z,
    vx: ball.vx, vy: ball.vy, vz: ball.vz,
    spin: ball.spin || 0,
    inPlay: ball.inPlay,
  };
}

/**
 * Solve a ballistic shot from `from` to bounce on the table at (targetX, targetZ).
 * Gravity acts with additional downward acceleration `spin` (topspin > 0).
 * Flights are expressed with constant acceleration so the shot lands where asked.
 * The flight time is stretched automatically until the ball clears the net by `netClear`.
 */
export function solveShot(from, targetX, targetZ, { speed, spin = 0, netClear = 0.035 } = {}) {
  const g = G + spin;
  const r = BALL_R;
  const dx = targetX - from.x;
  const dz = targetZ - from.z;
  const dist = Math.max(0.25, Math.hypot(dx, dz));
  const crossesNet = from.z * targetZ < 0;
  let T = dist / Math.max(1, speed);
  let vx = dx / T;
  let vz = dz / T;
  let vy = 0;

  for (let i = 0; i < 10; i++) {
    vy = (r - from.y + 0.5 * g * T * T) / T;
    let clearance = Infinity;
    if (crossesNet) {
      const tn = (0 - from.z) / (dz / T);
      if (tn > 0 && tn < T) {
        const yn = from.y + vy * tn - 0.5 * g * tn * tn;
        clearance = yn - NET.height - r;
      }
    }
    vx = dx / T;
    vz = dz / T;
    if (clearance >= netClear) break;
    T *= 1.085;
  }
  return { vx, vy, vz, spin };
}

/**
 * Solve a legal table-tennis serve:
 *  - struck at (x0, y0, z0) behind the server's end line,
 *  - first bounce on the server's half at z = sign(z0) * firstBounceZ,
 *  - jumps the net and lands at (targetX, targetZ) on the receiver's half.
 * We scan the first-bounce flight time and match the second-bounce landing point.
 */
export function solveServe({
  x0,
  y0 = 0.32,
  z0,
  targetX,
  targetZ,
  spin = 1.1,
  firstBounceZ = 0.82,
}) {
  const r = BALL_R;
  const g = G + spin;
  const sign = Math.sign(z0) || 1;
  const zB = sign * firstBounceZ;
  const bounceE = clamp(0.80 - TABLE_SPIN_RESTITUTION * spin, 0.55, 0.86);
  const kick = 1 + clamp(TABLE_SPIN_KICK * spin, -0.05, 0.10);
  const fx = 0.99;

  let best = null;
  for (let T1 = 0.10; T1 <= 0.80; T1 += 0.004) {
    const vy0 = (r - y0 + 0.5 * g * T1 * T1) / T1;
    const vyImpact = vy0 - g * T1;
    const vyB = -vyImpact * bounceE;
    if (vyB <= 0.02) continue;
    const T2 = (2 * vyB) / g;
    const vz0 = (zB - z0) / T1;
    const vzB = vz0 * kick;
    if (vzB * sign >= 0) continue; // must travel to the other side
    const zLand = zB + vzB * T2;

    // Ball must land on the receiver's half (zLand beyond net).
    const tn = (0 - zB) / vzB;
    let clearance = -1;
    if (tn > 0 && tn < T2) {
      const yn = r + vyB * tn - 0.5 * g * tn * tn;
      clearance = yn - NET.height - r;
    }
    const err = Math.abs(zLand - targetZ);
    const penalty = clearance < 0.02 ? 10 + (0.02 - clearance) * 200 : 0;
    const score = err + penalty;
    if (!best || score < best.score) {
      best = { score, T1, vy0, vz0, vyB, T2, clearance, zLand };
    }
  }
  if (!best) {
    // Unreachable in practice; fall back to a safe simple arc.
    return solveShot({ x: x0, y: y0, z: z0 }, targetX, targetZ, { speed: 5, spin, netClear: 0.05 });
  }

  const { T1, vy0, vz0, T2 } = best;
  const xB = (targetX * T1 + fx * x0 * T2) / (T1 + fx * T2);
  const vx0 = (xB - x0) / T1;
  return { vx: vx0, vy: vy0, vz: vz0, spin };
}

/**
 * Advance the ball by dt. Returns null or an event:
 *   { type: 'bounce', x, z }  – bounced on the table at (x, z)
 *   { type: 'off', x, z }     – missed the table / hit the floor
 *   { type: 'net', x, y, cord } – clipped the net (cord=true trickled over)
 */
export function stepBall(ball, dt) {
  const r = BALL_R;
  const px = ball.x;
  const py = ball.y;
  const pz = ball.z;
  const g = G + (ball.spin || 0);

  ball.vy -= g * dt;
  const drag = 1 - 0.04 * dt;
  ball.vx *= drag;
  ball.vy *= drag;
  ball.vz *= drag;

  const nx = px + ball.vx * dt;
  const ny = py + ball.vy * dt;
  const nz = pz + ball.vz * dt;

  // Net plane collision (crossing z = 0)
  if (pz !== 0 && ((pz > 0 && nz <= 0) || (pz < 0 && nz >= 0))) {
    const t = pz / (pz - nz);
    const xCross = px + (nx - px) * t;
    const yCross = py + (ny - py) * t;
    if (Math.abs(xCross) <= NET.halfW + r * 0.5 && yCross - r < NET.height) {
      const prevSide = pz > 0 ? 1 : -1;
      const cord = (yCross - r) > NET.height - 0.024 && Math.abs(ball.vz) > 2.4;
      ball.x = xCross;
      if (cord) {
        // Clips the tape and trickles over.
        ball.y = Math.max(yCross, NET.height * 0.82);
        ball.z = -prevSide * (r + 0.015);
        ball.vz *= 0.42;
        ball.vx *= 0.4;
        ball.vy = Math.max(0.2, Math.abs(ball.vy) * 0.25);
        ball.spin *= 0.3;
      } else {
        // Dead net: drops back on the hitter's side.
        ball.y = Math.max(yCross, 0.06);
        ball.z = prevSide * (r + 0.02);
        ball.vz = -ball.vz * 0.22;
        ball.vx *= 0.3;
        ball.vy = -Math.abs(ball.vy) * 0.25 - 0.1;
        ball.spin *= 0.2;
      }
      return { type: 'net', x: xCross, y: yCross, cord };
    }
  }

  ball.x = nx;
  ball.y = ny;
  ball.z = nz;

  // Table surface bounce (ball centre crossing y = r while falling)
  if (py >= r && ball.y < r && ball.vy < 0) {
    const t = (py - r) / (py - ball.y);
    const bx = px + (ball.x - px) * t;
    const bz = pz + (ball.z - pz) * t;
    ball.x = bx;
    ball.y = r;
    ball.z = bz;
    const onTable = Math.abs(bx) <= TABLE.halfW + 0.015 && Math.abs(bz) <= TABLE.halfL + 0.015;
    if (onTable) {
      const spin = ball.spin || 0;
      const e = clamp(0.80 - TABLE_SPIN_RESTITUTION * spin, 0.55, 0.86);
      ball.vy = -ball.vy * e;
      ball.vz *= 1 + clamp(TABLE_SPIN_KICK * spin, -0.05, 0.10);
      ball.vx *= 0.99;
      ball.spin = spin * 0.5;
      return { type: 'bounce', x: bx, z: bz };
    }
    return { type: 'off', x: bx, z: bz };
  }

  // Floor or run-away safety
  if (ball.y <= -0.76 + r || Math.abs(ball.x) > 3 || Math.abs(ball.z) > 3) {
    return { type: 'off', x: ball.x, z: ball.z };
  }
  return null;
}

/** Predict the next table bounce of the current ball flight. */
export function predictLanding(ball, maxTime = 2.6, dt = 1 / 120) {
  const sim = cloneBall(ball);
  let t = 0;
  while (t < maxTime) {
    const ev = stepBall(sim, dt);
    t += dt;
    if (ev) {
      if (ev.type === 'bounce') return { x: ev.x, z: ev.z, side: ev.z >= 0 ? 'P' : 'C', time: t };
      if (ev.type === 'off') return null;
      if (ev.type === 'net' && !ev.cord) {
        // Dead net falls on the hitter's side; keep simulating in case it lands there.
      }
    }
    if (sim.y <= -0.70) return null;
  }
  return null;
}

/**
 * Predict where a receiver should meet the ball: after its first bounce on the
 * receiver's side, as it rises to a comfortable hitting height.
 */
export function predictForReceiver(ball, receiverSide, maxTime = 2.6) {
  const sim = cloneBall(ball);
  const sign = receiverSide === 'P' ? 1 : -1;
  const dt = 1 / 180;
  let t = 0;
  let bounced = false;
  let lastGood = null;
  while (t < maxTime) {
    const ev = stepBall(sim, dt);
    t += dt;
    if (ev) {
      if (ev.type === 'bounce') {
        const side = ev.z >= 0 ? 'P' : 'C';
        if (side === receiverSide) {
          if (bounced) return null; // double bounce, receiver already lost
          bounced = true;
          lastGood = { x: sim.x, t };
        } else if (bounced) {
          return null;
        }
      } else if (ev.type === 'off') {
        return null;
      } else if (ev.type === 'net' && !ev.cord) {
        // dead net: receiver may still get it if it somehow stays on their side? no
        if (!bounced) return null;
      }
    }
    if (bounced) {
      if (sim.z * sign <= 0) return null;
      lastGood = { x: sim.x, t };
      if (sim.y >= 0.13 && sim.vy > 0) return { x: sim.x, t };
      if (sim.vy < 0 && sim.y < 0.12) return { x: sim.x, t };
    }
    if (sim.y <= -0.70) return null;
  }
  return lastGood;
}
