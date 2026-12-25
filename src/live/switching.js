// Switching players without the ball: who the switch button hands you.
//
//   - The switch button during the play: the defender (or kick cover man) best placed to make
//     the play, not just the nearest one. Each is timed to where the ball is going (the spot a
//     pass or a kick comes down, or a moment ahead of the carrier) at his own top speed, with a
//     penalty for a man locked in a block or on the ground. Pressed again within a second, it
//     steps to the next best, and so on round the list, so a second tap never hands back the
//     man you just left.
//   - A direction (the gamepad's right stick, flicked): the nearest of your men that way from
//     the one you have, on screen, before the snap or during the play.
//   - Before the snap the switch button steps through the defense in order (switchCycle);
//     with Shift (LB on a pad) it steps back.
// Pure functions of the live play, so the node tests run them without a browser.
import { dist } from './core.js';

// Seconds a tap of the switch button counts as "again" (step to the next best).
export const SWITCH_AGAIN = 1.0;

// The side your team plays without the ball: the defense, or the kicking team on a return.
// null when your team has the ball (nobody to switch to).
function chasingSide(lp) {
  if (lp.user == null) return null;
  if (lp.carrierSet && lp.carrier) return lp.carrier.ti === lp.user ? null : lp.carrier.side === 'off' ? 'def' : 'off';
  if (lp.kick) return lp.user === lp.o ? 'off' : null;
  return lp.user === lp.d ? 'def' : null;
}

// Where the play is heading: the spot a throw or a kick comes down, else just ahead of the
// carrier, else the ball.
export function playTarget(lp) {
  if (lp.thrown && lp.ball.state === 'air') return { x: lp.thrown.tx, y: lp.thrown.ty };
  if (lp.kick?.F && lp.ball.state === 'air') return { x: lp.kick.F.tx, y: lp.kick.F.ty };
  const c = lp.carrierSet ? lp.carrier : null;
  if (c) return { x: c.x + (c.vx ?? 0) * 0.6, y: c.y + (c.vy ?? 0) * 0.6 };
  return { x: lp.ball.x, y: lp.ball.y };
}

// Your men who could make the play, best first, with the seconds each needs to get there.
export function switchRanking(lp) {
  const side = chasingSide(lp);
  if (!side) return [];
  const at = playTarget(lp);
  const out = [];
  for (const p of lp.players) {
    if (p.ti !== lp.user || p.side !== side) continue;
    const top = Math.max(4, p.top ?? 7);
    let t = dist(p, at) / top;
    if (p.eng) t += 0.6;
    if (p.downed) t += 1.5;
    if (p.stun > 0) t += p.stun;
    out.push({ p, t });
  }
  return out.sort((a, b) => a.t - b.t);
}

// The switch button during the play. Returns the man it hands you, or null.
export function switchBest(lp) {
  const list = switchRanking(lp);
  if (!list.length) return null;
  const mem = lp.switchMem;
  const again = mem && lp.t - mem.t < SWITCH_AGAIN && mem.order?.length;
  let pick;
  if (again) {
    // Next on the list the first tap made (the list itself is kept, so a man who drifts a
    // little closer does not make the taps bounce between two players).
    const order = mem.order.filter((p) => list.some((e) => e.p === p));
    const i = order.indexOf(lp.control);
    pick = order[(i + 1) % order.length] ?? null;
    lp.switchMem = { t: lp.t, order };
  } else {
    pick = list.find((e) => e.p !== lp.control)?.p ?? null;
    lp.switchMem = { t: lp.t, order: list.map((e) => e.p) };
  }
  return pick && pick !== lp.control ? pick : null;
}

// One of your men by name ('def:FS', the one you clicked on), if he is yours to take.
export function switchNamed(lp, name) {
  const side = chasingSide(lp);
  return (side && lp.players.find((p) => p !== lp.control && p.ti === lp.user && p.side === side && !p.downed && `${p.side}:${p.slot}` === name)) || null;
}

// The nearest of your men in a direction (dx, dy in the play frame: x downfield for the
// offense, y across) from the one you have: within 60 degrees of it, nearer and straighter
// first. Before the snap your men are the defense (on a kick, nobody: the returner is set).
export function switchToward(lp, dx, dy) {
  const c = lp.control;
  const m = Math.hypot(dx, dy);
  if (!c || m < 0.3) return null;
  const side = lp.phase === 'pre' ? (lp.user === lp.d && !lp.kick ? 'def' : null) : chasingSide(lp);
  if (!side) return null;
  const ux = dx / m, uy = dy / m;
  let best = null, bestScore = Infinity;
  for (const p of lp.players) {
    if (p === c || p.ti !== lp.user || p.side !== side) continue;
    const vx = p.x - c.x, vy = p.y - c.y, d = Math.hypot(vx, vy);
    if (d < 0.5) continue;
    const cos = (vx * ux + vy * uy) / d;
    if (cos < 0.5) continue;
    // Distance, stretched for men off the line of the flick.
    const score = d * (1 + (1 - cos) * 3);
    if (score < bestScore) { bestScore = score; best = p; }
  }
  return best;
}

// Before the snap: the switch button steps through the defense in a fixed order, front to
// back (dir -1 steps back).
const ORDER = ['MLB', 'OLB', 'SS', 'FS', 'CB1', 'CB2', 'CB3', 'LE', 'DE', 'DT1', 'DT2'];
export function switchCycle(lp, dir = 1) {
  const order = ORDER.map((k) => lp.def[k]).filter(Boolean);
  // Any defender the order does not name (a sixth defensive back) goes on the end.
  for (const p of lp.players) if (p.side === 'def' && p.ti === lp.d && !order.includes(p)) order.push(p);
  if (!order.length) return null;
  const i = order.indexOf(lp.control);
  return order[((i < 0 ? -1 : i) + dir + order.length) % order.length];
}
