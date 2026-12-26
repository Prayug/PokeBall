// Depth chart: the lineup on a field, one side of the ball at a time, with swaps between spots
// and the bench.
import { SLOT, bestLineup, lineupValue } from '../ratings.js';
import { kickingUnit } from '../engine.js';
import { render } from '../app.js';
import { S, save } from '../state.js';
import { draftGrades, teamForGame } from '../league.js';
import { lineupChanges } from '../trades.js';
import { P, esc, ovr, pageHead, posJob, posName, posWord, powerTag, rangeLine, sprite, user } from '../ui.js';
import { lookTag } from '../viewer3d.js';
import { changedSpots, gradeHtml, ordinal } from './draft.js';

function conditionTag(id, plays = null) {
  const inj = S.league?.injuries?.[id];
  if (inj) return `<span class="cond hurt" title="Hurt ${esc(inj.when)}">Out ${inj.weeks} ${inj.weeks === 1 ? 'game' : 'games'}</span>`;
  const c = S.league?.condition?.[id];
  if (!c) return '';
  // (With nobody on the bench to cover for him he plays, worn out as he is.)
  return c.out ? `<span class="cond out">${plays?.has(id) ? `Plays at ${c.energy}%` : 'Out this week'}</span>` : `<span class="cond sore">Sore ${c.energy}%</span>`;
}

// The card that is picked up has the viewer's mark on its corner. (Beside the card and not in it,
// because a button cannot hold another one: the box round the two takes the card's place.)
const picked = (on, id, side, at, card) => (on ? `<div class="dsel ${side}" style="${at}">${card}${lookTag(id)}</div>` : card);

// ---------- depth chart ----------
// [slot, column, row, and on a narrow field column, row]: eleven columns seen from behind the
// offense, five on a phone. Row 4 is the line of scrimmage.
const FORMATION = [
  ['FS', 4, 1, 2, 1], ['SS', 8, 1, 4, 1],
  ['CB1', 1, 2, 1, 2], ['CB3', 2, 2, 2, 2], ['MLB', 6, 2, 3, 2], ['OLB', 9, 2, 4, 2], ['CB2', 11, 2, 5, 2],
  ['DE', 3, 3, 1, 3], ['DT2', 5, 3, 2, 3], ['DT1', 7, 3, 4, 3], ['LE', 9, 3, 5, 3],
  ['WR1', 1, 5, 1, 6], ['LT', 4, 5, 1, 5], ['LG', 5, 5, 2, 5], ['C', 6, 5, 3, 5], ['RG', 7, 5, 4, 5], ['RT', 8, 5, 5, 5], ['TE', 9, 5, 4, 6], ['WR2', 11, 5, 5, 6],
  ['WR3', 2, 6, 2, 6], ['QB', 6, 6, 3, 6],
  ['RB', 6, 7, 3, 7], ['K', 3, 7, 1, 7], ['P', 9, 7, 5, 7],
];
// The side of the ball on show. The kickers stand behind the offense; everybody at once is for
// swaps from one side to the other.
const SIDES = [['off', 'Offense', (k) => SLOT[k].side !== 'def'], ['def', 'Defense', (k) => SLOT[k].side === 'def'], ['all', 'Everybody', () => true]];
const UNITS = { off: [['passOff', 'Pass offense'], ['runOff', 'Run offense']], def: [['passRush', 'Pass rush'], ['coverage', 'Coverage'], ['runDef', 'Run defense']] };

export function renderDepth() {
  const me = user(), L = S.league;
  const [side, , shows] = SIDES.find(([k]) => k === S.depthSide) ?? SIDES[0];
  const field = FORMATION.filter(([k]) => shows(k)), top = side === 'off' ? 3 : 0;
  // (The rows of the side that is not on show are left out, not left empty.)
  const at = ([, col, row, c5, r5]) => `grid-column:${col};grid-row:${row - top};--c5:${c5};--r5:${r5 - top}`;
  const kick = kickingUnit(me.lineup);
  const plays = new Set(Object.values(teamForGame(me, L).lineup));
  // With a card picked up, the others show what the swap does to the lineup in place of their
  // rating, counted like Auto-arrange: in the best lineup no swap has a plus.
  const from = S.depthSel, up = S.depthBench, worth = lineupValue(me.lineup);
  const swap = (k, id) => {
    const moves = up != null ? k && { [k]: up } : from && from !== k && (k ? { [k]: me.lineup[from], [from]: id } : { [from]: id });
    return moves ? Math.round(lineupValue({ ...me.lineup, ...moves }) - worth) : null;
  };
  const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}`;
  const rating = (v, n) => (n == null ? ovr(v) : `<span class="ovr ${n > 0 ? 'good' : n < 0 ? 'bad' : 'low'}">${signed(n)}</span>`);
  const label = (k) => `<span class="slot">${posName(k)} <span class="dj">${posWord(k)}</span></span>`;
  const cell = (F) => {
    const k = F[0], id = me.lineup[k];
    if (id == null) return `<button class="dslot ${SLOT[k].side} ${S.depthSel === k ? 'sel' : ''}" style="${at(F)}" data-act="dslot" data-slot="${k}" aria-pressed="${S.depthSel === k}">${label(k)}<span class="dn muted">Open</span></button>`;
    const p = P(id);
    const gap = p.ovr[p.best[0]] - p.ovr[k];
    const misfit = p.best[0] !== k && gap >= 6;
    const note = `Best at ${posName(p.best[0])}, ${p.ovr[p.best[0]]}`, n = swap(k, id);
    return picked(S.depthSel === k, id, SLOT[k].side, at(F), `<button class="dslot ${SLOT[k].side} ${S.depthSel === k ? 'sel' : ''}" style="${at(F)}" data-act="dslot" data-slot="${k}" draggable="true" aria-pressed="${S.depthSel === k}" title="${esc(posJob(k))}" aria-label="${posWord(k)}: ${esc(p.name)}, ${p.ovr[k]} overall${n == null ? '' : `, swap ${signed(n)}`}">
      ${label(k)}<span class="dt">${sprite(id, 'md')}${rating(p.ovr[k], n)}</span><span class="dn">${esc(p.name)}</span>
      ${k === 'K' && kick.k ? `<span class="kr" title="Makes half his kicks from ${kick.k.range} yards: snaps at the opponent's ${rangeLine(kick.k.range)}">${kick.k.range}-yd range</span>` : k === 'P' && kick.p ? `<span class="kr">${kick.p.net}-yd punts</span>` : ''}
      ${misfit ? `<span class="fitnote">${note}</span>` : ''}${powerTag(id, k)}${conditionTag(id, plays)}</button>`);
  };
  const idle = field.some(([k]) => me.lineup[k] != null && powerTag(me.lineup[k], k).includes('dormant'));
  // How each unit on show compares with the rest of the league: its letter and its place.
  const grades = draftGrades(L)[L.teams.indexOf(me)];
  const unit = ([k, name]) => `<li><span>${name}</span>${gradeHtml(grades[k], L.teams.length)}<em>${ordinal(grades[k].rank)} of ${L.teams.length}</em></li>`;
  // What Auto-arrange would do, before it is pressed; and with nothing left to do it is not there.
  const best = bestLineup(me.roster, me.lineup).lineup, better = lineupValue(best) - lineupValue(me.lineup) > 0.001, changes = lineupChanges(me.lineup, best);
  const say = !better ? 'This is your best lineup.' : changes.length ? `Auto-arrange would change: ${changedSpots(changes)}` : 'Auto-arrange would only change places within a position.';
  return `<section class="depth">
    ${pageHead({ kicker: esc(me.name), title: 'Depth chart',
    line: from ? `${esc(posJob(from))}.<br>${me.lineup[from] == null ? 'Who plays here?' : `Swap ${esc(P(me.lineup[from]).name)} with whom?`} Green helps, red costs.` : up != null ? `Where does ${esc(P(up).name)} play? Green helps, red costs.` : `<span class="with-keys">Drag a Pokémon onto another one, or click both, to swap them.</span><span class="with-touch">Tap two Pokémon to swap.</span> ${say}`,
    side: better ? '<button class="btn" data-act="autodepth">Auto-arrange</button>' : '',
    main: `<button class="btn primary" data-act="go" data-to="${L.phase === 'grades' ? 'grades' : 'season'}">Done</button>` })}
    <div class="unitbar"><div class="gm-row" role="group" aria-label="Show">${SIDES.map(([k, name]) => `<button class="btn ${side === k ? 'on' : ''}" data-act="depthside" data-side="${k}" aria-pressed="${side === k}">${name}</button>`).join('')}</div>
      <ul>${(UNITS[side] ?? [...UNITS.off, ...UNITS.def]).map(unit).join('')}</ul></div>
    <div class="gridwrap"><div class="gridiron ${side}">
      ${side === 'all' ? '<span class="gside def">Defense</span><span class="gside off">Offense</span>' : ''}
      <div class="los" style="grid-row:${4 - top}" aria-hidden="true"></div>
      ${field.map(cell).join('')}
    </div></div>
    ${me.bench.length ? `<div class="card"><h3>Bench</h3><div class="benchrow">${me.bench.map((id) => picked(S.depthBench === id, id, 'bench', '', `<button class="dslot bench ${S.depthBench === id ? 'sel' : ''}" data-act="dbench" data-id="${id}" draggable="true" aria-pressed="${S.depthBench === id}">
      <span class="slot">${posName(from ?? P(id).best[0])}</span><span class="dt">${sprite(id, 'md')}${rating(P(id).ovr[from ?? P(id).best[0]], swap(null, id))}</span><span class="dn">${esc(P(id).name)}</span>${conditionTag(id)}</button>`)).join('')}</div></div>` : '<p class="small muted">You have no bench. A draft of 28 rounds gives you 4 backups.</p>'}
    ${idle ? '<p class="small muted dormant">A grey power is off: it only works at the position named under it.</p>' : ''}
    ${Object.keys(S.league.injuries ?? {}).some((id) => me.roster.includes(Number(id))) ? '<p class="small muted">Injured Pokémon miss games until they heal. Leave them in the lineup and the best healthy backup covers each game; with no bench, a starter from the other side of the ball plays both ways.</p>' : ''}
    ${Object.keys(S.league.condition ?? {}).length ? '<p class="small muted">Sore Pokémon start the next game below full energy, and the bench subs in as they tire. A Pokémon who is out sits the next game when the bench can cover him; with no bench he plays hurt.</p>' : ''}
  </section>`;
}

// Dragging is the same swap as two taps: the picked-up card is selected, the drop target tapped.
let dragFrom = null;
if (typeof document !== 'undefined') {
  const target = (e) => e.target.closest?.('.depth .dslot');
  document.addEventListener('dragstart', (e) => {
    const el = target(e);
    if (!el) return;
    dragFrom = el;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', el.dataset.slot ?? el.dataset.id ?? '');
    el.classList.add('dragging');
  });
  document.addEventListener('dragover', (e) => {
    const el = target(e);
    if (!dragFrom || !el || el === dragFrom || (el.dataset.act === 'dbench' && dragFrom.dataset.act === 'dbench')) return;
    e.preventDefault();
    document.querySelectorAll('.depth .dslot.over').forEach((x) => x !== el && x.classList.remove('over'));
    el.classList.add('over');
  });
  document.addEventListener('dragend', () => { dragFrom?.classList.remove('dragging'); document.querySelectorAll('.depth .dslot.over').forEach((x) => x.classList.remove('over')); dragFrom = null; });
  document.addEventListener('drop', (e) => {
    const el = target(e), from = dragFrom;
    if (!from || !el || el === from) return;
    e.preventDefault();
    dragFrom = null;
    // A bench card dropped on a slot is the slot tapped first, then the bench card.
    const [a, b] = from.dataset.act === 'dbench' ? [el, from] : [from, el];
    S.depthSel = S.depthBench = null;
    depthClick(a, false);
    depthClick(b);
  });
}

export function depthClick(el, commit = true) {
  const me = user();
  // Off the bench into a spot, whichever of the two was clicked first.
  const bring = (k, id) => { const out = me.lineup[k]; me.lineup[k] = id; me.bench = me.bench.map((x) => (x === id ? out : x)).filter((x) => x != null); };
  if (el.dataset.act === 'dslot') {
    const k = el.dataset.slot;
    if (S.depthBench != null) bring(k, S.depthBench);
    else if (!S.depthSel) { S.depthSel = k; if (commit) render(); return; }
    else if (S.depthSel !== k) { [me.lineup[S.depthSel], me.lineup[k]] = [me.lineup[k], me.lineup[S.depthSel]]; }
  } else {
    const id = Number(el.dataset.id);
    if (!S.depthSel) { S.depthBench = S.depthBench === id ? null : id; if (commit) render(); return; }
    bring(S.depthSel, id);
  }
  S.depthSel = S.depthBench = null;
  save(); render();
}
