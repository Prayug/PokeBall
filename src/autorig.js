// Skeletons for the models that come without one.
//
// A third of the 3D models (Snorlax, Hypno, Hitmonlee, Ursaring, Throh, ...) are bare meshes:
// nothing to bend, so they stood in one pose all game, many of them in the T-pose they were
// modelled in. This builds each of them a skeleton from the shape of the mesh and skins the
// mesh to it, so model3d.js animates them like any rigged model (it recognizes the bones by
// name: LThigh, LArm, Spine, Head, Tail1, ...).
//
// The shape is read from the vertices, in horizontal slices from the feet up:
//   legs     the slices near the ground where the body splits in two to the sides (and, for
//            a four-legged body, front to back as well), up to where it joins
//   arms     a band of slices much wider than the torso around it (arms held out, or the
//            T-pose), from the shoulder out; a flying species' band is its wings
//   neck     the narrowest slice between the shoulders and the top of the head, if the body
//            narrows there at all (otherwise the top quarter is the head)
//   tail     whatever reaches well behind the body's core
// and each vertex is weighted to the bones by smooth falloffs between those regions, so the
// joints bend instead of tearing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const q = (a, f) => a[Math.min(a.length - 1, Math.max(0, Math.floor(f * (a.length - 1))))];

// Floats: the exports quantize positions to 16 bits, which cannot hold a baked transform.
function floatAttr(a, size) {
  const out = new Float32Array(a.count * size);
  const get = [a.getX, a.getY, a.getZ, a.getW];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) out[i * size + c] = get[c].call(a, i);
  return new THREE.BufferAttribute(out, size);
}

// A second look for the legs of a body whose lowest slices do not simply split in two: a tail that
// drags on the turf between them (Kabutops, Rhyperior), a hand or a pipe that reaches the ground
// (Garbodor), a skirt of fur (Shaymin). Each slice falls into separate patches of surface; legs are
// two patches of about the same size standing opposite each other, followed up from the ground for
// as long as they stay apart from everything else. Returns their middle and size in model units,
// with a front and a hind pair when there are two of them, or null.
function columns(P, cx, cz, y0, H) {
  const NS = 40, C = H * 0.03, cells = Array.from({ length: NS }, () => new Map());
  for (let i = 0; i < P.length; i += 3) {
    const k = Math.floor(((P[i + 1] - y0) / H) * NS); if (k < 0 || k >= NS * 0.45) continue;
    const a = Math.round((P[i] - cx) / C), b = Math.round((P[i + 2] - cz) / C); cells[k].set(a * 4096 + b, [a, b]);
  }
  const patches = cells.map((m) => {
    const out = [], left = new Set(m.keys());
    for (const start of m.keys()) {
      if (!left.delete(start)) continue;
      const stack = [start], p = { n: 0, x: 0, z: 0, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      while (stack.length) {
        const [a, b] = m.get(stack.pop()); p.n++; p.x0 = Math.min(p.x0, a); p.x1 = Math.max(p.x1, a); p.z0 = Math.min(p.z0, b); p.z1 = Math.max(p.z1, b);
        for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const c = (a + u) * 4096 + b + v; if (left.delete(c)) stack.push(c); }
      }
      if (p.n >= 3) out.push({ x: ((p.x0 + p.x1) / 2) * C, z: ((p.z0 + p.z1) / 2) * C, w: (p.x1 - p.x0 + 1) * C, d: (p.z1 - p.z0 + 1) * C });
    }
    return out;
  });
  const pairs = (list) => {
    const out = [];
    for (const l of list) if (l.x > 0) for (const r of list) {
      const size = Math.max(l.w, l.d) / Math.max(r.w, r.d);
      if (r.x < 0 && Math.abs(l.x + r.x) < H * 0.14 && Math.abs(l.z - r.z) < H * 0.14 && size > 0.5 && size < 2 && Math.max(l.w, r.w) < H * 0.5 && l.x - r.x > H * 0.05) out.push({ x: (l.x - r.x) / 2, z: (l.z + r.z) / 2, r: (l.w + r.w + l.d + r.d) / 8, off: Math.abs(l.x + r.x) + Math.abs(l.z - r.z) });
    }
    return out.sort((a, b) => a.off - b.off);
  };
  const follow = (from, k0) => { let at = from, k = k0 + 1, x = from.x, z = from.z, r = from.r, n = 1; for (; k < NS * 0.45; k++) { const next = pairs(patches[k]).find((p) => Math.abs(p.x - at.x) < H * 0.08 && Math.abs(p.z - at.z) < H * 0.1 && p.r < from.r * 1.8); if (!next) break; at = next; x += at.x; z += at.z; r = Math.max(r, at.r); n++; } return { x: x / n, z: z / n, r, k }; };
  // From the ground up (one foot may stand a little higher than the other), the tallest pair wins.
  const found = [];
  for (let k = 0; k < 2; k++) for (const p of pairs(patches[k])) if (!found.some((f) => Math.abs(f.x - p.x) < H * 0.12 && Math.abs(f.z - p.z) < H * 0.15)) found.push(follow(p, k));
  const tall = found.filter((f) => f.k >= NS * 0.1).sort((a, b) => b.k - a.k);
  if (!tall.length) return null;
  const one = tall[0], two = tall.find((f) => Math.abs(f.z - one.z) > H * 0.28 && Math.abs(f.x - one.x) < H * 0.2);
  return { x: two ? (one.x + two.x) / 2 : one.x, r: two ? Math.max(one.r, two.r) : one.r, top: (Math.min(one.k, two?.k ?? NS) / NS) * H, z: one.z, front: two ? Math.max(one.z, two.z) : null, back: two ? Math.min(one.z, two.z) : null };
}

// Of all that reaches out behind a body on two legs, what is its tail: the part that hangs together with
// the far end, from where it is thinner than a back on. A hump, a hood or a shell that reaches as far
// back at another height stays with the body: it was pulled up into a cone when the tail moved, and
// Dusknoir, Falinks and Melmetal lay on their bellies like tents. (Nor is a short one that high up on
// him one: Mandibuzz's crest and Hariyama's knot of hair go with the head.)
function onlyTail(P, tail, cz, y0, H, neckY) {
  const N = 10, B = 44, at = (dz) => Math.floor(((dz - tail.z0) / (tail.z1 - tail.z0)) * N), sl = Array.from({ length: N }, () => new Uint16Array(B));
  for (let i = 0; i < P.length; i += 3) { const k = at(P[i + 2] - cz); if (k >= 0) sl[Math.min(N - 1, k)][Math.min(B - 1, Math.max(0, Math.floor(((P[i + 1] - y0) / H) * 40)))]++; }
  // The heights each slice is filled at, in one piece each (a hole of one step does not part them).
  const runs = sl.map((s) => { const out = []; let c = null; for (let b = 0; b < B; b++) if (s[b]) { if (c && b - c[1] < 3) { c[1] = b; c[2] += s[b]; } else out.push((c = [b, b, s[b]])); } return out; });
  const own = Array(N); let near = [...runs[N - 1]].sort((a, b) => b[2] - a[2]).slice(0, 1);
  for (let k = N - 1; k >= 0; k--) { own[k] = runs[k].filter((r) => near.some((n) => r[0] <= n[1] + 1 && r[1] >= n[0] - 1)); if (own[k].length) near = own[k]; }
  let k = 0; while (k < N && own[k].reduce((t, r) => t + r[1] - r[0] + 1, 0) >= 16) k++;
  const step = (tail.z1 - tail.z0) / N, z0 = tail.z0 + step * k;
  const up = (b) => y0 + (b / 40) * H, long = z0 - tail.z1, y = own[k]?.length ? up((own[k][0][0] + own[k][own[k].length - 1][1] + 1) / 2) : null;
  if (y === null || long < H * 0.12 || (long < H * 0.45 && y > neckY - H * 0.06)) return null;
  return { z0, z1: tail.z1, y, step, own: own.slice(k).map((l) => l.map((r) => [up(r[0]), up(r[1] + 1)])) };
}
const offTail = (T, dz, y) => { let d = Infinity; for (const [lo, hi] of T.own[Math.min(T.own.length - 1, Math.max(0, Math.floor((dz - T.z0) / T.step)))]) d = Math.min(d, Math.max(lo - y, y - hi, 0)); return d; };

// The body plan from the vertices (model space): see the top of the file.
export function analyse(P, flying, forceQuad = false, hand = null, arms = true) {
  const n = P.length / 3;
  const [xs, ys, zs] = [0, 1, 2].map((c) => { const a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = P[i * 3 + c]; return a.sort(); });
  const y0 = ys[0], H = Math.max(1e-6, q(ys, 0.995) - y0);
  const cx = (q(xs, 0.1) + q(xs, 0.9)) / 2, cz = (q(zs, 0.1) + q(zs, 0.9)) / 2;
  const W = q(xs, 0.99) - q(xs, 0.01), D = q(zs, 0.99) - q(zs, 0.01);
  const coreBack = cz - q(zs, 0.12), coreFront = q(zs, 0.88) - cz;
  // Slices.
  const NS = 40, sl = Array.from({ length: NS }, () => ({ dx: [], dz: [] }));
  for (let i = 0; i < n; i++) {
    const k = Math.min(NS - 1, Math.max(0, Math.floor(((P[i * 3 + 1] - y0) / H) * NS)));
    sl[k].dx.push(P[i * 3] - cx); sl[k].dz.push(P[i * 3 + 2] - cz);
  }
  const hw = sl.map((s) => { if (s.dx.length < 3) return 0; const a = s.dx.map(Math.abs).sort((m, k) => m - k); return q(a, 0.97); });
  // Split to the sides: points on both sides, (almost) none in a band around the middle.
  const splitX = (s, gap) => { if (s.dx.length < 6) return false; let l = 0, r = 0, mid = 0; for (const d of s.dx) { if (Math.abs(d) < gap) mid++; else if (d > 0) l++; else r++; } return mid <= s.dx.length * 0.01 && l > 2 && r > 2; };
  const splitZ = (s, gap) => { if (s.dz.length < 6) return false; let f = 0, b = 0, mid = 0; for (const d of s.dz) { if (Math.abs(d) < gap) mid++; else if (d > 0) f++; else b++; } return mid <= s.dz.length * 0.03 && f > 2 && b > 2; };
  let legK = 0;
  while (legK < NS * 0.5 && splitX(sl[legK], H * 0.008)) legK++;
  // Four legs whose left and right stand close together (or a mane hangs between them):
  // the ground slices still split front to back.
  let zOnly = false;
  if (legK < NS * 0.04 && D > H * 0.9) {
    let k = 0;
    while (k < NS * 0.5 && splitZ(sl[k], D * 0.05)) k++;
    if (k >= NS * 0.08) { legK = k; zOnly = true; }
  }
  let legTop = (legK / NS) * H, col = null;
  let legs = legTop >= H * 0.04 && hand !== false;
  if (hand) col = { x: hand.x * H, r: hand.r * H, z: hand.z * H, top: hand.top * H };
  else if (!legs && !flying && hand !== false) col = columns(P, cx, cz, y0, H);
  if (col) { legs = true; legTop = col.top; }
  // Four legs: the leg slices split front to back too, and the body is longer than tall.
  let quad = zOnly;
  if (col) quad = !!col.front;
  else if (legs && !zOnly) {
    let zk = 0;
    for (let k = 0; k < legK; k++) if (splitZ(sl[k], D * 0.08)) zk++;
    quad = (zk >= legK * 0.6 && D > H * 0.75) || forceQuad;
  }
  if (!legs) legTop = H * 0.3;
  // Torso width: a low percentile of the slice widths above the legs, so arms held out and
  // the T-pose do not count.
  const torsoK = []; for (let k = Math.ceil(legTop / H * NS); k < NS * 0.92; k++) if (hw[k] > 0) torsoK.push(hw[k]);
  torsoK.sort((m, k) => m - k);
  // (Fists as tall as the rest of him leave no slice to tell the body by: Crabominable's arms are
  // measured by hand, as the legs above are. w: half the body's width, y: how high the arms are,
  // reach: how far out the hands, half: half as thick as they are at the shoulder, all in body
  // heights. Without half, all that is further out than the body is arm.)
  const byHand = arms?.reach ? arms : null, wT = byHand ? byHand.w * H : Math.max(H * 0.04, q(torsoK, 0.3) || W * 0.3);
  // Arms (or wings): the widest run of slices well wider than the torso, above the legs.
  let arm = byHand ? { y: y0 + byHand.y * H, half: byHand.half && byHand.half * H, reach: byHand.reach * H, wing: false } : null;
  if (!quad && arms && !byHand) {
    let best = null, cur = null;
    for (let k = Math.ceil((legTop / H + 0.08) * NS); k < NS * 0.94; k++) {
      if (hw[k] > wT * 1.45) { if (!cur) cur = { a: k, b: k, reach: 0, sum: 0, wy: 0 }; cur.b = k; cur.reach = Math.max(cur.reach, hw[k]); cur.sum += hw[k] - wT; cur.wy += (hw[k] - wT) * k; }
      else if (cur) { if (!best || cur.reach > best.reach) best = cur; cur = null; }
    }
    if (cur && (!best || cur.reach > best.reach)) best = cur;
    if (best && best.reach > wT * 1.7) {
      const ky = best.wy / best.sum;
      arm = { y: y0 + ((ky + 0.5) / NS) * H, half: Math.max(H * 0.06, ((best.b - best.a + 1) / NS) * H * 0.5), reach: best.reach, wing: flying };
    }
  }
  // The neck: the narrowest slice between the shoulders and the top, if it is clearly narrower.
  const kFrom = Math.ceil(Math.max(legTop / H + 0.15, arm ? (arm.y - y0) / H + 0.03 : 0.45) * NS), kTo = Math.floor(NS * 0.9);
  let neckY = y0 + H * 0.72;
  if (kFrom < kTo) {
    let kMin = -1, wMin = Infinity;
    for (let k = kFrom; k <= kTo; k++) if (hw[k] > 0 && hw[k] < wMin) { wMin = hw[k]; kMin = k; }
    const below = hw.slice(Math.ceil(legTop / H * NS), kMin).filter((w) => w > 0);
    const above = hw.slice(kMin + 1, NS).filter((w) => w > 0);
    if (kMin > 0 && below.length && above.length && wMin < Math.max(...below) * 0.8 && wMin < Math.max(...above) * 0.85) neckY = y0 + ((kMin + 0.5) / NS) * H;
    else if (arm) neckY = Math.max(neckY, arm.y + (arm.half ?? 0));
  }
  // Leg spacing and the knees.
  let legX = wT * 0.5;
  if (col) legX = col.x;
  else if (legs) {
    const a = []; for (let k = 0; k < legK; k++) for (const d of sl[k].dx) a.push(Math.abs(d));
    a.sort((m, k) => m - k); legX = Math.max(wT * 0.2, q(a, 0.5));
  }
  // The front pair and the hind pair stand on either side of the widest gap along the body, which
  // is not always the middle of the mesh (Suicune's ribbons and mane reach far behind it).
  let frontZ = coreFront * 0.6, backZ = -coreBack * 0.6, midZ = 0;
  if (col?.front) { frontZ = col.front; backZ = col.back; midZ = (frontZ + backZ) / 2; }
  else if (quad) {
    const d = []; for (let k = 0; k < legK; k++) d.push(...sl[k].dz);
    d.sort((m, k) => m - k);
    let gap = 0;
    for (let i = Math.floor(d.length * 0.15); i < d.length * 0.85; i++) if (d[i + 1] - d[i] > gap) { gap = d[i + 1] - d[i]; midZ = (d[i] + d[i + 1]) / 2; }
    const f = d.filter((z) => z > midZ), b = d.filter((z) => z <= midZ);
    if (f.length) frontZ = q(f, 0.5); if (b.length) backZ = q(b, 0.5);
  }
  // A tail: enough of the mesh well behind the core, off the ground.
  // (Or where it is said to begin: Ambipom's two, a hand on each, are more than half of its mesh.)
  let tail = hand?.tail ? { z0: hand.tail * H, z1: q(zs, 0.002) - cz, y: y0 + H * 0.3, said: true } : null;
  if (!tail) {
    let cnt = 0, far = 0;
    for (let i = 0; i < n; i++) { const dz = P[i * 3 + 2] - cz, y = P[i * 3 + 1] - y0; if (dz < -Math.max(coreBack * 1.5, H * 0.12) && y > legTop * 0.5) { cnt++; far = Math.min(far, dz); } }
    if (cnt > n * 0.02 && -far > Math.max(coreBack * 2, H * 0.25)) tail = { z0: -coreBack * 1.05, z1: far, y: y0 + Math.max(legTop, H * 0.3) };
    if (tail && !quad) tail = onlyTail(P, tail, cz, y0, H, neckY);
  }
  return { y0, H, cx, cz, W, D, legs, quad, legTop: y0 + legTop, legX, legR: col?.r ?? 0, legZ: col?.z ?? 0, frontZ, backZ, midZ, wT, arm, neckY, tail };
}

// A four-legged body whose legs the slices cannot tell from its tusks, belly, shell or beard
// (Mamoswine, Hippowdon, Torkoal): where they stand is measured by hand (modelfix.js, legs).
// x: how far out from the middle, r: how thick, top: where they join the body, in body heights;
// back, front, head, tail: how far along the body from its hind end the legs, the neck and the
// root of a tail are, in body lengths.
export function planned(P, legs) {
  const ys = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { const c = i % 3; lo[c] = Math.min(lo[c], P[i]); hi[c] = Math.max(hi[c], P[i]); if (c === 1) ys.push(P[i]); }
  ys.sort((a, b) => a - b);
  const y0 = lo[1], H = q(ys, 0.995) - y0, at = (u) => lo[2] + (hi[2] - lo[2]) * u, cz = (at(legs.back) + at(legs.front)) / 2;
  return { plan: true, y0, H, cx: (lo[0] + hi[0]) / 2, cz, W: hi[0] - lo[0], D: hi[2] - lo[2], legs: true, quad: true, legTop: y0 + legs.top * H, legX: legs.x * H, legR: legs.r * H, frontZ: at(legs.front) - cz, backZ: at(legs.back) - cz, headZ: at(legs.head) - cz, wT: legs.x * H, arm: null, neckY: y0 + H * 0.6, tail: legs.tail ? { z0: at(legs.tail) - cz, z1: lo[2] - cz, y: y0 + H * 0.3 } : null };
}

// A serpent's weights: shared between the two joints the point lies between, along the body.
function serpentWeights(A, x, y, z) {
  const N = A.joints.length, names = (A.names ??= serpentNames(N));
  const f = Math.min(N - 1, Math.max(0, ((new THREE.Vector3(x, y, z).sub(A.m).dot(A.ax) - A.t0) / A.L) * N - 0.5));
  const j = Math.min(N - 2, Math.floor(f)), u = f - j;
  return { [names[j]]: 1 - u, [names[j + 1]]: u };
}

// Legs long enough for one have an ankle, a fifth of the way up, so the sole can stay on the turf
// while the shin goes over it (model3d.js, levelFeet).
const ankleOf = (A) => (A.legs && A.legTop - A.y0 >= A.H * 0.16 ? A.y0 + Math.max(A.H * 0.035, (A.legTop - A.y0) * 0.2) : null);
const footOf = (A, y) => { const a = ankleOf(A); return a === null ? 0 : 1 - smooth(a - A.H * 0.015, a + A.H * 0.03, y); };

// Where front and hind legs stand close together, the toes of the one reach in among the other's, and went
// with the wrong leg: down on his belly, his legs before and behind him, Galvantula had yellow sheets
// stretched between them. So what is a leg of its own in the model (a piece on one side of the body, down at
// the ground and no longer than a leg) goes as a whole with the leg it stands nearer to. For every vertex of
// every mesh the z that says which: its own, or the middle of such a piece.
function legSides(baked, A) {
  const H = A.H, at = new Map(), up = [], box = [], far = Math.max((A.frontZ - A.backZ) * 0.9, A.legR * 2.2), knee = A.y0 + (A.legTop - A.y0) * 0.5;
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const own = baked.map((g) => {
    const p = g.attributes.position.array, n = p.length / 3, ids = new Int32Array(n), c = (v, o) => Math.round(((v - o) / H) * 1500) + 30000;
    for (let i = 0; i < n; i++) { const k = (c(p[i * 3], A.cx) * 60001 + c(p[i * 3 + 1], A.y0)) * 60001 + c(p[i * 3 + 2], A.cz); let j = at.get(k); if (j === undefined) { at.set(k, j = up.length); up.push(j); } ids[i] = j; }
    const ix = g.index?.array, m = ix ? ix.length : n; for (let i = 0; i + 2 < m; i += 3) { const a = find(ids[ix ? ix[i] : i]); up[find(ids[ix ? ix[i + 1] : i + 1])] = a; up[find(ids[ix ? ix[i + 2] : i + 2])] = a; }
    return ids;
  });
  baked.forEach((g, k) => { const p = g.attributes.position.array; own[k].forEach((j, i) => { const b = (box[find(j)] ??= [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]); for (let a = 0; a < 3; a++) { const v = p[i * 3 + a]; if (v < b[a * 2]) b[a * 2] = v; if (v > b[a * 2 + 1]) b[a * 2 + 1] = v; } }); });
  return baked.map((g, k) => { const p = g.attributes.position.array; return Float32Array.from(own[k], (j, i) => { const b = box[find(j)]; return (b[0] - A.cx) * (b[1] - A.cx) > 0 && b[2] < knee && b[3] < A.legTop + H * 0.06 && b[5] - b[4] < far ? (b[4] + b[5]) / 2 : p[i * 3 + 2]; }); });
}

// Per-vertex bone weights (unnormalized), for a point at (x, y, z) in model space. (legZ: which of two legs
// on one side it belongs to, legSides.)
function weightsAt(A, x, y, z, legZ = z) {
  const dx = x - A.cx, dz = z - A.cz, dl = legZ - A.cz, H = A.H, s = dx >= 0 ? 'L' : 'R';
  const w = {};
  let rest = 1;
  if (A.plan) {
    // In one of the four columns (and the toes, which stand out from them at the bottom), or along
    // the body: hips, chest, head.
    const fore = dl > (A.frontZ + A.backZ) / 2, d = Math.hypot(Math.abs(dx) - A.legX, dz - (fore ? A.frontZ : A.backZ)) / (A.legR * (y < A.y0 + H * 0.09 ? 1.7 : 1));
    const leg = (1 - smooth(1, 1.35, d)) * (1 - smooth(A.legTop - H * 0.1, A.legTop + H * 0.06, y));
    const knee = A.y0 + (A.legTop - A.y0) * 0.5, low = 1 - smooth(knee - H * 0.04, knee + H * 0.04, y), foot = footOf(A, y);
    w[`${s}${fore ? 'Arm' : 'Thigh'}`] = leg * (1 - low); w[`${s}${fore ? 'ForeArm' : 'Leg'}`] = leg * low * (1 - foot); w[`${s}${fore ? 'Hand' : 'Foot'}`] = leg * low * foot;
    const head = smooth(A.headZ - H * 0.12, A.headZ + H * 0.12, dz), chest = smooth(A.backZ * 0.5, A.frontZ * 0.5, dz);
    const tail = A.tail ? smooth(A.tail.z0 * 0.92, A.tail.z0 * 1.15, dz) : 0, tip = A.tail ? smooth(A.tail.z0, A.tail.z1, dz) : 0;
    w.Head = (1 - leg) * head; w.Spine = (1 - leg) * (1 - head) * chest; w.Hips = (1 - leg) * (1 - head) * (1 - chest) * (1 - tail);
    if (tail) { w.Tail1 = (1 - leg) * tail * (1 - tip); w.Tail2 = (1 - leg) * tail * tip; }
    return w;
  }
  if (A.legs) {
    let leg = 1 - smooth(A.legTop - H * 0.05, A.legTop + H * 0.03, y);
    // (Nor the spikes under Crabominable's fists, as low as his feet.)
    if (A.arm && !A.arm.half) leg *= 1 - smooth(A.wT * 0.8, A.wT * 1.1, Math.abs(dx));
    // (Legs found one by one do not take what stands beside them along: a tail, a hem.)
    // (Nor do the rest: a bird's tail feathers reach down behind the legs, and went with every stride.)
    if (leg > 0 && A.tail && !A.quad) leg *= smooth(Math.min(A.tail.z0 * 1.25, -A.legX - H * 0.16), Math.min(A.tail.z0, -A.legX - H * 0.08), dz);
    if (leg > 0 && A.legR) leg *= 1 - smooth(1.05, 1.5, Math.hypot(Math.abs(dx) - A.legX, dz - (A.quad ? (dl > A.midZ ? A.frontZ : A.backZ) : A.legZ)) / (A.legR * (y < A.y0 + H * 0.08 ? 1.5 : 1)));
    if (leg > 0) {
      const side = smooth(-A.legX * 0.25, A.legX * 0.25, dx);
      const knee = A.y0 + (A.legTop - A.y0) * 0.5, low = 1 - smooth(knee - H * 0.04, knee + H * 0.04, y);
      const part = (A.frontZ - A.backZ) * 0.08, front = A.quad ? smooth(A.midZ - part, A.midZ + part, dl) : 0;
      const parts = A.quad ? [['', 1 - front], ['F', front]] : [['', 1]];
      for (const [fk, fw] of parts) {
        if (fw <= 0) continue;
        for (const [sk, sw] of [['L', side], ['R', 1 - side]]) {
          const v = leg * fw * sw;
          if (v <= 0) continue;
          const up = fk ? `${sk}Arm` : `${sk}Thigh`, dn = fk ? `${sk}ForeArm` : `${sk}Leg`, ft = fk ? `${sk}Hand` : `${sk}Foot`, foot = footOf(A, y);
          w[up] = (w[up] ?? 0) + v * (1 - low); w[dn] = (w[dn] ?? 0) + v * low * (1 - foot); if (foot) w[ft] = (w[ft] ?? 0) + v * low * foot;
        }
      }
      rest -= leg;
    }
  }
  if (A.arm && rest > 0) {
    const a = A.arm;
    // A band around the shoulder height that widens out along the arm (arms held a little up
    // or down from level).
    const along = Math.max(0, Math.abs(dx) - A.wT), half = a.half + along * 0.35;
    const band = a.half ? 1 - smooth(half * 0.9, half * 1.6, Math.abs(y - a.y)) : 1;
    const out = smooth(A.wT * 0.8, A.wT * 1.1, Math.abs(dx));
    const v = band * out * rest;
    if (v > 0) {
      const elbow = A.wT + (a.reach - A.wT) * 0.5, L = a.line?.[s], g = A.H * 0.03;
      const far = L ? (a.one ? 1 : smooth(L.len * 0.5 - g, L.len * 0.5 + g, (x - L.at[0]) * L.dir[0] + (y - L.at[1]) * L.dir[1] + (z - L.at[2]) * L.dir[2])) : smooth(elbow - g, elbow + g, Math.abs(dx));
      const up = a.wing ? `${s}Wing` : `${s}Arm`, dn = a.wing ? `${s}Wing2` : `${s}ForeArm`;
      w[up] = v * (1 - far); w[dn] = v * far;
      rest -= v;
    }
  }
  if (A.tail && rest > 0) {
    const t = A.tail.said ? 1 - smooth(A.tail.z0 - A.H * 0.1, A.tail.z0, dz) : smooth(-A.tail.z0 * 0.9, -A.tail.z0 * 1.2, -dz) * (A.quad ? smooth(A.y0 + A.H * 0.05, A.y0 + A.H * 0.2, y) : 1);
    const v = t * rest * (t > 0 && A.tail.own ? 1 - smooth(0, H * 0.05, offTail(A.tail, dz, y)) : 1);
    if (v > 0) {
      const mid = (A.tail.z0 + A.tail.z1) / 2, far = smooth(mid * 0.85, mid * 1.15, dz);
      w.Tail1 = v * (1 - far); w.Tail2 = v * far;
      rest -= v;
    }
  }
  if (rest > 0) {
    const head = A.stiff ? 0 : smooth(A.neckY - A.H * 0.035, A.neckY + A.H * 0.045, y);
    w.Head = rest * head;
    const torso = rest * (1 - head), chest = smooth(A.legTop, A.legTop + (A.neckY - A.legTop) * 0.6, y);
    w.Spine = torso * chest; w.Hips = torso * (1 - chest);
  }
  return w;
}

// Where the arms lie in the mesh as it comes, when that is not straight out to the sides, where the joints
// are put. (Passimian, Wobbuffet, Exploud and Grumpig hold theirs out in front of them: with the joints
// beside the fists instead of in them, arms put up to block stood up behind the head.) For each side the
// shoulder, and the way from there to the hand; or nothing. P: points spread over the body.
function armLine(A, P) {
  const a = A.arm, line = {}, mean = (pts) => [0, 1, 2].map((c) => pts.reduce((t, p) => t + p[c], 0) / pts.length);
  for (const [s, sg] of [['L', 1], ['R', -1]]) {
    const pts = [], up = `${s}Arm`, dn = `${s}ForeArm`, S = [A.cx + sg * A.wT * 0.9, a.y, A.cz];
    for (let i = 0; i < P.length; i += 6) {
      if ((P[i] - A.cx) * sg < A.wT * 0.8) continue;
      const w = weightsAt(A, P[i], P[i + 1], P[i + 2]);
      if ((w[up] ?? 0) + (w[dn] ?? 0) > 0.5) pts.push([P[i], P[i + 1], P[i + 2], 0]);
    }
    if (pts.length < 8) return null;
    const n = Math.ceil(pts.length / 4), sort = (f) => { for (const p of pts) p[3] = f(p); pts.sort((b, c) => c[3] - b[3]); };
    sort((p) => Math.hypot(p[0] - S[0], p[1] - S[1], p[2] - S[2]));
    const M = mean(pts.slice(0, n)), d = M.map((v, c) => v - S[c]), l = Math.hypot(...d);
    // (Only what reaches forward: at the back it is a cape or a pair of wings, Volbeat's.)
    if (d[2] < 0.36 * l || l < A.H * 0.2) return null;
    // (The shoulder is where the arm begins, which need not be the middle of a body with a long tail.)
    sort((p) => -(p[0] * d[0] + p[1] * d[1] + p[2] * d[2]));
    const at = mean(pts.slice(0, n)), v = M.map((m, c) => m - at[c]), len = Math.hypot(...v);
    line[s] = { at, dir: v.map((x) => x / len), len: len * 1.12 };
  }
  return line;
}

// Build the skeleton and skin every visible mesh of the scene to it. Returns the analysis,
// or null when there is nothing to rig.
// A long tube of a body with no legs or arms (Steelix, Milotic, Huntail): a chain of bones
// down its middle, head end first, so it can coil and sway. null when the body is not one.
// eyes: centroid of the eye meshes, if any, to tell the head end from the tail.
function serpent(P, eyes) {
  const n = P.length / 3, m = new THREE.Vector3();
  for (let i = 0; i < n; i++) m.x += P[i * 3], m.y += P[i * 3 + 1], m.z += P[i * 3 + 2];
  m.divideScalar(n);
  // Principal axis, by power iteration on the covariance.
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const d = [P[i * 3] - m.x, P[i * 3 + 1] - m.y, P[i * 3 + 2] - m.z];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] += d[r] * d[c];
  }
  let ax = new THREE.Vector3(0.3, 1, 0.2).normalize();
  for (let k = 0; k < 40; k++) {
    ax = new THREE.Vector3(C[0] * ax.x + C[1] * ax.y + C[2] * ax.z, C[3] * ax.x + C[4] * ax.y + C[5] * ax.z, C[6] * ax.x + C[7] * ax.y + C[8] * ax.z).normalize();
  }
  const v = new THREE.Vector3(), ts = [], rs = [];
  for (let i = 0; i < n; i++) { v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).sub(m); const t = v.dot(ax); ts.push(t); rs.push(v.addScaledVector(ax, -t).length()); }
  const st = [...ts].sort((a, b) => a - b), sr = [...rs].sort((a, b) => a - b);
  const t0 = q(st, 0.01), t1 = q(st, 0.99), L = t1 - t0, thick = 2 * q(sr, 0.5);
  if (!(L > thick * 6)) return null;
  // The centerline: the middle of each slice along the axis.
  const N = 16, sum = Array.from({ length: N }, () => [0, 0, 0, 0]), rad = Array.from({ length: N }, () => []);
  for (let i = 0; i < n; i++) {
    const k = Math.min(N - 1, Math.max(0, Math.floor(((ts[i] - t0) / L) * N)));
    sum[k][0] += P[i * 3]; sum[k][1] += P[i * 3 + 1]; sum[k][2] += P[i * 3 + 2]; sum[k][3]++; rad[k].push(rs[i]);
  }
  let joints = sum.map((c, k) => (c[3] ? new THREE.Vector3(c[0], c[1], c[2]).divideScalar(c[3]) : m.clone().addScaledVector(ax, t0 + ((k + 0.5) / N) * L)));
  // Head end: by the eyes, else the top of a standing body, else the thicker end.
  const endR = (ks) => ks.reduce((t, k) => t + (rad[k].length ? rad[k].reduce((a, b) => a + b, 0) / rad[k].length : 0), 0);
  let headFirst;
  if (eyes) headFirst = eyes.distanceTo(joints[0]) < eyes.distanceTo(joints[N - 1]);
  else if (Math.abs(ax.y) > 0.6) headFirst = joints[0].y > joints[N - 1].y;
  else headFirst = endR([0, 1, 2]) > endR([N - 3, N - 2, N - 1]);
  if (!headFirst) { joints = joints.reverse(); ax.negate(); }
  return { serpent: true, joints, ax, t0: headFirst ? t0 : -t1, L, m, thick };
}

// The bone names of a serpent chain, head end first: the middle joint is the root.
function serpentNames(N) {
  const mid = N >> 1;
  return Array.from({ length: N }, (_, i) => (i === 0 ? 'Head' : i === 1 ? 'Neck' : i < mid ? `Spine${mid - i}` : i === mid ? 'Hips' : `Tail${i - mid}`));
}

// flying: a species that flies has wings where others have arms; the rest is what is known of this
// body beforehand (modelfix.js).
export function autoRig(scene, flying, { body, legs = null, arms = true, coil = true, head = true, tail = true } = {}) {
  scene.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && o.visible) meshes.push(o); });
  if (!meshes.length) return null;
  // Every vertex in model space (baked), for the analysis and the weights.
  const baked = meshes.map((o) => {
    const g = o.geometry.clone();
    for (const k of ['position', 'normal']) if (g.attributes[k]) g.setAttribute(k, floatAttr(g.attributes[k], 3));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && g.attributes[k].isInterleavedBufferAttribute) g.setAttribute(k, floatAttr(g.attributes[k], g.attributes[k].itemSize));
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(m);
    return g;
  });
  // Points spread over the surface by area (low-poly legs have vertices only at the ends).
  let area = 0;
  const tri = (g, f) => {
    const p = g.attributes.position.array, ix = g.index?.array, nt = ix ? ix.length / 3 : p.length / 9;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();
    for (let t = 0; t < nt; t++) {
      const i0 = ix ? ix[t * 3] : t * 3, i1 = ix ? ix[t * 3 + 1] : t * 3 + 1, i2 = ix ? ix[t * 3 + 2] : t * 3 + 2;
      a.fromArray(p, i0 * 3); b.fromArray(p, i1 * 3); c.fromArray(p, i2 * 3);
      f(a, b, c, ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2);
    }
  };
  for (const g of baked) tri(g, (a, b, c, ar) => { area += ar; });
  const sample = [], per = 16000 / Math.max(1e-12, area);
  let carry = 0, seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const g of baked) tri(g, (a, b, c, ar) => {
    carry += ar * per;
    for (; carry >= 1; carry--) {
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      sample.push(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v);
    }
  });
  let A = legs?.back != null ? planned(sample, legs) : analyse(sample, flying, body === 'quad', legs, arms);
  if (!tail) A.tail = null;
  A.stiff = !head;
  if (A.arm && !A.arm.wing) { A.arm.line = armLine(A, sample); A.arm.one = !!arms?.one; }
  if (!A.legs && coil) {
    // The eyes (by material name) mark the head end of a long body.
    const e = new THREE.Vector3(); let ne = 0;
    meshes.forEach((o, k) => {
      if (![].concat(o.material).some((mt) => /eye/i.test(mt.name))) return;
      const p = baked[k].attributes.position.array;
      for (let i = 0; i < p.length; i += 3) { e.x += p[i]; e.y += p[i + 1]; e.z += p[i + 2]; ne++; }
    });
    const S = serpent(sample, ne ? e.divideScalar(ne) : null);
    if (S) A = S;
  }
  // Bones, placed in model space.
  const bones = {}, add = (name, parent, x, y, z) => {
    const b = new THREE.Bone(); b.name = name;
    const pp = parent ? bones[parent].userData.at : new THREE.Vector3();
    b.position.set(x - pp.x, y - pp.y, z - pp.z);
    b.userData.at = new THREE.Vector3(x, y, z);
    if (parent) bones[parent].add(b);
    bones[name] = b;
  };
  if (A.serpent) {
    const J = A.joints, N = J.length, mid = N >> 1, names = serpentNames(N);
    add('Hips', null, J[mid].x, J[mid].y, J[mid].z);
    for (let i = mid - 1; i >= 0; i--) add(names[i], names[i + 1], J[i].x, J[i].y, J[i].z);
    for (let i = mid + 1; i < N; i++) add(names[i], names[i - 1], J[i].x, J[i].y, J[i].z);
  } else {
  const { cx, cz, H } = A, chestY = A.legTop + (A.neckY - A.legTop) * 0.6;
  if (A.plan) {
    add('Hips', null, cx, A.neckY, cz + A.backZ * 0.6); add('Spine', 'Hips', cx, A.neckY, cz + A.frontZ * 0.5); add('Head', 'Spine', cx, A.neckY, cz + A.headZ);
  } else {
    add('Hips', null, cx, A.legTop, cz);
    add('Spine', 'Hips', cx, chestY, cz);
    add('Head', 'Spine', cx, A.neckY, cz);
  }
  if (A.legs) {
    const knee = A.y0 + (A.legTop - A.y0) * 0.5, ankle = ankleOf(A);
    for (const s of ['L', 'R']) {
      const x = cx + (s === 'L' ? 1 : -1) * A.legX;
      const z = cz + (A.quad ? A.backZ : A.legZ ?? 0);
      add(`${s}Thigh`, 'Hips', x, A.legTop, z);
      add(`${s}Leg`, `${s}Thigh`, x, knee, z);
      if (ankle !== null) add(`${s}Foot`, `${s}Leg`, x, ankle, z);
      if (A.quad) {
        add(`${s}Arm`, 'Spine', x, A.legTop, cz + A.frontZ);
        add(`${s}ForeArm`, `${s}Arm`, x, knee, cz + A.frontZ);
        if (ankle !== null) add(`${s}Hand`, `${s}ForeArm`, x, ankle, cz + A.frontZ);
      }
    }
  }
  if (A.arm) {
    const elbow = A.wT + (A.arm.reach - A.wT) * 0.5;
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1, up = A.arm.wing ? `${s}Wing` : `${s}Arm`, dn = A.arm.wing ? `${s}Wing2` : `${s}ForeArm`;
      const L = A.arm.line?.[s], on = (k, x) => (L ? L.at.map((v, c) => v + L.dir[c] * L.len * k) : [cx + sg * x, A.arm.y, cz]);
      add(up, 'Spine', ...on(0, A.wT * 0.9));
      add(dn, up, ...on(A.arm.one ? 0.12 : 0.5, elbow));
      // The tip: hangArms aims the upper arm along its first child.
      add(A.arm.wing ? `${s}WingTip` : `${s}Hand`, dn, ...on(1, A.arm.reach));
    }
  }
  if (A.tail) {
    add('Tail1', 'Hips', cx, A.tail.y, cz + A.tail.z0);
    add('Tail2', 'Tail1', cx, A.tail.y, cz + (A.tail.z0 + A.tail.z1) / 2);
  }
  }
  const list = Object.values(bones), index = new Map(list.map((b, i) => [b.name, i]));
  const root = bones.Hips;
  scene.add(root);
  scene.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  // (One mesh for each material: Xurkitree comes in 992 pieces and Runerigus in 197, every one of
  // them a draw call of its own.)
  const sets = new Map(), sides = A.quad && A.legs ? legSides(baked, A) : null;
  meshes.forEach((o, k) => {
    const g = baked[k], p = g.attributes.position.array, n = p.length / 3;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), on = [0, 0, 0, 0], by = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const w = A.serpent ? serpentWeights(A, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) : weightsAt(A, p[i * 3], p[i * 3 + 1], p[i * 3 + 2], sides?.[k][i]);
      // The four bones that hold it most, in that order. (Counted out by hand: a list of them made and
      // sorted for every vertex was half the work of the whole rig.)
      let m = 0, sum = 0;
      for (const b in w) {
        const v = w[b], at = index.get(b); if (!(v > 1e-4) || at === undefined) continue;
        let c = m; while (c > 0 && v > by[c - 1]) c--;
        if (c > 3) continue;
        for (let d = Math.min(m, 3); d > c; d--) { on[d] = on[d - 1]; by[d] = by[d - 1]; }
        on[c] = at; by[c] = v; if (m < 4) m++;
      }
      if (!m) { on[0] = index.get('Spine') ?? 0; by[0] = m = 1; }
      for (let c = 0; c < m; c++) sum += by[c];
      for (let c = 0; c < m; c++) { si[i * 4 + c] = on[c]; sw[i * 4 + c] = by[c] / sum; }
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    const kind = [Array.isArray(o.material) || Object.keys(g.morphAttributes).length ? o.uuid : o.material.uuid, !!g.index, ...Object.entries(g.attributes).map(([k, a]) => k + a.itemSize + a.normalized + a.array.constructor.name).sort()].join();
    if (!sets.has(kind)) sets.set(kind, []);
    sets.get(kind).push([o, g]);
    o.visible = false;
  });
  // (A dozen exports are so fine that their shadow would cost as much as three other bodies: Weezing
  // has 215,000 triangles, most have under 10,000.)
  const fine = baked.reduce((s, g) => s + (g.index ? g.index.count : g.attributes.position.count) / 3, 0) > 25000;
  for (const set of sets.values()) {
    const one = set.length > 1 ? mergeGeometries(set.map(([, g]) => g)) : null;
    for (const [o, g] of one ? [[set[0][0], one]] : set) {
      g.computeBoundingBox(); g.computeBoundingSphere();
      const sm = new THREE.SkinnedMesh(g, o.material);
      // (As finish() in model3d.js set the mesh it takes the place of. Without this nobody with a
      // built skeleton threw a shadow, one Pokémon in three.)
      sm.name = o.name; sm.castShadow = o.castShadow && !fine; sm.receiveShadow = o.receiveShadow; sm.frustumCulled = o.frustumCulled;
      scene.add(sm);
      sm.bind(skeleton, new THREE.Matrix4());
    }
  }
  return A;
}

// Throw away a model's own skeleton, keeping its bind pose as plain meshes (for the few
// exports whose skins do not match their bones: Buzzwole's torso flies apart the moment a
// shoulder turns). autoRig then builds it a new one.
export function unskin(scene) {
  scene.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const skinned = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  const v = new THREE.Vector3();
  for (const o of skinned) {
    o.skeleton.update();
    const src = o.geometry, pos = src.attributes.position, out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      o.applyBoneTransform(i, v);
      v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(out, 3));
    for (const k of Object.keys(src.attributes)) if (!/^(position|normal|skinIndex|skinWeight)$/.test(k)) g.setAttribute(k, src.attributes[k]);
    if (src.index) g.setIndex(src.index);
    for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, o.material);
    m.name = o.name; m.visible = o.visible;
    scene.add(m);
  }
  for (const o of skinned) o.removeFromParent();
  // The bones go too (anything else hung on them stays where it is).
  const tops = [];
  scene.traverse((o) => { if (o.isBone && !o.parent?.isBone) tops.push(o); });
  for (const b of tops) {
    const keep = [];
    b.traverse((c) => { if (!c.isBone && c !== b && c.parent?.isBone) keep.push(c); });
    for (const c of keep) scene.attach(c);
    b.removeFromParent();
  }
}

// ---------- long bodies ----------
// Serpents exported straight (Rayquaza lying 23 yards long, Arbok and Seviper standing like
// poles, Steelix and Milotic as bare meshes) are bent into a resting coil: the back of the
// body spirals flat on the ground and the front rises out of it, curving forward so the head
// looks up the field. The body's own chain of bones (spine, neck, tail; built along the body
// for bare meshes) is aimed joint by joint along that curve.

const AXIAL = /spine|tail|neck|head|waist|hips?(_|\d|$)|body|chest|pelvis/i;
const NOT_AXIAL = /feeler|fin|jaw|hair|eye|mouth|tongue|horn|arm|leg|hand|foot|wing|end|eff|skin|mesh/i;

// The longest run of axial bones through the skeleton, ordered head end first.
function axialChain(scene) {
  const bones = [];
  scene.traverse((o) => { if (o.isBone && AXIAL.test(o.name) && !NOT_AXIAL.test(o.name)) bones.push(o); });
  if (bones.length < 6) return null;
  const set = new Set(bones), pos = new Map(bones.map((b) => [b, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld)]));
  // Undirected tree among axial bones (a bone's nearest axial ancestor counts as its parent).
  const nb = new Map(bones.map((b) => [b, []])), tops = [];
  for (const b of bones) {
    let p = b.parent;
    while (p && !set.has(p)) p = p.parent;
    if (p) { nb.get(b).push(p); nb.get(p).push(b); } else tops.push(b);
  }
  // Chains with no axial ancestor (Arbok's spine and tail, both children of the armature)
  // join where they meet: siblings under one parent.
  for (let i = 1; i < tops.length; i++) {
    const j = tops.findIndex((t) => t.parent === tops[i].parent);
    if (j < i) { nb.get(tops[i]).push(tops[j]); nb.get(tops[j]).push(tops[i]); }
  }
  const far = (start) => {
    const dist = new Map([[start, 0]]), prev = new Map(), stack = [start];
    while (stack.length) {
      const b = stack.pop();
      for (const c of nb.get(b)) if (!dist.has(c)) { dist.set(c, dist.get(b) + pos.get(b).distanceTo(pos.get(c))); prev.set(c, b); stack.push(c); }
    }
    let best = start; for (const [b, d] of dist) if (d > dist.get(best)) best = b;
    return { best, dist, prev };
  };
  const a = far(bones[0]).best, r = far(a), path = [];
  for (let b = r.best; b; b = r.prev.get(b)) path.push(b);
  if (path.length < 6) return null;
  // Head end first: the end nearer a bone named head.
  const head = bones.find((b) => /head/i.test(b.name));
  if (head && pos.get(head).distanceTo(pos.get(path[0])) > pos.get(head).distanceTo(pos.get(path[path.length - 1]))) path.reverse();
  return { path, pos: path.map((b) => pos.get(b).clone()) };
}

// Is the chain long and straight enough to coil? thickness: the body's girth around it.
function needsCoil(chain, pts) {
  const P = chain.pos, n = P.length;
  let L = 0; for (let i = 1; i < n; i++) L += P[i].distanceTo(P[i - 1]);
  const straight = P[0].distanceTo(P[n - 1]) / Math.max(1e-9, L);
  // Girth: twice the median distance of the vertices from the chain's straight line.
  const a = P[0], d = P[n - 1].clone().sub(a).normalize(), v = new THREE.Vector3(), ds = [];
  for (let i = 0; i < pts.length; i += 3) { v.set(pts[i], pts[i + 1], pts[i + 2]).sub(a); ds.push(v.addScaledVector(d, -v.dot(d)).length()); }
  ds.sort((m, k) => m - k);
  const thick = Math.max(L * 0.02, 2 * q(ds, 0.5));
  return { L, thick, ok: straight > 0.8 && L > thick * 5.5 };
}

// The resting coil as a function of arc length from the head (s = 0) to the tail tip (s = L).
function coilCurve(L, thick) {
  const rise = Math.min(L * 0.4, thick * 6), Lc = L - rise;
  const k = (thick * 1.1) / (Math.PI * 2), rIn = thick * 0.6;
  const R = Math.sqrt(2 * k * Lc + rIn * rIn);
  const y0 = thick * 0.5;
  // The coil: from its front (0, y0, 0), around a center behind it, winding inward.
  const ctr = new THREE.Vector3(0, y0, -R);
  const coil = (s) => {
    // Arc length to angle along r = R - k*phi: s = R*phi - k*phi^2/2.
    const phi = (R - Math.sqrt(Math.max(0, R * R - 2 * k * s))) / k, r = R - k * phi;
    return new THREE.Vector3(Math.sin(phi) * r, y0, Math.cos(phi) * r).add(ctr);
  };
  // The rise: from the coil's front, up and curving forward to the head, sampled finely.
  const N = 48, risePts = [new THREE.Vector3(0, y0, 0)];
  for (let i = 1; i <= N; i++) {
    const u = (i - 0.5) / N, th = (Math.PI / 2) * Math.pow(u, 1.4), ds = rise / N;
    risePts.push(risePts[i - 1].clone().add(new THREE.Vector3(0, Math.cos(th) * ds, Math.sin(th) * ds)));
  }
  return (s) => {
    if (s >= rise) return coil(s - rise);
    const f = ((rise - s) / rise) * N, i = Math.min(N - 1, Math.floor(f));
    return risePts[i].clone().lerp(risePts[i + 1], f - i);
  };
}

// Bend the chain onto the curve: each bone is turned so the next joint lies where the curve
// puts it, working out from the skeleton's root so every joint is placed on a settled parent.
function bendChain(scene, chain, curve) {
  const { path, pos } = chain, n = path.length;
  const s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + pos[i].distanceTo(pos[i - 1]));
  const target = s.map((x) => curve(x));
  // The joint nearest the root of the hierarchy: work outward from it in both directions.
  let root = 0, depth = Infinity;
  path.forEach((b, i) => { let d = 0; for (let p = b.parent; p; p = p.parent) d++; if (d < depth) { depth = d; root = i; } });
  // Put a joint on its spot (move the bone in its parent's frame).
  const place = (i) => {
    scene.updateMatrixWorld(true);
    const rb = path[i], shift = target[i].clone().sub(new THREE.Vector3().setFromMatrixPosition(rb.matrixWorld));
    if (!rb.parent) return;
    const pq = new THREE.Quaternion(); rb.parent.getWorldQuaternion(pq);
    const ps = new THREE.Vector3(); rb.parent.getWorldScale(ps);
    rb.position.add(shift.applyQuaternion(pq.invert()).divide(ps));
  };
  place(root);
  // A tail that hangs beside the spine rather than from it (siblings) is placed on its own.
  if (root + 1 < n && path[root + 1].parent !== path[root]) place(root + 1);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _w = new THREE.Quaternion(), _p = new THREE.Quaternion();
  const aim = (i, j) => {
    scene.updateMatrixWorld(true);
    const b = path[i];
    _a.setFromMatrixPosition(b.matrixWorld);
    _b.setFromMatrixPosition(path[j].matrixWorld).sub(_a);
    const want = target[j].clone().sub(target[i]);
    if (_b.lengthSq() < 1e-12 || want.lengthSq() < 1e-12) return;
    _q.setFromUnitVectors(_b.normalize(), want.normalize());
    b.getWorldQuaternion(_w);
    _w.premultiply(_q);
    if (b.parent) { b.parent.getWorldQuaternion(_p); _w.premultiply(_p.invert()); }
    b.quaternion.copy(_w);
  };
  // The root joint takes the head side's direction (its other side follows from there).
  for (let i = root; i > 0; i--) aim(i, i - 1);
  for (let i = root > 0 ? root + 1 : 0; i < n - 1; i++) aim(i, i + 1);
  scene.updateMatrixWorld(true);
}

// Coil a long, straight body; returns true when it did. pts: model-space vertex samples.
export function coilBody(scene, pts) {
  scene.updateMatrixWorld(true);
  const chain = axialChain(scene);
  if (!chain) return false;
  const c = needsCoil(chain, pts);
  if (!c.ok) return false;
  bendChain(scene, chain, coilCurve(c.L, c.thick));
  return true;
}
