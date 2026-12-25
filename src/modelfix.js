// Per-species corrections for the 3D models that the general fixes in model3d.js cannot work
// out on their own. Each entry, by Pokédex number:
//   hide:  meshes to leave out, by mesh or material name (effects the export carries as part of the body:
//          Quaquaval's column of water, Skeledirge's stream of fire, Marshadow's shadow;
//          props: Conkeldurr's concrete pillars, which stood apart and held its arms out,
//          Delphox's wand, which floated beside it; the rock Turtonator is posed on, and the
//          stone statue inside Darmanitan, its other form; the fist Pyukumuku puts out of its
//          mouth, and Serperior's vines, held straight ahead of it all game; Meowscarada's flower,
//          which hung in the air a yard behind it and counted for its middle; and what others were
//          held up on, their feet in the air: Greedent's string of berries, the bird of fire under
//          Skeledirge, Decidueye's arrow)
//   loose: the same for a prop that is part of the body's mesh: which of its separate pieces to
//          cut out, by the box of the piece in fractions of the model's (lo and hi corners).
//          Hypno's pendulum and Passimian's berry, which they stood on, Alakazam's spoons and
//          the blades lying at Iron Valiant's feet: with nobody's hand on them they hung in the
//          air or were dragged along by a leg
//   rot:   [x, y, z] radians to stand up a model exported lying down (Sawk, Quaquaval)
//   clips: false to ignore the model's own clips (Marshadow's idle throws its body out of
//          shape, Vaporeon's is a somersault)
//   trail: meshes that may dip into the turf: the swords in Chien-Pao's mouth hang lower than its
//          paws, and held it a yard over the ground for its whole run
//   gaits: false to ignore only its own walk and run (Kingambit glides over the turf in his, on
//          legs that do not move); it stands and cheers with its own clips
//   bones: false to drop a skeleton the skin does not match and build a new one (Buzzwole)
//   body:  how the body moves (rigdrive.js, bodyStyle), where its shape says something else.
//          'quad' for a four-legged body the rig reads as two-legged (its front legs hidden
//          under fur or a shell, or rigged level with the hind ones): Mamoswine, Suicune,
//          Espeon, Terrakion. Found with the animation lab's audit (test/animaudit.mjs).
//          'flyer' and 'floater' for bodies modelled in the air, with nothing to stand on.
//   arms:  false when the widest part of the body is not a pair of arms (Cinccino's ears, the
//          rubbish hanging off Garbodor), so that it is not hung at its sides and swung, and for
//          claws that would sweep the turf (Clawitzer's, Guzzlord's, Crustle's); 'hang'
//          for real ones that are wider than any (Darmanitan's stuck out at its sides all game,
//          Tangrowth stood on its vines as on stilts)
//   legs:  where the four legs of a bare mesh stand, measured by hand, for the bodies whose legs
//          cannot be told from the rest by their shape (Mamoswine's tusks reach the ground like
//          legs, Hippowdon's belly nearly does, Torkoal's legs come out from under its shell,
//          Bastiodon's chin hangs between them): see planned() in autorig.js. For a body on two
//          legs (Cinccino's stand close together, Iron Valiant's inside a skirt of blades), x, r
//          and top as there and z, how far in front of its middle they are, all in body heights;
//          false for what only looks like a pair of legs (Whiscash's whiskers, Jellicent's arms).
const QUAD = [3, 196, 245, 264, 373, 411, 450, 473, 503, 545, 596, 626, 639, 980, 990, 1008];
export const FIX = {
  65: { loose: (lo, hi) => lo.y > 0.1 && hi.y < 0.16 },
  97: { loose: (lo, hi) => hi.y < 0.27 && lo.x > 0.4 && hi.x < 0.6 },
  244: { rot: [0, -0.75, 0], body: 'quad' },
  286: { rot: [0, 0.774, 0] },
  340: { legs: false },
  534: { hide: /Cylinder/ },
  555: { hide: /Standby/, arms: 'hang', legs: { x: 0.43, r: 0.14, top: 0.2, z: -0.34 } },
  569: { legs: false, arms: false },
  573: { legs: { x: 0.06, r: 0.09, top: 0.18, z: 0.22 }, arms: false },
  593: { legs: false },
  618: { bones: false, legs: false, arms: false },
  655: { hide: /Stick/ },
  766: { loose: (lo, hi) => hi.y < 0.2 && lo.z > 0.8 },
  776: { hide: /ground/, rot: [0, -2.6, 0] },
  945: { rot: [Math.PI / 2, 0, 0] },
  1005: { body: 'flyer' },
  795: { rot: [0, -2.214, 0] },
  865: { legs: { x: 0.06, r: 0.07, top: 0.14, z: -0.08 } },
  1007: { rot: [0, Math.PI / 2, 0] },
  162: { body: 'quad' },
  424: { arms: false, legs: { x: 0.1, r: 0.06, top: 0.24, z: 0.64 } },
  465: { arms: 'hang' },
  467: { arms: false },
  497: { hide: /Vine/ },
  632: { rot: [0, Math.PI, 0], body: 'quad' },
  134: { clips: false },
  348: { body: 'biped' },
  452: { clips: false },
  646: { rot: [-0.45, 0, 0], body: 'biped' },
  771: { hide: /^Object_[68]$/ },
  693: { arms: false },
  799: { arms: false },
  558: { arms: false, body: 'quad' },
  925: { legs: false, arms: false },
  983: { gaits: false },
  1002: { hide: /^Object_2[135]$/, trail: /^Object_1[3579]$/ },
  1018: { gaits: false },
  1006: { loose: (lo, hi) => hi.y < 0.2 && lo.z > 0.7, legs: { x: 0.04, r: 0.08, top: 0.45, z: 0.08 } },
  539: { rot: [0, -Math.PI / 2, 0] },
  794: { bones: false },
  802: { hide: /^Object_7$/, clips: false },
  724: { hide: /^Object_17$/ },
  820: { hide: /^BodyC00Vco$/ },
  908: { hide: /^Object_(9|11|13)$/ },
  911: { hide: /^Object_21[02]$/ },
  914: { hide: /gel_mesh/, rot: [Math.PI / 2, 0, 0] },
};
// Never on their feet, though they have some: butterflies, a bat, a ray, the lake spirits, a snow
// crystal. On foot they ran along the turf on legs that hardly reach it.
const ALOFT = [12, 169, 226, 267, 414, 480, 481, 482, 561, 615, 635, 666];
for (const id of QUAD) FIX[id] = { ...FIX[id], body: 'quad' };
for (const id of ALOFT) FIX[id] = { ...FIX[id], body: 'flyer' };
FIX[473].legs = { x: 0.32, r: 0.19, top: 0.3, back: 0.163, front: 0.532, head: 0.69 };
FIX[450].legs = { x: 0.34, r: 0.22, top: 0.3, back: 0.262, front: 0.567, head: 0.71 };
FIX[324] = { body: 'quad', legs: { x: 0.41, r: 0.17, top: 0.4, back: 0.214, front: 0.592, head: 0.76 } };
FIX[389] = { body: 'quad', legs: { x: 0.2, r: 0.13, top: 0.27, back: 0.4, front: 0.707, head: 0.84, tail: 0.26 } };
FIX[411].legs = { x: 0.32, r: 0.17, top: 0.25, back: 0.326, front: 0.634, head: 0.73, tail: 0.17 };
FIX[990].legs = { x: 0.36, r: 0.11, top: 0.42, back: 0.43, front: 0.59, head: 1.3 };
FIX[492] = { body: 'quad', legs: { x: 0.18, r: 0.1, top: 0.15, back: 0.36, front: 0.72, head: 1.3 } };
FIX[526] = { body: 'quad', legs: { x: 0.29, r: 0.21, top: 0.32, back: 0.21, front: 0.785, head: 1.3 } };
