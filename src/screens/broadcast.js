// The broadcast package on the 3D field: the scorebug and the strip under it, the result card and
// the band for a big moment, the open and the card after a break, the player lower-third, the
// drive chart, the final and the crowd's chants. live3d.js calls in at each change of the game
// flow, every frame and after each play; the words and numbers come from broadcast.js, the colors
// and venue from the teams' kits (kits.js).
import { clockText, downText, quarterText, spotText } from '../engine.js';
import * as LG from '../league.js';
import { S, savePrefs } from '../state.js';
import { P, esc, posName, sprite } from '../ui.js';
import { teamLogo } from '../logos.js';
import { inkOn, kitOf, sidesOf, venueOf } from '../kits.js';
import { boothBefore, breakText, driveLine, driveSegs, openCard, playerToWatch, starOfGame, stingerFor } from '../broadcast.js';
import { TOUCH } from '../controls.js';
import { chant, crowd, setCrowdBase, stinger as playStinger } from '../audio.js';
import { render } from '../app.js';

// What the package has queued or shown in this game (reset with each new game): `open` and `brk`
// (the quarter just started) wait for the call sheet's turn, `card` is the one on screen.
export const BC = { root: null, open: false, brk: null, card: null, drive: null, cardAt: null, chantAt: null, strip: '', timers: {} };
export function resetBroadcast() {
  for (const k of Object.keys(BC.timers)) clearTimeout(BC.timers[k]);
  // (Practice starts on the field: no open.)
  Object.assign(BC, { open: !S.gameMeta?.tutorial, dark: true, brk: null, card: null, drive: null, cardAt: null, chantAt: null, strip: '', aired: null, timers: {} });
  document.body.classList.remove('pb-card');
  for (const id of ['bc-open', 'bc-third', 'bc-drive', 'bc-curtain']) hide(id);
  for (const id of ['lower3', 'hud-flash', 'bc-wipe']) { const el = layer(id); if (el) el.className = id; }
}
// The layers live in the stage's own wrapper, which is out of the page between games.
const layer = (id) => BC.root?.querySelector(`#${id}`) ?? null;
// Start a layer's animation, and keep when that was.
const move = (el, cls) => { el.classList.add(cls); el.movedAt = performance.now(); };
// A re-render takes the wrapper out of the page and puts it back, which starts every CSS animation in
// it over. Put each back to where it was: a wipe or a band runs across the picture once.
export function resumeLayers() {
  const now = performance.now();
  for (const id of ['bc-curtain', 'lower3', 'bc-open', 'bc-third', 'bc-drive', 'bc-wipe']) {
    const el = layer(id);
    if (el?.movedAt) for (const a of el.getAnimations?.({ subtree: true }) ?? []) if (a.animationName) a.currentTime = now - el.movedAt;
  }
}

// Season records for the scorebug (league games only).
function records(g) {
  const L = S.league;
  if (!L || S.gameMeta?.quick || !L.results) return null;
  const st = LG.standings(L);
  return g.teams.map((t) => { const r = st.find((x) => x.id === t.id); return r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` : ''; });
}
// A club in the colors it plays this game in: the visitors may be in their change kit (sidesOf in
// kits.js), and then every card shows them in it. (Its crest keeps the club's own.)
const kitted = (t) => { const T = S.game?.teams, i = T?.indexOf(t) ?? -1; return i < 0 ? t : sidesOf(T, S.game.weather === 'hail')[i]; };
const teamVars = (club) => { const t = kitted(club), k = kitOf(t); return `--team:${t.color};--team2:${k.color2};--team-ink:${inkOn(t.color)}`; };

// ---------- the scorebug ----------
// Both teams (in their kit colors, with timeouts, possession and, in a league, their records),
// the quarter and clock, then down and distance, the ball's spot and the play clock. A flag or a
// timeout takes the spot's place while its result is up (beat: whoever calls the next play wants to
// know where the ball lies), and a strip hangs under it only when there is something worth saying
// (boothBefore). Watch mode grows it from CSS (.game.spectate .bcast).
export function scorebugHtml(g, { pclock = 40, scored = [0, 0], live = false, beat = false, kind = null } = {}) {
  const [H, A] = g.teams;
  const rec = records(g);
  const now = performance.now();
  const tos = (ti) => {
    const n = g.timeouts?.[ti] ?? 0;
    return `<span class="tos" title="${esc(g.teams[ti].abbr)}: ${n} timeout${n === 1 ? '' : 's'} left">${[0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
  };
  const has = (i) => g.poss === i && !g.final && g.phase !== 'kickoff';
  const team = (t, i) => `<div class="bc-team ${has(i) ? 'has' : ''} ${(scored[i] ?? 0) > now ? 'scored' : ''}" style="${teamVars(t)}">
    ${teamLogo(t, { size: 30, cls: 'bc-logo', title: false })}<span class="bc-id"><b class="bc-abbr">${esc(t.abbr)}</b>${rec?.[i] ? `<small class="bc-rec">${rec[i]}</small>` : ''}${tos(i)}</span>${has(i) ? '<span class="bc-poss" role="img" aria-label="Has the ball"></span>' : ''}<span class="bc-score">${g.score[i]}</span></div>`;
  const over = g.final ? null : BC.brk, q = over ? over - 1 : g.quarter;
  const last = [...g.log].reverse().find((e) => e.kind !== 'sub' && e.kind !== 'info');
  const pen = g.phase === 'penalty';
  const spot = beat && !live && !pen && last?.highlight === 'flag' && last.kind === 'penalty' ? '<span class="bc-tag flag">Flag</span>'
    : beat && !live && last?.kind === 'timeout' ? `<span class="bc-tag">Timeout ${esc(g.teams[last.team]?.abbr ?? '')}</span>`
    // (After a touchdown the kick and the try for two are not from the same spot: say what it is for.)
    : `<span class="bc-spot">${g.phase === 'kickoff' ? '' : g.phase === 'pat' ? (!kind ? '1 or 2 points' : kind === 'xp' ? 'Extra point' : 'For 2 points') : g.spot === 50 ? 'Midfield' : spotText(g)}</span>`;
  const clock = g.final ? '<span class="bc-clock run">FINAL</span>'
    : `<span class="bc-q">${q <= 4 ? `${['1st', '2nd', '3rd', '4th'][q - 1]} qtr` : quarterText(q)}</span>${over ? '<span class="bc-clock">0:00</span>'
      : `<span class="bc-clock ${g.clockRunning || live ? 'run' : ''}" id="gclock" title="${g.clockRunning ? 'Clock running' : 'Clock stopped'}">${clockText(g.clock)}</span>`}`;
  const strip = live || over || g.final ? '' : boothBefore(g);
  const fresh = strip && strip !== BC.strip;
  if (!live) BC.strip = strip;
  return `<div class="bcast" id="bcast"><div class="bc-main"><div class="bc-teams">${team(A, 1)}${team(H, 0)}</div><div class="bc-time">${clock}</div></div>
    ${g.final ? '' : over ? `<div class="bc-sit"><span class="bc-down">${breakText(over)}</span></div>` : `<div class="bc-sit"><span class="bc-down ${pen ? 'flag' : ''}">${downText(g)}</span>${spot}${live ? '' : `<span class="bc-pc" id="pclock" title="Play clock">:${String(Math.ceil(pclock ?? 40)).padStart(2, '0')}</span>`}</div>`}
    ${strip ? `<div class="bc-strip ${fresh ? 'fresh' : ''}">${esc(strip)}</div>` : ''}</div>`;
}

// ---------- the layers over the field ----------
// Built once with the stage (live3d.js), so what is on them outlives a re-render of the page.
export function layersHtml() {
  return `<div class="bc-curtain" id="bc-curtain" aria-hidden="true" hidden></div><div class="lower3" id="lower3" aria-live="polite"></div>
    <div class="bc-open" id="bc-open" aria-live="polite" hidden></div>
    <div class="bc-third" id="bc-third" hidden></div><div class="bc-drive" id="bc-drive" hidden></div>
    <div class="hud-flash" id="hud-flash" aria-live="polite"></div><div class="bc-wipe" id="bc-wipe" aria-hidden="true"></div>`;
}
export function bindLayers(root) { BC.root = root; }
function show(id, html, secs) {
  const el = layer(id);
  if (!el) return;
  clearTimeout(BC.timers[id]);
  el.innerHTML = html;
  el.className = id;
  el.hidden = false;
  // Restart the entrance animation.
  void el.offsetWidth; move(el, 'on');
  if (secs) BC.timers[id] = setTimeout(() => hide(id), secs * 1000);
}
function hide(id) {
  const el = layer(id);
  clearTimeout(BC.timers[id]);
  if (el) { el.classList.remove('on'); el.hidden = true; }
}
// A word of confirmation at the top of the picture (an audible, a timeout, a power).
export function flash(text, tone = '', ms = 1300) {
  const el = layer('hud-flash');
  if (!el || !text) return;
  el.textContent = text;
  el.className = `hud-flash on ${tone}`;
  clearTimeout(BC.timers.flash);
  BC.timers.flash = setTimeout(() => { el.className = `hud-flash ${tone}`; }, ms);
}

// From the game into a highlight and out of it again: a wipe in a team's colors with its crest. It
// has covered the picture after a quarter of a second, the cut happens under it, and it sweeps off.
export function wipe(team) {
  const el = layer('bc-wipe');
  if (!el || !team) return;
  el.style.cssText = teamVars(team);
  el.innerHTML = `<i></i><i></i>${teamLogo(team, { size: 200, title: false })}`;
  el.className = 'bc-wipe'; void el.offsetWidth; move(el, 'on');
  clearTimeout(BC.timers.wipe);
  BC.timers.wipe = setTimeout(() => { el.className = 'bc-wipe'; el.innerHTML = ''; }, 800);
}

// ---------- the result card and the band ----------
// B is resultCard's (broadcast.js). A moment takes the whole width in the color of the team that
// made the play, with its crest, the Pokémon and the score; anything else is a card in the corner.
export function showBanner(B) {
  const el = layer('lower3'), g = S.game;
  if (!el || !B || !g) return;
  clearTimeout(BC.timers.banner); clearTimeout(BC.timers.bannerOut);
  const t = B.ti != null ? g.teams[B.ti] : null;
  const next = B.next ? `<b>${esc(B.next.down)}</b>${B.next.spot ? `<span>${esc(B.next.spot)}</span>` : ''}` : '';
  el.style.cssText = t ? teamVars(t) : '';
  el.className = `lower3${B.moment ? ' moment' : ''}${B.flag ? ' flag' : ''}`;
  el.innerHTML = B.moment && t
    ? `<span class="mo-crest">${teamLogo(t, { size: 96, title: false })}</span><b class="mo-word${B.moment.word.length > 12 ? ' long' : ''}">${esc(B.moment.word)}</b>
      <span class="mo-who">${B.who != null ? sprite(B.who) : ''}<span><b>${esc(B.who != null ? P(B.who).name : t.name)}</b><i>${esc(B.text)}</i></span></span>
      ${B.moment.score ? `<span class="mo-score">${[1, 0].map((i) => `<span class="${i === B.ti ? 'hot' : ''}">${esc(g.teams[i].abbr)} <b>${g.score[i]}</b></span>`).join('')}</span>` : B.next ? `<span class="mo-score next">${next}</span>` : ''}`
    : `${B.who != null ? `<span class="l3-who">${sprite(B.who)}</span>` : ''}<div class="l3-main"><b class="l3-head">${esc(B.head)}</b>${B.text ? `<p class="l3-text">${esc(B.text)}</p>` : ''}</div>
      ${next ? `<div class="l3-next${B.next.gain ? ' gain' : ''}">${next}</div>` : ''}${B.note ? `<p class="l3-note">${B.note.tag ? `<b>${esc(B.note.tag)}</b>` : ''}${esc(B.note.text)}</p>` : ''}`;
  // (On a narrow screen the prompt sits on the card: see --card.)
  el.parentElement?.style.setProperty('--card', `${el.offsetHeight}px`); move(el, 'on');
}
export function hideBanner(after = 0) {
  clearTimeout(BC.timers.banner);
  const go = () => {
    const el = layer('lower3');
    if (!el?.classList.contains('on')) return;
    el.classList.remove('on');
    // The band wipes out the way it came in. (On a timer of its own: whoever asks again meanwhile
    // must not leave it standing there half gone.)
    // (Gone at once when it is out: fading, it folded up into the shape of the small card.)
    if (el.classList.contains('moment')) { move(el, 'out'); clearTimeout(BC.timers.bannerOut); BC.timers.bannerOut = setTimeout(() => { el.style.transition = 'none'; el.className = 'lower3'; void el.offsetWidth; el.style.transition = ''; }, 320); }
  };
  if (after) BC.timers.banner = setTimeout(go, after); else go();
}

// ---------- the open and the breaks ----------
// Team against team, each on its own color: the visitors at the left, the home team at the right.
function duoHtml(g, { title, sub = [], score = false, foot = '', hint = '' }) {
  const side = (i) => `<div class="duo-side ${i ? 'away' : 'home'}" style="${teamVars(g.teams[i])}">${teamLogo(g.teams[i], { size: 80, title: false })}<span class="duo-name"><b>${esc(g.teams[i].name)}</b>${sub[i] ? `<small>${esc(sub[i])}</small>` : ''}</span>${score ? `<span class="duo-score">${g.score[i]}</span>` : ''}</div>`;
  return `<div class="duo-title" id="duo-title">${esc(title)}</div><div class="duo-sides">${side(1)}${side(0)}</div><div class="duo-foot"><span>${esc(foot)}</span>${hint ? `<em>${hint}</em>` : ''}</div><i class="duo-load" id="duo-load" aria-hidden="true"></i>`;
}
const HINT = TOUCH ? 'Tap to skip' : 'Press any key';
// Whoever holds his phone upright sees the field half as big as he could, and nothing tells him. The
// opening card does, in one line, until it has stood there once for long enough to be read. (It
// shows on an upright phone only, so turning the phone takes it away: see .duo-turn.)
const turnHtml = () => (TOUCH && !S.lessons.turn ? '<p class="duo-turn"><svg viewBox="0 0 30 22" aria-hidden="true"><rect x="2" y="2" width="10" height="17" rx="2" opacity="0.5"/><rect class="on" x="8" y="10" width="20" height="10" rx="2"/><path d="M16 3c4 0 6 1 7 4m-3-1.5l3 2 2-3"/></svg>Turn your phone for a bigger picture</p>' : '');
function turnRead() {
  const el = layer('bc-open');
  if (el?.querySelector('.duo-turn')?.offsetHeight && performance.now() - el.movedAt > 1500) { S.lessons.turn = 1; savePrefs(); }
}
// A card that has the screen to itself, over an aerial shot of the stadium: the call sheet, the
// play clock and the other team wait behind it until it is over, or until any key, tap or pad
// button moves on. `then` is the title it changes to partway (the half that starts).
export const introOn = () => !!(BC.card || BC.open || BC.brk);
// The quarter that is about to start, while its card is still to come (null: no break). The one that
// ended stands until then: its last play has its moment under its own clock, and nobody lines up yet.
export const breakDue = () => BC.brk;
function startCard(stage, html, secs, then = null) {
  const now = performance.now();
  BC.card = { at: now, held: 0, until: now + secs * 1000, then, thenAt: now + secs * 620 };
  document.body.classList.add('pb-card');
  show('bc-open', html);
  stage?.establish(secs);
}
// The first picture of a stadium takes a second or so to get ready. Until then the two teams stand
// there, in their colors and under their crests, and the curtain fades off the picture behind it.
function curtain(g) {
  const el = layer('bc-curtain'); if (!el) return;
  el.innerHTML = [1, 0].map((i) => `<i style="${teamVars(g.teams[i])}">${teamLogo(g.teams[i], { size: 300, title: false })}</i>`).join('');
  clearTimeout(BC.timers['bc-curtain']); el.className = 'bc-curtain'; el.hidden = false; move(el, 'on');
}
function raiseCurtain(stage) {
  const el = layer('bc-curtain'); if (!el || el.hidden || el.classList.contains('out') || !stage?.drawn) return;
  move(el, 'out'); BC.timers['bc-curtain'] = setTimeout(() => hide('bc-curtain'), 600);
}
// The open: who plays whom, where, when and in what weather.
function showOpen(g, stage) {
  const c = openCard(g, records(g)), two = S.gameMeta?.twoPlayer, uid = S.gameMeta?.userTeamId ?? 0;
  const sub = [0, 1].map((i) => (two ? (i ? 'Player 2: arrow keys and Enter' : 'Player 1: WASD and Space')
    : [c.records?.[i], g.teams[i].id === uid && !S.gameMeta?.spectate ? 'Your team' : ''].filter(Boolean).join(' · ')));
  // (A game left and picked up again says how it stands.)
  const back = g.log.some((e) => e.kind !== 'info' && e.kind !== 'sub'), stand = `${g.quarter > 4 ? 'Overtime' : `Quarter ${g.quarter}`}, ${clockText(g.clock)} left. ${ballText(g)}`;
  startCard(stage, duoHtml(g, { title: c.venue, sub, score: back, foot: back ? stand : `${c.playoff ? 'Playoffs. ' : ''}${c.stadium}, ${c.time.toLowerCase()}, ${c.weather.toLowerCase()}`, hint: HINT }) + turnHtml(), 6);
  // Everyone waits in his Poké Ball until the picture cuts to the field.
  stage?.seal();
  if (stage && stage.loaded < 1) { BC.card.load = BC.card.at; layer('bc-open')?.classList.add('loading'); }
  playStinger('open');
  if (!g.neutral) BC.timers.openChant = setTimeout(() => chant(kitOf(g.teams[0]).chant, { times: 2, level: 0.8 }), 2600);
}
// Who has the ball, on which down and where.
const ballText = (g) => (g.phase === 'kickoff' ? `${g.teams[1 - g.poss].name} get the ball` : g.phase === 'play' ? `${g.teams[g.poss].abbr} ball, ${downText(g)} at ${spotText(g)}` : `${g.teams[g.poss].abbr} ball`);
// Back from a break: the score as the quarter starts, and at the half how each side got there.
function showBreak(g, stage, q) {
  const half = q === 3, T = (i) => g.teams[i].team;
  const sub = half ? [0, 1].map((i) => `${T(i).yds} yard${T(i).yds === 1 ? '' : 's'}, ${T(i).fd} first down${T(i).fd === 1 ? '' : 's'}, ${T(i).to} turnover${T(i).to === 1 ? '' : 's'}`) : [];
  const title = half ? 'Halftime' : q > 4 ? 'Overtime' : `Start of quarter ${q}`;
  const foot = q > 4 ? 'Next score wins' : half ? `${g.teams[1 - g.poss].name} get the ball` : ballText(g);
  startCard(stage, duoHtml(g, { title, sub, score: true, foot, hint: HINT }), half ? 5.5 : 3.4, half ? 'Start of quarter 3' : null);
}
// The card is over (or skipped): the game camera and the call sheet come back.
export function endCard(stage) {
  if (!BC.card) return false;
  turnRead();
  BC.card = null;
  document.body.classList.remove('pb-card');
  hide('bc-open');
  stage?.endEstablish();
  stage?.unseal();
  return true;
}
// A key, a tap or a pad button moves on. While the game is still loading the press is kept, and
// counts as soon as everyone is ready (or after a few seconds, on a slow connection).
export function skipCard(stage) {
  if (!BC.card?.load) return endCard(stage);
  BC.card.skip = true;
  return true;
}
// How long the open waits for the models at the most, and for a press made meanwhile (ms).
const LOAD_MAX = 9000, SKIP_MAX = 3500;
// Every frame, between plays: put up the card that is waiting (once no replay or film has the
// field), change it over, and take it down when the aerial shot behind it ends. Returns true when
// the page has to be drawn again.
export function tickCard(g, stage, ready, now = performance.now()) {
  if (BC.dark && g && stage) { BC.dark = false; if (!stage.drawn) curtain(g); }
  raiseCurtain(stage);
  const c = BC.card;
  if (c) {
    if (!stage?.blimp) return endCard(stage);
    // The first seconds of a game: the models and the stadium are still loading. The shot stands
    // still for that long (a moving one would stutter) while a line fills along the card. After
    // that a frame that got stuck costs the card and the shot no time either.
    const wait = c.load && stage.loaded < 1 && now - c.load < (c.skip ? SKIP_MAX : LOAD_MAX);
    const stuck = wait ? now - c.at : Math.min(now - c.at - 100, 3000 - c.held);
    c.at = now;
    if (stuck > 0) { if (!wait) c.held += stuck; c.until += stuck; c.thenAt += stuck; stage.blimp.t0 += stuck; }
    if (c.load) {
      layer('duo-load')?.style.setProperty('--load', stage.loaded.toFixed(3));
      if (wait) return false;
      c.load = 0; layer('bc-open')?.classList.remove('loading');
      if (c.skip) return endCard(stage);
    }
    if (c.then && now > c.thenAt) { const el = layer('duo-title'); if (el) el.textContent = c.then; c.then = null; }
    return now > c.until ? endCard(stage) : false;
  }
  if (!ready || !g || g.final) return false;
  if (BC.open) { BC.open = false; BC.brk = null; showOpen(g, stage); return true; }
  if (BC.brk) { const q = BC.brk; BC.brk = null; BC.drive = null; showBreak(g, stage, q); return true; }
  if (BC.drive) { showDrive(g, BC.drive); BC.drive = null; }
  return false;
}

// The player lower-third before a drive's first snap, once he has done something to talk about (his
// name and position stand over his head anyway).
function showPlayer(info) {
  if (!info || /^No stats/.test(info.line)) return;
  show('bc-third', `<div class="tw-card" style="${teamVars(info.team)}"><span class="tw-spr">${sprite(info.id)}</span>
    <div class="tw-body"><b class="tw-name">${esc(info.name)}</b><p class="tw-line">${esc(posName(info.slot))} · ${esc(info.line)}</p></div></div>`, 4.2);
}

// ---------- the final ----------
// Who won, quarter by quarter, and the player who won it for them. `verdict` and `acts` (the
// buttons) come from the game screen, which knows whose game it was.
export function finalHtml(g, { verdict, acts, fresh = false }) {
  const nq = Math.max(4, g.qs[0].length, g.qs[1].length), star = starOfGame(g);
  const row = (i) => `<div class="fn-team ${g.winner != null && g.winner !== i ? 'lost' : ''}" style="${teamVars(g.teams[i])}">${teamLogo(g.teams[i], { size: 54, title: false })}<b>${esc(g.teams[i].name)}</b>
    <span class="fn-qs" aria-label="By quarter">${Array.from({ length: nq }, (_, q) => `<i>${g.qs[i][q] ?? 0}</i>`).join('')}</span><span class="fn-score">${g.score[i]}</span></div>`;
  return `<div class="ov-final ${fresh ? 'fresh' : ''}" role="dialog" aria-label="Final score"><div class="duo-title">Final<small>${esc(verdict)}</small></div>${row(1)}${row(0)}
    ${star ? `<div class="fn-star">${sprite(star.id)}<span><b>${esc(star.name)}</b><span>Player of the game: ${esc(star.line)}</span></span></div>` : ''}
    <div class="actions">${acts}</div></div>`;
}

// ---------- drive charts ----------
const SEG_COLORS = { run: '#7fdc93', pass: '#4fc3f7', flag: '#ffd23f', sack: '#ff8a7a', to: '#ff8a7a', kick: '#c9c9c9' };
// A drive drawn on a strip of field: the end zones in each team's color, and each snap an arrow
// a row below the last, colored by what it was.
export function driveChartSvg(g, d, { w = 300 } = {}) {
  const segs = driveSegs(g, d);
  const rows = Math.max(1, segs.length), rh = 9, top = 6, h = top * 2 + rows * rh;
  const X = (yd) => 6 + ((yd + 10) / 120) * (w - 12);
  const [H, A] = g.teams.map(kitted);
  const lines = [];
  for (let yd = 0; yd <= 100; yd += 10) lines.push(`<line x1="${X(yd)}" x2="${X(yd)}" y1="2" y2="${h - 2}" stroke="rgba(238,242,230,${yd === 50 ? 0.35 : 0.14})" stroke-width="1"/>`);
  const arrows = segs.map((s, i) => {
    const y = top + i * rh + rh / 2, x1 = X(s.from), x2 = X(s.to), col = SEG_COLORS[s.kind] ?? '#fff';
    const dir = Math.sign(x2 - x1) || (d.team === 0 ? 1 : -1);
    const dash = s.kind === 'kick' ? ' stroke-dasharray="3 2"' : '';
    if (Math.abs(x2 - x1) < 1.5) return `<circle cx="${x1}" cy="${y}" r="2.2" fill="${col}"/>`;
    return `<line x1="${x1}" y1="${y}" x2="${x2 - dir * 3}" y2="${y}" stroke="${col}" stroke-width="2.4"${dash}/><path d="M${x2} ${y} l${-dir * 5} -3.2 v6.4 z" fill="${col}"/>${s.td ? `<circle cx="${x2}" cy="${y}" r="4" fill="none" stroke="#ffd23f" stroke-width="1.5"/>` : ''}`;
  }).join('');
  return `<svg class="drivechart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Drive chart: ${segs.length} snaps">
    <rect x="${X(-10)}" y="0" width="${X(0) - X(-10)}" height="${h}" fill="${H.color}" opacity="0.7"/><rect x="${X(100)}" y="0" width="${X(110) - X(100)}" height="${h}" fill="${A.color}" opacity="0.7"/>
    <rect x="${X(0)}" y="0" width="${X(100) - X(0)}" height="${h}" fill="rgba(47,122,69,0.55)"/>${lines.join('')}${arrows}</svg>`;
}
function showDrive(g, d) {
  // (Three plays and a punt is no story.)
  if (d.plays < 3) return;
  const t = g.teams[d.team];
  show('bc-drive', `<div class="dc-head" style="${teamVars(t)}"><b>${esc(t.abbr)} drive</b><span>${esc(d.result ?? '')}</span></div>
    ${driveChartSvg(g, d, { w: 300 })}<p class="dc-line">${esc(driveLine(g, d))}</p>`, 6);
}

// ---------- moments ----------
// After a play has gone into the game: the board, the music and the crowd for a big one (the band
// itself is the result card's), and the card for a quarter that starts. `before` is the game as
// it was at the snap (score, possession, log length, drives).
export function afterPlay(g, before, stage, { aired = null } = {}) {
  if (!g || !before) return;
  const fresh = g.log.slice(before.logN ?? g.log.length - 1);
  const rank = { td: 5, to: 4, fg: 3, final: 6, quarter: 2 };
  let best = null;
  for (const e of fresh) { const st = stingerFor(g, e, before); if (st && (!best || rank[st.kind] > rank[best.kind])) best = st; }
  const homeCrowd = g.neutral ? null : 0;
  // (After a review: what already aired for the play isn't shown twice.)
  if (best && best.kind === aired) best = null;
  BC.aired = best?.kind ?? aired;
  if (best) {
    playStinger(best.kind);
    if (best.kind !== 'quarter') stage?.stadium.flashBoard(best.text, best.ti != null ? g.teams[best.ti] : null, performance.now());
    if (best.ti === homeCrowd && ['td', 'to', 'fg'].includes(best.kind)) BC.timers.chant = setTimeout(() => chant(kitOf(g.teams[0]).chant, { times: 2 }), 1700);
    if (best.kind === 'final') crowd(1);
  }
  // Back from a break on the aerial shot, once the result has had its moment.
  if (!g.final && fresh.some((e) => e.kind === 'quarter')) { BC.brk = g.quarter; render(); }
  if (fresh.some((e) => e.head === 'Two-minute warning')) flash('Two-minute warning', '', 2600);
  // A game won in overtime ends on the score, not a quarter break: the final follows.
  if (g.final && best?.kind !== 'final' && aired !== 'final') BC.timers.final = setTimeout(() => { BC.aired = 'final'; playStinger('final'); }, best ? 2100 : 0); else if (homeCrowd === g.poss && before.poss === g.poss && g.down === 1 && before.down >= 3 && Math.random() < 0.6) {
    // A home third-down conversion gets the chant too.
    BC.timers.chant = setTimeout(() => chant(kitOf(g.teams[0]).chant, { times: 1 }), 900);
  }
  if (g.drives.length > (before.drives ?? g.drives.length)) BC.drive = g.drives[g.drives.length - 1];
}

// A review has settled the last play. A reversed call rewinds the game and puts the play on the
// books again as it really happened, so the broadcast follows the corrected record: a drive
// chart queued (or up) for the old result comes down, and the corrected play gets its own
// stinger, board and chant (a touchdown given on review, a fumble ruled a takeaway). A score
// taken away needs no graphic of its own: the result card says it was reversed.
export function afterReview(g, before, stage, reversed) {
  if (!g || !before || !reversed) return;
  // (Nor does a quarter that ended on the wrong call bring its card.)
  BC.drive = null; BC.brk = null;
  hide('bc-drive');
  clearTimeout(BC.timers.final);
  afterPlay(g, before, stage, { aired: BC.aired });
}

// Each change of the game flow: the player to watch before a drive's first snap, and the home
// crowd on third down. (The open and the breaks wait their turn in tickCard.)
export function onFlow(st, g, stage, lp = null) {
  if (!g || g.final) return;
  setCrowdBase(venueOf(g).roof ? 0.6 : venueOf(g).time === 'night' ? 1 : venueOf(g).time === 'dusk' ? 0.4 : 0);
  if (st === 'PRE_SNAP' && lp && !lp.kick && g.phase === 'play') {
    const d = g.drive;
    if (d && d.plays === 0 && BC.cardAt !== d.at) { BC.cardAt = d.at; showPlayer(playerToWatch(g)); }
    const key = `${g.playNo}`;
    if (!g.neutral && g.poss === 1 && g.down >= 3 && BC.chantAt !== key) { BC.chantAt = key; chant('defense', { times: 2, level: 0.9 }); }
  }
  if (st === 'LIVE_PLAY' || st === 'SNAP') hide('bc-third');
}
// A call was made: whatever card is up or waiting gives way to the play.
export function onCall(stage) { BC.open = false; BC.brk = null; endCard(stage); hide('bc-drive'); stage?.endEstablish(); }
