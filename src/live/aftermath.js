// After the whistle. A play does not stop, it ends: the bodies in the tackle hit the turf and
// settle, the tackler gets up and gives the carrier a hand or stands over him, his teammates come
// over, the side that won the down shows it, the side that lost it hangs its head, and everyone
// else drifts back to his own side of the next line. On a touchdown the whole offense runs to the
// scorer and the beaten defenders walk off.
//
// All of it is simulation, stepped like the play itself, so a replay shows the same ending. None
// of it counts: the ball, the spot, the clock, the stats and the result were settled at the
// whistle, and nothing here touches them or draws from the game's random numbers. The small
// differences between players (how soon one turns, how fast he jogs) come from who he is.
//
// Each player gets a short script of stages (pull up, lie, get up, go somewhere, do something,
// walk back) and runs through it one step at a time. What he is feeling is p.mood (and p.moodT,
// how long he has been at it), which is all the renderer needs to pose him.
import { clamp } from '../engine.js';
import { halfLength } from '../body.js';
import { dist, DT, kin, len, sgn, SIDE, sticks, unengage } from './core.js';

// A steady number between 0 and 1 for a player, a play and a question about him.
function trait(lp, p, k) {
  const play = Math.round((lp.deadAt ?? 0) * 60) + (lp.spot | 0);
  let h = Math.imul((p.id | 0) * 37 + k * 101 + play * 13 + p.slot.charCodeAt(0) * 7 + (p.slot.charCodeAt(2) || 0) * 3 + (p.side === 'off' ? 11 : 5), 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
// How heavy a body moves, 0 (a Pikachu) to 1 (a Snorlax).
export const heft = (p) => clamp(Math.log(Math.max(1, p.kg) / 25) / Math.log(20), 0, 1);
// How long he takes to get to his feet; the man who just made a big play is up at once.
const riseTime = (p) => 0.6 + 0.45 * heft(p);
const popUp = (p) => 0.42 + 0.2 * heft(p);
const isDown = (p) => !!p.downed || (p.recover ?? 0) > 0;
const unit = (x, y, fx = 1, fy = 0) => { const l = len(x, y); return l > 1e-6 ? [x / l, y / l] : [fx, fy]; };
const turned = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

// ---------- how a tackled pair lands ----------
// Decided at contact, from the hit and the momentum of the two, so both can be seen on the turf:
// the carrier is put on his back when he is stopped square, or goes down face first the way he was
// running; the tackler comes down after him with his chest across the carrier's legs, at an angle
// to him instead of along the same line. A tackler a big runner goes straight through is the one
// who ends up on his back. p.lie is the way the head points, whether he is face up, and how flat
// he lies; T.gap is how far apart the middles of the two bodies end up.
export function layOut(T) {
  const { c, q } = T, [ux, uy] = unit(c.x - q.x, c.y - q.y);
  const v = len(T.vx, T.vy), cv = len(c.vx, c.vy);
  const [cx, cy] = cv > 0.8 ? [c.vx / cv, c.vy / cv] : [c.fx, c.fy];
  const square = ux * cx + uy * cy < -0.35, drive = T.vx * ux + T.vy * uy;
  // Which side of the carrier the tackler comes down on: the way the pair is already sliding.
  const side = sgn(ux * T.vy - uy * T.vx || (c.y > 0 ? -1 : 1));
  if (square && drive < -1.2 && c.kg > q.kg * 1.15) {
    // Run over: the carrier falls forward across the man who got under him.
    const [dx, dy] = unit(T.vx, T.vy, cx, cy), [bx, by] = turned(dx, dy, side * 0.45);
    c.lie = { x: dx, y: dy, up: false, a: 1.32 };
    q.lie = { x: bx, y: by, up: true, a: 1.5 };
  } else {
    const back = square && (T.big || drive > -0.6);
    const [dx, dy] = back ? turned(ux, uy, side * 0.3) : unit(T.vx * 0.9 + ux * v * 0.35 + cx * 0.4, T.vy * 0.9 + uy * v * 0.35 + cy * 0.4, cx, cy);
    c.lie = { x: dx, y: dy, up: back, a: 1.5 };
    // The tackler: along the hit, turned off the carrier's line when the two would lie in a row.
    const along = ux * dx + uy * dy, off = Math.abs(along) > 0.6 ? 0.62 : 0.2;
    const [bx, by] = turned(ux, uy, -side * off * sgn(along));
    q.lie = { x: bx, y: by, up: false, a: T.dove ? 1.46 : 1.34 };
  }
  // Half of each body along the line between them, less what the wrap overlaps.
  const reach = (p) => { const k = Math.abs(p.lie.x * ux + p.lie.y * uy); return k * Math.max(p.h * 0.46, halfLength(p.id) * 0.85) + (1 - k) * p.r; };
  T.gap = Math.max((c.r + q.r) * 0.95, (reach(c) + reach(q)) * 0.8);
}

// ---------- a ball on the turf ----------
// Whoever comes up with it goes down on top of it, and the nearest of the others, from both sides,
// dive in after him. Only the bodies: who has it was settled by the scramble.
export function pileOn(lp, who, b) {
  const onto = (p, short) => {
    const [x, y] = unit(b.x - p.x, b.y - p.y, p.fx, p.fy), v = Math.min(6.5, Math.max(0, dist(p, b) - short) * 5.5);
    p.vx = p.vx * 0.2 + x * v; p.vy = p.vy * 0.2 + y * v; p.lie = { x, y, up: false, a: 1.42 }; p.downed = false; p.fallU = 0.36;
  };
  const near = lp.players.filter((p) => p !== who && !p.eng && !(p.stun > 0) && !isDown(p) && p.fallU == null && p.jump == null && dist(p, b) < p.r + 2.4).sort((p, q) => dist(p, b) - dist(q, b)).slice(0, 3);
  onto(who, 0.15);
  for (const p of near) onto(p, who.r + p.r * 0.7);
}

// ---------- where the lens is ----------
// Which way round a pile the picture is taken once the man is down: from behind the side it is
// watched from, swung to where the fewest bodies stand between the lens and him, and of two as
// clear the one that puts the nearer stands behind him. Chosen at the hit, and once more at the
// whistle when everyone has arrived (was: the first choice, only given up for a clearly better
// one). It is chosen here and not by the camera (Stage.orbitFor in field3d.js, which follows it), so
// that whoever is in the way can step out of the picture. yaw: the swing, x and y: the way from
// him to the lens.
const VIEW_R = 10.5; // how far off the lens stands from a pile (SHOT_MIN in camera3d.js)
export function pileView(lp, at, was = null) {
  const dir = lp.o === 0 ? 1 : -1, K = lp.kick, s = lp.user != null && !lp.p2 && lp.user === lp.d && !(K && !K.ko && !K.punt) ? -1 : 1;
  let best = null, bc = Infinity;
  // (Whoever brought him down belongs in the picture too, not behind him.)
  const T = lp.tackle, by = T && (at === T.c || at === T.q) ? (at === T.c ? T.q : T.c) : null;
  for (const yaw of [0.45, -0.45, 0.8, -0.8, 1.15, -1.15, 1.5, -1.5]) {
    const x = -s * Math.cos(yaw), y = -dir * Math.sin(yaw);
    let cost = Math.abs(yaw) * 0.6 - 0.6 * Math.sign(yaw) * clamp((at.y * dir) / 10, -1, 1) - (was === yaw ? 1 : 0);
    if (by) { const ox = by.x - at.x, oy = by.y - at.y; if (ox * x + oy * y < -0.3 && Math.abs(ox * y - oy * x) < Math.max(0.5, at.r * 0.8)) cost += 1.8; }
    for (const p of lp.players) {
      const ox = p.x - at.x, oy = p.y - at.y, along = ox * x + oy * y, lat = Math.abs(ox * y - oy * x), near = VIEW_R - along;
      // (Off the line between the two, but so near the lens that his back fills a corner of the picture.)
      if (p !== at && p !== by && near > 0.5 && near < 7 && lat - p.r < near * 0.72) cost += Math.min(1.8, (2.6 * p.h * p.r) / (near * near));
      if (along < 0.6 || along > 13 || lat > p.r + 0.5) continue;
      cost += p.h / (1 + along * 0.12);
    }
    if (cost < bc) { bc = cost; best = { yaw, x, y }; }
  }
  return best;
}

// ---------- the whistle ----------
// Once, on the step the play ends: who won the down, how much it meant, and everyone's script.
export function settle(lp) {
  if (lp.after) return;
  const end = lp.end ?? guess(lp), T = lp.tackle, K = lp.kick;
  // (A passer who is sacked is not a ball carrier: the man in the tackle is.)
  const c = end.how === 'recovered' ? lp.fumble?.by ?? lp.carrier : end.how === 'onside' ? K?.by ?? null : T && (end.how === 'tackle' || end.how === 'sack') ? T.c : lp.carrier ?? null;
  const at = end.how === 'incomplete' || end.how === 'flag' ? { x: 0, y: 0 } : { x: lp.spotX ?? c?.x ?? lp.ball.x, y: clamp(c?.y ?? lp.ball.y, -SIDE + 1, SIDE - 1) };
  const A = lp.after = { t: 0, how: end.how, at, c, q: T && (c === T.c || c === T.q) ? (c === T.c ? T.q : T.c) : null, hero: null, win: null, big: 0, star: null, mid: null, open: null, view: null };
  verdict(lp, A, end);
  // (Anyone but the man on the turf gives the lens its view of him, see play().)
  if (c && ['tackle', 'sack', 'slide', 'recovered', 'down'].includes(end.how)) { A.view = pileView(lp, c, T?.yaw ?? null); A.mid = c; A.open = A.view; }
  // The play lets go of everyone. A leap, a dive or a stumble under way finishes on its own (see
  // loose()), and a handoff that had not quite got there has.
  for (const p of lp.players) {
    if (p.eng) unengage(p);
    p.contact = null; p.want = null; p.aim = null; p.sprinting = false; p.mood = null; p.moodT = 0;
    p.post = { q: [], i: 0, e: 0, w: 0, half: halfLength(p.id), sp: null };
    // Gave himself up (a slide, a knee): he still has to get down there, so he is on his way and not
    // flat on the turf the frame the whistle goes.
    if (p.downed && !p.lie) { const [x, y] = len(p.vx, p.vy) > 0.5 ? unit(p.vx, p.vy) : [p.fx, p.fy], s = end.how === 'slide' && p === c ? -1 : 1; p.lie = { x: x * s, y: y * s, up: s < 0, a: s < 0 ? 1.15 : 1.42 }; p.downed = false; p.fallU = 0.36; }
  }
  if (lp.ball.xfer) lp.ball.xfer = null;
  if (end.how === 'flag') deadBall(lp, A);
  else if (end.how === 'td' && c) scoreScripts(lp, A);
  else scripts(lp, A);
  for (const p of lp.players) if (!p.post.q.length) p.post.q.push(back());
}

// A page watching an online game gets the bodies but not how the play ended: read it off what it has.
function guess(lp) {
  const T = lp.tackle, c = lp.carrier, last = lp.events.map((e) => e.kind).reverse().find((k) => ['tackle', 'sack', 'slide', 'incomplete', 'fg_good', 'fg_miss', 'touchback', 'downed', 'fair'].includes(k));
  if (c && lp.carrierSet && (c.side === 'off' ? c.x >= lp.goalX : c.x <= lp.ownGoalX)) return { how: 'td' };
  if (T && last === 'sack') return { how: 'sack', tackler: T.q };
  if (T) { T.c.downed = T.q.downed = true; return { how: 'tackle', tackler: T.q }; }
  return { how: last ?? 'down' };
}

// Who won the down, and by how much (0 to 1). A sack, a takeaway, a stop on third down and a
// touchdown are worth a show; four yards on first down is not.
function verdict(lp, A, end) {
  const r = lp.result ?? {}, K = lp.kick, T = lp.tackle, set = (win, big, hero = null) => { A.win = win; A.big = big; A.hero = hero; };
  switch (end.how) {
    case 'td': set(A.c?.side ?? 'off', 1, A.c); return;
    case 'flag': return;
    case 'fg_good': set('off', 0.8, lp.kicker); return;
    case 'fg_miss': set('def', 0.65); return;
    case 'blocked': set('def', 0.9, K?.blocker ?? null); return;
    case 'onside': set(K?.rec === 'off' ? 'off' : 'def', K?.rec === 'off' ? 0.95 : 0.4, K?.by ?? null); return;
    case 'sack': set('def', 0.9, end.tackler ?? T?.q ?? null); return;
    case 'incomplete': set('def', (lp.g.down ?? 1) >= 3 ? 0.6 : end.by ? 0.4 : 0.2, end.by ?? null); return;
    default: break;
  }
  if (r.turnover) { set('def', 1, lp.fumble?.by ?? A.c); return; }
  if (K) { if (end.how === 'tackle' && T) set(T.q.side, 0.35, T.q); return; }
  const yards = r.yards ?? Math.round(A.at.x), down = lp.g.down ?? 1, by = end.tackler ?? null;
  if (yards >= sticks(lp)) set('off', yards >= 20 ? 0.75 : down >= 3 ? 0.65 : 0.35, A.c);
  else if (down >= 3) set('def', 0.7, by);
  else if (yards < 0) set('def', 0.6, by);
  else if (T?.big) set('def', 0.45, by);
}

// ---------- the scripts ----------
const coast = (T = 0.5) => ({ k: 'coast', T });
const lie = (T) => ({ k: 'lie', T });
const rise = (T) => ({ k: 'rise', T });
// Facing the lens, for the man the staged shot is on.
const LENS = { lens: true };
// Stand and do something (a mood), facing a player or a spot. until: a player to see to his feet.
const act = (mood, T, at = null, until = null) => ({ k: 'act', mood, T, at, until });
// Go to a spot, or to one beside a player (ref, with x and y as the offset).
const go = (to, pace, T, o = {}) => ({ k: 'go', to, pace, T, ...o });
const back = (mood = null) => ({ k: 'back', mood });

// The nearest free teammates of `who`, closest first. (A man standing between him and the lens, or a
// very wide one, only when nobody else is about as near.)
function mates(lp, who, side, n, max, taken) {
  const A = lp.after, cost = new Map();
  for (const p of lp.players) {
    const d = p === who || p.side !== side || isDown(p) || falling(p) || taken.has(p) ? max : dist(p, who);
    if (d >= max) continue;
    const [along, lat] = A.open && A.mid === who ? seen(A, p) : [0, 0];
    cost.set(p, d + p.r * 1.5 + (along > 0.7 && Math.abs(lat) < p.r + 1.2 ? 4 : 0));
  }
  return [...cost.keys()].sort((a, b) => cost.get(a) - cost.get(b)).slice(0, n);
}

// Where beside a lying man a teammate stands to give him a hand: level with his chest, on the side
// he is coming from, or the far one when the near one is between him and the lens.
function beside(lp, c, p) {
  const L = c.lie ?? { x: c.fx, y: c.fy }, lat = -(p.x - c.x) * L.y + (p.y - c.y) * L.x, k = c.r + p.r + 0.4, V = lp.after.open, toward = V ? L.x * V.y - L.y * V.x : 0;
  const s = Math.abs(toward) > 0.35 ? (toward > 0 ? -1 : 1) : lat < 0 ? -1 : 1;
  return { ref: c, x: -L.y * s * k + L.x * c.h * 0.14, y: L.x * s * k + L.y * c.h * 0.14 };
}

function scripts(lp, A) {
  const { c, q, hero } = A, taken = new Set(), lose = A.win ? (A.win === 'off' ? 'def' : 'off') : null;
  // A sack or a takeaway gets a low shot of the man who made it, too: the rest leave him the room.
  if (hero && (A.how === 'sack' || lp.result?.turnover) && hero.side === 'def') { A.star = A.mid = hero; A.open = toLens(lp, hero, 1); }
  const put = (p, ...s) => { p.post.q.push(...s); taken.add(p); };
  // A field goal belongs to the kicker, in or out: once the ball is past the posts the lens is on him.
  if (/^fg_/.test(A.how) && lp.kicker && !isDown(lp.kicker)) {
    const k = A.star = A.mid = lp.kicker, good = A.how === 'fg_good'; A.open = toLens(lp, k, 1);
    put(k, coast(0.35), act(good ? 'joy' : 'slump', 2.6, LENS), back(good ? 'glad' : 'sad'));
  }
  const fell = c && (c.downed || falling(c));
  if (fell) {
    // The tackler first. After a clean, hard or big one he lets it be known; otherwise he gives the
    // man he put down a hand, or leaves him to his own team.
    if (q && (q.downed || falling(q))) {
      const proud = hero === q && A.big >= 0.45, kind = trait(lp, q, 5) < 0.65;
      const up = rise(riseTime(q));
      if (proud && A.big >= 0.6) put(q, lie(0.06 + 0.1 * heft(q)), rise(popUp(q)), act(trait(lp, q, 9) < 0.6 ? 'roar' : 'flex', 1.2, A.star === q ? LENS : c), act('cheer', 1), back('glad'));
      else if (proud) put(q, lie(0.25 + 0.15 * heft(q)), up, act('flex', 1, c), back('glad'));
      else if (hero && hero.side !== q.side && A.big >= 0.6) put(q, lie(0.55 + 0.3 * trait(lp, q, 2)), up, act('slump', 1.1), back('sad'));
      else put(q, lie(0.32 + 0.25 * heft(q)), up, ...(kind ? [act('help', 2, c, c)] : [act(null, 0.35, c)]), back());
    }
    // The carrier, once he has had a moment (and a hand, if one is on its way).
    // (Coming away with the ball he is up at once, holding it up for everyone to see.)
    const glad = hero === c, sad = lose === c.side && A.big >= 0.45, took = glad && A.big >= 0.9;
    put(c, lie(took ? 0.18 : 0.62 + 0.35 * heft(c) + (A.how === 'slide' ? -0.25 : A.how === 'sack' || lp.tackle?.big ? 0.35 : 0)), rise(took ? popUp(c) : riseTime(c)),
      ...(took ? [act('joy', 2.2, A.star === c ? LENS : null)] : glad ? [act(A.big > 0.3 && !lp.kick ? 'point' : 'flex', 0.9)] : sad ? [act('slump', 1.1)] : []), back(sad ? 'sad' : glad ? 'glad' : null));
    // One or two teammates come over to him.
    mates(lp, c, c.side, A.big >= 0.9 && glad ? 0 : 1 + (trait(lp, c, 6) < 0.6 ? 1 : 0), 13, taken).forEach((p) => {
      put(p, coast(0.2), go(beside(lp, c, p), 3.4, 1.6), act('help', 1.5, c, c), act('clap', 0.35 + 0.3 * trait(lp, p, 7), c), back());
    });
  } else if (c && A.how !== 'incomplete' && !/^fg_|^flag$/.test(A.how)) {
    // He is still on his feet (out of bounds, ruled down at the end of the clock): he eases up,
    // and turns back toward the field.
    const glad = hero === c;
    put(c, coast(A.big >= 0.9 && glad ? 0.45 : 0.9), ...(glad ? [A.big >= 0.9 ? act('joy', 2.2, A.star === c ? LENS : null) : act('point', 1)] : []), back(glad ? 'glad' : null));
  }
  if (hero && !taken.has(hero)) {
    // The defender who broke up the pass, the kicker whose ball went through, the man who blocked it.
    if (A.how === 'incomplete') put(hero, coast(0.35), act(trait(lp, hero, 5) < 0.6 ? 'wag' : 'clap', 1.1, lp.thrown?.target ?? null), back('glad'));
    else put(hero, coast(0.35), act('cheer', 1.6), back('glad'));
  }
  if (A.how === 'incomplete') {
    // The passer watches it fall and drops his head; so does the man it was meant for.
    const qb = lp.off.QB, r = lp.thrown?.target;
    if (qb && !taken.has(qb)) put(qb, coast(0.3), act('slump', 1 + 0.4 * trait(lp, qb, 3), lp.ball), back());
    if (r && !taken.has(r)) put(r, ...(isDown(r) ? [lie(0.4), rise(riseTime(r))] : [coast(0.45)]), act(trait(lp, r, 4) < 0.5 ? 'slump' : 'clap', 0.7, lp.ball), back());
  }
  // The winners get to the man who did it.
  if (hero && A.big >= 0.35) mates(lp, hero, hero.side, A.big >= 0.85 ? 4 : A.big >= 0.6 ? 2 : 1, A.big >= 0.85 ? 18 : 11, taken).forEach((p, i) => {
    put(p, coast(0.15), { k: 'join', who: hero, pace: A.big >= 0.85 ? 6 : 4.4, T: 2, bump: i === 0 && A.big >= 0.6 }, act(i % 2 ? 'clap' : 'cheer', 0.9 + 0.5 * trait(lp, p, 7), hero), back('glad'));
  });
  // Everyone else: a moment to pull up, a look at the pile or a feeling about it, then the walk back.
  for (const p of lp.players) {
    if (taken.has(p)) continue;
    const a = trait(lp, p, 1), b = trait(lp, p, 2), d = trait(lp, p, 3), far = dist(p, A.at) > 16;
    const s = isDown(p) || falling(p) ? [lie(0.35 + 0.4 * a), rise(riseTime(p))] : [coast(0.35 + 0.45 * a)];
    if (p.side === A.win && b < A.big + 0.05) s.push(act(d < 0.4 ? 'clap' : d < 0.8 ? 'pump' : 'cheer', 0.5 + 0.6 * a, hero));
    else if (p.side === lose && b < A.big) s.push(act('slump', 0.6 + 0.9 * a));
    else if (!far && b < 0.55) s.push(act(null, 0.15 + 0.7 * d, A.at));
    p.post.q.push(...s, back(p.side === lose && A.big > 0.6 ? 'sad' : null));
  }
}

// A flag before the snap: nobody goes anywhere. The man it is on drops his head, the rest relax.
function deadBall(lp) {
  const f = lp.fouls?.[lp.fouls.length - 1], who = f ? lp.players.find((p) => p.id === f.player && p.ti === f.team) : null;
  for (const p of lp.players) p.post.q.push(coast(0.3), p === who ? act('slump', 2.5) : act(null, 9, trait(lp, p, 1) < 0.4 ? who : null), back());
}

// ---------- a touchdown ----------
// The scorer runs out of his momentum (or gets up from the dive that got him there) and
// celebrates. His whole team comes to him and makes a loose ring, two deep, that stays open on the
// side the camera is on. The defenders near him leave by the sides with their heads down.
function scoreScripts(lp, A) {
  const c = A.star = A.mid = A.c, q = A.q;
  A.open = toLens(lp, c, 0);
  c.post.q.push(...(c.downed || falling(c) ? [lie(0.12), rise(0.55)] : [coast(0.75)]), act('joy', 99, LENS));
  for (const p of lp.players) {
    if (p === c) continue;
    if (p.side === c.side) { p.post.q.push(...(isDown(p) || falling(p) ? [lie(0.3), rise(riseTime(p))] : []), { k: 'ring', at: null }); continue; }
    const a = trait(lp, p, 1), b = trait(lp, p, 2);
    const s = p.post.q;
    if (p === q || isDown(p) || falling(p)) s.push(lie(0.35 + 0.3 * a), rise(riseTime(p)));
    s.push({ k: 'clear', T: 4 }, act('slump', 0.7 + 1.1 * b), back('sad'));
  }
}
// The lens after a touchdown stands low in front of the scorer, on the line from the nearest corner
// of the stands through him, or a little round from it when bodies are in the way (Stage.heroShot
// in field3d.js; this is the same choice in the play's own coordinates). Returns the way from the
// scorer to the lens.
function toLens(lp, c, room) {
  const dir = lp.o === 0 ? 1 : -1, end = c.x > (lp.goalX + lp.ownGoalX) / 2 ? lp.goalX + 24 : lp.ownGoalX - 24;
  const a0 = Math.atan2((c.y * dir >= 0 ? 37 : -37) * dir - c.y, end - c.x);
  let best = a0, bc = Infinity;
  if (room) for (const off of [0, 0.35, -0.35, 0.75, -0.75, 1.15, -1.15]) {
    const hx = Math.cos(a0 + off), hy = Math.sin(a0 + off);
    let cost = Math.abs(off);
    for (const o of lp.players) {
      if (o === c) continue;
      const ox = o.x - c.x, oy = o.y - c.y, along = -(ox * hx + oy * hy), across = Math.abs(ox * hy - oy * hx);
      if (along > 0.3 && along < 8 && across < o.r + 0.7) cost += 1.4;
    }
    // (The lens drifts on round him the way it leaned.)
    if (cost < bc) { bc = cost; best = a0 + off + (off >= 0 ? 0.12 : -0.12); }
  }
  return { x: -Math.cos(best), y: -Math.sin(best) };
}
// Where a body is for that lens: how far toward it from the scorer, and how far off the line
// between the two (to its left or right).
function seen(A, p) {
  const dx = p.x - A.mid.x, dy = p.y - A.mid.y;
  return [dx * A.open.x + dy * A.open.y, dy * A.open.x - dx * A.open.y];
}
// How far off that line a body has to be to stay out of the picture. In front of the scorer the
// picture narrows toward the lens; beside him and behind him everyone is welcome in it.
// (Over an ordinary pile the lens stands farther off and higher: there it is only the way between
// the two that has to be clear.)
const lensAt = (A) => (A.star ? 4.4 + 0.95 * A.star.h : 10);
const offFrame = (A, p, along) => { const R = lensAt(A); return along < 0.7 || along > R + 3 ? 0 : (A.star ? Math.max(1, (R - along) * 0.62) : Math.min(1.1, 0.35 + along * 0.2)) + p.r + 0.3; };

// Everyone's place in the ring, once the lens has chosen its side: the nearest in close, the rest
// behind them, in the order they already stand in round the scorer, so nobody has to cross.
const OPEN = 1.35, TURN = Math.PI * 2;
function takeRing(lp, A) {
  const c = A.c;
  A.open = toLens(lp, c, 1);
  const w0 = Math.atan2(A.open.y, A.open.x);
  const come = lp.players.filter((p) => p !== c && p.side === c.side).sort((a, b) => dist(a, c) - dist(b, c));
  const bearing = (p) => { const a = (Math.atan2(p.y - c.y, p.x - c.x) - w0) % TURN; return a < 0 ? a + TURN : a; };
  let inner = c.r * 1.3 + 0.35, i = 0, first = true;
  while (i < come.length) {
    // As many as fit side by side at this distance.
    const row = [], lo = OPEN + (first ? 0 : 0.12), hi = TURN - lo;
    let used = 0, deep = 0;
    while (i < come.length) {
      const p = come[i], out = Math.max(p.r * 1.3, p.post.half * 0.8), at = inner + out, w = 2 * Math.asin(Math.min(0.95, (p.r * 1.3 + 0.2) / at));
      if (row.length && used + w > hi - lo) break;
      row.push({ p, at, w, a: clamp(bearing(p), lo, hi) }); used += w; deep = Math.max(deep, out); i++;
    }
    row.sort((a, b) => bearing(a.p) - bearing(b.p));
    if (first) {
      // The men round him are spread evenly over what the lens leaves open.
      const gap = Math.max(0, hi - lo - used) / (row.length + 1);
      let a = lo;
      for (const o of row) { a += gap + o.w / 2; o.a = a; a += o.w / 2; }
    } else for (let k = 0; k < 30; k++) for (let j = 0; j < row.length; j++) {
      // The rest come in from where they are, and only make room for one another.
      const o = row[j], n = row[j + 1], m = o.w / 2;
      if (n) { const need = (o.w + n.w) / 2 - (n.a - o.a); if (need > 0) { o.a -= need / 2; n.a += need / 2; } }
      o.a = clamp(o.a, lo + m, hi - m);
    }
    for (const { p, at, a } of row) { const S = p.post.q.find((s) => s.k === 'ring'); if (S) S.at = { a: w0 + a, r: at + 0.15 * trait(lp, p, 4) }; }
    inner += deep * 2 + 0.3; first = false;
  }
}

// ---------- the end of the game ----------
// There is no next play to line up for. On a play set up only for this (finalScene in
// screens/live3d.js) the winners have the ground in front of the end zone with their name in it:
// `ti` is their side, `id` their man of the game (or whoever is nearest when he is not on the
// field). He has the ball, his team comes in to him from both sides as it would to a scorer, and
// the beaten side walks off with its heads down.
export function finale(lp, ti, id = null) {
  const team = lp.players.filter((p) => p.ti === ti), c = team.find((p) => p.id === id) ?? team.find((p) => p.slot === 'QB') ?? team[0];
  const dir = lp.o === 0 ? 1 : -1, los = lp.o === 0 ? lp.spot : 100 - lp.spot, end = ti === 0 ? -1 : 1;
  const at = (p, x, z) => { p.x = (x - los) * dir; p.y = clamp(z * dir, -SIDE - 1.4, SIDE + 1.4); };
  Object.assign(lp, { phase: 'dead', t: 0, deadAt: 0, tDead: 0, events: [], control: null, carrier: c, carrierSet: true, tackle: null, thrown: null, end: { how: 'td' },
    ball: { state: 'held', holder: c, x: 0, y: 0, z: 1.2 } });
  const X = 50 + end * 45, Z = 6;
  at(c, X, Z);
  lp.ball.x = c.x; lp.ball.y = c.y;
  lp.after = { t: 0, how: 'td', final: true, at: { x: c.x, y: c.y }, c, q: null, hero: c, win: c.side, big: 1, star: c, mid: c, open: null, view: null };
  const open = toLens(lp, c, 0), w0 = Math.atan2(open.y, open.x);
  let i = 0, j = 0;
  for (const p of lp.players) {
    Object.assign(p, { vx: 0, vy: 0, downed: false, recover: 0, fallU: null, lie: null, jump: null, dive: null, stun: 0, eng: null, contact: null, want: null, aim: null, sprinting: false, mood: null, moodT: 0 });
    p.post = { q: [], i: 0, e: 0, w: 0, half: halfLength(p.id), sp: null };
    if (p === c) { p.fx = open.x; p.fy = open.y; continue; }
    if (p.ti === ti) {
      // His teammates, on their way in from either side of him and from behind.
      const s = i % 2 ? 1 : -1, a = w0 + s * (1.15 + 0.3 * (i >> 1) + 0.15 * trait(lp, p, 1)), r = 7 + 1.5 * (i >> 1) + 2 * trait(lp, p, 2);
      p.x = c.x + Math.cos(a) * r; p.y = clamp(c.y + Math.sin(a) * r, -SIDE - 1, SIDE + 1); i++;
      [p.fx, p.fy] = unit(c.x - p.x, c.y - p.y); p.vx = p.fx * p.top * 0.6; p.vy = p.fy * p.top * 0.6;
    } else {
      at(p, X - end * (15 + 3.2 * j + 3 * trait(lp, p, 1)), -SIDE + 8 + ((j * 13) % 38) + 3 * trait(lp, p, 2)); j++;
      [p.fx, p.fy] = unit(p.x - c.x, p.y - c.y);
    }
  }
  scoreScripts(lp, lp.after);
}

// ---------- one step ----------
export function afterStep(lp) {
  settle(lp);
  const A = lp.after;
  A.t += DT;
  if (A.how === 'td' && A.c && !A.ring && A.t >= 0.55) { A.ring = true; takeRing(lp, A); }
  for (const p of lp.players) { p.moodT = (p.moodT ?? 0) + DT; loose(lp, p); p.post.sp = turf(p); }
  for (const p of lp.players) play(lp, A, p);
  apart(lp);
  for (const p of lp.players) {
    // Nobody wanders into the bench area.
    if (Math.abs(p.y) > SIDE + 2) { if (p.vy * p.y > 0) p.vy *= 0.5; p.y = clamp(p.y, -SIDE - 2.5, SIDE + 2.5); }
  }
}

// What the play left unfinished runs out by itself: a leap comes down, a dive slides to a stop, a
// spin or a stumble is done with, and a body on its way to the turf gets there.
const falling = (p) => !p.downed && p.fallU != null && p.fallU > 0.35;
function loose(lp, p) {
  if (p.jump != null) { p.jump += DT; if (p.jump >= p.jumpT) { p.jump = null; p.vx *= 0.5; p.vy *= 0.5; } }
  if (p.dive != null) { p.dive -= DT; if (p.dive < -0.6) p.dive = null; }
  for (const k of ['juke', 'truck', 'spin']) if (p[k] != null) p[k] = Math.max(-1, p[k] - DT);
  if (p.stun > 0) p.stun = Math.max(0, p.stun - DT);
  if (p.downed) p.flatT = (p.flatT ?? 0) + DT;
  if (p.fallU == null || p.fallU >= 1) return;
  if (p.downed || p.fallU > 0.35) {
    p.fallU = Math.min(1, p.fallU + DT / 0.42);
    if (p.fallU >= 1) { p.downed = true; p.flatT = 0; }
  } else { p.fallU -= DT * 3; if (p.fallU <= 0) { p.fallU = null; p.lie = null; } }
}

function feel(p, mood) { if (p.mood !== mood) { p.mood = mood; p.moodT = 0; } }

function play(lp, A, p) {
  const P = p.post;
  // In the air, stumbling or on his way down: that first.
  if (p.jump != null || p.stun > 0 || (falling(p) && !p.downed)) { const f = 1 - (falling(p) ? 3.2 : 1.6) * DT; p.vx *= f; p.vy *= f; p.x += p.vx * DT; p.y += p.vy * DT; return; }
  // Whoever ended up on the turf gets up before he does anything else.
  if (p.downed && P.q[P.i].k !== 'lie' && P.q[P.i].k !== 'rise') { P.q.splice(P.i, 0, lie(0.25 + 0.3 * trait(lp, p, 8)), rise(riseTime(p))); P.e = 0; }
  const S = P.q[P.i];
  P.e += DT;
  // In front of the lens, and nothing to do with the man it is on: out by the nearer side.
  if (A.mid && A.how !== 'td' && p !== A.mid && S.k !== 'lie' && S.k !== 'rise' && A.t < 2.4) {
    const [along, lat] = seen(A, p), need = offFrame(A, p, along);
    // (The man who made the tackle only steps aside; he belongs there.)
    if (Math.abs(lat) < need) { P.aside = Math.abs(lat) > 0.6 || !P.aside ? sgn(lat || trait(lp, p, 9) - 0.5) : P.aside; walk(lp, p, look(A, along * 0.97 - (A.star ? 0.2 : 0), P.aside * (need + (A.star ? 1 : 0.5))), p === A.q ? 2 : 5, 0.6, 0.95); return; }
  }
  const next = () => { P.i = Math.min(P.i + 1, P.q.length - 1); P.e = 0; };
  switch (S.k) {
    case 'lie': {
      // (Still rolling onto his front or his back, if he came down on a side.)
      still(p); feel(p, null);
      if (p.lie) turnTo(p, p.lie.up ? -p.lie.x : p.lie.x, p.lie.up ? -p.lie.y : p.lie.y);
      if (P.e >= S.T) next();
      return;
    }
    case 'rise': {
      if (P.e <= DT * 1.5) { p.downed = false; p.recover = 0.9; p.fallU = null; }
      still(p);
      p.recover = Math.max(0, p.recover - (0.9 * DT) / S.T);
      if (p.recover <= 0) { p.lie = null; p.flatT = null; next(); }
      return;
    }
    case 'coast': {
      // Out of the run: a light body pulls up in a couple of steps, a heavy one takes a few more, and
      // he bends his way round whoever is ahead only as fast as his feet can turn him.
      const sp = len(p.vx, p.vy), f = Math.max(0, 1 - (3.4 - 1.2 * heft(p)) * DT);
      const [vx, vy] = thread(lp, p, p.vx * f, p.vy * f), [rx, ry] = room(lp, p);
      kin(p, vx + rx, vy + ry, Math.max(sp, 1.8), DT);
      if (sp > 1) turnTo(p, p.vx, p.vy);
      if (P.e >= S.T || sp < 1.3) next();
      return;
    }
    case 'act': {
      feel(p, S.mood);
      // (The lens picks its side about now.)
      if (S.at?.lens && A.star === p && A.how !== 'td' && P.e <= DT * 1.5) A.open = toLens(lp, p, 1);
      const at = S.at?.lens ? { x: p.x + A.open.x, y: p.y + A.open.y } : S.at;
      stand(lp, p, at);
      if (S.until ? P.e >= S.T || (P.e > 0.25 && !isDown(S.until)) : P.e >= S.T) next();
      return;
    }
    case 'go': {
      const t = S.to.ref ? { x: S.to.ref.x + S.to.x, y: S.to.ref.y + S.to.y } : S.to;
      walk(lp, p, t, S.pace);
      if (P.e >= S.T || dist(p, t) < 0.4) next();
      return;
    }
    case 'join': {
      // To the man of the moment: up against him for a chest bump, or an arm's length off.
      const h = S.who, k = (h.r + p.r) * 1.25 + (S.bump ? 0.05 : 0.45), d = dist(p, h);
      const ready = !isDown(h) && !falling(h);
      let [ux, uy] = unit(p.x - h.x, p.y - h.y);
      // (With the lens on him, they come in from his sides, not between the two.)
      if (A.open && h === A.hero && ux * A.open.x + uy * A.open.y > 0.2) { const s = (S.s ??= sgn(uy * A.open.x - ux * A.open.y)); [ux, uy] = turned(A.open.x, A.open.y, s * 1.4); }
      walk(lp, p, { x: h.x + ux * (ready ? k : k + 0.8), y: h.y + uy * (ready ? k : k + 0.8) }, S.pace);
      if (d < k + 1.4) feel(p, 'cheer');
      if (ready && d < k + 0.3) {
        next();
        if (S.bump) { P.q.splice(P.i, 0, act('bump', 0.8, h)); h.post.q.splice(h.post.i, 0, act('bump', 0.8, p)); h.post.e = 0; }
      } else if (P.e >= S.T + (ready ? 0 : 1)) next();
      return;
    }
    case 'ring': return ringStep(lp, A, p, S);
    case 'clear': {
      // A beaten defender near the scorer leaves him to his own team: straight away from him, but
      // out of the picture first, by the side he is on, if he is in front of the lens.
      const c = A.c, [ux, uy] = unit(p.x - c.x, p.y - c.y), d = dist(p, c), [along, lat] = seen(A, p), need = offFrame(A, p, along);
      S.s ??= Math.abs(lat) > 0.1 ? sgn(lat) : trait(lp, p, 9) < 0.5 ? -1 : 1;
      if (Math.abs(lat) > 1.2) S.s = sgn(lat);
      const inIt = Math.abs(lat) < need;
      if ((d > 7.5 && !inIt) || P.e >= S.T) { next(); return; }
      feel(p, 'sad');
      if (inIt) return walk(lp, p, look(A, along * 0.92 - 0.3, S.s * (need + 1.4)), 5.2, 0.6, 0.9);
      return walk(lp, p, { x: p.x + ux * 4, y: p.y + uy * 4 }, 3.5, 1, 0.8);
    }
    default: {
      feel(p, S.mood ?? null);
      walk(lp, p, homeward(lp, A, p), stroll(lp, A, p, S.mood));
    }
  }
}

// The spot so far toward the lens from the scorer and so far off the line to it.
const look = (A, along, lat) => ({ x: A.mid.x + A.open.x * along - A.open.y * lat, y: A.mid.y + A.open.y * along + A.open.x * lat });

// Into the celebration, flat out. Whoever comes from the lens's side goes round the edge of the
// picture and in from the flank, never across it; from anywhere else straight to his place in the
// ring (until those are given out, to the nearest edge of it).
function ringStep(lp, A, p, S) {
  const c = A.c, d = dist(p, c), run = p.top * 0.92, [along, lat] = seen(A, p), need = offFrame(A, p, along);
  feel(p, d < 9 ? 'joy' : null);
  S.s ??= Math.abs(lat) > 0.1 ? sgn(lat) : trait(lp, p, 9) < 0.5 ? -1 : 1;
  if (Math.abs(lat) > 1.2) S.s = sgn(lat);
  if (along > 0.7) {
    const gate = (lensAt(A) - 0.7) * 0.62 + p.r + 0.6;
    if (Math.abs(lat) < need) return walk(lp, p, look(A, along * 0.85, S.s * (need + 1)), run, 0.6, 1);
    return walk(lp, p, look(A, 0.2, S.s * gate), run, 0.5, 1);
  }
  const t = S.at ? { x: c.x + Math.cos(S.at.a) * S.at.r, y: c.y + Math.sin(S.at.a) * S.at.r } : { x: c.x + ((p.x - c.x) / (d || 1)) * 3, y: c.y + ((p.y - c.y) / (d || 1)) * 3 };
  if (dist(p, t) > 0.4) walk(lp, p, t, run, 1.9, 1);
  else stand(lp, p, c);
  if (dist(p, t) < 2.5 && len(p.vx, p.vy) < 1.6) turnTo(p, c.x - p.x, c.y - p.y);
}

// ---------- moving about ----------
const still = (p) => { p.vx *= 0.8; p.vy *= 0.8; };

// His own side of the next line, about where he lined up for this play, so the walk back is the
// start of the walk to the next snap. The kicking units leave the field instead.
function homeward(lp, A, p) {
  const h = p.home ?? p, s = p.side === 'off' ? -1 : 1, a = trait(lp, p, 4), b = trait(lp, p, 5);
  if (A.final) return { x: clamp(p.x + (a - 0.5) * 3, lp.ownGoalX - 8, lp.goalX + 8), y: sgn(p.y || a - 0.5) * (SIDE + 1.4) };
  if (A.how === 'td') { const [ux, uy] = unit(p.x - A.c.x, p.y - A.c.y); return { x: clamp(p.x + ux * 5, lp.ownGoalX - 12, lp.goalX + 12), y: clamp(p.y + uy * 5, -SIDE - 1.4, SIDE + 1.4) }; }
  if (lp.kick) return { x: p.x + s * 1.5 * (a - 0.2), y: (Math.abs(p.y) > 1 ? sgn(p.y) : a < 0.5 ? -1 : 1) * (SIDE + 1.4) };
  return { x: clamp(A.at.x + s * (1.8 + clamp(Math.abs(h.x), 0.5, 9) * 0.8 + 1.2 * a), lp.ownGoalX - 8, lp.goalX + 8), y: clamp(h.y * 0.88 + (b - 0.5) * 1.6, -SIDE + 1, SIDE - 1) };
}
// How fast he goes back: a walk with his head down, an easy jog, a quicker one from far off.
function stroll(lp, A, p, mood) {
  const a = trait(lp, p, 6), d = dist(p, homeward(lp, A, p));
  const easy = (mood === 'sad' ? 1.25 + 0.5 * a : 1.9 + 1.2 * a) * (1 - 0.15 * heft(p));
  return easy + clamp((d - 8) / 12, 0, 1) * 1.9;
}

// The turf a body takes up, as discs about where he is: one, or three along him when he is lying
// down or when he is a long body.
function turf(p) {
  const flat = isDown(p) && p.lie && !(p.recover > 0 && p.recover < 0.35), k = Math.max(flat ? p.h * 0.3 : 0, p.post.half - p.r * 0.85), D = flat ? p.lie : { x: p.fx, y: p.fy };
  if (k < p.r * 0.25) return [[0, 0, p.r]];
  return [[0, 0, p.r], [D.x * k, D.y * k, p.r * 0.9], [-D.x * k, -D.y * k, p.r * 0.9]];
}

// Toward a spot at a pace, around whoever is in the way, stepping off anyone he is too close to.
function walk(lp, p, t, pace, arrive = 1, push = 0.62) {
  const dx = t.x - p.x, dy = t.y - p.y, d = len(dx, dy);
  let vx = 0, vy = 0;
  if (d > 0.12) { const sp = pace * Math.min(1, d / arrive); vx = (dx / d) * sp; vy = (dy / d) * sp; }
  [vx, vy] = thread(lp, p, vx, vy);
  const [rx, ry] = room(lp, p);
  kin(p, vx + rx, vy + ry, Math.max(pace, 1.8), DT, push);
  if (len(p.vx, p.vy) > 0.45) turnTo(p, p.vx, p.vy);
}
// On the spot, facing something (or as he is), giving way to anyone pressed against him.
function stand(lp, p, at) {
  const [rx, ry] = room(lp, p);
  kin(p, rx, ry, 1.6, DT, 0.6);
  if (at) turnTo(p, at.x - p.x, at.y - p.y);
}

// Bend the way he is going round the bodies ahead of him. Two who meet head on both go to their own
// left, so they pass instead of mirroring each other.
function thread(lp, p, vx, vy) {
  const sp = len(vx, vy);
  if (sp < 0.25) return [vx, vy];
  const ux = vx / sp, uy = vy / sp, look = 1.1 + sp * 0.6;
  let ax = 0, ay = 0, slow = 1;
  for (const q of lp.players) {
    if (q === p || dist(q, p) > look + 3) continue;
    for (const [qx, qy, qr] of q.post.sp) {
      const rx = q.x + qx + q.vx * 0.3 - p.x, ry = q.y + qy + q.vy * 0.3 - p.y, along = rx * ux + ry * uy, need = (p.r + qr) * 1.2 + 0.2;
      if (along <= 0 || along > look) continue;
      const lat = -rx * uy + ry * ux;
      if (Math.abs(lat) >= need) continue;
      const k = ((need - Math.abs(lat)) / need) * (1 - along / look) * 1.9, side = Math.abs(lat) < 0.1 ? 1 : -sgn(lat);
      ax += -uy * side * k; ay += ux * side * k;
      if (along < need + 0.25) slow = Math.min(slow, 0.55 + 0.45 * (Math.abs(lat) / need));
    }
  }
  const nx = ux + ax, ny = uy + ay, l = len(nx, ny) || 1;
  return [(nx / l) * sp * slow, (ny / l) * sp * slow];
}
// The step he takes off anyone crowding him, as a velocity, so his feet carry him there.
function room(lp, p) {
  let x = 0, y = 0;
  const S = p.post?.q[p.post.i], pal = S?.mood === 'help' || S?.mood === 'bump' || S?.k === 'join' ? S.at ?? S.who : null;
  for (const q of lp.players) {
    if (q === p || q === pal || q.post?.q[q.post.i]?.at === p) continue;
    if (dist(q, p) > p.post.half + q.post.half + 2) continue;
    for (const [px, py, pr] of p.post.sp) for (const [qx, qy, qr] of q.post.sp) {
      const dx = p.x + px - q.x - qx, dy = p.y + py - q.y - qy, d = len(dx, dy), need = (pr + qr) * 1.2 + 0.1;
      if (d >= need) continue;
      const k = Math.min(1.7, ((need - d) / need) * 5), [ux, uy] = unit(dx, dy, p.side === 'off' ? -1 : 1, 0);
      x += ux * k; y += uy * k;
    }
  }
  const l = len(x, y);
  return l > 1.8 ? [(x / l) * 1.8, (y / l) * 1.8] : [x, y];
}
// Two bodies that still overlap are eased apart, slowly enough to look like a shuffle, and two who
// were running into each other as the whistle went lose the speed they had into it. A man on the
// turf stays where he is.
function apart(lp) {
  const ps = lp.players;
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j];
    if (Math.abs(a.x - b.x) > 5 || Math.abs(a.y - b.y) > 5) continue;
    const fa = isDown(a), fb = isDown(b);
    if (fa && fb) continue;
    for (const [ax, ay, ar] of a.post.sp) for (const [bx, by, br] of b.post.sp) {
      const need = ar + br, dx = a.x + ax - b.x - bx, dy = a.y + ay - b.y - by, d = len(dx, dy);
      if (d >= need) continue;
      const [ux, uy] = unit(dx, dy, a.side === 'off' ? -1 : 1, 0), k = Math.min(0.022, (need - d) * 0.1), ka = fa ? 0 : fb ? 1 : 0.5;
      a.x += ux * k * ka; a.y += uy * k * ka; b.x -= ux * k * (1 - ka); b.y -= uy * k * (1 - ka);
      const w = Math.max(0, (b.vx - a.vx) * ux + (b.vy - a.vy) * uy) * 0.25;
      a.vx += ux * w * ka; a.vy += uy * w * ka; b.vx -= ux * w * (1 - ka); b.vy -= uy * w * (1 - ka);
    }
  }
}
// Turning on the spot or into a jog: an easy turn that starts and stops softly, slower for a big body.
function turnTo(p, wx, wy) {
  if (len(wx, wy) < 1e-4 || !p.post) return;
  let d = Math.atan2(wy, wx) - Math.atan2(p.fy, p.fx);
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const max = 6.5 - 2.8 * heft(p), w = clamp(d * 7, -max, max);
  p.post.w += (w - p.post.w) * 0.22;
  const step = Math.abs(p.post.w * DT) > Math.abs(d) ? d : p.post.w * DT, a = Math.atan2(p.fy, p.fx) + step;
  p.fx = Math.cos(a); p.fy = Math.sin(a);
}

// What he is doing, for the action state every player carries (see classify() in live.js).
const ACTS = { joy: 'CELEBRATE', cheer: 'CHEER', roar: 'CHEER', flex: 'CHEER', pump: 'CHEER', bump: 'CHEER', point: 'CHEER', clap: 'CLAP', wag: 'CLAP', help: 'HELP', slump: 'SLUMP' };
export function afterAct(p, sp) {
  if (p.downed) return 'DOWN';
  if ((p.recover ?? 0) > 0) return 'RECOVER';
  if (p.jump != null) return 'JUMP';
  if (sp < 0.9 && ACTS[p.mood]) return ACTS[p.mood];
  return sp > 3.4 ? 'RUN' : sp > 0.35 ? 'WALK' : ACTS[p.mood] ?? 'IDLE';
}
