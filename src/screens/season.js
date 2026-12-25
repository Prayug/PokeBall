// Season hub: matchup and scouting report, standings, leaders, playoffs, awards, history,
// the stored box score of a finished game, and finishing a league game.
import { DIFFICULTY } from '../difficulty.js';
import { DEF_SLOTS, OFF_SLOTS, ST_SLOTS } from '../ratings.js';
import { WEATHER } from '../types.js';
import { clockText, quarterText, simUntil } from '../engine.js';
import * as LG from '../league.js';
import { setScreen } from '../app.js';
import { S } from '../state.js';
import { P, edgeRow, esc, kickerHtml, pageHead, posName, punterHtml, rangeLine, sprite, teamBadge, teamMark, user } from '../ui.js';
import { crowdReact, stinger } from '../audio.js';
import { inkOn, kitOf } from '../kits.js';
import { tradeCardHtml } from './draft.js';
import { SCHEMES } from '../coach.js';
import { injuryReport } from '../injuries.js';
import { powerRanking } from '../weekly.js';
import { rivalryCardHtml } from './records.js';
import { signingsHtml } from './freeagency.js';
import { boxHtml } from './game.js';
import { settleCall } from './live3d.js';
import { challengeCardHtml, shareCardHtml } from './share.js';
import { isFinalRound, playoffField, playoffSeeds, roundLabel } from '../geometry.js';
import { tradeDeadline, tradeWindow } from '../trades.js';

// ---------- season ----------
export function renderSeason() {
  const L = S.league;
  const me = user();
  const st = LG.standings(L);
  const lead = Object.entries(LG.leaders(L)).filter(([, rows]) => rows.length);
  let main = '', wide = '';
  // Before a ball is kicked there is no table to read: the opening game and how the teams are
  // rated stand in for the rows of zeros.
  const fresh = L.phase === 'season' && !L.results.length;
  if (L.phase === 'season') {
    const gm = LG.userGame(L);
    const opp = L.teams[gm.home === me.id ? gm.away : gm.home];
    main = `<div class="card matchup ${fresh ? 'opener' : ''}">
      <p class="eyebrow">${fresh ? 'Opening game' : 'Up next'} · Week ${L.week + 1}</p>
      ${vsHtml(L, gm, st)}
      <p class="muted small vs-style">${esc(opp.name)} · ${styleOf(opp)}${SCHEMES[me.coach] && me.coach !== 'balanced' ? ` &nbsp; You · ${esc(SCHEMES[me.coach].name)}` : ''}</p>
      ${tapeHtml(L, me.id, opp.id)}
      ${weekExtras(L)}
    </div>${tradeCardHtml(L)}${reviewHtml(L)}${scoutHtml(L, me.id, opp.id)}`;
  } else if (L.phase === 'playoffs') {
    const P_ = L.playoffs, mine = myGame(L);
    wide = `<div class="card"><h3>Playoff bracket</h3>${mine ? '' : `<p>${outText(L, me)}</p>`}${bracketHtml(L)}</div>`;
    main = `${mine ? `<div class="card matchup"><p class="eyebrow">Up next · ${roundLabel(L, P_.round)}</p>
      ${vsHtml(L, mine, st)}${tapeHtml(L, me.id, mine.home === me.id ? mine.away : mine.home)}${weekExtras(L)}</div>` : ''}
      ${P_.games.map((g) => (g === mine || (!mine && isFinalRound(L, P_.round)) ? rivalryCardHtml(L, g.home, g.away, P_.round) : '')).join('')}
      ${mine ? scoutHtml(L, me.id, mine.home === me.id ? mine.away : mine.home) : ''}`;
  } else if (L.phase === 'done') {
    wide = `${L.champion === me.id ? '' : championHtml(L)}<div class="card"><h3>Playoff bracket</h3>${bracketHtml(L)}</div>`;
    main = seasonOverHtml(L, me, st);
  } else if (L.phase === 'grades') {
    // The draft is done and the season has not started: start it from here too.
    main = `<div class="card matchup"><p class="eyebrow">Draft complete</p><h2>Ready for week 1</h2><p class="muted">Your roster is set. Look over the depth chart, then start the season.</p></div>`;
  } else if (L.phase === 'offseason') {
    main = `<div class="card matchup"><p class="eyebrow">Season ${L.season} offseason</p><h2>Training camp is open</h2><p class="muted">Pokémon who played a lot have developed. Next, every team makes its cuts.</p></div>`;
  }
  const results = L.results.map((r, i) => ({ r, i })).reverse();
  const title = L.phase === 'done' && L.champion === me.id;
  const leaders = lead.length ? `<div class="card"><h3>League leaders</h3><div class="leaders">${lead.map(([k, rows]) => `<div><h4>${k}</h4><ol>${rows.slice(0, 3).map((r) => `<li>${sprite(r.id, 'xs')}<span>${esc(P(r.id).name)}</span><em>${esc(L.teams[r.team].abbr)}</em><b>${statFor(k, r)}</b></li>`).join('')}</ol></div>`).join('')}</div></div>` : '';
  // (The week in review has already told these games' stories.)
  const told = new Set(L.weekly?.[L.weekly.length - 1]?.games ?? []);
  return `<section class="season">
    ${title ? titleHtml(L, me, st) : heroHtml(L, me, st)}
    ${title ? '' : lastGameHtml(L, me)}
    ${wide}
    <div class="season-grid">
      <div class="col">${main}
        ${challengeCardHtml(L)}
        ${L.phase === 'season' ? '' : reviewHtml(L)}
        ${results.length ? `<div class="card"><h3>Results <span class="muted small">Open a game for its box score</span></h3><ul class="results scroll">${results.map(({ r, i }) => resultLine(r, i, told.has(i))).join('')}</ul></div>` : ''}
        ${L.phase === 'season' ? '' : leaders}${historyHtml(L)}
        ${L.fa?.log?.length && L.phase !== 'offseason' ? signingsHtml(L, `Season ${L.season} free agency`) : ''}
      </div>
      <div class="col">
        ${results.length ? standingsHtml(L, st) : ''}
        ${powerHtml(L)}
        ${L.phase === 'season' ? deskLinkHtml(L) : ''}
        ${injuryHtml(L)}
        ${L.phase === 'season' ? leaders : ''}
        <div class="card"><h3>Your save</h3><p class="small muted">Download the league to keep it safe or move it to another browser. Import it from the home screen.</p>
          <div class="actions"><button class="btn" data-act="exportsave">Export save</button><button class="btn" data-act="recap">Download recap</button>${S.shareOpen ? '' : shareCardHtml(L)}</div>
          ${S.shareOpen ? shareCardHtml(L) : ''}</div>
      </div>
    </div>
  </section>`;
}

const myGame = (L) => { const me = user(); return L.playoffs?.games.find((g) => g.home === me.id || g.away === me.id) ?? null; };
// The league game on the field right now, when there is one.
const liveGame = () => (S.game && !S.game.final && S.gameMeta && !S.gameMeta.quick ? S.game : null);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

// The franchise banner: the crest, the record, where the team stands and how it is scoring, and
// the one thing to do next (pinned to the bottom of a phone, like every page's: see pageHead).
function heroHtml(L, me, st) {
  const i = st.findIndex((r) => r.id === me.id), r = st[i];
  const diff = r ? r.pf - r.pa : 0, gp = r ? r.w + r.l + r.t : 0;
  const seed = playoffSeeds(L, st).indexOf(me.id) + 1;
  const stat = (v, l) => `<div class="hs"><b>${v}</b><span>${l}</span></div>`;
  const rated = gp ? 0 : powerRanking(L).findIndex((x) => x.id === me.id) + 1;
  return `<div class="fhero" style="--team:${me.color}">
    ${teamMark(me, 96, 'fh-crest')}
    <div class="fh-name"><p class="eyebrow">Season ${L.season ?? 1} · ${L.phase === 'playoffs' ? 'Playoffs' : L.phase === 'done' ? 'Final' : `Week ${Math.min(L.week + 1, L.schedule.length)} of ${L.schedule.length}`}</p><h1>${esc(me.name)}</h1></div>
    <div class="fh-stats">${gp ? stat(record(r), 'Record') + stat(`${i + 1}<small>/${st.length}</small>`, 'Standing') + stat(`${diff > 0 ? '+' : ''}${diff}`, 'Point diff') + stat(seed ? `#${seed}` : L.phase === 'season' ? '–' : 'Out', 'Playoff seed')
    : rated ? stat(`${rated}<small>/${st.length}</small>`, 'Preseason rank') : ''}</div>
    <div class="ph-do">${nextActions(L, me)}</div>
  </div>`;
}

// What to do next on the season page. A game already under way is resumed (or simmed from where
// it stands) rather than started again.
function nextActions(L, me) {
  const btn = (act, label, cls = '', more = '') => `<button class="btn ${cls}" data-act="${act}" ${more}>${label}</button>`;
  if (S.online && ['season', 'playoffs'].includes(L.phase)) return onlineWeekActions(L, L.phase === 'season' ? `Play week ${L.week + 1}` : myGame(L) ? `Play the ${lower(roundLabel(L, L.playoffs.round))}` : '');
  if (['season', 'playoffs'].includes(L.phase) && liveGame()) {
    const g = S.game;
    return `<span class="small muted ph-live">${esc(g.teams[1].abbr)} ${g.score[1]}, ${esc(g.teams[0].abbr)} ${g.score[0]} · ${quarterText(g.quarter)} ${clockText(g.clock)}</span>${btn('simweek', 'Sim the rest')}${btn('playweek', S.gameMeta.spectate ? 'Back to the game' : 'Resume the game', 'primary')}`;
  }
  switch (L.phase) {
    case 'season': return btn('simweek', 'Sim it') + btn('playweek', `Play week ${L.week + 1}`, 'primary');
    case 'playoffs': {
      const round = lower(roundLabel(L, L.playoffs.round));
      if (myGame(L)) return btn('simweek', 'Sim it') + btn('playweek', `Play the ${round}`, 'primary');
      return isFinalRound(L, L.playoffs.round) ? btn('simweek', 'Sim it') + btn('watchround', 'Watch the final', 'primary')
        : btn('watchround', 'Watch a game') + btn('simweek', 'Sim the round', 'primary');
    }
    case 'done': return btn('offseason', 'Start the offseason', 'primary');
    case 'grades': return btn('go', 'Depth chart', '', 'data-to="depth"') + btn('startseason', 'Start the season', 'primary');
    case 'offseason': return btn('go', 'Make your cuts', 'primary', 'data-to="offseason"');
    default: return '';
  }
}
// Under the matchup: the whole rest of the season at once, and the level your own games are at
// (difficulty.js: the AI teams play each other the same at every level).
function weekExtras(L) {
  if (S.online) return '';
  const rest = L.phase === 'season' && L.week < L.schedule.length - 1 && !liveGame()
    ? `<button class="btn tiny ghost" data-act="simseason" title="Simulate your games and everyone else's to the end of the regular season">Sim to the playoffs</button>` : '';
  return `<div class="actions vs-extra">${rest}<span class="small muted diffnote" title="Your own games only: the AI teams play each other the same at every level. Change it under Settings.">Difficulty: ${esc(DIFFICULTY[S.difficulty]?.name ?? 'Pro')}</span></div>`;
}

// Why you are not playing this round: a bye, knocked out (by whom), or never in it.
function outText(L, me) {
  const P_ = L.playoffs;
  if (P_.round === 0 && P_.byes?.includes(me.id)) return '<b>You have a bye.</b> The top seeds rest this round. Watch who you get.';
  const lost = L.results.find((r) => r.playoff && (r.home === me.id || r.away === me.id) && r.winner !== me.id);
  if (!lost) return `<b>You missed the playoffs</b> at ${record(LG.teamSeason(L, me.id))}. ${playoffField(L)} teams got in.`;
  const at = lost.home === me.id ? 0 : 1, by = L.teams[at ? lost.home : lost.away];
  return `<b>Knocked out in the ${lower(roundLabel(L, lost.round))}.</b> ${esc(by.name)} ${lost.score[1 - at]}, ${esc(me.name)} ${lost.score[at]}.`;
}

// Your last game, on top of the page until the next one: how it ended, the headline, who played
// best for you, and the box score.
function lastGameHtml(L, me) {
  let i = L.results.length - 1;
  while (i >= 0 && L.results[i].home !== me.id && L.results[i].away !== me.id) i--;
  const r = L.results[i];
  if (!r || !['season', 'playoffs', 'done'].includes(L.phase)) return '';
  // (Old news once the playoffs have gone on without you.)
  const end = L.results[L.results.length - 1];
  if (end.playoff && !(r.playoff && r.round === end.round)) return '';
  const at = r.home === me.id ? 0 : 1, won = r.winner === me.id, verdict = r.winner == null ? 'Tie' : won ? 'Win' : 'Loss';
  const side = (id, k) => `<span class="lg-team ${r.winner === id ? 'won' : ''}">${teamMark(L.teams[id], 48)}<span>${esc(L.teams[id].name)}</span><b>${r.score[k]}</b></span>`;
  const mine = Object.entries(r.box?.stats?.[at] ?? {});
  const star = mine.length ? mine.reduce((a, b) => (LG.impact(b[1]) > LG.impact(a[1]) ? b : a)) : null;
  return `<div class="card lastgame ${verdict.toLowerCase()}" role="status">
    <div class="lg-v"><small>${r.playoff ? roundLabel(L, r.round) : `Week ${r.week + 1}`}</small><b>${verdict}</b></div>
    <div class="lg-score">${side(r.away, 1)}${side(r.home, 0)}</div>
    <div class="lg-tale">${r.headline ? `<p>${esc(r.headline)}</p>` : ''}
      ${star ? `<p class="lg-star">${sprite(star[0], 'sm')}<span><small>Your best</small><b>${esc(P(star[0]).name)}</b> ${esc(LG.statLine(star[1], true))}</span></p>` : ''}</div>
    ${r.box ? `<button class="btn" data-act="openresult" data-i="${i}">Box score</button>` : ''}</div>`;
}

// An online league: the server plays the week. Ready up for your game; the commissioner can sim a
// game whose coach is away; everyone sees which games are being played right now.
function onlineWeekActions(L, label) {
  const n = S.net || {};
  const me = n.yourTeam;
  const playoff = L.phase === 'playoffs';
  const round = playoff ? L.playoffs.round : null;
  const games = playoff ? L.playoffs.games : L.schedule[L.week] ?? [];
  const mine = games.find((g) => g.home === me || g.away === me);
  const done = mine && L.results.some((r) => r.home === mine.home && r.away === mine.away && (playoff ? r.playoff && r.round === round : !r.playoff && r.week === L.week));
  const ready = (n.players || []).some((p) => p.team === me && p.ready);
  const live = (n.games || []).map((g) => `<li>${esc(L.teams[g.away]?.abbr ?? '')} at ${esc(L.teams[g.home]?.abbr ?? '')}${g.local ? ' · being played' : ` · ${g.score[1]}-${g.score[0]}, ${quarterText(g.quarter)}`}</li>`).join('');
  const opp = mine ? L.teams[mine.home === me ? mine.away : mine.home] : null;
  // Your game is under way (on the server against a friend, or here against the AI).
  const playing = ['between', 'pre', 'live'].includes(n.phase) || (S.game && !S.game.final && S.gameMeta?.online);
  const parts = [];
  if (playing) parts.push('<button class="btn primary" data-act="go" data-to="game">Back to your game</button>');
  else if (mine && !done && label) {
    parts.push(ready ? `<span class="muted">You are ready. Waiting for ${esc(opp?.coachName ?? 'the other coach')}.</span>` : `<button class="btn primary" data-act="playweek">${opp?.human ? `${label} against ${esc(opp.coachName)}` : label}</button>`);
    if (n.canSimMine) parts.push('<button class="btn" data-act="onlinesimmine">Simulate it</button>');
  } else if (mine && done) parts.push('<span class="muted">Your game is in. The week moves on when the rest are played.</span>');
  if (n.waiting) parts.push('<span class="small muted">Your opponent is a friend who is not here right now.</span>');
  if (n.canSim) parts.push('<button class="btn" data-act="onlinesim">Sim a game whose coach is away</button>');
  if (live) parts.push(`<div class="small"><b>Being played now</b><ul class="feed">${live}</ul></div>`);
  return parts.join('');
}

function scoutHtml(L, myId, oppId) {
  const R = LG.scoutReport(L, myId, oppId);
  const opp = L.teams[oppId];
  const lineupRow = (slots) => slots.map((k) => `<span class="sl" title="${esc(P(R.opp.lineup[k]).name)} (${posName(k)})">${sprite(R.opp.lineup[k], 'sm')}<em>${posName(k)}</em></span>`).join('');
  const W = WEATHER;
  const weather = R.weather.length ? R.weather.map((w) => `<li>${sprite(w.id, 'xs')} ${esc(P(w.id).name)} (${w.side === 'you' ? 'yours' : 'theirs'}) brings ${W[w.weather].name.toLowerCase()} most games: ${esc(W[w.weather].text)}.</li>`).join('')
    : '<li class="muted">No weather setters in either lineup. Expect clear skies most weeks.</li>';
  // (Nobody on the bench to cover for him: worn out or not, he plays.)
  const plays = new Set(Object.values(R.me.lineup));
  const tag = (h) => (h.injury ? `<span class="cond hurt">Injured, out ${weeksText(h.injury.weeks)}</span>` : h.out && !plays.has(h.id) ? '<span class="cond out">Out this week</span>' : `<span class="cond ${h.out ? 'out' : 'sore'}">${h.out ? 'Worn out, starts' : 'Starts'} at ${h.energy}%</span>`);
  const health = R.health.length ? `<h4>Your health</h4><ul class="health">${R.health.map((h) => `<li>${sprite(h.id, 'xs')} ${esc(P(h.id).name)} ${tag(h)}</li>`).join('')}</ul>` : '';
  const theirs = R.theirHurt.length ? `<h4>Their injuries</h4><ul class="health">${R.theirHurt.map((h) => `<li>${sprite(h.id, 'xs')} ${esc(P(h.id).name)} <span class="cond hurt">Out ${weeksText(h.weeks)}</span></li>`).join('')}</ul>` : '';
  return `<div class="card scout"><h3>Scouting report <span class="muted">${teamBadge(opp)} ${esc(opp.name)}</span></h3>
    <p class="plan"><b>Game plan.</b> ${esc(R.plan)} ${esc(R.lean)}</p>
    <p class="small muted">${esc(R.coachNote)}</p>
    <div class="opprow"><span class="muted small">Their offense</span>${lineupRow(OFF_SLOTS)}</div>
    <div class="opprow"><span class="muted small">Their defense</span>${lineupRow(DEF_SLOTS)}</div>
    <div class="opprow"><span class="muted small">Their kickers</span>${lineupRow(ST_SLOTS)}</div>
    ${kickingHtml(R.kicking)}
    <div class="edges"><div><h4>Your best type edges</h4>${R.best.length ? `<ul>${R.best.map(edgeRow).join('')}</ul>` : '<p class="muted small">None this week.</p>'}</div>
    <div><h4>Where they have the edge</h4>${R.worst.length ? `<ul>${R.worst.map(edgeRow).join('')}</ul>` : '<p class="muted small">Nothing to worry about.</p>'}</div></div>
    <h4>Weather</h4><ul class="weather">${weather}</ul>
    ${health}${theirs}
  </div>`;
}

// Kicker and punter for both sides, and where each team's field goal range starts.
function kickingHtml({ me, opp }) {
  const row = (label, mine, theirs) => `<tr><th>${label}</th><td>${mine}</td><td>${theirs}</td></tr>`;
  let note = '';
  if (me.k && opp.k) {
    const d = me.k.range - opp.k.range;
    note = `Your field goal range starts at their ${rangeLine(me.k.range)}; theirs starts at your ${rangeLine(opp.k.range)}.`
      + (Math.abs(d) >= 4 ? ` ${d > 0 ? 'Your kicker has' : 'Their kicker has'} ${Math.abs(d)} more yards of range.` : '');
  }
  return `<h4>Kicking game</h4><div class="tablewrap"><table class="kicking"><thead><tr><th></th><th>Yours</th><th>Theirs</th></tr></thead><tbody>
    ${row('Kicker', kickerHtml(me.k), kickerHtml(opp.k))}${row('Punter', punterHtml(me.p), punterHtml(opp.p))}</tbody></table></div>
    ${note ? `<p class="small muted">${note}</p>` : ''}`;
}

function bracketHtml(L) {
  const B = LG.bracket(L);
  if (!B) return '';
  const side = (id, seed, score, winner) => id == null ? '<div class="bteam tbd">To be decided</div>'
    : `<div class="bteam ${winner === id ? 'won' : winner != null ? 'lost' : ''} ${L.teams[id].user ? 'me' : ''}"><em>${seed}</em>${teamBadge(L.teams[id])}<span>${esc(L.teams[id].name)}</span><b>${score ?? ''}</b></div>`;
  const game = (g) => `<div class="bgame">${side(g.home, g.seeds[0], g.homeScore, g.winner)}${side(g.away, g.seeds[1], g.awayScore, g.winner)}</div>`;
  const bye = (id) => `<div class="bgame bye">${side(id, L.playoffs.seeds.indexOf(id) + 1, null, null)}<div class="bteam tbd">Bye</div></div>`;
  // Lines join the last two rounds to the title. (Earlier rounds are reseeded after each one, so
  // who meets whom is not a fixed path.)
  const n = B.rounds.length;
  return `<div class="bracket" style="--rounds:${n + 1}">${B.rounds.map((r, i) => `<div class="bround ${i === n - 2 ? 'joins' : i === n - 1 ? 'title' : ''}"><h4>${r.name}</h4><div class="bgames">${r.byes.map(bye).join('')}${r.games.map(game).join('')}</div></div>`).join('')}
    <div class="bround champcol"><h4>Champion</h4><div class="bgames"><div class="bgame">${B.champion != null ? `<div class="bteam won">${teamMark(L.teams[B.champion], 34)}<span>${esc(L.teams[B.champion].name)}</span></div>` : '<div class="bteam tbd">To be decided</div>'}</div></div></div></div>
    ${n > 2 ? '<p class="small muted">After each round the best seed left hosts the lowest.</p>' : ''}`;
}

function seasonFinish(L, id) {
  const x = LG.playoffExit(L, id);
  if (x === 'champion') return 'Won the championship';
  if (x == null) return 'Missed the playoffs';
  if (typeof x === 'number') return `Lost in the ${roundLabel(L, x, true).toLowerCase()}`;
  return 'Still alive in the playoffs';
}

// Standings: one table, or one per division with the leader marked. The seed column shows
// where each team would land in the playoffs if the season ended today.
function standingsHtml(L, st) {
  const seeds = playoffSeeds(L, st);
  const head = '<thead><tr><th>Team</th><th class="num">W</th><th class="num">L</th><th class="num">T</th><th class="num">PF</th><th class="num">PA</th><th class="num">Diff</th><th class="wpc">Win %</th></tr></thead>';
  const row = (r, i, cut) => {
    const t = L.teams[r.id], seed = seeds.indexOf(r.id) + 1;
    return `<tr class="${t.user ? 'me' : ''} ${cut ? 'cut' : ''}"><td>${seed ? `<em class="seed" title="Seed ${seed}">${seed}</em>` : ''}${teamBadge(t)} ${esc(t.name)}</td><td class="num">${r.w}</td><td class="num">${r.l}</td><td class="num">${r.t}</td><td class="num">${r.pf}</td><td class="num">${r.pa}</td><td class="num">${r.pf - r.pa > 0 ? '+' : ''}${r.pf - r.pa}</td><td class="wpc">${winMeter(r)}</td></tr>`;
  };
  const field = playoffField(L);
  if (!L.divisions) {
    return `<div class="card"><h3>Standings</h3><div class="tablewrap"><table class="stand">${head}
      <tbody>${st.map((r, i) => row(r, i, i === field - 1)).join('')}</tbody></table></div>
      <p class="small muted">Top ${field} make the playoffs.</p></div>`;
  }
  const byes = field === 6 ? ' The top two seeds get a first-round bye.' : '';
  return `<div class="card"><h3>Standings</h3>${L.divisions.map((d) => `<h4>${esc(d.name)}</h4><div class="tablewrap"><table class="stand">${head}
      <tbody>${st.filter((r) => d.teams.includes(r.id)).map((r, i) => row(r, i, i === 0)).join('')}</tbody></table></div>`).join('')}
    <p class="small muted">Each division winner makes the playoffs and seeds first, with the ${field - L.divisions.length} best of the rest.${byes} Division rivals meet twice, everyone else once.</p></div>`;
}

// Points the season hub at the trade desk while it is open.
function deskLinkHtml(L) {
  if (!tradeWindow(L)) return '';
  return `<div class="card deskline"><p class="small">The trade desk is open until the deadline, before week ${tradeDeadline(L) + 1}: build a deal with any team, Pokémon and next season's picks.</p>
    <div class="actions"><button class="btn" data-act="go" data-to="trades">Open the trade desk</button></div></div>`;
}

function awardsHtml(L, list) {
  if (!list.length) return '';
  return `<ul class="awards">${list.map((a) => `<li>${sprite(a.id, 'md')}<span><em>${esc(a.label)}</em><b>${esc(P(a.id).name)}</b> ${teamBadge(L.teams[a.team])}<span class="small muted">${esc(a.line)}</span></span></li>`).join('')}</ul>`;
}

const finalOf = (L) => L.results.find((r) => r.playoff && isFinalRound(L, r.round)) ?? null;
// Somebody else won it: who, and how.
function championHtml(L) {
  const champ = L.teams[L.champion], f = finalOf(L), k = f && f.home === champ.id ? 0 : 1, over = f && L.teams[k ? f.home : f.away];
  return `<div class="card champ" style="--team:${champ.color}">${teamMark(champ, 84)}<div><p class="eyebrow">Season ${L.season ?? 1} champions</p><h2>${esc(champ.name)}</h2>
      ${f ? `<p class="muted">Beat ${esc(over.name)} ${f.score[k]}-${f.score[1 - k]} in the final.</p>` : ''}</div></div>`;
}
// How your season went, what comes next, and the league's awards.
function seasonOverHtml(L, me, st) {
  const mine = st.find((r) => r.id === me.id);
  const myStats = Object.entries(L.seasonStats).filter(([, s]) => s.team === me.id);
  const star = myStats.length ? myStats.reduce((a, b) => (LG.impact(b[1]) > LG.impact(a[1]) ? b : a)) : null;
  return `<div class="card"><h3>Your season</h3>
      <p>${esc(me.name)} went ${record(mine)}, scored ${mine.pf} and allowed ${mine.pa}. ${seasonFinish(L, me.id)}.
      ${star ? ` Team star: ${esc(P(Number(star[0])).name)}, ${esc(LG.statLine(star[1]))}.` : ''}</p>
      <div class="actions"><button class="btn tiny" data-act="recap">Download recap</button><button class="btn tiny ghost" data-act="newleague">Start a new league instead</button></div>
      <p class="small muted">The offseason keeps every roster. Pokémon who played a lot of snaps develop, every team cuts ${LG.CUTS}, free agents sign by bidding under the cap, and a rookie draft fills the rest, worst record first.</p></div>
    <div class="card"><h3>Awards</h3>${awardsHtml(L, LG.awards(L))}</div>`;
}

// Your title: the page opens on it, the width of the window's column in your colors, with the
// trophy, the final's score, the season behind it and the MVP under falling paper.
const TROPHY = `<svg class="trophy" viewBox="0 0 120 170" aria-hidden="true"><path d="M60 6c21 15 31 34 27 54-4 18-15 28-27 31-12-3-23-13-27-31C29 40 39 21 60 6z" fill="#f2c14e"/><path d="M60 6c21 15 31 34 27 54-4 18-15 28-27 31z" fill="#c98f1f"/><path d="M60 30v38M53 38h14M53 47h14M53 56h14" stroke="#fff6d8" stroke-width="3.4" fill="none"/>
  <path d="M52 88h16l5 38H47z" fill="#e2b23c"/><path d="M60 88h8l5 38H60z" fill="#b57f18"/><path d="M36 126h48l7 14H29z" fill="#f2c14e"/><path d="M26 140h68v22H26z" fill="#1c1404"/><path d="M36 147h48v8H36z" fill="#e2b23c"/></svg>`;
function titleHtml(L, me, st) {
  const f = finalOf(L), k = f && f.home === me.id ? 0 : 1, over = f && L.teams[k ? f.home : f.away];
  const rec = st.find((r) => r.id === me.id), kit = kitOf(me);
  const mvp = LG.awards(L).find((a) => a.key === 'mvp');
  const titles = (L.history ?? []).filter((h) => h.champion === me.id).length + 1;
  // (Paper in the team's two colors, white and gold; each piece falls at its own pace.)
  const paper = Array.from({ length: 46 }, (_, i) => `<i style="--x:${(i * 37 + 11) % 100}%;--d:${((i * 53) % 90) / 10}s;--s:${6 + ((i * 29) % 40) / 10}s;--y:${(i * 61) % 100}%;--c:${[kit.color, '#f7f8f2', kit.color2, '#f2c14e'][i % 4]}"></i>`).join('');
  // (The words stand on a shade of the team's color their ink is easy to read on.)
  const ink = inkOn(me.color), mid = `color-mix(in srgb, ${me.color} ${ink === '#ffffff' ? 62 : 92}%, #0a1424)`;
  return `<div class="titlewin" style="--team:${me.color};--team2:${kit.color2};--team-ink:${ink};--tw-mid:${mid}">
    <div class="tw-paper" aria-hidden="true">${paper}</div>
    <div class="tw-crest">${teamMark(me, 190)}</div>
    <div class="tw-text"><p class="eyebrow">Season ${L.season ?? 1}${titles > 1 ? ` · Title number ${titles}` : ''}</p><h1>Champions</h1><p class="tw-team">${esc(me.name)}</p>
      <div class="tw-facts">${f ? `<span><b>${f.score[k]}-${f.score[1 - k]}</b><small>over ${esc(over.name)}</small></span>` : ''}<span><b>${record(rec)}</b><small>Regular season</small></span>${mvp ? `<span>${sprite(mvp.id, 'md')}<span><b>${esc(P(mvp.id).name)}</b><small>League MVP${mvp.team === me.id ? ', yours' : `, ${esc(L.teams[mvp.team].name)}`}</small></span></span>` : ''}</div>
      <div class="ph-do">${nextActions(L, me)}</div></div>
    ${TROPHY}
  </div>`;
}

function historyHtml(L) {
  if (!L.history?.length) return '';
  return `<div class="card"><h3>League history</h3><ul class="history">${L.history.slice().reverse().map((h) => {
    const mvp = h.awards.find((a) => a.key === 'mvp');
    const mine = h.records.find((r) => L.teams[r.id].user);
    return `<li><em>Season ${h.season}</em>${teamBadge(L.teams[h.champion])}<span>${esc(L.teams[h.champion].name)} won it all.${mvp ? ` MVP ${esc(P(mvp.id).name)}.` : ''}</span><span class="muted small">You: ${record(mine)}</span></li>`;
  }).join('')}</ul></div>`;
}

export function recapText(L) {
  const st = LG.standings(L);
  const lines = [`PokeBall · ${user().name} · Season ${L.season ?? 1}`, ''];
  if (L.champion != null) lines.push(`Champion: ${L.teams[L.champion].name}`, '');
  lines.push('Standings');
  st.forEach((r, i) => lines.push(`${i + 1}. ${L.teams[r.id].name} ${record(r)} (PF ${r.pf}, PA ${r.pa})`));
  const B = LG.bracket(L);
  if (B) {
    lines.push('', 'Playoffs');
    for (const g of B.rounds.flatMap((x) => x.games)) {
      if (g.home == null) continue;
      lines.push(`${L.teams[g.away].name} ${g.awayScore ?? '-'} at ${L.teams[g.home].name} ${g.homeScore ?? '-'}`);
    }
  }
  const aw = LG.awards(L);
  if (aw.length) {
    lines.push('', 'Awards');
    for (const a of aw) lines.push(`${a.label}: ${P(a.id).name} (${L.teams[a.team].abbr}), ${a.line}`);
  }
  const potw = (L.weekly ?? []).filter((w) => w.potw);
  if (potw.length) {
    lines.push('', 'Players of the Week');
    for (const w of potw) lines.push(`${w.label}: ${P(w.potw.id).name} (${L.teams[w.potw.team].abbr}), ${w.potw.line}`);
  }
  lines.push('', 'Results');
  for (const r of L.results) {
    lines.push(`${r.playoff ? 'Playoffs' : `Week ${r.week + 1}`}: ${L.teams[r.away].abbr} ${r.score[1]} at ${L.teams[r.home].abbr} ${r.score[0]}${r.headline ? `. ${r.headline}` : ''}`);
  }
  return lines.join('\n');
}

// ---------- stored box score ----------
const STAT_KEYS = ['pa', 'pc', 'py', 'ptd', 'pint', 'sk', 'ra', 'ry', 'rtd', 'rlong', 'fum', 'tg', 'rc', 'rcy', 'rctd', 'rclong', 'tk', 'dsk', 'dint', 'pd', 'ff', 'sn'];
const fullStats = (s) => Object.fromEntries(STAT_KEYS.map((k) => [k, s[k] ?? 0]));

export function renderResult() {
  const L = S.league, r = L?.results[S.resultIdx];
  if (!r?.box) return `<section><p>That game has no box score.</p><button class="btn" data-act="go" data-to="season">Back to the season</button></section>`;
  const teams = [L.teams[r.home], L.teams[r.away]];
  const g = {
    score: r.score, qs: r.quarters,
    teams: teams.map((t, i) => ({ id: t.id, name: t.name, abbr: t.abbr, color: t.color, team: r.box.team[i],
      stats: Object.fromEntries(Object.entries(r.box.stats[i]).map(([id, s]) => [id, fullStats(s)])) })),
  };
  const winner = r.winner == null ? 'Tie game' : `${L.teams[r.winner].name} win`;
  const side = (k) => `<div class="rh-team ${r.winner === teams[k].id ? 'won' : r.winner == null ? '' : 'lost'}" style="--team:${teams[k].color}">${teamMark(teams[k], 84)}<span>${esc(teams[k].name)}</span><b>${r.score[k]}</b></div>`;
  return `<section class="result">
    ${pageHead({ kicker: `${r.playoff ? roundLabel(L, r.round) : `Week ${r.week + 1}`} · ${WEATHER[r.weather].name}`, title: 'Box score', line: esc(r.headline ?? `${winner}. ${teams[1].name} at ${teams[0].name}.`),
    main: '<button class="btn primary" data-act="go" data-to="season">Back to the season</button>' })}
    <div class="card rhead">${side(1)}<span class="rh-mid">${r.winner == null ? 'Tie' : 'Final'}</span>${side(0)}</div>
    ${r.injuries?.length ? `<p class="small">${r.injuries.map((x) => `<span class="cond hurt">Injured</span> ${esc(P(x.id).name)} (${esc(L.teams[x.team].abbr)}), out ${x.weeks} games`).join(' · ')}</p>` : ''}
    <div class="card"><h3>Scoring plays</h3>${r.box.scoring.length ? `<ol class="pbp scoring">${r.box.scoring.map((e) => `<li><span class="when">${quarterText(e.q)} ${clockText(e.clock)}</span><span class="sit">${teamBadge(teams[e.team])}</span><span class="txt">${esc(e.text)}</span></li>`).join('')}</ol>` : '<p class="muted">No points scored.</p>'}</div>
    <div class="card"><h3>Team stats</h3>${teamBarsHtml(g)}</div>
    <div class="card">${boxHtml(g, { team: false })}</div>
  </section>`;
}
// The two teams' numbers against each other: a bar from the middle out for each side, the
// better one in its team's color.
function teamBarsHtml(g) {
  const T = (i) => g.teams[i].team;
  const rows = [['Total yards', (t) => t.yds], ['Passing', (t) => t.passYds], ['Rushing', (t) => t.rushYds], ['First downs', (t) => t.fd], ['3rd downs', (t) => (t.third[0] ? t.third[1] / t.third[0] : 0), (t) => `${t.third[1]}/${t.third[0]}`],
    ['Turnovers', (t) => t.to, null, true], ['Sacks allowed', (t) => t.sacks, null, true], ['Penalty yards', (t) => t.penYds ?? 0, (t) => `${t.pen ?? 0}-${t.penYds ?? 0}`, true], ['Possession', (t) => t.top, (t) => clockText(t.top)]];
  return `<ul class="tbars"><li class="tb-head"><b>${teamBadge(g.teams[1])}</b><span></span><b>${teamBadge(g.teams[0])}</b></li>${rows.map(([l, v, f, low]) => {
    const a = Math.max(0, v(T(1))), b = Math.max(0, v(T(0))), top = Math.max(a, b) || 1;
    const bar = (x, y, i) => `<i class="${(low ? x < y : x > y) ? 'up' : ''}" style="--w:${Math.round((x / top) * 100)}%;--team:${g.teams[i].color}"></i>`;
    return `<li><b>${f ? f(T(1)) : v(T(1))}</b>${bar(a, b, 1)}<span>${l}</span>${bar(b, a, 0)}<b>${f ? f(T(0)) : v(T(0))}</b></li>`;
  }).join('')}</ul>`;
}
// ---------- weekly hooks ----------
const weeksText = (w) => `${w} more ${w === 1 ? 'game' : 'games'}`;

// The latest week: Player of the Week and every game's headline.
function reviewHtml(L) {
  const W = L.weekly?.[L.weekly.length - 1];
  if (!W) return '';
  const pw = W.potw;
  const games = W.games.map((i) => ({ r: L.results[i], i })).filter(({ r }) => r?.headline);
  return `<div class="card review"><h3>${esc(W.label)} in review</h3>
    ${pw ? `<div class="potw">${sprite(pw.id, 'md')}<span><em>Player of the Week</em><b>${esc(P(pw.id).name)}</b> ${teamBadge(L.teams[pw.team])}<span class="small muted">${esc(pw.line)}</span></span></div>` : ''}
    <ul class="headlines">${games.map(({ r, i }) => `<li class="${L.teams[r.home].user || L.teams[r.away].user ? 'mine' : ''}">${r.box ? `<button class="resline" data-act="openresult" data-i="${i}">` : '<span>'}<span class="hl">${esc(r.headline)}</span>${r.box ? '<span class="open">Box score</span></button>' : '</span>'}</li>`).join('')}</ul></div>`;
}

// Power ranking with the move since the week before. Before the first game it is the preseason
// one, by roster strength alone.
function powerHtml(L) {
  const rows = powerRanking(L);
  if (!L.results.some((r) => !r.playoff)) {
    if (L.phase !== 'season') return '';
    return `<div class="card"><h3>Preseason ranking</h3><ol class="power">${rows.map((x, i) => `<li class="${L.teams[x.id].user ? 'me' : ''}"><b class="rk">${i + 1}</b>${teamBadge(L.teams[x.id])}<span class="pn">${esc(L.teams[x.id].name)}</span><span class="small muted">${styleOf(L.teams[x.id])}</span></li>`).join('')}</ol>
      <p class="small muted">By the strength of each roster. The standings start with the first results; the top ${playoffField(L)} teams make the playoffs.</p></div>`;
  }
  const ranked = (L.weekly ?? []).filter((w) => w.power);
  const before = ranked.length >= 2 ? ranked[ranked.length - 2].power : null;
  const move = (id, i) => {
    if (!before) return '<span class="mv">–</span>';
    const d = before.indexOf(id) - i;
    return d > 0 ? `<span class="mv up" title="Up ${d}">▲${d}</span>` : d < 0 ? `<span class="mv down" title="Down ${-d}">▼${-d}</span>` : '<span class="mv">–</span>';
  };
  const note = (x) => (x.streak && x.streak.n >= 2 && x.streak.kind !== 'T' ? `${x.streak.kind === 'W' ? 'Won' : 'Lost'} ${x.streak.n} straight` : `${x.diff >= 0 ? '+' : ''}${Math.round(x.diff)} per game`);
  return `<div class="card"><h3>Power ranking</h3><ol class="power">${rows.map((x, i) => {
    const t = L.teams[x.id];
    return `<li class="${t.user ? 'me' : ''}"><b class="rk">${i + 1}</b>${move(x.id, i)}${teamBadge(t)}<span class="pn">${esc(t.name)}</span><span class="small muted">${record(x)} · ${note(x)}</span></li>`;
  }).join('')}</ol><p class="small muted">Record and point margin, with recent form, and roster strength while the sample is small.</p></div>`;
}

// Every injured Pokémon in the league.
function injuryHtml(L) {
  const list = injuryReport(L);
  if (!list.length) return '';
  return `<div class="card"><h3>Injury report</h3><ul class="health">${list.map((h) => `<li class="${L.teams[h.team].user ? 'me' : ''}">${sprite(h.id, 'xs')} ${esc(P(h.id).name)} ${teamBadge(L.teams[h.team])}
    <span class="cond hurt">Out ${weeksText(h.weeks)}</span><span class="small muted">Hurt in ${esc(/^Week/.test(h.when) ? lower(h.when) : `the ${lower(h.when)}`)}${h.by != null ? ` on a hit from ${esc(P(h.by).name)}` : ''}</span></li>`).join('')}</ul>
    <p class="small muted">Injuries come from tackles, more often when a small Pokémon meets a much bigger one. They are separate from soreness and heal over the offseason.</p></div>`;
}

function statFor(k, r) { return { 'Passing yards': r.py, 'Rushing yards': r.ry, 'Receiving yards': r.rcy, Sacks: r.dsk, Interceptions: r.dint, Tackles: r.tk }[k]; }
function winMeter(r) {
  const gp = r.w + r.l + r.t, pct = gp ? (r.w + r.t / 2) / gp : 0;
  return `<span class="wmeter" style="--f:${Math.round(pct * 100)}%" title="${gp ? pct.toFixed(3).replace(/^0/, '') : 'No games'}"><i></i></span>`;
}
const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;
function record(r) { return r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` : '0-0'; }
// How a team is run: the AI general managers by their style, a friend online by name.
const styleOf = (t) => (t.human ? `Coach ${esc(t.coachName)}` : `Style: ${esc(t.user ? SCHEMES[t.coach]?.name ?? 'Balanced' : t.coachName)}`);
function vsHtml(L, gm, st) { return `<div class="vs">${teamBlock(L.teams[gm.away], st)}<span class="at">at</span>${teamBlock(L.teams[gm.home], st)}</div>`; }
function teamBlock(t, st = null) {
  const i = st ? st.findIndex((r) => r.id === t.id) : -1, r = st?.[i];
  const gp = r ? r.w + r.l + r.t : 0;
  return `<div class="tblock" style="--team:${t.color}">${teamMark(t, 72, 'tb-crest')}<span>${esc(t.name)}</span>${r ? `<em class="tb-rec">${record(r)}${gp ? ` · ${ordinal(i + 1)} of ${st.length}` : ''}</em>` : ''}</div>`;
}

// Tale of the tape: each side of the ball against the unit it lines up across from, graded
// against the league (the same grades as the draft), and where the bigger edge is.
const UNIT = { passOff: 'passing', runOff: 'run game', coverage: 'coverage', passRush: 'pass rush', runDef: 'run defense' };
function tapeHtml(L, myId, oppId) {
  const rows = LG.tape(L, myId, oppId).map((r) => ({ ...r, la: `Your ${UNIT[r.mine]}`, lb: `their ${UNIT[r.theirs]}` }));
  if (!rows.length) return '';
  const best = rows.reduce((x, y) => (y.d > x.d ? y : x)), worst = rows.reduce((x, y) => (y.d < x.d ? y : x));
  const row = (r) => `<li class="${r.d > 0.6 ? 'up' : r.d < -0.6 ? 'down' : ''}"><span>${esc(r.la)}</span><span class="grade g-${r.ga[0]}">${r.ga}</span><i aria-hidden="true">vs</i><span class="grade g-${r.gb[0]}">${r.gb}</span><span>${esc(r.lb)}</span></li>`;
  const key = best.d > 0.6 ? `Key matchup: ${best.la.toLowerCase()} against ${best.lb} is your biggest edge.` : '';
  const warn = worst.d < -0.6 ? ` Their edge: ${worst.lb.replace('their ', '')} against ${worst.la.toLowerCase()}.` : '';
  return `<ul class="tape" aria-label="Tale of the tape">${rows.map(row).join('')}</ul>${key || warn ? `<p class="small tape-key">${esc((key + warn).trim())}</p>` : ''}`;
}
function resultLine(r, i, told = false) {
  const L = S.league, h = L.teams[r.home], a = L.teams[r.away];
  const inner = `${r.playoff ? '<em class="po">Playoffs</em>' : `<em>Wk ${r.week + 1}</em>`}${teamBadge(a)} <b class="${r.winner === a.id ? 'won' : ''}">${r.score[1]}</b> at ${teamBadge(h)} <b class="${r.winner === h.id ? 'won' : ''}">${r.score[0]}</b>`;
  const mine = a.user || h.user ? 'mine' : '';
  if (r.headline && !told) return r.box ? `<li class="${mine}"><button class="resline" data-act="openresult" data-i="${i}">${inner}<span class="open">Box score</span><span class="hl small muted">${esc(r.headline)}</span></button></li>`
    : `<li class="${mine}">${inner}<span class="hl small muted">${esc(r.headline)}</span></li>`;
  return r.box ? `<li class="${mine}"><button class="resline" data-act="openresult" data-i="${i}">${inner}<span class="open">Box score</span></button></li>` : `<li class="${mine}">${inner}</li>`;
}

export function finishLeagueGame({ go = true } = {}) {
  // (The booth still has the last play: its word first, and the game may go on after it.)
  settleCall();
  const L = S.league, g = S.game, meta = S.gameMeta;
  if (!g?.final || !meta) { if (go && g) setScreen('season'); return; }
  if (meta.playoff) {
    LG.recordResult(L, g, { playoff: true, round: L.playoffs.round });
    simPlayoffOthers(L, meta.userTeamId);
    LG.advancePlayoffs(L);
  } else {
    LG.recordResult(L, g, { week: L.week });
    LG.simWeekOthers(L, meta.userTeamId);
    LG.advanceWeek(L);
  }
  S.game = null; S.gameMeta = null;
  if (go) setScreen('season');
  // The title game, won: the crowd and the band are in on it.
  if (go && L.phase === 'done' && L.champion === user()?.id) { stinger('td'); crowdReact('roar', 1); }
}
export function simPlayoffOthers(L, skip) {
  for (const gm of L.playoffs.games) {
    if (gm.home === skip || gm.away === skip) continue;
    const g = LG.startLeagueGame(L, gm.home, gm.away, true);
    simUntil(g, 'game');
    LG.recordResult(L, g, { playoff: true, round: L.playoffs.round });
  }
}
