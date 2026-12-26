// The live 3D game: the stage, the play flow state machine, the frame loop, keyboard and touch
// input, the result banner, pause, replay, the controls card and the debug HUD.
import { BIND, CONTEXTS, LESSONS, LESSON_OF, RULES, TOUCH, chips, chipsText, controlsCardHtml, keyFor, keycap } from '../controls.js';
import { tutorialHtml, tutorialKeys, tutorialOn, tutorialTick } from './tutorial.js';
import { OFF_PLAYS, clockText, downText, nm, runLivePlay, spotText } from '../engine.js';
import { DT, RECEIVERS, clockRun, createLivePlay, finale, hurry, playSeconds, playState, returnPrompt, shownOpen, snap, step as stepLive, swapPads, worldSpots } from '../live.js';
import { switchCycle, switchToward } from '../live/switching.js';
import { measureVersion } from '../body.js';
import { RATES } from '../penalties.js';
import { Stage, webglAvailable } from '../field3d.js';
import { CAMERA_MODES } from '../camera3d.js';
import { render } from '../app.js';
import { S, netGame, reduceMotion, save, savePrefs, timers } from '../state.js';
import { P, esc } from '../ui.js';
import { sfx } from '../audio.js';
import { POWER_OF } from '../powers.js';
import { autoAdvance, doCall, needsUser, noteStops, playClockOut, setMode, spectating, toggleTakeOver, twoPlayer, userSide, userTimeout } from './game.js';
import { GUARD, clockShortcuts, csBack, csBook, csEvery, csKey, csMove, csOpen, csTabs, cycleForm, psOptions, quickCalls } from './callsheet.js';
import { HOT_ROUTES, audibles, cycleShade, flipRun, hotRoute, setDisguise, startMotion } from '../live/presnap.js';
import { REVIEW, aiWantsChallenge, applyDeltas, boothReviews, canChallenge, decideReview, fieldRuling } from '../review.js';
import { FILM, addToReel, clearReel, closeFilm, filmFrame, filmKey, filmReady, openFilm, setReelEntry } from './film.js';
import { clipFromJson } from '../film.js';
import { onNet, send as netSend } from '../net.js';
import { resultCard, starOfGame } from '../broadcast.js';
import { picking, targetsFrame, targetsHtml } from './targets.js';
import { closeSound } from './sound.js';
import { boothAfter as callAfter, boothFlow, boothHush, boothLive, boothReset, boothReview, captionHtml } from './booth.js';
import { afterPlay as broadcastAfter, afterReview as broadcastReview, bindLayers, breakDue, flash, hideBanner, introOn, layersHtml, onCall as broadcastCall, onFlow as broadcastFlow, resetBroadcast, resumeLayers, showBanner, skipCard, tickCard, wipe } from './broadcast.js';

// Whether there are keys or a gamepad to name: on a touch screen, once one of them has been used.
export const handsOn = () => !TOUCH || L3.keyAt > 0 || L3.padAt > 0;
// The controls card (? and the game menu): the keys a game runs on, and every binding behind All
// controls, all from the control registry (controls.js), with the practice field one click away.
function keysHelp() {
  const basic = [['pick', 'Pick a play'], ['fits', 'Make the best call'], ['action', 'Snap, juke, dive to tackle'], ['move', 'Move your player'],
    ['sprint', 'Sprint'], ['throw', 'Throw to that receiver'], ['switch', 'Switch player'], ['change', 'Back to the plays from the line']];
  // On a touch screen the same list names its buttons.
  const thumbs = [['Tap a play', 'Call it: the best one is marked'], ['Red button', 'Snap, juke, dive to tackle'], ['Stick', 'Move your player'], ['Stick to the rim', 'Sprint, as long as the gold lasts'],
    ['1 to 5', 'Throw to him, green is open: tap for touch, hold for a bullet'], ['Lob', 'Then a number: a high, soft throw'], ['Switch', 'Take the next defender'], ['Back to plays', 'Pick again at the line']];
  return `<div class="keygrid keys8">${TOUCH ? thumbs.map(([b, t]) => `<span><b>${b}</b> ${t}</span>`).join('') : basic.map(([id, t]) => `<span><kbd>${esc(keyFor(id))}</kbd> ${esc(t)}</span>`).join('')}</div>
  <p>${TOUCH ? 'Leave the stick alone' : 'Leave the keys alone'} and your player runs on autopilot. Only your quarterback waits: the throw is yours.</p>
  ${handsOn() ? `<details class="keys-more"><summary>All controls</summary>${controlsCardHtml({ twoPlayer: true })}</details>` : ''}
  <div class="actions help-acts"><button class="btn primary" data-act="helpok">Back to the game</button><button class="btn" data-act="tutorial">Practice the controls</button></div>`;
}

// ---------- the live 3D game ----------
export const L3 = { lp: null, off: null, def: null, acc: 0, last: 0, deadT: 0, autoSnap: null, keys: new Set(), edges: new Set(), ev: 0, raf: 0,
  preview: null, spots: null, pclock: 40, pcKey: null, before: null, state: null, flow: null, flowAt: 0, beatAt: 0, sheetAt: 0, linedAt: 0, trace: [], resultUntil: 0, resetUntil: 0,
  scoreFlash: [0, 0], committed: null, hold: 0,
  // The first-time prompt each player is reading (see lesson), and the notes on the result cards so
  // far this game (see noteFor in broadcast.js).
  tips: [], tipUp: {}, aired: new Set(),
  // Player two's keys in a two-player game (the same shape as player one's fields above), and
  // each player's gamepad: its stick, and when they last touched it or a key (never, to begin
  // with: see onPad).
  p2in: { keys: new Set(), edges: new Set(), hold: null, lob: null, stick: null, padStick: null, padAt: -Infinity, keyAt: -Infinity }, padStick: null, padAt: -Infinity, keyAt: -Infinity };

// Player one is the home team (side 0) in a two-player game; player two the away team.
export function inputFor(ti) { return twoPlayer() && ti === 1 ? L3.p2in : L3; }
export function clearInput(keys = false) {
  for (const src of [L3, L3.p2in]) { src.edges.clear(); src.flick = src.take = null; if (keys) src.keys.clear(); }
}

// The game flow, one state at a time, each with its own controls, camera and UI:
//   PLAY_SELECTION   the call sheet is up; the teams stand at the new spot
//   FORMATION_SETUP  both teams walk into the called formation (no snap yet)
//   PRE_SNAP         set; the formation check has passed; Space snaps
//   SNAP             the exchange from the center
//   LIVE_PLAY        the play runs; the HUD shows only what the play needs
//   PLAY_RESULT      the whistle: the result is applied to the game (score, down, distance,
//                    possession, clock) and shown over a held camera on the tackle or catch
//   RESET_FORMATION  the players get up and jog to the next spot, the camera eases back
// and then PLAY_SELECTION again. Each change is recorded (tests read the trace), clears any
// key presses that belonged to the previous state, and is handed to the stage for the camera.
function setFlow(st) {
  if (L3.flow === st) return;
  // (The walk to the next spot goes on from the result: what skips the one skips the other.)
  if (st !== 'RESET_FORMATION' || L3.flow !== 'PLAY_RESULT') L3.beatAt = performance.now();
  L3.flow = st;
  L3.flowAt = performance.now();
  clearInput();
  if (st !== 'PRE_SNAP' && st !== 'FORMATION_SETUP') L3.snapWant = false;
  const g = S.game;
  L3.trace.push({ state: st, at: Math.round(performance.now()), clock: g?.clock, poss: g?.poss, down: g?.down, toGo: g?.toGo, spot: g?.spot, score: g ? [...g.score] : null });
  if (L3.trace.length > 400) L3.trace.shift();
  stage?.setState?.(st);
  broadcastFlow(st, g, stage, L3.lp);
  boothFlow(st, g, L3.lp);
  const d = document.getElementById('dbg-state');
  if (d) d.textContent = st;
}
// Older name kept for the debug hooks.
const setState = setFlow;
export let stage = null;
let stageWrap = null;
// Challenge, Film room and Replay: in the call sheet's header while it is up, over the field otherwise.
let hudActs = null;
// Hooks for the browser tests (test/browser.mjs, test/film.mjs): read-only views of the game's
// state, the foul rates so a test can force a flag, and the officials' miss rates and the film
// room so one can force a missed call and open the tape, and the AI's call, so a test can
// line up a kickoff the other team kicks.
if (typeof window !== 'undefined') window.__pb = { S, L3, get stage() { return stage; }, setState, doCall, doSnap, setMode, setDebug, RATES, REVIEW, FILM, openFilm, autoAdvance };

export function ensureStage() {
  if (stage || !webglAvailable()) return;
  try {
    stage = new Stage();
  } catch (e) { console.error("stage", e); stage = null; return; }
  stage.setCameraMode(S.cam);
  stage.setWeatherFx(S.weatherFx);
  stage.rig.setCalibration(S.cal);
  stage.debug = S.debug; stage.showNames = S.names; stage.showPips = S.pips;
  if (S.quality !== 'auto') stage.setQuality(S.quality);
  stageWrap = document.createElement('div');
  stageWrap.className = 'stagewrap';
  stageWrap.innerHTML = `${targetsHtml()}<div class="hud-tip" id="hud-tip"></div>${captionHtml()}
    <div class="throwchart" id="throwchart" hidden></div>
    <div class="kickprompt" id="kickprompt" hidden></div>
    ${layersHtml()}
    <div class="ov-badge" id="replay-badge" hidden>Replay</div>
    <div class="hud-acts"><button class="btn" id="chal-btn" data-act="challenge" hidden><span>Challenge</span> <kbd>G</kbd></button>
      <button class="btn" id="film-btn" data-act="film" hidden>Film <kbd>J</kbd></button>
      <button class="btn" id="replay-btn" data-act="replay" hidden>Replay <kbd>Y</kbd></button></div>
    <div class="ov-pause" id="pause-ov" hidden><div><b>Paused</b><div class="actions"><button class="btn primary" data-act="resume">Resume ${keycap('P', 'Start')}</button><button class="btn" data-act="menu">Menu ${keycap('M')}</button></div></div></div>
    <div class="ov-help" id="help-ov" hidden><div class="help-card" role="dialog" aria-label="Controls"><div class="gp-head"><h2>Controls</h2></div>${keysHelp()}</div></div>
    <div class="dbg-hud" id="dbg-hud"></div>
    <div class="touch" id="touch" data-mode="idle" aria-hidden="true"><div class="tleft"><div class="stick" id="stick"><span></span></div></div>
      <div class="tbtns"><span class="trow t-pass"><button data-touch="lob" class="t-lob">Lob</button><button data-key="KeyT">Throw away</button></span>
      <span class="trow t-pass t-nums">${[1, 2, 3, 4, 5].map((n) => `<button data-key="Digit${n}" class="t-num"><b>${n}</b><small></small></button>`).join('')}</span>
      <span class="trow t-run"><button data-key="KeyT" class="t-carry t-qb">Slide</button><button data-key="KeyE" class="t-carry">Truck</button><button data-key="KeyR" class="t-carry">Spin</button><button data-key="KeyQ" class="t-def">Switch</button><button data-key="KeyF" class="t-ret">Fair catch</button></span>
      <button data-key="Space" class="t-main">Snap</button></div></div>
    <div class="touch-top" id="touch-top"><button data-touch="pause" class="t-live" aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg></button><button data-touch="camera" aria-label="Change the camera"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7h13v10H2zM16.5 11.2 22 8v8l-5.5-3.2z"/></svg></button></div>`;
  stageWrap.prepend(stage.el);
  bindLayers(stageWrap);
  // Click (or tap) one of your defenders on the field to take him over, like Q does. A click or a
  // tap during the open (or a break) moves on to the game, and between plays a tap does what
  // Space does for a keyboard (see tapOn).
  stage.el.addEventListener('pointerdown', (e) => { if (e.button === 0 && (skipIntro() || tapOn() || clickSwitch(e.clientX, e.clientY))) { e.preventDefault(); if (e.pointerType !== 'mouse') swallowClick(e); } });
  hudActs = stageWrap.querySelector('.hud-acts');
  bindTouch(stageWrap);
  if (!L3.raf) L3.raf = requestAnimationFrame(loop);
}

// A tap moved the game on while the finger was still down, and the call sheet can come up under it:
// the click that follows when it lifts is not a call, and neither is a second tap right behind it, on
// a card nobody can have read yet. (A tap somewhere else is meant, however soon it comes.)
function swallowClick(down) {
  const at = [down], stop = (e) => { if (at.some((p) => Math.hypot(p.clientX - e.clientX, p.clientY - e.clientY) < 60)) { e.preventDefault(); e.stopPropagation(); } };
  const off = (e) => { at.push(e); setTimeout(() => window.removeEventListener('click', stop, true), 600); };
  window.addEventListener('click', stop, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, off, { capture: true, once: true });
}

export function mountStage() {
  const slot = document.getElementById('stage-slot');
  if (!slot || !stageWrap) return;
  slot.prepend(stageWrap);
  resumeLayers();
  fitStage();
  syncOverlays();
  stage.resize();
  // A re-render during the replay (or in the film room) keeps showing it, not the next play lining up.
  if (FILM.open && FILM.lp) stage.setPlay(FILM.lp);
  else if (L3.replay) stage.setPlay(L3.replay.lp);
  else if (L3.net && L3.lp) stage.setPlay(L3.lp);
  else if (!L3.lp) showPreview();
}

// The 3D game fills the window; what is docked on its edges says how much of it is covered.
export function fitStage() { fitDock(); }

const setVar = (el, k, v) => { if (el && el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
// Keep the line of scrimmage clear of whatever sits on the bottom edge (the call sheet, the strip
// before the snap, the film room's tray): the view shifts up by part of it, and the result card,
// the prompts and the touch pad sit above it.
function fitDock() {
  const slot = document.getElementById('stage-slot');
  const tray = FILM.open ? FILM.el : introOn() ? null : slot?.querySelector('.callsheet, .lined3, .pill.wait:not(.spec)');
  const h = tray?.offsetHeight ?? 0, fin = tray ? null : slot?.querySelector('.ov-final'), H = slot?.clientHeight ?? 0;
  // (The final card, too: the winners celebrate above it. And a prompt that stands at the bottom: it is
  // a new player's first plays that have one, and he should not have to look for his man behind it.)
  const over = [fin, ...document.querySelectorAll('#hud-tip, #kickprompt')].filter((el) => el?.offsetHeight && el.offsetTop > H / 2 - h);
  stage?.setInset(Math.max(h, ...over.map((el) => H - el.offsetTop + (el === fin ? 0 : 12))));
  setVar(slot, '--dock', `${FILM.open ? 0 : h}px`);
  // The menu, the game details drawer or the film room's list covers the right of the field: the picture slides left
  // to center in what is left (on a narrow screen the drawer covers it all, so it stays put).
  const side = slot?.querySelector('.gpanel, .film-list');
  const w = stageWrap?.clientWidth ?? 0;
  stage?.setSideInset?.(side && side.offsetWidth < w * 0.6 ? side.offsetWidth : 0);
  fitCaption();
}
// The commentary caption (and the practice card) hang under the scorebug, whatever its height.
function fitCaption() {
  const bug = document.getElementById('bcast');
  if (bug) setVar(document.getElementById('stage-slot'), '--bug-b', `${bug.offsetTop + bug.offsetHeight}px`);
}

// Between plays, both teams get up and jog from where the last play ended to the new spot.
function showPreview() {
  const g = S.game;
  if (!g || !stage) return;
  const us = userSide();
  const key = `${g.playNo}:${g.poss}:${g.spot}:${g.final}`;
  // (Online the final comes in again whenever somebody leaves the room: the scene goes on.)
  if (L3.preview?.key === key && (L3.preview.g === g || (S.online && g.final))) { stage.setPlay(L3.preview.lp); return; }
  if (g.final && g.winner != null) {
    L3.preview = { key, lp: finalScene(g, us), g, mv: measureVersion };
    L3.spots = null;
    stage.setPlay(L3.preview.lp); stage.snapCamera();
    return;
  }
  // (A quarter has ended: they line up for the next one behind its card, once, and not before it too.)
  if (breakDue() && !g.final) return;
  const saved = g.rng;
  const first = !L3.preview && !L3.spots;
  // (From where they stand by now: online the game comes in again with every call the other coach makes.)
  const from = L3.spots ?? (L3.preview?.lp ? worldSpots(L3.preview.lp) : undefined);
  // A kickoff or a try lines up as one between plays, so the camera and the walk up show the
  // kick, not a scrimmage formation that is never played.
  const call = g.phase === 'kickoff' ? 'kick_deep' : g.phase === 'pat' ? 'xp' : g.poss === us ? 'slant' : 'inside_run';
  const lp = createLivePlay(g, call, 'base', { userSide: us, from });
  g.rng = saved;
  lp.control = null; lp.preview = true;
  L3.preview = { key, lp, g, mv: measureVersion };
  L3.spots = null;
  stage.setPlay(lp);
  if (first) stage.snapCamera();
}

// The game is over: nobody lines up again. The winners celebrate round their man of the game (see
// finale() in live/aftermath.js) behind the final card, on a play set up for them alone, with the
// side he plays on out there.
function finalScene(g, us) {
  const star = starOfGame(g)?.id ?? null, W = g.winner;
  const teams = (poss) => createLivePlay({ ...g, poss, phase: 'play', spot: 50, down: 1, toGo: 10 }, 'slant', 'base', { userSide: us });
  const has = (lp) => lp.players.some((p) => p.ti === W && p.id === star);
  let lp = teams(W);
  if (star != null && !has(lp)) { const other = teams(1 - W); if (has(other)) lp = other; }
  finale(lp, W, star);
  lp.set = false;
  return lp;
}

// Nobody plays football from inside a Poké Ball: the teams are not set, and nothing is snapped, before
// everyone is out of his. (On a slow phone somebody quick with his thumbs had the first kickoff in the air
// with half of them still inside.) For eight seconds at the most, then it goes on with whoever is there.
const inBalls = (lp) => !!stage?.hatching(lp) && performance.now() - L3.linedAt < 8000;

export function startLive(off, def, opts) {
  const g = S.game;
  // Line up from wherever the players are standing in the preview.
  const from = L3.preview?.lp ? worldSpots(L3.preview.lp) : L3.spots ?? undefined;
  markBefore();
  if (FILM.open) closeFilm();
  if (L3.replay) stopReplay();
  broadcastCall(stage);
  // The replay recording: the game as it was before the play (its random seed included) and
  // every simulation step's input, so the play can be run again exactly, step for step.
  // Officials on the field: fouls are called as the contact happens (see penalties.js), but not
  // on somebody practicing.
  const o = { flags: !tutorialOn(), ...opts, from };
  L3.rec = { g: structuredClone(g), off, def, opts: o, log: [], done: false };
  L3.lp = createLivePlay(g, off, def, o);
  // No huddle: everyone sprints straight to the line.
  if (opts.hurry) hurry(L3.lp);
  L3.paused = false;
  L3.off = off; L3.def = def; L3.acc = 0; L3.deadT = 0; L3.ev = 0; L3.committed = null;
  L3.autoSnap = opts.autoSnap ?? null;
  L3.pclock = Math.max(L3.pclock, 10); L3.pcHold = false;
  // (Player two's too: a number still down at the last whistle threw his next pass by itself.)
  for (const p of [L3, L3.p2in]) { p.edges.clear(); p.hold = null; p.lob = null; }
  L3.linedAt = performance.now();
  S.menuOpen = false; S.detailsOpen = false; S.psPick = null;
  hideBanner();
  stage.setPlay(L3.lp);
  if (inBalls(L3.lp)) { L3.lp.waits = true; L3.lp.set = false; }
  setFlow(L3.lp.set ? 'PRE_SNAP' : 'FORMATION_SETUP');
  render();
}

// The game as it stands before a call: what the result card, the score flash and the broadcast
// compare the result with.
export function markBefore() {
  const g = S.game;
  if (g) L3.before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter, logN: g.log.length, drives: g.drives.length };
}

// How long the other team takes to snap once everybody is set: there is a defender to pick and a
// look to change, and the Start button fills up as the time runs out (see countFrame). The first times,
// while the prompt still says how a play starts, they wait for you, as they do before the first kick
// that is kicked to you (see autoAdvance in game.js). Nobody has anything to do before a field goal.
const COUNT = 3.2;
export function theirCount(off) {
  const kind = OFF_PLAYS[off].kind;
  if (kind === 'punt' || kind === 'kickoff') return S.lessons.return ? 1.6 : null;
  return !['run', 'pass'].includes(kind) ? 1.6 : (S.lessons.start ?? 0) < LESSON_TIMES ? null : COUNT;
}
// (Whoever has just changed something gets a moment to see what it did.)
const holdCount = () => { if (L3.autoSnap != null) L3.autoSnap = Math.max(L3.autoSnap, 1.5); };
function countFrame(lp) {
  const go = L3.autoSnap != null && lp?.phase === 'pre' && lp.set && lp.user === lp.d && !lp.kick && !L3.net ? Math.min(1, Math.max(0, 1 - L3.autoSnap / COUNT)) : 0;
  for (const b of document.querySelectorAll('.ls-snap, .t-main')) if (b.go !== go) { b.go = go; b.style.setProperty('--go', go.toFixed(3)); }
}

// Online each coach snaps his own plays: on defense there is nothing to press before he does.
export const theirSnap = (lp) => !!L3.net && lp?.phase === 'pre' && lp.user === lp.d;
export function doSnap() {
  const lp = L3.lp;
  if (!lp || lp.phase !== 'pre') return;
  // Online the server snaps. And nobody snaps before the line is set: the wish is kept, as it is for
  // the key, and the teams hurry up (the replay starts from a copy made at the snap itself).
  if (L3.net) { if (theirSnap(lp)) return; const first = !L3.snapWant; L3.snapWant = true; if (first && lp.toLine) render(); return; }
  if (!lp.set) { L3.snapWant = true; hurry(lp); render(); return; }
  L3.rec?.log.push({ snap: true, control: lp.control ? [lp.control.side, lp.control.slot] : null });
  // The play as it stands at the snap. Lining up depends on the measured model footprints, which
  // change as models finish loading, so the replay starts from this copy rather than lining up again.
  if (L3.rec) try { L3.rec.atSnap = structuredClone(lp); L3.rec.atSnap.g.log = []; L3.rec.atSnap.g.drives = []; } catch { L3.rec.atSnap = null; }
  // The snap ends the last play's challenge window.
  if (L3.review) L3.review.done = true;
  snap(lp);
  // The first snap of a career with the ball in your hands (see pclockHeld).
  if (!S.snapped && lp.user === lp.o && !lp.kick && !twoPlayer()) { S.snapped = true; savePrefs(); }
  L3.autoSnap = null;
  S.psPick = null;
  render();
}

// ---------- pre-snap adjustments ----------
// Audible: the same formation and the same defense, a new call; the players stay where they stand.
function audible(call) {
  const lp = L3.lp;
  if (!lp || lp.phase !== 'pre' || !audibles(lp, call).includes(call)) return;
  const { from, ...opts } = L3.rec?.opts ?? { userSide: lp.user };
  void from;
  L3.spots = worldSpots(lp); L3.preview = null; L3.lp = null;
  startLive(call, L3.def, { ...opts, formation: lp.formation, defFormation: lp.defFormation });
  flash(`New play: ${OFF_PLAYS[call].name}`);
}
// One adjustment from the buttons or the keys: open a picker (audible, hot route, motion), take
// a choice from it, or change the defense's look.
export function presnapAct(act, arg) {
  const lp = L3.lp;
  if (netGame() && lp && act !== 'open' && act !== 'hotpick') {
    if (lp.toLine) { flash('Wait until everyone is set', 'muted'); return; }
    netSend({ t: 'presnap', act, arg, slot: S.psPick?.slot });
    S.psPick = null; render();
    return;
  }
  if (!lp || lp.phase !== 'pre' || S.coachDown || lp.user == null) return;
  if (!lp.set && act !== 'open') { flash('Wait until everyone is set', 'muted'); return; }
  const mine = lp.user === lp.o;
  let ok = true, msg = '';
  switch (act) {
    case 'open': if (mine) S.psPick = S.psPick?.kind === arg ? null : { kind: arg }; break;
    case 'aud': S.psPick = null; audible(arg); return;
    case 'hotpick': S.psPick = { kind: 'hot', slot: arg }; break;
    case 'hot': ok = hotRoute(lp, S.psPick?.slot, arg); msg = `${nm(lp.off[S.psPick?.slot]?.id)}: ${HOT_ROUTES.find(([k]) => k === arg)?.[1] ?? arg}`; S.psPick = null; break;
    case 'motion': ok = startMotion(lp, arg); msg = `${nm(lp.off[arg]?.id)} is on the move`; S.psPick = null; break;
    case 'flip': ok = flipRun(lp); msg = `Flipped: running ${lp.runSide > 0 ? 'right' : 'left'}`; S.psPick = null; break;
    case 'shade': ok = cycleShade(lp); msg = lp.shade ? `Guarding ${GUARD[lp.shade]}` : 'Guarding evenly'; break;
    case 'show': ok = setDisguise(lp, 'show'); msg = lp.disguise === 'show' ? 'Faking a blitz' : 'No more fake'; break;
    case 'back': ok = setDisguise(lp, 'back'); msg = lp.disguise === 'back' ? 'The blitz is hidden' : 'The blitz shows again'; break;
    default: return;
  }
  if (msg) flash(ok ? msg : 'Not on this play', ok ? '' : 'muted');
  holdCount();
  stage?.drawArt?.();
  render();
}
// The keys at the line: V, B (hot route, or flip on a run) and N, and a number for the open picker.
function presnapKey(code) {
  const lp = L3.lp;
  const mine = lp.user === lp.o;
  const keys = { KeyV: mine ? ['open', 'audible'] : ['shade'], KeyB: mine ? (lp.kind === 'run' ? ['flip'] : ['open', 'hot']) : ['show'], KeyN: mine ? ['open', 'motion'] : ['back'] };
  if (keys[code]) { presnapAct(...keys[code]); return true; }
  const n = /^Digit([1-9])$/.exec(code);
  if (n && S.psPick) {
    const o = psOptions(lp)[Number(n[1]) - 1];
    if (o && !o.off) presnapAct(o.act, o.arg);
    return true;
  }
  return false;
}

// The whistle has blown: the game takes the result now (score, down and distance, possession,
// the clock), while the field holds on the play for a beat.
//
// What goes on the books is the officials' call (see review.js): on a bang-bang spot, goal line
// or fumble it can differ from what really happened. A copy of the game from before it is kept
// for a challenge or the booth to put right.
function commitPlay() {
  const lp = L3.lp, g = S.game, b = L3.before;
  const R = fieldRuling(lp);
  const r = lp.result;
  // (A touchdown the officials did not see: the stands, the boards and the scorer's shot wait until
  // the booth has given it. See Stage.frame, and giveVerdict below.)
  lp.ruling = R;
  lp.ruledShort = !!R?.wrong && lp.end?.how === 'td';
  const reviewable = !!R || (!lp.kick && g.phase === 'play' && !r?.noPlay && !r?.fouls?.length && ['run', 'pass', 'sack'].includes(r?.kind));
  if (R?.wrong) applyDeltas(g, R.deltas, 1);
  const pre = reviewable ? structuredClone(g) : null;
  const secs = playSeconds(lp);
  const entry = runLivePlay(g, L3.off, L3.def, R ? R.call : r, secs);
  L3.committed = entry; L3.reel = undefined;
  // A touchdown for the stands, the boards and the lens is one on the books: not one waved off, nor
  // one waiting on a flag (see lateScore).
  lp.scored = b ? sixFor(g, b) != null || (!!entry?.conversion && entry.highlight === 'td' && 'two') : lp.end?.how === 'td';
  L3.review = pre ? { ruling: R, pre, playNo: g.playNo, booth: boothReviews(R, pre), done: false, off: L3.off, def: L3.def, secs, before: b, rec: L3.rec, short: lp.ruledShort } : null;
  if (L3.rec) { L3.rec.done = true; L3.rec.scored = lp.scored; L3.rec.end = endKey(lp); L3.rec.endAt = L3.rec.log.length; addToReel(L3.rec, L3.rec.g, entry); }
  const big = entry.highlight === 'td' || entry.kind === 'score' || entry.turnover || entry.kind === 'turnover';
  const B = resultCard(g, entry, lp, b, L3.aired);
  L3.hold = lp.ruledShort ? 2.6 : lp.scored ? 3.4 : B?.moment || big ? 2.8 : lp.end?.how === 'incomplete' ? 1.6 : 2.0;
  if (b) for (const i of [0, 1]) if (g.score[i] !== b.score[i]) L3.scoreFlash[i] = performance.now() + 2200;
  L3.pclock = 40; L3.pcHold = false;
  // (A final the booth will change is not kept: whoever closes the page now finds the game as it was
  // before this play.)
  if (!callPending()) save();
  render();
  showBanner(B);
  broadcastAfter(g, b, stage);
  powerFlash(entry, B);
  callAfter(g, entry, b, lp);
}

// Who has put a touchdown on the books since b (the game at the snap), if anyone.
const sixFor = (g, b) => (b ? [0, 1].find((i) => g.score[i] - b.score[i] >= 6) : null) ?? null;
// One that counts only after the whistle (given on review, a flag declined), or that was never
// played on the field, sets the ground off then.
function lateScore(g, b, e) {
  const ti = sixFor(g, b);
  if (ti != null) stage?.stadium.cheer(1, ti, e?.returner ?? e?.scorer ?? e?.carrier ?? null, { at: { x: ti ? -5 : 105, z: 0 }, play: { g } });
}

// A power switching on gets its sound, and a word at the top of the picture when the result card
// has no room for it (the band for a big moment carries no note).
function powerFlash(entry, B) {
  const on = (entry?.powers ?? []).find((c) => c.on);
  if (!on) return;
  if (B?.note?.tag !== 'Power') flash(`${P(on.id).name}: ${POWER_OF[on.id].name}`, 'power', 2600);
  sfx('power');
}

// The result hold is over: the players get up and walk to the next spot, or the play is shown
// again first. (Whoever skips the result is in a hurry: no highlight for him.)
function endResult() {
  const lp = L3.lp, reel = S.menuOpen || S.detailsOpen ? null : L3.reel, g = S.game;
  L3.lp = null;
  L3.spots = worldSpots(lp);
  L3.preview = null;
  L3.before = null;
  L3.committed = null;
  // (The winners have the picture to themselves for a moment before the final card.)
  L3.resetUntil = performance.now() + (g?.final ? 2200 : 1300);
  S.coachDown = false;
  hideBanner(g?.final ? 0 : 1100);
  setFlow('RESET_FORMATION');
  render();
  if (autoReview()) return;
  if (highlight(reel)) return;
  autoAdvance();
}

// A touchdown, a takeaway or a long gain runs again once on its own before the next call (Space,
// Esc, Y or the pad skips it): not all of it but the few seconds round its moment, slowed down as
// that comes, and seen from in front of whoever did it (see Stage.setReel). Not online, where the
// next play is the server's to start, not with reduced motion, and not when it is turned off. After
// the last play of a game only the score that won it does.
// lead, tail: seconds of the play before and after the moment.
const REELS = { td: { lead: 2.4, tail: 0.6 }, turnover: { lead: 1.9, tail: 1 }, gain: { lead: 2.6, tail: 0.3 } };
// The moment of a play worth another look, and whose it was: the line crossed, the ball picked off
// or jumped on, the end of a long run. face: which way the lens looks from, ahead of him as the
// offense goes (1) or from the passer's side (-1).
function reelOf(lp) {
  const of = (kind, p, t, face) => ({ ...REELS[kind], who: lp.players.indexOf(p), t, face });
  if (lp.scored) return of('td', lp.carrier, lp.t, lp.carrier?.side === 'def' ? -1 : 1);
  const e = lp.result?.turnover ? [...lp.events].reverse().find((x) => (x.kind === 'int' || x.kind === 'recover') && x.who) : null;
  return e ? of('turnover', e.who, e.t, -1) : of('gain', lp.carrier, lp.t, 1);
}
function reelDue(entry, lp) {
  const r = lp?.result, g = S.game;
  // (A flag that was turned down takes nothing away from a touchdown.)
  if (!S.highlights || reduceMotion || L3.net || tutorialOn() || !entry || !r || lp.kick || r.noPlay || (r.fouls?.length && !lp.scored)) return null;
  const td = !!lp.scored, big = td || !!r.turnover || (entry.yards ?? r.yards ?? 0) >= 20;
  if (!big || (g?.final && !(td && lp.carrier?.ti === g.winner && Math.abs(g.score[0] - g.score[1]) <= 6))) return null;
  const R = reelOf(lp), p = lp.players[R.who];
  return p ? { ...R, team: g.teams[p.ti] } : null;
}
function highlight(reel) {
  if (!reel || !startReplay(null, reel)) return false;
  hideBanner(250);
  syncOverlays();
  return true;
}
// How long the wipe into a highlight, and out of it, takes to cover the picture.
const WIPE = 0.24;

// For plays resolved without the live field (punts, field goals): the same result beat.
// (flag: the answer to a flag was no play of its own, so the last one can still be seen again.)
export function afterLivePlay(entry, flag = false) {
  const g = S.game, b = L3.before;
  if (!flag) L3.rec = null;
  L3.review = null;
  L3.before = null;
  L3.pclock = 40;
  const now = performance.now();
  const B = stage && entry && g ? resultCard(g, entry, null, b) : null;
  // (A quarter that ran out between plays has no card: the break's own follows at once.)
  if (stage && entry) { L3.resultUntil = now + (B ? 1800 : 1); if (g?.final) L3.resetUntil = L3.resultUntil + 2200; setFlow('PLAY_RESULT'); }
  if (b) for (const i of [0, 1]) if (g.score[i] !== b.score[i]) L3.scoreFlash[i] = now + 2200;
  save();
  render();
  if (!entry || !g) { autoAdvance(); return; }
  // No live play follows to clear it, so the card leaves once the result beat is over.
  if (stage) { if (B) { showBanner(B); hideBanner(2700); } lateScore(g, b, entry); broadcastAfter(g, b, stage); powerFlash(entry, B); callAfter(g, entry, b, null); }
  autoAdvance();
}

// A new game: nothing from the last one (its result card, result and reset beats, held keys)
// carries over onto the first call sheet.
export function resetBetweenGames() {
  L3.lp = null; L3.preview = null; L3.spots = null; L3.rec = null; L3.before = null; L3.committed = null; L3.review = null;
  clearReel();
  L3.pclock = 40; L3.pcHold = false; L3.paused = false; L3.resultUntil = 0; L3.resetUntil = 0; L3.scoreFlash = [0, 0]; L3.tips = []; L3.aired = new Set();
  L3.deadT = 0; L3.hold = 0; L3.lob = null; L3.snapWant = false; L3.autoSnap = null; L3.keys.clear(); L3.edges.clear();
  if (L3.replay) stopReplay();
  resetBroadcast();
  // (Left while its opening card was up: nobody waits in his ball for the end of that card any more.)
  stage?.unseal();
  boothReset(S.game);
  L3.flow = null;
  if (stage) setFlow('PLAY_SELECTION');
}

// One player's input for a step: from L3 (player one) or L3.p2in (player two).
function readInput(lp, src = L3) {
  const k = src.keys, e = src.edges;
  const up = (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0) - (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0) + (src.stick?.up ?? 0) + (src.padStick?.up ?? 0);
  const right = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0) + (src.stick?.right ?? 0) + (src.padStick?.right ?? 0);
  const m = stage.toPlayFrame(up, right);
  // Throws: tap a receiver's number for a touch pass, hold it for a bullet, Shift with it for a
  // lob. The stick at release places the ball.
  // Every action key comes from the registry (controls.js).
  const held = (id) => BIND[id].codes.some((c) => k.has(c)), hit = (id) => BIND[id].codes.some((c) => e.has(c));
  const shift = held('sprint');
  const pressed = BIND.throw.codes.find((d) => e.has(d));
  let throwKey = null, throwType = null;
  if (pressed) { src.hold = { key: pressed, t0: performance.now(), lob: shift || src.lob === pressed }; src.lob = null; }
  // (A number pressed while the snap is still on its way back waits the moment until he has it.)
  if (src.hold && !(picking(lp) && lp.t < 1 && lp.ball.holder !== lp.off.QB)) {
    const heldMs = performance.now() - src.hold.t0, type = src.hold.lob ? 'lob' : !k.has(src.hold.key) ? 'touch' : heldMs >= 220 ? 'bullet' : null;
    if (type) { throwKey = src.hold.key; throwType = type; src.hold = null; }
  }
  const inp = {
    mx: m.mx, my: m.my, sprint: (shift || !!src.stick?.sprint) && !throwKey,
    juke: hit('action'), dive: hit('action'), truck: hit('truck'), spin: hit('spin'),
    throwTo: throwKey ? ['WR1', 'WR2', 'WR3', 'TE', 'RB'][BIND.throw.codes.indexOf(throwKey)] : null, throwType,
    throwAway: hit('away'), switchTo: hit('switch') ? 'ball' : src.take ?? null, fair: hit('fair'),
  };
  // Your punt is in the air on an upright picture: the man nearest to where it comes down is one of the
  // two split out wide, whom that picture does not hold. You get the one in the ball's lane, as on a kickoff.
  const K = lp.kick;
  if (K?.punt && K.stage === 'air' && src.punt !== K) {
    src.punt = K;
    if (lp.user === lp.o && !lp.p2 && K.F && stage.camera.aspect < 1.1) {
      const lane = lp.players.filter((p) => p.side === 'off' && p.role === 'kcover').sort((a, b) => Math.abs(a.y - K.F.ty) - Math.abs(b.y - K.F.ty))[0];
      if (lane && lane !== lp.control) inp.switchTo ??= `off:${lane.slot}`;
    }
  }
  // A flick of the gamepad's right stick: the nearest of your men that way on screen.
  if (src.flick && !inp.switchTo) { const f = stage.toPlayFrame(src.flick.up, src.flick.right); inp.switchTo = { x: f.mx, y: f.my }; }
  src.flick = src.take = null;
  e.clear();
  return inp;
}

// ---------- the prompts ----------
// What the bottom of the screen says to do. By default only the first-time prompts (LESSONS in
// controls.js): each comes up the first two times its moment does, then never again. With the
// key strip on (a setting, and always on the practice field) it is every key that works in this
// moment of play instead, but for the ones that stand on the buttons right under it. A line per
// player in a two-player game, each with that player's own keys, or a gamepad's buttons once one
// is in use.
const LESSON_TIMES = 2;
function tipLines(lp, now) {
  const g = S.game;
  if (!g || introOn() || S.menuOpen || S.helpOpen || isPaused()) return [];
  let at;
  if (!twoPlayer() || !lp?.p2) at = [{ n: twoPlayer() ? userSide() : 0, ctx: controlContext(lp), who: twoPlayer() ? `P${userSide() + 1}` : '' }];
  else {
    const c1 = controlContext(lp);
    swapPads(lp);
    let c2;
    try { c2 = controlContext(lp); } finally { swapPads(lp); }
    at = [{ n: 0, ctx: c1, who: `P1 ${g.teams[0].abbr}` }, { n: 1, ctx: c2, who: `P2 ${g.teams[1].abbr}` }];
  }
  // (In practice the coach's card says what to do: the first-time prompts wait for a game.)
  const all = (S.keyStrip || tutorialOn()) && !TOUCH;
  const keys = (c) => (all && CONTEXTS[c.ctx] ? { all, keys: c.ctx } : tutorialOn() ? null : lesson(c, now));
  return at.filter((c) => c.ctx).map((c) => ({ ...c, device: onPad(c.n) ? 'pad' : c.n && lp ? 'p2' : 'kb', rule: kickRule(c.ctx) ?? rule(c, now), ...keys(c) })).filter((c) => c.keys || c.rule);
}
// A kick to you that starts by itself has no strip under it to say which of them you are.
function kickRule(ctx) {
  const K = L3.lp?.kick, me = L3.lp?.control;
  return ctx === 'preReturn' && L3.autoSnap != null && (K?.ko || K?.punt) && me ? `You are ${nm(me.id)}: the kick comes to you` : null;
}
// What this down is about (RULES in controls.js), while the call sheet is up: what the tries are
// for, that they start over, where the points are, and what the last one risks.
function ruleOf(g) {
  if (g.phase !== 'play' || tutorialOn() || csTabs(g).level !== 0) return null;
  // (With the goal line nearer than ten yards there is no yellow line on the field to talk about.)
  const goal = g.spot + g.toGo >= 100;
  if (g.poss !== userSide()) return goal ? 'stopGoal' : 'stop';
  if (g.down === 4) { const best = OFF_PLAYS[quickCalls(g).fit]?.kind; return best === 'punt' ? 'fourth' : best === 'fg' ? 'fourthKick' : goal ? 'fourthGoal' : 'fourthGo'; }
  if (g.down !== 1) return null;
  // (Not a first down that a flag gave, or moved back: nobody has gained ten yards.)
  const last = [...g.log].reverse().find((e) => !['sub', 'info', 'timeout'].includes(e.kind));
  if (!goal && g.drive?.plays && (g.toGo > 10 || last?.kind === 'penalty')) return null;
  return goal ? 'goal' : g.drive?.plays ? 'first' : 'downs';
}
// (And at the line on defense, that the other team starts by itself as the red button fills up: see theirCount.)
function rule({ n, ctx }, now) {
  const id = ctx === 'select' || ctx === 'select2p' ? ruleOf(S.game) : ctx === 'preDef' && L3.autoSnap != null ? 'count' : null;
  // (A first down is only news to somebody who has been told what the tries are for.)
  if (!id || (id === 'first' && !S.lessons['rule.downs'])) return null;
  if (!once(`r${n}`, `rule.${id}`, now)) return null;
  // (A sentence about the yellow line points at it as it comes up.)
  const T = L3.tips[`r${n}`];
  if (!T.pointed) { T.pointed = true; if (RULES[id].includes('yellow line')) stage?.pointLine(); }
  return RULES[id];
}
// The first-time prompt for this moment, or null once it has been read often enough. It counts
// as read after most of a second on screen, so a moment that flickers by is not used up; what it was
// up for on earlier plays adds up (a pass is in the air for less than that, every time).
function lesson({ n, ctx }, now) {
  const g = S.game;
  let id = LESSON_OF[ctx];
  // (Nobody has the ball: there is nobody to tackle, and nobody to run with it.)
  if (L3.lp?.phase === 'live' && L3.lp.fumble?.state === 'loose') return once(n, 'loose', now) ? LESSONS.loose : null;
  if (!id) return null;
  // (The sheet itself says what a kick or a flag asks, and what the playbook's pages are; folded
  // away it has nothing to pick from.)
  if (id === 'pick' && (g.phase !== 'play' || S.csFold || csTabs(g).level !== 0)) return null;
  if (id === 'pick' && g.poss !== userSide()) id = 'pickDef';
  // (A field goal or a try comes down to nobody.)
  if (id === 'return' && !L3.lp?.kick?.ko && !L3.lp?.kick?.punt) return null;
  // (With your man out of the picture, how to chase is no help: first a man who is in it.)
  if ((id === 'defend' || id === 'cover') && stage?.offerNext && once(`${n}away`, 'defendAway', now)) return LESSONS.defendAway;
  const L = LESSONS[id];
  if (!TOUCH && !L.keys.length) return null;
  if (!once(n, twoPlayer() ? `p${n + 1}.${id}` : id, now)) return null;
  // (Two players share the keyboard: Enter is player two's, so it calls nothing on the sheet.)
  return twoPlayer() && ctx === 'select2p' ? { ...L, keys: L.keys.filter(([k]) => k !== 'fits') } : L;
}
// Whether the prompt counted under this name is still to be shown in this place: it is, the first
// times its moment comes up.
function once(place, count, now) {
  const key = `${count}:${S.game.playNo}`;
  let T = L3.tips[place];
  if (T?.key !== key) T = L3.tips[place] = { key, at: now, last: now, on: (S.lessons[count] ?? 0) < LESSON_TIMES, read: false };
  const dt = Math.min(100, now - T.last); T.last = now;
  if (!T.on || now - T.at < 200) return false;
  if (!T.read && (L3.tipUp[count] = (L3.tipUp[count] ?? 0) + dt) > 800) { T.read = true; L3.tipUp[count] = 0; S.lessons[count] = (S.lessons[count] ?? 0) + 1; savePrefs(); }
  return true;
}
// Is a gamepad what this player used last? Then its buttons go in the prompts and on the key
// caps, from its first press until a key of theirs is pressed again.
function onPad(n) { const p = n === 0 ? L3 : L3.p2in; return p.padAt > p.keyAt; }
// Which moment of play it is, as a controls.js context (null: nothing to press).
export function controlContext(lp) {
  const f = L3.flow;
  if (introOn()) return null;
  if (!lp) {
    if (S.game?.final) return 'final';
    if (f === 'PLAY_RESULT' || f === 'RESET_FORMATION') return S.game && !L3.replay && !FILM.open ? 'dead' : null;
    if (!(f === 'PLAY_SELECTION' && S.game && needsUser(S.game) && !S.busy)) return null;
    // (Online his own call is in, and the other coach is still at his.)
    if (netGame() && S.net?.called?.includes(S.net.you)) return null;
    if (twoPlayer()) return 'select2p';
    const T = csTabs(S.game);
    return T.level === 'all' || T.level === 'scout' ? 'selectAll' : T.level === 1 ? 'select1' : T.level === 2 ? 'selectPage' : 'select';
  }
  const c = lp.control;
  // (Two other teams' game: nothing to press until the play is over.)
  if (lp.user == null && lp.phase !== 'dead') return null;
  // Two players: the defense waits for the offense to snap.
  if (theirSnap(lp)) return null;
  if (lp.p2 && lp.phase === 'pre' && lp.user === lp.d) return lp.kick ? (c && c === lp.kick.returner ? 'kickReturner' : null) : 'preDef2p';
  // (Nor is there while the computer plays for you, and no lesson is used up on it.)
  if (lp.handsOff && lp.phase === 'pre') return null;
  if (f === 'FORMATION_SETUP') return lp.kick ? null : lp.user === lp.o ? 'lining' : 'liningDef';
  // (While a list of changes is open the numbers pick from it, not a receiver.)
  if (lp.phase === 'pre' && S.psPick) return 'picker';
  if (lp.kick) {
    if (lp.phase === 'pre') return lp.user === lp.o ? (lp.kick.ko ? 'preKickoff' : 'preKick') : 'preReturn';
    if (lp.phase === 'dead') return 'dead';
    if (c && c === lp.kick.returner && !c.carrier) return lp.kick.ko ? 'kickReturner' : 'returner';
    if (c?.carrier) return 'carrier';
    if (c && c.side === 'off') return 'coverKick';
    return null;
  }
  if (lp.phase === 'pre') {
    // (The defense is looking at the same screen: the prompt must not say run or pass.)
    if (lp.p2) return 'preOff2p';
    return lp.user === lp.o ? (lp.kind === 'run' ? 'preOffRun' : 'preOff') : 'preDef';
  }
  if (lp.phase === 'dead') return 'dead';
  if (!c) return null;
  // (On a trick play somebody else throws it: whoever stands in for the quarterback has his numbers.)
  if (c === lp.off.QB && lp.kind === 'pass' && !lp.thrown && !lp.windup && lp.qbState !== 'run') return lp.autoQB ? null : 'qb';
  if (lp.thrown && lp.ball.state === 'air' && lp.thrown.target === c) return 'air';
  if (c.carrier) return c.side === 'off' && c.slot === 'QB' ? 'carrierQB' : 'carrier';
  if (c.side === 'def') return 'defense';
  return 'blocker';
}
// The prompts' markup and text.
function tipHtml(lines) {
  const hl = tutorialKeys();
  return lines.map((l) => (l.rule ? `<span class="kline rule">${esc(l.rule)}</span>` : '') + (TOUCH ? (l.touch ? `<span class="kline">${esc(l.touch)}</span>` : '')
    : !l.keys ? '' : `<span class="kline${l.all ? ' all' : ''}">${l.who ? `<b class="kwho">${esc(l.who)}</b>` : ''}${chips(l.keys, l.device, hl)}</span>`)).join('');
}
const tipText = (lines) => lines.map((l) => [l.rule, TOUCH ? l.touch : l.keys && `${l.who ? `${l.who}: ` : ''}${chipsText(l.keys, l.device)}`].filter(Boolean).join('. ')).join('\n');

// The throw chart: on your pass play, every receiver's number, name and how open he is (open,
// contested, covered, and by whom) for the whole dropback, and the target's line while the ball
// is in the air. What came of it is the result card's to say.
const OPEN_WORD = { OPEN: 'Open', CONTESTED: 'Contested', COVERED: 'Covered' };
function throwChart(lp) {
  if (!lp || lp.preview || lp.kind !== 'pass' || lp.kick || lp.phase !== 'live' || lp.throwVerdict || lp.fumble || lp.qbState === 'run' || lp.carrierSet || spectating()) return '';
  if (lp.user !== lp.o && lp.p2?.user !== lp.o) return '';
  const T = lp.thrown;
  if (T?.away) return '';
  const rows = ['WR1', 'WR2', 'WR3', 'TE', 'RB'].map((k, i) => {
    const r = lp.off[k];
    if (!r || r.role !== 'route' || (T && T.target !== r)) return '';
    const st = shownOpen(r), by = r.landBy ?? r.openBy;
    const who = st && st !== 'OPEN' && by ? ` by ${esc(nm(by.id))}` : '';
    return `<li class="tc-${(st ?? 'none').toLowerCase()}${lp.qbLook === r && !T ? ' look' : ''}"><b>${i + 1}</b><span><kbd class="pd">${BIND.throw.pad.split(' ')[i]}</kbd>${esc(nm(r.id))}</span><em>${st ? OPEN_WORD[st] + who : ''}</em></li>`;
  }).join('');
  return rows ? `<ol>${rows}</ol>` : '';
}

// The returner's prompt, up before the ball comes down: where it lands, how close the coverage
// will be when it gets there, and the call (fair catch on a punt, let it go or take a knee in the
// end zone on a kickoff).
function kickPrompt(lp) {
  const two = lp?.p2?.user === lp?.d, pad = lp?.user === lp?.d ? lp : two ? lp.p2 : null;
  if (!lp?.kick || !pad?.control || pad.control !== lp.kick.returner) return '';
  const P = returnPrompt(lp);
  if (!P) return '';
  const device = onPad(two ? 1 : 0) ? 'pad' : two ? 'p2' : 'kb';
  const key = (id, text) => `<span>${TOUCH ? '' : `<kbd>${esc(keyFor(id, device))}</kbd> `}${text}</span>`;
  // (What standing still is worth: a kickoff that nobody runs back starts at the 25, a punt at the 20.)
  const free = `you start at your own ${lp.kick.ko ? 25 : 20}`;
  if (P.stage === 'endzone') return `<b>In the end zone</b>${key('fair', `Kneel: ${free}`)}<span>Or run it out</span>`;
  const yd = (x) => { const s = 100 - (lp.spot + x); return s <= 0 ? 'your goal line' : s === 50 ? 'midfield' : s > 50 ? `their ${100 - s}` : `your ${s}`; };
  const where = P.out ? 'out of bounds' : P.endZone ? 'in the end zone' : `at ${yd(Math.round(P.landX))}`;
  const heat = P.cov < 4 ? 'hot' : P.cov < 9 ? 'warm' : 'cool';
  const cov = `<em class="${heat}">${P.cov < 1 ? 'Tacklers on top of you' : `Tacklers ${Math.round(P.cov)} yards away`}</em>`;
  if (P.fair) return `<b>Fair catch called</b>${cov}`;
  const go = P.endZone ? `<span>Let it go: ${free}</span>` : P.out ? '<span>Let it go</span>' : key('move', 'Get under it, then run');
  if (P.ko) return `<b>Kick coming down ${where}</b>${cov}${go}`;
  return `<b>Punt coming down ${where}</b>${cov}${go}${P.endZone || P.out ? '' : key('fair', 'Fair catch: safe, no run')}`;
}

function flowNow(now) {
  const lp = L3.lp;
  if (lp) {
    if (lp.phase === 'pre') return lp.set ? 'PRE_SNAP' : 'FORMATION_SETUP';
    if (lp.phase === 'dead') return 'PLAY_RESULT';
    return playState(lp) === 'SNAP' ? 'SNAP' : 'LIVE_PLAY';
  }
  if (L3.resultUntil > now) return 'PLAY_RESULT';
  if (L3.resetUntil > now && !(L3.preview?.lp?.set)) return 'RESET_FORMATION';
  return 'PLAY_SELECTION';
}

// What the record gained between two plays: somebody stopped the clock, or the quarter ran out before
// the call that was in got its snap. was: the game as this page had it until now.
function netNews(g, was) {
  if (!stage || !was?.log || was.seed !== g.seed || g.log.length <= was.log.length || (L3.lp && L3.lp.phase !== 'dead')) return;
  const from = was.log.length;
  noteStops(g, from);
  const over = g.log.slice(from).find((e) => e.kind === 'quarter');
  if (!over) return;
  L3.pclock = 40;
  const before = { poss: was.poss, down: was.down, toGo: was.toGo, spot: was.spot, score: [...was.score], quarter: was.quarter, logN: from, drives: was.drives.length };
  broadcastAfter(g, before, stage); callAfter(g, over, before, null);
  flash('Time ran out before the snap', '', 3200);
}
function beginNetPlay(msg, last) {
  // (The other coach called his play while you were at the film.)
  if (FILM.open) closeFilm();
  const g = msg.g;
  netNews(g, last);
  S.game = g;
  const ghost = structuredClone(g);
  const opts = { ...msg.opts };
  if (opts.user2 == null) delete opts.user2;
  // The server has both teams on their spots the moment both calls are in. In this picture they are
  // still where they were, so they run over first (see netFrame).
  const was = L3.lp ?? L3.preview?.lp;
  opts.from = was ? worldSpots(was) : L3.spots ?? undefined;
  // (Everybody runs flat out here: whoever has farther to go than that takes him starts a little nearer.)
  if (opts.from) { opts.from.rush = true; opts.from.seat = S.net?.you ?? 0; }
  const lp = createLivePlay(ghost, msg.off, msg.def, opts);
  if (!lp.set && !lp.jetMotion) { lp.toLine = true; hurry(lp); }
  const you = S.net?.you ?? 0;
  // The server builds one play for both seats. This machine keeps the seat it plays.
  if (you === 1 && lp.p2) swapPads(lp);
  lp.g = S.game;
  lp.p2 = null;
  lp.user = you;
  L3.lp = lp;
  L3.net = true;
  L3.netHold = 0;
  S.psPick = null;
  // The input count keeps rising across plays: the server drops anything older than the last it saw.
  L3.netSeq ??= 0;
  L3.off = msg.off;
  L3.def = msg.def;
  L3.before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter, logN: g.log.length, drives: g.drives.length };
  L3.ev = 0;
  L3.acc = 0;
  L3.committed = null;
  broadcastCall(stage);
  hideBanner();
  stage?.setPlay(lp);
  setFlow(lp.set ? 'PRE_SNAP' : 'FORMATION_SETUP');
}
// Per-body animation state the server sends (see packAnim in server/sim.js), and its resting value.
const NET_ANIM = ['dive', 'stun', 'truck', 'spin', 'juke', 'fallU', 'stunFall', 'sprinting', 'jukeSide', 'spinDir', 'recover', 'contact', 'caughtAt', 'downed'];
const NET_ANIM_OFF = { dive: null, stun: 0, truck: -1, spin: -1, juke: -1, fallU: null, stunFall: false, sprinting: false, jukeSide: null, spinDir: null, recover: 0, contact: null, caughtAt: null, downed: false };
// How far behind the newest server update the field is drawn: a little over one update, so
// there is nearly always a next one to move toward.
const NET_DELAY = 0.05;
// The server's play clock as this page sees it: it runs on the wall clock between updates and
// is pulled gently toward each update's time (snapped when it is far off).
function netClockSync(t) {
  if (L3.netClock == null || Math.abs(t - L3.netClock) > 0.25) L3.netClock = t;
  else L3.netClock += (t - L3.netClock) * 0.1;
}
// Everybody is on his spot in this picture too, or the ball was snapped before he was: from here on
// he is where the server has him, and what is left of the way to there goes by in GAP_T seconds.
const GAP_T = 0.4, GAP_FAR = 16;
function takePlaces(lp) {
  const f = lp._netBuf?.at(-1), k = Math.min(1, L3.acc / DT);
  lp.toLine = false; lp.set = lp.netSet ?? true; lp.gapT = 0; lp.gap = new Map();
  for (const [p, q] of f?.pos ?? []) { const x = p.px + (p.x - p.px) * k - q[0], y = p.py + (p.y - p.py) * k - q[1]; if (Math.hypot(x, y) < GAP_FAR) lp.gap.set(p, [x, y]); }
}
// Bodies and ball between two updates: the field draws px→x at the fraction L3.acc / DT.
function placeNet(lp, a, b, u) {
  const left = lp.gap ? Math.max(0, 1 - lp.gapT / GAP_T) : 0, k = left * left * (3 - 2 * left);
  for (const [p, q] of b.pos) {
    const o = a.pos.get(p) ?? q, e = k ? lp.gap.get(p) : null, x = e ? e[0] * k : 0, y = e ? e[1] * k : 0;
    p.px = o[0] + x; p.py = o[1] + y; p.x = q[0] + x; p.y = q[1] + y;
  }
  const ball = lp.ball;
  if (ball && b.ball) { const o = a.ball ?? b.ball; ball.px = o[0]; ball.py = o[1]; ball.pz = o[2]; ball.x = b.ball[0]; ball.y = b.ball[1]; ball.z = b.ball[2]; }
  L3.acc = u * DT;
}
function applyNetSnap(msg) {
  const lp = L3.lp;
  if (!lp || !L3.net) return;
  const by = (side, slot) => lp.players.find((p) => p.side === side && p.slot === slot);
  const mineKey = msg.ctrl?.[S.net?.you ?? 0];
  // Every body is drawn from the server's positions, played back a beat behind on the server's
  // own clock (see netFrame), so uneven arrival never shows as stutter. Yours is led by the
  // round trip and that beat, so it keeps up with your stick; nothing is guessed and then
  // pulled back.
  const t1 = msg.simT ?? lp.t;
  netClockSync(t1);
  const lead = Math.min(0.3, (S.net?.ping ?? 0) / 1000 + NET_DELAY);
  const frame = { t: t1, pos: new Map(), ball: null }, toLine = lp.toLine && msg.phase === 'pre';
  for (const b of msg.bodies || []) {
    const p = by(b.side, b.slot);
    if (!p) continue;
    const mine = mineKey === `${b.side}:${b.slot}`;
    // (The lead comes and goes with the control, over a fifth of a second.)
    p.led = (p.led ?? 0) + ((mine ? 1 : 0) - (p.led ?? 0)) * 0.2;
    frame.pos.set(p, [b.x + b.vx * lead * p.led, b.y + b.vy * lead * p.led]);
    if (mine) lp.control = p;
    // (On his way to where the server has him, a man in motion included, he runs on his own legs.)
    if (toLine) { p.home = { x: b.x, y: b.y }; continue; }
    p.vx = b.vx; p.vy = b.vy; p.fx = b.fx; p.fy = b.fy;
    if (b.act) p.act = b.act;
    p.openState = b.open ?? null;
    // A leap for the ball: the server's jump clock, so the body goes up on this screen too.
    if (b.jump != null) { p.jump = b.jump; p.jumpT = b.jumpT; p.jumpH = b.jumpH; } else p.jump = null;
    // The moves and contact that drive the animations (a juke, a spin, a block, a fall).
    const a = b.a || {};
    for (const k of NET_ANIM) p[k] = a[k] ?? NET_ANIM_OFF[k];
    p.eng = a.eng ? by(...a.eng.split(':')) : null;
    p.shed = a.shed ?? null;
  }
  const ball = lp.ball;
  if (msg.ball && ball) {
    frame.ball = [msg.ball.x, msg.ball.y, msg.ball.z];
    ball.state = msg.ball.state;
    ball.vx = msg.ball.vx; ball.vy = msg.ball.vy; ball.vz = msg.ball.vz;
    ball.holder = msg.ball.holder ? by(...msg.ball.holder.split(':')) : null;
  }
  // The tackle and the throwing motion, with their bodies.
  const refs = (o) => { if (!o) return null; const out = { ...o }; for (const k of ['c', 'q', 'r']) if (typeof out[k] === 'string') out[k] = by(...out[k].split(':')) ?? null; return out; };
  lp.tackle = refs(msg.tackle);
  // Whose ball it is, and what the quarterback is doing with it.
  const carrier = msg.carrier ? by(...msg.carrier.split(':')) ?? null : null;
  lp.carrierSet = !!carrier; if (carrier) lp.carrier = carrier;
  for (const p of lp.players) p.carrier = p === carrier;
  lp.qbState = msg.qbState;
  lp.windup = refs(msg.windup);
  // The pass in flight: its arc, and the circle where it comes down.
  if (msg.thrown) {
    const T = msg.thrown;
    lp.thrown = { ...(lp.thrown || {}), ...T, target: T.slot ? by('off', T.slot) ?? null : null };
  } else if (msg.thrown === null) lp.thrown = null;
  if (msg.kick && lp.kick) {
    lp.kick.stage = msg.kick.stage;
    lp.kick.onside = !!msg.kick.onside;
    lp.kick.ko = !!msg.kick.ko;
    lp.kick.punt = !!msg.kick.punt;
    if (msg.kick.kickedAt != null) lp.kick.kickedAt = msg.kick.kickedAt;
    if (msg.kick.F) lp.kick.F = { ...(lp.kick.F || {}), ...msg.kick.F };
  }
  if (msg.end && msg.phase === 'dead') {
    const c = msg.end.carrier ? by(...msg.end.carrier.split(':')) : null;
    // (scored: what it was worth on the books, as in commitPlay.)
    lp.scored = msg.end.scored;
    if (c) { lp.carrier = c; lp.end = { how: msg.end.how }; }
  }
  if (msg.phase === 'live' || msg.phase === 'pre' || msg.phase === 'dead') lp.phase = msg.phase;
  // Keep the last few updates, oldest first, for netFrame to play back between.
  const buf = (lp._netBuf ??= []);
  if (buf.length && t1 < buf[buf.length - 1].t) buf.length = 0;
  buf.push(frame);
  if (buf.length > 6) buf.shift();
  lp.netSet = !!msg.set;
  if (lp.toLine && !toLine) takePlaces(lp);
  if (buf.length === 1 && !toLine) placeNet(lp, frame, frame, 1);
  if (msg.set && !toLine) lp.set = true;
  // A full snapshot (after a reconnect) sends every event of the play again: only the ones this
  // side hasn't had go in, or the booth calls them twice.
  const evs = msg.events || [];
  const first = msg.n != null ? msg.n - evs.length : lp.events.length;
  for (let i = Math.max(0, lp.events.length - first); i < evs.length; i++) lp.events.push(evs[i]);
}
function showServerResult(msg) {
  const b = L3.before;
  if (msg.g) S.game = msg.g;
  // (A new down, a new play clock: it stood at zero for the rest of the game once it had run out.)
  L3.pclock = 40; L3.pcHold = false;
  const entry = msg.entry;
  if (msg.clip) {
    try { const c = clipFromJson(msg.clip); addToReel(c.rec, S.game, entry); } catch { /* the clip did not travel; the live result still stands */ }
  }
  // (Without 3D there is no loop to put the play away after a moment: at once, then.)
  if (stage) L3.netHold = performance.now() + 1800; else resetNetPlay();
  if (L3.lp) L3.lp.phase = 'dead';
  if (b && msg.g) for (const i of [0, 1]) if (msg.g.score[i] !== b.score[i]) L3.scoreFlash[i] = performance.now() + 2200;
  render();
  if (entry && S.game) {
    // (A touchdown that counts only now, its flag declined.)
    // (Not a forfeit, which puts the winner a point ahead with nothing on the field either.)
    if (!L3.lp && entry.highlight === 'td') lateScore(S.game, b, entry);
    // (Who threw, who made the stop and the rest of what the card says: the server saw it. live: the
    // play as it ran here, by which the booth knows what it has said already.)
    const told = msg.facts && L3.lp ? { ...msg.facts, o: L3.lp.o, d: L3.lp.d, user: L3.lp.user, live: L3.lp } : L3.lp;
    showBanner(resultCard(S.game, entry, told, b, L3.aired)); hideBanner(2800);
    broadcastAfter(S.game, b, stage); callAfter(S.game, entry, b, told);
  }
}
function netPresnap(msg) {
  const lp = L3.lp;
  if (!lp || lp.phase !== 'pre') return;
  if (lp.toLine) takePlaces(lp);
  if (msg.act === 'hot') hotRoute(lp, msg.slot, msg.arg);
  else if (msg.act === 'motion') startMotion(lp, msg.arg);
  else if (msg.act === 'flip') flipRun(lp);
  else if (msg.act === 'shade') cycleShade(lp);
  else if (msg.act === 'show') setDisguise(lp, 'show');
  else if (msg.act === 'back') setDisguise(lp, 'back');
  render();
}
function netFrame(lp, dt, now) {
  if (lp.phase === 'pre') {
    if (L3.edges.has('Space')) { closeSound(); doSnap(); }
    clearInput();
    // Both teams run to the line here (as fast as after an early snap: the other coach is waiting too).
    if (lp.toLine) {
      L3.acc += dt;
      while (L3.acc >= DT && lp.toLine) {
        const at = lp.players.map((p) => [p.x, p.y]);
        stepLive(lp, null); L3.acc -= DT;
        if (!lp.set && !lp.jetMotion) continue;
        // (The time is up for somebody still on his way: he goes on from there, not from his spot.)
        lp.players.forEach((p, i) => { if (Math.hypot(p.x - at[i][0], p.y - at[i][1]) > 0.5) { p.x = p.px = at[i][0]; p.y = p.py = at[i][1]; } });
        takePlaces(lp);
      }
      if (lp.toLine) return lp;
    }
    if (L3.snapWant) { L3.snapWant = false; netSend({ t: 'snap' }); }
  } else if (lp.phase === 'live') {
    const inp = readInput(lp);
    // (The server has him go up for the ball; that he will is said at once, as in a game on this computer.)
    if (inp.juke && lp.ball.state === 'air' && lp.thrown?.target === lp.control) lp.aggro = true;
    L3.netSeq = (L3.netSeq || 0) + 1;
    netSend({ t: 'input', ...inp, seq: L3.netSeq });
    boothLive(lp);
  }
  if (L3.netHold && now > L3.netHold) {
    L3.netHold = 0;
    // (From where they stand now everybody goes to the next line.)
    L3.spots = worldSpots(lp); L3.preview = null;
    L3.lp = null;
    L3.net = false;
    setFlow('PLAY_SELECTION');
    render();
    return null;
  }
  // A leap runs on between updates, so it rises and falls smoothly.
  for (const p of lp.players) if (p.jump != null) p.jump = Math.min(p.jump + dt, p.jumpT);
  // Play the server's updates back NET_DELAY behind the newest: find the two around that
  // moment and draw between them.
  L3.netClock = (L3.netClock ?? 0) + dt;
  if (lp.gap && (lp.gapT += dt) > GAP_T) lp.gap = null;
  const buf = lp._netBuf || [];
  // The server's play ends with the whistle. What everybody does after it (getting up, helping up,
  // celebrating) goes on here.
  if (lp.phase === 'dead' && buf.length && L3.netClock - NET_DELAY >= buf[buf.length - 1].t) {
    lp.endAcc = (lp.endAcc ?? 0) + dt;
    while (lp.endAcc >= DT) { stepLive(lp, null); lp.endAcc -= DT; }
    L3.acc = lp.endAcc;
    return lp;
  }
  if (buf.length) {
    const rt = L3.netClock - NET_DELAY;
    let i = 0;
    while (i < buf.length - 2 && buf[i + 1].t <= rt) i++;
    const a = buf[i], b = buf[Math.min(i + 1, buf.length - 1)];
    const u = b.t > a.t ? Math.min(1, Math.max(0, (rt - a.t) / (b.t - a.t))) : 1;
    placeNet(lp, a, b, u);
    lp.t = Math.max(a.t, Math.min(b.t, rt));
  }
  return L3.lp;
}
// A dropped connection or leaving the room: a server play this page was showing is over.
function resetNetPlay() {
  // (Joining a room from the middle of a game against the computer leaves that game's play, its
  // review, its open menu and its switches behind. A league game against the computer runs on this
  // machine, connection or not.)
  if (!L3.net) {
    const other = !S.gameMeta?.online;
    if (other || (L3.lp && !S.gameMeta.local)) resetBetweenGames();
    if (other) { S.menuOpen = S.detailsOpen = S.helpOpen = S.coachDown = S.takeOver = false; S.p2Call = null; }
    return;
  }
  L3.lp = null;
  L3.net = false;
  L3.netHold = 0;
  setFlow('PLAY_SELECTION');
}
onNet({ pending: callPending, play: beginNetPlay, game: netNews, snap: applyNetSnap, whistle: showServerResult, presnap: netPresnap, reset: resetNetPlay });

function loop(now) {
  L3.raf = requestAnimationFrame(loop);
  if (!stage || S.screen !== 'game' || !document.getElementById('stage-slot')) { L3.last = now; return; }
  const dt = Math.min(0.1, (now - (L3.last || now)) / 1000);
  L3.last = now;
  const lp = L3.lp;
  const g = S.game;
  // (ran: how much of the play has gone by since the last picture, for the bodies: see Stage.frame.)
  let sim = null, ran = dt;
  const hold = isPaused();
  if (lp && hold) {
    // Paused: the play stands still (the clocks with it) until it is resumed.
    sim = lp;
    L3.acc = ran = 0;
  } else if (lp && L3.net) {
    sim = netFrame(lp, dt, now);
  } else if (lp) {
    sim = lp;
    if (lp.phase === 'pre') {
      // Fixed-step the walk to the line, like the live play.
      L3.acc += dt; lp.waits = inBalls(lp);
      while (L3.acc >= DT) { stepLive(lp, null); L3.rec?.log.push(null); L3.acc -= DT; }
      if (lp.phase !== 'pre') render();
      // Snap only once set, and only on a press made in this state (no carried-over keys).
      // A press while the line is still settling is kept and snaps the moment it is set.
      const ready = lp.set && now - L3.flowAt > 250;
      // Two players: only the offense snaps, and the defense picks its man with its own key.
      const offIn = lp.p2 ? inputFor(lp.o) : L3, defIn = lp.p2 ? inputFor(lp.d) : L3;
      // (With the sound panel still open the ball was snapped and then everybody stood: a live play waits
      // behind it. Whoever snaps is done with it.)
      if (offIn.edges.has('Space')) { closeSound(); const first = !L3.snapWant; L3.snapWant = true; if (!lp.set) { hurry(lp); if (first) render(); } }
      if (L3.snapWant && ready) { clearInput(); L3.snapWant = false; doSnap(); }
      else if (defIn.edges.has('KeyQ') || defIn.edges.has('Tab') || defIn.edges.has('SwitchBack') || defIn.flick) {
        // The switch key steps through the defense (Shift with it, or LB, steps back); a flick
        // of the right stick takes the nearest defender that way on screen.
        const back = defIn.edges.has('SwitchBack') || BIND.sprint.codes.some((c) => defIn.keys.has(c));
        const flick = defIn.flick;
        clearInput();
        holdCount();
        const pad = lp.user === lp.d ? lp : lp.p2?.user === lp.d ? lp.p2 : null;
        if (pad?.control) {
          const P = pad === lp ? null : lp;
          if (P) swapPads(lp);
          try {
            const f = flick ? stage.toPlayFrame(flick.up, flick.right) : null;
            const next = f ? switchToward(lp, f.mx, f.my) : switchCycle(lp, back ? -1 : 1);
            if (next) { lp.control = next; render(); }
          } finally { if (P) swapPads(lp); }
        }
      } else clearInput();
      // (In practice the play on defense starts when the player says so: there is something to read.)
      if (L3.autoSnap != null && lp.set && !tutorialOn()) { L3.autoSnap -= dt; if (L3.autoSnap <= 0) doSnap(); }
      // Play clock: when it runs out on a lined-up scrimmage play it is a delay of game, never a
      // snap with nobody on the stick (see playClockOut); a kickoff or a try is kicked.
      // (Nor does it run out on the other side while it waits for you.)
      if (lp.set && L3.autoSnap == null && g && !pclockHeld(g) && !(lp.user === lp.d && !lp.p2 && !lp.kick)) {
        L3.pclock = Math.max(0, L3.pclock - dt);
        if (L3.pclock <= 0) { if (g.phase === 'play') playClockOut(); else doSnap(); }
      }
    } else {
      L3.acc += dt;
      while (L3.acc >= DT) {
        const inp = lp.phase === 'live' ? readInput(lp) : null;
        if (inp && lp.p2) inp.p2 = readInput(lp, L3.p2in);
        stepLive(lp, inp);
        L3.rec?.log.push(inp);
        L3.acc -= DT;
      }
      boothLive(lp);
      if (lp.phase === 'dead') {
        if (!L3.committed) commitPlay();
        L3.deadT += dt;
        // (The wipe into the highlight has covered the picture as the result ends.)
        // (Unless the call is about to be looked at: the review shows the play. A replay closes the
        // menu, so under an open one there is no highlight, and a review waits until it is closed.)
        const open = S.menuOpen || S.detailsOpen;
        if (L3.reel === undefined && L3.deadT > L3.hold - WIPE) { L3.reel = !open && reviewDue() === undefined ? reelDue(L3.committed, lp) : null; if (L3.reel) wipe(L3.reel.team); }
        if (L3.deadT > L3.hold && !(open && reviewDue() !== undefined)) { endResult(); sim = null; }
      }
    }
  } else if (L3.resultUntil > now && !g?.final) {
    // A kick or field goal result: hold the field for a beat.
    L3.acc = 0;
  } else if (FILM.open) {
    // The film room plays its own tape (see screens/film.js). The bodies go by the tape: at its speed,
    // not at all while it stands still, and through what it was wound on or back by.
    const f = filmFrame(dt), at = FILM.i + f.alpha, was = L3.filmAt;
    sim = f.lp;
    L3.acc = f.alpha * DT;
    ran = was?.tape === FILM.tape ? Math.abs(at - was.at) * DT : 1;
    L3.filmAt = { tape: FILM.tape, at };
  } else if (L3.replay) {
    // The replay: the recorded steps again, at half speed, from the broadcast camera. (A highlight
    // runs nearly at full speed up to its moment and slows right down for it.)
    const R = L3.replay, log = R.rec.log;
    sim = R.lp;
    ran = R.i >= R.stop ? 0 : dt * (R.told ? 1 : R.highlight ? 0.36 + 0.46 * Math.min(1, Math.max(0, (R.key - R.i) * DT - 0.75) / 0.6) : 0.5);
    R.acc += ran;
    while (R.acc >= DT && R.i < R.stop) { stepLive(R.lp, log[R.i++] ?? null); R.acc -= DT; if (R.i === R.rec.endAt) R.ended = endKey(R.lp); }
    // (The first picture has everyone as he was then, not on the way there from where he stands now.)
    if (!R.shown) { R.shown = true; ran = 1; }
    if (R.highlight && !R.wiped && (R.stop - R.i) * DT < WIPE * 0.36) { R.wiped = true; wipe(R.team); }
    if (R.i >= R.stop) {
      R.end = (R.end ?? 0) + dt;
      R.acc = Math.min(R.acc, DT);
      // The tests check the replay ends exactly where the play did (at the whistle: a loose ball
      // rolls on after it).
      if (R.highlight) { stopReplay(); sim = null; }
      // A touchdown given on review is given while its scorer is still in the picture, and gets
      // everything a touchdown gets: the band, the stands, the boards and his own shot.
      else if (R.review?.short && !R.told) {
        if (R.end > 0.7) { Object.assign(R, { told: true, end: 0, stop: R.i + Math.round(3.4 / DT) }); R.lp.ruledShort = false; document.body.classList.remove('pb-review'); giveVerdict(); R.lp.scored = R.rec.scored; R.lp.given = !!R.rec.scored; }
      } else if (R.end > (R.told ? 0.2 : 1.2)) { L3.lastReplay = { end: R.ended ?? endKey(R.lp), want: R.rec.end }; stopReplay(); sim = null; }
    }
    L3.acc = R.acc;
  } else if (L3.preview?.lp) {
    if (L3.resultUntil) { L3.resultUntil = 0; render(); }
    // Between plays: the teams get up and walk to the new spot.
    const pv = L3.preview.lp;
    sim = pv;
    L3.acc += dt;
    while (L3.acc >= DT) { stepLive(pv, null); L3.acc -= DT; }
    if (L3.resetUntil && (pv.set || now > L3.resetUntil)) { L3.resetUntil = 0; render(); }
    // Models that finished loading report their real size: line the preview up again by it
    // (they walk the last steps over), so the spacing is by what is actually drawn.
    if (L3.preview.mv !== measureVersion && L3.flow === 'PLAY_SELECTION' && now - (L3.preview.rebuilt ?? 0) > 1500) {
      const spots = worldSpots(pv), mv = measureVersion;
      L3.preview = null; L3.spots = spots;
      showPreview();
      if (L3.preview) { L3.preview.mv = mv; L3.preview.rebuilt = now; }
    }
    // The play clock runs while the call is yours; at :00 it is a delay of game on offense, or
    // the fitting call is made for you (see playClockOut).
    if (g && !g.final && needsUser(g) && !pclockHeld(g) && L3.flow === 'PLAY_SELECTION') {
      L3.pclock = Math.max(0, L3.pclock - dt);
      if (L3.pclock <= 0) { L3.pclock = 40; playClockOut(); }
    }
  }
  // A replay or the film room has the field: the booth lets the tape run without calling it.
  if (FILM.open || L3.replay) { if (!L3.hushed) { L3.hushed = true; boothHush(); } } else L3.hushed = false;
  if (g && !g.final) {
    // (The changes at the line wait for both teams to be set: their buttons are drawn again once they are.
    // And online, where the server snaps, they go away here.)
    const st = flowNow(now), lined = L3.flow === 'PRE_SNAP' || L3.flow === 'FORMATION_SETUP', set = st === 'PRE_SNAP' && L3.flow === 'FORMATION_SETUP';
    setFlow(st);
    if (set || (L3.net && lined && (st === 'SNAP' || st === 'LIVE_PLAY'))) render();
  }
  // The open and the card after a break take their turn between plays, and give the field back.
  // (A break does not wait for a walk to the line that nobody has begun.)
  if (tickCard(g, stage, (L3.flow === 'PLAY_SELECTION' || (breakDue() && L3.flow === 'RESET_FORMATION')) && !L3.lp && !fieldBusy(), now)) { clearInput(); render(); }
  // The game clock runs during the play and stops on the whistle.
  const gc = document.getElementById('gclock');
  if (gc && g && !g.final) {
    const txt = clockText(Math.max(0, Math.round(g.clock - (L3.lp ? clockRun(L3.lp) : 0))));
    if (gc.textContent !== txt) gc.textContent = txt;
  }
  const pc = document.getElementById('pclock');
  if (pc) {
    const txt = `:${String(Math.min(40, Math.ceil(L3.pclock))).padStart(2, "0")}`;
    if (pc.textContent !== txt) { pc.textContent = txt; pc.classList.toggle('low', L3.pclock <= 5); }
  }
  const tc = document.getElementById('throwchart');
  if (tc) {
    const html = throwChart(L3.lp);
    if (tc.dataset.html !== html) { tc.dataset.html = html; tc.innerHTML = html; tc.hidden = !html; }
  }
  const kp = document.getElementById('kickprompt');
  if (kp) {
    const html = kickPrompt(L3.lp);
    if (kp.dataset.html !== html) { kp.dataset.html = html; kp.innerHTML = html; kp.hidden = !html; }
  }
  // The screen furniture below must never stop the field: an error in it is logged and the
  // frame still draws (a frame that skips stage.frame freezes every player where it stands).
  try { hudFrame(dt, now); } catch (e) { if (!L3.hudErr) { L3.hudErr = true; console.error('hud', e); } }
  stage.stadium.onBreak = breakDue();
  stage.frame(now, sim && sim.phase !== undefined && !hold ? Math.min(1, L3.acc / DT) : 1, ran);
  targetsFrame(document.getElementById('targets'), stage, L3.lp, { on: !spectating() && !introOn(), pad: onPad(L3.lp?.p2 ? L3.lp.o : 0) });
  if (S.debug) debugHud();
}

function hudFrame(dt, now) {
  const tip = document.getElementById('hud-tip');
  const lines = tipLines(L3.lp, now), th = tipHtml(lines);
  if (tip && tip.dataset.html !== th) { tip.dataset.html = th; tip.innerHTML = th; tip.setAttribute('aria-label', tipText(lines)); }
  if (TOUCH) touchFrame(L3.lp);
  countFrame(L3.lp);
  // The key caps on the buttons name the device of whoever they are for: the player with the ball
  // on the field, the one picking on the call sheet.
  const pad = onPad(!twoPlayer() ? 0 : L3.lp?.p2 ? L3.lp.o : userSide());
  if (pad !== L3.padUi) { L3.padUi = pad; document.body.classList.toggle('pb-pad', pad); }
  syncOverlays();
  // The call sheet changes height as it moves between its steps: keep the result card and the
  // camera clear of it.
  if ((L3.dockN = (L3.dockN ?? 0) + 1) % 10 === 0) fitDock();
  // The practice field: watch for each exercise's step, and keep its card current.
  if (tutorialOn()) {
    tutorialTick(dt, now);
    const ts = document.getElementById('tut-slot'), th = tutorialHtml();
    if (ts && ts.dataset.html !== th) { ts.dataset.html = th; ts.innerHTML = th; }
  }
}

// ---------- pause, replay and the controls card ----------
// The play clock stands still while anything is open over the call (the controls card, the menu,
// the details drawer, the Edges board, the full playbook, a picker at the line, sound, the film
// room, a replay, a pause), after a delay of game until the next call, and on Pro and Legend
// for the first offensive snap of a career (Rookie makes the fitting call for you instead).
export function pclockHeld(g) {
  if (S.busy || introOn() || S.helpOpen || S.menuOpen || S.detailsOpen || S.csScout || S.csAll || S.csMore || S.soundOpen || S.psPick) return true;
  if (L3.paused || L3.replay || FILM.open || L3.pcHold || tutorialOn()) return true;
  return !S.snapped && !twoPlayer() && g.phase === 'play' && g.poss === userSide() && S.difficulty !== 'rookie';
}
// A play lined up and taken back without a snap (a delay of game): the players stay where they
// stand and the call sheet comes back.
export function takeBack() {
  const lp = L3.lp;
  if (!lp || lp.phase !== 'pre') return;
  L3.spots = worldSpots(lp); L3.preview = null; L3.lp = null; L3.rec = null;
  L3.autoSnap = null; L3.snapWant = false; S.psPick = null; S.coachDown = false;
}
function endKey(lp) { return `${lp.end?.how ?? lp.phase}@${(lp.spotX ?? lp.ball.x).toFixed(2)},${lp.ball.y.toFixed(2)}`; }
// A real pause: P, Esc or the menu stop everything on the field (a play lined up or live, the
// walk to the line) and the play clock with it (L3.paused is read by the play clock too). Between
// plays Esc pauses the call sheet; nothing can be called until it is resumed.
function isPaused() {
  if (L3.lp?.phase === 'dead') return false;
  // (Online, the server runs the walk to the line: the menu holds only a live play there, as before.)
  // (The sound panel lies over a phone's whole picture: a play you are in waits behind it too.)
  return L3.paused || S.helpOpen || (S.menuOpen && !!L3.lp && (L3.lp.phase === 'live' || !L3.net)) || (S.soundOpen && L3.lp?.phase === 'live' && !L3.net && !spectating());
}
export function togglePause() {
  if (L3.lp?.phase === 'dead' || !S.game || S.game.final || L3.replay || FILM.open) return;
  L3.paused = !L3.paused;
  clearInput(true);
  syncOverlays();
}
// The page is put away in the middle of a play (a call, another tab): the play waits, and does not run
// on without a thumb on the stick the moment you look at it again.
export function pauseAway() { if (S.screen === 'game' && L3.lp?.phase === 'live' && !L3.net && !spectating() && !isPaused()) togglePause(); }
export function replayReady(r = L3.rec) { return !!(stage && r?.done && !L3.lp && !L3.replay && !FILM.open && r.log.some((e) => e?.snap)); }
// review ({ by, rec, short, last }): the replay is a review of the call (see startReview); it ends
// with the verdict. It runs the last seconds of the reviewed play's recording (a play lined up and
// taken back has its own).
// reel: a highlight (see reelOf): the few seconds round one moment of it. The recording runs on past
// the whistle, through the result; a replay of the whole play stops a moment after the play does.
export function startReplay(review = null, reel = null) {
  const r = review?.rec ?? L3.rec;
  if (!replayReady(r)) return false;
  let i = 0;
  while (i < r.log.length && !r.log[i]?.snap) i++;
  const m = r.log[i++];
  const atSnap = () => {
    let lp;
    if (r.atSnap) lp = structuredClone(r.atSnap);
    else {
      // Walk to the line instantly; the replay starts at the snap.
      lp = createLivePlay(structuredClone(r.g), r.off, r.def, r.opts);
      for (let k = 0; k < i - 1; k++) stepLive(lp, null);
    }
    lp.preview = true; lp.scored = r.scored;
    lp.control = m?.control ? lp[m.control[0]]?.[m.control[1]] ?? null : null;
    snap(lp);
    return lp;
  };
  let lp = null; const clip = {}, whistle = r.endAt ?? r.log.length;
  if (reel) {
    // The clip is run through once beforehand, unseen, so that the camera can stand where nobody
    // gets in its way. What is shown starts from a copy taken on the way. (Running up to there a
    // second time held the picture up for that much longer.)
    const tape = [], ahead = atSnap();
    clip.highlight = true; clip.team = reel.team;
    clip.key = Math.min(r.log.length, i + Math.round(reel.t / DT));
    clip.stop = Math.min(r.log.length, clip.key + Math.round(reel.tail / DT));
    const from = Math.max(i, clip.key - Math.round(reel.lead / DT));
    for (let k = i; k < clip.stop; k++) {
      if (k === from) lp = structuredClone(ahead);
      stepLive(ahead, r.log[k]);
      const b = ahead.ball;
      if (k >= from && (k - from) % 6 === 0) tape.push({ t: (k - clip.key) * DT, at: ahead.players.map((p) => [p.x, p.y]), ball: k < clip.key && ahead.thrown && b.state === 'air' ? [b.x, b.y, b.z ?? 1] : null });
    }
    if (lp) i = from;
    clip.tape = tape;
  }
  lp ??= atSnap();
  if (review?.last) while (whistle - i > review.last / DT) stepLive(lp, r.log[i++]);
  lp.ruledShort = !!review?.short;
  L3.replay = { lp, i, stop: Math.min(r.log.length, whistle + Math.round((review ? 0.3 : 0.8) / DT)), acc: 0, rec: r, review, at: performance.now(), ...clip };
  S.menuOpen = false;
  document.body.classList.add('pb-replay');
  document.body.classList.toggle('pb-review', !!review);
  stage.setPlay(lp);
  // (What happened before the first picture is not heard again.)
  if (reel || review?.last) stage.evSeen = lp.events.length;
  if (reel) stage.setReel({ lp, who: reel.who, tape: clip.tape, face: reel.face });
  stage.setCameraMode('broadcast');
  stage.snapCamera();
  render();
  syncOverlays();
  return true;
}
export function stopReplay() {
  if (!L3.replay) return;
  const review = L3.replay.review, hl = L3.replay.highlight;
  L3.replay = null;
  stage.setReel(null);
  document.body.classList.remove('pb-replay', 'pb-review');
  stage.setCameraMode(S.cam);
  if (review) { finishReview(); return; }
  if (S.game?.final && (hl || !L3.preview?.lp)) L3.resetUntil = performance.now() + 2200;
  if (L3.preview?.lp) stage.setPlay(L3.preview.lp); else showPreview();
  stage.snapCamera();
  render();
  if (hl) autoAdvance();
}

// ---------- replay review ----------
// The sides a person calls for: both in a two-player game, otherwise yours.
const humanSides = () => (twoPlayer() ? [0, 1] : [userSide()]);
// The side that can challenge the last call now (G, or the Challenge button), if there is one: the
// call was close, and it went against them.
const challenger = () => (!!stage && !L3.lp && !L3.replay && !FILM.open && S.game ? humanSides().find((ti) => canChallenge(S.game, L3.review, ti)) : undefined);
export const challengeReady = () => challenger() !== undefined;
export function userChallenge() {
  const ti = challenger();
  if (ti !== undefined) startReview(ti);
  else if (S.game && !L3.lp && !fieldBusy() && !introOn()) flash('No close call to challenge', 'muted');
}
// After the whistle: the booth stops the game for its reviews (null), and an AI coach may challenge a
// call that went against it (his side). undefined when nobody asks for one.
function reviewDue() {
  const g = S.game, rv = L3.review;
  if (!stage || !g || !rv || rv.done || g.playNo !== rv.playNo || g.seed !== rv.pre?.seed) return undefined;
  // (A game does not end on a score the officials missed.)
  if (g.final) return rv.booth && rv.ruling?.wrong ? null : undefined;
  return rv.booth ? null : [0, 1].find((ti) => !humanSides().includes(ti) && aiWantsChallenge(g, rv, ti));
}
// The game ended on a call the booth is about to change: until it has, nobody has won or lost.
export function callPending() { return !!S.game?.final && reviewDue() !== undefined; }
// Whoever leaves the field before that has the verdict at once.
export function settleCall() {
  if (!callPending()) return;
  if (L3.replay?.review) stopReplay();
  else { L3.review.by = null; giveVerdict(); }
}
// Returns true when a review started (it advances the game itself).
function autoReview() {
  const by = reviewDue();
  if (by === undefined) return false;
  startReview(by);
  return true;
}
// How much of the play a review looks at: its last seconds, where the call was made.
const REVIEW_SECS = 3;
// The flag (or the booth's buzzer): the ruling on the field is announced and the end of the play runs
// again at half speed from the broadcast camera. The verdict comes when it ends (or is skipped).
function startReview(by) {
  const g = S.game, rv = L3.review;
  rv.by = by;
  clearTimeout(timers.auto);
  const said = rv.ruling?.said ?? 'the play as called';
  showBanner({ head: by == null ? 'Booth review' : `${g.teams[by].abbr} challenge the call`, text: `The ruling on the field: ${said}`, next: null, who: null, ti: by, note: null, flag: true, moment: null });
  if (!startReplay({ by, rec: rv.rec, short: rv.short, last: REVIEW_SECS })) finishReview();
}
function finishReview() {
  if (S.game && L3.review && !L3.review.done) giveVerdict();
  // (The verdict on a touchdown came while the replay was still up: the field is the game's again.)
  else render();
  stage?.snapCamera();
  autoAdvance();
}
// The verdict: the call stands (or is confirmed), or it is reversed and the play goes on the
// books as it really happened.
function giveVerdict() {
  const g = S.game, rv = L3.review;
  if (!g || !rv || rv.done) return;
  const score = [...g.score], given = sixFor(g, rv.before);
  const out = decideReview(g, rv, rv.by ?? null, (gg, r) => runLivePlay(gg, rv.off, rv.def, r, rv.secs));
  if (out.entry) setReelEntry(rv.rec, out.entry);
  const now = performance.now();
  for (const i of [0, 1]) if (g.score[i] !== score[i]) L3.scoreFlash[i] = now + 2200;
  L3.pclock = 40;
  // The teams walk to the spot the review settled on.
  if (L3.preview?.lp) { L3.spots = worldSpots(L3.preview.lp); L3.preview = null; }
  save();
  render();
  const R = rv.ruling, up = (s) => s[0].toUpperCase() + s.slice(1);
  const verdict = { head: 'The call stands', text: `${up(R?.said ?? 'the ruling on the field')}${rv.by != null ? `. ${g.teams[rv.by].abbr} lose a timeout` : ''}`, next: { down: downText(g), spot: spotText(g) }, who: null, ti: rv.by, note: null, flag: true, moment: null };
  if (out.verdict === 'reversed') {
    // What the play became, under the word that says it changed.
    const B = resultCard(g, out.entry, null, rv.before);
    // (A touchdown gets the band it would have had.)
    showBanner(B?.moment?.word === 'Touchdown' ? { ...B, text: `Call reversed: ${B.text}` }
      : { ...verdict, head: 'Call reversed', text: `${up(R.really)}, not ${R.said}`, next: B?.next ?? verdict.next, who: B?.who ?? null, ti: B?.ti ?? rv.by });
    // (While its replay is still up the ground sees the touchdown in it, see Stage.frame.)
    if (given == null && !L3.replay) lateScore(g, rv.before, out.entry);
    rv.rec.scored = sixFor(g, rv.before) != null;
    broadcastReview(g, rv.before, stage, true);
    boothReview(g, true);
  } else {
    boothReview(g, false);
    showBanner(verdict);
  }
  hideBanner(4500);
}
// Space (Enter for player two, A on a pad) after the whistle: skip the rest of the result beat
// and the walk to the line, and bring the next call up at once. Only a press made a moment after
// the whistle counts, so a juke or dive mashed through the tackle does not skip the result card.
export function skipBeat() {
  const now = performance.now();
  if (!stage || !S.game || S.game.final || L3.replay || FILM.open || now - L3.beatAt < 450) return false;
  if (L3.flow === 'PLAY_RESULT') {
    // (Online: on with the call here, whatever the other coach is still looking at.)
    if (L3.net) { if (!L3.netHold) return false; L3.netHold = now; hideBanner(300); return true; }
    if (L3.lp?.phase === 'dead') {
      if (!L3.committed) return false;
      L3.reel = null;
      endResult();
    } else if (!L3.lp && L3.resultUntil > now) { L3.resultUntil = 1; hideBanner(600); }
    else return false;
    // A review the booth or the other coach started has the field now.
    if (L3.replay) return true;
  } else if (L3.flow !== 'RESET_FORMATION') return false;
  settlePreview();
  return true;
}
// On a touch screen a tap on the picture ends a replay, or skips the rest of the result: a moment
// later than the key does, since a thumb still tapping Dive lands on the picture once its button
// is gone.
function tapOn() {
  if (!TOUCH || L3.paused || S.menuOpen) return false;
  const now = performance.now();
  if (L3.replay) { if (now - L3.replay.at < 600) return false; stopReplay(); return true; }
  return now - L3.beatAt > 900 && skipBeat();
}
// The teams walk the rest of the way to the line in one go.
function settlePreview() {
  if (!L3.preview?.lp) showPreview();
  const pv = L3.preview?.lp;
  if (pv) for (let i = 0; i < 1200 && !pv.set; i++) stepLive(pv, null);
  L3.resetUntil = 0; L3.acc = 0;
  stage?.snapCamera();
  render();
}

// A replay, a review or the film room has the field: the next play waits for it.
export const fieldBusy = () => !!L3.replay || FILM.open;
// The last play was one to see again: a score, a takeaway, a sack, a long gain or a close call.
function worthAgain() {
  const g = S.game;
  for (let i = (g?.log.length ?? 0) - 1; i >= 0 && i > g.log.length - 5; i--) {
    const e = g.log[i];
    if (e.conversion) return false;
    if (e.off || e.kind === 'kick') return !!e.highlight || e.kind === 'score' || !!e.turnover || Math.abs(e.yards ?? 0) >= 12 || !!L3.review?.ruling;
  }
  return false;
}
// Any key, a tap or a pad button moves on from the open or a break to the game.
export function skipIntro() {
  if (!skipCard(stage)) return false;
  clearInput(); render();
  return true;
}
export function closeHelp() { S.helpOpen = false; syncOverlays(); }
export function syncOverlays() {
  const home = document.querySelector('.game.g3d .callsheet .cs-acts') ?? stageWrap;
  if (hudActs && home && hudActs.parentNode !== home) home.appendChild(hudActs);
  const set = (id, show) => { const el = document.getElementById(id); if (el && el.hidden === show) el.hidden = !show; };
  // (The menu and the box score open on top of the pause card, not under it.)
  set('pause-ov', L3.paused && !S.menuOpen && !S.detailsOpen && L3.lp?.phase !== 'dead' && !!S.game && !S.game.final);
  set('replay-badge', (!!L3.replay && !L3.replay.told) || FILM.open);
  const badge = document.getElementById('replay-badge'), skips = TOUCH ? 'Tap to skip' : onPad(0) ? 'A skips' : 'Space skips';
  const bt = FILM.open ? 'Film room' : L3.replay?.review ? 'Under review' : `Replay · ${skips}`;
  if (badge && badge.textContent !== bt) badge.textContent = bt;
  // (Replay is offered after a play worth a second look; Y shows any of them again.)
  // (Not beside the final card: the game's menu has both.)
  const picks = L3.flow === 'PLAY_SELECTION' && !S.game?.final;
  set('replay-btn', replayReady() && picks && worthAgain());
  set('film-btn', filmReady() && !L3.replay && picks);
  const chal = challengeReady() && (L3.flow === 'PLAY_SELECTION' || L3.flow === 'RESET_FORMATION');
  set('chal-btn', chal);
  const cb = chal ? document.querySelector('#chal-btn span') : null, ct = L3.review?.ruling?.kind === 'spot' ? 'Challenge the spot' : 'Challenge: was it a fumble?';
  if (cb && cb.textContent !== ct) cb.textContent = ct;
  const help = document.getElementById('help-ov');
  // A two-player game opens the card with the two-player keys showing.
  if (help && help.hidden === !!S.helpOpen) {
    const more = help.querySelector('.keys-more'); if (more) more.open = twoPlayer();
    // (Online the other coach would be waiting while you practice.)
    help.querySelector('[data-act="tutorial"]').hidden = netGame();
  }
  set('help-ov', !!S.helpOpen);
}

// Developer-only diagnostics, drawn over the field while the debug view is on: the flow
// state, the play clock of the simulation, the ball, the camera, every player's action,
// contact state, assignment and speed, and the play's event timeline.
function debugHud() {
  const el = document.getElementById('dbg-hud');
  if (!el) return;
  L3.dbgN = (L3.dbgN ?? 0) + 1;
  if (L3.dbgN % 6) return;
  const lp = L3.lp ?? L3.preview?.lp;
  const f = (v, n = 1) => (v == null ? '–' : Number(v).toFixed(n));
  const rows = [];
  rows.push(`<b>${L3.flow ?? ''}</b> · sim ${lp ? `${lp.phase} t=${f(lp.t, 2)}` : '—'} · camera ${stage.rig.shot ?? stage.rig.mode} pos ${f(stage.rig.pos.x)},${f(stage.rig.pos.y)},${f(stage.rig.pos.z)} → ${f(stage.rig.look.x)},${f(stage.rig.look.z)}`);
  if (lp) {
    const b = lp.ball;
    rows.push(`<b>${lp.possession ?? ''}</b> · ball ${b.state}${b.holder ? ` (${b.holder.slot})` : ''} at ${f(b.x)}, ${f(b.y)}, h ${f(b.z, 2)}${lp.thrown ? ` · thrown to ${lp.thrown.target?.slot ?? 'away'} T=${f(lp.thrown.T, 2)}s` : ''}${lp.tackle ? ` · tackle ${lp.tackle.q.slot}→${lp.tackle.c.slot} fp ${f(lp.tackle.fp)}` : ''}`);
    const tgt = (p) => p.eng ? `eng ${p.eng.slot}` : p.aim ? `→${p.aim.slot ?? ''}` : p.man ? `man ${p.man.slot}` : p.zone ? `zone ${f(p.zone.x, 0)},${f(p.zone.y, 0)}` : p.route ? `route ${p.routeName ?? ''} ${p.wp}/${p.route.length}` : '';
    const tbl = lp.players.map((p) => `<tr class="${p.side}"><td>${p.slot}</td><td>${p.act}</td><td>${p.contact ?? ''}</td><td>${p.role}</td><td>${f(Math.hypot(p.vx, p.vy))}</td><td>${tgt(p)}</td></tr>`).join('');
    rows.push(`<table>${tbl}</table>`);
    const ev = lp.events.slice(-10).map((e) => `<li>${f(e.t, 2)} ${e.kind} ${e.who?.slot ?? ''}${e.other ? `→${e.other.slot}` : ''} ${e.text ? `<span>${esc(e.text)}</span>` : ''}</li>`).join('');
    rows.push(`<ol>${ev}</ol>`);
  }
  el.innerHTML = rows.map((r) => (r.startsWith('<') ? r : `<p>${r}</p>`)).join('');
}

// The mode was changed with a play lined up: it changes hands as it stands, with your call and whatever you
// changed at the line, so nobody has to call it again. The computer starts it and plays it out, or it is
// yours again. (Online everybody plays his own side.)
export function handLine(k) {
  const lp = L3.lp, own = k === 'play';
  if (L3.net || lp?.phase !== 'pre' || lp.p2 || lp.user == null) return;
  S.psPick = null; S.coachDown = k === 'auto' || k === 'watch';
  if (lp.handsOff !== own) return;
  lp.handsOff = lp.autoQB = !own;
  lp.control = !own ? null : lp.kick ? (lp.user === lp.d && lp.kick.returner) || null : lp.user === lp.o ? lp.off.QB : lp.def.MLB ?? lp.players.find((p) => p.side === 'def');
  Object.assign(L3.rec.opts, { watch: !own, autoQB: !own });
  L3.autoSnap = !own ? 1.6 : lp.user === lp.o ? null : theirCount(L3.off);
  stage?.drawArt?.();
}
// Back to the call sheet from a lined-up play; the players stay where they are. (Not online, where both
// calls are in, and not from a play that was never yours to call: the other team's kick.)
export const canRecall = () => !L3.net && L3.lp?.phase === 'pre' && !S.coachDown && (!L3.rec?.opts.aiSide || needsUser(S.game));
export function recall() {
  if (!canRecall()) return;
  S.psPick = null; L3.paused = false;
  L3.spots = worldSpots(L3.lp); L3.preview = null; L3.lp = null;
  // (A play you called while watching: the call is still yours.)
  if (spectating()) S.takeOver = true;
  render();
  autoAdvance();
}

export function cycleCamera() {
  const i = CAMERA_MODES.findIndex(([k]) => k === S.cam);
  setCamera(CAMERA_MODES[(i + 1) % CAMERA_MODES.length][0]);
  flash(CAMERA_MODES.find(([k]) => k === S.cam)[1], 'muted');
}
export function setDebug(on) {
  S.debug = on;
  if (stage) stage.debug = on;
  if (!on) { const el = document.getElementById('dbg-hud'); if (el) el.innerHTML = ''; }
  render();
}
// The game details (play-by-play, box score, drives, lineup) as a drawer over the field.
export function toggleDetails(open = !S.detailsOpen) {
  S.detailsOpen = open;
  if (open) S.menuOpen = false;
  render();
}
export function setCamera(k) { S.cam = k; stage?.setCameraMode(k); savePrefs(); if (S.menuOpen) render(); }

export function onKey(e, down) {
  // A release always counts, whatever is on screen: a key let go between plays (the dive held
  // through the whistle) would otherwise stay "held" and its next press would never register.
  if (!down) { L3.keys.delete(e.code); L3.p2in.keys.delete(P2_KEYS[e.code] ?? e.code); }
  if (S.screen !== 'game' || !stage || !S.game) return;
  // (A slider just dragged, the volume say, keeps only the keys that move it: the next Space snaps. And a box
  // just ticked keeps the ones that tick it: the next Escape closes the menu it stands in.)
  const code = e.code, field = e.target.closest?.('input, select, textarea');
  if (field && ({ range: /^(Arrow|Home|End|Page|Tab)/, checkbox: /^(Space|Enter|NumpadEnter|Tab)$/ }[field.type] ?? /^/).test(code)) return;
  if (down) (twoPlayer() && P2_KEYS[code] ? L3.p2in : L3).keyAt = performance.now();
  // Space and Enter belong to the game while a play is lined up or live, or a result can be
  // skipped, even when a button (the sound control, a menu link) still has focus: the button is
  // let go of and the key snaps, jukes or skips instead of clicking it. The menu and the final
  // score keep their buttons.
  const btn = e.target.closest?.('button, a, summary');
  const gameKey = code === 'Space' || code === 'Enter' || code === 'NumpadEnter';
  const take = !!btn && gameKey && !L3.paused && !S.menuOpen && !S.detailsOpen && !S.helpOpen && !S.game.final
    && (!!L3.lp || (code === 'Space' && (L3.flow === 'PLAY_RESULT' || L3.flow === 'RESET_FORMATION')));
  if (take) { btn.blur(); e.preventDefault(); }
  const free = !btn || take;
  if (down && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (!/^(Shift|Tab|Caps|F\d)/.test(code) && skipIntro()) { e.preventDefault(); return; }
    if (S.helpOpen) {
      if (code === 'Escape' || code === 'Enter' || code === 'Space' || code === 'Slash') { e.preventDefault(); closeHelp(); }
      return;
    }
    // (A box that has the keys gives them up: Space closes the card, and ticks nothing behind it.)
    if (code === 'Slash') { e.preventDefault(); field?.blur(); S.helpOpen = true; syncOverlays(); return; }
    if (code === 'Escape' && S.psPick) { e.preventDefault(); S.psPick = null; render(); return; }
    if (L3.lp?.phase === 'pre' && !S.coachDown && L3.lp.user != null && !L3.lp.kick && presnapKey(code)) { e.preventDefault(); return; }
    // (No key works the call sheet while the menu, the box score or the pause card covers it.)
    const covered = L3.paused || S.menuOpen || S.detailsOpen;
    if (code === 'KeyI' && !L3.lp && !covered) { e.preventDefault(); S.csScout = !S.csScout; S.csFold = false; render(); return; }
    if (FILM.open) { filmKey(e); return; }
    if (L3.replay && (code === 'Escape' || code === 'KeyY' || code === 'Space')) { e.preventDefault(); stopReplay(); return; }
    if (gameKey && free && !L3.paused && skipBeat()) { e.preventDefault(); return; }
    // The final whistle: Enter plays another quick game, or goes back to the season.
    if ((code === 'Enter' || code === 'NumpadEnter') && S.game.final && free) {
      const go = document.querySelector('.ov-final .btn.primary');
      if (go) { e.preventDefault(); go.click(); return; }
    }
    // (These three stand in the game menu with their keys, so they work from there too.)
    if (/^Key[JGY]$/.test(code) && (L3.paused || S.detailsOpen)) { e.preventDefault(); return; }
    if (code === 'KeyJ' && filmReady() && !L3.replay) { e.preventDefault(); openFilm(); return; }
    if (code === 'KeyG' && !L3.lp && !L3.replay) { e.preventDefault(); userChallenge(); return; }
    if (code === 'KeyY') { e.preventDefault(); startReplay(); return; }
    // P pauses a play on the field; between plays it falls through to the call sheet (Punt).
    if (code === 'KeyP' && (L3.paused || (L3.lp && L3.lp.phase !== 'dead'))) { e.preventDefault(); togglePause(); return; }
    if (code === 'KeyO' && spectating()) { e.preventDefault(); toggleTakeOver(); return; }
    if (code === 'KeyC') { e.preventDefault(); cycleCamera(); return; }
    if (code === 'KeyM') { e.preventDefault(); S.menuOpen = !S.menuOpen; if (S.menuOpen) S.detailsOpen = false; render(); return; }
    if (code === 'KeyL' && !L3.lp) { e.preventDefault(); toggleDetails(); return; }
    if (code === 'Backquote') { e.preventDefault(); setDebug(!S.debug); return; }
    if (code === 'KeyH' && !L3.lp && !covered) { e.preventDefault(); S.csFold = !S.csFold; savePrefs(); render(); return; }
    // Only while the call sheet is up: a T mashed to throw the ball away as the whistle blows
    // must not burn a timeout.
    if (code === 'KeyT' && !L3.lp && !L3.replay) { e.preventDefault(); if (L3.flow === 'PLAY_SELECTION' && !covered) userTimeout(true); return; }
    if (code === 'KeyX' && !L3.lp && !covered) { e.preventDefault(); csEvery(); return; }
    if (code === 'KeyB' && !L3.lp && !covered) { e.preventDefault(); S.runFlip = !S.runFlip; render(); return; }
    if (code === 'Escape') {
      if (S.menuOpen || S.detailsOpen) { S.menuOpen = false; S.detailsOpen = false; render(); return; }
      if (L3.paused || L3.lp?.phase === 'live') { e.preventDefault(); togglePause(); return; }
      // (Under the result card there is nothing left to stop: the game menu, which holds the play clock.)
      if (L3.lp?.phase === 'dead' && !S.game.final) { e.preventDefault(); S.menuOpen = true; render(); return; }
      if (L3.lp?.phase === 'pre' && !S.coachDown) { recall(); return; }
      // Between plays: back to the categories from a category's cards, else pause the call
      // sheet (and its play clock).
      if (!L3.lp && !L3.replay && L3.flow === 'PLAY_SELECTION' && !L3.paused && csBack()) { e.preventDefault(); return; }
      if (!L3.lp && !L3.replay && ['PLAY_SELECTION', 'RESET_FORMATION'].includes(L3.flow)) { e.preventDefault(); togglePause(); return; }
    }
  }
  // Call keys on the play sheet, only while no play is lined up or live.
  if (!L3.lp && !L3.replay && !FILM.open && !L3.paused && !S.menuOpen && !S.detailsOpen && down && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const g = S.game;
    if (!g.final && needsUser(g) && !S.busy) {
      // A category on the first step, a card on the second, a kick on any (see csKey).
      const hit = csKey(g, code);
      if (hit?.call) { e.preventDefault(); doCall(hit.call); return; }
      if (hit?.tab) { e.preventDefault(); csOpen(hit.tab); return; }
      if (hit?.book) { e.preventDefault(); csBook(true); return; }
      // Esc or Backspace on a category's cards: back to the categories.
      if ((code === 'Backspace' || code === 'Escape') && csBack()) { e.preventDefault(); return; }
      // Enter calls the play that fits the down; R calls your last call again.
      // (One player only: in a two-player game these keys belong to the players' moves.)
      if ((code === 'Enter' || code === 'NumpadEnter') && !twoPlayer() && free) {
        const q = quickCalls(g);
        if (q.fit) { e.preventDefault(); doCall(q.fit); return; }
      }
      if (code === 'KeyR' && !twoPlayer()) {
        const q = quickCalls(g);
        if (q.again) { e.preventDefault(); doCall(q.again); return; }
      }
      // K takes a knee when the shortcut is up (backed up, or late in a half).
      if (code === 'KeyK' && clockShortcuts(g).some((c) => c.call === 'kneel')) { e.preventDefault(); doCall('kneel'); return; }
      if (code === 'ArrowLeft' || code === 'ArrowRight') { e.preventDefault(); csMove(code === 'ArrowLeft' ? -1 : 1); return; }
      if (code === 'KeyZ') { e.preventDefault(); cycleForm(g.poss === userSide()); return; }
    }
  }
  const two = twoPlayer();
  const game = FIELD_KEYS.has(code) || (two && !!P2_KEYS[code]);
  if (!game) return;
  // (Paused, or with the menu open: Tab, Space and the arrows work the panel's own buttons.)
  if (isPaused() || S.menuOpen || S.detailsOpen) { if (code !== 'Tab' && !e.target.closest?.('.gpanel, .ov-pause, .sndwrap')) e.preventDefault(); return; }
  if (!L3.lp) { if (code === 'Space' && down && (e.target === document.body || take)) e.preventDefault(); return; }
  e.preventDefault();
  // Two players: player two's keys go to their own input as player one's codes; the throw keys
  // belong to whoever has the ball.
  let src = L3, v = code;
  if (two && P2_KEYS[code]) { src = L3.p2in; v = P2_KEYS[code]; }
  else if (two && (/^Digit[1-5]$/.test(code) || code === 'KeyT')) src = inputFor(L3.lp.o);
  if (down) { if (!src.keys.has(v) || !e.repeat) src.edges.add(v); src.keys.add(v); }
  // Shift held as a number goes down: a lob (remembered, in case Shift is let go first).
  if (down && v.startsWith('Digit') && e.shiftKey) src.lob = v;
}
// The keys the field reads during a play (the registry's on-field bindings).
const FIELD_KEYS = new Set(['move', 'sprint', 'action', 'truck', 'spin', 'switch', 'throw', 'away', 'fair'].flatMap((id) => BIND[id].codes));
// Player two's keys in a two-player game, as the player-one codes the input reader knows.
const P2_KEYS = { ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD', Enter: 'Space', NumpadEnter: 'Space', ShiftRight: 'ShiftLeft',
  Period: 'KeyQ', KeyL: 'KeyE', KeyK: 'KeyR' };

// A gamepad button or stick for one player, as the key code it stands for (see screens/pad.js).
export function padKey(src, v, down) {
  if (!down) { src.keys.delete(v); return; }
  if (!L3.lp || isPaused()) return;
  src.edges.add(v); src.keys.add(v);
}

// Click-to-switch on defense: before the snap or during the play, the defender you click on is
// the one you control (not on a kick, not in a two-player game, not while coaching).
function clickSwitch(x, y) {
  const lp = L3.lp;
  if (!lp || !stage || lp.preview || lp.phase === 'dead' || lp.p2 || isPaused() || !lp.control) return false;
  // On defense, or on the kicking team once the ball is away (covering the kick).
  const side = lp.kick ? (lp.user === lp.o && lp.phase === 'live' ? 'off' : null) : lp.user === lp.d ? 'def' : null;
  if (!side) return false;
  if (lp.carrierSet && lp.carrier?.ti === lp.user) return false;
  const p = stage.playerAt(x, y, (q) => q.ti === lp.user && q.side === side && !q.downed);
  if (!p || p === lp.control) return false;
  clearInput();
  // (During the play it goes in with the rest of the input, so that a replay and the server know.)
  if (lp.phase === 'live') { L3.take = `${p.side}:${p.slot}`; return true; }
  lp.control = p; lp.manual = false;
  holdCount();
  render();
  return true;
}

// The stick is at full pace 40 pixels from where the thumb came down, and at a sprint from the rim on,
// so the thumb that steers is the one that sprints. A thumb that wanders off farther takes the middle
// along: turning back answers at once.
const REACH = 40, RIM = 1.3, DRAG = 1.7;
function bindTouch(root) {
  const stick = root.querySelector('#stick'), knob = stick.firstElementChild;
  let origin = null;
  // What each finger is holding, to let go of. The pad leaves the page when the play ends or a panel
  // opens, with a thumb still on it: that thumb comes up somewhere else.
  const held = new Map(), down = new Map();
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (e) => { held.get(e.pointerId)?.(); held.delete(e.pointerId); down.delete(e.pointerId); }, true);
  const grab = (id, x, y) => { origin = { x, y, id }; held.set(id, end); try { stick.setPointerCapture(id); } catch { /* not an active pointer */ } };
  stick.addEventListener('pointerdown', (e) => grab(e.pointerId, e.clientX, e.clientY));
  // A thumb that already rests where the stick comes up steers from there as soon as it is there.
  window.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') down.set(e.pointerId, { x: e.clientX, y: e.clientY }); }, true);
  window.addEventListener('pointermove', (e) => { const d = down.get(e.pointerId); if (d) { d.x = e.clientX; d.y = e.clientY; } }, true);
  restingThumb = () => {
    if (origin || !down.size) return;
    const b = stick.getBoundingClientRect(), near = 26;
    for (const [id, d] of down) if (!held.has(id) && b.width && d.x > b.left - near && d.x < b.right + near && d.y > b.top - near && d.y < b.bottom + near) { grab(id, d.x, d.y); return; }
  };
  stick.addEventListener('pointermove', (e) => {
    if (!origin || e.pointerId !== origin.id) return;
    const dx = (e.clientX - origin.x) / REACH, dy = (e.clientY - origin.y) / REACH, m = Math.hypot(dx, dy), full = Math.max(1, m), k = Math.min(1, RIM / (m || 1)) * 24;
    if (m > DRAG) { origin.x += dx * REACH * (1 - DRAG / m); origin.y += dy * REACH * (1 - DRAG / m); }
    L3.stick = { up: -dy / full, right: dx / full, sprint: m > (L3.stick?.sprint ? RIM - 0.15 : RIM) };
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  });
  const end = () => { origin = null; L3.stick = null; knob.style.transform = ''; };
  stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
  // Each button is held like its key: a receiver's number tapped is a touch pass and held is a
  // bullet. Lob arms the next number as a lob.
  // The pad changes under the thumb: the numbers come up where Snap was, Dive where Start was, and Snap
  // where a card of the call sheet was. A second tap in the place of the first was meant for what stood
  // there before, and does nothing.
  const touchPad = root.querySelector('#touch');
  let tap = { t: -Infinity };
  window.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && !e.target.closest?.('[data-key]')) tap = { t: performance.now(), x: e.clientX, y: e.clientY, mode: touchPad.dataset.mode, card: true }; }, true);
  root.querySelectorAll('[data-key]').forEach((b) => {
    const key = b.dataset.key;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (isPaused()) return;
      const t = performance.now(), mode = touchPad.dataset.mode, x = e.clientX, y = e.clientY;
      // (Only for that moment: somebody who goes on tapping means what stands there now.)
      if (t - tap.t < (tap.card ? 750 : 500) && mode !== tap.mode && Math.hypot(x - tap.x, y - tap.y) < 70) return;
      tap = { t, x, y, mode, card: false };
      try { b.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
      if (key.startsWith('Digit') && touchPad.classList.contains('lob')) { L3.lob = key; touchPad.classList.remove('lob'); }
      L3.edges.add(key); L3.keys.add(key); held.set(e.pointerId, up);
    });
    const up = () => L3.keys.delete(key);
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  });
  // The browser makes clicks of one finger's taps only. With a thumb still resting where the stick was,
  // the other one's tap on a card, on Menu or on Resume did nothing: it is clicked here. (Should a phone
  // send its own click after all, that one is dropped.)
  const others = new Map();
  window.addEventListener('pointerdown', (e) => {
    const b = e.pointerType === 'touch' && !e.isPrimary ? e.target.closest?.('[data-act]') : null;
    if (b) others.set(e.pointerId, { b, t: performance.now() });
  }, true);
  window.addEventListener('pointercancel', (e) => others.delete(e.pointerId), true);
  window.addEventListener('pointerup', (e) => {
    const { b, t } = others.get(e.pointerId) ?? {}, x = e.clientX, y = e.clientY;
    others.delete(e.pointerId);
    if (!b?.isConnected || performance.now() - t > 700 || !b.contains(document.elementFromPoint(x, y))) return;
    b.click();
    const twin = (c) => { if (c.isTrusted && Math.hypot(c.clientX - x, c.clientY - y) < 40) { c.preventDefault(); c.stopPropagation(); } };
    window.addEventListener('click', twin, true);
    setTimeout(() => window.removeEventListener('click', twin, true), 400);
  }, true);
  // The call sheet comes up by itself, under a thumb that may be tapping the field at that very moment:
  // a card nobody can have read yet is not called. Nor does the second tap of a double one on a card
  // press what comes up in its place, with the phone held sideways: the strip of the play lined up.
  if (TOUCH) window.addEventListener('click', (e) => {
    const now = performance.now(), t = e.target;
    if ((now - L3.sheetAt < 300 && t.closest?.('.callsheet [data-act="call"]')) || (now - L3.linedAt < 450 && t.closest?.('.lined3 [data-act]'))) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  root.querySelectorAll('[data-touch]').forEach((b) => b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const act = b.dataset.touch;
    if (act === 'lob') touchPad.classList.toggle('lob');
    if (act === 'pause') togglePause();
    if (act === 'camera') cycleCamera();
  }));
}

let restingThumb = null;
// The touch pad, kept to what this moment can use: its mode, whose moves it offers, what its big
// button does, and how open each receiver is on his number.
const MAIN = { preOff: 'Snap', preOffRun: 'Snap', preOff2p: 'Snap', picker: 'Snap', preDef: 'Start', preKick: 'Kick', preKickoff: 'Kick', preReturn: 'Ready', preCoach: 'Snap', lining: 'Snap', air: 'Jump', defense: 'Dive', coverKick: 'Dive' };
function touchFrame(lp) {
  const pad = document.getElementById('touch');
  if (!pad) return;
  const mode = touchMode(lp), ctx = lp ? controlContext(lp) : null;
  if (pad.dataset.mode !== mode) {
    pad.dataset.mode = mode; L3.padSize = null;
    if (mode === 'run' || mode === 'pass') restingThumb?.();
    if (mode !== 'pass') pad.classList.remove('lob');
    // The numbers stand as the men do as the ball is snapped, from left to right, and stay so for the play.
    else {
      const across = stage.toPlayFrame(0, 1).my, at = RECEIVERS.map((k) => (lp.off[k]?.y ?? 0) * across);
      pad.querySelectorAll('.t-num').forEach((b, i) => { b.style.order = at.filter((y) => y < at[i]).length; });
    }
  }
  // (Under a kick, or with nobody to juke, there is only the stick: 'move'.)
  const role = /^carrier/.test(ctx ?? '') ? 'carrier' : ctx === 'defense' || ctx === 'coverKick' ? 'defense' : ctx === 'returner' ? 'returner' : ctx === 'kickReturner' || ctx === 'blocker' ? 'move' : '';
  if (pad.dataset.role !== role) pad.dataset.role = role;
  // (The kick caught in his own end zone: the same button downs it.)
  const knee = role === 'carrier' && returnPrompt(lp)?.stage === 'endzone', ret = pad.querySelector('.t-ret'), say = knee ? 'Kneel' : 'Fair catch';
  pad.classList.toggle('knee', knee); if (ret.textContent !== say) ret.textContent = say;
  // (A quarterback who runs can also slide, which ends the play without a hit.)
  pad.classList.toggle('qb', ctx === 'carrierQB');
  // (Pressed while they are still walking up: it goes as soon as they stand.)
  const going = L3.snapWant && lp?.phase === 'pre' && !lp.set;
  const main = pad.querySelector('.t-main'), word = going ? 'Hurry!' : MAIN[ctx] ?? (lp?.phase !== 'pre' ? 'Juke' : !lp.kick ? 'Start' : lp.user === lp.o ? 'Kick' : 'Ready');
  if (main.textContent !== word) main.textContent = word;
  // The rim of the stick is gold at a sprint, as much of it as he has left of his burst.
  const stick = pad.querySelector('#stick');
  stick.classList.toggle('sprint', !!L3.stick?.sprint); setVar(stick, '--left', (lp?.control?.burst ?? 1).toFixed(2));
  // Whatever lies across the middle of the bottom (the receivers' numbers): the lens keeps your man
  // above it. The stick and the buttons in the corners leave the middle free, except on defense on an
  // upright screen, where the man you guard the middle with would stand on the stick.
  const wide = pad.clientWidth, guard = role === 'defense' && document.getElementById('stage-slot').clientHeight > wide, size = `${mode} ${guard} ${wide} ${pad.clientHeight}`;
  if (L3.padSize !== size) {
    L3.padSize = size;
    const box = pad.getBoundingClientRect(), row = guard ? stick.getBoundingClientRect() : mode === 'pass' ? pad.querySelector('.t-nums')?.getBoundingClientRect() : null;
    const over = row?.width && (guard || (row.left - box.left < wide * 0.45 && row.right - box.left > wide * 0.55));
    stage?.setFloor(over ? document.getElementById('stage-slot').getBoundingClientRect().bottom - row.top : 0);
  }
  if (mode === 'pass') pad.querySelectorAll('.t-num').forEach((b, i) => {
    const r = lp.off[RECEIVERS[i]], st = r?.role === 'route' ? (shownOpen(r) ?? 'wait').toLowerCase() : 'none', name = r ? nm(r.id) : '';
    if (b.dataset.open !== st) b.dataset.open = st;
    if (b.lastChild.textContent !== name) b.lastChild.textContent = name;
  });
}
// What the touch pad shows: nothing between plays, only Pause while you watch the AI run your
// call, the throw buttons from the snap until the ball is away or the quarterback runs, the ball
// carrier's and defender's moves otherwise.
function touchMode(lp) {
  if (!lp || lp.phase === 'dead' || theirSnap(lp)) return 'idle';
  const c = lp.control;
  // (A play lined up that is yours to snap, called just before switching to Watch, keeps its button.)
  if ((spectating() && (lp.phase !== 'pre' || L3.autoSnap != null)) || (lp.phase === 'live' && !c)) return 'watch';
  // (In the first drill of practice he throws by himself: numbers to press would say otherwise.)
  if (lp.phase !== 'pre' && c && c === lp.off.QB && lp.kind === 'pass' && !lp.kick && !lp.thrown && !lp.windup && lp.qbState !== 'run') return lp.autoQB ? 'watch' : 'pass';
  return lp.phase === 'pre' ? 'pre' : 'run';
}
