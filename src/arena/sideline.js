// Everybody between the touchline and the wall: each team's covered benches with its staff in
// their colors, drinks, balls and trunks, the television crews and photographers, stewards by the
// wall, and the officials and the chain crew, who move up and down with the ball and step back
// when the play comes at them. Small solid figures merged into two draw calls a side of the ball,
// all of them outside the white border, so nobody ever stands between the lens and the play.
import * as THREE from 'three';
import { kitOf, luma, shade } from '../kits.js';
import { HALF_W, Shape, rng } from './shape.js';

const SKIN = ['#f0c8a2', '#dba67c', '#b97d53', '#8d5a38', '#67402a'], HEAD = new THREE.IcosahedronGeometry(0.155, 1), CAP = new THREE.SphereGeometry(0.172, 8, 3, 0, Math.PI * 2, 0, Math.PI * 0.5), TORSO = new THREE.CylinderGeometry(0.21, 0.165, 0.6, 7), SEATED = new THREE.CylinderGeometry(0.2, 0.18, 0.56, 7), BALL = new THREE.SphereGeometry(0.11, 6, 4);

// One person at (x, z), facing yaw ry (0 looks toward +z). pose: stand, fold (arms), hips, point,
// clap, board (a clipboard), camera (a big one on a tripod), kneel (with a stills camera), hold (a pole).
export function person(S, x, z, ry, { shirt = '#dfe5ea', pants = '#2a323d', skin = SKIN[0], hat = null, pose = 'stand', k = 1, y = 0, set = null } = {}) {
  const c = Math.cos(ry), s = Math.sin(ry), P = (u, v, w) => [x + (u * c + w * s) * k, y + v * k, z + (-u * s + w * c) * k], arm = (d, elbow, hand) => { S.bar(P(d * 0.21, 1.42, 0), P(...elbow), 0.062 * k, shirt, 0, 5); S.bar(P(...elbow), P(...hand), 0.05 * k, skin, 0, 5); S.box(P(...hand), [0.1 * k, 0.1 * k, 0.1 * k], skin, ry); };
  const low = pose === 'kneel' ? 0.42 : pose === 'sit' ? 0.4 : 0;
  if (low) y -= low * k;
  if (pose === 'kneel') { S.bar(P(-0.1, 0.9, 0), P(-0.12, 0.88, 0.42), 0.085 * k, pants); S.bar(P(-0.12, 0.88, 0.42), P(-0.12, 0.45, 0.42), 0.075 * k, pants); S.bar(P(0.1, 0.9, 0), P(0.12, 0.48, 0.05), 0.085 * k, pants); S.bar(P(0.12, 0.48, 0.05), P(0.12, 0.48, -0.42), 0.07 * k, pants); }
  else if (pose === 'sit') for (const d of [-0.11, 0.11]) { S.bar(P(d, 0.92, 0), P(d * 1.3, 0.9, 0.44), 0.085 * k, pants); S.bar(P(d * 1.3, 0.9, 0.44), P(d * 1.3, 0.45, 0.46), 0.07 * k, pants); }
  else for (const d of [-0.1, 0.1]) { const go = pose === 'walk' ? d * 2.7 : 0; S.bar(P(d, 0.94, 0), P(d * 1.35, 0.06, go), 0.085 * k, pants, 0, 6); S.box(P(d * 1.35, 0.05, 0.06 + go), [0.13 * k, 0.1 * k, 0.29 * k], '#14181d', ry); }
  S.add(low ? SEATED : TORSO, shirt, P(0, 1.2, 0), [0, ry, 0], [k, k, k * 0.72]); S.add(HEAD, skin, P(0, 1.71, 0.02), [0, ry, 0], k); S.bar(P(0, 1.48, 0), P(0, 1.6, 0), 0.06 * k, skin, 0, 5);
  if (hat) { S.add(CAP, hat, P(0, 1.73, 0.01), [0, ry, 0], k); S.box(P(0, 1.745, 0.2), [0.2 * k, 0.025 * k, 0.14 * k], hat, ry); } else S.add(CAP, '#2b211c', P(0, 1.745, -0.015), [0.12, ry, 0], k * 1.02);
  if (set) { S.box(P(0.165, 1.7, 0.02), [0.05 * k, 0.12 * k, 0.1 * k], '#14181d', ry); S.bar(P(0.165, 1.66, 0.04), P(0.06, 1.62, 0.19), 0.014 * k, '#14181d', 0, 3); }
  switch (pose) {
    case 'fold': case 'sit': arm(-1, [-0.31, 1.16, 0.06], [0.09, 1.2, 0.22]); arm(1, [0.31, 1.16, 0.06], [-0.09, 1.25, 0.24]); break;
    case 'walk': arm(-1, [-0.29, 1.16, 0.12], [-0.25, 1, 0.36]); arm(1, [0.3, 1.15, -0.14], [0.29, 0.93, -0.2]); break;
    case 'hips': arm(-1, [-0.42, 1.18, -0.03], [-0.19, 0.99, 0.05]); arm(1, [0.42, 1.18, -0.03], [0.19, 0.99, 0.05]); break;
    case 'point': arm(-1, [-0.31, 1.15, 0.02], [-0.27, 0.9, 0.12]); arm(1, [0.36, 1.45, 0.2], [0.42, 1.58, 0.5]); break;
    case 'clap': arm(-1, [-0.3, 1.18, 0.16], [-0.04, 1.32, 0.36]); arm(1, [0.3, 1.18, 0.16], [0.04, 1.32, 0.36]); break;
    case 'board': arm(-1, [-0.29, 1.13, 0.1], [-0.08, 1.12, 0.33]); arm(1, [0.3, 1.13, 0.08], [0.12, 1.2, 0.33]); S.add(BOX, '#f1f1ea', P(0, 1.2, 0.36), [0.7, ry, 0], [0.3 * k, 0.38 * k, 0.03 * k]); break;
    case 'hold': arm(-1, [-0.3, 1.18, 0.12], [-0.05, 1.2, 0.36]); arm(1, [0.32, 1.2, 0.14], [0.05, 1.42, 0.36]); break;
    case 'camera': { arm(-1, [-0.33, 1.3, 0.12], [-0.12, 1.4, 0.36]); arm(1, [0.36, 1.35, 0.14], [0.14, 1.5, 0.4]); S.box(P(0, 1.62, 0.52), [0.3 * k, 0.34 * k, 0.8 * k], '#23292f', ry); S.add(LENS, '#0c0f13', P(0, 1.62, 1.02), [Math.PI / 2, ry, 0], k); S.box(P(0, 1.86, 0.45), [0.12 * k, 0.12 * k, 0.4 * k], '#333b44', ry); S.box(P(0.05, 1.86, 0.68), [0.06 * k, 0.05 * k, 0.05 * k], '#ff2f2f', ry, 2); for (const [u, w] of [[-0.42, 0.85], [0.42, 0.85], [0, 0.12]]) S.bar(P(0, 1.45, 0.55), P(u, 0, w), 0.035 * k, '#3b434d', 0, 4); break; }
    case 'kneel': arm(-1, [-0.28, 1.3, 0.2], [-0.07, 1.56, 0.3]); arm(1, [0.28, 1.3, 0.2], [0.07, 1.56, 0.3]); S.box(P(0, 1.66, 0.28), [0.24 * k, 0.17 * k, 0.16 * k], '#15191e', ry); S.add(LENS, '#1b2127', P(0, 1.65, 0.48), [Math.PI / 2, ry, 0], k * 0.8); break;
    default: arm(-1, [-0.3, 1.14, 0], [-0.28, 0.9, 0.08]); arm(1, [0.3, 1.14, 0], [0.28, 0.9, 0.08]);
  }
}
const BOX = new THREE.BoxGeometry(1, 1, 1), LENS = new THREE.CylinderGeometry(0.11, 0.09, 0.36, 8);
const STRIPES = '#f2f2ee';
// An official: a white shirt with black bars front and back, white cap.
function official(S, x, z, ry, pose = 'stand') {
  person(S, x, z, ry, { shirt: STRIPES, pants: '#15181c', hat: '#15181c', pose, skin: SKIN[(Math.abs(Math.round(x * 7 + z)) % 5)] });
  const c = Math.cos(ry), s = Math.sin(ry); for (let i = -1; i <= 1; i++) for (const f of [0.152, -0.152]) S.box([x + i * 0.13 * c + f * s, 1.2, z - i * 0.13 * s + f * c], [0.062, 0.56, 0.02], '#15181c', ry);
}

export class Sideline {
  constructor(U, material) {
    this.group = new THREE.Group(); this.mat = material.clone(); this.mat.onBeforeCompile = (sh, r) => {
      material.onBeforeCompile(sh, r); sh.uniforms.uTime = U.uTime;
      // Nobody stands quite still: each shifts his weight a little, higher up more than at the feet.
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.x += sin(uTime * 1.1 + position.x * 0.8 + position.z) * 0.012 * position.y * step(0.1, color.a + 1.0); transformed.z += cos(uTime * 0.8 + position.x) * 0.008 * position.y;');
    }; this.mat.customProgramCacheKey = () => 'sideline'; this.mat.userData.seat = material.userData.seat;
    this.solid = material; this.los = 25; this.stakeX = 35; this.crew = []; this.key = '';
  }

  dress(teams) {
    const key = teams.map((t) => `${t.abbr}|${JSON.stringify(kitOf(t))}`).join(); if (key === this.key) return; this.key = key;
    for (const m of [...this.group.children]) { m.geometry?.dispose(); this.group.remove(m); }
    const fixed = new Shape(), folk = new Shape(), R = rng(515), pick = (a) => a[Math.floor(R() * a.length)];
    teams.forEach((team, i) => this.bench(fixed, folk, i ? 1 : -1, kitOf(team), R, pick));
    this.press(fixed, folk, R, pick);
    const a = fixed.mesh(this.solid), b = folk.mesh(this.mat); for (const m of [a, b]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
    this.buildCrew(); this.move(0, true);
  }

  // One team's touchline: two shelters over rows of seats, what a team needs in reach of them,
  // and its staff along the edge of the area.
  bench(S, F, s, kit, R, pick) {
    const z = s * 34.9, main = kit.color, dark = luma(kit.color2) > 0.6 ? shade(kit.color, -0.45) : kit.color2, cloth = luma(main) < 0.03 ? shade(main, 0.18) : main;
    for (const x0 of [33.5, 53.5]) {
      const x1 = x0 + 13, n = 5;
      S.box([(x0 + x1) / 2, 0.09, z], [13.4, 0.18, 2.6], '#2b323c'); S.box([(x0 + x1) / 2, 0.62, z + s * 0.1], [12.6, 0.1, 0.62], '#d9dee4'); S.box([(x0 + x1) / 2, 0.34, z + s * 0.1], [12.4, 0.5, 0.42], '#3b444f');
      for (let i = 0; i < 16; i++) S.box([x0 + 0.62 + i * 0.784, 1.0, z + s * 0.42], [0.66, 0.68, 0.09], i % 2 ? main : dark);
      // The shelter: a curved shell in the team's color on slim ribs, with its lights on inside.
      const arc = Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI * 0.56; return [z + s * (1.42 - Math.sin(a) * 2.55), 0.5 + 2.0 * (1 - Math.cos(a)) + (i ? 0.0 : 0)]; }).map(([zz], i) => [zz, [0.18, 1.55, 2.2, 2.52, 2.62, 2.5][i]]);
      for (let i = 0; i < n; i++) { const [za, ya] = arc[i], [zb, yb] = arc[i + 1]; for (const [d, c] of [[0.05, main], [-0.03, '#1d242d']]) { const q = [[x0 - 0.3, ya + d, za], [x1 + 0.3, ya + d, za], [x1 + 0.3, yb + d, zb], [x0 - 0.3, yb + d, zb]]; S.quad(...q, i % 2 && d > 0 ? dark : c, d > 0 ? 0.04 : 0.02, d > 0 ? [0, 1, s * 0.8] : [0, -1, -s * 0.8]); } }
      for (const x of [x0 - 0.3, (x0 + x1) / 2, x1 + 0.3]) for (let i = 0; i < n; i++) S.bar([x, arc[i][1] + 0.05, arc[i][0]], [x, arc[i + 1][1] + 0.05, arc[i + 1][0]], 0.055, '#cfd6dd', 0, 4);
      const [ze, ye] = arc[n]; S.box([(x0 + x1) / 2, ye + 0.02, ze], [13.7, 0.24, 0.08], main, 0, 0.35); S.box([(x0 + x1) / 2, ye - 0.16, ze + s * 0.22], [12.8, 0.05, 0.12], '#fff3da', 0, 1.7);
      // Some of the seats are taken.
      for (let i = 0; i < 16; i++) if (R() < 0.34) person(F, x0 + 0.62 + i * 0.784, z + s * 0.02, s > 0 ? Math.PI : 0, { shirt: R() < 0.7 ? cloth : '#e7e9ea', pants: '#262d37', skin: pick(SKIN), hat: R() < 0.4 ? dark : null, pose: 'sit', y: 0.17, k: 0.98 });
    }
    // Between the shelters: a table of drinks with two big coolers, trunks, a rack of balls.
    S.box([50, 0.84, z], [3.2, 0.08, 0.9], '#e8ebee'); for (const x of [48.7, 51.3]) S.box([x, 0.42, z], [0.08, 0.84, 0.8], '#8d97a3');
    for (const x of [49.2, 50.1]) { S.add(DRUM, '#ff7a1a', [x, 1.22, z]); S.add(LID, '#f4f4ef', [x, 1.62, z]); S.box([x, 1.02, z - s * 0.3], [0.1, 0.08, 0.12], '#f4f4ef'); }
    for (let i = 0; i < 9; i++) S.box([50.75 + (i % 3) * 0.16, 0.96, z - s * (0.28 - Math.floor(i / 3) * 0.2)], [0.09, 0.16, 0.09], i % 2 ? '#39b26a' : '#f2f2ee');
    for (const [x, w, c] of [[30.6, 1.5, main], [31.9, 0.9, '#39424d'], [69.4, 1.5, dark], [68.1, 0.9, '#39424d']]) { S.box([x, 0.42, z + s * 0.5], [w, 0.84, 0.8], c); S.box([x, 0.86, z + s * 0.5], [w + 0.06, 0.06, 0.86], '#c9d0d8'); }
    for (let i = 0; i < 7; i++) S.add(BALL, '#7a4326', [28.2 + (i % 4) * 0.3 + (i > 3 ? 0.15 : 0), i > 3 ? 0.36 : 0.13, z - s * 0.2], [0, R() * 3, 0], [1.5, 1, 1]);
    // The staff: the head coach out on the edge with his headset on, the rest spread along it.
    const line = [[50.6, 30.7, 'fold', true], [48.1, 30.9, 'board', true], [41.4, 30.8, 'hips', false], [30.2, 31.6, 'clap', false], [35.4, 30.8, 'board', false], [55.6, 30.8, 'point', true], [62.7, 30.7, 'hips', false], [70.6, 31.4, 'fold', false]];
    line.forEach(([x, d, pose, set], i) => person(F, x + (R() - 0.5) * 1.2, s * d, (s > 0 ? Math.PI : 0) + (R() - 0.5) * 0.9, { shirt: i % 4 === 3 ? '#e9ecee' : i % 3 === 1 ? dark : cloth, pants: i % 2 ? '#c5b48e' : '#232a33', skin: pick(SKIN), hat: R() < 0.72 ? (i % 2 ? main : dark) : null, pose, set, k: 0.97 + R() * 0.08 }));
  }

  // Television, photographers and stewards: the same in every ground.
  press(S, F, R, pick) {
    for (const x of [-16.5, 116.5]) for (const z of [-21, 21]) { const ry = Math.atan2(50 - x, -z * 0.6); S.box([x, 0.4, z], [2.6, 0.8, 2.6], '#333c47', ry); S.box([x, 0.82, z], [2.8, 0.05, 2.8], '#7f8a96', ry); person(F, x - Math.sin(ry) * 0.5, z - Math.cos(ry) * 0.5, ry, { shirt: '#20262e', pants: '#20262e', skin: pick(SKIN), hat: '#20262e', pose: 'camera', y: 0.84 }); }
    for (const [x, z] of [[24.5, 31], [75.5, 31], [24.5, -31], [75.5, -31]]) { person(F, x, z * 1.02, z > 0 ? Math.PI : 0, { shirt: '#20262e', pants: '#30363e', skin: pick(SKIN), hat: '#20262e', pose: 'camera' }); S.box([x + 1.5, 0.45, z * 1.07], [0.9, 0.9, 0.6], '#262d35'); }
    for (const x of [-15.2, 115.2]) for (const z of [-15, -12.6, -9.8, 9.4, 12.2, 15.3]) person(F, x + (R() - 0.5) * 0.8, z, (x < 0 ? 1 : -1) * Math.PI * 0.5 + (R() - 0.5) * 0.5, { shirt: pick(['#c9772a', '#c9772a', '#39424d', '#6d7985']), pants: '#2f3640', skin: pick(SKIN), hat: R() < 0.4 ? '#39424d' : null, pose: 'kneel' });
    // Stewards with their backs to the game, watching the stands.
    for (const s of [-1, 1]) { for (const x of [-4, 14, 84, 103]) person(F, x, s * 35.7, s > 0 ? 0 : Math.PI, { shirt: '#d9e021', pants: '#1f252c', skin: pick(SKIN), hat: '#1f252c', pose: R() < 0.5 ? 'fold' : 'stand' }); for (const z of [-12, 12]) person(F, s > 0 ? 122.6 : -22.6, z, s > 0 ? Math.PI / 2 : -Math.PI / 2, { shirt: '#d9e021', pants: '#1f252c', skin: pick(SKIN), hat: '#1f252c', pose: R() < 0.5 ? 'fold' : 'stand' }); }
    // Soft markers along both touchlines every ten yards.
    for (const s of [-1, 1]) for (let x = 0; x <= 100; x += 10) S.box([x, 0.22, s * 29.7], [0.5, 0.44, 0.16], '#ff7a1a');
  }

  // The officials level with the ball and the two men on the chains, each a little mesh of his own
  // that slides along the touchline between plays.
  buildCrew() {
    const add = (draw, at, off) => { const S = new Shape(); draw(S); const m = S.mesh(this.mat); m.castShadow = true; m.frustumCulled = false; this.group.add(m); this.crew.push({ m, at, off, back: 0, z: 0 }); }; this.crew = [];
    const red = { shirt: '#e2562a', pants: '#20262e', hat: '#20262e' };
    add((S) => { person(S, 0, -HALF_W - 1.98, 0, { ...red, skin: SKIN[2], pose: 'hold' }); official(S, -1.5, -HALF_W - 1.25, 0.25, 'hips'); }, 'los', -1); add((S) => person(S, 0, -HALF_W - 1.98, 0, { ...red, skin: SKIN[0], pose: 'hold' }), 'stake', -1);
    add((S) => official(S, 0.6, HALF_W + 1.4, Math.PI, 'stand'), 'los', 1);
  }
  // info: { los, stake (null when there is no line to gain), ball: {x, z} }.
  move(dt, cut = false, info = null) {
    if (info) { this.los = info.los; this.stakeX = info.stake; }
    for (const c of this.crew) {
      const want = c.at === 'los' ? this.los : this.stakeX; c.m.visible = want != null; if (want == null) continue;
      const p = c.m.position; p.x = cut || Math.abs(want - p.x) > 25 ? want : p.x + Math.max(-9 * dt, Math.min(9 * dt, want - p.x));
      // When a runner comes their way they give ground toward the wall.
      const b = info?.ball, near = b ? Math.max(0, 1 - Math.hypot(b.x - p.x, b.z - c.off * (HALF_W + 1.5)) / 6) : 0; c.back += ((near > 0 ? Math.min(3, near * 5) : 0) - c.back) * (1 - Math.exp(-dt * 5)); p.z = c.off * c.back;
    }
  }
}
const DRUM = new THREE.CylinderGeometry(0.3, 0.27, 0.68, 10), LID = new THREE.CylinderGeometry(0.31, 0.31, 0.1, 10);
