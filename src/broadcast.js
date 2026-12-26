// The broadcast package's words and numbers: the result card, drive charts, the booth's
// one-liners, the player lower-thirds, the stingers and the star of the game. Everything here is
// read from the game's own record (its log, drives and stats) and the notes a live play leaves,
// so it works the same for a live play, a simulated one and a replayed save. The screens in
// screens/broadcast.js draw it.
import { PLAYERS } from './ratings.js';
import { OFF_PLAYS, clockText, downText, specialist, spotText } from './engine.js';
import { POWER_OF, powerLine } from './powers.js';
import { STADIUMS, TIMES, venueOf } from './kits.js';
import { WEATHER } from './types.js';
import { PENALTIES } from './penalties.js';

const nm = (id) => PLAYERS[id]?.name ?? 'nobody';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// "A 9-play drive", but "An 8-play drive".
export const aOrAn = (n) => (/^(8\d*|11|18)$/.test(n) ? 'An' : 'A');

// ---------- what a play was ----------
// A run, a scramble, a catch, an incompletion, a sack, an interception, a knee or a spike, whatever
// had been called: the entry says (see wayOf in engine.js). One written before it was kept there is
// read by its words.
export function wayOf(e) {
  if (e.way) return e.way;
  const P = OFF_PLAYS[e.off], t = e.text ?? '';
  if (P?.kind === 'kneel' || P?.kind === 'spike') return P.kind;
  if (e.highlight === 'sack' || / sacks /.test(t)) return 'sack';
  if (/INTERCEPTED/.test(t)) return 'int';
  if (/ scrambles/.test(t)) return 'scramble';
  if (/ finds /.test(t)) return 'catch';
  if (/incomplete|is dropped|broken up|throws it away|hand on |sails out/.test(t)) return 'inc';
  return ['run', 'pass'].includes(P?.kind) || P?.fake ? 'run' : null;
}
// Whether the ball came loose on it, whoever came up with it.
export const fumbled = (e) => e.turnover === 'fumble' || /FUMBLE!|Strip sack!|Fumble, but/.test(e.text ?? '');
// Who made the stop: the man on the field or, for a play nobody ran there, the name in its sentence.
export const stopperOf = (e, lp = null) => lp?.end?.tackler?.id ?? /Tackled by ((?:Mr\.|Jr\.|[^.])+)\./.exec(e.text ?? '')?.[1] ?? null;

// ---------- positions ----------
// A lineup slot as a football fan says it. The number that tells two receivers or two tackles
// apart belongs on a depth chart; everywhere else DT1 is a DT and WR2 a WR, and the game's own
// names for the linebackers and the left end become the usual ones.
const POS = { OLB: 'LB', MLB: 'LB', LE: 'DE' };
export function posName(slot) { const k = String(slot ?? '').replace(/\d$/, ''); return POS[k] ?? k; }
// The same inside a sentence the engine wrote: "Holding, offense, Tyranitar (WR2)".
export const plainSlots = (s) => String(s ?? '').replace(/\((WR[123]|CB[123]|DT[12]|OLB|MLB|LE)\)/g, (_, k) => `(${posName(k)})`);
// The referee's call the way people say it: "Holding on Mudsdale. 10-yard penalty, repeat 1st down."
// (f: the foul itself, for the places that also say what he did, in the words of penalties.js.)
export const flagText = (s, f = null) => plainSlots(String(s ?? '').replace(/Flag: ([^,]+), (?:offense|defense), (?:([^(]+?) \([A-Z0-9]+\)|([^.]+))\./, (_, foul, who, team) => `${foul} on ${who ?? team}.${flagWhy(f)}`));
const flagWhy = (f) => (PENALTIES[f?.type]?.why ? ` ${PENALTIES[f.type].why}.` : '');

// ---------- drives ----------
// The plays of a drive as segments on the field, in absolute yards (0 is the home team's goal
// line): where each snap started and where the ball ended, and what kind of play it was. A
// drive saved before drives kept their place in the log has none.
export function driveSegs(g, d) {
  if (!d || d.at == null) return [];
  const i = g.drives.indexOf(d);
  const end = i < 0 ? g.log.length : g.drives[i + 1]?.at ?? g.drive?.at ?? g.log.length;
  return g.log.slice(d.at, end)
    .filter((e) => e.team === d.team && e.from != null && e.to != null && !e.conversion && e.kind !== 'kick')
    .map((e) => ({ from: e.from, to: e.to, kind: segKind(e), yards: e.yards ?? 0, td: e.highlight === 'td', n: e.n }));
}
function segKind(e) {
  if (e.kind === 'penalty') return 'flag';
  if (e.kind === 'turnover' || e.highlight === 'turnover') return 'to';
  const k = OFF_PLAYS[e.off]?.kind;
  if (k === 'punt' || k === 'fg') return 'kick';
  if (e.highlight === 'sack') return 'sack';
  return k === 'pass' ? 'pass' : 'run';
}
// The drive in progress, or the last one finished.
export function currentDrive(g) { return g.drive ?? g.drives[g.drives.length - 1] ?? null; }
// Game time a drive took, from its first snap to its last.
export function driveTime(g, d) {
  const segs = driveSegs(g, d);
  const last = segs.length ? g.log[segs[segs.length - 1].n] : null;
  if (!last) return 0;
  return Math.max(0, (last.q - d.q) * 900 + d.clock - last.clock);
}
export function driveLine(g, d) {
  return `${plural(d.plays, 'play')} · ${d.yards} yd${d.yards === 1 ? '' : 's'} · ${clockText(driveTime(g, d))}`;
}

// ---------- the player lower-third ----------
function slotOf(t, id) { return Object.keys(t.lineup).find((k) => t.lineup[k] === id) ?? ''; }
// A player's line for today: what he has done in this game, by what he does.
const yds = (n) => `${n} yd${Math.abs(n) === 1 ? '' : 's'}`;
export function statLine(g, ti, id) {
  const s = g.teams[ti].stats[id];
  if (!s) return 'No stats yet today';
  const parts = [];
  if (s.pa) parts.push(`${s.pc}/${s.pa}, ${yds(s.py)}${s.ptd ? `, ${plural(s.ptd, 'TD')}` : ''}${s.pint ? `, ${s.pint} INT` : ''}`);
  if (s.ra) parts.push(`${plural(s.ra, 'carry').replace('carrys', 'carries')}, ${yds(s.ry)}${s.rtd ? `, ${plural(s.rtd, 'TD')}` : ''}`);
  if (s.rc) parts.push(`${plural(s.rc, 'catch').replace('catchs', 'catches')}, ${yds(s.rcy)}${s.rctd ? `, ${plural(s.rctd, 'TD')}` : ''}`);
  if (s.tk || s.dsk || s.dint) parts.push([s.tk ? plural(s.tk, 'tackle') : '', s.dsk ? `${s.dsk} sack${s.dsk === 1 ? '' : 's'}` : '', s.dint ? `${s.dint} INT` : ''].filter(Boolean).join(', '));
  return parts.join(' · ') || 'No stats yet today';
}
// Who the broadcast puts up before a drive's first snap: the offense's busiest playmaker today,
// or its quarterback on the first drive.
export function playerToWatch(g, ti = g.poss) {
  const t = g.teams[ti];
  let best = t.lineup.QB, top = 0;
  for (const k of ['RB', 'WR1', 'WR2', 'WR3', 'TE', 'QB']) {
    const id = t.lineup[k], s = t.stats[id];
    if (id == null || !s) continue;
    const v = s.ry + s.rcy + s.py * 0.4 + (s.rtd + s.rctd + s.ptd) * 25;
    if (v > top) { top = v; best = id; }
  }
  const p = PLAYERS[best];
  if (!p) return null;
  return { id: best, ti, name: p.name, slot: slotOf(t, best), types: p.types, line: statLine(g, ti, best), team: t };
}

// ---------- the booth ----------
// One line from the booth after a play, or '' when there is nothing worth saying. The play's
// own notes (a type matchup, an ability, size, the weather) are on the result card already; the
// booth adds what they mean for the game: the score, the streaks, the milestones, the clock.
export function boothAfter(g, e, before = null, notes = []) {
  if (!e || e.kind === 'info' || e.kind === 'sub') return '';
  const o = e.team ?? before?.poss ?? g.poss, T = g.teams[o], D = g.teams[1 - o];
  const pick = (opts) => opts[(g.log.length + (e.n ?? 0)) % opts.length];
  const lead = g.score[o] - g.score[1 - o];
  const late = g.quarter >= 4 && g.clock <= 300, way = wayOf(e);
  if (e.highlight === 'td' || (e.kind === 'score' && /TOUCHDOWN/.test(e.text))) {
    const d = g.drives[g.drives.length - 1];
    const drv = d && d.team === o && d.plays >= 8 ? ` ${aOrAn(d.plays)} ${d.plays}-play march.` : d && d.team === o && d.plays <= 2 ? ' That was quick.' : '';
    if (late && lead > 0 && before && before.score[o] <= before.score[1 - o]) return `${T.abbr} take the lead late!${drv}`;
    if (lead === 0) return `All square at ${g.score[0]}.${drv}`;
    return pick([`${T.name} find the end zone.${drv}`, `Six for ${T.abbr}.${drv}`, `${T.abbr} punch it in.${drv}`]);
  }
  if (e.kind === 'turnover' || e.highlight === 'turnover') {
    const n = T.team?.to ?? 0;
    return pick([`${D.abbr} take it away${n > 1 ? `: ${T.abbr} have lost it ${plural(n, 'time')} today` : ''}.`, `Huge swing. ${D.name} have the ball.`]);
  }
  if (e.highlight === 'sack') {
    return pick([`The pocket collapses on ${T.abbr}.`, `${D.abbr} get home${D.team?.sacks > 1 ? ` again: ${D.team.sacks} sacks today` : ''}.`]);
  }
  if (e.kind === 'score' && e.highlight === 'fg') return late && Math.abs(lead) <= 3 ? 'Points on the board, and this one goes down to the wire.' : 'Three points. The drive stalled, but it ends with points.';
  // Milestones: the yards a player has piled up today.
  const c = e.carrier, s = c != null ? T.stats[c] : null;
  if (s && e.yards > 0 && !OFF_PLAYS[e.off]?.fake) {
    // (On the ground or through the air: the yards of this play went to one of the two.)
    const caught = way === 'catch', have = caught ? s.rcy : s.ry;
    if (have >= 100 && have - e.yards < 100) return `That's ${have} ${caught ? 'receiving' : 'rushing'} yards on the day for ${nm(c)}.`;
    const qb = e.qb ?? T.lineup.QB, q = caught ? T.stats[qb] : null;
    if (q && q.py >= 300 && q.py - e.yards < 300) return `${nm(qb)} goes over 300 passing yards.`;
  }
  // (A first down that was made: a new half starts on first down too.)
  const made = before && g.poss === o && g.down === 1 && !g.final && (e.yards ?? 0) >= (e.toGo ?? before.toGo);
  if (made && before.down === 3 && before.toGo >= 7) return `${T.abbr} convert on third and ${before.toGo}.`;
  if (made && before.down === 4) return `They went for it on fourth down, and ${T.abbr} keep the ball.`;
  if ((e.yards ?? 0) >= 20) {
    const longest = Math.max(0, ...g.log.filter((x) => x !== e && x.team === o && x.n < e.n && x.kind !== 'penalty' && !x.conversion).map((x) => x.yards ?? 0));
    if (e.yards > longest) return `${T.abbr}'s longest play of the day.`;
  }
  return '';
}

// The strip under the scorebug before the snap: only a fact worth a glance. What a team needs
// late, its record on third down once there is one, a drive that has become a march. Most downs
// have none, and then there is no strip.
export function boothBefore(g) {
  if (g.final || g.phase !== 'play') return '';
  const o = g.poss, T = g.teams[o];
  const lead = g.score[o] - g.score[1 - o];
  if (g.quarter >= 4 && g.clock <= 300 && lead < 0 && lead >= -16) {
    return `${T.abbr} need ${lead === -3 ? 'a field goal to tie' : lead > -3 ? 'a field goal to lead' : lead >= -8 ? `a touchdown${lead === -8 ? ' and two' : ''}` : 'two scores'}`;
  }
  if (g.down === 3) {
    const [tries, made] = T.team.third ?? [0, 0];
    if (tries >= 2) return `${T.abbr} on third down today: ${made} of ${tries}`;
  }
  const d = g.drive;
  if (d && (d.plays >= 6 || d.yards >= 40)) return `This drive: ${plural(d.plays, 'play')}, ${plural(d.yards, 'yard')}`;
  return '';
}

// What stands on the board between two quarters, and what follows the last play of one: q starts next.
export const breakText = (q) => (q === 3 ? 'Halftime' : q > 4 ? 'Overtime' : `End of ${['1st', '2nd', '3rd'][q - 2]}`);

// ---------- the result card ----------
// What goes up after the whistle: one headline (who did what), one line on how, what comes next,
// and at most one note. A moment (a touchdown, a takeaway, a sack, a field goal, a safety) names
// its word and the team it belongs to instead, for the band. All of it is read from the game's
// record and, for a play run on the field, from the play itself, so nothing is said twice.
//   { head, text, next: { down, spot, gain }, who, ti, note: { tag, text }, flag, moment }
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const clean = (s) => plainSlots(String(s ?? '').replace(/ It's super effective!/, '').trim());
const NOTE_TAG = { type: 'Type', ability: 'Ability', size: 'Size', weather: 'Weather', power: 'Power' };
const WAY = { caught: '', contested: 'in traffic', broken: 'Broken up', dropped: 'Dropped', missed: 'Out of reach', out: 'Thrown out of bounds' };
// What the card says of a play beyond the game's own line, as plain data: who threw, who made the
// stop, how a ball was missed. A page that only saw the play run on the server gets it with the whistle.
const OF_RESULT = ['kind', 'yards', 'qb', 'kicker', 'returner', 'ret', 'how', 'tackler', 'blocker', 'recoveredBy', 'turnover', 'incomplete'];
// Whether a pass was caught in the end zone, or somewhere short of it and carried in.
export const caughtIn = (lp) => lp?.inZone ?? (!!lp?.caught && lp.catchX >= lp.goalX);
export function playFacts(lp) {
  const who = (p) => (p?.id != null ? { id: p.id, side: p.side } : null), r = lp.result, V = lp.throwVerdict;
  return {
    result: r ? Object.fromEntries(OF_RESULT.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) : null,
    end: lp.end ? { how: lp.end.how, tackler: who(lp.end.tackler), by: who(lp.end.by) } : null,
    fumble: lp.fumble ? { c: who(lp.fumble.c), q: who(lp.fumble.q) } : null, inZone: caughtIn(lp),
    throwVerdict: V ? { r: who(V.r), by: who(V.by), how: V.how, read: V.read } : null, autoQB: !!lp.autoQB, cutThrow: !!lp.cutThrow,
    stats: { target: who(lp.stats?.target) }, notes: (lp.notes ?? []).map((n) => ({ kind: n.kind, text: n.text, who: who(n.who) })),
    ruling: lp.ruling ? { kind: lp.ruling.kind, said: lp.ruling.said } : null, ruledShort: !!lp.ruledShort,
  };
}

// aired: the notes this game has shown already (see noteFor), kept by whoever shows the cards.
export function resultCard(g, e, lp = null, before = null, aired = null) {
  if (!g || !e || ['quarter', 'final', 'sub', 'injury'].includes(e.kind) || (e.kind === 'info' && !e.head)) return null;
  const b = before ?? { poss: e.team ?? g.poss, down: e.down ?? 1, toGo: e.toGo ?? 10, score: [...g.score] };
  const r = lp?.result ?? null, end = lp?.end ?? null;
  const o = e.team ?? b.poss, d = 1 - o;
  const team = (ti) => g.teams[ti];
  const changed = g.poss !== b.poss && !g.final && g.phase === 'play';
  const yd = e.yards ?? r?.yards ?? 0;
  const text = clean(e.text);
  const next = g.final || g.phase === 'penalty' ? null
    // (The last play of a quarter is followed by the break, whatever comes after that.)
    : b.quarter && g.quarter > b.quarter ? { down: breakText(g.quarter), spot: '', over: true }
    : g.phase === 'pat' ? { down: 'The try', spot: 'For one or two' }
    : g.phase === 'kickoff' ? { down: 'Kickoff', spot: '' }
    : { down: downText(g), spot: `${changed ? `${team(g.poss).abbr} ball, ` : ''}${cap(spotText(g))}`, gain: !changed && g.down === 1 && (b.down ?? 1) >= 1 && e.kind === 'play' && yd > 0 };
  const card = (head, line, x = {}) => ({ head, text: line, next, who: null, ti: o, note: null, flag: false, moment: null, ...x });
  // (A band is in the color of the team that made the play, so whose ball it is needs no words.)
  const moment = (word, ti, who, line, x = {}) => card(word, line, { moment: { word, score: g.score[0] !== b.score[0] || g.score[1] !== b.score[1] }, ti, who, next: next && !next.over && g.phase === 'play' ? { ...next, spot: cap(spotText(g)) } : next, ...x });

  // ---- kicks ----
  if (e.kind === 'kick') {
    const rec = 1 - b.poss, kicker = r?.kicker ?? null;
    if (e.highlight === 'td') return moment('Touchdown', rec, r?.returner ?? null, 'Kickoff return, all the way');
    if (e.head === 'Onside recovered') return moment('Onside recovered', b.poss, r?.recoveredBy ?? null, `${team(b.poss).abbr} keep the ball`);
    if (e.head === 'Onside kick') return card('Onside kick', `${team(g.poss).name} recover it`, { who: r?.recoveredBy ?? null, ti: g.poss });
    if (/Touchback/.test(text)) return card('Touchback', `No return: ${team(rec).name} start at their own ${g.spot}`, { who: kicker, ti: b.poss });
    if (/goes out of bounds/.test(text)) return card('Kickoff out of bounds', `${team(rec).name} take it at the 40`, { who: kicker, ti: b.poss });
    if (r?.returner != null && r.ret != null) return card(`${nm(r.returner)} returns it ${r.ret > 0 ? plural(r.ret, 'yard') : 'for no gain'}`, r.tackler != null ? `Kickoff return. Tackled by ${nm(r.tackler)}` : 'Kickoff return', { who: r.returner, ti: rec });
    // (Nobody ran it back, or a simulated kick, which has only its sentence.)
    if (r && r.returner == null) return card('Kickoff', 'No return', { who: kicker, ti: b.poss });
    return card('Kickoff', text.replace(/^.*? kicks? off\. /, '').replace(/\.$/, ''), { ti: rec });
  }
  if (e.conversion) {
    const good = e.highlight !== 'miss', who = e.off === 'xp' ? specialist(g, o, 'K') : e.carrier ?? null;
    if (e.off === 'xp') return card(good ? 'Extra point is good' : /BLOCKED/.test(text) ? 'Extra point blocked' : 'Extra point is no good', `${nm(who)} for ${team(o).name}`, { who });
    if (/INTERCEPTED/.test(text)) return card('Two-point try fails', `Intercepted by ${nm(who)}`, { who, ti: d });
    return card(good ? 'Two points are good' : 'Two-point try fails', `${nm(who)} for ${team(o).name}`, { who });
  }
  // ---- flags and the clock ----
  if (e.kind === 'penalty') {
    const f = e.foul, name = e.head?.replace(/^Flag: /, '') ?? 'Penalty';
    if (!f) return card(name, cap(text.replace(/^Flags on both teams: .*?\. Offsetting penalties, /, '').replace(/\.$/, '')), { flag: true });
    const on = f.player != null ? nm(f.player) : team(f.team).name;
    // (What he did comes first, for whoever has never heard the word; then what it costs.)
    const line = e.pendingFlag ? 'Take the penalty, or keep the play' : cap(text.split('. ').slice(1).join('. ').replace(/^Spot foul, /, '').replace(/\.$/, ''));
    return card(`${name} on ${on}`, `${flagWhy(f)} ${line}`.trim(), { who: f.player ?? null, ti: f.team, flag: true });
  }
  if (e.kind === 'info' || e.kind === 'timeout') {
    const line = text.replace(/^Timeout, [^.]*\. /, '').replace(/\.$/, '');
    return card(e.head, line === e.head ? '' : line, { ti: e.team ?? o });
  }

  const kind = OFF_PLAYS[e.off]?.kind, fake = !!OFF_PLAYS[e.off]?.fake;
  if (kind === 'fg' && !fake) {
    const dist = /(\d+)-yard field goal/.exec(text)?.[1], K = r?.kicker ?? specialist(g, o, 'K');
    if (e.highlight === 'fg') return moment('Field goal', o, K, `From ${dist} yards`);
    if (/BLOCKED/.test(text)) return moment('Blocked', d, r?.blocker ?? null, `The ${dist}-yard field goal`);
    return card('Field goal is no good', `${nm(K)} from ${dist} yards`, { who: K });
  }
  if (kind === 'punt' && !fake) {
    const P = r?.kicker ?? specialist(g, o, 'P'), n = /punts (\d+)/.exec(text)?.[1], punt = `${nm(P)} punts ${n ?? ''} yards`;
    if (e.highlight === 'td') return moment('Touchdown', d, r?.returner ?? null, `${r?.ret ? `${r.ret}-yard punt` : 'Punt'} return`);
    if (/BLOCKED/.test(text)) return moment('Blocked', d, r?.blocker ?? null, `${nm(P)}'s punt`);
    if (/MUFFED/.test(text)) return moment('Muffed punt', o, null, `${team(o).abbr} recover it`);
    if (/Touchback/.test(text)) return card('Touchback', `${punt}${/ rolls into/.test(text) ? ', and it rolls' : ''} into the end zone: ${team(d).name} start at their own ${g.spot}`, { who: P });
    if (r?.how === 'fair') return card(`Fair catch by ${nm(r.returner)}`, punt, { who: r.returner, ti: d });
    if (r?.how === 'downed') return card(`Punt downed at the ${100 - g.spot > 50 ? g.spot : 100 - g.spot}`, punt, { who: P });
    if (r?.how === 'out' && !r.ret) return card('Punt goes out of bounds', punt, { who: P });
    if (r?.returner != null && r.ret != null) return card(`${nm(r.returner)} returns it ${r.ret > 0 ? plural(r.ret, 'yard') : 'for no gain'}`, `${punt}${r.tackler != null ? `. Tackled by ${nm(r.tackler)}` : ''}`, { who: r.returner, ti: d });
    return card('Punt', punt.replace(/ yards$/, ' net yards'), { who: P });
  }

  // ---- a call the officials missed (see review.js), as they saw it ----
  // (On fourth down more is said after it.)
  if (/Down inside the 1\./.test(text)) return card('Ruled short of the goal line', 'It looked like a touchdown. The booth takes a look', { who: e.carrier ?? null, next: { down: 'Under review', spot: '' }, flag: true });
  if (/Ruled down by contact\.$/.test(text)) return card('Ruled down before the ball came out', `${nm(e.carrier)} keeps it. It was close`, { who: e.carrier ?? null });

  // ---- the big moments of a run or a pass ----
  // (A play nobody ran on the field names its tackler and its sacker only in its sentence.)
  const way = wayOf(e), qb = r?.qb ?? e.qb ?? null, by = end?.tackler?.id ?? null, stopper = stopperOf(e, lp);
  const thief = r?.returner ?? e.returner ?? null, caught = way === 'catch';
  if (e.highlight === 'td') {
    const scored = [0, 1].find((i) => g.score[i] - b.score[i] >= 6) ?? o;
    if (scored !== o) return moment('Touchdown', scored, thief, fumbled(e) ? 'Fumble return' : 'Interception return');
    // (A ball his own side dropped and he picked up was no run of his.)
    if (fumbled(e)) return moment('Touchdown', o, e.carrier ?? null, 'He picks up the loose ball and takes it in');
    return moment('Touchdown', o, e.carrier ?? null, caught ? `${yd}-yard catch${qb != null ? ` from ${nm(qb)}` : ''}` : `${yd}-yard run`);
  }
  if (e.highlight === 'safety') return moment('Safety', d, by, `Two points and the ball${e.carrier != null ? `: ${nm(e.carrier)} goes down in the end zone` : ''}`);
  if (/INTERCEPTED/.test(text)) return moment('Interception', d, thief ?? e.carrier ?? null, qb != null ? `Off ${nm(qb)}` : 'The defense has it');
  // (The last knee of a half is no stop on fourth down: nobody gets the ball any more.)
  if (way === 'kneel' && (g.final || (b.quarter && g.quarter > b.quarter))) return card('Kneel', g.final ? 'That ends the game' : g.quarter === 3 ? 'That ends the half' : 'That ends the quarter', { who: team(o).lineup.QB });
  // (Fourth down and short comes before a ball that was loose and kept: the ball is gone either way.)
  if (/Turnover on downs/.test(text)) {
    const short = Math.max(0, (e.toGo ?? b.toGo ?? 0) - yd);
    return moment('Turnover on downs', d, by, way === 'inc' ? 'The pass falls incomplete' : `Stopped ${short ? `${plural(short, 'yard')} short` : 'short'}`);
  }
  if (fumbled(e)) {
    const F = lp?.fumble, loser = F?.c?.id ?? e.carrier ?? null;
    if (e.turnover === 'fumble' || changed) return moment('Fumble', d, thief, loser != null ? `Lost by ${nm(loser)}` : 'The defense has it');
    return card(`Fumble, ${team(o).abbr} keep it`, F?.q ? `Knocked loose by ${nm(F.q.id)}` : /FUMBLE! /.test(text) ? cap(text.split('FUMBLE! ')[1] ?? '') : `${nm(loser)} loses the ball`, { who: loser });
  }
  if (way === 'sack') return moment('Sack', d, by, `${lp?.cutThrow ? `Hits ${nm(e.carrier ?? qb)} before the throw is out,` : `Drops ${nm(e.carrier ?? qb)}`} ${yd < 0 ? `for a loss of ${-yd}` : yd > 0 ? 'just past the line' : 'at the line'}`);

  // ---- an ordinary down ----
  const V = lp?.throwVerdict ?? null, note = noteFor(g, e, lp, before, aired);
  if (kind === 'kneel' || kind === 'spike') return card(kind === 'spike' ? 'Spike' : 'Kneel', kind === 'spike' ? 'The clock stops' : g.final ? 'That ends the game' : 'The clock keeps running', { who: team(o).lineup.QB });
  if (way === 'inc') {
    const tgt = lp?.stats?.target?.id ?? V?.r?.id ?? null;
    if (/throws it away/.test(text)) return card('Thrown away', `${nm(qb ?? e.carrier)} lives for the next down`, { who: qb ?? e.carrier, note });
    const why = !V ? '' : V.how === 'broken' || V.how === 'int' ? `Broken up${V.by ? ` by ${nm(V.by.id)}` : ''}` : V.how === 'dropped' && V.by ? `Dropped with ${nm(V.by.id)} on him` : WAY[V.how] ?? '';
    // A simulated play has only its sentence: "Pass for Kilowattrel deep downfield, broken up by Hawlucha".
    const said = text.replace(/\.$/, '').replace(/^(?:[^!]*! )?.+?'s (pass for .+?)(?: (is tipped) and| *) ?falls incomplete/, (_, p, tip) => cap(p) + (tip ? ` ${tip}` : ''));
    return card(tgt != null ? `Incomplete to ${nm(tgt)}` : 'Incomplete', why || (end?.by ? `Knocked down by ${nm(end.by.id)}` : said), { who: tgt ?? qb ?? e.carrier, note });
  }
  const who = e.carrier ?? null, stop = stopper != null ? `Tackled by ${typeof stopper === 'string' ? stopper : nm(stopper)}` : end?.how === 'out' ? 'Out of bounds' : end?.how === 'slide' ? 'He slides down' : '';
  const head = who == null ? text.split('. ')[0] : yd > 0 ? `${nm(who)} gains ${plural(yd, 'yard')}` : yd < 0 ? `${nm(who)} loses ${plural(-yd, 'yard')}` : `No gain for ${nm(who)}`;
  // How: "Around the right end", "From Polteageist", with what he broke on the way.
  const m = /^.*? (finds|runs|sneaks|scrambles|takes|keeps|pulls|is caught)([^,]*)(?:, (.*?))? for (?:no gain|\d+ yards?|a loss of \d+)\./.exec(text.replace(/^[^!]*! /, ''));
  const broke = (m?.[3] ?? '').split(/ and |, /).filter(Boolean), tackles = broke.filter((x) => /^breaks a tackle/.test(x)).length;
  const extra = !broke.length ? '' : `, ${tackles > 1 ? `breaks ${tackles} tackles` : broke[0]}`;
  let how = '';
  // (A simulated pass has only its sentence, which starts with who threw it.)
  if (caught) how = `From ${qb != null ? nm(qb) : text.replace(/^[^!]*! /, '').split(' finds ')[0]}${extra}`;
  else if (m) how = cap(`${m[1]}${m[2]}`.replace(/^runs (up|around|to)/, '$1').replace(/^runs the/, 'on the').replace(/^runs$/, `on ${OFF_PLAYS[e.off]?.name ?? 'the ground'}`)) + extra;
  return card(head, [how, stop].filter(Boolean).join('. '), { who, note });
}
// The one note under the result: a call that was close, your own read (a ball thrown to a covered
// man), a power switching on or off and what it gives him, then what a type, an ability, a size or
// the weather decided, then a milestone.
function noteFor(g, e, lp, before, aired) {
  const V = lp?.throwVerdict, R = lp?.ruling;
  if (R?.kind === 'spot') return { tag: 'Close call', text: R.said === 'a first down' ? 'A first down by inches' : 'Ruled short by inches' };
  if (R?.kind === 'goal') return { tag: 'Close call', text: 'Stopped inches from the goal line' };
  if (V && lp.user === lp.o && !lp.autoQB && V.read === 'COVERED' && !['caught', 'contested'].includes(V.how)) return { tag: 'Your read', text: `${nm(V.r.id)} was covered when you threw it` };
  const pw = (e.powers ?? [])[0];
  if (pw) return { tag: pw.on ? 'Power' : 'Power lost', text: pw.on ? `${powerLine(pw)} ${POWER_OF[pw.id].text.replace(/:.*$/, '.')}` : powerLine(pw) };
  const n = (lp?.notes ?? []).find((x) => NOTE_TAG[x.kind] && tells(lp, e, x) && !aired?.has(noteKey(x)));
  if (n) { aired?.add(noteKey(n)); return { tag: NOTE_TAG[n.kind], text: n.text }; }
  const line = boothAfter(g, e, before, []);
  return line ? { tag: '', text: line } : null;
}
// What a type, an ability or a size did is worth a line once a game for each Pokémon, and only when
// it goes with how the play came out: "rattled by Intimidate" under a completed pass says the
// opposite of what everybody saw.
const noteKey = (n) => `${n.kind}:${n.who?.id ?? n.text}`;
function tells(lp, e, n) {
  if (!n.who?.side || n.kind === 'weather') return true;
  const r = lp.result ?? {}, need = Math.min(e.toGo ?? 10, 10), yd = e.yards ?? 0;
  const won = !r.turnover && !r.incomplete && r.kind !== 'sack' && (yd >= need || yd >= 5);
  const lost = !!r.turnover || !!r.incomplete || r.kind === 'sack' || yd <= 1;
  // (A few are filed under the man they were bad for.)
  const against = /is rattled by|feels .+'s Pressure/.test(n.text);
  return (n.who.side === 'off') !== against ? won : lost;
}

// The player of the game, from the side that won: his numbers weighed by what decides games.
export function starOfGame(g) {
  let best = null;
  for (const ti of g.winner == null ? [0, 1] : [g.winner]) {
    for (const [id, s] of Object.entries(g.teams[ti].stats)) {
      const v = (s.ry ?? 0) + (s.rcy ?? 0) + (s.py ?? 0) * 0.45 + ((s.rtd ?? 0) + (s.rctd ?? 0) + (s.ptd ?? 0)) * 22 - (s.pint ?? 0) * 25 + (s.tk ?? 0) * 5 + (s.dsk ?? 0) * 24 + (s.dint ?? 0) * 40;
      if (!best || v > best.v) best = { v, id: Number(id), ti };
    }
  }
  return best && best.v > 0 ? { ...best, name: nm(best.id), line: statLine(g, best.ti, best.id) } : null;
}

// ---------- stingers ----------
// The full-screen wipe for the moments a broadcast cuts away for: touchdowns, takeaways,
// field goals, safeties, the end of a quarter, halftime and the final.
export function stingerFor(g, e, before) {
  // (A touchdown they missed: nothing goes up until the booth has had its look.)
  if (!e || /Down inside the 1\./.test(e.text ?? '')) return null;
  const o = e.team ?? before?.poss ?? g.poss;
  if (e.highlight === 'td' || (e.kind === 'score' && /TOUCHDOWN/.test(e.text))) {
    // A pick-six or a return scores for the defense.
    const scorer = before ? [0, 1].find((i) => g.score[i] - before.score[i] >= 6) ?? o : o;
    return { kind: 'td', text: e.conversion ? 'Two points' : 'Touchdown', ti: scorer };
  }
  if (e.head === 'Onside recovered') return { kind: 'to', text: 'Onside recovered', ti: g.poss };
  if (e.kind === 'turnover' || e.highlight === 'turnover') return { kind: 'to', text: /INTERCEPT/i.test(e.text) ? 'Interception' : fumbled(e) && !/Turnover on downs/.test(e.text) ? 'Fumble' : 'Turnover', ti: 1 - o };
  if (e.kind === 'score' && e.highlight === 'fg') return { kind: 'fg', text: 'Field goal', ti: o };
  if (e.kind === 'score' && /safety/i.test(e.text)) return { kind: 'fg', text: 'Safety', ti: 1 - o };
  if (e.kind === 'quarter') return g.final && e.q >= 4 ? { kind: 'final', text: 'Final', ti: g.winner } : { kind: 'quarter', text: e.head ?? `End of quarter ${e.q}`, ti: null };
  return null;
}

// ---------- the open ----------
// The card that opens a broadcast: where, when, who and the weather.
export function openCard(g, records = null) {
  const v = venueOf(g);
  const [H, A] = g.teams;
  return {
    venue: v.name, stadium: STADIUMS[v.stadium].name, time: TIMES[v.time], night: v.time === 'night', roof: v.roof,
    weather: v.roof && g.weather === 'clear' ? 'Under the roof' : WEATHER[g.weather]?.name ?? '',
    home: H, away: A, records, playoff: !!g.playoff,
  };
}
