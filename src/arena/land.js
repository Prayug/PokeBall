// What every venue's surroundings are made of: the ground out to the horizon, solid things in one
// merged mesh (houses, trees, cars, hills) with windows that light up after dark, and lamps: soft
// pools on the ground, points of light in the air, headlights moving along a road.
import * as THREE from 'three';
import { SHADE } from './light.js';

const N3 = /* glsl */`float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\n`;

// Everything solid out there. A corner's glow is as in arenaMaterial, and -3 is a wall with rows
// of windows: glass by day, about a third of them lit after dark (uLit changes how many); -4 is
// cloth in the home team's color.
export function landMaterial(U, { lit = 0.32, warm = '#ffc982', cool = '#a9cdf2', cell = [2.3, 3.2], double = false } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: double ? THREE.DoubleSide : THREE.FrontSide }), own = (m.userData.uni = { uLitK: { value: lit }, uWarm: { value: new THREE.Color(warm) }, uCool: { value: new THREE.Color(cool) }, uCell: { value: new THREE.Vector2(...cell) }, uDim: { value: 1 } });
  m.onBeforeCompile = (sh) => {
    for (const k of ['uPool', 'uNight', 'uPulse', 'uEmit', 'uStand', 'uTone', 'uSun', 'uSnow', 'uHome']) sh.uniforms[k] = U[k]; Object.assign(sh.uniforms, own);
    sh.vertexShader = 'varying vec3 vWp, vWn;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * objectNormal;');
    sh.fragmentShader = 'varying vec3 vWp, vWn; uniform float uLitK, uDim, uSnow; uniform vec3 uHome, uWarm, uCool; uniform vec2 uCell; vec3 pane_;\n' + SHADE + N3 + sh.fragmentShader.replace('#include <color_fragment>', `
      vec3 paint = vColor.rgb; pane_ = vec3(0.0); if (vColor.a < -3.5) paint *= uHome; float o = arenaOut(vWp), far = mix(1.0, uStand.z * uDim, uNight);
      if (vColor.a < -2.5 && vColor.a > -3.5 && abs(vWn.y) < 0.5) {
        vec2 g = vec2(abs(vWn.x) > abs(vWn.z) ? vWp.z : vWp.x, vWp.y) / uCell, id = floor(g), f = fract(g) - 0.5, w = fwidth(g), e = smoothstep(vec2(0.36, 0.3) + w * 0.6, vec2(0.36, 0.3) - w * 0.6, abs(f));
        float blur = smoothstep(0.3, 0.85, max(w.x, w.y)), pane = mix(e.x * e.y, 0.42, blur), h = hash12(id + floor(vWn.xz * 3.0 + 5.0) * 17.0), row = hash12(vec2(id.y, floor(vWn.x * 2.0) + 9.0));
        float on = mix(smoothstep(1.0 - uLitK, 1.02 - uLitK, h * 0.75 + row * 0.25), uLitK * 0.8, blur);
        paint = mix(paint, mix(vec3(0.16, 0.25, 0.34), vec3(0.42, 0.58, 0.72), smoothstep(0.0, 90.0, vWp.y)), pane * 0.72 * (1.0 - uNight * 0.6));
        pane_ = mix(uWarm, uCool, step(0.72, hash12(id.yx * 1.7 + 3.1))) * pane * on * (0.3 + 0.6 * h) * smoothstep(0.15, 0.8, uNight);
      }
      if (uSnow > 0.0) paint = mix(paint, vec3(0.84, 0.90, 0.97), uSnow * 0.94 * smoothstep(0.3, 0.7, vWn.y));
      diffuseColor.rgb *= paint * (1.0 - min(1.0, max(vColor.a, 0.0)) * 0.6) * far;
      // The ground lights its own surroundings: the glow over the roofs, and lights at its foot.
      totalEmissiveRadiance += vColor.rgb * max(vColor.a, 0.0) * uEmit + (vColor.a < -3.5 ? paint * 0.55 : vec3(0.0)) + paint * uNight * (exp(-max(o - 18.0, 0.0) * 0.055) * vec3(0.20, 0.25, 0.36) + smoothstep(34.0, 20.0, o) * exp(-max(vWp.y, 0.0) * 0.17) * vec3(0.42, 0.36, 0.28));`)
      .replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth); gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
        gl_FragColor.rgb += pane_ * (1.0 - 0.62 * fogFactor);
      #endif`);
  };
  m.customProgramCacheKey = () => 'land'; return m;
}

// The ground: one big disc, two greens (or sands, or snows) in broad patches with a finer grain,
// and round the building a paved walk with its joints.
// shape: [radius along x, radius across, width of the beach, its color] makes it an island with
// a wandering shore (coast()) that slopes into the water.
export function ground(U, { a, b, c = null, walk = '#8b929b', size = 1150, y = -0.06, glow = 1, y0 = 1, shape = null }) {
  const col = (v) => ({ value: new THREE.Color(v) }), uni = { uA: col(a), uB: col(b), uC: col(c ?? b), uWalk: col(walk), uGrass: U.uGrass, uGlowK: { value: glow }, uWalkOn: { value: y0 }, uShape: { value: new THREE.Vector4(shape?.[0] ?? 1, shape?.[1] ?? 1, shape?.[2] ?? 0, shape ? 1 : 0) }, uSand: col(shape?.[3] ?? '#ffffff') }, m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni); for (const k of ['uPool', 'uNight', 'uPulse', 'uEmit', 'uStand', 'uTone', 'uSun', 'uSnow']) sh.uniforms[k] = U[k];
    sh.vertexShader = 'varying vec3 vWp; varying vec2 vLp;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vLp = transformed.xz;');
    sh.fragmentShader = 'varying vec3 vWp; varying vec2 vLp; uniform vec4 uShape; uniform vec3 uA, uB, uC, uWalk, uSand; uniform sampler2D uGrass; uniform float uGlowK, uWalkOn, uSnow;\n' + COAST + SHADE + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 P = vWp.xz; float o = arenaOut(vWp); vec4 n1 = texture2D(uGrass, P * 0.0021), n2 = texture2D(uGrass, P.yx * 0.017 + 0.3), n3 = texture2D(uGrass, P * 0.11);
      vec3 g = mix(uA, uB, smoothstep(0.35, 0.65, n1.b * 0.6 + n2.b * 0.4)); g = mix(g, uC, smoothstep(0.5, 0.8, n1.a * 0.7 + n2.a * 0.3)); g *= 0.86 + 0.18 * n2.g + 0.12 * n3.g;
      if (uShape.w > 0.5) { float e = -shore(vLp, uShape.xy), s = smoothstep(uShape.z + 2.0, uShape.z - 2.0, e + (n2.b - 0.5) * 9.0); g = mix(g, uSand * (0.82 + 0.2 * n2.g + 0.14 * n3.g) * mix(0.62, 1.0, smoothstep(0.5, 4.5, e + (n2.g - 0.5) * 3.0)), s); }
      float walk = smoothstep(31.5, 31.0, o) * uWalkOn; vec2 t = abs(fract(P / 3.0) - 0.5), fw = fwidth(P / 3.0); float joint = max(smoothstep(0.5 - 0.03 - fw.x, 0.5, t.x), smoothstep(0.5 - 0.03 - fw.y, 0.5, t.y)) * clamp(1.0 - max(fw.x, fw.y) * 2.5, 0.0, 1.0);
      g = mix(g, uWalk * (0.9 + 0.16 * n2.g) * (1.0 - joint * 0.35), walk);
      if (uSnow > 0.0) g = mix(g, vec3(0.80, 0.87, 0.95) * (0.84 + 0.22 * n2.g), uSnow * mix(smoothstep(0.2, 0.45, n2.b * 0.6 + n3.g * 0.4), 0.45 + 0.3 * n2.b, walk));
      diffuseColor.rgb = g * mix(1.0, uStand.z, uNight);
      totalEmissiveRadiance += g * uNight * uGlowK * (exp(-max(o - 18.0, 0.0) * 0.045) * vec3(0.24, 0.30, 0.42) + smoothstep(33.0, 19.0, o) * vec3(0.30, 0.25, 0.19));`);
  };
  m.customProgramCacheKey = () => 'ground';
  const mesh = new THREE.Mesh(shape ? island(shape) : new THREE.CircleGeometry(size, 72).rotateX(-Math.PI / 2), m); mesh.position.set(0, y, 0); mesh.renderOrder = 4; return mesh;
}

// How far the shore swings in and out as it goes round, the same for the land, the water and
// whatever stands along it. shore(): yards past the waterline (negative on land).
export const coast = (a) => 1 + 0.05 * Math.sin(2 * a + 0.6) + 0.035 * Math.sin(3 * a + 2.1) + 0.018 * Math.sin(7 * a);
const COAST = /* glsl */`float shore(vec2 p, vec2 r) { vec2 q = p / r; float a = atan(q.y, q.x); return (length(q) - (1.0 + 0.05 * sin(2.0 * a + 0.6) + 0.035 * sin(3.0 * a + 2.1) + 0.018 * sin(7.0 * a))) * min(r.x, r.y); }\n`;
function island([rx, rz, w]) {
  const N = 96, B = [[0, 0], [1 - w / rz, 0], [1, -1.15], [1 + 10 / rz, -3]], pos = [], idx = [];
  for (const [k, y] of B) for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2, c = coast(a) * k; pos.push(Math.cos(a) * rx * c, y, Math.sin(a) * rz * c); }
  for (let b = 0; b < 3; b++) for (let i = 0; i < N; i++) { const p = b * (N + 1) + i, q = p + N + 1; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// Open water to the horizon: the sky lying in it, a broken path of light under the sun or the
// moon, and foam along the shore. set() takes the colors of the hour.
export function sea(U, { shape, y = -1.1, deep = '#0e4f78', shallow = '#2fa3a8' }) {
  const uni = { uTime: U.uTime, uGrass: U.uGrass, uNight: U.uNight, uShape: { value: new THREE.Vector2(shape[0], shape[1]) }, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) }, uHor: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uL: { value: new THREE.Vector3(1, 0.2, 0) }, uLc: { value: new THREE.Color() }, uFar: { value: new THREE.Vector2(260, 1100) } };
  const m = new THREE.Mesh(new THREE.CircleGeometry(1150, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: uni,
    vertexShader: 'varying vec3 vWp; varying vec2 vLp; void main() { vLp = position.xz; vec4 w = modelMatrix * vec4(position, 1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: COAST + /* glsl */`
      uniform sampler2D uGrass; uniform float uTime, uNight; uniform vec2 uShape, uFar; uniform vec3 uDeep, uShallow, uHor, uMid, uL, uLc; varying vec3 vWp; varying vec2 vLp;
      void main() {
        vec3 E = cameraPosition - vWp; float dist = length(E); E /= dist; vec2 P = vWp.xz; float t = uTime, calm = 1.0 / (1.0 + dist * 0.004);
        vec4 a = texture2D(uGrass, P * 0.021 + vec2(t * 0.006, t * 0.004)), b = texture2D(uGrass, P.yx * 0.0083 + vec2(-t * 0.003, t * 0.0024)), c = texture2D(uGrass, P * 0.063 - vec2(t * 0.011, t * 0.004));
        vec2 s = (vec2(a.b, a.g) - 0.5) * 0.30 + (vec2(b.g, b.b) - 0.5) * 0.26 + (vec2(c.g, c.b) - 0.5) * 0.2 * calm; vec3 N = normalize(vec3(s.x * (0.35 + 0.65 * calm), 1.0, s.y * (0.35 + 0.65 * calm))), R = reflect(-E, N); R.y = abs(R.y);
        float f = 0.03 + 0.97 * pow(1.0 - max(dot(N, E), 0.0), 5.0), e = shore(vLp, uShape);
        vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 46.0, e + (b.b - 0.5) * 30.0)); body *= mix(1.0, 0.16, uNight); body *= 0.86 + 0.3 * b.b;
        // The ground's own light falls on the water round the point.
        body += uNight * vec3(0.05, 0.10, 0.13) * exp(-max(e, 0.0) * 0.02);
        vec3 col = mix(body, mix(uHor, uMid, smoothstep(0.0, 0.45, R.y)), min(f, 0.75));
        float g = max(dot(R, uL), 0.0); col += uLc * (pow(g, 420.0) * 2.2 + pow(g, 60.0) * 0.26 + pow(g, 12.0) * 0.05);
        float w = sin(e * 0.75 + t * 0.7 + (a.b - 0.5) * 7.0), foam = smoothstep(0.72, 0.98, w) * smoothstep(13.0, 1.0, e) * smoothstep(0.35, 0.6, c.g + 0.2) + smoothstep(1.6, 0.2, e + (a.g - 0.5) * 2.5);
        col = mix(col, vec3(0.86, 0.93, 0.95) * mix(1.0, 0.3, uNight), clamp(foam, 0.0, 1.0) * 0.8);
        gl_FragColor = vec4(mix(col, uHor, smoothstep(uFar.x, uFar.y, dist)), 1.0);
        #include <colorspace_fragment>
      }` }));
  m.position.y = y; m.renderOrder = 5; m.userData.uni = uni; m.frustumCulled = false; return m;
}

// Lamps: additive cards in one draw call, only there after dark.
//   pool(x, z, r, color, k)     light lying on the ground
//   point(x, y, z, r, color, k, beat)   a lamp seen from afar; beat > 0 blinks, < 0 flickers
//   car(x, z, dx, dz, len, speed, phase, color, k)   one moving along a road and coming round again
//   wisp(x, y, z, r, color, k, round)   a drifting one, going slowly round the middle of the ground
export class Glows {
  constructor(U) { this.U = U; this.A = []; this.C = []; this.D = []; }
  pool(x, z, r, color, k = 1, y = 0.25) { return this.put([x, y, z, r], color, k, [0, 0, 0, 0], 1); }
  point(x, y, z, r, color, k = 1, beat = 0) { return this.put([x, y, z, r], color, k, [beat, 0, 0, 0], 0); }
  car(x, z, dx, dz, len, speed, phase, color, k = 1) { return this.put([x, 0.9, z, 1.6], color, k, [dx * len, dz * len, speed / len, phase], 2); }
  wisp(x, y, z, r, color, k, round) { return this.put([x, y, z, r], color, k, [round, 0, 0, 0], 3); }
  put(a, color, k, d, kind) { const c = _c.set(color); this.A.push(...a); this.C.push(c.r * k, c.g * k, c.b * k, kind); this.D.push(...d); return this; }
  mesh() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [n, L] of [['a', this.A], ['c', this.C], ['d', this.D]]) g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(L), 4)); g.instanceCount = this.A.length / 4;
    const fog = new THREE.Vector2(200, 900);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: this.U.uTime, uNight: this.U.uNight, uHaze: { value: fog }, uMin: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 a, c, d; uniform float uTime, uNight, uMin; uniform vec2 uHaze; varying vec2 vC; varying vec3 vCol; varying float vKind;
        void main() {
          vC = position.xy; vKind = c.a; vec3 p = a.xyz; float k = max(uMin, smoothstep(0.12, 0.7, uNight)), size = a.w; vec4 w;
          if (c.a > 2.5) { float t = d.x * uTime, s = sin(t), q = cos(t); p.xz = vec2(p.x * q - p.z * 1.3 * s, p.x / 1.3 * s + p.z * q); p.y += sin(uTime * 0.8 + a.x) * 2.0; k *= 0.7 + 0.3 * sin(uTime * 2.3 + a.z); }
          else if (c.a > 1.5) { float u = fract(d.w + uTime * d.z); p.xz += d.xy * u; k *= smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u); }
          else if (d.x != 0.0) k *= d.x > 0.0 ? 0.12 + 0.88 * smoothstep(0.35, 0.75, sin(uTime * d.x + a.x) * 0.5 + 0.5) : 0.8 + 0.2 * sin(uTime * -d.x + a.x * 3.0) * sin(uTime * -d.x * 1.7 + a.z);
          if (c.a > 0.5 && c.a < 1.5) { w = modelViewMatrix * vec4(p + vec3(position.x, 0.0, position.y) * size, 1.0); }
          else { w = modelViewMatrix * vec4(p, 1.0); size = max(size, -w.z * 0.0022); w.xy += position.xy * size; }
          float dist = -w.z; vCol = c.rgb * k * mix(1.0, 0.3, smoothstep(uHaze.x, uHaze.y, dist)); gl_Position = projectionMatrix * w; if (k < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `varying vec2 vC; varying vec3 vCol; varying float vKind; void main() { float r = length(vC), k = abs(vKind - 1.0) < 0.5 ? pow(max(0.0, 1.0 - r), 1.6) * 0.8 : exp(-r * r * 26.0) * 1.2 + 0.3 * exp(-r * 4.2) * (1.0 - smoothstep(0.6, 1.0, r)); gl_FragColor = vec4(vCol * k, 1.0); }` }));
    m.frustumCulled = false; m.renderOrder = 4; this.A = this.C = this.D = null; return m;
  }
}
const _c = new THREE.Color();

// Flames that never go out, for braziers: each a card turned to the lens. at: [x, y, z, height].
export function flames(U, at, inner = '#eafff0', outer = '#35d98a') {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(at.flat()), 4)); g.instanceCount = at.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uNoise: U.uGrass, uIn: { value: new THREE.Color(inner) }, uOut: { value: new THREE.Color(outer) }, uK: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'attribute vec4 a; varying vec2 vUv; varying float vS; void main() { vec4 w = modelMatrix * vec4(a.xyz, 1.0); vec2 r = normalize(vec2(cameraPosition.z - w.z, w.x - cameraPosition.x)); vec3 p = w.xyz; p.xz += r * position.x * a.w * 0.85; p.y += position.y * a.w - a.w * 0.06; vUv = vec2(position.x + 0.5, position.y); vS = a.x * 0.13 + a.z * 0.37; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uIn, uOut; uniform float uTime, uK; varying vec2 vUv; varying float vS; void main() { float n = texture2D(uNoise, vec2(vUv.x * 0.2 + vS, vUv.y * 0.3 - uTime * 0.55)).b * 0.62 + texture2D(uNoise, vec2(vUv.x * 0.45 - vS, vUv.y * 0.6 - uTime * 0.9)).b * 0.38; float w = mix(0.34, 0.1, vUv.y) + 0.1 * sin(vUv.y * 3.0), x = abs(vUv.x - 0.5 + (n - 0.5) * 0.5 * vUv.y) / w, k = smoothstep(1.0, 0.1, x) * smoothstep(1.0, 0.2, vUv.y + (0.5 - n) * 0.9) * smoothstep(0.0, 0.08, vUv.y), h = length((vUv - vec2(0.5, 0.35)) * vec2(1.9, 1.5)); gl_FragColor = vec4((mix(uOut, uIn, k * k) * k * 1.5 + uOut * 0.16 * max(0.0, 1.0 - h * 1.15)) * uK, 1.0); }` }));
  m.frustumCulled = false; m.renderOrder = 5; return m;
}

// ---------- things to put on it ----------
const BLOB = new THREE.IcosahedronGeometry(1, 0), BLOB1 = new THREE.IcosahedronGeometry(1, 1);
{ // Leaves are not a ball: each corner is pushed in or out a little, the same way at every face.
  for (const g of [BLOB, BLOB1]) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.14 * Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 + y * 2.9); p.setXYZ(i, x * k, y * k * (y < 0 ? 0.72 : 1), z * k); } g.computeVertexNormals(); }
}
const CONE = [6, 7].map((n) => new THREE.ConeGeometry(1, 1, n, 1, true).translate(0, 0.5, 0));
const tint = (c, k) => { _c.set(c); _c.offsetHSL(0, 0, k); return '#' + _c.getHexString(); };
// A leafy tree about h tall. glow: how much street light it catches after dark.
export function tree(S, R, x, z, h, color, { glow = 0.05, y = 0, near = false } = {}) {
  const r = h * (0.3 + R() * 0.07), t = h * 0.34, a = R() * 6.28; S.bar([x, y, z], [x, y + t + r * 0.4, z], h * 0.032, '#5b4636', glow, 4);
  S.add(near ? BLOB1 : BLOB, tint(color, (R() - 0.5) * 0.05), [x, y + t + r * 0.75, z], [0, a, 0], [r, r * 0.95, r], glow); S.add(BLOB, tint(color, 0.035), [x + Math.cos(a) * r * 0.5, y + t + r * 1.35, z + Math.sin(a) * r * 0.5], [0.4, a, 0], [r * 0.68, r * 0.66, r * 0.68], glow); S.add(BLOB, tint(color, -0.03), [x - Math.cos(a) * r * 0.62, y + t + r * 0.62, z - Math.sin(a) * r * 0.62], [0, a + 1, 0.5], [r * 0.66, r * 0.6, r * 0.66], glow);
}
export function pine(S, R, x, z, h, color, { y = 0, snow = null, glow = 0 } = {}) {
  const r = h * (0.2 + R() * 0.04), a = R() * 3, g = CONE[1]; S.bar([x, y, z], [x, y + h * 0.2, z], h * 0.026, '#4a3628', 0, 4);
  for (const [k, w, l, d] of [[0.12, 1, 0.46, -0.02], [0.36, 0.76, 0.38, 0], [0.6, 0.5, 0.4, 0.025]]) { S.add(g, tint(color, d + (R() - 0.5) * 0.02), [x, y + h * k, z], [(R() - 0.5) * 0.08, a + k * 5, 0], [r * w, h * l, r * w], glow); if (snow) S.add(CONE[0], snow, [x, y + h * (k + l * 0.42), z], [0, a + k * 5, 0], [r * w * 0.66, h * l * 0.6, r * w * 0.66], glow); }
}
// A palm: a leaning trunk and seven fronds that hang over at their ends.
export function palm(S, R, x, z, h, { glow = 0.06, y = 0 } = {}) {
  const a = R() * 6.28, l = h * (0.08 + R() * 0.14), P = (k) => [x + Math.cos(a) * l * k * k, y + h * k, z + Math.sin(a) * l * k * k], t = P(1); for (let i = 0; i < 3; i++) S.bar(P(i / 3), P((i + 1) / 3), h * (0.034 - i * 0.006), i % 2 ? '#7d6446' : '#8b7050', glow, 5);
  for (let i = 0; i < 8; i++) { const b = a + i * 0.785 + R() * 0.3, r = h * (0.4 + R() * 0.08), c = Math.cos(b), s = Math.sin(b), w = h * 0.075, m = [t[0] + c * r * 0.55, t[1] + h * 0.09, t[2] + s * r * 0.55], e = [t[0] + c * r, t[1] - h * (0.1 + R() * 0.08), t[2] + s * r], g = i % 2 ? '#3f8a3a' : '#57a045'; for (const up of [1, -1]) { S.quad(t, [m[0] - s * w, m[1], m[2] + c * w], e, [m[0] + s * w, m[1], m[2] - c * w], g, glow, [0, up, 0]); } }
}
// Hills along part of the horizon: ridges of facets, low ones in front. at: angles in radians.
export function hills(S, R, { from, to, r, depth, h, color, top = null, n = 40, base = -2, glow = 0 }) {
  const ridge = (i) => { const u = i / n; return h * (0.34 + 0.3 * Math.sin(u * 9.1 + r) + 0.2 * Math.sin(u * 23.7 + r * 2) + 0.16 * R()) * Math.min(1, u * 7, (1 - u) * 7); }, H = Array.from({ length: n + 1 }, (_, i) => Math.max(1, ridge(i)));
  const at = (i, k, y, j = 0) => { const a = from + ((to - from) * (i + j)) / n; return [Math.cos(a) * (r + depth * k), y, Math.sin(a) * (r + depth * k)]; };
  for (let i = 0; i < n; i++) { const a = at(i, 0, base), b = at(i + 1, 0, base), m = at(i, 0.45, H[i] * 0.55 + base), q = at(i + 1, 0.45, H[i + 1] * 0.55 + base), t = at(i, 1, H[i]), u = at(i + 1, 1, H[i + 1]), to2 = [-(a[0] + b[0]), 300, -(a[2] + b[2])]; S.quad(a, b, q, m, tint(color, (R() - 0.5) * 0.04), glow, to2); S.quad(m, q, u, t, top ? tint(top, (R() - 0.5) * 0.03) : tint(color, 0.02 + (R() - 0.5) * 0.05), glow, to2); }
}
const CARS = ['#e9ecef', '#c8ccd2', '#3a3f47', '#20242a', '#b3242c', '#1f4e8c', '#7d8791', '#d9a521', '#2f6b46'];
export function car(S, R, x, z, ry, glow = 0.03) {
  const c = CARS[Math.floor(R() * R() * CARS.length)], s = Math.sin(ry), k = Math.cos(ry); S.box([x, 0.72, z], [1.95, 0.72, 4.7], c, ry, glow); S.box([x - s * 0.25, 1.32, z - k * 0.25], [1.62, 0.56, 2.4], '#1b232d', ry, glow); S.box([x - s * 0.25, 1.62, z - k * 0.25], [1.5, 0.06, 2.1], c, ry, glow);
}
// A street lamp and the light it leaves; reach: the size of its pool.
export function lamp(S, G, x, z, h = 8, color = '#ffc98a', reach = 11, k = 0.5) { S.bar([x, 0, z], [x, h, z], 0.12, '#59636e', 0, 4); S.box([x, h, z], [1.1, 0.22, 0.5], '#f7e7c8', 0, 0.9); G.pool(x, z, reach, color, k); G.point(x, h - 0.1, z, 2.6, color, 0.8); }
