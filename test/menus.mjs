// The home screen and the way round the pages in a real browser, the way a player without a mouse
// gets about:
//   - Enter on a menu item opens its panel and puts you in it: the name box of New franchise with
//     its text selected, the first tile of Quick play; the item stays lit while Tab goes through
//     the panel, and Escape hands you back to it
//   - U mutes there without emptying the form
//   - Enter twice on Quick play is a game
//   - the browser's Back closes an open panel, goes back a page, opens the menu of a running game,
//     and only then leaves the field; the game is still there after that and after a reload
//   - a snap waits while somebody is still in his Poké Ball
//   - Escape right after a play (nothing left to pause) opens the game menu, and closes it
//   - the hint on what a down is about names the yellow line, and the end zone when it is that near
//   - T on the call sheet asks before it spends a timeout: a slip of the key costs nothing
//   - Escape and a click on the field close the sound panel; U mutes, whatever was last used in it, but
//     not in the middle of a name
//   - a box in it keeps the keys only when it was ticked with them
//   - the game menu shows the controls, the sound and the way out without scrolling, and a double click opens
//     it once
//   - practice begun from the opening card of a game keeps nobody in his Poké Ball
//   - a gamepad's A opens the lit item and B closes the panel again
//   - with every save slot taken, a new franchise starts only in the slot you pick for it
//   - no errors in the page
// Usage: node test/menus.mjs [page.html]  (the built page by default)
// Needs Playwright with Chromium, like test/browser.mjs.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PW = process.env.PLAYWRIGHT ?? '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(pathToFileURL(PW).href);
const page0 = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist/index.html', import.meta.url)));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
// A gamepad the test holds: the page reads it through navigator.getGamepads().
await ctx.addInitScript(() => {
  const pad = { index: 0, id: 'Test pad (STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  window.__fake = { pad, on: false };
  navigator.getGamepads = () => (window.__fake.on ? [pad] : []);
});
const page = await ctx.newPage();
const errors = [];
let failed = 0;
page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/models3d|Failed to load resource|ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(`console ${m.text()}`); });

const check = (ok, what, saw = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `  (saw ${JSON.stringify(saw)})`}`); };
const now = () => page.evaluate(() => {
  const S = window.__pb.S, a = document.activeElement;
  return { screen: S.screen, panel: S.menuPanel, menu: !!S.menuOpen, lit: document.querySelector('.mm-item.sel')?.dataset.sel, focus: a?.id || a?.dataset?.sel || a?.dataset?.act || a?.tagName, inPanel: !!a?.closest?.('.mm-panel') };
});
const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 30000 }).then(() => true, () => false);
const light = async (k) => { for (let i = 0; i < 6 && (await now()).lit !== k; i++) await page.keyboard.press('ArrowDown'); };
const home = async () => { await page.goto(pathToFileURL(page0).href); await page.waitForSelector('.mm-item'); };

// ---------- keys ----------
await home();
// (A button pressed with the mouse lets go of the keys: Enter brought the sound back and opened nothing.)
await page.click('.mm-mute');
await page.keyboard.press('Enter');
await until(() => window.__pb.S.menuPanel || window.__pb.S.sound);
let s = { ...await now(), sound: await page.evaluate(() => window.__pb.S.sound) };
check(s.panel && s.panel === s.lit && !s.sound, 'after a click on the sound button Enter opens the lit item, and the game stays muted', s);
await page.keyboard.press('KeyU');
await page.keyboard.press('Escape');
await until(() => !window.__pb.S.menuPanel);
await light('new');
await page.keyboard.press('Enter');
await until(() => window.__pb.S.menuPanel === 'new');
s = await now();
check(s.panel === 'new' && s.focus === 'f-name', 'Enter on New franchise opens it with the cursor in the name box', s);
await page.keyboard.type('Zulu');
check(await page.inputValue('#f-name') === 'Zulu' && await page.evaluate(() => window.__pb.S.sound !== false), 'typing replaces the suggested name, and a U in it mutes nothing', await page.inputValue('#f-name'));
await page.keyboard.press('Tab');
s = await now();
check(s.inPanel && s.lit === 'new' && s.panel === 'new', 'Tab moves on inside the panel and its menu item stays lit', s);
await page.locator('label:has(input[name="teams"][value="12"])').click();
await page.keyboard.press('KeyU');
const form = await page.evaluate(() => ({ name: document.getElementById('f-name').value, teams: document.querySelector('input[name="teams"]:checked').value, sound: window.__pb.S.sound, says: document.querySelector('.mm-mute').textContent }));
await page.keyboard.press('KeyU');
check(form.name === 'Zulu' && form.teams === '12' && !form.sound && form.says === 'Muted', 'U mutes and says so, and the form keeps what is in it', form);
await page.keyboard.press('Escape');
await until(() => !window.__pb.S.menuPanel);
s = await now();
check(!s.panel && s.focus === 'new', 'Escape closes the panel and hands back the menu item', s);

// ---------- Back ----------
await page.keyboard.press('Enter');
await until(() => window.__pb.S.menuPanel === 'new');
await page.goBack();
check(await until(() => window.__pb.S.screen === 'home' && !window.__pb.S.menuPanel), 'Back closes an open panel', await now());
await light('quick');
await page.keyboard.press('Enter');
await until(() => window.__pb.S.menuPanel === 'quick');
s = await now();
check(s.inPanel && s.focus === 'quick', 'Enter on Quick play puts you on Play now', s);
await page.keyboard.press('Enter');
check(await until(() => window.__pb.S.screen === 'game' && window.__pb.S.game), 'and Enter again kicks off', await now());
await page.waitForTimeout(1200);
await page.goBack();
check(await until(() => window.__pb.S.screen === 'game' && window.__pb.S.menuOpen), 'Back in a running game opens its menu', await now());
await page.goBack();
check(await until(() => window.__pb.S.screen === 'home' && window.__pb.S.game && !window.__pb.S.game.final), 'Back again leaves the field and keeps the game', await now());
await page.reload();
await page.waitForSelector('.mm-item');
if (!(await now()).panel) { await light('quick'); await page.keyboard.press('Enter'); }
check(await until(() => document.querySelector('.qp-resume')), 'the quick game is still there after a reload', await now());
// (On first and ten, for the check after the next: once he is back in, the computer lines up its kickoff.)
await page.evaluate(() => { const { S } = window.__pb; S.helpOpen = false; S.seenHelp = true; Object.assign(S.game, { phase: 'play', poss: 0, down: 1, toGo: 10, spot: 40 }); });
await page.keyboard.press('Enter');
check(await until(() => window.__pb.S.screen === 'game' && window.__pb.S.game), 'and Enter goes back into it', await now());

// ---------- Escape after a play ----------
// (While the result card is up there is no play left to pause: it opens the game menu, and closes it.)
await until(() => window.__pb.stage && window.__pb.stage.compiled !== false && window.__pb.L3.flow === 'PLAY_SELECTION');
// (On the way there: on a slow phone the models take their time, and whoever is still in his ball is not set.
// The snap asked for meanwhile waits for him, longer than the teams ever take to line up in a hurry.)
await page.evaluate(() => { const pb = window.__pb; pb.stage.hatching = () => true; pb.doCall('qb_sneak'); });
await until(() => window.__pb.L3.lp?.phase === 'pre');
await page.evaluate(() => { window.__pb.L3.linedAt = performance.now() + 30000; }); // (eight seconds is the most it waits)
await page.keyboard.press('Space');
await until(() => { const l = window.__pb.L3.lp; return l?.phase !== 'pre' || l.setT - (l.hurry ?? l.setT) > 3; });
const held = await page.evaluate(() => { const l = window.__pb.L3.lp; return { phase: l?.phase, set: l?.set, says: document.querySelector('.ls-snap')?.textContent }; });
await page.evaluate(() => { delete window.__pb.stage.hatching; window.__pb.L3.linedAt = 0; });
const went = await until(() => window.__pb.L3.lp && window.__pb.L3.lp.phase !== 'pre');
check(held.phase === 'pre' && !held.set && /Hurry/.test(held.says) && went, 'a snap waits while somebody is still in his Poké Ball, and goes when he is out', { held, went });
await until(() => { const l = window.__pb.L3.lp; if (l?.phase === 'pre' && l.set) window.__pb.doSnap(); return l?.phase === 'dead' && !!window.__pb.L3.committed; });
// (A gain worth a highlight: that one must not shut the menu under the player's hand.)
await page.evaluate(() => { window.__pb.L3.committed.yards = 25; });
await page.keyboard.press('Escape');
const over = await now();
await until(() => !window.__pb.L3.lp);
await page.waitForTimeout(300);
const later = await page.evaluate(() => ({ menu: !!window.__pb.S.menuOpen, replay: !!window.__pb.L3.replay }));
await page.keyboard.press('Escape');
check(over.menu && later.menu && !later.replay && !(await now()).menu, 'Escape right after a play opens the game menu, which stays until Escape closes it', { over, later });

// ---------- what a new player is told near the goal line ----------
// (With the end zone nearer than ten yards there is no yellow line on the field to talk about.)
await until(() => window.__pb.L3.flow === 'PLAY_SELECTION' && !window.__pb.L3.lp);
const told = async (spot, toGo) => {
  await page.evaluate(([s, t]) => { const pb = window.__pb; pb.S.lessons = {}; pb.L3.tips = {}; Object.assign(pb.S.game, { phase: 'play', poss: 1, down: 1, spot: s, toGo: t }); }, [spot, toGo]);
  await page.waitForTimeout(500);
  return page.evaluate(() => document.querySelector('.kline.rule')?.textContent ?? '');
};
const far = await told(60, 10), near = await told(97, 3);
check(/yellow line/.test(far) && /end zone/.test(near) && !/yellow/.test(near), 'the hint on defense speaks of the yellow line, and at the goal of the end zone', { far, near });

// ---------- a slip of the T key ----------
const pressT = async () => { await page.keyboard.press('KeyT'); return page.evaluate(() => ({ left: window.__pb.S.game.timeouts[0], said: document.querySelector('#hud-flash.on')?.textContent ?? '' })); };
await page.evaluate(() => { window.__pb.S.game.timeouts = [3, 3]; });
const slip = await pressT(), meant = await pressT();
check(slip.left === 3 && /T again/.test(slip.said) && meant.left === 2, 'T asks before it spends a timeout, and T again spends it', { slip, meant });

// ---------- the sound panel ----------
const sound = () => page.evaluate(() => ({ open: !!document.querySelector('.sndpop'), paused: !!window.__pb.L3.paused, menu: !!window.__pb.S.menuOpen, keys: document.activeElement?.id || document.activeElement?.tagName }));
await page.click('#sndbtn');
const shown = await sound();
await page.keyboard.press('Escape');
const escaped = await sound();
await page.click('#sndbtn');
await page.mouse.click(200, 330);
const clicked = await sound();
check(shown.open && !escaped.open && !escaped.paused && !escaped.menu && !clicked.open && escaped.keys === 'BODY', 'Escape closes the sound panel and nothing else, and so does a click on the field; the keys are the game\'s again', { shown, escaped, clicked });
// (A click on a box beside it ticks that box as well: the page is not drawn anew under the click.)
await page.click('#sndbtn');
await page.evaluate(() => { const b = Object.assign(document.createElement('input'), { type: 'checkbox', id: 'probe' }); b.style.cssText = 'position:fixed;left:200px;top:330px;width:24px;height:24px;z-index:99'; document.querySelector('.game').append(b); });
await page.click('#probe');
const box = await page.evaluate(() => { const b = document.getElementById('probe'), r = { open: !!document.querySelector('.sndpop'), ticked: !!b?.checked }; b?.remove(); return r; });
check(!box.open && box.ticked, 'a box ticked beside the open sound panel is ticked, and the panel closes', box);
await page.click('#sndbtn');
const mutes = [];
for (const act of [() => page.locator('#snd-master').click(), () => page.locator('.sndpop label:has(#snd-captions)').click()]) {
  await act(); await page.waitForTimeout(400);
  const was = await page.evaluate(() => window.__pb.S.sound);
  for (let i = 0; i < 2; i++) { await page.keyboard.press('KeyU'); mutes.push(await page.evaluate((w) => window.__pb.S.sound !== w, was)); }
}
await page.locator('.sndpop label:has(#snd-captions)').click();
check(mutes.join() === 'true,false,true,false', 'U mutes and brings the sound back after a slider and after a box in the panel', mutes);
// (Space after the mouse is the game's, after the keys the box's, and with the card of the controls up that card's.)
const caps = async (key) => { await page.keyboard.press(key); return page.evaluate(() => ({ on: window.__pb.S.captions !== false, help: !!window.__pb.S.helpOpen })); };
const byMouse = [await page.evaluate(() => window.__pb.S.captions !== false), (await caps('Space')).on];
await page.focus('#snd-captions');
const byKey = await caps('Space'), card = await caps('Slash'), gone = await caps('Space');
check(byMouse[0] === byMouse[1] && byKey.on !== byMouse[0] && card.help && !gone.help && gone.on === byKey.on, 'a box keeps the keys only when it was ticked with them, and not behind the card with the controls', { byMouse, byKey, card, gone });
await page.keyboard.press('KeyM');
const menu = await sound();
await page.keyboard.press('Escape');
const back = await sound();
check(menu.menu && !menu.open && !back.menu && !back.open, 'the menu takes its place, and one Escape is out of it', { menu, back });

// ---------- the game menu ----------
// (What it is opened for in the middle of a game is all in view: a few rows more and the way out was
// under the edge again. A menu opened anew starts on its first page.)
const seen = () => page.evaluate(() => { const p = document.getElementById('gpanel'), end = p?.getBoundingClientRect().bottom; return Object.fromEntries([['help', '[data-act="help"]'], ['sound', '#g-sound'], ['leave', '[data-act="home"]'], ['level', '[data-act="difficulty"]'], ['camera', '[data-act="cam"]']].map(([k, s]) => [k, (p?.querySelector(s)?.getBoundingClientRect().bottom ?? 1e9) <= end])); });
// ('Back to the game' comes up right where 'Menu' was pressed.)
await page.locator('.menubtn').dblclick();
check((await now()).menu, 'a double click on Menu opens it once', await now());
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.keyboard.press('KeyM');
const first = await seen();
await page.click('[data-page="settings"]');
const second = await seen();
await page.locator('#gpanel label:has(#g-hl)').click();
await page.keyboard.press('Escape');
check(!(await now()).menu, 'Escape closes the menu right after a box in it was ticked');
await page.keyboard.press('KeyM');
await page.locator('[data-page="settings"]').click();
await page.locator('#gpanel label:has(#g-hl)').click();
await page.keyboard.press('KeyM'); await page.keyboard.press('KeyM');
const again = await seen();
await page.keyboard.press('Escape');
check(first.help && first.sound && first.leave && !first.level && second.level && second.camera && again.leave, 'the menu opens with the controls, the sound and the way out in view, and the settings are one page further', { first, second, again });

// ---------- a gamepad ----------
await ctx.clearCookies();
await page.evaluate(() => sessionStorage.clear());
await home();
await page.evaluate(() => { window.__pb.S.game = null; window.__pb.S.gameMeta = null; window.__fake.on = true; window.dispatchEvent(new Event('gamepadconnected')); });
const frames = async (n) => { const f = await page.evaluate(() => window.__pbPad?.frames ?? 0); await until((k) => (window.__pbPad?.frames ?? 0) >= k, f + n); };
const press = async (i) => {
  const set = (v) => page.evaluate(([b, on]) => { window.__fake.pad.buttons[b] = { pressed: on, value: on ? 1 : 0 }; }, [i, v]);
  await set(true); await frames(3); await set(false); await frames(3);
};
await frames(3);
const lit = (await now()).lit;
await press(0);
s = await now();
check(s.panel === lit, 'A on the pad opens the lit item', s);
await press(1);
s = await now();
check(!s.panel, 'B closes it again', s);

// ---------- practice from the opening card ----------
// (Everyone waits in his Poké Ball for the end of that card. Practice has none, and they waited for nothing.)
await page.evaluate(() => { window.__fake.on = false; });
await page.click('.mm-item[data-panel="quick"]');
await page.click('[data-act="quick"]');
await until(() => window.__pb.stage?.sealed && document.body.classList.contains('pb-card'));
await page.goBack();
await page.click('#gpanel [data-act="tutorial"]');
await until(() => window.__pb.S.gameMeta?.tutorial);
check(!await page.evaluate(() => window.__pb.stage.sealed), 'practice begun from the opening card of a game keeps nobody in his Poké Ball');
await home();

// ---------- a full set of save slots ----------
// (A new franchise must never take the place of an old one that nobody picked.)
const start = '#setup-form button[type="submit"]';
await page.click('.mm-item[data-panel="new"]');
await page.click(start);
await until(() => window.__pb.S.screen === 'draft' && localStorage.getItem('pokeball.league.1'));
await page.evaluate(() => { for (const n of [2, 3]) localStorage.setItem(`pokeball.league.${n}`, localStorage.getItem('pokeball.league.1')); });
await home();
await page.click('.mm-item[data-panel="new"]');
await page.click(start);
const asked = await page.evaluate(() => ({ screen: window.__pb.S.screen, picked: document.getElementById('f-slot').validity.valid }));
await page.selectOption('#f-slot', '2');
await page.click(start);
await until(() => window.__pb.S.screen === 'draft');
const slot = await page.evaluate(() => window.__pb.S.slot);
check(asked.screen === 'home' && !asked.picked && slot === 2, 'with every slot taken, a new franchise starts only in the one you pick', { asked, slot });

check(!errors.length, 'no errors in the page', errors.slice(0, 5));
await browser.close();
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
