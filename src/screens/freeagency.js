// Free agency: bid for cut and undrafted Pokémon under the league cap, one sealed bid a round.
import { PLAYERS } from '../ratings.js';
import * as FA from '../freeagency.js';
import { careerTotals, careerLine } from '../records.js';
import { S } from '../state.js';
import { P, esc, ovr, pageHead, posName, sprite, teamBadge, typeChips, user } from '../ui.js';

const money = (v) => `$${v}M`;
const topOvr = (id) => P(id).ovr[P(id).best[0]];

// Who is worth a look, best for you first: the ones who would start, then the best of the rest
// as backups (more of them while you still have spots to fill). There is always somebody.
function marketFor(L, me) {
  const ok = (t) => FA.typeCapOk(L, me, t.id, t.release);
  const starters = FA.faTargets(L, me, 60).filter((t) => t.gain > 0 && ok(t));
  const listed = new Set(starters.map((t) => t.id)), release = FA.releaseFor(L, me);
  const others = FA.faPool(L).map((p) => ({ ...p, release })).filter((t) => !listed.has(t.id) && ok(t))
    .sort((a, b) => topOvr(b.id) - topOvr(a.id));
  // Whoever asks for more than you can pay comes last: there to see, not to plan on.
  const can = (t) => t.ask <= FA.maxBid(L, me, t.release);
  return { starters: starters.filter(can), depth: others.filter(can).slice(0, me.roster.length < L.settings.rounds ? 30 : 12),
    dear: [...starters.filter((t) => !can(t)), ...others.filter((t) => !can(t)).slice(0, 12)] };
}

export function renderFreeAgency() {
  const L = S.league, me = user(), F = L.fa;
  if (!F) return '<section><p>Free agency is closed.</p></section>';
  const { starters, depth, dear } = marketFor(L, me);
  if (S.faSel != null && !FA.faPool(L).some((p) => p.id === S.faSel)) S.faSel = null;
  S.faSel ??= (starters[0] ?? depth[0] ?? dear[0])?.id ?? null;
  // (With nobody left that you can pay, the next thing to do is to pass.)
  const broke = !starters.length && !depth.length;
  const space = FA.capSpace(L, me), spots = L.settings.rounds - me.roster.length;
  const row = (t) => `<tr class="${t.id === S.faSel ? 'sel' : ''}" data-act="fasel" data-id="${t.id}">
            <td><span class="pk">${sprite(t.id, 'sm')}<span><button class="linklike" data-act="fasel" data-id="${t.id}" aria-pressed="${t.id === S.faSel}">${esc(P(t.id).name)}</button><span class="types">${typeChips(P(t.id).types)}</span></span></span></td>
            <td class="fa-best"><span class="slot">${posName(P(t.id).best[0])}</span>${ovr(topOvr(t.id))}</td>
            <td>${playsHtml(me, t.id)}</td><td class="num ${t.ask > FA.maxBid(L, me, t.release) ? 'bad' : ''}">${money(t.ask)}</td>
            <td class="from">${t.cutBy != null ? `<span class="small muted">Cut by</span> ${teamBadge(L.teams[t.cutBy])}` : '<span class="muted small">Undrafted</span>'}</td></tr>`;
  const group = (list, title, note) => (list.length ? `<tr class="fa-group"><th colspan="5" scope="rowgroup">${title} <span class="muted small">${note}</span></th></tr>${list.map(row).join('')}` : '');
  return `<section class="fa has-pickbar">
    ${pageHead({ kicker: `Before season ${L.season} · Round ${F.round + 1} of ${F.rounds}`, title: 'Free agency',
    line: `Every Pokémon that was cut or never drafted is up for bids. Each round every team makes one sealed bid, the highest bid signs, and your payroll has to stay under ${money(L.cap)}. The rookie draft fills the spots you have left.`,
    side: '<button class="btn" data-act="faskip">Skip to the rookie draft</button>' })}
    ${lastRoundHtml(L, me)}
    <div class="draft-grid">
      <div class="card board">
        <h3>On the market <span class="muted small">${spots > 0 ? `You have ${spots} open spot${spots === 1 ? '' : 's'}` : 'Your roster is full: a signing replaces somebody'}</span></h3>
        <div class="tablewrap"><table class="board-table fa-table">
          <thead><tr><th>Pokémon</th><th class="fa-best">Best at</th><th>For you</th><th class="num">Asking</th><th class="from">From</th></tr></thead>
          <tbody>${group(starters, 'Would start for you', 'most useful first')}${group(depth, 'Would back up your starters', 'highest rated first')}${group(dear, 'Asking more than you can pay', 'a bid has to fit under the cap') || (starters.length + depth.length ? '' : '<tr><td colspan="5" class="empty">Everybody has a team.</td></tr>')}</tbody></table></div>
      </div>
      <div class="draft-side">
        ${bidHtml(L, me, broke)}
        <div class="card">
          <h3>Your cap <span class="muted">${money(FA.payroll(L, me))} of ${money(L.cap)}</span></h3>
          <div class="capbar"><span style="width:${Math.min(100, (FA.payroll(L, me) / L.cap) * 100)}%"></span></div>
          <p class="small">${space >= 0 ? `${money(space)} of room` : `${money(-space)} over the cap: release someone to bid`} · ${me.roster.length} of ${L.settings.rounds} on the roster</p>
        </div>
        ${signingsHtml(L)}
        <div class="card"><h3>Cap room around the league</h3><ul class="capall">${L.teams.slice().sort((a, b) => FA.capSpace(L, b) - FA.capSpace(L, a)).map((t) =>
          `<li class="${t.user ? 'me' : ''}">${teamBadge(t)}<span class="cn">${esc(t.name)}</span><b class="num">${money(FA.capSpace(L, t))}</b></li>`).join('')}</ul></div>
      </div>
    </div>
    <div class="pickbar">${bidBarHtml(L, me, broke)}</div>
  </section>`;
}

// On a phone the bid is made from the bar along the bottom edge, like a draft pick: who you
// tapped, what it would cost, and Bid. The name leads to the full card (amount, release).
function bidBarHtml(L, me, broke) {
  const id = S.faSel;
  if (id == null) return '<span class="pb-t"><span><b>Nobody left to bid on</b></span></span><button class="btn primary" data-act="fapass">Next round</button>';
  const full = me.roster.length >= L.settings.rounds, release = full ? S.faRelease : null;
  const problem = FA.bidProblem(L, me, id, release, S.faAmount);
  return `<button class="pb-t" data-act="draftinfo" aria-label="Change your bid for ${esc(P(id).name)}">${sprite(id, 'sm')}<span><b>${esc(P(id).name)}</b><small>${posName(P(id).best[0])} ${topOvr(id)}${release != null ? ` · ${esc(P(release).name)} goes` : ''}</small></span></button>
    ${broke ? '<button class="btn primary" data-act="fapass">Pass this round</button>' : `<button class="btn primary" data-act="fabid" ${problem ? 'disabled' : ''}>${problem ? 'Over your cap' : `Bid ${money(S.faAmount)}`}</button>`}`;
}

function playsHtml(me, id) {
  // (Where it would play, and how it compares with who is there now.)
  const s = FA.signingSlot(me, id), at = `<span class="slot">${posName(s.slot)}</span>`;
  if (s.open) return `${at} <span class="small good">open spot</span>`;
  if (s.over > 0) return `${at} <span class="small good">${s.over} better than ${esc(P(me.lineup[s.slot]).name)}</span>`;
  // A backup is measured against your starter where it plays best.
  const k = P(id).best[0], first = P(me.lineup[k]), gap = first.ovr[k] - P(id).ovr[k];
  return `<span class="small muted">${gap > 0 ? `${gap} behind` : 'level with'} ${esc(first.name)}</span>`;
}

function bidHtml(L, me, broke) {
  const id = S.faSel;
  if (id == null) return `<div class="card" id="detail"><h3>Your bid</h3><p class="muted">Nobody to bid on.</p>
    <div class="actions"><button class="btn primary" data-act="fapass">Next round</button></div></div>`;
  const full = me.roster.length >= L.settings.rounds;
  const suggested = FA.releaseFor(L, me);
  if (full && (S.faRelease == null || !me.roster.includes(S.faRelease))) S.faRelease = suggested;
  const release = full ? S.faRelease : null;
  const ask = FA.askingPrice(id), max = FA.maxBid(L, me, release);
  if (S.faAmount == null || S.faAmountFor !== id) { S.faAmount = Math.max(ask, Math.min(max, Math.round(ask * 1.2))); S.faAmountFor = id; }
  const problem = FA.bidProblem(L, me, id, release, S.faAmount);
  const c = careerTotals(L)[id];
  const cutBy = L.fa.cuts[id];
  const slotOf = (x) => Object.keys(me.lineup).find((k) => me.lineup[k] === x) ?? 'BN';
  const jobs = P(id).best.filter((k, i, all) => all.findIndex((x) => posName(x) === posName(k)) === i).slice(0, 3);
  return `<div class="card fa-bid" id="detail">
    <div class="dhead">${sprite(id, 'lg')}<div><h3>${esc(P(id).name)}</h3><p class="dh-at">${jobs.map((k, i) => (i ? `<span class="small muted">${posName(k)} ${P(id).ovr[k]}</span>` : `<span class="slot">${posName(k)}</span>${ovr(P(id).ovr[k])}`)).join('')}</p><div class="types">${typeChips(P(id).types)}</div></div></div>
    ${full ? `<label>Release to make room
      <select id="fa-release">${me.roster.slice().sort((a, b) => FA.salary(L, b) - FA.salary(L, a)).map((x) => `<option value="${x}" ${x === release ? 'selected' : ''}>${esc(P(x).name)} (${slotOf(x)}, ${money(FA.salary(L, x))})${x === suggested ? ' · suggested' : ''}</option>`).join('')}</select></label>` : ''}
    <label>${max >= ask ? `Your bid, ${money(ask)} to ${money(max)}` : max > 0 ? `Your bid: you have room for ${money(max)}` : 'Your bid'}
      <input id="fa-amount" type="number" inputmode="numeric" min="${ask}" max="${Math.max(ask, max)}" step="1" value="${S.faAmount}"></label>
    ${problem ? `<p class="small bad">${esc(problem)}</p>` : ''}
    <div class="actions"><button class="btn ${broke ? '' : 'primary'}" data-act="fabid" ${problem ? 'disabled' : ''}>Bid ${money(S.faAmount)}</button>
      <button class="btn ${broke ? 'primary' : ''}" data-act="fapass">Pass this round</button></div>
    <p class="small muted">${cutBy != null ? `Cut by ${esc(L.teams[cutBy].name)}.` : 'Never drafted.'} Asking ${money(ask)}.${full ? '' : ' You have room on the roster, so nobody has to go.'}${c ? ` Career: ${esc(careerLine(c))}.` : ''}</p>
  </div>`;
}

function lastRoundHtml(L, me) {
  const last = L.fa.last;
  if (!last?.user) return '';
  const u = last.user;
  const msg = u.won ? `You signed ${esc(P(u.id).name)} for ${money(u.price)}.`
    : u.winner != null ? `${esc(L.teams[u.winner].name)} outbid you for ${esc(P(u.id).name)} at ${money(u.price)}.`
      : `Your bid for ${esc(P(u.id).name)} did not go through.`;
  return `<div class="fa-note ${u.won ? 'good' : 'bad'}" role="status">Round ${last.round}: ${msg}</div>`;
}

export function signingsHtml(L, title = 'Signed so far') {
  const log = L.fa?.log ?? [];
  if (!log.length) return `<div class="card"><h3>${title}</h3><p class="muted small">No signings yet.</p></div>`;
  return `<div class="card"><h3>${title}</h3><ul class="faLog">${log.slice().reverse().map((s) => `<li class="${L.teams[s.team].user ? 'me' : ''}">${sprite(s.id, 'xs')}
    <span class="cn"><b>${esc(P(s.id).name)}</b> <span class="slot">${posName(P(s.id).best[0])}</span>${ovr(topOvr(s.id))}</span>${teamBadge(L.teams[s.team])}<b class="num">${money(s.amount)}</b>
    <span class="small muted note">${s.bidders.length > 1 ? `${s.bidders.length} bids` : '1 bid'}${s.release != null && PLAYERS[s.release] ? `, released ${esc(P(s.release).name)}` : ''}</span></li>`).join('')}</ul></div>`;
}
