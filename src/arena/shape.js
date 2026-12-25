// The stadium's measurements and the tools its solid parts are built with. Coordinates as in
// stadium3d.js: yards, x along the field (the end lines at -10 and 110), z across it, y up.
import * as THREE from 'three';

export const FIELD_W = 53.3, HALF_W = FIELD_W / 2;
// The wall round the field: straight along the sides and the ends, cut across at the corners, so
// the stands wrap the whole ground and somebody scoring in a corner has a face of crowd behind
// him, not a seam. Listed so that left to right is as seen from the field.
export const WALL_Z = 37, WALL_X0 = -24, WALL_X1 = 124, CUT = 13;
const FOOT = [[WALL_X0 + CUT, -WALL_Z], [WALL_X1 - CUT, -WALL_Z], [WALL_X1, CUT - WALL_Z], [WALL_X1, WALL_Z - CUT], [WALL_X1 - CUT, WALL_Z], [WALL_X0 + CUT, WALL_Z], [WALL_X0, WALL_Z - CUT], [WALL_X0, CUT - WALL_Z]];
// How far an edge of the bowl grows at each end per yard back from the wall, where two meet.
export const MITRE = Math.tan(Math.PI / 8);
let arc = 0;
// Each stretch of wall: where it starts, the way along it (ux, uz) and out of the ground (nx, nz),
// its length, and how far round the ground it starts (at). 0 and 4 are the sides, 2 and 6 the ends.
export const EDGES = FOOT.map(([ax, az], i) => {
  const [bx, bz] = FOOT[(i + 1) % 8], len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  const E = { i, ax, az, len, ux, uz, nx: uz, nz: -ux, at: arc, kind: i % 4 === 0 ? 'side' : i % 4 === 2 ? 'end' : 'corner' };
  arc += len; return E;
});
export const ROUND = arc;
// A point s yards along a stretch of wall and d yards behind it.
export const spot = (E, s, d, y = 0) => [E.ax + E.ux * s + E.nx * d, y, E.az + E.uz * s + E.nz * d];
// How far outside the wall a point is (negative inside it).
export const beyond = (x, z) => Math.max(Math.abs(z) - WALL_Z, WALL_X0 - x, x - WALL_X1, (Math.abs(x - 50) + Math.abs(z) - 98) * Math.SQRT1_2);

// Numbers that look random and come out the same every time.
export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3();
// Everything solid in the arena is collected into a few of these: plain triangles with a color to
// each corner, whose fourth part is how much of it glows by itself (windows, lit signs), so a
// whole stand or a whole sideline is one draw call.
export class Shape {
  constructor() { this.pos = []; this.nor = []; this.col = []; }
  get size() { return this.pos.length / 9; }
  // Four corners in order round the edge, turned to face `toward` (a direction) when given.
  // color: one, or two that run into each other, from the edge between the last corner and the
  // first to the one across from it.
  quad(a, b, c, d, color, glow = 0, toward = null) {
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    if (Math.abs(vx) + Math.abs(vy) + Math.abs(vz) < 1e-6) { vx = c[0] - a[0]; vy = c[1] - a[1]; vz = c[2] - a[2]; }
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const over = toward && nx * toward[0] + ny * toward[1] + nz * toward[2] < 0; if (over) { [b, d] = [d, b]; nx = -nx; ny = -ny; nz = -nz; }
    this.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    const two = Array.isArray(color), one = _c.set(two ? color[0] : color).toArray(), far = two ? _c.set(color[1]).toArray() : one;
    for (const k of over ? [0, 0, 1, 0, 1, 1] : [0, 1, 1, 0, 1, 0]) { this.nor.push(nx, ny, nz); this.col.push(...(k ? far : one), glow); }
    return this;
  }
  // Any three.js geometry, placed: at [x, y, z], turned and scaled.
  add(geo, color, at = [0, 0, 0], rot = null, scale = null, glow = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, N = g.attributes.normal;
    _m.compose(_p.set(...at), rot ? _q.setFromEuler(_e.set(rot[0], rot[1], rot[2], 'YXZ')) : _q.identity(), Array.isArray(scale) ? _s.set(...scale) : _s.setScalar(scale ?? 1));
    const { r, g: gr, b } = _c.set(color);
    for (let i = 0; i < P.count; i++) {
      _n.fromBufferAttribute(P, i).applyMatrix4(_m); this.pos.push(_n.x, _n.y, _n.z);
      _n.fromBufferAttribute(N, i); if (Array.isArray(scale)) _n.divide(_s.set(...scale)); _n.applyQuaternion(_q).normalize(); this.nor.push(_n.x, _n.y, _n.z); this.col.push(r, gr, b, glow);
    }
    if (g !== geo) g.dispose();
    return this;
  }
  box(at, size, color, ry = 0, glow = 0) { return this.add(UNIT, color, at, ry ? [0, ry, 0] : null, size, glow); }
  // A straight round bar from a to b.
  bar(a, b, r, color, glow = 0, sides = 5) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1, g = new THREE.CylinderGeometry(r, r, L, sides, 1, true).toNonIndexed();
    _q.setFromUnitVectors(_s.set(0, 1, 0), _p.set(dx / L, dy / L, dz / L)); _m.makeRotationFromQuaternion(_q); g.applyMatrix4(_m); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    this.add(g, color, [0, 0, 0], null, null, glow); g.dispose(); return this;
  }
  // A cross-section [[yards back, height], ...] drawn along a stretch of wall, from s0 to s1 and
  // mitred into its neighbors by m0 and m1. color: one, or one for each part of the section.
  sweep(E, section, color, { s0 = 0, s1 = E.len, m0 = MITRE, m1 = MITRE, glow = 0, out = false } = {}) {
    const f = out ? 1 : -1, toward = [E.nx * f, 0.35, E.nz * f];
    for (let k = 0; k < section.length - 1; k++) {
      const [d0, y0] = section[k], [d1, y1] = section[k + 1], c = Array.isArray(color) ? color[k] : color; if (!c) continue;
      this.quad(spot(E, s0 - m0 * d0, d0, y0), spot(E, s1 + m1 * d0, d0, y0), spot(E, s1 + m1 * d1, d1, y1), spot(E, s0 - m0 * d1, d1, y1), c, glow, toward);
    }
    return this;
  }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    this.pos = this.nor = this.col = [];
    return new THREE.Mesh(g, material);
  }
}
const UNIT = new THREE.BoxGeometry(1, 1, 1);

// Flat cards with a picture on them (signs, crests, lamp panels), merged like the shapes above:
// each is four corners and the part of the picture [u0, v0, u1, v1] it shows (v0 at its foot).
export class Cards {
  constructor() { this.pos = []; this.uv = []; this.idx = []; }
  // Centered at `at`, w by h, facing the way of yaw ry (0 faces +z), leaning back by tilt.
  card(at, w, h, ry, uv = [0, 0, 1, 1], tilt = 0) {
    const n = this.pos.length / 3; _q.setFromEuler(_e.set(tilt, ry, 0, 'YXZ'));
    for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { _p.set(i * w, j * h, 0).applyQuaternion(_q); this.pos.push(at[0] + _p.x, at[1] + _p.y, at[2] + _p.z); this.uv.push(i < 0 ? uv[0] : uv[2], j < 0 ? uv[1] : uv[3]); }
    this.idx.push(n, n + 1, n + 2, n, n + 2, n + 3); return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.idx); g.computeVertexNormals(); return g;
  }
}
export const FONT = (weight, px) => `${weight} ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
export function dispose(o) { o?.traverse?.((m) => { m.geometry?.dispose(); if (m.material) for (const x of [].concat(m.material)) { x.map?.dispose(); x.dispose(); } }); o?.parent?.remove(o); }
