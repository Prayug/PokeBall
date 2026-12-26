// The browser's Back button (and the phone's). Every page, and every panel open on the home
// screen or over a page (viewer3d.js), is a step in this tab's history: Back closes the panel,
// then goes to the page before it, and leaves the game only from the home screen with nothing
// open. In a running game the first Back opens the game's menu and the second leaves the field,
// with the game kept.
import { S } from '../state.js';
import { goHome, render, setScreen } from '../app.js';
import { closePanel, openPanel } from './home.js';
import { stage } from './live3d.js';
import { finishLeagueGame } from './season.js';
import { closeViewer, viewing } from '../viewer3d.js';

const running = () => S.screen === 'game' && !!S.game && !S.game.final;
// Where the player is: the page, and what is open on it.
const place = () => ({ screen: S.screen, open: viewing() ? 'view' : running() ? (S.menuOpen ? 'menu' : '') : S.screen === 'home' ? S.menuPanel ?? '' : '' });
const same = (a, b) => a?.screen === b?.screen && a?.open === b?.open;

let at = null, step = 0, going = false;
function put(p, add) {
  if (add) step++;
  at = { screen: p.screen, open: p.open };
  try { history[add ? 'pushState' : 'replaceState']({ pb: 1, step, ...at }, ''); } catch { /* a page that may not touch its history */ }
}

// After every render: a new page or a panel just opened is a step forward. A panel closed again
// (or the game's menu opened) is where the step below already stands, so it only takes its place.
export function trackPlace() {
  const p = place();
  if (!at || going || same(p, at)) return;
  // (An online room or a league link tidies the address and drops what was written here.)
  if (!history.state?.pb) put(at, false);
  const stay = p.screen === at.screen && (p.screen === 'game' ? !!p.open : !p.open || !!at.open);
  // (The flat field has no menu: there the first Back leaves.)
  if (!stay && p.screen === 'game' && at.screen !== 'game' && running() && stage) put({ screen: 'game', open: 'menu' }, true);
  put(p, !stay);
}

// Whether a page can still be shown: the draft room is gone once the draft is over.
function canShow(k) {
  const L = S.league;
  if (k === 'home' || k === 'kit') return true;
  if (k === 'game') return !!S.game && !S.game.final;
  if (k === 'lobby') return !!S.online;
  if (!L) return false;
  if (k === 'draft' || k === 'offseason' || k === 'freeagency') return L.phase === k;
  if (k === 'result') return !!L.results?.[S.resultIdx];
  if (k === 'grades' || k === 'depth') return ['grades', 'season', 'playoffs', 'done'].includes(L.phase);
  return k === 'records' || L.schedule.length > 0;
}

function onPop(e) {
  const t = e.state?.pb ? e.state : null;
  if (!t) return;                    // an address typed or pasted in: net.js reads it
  const dir = t.step > step ? 1 : -1;
  step = t.step;
  // (A Pokémon being looked at is put away first: that alone was the step.)
  if (viewing()) { closeViewer(); if (t.screen === S.screen) return; }
  // A step that shows nothing new is passed over in the direction the player is going.
  if (same(t, place()) || t.open === 'view' || !canShow(t.screen) || (t.screen === 'game' && t.open && (dir > 0 || !running() || !stage))) {
    at = { screen: t.screen, open: t.open };
    history.go(dir);
    return;
  }
  going = true;
  try {
    // (A league game left on its final card is over: it counts before its season is shown.)
    if (t.screen !== 'game' && S.game?.final && S.gameMeta && !S.gameMeta.quick && !S.online) finishLeagueGame({ go: false });
    if (t.screen === 'game') { S.menuOpen = !!t.open; S.detailsOpen = false; if (running()) render(); else setScreen('game'); }
    else if (t.screen !== 'home') setScreen(t.screen);
    else if (S.screen !== 'home') goHome(t.open || null);
    else if (t.open) openPanel(t.open);
    else closePanel();
  } finally { going = false; }
  put(place(), false);
}

export function initBack() {
  step = history.state?.pb ? history.state.step : 0;
  put(place(), false);
  window.addEventListener('popstate', onPop);
}
