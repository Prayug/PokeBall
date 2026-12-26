// The practice field: an interactive tutorial in seven short exercises, played on the real 3D
// field with real plays. One instruction at a time, the key it needs lit up on the strip at the line
// or in the row of keys (which stays up for the whole of practice), and the next instruction only once
// the player has done it. Every key it names comes from the control registry (controls.js), so the tutorial
// never teaches a key that does something else. Started from Quick play, the controls card or the
// game menu; skippable, replayable, and it never touches a league.
import { S, savePrefs } from '../state.js';
import { render } from '../app.js';
import { esc } from '../ui.js';
import { TOUCH, keyFor, keycap } from '../controls.js';
import { hideBanner } from './broadcast.js';
import { L3, recall, stage } from './live3d.js';
import { doCall, userSide } from './game.js';
import { csReset } from './callsheet.js';

// (back: which game waits for practice to be over, a quick one or the franchise's, if any. fromGame: whether
// practice was opened from that game's menu, and so leads back into it.)
export const TUT = { on: false, back: null, fromGame: false, ex: 0, sub: 0, tries: 0, prepped: -1, passed: -1, msg: '', msgUntil: 0, nextAt: 0, ctl0: null, holdT: 0, done: false, playNo: -1, callAt: 0 };

// The key for a step, or on a touch screen the button (or the stick) that stands for it. (The page shows a
// gamepad's button instead of the key while one is in use, and by() does the same with the words round it.)
const THUMB = { action: 'the red button', move: 'the stick', throw: 'his number', switch: 'Switch', spin: 'Spin', truck: 'Truck' };
const k = (id) => (TOUCH ? `<b>${THUMB[id] ?? ''}</b>` : keycap(keyFor(id), keyFor(id, 'pad')));
const by = (kb, pad = '') => `<span class="kb">${kb}</span><span class="pd">${pad}</span>`;
// He was in on the tackle: his own, or close by when a teammate got there first (each try that
// fails lets him be a little farther off, so nobody is stuck here).
const inOn = (lp) => { const t = lp.end?.tackler, c = lp.control, r = lp.carrier; return !!t && !!c && (t === c || (!!r && Math.hypot(c.x - r.x, c.y - r.y) < 2.6 + 1.5 * TUT.tries)); };
// How far the yellow line is when the exercise is about reaching it: a yard closer after each try
// that came up short. And whether he got the ball there.
const lineAt = () => Math.max(1, 4 - TUT.tries);
const madeIt = (lp) => (lp.result?.yards ?? 0) >= lineAt() || lp.end?.how === 'td';
// Each exercise: which side of the ball, the call lined up for you (none: you pick it), what the
// other side calls against it (always the same: a run to chase, a plain defense to run and throw
// at), how far the yellow line is (10 yards, unless it says), what there is to add once it is done, and its steps. A
// step's `done(lp, T)` says when the player has done it; `fail(lp)` sends the exercise back to the start with a word on why.
const EXERCISES = [
  { title: 'Call a play and snap', side: 'off', call: null, vs: 'base', steps: [
    { text: () => (TOUCH ? 'Tap a play to call it. The best call for this down is marked.' : `Pick a play ${by('by its number', 'with the D-pad')}, or press ${k('fits')} for the best call.`), keys: ['pick', 'fits'], done: (lp) => !!lp && !lp.kick },
    { text: () => `You are lined up. Press ${k('action')} to snap the ball.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => 'Watch the play through: your team plays this one by itself.', keys: [], done: (lp) => !lp || lp.phase === 'dead' },
  ] },
  { title: 'Move the ball carrier', side: 'off', call: 'inside_run', vs: 'base', steps: [
    { text: () => `A run is lined up for you. Press ${k('action')} to snap.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => `Take the handoff and steer the runner with ${k('move')}${TOUCH ? '. Push it to the rim to sprint.' : `${by(' (or the arrows)')}. Hold ${k('sprint')} to sprint.`} Straight ahead he looks for the hole himself.`, keys: ['move', 'sprint'],
      done: (lp, T, dt) => { const c = lp?.control; if (c?.carrier && lp.manual) T.holdT += dt; return T.holdT > 1.2; }, fail: (lp) => lp?.phase === 'dead' && 'The play ended before you took the wheel. Snap and steer this time.' },
  ] },
  { title: 'Reach the yellow line', side: 'off', call: 'inside_run', vs: 'prevent', toGo: lineAt, says: 'Every time you make it you get four new tries.', steps: [
    { text: () => `Bring the ball past the yellow line: you get four tries. Press ${k('action')} to snap.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => `The yellow line is ${lineAt() === 1 ? 'one yard' : `${lineAt()} yards`} away: steer the runner past it with ${k('move')}.`, keys: ['move', 'sprint'],
      done: (lp) => lp?.phase === 'dead' && madeIt(lp), fail: (lp) => lp?.phase === 'dead' && !madeIt(lp) && 'Stopped short of the yellow line. In a game you would have three more tries.' },
  ] },
  { title: 'Throw to a receiver', side: 'off', call: 'slant', vs: 'cover3', steps: [
    { text: () => `A pass play is lined up. Press ${k('action')} to snap.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => `Each receiver has a ${TOUCH ? 'number' : by('number', 'button')}: green is open, yellow is close, red is covered. Press ${k('throw')} to throw to him: tap for a soft pass, hold for a bullet.`, keys: ['throw'],
      done: (lp) => !!lp?.thrown && !lp.thrown.away, fail: (lp) => lp?.phase === 'dead' && !lp.thrown && 'No throw that time. Snap, then throw to one of your receivers.' },
    { text: () => 'Nice throw. Let the play finish.', keys: [], done: (lp) => !lp || lp.phase === 'dead' },
  ] },
  { title: 'Switch players', side: 'def', call: 'cover3', vs: 'outside_run', steps: [
    { text: () => `You are on defense, controlling the ringed player. ${TOUCH ? 'Tap a defender' : `Press ${k('switch')}${by(' (or click a defender)')}`} to take over another one.`, keys: ['switch'],
      done: (lp, T) => { if (!lp) return false; if (T.ctl0 == null && lp.control) T.ctl0 = lp.control; return !!lp.control && T.ctl0 != null && lp.control !== T.ctl0; } },
    { text: () => `Now press ${k('action')} to start. ${k('switch')} then jumps to the defender nearest the ball.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => 'Play it out.', keys: [], done: (lp) => !lp || lp.phase === 'dead' },
  ] },
  { title: 'Make a tackle', side: 'def', call: 'base', vs: 'inside_run', steps: [
    { text: () => `Press ${k('action')} to start the play.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => `Chase the ball carrier with ${k('move')}. ${k('switch')} jumps closer, ${k('action')} dives at him.`, keys: ['move', 'switch', 'action'],
      done: (lp) => lp?.phase === 'dead' && inOn(lp),
      fail: (lp) => lp?.phase === 'dead' && !inOn(lp) && (lp.end?.tackler ? 'A teammate made that tackle. Get to the ball this time.' : 'He got away. Try again.') },
  ] },
  { title: 'Use a special move', side: 'off', call: 'inside_run', vs: 'base', steps: [
    { text: () => `Press ${k('action')} to snap.`, keys: ['action'], done: (lp) => lp && lp.phase !== 'pre' },
    { text: () => `Beat a tackler: ${k('action')} jukes (steps aside), ${k('spin')} ${TOUCH ? 'turns past him' : 'spins'}, ${k('truck')} ${TOUCH ? 'runs him over' : 'trucks (runs him over)'}. Heavy Pokémon truck best, quick ones juke.`, keys: ['action', 'spin', 'truck'],
      done: (lp) => !!lp?.control?.carrier && lp.manual && lp.events.some((e) => ['juke', 'spin', 'truck'].includes(e.kind) && e.who === lp.control),
      fail: (lp) => lp?.phase === 'dead' && 'No move that time. Snap, take the ball and use one of the three moves.' },
  ] },
];
export const TUT_STEPS = EXERCISES.length;

export function tutorialOn() { return TUT.on && !!S.gameMeta?.tutorial; }
export function beginTutorial(back = TUT.back, fromGame = TUT.fromGame) {
  // (You play every snap of practice yourself. The mode you had before comes back when you leave it, or
  // close the page on it: see savePrefs.)
  S.modeKept ??= [S.coach, S.watch, S.spectate]; S.coach = S.watch = S.spectate = false; TUT.back = back; TUT.fromGame = !!back && fromGame;
  Object.assign(TUT, { on: true, ex: 0, sub: 0, tries: 0, prepped: -1, passed: -1, msg: '', msgUntil: 0, nextAt: 0, ctl0: null, holdT: 0, done: false, playNo: -1 });
}
export function endTutorial(left = false) {
  if (left && S.modeKept) [S.coach, S.watch, S.spectate] = S.modeKept;
  S.modeKept = null; TUT.on = false; S.seenTutorial = true; savePrefs();
}
export function skipExercise() { if (!TUT.on) return; advance(true); }
export function restartTutorial() { beginTutorial(); render(); }
// Between two exercises, and until the play of this one has been called for you, there is nothing
// to do yet: the last play still on the field says nothing about this exercise, no call sheet
// comes up, and the card says so. (Nor does one come up behind the last card.)
const waiting = () => TUT.prepped !== TUT.ex || (!!EXERCISES[TUT.ex]?.call && !L3.lp);
export const tutorialSets = () => tutorialOn() && waiting();
export const tutorialVs = () => (tutorialOn() ? EXERCISES[TUT.ex]?.vs : null) ?? null;

// The practice situation for an exercise: 1st down at your own 35, your side on offense or
// defense, the clock stopped and plenty of it, and (when the exercise has one) the play called.
function prepare() {
  const g = S.game, ex = EXERCISES[TUT.ex];
  if (!g || !ex) return;
  const us = userSide();
  Object.assign(g, { phase: 'play', kick: null, pending: null, down: 1, toGo: ex.toGo?.() ?? 10, spot: 35, poss: ex.side === 'off' ? us : 1 - us, quarter: 1, clock: 900, clockRunning: false, final: false });
  L3.preview = null; L3.spots = null; L3.pclock = 40; L3.resetUntil = 0;
  csReset(); S.csFold = false; S.psPick = null;
  TUT.prepped = TUT.ex; TUT.sub = 0; TUT.ctl0 = null; TUT.holdT = 0; TUT.playNo = g.playNo; TUT.failMsg = '';
  TUT.callAt = 0;
  hideBanner();
  if (!ex.call) render();
}
function say(msg, ms = 2200) { TUT.msg = msg; TUT.msgUntil = performance.now() + ms; }
function advance(skipped = false) {
  if (!skipped) TUT.passed = TUT.ex;
  TUT.ex++; TUT.sub = 0; TUT.tries = 0; TUT.prepped = -1; TUT.msg = '';
  if (TUT.ex >= EXERCISES.length) { TUT.done = true; TUT.ex = EXERCISES.length; S.seenTutorial = true; savePrefs(); }
  render();
}
// The exercise just passed: the card stays with it, and names the next one, until the teams stand
// at the line for that. (The good word used to stand under the title of the one not done yet.)
const passed = () => (TUT.sub >= EXERCISES[TUT.ex].steps.length ? TUT.ex : TUT.passed === TUT.ex - 1 && waiting() && !TUT.tries ? TUT.passed : -1);

// Called every frame by the game loop: set up the exercise between plays, then watch for each
// step, and move on (or start the exercise over) when the play has settled.
export function tutorialTick(dt, now) {
  // (An open menu holds practice up: the next exercise lining up used to shut it.)
  if (!tutorialOn() || TUT.done || S.menuOpen) return;
  const lp = L3.lp, ex = EXERCISES[TUT.ex];
  if (!ex) return;
  if (TUT.nextAt) { if (now < TUT.nextAt) return; TUT.nextAt = 0; advance(); return; }
  // A play still lined up from the exercise before (skipped at the line): send it back first.
  if (lp?.phase === 'pre' && TUT.prepped !== TUT.ex) { recall(); return; }
  // Between plays: line up this exercise's situation once, without waiting for the walk back.
  if (!lp && (L3.flow === 'PLAY_SELECTION' || L3.flow === 'RESET_FORMATION') && TUT.prepped !== TUT.ex) { prepare(); return; }
  if (TUT.prepped !== TUT.ex) return;
  // A play that ended with the exercise unfinished: run it again.
  if (!lp && (L3.flow === 'PLAY_SELECTION' || L3.flow === 'RESET_FORMATION') && S.game.playNo !== TUT.playNo && TUT.sub > 0) {
    say(TUT.failMsg || 'Let’s run that again.', 5000);
    TUT.prepped = -1; TUT.tries++;
    return;
  }
  // The exercise's play, called for the player as soon as the field is ready for it (keep offering
  // it until it takes). Both teams stand at the line at once: practice does not wait for a huddle.
  // (Taken back at the line, "Change play", it is called again and the exercise starts over.)
  if (ex.call && !lp && S.game.playNo === TUT.playNo && L3.flow === 'PLAY_SELECTION' && now >= TUT.callAt) { TUT.sub = 0; TUT.ctl0 = null; TUT.callAt = now + 300; L3.preview = null; L3.spots = null; doCall(ex.call); stage?.snapCamera(); }
  const step = ex.steps[TUT.sub];
  if (!step) return;
  if (step.done(lp, TUT, dt)) {
    TUT.sub++; TUT.msg = '';
    if (TUT.sub >= ex.steps.length) TUT.nextAt = now + 900;
    render();
    return;
  }
  const why = step.fail?.(lp);
  if (why && !TUT.failMsg) TUT.failMsg = why;
}

// The keys the current step teaches, lit up wherever they stand on the screen.
export function tutorialKeys() {
  if (!tutorialOn() || TUT.done) return [];
  return EXERCISES[TUT.ex]?.steps[TUT.sub]?.keys ?? [];
}

// The coach's card under the scoreboard: the exercise, its one instruction, the progress, and
// skip / replay / leave.
export function tutorialHtml() {
  if (!tutorialOn()) return '';
  if (TUT.done) {
    return `<div class="tut" role="status"><span class="tut-eyebrow">Practice complete</span><b class="tut-title">You know the controls</b>
      <p class="tut-text">In a game a short prompt reminds you the first times you need them. The full list is in the menu${TOUCH ? '' : `, or press ${k('help')}`}.</p>
      <div class="actions"><button class="btn primary" data-act="tutquick">${TUT.back ? 'Back to your game' : 'Play a real game'}</button><button class="btn" data-act="tutrestart">Practice again</button><button class="btn" data-act="tutexit">Main menu</button></div></div>`;
  }
  const was = passed(), at = was < 0 ? TUT.ex : was, ex = EXERCISES[at], next = EXERCISES[at + 1];
  const msg = TUT.msg && performance.now() < TUT.msgUntil ? TUT.msg : '', step = ex.steps[TUT.sub];
  const dots = EXERCISES.map((_, i) => `<i class="${i < at || i === was ? 'done' : i === at ? 'on' : ''}"></i>`).join('');
  return `<div class="tut" role="status" aria-live="polite">
    <span class="tut-eyebrow">Practice ${at + 1} of ${EXERCISES.length}<span class="tut-dots" aria-hidden="true">${dots}</span></span>
    <b class="tut-title">${esc(ex.title)}</b>
    ${was >= 0 ? `<p class="tut-text"><b class="tut-ok">Done!</b>${ex.says ? ` ${ex.says}` : ''}${next ? ` Next: ${esc(next.title)}` : ''}</p>`
    // (After a miss the word on why stands first, and what he has read already is not said again.)
    : `${msg ? `<p class="tut-msg">${esc(msg)}</p>` : ''}<p class="tut-text">${waiting() ? 'The teams are lining up.' : msg && step.keys[0] === 'action' ? `Press ${k('action')} to ${ex.side === 'off' ? 'snap' : 'start'} again.` : step.text()}</p>`}
    <div class="tut-acts"><button class="btn" data-act="tutskip" ${was >= 0 ? 'disabled' : ''}>Skip<span> this one</span></button><button class="btn" data-act="tutexit">Leave<span> practice</span></button></div></div>`;
}
