/* Real table-tennis rules state machine (pure, easy to unit test).
 * Sides: 'P' = near / player 1 (z > 0), 'C' = far / player 2 or CPU (z < 0).
 * Single game to `target` points, win by 2; serve alternates every 2 points,
 * and every point from deuce (both on target - 1) onward.
 */
export const other = (side) => (side === 'P' ? 'C' : 'P');

export function createMatch({ target = 11, initialServer = 'P' } = {}) {
  return {
    target,
    initialServer,
    scores: { P: 0, C: 0 },
    winner: null,
    isServe: true,
    lastHitter: initialServer,
    bouncesSinceHit: 0,
    lastBounceSide: null,
    netTouched: false,
    serveNetTouched: false,
  };
}

export const totalPoints = (m) => m.scores.P + m.scores.C;

export function isDeuce(m) {
  return m.scores.P >= m.target - 1 && m.scores.C >= m.target - 1;
}

/** Who serves the next point given the current score. */
export function serverFor(m) {
  const total = totalPoints(m);
  if (isDeuce(m)) {
    return total % 2 === 0 ? m.initialServer : other(m.initialServer);
  }
  return Math.floor(total / 2) % 2 === 0 ? m.initialServer : other(m.initialServer);
}

/** Reset ball-tracking fields when a serve is struck by `server`. */
export function onServeStruck(m, server) {
  m.isServe = true;
  m.lastHitter = server;
  m.bouncesSinceHit = 0;
  m.lastBounceSide = null;
  m.netTouched = false;
  m.serveNetTouched = false;
}

/** Reset tracking fields when a rally stroke is played by `hitter`. */
export function onRallyHit(m, hitter) {
  m.isServe = false;
  m.lastHitter = hitter;
  m.bouncesSinceHit = 0;
  m.lastBounceSide = null;
  m.netTouched = false;
  m.serveNetTouched = false;
}

export function onNetTouch(m) {
  m.netTouched = true;
  if (m.isServe) m.serveNetTouched = true;
}

/**
 * Handle a ball bouncing on the table at (x, z).
 * Returns one of:
 *   { kind: 'continue', event?: 'serve-bounce' | 'serve-complete' | 'bounce' }
 *   { kind: 'let' }
 *   { kind: 'point', winner: 'P' | 'C', reason }
 */
export function onTableBounce(m, x, z) {
  const side = z >= 0 ? 'P' : 'C';

  if (m.isServe) {
    if (m.bouncesSinceHit === 0) {
      // The serve must bounce on the server's own half first.
      if (side !== m.lastHitter) {
        return { kind: 'point', winner: other(m.lastHitter), reason: 'serve-no-own-bounce' };
      }
      m.bouncesSinceHit = 1;
      m.lastBounceSide = side;
      return { kind: 'continue', event: 'serve-bounce' };
    }

    // Second bounce of the serve: must land on the receiver's half, diagonally.
    const receiver = other(m.lastHitter);
    if (side !== receiver) {
      return { kind: 'point', winner: receiver, reason: 'serve-wrong-side' };
    }
    // In singles the serve must land in the receiver's right half:
    // near player's right half is x > 0, far player's right half is x < 0.
    const validHalf = receiver === 'P' ? x > 0 : x < 0;
    if (!validHalf) {
      return { kind: 'point', winner: receiver, reason: 'serve-not-diagonal' };
    }
    if (m.serveNetTouched) {
      return { kind: 'let' };
    }
    m.isServe = false;
    m.bouncesSinceHit = 1;
    m.lastBounceSide = receiver;
    return { kind: 'continue', event: 'serve-complete' };
  }

  // Rally stroke
  if (m.bouncesSinceHit === 0) {
    if (side === m.lastHitter) {
      return { kind: 'point', winner: other(m.lastHitter), reason: 'own-half' };
    }
    m.bouncesSinceHit = 1;
    m.lastBounceSide = side;
    return { kind: 'continue', event: 'bounce' };
  }

  // Second bounce after the last stroke
  if (side === m.lastBounceSide) {
    return { kind: 'point', winner: m.lastHitter, reason: 'no-return' };
  }
  return { kind: 'point', winner: other(m.lastHitter), reason: 'odd-bounce' };
}

/**
 * Handle the ball missing the table / hitting the floor.
 * Returns { kind: 'point', winner, reason }.
 */
export function onOffTable(m) {
  if (m.isServe) {
    return { kind: 'point', winner: other(m.lastHitter), reason: 'serve-out' };
  }
  if (m.bouncesSinceHit >= 1) {
    // The receiver let a valid shot bounce and never returned it.
    return { kind: 'point', winner: m.lastHitter, reason: 'no-return' };
  }
  return { kind: 'point', winner: other(m.lastHitter), reason: 'out' };
}

/** Award a point; returns the match winner if the game just ended. */
export function awardPoint(m, winner) {
  m.scores[winner] += 1;
  const s = m.scores[winner];
  const o = m.scores[other(winner)];
  if (s >= m.target && s - o >= 2) {
    m.winner = winner;
  }
  return m.winner;
}
