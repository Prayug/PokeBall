// Offseason: training camp report and roster cuts before the rookie draft.
import { ATTRS, SLOT_KEYS } from '../ratings.js';
import * as LG from '../league.js';
import { S } from '../state.js';
import { ATTR_SHORT, P, esc, ovr, pageHead, posName, sprite, teamBadge, user } from '../ui.js';
import { HOF_POINTS } from '../records.js';

// ---------- offseason ----------
export function renderOffseason() {
  const L = S.league, me = user(), O = L.offseason;
  if (!O) return '<section><p>No offseason in progress.</p></section>';
  const need = Math.min(LG.CUTS, me.roster.length);
  S.offCuts ??= new Set(O.cuts[me.id]);
  const cuts = S.offCuts;
  const camp = new Map(O.camp.filter((c) => c.team === me.id).map((c) => [c.id, c]));
  const gainText = (g) => Object.entries(g).map(([k, v]) => `+${v} ${ATTRS[k]}`).join(', ');
  const gainShort = (g) => Object.entries(g).map(([k, v]) => `+${v} ${ATTR_SHORT[k]}`).join(' ');
  const left = need - cuts.size;
  const slotOf = (id) => Object.keys(me.lineup).find((k) => me.lineup[k] === id);
  const rows = me.roster.slice().sort((a, b) => {
    const sa = slotOf(a), sb = slotOf(b);
    return (sa ? SLOT_KEYS.indexOf(sa) : 99) - (sb ? SLOT_KEYS.indexOf(sb) : 99);
  });
  const others = L.teams.filter((t) => !t.user);
  return `<section class="offseason">
    ${pageHead({ kicker: `Season ${L.season} offseason`, title: 'Camp and cuts',
    line: `Camp is over: whoever played the most came back better. Now choose ${need} to let go. They join the free agents, where every team bids for them, and the draft fills the spots left over.`,
    side: '<button class="btn" data-act="suggestcuts">Suggested cuts</button>',
    main: `<button class="btn primary" data-act="finishoffseason" ${left ? 'disabled' : ''}>${left > 0 ? `Choose ${left} more` : left < 0 ? `Keep ${-left} more` : `Confirm ${need} cuts`}</button>` })}
    <div class="season-grid">
      <div class="col">
        <div class="card"><h3>Your roster <span class="muted">${cuts.size} of ${need} cut</span></h3>
          <ul class="cutlist">${rows.map((id) => {
            const k = slotOf(id) ?? P(id).best[0], c = camp.get(id);
            return `<li><label class="check ${cuts.has(id) ? 'cut' : ''}"><input type="checkbox" id="cut-${id}" data-cut="${id}" ${cuts.has(id) ? 'checked' : ''}>
              <span class="slot">${slotOf(id) ? posName(slotOf(id)) : 'BN'}</span>${sprite(id, 'xs')}<span class="cn"><span>${esc(P(id).name)}</span>${c ? `<small class="good" title="${esc(gainText(c.gains))}">${gainShort(c.gains)}</small>` : ''}</span>${ovr(P(id).ovr[k])}</label></li>`;
          }).join('')}</ul>
          <p class="small muted">Tick who goes. Green is what they gained at camp: every ${LG.SNAPS_PER_POINT} snaps last season is worth +2 to a rating their position uses, up to +8 a season and +${LG.GROWTH_CAP} in a career.${rows.some((id) => !slotOf(id)) ? ' BN is the bench.' : ''}</p></div>
      </div>
      <div class="col">
        ${hofClassHtml(L)}
        <div class="card"><h3>Who the others cut</h3><ul class="leaguecuts">${others.map((t) => `<li>${teamBadge(t)}<span>${O.cuts[t.id].map((id) => esc(P(id).name)).join(', ')}</span></li>`).join('')}</ul></div>
        <div class="card"><h3>Best camps in the league</h3><ul class="camp">${O.camp.slice().sort((a, b) => Object.values(b.gains).reduce((x, y) => x + y, 0) - Object.values(a.gains).reduce((x, y) => x + y, 0)).slice(0, 8)
          .map((c) => `<li>${sprite(c.id, 'xs')}<span>${esc(P(c.id).name)} ${teamBadge(L.teams[c.team])}</span><span class="small good">${gainText(c.gains)}</span></li>`).join('')}</ul></div>
      </div>
    </div>
  </section>`;
}

// This year's Hall of Fame class, announced as the season closes.
function hofClassHtml(L) {
  const cls = L.hof.filter((h) => h.season === L.season);
  if (!cls.length) return '';
  return `<div class="card"><h3>Hall of Fame class <span class="muted small">Season ${L.season}</span></h3>
    <ul class="awards hof">${cls.map((h) => `<li>${sprite(h.id, 'md')}<span><b>${esc(P(h.id).name)}</b> ${teamBadge(L.teams[h.team])}<span class="small muted">${esc(h.line)} · ${h.points} points, the bar is ${HOF_POINTS}</span></span></li>`).join('')}</ul>
    <button class="btn tiny" data-act="go" data-to="records">Open the record book</button></div>`;
}
