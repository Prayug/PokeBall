// PokeBall UI entry: picks the screen to render and routes clicks, keys and form input to the
// screens in screens/ (home, draft room and grades, depth chart, season hub, offseason, game).
import { startLab } from './animlab.js';
import { applyGrowth, bestLineup } from './ratings.js';
import { broughtWeather, createGame, manualSub, simUntil } from './engine.js';
import { worldSpots } from './live.js';
import { crowdRest, cry, initAudio, ui } from './audio.js';
import { applySound, clickSound, closeSound, soundButtonHtml, soundInput, soundTest, syncMusic, toggleMute } from './screens/sound.js';
import { cameraDefaults } from './camera3d.js';
import * as LG from './league.js';
import { S, clearTimers, deleteSlot, dropGame, loadPrefs, loadSaved, migrateStorage, ownGame, readSave, reduceMotion, save, savePrefs, snapshot, timers } from './state.js';
import { download, esc, teamBadge, teamMark, user } from './ui.js';
import { afterHomeRender, homeAct, homeKey, homeLaunch, importSave, initHome, loadSnapshot, renderHome } from './screens/home.js';
import { draftFromQueue, draftSkip, draftSwap, draftTick, growBoard, moveQueue, pickOut, renderDraft, renderGrades, searchBoard, showPicked, toggleQueue, userDraft } from './screens/draft.js';
import { depthClick, renderDepth } from './screens/depth.js';
import { finishLeagueGame, recapText, renderResult, renderSeason, simPlayoffOthers } from './screens/season.js';
import { renderOffseason } from './screens/offseason.js';
import { initPads } from './screens/pad.js';
import { copyShare, loadShared, openSharedText, readShareFromUrl } from './screens/share.js';
import { renderFreeAgency } from './screens/freeagency.js';
import { renderRecords } from './screens/records.js';
import { drawKitPreview, kitAct, kitInput, renderKit } from './screens/kit.js';
import { cleanKit, inkOn, kitOf, quickVenue } from './kits.js';
import { deskAll, deskClear, deskCounter, deskPick, deskPropose, deskTeam, deskToggle, deskUseCounter, renderTrades } from './screens/trades.js';
import * as TR from './trades.js';
import * as FA from './freeagency.js';
import { autoAdvance, doCall, renderGame, setDifficulty, setMode, setTempo, startGame, toggleTakeOver, userSide, userTimeout } from './screens/game.js';
import { applyDifficulty } from './difficulty.js';
import { L3, clearInput, closeHelp, doSnap, ensureStage, fitStage, mountStage, onKey, pauseAway, presnapAct, recall, resetBetweenGames, setCamera, setDebug, settleCall, stage, startReplay, stopReplay, syncOverlays, toggleDetails, userChallenge } from './screens/live3d.js';
import { renderLobby } from './screens/lobby.js';
import { initBack, trackPlace } from './screens/back.js';
import { bindUI, create as netCreate, join as netJoin, joinFromHash, leave as netLeave, roomLink, seek as netSeek, send as netSend, setName as netSetName } from './net.js';
import { openFilm } from './screens/film.js';
import { boothHush } from './screens/booth.js';
import { webglAvailable } from './field3d.js';
import { csBack, csBook, csEvery, csMove, csOpen } from './screens/callsheet.js';
import { TUT, beginTutorial, endTutorial, restartTutorial, skipExercise } from './screens/tutorial.js';
import { closeViewer, openViewer } from './viewer3d.js';

const app = document.getElementById('app');

export function setScreen(screen) {
  const changed = S.screen !== screen;
  // (Leaving while the booth looks at the last play: it is decided now.)
  if (changed && S.screen === 'game') { settleCall(); boothHush(); crowdRest(); }
  // (Practice is over when its field is left, whichever way: the game that waited for it takes its place.)
  if (changed && S.screen === 'game' && S.gameMeta?.tutorial) { endTutorial(true); resetBetweenGames(); dropGame(); }
  // A game comes back with nothing open over it, and the season page comes with its own game.
  if (changed && screen === 'game') S.menuOpen = S.detailsOpen = false;
  if (changed && screen === 'season' && ownGame()) resetBetweenGames();
  if (changed && screen === 'home' && !S.game && !S.online && findQuick()) resetBetweenGames();
  if (changed) { S.depthSel = S.depthBench = S.boxTeam = null; S.soundOpen = false; closeViewer(); }
  S.screen = screen;
  clearTimers();
  save();
  render();
  if (changed) window.scrollTo(0, 0);
  if (screen === 'draft') draftTick();
  // Leaving the game cleared its timers: coming back picks up an AI call that was waiting.
  if (screen === 'game' && changed) autoAdvance();
}

// A quick game: two AI-drafted rosters. Two players: player one takes the home team, player two
// the away team. Spectate: the AI calls and plays both (Watch mode for this game only).
export function quickGame({ twoPlayer = false, spectate = false, tutorial = false } = {}) {
  applyGrowth({});
  // ?seed=N in the address replays the same quick game (rosters, weather, coin toss): the
  // screenshot tests compare builds on exactly the same game state. A streamer's later games
  // move on from it.
  let seed = Math.floor(Math.random() * 2 ** 31), asked = false;
  try { const m = /[?&#]seed=(\d+)/.exec(location.search + location.hash); if (m && !(S.streamer && S.game)) { seed = Number(m[1]); asked = true; } } catch { /* no location */ }
  const Q = LG.quickRosters(seed);
  const [a, b] = Q.teams;
  if (!spectate) {
    a.name = S.setup.name || 'Pallet Starters'; a.abbr = (S.setup.abbr || 'PAL').toUpperCase();
    // Your quick-game team wears your franchise kit (the kit screen without a league open).
    if (S.setup.color) a.color = S.setup.color;
    if (S.setup.kit) a.kit = cleanKit(S.setup.kit, a);
  }
  // Every quick game has its own ground and sky; practice stays in the home bowl under a clear one.
  const { kit, weather } = quickVenue(a, seed, broughtWeather([a.lineup, b.lineup]));
  if (!tutorial) a.kit = kit;
  // The opening kickoff waits to be played out on the field like every later one.
  const deal = (seed) => createGame({ home: LG.teamForGame(a), away: LG.teamForGame(b), seed, weather: tutorial ? 'clear' : weather, liveKicks: true });
  let game = deal(seed);
  // (Somebody who has never had the ball yet gets it first. Half of all first games began with a kick
  // to the others and up to four downs of defense.)
  const first = !asked && !spectate && !twoPlayer && !tutorial && !S.lessons.tries;
  for (let i = 1; first && game.firstReceiver !== 0 && i < 20; i++) game = deal(seed + i);
  const meta = { quick: true, userTeamId: a.id, twoPlayer };
  if (spectate) meta.spectate = true;
  // The practice field (tutorial.js): you play every snap yourself.
  // (It needs the field: without 3D it is a quick game.)
  if (tutorial && webglAvailable()) { meta.tutorial = true; beginTutorial(waiting(), S.screen === 'game'); } else endTutorial();
  S.boxTeam = null; // (Rematch: the box score starts from your team again.)
  startGame(game, meta);
}

// Back to the home screen (with a panel open, when the Back button returns to one).
export function goHome(panel = null) {
  S.menuPanel = panel; S.menuMore = null; S.menuSel = panel;
  if (S.online) netLeave({ keepScreen: true });
  if (S.screen === 'game') settleCall();
  if (S.game?.final && S.gameMeta?.quick) { keepQuick(); dropGame(); }
  setScreen('home');
}

// A quick game is not a save: it waits in the tab itself, so a reload, a wrong Back, a look at the
// franchise or some practice does not lose it. The home screen offers the way back into it.
const QUICK_KEY = 'pokeball.quick';
function keepQuick() {
  try {
    const M = S.gameMeta;
    // (With a franchise, practice or an online game on, the one that waits goes on waiting.)
    if (!S.game || !M?.quick || M.online || M.tutorial) return;
    if (!S.game.final && !S.streamer) sessionStorage.setItem(QUICK_KEY, JSON.stringify({ game: S.game, gameMeta: M }));
    else sessionStorage.removeItem(QUICK_KEY);
  } catch { /* storage blocked or full: the game lives as long as the page */ }
}
function findQuick() {
  try {
    const q = readSave(sessionStorage.getItem(QUICK_KEY));
    if (!q?.game || !q.gameMeta?.quick) return false;
    S.game = LG.replaceRetiredInGame(q.game); S.gameMeta = q.gameMeta;
    return true;
  } catch { return false; /* nothing to bring back */ }
}
// Another game takes its place: it waits.
export function parkQuick() { if (S.gameMeta?.quick) { keepQuick(); S.game = null; S.gameMeta = null; } }
// The game that waits while somebody practices: the one he came from, or a quick one left earlier.
function waiting() {
  const g = S.game, M = S.gameMeta;
  if (g && M?.tutorial) return TUT.back;
  if (g && M?.quick) return g.final ? null : 'quick';
  if (g && !g.final && S.screen === 'game') return 'league';
  try { return sessionStorage.getItem(QUICK_KEY) ? 'quick' : null; } catch { return null; }
}
// From practice to the real thing: back into that game (and the mode it was played in), or into a new one.
function practiceOver() {
  const back = TUT.back;
  endTutorial(!!back);
  S.game = S.gameMeta = null;
  if (back === 'league') dropGame(); else findQuick();
  if (!S.game || S.game.final) { quickGame(); return; }
  resetBetweenGames(); setScreen('game'); autoAdvance();
}

// ---------- top bar ----------
function renderTop() {
  const L = S.league;
  let items = [];
  if (L) {
    if (L.phase === 'draft') items.push(['draft', 'Draft room']);
    else if (L.phase === 'offseason') items.push(['offseason', 'Offseason'], ['season', 'Last season']);
    else if (L.phase === 'freeagency') items.push(['freeagency', 'Free agency']);
    else if (L.phase === 'grades') items.push(['grades', 'Draft grades'], ['depth', 'Depth chart'], ['season', 'Season'], ['trades', 'Trade desk']);
    else items.push(['season', 'Season'], ['depth', 'Depth chart'], ['trades', 'Trade desk'], ['grades', 'Draft grades']);
    items.push(['records', 'Records'], ['kit', 'Kit']);
    // (Two people head to head: no team is the computer's, and the desk trades with nobody else.)
    if (!L.teams.some((t) => !t.user && !t.human)) items = items.filter(([k]) => k !== 'trades');
  } else if (S.screen === 'kit') items.push(['home', 'Main menu']); // (no franchise: there is no other page)
  if (S.game && !S.game.final) items.push(['game', 'Live game']);
  const me = L && user();
  return `<header class="top">
    <button class="brand" data-act="home" aria-label="Home"><span class="ball" aria-hidden="true"></span><span class="brand-word">PokeBall</span></button>
    <nav>${items.map(([k, label]) => `<button class="nav ${S.screen === k ? 'on' : ''}" data-act="go" data-to="${k}">${label}</button>`).join('')}</nav>
    ${me ? `<span class="top-team">${teamMark(me, 38, 'top-crest')}<span><b>${esc(me.name)}</b><small>Season ${L.season ?? 1}</small></span></span>` : ''}
    ${S.online && S.net?.code ? `<span class="top-team top-room"><b>Room ${esc(S.net.code)}</b><small id="net-ping">${S.netDown ? 'reconnecting…' : S.net.ping != null ? `${S.net.ping} ms` : '…'}</small></span>` : ''}
    ${soundButtonHtml()}
  </header>`;
}

const myPlayoffGame = (L, me) => L.playoffs.games.find((g) => g.home === me.id || g.away === me.id);


// ---------- events ----------
// These buttons change their job where they stand: 'Skip to my pick' is 'Draft' a moment later, and
// 'Sim it' plays the week after. The second tap of a double one is not meant for that, nor is one made
// while a slow phone is still busy with the first. From three tenths of a second after the first tap they
// count again: somebody who taps on, two or three times a second, means every one.
const ONCE = new Set(['draftbtn', 'draftskip', 'draftsel', 'simweek', 'playweek', 'watchround', 'simseason', 'offseason']);
let onceUntil = 0;
// Nor does the second tap press whatever has taken the first button's place by then: 'Sim it' under 'Back
// to the season', a filter under 'Draft', a box to tick under 'Accept'. What has stood there for no more
// than a third of a second nobody has read yet. Where the button still stands, the same one again and the
// one next to it are meant, however soon they are pressed. (A finger lands a little beside the first time. A
// mouse hardly moves in a double click, and a press half a row on is meant for what stands there: 'Inside
// zone', which comes up beside 'Run'.)
let tapped = { key: '', x: 0, y: 0, until: 0 };
// (A box goes by the words it stands in: a click on those is followed by one of the browser's own on the box.
// And a button in the game menu is not the one on the field: 'Back to the game' comes up right where 'Menu'
// was pressed, and both go by the same name.)
const tapKey = (t) => { const b = t?.closest?.('[data-act], button, a, summary, label, select') ?? t?.closest?.('input'); return !b ? '' : b.dataset.act ? `${b.dataset.act} ${b.dataset.to ?? ''}${b.closest('.gpanel') ? ' in the menu' : ''}` : b.tagName + b.textContent; };
function oneTap(e) {
  if (!e.detail) return; // (A key, or the game itself: no finger that could have tapped twice.)
  const key = tapKey(e.target), { x, y } = tapped, known = ONCE.has(key.trim()) && ONCE.has(tapped.key.trim());
  if (tapped.key && key !== tapped.key && !known && e.timeStamp < tapped.until && Math.hypot(e.clientX - x, e.clientY - y) < (e.pointerType === 'mouse' ? 8 : 44) && tapKey(document.elementFromPoint(x, y)) !== tapped.key) {
    e.preventDefault(); e.stopImmediatePropagation();
    return;
  }
  const me = tapped = { key, x: e.clientX, y: e.clientY, until: Infinity };
  setTimeout(() => { me.until = performance.now() + 350; });
}
// Into a game or a franchise from the main menu: a short cut first (see homeLaunch).
const launch = (fn) => (S.screen === 'home' ? homeLaunch(fn) : fn());
function onClick(e) {
  const el = e.target.closest('[data-act]');
  // A click anywhere else closes the sound panel (on the field too). (Without drawing the page anew: in
  // the middle of the click that would swallow it, a box ticked, a list opened.)
  if (S.soundOpen && !e.target.closest('.sndwrap')) closeSound();
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const L = S.league;
  if (ONCE.has(act)) { if (e.timeStamp < onceUntil) return; onceUntil = Infinity; queueMicrotask(() => { onceUntil = Math.max(performance.now(), e.timeStamp + 300); }); }
  clickSound(act);
  if (homeAct(act, el)) return;
  switch (act) {
    case 'onlinequick': netCreate('quick', { name: 'Home' }); break;
    case 'onlineleague': netCreate('league', setupFromForm()); break;
    case 'onlinejoin': netJoin((document.getElementById('net-code')?.value || '').trim().toUpperCase()); break;
    case 'onlinerejoin': netJoin(el.dataset.code); break;
    case 'onlineready': netSend({ t: 'readygame' }); break;
    case 'onlineforfeit': netSend({ t: 'forfeit' }); break;
    case 'onlinerematch': netSend({ t: 'rematch' }); break;
    case 'onlinesim': netSend({ t: 'sim' }); break;
    case 'onlinesimmine': netSend({ t: 'simmine' }); break;
    case 'onlineh2h': netCreate('league', { ...setupFromForm(), h2h: true }); break;
    case 'onlineseek': netSeek(); break;
    case 'onlineunseek': netLeave(); break;
    case 'startdraft': netSend({ t: 'startdraft' }); break;
    case 'onlineautodraft': netSend({ t: 'autodraft', on: !S.net?.autoDraft }); break;
    case 'setname': netSetName(document.getElementById('net-name')?.value); el.textContent = 'Saved'; break;
    case 'netcopy': navigator.clipboard?.writeText(roomLink()); el.textContent = 'Copied'; break;
    case 'claimteam': netSend({ t: 'claim', team: Number(el.dataset.team) }); break;
    // (Pressed with the mouse or a finger, both sound buttons let go of the keys: the next Enter calls the best
    // play or opens the lit item of the menu, and does not press them again.)
    case 'sound': if (e.detail) el.blur(); S.soundOpen = !S.soundOpen; if (S.soundOpen) S.menuOpen = false; render(); break;
    case 'sndtest': soundTest(); break;
    case 'kit': case 'kitchant': kitAct(act, el); break;
    // A quick game in progress stays open: the home screen and the top bar take you back to it.
    // Home leaves an online room (Rejoin on the home screen, or the room's link, takes the seat back).
    case 'home': goHome(); break;
    case 'go': {
      // (Back from a box score you stand where its link was, not at the top of the season again.)
      const y = S.screen === 'result' && el.dataset.to === 'season' ? S.resultY : 0;
      setScreen(el.dataset.to);
      if (y) window.scrollTo(0, y);
      break;
    }
    case 'continue': {
      const n = Number(el.dataset.slot ?? S.slot);
      const saved = loadSaved(n);
      if (!saved?.league) break;
      launch(() => {
        // Leaving the home screen saved the league in memory; put any quick game aside and switch.
        parkQuick();
        S.slot = n; S.confirmDelete = null; S.menuPanel = null;
        loadSnapshot(saved);
      });
      break;
    }
    // From the menu straight to one of a saved franchise's screens (the team builder's tiles).
    case 'slotgo': {
      const n = Number(el.dataset.slot), saved = loadSaved(n), to = el.dataset.to;
      if (!saved?.league) break;
      parkQuick();
      S.slot = n; S.confirmDelete = null; S.menuPanel = null; S.menuMore = null;
      loadSnapshot(saved);
      if (to && to !== S.screen && S.screen !== 'game') setScreen(to);
      break;
    }
    case 'mute': if (e.detail) el.blur(); toggleMute(); break;
    case 'slotconfirm': S.confirmDelete = Number(el.dataset.slot); render(); break;
    case 'slotkeep': S.confirmDelete = null; render(); break;
    case 'slotdelete': deleteSlot(Number(el.dataset.slot)); S.confirmDelete = null; S.menuMore = null; render(); break;
    case 'exportsave': {
      const data = el.dataset.slot ? loadSaved(Number(el.dataset.slot)) : S.league ? snapshot() : loadSaved();
      if (!data?.league) break;
      const name = data.league.teams.find((t) => t.user)?.abbr ?? 'league';
      download(`pokeball-${name.toLowerCase()}-season${data.league.season ?? 1}.json`, JSON.stringify(data), 'application/json');
      break;
    }
    case 'importpaste': {
      const text = document.getElementById('import-text')?.value ?? '';
      // A league code or share link opens the shared league card; anything else is a save file.
      if (!text.trim().startsWith('{') && openSharedText(text)) break;
      const n = importSlot();
      if (n) importSave(text, n);
      break;
    }
    case 'share': S.shareOpen = !S.shareOpen; S.shareMsg = ''; render(); break;
    case 'sharecopy': if (L) copyShare(L, el.dataset.what); break;
    case 'shareload': loadShared(el.dataset.replay === '1', el.dataset.challenge === '1'); break;
    case 'sharedismiss': S.shareIn = null; S.shareErr = ''; render(); break;
    case 'recap': if (L) download(`pokeball-season${L.season ?? 1}-recap.txt`, recapText(L), 'text/plain'); break;
    case 'openresult': S.resultY = S.screen === 'season' ? window.scrollY : 0; S.resultIdx = Number(el.dataset.i); setScreen('result'); break;
    case 'tradeyes': if (S.online) { netSend({ t: 'tradeyes' }); break; } TR.acceptTrade(L); save(); render(); break;
    case 'tradeno': if (S.online) { netSend({ t: 'tradeno' }); break; } TR.declineTrade(L); save(); render(); break;
    case 'deskpick': deskPick(el.dataset.side, el.dataset.key); break;
    case 'deskteam': deskTeam(Number(el.dataset.team)); document.getElementById('desk-team')?.scrollIntoView({ block: 'nearest' }); break;
    case 'deskall': deskAll(el.dataset.side); break;
    case 'deskclear': deskClear(); break;
    case 'deskcounter': deskCounter(); break;
    case 'deskusecounter': deskUseCounter(); break;
    case 'deskpropose': deskPropose(); break;
    case 'offseason': LG.startOffseason(L); S.offCuts = null; setScreen('offseason'); break;
    case 'suggestcuts': S.offCuts = new Set(L.offseason.cuts[user().id]); render(); break;
    case 'finishoffseason': {
      LG.finishOffseason(L, [...(S.offCuts ?? [])]);
      S.offCuts = null; S.faSel = null; S.faRelease = null; S.faAmount = null;
      setScreen(L.phase === 'freeagency' ? 'freeagency' : 'draft');
      break;
    }
    case 'fasel': S.faSel = Number(el.dataset.id); S.faAmount = null; render(); break;
    case 'fabid': case 'fapass': case 'faskip': {
      if (L?.phase !== 'freeagency') break;
      if (act === 'faskip') FA.skipFreeAgency(L);
      else FA.runFaRound(L, act === 'fabid' ? { id: S.faSel, release: S.faRelease, amount: S.faAmount } : null);
      S.faSel = null; S.faRelease = null; S.faAmount = null;
      // (The next round's list from its top, under what came of this one.)
      if (L.phase === 'freeagency') { save(); render(); document.querySelector('.board .tablewrap')?.scrollTo(0, 0); window.scrollTo(0, 0); break; }
      S.draft = { search: '', type: '', rate: 'fit', sort: 'fit', sel: null, clock: 60, autoAll: false, needs: false, queueAuto: false };
      setScreen(L.phase === 'draft' ? 'draft' : 'grades');
      break;
    }
    case 'subslot': S.subSel = S.subSel === el.dataset.slot ? null : el.dataset.slot; render(); break;
    case 'subcancel': S.subSel = null; render(); break;
    case 'subin': case 'subback': {
      const g = S.game;
      if (!g || g.final || S.busy || L3.lp) break;
      if (act === 'subin' && S.subSel) manualSub(g, userSide(), S.subSel, Number(el.dataset.id));
      if (act === 'subback') manualSub(g, userSide(), el.dataset.slot, null);
      S.subSel = null; if (L3.preview) L3.spots = worldSpots(L3.preview.lp); L3.preview = null;
      save(); render();
      break;
    }
    case 'quick': launch(() => quickGame()); break;
    case 'tutorial': S.helpOpen = false; S.menuOpen = false; launch(() => quickGame({ tutorial: true })); break;
    case 'tutskip': skipExercise(); break;
    case 'tutrestart': restartTutorial(); break;
    case 'tutquick': practiceOver(); break;
    // (Back to where he came from: into the game whose menu he opened it from, or to the title page. The
    // last card has a button for either.)
    case 'tutexit': if (TUT.fromGame && !TUT.done) { practiceOver(); break; } S.menuPanel = null; setScreen('home'); break;
    case 'quick2': launch(() => quickGame({ twoPlayer: true })); break;
    case 'watchgame': launch(() => quickGame({ spectate: true })); break;
    case 'takeover': toggleTakeOver(); break;
    case 'newleague': S.league = null; S.game = null; setScreen('home'); break;
    case 'select': {
      if (e.target.closest('[data-act="draftbtn"]')) return;
      pickOut(Number(el.dataset.id));
      showPicked();
      // Bring the card out from under the sticky top bar (scroll-margin-top keeps it clear). On a
      // phone it is further down the page and the bar at the bottom says who is picked.
      const card = document.getElementById('detail'), top = document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0;
      if (card.getBoundingClientRect().top < top) card.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
      break;
    }
    case 'draftinfo': document.getElementById('detail')?.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' }); break;
    case 'draftbtn': { const id = Number(el.dataset.id); const n = L?.pickIndex; userDraft(id); if (L?.pickIndex !== n) { ui('pick'); cry(id); } break; }
    case 'draftsel': { const id = Number(el.dataset.id), n = L?.pickIndex; userDraft(id, document.getElementById('d-slot')?.value ?? null); if (L?.pickIndex !== n) { ui('pick'); cry(id); } break; }
    case 'sort': S.draft.sort = el.dataset.key; render(); break;
    case 'filters': S.draft.more = !S.draft.more; render(); break;
    case 'draftskip': draftSkip(); break;
    case 'queue': toggleQueue(Number(el.dataset.id)); render(); if (S.draft.queueAuto) draftTick(); break;
    case 'queueup': case 'queuedown': moveQueue(Number(el.dataset.id), act === 'queueup' ? -1 : 1); render(); break;
    case 'draftqueue': { const n = L?.pickIndex, id = draftFromQueue(); if (L?.pickIndex !== n) { ui('pick'); cry(id); } break; }
    case 'draftswap': draftSwap(Number(el.dataset.team)); break;
    // (One question at a time: a spot picked out, or everybody rated at one position.)
    case 'needslot': S.draft.needs = S.draft.needs === el.dataset.slot ? false : el.dataset.slot; S.draft.rate = 'fit'; S.draft.spot = null; render(); break;
    case 'autodraft': S.draft.autoAll = !S.draft.autoAll; if (S.draft.autoAll) { S.draft.needs = false; S.draft.rate = 'fit'; } render(); draftTick(); break;
    case 'startseason': if (S.online) { netSend({ t: 'startseason' }); break; } L.phase = 'season'; setScreen('season'); break;
    case 'dslot': case 'dbench': depthClick(el); break;
    case 'view3d': openViewer(Number(el.dataset.id)); break;
    case 'depthside': S.depthSide = el.dataset.side; render(); break;
    case 'autodepth': {
      const me = user();
      const { lineup, bench } = bestLineup(me.roster, me.lineup);
      me.lineup = lineup; me.bench = bench; S.depthSel = S.depthBench = null; save(); render();
      break;
    }
    case 'playweek': case 'simweek': {
      if (S.online) { netSend({ t: act === 'playweek' ? 'readygame' : 'sim' }); break; }
      // (Week 1 can be played as soon as the draft is over: that starts the season.)
      if (L.phase === 'grades') L.phase = 'season';
      // (This week's game was played to the end and left on its final card.)
      if (S.game?.final && S.gameMeta && !S.gameMeta.quick) { finishLeagueGame(); break; }
      // The league game already under way: resume it, or sim the rest of it from the score it is at.
      if (S.game && !S.game.final && S.gameMeta && !S.gameMeta.quick) {
        if (act === 'playweek') { setScreen('game'); break; }
        resetBetweenGames(); S.p2Call = null;
        simUntil(S.game, 'game'); finishLeagueGame();
        break;
      }
      const me = user();
      const playoff = L.phase === 'playoffs';
      const gm = playoff ? myPlayoffGame(L, me) : LG.userGame(L);
      if (!gm) { // eliminated: sim the round
        simPlayoffOthers(L, -1); LG.advancePlayoffs(L); save(); render(); break;
      }
      // A week you play kicks off on the field; a simmed week kicks off in the simulator.
      const game = LG.startLeagueGame(L, gm.home, gm.away, playoff, act !== 'simweek');
      const meta = { playoff, userTeamId: me.id };
      if (act === 'simweek') { applyDifficulty(game, S.difficulty, me.id); S.game = game; S.gameMeta = meta; simUntil(game, 'game'); finishLeagueGame(); }
      else startGame(game, meta);
      break;
    }
    // Out of the playoffs, or resting on a bye: the round's last game played on the field, with
    // the AI calling and playing both sides.
    case 'watchround': {
      if (S.game?.final && S.gameMeta && !S.gameMeta.quick) { finishLeagueGame(); break; }
      const busy = S.game && !S.gameMeta?.quick;
      const gm = L?.phase === 'playoffs' && !S.online && !busy && !myPlayoffGame(L, user()) ? L.playoffs.games[L.playoffs.games.length - 1] : null;
      if (!gm) break;
      startGame(LG.startLeagueGame(L, gm.home, gm.away, true, true), { playoff: true, userTeamId: gm.home, spectate: true });
      delete S.game.diff;  // (nobody's game, so no difficulty)
      break;
    }
    case 'simseason': {
      // Sim every week left in the regular season, then show the playoff picture.
      if (S.game?.final && S.gameMeta && !S.gameMeta.quick) finishLeagueGame({ go: false });
      if (L?.phase === 'grades' && !S.online) L.phase = 'season';
      if (L?.phase !== 'season' || (S.game && !S.game.final && !S.gameMeta?.quick)) { render(); break; }
      const me = user();
      parkQuick();
      while (L.phase === 'season') {
        const gm = LG.userGame(L);
        if (!gm) { LG.simWeekOthers(L, me.id); LG.advanceWeek(L); continue; }
        const game = LG.startLeagueGame(L, gm.home, gm.away, false);
        applyDifficulty(game, S.difficulty, me.id); S.game = game; S.gameMeta = { playoff: false, userTeamId: me.id };
        simUntil(game, 'game'); finishLeagueGame({ go: false });
      }
      setScreen('season');
      break;
    }
    case 'finishgame': finishLeagueGame(); break;
    case 'call': doCall(el.dataset.call); break;
    case 'timeout': userTimeout(); break;
    case 'cstab': csOpen(el.dataset.tab); break;
    case 'csback': csBack(); break;
    case 'psswitch': L3.edges.add('KeyQ'); break;
    case 'cspage': csMove(Number(el.dataset.d)); break;
    case 'calshot': S.calShot = el.dataset.k; render(); break;
    case 'calreset': S.cal = cameraDefaults(); stage?.rig.setCalibration(S.cal); savePrefs(); render(); break;
    case 'snap': doSnap(); break;
    case 'recall': recall(); break;
    case 'menu': S.menuOpen = !S.menuOpen; render(); break;
    case 'menupage': { S.menuPage = el.dataset.page ?? ''; const p = () => document.getElementById('gpanel'); p().scrollTop = 0; render(); p()?.focus({ preventScroll: true }); break; }
    case 'cam': setCamera(el.dataset.cam); break;
    case 'help': S.menuOpen = false; S.helpOpen = true; render(); break;
    case 'helpok': closeHelp(); break;
    case 'resume': L3.paused = false; syncOverlays(); break;
    case 'replay': startReplay(); break;
    case 'film': S.menuOpen = false; openFilm(); break;
    case 'challenge': S.menuOpen = false; userChallenge(); break;
    case 'mode': setMode(el.dataset.mode); break;
    case 'difficulty': setDifficulty(el.dataset.level); break;
    case 'csscout': S.csScout = !S.csScout; render(); break;
    case 'ps': presnapAct(el.dataset.ps, el.dataset.arg); break;
    case 'csfold': S.csFold = !S.csFold; savePrefs(); render(); break;
    case 'csbook': csBook(true); break;
    case 'csmore': S.csMore = !S.csMore; render(); break;
    case 'csall': csEvery(); break;
    case 'csflip': S.runFlip = !S.runFlip; render(); break;
    case 'formpick': { const k = el.dataset.k || null; if (S.game && S.game.poss === userSide()) S.formPick = k; else S.frontPick = k; render(); break; }
    case 'quality': S.quality = el.dataset.q; stage?.setQuality(S.quality); savePrefs(); render(); break;
    case 'details': toggleDetails(); break;
    case 'sim': {
      // (A review settles first, or its end would bring back the game as it was before the play.)
      if (L3.replay) stopReplay();
      const g = S.game;
      if (!g || S.busy || (L3.lp && L3.lp.phase !== 'pre')) return;
      L3.lp = null; S.p2Call = null;
      clearTimeout(timers.auto);
      simUntil(g, el.dataset.stop);
      // (The menu lies over the final card's score.)
      if (g.final) S.menuOpen = false;
      save(); render(); autoAdvance();
      break;
    }
    case 'gtab': S.gameTab = el.dataset.tab; render(); break;
    case 'boxteam': S.boxTeam = Number(el.dataset.id); render(); break;
    default: break;
  }
}

function onInput(e) {
  const t = e.target;
  if (t.type === 'range' && t.id?.startsWith('snd-')) { soundInput(t); return; }
  if (t.id === 'k-word') { kitInput(t); return; }
  if (t.id === 'fa-amount') {
    const typed = t.value;
    S.faAmount = Math.round(Number(typed));
    render();
    // The page is new, and the box with it: what was typed goes back in as it was, with the caret
    // behind it (a number box takes no caret; writing its value puts it at the end).
    const el = document.getElementById('fa-amount');
    if (el) { el.value = ''; el.value = typed; }
  }
  if (t.id === 'd-search') searchBoard(t.value);
  if (t.id?.startsWith('cal-')) {
    const k = t.id.slice(4);
    S.cal[S.calShot][k] = Number(t.value);
    stage?.rig.setCalibration(S.cal);
    const o = document.getElementById(`calv-${k}`);
    if (o) o.textContent = `${S.cal[S.calShot][k]}${k === 'pitch' || k === 'fov' ? '°' : '×'}`;
    savePrefs();
  }
}
function onChange(e) {
  const t = e.target;
  // (A box in the sound panel ticked with the mouse gives the keys back to the game, as a slider does: the
  // next Space snaps, and does not take back what was just ticked. One ticked with the keys keeps them.)
  if (t.type === 'checkbox' && t.closest('.sndpop') && performance.now() < tapped.until) t.blur();
  if (t.id === 'k-color' || t.id === 'k-color2') { kitInput(t); return; }
  if (t.id === 'fa-release') { S.faRelease = Number(t.value); render(); }
  if (t.id === 'desk-team') deskTeam(Number(t.value));
  if (t.dataset?.desk) deskToggle(t.dataset.desk, Number(t.value), t.checked);
  if (t.id === 'rec-team') { S.recTeam = t.value === 'league' ? 'league' : Number(t.value); render(); }
  if (t.id === 'd-type') { S.draft.type = t.value; render(); }
  if (t.id === 'd-gen') { S.draft.gen = t.value; render(); }
  if (t.id === 'd-rate') { S.draft.rate = t.value; S.draft.spot = null; if (typeof S.draft.needs === 'string') S.draft.needs = false; render(); }
  // (A spot chosen on his card: he is picked out with it, and it holds until he is drafted. Online the
  // page is drawn again whenever somebody does something, and the choice was gone.)
  if (t.id === 'd-slot') { const id = Number(document.querySelector('#detail [data-act="draftsel"]').dataset.id); pickOut(id); S.draft.spot = { id, slot: t.value }; render(); }
  if (t.id === 'd-sort') { S.draft.sort = t.value; render(); }
  if (t.id === 'd-needs') { S.draft.needs = t.checked; render(); }
  if (t.id === 'd-qauto') { S.draft.queueAuto = t.checked; render(); if (t.checked) draftTick(); }
  if (t.name === 'teams' && t.form?.id === 'setup-form') {
    const n = Number(t.value), sel = document.getElementById('f-pick');
    for (const o of sel?.options ?? []) o.hidden = o.value !== '' && Number(o.value) >= n;
    if (sel && sel.value !== '' && Number(sel.value) >= n) sel.value = String(n - 1);
  }
  if (t.name === 'teams' || t.id === 'f-legend') roundsOnOffer();
  if (t.id === 'g-coach') { S.coach = t.checked; save(); render(); autoAdvance(); }
  if (t.id === 'cs-tempo') { setTempo(t.value); t.blur(); render(); }
  if (t.id === 'cs-form') { const v = t.value || null; if (S.game?.poss === userSide()) S.formPick = v; else S.frontPick = v; t.blur(); render(); }
  if (soundInput(t)) return;
  if (t.id === 'g-hl') { S.highlights = t.checked; savePrefs(); }
  if (t.id === 'g-wx') { S.weatherFx = t.checked; stage?.setWeatherFx(S.weatherFx); savePrefs(); }
  if (t.id === 'g-names') { S.names = t.checked; if (stage) stage.showNames = S.names; savePrefs(); }
  if (t.id === 'g-pips') { S.pips = t.checked; if (stage) stage.showPips = S.pips; savePrefs(); }
  if (t.id === 'g-keys') { S.keyStrip = t.checked; savePrefs(); }
  if (t.id === 'g-debug') setDebug(t.checked);
  // (Without a slot the file is let go again: choosing the same one twice is no change to the browser.)
  if (t.id === 'import-file' && t.files?.[0]) { const n = importSlot(); if (n) t.files[0].text().then((text) => importSave(text, n)); else t.value = ''; }
  if (t.dataset?.cut) {
    const id = Number(t.dataset.cut);
    S.offCuts ??= new Set();
    if (t.checked) S.offCuts.add(id); else S.offCuts.delete(id);
    render();
  }
}
// The slot an import goes into, or null (and the browser points at the list) while none is picked.
const importSlot = () => { const el = document.getElementById('i-slot'); return !el ? S.slot : el.reportValidity() ? Number(el.value) : null; };

function onSubmit(e) {
  if (e.target.id !== 'setup-form') return;
  e.preventDefault();
  const f = e.target;
  S.setup = {
    name: f.querySelector('#f-name').value.trim() || 'Pallet Starters',
    abbr: (f.querySelector('#f-abbr').value.trim() || 'PAL').toUpperCase().slice(0, 3),
    rounds: Number(f.querySelector('input[name="rounds"]:checked')?.value ?? 24),
    teams: Number(f.querySelector('input[name="teams"]:checked')?.value ?? 8),
    typeCap: f.querySelector('#f-typecap').checked,
    legendaries: f.querySelector('#f-legend').checked,
    clock: f.querySelector('#f-clock').checked,
    scheme: f.querySelector('input[name="scheme"]:checked')?.value ?? 'balanced',
    pick: f.querySelector('#f-pick')?.value ? Number(f.querySelector('#f-pick').value) : null,
  };
  if (S.setup.pick != null) S.setup.pick = Math.max(0, Math.min(S.setup.teams - 1, S.setup.pick));
  S.slot = Number(f.querySelector('#f-slot')?.value ?? S.slot); S.confirmDelete = null; S.menuPanel = null; S.menuNewSlot = null;
  S.league = LG.createLeague({ teamName: S.setup.name, abbr: S.setup.abbr, rounds: S.setup.rounds, legendaries: S.setup.legendaries,
    typeCap: S.setup.typeCap, scheme: S.setup.scheme, numTeams: S.setup.teams, userPick: S.setup.pick ?? null, seed: Math.floor(Math.random() * 2 ** 31), ...(S.setup.color ? { userColor: S.setup.color } : {}) });
  if (S.setup.kit) S.league.teams[0].kit = cleanKit(S.setup.kit, S.league.teams[0]);
  parkQuick();
  S.game = null; S.gameMeta = null; S.desk = null;
  S.draft = { search: '', type: '', rate: 'fit', sort: 'fit', sel: null, clock: 60, autoAll: false, needs: false, queueAuto: false };
  setScreen('draft');
}

// The draft lengths in the form for a new franchise. (One the pool cannot fill is not on offer: it
// was taken, and then came out four rounds shorter.)
function roundsOnOffer() {
  const f = document.getElementById('setup-form');
  if (!f) return;
  const [short, long] = f.querySelectorAll('[name="rounds"]');
  long.disabled = LG.maxRounds(Number(f.querySelector('[name="teams"]:checked')?.value ?? 8), f.querySelector('#f-legend').checked) < Number(long.value);
  // (Chosen, taken away by a look at a bigger league, and on offer again: it is chosen again.)
  if (long.disabled && long.checked) { short.checked = true; f.dataset.long = '1'; }
  else if (!long.disabled && f.dataset.long) { long.checked = true; delete f.dataset.long; }
}

// ---------- render ----------
let lastScreen = null;
// Was it reached with the keys? (Safari before 15.4 does not know the word and stops with an error: the page
// stayed empty there.)
const byKeys = (el) => { try { return el.matches(':focus-visible'); } catch { return false; } };
export function render() {
  applyGrowth(S.screen === 'game' && S.gameMeta?.quick ? {} : S.league?.growth ?? {});
  let body;
  const L = S.league;
  switch (S.screen) {
    case 'draft': body = L?.phase === 'draft' ? renderDraft() : renderHome(); break;
    case 'grades': body = L ? renderGrades() : renderHome(); break;
    case 'depth': body = L && L.phase !== 'draft' ? renderDepth() : renderHome(); break;
    case 'season': body = L && L.schedule.length ? renderSeason() : renderHome(); break;
    case 'result': body = L ? renderResult() : renderHome(); break;
    case 'offseason': body = L?.phase === 'offseason' ? renderOffseason() : renderHome(); break;
    case 'freeagency': body = L?.phase === 'freeagency' ? renderFreeAgency() : renderHome(); break;
    case 'records': body = L ? renderRecords() : renderHome(); break;
    case 'kit': body = renderKit(); break;
    case 'trades': body = L && L.schedule.length ? renderTrades() : renderHome(); break;
    case 'game': ensureStage(); body = renderGame(); break;
    case 'lobby': body = renderLobby(); break;
    default: body = renderHome();
  }
  const y = window.scrollY;
  const boardScroll = document.querySelector('.board .tablewrap')?.scrollTop, needScroll = document.querySelector('.needs')?.scrollLeft;
  const panelScroll = app.querySelector('.gpanel')?.scrollTop ?? 0;
  const focusId = document.activeElement?.id;
  // A button pressed with the keyboard or a pad (not the mouse) keeps the focus through the
  // re-render it caused, by what it does.
  const pressed = !focusId && document.activeElement?.dataset?.act && byKeys(document.activeElement) ? `button${Object.entries(document.activeElement.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('')}` : null;
  // A box being typed in keeps its text and caret through a re-render (an online pick, a ping).
  const typing = document.activeElement?.tagName === 'INPUT' && /^(text|search)$/.test(document.activeElement.type) ? document.activeElement : null;
  const caret = typing && { v: typing.value, a: typing.selectionStart, b: typing.selectionEnd };
  // The panel open on the home screen stays where it was scrolled to.
  const panelAt = { k: document.getElementById('mm')?.dataset.panel, y: document.querySelector('.mm-panel')?.scrollTop };
  // The franchise's colors theme every screen: the top bar's stripe, the panels' edge, the active tab.
  const team = user() ?? { color: S.setup.color || '#d81e2c', kit: S.setup.kit, name: S.setup.name, abbr: S.setup.abbr };
  const kit = kitOf(team), root = document.documentElement.style;
  root.setProperty('--me', kit.color); root.setProperty('--me2', kit.color2); root.setProperty('--me-ink', inkOn(kit.color));
  // A new screen slides in; a re-render of the same screen (a draft pick, a toggle) does not.
  const enter = S.screen !== lastScreen && S.screen !== 'game';
  lastScreen = S.screen;
  const menu = body.startsWith('<section class="mm'), field = S.screen === 'game' && !!stage;
  // (The 3D game fills the window: its own corner has the sound button and the way back.)
  app.innerHTML = (menu || field ? '' : renderTop()) + `<main class="scr-${menu ? 'home' : S.screen}${enter ? ' enter' : ''}">${body}</main>`;
  document.body.classList.toggle('g3d-on', field);
  document.body.classList.toggle('mm-on', menu);
  if (panelAt.y && document.getElementById('mm')?.dataset.panel === panelAt.k) document.querySelector('.mm-panel').scrollTop = panelAt.y;
  afterHomeRender();
  roundsOnOffer();
  // The screen may have put the focus where it belongs already (into a panel it just opened).
  const placed = document.activeElement && document.activeElement !== document.body;
  syncMusic();
  if (S.screen === 'game') mountStage();
  drawKitPreview();
  if (S.screen === 'draft') document.documentElement.style.setProperty('--top-h', `${document.querySelector('.top')?.offsetHeight ?? 0}px`);
  if (!enter && boardScroll) { const b = document.querySelector('.board .tablewrap'); if (b) b.scrollTop = boardScroll; }
  // (On a phone the open positions are one row to swipe: the one just tapped stays under the finger.)
  if (!enter && needScroll) { const b = document.querySelector('.needs'); if (b) b.scrollLeft = needScroll; }
  // A panel that slides in (the game menu, the box score) takes the focus, so Tab starts in it.
  // (One that was open already keeps its place.)
  if (panelScroll) { const same = app.querySelector('.gpanel:not(.fresh)'); if (same) same.scrollTop = panelScroll; }
  const panel = app.querySelector('.gpanel.fresh');
  if (panel) panel.focus({ preventScroll: true });
  else if (placed) { /* keep it */ }
  else if (focusId) {
    const el = document.getElementById(focusId);
    el?.focus({ preventScroll: true });
    if (el && caret) { el.value = caret.v; try { el.setSelectionRange(caret.a, caret.b); } catch { /* not a text box */ } }
  } else if (pressed) {
    // (The one on the screen: a draft's open spots are on the page twice, as a team sheet and as a row
    // for a narrow screen, and the first of the two is not always the one shown.)
    [...app.querySelectorAll(pressed)].find((b) => b.getClientRects().length)?.focus({ preventScroll: true });
  }
  // On a narrow screen the navigation scrolls in one row: keep the open screen's tab in view.
  const tab = document.querySelector('.top .nav.on'), row = tab?.parentElement;
  if (row && row.scrollWidth > row.clientWidth) {
    const t = tab.getBoundingClientRect(), r = row.getBoundingClientRect();
    // (With the end of the tab before it: right at the edge it hid that there is a way back.)
    if (t.left < r.left || t.right > r.right) row.scrollLeft += t.left - r.left - 44;
    // (And it fades out on that side as it does on the other, once there is something there.)
    (row.onscroll = () => row.classList.toggle('back', row.scrollLeft > 8))();
  }
  window.scrollTo(0, y);
  trackPlace();
}

function start(data) {
  // Developer only: #animlab opens the animation lab instead of the game.
  try { if (/[?&#]animlab\b/.test(location.search + location.hash)) { startLab(document.body); return; } } catch { /* no location */ }
  loadPrefs();
  migrateStorage();
  initAudio();
  applySound();
  try { if (/[?&#]debug\b/.test(location.search + location.hash)) S.debug = true; } catch { /* no location */ }
  // Streamer mode: ?watch in the address opens straight into a game the AI plays on both sides,
  // and each final rolls into the next game. Your saved league and mode are left as they were.
  try { if (/[?&#]watch\b/.test(location.search + location.hash)) S.streamer = true; } catch { /* no location */ }
  readShareFromUrl();
  const snap = data?.state;
  if (snap?.league || snap?.game) {
    S.league = LG.migrateLeague(snap.league); S.game = LG.replaceRetiredInGame(snap.game, S.league); S.gameMeta = snap.gameMeta; S.screen = snap.screen ?? 'home';
  }
  document.addEventListener('toggle', (e) => {
    if (e.target.classList?.contains('presnap')) S.presnapClosed = !e.target.open;
    else if (e.target.dataset?.fold) S.folds[e.target.dataset.fold] = e.target.open;
  }, true);
  window.addEventListener('click', oneTap, true);
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('scroll', (e) => { if (S.screen === 'draft' && e.target.matches?.('.board .tablewrap')) growBoard(e.target); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (S.screen === 'game' && stage) fitStage(); });
  document.addEventListener('submit', onSubmit);
  window.addEventListener('keydown', (e) => {
    // U mutes and unmutes the game on any screen, but where somebody is writing.
    if (e.code === 'KeyU' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input:not([type=range], [type=checkbox], [type=radio]), select, textarea')) { e.preventDefault(); toggleMute(); return; }
    // Escape closes the sound panel first, and does nothing else then.
    if (e.code === 'Escape' && S.soundOpen && !S.helpOpen) { e.preventDefault(); S.soundOpen = false; render(); return; }
    if (homeKey(e)) return;
    onKey(e, true);
  });
  window.addEventListener('keyup', (e) => onKey(e, false));
  window.addEventListener('blur', () => clearInput(true));
  initPads();
  initHome();
  if (S.shareIn) S.screen = 'home';
  if (S.streamer && !S.shareIn) { quickGame({ spectate: true }); return; }
  if (!S.game) findQuick();
  window.addEventListener('pagehide', keepQuick);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { keepQuick(); pauseAway(); } });
  joinFromHash();
  render();
  initBack();
  if (S.screen === 'draft') draftTick();
  if (S.screen === 'game') autoAdvance();
  window.claude?.hot?.snapshot?.(() => ({ state: { league: S.league, game: S.game, gameMeta: S.gameMeta, screen: S.screen } }));
}

function setupFromForm() {
  const f = document.getElementById('setup-form');
  if (!f) return { name: S.setup.name, abbr: S.setup.abbr, rounds: S.setup.rounds, legendaries: S.setup.legendaries, typeCap: S.setup.typeCap, clock: S.setup.clock, scheme: S.setup.scheme };
  return {
    name: f.querySelector('#f-name')?.value.trim() || 'Pallet Starters',
    abbr: (f.querySelector('#f-abbr')?.value.trim() || 'PAL').toUpperCase().slice(0, 3),
    rounds: Number(f.querySelector('input[name="rounds"]:checked')?.value ?? 24),
    legendaries: !!f.querySelector('#f-legend')?.checked,
    typeCap: !!f.querySelector('#f-typecap')?.checked,
    clock: !!f.querySelector('#f-clock')?.checked,
    scheme: f.querySelector('input[name="scheme"]:checked')?.value ?? 'balanced',
    pick: f.querySelector('#f-pick')?.value ? Number(f.querySelector('#f-pick').value) : null,
  };
  if (S.setup.pick != null) S.setup.pick = Math.max(0, Math.min(S.setup.teams - 1, S.setup.pick));
}
bindUI({
  render, setScreen, park: parkQuick,
  // A league game against the AI: played here like an offline game; its final goes to the server.
  startLocal(msg, saved) {
    startGame(saved || msg.g, { online: true, local: true, league: true, quick: true, key: msg.key, playoff: !!msg.meta?.playoff, userTeamId: msg.team });
  },
  tradeResult(msg) {
    const D = S.desk || {};
    S.desk = msg.ok ? { team: D.team, send: [], get: [], sendPicks: [], getPicks: [], msg: msg.text, ok: true, entry: msg.entry, counter: null } : { ...D, msg: msg.text, ok: false };
    render();
    if (msg.ok && S.screen === 'trades') window.scrollTo(0, 0);
  },
});
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
