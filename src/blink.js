// Blinking. About half the models carry their eyes as their own material (Eye, REye,
// pm0091_00_Eye1, ...). Lids are painted over those in the fragment shader, in the color of the
// skin around the eye: they come together from above and below, for a moment every few seconds,
// sometimes twice, and meet in a dark line. Nothing moves. The eye is as often as not a piece of
// the head's own skin, and squeezing it shut (as this file used to) tore the face open until the
// field showed through it.
//
// Each eye is an island of the eye mesh (vertices joined by triangles, or sharing a position
// across a seam), so a mesh holding three heads' eyes (Dugtrio) shuts each one on its own line.
// What is drawn on the island says where on it the eye is: the rest of a patch that also holds a
// cheek stays as it is, and a patch across the nose holds a pair. What is too tall to be an eye (a
// material that covers a whole face) is left open.
import * as THREE from 'three';

const EYE = /eye(?!lash|brow)/i;
const isEye = (m) => !!m && EYE.test(m.name);

// The color of a material at a texture coordinate, in linear light: its own times the texture's,
// read from a small copy (one for each texture, thrown away with the call).
const SIZE = 128, _uv = new THREE.Vector2(), _t = new THREE.Color();
let desk = null;
function colorAt(m, uv, copies, out = new THREE.Color()) {
  out.copy(m.color ?? _t.set('#fff'));
  const map = m.map, im = map?.image;
  if (!uv || !im || typeof document === 'undefined') return out;
  if (!copies.has(map)) {
    if (!desk) { const c = document.createElement('canvas'); c.width = c.height = SIZE; desk = c.getContext('2d', { willReadFrequently: true }); }
    desk.clearRect(0, 0, SIZE, SIZE); desk.drawImage(im, 0, 0, SIZE, SIZE);
    map.updateMatrix(); copies.set(map, desk.getImageData(0, 0, SIZE, SIZE).data);
  }
  map.transformUv(_uv.copy(uv));
  const px = (x) => Math.min(SIZE - 1, Math.max(0, Math.floor(x * SIZE))), k = (px(_uv.y) * SIZE + px(_uv.x)) * 4, d = copies.get(map);
  return out.multiply(_t.setRGB(d[k] / 255, d[k + 1] / 255, d[k + 2] / 255, THREE.SRGBColorSpace));
}
// How far apart two colors look (0 to 3).
const apart = (a, b) => Math.abs(Math.sqrt(a.r) - Math.sqrt(b.r)) + Math.abs(Math.sqrt(a.g) - Math.sqrt(b.g)) + Math.abs(Math.sqrt(a.b) - Math.sqrt(b.b));
const light = (c) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
// The n points of a list that are nearest to a place.
function closest(list, p, n) {
  const best = [];
  for (const s of list) { const d = s.p.distanceToSquared(p); if (best.length < n || d < best[n - 1].d) { best.push({ d, s }); best.sort((a, b) => a.d - b.d); if (best.length > n) best.pop(); } }
  return best.map((b) => b.s);
}

// A mesh laid out for the work below: where every vertex stands in the resting body (a skinned one
// with the bone that holds it most), its texture coordinates, and its corners, three a triangle, by
// material.
function layOut(o) {
  const g = o.geometry, pos = g.attributes.position, n = pos.count, at = [], S = o.isSkinnedMesh ? o.skeleton : null, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const by = S && si && sw ? S.bones.map((b, k) => new THREE.Matrix4().multiplyMatrices(o.matrixWorld, o.bindMatrixInverse).multiply(b.matrixWorld).multiply(S.boneInverses[k]).multiply(o.bindMatrix)) : null;
  for (let i = 0; i < n; i++) {
    let k = 0; if (by) for (let c = 1; c < 4; c++) if (sw.getComponent(i, c) > sw.getComponent(i, k)) k = c;
    at.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(by?.[si.getComponent(i, k)] ?? o.matrixWorld));
  }
  const corner = (c) => (g.index ? g.index.getX(c) : c), count = g.index?.count ?? n;
  const parts = (Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }]).map((G) => ({ m: [].concat(o.material)[G.materialIndex], v: Array.from({ length: G.count - (G.count % 3) }, (_, c) => corner(G.start + c)) }));
  const uv = (i, m) => { const a = g.attributes[m.map?.channel ? `uv${m.map.channel}` : 'uv']; return a ? new THREE.Vector2().fromBufferAttribute(a, i) : null; };
  return { o, at, parts, uv };
}

// Template time: every vertex of an eye gets its place on it (eyeAt: across and up, -1 to 1 from
// edge to edge) and the color of the lid there (eyeLid).
export function prepareEyes(scene, height) {
  scene.updateMatrixWorld(true);
  const meshes = [], copies = new Map();
  scene.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
  if (!meshes.some((o) => [].concat(o.material).some(isEye))) return;
  const all = meshes.map(layOut), isles = [];
  const key = (p) => `${Math.round((p.x / height) * 5000)},${Math.round((p.y / height) * 5000)},${Math.round((p.z / height) * 5000)}`;
  for (const E of all) {
    const eyes = E.parts.filter((p) => isEye(p.m)); if (!eyes.length) continue;
    // Joined by triangle and by shared position.
    const root = E.at.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, spot = new Map(), by = new Map();
    for (const p of eyes) for (const i of p.v) { const k = key(E.at[i]); if (spot.has(k)) root[find(i)] = find(spot.get(k)); else spot.set(k, i); }
    for (const p of eyes) for (let c = 0; c < p.v.length; c += 3) { root[find(p.v[c + 1])] = find(p.v[c]); root[find(p.v[c + 2])] = find(p.v[c]); }
    for (const p of eyes) for (let c = 0; c < p.v.length; c += 3) { const r = find(p.v[c]); if (!by.has(r)) by.set(r, { E, m: p.m, tri: [] }); by.get(r).tri.push([p.v[c], p.v[c + 1], p.v[c + 2]]); }
    E.eyeAt = new Float32Array(E.at.length * 2).fill(9); E.eyeLid = new Float32Array(E.at.length * 3); isles.push(...by.values());
  }
  // (Pictures laid over the skin are no skin.)
  const skin = []; for (const E of all) for (const p of E.parts) if (!isEye(p.m) && !p.m.userData.laid) for (const i of new Set(p.v)) skin.push({ p: E.at[i], E, i, m: p.m });
  if (skin.length) for (const I of isles) shut(I, skin, height, key, copies);
  for (const E of all) if (E.eyeAt) { E.o.geometry.setAttribute('eyeAt', new THREE.BufferAttribute(E.eyeAt, 2)); E.o.geometry.setAttribute('eyeLid', new THREE.BufferAttribute(E.eyeLid, 3)); }
}

function shut({ E, m, tri }, skin, height, key, copies) {
  const V = [...new Set(tri.flat())], box = new THREE.Box3().setFromPoints(V.map((i) => E.at[i])), mid = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 || 1e-6;
  // The rim: edges with a triangle on one side only (a face drawn from both sides counts once).
  const edges = new Map(), once = new Set();
  for (const t of tri) { const k = t.map((i) => key(E.at[i])), id = [...k].sort().join('|'); if (once.has(id)) continue; once.add(id); for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const e = [k[a], k[b]].sort().join('|'); if (edges.has(e)) edges.set(e, null); else edges.set(e, [t[a], t[b]]); } }
  let rim = [...new Set([...edges.values()].filter(Boolean).flat())]; if (rim.length < 3) rim = V;
  rim = rim.filter((_, k) => k % Math.ceil(rim.length / 32) === 0);
  // The skin next to it, and whether the patch itself has the color of that skin along its rim (it
  // is a piece of the face with an eye drawn on it): then the lid takes the patch's own.
  let near = skin.filter((s) => s.p.distanceTo(mid) < r * 1.6), same = 0; if (near.length < 12) near = closest(skin, mid, 12);
  const found = new Map();
  for (const i of rim) {
    const three = closest(near, E.at[i], 3);
    for (const s of three) if (!found.has(s)) found.set(s, { p: s.p, c: colorAt(s.m, s.E.uv(s.i, s.m), copies) });
    if (apart(found.get(three[0]).c, colorAt(m, E.uv(i, m), copies)) < 0.3) same++;
  }
  let paint = same > rim.length * 0.6 ? rim.map((i) => ({ p: E.at[i], c: colorAt(m, E.uv(i, m), copies) })) : [...found.values()];
  // (A line drawn round the eye, much darker than the rest, is not its color.)
  const usual = paint.map((s) => light(s.c)).sort((a, b) => a - b)[paint.length >> 1]; paint = paint.filter((s) => light(s.c) >= usual * 0.4);
  const lidAt = (p) => { const c = new THREE.Color(0, 0, 0); let sum = 0; for (const s of paint) { const w = 1 / (s.p.distanceToSquared(p) + (r * 0.15) ** 2); sum += w; c.r += s.c.r * w; c.g += s.c.g * w; c.b += s.c.b * w; } return c.multiplyScalar(1 / sum); };
  const lid = new Map(V.map((i) => [i, lidAt(E.at[i])]));
  // Across is level, and square to the way the eye looks.
  const a = new THREE.Vector3(), b = new THREE.Vector3(), face = new THREE.Vector3(); let area = 0;
  const wide = tri.map((t) => { a.subVectors(E.at[t[1]], E.at[t[0]]).cross(b.subVectors(E.at[t[2]], E.at[t[0]])); face.add(a); area += a.length(); return a.length(); });
  face.y = 0; if (face.length() < area * 0.15) { face.copy(mid); for (const s of paint) face.addScaledVector(s.p, -1 / paint.length); face.y = 0; }
  if (face.length() < 1e-9) face.set(0, 0, 1);
  face.normalize(); const across = (p) => p.x * face.z - p.z * face.x;
  // What is drawn there that is not skin: the eye. (Each triangle is looked at in as many places as
  // its piece of the texture is big.)
  const seen = [], uv = new THREE.Vector2(), c = new THREE.Color(), l = new THREE.Color(); let whole = 0;
  tri.forEach((t, k) => {
    const U = t.map((i) => E.uv(i, m)), P = t.map((i) => E.at[i]), L = t.map((i) => lid.get(i)), n = U[0] && m.map ? Math.min(12, Math.max(1, Math.round((Math.max(U[0].distanceTo(U[1]), U[1].distanceTo(U[2]), U[2].distanceTo(U[0])) * SIZE) / 3))) : 1;
    for (let x = 0; x < n; x++) for (let y = 0; x + y < n; y++) {
      const f = (x + 1 / 3) / n, g = (y + 1 / 3) / n, h = 1 - f - g, w = wide[k] / (n * n); whole += w;
      if (U[0]) uv.set(U[0].x * h + U[1].x * f + U[2].x * g, U[0].y * h + U[1].y * f + U[2].y * g);
      l.setRGB(L[0].r * h + L[1].r * f + L[2].r * g, L[0].g * h + L[1].g * f + L[2].g * g, L[0].b * h + L[1].b * f + L[2].b * g);
      a.set(0, 0, 0).addScaledVector(P[0], h).addScaledVector(P[1], f).addScaledVector(P[2], g);
      seen.push({ s: across(a), t: a.y, w, eye: apart(colorAt(m, U[0] ? uv : null, copies, c), l) > 0.3 });
    }
  });
  const sum = (q) => q.reduce((s, x) => s + x.w, 0); let on = seen.filter((s) => s.eye); if (m.userData.laid || sum(on) < whole * 0.04) on = seen;
  // From where to where it goes: the middle and the half of it (but for the outermost bits).
  const span = (of) => { const o = on.map((s) => [of(s), s.w]).sort((x, y) => x[0] - y[0]), total = sum(on); let run = 0, lo = o[0][0], hi = o.at(-1)[0]; for (const [v, w] of o) { if (run < total * 0.02) lo = v; run += w; if (run < total * 0.98) hi = v; } return [(lo + hi) / 2, Math.max(1e-6, (hi - lo) / 2) * 1.06]; };
  let [cs, hs] = span((s) => s.s), [ct, ht] = span((s) => s.t);
  // Two eyes on one patch: something on either side of it and next to nothing in the middle. (What
  // does run across the middle, a mouth, a brow, belongs to neither.)
  const m0 = cs, off = hs * 0.12, inner = (s) => Math.abs(s.s - m0) < off, pair = Math.min(sum(on.filter((s) => s.s < m0 - off)), sum(on.filter((s) => s.s > m0 + off))) > sum(on) * 0.3 && sum(on.filter(inner)) < sum(on) * 0.12;
  if (pair) {
    const row = (s) => Math.round(((s.t - ct) / ht) * 10), taken = new Set(on.filter(inner).map(row)), eyes = on.filter((s) => !taken.has(row(s)));
    if (sum(eyes) > sum(on) * 0.3) { on = eyes; [ct, ht] = span((s) => s.t); }
    [cs, hs] = span((s) => Math.abs(s.s - m0));
  }
  if (ht * 2 > height * 0.2) return;
  for (const i of V) { const s = across(E.at[i]); E.eyeAt.set([((pair ? Math.abs(s - m0) : s) - cs) / hs, (E.at[i].y - ct) / ht], i * 2); lid.get(i).toArray(E.eyeLid, i * 3); }
}

// Figure time: the eye materials get their own copies that close on the figure's blink. (Whatever
// else was done to the material's shader is still done.)
export function attachBlink(fig) {
  const u = { value: 0 }, mats = [], meshes = [];
  fig.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (!meshes.some((o) => o.geometry.attributes.eyeAt)) return;
  for (const o of meshes) {
    const swap = (m) => {
      // (An iris that is a picture of its own, laid over the eye, goes out with it.)
      const lid = isEye(m) && o.geometry.attributes.eyeAt, iris = !lid && m.userData.laid && /iris|pupil/i.test(m.name);
      if (!lid && !iris) return m;
      const c = m.clone();
      c.onBeforeCompile = (sh, r) => {
        m.onBeforeCompile(sh, r);
        sh.uniforms.uBlink = u;
        if (lid) sh.vertexShader = 'attribute vec2 eyeAt;\nattribute vec3 eyeLid;\nvarying vec2 vEyeAt;\nvarying vec3 vEyeLid;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvEyeAt = eyeAt; vEyeLid = eyeLid;');
        sh.fragmentShader = `uniform float uBlink;\n${lid ? 'varying vec2 vEyeAt;\nvarying vec3 vEyeLid;\n' : ''}` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${lid ? LID : IRIS}`);
      };
      c.customProgramCacheKey = () => `${m.customProgramCacheKey()} ${lid ? 'lid' : 'iris'}`;
      mats.push(c);
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  }
  fig.blink = { u, mats, next: 1 + Math.random() * 4, t: -1 };
}
// The lids meet on a shallow curve in the lower half of the eye.
const LID = `	if (uBlink > 0.0) {
		vec2 at = abs(vEyeAt);
		float meet = 0.35 * at.x * at.x - 0.45, from = vEyeAt.y - mix(1.2, meet, uBlink), to = mix(-1.2, meet, uBlink) - vEyeAt.y;
		float lid = max(smoothstep(-0.06, 0.06, from), smoothstep(-0.06, 0.06, to)) * (1.0 - smoothstep(1.1, 1.4, max(at.x, at.y)));
		float line = smoothstep(0.5, 1.0, uBlink) * (1.0 - smoothstep(0.05, 0.14, abs(from))) * (1.0 - smoothstep(0.7, 0.95, at.x));
		diffuseColor = mix(diffuseColor, vec4(vEyeLid * (1.0 - 0.8 * line), 1.0), lid);
	}`;
const IRIS = '	diffuseColor.a *= 1.0 - smoothstep(0.3, 0.7, uBlink);';

// Step the blink: shut over 0.07 s, open over 0.11, every 2 to 6 seconds, one in five twice.
export function updateBlink(fig, dt, open = true) {
  const B = fig.blink;
  if (!B) return;
  if (B.t < 0) {
    B.next -= dt;
    if (B.next <= 0) { B.t = 0; B.next = Math.random() < 0.2 ? 0.25 : 2 + Math.random() * 4; }
  } else B.t += dt;
  let k = 0;
  if (B.t >= 0) {
    k = B.t < 0.07 ? B.t / 0.07 : 1 - (B.t - 0.07) / 0.11;
    if (B.t > 0.18) { B.t = -1; k = 0; }
  }
  // Knocked flat, the eyes stay shut.
  B.u.value = open ? Math.max(0, Math.min(1, k)) : 1;
}
