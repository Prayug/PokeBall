// The booth: a two-man crew calling the game on the live field. Mack Rivers has the
// play-by-play: the situation before the snap and the action as it happens. Dee Hollis is the
// analyst: why the play worked, what it means for the game.
//
// A real crew talks a lot less than it could. Mack doesn't narrate every handoff and every
// five-yard catch while it happens: he calls the big moments live (the deep shot, the sack, the
// pick, the runner breaking into the open) and wraps the routine plays in one line after the
// whistle. Dee comes in after the play, not over it, and not on every snap. Both keep a memory
// of what they said, so a phrase doesn't come back for a long while and two lines in a row don't
// lean on the same words.
//
// Everything here is words only: each call returns lines ({ who, text, pri, hype }) that
// speech.js reads out and captions, so it runs in node for the tests. `pri` is how much a line
// matters (3 cuts in over anything, 2 is a live call that is stale a beat later, 1 the wrap of a
// play, 0 filler between plays); `hype` how loud the voice gets (0 to 2).
import { PLAYERS } from './ratings.js';
import { DEF_PLAYS, OFF_PLAYS, fgDistance } from './engine.js';
import { POWER_OF } from './powers.js';
import { TIMES, venueOf } from './kits.js';
import { bestMatchup } from './types.js';
import { PENALTIES } from './penalties.js';
import { DEF_SCHEMES } from './live/defense.js';
import { sideOut } from './live/kicks.js';
import { shownOpen } from './live/passing.js';
import { aOrAn, caughtIn, flagText, fumbled, playerToWatch, stopperOf, wayOf } from './broadcast.js';

export const CREW = {
  pbp: { name: 'Mack Rivers', role: 'Play-by-play' },
  color: { name: 'Dee Hollis', role: 'Analyst' },
};

const nm = (id) => PLAYERS[id]?.name ?? 'the ball carrier';
const known = (id) => id != null && !!PLAYERS[id];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('ch') ? 'es' : 's'}`;
const ORD = ['', 'First', 'Second', 'Third', 'Fourth'];
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
const say = (n) => (n >= 0 && n <= 10 ? NUM[n] : String(n));
const yardsSay = (n) => `${say(n)} yard${n === 1 ? '' : 's'}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// What a defense's call does: who it sends besides the line, and whether the others guard areas or men.
const blitzers = (def) => DEF_SCHEMES[def]?.blitz ?? [];
const isZone = (def) => !!DEF_SCHEMES[def]?.zones && !DEF_SCHEMES[def].manUnder;
const LINEBACKERS = ['OLB', 'MLB'];
// The routes that end with the receiver standing still.
const SITS = ['curl', 'hitch', 'stick', 'comeback', 'snag'];
const TWO_HIGH = /^(cover2|tampa2|cover4|cover6|prevent)$/;
// A yard line the way a booth says it: "the twenty-three", "the five", "midfield".
function yardWord(n) {
  n = Math.round(Math.abs(n));
  if (n <= 10) return NUM[n];
  if (n < 20) return TEENS[n - 10];
  const t = Math.floor(n / 10), o = n % 10;
  return o ? `${TENS[t]}-${NUM[o]}` : TENS[t] || String(n);
}
function hereLine(g, spot = g.spot) {
  spot = Math.round(spot);
  if (spot <= 0 || spot >= 100) return 'the goal line';
  if (spot === 50) return 'midfield';
  return `the ${yardWord(spot < 50 ? spot : 100 - spot)}`;
}
// Where the offense has the ball, for the down and distance: "on their own 25", "at the Cerulean 30".
function ballOn(g, o) {
  const s = Math.round(g.spot);
  if (s === 50) return 'at midfield';
  return s < 50 ? `on their own ${s}` : `at the ${g.teams[1 - o].name} ${100 - s}`;
}
// The yard line `x` yards past the line of scrimmage on a live play.
const fieldAt = (lp, x) => hereLine(lp.g, lp.spot + (x ?? 0));

// ---------- the crew's memory ----------
// One booth per game: the lines it has said (so a phrase doesn't come back soon), the words of
// the last few lines (so the next one doesn't lean on them), the flow of the game, and what has
// been said on the play in progress. Also when it last looked at the clock, whose numbers it gave,
// which fouls it has explained, how often it spoke of the weather, and whether it signed off.
export function createBooth(seed = 1) {
  return { seed: (seed >>> 0) || 1, recent: new Map(), history: [], words: [], streak: { ti: null, n: 0, kind: '' }, play: null, fillers: 0, plays: 0, colorAt: -9,
    clockAt: -9, told: new Map(), fouls: new Set(), weather: 0, kneels: 0, signed: false };
}
function rnd(B) {
  // mulberry32: the booth's own dice, so a seeded game is called the same way every time.
  let t = (B.seed = (B.seed + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// The words that make a line sound like the last one: lower-case words of four letters or more
// (names and team names are capitalised, and short words are glue).
const STOP = new Set(['that', 'this', 'with', 'they', 'them', 'their', 'there', 'have', 'from', 'into', 'just', 'what', 'here', 'right', 'down', 'yards', 'yard', 'ball']);
const wordsOf = (t) => (String(t).match(/\b[a-z][a-z'-]{3,}\b/g) ?? []).filter((w) => !STOP.has(w));
// One of `opts`: never one used for this kind of line lately, never one the booth said in the
// last stretch of the game, and the one sharing the fewest words with the last few lines.
function pick(B, key, opts) {
  opts = opts.filter(Boolean);
  if (!opts.length) return '';
  const used = B.recent.get(key) ?? [];
  let pool = opts.filter((o) => !used.includes(o) && !B.history.includes(o));
  if (!pool.length) pool = opts.filter((o) => !used.includes(o));
  if (!pool.length) pool = opts;
  const recentW = new Set(B.words.flat());
  const score = (o) => wordsOf(o).filter((w) => recentW.has(w)).length;
  const best = Math.min(...pool.map(score));
  pool = pool.filter((o) => score(o) === best);
  const o = pool[Math.floor(rnd(B) * pool.length)];
  used.push(o);
  if (used.length > Math.max(1, Math.min(8, opts.length - 1))) used.shift();
  B.recent.set(key, used);
  return o;
}
const line = (who, text, pri = 1, hype = 0) => (text ? { who, text: text[0].toUpperCase() + text.slice(1), pri, hype } : null);
const pbp = (text, pri, hype) => line('pbp', text, pri, hype);
const color = (text, pri = 0, hype = 0) => line('color', text, pri, hype);

// Team abbreviations in the game's own text ("PAL 29") as names a voice reads well.
function spoken(g, text) {
  if (!text) return text;
  // (A team you named yourself may be short for anything, ":-)" too.)
  for (const t of g.teams) if (t.abbr) text = text.replace(new RegExp(`${/^\w/.test(t.abbr) ? '\\b' : ''}${t.abbr.replace(/[^A-Za-z0-9]/g, '\\$&')}${/\w$/.test(t.abbr) ? '\\b' : ''}`, 'g'), () => t.name);
  return text.replace(/\bTD\b/g, 'touchdown').replace(/\s+/g, ' ').trim();
}
// The lines a call hands back: spoken forms, nothing the booth said a moment ago, and the memory
// updated.
function finish(B, g, lines) {
  const out = [];
  for (const l of lines) {
    if (!l) continue;
    const text = spoken(g, l.text);
    if (!text) continue;
    if (l.pri < 3 && B.history.slice(-12).includes(text)) continue;
    out.push({ ...l, text });
    B.history.push(text);
    if (B.history.length > 60) B.history.shift();
    B.words.push(wordsOf(text));
    if (B.words.length > 4) B.words.shift();
  }
  return out;
}
function scoreLine(g) {
  const [h, a] = g.score;
  const H = g.teams[0], A = g.teams[1];
  if (h === a) return h === 0 ? 'Still scoreless' : `Tied at ${h}`;
  const [w, l, W] = h > a ? [h, a, H] : [a, h, A];
  return `${W.name} ${w}, ${(W === H ? A : H).name} ${l}`;
}
const clockWords = (s) => {
  s = Math.max(0, Math.round(s));
  const m = Math.floor(s / 60), r = s % 60;
  if (!m) return plural(r, 'second');
  return r ? `${m}:${String(r).padStart(2, '0')}` : plural(m, 'minute');
};
const QUARTER = ['', 'first quarter', 'second quarter', 'third quarter', 'fourth quarter', 'overtime'];
// How the weather plays, in words a crew would use (never the game's numbers).
const WEATHER_TALK = {
  rain: ['The rain is coming down, and ball security is going to be a story today.', 'Wet ball, slick turf. You have to hold onto it with two hands in this.', 'Watch the footing out there. Nobody cuts the way he wants to in the rain.'],
  sun: ['That sun is brutal today. Tracking the deep ball into it is not easy.', 'Hot one out there. Watch the receivers fighting the glare on the deep ball.', 'You look up for the ball, and all you see is sun.'],
  sand: ['This sandstorm is a factor. It wears everybody down, except the ones who grew up in it.', 'Tough conditions with the sand blowing. Conditioning matters in a game like this.', 'You breathe that sand in all game long. Watch who still has legs at the end.'],
  hail: ['Snow coming down, and you can see the players slowing late in the down.', 'Brutal conditions. Everybody out there is going to feel this one tomorrow.', 'It takes a lot out of you to run in this snow.'],
};
// A word about it, three times a game at the most, and only where there is any: not under a roof,
// and no sun at night.
function weatherTalk(B, g) {
  const v = venueOf(g);
  return v.roof || B.weather >= 3 || (g.weather === 'sun' && v.time === 'night') ? [] : WEATHER_TALK[g.weather] ?? [];
}
const weathered = (B, text) => { if (Object.values(WEATHER_TALK).some((l) => l.includes(text))) B.weather++; return text; };

// ---------- the open ----------
export function openLines(B, g) {
  const v = venueOf(g), day = v.time !== 'night' && v.time !== 'dusk';
  const [H, A] = g.teams;
  const when = day ? 'Good afternoon' : 'Good evening';
  const wx = v.roof && g.weather === 'clear' ? `indoors ${day ? 'today' : 'tonight'}` : g.weather === 'clear' ? `and it is a beautiful ${day ? 'day' : v.time === 'dusk' ? 'evening' : 'night'} for football` : 'and the weather is going to be part of this one';
  // (On neutral ground nobody is at home, and nobody visits.)
  const place = g.neutral ? 'a neutral field' : v.name;
  const out = [pbp(pick(B, 'open', [
    `${when} everybody, and welcome to ${place}. I'm ${CREW.pbp.name}, alongside ${CREW.color.name}, ${wx}. The ${A.name} ${g.neutral ? 'meet' : 'visit'} the ${H.name}.`,
    `${when} and welcome to ${TIMES[v.time] === 'Prime time' ? 'prime time ' : ''}football from ${place}. ${CREW.pbp.name} here with ${CREW.color.name}. It's the ${A.name} and the ${H.name}.`,
  ]), 1, 1)];
  const key = keyMatchup(g);
  const star = playerToWatch(g, 0);
  out.push(color(key ? pick(B, 'openkey', [
    `Thanks, Mack. The matchup I'm watching: ${key}.`,
    `Mack, this one could come down to ${key}.`,
  ]) : star ? `Thanks, Mack. Keep an eye on ${star.name} for the ${H.name}. Everything they do runs through him.` : '', 1));
  if (g.playoff) out.push(pbp('And remember, this is the playoffs. Lose, and your season is over.', 1));
  return finish(B, g, out);
}
// The biggest type edge on the field, said like a football matchup.
function keyMatchup(g) {
  let best = null;
  for (const [o, d] of [[0, 1], [1, 0]]) {
    const O = g.teams[o].lineup, D = g.teams[d].lineup;
    for (const [os, ds, what] of [['WR1', 'CB1', 'out wide'], ['WR2', 'CB2', 'on the outside'], ['RB', 'MLB', 'between the tackles'], ['TE', 'SS', 'over the middle'], ['LT', 'LE', 'in the trenches'], ['RT', 'DE', 'in the trenches']]) {
      const a = O[os], b = D[ds];
      if (a == null || b == null) continue;
      const m = bestMatchup(PLAYERS[a], PLAYERS[b]);
      if (m.mult > 1 && (!best || m.mult > best.m)) best = { m: m.mult, a, b, what };
    }
  }
  if (!best) return '';
  return `${nm(best.a)} against ${nm(best.b)} ${best.what}. That's a type mismatch, and you'd better believe they'll go after it`;
}

// ---------- before the snap ----------
// Mack sets the scene (not on every routine snap); now and then Dee adds what to watch.
export function presnapLines(B, g, lp) {
  if (!g || !lp || g.final) return [];
  return finish(B, g, presnapRaw(B, g, lp));
}
function presnapRaw(B, g, lp) {
  B.play = { lp, said: new Set(), calls: 0, marks: new Set(), deep: false };
  const o = lp.o, T = g.teams[o];
  const out = [];
  const lead = g.score[o] - g.score[1 - o];
  const late = (g.quarter === 2 || g.quarter >= 4) && g.clock <= 120;
  const kick = nm(lp.kicker?.id);
  if (lp.kick?.ko) {
    out.push(pbp(lp.play?.onside ? pick(B, 'onside', [`Everybody bunched up on one side. The ${T.name} are going to try the onside kick.`, 'Hands team is on the field. Here comes the onside try.']) : pick(B, 'ko', [
      `${kick} will kick it off for the ${T.name}.`,
      `The ${T.name} kick it off, ${kick} with the boot.`,
      `${kick} sets the ball on the tee.`,
      `Kickoff team is out there for the ${T.name}.`,
      `${kick} to kick it off.`,
    ]), 1));
    return out;
  }
  if (lp.kick) {
    const fourth = g.down === 4;
    if (lp.kind === 'punt') out.push(pbp(pick(B, 'punt', [
      `${fourth ? 'Fourth down, and the' : 'The'} punt team comes on. ${kick} is back to kick.`,
      `They'll punt it away. ${kick} deep for the ${T.name}.`,
      fourth ? `Fourth down, ${kick} back to punt from ${hereLine(g)}.` : '',
      `${kick} is back to punt from ${hereLine(g)}.`,
    ]), 1));
    else if (lp.kind === 'xp') out.push(pbp(pick(B, 'xp', [`${kick} on for the extra point.`, `Here's the point after, ${kick} to kick.`, `${kick} lines up the extra point.`]), 1));
    else {
      const dist = fgDistance(g);
      out.push(pbp(pick(B, 'fg', [`${kick} on for ${aOrAn(dist).toLowerCase()} ${dist}-yard try.`, `Field goal unit is out. ${kick}, from ${dist} yards.`, `${kick} will try it from ${dist}.`]), 1));
      if (late && lead <= 0 && lead >= -3) out.push(color(lead === -3 ? 'This is to tie it, Mack. No pressure at all.' : g.quarter >= 5 ? 'Make this one, and the game is over.' : 'This is for the lead, Mack. Big kick.', 1, 1));
      else if (dist >= 50) out.push(color(dist >= 55 ? "That's at the edge of his range. He needs to hit it clean." : "Long way. He'll need all of it.", 0));
    }
    return out;
  }
  if (g.phase === 'pat') {
    out.push(pbp(pick(B, 'two', ['They are going for two!', `The ${T.name} are going to go for two here.`]), 1, 1));
    return out;
  }
  const goal = g.spot + g.toGo >= 100;
  const dd = `${ORD[g.down]} and ${goal ? 'goal' : g.toGo === 1 ? 'one' : say(g.toGo)}`;
  const where = ballOn(g, o);
  const qb = known(T.lineup.QB) ? nm(T.lineup.QB) : 'the quarterback';
  const big = g.down >= 3 || late || g.spot >= 80;
  // A routine first or second down gets the down and distance only about half the time.
  if (big || rnd(B) < 0.5) {
    let head = '';
    // (The clock and what they need: once it matters, then every few plays and on the last ones, not before every snap.)
    if (late && (B.plays - B.clockAt >= 3 || g.clock <= 15)) {
      const under = g.clock < 120;
      if (g.quarter >= 4 && lead < 0) head = pick(B, 'latepre', [`${clockWords(g.clock)} to go, and the ${T.name} need ${lead >= -3 ? 'a field goal' : lead >= -8 ? 'a touchdown' : lead >= -16 ? 'two scores' : 'a miracle'}.`, under ? `Under two minutes, the ${T.name} down ${-lead}.` : '']);
      else if (g.quarter === 2) head = pick(B, 'halfpre', [`${clockWords(g.clock)} left in the half.`, under ? 'Inside two minutes before halftime.' : '']);
      if (head) B.clockAt = B.plays;
    }
    const tail = goal ? '' : g.down >= 3 && g.toGo <= 1 ? pick(B, 'needs', ['They need a yard.', 'Just a yard to go.', 'Short yardage.', 'One yard is all they need.'])
      : g.down >= 3 && g.toGo >= 8 ? pick(B, 'needl', ['Long way to go.', 'An obvious passing down.', 'That is a lot of ground to make up.']) : '';
    out.push(pbp([head, pick(B, 'dd', [
      `${dd} ${where}.`,
      `${dd} for the ${T.name} ${where}.`,
      `${T.name} ball, ${dd.toLowerCase()} ${where}.`,
      `${dd}. ${qb} brings them to the line.`,
      g.down === 1 && !goal ? `${qb} and the ${T.name} offense, ${dd.toLowerCase()} ${where}.` : '',
      goal ? `${dd} from the ${yardWord(100 - g.spot)}.` : '',
    ]), tail].filter(Boolean).join(' '), 1));
  }
  // The analyst: only on the big downs, now and then, and not right after he spoke.
  if (big && B.plays - B.colorAt >= 2 && rnd(B) < 0.5) {
    const c = presnapColor(B, g, lp, { lead, late, goal });
    if (c) { out.push(color(c, 1)); B.colorAt = B.plays; }
  }
  return out;
}
function presnapColor(B, g, lp, { lead, late, goal }) {
  const o = lp.o, T = g.teams[o], D = g.teams[lp.d];
  const opts = [];
  // (Behind with the clock running out they have no choice; at any other time it is one.)
  if (g.down === 4) opts.push(...(lead < 0 && g.quarter >= 4 && g.clock <= 300 ? ['They have to go for it here. The whole game might ride on this snap.'] : ['They are going for it on fourth down. Gutsy call.', 'No kick here. They want this first down.']));
  if (g.down === 3) {
    const [tries, made] = T.team?.third ?? [0, 0];
    if (tries >= 3 && made / tries >= 0.5) opts.push(`They have been good on third down today, ${made} of ${tries}.`);
    else if (tries >= 3 && made / tries < 0.34) opts.push(`Third down has been a problem for them. Just ${made} of ${tries}.`);
    if (g.toGo >= 8) opts.push(`Third and long. The ${D.name} can pin their ears back and get after the quarterback.`, 'Watch for a disguised blitz here. Show one look, play another.');
    else if (g.toGo <= 2) opts.push('Short yardage. Whoever wins up front wins this down.', 'Everybody in the building knows they need a push up front.');
    else opts.push("Third and manageable. They've got the whole playbook available here.");
  }
  if (goal && g.spot >= 95) opts.push('Goal line. No room to throw it down here, it comes down to the big guys up front.');
  else if (g.spot >= 80) opts.push('Red zone. The field shrinks, and those throwing windows get tight.', late && g.quarter >= 4 && lead <= 0 && lead >= -3 ? '' : "You've got to come away with seven down here. Three is a win for the defense.");
  if (late && lead < 0) opts.push(g.timeouts?.[o] > 0 ? 'Clock management matters now. Get out of bounds, use your timeouts wisely.' : 'No timeouts left. They have to get out of bounds to stop the clock.');
  else if (late && g.quarter >= 4 && lead > 0) opts.push('Keep the ball in bounds, keep the clock running. That is the job now.');
  if (B.streak.n >= 3 && B.streak.ti != null) opts.push(B.streak.kind === 'stop' ? `The ${g.teams[B.streak.ti].name} defense has been all over it. ${cap(say(B.streak.n))} straight stops.` : `The ${g.teams[B.streak.ti].name} have all the momentum right now.`);
  const tw = playerToWatch(g, o);
  const s = tw ? T.stats?.[tw.id] : null;
  if (s && s.py >= 150 && (s.pint ?? 0) <= 1) opts.push(`${tw.name} is dealing today, ${s.py} yards through the air.`);
  else if (s && s.ry + s.rcy >= 60) opts.push(`${tw.name} has been the story, ${s.ry + s.rcy} yards from scrimmage.`);
  return opts.length ? pick(B, 'precolor', opts) : '';
}

// ---------- during the play ----------
// One live event: Mack's call for it, or nothing. The big moments always get a call; the routine
// ones (a short throw, a plain handoff) only sometimes, and the play gets a few calls at most:
// the speech queue drops a call the play has already run past, and a crew that says everything
// talks over itself.
export function liveLine(B, lp, e) {
  const P = B.play?.lp === lp ? B.play : (B.play = { lp, said: new Set(), calls: 0, marks: new Set(), deep: false });
  const ln = liveRaw(B, P, lp, e);
  if (!ln) return null;
  if (ln.pri < 3 && P.calls >= 3) return null;
  P.calls++;
  return finish(B, lp.g, [ln])[0] ?? null;
}
function liveRaw(B, P, lp, e) {
  const who = e.who, other = e.other;
  const n = who ? nm(who.id) : '', m = other ? nm(other.id) : '';
  const once = (k) => { if (P.said.has(k)) return false; P.said.add(k); return true; };
  const some = (p) => rnd(B) < p;
  switch (e.kind) {
    case 'handoff': {
      const dir = lp.play?.dir;
      // A trick gives nothing away on its first exchange: a reverse is called when the second man has it.
      if (lp.play?.trick) return dir === 'reverse' && who?.slot !== 'RB' && once('handoff') ? pbp(pick(B, 'handoff-reverse', [`Reverse! ${n} takes it back the other way.`, `Reverse! ${n} comes back the other way.`]), 2, 1) : null;
      if (!once('handoff')) return null;
      const call = {
        counter: [`Counter, ${n} cuts back against the grain.`, `Misdirection, and ${n} has it going the other way.`],
        toss: [`Toss to ${n}, racing for the corner.`, `Pitch to ${n}, he wants the edge.`],
        sweep: [`Sweep, ${n} with linemen pulling in front.`],
        draw: [`Draw play! ${n} on the delayed handoff.`, `Shows pass, and it's a draw to ${n}.`],
        read: [`Zone read, he gives it to ${n}.`],
        outside: [`${n} stretching it toward the sideline.`],
        power: [`${n} off tackle behind the pulling guard.`],
        jet: [`Jet sweep, ${n} at full speed around the end.`],
      }[dir];
      // A run with a name of its own is mostly called by it; a plain inside run only now and then.
      if (!some(call ? 0.75 : 0.3)) return null;
      return pbp(pick(B, `handoff-${dir ?? 'run'}`, call ?? [`Handoff, ${n}.`, `Give to ${n}.`, `${n} takes the handoff.`]), 2);
    }
    // (Pulled to be thrown, the ball is not kept: the throw is the call.)
    case 'keep': return !lp.play?.rpo && once('keep') ? pbp(pick(B, 'keep', [`He pulls it! ${n} keeps!`, `Fakes the give, and ${n} keeps it himself!`]), 2, 1) : null;
    case 'scramble': return once('scramble') ? pbp(pick(B, 'scramble', [
      `${n} takes off!`, `${n} tucks it and runs!`, `${n} pulls it down and runs!`,
      freeRush(lp, who) < 3.5 ? `Pocket breaks down, and ${n} takes off!` : '',
      openMen(lp) ? '' : 'Nobody open, so he tucks it and goes!',
    ]), 2, 1) : null;
    case 'throw': {
      if (!once('throw')) return null;
      // (Thrown away on purpose: that it falls incomplete is no news then.)
      if (!other) { P.said.add('inc'); return pbp(pick(B, 'away', ['Nothing there, and he throws it away.', 'He gets rid of it out of bounds.', 'He throws it away and lives for the next down.']), 2); }
      const r = lp.players.find((p) => p.side === 'off' && p.id === other.id) ?? other, F = lp.thrown;
      // Where it comes down, in yards past the line: that is what makes a throw a deep one, not where he is by now.
      const land = F?.tx ?? r.x ?? 0;
      P.route = r.routeName ?? '';
      P.deep = land >= 15;
      P.stood = !lp.play?.boot && Math.abs(F?.sy ?? 9) < 5;
      const screen = ['screen', 'bubble'].includes(P.route);
      if (P.deep) return pbp(pick(B, 'deep', [
        land >= 20 ? `Here's the shot downfield, for ${m}!` : '',
        land >= 22 ? `${n} lets it fly, ${m} is going deep!` : '',
        land >= 22 ? `${n} puts it up for ${m}!` : '',
        lp.play?.pa ? `Play-action, he sets, and fires deep for ${m}!` : land >= 22 ? `${n} airs it out for ${m}!` : '',
        hasStep(lp, r) ? `Deep ball, ${m} has a step!` : '',
        `${n} goes downfield for ${m}!`,
        `${n} looks for ${m} downfield!`,
        land >= 20 ? `A long one for ${m}!` : '',
        Math.abs(F?.ty ?? 0) >= 17 ? `Down the sideline for ${m}!` : '',
        F && Math.abs(F.ty) <= 7 ? `Deep over the middle for ${m}!` : '',
      ]), 2, 1);
      if (screen) return some(0.6) ? pbp(pick(B, 'screen', [P.route === 'screen' ? `Screen pass to ${m}, and he's got blockers.` : '', P.route === 'screen' ? `They set up the screen for ${m}.` : '', `Quick screen to ${m}.`]), 2) : null;
      if (lp.play?.boot) return some(0.6) ? pbp(pick(B, 'boot', [`Bootleg, ${n} rolls out, throws for ${m}.`, `Play-action, he's on the move, looking for ${m}.`]), 2) : null;
      if (freeRush(lp, who) < 2.5 && some(0.6)) return pbp(pick(B, 'heat', [`Under pressure, he gets it off to ${m}.`, `Throws with a man in his face, for ${m}.`]), 2);
      // A routine short throw: let the wrap tell it, most of the time.
      if (!some(0.25)) return null;
      const route = P.route === 'slant' ? `Quick slant for ${m}.` : P.route === 'out' ? `Quick out to ${m}.` : P.route === 'seam' ? `Up the seam for ${m}.` : ['shallow', 'drag', 'cross', 'over', 'dig'].includes(P.route) ? `${m} on the crosser.` : '';
      return pbp(pick(B, 'throw', [route, route, `${n} throws for ${m}.`, `Looking for ${m}.`, other.slot === 'RB' && land < 5 ? `Checks it down to ${m}.` : `${n} fires for ${m}.`]), 2);
    }
    case 'catch': {
      if (lp.kick) return once('kcatch') ? pbp(pick(B, 'kcatch', [`${n} fields it and brings it out.`, `${n} takes it, here comes the return.`, `${n} gathers it in and goes.`, `${n} has it, and he is off.`]), 2, 1) : null;
      if (!once('catch')) return null;
      P.at = catchLook(lp, who);
      const x = lp.catchX ?? who?.x ?? 0;
      if (P.deep) return pbp(pick(B, 'deepcatch', [
        x >= lp.goalX ? `Caught! ${n} has it in the end zone!` : `Caught! ${n} hauls it in at ${fieldAt(lp, x)}!`,
        `What a grab by ${n}!`,
        `${n} has it!`,
        `Caught by ${n}!`,
        who?.jump != null ? `${n} goes up and gets it!` : '',
        // (Over the top is behind everybody.)
        lp.players.some((q) => q.side === 'def' && q.x > x + 0.5) ? '' : `He's got it! ${n} over the top!`,
      ]), 3, 2);
      if (Math.abs(lp.catchAt?.y ?? who?.y ?? 0) > 24.65 && some(0.5)) return pbp(pick(B, 'scatch', [`${n} gets a foot down on the sideline.`, "Toe tap, and he's got it."]), 2);
      return null;
    }
    case 'int': return once('int') ? pbp(pick(B, 'int', [
      // (He cut in front of the man it was for, or he was simply where it came down.)
      ...(inFront(lp, who, other) ? [`Intercepted! ${n} jumps the route!`, `Picked off! ${n} undercuts it!`] : []),
      `Intercepted, ${n}! The quarterback never saw him!`,
      `Picked off by ${n}!`,
      `Intercepted! ${n} has it!`,
    ]), 3, 2) : null;
    case 'incomplete': {
      if (!once('inc')) return null;
      const t = e.text || '';
      // (Tipped at the line: that was the call.)
      if (P.said.has('tip')) return some(0.5) ? pbp('Falls incomplete.', 2) : null;
      if (/ is dropped/.test(t)) {
        // (With a man draped on him it was no easy one.)
        const hard = / draped on /.test(t);
        return pbp(pick(B, 'drop', ['Dropped!', `Right through the hands of ${n}.`, "He can't hang on!", `${n} lets it get away.`, 'On the hands, and off.',
          hard ? `${n} can't hold on with a man on him.` : 'Dropped! Hit him right in the hands.', hard ? '' : 'Should have had it. Dropped.']), 2, 1);
      }
      if (/broken up by|gets a hand on/.test(t) && other) return pbp(pick(B, 'pbu', [`Broken up by ${m}!`, `${m} gets a hand in there!`, `Knocked away by ${m}.`, `${m} knocks it down!`]), 2, 1);
      if (/out the back/.test(t)) return pbp('Out the back of the end zone, incomplete.', 2);
      if (/sails out/.test(t)) return pbp(pick(B, 'incout', ['Out of bounds, incomplete.', 'That one sails out of bounds.']), 2);
      const miss = missedBy(lp, who);
      return pbp(pick(B, 'inc', ['Incomplete.', 'Falls incomplete.', 'Off target, incomplete.', miss.far > 1.2 ? 'Overthrown.' : '', miss.far > 1.2 ? `Too long for ${n}.` : '', miss.far < -1.2 ? 'Short of him, incomplete.' : '', miss.lead < -0.8 ? 'Thrown behind him, incomplete.' : '', miss.by > 4.5 ? 'Nobody there.' : '', 'Out of his reach.']), 2);
    }
    // (A hand on it at the line of scrimmage. Farther down it is the man who broke it up: his name comes with the incompletion.)
    case 'deflect': return (who?.x ?? 9) < 2.5 && lp.thrown && Math.hypot(who.x - lp.thrown.sx, who.y - lp.thrown.sy) < 8.5 && once('tip') ? pbp(pick(B, 'tip', ['Tipped at the line!', 'Batted down!', 'Got a finger on it!', `Tipped by ${n}!`]), 2, 1) : null;
    case 'broken': {
      if (!once('broken')) return null;
      const how = /trucks|runs over/.test(e.text) ? 'truck' : /spins/.test(e.text) ? 'spin' : /jukes/.test(e.text) ? 'juke' : 'shake';
      return pbp(pick(B, `brk-${how}`, {
        truck: [`${n} runs right over him!`, `Oh, ${n} just trucked him!`, `${n} lowers the shoulder and runs through him!`],
        spin: ['Spin move, and he gets away!', `${n} spins out of the tackle!`, `${n} spins away from ${m}!`],
        juke: [`${n} makes him miss!`, `Oh, what a cut by ${n}!`, `${m} grabs nothing but air!`],
        shake: [`${n} breaks a tackle!`, 'He shakes off the tackler!', `${n} slips out of it!`, `${n} stays on his feet!`, 'Broken tackle!', `${n} bounces off the hit!`, `${m} had him, and ${n} gets away!`, 'And he keeps going!'],
      }[how]), 2, 1);
    }
    case 'ghost': return once('ghost') ? pbp(pick(B, 'ghost', [`${n} goes right through him! You can't tackle a ghost!`, `${n} phases right through the tackle!`]), 2, 2) : null;
    case 'slip': return once('slip') && some(0.5) ? pbp(pick(B, 'slip', [`${n} loses his footing!`, `${n} slips!`]), 2) : null;
    case 'bighit': return once('bighit') && some(0.6) ? pbp(pick(B, 'bighit', ['Boom! What a shot!', `What a hit by ${n}!`, `${n} delivers the blow!`, `Oh, ${n} unloads on him!`]), 2, 2) : null;
    case 'sack':
      if (!once('sack')) return null;
      // (What Dee needs to say why, after the whistle.)
      P.sack = { slot: who?.slot, t: lp.t, open: openMen(lp) };
      return pbp(pick(B, 'sack', [
        `${n} gets home! Sacked!`,
        `Down goes the quarterback! ${n} with the sack!`,
        `Pressure, and he's sacked! ${n} got him!`,
        ['LE', 'DE', 'OLB'].includes(who?.slot) ? `${n} off the edge, and that's a sack!` : '',
      ]), 3, 2);
    case 'flag': return once('flag') ? pbp(pick(B, 'flag', ['Flag on the play.', "There's a flag down.", 'Yellow flag is out.']), 2, 1) : null;
    case 'power':
      if (!who?.power || !once(`pw:${who.id}`)) return null;
      return pbp(pick(B, 'power', [`${who.power.name}! ${n}!`, `There's ${who.power.name} from ${n}!`]), 3, 2);
    // (Under way is what the first kick of a game gets it.)
    case 'kickoff': return once('kickoff') ? pbp(pick(B, 'kickoff', lp.g.quarter === 1 && !lp.g.drives.length ? [`${n} approaches, and we are underway.`] : ['And the kick is away.', `${n} puts his foot into it, and the kick is away.`, 'Here is the kickoff.', 'Off the tee, end over end.', `${n} gets into it.`, `${n} sends it away.`]), 2, 1) : null;
    case 'punt': return once('puntk') ? pbp(pick(B, 'puntk', ['Snap is back, and the punt is away.', (lp.kick?.F?.tx ?? 0) >= 40 ? `${n} gets it off. High and deep.` : `${n} gets it away.`, 'Protection holds, the punt is away.', `${n} sends it away.`]), 2, 1) : null;
    case 'fgkick': return once('fgk') ? pbp(pick(B, 'fgk', ['The snap, the hold, the kick is up...', 'Clean snap, hold is down, here is the kick...', 'The kick is on the way...', 'Here it is...', 'The kick...', 'Down, and kicked...']), 2, 1) : null;
    case 'fg_good': {
      if (!once('fgres')) return null;
      const wide = Math.abs(lp.kick?.F?.ty ?? 9), far = fgDistance(lp.g);
      return pbp(pick(B, 'fggood', ["It's good!", 'And that is good.', 'Through.', wide < 1 ? 'Right down the middle. It is good!' : '', wide < 1.5 ? "Split the uprights. It's good!" : '', lp.kind !== 'xp' && far >= 40 ? "Plenty of leg. It's good!" : '']), 3, 2);
    }
    case 'fg_miss': {
      if (!once('fgres')) return null;
      // Which side it went by, or that it never got there. (Right is to the right of the man who kicked it.)
      const F = lp.kick?.F;
      return pbp(!F ? "It's no good!" : F.zc < 3.33 ? 'Short, and no good!' : F.ty > 0 ? "Wide right! It's no good!" : "Wide left! It's no good!", 3, 2);
    }
    case 'block': return once('block') ? pbp(pick(B, 'block', ['Blocked! It is blocked!', `${n} gets a hand on it! Blocked!`]), 3, 2) : null;
    case 'fair': return once('fair') ? pbp(`Fair catch, ${n}.`, 2) : null;
    case 'downed': return once('downed') ? pbp('Downed by the coverage team.', 2) : null;
    case 'fake': return once('fake') ? pbp(pick(B, 'fake', ["It's a fake!", 'Fake! They are running a fake!']), 3, 2) : null;
    case 'recover': return once('recover') ? pbp(pick(B, 'recover', [`${n} recovers!`, lp.fumble?.by && lp.fumble.scoop ? `${n} picks it up!` : lp.fumble?.by ? `${n} falls on it!` : '']), 3, 2) : null;
    default: return null;
  }
}
// ---------- what the crew sees while it talks ----------
// How near the closest rusher nobody is blocking is to the passer.
const freeRush = (lp, qb) => Math.min(99, ...lp.players.filter((q) => q.side === 'def' && !q.eng && !q.downed).map((q) => Math.hypot(q.x - (qb?.x ?? 0), q.y - (qb?.y ?? 0))));
// How many of his receivers are open right now (to a person who throws: how many are green).
const openMen = (lp) => lp.players.filter((q) => q.side === 'off' && q.role === 'route' && shownOpen(q) === 'OPEN').length;
// Whether the receiver is nearer to where the ball comes down than everybody who could stop him.
function hasStep(lp, r) {
  const F = lp.thrown;
  if (F?.tx == null) return false;
  const far = (q) => Math.hypot(q.x - F.tx, q.y - F.ty), his = far(r);
  return lp.players.every((q) => q.side !== 'def' || far(q) > his + 0.8);
}
// Where a ball was caught among the men in coverage: whether one of them was nearer the line than
// that and one deeper, or nobody at all was deeper, and whether the catcher had room.
function catchLook(lp, r) {
  const x = lp.catchAt?.x ?? r?.x ?? 0, y = lp.catchAt?.y ?? r?.y ?? 0, D = lp.players.filter((q) => q.side === 'def' && !q.downed);
  const near = (s, slots) => D.some((q) => (q.x - x) * s > 1 && Math.abs(q.y - y) < 12 && slots.test(q.slot));
  return { free: D.every((q) => Math.hypot(q.x - x, q.y - y) > 2), last: D.every((q) => q.x < x), under: near(-1, /./), over: near(1, /./), corner: near(-1, /^CB/), safety: near(1, /^[FS]S$/), backer: near(-1, /LB$/) };
}
// Whether the thief stood between the passer and the man the ball was for.
function inFront(lp, d, r) {
  const F = lp.thrown;
  if (F?.sx == null || !d || !r) return false;
  const L = Math.hypot(r.x - F.sx, r.y - F.sy) || 1;
  return ((r.x - d.x) * (r.x - F.sx) + (r.y - d.y) * (r.y - F.sy)) / L > 0.3;
}
// A throw nobody touched, against the man it was for: how far past him it came down (below zero:
// short of him), whether in front of him or behind him the way he runs, and how far off in all.
function missedBy(lp, r) {
  const F = lp.thrown;
  if (F?.sx == null || !r) return { far: 0, lead: 0, by: 0 };
  const dx = F.tx - r.x, dy = F.ty - r.y, L = Math.hypot(F.tx - F.sx, F.ty - F.sy) || 1, v = Math.hypot(r.vx ?? 0, r.vy ?? 0);
  return { far: (dx * (F.tx - F.sx) + dy * (F.ty - F.sy)) / L, lead: v > 1.5 ? (dx * r.vx + dy * r.vy) / v : 0, by: Math.hypot(dx, dy) };
}

// While a kickoff or a punt hangs, one call of where it is coming down.
function kickSpotLine(B, lp) {
  const K = lp.kick, F = K?.F;
  if (!F || K.onside || K.stage !== 'air' || lp.ball?.state !== 'air' || !(K.ko || K.punt)) return null;
  const P = B.play?.lp === lp ? B.play : null;
  if (!P) return null;
  const age = lp.t - F.t0;
  if (age < 0.35 || age > 1.5 || P.marks.has('kickspot')) return null;
  P.marks.add('kickspot');
  const g = lp.g;
  const from = K.ko ? (g.spot || 35) : g.spot;
  const abs = from + F.tx;
  if (abs >= 100 && K.punt && sideOut(lp, F) != null) return pbp(pick(B, 'kcorner', ['That one is headed for the corner.', 'He is going for the corner with it.']), 2, 1);
  if (abs >= 100) return pbp(pick(B, 'kspot', ['High and deep, into the end zone.', 'That one is headed for the end zone.', 'It is carrying all the way to the end zone.']), 2, 1);
  const their = Math.round(100 - abs);
  // (A short punt from deep in his own end comes down on his own side of the field: no yard line to look at.)
  if (their > 55) return null;
  return pbp(their >= 45 ? 'Short kick, near midfield.' : pick(B, 'kspot2', [`Coming down around the ${yardWord(Math.max(1, their))}.`, `High kick, down to the ${yardWord(Math.max(1, their))}.`]), 2, 1);
}

// The run in the open field, called off the carrier's progress each frame: once when he breaks
// into the clear, once more as he closes on the goal line.
export function progressLine(B, lp) {
  const spot = kickSpotLine(B, lp);
  if (spot) return finish(B, lp.g, [spot])[0] ?? null;
  const P = B.play;
  if (!P || P.lp !== lp || lp.phase !== 'live') return null;
  const c = lp.ball?.holder;
  if (!c || lp.ball.state !== 'held') return null;
  const up = c.side === 'off';
  // (How wide of the middle he crossed the line: whether a run got to the edge.)
  if (up && P.wide == null && c.x > 0.2) P.wide = Math.abs(c.y);
  const gained = up ? c.x : -c.x;
  const toGo = up ? lp.goalX - c.x : c.x - lp.ownGoalX;
  const s = up ? 1 : -1, foes = lp.players.filter((q) => q.side !== c.side && !q.downed);
  const chasers = foes.filter((q) => (q.x - c.x) * s > -1 && Math.hypot(q.x - c.x, q.y - c.y) < 6).length;
  const n = nm(c.id);
  const mark = (k) => { if (P.marks.has(k)) return false; P.marks.add(k); return true; };
  let ln = null;
  // A quarterback run has no handoff to call: say it as he takes off.
  const dir = lp.play?.dir;
  if (c === lp.off?.QB && lp.kind === 'run' && ['sneak', 'qbdraw', 'qbpower'].includes(dir) && lp.t > (dir === 'qbdraw' ? 0.9 : 0.25) && mark('qbrun')) {
    ln = pbp(pick(B, `qbrun-${dir}`, {
      sneak: ['Quarterback sneak.', `${n} on the sneak.`],
      qbdraw: [`Quarterback draw! ${n} takes off up the middle.`, `He drops back, and ${n} takes off!`],
      qbpower: [`${n} keeps it, guard leading the way.`],
    }[dir]), 2, dir === 'qbdraw' ? 1 : 0);
  } else if (gained >= 12 && chasers === 0 && toGo > 25 && mark('open')) {
    const inWay = foes.some((q) => (q.x - c.x) * s > 0 && Math.abs(q.y - c.y) < 10);
    ln = pbp(pick(B, 'open', [`${n} breaks into the clear!`, `He's got daylight! ${n} is loose!`, inWay ? '' : `Nothing but green grass in front of ${n}!`, !lp.caught && !lp.kick && Math.abs(c.y) > 10 ? `${n} turns the corner, and he's got room!` : '']), 2, 2);
  } else if (gained >= 15 && toGo <= 20 && toGo > 8 && P.marks.has('open') && mark('close')) {
    const gone = foes.every((q) => !canStop(q, c, toGo, s));
    ln = pbp(chasers === 0 ? pick(B, 'allway', ['He could go all the way!', gone ? 'Nobody is going to catch him!' : '', gone ? `${n} is gone!` : '']) : pick(B, 'close', ['Inside the twenty, still going!', `${n}, down to the ${yardWord(Math.round(toGo))}!`]), 2, 2);
  }
  return ln ? finish(B, lp.g, [ln])[0] ?? null : null;
}
// Whether a defender can still get to a runner anywhere on his way to the goal line. (A runner slows
// down and swerves: of the men nobody could reach by two to four yards, half were caught after all.)
function canStop(q, c, toGo, s) {
  const v = Math.max(5, Math.abs(c.vx ?? 0));
  for (let t = 0; t * v <= toGo; t += 0.2) if (Math.hypot(c.x + s * v * t - q.x, c.y - q.y) < (q.top ?? 9) * t + 4.5) return true;
  return false;
}
// How tense the stadium should sound right now (0 calm .. 1 everyone on their feet).
export function tension(lp) {
  if (!lp || lp.phase !== 'live') return 0;
  const b = lp.ball;
  if (b?.state === 'air' && !lp.kick && lp.thrown) {
    const r = lp.thrown.target;
    const air = r ? r.x - (lp.off.QB?.x ?? 0) : 0;
    return air >= 15 ? 0.75 : 0.35;
  }
  const c = b?.holder;
  if (!c || b.state !== 'held') return 0;
  const up = c.side === 'off';
  const gained = up ? c.x : -c.x, toGo = up ? lp.goalX - c.x : c.x - lp.ownGoalX;
  if (gained < 6) return 0.1;
  return Math.min(1, 0.25 + gained / 50 + (toGo < 20 ? 0.3 : 0));
}

// ---------- after the whistle ----------
// Whether two entries of the game's record are one: online a play's entry and the record come over
// the wire side by side, the same entry in two objects (its number tells).
export const sameEntry = (a, b) => a === b || (a?.n != null && a.n === b?.n);
// The play went into the game as `e` (its log entry); `before` is the game at the snap; `lp` the
// live play (null for a play resolved without the field). Mack wraps it in a line unless the live
// calls said it all, and Dee speaks up when there is something worth saying.
export function afterLines(B, g, e, before = null, lp = null) {
  const lines = afterRaw(B, g, e, before, lp);
  B.plays++;
  // Dee once after the play at most.
  let seen = false;
  const kept = lines.filter((l) => { if (!l || l.who !== 'color') return true; if (seen) return false; seen = true; B.colorAt = B.plays; return true; });
  return finish(B, g, kept);
}
function afterRaw(B, g, e, before, lp) {
  if (!e) return [];
  // (What the crew saw of this play: kept until its own entry comes, whatever else is in the record before it.)
  const P = lp && B.play?.lp === (lp.live ?? lp) ? B.play : null;
  const said = P?.said ?? new Set();
  if (lp) B.play = null;
  if (e.kind === 'quarter') return quarterLines(B, g, e);
  // (A game that ends with the fourth quarter was signed off there; one that a score ends in overtime is signed off here.)
  if (e.kind === 'final') return B.signed ? [] : signOff(B, g);
  if (e.kind === 'timeout') return [pbp(timeoutLine(B, g, e), 1)];
  if (e.kind === 'info') return /two-minute/i.test(e.head ?? '') ? warningLines(B, g) : /^Overtime/.test(e.text ?? '') ? [pbp('We are going to overtime, and the next score wins it.', 1, 1)] : [];
  if (e.kind === 'sub') return [];
  if (e.kind === 'injury') return known(e.who) ? [pbp(injuryLine(B, e), 1)] : [];

  const out = [];
  const o = e.team ?? before?.poss ?? g.poss;
  const T = g.teams[o], D = g.teams[1 - o];
  const text = e.text ?? '', way = wayOf(e), yd = e.yards ?? 0;
  const scoredBy = before ? [0, 1].find((i) => g.score[i] - before.score[i] >= 6) : null;
  const td = e.highlight === 'td' || (e.kind === 'score' && /TOUCHDOWN/.test(text)) || (scoredBy != null && !e.conversion);
  const c = e.carrier;
  const changed = before && g.poss !== before.poss && !g.final;
  // (The ball lies where the play left it, unless the half ran out on it.)
  const here = !g.final && (!before || g.quarter === before.quarter);
  // Dee speaks after a routine play only every few plays.
  const colorOk = B.plays - B.colorAt >= 3;
  // Penalties: the referee's call, in his words, and what it was for the first time it comes up in a game.
  if (e.kind === 'penalty' || e.highlight === 'flag') {
    const txt = flagText(text).replace(/\s+/g, ' ').trim(), F = e.foul ? PENALTIES[e.foul.type] : null;
    out.push(pbp(txt || 'There is a flag on the play.', 1));
    if (F?.why && !B.fouls.has(e.foul.type)) { B.fouls.add(e.foul.type); out.push(color(`${F.why}.`, 1)); }
    // (Nobody pays for a flag that is declined, offset, or still to be decided.)
    else if (F && !e.pendingFlag && !/declined/.test(text) && colorOk && rnd(B) < 0.5) out.push(color(pick(B, 'flagc', [e.foul.team === o ? "You can't do that. That's a drive killer." : "You can't do that. You are giving away free yards.", 'Mental mistake, and it costs them.', 'Discipline, Mack. That one hurts.']), 0));
    return out;
  }
  if (e.conversion) {
    const good = e.highlight !== 'miss';
    if (e.off !== 'xp') out.push(pbp(good ? pick(B, '2good', ['They get it! The two-point try is good!', 'In for two!']) : pick(B, '2no', ['They come up short on the try.', 'Stopped. No good on the two-point try.']), 2, good ? 2 : 1));
    else if (!said.has('fgres')) out.push(pbp(good ? pick(B, 'xpgood', ['The extra point is good.', 'And the kick is good.']) : 'The extra point is no good!', 1, good ? 0 : 1));
    out.push(pbp(`${scoreLine(g)}.`, 1));
    return out;
  }
  const kind = OFF_PLAYS[e.off]?.kind, fake = !!OFF_PLAYS[e.off]?.fake;
  if (e.kind === 'kick') {
    if (/Touchback/i.test(text)) out.push(pbp(pick(B, 'tb', ['Touchback.', "That'll be a touchback.", 'No return. It will be a touchback.']), 1));
    else if (/onside/i.test(text)) out.push(pbp(text, 2, 1));
    else if (lp && text && !td) out.push(pbp(returnLine(B, g, lp, here) || `${text.replace(/\.$/, '')}.`, 1));
    if (td) out.push(...scoreCall(B, g, e, before, scoredBy ?? 1 - o, 'return'));
    return out;
  }
  if ((kind === 'punt' && !fake) || e.kind === 'punt') {
    if (!td) out.push(pbp(puntLine(B, g, D, lp, text, here) || text.replace(/\s+/g, ' ') || 'The punt.', 1));
    else out.push(...scoreCall(B, g, e, before, scoredBy ?? 1 - o, 'return'));
    return out;
  }
  if (e.kind === 'score' && e.highlight === 'fg') {
    if (!said.has('fgres')) out.push(pbp(pick(B, 'fgg', ['The field goal is good.', "And it's good."]), 1, 1));
    out.push(pbp(`${scoreLine(g)}.`, 1));
    if (g.final) return out;
    const late = g.quarter >= 4 && g.clock <= 300 && Math.abs(g.score[0] - g.score[1]) <= 3;
    if (late) out.push(color(pick(B, 'fglate', ['Points on the board, and this one is going down to the wire.', 'One score in it. Every play counts from here.']), 0));
    // (Only a kick on fourth down is what a drive had to settle for.)
    else if (colorOk && before?.down === 4) out.push(color(pick(B, 'fgc', ['The drive stalled, but you take the points.', 'You want seven there, but you take three.']), 0));
    return out;
  }
  if (e.kind === 'fg' || (kind === 'fg' && !fake)) {
    if (!said.has('fgres') && !said.has('block')) out.push(pbp(/BLOCKED/.test(text) ? 'The kick is blocked!' : 'The kick is no good.', 1, 1));
    if (!g.final) out.push(color(pick(B, 'fgm', ['Points left on the field, Mack.', 'That one is going to sting.', 'You drive all that way, and you get nothing for it.']), 0));
    return out;
  }
  if (/safety/i.test(text) && e.kind === 'score') {
    out.push(pbp(`Safety! Two points for the ${D.name}!`, 3, 2));
    out.push(pbp(`${scoreLine(g)}.`, 1));
    return out;
  }
  // Fourth down, and short of the sticks. (Before the takeaways: the ball may have come loose and still be theirs, short.)
  // (The last knee of a half or of the game is no stop.)
  if (/Turnover on downs/i.test(text) && !(way === 'kneel' && !here)) {
    out.push(pbp(way === 'inc' ? pick(B, 'todinc', ['Incomplete on fourth down! Turnover on downs!', `No catch, and the ${D.name} take over on downs.`]) : pick(B, 'tod', ['They come up short! Turnover on downs!', `Stopped! The ${D.name} take over on downs.`]), 3, 2));
    out.push(color(pick(B, 'todc', ['Huge stand by that defense.', 'You roll the dice, you live with it.']), 1, 1));
    streak(B, 1 - o, 'stop');
    return out;
  }
  // Takeaways.
  if (e.turnover === 'fumble' || (fumbled(e) && changed)) {
    const lost = lp?.fumble?.c?.id ?? c, who = known(lost) ? nm(lost) : 'He', by = known(e.returner) ? nm(e.returner) : '';
    out.push(pbp(pick(B, 'fum', by
      ? [`The ball is out! ${by} has it for the ${D.name}!`, `Fumble! ${by} comes up with it for the ${D.name}!`, `Fumble! ${who} loses it, and ${by} is there for the ${D.name}!`]
      : [`The ball is out! Fumble! The ${D.name} recover!`, `Fumble! And the ${D.name} come up with it!`, `Fumble! ${who} loses it, and the ${D.name} have the ball!`]), 3, 2));
    out.push(color(pick(B, 'fumc', [`${who} has to protect the football there. Two hands in traffic.`, inReach(g) ? 'Huge turnover. That changes everything.' : '']), 1, 1));
    if (td) out.push(...scoreCall(B, g, e, before, scoredBy ?? 1 - o, 'defense'));
    streak(B, 1 - o, 'stop');
    return out;
  }
  if (way === 'int') {
    const by = e.returner ?? c;
    if (!said.has('int')) out.push(pbp(`Intercepted by ${nm(by)}!`, 3, 2));
    if (td) out.push(...scoreCall(B, g, e, before, scoredBy ?? 1 - o, 'pick'));
    // (A man who was open when the ball left is no bad decision: the throw or the hands were.)
    else out.push(color(pick(B, 'intc', [`${nm(by)} read that all the way.`, lp?.throwVerdict && lp.throwVerdict.read !== 'OPEN' ? "Bad decision. You can't throw that ball into coverage." : '', `What a play by ${nm(by)}.${inReach(g) ? " That's a game changer." : ''}`, 'You cannot give the ball away like that, Mack.']), 1, 1));
    streak(B, 1 - o, 'stop');
    return out;
  }
  if (td) {
    out.push(...scoreCall(B, g, e, before, scoredBy ?? o, fumbled(e) ? 'loose' : way === 'catch' ? 'pass' : 'run', way, lp));
    streak(B, scoredBy ?? o, 'go');
    return out;
  }
  // (A touchdown the officials did not see: the booth has to, see review.js.)
  if (lp?.ruledShort) {
    out.push(pbp(pick(B, 'shrt', [`Is he in? They say ${nm(c)} is short of the goal line!`, 'That looked like a touchdown! They mark him down short.']), 3, 2));
    out.push(color(pick(B, 'shrtc', ['He broke the plane, Mack. They have to look at that again.', 'I thought he was in. So does the booth: they are taking a look.']), 1, 1));
    return out;
  }
  const n = known(c) ? nm(c) : 'He';
  // (A half can run out on a play, and so can the game.)
  if ((before && !here && (before.quarter === 2 || before.quarter >= 4)) || g.final) {
    out.push(pbp({
      kneel: `${n} takes a knee, and that runs out the clock.`,
      inc: said.has('inc') ? 'And time runs out.' : 'Incomplete, and time runs out.',
      sack: said.has('sack') ? 'And time runs out.' : `${n} is sacked as time runs out.`,
      spike: 'And time runs out.',
    }[way] ?? (yd > 0 ? `${n} picks up ${say(yd)} as time runs out.` : `${n} goes down as time runs out.`), 1));
    return out;
  }
  // The clock plays are no plays of the ball: nothing was stuffed and nothing was dropped.
  if (way === 'kneel') return [pbp(pick(B, 'knee', [`${n} takes a knee.`, 'They take a knee, and the clock runs on.', 'Another snap, another knee.'].slice(0, B.kneels++ ? 3 : 2)), 1)];
  if (way === 'spike') return [pbp(pick(B, 'spike', [`${n} spikes it, and the clock stops.`, 'He throws it into the ground to stop the clock.']), 1)];
  if (fumbled(e)) {
    // Loose, and still theirs.
    const lost = lp?.fumble?.c?.id ?? c, who = known(lost) ? nm(lost) : 'He';
    out.push(pbp(/rolls out of bounds/.test(text) ? `${who} loses the ball, but it rolls out of bounds. The ${T.name} keep it.` : pick(B, 'fumkept', [`Fumble, but the ${T.name} get it back!`, `${who} loses the ball, and the ${T.name} fall on it. They keep it.`]), 2, 1));
    out.push(color(pick(B, 'fumkc', ['They got away with one there.', `${who} has to protect the football there. Two hands in traffic.`]), 1));
    streak(B, o, '');
    return out;
  }
  if (way === 'sack') {
    if (!said.has('sack')) out.push(pbp(`${/^.*? sacks .*? for (?:no gain|a loss of \d+)/.exec(text)?.[0] ?? 'Sacked'}.`, 2, 1));
    if (lp?.cutThrow) out.push(color(pick(B, 'sackcut', ['He was about to let it go. Half a second late.', 'He saw his man. The ball never got out of his hand.', 'One more beat, and that ball is gone.']), 1));
    else if (colorOk || rnd(B) < 0.4) out.push(color(sackWhy(B, g, e, P), 1));
    streak(B, 1 - o, 'stop');
    return out;
  }
  // Runs, catches and incompletions: one line that says it all.
  const first = !!before && !changed && g.down === 1 && yd > 0 && yd >= (e.toGo ?? before.toGo ?? 10);
  const inc = way === 'inc';
  if (inc) {
    if (!said.has('inc')) out.push(pbp(/throws it away/.test(text) ? `${n} throws it away.` : pick(B, 'incw', ['Incomplete.', 'The pass falls incomplete.']), 1));
    if (g.down === 4 && !changed && colorOk) out.push(color(pick(B, 'inc3', ['That will bring up fourth down.', 'They have a decision to make on fourth down.']), 0));
    streak(B, 1 - o, 'stop');
  } else if (c != null) {
    const fgoal = first && g.spot + g.toGo >= 100;
    out.push(pbp(wrapLine(B, g, e, lp, way, yd, first ? (fgoal ? 'goal' : 'first') : ''), 1, yd >= 20 ? 1 : 0));
    // (A gain that is no first down ends a run of stops, and is nothing of its own.)
    if (yd <= 0) streak(B, 1 - o, 'stop'); else if (first) streak(B, o, 'go'); else if (B.streak.kind === 'stop') streak(B, null, '');
  }
  // Dee: why it happened, on the big plays always, otherwise every few plays.
  const bigPlay = yd >= 20 || (e.powers ?? []).some((p) => p.on) || (before?.down >= 3 && (first || yd <= 0));
  if (bigPlay || (colorOk && rnd(B) < 0.6)) {
    const why = whyLine(B, g, e, before, P, { way, yd, first, inc, changed });
    if (why) out.push(color(why, bigPlay ? 1 : 0, (e.powers ?? []).some((p) => p.on) ? 1 : 0));
  }
  return out;
}
function timeoutLine(B, g, e) {
  const n = g.teams[e.team]?.name;
  if (!n) return 'Timeout on the field.';
  if (/No timeouts left/.test(e.text ?? '')) return pick(B, 'tolast', [`Timeout, ${n}, and that is their last one.`, `The ${n} use their last timeout.`]);
  return pick(B, 'to', [`Timeout, ${n}.`, `The ${n} take a timeout.`, /The clock stops/.test(e.text ?? '') ? `The ${n} stop the clock with a timeout.` : '']);
}
function warningLines(B, g) {
  const half = g.quarter <= 2;
  return [pbp(`That's the two-minute warning. ${scoreLine(g)}.`, 1), color(pick(B, 'twomin', half
    ? ['Two minutes is plenty of time before the half, Mack.', 'Points right before the half are worth a lot.', 'Everybody plays faster from here to the half.']
    : ["Here's where games are won, Mack.", 'Now every timeout and every sideline matters.', 'This is what the whole day comes down to.']), 1)];
}
// Who is hurt, and who comes in for him.
function injuryLine(B, e) {
  const n = nm(e.who), sub = /\. (.+?) takes over at /.exec((e.text ?? '').replace(/^.*?Expected to miss \d+ weeks?/, ''))?.[1];
  return `${pick(B, 'hurt', [`${n} is hurt on the play, and he won't return.`, `${n} is down, and he is done for this game.`])}${sub ? ` ${sub} comes in for him.` : ''}`;
}
// A kick run back: who, and where they start.
function returnLine(B, g, lp, here) {
  const r = lp.result, n = r?.returner != null ? nm(r.returner) : '';
  if (!here || !n || r.ret == null || r.how === 'td') return '';
  const at = hereLine(g), tk = r.tackler != null ? nm(r.tackler) : '';
  return pick(B, 'koret', [
    `${n} gets it ${g.spot > 50 ? 'all the way down' : 'out'} to ${at}.`,
    tk ? `${tk} brings him down at ${at}.` : '',
    r.ret > 0 ? `${n} brings it back ${yardsSay(r.ret)}, to ${at}.` : '',
    `The ${g.teams[g.poss].name} will start at ${at}.`,
  ]);
}
// A punt: how far, what they made of it, and where the other side starts.
function puntLine(B, g, D, lp, text, here) {
  const r = lp?.result, far = /punts (\d+) yards/.exec(text)?.[1], n = r?.returner != null ? nm(r.returner) : '';
  if (!here || !far || !['tackle', 'fair', 'downed', 'out'].includes(r?.how)) return '';
  const at = hereLine(g), tk = r.tackler != null ? nm(r.tackler) : '', ran = !!n && r.ret != null;
  return pick(B, 'puntw', [
    ran && r.ret > 0 ? `${n} brings it back ${yardsSay(r.ret)}, and the ${D.name} start at ${at}.` : `No return on it. The ${D.name} start at ${at}.`,
    `${far} yards on the punt, and the ${D.name} take over at ${at}.`,
    ran && tk ? `${tk} brings him down. ${D.name} ball at ${at}.` : `${D.name} ball, at ${at}.`,
    `The ${D.name} will start at ${at} after a punt of ${far} yards.`,
  ]);
}
// The whistle on a run or a catch, with the first down folded in: "Gengar picks up nine, and
// that's a first down." Each kind of play has its own words, whatever was called: a quarterback
// who took off made no catch, and a pass that lost yards was not stuffed at the line.
function wrapLine(B, g, e, lp, way, yd, first) {
  const c = e.carrier, n = nm(c), qb = known(e.qb) ? nm(e.qb) : '';
  const how = lp?.end?.how, by = stopperOf(e, lp), tk = known(by) ? nm(by) : by ?? '';
  const spot = hereLine(g), far = yardsSay(yd), lost = say(-yd);
  const caught = way === 'catch', ran = way === 'scramble';
  let w;
  if (how === 'out') w = pick(B, 'oob', [`${n} goes out of bounds at ${spot}`, `${n} gets out of bounds${yd > 0 ? ` after a gain of ${say(yd)}` : ''}`, caught ? `${n} has it, and he is out of bounds at ${spot}` : '']);
  else if (how === 'slide') w = pick(B, 'slide', [`${n} slides down at ${spot}`, `${n} gets down at ${spot}, smart football`]);
  else if (yd < 0) w = caught ? pick(B, 'closs', [`Complete to ${n}, but it loses ${lost}`, `${n} has it, and ${tk ? `${tk} is there right away` : 'he goes nowhere with it'}, a loss of ${lost}`, `${tk ? `${tk} drops him` : 'Caught, and dropped'} for a loss of ${lost}`])
    : ran ? pick(B, 'sloss', [`${n} tries to run, and it costs him ${lost}`, `${tk ? `${tk} drops him` : 'Dropped'} for a loss of ${lost}`])
    : pick(B, 'loss', [`${tk ? `${tk} drops him` : 'Dropped'} for a loss of ${lost}`, `Stuffed in the backfield, a loss of ${lost}`, `${tk ? `${tk} blows it up` : 'Blown up'} in the backfield, a loss of ${lost}`, `${n} never gets started, and he loses ${lost}`]);
  else if (yd === 0) w = caught ? pick(B, 'cnone', [`Complete to ${n}, but it gains nothing`, `${n} has it, and ${tk ? `${tk} stops him` : 'he is stopped'} right there, no gain`, 'Nothing doing, no gain on the play'])
    : ran ? pick(B, 'snone', [`${n} gets back to the line, and no more`, 'Nothing doing, no gain on the play', `${n} goes nowhere`])
    : pick(B, 'nogain', [`${tk ? `${tk} plugs the hole` : 'Stopped at the line'}, no gain`, 'Nothing doing, no gain on the play', `${n} goes nowhere`, `${n} runs into a wall, no gain`]);
  else if (yd >= 20) w = pick(B, 'bigwrap', [`${n} for ${yd} yards${tk ? ` before ${tk} finally drags him down` : ''}`, `A big gain of ${yd} on the play`, `${yd} yards on the play, and he's brought down at ${spot}`]);
  else if (caught) w = pick(B, 'cgain', [`${n} makes the catch for ${say(yd)}`, `Complete to ${n}, a gain of ${say(yd)}`, `${n} hauls it in, ${far}`, qb ? `${qb} to ${n} for ${say(yd)}` : '', `${n} with the grab, down at ${spot}`, qb ? `${qb} finds ${n}, and that gets them ${say(yd)}` : '']);
  else if (ran) w = pick(B, 'sgain', [`${n} picks up ${say(yd)} with his legs`, `${n} gets ${say(yd)} on his own`, `${n} runs for ${say(yd)}${tk ? ` before ${tk} brings him down` : ''}`, `${n} takes off and gets ${say(yd)}, down at ${spot}`]);
  else if (yd <= 3) w = pick(B, 'short', [`${n} grinds out ${say(yd)}`, `${n} for a short gain`, `${n} falls forward for ${say(yd)}`, `${n} pushes ahead for ${say(yd)}`, tk ? `${tk} holds him to ${say(yd)}` : '']);
  else w = pick(B, 'gain', [`${n} picks up ${say(yd)}`, `${n} for ${say(yd)}, brought down at ${spot}`, yd >= 5 ? `Nice run by ${n}, ${far}` : '', tk ? `${n} gets ${say(yd)} before ${tk} brings him down` : `${n} gets ${say(yd)} on the carry`]);
  if (first === 'goal') return `${w}, and that sets up first and goal.`;
  if (first) return `${w}${pick(B, 'first', [", and that's a first down.", ', enough for the first down.', '. That will move the chains.', ', and he gets past the sticks.', '. First down.'])}`;
  return `${w}.`;
}
// Why the quarterback went down, from who got there, when, and what he had downfield by then.
function sackWhy(B, g, e, P) {
  const by = P?.sack, slot = by?.slot ?? '';
  return pick(B, 'sackc', [
    'The pocket collapsed. He had nowhere to go.',
    /^(LE|DE|DT\d)$/.test(slot) ? 'Great push up front. That is a drive killer.' : '',
    blitzers(e.def).includes(slot) ? 'That was the blitz, and they had no answer for it.' : '',
    by && by.t > 2.8 && !by.open ? 'He held onto it too long. No one was open, and the rush got there.' : '',
    g.down > 1 && g.toGo > 10 && g.poss === e.team ? "Now they're behind the chains." : '',
  ]);
}
// The cry of a touchdown and what Dee makes of it. how: 'run', 'pass', 'pick', 'return' (a kick),
// 'defense' (a fumble run in) or 'loose' (a fumble its own side took in).
function scoreCall(B, g, e, before, ti, how, way = null, lp = null) {
  const T = g.teams[ti];
  const c = e.returner ?? e.scorer ?? (how === 'return' || how === 'defense' ? null : e.carrier);
  const yd = e.yards ?? 0, own = how === 'pass' || how === 'run';
  const out = [];
  const cry = how === 'pick' ? 'Pick six!' : how === 'return' ? `${known(c) ? 'He' : 'They'} took it to the house!` : 'Touchdown!';
  const scorer = known(c) ? nm(c) : `the ${T.name}`;
  const from = yd === 1 ? ' from a yard out' : yd > 1 ? ` from ${yd} yards out` : '';
  out.push(pbp(pick(B, `td-${how}`, [
    own ? `${cry} ${scorer}${from}!` : `${cry} ${scorer}!`,
    known(c) ? `He's in! ${cry} ${scorer}!` : '',
    `${scorer} into the end zone! ${cry}`,
    way === 'run' && yd <= 4 ? `${scorer} punches it in! ${cry}` : '',
    // (Only a ball that was caught there was caught there.)
    how === 'pass' && caughtIn(lp) ? `Caught in the end zone! ${cry} ${scorer}!` : '',
    how === 'return' || (how === 'pick' && (e.spotBefore ?? 0) >= 25) || (own && yd >= 30) ? `Nobody is catching him! ${cry}` : '',
  ]).replace('Touchdown! ', 'Touchdown, '), 3, 2));
  const lead = g.score[ti] - g.score[1 - ti], was = before ? before.score[ti] - before.score[1 - ti] : lead;
  const late = g.quarter >= 4 && g.clock <= 300;
  const d = g.drives[g.drives.length - 1], theirs = (own || how === 'loose') && d?.team === ti;
  const opts = [];
  if (late && lead > 0 && was <= 0) opts.push(`The ${T.name} take the lead late! What a moment in this building.`);
  if (theirs && d.plays >= 8) opts.push(`${aOrAn(d.plays)} ${d.plays}-play drive, and they finish it off. That's how you grind one out.`);
  if (theirs && d.plays <= 2) opts.push('That was quick. They did not waste any time.');
  if (own && yd >= 40) opts.push(`${scorer} made that look easy. ${yd} yards.`);
  if (how === 'pass' && known(e.qb)) opts.push(`${nm(e.qb)} put that ball right on the money.`, lp?.throwVerdict?.how === 'contested' ? 'What a throw. That ball was placed where only his guy could get it.' : '');
  if (way === 'run' && yd <= 8) opts.push('Great push up front on that one. The line just moved the pile.');
  if (own && yd >= 12 && yd < 40 && !(how === 'pass' && caughtIn(lp))) opts.push(`${yd} yards, and no one could bring him down.`);
  if (how === 'pick') opts.push('You cannot make that throw. It goes the other way for six.');
  if (how === 'return') opts.push('One seam, and he was through it. That is a special teams score.');
  if (lead === 0) opts.push(`And we are all square at ${g.score[0]}.`);
  // (The score is read out after the try: here only when there is nothing better to say.)
  if (!opts.filter(Boolean).length || rnd(B) < 0.15) opts.push(`${scoreLine(g)}.`);
  out.push(color(pick(B, 'tdc', opts), 1, 1));
  return out;
}
function whyLine(B, g, e, before, P, { way, yd, first, inc, changed }) {
  const opts = [];
  const pw = (e.powers ?? []).find((p) => p.on);
  if (pw) return `${nm(pw.id)} is in the zone now. ${POWER_OF[pw.id]?.name ?? 'His power'} is switched on, and he is a different player.`;
  const off = (e.powers ?? []).find((p) => !p.on);
  if (off) return `And that knocks ${nm(off.id)} out of the zone.`;
  const sch = schemeLine(B, e, P, { way, yd });
  if (sch) opts.push(sch);
  const T = g.teams[e.team ?? g.poss];
  const s = known(e.carrier) ? T?.stats?.[e.carrier] : null;
  // (The yards of this play went to one of the two: a catch moves nobody past a hundred on the ground.)
  // (A fake kick nobody ran on the field counts in no one's numbers.)
  const [have, what] = way === 'catch' ? [s?.rcy, 'receiving'] : [s?.ry, 'rushing'];
  if (s && yd > 0 && !OFF_PLAYS[e.off]?.fake && have >= 100 && have - yd < 100) opts.push(`That puts ${nm(e.carrier)} over a hundred ${what} yards on the day.`);
  if (before?.down === 3 && first && rnd(B) < 0.6) opts.push(pick(B, 'conv3', ['Huge conversion on third down.', 'Big third-down conversion. That keeps the drive alive.', 'Clutch. They needed that one.', 'Moving the chains on third down, that is how you keep a defense on the field.', "That's a money down, and they came through.", 'The drive stays alive.']));
  if (before?.down === 3 && yd <= 0 && !changed && g.down === 4 && rnd(B) < 0.6) opts.push(pick(B, 'stop3', ['Big stop on third down by that defense.', 'Get off the field on third down. That is what good defenses do.', 'They held. That will bring up fourth down.', inc ? '' : 'Great tackling there. Nothing after contact.', 'The defense wins that one.']));
  if (rnd(B) < 0.15) { const wx = weatherTalk(B, g); if (wx.length) opts.push(pick(B, 'wx', wx)); }
  return opts.length ? weathered(B, pick(B, 'why', opts)) : '';
}
// The X's and O's: what the two calls did to each other, and only what the calls and the play bear out.
function schemeLine(B, e, P, { way, yd }) {
  const def = e.def, O = OFF_PLAYS[e.off];
  if (!O || !def || !DEF_PLAYS[def]) return '';
  const blitz = blitzers(def), zone = isZone(def), n = known(e.carrier) ? nm(e.carrier) : 'he', at = P?.at ?? {};
  if (way === 'catch') {
    if (['screen', 'bubble'].includes(P?.route)) return yd >= 6 ? 'The screen was set up beautifully. Let the rush come, get the big guys out in front.' : '';
    if (yd >= 12) {
      if (def === 'cover0') return pick(B, 'sx-c0', ['They sent everybody, and the deep middle was empty. You make them pay for that.', 'They brought the house, and he beat it. That is the risk with no safety help.']);
      if (blitz.length) return pick(B, 'sx-bl', [P?.stood ? 'They brought pressure, and he stood in there and delivered.' : '', 'Blitz, and he knew exactly where to go with the ball.']);
      if (!zone) return pick(B, 'sx-man', [`Man coverage, and ${n} just beat his guy.`, `${n} won the one-on-one. You can't play man on him all day.`]);
      // A zone is beaten in front of a man, between two of them, or behind them all: where the catch was says which.
      const two = /^(cover2|tampa2)$/.test(def);
      return pick(B, 'sx-z', [
        two && at.corner && at.safety ? 'That is the hole in Cover 2, right between the corner and the safety.' : '',
        two && at.free ? 'Perfect throw into the soft spot of that Cover 2.' : '',
        SITS.includes(P?.route) && at.free ? `They were in zone, and ${n} sat down right in the soft spot.` : '',
        at.under && at.over ? 'Found the seam between the zone defenders. Great feel.' : '',
        at.last ? `They were in zone, and ${n} got behind everybody.` : '',
        at.last ? 'Somebody has to stay deeper than the deepest man. Nobody did.' : '',
      ]);
    }
    return O.pa && yd >= 8 && at.backer ? 'The play-action froze the linebackers. That opened the window behind them.' : '';
  }
  if (way !== 'run') return '';
  if (yd >= 6) {
    if (blitz.some((k) => LINEBACKERS.includes(k)) && P?.wide != null) return P.wide <= 8 ? 'They blitzed, and he ran right through the gap the linebacker left.' : 'They blitzed, and he got around the edge of it.';
    if (O.dir === 'counter') return 'The counter gets the linebackers flowing the wrong way, and then he cuts it back.';
    if (O.dir === 'draw') return 'Perfect call. The rush gets upfield, and he runs right past them.';
    if (TWO_HIGH.test(def)) return 'Light box. They were sitting back in coverage, and you run the ball against that all day.';
    if (/outside|toss|sweep|jet/.test(O.dir ?? '') && (P?.wide ?? 0) > 8) return 'He got to the edge. The defense lost contain on that one.';
    return pick(B, 'rx-gen', ['Great blocking up front. The line got to the second level.', P?.wide <= 8 ? `${n} followed his blockers and hit the hole hard.` : '']);
  }
  if (yd <= 0) {
    if (def === 'run_blitz') return 'Great call on defense. The linebacker shoots the gap, right into the play.';
    if (def === 'goal_line') return 'They stacked the box, and there was nowhere to go.';
    return pick(B, 'rx-stuff', ['Penetration up front. The play never had a chance.', 'Defense was gap sound. Everybody fit their run responsibility.']);
  }
  return '';
}
function streak(B, ti, kind) {
  const s = B.streak;
  if (s.ti === ti && s.kind === kind) s.n++;
  else Object.assign(s, { ti, kind, n: kind ? 1 : 0 });
}
// How the game stands, for whoever has just tuned in: from the second half on the crew says it now and
// then. (Eight points are one score, sixteen are two.)
function stakes(B, g) {
  const [h, a] = g.score, gap = Math.abs(h - a), W = g.teams[h >= a ? 0 : 1], L = g.teams[h >= a ? 1 : 0], late = g.quarter >= 4, when = g.quarter > 4 ? 'overtime' : 'the fourth quarter';
  return pick(B, 'stakes', gap === 0 ? [late ? `All even in ${when}. Somebody has to make a play.` : 'All even. This is anybody\'s game.', 'You could not ask for a closer game than this one.']
    : gap <= 8 ? [`One score in it. The ${L.name} are right there.`, `The ${W.name} lead, but one big play changes that.`, late ? `It is a one-score game in ${when}. Every snap counts now.` : '']
    : gap <= 16 ? [`Two scores in it. The ${L.name} still have time, but not to waste.`, late ? `The ${L.name} need two scores, and they need the first one soon.` : `The ${W.name} have some room, but nothing is settled yet.`]
    : [late ? `The ${W.name} have this one well in hand. It is about finishing it now.` : `The ${W.name} are in control. The ${L.name} have a long way back.`, `The ${L.name} are playing for pride now. The ${W.name} have been too good today.`]);
}
// (Whether one big play can still turn it.)
const inReach = (g) => Math.abs(g.score[0] - g.score[1]) <= 16;
function quarterLines(B, g, e) {
  const q = e.q ?? g.quarter - 1;
  if (g.final) return signOff(B, g);
  // (A half's run of good plays ends with it.)
  if (q === 2) streak(B, null, '');
  if (q === 2) return [pbp(`That's halftime. ${scoreLine(g)}.`, 1, 1), color(halftimeNote(g), 1)];
  const out = [pbp(`That's the end of the ${QUARTER[q] ?? 'quarter'}. ${scoreLine(g)}.`, 1)];
  if (q === 3) { B.stakesAt = g.drives.length; out.push(color(stakes(B, g), 1)); }
  return out;
}
function signOff(B, g) {
  B.signed = true;
  const W = g.winner != null ? g.teams[g.winner] : null;
  return [pbp(W ? pick(B, 'final', [`And that's the ballgame! The ${W.name} win it, ${g.score[g.winner]} to ${g.score[1 - g.winner]}!`, `It's over! ${W.name} ${g.score[g.winner]}, ${g.teams[1 - g.winner].name} ${g.score[1 - g.winner]}. That's your final.`]) : `It's over, and it ends in a tie at ${g.score[0]}.`, 3, 2),
    color(W ? pick(B, 'finalc', [`What a performance by the ${W.name}. For ${CREW.pbp.name}, I'm ${CREW.color.name}. Good night, everybody.`, `The ${W.name} earned that one. Great game to call, Mack.`]) : 'Nobody wanted to lose this one.', 1, 1)];
}
function halftimeNote(g) {
  let best = null;
  for (const ti of [0, 1]) for (const [id, s] of Object.entries(g.teams[ti].stats)) {
    const v = (s.py ?? 0) * 0.5 + (s.ry ?? 0) + (s.rcy ?? 0) + ((s.ptd ?? 0) + (s.rtd ?? 0) + (s.rctd ?? 0)) * 20 + (s.dsk ?? 0) * 25 + (s.dint ?? 0) * 30;
    if (!best || v > best.v) best = { v, id, ti };
  }
  if (!best || best.v <= 0) return 'A defensive battle so far. Somebody has to make a play in the second half.';
  return `The story of the first half is ${nm(best.id)}. The ${g.teams[1 - best.ti].name} have to find an answer for him.`;
}

// ---------- between plays ----------
// When the call sheet is up and the booth has been quiet a while: one of Dee's notes, and not
// over and over.
export function fillerLine(B, g) {
  if (!g || g.final || g.phase !== 'play') return null;
  if (B.plays - B.colorAt < 2) return null;
  B.fillers++;
  // (About every other drive of the second half.)
  if (g.quarter >= 3 && g.drives.length - (B.stakesAt ?? -9) >= 2) {
    B.stakesAt = g.drives.length; B.colorAt = B.plays;
    return finish(B, g, [color(stakes(B, g), 0)])[0] ?? null;
  }
  const o = g.poss, T = g.teams[o], D = g.teams[1 - o];
  const opts = [];
  const tw = playerToWatch(g, o);
  const s = tw ? T.stats?.[tw.id] : null;
  // (A man's numbers come up again once there is more of them to tell.)
  const news = (n) => n >= (B.told.get(tw.id) ?? 0) + 2;
  let told = 0;
  if (s && s.rc >= 3 && news(s.rc)) { told = s.rc; opts.push(pick(B, 'fcatch', [`${tw.name} has ${plural(s.rc, 'catch')} today. They keep finding ways to get him the ball.`, `${plural(s.rc, 'catch')} for ${yardsSay(s.rcy)} already for ${tw.name}.`, `They keep going back to ${tw.name}. ${plural(s.rc, 'catch')} so far.`])); }
  else if (s && s.ra >= 5 && news(s.ra)) { told = s.ra; opts.push(pick(B, 'fcarry', [`${tw.name} has ${s.ra} carries already. They are leaning on him.`, `${s.ra} carries for ${yardsSay(s.ry)} so far for ${tw.name}.`])); }
  const about = opts[0];
  const def = g.log.filter((x) => x.team === o && x.def && DEF_PLAYS[x.def] && !x.conversion).slice(-6);
  if (def.length >= 5 && def.filter((x) => blitzers(x.def).length).length >= 3) opts.push(`The ${D.name} have been bringing pressure all day. The quarterback has to get the ball out quick.`);
  // The ground game: what the last runs gave, and for a bad word the whole day's runs too.
  const runs = g.log.filter((x) => x.team === o && !x.conversion && x.kind !== 'penalty' && wayOf(x) === 'run').map((x) => x.yards ?? 0), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  if (runs.length >= 4 && B.fillers % 2) {
    const now = mean(runs.slice(-8));
    if (now >= 5) opts.push(pick(B, 'rungood', ['They are running the ball well. Keep pounding it until somebody stops it.', 'The offensive line is winning up front. That run game is humming.']));
    else if (runs.length >= 6 && mean(runs) <= 3.3 && now <= 4) opts.push(pick(B, 'runbad', ['The run game has been bottled up. They might have to throw it more.', 'Not much room on the ground today. The defensive front is winning.', 'They cannot get the run game going. That puts a lot on the quarterback.']));
  }
  opts.push(...weatherTalk(B, g));
  if (B.streak.n >= 3 && B.streak.ti != null) opts.push(`The ${g.teams[B.streak.ti].name} have the momentum right now. You can feel it in the building.`);
  if (!opts.length) return null;
  const t = weathered(B, pick(B, 'filler', opts));
  if (told && t === about) B.told.set(tw.id, told);
  B.colorAt = B.plays;
  return finish(B, g, [color(t, 0)])[0] ?? null;
}
