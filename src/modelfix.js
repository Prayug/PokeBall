// Per-species corrections for the 3D models that the general fixes in model3d.js cannot work
// out on their own. Each entry, by Pokédex number:
//   hide:  meshes to leave out, by mesh or material name (effects the export carries as part of the body:
//          Quaquaval's column of water, Skeledirge's stream of fire, Azumarill's glow, a shell of
//          black spikes, Zarude's vines on their way to a wall, Runerigus's tail, laid out in a loop
//          on the turf beside it;
//          props: Conkeldurr's concrete pillars, which stood apart and held its arms out,
//          Delphox's wand, which floated beside it; the rock Turtonator is posed on, and the
//          stone statue inside Darmanitan, its other form; the fist Pyukumuku puts out of its
//          mouth, and Serperior's vines, held straight ahead of it all game; Meowscarada's flower,
//          which hung in the air a yard behind it and counted for its middle; Minior's crumbs, laid
//          out in a row on the turf; and what others were
//          held up on, their feet in the air: Greedent's string of berries, the bird of fire under
//          Skeledirge, Decidueye's arrow, the long chains of Fezandipiti's attack; and one of the two pairs
//          of wings that some birds carry, open and folded, both drawn at once: Talonflame, Corviknight,
//          Flamigo; the crumbs before Vivillon, Eldegoss and Archaludon, the bouquet that lay beside Magearna
//          and pushed her off her spot; and, on Magearna and Tinkaton, the coarser copies of the same skin)
//   loose: the same for a prop that is part of the body's mesh: which of its separate pieces to
//          cut out, by the box of the piece in fractions of the model's (lo and hi corners).
//          Hypno's pendulum and Passimian's berry, which they stood on, Alakazam's spoons and
//          the blades lying at Iron Valiant's feet: with nobody's hand on them they hung in the
//          air or were dragged along by a leg; Oranguru's fan, which stood on his head like a feather,
//          and Politoed's tongue, a yard of it straight out of his mouth all game
//   solid: materials whose texture is mostly clear and that are drawn solid all the same, by name:
//          the skin itself round the eyes of Farfetch'd, Seviper, Decidueye, Minior and Corviknight
//          (cut out, it left a hole in the face), and Ribombee's black eyes
//   cut:   the skin itself with a window in it, by name: drawn solid but for the clear part (Zygarde's
//          red core lies behind one)
//   rot:   [x, y, z] radians to stand up a model exported lying down (Sawk, Quaquaval) or turn round
//          one that does not face the way he runs (Runerigus backwards, Relicanth, Golurk and Dhelmise
//          sideways)
//   corners: false to leave out the colors on the corners of its meshes, which are no paint but
//          numbers for another engine's effects (the list PLAIN below)
//   tone:  how much brighter to paint it than its pictures say: Weezing's are nearly black, and
//          Polteageist's pale teapot was bottle green
//   blink: false for eyes that are drawn shut already (Sunflora's)
//   clips: false to ignore the model's own clips (Marshadow's idle throws its body out of
//          shape, Vaporeon's is a somersault)
//   trail: meshes that may dip into the turf: the swords in Chien-Pao's mouth hang lower than its
//          paws, and held it a yard over the ground for its whole run
//   gaits: false to ignore only its own walk and run (Kingambit glides over the turf in his, on
//          legs that do not move); it stands and cheers with its own clips
//   idle:  false to stand without its own idle, for one that walks off its spot in it, turns its back
//          or bows down to the turf (Victini, Scizor, Beedrill); 'still' to stand in the first
//          moment of it, for one that has no other upright pose (Flareon, Eelektross) or that sits down and
//          stretches in it, running, blocking and on the turf as well (Espeon); 'run' to stand
//          in the first moment of its run, and cheer from there (Gholdengo rides on his board of coins:
//          standing and cheering he hung in the air above it); radians to turn it by, for one that
//          stands about at a right angle to the way it runs (Chien-Pao).
//          The rig breathes and looks around for them, as it does for every model without a clip
//   pose:  bones to turn, [which, [x, y, z] radians about the model's axes, how long, how far to move it
//          along them, in its own units]: Comfey's chain
//          of flowers, a straight pole in the file, is rolled into its ring, and Marshadow's legs,
//          drawn out to twice his height, are his own again. And what a model holds straight out like
//          the arms of a signpost, for its skeleton to be tried on: Lopunny's ears hang, Sylveon's
//          ribbons trail along her sides, Victreebel's vine curls up behind him, Deoxys's feelers hang
//          beside his arms and Gogoat's vines, four yards of them, are back in his mane. And what stood in
//          the air apart from the body it belongs to: Kangaskhan's child is in her pouch, Komala hugs his
//          log, Tinkaton's hammer lies over her shoulder, and Regidrago's two jaws, one floating over him
//          and one under his feet, are the arms at his sides
//   mould: a function that moves the points of a bare mesh modelled in a shape it cannot play in
//          (Salazzle, flat on her belly like a lizard on a wall; the ends of Cinccino's scarf)
//   glow:  materials that burn, by name, and in which colour: flames that came without their picture
//          and stood there as grey spikes (Charizard's tail, Blaziken's wrists)
//   coil:  false for a long body that is no snake: Melmetal, Cofagrigus and Kommo-o were wound up
//   both:  drawn from both sides (the list BOTH below)
//   bones: false to drop a skeleton the skin does not match and build a new one (Buzzwole)
//   body:  how the body moves (rigdrive.js, bodyStyle), where its shape says something else.
//          'quad' for a four-legged body the rig reads as two-legged (its front legs hidden
//          under fur or a shell, or rigged level with the hind ones): Mamoswine, Suicune,
//          Espeon, Terrakion. Found with the animation lab's audit (test/animaudit.mjs).
//          'flyer' and 'floater' for bodies modelled in the air, with nothing to stand on, and
//          'hopper' for Wobbuffet, who stands on four stumps, psychic or not, and for Victreebel,
//          whose two leaves are no legs.
//   arms:  false when the widest part of the body is not a pair of arms (Cinccino's ears, the
//          rubbish hanging off Garbodor, the candle arms of Chandelure, whose flames pointed at
//          the turf), so that it is not hung at its sides and swung, and for
//          claws that would sweep the turf (Clawitzer's, Guzzlord's, Crustle's); 'hang'
//          for real ones that are wider than any (Darmanitan's and Regigigas's stuck out at their
//          sides all game, Tangrowth stood on its vines as on stilts). For arms that a bare mesh
//          holds straight out, measured by hand: how far out they begin (w), how high (y), how
//          thick (half) and how far they reach, all in body heights; and aim, where the upper arm
//          and the forearm are held, [out, up, forward] each: Crabominable's fists were a barbell
//          four yards wide; and one, for a fist as thick as the arm is long, which has no elbow in it
//   wings: true for one that beats what others have for arms and is no bird (Roaring Moon)
//   legs:  where the four legs of a bare mesh stand, measured by hand, for the bodies whose legs
//          cannot be told from the rest by their shape (birds modelled in flight, their tails down
//          between their feet: Honchkrow, Swanna, Mandibuzz; Mamoswine's tusks reach the ground like
//          legs, Hippowdon's belly nearly does, Torkoal's legs come out from under its shell,
//          Bastiodon's chin hangs between them): see planned() in autorig.js. For a body on two
//          legs (Cinccino's stand close together, Iron Valiant's inside a skirt of blades), x, r
//          and top as there, z, how far in front of its middle they are, and tail, how far behind
//          it the tail begins (Ambipom's two, with a hand on each), all in body heights;
//          false for what only looks like a pair of legs (Whiscash's whiskers, Jellicent's arms), also in a
//          skeleton that comes with the model (Toxapex's spikes, Wo-Chien's leaves).
//   head,  false for a bare mesh that is all of one piece up there (a fish: Sharpedo, Lumineon and Wishiwashi
//   tail:  nodded with half of a fin), or that has no tail (one of Probopass's three little noses)
//   limp:  what gives way when he goes down and does not count for how he comes to lie (nor, for one without
//          legs, for how he stands): bones by name, or a function of a point of him as he stands, in body
//          heights (the head has the higher y, the back the lower z), for a part that has no bone of its own
//   rim:   the share of his skin at the front and at the back that does not count for the middle he stands
//          on, where a tenth is too little (the star at the end of Dedenne's tail holds more than that)
//   falls: how he goes down, where his shape alone says something else (restOf in model3d.js, anim3d.js):
//          'side' for one who lies lowest on his side whichever way he is hit (a fish, a snail shell),
//          'flat' for one who is no lower than on his own feet, and only folds up under himself.
const QUAD = [3, 196, 245, 264, 373, 411, 450, 473, 503, 545, 596, 626, 639, 980, 990, 1008];
const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Salazzle, modelled flat like a lizard on a wall: legs straight out to the sides, tail straight down.
// The legs are turned down from the hip and the feet to the front, the tail goes back in a bow.
function salazzle(p) {
  const x = Math.abs(p.x), side = Math.sign(p.x) || 1, turn = (a, b, by) => [a * Math.cos(by) - b * Math.sin(by), a * Math.sin(by) + b * Math.cos(by)];
  if (x > 0.04 && p.y < 0.22 && p.y > -0.02 && p.z > -0.06) {
    const leg = 1.15 * ease(0.04, 0.09, x), foot = ease(0.25, 0.31, x); let [u, y, z] = [x - 0.28, p.y - 0.06, p.z - 0.08];
    [z, u] = turn(z, u, 0.95 * foot); [u, y] = turn(u, y, 0.98 * foot); [u, y] = turn(u + 0.23, y - 0.06, -leg);
    [u, z] = turn(u - 0.039, z, 1.6 * foot);
    p.set(side * (u + 0.089), y + 0.12, z + 0.08);
  } else if (p.y < 0.05 && x < 0.1) {
    const d = 0.05 - p.y, R = 0.115, by = Math.min(1.85, d / R), on = d - by * R, e = p.z + 0.02;
    p.y = 0.05 - R * Math.sin(by) - on * Math.cos(by) - e * Math.sin(by); p.z = -0.02 - R * (1 - Math.cos(by)) - on * Math.sin(by) + e * Math.cos(by);
  }
}
// The two ends of Cinccino's scarf stood straight out behind it, twice as wide as it is tall. They
// turn back in a bow and hang down a little.
function cinccino(p) {
  const on = Math.abs(p.x) - 1.2, side = Math.sign(p.x);
  if (on <= 0 || p.y > 2.45 || p.z > -0.9) return;
  const R = 1.3, by = Math.min(1.15, on / R), past = on - by * R, e = p.z + 1.7;
  p.set(side * (1.2 + R * Math.sin(by) + past * Math.cos(by) + e * Math.sin(by)), p.y - 0.25 * Math.max(0, on - 0.3), -1.7 - R * (1 - Math.cos(by)) - past * Math.sin(by) + e * Math.cos(by));
}
// A turn (pose, below) for a bone on the left and the same one mirrored for its twin on the right.
const pair = (left, [x, y, z], size) => [[new RegExp(left), [x, y, z], size], [new RegExp(left.replace('L', 'R')), [x, -y, -z], size]];
export const FIX = {
  6: { glow: { Material_15: '#ff6a1c', Material_16: '#ffc24a' } },
  65: { loose: (lo, hi) => lo.y > 0.1 && hi.y < 0.16 },
  71: { body: 'hopper', pose: [[/Tail01/, [-1, 0, 0], [0.7, 0.7, 0.7]], [/Tail0[5-9]|Tail1\d/, [0.45, 0, 0]], ...pair('_LThigh$', [0, 0, 0.16])] },
  83: { solid: /^material$/ },
  115: { pose: [[/^(Hips|Spine)B$/, [0, 0, 0], null, [0, 0, -1.25]]] },
  186: { loose: (lo, hi) => hi.z - lo.z > 0.6 && hi.y - lo.y < 0.3 },
  97: { loose: (lo, hi) => hi.y < 0.27 && lo.x > 0.4 && hi.x < 0.6 },
  110: { tone: 2.6 },
  855: { tone: 2 },
  184: { hide: /TailGlow/ },
  192: { blink: false },
  202: { body: 'hopper' },
  244: { rot: [0, -0.75, 0], body: 'quad' },
  257: { glow: { 'Material #28': '#ff6a1c', 'Material #29': '#ffc24a' } },
  286: { rot: [0, 0.774, 0] },
  336: { solid: /^(material|Body)$/ },
  340: { legs: false },
  357: { rot: [0, 0.54, 0] },
  369: { rot: [0, -Math.PI / 2, 0] },
  386: { clips: false, pose: [...pair('^trLFeeler[AB]1$', [0, 0, -1.15]), ...pair('^trLFeelerA[3-9]$', [0.1, 0, -0.06]), ...pair('^trLFeelerB[3-9]$', [-0.12, 0, -0.02])] },
  428: { pose: [...pair('^LEar1', [0, 0, -0.1]), ...pair('^LEar[2-4]', [0.12, 0, -0.27])] },
  430: { legs: { x: 0.11, r: 0.12, top: 0.22, z: 0.02 } },

  486: { arms: 'hang' },
  503: { rot: [0, Math.PI / 2, 0] },
  534: { hide: /Cylinder/ },
  555: { hide: /Standby/, arms: 'hang', legs: { x: 0.43, r: 0.14, top: 0.2, z: -0.34 } },
  563: { coil: false, arms: { w: 0.25, y: 0.45, reach: 1.77, aim: [[0.38, 0.5, -0.78], [0, -0.32, 0.95]] } },
  581: { legs: { x: 0.065, r: 0.09, top: 0.17, z: -0.1 } },
  630: { legs: { x: 0.07, r: 0.09, top: 0.16, z: 0 } },
  569: { legs: false, arms: false },
  573: { mould: cinccino, legs: { x: 0.06, r: 0.09, top: 0.18, z: 0.22 }, arms: false },
  593: { legs: false },
  618: { bones: false, legs: false, arms: false },
  623: { rot: [0, -Math.PI / 2, 0] },
  655: { hide: /Stick/ },
  663: { hide: /WingsClosed/ },
  666: { hide: /Particles/ },
  671: { hide: /Vines/ },
  673: { pose: [[/^[LR]FeelerC01/, [0, 0, 0], [0.02, 0.02, 0.02]]] },
  700: { pose: [...pair('^LFeelerH1', [0, 0.95, 0], [0.8, 0.8, 0.8]), ...pair('^LFeelerH3', [0, 0.35, -0.4]), ...pair('^LFeelerH6', [0, 0, 0.6]), [/^LFeelerC1/, [0, 3.6, 0.7]], [/^LFeelerB1/, [0, 0.75, 0.05]]] },
  718: { cut: /^body_01$/ },
  719: { hide: /^Diancie_6$/ },
  740: { arms: { w: 0.55, y: 0.47, reach: 1.22, aim: [[0.3, -0.3, 0.9], [-0.35, -0.05, 0.94]] } },
  758: { glow: { fire_a: '#ff4fa8', fire_b: '#ff4fa8' }, mould: salazzle, legs: { x: 0.13, r: 0.15, top: 0.37, z: 0.26 } },
  764: { pose: [[/^Feeler\d\d_/, [0, 0, Math.PI / 9]], [/^Feeler01_/, [0, 0, -1.75]], [/^Feeler01_/, [-0.6, 0, 0]]] },
  765: { loose: (lo) => lo.y > 0.6 },
  766: { loose: (lo, hi) => hi.y < 0.2 && lo.z > 0.8 },
  774: { solid: /^Body$/, hide: /^Object_(2[3579]|3[1357])$/ },
  775: { pose: [[/^FeelerA1_/, [0, 0, 0], null, [0, 0.07, -0.1]]] },
  776: { hide: /ground/, rot: [0, -2.6, 0] },
  899: { rot: [0, -0.35, 0] },
  849: { rot: [0, -0.85, 0] },
  781: { rot: [0, Math.PI / 2, 0] },
  784: { coil: false },
  809: { rot: [0, -Math.PI / 2, 0], coil: false, arms: { w: 0.32, y: 0.74, half: 0.25, reach: 1.25, aim: [[0.74, -0.6, 0.15], [-0.1, -0.72, 0.68]] } },
  867: { hide: /^Object_(69|7[258]|8[147]|9[0369]|1[0-3]\d|14[01])$/, rot: [0, Math.PI, 0], arms: { aim: [[0.55, -0.45, -0.6], [0.05, -0.3, 0.95]] } },
  892: { rot: [0, -0.42, 0] },
  893: { hide: /^Object_(27[0248]|280)$/ },
  900: { rot: [0, 0.3, 0], body: 'biped' },
  903: { rot: [0, 0.68, 0] },
  945: { rot: [Math.PI / 2, 0, 0], arms: 'hang' },
  982: { rot: [0, Math.PI / 2, 0] },
  1025: { loose: (lo, hi) => hi.x < 0.32 },
  1005: { body: 'flyer', wings: true },
  795: { rot: [0, -2.214, 0] },
  865: { legs: { x: 0.06, r: 0.07, top: 0.14, z: -0.08 } },
  1007: { rot: [0, Math.PI / 2 + 0.33, 0] },
  1008: { rot: [0, 1.25, 0] },
  162: { body: 'quad' },
  424: { arms: false, legs: { x: 0.1, r: 0.06, top: 0.24, z: 0.64, tail: 0.42 } },
  465: { arms: 'hang' },
  467: { arms: false },
  497: { hide: /Vine/ },
  632: { rot: [0, Math.PI, 0], body: 'quad' },
  134: { clips: false },
  348: { idle: false, body: 'biped' },
  452: { clips: false },
  646: { rot: [-0.45, 0, 0], body: 'biped' },
  771: { hide: /^Object_[68]$/ },
  609: { arms: false },
  693: { arms: false },
  799: { arms: false },
  558: { arms: false, body: 'quad' },
  925: { legs: false, arms: false },
  983: { gaits: false },
  1002: { hide: /^Object_2[135]$/, trail: /^Object_1[3579]$/, idle: -1.33 },
  15: { idle: false },
  136: { idle: 'still' },
  196: { idle: 'still' },
  212: { idle: false },
  392: { idle: false },
  429: { idle: false },
  471: { idle: false, rot: [0, 0.35, 0] },
  472: { idle: false },
  494: { idle: false },
  604: { idle: 'still' },
  847: { idle: false },
  1018: { gaits: false, hide: /effect_b/ },
  1006: { loose: (lo, hi) => hi.y < 0.2 && lo.z > 0.7, legs: { x: 0.04, r: 0.08, top: 0.45, z: 0.08 } },
  539: { rot: [0, -Math.PI / 2, 0] },
  794: { bones: false },
  802: { clips: false, pose: [[/^LThigh/, [0, 0.5, 0], [1, 0.45, 1]], [/^RThigh/, [0, -0.5, 0], [1, 0.45, 1]]] },
  724: { hide: /^Object_17$/, solid: /^material$/ },
  743: { solid: /^Material\.018$/ },
  801: { hide: /^Object_([6-9]|11|3[4-9]|[4-7]\d)$/ },
  820: { hide: /^BodyC00Vco$/ },
  823: { hide: /^pm0920_00_00_[LR]BodyBSkin/, solid: /^Eye$/ },
  830: { hide: /^Object_(19|2[0235689]|3[1245])$/ },
  895: { pose: [[/^FeelerB1_/, [Math.PI / 2, 0, Math.PI / 2], null, [-1.61, 0, 0.3]], [/^FeelerA1_/, [Math.PI / 2, 0, Math.PI / 2], null, [1.73, 3.77, 0.42]]] },
  908: { hide: /^Object_(9|11|13)$/ },
  911: { hide: /^Object_21[02]$/ },
  914: { hide: /gel_mesh/, rot: [Math.PI / 2, 0, 0] },
  959: { hide: /^Object_(1[0149]|2[0237]|3[35]|4[0134])$/, pose: [[/^feeler_01_/, [-0.6, 0, 0], null, [0.47, 0, 4.49]]], limp: /^feeler_0/ },
  973: { hide: /^Object_81[04]$/ },
  1000: { idle: 'run' },
  // (Both stand on the whole of their underside. Read as bodies on two legs they stood up on the front edge of it.)
  748: { legs: false, arms: false, body: 'hopper' },
  1001: { legs: false, body: 'serpent' },
  1016: { hide: /_Chain[AB]Skin/ },
};
// Never on their feet, though they have some: butterflies, a bat, a ray, the lake spirits, a snow
// crystal, Dragapult. On foot they ran along the turf on legs that hardly reach it.
const ALOFT = [12, 169, 226, 267, 414, 480, 481, 482, 561, 615, 635, 666, 887];
// Drawn from both sides, for a wing or a fin that is a single sheet (Beedrill had wings only when
// seen from behind) and for bodies with parts wound the wrong way round (Registeel's face, Durant).
const BOTH = [15, 226, 379, 392, 442, 609, 632, 778, 798, 800, 982];
// Painted by their pictures alone. (Multiplied with the numbers on their corners, Basculegion was neon
// green, Orbeetle's spots blue, Rillaboom's drumsticks pink, Appletun bluish and the white Abomasnow grey.)
const PLAIN = [460, 812, 826, 842, 902];
for (const id of PLAIN) FIX[id] = { ...FIX[id], corners: false };
// Rillaboom's two sticks hang on bones of their own and floated beside his hips whatever he did.
FIX[812] = { ...FIX[812], hide: /^Object_15$/ };
// The arm on Hatterene's hat gives way when she lies down (it held her up in the air like a tent pole).
FIX[858] = { ...FIX[858], limp: /^feeler_a_01$/ };
// (Nor Vileplume's flower, which is most of it: the rest was under the turf.)
FIX[45] = { ...FIX[45], limp: /^Head$/ };
// (Galvantula's legs, higher than its back, held it up when it lay down. A tail the
// skeleton has no bone for held Exploud, Watchog, Simisear and Cinccino up, on their backs, as did the long
// spike of Chesnaught's shell, Jirachi's ribbons, Pidgeot's crest and the wings of Beedrill.)
FIX[596] = { ...FIX[596], limp: (p) => Math.abs(p.x) > 0.32 };
FIX[18] = { ...FIX[18], limp: (p) => p.y > 0.9 && p.z < 0.15 };
FIX[15].limp = /^[LR]Feeler[AB]_/;
// (Salamence's legs have no bones above the foot, and counted as his belly: brought down he stood there on them.)
FIX[373] = { ...FIX[373], limp: (p) => p.y < 0.24 };
// (Muk's two arms are longer than he is high: he stood on his hands, the rest of him up in the air.)
FIX[89] = { ...FIX[89], limp: /^[LR](Arm|ForeArm|Hand|Finger)/ };
for (const [id, z] of [[295, -0.32], [352, -0.2], [378, -0.24], [385, -0.04], [505, -0.1], [514, -0.16], [573, 0.08], [652, -0.48]]) FIX[id] = { ...FIX[id], limp: (p) => p.z < z };
// (All of Froslass below the waist is a tail to the skeleton, and a tail gives way when a body gets up: she
// came up out of the turf from the neck down. Hers bears her.)
FIX[478] = { ...FIX[478], whole: true };
// (Dedenne stood a body length ahead of his own ring: the middle lay between him and his tail.)
FIX[702] = { ...FIX[702], rim: 0.15 };
const SIDE = [22, 119, 139, 279, 303, 319, 365, 487, 567, 571, 604, 746, 842, 867, 962, 973, 1000], FLAT = [168, 226, 468, 748, 770, 826, 1001];
for (const id of [...SIDE, ...FLAT]) FIX[id] = { ...FIX[id], falls: SIDE.includes(id) ? 'side' : 'flat' };
for (const id of BOTH) FIX[id] = { ...FIX[id], both: true };
for (const id of QUAD) FIX[id] = { ...FIX[id], body: 'quad' };
for (const id of ALOFT) FIX[id] = { ...FIX[id], body: 'flyer' };
FIX[473].legs = { x: 0.32, r: 0.19, top: 0.3, back: 0.163, front: 0.532, head: 0.69 };
FIX[450].legs = { x: 0.34, r: 0.22, top: 0.3, back: 0.262, front: 0.567, head: 0.71 };
FIX[324] = { body: 'quad', legs: { x: 0.41, r: 0.17, top: 0.4, back: 0.214, front: 0.592, head: 0.76 } };
FIX[389] = { body: 'quad', legs: { x: 0.2, r: 0.13, top: 0.27, back: 0.4, front: 0.707, head: 0.84, tail: 0.26 } };
FIX[411].legs = { x: 0.32, r: 0.17, top: 0.25, back: 0.326, front: 0.634, head: 0.73, tail: 0.17 };
FIX[990].legs = { x: 0.36, r: 0.11, top: 0.42, back: 0.43, front: 0.59, head: 1.3 };
FIX[492] = { body: 'quad', legs: { x: 0.18, r: 0.1, top: 0.15, back: 0.36, front: 0.72, head: 1.3 } };
// (Durant's hind body and feelers were taken for arms, and swung in rags.)
FIX[632].legs = { x: 0.57, r: 0.31, top: 0.42, back: 0.5, front: 0.74, head: 0.81 };
FIX[526] = { body: 'quad', legs: { x: 0.29, r: 0.21, top: 0.32, back: 0.21, front: 0.785, head: 1.3 } };
// (Furret's head was looked for on top of its back: the ears stayed behind when it looked up. Galvantula's
// legs had joints only up to the knee.)
FIX[162].legs = { x: 0.14, r: 0.12, top: 0.2, back: 0.6, front: 0.79, head: 0.86, tail: 0.5 };
FIX[596].legs = { x: 0.45, r: 0.15, top: 0.75, back: 0.55, front: 0.69, head: 0.74 };
// What was torn at every step because it was taken for arms: Lapras's and Gastrodon's backs, the hats of
// Breloom and Shiinotic, Sharpedo's jaws, Wormadam's cloak, Probopass's foot and Falinks's shields.
for (const id of [131, 286, 319, 413, 423, 476, 756, 870]) FIX[id] = { ...FIX[id], arms: false };
for (const id of [319, 457, 746]) FIX[id] = { ...FIX[id], head: false };
FIX[476].tail = false;
// And real arms, that took ears, hair, hips and legs along or left half of a claw behind. (Fists as thick
// as the arm is long, Exploud's, Grumpig's and Crawdaunt's, go in one piece: they turn at the shoulder.)
for (const [id, arms, legs] of [
  [202, { w: 0.3, y: 0.645, half: 0.07, reach: 0.58 }], [295, { w: 0.38, y: 0.61, half: 0.08, reach: 0.42, one: true }], [326, { w: 0.28, y: 0.58, half: 0.07, reach: 0.32, one: true }],
  [342, { w: 0.42, y: 0.42, half: 0.16, reach: 0.5, one: true }, { x: 0.25, r: 0.24, top: 0.16, z: -0.12 }], [505, { w: 0.12, y: 0.56, half: 0.05, reach: 0.42 }, { x: 0.09, r: 0.1, top: 0.19, z: 0.32 }],
  [514, { w: 0.17, y: 0.525, half: 0.03, reach: 0.62 }], [516, { w: 0.16, y: 0.56, half: 0.035, reach: 0.6 }],
]) FIX[id] = { ...FIX[id], arms, ...(legs && { legs }) };
// (Registeel's hands hang as low as his feet, and went with them.)
FIX[379] = { ...FIX[379], legs: { x: 0.14, r: 0.13, top: 0.24, z: 0 } };
