// The arena's light: what the sky looks like at each time of day, in each weather and over each
// ground, the pools the floodlights leave on the turf, the lamps themselves with their glare and
// their beams, and the numbers every other part of the arena reads its brightness from.
import * as THREE from 'three';
import { Cards, canvas } from './shape.js';

// ---------- shared shader inputs ----------
// uNight: how much of the light is the floodlights' (0 noon, 1 night). uPulse: the light show on
// top of it. uPool: light on the ground by place (red the floodlights, green the sun past the
// stands). uStand: how bright the front rows, the back rows and the world outside are at night.
export function lightUniforms() {
  return {
    uTime: { value: 0 }, uNight: { value: 0 }, uPulse: { value: 1 }, uEmit: { value: 1 }, uPool: { value: null },
    uStand: { value: new THREE.Vector4(0.6, 0.3, 0.2, 1) }, uTone: { value: new THREE.Color('#ffffff') },
    uSweep: { value: 0 }, uLamp: { value: 0 }, uBeam: { value: 0 }, uHaze: { value: 1 }, uShowCol: { value: new THREE.Color('#ffffff') }, uShow: { value: 0 },
    uGrass: { value: null }, uSun: { value: new THREE.Vector4(0, 1, 0, 0) },
    uSnow: { value: 0 }, uHome: { value: new THREE.Color('#ffffff') }, uHome2: { value: new THREE.Color('#ffffff') }, uAway: { value: new THREE.Color('#ffffff') },
  };
}
// How much light there is at a place, for everything that is not a player: the pools inside the
// wall, falling away up the stands, and next to nothing out in the dark behind them. By day the
// roofs over the sides throw their shade on the seats (uSun: the way to the sun, and how clear
// it is), so one stand sits in shadow and the other has a line of sun across it.
export const SHADE = /* glsl */`
  uniform sampler2D uPool; uniform float uNight, uPulse, uEmit; uniform vec4 uStand, uSun; uniform vec3 uTone;
  float arenaShadow(vec3 p) {
    float d = abs(p.z), away = uSun.z * (p.z < 0.0 ? -1.0 : 1.0), gap = abs(44.9 - d) / max(abs(away), 0.04), h = p.y + uSun.y * gap, x = abs(p.x + uSun.x * gap - 50.0);
    float s = away > 0.0 ? (d > 44.9 ? 1.0 : smoothstep(18.8, 17.6, h)) : (d > 44.9 ? smoothstep(15.7, 16.3, h) : 0.0);
    return s * smoothstep(80.0, 77.0, x) * smoothstep(26.0, 33.0, d) * step(d, 56.0);
  }
  float arenaOut(vec3 p) { return max(max(abs(p.z) - 37.0, abs(p.x - 50.0) - 74.0), (abs(p.x - 50.0) + abs(p.z) - 98.0) * 0.7071); }
  vec3 arenaShade(vec3 p) {
    float o = arenaOut(p);
    float k = o < 0.0 ? 0.5 + 0.55 * textureLod(uPool, (p.xz + vec2(30.0, 50.0)) / vec2(160.0, 100.0), 0.0).r : mix(uStand.x, uStand.y, clamp(o / 16.0, 0.0, 1.0));
    k = mix(k, uStand.z, smoothstep(17.6, 19.0, o));
    return mix(mix(vec3(1.0), vec3(0.56, 0.60, 0.70), uSun.w > 0.0 ? arenaShadow(p) * uSun.w : 0.0), uTone * k * mix(1.0, uPulse, 0.6), uNight);
  }
`;

// The arena's solid parts: lit like everything else in the scene, then dimmed by where they are.
// The fourth part of a corner's color makes it glow by itself (a lit window, a sign); below zero
// it is a seat (-1) or a panel (-2), which take the home team's color. hide: the side of the
// ground the lens is standing in lets it see out (see the roofs).
export function arenaMaterial(U, { hide = false, ...o } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...o }), seat = (m.userData.seat = { value: new THREE.Color('#2b3c5c') });
  m.onBeforeCompile = (sh) => {
    for (const k of ['uPool', 'uNight', 'uPulse', 'uEmit', 'uStand', 'uTone', 'uSun', 'uSnow', 'uAway']) sh.uniforms[k] = U[k];
    sh.uniforms.uSeat = seat;
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;${hide ? NEAR_SIDE : ''}`);
    sh.fragmentShader = 'varying vec3 vWp; uniform vec3 uSeat, uAway; uniform float uSnow;\n' + SHADE + sh.fragmentShader.replace('#include <color_fragment>', `
      vec3 paint = vColor.rgb, own = vColor.rgb * max(vColor.a, 0.0) * uEmit;
      if (vColor.a < -0.5) {
        paint *= vColor.a < -1.5 && vWp.x > 50.0 ? uAway : uSeat;
        if (vColor.a > -1.5) {
          // Single seats: a dark gap every two thirds of a yard along the row.
          float ax = abs(vWp.x - 50.0), az = abs(vWp.z), c = (ax + az - 98.0) * 0.7071, along = c > max(az - 37.0, ax - 74.0) ? (vWp.x - 50.0) * sign(vWp.x - 50.0) * 0.7071 - az * 0.7071 : az - 37.0 > ax - 74.0 ? vWp.x : vWp.z;
          float s = along / 0.62, w = fwidth(s); paint *= mix(1.0, smoothstep(0.06, 0.16, abs(fract(s) - 0.5)) * 0.62 + 0.38, clamp(1.4 - w * 2.4, 0.0, 1.0));
        } else own = paint * 0.4 * uEmit;
      }
      // Snow lies on whatever faces the sky, from the back rows to the roofs.
      if (uSnow > 0.0 && vColor.a > -0.5) paint = mix(paint, vec3(0.82, 0.88, 0.96), uSnow * 0.92 * smoothstep(0.55, 0.85, normalize(cross(dFdx(vWp), dFdy(vWp))).y) * smoothstep(6.0, 9.0, arenaOut(vWp)));
      vec3 lit = arenaShade(vWp); diffuseColor.rgb *= paint * (1.0 - min(1.0, max(vColor.a, 0.0)) * 0.6) * lit;
      totalEmissiveRadiance += own;`).replace('#include <lights_fragment_begin>', `
      // Undersides are lit by the bright grass. After dark both rows of lamps count, not only the
      // one that throws the shadows: whatever faces the field is lit by the bank across it, and
      // the outside of the building is washed by lights at its foot.
      if (uNight < 1.0) totalEmissiveRadiance += paint * (1.0 - uNight) * max(-dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0) * vec3(0.26, 0.33, 0.27);
      if (uNight > 0.0) {
        float o = arenaOut(vWp), in_ = 1.0 - smoothstep(17.4, 19.0, o); vec3 across = normalize(vec3((50.0 - vWp.x) * 0.35, 16.0, -vWp.z * 1.1)), base = paint * (1.0 - min(1.0, max(vColor.a, 0.0)) * 0.6);
        float face = max(dot(normal, normalize((viewMatrix * vec4(across, 0.0)).xyz)), 0.0), under = max(-dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0);
        totalEmissiveRadiance += base * uNight * in_ * uPulse * (uTone * face * (o < 0.0 ? vec3(0.62) : 0.5 * lit) + vec3(0.10, 0.17, 0.13) * under);
        totalEmissiveRadiance += base * uNight * (1.0 - in_) * smoothstep(34.0, 20.0, o) * exp(-max(vWp.y, 0.0) * 0.17) * vec3(0.62, 0.52, 0.40);
      }
      #include <lights_fragment_begin>`);
  };
  m.customProgramCacheKey = () => `arena${hide}`;
  return m;
}
// The players' own materials get two kinds of light no lamp can give them without lifting the grass
// and the stands as well: what the lit field throws back at the sides and undersides that face away
// from the lamps, and a thin bright edge where a body turns away from the lens. Without them dark
// skins sank into the turf at night. One shader for every model and nothing more to draw; how much
// there is of each belongs to the look of the ground (looks.js), set by the stadium being drawn.
export const BODY = { uBounce: { value: new THREE.Color(0, 0, 0) }, uEdge: { value: new THREE.Color(0, 0, 0) } };
const bodyShader = (sh) => {
  Object.assign(sh.uniforms, BODY);
  sh.fragmentShader = 'uniform vec3 uBounce, uEdge; uniform mat4 projectionMatrix;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
    float high = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), turned = 1.0 - abs(dot(normal, normalize(vViewPosition)));
    // Where a lamp reaches him it counts for little, or he would be as flat as he is bright. And it is
    // for the small figures on the field: in a picture he fills by himself the shadows may stay.
    float lit = min(1.0, dot(reflectedLight.directDiffuse, vec3(1.0)) / max(dot(diffuseColor.rgb, vec3(1.0)), 0.02)), small = smoothstep(0.23, 0.12, projectionMatrix[1][1] / vViewPosition.z);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounce * (0.5 - 0.5 * high) * (1.0 - 0.8 * lit) * mix(0.08, 1.0, small);
    totalEmissiveRadiance += (diffuseColor.rgb * 0.6 + 0.25) * uEdge * smoothstep(0.55, 0.95, turned) * smoothstep(-0.35, 0.55, high) * mix(0.25, 1.0, small);`);
};
const bodyKey = () => 'body';
export function lightBody(m) { m.onBeforeCompile = bodyShader; m.customProgramCacheKey = bodyKey; }

// A camera up in the seats looks out from under the roof on its own side, not through it, and one
// circling high outside does not have the nearest mast across its picture.
export const NEAR_SIDE = /* glsl */`
  { float cz = abs(cameraPosition.z), cx = abs(cameraPosition.x - 50.0);
    bool own = (cz > 40.0 && cz < 80.0 && cameraPosition.z * vWp.z > 0.0 && abs(vWp.z) > 38.0) || (cx > 76.0 && cx < 104.0 && (cameraPosition.x - 50.0) * (vWp.x - 50.0) > 0.0 && abs(vWp.x - 50.0) > 78.0)
      || (cameraPosition.y > 45.0 && abs(vWp.x - 50.0) > 76.0 && abs(vWp.z) > 41.0 && distance(cameraPosition.xz, vec2(vWp.x > 50.0 ? 137.0 : -37.0, vWp.z > 0.0 ? 51.0 : -51.0)) < 135.0);
    if (own) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;

// ---------- the sky ----------
export class Sky {
  constructor(U, root) {
    this.uni = {
      top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, glowDir: { value: new THREE.Vector3(1, 0.1, 0) }, glow: { value: new THREE.Color() }, glowK: { value: 6 },
      cloud: { value: new THREE.Color() }, cloudAmt: { value: 0 }, moonDir: { value: new THREE.Vector3(1, 0.2, 0.4) }, moon: { value: new THREE.Color('#f3f1e6') }, moonR: { value: 0 }, moonHalo: { value: 0.3 }, uNoise: U.uGrass, uTime: U.uTime,
    };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 40, 20), new THREE.ShaderMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, fog: false,
      // (Drawn last of the solid things and as far away as can be, so only the part of it that shows costs anything.)
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
      fragmentShader: /* glsl */`
        uniform vec3 top, mid, hor, glowDir, glow, cloud, moonDir, moon; uniform float glowK, cloudAmt, moonR, moonHalo, uTime; uniform sampler2D uNoise; varying vec3 vP;
        void main() {
          vec3 d = normalize(vP); float y = d.y;
          vec3 c = mix(hor, mid, smoothstep(-0.02, 0.2, y)); c = mix(c, top, smoothstep(0.12, 0.8, y));
          float g = max(dot(d, glowDir), 0.0), clear = 1.0;
          c += glow * (pow(g, glowK) * 0.8 + pow(g, glowK * 14.0) * 0.7) * smoothstep(-0.12, 0.04, y);
          if (moonR > 0.0) {
            vec3 e = d - moonDir * dot(d, moonDir); float r = length(e) / moonR; bool front = dot(d, moonDir) > 0.0; clear = front ? 1.0 - 0.72 * smoothstep(1.08, 0.9, r) : 1.0;
            if (front) {
              vec3 a = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir)), b = cross(moonDir, a); vec2 q = vec2(dot(e, a), dot(e, b)) / moonR;
              float seas = texture2D(uNoise, q * 0.16 + 0.31).b * 0.7 + texture2D(uNoise, q * 0.33 + 0.7).g * 0.3;
              float disc = smoothstep(1.03, 0.97, r); c = mix(c, moon * (0.62 + 0.5 * smoothstep(0.3, 0.62, seas)) * (1.0 - 0.22 * r * r), disc);
              c += moon * moonHalo * (exp(-max(r - 1.0, 0.0) * 1.1) * 0.5 + exp(-max(r - 1.0, 0.0) * 0.22) * 0.22) * (1.0 - disc);
            }
          }
          if (cloudAmt > 0.0 && y > 0.0) {
            vec2 q = d.xz / (y + 0.16) * 0.085 + vec2(uTime * 0.0006, 0.0);
            float n = texture2D(uNoise, q).b * 0.55 + texture2D(uNoise, q * 2.3 + 0.4).b * 0.28 + texture2D(uNoise, q * 5.1).g * 0.17;
            float k = smoothstep(0.72 - cloudAmt * 0.42, 0.9 - cloudAmt * 0.28, n) * smoothstep(0.0, 0.14, y);
            // A cloud has a side in the light and one in its own shade: where it is thicker toward the
            // sun than here, little of it gets through, and the cloud takes the color of the sky.
            vec2 on = normalize(glowDir.xz + 0.0001) * 0.016; float thick = texture2D(uNoise, q + on).b * 0.55 + texture2D(uNoise, q * 2.3 + 0.4 + on * 2.3).b * 0.28 + texture2D(uNoise, q * 5.1 + on * 2.0).g * 0.17, lit = smoothstep(-0.07, 0.09, n - thick);
            c = mix(c, mix(mix(c, cloud, 0.45) * 0.94, cloud * (0.80 + 0.42 * n), lit) + glow * pow(g, 3.0) * 0.5, k * 0.9 * clear);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        }`,
    }));
    this.mesh.position.set(50, 0, 0); this.mesh.renderOrder = 9; this.mesh.frustumCulled = false;
    // The stars: a few bright ones among many faint, each with its own slow twinkle.
    let seed = 31; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const N = 1500, pos = new Float32Array(N * 3), k = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const a = rnd() * Math.PI * 2, y = 0.03 + rnd() ** 1.4 * 0.95, r = Math.sqrt(1 - y * y); pos.set([50 + Math.cos(a) * r * 860, y * 860, Math.sin(a) * r * 860], i * 3); k.set([rnd() ** 5, rnd()], i * 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('k', new THREE.BufferAttribute(k, 2));
    this.starUni = { uTime: U.uTime, amt: { value: 0 }, px: { value: 1 } };
    this.stars = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.starUni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec2 k; uniform float uTime, amt, px; varying float vA; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = (1.5 + k.x * 3.4) * px; vA = amt * (0.35 + 0.65 * k.x + 0.25 * k.y) * (0.82 + 0.18 * sin(uTime * (0.7 + k.y * 2.0) + k.y * 60.0)) * smoothstep(0.02, 0.07, normalize(position - vec3(50.0, 0.0, 0.0)).y); }',
      fragmentShader: 'varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = 1.0 - smoothstep(0.1, 0.5, length(d)); gl_FragColor = vec4(vec3(0.86, 0.92, 1.0) * vA * r, 1.0); }' }));
    this.stars.renderOrder = -9; this.stars.frustumCulled = false;
    root.add(this.mesh, this.stars);
  }
  set visible(v) { this.mesh.visible = v; this.stars.visible = v && this.starUni.amt.value > 0; }
  // face: the way the game's camera looks along the field (+1 or -1), so the moon and the low sun
  // hang where the picture shows them. Angles in degrees, right of straight ahead and up.
  set(L, face) {
    const u = this.uni, dir = (v, az, el) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; v.set(Math.cos(a) * Math.cos(e) * face, Math.sin(e), Math.sin(a) * Math.cos(e) * face); };
    u.top.value.set(L.sky[0]); u.mid.value.set(L.sky[1]); u.hor.value.set(L.sky[2]);
    const G = L.glow; if (G) { u.glow.value.set(G.color).multiplyScalar(G.k ?? 1); u.glowK.value = G.size ?? 6; dir(u.glowDir.value, G.az, G.el); } else u.glow.value.setRGB(0, 0, 0);
    u.cloudAmt.value = L.cloud?.[0] ?? 0; u.cloud.value.set(L.cloud?.[1] ?? '#ffffff');
    const M = L.moon; u.moonR.value = M ? M.r * Math.PI / 180 : 0; if (M) { dir(u.moonDir.value, M.az, M.el); u.moon.value.set(M.color); u.moonHalo.value = M.halo ?? 0.35; }
    this.starUni.amt.value = L.stars ?? 0; this.stars.visible = this.mesh.visible && !!L.stars;
  }
}

// ---------- the pools ----------
const PW = 160, PH = 100;
// One texel a yard over the ground inside the stands. banks: where each bank of lamps is aimed.
export function poolTexture(banks, shade = null) {
  const d = new Uint8Array(PW * PH * 4), f = new Float32Array(PW * PH); let top = 0;
  for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) {
    const x = i + 0.5 - 30, z = j + 0.5 - 50; let v = 0;
    for (const b of banks) if (b.k) { const u = (x - b.tx) / b.rx, w = (z - b.tz) / b.rz; v += b.k * Math.exp(-(u * u + w * w)); }
    f[j * PW + i] = v; if (Math.abs(x - 50) < 45 && Math.abs(z) < 18) top = Math.max(top, v);
  }
  for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) {
    const x = i + 0.5 - 30, z = j + 0.5 - 50, o = (j * PW + i) * 4, v = f[j * PW + i] / (top || 1);
    d[o] = Math.min(255, 255 * v); d[o + 1] = 255 * (shade ? shade(x, z) : 1); d[o + 2] = 0; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, PW, PH, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// ---------- the lamps ----------
let lampTex = null;
function lampTexture() {
  if (lampTex) return lampTex;
  const [c, x] = canvas(256, 64); x.fillStyle = '#1b2026'; x.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) {
    const cx = 14.2 + i * 28.4, cy = 16 + j * 32, g = x.createRadialGradient(cx, cy, 1, cx, cy, 14); g.addColorStop(0, '#ffffff'); g.addColorStop(0.62, '#ffffff'); g.addColorStop(0.8, '#b9c9e6'); g.addColorStop(1, '#2b323c');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, 13.4, 0, Math.PI * 2); x.fill();
  }
  lampTex = new THREE.CanvasTexture(c); lampTex.colorSpace = THREE.SRGBColorSpace; lampTex.anisotropy = 4; return lampTex;
}
// The banks of a ground: each { at, ry, tilt, w, h, tx, tz (where on the field it is aimed), rx, rz
// (the pool it leaves there), k (how strong), glare, beam }. Lamps, glare and beams are two draw calls.
export class Lamps {
  constructor(U, banks) {
    this.group = new THREE.Group(); this.banks = banks;
    const K = new Cards(); for (const b of banks) K.card(b.at, b.w, b.h, b.ry, [0, 0, 1, 1], b.tilt ?? 0.28);
    const lamps = new THREE.Mesh(K.geometry(), new THREE.ShaderMaterial({ uniforms: { map: { value: lampTexture() }, uLamp: U.uLamp, uPulse: U.uPulse, uShow: U.uShow, uShowCol: U.uShowCol }, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying vec3 vWp; void main() { vUv = uv; vWp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); ${NEAR_SIDE} }`,
      fragmentShader: 'uniform sampler2D map; uniform float uLamp, uPulse, uShow; uniform vec3 uShowCol; varying vec2 vUv; void main() { vec3 c = texture2D(map, vUv).rgb; vec3 on = c * (0.35 + 0.9 * uPulse) * mix(vec3(1.0), uShowCol * 1.4, uShow * 0.5); gl_FragColor = vec4(gl_FrontFacing ? mix(c * vec3(0.5, 0.55, 0.62), on, uLamp) : vec3(0.02), 1.0);\n#include <colorspace_fragment>\n }' }));
    this.group.add(lamps);
    // Glare: a card turned to the lens on every bank, and a shaft of lit air under it.
    const n = banks.length * 2, A = new Float32Array(n * 4), B = new Float32Array(n * 4), N = new Float32Array(n * 3), g = new THREE.InstancedBufferGeometry();
    banks.forEach((b, i) => {
      const nx = Math.sin(b.ry), nz = Math.cos(b.ry);
      A.set([b.at[0], b.at[1], b.at[2], 0], i * 8); B.set([(b.glare ?? 9) * 1.45, (b.glare ?? 9) * 1.3, b.power ?? 1, i * 1.7], i * 8); N.set([nx, -0.3, nz], i * 6);
      const L = b.beam ?? 0, dx = b.tx - b.at[0], dz = b.tz - b.at[2];
      A.set([b.at[0], b.at[1] - 0.2, b.at[2], L ? 1 : -1], i * 8 + 4); B.set([dx, b.w * 0.42, L, i * 1.7], i * 8 + 4); N.set([dz, b.at[1], (b.spread ?? 1)], i * 6 + 3);
    });
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('b', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('n', new THREE.InstancedBufferAttribute(N, 3)); g.instanceCount = n;
    this.air = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uLamp: U.uLamp, uPulse: U.uPulse, uBeam: U.uBeam, uHaze: U.uHaze, uSweep: U.uSweep, uShow: U.uShow, uShowCol: U.uShowCol, uNoise: U.uGrass, tint: { value: new THREE.Color('#bcd3ff') } },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 a, b; attribute vec3 n; uniform float uTime, uLamp, uPulse, uBeam, uSweep; varying vec2 vC; varying float vK, vA, vT, vS;
        void main() {
          vC = position.xy; vK = a.w; vS = b.w; vec3 vWp = a.xyz;
          // Down the length of the field one roof's banks stand behind one another: each gives less
          // there, or the far corners would be nothing but white.
          float row = 1.0 - 0.55 * smoothstep(50.0, 115.0, distance(cameraPosition, a.xyz)) * step(abs(abs(a.z) - 44.5), 1.0);
          if (a.w < 0.5) {
            // The glare. Lamps turned away from the lens give none, and the card stands a few yards
            // nearer than the lamps so the roof they are bolted to does not cut it in half.
            vec4 mv = viewMatrix * vec4(a.xyz, 1.0); float d = max(1.0, -mv.z); vec3 to = normalize(cameraPosition - a.xyz);
            mv.xyz *= 1.0 - min(0.4, 6.0 / d);
            vA = uLamp * b.z * smoothstep(-0.25, 0.55, dot(to, normalize(n))) * uPulse * row; vT = 0.0;
            // (Glare is in the lens, not in the air: through a long one it must not grow with the lamps.)
            float lens = min(1.0, 2.6 / projectionMatrix[1][1]); vA *= 0.4 + 0.6 * lens;
            mv.xy += position.xy * b.xy * lens * (0.75 + 0.25 * uPulse); gl_Position = projectionMatrix * mv;
          } else {
            float t = position.y * 0.5 + 0.5; vec3 to = vec3(a.x + b.x + sin(uTime * 1.15 + b.w) * uSweep * 26.0, 0.0, a.z + n.x + cos(uTime * 0.9 + b.w * 1.7) * uSweep * 10.0), axis = normalize(to - a.xyz);
            vec3 p = mix(a.xyz, to, t * 0.94), eye = cameraPosition - p; float d = length(eye); vec3 side = normalize(cross(axis, eye)); float along = abs(dot(axis, eye / d));
            p += side * position.x * mix(b.y, b.y + 6.5 * n.z, t); vT = t;
            vA = a.w < 0.0 ? 0.0 : uLamp * uBeam * b.z * uPulse * smoothstep(9.0, 34.0, d) * (1.0 - along * along * along) * row;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }
          ${NEAR_SIDE}
          if (a.w < 0.0 || (a.w < 0.5 ? vA < 0.002 : uLamp * uBeam < 0.002)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 tint, uShowCol; uniform float uTime, uShow, uHaze; uniform sampler2D uNoise; varying vec2 vC; varying float vK, vA, vT, vS;
        void main() {
          vec3 c = mix(tint, uShowCol, uShow * 0.6); float k;
          if (vK < 0.5) {
            // In clear air the light stays close round the lamps. Twenty wide halos laid over one
            // another were a pale veil over the whole night sky; only rain, snow and dust spread it.
            float r = length(vC), fade = 1.0 - smoothstep(0.62, 1.0, r);
            k = (exp(-r * r * 60.0) * 0.8 + mix(0.22 * exp(-r * 9.0) + 0.035 * exp(-r * 2.6), 0.34 * exp(-r * 7.0) + 0.15 * exp(-r * 2.6), uHaze)) * fade + exp(-abs(vC.y) * 80.0) * exp(-abs(vC.x) * 4.0) * 0.3 * (1.0 - smoothstep(0.7, 1.0, abs(vC.x)));
            c = mix(c, vec3(1.0), exp(-r * r * 30.0));
          } else {
            float across = 1.0 - vC.x * vC.x; float dust = 0.72 + 0.56 * texture2D(uNoise, vec2(vC.x * 0.10 + vS, vT * 0.32 - uTime * 0.012)).b;
            k = across * across * exp(-vT * 2.1) * (1.0 - smoothstep(0.5, 1.0, vT)) * smoothstep(0.0, 0.03, vT) * dust * 0.95;
          }
          gl_FragColor = vec4(c * k * vA, 1.0);
        }`,
    }));
    this.air.frustumCulled = false; this.air.renderOrder = 6; this.group.add(this.air);
  }
}
