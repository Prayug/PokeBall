// Switching players without the ball (src/live/switching.js), through the live simulation:
//   - during the play the switch button hands you the defender best placed to make the play,
//     never the one you already have; tapped again within a second it steps to the next best
//     and round the list, never bouncing straight back
//   - a flick of the right stick takes the nearest defender that way
//   - before the snap the switch key steps through the defense, and back again
//   - covering a kickoff or a punt, the switch button works for the kicking team too
//   - with the ball (a pick, your own carrier) it does nothing
// Exits non-zero on any failure.
import { createLeague, aiChoosePick, makePick, teamForGame } from '../src/league.js';
import { createGame } from '../src/engine.js';
import { createLivePlay, snap, step } from '../src/live.js';
import { switchCycle, switchRanking, switchToward, SWITCH_AGAIN } from '../src/live/switching.js';

const L = createLeague({ seed: 11, rounds: 26 });
L.teams[0].user = false;
while (L.phase === 'draft') { const c = aiChoosePick(L); makePick(L, c.id, c.slot); }

let checks = 0, failures = 0;
const check = (ok, what) => { checks++; if (!ok) { failures++; console.log(`FAIL ${what}`); } };
const none = { mx: 0, my: 0 };

function game(seed, poss, setup) {
  const g = createGame({ home: teamForGame(L.teams[seed % 8]), away: teamForGame(L.teams[(seed + 3) % 8]), seed, weather: 'clear' });
  g.poss = poss; g.spot = 35; g.down = 1; g.toGo = 10;
  setup?.(g);
  return g;
}
const settle = (lp) => { for (let i = 0; i < 900 && !lp.set; i++) step(lp, null); };
const run = (lp, secs, inp = none) => { for (let i = 0; i < secs * 60 && lp.phase === 'live'; i++) step(lp, { ...inp }); };

// ---- During a scrimmage play, on defense ----
for (const [seed, off] of [[1, 'inside_run'], [2, 'slant'], [3, 'post'], [4, 'outside_run'], [5, 'curl'], [6, 'inside_run']]) {
  const g = game(seed, 1);
  const lp = createLivePlay(g, off, 'cover2', { userSide: 0 });
  check(lp.user === lp.d, `seed ${seed}: the user is on defense`);
  settle(lp); snap(lp);
  run(lp, off.includes('run') ? 1.2 : 1.6);
  if (lp.phase !== 'live') { console.log(`(seed ${seed}: play over before the switch, skipped)`); continue; }
  const userCarrying = lp.carrierSet && lp.carrier.ti === lp.user;
  const rank = switchRanking(lp);
  const was = lp.control;
  step(lp, { ...none, switchTo: 'ball' });
  if (userCarrying) { check(lp.control === was, `seed ${seed}: no switching with your own man carrying`); continue; }
  const first = lp.control;
  check(first !== was, `seed ${seed}: the switch hands you someone else`);
  check(first.side === 'def' && first.ti === lp.user, `seed ${seed}: a defender on your team`);
  const best = rank.find((e) => e.p !== was)?.p;
  check(first === best, `seed ${seed}: the best placed man (${first.slot}, wanted ${best?.slot})`);
  // Again inside the window: the next on that list, not straight back.
  step(lp, { ...none, switchTo: 'ball' });
  const second = lp.control;
  check(second !== first, `seed ${seed}: a second tap steps on (${first.slot} -> ${second.slot})`);
  step(lp, { ...none, switchTo: 'ball' });
  check(lp.control !== second, `seed ${seed}: a third tap steps on again`);
  const seen = new Set([first, second, lp.control]);
  check(seen.size === 3, `seed ${seed}: three taps, three different men`);
  // After the window a tap starts from the top of the list again.
  run(lp, SWITCH_AGAIN + 0.1);
  if (lp.phase === 'live' && !(lp.carrierSet && lp.carrier.ti === lp.user)) {
    const top = switchRanking(lp).find((e) => e.p !== lp.control)?.p;
    step(lp, { ...none, switchTo: 'ball' });
    check(lp.control === top, `seed ${seed}: a fresh tap takes the best man again`);
  }
  // A flick: the man it hands you is that way from the one you had.
  if (lp.phase === 'live' && !(lp.carrierSet && lp.carrier.ti === lp.user)) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const from = lp.control;
      const want = switchToward(lp, dx, dy);
      step(lp, { ...none, switchTo: { x: dx, y: dy } });
      if (!want) { check(lp.control === from, `seed ${seed}: a flick with nobody that way keeps your man`); continue; }
      const vx = want.x - from.x, vy = want.y - from.y;
      check((vx * dx + vy * dy) / Math.hypot(vx, vy) >= 0.5, `seed ${seed}: the flick (${dx},${dy}) goes that way`);
      check(lp.control === want, `seed ${seed}: the flick takes him`);
    }
  }
}

// ---- Before the snap: the switch key steps through the defense and back ----
{
  const g = game(9, 1);
  const lp = createLivePlay(g, 'slant', 'base', { userSide: 0 });
  settle(lp);
  const start = lp.control;
  const seen = new Set([start]);
  let p = start;
  for (let i = 0; i < 11; i++) { p = switchCycle(lp, 1); lp.control = p; seen.add(p); }
  check(lp.control === start, 'before the snap: eleven steps come back round');
  check(seen.size === 11, `before the snap: every defender once (${seen.size})`);
  const fwd = switchCycle(lp, 1); lp.control = fwd;
  lp.control = switchCycle(lp, -1);
  check(lp.control === start, 'before the snap: back undoes forward');
  const deep = switchToward(lp, 1, 0);
  check(!!deep && deep.x > start.x, 'before the snap: a flick downfield takes a deeper defender');
}

// ---- Covering kicks: the kicking team switches too ----
for (const [seed, call, setup] of [[3, 'kick_deep', (g) => { g.phase = 'kickoff'; g.kick = { kicker: g.poss, free: false }; }], [4, 'punt', (g) => { g.down = 4; g.toGo = 9; g.spot = 30; }], [5, 'kick_deep', (g) => { g.phase = 'kickoff'; g.kick = { kicker: g.poss, free: false }; }]]) {
  const g = game(seed, 0, setup);
  const lp = createLivePlay(g, call, 'base', { userSide: 0 });
  check(lp.user === lp.o && !!lp.kick, `${call} ${seed}: the user kicks`);
  settle(lp); snap(lp);
  // Wait for the ball to be away and the cover man in control.
  for (let i = 0; i < 60 * 3 && lp.phase === 'live' && !lp.control; i++) step(lp, null);
  run(lp, 1.5);
  if (lp.phase !== 'live' || !lp.control) { console.log(`(${call} ${seed}: no coverage to switch on, skipped)`); continue; }
  const was = lp.control;
  step(lp, { ...none, switchTo: 'ball' });
  check(lp.control !== was && lp.control.side === 'off' && lp.control.ti === lp.user, `${call} ${seed}: switching on kick coverage hands you another cover man`);
}

// ---- With the ball: nothing to switch to ----
{
  const g = game(7, 0);
  const lp = createLivePlay(g, 'inside_run', 'base', { userSide: 0 });
  settle(lp); snap(lp);
  run(lp, 1.4);
  check(switchRanking(lp).length === 0, 'on offense the switch has nobody to hand you');
}

console.log(`${checks - failures} of ${checks} checks passed`);
if (failures) process.exit(1);
