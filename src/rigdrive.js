// Driving a real model's skeleton each frame, from the same situation the procedural layers
// read (Stage.situation in field3d.js, or the animation lab's synthetic one): which clip plays
// and how fast, then the procedural passes on top of it in a fixed order:
//   1. resetLimbs   driven bones back to rest (or to the clip's own pose), so nothing drifts
//   2. mixer        the clip (idle, run, walk, attack, damage, down, glad)
//   3. hangArms     T-posed or spread arms let down toward the sides
//   4. foldWings    a standing bird's wings folded back
//   5. driveLimbs   stride, arm swing, wings, tail, spine, head
//   6. poseLimbs    the football pose (crouch, lean, block, carry, throw, reach), lying down and
//                   getting up, and the moods after the whistle
//   7. groundFeet   the body set on its lowest foot, and nothing left under the turf
//   8. layLegs      on his belly, four paws laid out on the turf
// fig.diag keeps what was decided this frame, for the animation lab.
import * as THREE from 'three';
import { playClip, resetLimbs, keepClip, stillLegs, driveLimbs, poseLimbs, hangArms, foldWings, groundFeet, layLegs, pinShift } from './model3d.js';
import { updateBlink } from './blink.js';
import { PLAYERS } from './ratings.js';
import { flies } from './figure3d.js';
import { FIX } from './modelfix.js';

const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (k, dt, rate) => 1 - Math.exp(-dt * rate);

export function driveModel(f, anim, s, dt) {
  let role = 'idle', speed = 1;
  f.clock = (f.clock ?? 0) + dt;
  // (Lying on the turf is a pose of the whole body, Animator.lie: a clip of the Pokémon lying down
  // would lay it down twice. A celebration may be the model's own, where it has one.)
  const joy = Math.max(anim.em.joy?.w ?? 0, anim.em.cheer?.w ?? 0);
  if (s.fall > 0.3) { role = f.rig ? 'still' : 'down'; speed = 0.5; }
  else if (joy > 0.5 && !anim.moving) role = 'glad';
  else if (s.stun > 0.3) role = 'damage';
  // Blocking, throwing, diving and trucking are posed on the skeleton (poseLimbs); a rig-less
  // model has only its clips, so it uses its attack clip for contact.
  else if ((s.truck > 0.3 || s.dive > 0.3 || s.engaged || (s.throwU != null && s.throwU < 1)) && !f.rig) role = 'attack';
  else if (anim.moving) {
    // Where the model has both, it walks until it is clearly running, and runs until it is walking.
    const pace = f.template.contact?.pace ?? {}, both = pace.walk && pace.run ? Math.sqrt(pace.walk * pace.run) : 0;
    f.strolls = both > 0 && s.speed < both * (f.strolls ? 1.2 : 0.95);
    role = f.actions.run && !f.strolls ? 'run' : 'walk';
    // The clip goes as fast as the ground does under his planted feet (model3d.js, clipPace), and
    // backward when he backs up. One that has no such speed is matched by the size of the body (a
    // big one takes longer strides, so its clip runs slower for the same speed).
    speed = pace[role] ? clampN((s.speed * Math.max(0.6, Math.abs(anim.ahead))) / pace[role], 0.45, 2.8) * (anim.ahead < -0.3 ? -1 : 1)
      : clampN(s.speed / (role === 'run' ? 6 : 3) * (2 / Math.max(0.8, s.height)) * (1 + 0.15 * anim.sprK), 0.6, 2.4);
  }
  const got = playClip(f, role, 0.18, speed), played = got === 'still' ? 'idle' : got;
  resetLimbs(f);
  f.mixer.update(dt); keepClip(f);
  if (anim.hold > 0.01 && (played === 'run' || played === 'walk')) stillLegs(f, anim.hold);
  // Arms hang naturally unless a clip is acting something out (celebrating, falling, hit);
  // a run or walk clip keeps some of its own arm swing.
  const hw = played === 'idle' || !played ? (s.fall > 0.3 ? 1 : 0.9) : played === 'run' || played === 'walk' ? 0.5 : 0;
  f.hangW = (f.hangW ?? hw) + (hw - (f.hangW ?? hw)) * ease(0, dt, 6);
  hangArms(f, f.hangW);
  // A bird on its feet folds its wings, half opening them to run and fully to hover.
  // (Also while its own clip has it cheer or reel: with the wings spread the body stood up on
  // their tips, the feet half a yard off the turf.)
  const fw = s.hover ? 0 : played === 'idle' || !played ? (anim.moving ? 0.45 : 0.85) : played === 'glad' || played === 'damage' ? 0.85 : 0;
  f.foldW = (f.foldW ?? fw) + (fw - (f.foldW ?? fw)) * ease(0, dt, 5);
  foldWings(f, f.foldW);
  // The model's own legs: full procedural stride unless its run or walk clip is playing.
  const want = played === 'run' || played === 'walk' ? 0 : played === 'idle' || !played ? 1 : 0.4;
  f.limbW += (want - f.limbW) * ease(0, dt, 8);
  // How wide the legs and arms swing is the Animator's (it sets the pace of the stride to match).
  // (A move with the ball takes the legs over for its moment, anim.hold.)
  const up = (1 - clampN(anim.tilt / 0.7, 0, 1)) * (1 - (anim.hold ?? 0)), own = anim.moving && played === role && role !== 'idle' ? 1 - f.limbW : 0;
  f.runK = anim.amp * up;
  // The head follows the ball (not when it is right behind, where it would whip side to side, and
  // not on the turf or with his head hanging).
  const lk = s.look == null || Math.abs(s.look) > 2.4 || anim.tilt > 0.3 ? 0 : clampN(s.look, -1.1, 1.1) * (1 - 0.8 * anim.q.droop);
  f.look = (f.look ?? 0) + (lk - (f.look ?? 0)) * ease(0, dt, 5);
  // (And looks about him, standing there: Animator.glance.)
  const look = clampN(f.look + (anim.glance ?? 0) * (1 - Math.min(1, Math.abs(f.look))), -1.15, 1.15);
  // Standing about: breathing, glances, shrugs and stretches, a wag or a ruffle of the wings.
  const calmWant = anim.moving || s.engaged || s.fall > 0.3 ? 0 : s.mood ? 0.4 : s.mode === 'pre' && s.stance ? 0.35 : 1;
  f.calm = (f.calm ?? calmWant) + (calmWant - (f.calm ?? calmWant)) * ease(0, dt, 4);
  driveLimbs(f, { gallop: anim.style === 'quad' ? anim.sprK : 0, dt, own, phase: anim.gait, duty: anim.duty, reach: anim.reach * up, give: anim.give, ahead: anim.ahead, aside: anim.aside, run: f.runK, t: anim.t, flap: anim.hoverW, weight: f.limbW, carry: anim.q.carry, round: anim.round, look, calm: f.calm, seed: anim.seed ?? 0 });
  poseLimbs(f, anim.q);
  f.rear = anim.rear ?? 0; f.aloft = anim.aloft ?? 0; f.lie = anim.lieW ?? 0;
  groundFeet(f, anim.air ?? 0, anim.groundW ?? 0, anim.lieW ?? 0, s.rise ?? 0);
  layLegs(f, anim.belly ?? 0);
  updateBlink(f, dt, !(s.fall > 0.5 && !(s.rise > 0.2) || s.stun > 0.3));
  f.diag = { role, played, speed, hangW: f.hangW, foldW: f.foldW, limbW: f.limbW, runK: f.runK, calm: f.calm };
}

// Where the football is on the body that has it, in world coordinates: in the right hand, whose arm
// is bent round it (carry in poseLimbs), and never inside him: a hand in front of the ribs or against them has it
// out at the edge of the body. A body with no hand for it has it against its flank, where it is seen from behind,
// and down on the turf with him when he lies on it: between his paws, or by the side he came down on. (Left at his
// flank it was up on top of him, whenever he fell to the other side.)
// (Whether it is in his hand at all does not change with every stride: a hand that has swung out of reach
// of it on the run, down at the turf like Tangrowth's, has it back when he stands. It went from his fist to
// his flank and back again twice a second.)
const _h = new THREE.Vector3(), _s = new THREE.Vector3();
// His body where he stands now, not where the last picture had it: from the scene down to him, and
// then his parts the way a picture does it. (The skin keeps a matrix of its own that nothing else
// brings up to date, and a ball held against it was a frame behind him.)
export function bodyNow(f) { f.pivot.updateWorldMatrix(true, false); f.pivot.updateMatrixWorld(true); }
export function carryPoint(f, out) {
  const T = f.template, K = T.flank, R = f.rig, hand = R?.quad ? null : R?.hands?.R ?? null;
  // (Time by his own clock, that asking twice in one frame changes nothing. soft: how far something that
  // follows comes along, at any number of frames a second; all the way for one who has just been given it.)
  const G = f.grip ??= { t: -9, at: 0, by: 0, lost: false, x: 0, z: 0 }, now = f.clock ?? 0, gap = now - G.t, fresh = gap > 0.25 || gap < 0, soft = (rate) => (fresh ? 1 : 1 - Math.exp(-gap * rate));
  G.t = now;
  bodyNow(f);
  let at = 0;
  if (hand) {
    f.pivot.worldToLocal(hand.getWorldPosition(_h));
    // (A hand bone that sits somewhere odd is no place for a ball: then it is at his flank, and it
    // goes over by and by as the hand comes into reach, not from one frame to the next.)
    const y = _h.y / T.height;
    const near = clampN((y - 0.15) / 0.12, 0, 1) * clampN((1.75 - y) / 0.12, 0, 1) * clampN((Math.max(T.width, T.depth) * 0.9 + 0.4 - Math.hypot(_h.x, _h.z)) / 0.25, 0, 1);
    G.lost = near < 0.6 || (G.lost && !fresh && ((f.runK ?? 0) > 0.25 || near < 0.95));
    at = G.at += ((G.lost ? 0 : 1) - G.at) * soft(9);
    const by = clampN((0.92 - y) / 0.14, 0, 1) * clampN((K.front + 0.25 - _h.z) / 0.3, 0, 1);
    G.by += (by - G.by) * soft(by > G.by ? 14 : 4);
    _h.x += (Math.min(_h.x, Math.max(-K.x - 0.06, _h.x - 0.4)) - _h.x) * G.by;
    // (Held up, it lies on the hand: above the wrist, and clear of his head.)
    _h.y += 0.24 * (f.aloft ?? 0); _h.x -= 0.16 * (f.aloft ?? 0);
  }
  const lie = (f.lie ?? 0) * (1 - at), tip = -f.pivot.matrixWorld.elements[1], rolled = clampN((Math.abs(tip) - 0.5) / 0.35, 0, 1) * lie;
  out.set((-K.x - 0.08) * (1 - rolled) * (1 - 2 * lie * clampN(tip / 0.2, 0, 1)), K.y + (T.height * 0.1 - K.y) * rolled, K.z);
  if (at < 1 && K.pin) out.addScaledVector(pinShift(f, _s), 1 - lie);
  out.lerp(_h, at);
  out.applyMatrix4(f.pivot.matrixWorld);
  out.y += (0.15 - out.y) * lie;
  // (And in against him, where the body lies farther off than the side it was held at.)
  let b = Infinity, bx = 0, bz = 0;
  if (lie > 0.05) {
    const e = f.pivot.matrixWorld.elements;
    for (const { at: v } of f.floor) {
      if (e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13] > 0.5) continue;
      const x = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12] - out.x, z = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14] - out.z, d = Math.hypot(x, z);
      if (d < b) { b = d; bx = x; bz = z; }
    }
  }
  const k = b > 0.3 && b < 9 ? (1 - 0.24 / b) * lie : 0;
  G.x += (bx * k - G.x) * soft(13); G.z += (bz * k - G.z) * soft(13);
  out.x += G.x; out.z += G.z;
  return out;
}

// How a species moves, from its model: four legs, two, or none (and then whether it flies,
// floats, slithers or hops), and Flying types or levitating Pokémon in the air.
export function bodyStyle(id, fig) {
  const R = fig?.rig, T = fig?.template, P = PLAYERS[id];
  const types = P?.types ?? [];
  const flier = flies(id);
  if (FIX[id]?.body) return FIX[id].body;
  const wings = !!R?.bones?.some((e) => e.part === 'wing');
  // Winged Pokémon built on two real legs (Charizard, Dragonite) play on their feet like any
  // biped: hovering pitched them forward into a hunched, legs-tucked crouch.
  if (flier && R?.legs >= 2 && !R?.quad) return 'biped';
  // (No flying species has four legs to run on: what looks like it is the feet and the arms or the
  // four short legs of a dragon or an insect in the air. Latios galloped on his.)
  if (flier && (wings || R?.quad || !R?.legs)) return 'flyer';
  if (R?.quad) return 'quad';
  if (R?.legs >= 2) return 'biped';
  if (flier || types.includes('Ghost') || P?.ability === 'Levitate') return 'floater';
  if (T && T.depth > T.height * 1.6) return 'serpent';
  if (types.includes('Psychic') && T && T.height > T.width) return 'floater';
  return 'hopper';
}
