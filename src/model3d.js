// Real 3D Pokémon models.
//
// The models come from the Pokémon 3D API asset collection (github.com/Pokemon-3D-api/assets),
// which gathers fan-extracted models of the official Pokémon game models from Sketchfab. They
// are Nintendo / Creatures / GAME FREAK property like the pixel sprites this game already
// uses; see README for the details. build/build_models3d.mjs converts them (one idle, run,
// walk, attack, damage, down and glad clip at most, 512px textures, meshopt compression) and
// packs them two to a file as models3d/<chunk>.js next to the page, each a call to
// __pbModels({id: base64Glb}). Species without a model are not in the game (ratings.js
// ALL_IDS); the generated figure from figure3d.js only stands in while a model loads.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_INDEX } from './models3d.js';
import { bodyOf, fitModel, setMeasured } from './body.js';
import { PLAYERS } from './ratings.js';
import { FIX } from './modelfix.js';
import { POSE } from './anim3d.js';
import { legAt, runOf } from './gait.js';
import { autoRig, coilBody, unskin } from './autorig.js';
import { prepareEyes, attachBlink } from './blink.js';

export const hasModel = (id) => MODEL_INDEX[id] != null;

const bank = { glb: {}, chunks: {} };
if (typeof window !== 'undefined') window.__pbModels = (m) => { Object.assign(bank.glb, m); };

function loadChunk(c) {
  if (bank.chunks[c] || typeof document === 'undefined') return;
  bank.chunks[c] = 'loading';
  const s = document.createElement('script');
  s.src = `models3d/${c}.js`;
  s.async = true;
  s.onload = () => { bank.chunks[c] = 'ready'; };
  // (A download that failed is tried again a little later, three times in all.)
  s.onerror = () => {
    bank.chunks[c] = 'failed'; tries[c] = (tries[c] ?? 0) + 1;
    if (tries[c] < 3) setTimeout(() => { if (bank.chunks[c] !== 'failed') return; delete bank.chunks[c]; for (const [id, T] of templates) if (T.failed && MODEL_INDEX[id] === c) T.failed = false; }, 15000);
  };
  document.head.appendChild(s);
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const templates = new Map(), tries = {};

// Another game: the species that are in neither of its teams are let go of, with whatever was
// downloaded for them. (Their file is asked for again when they are next needed; it comes out of the
// browser's cache.)
export function releaseModels(keep) {
  const again = (id) => { delete bank.glb[id]; const c = MODEL_INDEX[id]; if (bank.chunks[c] !== 'loading') delete bank.chunks[c]; };
  for (const [id, T] of templates) {
    if (T.parsing || (keep.has(id) && !T.failed)) continue;
    T.scene?.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const m of [].concat(o.material)) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
    });
    templates.delete(id); again(id);
  }
  for (const id of Object.keys(bank.glb)) if (!keep.has(+id)) again(id);
}

function b64ToBuffer(b64) {
  const bin = atob(b64), n = bin.length, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

// The template for a species: { ready, failed, scene, clips, scale, offset, height, width, depth }.
// Call every frame until ready; it starts the chunk download and parses once it has arrived.
export function modelTemplate(id) {
  let T = templates.get(id);
  if (!T) { T = { id, ready: false, failed: false, parsing: false, version: 1 }; templates.set(id, T); }
  if (T.ready || T.failed || T.parsing) return T;
  const c = MODEL_INDEX[id];
  if (c == null) { T.failed = true; return T; }
  if (bank.chunks[c] === 'failed') { T.failed = true; return T; }
  const b64 = bank.glb[id];
  // A chunk that ran without this species in it (a stale cached copy, an error page served in
  // its place) will never deliver it: give up on the model and keep the sprite figure.
  if (!b64 && bank.chunks[c] === 'ready') { T.failed = true; return T; }
  if (!b64) { loadChunk(c); return T; }
  T.parsing = true;
  loader.parse(b64ToBuffer(b64), '', (gltf) => {
    delete bank.glb[id];
    try { finish(T, gltf); } catch (e) { console.warn('model', id, e); T.failed = true; }
    T.parsing = false;
  }, (e) => { console.warn('model', id, e); T.failed = true; T.parsing = false; });
  return T;
}

function finish(T, gltf) {
  const scene = gltf.scene;
  cleanMeshes(scene, FIX[T.id]);
  if (FIX[T.id]?.bones === false) unskin(scene);
  if (FIX[T.id]?.rot) {
    const g = new THREE.Group();
    g.rotation.set(...FIX[T.id].rot);
    for (const c of [...scene.children]) g.add(c);
    scene.add(g);
    scene.updateMatrixWorld(true);
  }
  scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      // (Vertex colors in one format, without the alpha nobody uses: three.js looks a material's
      // shader up again whenever it goes from a mesh with it to one without.)
      const C = o.geometry.attributes.color;
      if (C?.itemSize === 4 && !mats.some((m) => m.transparent && /glass|aura|effect|fx/i.test(m.name))) {
        const rgb = new Float32Array(C.count * 3);
        for (let i = 0; i < C.count; i++) { rgb[i * 3] = C.getX(i); rgb[i * 3 + 1] = C.getY(i); rgb[i * 3 + 2] = C.getZ(i); }
        o.geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      }
      for (const m of mats) {
        // Game models are authored for toon shading; keep them readable under the stadium
        // lights: no metal, soft roughness, textures in sRGB.
        if (m.metalness != null) m.metalness = 0;
        if (m.roughness != null) m.roughness = Math.max(0.55, m.roughness);
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        m.side = THREE.FrontSide;
        // Some exports mark the whole body as alpha-blended (the texture's alpha holds a
        // shading mask, not transparency), which draws Corviknight and Quaquaval see-through
        // and out of order. Bodies are drawn solid.
        if (m.transparent && !/glass|aura|effect|fx/i.test(m.name)) { m.transparent = false; m.depthWrite = true; }
        // Flames come as a dark texture whose alpha is the shape (the games color them in a
        // shader): drawn glowing, orange or a ghost's violet, cut out by that alpha.
        if (/fire|flame/i.test(m.name) && m.emissive) {
          m.emissive.set(PLAYERS[T.id]?.types.includes('Ghost') ? '#7a63ff' : '#ff8a1e');
          m.emissiveIntensity = 1.1;
          if (m.map) m.alphaTest = 0.3;
        }
      }
    }
  });
  // Bare meshes get a skeleton built for them (autorig.js).
  let bones = 0;
  scene.traverse((o) => { if (o.isBone) bones++; });
  if (!bones) T.autoRig = autoRig(scene, !!PLAYERS[T.id]?.types.includes('Flying'), FIX[T.id]?.body === 'quad', FIX[T.id]?.legs, FIX[T.id]?.arms !== false);
  const clips = {};
  if (FIX[T.id]?.clips !== false) for (const c of gltf.animations) clips[c.name] = c;
  if (FIX[T.id]?.gaits === false) { delete clips.walk; delete clips.run; }
  for (const k of ['idle', 'walk', 'run']) if (clips[k]) stripRootMotion(clips[k]);
  dropBrokenClips(scene, clips);
  // Long straight bodies are coiled (a clip would pose them itself).
  if (!clips.idle) T.coiled = coilBody(scene, posedPoints(scene, null).pts);
  // Measure in the idle pose, from the posed vertices themselves (skinned ones follow the
  // bones): the feet, the height of the body without the last few percent of spikes and wing
  // tips, the core of the mass (the middle 80% of the vertices to the side and front to back)
  // and the tips of everything (but a stray vertex or two). The model is centered on its core,
  // so a long tail does not push the body off its spot.
  const { xs, ys, zs } = posedPoints(scene, clips.idle);
  const yMin = ys[0], yTop = q(ys, 0.97);
  const cx = (q(xs, 0.1) + q(xs, 0.9)) / 2, cz = (q(zs, 0.1) + q(zs, 0.9)) / 2;
  const core = { side: Math.max(cx - q(xs, 0.1), q(xs, 0.9) - cx), front: q(zs, 0.9) - cz, back: cz - q(zs, 0.1) };
  const tips = { side: Math.max(cx - q(xs, 0.002), q(xs, 0.998) - cx), front: q(zs, 0.998) - cz, back: cz - q(zs, 0.002) };
  const B = bodyOf(T.id);
  prepareEyes(scene, yTop - yMin);
  const s = fitModel(B, yTop - yMin, core, tips);
  // The footprint formations space this Pokémon by: what is actually drawn.
  const gw = T.coiled ? 1 : B.girth ?? 1; // a coiled serpent has its girth already
  setMeasured(T.id, tips.side * s * gw, tips.front * s * gw, tips.back * s * gw);
  Object.assign(T, {
    ready: true, scene, clips, scale: s, girth: gw,
    offset: new THREE.Vector3(-cx, -yMin, -cz),
    core: (core.front + core.back) * s * gw, height: (yTop - yMin) * s, fullHeight: (ys[ys.length - 1] - yMin) * s, width: tips.side * 2 * s * gw, depth: (tips.front + tips.back) * s * gw,
  });
}

const q = (a, f) => a[Math.min(a.length - 1, Math.max(0, Math.floor(f * (a.length - 1))))];

// The model's vertices as drawn in a pose (a clip at time t, or the bind pose), sorted along
// each axis, about 9000 of them; with perMesh, each visible mesh's bounds as well.
// Props that are part of the body's own mesh (a pendulum, a berry, a pair of spoons) but joined to
// nothing: the separate pieces a species' entry in modelfix.js names are cut out of the geometry,
// before anything is measured or rigged. test gets each piece's box, in fractions of the model's.
function dropLoose(scene, meshes, test) {
  scene.updateMatrixWorld(true);
  const all = new THREE.Box3(), v = new THREE.Vector3();
  const parts = meshes.map((o) => {
    const g = o.geometry, pos = g.attributes.position, ix = g.index, n = pos.count, at = new Float32Array(n * 3);
    if (o.isSkinnedMesh) o.skeleton.update();
    // (Vertices on one spot are one point: the pieces are not split along the seams of the texture.)
    const root = new Int32Array(n), spot = new Map(), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, v); v.applyMatrix4(o.matrixWorld);
      all.expandByPoint(v); v.toArray(at, i * 3);
      const k = `${v.x.toPrecision(5)},${v.y.toPrecision(5)},${v.z.toPrecision(5)}`; root[i] = spot.get(k) ?? i; if (root[i] === i) spot.set(k, i);
    }
    const corner = (c) => (ix ? ix.getX(c) : c), corners = ix ? ix.count : n;
    for (let c = 0; c < corners; c += 3) { const a = find(corner(c)); root[find(corner(c + 1))] = a; root[find(corner(c + 2))] = a; }
    const box = new Map(); for (let i = 0; i < n; i++) { const r = find(i); if (!box.has(r)) box.set(r, new THREE.Box3()); box.get(r).expandByPoint(v.fromArray(at, i * 3)); }
    return { o, g, n, find, corner, corners, box };
  });
  const size = all.getSize(new THREE.Vector3());
  for (const { o, g, n, find, corner, corners, box } of parts) {
    const out = new Set([...box].filter(([, b]) => test(b.min.clone().sub(all.min).divide(size), b.max.clone().sub(all.min).divide(size))).map(([r]) => r));
    if (!out.size) continue;
    const keep = []; const to = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) if (!out.has(find(i))) { to[i] = keep.length; keep.push(i); }
    const cut = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) {
      const src = a.isInterleavedBufferAttribute ? a.data.array : a.array, b = new THREE.BufferAttribute(new src.constructor(keep.length * a.itemSize), a.itemSize, a.normalized);
      keep.forEach((i, j) => { for (let c = 0; c < a.itemSize; c++) b.array[j * a.itemSize + c] = a.isInterleavedBufferAttribute ? src[i * a.data.stride + a.offset + c] : src[i * a.itemSize + c]; });
      cut.setAttribute(k, b);
    }
    const tri = []; for (let c = 0; c < corners; c += 3) if (to[corner(c)] >= 0) tri.push(to[corner(c)], to[corner(c + 1)], to[corner(c + 2)]);
    cut.setIndex(tri);
    o.geometry = cut;
  }
}

function posedPoints(scene, clip, t = 0.01, perMesh = false) {
  const probe = cloneSkinned(scene);
  if (clip) { const mx = new THREE.AnimationMixer(probe); mx.clipAction(clip).play(); mx.update(t); }
  probe.updateMatrixWorld(true);
  const src = [], dst = [];
  scene.traverse((o) => { if (o.isMesh) src.push(o); });
  probe.traverse((o) => { if (o.isMesh) dst.push(o); });
  let total = 0;
  for (const o of dst) if (o.visible) total += o.geometry.attributes.position.count;
  const stride = Math.max(1, Math.floor(total / 9000));
  const xs = [], ys = [], zs = [], pts = [], boxes = [];
  const v = new THREE.Vector3();
  dst.forEach((o, k) => {
    if (!o.visible) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    const pos = o.geometry.attributes.position, box = perMesh ? new THREE.Box3() : null;
    for (let i = 0; i < pos.count; i += perMesh ? Math.max(1, Math.floor(pos.count / 400)) : stride) {
      v.fromBufferAttribute(pos, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, v);
      v.applyMatrix4(o.matrixWorld);
      if (!Number.isFinite(v.x + v.y + v.z)) continue;
      if (box) box.expandByPoint(v);
      else { xs.push(v.x); ys.push(v.y); zs.push(v.z); pts.push(v.x, v.y, v.z); }
    }
    if (box) boxes.push({ mesh: src[k], box, n: pos.count });
  });
  for (const a of [xs, ys, zs]) a.sort((m, n) => m - n);
  return { xs, ys, zs, pts, boxes };
}

// Some clips throw the body apart (Marshadow's idle flings its vertices twenty yards out):
// a clip whose pose spreads the body to well over twice its bind-pose size is dropped.
function dropBrokenClips(scene, clips) {
  const size = (P) => Math.max(q(P.xs, 0.98) - q(P.xs, 0.02), q(P.ys, 0.98) - q(P.ys, 0.02), q(P.zs, 0.98) - q(P.zs, 0.02));
  const bind = size(posedPoints(scene, null));
  for (const [k, c] of Object.entries(clips)) {
    const worst = Math.max(...[0.25, 0.75].map((f) => size(posedPoints(scene, c, Math.max(0.01, c.duration * f)))));
    if (!(worst < bind * 2.5)) delete clips[k];
  }
}

// What the exports carry besides the Pokémon: lower-detail copies of the body (LOD meshes,
// all drawn on top of each other), and shadow discs or other untextured helper meshes left
// unskinned in a skinned model (Marshadow stands on a black disc).
function cleanMeshes(scene, fix) {
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (fix?.hide) for (const o of meshes) if (fix.hide.test(o.name) || [].concat(o.material).some((m) => fix.hide.test(m.name))) o.visible = false;
  if (fix?.loose) dropLoose(scene, meshes.filter((o) => o.visible), fix.loose);
  const skinned = meshes.some((o) => o.isSkinnedMesh);
  const lod = (o) => /(^|[_\s.])lod\d|_lod_?\d/i.test(o.name) || [].concat(o.material).some((m) => /lod\d/i.test(m.name));
  // (Some exports hold only the lower-detail meshes: those stay.)
  const full = meshes.some((o) => !lod(o));
  for (const o of meshes) {
    const mats = [].concat(o.material);
    const helper = skinned && !o.isSkinnedMesh && mats.every((m) => !m.map && !o.geometry.attributes.color);
    if ((full && lod(o)) || helper || /shadow|(^|_)shdw|(^|_)ball_?shape/i.test(o.name)) o.visible = false;
  }
  // Repeated bodies: meshes with the same materials and the same bounds as a bigger one.
  // Bounds as drawn (posed through the skin: a quantized skinned mesh's own box is just the
  // unit cube, so Starmie's rings would all look alike).
  const drawn = new Map(posedPoints(scene, null, 0.01, true).boxes.map((e) => [e.mesh, e.box]));
  const key = (o) => { const b = drawn.get(o); if (!b) return o.uuid;
    const c = b.getCenter(_v), z = b.getSize(_v2);
    return [...[].concat(o.material).map((m) => m.uuid), ...[c.x, c.y, c.z, z.x, z.y, z.z].map((x) => x.toFixed(3))].join(); };
  const best = new Map();
  for (const o of meshes) {
    if (!o.visible) continue;
    const k = key(o), n = o.geometry.attributes.position.count, b = best.get(k);
    if (!b) best.set(k, o);
    else if (n > b.geometry.attributes.position.count) { b.visible = false; best.set(k, o); } else o.visible = false;
  }
}

// Many run and walk clips carry root motion: the model's origin (or hips) travels forward over
// the clip and jumps back when it loops. The simulation already moves the player, so that
// drift is taken out of every looping clip: each position track loses its straight-line travel
// from first key to last and keeps only the bob and sway around it, so the loop closes. So with the
// turns: a clip that ends in another pose than it began in (Baxcalibur's idle) is brought back to it
// over the whole loop, not in the one frame at its seam.
function stripRootMotion(clip) {
  for (const tr of clip.tracks) {
    const t = tr.times, v = tr.values, n = t.length, w = v.length / n, span = t[n - 1] - t[0];
    if (n < 2 || !(span > 0)) continue;
    if (w === 4 && tr.name.endsWith('.quaternion')) {
      const back = new THREE.Quaternion().fromArray(v), k = new THREE.Quaternion().fromArray(v, (n - 1) * 4).invert();
      back.multiply(k).normalize(); if (back.w < 0) back.set(-back.x, -back.y, -back.z, -back.w);
      if (back.w > 0.99999) continue;
      for (let i = 0; i < n; i++) k.fromArray(v, i * 4).premultiply(_q.identity().slerp(back, (t[i] - t[0]) / span)).toArray(v, i * 4);
      continue;
    }
    if (w !== 3 || !tr.name.endsWith('.position')) continue;
    const d = [0, 1, 2].map((c) => v[(n - 1) * 3 + c] - v[c]);
    if (Math.hypot(...d) < 1e-6) continue;
    for (let i = 0; i < n; i++) {
      const u = (t[i] - t[0]) / span;
      for (let c = 0; c < 3; c++) v[i * 3 + c] -= d[c] * u;
    }
  }
}

// One player's instance: group (yards) > pivot (whole-body lean, lift) > model (scaled).
// What a skinned body's shadow is drawn with, kept apart from what everything else's is: with one
// for both, three.js looks the shader up again every time it goes from the one kind to the other.
const SKIN_SHADOW = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
export function makeModelFigure(T) {
  const model = cloneSkinned(T.scene);
  model.traverse((o) => { if (o.isSkinnedMesh && ![].concat(o.material).some((m) => m.alphaTest > 0)) o.customDepthMaterial = SKIN_SHADOW; });
  model.position.copy(T.offset);
  const scaled = new THREE.Group();
  scaled.scale.set(T.scale * (T.girth ?? 1), T.scale, T.scale * (T.girth ?? 1));
  scaled.add(model);
  const pivot = new THREE.Group();
  pivot.add(scaled);
  const group = new THREE.Group();
  group.add(pivot);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const [k, c] of Object.entries(T.clips)) actions[k] = mixer.clipAction(c);
  const fig = { model: true, group, pivot, root: model, mixer, actions, cur: null, version: T.version, template: T, limbW: 0 };
  fig.rig = buildRig(model, T.id);
  attachBlink(fig);
  fig.hipH = fig.rig?.legs ? Math.max(0, (fig.rig.hipY + T.offset.y) * T.scale) : 0;
  contacts(fig);
  playClip(fig, 'idle', 0);
  if (T.tailUp === undefined) {
    fig.mixer.update(0); keepClip(fig);
    T.tailUp = raiseTail(fig);
    if (fig.rig?.quad || !fig.rig?.hands?.R) holdPoint(fig);
  }
  return fig;
}

// ---------- the ground ----------
// Where each foot meets the turf: the few lowest vertices of the bind pose skinned to each leg
// (and to each front leg of a four-legged body), and a sparse sample of the whole skin. Found
// once per species on its first figure (clones keep the mesh order, so the indices carry
// over). groundFeet then sets the body's height each frame so the lowest foot is where the
// animation wants it (on the turf, or in the air at the top of a stride, a jump, a hop),
// instead of guessing from the crouch: a leg swung out or folded up no longer leaves the body
// floating, and a leg swung through the turf no longer sinks it.
const FOOT_K = 6;
// Legs, and a four-legged body's front legs (the top of each arm chain).
const footRoots = (R) => (R?.bones ?? []).filter((e) => (e.part === 'leg' && e.depth === 0) || (R.quad && e.part === 'arm' && !R.bones.some((o) => o.part === 'arm' && o.bone === e.bone.parent)));
function contacts(fig) {
  const T = fig.template, R = fig.rig;
  const meshes = [];
  fig.root.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
  if (!T.contact) {
    const limb = new Map();
    // Legs, and a four-legged body's front legs (the top of each arm chain).
    const roots = footRoots(R);
    roots.forEach((e, k) => e.bone.traverse((c) => { if (c.isBone && !limb.has(c)) limb.set(c, k); }));
    fig.root.updateMatrixWorld(true);
    const best = roots.map(() => []), floor = [];
    // (How wide he is on his right at the height a ball is carried at, without arms, wings and
    // tail, and how far forward that is: see carryPoint in rigdrive.js.)
    const off = new Set(), flank = [];
    for (const e of R?.bones ?? []) if (e.part === 'wing' || e.part === 'tail' || (e.part === 'arm' && !R.quad)) e.bone.traverse((c) => off.add(c));
    let total = 0;
    for (const o of meshes) total += o.geometry.attributes.position.count;
    const stride = Math.max(1, Math.floor(total / 24000)), fstride = Math.max(1, Math.floor(total / 64));
    meshes.forEach((o, mi) => {
      if (FIX[T.id]?.trail?.test(o.name)) return;
      const g = o.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      for (let i = 0; i < pos.count; i += stride) {
        if (i % fstride === 0) floor.push([mi, i]);
        const skin = o.isSkinnedMesh && si;
        let bi = 0, bw = -1;
        if (skin) for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; bi = si.getComponent(i, c); } }
        const k = skin ? limb.get(o.skeleton.bones[bi]) : null, body = i % (stride * 4) === 0 && !(skin && off.has(o.skeleton.bones[bi]));
        if (k == null && !body) continue;
        _v.fromBufferAttribute(pos, i); if (skin) o.applyBoneTransform(i, _v); _v.applyMatrix4(o.matrixWorld);
        if (body && _v.y > T.height * 0.4 && _v.y < T.height * 0.62 && _v.x < 0 && (!R?.quad || _v.z > 0)) flank.push([-_v.x, _v.z]);
        if (k == null) continue;
        best[k].push([mi, i, _v.y, _v.z, _v.x]);
      }
    });
    flank.sort((a, b) => a[0] - b[0]);
    const wide = flank[Math.floor(flank.length * 0.96)]?.[0] ?? T.width * 0.3, at = flank.filter((p) => p[0] > wide * 0.75);
    T.flank = { x: wide, y: T.height * 0.52, z: at.reduce((s, p) => s + p[1], 0) / (at.length || 1), front: Math.max(0.1, ...flank.map((p) => p[1])) };
    // A foot touches the turf at its lowest points, and tilted, at its toes, its heel or its sides:
    // the ends of the sole each way, then whatever is lowest.
    best.forEach((L, k) => {
      L.sort((a, b) => a[2] - b[2]);
      const sole = L.filter((p) => p[2] < L[0][2] + T.height * 0.035 && Math.hypot(p[3] - L[0][3], p[4] - L[0][4]) < T.height * 0.2), pick = new Set(sole.slice(0, 1));
      for (const c of [3, 4]) for (const d of [1, -1]) if (sole.length) pick.add(sole.reduce((a, b) => ((b[c] - a[c]) * d > 0 ? b : a)));
      for (const p of L) if (pick.size >= FOOT_K) break; else pick.add(p);
      best[k] = [...pick];
    });
    // How far a foot sweeps per radian its leg swings (in yards): the hip-to-sole distance
    // as the leg is actually bent, measured by swinging each hind leg a little.
    let sweep = 0, ns = 0, fsw = 0, nf = 0;
    const slide = [], own = [];
    roots.forEach((e, k) => {
      if (!best[k].length) return;
      // (With an ankle the sole stays level, so it goes as far as the ankle does.)
      const A = R.ankles.find((a) => a.thigh === e || a.thigh.bone.parent === e.bone), ankle = A?.foot.bone;
      if (A) e = A.thigh;
      // A foot with no ankle, longer than the leg over it (Snorlax, Beartic, Mawile), would flap up
      // and down on a swinging leg. It steps by sliding along under the body, sole level, and
      // lifting on its way. (slide: the yards it goes per radian of a swing; unit: how many of its
      // parent's lengths make a yard.)
      const hip = _v.setFromMatrixPosition(e.bone.matrixWorld).clone(), deep = Math.max(0.02, hip.y - best[k][0][2]);
      if (!A && e.part === 'leg' && best[k].some((p) => Math.abs(p[3] - hip.z) > deep * 0.7)) {
        const at0 = e.bone.position.clone(); e.bone.position.add(e.fwd); fig.root.updateMatrixWorld(true);
        const unit = 1 / Math.max(1e-6, _v.setFromMatrixPosition(e.bone.matrixWorld).distanceTo(hip)), yards = Math.max(T.height * 0.12, Math.min(T.height * 0.28, deep));
        e.bone.position.copy(at0); fig.root.updateMatrixWorld(true);
        slide[k] = { unit, yards }; sweep += yards; ns++; return;
      }
      const at = () => { fig.root.updateMatrixWorld(true); if (ankle) return _v.setFromMatrixPosition(ankle.matrixWorld).z; let z = 0; for (const [mi, i] of best[k]) { _v.fromBufferAttribute(meshes[mi].geometry.attributes.position, i); meshes[mi].applyBoneTransform(i, _v); _v.applyMatrix4(meshes[mi].matrixWorld); z += _v.z; } return z / best[k].length; };
      const z0 = at(), q0 = e.bone.quaternion.clone();
      e.bone.quaternion.premultiply(_q.setFromAxisAngle(e.lat, 0.2));
      const z1 = at();
      e.bone.quaternion.copy(q0);
      own[k] = Math.abs(z1 - z0) / 0.2;
      if (e.part === 'leg') { sweep += own[k]; ns++; } else { fsw += own[k]; nf++; }
    });
    // How deep the knees bend as the weight comes over them, for the hips to keep the height they
    // have with the foot half a step ahead of them or behind (gait.js, give): deep on legs that
    // stand straight, hardly at all on legs that stand bent already. (An elbow bends the other way.)
    // Also how far the foot hangs behind the hip as he stands (hang: the stride goes either side of
    // straight down, or he would come down hard on the leg in front and fall off the one behind),
    // and how far the thigh has to come up for a bend of the knee to leave the foot where it is
    // (share: half of it when thigh and shin are the same length, nearly all of it on a short thigh).
    const shape = (front) => {
      const k = roots.findIndex((e, i) => best[i].length && front === (e.part === 'arm')), none = { bend: 0.6, hang: 0, share: 0.5 };
      if (k < 0 || slide[k]) return none;
      const A = R.ankles.find((a) => a.thigh === roots[k] || a.thigh.bone.parent === roots[k].bone), thigh = A?.thigh ?? roots[k], shin = A?.shin.bone ? A.shin : thigh.shin, by = front ? foldOf(T) : 1;
      if (!shin) return none;
      const hip = thigh.bone, knee = shin.bone, q1 = hip.quaternion.clone(), q2 = knee.quaternion.clone(), joint = (b) => _v.setFromMatrixPosition(b.matrixWorld).clone();
      const foot = () => {
        fig.root.updateMatrixWorld(true);
        if (A) return joint(A.foot.bone);
        const c = new THREE.Vector3();
        for (const [mi, i] of best[k]) { _v.fromBufferAttribute(meshes[mi].geometry.attributes.position, i); meshes[mi].applyBoneTransform(i, _v); c.add(_v.applyMatrix4(meshes[mi].matrixWorld)); }
        return c.divideScalar(best[k].length);
      };
      const f = foot(), h = joint(hip), j = joint(knee);
      // (No ankle: the foot is one piece with the shin and tilts with it, so there is little to bend.)
      if (!A) return { bend: 0.2, hang: 0, share: Math.max(0.25, Math.min(0.9, (j.y - f.y) / Math.max(1e-3, h.y - f.y))) };
      const hang = Math.max(-0.5, Math.min(0.5, Math.atan2(h.z - f.z, Math.max(1e-3, h.y - f.y)))), share = Math.max(0.25, Math.min(0.9, (j.y - f.y) / Math.max(1e-3, h.y - f.y)));
      const deep = (a, k) => { hip.quaternion.copy(q1).premultiply(_q.setFromAxisAngle(thigh.lat, a - hang - by * k * share)); knee.quaternion.copy(q2).premultiply(_q.setFromAxisAngle(shin.lat, by * k)); return h.y - foot().y; };
      const want = (deep(0.45, 0) + deep(-0.45, 0)) / 2;
      let bend = 0.1;
      while (bend < 1 && deep(0, bend) > want) bend += 0.05;
      hip.quaternion.copy(q1); knee.quaternion.copy(q2);
      return { bend, hang, share };
    };
    const legs = [shape(false), shape(true)];
    fig.root.updateMatrixWorld(true);
    T.contact = { legs, slide, gain: own.map((s) => (ns && s > 1e-4 ? Math.max(0.5, Math.min(1.8, sweep / ns / s)) : 1)), feet: best.flat().map(([mi, i]) => [mi, i]), limbs: best.map((L) => L.length), front: roots.map((e) => e.part === 'arm'), floor, sweep: ns ? sweep / ns : 0, frontGain: ns && nf && fsw > 1e-4 ? Math.max(0.6, Math.min(1.8, (sweep / ns) / (fsw / nf))) : 1 };
  }
  const C = T.contact;
  fig.feet = C.feet.length ? C.feet.map(([mi, i]) => ({ o: meshes[mi], i })).filter((p) => p.o) : null;
  fig.footLimbs = C.limbs;
  fig.footFront = C.front;
  fig.legs = C.legs;
  // Each leg swings as far as it needs to keep pace with the others, longer or shorter than it.
  footRoots(R).forEach((e, k) => { (R.ankles.find((a) => a.thigh === e || a.thigh.bone.parent === e.bone)?.thigh ?? e).gain = C.gain[k] ?? 1; if (C.slide[k]) { e.slide = { at: e.bone.position.clone(), ...C.slide[k] }; if (e.shin) e.shin.still = true; } });
  // Feet that cannot be held level (no ankle) make for short steps.
  fig.stiff = !!R && R.legs > 0 && !R.ankles.length;
  // A four-legged body's front legs swing as far as they need to keep pace with the hind ones.
  fig.frontGain = C.frontGain ?? 1;
  fig.legSweep = C.sweep || fig.hipH;
  fig.floor = C.floor.map(([mi, i]) => ({ o: meshes[mi], i })).filter((p) => p.o);
  const loose = new Set();
  for (const e of R?.bones ?? []) if (e.part === 'tail' || e.part === 'wing') e.bone.traverse((c) => loose.add(c));
  fig.solid = fig.floor.filter(({ o, i }) => { if (!o.isSkinnedMesh) return true; const { skinIndex: si, skinWeight: sw } = o.geometry.attributes; let b = 0; for (let c = 1; c < 4; c++) if (sw.getComponent(i, c) > sw.getComponent(i, b)) b = c; return !loose.has(o.skeleton.bones[si.getComponent(i, b)]); });
  fig.tail = tailPoints(fig, meshes, C);
  fig.touch = touchPoints([...(fig.feet ?? []), ...fig.floor, ...fig.tail]);
  C.pace ??= Object.fromEntries(['walk', 'run'].map((k) => [k, fig.feet && fig.actions[k] ? clipPace(fig, fig.actions[k]) : 0]));
}
// Where a tail would touch the turf: along its length, the lowest of it as he stands. For a body
// on its feet (groundFeet keeps the tail over the turf); picked once per species.
function tailPoints(fig, meshes, C) {
  const T = fig.template, tails = fig.feet && FIX[T.id]?.body !== 'flyer' ? fig.rig?.bones.filter((e) => e.part === 'tail' && e.depth === 0) ?? [] : [];
  if (!tails.length) return [];
  if (!C.tail) {
    const on = new Map(), bins = new Map();
    let n = 0, long = 0;
    tails.forEach((e, k) => { const at = new THREE.Vector3().setFromMatrixPosition(e.bone.matrixWorld); e.bone.traverse((c) => on.set(c, { k, at })); });
    for (const o of meshes) n += o.geometry.attributes.position.count;
    const all = [];
    meshes.forEach((o, mi) => {
      const { position: pos, skinIndex: si, skinWeight: sw } = o.geometry.attributes;
      if (!o.isSkinnedMesh || !si || FIX[T.id]?.trail?.test(o.name)) return;
      for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(n / 9000))) {
        let b = 0; for (let c = 1; c < 4; c++) if (sw.getComponent(i, c) > sw.getComponent(i, b)) b = c;
        const t = on.get(o.skeleton.bones[si.getComponent(i, b)]);
        if (!t) continue;
        o.applyBoneTransform(i, _v.fromBufferAttribute(pos, i)).applyMatrix4(o.matrixWorld);
        const d = _v.distanceTo(t.at); long = Math.max(long, d);
        all.push({ mi, i, k: t.k, d, y: _v.y });
      }
    });
    for (const p of all) { const b = `${p.k}:${Math.min(5, Math.floor((p.d / long) * 6))}`; for (const [key, s] of [[b, 1], [`${b}t`, -1]]) { const q = bins.get(key); if (!q || p.y * s < q.y * s) bins.set(key, p); } }
    C.tail = [...new Set([...bins.values()])].map((p) => [p.mi, p.i]); C.tailLong = Math.max(0.2, long);
  }
  fig.tailLong = C.tailLong;
  return C.tail.map(([mi, i]) => ({ o: meshes[mi], i })).filter((p) => p.o);
}
// How far (radians) the tail has to come up for a body to stand on its feet: Articuno, Noivern and
// Zapdos are modelled in flight, the tail hanging down past the feet, and stood on it as on a pole.
// Found once per species, in the pose he stands in.
function raiseTail(fig) {
  const R = fig.rig, tails = R?.bones.filter((e) => e.part === 'tail' && e.depth === 0) ?? [], H = fig.template.height;
  if (!fig.feet || !tails.length || R.quad || FIX[fig.template.id]?.body === 'flyer') return 0;
  const on = new Set(), pts = [], rest = [];
  for (const e of tails) e.bone.traverse((c) => on.add(c));
  fig.root.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return;
    const { skinIndex: si, skinWeight: sw } = o.geometry.attributes;
    for (let i = 0; i < si.count; i += Math.max(1, Math.floor(si.count / 1500))) { let b = 0, bw = -1; for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; b = si.getComponent(i, c); } } (on.has(o.skeleton.bones[b]) ? pts : rest).push({ o, i }); }
  });
  const low = (l) => { let y = Infinity; for (const { o, i } of l) y = Math.min(y, o.applyBoneTransform(i, _v.fromBufferAttribute(o.geometry.attributes.position, i)).applyMatrix4(o.matrixWorld).y); return y; };
  const at = tails.map((e) => e.bone.quaternion.clone());
  // (As high as his feet, or as whatever else of him is on the turf: a skirt, a belly.)
  const floor = Math.min(low(fig.feet), low(rest));
  if (low(pts) > floor - H * 0.08) return 0;
  let up = 0, best = -Infinity;
  for (let a = 0; a < 1.45; a += 0.12) {
    tails.forEach((e, k) => e.bone.quaternion.copy(at[k]).premultiply(_q.setFromAxisAngle(e.lat, a)));
    fig.group.updateMatrixWorld(true);
    const y = low(pts) - floor;
    if (y > best + H * 0.01) { best = y; up = a; }
    if (y > -H * 0.04) break;
  }
  tails.forEach((e, k) => e.bone.quaternion.copy(at[k])); fig.group.updateMatrixWorld(true);
  return up;
}
// Where a body with no hand for the ball has it (T.flank): against its right side, on the skin as it
// is just there as he stands. On four legs that is the shoulder, over the front legs: the widest part
// of a Mamoswine are its tusks, and the ball hung in the air beside them. On any other it is where his
// trunk is widest. Found once per species.
function holdPoint(fig) {
  const T = fig.template, R = fig.rig, H = T.height, F = T.flank, C = Math.max(0.3, T.core), four = !!R?.quad, sides = [], off = new Set();
  fig.group.updateMatrixWorld(true);
  for (const e of R?.bones ?? []) if (e.part === 'wing' || e.part === 'tail' || (e.part === 'arm' && !four)) e.bone.traverse((c) => off.add(c));
  const meshes = []; let n = 0;
  fig.root.traverse((o) => { if (o.isMesh && o.visible && !FIX[T.id]?.trail?.test(o.name)) { meshes.push(o); n += o.geometry.attributes.position.count; } });
  _pi.copy(fig.pivot.matrixWorld).invert();
  for (const o of meshes) {
    const { position: pos, skinIndex: si, skinWeight: sw } = o.geometry.attributes;
    for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(n / 6000))) {
      let b = 0, bw = -1;
      if (o.isSkinnedMesh) { for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; b = si.getComponent(i, c); } } if (off.has(o.skeleton.bones[b])) continue; }
      _v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, _v); _v.applyMatrix4(o.matrixWorld);
      if (_v.x < 0) sides.push([-_v.x, _v.y, _v.z, o, i]);
    }
  }
  // His side at a height and a length: the skin farthest out there that the ball really lies against.
  // (Farther out still there may be a knee, a fin or an ear, with nothing next to it.)
  const side = (y, z) => {
    let l = [], best = { x: F.x, d: 9 };
    for (let k = 1; k < 5 && l.length < 6; k++) l = sides.filter((p) => Math.abs(p[1] - y) < H * 0.05 * k && Math.abs(p[2] - z) < C * 0.07 * k);
    for (const [x] of l.sort((a, b) => b[0] - a[0])) {
      const d = sides.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x - 0.08, p[1] - y, p[2] - z)), 9);
      if (d < best.d - 0.02) best = { x, d };
      if (d < 0.11) break;
    }
    return best;
  };
  const legs = four ? R.bones.filter((e) => e.part === 'arm' && e.depth === 0) : [], at = [];
  if (legs.length) {
    F.z = Math.max(0, Math.min(C * 0.3, legs.reduce((s, e) => s + _v.setFromMatrixPosition(e.bone.matrixWorld).z, 0) / legs.length));
    // (Under the line of the back, where that is lower than half his height.)
    const top = sides.filter((p) => Math.abs(p[2] - F.z) < C * 0.1).map((p) => p[1]).sort((a, b) => a - b);
    F.y = Math.min(F.y, 0.78 * (top[Math.floor(top.length * 0.97)] ?? H));
    at.push(F.z);
  } else {
    const band = sides.filter((p) => p[1] > H * 0.4 && p[1] < H * 0.62).sort((a, b) => a[0] - b[0]), out = band.filter((p) => p[0] > (band[Math.floor(band.length * 0.96)]?.[0] ?? F.x) * 0.75);
    at.push(out.reduce((s, p) => s + p[2], 0) / (out.length || 1));
  }
  // (Where there is nothing of him to hold it against, a little farther along, or higher or lower.)
  let best = 9; const y0 = F.y;
  for (const y of [y0, H * 0.4, H * 0.64, H * 0.76]) for (const z of [...at, 0, C * 0.15, -C * 0.15, C * 0.3]) { if (best < 0.14) break; const s = side(y, z); if (s.d < best - 0.03) { best = s.d; F.x = s.x; F.y = y; F.z = z; } }
  // The skin it rests against there. The ball goes where that goes, on a body that winds or bobs.
  const on = sides.reduce((a, p) => { const d = Math.hypot(p[0] - F.x, p[1] - F.y, p[2] - F.z); return !a || d < a.d ? { d, p } : a; }, null)?.p;
  if (on) { const all = []; fig.root.traverse((o) => { if (o.isMesh) all.push(o); }); F.pin = { mesh: all.indexOf(on[3]), i: on[4], at: new THREE.Vector3(-on[0], on[1], on[2]).applyMatrix4(_pi) }; }
}
// How far the skin the ball rests against has moved from where it is as he stands, in the frame of
// his body (fig.pivot, whose matrices are up to date).
export function pinShift(fig, out) {
  const P = fig.template.flank.pin;
  if (!P) return out.set(0, 0, 0);
  if (!fig.pinOn) { const all = []; fig.root.traverse((o) => { if (o.isMesh) all.push(o); }); fig.pinOn = all[P.mesh]; }
  const o = fig.pinOn;
  out.fromBufferAttribute(o.geometry.attributes.position, P.i);
  if (o.isSkinnedMesh) o.applyBoneTransform(P.i, out);
  return fig.pivot.worldToLocal(out.applyMatrix4(o.matrixWorld)).sub(P.at);
}
// How fast the turf has to pass under a model's own walk or run for a planted foot to stay where it
// was put down (yards a second, at the clip's own speed): the clip played through once per species and
// read off the feet that are down. rigdrive.js plays it faster or slower to match. 0 for a body that
// shuffles on the spot or glides: it has no such speed.
function clipPace(fig, action) {
  const D = action.getClip().duration, N = 32, H = fig.template.height, rows = [], back = [];
  action.reset().play();
  for (let k = 0; k <= N; k++) {
    action.time = (D * (k % N)) / N;
    fig.mixer.update(0); fig.group.updateMatrixWorld(true); poseTouch(fig);
    rows.push(fig.feet.map((p) => [p.at.y, p.at.z]));
  }
  action.stop();
  const floor = Math.min(...rows.flat().map((p) => p[0])) + H * 0.03;
  for (let k = 0; k < N; k++) rows[k].forEach(([y, z], i) => { const [y1, z1] = rows[k + 1][i], v = ((z - z1) * N) / D; if (y < floor && y1 < floor && v > 0) back.push(v); });
  back.sort((a, b) => a - b);
  const v = back[Math.floor(back.length * 0.7)] ?? 0;
  return v > H * 0.3 ? v : 0;
}

const _gi = new THREE.Matrix4();
// The points that decide how a body stands are looked at two or three times a frame for every
// Pokémon, and three's applyBoneTransform works four bone matrices out again for each vertex. So
// each keeps its place in the mesh ready, with the bones it hangs on (touchPoints, once), all of
// them are posed together in the pivot's own space (poseTouch, once a frame), and whatever the
// pivot does after that moves the points, not the whole skeleton again.
const _pi = new THREE.Matrix4(), _bm = new THREE.Matrix4();
function touchPoints(pts) {
  const by = new Map();
  for (const p of pts) {
    const o = p.o, A = o.geometry.attributes;
    let M = by.get(o);
    if (!M) by.set(o, M = { o, pts: [], bones: [], mats: [new THREE.Matrix4()] });
    M.pts.push(p);
    p.at = new THREE.Vector3();
    p.base = new THREE.Vector3().fromBufferAttribute(A.position, p.i);
    p.on = [[M.mats[0], 1]];
    if (!o.isSkinnedMesh) continue;
    p.base.applyMatrix4(o.bindMatrix);
    p.on = [];
    for (let c = 0; c < 4; c++) {
      const w = A.skinWeight.getComponent(p.i, c), b = A.skinIndex.getComponent(p.i, c);
      if (w === 0) continue;
      let k = M.bones.indexOf(b);
      if (k < 0) { k = M.bones.push(b) - 1; if (k) M.mats.push(new THREE.Matrix4()); }
      p.on.push([M.mats[k], w]);
    }
  }
  return [...by.values()];
}
function poseTouch(fig) {
  _pi.copy(fig.pivot.matrixWorld).invert();
  for (const { o, pts, bones, mats } of fig.touch) {
    if (o.isSkinnedMesh) {
      const S = o.skeleton;
      _gi.multiplyMatrices(_pi, o.matrixWorld).multiply(o.bindMatrixInverse);
      for (let k = 0; k < bones.length; k++) mats[k].multiplyMatrices(_gi, _bm.multiplyMatrices(S.bones[bones[k]].matrixWorld, S.boneInverses[bones[k]]));
    } else mats[0].multiplyMatrices(_pi, o.matrixWorld);
    for (const p of pts) {
      const { x, y, z } = p.base;
      let X = 0, Y = 0, Z = 0;
      for (const [m, w] of p.on) {
        const e = m.elements;
        X += w * (e[0] * x + e[4] * y + e[8] * z + e[12]); Y += w * (e[1] * x + e[5] * y + e[9] * z + e[13]); Z += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
      }
      p.at.set(X, Y, Z);
    }
  }
}
// (Lying down, a body rests on its bulk: a cape, a tail or a wing caught under it gives way, so
// the lowest few points do not count, more of them the flatter he lies.)
const _ys = [];
function lowest(fig, pts, lie = 0) {
  _ys.length = 0;
  let y = Infinity;
  const e = fig.pivot.matrix.elements;
  for (const p of pts) {
    const v = p.at, h = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
    if (h < y) y = h;
    if (lie > 0.01) _ys.push(h);
  }
  if (lie > 0.01 && _ys.length > 8) { _ys.sort((a, b) => a - b); y += (_ys[Math.floor(_ys.length * 0.16)] - y) * lie; }
  return y;
}
// air: how high the animation wants the lowest foot (yards); w: how much the feet decide the
// body's height (0 while it hovers or lies on the turf). The whole skin is then kept above
// the turf, so nothing, a tusk, a tail or a body lying down, goes through it.
// lie: how much he is lying down (0..1), when it is the whole body, not the feet, that rests
// on the turf.
// Running, the hips keep their height from one step to the next (fig.step, from driveLimbs): only
// a leg that is carrying him moves them, not the one on its way through under him. A clip of the
// model's own already knows when both feet leave the turf (fig.step.own): there the turf is where
// the feet come lowest in a stride, and the clip decides the rest.
export function groundFeet(fig, air, w, lie = 0) {
  if (!fig.floor?.length) return;
  levelFeet(fig, w * (1 - (fig.rear ?? 0)));
  fig.group.updateMatrixWorld(true);
  poseTouch(fig);
  const P = fig.pivot.position;
  // Four on the floor: the body is pitched (a few degrees at most) so the hind feet reach the
  // turf as well as the front ones, instead of hanging in the air behind.
  if (fig.feet && w > 0.01 && fig.footFront?.some(Boolean) && fig.footFront.some((f) => !f)) {
    let k0 = 0, fy = Infinity, hy = Infinity, fz = 0, hz = 0, nf = 0, nh = 0;
    fig.footLimbs.forEach((n, l) => {
      let y = Infinity, z = 0;
      for (let k = k0; k < k0 + n; k++) { const v = _v.copy(fig.feet[k].at).applyMatrix4(fig.pivot.matrix); if (v.y < y) { y = v.y; z = v.z; } }
      k0 += n;
      if (fig.footFront[l]) { fy = Math.min(fy, y); fz += z; nf++; } else { hy = Math.min(hy, y); hz += z; nh++; }
    });
    const dz = fz / nf - hz / nh;
    if (dz > 0.05 && Number.isFinite(fy + hy)) {
      const want = Math.max(-0.25, Math.min(0.25, -(hy - fy) / dz)) * w * (1 - (fig.rear ?? 0));
      fig.level = (fig.level ?? 0) * 0.6 + want * 0.4;
      fig.pivot.rotation.x += fig.level;
      fig.pivot.updateMatrix();
    }
  }
  if (fig.feet && w > 0.01) {
    const y = lowest(fig, fig.feet);
    if (Number.isFinite(y)) {
      const S = fig.step, at = P.y - y, k = !S ? 1 : at < fig.stand && S.own > 0 ? 1 - S.own * Math.exp(-S.dt * 0.8) : 1 - S.run * (1 - Math.min(1, S.plant * S.dt * 30));
      fig.stand = fig.stand === undefined ? at : fig.stand + (at - fig.stand) * k;
      P.y += (fig.stand + air - P.y) * w;
      fig.groundErr = y - air;
      fig.pivot.updateMatrix();
    }
  }
  let f = lowest(fig, fig.floor, lie);
  // (On his feet, a tail or a wing tip that hangs lower than they do dips into the turf for the
  // moment: it does not hold him up in the air, reeling from a hit or cheering.)
  if (fig.feet && lie < 0.5) f = Math.min(Math.max(f, -(0.05 + lie * 4) * fig.template.height), lowest(fig, fig.solid), lowest(fig, fig.feet));
  // (Up on his hind legs, the tail behind him may dip into the turf: it does not hold him up.)
  const was = fig.pivot.matrix.elements[13];
  if (f < 0) P.y -= f * (1 - (fig.rear ?? 0)); else if (lie > 0.01 && Number.isFinite(f)) P.y -= (f - air) * lie;
  fig.floorY = f;
  // The tail is carried clear of the turf: raised as fast as it needs, let down again slowly, so it
  // does not beat with every step. (poseLimbs lifts it by this much on the next frame.)
  if (fig.tail?.length) {
    const low = lowest(fig, fig.tail) + P.y - was, k = low / fig.tailLong, up = fig.tailUp ?? 0;
    fig.tailUp = lie > 0.3 || !Number.isFinite(low) ? up * 0.9 : Math.max(0, Math.min(1.3, up + (low < 0.02 ? Math.min(0.12, (0.03 - low) / fig.tailLong * 0.5) : -Math.min(0.01, k * 0.04))));
  }
}

// ---------- procedural limbs ----------
// Most models come without clips, and many with clips have no run, so their own skeletons
// are driven here: legs stride with the gait (thighs swing, knees fold on the way through),
// arms or front legs swing against them, tails sway in a wave down the chain, wings flap,
// the spine counter-twists and the head steadies itself. Every rotation is about a body axis
// (side to side, up, forward) expressed in the bone's parent frame, so it works whatever the
// rig's own bone axes are. Bones are recognized by name across the naming schemes these rigs
// use (LThigh, left_leg_01, Bip001 L Thigh, thigh.L, HindLegL, ...), and left or right by name
// or, failing that, by which side of the body they sit on.
// Whole words only: "ear" must not catch a forearm, nor "ik" a spike, nor "ring" a spring.
const SKIP = /feeler|feather|camtgt|skin(_|\d|$)|(^|_)loc(_|$)|finger|toe|hair|eyelid|eye|jaw|mouth|tongue|teeth|beak|horn|cloth|camera|light|nail|claw|thumb|index|middle|pinky|wide|(^|_)[lr]?ears?(_|\d|$)|(^|_)(left|right)_ear|(^|_)[lr]?ring(_|\d|$)|(^|_)(ik|pole|mch|lod\d*)(_|$)|^vis_|^eff|_eff|^end|end$|_end/;
const PARTS = [
  ['leg', /thigh|upper_?leg|hind_?leg|leg|calf|shin|knee|foot/],
  ['arm', /shoulder|upper_?arm|fore_?arm|arm|front_?leg|hand|clavicle/],
  ['wing', /wing/],
  ['tail', /tail/],
  ['neck', /neck/],
  ['head', /^head$|^head_|_head$|head\b/],
  ['spine', /spine|chest|waist|pelvis|hips?$/],
];
// (An "Armature" is what a modelling program calls the whole skeleton, not an arm: Mimikyu, whose root is
// named for it, was swung onto its back at every stride.)
function normName(n) {
  return n.replace(/armature/gi, '').replace(/^\d+\s+/, '').replace(/^bip\d*\s*/i, '').replace(/^(def|org)[-_]/i, '').replace(/[\s.\-]+/g, '_')
    .replace(/_\d+$/, (m) => (m.length > 3 ? '' : m)).toLowerCase();
}
function sideOf(raw, n) {
  if (/^L[A-Z_]/.test(raw.replace(/^\d+\s+|^Bip\d*\s*/, '')) || /(^|_)(l|left)(_|$)|^left|_l$|left_/.test(n)) return 1;
  if (/^R[A-Z_]/.test(raw.replace(/^\d+\s+|^Bip\d*\s*/, '')) || /(^|_)(r|right)(_|$)|^right|_r$|right_/.test(n)) return -1;
  return 0;
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

// Birds whose wings are rigged as arms (Ho-Oh, Pidgeot, Aerodactyl: a shoulder, arm and hand
// with the flight feathers hanging off them). Those chains are wings: they are not let down
// to hang at the sides or pumped like a runner's arms, they beat. Told by wing bones further
// down the chain, or by a flying species whose arm chain reaches well out from the shoulder
// (over 60% of the skeleton's height; real arms reach 30 to 50%). Articuno, Zapdos and Noctowl
// have short wing chains, so they are named.
const WING_ARMS = new Set([144, 145, 164]);
function wingArms(bones, info, rootInv, id) {
  const P = PLAYERS[id], flying = !!P?.types.includes('Flying');
  const pos = (b) => _v.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv);
  let top = -Infinity, bot = Infinity;
  for (const b of bones) { const y = pos(b).y; top = Math.max(top, y); bot = Math.min(bot, y); }
  const span = Math.max(1e-6, top - bot);
  const hasWings = bones.some((b) => info.get(b).part === 'wing');
  for (const b of bones) {
    if (info.get(b).part !== 'arm' || info.get(b.parent)?.part === 'arm') continue;
    const chain = [], p0 = pos(b).clone();
    let reach = 0, wingBelow = false;
    b.traverse((c) => {
      if (!c.isBone) return;
      if (/wing/i.test(c.name)) wingBelow = true;
      reach = Math.max(reach, pos(c).distanceTo(p0));
      if (info.get(c)?.part === 'arm') chain.push(c);
    });
    if (wingBelow || WING_ARMS.has(id) || (flying && !hasWings && reach / span > 0.6)) for (const c of chain) info.get(c).part = 'wing';
  }
}

function buildRig(model, id) {
  const bones = [];
  model.traverse((o) => { if (o.isBone) bones.push(o); });
  if (!bones.length) return null;
  model.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const info = new Map();
  for (const b of bones) {
    const n = normName(b.name);
    let part = null;
    if (!SKIP.test(n)) for (const [k, re] of PARTS) if (re.test(n)) { part = k; break; }
    if (part === 'arm' && FIX[id]?.arms === false) part = null;
    info.set(b, { part, n });
  }
  // (A limb that carries the head is not one: the root of Armaldo's skeleton is called Armald, and
  // swung all of him to and fro.)
  for (const b of bones) {
    const I = info.get(b);
    if (I.part !== 'arm' && I.part !== 'leg') continue;
    let trunk = false;
    b.traverse((o) => { if (/^(head|neck|spine)$/.test(info.get(o)?.part)) trunk = true; });
    if (trunk) I.part = null;
  }
  wingArms(bones, info, rootInv, id);
  // (The back of a body without legs is driven bone by bone, for the waves it goes along in; any
  // other only at its foot.)
  const snake = !bones.some((b) => info.get(b).part === 'leg');
  // Body center, to tell front from back and left from right when names do not.
  const ctr = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  let nb = 0;
  for (const b of bones) { tmp.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv); ctr.add(tmp); nb++; }
  ctr.divideScalar(nb || 1);
  const out = [];
  const axisIn = (parent, axis) => {
    // A model-space axis expressed in the parent's frame.
    parent.getWorldQuaternion(_q);
    model.getWorldQuaternion(_q2);
    _q.premultiply(_q2.invert());
    return axis.clone().applyQuaternion(_q.invert()).normalize();
  };
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const boneOver = (b) => { let p = b.parent; while (p && !p.isBone) p = p.parent; return p; };
  for (const b of bones) {
    const I = info.get(b);
    if (!I.part || !b.parent) continue;
    const pI = info.get(b.parent);
    // Chain depth within the same part: 0 at the root of a leg, arm, tail or wing.
    // (A leg goes on past a node that is no bone: Palkia's shin hangs from one.)
    let depth = 0, p = I.part === 'leg' ? boneOver(b) : b.parent;
    while (p && info.get(p)?.part === I.part) { depth++; p = I.part === 'leg' ? boneOver(p) : p.parent; }
    if ((I.part === 'leg' && depth > 1) || (I.part === 'arm' && depth > 2)) continue;
    if (I.part === 'wing' && depth > 2) continue;
    const coil = I.part === 'spine' && pI?.part === 'spine';
    if (coil && !snake) continue;
    if ((I.part === 'neck' || I.part === 'head') && depth > 0) continue;
    tmp.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv);
    let side = sideOf(b.name, I.n);
    if (!side && Math.abs(tmp.x - ctr.x) > 1e-4) side = tmp.x > ctr.x ? 1 : -1;
    const rest = b.quaternion.clone();
    // Rigs bound in a T-pose would carry their arms straight out: let them hang.
    const kid = b.children.find((c) => c.isBone);
    // (Not a collar or shoulder bone: turning one of those that far wrenches the whole torso
    // off some rigs, Buzzwole's among them; hangArms lets the arm itself down.)
    if (I.part === 'arm' && depth === 0 && kid && side && !/clavicle|shoulder/.test(I.n)) {
      tmp2.setFromMatrixPosition(kid.matrixWorld).applyMatrix4(rootInv).sub(tmp);
      const len = tmp2.length();
      if (len > 1e-6 && Math.abs(tmp2.x) / len > 0.8 && tmp2.x * side > 0) rest.premultiply(_q.setFromAxisAngle(axisIn(b.parent, Z), -side * 1.05));
    }
    let run = null;
    if (coil && kid) { tmp2.setFromMatrixPosition(kid.matrixWorld).applyMatrix4(rootInv).sub(tmp); const l = Math.hypot(tmp2.y, tmp2.z) || 1; run = [tmp2.y / l, tmp2.z / l]; }
    out.push({
      turn: 0, roll: 0, bone: b, n: I.n, part: coil ? 'coil' : I.part, run, depth, side, front: tmp.z > ctr.z, y: tmp.y, z: tmp.z,
      rest, lat: axisIn(b.parent, X), up: axisIn(b.parent, Y), fwd: axisIn(b.parent, Z), kid: b.children.find((c) => c.isBone) ?? null,
    });
  }
  // (Two or three joints are a back, not a snake's, and so is one with no tail to speak of.)
  const coils = out.filter((e) => e.part === 'coil').length;
  const maxTail = Math.max(1, ...out.filter((e) => e.part === 'tail').map((e) => e.depth + 1)), snaky = coils >= 3 && maxTail >= 3;
  if (!snaky) for (let i = out.length - 1; i >= 0; i--) if (out[i].part === 'coil') out.splice(i, 1);
  // The upper arm of each side, the bone hangArms aims: past a clavicle or shoulder bone.
  for (const e of out) {
    if (e.part !== 'arm' || !e.kid || !e.side || /hand|wrist|palm/.test(e.n)) continue;
    const collar = /clavicle|shoulder/.test(e.n);
    if (e.depth === 0 ? !collar || !out.some((o) => o.part === 'arm' && o.depth === 1 && o.bone.parent === e.bone) : out.some((o) => o.bone === e.bone.parent && /clavicle|shoulder/.test(o.n))) e.upper = true;
  }
  // Each arm bone's segment: 0 the upper arm (it swings), 1 the forearm (it bends), -1 a
  // collar or shoulder bone above the upper arm (it shrugs). Rigs with a clavicle start the
  // arm one bone higher, so the chain depth alone would swing the collar and bend the upper arm.
  for (const e of out) {
    if (e.part !== 'arm') continue;
    const pe = out.find((o) => o.bone === e.bone.parent);
    if (e.upper) e.seg = 0;
    else if (pe?.upper) e.seg = 1;
    else if (out.some((o) => o.upper && o.bone.parent === e.bone)) e.seg = -1;
    else if (pe?.part === 'arm' && pe.seg === 1) e.seg = 2;
    else e.seg = e.depth;
  }
  // Each upper arm's reach (to the farthest bone down its chain, fingers and all), so a long arm can be let
  // down without going into the ground.
  for (const e of out) {
    if (!e.upper) continue;
    tmp.setFromMatrixPosition(e.bone.matrixWorld).applyMatrix4(rootInv);
    let far = 0;
    e.bone.traverse((c) => { if (c.isBone && (info.get(c)?.part === 'arm' || /finger|middle/.test(info.get(c)?.n))) far = Math.max(far, tmp2.setFromMatrixPosition(c.matrixWorld).applyMatrix4(rootInv).distanceTo(tmp)); });
    e.reach = far;
  }
  // Wing tips: the farthest wing bone from each wing's root.
  for (const e of out) {
    if (e.part !== 'wing' || e.depth !== 0) continue;
    tmp.setFromMatrixPosition(e.bone.matrixWorld);
    let far = 0;
    e.bone.traverse((c) => { if (!c.isBone || c === e.bone) return; const d = tmp2.setFromMatrixPosition(c.matrixWorld).distanceTo(tmp); if (d > far) { far = d; e.tip = c; } });
  }
  // Hands: the end of each arm chain, where the football sits.
  const hands = {};
  for (const b of bones) {
    if (info.get(b).part !== 'arm' || info.get(b.parent)?.part === 'arm') continue;
    let end = b, depth = 0;
    for (;;) {
      const kid = end.children.find((c) => c.isBone && info.get(c)?.part === 'arm');
      if (!kid || depth > 5) break;
      end = kid; depth++;
    }
    tmp.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv);
    let side = sideOf(b.name, info.get(b).n);
    if (!side) side = tmp.x > ctr.x ? 1 : -1;
    const k = side > 0 ? 'L' : 'R';
    if (!hands[k] || depth > hands[k].depth) hands[k] = { bone: end, depth };
  }
  const legRoots = out.filter((e) => e.part === 'leg' && e.depth === 0), armRoots = out.filter((e) => e.part === 'arm' && e.depth === 0);
  const top = Math.max(1e-6, ...bones.map((b) => tmp.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv).y));
  const avgY = (l) => l.reduce((a, e) => a + e.y, 0) / (l.length || 1);
  // Four-legged: the "arms" are front legs at about the height of the hind ones. Those get
  // no raised blocking arms or overhead reach, the head and chest go down instead.
  // A biped's arms and legs are at the same depth; four legs stand apart front to back.
  const avgZ = (l) => l.reduce((a, e) => a + e.z, 0) / (l.length || 1);
  const quad = legRoots.length >= 2 && armRoots.length >= 2 && FIX[id]?.body === 'quad' || legRoots.length >= 2 && armRoots.length >= 2 && avgY(armRoots) - avgY(legRoots) < top * 0.15 && Math.abs(avgZ(armRoots) - avgZ(legRoots)) > top * 0.12;
  // Ankles: the foot below each shin, and the paw below a four-legged body's forearm, turns against
  // the leg (levelFeet), so the sole lies on the turf while the leg passes over it.
  const ankles = [];
  const floorY = Math.min(...bones.map((b) => tmp.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv).y));
  for (const e of [...out]) {
    if (!(e.part === 'leg' && e.depth === 1) && !(quad && e.part === 'arm' && e.seg === 1)) continue;
    // (The first joint down the leg that sits near the ground: a hock is still part of the leg.)
    const thigh = out.find((o) => o.bone === boneOver(e.bone)), low = (b) => tmp.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInv).y;
    if (!thigh) continue;
    const near = (b) => thigh.y - low(b) >= (thigh.y - floorY) * 0.62;
    // (On some rigs that is the second bone already: a leg with no knee.)
    if (/foot|ankle|paw|hoof/.test(e.n) && near(e.bone)) { ankles.push({ foot: e, shin: { turn: 0, roll: 0 }, thigh }); e.ankle = true; continue; }
    let b = e.bone;
    do b = bones.filter((c) => boneOver(c) === b).sort((m, n) => low(m) - low(n))[0]; while (b && !near(b));
    if (!b || low(b) >= e.y) continue;
    let a = out.find((o) => o.bone === b);
    if (!a) out.push(a = { turn: 0, roll: 0, bone: b, n: info.get(b)?.n ?? '', part: 'foot', depth: 0, side: e.side, front: e.front, y: low(b), z: e.z, rest: b.quaternion.clone(), lat: axisIn(b.parent, X), up: axisIn(b.parent, Y), fwd: axisIn(b.parent, Z), kid: null });
    ankles.push({ foot: a, shin: e, thigh });
  }
  for (const e of legRoots) e.shin = out.find((o) => o.part === 'leg' && boneOver(o.bone) === e.bone && !o.ankle) ?? null;
  return { bones: out, ankles, legs: legRoots.length, arms: armRoots.length, quad, hipY: legRoots.length ? avgY(legRoots) : 0, hands: { R: hands.R?.bone ?? null, L: hands.L?.bone ?? null },
    maxTail, coils: snaky ? coils : 0 };
}

// Reset the driven bones before the mixer runs, so they do not drift: to rest, or to where the clip
// had them last.
export function resetLimbs(fig) {
  if (!fig.rig) return;
  for (const e of fig.rig.bones) { e.bone.quaternion.copy(e.clip ?? e.rest); e.turn = e.roll = 0; if (e.slide) e.bone.position.copy(e.slide.at); }
}
// (Once the mixer has run. It writes a bone only when its value is another than on the frame before:
// put back to rest, a body whose clip held still for a moment, at the seam of its loop, stood in its
// rest pose for that frame. Baxcalibur's tail dropped and rose again once a second.)
export function keepClip(fig) {
  if (!fig.rig) return;
  const C = fig.cur?.getClip(), moved = C && (C.moved ?? (C.moved = new Set(C.tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => t.name.slice(0, -11)))));
  for (const e of fig.rig.bones) e.clip = moved?.has(e.bone.name) ? (e.clip ?? new THREE.Quaternion()).copy(e.bone.quaternion) : null;
}
// The legs of a run or walk clip brought to a stand by w, for a move of his own (a kick, a juke) to
// pose: under Dragonite's kickoff the clip ran on, and the leg he should have stood on was in the air.
export function stillLegs(fig, w) {
  for (const e of fig.rig?.bones ?? []) if (e.part === 'leg') e.bone.quaternion.slerp(e.rest, w);
}

// Turn a driven bone about one of the body's axes, and keep count of how far it has been turned
// forward and back (turn) and to the side (roll), for the ankle at the end of the chain.
function turnBone(e, axis, ang) {
  if (Math.abs(ang) < 1e-4) return;
  _q.setFromAxisAngle(axis, ang); e.bone.quaternion.premultiply(_q);
  if (axis === e.lat) e.turn += ang; else if (axis === e.fwd) e.roll += ang;
}
// The feet turned back level by as much as the body, the thigh and the shin tilt them: all the way
// under a body standing or being carried by them, less while they swing (gait.js, flat). An ankle
// only gives so far. w: how much he is standing on them at all.
function levelFeet(fig, w) {
  if (w < 0.01) return;
  const P = fig.pivot.rotation;
  for (const { foot, shin, thigh } of fig.rig?.ankles ?? []) {
    const k = w * (thigh.flat ?? 1);
    turnBone(foot, foot.lat, Math.max(-1, Math.min(1, -(thigh.turn + shin.turn + foot.turn + P.x) * k)));
    turnBone(foot, foot.fwd, Math.max(-0.5, Math.min(0.5, -(thigh.roll + shin.roll + foot.roll + P.z) * k)));
  }
}

// Football poses on the model's own skeleton, on top of the clip and the stride: a crouch
// (thighs forward, knees bent), a lean from the spine, arms out front to block or down to the
// turf in a three-point stance, reaching up for a catch, the ball tucked, and the throwing arm
// (cocked by the ear, whipping through). Four-legged rigs lower the chest and head instead of
// raising front legs. The rest of a play uses the other channels: arms out to the sides or up,
// elbows, hips and knees one by one, legs apart, a head hung or shaken, and a pounce with the
// front legs out ahead and the hind ones behind. q: see Animator.body.
export function poseLimbs(fig, q) {
  const R = fig.rig;
  if (!R || !q) return;
  // (The menu's figures hold only the football pose: the other channels rest at zero.)
  if (q.nod === undefined) q = Object.assign(fig.pose0 ?? (fig.pose0 = {}), POSE, q);
  const rot = turnBone;
  const quad = R.quad, heads = Math.max(1, R.heads ?? 1);
  for (const e of R.bones) {
    const right = e.side < 0, sd = right ? -1 : 1;
    switch (e.part) {
      case 'spine':
        rot(e, e.lat, q.lean * (quad ? 0.25 : 0.55) + q.droop * 0.2);
        rot(e, e.up, q.twist * 0.6);
        break;
      case 'neck': case 'head':
        // Eyes stay up the field even when the body leans.
        rot(e, e.lat, (quad ? q.lean * 0.4 : -q.lean * 0.35) + q.nod / heads);
        rot(e, e.up, q.shake / heads);
        break;
      case 'leg': {
        // (Rearing, a pounce below zero: the hind legs stay under the hips while the body goes up,
        // and the front ones are drawn up and folded.)
        // (A foot that slides along under the body does not tip up with a leg that is not there.)
        const fore = quad && e.front, up = Math.max(0, -q.pounce), kick = right && (!quad || fore) ? 1 : 0, out = sd * (q.splay + (right ? q.oR : q.oL)), tip = e.slide ? 0.2 : 1;
        if (e.depth === 0) {
          rot(e, e.lat, (-q.crouch * (fore ? 0.2 : 0.55) + (right ? q.hR : q.hL) + Math.max(0, q.pounce) * (fore ? -0.95 : 0.9) + up * (fore ? -0.75 : 0.5)) * tip + kick * q.kH * (e.slide ? 0.4 : 1)); rot(e, e.fwd, out * tip);
          if (e.slide) { const u = e.slide.unit * e.slide.yards; e.bone.position.addScaledVector(e.lat, Math.sin(out) * u).addScaledVector(e.fwd, -(kick * Math.sin(q.kH) * 1.2 + Math.sin(right ? q.hR : q.hL) * 0.8) * u).addScaledVector(e.up, kick * (1 - Math.cos(q.kH)) * u * 1.1); }
          if (kick) e.flat = (e.flat ?? 1) * (1 - Math.min(1, Math.abs(q.kH) * 1.6));
        }
        else rot(e, e.lat, (q.crouch * (fore ? 0.3 : 0.85) + (right ? q.kR : q.kL) + (fore && e.depth === 1 ? up * 1.35 : 0)) * tip + kick * q.kK * (fore ? 0.7 : 1) * tip);
        break;
      }
      case 'arm': {
        if (e.seg < 0 || e.seg > 1) break;
        if (quad) {
          const kick = right ? 1 : 0;
          if (e.seg === 0) { rot(e, e.lat, -q.crouch * 0.3 - q.armsFwd * 0.2 - Math.max(0, q.pounce) * 0.95 + Math.min(0, q.pounce) * 1.1 + kick * q.kH); rot(e, e.fwd, sd * (q.splay + (right ? q.oR : q.oL))); if (kick) e.flat = (e.flat ?? 1) * (1 - Math.min(1, Math.abs(q.kH) * 1.6)); }
          else rot(e, e.lat, q.crouch * 0.45 - Math.min(0, q.pounce) * 1.5 + kick * q.kK * foldOf(fig.template));
          break;
        }
        if (e.seg === 0) {
          let a = -q.armsFwd * 1.25 - q.reach * 2.5 + (right ? q.aR : q.aL);
          if (right) a += -q.down * 0.9 - q.carry * 0.7 + q.throwArm;
          rot(e, e.lat, a);
          rot(e, e.fwd, sd * ((right ? q.sR + q.carry * 0.5 : q.sL) - q.droop * 0.04));
        } else {
          rot(e, e.lat, -(q.armsFwd * 0.35 + (right ? q.eR + q.carry * 1.1 + Math.max(0, -q.throwArm) * 0.4 : q.eL)));
          rot(e, e.fwd, sd * (right ? q.fR : q.fL));
        }
        break;
      }
      // Spread over the chain, so a long tail (Charizard has twelve bones) is not curled up over the back.
      // Lying down, a tail that stands out behind goes down along the legs, most of it at the root.
      case 'tail': if (e.depth === 0) rot(e, e.lat, (fig.template.tailUp + (fig.tailUp ?? 0)) * (1 - (fig.lie ?? 0))); rot(e, e.lat, (-q.crouch * 0.15 * 3) / Math.max(3, R.maxTail) + q.tail * (e.depth === 0 ? (R.maxTail > 1 ? 0.6 : 1) : 0.4 / (R.maxTail - 1))); break;
      default: break;
    }
  }
}

// Let the upper arms hang at the sides, whatever the clip or bind pose holds them at (many
// models idle with arms spread wide, or are bound in a T-pose). Each upper arm is turned, by
// weight w, toward pointing down and a little out and forward; the football poses then work
// from there. Two-legged rigs only.
const _m = new THREE.Quaternion(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _id = new THREE.Quaternion();
export function hangArms(fig, w) {
  const R = fig.rig;
  if (!R || R.quad || w < 0.01) return;
  // Arms that are most of the body (Regieleki's, Tangrowth's vines: spread more than twice
  // as wide as the body is tall) stay as modelled.
  const T = fig.template;
  if (T && T.width > T.height * 2.2 && FIX[T.id]?.arms !== 'hang') return;
  const model = fig.root ?? null;
  for (const e of R.bones) {
    if (!e.upper) continue;
    const b = e.bone, par = b.parent;
    if (e.kid.position.lengthSq() < 1e-10) continue;
    par.updateWorldMatrix(true, false);
    // Parent frame -> model frame rotation.
    par.getWorldQuaternion(_m);
    if (model) { model.getWorldQuaternion(_q2); _m.premultiply(_q2.invert()); }
    _d.copy(e.kid.position).applyQuaternion(b.quaternion).normalize();
    // Down and a little out, or further out for arms longer than the shoulder is high
    // (Hypno's hands would reach the turf).
    const hgt = e.y + (T?.offset.y ?? 0); if (hgt > 0) fig.armLong = Math.max(fig.armLong ?? 0, e.reach / hgt);
    const dy = e.reach > 0 && hgt > 0 ? Math.min(0.95, Math.max(0.3, hgt / e.reach)) : 0.95;
    const out = Math.sqrt(1 - dy * dy);
    _t.set(e.side * Math.max(0.3, out * 0.92), -dy, Math.max(0.17, out * 0.4)).normalize().applyQuaternion(_q2.copy(_m).invert());
    _q.setFromUnitVectors(_d, _t);
    _id.identity().slerp(_q, Math.min(1, w));
    b.quaternion.premultiply(_id);
  }
}

// Fold a standing bird's wings back along its body. Rigs are exported with the wings spread
// (Ho-Oh's reach out past its beak seen from the side), which on the ground reads as a bird
// in the middle of a crash. Each wing's root is turned, by weight w, so the line from the
// shoulder to the wing tip runs back, a little out and down; the beats work from there.
export function foldWings(fig, w) {
  const R = fig.rig;
  if (!R || R.legs < 2 || w < 0.01) return;
  const model = fig.root ?? null;
  for (const e of R.bones) {
    if (e.part !== 'wing' || e.depth !== 0 || !e.tip || !e.side) continue;
    const b = e.bone, par = b.parent;
    e.tip.updateWorldMatrix(true, false);
    // Parent frame -> model frame rotation, and the shoulder-to-tip line in the model frame.
    par.getWorldQuaternion(_m);
    if (model) { model.getWorldQuaternion(_q2); _m.premultiply(_q2.invert()); }
    _v.setFromMatrixPosition(b.matrixWorld); _d.setFromMatrixPosition(e.tip.matrixWorld).sub(_v);
    if (model) _d.applyQuaternion(_q2);
    if (_d.lengthSq() < 1e-12) continue;
    _d.normalize();
    _t.set(e.side * 0.42, -0.3, -1).normalize();
    // Swing it round the body's up axis first (a wing spread forward goes back the way a
    // wing folds, not over the top), then tilt it the rest of the way.
    const turn = Math.atan2(_t.x, _t.z) - Math.atan2(_d.x, _d.z);
    _q.setFromAxisAngle(_v.set(0, 1, 0), Math.atan2(Math.sin(turn), Math.cos(turn)));
    _d.applyQuaternion(_q);
    _q.premultiply(_q2.setFromUnitVectors(_d, _t));
    // Into the parent's frame: m^-1 * q * m.
    _q.premultiply(_q2.copy(_m).invert()).multiply(_m);
    _id.identity().slerp(_q, Math.min(1, w));
    b.quaternion.premultiply(_id);
  }
}

// Add the procedural motion on top of whatever the clip set this frame.
// g: { phase (gait radians), run (0..1 stride amount), t (seconds), flap (0..1), weight (0..1),
//      look (radians to turn the head toward the ball), calm (0..1: standing about), seed }
//
// Standing still is not standing frozen: the chest breathes, the arms hang loose and drift,
// the weight shifts from foot to foot, and every few seconds the Pokémon does something, from
// a set of small gestures picked by its seed: a glance around, a shoulder roll, a wave of
// one arm, a bounce on the knees, a wag of the tail or a ruffle of the wings.
const GESTURES = ['glance', 'shrug', 'wave', 'bounce', 'wag', 'ruffle']; // stretch: a wave of one arm
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function gestureAt(t, seed) {
  const period = 3 + hash(seed * 13) * 1.5, k = Math.floor((t + seed * 17) / period), u = ((t + seed * 17) / period - k) * period;
  const len = 1.7;
  if (u > len || hash(k + seed * 7) < 0.15) return null;
  return { kind: GESTURES[Math.floor(hash(k * 3.7 + seed) * GESTURES.length)], e: Math.sin((Math.PI * u) / len) ** 2, u: u / len, side: hash(k * 9.1 + seed) < 0.5 ? 1 : -1 };
}
// The legs swing as gait.js has them: reach (radians either side of straight down), duty (the share
// of a stride a foot is planted), give (how deep the knees bend under a landing) and ahead / aside,
// which way he is going from where he faces: the legs step that way, backward and sideways too.
const LEGS = [{ bend: 0.6, hang: 0, share: 0.5 }, { bend: 0.6, hang: 0, share: 0.5 }];
// Which way the first joint of a front leg bends, against a knee: an elbow folds forward, and not as
// far. The skeletons built here (autorig.js) have their joint halfway down, where the wrist is, and
// that folds back as a knee does.
const foldOf = (T) => (T?.autoRig ? 0.9 : -0.6);
export function driveLimbs(fig, g) {
  const R = fig.rig;
  if (!R) return;
  const w = g.weight, A = g.run, ph = g.phase, t = g.t, calm = (g.calm ?? 0) * w, look = g.look ?? 0, gal = g.gallop ?? 0, du = g.duty ?? 0.5;
  const rot = turnBone, reach = g.reach ?? 0, wide = (e) => Math.asin(Math.min(0.9, Math.sin(reach) * (e?.gain ?? 1))), front = Math.asin(Math.min(0.9, Math.sin(reach) * (fig.frontGain ?? 1))), ahead = g.ahead ?? 1, aside = g.aside ?? 0, going = Math.min(1, reach / 0.2) * w;
  const S = fig.step ?? (fig.step = { run: 0, plant: 0, dt: 0, own: 0 });
  S.run = runOf(du) * going; S.plant = 0; S.dt = g.dt ?? 1 / 60; S.own = g.own ?? 0;
  // Swung toward where he is going, and lifted in front for the bend of the knee (behind him, when
  // he backs up, the foot leads and the thigh has to make up for all of it).
  const [hl, fl] = fig.legs ?? LEGS, deep = (g.give ?? 0) * Math.min(1, reach / 0.8), hind = deep * hl.bend, fores = deep * fl.bend;
  const elbow = foldOf(fig.template), swing = (e, p, wide, paw = false) => {
    const l = legAt(p, du, wide, paw ? fores : hind, paw ? 0.2 : 1), back = Math.max(0, -ahead), s = paw ? fl : hl;
    rot(e, e.lat, (-ahead * l.hip - (paw ? elbow : 1) * s.share * (l.give + (l.knee - l.give) * back)) * w - (s.hang + fig.pivot.rotation.x * 0.7) * going); rot(e, e.fwd, aside * l.hip * w);
    e.flat = 1 + (l.flat - 1) * going; S.plant = Math.max(S.plant, l.plant);
  };
  const G = calm > 0.05 ? gestureAt(t, g.seed ?? 0) : null, ge = G ? G.e * calm : 0;
  const gk = G?.kind;
  const breath = Math.sin(t * 2.1 + (g.seed ?? 0) * 5);
  // The beat of the wings and the sway of the tail quicken with the run. They are clocks that run
  // on, not the time multiplied by a pace: that would throw them about whenever the pace changed.
  const dt = g.dt ?? 1 / 60, flap = g.flap ?? 0;
  const beat = fig.wingT = (fig.wingT ?? (g.seed ?? 0) * 20) + dt * (flap > 0.05 ? 9 + 6 * A : 2 + 8 * A), sway = fig.tailT = (fig.tailT ?? (g.seed ?? 0) * 20) + dt * (1.6 + 5 * A);
  const heads = R.heads ?? (R.heads = R.bones.filter((e) => e.part === 'neck' || e.part === 'head').length);
  let bendUp = 0, bendFwd = 0;
  for (const e of R.bones) {
    const left = e.side >= 0, sd = e.side || 1;
    switch (e.part) {
      // A long body without legs goes along in waves from side to side, that run down it from the
      // neck and on into the tail; the neck takes them back, so the head keeps its line. (run: the
      // way this part of him goes, up or along, so that a reared-up one sways and does not twist.)
      case 'coil': {
        const a = Math.sin(sway + e.depth * 0.75 + ph * 0.5) * (0.035 + 0.2 * A) * w * (4 / Math.max(4, R.coils)), [y, z] = e.run ?? [0, 1];
        rot(e, e.up, a * z); rot(e, e.fwd, -a * y); bendUp += a * z; bendFwd -= a * y;
        break;
      }
      case 'leg': {
        // Left and right in opposite phase; a hind leg pairs with the opposite front leg.
        // A gallop brings each pair together: the hind legs land almost as one, then the front.
        const p = ph + (left ? 0 : Math.PI * (1 - 0.8 * gal)) + (/front|fore/.test(e.n) ? Math.PI : 0);
        // Weight shifting from foot to foot, and a bounce on the knees.
        const shift = Math.max(0, Math.sin(t * 0.8 + (left ? 0 : Math.PI))) * 0.07 * calm + (gk === 'bounce' ? ge * 0.22 : 0);
        // In the air they trail behind the body, and sway a little.
        if (flap > 0.02 && e.depth === 0) rot(e, e.lat, (0.35 + 0.45 * A + 0.06 * Math.sin(t * 2.3 + sd + e.depth)) * flap * w);
        if (e.slide) {
          const l = legAt(p, du, reach, 0), u = e.slide.unit * e.slide.yards * w, far = Math.sin(l.hip) * u;
          e.bone.position.copy(e.slide.at).addScaledVector(e.fwd, far * ahead).addScaledVector(e.lat, far * aside).addScaledVector(e.up, (l.knee - l.give) * 0.3 * u);
          S.plant = Math.max(S.plant, l.plant);
        } else if (e.depth === 0) { swing(e, p, wide(e)); rot(e, e.lat, -shift * 0.6); }
        else if (!e.ankle && !e.still) rot(e, e.lat, legAt(p, du, reach, hind).knee * w + shift);
        break;
      }
      case 'arm': {
        const quad = R.quad || (R.legs >= 2 && R.arms >= 2 && e.front);
        const p = ph + (left ? Math.PI : quad ? Math.PI * 0.8 * gal : 0);
        const mine = G && (G.side === sd);
        if (e.seg === -1) {
          // The collar: a shrug, or a roll of one shoulder.
          rot(e, e.fwd, -sd * ((gk === 'shrug' ? ge * 0.22 : 0) + breath * 0.015 * calm));
        } else if (e.seg === 0) {
          // Upper arm: swings against the legs; at rest it drifts and breathes out from the side.
          const drift = (Math.sin(t * 1.3 + sd * 1.7) * 0.07 + breath * 0.03) * calm;
          // (A front leg goes with the hind ones; its elbow bends the other way from a knee.)
          let a = drift - (R.quad ? 0 : quad ? Math.sin(p) * 0.56 : Math.sin(p) * 0.5) * A * w;
          if (R.quad) { swing(e, p, front, true); a += (0.3 + 0.4 * A + 0.06 * Math.sin(t * 2.3 + sd)) * flap * w; }
          if (!quad && mine && gk === 'wave') a -= ge * 0.35;
          if (!quad && gk === 'shrug') a -= ge * 0.12;
          rot(e, e.lat, a);
          // A wave: the arm comes up and out to the side.
          if (!quad) rot(e, e.fwd, sd * (breath * 0.04 * calm + (mine && gk === 'wave' ? ge * 1.25 : 0)));
        } else if (e.seg === 1) {
          // Forearm: front legs fold on the way through; elbows pump, and rest a little bent.
          if (quad) rot(e, e.lat, legAt(p, du, R.quad ? front : 0.5 * A, fores).knee * elbow * w);
          // (Arms longer than the shoulders are high are carried bent on the run: Darmanitan's hands
          // went into the turf on every swing and lifted the whole body off its feet.)
          else rot(e, e.lat, -(0.5 * A + 0.3 * A * Math.max(0, Math.sin(p)) + 1.5 * Math.min(1, A) * Math.max(0, Math.min(0.7, (fig.armLong ?? 0) - 0.85))) * w - 0.22 * calm - (mine && gk === 'wave' ? ge * (0.7 + 0.35 * Math.sin(t * 11)) : 0) - Math.max(0, Math.sin(t * 1.1 + sd)) * 0.1 * calm);
        } else if (e.seg === 2) {
          // Hands and wrists swing loose; a paw folds back on its way through.
          rot(e, e.lat, R.quad ? legAt(p, du, front, 0).knee * 0.8 * w : Math.sin(t * 1.6 + sd) * 0.08 * calm - 0.12 * A * w);
        }
        break;
      }
      case 'wing': {
        // Hovering: full beats. On foot: wings half open and beating with the stride, and at
        // rest a slow fold and breathe with a ruffle now and then.
        // (On foot the beat goes up from there and hardly below it: half open, the tips are close
        // to the turf already, and a full beat drove them into it on every stride.)
        const amp = 0.6 * flap + (0.03 + 0.2 * A) * (1 - flap);
        let a = sd * (Math.sin(beat + e.depth * 0.7) * amp + 0.16 * A * (1 - flap)) * w;
        if (gk === 'ruffle') a += sd * Math.sin(t * 16 + e.depth) * 0.12 * ge;
        if (gk === 'wave' && e.depth === 0) a += sd * ge * 0.3;
        rot(e, e.fwd, a + sd * breath * 0.015 * calm);
        if (e.depth > 0) rot(e, e.fwd, sd * Math.sin(beat - 0.8 + e.depth * 0.7) * (amp - 0.03) * (0.2 + 0.3 * flap) * w);
        break;
      }
      case 'tail': {
        // A wave down the tail, faster and wider at speed, and a wag now and then.
        // The sway is shared out along the chain: a long tail bends as much in total as a short one.
        const k = (e.depth + 1) / R.maxTail, share = 4 / Math.max(4, R.maxTail);
        const wag = gk === 'wag' ? Math.sin(t * 9) * 0.35 * ge : 0;
        rot(e, e.up, (Math.sin(sway - e.depth * 0.55 + ph * 0.5) * (0.13 + 0.16 * A) * w + wag) * (0.6 + k) * share);
        rot(e, e.lat, (Math.sin(ph * 2 - e.depth * 0.4) * 0.07 * A * w + Math.sin(t * 1.1 - e.depth * 0.5) * 0.05 * calm) * share);
        break;
      }
      case 'spine':
        rot(e, e.up, Math.sin(ph) * 0.12 * A * w + (gk === 'glance' ? G.side * Math.sin(Math.PI * G.u) * 0.12 * ge : 0) + look * 0.15);
        rot(e, e.lat, breath * 0.03 * calm + Math.sin(t * 1.9) * 0.015 * w + (gk === 'wave' ? ge * 0.1 : 0) - (gk === 'bounce' ? ge * 0.06 : 0));
        break;
      case 'neck':
      case 'head': {
        // Turned toward the ball (shared between neck and head), glancing about, nodding with
        // the stride. The look is not scaled by the stride weight: a clip's head follows too.
        const share = 1 / Math.max(1, heads);
        const glance = gk === 'glance' ? G.side * Math.sin(2 * Math.PI * G.u) * 0.6 * ge : 0;
        rot(e, e.up, (-Math.sin(ph) * 0.07 * A * w + glance + Math.sin(t * 0.37 + sd) * 0.12 * calm) * share + look * 0.85 * share - bendUp * share);
        rot(e, e.lat, (Math.sin(ph * 2) * 0.06 * A * w + Math.sin(t * 0.7) * 0.04 * w + breath * 0.02 * calm + (gk === 'shrug' ? ge * 0.1 : 0)) * share);
        rot(e, e.fwd, (Math.sin(t * 0.53 + 1) * 0.06 * calm + (gk === 'glance' ? G.side * 0.12 * ge : 0) - bendFwd) * share);
        break;
      }
    }
  }
}

// Cross-fade to a role's clip ('idle', 'run', 'walk', 'attack', 'damage', 'down', 'glad');
// roles the model has no clip for fall back to the nearest one it has.
const FALLBACK = { run: ['run', 'walk', 'idle'], walk: ['walk', 'run', 'idle'], attack: ['attack', 'idle'], damage: ['damage', 'idle'], down: ['down', 'damage', 'idle'], glad: ['glad', 'idle'], idle: ['idle'] };
export function playClip(fig, role, fade = 0.2, speed = 1) {
  const pick = (FALLBACK[role] ?? [role]).find((r) => fig.actions[r]);
  if (!pick) return null;
  const a = fig.actions[pick];
  // (Under a stride that is built for him, his idle is only his breath: at the pace of the feet a
  // Cyclizar reared and dived twice a second.)
  a.timeScale = pick === 'idle' && role !== 'idle' ? 0.5 : speed;
  if (fig.cur === a) return pick;
  const once = pick === 'down' || pick === 'damage' || pick === 'attack';
  a.reset();
  a.setLoop(once && pick !== 'attack' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  a.clampWhenFinished = true;
  a.play();
  if (fig.cur && fade > 0) fig.cur.crossFadeTo(a, fade, false);
  else if (fig.cur) fig.cur.stop();
  fig.cur = a;
  return pick;
}

export function disposeModelFigure(f) {
  f.mixer.stopAllAction();
  f.mixer.uncacheRoot(f.root);
  for (const m of f.blink?.mats ?? []) m.dispose();
  // (Each copy has skeletons of its own, and each of those a small texture on the graphics card.)
  f.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton?.dispose(); });
  f.group.removeFromParent();
}
