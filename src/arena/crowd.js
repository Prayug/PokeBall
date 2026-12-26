// The people in the stands. About eight thousand fans, each one card turned to the lens, drawn
// from a sheet of trainers and Pokémon painted once: trainers in their team's shirts, caps and
// scarves, each calm and on their feet, and Pokémon from the pictures the game carries. Which
// side a fan is on, how loud that side is, and the wave that runs round the ground from a big
// play are worked out in the shader, so eight thousand of them cost one draw call.
import * as THREE from 'three';
import { SPRITES } from '../sprites.js';
import { bodyOf } from '../body.js';
import { inkOn, kitOf, luma } from '../kits.js';
import { fitText } from '../kitdraw.js';
import { logoDataUrl } from '../logos.js';
import { FONT, ROUND, EDGES, canvas, rng, spot } from './shape.js';
import { seats, rowsOf } from './stands.js';
import { SHADE } from './light.js';

// The sheet: 16 by 10 cells, each a yard and a third wide and two yards tall.
const CW = 76, CH = 114, COLS = 16, ROWS = 10, K = CH / 2;
const TRAINERS = 40; // cells 0-39 are calm, 40-79 the same people on their feet
const POKE = 80, POKES = COLS * ROWS - POKE;
// These four bring a sign, held up once they are on their feet. What is on it is painted apart from
// the people (see letter()): each side has its own words in its own colors, for a good moment, for
// when the other side has the ball, and for a touchdown.
const HOLD = [4, 11, 17, 22], WORDS = 10, SIGN = [160, 58], SIGN_Y = 1.52;
const SAY = [
  (t) => [`GO ${t.abbr}`, 'LET\'S GO', 'BIG PLAY', t.name, 'KEEP GOING', '#1', 'WHAT A PLAY', 'LOUDER', 'OUR HOUSE', 'YES!'],
  (t) => ['DEFENSE', 'HOLD THEM', `GO ${t.abbr}`, 'NOT TODAY', 'STOP THEM', t.name, 'THE WALL', 'LOUDER', 'NO WAY', 'BALL!'],
  (t) => ['TOUCHDOWN', `GO ${t.abbr}`, 'SIX POINTS', 'YES!', t.name, 'END ZONE', 'WHAT A PLAY', '#1', 'LET\'S GO', 'SCORE!'],
];
// Who comes to the game: regulars everywhere, and the ones who live near each ground.
const REGULARS = [26, 36, 40, 45, 53, 57, 62, 68, 80, 94, 105, 107, 122, 136, 135, 143, 157, 181, 182, 184, 186, 192, 195, 202, 210, 217, 241, 242, 272, 286, 297, 311, 312, 327, 352, 392, 417, 428, 448, 463, 531, 547, 573, 675, 702, 760, 775, 777, 815, 820, 877, 908, 911, 914, 923];
const LOCALS = {
  classic: [128, 149, 295, 398, 508, 626, 652, 658, 724, 727, 836, 862, 943, 959, 979, 983, 260, 254, 257, 461, 330, 376, 445, 612, 248],
  dome: [101, 310, 462, 466, 474, 479, 587, 695, 836, 849, 939, 601, 959, 625, 212, 376, 448, 801, 809, 884, 863, 737, 807, 894, 1000],
  mountain: [124, 225, 460, 461, 471, 473, 478, 614, 740, 866, 875, 975, 534, 538, 539, 701, 901, 899, 359, 362, 698, 233, 713, 998, 68],
  seaside: [9, 55, 87, 99, 121, 134, 160, 171, 199, 224, 279, 365, 395, 400, 419, 503, 658, 730, 818, 845, 964, 319, 260, 91, 73],
  haunted: [94, 197, 292, 302, 354, 426, 429, 442, 477, 478, 479, 563, 593, 609, 623, 681, 709, 711, 778, 855, 861, 867, 937, 972, 1000],
};

// ---------- the sheet ----------
const SKIN = ['#f6d3b3', '#eebd94', '#d9a077', '#b97d53', '#8d5a38', '#67402a'], HAIR = ['#2a211e', '#4b3123', '#7a4a26', '#b8762e', '#e3bd62', '#a63d22', '#3a2a24', '#33425e', '#d9d5cd'];
// Cloth in the team's two colors is painted in two keys, pure magenta and pure cyan, which the
// shader swaps for them: one sheet dresses both sets of fans.
const KEY = (v) => `rgb(${v},0,${v})`, KEY2 = (v) => `rgb(0,${v},${v})`;
// One trainer, his feet at (cx, by). up: on his feet with his arms in the air.
function trainer(x, cx, by, i, up) {
  const R = rng(9001 + i * 137);
  const skin = SKIN[Math.floor(R() * SKIN.length)], hair = HAIR[Math.floor(R() * HAIR.length)], fan = i < 32, plain = ['#e9e6de', '#3c434d', '#c9b27c', '#6c7683', '#8a4038', '#50705a', '#d8d2c4', '#2d3340'][i % 8];
  const shirt = fan ? (i % 5 === 3 ? KEY2(215) : KEY(228)) : plain, dark = fan ? (i % 5 === 3 ? KEY2(150) : KEY(160)) : 'rgba(0,0,0,0.25)', style = Math.floor(R() * 7), hat = R(), any = up ? Math.floor(R() * 6) : 9, holds = HOLD.includes(i), prop = !up ? 9 : holds ? 2 : any === 2 ? 3 : any, w = holds ? 1 : 0.9 + R() * 0.22;
  const X = (u) => cx + u * K * w, Y = (v) => by - v * K, line = (pts, width, color) => { x.beginPath(); pts.forEach(([u, v], n) => (n ? x.lineTo(X(u), Y(v)) : x.moveTo(X(u), Y(v)))); x.lineWidth = width * K; x.strokeStyle = color; x.stroke(); };
  const dot = (u, v, r, color, ry = r) => { x.beginPath(); x.ellipse(X(u), Y(v), r * K, ry * K, 0, 0, Math.PI * 2); x.fillStyle = color; x.fill(); };
  const poly = (pts, color) => { x.beginPath(); pts.forEach(([u, v], n) => (n ? x.lineTo(X(u), Y(v)) : x.moveTo(X(u), Y(v)))); x.closePath(); x.fillStyle = color; x.fill(); };
  x.save(); x.lineCap = 'round'; x.lineJoin = 'round';
  // Everything twice: first a shade wider in ink, so every fan has a dark edge against the next.
  for (const ink of [true, false]) {
    const c = (v) => (ink ? '#12161d' : v), g = ink ? 0.035 : 0;
    if (style === 3 || style === 5) { dot(0, 1.2, 0.225 + g, c(hair), 0.26 + g); }
    line([[-0.09, 0.5], [-0.1, 0.02]], 0.17 + g * 2, c('#2f3642')); line([[0.09, 0.5], [0.1, 0.02]], 0.17 + g * 2, c('#2f3642'));
    poly([[-0.25 - g, 1.02 + g], [-0.15, 1.1 + g], [0.15, 1.1 + g], [0.25 + g, 1.02 + g], [0.21 + g, 0.44 - g], [-0.21 - g, 0.44 - g]], c(shirt));
    if (!ink) { poly([[0.07, 1.08], [0.25, 1.02], [0.21, 0.44], [0.05, 0.44]], dark); if (fan) { x.fillStyle = '#ffffff'; if (i % 3 === 0) x.fillRect(X(-0.21), Y(0.86), 0.42 * K * w, 0.07 * K); else if (i % 3 === 1) { x.font = FONT(800, 0.33 * K); x.textAlign = 'center'; x.fillText(String((i * 7) % 10), X(0), Y(0.64)); } } }
    const arm = (s, elbow, hand) => { line([[s * 0.22, 1.0], elbow], 0.13 + g * 2, c(shirt)); line([elbow, hand], 0.1 + g * 2, c(skin)); dot(hand[0], hand[1], 0.068 + g, c(skin)); };
    if (!up) { if (i % 3 === 0) { arm(-1, [-0.3, 0.78], [-0.06, 0.84]); arm(1, [0.3, 0.78], [0.06, 0.86]); } else { arm(-1, [-0.31, 0.78], [-0.26, 0.55]); arm(1, [0.31, 0.78], [0.27, 0.55]); } }
    else if (prop === 0) { arm(-1, [-0.34, 1.24], [-0.36, 1.58]); arm(1, [0.3, 0.8], [0.2, 0.62]); } else { arm(-1, [-0.36, 1.22], [-0.33, 1.58]); arm(1, [0.36, 1.22], [0.34, 1.6]); }
    dot(0, 1.13, 0.075 + g, c(skin)); dot(0, 1.27, 0.178 + g, c(skin), 0.19 + g);
    // Hair, or something in the team's colors on top of it.
    if (hat < 0.42 && fan) { const h = i % 2 ? shirt : KEY2(225); x.beginPath(); x.ellipse(X(0), Y(1.31), (0.193 + g) * K, (0.185 + g) * K, 0, Math.PI, 0); x.fillStyle = c(h); x.fill(); if (hat < 0.24) { poly([[-0.02, 1.33 + g], [0.31 + g, 1.32], [0.3 + g, 1.27 - g], [-0.02, 1.27 - g]], c(h)); } else { x.fillStyle = c('#ffffff'); x.fillRect(X(-0.2 - g), Y(1.345 + g), (0.4 + g * 2) * K * w, (0.07 + g * 2) * K); dot(0, 1.53, 0.055 + g, c('#ffffff')); } }
    else { x.beginPath(); x.ellipse(X(0), Y(1.3), (0.195 + g) * K, (0.2 + g) * K, 0, Math.PI * 0.97, Math.PI * 0.03); x.fillStyle = c(hair); x.fill(); if (style === 1 || style === 4) for (const [u, v, r] of [[-0.15, 1.38, 0.085], [-0.07, 1.46, 0.09], [0.05, 1.475, 0.095], [0.15, 1.39, 0.09], [0.2, 1.3, 0.05], [-0.2, 1.3, 0.05]]) dot(u, v, r + g, c(hair)); if (style === 2) dot(0, 1.52, 0.085 + g, c(hair)); if (style === 6) dot(0, 1.36, 0.235 + g, c(hair), 0.17 + g); }
    if (fan && i % 4 === 2 && !(up && prop === 1)) { line([[-0.13, 1.09], [0.13, 1.09]], 0.09 + g * 2, c(KEY2(230))); line([[0.1, 1.07], [0.13, 0.78]], 0.09 + g * 2, c(KEY(210))); }
    if (up && prop === 1) { for (let k = 0; k < 6; k++) line([[-0.3 + k * 0.1, 1.62], [-0.22 + k * 0.1, 1.62]], 0.13 + g * 2, c(k % 2 ? KEY2(230) : KEY(225))); }
    if (up && prop === 0) { poly([[-0.46 - g, 1.52 - g], [-0.24 + g, 1.52 - g], [-0.25 + g, 1.75], [-0.31 + g, 1.76], [-0.32 + g, 1.96 + g], [-0.4 - g, 1.96 + g], [-0.4 - g, 1.76], [-0.47 - g, 1.74]], c(KEY(235))); }
    // (A bare board here: the shader puts the words on it.)
    if (up && prop === 2) { x.fillStyle = c('#f7f4ea'); x.fillRect(X(-0.5 - g), Y(SIGN_Y + 0.36 + g), (1.0 + g * 2) * K, (0.36 + g * 2) * K); }
  }
  // The face: enough to know which way it is looking and how it feels about it.
  dot(-0.068, 1.27, 0.021, '#1a1d22', 0.032); dot(0.068, 1.27, 0.021, '#1a1d22', 0.032);
  if (up) dot(0, 1.165, 0.055, '#5d1d1d', 0.042); else { x.beginPath(); x.arc(X(0), Y(1.2), 0.045 * K, 0.2, Math.PI - 0.2); x.lineWidth = 1.4; x.strokeStyle = 'rgba(60,20,20,0.8)'; x.stroke(); }
  if (fan && i % 5 === 1) { x.fillStyle = KEY(225); x.fillRect(X(-0.14), Y(1.235), 0.07 * K, 0.035 * K); x.fillRect(X(0.07), Y(1.235), 0.07 * K, 0.035 * K); }
  x.restore();
}

export const FANS = /* glsl */`
  uniform vec4 uMoment, uMood; uniform float uTime, uMove; uniform vec2 uSplit;
  // How worked up the fan at this place is: his side's mood, and the wave from the last big play
  // as it reaches him. at: yards round the ground. side: 0 home, 1 away, 2 neither.
  float fervor(float at, float side) {
    float d = abs(at - uMoment.x); d = min(d, ${ROUND.toFixed(2)} - d); float te = uTime - uMoment.y - d / 75.0;
    float mine = uMoment.w < -0.5 ? 1.0 : side > 1.5 ? 0.6 : abs(side - uMoment.w) < 0.5 ? 1.0 : -0.4;
    float w = te > 0.0 ? uMoment.z * exp(-te * 0.24) * smoothstep(0.0, 0.35, te) : 0.0;
    return clamp((side < 0.5 ? uMood.x : side < 1.5 ? uMood.y : (uMood.x + uMood.y) * 0.4) + w * mine, 0.0, 1.0);
  }`;

export class Crowd {
  constructor(U, renderer) {
    this.U = U; this.group = new THREE.Group();
    [this.canvas, this.ctx] = canvas(CW * COLS, CH * ROWS);
    const t = (this.sheet = new THREE.CanvasTexture(this.canvas)); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.anisotropy = Math.min(2, renderer.capabilities.getMaxAnisotropy()); t.minFilter = THREE.LinearMipmapLinearFilter; t.flipY = false;
    this.uni = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uSheet: { value: t }, uTime: U.uTime, uMoment: { value: new THREE.Vector4(0, -99, 0, -1) }, uMood: { value: new THREE.Vector4(0.08, 0.08, 0, 0) }, uMove: { value: 1 },
      uA: { value: new THREE.Color() }, uA2: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uB2: { value: new THREE.Color() }, uSplit: { value: new THREE.Vector2() }, uLit: { value: 1 },
      uPool: U.uPool, uNight: U.uNight, uPulse: U.uPulse, uEmit: U.uEmit, uStand: U.uStand, uTone: U.uTone, uSun: U.uSun, uShow: U.uShow, uShowCol: U.uShowCol, uPhones: { value: 0 }, uFlash: { value: 0 }, uPx: { value: 1 },
    };
    [this.wordCanvas, this.wordCtx] = canvas(SIGN[0] * WORDS, SIGN[1] * 6); const W = (this.words = new THREE.CanvasTexture(this.wordCanvas)); W.colorSpace = THREE.SRGBColorSpace; W.minFilter = THREE.LinearMipmapLinearFilter; this.uni.uWords = { value: W }; this.uni.uSay = { value: new THREE.Vector2() };
    this.seats = seats(); this.build(); this.buildPhones(); this.buildFlags();
    this.gen = 0;
  }

  build() {
    const S = this.seats, n = S.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), R = rng(77), g = new THREE.InstancedBufferGeometry(), signs = [];
    S.forEach((s, i) => {
      const poke = R() < (s.row < 4 ? 0.42 : 0.2); let cell = poke ? POKE + Math.floor(R() * POKES) : Math.floor(R() * TRAINERS);
      // The visitors' block is the far end on the right, round into the corners beside it.
      const away = s.x > 117 || (s.E.kind === 'corner' && s.x > 50 && R() < 0.72), mid = !away && s.E.kind === 'side' && s.x > 104, side = away ? 1 : mid && R() < 0.5 ? 2 : 0;
      // A sign says something else than the ones round it. (Those who are for neither side bring none.)
      if (!poke && HOLD.includes(cell)) {
        if (side === 2) cell++;
        else { let w = Math.floor(R() * WORDS); const near = signs.filter((q) => Math.hypot(q.x - s.x, q.z - s.z) < 4.2).map((q) => q.w); for (let k = 0; k < WORDS && near.includes(w); k++) w = (w + 3) % WORDS; signs.push({ x: s.x, z: s.z, w }); cell += (w + 1) / 32; }
      }
      A.set([s.x + (s.E.kind === 'side' ? 0 : (R() - 0.5) * 0.2), s.y, s.z + (s.E.kind === 'side' ? (R() - 0.5) * 0.24 : 0), (poke ? 0.82 : 0.94) + R() * 0.16], i * 4);
      B.set([cell, side + (s.tier ? 4 : 0), s.at, R()], i * 4);
    });
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seat', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('who', new THREE.InstancedBufferAttribute(B, 4)); g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uni, fog: true, alphaToCoverage: true,
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute vec4 seat, who; varying vec2 vUv; varying vec3 vA, vB; varying vec4 vLit; varying vec3 vK, vSign;
        uniform vec3 uA, uA2, uB, uB2; uniform vec2 uSay; ${SHADE} ${FANS}
        void main() {
          float side = mod(who.y, 4.0), tier = step(3.5, who.y), h = who.w, h2 = fract(h * 57.31), h3 = fract(h * 913.7), e = fervor(who.z, side);
          bool poke = who.x > ${POKE - 0.5}; float cell = floor(who.x), word = fract(who.x) * 32.0 - 1.0;
          // On his feet: when the noise is loud enough for him, a moment longer than the next man.
          float up = step(0.16 + h2 * 0.72, e + 0.1 * sin(uTime * (0.5 + h) + h * 60.0)); if (!poke) cell += up * ${TRAINERS}.0;
          float beat = abs(sin(uTime * (4.2 + h * 1.6) + h3 * 6.28)), hop = uMove * e * beat * (0.16 + 0.24 * up) + uMove * sin(uTime * (0.7 + h) + h3 * 40.0) * 0.018;
          vec3 at = seat.xyz + vec3(0.0, hop + 0.02, 0.0), to = cameraPosition - at; vec2 r = normalize(vec2(to.z, -to.x) + 1e-5);
          float sway = uMove * sin(uTime * (0.9 + h * 1.3) + h2 * 30.0) * (0.02 + 0.05 * e) * position.y, flip = poke && h3 > 0.5 ? -1.0 : 1.0;
          vec2 q = vec2(position.x * ${((CW / K) * 0.95).toFixed(4)} + sway, position.y * 2.0) * seat.w; vec3 p = at; p.xz += r * q.x; p.y += q.y;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
          float col = mod(cell, ${COLS}.0), row = floor(cell / ${COLS}.0);
          vUv = vec2((col + 0.5 + position.x * flip * 0.94) / ${COLS}.0, (row + 1.0 - position.y * 0.995) / ${ROWS}.0);
          vec3 a = side < 0.5 ? uA : side < 1.5 ? uB : mix(uA, vec3(0.32), 0.7), b = side < 0.5 ? uA2 : side < 1.5 ? uB2 : vec3(0.6);
          float shade = 0.72 + 0.5 * h2; vA = a * shade; vB = b * shade;
          vLit = vec4(arenaShade(at) * (0.86 + 0.28 * h3), e); vK = vec3(position.y, -mvPosition.z, poke ? 1.0 : 0.0);
          // Where on his sign, and which: a column for the word, a row for his side and what is going on.
          vSign = vec3(position.x * ${((0.94 * CW) / K).toFixed(4)} + 0.5, ((position.y * ${(0.995 * CH).toFixed(2)} - 2.0) / ${K.toFixed(1)} - ${SIGN_Y}) / 0.36, up > 0.5 && word > -0.5 ? word + 16.0 * (side < 0.5 ? uSay.x : 3.0 + uSay.y) : -1.0);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <fog_pars_fragment>
        uniform sampler2D uSheet, uWords; uniform vec3 uShowCol; uniform float uLit, uShow, uNight; varying vec2 vUv; varying vec3 vA, vB; varying vec4 vLit; varying vec3 vK, vSign;
        void main() {
          vec4 t = texture2D(uSheet, vUv); float lod = clamp(vK.y / 40.0, 0.0, 1.0), a = clamp((t.a - mix(0.42, 0.2, lod)) * mix(3.2, 2.0, lod) + 0.5, 0.0, 1.0);
          // (The feet of the cell above must not show over anybody's head.)
          a *= 1.0 - smoothstep(0.955, 0.975, vK.x); if (a < 0.1) discard;
          vec3 c = t.rgb / max(t.a, 0.02);
          // The two keys for the team's two colors (on a Pokémon only where the paint is pure, so a
          // pink or a blue one keeps its own).
          float m = min(c.r, c.b), k = max(0.0, m - c.g) * (1.0 - vK.z * smoothstep(0.12, 0.4, c.g / max(m, 0.001))); c += k * (vA - vec3(1.0, 0.0, 1.0));
          m = min(c.g, c.b); k = max(0.0, m - c.r) * (1.0 - vK.z * smoothstep(0.12, 0.4, c.r / max(m, 0.001))); c += k * (vB - vec3(0.0, 1.0, 1.0));
          c = max(c, 0.0);
          float id = floor(vSign.z + 0.5); vec3 say = texture2D(uWords, vec2((mod(id, 16.0) + clamp(vSign.x, 0.0, 1.0)) / ${WORDS}.0, (5.0 - floor(id / 16.0) + clamp(vSign.y, 0.0, 1.0)) / 6.0)).rgb;
          if (id > -0.5 && abs(vSign.x - 0.5) < 0.49 && abs(vSign.y - 0.5) < 0.48) c = say;
          // Light from the roofs: down each fan it falls away into the row in front, and close up
          // it catches the tops of heads and hands.
          float down = mix(0.34, 1.0, smoothstep(0.12, 0.72, vK.x)), rim = vK.y < 60.0 ? clamp(t.a - texture2D(uSheet, vUv - vec2(0.0, 0.0022)).a, 0.0, 1.0) * (1.0 - smoothstep(25.0, 60.0, vK.y)) : 0.0;
          // From afar a stand is a mass in its team's color with heads over it, not eight thousand
          // people one by one: a mosaic of them was the loudest thing in the picture. So with the
          // distance each fan closes in on that color and sinks into the shade of the stands, and
          // the eye stays with the play. When they are on their feet they come up again.
          float far = smoothstep(20.0, 76.0, vK.y) * (1.0 - 0.7 * vLit.w);
          c = mix(c, mix(vA, vec3(0.30, 0.25, 0.23), mix(0.2, 0.6, smoothstep(0.54, 0.64, vK.x))) * 0.75, 0.64 * far); down = mix(down, 0.74, 0.7 * far);
          vec3 light = vLit.rgb * uLit * down * mix(0.92, 0.62, far); c = c * light + rim * light * 0.55; c += c * uShowCol * uShow * 0.8;
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false; this.group.add(this.mesh);
  }

  // Phones held up in the dark, and the flash of a camera here and there.
  buildPhones() {
    const S = this.seats.filter((_, i) => i % 6 === 2), P = new Float32Array(S.length * 3), W = new Float32Array(S.length * 3), R = rng(5), g = new THREE.BufferGeometry();
    S.forEach((s, i) => { P.set([s.x, s.y + 1.45, s.z], i * 3); W.set([R(), s.at, s.x > 111 ? 1 : 0], i * 3); });
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('w', new THREE.BufferAttribute(W, 3));
    this.phones = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uni, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: /* glsl */`
        attribute vec3 w; uniform float uPhones, uFlash, uPx; varying vec3 vC; ${FANS}
        void main() {
          float e = fervor(w.y, w.z), h2 = fract(w.x * 91.7), on = smoothstep(0.0, 0.08, uPhones - h2 * 0.92);
          vec3 p = position; p.y += uMove * (0.1 * sin(uTime * 1.6 + w.x * 9.0)); p.x += uMove * 0.12 * sin(uTime * 1.6 + w.y * 0.08);
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          float beat = fract(uTime * (0.25 + w.x * 0.35) + h2 * 17.0), f = step(0.55 - uFlash * 0.5, h2) * smoothstep(0.99 - 0.03 * uFlash, 1.0, beat) * uMove * (0.15 + uFlash);
          vC = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.9, 0.74), step(0.7, w.x)) * on * (0.32 + 0.35 * e) + vec3(f * 1.6);
          gl_PointSize = clamp((90.0 + 330.0 * f) / max(6.0, -mv.z), 1.0, 26.0) * uPx; if (on + f < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0, k = exp(-r * r * 7.0) + 0.22 * exp(-r * 3.0); gl_FragColor = vec4(vC * k * (1.0 - smoothstep(0.8, 1.0, r)), 1.0); }' }));
    this.phones.frustumCulled = false; this.phones.renderOrder = 4; this.group.add(this.phones);
  }

  // Flags on poles: a row along the crest of each end, more among the crowd there, and a few
  // along the sides, each cloth waving on its own.
  buildFlags() {
    [this.flagCanvas, this.flagCtx] = canvas(512, 160); const t = (this.flagSheet = new THREE.CanvasTexture(this.flagCanvas)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
    const A = [], B = [], R = rng(303), put = (E, s, d, y, h, side, big) => { const [x, , z] = spot(E, s, d); A.push(x, y, z, h); B.push(side, R(), big, E.at + s); };
    for (const E of [EDGES[2], EDGES[6]]) { const side = E.i === 2 ? 1 : 0; for (const s of [-2.6, 0.4, 3.4, 44.6, 47.6, 50.6]) put(E, s, 16.2, 13.6, 3.6, side, 1.15); rowsOf(E).forEach(([d, y], r) => { if (r > 1 && r % 2 === 0) for (let i = 0; i < 4; i++) put(E, 3 + R() * 42, d + 0.6, y + 0.9, 2.1 + R() * 0.8, side, 0.8 + R() * 0.3); }); }
    for (const E of [EDGES[0], EDGES[4]]) for (let i = 0; i < 16; i++) { const row = rowsOf(E)[Math.floor(R() * 13)]; put(E, 2 + (118 * (i + R() * 0.7)) / 16, row[0] + 0.6, row[1] + 0.9, 1.9 + R() * 0.6, 0, 0.72); }
    for (const E of [EDGES[1], EDGES[3], EDGES[5], EDGES[7]]) for (let i = 0; i < 3; i++) { const row = rowsOf(E)[4 + Math.floor(R() * 4)]; put(E, 2 + i * 7 + R() * 2, row[0] + 0.6, row[1] + 0.9, 2 + R() * 0.7, E.i < 4 ? 1 : 0, 0.8); }
    const cloth = new THREE.PlaneGeometry(1, 1, 8, 2).toNonIndexed(), g = new THREE.InstancedBufferGeometry(), pos = [...cloth.attributes.position.array].map((v, i) => (i % 3 === 0 ? v + 0.5 : i % 3 === 1 ? v + 0.5 : 0)); cloth.dispose();
    // The pole is a thin card in the same mesh, marked by a z of 1.
    pos.push(0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('b', new THREE.InstancedBufferAttribute(new Float32Array(B), 4)); g.instanceCount = A.length / 4;
    this.flags = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...this.uni, map: { value: t } }, fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute vec4 a, b; varying vec2 vUv; varying vec3 vLit; varying float vPole; ${SHADE} ${FANS}
        void main() {
          float e = fervor(b.w, b.x), swing = uMove * sin(uTime * (1.2 + b.y) + b.y * 40.0) * (0.10 + 0.38 * e) * step(b.z, 1.1), h = a.w; vec2 r = normalize(vec2(cameraPosition.z - a.z, a.x - cameraPosition.x));
          vec2 q; vPole = position.z;
          if (position.z > 0.5) q = vec2((position.x - 0.5) * 0.07, position.y * h);
          else { float w = 1.75 * b.z, u = position.x, wave = sin(u * 5.5 - uTime * (4.0 + b.y * 1.5) * max(uMove, 0.0) + b.y * 20.0) * u; q = vec2(u * w * (0.93 + 0.05 * wave), h - (1.0 - position.y) * 1.05 * b.z - 0.04 + wave * 0.13 * b.z - u * 0.12); vUv = vec2((u + b.x * 1.0) * 0.5, position.y); vPole = -wave; }
          float c = cos(swing), s = sin(swing); q = vec2(q.x * c - q.y * s, q.x * s + q.y * c); vec3 p = a.xyz; p.xz += r * q.x; p.y += q.y;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition; vLit = max(arenaShade(a.xyz), vec3(0.34 * uNight)) * 1.1;
          #include <fog_vertex>
        }`,
      fragmentShader: `#include <fog_pars_fragment>
        uniform sampler2D map; varying vec2 vUv; varying vec3 vLit; varying float vPole; void main() { vec3 c = vPole > 0.99 ? vec3(0.35) : texture2D(map, vUv).rgb * (1.0 + 0.32 * vPole); gl_FragColor = vec4(c * vLit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
        }` }));
    this.flags.frustumCulled = false; this.group.add(this.flags);
  }

  // Dress the crowd for this matchup and this ground.
  dress(teams, stadium) {
    const gen = ++this.gen, x = this.ctx, kits = teams.map((t) => kitOf(t));
    // Shirts are cloth: a color near black or near white is pulled toward the middle, so a whole
    // stand of it still reads as people.
    const cloth = (u, hex) => { u.value.set(hex); const l = luma(hex); if (l < 0.045) u.value.lerp(WHITE, 0.12); else if (l > 0.8) u.value.multiplyScalar(0.82); };
    cloth(this.uni.uA, kits[0].color); cloth(this.uni.uA2, kits[0].color2); cloth(this.uni.uB, kits[1].color); cloth(this.uni.uB2, kits[1].color2);
    x.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const cell = (i) => [(i % COLS) * CW, Math.floor(i / COLS) * CH], inside = (i, draw) => { const [cx, cy] = cell(i); x.save(); x.beginPath(); x.rect(cx + 2, cy + 2, CW - 4, CH - 3); x.clip(); draw(cx, cy); x.restore(); };
    for (let i = 0; i < TRAINERS; i++) for (const up of [0, 1]) inside(i + up * TRAINERS, (cx, cy) => trainer(x, cx + CW / 2, cy + CH - 2, i, !!up)); this.letter(teams, kits);
    // The Pokémon's cells: a trainer holds the place until each picture has loaded.
    const local = (LOCALS[stadium] ?? LOCALS.classic).filter((id) => SPRITES[id]), regular = REGULARS.filter((id) => SPRITES[id] && !local.includes(id)), ids = [...local, ...regular].slice(0, POKES);
    let left = ids.length;
    for (let c = 0; c < POKES; c++) {
      inside(POKE + c, (cx, cy) => trainer(x, cx + CW / 2, cy + CH - 2, c % TRAINERS, c % 2 === 1 && !HOLD.includes(c % TRAINERS)));
      const id = ids[c]; if (id == null) continue;
      const img = new Image(), done = () => { if (--left === 0 && gen === this.gen) this.sheet.needsUpdate = true; };
      img.onload = () => { if (gen !== this.gen) return; inside(POKE + c, (cx, cy) => { x.clearRect(cx, cy, CW, CH); pokemon(x, img, cx, cy, id, c); }); done(); };
      img.onerror = done; img.src = SPRITES[id];
    }
    this.sheet.needsUpdate = true; this.dressFlags(teams, kits, gen);
  }
  // The signs: hand-painted boards, plain ones and ones in either of the side's two colors.
  letter(teams, kits) {
    const x = this.wordCtx, [w, h] = SIGN; x.textAlign = 'center'; x.textBaseline = 'middle';
    teams.forEach((t, i) => SAY.forEach((words, p) => words({ abbr: String(t?.abbr ?? '').slice(0, 4), name: String(t?.name ?? '').split(' ').pop().toUpperCase() }).forEach((word, k) => {
      const K_ = kits[i], x0 = k * w, y0 = (i * 3 + p) * h, bg = ['#f7f4ea', K_.color, '#f7f4ea', K_.color2][k % 4], dark = [K_.color, K_.color2, '#1a2230'].find((c) => luma(c) < 0.32); x.fillStyle = bg; x.fillRect(x0, y0, w, h); x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(x0, y0 + h - 5, w, 5);
      x.fillStyle = bg === '#f7f4ea' ? dark : inkOn(bg); x.font = FONT(800, 46); fitText(x, word, w - 16); x.fillText(word, x0 + w / 2, y0 + h / 2 + 2);
    }))); this.words.needsUpdate = true;
  }
  // What the signs of each side are about: 0 a good moment, 1 the other side has the ball, 2 a touchdown.
  say(home, away) { this.uni.uSay.value.set(home, away); }
  dressFlags(teams, kits, gen) {
    const x = this.flagCtx, W = 256, H = 160;
    kits.forEach((k, i) => {
      x.save(); x.beginPath(); x.rect(i * W, 0, W, H); x.clip(); x.translate(i * W, 0); x.fillStyle = k.color; x.fillRect(0, 0, W, H); x.fillStyle = k.color2; x.fillRect(0, 0, W, H * 0.2); x.fillRect(0, H * 0.8, W, H * 0.2); x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillRect(0, H * 0.2, W, H * 0.035); x.fillRect(0, H * 0.765, W, H * 0.035); x.restore();
      const img = new Image(); img.onload = () => { if (gen !== this.gen) return; x.drawImage(img, i * W + W * 0.5 - H * 0.36, H * 0.14, H * 0.72, H * 0.72); this.flagSheet.needsUpdate = true; };
      try { img.src = logoDataUrl(teams[i].own ?? teams[i], 256); } catch { /* a flag without a crest is still a flag */ }
    });
    this.flagSheet.needsUpdate = true;
  }

  // Something happened: k (0..1) how big, side who it was good for (0 home, 1 away, null both),
  // x, z where. The noise starts in the seats nearest to it and runs round the ground.
  moment(k, side, x, z, t) {
    let best = 1e9, at = 0;
    for (const E of EDGES) { const s = Math.min(E.len, Math.max(0, (x - E.ax) * E.ux + (z - E.az) * E.uz)), d = Math.hypot(E.ax + E.ux * s - x, E.az + E.uz * s - z); if (d < best) { best = d; at = E.at + s; } }
    this.uni.uMoment.value.set(at, t, k, side ?? -1);
  }
}
const WHITE = new THREE.Color('#ffffff');
// A Pokémon in the stands: its own picture, sized between a child and a big man, some with a
// little flag in their team's colors.
function pokemon(x, img, cx, cy, id, c) {
  const B = bodyOf(id), tall = Math.min(1.72, Math.max(1.05, 0.78 + (B?.height ?? 1.6) * 0.34)), k = Math.min((tall * K) / img.height, (CW - 6) / img.width), w = img.width * k, h = img.height * k, by = cy + CH - 2;
  if (c % 3 === 0) {
    const fx = cx + (c % 2 ? CW * 0.86 : CW * 0.14), top = Math.max(cy + 6, by - h - 0.42 * K), s = c % 2 ? -1 : 1; x.strokeStyle = '#d9d4c6'; x.lineWidth = 2; x.beginPath(); x.moveTo(fx, by - h * 0.45); x.lineTo(fx, top); x.stroke();
    x.beginPath(); x.moveTo(fx, top); x.lineTo(fx + s * 0.5 * K, top + 0.14 * K); x.lineTo(fx, top + 0.3 * K); x.closePath(); x.fillStyle = c % 2 ? KEY2(225) : KEY(230); x.fill();
  }
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(img, cx + (CW - w) / 2, by - h, w, h);
}
