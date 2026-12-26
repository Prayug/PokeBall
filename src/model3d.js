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
import { POSE, holdOut } from './anim3d.js';
import { legAt, runOf, strideU } from './gait.js';
import { autoRig, coilBody, unskin } from './autorig.js';
import { prepareEyes, attachBlink } from './blink.js';
import { lightBody } from './arena/light.js';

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
    jobs.push([T, finish(T, gltf)]); if (jobs.length === 1) { rest = performance.now(); setTimeout(work); }
  }, (e) => { console.warn('model', id, e); T.failed = true; T.parsing = false; });
  return T;
}

// A model is made ready in steps (finish stops at every yield), one model after the other, with pictures
// drawn in between. All in one go it held the game up for a tenth of a second or two whenever somebody new
// walked on, and for a good deal longer on a slow phone. (There a picture takes longer than a step does, and
// with one step to a picture the men of a whole game took twice as long to come. So the steps get about as
// much of the time as the pictures do, up to a tenth of a second at once. Only in a play the pictures go
// first: the stage puts hush.until off with every one it draws there.)
const jobs = []; let rest = 0;
export const hush = { until: 0 };
function work() {
  const t0 = performance.now(), most = t0 < hush.until ? 5 : Math.min(100, Math.max(5, t0 - rest - 16));
  do {
    const [T, steps] = jobs[0]; let over = true;
    try { over = steps.next().done; } catch (e) { console.warn('model', T.id, e); T.failed = true; }
    if (over) { T.parsing = false; jobs.shift(); }
  } while (jobs.length && (document.hidden || performance.now() - t0 < most));
  rest = performance.now();
  if (jobs.length) setTimeout(work);
}

function* finish(T, gltf) {
  const scene = gltf.scene;
  cleanMeshes(scene, FIX[T.id]);
  if (FIX[T.id]?.bones === false) unskin(scene);
  if (FIX[T.id]?.mould) mould(scene, FIX[T.id].mould);
  if (FIX[T.id]?.pose) strike(scene, FIX[T.id].pose);
  if (FIX[T.id]?.rot) {
    const g = new THREE.Group();
    g.rotation.set(...FIX[T.id].rot);
    for (const c of [...scene.children]) g.add(c);
    scene.add(g);
    scene.updateMatrixWorld(true);
  }
  const lit = new Map();
  scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      giveLight(o, lit);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      // (Vertex colors in one format, without the alpha nobody uses: three.js looks a material's
      // shader up again whenever it goes from a mesh with it to one without.)
      if (FIX[T.id]?.corners === false) { o.geometry.deleteAttribute('color'); for (const m of mats) m.vertexColors = false; }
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
        // (Nor real glass, the jelly of Reuniclus: for that three.js draws everything behind it a second
        // time, in every picture. It is see-through as it is.)
        if (m.transmission > 0) m.transmission = 0;
        // (A skin exported as light, Pheromosa's, or lit by its own picture a second time, Ariados's,
        // has no shadow side and is as bright at night as by day.)
        if (m.emissiveMap && (!m.map || m.map.source === m.emissiveMap.source)) {
          if (!m.map) { m.map = m.emissiveMap; m.color.set('#ffffff'); }
          m.emissiveMap = null; m.emissive.set('#000000');
        }
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        if (FIX[T.id]?.tone && !m.userData.toned) { m.color.multiplyScalar(FIX[T.id].tone); m.userData.toned = true; }
        m.side = FIX[T.id]?.both ? THREE.DoubleSide : THREE.FrontSide;
        // Some exports mark the whole body as alpha-blended (the texture's alpha holds a
        // shading mask, not transparency), which draws Corviknight and Quaquaval see-through
        // and out of order. Bodies are drawn solid; only a picture laid over the skin is not.
        // (Nor is what the export makes thin by a number and not by its texture: the jelly around
        // Reuniclus, the water Araquanid breathes, the mist of Spiritomb. The face is inside it.)
        const flame = !!m.emissive && (FIX[T.id]?.glow?.[m.name] ?? /fire|flame/i.test(m.name));
        if (flame) burn(m, typeof flame === 'string' ? flame : null, T.id);
        else if (m.transparent && m.opacity > 0 && m.opacity < 0.97) m.depthWrite = false;
        else if (FIX[T.id]?.cut?.test(m.name)) { m.transparent = false; m.depthWrite = true; m.alphaTest = 0.5; }
        else if (m.transparent && !m.userData.laid && !/glass|aura|effect|fx/i.test(m.name)) {
          if (!FIX[T.id]?.solid?.test(m.name) && isDecal(m)) layOver(m); else { m.transparent = false; m.depthWrite = true; }
        }
        // (Light of his own for everything that is drawn solid, and for a face laid over it.)
        if (!flame && m.isMeshStandardMaterial && (!m.transparent || m.userData.laid)) lightBody(m);
      }
      if (mats.every((m) => m.userData.laid)) o.castShadow = false;
    }
  });
  yield;
  // Bare meshes get a skeleton built for them (autorig.js).
  let bones = 0;
  scene.traverse((o) => { if (o.isBone) bones++; });
  if (!bones) T.autoRig = autoRig(scene, !!PLAYERS[T.id]?.types.includes('Flying') || !!FIX[T.id]?.wings, FIX[T.id]);
  yield;
  const clips = {};
  if (FIX[T.id]?.clips !== false) for (const c of gltf.animations) clips[c.name] = c;
  if (FIX[T.id]?.gaits === false) { delete clips.walk; delete clips.run; }
  if (FIX[T.id]?.idle === false) delete clips.idle;
  for (const k of ['idle', 'walk', 'run']) if (clips[k]) stripRootMotion(clips[k]);
  const held = { still: clips.idle, run: clips.run }[FIX[T.id]?.idle]; if (held && held === clips.run) delete clips.glad;
  const moment = (name, c) => new THREE.AnimationClip(name, 1, c.tracks.map((tr) => new tr.constructor(tr.name, [0], tr.values.slice(0, tr.values.length / tr.times.length))));
  if (held) clips.idle = moment('idle', held);
  else if (clips.idle && FIX[T.id]?.idle) turnClip(scene, clips.idle, FIX[T.id].idle);
  yield* dropBrokenClips(scene, clips);
  // Long straight bodies are coiled (a clip would pose them itself).
  if (!clips.idle && FIX[T.id]?.coil !== false) T.coiled = coilBody(scene, posedPoints(scene, null).pts);
  // One that holds a moment of a clip has it in his bones from the start, since the rig takes its axes from
  // how they stand. (Flareon's file has him the other way round: his legs ran backward, and lying on his belly
  // his paws were on his back. Gholdengo's arms swung out to the sides.)
  if (held && clips.idle) {
    for (const tr of clips.idle.tracks) { const at = THREE.PropertyBinding.parseTrackName(tr.name), o = THREE.PropertyBinding.findNode(scene, at.nodeName); o?.[at.propertyName]?.fromArray?.(tr.values); }
    delete clips.idle; scene.updateMatrixWorld(true);
  }
  // On the turf he holds the first moment of his own idle: how he lies is worked out from that one (restOf).
  // (Glastrier went on rearing down there, and Cyclizar on doing press-ups.)
  if (clips.idle) clips.still = moment('still', clips.idle);
  yield;
  // Measure in the idle pose, from the posed vertices themselves (skinned ones follow the
  // bones): the feet, the height of the body without the last few percent of spikes and wing
  // tips, the core of the mass (the middle 80% of the vertices to the side and front to back)
  // and the tips of everything (but a stray vertex or two). The model is centered on its core,
  // so a long tail does not push the body off its spot.
  const probe = cloneSkinned(scene), fig = { root: probe, rig: buildRig(probe, T.id), template: T, cur: null }, R = fig.rig;
  if (clips.idle) { const mx = new THREE.AnimationMixer(probe); fig.cur = mx.clipAction(clips.idle).play(); mx.update(0.01); }
  // (The feet, where he stands on two, and not the tail of one modelled in flight, that hangs down
  // past them and is lifted out of the turf in a game, see raiseTail: Articuno was measured from
  // the end of its train and came out half a yard tall.)
  const upright = R?.legs >= 2 && !R.quad && FIX[T.id]?.body !== 'flyer', P = pointsOf(probe, upright ? R : null), yTop = q(P.ys, 0.97);
  const yMin = P.feet - P.ys[0] > (yTop - P.ys[0]) * 0.08 ? P.feet : P.ys[0];
  const rim = FIX[T.id]?.rim ?? 0.1, cx = (q(P.xs, 0.1) + q(P.xs, 0.9)) / 2, cz = (q(P.zs, rim) + q(P.zs, 1 - rim)) / 2;
  const reach = ({ xs, zs }, f) => ({ side: Math.max(cx - q(xs, f), q(xs, 1 - f) - cx), front: q(zs, 1 - f) - cz, back: cz - q(zs, f) });
  T.offset = new THREE.Vector3(-cx, -yMin, -cz); T.spread = (2 * reach(P, 0.002).side) / (yTop - yMin);
  // And again as he stands in a game, his arms let down and his wings folded. That is the room he
  // takes up, and nobody is drawn small for arms and wings he was only modelled holding out: the
  // Machamp in his T-pose was a head shorter than the others of his class.
  let S = P;
  yield;
  if (R && !R.quad && R.bones.some((e) => e.upper || (upright && e.tip))) { keepClip(fig); resetLimbs(fig); hangArms(fig, 0.9); if (upright) foldWings(fig, 0.85); S = pointsOf(probe); }
  const tips = reach(S, 0.002), least = (f) => { const a = reach(P, f), b = reach(S, f); for (const k in a) a[k] = Math.min(a[k], b[k]); return a; }, core = least(0.1);
  const B = bodyOf(T.id);
  yield;
  if (FIX[T.id]?.blink !== false) prepareEyes(scene, yTop - yMin);
  const s = fitModel(B, yTop - yMin, core, { ...least(0.002), tail: tailLength(P) });
  // The footprint formations space this Pokémon by: what is actually drawn.
  const gw = T.coiled ? 1 : B.girth ?? 1; // a coiled serpent has its girth already
  setMeasured(T.id, tips.side * s * gw, tips.front * s * gw, tips.back * s * gw);
  Object.assign(T, {
    ready: true, scene, clips, scale: s, girth: gw,
    core: (core.front + core.back) * s * gw, height: (yTop - yMin) * s, fullHeight: (P.ys[P.ys.length - 1] - yMin) * s, width: tips.side * 2 * s * gw, depth: (tips.front + tips.back) * s * gw,
  });
}

// Thirty-six exports are marked "unlit" and come without normals. The loader gives those a material
// that no light reaches: a flat cut-out that glows at night and has no shaded side by day. They get
// normals and the same kind of material as every other body. (made: one new material for each old
// one, so that meshes which shared one still do.)
function giveLight(o, made) {
  const g = o.geometry, flat = (m) => m.isMeshBasicMaterial;
  if (!g.attributes.normal) smoothNormals(g);
  if (![].concat(o.material).some(flat)) return;
  const light = (m) => {
    if (!flat(m)) return m;
    if (!made.has(m)) {
      const n = new THREE.MeshStandardMaterial({ map: m.map, color: m.color, vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, roughness: 0.7, metalness: 0 });
      n.name = m.name; made.set(m, n);
    }
    return made.get(m);
  };
  o.material = Array.isArray(o.material) ? o.material.map(light) : light(o.material);
}
// Normals from the triangles. A vertex that was split along a seam of the texture shares its normal
// with its twins, or the seam shows as a line across the body; across a real edge (over 60 degrees)
// it does not, or the blocks of Garganacl go round.
function smoothNormals(g) {
  // (Not into the ones it came with: some exports pack them into whole numbers, too coarse to add up in.)
  g.deleteAttribute('normal'); g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, at = new Map(), src = N.array.slice(), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { const k = `${P.getX(i)},${P.getY(i)},${P.getZ(i)}`; if (at.has(k)) at.get(k).push(i); else at.set(k, [i]); }
  for (const twins of at.values()) {
    if (twins.length < 2) continue;
    for (const i of twins) {
      a.fromArray(src, i * 3); v.set(0, 0, 0);
      for (const j of twins) if (a.dot(b.fromArray(src, j * 3)) > 0.5) v.add(b);
      if (v.lengthSq() > 0) { v.normalize(); N.setXYZ(i, v.x, v.y, v.z); }
    }
  }
}

// Flames come as a dark texture whose alpha is the shape (the games color them in a shader): drawn
// glowing, orange or a ghost's violet, cut out by that alpha. Those whose name says nothing of a
// flame have their color in modelfix.js (glow) and their shape in white on black.
function burn(m, color, id) {
  if (m.map && !m.transparent && !m.alphaTest) m.alphaMap = m.map;
  if (color) m.color.set(color);
  m.transparent = false; m.depthWrite = true;
  m.emissive.set(color ?? (PLAYERS[id]?.types.includes('Ghost') ? '#7a63ff' : '#ff8a1e'));
  m.emissiveIntensity = 1.1;
  if (m.map) m.alphaTest = 0.3;
  // (In front of what it burns on: Incineroar's belt lies in the very same place, and which of the
  // two was seen changed from one game to the next.)
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
}

// Move the points of a bare mesh, before anything is measured or rigged (modelfix.js, mould).
function mould(scene, move) {
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3(), back = new THREE.Matrix4();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position, out = new Float32Array(p.count * 3); back.copy(o.matrixWorld).invert();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); move(v); v.applyMatrix4(back).toArray(out, i * 3); }
    o.geometry = o.geometry.clone(); o.geometry.setAttribute('position', new THREE.BufferAttribute(out, 3)); smoothNormals(o.geometry);
  });
}

// Turn some of the bones a model came with (modelfix.js, pose: [which, [x, y, z], size, move], radians about
// the model's own axes): each turn carries along what hangs from the bone, so the same one for every
// link of a chain rolls it up. (size: how much longer or shorter it gets, along its own three axes; move:
// how far it is put elsewhere, along the model's axes and in its own units.)
function strike(scene, pose) {
  scene.updateMatrixWorld(true);
  const turns = [];
  scene.traverse((b) => { if (b.isBone) for (const [which, by, size, move] of pose) if (which.test(b.name)) turns.push([b, b.parent.getWorldQuaternion(new THREE.Quaternion()), new THREE.Quaternion().setFromEuler(new THREE.Euler(...by)), size, move]); });
  for (const [b, frame, turn, size, move] of turns) {
    if (move) b.position.add(new THREE.Vector3(...move).applyQuaternion(frame.clone().invert()).divide(b.parent.getWorldScale(new THREE.Vector3())));
    b.quaternion.premultiply(turn.multiply(frame).premultiply(frame.clone().invert())); if (size) b.scale.set(...size);
  }
}

// A picture laid over the skin: an iris on the eyeball, a lid, a marking. Its texture is clear but
// for that picture, where a body's texture is not. Drawn solid like a body, the clear part lies over
// the face as a black mask: fifty species looked out of one.
let small = null;
function isDecal(m) {
  const im = m.map?.image, N = 32;
  if (!im || typeof document === 'undefined') return false;
  if (!small) { const c = document.createElement('canvas'); c.width = c.height = N; small = c.getContext('2d', { willReadFrequently: true }); }
  if (!small) return false;
  small.clearRect(0, 0, N, N); small.drawImage(im, 0, 0, N, N);
  const d = small.getImageData(0, 0, N, N).data; let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 40) clear++;
  return clear > 0.3 * N * N;
}
// Such a picture is mixed over what is under it, a hair in front so that the two do not flicker, and
// throws no shadow of its own (finish()).
function layOver(m) {
  m.userData.laid = true; m.transparent = true; m.depthWrite = false;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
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

function posedPoints(scene, clip, t = 0.01, perMesh = false, most = 9000) {
  const probe = cloneSkinned(scene);
  if (clip) { const mx = new THREE.AnimationMixer(probe); mx.clipAction(clip).play(); mx.update(t); }
  const src = [], P = pointsOf(probe, null, perMesh, most);
  scene.traverse((o) => { if (o.isMesh) src.push(o); });
  for (const b of P.boxes) b.mesh = src[b.mesh];
  return P;
}
const sorted = (a) => Float64Array.from(a).sort(); // (Numbers by themselves sort five times as fast.)
// Where the skin of a posed model is (feet: the lowest of it that is not on a tail, given his rig), at
// about so many points at most.
function pointsOf(probe, rig = null, perMesh = false, most = 9000) {
  probe.updateMatrixWorld(true);
  const dst = [], tail = new Set(); let feet = Infinity;
  for (const e of rig?.bones ?? []) if (e.part === 'tail' && e.depth === 0) e.bone.traverse((b) => tail.add(b));
  probe.traverse((o) => { if (o.isMesh) dst.push(o); });
  let total = 0;
  for (const o of dst) if (o.visible) total += o.geometry.attributes.position.count;
  const stride = Math.max(1, Math.floor(total / most));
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
      else { xs.push(v.x); ys.push(v.y); zs.push(v.z); pts.push(v.x, v.y, v.z); if (tail.size && v.y < feet && !tail.has(boneOf(o, i))) feet = v.y; }
    }
    if (box) boxes.push({ mesh: k, box, n: pos.count });
  });
  const X = sorted(xs), Y = sorted(ys), Z = sorted(zs);
  return { xs: X, ys: Y, zs: Z, pts, boxes, feet: feet < Infinity ? feet : Y[0] };
}
// The bone a vertex hangs on most.
function boneOf(o, i) {
  const { skinIndex: si, skinWeight: sw } = o.geometry.attributes; if (!o.isSkinnedMesh || !si) return null;
  let b = 0; for (let c = 1; c < 4; c++) if (sw.getComponent(i, c) > sw.getComponent(i, b)) b = c;
  return o.skeleton.bones[si.getComponent(i, b)];
}

// How much of what reaches out behind him is only a tail (or ribbons, a vine): the length from its
// tip to where he is a quarter as thick as at his thickest, in slices across him.
function tailLength({ pts, zs }) {
  const N = 40, z0 = q(zs, 0.002), dz = (q(zs, 0.998) - z0) / N || 1e-6, cut = Array.from({ length: N }, () => [Infinity, -Infinity, Infinity, -Infinity]);
  for (let i = 0; i < pts.length; i += 3) {
    const c = cut[Math.floor((pts[i + 2] - z0) / dz)]; if (!c) continue;
    c[0] = Math.min(c[0], pts[i]); c[1] = Math.max(c[1], pts[i]); c[2] = Math.min(c[2], pts[i + 1]); c[3] = Math.max(c[3], pts[i + 1]);
  }
  // (Each with its neighbours: a body of few triangles has no vertex in some of them.)
  const thick = cut.map((_, k) => { const n = cut.slice(Math.max(0, k - 2), k + 3), w = (a, b) => Math.max(...n.map((c) => c[b])) - Math.min(...n.map((c) => c[a])); return Math.max(0, w(0, 1)) * Math.max(0, w(2, 3)); });
  const max = Math.max(...thick); return Math.max(0, thick.findIndex((a) => a > max * 0.25)) * dz;
}

// Some clips throw the body apart (Marshadow's idle flings its vertices twenty yards out):
// a clip whose pose spreads the body to well over twice its bind-pose size is dropped. (That shows
// on some hundred points as well as on all of them.)
function* dropBrokenClips(scene, clips) {
  const size = (P) => Math.max(q(P.xs, 0.98) - q(P.xs, 0.02), q(P.ys, 0.98) - q(P.ys, 0.02), q(P.zs, 0.98) - q(P.zs, 0.02));
  const at = (clip, t) => size(posedPoints(scene, clip, t, false, 1200)), bind = at(null);
  for (const [k, c] of Object.entries(clips)) {
    const worst = Math.max(...[0.25, 0.75].map((f) => at(c, Math.max(0.01, c.duration * f))));
    if (!(worst < bind * 2.5)) delete clips[k];
    yield;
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

// His own idle turned round by so many radians (modelfix.js, idle): Chien-Pao stands about at a right
// angle to the way he walks and runs. Turned are the bones the clip moves that hang from none it moves.
function turnClip(scene, clip, by) {
  scene.updateMatrixWorld(true);
  const bone = (tr) => scene.getObjectByName(tr.name.slice(0, tr.name.lastIndexOf('.'))), moved = new Set(clip.tracks.map(bone)), q = new THREE.Quaternion(), v = new THREE.Vector3();
  for (const tr of clip.tracks) {
    const b = bone(tr), w = tr.values.length / tr.times.length;
    let top = !!b;
    b?.traverseAncestors((a) => { if (moved.has(a)) top = false; });
    if (!top || tr.name.endsWith('.scale')) continue;
    const frame = b.parent.getWorldQuaternion(new THREE.Quaternion()), turn = new THREE.Quaternion().setFromAxisAngle(v.set(0, 1, 0), by).multiply(frame).premultiply(frame.clone().invert());
    tr.values = tr.values.slice(); // (Two clips may share their keys.)
    for (let i = 0; i < tr.values.length; i += w) if (w === 4) q.fromArray(tr.values, i).premultiply(turn).toArray(tr.values, i); else v.fromArray(tr.values, i).applyQuaternion(turn).toArray(tr.values, i);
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
  bendElbows(fig);
  attachBlink(fig);
  fig.hipH = fig.rig?.legs ? Math.max(0, (fig.rig.hipY + T.offset.y) * T.scale) : 0;
  contacts(fig);
  playClip(fig, 'idle', 0);
  if (T.tailUp === undefined) {
    fig.mixer.update(0); keepClip(fig);
    T.tailUp = raiseTail(fig);
    T.rest = restOf(fig);
    if (T.rest.rolls) contacts(fig);
    if (fig.rig?.quad || !fig.rig?.hands?.R) holdPoint(fig);
    T.hands = heldOut(fig);
  }
  return fig;
}

// The skeletons are bound with the arms straight out to the sides, and there the axis an elbow is to
// bend about (across the body, for a forearm that comes up in front) runs along the arm. Kept from
// there, a bend only twisted the forearm: three in four of those with arms threw, ran and carried the
// ball on stiff ones. So the forearms and hands take their axes as they lie once the arm hangs at the
// side, where hangArms puts it and where every pose starts from.
function bendElbows(fig) {
  const R = fig.rig, T = fig.template;
  if (!R || R.quad) return;
  if (FIX[T.id]?.elbows === false || !hangs(T)) return;
  // (Or where modelfix.js has him hold it: Crabominable's fists are out in front of him.)
  const [hx, hy, hz] = FIX[T.id]?.arms?.aim?.[0] ?? [0.3, -0.95, 0.17];
  const q = new THREE.Quaternion(), d = new THREE.Vector3(), t = new THREE.Vector3(), seen = new Map();
  for (const e of R.bones) {
    if (e.part !== 'arm' || !(e.seg >= 1)) continue;
    // (A hand goes by its forearm, which hangs along with the arm.)
    const upper = R.bones.find((o) => o.upper && (o.bone === e.bone.parent || o.bone === e.bone.parent?.parent));
    const own = R.bones.find((o) => o.seg === 1 && (o === e || o.bone === e.bone.parent));
    if (!upper || !own || own.bone.position.lengthSq() < 1e-12) continue;
    if (!seen.has(own)) {
      const k = d.copy(own.bone.position).normalize();
      d.set(k.dot(own.lat), k.dot(own.up), k.dot(own.fwd)).normalize();
      seen.set(own, new THREE.Quaternion().setFromUnitVectors(d, t.set((upper.side || 1) * hx, hy, hz).normalize()).invert());
    }
    q.copy(seen.get(own));
    const { lat, up, fwd } = e, turned = (x, y, z) => { d.set(x, y, z).applyQuaternion(q); return new THREE.Vector3().addScaledVector(lat, d.x).addScaledVector(up, d.y).addScaledVector(fwd, d.z).normalize(); };
    Object.assign(e, { lat: turned(1, 0, 0), up: turned(0, 1, 0), fwd: turned(0, 0, 1) });
  }
}

// Where his two hands are when he holds his arms out for a ball (holdOut), for one height of the arms after the
// other: how high over his shoulders, and how far each arm has to turn in for the hands to meet round the ball
// (Animator.catching). Measured on him, once per species: arms that hang wide of a broad body (Rillaboom,
// Machamp, Hariyama) stayed a yard and a half apart, and the ball went through between them.
function heldOut(fig) {
  const R = fig.rig, T = fig.template, H = R && !R.quad ? R.hands : null, side = (s) => R.bones.find((e) => e.upper && e.side * s > 0), tops = H?.L && H?.R ? [[side(1), H.L, 1], [side(-1), H.R, -1]] : null;
  if (!tops?.[0][0] || !tops[1][0]) return null;
  const first = R.bones.find((e) => e.upper), sh = Math.max(T.height * 0.4, Math.min(T.height, (first.y + T.offset.y) * T.scale)), out = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let up = 0.3; up < 2.8; up += 0.3) {
    resetLimbs(fig); hangArms(fig, 0.9); poseLimbs(fig, holdOut(up, 0, 0));
    fig.group.updateMatrixWorld(true);
    let y = 0, turn = 0;
    for (const [e, hand, s] of tops) {
      e.bone.getWorldPosition(a); hand.getWorldPosition(b);
      const x = (b.x - a.x) * s, z = b.z - a.z, r = Math.hypot(x, z) || 1;
      y += b.y / 2;
      turn += Math.max(-0.2, Math.min(1.35, Math.acos(Math.max(-1, Math.min(1, (0.16 - a.x * s) / r))) - Math.atan2(z, x))) / 2;
    }
    // (No higher than they come: past the top they go down again behind his head.)
    if (out.length > 1 && y - sh < out[out.length - 1][1]) break;
    out.push([up, y - sh, turn]);
  }
  resetLimbs(fig);
  return out;
}

// ---------- the ground ----------
// Where each foot meets the turf: the few lowest vertices of the bind pose skinned to each leg
// (and to each front leg of a four-legged body), and a sparse sample of the whole skin. Found
// once per species on its first figure (clones keep the mesh order, so the indices carry
// over). groundFeet then sets the body's height each frame so the lowest foot is where the
// animation wants it (on the turf, or in the air at the top of a stride, a jump, a hop),
// instead of guessing from the crouch: a leg swung out or folded up no longer leaves the body
// floating, and a leg swung through the turf no longer sinks it.
// What he lies on: some hundred points spread evenly over his skin. (Every so-manieth vertex of it was, on
// Xerneas, Wyrdeer and Primarina, one of the antlers or the hair, each modelled as finely as all the rest
// of them: those lay on the turf, and the body was under it.)
function skinPoints(T, meshes) {
  const tris = [], out = [], [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], K = 96;
  let n = 0, all = 0, sum = 0;
  for (const { geometry: g } of meshes) n += (g.index ?? g.attributes.position).count / 3;
  const step = Math.max(1, Math.round(n / 2400)) * 3;
  meshes.forEach((o, mi) => {
    if (FIX[T.id]?.trail?.test(o.name)) return;
    const { index, attributes: { position: pos } } = o.geometry;
    for (let k = 0; k + 2 < (index ?? pos).count; k += step) {
      const t = [k, k + 1, k + 2].map((i) => (index ? index.getX(i) : i));
      [a, b, c].forEach((v, j) => { v.fromBufferAttribute(pos, t[j]); if (o.isSkinnedMesh) o.applyBoneTransform(t[j], v); v.applyMatrix4(o.matrixWorld); });
      const area = b.sub(a).cross(c.sub(a)).length();
      if (area > 0) { all += area; tris.push([mi, t, area]); }
    }
  });
  for (const [mi, t, area] of tris) for (sum += area; out.length < K && sum > ((out.length + 0.5) * all) / K;) out.push([mi, t[out.length % 3]]);
  return out;
}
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
    T.contact = { legs, slide, gain: own.map((s) => (ns && s > 1e-4 ? Math.max(0.5, Math.min(1.8, sweep / ns / s)) : 1)), feet: best.flat().map(([mi, i]) => [mi, i]), limbs: best.map((L) => L.length), front: roots.map((e) => e.part === 'arm'), floor, skin: skinPoints(T, meshes), sweep: ns ? sweep / ns : 0, frontGain: ns && nf && fsw > 1e-4 ? Math.max(0.6, Math.min(1.8, (sweep / ns) / (fsw / nf))) : 1 };
  }
  const C = T.contact;
  fig.feet = C.feet.length ? C.feet.map(([mi, i]) => ({ o: meshes[mi], i })).filter((p) => p.o) : null;
  fig.footLimbs = C.limbs;
  fig.footFront = C.front;
  // (The bone each of those legs is swung by, see layLegs.)
  fig.legTops = R?.quad ? footRoots(R).map((e) => (e.part === 'arm' && R.bones.find((o) => { if (o.part !== 'arm' || o.seg !== 0) return false; let b = o.bone; while (b && b !== e.bone) b = b.parent; return !!b; })) || e) : null;
  fig.legs = C.legs;
  // Each leg swings as far as it needs to keep pace with the others, longer or shorter than it.
  footRoots(R).forEach((e, k) => { (R.ankles.find((a) => a.thigh === e || a.thigh.bone.parent === e.bone)?.thigh ?? e).gain = C.gain[k] ?? 1; if (C.slide[k]) { e.slide = { at: e.bone.position.clone(), ...C.slide[k] }; if (e.shin) e.shin.still = true; } });
  // Feet that cannot be held level (no ankle) make for short steps.
  fig.stiff = !!R && R.legs > 0 && !R.ankles.length;
  // A four-legged body's front legs swing as far as they need to keep pace with the hind ones.
  fig.frontGain = C.frontGain ?? 1;
  fig.legSweep = C.sweep || fig.hipH;
  fig.floor = C.floor.map(([mi, i]) => ({ o: meshes[mi], i })).filter((p) => p.o);
  const loose = new Set(), trails = new Set();
  // (Nor do the arms hold up a body that runs on two legs: hands that swung below his feet carried
  // Darmanitan across the field with nothing under him.)
  for (const e of R?.bones ?? []) {
    if (e.part === 'tail' || e.part === 'wing') e.bone.traverse((c) => trails.add(c));
    if (trails.has(e.bone) || (e.part === 'arm' && !R.quad && R.legs >= 2 && !e.front)) e.bone.traverse((c) => loose.add(c));
  }
  // (Lying down it is the body that rests on the turf, not the arms, or a blade on the end of one
  // would prop him up in the air: they lie in the grass beside him.)
  // (Nor do his legs, on his belly: they go out before and behind him. Nor a bird's that goes down like a
  // four-legged body, see restOf: Flamigo made its tackles standing up.)
  const limp = new Set(loose);
  for (const e of R?.bones ?? []) if (e.part === 'arm' || ((R.quad || T.rest?.rolls) && e.part === 'leg')) e.bone.traverse((c) => limp.add(c));
  // (Nor what modelfix.js names: a hat with an arm of its own; or says where it is, on a rig with no bone for it.)
  const give = FIX[T.id]?.limp, there = typeof give === 'function', named = new Set();
  if (there) fig.group.updateMatrixWorld(true);
  else if (give) for (const o of meshes) for (const b of o.skeleton?.bones ?? []) if (give.test(b.name)) b.traverse((c) => named.add(c));
  const main = ({ o, i }) => { const { skinIndex: si, skinWeight: sw } = o.geometry.attributes; let b = 0; for (let c = 1; c < 4; c++) if (sw.getComponent(i, c) > sw.getComponent(i, b)) b = c; return o.skeleton.bones[si.getComponent(i, b)]; };
  const skin = C.skin.map(([mi, i]) => ({ o: meshes[mi], i })).filter((p) => p.o);
  const place = ({ o, i }) => { _v.fromBufferAttribute(o.geometry.attributes.position, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, _v); return _v.applyMatrix4(o.matrixWorld).divideScalar(T.height); };
  const bulk = (all) => {
    const l = give ? all.filter((p) => (there ? !give(place(p)) : !p.o.isSkinnedMesh || !named.has(main(p)))) : all, t = l.filter((p) => !p.o.isSkinnedMesh || !limp.has(main(p)));
    return t.length < Math.min(12, l.length) || t.length < l.length * 0.25 ? l : t;
  };
  fig.trunk = bulk(skin); fig.under = touchPoints(fig.trunk);
  // (On four legs also his trunk by itself, without head and neck. Most of Farigiraf and Raging Bolt is neck and
  // what is on top of it: brought down on their bellies they went into the turf, and the neck stood there alone.)
  const above = new Set(); for (const e of R?.quad ? R.bones : []) if (e.part === 'neck' || e.part === 'head') e.bone.traverse((c) => above.add(c));
  fig.torso = above.size ? fig.trunk.filter((p) => !p.o.isSkinnedMesh || !above.has(main(p))) : [];
  if (fig.torso.length < 6) fig.torso = [];
  if (!T.rest) fig.frame = bulk(fig.floor.map((p) => ({ ...p })));
  // (Nor does what modelfix.js names hold up one without legs as he stands: Muk hung in the air on his two hands.)
  if (!fig.feet && named.size) fig.floor = fig.floor.filter((p) => !p.o.isSkinnedMesh || !named.has(main(p)));
  fig.solid = fig.floor.filter((p) => !p.o.isSkinnedMesh || !loose.has(main(p)));
  fig.stiffs = fig.floor.filter((p) => !p.o.isSkinnedMesh || !trails.has(main(p)));
  fig.whole = !!FIX[T.id]?.whole;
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
// How far (radians) a body goes over, each way, until it lies: to where it is lowest over what it
// rests on. One that stands upright lies when it is level; Typhlosion, Moltres and Swampert, who stand
// bent forward, are level on their front half way there (a full quarter turn stood them on their heads,
// the feet in the air) and on their back long after it (there it left them sitting up). Between two that
// are as low he takes the usual one. level: lowest of all just as he stands, or long and wide and flat, like
// Whiscash and Stunfisk: he only goes down on his belly. rolls: deep and narrow, and no legs (Sharpedo,
// Luvdisc): he goes over on his side whichever way he is hit, like a long body, where on his front he stood
// on his nose. (modelfix.js, falls, says it for a few with legs.) Found once per species, in the pose he
// stands in, without arms, wings and tail (fig.trunk).
function restOf(fig) {
  const T = fig.template, H = T.height, long = T.depth > H * 1.5, tips = 1.5 * Math.max(0.74, Math.min(1, 1.32 - 0.45 * (T.core / H)));
  fig.group.updateMatrixWorld(true); poseTouch(fig, fig.under); poseTouch(fig, touchPoints(fig.frame));
  // (The middle of what two ways of looking at him say, by his skin and by the points he is made of: the
  // one makes too much of a mane or a pair of wings, the other of whatever is modelled finely.)
  const sets = [fig.trunk, fig.frame].map((l) => ({ P: l.map((p) => p.at), ys: new Float32Array(l.length), low: Math.floor(l.length * 0.16) }));
  const height = (a, x, z) => {
    const s = Math.sin(a), c = Math.cos(a);
    let all = 0;
    for (const { P, ys, low } of sets) {
      P.forEach((p, i) => { ys[i] = p.y * c - (p.x * x + p.z * z) * s; });
      ys.sort();
      let sum = 0;
      for (const y of ys) sum += Math.max(y, ys[low]) - ys[low];
      all += sum / P.length / H / 2;
    }
    return all;
  };
  const way = (x, z, from, to, usual) => {
    let best = Infinity, at = usual, least = 0;
    for (let a = from; a <= to; a += 0.07) { const h = height(a, x, z), k = h + 0.032 * (a - usual) ** 2; if (k < best) { best = k; at = a; least = h; } }
    return [at, least];
  };
  const [front, hf] = way(0, 1, 0.45, 1.85, tips), [back, hb] = way(0, -1, 1.1, 2.6, tips), [left, hl] = way(1, 0, 1, 2.1, long ? 1.35 : tips), [right, hr] = way(-1, 0, 1, 2.1, long ? 1.35 : tips), flat = Math.min(height(0, 0, 1), height(0.15, 0, 1), height(0.3, 0, 1));
  const side = Math.max(hl, hr), least = Math.min(hf, hb), how = FIX[T.id]?.falls;
  // (stands: how long, in heights, what he has on the turf is from front to back, for one without legs. The longer
  // it is the less he can lean, or he stands on the front edge of it: Animator.body. tall: upright like a man, for all
  // the length of him: Accelgor's scarf, Phione's feelers.)
  let y0 = Infinity, on = 0, off = 0;
  if (!fig.rig?.legs) for (const { P } of sets) for (const p of P) y0 = Math.min(y0, p.y);
  if (y0 < Infinity) for (const { P } of sets) for (const p of P) if (p.y < y0 + H * 0.08) { on = Math.max(on, p.z); off = Math.min(off, p.z); }
  return { front, back, left, right, level: how ? how === 'flat' : (flat < 0.8 * Math.min(hl, hr) && flat < 0.8 * hf) || (long && T.width > H * 1.6), rolls: !!how || (side < least - 0.06 && T.depth > T.width * 1.25 && !fig.rig?.legs), stands: (on - off) / H, tall: !fig.rig?.legs && flat > 2.6 * side };
}
// Where a body with no hand for the ball has it (T.flank): against its right side, on the skin as it
// is just there as he stands. On four legs that is the shoulder, over the front legs: the widest part
// of a Mamoswine are its tusks, and the ball hung in the air beside them. On any other it is where his
// trunk is widest. Found once per species.
function holdPoint(fig) {
  const T = fig.template, R = fig.rig, H = T.height, F = T.flank, C = Math.max(0.3, T.core), four = !!R?.quad, off = new Map(), swings = new Set();
  for (const e of R?.bones ?? []) {
    if (e.part === 'wing' || e.part === 'tail' || (e.part === 'arm' && !four)) e.bone.traverse((c) => off.set(c, e.part));
    if (e.part === 'neck' || e.part === 'head' || e.part === 'tail' || (e.depth > 0 && (e.part === 'leg' || e.part === 'arm'))) e.bone.traverse((c) => swings.add(c));
  }
  const meshes = []; let n = 0;
  fig.root.traverse((o) => { if (o.isMesh && o.visible && !FIX[T.id]?.trail?.test(o.name)) { meshes.push(o); n += o.geometry.attributes.position.count; } });
  _pi.copy(fig.pivot.matrixWorld).invert();
  // The skin of his right half as he is now, and which part of him each point of it belongs to.
  const skinOf = () => {
    const l = [];
    fig.group.updateMatrixWorld(true);
    for (const o of meshes) {
      const { position: pos, skinIndex: si, skinWeight: sw } = o.geometry.attributes;
      for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(n / 6000))) {
        let b = 0, bw = -1;
        if (o.isSkinnedMesh) for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; b = si.getComponent(i, c); } }
        _v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, _v); _v.applyMatrix4(o.matrixWorld);
        if (_v.x < 0) l.push([-_v.x, _v.y, _v.z, o, i, o.isSkinnedMesh ? off.get(o.skeleton.bones[b]) : undefined, o.isSkinnedMesh && swings.has(o.skeleton.bones[b])]);
      }
    }
    return l;
  };
  let skin = skinOf(), sides = skin.filter((p) => !p[5]);
  // His side at a height and a length: the skin farthest out there that the ball really lies against.
  // (Farther out still there may be a knee, a fin or an ear, with nothing next to it.)
  const side = (y, z, near = sides) => {
    let l = [], best = { x: F.x, d: 9 };
    for (let k = 1; k < 5 && l.length < 6; k++) l = sides.filter((p) => Math.abs(p[1] - y) < H * 0.05 * k && Math.abs(p[2] - z) < C * 0.07 * k);
    for (const [x] of l.sort((a, b) => b[0] - a[0])) {
      const d = near.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x - 0.08, p[1] - y, p[2] - z)), 9);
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
  // And where the lens behind him sees it: in front of his own haunches, or under a wing half folded
  // on the run, it was hidden on every run up the middle (Mamoswine never seemed to have a ball).
  // There it rides farther back or higher up, no farther from its place than it needs.
  const folds = !four && R?.legs >= 2 && R.bones.some((e) => e.part === 'wing');
  if (folds) { foldWings(fig, 0.45); skin = skinOf(); }
  // (A wing beats: half the time it is out of the way.)
  const bare = folds ? skin.filter((p) => p[5] !== 'wing') : skin, view = (x, y, z) => (inView(skin, x, y, z) + (folds ? inView(bare, x, y, z) : 0)) / (folds ? 2 : 1);
  let shows = view(F.x + 0.08, F.y, F.z);
  if (shows < 0.6) {
    const x0 = F.x, z0 = F.z, at0 = { ...F };
    sides = skin.filter((p) => !p[5] || (folds && p[5] === 'wing'));
    for (const y of [0.44, 0.52, 0.6, 0.68, 0.76]) for (const z of [0.3, 0.15, 0, -0.15, -0.3, -0.45, -0.6]) {
      const far = 0.5 * Math.abs(y - y0 / H) + 0.12 * Math.abs(z - z0 / C), near = far < 0.95 - shows ? sides.filter((p) => Math.abs(p[1] - y * H) < 0.15 && Math.abs(p[2] - z * C) < 0.15) : [];
      if (!near.length) continue;
      const s = side(y * H, z * C, near);
      // (Up to where it only just touches him, and no farther out.)
      if (s.d < 0.15) for (const out of [0, 0.08]) {
        const less = far + out + (0.8 / H) * Math.max(0, s.x - x0);
        if (less > 0.95 - shows) break;
        const v = view(s.x + out + 0.08, y * H, z * C) - less;
        if (v > shows + 0.05) { shows = v; Object.assign(at0, { x: s.x + out, y: y * H, z: z * C }); }
      }
    }
    Object.assign(F, at0);
  }
  // The skin it rests against there. The ball goes where that goes, on a body that winds or bobs.
  // (Never a wing's: with that it went up over his head and down again at every beat. Nor a mane's, a neck's
  // or a shin's, where his trunk is near enough: Zacian's flew two thirds of a yard from one frame to the next.)
  const on = sides.filter((p) => p[5] !== 'wing').reduce((a, p) => { const d = Math.hypot(p[0] - F.x, p[1] - F.y, p[2] - F.z) + (p[6] ? 1.2 : 0); return !a || d < a.d ? { d, p } : a; }, null)?.p;
  if (on) { const all = []; fig.root.traverse((o) => { if (o.isMesh) all.push(o); }); F.pin = { mesh: all.indexOf(on[3]), i: on[4], at: new THREE.Vector3(-on[0], on[1], on[2]).applyMatrix4(_pi) }; }
  if (folds) { foldWings(fig, 0); resetLimbs(fig); }
}
// How much of a ball held there the lens behind him sees past his own body, from none of it to all (1):
// from straight behind him, and from a little to the left and right of that. (In strips, one above the
// other: how far out his body comes behind each, on the line that rises to the lens. The points of the
// skin lie a tenth of a yard apart and more, so each counts for the two strips over and under its own.)
const _out = new Float32Array(8);
function inView(skin, x, y, z) {
  let seen = 0, all = 0;
  for (const [aside, w] of [[0, 2], [-0.2, 1], [0.2, 1]]) {
    _out.fill(-9);
    for (const p of skin) {
      const back = z - p[2], k = Math.floor((p[1] - 0.22 * back - y) / 0.0475 + 4), far = p[0] + aside * back;
      if (back > 0.06) for (let j = Math.max(0, k - 2); j < 8 && j <= k + 2; j++) if (far > _out[j]) _out[j] = far;
    }
    for (let k = 0; k < 8; k++) { const r = 0.19 * Math.sqrt(1 - ((k - 3.5) / 4) ** 2); all += w * r; seen += w * r * Math.max(0, Math.min(1, (x + r - _out[k]) / (2 * r))); }
  }
  return seen / all;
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
function poseTouch(fig, sets = fig.touch) {
  _pi.copy(fig.pivot.matrixWorld).invert();
  for (const { o, pts, bones, mats } of sets) {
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
function lowest(fig, pts, lie = 0, gives = 0.16) {
  _ys.length = 0;
  let y = Infinity;
  const e = fig.pivot.matrix.elements;
  for (const p of pts) {
    const v = p.at, h = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13];
    if (h < y) y = h;
    if (lie > 0.01) _ys.push(h);
  }
  if (lie > 0.01 && _ys.length > 5) { _ys.sort((a, b) => a - b); y += (_ys[Math.floor(_ys.length * gives)] - y) * lie; }
  return y;
}
// air: how high the animation wants the lowest foot (yards); w: how much the feet decide the
// body's height (0 while it hovers or lies on the turf). The whole skin is then kept above
// the turf, so nothing, a tusk, a tail or a body lying down, goes through it.
// lie: how much he is lying down (0..1), when it is the whole body, not the feet, that rests
// on the turf. up: how far he has got up again.
// Running, the hips keep their height from one step to the next (fig.step, from driveLimbs): only
// a leg that is carrying him moves them, not the one on its way through under him. A clip of the
// model's own already knows when both feet leave the turf (fig.step.own): there the turf is where
// the feet come lowest in a stride, and the clip decides the rest.
export function groundFeet(fig, air, w, lie = 0, up = 0) {
  if (!fig.floor?.length) return;
  const y0 = fig.pivot.position.y;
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
    // (In a gallop the hind feet come forward past the front ones: for those moments there is nothing to
    // go by, and he keeps the pitch he has. Without any he jerked up by the nose on every leap.)
    const dz = fz / nf - hz / nh, had = fig.level ?? 0;
    const want = dz > 0.05 && Number.isFinite(fy + hy) ? Math.max(-0.25, Math.min(0.25, -(hy - fy) / dz)) * w * (1 - (fig.rear ?? 0)) : had;
    fig.level = had + (want - had) * (1 - Math.exp(-(fig.step?.dt ?? 1 / 60) * (30 - 25 * (fig.step?.run ?? 0))));
    fig.pivot.rotation.x += fig.level;
    fig.pivot.updateMatrix();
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
  let f = lowest(fig, fig.floor);
  // (On his way down and up again a tail or a wing under him gives way: sitting up from his back he was
  // pushed off the turf by it, and hung there with his feet in the air.)
  // (On four legs no more than a third of his trunk goes into the turf, so that his paws lie on it before and
  // behind him, not under it; but not so high that they hang in the air.)
  if (lie > 0.01) {
    poseTouch(fig, fig.under); f += (lowest(fig, fig.stiffs) - f) * Math.min(1, lie * 5);
    let on = lowest(fig, fig.trunk, 1);
    if (fig.torso.length) on = Math.min(on, Math.max(lowest(fig, fig.torso, 1, 0.3), fig.feet ? lowest(fig, fig.feet) : -Infinity));
    f += (on - f) * lie;
    if (up > 0 && fig.whole) f += (Math.min(f, lowest(fig, fig.floor)) - f) * Math.min(1, up * 4);
  }
  // (On his feet, a tail or a wing tip that hangs lower than they do dips into the turf for the
  // moment: it does not hold him up in the air, reeling from a hit or cheering.)
  // (It is let go of by and by as he goes over: he dropped by a third of a yard halfway down.)
  if (fig.feet && lie < 0.6) {
    const k = Math.max(0, (lie - 0.05) / 0.55), hold = 1 - k * k * (3 - 2 * k);
    f += (Math.min(Math.max(f, -(0.05 + lie * 4) * fig.template.height), lowest(fig, fig.solid), lowest(fig, fig.feet)) - f) * hold;
  }
  // (Up on his hind legs, the tail behind him may dip into the turf: it does not hold him up.)
  const was = fig.pivot.matrix.elements[13];
  // (air below zero: he is let down into the grass by that much, see Animator.sprawl.)
  const base = Math.min(0, air);
  if (f < base) P.y -= (f - base) * (1 - (fig.rear ?? 0)); else if (lie > 0.01 && Number.isFinite(f)) P.y -= (f - air) * lie;
  // Whatever it is that touches down, he gets there by moving: where another part of him takes over from
  // one frame to the next, he is a frame or three behind it. (Put on his feet for a new play, he is.)
  // (The turf stops a body quicker than that: tipping over fast, Primarina went through it and came up again.)
  const by = P.y - y0, most = 2.4 * fig.template.height * (fig.step?.dt ?? 1 / 60), had = fig.set;
  if (had && Math.abs(lie - had.lie) < 0.35 && Number.isFinite(had.by)) P.y = y0 + Math.max(had.by - most, Math.min(had.by + most * (lie > 0.01 && lie >= had.lie ? 3 : 1), by));
  (fig.set ??= {}).by = P.y - y0; fig.set.lie = lie;
  fig.floorY = f;
  // The tail is carried clear of the turf: raised as fast as it needs, let down again slowly, so it
  // does not beat with every step. (poseLimbs lifts it by this much on the next frame.)
  if (fig.tail?.length) {
    // (n: how many sixtieths of a second have gone by, the same on every screen.)
    const low = lowest(fig, fig.tail) + P.y - was, k = low / fig.tailLong, up = fig.tailUp ?? 0, n = (fig.step?.dt ?? 1 / 60) * 60;
    fig.tailUp = lie > 0.3 || !Number.isFinite(low) ? up * 0.9 ** n : Math.max(0, Math.min(1.3, up + (low < 0.02 ? Math.min(0.12 * n, (0.03 - low) / fig.tailLong * (1 - 0.5 ** n)) : -Math.min(0.01, k * 0.04) * n)));
  }
}

// On four legs, flat on his belly (w, Animator.belly): the paws lie on the turf before him and behind him.
// The legs are swung out to an angle that knows nothing of the turf, and mostly they went into it for
// half their length and more. So each is turned at the shoulder or the hip until its paw is on the grass.
export function layLegs(fig, w) {
  if (!(w > 0.01) || !fig.legTops || !fig.feet) { fig.laid = null; return; }
  fig.pivot.updateMatrix(); _pi.copy(fig.pivot.matrixWorld).invert();
  const m = fig.pivot.matrix.elements, up = (v) => m[1] * v.x + m[5] * v.y + m[9] * v.z + m[13], on = (v) => m[2] * v.x + m[6] * v.y + m[10] * v.z + m[14];
  // (By and by: a paw that lies right under him has two ways to go, and changed over in one picture.)
  const laid = fig.laid ??= [], soft = 1 - Math.exp(-(fig.step?.dt ?? 1 / 60) * 20);
  let k = 0;
  fig.footLimbs.forEach((n, l) => {
    const e = fig.legTops[l], to = k + n;
    if (!n || !e || e.slide) { k = to; return; }
    let low = Infinity, y = 0, z = 0;
    for (; k < to; k++) { const at = fig.feet[k].at, h = up(at); low = Math.min(low, h); y += h / n; z += on(at) / n; }
    // (How far his paw is ahead of the shoulder, or behind the hip, and how far over or under it.)
    const out = e.part === 'arm' || e.front ? 1 : -1; _v.setFromMatrixPosition(e.bone.matrixWorld).applyMatrix4(_pi);
    const far = (z - on(_v)) * out, over = y - up(_v), r = Math.hypot(far, over);
    if (r < fig.template.height * 0.04) return;
    let has = Math.atan2(over, far); if (has > Math.PI / 2) has -= Math.PI * 2;
    const turn = Math.asin(Math.max(-1, Math.min(1, (over - low) / r))) - has;
    laid[l] = (laid[l] ?? 0) + (Math.max(-0.3, Math.min(1.2, turn)) * w - (laid[l] ?? 0)) * soft;
    turnBone(e, e.lat, -out * laid[l]);
  });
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
const SKIP = /wing_?close|feeler|feather|camtgt|skin(_|\d|$)|(^|_)loc(_|$)|finger|toe|hair|eyelid|eye|jaw|mouth|tongue|teeth|beak|horn|cloth|camera|light|nail|claw|thumb|index|middle|pinky|wide|(^|_)[lr]?ears?(_|\d|$)|(^|_)(left|right)_ear|(^|_)[lr]?ring(_|\d|$)|(^|_)(ik|pole|mch|lod\d*)(_|$)|^vis_|^eff|_eff|^end|end$|_end/;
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
// (over 60% of the skeleton's height; real arms reach 30 to 50%). Articuno, Zapdos, Noctowl,
// Noivern, Corviknight and Flamigo have short wing chains, so they are named.
const WING_ARMS = new Set([144, 145, 164, 715, 823, 973]);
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
      if (/(^|[^s])wing/i.test(c.name)) wingBelow = true;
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
    if (part && FIX[id]?.[{ arm: 'arms', leg: 'legs' }[part]] === false) part = null;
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
      turn: 0, roll: 0, bone: b, n: I.n, part: coil ? 'coil' : I.part, run, depth, side, front: tmp.z > ctr.z, x: tmp.x, y: tmp.y, z: tmp.z,
      rest, size: b.scale.clone(), lat: axisIn(b.parent, X), up: axisIn(b.parent, Y), fwd: axisIn(b.parent, Z), kid: b.children.find((c) => c.isBone) ?? null,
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
  // Hands: the end of each arm chain, where the football sits. (Down the bone with the skin on it, where an
  // arm forks: Zeraora has a second, bare pair of hands for its animators, crossed in front of its knees.)
  const hands = {}, worn = new Set();
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const { skinIndex: si, skinWeight: sw } = o.geometry.attributes;
    for (let i = 0; i < si.count; i += Math.max(1, Math.floor(si.count / 1500))) for (let c = 0; c < 4; c++) if (sw.getComponent(i, c) > 0.3) worn.add(o.skeleton.bones[si.getComponent(i, c)]);
  });
  const dressed = (b) => { let on = false; b.traverse((c) => { on ||= worn.has(c); }); return on; };
  for (const b of bones) {
    if (info.get(b).part !== 'arm' || info.get(b.parent)?.part === 'arm') continue;
    let end = b, depth = 0;
    for (;;) {
      const kids = end.children.filter((c) => c.isBone && info.get(c)?.part === 'arm'), kid = kids.length > 1 ? kids.find(dressed) ?? kids[0] : kids[0];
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
          let a = -q.armsFwd * 1.05 - q.reach * 2.5 + (right ? q.aR : q.aL);
          // (The ball is tucked: the elbow back and a little out, the forearm along the ribs.)
          if (right) a += -q.down * 0.9 + q.carry * 0.3 + q.throwArm;
          rot(e, e.lat, a);
          rot(e, e.fwd, sd * ((right ? q.sR + q.carry * 0.28 : q.sL) - q.droop * 0.04));
          rot(e, e.up, -sd * (right ? q.cR : q.cL));
        } else {
          // (Up in front of him and across him at once, about the one axis between the two: turned about
          // one and then the other, a forearm that was up already could not come in across the chest.)
          const up = q.armsFwd * 0.45 + (right ? q.eR + q.carry * 1.5 + Math.max(0, -q.throwArm) * 0.4 : q.eL), over = sd * ((right ? q.fR : q.fL) - (right ? q.carry * 0.35 : 0)), a = Math.hypot(up, over);
          if (a > 1e-4) rot(e, _d.copy(e.lat).multiplyScalar(-up / a).addScaledVector(e.fwd, over / a), a);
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
// Arms that are most of the body (Regieleki's, Tangrowth's vines: spread more than twice
// as wide as the body is tall) stay as modelled.
const hangs = (T) => !(T?.spread > 2.2 && FIX[T.id]?.arms !== 'hang' && !FIX[T.id]?.arms?.aim);
export function hangArms(fig, w) {
  const R = fig.rig;
  if (!R || R.quad || w < 0.01) return;
  const T = fig.template, held = FIX[T?.id]?.arms?.aim;
  if (!hangs(T)) return;
  for (const e of R.bones) {
    if (!e.upper) continue;
    // Down and a little out, or further out for arms longer than the shoulder is high
    // (Hypno's hands would reach the turf).
    const hgt = e.y + (T?.offset.y ?? 0); if (hgt > 0 && !held) fig.armLong = Math.max(fig.armLong ?? 0, e.reach / hgt);
    const dy = e.reach > 0 && hgt > 0 ? Math.min(0.95, Math.max(0.3, hgt / e.reach)) : 0.95;
    const out = Math.sqrt(1 - dy * dy);
    if (!held) { aimBone(fig, e.bone, e.kid, e.side * Math.max(0.3, out * 0.92), -dy, Math.max(0.17, out * 0.4), w); continue; }
    // (Held as modelfix.js says: Crabominable's fists, as big as he is, fit nowhere at his sides.)
    const [[ux, uy, uz], [fx, fy, fz]] = held, hand = e.kid.children.find((c) => c.isBone);
    aimBone(fig, e.bone, e.kid, e.side * ux, uy, uz, w);
    if (hand) aimBone(fig, e.kid, hand, e.side * fx, fy, fz, w);
  }
}
// Turn a bone, by weight w, until the line to the next one points along x, y, z in the model's frame.
function aimBone(fig, b, kid, x, y, z, w) {
  if (kid.position.lengthSq() < 1e-10) return;
  b.parent.updateWorldMatrix(true, false);
  // Parent frame -> model frame rotation.
  b.parent.getWorldQuaternion(_m);
  if (fig.root) { fig.root.getWorldQuaternion(_q2); _m.premultiply(_q2.invert()); }
  _d.copy(kid.position).applyQuaternion(b.quaternion).normalize();
  _t.set(x, y, z).normalize().applyQuaternion(_q2.copy(_m).invert());
  _q.setFromUnitVectors(_d, _t);
  b.quaternion.premultiply(_id.identity().slerp(_q, Math.min(1, w)));
}

// Fold a standing bird's wings back along its body. Rigs are exported with the wings spread
// (Ho-Oh's reach out past its beak seen from the side), which on the ground reads as a bird
// in the middle of a crash. Each wing's root is turned, by weight w, so the line from the
// shoulder to the wing tip runs back, a little out and down, and the wing lies over his back like
// a roof, its rear edge to the middle; the beats work from there. A wing folds up shorter than it
// is spread, and these have no joint that could be bent that far without tearing the feathers:
// they are drawn smaller instead, by up to a third.
export function foldWings(fig, w) {
  const R = fig.rig;
  if (!R) return;
  w = Math.min(1, w / 0.85); // (0.85 is as far as anybody asks for: standing about)
  // (One without legs is never on its feet: it folds them only lying on a side, where the upper one, still
  // spread, stood straight up in the air.)
  if (R.legs < 2) { if (!fig.template.rest?.rolls || !R.bones.some((e) => e.part === 'wing')) return; w *= fig.lie ?? 0; }
  const model = fig.root ?? null;
  for (const e of R.bones) {
    if (e.part !== 'wing' || e.depth !== 0 || !e.tip || !e.side) continue;
    const b = e.bone, par = b.parent;
    b.scale.copy(e.size).multiplyScalar(1 - 0.32 * w);
    if (w < 0.01) continue;
    e.tip.updateWorldMatrix(true, false);
    // Parent frame -> model frame rotation, and the shoulder-to-tip line in the model frame.
    par.getWorldQuaternion(_m);
    if (model) { model.getWorldQuaternion(_q2); _m.premultiply(_q2.invert()); }
    _v.setFromMatrixPosition(b.matrixWorld); _d.setFromMatrixPosition(e.tip.matrixWorld).sub(_v);
    if (model) _d.applyQuaternion(_q2);
    if (_d.lengthSq() < 1e-12) continue;
    _d.normalize();
    _t.set(e.side * 0.2, -0.22, -1).normalize();
    // The rear edge of a wing that is spread points back. (On one modelled as good as folded it is
    // anybody's guess: that one is only brought in.)
    if (Math.abs(_d.z) < 0.85) _q.setFromRotationMatrix(edges(_t, _v.set(-e.side * 0.85, 0.53, 0), _w1).multiply(edges(_d, _v.set(0, 0, -1), _w2).transpose()));
    else _q.setFromUnitVectors(_d, _t);
    // Into the parent's frame: m^-1 * q * m.
    _q.premultiply(_q2.copy(_m).invert()).multiply(_m);
    b.quaternion.premultiply(_id.identity().slerp(_q, w));
  }
}
// A wing's own axes as a matrix: along it, toward its rear edge (as near to rear as is square to
// that) and out of its flat.
const _w1 = new THREE.Matrix4(), _w2 = new THREE.Matrix4(), _r = new THREE.Vector3(), _n = new THREE.Vector3();
const edges = (along, rear, out) => out.makeBasis(along, _r.copy(rear).addScaledVector(along, -rear.dot(along)).normalize(), _n.crossVectors(along, _r));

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
  // Turning on the spot, each foot stays where it was put down while he comes round over it, and is then
  // put down again ahead of where he faces. (round: how far he turns while a foot is down, to his left.)
  const round = (g.round ?? 0) * w, about = (e, p) => {
    if (Math.abs(round) < 0.01 || !(fig.hipH > 0)) return;
    const u = strideU(p, du), k = u < 1 ? u - 0.5 : 0.5 - (u - 1) ** 2 * (5 - 2 * u), a = k * round, T = fig.template, far = T.scale / fig.hipH;
    rot(e, e.up, -a); rot(e, e.lat, -Math.max(-0.7, Math.min(0.7, (e.x + T.offset.x) * far)) * a); rot(e, e.fwd, -Math.max(-0.9, Math.min(0.9, (e.z + T.offset.z) * far)) * a);
  };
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
  // (The arm with the ball under it swings a third as far as the other, and its elbow stays as it is.)
  const tuck = 1 - (g.carry ?? 0);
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
        } else if (e.depth === 0) { about(e, p); swing(e, p, wide(e)); rot(e, e.lat, -shift * 0.6); }
        else if (!e.ankle && !e.still) rot(e, e.lat, legAt(p, du, reach, hind).knee * w + shift);
        break;
      }
      case 'arm': {
        const quad = R.quad;
        const p = ph + (left ? Math.PI : quad ? Math.PI * 0.8 * gal : 0);
        const mine = G && (G.side === sd);
        if (e.seg === -1) {
          // The collar: a shrug, or a roll of one shoulder.
          rot(e, e.fwd, -sd * ((gk === 'shrug' ? ge * 0.22 : 0) + breath * 0.015 * calm));
        } else if (e.seg === 0) {
          // Upper arm: swings against the legs; at rest it drifts and breathes out from the side.
          const drift = (Math.sin(t * 1.3 + sd * 1.7) * 0.07 + breath * 0.03) * calm;
          // (A front leg goes with the hind ones; its elbow bends the other way from a knee.)
          let a = drift - (R.quad ? 0 : quad ? Math.sin(p) * 0.56 : Math.sin(p) * 0.55 * (left ? 1 : 0.35 + 0.65 * tuck) - 0.12) * A * w;
          if (R.quad) { about(e, p); swing(e, p, front, true); a += (0.3 + 0.4 * A + 0.06 * Math.sin(t * 2.3 + sd)) * flap * w; }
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
          else rot(e, e.lat, -(0.95 * A + 0.35 * A * Math.sin(p) + 0.6 * Math.min(1, A) * Math.max(0, Math.min(0.7, (fig.armLong ?? 0) - 0.85))) * w * (left ? 1 : tuck) - 0.22 * calm - (mine && gk === 'wave' ? ge * (0.7 + 0.35 * Math.sin(t * 11)) : 0) - Math.max(0, Math.sin(t * 1.1 + sd)) * 0.1 * calm);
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
const FALLBACK = { still: ['still', 'idle'], run: ['run', 'walk', 'idle'], walk: ['walk', 'run', 'idle'], attack: ['attack', 'idle'], damage: ['damage', 'idle'], down: ['down', 'damage', 'idle'], glad: ['glad', 'idle'], idle: ['idle'] };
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
