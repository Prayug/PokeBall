// Animation for the 3D figures: a small state machine that blends procedural poses on the
// auto-rigged skeleton from figure3d.js. Locomotion states (idle, pre-snap stance, run,
// sprint, block) cross-fade by weight; one-shot and contextual layers (carry, ball up by the
// ear, throw, catch, dive, tackled, juke, spin, truck, stunned, celebrate) blend over them.
// Everything is driven by what the simulation says the player is doing this frame.
import { bodyOf } from './body.js';
import { needOf } from './gait.js';

// Pose channels: rotation x/y/z for each animated bone, then root pitch, roll, lift (yards)
// and a yaw offset applied by the stage (spins).
const B = ['hips', 'chest', 'head', 'armL', 'armR', 'legL', 'legR'];
const N = B.length * 3 + 4;
const PITCH = B.length * 3, ROLL = PITCH + 1, LIFT = PITCH + 2, YAW = PITCH + 3;
const bi = Object.fromEntries(B.map((b, i) => [b, i * 3]));

const BASE = ['idle', 'stance', 'run', 'block'];
const FADE = 10; // cross-fade rate (1/s)
// The channels of the pose a real model's skeleton is bent into (model3d.poseLimbs). The football
// pose first (see Animator.football), then what the rest of a play asks of a body (lying on the
// turf, getting up, celebrating): per arm the swing (a, radians, back is positive), how far it is
// out from the side (s), the bend of the elbow (e) and of the forearm in the plane of the chest
// (f); per leg the hip (h) and the knee (k); legs apart (splay), the head down (nod) or turned
// (shake), shoulders and spine hanging (droop), a four-legged pounce, and the tail let down.
const FB = { crouch: 0, lean: 0, armsFwd: 0, down: 0, reach: 0, carry: 0, throwArm: 0, twist: 0 };
// kH and kK: hip and knee of the kicking leg; oL and oR: one leg alone out to the side.
export const POSE = { ...FB, aL: 0, aR: 0, sL: 0, sR: 0, eL: 0, eR: 0, fL: 0, fR: 0, cL: 0, cR: 0, hL: 0, hR: 0, kL: 0, kR: 0, kH: 0, kK: 0, oL: 0, oR: 0, splay: 0, nod: 0, shake: 0, droop: 0, pounce: 0, tail: 0 };
const QK = Object.keys(POSE);
// Both arms held out for a ball: the upper arms raised by `up` from hanging, each turned in by its share.
export const holdOut = (up, l, r) => { const s = 0.05 * (1 - Math.sin(Math.min(Math.PI, up))); return { reach: 0, armsFwd: 0, carry: 0, aL: -up, aR: -up, eL: 0.5, eR: 0.5, fL: -0.2, fR: -0.2, sL: s, sR: s, cL: l, cR: r }; };

// ---------- the moves of the game, in key poses ----------
// Each move the simulation times (a throw, a kick, a juke ...) is a handful of poses, each at its
// share of the move (0..1), and the body goes from one to the next; no pose means whatever he was
// doing underneath. Three versions of each: on two legs with arms, on four legs, and for a body that
// can only say it with all of itself. pitch, roll, yaw, lift (body heights) and stretch move the
// body as a whole; the rest are the channels above.
//
// The throw: ball by the ear, shoulders turned away and the front foot reaching out, then hips,
// shoulders and arm through in that order, let go high in front at 0.45 (where the simulation lets
// go), and the arm down across the body.
const HOLD = { aR: -0.22, sR: 0.42, eR: 1.62, fR: -0.35, aL: -0.42, sL: 0.05, eL: 1.35, fL: -0.85, twist: -0.32, lean: 0.06, splay: 0.12 };
const MOVES = {
  throw: {
    arms: [[0, HOLD],
      [0.18, { aR: 0.45, sR: 1.4, eR: 0.3, fR: 1.5, aL: -1.35, sL: 0.3, eL: 0.3, fL: 0, twist: -0.75, lean: -0.14, crouch: 0.32, hL: -0.55, kL: 0.4, hR: 0.2, kR: 0.4, nod: 0.02, pitch: -0.1 }],
      [0.34, { aR: -0.75, sR: 1.05, eR: 0.35, fR: 0.95, aL: -0.7, sL: 0.5, eL: 0.9, twist: 0.35, lean: 0.12, crouch: 0.3, hL: -0.5, kL: 0.12, hR: 0.35, kR: 0.3, pitch: 0 }],
      [0.47, { aR: -2.35, sR: 0.3, eR: 0.25, fR: 0.1, aL: -0.2, sL: 0.5, eL: 1.35, twist: 0.8, lean: 0.36, crouch: 0.26, hL: -0.4, kL: 0.12, hR: 0.45, kR: 0.35, pitch: 0.08 }],
      [0.68, { aR: -0.8, sR: -0.4, eR: 0.45, fR: 0, aL: 0.35, sL: 0.4, eL: 1.1, twist: 1.05, lean: 0.62, crouch: 0.42, hL: -0.35, kL: 0.4, hR: 0.42, kR: 0.8, nod: -0.25, pitch: 0.1 }], [1, null]],
    four: [[0, null], [0.2, { nod: -0.6, twist: -0.5, pitch: -0.2, pounce: -0.3, crouch: 0.25, roll: 0.06 }], [0.47, { nod: 0.4, twist: 0.45, pitch: 0.12, crouch: 0.15, lift: 0.03 }], [0.68, { nod: 0.6, twist: 0.3, pitch: 0.1, crouch: 0.4 }], [1, null]],
    none: [[0, null], [0.2, { pitch: -0.34, yaw: -0.4, stretch: -0.07, nod: -0.3 }], [0.47, { pitch: 0.34, yaw: 0.35, stretch: 0.09, lift: 0.07, nod: 0.25 }], [0.68, { pitch: 0.24, yaw: 0.2, stretch: -0.05 }], [1, null]],
  },
  // The kick: the plant and the backswing, through the ball at a third of the way, and high after it.
  kick: {
    arms: [[0, null], [0.2, { kH: 0.95, kK: 1.4, hL: -0.3, kL: 0.35, aL: -0.9, sL: 0.6, aR: 0.5, sR: 0.5, twist: -0.4, lean: 0.2, crouch: 0.22, pitch: 0.06 }],
      [0.333, { kH: -0.45, kK: 0.3, hL: 0.05, kL: 0.25, aL: -0.4, sL: 0.8, aR: -0.1, sR: 0.6, twist: 0.2, lean: 0.1, crouch: 0.12, pitch: -0.12 }],
      [0.52, { kH: -1.85, kK: 0.02, hL: 0.3, kL: 0.1, aL: -1.5, sL: 0.5, aR: 0.8, sR: 0.7, twist: 0.5, lean: 0.35, nod: -0.05, crouch: 0, pitch: -0.24, lift: 0.05 }],
      [0.72, { kH: -1.1, kK: 0.5, hL: 0.1, kL: 0.15, aL: -0.7, sL: 0.6, aR: 0.4, sR: 0.6, twist: 0.35, lean: 0.25, pitch: -0.08 }], [1, null]],
    four: [[0, null], [0.2, { kH: 0.7, kK: 1.1, pitch: -0.05, nod: -0.2, crouch: 0.3, roll: 0.08 }], [0.333, { kH: -0.5, kK: 0.2, pitch: -0.12, nod: 0.1, roll: 0.1 }], [0.52, { kH: -1.7, kK: 0, pitch: -0.3, nod: -0.3, pounce: -0.25, roll: 0.08, lift: 0.02 }], [1, null]],
    none: [[0, null], [0.2, { pitch: -0.42, stretch: -0.09, nod: -0.3 }], [0.333, { pitch: 0.32, stretch: 0.08, lift: 0.04, nod: 0.2 }], [0.52, { pitch: 0.5, stretch: 0.06, lift: 0.12 }], [0.8, { pitch: 0.1, stretch: -0.08 }], [1, null]],
    // (A long body comes round with its tail.)
    tail: [[0, null], [0.12, { crouch: 0.3, yaw: 0.35 }], [0.6, { yaw: -6.283, lift: 0.03 }], [0.601, { yaw: 0 }], [1, null]],
  },
  // The juke, to his right: a dip and a lean the wrong way, off the far foot planted wide, and gone.
  juke: {
    arms: [[0, null], [0.18, { roll: -0.28, crouch: 0.6, twist: 0.5, shake: 0.35, oL: 0.45, hL: -0.1, kL: 0.15, hR: -0.35, kR: 0.7, sL: 0.7, lean: 0.35 }],
      [0.42, { roll: 0.36, crouch: 0.55, twist: -0.4, shake: -0.35, oL: 0.62, hL: 0.05, kL: -0.3, hR: -1, kR: 1.4, sL: 1.1, eL: 0.4, lean: 0.4 }],
      [0.62, { roll: 0.46, crouch: 0.35, twist: -0.45, shake: -0.4, oL: 0.75, hL: 0.15, kL: 0, hR: -0.7, kR: 0.8, sL: 1.15, eL: 0.4, lean: 0.4 }],
      [0.85, { roll: 0.28, crouch: 0.25, twist: -0.2, oL: 0.35, hR: -0.4, kR: 0.4, sL: 0.6, lean: 0.3, lift: 0.03 }], [1, null]],
    four: [[0, null], [0.2, { roll: -0.2, yaw: 0.25, crouch: 0.6, twist: 0.4, nod: 0.2 }], [0.5, { roll: 0.34, yaw: -0.4, twist: -0.5, pounce: -0.35, oL: 0.45, crouch: 0.15, lift: 0.05 }], [0.8, { roll: 0.2, yaw: -0.2, crouch: 0.35 }], [1, null]],
    none: [[0, null], [0.2, { roll: -0.34, stretch: -0.12 }], [0.5, { roll: 0.55, stretch: 0.08, lift: 0.08, yaw: -0.3 }], [0.8, { roll: 0.25, stretch: -0.06 }], [1, null]],
  },
  // The truck: pads down and in under him, then up and through behind the forearm.
  truck: {
    arms: [[0, null], [0.3, { crouch: 1.05, lean: 1, nod: -0.4, twist: 0.5, aL: -0.55, sL: 0.5, eL: 1.35, fL: -0.8, pitch: 0.32, hR: -0.5, kR: 0.7, hL: 0.35, kL: 0.5 }], [0.62, { crouch: 0.65, lean: 0.8, nod: -0.4, twist: -0.55, aL: -1.45, sL: 0.25, eL: 0.8, fL: -0.3, pitch: 0.24, lift: 0.04, hL: -0.7, kL: 0.8, hR: 0.4, kR: 0.2 }], [1, null]],
    four: [[0, null], [0.3, { crouch: 0.75, nod: 0.9, pitch: 0.2 }], [0.62, { nod: -0.55, pitch: -0.18, crouch: 0.1, lift: 0.04 }], [1, null]],
    none: [[0, null], [0.3, { pitch: 0.2, stretch: -0.13, nod: 0.3 }], [0.62, { pitch: 0.55, stretch: 0.1, lift: 0.04 }], [1, null]],
  },
  // A hard stop: the front foot out ahead of him, the hips down behind it and the weight back, before he
  // stands or goes the other way. (With the left foot; see plant() for which.)
  plant: {
    arms: [[0, null], [0.35, { crouch: 0.8, lean: -0.3, pitch: -0.17, hL: -0.7, kL: 0.1, hR: 0.2, kR: 0.8, sL: 0.6, aL: 0.25, sR: 0.35, nod: 0.12 }], [0.7, { crouch: 0.55, lean: 0.12, pitch: -0.05, hL: -0.35, kL: 0.35, hR: 0, kR: 0.5, sL: 0.35, sR: 0.2 }], [1, null]],
    four: [[0, null], [0.35, { crouch: 0.6, pitch: -0.1, nod: -0.15, pounce: 0.35 }], [0.7, { crouch: 0.5, pitch: 0.04, nod: 0.1 }], [1, null]],
    none: [[0, null], [0.35, { pitch: -0.28, stretch: -0.08, nod: -0.1 }], [0.7, { pitch: 0.1, stretch: 0.04 }], [1, null]],
  },
  // A sharp cut to his right: the left foot down wide outside him, and the body over the new way.
  cut: {
    arms: [[0, null], [0.35, { roll: 0.24, crouch: 0.6, twist: -0.25, shake: -0.3, oL: 0.5, hL: -0.1, kL: 0, hR: -0.55, kR: 0.9, sL: 0.65, lean: 0.3 }], [0.7, { roll: 0.2, crouch: 0.35, twist: -0.15, shake: -0.15, oL: 0.3, hR: -0.4, kR: 0.5, sL: 0.4, lean: 0.4 }], [1, null]],
    four: [[0, null], [0.35, { roll: 0.2, yaw: -0.16, crouch: 0.5, twist: -0.3, oL: 0.35 }], [0.7, { roll: 0.14, crouch: 0.25 }], [1, null]],
    none: [[0, null], [0.35, { roll: 0.34, stretch: -0.08 }], [0.7, { roll: 0.18, stretch: 0.03 }], [1, null]],
  },
  // The spin: tucked in tight on one foot.
  spin: {
    arms: [[0, null], [0.25, { crouch: 0.55, aL: -0.45, sL: -0.05, eL: 1.35, fL: -0.9, lean: 0.25, nod: 0.12, hR: -0.35, kR: 0.8 }], [0.7, { crouch: 0.35, aL: -0.35, sL: 0.1, eL: 1.2, fL: -0.7, lean: 0.2, hR: -0.2, kR: 0.4, lift: 0.03 }], [1, null]],
    four: [[0, null], [0.3, { crouch: 0.5, pounce: -0.4, lift: 0.04 }], [0.7, { pounce: -0.25, lift: 0.05 }], [1, null]],
    none: [[0, null], [0.4, { stretch: 0.1, lift: 0.08 }], [1, null]],
  },
  // A hit that does not bring him down, here from his left: rocked over, an arm thrown out, a long step
  // to save himself, and on.
  stagger: {
    arms: [[0, null], [0.2, { roll: 0.34, crouch: 0.7, twist: -0.5, lean: 0.55, nod: 0.35, shake: -0.3, sL: 1.25, eL: 0.3, oR: 0.5, hR: -0.7, kR: 0.7, kL: 0.5 }],
      [0.55, { roll: 0.16, crouch: 0.75, twist: 0.25, lean: 0.8, nod: -0.25, sL: 0.9, eL: 0.4, oR: 0.2, hL: -0.7, kL: 0.8 }], [1, null]],
    four: [[0, null], [0.2, { roll: 0.26, yaw: -0.16, crouch: 0.8, nod: 0.5, shake: -0.45, oR: 0.4 }], [0.55, { roll: 0.1, yaw: 0.08, crouch: 0.5, nod: -0.25, shake: 0.1 }], [1, null]],
    none: [[0, null], [0.2, { roll: 0.42, yaw: -0.2, stretch: -0.12, nod: 0.3 }], [0.55, { roll: 0.14, stretch: 0.07 }], [1, null]],
  },
  // Getting off a block, round his man's left (the side he goes by is to his right). The rip: a shoulder
  // dropped and the arm brought up through him; the swim: over the top of him; the bull: straight through.
  rip: {
    arms: [[0, null], [0.3, { crouch: 0.95, twist: -0.65, roll: 0.24, lean: 0.75, aL: 0.5, sL: 0.15, eL: 1.3, aR: -0.6, sR: 0.3 }], [0.68, { crouch: 0.4, twist: 0.75, roll: 0.3, lean: 0.65, aL: -2.4, sL: 0.35, eL: 0.7, aR: 0.4, sR: 0.4 }], [1, null]],
    four: [[0, null], [0.3, { crouch: 0.8, nod: 0.65, roll: 0.2, yaw: -0.25 }], [0.68, { nod: -0.6, roll: 0.16, yaw: -0.35, pounce: -0.35, lift: 0.03 }], [1, null]],
    none: [[0, null], [0.3, { roll: 0.34, stretch: -0.12 }], [0.68, { roll: 0.4, yaw: -0.4, stretch: 0.09 }], [1, null]],
  },
  swim: {
    arms: [[0, null], [0.34, { crouch: 0.25, twist: -0.5, roll: 0.16, lean: 0.15, aL: -2.8, sL: 0.5, eL: 0.4, aR: -0.9, sR: 0.2, eR: 0.9, lift: 0.03 }], [0.72, { crouch: 0.5, twist: 0.7, roll: 0.26, lean: 0.75, aL: -0.6, sL: 0.1, eL: 0.5, aR: 0.35, sR: 0.5 }], [1, null]],
    four: [[0, null], [0.34, { nod: -0.5, pounce: -0.4, roll: 0.16, yaw: -0.2, lift: 0.04 }], [0.72, { nod: 0.35, crouch: 0.4, roll: 0.2, yaw: -0.4 }], [1, null]],
    none: [[0, null], [0.34, { stretch: 0.12, lift: 0.08, roll: 0.24 }], [0.72, { roll: 0.36, yaw: -0.45, stretch: -0.07 }], [1, null]],
  },
  bull: {
    arms: [[0, null], [0.3, { crouch: 1.1, lean: 0.4, aL: -0.7, eL: 1.5, aR: -0.7, eR: 1.5, nod: -0.2 }], [0.68, { crouch: 0.35, lean: 0.95, aL: -1.55, eL: 0.05, aR: -1.55, eR: 0.05, pitch: 0.14, nod: -0.35 }], [1, null]],
    four: [[0, null], [0.3, { crouch: 0.95, nod: 0.7 }], [0.68, { nod: -0.45, pitch: -0.14, pounce: -0.35, lift: 0.03 }], [1, null]],
    none: [[0, null], [0.3, { pitch: -0.18, stretch: -0.13 }], [0.68, { pitch: 0.45, stretch: 0.1 }], [1, null]],
  },
  // And the man who is beaten: he turns after him on his heels, grabbing at air.
  beaten: {
    arms: [[0, null], [0.45, { twist: 0.85, lean: 0.35, crouch: 0.45, roll: 0.2, shake: 0.4, aL: -1.35, sL: 0.25, aR: -0.9, sR: 0.9, eL: 0.2, eR: 0.2 }], [0.8, { twist: 0.6, lean: 0.75, crouch: 0.5, roll: 0.24, shake: 0.3, aL: -1.2, sL: 0.1, aR: -0.5, sR: 1.1 }], [1, null]],
    four: [[0, null], [0.45, { shake: 0.6, yaw: -0.3, roll: 0.16, pounce: -0.25, crouch: 0.3 }], [0.8, { shake: 0.4, yaw: -0.2, crouch: 0.55 }], [1, null]],
    none: [[0, null], [0.45, { yaw: -0.4, roll: 0.3, stretch: -0.08 }], [1, null]],
  },
  // The spike: the ball up over his shoulder on his toes, and down into the turf with all of him.
  spike: {
    arms: [[0, null], [0.34, { aR: -2.75, sR: 0.35, eR: 0.45, fR: 0, aL: -0.6, sL: 0.6, eL: 0.7, twist: -0.45, lean: -0.16, crouch: 0, nod: -0.12, pitch: -0.08, lift: 0.05 }],
      [0.52, { aR: -0.75, sR: 0.05, eR: 0.05, fR: 0, aL: 0.3, sL: 0.6, eL: 0.9, twist: 0.5, lean: 0.8, crouch: 0.55, nod: 0.15, pitch: 0.1, lift: 0 }],
      [0.72, { aR: -0.1, sR: 0.2, eR: 0.15, fR: 0, aL: 0.3, sL: 0.6, eL: 0.9, twist: 0.45, lean: 0.6, crouch: 0.45, nod: 0, pitch: 0.06 }], [1, null]],
    four: [[0, null], [0.34, { nod: -0.6, pounce: -0.5, pitch: -0.12 }], [0.52, { nod: 0.6, pounce: 0, pitch: 0.14, crouch: 0.45 }], [0.72, { nod: 0.4, pitch: 0.08, crouch: 0.35 }], [1, null]],
    none: [[0, null], [0.34, { pitch: -0.32, stretch: 0.1, lift: 0.09, nod: -0.25 }], [0.52, { pitch: 0.4, stretch: -0.1, nod: 0.25 }], [0.72, { pitch: 0.2, stretch: -0.06 }], [1, null]],
  },
  // The snap, back between his legs and straight into the block.
  snap: { arms: [[0, { down: 1, lean: 0.7, crouch: 0.9 }], [0.45, { aR: 1.5, down: 0, lean: 0.95, crouch: 0.95, nod: 0.15 }], [1, null]], four: [[0, null], [0.4, { nod: 0.7, crouch: 0.4 }], [1, null]], none: [[0, null], [0.4, { pitch: 0.2 }], [1, null]] },
};
// The same move to the other side.
const SWAP = { L: 'R', R: 'L' }, TURNS = new Set(['roll', 'yaw', 'twist', 'shake']);
const mirror = (K) => K.map(([u, P]) => [u, P && Object.fromEntries(Object.entries(P).map(([k, v]) => (TURNS.has(k) ? [k, -v] : /^[a-zA-Z][LR]$/.test(k) ? [k[0] + SWAP[k[1]], v] : [k, v])))]);
// The moves that have a side, both ways round.
const [JUKES, STAGGER, RIP, SWIM, BEATEN, PLANT, CUT] = ['juke', 'stagger', 'rip', 'swim', 'beaten', 'plant', 'cut'].map((m) => Object.fromEntries(Object.entries(MOVES[m]).map(([k, K]) => [k, { 1: K, '-1': mirror(K) }])));
const SHEDS = { rip: RIP, swim: SWIM, bull: Object.fromEntries(Object.entries(MOVES.bull).map(([k, K]) => [k, { 1: K, '-1': K }])), beaten: BEATEN };
// The exchange: the passer holds it out to his side, the back opens his arms for it.
const GIVE = { aR: -0.8, eR: 0.35, sR: 0.05, fR: -0.1, aL: -0.45, eL: 1.1, sL: 0.15, lean: 0.42, crouch: 0.4 }, TAKE = { aR: 0.1, eR: 1.3, sR: 0.3, fR: -0.7, aL: -0.7, eL: 1.35, sL: 0.5, fL: -1.0, lean: 0.35, crouch: 0.3 };
// The tilt of a body lying flat, before the turf and its own shape have their say.
const FLAT = 1.5;

function pose() { return new Float32Array(N); }

// The whole-body gesture (if any) a standing Pokémon is in the middle of at time t: one every
// two and a half to four seconds, each its own length, skipping about one in six; which ones
// depend on how the body moves. u runs 0..1 through the gesture.
const GESTURES = {
  biped: ['look', 'look', 'stretch', 'bounce', 'nod', 'rock'],
  quad: ['look', 'look', 'shake', 'bounce', 'nod'],
  hopper: ['hop', 'hop', 'look', 'wiggle', 'stretch'],
  serpent: ['look', 'wiggle', 'stretch', 'nod'],
  flyer: ['bob', 'look', 'wiggle', 'spin'],
  floater: ['bob', 'look', 'wiggle', 'spin'],
};
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export function idleGesture(t, seed, style = 'biped') {
  const period = 2.5 + hash(seed * 13 + 1) * 1.5, s = t + seed * 23, k = Math.floor(s / period);
  if (hash(k + seed * 7 + 0.5) < 0.16) return null;
  const list = GESTURES[style] ?? GESTURES.biped, kind = list[Math.floor(hash(k * 3.1 + seed + 2) * list.length)];
  const len = kind === 'spin' ? 1.6 : kind === 'look' ? 1.9 : kind === 'shake' ? 0.9 : kind === 'hop' ? 0.9 : 1.3;
  const u = (s - k * period) / len;
  return u > 1 ? null : { kind, u, side: hash(k * 9.1 + seed) < 0.5 ? 1 : -1 };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (u) => u * u * (3 - 2 * u);
const mix = (a, b, k) => a + (b - a) * k;
// A string of hops, each T seconds: how high (0..1) at time t. A thrown body slows as it rises.
const hops = (t, T) => { const v = (t / T) % 1; return 4 * v * (1 - v); };

export class Animator {
  constructor(fig, seed = Math.random()) {
    this.fig = fig;
    this.w = { idle: 1, stance: 0, run: 0, block: 0 };
    this.layers = Object.fromEntries(BASE.map((k) => [k, pose()]));
    this.out = pose();
    this.tmp = pose();
    this.ov = {}; // overlay weights
    this.seed = seed;
    this.gait = seed * 10;
    this.t = seed * 30;
    this.fallK = 0;
    this.diveK = 0; this.leapK = 0;
    this.fallX = 0; this.fallZ = 1;
    // Football pose for real models (see model3d.poseLimbs), eased toward each frame's target,
    // and the whole pose of this frame, with everything else a body does on top of it.
    this.fb = { ...FB };
    this.q = { ...POSE };
    // Going down: how far over the body is (radians) and which way its head goes (its own frame).
    this.tilt = 0; this.over = 1;
    // Moods (after the whistle): the weight and the clock of each, so one fades into the next,
    // and what they do to the body as a whole.
    this.em = {};
    this.E = { lift: 0, pitch: 0, roll: 0, yaw: 0, stretch: 0, squash: 0 };
    // Moves under way (see MOVES), and how much of the stride they take over.
    this.mv = {}; this.hold = 0;
    // Weight: 0 for a body of 25 kg or less up to 1 at 500 (massK), and how far below 25 (lightK).
    // The whole body leans on two damped springs, slow and loose for a heavy one, so it rocks
    // into a start, a stop and a cut instead of taking the angle at once.
    this.massK = 0; this.lightK = 0;
    this.leanP = { x: 0, v: 0 }; this.leanR = { x: 0, v: 0 };
    this.amp = 0; this.duty = 0.5; this.reach = 0; this.give = 0; this.ahead = 1; this.aside = 0; this.shuffle = 0; this.hoverW = 0; this.vf = 0; this.af = 0;
    this.lastSpeed = 0;
    this.accel = 0;
    // How much of a bound his run is (short legs at speed), how far up on his toes a high ball has him,
    // the angle of his flight, and the hands at a ball that is coming in.
    this.bound = 0; this.high = 0; this.brake = 0; this.fly = { pitch: 0, roll: 0 }; this.hands = { up: 2.2, y: 0.3, turn: 0 };
    this.sprK = 0; // eased 0..1 while sprinting
    this.moving = false;
    // How this body moves (set by the stage from the model; see Stage.styleOf):
    //   biped      strides on two legs, arms swinging
    //   quad       four legs in a diagonal gait that turns into a bounding gallop at a sprint
    //   flyer      hovers, wings beating, pitched into the direction of flight and banking
    //   floater    levitates with a slow bob, leaning a little into its drift (no legs)
    //   serpent    keeps low and slithers, the body yawing in an S as it goes (no legs)
    //   hopper     bounds, one hop a step, squashing as it lands (no legs to stride with)
    this.style = 'biped';
  }

  setFigure(fig) {
    this.fig = fig;
    const id = fig?.template?.id, kg = id ? bodyOf(id).kg ?? 60 : 60;
    this.massK = clamp(Math.log(kg / 25) / Math.log(20), 0, 1); this.lightK = clamp(Math.log(25 / Math.max(0.5, kg)) / Math.log(10), 0, 1);
  }

  // s: the player's situation this frame (see Stage.situation()).
  update(dt, s) {
    this.t += dt;
    const t = this.t;
    const H = s.height;
    this.stance = s.mode === 'pre' && s.set ? s.stance : null;
    this.cad = s.cad ?? 0; this.side = s.side; this.lookSide = s.lookSide ?? 1;
    const sf = s.top > 0 ? clamp(s.speed / s.top, 0, 1.2) : 0;
    this.sprK += ((s.sprint ? 1 : 0) - this.sprK) * (1 - Math.exp(-dt * 6));
    const spr = this.sprK;
    this.H = H; this.sf = sf; this.dt = dt; this.speed = s.speed; this.turn = s.turn; this.still = !!s.still;
    // ----- locomotion targets -----
    // Start running above 0.9 yd/s, stop below 0.5, so a player easing around 0.7 does not
    // flicker between the run and the stand.
    const moving = this.moving = s.speed > (this.moving ? 0.5 : 0.9);
    const target = { idle: 0, stance: 0, run: 0, block: 0 };
    if (s.engaged) target.block = 1;
    else if (moving) target.run = 1;
    else if (s.mode === 'pre' && s.set) target.stance = 1;
    else target.idle = 1;
    let sum = 0;
    for (const k of BASE) { this.w[k] += (target[k] - this.w[k]) * (1 - Math.exp(-dt * FADE)); sum += this.w[k]; }
    // Stride: one full cycle every two steps, a step about half the body height (longer in a
    // sprint, so the legs reach out instead of only spinning faster).
    const stride = Math.max(0.45, H * (0.55 + 0.15 * spr));
    let rate = (moving ? s.speed / stride : s.engaged ? 3.2 : 0) * Math.PI * 0.5;
    // A real model's legs cycle at the rate their length needs to keep up with the ground:
    // a planted foot sweeps back about leg length x swing angle per half stride, so short legs
    // step quickly and long ones stride out (the swing angle is the one model3d.driveLimbs
    // uses). Tied to the height of the hips, not the body: a tall body on stubby legs
    // (Snorlax, Tyranitar) scurries, it does not glide.
    // (legSweep: yards a foot travels per radian of swing, measured on the model; model3d
    // stride() sweeps the planted foot back at about 0.71 x amplitude x rate.)
    // A heavy body takes longer, slower strides and a light one short quick ones; and from a jog
    // up there is a moment in every stride with both feet off the turf, so a foot is planted for
    // less of it (duty: the share of the whole cycle) and the legs need not hurry so.
    // (gait.js: the wider the reach, the slower the legs may go round. A body steps at the pace its
    // size and weight like and swings its legs as wide as that takes; only legs too short for it
    // have to hurry.)
    const leg = this.fig?.feet ? this.fig.legSweep : 0, heavy = this.massK, light = this.lightK;
    // Which way he is going, from where he faces: backing up or sidestepping, the legs step that way.
    const way = 1 - Math.exp(-dt * 12), sp = Math.max(0.6, s.speed);
    this.ahead += (clamp(s.vf === undefined ? (s.backpedal ? -1 : 1) : s.vf / sp, -1, 1) - this.ahead) * way;
    this.aside += (clamp((s.vs ?? 0) / sp, -1, 1) - this.aside) * way;
    // (Locked up with a man, the feet never stop: short choppy steps, for the ground under him.)
    const ampWant = moving && !s.engaged ? (0.4 + 0.6 * Math.min(1, sf) + 0.35 * spr) * (1 + 0.16 * heavy - 0.1 * light) : s.engaged ? 0.5 : 0;
    // Turning on the spot takes steps too. (Not on the line, where he is set.)
    const spin = !moving && !s.engaged && !this.stance ? clamp((Math.abs(s.turn ?? 0) - 0.4) / 1.2, 0, 1) : 0;
    this.shuffle += (spin - this.shuffle) * (1 - Math.exp(-dt * 8));
    this.amp += (Math.max(ampWant, this.shuffle * 0.34) - this.amp) * (1 - Math.exp(-dt * 7));
    const fore = clamp(this.ahead, 0, 1);
    this.duty = 0.5 - (clamp((sf - 0.3) / 0.4, 0, 1) * (0.15 - 0.035 * heavy) + spr * (0.07 - 0.03 * heavy)) * (0.3 + 0.7 * fore);
    let reach = s.engaged ? 0.27 : 0.3 * this.shuffle;
    if (s.engaged) rate = Math.max(moving ? rate : 0, (11 - 4.5 * heavy) * (1 + 0.25 * (s.jam ?? 0)));
    else if (moving && leg > 0.05) {
      const like = (7.5 + 8.5 * Math.min(1, sf) + 3 * spr) * (1 + 0.25 * light - 0.22 * heavy) * clamp((1.7 / H) ** 0.35, 0.8, 1.25), wide = Math.sin((0.68 + 0.14 * spr) * (0.75 + 0.25 * fore) * (this.fig.stiff ? 0.7 : 1));
      let need = needOf(s.speed, leg, this.duty);
      // Legs too short for his speed at the pace he likes: he bounds. The feet are down for less of each
      // stride and the body is in the air for more of it. (They only went round faster, at nine and a
      // half steps a second, and slid all the same: two tons of rock like a toy wound up.)
      const short = clamp(need / (wide * like * 1.12), 1, 3.4);
      if (short > 1) { this.duty = Math.max(0.15, this.duty / short); need = needOf(s.speed, leg, this.duty); }
      this.bound += ((short > 1 ? clamp((short - 1) / 0.6, 0, 1) : 0) - this.bound) * (1 - Math.exp(-dt * 8));
      reach = Math.asin(clamp(need / like, 0.12, wide));
      rate = Math.min(30, need / Math.sin(Math.max(0.12, this.reach)));
    }
    // (Off the turf there is nothing to step on: the legs trail, model3d.driveLimbs.)
    reach *= 1 - this.hoverW;
    this.reach += (reach - this.reach) * (1 - Math.exp(-dt * 9));
    this.give = 1 + 0.25 * heavy - 0.1 * light;
    if (!moving && this.shuffle > 0.05) rate = Math.max(rate, 10 - 4 * heavy);
    this.round = !moving && rate > 1 ? clamp(((s.turn ?? 0) * this.duty * Math.PI * 2) / rate, -1.1, 1.1) * Math.min(1, this.shuffle * 1.5) : 0;
    this.gaitRate = rate;
    this.gait += dt * rate;
    const ph = this.gait;

    // ----- base layers -----
    const L = this.layers;
    // idle: breathing and a look around
    let p = L.idle; p.fill(0);
    p[bi.chest] = Math.sin(t * 1.9) * 0.035; p[bi.head + 1] = Math.sin(t * 0.6) * 0.18; p[bi.head] = Math.sin(t * 1.9 + 0.5) * 0.03;
    p[bi.armL + 2] = 0.06 + Math.sin(t * 1.9) * 0.03; p[bi.armR + 2] = -0.06 - Math.sin(t * 1.9) * 0.03;
    // (Up off the turf and down again: a second or so of settling, never a jump.)
    const air = this.hoverW += ((s.hover ? 1 : 0) - this.hoverW) * (1 - Math.exp(-dt * 5));
    if (s.hover) { p[bi.armL + 2] -= 0.4 * Math.sin(t * 7); p[bi.armR + 2] += 0.4 * Math.sin(t * 7); }
    // stance: down in a three-point stance on the line, set elsewhere
    p = L.stance; p.fill(0);
    const st = s.stance;
    const lean = st === 'line' ? 0.5 : st === 'qbUnder' ? 0.3 : st === 'qb' ? 0.05 : st === 'back' ? 0.24 : 0.2;
    p[PITCH] = lean;
    p[bi.legL] = -lean * 0.8; p[bi.legR] = -lean * 0.8;
    p[bi.legL + 2] = 0.12; p[bi.legR + 2] = -0.12;
    p[bi.head] = -lean * 0.7;
    if (st === 'line') { p[bi.armR] = -1.1; p[bi.armL] = -0.6; p[bi.armL + 2] = 0.2; }
    else if (st === 'qb' || st === 'qbUnder') { p[bi.armL] = st === 'qbUnder' ? -1.0 : -0.55; p[bi.armR] = st === 'qbUnder' ? -1.0 : -0.55; }
    else { p[bi.armL] = -0.35; p[bi.armR] = -0.35; p[bi.armL + 2] = 0.15; p[bi.armR + 2] = -0.15; }
    p[bi.chest] = Math.sin(t * 2.4) * 0.02;
    // run / sprint
    p = L.run; p.fill(0);
    const A = 0.3 + 0.5 * Math.min(1, sf) + 0.3 * spr;
    const sn = Math.sin(ph), cs = Math.cos(ph);
    p[bi.legL] = -A * sn; p[bi.legR] = A * sn;
    // Sprinting: arms pump hard, elbows driving back.
    p[bi.armL] = A * (0.85 + 0.4 * spr) * sn; p[bi.armR] = -A * (0.85 + 0.4 * spr) * sn;
    p[bi.armL + 2] = 0.12; p[bi.armR + 2] = -0.12;
    p[bi.chest + 1] = 0.14 * sn * Math.min(1, sf);
    p[bi.head + 1] = -0.08 * sn;
    const runLean = 0.08 + 0.24 * Math.min(1, sf) + 0.2 * spr + (s.backpedal ? -0.32 : 0);
    p[PITCH] = runLean;
    p[bi.legL] -= runLean * 0.6; p[bi.legR] -= runLean * 0.6;
    p[bi.head] = -runLean * 0.6;
    // The bob. A model with feet is set on its lowest foot (model3d.groundFeet), so its body
    // rises and falls with its legs by itself; it only leaves the turf in a sprint, between
    // strides, when both legs are spread. A figure without feet bobs on the old guess. (A run of the
    // model's own, fig.limbW 0, has its leaps in it.)
    p[LIFT] = this.fig?.feet ? this.flight(ph) * H * ((0.03 + 0.02 * light + 0.02 * spr) * (1 - 0.35 * heavy) + 0.03 * this.bound) * (this.fig.limbW ?? 1) : Math.abs(cs) * H * (0.025 + 0.035 * Math.min(1, sf) + 0.03 * spr);
    // Short-legged Pokémon waddle.
    p[ROLL] = sn * (s.shortLegs ? 0.1 : 0.035) * Math.min(1, sf + 0.3);
    // block: leaning in, arms locked out, feet churning
    p = L.block; p.fill(0);
    const push = Math.sin(t * 9 + this.gait) * 0.12;
    p[PITCH] = 0.38 + push * 0.4;
    p[bi.armL] = -1.35 + push; p[bi.armR] = -1.35 - push;
    p[bi.armL + 2] = -0.15; p[bi.armR + 2] = 0.15;
    p[bi.legL] = -0.3 - 0.22 * sn; p[bi.legR] = -0.3 + 0.22 * sn;
    p[bi.head] = -0.2;
    p[ROLL] = (s.pushSide ?? 0) * 0.12;
    // Getting off a block: a rip swings the near arm up through the blocker's armpit, a swim
    // clubs and reaches the far arm over his shoulder, a bull rush drops the hips and drives
    // both hands through his chest. The blocker being beaten is turned and pushed back.
    if (s.shed && s.shedMove) {
      const u = Math.sin(clamp(s.shedU ?? 0, 0, 1) * Math.PI);
      if (!s.shedder) { p[PITCH] -= 0.25 * u; p[bi.chest + 1] += 0.35 * u * (s.pushSide || 1); }
      else if (s.shedMove === 'rip') { p[bi.armR] = -1.35 - 1.3 * u; p[bi.chest + 1] += 0.45 * u; p[PITCH] += 0.1 * u; }
      else if (s.shedMove === 'swim') { p[bi.armL] = -1.35 - 1.7 * u; p[bi.armL + 2] -= 0.4 * u; p[bi.chest + 1] -= 0.4 * u; }
      else { p[PITCH] += 0.22 * u; p[bi.armL] = -1.55; p[bi.armR] = -1.55; p[bi.legL] -= 0.2 * u; p[bi.legR] -= 0.2 * u; }
    }

    this.hoverK = s.hover ? 1 : 0;
    const o = this.out; o.fill(0);
    for (const k of BASE) { const wk = this.w[k] / (sum || 1); if (wk < 1e-3) continue; const q = L[k]; for (let i = 0; i < N; i++) o[i] += q[i] * wk; }

    // Leaning into turns, starts and stops.
    this.weigh(dt, s, sf);
    if (!this.fig?.model) o[ROLL] += clamp(-(s.turn ?? 0) * s.speed * 0.035, -0.4, 0.4);
    if (air > 0.01) { o[LIFT] += (H * 0.18 + Math.sin(t * 3 + this.gait) * H * 0.03) * air; o[bi.legL] += 0.25 * air; o[bi.legR] += 0.25 * air; o[bi.armL + 2] -= 0.35 * Math.sin(t * (moving ? 12 : 7)) * air; o[bi.armR + 2] += 0.35 * Math.sin(t * (moving ? 12 : 7)) * air; }
    // Fliers pitch into their flight and bank harder; floaters drift on a slow bob.
    if (this.style === 'flyer') { o[PITCH] += 0.28 * Math.min(1, sf) * this.w.run * air; o[ROLL] += clamp(-(s.turn ?? 0) * s.speed * 0.03, -0.3, 0.3) * air; }
    if (this.style === 'floater') { this.float = (this.float ?? 1) + ((s.fall > 0.3 ? 0 : 1) - (this.float ?? 1)) * (1 - Math.exp(-dt * 5)); o[LIFT] += (H * 0.1 + Math.sin(t * 2.1 + this.gait * 0.2) * H * 0.04) * this.float; }

    // ----- overlays -----
    const blendIn = (name, want, rate = 12) => {
      const cur = this.ov[name] ?? 0;
      const v = cur + (want - cur) * (1 - Math.exp(-dt * rate));
      this.ov[name] = v;
      return v;
    };
    const set = (w, ch, v) => { if (w > 1e-3) o[ch] += (v - o[ch]) * w; };
    // Carrying the ball: tucked under the right arm.
    let w = blendIn('carry', s.carrier && !s.qbHold ? 1 : 0);
    set(w, bi.armR, -0.75); set(w, bi.armR + 2, 0.55); set(w, bi.armR + 1, -0.3);
    // Quarterback in the pocket: ball up by the ear.
    w = blendIn('qb', s.qbHold ? 1 : 0);
    set(w, bi.armR, 0.25); set(w, bi.armR + 2, 1.15); set(w, bi.armL, -0.7); set(w, bi.chest + 1, -0.25);
    // Throw: whip from cocked to released, the chest turning through.
    if (s.throwU != null && s.throwU < 1) {
      const u = s.throwU, k = u < 0.45 ? ease(u / 0.45) : 1;
      const f = u < 0.45 ? 0 : (u - 0.45) / 0.55;
      const wt = Math.sin(Math.min(1, u * 6) * Math.PI / 2) * (1 - Math.max(0, f - 0.5) * 2);
      set(wt, bi.armR, 0.6 - k * 2.5 + f * 1.3); set(wt, bi.armR + 2, 1.0 - k * 0.6); set(wt, bi.chest + 1, -0.45 + k * 0.9 - f * 0.3);
      set(wt, PITCH, k * 0.18); set(wt, bi.armL, -0.5 + k * 0.4);
    }
    // Reaching for the ball (catch), then securing it.
    w = blendIn('reach', s.reach ?? 0, 16);
    set(w, bi.armL, -2.5); set(w, bi.armR, -2.5); set(w, bi.armL + 2, 0.25); set(w, bi.armR + 2, -0.25); set(w, bi.head, 0.3);
    // (By and by: he dropped by a sixth of his height as the ball came down past his eyes.)
    this.high += ((s.reachHigh ?? 0) - this.high) * (1 - Math.exp(-dt * 9));
    o[LIFT] += w * this.high;
    // Kicking: the plant, then the kicking leg swings up through the ball and follows through.
    if (s.kickU != null && !this.fig?.model) {
      const u = s.kickU, back = u < 0.3 ? u / 0.3 : 0, thru = u >= 0.3 ? Math.sin(Math.min(1, (u - 0.3) / 0.5) * Math.PI * 0.5) * (1 - Math.max(0, u - 0.8) * 3) : 0;
      o[bi.legR] += 0.9 * back - 2.1 * thru; o[bi.armL] -= 1.0 * thru; o[bi.armR] += 0.6 * thru; o[PITCH] -= 0.15 * thru;
    }
    if (s.jumpZ) { o[LIFT] += s.jumpZ; const k = Math.min(1, s.jumpZ * 3); o[bi.legL] += 0.5 * k; o[bi.legR] += 0.25 * k; }
    // The jolt of a hit, through the whole body (the bones get theirs in football()).
    if (s.hit) { o[PITCH] += (s.brace ? 0.12 : -0.22) * s.hit; o[ROLL] += Math.sin(t * 40) * 0.04 * s.hit; }
    // Juke and truck
    if (s.juke && !this.fig?.model) { o[ROLL] += s.juke * 0.4; o[LIFT] += Math.abs(s.juke) * H * 0.06; }
    if (s.truck && !this.fig?.model) { set(s.truck, PITCH, 0.55); set(s.truck, bi.armR, -1.5); set(s.truck, bi.armR + 2, 0.1); set(s.truck, bi.head, -0.3); }
    // Stunned: wobbling.
    if (s.stun) { o[ROLL] += Math.sin(t * 15) * 0.14 * s.stun; o[bi.head + 2] += Math.sin(t * 11) * 0.2 * s.stun; }
    // Diving tackle: laid out, arms out front.
    this.diveK = s.dive ?? 0;
    if (s.dive && this.fig?.model) o[LIFT] += Math.sin(Math.min(1, s.dive) * Math.PI) * H * 0.16;
    else if (s.dive) {
      const k = s.dive;
      set(k, PITCH, 1.32); set(k, bi.armL, -2.7); set(k, bi.armR, -2.7); set(k, bi.legL, 0.45); set(k, bi.legR, 0.35); set(k, bi.head, -0.9);
      o[LIFT] += Math.sin(Math.min(1, k) * Math.PI) * H * 0.18;
    }
    // Going down (tackled, sacked, whiffed): falls the way it was hit, arms out. A fall the
    // simulation times (s.fallSim) is followed as it is; a stumble is eased into and out of.
    const fallWant = s.fall ?? 0;
    // (Up again, there is no more of the fall left than he still had to get up from: eased out of
    // from the top, he tipped over once more as he came to his feet.)
    if (s.rise == null && this.left != null) this.fallK = Math.min(this.fallK, this.left);
    this.left = null;
    // (Never quicker than a body falls: the tackler's clock is behind the whistle, and he was flat from
    // one frame to the next when it went.)
    this.fallK += Math.min((fallWant - this.fallK) * (1 - Math.exp(-dt * (s.fallSim ? 60 : fallWant > this.fallK ? 9 : 4))), s.fallSim && s.rise == null ? dt * 5.5 : 1);
    if (s.fallDir) {
      // (A long body rolls onto a side instead of standing on its nose: the side it is pushed to.)
      // (Once, as it begins: chosen anew on the way, he flipped over from one frame to the next.)
      if (this.sided && this.fallK < 0.01 && this.leapK < 0.02) this.sided = this.fallK < 0.001 && fallWant > 0;
      if (!this.sided) { this.over = Math.abs(s.fallDir[0]) > 0.12 ? Math.sign(s.fallDir[0]) : this.seed < 0.5 ? 1 : -1; this.sided = fallWant > 0; }
      this.fallX = s.fallDir[0]; this.fallZ = s.fallDir[1];
    }
    if (this.fallK > 1e-3 && !this.fig?.model) {
      const k = ease(clamp(this.fallK, 0, 1));
      // fallDir is local: [x, z]; pitching about x tips toward +z, rolling about z tips toward -x.
      set(k, PITCH, 1.42 * this.fallZ); set(k, ROLL, -1.42 * this.fallX);
      set(k, bi.armL + 2, -1.1); set(k, bi.armR + 2, 1.1); set(k, bi.armL, -0.4); set(k, bi.armR, -0.4);
      set(k, bi.legL, 0.2); set(k, bi.legR, -0.15); set(k, LIFT, 0);
    }
    // Celebrating: jumping with both arms up (a real model has moods for this, see feel()).
    if (s.celebrate && !this.fig?.model) {
      const k = s.celebrate;
      set(k, bi.armL + 2, -2.3 + Math.sin(t * 12) * 0.25); set(k, bi.armR + 2, 2.3 - Math.sin(t * 12) * 0.25);
      set(k, bi.armL, 0); set(k, bi.armR, 0); set(k, PITCH, -0.1);
      o[LIFT] += k * Math.abs(Math.sin(t * 6.5 + this.gait)) * H * 0.35;
    }
    if (s.spin != null) o[YAW] = s.spin;

    this.football(dt, s, t);
    if (this.fig?.model) this.body(dt, s, t);
    this.apply(o);
    return o;
  }

  // How far through a moment with every foot off the turf the stride is, as a height (0..1, up
  // and down again): each leg is planted for `duty` of its cycle from the same point of it
  // (model3d.stride), the two sides half a cycle apart, a gallop's pairs closer together.
  flight(ph) {
    const D = this.duty * 2;
    if (D > 0.97) return 0;
    const gal = this.style === 'quad' ? this.sprK : 0, legs = gal > 0.05 ? [0, 1 - 0.8 * gal, 1, 1 + 0.8 * gal] : [0, 1];
    let since = 2, left = 2;
    for (const k of legs) {
      const u = (((ph - Math.PI / 2) / Math.PI + k) % 2 + 2) % 2;
      if (u < D) return 0;
      since = Math.min(since, u - D); left = Math.min(left, 2 - u);
    }
    return Math.sin((Math.PI * since) / (since + left)) * clamp((since + left) / 0.16, 0, 1);
  }

  // The body's own weight. It leans into a start and sits back into a stop, and leans into a cut
  // with its feet planted outside it, each angle on a damped spring: a small body snaps to it, a
  // heavy one takes longer to get there and rocks past it a little.
  weigh(dt, s, sf) {
    const vf = s.vf ?? s.speed * (s.backpedal ? -1 : 1);
    // How hard he speeds up or slows down, by the clock of the play and at each of its steps over the last two.
    // (From picture to picture, on a screen faster than the sixty steps a second the play goes in, he braked
    // twice as hard in one and not at all in the next: there no hard stop was ever drawn.) Where there is no
    // such clock, or it stands still, from picture to picture all the same.
    const B = this.pace ??= { a: 0, old: 0, t1: null, f1: 0, v1: 0, t2: null, f2: 0, v2: 0 }, t = s.time;
    B.old += dt;
    if (t != null && t !== B.t1) {
      if (t < B.t1) B.t1 = B.t2 = null;
      const one = B.t2 == null || t - B.t1 >= 0.03, d = B.t1 == null ? 0 : t - (one ? B.t1 : B.t2);
      const slow = d > 0 ? (s.speed - (one ? B.v1 : B.v2)) / d : 0; B.a = d > 0 ? clamp((vf - (one ? B.f1 : B.f2)) / d, -40, 40) : 0;
      // (How long he has been standing on the brakes: a knock of one step is not a stop, nor is a man who faces
      // about on the run, the ground still going by as fast.)
      this.brake = B.a < -13 && slow < -9 ? this.brake + t - B.t1 : B.a < -4 ? this.brake : 0;
      B.t2 = B.t1; B.f2 = B.f1; B.v2 = B.v1; B.t1 = t; B.f1 = vf; B.v1 = s.speed; B.old = 0;
    }
    if (t == null || B.old > 0.25) { B.a = clamp((vf - this.vf) / Math.max(dt, 1e-3), -40, 40); this.brake = 0; }
    const raw = B.a;
    this.af += (raw - this.af) * (1 - Math.exp(-dt * 10)); this.vf = vf;
    const off = this.tilt > 0.3 || this.diveK > 0.1 || s.engaged ? 0 : 1, H = this.massK;
    const P = clamp(this.af * (this.af > 0 ? 0.021 : 0.026), -0.3, 0.27) * off;
    const R = clamp(-(s.turn ?? 0) * s.speed * 0.021, -1, 1) * (0.36 - 0.1 * H) * off;
    const w = 15 - 7.5 * H, z = 0.85 - 0.3 * H, n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
    for (const [S, want] of [[this.leanP, P], [this.leanR, R]]) for (let i = 0; i < n; i++) { S.v += (w * w * (want - S.x) - 2 * z * w * S.v) * h; S.x += S.v * h; }
    // Hips down to push off, to stop and through the cut, and at each heavy landing.
    this.sink = Math.min(0.5, Math.abs(this.leanR.x) * 0.9 + Math.max(0, -this.leanP.x) * 1.3 + Math.max(0, this.leanP.x) * 0.5);
    this.stomp = H * Math.cos(this.gait) ** 2 * this.w.run * Math.min(1, sf + 0.25);
  }

  // The football pose a real model's skeleton is bent into this frame: stance by position
  // before the snap, the lean of a runner (more while accelerating), a blocker's crouch with
  // arms locked out (leaning back when he is losing), the ball tucked or cocked by the ear,
  // the throw, reaching for the ball, laying out and celebrating.
  football(dt, s, t) {
    const sp = s.speed;
    this.accel += ((sp - this.lastSpeed) / Math.max(dt, 1e-3) - this.accel) * (1 - Math.exp(-dt * 8));
    this.lastSpeed = sp;
    const sf = s.top > 0 ? clamp(sp / s.top, 0, 1.2) : 0;
    const T = { crouch: 0, lean: 0, armsFwd: 0, down: 0, reach: 0, carry: 0, throwArm: 0, twist: 0 };
    if (s.engaged) {
      // Low and driving while he has the better of it, stood up and giving ground while he has not.
      const j = s.jam ?? 0, pop = s.pop ?? 0;
      T.crouch = 0.7 + 0.32 * j; T.lean = (s.pushBack ? 0.18 : 0.48) + 0.34 * j - 0.2 * pop; T.armsFwd = 0.95 + 0.2 * j + 0.25 * pop; T.twist = 0.4 * (s.twist ?? 0);
    } else if (sp > 0.7) {
      T.lean = (s.backpedal ? -0.05 : 0.1 + 0.25 * Math.min(1, sf) + 0.25 * this.sprK) + clamp(this.accel * 0.025, 0, 0.25);
      T.crouch = s.backpedal ? 0.35 : 0.12 + 0.12 * this.sprK;
      T.armsFwd = s.backpedal ? 0.25 : 0;
    } else if (s.mode === 'pre' && s.set) {
      const P = {
        line: [0.85, 0.6, 0.15, 1], qbUnder: [0.55, 0.35, 0.75, 0], qb: [0.22, 0.08, 0.4, 0],
        back: [0.5, 0.35, 0.25, 0], skill: [0.35, 0.3, 0.15, 0], db: [0.42, 0.25, 0.2, 0],
      }[s.stance] ?? [0.1, 0, 0, 0];
      [T.crouch, T.lean, T.armsFwd, T.down] = P;
    } else if (s.mode === 'live') { T.crouch = 0.2; T.lean = 0.1; T.armsFwd = 0.15; }
    if (s.carrier && !s.qbHold) T.carry = 1;
    // (A real model's throw is in key poses, see MOVES.)
    if (s.qbHold && this.fig?.model) T.carry = 0;
    else if (s.qbHold) { T.throwArm = -3.3; T.armsFwd = Math.max(T.armsFwd, 0.3); T.twist = -0.25; T.carry = 0; }
    if (this.fig?.model) { if (s.throwU != null) T.carry = 0; }
    else if (s.throwU != null && s.throwU < 1) {
      const u = s.throwU;
      // Cocked, whipped through by a third of the way, then the follow-through.
      T.throwArm = u < 0.3 ? -3.3 + (u / 0.3) * 2.2 : -1.1 + (u - 0.3) * 0.6;
      T.twist = u < 0.3 ? -0.25 + (u / 0.3) * 0.65 : 0.4 - (u - 0.3) * 0.3;
      T.lean = 0.15 + Math.sin(Math.min(1, u * 2) * Math.PI) * 0.15; T.carry = 0;
    }
    if (s.reach) { T.reach = s.reach; T.armsFwd = Math.max(T.armsFwd, s.reach * 0.5); }
    // Coming in to tackle: arms out to wrap, hips down, chest over the knees.
    if (s.wrap) { T.armsFwd = Math.max(T.armsFwd, 0.9 * s.wrap); T.crouch = Math.max(T.crouch, 0.35 * s.wrap); T.lean = Math.max(T.lean, 0.45 * s.wrap); }
    // Taking a hit: the carrier is rocked back and upright, the tackler gives at the waist.
    if (s.hit) { T.lean += (s.brace ? 0.25 : -0.4) * s.hit; T.armsFwd = Math.max(T.armsFwd, (s.brace ? 1 : 0.4) * s.hit); T.crouch = Math.max(T.crouch, 0.3 * s.hit); }
    // The holder on a field goal: down on a knee over the ball, a hand on top of it.
    if (s.kneel) { T.crouch = 1; T.lean = 0.62; T.down = 0.8; T.armsFwd = 0.1; }
    if (s.dive) { T.lean = Math.max(T.lean, 0.7 * s.dive); T.armsFwd = Math.max(T.armsFwd, s.dive); }
    if (s.truck && !this.fig?.model) { T.lean = Math.max(T.lean, 0.55 * s.truck); T.crouch = Math.max(T.crouch, 0.4 * s.truck); }
    if (s.celebrate && !this.fig?.model) { T.reach = s.celebrate; T.lean = -0.1; }
    if (this.fallK > 0.3) { T.armsFwd = this.fig?.model ? 0 : 0.6; T.crouch = 0; }
    const k = 1 - Math.exp(-dt * 10), kThrow = 1 - Math.exp(-dt * 30);
    for (const key of Object.keys(T)) this.fb[key] += (T[key] - this.fb[key]) * (key === 'throwArm' || key === 'twist' ? kThrow : k);
  }

  // ---------- the whole pose of a real model ----------
  // The football pose, then the weight of the run, then whatever takes over from it: a move with the
  // ball, a dive, the turf, getting up, and what he feels after the whistle.
  body(dt, s, t) {
    const q = this.q, F = this.fb;
    for (const k of QK) q[k] = F[k] ?? 0;
    // (Nothing under him but the whole of himself: Dugtrio in his ring of earth, Stunfisk, Wo-Chien, Swalot, Toxapex
    // under his dome. Leaning as far as the others they stood on their front edge, the rest of them up in the air.)
    const R = this.fig.template?.rest;
    this.sole = R?.stands > 0 && (this.style === 'serpent' || this.style === 'hopper') ? (R.level ? 0.3 : clamp(0.4 / R.stands, 0.3, 1)) : 1;
    q.lean *= this.sole;
    q.crouch += this.sink * 0.9 + this.stomp * 0.3;
    const E = this.E; E.lift = E.pitch = E.roll = E.yaw = E.stretch = E.squash = 0;
    this.moves(dt, s, t);
    // In a block the whole body works: it turns on the other man, and comes up on its toes at the clash.
    const g = this.lock = (this.lock ?? 0) + ((s.engaged ? 1 : 0) - (this.lock ?? 0)) * (1 - Math.exp(-dt * 9));
    if (g > 0.01) {
      const j = s.jam ?? 0, w = s.twist ?? 0, soft = 1 - 0.45 * this.massK;
      E.pitch += 0.17 * j * g * soft - 0.3 * (s.pop ?? 0) * g; E.yaw += 0.26 * w * g * soft; E.roll += 0.12 * w * (s.pushSide || 1) * g * soft; E.stretch -= 0.05 * j * g + 0.07 * (s.pop ?? 0);
      if (!this.fig.rig) E.pitch += 0.12 * j * g;
      q.nod += (0.12 - 0.2 * j) * g; q.shake -= 0.2 * w * g;
    }
    this.lie(dt, s, t);
    this.feel(dt, s, t);
  }

  // What the simulation says he is doing with the ball, in key poses (MOVES, at the top).
  moves(dt, s, t) {
    const R = this.fig.rig, kind = !R || !(R.legs || R.arms) ? 'none' : R.quad ? 'four' : R.arms ? 'arms' : 'none', q = this.q;
    const long = !R?.legs && (this.style === 'serpent' || this.fig.template.depth > this.fig.template.height * 1.2);
    this.hold = 0;
    const ease1 = (k, want, rate) => (this.ov[k] = (this.ov[k] ?? 0) + (want - (this.ov[k] ?? 0)) * (1 - Math.exp(-dt * rate)));
    // In the pocket: ball up in both hands, light on his feet.
    const h = ease1('pocket', s.qbHold && s.throwU == null ? 1 : 0, s.throwU != null ? 60 : 11);
    if (h > 0.01 && kind === 'arms') { this.pose(HOLD, h); q.crouch += (0.16 + 0.07 * Math.sin(t * 7.3)) * h; q.twist += 0.05 * Math.sin(t * 2.6) * h; }
    // The exchange. (side: which side of him the other man is on.)
    const m = ease1('mesh', s.mesh ?? 0, 16);
    if (m > 0.01) {
      if (s.mesh) { this.meshGive = !!s.give; this.meshSide = s.meshSide ?? 1; }
      if (kind === 'arms') { this.pose(this.meshGive ? GIVE : TAKE, m); q.twist += (this.meshGive ? 0.6 : 0.2) * this.meshSide * m; } else if (this.meshGive) { this.E.yaw += 0.3 * this.meshSide * m; q.nod += 0.3 * m; }
    }
    this.plant(dt, s, kind);
    this.catching(dt, s, kind);
    this.move('snap', s.snapU, MOVES.snap[kind], dt);
    this.move('spike', s.spikeU, MOVES.spike[kind], dt, 0.5);
    this.move('throw', s.throwU, MOVES.throw[kind], dt, 0.7);
    this.move('kick', s.kickU, MOVES.kick[long ? 'tail' : kind], dt, 0.9);
    this.move('juke', s.jukeU, JUKES[kind][s.jukeSide < 0 ? -1 : 1], dt, 0.75);
    this.move('truck', s.truckU, MOVES.truck[kind], dt, 0.5);
    this.move('spin', s.spinU, MOVES.spin[kind], dt, 0.35);
    this.move('stagger', s.staggerU, STAGGER[kind][s.staggerSide < 0 ? -1 : 1], dt, 0.5);
    this.move('shed', s.freeU, (SHEDS[s.freeMove] ?? SHEDS.rip)[kind][s.freeSide < 0 ? -1 : 1], dt, 0.25);
  }
  // Stopping dead and turning on a foot. The simulation takes the speed out of him in a quarter of a
  // second; without this he was at full speed and then simply stood.
  plant(dt, s, kind) {
    const P = this.pl ??= { t: 9, T: 0.34, K: null, legs: 0, way: null };
    P.t += dt;
    // Which way he is going, a little behind the times: what it is off by is how sharply he turns.
    let bend = 0;
    if (s.course != null && s.speed > 2) {
      const d = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      P.way ??= s.course;
      bend = d(s.course - P.way); P.way += bend * (1 - Math.exp(-dt * 9));
    } else P.way = null;
    const busy = s.mode !== 'live' || s.engaged || s.fall > 0.05 || s.dive || s.stun > 0.2 || s.jukeU != null || s.spinU != null || s.truckU != null || s.staggerU != null || s.freeU != null || s.kickU != null || s.jumpZ || s.still || this.hoverW > 0.5;
    if (!busy && P.t > 0.55) {
      // (The foot that is ahead of him takes it.)
      const lead = Math.sin(this.gait) > 0 ? 1 : -1;
      if (this.brake > 0.03 && this.vf > 1.8) Object.assign(P, { t: 0, T: 0.36, K: PLANT[kind][lead], legs: 0.8 });
      else if (Math.abs(bend) > 0.62 && s.speed > 3) Object.assign(P, { t: 0, T: 0.32, K: CUT[kind][bend > 0 ? -1 : 1], legs: 0.6 });
    }
    this.move('plant', busy || P.t >= P.T ? null : P.t / P.T, P.K, dt, P.legs);
  }
  // The hands go to the ball: up for a high one, down for a low one, out to its side, and he turns his
  // chest to it. s.ballAt: where it will be as it comes within reach of him, in his own frame: across (to
  // his left), over his shoulders, and ahead. (Up over his head they went whatever the throw, and the
  // ball went by under them into his chest.)
  catching(dt, s, kind) {
    const G = this.hands, q = this.q, w = this.ov.reach ?? 0, at = s.ballAt, k = 1 - Math.exp(-dt * 16);
    if (at) G.at = true; else if (w < 0.01) G.at = false;
    if (at) {
      const far = Math.max(0.3, Math.hypot(at.x, at.z)), ahead = Math.max(0.15, at.z);
      G.up += (clamp(Math.PI / 2 + Math.atan2(at.y, Math.max(0.35, far)), 0.75, 2.75) - G.up) * k;
      G.turn += (clamp(Math.atan2(at.x, ahead), -1.1, 1.1) - G.turn) * k;
      G.y += (at.y - G.y) * k;
    }
    if (w < 0.01 || (!G.at && (s.jumpZ > 0.05 || s.act === 'JUMP'))) return;
    if (kind === 'arms') {
      // (The arms turn to it from the shoulder, as far as the chest does not, and in until the hands meet. How high
      // they go is by how high it comes: what his own hands reach at that is known, model3d.js, heldOut.)
      const K = this.fig.template.hands; let up = G.up - 0.25, inn = 0;
      if (K) { let i = 0; while (i < K.length - 2 && K[i + 1][1] < G.y) i++; const [u0, y0, c0] = K[i], [u1, y1, c1] = K[i + 1], v = clamp((G.y - y0) / Math.max(0.01, y1 - y0), 0, 1); up = u0 + (u1 - u0) * v; inn = c0 + (c1 - c0) * v; }
      const side = G.turn * 0.8 * Math.sin(clamp(up, 0, Math.PI)), W = Math.min(1, w * 1.15);
      this.pose(holdOut(up, inn - side, inn + side), W);
      q.twist += G.turn * 0.8 * W; q.nod += clamp((1.9 - G.up) * 0.35, -0.35, 0.3) * W;
    } else {
      // No hands for it: the head goes to it, and the front of him with it.
      this.pose({ reach: 0, armsFwd: 0, nod: clamp((1.75 - G.up) * 0.7, -0.6, 0.55), shake: G.turn * 0.35 }, w);
      this.E.pitch -= clamp((G.up - 1.7) * 0.2, -0.08, 0.2) * w;
    }
  }
  // One move at u of the way through it (null: not doing it). Cut short, it runs out on its own
  // clock and fades instead of stopping dead. legs: how much of the stride it takes over.
  move(name, u, K, dt, legs = 0) {
    const M = this.mv; let m = M[name];
    if (u == null || u >= 1) {
      if (!m) return;
      m.u += dt * 2.4; m.w -= dt * 7;
      if (m.w <= 0 || m.u >= 1) { delete M[name]; return; }
    } else {
      if (!m) m = M[name] = { u, w: 0, K };
      if (u < 0.5 || !m.K) m.K = K;
      m.u = u; m.w += (1 - m.w) * (1 - Math.exp(-dt * 30));
    }
    const S = m.K; let i = 0;
    while (i < S.length - 2 && m.u > S[i + 1][0]) i++;
    const [a, A] = S[i], [b, B] = S[i + 1], k = ease(clamp((m.u - a) / (b - a), 0, 1));
    for (const c in A) this.channel(c, B && c in B ? mix(A[c], B[c], k) : A[c], m.w * (B && c in B ? 1 : 1 - k));
    for (const c in B) if (!A || !(c in A)) this.channel(c, B[c], m.w * k);
    this.hold = Math.max(this.hold, legs * m.w * Math.min(1, m.u * 6, (1 - m.u) * 5));
  }
  pose(P, w) { for (const c in P) this.channel(c, P[c], w); }
  channel(c, v, w) {
    const q = this.q, E = this.E;
    if (c === 'lift') E.lift += v * this.H * w; else if (c in E) E[c] += v * w; else q[c] += (v - q[c]) * w;
  }

  // Off his feet. The body goes over the way his head falls (this.fallX, fallZ in his own frame),
  // arms and legs loose on the turf, then the way back up: hands under him or sitting up, feet
  // under the hips, and up through the legs.
  lie(dt, s, t) {
    const q = this.q, E = this.E, st = this.style, T = this.fig.template;
    this.long = st === 'quad' || st === 'serpent' || T.depth > T.height * 1.5;
    // (How far over he lies, each way: model3d.js, restOf. stoop: how much of it he stands bent forward by.)
    // (rolls: down on a side, whichever way he is hit. A long tail makes no long body of one that stands on
    // two legs: Nidoking and Feraligatr brought their man down and sat there, upright, looking about.)
    const legs = this.fig.rig?.legs > 0, rest = T.rest, stoop = clamp(1.4 - rest.front, 0, 0.9), long = this.rolls = (this.long && !(st === 'biped' && legs)) || rest.rolls;
    // (pounce: he goes in like an animal and lands on his belly. One who stands upright, or wraps his man in
    // his arms, rolls over with him: Kangaskhan, Mawile and Accelgor sat there afterwards, looking about.)
    const pounce = long && s.pounce && this.long && !(st === 'biped' && legs && this.fig.rig.arms > 0) && !(rest.tall && st !== 'flyer');
    const r = s.rise ?? null, dive = this.diveK, late = r == null ? 1 : 1 - ease(clamp(r * 1.1, 0, 1));
    let k = clamp(this.fallK, 0, 1);
    this.tilt = 0; this.pounceK = 0; this.flat = 1; this.belly = 0;
    if (r != null) this.left = late;
    // (A four-legged tackler leaves the turf for his last stride: up at the man with his paws out,
    // and down with him. Two arms wrap instead, see football.)
    const leap = this.leapK += ((long ? s.leap ?? 0 : 0) - this.leapK) * (1 - Math.exp(-dt * 18)), up = leap * (1 - k);
    if (k < 1e-3 && dive < 1e-3 && leap < 0.01) return;
    const put = (key, v, w) => { q[key] += (v - q[key]) * w; };
    const z = this.seed * 9.7, A = (n) => Math.sin(z + n * 2.3);
    if (dive > 1e-3 || (long && (pounce || leap > 0.01))) {
      // Laid out through the air, arms past his head, back arched; four legs stretch out instead.
      const d = Math.max(dive, leap * 0.8, pounce ? k * late : 0);
      if (long) {
        E.lift += up * 0.13 * this.H * (1.2 - 0.5 * this.massK); E.pitch -= up * (legs ? 0.3 : 0.12);
        // (Without legs he goes in nose first, a flat fish less so: Stunfisk and Kyogre stood on their noses.)
        this.pounceK = d; put('pounce', 1, d); put('crouch', 0, d); E.pitch += Math.sin(Math.min(1, d) * Math.PI) * -0.18 + (legs ? 0 : Math.min(0.3, 0.42 * T.height / T.depth) * d); E.roll += legs ? 0 : this.over * -0.35 * d;
        if (r != null) q.crouch += Math.sin(Math.PI * clamp(r, 0, 1)) * 0.7;
      }
      else {
        this.tilt = 0.91 * rest.front * d; put('tail', -0.67 * rest.front, d);
        put('sL', 2.45, d); put('sR', 2.3, d); put('aL', -0.25, d); put('aR', -0.25, d); put('nod', -0.5, d); put('splay', 0.18, d); put('hL', 0.25 + stoop * 0.8, d); put('hR', 0.12 + stoop * 0.8, d); put('kL', 0.5, d * 0.6);
        put('lean', -0.1, d); put('crouch', 0, d); put('armsFwd', 0, d); put('carry', q.carry, d);
      }
      // (He brings his man down under him: flat on his belly on the turf, his legs out before and behind
      // him, and leaning on the one he has hold of.)
      if (pounce) { this.sprawl(k * late, s, t); k = 0; }
      if (dive > 1e-3 && !(k > 1e-3)) return;
    }
    if (k < 1e-3) return;
    // (A body on four legs that is about as wide as it is tall is no lower on its side than on its feet:
    // its legs go out from under it, and it is down on its belly. So is one that lies lowest as it stands.)
    const wide = long && (st === 'quad' ? T.width > T.height * 0.75 : rest.level);
    if (wide) this.sprawl(r == null ? k : late, s, t);
    // (On the side he is on, or between his front or back and it, and by how he was hit.)
    const X = Math.abs(this.fallX), Z = Math.abs(this.fallZ), aside = long ? (this.over > 0 ? rest.left : rest.right) : this.fallX > 0 ? rest.left : rest.right;
    const flat = ((s.fallA ?? 1.42) / 1.5) * (wide ? 0.24 : long ? 0.9 * (st === 'quad' ? 1.5 : aside) : (aside * X + (this.fallZ > 0 ? rest.front : rest.back) * Z) / (X + Z || 1));
    this.flat = Math.min(1, flat);
    const back = clamp(-this.fallZ * 1.4, 0, 1), face = clamp(this.fallZ * 1.4, 0, 1), side = 1 - Math.max(back, face);
    // Up again: how far over he still is, and how deep he squats on the way.
    let over = k, squat = 0, push = 0, sit = 0;
    if (r != null) {
      const u = ease(clamp(r, 0, 1));
      this.left = over = 1 - ease(clamp(r * (back > 0.5 ? 1.12 : 1.05), 0, 1)) ** 0.9;
      squat = Math.sin(Math.PI * clamp(r, 0, 1) ** 0.75); push = Math.sin(Math.PI * clamp(r / 0.62, 0, 1)); sit = back * Math.sin(Math.PI * clamp(r / 0.7, 0, 1));
      if (!legs && !long) { E.lift += Math.sin(Math.PI * clamp((r - 0.55) / 0.4, 0, 1)) * this.H * (0.12 - 0.06 * this.massK); E.stretch -= Math.sin(Math.PI * clamp(r / 0.5, 0, 1)) * 0.06; }
      if (long) E.roll += Math.sin(clamp((r - 0.72) / 0.28, 0, 1) * Math.PI * 4) * 0.1 * (1 - r) * 3;
      void u;
    }
    const lay = Math.max(this.tilt, flat * over);
    this.tilt = lay;
    const w = r == null ? k : clamp(over * 1.25, 0, 1), W = w * w * (3 - 2 * w);
    // The turf: a jolt through the limbs as he lands, and a last bounce.
    const ft = s.flatT ?? 9, jolt = ft < 0.9 ? Math.exp(-ft * 6) : 0, B = Math.abs(Math.sin(ft * 12)) * jolt * (r == null ? 1 : 0) * (0.5 + 0.5 * (s.impact ?? 0.5));
    E.lift += B * this.H * (0.1 - 0.06 * this.massK); this.tilt -= B * 0.1; E.stretch -= jolt * 0.05 * (1 + this.massK) * (r == null ? 1 : 0);
    // How it gets there. J: how hard he was hit. hit: the blow, over in a quarter of a second. give: on
    // the way over, most of it half way. loose: what is left in him once he is down, dying away. calm:
    // lying there, getting his breath back.
    const J = s.impact ?? 0.4, dn = r == null ? 1 : 0, c = s.hitT ?? 9, hit = c < 0.6 ? (c / 0.07) * Math.exp(1 - c / 0.07) * J * dn : 0;
    const give = dn * Math.sin(Math.PI * k) * (s.fallSim ? 1 : 0.4), loose = ft < 2 && k > 0.9 ? Math.exp(-ft * 3) * (0.35 + 0.65 * J) * dn : 0, calm = dn * clamp((ft - 0.3) / 0.5, 0, 1) * (ft < 9 ? 1 : 0);
    const soft = 1 - 0.35 * this.massK, beat = ft * (12 - 4 * this.massK), breath = Math.sin(t * (4.6 - 1.6 * this.massK) + z) * calm;
    E.squash += jolt * 0.12 * (0.4 + J) * dn + breath * 0.022;
    if (wide) {
      const w = Math.sin(beat);
      E.pitch += give * 0.2 + hit * 0.14; q.nod += hit * 0.5 + loose * 0.3 * w; q.shake += this.over * (hit * 0.5 + give * 0.25); E.roll += this.over * loose * 0.16 * w; E.yaw += this.over * hit * 0.3 * soft;
      if (r != null) put('crouch', 0.9, squat * 0.8);
      return;
    }
    if (long) {
      put('crouch', 0.5, W); put('nod', 0.15 + B * 0.6, W); put('splay', 0.1, W); put('hL', -0.25 + 0.2 * A(1), W); put('hR', 0.2 * A(2), W); put('kL', 0.5, W); put('kR', 0.3, W); put('lean', 0, W); put('armsFwd', 0, W);
      if (r != null) { put('crouch', 0.9, squat * 0.8); return; }
      // The front goes first: his legs fold under him, his nose dips and swings round with the blow, and
      // the legs are still running when they leave the turf. On his side he rocks to and fro, kicking,
      // until he lies still.
      const run = Math.sin(this.gait * 0.5 + c * 15), w = Math.sin(beat), v = Math.sin(t * 2.3 + z) * calm;
      q.crouch += give * 0.8; E.pitch += (give * 0.2 + hit * 0.12) * soft; E.yaw += this.over * hit * 0.3 * soft;
      q.nod += hit * 0.5 - give * 0.3 + loose * 0.4 * w - calm * 0.22 + breath * 0.05; q.shake += this.over * (hit * 0.4 - calm * 0.16) + v * 0.08;
      q.hL += give * 0.5 * run + loose * 0.5 * w + v * 0.1; q.hR -= give * 0.5 * run + loose * 0.42 * w - v * 0.06; q.kL += give * 0.4 + loose * 0.3 * Math.abs(w); q.kR += give * 0.5 + loose * 0.3 * (1 - Math.abs(w));
      q.splay += loose * 0.12 * w; q.tail += (give * 0.5 + loose * 0.5 * w) * soft;
      this.tilt -= loose * 0.24 * Math.abs(Math.sin(beat * 0.6)) * soft; E.roll += this.over * give * 0.16 * soft;
      return;
    }
    // (The tail lies along the turf behind his feet, by as far as he went over.)
    put('tail', -0.86 * (face * rest.front + back * (Math.PI - rest.back)) - side * 0.38, W); put('lean', back * 0.12 - face * 0.12, W); put('crouch', 0, W); put('armsFwd', 0, W); put('down', 0, W); put('reach', 0, W); put('twist', 0.12 * A(3), W);
    const grab = s.grab ?? 0, flop = 0.5 * jolt * Math.sin(ft * 15);
    // Face down: one arm thrown out past the head, the other by the side (a tackler's both still
    // reach for the man he brought down); on his back: arms wide, knees up a little.
    put('sL', mix(1.25 + 0.55 * A(1) + flop, 2.5, grab) * (1 - back) + (1.3 + 0.3 * A(1) + flop) * back, W);
    put('sR', mix(1.75 + 0.5 * A(2) - flop, 2.35, grab) * (1 - back) + (1.05 + 0.4 * A(2) - flop) * back, W * (1 - 0.75 * q.carry));
    put('fL', (0.5 + 0.3 * A(4)) * (1 - grab), W); put('fR', (0.4 + 0.3 * A(5)) * (1 - grab), W * (1 - q.carry));
    put('nod', face * (-0.32 + B * 1.2) + back * (0.18 - B * 0.8) + side * 0.1, W); put('shake', 0.35 * A(6) * (1 - grab), W);
    put('splay', 0.26 + 0.12 * A(7) + flop * 0.3, W);
    // (Bent forward as he stands, his legs lie along the turf behind him all the same.)
    put('hL', back * (-0.55 + 0.25 * A(8) + stoop * 0.5) + face * (0.1 + stoop * 0.8) - side * 0.4, W); put('kL', back * 0.95 + face * (0.35 + 0.3 * A(8)) + side * 0.7, W);
    put('hR', back * (-0.12 + stoop * 0.5) - face * (0.05 - stoop * 0.8), W); put('kR', back * 0.25 + face * 0.12 + side * 0.3, W);
    // On his side the arm on top falls across his chest to the turf before him, the other lies out past
    // his head.
    if (side > 0.05 && !grab) {
      const top = this.fallX > 0 ? 'R' : 'L', low = top === 'R' ? 'L' : 'R', free = top === 'R' ? 1 - q.carry : 1;
      put('s' + top, 0.1 + 0.15 * A(1), W * side * free); put('a' + top, -1.05 + 0.25 * A(2), W * side * free); put('s' + low, 2.1, W * side * (low === 'R' ? 1 - q.carry : 1));
    }
    if (r == null) {
      const free = 1 - 0.8 * q.carry, w = Math.sin(beat), w2 = Math.sin(beat * 1.3 + 1), v = Math.sin(t * 2.1 + z) * calm;
      // The blow: his middle goes with it and the rest of him is late. Struck from the front he folds over
      // it, his chin on his chest; from behind he arches, his head thrown back; and he twists away from
      // a shoulder in his side. The tackler folds round the man he has hit.
      q.lean += hit * (grab ? 0.35 : back * 0.75 - face * 0.4) + give * (grab ? 0.1 : back * 0.35 - face * 0.12); q.twist += hit * 0.7 * (grab ? 0.3 : 1) * (this.fallX || (z % 1) - 0.5);
      q.nod += hit * (grab ? -0.2 : back * 0.6 - face * 0.55) + give * (face * 0.25 - back * 0.4); q.shake += hit * 0.4 * this.fallX;
      // The knees go, the feet drag behind or fly up in front, and the hands go out for the turf.
      if (legs) { q.crouch += give * (grab ? 0.45 : 0.95 - 0.45 * back); q.hL += give * (face * 0.35 - back * 0.5); q.hR += give * (face * 0.1 - back * 0.25); q.kL += give * (face * 0.7 + back * 0.15 + side * 0.4); q.kR += give * (face * 0.35 + back * 0.45 + side * 0.2); }
      if (!grab) { q.aL -= give * face * 0.9; q.aR -= give * face * 0.8 * free; q.eL += give * face * 0.4; q.sL += (hit * 0.8 + give * back * 0.55) * (1 - 0.4 * face); q.sR += (hit * 0.65 + give * back * 0.5) * free; }
      // Down, he rocks and his arms and legs slap the turf, less each time; then his ribs go up and
      // down, he lifts his head to look, and draws a knee up under him.
      E.yaw += loose * 0.3 * w * soft * (grab ? 0.5 : 1);
      q.sL += loose * 0.45 * w2 * (1 - 0.7 * grab); q.sR += loose * 0.4 * w * free * (1 - 0.7 * grab); q.hL += loose * 0.35 * w; q.hR -= loose * 0.3 * w2; q.kL += loose * 0.5 * Math.abs(w2) + calm * 0.45 * (1 - back); q.kR += loose * 0.45 * Math.abs(w) + calm * 0.2 * back;
      q.nod += loose * 0.35 * w2 + calm * (back * 0.3 - face * 0.22) + breath * 0.05; q.shake += v * 0.22; q.lean += calm * back * 0.12; q.tail += loose * 0.5 * w;
      return;
    }
    // Getting up. From his front he pushes the turf away; from his back he sits up first.
    q.crouch += squat * (legs ? 1.55 : 0);
    const p = push * (1 - back);
    put('aL', -1.25, p); put('aR', -1.25, p * (1 - q.carry)); put('sL', 0.3, p); put('sR', 0.3, p * (1 - q.carry)); put('eL', 0.35, p); put('nod', -0.25, p);
    put('hL', -Math.max(0, Math.PI / 2 - lay) * 0.8, sit); put('hR', -Math.max(0, Math.PI / 2 - lay) * 0.8, sit); put('kL', 0.25, sit); put('kR', 0.5, sit);
    put('lean', 0.75, Math.max(sit * 0.9, squat * 0.55)); put('sL', 0.45, sit); put('sR', 0.45, sit * (1 - q.carry)); put('aL', 0.55, sit); put('aR', 0.45, sit * (1 - q.carry)); put('nod', 0.3, sit);
  }

  // Down on his belly, b: how far (0..1). apply() lets the body down onto its bulk by this.belly, the legs
  // give way fore and aft, and he heaves for breath.
  sprawl(b, s, t) {
    const q = this.q, E = this.E, w = clamp(b * 1.15, 0, 1), W = w * w * (3 - 2 * w), put = (k, v) => { q[k] += (v - q[k]) * W; };
    const ft = s.flatT ?? 9, land = s.rise == null && ft < 0.9 ? Math.exp(-ft * 7) : 0, z = this.seed * 9.7, calm = s.rise == null ? clamp((ft - 0.3) / 0.5, 0, 1) * (ft < 9 ? 1 : 0) : 0;
    this.belly = W;
    put('pounce', 1.2 + 0.12 * Math.sin(z)); put('crouch', 0.12); put('splay', 0.42 + 0.1 * Math.sin(z * 2)); put('nod', 0.18 + 0.4 * land - 0.3 * calm); put('hL', 0.15 * Math.sin(z * 3)); put('hR', 0.15 * Math.sin(z * 4)); put('armsFwd', 0); put('lean', 0); put('tail', -0.25);
    E.roll += this.over * 0.13 * W; E.pitch += 0.05 * W; E.lift += Math.abs(Math.sin(ft * 11)) * land * this.H * 0.05 * (1 - 0.6 * this.massK);
    E.stretch -= 0.1 * land + 0.02 * Math.sin(t * (4.4 - 1.5 * this.massK) + z) * calm; q.shake += 0.16 * Math.sin(t * 2.1 + z) * calm;
  }

  // What he feels, once the whistle has gone (p.mood, see live/aftermath.js): every mood is a small
  // routine on its own clock, faded in and out, so it never starts or stops with a jump. Which
  // version of it he does, and at what beat, comes from his seed. A body without arms or legs
  // says it with all of itself.
  feel(dt, s, t) {
    const want = this.tilt > 0.5 || s.engaged ? null : s.mood ?? (s.celebrate > 0.3 ? 'joy' : null), M = this.em;
    this.rear = this.aloft = 0;
    if (want && !(M[want]?.w > 0.02)) M[want] = { w: 0, u: s.moodT ?? 0 };
    for (const k in M) {
      const m = M[k];
      m.u += dt; m.w += ((k === want ? 1 : 0) - m.w) * (1 - Math.exp(-dt * (k === want ? 7 : 6)));
      if (m.w < 0.01 && k !== want) { delete M[k]; continue; }
      this.act(k, m.w, m.u, s, t);
    }
  }
  act(kind, w, u, s, t) {
    const q = this.q, E = this.E, H = this.H, heavy = this.massK, R = this.fig.rig, still = !!s.still;
    const arms = !!R && !R.quad && R.arms >= 1, legs = !!R && R.legs >= 2, v = (this.seed * 7.31) % 1, sd = v < 0.5 ? 1 : -1;
    // How much of it fits on top of a run: the arms are busy, the feet more so.
    const run = this.w.run, st = 1 - run, T = (0.56 + 0.3 * heavy) * (0.92 + 0.16 * v);
    // (A rig without legs bends as one piece: leaning far back would lift its feet off the turf.)
    const put = (key, val, k = w) => { if (key === 'lean' && val < 0 && R && !legs) val *= 0.3; q[key] += (val - q[key]) * Math.min(1, k); };
    const both = (a, val, k = w) => { put(`${a}L`, val, k); put(`${a}R`, val, k); };
    // The ball goes up with the hand: still tucked as on the run, it was held in front of his face.
    // (aloft tells carryPoint.)
    const show = () => { put('carry', 0); this.aloft = Math.max(this.aloft, w); };
    // A hop with all of him: sink, spring, land. amp: yards.
    const hop = (amp, at = u, T1 = T) => {
      if (still) return 0;
      const h = hops(at, T1), low = (1 - h) ** 5, a = amp * (1 - 0.6 * heavy) * st * w;
      E.lift += h * a; if (legs) { q.crouch += low * 0.9 * Math.min(1, a / (H * 0.08)); q.kL += h * 0.5 * w * st; q.kR += h * 0.35 * w * st; } else E.stretch += (h - 0.45) * 0.14 * w * st;
      return h;
    };
    // Four legs: up on the hind ones, pawing the air, and down again with all the weight. hold:
    // seconds up there. (rear tells groundFeet to leave the front feet in the air; the neck gives, so
    // that he looks ahead over them and not at the sky.)
    const four = this.style === 'quad', rearUp = (hold, at = u) => {
      if (still) { put('nod', -0.4); return; }
      const a = 0.24 + 0.16 * heavy, c = 0.2 + 0.08 * heavy, R = a + hold + c + 0.3, z = ((at % R) + R) % R;
      const k = (z < a ? ease(z / a) : z < a + hold ? 1 : z < a + hold + c ? 1 - ((z - a - hold) / c) ** 2 : 0) * w * st, land = z > R - 0.3 ? Math.sin(((z - R + 0.3) / 0.3) * Math.PI) : 0;
      const paw = Math.sin(at * 13) * 0.28 * k;
      this.rear = Math.max(this.rear, k);
      E.pitch -= (0.68 - 0.2 * heavy) * k; put('pounce', -0.9, k); put('nod', 0.5 - 0.15 * heavy, k); put('tail', 0.25, k); q.kL += paw; q.kR -= paw; q.crouch += (0.12 * k + 0.7 * land * w * st) * (1 - q.crouch);
    };
    switch (kind) {
      case 'joy': case 'cheer': {
        const big = kind === 'joy' ? 1 : 0.72, beat = Math.sin(u * (still ? 3 : 11) + v * 6);
        const hero = !!s.hero, way = hero ? (u % 3.4 < 1.9 ? 0 : 3) : v < 0.4 ? 0 : v < 0.68 ? 1 : 2;
        if (!arms) {
          // Four legs rear and stamp; a flier or a floater loops up and round; the rest bounce.
          if (four && v < 0.75) rearUp(0.3 + 0.35 * v, u + (kind === 'joy' ? v * 0.8 : 0));
          else if (this.long || this.style === 'quad') { const h = hop(H * 0.13 * big); E.pitch += (-0.3 * h + 0.06) * w * st; put('pounce', -0.45, w * h * 0.8 * st); put('nod', -0.35, w * 0.7); E.roll += Math.sin(u * 5 + v * 6) * 0.06 * w * st; }
          else if (this.hoverW > 0.5 || this.style === 'floater') { E.lift += (0.5 - 0.5 * Math.cos(u * 4.2)) * H * 0.3 * big * w * (still ? 0.3 : 1); if (!still) E.yaw += ease(clamp((u % 2.6) / 0.9, 0, 1)) * Math.PI * 2 * sd * w * (v < 0.6 ? 1 : 0) * st; E.roll += Math.sin(u * 4.2) * 0.14 * w; }
          else { hop(H * 0.3 * big); E.roll += Math.sin((u * Math.PI) / T) * 0.13 * w * st; }
          break;
        }
        if (way === 3) { this.act('flex', w, u, s, t); break; }
        show();
        const h = way === 0 ? hop(H * 0.27 * big) : hop(H * 0.09 * big, u, T * 0.85);
        if (way === 0) { both('s', 2.45 + 0.18 * beat, w * (0.35 + 0.65 * st)); both('f', 0.25 + 0.2 * h, w * st); put('nod', -0.3); put('splay', 0.2 * h, w * st); put('lean', -0.12, w * st); }
        else if (way === 1) {
          // One fist, pumped.
          const p = 0.5 + 0.5 * Math.sin(u * 9 + v * 5), a = sd > 0 ? 'L' : 'R', b = sd > 0 ? 'R' : 'L';
          put(`s${a}`, 2.2 + 0.45 * p, w * (0.35 + 0.65 * st)); put(`f${a}`, 0.9 - 0.8 * p, w * st); put(`s${b}`, 0.45, w * st); put(`e${b}`, 1.1, w * st); put('nod', -0.2); E.roll += -sd * 0.07 * w * st;
        } else { both('s', 2.2 + 0.25 * Math.sin(u * 5.5 + v * 6), w * (0.35 + 0.65 * st)); put('nod', -0.22); E.roll += Math.sin(u * 5.5 + v * 6) * 0.1 * w * st; }
        break;
      }
      case 'roar': {
        // Down into a crouch, then up and open, chest out, shaking with it.
        const k = clamp(u / 0.28, 0, 1), o = ease(clamp((u - 0.22) / 0.25, 0, 1)), tr = Math.sin(u * 38) * 0.025 * o * (still ? 0 : 1);
        put('crouch', 0.9 * k * (1 - o) + 0.35 * o); put('lean', 0.6 * k * (1 - o) - (four ? 0 : 0.35 * o)); put('nod', 0.4 * k * (1 - o) - 0.6 * o); put('splay', 0.22);
        if (arms) { show(); both('s', 0.35 + 0.75 * o + tr); both('a', -0.35 * (1 - o)); both('f', -0.5 * o); both('e', 0.9 * k * (1 - o) + 0.55 * o); }
        else if (four) { rearUp(0.75, Math.max(0, u - 0.1)); put('nod', 0.2, w * o * 0.8); }
        else { E.pitch += (0.2 * k * (1 - o) - 0.24 * o + tr) * w; hop(H * 0.1, Math.max(0, u - 0.15)); }
        break;
      }
      case 'flex': {
        // (Fists up beside the head and out from it: folded any farther, slim arms put their hands on it,
        // and he looked as if he had dropped the ball. Arms with nothing to show are left out of it.)
        const p = ease(clamp(u / 0.3, 0, 1)), sq = Math.sin(clamp((u % 1.1) / 1.1, 0, 1) * Math.PI), stub = arms && (this.fig.armLong ?? 1) < 0.42;
        if (stub) { show(); both('s', 0.9 * p); put('lean', -0.2); put('nod', -0.45 - 0.1 * sq); hop(H * 0.12); }
        else if (arms) { show(); both('s', 1.5 * p + 0.1 * sq); both('f', 1.05 * p + 0.2 * sq); both('e', 0); both('a', 0); put('lean', -0.18); put('nod', -0.12); put('splay', 0.16); put('crouch', 0.18 + 0.14 * sq); E.stretch += (0.5 - sq) * 0.03 * w; }
        else if (four) rearUp(0.45);
        else { E.stretch += 0.07 * p * w; E.pitch -= 0.12 * p * w; hop(H * 0.1); put('nod', -0.3); }
        break;
      }
      case 'pump': {
        const p = Math.sin(clamp((u % 0.62) / 0.62, 0, 1) * Math.PI), a = sd > 0 ? 'L' : 'R';
        if (arms) { put(`a${a}`, -1.5 + 0.75 * p); put(`e${a}`, 1.9 - 0.2 * p); put(`s${a}`, 0.2); put('crouch', 0.25 + 0.4 * p); put('lean', 0.15 + 0.12 * p); put('nod', 0.1 * p); }
        else { hop(H * 0.1, u, 0.62); put('nod', 0.35 * p); }
        break;
      }
      case 'bump': {
        // Up together, chest to chest, and off each other again.
        const h = hops(clamp(u - 0.1, 0, 0.55), 0.55), b = Math.exp(-(((u - 0.36) / 0.12) ** 2));
        if (!still) E.lift += h * H * (0.2 - 0.12 * heavy) * w;
        put('crouch', 0.8 * clamp(1 - Math.abs(u - 0.06) / 0.1, 0, 1)); E.pitch += (-0.2 * h + 0.12 * b) * w; put('lean', -0.25 * h);
        if (arms) { both('s', 0.9 + 0.7 * h); both('f', 0.7); } put('nod', -0.15);
        break;
      }
      case 'point': {
        // First down: the arm goes out the way they are going.
        const k = u < 0.18 ? ease(u / 0.18) * 0.6 : 0.6 + 0.4 * ease(clamp((u - 0.18) / 0.12, 0, 1)), a = q.carry > 0.4 ? 'L' : 'R';
        if (arms) { put(`a${a}`, -2.5 + 0.95 * k); put(`s${a}`, 0.12); put(`e${a}`, 1.1 * (1 - k)); put('lean', 0.12 * k); put('splay', 0.14); put('nod', -0.05); }
        else { hop(H * 0.12); put('nod', -0.25); }
        break;
      }
      case 'clap': {
        const c = Math.sin(u * (still ? 6 : 15 - 4 * heavy) + v * 6);
        if (arms) { both('a', -0.95); both('e', 0.75); both('s', 0.02 + 0.2 * c); both('f', -0.45 + 0.28 * c); put('nod', 0.05 + 0.05 * c); put('crouch', 0.12); }
        else { E.roll += Math.sin(u * 8 + v * 6) * 0.08 * w * st; hop(H * 0.05, u, T * 0.8); put('nod', 0.12 * c); }
        break;
      }
      case 'wag': {
        // Not today: a finger held up and wagged, the head going with it.
        const c = Math.sin(u * 9.5), k = ease(clamp(u / 0.25, 0, 1));
        if (arms) { put('aR', -1.35 * k); put('sR', 0.35); put('eR', 1.55 * k); put('fR', 0.45 * c); put('sL', 0.3); put('nod', -0.05); put('shake', 0.24 * c); put('lean', 0.05); }
        else { E.yaw += 0.28 * c * w; put('shake', 0.3 * c); }
        break;
      }
      case 'help': {
        // A hand down for the man on the turf, weight on the back foot to pull him up.
        const k = ease(clamp(u / 0.35, 0, 1)), pull = 0.5 + 0.5 * Math.sin(clamp((u - 0.35) / 0.6, 0, 1) * Math.PI * 2 - Math.PI / 2);
        if (arms) { const a = v < 0.5 ? 'L' : 'R'; put(`a${a}`, (-1.05 + 0.2 * pull) * k); put(`s${a}`, 0.05); put(`e${a}`, 0.12 + 0.35 * pull); put('lean', (0.72 - 0.35 * pull) * k); put('crouch', 0.5 * k); put('nod', 0.32 * k); }
        else { put('nod', 0.6 * k); E.pitch += 0.16 * k * w; put('crouch', 0.3); }
        break;
      }
      case 'slump': case 'sad': {
        // The air goes out of him: head down, shoulders forward, arms hanging, a slow shake of the head.
        const k = ease(clamp(u / 0.55, 0, 1)), deep = kind === 'slump' ? 1 : 0.8, no = Math.sin(clamp((u - 0.7) / 1.3, 0, 1) * Math.PI * 4) * 0.22 * (kind === 'slump' ? 1 : 0);
        put('droop', k * deep); put('nod', 0.62 * k * deep); put('shake', no); put('lean', 0.22 * k * deep, w * st);
        if (arms) { put('armsFwd', 0.12, w * st); both('s', -0.06, w * 0.8 * st); }
        if (!R) { E.pitch += 0.2 * k * deep * w; E.stretch -= 0.05 * k * w; } else if (this.style === 'quad' || !legs) E.pitch += 0.07 * k * deep * w;
        if (this.hoverW > 0.3 || this.style === 'floater') E.lift -= H * 0.1 * k * w;
        break;
      }
      case 'glad': put('nod', -0.12); E.lift += still ? 0 : Math.abs(Math.sin(u * 5)) * H * 0.02 * st * w; break;
      default: break;
    }
  }

  apply(o) {
    const f = this.fig;
    if (f?.model) {
      // Real models animate their own skeleton from clips; the whole body still leans into
      // runs and cuts, bobs, hops, dives and goes down the way it was hit. Lean from the base
      // layers is softened so a full model does not tip over in a stance.
      // Rigs bend at the spine and knees (poseLimbs), so their whole body leans less;
      // models without a skeleton can only lean as one piece, so they lean more.
      // (Down on the turf, or on the way, the tilt of the fall is laid over all of this.)
      // (How far down he is goes by how far a body of his shape tips at all: a wide one never came to
      // lie, and stood on the tips of its legs with the rest of it in the air.)
      const E = this.E, tip = this.flat ?? 1, belly = this.belly ?? 0, lying = Math.max(belly, clamp((this.tilt / tip - 0.35) / 0.65, 0, 1)), hard = Math.max(clamp(this.tilt / tip / 1.2, 0, 1), this.pounceK, belly);
      const soft = f.rig ? 0.2 : 0.55;
      const k = soft * (1 - hard);
      // Models with no legs to stride (no skeleton, or none the rig could find) and no run
      // clip would glide: they bound instead, one hop a step with a forward rock and a
      // side-to-side waddle, squashing as they land and stretching as they push off.
      const clipRun = f.cur && (f.cur === f.actions.run || f.cur === f.actions.walk);
      const legless = !f.rig?.legs && !clipRun;
      const st = this.style, run = this.w.run * (1 - hard);
      // (A four-legged body with no legs to move, Mamoswine, rocks and bounds the same way,
      // lower and heavier.)
      const m = legless && st === 'hopper' ? run : legless && st === 'quad' ? run * 0.55 : 0;
      // Slithering: the body yaws in an S and rolls a touch with each wave.
      const sl = legless && st === 'serpent' ? run : 0;
      // A four-legged sprint bounds: the body rises and rocks with each gallop stride.
      const gal = st === 'quad' ? this.sprK * run : 0;
      const H = this.H ?? 2, sf = Math.min(1, this.sf ?? 0), ph = this.gait, hs = Math.abs(Math.sin(ph));
      const hop = m * hs * H * (0.05 + 0.06 * sf + 0.04 * this.sprK) + gal * hs * H * 0.05;
      const sole = this.sole ?? 1, pitch = o[PITCH] * k * sole + (f.rig ? 0 : clamp(this.fb.lean - o[PITCH] * 0.3, -0.2, 0.35) * (1 - hard)) * sole + m * Math.sin(ph * 2) * 0.08 + gal * Math.sin(ph * 2) * 0.07;
      // Alive before the snap, without leaving the spot: a slow shift of weight, a look
      // around (the quarterback reads the defense left and right), and now and then a bounce
      // on the toes for receivers, backs and defensive backs. Linemen stay set and still.
      // The line is never frozen: linemen breathe hard, rock their weight, check the front to
      // their side and back, and tense on each of the quarterback's calls ("hut"), offense and
      // defense alike (the defense a beat later, reacting).
      const set = this.stance, live = set ? this.w.stance * (1 - hard) * (1 - run) : 0;
      let lookY = 0, swayR = 0, toes = 0, rock = 0, dip = 0;
      if (live > 0.01) {
        const z = this.seed * 40, tt = this.t;
        swayR = Math.sin(tt * 0.8 + z) * (set === 'line' ? 0.014 : 0.022) * live;
        lookY = (set === 'qb' || set === 'qbUnder' ? Math.sin(tt * 0.55 + z) * 0.24 : set === 'line' ? 0 : Math.sin(tt * 0.37 + z) * 0.06) * live;
        if (set === 'skill' || set === 'db' || set === 'back') {
          const u = (tt * 0.23 + this.seed) % 1;
          if (u < 0.1) toes = Math.abs(Math.sin((u / 0.1) * Math.PI * 3)) * live;
        }
        if (set === 'line') {
          rock = Math.sin(tt * 1.3 + z) * 0.03 * live;
          // A look down the line and back, each lineman on his own beat.
          const u = (this.cad * 0.32 + this.seed * 0.7) % 1;
          if (this.cad > 0.4 && u < 0.3) lookY = Math.sin((u / 0.3) * Math.PI) * 0.32 * this.lookSide * live;
        }
        // The cadence: a call every 1.4 s after the line is set; everyone on the line tenses.
        const c = this.cad - 1 - (this.side === 'def' ? 0.12 : 0);
        if (c > 0 && (set === 'line' || set === 'qbUnder')) {
          const ph = c % 1.4;
          if (ph < 0.3) dip = Math.sin((ph / 0.3) * Math.PI) * live;
        }
      }
      // Off the line the skill players never stand dead still: defensive backs chop their feet,
      // linebackers rock side to side reading the backfield, receivers bounce now and then.
      if (live > 0.01 && set !== 'line' && set !== 'qbUnder') {
        const z = this.seed * 40, tt = this.t;
        if (set === 'db') toes = Math.max(toes, (0.25 + 0.75 * Math.abs(Math.sin(tt * 6.5 + z))) * 0.45 * live);
        if (set === 'back' && this.side === 'def') { swayR += Math.sin(tt * 1.7 + z) * 0.05 * live; lookY += Math.sin(tt * 0.9 + z) * 0.16 * live; }
        if (set === 'skill') { const u = (tt * 0.36 + this.seed) % 1; if (u < 0.14) toes = Math.max(toes, Math.abs(Math.sin((u / 0.14) * Math.PI * 3)) * live); }
      }
      // (With a head to turn, it is the head that looks about, and the shoulders a little after it: all of
      // him went round like a figure on a pin, his feet with him over the grass. See rigdrive.js.)
      const headed = f.rig?.heads > 0;
      this.glance = headed ? lookY * 0.9 : 0;
      if (headed) lookY *= 0.15;
      const idle = this.idleLife(H, hard, run);
      if (headed) { this.glance += idle.look * 0.8; idle.yaw += idle.look * 0.2; } else idle.yaw += idle.look;
      // The lean of a start, a stop or a cut, and a heavy body's weight going from foot to foot.
      const give = (1 - hard) * (f.rig ? 1 : 1.25), tread = this.massK * Math.sin(ph) * 0.05 * run * (legless ? 0 : 1);
      const fly = this.flying(hard);
      f.pivot.rotation.set(pitch + rock + dip * 0.07 + idle.pitch + this.leanP.x * give * sole + this.stomp * 0.035 + E.pitch + fly.pitch, (f.rig ? 0 : this.fb.twist * 0.8) + sl * Math.sin(ph) * 0.32 + lookY + idle.yaw + E.yaw + fly.yaw,
        o[ROLL] * k + m * Math.sin(ph) * 0.1 + sl * Math.sin(ph + 0.8) * 0.06 + swayR + idle.roll + this.leanR.x * give + tread + E.roll + fly.roll, 'XZY');
      // Going over: one turn about the level axis across the way his head goes, whichever way that
      // is. He turns about his middle, not his feet: the legs go out from under a tackled man, and
      // it leaves him lying over the spot the simulation has him on, and getting up on it.
      let dx = 0, dz = 0;
      if (this.tilt > 1e-3) {
        const dove = this.diveK > this.fallK, lx = this.rolls ? this.over : dove ? 0 : this.fallX, lz = this.rolls ? 0 : dove ? 1 : this.fallZ, l = Math.hypot(lx, lz) || 1;
        const s2 = Math.sin(this.tilt / 2), Qf = this.qf ?? (this.qf = f.pivot.quaternion.clone());
        Qf.set((lz / l) * s2, 0, (-lx / l) * s2, Math.cos(this.tilt / 2));
        f.pivot.quaternion.premultiply(Qf);
        const reach = Math.sin(this.tilt) * (f.template?.height ?? H) * 0.5;
        dx = (-lx / l) * reach; dz = (-lz / l) * reach;
      }
      f.pivot.position.x = dx; f.pivot.position.z = dz;
      // A crouch lowers the hips, so the feet stay on the turf.
      const c = this.q.crouch, drop = f.rig ? (f.hipH ?? 0) * (1 - 0.5 * (Math.cos(0.55 * c) + Math.cos(0.3 * c))) : 0;
      if (f.feet) {
        // Feet set the height (rigdrive calls model3d.groundFeet once the bones are posed):
        // this is how high the lowest foot should be, and how much the feet decide it.
        this.air = Math.max(0, o[LIFT]) + hop + toes * H * 0.025 + Math.max(0, idle.lift - H * 0.01) + Math.max(0, E.lift);
        this.groundW = (1 - this.hoverW) * (1 - lying);
        // (With no legs of his own to fold, Mamoswine, he goes down into the grass on them.)
        if (belly > 0 && !f.rig?.legs) this.air -= belly * H * 0.13;
        f.pivot.position.y = this.air;
      } else { this.air = Math.max(0, o[LIFT]) + Math.max(0, E.lift); f.pivot.position.y = Math.max(0, o[LIFT]) - drop + hop + toes * H * 0.025 - dip * H * 0.02 + idle.lift + E.lift; }
      this.lieW = lying;
      // Breathing while standing (harder for a lineman in his stance, and deeper standing about
      // than set), squash and stretch while bounding.
      const breath = set === 'line' ? 0.03 : 0.018;
      const sy = 1 + Math.sin(this.t * (set === 'line' ? 2.8 : 2.3)) * (breath * this.w.stance + 0.03 * this.w.idle) * (1 - hard * 0.6) + m * (hs - 0.55) * 0.12 + idle.stretch + E.stretch;
      f.pivot.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
      // (Lying down, the turf is at his chest, his back or his side: he gives in that direction when he
      // comes down on it, and breathes in it.)
      if (E.squash) { const on = this.rolls || Math.abs(this.fallX) > 0.7 ? 'x' : 'z', n = clamp(1 - E.squash, 0.8, 1.1), P = f.pivot.scale; P[on] *= n; P.y /= Math.sqrt(n); P[on === 'x' ? 'z' : 'x'] /= Math.sqrt(n); }
      return;
    }
    if (!f?.bones) return;
    const bones = f.bones;
    for (const b of B) { const i = bi[b]; bones[b].rotation.set(o[i], o[i + 1], o[i + 2]); }
    const r = bones.root;
    r.rotation.set(o[PITCH], 0, o[ROLL], 'XZY');
    r.position.y = Math.max(0, o[LIFT]) / (f.group.scale.y || 1);
  }

  // In the air a body is steered with all of itself: nose down into its flight, rearing back to brake,
  // over on a wing through a turn, and never quite still. A floating one trails a little behind where it
  // is going. (These went through the softening the legs of the others need, and crossed the field like
  // boards, at the same nine degrees all the way.)
  flying(hard) {
    const F = this.fly, st = this.style, R = this.flyR ??= { pitch: 0, roll: 0, yaw: 0 }, on = (st === 'flyer' ? this.hoverW : st === 'floater' ? this.float ?? 1 : 0) * (1 - hard);
    if (on < 0.01) { F.pitch = F.roll = R.pitch = R.roll = R.yaw = 0; return R; }
    // (A long neck or a long tail makes a lot of a little pitch: Latias had her nose in the grass.)
    const T = this.fig?.template, long = T ? clamp((1.15 * T.height) / T.depth, 0.45, 1) : 1;
    const dt = this.dt, wing = (st === 'flyer' ? 1 : 0.6) * long, sf = Math.min(1, this.sf ?? 0), brake = clamp((-this.af - 5) / 12, 0, 1), t = this.t, z = this.seed * 17, sway = this.still ? 0 : 1;
    F.pitch += (((0.27 * sf * this.w.run * clamp(this.ahead, -0.5, 1)) * (1 - brake) - 0.3 * brake) * wing - F.pitch) * (1 - Math.exp(-dt * 6));
    F.roll += (clamp(-(this.turn ?? 0) * (this.speed ?? 0) * 0.045 - this.aside * sf * 0.3, -0.5, 0.5) * wing - F.roll) * (1 - Math.exp(-dt * 6));
    R.pitch = (F.pitch + 0.03 * Math.sin(t * 1.3 + z) * sway) * on; R.roll = (F.roll + 0.05 * Math.sin(t * 1.7 + z) * sway) * on; R.yaw = 0.05 * Math.sin(t * 1.1 + z) * sway * on;
    return R;
  }

  // Standing about (after the whistle, while the next play is called): whole-body life big
  // enough to read from the stands, on top of the breathing and small gestures the bones get
  // (model3d.driveLimbs). The weight shifts from side to side, the body rises and settles with
  // each breath, and every few seconds the Pokémon does something with all of itself, picked
  // for how it moves: a two-legged one turns to look around, stretches up tall, bounces, nods
  // or rocks; a four-legged one looks, shakes itself off, bounces or nods; a legless one hops,
  // wiggles or looks; a flier or floater bobs, wiggles, looks, or spins right round.
  // Returns the pivot offsets (radians, yards, and a stretch on the scale).
  idleLife(H, hard, run) {
    const L = { yaw: 0, look: 0, roll: 0, pitch: 0, lift: 0, stretch: 0 };
    const k = this.w.idle * (1 - hard) * (1 - run);
    if (k < 0.01) return L;
    const z = this.seed * 40, t = this.t, st = this.style;
    L.roll = Math.sin(t * 0.9 + z) * (st === 'biped' ? 0.035 : 0.015) * k;
    L.lift = (0.5 + 0.5 * Math.sin(t * 2.2 + z)) * H * 0.008 * k;
    const G = idleGesture(t, this.seed, st);
    // (Asked for less motion, he breathes and shifts his weight, no more. And one who is being looked
    // over in the viewer does not spin right round by himself: turning him is for whoever looks.)
    if (!G || this.still || (this.posed && G.kind === 'spin')) return L;
    const u = G.u, e = Math.sin(Math.PI * u) ** 2, hold = Math.min(1, 2.2 * Math.sin(Math.PI * u)) * k;
    switch (G.kind) {
      case 'look': L.look += G.side * 0.6 * hold; L.pitch -= 0.04 * hold; break;
      case 'stretch': L.stretch += 0.07 * e * k; L.pitch -= 0.1 * e * k; break;
      case 'bounce': L.lift += Math.abs(Math.sin(u * Math.PI * 3)) * H * 0.05 * k; break;
      case 'nod': L.pitch += Math.sin(u * Math.PI * 2) * 0.13 * k; break;
      case 'rock': L.roll += Math.sin(u * Math.PI * 4) * 0.08 * (1 - u) * k; break;
      case 'shake': L.roll += Math.sin(u * Math.PI * 12) * 0.13 * (1 - u) * k; L.yaw += Math.sin(u * Math.PI * 12 + 1) * 0.06 * (1 - u) * k; break;
      case 'hop': {
        // Crouch, spring up, squash on landing.
        if (u < 0.15) L.stretch -= Math.sin((u / 0.15) * Math.PI) * 0.06 * k;
        else if (u < 0.6) { const v = (u - 0.15) / 0.45; L.lift += Math.sin(v * Math.PI) * H * 0.14 * k; L.stretch += Math.sin(v * Math.PI) * 0.05 * k; }
        else if (u < 0.8) L.stretch -= Math.sin(((u - 0.6) / 0.2) * Math.PI) * 0.09 * k;
        break;
      }
      case 'wiggle': L.yaw += Math.sin(u * Math.PI * 6) * 0.2 * (1 - u) * k; L.roll += Math.sin(u * Math.PI * 6 + 1) * 0.05 * (1 - u) * k; break;
      case 'bob': L.lift += Math.sin(Math.PI * u) * H * 0.1 * k; break;
      // (Only from standing free. Broken off by a man running into him, it goes on to the nearer end of the
      // turn from there, not back through most of it from one frame to the next.)
      case 'spin': {
        const y = Math.PI * 2 * ease(u), S = this.whirl ??= { on: 0, y: 0 };
        if (u < 0.08) S.on = k > 0.9 ? 1 : 0;
        if (S.on === 1) { S.y = y; if (k < 0.9) S.on = y < Math.PI ? 2 : 3; }
        L.yaw += G.side * (S.on === 1 ? y : S.on === 2 ? S.y * k : S.on === 3 ? Math.PI * 2 - (Math.PI * 2 - S.y) * k : 0);
        if (S.on > 1 && k < 0.05) S.on = 0;
        break;
      }
      default: break;
    }
    return L;
  }

  get yawOffset() { return this.out[YAW]; }
  get lift() { return this.out[LIFT]; }
  get pitch() { return this.out[PITCH]; }
}
