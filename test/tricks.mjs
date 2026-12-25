// The realistic playbook additions and the trick plays, on the live field and in the fast
// simulator: every exchange of a trick happens in order with the right hands on the ball, the
// right man throws it, the jet and the reverse are run by a receiver, the RPO both gives and
// throws, the trick plays beat aggressive calls and stall against disciplined ones, a defense
// that has seen a trick bites less, and the AI calls them now and then but not often.
// Exits non-zero on any failure.
// Usage: node test/tricks.mjs [plays per check, default 24]
import { createLeague, aiChoosePick, makePick, teamForGame } from '../src/league.js';
import { createGame, runPlay, simUntil, OFF_PLAYS, DEF_PLAYS } from '../src/engine.js';
import { createLivePlay, snap, step, validateFormation } from '../src/live.js';
import { formationsFor } from '../src/formations.js';
import { diagram } from '../src/playbook.js';

const N = Number(process.argv[2] ?? 24);
const t0 = Date.now();
const L = createLeague({ seed: 11, rounds: 26 });
L.teams[0].user = false;
while (L.phase === 'draft') { const c = aiChoosePick(L); makePick(L, c.id, c.slot); }

let failed = 0;
const fail = (name, msg) => { failed++; console.log(`  FAIL ${name}: ${msg}`); };
const ok = (name, msg) => console.log(`ok   ${name.padEnd(26)} ${msg}`);

function game(seed, spot = 35) {
  const g = createGame({ home: teamForGame(L.teams[seed % 8]), away: teamForGame(L.teams[(seed + 3) % 8]), seed, weather: 'clear' });
  g.spot = spot; g.down = 1; g.toGo = 10; g.poss = seed % 2;
  return g;
}
// Play one live snap to the whistle; returns the play.
function live(off, def, seed, opts = {}) {
  const g = opts.g ?? game(seed);
  const lp = createLivePlay(g, off, def, {});
  for (let i = 0; i < 60 * 15 && !lp.set; i++) step(lp, null);
  lp.holders = [];
  snap(lp);
  for (let i = 0; i < 60 * 20 && lp.phase === 'live'; i++) {
    step(lp, null);
    const h = lp.ball.state === 'held' ? lp.ball.holder : null;
    if (h && lp.holders[lp.holders.length - 1] !== h) lp.holders.push(h);
  }
  return lp;
}
const AGGRESSIVE = ['base', 'run_blitz', 'goal_line', 'cover0', 'mug', 'nickel_blitz', 'cover1_robber', 'man_press'];
const DISCIPLINED = ['cover3', 'cover4', 'cover6', 'prevent', 'cover2', 'tampa2'];
const throwBy = (lp) => lp.events.find((e) => e.kind === 'throw')?.who ?? null;
const handoffs = (lp) => lp.events.filter((e) => e.kind === 'handoff').map((e) => [e.other?.slot, e.who?.slot]);

// ---------- the playbook is complete ----------
{
  const added = ['jet_sweep', 'rpo_bubble', 'snag', 'drive', 'yankee', 'post_wheel', 'flea_flicker', 'hb_pass', 'philly', 'reverse'];
  const g = game(1);
  for (const k of added) {
    const P = OFF_PLAYS[k];
    if (!P) { fail('playbook', `${k} missing`); continue; }
    const forms = formationsFor(k);
    if (!forms.length) fail('playbook', `${k} has no formation`);
    for (const f of forms) {
      const lp = createLivePlay(g, k, 'base', { formation: f });
      const v = validateFormation(lp);
      if (v.length) fail('playbook', `${k} from ${f}: ${v.join('; ')}`);
    }
    const svg = diagram(g, k, 'off');
    if (!svg.includes('<svg') || svg.includes('NaN')) fail('playbook', `${k} play art is broken`);
  }
  for (const k of ['cover6', 'creeper']) {
    if (!DEF_PLAYS[k]) { fail('playbook', `${k} missing`); continue; }
    const lp = createLivePlay(g, 'slant', k, {});
    const D = lp.def;
    if (k === 'cover6' && !(D.CB1.zone?.x >= 15 && D.CB2.zone?.x < 8 && D.SS.zone?.x >= 15)) fail('cover 6', 'quarters to one side, cover 2 to the other');
    if (k === 'creeper' && !(D.MLB.role === 'rush' && D.DE.role === 'cover' && Object.values(D).filter((p) => p.role === 'rush').length === 4)) fail('sim pressure', 'four rush with the Mike, the end drops');
    if (diagram(g, k, 'def').includes('NaN')) fail('playbook', `${k} play art is broken`);
  }
  if (!failed) ok('playbook', `${added.length} plays and 2 defenses line up legally from every formation and draw`);
}

// ---------- the new concepts run their routes ----------
{
  const want = { snag: { WR1: 'snag', WR3: 'corner' }, drive: { WR3: 'shallow', WR1: 'dig' }, post_wheel: { WR3: 'post' }, yankee: { WR1: 'post', WR2: 'over' } };
  let bad = 0;
  for (const [k, routes] of Object.entries(want)) {
    const lp = createLivePlay(game(2), k, 'cover3', {});
    for (const [slot, r] of Object.entries(routes)) if (lp.off[slot]?.routeName !== r) { bad++; fail('concepts', `${k}: ${slot} runs ${lp.off[slot]?.routeName}, not ${r}`); }
    if (k === 'yankee' && !(lp.off.TE.role === 'passblock' && lp.off.RB.role === 'passblock')) { bad++; fail('concepts', 'PA Yankee keeps the tight end and the back in'); }
  }
  if (!bad) ok('concepts', 'Snag, Drive, Post Wheel and PA Yankee run their routes');
}

// ---------- flea flicker ----------
{
  let ran = 0, bad = 0, yards = 0;
  for (let s = 1; s <= N; s++) {
    const lp = live('flea_flicker', AGGRESSIVE[s % AGGRESSIVE.length], 100 + s);
    if (lp.possErrors?.length) { bad++; fail('flea flicker', lp.possErrors.join(', ')); }
    if (lp.trick.busted) continue;
    const h = handoffs(lp);
    const qb = lp.off.QB;
    const order = h[0]?.[0] === 'QB' && h[0]?.[1] === 'RB' && h[1]?.[0] === 'RB' && h[1]?.[1] === 'QB';
    if (!order) { bad++; fail('flea flicker', `seed ${s}: exchanges ${JSON.stringify(h)}`); continue; }
    const tb = throwBy(lp);
    if (tb && tb !== qb) { bad++; fail('flea flicker', `thrown by ${tb.slot}`); }
    ran++; yards += lp.result.yards ?? 0;
  }
  if (ran < N * 0.75) fail('flea flicker', `only ${ran} of ${N} got the ball back to the quarterback`);
  else if (!bad) ok('flea flicker', `${ran}/${N} handed off, pitched back and thrown by the QB, ${(yards / ran).toFixed(1)} yd a play`);
}

// ---------- halfback pass ----------
{
  let ran = 0, bad = 0, thrown = 0;
  for (let s = 1; s <= N; s++) {
    const lp = live('hb_pass', AGGRESSIVE[s % AGGRESSIVE.length], 200 + s);
    if (lp.possErrors?.length) { bad++; fail('hb pass', lp.possErrors.join(', ')); }
    const h = handoffs(lp);
    if (!(h[0]?.[0] === 'QB' && h[0]?.[1] === 'RB')) { bad++; fail('hb pass', `seed ${s}: no toss ${JSON.stringify(h)}`); continue; }
    if (lp.trick.busted) continue;
    ran++;
    const tb = throwBy(lp);
    if (tb) { thrown++; if (tb.slot !== 'RB') { bad++; fail('hb pass', `thrown by ${tb.slot}, not the back`); } }
    if (lp.result.kind === 'pass' && lp.result.qb != null && lp.result.qb !== lp.players.find((p) => p.side === 'off' && p.slot === 'RB').id) { bad++; fail('hb pass', 'the pass is not credited to the back'); }
  }
  if (thrown < N * 0.6) fail('hb pass', `the back threw only ${thrown} of ${N}`);
  else if (!bad) ok('hb pass', `${thrown}/${N} tossed to the back and thrown by him (the QB is the throwback)`);
}

// ---------- Philly Special ----------
{
  let thrown = 0, toQB = 0, bad = 0;
  for (let s = 1; s <= N; s++) {
    const lp = live('philly', [...AGGRESSIVE, ...DISCIPLINED][s % 14], 300 + s);
    if (lp.possErrors?.length) { bad++; fail('philly', lp.possErrors.join(', ')); }
    if (lp.holders[0]?.slot !== 'RB') { bad++; fail('philly', `seed ${s}: the snap went to ${lp.holders[0]?.slot}`); continue; }
    const tb = throwBy(lp);
    if (!tb) continue;
    thrown++;
    if (tb.slot !== 'TE') { bad++; fail('philly', `thrown by ${tb.slot}, not the tight end`); }
    const tgt = lp.events.find((e) => e.kind === 'throw')?.other;
    if (tgt?.slot === 'QB') toQB++;
  }
  if (thrown < N * 0.5 || toQB < thrown * 0.3) fail('philly', `${thrown} thrown, ${toQB} to the quarterback`);
  else if (!bad) ok('philly', `snap to the back every time; ${thrown}/${N} thrown by the tight end, ${toQB} to the QB`);
}

// ---------- reverse and jet sweep ----------
{
  let rev = 0, bad = 0;
  for (let s = 1; s <= N; s++) {
    const lp = live('reverse', AGGRESSIVE[s % AGGRESSIVE.length], 400 + s);
    if (lp.possErrors?.length) { bad++; fail('reverse', lp.possErrors.join(', ')); }
    const h = handoffs(lp);
    if (h.length >= 2 && h[0][1] === 'RB' && h[1][0] === 'RB' && h[1][1]?.startsWith('WR')) {
      rev++;
      const c = lp.carrier;
      if (!c?.slot.startsWith('WR')) { bad++; fail('reverse', 'the receiver is not the carrier at the end'); }
      // He takes it back to the other side of the field from where the back was going.
      if (Math.sign(c.y) === Math.sign(lp.trick.s) && Math.abs(c.y) > 3) { bad++; fail('reverse', `seed ${s}: carried to the fake side (y ${c.y.toFixed(1)})`); }
    }
  }
  if (rev < N * 0.75) fail('reverse', `only ${rev} of ${N} reversed`);
  else if (!bad) ok('reverse', `${rev}/${N} back to receiver, run back to the other side`);
  let jet = 0, quick = 0, yards = 0;
  for (let s = 1; s <= N; s++) {
    const lp = live('jet_sweep', [...AGGRESSIVE, ...DISCIPLINED][s % 14], 500 + s);
    const e = lp.events.find((x) => x.kind === 'handoff');
    if (e?.who?.slot.startsWith('WR')) { jet++; if (e.t < 0.8) quick++; }
    yards += lp.result.yards ?? 0;
    if (lp.possErrors?.length) fail('jet sweep', lp.possErrors.join(', '));
  }
  if (jet < N * 0.9 || quick < jet * 0.8) fail('jet sweep', `${jet} handed to the receiver, ${quick} in stride`);
  else ok('jet sweep', `${jet}/${N} handed to the jet man in motion (${quick} inside 0.8 s), ${(yards / N).toFixed(1)} yd a play`);
}

// ---------- the RPO reads ----------
{
  let pulls = 0, gives = 0, bad = 0;
  for (let s = 1; s <= N * 2; s++) {
    const lp = live('rpo_bubble', [...AGGRESSIVE, ...DISCIPLINED][s % 14], 600 + s);
    if (lp.possErrors?.length) { bad++; fail('rpo', lp.possErrors.join(', ')); }
    if (lp.rpo?.pull) { pulls++; const t = lp.events.find((e) => e.kind === 'throw'); if (t && t.other?.slot !== 'WR3') { bad++; fail('rpo', 'pulled and threw to someone but the bubble'); } }
    else if (lp.carrier?.slot === 'RB') gives++;
  }
  if (!pulls || !gives) fail('rpo', `${pulls} pulls, ${gives} gives: it should do both`);
  else if (!bad) ok('rpo', `${gives} gives and ${pulls} bubble throws from the overhang read`);
}

// ---------- tricks beat aggressive calls, stall against disciplined ones ----------
{
  // (A shot play gains 40 yards or nothing: an average over 48 of them is off by two yards or more
  // either way, as much as the difference looked for here. Ten times as many plays as in the other
  // checks bring that under one yard.)
  const avg = (off, defs, base) => {
    let y = 0, n = 0;
    for (let s = 0; s < N * 10; s++) { const lp = live(off, defs[s % defs.length], base + s); y += lp.result.turnover ? -15 : lp.result.yards ?? 0; n++; }
    return y / n;
  };
  for (const off of ['flea_flicker', 'hb_pass']) {
    const a = avg(off, AGGRESSIVE, 7000), d = avg(off, DISCIPLINED, 8000);
    if (!(a > d + 3)) fail('bite', `${off}: ${a.toFixed(1)} yd vs aggressive calls, ${d.toFixed(1)} vs disciplined`);
    else ok(`${off} by call`, `${a.toFixed(1)} yd a play vs aggressive calls, ${d.toFixed(1)} vs disciplined`);
  }
  // A defense that has seen it: fewer bite.
  let fresh = 0, seen = 0;
  for (let s = 0; s < N; s++) {
    const g1 = game(900 + s), g2 = game(900 + s);
    g2.tricksRun = [{ flea: 2 }, { flea: 2 }];
    fresh += createLivePlay(g1, 'flea_flicker', 'base', {}).trick.fooled.size;
    seen += createLivePlay(g2, 'flea_flicker', 'base', {}).trick.fooled.size;
  }
  if (!(seen < fresh * 0.5)) fail('seen it', `${fresh} bit fresh, ${seen} after seeing it twice`);
  else ok('seen it', `${fresh} defenders bit on a first flea flicker, ${seen} on a third`);
}

// ---------- the fast simulator ----------
{
  const tally = {};
  for (const off of ['flea_flicker', 'hb_pass', 'philly', 'reverse', 'jet_sweep', 'rpo_bubble', 'snag', 'drive', 'yankee', 'post_wheel']) {
    const T = (tally[off] = { n: 0, y: 0, head: 0, passer: 0, carrier: 0, pull: 0 });
    for (let s = 0; s < 120; s++) {
      const g = game(1000 + s);
      g.clockRunning = false;
      const o = g.poss, L0 = g.teams[o].lineup;
      const stat = (id, k) => g.teams[o].stats[id]?.[k] ?? 0;
      const before = { rbPa: stat(L0.RB, 'pa'), tePa: stat(L0.TE, 'pa'), wrRa: stat(L0.WR3, 'ra'), wrTg: stat(L0.WR3, 'tg') };
      const r = runPlay(g, off, Object.keys(DEF_PLAYS)[s % Object.keys(DEF_PLAYS).length]);
      if (!r) continue;
      const e = g.log[g.log.length - 1];
      if (e.kind === 'penalty' || g.phase === 'penalty') continue;
      T.n++; T.y += e.turnover ? -15 : e.yards ?? 0;
      if (/^(Flea flicker|Halfback pass|Philly Special|Reverse)!/.test(e.text ?? '')) T.head++;
      if (off === 'hb_pass' && stat(L0.RB, 'pa') > before.rbPa) T.passer++;
      if (off === 'philly' && stat(L0.TE, 'pa') > before.tePa) T.passer++;
      if ((off === 'reverse' || off === 'jet_sweep') && stat(L0.WR3, 'ra') > before.wrRa) T.carrier++;
      if (off === 'rpo_bubble' && stat(L0.WR3, 'tg') > before.wrTg) T.pull++;
    }
  }
  const bad = [];
  if (tally.hb_pass.passer < tally.hb_pass.n * 0.6) bad.push(`HB pass thrown by the back ${tally.hb_pass.passer}/${tally.hb_pass.n}`);
  if (tally.philly.passer < tally.philly.n * 0.6) bad.push(`Philly thrown by the tight end ${tally.philly.passer}/${tally.philly.n}`);
  if (tally.reverse.carrier < tally.reverse.n * 0.8) bad.push(`reverse run by the slot ${tally.reverse.carrier}/${tally.reverse.n}`);
  if (tally.jet_sweep.carrier < tally.jet_sweep.n * 0.8) bad.push(`jet run by the slot ${tally.jet_sweep.carrier}/${tally.jet_sweep.n}`);
  if (!tally.rpo_bubble.pull || tally.rpo_bubble.pull > tally.rpo_bubble.n * 0.9) bad.push(`RPO threw ${tally.rpo_bubble.pull}/${tally.rpo_bubble.n}`);
  for (const [k, T] of Object.entries(tally)) if (!(T.y / T.n > -3 && T.y / T.n < 15)) bad.push(`${k} averages ${(T.y / T.n).toFixed(1)}`);
  if (bad.length) for (const b of bad) fail('simulator', b);
  else ok('simulator', Object.entries(tally).map(([k, T]) => `${k} ${(T.y / T.n).toFixed(1)}`).join(', '));
}

// ---------- the AI calls tricks now and then ----------
{
  let plays = 0, tricks = 0, used = new Set();
  for (let s = 0; s < 40; s++) {
    const g = createGame({ home: teamForGame(L.teams[s % 8]), away: teamForGame(L.teams[(s + 5) % 8]), seed: 2000 + s });
    simUntil(g, () => g.final);
    for (const e of g.log) if (e.off && ['run', 'pass'].includes(OFF_PLAYS[e.off]?.kind)) { plays++; if (OFF_PLAYS[e.off].trick) { tricks++; used.add(e.off); } }
  }
  const rate = tricks / plays;
  if (!(rate > 0.002 && rate < 0.03)) fail('ai', `trick plays are ${(rate * 100).toFixed(1)}% of the AI's calls`);
  else ok('ai', `${tricks} trick plays in ${plays} AI snaps (${(rate * 100).toFixed(1)}%): ${[...used].join(', ')}`);
}

console.log(`${failed ? 'FAILED' : 'passed'} in ${Date.now() - t0} ms`);
process.exit(failed ? 1 : 0);
