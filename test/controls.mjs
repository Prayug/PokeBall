// Two people in one live play (the two-player game): player one steers a Pokémon on one team
// and player two one on the other, through the same simulation the 3D game runs.
//   - each player starts on their own side (the quarterback on offense, the middle linebacker
//     on defense) and both can steer at once
//   - player two on offense throws: the ball goes out and they take over the receiver
//   - a carrier change (a catch, a handoff) hands that team's player the carrier
//   - a punt: the receiving player gets the returner, the kicking player a cover man
//   - keys held while a pass is in the air do not pull the receiver off it; from the catch on they steer him
//   - told to go up for a pass he does so as it arrives, however early he is told
//   - a returner nobody steers goes under the kick by himself, also after a touch of the stick
//   - told straight ahead behind the line, a runner takes the play where it is meant to go
//   - the recorded inputs replay the play to exactly the same end (the instant replay)
// Exits non-zero on any failure.
import { createLeague, aiChoosePick, makePick, teamForGame } from '../src/league.js';
import { createGame } from '../src/engine.js';
import { createLivePlay, snap, step } from '../src/live.js';

const L = createLeague({ seed: 5, rounds: 26 });
L.teams[0].user = false;
while (L.phase === 'draft') { const c = aiChoosePick(L); makePick(L, c.id, c.slot); }

let checks = 0, failures = 0;
const check = (ok, what) => { checks++; if (!ok) { failures++; console.log(`FAIL ${what}`); } };

function game(seed, poss) {
  const g = createGame({ home: teamForGame(L.teams[seed % 8]), away: teamForGame(L.teams[(seed + 3) % 8]), seed, weather: 'clear' });
  g.poss = poss; g.spot = 35; g.down = 1; g.toGo = 10;
  return g;
}
const none = { mx: 0, my: 0 };
// Runs a play with an input script for each player: f(t, lp) returns that player's input.
function run(g, off, def, p1, p2, opts = {}) {
  const lp = createLivePlay(g, off, def, { userSide: 0, user2: 1, ...opts });
  for (let i = 0; i < 900 && !lp.set; i++) step(lp, null);
  const start = { c1: lp.control?.side, c2: lp.p2?.control?.side, s1: lp.control?.slot, s2: lp.p2?.control?.slot };
  snap(lp);
  const log = [], seen = { m1: false, m2: false, both: false, handover: null, carrier2: false };
  for (let i = 0; i < 60 * 20 && lp.phase === 'live'; i++) {
    const inp = { ...none, ...p1(lp.t, lp) };
    inp.p2 = { ...none, ...p2(lp.t, lp) };
    step(lp, inp);
    log.push(inp);
    seen.m1 ||= lp.manual; seen.m2 ||= !!lp.p2.manual;
    seen.both ||= lp.manual && lp.p2.manual && lp.control !== lp.p2.control;
    if (lp.thrown && !seen.handover) seen.handover = { p1: lp.control?.slot, p2: lp.p2.control?.slot };
    if (lp.carrierSet && lp.carrier.ti === 1) seen.carrier2 ||= lp.p2.control === lp.carrier;
  }
  return { lp, start, log, seen };
}
const endKey = (lp) => `${lp.end?.how ?? lp.phase}@${(lp.spotX ?? lp.ball.x).toFixed(3)},${lp.ball.y.toFixed(3)}`;

// Player one on offense (home has the ball), player two on defense.
{
  const g = game(3, 0);
  const R = run(g, 'slant', 'cover3',
    (t) => (t < 0.6 ? { mx: -1, my: 0 } : t < 0.7 ? {} : t < 0.72 ? { throwTo: 'WR1', throwType: 'touch' } : {}),
    (t) => (t < 1.5 ? { mx: 1, my: 0.4, sprint: true } : {}));
  check(R.start.c1 === 'off' && R.start.s1 === 'QB', `P1 on offense starts at quarterback (${R.start.s1})`);
  check(R.start.c2 === 'def' && R.start.s2 === 'MLB', `P2 on defense starts at middle linebacker (${R.start.s2})`);
  check(R.seen.both, 'both players steer their own Pokémon at the same time');
  check(R.seen.handover?.p1 === 'WR1' && R.seen.handover?.p2 !== 'WR1', `P1's throw hands them the receiver (${JSON.stringify(R.seen.handover)})`);
}

// Player two on offense (away has the ball): their throw, their receiver.
{
  const g = game(8, 1);
  const R = run(g, 'curl', 'cover2',
    (t) => (t < 1.2 ? { mx: -1, my: 0.2 } : {}),
    (t) => (t < 0.5 ? { mx: -1 } : t < 0.8 ? {} : t < 0.82 ? { throwTo: 'TE', throwType: 'bullet' } : {}));
  check(R.start.c2 === 'off' && R.start.s2 === 'QB' && R.start.c1 === 'def', 'P2 on offense starts at quarterback, P1 on defense');
  check(R.seen.m1 && R.seen.m2, 'both players steer');
  check(R.seen.handover?.p2 === 'TE', `P2's throw hands them the receiver (${JSON.stringify(R.seen.handover)})`);
  // The instant replay: the same start and the recorded inputs end the play at the same spot.
  const again = createLivePlay(game(8, 1), 'curl', 'cover2', { userSide: 0, user2: 1 });
  for (let i = 0; i < 900 && !again.set; i++) step(again, null);
  snap(again);
  for (const inp of R.log) step(again, inp);
  check(endKey(again) === endKey(R.lp), `the recorded inputs replay the play exactly (${endKey(again)} vs ${endKey(R.lp)})`);
}

// While the ball is on its way the receiver runs under it by himself, whatever is held: every pass comes
// down as it does with hands off. What is held as he catches it steers him at once, a direction left over
// from the throw too once that is six tenths of a second ago, but for one still pulled back: that one has to
// be let go, or turned. And told to go up for it (Space) he waits until it is there.
{
  const pass = (seed, call, hold, older = false) => {
    const lp = createLivePlay(game(seed, 0), call, 'cover3', { userSide: 0 }), out = { down: null, air: false, after: null, turned: null, up: null, soon: false };
    if (older) delete lp.rules;
    for (let i = 0; i < 900 && !lp.set; i++) step(lp, null);
    snap(lp);
    for (let i = 0, since = 0; i < 60 * 20 && lp.phase === 'live'; i++) {
      const caught = lp.caught && lp.carrier === lp.control && lp.control?.side === 'off';
      if (caught) since++;
      step(lp, { ...none, ...hold(lp, since), ...(lp.t >= 1 && !lp.thrown && !lp.windup ? { throwTo: 'WR1', throwType: 'touch' } : {}) });
      const F = lp.thrown;
      if (F && lp.ball.state === 'air' && F.target === lp.control) {
        out.air ||= lp.manual;
        // (Is he off the ground in the last step before it comes, and was he already half a second before?)
        const left = F.t0 + F.T - lp.t, r = F.target;
        if (left < 1.5 / 60 && Math.hypot(r.x - F.tx, r.y - F.ty) < 1.2) out.up = r.jump != null && r.jump > 0.1;
        if (left > 0.5) out.soon ||= r.jump != null;
      }
      else if (F && !out.down) out.down = `${lp.ball.state} ${lp.ball.x.toFixed(2)},${lp.ball.y.toFixed(2)}`;
      if (since === 3) out.after = lp.manual;
      if (since === 12) out.turned = lp.manual;
    }
    return out;
  };
  const W = { mx: 1, my: 0, sprint: true };
  let n = 0, same = 0, held = 0, steers = 0, caught = 0, left = 0, turns = 0, old = 0, clips = 0, kept = 0, keeps = 0, told = 0, ups = 0, early = 0;
  for (let seed = 1; seed <= 24; seed++) for (const call of ['curl', 'slant', 'post']) {
    const off = pass(seed, call, () => ({})), on = pass(seed, call, (lp) => (lp.thrown && lp.t - lp.thrown.t0 > 0.2 ? W : {}));
    if (!off.down) continue;
    n++; same += off.down === on.down; held += on.air;
    clips += pass(seed, call, (lp) => (lp.thrown && lp.t - lp.thrown.t0 > 0.2 ? W : {}), true).air;
    if (on.after != null) { caught++; steers += on.after; }
    // (Held since before the throw: to the side for good; pulled back, and turned eight frames after the catch.)
    const side = pass(seed, call, (lp) => (lp.t > 0.9 ? { mx: 0, my: 1 } : {}));
    if (side.turned != null) { kept++; keeps += side.turned; }
    const back = pass(seed, call, (lp, since) => (since > 8 ? { mx: 0, my: 1 } : lp.t > 0.9 ? { mx: -1, my: 0 } : {}));
    if (back.turned != null) { old++; left += back.after; turns += back.turned; }
    // (Space as soon as the ball has left the hand.)
    const jump = pass(seed, call, (lp) => ({ juke: !!lp.thrown && lp.ball.state === 'air' && !lp.aggro }));
    if (jump.up != null) { told++; ups += jump.up; early += jump.soon; }
  }
  check(n > 40 && same === n && !held, `a pass comes down the same with keys held (${same} of ${n}, steered in the air ${held})`);
  check(clips === n, `a clip saved before that rule plays the way it was played: he follows the keys (${clips} of ${n})`);
  check(caught > 20 && steers === caught, `what is held at the catch steers him at once (${steers} of ${caught})`);
  check(kept > 15 && keeps === kept, `a direction held since the throw steers him once he has it (${keeps} of ${kept})`);
  check(old > 15 && !left && turns === old, `one still pulled back does not, until it is turned (${left} and ${turns} of ${old})`);
  // (One who only just reaches it may be too late to leave the ground.)
  check(told > 40 && ups >= told - 2 && !early, `told at once to go up for it he does as it arrives, not before (${ups} of ${told}, ${early} too early)`);
}

// Under a punt: with hands off your returner goes to where it comes down and takes it. A second of the stick
// and then nothing, or the first step of the return pressed too soon, must not leave the ball to bounce. And
// whoever has steered him calls for the fair catch himself.
{
  let waved = 0;
  const took = (seed, hold) => {
    const lp = createLivePlay(game(seed, 0), 'punt', 'base', { userSide: 1 });
    for (let i = 0; i < 900 && !lp.set; i++) step(lp, null);
    snap(lp);
    for (let i = 0, up = 0; i < 60 * 14 && lp.phase === 'live' && lp.kick; i++) {
      const F = lp.kick.stage === 'air' ? lp.kick.F : null;
      if (lp.kick.stage === 'loose') return false;
      if (F) up++;
      step(lp, { ...none, ...(F && lp.control === lp.kick.returner ? hold(up / 60, F.t0 + F.T - lp.t) : {}) });
      if (lp.kick.returner.carrier) return true;
    }
    if (lp.result?.how === 'fair' && lp.kick?.steered) waved++;
    return lp.result?.how === 'fair';
  };
  let off = 0, touch = 0, soon = 0;
  for (let seed = 1; seed <= 30; seed++) {
    off += took(seed, () => ({})); touch += took(seed, (t) => (t < 1 ? { mx: 1, my: 0 } : {})); soon += took(seed, (t, left) => (left < 0.5 ? { mx: 1, my: 0, sprint: true } : {}));
  }
  check(off > 20 && touch >= off - 2 && soon >= off - 2, `a returner gets to the punt by himself (${off} of 30), also after a touch of the stick (${touch}) or with the return pressed too soon (${soon})`);
  check(!waved, `and once steered he does not wave for a fair catch on his own (${waved})`);
}

// A called run with the stick held straight ahead: behind the line he runs the play as the computer's back
// does, and gains about as much (it used to be half, into the backs of his own line). Let go again he runs
// on. Steered any other way he goes exactly there, and so he does in clips saved before that rule.
{
  const carry = (seed, call, hand, older = false) => {
    const lp = createLivePlay(game(seed, 0), call, 'base', { userSide: 0 }), out = { yards: 0, off: null, manual: null, speed: null };
    if (older) delete lp.rules;
    for (let i = 0; i < 900 && !lp.set; i++) step(lp, null);
    snap(lp);
    for (let i = 0, since = 0; i < 60 * 20 && lp.phase === 'live'; i++) {
      const c = lp.carrierSet ? lp.carrier : null, h = c ? hand(++since / 60) : {};
      step(lp, { ...none, ...h });
      // (Two tenths of a second to turn, and nobody in his way yet.)
      if (since === 15 && c.x < 0.5 && !(c.contact > 0)) { out.off = Math.abs(Math.atan2(c.vy, c.vx) - Math.atan2(h.my ?? 0, h.mx ?? 0)) * 57.3; out.manual = lp.manual; out.speed = Math.hypot(c.vx, c.vy); }
    }
    out.yards = lp.result?.yards ?? 0;
    return out;
  };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const by = { none: [], ahead: [], before: [], touch: [], side: [], oldSide: [] };
  for (let seed = 1; seed <= 18; seed++) for (const call of ['inside_run', 'outside_run', 'power']) {
    by.none.push(carry(seed, call, () => ({}))); by.ahead.push(carry(seed, call, () => ({ mx: 1, my: 0, sprint: true })));
    by.before.push(carry(seed, call, () => ({ mx: 1, my: 0, sprint: true }), true)); by.touch.push(carry(seed, call, (t) => (t < 0.12 ? { mx: 1, my: 0 } : {})));
    by.side.push(carry(seed, call, () => ({ mx: 0.7, my: -0.7 }))); by.oldSide.push(carry(seed, call, () => ({ mx: 0.7, my: -0.7 }), true));
  }
  const gain = (k) => mean(by[k].map((r) => r.yards)), free = (k) => by[k].filter((r) => r.off != null);
  check(gain('ahead') > 0.75 * gain('none') && gain('ahead') > gain('before') + 0.4, `held straight ahead a run gains what the computer makes of it (${gain('ahead').toFixed(1)} yards a carry, ${gain('none').toFixed(1)} hands off, ${gain('before').toFixed(1)} before that rule)`);
  check(free('touch').length > 30 && free('touch').every((r) => !r.manual && r.speed > 1), `let go again behind the line he runs on (${free('touch').filter((r) => !r.manual).length} of ${free('touch').length})`);
  check(free('side').length > 30 && mean(free('side').map((r) => r.off)) < 12 && gain('side') === gain('oldSide'), `steered to the side he goes there (${mean(free('side').map((r) => r.off)).toFixed(0)} degrees off), as before (${gain('side').toFixed(2)} and ${gain('oldSide').toFixed(2)} yards)`);
}

// A run by player two's team: the handoff gives player two the carrier.
{
  const g = game(4, 1);
  const R = run(g, 'inside_run', 'base', () => ({}), (t) => (t > 1.2 ? { mx: 1, my: 0 } : {}));
  check(R.seen.carrier2, 'a handoff gives player two the ball carrier');
}

// A punt: the receiving side's player has the returner; the kicking side's player takes a cover man.
{
  const g = game(6, 0);
  g.down = 4;
  const lp = createLivePlay(g, 'punt', 'base', { userSide: 0, user2: 1 });
  check(lp.p2.control && lp.p2.control === lp.kick?.returner, 'P2 receiving a punt starts as the returner');
  for (let i = 0; i < 900 && !lp.set; i++) step(lp, null);
  snap(lp);
  for (let i = 0; i < 60 * 12 && lp.phase === 'live' && !(lp.control && lp.control.side === 'off'); i++) step(lp, { ...none, p2: { ...none } });
  check(lp.control?.side === 'off', `P1 on the kicking team takes a cover man once it is away (${lp.control?.slot ?? 'none'})`);
}

console.log(`${checks - failures} of ${checks} checks passed`);
if (failures) process.exit(1);
