// The play-call sheet: which calls are on it, their keys and tabs, the formation and front
// picks, and the AI's own formation choices.
import { DEF_PLAYS, OFF_PLAYS, SCHEME, TEMPOS, clockLean, clockText, convertLean, defenseWeights, downText, fgDistance, fgOdds, justStopped, lastSnap, nm, offenseLean, onsideLean, passWeights, runWeights, xpOdds } from '../engine.js';
import { CALL_FRONT, DEF_FORMATIONS, FORMATIONS, PLAY_FORMATION } from '../live.js';
import { formationsFor } from '../formations.js';
import { ART_COLORS, diagram, firstLook, runSideName } from '../playbook.js';
import { render } from '../app.js';
import { S, netGame, savePrefs } from '../state.js';
import { edgeRow, esc, powersRow } from '../ui.js';
import { SCHEMES, schemePlay } from '../coach.js';
import { tempoFor, twoPlayer, userSide } from './game.js';
import { tutorialKeys, tutorialOn } from './tutorial.js';
import { tendencyFit, tendencyLines, typeEdges } from '../scout.js';
import { HOT_ROUTES, audibles, canFlip, hotCandidates, motionCandidates } from '../live/presnap.js';
import { RECEIVERS } from '../live.js';
import { BIND, keyFor, keycap } from '../controls.js';
import { flagText } from '../broadcast.js';

// Play families for the call sheet: a short label and a colored edge per group.
const DEF_GROUPS = [['front', 'Man', ['base', 'cover1_robber', 'cover2_man', 'man_press', 'goal_line']],
  ['cover', 'Zone', ['cover2', 'tampa2', 'cover3', 'cover4', 'cover6', 'prevent']],
  ['blitz', 'Pressure', ['run_blitz', 'pass_blitz', 'mug', 'nickel_blitz', 'fire_zone', 'creeper', 'cover0']]];
// Number keys for the visible calls in order. A punt and a field goal have a letter besides, on any
// page of the sheet.
const CALL_KEYS = [['Digit1', '1'], ['Digit2', '2'], ['Digit3', '3'], ['Digit4', '4'], ['Digit5', '5'], ['Digit6', '6'],
  ['Digit7', '7'], ['Digit8', '8'], ['Digit9', '9'], ['Digit0', '0'], ['Minus', '-']];
export const KICK_KEYS = { punt: ['KeyP', 'P'], fg: ['KeyF', 'F'] };

// What you called on your last snaps on this side of the ball.
const lately = (g) => { const us = userSide(), off = g.poss === us; return g.log.filter((e) => e.off && e.def && e.down && (e.team === us) === off).slice(-8).map((e) => (off ? e.off : e.def)); };
// The calls of one of the AI's own tables, the best for this down first: by its weights, less for
// what you called lately, and in turn among those about as good. The weights alone hardly change
// from one first down to the next, and the same three cards every time are no choice. A pass that
// usually comes up short of what third or fourth down asks for goes to the back. (Nothing is
// rolled: the sheet is drawn many times while you look at it and has to come out the same.)
const USUAL = { screen: 5, short: 7, mid: 13, deep: 25 };  // yards, when a pass of this depth is caught
function ranked(g, w, keys) {
  const used = lately(g), need = g.phase === 'play' && g.poss === userSide() && g.down >= 3 ? g.toGo : 0, v = {};
  for (const k of keys) if (w[k] > 0) v[k] = w[k] / (1 + 0.6 * used.filter((c) => c === k).length) * (USUAL[OFF_PLAYS[k]?.depth] < need ? 0.15 : 1);
  const list = Object.keys(v).sort((a, b) => v[b] - v[a]), near = list.filter((k) => v[k] >= v[list[0]] * 0.85).length;
  const turn = near ? (g.playNo ?? 0) % near : 0;
  return [...list.slice(turn, near), ...list.slice(0, turn), ...list.slice(near)];
}

// The calls on the sheet right now, grouped, each with its key. Also marks the one that fits:
// what the other team's tendencies on downs like this point to (with why), or, until there is
// enough of a pattern (and once you have called that twice of late), the best of the AI's own
// tables, read without rolling g.rng.
export function callSheet(g) {
  const pen = g.phase === 'penalty';
  // After a flag the side it was against picks; the call sheet is theirs on either side of the ball.
  const onOff = pen ? g.pending?.offended === userSide() : g.poss === userSide();
  const heaviest = (w, keys) => ranked(g, w, keys)[0];
  let groups, fit, settled = false;  // settled: the situation makes the call, whatever they tend to do
  if (pen) {
    groups = onOff ? [['penalty', 'Flag', ['accept', 'decline']]] : [];
    fit = g.pending?.aiAccept ? 'accept' : 'decline';
  } else if (onOff && g.phase === 'pat') {
    // The try: kick the extra point, or any run or pass from the 2 for two.
    const kind = (k) => OFF_PLAYS[k].kind;
    const runs = Object.keys(OFF_PLAYS).filter((k) => kind(k) === 'run'), passes = Object.keys(OFF_PLAYS).filter((k) => kind(k) === 'pass');
    groups = [['kick', 'Try', ['xp']], ['run', 'Run for two', runs], ['pass', 'Pass for two', passes]];
    fit = convertLean(g) === 'xp' ? 'xp' : heaviest(passWeights(g), passes);
    settled = true;
  } else if (onOff && g.phase === 'kickoff') {
    groups = [['kick', 'Kickoff', ['kick_deep', 'onside']]];
    fit = onsideLean(g, g.kick?.kicker ?? g.poss) ? 'onside' : 'kick_deep';
  } else if (onOff) {
    const fg = fgDistance(g);
    const kind = (k) => OFF_PLAYS[k].kind;
    const shown = Object.keys(OFF_PLAYS).filter((k) => !['xp', 'kickoff'].includes(kind(k)) && ((kind(k) !== 'punt' && kind(k) !== 'fg') || g.down === 4 || (kind(k) === 'fg' && fg <= 60)));
    groups = [['run', 'Run', shown.filter((k) => kind(k) === 'run')], ['pass', 'Pass', shown.filter((k) => kind(k) === 'pass')],
      ['kick', 'Kicking', shown.filter((k) => kind(k) === 'punt' || kind(k) === 'fg')], ['clock', 'Clock', shown.filter((k) => kind(k) === 'spike' || kind(k) === 'kneel')]];
    const lean = offenseLean(g), cl = clockLean(g);
    if (cl) fit = cl;
    else if (typeof lean === 'string') fit = shown.includes(lean) ? lean : null;
    else fit = lean >= 0.5 ? heaviest(passWeights(g), groups[1][2]) : heaviest(runWeights(g), groups[0][2]);
    // (Nor is the last throw of a half or the game the place for an old favorite: see lastSnap.)
    settled = !!fit && (!!cl || typeof lean === 'string' || lastSnap(g));
  } else {
    groups = DEF_GROUPS;
    fit = heaviest(defenseWeights(g), Object.keys(DEF_PLAYS));
  }
  const shown = new Set(groups.flatMap(([, , ks]) => ks));
  // (An extra point, a punt on fourth and long or a kneel to end it is not outvoted by the
  // coverage they like on early downs.)
  // (Nor is what they like to throw on it a reason on the fourth down they kick on.)
  const lean = !onOff && g.phase === 'play' && g.down === 4 ? offenseLean(g) : null, kick = typeof lean === 'string';
  const tf = settled || kick ? null : tendencyFit(g, userSide());
  const seen = tf && shown.has(tf.call) && lately(g).filter((c) => c === tf.call).length < 2;
  if (seen) fit = tf.call;
  const why = kick ? `They will most likely ${lean === 'fg' ? 'try the field goal' : 'punt'}` : seen ? tf.why : null;
  let n = 0;
  const keyed = groups.filter(([, , ks]) => ks.length).map(([fam, label, ks]) => [fam, label, ks.map((k) => {
    const key = KICK_KEYS[k] && onOff ? KICK_KEYS[k] : CALL_KEYS[n++];
    return { call: k, code: key?.[0], label: key?.[1] };
  })]);
  return { onOff, groups: keyed, fit, why };
}

// The two calls a key away on the sheet: the one that fits the down (Enter) and your last call
// from this side of the ball (R), each only when it is on the sheet now.
export function quickCalls(g) {
  const { onOff, groups, fit } = callSheet(g);
  const on = new Set(groups.flatMap(([, , cs]) => cs.map((c) => c.call)));
  const again = g.phase === 'play' ? S.lastCall?.[`${userSide()}:${onOff ? 'off' : 'def'}`] : null;
  return { fit: on.has(fit) ? fit : null, again: again && on.has(again) ? again : null };
}
// Clock and field-position shortcuts for your offense: backed up inside your own 5, a safe call
// (the sneak, straight ahead behind the center) and the kneel, which never loses more than a
// yard and so can't take a safety; with the clock running late in a half, the spike.
export function clockShortcuts(g) {
  if (g.phase !== 'play' || g.poss !== userSide() || twoPlayer()) return [];
  const out = [];
  if (g.spot <= 5) out.push({ call: 'qb_sneak', label: 'QB Sneak', title: 'Backed up: a sneak behind the center rarely loses ground' });
  // (Late in the game nobody who is behind runs the clock out, and nobody ahead stops it.)
  const late = lateInHalf(g), lead = g.quarter >= 4 ? g.score[g.poss] - g.score[1 - g.poss] : 0;
  if (g.spot <= 5 || (late && lead >= 0)) out.push({ call: 'kneel', label: 'Run the clock (Kneel)', key: 'K', title: 'Take a knee: a yard at most, never a safety, and the clock runs' });
  if (late && lead <= 0 && g.clockRunning && g.down < 4) out.push({ call: 'spike', label: 'Stop the clock (Spike)', title: 'It costs the down' });
  return out;
}
// The last two minutes of a half, when the clock is part of the call.
const lateInHalf = (g) => (g.quarter === 2 || g.quarter >= 4) && g.clock <= 120;

// Formations: the offense picks one for its call (or leaves it to the play's own), the defense
// picks its front (or leaves it to the call's). An AI side mixes its looks.
export function formFor(call) {
  const ok = formationsFor(call);
  if (!ok.length) return null;
  return S.formPick && ok.includes(S.formPick) ? S.formPick : PLAY_FORMATION[call];
}
export function frontFor(call) { return S.frontPick ?? CALL_FRONT[call] ?? '43'; }
// The AI's pick is a fixed function of the game and the play number (not Math.random), so a
// game started from the same seed lines up the same way every time.
function aiRoll(call) {
  const g = S.game;
  let h = ((g?.seed ?? 1) ^ Math.imul((g?.playNo ?? 0) + 1, 0x9E3779B1)) >>> 0;
  for (let i = 0; i < call.length; i++) h = Math.imul(h ^ call.charCodeAt(i), 0x85EBCA6B) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0xC2B2AE35) >>> 0; h ^= h >>> 13;
  return (h >>> 0) / 2 ** 32;
}
export function aiFormation(call) {
  const ok = formationsFor(call);
  if (!ok.length) return null;
  const r = aiRoll(call);
  return r < 0.6 ? PLAY_FORMATION[call] : ok[Math.floor(((r - 0.6) / 0.4) * ok.length) % ok.length];
}
export function aiFront(call) {
  if (call === 'goal_line') return 'goal';
  const r = aiRoll(call);
  return r < 0.7 ? CALL_FRONT[call] : ['43', 'nickel'][Math.floor(((r - 0.7) / 0.3) * 2) % 2];
}
export function cycleForm(onOff) {
  const keys = [null, ...Object.keys(onOff ? FORMATIONS : DEF_FORMATIONS)];
  const k = onOff ? 'formPick' : 'frontPick';
  S[k] = keys[(keys.indexOf(S[k] ?? null) + 1) % keys.length];
  render();
}

// The 3D game's play-call panel, in three steps like a console football game:
//   0. the first view: three suggested plays, the best of them in gold (Enter calls it), and the
//      one door to all the others
//   1. the playbook: a category (Run, Short pass, ... Special teams, Recent), only the ones this
//      down can use, and every play in one list (X, from any step)
//   2. a play: four cards of that category at a time, each with its diagram, formation and what
//      it beats; the arrows turn the page and move on to the next category, Esc goes back
//   3. the play lined up at the line (adjustHtml, and the strip in game.js)
// Every call keeps a key: number keys pick a card or a category, P and F punt and kick on any step.
export const CS_PAGE = 4;
const CS_TABS_OFF = [['run', 'Run', ['inside_run', 'outside_run', 'power', 'counter', 'trap', 'toss', 'sweep', 'jet_sweep', 'dive', 'draw']],
  ['qbrun', 'QB run', ['read_option', 'rpo_bubble', 'qb_power', 'qb_draw', 'qb_sneak']],
  ['short', 'Short pass', ['slant', 'out', 'stick', 'snag', 'curl_flat', 'mesh', 'screen', 'bubble']],
  ['mid', 'Medium pass', ['curl', 'smash', 'dagger', 'drive', 'levels', 'flood', 'y_cross', 'te_seam', 'pa_boot']],
  ['deep', 'Deep pass', ['four_verts', 'post', 'post_wheel', 'pa_deep', 'yankee']],
  ['trick', 'Trick plays', ['flea_flicker', 'hb_pass', 'reverse', 'philly', 'fake_punt', 'fake_fg']], ['clock', 'Clock', ['spike', 'kneel']],
  ['penalty', 'Flag', ['accept', 'decline']], ['kick', 'Special teams', ['punt', 'coffin_punt', 'fake_punt', 'fg', 'fake_fg', 'xp', 'kick_deep', 'onside']]];
const CS_TABS_DEF = [['front', 'Man coverage', DEF_GROUPS[0][2]], ['cover', 'Zone coverage', DEF_GROUPS[1][2]], ['blitz', 'Pressure', DEF_GROUPS[2][2]]];
// What each category is for, on its tile.
const CAT_HINT = { run: 'Hand it off', qbrun: 'The quarterback keeps it', short: 'Quick throws, 0 to 9 yards',
  mid: 'Throws of 10 to 18 yards', deep: 'Long throws, all or nothing', trick: 'Fakes and surprises', clock: 'Stop it or let it run', penalty: 'Take it or leave it', kick: 'Punt, field goal and fakes',
  front: 'Each guards one receiver', cover: 'Each guards an area', blitz: 'Extra men at the quarterback', all: 'All of them in one list' };
const recentKey = (onOff) => `${userSide()}:${onOff ? 'off' : 'def'}`;
// Remember a call for the Recent category (most recent first, four at most).
export function noteRecent(call, onOff) {
  const k = recentKey(onOff), list = ((S.recentCalls ??= {})[k] ??= []);
  const i = list.indexOf(call);
  if (i >= 0) list.splice(i, 1);
  list.unshift(call);
  list.length = Math.min(list.length, 4);
  if (onOff && !twoPlayer() && !tutorialOn() && (S.lessons.tries ?? 0) < TRIES) { S.lessons.tries = (S.lessons.tries ?? 0) + 1; savePrefs(); }
}

// What a play is good and bad against, from the engine's own coverage table (SCHEME): the
// defenses that give its route depth (or its run lanes) the most room, and the ones that take
// it away. Of a defensive call, from its own row, what it gives up.
const DEPTH_WORD = { screen: 'screens', short: 'short passes', mid: 'medium passes', deep: 'deep passes', run: 'runs' };
const schemeRow = (k) => SCHEME[k] ?? SCHEME[DEF_PLAYS[k]?.sim] ?? SCHEME[DEF_PLAYS[k]?.like] ?? null;
export function playGuide(call, onOff) {
  if (onOff) {
    const p = OFF_PLAYS[call];
    if (!p || !['run', 'pass'].includes(p.kind)) return null;
    const col = p.kind === 'run' ? 'run' : p.depth;
    const rows = Object.keys(DEF_PLAYS).filter((k) => k !== 'goal_line').map((k) => [k, schemeRow(k)?.[col] ?? 0]);
    const beats = rows.filter(([, v]) => v >= 2).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => DEF_PLAYS[k].name);
    const risky = rows.filter(([, v]) => v <= -2).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([k]) => DEF_PLAYS[k].name);
    return { good: beats.length ? `Good against ${beats.join(' and ')}` : '', bad: risky.length ? `Risky against ${risky.join(' and ')}` : '' };
  }
  const r = schemeRow(call);
  if (!r) return null;
  const cols = ['run', 'screen', 'short', 'mid', 'deep'].map((c) => [c, r[c]]);
  const gives = cols.filter(([, v]) => v >= 3).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => DEPTH_WORD[c]);
  return { good: '', bad: gives.length ? `Gives up ${gives.join(' and ')}` : '' };
}

// The calls to suggest: the one that fits the down first, then the best of the others by the AI's
// own weights for this situation, and your scheme's plays; each with why.
function recommended(g, onOff, byCall, fit, why) {
  const out = [], seen = new Set();
  const add = (call, reason) => { if (call && byCall.has(call) && !seen.has(call) && out.length < CS_PAGE) { seen.add(call); out.push({ ...byCall.get(call), reason }); } };
  add(fit, why ? `Fits: ${why}` : 'Fits the down');
  // Fourth down is a choice between going for it and kicking: the kick that makes sense from
  // here is always one of the first three.
  if (onOff && g.phase === 'play' && g.down === 4) add(byCall.has('fg') && fgOdds(g) >= 0.35 ? 'fg' : 'punt', '');
  const heaviest = (w, keys) => ranked(g, w, keys.filter((k) => byCall.has(k)));
  // The try: the kick, and the best run and pass from the 2.
  if (onOff && g.phase === 'pat') for (const c of ['xp', heaviest(runWeights(g), Object.keys(OFF_PLAYS))[0], heaviest(passWeights(g), Object.keys(OFF_PLAYS))[0]]) add(c, '');
  if (onOff && g.phase === 'play') {
    const lean = offenseLean(g);
    const passFirst = typeof lean === 'number' && lean >= 0.5;
    const runs = heaviest(runWeights(g), Object.keys(OFF_PLAYS)), passes = heaviest(passWeights(g), Object.keys(OFF_PLAYS));
    const [first, second] = passFirst ? [passes, runs] : [runs, passes];
    add(first[0], 'Strong call for this down');
    add(second[0], `Best ${passFirst ? 'run' : 'pass'} here`);
    const coach = g.teams[userSide()].coach;
    for (const c of [...first, ...second]) if (schemePlay(coach, c)) add(c, `${SCHEMES[coach].name} play`);
    add(first[1], 'Also fits'); add(second[1], 'Also fits');
  } else if (!onOff) {
    const w = defenseWeights(g);
    for (const c of heaviest(w, Object.keys(DEF_PLAYS))) add(c, 'Strong call against this down');
  }
  return out;
}

// The sheet's categories and where you are in it. level 1 is the category tiles, 2 a
// category's cards (S.csTab), 'all' the expanded grid, 'scout' the matchups. Keys: digits for what
// is on the page, from 1, and letters for the kicks at any level.
export function csTabs(g) {
  const { onOff, groups, fit, why } = callSheet(g);
  const byCall = new Map(groups.flatMap(([fam, , cs]) => cs.map((c) => [c.call, { ...c, fam }])));
  const tabs = (onOff ? CS_TABS_OFF : CS_TABS_DEF).map(([k, label, calls]) => [k, label, calls.filter((c) => byCall.has(c)).map((c) => byCall.get(c))])
    .filter(([, , cs]) => cs.length);
  // Anything not placed in a tab (new plays) lands in the last one.
  const placed = new Set(tabs.flatMap(([, , cs]) => cs.map((c) => c.call)));
  for (const c of byCall.values()) if (!placed.has(c.call)) tabs[tabs.length - 1][2].push(c);
  // The clock calls only get a tile late in a half or backed up (they stay in the full grid).
  if (!S.csAll && !lateInHalf(g) && g.spot > 5) { const i = tabs.findIndex(([k]) => k === 'clock'); if (i >= 0 && tabs.length > 1) tabs.splice(i, 1); }
  // Recent ends the list, when there is more than one category to choose from.
  let rec = [];
  if (tabs.length > 1) {
    rec = recommended(g, onOff, byCall, fit, why);
    const recent = (S.recentCalls?.[recentKey(onOff)] ?? []).filter((c) => byCall.has(c)).map((c) => byCall.get(c));
    if (g.phase === 'play' && recent.length) tabs.push(['recent', 'Recent', recent]);
  }
  const single = tabs.length === 1;
  const cur = single ? tabs[0][0] : tabs.some(([k]) => k === S.csTab) ? S.csTab : null;
  // The first view: three suggested plays and the way into the full playbook (level 0). It is
  // skipped when there is only one category (a kickoff, a try, a flag) or nothing to suggest.
  const quick = quickPicks(rec);
  const level = S.csScout && g.phase === 'play' ? 'scout' : S.csAll ? 'all' : cur ? 2 : quick.length >= 2 && !S.csBook ? 0 : 1;
  const calls = cur ? tabs.find(([k]) => k === cur)[2] : [];
  const pages = Math.max(1, Math.ceil(calls.length / CS_PAGE));
  const page = Math.min(Math.max(0, S.csPage ?? 0), pages - 1);
  const pageCalls = (level === 0 ? quick : calls.slice(page * CS_PAGE, page * CS_PAGE + CS_PAGE))
    .map((c, i) => ({ ...c, code: CALL_KEYS[i][0], label: CALL_KEYS[i][1] }));
  const catKeys = tabs.map(([k], i) => ({ tab: k, code: CALL_KEYS[i]?.[0], label: CALL_KEYS[i]?.[1] }));
  const kicks = onOff ? [...byCall.values()].filter((c) => KICK_KEYS[c.call]).map((c) => ({ ...c, code: KICK_KEYS[c.call][0], label: KICK_KEYS[c.call][1] })) : [];
  return { onOff, tabs, fit, why, cur, level, single, page, pages, pageCalls, catKeys, kicks, hasQuick: quick.length >= 2 };
}
// The first view's three: the best of the suggestions, each a different kind of call where it can
// be (a run, a pass, and the best of the rest), so the three are a real choice.
const QUICK_N = 3;
function quickPicks(rec) {
  const out = [], kinds = new Set();
  const kindOf = (c) => (OFF_PLAYS[c.call]?.kind ?? defFam(c.call));
  for (const c of rec) if (out.length < QUICK_N && !kinds.has(kindOf(c))) { out.push(c); kinds.add(kindOf(c)); }
  for (const c of rec) if (out.length < QUICK_N && !out.includes(c)) out.push(c);
  return out;
}
// The key that does something on the call sheet right now: a category, a card, or a kick.
export function csKey(g, code) {
  const T = csTabs(g);
  const kick = T.kicks.find((c) => c.code === code);
  if (kick) return { call: kick.call };
  if (T.level === 0) { const c = T.pageCalls.find((k) => k.code === code); if (c) return { call: c.call }; return code === CALL_KEYS[T.pageCalls.length][0] ? { book: true } : null; }
  if (T.level === 1) { const c = T.catKeys.find((k) => k.code === code); return c ? { tab: c.tab } : null; }
  if (T.level === 2) { const c = T.pageCalls.find((k) => k.code === code); return c ? { call: c.call } : null; }
  return null;
}
export function csOpen(tab) { S.csTab = tab; S.csPage = 0; S.csAll = false; S.csFold = false; render(); }
// The full playbook from the suggested plays (its category tiles), and back; and every play in one
// list. (A page opens without the options of the page before.)
export function csBook(on = true) { S.csBook = on; S.csTab = null; S.csPage = 0; S.csAll = S.csMore = S.csFold = false; render(); }
export function csEvery() { S.csAll = !S.csAll; S.csMore = S.csFold = false; render(); }
// A new down starts on the first view: whatever was open for the last call is put away.
export function csReset() { S.csTab = null; S.csPage = 0; S.csBook = S.csAll = S.csMore = S.csScout = false; }
// Back to the categories from a category's cards (Esc, Backspace, B on a gamepad).
export function csBack() {
  const g = S.game;
  if (!g) return false;
  const T = csTabs(g);
  if (T.level === 'scout') { S.csScout = false; render(); return true; }
  if (T.level === 'all') { csEvery(); return true; }
  if (T.level === 1 && T.hasQuick) { S.csBook = false; render(); return true; }
  if (T.level !== 2 || T.single) return false;
  S.csTab = null; S.csPage = 0; S.csMore = false; render();
  return true;
}

const CAT_ICON = {
  all: '<path d="M4 6h16M4 12h16M4 18h16" fill="none" stroke-width="2.6"/>',
  recent: '<path d="M12 4a8 8 0 1 1-7.4 5" fill="none" stroke-width="2.4"/><path d="M3 4v6h6" fill="none" stroke-width="2.4"/><path d="M12 8v5l3 2" fill="none" stroke-width="2.4"/>',
  run: '<path d="M4 20 C8 14 10 10 12 4" fill="none" stroke-width="3"/><path d="M8 5l4-2 3 4" fill="none" stroke-width="3"/>',
  qbrun: '<circle cx="12" cy="17" r="3"/><path d="M12 14V4M8 8l4-4 4 4" fill="none" stroke-width="2.6"/>',
  short: '<path d="M4 18h6l6-6" fill="none" stroke-width="3"/><path d="M13 9h5v5" fill="none" stroke-width="3"/>',
  mid: '<path d="M5 20V10l10-5" fill="none" stroke-width="3"/><path d="M11 3l5 2-2 5" fill="none" stroke-width="3"/>',
  deep: '<path d="M6 21V3" fill="none" stroke-width="3"/><path d="M2 7l4-4 4 4" fill="none" stroke-width="3"/><path d="M16 21V8" fill="none" stroke-width="3" opacity=".6"/><path d="M12 12l4-4 4 4" fill="none" stroke-width="3" opacity=".6"/>',
  kick: '<path d="M5 20l7-16 7 16" fill="none" stroke-width="2.6"/><path d="M8 13h8" fill="none" stroke-width="2.6"/>',
  clock: '<circle cx="12" cy="12" r="8" fill="none" stroke-width="2.6"/><path d="M12 7v5h4" fill="none" stroke-width="2.6"/>',
  trick: '<path d="M4 20c0-6 4-9 8-9s6-3 6-7" fill="none" stroke-width="2.6"/><path d="M14 4h5v5" fill="none" stroke-width="2.6"/><path d="M4 8c3 0 5 1 6 3" fill="none" stroke-width="2.2" stroke-dasharray="2 2"/>',
  penalty: '<path d="M6 21V3" fill="none" stroke-width="2.4"/><path d="M6 4h12l-3 4 3 4H6z"/>',
  front: '<path d="M5 5l6 6M11 5l-6 6" fill="none" stroke-width="2.6"/><circle cx="17" cy="17" r="3.5" fill="none" stroke-width="2.4"/><path d="M10 12l5 3" fill="none" stroke-width="2" stroke-dasharray="2 2"/>',
  cover: '<ellipse cx="12" cy="10" rx="9" ry="6" opacity=".4"/><path d="M9 16l6 6M15 16l-6 6" fill="none" stroke-width="2.6"/>',
  blitz: '<path d="M4 4l6 6M10 4l-6 6" fill="none" stroke-width="2.6"/><path d="M9 11l9 9" fill="none" stroke-width="3"/><path d="M13 20h6v-6" fill="none" stroke-width="3"/>',
};

// The tray itself: one header (the down, whose call it is, and what else can be done), the
// options when they are open, and one kind of card at every step. `fresh` slides it in, the first
// time it comes up for a down.
const PASS_KIND = { screen: 'Screen pass', short: 'Short pass', mid: 'Medium pass', deep: 'Deep pass' };
const OFF_KIND = { punt: '', fg: 'Three points', xp: 'One point', kickoff: '', spike: 'Clock', kneel: 'Clock', penalty: '' }; // (a kick's name already says what it is)
const DEF_KIND = { front: 'Man coverage', cover: 'Zone coverage', blitz: 'Blitz' };
const RISK = ['', ', safe', '', ', aggressive']; // (in between goes without saying)
export function callSheetHtml(g, { fresh = false } = {}) {
  const T = csTabs(g);
  const { onOff, tabs, fit, why, cur, level } = T;
  const us = userSide(), coach = g.teams[us].coach, play = g.phase === 'play', pen = g.phase === 'penalty';
  const plays = onOff ? OFF_PLAYS : DEF_PLAYS;
  const form = (call) => (onOff ? formFor(call) : frontFor(call));

  // A play as a card (or, on the full list, one line whose diagram shows while it is under the
  // pointer): the diagram, the name, what kind of call it is, and what it is for.
  const card = ({ call, label: key, fam, reason }, line = false) => {
    const p = plays[call];
    const kind = onOff ? p.kind : DEF_KIND[fam] ? fam : defFam(call);
    const flip = onOff && kind === 'run' && !!S.runFlip;
    const way = onOff && kind === 'run' ? runSideName(g, call, form(call), flip).toLowerCase() : '';
    const what = callSays(g, p, call);
    const best = call === fit;
    const art = `<span class="pc-art">${diagram(g, call, onOff ? 'off' : 'def', form(call), flip)}</span>`;
    const head = `<button class="pcard k-${kind} ${best ? 'fit' : ''}${line ? ' line' : ''}" data-act="call" data-call="${call}" aria-label="${esc(p.name)}: ${esc(what)}${best ? '. The best call here' : ''}${key ? `. Key ${key}` : ''}">`;
    if (line) return `${head}<span class="pname">${esc(p.name)}</span>${key ? keycap(key, 'A') : ''}${art}</button>`;
    let type = onOff ? (kind === 'pass' ? PASS_KIND[p.depth] ?? 'Pass' : kind === 'run' ? `Run${way ? ` ${way}` : ''}` : OFF_KIND[kind]) : DEF_KIND[kind];
    // (What a play of yours is good and bad against goes for its whole category: see cs-guide.)
    const book = level === 2, weak = book && !onOff ? playGuide(call, false)?.bad : '';
    if (g.phase === 'pat' && kind !== 'xp') type += ' for two points';
    else if (book && onOff && type && FORMATIONS[form(call)]) type += ` from ${FORMATIONS[form(call)].short}`;
    else if (play) type += RISK[riskOf(call, onOff)];
    // The best call says why when the other team has shown a habit; the others say what they do, and
    // a defense in the full playbook what it gives up for it.
    const because = best && reason?.includes(': ') ? reason.slice(reason.indexOf(': ') + 2) : '';
    const tag = best ? '<em class="fittag">Best call</em>' : book && schemePlay(coach, call) ? `<em class="fittag alt">${esc(SCHEMES[coach].name)} play</em>` : '';
    return `${head}${art}<span class="pc-txt">${tag}<span class="pname">${esc(p.name)}</span>${type ? `<em class="pc-kind">${type}</em>` : ''}<span class="pc-why">${esc(because || what)}</span>${weak ? `<span class="pc-why bad">${esc(weak)}</span>` : ''}</span>${key ? keycap(key, 'A') : ''}</button>`;
  };

  // Whose call it is, and what is being asked.
  const them = esc(g.teams[g.poss].abbr);
  const who = twoPlayer() ? `Player ${us + 1}, ${esc(g.teams[us].abbr)} ${onOff ? 'offense' : 'defense'}: ${pen ? 'take it or leave it' : onOff ? 'pick a play' : 'pick a defense (their call is in)'}`
    : pen ? 'Take it or leave it' : g.phase === 'pat' ? 'One point or two?' : g.phase === 'kickoff' ? (g.kick?.free ? 'After a safety you kick the ball to them, too' : 'Pick a kick') : onOff ? tryText(g) ?? 'Pick a play' : `${them} ball. Pick a defense`;
  const down = `<b class="cs-down">${downText(g)}</b>`;
  const back = (act, label, key) => `<button class="btn cs-back" data-act="${act}"><span aria-hidden="true">‹</span> ${label} ${keycap(key, 'B')}</button>`;
  const pager = level === 2 && T.pages > 1 ? `<span class="cs-pager"><button class="btn" data-act="cspage" data-d="-1" aria-label="Previous plays">‹</button><span>${T.page + 1} of ${T.pages}</span><button class="btn" data-act="cspage" data-d="1" aria-label="More plays">›</button></span>` : '';
  const row = level === 2 && onOff && play && ['run', 'qbrun', 'short', 'mid', 'deep'].includes(cur) ? playGuide(tabs.find(([k]) => k === cur)[2][0].call, true) : null;
  const guided = row ? `<span class="cs-guide">${[['good', row.good], ['bad', row.bad]].filter(([, t]) => t).map(([c, t]) => `<span class="${c}">${esc(t)}</span>`).join(' ')}</span>` : '';
  const lead = level === 'scout' ? `${back('csscout', 'Back', 'I')}<h4>Matchups this down</h4>` : level === 'all' ? `${back('csall', 'Back', 'X')}<h4>Every play</h4>`
    : level === 1 && T.hasQuick ? `${back('csback', 'Back', 'Esc')}<h4>Playbook</h4>`
    : level === 2 && !T.single ? `${back('csback', S.csBook ? 'Playbook' : 'Back', 'Esc')}<h4>${esc(tabs.find(([k]) => k === cur)?.[1] ?? '')}</h4>${pager}${guided}`
    : `${down}<span class="cs-who">${who}</span>`;
  const left = g.timeouts?.[us] ?? 0, late = play && lateInHalf(g);
  // Late in a half (or backed up) the clock calls are one press away, right on the header.
  const quick = S.csFold || level === 'scout' ? '' : (onOff ? clockShortcuts(g).filter((c) => c.call !== fit) : []).map((c) => `<button class="btn" data-act="call" data-call="${c.call}" title="${esc(c.title)}">${esc(c.label)}${c.key ? ` <kbd>${c.key}</kbd>` : ''}</button>`).join('')
    + (late && left > 0 && !justStopped(g, us) ? `<button class="btn" data-act="timeout">Timeout <kbd>T</kbd></button>` : '');
  // (With no timeout left a few seconds are not enough for a play: under four of them nothing is, see
  // snapClock in engine.js.)
  const gone = onOff && left < 1 && g.clock <= 7 && (g.clock >= 4 && g.down < 4 ? 'Time for a spike, not for a play' : 'No time for another snap');
  const clk = late ? `<span class="clk ${g.clockRunning ? 'run' : ''}">${g.clockRunning ? gone || 'The clock is running' : 'Clock stopped'}</span>` : '';
  // (The options dress a play, so they stand where there are plays to pick.)
  const dress = play && level !== 1 && level !== 'scout';
  const head = `<div class="cs-head">${lead}${level === 0 || T.single ? clk : ''}<span class="cs-sp"></span>${quick ? `<span class="cs-quick">${quick}</span>` : ''}<span class="cs-acts"></span>
      ${dress && !S.csFold ? `<button class="btn ${S.csMore ? 'on' : ''}" data-act="csmore" aria-expanded="${!!S.csMore}">Options</button>` : ''}
      <button class="btn cs-fold" data-act="csfold" aria-expanded="${!S.csFold}" ${S.csFold ? '' : 'aria-label="Hide the plays" title="Hide the plays"'}>${S.csFold ? 'Show plays' : '<svg viewBox="0 0 14 9" aria-hidden="true"><path d="M1.5 1.5L7 7l5.5-5.5"/></svg>'} <kbd>H</kbd></button></div>`;

  const book = `<button class="csq-book" data-act="csbook" aria-label="Open the full playbook"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h7v14H4zM13 5h7v14h-7z" fill="none" stroke="currentColor" stroke-width="2"/></svg><b>Playbook</b><span>Every ${onOff ? 'run and pass' : 'defense'}</span>${keycap(CALL_KEYS[T.pageCalls.length]?.[1] ?? '', 'A')}</button>`;
  const cat = (act, k, label, hint, key) => `<button class="cs-cat c-${k}" data-act="${act}" data-tab="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${CAT_ICON[k] ?? ''}</svg>
        <span class="cc-txt"><b>${esc(label)}</b><span>${esc(hint ?? '')}</span></span>${key ? keycap(key, 'A') : ''}</button>`;
  // (One row of tiles up to five, two even ones above that.)
  const n = tabs.length + 1, wide = n > 5 ? Math.ceil(n / 2) : n;
  const body = level === 'scout' ? scoutPanel(g) : level === 'all' ? `<div class="cs-list">${tabs.filter(([k]) => k !== 'recent').map(([, label, cs]) => `<section><h4>${esc(label)}</h4>${cs.map((c) => card({ ...c, label: onOff ? KICK_KEYS[c.call]?.[1] : null }, true)).join('')}</section>`).join('')}</div>`
    : level === 1 ? `<div class="cs-cats" style="--n:${wide}">${tabs.map(([k, label, cs], i) => cat('cstab', k, label, k === 'recent' ? `Last: ${plays[cs[0].call].name}` : CAT_HINT[k], T.catKeys[i]?.label)).join('')}${cat('csall', 'all', 'Every play', CAT_HINT.all, 'X')}</div>`
    : `<div class="cs-cards ${level === 0 ? 'quick' : ''}">${T.pageCalls.map((c) => card(c)).join('')}${level === 0 ? book : ''}</div>`;
  const few = level === 2 && T.pageCalls.length <= 2 && T.single;
  return `<div class="callsheet lvl-${level}${fresh ? ' fresh' : ''}${few ? ' few' : ''}${S.csFold ? ' folded' : ''}" role="dialog" aria-label="Pick a play">${head}${S.csFold ? '' : `${pen ? `<p class="cs-note flag">${esc(flagText(g.pending?.text ?? 'Flag on the play', g.pending?.foul))}</p>` : ''}
    ${S.csMore && dress ? optionsHtml(g, onOff) : ''}<div class="cs-body">${body}</div>`}</div>`;
}
// What a call can be dressed with, behind Options: a timeout, your last call again, the tempo and
// the formation (or the front), the runs flipped, the type matchups on the field, and the powers.
function optionsHtml(g, onOff) {
  const us = userSide(), left = g.timeouts?.[us] ?? 0, { fit, again } = quickCalls(g), one = !twoPlayer();
  return `<div class="cs-opts"><button class="btn" data-act="timeout" ${left > 0 && !justStopped(g, us) ? '' : 'disabled'}>Timeout, ${left} left <kbd>T</kbd></button>
    ${again && again !== fit ? `<button class="btn" data-act="call" data-call="${again}">Again: ${esc((onOff ? OFF_PLAYS : DEF_PLAYS)[again]?.name ?? '')}${one ? ' <kbd>R</kbd>' : ''}</button>` : ''}
    ${onOff ? tempoSelect() : ''}${formSelect(onOff)}
    ${onOff ? `<button class="btn ${S.runFlip ? 'on' : ''}" data-act="csflip" aria-pressed="${!!S.runFlip}" title="Run to the other side">Flip runs <kbd>B</kbd></button>` : ''}${edgesChip(g)}${powersRow(g, us)}</div>`;
}

// How much a call gambles, 1 to 3: deep shots and blitzes are aggressive, quick throws, base
// runs and zones safe. From the play itself (its depth, or how many it sends).
function riskOf(call, onOff) {
  if (onOff) {
    const p = OFF_PLAYS[call];
    if (p?.kind === 'pass') return { screen: 1, short: 1, mid: 2, deep: 3 }[p.depth] ?? 2;
    if (p?.kind === 'run') return /toss|sweep|counter|read_option|trap/.test(call) ? 2 : 1;
    return 0;
  }
  const f = defFam(call);
  return f === 'blitz' ? 3 : f === 'front' ? 2 : 1;
}
// The family a defensive call sits in, for the color of its card where families mix.
const defFam = (call) => DEF_GROUPS.find(([, , ks]) => ks.includes(call))?.[0] ?? 'front';

// The clock between plays: running or stopped, your timeouts with the button to call one, and
// (on offense) the tempo to the next snap. Shared by the 3D call sheet and the 2D play cards.
export function clockRow(g, onOff, extra = '') {
  if (g.phase === 'penalty') return `<div class="cs-clock cs-flag"><span class="flagtxt">${esc(flagText(g.pending?.text ?? 'Flag on the play', g.pending?.foul))}</span>${extra}</div>`;
  if (g.phase !== 'play') {
    const what = g.phase === 'pat' ? 'Kick the extra point, or run or pass from the 2 for two points' : 'Kick it deep, or onside to try to get the ball back';
    return `<div class="cs-clock"><span class="muted">${what}</span>${extra}</div>`;
  }
  const us = userSide(), left = g.timeouts?.[us] ?? 0;
  const state = g.clockRunning ? `<span class="clk run" title="The clock runs until the snap">Clock running · ${clockText(g.clock)}</span>` : '<span class="clk">Clock stopped</span>';
  return `<div class="cs-clock">${state}<span class="tos" aria-label="${left} timeouts left">${[0, 1, 2].map((i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('')}</span>
    <button class="btn tiny" data-act="timeout" ${left > 0 && !justStopped(g, us) ? '' : 'disabled'}>Timeout <kbd>T</kbd></button>${onOff ? tempoSelect() : ''}${extra}</div>`;
}
const tempoSelect = () => `<label class="cs-formsel cs-tempo"><span>Tempo</span><select id="cs-tempo" aria-label="Tempo">${TEMPOS.map(([k, l]) => `<option value="${k}" ${tempoFor() === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
// The formation (offense) or front (defense) for the call, as one compact control.
function formSelect(onOff) {
  const opts = onOff ? Object.entries(FORMATIONS).map(([k, f]) => [k, f.short]) : Object.entries(DEF_FORMATIONS).map(([k, f]) => [k, f.short]);
  const cur = (onOff ? S.formPick : S.frontPick) ?? '';
  return `<label class="cs-formsel"><span>${onOff ? 'Formation' : 'Front'} <kbd>Z</kbd></span><select id="cs-form" aria-label="${onOff ? 'Formation' : 'Front'}">
    <option value="" ${cur === '' ? 'selected' : ''}>Play default</option>${opts.map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
}
// The arrows (and LB/RB on a gamepad): on the categories, open the first (or last); on a
// category's cards, turn the page, and past the last page move on to the next category. From the
// suggested plays they go straight to the cards beside them.
export function csMove(d) {
  const g = S.game;
  if (!g) return;
  const T = csTabs(g);
  if (T.level === 'all' || T.level === 'scout') return;
  const i = T.tabs.findIndex(([k]) => k === T.cur);
  if (T.level === 0 || T.level === 1) { csOpen(T.tabs[d > 0 ? 0 : T.tabs.length - 1][0]); return; }
  const p = T.page + d;
  if (p >= 0 && p < T.pages) { S.csPage = p; render(); return; }
  if (T.single) return;
  const next = T.tabs[(i + d + T.tabs.length) % T.tabs.length];
  S.csTab = next[0];
  S.csPage = d > 0 ? 0 : Math.ceil(next[2].length / CS_PAGE) - 1;
  render();
}

// ---------- scouting on the call sheet ----------
// The type edges for this down as one compact chip (I opens the board: the biggest edges both
// ways and the other team's tendencies so far).
function edgesChip(g) {
  const { good, bad } = typeEdges(g, userSide());
  return `<button class="btn ${S.csScout ? 'on' : ''}" data-act="csscout" aria-expanded="${!!S.csScout}" title="Type matchups on the field this down">
    Matchups: <b class="good">${good} good</b>, <b class="bad">${bad} bad</b> <kbd>I</kbd></button>`;
}
function scoutPanel(g) {
  const us = userSide();
  const { rows } = typeEdges(g, us);
  const best = rows.filter((r) => r.edge > 0).sort((a, b) => b.edge - a.edge).slice(0, 4);
  const worst = rows.filter((r) => r.edge < 0).sort((a, b) => a.edge - b.edge).slice(0, 4);
  const lines = tendencyLines(g, us);
  return `<div class="cs-scout">
    <div><h4>You have the better type</h4>${best.length ? `<ul>${best.map(edgeRow).join('')}</ul>` : '<p class="small muted">None this down.</p>'}</div>
    <div><h4>They have the better type</h4>${worst.length ? `<ul>${worst.map(edgeRow).join('')}</ul>` : '<p class="small muted">None this down.</p>'}</div>
    <div class="tend"><h4>What ${esc(g.teams[1 - us].abbr)} like to call</h4>${lines.length ? `<ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : '<p class="small muted">They show up after a few drives.</p>'}</div></div>`;
}

// ---------- pre-snap adjustments at the line ----------
// The choices in the open picker, in number-key order (receivers keep their throw numbers).
// Each is { label, act, arg, on, off }; the same list drives the buttons and the keys.
export function psOptions(lp) {
  const P = S.psPick;
  if (!P || !lp) return [];
  if (P.kind === 'audible') {
    const fit = tendencyFit(S.game, userSide())?.call;
    return audibles(lp, fit).map((c) => ({ label: OFF_PLAYS[c].name, act: 'aud', arg: c, fit: c === fit }));
  }
  if (P.kind === 'hot' && !P.slot) {
    const ok = new Set(hotCandidates(lp));
    return RECEIVERS.map((k) => ({ label: `${nm(lp.off[k]?.id)}: ${routeLabel(lp.off[k])}`, act: 'hotpick', arg: k, off: !ok.has(k) }));
  }
  if (P.kind === 'hot') return HOT_ROUTES.map(([k, l]) => ({ label: l, act: 'hot', arg: k, on: lp.off[P.slot]?.routeName === k }));
  if (P.kind === 'motion') {
    const ok = new Set(motionCandidates(lp));
    return RECEIVERS.map((k) => ({ label: nm(lp.off[k]?.id), act: 'motion', arg: k, off: !ok.has(k) }));
  }
  return [];
}
function routeLabel(p) {
  if (!p) return '—';
  if (p.role === 'passblock') return 'Block';
  if (p.role === 'stalk') return 'Stalk';
  return HOT_ROUTES.find(([k]) => k === p.routeName)?.[1] ?? (p.routeName ?? '').replace(/^\w/, (c) => c.toUpperCase());
}
// What a call does, in one sentence: on its card, and at the line after a kick was called.
export function callSays(g, p, call) {
  return call === 'fg' ? `${fgDistance(g)} yards, good ${Math.round(fgOdds(g) * 100)}% of the time` : call === 'xp' ? `A 33-yard kick, good ${Math.round(xpOdds(g) * 100)}% of the time`
    : call === 'accept' ? g.pending?.acceptText ?? p.blurb : call === 'decline' ? g.pending?.declineText ?? p.blurb : p.blurb;
}
// '1st & 10' in words, on the first calls somebody ever makes with the ball.
const TRIES = 4;
function tryText(g) {
  if (g.down > 3 || tutorialOn() || (S.lessons.tries ?? 0) >= TRIES) return null;
  const goal = g.spot + g.toGo >= 100, n = goal ? 100 - g.spot : g.toGo;
  return `${['First', 'Second', 'Third'][g.down - 1]} try, ${n} yard${n === 1 ? '' : 's'} ${goal ? 'to the end zone' : 'to go'}`;
}

// What there is to do with the play you have called, for the strip at the line, in terms of what the
// field shows there: the number and the route of the man to look for first, the arrow of a run, the
// job of the defender in your hands. ('' when the sentence of the card says it better: a trick, a
// play with a choice in it, a play somebody else is at the controls of.)
const ROUTE_SAYS = { go: 'straight and deep', fade: 'deep along the sideline', seam: 'straight up the middle', post: 'deep, then to the middle', corner: 'deep, then to the sideline', wheel: 'deep along the sideline',
  slant: 'cutting inside fast', in5: 'cutting inside, 5 yards out', dig: 'cutting inside, 12 yards out', angle: 'out, then back inside', drag: 'short, across the middle', shallow: 'short, across the middle', cross: 'all the way across', over: 'deep, all the way across',
  out: 'out to the sideline', sail: 'deep, out to the sideline', flat: 'short, out to the side', bubble: 'out wide right away', screen: 'behind his blockers', check: 'short, after he has blocked',
  curl: 'turning back to you', comeback: 'turning back to you', hitch: 'stopping 5 yards out', stick: 'stopping 6 yards out', snag: 'stopping 6 yards out' };
export function todoHtml(lp) {
  if (!lp || lp.user == null || lp.p2 || S.coachDown) return '';
  const man = (p, then = '') => `<span class="ls-man">${esc(nm(p.id))}${then}</span>`;
  if (lp.kick) return lp.control ? `You are ${man(lp.control, ':')} the kick comes to you` : '';
  if (lp.autoQB) return '';
  if (lp.user === lp.d) return lp.control ? `You are ${man(lp.control, ':')} ${jobText(lp.control)}` : '';
  if (lp.trick || lp.play.rpo || lp.play.dir === 'read') return '';
  if (lp.kind === 'run') return lp.carrier ? `${man(lp.carrier)} ${lp.carrier === lp.off.QB ? 'keeps' : 'gets'} the ball: follow the arrow` : '';
  const k = firstLook(lp), p = lp.off[k], i = RECEIVERS.indexOf(k), says = ROUTE_SAYS[p?.routeName];
  if (!says) return '';
  const badge = (t, cls = '') => `<i class="ls-n${cls}" style="--rt:${ART_COLORS[i]}">${t}</i>`, all = badge(i + 1) + badge(BIND.throw.pad.split(' ')[i], ' pd');
  // (A screen is thrown to one man, and to nobody else.)
  return `${Object.keys(lp.play.targets).length > 1 ? `Try ${all} first:` : `Throw to ${all}:`} ${man(p, ',')} ${says}`;
}
function jobText(p) {
  if (p.man) return `stay with ${esc(nm(p.man.id))}`;
  if (p.role === 'rush') return 'go get the quarterback';
  if (!p.zone) return p.home.x > 9 ? 'stay deep, behind everyone' : 'free to go after the ball';
  const deep = p.zone.x >= 15, mid = Math.abs(p.zone.y) <= 6;
  return deep ? (mid ? 'guard the deep middle' : 'guard deep on your side') : mid ? 'guard the short middle' : 'guard the short throws on your side';
}
// The strip's buttons: what can still be changed at the line, and, over them, the choices of the
// picker that is open. Returns { bar, pick }. They say what they do, not what a coach calls it (an
// audible, a hot route, a shaded coverage).
export const GUARD = { deep: 'deep', under: 'short', inside: 'inside', outside: 'outside' };
export function adjustHtml(lp) {
  if (!lp || lp.phase !== 'pre' || lp.kick || lp.user == null) return { bar: '', pick: '' };
  const b = (act, label, key, { on = false, off = false, arg = '' } = {}) => `<button class="btn ${on ? 'on' : ''}" data-act="ps" data-ps="${act}" data-arg="${arg}" ${off ? 'disabled' : ''} aria-pressed="${on}">${label} <kbd>${key}</kbd></button>`;
  let row;
  if (lp.user === lp.o) {
    const P = S.psPick;
    row = b('open', 'Switch play', 'V', { arg: 'audible', on: P?.kind === 'audible' })
      // On a run, B flips it to the other side instead (there are no routes to change).
      + (lp.kind === 'run' ? b('flip', `Run ${lp.runSide > 0 ? 'left' : 'right'} instead`, 'B', { on: !!lp.flipped, off: !canFlip(lp) })
        : b('open', 'New route', 'B', { arg: 'hot', on: P?.kind === 'hot', off: lp.kind !== 'pass' }))
      + b('open', lp.motion ? 'On the move' : 'Move a man', 'N', { arg: 'motion', on: P?.kind === 'motion', off: !!lp.motion });
  } else {
    // (Online the server hands over control, and only once the play is on.)
    row = (netGame() ? '' : `<button class="btn${tutorialKeys().includes('switch') ? ' hl' : ''}" data-act="psswitch" title="Take over another defender (or click one on the field)">Switch player ${keycap(keyFor('switch'), 'Y')}</button>`)
      + b('shade', `Guard: ${GUARD[lp.shade] ?? 'evenly'}`, 'V', { on: !!lp.shade })
      + b('show', 'Fake a blitz', 'B', { on: lp.disguise === 'show' })
      + (lp.blitz.length ? b('back', 'Hide the blitz', 'N', { on: lp.disguise === 'back' }) : '');
  }
  const opts = psOptions(lp);
  const whose = S.psPick?.slot ? `A new route for ${nm(lp.off[S.psPick.slot]?.id)}` : '';
  const pick = opts.length ? `<div class="ps-pick" role="group" aria-label="${esc(whose || 'Pick one')}">${whose ? `<span class="ps-for" aria-hidden="true">${esc(whose)}</span>` : ''}${opts.map((o, i) => `<button class="btn ${o.on ? 'on' : ''} ${o.fit ? 'fit' : ''}" data-act="ps" data-ps="${o.act}" data-arg="${o.arg}" ${o.off ? 'disabled' : ''}>${esc(o.label)} <kbd>${i + 1}</kbd></button>`).join('')}</div>` : '';
  return { bar: `<div class="ps-bar" role="toolbar" aria-label="Changes at the line">${row}</div>`, pick };
}
