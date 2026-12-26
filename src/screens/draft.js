// Draft room and draft grades, with the post-draft trade offer (and the deal cards the trade desk shares).
import { ATTRS, BASELINE, PLAYERS, SLOT, SLOT_KEYS, bestLineup } from '../ratings.js';
import { TYPE_COLORS, TYPE_TRAITS } from '../types.js';
import * as LG from '../league.js';
import { SCHEMES, coachLabel, schemeDraft } from '../coach.js';
import { render, setScreen } from '../app.js';
import { S, clearTimers, save, timers } from '../state.js';
import { P, abilityText, esc, ovr, pageHead, posJob, posName, posWord, powerHtml, sprite, teamBadge, teamMark, typeChips, user } from '../ui.js';
import { shareCardHtml } from './share.js';
import { send as netSend } from '../net.js';
import { look3d } from '../viewer3d.js';
import * as TR from '../trades.js';

// ---------- draft ----------
// The board's Fit is the number it sorts by. With "Best open slot", that is a Pokémon's value
// to your roster: the slot's weight times how far its rating there clears a typical starter
// (LG.slotValue), at the open slot where that is highest, plus what the style you chose adds to
// that position; once every slot is filled, 90% of the weighted gap to the starter it would back
// up (LG.benchValue). Rated at one position, Fit is the rating there, and the board sorts by that.
const TOP_POSITIONS = 3;
const playsAt = (id, k) => P(id).best.slice(0, TOP_POSITIONS).includes(k);

// The spot a Pokémon goes to if you draft him now: the one chosen on his card, the one you picked out
// on the team sheet when he can play there (the board lists only those who can), an open one of the
// position the board is rated at, else his best open spot. The rows, the card, the bar on a phone, the
// queue and the marked box all show this one, and every way to draft him puts him there.
export function spotFor(team, id, d = S.draft) {
  const open = LG.openSlots(team);
  if (d.spot?.id === id && open.includes(d.spot.slot)) return d.spot.slot;
  if (open.includes(d.needs) && playsAt(id, d.needs)) return d.needs;
  const rated = d.rate === 'fit' ? [] : open.filter((k) => posName(k) === posName(d.rate));
  return rated.length ? rated.reduce((a, b) => (LG.slotValue(id, b) > LG.slotValue(id, a) ? b : a)) : LG.bestOpenSlot(team, id);
}

const lean = (team, slot) => schemeDraft(team.coach, SLOT[slot].group);
// (slot: where he is rated; to: where he goes. They differ only when the position asked for is filled,
// and for the bench.)
export function draftFit(team, id, d = S.draft) {
  const p = P(id), to = spotFor(team, id, d);
  if (d.rate !== 'fit') {
    const k = posName(to) === posName(d.rate) ? to : d.rate;
    return { slot: k, to, v: p.ovr[k], score: p.ovr[k], rated: true };
  }
  if (to !== 'BENCH') return { slot: to, to, v: p.ovr[to], score: LG.slotValue(id, to) + lean(team, to), open: true };
  const b = LG.benchValue(team, id);
  return { slot: b.slot, to, v: p.ovr[b.slot], score: b.score, incumbent: b.incumbent };
}
// The queue is not rated at one position: it keeps to the spots its Pokémon are there for.
const queueFit = (team, id) => draftFit(team, id, { ...S.draft, rate: 'fit' });
const fitNum = (f) => (f.rated ? String(f.v) : `${f.score >= 0 ? '+' : '−'}${Math.abs(Math.round(f.score))}`);

// Where a Pokémon ranks at a slot among the ones still on the board (1: the best left).
function rankerFor(L, team) {
  const pool = LG.available(L).filter((id) => !LG.blockReason(L, team, id));
  const cache = {};
  return (id, k) => {
    const list = (cache[k] ??= pool.map((x) => P(x).ovr[k]).sort((a, b) => b - a));
    const v = P(id).ovr[k];
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] > v) lo = mid + 1; else hi = mid; }
    return lo + 1;
  };
}
const nth = (n) => (n === 1 ? 'Best' : `${n}${(n % 100 >= 11 && n % 100 <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}-best`);

// One line for the board: why the Fit is what it is.
function fitShort(f, rank) {
  // (Where he goes counts more than his place in a list that is in that order anyway, and a phone has
  // room for one of the two.)
  if (f.rated && f.to !== f.slot) return `Goes to ${f.to === 'BENCH' ? 'the bench' : posName(f.to)}`;
  if (f.rated || f.open) return `${nth(rank)} ${posName(f.slot)} left`;
  return `Backs up your ${posName(f.slot)}`;
}

// The ratings that count at a spot, by name and the most important first: on the board the three
// his overall there is made of, on his card the next most useful ones too. The one the board is
// sorted by is always among them.
const ALSO = { QB: ['awr', 'agi'], RB: ['agi', 'acl'], OL: ['sta', 'awr', 'spd'], WR: ['acl', 'agi'], TE: ['spd', 'acc'], DL: ['tkl', 'sta', 'spd'], LB: ['awr', 'spd'], CB: ['acl', 'awr', 'tkl'], S: ['awr', 'acl'], K: ['awr'], P: ['awr'] };
const madeOf = (slot) => Object.entries(SLOT[slot].w).sort((a, b) => b[1] - a[1]).map(([k]) => k);
function ratingsHtml(p, slot, count, by = null) {
  const own = madeOf(slot), show = [...new Set([...own, ...ALSO[SLOT[slot].group]])].slice(0, count);
  if (ATTRS[by] && !show.includes(by)) show[show.length - 1] = by;
  return show.map((k) => `<span class="${own.includes(k) ? 'own' : ''} ${k === by ? 'by' : ''}"><i>${ATTRS[k]}</i><b>${p.attrs[k]}</b></span>`).join('');
}
// The other job a Pokémon can do well, when there is one: "also FS 94".
function alsoHtml(p, slot) {
  if (p.wildcard) return '<span class="also">All-rounder</span>';
  const k = p.best.find((x) => posName(x) !== posName(slot));
  return p.ovr[k] >= 78 ? `<span class="also">also ${posName(k)} ${p.ovr[k]}</span>` : '';
}

// The longer case for a pick, for the detail card.
function whyHtml(L, team, id) {
  const f = draftFit(team, id), p = P(id), at = posName(f.slot);
  const rank = rankerFor(L, team)(id, f.slot);
  const cur = team.slots[f.slot];
  const lines = [];
  if (f.rated) {
    lines.push(`${nth(rank)} ${at} left at ${f.v}.${cur != null ? ` You start ${esc(P(cur).name)} (${P(cur).ovr[f.slot]}) there, so he goes to ${f.to === 'BENCH' ? 'the bench' : posName(f.to)}.` : ` Your ${at} spot is open.`}`);
  } else if (f.open) {
    lines.push(`${nth(rank)} ${at} left, and you still need one.`);
    lines.push(`Fit ${fitNum(f)}: ${f.v} at ${at} against ${BASELINE[f.slot]} for a typical starter, times how much the ${at} spot counts${lean(team, f.slot) ? `, and ${lean(team, f.slot)} for your ${esc(SCHEMES[team.coach].name)} style` : ''}.`);
  } else {
    const inc = f.incumbent != null ? P(f.incumbent) : null;
    const gap = inc ? f.v - inc.ovr[f.slot] : 0;
    lines.push(inc ? (gap > 0 ? `Beats your ${at} ${esc(inc.name)} (${inc.ovr[f.slot]}) by ${gap}. He goes to the bench first: start him on the depth chart.` : `Backup ${at}, ${-gap} under ${esc(inc.name)} (${inc.ovr[f.slot]}).`) : `Backup ${at}.`);
    lines.push(`Fit ${fitNum(f)}: 90% of that gap, times how much the ${at} spot counts.`);
  }
  const next = nextOwnPick(L, team.id);
  if (next != null) {
    const between = next - L.pickIndex - (L.picks[L.pickIndex]?.team === team.id ? 1 : 0);
    const better = rank - 1;
    lines.push(between > 0 ? `${between} pick${between === 1 ? '' : 's'} before your next turn${L.picks[L.pickIndex]?.team === team.id ? ' after this one' : ''}${better ? `; ${better} better ${at}${better === 1 ? ' is' : 's are'} still on the board` : ''}.` : 'You pick again right after this.');
  }
  if (p.legendary) lines.push('Legendary.');
  return `<div class="why"><h4>Why this player</h4>${lines.map((l) => `<p class="small">${l}</p>`).join('')}</div>`;
}
function nextOwnPick(L, teamId) {
  for (let i = L.pickIndex + (L.picks[L.pickIndex]?.team === teamId ? 1 : 0); i < L.picks.length; i++) if (L.picks[i].team === teamId) return i;
  return null;
}

// Your queue: the Pokémon you starred, in order, while they are still on the board.
export function draftQueue(L = S.league, team = user()) {
  const free = new Set(LG.available(L));
  return (L.draftQueue ?? []).filter((id) => free.has(id));
}
export function queueTop(L = S.league, team = user()) {
  return draftQueue(L, team).find((id) => !LG.blockReason(L, team, id)) ?? null;
}
export function toggleQueue(id) {
  const L = S.league, q = (L.draftQueue ??= []);
  const i = q.indexOf(id);
  if (i >= 0) q.splice(i, 1); else q.push(id);
  L.draftQueue = draftQueue(L);
  save();
}
export function moveQueue(id, by) {
  const L = S.league, q = (L.draftQueue = draftQueue(L));
  const i = q.indexOf(id), j = i + by;
  if (i < 0 || j < 0 || j >= q.length) return;
  [q[i], q[j]] = [q[j], q[i]];
  save();
}
// The pick the clock (or auto-draft) makes for you: the top of your queue, else the board's first name
// (whatever you searched for or sorted by), each at the spot the page shows for him.
function autoChoice(L, teamId) {
  const team = L.teams[teamId];
  if (!team.user) return LG.aiChoosePick(L, teamId);
  const q = S.online ? null : queueTop(L, team);
  if (q != null) return { id: q, slot: queueFit(team, q).to };
  const first = boardIds({ ...S.draft, search: '', type: '', gen: '', sort: 'fit' })[0];
  return first ? { id: first.id, slot: first.fit.to } : LG.aiChoosePick(L, teamId, true);
}
// Online the server keeps the clock. It is told whom that would be, so he is who it takes for you.
let aimed = '';
function tellAim(L, myTurn) {
  const c = myTurn && !S.net?.autoDraft ? autoChoice(L, user().id) : null, sig = c ? [L.pickIndex, c.id, c.slot].join() : '';
  if (sig === aimed) return;
  aimed = sig;
  if (c) netSend({ t: 'aim', id: c.id, slot: c.slot });
}

function boardIds(d = S.draft) {
  const L = S.league, me = user();
  const q = d.search.trim().toLowerCase();
  const open = LG.openSlots(me);
  const need = typeof d.needs === 'string' && open.includes(d.needs) ? d.needs : null;
  // Drafted Pokémon leave the board, and so do ones this team can't take (type cap). Open
  // spots keeps the ones with an open slot among their best three positions.
  const ids = LG.available(L).filter((id) => !LG.blockReason(L, me, id) && (!q || P(id).name.toLowerCase().includes(q)) && (!d.type || P(id).types.includes(d.type)) && (!d.gen || P(id).gen === Number(d.gen))
    && (need ? playsAt(id, need) : !d.needs || !open.length || open.some((k) => playsAt(id, k))));
  // (With another spot chosen on his card, his row says so too, and he keeps his place in the list.)
  const by = { ...d, needs: need, spot: null };
  const rows = ids.map((id) => {
    const own = draftFit(me, id, by);
    return { id, fit: d.spot?.id === id ? draftFit(me, id, { ...by, spot: d.spot }) : own, at: own.open ? LG.boardOrder(own.score, id, own.slot) : own.score };
  });
  const key = d.sort;
  rows.sort((a, b) => key === 'fit' ? b.at - a.at
    : key === 'name' ? P(a.id).name.localeCompare(P(b.id).name) : P(b.id).attrs[key] - P(a.id).attrs[key]);
  return rows;
}

// The board's first name you can take: who the card and the phone's bar put forward until you pick
// a row yourself, on your turn and while you wait for your first pick of this draft.
let topId = null;
const lastPick = () => S.league.picks.slice(0, S.league.pickIndex).reverse().find((p) => S.league.teams[p.team].user)?.player ?? null;
const shownId = () => S.draft.sel ?? (LG.currentPick(S.league)?.team === user().id || lastPick() == null ? topId : null);
// The open spot whoever is picked out would take: marked on the team sheet.
const nextSpot = () => { const me = user(), id = shownId(); return id != null && !me.roster.includes(id) ? spotFor(me, id) : null; };

// The board is drawn a page at a time, the next one as the list is scrolled toward its end: all five
// hundred names at once took a quarter of a second to lay out, and that after every single pick.
const PAGE = 60;
let board = [], drawn = PAGE, asked = '';
export function boardRowsHtml() {
  const L = S.league, me = user(), d = S.draft, ask = [d.search, d.type, d.gen, d.needs, d.rate, d.sort].join('|');
  if (ask !== asked) { asked = ask; drawn = PAGE; }
  board = boardIds();
  topId = board.find(({ id }) => !LG.blockReason(L, me, id))?.id ?? null;
  if (!board.length) return '<tr><td colspan="4" class="empty">No Pokémon match. Clear the search or the filters.</td></tr>';
  return rowsHtml(0, drawn);
}
export function growBoard(list) {
  if (drawn >= board.length || list.scrollTop + list.clientHeight * 2 < list.scrollHeight) return;
  list.querySelector('#board-body')?.insertAdjacentHTML('beforeend', rowsHtml(drawn, drawn += PAGE));
}
function rowsHtml(from, to) {
  const L = S.league, me = user();
  const myTurn = LG.currentPick(L)?.team === me.id;
  const rank = rankerFor(L, me);
  const queued = new Set(draftQueue(L, me));
  const canQueue = !S.online;
  return board.slice(from, to).map(({ id, fit }) => {
    const p = P(id);
    const block = LG.blockReason(L, me, id);
    const why = fitShort(fit, rank(id, fit.slot));
    return `<tr class="${shownId() === id ? 'sel' : ''}" data-act="select" data-id="${id}">
      <td class="pk">${sprite(id, 'md')}<span><b>${esc(p.name)}</b>${p.legendary ? '<i class="leg">Legendary</i>' : ''}<span class="types">${typeChips(p.types)}${alsoHtml(p, fit.slot)}</span></span></td>
      <td class="fit"><div class="fitcell"><span class="fitsub"><span class="slot">${posName(fit.slot)}</span>${ovr(fit.v)}${fit.rated ? '' : `<b class="fitnum">${fitNum(fit)}</b>`}</span><span class="fitwhy">${esc(why)}</span></div></td>
      <td class="rat"><div>${ratingsHtml(p, fit.slot, 3, S.draft.sort)}</div></td>
      <td class="acts">${canQueue ? `<button class="btn tiny ghost star ${queued.has(id) ? 'on' : ''}" data-act="queue" data-id="${id}" aria-pressed="${queued.has(id)}" title="${queued.has(id) ? 'Take off your queue' : 'Add to your queue'}">${queued.has(id) ? '★' : '☆'}</button>` : ''}<button class="btn tiny ${myTurn && !block ? 'primary' : ''}" data-act="draftbtn" data-id="${id}" ${myTurn && !block ? '' : 'disabled'} title="${block ? esc(block) : ''}">${block ? 'Blocked' : 'Draft'}</button></td>
    </tr>`;
  }).join('');
}

// Your team as it fills up, beside the board where there is room for it: the offense on the left,
// the defense on the right. An open spot puts who could play there on the board; a filled one
// shows who does.
const UNITS = [['QB', 'RB', 'WR1', 'WR2', 'WR3', 'TE'], ['LT', 'LG', 'C', 'RG', 'RT'], ['LE', 'DE', 'DT1', 'DT2', 'OLB', 'MLB'], ['CB1', 'CB2', 'CB3', 'FS', 'SS', 'K', 'P']];
function sheetHtml(team) {
  const left = LG.openSlots(team).length, on = S.draft.needs, next = nextSpot();
  const spot = (k) => {
    const id = team.slots[k];
    return id != null ? `<button class="spot has" data-act="select" data-id="${id}" title="${esc(P(id).name)}, ${P(id).ovr[k]}"><b>${posName(k)}</b>${sprite(id, 'sm')}</button>`
      : `<button class="spot ${on === k ? 'on' : next === k ? 'next' : ''}" data-act="needslot" data-slot="${k}" aria-pressed="${on === k}" title="${esc(posJob(k))}"><b>${posName(k)}</b></button>`;
  };
  return `<p class="needs-l sheet-l">${left ? `Still need ${left}` : 'All filled'}</p>
    <div class="sheet"><div>${[...UNITS[0], ...UNITS[1], 'K'].map(spot).join('')}</div><div>${[...UNITS[2], ...UNITS[3].filter((k) => k !== 'K')].map(spot).join('')}</div></div>`;
}

// The same in one line, where there is not: the positions still open, each a filter (and how
// many, when it is more than one).
function needsHtml(team) {
  const open = LG.openSlots(team), d = S.draft;
  if (!open.length) return `<div class="needs"><span class="muted small">Every spot is filled. Fit now rates each Pokémon as a backup.</span></div>`;
  const by = new Map();
  for (const k of open) by.set(posName(k), [...(by.get(posName(k)) ?? []), k]);
  return `<div class="needs"><span class="needs-l">Still need</span>
    ${[...by].map(([n, ks]) => { const on = ks.includes(d.needs); return `<button class="chip-btn ${on ? 'on' : ''}" data-act="needslot" data-slot="${on ? d.needs : ks[0]}" title="${esc(posJob(n))}" aria-pressed="${on}">${n}${ks.length > 1 ? ` <i>${ks.length}</i>` : ''}</button>`; }).join('')}</div>`;
}

function queueHtml(L, team, myTurn) {
  if (S.online) return '';
  const q = draftQueue(L, team), top = queueTop(L, team);
  return `<div class="card queue"><h3>Your queue <span class="muted">${q.length || ''}</span></h3>
    ${q.length ? `<ol class="qlist">${q.map((id, i) => {
    const block = LG.blockReason(L, team, id);
    const f = queueFit(team, id);
    return `<li class="${block ? 'blocked' : ''}">${sprite(id, 'xs')}<button class="qname" data-act="select" data-id="${id}">${esc(P(id).name)}</button><span class="slot">${f.to === 'BENCH' ? 'Bench' : posName(f.to)}</span>${ovr(f.v)}
      <span class="qbtns"><button class="btn tiny ghost" data-act="queueup" data-id="${id}" ${i ? '' : 'disabled'} aria-label="Move ${esc(P(id).name)} up">↑</button><button class="btn tiny ghost" data-act="queuedown" data-id="${id}" ${i < q.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(P(id).name)} down">↓</button><button class="btn tiny ghost" data-act="queue" data-id="${id}" aria-label="Take ${esc(P(id).name)} off your queue">✕</button></span></li>`;
  }).join('')}</ol>` : `<p class="small muted">Star Pokémon on the board (☆) to line them up. When the pick clock runs out, or auto-draft picks for you, it takes the top of your queue first, then the best fit on the board.</p>`}
    ${q.length ? `<div class="actions"><button class="btn" data-act="draftqueue" ${myTurn && top != null ? '' : 'disabled'}>${top != null ? `Draft ${esc(P(top).name)}` : 'Nobody you can draft'}</button>
      <label class="check small"><input type="checkbox" id="d-qauto" ${S.draft.queueAuto ? 'checked' : ''}> Draft my queue when I'm on the clock</label></div>` : ''}
  </div>`;
}

// Trade down while you are on the clock, and the swaps made so far this draft.
function swapsHtml(L, myTurn) {
  if (S.online) return '';
  const season = L.season ?? 1;
  const done = (L.draftDeals ?? []).filter((x) => x.season === season);
  const offers = myTurn && !S.draft.autoAll ? TR.draftSwapOffers(L) : [];
  if (!offers.length && !done.length) return '';
  const lab = (i) => esc(TR.draftPickLabel(L, i, true));
  const full = (i) => esc(TR.draftPickLabel(L, i));
  return `<div class="card swaps"><h3>Trade down</h3>
    ${offers.length ? `<p class="small muted">Teams picking soon will move up. Two picks each way, so your roster still fills. (Pick 1.2 is the second one of round 1.)</p>
    <ul class="swaplist">${offers.map((o) => `<li>${teamBadge(L.teams[o.team])}<span class="small">You get <b title="${full(o.get[0])}">${lab(o.get[0])}</b> and <b title="${full(o.get[1])}">${lab(o.get[1])}</b> for <b title="${full(o.give[0])}">${lab(o.give[0])}</b> and <b title="${full(o.give[1])}">${lab(o.give[1])}</b></span>
      <button class="btn tiny" data-act="draftswap" data-team="${o.team}">Accept</button></li>`).join('')}</ul>` : ''}
    ${done.length ? `<p class="small muted">${done.map((x) => `You sent ${lab(x.give[0])} and ${lab(x.give[1])} to ${esc(L.teams[x.team].abbr)} for ${lab(x.get[0])} and ${lab(x.get[1])}.`).join(' ')}</p>` : ''}
  </div>`;
}

export function draftSwap(teamId) {
  const L = S.league;
  if (S.online || L.phase !== 'draft') return;
  if (!TR.acceptDraftSwap(L, teamId)) { render(); return; }
  clearTimers();
  afterPick();
}

// The latest picks across the banner, newest first: how the other teams' turns go by while you
// wait. (told: how many picks the last render showed, so only the new ones slide in.)
let told = 0;
function tickerHtml(L) {
  const list = L.picks.slice(0, L.pickIndex).map((p, i) => ({ p, no: i + 1 })).slice(-12).reverse();
  const fresh = L.pickIndex > told ? Math.min(3, L.pickIndex - told) : 0;
  told = L.pickIndex;
  if (!list.length) return '<p class="ticker muted small">The picks go by here.</p>';
  return `<ol class="ticker" aria-label="Latest picks">${list.map(({ p, no }, i) => {
    const t = L.teams[p.team];
    return `<li class="${t.user ? 'me' : ''} ${i < fresh ? 'new' : ''}" style="--team:${t.color}" title="${esc(t.name)}"><em>${no}</em>${teamMark(t, 22)}${sprite(p.player, 'xs')}<b>${esc(P(p.player).name)}</b><span>${p.slot === 'BENCH' ? 'Bench' : posName(p.slot)}</span></li>`;
  }).join('')}</ol>`;
}

// Your own pick, announced over the banner for a moment. The other teams' turns redraw the page
// under it, so it carries on from where it was rather than starting over.
const PICK_SHOW_MS = 2800;
function announce(id) {
  const L = S.league, i = L.pickIndex - 1;
  S.draft.took = { id, no: i + 1, round: L.picks[i]?.round, slot: L.picks[i]?.slot, at: performance.now() };
  setTimeout(() => document.querySelector('.picked')?.remove(), PICK_SHOW_MS);
}
function tookHtml(me) {
  const T = S.draft.took, ms = T ? performance.now() - T.at : PICK_SHOW_MS;
  if (ms >= PICK_SHOW_MS) return '';
  return `<div class="picked" style="--team:${me.color};--t:-${Math.round(ms)}ms"><span class="pk-crest">${teamMark(me, 76)}</span>${sprite(T.id, 'lg')}
    <div><p class="eyebrow">Round ${T.round}, pick ${T.no} · ${esc(me.name)} take</p><p class="pk-name">${esc(P(T.id).name)}</p></div><p class="pk-at"><b>${SLOT[T.slot] ? posName(T.slot) : 'Bench'}</b><span>${P(T.id).ovr[T.slot] ?? ''}</span></p></div>`;
}

// On a phone the pick is made from a bar along the bottom edge: the row you tapped (or the best
// fit), and Draft. While others pick it says whose turn it is and how long until yours.
export function pickBarHtml() {
  const L = S.league, me = user(), pk = LG.currentPick(L);
  if (!pk) return '';
  if (pk.team !== me.id) {
    const next = nextOwnPick(L, me.id), away = next - L.pickIndex;
    return `<span class="pb-t"><span><b>${esc(L.teams[pk.team].name)} pick</b><small>${next == null ? 'You have no picks left' : `You are up in ${away} pick${away === 1 ? '' : 's'}`}</small></span></span>
      ${S.online ? '' : `<button class="btn primary" data-act="draftskip">${S.draft.autoAll ? 'Finish the draft' : 'Skip to my pick'}</button>`}`;
  }
  const id = me.roster.includes(S.draft.sel) ? topId : shownId();
  if (id == null) return '<span class="pb-t"><span><b>You are on the clock</b><small>Nobody matches the filters</small></span></span>';
  const f = draftFit(me, id), block = LG.blockReason(L, me, id);
  return `<button class="pb-t" data-act="draftinfo" aria-label="More about ${esc(P(id).name)}">${sprite(id, 'sm')}<span><b>${esc(P(id).name)}</b><small>${S.draft.sel === id ? '' : 'Best fit · '}${f.to === 'BENCH' ? `Bench, ${posName(f.slot)} ${f.v}` : `${posName(f.to)} ${P(id).ovr[f.to]}`}</small></span></button>
    <button class="btn primary" data-act="draftbtn" data-id="${id}" ${block ? 'disabled' : ''}>${block ? esc(block) : `Pick ${L.pickIndex + 1} · Draft`}</button>`;
}
// Picks him out: a row of the board, one of your own team, or one in your queue.
export function pickOut(id) { S.draft.sel = id; S.draft.selAt = S.league.pickIndex; }
// A row picked: its card and the phone's bar follow.
export function showPicked() {
  for (const [id, html] of [['detail', detailHtml], ['pickbar', pickBarHtml]]) { const el = document.getElementById(id); if (el) el.innerHTML = html(); }
  document.querySelectorAll('#board-body tr.sel').forEach((r) => r.classList.remove('sel'));
  document.querySelector(`#board-body tr[data-id="${shownId()}"]`)?.classList.add('sel');
  document.querySelector('.spot.next')?.classList.remove('next');
  document.querySelector(`.spot[data-slot="${nextSpot()}"]:not(.on)`)?.classList.add('next');
}
// Typed in the search box: the rows change under it, and whoever is best among them is put forward.
export function searchBoard(text) {
  S.draft.search = text;
  document.getElementById('board-body').innerHTML = boardRowsHtml();
  showPicked();
}

export function renderDraft() {
  const L = S.league, me = user(), d = S.draft;
  // (Whoever you had picked out is gone: another team took him, or, online, he was drafted for you when
  // your time was up. The card goes back to the best fit.)
  if (d.sel != null && !LG.available(L).includes(d.sel) && (!me.roster.includes(d.sel) || L.picks.findIndex((p) => p.player === d.sel) >= d.selAt)) d.sel = null;
  // (The spot you had picked out is filled: the whole board is back.)
  if (me.slots[d.needs] != null) d.needs = false;
  const pk = LG.currentPick(L);
  const onClock = pk ? L.teams[pk.team] : null;
  const myTurn = onClock?.id === me.id;
  const types = Object.keys(TYPE_COLORS);
  // One entry per position in the rating list: WR1 and WR2 are the same job.
  const jobs = [...new Map(SLOT_KEYS.map((k) => [posName(k), k]).reverse()).entries()].reverse();
  const set = [d.type, d.gen, d.sort !== 'fit', d.needs === true].filter(Boolean).length;
  const rows = boardRowsHtml(); // (First: everything else follows whom the board puts forward.)
  if (S.online) tellAim(L, myTurn);
  const clock = S.online ? onlineClockHtml(myTurn, onClock) : !myTurn || d.autoAll ? ''
    : S.setup.clock ? `<span class="clocknum" id="pick-clock">${d.clock}</span><span>seconds, then auto-pick</span>` : '<span>Take your time</span>';
  return `<section class="draft">
    <div class="draft-head">
      ${tookHtml(me)}
      <div class="draft-t">
        <p class="eyebrow">${(L.season ?? 1) > 1 ? `Season ${L.season} draft · ` : ''}Round ${pk?.round ?? '-'} of ${L.picks[L.picks.length - 1].round} · Pick ${L.pickIndex + 1} of ${L.picks.length}${pk?.from != null ? ` · ${esc(L.teams[pk.from].abbr)}'s pick, traded` : ''}</p>
        <h1>${myTurn ? 'You are on the clock' : `${esc(onClock?.name ?? '')}${S.online ? '' : ' are picking'}`}</h1>
        ${S.online && !myTurn && onClock ? `<p class="small muted">${onClock.human ? `${esc(onClock.coachName)} is on the clock` : 'The AI picks for this team'}</p>` : ''}
      </div>
      ${clock ? `<div class="clockbox ${myTurn ? 'live' : ''}">${clock}</div>` : ''}
      <div class="head-actions">
        ${S.online ? `<button class="btn ${S.net?.autoDraft ? 'primary' : ''}" data-act="onlineautodraft">${S.net?.autoDraft ? 'Stop auto-draft' : 'Auto-draft my picks'}</button>`
    : `${!myTurn || d.autoAll ? `<button class="btn primary" data-act="draftskip">${d.autoAll ? 'Finish the draft now' : 'Skip to my pick'}</button>` : ''}
        <button class="btn" data-act="autodraft">${d.autoAll ? 'Stop auto-draft' : 'Auto-draft the rest'}</button>`}
      </div>
      ${tickerHtml(L)}
    </div>
    <div class="draft-grid">
      <div class="board card">
        <div class="filters">
          <input id="d-search" type="search" placeholder="Search" value="${esc(d.search)}" aria-label="Search Pokémon">
          <select id="d-rate" aria-label="Rate at position"><option value="fit" ${d.rate === 'fit' ? 'selected' : ''}>Best open spot</option>${jobs.map(([n, k]) => `<option value="${k}" ${d.rate === k ? 'selected' : ''}>Rate at ${n}</option>`).join('')}</select>
          <button class="btn ${set ? 'on' : ''}" data-act="filters" aria-expanded="${!!d.more}">Filters${set ? ` · ${set}` : ''}</button>
          ${d.more ? `<select id="d-type" aria-label="Type filter"><option value="">All types</option>${types.map((t) => `<option ${d.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <select id="d-gen" aria-label="Generation filter"><option value="">All generations</option>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}" ${String(d.gen ?? '') === String(n) ? 'selected' : ''}>Generation ${n}</option>`).join('')}</select>
          <select id="d-sort" aria-label="Sort the board"><option value="fit" ${d.sort === 'fit' ? 'selected' : ''}>Sort by fit</option><option value="name" ${d.sort === 'name' ? 'selected' : ''}>Sort by name</option>${Object.entries(ATTRS).map(([k, l]) => `<option value="${k}" ${d.sort === k ? 'selected' : ''}>Sort by ${l.toLowerCase()}</option>`).join('')}</select>
          ${LG.openSlots(me).length ? `<label class="check small"><input type="checkbox" id="d-needs" ${d.needs ? 'checked' : ''}> Open spots only</label>` : ''}` : ''}
        </div>
        ${needsHtml(me)}
        ${sheetHtml(me)}
        <div class="tablewrap">
          <table class="board-table">
            <thead><tr><th><button class="sort ${d.sort === 'name' ? 'on' : ''}" data-act="sort" data-key="name">Pokémon</button></th>
            <th><button class="sort ${d.sort === 'fit' ? 'on' : ''}" data-act="sort" data-key="fit" title="${d.rate === 'fit' ? 'Value to your roster: the slot weight times the rating over a typical starter, at the spot shown. Of two alike, whoever does more for your draft grades comes first' : `Rating at ${posName(d.rate)}`}">${d.rate === 'fit' ? 'Fit' : posName(d.rate)}</button></th>
            <th class="rat">Why that rating</th><th class="acts"><span class="sr">Draft</span></th></tr></thead>
            <tbody id="board-body">${rows}</tbody>
          </table>
        </div>
      </div>
      <div class="card detail" id="detail">${detailHtml()}</div>
      ${swapsHtml(L, myTurn)}
      ${queueHtml(L, me, myTurn)}
      ${me.roster.length ? `<div class="card roster"><h3>Your roster <span class="muted">${me.roster.length} of ${L.settings.rounds}</span></h3>${rosterSlotsHtml(me)}</div>` : ''}
    </div>
    <div class="pickbar" id="pickbar">${pickBarHtml()}</div>
  </section>`;
}

// Everybody you have, by position, then the bench. (The spots still open are part of the board.)
function rosterSlotsHtml(team) {
  const row = (id, k, at) => `<li><button data-act="select" data-id="${id}"><span class="slot">${at}</span>${sprite(id, 'xs')}<span>${esc(P(id).name)}</span>${ovr(P(id).ovr[k])}</button></li>`;
  return `<ul class="slots">${UNITS.flat().filter((k) => team.slots[k] != null).map((k) => row(team.slots[k], k, posName(k))).join('')}${team.bench.map((id) => row(id, P(id).best[0], 'Bench')).join('')}</ul>`;
}

// The type matchups against everyone rivals have drafted, as net verdicts with the names.
function rivalEdgeHtml({ good, bad, total }) {
  if (!total) return '<p class="small muted">Type matchups show here once rivals have drafted.</p>';
  const names = (ids) => ids.slice(0, 3).map((x) => esc(P(x).name)).join(', ') + (ids.length > 3 ? ` and ${ids.length - 3} more` : '');
  if (!good.length && !bad.length) return '<p class="small muted">No type edge either way on the rosters drafted so far.</p>';
  return `<p class="small">Against the ${total} Pokémon on rival rosters: <span class="good">you have the edge on <b>${good.length}</b></span>${good.length ? ` (${names(good)})` : ''},
    <span class="bad">they have the edge on <b>${bad.length}</b></span>${bad.length ? ` (${names(bad)})` : ''}.</p>`;
}

// The card beside the board: who, Draft, and why, then the facts. With no row picked it puts
// the best fit forward while you are on the clock, and the one you took last while you wait.
export function detailHtml() {
  const L = S.league, me = user();
  const myTurn = LG.currentPick(L)?.team === me.id;
  const id = shownId() ?? (myTurn ? null : lastPick());
  if (id == null || !PLAYERS[id]) return `<p class="muted">Pick a row on the board to read up on a Pokémon while the others choose: its positions, ability, power and type matchups.</p>`;
  const p = P(id), taken = me.roster.includes(id), at = SLOT_KEYS.find((k) => me.slots[k] === id) ?? p.best[0];
  const to = taken ? at : spotFor(me, id), fit = to === 'BENCH' ? draftFit(me, id) : { slot: to, v: p.ovr[to] };
  const block = LG.blockReason(L, me, id);
  // Where he can go: each job once (WR1 and WR2 are one), first the spot the board has for him, then what he does best.
  const first = spotFor(me, id, { ...S.draft, spot: null });
  const open = LG.openSlots(me).sort((a, b) => (b === first) - (a === first) || p.ovr[b] - p.ovr[a]).filter((k, i, all) => all.findIndex((x) => posName(x) === posName(k)) === i);
  const edge = LG.rivalEdge(L, id);
  const s = p.stats;
  return `${taken ? `<p class="eyebrow">${id === lastPick() ? 'Your last pick' : 'On your team'}</p>` : S.draft.sel == null ? '<p class="eyebrow">Best fit for you</p>' : ''}<div class="dhead">${look3d(id, sprite(id, 'lg'))}<div><h3>${esc(p.name)}</h3><p class="dh-at"><span class="slot">${posName(fit.slot)}</span>${ovr(fit.v)}</p><p class="dh-job small muted">${esc(posJob(fit.slot))}</p><div class="types">${typeChips(p.types)}</div></div></div>
    ${taken ? '' : `<div class="draftto">
      <button class="btn primary" data-act="draftsel" data-id="${id}" ${myTurn && !block ? '' : 'disabled'}>${block ? esc(block) : myTurn ? `Draft ${esc(p.name)}` : 'Wait for your pick'}</button>
      <select id="d-slot" aria-label="Draft into slot">${open.map((k) => `<option value="${k}" ${k === to ? 'selected' : ''}>as ${posName(k)} · ${p.ovr[k]}</option>`).join('')}${open.length === 0 ? '<option value="BENCH">to the bench</option>' : ''}</select>
    </div>`}
    ${taken ? '' : whyHtml(L, me, id)}
    <div class="rat">${ratingsHtml(p, fit.slot, 6)}</div>
    <h4>Best positions</h4>
    <ul class="best">${bestAt(p).map((k) => (posName(k) === posName(fit.slot) ? fit.slot : k)).map((k) => `<li title="${esc(posJob(k))}"><span class="slot">${posName(k)}</span>${posWord(k)}${ovr(p.ovr[k])}</li>`).join('')}</ul>
    ${powerHtml(id)}
    <p class="small"><b>${esc(p.ability)}.</b> ${esc(abilityText(id))}</p>
    ${p.types.map((t) => `<p class="small"><b>${t} trait.</b> ${TYPE_TRAITS[t].text}</p>`).join('')}
    ${rivalEdgeHtml(edge)}
    ${typeCapHtml(L, me, p)}
    <p class="small muted mono">Gen ${p.gen} · ${(p.height / 10).toFixed(1)} m · ${(p.weight / 10).toFixed(1)} kg<br>HP ${s.hp} · Atk ${s.atk} · Def ${s.def} · SpA ${s.spa} · SpD ${s.spd} · Spe ${s.spe}</p>`;
}
// Its best three positions, each named once (WR1 and WR2 are one job).
const bestAt = (p) => p.best.filter((k, i) => p.best.findIndex((x) => posName(x) === posName(k)) === i).slice(0, 3);

// How many of your Pokémon share each of this one's types, and the limit, which counts only the
// first type: those that have it second are named by themselves, so a stack it lets through shows.
function typeCapHtml(L, team, p) {
  const prim = (t) => team.roster.filter((x) => P(x).types[0] === t).length;
  const second = (t) => team.roster.filter((x) => P(x).types[1] === t).length;
  const parts = p.types.map((t, i) => {
    const a = prim(t), b = second(t);
    return `${a} ${t}${i === 0 && L.settings.typeCap ? ' (4 allowed)' : ''}${b ? `, ${b} more with ${t} second` : ''}`;
  });
  return `<p class="small muted">On your roster: ${parts.join(' · ')}</p>`;
}

// Online: the server's pick clock, counted down here between updates.
const pickSecs = () => (S.net?.pickAt ? Math.max(0, Math.ceil((S.net.pickAt - Date.now()) / 1000)) : null);
function onlineClockHtml(myTurn, onClock) {
  const secs = pickSecs();
  if (S.net?.autoDraft && myTurn) return '<span class="dots">Auto-drafting for you</span>';
  if (!onClock?.human) return '';
  if (secs == null || secs > 3600) return myTurn ? '<span>Take your time</span>' : `<span>Waiting on ${esc(onClock.coachName)}</span>`;
  return `<span class="clocknum" id="pick-clock">${secs}</span><span>${myTurn ? 'seconds, then auto-pick' : 'seconds left on the clock'}</span>`;
}

export function draftTick() {
  if (S.online) {
    clearInterval(timers.clock);
    timers.clock = setInterval(() => {
      const el = document.getElementById('pick-clock');
      const secs = pickSecs();
      if (el && secs != null) el.textContent = secs;
    }, 500);
    return;
  }
  clearTimers();
  const L = S.league;
  if (!L || L.phase !== 'draft' || S.screen !== 'draft') return;
  const pk = LG.currentPick(L);
  const mine = L.teams[pk.team].user;
  if (!mine || S.draft.autoAll || (S.draft.queueAuto && queueTop(L) != null)) {
    // AI picks come quicker in a bigger league, so the wait between your picks stays about the same.
    // (With yours made for you as well, a whole round goes by at a time: one by one, the 192 picks of a
    // draft nobody has a say in any more took the better part of a minute.)
    timers.draft = setTimeout(() => {
      for (let n = S.draft.autoAll ? L.teams.length : 1; n > 0 && L.phase === 'draft'; n--) {
        const at = LG.currentPick(L).team, c = autoChoice(L, at);
        LG.makePick(L, c.id, c.slot);
      }
      afterPick();
    }, S.draft.autoAll ? 260 : mine ? 700 : Math.max(90, Math.round(260 * 8 / L.teams.length)));
    return;
  }
  S.draft.clock = 60;
  if (S.setup.clock) {
    timers.clock = setInterval(() => {
      if (document.hidden) return; // (Another tab is in front: nobody is choosing, so the clock waits.)
      S.draft.clock--;
      const el = document.getElementById('pick-clock');
      if (el) el.textContent = S.draft.clock;
      if (S.draft.clock <= 0) {
        clearInterval(timers.clock);
        const c = autoChoice(L, pk.team);
        LG.makePick(L, c.id, c.slot);
        afterPick();
      }
    }, 1000);
  }
}
// Skip ahead: the AI makes every pick up to your next one at once (with auto-draft on, every pick
// left, yours too), instead of one at a time.
export function draftSkip() {
  const L = S.league;
  if (!L || L.phase !== 'draft' || S.online) return;
  clearTimers();
  while (L.phase === 'draft') {
    const pk = LG.currentPick(L);
    if (L.teams[pk.team].user && !S.draft.autoAll) break;
    const c = autoChoice(L, pk.team);
    LG.makePick(L, c.id, c.slot);
  }
  afterPick();
}
function afterPick() {
  if (S.league.phase !== 'draft') {
    // Drafted for you to the end, so set out for you as well: pick by pick everybody went to his best
    // open spot, and three of ten of those lineups still had a swap in them.
    // (Only after the first draft: later ones fill the spots you left open, and leave yours alone. The
    // spots go into the picks themselves, since a league shared with a friend is rebuilt from those.)
    if (S.draft.autoAll && (S.league.season ?? 1) === 1) {
      const L = S.league, me = user(), best = bestLineup(me.roster, me.lineup).lineup;
      me.slots = {};
      for (const p of L.picks) {
        if (p.team !== me.id) continue;
        p.slot = SLOT_KEYS.find((k) => best[k] === p.player) ?? 'BENCH';
        if (p.slot !== 'BENCH') me.slots[p.slot] = p.player;
      }
      L.rngState = L.draftRng;
      LG.finishDraft(L);
    }
    S.draft.autoAll = false;
    setScreen('grades');
    return;
  }
  save();
  // (A new pick has a full clock from the start: for a moment it showed what was left of the last one.)
  S.draft.clock = 60;
  render();
  draftTick();
}

// ---------- grades ----------
export const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;
// A unit's letter, in its color. Between two teams there is no league to grade against: one of them
// would always have an A and the other an F, however close they are. The ratings stand there instead.
const gradeTone = (g, n) => (n > 2 ? `g-${g.grade[0]}` : g.rank === 1 ? 'g-A' : '');
export const gradeHtml = (g, n) => `<b class="grade ${gradeTone(g, n)}">${n > 2 ? g.grade : g.value}</b>`;

export function renderGrades() {
  const L = S.league;
  const grades = LG.draftGrades(L);
  const units = [['passOff', 'Pass offense'], ['runOff', 'Run offense'], ['passRush', 'Pass rush'], ['coverage', 'Coverage'], ['runDef', 'Run defense']];
  const order = L.teams.map((t, i) => ({ t, g: grades[i] }));
  // Each unit's rank in the league (1 = best), for the meters.
  const rank = {};
  for (const [k] of units) rank[k] = grades.map((g) => g[k].rank);
  const n = L.teams.length;
  // Each bar in the color of its own letter.
  const meter = (k, i) => `<span class="gmeter ${gradeTone(grades[i][k], n)}" style="--f:${n > 2 ? Math.round(((n - rank[k][i]) / (n - 1)) * 100) : grades[i][k].value}%"><i></i></span>`;
  const me = L.teams.findIndex((t) => t.user);
  const mine = me >= 0 ? `<div class="card gspot" style="--team:${L.teams[me].color}">
      ${teamMark(L.teams[me], 96, 'gs-crest')}
      <div class="gs-head"><p class="eyebrow">Your draft</p><h2>${esc(L.teams[me].name)}</h2>${L.teams[me].human ? '' : `<p class="muted small">Style: ${esc(schemeOf(L.teams[me]))}</p>`}</div>
      <div class="gs-units">${units.map(([k, l]) => `<div class="gs-unit">${gradeHtml(grades[me][k], n)}<b>${l}</b>${meter(k, me)}<em>${ordinal(rank[k][me])} of ${n}</em></div>`).join('')}</div>
    </div>` : '';
  return `<section class="grades">
    ${pageHead({ kicker: `Season ${L.season ?? 1} · Draft complete`, title: 'Draft grades', line: `${n > 2 ? `Each unit is graded against the other ${n - 1} teams.` : 'How each unit is rated, yours and theirs.'} Starters only${L.teams[me]?.bench.length ? '; your bench subs in as they tire' : ''}.`,
    side: '<button class="btn" data-act="go" data-to="depth">Edit depth chart</button>',
    main: S.online ? onlineGradesActions(L) : L.phase === 'grades' ? '<button class="btn primary" data-act="startseason">Start the season</button>' : '<button class="btn primary" data-act="go" data-to="season">Go to season</button>' })}
    ${mine}
    <div class="tablewrap card"><table class="gtable">
      <thead><tr><th>Team</th><th>Style</th>${units.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${order.map(({ t, g }, i) => `<tr class="${t.user ? 'me' : ''}"><td>${teamBadge(t)} <span class="tn">${esc(t.name)}</span></td><td class="muted">${esc(schemeOf(t))}${t.favTypes ? ` (${t.favTypes.join(', ')})` : ''}</td>
        ${units.map(([k]) => `<td title="${g[k].value} · ${ordinal(rank[k][i])} of ${n}">${gradeHtml(g[k], n)}${meter(k, i)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${tradeCardHtml(L)}
    ${S.online ? '' : S.shareOpen ? `<div class="card share"><h3>Share this league</h3>${shareCardHtml(L)}</div>` : `<div class="shareline">${shareCardHtml(L)}<span class="small muted">A friend can draft against the same teams and try to beat your season.</span></div>`}
  </section>`;
}

// Online: the commissioner starts the season; head to head, both coaches ready up for the game.
function onlineGradesActions(L) {
  const n = S.net || {};
  if (['between', 'pre', 'live'].includes(n.phase)) return '<button class="btn primary" data-act="go" data-to="game">Back to your game</button>';
  if (n.h2h) {
    const ready = (n.players || []).some((p) => p.team === n.yourTeam && p.ready);
    const past = L.online?.h2hResults ?? [];
    const rec = past.length ? `<span class="small muted">Series: ${esc(L.teams[0].abbr)} ${past.filter((r) => r.winner === 0).length}, ${esc(L.teams[1].abbr)} ${past.filter((r) => r.winner === 1).length}</span>` : '';
    return (ready ? '<span class="muted">You are ready. Waiting for the other coach.</span>' : `<button class="btn primary" data-act="onlineready">${past.length ? 'Play again' : 'Play the game'}</button>`) + rec;
  }
  if (L.phase !== 'grades') return '<button class="btn primary" data-act="go" data-to="season">Go to season</button>';
  return n.yourTeam === 0 ? '<button class="btn primary" data-act="startseason">Start the season</button>' : '<span class="muted">Waiting for the commissioner to start the season.</span>';
}

// How a team drafts and plays: the scheme you chose, or the other general manager's way.
const schemeOf = (t) => (t.user && !t.human ? SCHEMES[t.coach]?.name ?? 'Balanced' : coachLabel(t));

export function tradeCardHtml(L) {
  const T = L.trade;
  if (!T) return '';
  const from = L.teams[T.team];
  const names = (ids) => ids.map((id) => esc(P(id).name)).join(', ');
  if (T.status === 'accepted') {
    const entry = L.tradeLog?.[L.tradeLog.length - 1];
    const parts = (ids, picks) => [names(ids), ...picks.map((k) => esc(TR.pickLabel(L, k)))].filter(Boolean).join(' and ');
    return `<div class="card trade done"><h3>Trade</h3><p>You sent ${parts(T.send, T.sendPicks)} to ${esc(from.name)} for ${parts(T.get, T.getPicks)}.</p>
      ${entry ? tradeMovesHtml(L, entry) : ''}
      <div class="actions"><button class="btn" data-act="go" data-to="depth">Open the depth chart</button></div></div>`;
  }
  if (!TR.tradeOpen(L)) return '';
  const note = T.week != null ? 'The offer stands until your next game.' : 'The offer stands until your first game.';
  const ev = TR.evaluateTrade(L, T);
  return `<div class="card trade"><h3>Trade offer <span class="muted">${teamBadge(from)} ${esc(from.name)}</span></h3>
    <div class="toffer"><div class="tswap">${dealHtml(L, ev)}</div>
    <div class="tsay">${lineupLineHtml(ev)}${tradeKickingHtml(L, ev)}${ev.you ? tradeMovesHtml(L, { team: from.id, released: { you: ev.you.released, them: [] }, signed: { you: ev.you.signed, them: [] } }, true) : ''}<p class="small muted">${note}</p>
    <div class="actions"><button class="btn ${ev.you?.gain >= 0.5 ? 'primary' : ''}" data-act="tradeyes">Accept</button><button class="btn" data-act="tradeno">Decline</button>${S.screen === 'trades' ? '' : '<button class="btn ghost" data-act="go" data-to="trades">Trade desk</button>'}</div></div></div></div>`;
}

// Both sides of a deal: each Pokémon at the spot that matters to you (where he would play in your
// best lineup, or where the one you send plays now), then any picks.
export function dealHtml(L, ev) {
  const side = (label, ids, picks, lineup) => {
    const card = (id) => {
      const p = P(id), spot = SLOT_KEYS.find((k) => lineup?.[k] === id), k = spot ?? p.best[0];
      return `<span class="tp">${look3d(id, sprite(id, 'md'))}<b>${esc(p.name)}</b><span class="tp-at"><span class="slot">${posName(k)}</span>${ovr(p.ovr[k])}${spot || !lineup ? '' : '<span class="small muted">on your bench</span>'}</span><span class="types">${typeChips(p.types)}</span></span>`;
    };
    return `<div class="tside"><span class="muted small">${label}</span>${ids.map(card).join('')}${picks.map((k) => `<span class="pickchip">${esc(TR.pickLabel(L, k))}</span>`).join('')}</div>`;
  };
  const D = ev.deal;
  return `${side('You get', D.get, D.getPicks, ev.you?.lineup)}<span class="at">for</span>${side('You send', D.send, D.sendPicks, user().lineup)}`;
}

// The spots that change between two lineups (TR.lineupChanges), the two that count most.
export function changedSpots(changes) {
  const spots = changes.slice(0, 2).map((c) => `<span class="${(c.to ?? 0) > (c.from ?? 0) ? 'good' : 'bad'}">${posWord(c.job)} ${c.from ?? 'open'} to ${c.to ?? 'open'}</span>`);
  return `<span class="lu-spots">${spots.join(' · ')}${changes.length > 2 ? ` <span class="muted">· and ${changes.length - 2} more</span>` : ''}</span>`;
}
// What a deal does to your best lineup, in words and in those spots. (No sum: a punter counts for
// less than a tackle, so it would not be what the numbers beside it come to.)
export function lineupTurn({ gain, changes }) {
  const by = Math.abs(gain);
  if (by < 0.5) return changes.length ? 'comes out even' : 'stays the same';
  return `gets ${by < 3 ? 'a little ' : by < 15 ? '' : 'much '}${gain > 0 ? 'better' : 'worse'}`;
}
export function lineupLineHtml(ev) {
  if (!ev.you) return '';
  return `<p><b>Your best lineup ${lineupTurn(ev.you)}${ev.deal.getPicks.length || ev.deal.sendPicks.length ? ', not counting the picks' : ''}.</b> ${changedSpots(ev.you.changes)}</p>`;
}

// Who plays somewhere else for you after a trade, and who it makes each side release or sign to
// keep its roster size. `planned`: the deal is still on the table, so they would.
export function tradeMovesHtml(L, entry, planned = false) {
  const ai = L.teams[entry.team], released = planned ? 'would release' : 'released', signed = planned ? 'would sign' : 'signed';
  const list = (ids) => ids.map((id) => esc(P(id).name)).join(', ');
  const lines = [];
  if (entry.spots?.length) lines.push(`In your lineup now: ${entry.spots.map(([id, k]) => `${esc(P(id).name)} at ${posWord(k).toLowerCase()}`).join(', ')}.`);
  if (entry.released.you.length) lines.push(`You ${released} ${list(entry.released.you)} to make room.`);
  if (entry.signed.you.length) lines.push(`You ${signed} ${list(entry.signed.you)} to fill the roster.`);
  if (entry.released.them.length) lines.push(`${esc(ai.name)} ${released} ${list(entry.released.them)}.`);
  if (entry.signed.them.length) lines.push(`${esc(ai.name)} ${signed} ${list(entry.signed.them)}.`);
  return lines.length ? `<p class="small muted">${lines.join(' ')}</p>` : '';
}

// When the trade moves your kicker or punter: who kicks for you afterwards, and his range.
export function tradeKickingHtml(L, ev) {
  const K = TR.tradeKicking(L, ev.deal, ev);
  if (!K) return '';
  const who = (x, what) => `${esc(P(x.id).name)} (${x.ovr}, ${what(x)})`;
  const line = (role, b, a, what) => `<p class="small">Your ${role} after the trade: ${a ? who(a, what) : 'nobody'}${b ? `, replacing ${who(b, what)}` : ''}.</p>`;
  return (K.k ? line('kicker', K.before.k, K.after.k, (x) => `${x.range}-yd range`) : '')
    + (K.p ? line('punter', K.before.p, K.after.p, (x) => `about ${x.net} yds a punt`) : '');
}

// Drafts him at the spot the page shows, or the one chosen on his card.
export function userDraft(id, slot = null) {
  const L = S.league, me = user();
  if (id == null || L.phase !== 'draft') return;
  slot ??= spotFor(me, id);
  if (S.online) { netSend({ t: 'pick', id, slot }); backToTop(); return; }
  const pk = LG.currentPick(L);
  if (pk.team !== me.id || LG.blockReason(L, me, id) || !LG.available(L).includes(id)) return;
  clearTimers();
  LG.makePick(L, id, slot !== 'BENCH' && me.slots[slot] == null ? slot : null);
  announce(id);
  backToTop();
  afterPick();
}
// The top of your queue, at the spot the queue shows.
export function draftFromQueue() {
  const id = queueTop();
  if (id != null) userDraft(id, queueFit(user(), id).to);
  return id;
}
// After a pick the board starts over from the top, with nobody picked out.
function backToTop() {
  S.draft.sel = S.draft.spot = null; drawn = PAGE;
  document.querySelector('.board .tablewrap')?.scrollTo(0, 0);
  window.scrollTo(0, 0);
}
