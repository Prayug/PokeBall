// The live 3D game: the stage, the play flow state machine, the frame loop, keyboard and touch
// input, the result banner, pause, replay, the controls card and the debug HUD.
import { BIND, chips, chipsText, controlsCardHtml, keyFor } from '../controls.js';
import { tutorialHtml, tutorialKeys, tutorialOn, tutorialTick } from './tutorial.js';
import { DEF_PLAYS, OFF_PLAYS, clockText, downText, nm, runLivePlay, spotText } from '../engine.js';
import { DT, createLivePlay, hurry, playSeconds, playState, returnPrompt, snap, step as stepLive, swapPads, worldSpots } from '../live.js';
import { switchCycle, switchToward } from '../live/switching.js';
import { measureVersion } from '../body.js';
import { RATES } from '../penalties.js';
import { Stage, webglAvailable } from '../field3d.js';
import { CAMERA_MODES } from '../camera3d.js';
import { render } from '../app.js';
import { S, netGame, reduceMotion, save, savePrefs, timers } from '../state.js';
import { P, esc, sprite } from '../ui.js';
import { sfx } from '../audio.js';
import { POWER_OF, powerLine } from '../powers.js';
import { autoAdvance, doCall, needsUser, playClockOut, setMode, spectating, toggleTakeOver, twoPlayer, userSide, userTimeout } from './game.js';
import { clockShortcuts, csBack, csBook, csKey, csMove, csOpen, csTabs, cycleForm, psOptions, quickCalls } from './callsheet.js';
import { SHADES, audibles, cycleShade, flipRun, hotRoute, setDisguise, startMotion } from '../live/presnap.js';
import { REVIEW, aiWantsChallenge, applyDeltas, boothReviews, canChallenge, decideReview, fieldRuling } from '../review.js';
import { FILM, addToReel, clearReel, closeFilm, filmFrame, filmKey, filmReady, openFilm, setReelEntry } from './film.js';
import { clipFromJson } from '../film.js';
import { onNet, send as netSend } from '../net.js';
import { boothAfter } from '../broadcast.js';
import { boothAfter as callAfter, boothFlow, boothHush, boothLive, boothReset, boothReview, captionHtml } from './booth.js';
import { afterPlay as broadcastAfter, afterReview as broadcastReview, layersHtml, onCall as broadcastCall, onFlow as broadcastFlow, resetBroadcast } from './broadcast.js';

// The controls card: the basics a first game needs, and every binding behind More, all from
// the control registry (controls.js), with the tutorial one click away.
function keysHelp() {
  const basic = [['pick', 'Pick a category, then a play'], ['fits', 'Call the play that fits'], ['action', 'Snap, juke, dive to tackle'], ['move', 'Move your player'],
    ['sprint', 'Sprint'], ['throw', 'Throw to that receiver'], ['change', 'Change the play at the line'], ['help', 'This card']];
  return `<div class="keygrid keys8">${basic.map(([id, t]) => `<span><kbd>${esc(keyFor(id))}</kbd> ${esc(t)}</span>`).join('')}</div>
  <p class="small muted">Leave the keys alone and your player runs on autopilot. The strip at the bottom of the screen always shows the keys that work right now.</p>
  <details class="keys-more"><summary>All controls</summary>${controlsCardHtml({ twoPlayer: true })}</details>
  <div class="actions help-acts"><button class="btn" data-act="tutorial">Practice the controls</button></div>`;
}

// ---------- the live 3D game ----------
export const L3 = { lp: null, off: null, def: null, acc: 0, last: 0, deadT: 0, autoSnap: null, keys: new Set(), edges: new Set(), ev: 0, raf: 0, flashT: 0,
  preview: null, spots: null, pclock: 40, pcKey: null, before: null, state: null, flow: null, flowAt: 0, trace: [], resultUntil: 0, resetUntil: 0,
  tickerUntil: 0, scoreFlash: [0, 0], committed: null, hold: 0, banner: null,
  // Player two's keys in a two-player game (the same shape as player one's fields above), and
  // each player's gamepad stick.
  p2in: { keys: new Set(), edges: new Set(), hold: null, lob: null, stick: null, padStick: null }, padStick: null, padAt: 0 };

// Player one is the home team (side 0) in a two-player game; player two the away team.
export function inputFor(ti) { return twoPlayer() && ti === 1 ? L3.p2in : L3; }
export function clearInput(keys = false) {
  for (const src of [L3, L3.p2in]) { src.edges.clear(); src.flick = null; if (keys) src.keys.clear(); }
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
  stage.debug = S.debug; stage.showNames = S.names; stage.showPips = !!S.pips;
  if (S.quality !== 'auto') stage.setQuality(S.quality);
  stageWrap = document.createElement('div');
  stageWrap.className = 'stagewrap';
  stageWrap.innerHTML = `<div class="hud"><div class="hud-call" id="hud-call"></div><div class="hud-flash" id="hud-flash"></div><div class="hud-tip" id="hud-tip"></div></div>
    <div class="lower3" id="lower3" aria-live="polite"></div>${captionHtml()}
    <div class="throwchart" id="throwchart" hidden></div>
    <div class="kickprompt" id="kickprompt" hidden></div>
    ${layersHtml()}
    <div class="ov-badge" id="replay-badge" hidden>Replay</div>
    <div class="hud-acts"><button class="hud-replay" id="chal-btn" data-act="challenge" hidden>Challenge <kbd>G</kbd></button>
      <button class="hud-replay" id="film-btn" data-act="film" hidden>Film room <kbd>J</kbd></button>
      <button class="hud-replay" id="replay-btn" data-act="replay" hidden>Replay <kbd>Y</kbd></button></div>
    <div class="ov-pause" id="pause-ov" hidden><div><b>Paused</b><span>Press <kbd>P</kbd> or <kbd>Esc</kbd> to resume</span><button class="btn" data-act="resume">Resume</button></div></div>
    <div class="ov-help" id="help-ov" hidden><div class="card"><h3>Controls</h3>${keysHelp()}<button class="btn primary" data-act="helpok">Got it</button></div></div>
    <div class="dbg-hud" id="dbg-hud"></div>
    <div class="touch" id="touch" data-mode="idle" aria-hidden="true"><div class="tleft"><button data-key="ShiftLeft" class="t-sprint">Sprint</button><div class="stick" id="stick"><span></span></div></div>
      <div class="tbtns"><span class="trow t-pass"><button data-touch="lob" class="t-lob">Lob</button><button data-key="KeyT">Away</button></span>
      <span class="trow t-pass">${[1, 2, 3, 4, 5].map((n) => `<button data-key="Digit${n}">${n}</button>`).join('')}</span>
      <span class="trow t-run"><button data-key="KeyE">Truck</button><button data-key="KeyR">Spin</button><button data-key="KeyQ">Switch</button></span>
      <button data-key="Space" class="t-main">Snap / Juke / Dive</button></div></div>
    <div class="touch-top" id="touch-top" aria-hidden="true"><button data-touch="pause" class="t-live">Pause</button><button data-touch="camera">Camera</button></div>`;
  stageWrap.prepend(stage.el);
  // Click (or tap) one of your defenders on the field to take him over, like Q does.
  stage.el.addEventListener('pointerdown', (e) => { if (e.button === 0 && clickSwitch(e.clientX, e.clientY)) e.preventDefault(); });
  hudActs = stageWrap.querySelector('.hud-acts');
  bindTouch(stageWrap);
  if (!L3.raf) L3.raf = requestAnimationFrame(loop);
}

export function mountStage() {
  const slot = document.getElementById('stage-slot');
  if (!slot || !stageWrap) return;
  slot.prepend(stageWrap);
  fitStage();
  syncOverlays();
  stage.resize();
  // A re-render during the replay (or in the film room) keeps showing it, not the next play lining up.
  if (FILM.open && FILM.lp) stage.setPlay(FILM.lp);
  else if (L3.replay) stage.setPlay(L3.replay.lp);
  else if (L3.net && L3.lp) stage.setPlay(L3.lp);
  else if (!L3.lp) showPreview();
}

// The 3D game fills the viewport under the sticky top bar.
export function fitStage() {
  const top = document.querySelector('.top')?.offsetHeight ?? 0;
  document.documentElement.style.setProperty('--top-h', `${top}px`);
  fitDock();
}

// Keep the line of scrimmage clear of the call sheet: the view shifts up by part of it.
function fitDock() {
  const sheet = FILM.open ? FILM.el : document.querySelector('.game.g3d .callsheet:not(.folded)');
  stage?.setInset(sheet ? sheet.offsetHeight + 10 : 0);
  // The result card sits just above the call sheet rather than on top of its plays.
  stageWrap?.style.setProperty('--dock', `${sheet && !FILM.open ? sheet.offsetHeight + 10 : 0}px`);
  // The menu or the game details drawer covers the right of the field: the picture slides left
  // to center in what is left (on a narrow screen the drawer covers it all, so it stays put).
  const side = document.querySelector('.game.g3d .gmenu, .game.g3d .gdrawer');
  const w = stageWrap?.clientWidth ?? 0;
  stage?.setSideInset?.(side && side.offsetWidth < w * 0.6 ? side.offsetWidth + 12 : 0);
  fitCaption();
}
// The commentary caption (and the details drawer) hang under the scorebug, however many rows
// the bug has wrapped to.
function fitCaption() {
  const bug = document.getElementById('bcast'), slot = document.getElementById('stage-slot');
  if (!bug || !slot) return;
  const y = `${bug.offsetTop + bug.offsetHeight + 6}px`;
  if (slot.style.getPropertyValue('--bug-b') !== y) slot.style.setProperty('--bug-b', y);
}

// Between plays, both teams get up and jog from where the last play ended to the new spot.
function showPreview() {
  const g = S.game;
  if (!g || !stage) return;
  const us = userSide();
  const key = `${g.playNo}:${g.poss}:${g.spot}:${g.final}`;
  if (L3.preview?.key === key && L3.preview.g === g) { stage.setPlay(L3.preview.lp); return; }
  const saved = g.rng;
  const first = !L3.preview && !L3.spots;
  // A kickoff or a try lines up as one between plays, so the camera and the walk up show the
  // kick, not a scrimmage formation that is never played.
  const call = g.phase === 'kickoff' ? 'kick_deep' : g.phase === 'pat' ? 'xp' : g.poss === us ? 'slant' : 'inside_run';
  const lp = createLivePlay(g, call, 'base', { userSide: us, from: L3.spots ?? undefined });
  g.rng = saved;
  lp.control = null; lp.preview = true;
  L3.preview = { key, lp, g, mv: measureVersion };
  L3.spots = null;
  stage.setPlay(lp);
  if (first) stage.snapCamera();
}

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
  // Officials on the field: fouls are called as the contact happens (see penalties.js).
  const o = { flags: true, ...opts, from };
  L3.rec = { g: structuredClone(g), off, def, opts: o, log: [], done: false };
  L3.lp = createLivePlay(g, off, def, o);
  // No huddle: everyone sprints straight to the line.
  if (opts.hurry) hurry(L3.lp);
  L3.paused = false;
  L3.off = off; L3.def = def; L3.acc = 0; L3.deadT = 0; L3.ev = 0; L3.committed = null;
  L3.autoSnap = opts.autoSnap ?? null;
  L3.pclock = Math.max(L3.pclock, 10); L3.pcHold = false;
  L3.edges.clear(); L3.hold = null; L3.lob = null;
  S.menuOpen = false; S.detailsOpen = false; S.psPick = null;
  hideBanner();
  stage.setPlay(L3.lp);
  setFlow(L3.lp.set ? 'PRE_SNAP' : 'FORMATION_SETUP');
  render();
}

// The game as it stands before a call: what the result card, the score flash and the broadcast
// compare the result with.
export function markBefore() {
  const g = S.game;
  if (g) L3.before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter, logN: g.log.length, drives: g.drives.length };
}

export function doSnap() {
  const lp = L3.lp;
  if (!lp || lp.phase !== 'pre') return;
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
  flash(`Audible: ${OFF_PLAYS[call].name}`);
}
// One adjustment from the buttons or the keys: open a picker (audible, hot route, motion), take
// a choice from it, or change the defense's look.
export function presnapAct(act, arg) {
  const lp = L3.lp;
  if (netGame() && lp && act !== 'open' && act !== 'hotpick') {
    netSend({ t: 'presnap', act, arg, slot: S.psPick?.slot });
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
    case 'hot': ok = hotRoute(lp, S.psPick?.slot, arg); msg = `Hot route: ${S.psPick?.slot} ${arg}`; S.psPick = null; break;
    case 'motion': ok = startMotion(lp, arg); msg = `${arg} in motion`; S.psPick = null; break;
    case 'flip': ok = flipRun(lp); msg = `Flipped: running ${lp.runSide > 0 ? 'right' : 'left'}`; S.psPick = null; break;
    case 'shade': ok = cycleShade(lp); msg = `Shade: ${SHADES.find(([k]) => k === (lp.shade ?? null))[1]}`; break;
    case 'show': ok = setDisguise(lp, 'show'); msg = lp.disguise === 'show' ? 'Showing blitz' : 'Blitz look off'; break;
    case 'back': ok = setDisguise(lp, 'back'); msg = lp.disguise === 'back' ? 'Backed out' : 'Blitz look back'; break;
    default: return;
  }
  if (msg) flash(ok ? msg : 'Not on this play', ok ? '' : 'muted');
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
  const reviewable = !!R || (!lp.kick && g.phase === 'play' && !r?.noPlay && !r?.fouls?.length && ['run', 'pass', 'sack'].includes(r?.kind));
  if (R?.wrong) applyDeltas(g, R.deltas, 1);
  const pre = reviewable ? structuredClone(g) : null;
  const secs = playSeconds(lp);
  const entry = runLivePlay(g, L3.off, L3.def, R ? R.call : r, secs);
  L3.committed = entry;
  L3.review = pre ? { ruling: R, pre, playNo: g.playNo, booth: boothReviews(R, pre), done: false, off: L3.off, def: L3.def, secs, before: b, rec: L3.rec } : null;
  if (L3.rec) { L3.rec.done = true; L3.rec.end = endKey(lp); addToReel(L3.rec, L3.rec.g, entry); }
  const big = entry.highlight === 'td' || entry.kind === 'score' || entry.turnover || entry.kind === 'turnover';
  L3.hold = lp.end?.how === 'td' ? 3.2 : big ? 2.6 : lp.end?.how === 'incomplete' ? 1.6 : 2.0;
  L3.tickerUntil = performance.now() + 6500;
  if (b) for (const i of [0, 1]) if (g.score[i] !== b.score[i]) L3.scoreFlash[i] = performance.now() + 2200;
  L3.pclock = 40; L3.pcHold = false;
  save();
  render();
  showBanner(resultBanner(entry, lp, b));
  powerFlash(entry, broadcastAfter(g, b, stage));
  callAfter(g, entry, b, lp);
}

// A power switching on is called out over the field as well as on the result card; after the
// broadcast's stinger (`wait` ms) when one is wiping across the middle of the screen.
function powerFlash(entry, wait = 0) {
  const on = (entry?.powers ?? []).find((c) => c.on);
  if (!on) return;
  if (wait) { clearTimeout(timers.power); timers.power = setTimeout(() => powerFlash(entry), wait); return; }
  flash(`${P(on.id).name}: ${POWER_OF[on.id].name}!`, 'power');
  L3.flashT = performance.now() + 2600;
  sfx('power');
}

// The result hold is over: the players get up and walk to the next spot.
function endResult() {
  const lp = L3.lp, entry = L3.committed;
  L3.lp = null;
  L3.spots = worldSpots(lp);
  L3.preview = null;
  L3.before = null;
  L3.committed = null;
  L3.resetUntil = performance.now() + 1300;
  S.coachDown = false;
  hideBanner(1200);
  setFlow('RESET_FORMATION');
  render();
  if (autoReview()) return;
  if (highlight(entry, lp)) return;
  autoAdvance();
}

// A touchdown, a takeaway or a long gain runs again once on its own, at half speed from the
// broadcast camera, before the next call (Space, Esc, Y or the pad skips it). Not online, where
// the next play is the server's to start, not with reduced motion, and not when it is turned off.
function highlight(entry, lp) {
  const r = lp?.result;
  if (!S.highlights || reduceMotion || L3.net || tutorialOn() || !entry || !r || lp.kick || r.noPlay || r.fouls?.length) return false;
  const big = lp.end?.how === 'td' || !!r.turnover || (entry.yards ?? r.yards ?? 0) >= 20;
  if (!big || !startReplay()) return false;
  L3.replay.highlight = true;
  syncOverlays();
  return true;
}

// For plays resolved without the live field (punts, field goals): the same result beat.
export function afterLivePlay(entry) {
  const g = S.game, b = L3.before;
  L3.rec = null; L3.review = null;
  L3.before = null;
  L3.pclock = 40;
  const now = performance.now();
  if (stage && entry) { L3.resultUntil = now + 1800; setFlow('PLAY_RESULT'); }
  L3.tickerUntil = now + 6500;
  if (b) for (const i of [0, 1]) if (g.score[i] !== b.score[i]) L3.scoreFlash[i] = now + 2200;
  save();
  render();
  if (!entry || !g) { autoAdvance(); return; }
  // No live play follows to clear it, so the card leaves once the result beat is over.
  if (stage) { showBanner(resultBanner(entry, null, b)); hideBanner(3000); powerFlash(entry, broadcastAfter(g, b, stage)); callAfter(g, entry, b, null); }
  autoAdvance();
}

// A new game: nothing from the last one (its result card, result and reset beats, held keys)
// carries over onto the first call sheet.
export function resetBetweenGames() {
  L3.lp = null; L3.preview = null; L3.spots = null; L3.rec = null; L3.before = null; L3.committed = null; L3.review = null;
  clearReel();
  L3.pclock = 40; L3.pcHold = false; L3.paused = false; L3.resultUntil = 0; L3.resetUntil = 0; L3.tickerUntil = 0; L3.scoreFlash = [0, 0];
  L3.deadT = 0; L3.hold = 0; L3.lob = null; L3.snapWant = false; L3.autoSnap = null; L3.keys.clear(); L3.edges.clear();
  if (L3.replay) stopReplay();
  hideBanner();
  resetBroadcast();
  boothReset(S.game);
  clearTimeout(timers.power);
  L3.flow = null;
  if (stage) setFlow('PLAY_SELECTION');
}

// The broadcast lower third after the whistle: what happened, the yards, who did it, the next
// down, and anything a Pokémon's type or ability changed. Built from the game's own record.
function resultBanner(e, lp, before) {
  const g = S.game;
  if (!e || !g) return null;
  const b = before ?? { poss: g.poss, down: 1 };
  const how = lp?.end?.how;
  const yd = e.yards ?? 0;
  const kickKind = lp?.kick ? lp.kind : ['punt', 'fg'].includes(OFF_PLAYS[e.off]?.kind) && !OFF_PLAYS[e.off]?.fake ? OFF_PLAYS[e.off].kind : null;
  const yds = how === 'incomplete' || e.kind === 'punt' || e.kind === 'fg' || kickKind || e.head || e.conversion ? '' : yd === 0 ? 'No gain' : `${yd > 0 ? '+' : '−'}${Math.abs(yd)} yd${Math.abs(yd) === 1 ? '' : 's'}`;
  const changed = g.poss !== b.poss && !g.final;
  let head = '', tone = '';
  const td = e.highlight === 'td' || (e.kind === 'score' && before && g.score.some((v, i) => v - before.score[i] >= 6));
  if (td) { head = 'Touchdown'; tone = 'td'; }
  else if (e.kind === 'score') { head = /safety/i.test(e.text) ? 'Safety' : 'Field goal'; tone = 'td'; }
  else if (e.turnover === 'int' || /INTERCEPT/i.test(e.text)) { head = 'Interception'; tone = 'to'; }
  else if (e.turnover === 'fumble' || /FUMBLE!/.test(e.text) && changed) { head = 'Fumble'; tone = 'to'; }
  else if (changed && ['run', 'pass', 'sack'].includes(e.kind)) { head = 'Turnover on downs'; tone = 'to'; }
  else if (kickKind === 'punt') head = how === 'blocked' ? 'Blocked punt' : 'Punt';
  else if (kickKind === 'fg') { head = how === 'blocked' ? 'Blocked field goal' : 'Field goal no good'; tone = 'to'; }
  else if (e.kind === 'punt') head = 'Punt';
  else if (e.kind === 'fg') { head = 'Field goal no good'; tone = 'to'; }
  else if (how === 'incomplete') { head = 'Incomplete'; tone = 'muted'; }
  else if (e.kind === 'sack' || how === 'sack') { head = 'Sack'; tone = 'to'; }
  else if (!changed && g.down === 1 && b.down >= 1 && yd > 0) { head = 'First down'; tone = 'big'; }
  else if (how === 'out') head = 'Out of bounds';
  else head = yd < 0 ? 'Loss' : 'Tackle';
  // The engine names some results itself: the try, kickoffs, the clock (quarter ends, the
  // two-minute warning, timeouts).
  if (e.head) {
    head = e.head;
    tone = e.highlight === 'miss' ? 'to' : e.kind === 'score' ? 'td' : e.highlight === 'turnover' ? 'to' : e.kind === 'quarter' || e.kind === 'info' || e.kind === 'timeout' ? 'muted' : e.highlight === 'flag' ? 'flag' : '';
  }
  // Why it happened, when a Pokémon's type, ability or size, or the weather, decided part of the play.
  // Powers: a Pokémon zoning in or losing its power on this play leads; then what a power,
  // type, ability, size or the weather decided.
  const changes = (e.powers ?? []).map((c) => ({ kind: c.on ? 'power' : 'powerOff', text: powerLine(c) }));
  const notes = [...changes, ...(lp?.notes ?? []).filter((n) => ['power', 'type', 'ability', 'size', 'weather'].includes(n.kind)).map((n) => ({ kind: n.kind, text: n.text }))].slice(0, 3);
  const next = g.final ? 'Final' : g.phase === 'penalty' ? 'Accept or decline the penalty' : `${changed ? `${g.teams[g.poss].abbr} ball · ` : ''}${downText(g)} at ${spotText(g)}`;
  const clock = !g.final && g.phase === 'play' && !changed && !td && e.down ? (g.clockRunning ? '' : 'Clock stopped') : '';
  const booth = boothAfter(g, e, before, lp?.notes ?? []);
  const line = playHeadline(e, lp, b, { td, changed });
  return { head, tone, yds, text: e.text.replace(/ It's super effective!/, ''), next, notes, clock, possession: changed, booth, line };
}

// The play in one line, from what the field recorded (the live play's result, its tackler and the
// throw's verdict) and the game after it: "Raikou gains 12 yards", "Garchomp sacks Mewtwo", then
// what it means for the down. Only names the engine put on the play; anything it cannot attribute
// (a kick, a clock play, a flag) keeps the play-by-play text instead.
function playHeadline(e, lp, b, { td, changed }) {
  const g = S.game, r = lp?.result;
  if (!r || lp.kick || r.noPlay || e.head || e.kind === 'penalty' || r.fouls?.length) return null;
  const n = (id) => (id == null ? null : P(id)?.name ?? null);
  const yd = e.yards ?? r.yards ?? 0, ys = (v) => `${Math.abs(v)} yard${Math.abs(v) === 1 ? '' : 's'}`;
  const tackler = lp.end?.tackler?.id ?? null, V = lp.throwVerdict;
  let text = '', who = [];
  if (r.turnover === 'int') { text = `${n(r.returner)} intercepts ${n(r.qb)}`; who = [r.returner]; }
  else if (r.turnover === 'fumble') { text = `${n(r.returner)} takes it away from ${n(lp.fumble?.c?.id ?? r.carrier)}`; who = [r.returner]; }
  else if (r.kind === 'sack') { text = `${n(tackler)} sacks ${n(r.qb ?? r.carrier)}${yd < 0 ? `: loss of ${ys(yd)}` : ''}`; who = [tackler]; }
  else if (r.incomplete) {
    const tgt = lp.stats?.target?.id;
    text = V?.by && (V.how === 'broken' || V.how === 'int') ? `${n(V.by.id)} breaks up the pass${tgt ? ` to ${n(tgt)}` : ''}` : V?.how === 'dropped' && tgt ? `${n(tgt)} drops it` : `Incomplete${tgt ? `, intended for ${n(tgt)}` : ''}`;
    who = [V?.by?.id ?? tgt];
  } else if (td) { text = r.kind === 'pass' ? `${n(r.qb)} to ${n(r.carrier)}, ${ys(yd)}` : `${n(r.carrier)} scores from ${ys(yd)} out`; who = [r.carrier]; }
  else if (r.kind === 'pass') { text = `${n(r.carrier)} catches it for ${yd === 0 ? 'no gain' : yd > 0 ? ys(yd) : `a loss of ${ys(yd)}`}`; who = [r.carrier]; }
  else if (r.kind === 'run') { text = yd > 0 ? `${n(r.carrier)} gains ${ys(yd)}` : yd < 0 ? `${n(r.carrier)} loses ${ys(yd)}` : `${n(r.carrier)}: no gain`; who = [r.carrier]; }
  if (!text || text.includes('null')) return null;
  const then = td ? 'TOUCHDOWN' : g.final ? '' : r.turnover ? 'TURNOVER' : changed ? 'TURNOVER ON DOWNS' : g.phase === 'play' && g.down === 1 && (b.down ?? 1) >= 1 && !r.incomplete && yd > 0 ? 'FIRST DOWN' : g.phase === 'play' ? downText(g).toUpperCase() : '';
  return { text, then, who: who.filter((id) => id != null).slice(0, 1) };
}
function showBanner(B) {
  const el = document.getElementById('lower3');
  if (!el || !B) return;
  clearTimeout(timers.banner);
  L3.banner = B;
  el.className = `lower3 on ${B.tone}${B.possession ? ' poss' : ''}`;
  el.innerHTML = `<div class="l3-head"><b>${esc(B.head)}</b>${B.yds ? `<span class="l3-yds">${esc(B.yds)}</span>` : ''}${B.clock ? `<span class="l3-clock">${B.clock}</span>` : ''}</div>
    ${B.line ? `<p class="l3-line">${B.line.who.map((id) => sprite(id, 'sm')).join('')}<b>${esc(B.line.text)}</b>${B.line.then ? `<em>${esc(B.line.then)}</em>` : ''}</p><p class="l3-text sub">${esc(B.text)}</p>` : `<p class="l3-text">${esc(B.text)}</p>`}${B.notes.map((n) => `<p class="l3-note"><span class="l3-tag ${n.kind}">${{ type: 'Type', ability: 'Ability', size: 'Size', weather: 'Weather', power: 'Power', powerOff: 'Power lost' }[n.kind] ?? ''}</span>${esc(n.text)}</p>`).join('')}${B.booth ? `<p class="l3-booth"><span class="l3-mic" aria-hidden="true"></span>${esc(B.booth)}</p>` : ''}<p class="l3-next">${esc(B.next)}</p>`;
}
function hideBanner(after = 0) {
  clearTimeout(timers.banner);
  const go = () => { const el = document.getElementById('lower3'); if (el) el.className = 'lower3'; L3.banner = null; };
  if (after) timers.banner = setTimeout(go, after); else go();
}

function flash(text, tone = '') {
  const el = document.getElementById('hud-flash');
  if (!el || !text) return;
  el.textContent = text;
  el.className = `hud-flash on ${tone}`;
  L3.flashT = performance.now() + 1200;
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
  if (pressed) {
    if (shift || src.lob === pressed) { throwKey = pressed; throwType = 'lob'; src.hold = null; src.lob = null; }
    else src.hold = { key: pressed, t0: performance.now() };
  }
  if (src.hold && !throwKey) {
    const heldMs = performance.now() - src.hold.t0;
    if (!k.has(src.hold.key)) { throwKey = src.hold.key; throwType = 'touch'; src.hold = null; }
    else if (heldMs >= 220) { throwKey = src.hold.key; throwType = 'bullet'; src.hold = null; }
  }
  const inp = {
    mx: m.mx, my: m.my, sprint: shift && !throwKey,
    juke: hit('action'), dive: hit('action'), truck: hit('truck'), spin: hit('spin'),
    throwTo: throwKey ? ['WR1', 'WR2', 'WR3', 'TE', 'RB'][BIND.throw.codes.indexOf(throwKey)] : null, throwType,
    throwAway: hit('away'), switchTo: hit('switch') ? 'ball' : null, fair: hit('fair'),
  };
  // A flick of the gamepad's right stick: the nearest of your men that way on screen.
  if (src.flick && !inp.switchTo) { const f = stage.toPlayFrame(src.flick.up, src.flick.right); inp.switchTo = { x: f.mx, y: f.my }; }
  src.flick = null;
  e.clear();
  return inp;
}

// The control strip at the bottom of the screen: the keys that work in this moment of play and
// what each does, from the registry (controls.js). A line per player in a two-player game, each
// with that player's own keys, or a gamepad's buttons once one is in use.
function tipLines(lp) {
  if (!twoPlayer() || !lp?.p2) {
    const ctx = controlContext(lp);
    return ctx ? [{ ctx, device: padRecent(0) ? 'pad' : 'kb', who: '' }] : [];
  }
  const g = S.game;
  const c1 = controlContext(lp);
  swapPads(lp);
  let c2;
  try { c2 = controlContext(lp); } finally { swapPads(lp); }
  return [[0, c1], [1, c2]].filter(([, c]) => c).map(([n, ctx]) => ({ ctx, device: padRecent(n) ? 'pad' : n ? 'p2' : 'kb', who: `P${n + 1} ${g.teams[n].abbr}` }));
}
// Has this player used a gamepad in the last few seconds (its buttons go in the tips)?
function padRecent(n) { return performance.now() - ((n === 0 ? L3 : L3.p2in).padAt ?? 0) < 8000; }
// Which moment of play it is, as a controls.js context (null: nothing to press).
export function controlContext(lp) {
  const f = L3.flow;
  if (!lp) {
    if (S.game?.final) return 'final';
    if (f === 'PLAY_RESULT' || f === 'RESET_FORMATION') return S.game && !L3.replay && !FILM.open ? 'dead' : null;
    if (!(f === 'PLAY_SELECTION' && S.game && needsUser(S.game) && !S.busy)) return null;
    if (twoPlayer()) return 'select2p';
    const T = csTabs(S.game);
    return T.level === 'all' ? 'selectAll' : T.level === 1 ? 'select1' : 'select';
  }
  const c = lp.control;
  // Two players: the defense waits for the offense to snap.
  if (lp.p2 && lp.phase === 'pre' && lp.user === lp.d) return lp.kick ? (c && c === lp.kick.returner ? 'kickReturner' : null) : 'preDef2p';
  if (f === 'FORMATION_SETUP') return lp.user === lp.o && !lp.kick ? 'lining' : null;
  if (lp.kick) {
    if (lp.phase === 'pre') return lp.user === lp.o ? (lp.kick.ko ? 'preKickoff' : 'preKick') : 'preReturn';
    if (lp.phase === 'dead') return 'dead';
    if (c && c === lp.kick.returner && !c.carrier) return lp.kick.ko ? 'kickReturner' : 'returner';
    if (c?.carrier) return 'carrier';
    if (c && c.side === 'off') return 'coverKick';
    return null;
  }
  if (lp.phase === 'pre') {
    if (!c) return 'preCoach';
    return lp.user === lp.o ? (lp.kind === 'run' ? 'preOffRun' : 'preOff') : 'preDef';
  }
  if (lp.phase === 'dead') return 'dead';
  if (!c) return null;
  if (c.side === 'off' && c.slot === 'QB' && lp.kind === 'pass' && !lp.thrown && !lp.windup && lp.qbState !== 'run') return 'qb';
  if (lp.thrown && lp.ball.state === 'air' && lp.thrown.target === c) return 'air';
  if (c.carrier) return c.side === 'off' && c.slot === 'QB' ? 'carrierQB' : 'carrier';
  if (c.side === 'def') return 'defense';
  return 'blocker';
}
// The strip's markup and its text.
function tipHtml(lp) {
  const lines = tipLines(lp);
  const hl = tutorialKeys();
  return lines.map((l) => `<span class="kline">${l.who ? `<b class="kwho">${esc(l.who)}</b>` : ''}${chips(l.ctx, l.device, hl)}</span>`).join('');
}
function tipText(lp) { return tipLines(lp).map((l) => `${l.who ? `${l.who} · ` : ''}${chipsText(l.ctx, l.device)}`).join('\n'); }

// The throw chart: on your pass play, every receiver's number, name and how open he is (open,
// contested, covered, and by whom) for the whole dropback; once the ball is out, the target's
// line, then what happened at the catch point and the defender who made it happen.
const OPEN_WORD = { OPEN: 'Open', CONTESTED: 'Contested', COVERED: 'Covered' };
const VERDICT = {
  caught: (r, by) => `Caught by ${nm(r.id)}${by ? ` · ${nm(by.id)} a step late` : ''}`,
  contested: (r, by) => `Caught in traffic by ${nm(r.id)}${by ? ` over ${nm(by.id)}` : ''}`,
  int: (r, by) => `Intercepted by ${nm(by.id)}`,
  broken: (r, by) => `Broken up by ${nm(by.id)}`,
  dropped: (r, by) => `Dropped by ${nm(r.id)}${by ? ` with ${nm(by.id)} on him` : ''}`,
  missed: (r, by) => `Out of ${nm(r.id)}'s reach${by ? ` · ${nm(by.id)} covering` : ''}`,
  out: (r) => `Sailed out of bounds past ${nm(r.id)}`,
};
function throwChart(lp) {
  if (!lp || lp.preview || lp.kind !== 'pass' || lp.kick || lp.phase === 'pre') return '';
  const mine = lp.user === lp.o || lp.p2?.user === lp.o;
  if (!mine || lp.end?.how === 'flag') return '';
  const V = lp.throwVerdict;
  if (V) {
    const good = V.how === 'caught' || V.how === 'contested';
    const read = V.read ? ` <span class="tc-read">thrown ${OPEN_WORD[V.read].toLowerCase()}</span>` : '';
    return `<div class="tc-verdict ${good ? 'ok' : V.how === 'int' ? 'bad' : 'miss'}">${esc(VERDICT[V.how](V.r, V.by))}${read}</div>`;
  }
  if (lp.phase === 'dead' || lp.qbState === 'run' || lp.carrierSet) return '';
  const T = lp.thrown;
  const rows = ['WR1', 'WR2', 'WR3', 'TE', 'RB'].map((k, i) => {
    const r = lp.off[k];
    if (!r || r.role !== 'route') return '';
    if (T && T.target !== r) return '';
    const st = r.openState;
    const who = st && st !== 'OPEN' && r.openBy ? ` · ${esc(nm(r.openBy.id))}` : '';
    return `<li class="tc-${(st ?? 'none').toLowerCase()}${lp.qbLook === r && !T ? ' look' : ''}"><b>${i + 1}</b><span>${esc(nm(r.id))}</span><em>${T ? 'Ball in the air' : st ? OPEN_WORD[st] + who : '…'}</em></li>`;
  }).join('');
  if (T?.away) return '<div class="tc-verdict miss">Thrown away</div>';
  return rows ? `<ol>${rows}</ol>` : '';
}

// The returner's prompt, up before the ball comes down: where it lands, how close the coverage
// will be when it gets there, and the call (fair catch on a punt, let it go or take a knee in the
// end zone on a kickoff).
function kickPrompt(lp) {
  const pad = lp?.user === lp?.d ? lp : lp?.p2?.user === lp?.d ? lp.p2 : null;
  if (!lp?.kick || !pad?.control || pad.control !== lp.kick.returner) return '';
  const P = returnPrompt(lp);
  if (!P) return '';
  const key = padRecent(0) ? 'Y' : 'F';
  if (P.stage === 'endzone') return `<b>In the end zone</b><span><kbd>${key}</kbd> take a knee for a touchback, or bring it out</span>`;
  const yd = (x) => { const s = 100 - (lp.spot + x); return s <= 0 ? 'the end zone' : s === 50 ? 'midfield' : s > 50 ? `your ${100 - s}` : `the ${s}`; };
  const where = P.out ? 'out of bounds' : P.endZone ? 'in the end zone' : `at ${yd(Math.round(P.landX))}`;
  const heat = P.cov < 4 ? 'hot' : P.cov < 9 ? 'warm' : 'cool';
  const cov = `<em class="${heat}">Coverage ${P.cov < 1 ? 'on top of it' : `${Math.round(P.cov)} yds away`} when it lands</em>`;
  if (P.fair) return `<b>Fair catch called</b>${cov}`;
  if (P.ko) return `<b>Kickoff coming down ${where}</b>${cov}<span>${P.endZone ? 'Let it go for a touchback, or catch it and decide' : 'Get under it and bring it back'}</span>`;
  return `<b>Punt coming down ${where}</b>${cov}<span>${P.endZone || P.out ? 'Let it go' : `<kbd>${key}</kbd> fair catch${heat === 'hot' ? ' (they will be on you)' : ''}`}</span>`;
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

function beginNetPlay(msg) {
  const g = msg.g;
  S.game = g;
  const ghost = structuredClone(g);
  const opts = { ...msg.opts };
  if (opts.user2 == null) delete opts.user2;
  const lp = createLivePlay(ghost, msg.off, msg.def, opts);
  const you = S.net?.you ?? 0;
  // The server builds one play for both seats. This machine keeps the seat it plays.
  if (you === 1 && lp.p2) swapPads(lp);
  lp.g = S.game;
  lp.p2 = null;
  lp.user = you;
  L3.lp = lp;
  L3.net = true;
  L3.netHold = 0;
  // The input count keeps rising across plays: the server drops anything older than the last it saw.
  L3.netSeq ??= 0;
  L3.off = msg.off;
  L3.def = msg.def;
  L3.before = { poss: g.poss, down: g.down, toGo: g.toGo, spot: g.spot, score: [...g.score], quarter: g.quarter, logN: g.log.length, drives: g.drives.length };
  L3.ev = 0;
  L3.acc = 0;
  L3.committed = null;
  stage?.setPlay(lp);
  setFlow(lp.set ? 'PRE_SNAP' : 'FORMATION_SETUP');
}
// Per-body animation state the server sends (see packAnim in server/sim.js), and its resting value.
const NET_ANIM = ['dive', 'stun', 'truck', 'spin', 'juke', 'fallU', 'stunFall', 'sprinting', 'jukeSide', 'spinDir', 'recover', 'contact', 'caughtAt'];
const NET_ANIM_OFF = { dive: null, stun: 0, truck: -1, spin: -1, juke: -1, fallU: null, stunFall: false, sprinting: false, jukeSide: null, spinDir: null, recover: 0, contact: null, caughtAt: null };
// How far behind the newest server update the field is drawn: a little over one update, so
// there is nearly always a next one to move toward.
const NET_DELAY = 0.05;
// The server's play clock as this page sees it: it runs on the wall clock between updates and
// is pulled gently toward each update's time (snapped when it is far off).
function netClockSync(t) {
  if (L3.netClock == null || Math.abs(t - L3.netClock) > 0.25) L3.netClock = t;
  else L3.netClock += (t - L3.netClock) * 0.1;
}
// Bodies and ball between two updates: the field draws px→x at the fraction L3.acc / DT.
function placeNet(lp, a, b, u) {
  for (const [p, q] of b.pos) { const o = a.pos.get(p) ?? q; p.px = o[0]; p.py = o[1]; p.x = q[0]; p.y = q[1]; }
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
  const frame = { t: t1, pos: new Map(), ball: null };
  for (const b of msg.bodies || []) {
    const p = by(b.side, b.slot);
    if (!p) continue;
    const mine = mineKey === `${b.side}:${b.slot}`;
    frame.pos.set(p, [b.x + (mine ? b.vx * lead : 0), b.y + (mine ? b.vy * lead : 0)]);
    p.vx = b.vx; p.vy = b.vy; p.fx = b.fx; p.fy = b.fy;
    if (b.act) p.act = b.act;
    // A leap for the ball: the server's jump clock, so the body goes up on this screen too.
    if (b.jump != null) { p.jump = b.jump; p.jumpT = b.jumpT; p.jumpH = b.jumpH; } else p.jump = null;
    // The moves and contact that drive the animations (a juke, a spin, a block, a fall).
    const a = b.a || {};
    for (const k of NET_ANIM) p[k] = a[k] ?? NET_ANIM_OFF[k];
    p.eng = a.eng ? by(...a.eng.split(':')) : null;
    p.shed = a.shed ?? null;
    if (mine) lp.control = p;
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
  if (msg.phase === 'live' || msg.phase === 'pre' || msg.phase === 'dead') lp.phase = msg.phase;
  // Keep the last few updates, oldest first, for netFrame to play back between.
  const buf = (lp._netBuf ??= []);
  if (buf.length && t1 < buf[buf.length - 1].t) buf.length = 0;
  buf.push(frame);
  if (buf.length > 6) buf.shift();
  if (buf.length === 1) placeNet(lp, frame, frame, 1);
  if (msg.set) lp.set = true;
  // A full snapshot (after a reconnect) sends every event of the play again: only the ones this
  // side hasn't had go in, or the booth calls them twice.
  const evs = msg.events || [];
  const first = msg.n != null ? msg.n - evs.length : lp.events.length;
  for (let i = Math.max(0, lp.events.length - first); i < evs.length; i++) lp.events.push(evs[i]);
}
function showServerResult(msg) {
  const b = L3.before;
  if (msg.g) S.game = msg.g;
  const entry = msg.entry;
  if (msg.clip) {
    try { const c = clipFromJson(msg.clip); addToReel(c.rec, S.game, entry); } catch { /* the clip did not travel; the live result still stands */ }
  }
  L3.netHold = performance.now() + 1800;
  if (L3.lp) L3.lp.phase = 'dead';
  if (b && msg.g) for (const i of [0, 1]) if (msg.g.score[i] !== b.score[i]) L3.scoreFlash[i] = performance.now() + 2200;
  render();
  if (entry && S.game) { showBanner(resultBanner(entry, L3.lp, b)); callAfter(S.game, entry, b, L3.lp); }
}
function netPresnap(msg) {
  const lp = L3.lp;
  if (!lp || lp.phase !== 'pre') return;
  if (msg.act === 'hot') hotRoute(lp, msg.slot, msg.arg);
  else if (msg.act === 'motion') startMotion(lp, msg.arg);
  else if (msg.act === 'flip') flipRun(lp);
  else if (msg.act === 'shade') cycleShade(lp);
  else if (msg.act === 'show') setDisguise(lp, 'show');
  else if (msg.act === 'back') setDisguise(lp, 'back');
}
function netFrame(lp, dt, now) {
  if (lp.phase === 'pre') {
    if (L3.edges.has('Space')) L3.snapWant = true;
    if (L3.snapWant) { clearInput(); L3.snapWant = false; netSend({ t: 'snap' }); }
    else clearInput();
  } else if (lp.phase === 'live') {
    const inp = readInput(lp);
    L3.netSeq = (L3.netSeq || 0) + 1;
    netSend({ t: 'input', ...inp, seq: L3.netSeq });
    boothLive(lp);
  }
  if (L3.netHold && now > L3.netHold) {
    L3.netHold = 0;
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
  const buf = lp._netBuf || [];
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
  if (!L3.net) return;
  L3.lp = null;
  L3.net = false;
  L3.netHold = 0;
  setFlow('PLAY_SELECTION');
}
onNet({ play: beginNetPlay, snap: applyNetSnap, whistle: showServerResult, presnap: netPresnap, reset: resetNetPlay });

function loop(now) {
  L3.raf = requestAnimationFrame(loop);
  if (!stage || S.screen !== 'game' || !document.getElementById('stage-slot')) { L3.last = now; return; }
  const dt = Math.min(0.1, (now - (L3.last || now)) / 1000);
  L3.last = now;
  const lp = L3.lp;
  const g = S.game;
  let sim = null;
  const hold = isPaused();
  if (lp && hold) {
    // Paused: the play stands still (the clocks with it) until it is resumed.
    sim = lp;
    L3.acc = 0;
  } else if (lp && L3.net) {
    sim = netFrame(lp, dt, now);
  } else if (lp) {
    sim = lp;
    if (lp.phase === 'pre') {
      // Fixed-step the walk to the line, like the live play.
      L3.acc += dt;
      while (L3.acc >= DT) { stepLive(lp, null); L3.rec?.log.push(null); L3.acc -= DT; }
      if (lp.phase !== 'pre') render();
      // Snap only once set, and only on a press made in this state (no carried-over keys).
      // A press while the line is still settling is kept and snaps the moment it is set.
      const ready = lp.set && now - L3.flowAt > 250;
      // Two players: only the offense snaps, and the defense picks its man with its own key.
      const offIn = lp.p2 ? inputFor(lp.o) : L3, defIn = lp.p2 ? inputFor(lp.d) : L3;
      if (offIn.edges.has('Space')) { L3.snapWant = true; if (!lp.set) hurry(lp); }
      if (L3.snapWant && ready) { clearInput(); L3.snapWant = false; doSnap(); }
      else if (defIn.edges.has('KeyQ') || defIn.edges.has('Tab') || defIn.edges.has('SwitchBack') || defIn.flick) {
        // The switch key steps through the defense (Shift with it, or LB, steps back); a flick
        // of the right stick takes the nearest defender that way on screen.
        const back = defIn.edges.has('SwitchBack') || BIND.sprint.codes.some((c) => defIn.keys.has(c));
        const flick = defIn.flick;
        clearInput();
        const pad = lp.user === lp.d ? lp : lp.p2?.user === lp.d ? lp.p2 : null;
        if (pad?.control) {
          const P = pad === lp ? null : lp;
          if (P) swapPads(lp);
          try {
            const f = flick ? stage.toPlayFrame(flick.up, flick.right) : null;
            const next = f ? switchToward(lp, f.mx, f.my) : switchCycle(lp, back ? -1 : 1);
            if (next) lp.control = next;
          } finally { if (P) swapPads(lp); }
        }
      } else clearInput();
      if (L3.autoSnap != null && lp.set) { L3.autoSnap -= dt; if (L3.autoSnap <= 0) doSnap(); }
      // Play clock: when it runs out on a lined-up scrimmage play it is a delay of game, never a
      // snap with nobody on the stick (see playClockOut); a kickoff or a try is kicked.
      if (lp.set && L3.autoSnap == null && g && !pclockHeld(g)) {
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
        if (L3.deadT > L3.hold) { endResult(); sim = null; }
      }
    }
  } else if (L3.resultUntil > now) {
    // A kick or field goal result: hold the field for a beat.
    L3.acc = 0;
  } else if (FILM.open) {
    // The film room plays its own tape (see screens/film.js).
    const f = filmFrame(dt);
    sim = f.lp;
    L3.acc = f.alpha * DT;
  } else if (L3.replay) {
    // The replay: the recorded steps again, at half speed, from the broadcast camera.
    const R = L3.replay, log = R.rec.log;
    sim = R.lp;
    R.acc += dt * 0.5;
    while (R.acc >= DT && R.i < log.length) { stepLive(R.lp, log[R.i++]); R.acc -= DT; }
    if (R.i >= log.length) {
      R.end = (R.end ?? 0) + dt;
      // The tests check the replay ends exactly where the play did.
      if (R.end > 1.6) { L3.lastReplay = { end: endKey(R.lp), want: R.rec.end }; stopReplay(); sim = null; }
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
  if (g && !g.final) setFlow(flowNow(now));
  // The game clock runs during the play and stops on the whistle.
  const gc = document.getElementById('gclock');
  if (gc && g && !g.final) {
    const live = L3.lp && L3.lp.phase === 'live' ? L3.lp.t : 0;
    const txt = clockText(Math.max(0, Math.round(g.clock - live)));
    if (gc.textContent !== txt) gc.textContent = txt;
  }
  const tk = document.getElementById('ticker');
  if (tk && now > L3.tickerUntil && !tk.classList.contains('gone')) tk.classList.add('gone');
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
  stage.frame(now, sim && sim.phase !== undefined && !hold ? Math.min(1, L3.acc / DT) : 1);
  if (S.debug) debugHud();
}

function hudFrame(dt, now) {
  const tip = document.getElementById('hud-tip');
  const th = tipHtml(L3.lp);
  if (tip && tip.dataset.html !== th) { tip.dataset.html = th; tip.innerHTML = th; tip.setAttribute('aria-label', tipText(L3.lp)); }
  const pad = document.getElementById('touch'), mode = touchMode(L3.lp);
  if (pad && pad.dataset.mode !== mode) { pad.dataset.mode = mode; if (mode !== 'pass') pad.classList.remove('lob'); }
  const call = document.getElementById('hud-call');
  const ct = L3.lp && L3.lp.phase === 'live' && !L3.lp.p2 ? `${OFF_PLAYS[L3.off].name} vs ${DEF_PLAYS[L3.def].name}` : '';
  if (call && call.textContent !== ct) call.textContent = ct;
  if (L3.flashT && now > L3.flashT) { L3.flashT = 0; const f = document.getElementById('hud-flash'); if (f) f.className = 'hud-flash'; }
  syncOverlays();
  // The call sheet changes height as it moves between its steps: keep the result card and the
  // camera clear of it.
  if ((L3.dockN = (L3.dockN ?? 0) + 1) % 15 === 0) fitDock(); else fitCaption();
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
  if (S.busy || S.helpOpen || S.menuOpen || S.detailsOpen || S.csScout || S.csAll || S.soundOpen || S.skipOpen || S.psPick) return true;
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
  return L3.paused || S.helpOpen || (S.menuOpen && !!L3.lp && (L3.lp.phase === 'live' || !L3.net));
}
export function togglePause() {
  if (L3.lp?.phase === 'dead' || !S.game || S.game.final || L3.replay || FILM.open) return;
  L3.paused = !L3.paused;
  clearInput(true);
  syncOverlays();
}
export function replayReady(r = L3.rec) { return !!(stage && r?.done && !L3.lp && !L3.replay && !FILM.open && r.log.some((e) => e?.snap)); }
// review ({ by, rec }): the replay is a review of the call (see startReview); it ends with the
// verdict. It runs the reviewed play's recording (a play lined up and taken back has its own).
export function startReplay(review = null) {
  const r = review?.rec ?? L3.rec;
  if (!replayReady(r)) return false;
  let i = 0;
  while (i < r.log.length && !r.log[i]?.snap) i++;
  const m = r.log[i++];
  let lp;
  if (r.atSnap) lp = structuredClone(r.atSnap);
  else {
    // Walk to the line instantly; the replay starts at the snap.
    lp = createLivePlay(structuredClone(r.g), r.off, r.def, r.opts);
    for (let k = 0; k < i - 1; k++) stepLive(lp, null);
  }
  lp.preview = true;
  lp.control = m?.control ? lp[m.control[0]]?.[m.control[1]] ?? null : null;
  snap(lp);
  L3.replay = { lp, i, acc: 0, rec: r, review };
  S.menuOpen = false;
  document.body.classList.add('pb-replay');
  document.body.classList.toggle('pb-review', !!review);
  stage.setPlay(lp);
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
  document.body.classList.remove('pb-replay', 'pb-review');
  stage.setCameraMode(S.cam);
  if (review) { finishReview(); return; }
  if (L3.preview?.lp) stage.setPlay(L3.preview.lp); else showPreview();
  stage.snapCamera();
  render();
  if (hl) autoAdvance();
}

// ---------- replay review ----------
// The sides a person calls for: both in a two-player game, otherwise yours.
const humanSides = () => (twoPlayer() ? [0, 1] : [userSide()]);
// Can you challenge the last call now (G, or the Challenge button)?
export function challengeReady(ti = userSide()) {
  return !!stage && !L3.lp && !L3.replay && !FILM.open && !!S.game && humanSides().includes(ti) && canChallenge(S.game, L3.review, ti);
}
export function userChallenge(ti = userSide()) {
  if (!challengeReady(ti)) return;
  startReview(ti);
}
// After the whistle: the booth stops the game for its reviews, and an AI coach may challenge a
// call that went against it. Returns true when a review started (it advances the game itself).
function autoReview() {
  const g = S.game, rv = L3.review;
  if (!stage || !g || g.final || !rv || rv.done || g.playNo !== rv.playNo) return false;
  if (rv.booth) { startReview(null); return true; }
  for (const ti of [0, 1]) if (!humanSides().includes(ti) && aiWantsChallenge(g, rv, ti)) { startReview(ti); return true; }
  return false;
}
// The flag (or the booth's buzzer): the ruling on the field is announced and the play runs again
// at half speed from the broadcast camera. The verdict comes when it ends (or is skipped).
function startReview(by) {
  const g = S.game, rv = L3.review;
  rv.by = by;
  clearTimeout(timers.auto);
  const said = rv.ruling?.said ?? 'the play as called';
  showBanner({ head: by == null ? 'Booth review' : `${g.teams[by].abbr} challenge`, tone: 'flag', yds: '', clock: '', notes: [], possession: false,
    text: `${by == null ? 'The play is under review.' : `${g.teams[by].name} throw the challenge flag.`} The ruling on the field: ${said}.`, next: 'Under review' });
  if (!startReplay({ by, rec: rv.rec })) finishReview();
}
// The verdict: the call stands (or is confirmed), or it is reversed and the play goes on the
// books as it really happened.
function finishReview() {
  const g = S.game, rv = L3.review;
  if (!g || !rv || rv.done) { autoAdvance(); return; }
  const score = [...g.score];
  const out = decideReview(g, rv, rv.by ?? null, (gg, r) => runLivePlay(gg, rv.off, rv.def, r, rv.secs));
  if (out.entry) setReelEntry(rv.rec, out.entry);
  const now = performance.now();
  for (const i of [0, 1]) if (g.score[i] !== score[i]) L3.scoreFlash[i] = now + 2200;
  L3.tickerUntil = now + 6500;
  L3.pclock = 40;
  // The teams walk to the spot the review settled on.
  if (L3.preview?.lp) { L3.spots = worldSpots(L3.preview.lp); L3.preview = null; }
  save();
  render();
  const note = g.log[g.log.length - 1];
  if (out.verdict === 'reversed') {
    const B = resultBanner(out.entry, null, rv.before);
    if (B) showBanner({ ...B, head: `Reversed · ${B.head}`, text: note.text });
    broadcastReview(g, rv.before, stage, true);
    boothReview(g, true);
  } else {
    boothReview(g, false);
    showBanner({ head: note.head, tone: 'muted', yds: '', clock: '', notes: [], possession: false, text: note.text, next: `${downText(g)} at ${spotText(g)}` });
  }
  hideBanner(4500);
  autoAdvance();
}
// Space (Enter for player two, A on a pad) after the whistle: skip the rest of the result beat
// and the walk to the line, and bring the next call up at once. Only a press made a moment after
// the whistle counts, so a juke or dive mashed through the tackle does not skip the result card.
export function skipBeat() {
  const now = performance.now();
  if (!stage || !S.game || S.game.final || L3.replay || FILM.open || now - L3.flowAt < 450) return false;
  if (L3.flow === 'PLAY_RESULT') {
    if (L3.lp?.phase === 'dead') {
      if (!L3.committed) return false;
      endResult();
    } else if (!L3.lp && L3.resultUntil > now) { L3.resultUntil = 1; hideBanner(1200); }
    else return false;
    // A review the booth or the other coach started has the field now.
    if (L3.replay) return true;
  } else if (L3.flow !== 'RESET_FORMATION') return false;
  settlePreview();
  return true;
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
export function closeHelp() { S.helpOpen = false; S.seenHelp = true; savePrefs(); syncOverlays(); }
export function syncOverlays() {
  const home = document.querySelector('.game.g3d .callsheet .cs-acts') ?? stageWrap;
  if (hudActs && home && hudActs.parentNode !== home) home.appendChild(hudActs);
  const set = (id, show) => { const el = document.getElementById(id); if (el && el.hidden === show) el.hidden = !show; };
  set('pause-ov', L3.paused && L3.lp?.phase !== 'dead' && !!S.game && !S.game.final);
  set('replay-badge', !!L3.replay || FILM.open);
  const badge = document.getElementById('replay-badge'), bt = FILM.open ? 'Film room' : L3.replay?.review ? 'Under review' : L3.replay?.highlight ? 'Replay · Space skips' : 'Replay';
  if (badge && badge.textContent !== bt) badge.textContent = bt;
  set('replay-btn', replayReady() && L3.flow === 'PLAY_SELECTION');
  set('film-btn', filmReady() && !L3.replay && L3.flow === 'PLAY_SELECTION');
  set('chal-btn', challengeReady() && (L3.flow === 'PLAY_SELECTION' || L3.flow === 'RESET_FORMATION'));
  const help = document.getElementById('help-ov');
  // A two-player game opens the card with the two-player keys showing.
  if (help && help.hidden === !!S.helpOpen) { const more = help.querySelector('.keys-more'); if (more) more.open = twoPlayer(); }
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

// Back to the call sheet from a lined-up play; the players stay where they are.
export function recall() {
  if (L3.lp?.phase !== 'pre') return;
  S.psPick = null;
  L3.spots = worldSpots(L3.lp); L3.preview = null; L3.lp = null;
  render();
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
  if (e.target.closest?.('input, select, textarea')) return;
  const code = e.code;
  // Space and Enter belong to the game while a play is lined up or live, or a result can be
  // skipped, even when a button (the sound control, a menu link) still has focus: the button is
  // let go of and the key snaps, jukes or skips instead of clicking it. The menu and the final
  // score keep their buttons.
  const btn = e.target.closest?.('button, a, summary');
  const gameKey = code === 'Space' || code === 'Enter' || code === 'NumpadEnter';
  const take = !!btn && gameKey && !S.menuOpen && !S.helpOpen && !S.game.final
    && (!!L3.lp || (code === 'Space' && (L3.flow === 'PLAY_RESULT' || L3.flow === 'RESET_FORMATION')));
  if (take) { btn.blur(); e.preventDefault(); }
  const free = !btn || take;
  if (down && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (S.helpOpen) {
      if (code === 'Escape' || code === 'Enter' || code === 'Space' || code === 'Slash') { e.preventDefault(); closeHelp(); }
      return;
    }
    if (code === 'Slash') { e.preventDefault(); S.helpOpen = true; syncOverlays(); return; }
    if (code === 'Escape' && S.psPick) { e.preventDefault(); S.psPick = null; render(); return; }
    if (L3.lp?.phase === 'pre' && !S.coachDown && L3.lp.user != null && !L3.lp.kick && presnapKey(code)) { e.preventDefault(); return; }
    if (code === 'KeyI' && !L3.lp) { e.preventDefault(); S.csScout = !S.csScout; S.csFold = false; render(); return; }
    if (FILM.open) { filmKey(e); return; }
    if (L3.replay && (code === 'Escape' || code === 'KeyY' || code === 'Space')) { e.preventDefault(); stopReplay(); return; }
    if (gameKey && free && !L3.paused && skipBeat()) { e.preventDefault(); return; }
    // The final whistle: Enter plays another quick game, or goes back to the season.
    if ((code === 'Enter' || code === 'NumpadEnter') && S.game.final && free) {
      const go = document.querySelector('.ov-final .btn.primary');
      if (go) { e.preventDefault(); go.click(); return; }
    }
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
    if (code === 'KeyH' && !L3.lp) { e.preventDefault(); S.csFold = !S.csFold; savePrefs(); render(); return; }
    // Only while the call sheet is up: a T mashed to throw the ball away as the whistle blows
    // must not burn a timeout.
    if (code === 'KeyT' && !L3.lp && !L3.replay) { e.preventDefault(); if (L3.flow === 'PLAY_SELECTION') userTimeout(); return; }
    if (code === 'KeyX' && !L3.lp) { e.preventDefault(); S.csAll = !S.csAll; S.csFold = false; render(); return; }
    if (code === 'KeyB' && !L3.lp) { e.preventDefault(); S.runFlip = !S.runFlip; render(); return; }
    if (code === 'Escape') {
      if (S.menuOpen || S.detailsOpen) { S.menuOpen = false; S.detailsOpen = false; render(); return; }
      if (L3.paused || L3.lp?.phase === 'live') { e.preventDefault(); togglePause(); return; }
      if (L3.lp?.phase === 'pre' && !S.coachDown) { recall(); return; }
      // Between plays: back to the categories from a category's cards, else pause the call
      // sheet (and its play clock).
      if (!L3.lp && !L3.replay && L3.flow === 'PLAY_SELECTION' && !L3.paused && csBack()) { e.preventDefault(); return; }
      if (!L3.lp && !L3.replay && L3.flow === 'PLAY_SELECTION') { e.preventDefault(); togglePause(); return; }
    }
  }
  // Call keys on the play sheet, only while no play is lined up or live.
  if (!L3.lp && !L3.replay && !FILM.open && !L3.paused && down && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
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
  if (isPaused()) { e.preventDefault(); return; }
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
  lp.control = p; lp.manual = false;
  clearInput();
  return true;
}

function bindTouch(root) {
  const stick = root.querySelector('#stick');
  let origin = null;
  stick.addEventListener('pointerdown', (e) => { origin = { x: e.clientX, y: e.clientY, id: e.pointerId }; stick.setPointerCapture(e.pointerId); });
  stick.addEventListener('pointermove', (e) => {
    if (!origin || e.pointerId !== origin.id) return;
    const dx = (e.clientX - origin.x) / 40, dy = (e.clientY - origin.y) / 40;
    L3.stick = { up: Math.max(-1, Math.min(1, -dy)), right: Math.max(-1, Math.min(1, dx)) };
    stick.firstElementChild.style.transform = `translate(${Math.max(-1, Math.min(1, dx)) * 22}px, ${Math.max(-1, Math.min(1, dy)) * 22}px)`;
  });
  const end = () => { origin = null; L3.stick = null; stick.firstElementChild.style.transform = ''; };
  stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
  // Each button is held like its key: a receiver's number tapped is a touch pass and held is a
  // bullet, and Sprint runs for as long as it is held. Lob arms the next number as a lob.
  const touchPad = root.querySelector('#touch');
  root.querySelectorAll('[data-key]').forEach((b) => {
    const key = b.dataset.key;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (isPaused()) return;
      try { b.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
      if (key.startsWith('Digit') && touchPad.classList.contains('lob')) { L3.lob = key; touchPad.classList.remove('lob'); }
      L3.edges.add(key); L3.keys.add(key);
    });
    const up = () => L3.keys.delete(key);
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  });
  root.querySelectorAll('[data-touch]').forEach((b) => b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const act = b.dataset.touch;
    if (act === 'lob') touchPad.classList.toggle('lob');
    if (act === 'pause') togglePause();
    if (act === 'camera') cycleCamera();
  }));
}

// What the touch pad shows: nothing between plays, only Pause while you watch the AI run your
// call, the throw buttons once the quarterback has the ball and can throw, the ball carrier's
// and defender's moves otherwise.
function touchMode(lp) {
  if (!lp || lp.phase === 'dead') return 'idle';
  const c = lp.control;
  if (lp.phase === 'live' && !c) return 'watch';
  if (lp.phase !== 'pre' && c?.side === 'off' && c.slot === 'QB' && lp.ball.holder === c && lp.kind === 'pass' && !lp.thrown && !lp.windup && lp.qbState !== 'run') return 'pass';
  return lp.phase === 'pre' ? 'pre' : 'run';
}
