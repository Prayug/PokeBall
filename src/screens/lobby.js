// The online lobby: a room code and its link, who is here, ready, ping, and a forfeit or a
// rematch. For a league before the draft: who has which team, and the commissioner starts it.
import { S } from '../state.js';
import { esc, pageHead, teamMark } from '../ui.js';
import { myName, roomLink } from '../net.js';
import { inkOn } from '../kits.js';

export function renderLobby() {
  const n = S.net || {};
  const link = n.code ? roomLink() : '';
  const players = n.players || [];
  const me = players.find((p) => (n.mode === 'quick' ? p.side === n.you && n.you != null : p.team != null && p.team === n.yourTeam));
  const meReady = !!me?.ready;
  const league = n.mode === 'league';
  const setup = league && n.phase === 'setup';
  // (The server only says where it runs on the computer it runs on: the README has the rest.)
  const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(link.replace(/^https?:\/\//, ''));
  const line = S.netDown ? 'Connection lost. Reconnecting…' : n.paused ? `Paused. Reconnect within ${Math.ceil((n.reconnectMs || 0) / 1000)} seconds, or the other side can take the forfeit.`
    : !n.code ? 'One moment.' : local ? 'This room can only be reached from this computer.' : 'Send your friend the link, or the code to type in under Online.';
  const main = setup && n.yourTeam === 0 ? `<button class="btn primary" data-act="startdraft" ${n.h2h && !n.claims?.[1] ? 'disabled' : ''}>Start the draft</button>`
    : !league && n.phase === 'lobby' && !meReady ? '<button class="btn primary" data-act="onlineready">Ready</button>'
      : n.phase === 'final' && n.mode === 'quick' ? '<button class="btn primary" data-act="onlinerematch">Rematch</button>'
        : league && !setup && n.yourTeam != null ? `<button class="btn primary" data-act="go" data-to="${n.phase === 'draft' ? 'draft' : n.phase === 'grades' ? 'grades' : 'season'}">To the league</button>` : '';
  const versus = !league || n.h2h;
  return `<section class="lobby">
    ${pageHead({ kicker: 'Waiting room', title: n.h2h ? 'Head-to-head draft' : league ? 'Online league' : 'Quick match', line, side: '<button class="btn" data-act="home">Leave</button>', main })}
    ${S.netMsg ? `<p class="qp-note bad" role="alert">${esc(S.netMsg)}</p>` : ''}
    <div class="card roomcode"><div><span class="small muted">Room code</span><b>${n.code ? esc(n.code) : '…'}</b></div>
      <button class="btn" data-act="netcopy" ${link ? '' : 'disabled'}>Copy link</button>
      <span class="small muted">Ping <b id="net-ping">${n.ping != null ? `${n.ping} ms` : '…'}</b></span></div>
    ${versus ? versusHtml(n, players, me) : ''}
    ${versus ? `<p class="lobby-wait">${waitText(n, players, me)}</p>` : `<div class="card"><h3>Teams</h3>${teamsHtml(n)}<p class="small">${waitText(n, players, me)}</p>${claimHtml(n)}</div>`}
    <div class="card lobby-name"><label for="net-name">Your name</label><input id="net-name" type="text" maxlength="22" placeholder="Your name" value="${esc(me?.name && me.name !== 'Coach' && me.name !== 'Commissioner' ? me.name : myName())}"><button class="btn" data-act="setname">Save name</button>
      ${n.canForfeit ? '<button class="btn" data-act="onlineforfeit">Take the forfeit</button>' : ''}${n.canSim ? '<button class="btn" data-act="onlinesim">Sim the game they missed</button>' : ''}</div>
  </section>`;
}
// The two coaches, facing each other: who has which side, and a light for ready. A quick match
// has no teams until it kicks off, so each coach stands under a crest of their own initials.
const SIDE_COLORS = ['#c8102e', '#2f6fd6'];
function versusHtml(n, players, me) {
  const seat = (side) => {
    const p = players.find((x) => (n.h2h ? x.team : x.side) === side);
    // (Whoever has not typed a name goes by a stand-in, see net.js. On two seats that face each other
    // "Commissioner" and "Coach" said nothing about who is who.)
    const plain = p && (p.name === 'Coach' || p.name === 'Commissioner'), mine = p && p === me;
    const name = !p ? 'Open seat' : !plain ? p.name : mine ? 'You' : 'The other coach';
    const t = n.h2h ? S.league?.teams?.[side] : null;
    const crest = t ?? { name, abbr: !p ? '?' : plain ? (side === 0 ? 'H' : 'A') : name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?', color: SIDE_COLORS[side], kit: { logo: 'monogram' } };
    const state = !p ? ['', 'Waiting for a friend'] : !p.online ? ['off', 'Left the page'] : p.ready || (n.h2h && n.phase === 'setup') ? ['on', n.h2h ? 'Here' : 'Ready'] : ['', 'Not ready yet'];
    return `<div class="seat ${p ? '' : 'open'} ${p && p === me ? 'you' : ''}" style="--team:${crest.color};--team-ink:${inkOn(crest.color)}">${teamMark(crest, 96)}
      <p class="eyebrow">${side === 0 ? 'Home' : 'Away'}${mine && !plain ? ' · You' : ''}</p><p class="seat-name">${esc(t ? t.name : name)}</p>${t ? `<p class="small muted">${esc(name)}</p>` : ''}
      <p class="light ${state[0]}">${state[1]}</p></div>`;
  };
  return `<div class="versus">${seat(1)}<span class="at">at</span>${seat(0)}</div>`;
}
function waitText(n, players, me) {
  const claims = n.claims || {};
  if (n.h2h) return n.phase !== 'setup' ? '' : claims[1] ? (n.yourTeam === 0 ? 'Both coaches are in. Start the draft when you are ready.' : 'Both coaches are in. The host starts the draft.') : 'Waiting for your friend to open the link.';
  if (n.mode === 'league') return n.phase !== 'setup' ? '' : n.yourTeam === 0 ? 'Start the draft once your friends have their teams. Teams nobody takes are run by the AI.' : 'Waiting for the host to start the draft.';
  if (n.phase !== 'lobby') return '';
  return me?.ready ? 'You are ready. Waiting for the other coach.' : players.filter((p) => p.online).length > 1 ? 'Press Ready. The game kicks off once both of you have.' : 'Waiting for your friend to open the link.';
}
// A league's teams, and who coaches each.
function teamsHtml(n) {
  const claims = n.claims || {};
  return `<ul class="lobby-teams">${(S.league?.teams || []).map((t) => {
    const coach = claims[t.id] ?? claims[String(t.id)];
    const here = (n.players || []).some((p) => p.team === t.id && p.online);
    return `<li class="${t.id === n.yourTeam ? 'me' : ''}">${teamMark(t, 36)}<span><b>${esc(t.name)}</b><small>${coach ? `${esc(coach)}${here ? '' : ', away'}` : 'AI'}</small></span></li>`;
  }).join('')}</ul>`;
}
function claimHtml(n) {
  const claims = n.claims || {};
  const mine = n.yourTeam;
  if (mine != null) return n.phase === 'setup' ? '' : `<p class="small">You coach ${esc(S.league?.teams?.[mine]?.name ?? `team ${mine}`)}. Empty teams stay on the AI.</p>`;
  const teams = S.league?.teams || [];
  const open = [];
  for (let i = 1; i < (teams.length || 8); i++) if (!claims[i] && !claims[String(i)]) open.push(i);
  if (!open.length) return '<p class="small muted">Every team is taken.</p>';
  return `<p class="small">Pick a team to coach. Empty teams stay on the AI.</p><div class="actions">${open.map((i) => `<button class="btn" data-act="claimteam" data-team="${i}">${esc(teams[i]?.name || `Team ${i}`)}</button>`).join('')}</div>`;
}
