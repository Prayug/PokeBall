// Franchise kits and the broadcast package, without a browser: kits are validated and every
// team has one, a game's venue follows its home team's kit (a dome keeps the sky's weather out
// without changing the game's random stream), and over simulated games the drive charts, the
// booth's lines, the stingers and the player lower-thirds read sensibly from the game's record.
// Usage: node test/broadcast.mjs [games=40]
import { aiDefenseCall, aiOffenseCall, createGame, OFF_PLAYS, runLivePlay, runPlay, simPlay } from '../src/engine.js';
import { createLivePlay, playSeconds, snap, step } from '../src/live.js';
import * as LG from '../src/league.js';
import { CHANGE, DARK, STADIUM_KEYS, CHANT_KEYS, CHANTS, cleanKit, defaultKit, kitOf, quickVenue, sidesOf, venueFor, venueOf, wordmarkOf } from '../src/kits.js';
import { boothAfter, boothBefore, driveSegs, driveTime, plainSlots, playFacts, playerToWatch, posName, resultCard, starOfGame, statLine, stingerFor } from '../src/broadcast.js';
import { afterLines, createBooth, liveLine, sameEntry } from '../src/commentary.js';

const games = Number(process.argv[2] ?? 40);
let checks = 0, fails = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log(`FAIL ${msg}`); } };
const t0 = Date.now();

// ---------- kits ----------
const team = { name: 'Pallet Starters', abbr: 'PAL', color: '#c8102e' };
const bad = cleanKit({ color2: 'red', wordmark: '   a   very long wordmark indeed   ', style: 'comic', stadium: 'moon', kickoff: 'noon', chant: 'kazoo' }, team);
ok(/^#[0-9a-f]{6}$/.test(bad.color2), 'a bad second color falls back to a hex color');
ok(bad.wordmark === 'a very long wordma', `wordmarks are trimmed to 18 characters (${bad.wordmark})`);
ok(STADIUM_KEYS.includes(bad.stadium) && CHANT_KEYS.includes(bad.chant) && bad.style === defaultKit(team).style && bad.kickoff === 'auto', 'unknown kit values fall back to the defaults');
ok(cleanKit(null, team).stadium === 'classic', 'no kit is the default kit');
ok(wordmarkOf({ ...team, kit: { wordmark: 'Starters' } }) === 'STARTERS' && wordmarkOf(team) === 'PALLET STARTERS', 'the wordmark, or the team name');
const L8 = LG.createLeague({ seed: 7 });
for (const t of L8.teams) {
  const k = kitOf(t);
  ok(STADIUM_KEYS.includes(k.stadium) && CHANT_KEYS.includes(k.chant) && /^#[0-9a-f]{6}$/i.test(k.color2), `${t.abbr} has a full kit`);
}
ok(new Set(L8.teams.map((t) => kitOf(t).stadium)).size >= 3, 'the league plays in at least three kinds of stadium');
for (const k of CHANT_KEYS) ok(CHANTS[k].steps.every(([kind, at]) => ['clap', 'stomp', 'drum', 'organ', 'shout'].includes(kind) && at >= 0 && at < CHANTS[k].beats * 2), `chant ${k} is well formed`);

// ---------- venues ----------
const times = { day: 0, dusk: 0, night: 0 };
for (let s = 1; s <= 400; s++) {
  const v = venueFor(team, { seed: s });
  times[v.time]++;
  ok(v.name === 'Pallet Bowl' && !v.roof, 'an open bowl named for the team');
  ok(venueFor(team, { seed: s }).time === v.time, 'the time of day is the same for the same game');
  ok(venueFor(team, { seed: s, playoff: true }).time === 'night', 'playoff games are in prime time');
  ok(venueFor({ ...team, kit: { stadium: 'haunted' } }, { seed: s }).time !== 'day', 'the haunted hollow never plays in daylight');
  ok(venueFor({ ...team, kit: { kickoff: 'day' } }, { seed: s }).time === 'day', 'a day-games kit plays in the afternoon');
  ok(venueFor({ ...team, kit: { stadium: 'dome' } }, { seed: s, neutral: true }).stadium === 'classic', 'neutral sites are open bowls');
}
ok(times.day > 120 && times.dusk > 40 && times.night > 80, `the schedule mixes day, dusk and night games (${JSON.stringify(times)})`);

// A dome keeps random weather out, and the game's random stream is the same in any stadium.
const Q = LG.quickRosters(11);
const [qa, qb] = Q.teams;
let wet = 0;
for (let s = 1; s <= 120; s++) {
  const open = createGame({ home: LG.teamForGame(qa), away: LG.teamForGame(qb), seed: s });
  const dome = createGame({ home: LG.teamForGame({ ...qa, kit: { stadium: 'dome' } }), away: LG.teamForGame(qb), seed: s });
  ok(open.rng === dome.rng, 'a dome does not change the random stream');
  ok(dome.venue.roof && dome.venue.stadium === 'dome', 'the home kit picks the venue');
  if (open.weather !== 'clear') wet++;
  ok(dome.weather === 'clear' || dome.weather === open.weather, 'under the roof the weather is clear unless a Pokémon brings it');
}
ok(wet > 10, `open-air games still get weather (${wet} of 120)`);
// Quick games are dealt their ground and their sky from the seed: all five grounds, mostly clear, a
// sandstorm now and then (left to the drafted teams it was nine games in ten), and never a harsh sun
// at night or weather under a roof. A stadium the player picked for the team stays.
const dealt = { stadium: {}, weather: {} }, DEALS = 1000;
for (let s = 1; s <= DEALS; s++) {
  const { kit, weather } = quickVenue(team, s), v = venueFor({ ...team, kit }, { seed: s });
  dealt.stadium[v.stadium] = (dealt.stadium[v.stadium] ?? 0) + 1; dealt.weather[weather] = (dealt.weather[weather] ?? 0) + 1;
  ok(!(v.roof && weather !== 'clear') && !(weather === 'sun' && v.time === 'night'), `quick game ${s}: ${weather} at the ${v.stadium} ground, ${v.time}`);
  ok(quickVenue(team, s).weather === weather, 'the same seed deals the same sky');
}
ok(STADIUM_KEYS.every((k) => dealt.stadium[k] > DEALS * 0.08), `quick games visit every ground (${JSON.stringify(dealt.stadium)})`);
ok(dealt.weather.clear > DEALS * 0.55 && dealt.weather.sand < DEALS * 0.15 && ['rain', 'sun', 'hail', 'sand'].every((w) => dealt.weather[w] > DEALS * 0.01), `quick games get every weather, mostly clear (${JSON.stringify(dealt.weather)})`);
ok(quickVenue({ ...team, kit: { stadium: 'dome' } }, 5).kit.stadium === 'dome', 'a quick team in its own kit plays in its own stadium');
// Clubs whose colors run into each other do not meet in them: the visitors change, into dark on snow.
const club = (abbr, color) => ({ name: `${abbr} Club`, abbr, color, roster: [] }), red = club('RED', '#c8102e'), orange = club('ORA', '#e0702a'), blue = club('BLU', '#2f6fd6');
ok(sidesOf([red, orange])[1].color === CHANGE && sidesOf([red, orange], true)[1].color === DARK, 'red against orange: the visitors change, into dark on snow');
ok(sidesOf([red, blue])[1].color === blue.color && sidesOf([red, orange])[0].color === red.color, 'red against blue stays as it is, and the home team never changes');
// A starter who brings weather brings it now and then, and never under a roof.
const brought = Array.from({ length: DEALS }, (_, s) => { const { kit, weather } = quickVenue(team, s + 1, ['hail']); return { roof: venueFor({ ...team, kit }, { seed: s + 1 }).roof, weather }; });
ok(brought.every((b) => !b.roof || b.weather === 'clear') && brought.filter((b) => b.weather === 'hail').length > dealt.weather.hail + DEALS * 0.1, 'a starter who brings snow brings it to some quick games, not under a roof');
const old = createGame({ home: LG.teamForGame(qa), away: LG.teamForGame(qb), seed: 3 });
delete old.venue;
ok(venueOf(old).stadium === kitOf(qa).stadium && old.venue, 'a game saved before kits gets its venue');

// ---------- position names ----------
ok([['WR2', 'WR'], ['CB1', 'CB'], ['DT1', 'DT'], ['OLB', 'LB'], ['MLB', 'LB'], ['QB', 'QB'], ['TE', 'TE'], ['FS', 'FS']].every(([slot, name]) => posName(slot) === name), 'a slot is read out as its position');
ok(plainSlots('Holding, offense, Tyranitar (WR2)') === 'Holding, offense, Tyranitar (WR)', 'and so is one inside a sentence');

// ---------- the broadcast over simulated games ----------
const text = (s) => typeof s === 'string' && !/undefined|NaN|null|\[object/.test(s);
const SLOT = /\b(WR|CB|DT)\d\b|\b[OM]LB\b/;
let cards = 0, moments = 0, segsTotal = 0, lines = 0, ot = 0, stingers = { td: 0, to: 0, fg: 0, quarter: 0, final: 0 }, tds = 0;
for (let n = 0; n < games; n++) {
  const R = LG.quickRosters(100 + n);
  const g = createGame({ home: LG.teamForGame(R.teams[0]), away: LG.teamForGame(R.teams[1]), seed: 500 + n });
  // Before every snap: the strip under the scorebug and the player to watch.
  let guard = 0, prev = null;
  while (!g.final && guard++ < 400) {
    const bb = boothBefore(g);
    ok(text(bb) && bb.length <= 90, `the strip reads cleanly (${bb})`);
    const tw = playerToWatch(g);
    ok(tw && text(tw.name) && text(tw.line) && tw.slot, 'there is a player to watch');
    const before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter, logN: g.log.length };
    simPlay(g);
    if (g.log.length === before.logN && prev === g.playNo) break;
    prev = g.playNo;
    for (const e of g.log.slice(before.logN)) {
      const b = boothAfter(g, e, before, []);
      ok(text(b) && b.length <= 120, `the booth line reads cleanly (${b})`);
      if (b) lines++;
      const st = stingerFor(g, e, before);
      if (st) { stingers[st.kind]++; ok(text(st.text) && (st.ti == null || st.ti === 0 || st.ti === 1), `a stinger names its team (${st.text})`); }
      if (e.highlight === 'td') tds++;
      // The card after the whistle: one headline, one line that adds to it, what comes next.
      const c = resultCard(g, e, null, before);
      if (!c) continue;
      cards++;
      const says = `${c.head} / ${c.text} / ${c.note?.text ?? ''}`;
      ok(text(c.head) && c.head.length > 2 && c.head.length <= 48 && text(c.text) && c.text.length <= 100, `the result card reads cleanly (${says})`);
      ok(!SLOT.test(says) && (!c.text || !c.text.toLowerCase().startsWith(c.head.toLowerCase())), `the card names positions plainly and says a thing once (${says})`);
      ok(!/\bnobody\b/i.test(says), `the card knows who it was (${says})`);
      if (c.next) ok(text(c.next.down) && c.next.down.length > 2 && text(c.next.spot), `the card says what comes next (${c.next.down}, ${c.next.spot})`);
      if (c.moment) { moments++; ok(text(c.moment.word) && (c.ti === 0 || c.ti === 1), `a big moment belongs to a team (${c.moment.word})`); }
      if (e.highlight === 'td' && !e.conversion) ok(c.moment?.word === 'Touchdown', `a touchdown is a big moment (${says})`);
    }
  }
  ok(g.final, 'the game finishes');
  const star = starOfGame(g);
  ok(star && text(star.name) && text(star.line) && star.line.length > 3, `the final has a player of the game (${star?.name}: ${star?.line})`);
  if (g.quarter >= 5) ot++;
  for (const d of g.drives) {
    const segs = driveSegs(g, d);
    segsTotal += segs.length;
    ok(d.plays === 0 || segs.length > 0, `a drive with plays has a chart (${d.result}, ${d.plays} plays)`);
    ok(segs.every((s) => s.from >= -1 && s.from <= 101 && s.to >= -1 && s.to <= 101 && ['run', 'pass', 'flag', 'sack', 'to', 'kick'].includes(s.kind)), 'every snap is on the field');
    // (A flag is drawn on the chart but is no play: a drive can carry several.)
    ok(segs.filter((s) => s.kind !== 'kick' && s.kind !== 'flag').length <= d.plays + 2, `a chart has no more snaps than the drive (${segs.length} for ${d.plays})`);
    const t = driveTime(g, d);
    ok(t >= 0 && t <= 3600, `drive time is sane (${t})`);
    if (d.result === 'Touchdown') ok(segs.some((s) => s.td), 'a touchdown drive ends in the end zone');
  }
  for (const ti of [0, 1]) for (const id of Object.values(g.teams[ti].lineup)) ok(text(statLine(g, ti, id)), 'stat lines read cleanly');
}
// ---------- a play run on the field ----------
// An online page is told what happened with the whistle (playFacts): its card has to be the very one
// that the page which ran the play would have put up, and its booth has to wrap the play up the same
// way (what it called while the play ran is no news after the whistle).
const told = { cards: 0, qb: 0, by: 0, int: 0 };
for (let i = 0; i < 160; i++) {
  const g = createGame({ home: LG.teamForGame(qa), away: LG.teamForGame(qb), seed: 900 + i });
  g.phase = 'play'; g.spot = 12 + ((i * 29) % 80); g.down = 1 + (i % 4); g.toGo = Math.min(10, 100 - g.spot); g.poss = i % 2;
  const off = i % 3 ? aiOffenseCall(g) : 'four_verts', def = aiDefenseCall(g);
  if (!['run', 'pass'].includes(OFF_PLAYS[off].kind)) continue;
  const lp = createLivePlay(g, off, def, {}), before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter };
  const booths = [createBooth(i), createBooth(i)];
  snap(lp);
  for (let s = 0, n = 0; s < 60 * 20 && !lp.result; s++) {
    step(lp, null);
    if (!lp.result) while (n < lp.events.length) { const ev = lp.events[n++]; for (const B of booths) liveLine(B, lp, ev); }
  }
  const e = runLivePlay(g, off, def, lp.result, playSeconds(lp));
  const facts = { ...JSON.parse(JSON.stringify(playFacts(lp))), o: lp.o, d: lp.d, user: lp.user, live: lp };
  const [here, there] = booths.map((B, k) => afterLines(B, g, e, before, k ? facts : lp).map((l) => l.text).join(' '));
  ok(here === there, `both booths wrap the play up the same way (${here} / ${there})`);
  if (lp.result?.turnover === 'int') told.int++;
  // (The booth looks for the play in the record that comes with it: both are copies there.)
  const wire = JSON.parse(JSON.stringify({ log: g.log, entry: e }));
  ok(wire.log.filter((x) => sameEntry(x, wire.entry)).length === 1, 'an online page finds the play in the record that came with it');
  const own = resultCard(g, e, lp, before), sent = resultCard(g, e, facts, before);
  ok(JSON.stringify(own) === JSON.stringify(sent), `both pages put up the same card (${own?.head} / ${own?.text} / ${own?.note?.text ?? ''}, and ${sent?.head} / ${sent?.text} / ${sent?.note?.text ?? ''})`);
  ok(!/\bnobody\b/i.test(`${own?.head} ${own?.text}`), `the card knows who it was (${own?.head} / ${own?.text})`);
  if (own) { told.cards++; if (/^From \w/.test(own.text)) told.qb++; if (/Tackled by/.test(own.text)) told.by++; }
}
ok(told.cards > 80 && told.qb > 10 && told.by > 20 && told.int > 1, `plays from the field name the passer and the tackler (${JSON.stringify(told)})`);
// A ball that comes loose, whoever falls on it: what the team gained is what its runners and its passer
// have in their lines, however far the ball rolled before it was picked up.
let kept = 0;
for (let i = 0; i < 260; i++) {
  const g = createGame({ home: LG.teamForGame(qa), away: LG.teamForGame(qb), seed: 4000 + i });
  g.phase = 'play'; g.spot = 45; g.down = 1; g.toGo = 10; g.poss = i % 2;
  const off = i % 2 ? 'inside_run' : 'slant', lp = createLivePlay(g, off, 'cover3', {});
  snap(lp);
  for (let s = 0; s < 60 * 20 && !lp.result; s++) { if (lp.tackle && lp.tackle.strip == null && !lp.fumble) lp.tackle.strip = lp.t + 0.05; step(lp, null); }
  if (!lp.fumble || lp.result?.turnover) continue;
  kept++;
  const T = g.teams[g.poss], e = runLivePlay(g, off, 'cover3', lp.result, playSeconds(lp)), sum = (k) => Object.values(T.stats).reduce((a, s) => a + (s[k] ?? 0), 0);
  const sack = lp.result.kind === 'sack' ? lp.result.ran : 0;
  ok(T.team.rushYds === sum('ry') && T.team.passYds === sum('py') + sack, `a fumble they keep is booked alike for the team and its men (${e.text} / rushing ${T.team.rushYds} and ${sum('ry')}, passing ${T.team.passYds} and ${sum('py') + sack})`);
}
ok(kept > 20, `fumbles their own side falls on (${kept})`);
// A two-point pass that is picked off: the card says so, and does not count the thief among the passers.
let picked = 0;
for (let s = 0; s < 400 && picked < 4; s++) {
  const g = createGame({ home: LG.teamForGame(qa), away: LG.teamForGame(qb), seed: 2000 + s });
  g.phase = 'pat'; g.poss = s % 2; g.spot = 98; g.score[g.poss] = 6;
  const before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter }, team = g.teams[g.poss].name;
  runPlay(g, 'slant', aiDefenseCall(g));
  const e = g.log.findLast((x) => x.conversion);
  if (!/INTERCEPTED/.test(e?.text ?? '')) continue;
  picked++;
  const c = resultCard(g, e, null, before);
  ok(/^Intercepted by \w/.test(c.text) && !c.text.includes(team) && c.ti === 1 - before.poss, `an intercepted try names the man who took it (${c.head} / ${c.text})`);
}
ok(picked > 0, 'a two-point pass gets intercepted now and then');
ok(stingers.td === tds && tds > 0, `every touchdown gets a stinger (${stingers.td} of ${tds})`);
// (A game won in overtime ends on the score, not a quarter break: the screen adds the final.)
ok(stingers.quarter >= games * 3 && stingers.final >= games - ot, `quarter breaks and finals get stingers (${JSON.stringify(stingers)})`);
ok(lines > games * 5, `the booth has something to say (${lines} lines in ${games} games)`);
ok(segsTotal > games * 60, `drive charts have their snaps (${segsTotal})`);
ok(cards > games * 100 && moments > games * 4, `every play gets its card, and the big ones a band (${cards} cards, ${moments} of them big, in ${games} games)`);

console.log(`${checks - fails} of ${checks} checks passed in ${Date.now() - t0} ms`);
if (fails) process.exit(1);
