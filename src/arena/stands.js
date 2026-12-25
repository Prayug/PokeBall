// The building round the field: a ring of seats all the way round, a tall stand on each side with
// a roof that carries the floodlights, a steep end behind each goal with its video board, and
// open corners where the sky, the masts and the country outside show. Each corner has a lit way
// out to the dressing rooms. The same seats stand in every venue; what differs is what the
// building is made of and how it is roofed.
import * as THREE from 'three';
import { Shape, EDGES, MITRE, ROUND, spot, rng } from './shape.js';
import { person } from './sideline.js';

export const ROW_D = 1.05, LOW = 8, AISLE = 15.25, SEAT = 0.62;
export const RIBBON = [7.9, 9.0], DOOR = 3.1; // the LED ring's heights; half the width of a way out
const RING = 0.9 + LOW * ROW_D, WING = MITRE * RING; // where the ring's last row ends, and how far a stand runs past its corner there
const ROOF_Y = 16.6, ROOF_IN = 7.9, ROOF_OUT = 19;

// The rows of seats on a stretch of wall: [yards back from it, height, tier].
export function rowsOf(E) {
  const R = [];
  for (let r = 0; r < LOW; r++) R.push([0.9 + r * ROW_D, 2.2 + r * 0.6, 0]);
  if (E.kind === 'side') for (let r = 0; r < 7; r++) R.push([9.7 + r * ROW_D, 9.35 + r * 0.66, 1]);
  if (E.kind === 'end') for (let r = LOW; r < 14; r++) R.push([0.9 + r * ROW_D, 6.4 + (r - 7) * 0.74, 1]);
  return R;
}
// From where to where along the wall a row runs, given how far back it is.
const reach = (E, d, tier) => { const w = tier ? WING : MITRE * d; return [-w, E.len + w]; };
// The stairways: the same number of seats between them on every stretch.
function stairs(E) { const n = Math.max(1, Math.round(E.len / AISLE)); return E.kind === 'corner' ? [] : Array.from({ length: n + 1 }, (_, i) => (i * E.len) / n); }

// Every seat in the ground: { x, y, z, E, row, tier, at (yards round the ground), k (0..1 how far round) }.
export function seats() {
  const out = [], R = rng(7);
  for (const E of EDGES) rowsOf(E).forEach(([d, y, tier], row) => {
    const [a, b] = reach(E, d + 0.5, tier), ways = stairs(E);
    for (let s = a + 0.35; s < b - 0.3; s += SEAT) {
      if (ways.some((w) => Math.abs(s - w) < 0.85)) continue;
      if (E.kind === 'corner' && row < 3 && Math.abs(s - E.len / 2) < DOOR + 0.6) continue;
      if (R() < (tier ? 0.1 : 0.055)) continue;
      const [x, , z] = spot(E, s + (R() - 0.5) * 0.14, d + 0.5);
      out.push({ x, y, z, E, row, tier, at: E.at + Math.min(E.len, Math.max(0, s)) });
    }
  });
  return out;
}

// Seats take the home team's color (see arenaMaterial: a corner with a negative glow is one).
const SEATS = -1;
export function buildStands(U, material, roofMaterial, look) {
  const S = new Shape(), group = new THREE.Group(), { concrete: C, dark: D, trim } = look;
  const seat = (E, d, y, s0, s1, m0, m1, k) => S.sweep(E, [[d + 0.36, y + 0.05], [d + 0.36, y + 0.4], [d + 0.8, y + 0.43], [d + 0.88, y + 0.86]], k ? ['#9a9a9a', '#ffffff', '#c9c9c9'] : ['#858585', '#dcdcdc', '#b0b0b0'], { s0, s1, m0, m1, glow: SEATS });
  for (const E of EDGES) {
    const rows = rowsOf(E), door = E.kind === 'corner' ? [E.len / 2 - DOOR, E.len / 2 + DOOR] : null;
    // The wall and the walk behind it, cut where the way out is.
    for (const [s0, s1, m0, m1] of door ? [[0, door[0], MITRE, 0], [door[1], E.len, 0, MITRE]] : [[0, E.len, MITRE, MITRE]]) S.sweep(E, [[0, 0], [0, 1.72], [0.34, 1.72], [0.34, 1.6], [0.9, 1.6]], [D, trim, D, C[1]], { s0, s1, m0, m1 });
    rows.forEach(([d, y, tier], r) => {
      const [a, b] = reach(E, 0, tier), m = tier ? 0 : MITRE, prev = r && rows[r - 1][2] === tier ? rows[r - 1][1] : tier ? y - 0.5 : 1.6;
      const runs = door && r < 3 ? [[a, door[0], m, 0], [door[1], b, 0, m]] : [[a, b, m, m]];
      for (const [s0, s1, m0, m1] of runs) S.sweep(E, [[d, prev], [d, y], [d + ROW_D, y]], [C[0], C[1]], { s0, s1, m0, m1 });
      const ways = stairs(E), cuts = door && r < 3 ? [[a, door[0]], [door[1], b]] : ways.length ? [[a, ways[0] - 0.55], ...ways.slice(1).map((w, i) => [ways[i] + 0.55, w - 0.55]), [ways.at(-1) + 0.55, b]] : [[a, b]];
      cuts.forEach(([s0, s1], i) => { if (s1 - s0 > 0.3) seat(E, d, y, s0, s1, i === 0 ? m : 0, i === cuts.length - 1 ? m : 0, (i + (r >> 2)) % 2); });
      for (const w of ways) S.sweep(E, [[d + 0.02, prev], [d + 0.02, y + 0.02], [d + ROW_D * 0.5, y + 0.02], [d + ROW_D * 0.5, y + 0.3], [d + ROW_D, y + 0.3]], ['#6d7580', '#aab2bc', '#6d7580', '#aab2bc'], { s0: w - 0.5, s1: w + 0.5, m0: 0, m1: 0 });
    });
    if (E.kind === 'corner') corner(S, E, look, door); else if (E.kind === 'side') side(S, E, look); else end(S, E, look);
  }
  const mesh = S.mesh(material); mesh.frustumCulled = false; group.add(mesh);
  const R = new Shape(); look.roof?.(R, look); if (R.size) { const m = R.mesh(roofMaterial); m.frustumCulled = false; group.add(m); }
  return { group, triangles: S.size };
}

// The ring's back wall in a corner, and the way out under it.
function corner(S, E, { concrete: C, dark: D, trim, lit }, [a, b]) {
  S.sweep(E, [[RING, 6.4], [RING, RIBBON[1] + 0.25], [RING + 0.7, RIBBON[1] + 0.25]], [D, trim]);
  S.sweep(E, [[RING + 0.7, RIBBON[1] + 0.25], [RING + 0.7, 0]], [C[1]], { out: true });
  const f = [-E.nx, 0, -E.nz], u = [E.ux, 0, E.uz], P = (s, d, y) => spot(E, s, d, y), back = 15, top = 3.35, m = (a + b) / 2;
  // The passage. From the corners of the field you look along one wall of it, so each has a dark
  // foot, a painted band, ribs with a lamp on every one, and the color goes on to the doorway at the
  // far end; the frame at the mouth is closed all round, and the floor and the ceiling run out to it.
  const ry = Math.atan2(f[0], f[2]);
  for (const [s, k] of [[a, 1], [b, -1]]) {
    const in_ = [u[0] * k, 0, u[2] * k], wall = (d0, d1, y0, y1, color, glow, off = 0) => S.quad(P(s + off * k, d0, y0), P(s + off * k, d1, y0), P(s + off * k, d1, y1), P(s + off * k, d0, y1), color, glow, in_);
    [[-0.35, '#f2f2f2'], [4, '#b4b4b4'], [10, '#9a9a9a'], [back, '#d6d6d6']].forEach(([d1, c1], i, all) => { if (i) wall(all[i - 1][0], d1, 1.02, top, [all[i - 1][1], c1], SEATS - 1); });
    wall(-0.35, back, 0, 0.9, ['#3a4658', '#2a3442'], 0.16); wall(-0.35, back, 0.9, 1.02, '#e8edf3', 0.5);
    for (let d = 1.6; d < back - 1; d += 2.6) { S.box(P(s + 0.08 * k, d, top / 2), [0.16, top, 0.3], '#4b586b', ry, 0.14); S.box(P(s + 0.2 * k, d, 2.5), [0.1, 0.42, 0.2], '#ffe6bd', ry, 1.35); wall(d - 0.75, d + 0.75, 1.9, 3.1, '#ffffff', SEATS - 1, 0.01); }
  }
  for (const [d0, d1, c, glow] of [[-0.35, 8, ['#5a6675', '#46515f'], 0.16], [8, back, ['#46515f', '#a2957e'], 0.26]]) S.quad(P(a, d0, 0.02), P(a, d1, 0.02), P(b, d1, 0.02), P(b, d0, 0.02), c, glow, [0, 1, 0]);
  S.quad(P(m - 1.1, -0.35, 0.03), P(m - 1.1, back, 0.03), P(m + 1.1, back, 0.03), P(m + 1.1, -0.35, 0.03), ['#a8a8a8', '#c8c8c8'], SEATS - 1, [0, 1, 0]); S.quad(P(a, -0.35, top), P(b, -0.35, top), P(b, back, top), P(a, back, top), '#2a3442', 0.14, [0, -1, 0]);
  S.quad(P(a, back, 0), P(b, back, 0), P(b, back, top), P(a, back, top), '#55637a', 0.3, f);
  // The doorway: dark round the edge, its two doors standing open.
  { const w = 1.25, h = 2.6, y = back - 0.05, soft = `#${new THREE.Color(lit).multiplyScalar(0.42).getHexString()}`; S.quad(P(m - w - 0.14, back - 0.03, 0), P(m + w + 0.14, back - 0.03, 0), P(m + w + 0.14, back - 0.03, h + 0.14), P(m - w - 0.14, back - 0.03, h + 0.14), '#0c1119', 0.05, f); S.quad(P(m - w, y, 0), P(m - w, y, h), P(m + w, y, h), P(m + w, y, 0), [soft, lit], 0.95, f);
    for (const k of [-1, 1]) S.quad(P(m + k * w, y, 0), P(m + k * (w + 0.42), y - 1.05, 0), P(m + k * (w + 0.42), y - 1.05, h - 0.04), P(m + k * w, y, h - 0.04), ['#8d8573', '#3b4352'], 0.2, [-u[0] * k - f[0] * 0.2, 0, -u[2] * k - f[2] * 0.2]); }
  // Whoever is about, and it is not the same in any two: a steward by the door, somebody on his way
  // out to the field, only the kit cases, two of the staff talking.
  const man = (s, d, turn, o) => { const [x, , z] = P(s, d); person(S, x, z, ry + turn, o); }, chest = (s, d, y, turn = 0) => { S.box(P(s, d, y + 0.36), [1.15, 0.7, 0.7], '#20262f', ry + turn, 0.06); for (const v of [0.03, 0.69]) S.box(P(s, d, y + v), [1.18, 0.05, 0.73], '#9aa5b1', ry + turn, 0.08); };
  switch (EDGES.indexOf(E)) {
    case 1: man(b - 0.75, back - 2.2, 0.35, { shirt: '#ffd23c', pants: '#232b36', pose: 'fold' }); break;
    case 3: man(m + 0.45, 5.6, -0.12, { shirt: '#e9eef3', pants: '#2b3442', skin: '#8d5a38', hat: '#1d2530', pose: 'walk' }); break;
    case 5: chest(a + 0.95, 6.4, 0); chest(a + 0.95, 7.3, 0, 0.06); chest(a + 0.98, 6.5, 0.72, -0.05); break;
    default: man(a + 0.9, 8.2, 1.25, { shirt: '#37506e', pants: '#c9b27c', skin: '#d9a077', pose: 'board' }); man(a + 2, 8.5, -1.5, { shirt: '#c9ced6', pants: '#2b3442', skin: '#67402a', pose: 'hips' });
  }
  for (let i = 0; i < 4; i++) { const d = 2 + i * 3.4; S.quad(P(m - 1.5, d, top - 0.02), P(m + 1.5, d, top - 0.02), P(m + 1.5, d + 0.5, top - 0.02), P(m - 1.5, d + 0.5, top - 0.02), '#e6f0ff', 1.5, [0, -1, 0]); }
  // Outside, the house it comes out through.
  { const s0 = a - 0.7, s1 = b + 0.7, h = 4.3; S.quad(P(s0, 16.1, 0), P(s1, 16.1, 0), P(s1, 16.1, h), P(s0, 16.1, h), C[1], 0, [E.nx, 0, E.nz]); S.quad(P(s0, 9.8, h), P(s1, 9.8, h), P(s1, 16.1, h), P(s0, 16.1, h), C[1], 0, [0, 1, 0]); for (const [s, k] of [[s0, -1], [s1, 1]]) S.quad(P(s, 9.8, 0), P(s, 16.1, 0), P(s, 16.1, h), P(s, 9.8, h), C[0], 0, [u[0] * k, 0, u[2] * k]); } S.quad(P(m - 1.6, 16.14, 0), P(m + 1.6, 16.14, 0), P(m + 1.6, 16.14, 3), P(m - 1.6, 16.14, 3), lit, 0.7, [E.nx, 0, E.nz]);
  // The arch round the mouth, standing a little proud of the wall, and the deck on top of it.
  for (const [s0, s1, y0, y1] of [[a - 0.55, a, 0, top + 0.75], [b, b + 0.55, 0, top + 0.75], [a, b, top, top + 0.75]]) {
    S.quad(P(s0, -0.35, y0), P(s1, -0.35, y0), P(s1, -0.35, y1), P(s0, -0.35, y1), '#f0f0f0', SEATS - 1, f);
    S.quad(P(s0, -0.35, y1), P(s1, -0.35, y1), P(s1, 3.6, y1), P(s0, 3.6, y1), C[1], 0, [0, 1, 0]);
  }
  for (const [s0, s1, y0, y1] of [[a, a + 0.09, 0, top], [b - 0.09, b, 0, top], [a, b, top - 0.09, top]]) S.quad(P(s0, -0.36, y0), P(s1, -0.36, y0), P(s1, -0.36, y1), P(s0, -0.36, y1), '#ffffff', 1.5, f);
  S.quad(P(a - 0.55, -0.35, 0), P(a - 0.55, 3.6, 0), P(a - 0.55, 3.6, top + 0.75), P(a - 0.55, -0.35, top + 0.75), C[0], 0, [-u[0], 0, -u[2]]); S.quad(P(b + 0.55, -0.35, 0), P(b + 0.55, 3.6, 0), P(b + 0.55, 3.6, top + 0.75), P(b + 0.55, -0.35, top + 0.75), C[0], 0, u);
}

// A long side: boxes with their lights on behind the ring's last row, the upper tier's front
// hanging over them, and the building's own back and ends.
function side(S, E, { concrete: C, dark: D, trim, lit, facade }) {
  const a = -WING, b = E.len + WING, o = { m0: 0, m1: 0, s0: a, s1: b };
  S.sweep(E, [[RING, 6.4], [RING + 1.6, 6.4], [RING + 1.6, 9.0]], [C[1], D], o);
  for (let s = 1.2; s < E.len - 3; s += 5.08) S.sweep(E, [[RING + 1.55, 6.9], [RING + 1.55, 8.2]], lit, { ...o, s0: s, s1: s + 3.9, glow: 0.62 });
  S.sweep(E, [[RING - 0.2, RIBBON[0] - 0.12], [RING + 1.6, RIBBON[0] - 0.12]], D, o);
  S.sweep(E, [[RING - 0.2, RIBBON[0] - 0.12], [RING - 0.2, RIBBON[1] + 0.3], [RING + 0.05, RIBBON[1] + 0.3], [RING + 0.05, 8.85], [9.7, 8.85]], [D, trim, D, C[1]], o);
  S.sweep(E, [[17.05, 13.3], [17.05, 15.0]], C[0], o);
  // Outside: a plinth, a band of glass that is lit after dark, and ribs down the wall.
  S.sweep(E, [[17.6, 15.2], [18.6, 9.2]], facade[0], { ...o, out: true }); S.sweep(E, [[18.6, 9.2], [18.6, 7.4]], lit, { ...o, out: true, glow: 0.3 }); S.sweep(E, [[18.6, 7.4], [19.2, 3.4]], facade[1], { ...o, out: true }); S.sweep(E, [[19.2, 3.4], [19.2, 0]], lit, { ...o, out: true, glow: 0.14 });
  for (let s = a + 0.4; s <= b; s += (b - a - 0.8) / 18) S.sweep(E, [[17.8, 15.4], [19.7, 9.4], [20.1, 0]], facade[2], { s0: s - 0.35, s1: s + 0.35, m0: 0, m1: 0, out: true });
  for (const [s, k] of [[a, -1], [b, 1]]) {
    const P = (d, y) => spot(E, s, d, y), to = [E.ux * k, 0, E.uz * k];
    S.quad(P(RING - 0.2, 0), P(19.2, 0), P(18.6, 9.2), P(RING - 0.2, 9.2), facade[1], 0, to); S.quad(P(RING - 0.2, 9.2), P(18.6, 9.2), P(17.6, 15), P(16, 15), facade[0], 0, to);
  }
}

// Behind a goal: the crest of the end with its railing, the board's own frame, and its back.
function end(S, E, { concrete: C, dark: D, trim, lit, facade, steel: T }) {
  const a = -WING, b = E.len + WING, o = { m0: 0, m1: 0, s0: a, s1: b }, top = 6.4 + 6 * 0.74, d = 0.9 + 14 * ROW_D;
  S.sweep(E, [[d, top], [d, top + 2.9], [d + 0.8, top + 2.9]], [D, trim], o);
  S.sweep(E, [[d + 0.8, top + 2.9], [d + 1.4, 8.4]], facade[0], { ...o, out: true }); S.sweep(E, [[d + 1.4, 8.4], [d + 1.4, 6.8]], lit, { ...o, out: true, glow: 0.3 }); S.sweep(E, [[d + 1.4, 6.8], [d + 2, 0]], facade[1], { ...o, out: true });
  for (let s = a + 0.4; s <= b; s += (b - a - 0.8) / 8) S.sweep(E, [[d + 0.9, top + 3], [d + 2.3, 8.4], [d + 2.8, 0]], facade[2], { s0: s - 0.35, s1: s + 0.35, m0: 0, m1: 0, out: true });
  const rows = rowsOf(E).filter((r) => r[2]);
  for (const [s, k] of [[a, -1], [b, 1]]) {
    const P = (q, y) => spot(E, s, q, y), to = [E.ux * k, 0, E.uz * k];
    for (const [q, y] of rows) S.quad(P(q, 0), P(q + ROW_D, 0), P(q + ROW_D, y + 0.9), P(q, y + 0.9), facade[1], 0, to);
    S.quad(P(d, 0), P(d + 2, 0), P(d + 0.8, top + 2.9), P(d, top + 2.9), facade[0], 0, to);
  }
  // The legs the board stands on, braced behind.
  for (const s of [E.len / 2 - 13, E.len / 2 + 13]) { S.bar(spot(E, s, d + 1.6, 0), spot(E, s, d + 1.6, 25), 0.42, T); S.bar(spot(E, s, d + 7, 0), spot(E, s, d + 1.8, 21), 0.28, T); }
  S.bar(spot(E, E.len / 2 - 13, d + 1.6, 12), spot(E, E.len / 2 + 13, d + 1.6, 24), 0.18, T); S.bar(spot(E, E.len / 2 + 13, d + 1.6, 12), spot(E, E.len / 2 - 13, d + 1.6, 24), 0.18, T);
}

// ---------- roofs ----------
// Where lamps hang: the front edge of the side roofs, a tower either side of each board, and the
// tall masts out in the corners. Listed as banks (see Lamps): place, yaw, size, and the pool of
// light each one leaves on the field.
export function banksOf({ side = true, towers = true, masts = true, sideY = ROOF_Y + 0.65, power = 1, beam = 1 } = {}) {
  const B = [];
  if (side) for (const E of [EDGES[0], EDGES[4]]) for (let i = 0; i < 7; i++) {
    const s = -1.5 + ((E.len + 3) * i) / 6, [x, , z] = spot(E, s, ROOF_IN - 0.35), f = -Math.sign(z);
    B.push({ at: [x, sideY, z], ry: f > 0 ? 0 : Math.PI, tilt: 0.36, w: 9.2, h: 1.55, tx: 50 + (x - 50) * 0.92, tz: f * 5, rx: 9.5, rz: 21, k: 1, glare: 9.5, beam: beam * 0.95, power });
  }
  if (towers) for (const E of [EDGES[2], EDGES[6]]) for (const s of [-2.2, E.len + 2.2]) {
    const [x, , z] = spot(E, s, 16.6), f = -Math.sign(x - 50);
    for (const y of [17.6, 20.2]) B.push({ at: [x, y, z], ry: Math.atan2(f * 60, -z * 0.7), tilt: 0.3, w: 6.4, h: 2.1, tx: x + f * 42, tz: z * 0.45, rx: 17, rz: 13, k: y > 18 ? 0.55 : 0, glare: 9.5, beam: y > 18 ? beam * 0.8 : 0, power });
  }
  if (masts) for (const x of [-37, 137]) for (const z of [-51, 51]) {
    const ry = Math.atan2(50 - x, -z), f = Math.sign(50 - x);
    B.push({ at: [x, 39, z], ry, tilt: 0.42, w: 12.5, h: 6.4, tx: x + f * 56, tz: z * 0.3, rx: 20, rz: 16, k: 0.4, glare: 24, beam: beam * 0.85, spread: 1.7, power });
    B.push({ at: [x, 21.4, z], ry, tilt: 0.3, w: 7.6, h: 1.7, tx: x + f * 50, tz: 0, rx: 1, rz: 1, k: 0, glare: 9, beam: 0, power });
  }
  return B;
}
// The steel under the towers and the masts.
export function frames(R, { steel: T, dark: D }, { towers = true, masts = true } = {}) {
  if (towers) for (const E of [EDGES[2], EDGES[6]]) for (const s of [-2.2, E.len + 2.2]) { lattice(R, spot(E, s, 17.4), 22, 0.95, T); for (const y of [17.6, 20.2]) { const [x, , z] = spot(E, s, 16.95, y); R.add(BOX, D, [x, y, z], [0, Math.atan2(-Math.sign(x - 50) * 60, -z * 0.7), 0], [6.9, 2.5, 0.35]); } }
  if (masts) for (const x of [-37, 137]) for (const z of [-51, 51]) { const ry = Math.atan2(50 - x, -z), k = 1.2 / Math.hypot(50 - x, z); lattice(R, [x - (50 - x) * k, 0, z + z * k], 42, 1.5, T); for (const [y, w, h] of [[39, 13.3, 7], [21.4, 8, 2.1]]) R.add(BOX, D, [x - (50 - x) * k * 0.45, y, z + z * k * 0.45], [0.42, ry, 0], [w, h, 0.4]); }
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
// A braced mast of four legs, narrowing as it goes up.
export function lattice(S, [x, , z], h, w, color, y0 = 0) {
  const at = (k, y) => { const f = w * (1.25 - 0.55 * (y - y0) / h); return [x + (k & 1 ? f : -f), y, z + (k & 2 ? f : -f)]; }, n = Math.max(3, Math.round(h / (w * 4)));
  for (let k = 0; k < 4; k++) S.bar(at(k, y0), at(k, y0 + h), 0.13 * Math.sqrt(w), color, 0, 4);
  for (let i = 0; i < n; i++) { const a = y0 + (h * i) / n, b = y0 + (h * (i + 1)) / n; for (const [p, q] of [[0, 1], [1, 3], [3, 2], [2, 0]]) S.bar(i % 2 ? at(q, a) : at(p, a), i % 2 ? at(p, b) : at(q, b), 0.07 * Math.sqrt(w), color, 0, 3); }
}

// The classic roof: a slim deck held out over the seats by raking trusses, its front edge lit.
export function trussRoof(R, { steel: T, dark: D, roofTop, under }) {
  for (const E of [EDGES[0], EDGES[4]]) {
    const a = -WING - 0.8, b = E.len + WING + 0.8, o = { m0: 0, m1: 0, s0: a, s1: b };
    // Its underside, which the lit field throws a little light back on, and a line of light along the edge.
    R.sweep(E, [[ROOF_IN, ROOF_Y - 0.45], [ROOF_OUT, ROOF_Y - 1.7]], under, { ...o, glow: 0.1 }); flip(R, 2); R.sweep(E, [[ROOF_IN - 0.03, ROOF_Y - 0.44], [ROOF_IN - 0.03, ROOF_Y - 0.26]], '#a9d0ff', { ...o, glow: 1.5 });
    R.sweep(E, [[ROOF_IN, ROOF_Y - 0.45], [ROOF_IN, ROOF_Y + 1.6]], D, o); R.sweep(E, [[ROOF_IN + 0.35, ROOF_Y + 1.6], [ROOF_IN + 0.6, ROOF_Y + 0.1], [ROOF_OUT, ROOF_Y - 1.1], [ROOF_OUT, ROOF_Y - 1.7]], [D, roofTop, T], { ...o, out: true });
    R.sweep(E, [[ROOF_IN, ROOF_Y + 1.6], [ROOF_IN + 0.35, ROOF_Y + 1.6]], T, o);
    for (const s of [a, b]) R.quad(spot(E, s, ROOF_IN, ROOF_Y - 0.45), spot(E, s, ROOF_OUT, ROOF_Y - 1.7), spot(E, s, ROOF_OUT, ROOF_Y - 1.1), spot(E, s, ROOF_IN, ROOF_Y + 1.6), T, 0, [E.ux * (s < 0 ? -1 : 1), 0, E.uz * (s < 0 ? -1 : 1)]);
    for (let i = 0; i <= 8; i++) {
      const s = a + 0.9 + ((b - a - 1.8) * i) / 8;
      R.bar(spot(E, s, 18.6, 0), spot(E, s, 18.6, 24), 0.32, T); R.bar(spot(E, s, 18.6, 24), spot(E, s, ROOF_IN + 0.8, ROOF_Y + 0.9), 0.11, T, 0, 4); R.bar(spot(E, s, 18.6, 24), spot(E, s, 13.6, ROOF_Y - 0.2), 0.09, T, 0, 4); R.bar(spot(E, s, 18.6, 24), spot(E, s, 22.5, 0), 0.1, T, 0, 4);
      R.sweep(E, [[ROOF_IN + 0.3, ROOF_Y - 0.98], [18.6, ROOF_Y - 2.2]], under, { ...o, s0: s - 0.22, s1: s + 0.22, glow: 0.05 }); flip(R, 2);
    }
  }
}
// The last n quads turned over, for the undersides of things (a sweep faces up or out).
export function flip(S, n = 1) {
  const L = S.pos.length; for (let i = L - n * 9; i < L; i += 9) if (i >= 0) { for (let c = 0; c < 3; c++) { const t = S.pos[i + 3 + c]; S.pos[i + 3 + c] = S.pos[i + 6 + c]; S.pos[i + 6 + c] = t; } for (let c = 0; c < 9; c++) S.nor[i + c] *= -1; }
}
export const ROOF = { y: ROOF_Y, in: ROOF_IN, out: ROOF_OUT, wing: WING, ring: RING };

// ---------- the LED ring ----------
// One strip of screen: along the wall, or round the bowl at the height of the boxes and over the
// crest of each end. u runs round the ground in yards, so a picture passes from one stretch to the
// next; `blur` strips are the light it throws on the air and the concrete round it.
function strip(list, repeat) {
  const pos = [], uv = [], idx = [];
  for (const { E, d, y0, y1, m = MITRE, s0 = 0, s1 = E.len, at = E.at, grow = 0, u = null } of list) {
    const n = pos.length / 3, a = s0 - m * d, b = s1 + m * d;
    pos.push(...spot(E, a, d, y0 - grow), ...spot(E, b, d, y0 - grow), ...spot(E, b, d, y1 + grow), ...spot(E, a, d, y1 + grow));
    const v = grow / (y1 - y0), [ua, ub] = u ?? [(at + s0) / repeat, (at + s1) / repeat]; uv.push(ua, -v, ub, -v, ub, 1 + v, ua, 1 + v); idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
export const WALL_REPEAT = ROUND / 7, RING_REPEAT = ROUND / 5;
// The names over the ways out are a piece of the same picture as the boards along the wall: which
// piece at the right end and at the left. The home screen paints that picture in four parts of its
// own, the game's name first.
export const NAMES = { game: [[0.6707, 0.8293], [0.004, 0.1627]], menu: [[0.0457, 0.2043], [0.0457, 0.2043]] };
export function rename(meshes, names) { const { uv } = strip(wallStrips(names), WALL_REPEAT).attributes; for (const m of meshes) { const A = m.geometry.attributes.uv; for (let i = 0; i < A.count; i++) A.setX(i, uv.getX(i)); A.needsUpdate = true; } }
export function wallStrips(names = NAMES.game) {
  const L = [];
  for (const E of EDGES) {
    for (const [s0, s1] of E.kind === 'corner' ? [[0, E.len / 2 - DOOR - 0.6], [E.len / 2 + DOOR + 0.6, E.len]] : [[0, E.len]]) L.push({ E, d: -0.06, y0: 0.14, y1: 1.5, m: 0, s0, s1 });
    // Over each way out, the name of the team that uses it.
    if (E.kind === 'corner') L.push({ E, d: -0.42, y0: 3.4, y1: 4.04, m: 0, s0: E.len / 2 - DOOR, s1: E.len / 2 + DOOR, u: names[E.i > 4 ? 1 : 0] });
  }
  return L;
}
export function ringStrips() {
  const L = [], y0 = RIBBON[0], y1 = RIBBON[1], top = 6.4 + 6 * 0.74;
  for (const E of EDGES) {
    if (E.kind === 'side') L.push({ E, d: RING - 0.26, y0, y1, m: 0, s0: -WING, s1: E.len + WING, u: [E.at / RING_REPEAT, (E.at + E.len) / RING_REPEAT] });
    else if (E.kind === 'corner') L.push({ E, d: RING - 0.06, y0, y1 });
    else L.push({ E, d: 0.9 + 14 * ROW_D - 0.06, y0: top + 1.62, y1: top + 2.72, m: 0, s0: -WING, s1: E.len + WING, u: [E.at / RING_REPEAT, (E.at + E.len) / RING_REPEAT] });
  }
  return L;
}
export function ledMaterial(U, tex, { glow = 1, fog = true } = {}) {
  const uni = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: tex }, uShift: { value: 0 }, uLevel: { value: glow }, uNight: U.uNight, uPulse: U.uPulse, uShow: U.uShow, uShowCol: U.uShowCol, uTime: U.uTime };
  return new THREE.ShaderMaterial({ uniforms: uni, fog, vertexShader: '#include <fog_pars_vertex>\nvarying vec2 vUv; void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n }',
    fragmentShader: `#include <fog_pars_fragment>
      uniform sampler2D map; uniform float uShift, uLevel, uNight, uShow, uTime; uniform vec3 uShowCol; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(map, vec2(vUv.x + uShift, vUv.y)).rgb;
        // The light show runs a bright band round the ring.
        c = mix(c, uShowCol * (0.35 + 0.9 * smoothstep(0.55, 1.0, sin((vUv.x * 5.0 - uTime * 1.4) * 6.2831))), uShow * 0.55);
        c *= uLevel * mix(0.78, 1.25, uNight);
        // Too bright for the lens: the brightest parts wash out toward white.
        float over = max(max(c.r, c.g), c.b) - 1.0; c += max(over, 0.0) * 0.5;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }` });
}
export function haloMaterial(U, tex, level = 1) {
  return new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, uShift: { value: 0 }, uLevel: { value: level }, uNight: U.uNight, uShow: U.uShow, uShowCol: U.uShowCol }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; varying float vD; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform sampler2D map; uniform float uShift, uLevel, uNight, uShow; uniform vec3 uShowCol; varying vec2 vUv; varying float vD;
      void main() {
        float out_ = max(max(-vUv.y, vUv.y - 1.0), 0.0); vec3 c = textureLod(map, vec2(vUv.x + uShift, 0.5), 5.0).rgb; c = mix(c, uShowCol, uShow * 0.5);
        gl_FragColor = vec4(c * exp(-out_ * 2.6) * (1.0 - smoothstep(1.2, 1.9, out_)) * uLevel * uNight * 0.55, 1.0); }` });
}
export function stripMesh(list, repeat, material) { const m = new THREE.Mesh(strip(list, repeat), material); m.frustumCulled = false; return m; }
