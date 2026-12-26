// Trade desk: the AI's offer on the table, a deal builder for any team (up to three Pokémon
// each way and next season's first- and second-round picks) with the other side's answer as
// the deal takes shape, the picks you hold, where each team stands, and the season's trades.
import * as LG from '../league.js';
import * as TR from '../trades.js';
import { SLOT_KEYS, wouldAdd } from '../ratings.js';
import { render } from '../app.js';
import { S, save } from '../state.js';
import { P, esc, ovr, pageHead, posName, sprite, teamBadge, user } from '../ui.js';
import { dealHtml, lineupLineHtml, lineupTurn, tradeCardHtml, tradeKickingHtml, tradeMovesHtml } from './draft.js';
import { send as netSend } from '../net.js';
import { capSpace, leagueCap, payroll, salary } from '../freeagency.js';
import { lookTag } from '../viewer3d.js';

const STANCE = { contend: 'Contending', middle: 'In the middle', rebuild: 'Rebuilding' };

function desk() {
  const L = S.league;
  // Online, the other coaches' teams are not on the desk: deals are with the AI teams.
  const ai = L.teams.filter((t) => !t.user && !t.human);
  if (!S.desk || !L.teams[S.desk.team] || L.teams[S.desk.team].user || L.teams[S.desk.team].human) S.desk = { team: ai[0].id, send: [], get: [], sendPicks: [], getPicks: [], msg: '', ok: false, counter: null };
  return S.desk;
}

export function renderTrades() {
  const L = S.league, me = user(), D = desk();
  const open = TR.tradeWindow(L);
  const deadline = TR.tradeDeadline(L);
  const when = L.phase === 'grades' ? `Open until the deadline, before week ${deadline + 1}`
    : open ? `Week ${L.week + 1} · Deadline before week ${deadline + 1}` : 'The deadline has passed';
  const st = LG.standings(L);
  const order = TR.ranking(L); // (The one their answers go by: contending here is contending there.)
  const ev = open && [D.send, D.get, D.sendPicks, D.getPicks].some((x) => x.length) ? TR.evaluateTrade(L, D) : null;
  return `<section class="trades ${ev ? 'has-pickbar' : ''}">
    ${pageHead({ kicker: `Season ${L.season ?? 1} · ${when}`, title: 'Trade desk',
    line: `Up to ${TR.MAX_PLAYERS} Pokémon each way, and next season's first- and second-round picks.` })}
    <div class="season-grid">
      <div class="col">
        ${D.msg && D.ok ? `<div class="card verdict yes" role="status"><p>${esc(D.msg)}</p>${D.entry ? tradeMovesHtml(L, D.entry) : ''}</div>` : ''}
        ${tradeCardHtml(L)}
        ${open ? builderHtml(L, me, D, ev) : '<div class="card"><h3>Trades are closed</h3><p class="muted">The trade deadline has passed. The desk opens again after next season\'s draft.</p></div>'}
      </div>
      <div class="col">
        ${payrollHtml(L, me, open ? L.teams[D.team] : null)}
        ${picksHtml(L, me)}
        <div class="card"><h3>Around the league</h3><ul class="tradelog">${order.filter((id) => !L.teams[id].user).map((id) => {
          const t = L.teams[id], s = TR.teamStance(L, id, order), rec = st.find((r) => r.id === id);
          return `<li>${teamBadge(t)} ${esc(t.name)} <span class="small muted">${rec.w}-${rec.l}${rec.t ? `-${rec.t}` : ''} · ${STANCE[s]}</span>${open ? ` <button class="btn tiny" data-act="deskteam" data-team="${id}">Talk</button>` : ''}</li>`;
        }).join('')}</ul>
          <p class="small muted">Contenders want help now and value picks less; rebuilders take picks over Pokémon. A pick from a bad team is the best kind.</p></div>
        ${logHtml(L)}
      </div>
    </div>
    ${ev ? `<div class="pickbar">${dealBarHtml(L, ev, D)}</div>` : ''}
  </section>`;
}

function builderHtml(L, me, D, ev) {
  const ai = L.teams[D.team];
  return `<div class="card"><h3>Build a deal</h3>
    <label>Trade with <select id="desk-team">${L.teams.filter((t) => !t.user && !t.human).map((t) => `<option value="${t.id}" ${t.id === D.team ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    <div class="desk-cols">
      <div><h4>You get</h4>${rosterList(L, ai, me, 'get', D, ev?.you?.lineup)}${pickChips(L, TR.picksOwned(L, ai.id), 'get', D.getPicks)}</div>
      <div><h4>You send</h4>${rosterList(L, me, ai, 'send', D)}${pickChips(L, TR.picksOwned(L, me.id), 'send', D.sendPicks)}</div>
    </div>
    <p class="small muted">Green is what a Pokémon adds to the lineup of the team that gets him.${ev ? '' : ' Tick somebody, or a pick, to hear what they think.'}</p>
    ${ev ? verdictHtml(L, ev, D) : ''}
  </div>`;
}

// A roster to pick from, whoever would help the team that gets him the most first. Theirs stand
// at the spot they would play for you, yours at the one they play now. The first eight, and
// everybody on request: two rosters in full were two lists to scroll inside a page that scrolls.
// (then: your lineup with the deal done. Whoever is ticked stands where it has him, as on the card
// of the deal: one of the two defensive end spots suits a Pokémon better than the other.)
const SHOWN = 8;
function rosterList(L, team, other, side, D, then = null) {
  const chosen = D[side], full = chosen.length >= TR.MAX_PLAYERS, all = D.all?.[side];
  const spot = (x) => (side === 'get' ? x.slot : SLOT_KEYS.find((k) => team.lineup[k] === x.id)) ?? P(x.id).best[0], at = (x) => P(x.id).ovr[spot(x)];
  const shown = (x) => (then && chosen.includes(x.id) ? SLOT_KEYS.find((k) => then[k] === x.id) ?? P(x.id).best[0] : spot(x));
  // (Counted once for these two rosters, not with every tick.)
  const key = `${team.roster}|${other.roster}`, memo = (D.memo ??= {});
  if (memo[side]?.key !== key) memo[side] = { key, adds: wouldAdd(other, team.roster) };
  // (An injured one goes last: he helps nobody for now, and they would not take yours.)
  const hurt = (x) => (L.injuries?.[x.id] ? 1 : 0), list = [...memo[side].adds].sort((a, b) => hurt(a) - hurt(b) || b.adds - a.adds || at(b) - at(a));
  return `<ul class="desk-list">${list.filter((x, i) => all || i < SHOWN || chosen.includes(x.id)).map((x) => {
    const { id } = x, on = chosen.includes(id), dis = !on && full, adds = Math.round(x.adds);
    return `<li><label class="${on ? 'on' : ''} ${dis ? 'dis' : ''}"><input type="checkbox" id="desk-${side}-${id}" data-desk="${side}" value="${id}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}>
      ${sprite(id, 'sm')}<span class="pn">${esc(P(id).name)}</span><span class="tag">${side === 'send' && team.bench.includes(id) ? 'Bench' : posName(shown(x))}</span>${ovr(P(id).ovr[shown(x)])}${hurt(x) ? '<span class="cond hurt">Hurt</span>' : `<span class="adds">${adds > 0 ? `+${adds}` : ''}</span>`}<span class="sal">$${salary(L, id)}M</span></label>${lookTag(id)}</li>`;
  }).join('')}</ul>${list.length > SHOWN ? `<button class="btn tiny ghost" data-act="deskall" data-side="${side}">${all ? `Show the first ${SHOWN}` : `Show all ${list.length}`}</button>` : ''}`;
}

function pickChips(L, keys, side, chosen) {
  if (!keys.length) return '<p class="small muted">No picks to trade.</p>';
  return `<div class="desk-picks">${keys.map((k) => `<button class="pickchip ${chosen.includes(k) ? 'on' : ''}" data-act="deskpick" data-side="${side}" data-key="${k}" aria-pressed="${chosen.includes(k)}">${esc(TR.pickLabel(L, k))}</button>`).join('')}</div>`;
}

// The one thing to do next with a deal: propose it when they would take it, else ask what it
// would take. (Proposing a deal they had already turned down only brought the same answer again,
// and one that has been answered has to change first.)
function dealStep(ev, D) {
  if (D.counter) return '<button class="btn primary" data-act="deskusecounter">Use their deal</button>';
  if (ev.verdict === 'yes' || ev.problems.length) return `<button class="btn primary" data-act="deskpropose" ${ev.problems.length || D.msg ? 'disabled' : ''}>Propose the trade</button>`;
  return D.msg ? '' : '<button class="btn primary" data-act="deskcounter">What would it take?</button>';
}
// On a phone the answer and that button are pinned to the bottom edge while you pick; the words
// lead to the deal in full.
function dealBarHtml(L, ev, D) {
  const you = (D.counter ?? ev).you, say = D.counter ? 'They would take another deal' : D.msg || ev.problems[0] || { yes: 'They would take it', close: 'They want a little more', no: 'They say no' }[ev.verdict];
  const line = !you || D.msg ? '' : `<small class="${you.gain >= 0.5 ? 'good' : you.gain <= -0.5 ? 'bad' : ''}">Your lineup ${lineupTurn(you)}</small>`;
  return `<button class="pb-t" data-act="draftinfo" aria-label="See the deal in full"><span><b>${esc(say)}</b>${line}</span></button>${dealStep(ev, D)}`;
}

function verdictHtml(L, ev, D) {
  if (!ev.you) return `<div class="verdict no" id="detail"><p>${esc(TR.verdictText(L, ev))}</p></div>`;
  const moves = tradeMovesHtml(L, { team: ev.deal.team, released: { you: ev.you.released, them: ev.them.released }, signed: { you: ev.you.signed, them: ev.them.signed } }, true);
  const C = D.counter;
  return `<div class="trade" ${C ? '' : 'id="detail"'}><div class="tswap">${dealHtml(L, ev)}</div></div>
    <div class="verdict ${ev.verdict}"><p><b>${esc(TR.verdictText(L, ev))}</b></p>
      ${lineupLineHtml(ev)}
      ${ev.you.payroll != null ? `<p class="small">Payroll after: you $${ev.you.payroll}M (${capLine(L, ev.you.payroll)}), ${esc(L.teams[ev.deal.team].abbr)} $${ev.them.payroll}M (${capLine(L, ev.them.payroll)}).</p>` : ''}
      ${moves}${tradeKickingHtml(L, ev)}</div>
    ${C ? `<div class="verdict yes" id="detail"><p><b>${esc(L.teams[C.deal.team].name)} would take it like this:</b></p>
      <div class="trade"><div class="tswap">${dealHtml(L, C)}</div></div>${lineupLineHtml(C)}</div>` : ''}
    ${D.msg && !D.ok ? `<p role="status">${esc(D.msg)}</p>` : ''}
    <div class="actions">${dealStep(ev, D)}<button class="btn ghost" data-act="deskclear">Clear</button></div>`;
}

// Season payroll: salaries count from week 1, against the league cap (see trades.js).
const capLine = (L, pay) => { const room = leagueCap(L) - pay; return room >= 0 ? `$${room}M under the cap` : `$${-room}M over the cap`; };
function payrollHtml(L, me, them) {
  const cap = leagueCap(L);
  const row = (t) => {
    const pay = payroll(L, t), pct = Math.min(100, Math.round((pay / cap) * 100));
    return `<li>${teamBadge(t)} <span class="pn">${esc(t.user ? 'You' : t.name)}</span> <b>$${pay}M</b> <span class="small muted">${capSpace(L, t) >= 0 ? `$${capSpace(L, t)}M space` : `$${-capSpace(L, t)}M over`}</span>
      <span class="capbar" aria-hidden="true"><i style="width:${pct}%"></i></span></li>`;
  };
  return `<div class="card payroll"><h3>Payroll <span class="muted small">Cap $${cap}M</span></h3><ul class="tradelog">${row(me)}${them ? row(them) : ''}</ul>
    <p class="small muted">Every Pokémon's salary counts from week 1. A trade can't take a team over the cap unless it cuts its payroll.</p></div>`;
}

function picksHtml(L, me) {
  const mine = TR.picksOwned(L, me.id);
  const gone = Array.from({ length: TR.PICK_ROUNDS }, (_, i) => TR.pickKey((L.season ?? 1) + 1, i + 1, me.id)).filter((k) => !mine.includes(k));
  return `<div class="card"><h3>Your picks <span class="muted small">Season ${(L.season ?? 1) + 1} draft</span></h3>
    ${mine.length ? `<div class="desk-picks">${mine.map((k) => `<span class="pickchip">${esc(TR.pickLabel(L, k))}</span>`).join('')}</div>` : '<p class="muted small">You have traded all your picks.</p>'}
    ${gone.length ? `<p class="small muted">Traded away: ${gone.map((k) => `${esc(TR.pickLabel(L, k))} to ${esc(L.teams[L.pickOwners[k]].abbr)}`).join(', ')}. You still fill your roster in that draft, at the end of it.</p>` : ''}</div>`;
}

function logHtml(L) {
  const log = (L.tradeLog ?? []).slice().reverse();
  if (!log.length) return '<div class="card"><h3>Trades</h3><p class="muted small">No trades yet.</p></div>';
  const part = (ids, picks) => [...ids.map((id) => esc(P(id).name)), ...picks.map((k) => esc(TR.pickLabel(L, k)))].join(', ') || 'nothing';
  return `<div class="card"><h3>Trades</h3><ul class="tradelog">${log.map((e) => `<li><span class="small muted">Season ${e.season}${e.week != null ? `, week ${e.week + 1}` : ', after the draft'}</span><br>
    You sent ${part(e.send, e.sendPicks)} to ${teamBadge(L.teams[e.team])} for ${part(e.get, e.getPicks)}.</li>`).join('')}</ul></div>`;
}

// ---------- events ----------

export function deskToggle(side, id, on) {
  const D = desk();
  const list = side === 'send' ? D.send : D.get;
  const i = list.indexOf(id);
  if (on && i < 0 && list.length < TR.MAX_PLAYERS) list.push(id);
  if (!on && i >= 0) list.splice(i, 1);
  D.counter = null; D.msg = '';
  render();
}
export function deskPick(side, key) {
  const D = desk();
  const list = side === 'send' ? D.sendPicks : D.getPicks;
  const i = list.indexOf(key);
  if (i < 0) list.push(key); else list.splice(i, 1);
  D.counter = null; D.msg = '';
  render();
}
export function deskTeam(id) {
  const D = desk();
  S.desk = { ...D, team: id, get: [], getPicks: [], counter: null, msg: '' };
  render();
}
export function deskAll(side) {
  const D = desk();
  D.all = { ...D.all, [side]: !D.all?.[side] };
  render();
}
export function deskClear() {
  const D = desk();
  S.desk = { ...D, send: [], get: [], sendPicks: [], getPicks: [], counter: null, msg: '' };
  render();
}
export function deskCounter() {
  const D = desk();
  const c = TR.counterOffer(S.league, D);
  D.counter = c;
  D.msg = c ? '' : `${S.league.teams[D.team].name} don't see a simple way to make that work.`;
  D.ok = false;
  render();
  // (Their deal stands under yours.)
  if (c) document.getElementById('detail')?.scrollIntoView({ block: 'center' });
}
export function deskUseCounter() {
  const D = desk();
  if (!D.counter) return;
  const d = D.counter.deal;
  S.desk = { ...D, send: d.send, get: d.get, sendPicks: d.sendPicks, getPicks: d.getPicks, counter: null, msg: '' };
  render();
}
export function deskPropose() {
  const D = desk();
  // Online the server makes the deal; its answer comes back to the desk.
  if (S.online) { netSend({ t: 'propose', deal: { team: D.team, send: D.send, get: D.get, sendPicks: D.sendPicks, getPicks: D.getPicks } }); S.desk = { ...D, msg: 'Sending the offer…', ok: false }; render(); return; }
  const res = TR.proposeTrade(S.league, D);
  S.desk = res.ok ? { team: D.team, send: [], get: [], sendPicks: [], getPicks: [], msg: res.text, ok: true, entry: res.entry, counter: null }
    : { ...D, msg: res.text, ok: false };
  if (res.ok) save();
  render();
  // (What came of it stands at the top of the page.)
  if (res.ok) window.scrollTo(0, 0);
}
