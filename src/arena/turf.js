// The playing surface: one plane from wall to wall whose grass, mowing, wear, lines and paint are
// worked out in the shader. The lines are drawn from their measurements, each covering exactly
// the share of a pixel it should, so they are sharp under the lens and do not shimmer at the far
// end of a low shot; the end zones, the numbers and the crest come from one painted sheet.
import * as THREE from 'three';
import { kitOf } from '../kits.js';
import { paintEndZone } from '../kitdraw.js';
import { logoDataUrl } from '../logos.js';
import { FONT, FIELD_W, canvas, rng } from './shape.js';
import { SHADE } from './light.js';

// ---------- grass and noise ----------
// One 512 texel tile, four unrelated pictures in its four parts: red single blades (2.6 yards of
// them), green clumps, blue broad soft patches (the clouds are made of it too), alpha dirt.
const S = 512; let grassTile = null;
function tileNoise(base, octaves, seed) {
  const out = new Float32Array(S * S); let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++, amp *= 0.5) {
    const n = base << o, R = rng(seed + o * 7919), L = Float32Array.from({ length: n * n }, R), I = new Uint16Array(S), J = new Uint16Array(S), W = new Float32Array(S);
    for (let i = 0; i < S; i++) { const u = (i / S) * n, k = Math.floor(u), f = u - k; I[i] = k; J[i] = (k + 1) % n; W[i] = f * f * (3 - 2 * f); }
    for (let j = 0; j < S; j++) { const a = I[j] * n, b = J[j] * n, w = W[j]; for (let i = 0; i < S; i++) { const p = L[a + I[i]], q = L[b + I[i]], v = W[i]; out[j * S + i] += amp * ((p + (L[a + J[i]] - p) * v) * (1 - w) + (q + (L[b + J[i]] - q) * v) * w); } }
    sum += amp;
  }
  for (let k = 0; k < out.length; k++) out[k] = Math.min(1, Math.max(0, (out[k] / sum - 0.5) * 1.9 + 0.5));
  return out;
}
export function noiseData() {
  if (grassTile) return grassTile;
  const [c, x] = canvas(S, S), R = rng(4711); x.fillStyle = '#3a3a3a'; x.fillRect(0, 0, S, S); x.lineCap = 'round';
  for (let level = 0; level < 14; level++) {
    const v = Math.round(52 + level * 13 + R() * 6); x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = 1.5 + R() * 1.4; x.beginPath();
    for (let k = 0; k < 1700; k++) {
      const px = R() * S, py = R() * S, L = 6 + R() * 13, a = -Math.PI / 2 + (R() - 0.5) * 1.1, qx = px + Math.cos(a) * L, qy = py + Math.sin(a) * L, bend = (R() - 0.5) * 3;
      for (const ox of px < 32 ? [0, S] : px > S - 32 ? [0, -S] : [0]) for (const oy of py < 34 ? [0, S] : [0]) { x.moveTo(px + ox, py + oy); x.quadraticCurveTo((px + qx) / 2 + bend + ox, (py + qy) / 2 + oy, qx + ox, qy + oy); }
    }
    x.stroke();
  }
  const blades = x.getImageData(0, 0, S, S).data, clump = tileNoise(16, 3, 101), broad = tileNoise(4, 5, 202), dirt = tileNoise(9, 4, 303), d = new Uint8Array(S * S * 4);
  for (let k = 0; k < S * S; k++) { d[k * 4] = blades[k * 4]; d[k * 4 + 1] = clump[k] * 255; d[k * 4 + 2] = broad[k] * 255; d[k * 4 + 3] = dirt[k] * 255; }
  return (grassTile = d);
}
export function grassTexture(renderer) {
  const t = new THREE.DataTexture(noiseData(), S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t;
}

// ---------- the painted sheet ----------
// Where each piece sits on it, in pixels, and how many pixels it has to a yard.
const PW = 1536, PH = 1920, EZ = PH / FIELD_W, EZ2 = 376, LOGO = [764, 6, 552, 55.2], NUM = [764, 566, 320, 128, 48.4];
const FRAG = /* glsl */`
  uniform sampler2D uGrass, uPaint, uBoards; uniform vec3 uTurfA, uTurfB, uDry, uInk, uTeamA, uTeamB; uniform vec4 uMowA, uMowB; uniform vec2 uDrift; uniform float uGlow, uWet, uSnow, uWear, uSpill, uBoardAt, uLines, uTime, uGain;
  float band(float d, float hw, float fw) { return max(0.0, min(d + 0.5 * fw, hw) - max(d - 0.5 * fw, -hw)) / fw; }
  // A painted line, never thinner than a third of a pixel, so the far ones stay lines.
  float stroke(float d, float hw, float fw) { return band(d, max(hw, min(fw, 1.1) * 0.36), fw); }
  float inside(float d, float fw) { return clamp(d / fw + 0.5, 0.0, 1.0); }
  float mown(vec4 m, vec2 p, vec2 fw) { float f = (abs(m.x) * fw.x + abs(m.y) * fw.y) / m.z; return clamp(sin(3.14159265 * dot(p, m.xy) / m.z) / max(0.05, 4.0 * f), -1.0, 1.0) * smoothstep(1.3, 0.4, f); }
`;
const TURF = /* glsl */`
  vec2 P = vWp.xz, dX = dFdx(P), dY = dFdy(P), fw = max(vec2(length(vec2(dX.x, dY.x)), length(vec2(dX.y, dY.y))), vec2(1e-4));
  float dist = length(vWp - cameraPosition), close = smoothstep(34.0, 6.0, dist); vec3 eye = (cameraPosition - vWp) / dist;
  vec4 g1 = texture2D(uGrass, P.yx * 0.39), g2 = texture2D(uGrass, P * 0.043 + 0.37), g3 = texture2D(uGrass, P.yx * vec2(1.07, 0.93) * 0.121 + 0.13);
  float blade = g1.r - 0.47, az = abs(P.y), ax = abs(P.x - 50.0);
  // The paint lies on the blades, so close up its edges are as ragged as they are, where a blade
  // is wide enough on the screen to see; in between they are only soft.
  float near = max(fw.x, fw.y); vec2 Q = P + vec2(blade, g1.g - 0.5) * 0.05 * smoothstep(0.045, 0.012, near); float qz = abs(Q.y); fw *= 1.0 + 0.6 * close;
  float field = step(az, 26.65) * step(ax, 60.0), lit = 1.0;
  // Mowing: bands that lean away from you are the light ones.
  float lean = mown(uMowA, P, fw) * mix(1.0, mown(uMowB, P, fw), uMowB.w); lean *= uMowA.w * (0.55 + 0.45 * abs(eye.x)) * (ax < 62.0 && az < 28.65 ? 1.0 : 0.45);
  vec3 turf = mix(uTurfA, uTurfB, 0.5 + 0.5 * lean);
  turf *= 1.0 + (g2.b - 0.5) * 0.15 + (g3.g - 0.5) * 0.17 + (g1.g - 0.5) * 0.16 * close;
  turf = mix(turf, turf * vec3(1.22, 1.08, 0.72), smoothstep(0.55, 0.9, g2.a) * 0.2);
  turf *= 1.0 + blade * (0.4 + 0.75 * close);
  // Where the lines meet every snap the grass is thin and dry, and round the benches.
  float wear = exp(-P.y * P.y / 26.0) * smoothstep(3.0, 24.0, P.x) * smoothstep(97.0, 76.0, P.x) * smoothstep(0.42, 0.86, g2.a * 0.35 + g3.b * 0.4 + g1.g * 0.25);
  wear = max(wear, smoothstep(5.2, 2.0, abs(az - 32.2)) * smoothstep(29.0, 20.0, ax) * smoothstep(0.3, 0.75, g3.a) * 0.8) * uWear;
  turf = mix(turf, uDry * (0.82 + g1.r * 0.42 + (g3.g - 0.5) * 0.3), wear * (0.22 + 0.36 * g1.g));
  if (field < 0.5) turf *= 0.74;
  // The lines.
  float ink = 0.0, halo = 0.0, dl = 1e3;
  if (ax < 64.0 && az < 31.0) {
    float in1 = inside(26.55 - qz, fw.y), n5 = floor(Q.x / 5.0 + 0.5), l5 = Q.x - n5 * 5.0, on = step(0.5, n5) * step(n5, 19.5), far = smoothstep(4.6, 2.2, fw.x);
    ink = stroke(l5, 0.085, fw.x) * in1 * on * mix(0.35, 1.0, far); dl = on > 0.5 ? abs(l5) : 1e3;
    float goal = abs(ax - 50.0); ink = max(ink, stroke(abs(Q.x - 50.0) - 50.0, 0.17, fw.x) * in1); dl = min(dl, goal);
    if (ax < 49.5) {
      float l1 = Q.x - floor(Q.x + 0.5), tick = stroke(l1, 0.062, fw.x) * (1.0 - step(abs(l5), 0.5));
      ink = max(ink, tick * max(band(qz - 3.415, 0.335, fw.y), band(qz - 26.05, 0.42, fw.y)));
      ink = max(ink, stroke(abs(Q.x - 50.0) - 48.0, 0.06, fw.x) * band(Q.y, 0.5, fw.y));
    }
    float rim = inside(28.65 - qz, fw.y) * inside(62.0 - abs(Q.x - 50.0), fw.x) - inside(26.65 - qz, fw.y) * inside(60.0 - abs(Q.x - 50.0), fw.x);
    ink = max(ink, rim); halo = exp(-max(0.0, dl - 0.08) * 5.5) * step(qz, 26.65) * 0.5;
    // The line nobody but the teams crosses: dashed, past the white border.
    ink = max(ink, stroke(qz - 30.2, 0.05, fw.y) * step(abs(Q.x - 50.0), 30.0) * smoothstep(-0.2, 0.2, sin(Q.x * 3.14159)) * 0.75);
  }
  vec3 paint = uInk;
  float cover = ink, swept = 0.0;
  // The painted sheet: the end zones, the crest, the numbers.
  { vec2 at = vec2(-1.0); float k = 0.0; bool number = false;
    if (field > 0.5) {
      if (ax > 50.0) { at = vec2(P.x < 0.0 ? Q.x + 10.0 : Q.x - 100.0, Q.y + 26.65) * ${EZ.toFixed(4)}; at.x = clamp(at.x, 0.0, ${(10 * EZ).toFixed(1)}) + (P.x < 0.0 ? 0.0 : ${EZ2.toFixed(1)}); k = ${EZ.toFixed(4)}; }
      else if (ax < 5.0 && az < 5.0) { at = vec2(${LOGO[0]}.0, ${LOGO[1]}.0) + (Q - vec2(45.0, -5.0)) * ${LOGO[3].toFixed(1)}; k = ${LOGO[3].toFixed(1)}; }
      else if (abs(az - 18.65) < 1.3) {
        float n = floor(P.x / 10.0 + 0.5), s = sign(P.y); vec2 q = vec2(Q.x - n * 10.0, Q.y - s * 18.65) * s;
        if (abs(q.x) < 3.25 && n > 0.5 && n < 9.5) { float side = (n < 5.0 ? -1.0 : 1.0) * s; if (abs(q.x) > 2.05) q.x = q.x * side > 0.0 ? -abs(q.x) : abs(q.x); n = min(n, 10.0 - n); number = true; k = ${NUM[4].toFixed(1)}; at = vec2(${NUM[0]}.0 + 160.0, ${NUM[1]}.0 + 64.0 + (n - 1.0) * 136.0) + q * k; }
      }
    }
    if (k > 0.0) { vec2 z = vec2(${PW}.0, ${PH}.0); vec4 t = textureGrad(uPaint, at / z, dX * k / z, dY * k / z); if (uSnow > 0.0 && ax < 50.0) swept = smoothstep(0.05, 0.22, textureLod(uPaint, at / z, 5.0).a + (g3.g - 0.5) * 0.08); if (number) { t.rgb = uInk; float s = clamp(1.6 / (length(dX) * k + 0.6), 0.0, 2.2); t.a = clamp((t.a - 0.5) * (1.0 + s) + 0.5, 0.0, 1.0); ink = max(ink, t.a); }
      else t.rgb *= 1.06; paint = mix(t.rgb, uInk, cover); cover = max(cover, t.a * 0.96); if (!number && t.a > 0.3) halo *= 0.3; }
  }
  // Paint wears off where the play is, and shows the grass it lies on.
  cover *= 1.0 - (0.25 + 0.45 * wear) * smoothstep(0.1, -0.32, blade) * close; cover *= 1.0 - 0.3 * wear * g3.a;
  turf = mix(turf, paint * (1.0 + blade * 0.42 * close), cover * uLines);
  if (uSnow > 0.0) {
    // Snow lies white on everything the grounds crew has not swept: a strip along each line and round each hash mark (never
    // thinner than a pixel, so the far ones still show), the numbers and the crest. It is trodden
    // down, not through, where the teams line up, and lies in patches in the end zones, so their
    // names read.
    // Green patches between the lines made the field a camouflage net; the drifts are in its shade.
    float mid = exp(-P.y * P.y / 160.0) * step(ax, 50.0), lie = uSnow * (0.80 + 0.40 * g2.b + 0.3 * (g3.b - 0.5)) - wear * 0.35 - mid * 0.1, clean = min(min(dl, ax < 49.5 ? length(vec2(Q.x - floor(Q.x + 0.5), max(0.0, abs(qz - 3.415) - 0.335))) : 1e3), min(abs(qz - 26.65), abs(ax - 60.0))) + (g3.g - 0.5) * 0.16;
    vec3 snow = mix(vec3(0.64, 0.74, 0.90), vec3(0.90, 0.95, 1.0), smoothstep(0.22, 0.72, g2.b * 0.6 + g3.b * 0.4)) * (0.86 + g1.r * 0.25) * (1.0 - mid * 0.2 * smoothstep(0.52, 0.8, g3.g));
    lie *= smoothstep(0.1, 0.1 + max(0.32, fw.x * 0.8), clean) * (1.0 - swept); turf = mix(turf, snow, clamp((lie - 0.42) * 3.2, 0.0, field > 0.5 && ax > 50.0 ? 0.1 + 0.7 * smoothstep(0.42, 0.66, g2.b * 0.55 + g3.b * 0.45) : 0.92));
  }
  if (uDrift.x > 0.0) {
    // Sand running over the grass in long streamers, a gust at a time, thinner over the paint.
    vec2 W = vec2(dot(P, vec2(0.42, 0.9075)), dot(P, vec2(-0.9075, 0.42))); float t = uTime * uDrift.y;
    float gust = texture2D(uGrass, vec2(W.x * 0.0055 - t * 0.075, W.y * 0.012 + 0.2)).b, a = texture2D(uGrass, vec2(W.x * 0.017 - t * 0.23, W.y * 0.13 + gust * 0.12)).b, b = texture2D(uGrass, vec2(W.x * 0.05 - t * 0.68, W.y * 0.36)).g;
    float run = smoothstep(0.38, 0.9, a * 0.72 + b * 0.42) * smoothstep(0.32, 0.7, gust); turf = mix(turf, vec3(0.85, 0.70, 0.48) * (0.86 + g1.r * 0.24), uDrift.x * (0.07 + 0.46 * run) * (1.0 - 0.6 * cover));
  }
  vec4 pool = texture2D(uPool, (P + vec2(30.0, 50.0)) / vec2(160.0, 100.0));
  vec3 shade = mix(vec3(pool.g * 0.8 * uGain), uTone * (0.16 + 1.0 * pow(pool.r, 1.5)) * uPulse, uNight);
  diffuseColor.rgb = turf * shade;
  // At night the paint catches the lamps, and the grass beside it a little.
  totalEmissiveRadiance += (uInk * ink * 0.55 + turf * halo * 0.35) * uGlow * shade;
  // The boards throw their colors on the ground in front of them.
  if (uSpill > 0.0) { float dz = 37.0 - az, dw = 74.0 - ax, w = min(dz, dw); if (w < 11.0) { float u = dz < dw ? (P.y < 0.0 ? P.x + 11.0 : 122.0 + 18.38 + 48.0 + 18.38 + 111.0 - P.x) : (P.x > 50.0 ? 122.0 + 18.38 + P.y + 24.0 : 244.0 + 55.15 + 48.0 + 24.0 - P.y); vec3 b = textureLod(uBoards, vec2(u / uBoardAt, 0.5), 4.5).rgb; totalEmissiveRadiance += b * (0.35 + 0.65 * g1.r) * exp(-w * 0.42) * uSpill; } }
  if (uWet > 0.0) {
    // Standing water: under each bank of lamps its light lies on the grass as one long broken
    // streak toward you, the way street lamps do on a wet road (the banks: see banksOf in stands.js).
    vec2 C = cameraPosition.xz, go = P - C; float al = max(length(go), 0.1), h = max(cameraPosition.y, 0.5); go /= al; go += vec2(lessThan(abs(go), vec2(1e-3))) * 2e-3;
    float te = (50.0 + sign(go.x) * 90.6 - C.x) / go.x, ts = (sign(go.y) * 44.5 - C.y) / go.y, jag = (g3.g - 0.5) * 3.4 + blade * 4.0 * close, ze = (abs(C.y + go.y * te) - 26.2 + jag) / 4.2, xs = C.x + go.x * ts - 50.0, bx = (abs(mod(xs + 10.42, 20.83) - 10.42) + jag) / 5.5, me = log(al * (h + 19.0) / (te * h)), ms = log(al * (h + 17.3) / (ts * h));
    float streak = exp(-ze * ze - me * me * 0.9) + exp(-bx * bx - ms * ms * 0.9) * smoothstep(75.0, 66.0, abs(xs)), low = 1.0 - max(eye.y, 0.0), puddle = smoothstep(0.3, 0.8, g2.a * 0.6 + g3.b * 0.45);
    diffuseColor.rgb *= 1.0 - uWet * (0.1 + 0.26 * puddle); totalEmissiveRadiance += uWet * (1.0 - cover * 0.6) * (vec3(0.80, 0.90, 1.0) * streak * smoothstep(0.1, 1.0, uNight) * low * low * low * mix(1.0, 0.36, smoothstep(6.5, 13.0, cameraPosition.y)) * (0.3 + 0.42 * puddle) * (0.45 + 1.1 * g1.r) + mix(vec3(0.62, 0.68, 0.74), vec3(0.10, 0.15, 0.25), uNight) * pow(low, 5.0) * puddle * 0.3);
  }
`;

export class Turf {
  constructor(U, renderer) {
    [this.canvas, this.ctx] = canvas(PW, PH);
    const t = (this.sheet = new THREE.CanvasTexture(this.canvas)); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); t.minFilter = THREE.LinearMipmapLinearFilter;
    const c = (v) => ({ value: new THREE.Color(v) }), n = (v) => ({ value: v });
    this.uni = { uGrass: U.uGrass, uPaint: n(t), uBoards: n(null), uBoardAt: n(59.08), uTurfA: c('#2c7a3a'), uTurfB: c('#378a42'), uDry: c('#7c7646'), uInk: c('#eef2ea'), uTeamA: c('#fff'), uTeamB: c('#fff'),
      uMowA: n(new THREE.Vector4(1, 0, 5, 1)), uMowB: n(new THREE.Vector4(0, 1, 10, 0)), uGlow: n(0), uWet: n(0), uSnow: n(0), uDrift: n(new THREE.Vector2(0, 1)), uWear: n(0.8), uSpill: n(0), uLines: n(1), uGain: n(1) };
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni); for (const k of ['uPool', 'uNight', 'uPulse', 'uEmit', 'uStand', 'uTone', 'uSun', 'uTime']) sh.uniforms[k] = U[k];
      sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'varying vec3 vWp;\n' + SHADE + FRAG + sh.fragmentShader.replace('#include <map_fragment>', TURF);
    };
    mat.customProgramCacheKey = () => 'turf';
    // (In tiles: as two triangles from corner to corner, cut off behind the lens, it had a seam right
    // across the field that let specks of what is under it through.)
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(152, 78, 38, 20), mat); this.mesh.rotation.x = -Math.PI / 2; this.mesh.position.set(50, 0, 0); this.mesh.receiveShadow = true; this.mesh.renderOrder = 2;
  }

  // The two end zones, the numbers and the crest for this matchup. `view`: the way your camera
  // faces along the field, so both wordmarks read upright from it (0: each from the field).
  paint(teams, view, still = () => true) {
    const x = this.ctx; x.clearRect(0, 0, PW, PH);
    x.save(); x.scale(1, 1);
    paintEndZone(x, 0, PH, EZ, teams[0], true, view || -1); paintEndZone(x, EZ2, PH, EZ, teams[1], false, view || 1); x.restore();
    // The sheet's end zones reach their full width, so nothing bleeds in at their edges.
    x.fillStyle = teams[0].color; x.fillRect(10 * EZ - 1, 0, 9, PH); x.fillStyle = teams[1].color; x.fillRect(EZ2 - 8, 0, 9, PH); x.fillRect(EZ2 + 10 * EZ - 1, 0, 9, PH);
    // 10 to 50, each with the arrow toward the nearer goal line at its left.
    const [nx, ny, nw, nh, k] = NUM; x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 1; i <= 5; i++) {
      const cx = nx + nw / 2, cy = ny + (i - 1) * 136 + nh / 2; x.font = FONT(800, 2.75 * k);
      for (const [d, o] of [[i, -0.95], [i === 5 ? 0 : 0, 0.95]]) { x.save(); x.translate(cx + o * k, cy + k * 0.08); x.scale(1.24, 1); x.fillText(String(d), 0, 0); x.restore(); }
      if (i < 5) { x.beginPath(); x.moveTo(cx - 2.25 * k, cy - 0.62 * k); x.lineTo(cx - 2.25 * k, cy + 0.02 * k); x.lineTo(cx - 3.05 * k, cy - 0.3 * k); x.closePath(); x.fill(); }
    }
    // Midfield: the home team's crest once its picture has loaded; the league's own Poké Ball when
    // there is no home team (the main menu).
    const [lx, ly, lw] = LOGO, R = lw / 2, cx = lx + R, cy = ly + R;
    if (teams[0]?.abbr && teams[0].abbr !== 'PKB') {
      const img = new Image();
      img.onload = () => { if (!still()) return; x.save(); x.translate(cx, cy); x.rotate(view < 0 ? -Math.PI / 2 : Math.PI / 2); x.globalAlpha = 0.95; const r = R * 0.93; x.drawImage(img, -r, -r, r * 2, r * 2); x.restore(); this.sheet.needsUpdate = true; };
      try { img.src = logoDataUrl(teams[0], 512); } catch { /* no crest: plain grass */ }
    } else {
      x.save(); x.translate(cx, cy); x.rotate(view < 0 ? -Math.PI / 2 : Math.PI / 2); x.globalAlpha = 0.9; const r = R * 0.66;
      x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.fillStyle = '#eef0ea'; x.fill(); x.beginPath(); x.arc(0, 0, r, Math.PI, Math.PI * 2); x.fillStyle = '#d8283a'; x.fill();
      x.fillStyle = '#10202c'; x.fillRect(-r, -r * 0.11, r * 2, r * 0.22); x.beginPath(); x.arc(0, 0, r * 0.32, 0, Math.PI * 2); x.fill(); x.beginPath(); x.arc(0, 0, r * 0.19, 0, Math.PI * 2); x.fillStyle = '#eef0ea'; x.fill();
      x.lineWidth = r * 0.09; x.strokeStyle = '#10202c'; x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.stroke(); x.restore();
    }
    this.uni.uTeamA.value.set(kitOf(teams[0]).color); this.uni.uTeamB.value.set(kitOf(teams[1]).color);
    this.sheet.needsUpdate = true;
  }
}
