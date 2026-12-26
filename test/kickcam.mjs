// The cameras on kicks, in a real browser: a quick game whose every down is a kick (kickoffs,
// punts and field goals, both teams), sampled through each play. For each sample it records
// where the ball, the man the play is about (the returner, the carrier) and the Pokémon you
// control land on screen, and screenshots a few frames. It fails when the ball or the man
// with it is off screen for too much of the live play, so a kick that the camera does not
// show is a failing test, not a screenshot someone has to look at. Then a few passes against you with
// nobody at the controls, the same ones every time: the Pokémon you steer has to stay in the picture,
// and where the play takes it away from him an arrow at its edge has to carry his name.
// Usage: node test/kickcam.mjs <outdir> [plays=6] [camera=gameplay] [width=1280] [height=760]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PW = process.env.PLAYWRIGHT ?? '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(pathToFileURL(PW).href);
const out = resolve(process.argv[2] ?? 'test-kickcam-out'); mkdirSync(out, { recursive: true });
const plays = Number(process.argv[3] ?? 6), cam = process.argv[4] ?? 'gameplay';
const W = Number(process.argv[5] ?? 1280), H = Number(process.argv[6] ?? 760);
const page0 = resolve(fileURLToPath(new URL('../dist/index.html', import.meta.url)));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console ${m.text()}`); });
const start = async (query = '') => {
  await page.goto(pathToFileURL(page0).href + query);
  await page.waitForTimeout(800);
  await page.click('[data-panel="quick"]');
  await page.click('[data-act="quick"]');
  await page.waitForFunction(() => window.__pb?.stage && ['PLAY_SELECTION', 'PRE_SNAP'].includes(window.__pb.L3.flow), null, { timeout: 120000 });
  await page.evaluate((cam) => { const pb = window.__pb; pb.setMode('play'); pb.stage.setCameraMode(cam); const R = pb.RATES; R.falseStart = 0; R.offside = 0; }, cam);
  if (await page.$('#bc-open:not([hidden])')) await page.keyboard.press('Space');
};
await start();

// Where the things that matter sit on screen right now, in normalized device coordinates.
const sample = () => page.evaluate(() => {
  const pb = window.__pb, st = pb.stage, lp = pb.L3.lp;
  if (!lp || !st) return null;
  const cam = st.camera;
  cam.updateMatrixWorld();
  const ndc = (v) => {
    const p = v.clone().project(cam);
    const inFront = v.clone().applyMatrix4(cam.matrixWorldInverse).z < 0;
    return { x: +p.x.toFixed(2), y: +p.y.toFixed(2), on: inFront && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 };
  };
  // The ball counts at most a dozen yards up: at the top of a towering kick the shot stays on
  // the men under it (see Stage.framing), and its shadow is what should be on screen.
  const ballW = st.world(lp.ball.x, lp.ball.y, Math.min(12, lp.ball.z ?? 0));
  const F = lp.kick?.F, far = F && lp.ball.state === 'air' ? Math.hypot(lp.ball.x - F.tx, lp.ball.y - F.ty) : 0;
  const who = lp.carrierSet ? lp.carrier : lp.kick?.returner && lp.ball.state === 'air' ? lp.kick.returner : null;
  const actor = (p, y = 1) => { const a = p && st.actorOf(p); return a ? ndc(a.pos.clone().setY(y)) : null; };
  return { t: +lp.t.toFixed(2), phase: lp.phase, kick: lp.kick ? (lp.kick.ko ? 'ko' : lp.kick.punt ? 'punt' : 'fg') : null, mine: lp.user === lp.o ? 'kicking' : 'receiving', shot: st.rig.shot, far: +far.toFixed(1), ball: ndc(ballW), who: actor(who), me: actor(lp.control, (st.actorOf(lp.control)?.body.height ?? 2) / 2) };
});

const log = [];
for (let n = 0; n < plays; n++) {
  await page.waitForFunction(() => (['PLAY_SELECTION', 'PRE_SNAP'].includes(window.__pb.L3.flow) && !window.__pb.L3.replay) || window.__pb.S.game.final, null, { timeout: 180000 });
  if (await page.evaluate(() => window.__pb.S.game.final)) break;
  await page.waitForTimeout(500);
  const lined = await page.evaluate(() => window.__pb.L3.flow === 'PRE_SNAP');
  // Every down a kick: fourth down, a field goal from range on even plays, else a punt.
  const st = await page.evaluate((n) => {
    const pb = window.__pb, g = pb.S.game;
    if (g.phase === 'play') { g.down = 4; g.toGo = 8; g.spot = n % 2 ? 68 : 30; }
    return { phase: g.phase, spot: g.spot, userOff: g.poss === (pb.S.gameMeta?.userTeamId ?? 0) };
  }, n);
  const call = lined ? 'kick_deep' : st.phase === 'kickoff' ? 'kick_deep' : st.phase === 'pat' ? 'xp' : n % 2 ? 'fg' : 'punt';
  if (!lined) await page.evaluate((c) => { const pb = window.__pb; pb.doCall(c); pb.doCall(c); }, call);
  await page.waitForFunction(() => ['PRE_SNAP', 'SNAP', 'LIVE_PLAY'].includes(window.__pb.L3.flow), null, { timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => window.__pb.L3.lp?.set || window.__pb.L3.flow !== 'PRE_SNAP', null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, `${n}-0-pre.png`) });
  await page.evaluate(() => { const pb = window.__pb; if (pb.L3.lp?.phase === 'pre') pb.doSnap(); });
  const samples = [];
  let k = 0, last = 0;
  for (let i = 0; i < 300; i++) {
    const s = await sample();
    const flow = await page.evaluate(() => window.__pb.L3.flow);
    if (!s || flow !== 'LIVE_PLAY') { if (samples.length) break; await page.waitForTimeout(100); continue; }
    if (s.phase === 'live') samples.push(s);
    if (s.t - last > 1.2 || k === 0) { await page.screenshot({ path: join(out, `${n}-1-live-${k++}-${s.shot}.png`) }); last = s.t; }
    await page.waitForTimeout(80);
  }
  const live = samples.filter((s) => s.kick);
  const frac = (f) => (live.length ? +(live.filter(f).length / live.length).toFixed(2) : 1);
  // From behind the returner the ball drops into the shot over the last 25 yards of its flight.
  const counts = (s) => !(s.mine === 'receiving' && s.kick !== 'fg' && s.far > 25);
  const r = { play: n, call, kick: live[0]?.kick ?? null, mine: live[0]?.mine, samples: live.length, ballOn: frac((s) => !counts(s) || s.ball.on), whoOn: frac((s) => !s.who || s.who.on), meOn: frac((s) => !s.me || s.me.on), shots: [...new Set(live.map((s) => s.shot))] };
  log.push(r);
  console.log(JSON.stringify(r));
  writeFileSync(join(out, `${n}-samples.json`), JSON.stringify(samples));
  await page.evaluate(() => window.__pb.L3.lp && null);
}

// The same game and the same passes every time, so that another number means another lens.
await start('?seed=5');
const mine = { samples: 0, out: 0, unsaid: 0, plays: [] };
for (const rng of [101, 104, 106]) {
  await page.waitForFunction(() => window.__pb.L3.flow !== 'LIVE_PLAY' && !window.__pb.L3.replay, null, { timeout: 180000 });
  // (Third and long, so that they throw.)
  await page.evaluate((rng) => {
    const pb = window.__pb, g = pb.S.game;
    Object.assign(g, { phase: 'play', poss: 1 - (pb.S.gameMeta?.userTeamId ?? 0), down: 3, toGo: 15, spot: 35, rng });
    Object.assign(pb.L3, { lp: null, preview: null, spots: null }); pb.S.busy = false; pb.stage.setPlay(null); pb.setState('PLAY_SELECTION');
  }, rng);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__pb.doCall('cover3'));
  await page.waitForFunction(() => window.__pb.L3.lp?.set, null, { timeout: 90000 });
  await page.evaluate(() => { const pb = window.__pb; if (pb.L3.lp?.phase === 'pre') pb.doSnap(); });
  await page.waitForFunction(() => window.__pb.L3.lp?.phase === 'live', null, { timeout: 30000 });
  const r = { rng, call: await page.evaluate(() => window.__pb.L3.lp.offCall), samples: 0, out: 0, unsaid: 0 };
  for (let i = 0, since = null; i < 300; i++) {
    const s = await sample();
    if (!s || s.phase !== 'live') break;
    // (Told: an arrow at the edge with his name. Not asked for where half of him is still in the picture.)
    const told = await page.evaluate(() => { const e = window.__pb.stage.edges?.[0]; return e?.el.style.opacity === '1' && e.tag.textContent.length > 2; });
    r.samples++;
    if (!s.me || s.me.on) since = null;
    else { r.out++; since ??= s.t; if (s.t - since > 0.6 && !told && Math.max(Math.abs(s.me.x), Math.abs(s.me.y)) > 1.15) r.unsaid++; }
    await page.waitForTimeout(80);
  }
  await page.screenshot({ path: join(out, `defense-${rng}.png`) });
  mine.plays.push(r); for (const k of ['samples', 'out', 'unsaid']) mine[k] += r[k];
  console.log(JSON.stringify(r));
}
console.log(`your own man on defense: out of the picture in ${mine.out} of ${mine.samples} samples, ${mine.unsaid} of them without a word`);
writeFileSync(join(out, 'log.json'), JSON.stringify({ log, mine, errors }, null, 1));
console.log(errors.length ? errors.join('\n') : 'no page errors');
await browser.close();
// The ball (or the man carrying it) should be on screen for nearly the whole of every kick.
const bad = log.filter((r) => r.kick && r.samples > 3 && (Math.min(r.ballOn, r.whoOn) < 0.9));
for (const r of bad) console.log(`FAIL ${r.call} (${r.mine}): ball on screen ${r.ballOn * 100}%, the man with it ${r.whoOn * 100}%`);
const lost = mine.samples > 10 && (mine.unsaid > 0 || mine.out / mine.samples > 0.25);
if (lost) console.log('FAIL on defense the Pokémon you steer leaves the picture');
if (errors.length || bad.length || lost) process.exit(1);
