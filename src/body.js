// Physical size of each species on the field, in yards. One place decides it, and the
// simulation, the formations, the renderer and the camera all read it:
//   cls:    the size class (small, medium, large, xl), from the Pokédex height and weight. A
//           football game needs readable bodies, not Pokédex scale: a Wailord is not drawn
//           fifteen yards long, it is an extra-large lineman.
//   height: how tall the model is drawn: about 1.15 yards for small, 1.6 medium, 2.15 large,
//           2.75 extra-large, so a Snorlax stands well over a Pikachu (size is the point of
//           the game), with a little spread inside each class. Formations space players by
//           what is drawn, so bigger bodies widen the line instead of piling into it.
//   r:      the gameplay collision capsule's radius. It is the body, not the wings or the tail:
//           the simulation spaces, blocks, tackles and separates bodies with it.
//   foot:   the drawn footprint, half extents to the side, the front and the back. The model
//           fitter (fitModel) guarantees the drawn model stays inside it, and once a model has
//           loaded its real measured extents replace the estimate (setMeasured), so formations
//           space players by what is actually drawn.
import { PLAYERS } from './ratings.js';

const cache = new Map();

export const SIZE_CLASSES = {
  small: { name: 'Small', height: 1.15, r: 0.38 },
  medium: { name: 'Medium', height: 1.6, r: 0.47 },
  large: { name: 'Large', height: 2.15, r: 0.58 },
  xl: { name: 'Extra large', height: 2.75, r: 0.72 },
};
const ORDER = ['small', 'medium', 'large', 'xl'];
// Size score: doubling the height counts one, doubling the weight about a third of that.
// The thresholds split the playable pool about 25 / 35 / 25 / 15.
const EDGES = [1.3, 2.6, 3.7];
export function sizeScore(m, kg) { return Math.log2(Math.max(0.1, m) / 0.4) + 0.35 * Math.log2(Math.max(0.1, kg) / 20); }

// How far the drawn model may reach past the capsule: the core of the body (the middle of its
// mass, see fitModel) to the sides and front to back, and the tips of wings, arms and tails.
export const CORE_SIDE = 1.35, CORE_DEPTH = 1.6;
export const TIP_SIDE = 1.9, TIP_DEPTH = 2.3;
// A model is never shrunk below this share of its class height to fit, so it stays
// recognizable (scaling is uniform, apart from the few GIRTH bodies below), unless that would
// still spread it past TIP_HARD times the tip limits.
export const MIN_FIT = 0.8;
const TIP_HARD = 1.8;

// Bodies the uniform fit draws far too thin: a serpent standing as tall as a lineman is a
// rope. These are drawn wider and deeper than their height alone gives (sides and front to
// back by this factor, the height unchanged).
const GIRTH = { 497: 2.6 };

export function bodyOf(id) {
  let b = cache.get(id);
  if (b) return b;
  const P = PLAYERS[id];
  const m = P ? P.height / 10 : 1.2, kg = P ? P.weight / 10 : 60;
  const score = sizeScore(m, kg);
  const i = score < EDGES[0] ? 0 : score < EDGES[1] ? 1 : score < EDGES[2] ? 2 : 3;
  const cls = ORDER[i], C = SIZE_CLASSES[cls];
  // Position inside the class (-0.5 .. 0.5), for a little spread.
  const lo = i ? EDGES[i - 1] : EDGES[0] - 1.6, hi = i < 3 ? EDGES[i] : EDGES[2] + 1.8;
  const u = Math.max(-0.5, Math.min(0.5, (score - lo) / (hi - lo) - 0.5));
  const height = C.height * (1 + u * 0.18);
  const r = C.r * (1 + u * 0.1);
  // Until the model is measured, the footprint is the most the fitter lets it reach.
  b = { id, cls, height, r, kg, m, foot: { side: r * TIP_SIDE, front: r * TIP_DEPTH, back: r * TIP_DEPTH }, girth: GIRTH[id] ?? 1, measured: false };
  cache.set(id, b);
  return b;
}

// The renderer reports a model's real drawn extents once it has loaded (half extents in
// yards: to the side, in front of the body center and behind it).
export let measureVersion = 0;
export function setMeasured(id, side, front, back) {
  const b = bodyOf(id);
  b.foot = { side, front, back };
  if (!b.measured) measureVersion++;
  b.measured = true;
}

// How far the bulk of a long body reaches ahead of its middle and behind it (tenths of a yard; the
// middle 80% of the drawn model, halved, as the animation lab measures it). Bodies about as round as
// their capsule (not a third longer than that) are left out. The measured footprint above is only
// known where the models are drawn; this is written down so that a server and a replay give a
// Hippowdon the same room as the page does.
const LONG = {
  24: [321],
  22: [382],
  20: [982],
  19: [87, 130, 713],
  18: [890],
  17: [250, 350, 902],
  16: [245, 384, 844],
  15: [208, 383, 452, 717, 975],
  14: [24, 450, 469, 847],
  13: [226, 381, 639, 911, 984],
  12: [162, 206, 336, 473, 646, 799, 804, 828, 966, 980, 1003, 1020],
  11: [373, 699, 896, 1002],
  10: [134, 367, 483, 702, 750, 791, 834, 888, 1005, 1007, 1008, 1021],
  9: [59, 80, 128, 131, 323, 324, 340, 357, 380, 411, 485, 626, 638, 643, 697, 770, 784, 941],
  8: [3, 22, 38, 53, 119, 142, 171, 232, 243, 264, 286, 365, 424, 488, 526, 558, 604, 618, 735, 738, 746, 752, 880, 916, 943, 967, 973, 978, 1001],
  7: [101, 168, 203, 211, 219, 368, 369, 400, 417, 435, 468, 508, 518, 581, 628, 642, 693, 748, 832],
  6: [135, 136, 205, 303, 617, 641, 771, 820, 927, 985],
  5: [51, 213, 291, 480, 492, 596, 632, 826, 842, 871, 945, 1004],
};
const HALF = new Map(Object.entries(LONG).flatMap(([k, ids]) => ids.map((id) => [id, k / 10])));
export const halfLength = (id) => HALF.get(id) ?? bodyOf(id).r;

// Fit a model to its body. Takes the model's rest-pose extents (in model units):
//   h:     height of the body (feet to the top of the head, ignoring the last few percent of
//          spikes, antennae and wing tips above it)
//   core:  half extents of the middle of the mass { side, front, back }
//   tips:  half extents of everything { side, front, back }, and how much of what is behind is only
//          a tail
// and returns the uniform scale: the class height, shrunk if the core would spill past the
// capsule or the wings and tail past their allowance, never below MIN_FIT of the height.
export function fitModel(B, h, core, tips) {
  const full = B.height / Math.max(1e-6, h);
  let s = full;
  const lim = (ext, max) => { if (ext * s > max) s = max / ext; };
  lim(core.side, B.r * CORE_SIDE);
  lim(Math.max(core.front, core.back), B.r * CORE_DEPTH);
  lim(tips.side, B.r * TIP_SIDE);
  lim(Math.max(tips.front, tips.back), B.r * TIP_DEPTH);
  s = Math.max(s, full * MIN_FIT);
  // But never a body a whole formation wide (Kyogre's fins, Wailord, a lying Steelix): past
  // this the model shrinks after all, down to half its class height at the least (less for one as
  // flat as a plate: Stunfisk covered six yards of turf at a foot and a half high).
  const hard = TIP_HARD * B.r, flat = Math.min(1, Math.max(0.25, (2.6 * h) / Math.max(1e-6, tips.side)));
  // (A thin tail trails out behind him and is in nobody's way: it takes a quarter of his height at the
  // most, or a Salamence stands lower than a Jolteon. The longer he is without it, the more: a body
  // twice as long as it is tall is big enough at 70%.)
  const tail = full * Math.min(0.75, Math.sqrt(h / Math.max(1e-6, tips.front + tips.back - (tips.tail ?? 0))));
  s = Math.min(s, hard * TIP_SIDE / Math.max(1e-6, tips.side), hard * TIP_DEPTH / Math.max(1e-6, tips.front), Math.max(hard * TIP_DEPTH / Math.max(1e-6, tips.back), tail));
  return Math.max(s, full * 0.5 * flat);
}

// The older box-only fit, for the generated figures (their sprite bodies have no appendages
// to tell apart): w across, h up, d front to back.
export function fitScale(B, w, h, d) {
  return fitModel(B, h, { side: w / 2, front: d / 2, back: d / 2 }, { side: w / 2, front: d / 2, back: d / 2 });
}
