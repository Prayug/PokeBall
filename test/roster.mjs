// The draft room, the depth chart and the trade desk in a real browser, on a desktop and on a
// phone: what the page advises is what happens.
//   - Draft (on the card, on a phone in the bar at the bottom) takes the Pokémon it names with no
//     row picked, and so does the clock when it runs out
//   - with a spot picked out on the team sheet, or another one chosen on his card, he goes to that
//     spot: it is what the row, the card, the marked box and the phone's bar say, and what Draft and
//     the clock do
//   - with a card picked up, the depth chart's numbers are what each swap does to the lineup, and
//     after Auto-arrange none of them is a plus
//   - a tick on the trade desk leaves the page and the keyboard where they are, two men one under the
//     other are both ticked however quickly one follows the other, the red button is the step the
//     answer asks for, and what came of a proposal is in view
//   - on a phone, nothing on these pages is wider than the screen or less than 44 pixels high to
//     press, and the draft shows who is how good on one with Safari 15 too
//   - no errors in the page
// Usage: node test/roster.mjs [page.html]  (the built page by default)
// Needs Playwright with Chromium, like test/browser.mjs.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PW = process.env.PLAYWRIGHT ?? '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(pathToFileURL(PW).href);
const page0 = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist/index.html', import.meta.url)));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (ok, what, saw = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `  (saw ${JSON.stringify(saw)})`}`); };

for (const phone of [false, true]) {
  console.log(phone ? '-- phone' : '-- desktop');
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/models3d|Failed to load resource|ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(`console ${m.text()}`); });
  const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 30000 }).then(() => true, () => false);
  const go = (to) => page.click(`[data-act="go"][data-to="${to}"]`);
  const fits = async (where) => {
    if (!phone) return;
    const saw = await page.evaluate(() => ({
      low: [...document.querySelectorAll('main :is(button, select, input:not([type="checkbox"]), label:has(input))')].filter((e) => e.offsetWidth && e.getBoundingClientRect().height < 43.5).map((e) => (e.innerText || e.id).slice(0, 20)),
      wide: document.documentElement.scrollWidth - innerWidth,
    }));
    check(!saw.low.length && saw.wide <= 0, `${where}: 44 pixels for a finger, and nothing off to the side`, saw);
  };

  // ---------- the draft room ----------
  await page.goto(pathToFileURL(page0).href);
  await page.click('.mm-item[data-panel="new"]');
  // (The same league every time: its seed is drawn as the form is sent.)
  await page.evaluate(() => { const random = Math.random; Math.random = () => 0.31; document.getElementById('setup-form').requestSubmit(); Math.random = random; });
  await until(() => window.__pb.S.league?.phase === 'draft');
  // (A second tap right behind the first counts for nothing, see below: a person takes a moment.)
  const turn = async () => {
    await page.waitForTimeout(400);
    await page.evaluate(() => { const L = window.__pb.S.league; if (!L.teams[L.picks[L.pickIndex].team].user) document.querySelector('[data-act="draftskip"]').click(); });
    await until(() => document.querySelector('#detail [data-act="draftsel"]:not(:disabled)'));
    await page.waitForTimeout(400);
    return page.evaluate(() => Number(document.querySelector('#detail [data-act="draftsel"]').dataset.id));
  };
  const took = async (n) => { await until((k) => window.__pb.S.league.teams.find((t) => t.user).roster.length === k, n); return page.evaluate(() => window.__pb.S.league.teams.find((t) => t.user).roster.at(-1)); };
  let named = await turn();
  await fits('the draft room');
  // (Safari 15 knows no container queries, its first versions no :has() either, and it drops what stands in them.)
  if (phone) {
    const rated = await page.evaluate(() => {
      const css = [...document.querySelectorAll('style')], was = css.map((s) => s.textContent), list = document.querySelector('.draft .tablewrap');
      const seen = () => { const in0 = list.getBoundingClientRect(); return [...document.querySelectorAll('#board-body tr .fitcell .ovr')].slice(0, 6).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= in0.left && r.right <= in0.right + 1; }).length; };
      // (The words beside the clock have no room on a phone.)
      const words = () => [...document.querySelectorAll('.clocknum + span')].filter((e) => e.offsetWidth).length;
      const now = seen();
      css.forEach((s) => { s.textContent = s.textContent.replaceAll('@container', '@unknown').replaceAll(':has(', ':unknown('); });
      const old = seen(), clock = [document.querySelectorAll('.clocknum').length, words()];
      css.forEach((s, i) => { s.textContent = was[i]; });
      return { now, old, clock };
    });
    check(rated.now === 6 && rated.old === 6 && rated.clock.join() === '1,0', 'the ratings stand in the list and only the number in the clock, without container queries and :has() too', rated);
  }
  await page.click(phone ? '.pickbar .btn.primary' : '#detail [data-act="draftsel"]');
  let got = await took(1);
  check(got === named, 'with no row picked, Draft takes the Pokémon it names', { named, got });
  // (On a phone held sideways the head of the page is low, and the banner with the pick is cut to it.)
  if (phone) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(700);
    const cut = await page.evaluate(() => {
      const b = document.querySelector('.picked')?.getBoundingClientRect(), all = [...document.querySelectorAll('.picked :is(.spr, .tlogo, .pk-name, .pk-at)')].map((e) => [e.className?.baseVal ?? e.className, e.getBoundingClientRect()]);
      return { of: all.length, cut: all.filter(([, r]) => r.top < b.top - 1 || r.bottom > b.bottom + 1).map(([name]) => name) };
    });
    check(cut.of >= 4 && !cut.cut.length, 'held sideways, the banner with the pick shows all of it', cut);
    await page.setViewportSize({ width: 390, height: 844 });
  }
  for (const n of [2, 3]) {
    named = await turn();
    await page.evaluate(() => { window.__pb.S.draft.clock = 1; });
    got = await took(n);
    if (got !== named) break;
  }
  check(got === named, 'and so does the clock when it runs out', { named, got });
  // 'Skip to my pick' tapped twice: where it stood there is a 'Draft' by the time of the second tap.
  await page.waitForTimeout(400);
  const twice = await page.evaluate(() => {
    const L = window.__pb.S.league, mine = () => L.teams.find((t) => t.user).roster.length, n = mine(), skip = document.querySelector('[data-act="draftskip"]');
    skip?.click();
    document.querySelector('#detail [data-act="draftsel"]:not(:disabled)')?.click();
    return { skip: !!skip, turn: L.teams[L.picks[L.pickIndex].team].user, drafted: mine() - n };
  });
  check(twice.skip && twice.turn && twice.drafted === 0, 'the second tap of a double one on Skip to my pick drafts nobody', twice);
  // Nor does it press whatever has come up in the first button's place, on any page ('Sim it' under 'Back
  // to the season'); a moment later that one works, and pressed twice it counts twice.
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'twin'; b.dataset.act = 'first'; b.style.cssText = 'position:fixed;left:40px;top:300px;width:120px;height:44px;z-index:9999';
    window.__hit = 0; b.onclick = () => { window.__hit++; b.dataset.act = 'second'; };
    document.body.append(b);
  });
  const hits = [];
  for (const wait of [0, 0, 450, 0]) { await page.waitForTimeout(wait); await page.mouse.click(100, 322); hits.push(await page.evaluate(() => window.__hit)); }
  check(hits.join() === '1,1,2,3', 'a double tap presses one button and not the one that takes its place; the same one twice counts twice', hits);
  await page.evaluate(() => document.getElementById('twin').remove());
  // A spot picked out on the team sheet (on a phone in the row of open positions), then another one
  // chosen on the card of who is put forward, with the page drawn again before he is drafted.
  for (const [spot, how] of [['K', 'Draft'], ['P', 'the clock'], ['another spot', 'Draft'], ['another spot', 'the clock']]) {
    await turn();
    const want = await page.evaluate((k) => {
      const box = document.querySelector(`[data-act="needslot"][data-slot="${k}"]`), choice = document.getElementById('d-slot');
      if (box) { box.click(); return k; }
      choice.selectedIndex = 2;
      choice.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 2; i++) document.querySelector('#board-body [data-act="queue"]').click();
      return choice.value;
    }, spot);
    const says = await page.evaluate(() => {
      const t = (s) => document.querySelector(s)?.innerText.trim(), choice = document.getElementById('d-slot');
      return { choice: choice.value, job: choice.selectedOptions[0].text.split(' ')[1], row: t('#board-body tr .fitcell .slot'), card: t('#detail .dh-at .slot'), box: t('.spot.next, .spot.on'), bar: t('#pickbar small')?.split(' ').at(-2) };
    });
    const n = await page.evaluate(() => window.__pb.S.league.teams.find((t) => t.user).roster.length + 1);
    if (how === 'Draft') await page.click(phone ? '#pickbar .btn.primary' : '#board-body [data-act="draftbtn"]');
    else await page.evaluate(() => { window.__pb.S.draft.clock = 1; });
    const id = await took(n);
    const to = await page.evaluate((x) => { const { slots } = window.__pb.S.league.teams.find((t) => t.user); return Object.keys(slots).find((k) => slots[k] === x); }, id);
    check(to === want && says.choice === want && ['row', 'card', 'box', 'bar'].every((k) => says[k] == null || says[k] === says.job), `with ${spot} picked out, the page says so everywhere and ${how} puts him there`, { want, ...says, to });
  }
  await page.click('[data-act="autodraft"]');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('[data-act="draftskip"]')?.click());
  await until(() => window.__pb.S.screen === 'grades');
  await fits('the draft grades');

  // ---------- the depth chart ----------
  await go('depth');
  await fits('the depth chart');
  const pickUp = (k) => page.click(`.dslot[data-slot="${k}"]`);
  const lineup = () => page.evaluate(() => JSON.stringify(window.__pb.S.league.teams.find((t) => t.user).lineup));
  // What stands on the other cards while one is picked up.
  const swaps = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.gridiron .dslot:not(.sel)')].map((e) => [e.dataset.slot, Number(e.querySelector('.ovr').innerText.replace('−', '-').replace('±', ''))])));
  await page.click('[data-act="depthside"][data-side="all"]');
  if (await page.$('[data-act="autodepth"]')) await page.click('[data-act="autodepth"]');
  const plus = [];
  let cards = 0;
  for (const k of ['QB', 'WR1', 'LT', 'K', 'CB1', 'MLB']) {
    await pickUp(k);
    for (const [to, n] of Object.entries(await swaps())) { cards++; if (n > 0) plus.push(`${k} ${to} +${n}`); }
    await pickUp(k);
  }
  check(cards === 6 * 23 && !plus.length, 'after Auto-arrange no swap has a plus', { cards, plus });
  // The same two there and back again. (A half may round either way.)
  const best = await lineup();
  await pickUp('QB');
  const there = (await swaps()).LT;
  await pickUp('LT');
  const swapped = await lineup();
  await pickUp('QB');
  const back = (await swaps()).LT;
  await pickUp('LT');
  check(there < 0 && Math.abs(there + back) <= 1 && swapped !== best && await lineup() === best, 'a swap costs what its card says, and going back brings the same', { there, back });

  // ---------- the trade desk ----------
  await go('trades');
  await fits('the trade desk');
  await page.click('[data-act="deskall"][data-side="get"]');
  const rows = await page.locator('[data-desk="get"]').count();
  const last = page.locator('[data-desk="get"]').last();
  await last.scrollIntoViewIfNeeded();
  await last.focus();
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('Space');
  const now = await page.evaluate(() => ({ y: scrollY, on: document.activeElement?.dataset.desk, ticked: !!document.activeElement?.checked }));
  check(rows > 20 && Math.abs(now.y - y) < 2 && now.on === 'get' && now.ticked, 'a tick far down the list leaves the page and the keyboard where they are', { rows, y, now });
  // (Pressed on their names, the second a little higher than the first in its row, as a thumb does. The
  // second tap of a double one is held back, see above, and this is not one.)
  const pair = await page.evaluate(() => {
    for (let b; (b = document.querySelector('[data-desk]:checked'));) b.click();
    const at = [3, 4].map((i) => document.querySelectorAll('[data-desk="get"]')[i].closest('label'));
    at[0].scrollIntoView({ block: 'center', behavior: 'instant' });
    return at.map((l, i) => { const r = l.getBoundingClientRect(); return { x: r.left + Math.min(90, r.width / 2), y: r.top + r.height / 2 + (i ? -6 : 6) }; });
  });
  await page.waitForTimeout(450);
  for (const p of pair) { if (phone) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await page.waitForTimeout(80); }
  const both = await page.evaluate(() => [3, 4].map((i) => document.querySelectorAll('[data-desk="get"]')[i].checked));
  check(both.every(Boolean), 'two men one under the other, ticked in quick succession, are both ticked', both);
  // One for one, until the red button in view is the one asked for.
  const find = (act) => page.evaluate((act) => {
    const tick = (side, i) => document.querySelectorAll(`[data-desk="${side}"]`)[i].click();
    for (let n = 0; n < 64; n++) {
      for (let b; (b = document.querySelector('[data-desk]:checked'));) b.click();
      tick('send', n >> 3); tick('get', 7 - (n & 7));
      const b = [...document.querySelectorAll('.trades .btn.primary[data-act^="desk"]')].find((x) => x.offsetWidth);
      if (b && !b.disabled && b.dataset.act === act) return document.querySelector('.trades .verdict:not(.card)').className;
    }
    return null;
  }, act);
  const refused = await find('deskcounter'), agreed = await find('deskpropose');
  check(/no|close/.test(refused) && /yes/.test(agreed), 'they say no: ask what it would take; they would take it: propose', { refused, agreed });
  await page.locator('.trades .btn.primary[data-act="deskpropose"]:visible').click();
  await until(() => document.querySelector('.card.verdict.yes'));
  const answer = await page.evaluate(() => { const r = document.querySelector('.card.verdict')?.getBoundingClientRect(); return r && { top: Math.round(r.top), bottom: Math.round(r.bottom), of: innerHeight }; });
  check(answer && answer.top >= 0 && answer.bottom <= answer.of, 'what came of it is in view', answer);
  check(!errors.length, 'no errors in the page', errors.slice(0, 5));
  await ctx.close();
}
await browser.close();
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
