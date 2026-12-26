// The world around the stadium, by the home team's kit (kits.js), and the roofs over its stands:
// a bowl in the middle of a city, a dome, a ground under a mountain, one on a point by the sea,
// and a haunted hollow. Each builder returns what it adds outside the building:
//   group     everything it draws          look(L, face)   the time of day has changed (looks.js)
//   roofing   how the stands are roofed    lamps           which floodlights it has (stands.js)
//   update(t, night, center)   every frame
// Everything is seeded, so a venue looks the same every visit, and merged, so each is a handful
// of draw calls. Coordinates as in stadium3d.js, except that a venue is laid out from the middle
// of the field: what it wants seen during play stands past the +x end, 25 to 35 degrees off
// straight ahead, where the corners of the bowl are open; the whole country turns with the end
// you attack (see turned()).
import * as THREE from 'three';
import { EDGES, Shape, rng, spot } from './arena/shape.js';
import { Glows, car, coast, flames, ground, hills, lamp, landMaterial, palm, pine, sea, tree } from './arena/land.js';
import { ROOF } from './arena/stands.js';

const smooth = (v, a, b) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };

// A soft round spot, for the home screen's lights (menu3d.js).
export function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, inner); g.addColorStop(0.4, mid); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// The group a venue is built in: its origin is the middle of the field, and it is turned half
// round for a side that attacks the other way.
function turned(...parts) {
  const group = new THREE.Group(); group.position.x = 50; for (const p of parts) if (p) group.add(p);
  return { group, look(L, face) { group.rotation.y = face < 0 ? Math.PI : 0; }, update() {} };
}
const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// The way to something az degrees right of straight ahead and el above the horizon, as looks.js
// gives the sun and the moon.
const bearing = (v, az, el, face) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return v.set(Math.cos(a) * Math.cos(e) * face, Math.sin(e), Math.sin(a) * Math.cos(e) * face); };
// (Drawn after the stands and the turf, which hide most of it during a game.)
const solid = (S, mat) => { const m = S.mesh(mat); m.frustumCulled = false; m.renderOrder = 3; return m; };
// A flat patch of ground, a little above whatever lies under it.
const pad = (S, x0, z0, x1, z1, y, color, glow = 0) => S.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], color, glow, [0, 1, 0]);

// ---------- the city ----------
// Streets at right angles, blocks that rise toward downtown past both ends, the car parks full,
// traffic on the roads, and the league's own tower with the ball alight on top of it.
function classic(U) {
  const S = new Shape(), G = new Glows(U), R = rng(1234), P = 84, H = 34, N = 7, pick = (a) => a[Math.floor(R() * a.length)];
  const WALLS = ['#cbbda8', '#a9a59d', '#8d9aa7', '#b98f74', '#d9d3c6', '#7a8997', '#9b806e', '#b8c2ca', '#6d7884'], NEON = ['#ff3d7f', '#35d6ff', '#ffc22e', '#7dff8a', '#ff6a2b', '#b98bff'], LEAF = ['#4f7d3a', '#5b8a3e', '#466f38'];
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
    if (Math.abs(i) < 2 && Math.abs(j) < 2) continue;
    const x = i * P, z = j * P, r = Math.hypot(x, z), az = Math.atan2(Math.abs(z), Math.abs(x)) * 57.3, core = smooth(r, 225, 330) * (1 - smooth(r, 430, 560)) * smooth(az, 4, 14) * (1 - smooth(az, 44, 62));
    if (r > P * (N + 0.6)) continue;
    const mark = i === 4 && j === -2, park = !mark && R() < (r < 260 ? 0.2 : 0.1) * (1 - core);
    pad(S, x - H, z - H, x + H, z + H, 0.14, park ? '#5f8c43' : '#767d86');
    // Every corner has its lamps, and so has the middle of each side near the ground.
    if (r < 480) for (const [a, b] of [[-1, -1], [1, 1]]) { G.pool(x + a * 41, z + b * 41, 15, '#ffb469', 0.34); if (r < 330) G.pool(x + a * 41, z, 12, '#ffb469', 0.26); G.point(x + a * 38, 8, z + b * 38, 1.7, '#ffd29a', 0.75); }
    if (park) { for (let k = 0; k < 9; k++) tree(S, R, x + (R() - 0.5) * 58, z + (R() - 0.5) * 58, 7 + R() * 5, pick(LEAF)); pad(S, x - 2, z - H, x + 2, z + H, 0.2, '#b9ab8d'); continue; }
    if (mark) { leagueTower(S, G, x, z); continue; }
    const nx = R() < 0.45 ? 1 : 2, nz = R() < 0.45 ? 1 : 2, w = (60 - (nx - 1) * 5) / nx, d = (60 - (nz - 1) * 5) / nz;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const bx = x - 30 + w / 2 + a * (w + 5), bz = z - 30 + d / 2 + b * (d + 5), tall = core * (16 + R() * R() * 52) * (0.72 + r / 800), h = 7 + R() * (r < 240 ? 9 : 14) + tall, c = pick(WALLS), k = tall > 26 ? 0.62 + R() * 0.25 : 0.86 + R() * 0.14, ww = w * k, dd = d * k;
      S.box([bx, h / 2, bz], [ww, h, dd], c, 0, -3); S.box([bx, h + 0.35, bz], [ww + 0.7, 0.7, dd + 0.7], '#5d656f');
      if (h > 38) { const t = h * (0.18 + R() * 0.2); S.box([bx, h + t / 2, bz], [ww * 0.64, t, dd * 0.64], c, 0, -3); S.bar([bx, h + t, bz], [bx, h + t + 9, bz], 0.35, '#8c96a1', 0, 4); G.point(bx, h + t + 9.4, bz, 2.6, '#ff3a30', 1, 1.6); if (R() < 0.6) S.box([bx, h - 1.4, bz], [ww + 0.9, 0.7, dd + 0.9], pick(NEON), 0, 1.1); }
      else for (let q = 0; q < 2; q++) S.box([bx + (R() - 0.5) * ww * 0.6, h + 1.3, bz + (R() - 0.5) * dd * 0.6], [3 + R() * 4, 1.8, 3 + R() * 3], '#8a929b');
      // Signs on the walls that look toward the ground.
      if (r < 330 && R() < 0.42) { const n = pick(NEON), side = Math.abs(bx) > Math.abs(bz) ? [bx - Math.sign(bx) * (ww / 2 + 0.3), h * 0.62, bz + (R() - 0.5) * dd * 0.5, 0.5, Math.min(12, h * 0.5), 2.6] : [bx + (R() - 0.5) * ww * 0.5, h * 0.62, bz - Math.sign(bz) * (dd / 2 + 0.3), 2.6, Math.min(12, h * 0.5), 0.5]; S.box(side.slice(0, 3), side.slice(3), n, 0, 1.25); G.point(side[0], side[1], side[2], 7, n, 0.3); }
    }
  }
  // Lane marks and traffic on the streets near the ground.
  for (let i = -4; i < 4; i++) {
    const s = (i + 0.5) * P; if (Math.abs(s) < 100) continue;
    for (const along of [0, 1]) {
      for (let q = -300; q < 300; q += 9) { const at = along ? [q, s] : [s, q]; pad(S, at[0] - (along ? 2 : 0.16), at[1] - (along ? 0.16 : 2), at[0] + (along ? 2 : 0.16), at[1] + (along ? 0.16 : 2), 0.03, '#d9dbd2'); }
      for (const way of [-1, 1]) for (let c = 0; c < 9; c++) { const o = s + way * (2.2 + (c % 2) * 3.2) * (along ? 1 : -1), to = 340 * way, v = 9 + R() * 6; G.car(along ? -to : o, along ? o : -to, along ? way : 0, along ? 0 : way, 680, v, R(), way * (along ? 1 : -1) > 0 ? '#ffe9c4' : '#ff4a36', 0.75); }
    }
  }
  // The precinct: a car park down each side, trees along the walk, lamps, and a ball in stone at each end.
  for (const s of [-1, 1]) {
    pad(S, -112, s > 0 ? 77 : -113, 112, s > 0 ? 113 : -77, 0.05, '#4a5058');
    for (const [k, z] of [80, 88.5, 101.5, 110].entries()) for (let x = -106; x <= 106; x += 3.05) { if (R() < 0.74 && Math.abs(Math.abs(x) - 50) > 4) car(S, R, x, s * z, (k % 2 ? 0 : Math.PI) + (R() - 0.5) * 0.05); if (k % 2 === 0) pad(S, x + 1.45, s > 0 ? z - 2.6 : -z - 10.9, x + 1.6, s > 0 ? z + 10.9 : -z + 2.6, 0.08, '#c9ccc8'); }
    for (let x = -96; x <= 96; x += 24) { lamp(S, G, x, s * 95, 9, '#ffe2b8', 17, 0.5); tree(S, R, x + 12, s * 74, 8 + R() * 2.5, pick(LEAF), { glow: 0.12 }); tree(S, R, x + 2, s * 74.5, 7 + R() * 2, pick(LEAF), { glow: 0.12 }); }
    for (let z = -64; z <= 64; z += 16) { lamp(S, G, s * 114, z, 8, '#ffd9a6', 13, 0.45); tree(S, R, s * 109, z + 8, 8 + R() * 2, pick(LEAF), { glow: 0.12 }); }
    S.box([s * 105, 1, 0], [11, 2, 11], '#a7adb5'); ball(S, [s * 105, 7.2, 0], 5.2, -s, 0.22); G.pool(s * 105, 0, 16, '#fff0d8', 0.6);
  }
  const V = turned(solid(S, landMaterial(U)), G.mesh(), ground(U, { a: '#4a4f57', b: '#525860', c: '#4d5a4e', walk: '#9aa0a8' }));
  return V;
}
// The league's ball: red over white with its band and button, the button toward x = ±1.
function ball(S, [x, y, z], r, face, glow) {
  const half = (top) => new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, top ? 0 : Math.PI / 2, Math.PI / 2); S.add(half(true), '#e3262e', [x, y, z], null, null, glow); S.add(half(false), '#f4f2ec', [x, y, z], null, null, glow); S.add(new THREE.CylinderGeometry(r * 1.015, r * 1.015, r * 0.17, 20, 1, true), '#15181d', [x, y, z]);
  for (const [k, c, o] of [[0.3, '#15181d', 0], [0.19, '#f8f6ef', 0.03]]) S.add(new THREE.CylinderGeometry(r * k, r * k, r * 0.12, 14), c, [x + face * r * (0.98 + o), y, z], [0, 0, Math.PI / 2], null, c === '#15181d' ? 0 : glow * 1.6);
}
function leagueTower(S, G, x, z) {
  const H = 38; S.box([x, 5, z], [46, 10, 46], '#8d99a5', 0, -3); S.box([x, 10.5, z], [48, 1, 48], '#5d656f');
  for (let i = 0; i < 3; i++) { const w = 16 - i * 2.2, h = 8.6; S.box([x, 11 + h / 2 + i * h, z], [w, h, w], '#93a4b6', 0, -3); S.box([x, 11 + (i + 1) * h, z], [w + 1, 0.8, w + 1], '#ffffff', 0, 0.9); }
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) S.bar([x + a * 14, 10, z + b * 14], [x + a * 5.2, H - 2, z + b * 5.2], 0.7, '#dfe6ee', 0.12, 5);
  S.add(new THREE.CylinderGeometry(11, 7, 3, 20), '#d8dfe7', [x, H, z], null, null, 0.2); S.add(new THREE.CylinderGeometry(11.2, 11.2, 0.7, 20, 1, true), '#7fd4ff', [x, H + 1, z], null, null, 1.4);
  ball(S, [x, H + 11.5, z], 10, -1, 0.85); G.point(x, H + 12, z, 44, '#ff9a8a', 0.4); G.pool(x, z, 60, '#8fc4ff', 0.3);
}

// ---------- the seaside ----------
// A ground on a point of land: water on every side with the moon's path across it, a lighthouse
// off the shore whose beam goes round over the stands, a pier with its big wheel lit, white
// sails for roofs, and across the bay the town at the foot of the hills.
const POINT = [172, 122, 15, '#e2cf9d'];
function seaside(U) {
  const S = new Shape(), G = new Glows(U), R = rng(901), pick = (a) => a[Math.floor(R() * a.length)], TAU = Math.PI * 2, along = (a, out) => { const k = coast(a); return [Math.cos(a) * (POINT[0] * k + out), Math.sin(a) * (POINT[1] * k + out)]; };
  // The promenade: palms and lamps behind the beach, umbrellas on it.
  for (let i = 0; i < 46; i++) { const a = (i / 46) * TAU, [x, z] = along(a, -21); palm(S, R, x, z, 9 + R() * 4, { glow: 0.12 }); if (i % 2) { const [lx, lz] = along(a + 0.07, -25); lamp(S, G, lx, lz, 6.5, '#ffd6a0', 13, 0.5); } }
  for (let i = 0; i < 64; i++) { const a = R() * TAU, [x, z] = along(a, -5 - R() * 7), c = pick(['#e5402b', '#ffd23f', '#2f8fd0', '#ffffff', '#ff8a5c']); S.add(new THREE.ConeGeometry(1.7, 0.9, 8), c, [x, 2.2, z], [0.12, a, 0]); S.bar([x, -0.6, z], [x, 2.2, z], 0.05, '#e8e8e8', 0, 3); }
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const x = -92 + i * 23 + R() * 6, z = s * (80 + R() * 8); if (Math.abs(x) > 14) tree(S, R, x, z, 6 + R() * 3, pick(['#4f8a45', '#5f9a48', '#417a46']), { glow: 0.1 }); }
  // A car park on the landward side, and the bridge to the town.
  pad(S, -66, 78, 66, 97, 0.05, '#565c63'); for (const [k, z] of [82, 92.5].entries()) for (let x = -62; x <= 62; x += 3.1) if (R() < 0.78 && Math.abs(x) > 8) car(S, R, x, z, k ? 0 : Math.PI, 0.05);
  const Z0 = 74, Z1 = 470, deck = (z) => 0.3 + 9 * Math.sin(Math.PI * Math.min(1, Math.max(0, (z - 118) / 300))); pad(S, -5, Z0, 5, 118, 0.06, '#565c63');
  for (let z = 118; z < 418; z += 12) { const a = deck(z), b = deck(z + 12); S.quad([-5, a, z], [-5, b, z + 12], [5, b, z + 12], [5, a, z], '#5b626b', 0, [0, 1, 0]); for (const s of [-5, 5]) { S.quad([s, a - 1.6, z], [s, b - 1.6, z + 12], [s, b + 1, z + 12], [s, a + 1, z], '#e8ecef', 0.1, [s, 0, 0]); G.point(s, a + 3, z, 2, '#ffdcae', 0.8); } G.car(-2.4, 118, 0, 1, 300, 13, R(), '#ff4a36', 0.8); G.car(2.4, 418, 0, -1, 300, 13, R(), '#ffeccb', 0.9); }
  for (const z of [198, 338]) { const y = deck(z); for (const s of [-6, 6]) S.box([s, 20, z], [1.8, 52, 2.4], '#e9edf0', 0, 0.16); for (const h of [y + 8, 45]) S.box([0, h, z], [13, 1.6, 1.6], '#e9edf0', 0, 0.16); G.point(0, 47, z, 3, '#ff3a30', 1, 1.4); for (const s of [-6, 6]) for (const w of [-1, 1]) for (let i = 1; i < 7; i++) S.bar([s, 44, z], [s, deck(z + w * i * 11), z + w * i * 11], 0.12, '#dfe5ea', 0.25, 3); }
  // The town across the bay and the hills behind it.
  hills(S, R, { from: 0.72, to: 2.5, r: 430, depth: 210, h: 92, color: '#5d7f4d', top: '#6f8f63', n: 46 }); hills(S, R, { from: 3.75, to: 5.35, r: 520, depth: 240, h: 105, color: '#567a55', top: '#7a9470', n: 40 });
  for (let i = 0; i < 230; i++) { const near = i < 170, a = near ? 0.95 + R() * 1.3 : 3.95 + R() * 1.2, r0 = near ? 436 : 528, d = R() * R() * 90, r = r0 + d, x = Math.cos(a) * r, z = Math.sin(a) * r, y = d * 0.24 - 2, w = 8 + R() * 8, h = 6 + R() * 9; S.box([x, y + h / 2, z], [w, h, w * 0.8], pick(['#f3efe6', '#e9dcc6', '#f6f3ee', '#e6c9ae', '#d6e2e8']), a, -3); S.add(ROOF4, pick(['#c1603f', '#b4552f', '#cc7a52', '#7b8fa0']), [x, y + h, z], [0, a + Math.PI / 4, 0], [w * 0.8, 3.4, w * 0.68]); if (i % 3 === 0) G.point(x, y + 3, z, 3, '#ffcf92', 0.55); }
  // Up the field from you, one each side of the board, where the picture has room for them.
  const LIGHT = [250, 102], WHEEL = [235, -90]; lighthouse(S, G, ...LIGHT); const wheel = bigWheel(U, S, G, ...WHEEL);
  // Boats at anchor, and the night ferry.
  for (let i = 0; i < 20; i++) { const a = R() * TAU, [x, z] = along(a, 32 + R() * 130); if (Math.abs(x) < 22 && z > 0) continue; if (Math.hypot(x - LIGHT[0], z - LIGHT[1]) < 34 || Math.hypot(x - WHEEL[0], z - WHEEL[1]) < 44 || (Math.abs(z - WHEEL[1]) < 20 && x > 90 && x < WHEEL[0])) continue; boat(S, G, R, x, z, pick); }
  { const x = -150, z = 270, y = -1; S.box([x, y + 3, z], [64, 7, 13], '#f3f5f6', 0.3, 0.05); S.box([x, y + 1, z], [64.4, 2.2, 13.4], '#1d3f63', 0.3); for (const [w, h] of [[50, 9], [40, 12.6], [24, 16]]) S.box([x, y + h, z], [w, 3.2, 11], '#ffffff', 0.3, -3); S.box([x + 4, y + 21, z - 1], [5, 7, 4], '#d8402f', 0.3, 0.15); G.pool(x, z, 60, '#ffdca8', 0.3, 0.2); }
  const water = sea(U, { shape: POINT }), beam = lightBeam(U, LIGHT[0], LAMP, LIGHT[1]), V = turned(solid(S, landMaterial(U, { lit: 0.42 })), G.mesh(), ground(U, { a: '#5f8f47', b: '#6d9c4e', c: '#7ea25c', walk: '#c9c2b2', shape: POINT }), water, beam, wheel), W = water.userData.uni, turn = V.look;
  V.look = (L, face) => { turn(L, face); W.uHor.value.set(L.sky[2]); W.uMid.value.set(L.sky[1]); const M = L.moon ?? L.glow, dark = L.night > 0.9; if (M) { bearing(W.uL.value, M.az, Math.max(5, M.el), face); W.uLc.value.set(M.color).multiplyScalar(L.moon ? (dark ? 0.85 : 0.3) : 0.6); if (!dark && L.glow) { bearing(W.uL.value, L.glow.az, Math.max(4, L.glow.el), face); W.uLc.value.set(L.glow.color).multiplyScalar(0.9); } } else W.uLc.value.setRGB(0, 0, 0); };
  V.update = (t) => { if (!reduceMotion) wheel.rotation.z = t * 0.09; }; V.roofing = sailRoof; return V;
}
const ROOF4 = new THREE.ConeGeometry(1, 1, 4, 1, true).translate(0, 0.5, 0);
function boat(S, G, R, x, z, pick) {
  const a = R() * 6.28, c = Math.cos(a), s = Math.sin(a), P = (u, y, v = 0) => [x + c * u - s * v, y - 1.1, z + s * u + c * v], hull = pick(['#f6f4ee', '#f6f4ee', '#24486c', '#b8352c']), L = 6 + R() * 3, H = L * 1.75;
  for (const v of [-1, 1]) S.quad(P(-L, 1.7, v * 1.7), P(L * 0.55, 1.7, v * 1.7), P(L * 0.45, 0, v), P(-L * 0.9, 0, v), hull, 0.06, [-s * v, 0.2, c * v]); for (const v of [-1, 1]) S.quad(P(L * 0.55, 1.7, v * 1.7), P(L * 1.15, 2.1, 0), P(L * 0.95, 0, 0), P(L * 0.45, 0, v), hull, 0.06, [c - s * v, 0.2, s + c * v]);
  S.quad(P(-L, 1.7, -1.7), P(-L, 1.7, 1.7), P(L * 0.55, 1.7, 1.7), P(L * 0.55, 1.7, -1.7), '#c9a878', 0.05, [0, 1, 0]); S.bar(P(0, 1.6), P(0, H), 0.12, '#e9e6dc', 0.1, 4);
  const sail = pick(['#ffffff', '#fff6e4', '#ffd23f', '#e5503b']); for (const f of [1, -1]) { S.quad(P(-0.3, 2.8), P(-0.3, H - 0.3), P(-L * 0.95, 3.0, 0.7), P(-L * 0.95, 3.0, 0.7), sail, 0.12, [-s * f, 0, c * f]); S.quad(P(0.4, H * 0.86), P(L * 1.05, 2.4), P(0.6, 2.6, 0.5), P(0.6, 2.6, 0.5), sail, 0.12, [-s * f, 0, c * f]); } G.point(...P(0, H + 0.5), 2.2, '#fff1cf', 0.9);
}
const STOREYS = 8, LAMP = STOREYS * 4.7 + 7.6; // how tall the lighthouse is, and how high its light
function lighthouse(S, G, x, z) {
  const rock = new THREE.DodecahedronGeometry(1, 1), y0 = 4; for (const [dx, dy, dz, sx, sy, sz, a] of [[0, 0, 0, 22, 7, 18, 0.3], [-14, -1, 6, 11, 5, 9, 1], [13, -1, -5, 12, 5.5, 10, 2], [5, -1, 12, 10, 4, 8, 0.7]]) S.add(rock, '#6a645e', [x + dx, dy - 1, z + dz], [0, a, 0], [sx, sy, sz], 0.02);
  for (let b = 0; b < STOREYS; b++) { const h = 4.7, r = (k) => 5.6 - (k * 1.8) / STOREYS; S.add(new THREE.CylinderGeometry(r(b + 1), r(b), h, 16, 1, true), b % 2 ? '#d23a2e' : '#f6f3ea', [x, y0 + h * (b + 0.5), z], null, null, 0.3); }
  const t = y0 + STOREYS * 4.7; S.add(new THREE.CylinderGeometry(5, 4.2, 1.1, 16), '#2c343d', [x, t + 0.5, z]); S.add(new THREE.CylinderGeometry(2.7, 2.7, 5, 10, 1, true), '#fff3c9', [x, t + 3.6, z], null, null, 1.6); S.add(new THREE.ConeGeometry(3.7, 3.4, 12), '#c8342a', [x, t + 7.8, z], null, null, 0.2);
  S.box([x - 10, 7.4, z + 3], [9, 5, 7], '#f4f0e6', 0.4, -3); S.add(ROOF4, '#b4492f', [x - 10, 9.9, z + 3], [0, 0.4 + Math.PI / 4, 0], [7.6, 3.4, 6]); G.point(x, t + 4, z, 34, '#ffe9b0', 0.8); G.pool(x, z, 46, '#ffe6b4', 0.35, 0.3);
}
// The lighthouse's two beams, going slowly round. With reduced motion they stand still.
function lightBeam(U, x, y, z) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('k', new THREE.InstancedBufferAttribute(new Float32Array([0, Math.PI]), 1)); g.instanceCount = 2;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uNight: U.uNight, uTurn: { value: reduceMotion ? 0 : 0.42 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `attribute float k; uniform float uTime, uTurn, uNight; varying vec2 vC; varying float vA; void main() { float a = 2.5 + uTime * uTurn + k; vec3 o = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, d = normalize(vec3(cos(a), -0.035, sin(a))), p = o + d * (2.0 + position.y * 230.0), e = cameraPosition - p, s = normalize(cross(d, e)); float along = abs(dot(d, normalize(cameraPosition - o))); p += s * position.x * (1.3 + position.y * 15.0); vC = position.xy; vA = smoothstep(0.1, 0.8, uNight) * (0.75 + 1.1 * pow(along, 6.0)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: 'varying vec2 vC; varying float vA; void main() { float c = 1.0 - vC.x * vC.x; gl_FragColor = vec4(vec3(1.0, 0.93, 0.74) * c * c * exp(-vC.y * 2.6) * (1.0 - vC.y) * vA * 0.5, 1.0); }' }));
  m.position.set(x, y, z); m.frustumCulled = false; m.renderOrder = 5; return m;
}
// The pier and its wheel; the wheel turns, so it is a mesh of its own.
function bigWheel(U, S, G, x, z) {
  const W = new Shape(), L = new Glows(U), r = 20, n = 16, hub = 25.5, cols = ['#ff5a7a', '#ffd23f', '#49d6ff', '#8dff8a']; const P = (a, q, w = 0) => [Math.cos(a) * q, Math.sin(a) * q, w];
  for (const w of [-1.6, 1.6]) for (let i = 0; i < n * 2; i++) { const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI; W.bar(P(a, r, w), P(b, r, w), 0.3, '#f1f4f6', 0.45, 4); if (i % 2 === 0) W.bar(P(a, 1.5, w), P(a, r, w), 0.16, '#dfe6ec', 0.3, 3); }
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, p = P(a, r + 0.6); W.add(new THREE.SphereGeometry(1.7, 7, 5), cols[i % 4], p, null, null, 0.35); L.point(p[0], p[1], 0, 6, cols[i % 4], 0.75); for (const q of [7, 11.5, 16]) L.point(...P(a, q), 2.6, cols[i % 4], 0.6); }
  // Its legs stand on the pier, which runs back to the shore.
  for (const s of [-1, 1]) for (const w of [-1, 1]) S.bar([x + s * 11, 1.5, z + w * 6], [x, hub, z + w * 2.4], 0.6, '#eef2f5', 0.18, 5); S.add(new THREE.CylinderGeometry(1.8, 1.8, 6, 12), '#e5402b', [x, hub, z], [Math.PI / 2, 0, 0], null, 0.3);
  // The way onto it from the beach, under an arch of bulbs.
  const from = 112, L_ = x + 26 - from; for (const s of [-1, 1]) S.bar([from, 0, z + s * 7.6], [from, 9, z + s * 7.6], 0.35, '#f1f4f6', 0.3, 5); S.box([from, 9.4, z], [0.8, 2, 17], '#e5402b', 0, 0.4); for (let i = 0; i < 7; i++) G.point(from, 10.8, z - 6.6 + i * 2.2, 2, '#ffe9bd', 0.9);
  S.box([from + L_ / 2, 1.1, z], [L_, 0.7, 17], '#a98660'); for (let a = from + 4; a < x + 25; a += 8) for (const s of [-7, 7]) S.bar([a, -4, z + s], [a, 1, z + s], 0.4, '#6c5740', 0, 4);
  for (let i = 0; i < 17; i++) for (const s of [-1, 1]) { const bx = from + 14 + i * 8; if (Math.abs(bx - x) < 13 || bx > x + 22) continue; if (i % 2 === (s > 0 ? 0 : 1)) { S.box([bx, 3, z + s * 5], [5, 3.2, 4], cols[(i + (s > 0 ? 1 : 0)) % 4], 0, 0.12); S.box([bx, 5, z + s * 5], [6, 0.8, 5], '#ffffff', 0, 0.35); G.pool(bx, z + s * 2, 7, '#ffe0a8', 0.5, 1.6); } G.point(bx, 6.4, z + s * 7.6, 2, '#ffe9bd', 0.8); }
  G.pool(x, z, 34, '#ffd0e0', 0.35, 1.7); const g = new THREE.Group(); g.position.set(x, hub, z); g.add(solid(W, landMaterial(U)), L.mesh()); return g;
}
// White sails held up on masts, one over every block of seats, lit from below after dark, their
// front edge a row of shallow arches.
function sailRoof(R, { roofTop, under, steel }) {
  const W = ROOF.wing + 1.4, N = 9, NU = 8, NV = 6;
  for (const E of [EDGES[0], EDGES[4]]) {
    const L = E.len + W * 2, w = L / N, sag = (u, v) => { const q = 1 - Math.abs(2 * u - 1), t = Math.max(0, 1 - Math.abs(v - 0.52) / 0.52); return 15.7 + 1.25 * Math.sin(Math.PI * u) - v * 1.1 + 8.6 * q ** 1.7 * t ** 1.5; }, P = (b, u, v, o = 0) => spot(E, -W + (b + u) * w, 7.4 + v * 12.6, sag(u, v) + o);
    for (let b = 0; b < N; b++) {
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const [u0, u1, v0, v1] = [i / NU, (i + 1) / NU, j / NV, (j + 1) / NV]; R.quad(P(b, u0, v0), P(b, u1, v0), P(b, u1, v1), P(b, u0, v1), roofTop, 0.3, [0, 1, 0]); R.quad(P(b, u0, v0, -0.06), P(b, u1, v0, -0.06), P(b, u1, v1, -0.06), P(b, u0, v1, -0.06), under, 0.42, [0, -1, 0]); if (!j) R.quad(P(b, u0, 0, -0.16), P(b, u1, 0, -0.16), P(b, u1, 0, 0.1), P(b, u0, 0, 0.1), '#ffffff', 1.5, [-E.nx, 0, -E.nz]); }
      const s = -W + (b + 0.5) * w, top = spot(E, s, 14, 25.6); R.bar(spot(E, s, 19.4, 0), top, 0.34, steel, 0.08, 6); R.bar(top, spot(E, s, 14, 21), 0.16, steel, 0.1, 4); for (const k of [-0.5, 0.5]) { R.bar(top, spot(E, s + k * w, 7.6, 15.8), 0.07, steel, 0.12, 3); R.bar(top, spot(E, s + k * w, 20, 14.6), 0.07, steel, 0.1, 3); }
    }
    for (let b = 0; b <= N; b++) R.bar(spot(E, -W + b * w, 19.8, 0), spot(E, -W + b * w, 19.8, 14.7), 0.26, steel, 0.05, 5);
  }
}

// ---------- the mountain ----------
// A valley under a ring of peaks, the great one straight up the field from you with the moon over
// its shoulder: pines, a village with its windows lit, gondolas going up, timber roofs.
function mountain(U) {
  const S = new Shape(), G = new Glows(U), R = rng(4242), pick = (a) => a[Math.floor(R() * a.length)], TAU = Math.PI * 2, PINE = ['#34603f', '#3d6d47', '#2f583a', '#48784d'];
  // Where the great peaks stand: bearing in degrees, distance, height, width of the foot.
  // (Two of them shoulder up beside the board, where you look past it down the field.)
  const PEAKS = [[18.5, 650, 116, 200], [-16.5, 720, 104, 190], [32, 700, 92, 210], [-35, 720, 96, 220], [-6, 860, 108, 200], [9, 900, 112, 190], [58, 620, 150, 230], [88, 700, 190, 270], [121, 640, 150, 230], [152, 760, 160, 240], [180, 820, 128, 240], [-62, 680, 160, 240], [-92, 760, 185, 270], [-124, 660, 140, 220], [-153, 760, 150, 230]];
  const M = new Shape(), NA = 150, NR = 17, r0 = 250, r1 = 980, high = [], noise = (a, r) => Math.sin(a * 17 + r * 0.021) * 0.5 + Math.sin(a * 41 - r * 0.034) * 0.3 + Math.sin(a * 7 + r * 0.012) * 0.4;
  const top = (x, z) => { let h = 0; const r = Math.hypot(x, z), a = Math.atan2(z, x); for (const [b, d, H, w] of PEAKS) { const px = Math.cos(b * TAU / 360) * d, pz = Math.sin(b * TAU / 360) * d, q = Math.hypot(x - px, z - pz) / w; if (q < 1) h = Math.max(h, H * (1 - q) ** 1.25); } return (h + (8 + noise(a, r) * 13) * smooth(r, 300, 470)) * smooth(r, 262, 420) * (1 + 0.1 * noise(a * 3, r * 2)); };
  for (let j = 0; j <= NR; j++) for (let i = 0; i < NA; i++) { const a = ((i + (j % 2) * 0.5 + (R() - 0.5) * 0.55) / NA) * TAU, r = r0 + (r1 - r0) * (j / NR) ** 1.1 + (R() - 0.5) * 22, x = Math.cos(a) * r, z = Math.sin(a) * r; high.push([x, top(x, z) - 1, z]); }
  const at = (i, j) => high[j * NA + (i % NA)], face = (a, b, c) => { const y = (a[1] + b[1] + c[1]) / 3, lo = Math.min(a[1], b[1], c[1]), rise = Math.max(a[1], b[1], c[1]) - lo, snow = y > 50 + (R() - 0.5) * 16 && rise < 62; M.quad(a, b, c, c, snow ? pick(['#eef3f8', '#e4ecf4', '#f7fafc']) : y > 24 + R() * 12 ? pick(['#6e7682', '#5f6874', '#7c838d']) : pick(['#47633f', '#3f5a3c', '#526e46']), 0, [-(a[0] + b[0]), 700, -(a[2] + b[2])]); };
  for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1); if (j % 2) { face(a, d, c); face(a, b, d); } else { face(a, b, c); face(b, d, c); } }
  // Pines: a thin belt round the ground, thick on the slopes behind it.
  for (let i = 0; i < 330; i++) { const near = i < 90, a = R() * TAU, r = near ? 118 + R() * 60 : 190 + R() * 150, x = Math.cos(a) * r * (near ? 1.16 : 1), z = Math.sin(a) * r * (near ? 0.92 : 1); if (Math.abs(x) < 112 && Math.abs(z) < 104) continue; if (z > 118 && z < 262 && x > -118 && x < 60) continue; pine(S, R, x, z, 11 + R() * 11, pick(PINE), { y: Math.max(-0.2, top(x, z) - 1.5) }); }
  // The tree line over the far stand, on both sides of the board.
  for (let i = 0; i < 44; i++) { const b = (i % 2 ? 1 : -1) * (10 + (i >> 1) * 1.05 + R() * 0.8) * TAU / 360, r = 168 + R() * 46, x = Math.cos(b) * r, z = Math.sin(b) * r; pine(S, R, x, z, 19 + R() * 10, pick(PINE), { y: Math.max(-0.2, top(x, z) - 1.5) }); }
  // The village by the road, and the cable up to the far station.
  for (let i = 0; i < 30; i++) { const x = -112 + (i % 8) * 23 + R() * 8, z = 132 + Math.floor(i / 8) * 32 + R() * 8; chalet(S, G, R, x, z, R() * 0.8 - 0.4 + (i % 2 ? Math.PI / 2 : 0), 9 + R() * 4); }
  pad(S, -82, 77, 82, 97, 0.05, '#5a5f66'); for (const [k, z] of [81.5, 92].entries()) for (let x = -78; x <= 78; x += 3.1) if (R() < 0.78) car(S, R, x, z, k ? 0 : Math.PI, 0.05); for (let x = -76; x <= 76; x += 19) lamp(S, G, x, 87, 7.5, '#ffcf96', 14, 0.5);
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const a = -1.1 + i * 0.32; lamp(S, G, s * (108 + 4 * Math.cos(i)), Math.sin(a) * 62, 6.5, '#ffcf96', 11, 0.42); }
  const LINE = [[126, 7, -118], [212, 26, -146], [330, 46, -186], [452, 66, -228]]; for (const [i, [x, y, z]] of LINE.entries()) { const g = Math.max(0, top(x, z) - 1); S.bar([x, g - 2, z], [x, y + 1.5, z], 0.8, '#8a949f', 0.05, 6); S.box([x, y + 1.6, z], [1, 0.7, 8], '#c23a2c', -0.33, 0.1); G.point(x, y + 3, z, 2.4, '#ff3a30', 1, 1.3); if (i) for (const w of [-3, 3]) S.bar([LINE[i - 1][0], LINE[i - 1][1] + 1.6, LINE[i - 1][2] + w], [x, y + 1.6, z + w], 0.13, '#2b3138', 0, 3); }
  chalet(S, G, R, 122, -121, 0.2, 15);
  const peaks = landMaterial(U); peaks.userData.uni.uDim.value = 3.4; const cars = gondolas(U, LINE), V = turned(solid(S, landMaterial(U, { lit: 0.62, warm: '#ffbf6e', cool: '#ffd9a0', cell: [2.4, 2.9] })), solid(M, peaks), G.mesh(), cars.mesh, ground(U, { a: '#48683a', b: '#567742', c: '#6b814f', walk: '#a39d93' }));
  V.update = (t) => cars.update(t); V.roofing = timberRoof; return V;
}
// A house of dark timber on a white ground floor, the roof hanging far out over it.
function chalet(S, G, R, x, z, a, w) {
  const h = w * 0.62, d = w * 0.82, c = Math.cos(a), s = Math.sin(a), P = (u, y, v) => [x + c * u + s * v, y, z - s * u + c * v]; S.box([x, h * 0.25, z], [w, h * 0.5, d], '#e9e1d2', a, -3); S.box([x, h * 0.72, z], [w + 0.5, h * 0.46, d + 0.5], '#7a5233', a, -3);
  const e = h * 0.92, t = e + w * 0.42; for (const k of [-1, 1]) { S.quad(P(-w * 0.62, t, 0), P(w * 0.62, t, 0), P(w * 0.62, e - 0.7, k * d * 0.72), P(-w * 0.62, e - 0.7, k * d * 0.72), '#5b4030', 0.02, [0, 1, 0]); S.quad(P(-w * 0.62, t - 0.3, 0), P(w * 0.62, t - 0.3, 0), P(w * 0.62, e - 1, k * d * 0.72), P(-w * 0.62, e - 1, k * d * 0.72), '#3f2c20', 0.02, [0, -1, 0]); S.quad(P(k * w * 0.52, e - 0.1, -d * 0.5), P(k * w * 0.52, e - 0.1, d * 0.5), P(k * w * 0.52, t - 0.4, 0), P(k * w * 0.52, t - 0.4, 0), '#8a6040', 0.05, [k * c, 0, -k * s]); }
  S.box(P(w * 0.25, t + 0.4, d * 0.15), [1.2, 2.6, 1.2], '#8d867c', a); G.pool(x, z, w * 1.5, '#ffbd72', 0.42);
}
// Little cabins riding the cable, up one side and down the other.
function gondolas(U, LINE) {
  const S = new Shape(); S.box([0, -3.1, 0], [3, 2.7, 2.4], '#e23b2e', 0, 0.12); S.box([0, -2.7, 0], [3.06, 1.1, 2.46], '#ffe2ad', 0, 0.7); S.box([0, -4.6, 0], [3.1, 0.3, 2.5], '#f3f1ea', 0, 0.1); S.bar([0, -1.8, 0], [0, 0.1, 0], 0.12, '#2b3138', 0, 4);
  const g = S.mesh(null).geometry, n = 10, m = new THREE.InstancedMesh(g, landMaterial(U), n), M = new THREE.Matrix4(), seg = LINE.slice(1).map((b, i) => { const a = LINE[i]; return [a, b, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])]; }), all = seg.reduce((s, q) => s + q[2], 0); m.frustumCulled = false;
  const update = (t) => { for (let i = 0; i < n; i++) { let u = (i / n + (reduceMotion ? 0 : t * 0.006)) % 1, w = u < 0.5 ? -3 : 3; u = (u < 0.5 ? u * 2 : 2 - u * 2) * all; for (const [a, b, l] of seg) { if (u > l) { u -= l; continue; } const k = u / l; M.makeRotationY(0.33).setPosition(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + 1.4, a[2] + (b[2] - a[2]) * k + w); break; } m.setMatrixAt(i, M); } m.instanceMatrix.needsUpdate = true; }; update(0); return { mesh: m, update };
}
// A roof of planks on great timber frames, with a row of lanterns along its edge.
function timberRoof(R, { roofTop, steel }) {
  for (const E of [EDGES[0], EDGES[4]]) {
    const a = -ROOF.wing - 1.2, b = E.len + ROOF.wing + 1.2, o = { m0: 0, m1: 0, s0: a, s1: b }, y = 16.1, plank = '#8b6443';
    // Up from the eaves to a ridge over the back rows and down behind, with a good depth of old snow on top.
    R.sweep(E, [[7.3, y], [7.3, y + 0.5]], '#5a3d28', o); R.sweep(E, [[7.4, y + 0.45], [7.2, y + 0.95], [15.4, y + 6.3], [16, y + 6.3], [21, y + 1.6], [20.8, y + 1.0]], [roofTop, roofTop, roofTop, '#dfe8f0', roofTop], { ...o, out: true });
    for (const [d0, y0, d1, y1] of [[7.3, y, 15.6, y + 5.4], [15.6, y + 5.4, 20.9, y + 0.6]]) R.quad(spot(E, a, d0, y0), spot(E, b, d0, y0), spot(E, b, d1, y1), spot(E, a, d1, y1), plank, 0.13, [0, -1, 0]);
    for (const [s, k] of [[a, -1], [b, 1]]) R.quad(spot(E, s, 7.3, y), spot(E, s, 15.6, y + 6.2), spot(E, s, 20.9, y + 0.8), spot(E, s, 15.6, y + 0.2), '#6b4a31', 0.04, [E.ux * k, 0, E.uz * k]);
    for (let i = 0; i <= 10; i++) { const s = a + 1.3 + ((b - a - 2.6) * i) / 10, T = (d0, y0, d1, y1, r) => R.bar(spot(E, s, d0, y0), spot(E, s, d1, y1), r, steel, 0.05, 4); T(18.9, 0, 18.9, y + 2.4, 0.5); T(7.6, y - 0.1, 15.6, y + 5.1, 0.3); T(15.6, y + 5.1, 20.6, y + 0.5, 0.3); T(18.9, y - 1.6, 9.2, y + 0.6, 0.26); T(18.9, 12.4, 13.4, y + 3.1, 0.22); T(15.6, y + 5.1, 15.6, y - 0.7, 0.2); }
    for (let i = 0; i < 26; i++) { const s = a + 2.6 + ((b - a - 5.2) * i) / 25, p = spot(E, s, 7.32, y - 0.62); if (i % 4 === 2) continue; R.bar(spot(E, s, 7.32, y), p, 0.04, '#2b2320', 0, 3); R.box(p, [0.34, 0.5, 0.34], '#ffc56e', 0, 1.7); }
  }
}

// ---------- the hollow ----------
// Violet mist and a moon far too close, bare trees and leaning stones, a tower with somebody at
// home in it, ghost fires burning along the stands and lights that drift about over them.
function haunted(U) {
  const S = new Shape(), G = new Glows(U), R = rng(666), pick = (a) => a[Math.floor(R() * a.length)], TAU = Math.PI * 2, BARK = '#2a2230', STONE = ['#6d6a78', '#5b5866', '#7b7787'], clear = (x, z) => Math.abs(x) < 110 && Math.abs(z) < 74;
  hills(S, R, { from: -Math.PI, to: Math.PI, r: 330, depth: 190, h: 62, color: '#2c2438', top: '#3a3048', n: 64 });
  for (let i = 0; i < 100; i++) { const a = R() * TAU, r = 84 + R() * 190, x = Math.cos(a) * r * 1.28, z = Math.sin(a) * r; if (!clear(x, z)) deadTree(S, R, x, z, 12 + R() * 14, BARK); }
  // Rows of stones, none of them quite straight, and a few with a candle.
  for (let i = 0; i < 190; i++) { const a = R() * TAU, r = 82 + R() * 80, x = Math.round((Math.cos(a) * r * 1.3) / 6) * 6 + (R() - 0.5) * 1.6, z = Math.round((Math.sin(a) * r) / 7) * 7 + (R() - 0.5) * 1.4; if (clear(x, z)) continue; const w = 1.5 + R(), h = 2.1 + R() * 1.6, c = pick(STONE), rot = [(R() - 0.5) * 0.24, (R() - 0.5) * 0.7, (R() - 0.5) * 0.24]; S.add(CUBE, c, [x, h * 0.42, z], rot, [w, h, 0.5]); if (i % 3) S.add(CAPSTONE, c, [x, h * 0.9, z], rot, [w / 2, w / 2, 0.5]); else S.add(CUBE, c, [x, h * 1.05, z], rot, [w * 1.25, 0.4, 0.62]); if (R() < 0.3) { G.point(x + 0.6, 0.6, z + 1, 1.8, pick(['#8dffb0', '#c79bff']), 0.8, -3); G.pool(x + 0.6, z + 1, 4.5, '#7cffb0', 0.3); } }
  // The iron fence round the walk, with lamps nobody lit.
  for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU, [x, z] = [Math.cos(a) * 122, Math.sin(a) * 84]; if (i % 2) continue; S.bar([x, 0, z], [x, 6.4, z], 0.2, '#1d1826', 0, 5); S.box([x, 6.9, z], [0.9, 1.2, 0.9], '#a5ffc4', 0, 1.2); G.pool(x, z, 12, '#5fe39a', 0.4); G.point(x, 6.9, z, 4, '#8dffb8', 0.7, -2); }
  crookedTower(S, G, R, 262, 100); mansion(S, G, 40, 178);
  for (let i = 0; i < 46; i++) { const a = R() * TAU; G.wisp(Math.cos(a) * (72 + R() * 40), 13 + R() * 17, Math.sin(a) * (56 + R() * 26), 1.6 + R() * 1.5, pick(['#9d7bff', '#5ef0ff', '#c58bff', '#7cffc4']), 0.8, (R() < 0.5 ? -1 : 1) * (0.012 + R() * 0.03)); }
  // Ghost fire: over every way out, along the crest of the ends and on the roofs' front edges.
  const F = []; for (const E of EDGES) if (E.kind === 'corner') for (const s of [E.len / 2 - 6, E.len / 2 + 6]) F.push([...rel(spot(E, s, ROOF.ring + 0.4, 9.9)), 4.4]); for (const E of [EDGES[2], EDGES[6]]) for (const s of [-1.1, 1.9, E.len - 1.9, E.len + 1.1]) F.push([...rel(spot(E, s, 16, 14.2)), 3.8]); for (const E of [EDGES[0], EDGES[4]]) for (let i = 0; i < 8; i++) F.push([...rel(spot(E, 7 + i * 15.4, 8.1, 18.9)), 3.4]);
  for (const [x, y, z] of F) { S.add(BOWL, '#2b2436', [x, y - 0.35, z]); S.bar([x, y - 0.6, z], [x, y - 1.6, z], 0.16, '#1d1826', 0, 4); }
  const V = turned(solid(S, landMaterial(U, { lit: 0.34, warm: '#b98bff', cool: '#8dffb0', cell: [3, 4.6] })), G.mesh(), flames(U, F), mist(U, R), ground(U, { a: '#453d52', b: '#534a5c', c: '#5a5e4c', walk: '#5d566b' })), turn = V.look, M = V.group.children[3].material.uniforms;
  V.look = (L, face) => { turn(L, face); M.uCol.value.set(L.night > 0.9 ? '#6b4b9e' : '#b06a86'); }; V.roofing = crookedRoof; return V;
}
const CUBE = new THREE.BoxGeometry(1, 1, 1), CAPSTONE = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), BOWL = new THREE.CylinderGeometry(0.95, 0.4, 0.8, 8), rel = ([x, y, z]) => [x - 50, y, z];
function deadTree(S, R, x, z, h, c) {
  const grow = (p, d, l, r, n) => { const q = [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l]; S.bar(p, q, r, c, 0, r > 0.25 ? 5 : 3); if (n) for (let i = 0; i < (n > 1 ? 3 : 2); i++) { const a = R() * 6.28, k = 0.55 + R() * 0.4, e = [d[0] * 0.55 + Math.cos(a) * k, d[1] * 0.7 + 0.12 + R() * 0.2, d[2] * 0.55 + Math.sin(a) * k], m = Math.hypot(...e); grow(q, e.map((v) => v / m), l * (0.52 + R() * 0.16), r * 0.55, n - 1); } };
  grow([x, -0.3, z], [(R() - 0.5) * 0.3, 0.95, (R() - 0.5) * 0.3], h * 0.42, h * 0.034, 2);
}
// Storey on storey, each set down a little askew on the last, and a hat of slates.
function crookedTower(S, G, R, x, z) {
  let y = -2, cx = x, cz = z, w = 21; const roof = new THREE.ConeGeometry(1, 1, 4, 1, true).translate(0, 0.5, 0); S.add(new THREE.ConeGeometry(60, 9, 12), '#2f2840', [x, 1.5, z]);
  for (let i = 0; i < 5; i++) { const h = 9.4 - i * 0.7, a = (R() - 0.5) * 0.24, t = (R() - 0.5) * 0.1; S.add(CUBE, i % 2 ? '#5b5070' : '#4c4262', [cx, y + h / 2, cz], [t, a, -t * 0.7], [w, h, w], -3); S.add(CUBE, '#2c2440', [cx, y + h, cz], [t, a, -t], [w + 3, 1, w + 3]); y += h + 0.3; cx += (R() - 0.5) * 2.2; cz += (R() - 0.5) * 2.2; w *= 0.86; }
  S.add(roof, '#3b2f57', [cx, y - 0.4, cz], [0.05, Math.PI / 4, 0.07], [w * 1.05, 15, w * 1.05]); G.point(cx, y + 15, cz, 5, '#c79bff', 1, -2); G.point(cx, y - 8, cz, 40, '#8a5cff', 0.36); G.pool(x, z, 60, '#8a5cff', 0.35, 0.4); for (const [a, b] of [[-1, 1], [1, -1]]) { S.add(CUBE, '#463c5b', [x + a * 15, 9, z + b * 15], [0, 0.2, 0], [7, 22, 7], -3); S.add(roof, '#3b2f57', [x + a * 15, 20, z + b * 15], [0, Math.PI / 4 + 0.2, 0], [6.4, 9, 6.4]); }
}
// The old house on its hill, seen from the air.
function mansion(S, G, x, z) {
  const roof = new THREE.ConeGeometry(1, 1, 4, 1, true).translate(0, 0.5, 0), top = 9; S.add(new THREE.CylinderGeometry(34, 62, 10, 14), '#332b40', [x, 4, z]);
  for (const [dx, dz, w, d, h, k] of [[0, 0, 30, 18, 16, 9], [-18, 3, 13, 13, 22, 13], [18, -2, 14, 15, 13, 8], [3, -10, 9, 8, 25, 12]]) { S.box([x + dx, top + h / 2, z + dz], [w, h, d], '#544a66', 0, -3); S.add(roof, '#352b4c', [x + dx, top + h, z + dz], [0, Math.PI / 4, 0], [w * 0.8, k, d * 0.8]); }
  G.pool(x, z, 58, '#9a6cff', 0.34, 9.2);
}
// Banks of mist lying among the trees, drifting past each other.
function mist(U, R) {
  const n = 44, A = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + R() * 0.2, r = 88 + (i % 4) * 34 + R() * 16; A.set([Math.cos(a) * r * 1.28, 3 + R() * 3, Math.sin(a) * r, 46 + R() * 34], i * 4); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uNoise: U.uGrass, uCol: { value: new THREE.Color('#6b4b9e') } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec4 a; uniform float uTime; varying vec2 vC; varying float vS, vY; void main() { vC = position.xy; vS = a.x * 0.017 + a.z * 0.011; vec4 w = modelMatrix * vec4(a.xyz, 1.0); vec4 v = viewMatrix * w; vY = w.y + position.y * 9.5 * viewMatrix[1][1]; v.xy += position.xy * vec2(a.w, 9.5); v.x += sin(uTime * 0.05 + a.x) * 9.0; gl_Position = projectionMatrix * v; }',
    fragmentShader: 'uniform sampler2D uNoise; uniform vec3 uCol; uniform float uTime; varying vec2 vC; varying float vS, vY; void main() { float n = texture2D(uNoise, vec2(vC.x * 0.34 + vS + uTime * 0.004, vC.y * 0.11 + vS * 3.0)).b * 0.65 + texture2D(uNoise, vec2(vC.x * 0.8 - vS - uTime * 0.006, vC.y * 0.22)).b * 0.35, r = length(vC * vec2(1.0, 1.05)); float k = smoothstep(1.0, 0.25, r) * smoothstep(0.28, 0.75, n) * smoothstep(-0.2, 5.0, vY); gl_FragColor = vec4(uCol, k * 0.5);\n#include <colorspace_fragment>\n }' }));
  m.frustumCulled = false; m.renderOrder = 3; return m;
}
// Slates patched and slipping, no two bays of it at the same height, with iron spikes along the ridge.
function crookedRoof(R, { roofTop, under, steel }) {
  const K = rng(1313); for (const E of [EDGES[0], EDGES[4]]) {
    const a = -ROOF.wing - 1, b = E.len + ROOF.wing + 1, n = 11, w = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const s0 = a + i * w - 0.4, s1 = s0 + w + 0.8, lean = (K() - 0.5) * 1.3, y = 16.1 + (K() - 0.5) * 0.9, up = (d) => (d < 15 ? (d - 7.4) * 0.72 : 5.5 - (d - 15) * 1.15), P = (s, d, o = 0) => spot(E, s, d, y + up(d) + (s === s0 ? -lean : lean) * 0.5 + o), dark = i % 2 ? roofTop : '#382e45';
      for (const [d0, d1] of [[7.4 - K() * 0.7, 11.3], [11, 15.2], [14.8, 20.4]]) R.quad(P(s0, d0, 0.35), P(s1, d0, 0.35), P(s1, d1, 0.35), P(s0, d1, 0.35), d0 > 10 && d0 < 14 ? dark : K() < 0.5 ? '#2a2236' : dark, 0.02, [0, 1, 0]);
      for (const [d0, d1] of [[7.4, 15], [15, 20.4]]) R.quad(P(s0, d0), P(s1, d0), P(s1, d1), P(s0, d1), under, 0.1, [0, -1, 0]);
      R.quad(P(s0, 7.4, -0.3), P(s1, 7.4, -0.3), P(s1, 7.4, 0.4), P(s0, 7.4, 0.4), '#8a5cff', 0.55, [-E.nx, 0, -E.nz]);
      for (const k of [0.25, 0.75]) { const s = s0 + (s1 - s0) * k, q = spot(E, s, 15, y + 5.6); R.bar(q, [q[0], q[1] + 2.4 + K() * 1.8, q[2]], 0.12, steel, 0, 3); }
      R.bar(spot(E, s0 + 0.6, 18.8, 0), spot(E, s0 + 0.6, 18.8, y + 1.2), 0.42, steel, 0, 5); R.bar(spot(E, s0 + 0.6, 18.8, 11.5), P(s0 + 0.6 > s0 ? s0 : s0, 9.4, -0.1), 0.2, steel, 0, 4);
    }
  }
}

// ---------- the dome ----------
// Everything is indoors: a dark shell on ribs, and round the foot of it a halo, one unbroken line
// of light over a dark wall with thin tubes of light on it, which breathe slowly in the home team's
// colors and come up to their full strength at a touchdown. (Broad and bright they were an awning.)
function dome(U) {
  // (The ribs and the rings of light, R, are a mesh of their own: see Stadium.openRoof.)
  const S = new Shape(), R = new Shape(), W = [121, 86], TAU = Math.PI * 2, Y0 = 9, Y1 = 31, H = 27, ell = (a, k, y) => [Math.cos(a) * W[0] * k, y, Math.sin(a) * W[1] * k];
  // The shell's height over a place k of the way out to the wall.
  const over = (k) => Y1 + H * Math.sqrt(Math.max(0, 1 - k * k)) * 0.86 + 1.2;
  for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; for (let j = 0; j < 7; j++) { const k0 = 1 - j / 7, k1 = 1 - (j + 1) / 7; R.bar(ell(a, k0 * 0.995, over(k0) - 0.9), ell(a, k1 * 0.995, over(k1) - 0.9), 0.34, '#76839a', 0.05, 4); } S.bar(ell(a, 0.985, 0), ell(a, 0.985, Y1 + 1), 0.55, '#3a4456', 0.03, 4); }
  for (const [k, g] of [[0.72, 0.9], [0.36, 0.9]]) for (let i = 0; i < 56; i++) { const a = (i / 56) * TAU, b = ((i + 1) / 56) * TAU, y = over(k) - 1.6; R.bar(ell(a, k, y), ell(b, k, y), 0.22, '#dce9ff', g, 4); R.bar(ell(a, k, y + 0.7), ell(b, k, y + 0.7), 0.5, '#4a566b', 0.02, 4); }
  // Gantries for the lamps down both sides, hung from the ribs.
  const gantries = (S) => { for (const s of [-1, 1]) { const z = s * 44.9; for (const [dy, dz] of [[0.9, 0.7], [-0.7, 0.7], [0.1, 1.9]]) S.bar([-20, 21.6 + dy, z + s * dz], [120, 21.6 + dy, z + s * dz], 0.2, '#8895aa', 0.06, 4); for (let x = -20; x < 120; x += 7) { S.bar([x, 20.9, z + s * 0.7], [x + 3.5, 22.5, z + s * 0.7], 0.11, '#8895aa', 0.05, 3); S.bar([x + 3.5, 22.5, z + s * 0.7], [x + 7, 20.9, z + s * 0.7], 0.11, '#8895aa', 0.05, 3); } for (let x = -63; x <= 63; x += 21) S.bar([50 + x, 22, z + s], [50 + x * 0.96, over(Math.hypot((x * 0.96) / W[0], (z + s * 2) / W[1])) - 1.2, z + s * 2], 0.07, '#5d6a7f', 0, 3); } };
  // Banners from years gone by along the walk behind the ends.
  for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU + 0.078; if (Math.abs(Math.sin(a)) > 0.8) continue; const [x, , z] = ell(a, 0.955, 0), l = Math.hypot(x, z), n = [-x / l, 0, -z / l], t = [-n[2] * 1.7, 0, n[0] * 1.7]; const B = (u, y, o) => [x + t[0] * u + n[0] * o, y, z + t[2] * u + n[2] * o]; for (const [k, c, g, o] of [[1, '#e9eef6', 0.34, 0], [0.86, '#ffffff', -4, 0.12]]) { S.quad(B(-k, 15.8, o), B(k, 15.8, o), B(k, 20.6 + (k < 1 ? -0.25 : 0), o), B(-k, 20.6 + (k < 1 ? -0.25 : 0), o), c, g, n); S.quad(B(-k, 15.8, o), B(0, 14.2 + (1 - k) * 1.6, o), B(k, 15.8, o), B(k, 15.8, o), c, g, n); } for (let q = 0; q < 5; q++) { const h = Math.PI / 2 + q * 1.2566, T = (e, r) => B(Math.cos(h + e) * r * 0.58, 18.1 + Math.sin(h + e) * r, 0.24); S.quad(T(-0.628, 0.38), T(0, 0.95), T(0.628, 0.38), B(0, 18.1, 0.24), '#ffd45a', 0.7, n); } }
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128, 1, true), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uTime: U.uTime, uHome: U.uHome, uHome2: U.uHome2, uShow: U.uShow, uShowCol: U.uShowCol, uPulse: U.uPulse, uMoveK: { value: reduceMotion ? 0 : 1 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vW; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uHome, uHome2, uShowCol; uniform float uTime, uShow, uPulse, uMoveK; varying vec2 vUv; varying vec3 vW;
      void main() {
        float y = vUv.y * ${(Y1 - Y0).toFixed(1)}, u = vUv.x * 84.0, id = floor(u), f = abs(fract(u) - 0.5), w = fwidth(u); float t = uTime * uMoveK;
        float wave = 0.5 + 0.5 * sin(id * 0.5236 + t * 0.55) * sin(id * 0.1496 - t * 0.31), lift = 5.0 + 11.0 * wave;
        vec3 team = mix(uHome, uHome2, step(5.5, mod(id, 6.0))); float m = max(max(team.r, team.g), team.b); team = mix(vec3(0.62, 0.70, 0.82), max(team / max(m, 1e-3), vec3(0.04)), smoothstep(0.015, 0.06, m)); team = mix(team, uShowCol * 1.3, uShow); // (a team in black lights it in white)
        float fin = mix(smoothstep(0.07 + w, 0.07 - w, f), 0.14, clamp(w * 1.6 - 0.4, 0.0, 1.0)) + exp(-f * 13.0) * 0.07, rise = smoothstep(lift, lift * 0.25, y - 2.0) * smoothstep(1.4, 2.0, y);
        vec3 c = vec3(0.015, 0.020, 0.032) * (1.0 - 0.5 * smoothstep(0.46 - w, 0.46 + w, f)); c += team * fin * rise * mix(0.24 + 0.3 * wave, 0.7 + 0.5 * wave, uShow) * uPulse; c += team * exp(-max(y - 2.0, 0.0) * 0.35) * mix(0.022, 0.05, uShow);
        // The halo: a white line, its glow on the wall under it, and a thinner one below.
        float top = ${(Y1 - Y0).toFixed(1)} - 1.6; c += vec3(0.80, 0.90, 1.0) * (smoothstep(0.55, 0.4, abs(y - top)) * 1.5 + exp(-abs(y - top) * 1.1) * 0.12) * mix(1.0, uPulse, 0.7); c += vec3(0.8, 0.9, 1.0) * smoothstep(0.16, 0.1, abs(y - 1.6)) * 0.8;
        gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n
      }` })); wall.scale.set(W[0], Y1 - Y0, W[1]); wall.position.y = (Y0 + Y1) / 2; wall.frustumCulled = false;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 72, 14, 0, TAU, 0, Math.PI / 2), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uHome: U.uHome, uPulse: U.uPulse, uShow: U.uShow, uShowCol: U.uShowCol }, vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uHome, uShowCol; uniform float uPulse, uShow; varying vec3 vP; void main() { float a = atan(vP.z, vP.x) / 6.2831853, k = length(vP.xz), h = vP.y; vec2 g = vec2(a * 84.0, k * 15.0), f = abs(fract(g) - 0.5), w = fwidth(g); w.x = min(w.x, 0.5); float seam = max(smoothstep(0.5 - w.x * 1.5, 0.5, f.x), smoothstep(0.5 - w.y * 1.5, 0.5, f.y)); float panel = fract(sin(dot(floor(g), vec2(12.9, 78.2))) * 437.5); vec3 c = vec3(0.030, 0.040, 0.062) * (0.8 + 0.5 * panel) + vec3(0.02, 0.026, 0.036) * seam; c += vec3(0.30, 0.38, 0.52) * exp(-h * 5.0) * 0.42 * uPulse + mix(uHome, uShowCol, uShow) * exp(-h * 3.0) * 0.05; c += vec3(0.10, 0.13, 0.17) * smoothstep(0.75, 1.0, h); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n }` })); shell.scale.set(W[0], H, W[1]); shell.position.y = Y1; shell.frustumCulled = false;
  const M = landMaterial(U), ribs = solid(R, M), V = turned(solid(S, M), ribs, wall, shell, ground(U, { a: '#2a2f38', b: '#2f353f', walk: '#343b47', size: 140 })); V.lamps = { masts: false, sideY: 21.6, beam: 1.15 }; V.roofing = gantries; V.ribs = ribs; return V;
}

export function buildVenue(kind, U) {
  switch (kind) {
    case 'mountain': return mountain(U);
    case 'haunted': return haunted(U);
    case 'dome': return dome(U);
    case 'seaside': return seaside(U);
    default: return classic(U);
  }
}
