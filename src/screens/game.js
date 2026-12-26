// Game screen: scoreboard, the 2D field, the play cards, the game menu and the panels under
// the field (pre-snap board, tendencies, subs, play-by-play, box score, drives), and calling plays.
import { DEF_SLOTS, OFF_SLOTS, SLOTS, ST_SLOTS } from '../ratings.js';
import { WEATHER, bestMultiplier, effectLabel } from '../types.js';
import { DEF_PLAYS, OFF_PLAYS, absSpot, aiDefenseCall, aiOffenseCall, aiTempo, aiTimeouts, callTimeout, canKneelOut, clockText, delayOfGame, downText, fgDistance, fgOdds, justStopped, quarterText, runPlay, snapClock, spotText, xpOdds } from '../engine.js';
import { DEF_FORMATIONS, FORMATIONS, liveKick, worldSpots } from '../live.js';
import { CAMERA_LIMITS, CAMERA_MODES, CAMERA_SHOTS } from '../camera3d.js';
import * as LG from '../league.js';
import { parkQuick, quickGame, render, setScreen } from '../app.js';
import { S, netGame, reduceMotion, save, savePrefs, timers } from '../state.js';
import { soundButtonHtml, soundRowHtml } from './sound.js';
import { P, edgeRow, esc, ovr, posName, powersRow, sprite, teamBadge, typeChips } from '../ui.js';
import { TUT, tutorialHtml, tutorialKeys, tutorialOn, tutorialSets, tutorialVs } from './tutorial.js';
import { adjustHtml, aiFormation, aiFront, callSays, callSheet, callSheetHtml, clockRow, csReset, formFor, frontFor, noteRecent, todoHtml } from './callsheet.js';
import { DIFFICULTY, DIFFICULTY_LEVELS, applyDifficulty } from '../difficulty.js';
import { tendencyLines, typeEdges } from '../scout.js';
import { powerColor, powerLine } from '../powers.js';
import { L3, afterLivePlay, callPending, challengeReady, canRecall, fieldBusy, handLine, handsOn, markBefore, replayReady, resetBetweenGames, stage, startLive, theirCount, theirSnap, takeBack } from './live3d.js';
import { filmReady } from './film.js';
import { keycap } from '../controls.js';
import { driveChartSvg, finalHtml, flash, introOn, scorebugHtml } from './broadcast.js';
import { boothStops } from './booth.js';
import { report as netReport, send as netSend } from '../net.js';

// ---------- game ----------
// A two-player quick game: player one has the home team, player two the away team, and each
// calls and plays their own side. The side "the user" means at any moment is the side calling:
// the offense first, then (once S.p2Call holds the offense's call) the defense.
export function twoPlayer() { return !!S.gameMeta?.twoPlayer; }
export function userSide() {
  if (!S.game) return 0;
  // After a flag the side it was against decides, alone.
  if (twoPlayer()) return S.game.phase === 'penalty' && S.game.pending ? S.game.pending.offended : S.p2Call ? 1 - S.game.poss : S.game.poss;
  const uid = S.gameMeta?.userTeamId ?? 0;
  return S.game.teams[0].id === uid ? 0 : 1;
}
// Watch mode (spectator / streamer): the AI calls and plays both sides. A quick "Watch a game"
// sets it for that game only (gameMeta.spectate); picking Watch in the menu keeps it as the mode.
// (Never online: a seat there is a player's.)
export function spectating() { return !twoPlayer() && !netGame() && (S.gameMeta?.spectate ?? !!S.spectate); }
// A playoff game between two other teams (season page, Watch): nothing in it is yours to call.
export function theirGame() { return !!S.gameMeta?.spectate && !S.gameMeta.quick; }
// The other side is ahead and takes a knee until the game is over, and your timeouts cannot stop it:
// there is nothing left to call against it.
const runsOut = (g) => g.phase === 'play' && !twoPlayer() && !netGame() && g.poss !== userSide() && canKneelOut(g);
// The tempo asked for: with two players each side has its own.
export const tempoFor = () => (twoPlayer() ? S.tempo2?.[userSide()] : S.tempo) ?? 'auto';
export function setTempo(v) { if (twoPlayer()) (S.tempo2 ??= {})[userSide()] = v; else S.tempo = v; }
// The AI calls downs for your side: Auto, and Watch unless you have taken the next call.
export function aiCalls() { return S.coach || (spectating() && !S.takeOver); }
export function needsUser(g) {
  if (g.final) return false;
  if (netGame()) {
    const us = userSide();
    if (g.phase === 'penalty') return g.pending?.offended === us;
    if (g.phase === 'pat' || g.phase === 'kickoff') return g.poss === us;
    return true;
  }
  if (twoPlayer()) return true;
  if (spectating() && !S.takeOver) return false;
  // Taking a call in Watch mode hands you the next decision that is yours, as in Play.
  const auto = S.coach && !S.takeOver;
  // The try and the kickoff are yours when your side kicks (in Auto, only in the 4th quarter).
  // After a flag, the call is yours when the foul was against you (in Auto, only in the 4th quarter).
  if (g.phase === 'penalty') return g.pending?.offended != null && !!g.manual?.[g.pending.offended] && (!auto || g.quarter >= 4);
  if (g.phase === 'pat' || g.phase === 'kickoff') return !!g.manual?.[g.poss] && (!auto || g.quarter >= 4);
  if (runsOut(g)) return false;
  if (!auto) return true;
  return g.down >= 3 || ((g.quarter === 2 || g.quarter >= 4) && g.clock <= 120) || g.quarter >= 5;
}

function renderField(g) {
  const dir = g.poss === 0 ? 1 : -1;
  const los = absSpot(g.poss, g.spot);
  const first = g.spot + g.toGo < 100 ? absSpot(g.poss, g.spot + g.toGo) : null;
  const X = (yd) => ((yd + 10) / 120) * 100;
  const Y = (y) => ((26.65 + y) / 53.3) * 100;
  const players = [];
  for (const [ti, side] of [[g.poss, 'off'], [1 - g.poss, 'def']]) {
    const t = g.teams[ti];
    for (const s of SLOTS.filter((x) => x.side === side)) {
      const id = t.lineup[s.key];
      const x = clampN(los + dir * s.x, -9, 109), y = s.y * dir;
      players.push(`<span class="fp ${side}" data-pid="${id}" style="left:${X(x)}%;top:${Y(clampN(y, -25, 25))}%;--team:${t.color}" title="${esc(P(id).name)} (${posName(s.key)})">${sprite(id)}</span>`);
    }
  }
  const yardLines = [];
  for (let yd = 10; yd <= 90; yd += 10) yardLines.push(`<span class="yl" style="left:${X(yd)}%"><em>${yd <= 50 ? yd : 100 - yd}</em></span>`);
  return `<div class="field" id="field">
    <div class="ez left" style="--team:${g.teams[0].color}"><span>${esc(g.teams[0].abbr)}</span></div>
    <div class="ez right" style="--team:${g.teams[1].color}"><span>${esc(g.teams[1].abbr)}</span></div>
    ${yardLines.join('')}
    <span class="losline" style="left:${X(los)}%"></span>
    ${first != null ? `<span class="firstline" style="left:${X(first)}%"></span>` : ''}
    ${players.join('')}
    <span class="football" id="football" style="left:${X(los)}%;top:50%"></span>
  </div>`;
}
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

function scoreboard(g) {
  const [H, A] = g.teams;
  const pos = (i) => (g.poss === i && !g.final ? '<span class="possdot" title="Has the ball"></span>' : '');
  return `<div class="scoreboard">
    <div class="sb-team" style="--team:${A.color}"><span class="sb-abbr">${esc(A.abbr)}</span>${pos(1)}<span class="sb-score">${g.score[1]}</span>${g.final ? '' : timeoutPips(g, 1)}</div>
    <div class="sb-mid"><span class="sb-q">${g.final ? 'FINAL' : quarterText(g.quarter)}</span><span class="sb-clock ${g.clockRunning ? 'run' : ''}">${g.final ? '' : clockText(g.clock)}</span></div>
    <div class="sb-team home" style="--team:${H.color}">${g.final ? '' : timeoutPips(g, 0)}<span class="sb-score">${g.score[0]}</span>${pos(0)}<span class="sb-abbr">${esc(H.abbr)}</span></div>
    <div class="sb-info">${g.final ? `${esc(g.teams[g.winner ?? 0].name)} ${g.winner == null ? 'tie' : 'win'}` : `${downText(g)} · Ball on ${spotText(g)}`} · ${WEATHER[g.weather].name}</div>
  </div>`;
}

// Timeouts left for a side, as three marks.
function timeoutPips(g, ti) {
  const n = g.timeouts?.[ti] ?? 3;
  return `<span class="tos ${ti === 0 ? 'home' : 'away'}" title="${esc(g.teams[ti].abbr)}: ${n} timeout${n === 1 ? '' : 's'} left">${[0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
}

function playCards(g, { keys = false } = {}) {
  const { onOff, groups, fit, why } = callSheet(g);
  const fg = fgDistance(g);
  const card = ({ call, label }, fam) => {
    const p = onOff ? OFF_PLAYS[call] : DEF_PLAYS[call];
    const extra = call === 'fg' && onOff ? `${fg} yards · ${Math.round(fgOdds(g) * 100)}%` : call === 'xp' ? `33 yards · ${Math.round(xpOdds(g) * 100)}%` : p.blurb;
    return `<button class="play f-${fam} ${call === fit ? 'fit' : ''}" data-act="call" data-call="${call}">
      <b>${p.name}</b><span>${extra}</span>${call === fit ? `<em class="fittag">${why ? esc(`Fits: ${why}`) : 'Fits this down'}</em>` : ''}${keys && label ? `<kbd>${label}</kbd>` : ''}</button>`;
  };
  const head = onOff ? `<div class="callhead"><h3>${downText(g)} at ${spotText(g)}</h3><span class="muted">Call your offense</span></div>`
    : `<div class="callhead"><h3>${downText(g)} at ${spotText(g)}</h3><span class="muted">${esc(g.teams[g.poss].abbr)} ball · call your defense</span></div>`;
  return `${head}${clockRow(g, onOff)}${powersRow(g, userSide())}<div class="playgroups">${groups.map(([fam, label, cs]) => `<div class="pgroup"><h4>${label}</h4>
    <div class="plays">${cs.map((c) => card(c, fam)).join('')}</div></div>`).join('')}</div>`;
}

function lastPlayHtml(g) {
  const e = [...g.log].reverse().find((x) => x.kind !== 'sub');
  if (!e) return '';
  const tone = e.highlight === 'td' || e.kind === 'score' ? 'td' : e.highlight === 'turnover' || e.kind === 'turnover' ? 'to' : e.highlight === 'sack' ? 'sack' : e.highlight === 'big' ? 'big' : '';
  const calls = e.off ? `<span class="calls">${OFF_PLAYS[e.off].name} vs ${DEF_PLAYS[e.def]?.name ?? ''}</span>` : '';
  return `<div class="lastplay ${tone}">${calls}<p>${esc(e.text).replace('It&#39;s super effective!', '<mark>It&#39;s super effective!</mark>')}</p></div>`;
}

export function renderGame() {
  const g = S.game;
  if (!g) return `<section><p>No game in progress.</p></section>`;
  const us = userSide();
  const now = performance.now();
  // The call sheet only comes up once the result has been shown and the teams have reset.
  const decide = !g.final && needsUser(g) && !S.busy && !L3.lp && !(L3.resultUntil > now) && !(L3.resetUntil > now && !L3.preview?.lp?.set) && !onlineWaiting();
  const simOff = L3.lp && L3.lp.phase !== 'pre' ? 'disabled' : '';
  // A game against another person cannot be simmed from one side.
  const simBtns = netGame() ? '' : `<button class="btn" data-act="sim" data-stop="drive" ${simOff}>Sim drive</button>
        <button class="btn" data-act="sim" data-stop="quarter" ${simOff}>Sim quarter</button>
        <button class="btn" data-act="sim" data-stop="game" ${simOff}>Sim to the end</button>`;
  // An online league game against the AI was played here: its final goes to the server once.
  // (Not one the booth is about to change.)
  if (g.final && S.gameMeta?.local && !S.gameMeta.reported && !callPending()) { S.gameMeta.reported = true; netReport(S.gameMeta.key, g); }
  if (stage) return fieldScreen(g, decide, simBtns);
  let controls;
  if (g.final) {
    controls = `<div class="card final callcard"><h2>${verdictText(g)}, ${Math.max(...g.score)} to ${Math.min(...g.score)}</h2>
      <div class="actions">${finalButtons()}</div></div>`;
  } else {
    let head;
    if (decide) head = playCards(g) + presnapHtml(g) + tendenciesHtml(g);
    else head = `${onlineNotice()}<div class="callhead"><h3>${netGame() ? onlineWaitText() : S.busy ? 'Play in progress' : 'AI calling this down'}</h3><span class="muted">${spectating() ? `Watch mode: the AI calls both sides. <button class="btn tiny" data-act="takeover">${S.takeOver ? 'Hand it back' : 'Call next play'}</button>` : 'Auto mode hands you 3rd and 4th downs and the last two minutes'}</span></div>`;
    controls = `<div class="card callcard">${head}<div class="simrow">${modeHtml()}${simBtns}</div></div>`;
  }
  return `<section class="game">
    ${scoreboard(g)}
    <div class="fieldwrap">${renderField(g)}</div>
    ${lastPlayHtml(g)}
    ${controls}
    ${detailTabs(g)}
    <p class="small muted">You coach ${esc(g.teams[us].name)}. ${WEATHER[g.weather].name}: ${WEATHER[g.weather].text}.${S.online ? ` Ping <b id="net-ping">${S.net?.ping != null ? `${S.net.ping} ms` : '…'}</b>.` : ''}</p>
  </section>`;
}

// ---------- the 3D game's screen ----------
// The field fills the window. Over it: the scorebug and the corner buttons, one thing at a time on
// the bottom edge (the call sheet, the strip at the line, or who the game is waiting for), and a
// panel down the right side while the menu or the box score is open. The layers that outlive a
// re-render (the result, the captions, the prompts) belong to the stage (live3d.js).
// What was up at the last render, by place: only something new slides in.
const up = {};
function isNew(place, what) { const was = up[place]; up[place] = what; return !!what && was !== what; }

function fieldScreen(g, decide, simBtns) {
  const lp = L3.lp, settled = !lp && !callPending() && !((g.final ? Math.max(L3.resultUntil, L3.resetUntil) : L3.resultUntil) > performance.now()), watched = spectating() && (S.coachDown || lp?.user == null);
  const at = tutorialSets() && !lp ? '' : netGame() && (S.netDown || S.net?.paused) ? 'notice' : g.final ? (settled ? 'final' : '') : introOn() ? '' : lp ? (watched ? 'watch' : lp.phase === 'pre' ? 'lined' : '')
    : decide ? 'sheet' : spectating() ? 'watch' : L3.resultUntil > performance.now() ? '' : 'wait';
  const fresh = isNew('dock', at);
  if (fresh && at === 'sheet') L3.sheetAt = performance.now();
  const dock = at === 'notice' ? onlineNotice() : at === 'final' ? finalHtml(g, { verdict: verdictText(g), acts: finalButtons(), fresh }) : at === 'watch' ? watchChip()
    : at === 'lined' ? stripHtml(g, lp) : at === 'sheet' ? callSheetHtml(g, { fresh })
    // (A computer that calls for the other side; for your own there is nothing to wait for.)
    : at === 'wait' && (netGame() || (!twoPlayer() && g.poss !== userSide())) ? `<div class="pill wait"><span>${netGame() ? onlineWaitText() : `${esc(g.teams[g.poss].abbr)} ${g.phase === 'kickoff' ? 'are lining up to kick' : g.phase === 'pat' ? 'are lining up the try' : runsOut(g) ? 'run out the clock' : 'are picking a play'}`}</span></div>` : '';
  const panel = S.menuOpen ? 'menu' : S.detailsOpen ? 'details' : '';
  // (It takes the place of the sound panel, which it would cover.)
  if (panel) S.soundOpen = false;
  const slide = isNew('panel', panel);
  return `<section class="game g3d ${spectating() ? 'spectate' : ''}${twoPlayer() ? 'two' : ''}"><div class="stage-slot" id="stage-slot">
      ${at === 'final' ? '' : broadcastBar(g)}
      <div class="hud-corner">${S.online && S.net?.code ? `<span class="netchip"><b>${esc(S.net.code)}</b><small id="net-ping">${S.netDown ? 'reconnecting…' : S.net.ping != null ? `${S.net.ping} ms` : '…'}</small></span>` : ''}${soundButtonHtml()}
        <button class="menubtn" id="menubtn" data-act="menu" aria-expanded="${!!S.menuOpen}" aria-label="Game menu"><span class="mb-ico" aria-hidden="true"></span><span class="mb-txt">Menu</span>${keycap('M', L3.lp ? null : 'Start')}</button></div>
      ${dock}
      <div class="tut-slot" id="tut-slot">${tutorialHtml()}</div>
      ${S.debug ? debugHtml() : ''}
      ${panel === 'menu' ? menuHtml(g, simBtns, slide) : panel === 'details' ? detailsDrawer(g, slide) : ''}
    </div></section>`;
}

// Before the snap: what you called and what to do with it, what can still be changed, and one thing
// to press. Two players see only each other's formation; a kick names the kick, and the return or the
// block on the other side. A kick the other team takes by itself needs no strip at all.
function stripHtml(g, lp) {
  if (lp.kick && L3.autoSnap != null) return '';
  const offLook = FORMATIONS[lp.formation]?.name ?? '', defLook = DEF_FORMATIONS[lp.defFormation]?.name ?? '';
  const call = OFF_PLAYS[L3.off], kick = call?.name ?? 'Kick', stop = !lp.kick ? '' : lp.kick.ko ? 'Kick return' : lp.kick.punt ? 'Punt return' : 'Field goal block';
  const ours = !lp.p2 && lp.user === lp.o;
  const [mine, says] = lp.kick ? (lp.p2 ? [kick, `${g.teams[lp.o].abbr} kicking to ${g.teams[lp.d].abbr}`] : ours ? [kick, callSays(g, call, L3.off)] : [stop, `${g.teams[lp.o].abbr}: ${kick}`])
    : lp.p2 ? [offLook, `against ${defLook}`] : ours ? [call.name, call.blurb] : [DEF_PLAYS[L3.def].name, DEF_PLAYS[L3.def].blurb];
  const { bar, pick } = S.coachDown || lp.p2 ? { bar: '', pick: '' } : adjustHtml(lp);
  const word = lp.kick ? (lp.p2 || ours ? 'Kick' : 'Ready') : lp.p2 || ours ? 'Snap' : 'Start';
  // (Pressed while they are still walking up: they run to their spots, and it goes when they are set.)
  const going = L3.snapWant && !lp.set, wait = theirSnap(lp);
  return `<div class="lined3">${pick}<div class="ls-row"><span class="pl-play" ${lp.kick || lp.p2 ? '' : `title="${esc(`${offLook} against ${defLook}`)}"`}><b>${esc(mine)}</b><small>${todoHtml(lp) || esc(says)}</small></span>${bar}
      ${!canRecall() ? '' : `<button class="btn" data-act="recall">Back to plays ${keycap('Esc', 'B')}</button>`}
      ${wait ? `<span class="ls-wait">Waiting for the ${lp.kick ? 'kick' : 'snap'}</span>` : `<button class="ls-snap${going ? ' going' : tutorialKeys().includes('action') ? ' hl' : ''}" data-act="snap">${going ? 'Hurry up!' : `${word} ${keycap(lp.p2 && lp.o === 1 ? 'Enter' : 'Space', 'A')}`}</button>`}</div></div>`;
}

// The final: how it ended for you, and where to go from here.
function verdictText(g) {
  if (g.winner == null) return 'Tie game';
  const W = g.teams[g.winner];
  return twoPlayer() ? `Player ${g.winner + 1} wins` : spectating() && S.gameMeta?.spectate ? `${esc(W.name)} win` : W.id === (S.gameMeta?.userTeamId ?? 0) ? 'You win' : 'You lose';
}
function finalButtons() {
  if (S.online) return onlineFinalButtons();
  if (!S.gameMeta?.quick) return '<button class="btn primary" data-act="finishgame">Back to the season</button><button class="btn" data-act="details">Box score <kbd>L</kbd></button>';
  const [act, label] = twoPlayer() ? ['quick2', 'Play again'] : S.gameMeta.spectate ? ['watchgame', 'Watch another'] : ['quick', 'Play again'];
  return `<button class="btn primary" data-act="${act}">${label}</button><button class="btn" data-act="details">Box score <kbd>L</kbd></button><button class="btn" data-act="home">Main menu</button>
    ${S.streamer ? '<span class="small">The next game kicks off shortly.</span>' : ''}`;
}

// The game's details: play-by-play, box score, drives, and the lineup with its subs, as tabs.
function detailTabs(g) {
  return `<div class="tabs" role="tablist">${[['log', 'Play-by-play'], ['box', 'Box score'], ['drives', 'Drives'], ['lineup', 'Lineup and subs']].map(([k, l]) => `<button role="tab" aria-selected="${S.gameTab === k}" class="tab ${S.gameTab === k ? 'on' : ''}" data-act="gtab" data-tab="${k}">${l}</button>`).join('')}</div>
    <div class="card tabbody">${S.gameTab === 'log' ? logHtml(g) : S.gameTab === 'box' ? boxHtml(g) : S.gameTab === 'lineup' ? lineupHtml(g) : drivesHtml(g)}</div>`;
}
// The same tabs as a drawer over the side of the field (L, or the menu).
function detailsDrawer(g, fresh) {
  return `<div class="gpanel gdrawer ${fresh ? 'fresh' : ''}" id="gpanel" role="dialog" aria-label="Game details" tabindex="-1">
    <div class="gp-head"><h2>Game details</h2><button class="btn" data-act="details">Close ${keycap('L', 'B')}</button></div>
    <div>${detailTabs(g)}</div></div>`;
}

// Watch mode's thin HUD: one chip in the corner, with the key that takes the next call.
function watchChip() {
  return `<div class="pill wait spec"><span class="live-dot" aria-hidden="true"></span><span>${S.takeOver ? 'Your call is next' : 'Watching'}</span>
    ${theirGame() ? '' : `<button class="btn" data-act="takeover" aria-pressed="${!!S.takeOver}">${S.takeOver ? 'Hand it back' : 'Call the next play'} <kbd>O</kbd></button>`}</div>`;
}

// Broadcast scoreboard: the scorebug from the broadcast package (screens/broadcast.js).
function broadcastBar(g) {
  return scorebugHtml(g, { pclock: L3.pclock, scored: L3.scoreFlash, live: !!L3.lp && L3.lp.phase !== 'pre', beat: Math.max(L3.resultUntil, L3.resetUntil) > performance.now(), kind: L3.lp && L3.lp.phase !== 'dead' ? L3.lp.kind : null });
}

// Who runs the game: Play (you call every play and control your Pokémon), Coach (you call
// every play and the AI plays it out) or Auto (the AI also calls routine downs; 3rd and 4th
// downs and the last two minutes of a half are yours).
const MODES = [['play', 'Play', 'You call the plays and control your Pokémon'], ['coach', 'Coach', 'You call the plays, the AI plays them'], ['auto', 'Auto', 'The AI calls routine downs too; you call 3rd and 4th downs and the last two minutes'],
  ['watch', 'Watch', 'The AI calls and plays both sides. Call next play (O) takes the next down']];
const modeOf = () => (spectating() ? 'watch' : S.coach ? 'auto' : S.watch ? 'coach' : 'play');
function modeHtml() {
  if (tutorialOn()) return '<p class="small muted mode-note">Practice: you call and play every down yourself.</p>';
  if (twoPlayer() || netGame()) return '<p class="small muted mode-note">Two players: each of you calls and plays your own side.</p>';
  if (theirGame()) return '<p class="small muted mode-note">Two other teams play this one. The AI calls and plays both sides.</p>';
  const cur = modeOf();
  return `<div class="gm-row seg modes" role="radiogroup" aria-label="Mode">${MODES.map(([k, l, d]) => `<button class="btn tiny ${cur === k ? 'on' : ''}" data-act="mode" data-mode="${k}" role="radio" aria-checked="${cur === k}" title="${d}">${l}</button>`).join('')}</div>
    <p class="small muted mode-note">${MODES.find(([k]) => k === cur)[2]}.</p>`;
}
// Rookie, Pro or Legend: a preference kept between games, and applied to the game in progress
// from the next play.
export function difficultyHtml({ league = true } = {}) {
  const cur = S.difficulty ?? 'pro';
  return `<div class="gm-row seg diffs" role="radiogroup" aria-label="Difficulty">${DIFFICULTY_LEVELS.map((k) => `<button class="btn tiny ${cur === k ? 'on' : ''}" data-act="difficulty" data-level="${k}" role="radio" aria-checked="${cur === k}" title="${esc(DIFFICULTY[k].blurb)}">${DIFFICULTY[k].name}</button>`).join('')}</div>
    <p class="small muted mode-note">${esc(DIFFICULTY[cur].blurb)}.${league ? ' Only in your own games: the rest of the league plays the same at every level.' : ''}</p>`;
}
export function setDifficulty(k) {
  if (!DIFFICULTY[k]) return;
  S.difficulty = k;
  if (S.game && !S.game.final) applyDifficulty(S.game, k, S.gameMeta?.userTeamId ?? 0);
  savePrefs(); save(); render();
}
export function setMode(k) {
  S.coach = k === 'auto'; S.watch = k !== 'play'; S.spectate = k === 'watch'; S.takeOver = false;
  if (S.gameMeta && 'spectate' in S.gameMeta) S.gameMeta.spectate = S.spectate;
  handLine(k);
  savePrefs(); render(); autoAdvance();
}
// Watch mode: take (or hand back) the next call. The call sheet comes up at the next down your
// side has to call, and the AI takes over again once you have called it.
export function toggleTakeOver() {
  if (!spectating() || theirGame() || !S.game || S.game.final) return;
  S.takeOver = !S.takeOver;
  clearTimeout(timers.auto);
  render(); autoAdvance();
}

// The game menu, a panel down the right side. First what it is opened for in the middle of a game,
// all of it in view at once: the controls, the sound, what to do with this game and the way out. How
// the game is played and what the picture is like are set once and left: they are a page further.
function menuHtml(g, simBtns, fresh) {
  const seg = (label, opts, attrs) => `<div class="gm-row seg" role="group" aria-label="${label}">${opts.map(([k, l, on]) => `<button class="btn ${on ? 'on' : ''}" ${attrs(k)} aria-pressed="${on}">${l}</button>`).join('')}</div>`;
  const row = (act, label, key, on = true, note = '') => `<button class="btn" data-act="${act}" ${on ? '' : 'disabled'}><span class="ml">${label}</span><span>${note}${key ? ` <kbd>${key}</kbd>` : ''}</span></button>`;
  const check = (id, on, label, note = '') => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}${note ? `<small>${note}</small>` : ''}</span></label>`;
  const page = (title, body) => `<div class="gpanel ${fresh ? 'fresh' : ''}" id="gpanel" role="dialog" aria-label="Game menu" tabindex="-1">
    <div class="gp-head"><h2>${title}</h2><button class="btn" data-act="menu">Back to the game ${keycap('M', 'B')}</button></div>${body}</div>`;
  if (fresh) S.menuPage = '';
  if (S.menuPage === 'settings') return page('<button class="btn" data-act="menupage">Menu</button> Settings', `
    <section><h4>How you play</h4>${modeHtml()}${twoPlayer() || netGame() || theirGame() ? '' : difficultyHtml()}</section>
    <section><h4>Camera <kbd>C</kbd></h4>${seg('Camera', CAMERA_MODES.map(([k, l]) => [k, l, S.cam === k]), (k) => `data-act="cam" data-cam="${k}"`)}</section>
    <section><h4>Picture</h4>${seg('Graphics', [['auto', 'Automatic', S.quality === 'auto'], ['high', 'Best', S.quality === 'high'], ['low', 'Fast', S.quality === 'low']], (k) => `data-act="quality" data-q="${k}"`)}
      ${check('g-hl', S.highlights, 'Replay big plays on their own', reduceMotion ? 'Off while your system asks for less motion' : '')}${check('g-wx', S.weatherFx, 'Weather effects', WEATHER[g.weather].name)}
      ${check('g-names', S.names, 'Name over your player all through the play', 'Otherwise before the snap and while he has the ball')}${check('g-pips', S.pips, 'Rings in the team colors', 'Whole for the offense, in dashes for the defense')}
      ${handsOn() ? check('g-keys', S.keyStrip, 'Always show the keys on screen') : ''}${S.debug ? check('g-debug', S.debug, 'Debug view') : ''}</section>`);
  const league = S.league && !S.gameMeta?.quick, later = L3.lp ? 'between plays' : 'after a play', left = g.challenges?.[userSide()] ?? 1;
  const box = !(L3.lp && L3.lp.phase !== 'dead' && L3.lp.user != null && !S.coachDown), chal = challengeReady();
  return page('Menu', `
    <section><div class="gm-list">${row('help', 'Every control', '?')}${netGame() || tutorialOn() ? '' : row('tutorial', 'Practice the controls', '', true, 'this game is kept')}
      <button class="btn" data-act="menupage" data-page="settings"><span class="ml">Settings</span><span>${twoPlayer() || netGame() || theirGame() ? '' : 'mode, difficulty, '}camera, picture</span></button></div></section>
    <section><h4>Sound <kbd>U</kbd></h4>${soundRowHtml()}<div class="gm-list">${row('sound', 'Commentary, crowd, effects, music', '')}</div></section>
    <section><h4>This game</h4><div class="gm-list">
      ${row('details', 'Box score and play-by-play', 'L', box, box ? '' : 'between plays')}${row('replay', 'Replay the last play', 'Y', replayReady(), replayReady() ? '' : later)}${row('film', 'Film room', 'J', filmReady(), filmReady() ? '' : later)}
      ${row('challenge', 'Challenge the last call', 'G', chal, !left ? 'used this half' : chal ? '1 left this half' : L3.lp ? later : 'after a close call')}</div>
      ${simBtns && !tutorialOn() ? `<div class="gm-row seg">${simBtns}</div>` : ''}</section>
    <section><h4>Leave</h4><div class="gm-list">${league ? `<button class="btn" ${g.final ? 'data-act="finishgame"' : 'data-act="go" data-to="season"'}><span class="ml">Back to the season</span></button>` : ''}${row('home', 'Main menu', '', true, S.online ? 'your seat stays yours' : !tutorialOn() ? 'this game is kept' : TUT.back ? 'your real game waits there' : 'practice ends')}</div></section>`);
}

// Debug view: the play state, the formation check for the play on the field, and the broadcast
// camera's calibration sliders. Off in normal play (menu or the ` key turns it on).
function debugHtml() {
  const lp = L3.lp ?? L3.preview?.lp;
  const issues = lp?.formationIssues ?? [];
  const slider = (k, label, unit) => {
    const [lo, hi] = CAMERA_LIMITS[k];
    const v = S.cal[S.calShot][k];
    return `<label class="cal"><span>${label}</span><input type="range" id="cal-${k}" min="${lo}" max="${hi}" step="${k === 'zoom' ? 0.05 : 0.5}" value="${v}"><output id="calv-${k}">${v}${unit}</output></label>`;
  };
  return `<div class="dbg card" aria-label="Debug view">
    <h4>Debug <span class="muted" id="dbg-state">${L3.flow ?? ''}</span></h4>
    <p class="small ${issues.length ? 'bad' : 'good'}">${lp ? (issues.length ? `Formation: ${issues.length} problem${issues.length === 1 ? '' : 's'}: ${esc(issues.slice(0, 3).join('; '))}` : 'Formation check passed: 11 on 11, 7 on the line, no overlaps') : 'No formation on the field'}</p>
    <h4>Camera lenses</h4>
    <div class="gm-row">${CAMERA_SHOTS.map(([k, n]) => `<button class="btn tiny${S.calShot === k ? ' on' : ''}" data-act="calshot" data-k="${k}">${n}</button>`).join('')}</div>
    ${slider('pitch', 'Pitch', '°')}${slider('fov', 'Field of view', '°')}${slider('zoom', 'Zoom out', '×')}
    <button class="btn tiny" data-act="calreset">Reset camera</button>
  </div>`;
}

function presnapHtml(g) {
  const us = userSide();
  const onOff = g.poss === us;
  const { rows, good, bad } = typeEdges(g, us);
  const group = (key, title) => `<div><h4>${title}</h4><ul>${rows.filter((r) => r.group === key).map(edgeRow).join('')}</ul></div>`;
  return `<details class="presnap" ${S.presnapClosed ? '' : 'open'}><summary>Pre-snap board <span class="muted small">${good} type edge${good === 1 ? '' : 's'} for you, ${bad} for them</span></summary>
    <div class="edges">${group('trench', onOff ? 'Your line vs their front' : 'Your front vs their line')}${group('cover', onOff ? 'Your receivers vs their coverage' : 'Your coverage vs their receivers')}</div></details>`;
}

function tendenciesHtml(g) {
  const lines = tendencyLines(g, userSide());
  if (!lines.length) return '<p class="small muted tend">Their tendencies show up here after a few drives.</p>';
  return `<div class="tend"><h4>${esc(g.teams[1 - userSide()].abbr)} tendencies this game</h4><ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul></div>`;
}

// Coach's substitutions: pick a slot, then a bench Pokémon.
function lineupHtml(g) {
  const us = userSide(), t = g.teams[us], opp = g.teams[1 - us];
  const can = !g.final && !S.busy && !L3.lp;
  const sel = S.subSel;
  const onField = new Set(Object.values(t.lineup));
  const bench = t.roster.filter((id) => !onField.has(id) && !t.out?.[id]);
  const hurt = Object.keys(t.out ?? {}).map(Number);
  const across = {};
  for (const [o, d] of LG.MATCHUP_PAIRS) { across[o] ??= d; across[d] ??= o; }
  const slotRow = (k) => {
    const id = t.lineup[k], e = Math.round(t.energy[id] ?? 100);
    const locked = t.locks?.[k] != null, starter = t.starters[k];
    return `<li class="${sel === k ? 'sel' : ''}"><button class="subslot" data-act="subslot" data-slot="${k}" ${can ? '' : 'disabled'}>
      <span class="slot">${posName(k)}</span>${sprite(id, 'xs')}<span class="cn">${esc(P(id).name)}</span>${ovr(P(id).ovr[k])}<span class="en ${e < 60 ? 'low' : ''}">${e}% <small>energy</small></span>
      ${locked ? '<span class="lock">Coach</span>' : id !== starter ? '<span class="lock auto">Auto sub</span>' : ''}</button>
      ${locked ? `<button class="btn tiny" data-act="subback" data-slot="${k}" ${can ? '' : 'disabled'}>Starter back</button>` : ''}</li>`;
  };
  let pickList = '';
  if (sel) {
    const foe = opp.lineup[across[sel]];
    pickList = `<div class="card subpick"><h4>Sub in at ${posName(sel)}${foe ? ` · across from ${esc(P(foe).name)} (${P(foe).types.join('/')})` : ''}</h4>
      ${bench.length ? `<ul>${bench.map((id) => {
        const m = foe ? bestMultiplier(P(id), P(foe)) : 1;
        const lbl = effectLabel(m);
        return `<li><button class="subslot" data-act="subin" data-id="${id}" ${can ? '' : 'disabled'}>${sprite(id, 'xs')}<span class="cn">${esc(P(id).name)}</span><span class="types">${typeChips(P(id).types)}</span>${ovr(P(id).ovr[sel])}
          <span class="en">${Math.round(t.energy[id] ?? 100)}% <small>energy</small></span>${lbl ? `<span class="eff ${m > 1 ? 'se' : m === 0 ? 'ne' : 'nve'}">${lbl}</span>` : ''}</button></li>`;
      }).join('')}</ul>` : '<p class="muted small">Nobody on the bench. A 28-round league carries four backups.</p>'}
      <button class="btn tiny" data-act="subcancel">Cancel</button></div>`;
  }
  return `<p class="small muted">Pick a slot, then a bench Pokémon. Your subs stay in until you send the starter back, and the auto-sub leaves those slots alone.${can ? '' : ' Subs wait until the play is over.'}</p>
    ${hurt.length ? `<p class="small"><span class="cond hurt">Injured</span> ${hurt.map((id) => `${esc(P(id).name)} (out ${t.out[id]} more ${t.out[id] === 1 ? 'game' : 'games'})`).join(', ')}. They can't return this game.</p>` : ''}
    <div class="subgrid"><div><h4>Offense</h4><ul class="sublist">${OFF_SLOTS.map(slotRow).join('')}</ul></div>
    <div><h4>Defense</h4><ul class="sublist">${DEF_SLOTS.map(slotRow).join('')}</ul><h4>Special teams</h4><ul class="sublist">${ST_SLOTS.map(slotRow).join('')}</ul></div></div>${pickList}`;
}

function logHtml(g) {
  const rows = g.log.slice(-80).reverse();
  return `<ol class="pbp">${rows.map((e) => {
    // The down belongs to the team that snapped it, not the one with the ball after (a punt, a turnover).
    const t = g.teams[e.team ?? e.poss];
    const sit = e.down ? `${['', '1st', '2nd', '3rd', '4th'][e.down]} & ${e.spotBefore + e.toGo >= 100 ? 'Goal' : e.toGo}` : '';
    return `<li class="k-${e.kind} ${e.highlight ? `h-${e.highlight}` : ''}"><span class="when">${quarterText(e.q)} ${clockText(e.clock)}</span>
      ${e.down ? `<span class="sit">${teamBadge(t)} ${sit}</span>` : ''}<span class="txt">${esc(e.text).replace('It&#39;s super effective!', '<mark>It&#39;s super effective!</mark>')}${(e.powers ?? []).map((c) => ` <span class="pw-log ${c.on ? 'on' : ''}" style="--pw:${powerColor(c.id)}">${esc(powerLine(c))}</span>`).join('')}</span></li>`;
  }).join('')}</ol>`;
}

// The score by quarters.
export function lineHtml(g) {
  const qs = [0, 1].map((i) => g.qs[i]);
  const nQ = Math.max(4, qs[0].length, qs[1].length);
  return `<div class="tablewrap"><table class="linescore"><thead><tr><th></th>${Array.from({ length: nQ }, (_, i) => `<th class="num">${i < 4 ? i + 1 : 'OT'}</th>`).join('')}<th class="num">T</th></tr></thead>
    <tbody>${[1, 0].map((i) => `<tr><td>${teamBadge(g.teams[i])}</td>${Array.from({ length: nQ }, (_, q) => `<td class="num">${qs[i][q] ?? 0}</td>`).join('')}<td class="num"><b>${g.score[i]}</b></td></tr>`).join('')}</tbody></table></div>`;
}

// (players: only what each player did, for a page that draws the score and the teams' numbers itself.)
export function boxHtml(g, { players: only = false } = {}) {
  const T = (i) => g.teams[i].team;
  const fmtTop = (s) => clockText(s);
  const rowsT = [['First downs', (i) => T(i).fd], ['Total yards', (i) => T(i).yds], ['Passing, less sacks', (i) => T(i).passYds], ['Rushing', (i) => T(i).rushYds],
    ['Sacks allowed', (i) => T(i).sacks], ['Turnovers', (i) => T(i).to], ['3rd down', (i) => `${T(i).third[1]}/${T(i).third[0]}`],
    ['Penalties', (i) => `${T(i).pen ?? 0}-${T(i).penYds ?? 0}`], ['Possession', (i) => fmtTop(T(i).top)]];
  const team = `<table class="teamstats"><thead><tr><th></th><th class="num">${esc(g.teams[1].abbr)}</th><th class="num">${esc(g.teams[0].abbr)}</th></tr></thead>
    <tbody>${rowsT.map(([l, f]) => `<tr><td>${l}</td><td class="num">${f(1)}</td><td class="num">${f(0)}</td></tr>`).join('')}</tbody></table>`;
  // Where only one team fits (a phone, the drawer over the field) two buttons choose it: yours first.
  const at = (id) => g.teams.findIndex((t) => t.id === id), mine = S.gameMeta && g === S.game ? S.gameMeta.userTeamId : S.league?.teams.find((t) => t.user)?.id;
  const shown = [at(S.boxTeam), at(mine), 1].find((i) => i >= 0);
  const pick = `<div class="boxpick">${[1, 0].map((i) => `<button class="btn ${shown === i ? 'on' : ''}" aria-pressed="${shown === i}" data-act="boxteam" data-id="${g.teams[i].id}">${esc(g.teams[i].name)}</button>`).join('')}</div>`;
  const players = [1, 0].map((i) => {
    const t = g.teams[i];
    const ents = Object.entries(t.stats).map(([id, s]) => ({ id: Number(id), s }));
    // Whoever did most stands on top, the number he did it with in gold (one that nobody beat). A column's weight is
    // what it counts toward that: yards on offense, and on defense a sack is worth two tackles, an interception three.
    const sect = (title, filter, cols) => {
      const did = ({ s }) => cols.map(([, f, w]) => (w ? w * f(s) : 0)), sum = (e) => did(e).reduce((a, b) => a + b, 0);
      const rs = ents.filter(({ s }) => filter(s)).sort((a, b) => sum(b) - sum(a) || Math.max(...did(b)) - Math.max(...did(a)));
      if (!rs.length) return '';
      const all = rs.map(did), top = all[0].map((v, c) => (all.some((x) => x[c] > v) ? 0 : v)), star = Math.max(...top) > 0 ? top.indexOf(Math.max(...top)) : -1;
      return `<h4>${title}</h4><table class="pstats"><thead><tr><th></th>${cols.map(([h]) => `<th class="num">${h}</th>`).join('')}</tr></thead>
        <tbody>${rs.map(({ id, s }, n) => `<tr><td>${sprite(id, 'xs')}${esc(P(id).name)}</td>${cols.map(([, f], c) => `<td class="num${!n && c === star ? ' led' : ''}">${f(s)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    };
    return `<div class="pcol${shown === i ? '' : ' off'}"><h3>${teamBadge(t)} ${esc(t.name)}</h3>
      ${sect('Passing', (s) => s.pa > 0, [['C/ATT', (s) => `${s.pc}/${s.pa}`], ['YDS', (s) => s.py, 1], ['TD', (s) => s.ptd], ['INT', (s) => s.pint], ['SK', (s) => s.sk]])}
      ${sect('Rushing', (s) => s.ra > 0, [['CAR', (s) => s.ra], ['YDS', (s) => s.ry, 1], ['TD', (s) => s.rtd], ['LNG', (s) => s.rlong]])}
      ${sect('Receiving', (s) => s.tg > 0, [['REC', (s) => s.rc], ['TGT', (s) => s.tg], ['YDS', (s) => s.rcy, 1], ['TD', (s) => s.rctd]])}
      ${sect('Defense', (s) => s.tk + s.dsk + s.dint + s.pd > 0, [['TKL', (s) => s.tk, 1], ['SK', (s) => s.dsk, 2], ['INT', (s) => s.dint, 3], ['PD', (s) => s.pd, 1]])}
    </div>`;
  }).join('');
  return `${only ? '' : `${lineHtml(g)}<div class="tablewrap">${team}</div>`}${pick}<div class="pgrid">${players}</div>`;
}

function drivesHtml(g) {
  const ds = [...g.drives].reverse();
  if (!ds.length) return '<p class="muted">No completed drives yet.</p>';
  // Each drive with its chart: every snap an arrow on the field, colored by what it was.
  return `<div class="tablewrap"><table class="drives"><thead><tr><th>Team</th><th>Start</th><th class="num">Plays</th><th class="num">Yards</th><th>Result</th><th>Chart</th></tr></thead>
    <tbody>${ds.map((d) => `<tr><td>${teamBadge(g.teams[d.team])}</td><td>${quarterText(d.q)} ${clockText(d.clock)}</td><td class="num">${d.plays}</td><td class="num">${d.yards}</td><td>${d.result}</td><td class="dchart">${d.at != null ? driveChartSvg(g, d, { w: 220 }) : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

// Animate the ball carrier to the play's end spot, then redraw.
function animatePlay(entry, done) {
  const field = document.getElementById('field');
  if (!field || reduceMotion || !entry || entry.to == null || entry.from == null) { done(); return; }
  const X = (yd) => ((clampN(yd, -9, 109) + 10) / 120) * 100;
  const ball = document.getElementById('football');
  const carrier = entry.carrier != null ? field.querySelector(`[data-pid="${entry.carrier}"]`) : null;
  field.classList.add('running');
  requestAnimationFrame(() => {
    if (ball) ball.style.left = `${X(entry.to)}%`;
    if (carrier) { carrier.classList.add('carrier'); carrier.style.left = `${X(entry.to)}%`; carrier.style.top = '50%'; if (ball) ball.style.top = '50%'; }
  });
  setTimeout(done, 750);
}

// Online: the call is in and the other side has not called yet (or the connection is down).
function onlineWaiting() {
  const n = S.net;
  return !!(netGame() && n && (S.netDown || n.paused || (n.called || []).includes(n.you)));
}
function onlineWaitText() {
  const n = S.net || {};
  if (S.netDown) return 'Reconnecting to the server…';
  if (n.paused) return 'Waiting for the other coach to reconnect';
  return (n.called || []).includes(n.you) ? 'Your call is in. Waiting for the other coach' : 'Waiting for the other coach';
}
// A dropped connection or an opponent who left, with the forfeit once it is allowed.
function onlineNotice() {
  const n = S.net;
  if (!netGame() || !n) return '';
  if (S.netDown) return '<div class="pill wait netnote"><span>Connection lost. Reconnecting…</span></div>';
  if (!n.paused) return '';
  return `<div class="pill wait netnote"><span>${n.canForfeit ? 'The other coach has not come back.' : 'The other coach dropped. The game is paused for a minute while they reconnect.'}</span>
    ${n.canForfeit ? '<button class="btn primary" data-act="onlineforfeit">Take the win</button>' : ''}</div>`;
}
function onlineFinalButtons() {
  if (S.net?.h2h) return '<button class="btn primary" data-act="go" data-to="grades">Back to the teams</button>';
  if (S.net?.mode === 'league') return '<button class="btn primary" data-act="go" data-to="season">Back to the season</button>';
  return '<button class="btn primary" data-act="onlinerematch">Rematch</button><button class="btn" data-act="home">Leave the room</button>';
}

export function doCall(call) {
  const g = S.game;
  if (netGame()) {
    if (!g || g.final || L3.net) return;
    const ours = g.poss === userSide();
    netSend({ t: 'call', call, formation: ours ? formFor(call) : null, front: ours ? null : frontFor(call), flip: !!S.runFlip, tempo: ours ? tempoFor() : null });
    S.net.sentAt = performance.now();
    S.runFlip = false; csReset();
    return;
  }
  if (!g || g.final || S.busy || L3.lp) return;
  if (stage && ((L3.flow !== 'PLAY_SELECTION' && L3.flow != null) || fieldBusy())) return;
  const us = userSide();
  L3.pcHold = false;
  // R on the next call sheet calls it again (see quickCalls).
  const remember = () => { if (g.phase === 'play') { (S.lastCall ??= {})[`${us}:${g.poss === us ? 'off' : 'def'}`] = call; noteRecent(call, g.poss === us); } };
  if (twoPlayer()) {
    if (g.phase === 'penalty') {
      if (OFF_PLAYS[call]?.kind !== 'penalty') return;
      S.csTab = null; playCall(call, 'base', null, {}); return;
    }
    if (!(g.poss === us ? OFF_PLAYS : DEF_PLAYS)[call]) return;
    remember();
    twoPlayerCall(g, call); return;
  }
  // A call from the wrong side's sheet (a stale click, a script) is ignored. The try and the
  // kickoff are offense calls for the side that kicks.
  const mine = g.phase === 'penalty' ? (g.pending?.offended === us ? OFF_PLAYS : {}) : g.phase !== 'play' ? (g.poss === us ? OFF_PLAYS : {}) : g.poss === us ? OFF_PLAYS : DEF_PLAYS;
  if (!mine[call] || (g.phase === 'penalty') !== (OFF_PLAYS[call]?.kind === 'penalty')) return;
  if (g.phase === 'penalty') { S.csTab = null; S.takeOver = false; playCall(call, 'base', null, {}); return; }
  remember();
  // The AI side may stop the clock before the snap.
  const from = g.log.length;
  aiTimeouts(g);
  const off = g.poss === us ? call : tutorialVs() ?? aiOffenseCall(g);
  const def = g.poss === us ? tutorialVs() ?? aiDefenseCall(g) : call;
  S.coachDown = false; S.takeOver = false;
  csReset();
  const watch = !!S.watch || spectating();
  // A flipped call goes to the other side; the flip is for this call only.
  const flip = g.poss === us && !!S.runFlip;
  S.runFlip = false;
  // (The first practice play is for watching: the quarterback throws it himself.)
  playCall(off, def, g.poss === us ? S.tempo : null, { userSide: us, watch, autoQB: watch || (tutorialOn() && TUT.ex === 0), autoSnap: watch ? 1.6 : g.poss !== us ? theirCount(off) : null, flip,
    formation: g.poss === us ? formFor(off) : aiFormation(off), defFormation: g.poss === us ? aiFront(def) : frontFor(def) }, from);
}

// What stopped the clock on the way to this snap (a timeout, the two-minute warning), in the record
// since it was `from` entries long: a word on the screen now, and the booth has it as they line up.
export function noteStops(g, from) {
  const stops = g.log.slice(from).filter((e) => e.kind === 'timeout' || e.head === 'Two-minute warning');
  if (!stops.length || !stage) return;
  if (stops.some((e) => e.kind === 'timeout')) flashTimeout(g); else flash('Two-minute warning', '', 2600);
  boothStops(stops);
}

// Run the clock to the snap, then play the call: live on the 3D field for runs, passes and
// kicks, otherwise resolved on the spot. When the clock runs out first, the quarter ends
// instead and the next call is made in the new situation. (from: how long the record was before
// anybody stopped the clock for this call.)
function playCall(off, def, tempo, opts, from = S.game.log.length) {
  const g = S.game;
  markBefore();
  const pace = tempo && tempo !== 'auto' ? tempo : aiTempo(g);
  if (!snapClock(g, pace, off)) {
    if (stage) {
      if (L3.preview) { L3.spots = worldSpots(L3.preview.lp); L3.preview = null; }
      afterLivePlay(g.log[g.log.length - 1]);
      // (Whoever has just picked a play is told why nobody ran it.)
      if (!opts.aiSide) flash('Time ran out before the snap', '', 3200);
      return;
    }
    save(); render(); autoAdvance();
    return;
  }
  noteStops(g, from);
  const live = ['run', 'pass'].includes(OFF_PLAYS[off].kind) || liveKick(OFF_PLAYS[off]);
  if (stage && live) { startLive(off, def, { ...opts, hurry: g.phase === 'play' && pace === 'hurry' }); return; }
  S.busy = true;
  if (stage && L3.preview) { L3.spots = worldSpots(L3.preview.lp); L3.preview = null; }
  const entry = runPlay(g, off, def);
  if (stage) { S.busy = false; afterLivePlay(entry, OFF_PLAYS[off].kind === 'penalty'); return; }
  animatePlay(entry, () => { S.busy = false; save(); render(); autoAdvance(); });
}

// Two players: the offense's call waits (unseen) for the defense's, then the play lines up
// with player one on the home team and player two on the away team.
function twoPlayerCall(g, call) {
  csReset();
  // A kickoff or an extra point leaves the other side nothing to call: it lines up at once.
  const solo = !S.p2Call && ['kickoff', 'xp'].includes(OFF_PLAYS[call]?.kind);
  if (!S.p2Call && !solo) {
    S.p2Call = { off: call, formation: formFor(call), flip: !!S.runFlip, tempo: tempoFor() };
    S.runFlip = false;
    render();
    return;
  }
  const { off, formation, flip, tempo } = solo ? { off: call, formation: formFor(call), flip: !!S.runFlip, tempo: null } : S.p2Call, def = solo ? aiDefenseCall(g) : call;
  if (solo) S.runFlip = false;
  const defFormation = frontFor(def);
  S.p2Call = null;
  playCall(off, def, tempo, { userSide: 0, user2: 1, formation, flip, defFormation });
}

// The play clock ran out on the call sheet, or with the play lined up and not snapped. On offense
// that is a delay of game (the full play clock comes off a running game clock, then 5 yards, or
// half the distance near your own goal): a lined-up play is taken back, never snapped with nobody
// on the stick, and the play clock holds until you make the next call, so a run of expiries
// cannot walk you into a safety. Otherwise, and on Rookie always, the call that fits is made for
// you, as a coach's default (on Rookie a play you already lined up just waits for your snap).
export function playClockOut() {
  const g = S.game;
  const lined = L3.lp?.phase === 'pre';
  if (!g || g.final || S.busy || (L3.lp && !lined)) return;
  // (Online the server keeps the game, and it knows no delay of game: the fitting call goes in, unless
  // yours is in already and the other coach is the one still choosing, or it is on its way this moment.)
  if (netGame()) {
    const { fit } = callSheet(g), sent = performance.now() - (S.net?.sentAt ?? -Infinity) < 2000;
    if (fit && !lined && !sent && !S.net?.called?.includes(S.net.you)) doCall(fit);
    return;
  }
  if (g.phase === 'play' && g.poss === userSide() && (twoPlayer() || S.difficulty !== 'rookie')) {
    if (lined) takeBack();
    else markBefore();
    if (stage && L3.preview) { L3.spots = worldSpots(L3.preview.lp); L3.preview = null; }
    const e = delayOfGame(g) ?? g.log[g.log.length - 1];
    S.csTab = null;
    L3.pcHold = true;
    if (stage) { afterLivePlay(e); return; }
    save(); render();
    return;
  }
  if (lined) { L3.pcHold = true; return; }
  const { fit } = callSheet(g);
  if (fit) doCall(fit);
}

// Your timeout, from the button or T between plays. There are three in a half, and T lies next to R
// and Y: while its button is not on the sheet, the key asks first and a second press spends it.
const ASK_MS = 2500;
let asked = -Infinity;
export function userTimeout(byKey = false) {
  const g = S.game;
  if (!g || g.final || g.phase !== 'play' || S.busy || L3.lp) return;
  const left = g.timeouts?.[userSide()] ?? 0, now = performance.now();
  // (Pressed again right after one: that one has stopped the clock.)
  if (justStopped(g, userSide())) { if (byKey) flash('The clock is stopped already', '', ASK_MS); return; }
  if (byKey && (left < 1 || (now - asked > ASK_MS && !document.querySelector('.callsheet [data-act="timeout"]')))) {
    if (left > 0) asked = now;
    flash(left > 0 ? `Timeout? T again to use one, ${left} left` : 'No timeouts left', '', ASK_MS);
    return;
  }
  asked = -Infinity;
  if (netGame()) { netSend({ t: 'timeout' }); return; }
  const from = g.log.length;
  if (callTimeout(g, userSide())) { noteStops(g, from); save(); render(); }
}
function flashTimeout(g) {
  const ti = [...g.log].reverse().find((e) => e.kind === 'timeout')?.team;
  if (stage && ti != null) flash(`Timeout, ${g.teams[ti].name}`, '', 2200);
}

export const STREAM_NEXT_MS = 15000;

// Auto mode: the AI calls downs until a decision is yours, and plays them out. In either mode
// the other side's own kickoffs and tries are played out on the field the same way.
export function autoAdvance() {
  if (netGame()) return;
  clearTimeout(timers.auto);
  // The practice field sets up every down itself (tutorial.js).
  if (tutorialOn()) return;
  const g = S.game;
  const kicks = g && (g.phase === 'pat' || g.phase === 'kickoff' || runsOut(g));
  // Streamer mode (?watch in the address): a finished game rolls into the next one.
  if (g?.final && S.streamer && S.gameMeta?.quick && S.screen === 'game') { timers.auto = setTimeout(() => quickGame({ spectate: true }), STREAM_NEXT_MS); return; }
  if (!g || g.final || S.screen !== 'game' || twoPlayer() || !(aiCalls() || kicks) || needsUser(g) || L3.lp) return;
  timers.auto = setTimeout(() => {
    if (!S.game || S.game.final || S.screen !== 'game' || L3.lp) return;
    // (Nor does a play start, and close it, behind an open menu or a pause.)
    if (L3.paused || S.menuOpen || S.detailsOpen || S.helpOpen || S.soundOpen) { autoAdvance(); return; }
    // (The open, or the card after a break, gets its time first.)
    if (stage && (L3.flow !== 'PLAY_SELECTION' || fieldBusy() || introOn())) { autoAdvance(); return; }
    // (In a game nobody plays, both sides stop the clock when it helps them.)
    const from = g.log.length;
    aiTimeouts(g, spectating());
    const off = aiOffenseCall(g), def = aiDefenseCall(g);
    const ours = ['run', 'pass'].includes(OFF_PLAYS[off].kind) || liveKick(OFF_PLAYS[off]);
    if (stage && ours && aiCalls()) S.coachDown = true;
    else render();
    // The first kick ever kicked to you waits until you are ready (see the return prompt in
    // live3d.js); from then on the other team takes its kicks by itself.
    const newcomer = !aiCalls() && !S.watch && OFF_PLAYS[off].kind === 'kickoff' && !S.lessons.return;
    // (In a game between two other teams nobody on the field is yours.)
    playCall(off, def, null, { userSide: theirGame() ? null : userSide(), watch: aiCalls() || !!S.watch, autoQB: true, autoSnap: newcomer ? null : 1.4, aiSide: true, formation: aiFormation(off), defFormation: aiFront(def) }, from);
  }, stage ? 700 : 650);
}

export function startGame(game, meta) {
  // (A quick game left for the franchise or for practice waits on the home screen.)
  if (!meta?.quick || meta.tutorial) parkQuick();
  applyDifficulty(game, S.difficulty, meta?.userTeamId ?? 0);
  S.game = game; S.gameMeta = meta;
  // Your side's try and kickoff choices wait for your call, and every kickoff and try is played
  // out on the field rather than resolved on the spot.
  const us = game.teams[0].id === (meta?.userTeamId ?? 0) ? 0 : 1;
  // Two players: both sides are people, so both make their own try, kickoff and penalty calls.
  game.manual = meta?.twoPlayer ? [true, true] : [us === 0, us === 1]; game.liveKicks = true; S.gameTab = 'log'; S.busy = false; S.subSel = null; S.p2Call = null; S.tempo2 = null; S.lastCall = null; S.recentCalls = null;
  resetBetweenGames();
  S.takeOver = false; S.helpOpen = false; S.menuOpen = false; S.detailsOpen = false;
  setScreen('game');
  autoAdvance();
}
