// Controls: the one registry of every binding in the 3D game. The input handlers (live3d.js),
// the on-screen control strip, the controls card, the tutorial and the game menu all read their
// keys from here, so a key named on screen is always the key that does it.
//
// A binding: `codes` (KeyboardEvent.code values that trigger it for player one), `kb` the key as
// printed, `pad` the gamepad button (see screens/pad.js), `p2` player two's key in a two-player
// game (null where player two shares player one's key), and `does` a short default label.
export const BIND = {
  move: { codes: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], kb: 'WASD', pad: 'Stick', p2: 'Arrows', does: 'Move' },
  sprint: { codes: ['ShiftLeft', 'ShiftRight'], kb: 'Shift', pad: 'RT', p2: 'Right Shift', does: 'Sprint' },
  action: { codes: ['Space'], kb: 'Space', pad: 'A', p2: 'Enter', does: 'Snap' },
  truck: { codes: ['KeyE'], kb: 'E', pad: 'X', p2: 'L', does: 'Truck' },
  spin: { codes: ['KeyR'], kb: 'R', pad: 'B', p2: 'K', does: 'Spin' },
  switch: { codes: ['KeyQ', 'Tab'], kb: 'Q', pad: 'Y', p2: '.', does: 'Switch player' },
  switchBack: { codes: [], kb: 'Shift + Q', pad: 'LB', p2: null, does: 'Previous defender' },
  switchAim: { codes: [], kb: 'Click', pad: 'Right stick', p2: null, does: 'Switch to the player that way' },
  throw: { codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'], kb: '1-5', pad: 'A B X Y RB', p2: null, does: 'Throw to that receiver' },
  lob: { codes: [], kb: 'Shift + 1-5', pad: 'LB + button', p2: null, does: 'Lob' },
  away: { codes: ['KeyT'], kb: 'T', pad: 'RS', p2: null, does: 'Throw it away' },
  fair: { codes: ['KeyF'], kb: 'F', pad: 'Y', p2: null, does: 'Fair catch' },
  audible: { codes: ['KeyV'], kb: 'V', pad: null, p2: null, does: 'Switch to another play' },
  hot: { codes: ['KeyB'], kb: 'B', pad: null, p2: null, does: 'New route for a receiver' },
  motion: { codes: ['KeyN'], kb: 'N', pad: null, p2: null, does: 'Move a man' },
  change: { codes: ['Escape'], kb: 'Esc', pad: 'B', p2: null, does: 'Back to the plays' },
  fits: { codes: ['Enter', 'NumpadEnter'], kb: 'Enter', pad: 'A', p2: null, does: 'Call the gold one, the best play here' },
  again: { codes: ['KeyR'], kb: 'R', pad: null, p2: null, does: 'Call your last play again' },
  pick: { codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'], kb: '1-9', pad: 'D-pad + A', p2: '1-9', does: 'Pick' },
  card: { codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4'], kb: '1-3', pad: 'D-pad + A', p2: '1-3', does: 'Pick a card' },
  choice: { codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'], kb: '1-6', pad: null, p2: null, does: 'Pick one' },
  page: { codes: ['ArrowLeft', 'ArrowRight'], kb: '← →', pad: 'LB RB', p2: '← →', does: 'More plays' },
  back: { codes: ['Escape', 'Backspace'], kb: 'Esc', pad: 'B', p2: 'Esc', does: 'Back to categories' },
  formation: { codes: ['KeyZ'], kb: 'Z', pad: null, p2: null, does: 'Change formation' },
  flip: { codes: ['KeyB'], kb: 'B', pad: null, p2: null, does: 'Flip the runs' },
  all: { codes: ['KeyX'], kb: 'X', pad: null, p2: null, does: 'Every play at once' },
  fold: { codes: ['KeyH'], kb: 'H', pad: null, p2: null, does: 'Hide or show the call sheet' },
  scout: { codes: ['KeyI'], kb: 'I', pad: null, p2: null, does: 'Type matchups and tendencies' },
  timeout: { codes: ['KeyT'], kb: 'T', pad: null, p2: null, does: 'Timeout' },
  kneel: { codes: ['KeyK'], kb: 'K', pad: null, p2: null, does: 'Take a knee' },
  skip: { codes: ['Space'], kb: 'Space', pad: 'A', p2: 'Enter', does: 'Next play' },
  replay: { codes: ['KeyY'], kb: 'Y', pad: null, p2: null, does: 'Replay' },
  challenge: { codes: ['KeyG'], kb: 'G', pad: null, p2: null, does: 'Challenge' },
  film: { codes: ['KeyJ'], kb: 'J', pad: null, p2: null, does: 'Film room' },
  pause: { codes: ['KeyP'], kb: 'P', pad: 'Start', p2: null, does: 'Pause' },
  menu: { codes: ['KeyM'], kb: 'M', pad: 'Start', p2: null, does: 'Menu' },
  camera: { codes: ['KeyC'], kb: 'C', pad: 'Back', p2: null, does: 'Camera' },
  details: { codes: ['KeyL'], kb: 'L', pad: null, p2: null, does: 'Box score' },
  help: { codes: ['Slash'], kb: '?', pad: null, p2: null, does: 'Controls' },
  mute: { codes: ['KeyU'], kb: 'U', pad: null, p2: null, does: 'Mute' },
  next: { codes: ['Enter', 'NumpadEnter'], kb: 'Enter', pad: 'A', p2: null, does: 'Continue' },
  takeover: { codes: ['KeyO'], kb: 'O', pad: null, p2: null, does: 'Call the next play yourself' },
};
// Does this key code trigger the binding?
export const isKey = (id, code) => BIND[id].codes.includes(code);

// The controls for each moment of play, in the order they are shown. Each entry is a binding
// and what it does right then. live3d.js decides which moment it is (controlContext).
export const CONTEXTS = {
  select: [['card', 'Pick'], ['fits', 'Best call'], ['all', 'Every play']],
  select1: [['pick', 'Pick a category'], ['fits', 'Best call'], ['all', 'Every play'], ['back', 'Back']],
  selectPage: [['pick', 'Pick'], ['fits', 'Best call'], ['page', 'More plays'], ['back', 'Back']],
  selectAll: [['all', 'Back'], ['fits', 'Best call']],
  select2p: [['pick', 'Pick'], ['page', 'More plays'], ['back', 'Back']],
  lining: [['action', 'Hurry to the line']],
  preOff: [['action', 'Snap'], ['audible', 'Switch play'], ['hot', 'New route'], ['motion', 'Move a man'], ['change', 'Back to plays']],
  preOffRun: [['action', 'Snap'], ['audible', 'Switch play'], ['flip', 'Flip the run'], ['motion', 'Move a man'], ['change', 'Back to plays']],
  preDef: [['action', 'Start'], ['switch', 'Next defender'], ['switchAim', 'Pick one'], ['audible', 'Guard deep or short'], ['hot', 'Fake a blitz'], ['motion', 'Hide the blitz'], ['change', 'Back to plays']],
  preKick: [['action', 'Snap'], ['change', 'Back to plays']],
  preKickoff: [['action', 'Kick off'], ['change', 'Back to plays']],
  preReturn: [['action', 'Start']],
  preOff2p: [['action', 'Snap'], ['change', 'Back to plays']],
  preCoach: [['action', 'Snap now'], ['change', 'Back to plays']],
  preDef2p: [['switch', 'Pick a defender']],
  qb: [['throw', 'Throw (tap touch, hold bullet)'], ['lob', 'Lob'], ['move', 'Place the ball'], ['away', 'Throw away']],
  air: [['move', 'Adjust'], ['action', 'Go up for it']],
  carrier: [['move', 'Run'], ['sprint', 'Sprint'], ['action', 'Juke'], ['spin', 'Spin'], ['truck', 'Truck']],
  carrierQB: [['move', 'Run'], ['sprint', 'Sprint'], ['action', 'Juke'], ['spin', 'Spin'], ['truck', 'Truck'], ['away', 'Slide']],
  defense: [['move', 'Pursue'], ['sprint', 'Sprint'], ['action', 'Dive / tackle'], ['switch', 'Best man (tap again: next)'], ['switchAim', 'Pick one']],
  returner: [['move', 'Get under it'], ['sprint', 'Sprint'], ['fair', 'Fair catch']],
  kickReturner: [['move', 'Get under it'], ['sprint', 'Sprint']],
  coverKick: [['move', 'Cover'], ['sprint', 'Sprint'], ['action', 'Dive'], ['switch', 'Best man'], ['switchAim', 'Pick one']],
  blocker: [['move', 'Move'], ['sprint', 'Sprint']],
  picker: [['choice', 'Pick one'], ['change', 'Close']],
  dead: [['skip', 'Next play']],
  final: [['next', 'Continue'], ['details', 'Box score']],
};

// The first-time prompts: what matters most at a moment, two or three keys at the most, for
// someone who has never played. The ones before a snap say what comes after it too, while there
// is still time to read. live3d.js shows each only the first times its moment comes up. `touch`
// says the same for the buttons on a touch screen.
export const LESSONS = {
  pick: { keys: [['card', 'Pick a play'], ['fits', 'Call the gold one']], touch: 'Tap a play to call it. Gold is the best call.' },
  pickDef: { keys: [['card', 'Pick a defense'], ['fits', 'Call the gold one']], touch: 'Tap a defense to call it. Gold is the best call.' },
  snapPass: { keys: [['action', 'Snap'], ['throw', 'Then throw to that number']], touch: 'Tap Snap, then tap a number to throw to him' },
  snapRun: { keys: [['action', 'Snap'], ['move', 'Then run with the ball']], touch: 'Tap Snap, then run with the stick' },
  snap: { keys: [['action', 'Snap']], touch: 'Tap Snap when you are ready' },
  start: { keys: [['action', 'Start the play'], ['move', 'Then chase the ball']], touch: 'Tap Start, then chase the ball with the stick' },
  startPick: { keys: [['switch', 'Pick your defender'], ['move', 'Then chase the ball']], touch: '' },
  kick: { keys: [['action', 'Kick']], touch: 'Tap Kick when you are ready' },
  return: { keys: [['action', 'Ready'], ['move', 'Then catch the kick and run']], touch: 'Tap Ready, then catch the kick and run' },
  throw: { keys: [['throw', 'Throw to that number'], ['move', 'Move']], touch: 'Tap a number to throw to him' },
  catch: { keys: [['action', 'Jump for the ball']], touch: 'Tap Jump to go up for the ball' },
  run: { keys: [['move', 'Run'], ['sprint', 'Sprint'], ['action', 'Juke']], touch: 'Run with the stick, hold Sprint for speed' },
  defend: { keys: [['move', 'Chase'], ['action', 'Dive at him'], ['switch', 'Switch player']], touch: 'Chase with the stick, tap Dive to tackle' },
  cover: { keys: [['move', 'Chase the returner'], ['action', 'Dive at him']], touch: 'Chase the returner with the stick' },
  next: { keys: [['skip', 'Next play']], touch: 'Tap the field for the next play' },
};
// What the game is about, for someone who has never seen football: one line over the prompt while
// the call sheet is up, the first times its moment comes (see ruleOf in live3d.js).
export const RULES = {
  downs: 'You have four tries to reach the yellow line',
  first: 'You made it: four new tries to reach the next yellow line',
  goal: 'Get into the end zone for 6 points',
  fourth: 'Last try. Miss the yellow line and they get the ball right here, so most teams kick it away',
  fourthKick: 'Last try. Kick it between the posts for 3 points',
  fourthGo: 'Last try. Reach the yellow line, or they get the ball right here',
  fourthGoal: 'Last try. Get into the end zone, or they get the ball right here',
  stop: 'Keep them short of the yellow line for four tries and the ball is yours',
  stopGoal: 'Keep them out of the end zone for four tries and the ball is yours',
};
// The lesson a moment of play (a context above) calls for.
export const LESSON_OF = { select: 'pick', select1: 'pick', select2p: 'pick', selectAll: 'pick', preOff: 'snapPass', preOffRun: 'snapRun', preOff2p: 'snap', preDef: 'start', preDef2p: 'startPick',
  preKick: 'kick', preKickoff: 'kick', preReturn: 'return', qb: 'throw', air: 'catch', carrier: 'run', carrierQB: 'run', defense: 'defend', coverKick: 'cover', dead: 'next' };

// A binding's key as printed for a device: 'kb' (player one's keyboard), 'pad' or 'p2'.
export function keyFor(id, device = 'kb') {
  const b = BIND[id];
  if (!b) return '';
  if (device === 'pad') return b.pad ?? b.kb;
  if (device === 'p2') return b.p2 ?? b.kb;
  return b.kb;
}
// The key cap on a button: the key, and the gamepad button that does the same if there is one.
// The page shows the one for the device in the player's hands (body.pb-pad, see live3d.js).
export const keycap = (kb, pad = null) => `<kbd>${escH(kb)}</kbd>${pad ? `<kbd class="pd">${escH(pad)}</kbd>` : ''}`;
const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Whether this is a touch screen: the prompts name its buttons instead of keys.
export const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

// One line of key chips: [key] what it does, for a context (by name) or a lesson's own list.
// Bindings with no key on this device are left out (a gamepad has no audible button, so the
// strip does not offer one). hl: bindings to light up (the tutorial's current step).
const rows = (ctx, device) => (Array.isArray(ctx) ? ctx : CONTEXTS[ctx] ?? []).filter(([id]) => device !== 'pad' || BIND[id].pad);
export function chips(ctx, device = 'kb', hl = []) {
  return rows(ctx, device).map(([id, label]) => `<span class="kc${hl.includes(id) ? ' hl' : ''}"><kbd>${escH(keyFor(id, device))}</kbd>${escH(worded(label, device))}</span>`).join('');
}
// The same line as text (for screen readers and tests).
export function chipsText(ctx, device = 'kb') {
  return rows(ctx, device).map(([id, label]) => `${keyFor(id, device)} ${worded(label, device)}`).join(' · ');
}
// (On a gamepad the receivers wear its buttons, not numbers: see screens/targets.js.)
const worded = (label, device) => (device === 'pad' ? label.replace('that number', 'that button') : label);

// The controls card (? and the game menu): every binding, by the moment it works in, with the
// keyboard, gamepad and player-two keys side by side.
const SECTIONS = [
  ['Calling a play', ['pick', 'fits', 'page', 'back', 'again', 'all', 'formation', 'flip', 'scout', 'fold', 'timeout', 'kneel']],
  ['At the line', [['action', 'Snap (on defense: start)'], ['audible', 'Switch play, an audible (defense: guard deep, short, inside or outside)'], ['hot', 'New route for a receiver; flip a run (defense: fake a blitz)'], ['motion', 'Send a man in motion (defense: hide the blitz)'], ['switch', 'Next defender'], ['switchBack', 'Previous defender'], ['switchAim', 'The defender you click, or that way'], ['change', 'Back to the plays']]],
  ['Throwing', ['throw', 'lob', ['move', 'Hold a direction to place the ball'], 'away', ['action', 'Go up for a ball in the air']]],
  ['With the ball', [['move', 'Run'], 'sprint', ['action', 'Juke'], 'spin', 'truck', ['away', 'Slide (quarterback)']]],
  ['On defense', [['move', 'Pursue'], ['action', 'Dive to tackle'], ['switch', 'Switch to the man best placed to make the play (tap again for the next)'], ['switchAim', 'Switch to the player you click, or that way on screen']]],
  ['Covering a kick', [['move', 'Cover'], ['action', 'Dive'], ['switch', 'Switch to the cover man best placed to make the tackle']]],
  ['Kicks', [['fair', 'Fair catch, or take a knee in the end zone'], ['action', 'Kick off or snap']]],
  ['Any time', [['skip', 'After the whistle: next play'], ['pause', 'Pause (Esc while you pick a play)'], 'menu', 'camera', 'replay', 'film', 'challenge', 'details', 'help', 'mute', 'takeover']],
];
export function controlsCardHtml({ twoPlayer = false } = {}) {
  const row = (e) => {
    const [id, label] = Array.isArray(e) ? e : [e, BIND[e].does];
    const b = BIND[id];
    return `<tr><th scope="row">${escH(label)}</th><td><kbd>${escH(b.kb)}</kbd></td><td>${b.pad ? `<kbd>${escH(b.pad)}</kbd>` : ''}</td>${twoPlayer ? `<td class="p2">${b.p2 ? `<kbd>${escH(b.p2)}</kbd>` : '<span class="muted">shared</span>'}</td>` : ''}</tr>`;
  };
  return `<div class="ctl-sections">${SECTIONS.map(([title, rows]) => `<section><h4>${escH(title)}</h4><table class="ctl-table"><thead><tr><th></th><th>Keyboard</th><th>Gamepad</th>${twoPlayer ? '<th class="p2">Player 2</th>' : ''}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></section>`).join('')}</div>`;
}
