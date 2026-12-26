// Looking at a Pokémon from every side (src/viewer3d.js) in a real browser:
//   - his picture in the draft opens it with the keyboard, the panel takes the focus, and the draft
//     behind waits
//   - he comes out of his ball with his size and the yardstick beside him
//   - arrows and a drag turn him, never to under the turf; the wheel, + and - come closer; a double
//     click puts everything back
//   - a move is played over real ground, once more on its button and he stands again
//   - a gamepad's stick turns him, its A plays a move and its B closes the panel
//   - Escape, the button, a click beside the panel and the browser's Back all close it: the page is
//     where it was, the focus is back on his picture, the draft goes on and the stage has stopped
//   - what was loaded for it is let go of again, all but the last few
//   - the lens keeps still while he beats his wings
//   - leaving the page closes it too, and the home screen has its stage back with everybody on it
//   - on a phone: one finger turns, two come closer, two taps reset, the page behind keeps still, and
//     everything to press is big enough
//   - all of it without what Safari 15.0 to 15.3 does not have yet
//   - with reduced motion nothing moves by itself; without 3D the button is not there
//   - no errors in the page
// Usage: node test/viewer.mjs [page.html]  (the built page by default; the models beside it)
// Needs Playwright with Chromium, like test/browser.mjs.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PW = process.env.PLAYWRIGHT ?? '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(pathToFileURL(PW).href);
const page0 = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist/index.html', import.meta.url)));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let failed = 0;
const check = (ok, what, saw = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `  (saw ${JSON.stringify(saw)})`}`); };

// A gamepad the test holds, like the one in menus.mjs.
const pads = () => {
  const pad = { index: 0, id: 'Test pad (STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  window.__fake = { pad, on: false };
  navigator.getGamepads = () => (window.__fake.on ? [pad] : []);
};

// A page of its own for each kind of player, in the draft of a new franchise.
async function draft(options, init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, ...options });
  // (The page fills in what it needs of these itself, film.js. A list of numbers of a fixed kind was asked for
  // its last one with at(-1), and on those phones every Pokémon was left without his model. Nor do they know
  // :focus-visible: asked for it they stop with an error, and the page stayed empty.)
  await ctx.addInitScript(() => {
    for (const list of [Array, Object.getPrototypeOf(Int8Array)]) delete list.prototype.at;
    delete window.structuredClone;
    const { matches } = Element.prototype;
    if (navigator.maxTouchPoints) Element.prototype.matches = function (s) { return matches.call(this, s.replace(':focus-visible', ':unknown')); };
  });
  await ctx.addInitScript(init ?? pads);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console ${m.text()}`); });
  await page.goto(pathToFileURL(page0).href);
  await page.waitForSelector('.mm-item');
  await page.evaluate(() => { document.querySelector('.mm-item[data-panel="new"]').click(); document.getElementById('setup-form').requestSubmit(); });
  await page.waitForFunction(() => { const { S } = window.__pb; return S.screen === 'draft' && S.league.teams[S.league.picks[S.league.pickIndex].team].user; }, null, { timeout: 60000 });
  await page.waitForTimeout(300);
  return page;
}
const his = '[data-act="view3d"]';
const until = (page, f, arg) => page.waitForFunction(f, arg, { timeout: 30000 }).then(() => true, () => false);
const here = (page) => until(page, () => document.querySelector('.vw-pic.here'));
const shut = (page) => until(page, () => !window.__pbView());
// What the panel wants of the lens, and what is behind it.
const now = (page) => page.evaluate(() => {
  const V = window.__pbView(), { S } = window.__pb, a = document.activeElement, M = window.__pbMenu;
  return {
    open: !!V, on: `${S.screen} ${S.league.pickIndex} ${S.draft.clock}`, scroll: Math.round(window.scrollY), still: document.getElementById('app').inert, running: M?.running ?? false,
    focus: a?.closest('.vw') ? 'panel' : a?.dataset.act ?? a?.tagName, move: document.querySelector('.vw-moves .on')?.dataset.vw,
    turn: V?.want?.turn, tilt: V?.want?.tilt, zoom: V?.want?.zoom, run: V?.run, eye: V?.stage?.camera.position.y,
  };
});

// ---------- keyboard and mouse ----------
let page = await draft();
await page.evaluate((k) => document.querySelector(k).scrollIntoView({ block: 'center' }), his);
const name = await page.evaluate((k) => document.querySelector(k).getAttribute('aria-label'), his);
await page.focus(his);
const before = await now(page);
await page.keyboard.press('Enter');
check(await until(page, () => window.__pbView()), 'Enter on his picture opens the viewer', name);
let s = await now(page);
check(/ in 3D$/.test(name) && s.focus === 'panel' && s.still, 'the picture says so, and the panel has the focus with the page behind it at rest', { name, s });
check(await here(page), 'he comes out of his ball', await page.textContent('.vw-pic'));
const size = await page.evaluate(() => ({ text: document.querySelector('.vw-size').textContent, tag: document.querySelector('.vw-h').textContent, pole: document.querySelector('.vw-rule path').getAttribute('d') }));
check(/, \d\.\d yards tall$/.test(size.text) && size.tag === `${/[\d.]+ yard/.exec(size.text)?.[0].slice(0, 3)} yd` && size.pole, 'with his size, and the yardstick says the same', size);

s = await now(page);
await page.keyboard.down('ArrowRight'); await page.waitForTimeout(400); await page.keyboard.up('ArrowRight');
let t = await now(page);
check(t.turn < s.turn - 0.2, 'an arrow key turns him for as long as it is held', [s.turn, t.turn]);
const box = await page.locator('.vw-pic').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
const drag = async (dx, dy) => { await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + dx / 2, cy + dy / 2); await page.mouse.move(cx + dx, cy + dy); await page.waitForTimeout(120); await page.mouse.up(); };
await drag(-200, 0);
s = await now(page);
check(s.turn > t.turn + 1, 'a drag to the left turns him the other way', [t.turn, s.turn]);
await drag(0, -300);
await page.waitForTimeout(700);
t = await now(page);
check(t.tilt < s.tilt && t.eye > 0.1, 'however far it is dragged, the lens stays above the turf', t);
await page.mouse.wheel(0, -400);
s = await now(page);
await page.keyboard.press('-');
let u = await now(page);
check(s.zoom > t.zoom && u.zoom < s.zoom, 'the wheel comes closer and - goes back', [t.zoom, s.zoom, u.zoom]);
await page.waitForTimeout(400);
await page.mouse.dblclick(cx, cy);
s = await now(page);
check(s.zoom === 1 && s.turn > -0.5 && s.turn < 0, 'a double click puts everything back', s);

await page.focus('[data-vw="run"]');
await page.keyboard.press('Enter');
s = await now(page);
await page.waitForTimeout(900);
t = await now(page);
check(t.move === 'run' && t.run > s.run + 1, 'Enter on Run and he runs, over real ground', [s.run, t.run]);
await page.keyboard.press('Enter');
await page.waitForTimeout(900);
s = await now(page);
await page.waitForTimeout(300);
t = await now(page);
check(!t.move && t.run - s.run < 0.1, 'once more and he stands', [s.run, t.run]);

await page.waitForTimeout(1100);
t = await now(page);
check(t.on === before.on, 'the draft has waited all the while', [before.on, t.on]);
await page.keyboard.press('Escape');
s = await now(page);
check(!s.open && !s.still && s.focus === 'view3d' && s.scroll === before.scroll && !s.running, 'Escape closes it: the page where it was, his picture in focus, the stage at rest', s);
check(await until(page, (was) => { const { S } = window.__pb; return `${S.screen} ${S.league.pickIndex} ${S.draft.clock}` !== was; }, before.on), 'and the draft goes on', before.on);

// Any Pokémon by the same button, as the picks go by: and each of the other ways out.
const open = (id) => page.evaluate(([k, n]) => { const b = document.querySelector(k); if (n) b.dataset.id = n; b.focus(); b.click(); }, [his, id]);
const held = () => page.evaluate(() => window.__pbMenu.renderer.info.memory.geometries);
await open(3); await here(page);
const one = await held();
await page.click('[data-vw="close"]');
check(!(await now(page)).open, 'the button closes it', await now(page));
for (const id of [68, 94, 143, 149, 212, 248, 376, 445]) { await open(id); await here(page); await page.keyboard.press('Escape'); }
await open(3); await here(page);
check(await held() < one + 60, 'eight more looked at, and the picture card holds no more than before', [one, await held()]);
await page.mouse.click(4, 400);
check(!(await now(page)).open, 'a click beside the panel closes it', await now(page));
// (Two seconds of his run, gone through at once: how far the lens goes to and fro in one, as a share of how far off it is.)
await open(18); await here(page);
const swing = await page.evaluate(() => {
  const V = window.__pbView(), go = V.step.bind(V), far = []; V.step = () => {}; V.play('run');
  for (let i = 0; i < 300; i++) { go(1 / 60, 1 / 60); if (i >= 180) far.push(V.far); }
  return far.reduce((n, d, i) => n + (i ? Math.abs(d - far[i - 1]) : 0), 0) / far[0] / 2;
});
check(swing < 0.2, 'the lens does not come and go with the beat of his wings', swing);
await page.keyboard.press('Escape');
await open(); await until(page, () => window.__pbView()?.stage);
await page.goBack();
check(await shut(page) && (await now(page)).on.startsWith('draft'), 'Back closes it, and the page is still the draft', await now(page));
// Closed and opened again before anybody can have arrived.
await open(6); await page.keyboard.press('Escape'); await open(9); await page.keyboard.press('Escape'); await open(9);
check(await here(page) && await page.evaluate(() => document.querySelectorAll('.vw').length === 1 && window.__pbView().id === 9), 'opened and closed in a hurry, there is one panel with the right one in it', await page.textContent('.vw-who'));
// The pad: what he does, from where he is seen, and out again.
await page.evaluate(() => { window.__fake.on = true; window.dispatchEvent(new Event('gamepadconnected')); });
const frames = async (n) => { const f = await page.evaluate(() => window.__pbPad.frames); await until(page, (k) => window.__pbPad.frames >= k, f + n); };
const press = async (i) => { for (const v of [1, 0]) { await page.evaluate(([b, on]) => { window.__fake.pad.buttons[b] = { pressed: !!on, value: on }; }, [i, v]); await frames(3); } };
await press(15); await press(15);
s = await now(page);
await press(0);
await page.evaluate(() => { window.__fake.pad.axes[2] = 1; }); await page.waitForTimeout(500); await page.evaluate(() => { window.__fake.pad.axes[2] = 0; });
t = await now(page);
check(t.move === 'stance' && t.turn < s.turn - 0.4, 'on a gamepad A plays the move that is lit, and the right stick turns him', [s, t]);
await press(1);
check(await shut(page), 'and B closes it');
await page.evaluate(() => { window.__fake.on = false; });
// Off the page with it open.
await open(9); await here(page);
await page.evaluate(() => document.querySelector('.brand').click());
check(await until(page, () => window.__pb.S.screen === 'home' && !window.__pbView() && window.__pbMenu.running && !!document.querySelector('.mm-scene canvas')), 'leaving the page closes it, and the home screen has its stage back', await now(page));
check(await page.evaluate(() => window.__pbMenu.actors.every((a) => a.root.visible) && window.__pbMenu.stadium.posts.every((P) => P.parts.every((m) => m.visible)) && !document.getElementById('app').inert), 'with everybody and the goalposts on it');
await page.close();

// ---------- a phone ----------
page = await draft({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await page.evaluate(() => document.querySelector('[data-act="draftinfo"]')?.click());
await page.waitForTimeout(400);
await page.evaluate((k) => document.querySelector(k).scrollIntoView({ block: 'center' }), his);
await page.waitForTimeout(600);
const top = await page.evaluate(() => window.scrollY);
await page.tap(his);
check(await here(page), 'on a phone a tap on the picture opens it', await now(page));
const small = await page.evaluate(() => [...document.querySelectorAll('.vw button')].map((b) => { const r = b.getBoundingClientRect(); return [b.textContent.trim(), Math.round(r.width), Math.round(r.height), r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth]; }).filter(([, w, h, seen]) => w < 44 || h < 44 || !seen));
check(!small.length, 'every button is on the screen and big enough for a thumb', small);
const cdp = await page.context().newCDPSession(page);
const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
s = await now(page);
await touch('touchStart', [200, 300]); for (let i = 1; i <= 6; i++) await touch('touchMove', [200 + i * 15, 300 + i * 12]); await touch('touchEnd');
t = await now(page);
check(t.turn < s.turn - 0.3 && t.tilt > s.tilt, 'one finger turns him', [s, t]);
await touch('touchStart', [180, 300], [210, 300]); for (let i = 1; i <= 6; i++) await touch('touchMove', [180 - i * 10, 300], [210 + i * 10, 300]); await touch('touchEnd');
u = await now(page);
check(u.zoom > 1.8, 'two come closer', u);
await page.waitForTimeout(400);
for (let i = 0; i < 2; i++) { await touch('touchStart', [200, 300]); await touch('touchEnd'); await page.waitForTimeout(60); }
s = await now(page);
check(s.zoom === 1, 'and two taps put everything back', s);
check(await page.evaluate(() => window.scrollY) === top, 'the page behind has not moved', [top, await page.evaluate(() => window.scrollY)]);
await page.tap('[data-vw="close"]');
check(!(await now(page)).open, 'and its button closes it', await now(page));
await page.close();

// ---------- reduced motion, and no 3D ----------
page = await draft({ reducedMotion: 'reduce' });
await page.click(his); await here(page);
s = await page.evaluate(() => ({ ...window.__pbView().lens }));
await page.waitForTimeout(4500);
t = await page.evaluate(() => ({ ...window.__pbView().lens }));
check(JSON.stringify(s) === JSON.stringify(t), 'with reduced motion the lens keeps still until it is turned', [s, t]);
await page.close();
page = await draft({}, () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : get.call(this, k, ...a); }; });
check(await page.evaluate((k) => !document.querySelector(k) && !!document.querySelector('.dhead .spr'), his), 'without 3D there is his picture and no button');

check(errors.length === 0, 'no errors in the page', errors.slice(0, 4));
await browser.close();
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
