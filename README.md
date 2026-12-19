# Topspin — Real Table Tennis

A real table-tennis game for the browser. Not Pong: a perspective-projected 3D court at real proportions (2.74 m × 1.525 m, net at 15.25 cm), a 40 mm ball with gravity, topspin and table bounce, legal diagonal serves, net cords and lets, and proper scoring — first to 11, win by two, serve alternating every two points (every point at deuce).

**Play live:** https://edmundapest.github.io/ping-pong/

![Topspin gameplay](screenshots/game-desktop.png)

## What makes it table tennis

- **Real court & ball physics** — ball positions and velocities in metres/seconds, 240 Hz fixed-step integration, table bounce with restitution, topspin dips and kicks after the bounce, dead nets vs. net cords, floor misses.
- **Legal serves** — the ball is tossed, struck behind the end line, must bounce on the server's own half first and then land diagonally in the receiver's right half. A serve that clips the net and lands correctly is a **let** and is replayed; a serve into the wrong half or off the table is a fault.
- **Rally rules** — you cannot volley: the ball must bounce on your side first. Balls into the net or off the table lose the point; a ball that bounces twice on your side loses the point; edge balls count.
- **Scoring** — first to 7, 11 or 21, win by 2. Deuce at 10-10 (or equivalent), serve changes every two points and every single point at deuce. Match point / deuce shown in the HUD.
- **Shots** — drive, **topspin loop** (higher arc, heavier dip, kicks forward on the bounce) and **smash** (automatic when you catch a high ball with a drive). Aim by catching the ball on the left or right of your paddle centre — a reticle shows where the shot will land.
- **CPU opponent** — predicts the ball's bounce with the same physics you play with, then adds difficulty-scaled reaction delay, footwork speed, placement error and mistakes (Easy / Normal / Hard).
- **2-player local** — both paddles on the keyboard (or touch halves).
- **Legal serve preview** — your aim reticle and dashed guide show the diagonal serve target; the predicted bounce marker on the table tracks the live ball.
- **Installable & offline** — web app manifest + service worker; all sounds are synthesized with WebAudio (no audio files), respects `prefers-reduced-motion`.

## Controls

| Action | 1 Player | 2 Players |
| --- | --- | --- |
| Move paddle | Mouse / touch drag, `A` / `D` or `←` / `→` | P1: `A` / `D` · P2: `←` / `→` (touch: bottom/top half) |
| Swing (drive) | Click, tap or `Space` (`F` / `X` also work) | P1: `F` · P2: `Enter` |
| Topspin loop | Hold `Shift` while swinging, `Z`, right-click, or arm the **TOPSPIN** button (`T`) | P1: `G` · P2: `.` |
| Serve | Tap / `Space` (slide paddle to aim the diagonal) | Server presses their serve key (`F` / `Enter`) |
| Pause / mute | `P` / `Esc` · `M` | `P` / `Esc` · `M` |

**How to rally:** let the ball bounce on your side, keep your paddle within reach of the ball's line (the white ring appears around the ball when you can hit it), then swing. Catch the ball slightly left or right of the paddle centre to steer it. High balls hit with a drive become smashes; the armed topspin loop is slower but dips hard and jumps forward off the table.

## Run locally

```bash
npm install          # only needed for the smoke test (playwright-core)
npm run serve        # http://localhost:4173
```

Or serve the folder with any static server, e.g. `python -m http.server 4173`.

## Test

```bash
npm test
```

- `scripts/logic-test.mjs` — pure unit tests (no browser):
  - physics: `solveShot` targets, topspin loop arc vs drive, `solveServe` two-bounce legality, dead net vs net cord, landing prediction
  - rules: serve rotation every 2 points / every 1 at deuce, win by 2, diagonal serve faults, let serves, own-half and double-bounce faults, off-table outcomes
- `scripts/smoke.mjs` — Playwright (system Chrome) end-to-end:
  - desktop layout, menu fit, canvas rendering, human serve then a live mouse-driven rally against the CPU
  - pause / resume / restart / quit, serve rotation in a real match, CPU serving, first-to-7 win flow, 2P keyboard controls, topspin toggle
  - mobile portrait touch serve, paddle drag and touch rally; mobile landscape layout
  - zero console/page errors and failed requests

The `?debug` query string exposes a small `window.__tt` inspection hook used by the tests; it is absent in normal play.

## Project layout

```
index.html                 markup, scoreboard, menus, callouts
css/style.css              responsive neon UI
js/physics.js              ball physics + shot/serve solvers (metres, seconds)
js/rules.js                table-tennis rules state machine (pure)
js/game.js                 perspective 3D renderer, input, AI, match flow, effects
js/audio.js                WebAudio synthesis (hits, bounces, net, points)
sw.js                      offline app shell
manifest.webmanifest       PWA metadata
icons/                     PNG icons + Open Graph image
scripts/serve.mjs          zero-dependency static dev server
scripts/logic-test.mjs     rules + physics unit tests
scripts/smoke.mjs          Playwright smoke tests + screenshots
scripts/generate_assets.py Pillow icon/OG generator (npm run assets)
```

## Technical notes

- The camera sits behind and above the near player (`y = 1.62 m, z = 4.35 m`) and uses a pinhole projection with an auto-fitted focal length, so the court, both players and the paddles stay framed on desktop, portrait phones (tall court) and landscape phones.
- The table is drawn in perspective with apron, legs, painted lines, net mesh, tape and posts; the ball gets a projected shadow, additive trail and a pulsing predicted-bounce ring.
- Shots are solved analytically from the contact point to the chosen bounce target, then stretched in flight time until they clear the net — this keeps human and CPU shots honest without scripting outcomes.
- The CPU predicts the ball by simulating the same `stepBall` physics forward (including bounces and spin), then moves its paddle with capped speed toward the predicted contact point, so it can genuinely be beaten by wide angles, fast loops and short balls.

## License

MIT © 2026 Edmund
