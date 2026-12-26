// Free agency: after the offseason cuts and before the rookie draft, every team bids for the
// Pokémon in the pool (cut league-wide, or never drafted). Each Pokémon's salary comes from its overall rating,
// every team's payroll stays under one league cap, and each round every team may make one
// sealed bid: the highest bid signs, ties going to the team with the worse record.
import { PLAYERS, SLOT, SLOT_KEYS, bestLineup, wouldAdd } from './ratings.js';
import { aiLikes, available, bestOpenSlot, keepValue, leagueRng, openRookieDraft, slotValue, teamStrength } from './league.js';

// Two rounds, so every team still has at least two rookie picks after them.
export const FA_ROUNDS = 2;
// Lineup value an AI team needs per $1M it spends.
const VALUE_PER_M = 0.6;
const CAP_ROOM = 12;

const topOvr = (id) => PLAYERS[id].ovr[PLAYERS[id].best[0]];

// Asking salary, in millions, from the overall rating at the Pokémon's best position.
export function askingPrice(id) {
  return Math.max(1, Math.round((topOvr(id) - 50) ** 2 / 60));
}
export function salary(L, id) { return L.contracts?.[id] ?? askingPrice(id); }
export function payroll(L, team) { return team.roster.reduce((s, id) => s + salary(L, id), 0); }

// One cap for the whole league, set each time free agency opens: the biggest payroll after the
// cuts, plus some room, so every team can bid and the thinner rosters have the most to spend.
export function setCap(L) {
  L.cap = Math.ceil((Math.max(...L.teams.map((t) => payroll(L, t))) + CAP_ROOM) / 5) * 5;
  return L.cap;
}
export function leagueCap(L) { return L.cap ?? setCap(L); }
export function capSpace(L, team) { return leagueCap(L) - payroll(L, team); }

// Who goes if this team signs someone: nobody while the roster has room, else the lowest keep-value.
export function releaseFor(L, team, exclude = null) {
  if (team.roster.length < L.settings.rounds) return null;
  return team.roster.filter((id) => id !== exclude).sort((a, b) => keepValue(team, a) - keepValue(team, b))[0] ?? null;
}

// The most a team can bid on someone, releasing `release`.
export function maxBid(L, team, release) {
  return capSpace(L, team) + (release != null ? salary(L, release) : 0);
}

export function typeCapOk(L, team, id, release) {
  if (!L.settings.typeCap) return true;
  const t = PLAYERS[id].types[0];
  return team.roster.filter((x) => x !== release && PLAYERS[x].types[0] === t).length < 4;
}

export function openFreeAgency(L, cuts = {}) {
  L.contracts ??= {};
  setCap(L);
  L.fa = { round: 0, rounds: FA_ROUNDS, cuts, log: [], userBid: null };
  L.phase = 'freeagency';
}

// The pool, with who cut each Pokémon (null for never drafted).
export function faPool(L) {
  return available(L).map((id) => ({ id, cutBy: L.fa?.cuts?.[id] ?? null, ask: askingPrice(id) }));
}

// How much this signing (releasing `release`) adds to a computer team, in starting-lineup value,
// with the lineup its coach would set.
export function signingGain(team, id, release) {
  return teamStrength([...team.roster.filter((x) => x !== release), id]) - teamStrength(team.roster);
}

// Quick upper bound on what a Pokémon adds: its best upgrade over a current starter.
function quickUpgrade(team, id) {
  const p = PLAYERS[id];
  let best = 0;
  for (const k of SLOT_KEYS) {
    const cur = team.lineup[k] != null ? PLAYERS[team.lineup[k]].ovr[k] : 0;
    best = Math.max(best, SLOT[k].value * (p.ovr[k] - cur));
  }
  return best;
}

// The pool ranked for one team: the signings that help it most, with the release each implies.
// Yours come with the spot each one would play, which is where `sign` will put him: the open one
// where he helps most or, with none open, his place in the lineup you would have with him.
export function faTargets(L, team, limit = 40) {
  const release = releaseFor(L, team), ranked = (list) => list.map((t) => ({ ...t, release, gain: Math.round(t.gain * 10) / 10 })).sort((a, b) => b.gain - a.gain);
  if (team.user && SLOT_KEYS.some((k) => team.lineup[k] == null)) {
    return ranked(faPool(L).map((p) => { const slot = bestOpenSlot({ slots: team.lineup }, p.id); return { ...p, slot, gain: slotValue(p.id, slot) }; })).slice(0, limit);
  }
  const pool = faPool(L).filter((p) => quickUpgrade(team, p.id) > 0)
    .sort((a, b) => quickUpgrade(team, b.id) - quickUpgrade(team, a.id)).slice(0, limit);
  if (!team.user) return ranked(pool.map((p) => ({ ...p, gain: signingGain(team, p.id, release) })));
  const help = wouldAdd(team, pool.map((p) => p.id), release, 1);
  return ranked(pool.map((p, i) => ({ ...p, slot: help[i].slot, gain: help[i].adds })));
}

// An AI team's one bid this round, or null. It goes after the best upgrade for the money, and
// pays more over the asking price the further that upgrade is ahead of its next choice.
function aiBid(L, team, r) {
  const space = capSpace(L, team);
  const options = [];
  for (const t of faTargets(L, team, 24)) {
    if (!typeCapOk(L, team, t.id, t.release)) continue;
    const value = t.gain + aiLikes(team, t.id) - (t.release != null ? aiLikes(team, t.release) : 0);
    const limit = space + (t.release != null ? salary(L, t.release) : 0);
    if (value <= 1 || t.ask > limit) continue;
    options.push({ ...t, value, limit, score: value - VALUE_PER_M * t.ask + (r() - 0.5) * 2 });
  }
  if (!options.length) return null;
  options.sort((a, b) => b.score - a.score);
  const [best, next] = options;
  const surplus = next ? best.score - next.score : 4;
  const premium = 0.1 + Math.min(0.5, surplus / 8) + r() * 0.15;
  const amount = Math.min(best.limit, Math.max(best.ask, Math.round(best.ask * (1 + premium))));
  return { team: team.id, id: best.id, release: best.release, amount };
}

// Checks a user bid; returns why it can't be placed, or null.
export function bidProblem(L, team, id, release, amount) {
  if (L.phase !== 'freeagency') return 'Free agency is closed.';
  if (!available(L).includes(id)) return 'That Pokémon is no longer available.';
  const full = team.roster.length >= L.settings.rounds;
  if (full && (release == null || !team.roster.includes(release))) return 'Pick someone to release: your roster is full.';
  if (!full) release = null;
  if (!Number.isFinite(amount) || amount < askingPrice(id)) return `Bid at least the asking price of $${askingPrice(id)}M.`;
  const max = maxBid(L, team, release);
  if (amount > max) return max > 0 ? `That is over the cap: you can bid up to $${max}M.` : 'You have no room under the cap for a bid.';
  if (!typeCapOk(L, team, id, release)) return `Already 4 ${PLAYERS[id].types[0]} types.`;
  return null;
}

// Run one round. userBid is { id, release, amount } or null to pass.
export function runFaRound(L, userBid = null) {
  if (L.phase !== 'freeagency') return null;
  const { r, save } = leagueRng(L);
  const bids = [];
  const me = L.teams.find((t) => t.user);
  if (me && userBid && !bidProblem(L, me, userBid.id, userBid.release, userBid.amount)) {
    bids.push({ team: me.id, id: userBid.id, release: me.roster.length >= L.settings.rounds ? userBid.release : null, amount: Math.round(userBid.amount) });
  }
  for (const t of L.teams) {
    if (t.user) continue;
    const b = aiBid(L, t, r);
    if (b) bids.push(b);
  }
  save();
  // Worse record wins ties: the last season's standings, last place first.
  const last = L.history[L.history.length - 1];
  const rank = (id) => (last ? -last.records.findIndex((x) => x.id === id) : 0);
  const byPlayer = new Map();
  for (const b of bids) (byPlayer.get(b.id) ?? byPlayer.set(b.id, []).get(b.id)).push(b);
  const signings = [];
  for (const [id, list] of byPlayer) {
    list.sort((x, y) => y.amount - x.amount || rank(x.team) - rank(y.team));
    const win = list[0];
    sign(L, L.teams[win.team], id, win.release, win.amount);
    signings.push({ round: L.fa.round + 1, id, team: win.team, amount: win.amount, release: win.release, bidders: list.map((b) => ({ team: b.team, amount: b.amount })) });
  }
  const userResult = userBid ? (signings.find((s) => s.id === userBid.id) ?? null) : null;
  L.fa.log.push(...signings);
  L.fa.last = { round: L.fa.round + 1, user: userBid ? { ...userBid, won: userResult?.team === me?.id, winner: userResult?.team ?? null, price: userResult?.amount ?? null } : null };
  L.fa.round++;
  if (L.fa.round >= L.fa.rounds) finishFreeAgency(L);
  return signings;
}

function sign(L, team, id, release, amount) {
  if (release != null) {
    team.roster = team.roster.filter((x) => x !== release);
    team.bench = team.bench.filter((x) => x !== release);
    for (const k of Object.keys(team.lineup)) if (team.lineup[k] === release) delete team.lineup[k];
    delete L.contracts[release];
  }
  team.roster.push(id);
  L.contracts[id] = amount;
  // Into the open slot where it helps most, as a draft pick would go. With none open, yours starts
  // when that is worth a point, as after a trade (the page said he would). Everybody else sits,
  // and your lineup stays as you left it.
  team.slots = { ...team.lineup };
  const slot = bestOpenSlot(team, id), mine = slot === 'BENCH' && team.user ? bestLineup(team.roster, team.lineup, 1) : null;
  if (slot !== 'BENCH') { team.lineup[slot] = id; team.slots[slot] = id; }
  else if (mine && !mine.bench.includes(id)) { team.lineup = mine.lineup; team.bench = mine.bench; team.slots = { ...mine.lineup }; }
  else team.bench.push(id);
}

// Sims the rounds left without the user and opens the rookie draft.
export function skipFreeAgency(L) {
  while (L.phase === 'freeagency') runFaRound(L, null);
}

export function finishFreeAgency(L) {
  if (L.phase !== 'freeagency') return;
  L.fa.done = true;
  openRookieDraft(L);
}

// Every Pokémon a team signed this period, for the screen and the season hub.
export function signingsBy(L, teamId) {
  return (L.fa?.log ?? []).filter((s) => s.team === teamId);
}
