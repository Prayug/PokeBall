// The viewer: one Pokémon out on the field, to be turned and looked at from every side, to come
// close to, and to be put through six moves, with a yardstick beside him that says how big he is in a
// game. It opens from his picture (look3d) over whatever page that is on, and closes back to it.
//
// It has no stage of its own. The home screen's (menu3d.js) is lent to it for as long as it is
// open: the same night, the same lights and shaders, and not one renderer more. He moves as he does
// in a game, on the same Animator and the same skeleton driver, and really goes over the turf, with
// the lens beside him: on the spot his feet would slide.
import * as THREE from 'three';
import { S, clearTimers, reduceMotion } from './state.js';
import { PLAYERS, SLOT } from './ratings.js';
import { MODEL_INDEX } from './models3d.js';
import { SIZE_CLASSES, bodyOf } from './body.js';
import { hasModel, modelTemplate, releaseModels } from './model3d.js';
import { Animator } from './anim3d.js';
import { bodyStyle, carryPoint, driveModel } from './rigdrive.js';
import { STANCE, webglAvailable } from './field3d.js';
import { LINEUP, menuStage, peekMenu } from './menu3d.js';
import { esc, ovr, posName, typeChips } from './ui.js';
import { cry, soundOn, ui } from './audio.js';
import { trackPlace } from './screens/back.js';
import { draftTick } from './screens/draft.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// ---------- the way in ----------
let known; // (Asking makes a drawing context of its own every time: once is enough.)
export const canView = (id) => hasModel(id) && (known ??= webglAvailable());
const opener = (id, cls, inner) => `<button class="${cls}" data-act="view3d" data-id="${id}" aria-label="${esc(PLAYERS[id].name)} in 3D" title="See ${esc(PLAYERS[id].name)} in 3D">${inner}</button>`;
// A picture that opens the viewer, with a mark in its corner that says so; and the mark alone, where
// a tap on the picture means something else. Without 3D there is only the picture.
export const look3d = (id, picture) => (canView(id) ? opener(id, 'look', `${picture}<span class="look-tag">3D</span>`) : picture);
export const lookTag = (id) => (canView(id) ? opener(id, 'look-tag', '3D') : '');

// ---------- what he can do ----------
// Each on its own clock (u, seconds since it began): how fast he goes, as a share of his top speed,
// where the ball is, and the situation for the Animator, timed as a play would time it.
const stand = () => ({ s: { mode: 'dead' } });
const MOVES = {
  stance: (u, me) => ({ s: { mode: 'pre', set: true, stance: STANCE[me.slot] ?? 'skill', side: SLOT[me.slot].side, cad: u } }),
  run: () => ({ go: 1, ball: 'held', s: { mode: 'live', sprint: true } }),
  throw(u) {
    const c = u % 3.2, k = c - 1, has = k < 0.22 || c > 2.7;
    return { ball: has ? 'held' : 'thrown', s: { mode: 'live', qbHold: has, throwU: k < 0 || k > 0.62 ? null : k < 0.22 ? (k / 0.22) * 0.45 : 0.45 + ((k - 0.22) / 0.4) * 0.55 } };
  },
  catch(u) {
    const c = u % 3.4, left = 1.1 - c;
    return { ball: left > 0 ? 'coming' : c < 3 ? 'held' : null, left, s: { mode: 'live', reach: left > 0 ? clamp(1 - left / 0.5, 0, 1) : Math.max(0, 1 + left / 0.4) } };
  },
  tackle(u) {
    const c = u % 4, d = c - 0.9, f = c - 1.1;
    if (d < 0) return { go: 0.8, s: { mode: 'live', sprint: true, wrap: clamp((c - 0.5) / 0.4, 0, 1) } };
    if (c > 2.9) return { s: { mode: 'live' } };
    // (Laid out until he is down, and then he props himself up on his arms, his head off the turf. In a
    // game he stays flat, with a man under him: alone and from this close, half of them had their faces
    // in it.)
    const k = clamp(f / 0.45, 0, 1), up = c > 2.1 ? (c - 2.1) / 0.8 : null, over = up == null ? 0.37 * k + 0.63 * k ** 2.2 : 1, prop = clamp((f - 0.5) / 0.35, 0, 1);
    return { go: 0.8 * (1 - clamp(d / 0.6, 0, 1)), s: {
      mode: 'dead', dive: prop ? 0 : Math.min(1, d / 0.2), wrap: 1 - over, grab: 1, pounce: true, leap: over < 1 ? 1 : 0,
      fall: over, fallA: 1.45 - 0.3 * prop, fallDir: [0, 1], fallSim: true, hitT: Math.max(0, f), flatT: Math.max(0, f - 0.45), impact: 0.6, rise: up,
    } };
  },
  celebrate(u) { const c = u % 6; return { ball: 'held', s: c < 5 ? { mode: 'dead', mood: 'joy', moodT: c, hero: true } : { mode: 'dead' } }; },
};

// Where he goes: laps up and down the middle of the field, for as long as anybody looks. s: yards run.
const LAP = { x0: 24, x1: 68, z: -1.2, r: 8.5, start: 16 };
function lapAt(s) {
  const { x0, x1, z, r } = LAP, L = x1 - x0, C = Math.PI * r;
  s %= 2 * (L + C);
  if (s < L) return [x0 + s, z, Math.PI / 2];
  if ((s -= L) < C) return [x1 + Math.sin(s / r) * r, z + r * (1 - Math.cos(s / r)), Math.PI / 2 - s / r];
  if ((s -= C) < L) return [x1 - s, z + 2 * r, -Math.PI / 2];
  s = (s - L) / r;
  return [x0 - Math.sin(s) * r, z + r * (1 + Math.cos(s)), -Math.PI / 2 - s];
}

// ---------- the panel ----------
// The lens he is met with: low, in front of him and a little to his right, so that the video board
// with his name stands beside him, or over his head where the picture is upright.
const home = (pic) => (pic.clientWidth < pic.clientHeight ? { turn: -0.25, tilt: 0.02, zoom: 1, up: 0 } : { turn: -0.45, tilt: -0.05, zoom: 1, up: 0 });
const TILT = [-0.07, 1.13], ZOOM = [0.7, 3.2], TAN = Math.tan((18 * Math.PI) / 180), POLE = 24; // (half the lens' angle, and how far off his outline the yardstick stands, in pixels)
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _m = new THREE.Matrix4();
let taught = false; // (Once he has been turned, nobody needs telling how.)

// His outline, in his own frame: the points of his skin that stand out farthest one way or another
// as he stands there. The lens keeps those in the picture whatever he does. As long as he is not
// there he has a box for one.
const boxOf = (r, tall) => [r, -r].flatMap((x) => [r, -r].flatMap((z) => [tall, 0].map((y) => ({ p: [x, y, z] }))));
const skinPoint = ({ o, i }) => { _v.fromBufferAttribute(o.geometry.attributes.position, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, _v); return _v.applyMatrix4(o.matrixWorld).applyMatrix4(_m); };
function outlineOf(root) {
  root.updateMatrixWorld(true); _m.copy(root.matrixWorld).invert();
  const all = [], meshes = [];
  root.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
  const step = Math.ceil(meshes.reduce((n, o) => n + o.geometry.attributes.position.count, 0) / 3000);
  for (const o of meshes) for (let i = 0; i < o.geometry.attributes.position.count; i += step) all.push({ o, i, p: skinPoint({ o, i }).toArray() });
  const far = (x, y, z) => all.reduce((a, b) => (b.p[0] * x + b.p[1] * y + b.p[2] * z > a.p[0] * x + a.p[1] * y + a.p[2] * z ? b : a)), out = new Set([far(0, 1, 0)]); // (the top of him, and four rounds of twelve)
  for (let k = 0; k < 12; k++) for (const up of [-1.2, -0.3, 0.3, 1.2]) out.add(far(Math.cos((k * Math.PI) / 6), up, Math.sin((k * Math.PI) / 6)));
  return [...out];
}

class Viewer {
  constructor(id) {
    // (His best spot in the lineup: hardly anybody asks to see a kicker's stance.)
    const p = PLAYERS[id], slot = p.best.find((k) => SLOT[k].side !== 'st'), app = document.getElementById('app');
    this.id = id; this.slot = slot;
    const el = this.el = document.createElement('div');
    el.className = 'vw';
    el.innerHTML = `<div class="vw-card" role="dialog" aria-modal="true" aria-labelledby="vw-name" tabindex="-1">
      <div class="vw-pic"><span class="ball" aria-hidden="true"></span><div class="vw-stage"></div><svg class="vw-rule" aria-hidden="true">${'<path></path>'.repeat(4)}${'<text></text>'.repeat(3)}</svg><b class="vw-h" aria-hidden="true"></b>
        ${taught ? '' : '<p class="vw-tip"><span class="with-keys">Drag or use the arrow keys to turn. Wheel or + and − to come closer. Double click to reset.</span><span class="with-touch">Drag to turn, pinch to come closer, tap twice to reset.</span></p>'}</div>
      <button class="btn vw-x" data-vw="close">Close <kbd>Esc</kbd></button>
      <div class="vw-foot"><div class="vw-who"><h2 id="vw-name">${esc(p.name)}</h2><div class="types">${typeChips(p.types)}</div>
        <p><b>${posName(slot)}</b> ${ovr(p.ovr[slot])} <span class="vw-size">${SIZE_CLASSES[bodyOf(id).cls].name}</span></p></div>
        <div class="gm-row vw-moves" role="group" aria-label="Moves">${Object.keys(MOVES).map((k) => `<button class="btn" data-vw="${k}" aria-pressed="false">${k}</button>`).join('')}</div></div></div>`;
    this.pic = el.querySelector('.vw-pic');
    document.body.appendChild(el);
    app.inert = true;
    el.firstElementChild.focus({ preventScroll: true });
    this.listen();
    // (The stage is there already when he came by the home screen. If not it takes a moment to build,
    // and the panel is on the screen first.)
    if (peekMenu()) this.enter(); else setTimeout(() => { if (view === this) this.enter(); }, 60);
  }

  enter() {
    const G = this.stage = menuStage();
    if (!G) { this.say('The 3D picture could not be started.'); return; }
    const T = modelTemplate(this.id);
    if (!T.ready && !LINEUP.some((L) => L.id === this.id)) loaded.add(MODEL_INDEX[this.id]);
    lately.delete(this.id); lately.add(this.id);
    const [x, z] = lapAt((this.run = LAP.start));
    const a = this.actor = G.makeActor({ id: this.id, role: this.slot, x, z, pose: {} }, 0);
    this.yaw = this.bearing = Math.PI / 2 + 0.25; this.v = this.u = 0; this.move = stand;
    this.look = new THREE.Vector3(x, a.height / 2, z); this.mid = [0, a.height / 2, 0]; // (what the lens looks at, and the middle of him in his own frame)
    this.want = home(this.pic); this.lens = home(this.pic); this.rest = 0;
    if (!reduceMotion) { this.lens.turn += 0.8; this.lens.zoom = 0.8; }
    this.spin = 0; this.held = new Set(); this.peaks = []; this.ballAt = null; this.left = -9;
    this.top = 5.6 + 0.04 * PLAYERS[this.id].attrs.spd; // (how fast he is in a game, see live.js)
    this.tall = a.height; this.skin = boxOf(bodyOf(this.id).r, a.height);
    G.lend(this.el.querySelector('.vw-stage'), this);
  }
  // (What went wrong, in the place of how to turn him.)
  say(text) { this.pic.querySelector('.vw-tip')?.remove(); this.pic.appendChild(Object.assign(document.createElement('p'), { className: 'vw-tip', textContent: text })); }

  // ---------- each frame, while the stage is lent (menu3d.js) ----------
  step(dt, real) {
    const G = this.stage, a = this.actor;
    if (S.online && S.screen === 'draft') this.clock();
    if (G.arrive(a, dt)) this.live(dt); else if (a.failed && !this.sorry) { this.sorry = true; this.say('The 3D model could not be loaded. Close this and try again.'); }
    this.film(real);
  }

  // (Drafting with other people nobody waits for you: the page's own clock, as it stands behind this.)
  clock() {
    const text = [...document.getElementById('pick-clock')?.parentElement.children ?? []].map((s) => s.textContent).join(' '), at = this.el.querySelector('.vw-clock') ?? this.pic.appendChild(Object.assign(document.createElement('p'), { className: 'vw-clock' }));
    if (at.textContent !== text) at.textContent = text;
  }

  meet() {
    const f = this.actor.fig, A = this.anim = new Animator(f, (this.id * 0.618) % 1);
    A.setFigure(f); A.style = bodyStyle(this.id, f); A.still = reduceMotion; A.posed = true;
    this.measure();
    this.el.querySelector('.vw-size').textContent += `, ${this.tall.toFixed(1)} yards tall`;
    cry(this.id, 0.6);
  }
  // How big he is as he stands on the field: his outline, and how high the top of him comes in the
  // middle of a breath or a wing beat. He goes through three seconds of it at once here, before he is
  // out of his ball, so it is the same number every time.
  measure() {
    const { root, fig: { group } } = this.actor, was = group.scale.x, N = 40;
    const on = () => { this.pose(0.05, stand().s); root.updateMatrixWorld(true); _m.copy(root.matrixWorld).invert(); };
    group.scale.setScalar(1);
    for (let i = 0; i < 20; i++) on();
    const skin = this.skin = outlineOf(root), sum = skin.map(() => new THREE.Vector3());
    for (let i = 0; i < N; i++) { on(); skin.forEach((q, n) => sum[n].add(skinPoint(q))); }
    skin.forEach((q, n) => { q.p = sum[n].divideScalar(N).toArray(); });
    skin.sort((a, b) => b.p[1] - a.p[1]);
    this.tall = skin[0].p[1]; this.crown = skin[0].p.slice(); this.peaks = [];
    group.scale.setScalar(was);
  }
  // One frame of him in a situation (s, see the Animator), going v yards a second.
  pose(dt, s, v = 0, turn = 0, look = 0, carrier = false) {
    const { root, fig: f } = this.actor, A = this.anim;
    Object.assign(s, { top: this.top, speed: v, vf: v, vs: 0, turn, height: f.template.height, look, still: reduceMotion, carrier, hover: A.style === 'flyer' && !(s.fall > 0) });
    A.update(dt, s);
    root.rotation.y = this.yaw + (A.yawOffset ?? 0);
    driveModel(f, A, s, dt);
    // (On four legs, or on none, he is let down over the man he has brought down, his paws and half his
    // belly in the grass, see Animator.sprawl. Here there is nobody under him: he comes to rest on it.)
    if (A.belly > 0) {
      const P = f.pivot, e = P.matrix.elements; P.updateMatrix();
      const low = f.floor.reduce((y, { at: v }) => Math.min(y, e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13]), 0);
      P.position.y += Math.max(0, -low - 0.05 * s.height) * A.belly;
    }
  }
  // His outline comes after him as he moves, slowly enough that the lens does not nod with every step;
  // and at once when he goes down or gets up.
  trace(dt, fast) {
    const k = 1 - Math.exp(-dt * (fast ? 14 : 5));
    this.actor.root.updateMatrixWorld(true); _m.copy(this.actor.root.matrixWorld).invert();
    for (const q of this.skin) { const { x, y, z } = skinPoint(q), p = q.p; p[0] += (x - p[0]) * k; p[1] += (y - p[1]) * k; p[2] += (z - p[2]) * k; }
  }

  // He does what he was asked to, over the ground that takes.
  live(dt) {
    if (!this.anim) this.meet();
    const { go = 0, ball, left, s } = this.move((this.u += dt), this);
    this.v += (go - this.v) * (1 - Math.exp(-dt * (go > this.v ? 4 : 8)));
    const v = this.v > 0.04 ? this.v * this.top : 0;
    if (!reduceMotion) this.run += v * dt;
    const [x, z, way] = lapAt(this.run), turn = v && !reduceMotion ? turnTo(this.yaw, way) * (1 - Math.exp(-dt * 6)) : 0;
    this.yaw += turn;
    this.actor.root.position.set(x, 0, z);
    // Standing about, his head comes round a little toward whoever is looking at him.
    const eye = turnTo(this.yaw, this.bearing + this.lens.turn), look = go || Math.abs(eye) > 1.5 ? 0 : eye * 0.4;
    this.pose(dt, s, v, dt > 0 ? turn / dt : 0, look, ball === 'held');
    this.placeBall(ball, left, dt);
    if (this.actor.light || !this.stage.compiled) return;
    this.pic.classList.add('here');
    this.down = s.fall > 0;
    this.trace(dt, this.down);
  }

  // The ball: in his hands, on its way out of them, or on its way in.
  placeBall(want, left, dt) {
    const b = this.stage.ball, root = this.actor.root, f = this.actor.fig;
    const was = this.ballAt, size = b.visible && !(was === 'thrown' && want !== was) ? b.scale.x : 0.02;
    b.visible = !!want || size > 0.1;
    if (!b.visible) return;
    if (want) this.ballAt = want;
    // (left: how long until he has it. Broken off, the ball flies on while it goes out of sight.)
    left = this.left = left ?? this.left - dt;
    b.scale.setScalar(clamp(size + dt * (want ? 7 : -7), 0.02, 1));
    root.updateMatrixWorld(true);
    const hand = carryPoint(f, _v), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), { L, R } = (!f.rig?.quad && f.rig?.hands) || {};
    // (He takes it between both hands, if he has them, and tucks it away from there.)
    if (left > -0.45 && L && R) hand.lerp(L.getWorldPosition(_w).add(R.getWorldPosition(_u)).multiplyScalar(0.5).addScaledVector(_u.set(sy, 0.6, cy), 0.16), clamp(1 + left / 0.45, 0, 1));
    hand.y = Math.max(0.15, hand.y);
    if ((want ?? was) === 'held') {
      b.position.copy(hand); b.rotation.set(0, this.yaw - Math.PI / 2, 0.35 * clamp((hand.y - 0.15) / 0.3, 0, 1), 'YZX');
      return;
    }
    this.ballSpin = (this.ballSpin ?? 0) + dt * 26;
    if ((want ?? was) === 'thrown') {
      if (was !== want && want) this.fly = new THREE.Vector3(sy * 21 - cy * 2, 7.5, cy * 21 + sy * 2);
      this.fly.y -= 10.7 * dt; b.position.addScaledVector(this.fly, dt);
      if (b.position.y < 0.2) b.visible = false;
    } else {
      // In on a line from downfield, to where his hands are by then.
      const q = clamp(1 - left / 0.95, 0, 1), far = (1 - q) * 17;
      b.position.set(hand.x + sy * far + cy * 0.1 * far, hand.y + 5 * q * (1 - q) + (1 - q) * 0.8, hand.z + cy * far - sy * 0.1 * far);
      this.fly = _w.set(-sy * 18, (5 * (1 - 2 * q) - 0.8) / 0.95, -cy * 18);
      if (left > 0.95) b.visible = false;
    }
    b.rotation.set(this.ballSpin, Math.atan2(-this.fly.z, this.fly.x), Math.atan2(this.fly.y, Math.hypot(this.fly.x, this.fly.z)) * 0.9, 'YZX');
  }

  // ---------- the lens ----------
  // How far out something of him has been lately (n: which, v: now). The lens makes room for that, or it
  // would come and go with every beat of his wings; and asked for less motion, it does not come in again
  // by itself at all. now: as it is, whatever it was.
  reach(n, v, real, now) {
    const q = this.peaks[n] ??= { v, t: 0 };
    if (v >= q.v || now) { q.v = v; q.t = 0; } else if (!reduceMotion && (q.t += real) > 4) q.v += (v - q.v) * (1 - Math.exp(-real * 0.8));
    return q.v;
  }
  film(real) {
    const G = this.stage, cam = G.camera, W = this.want, L = this.lens, { skin, tall, mid, down } = this, top = this.crown;
    const k = reduceMotion ? 1 : 1 - Math.exp(-Math.min(0.1, real) * 9);
    for (const key of this.held) { const [dx, dy] = KEYS[key]; this.turn(dx * real * 1.9, dy * real * 1.2); }
    if (this.pad?.some(Boolean)) { const [x, y, z] = this.pad; this.turn(-x * real * 2.4, y * real * 1.4); if (z) this.zoom(Math.exp(z * real * 1.4)); }
    this.pad = null; // (read afresh every frame: one that is unplugged must not leave him turning)
    // Let go of in a turn, he goes on a little; and until somebody touches him he turns by himself.
    if (!this.touched && !reduceMotion && this.anim) W.turn -= real * 0.1 * clamp((this.rest += real) - 3, 0, 1);
    else if (this.spin && !this.hands?.size) { W.turn += this.spin * real; this.spin *= Math.exp(-real * 5); if (Math.abs(this.spin) < 0.02) this.spin = 0; }
    const turned = Math.abs(W.turn - L.turn) + Math.abs(W.tilt - L.tilt) > 0.02;
    for (const n in L) L[n] += (W[n] - L[n]) * k;
    // (Down to the turf even if he flies; and when he lies on it, the lens goes down with him.)
    for (const i of [0, 1, 2]) { let lo = i === 1 ? 0 : Infinity, hi = -Infinity; for (const { p } of skin) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } mid[i] += ((this.reach(i, hi, real, down) - this.reach(i + 3, -lo, real, down)) / 2 - mid[i]) * k; }
    this.bearing += turnTo(this.bearing, this.yaw) * (reduceMotion ? 1 : 1 - Math.exp(-real * 4));
    const az = this.bearing + L.turn, sa = Math.sin(az), ca = Math.cos(az), p = this.actor.root.position, w = this.pic.clientWidth || 1, h = this.pic.clientHeight || 1;
    // As far off as it takes to have all of him in the picture from here, with room for the yardstick
    // beside him: each of his points seen from the middle of him, across the picture, up it and away
    // from the lens. The small ones are left a little smaller.
    const rel = az - this.yaw, s = Math.sin(rel), c = Math.cos(rel), st = Math.sin(L.tilt), ct = Math.cos(L.tilt);
    const seen = skin.map(({ p: [x, y, z] }) => { x -= mid[0]; y -= mid[1]; z -= mid[2]; const off = s * x + c * z; return [c * x - s * z, ct * y - st * off, -ct * off - st * y]; });
    const most = (f) => seen.reduce((n, q) => Math.max(n, f(q)), 0), wide = most(([x, , z]) => (Math.abs(x) * h) / (TAN * Math.max(60, w - 120)) - z), high = most(([, y, z]) => Math.abs(y) / (TAN * 0.82) - z);
    const want = this.reach(6, Math.max(wide, high) * clamp((1.7 / tall) ** 0.25, 1, 1.3), real, turned), far = this.far = (this.far ?? want) + (want - (this.far ?? want)) * k, d = Math.max(most(([, , z]) => -z) + 0.5, far / L.zoom);
    this.half = (TAN * far) / tall; // (what the picture shows of him from its middle up, in heights of his)
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), x = p.x + cy * mid[0] + sy * mid[2], z = p.z - sy * mid[0] + cy * mid[2];
    this.look.set(x, clamp(mid[1] + tall * L.up, 0.1, tall), z);
    cam.position.set(x + sa * ct * d, Math.max(0.12, this.look.y + st * d), z + ca * ct * d);
    // (In an upright picture there is more than enough turf in front of him: he stands lower in it.)
    cam.setViewOffset(w, h, POLE + 6, -h * 0.2 * clamp(1 - (high * L.zoom) / wide, 0, 0.6), w, h);
    if (cam.fov !== 36) { cam.fov = 36; cam.updateProjectionMatrix(); }
    cam.lookAt(this.look); cam.updateMatrixWorld();
    // The lights come round with the lens, as they do for a replay from the other side.
    G.stadium.turn = Math.PI / 2 - az; G.stadium.follow(p.x, p.z); G.stadium.aimRim(-sa, -ca);
    if (!this.anim || this.doing) return;
    // The yardstick stands clear of him in the picture, and as far from the lens as the top of him:
    // so the two are level.
    const off = s * (top[0] - mid[0]) + c * (top[2] - mid[2]), aside = (this.reach(7, most(([q, , away]) => q / (d + away)), real, turned) + (POLE * 2 * TAN) / h) * (d - off * ct);
    this.drawRule(x + sa * off + ca * aside, z + ca * off - sa * aside, tall, w, h);
  }

  // The yardstick: a pole as tall as he is, with a band for every foot and a number at every yard.
  drawRule(x, z, H, w, h) {
    const px = (y) => { _v.set(x, y, z).project(this.stage.camera); return [Math.round((_v.x + 1) * 5 * w) / 10, Math.round((1 - _v.y) * 5 * h) / 10]; };
    const at = []; for (let y = 0; y < H - 0.04; y += 1 / 3) at.push(px(y)); at.push(px(H));
    const key = at.join(' '); if (key === this.ruled) return;
    this.ruled = key;
    const [x0, y0] = at[0], [x1, y1] = at[at.length - 1], band = (k) => at.slice(1).map((p, i) => (i % 2 === k ? `M${at[i]}L${p}` : '')).join('');
    const [pole, white, red, level, ...nums] = this.rule ??= [...this.el.querySelector('.vw-rule').children];
    pole.setAttribute('d', `M${x0} ${y0}L${x1} ${y1}`); white.setAttribute('d', band(0)); red.setAttribute('d', band(1)); level.setAttribute('d', `M${x1 - 30} ${y1}h30`);
    nums.forEach((t, i) => { const p = at[(i + 1) * 3], on = p && p[1] - y1 > 24; t.textContent = on ? i + 1 : ''; if (on) { t.setAttribute('x', p[0] + 10); t.setAttribute('y', p[1] + 6); } });
    const tag = this.tag ??= this.el.querySelector('.vw-h');
    tag.textContent = `${H.toFixed(1)} yd`; tag.style.transform = `translate(${x1 + 5}px, ${y1}px) translateY(-50%)`;
  }

  // ---------- hands on him ----------
  turn(dx, dy) { const W = this.want; W.turn += dx; W.tilt = clamp(W.tilt + dy, ...TILT); this.learnt(); }
  // Closer or farther. at: where in the picture, from -1 (its foot) to 1: that part of him stays put.
  zoom(by, at = 0) {
    const W = this.want, was = W.zoom; W.zoom = clamp(was * by, ...ZOOM);
    W.up = W.zoom <= 1 ? 0 : clamp(W.up + at * (this.half ?? 0.6) * (1 / was - 1 / W.zoom), -0.45, 0.45);
    this.learnt();
  }
  reset() { Object.assign(this.want, home(this.pic)); this.lens.turn = turnTo(0, this.lens.turn); this.spin = 0; this.touched = true; }
  learnt() { this.touched = true; if (!taught) { taught = true; this.el.querySelector('.vw-tip')?.classList.add('gone'); } }
  play(k) {
    this.move = this.doing === k ? stand : MOVES[k]; this.doing = this.doing === k ? null : k; this.u = 0; this.peaks = [];
    for (const b of this.el.querySelectorAll('.vw-moves .btn')) { const on = b.dataset.vw === this.doing; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    this.pic.classList.toggle('busy', !!this.doing);
    if (k === this.doing && k === 'celebrate') this.stage.stadium.cheer(0.6, 0); // (and the stands with him)
    if (soundOn()) ui('tab');
  }

  listen() {
    const { el, pic } = this, hands = this.hands = new Map(), off = this.off = new AbortController(), on = (t, k, f, more) => t.addEventListener(k, f, { signal: off.signal, ...more });
    const height = (y) => { const b = pic.getBoundingClientRect(); return 1 - (2 * (y - b.top)) / b.height; };
    let tap = null, down = null;
    on(el, 'click', (e) => {
      const k = e.target.closest('[data-vw]')?.dataset.vw;
      if (k === 'close' || (e.target === el && down === el)) closeViewer(); else if (k && this.anim) this.play(k);
    });
    on(el, 'pointerdown', (e) => { down = e.target; });
    on(pic, 'pointerdown', (e) => { if (e.button || !this.want) return; pic.setPointerCapture(e.pointerId); hands.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp }); this.spin = 0; pic.classList.add('held'); });
    on(pic, 'pointermove', (e) => {
      const m = hands.get(e.pointerId); if (!m) return;
      const dx = e.clientX - m.x, dy = e.clientY - m.y, other = [...hands].find(([k]) => k !== e.pointerId)?.[1];
      if (other) this.zoom(Math.hypot(e.clientX - other.x, e.clientY - other.y) / Math.max(20, Math.hypot(m.x - other.x, m.y - other.y)), height((e.clientY + other.y) / 2));
      else if (dx || dy) { this.turn(-dx * 0.008, dy * 0.006); this.spin = clamp((-dx * 0.008) / Math.max(0.008, (e.timeStamp - m.t) / 1000), -6, 6); }
      m.x = e.clientX; m.y = e.clientY; m.t = e.timeStamp;
    });
    const up = (e) => {
      const m = hands.get(e.pointerId); if (!m) return;
      hands.delete(e.pointerId); if (!hands.size) pic.classList.remove('held');
      if (e.timeStamp - m.t > 80 || hands.size) this.spin = 0; // (he had stopped turning before he was let go of)
      const still = e.type === 'pointerup' && !hands.size && Math.hypot(e.clientX - m.x0, e.clientY - m.y0) < 8;
      if (still && tap && e.timeStamp - tap.t < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30) { tap = null; this.reset(); } else tap = still ? { t: e.timeStamp, x: e.clientX, y: e.clientY } : null;
    };
    on(pic, 'pointerup', up); on(pic, 'pointercancel', up);
    // (Nothing under the panel moves while it is open.)
    on(el, 'wheel', (e) => { e.preventDefault(); if (pic.contains(e.target) && this.want) this.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : e.ctrlKey ? 0.01 : 0.0016)), height(e.clientY)); }, { passive: false });
    on(el, 'touchmove', (e) => e.preventDefault(), { passive: false });
    // The keys, before the page behind hears of them.
    on(window, 'keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() === 'u') return;
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeViewer(); return; }
      if (/^(Page|Home|End)/.test(e.key) || (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON')) e.preventDefault();
      if (!this.want) return;
      if (KEYS[e.key]) { e.preventDefault(); if (!e.repeat) { this.spin = 0; this.held.add(e.key); this.turn(...KEYS[e.key].map((n) => n * 0.06)); } }
      else if (e.key === '+' || e.key === '=') this.zoom(1.15); else if (e.key === '-' || e.key === '_') this.zoom(1 / 1.15); else if (e.key === '0') this.reset();
    }, { capture: true });
    on(window, 'keyup', (e) => this.held?.delete(e.key), { capture: true });
    on(window, 'blur', () => this.held?.clear());
  }

  leave() {
    this.off.abort();
    if (this.actor) { this.stage.takeBack(); this.stage.dropActor(this.actor); }
    this.el.remove();
    document.getElementById('app').inert = false;
  }
}
// The arrows turn him the way a finger dragged that way would.
const KEYS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// ---------- opening and closing ----------
let view = null;
export const viewing = () => !!view;
export const padView = (x, y, z) => { if (view) view.pad = [x, y, z]; }; // the right stick, and the triggers to come closer (screens/pad.js)
if (typeof window !== 'undefined') window.__pbView = () => view; // for the browser tests
// The ways to him there are on the page: he can stand in a list and on a card at the same time.
const waysTo = (id) => [...document.querySelectorAll(`[data-act="view3d"][data-id="${id}"]`)].filter((b) => b.offsetParent);
export function openViewer(id) {
  if (view || !canView(id)) return;
  const from = waysTo(id).indexOf(document.activeElement);
  // (A draft waits meanwhile, as it does while you are on any other page. Not one with other people
  // in it: there you are told how long you have, see clock.)
  if (S.screen === 'draft' && !S.online) clearTimers();
  view = new Viewer(id); view.from = from;
  trackPlace();
}
export function closeViewer() {
  if (!view) return;
  const { id, from } = view;
  view.leave(); view = null;
  tidy();
  if (S.screen === 'draft' && !S.online) { const { clock } = S.draft; draftTick(); S.draft.clock = clock; }
  // (Back to the picture he was opened from. The page may have been drawn again since.)
  const ways = waysTo(id); (ways[from] ?? ways[0])?.focus({ preventScroll: true });
  trackPlace();
}

// What was loaded only to be looked at is let go of again, all but the last few: forty of them in a
// draft would fill a phone's memory. Not while a game is on: it may be drawing the same ones.
const loaded = new Set(), lately = new Set(), KEEP = 4;
function tidy() {
  while (lately.size > KEEP) lately.delete(lately.values().next().value);
  if (S.game) return;
  // (Two of them come in each file, and the other one is let go of with him.)
  releaseModels({ has: (id) => lately.has(id) || LINEUP.some((L) => L.id === id) || !loaded.has(MODEL_INDEX[id]) });
  for (const c of loaded) if (![...lately].some((id) => MODEL_INDEX[id] === c)) loaded.delete(c);
}
