// Trick plays in a live play. Each one sells the defense a play it is not, with a sequence of
// ball exchanges no ordinary play has, and then becomes an ordinary pass or run:
//
//   Flea Flicker    under center: a handoff, the back runs at the line, turns and pitches it
//                   back to the quarterback, who throws deep over a secondary that came up
//   HB Pass         a toss sweep; the back pulls up behind the line and throws downfield, and
//                   the quarterback slips out the back side for the throwback
//   Philly Special  from the shotgun the snap goes past the quarterback to the back, who
//                   pitches to the tight end coming around; the tight end throws to the
//                   quarterback, who has leaked out into the flat
//   WR Reverse      an outside run one way; the receiver from that side comes back behind the
//                   back, takes it from him and runs to the other edge
//
// Who bites is decided at the line: every defender has a chance to bite on the fake from his
// awareness and his call (BITES in engine.js: a blitz or a loaded box bites, a deep zone keeps
// its eyes). A defender who bites plays the fake (he comes up on the run, chases the wrong
// man); one who does not plays his assignment. Until the trick is done, the ball is in the hands
// of somebody who is not yet a ball carrier, so a free defender who gets to him blows it up: he
// is a runner from there, wherever he is.
//
// The zone RPO and the jet sweep are not tricks, but their reads live here too: the RPO's
// quarterback reads the overhang defender at the mesh and throws the bubble or gives.
import { BITES, chance, clamp } from '../engine.js';
import { DT, RECEIVERS, dist, event, noPush, perceive, seek, setCarrier, sgn, coast } from './core.js';
import { readDelay } from './defense.js';
import { startThrow } from './passing.js';
import { landmarks } from './runs.js';

const DLINE = ['LE', 'DE', 'DT1', 'DT2'];
// What the result line opens with once the trick has been run.
export const TRICK_HEAD = { flea: 'Flea flicker!', hbpass: 'Halfback pass!', philly: 'Philly Special!', reverse: 'Reverse!' };

// ---------- setup ----------
// Called after the offense's assignments are made (setupOffense or setupRun).
export function setupTrick(lp) {
  const O = lp.off, kind = lp.play.trick;
  if (!kind) return;
  const T = (lp.trick = { kind, stage: 'pre', holder: null, done: false, fooled: new Set() });
  // Who bites: a chance from the call (BITES) and his awareness, rolled once per defender.
  // (Pursuit flows to the ball by design, so more of a defense chases the reverse's fake.)
  // A defense that has already seen this trick today is waiting for it.
  const seen = lp.g.tricksRun?.[lp.o]?.[kind] ?? 0;
  const bite = (BITES[lp.defCall] ?? 0) - seen * 0.9;
  for (const q of Object.values(lp.def)) {
    const p = clamp((kind === 'reverse' ? 0.42 : 0.24) + 0.2 * bite - (q.a.awr - 70) * 0.01, 0.02, 0.85);
    if (chance(lp.g, p)) T.fooled.add(q);
  }
  const te = O.TE;
  if (kind === 'flea') {
    // The fake goes to the tight end's side.
    T.s = te ? sgn(te.y || 1) : 1;
    T.mesh = { x: -4.2, y: T.s * 0.7 };
    T.press = { x: -2.1, y: T.s * 1.8 };
    if (O.RB) O.RB.role = 'trick';
  } else if (kind === 'hbpass') {
    T.s = te ? sgn(te.y || 1) : 1;
    if (O.RB) O.RB.role = 'trick';
  } else if (kind === 'philly') {
    // The back takes the snap toward the tight end, who comes back across behind the line,
    // takes the pitch going the other way and throws to that side, where the quarterback
    // has leaked out.
    T.s = te ? sgn(te.y || 1) : 1;
    if (O.RB) { O.RB.role = 'trick'; lp.snapTo = O.RB; }
    if (te) te.role = 'trick';
    if (O.QB) O.QB.role = 'trick';
  } else if (kind === 'reverse') {
    // lp.runSide is the fake: the back runs there. The reverse man is the receiver on that
    // side nearest the ball; he takes it back the other way.
    const s = lp.runSide;
    const wr = ['WR3', 'WR1', 'WR2'].map((k) => O[k]).filter((p) => p && p.y * s > 0).sort((a, b) => Math.abs(a.y) - Math.abs(b.y))[0];
    T.s = s;
    T.man = wr ?? null;
    if (wr) { wr.role = 'trick'; wr.assign = null; }
    const L = landmarks(lp, -s);
    T.holeY = L.edge - s * 2.5;
  }
  lp.eligible = RECEIVERS.filter((k) => O[k]?.role === 'route');
}

// The ball moves from one pair of hands to another without anybody becoming a ball carrier.
function give(lp, from, to, T) {
  lp.ball.state = 'held';
  lp.ball.holder = to;
  lp.ball.xfer = { from, to, t0: lp.t, T, pitch: T > 0.2 };
  event(lp, 'handoff', '', to, from);
}
const arrived = (lp) => !lp.ball.xfer || lp.t >= lp.ball.xfer.t0 + lp.ball.xfer.T;

// A new passer: he becomes the play's quarterback (the passing game reads lp.off.QB), and the
// quarterback takes his key, so a throwback to him is a throw to an eligible receiver.
function swapPasser(lp, p, key) {
  const O = lp.off, qb = O.QB;
  O.QB = p; O[key] = qb;
  p.role = 'qb';
  lp.qbState = 'drop';
  lp.reads = null;
  lp.eligible = RECEIVERS.filter((k) => O[k]?.role === 'route');
  for (const pad of [lp, lp.p2]) if (pad && !lp.handsOff && pad.user === lp.o && (pad.control === qb || pad.control === p || !pad.control)) { pad.control = p; pad.manual = false; }
}

// A free defender got to the man holding the ball before the trick was done: he runs with it.
function bust(lp, p) {
  const T = lp.trick;
  T.done = true; T.busted = true;
  lp.kind = 'run';
  lp.runSide = sgn(p.y || T.s || 1);
  lp.holeY = p.y + lp.runSide * 3;
  setCarrier(lp, p);
  event(lp, 'bust', '', p);
}
function caught(lp, p) {
  for (const q of lp.players) if (q.side === 'def' && !q.eng && q.stun <= 0 && dist(q, p) < q.r + p.r + 0.35) return true;
  return false;
}

// ---------- each step ----------
export function trickStep(lp) {
  const T = lp.trick, O = lp.off, b = lp.ball;
  if (!T || T.done || lp.phase !== 'live') return;
  if (lp.thrown || lp.tackle) { T.done = true; return; }
  const h = b.state === 'held' ? b.holder : null;
  // Somebody who is not the passer or a ball carrier has the ball and a defender is on him.
  if (h && !lp.carrierSet && h !== O.QB && caught(lp, h)) { bust(lp, h); return; }
  switch (T.kind) {
    case 'flea': return flea(lp, T, h);
    case 'hbpass': return hbPass(lp, T, h);
    case 'philly': return philly(lp, T, h);
    case 'reverse': return reverse(lp, T, h);
  }
}

function flea(lp, T, h) {
  const O = lp.off, qb = O.QB, rb = O.RB;
  if (!qb || !rb) { T.done = true; return; }
  if (T.stage === 'pre') {
    if (h === qb && lp.t >= 0.3 && dist(rb, qb) < rb.r + qb.r + 0.8) {
      give(lp, qb, rb, 0.2);
      T.stage = 'fake'; T.holder = rb; T.at = lp.t; T.head = true;
    } else if (lp.t > 2) T.done = true;
    return;
  }
  if (T.stage === 'fake') {
    // He presses the line for a beat, sells it, then turns and pitches it back; sooner when a man
    // comes free in his face (against linebackers sitting in the gaps he would run right into one,
    // every time, with the ball).
    const hot = lp.t - T.at > 0.22 && lp.players.some((q) => q.side === 'def' && !q.eng && q.stun <= 0 && q.x > rb.x - 0.5 && dist(q, rb) < q.r + rb.r + 1.7);
    if (h === rb && arrived(lp) && (lp.t - T.at > 0.75 || rb.x > T.press.x - 0.3 || hot)) {
      give(lp, rb, qb, clamp(dist(rb, qb) * 0.08, 0.25, 0.8));
      T.stage = 'back'; T.holder = qb; T.at = lp.t;
      rb.role = 'passblock';
    }
    return;
  }
  if (T.stage === 'back' && h === qb && arrived(lp)) {
    T.done = true; T.holder = null; T.fakeUntil = lp.t + 0.35;
    lp.qbState = 'drop';
    lp.dropX = Math.min(qb.x, -7.5);
    // He has to gather the pitch and reset his feet before he can look downfield, longer if he
    // bobbles it (surer hands bobble it less).
    lp.readAt = lp.t + 0.9;
    if (chance(lp.g, clamp(0.1 + (70 - qb.a.hnd) * 0.003, 0.03, 0.25))) { lp.readAt += 0.6; event(lp, 'bobble', 'The pitch back is bobbled', qb); }
    lp.reads = null;
  }
}

function hbPass(lp, T, h) {
  const O = lp.off, qb = O.QB, rb = O.RB;
  if (!qb || !rb) { T.done = true; return; }
  if (T.stage === 'pre') {
    if (h === qb && lp.t >= 0.25 && dist(rb, qb) < 7.5) {
      give(lp, qb, rb, clamp(dist(rb, qb) * 0.08, 0.3, 0.6));
      T.stage = 'toss'; T.holder = rb; T.at = lp.t; T.head = true;
    } else if (lp.t > 2) T.done = true;
    return;
  }
  if (T.stage === 'toss' && h === rb && arrived(lp)) {
    // He has it on the run to the edge: he is the passer now, the quarterback the throwback.
    swapPasser(lp, rb, 'RB');
    qb.role = 'route';
    const s = T.s;
    qb.route = [{ x: qb.x - 0.5, y: -s * 5 }, { x: 2.5, y: -s * 11 }, { x: 14, y: -s * 13 }];
    qb.route.from = { x: qb.x, y: qb.y };
    qb.routeName = 'throwback'; qb.wp = 0;
    lp.eligible = RECEIVERS.filter((k) => O[k]?.role === 'route');
    // He runs it like a sweep for a few steps, then pulls up and throws.
    lp.readAt = lp.t + 0.5;
    lp.dropX = rb.x;
    T.stage = 'pass'; T.done = true; T.holder = null; T.passer = rb; T.setAt = lp.readAt + 0.25; T.fakeUntil = T.setAt;
  }
}

function philly(lp, T, h) {
  const O = lp.off, qb = O.QB, rb = O.RB, te = O.TE;
  if (!qb || !rb || !te) { T.done = true; return; }
  if (T.stage === 'pre') {
    if (h === rb) { T.stage = 'run'; T.holder = rb; T.at = lp.t; }
    else if (lp.t > 1.5) T.done = true;
    return;
  }
  if (T.stage === 'run') {
    if (h === rb && lp.t - T.at > 0.35 && dist(rb, te) < rb.r + te.r + 1.6) {
      give(lp, rb, te, 0.28);
      T.stage = 'pitch'; T.holder = te; T.at = lp.t; T.head = true;
      rb.role = 'passblock';
    } else if (lp.t - T.at > 1.8) { bust(lp, rb); }
    return;
  }
  if (T.stage === 'pitch' && h === te && arrived(lp)) {
    swapPasser(lp, te, 'TE');
    const s = T.s;
    qb.role = 'route';
    qb.route = [{ x: 1.5, y: -s * 7 }, { x: 4, y: -s * 10 }, { x: Math.min(12, lp.goalX + 3), y: -s * 11 }];
    qb.route.from = { x: qb.x, y: qb.y };
    qb.routeName = 'leak'; qb.wp = 0;
    lp.eligible = RECEIVERS.filter((k) => O[k]?.role === 'route');
    lp.readAt = lp.t + 0.6;
    lp.dropX = te.x;
    // Whoever had the tight end in man and kept his eyes picks up the quarterback, a beat late.
    for (const q of Object.values(lp.def)) if (q.man === te) { if (T.fooled.has(q)) { q.man = null; q.role = 'cover'; } else { q.man = qb; q.react = 0.3; } }
    T.stage = 'pass'; T.done = true; T.holder = null; T.passer = te; T.setAt = lp.readAt + 0.2; T.fakeUntil = T.setAt;
    // The whole play is built to get the quarterback open: he is the first look.
    T.primary = qb; T.lookUntil = lp.readAt + 0.7;
  }
}

function reverse(lp, T, h) {
  const O = lp.off, rb = O.RB, wr = T.man;
  if (!rb || !wr) { T.done = true; return; }
  if (T.stage === 'pre') {
    if (lp.carrierSet && lp.carrier === rb) { T.stage = 'fake'; T.at = lp.t; T.holder = rb; }
    else if (lp.carrierSet || lp.t > 2.5) { T.done = true; if (wr.role === 'trick') wr.role = 'escort'; }
    return;
  }
  if (T.stage === 'fake') {
    if (lp.carrier !== rb || lp.tackle) { T.done = true; wr.role = 'escort'; return; }
    if (lp.t - T.at > 0.15 && dist(rb, wr) < rb.r + wr.r + 1) {
      // The exchange: a carrier to a carrier, so the defense reads it like any handoff.
      setCarrier(lp, wr);
      lp.ball.xfer = { from: rb, to: wr, t0: lp.t, T: 0.2, pitch: false };
      event(lp, 'handoff', '', wr, rb);
      lp.holeY = T.holeY;
      lp.runSide = -T.s;
      lp.lm = landmarks(lp, -T.s);
      lp.cut = null;
      const s = -T.s;
      wr.track = [{ x: Math.min(wr.x + 0.8, -2.8), y: wr.y + s * 3 }, { x: -1.8, y: s * 6.5 }, { x: 0.6, y: T.holeY }, { x: 6.5, y: T.holeY }];
      wr.wp = 0; wr.designed = true;
      rb.role = 'escort';
      // The quarterback, the fake done, turns and leads the reverse; the line picks up whoever
      // is nearest, and everyone who bit is running the wrong way.
      if (O.QB && O.QB !== wr) O.QB.role = 'escort';
      for (const k of ['LT', 'LG', 'C', 'RG', 'RT', 'TE']) if (O[k] && O[k].role === 'runblock' && !O[k].eng) { O[k].assign = null; O[k].pull = null; }
      for (const q of T.fooled) if (!q.eng) q.react = (q.react ?? 0) + 0.35;
      T.stage = 'done'; T.done = true; T.head = true; T.holder = null; T.fakeUntil = lp.t + 0.2;
    } else if (lp.t - T.at > 1.7) { T.done = true; wr.role = 'escort'; }
  }
}

// The designed throw: an AI passer whose primary man (the quarterback on the Philly Special) comes
// open in time throws it to him, before going through the rest of the reads.
export function trickRead(lp) {
  const T = lp.trick, qb = lp.off.QB, r = T?.primary;
  if (!r || lp.thrown || lp.windup || lp.ball.holder !== qb || lp.t < lp.readAt || lp.t > T.lookUntil) return;
  if ((lp.user === lp.o || lp.p2?.user === lp.o) && !lp.autoQB) return;
  if (r.role === 'route' && r.openState === 'OPEN') { T.primary = null; startThrow(lp, r, false, { type: 'touch' }); }
}

// ---------- what the players in the trick do ----------
// Movement for anyone the trick is steering this step (role 'trick', the quarterback before he
// throws, the ball holder in the fake). Returns true when it set his want.
export function trickWant(lp, p) {
  const T = lp.trick;
  if (!T) return false;
  const O = lp.off, s = T.s ?? 1;
  switch (T.kind) {
    case 'flea':
      if (p === O.RB) {
        if (T.stage === 'pre') return seek(p, T.mesh, 0.75, 0.3), true;
        // With the ball: press the line, then stop and turn back to throw it to him.
        if (T.stage === 'fake') return seek(p, T.press, lp.t - T.at > 0.5 ? 0.35 : 0.8, 0.6), true;
        return false;
      }
      if (p === O.QB && !T.done) {
        // Open to the back, hand it off, then drift back to his launch point for the pitch.
        if (T.stage === 'pre') return seek(p, { x: T.mesh.x + 0.5, y: T.mesh.y * 0.4 }, 0.7, 0.3), true;
        return seek(p, { x: -8, y: -s * 0.4 }, 0.7, 0.6), true;
      }
      return false;
    case 'hbpass':
      if (p === O.RB && T.stage === 'pre') return seek(p, { x: -5, y: s * 4.8 }, 1, 0.2), true;
      if (p === O.RB && T.stage === 'toss') return seek(p, { x: -4.6, y: s * 9 }, 0.9, 0.2), true;
      if (p === O.QB && !T.done) return seek(p, { x: p.home.x - 0.6, y: s * 0.9 }, 0.5), true;
      // The back as the passer: on the run to the edge, then he sets his feet.
      if (p === T.passer && O.QB === p && !lp.thrown) {
        if (lp.t < T.setAt) return seek(p, { x: -4, y: clamp(p.y + s * 3, -14, 14) }, 0.8, 0.2), true;
        return seek(p, { x: p.x - 0.3, y: p.y }, 0.25, 0.5), true;
      }
      return false;
    case 'philly':
      if (T.stage === 'pre' || T.stage === 'run' || T.stage === 'pitch') {
        // The back runs away from the tight end with the snap; the tight end comes underneath to
        // meet him; the quarterback wanders toward the line as if the play were not his.
        if (p === O.RB) return seek(p, { x: -5.3, y: s * 3 }, 0.5, 0.4), true;
        if (p === O.TE) {
          const rb = O.RB;
          // Off the line, then flat across, a step in front of the back, for the pitch.
          const to = T.stage === 'pitch' ? { x: -6.2, y: -s * 2.5 } : lp.t < 0.35 ? { x: p.home.x - 1.5, y: p.home.y * 0.8 } : { x: rb.x + 0.9, y: rb.y - s * 0.6 };
          return seek(p, to, 0.9, 0.2), true;
        }
        // Nobody's assignment: he drifts out toward the flat like a man out of the play.
        if (p === O.QB) return seek(p, { x: -1.6, y: -s * 4.5 }, lp.t < 0.5 ? 0.3 : 0.55, 0.5), true;
      }
      if (p === T.passer && O.QB === p && !lp.thrown) {
        if (lp.t < T.setAt) return seek(p, { x: -6.4, y: clamp(p.y - s * 2, -10, 10) }, 0.7, 0.3), true;
        return seek(p, { x: p.x, y: p.y }, 0.2, 0.5), true;
      }
      return false;
    case 'reverse': {
      const rb = O.RB, wr = T.man;
      if (p === wr && T.stage !== 'done') {
        // Before the handoff he drifts back behind the line, then comes for the back.
        // He comes flat behind the line toward the back, at speed, to take it going the other way.
        if (T.stage === 'pre') return seek(p, { x: -4.4, y: T.s * 3 }, 0.8, 0.4), true;
        return seek(p, { x: rb.x - 0.4, y: rb.y - T.s * 0.4 }, 1, 0.05), true;
      }
      // The back with the ball slows a touch to meet him, toward the fake side.
      if (p === rb && T.stage === 'fake' && lp.carrier === rb) return seek(p, { x: -3.8, y: T.s * 5 }, 0.7, 0.3), true;
      return false;
    }
  }
  return false;
}

// Is the fake still on: the ball has not declared itself yet (or just now did)?
export function selling(lp) {
  const T = lp.trick;
  return !!T && !T.busted && (!T.done || (T.fakeUntil != null && lp.t < T.fakeUntil));
}
// The ball in the hands of the trick's man (not a carrier, not the passer): the rush chases it.
export function trickBall(lp) {
  const T = lp.trick;
  if (!T || T.done || lp.carrierSet) return null;
  const h = lp.ball.state === 'held' ? lp.ball.holder : null;
  return h && h.side === 'off' ? h : null;
}

// Who a rusher goes after while the trick is on: a man who bit chases the ball; one who did
// not keeps rushing the passer (on the Philly Special nobody near the ball is a passer yet, so
// everyone goes for it).
export function trickRushTarget(lp, p) {
  const h = trickBall(lp);
  if (!h) return null;
  return lp.trick.kind === 'philly' || lp.trick.fooled.has(p) || h === lp.off.QB ? h : lp.off.QB;
}

// Coverage while the fake is on: a defender who bit comes up on the run (or the wrong man); a
// deep man who bit sits flat-footed. Returns true when it set his want.
export function trickCover(lp, p) {
  const T = lp.trick;
  if (T && !lp.carrierSet && p.zone?.x >= 15 && !T.fooled.has(p)) return overTop(lp, p);
  if (!T || !selling(lp) || !T.fooled.has(p) || lp.carrierSet) return false;
  const h = trickBall(lp) ?? lp.off.QB;
  if (!h) return false;
  // Deep men: a beat flat-footed with their eyes in the backfield, then they find their man.
  if ((p.zone && p.zone.x >= 15) || (p.slot === 'FS' && !p.man)) {
    p.biteUntil ??= lp.t + 0.45 + (100 - p.a.awr) * 0.006;
    if (lp.t > p.biteUntil) return false;
    coast(p, DT, 4); p.want = { vx: p.vx * 0.5, vy: p.vy * 0.5 };
    return true;
  }
  // A corner in man peeks into the backfield for a beat, then turns and runs (a sweep, though,
  // is his to set the edge on: on the halfback pass he comes up for it).
  if (p.man && ['CB1', 'CB2'].includes(p.slot) && T.kind !== 'hbpass') {
    p.biteUntil ??= lp.t + 0.25 + (100 - p.a.awr) * 0.004;
    if (lp.t > p.biteUntil) return false;
    coast(p, DT, 5); p.want = { vx: p.vx * 0.4, vy: p.vy * 0.4 };
    return true;
  }
  // Everyone else triggers downhill toward the ball, never through the line.
  return seek(p, { x: Math.max(1.2, h.x + 3), y: h.y * 0.8 + p.y * 0.2 }, 0.8, 0.5), true;
}
// A deep man in a zone who kept his eyes. The ball going back and forth behind the line is nothing
// to him: he gives ground and stays over the top of the deepest man on his part of the field until
// it is thrown. (On an ordinary pass he comes up to meet a receiver at the depth of his zone; do
// that through the extra second a trick takes, and a man running straight at him is by him before
// the ball is back in the passer's hands, whatever the call was.)
function overTop(lp, p) {
  const z = p.zone;
  let deep = null;
  for (const k of RECEIVERS) {
    const r = lp.off[k];
    if (r?.role === 'route' && Math.abs(r.y - z.y) < z.r + 1 && (!deep || r.x > deep.x)) deep = r;
  }
  if (!deep || deep.x < 1) return false;
  const s = perceive(lp, deep, p.readT ??= readDelay(lp, p));
  p.zoneMan = deep;
  seek(p, { x: Math.max(z.x - 1, s.x + s.vx * 0.3 + 4), y: s.y * 0.7 + z.y * 0.3 }, 1, 0.8);
  noPush(p, deep);
  return true;
}
// Reverse: the backside defenders who did not bite stay home for it.
export function trickPursue(lp, p) {
  const T = lp.trick;
  if (!T || T.kind !== 'reverse' || T.stage !== 'fake' || T.fooled.has(p)) return false;
  if (p.home.y * T.s > -2) return false;
  return seek(p, { x: Math.max(1, Math.min(p.x, p.home.x)), y: p.home.y }, 0.5, 0.6), true;
}

// ---------- the zone RPO ----------
// At the mesh the quarterback reads the overhang defender, the man between the box and the
// slot: if he plays the run (or the box is loaded), throw the bubble behind him; if he widens
// to the slot, give it. A sharp quarterback reads it right more often. Returns true when he pulls
// it and throws.
export function rpoRead(lp) {
  const O = lp.off, qb = O.QB, wr = O.WR3;
  if (!qb || !wr || wr.role !== 'route') return false;
  const D = Object.values(lp.def);
  const box = D.filter((q) => q.x < 7.5 && Math.abs(q.y) < 8).length;
  const apex = { x: 4, y: wr.home.y * 0.55 };
  const ov = D.filter((q) => !DLINE.includes(q.slot)).sort((a, b) => dist(a, apex) - dist(b, apex))[0];
  // Playing the run: inside the slot by a few yards and not bailing out to him.
  const inside = ov && Math.abs(ov.y) < Math.abs(wr.y) - 3.5 && ov.vy * sgn(wr.y) < 1.5;
  const loaded = box >= 7 || !!inside;
  const right = chance(lp.g, clamp(0.72 + (qb.a.awr - 70) * 0.006, 0.55, 0.93));
  const pull = right ? loaded : !loaded;
  lp.rpo = { read: ov ?? null, loaded, pull };
  if (!pull) return false;
  // Pull it and throw: the run is now a quick pass behind the line.
  lp.kind = 'pass';
  lp.depth = 'screen';
  qb.role = 'qb';
  lp.qbState = 'read';
  lp.readAt = lp.t;
  lp.dropX = qb.x;
  lp.eligible = ['WR3'];
  lp.reads = null;
  lp.autoQB = true;
  if (O.RB) { O.RB.role = 'fake'; O.RB.carrier = false; }
  event(lp, 'keep', '', qb, ov ?? null);
  startThrow(lp, wr, false, { type: 'bullet' });
  return true;
}
