// What a body does to the turf when it lands on it: a low skirt of dust that runs outward and thins
// out, and a few crumbs of turf thrown up that fall back. All of it is one cloud of points, so
// however many bodies go down it is one draw call, and none at all while nothing is in the air.
// The cloud is made with the first play and its shader built in the background (warm.js), so the
// first tackle of a game does not stumble over it.
import * as THREE from 'three';
import { compileAhead } from './warm.js';

const MAX = 180, DUST = [[0.80, 0.76, 0.63], [0.70, 0.72, 0.56]], CRUMB = [[0.05, 0.20, 0.08], [0.02, 0.03, 0.025], [0.12, 0.30, 0.10]], V = new THREE.Vector2();

const VERT = /* glsl */`
  attribute vec4 look; // size in yards, opacity, how soft the edge is
  attribute vec3 tint;
  uniform float half_;
  varying vec3 vTint; varying vec2 vLook;
  void main() {
    vTint = tint; vLook = look.yz;
    vec4 at = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * at;
    gl_PointSize = look.x * half_ * projectionMatrix[1][1] / max(0.5, -at.z);
    // A puff stands in front of the turf it rises from, or the ground would cut it off in a line.
    vec4 near = projectionMatrix * vec4(at.xy, at.z + min(0.7, look.x), 1.0);
    gl_Position.z = near.z / near.w * gl_Position.w;
  }`;
const FRAG = /* glsl */`
  varying vec3 vTint; varying vec2 vLook;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = mix(1.0 - smoothstep(0.7, 1.0, d), pow(max(0.0, 1.0 - d), 1.4), vLook.y) * vLook.x;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Turf {
  constructor(renderer, scene, camera) {
    const g = new THREE.BufferGeometry(), attr = (n) => new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', (this.pos = attr(3))); g.setAttribute('look', (this.look = attr(4))); g.setAttribute('tint', (this.tint = attr(3)));
    this.uni = { half_: { value: 400 } };
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uni, transparent: true, depthWrite: false });
    const o = (this.obj = new THREE.Points(g, m));
    o.frustumCulled = false; o.visible = false; o.renderOrder = 3;
    // Yards to pixels, for whatever the picture is being drawn into.
    o.onBeforeRender = (r) => { const t = r.getRenderTarget(); this.uni.half_.value = (t ? t.height : r.getDrawingBufferSize(V).y) / 2; };
    this.bits = []; this.last = null; this.ready = false;
    scene.add(o);
    compileAhead(renderer, o, camera, scene).then(() => { this.ready = true; });
  }

  // A body, or two, of so many kilos hits the ground at a point; (dx, dz) is the way it was going.
  land(at, kg, dx = 0, dz = 0) {
    if (!this.ready) return;
    const k = Math.min(1, Math.max(0, Math.log(Math.max(1, kg) / 40) / Math.log(18))), rnd = Math.random, r = 0.3 + 0.45 * k;
    for (let i = 0, n = Math.round(9 + 9 * k); i < n; i++) {
      const w = ((i + rnd() * 0.7) / n) * Math.PI * 2, c = Math.cos(w), s = Math.sin(w), v = (1.5 + 2.2 * k) * (0.7 + 0.6 * rnd());
      this.bits.push({ x: at.x + c * r, y: 0.12, z: at.z + s * r, vx: c * v + dx * 0.25, vy: 0.35 + 0.45 * rnd(), vz: s * v + dz * 0.25, drag: 3.6, fall: 0, t: 0, T: 0.6 + 0.35 * k + 0.25 * rnd(), a: 0.38 + 0.1 * k, s0: 0.45 + 0.3 * k, s1: 1.2 + 1.1 * k, soft: 1, tint: DUST[i % 2] });
    }
    for (let i = 0, n = Math.round(6 + 12 * k); i < n; i++) {
      const w = rnd() * Math.PI * 2, v = 0.8 + 2.2 * rnd(), s = 0.05 + 0.05 * rnd();
      this.bits.push({ x: at.x + Math.cos(w) * r, y: 0.05, z: at.z + Math.sin(w) * r, vx: Math.cos(w) * v + dx * 0.3, vy: 2.2 + (1.6 + 1.4 * k) * rnd(), vz: Math.sin(w) * v + dz * 0.3, drag: 0.4, fall: 10.7, t: 0, T: 0.9, a: 0.95, s0: s, s1: s, soft: 0, tint: CRUMB[i % 3] });
    }
    if (this.bits.length > MAX) this.bits.splice(0, this.bits.length - MAX);
  }

  // Feet digging in at a sprint, or a body sliding on the grass: a few crumbs thrown up behind and a
  // breath of dust. (vx, vz): the way it is going; n: how many crumbs.
  scuff(at, vx, vz, n = 2) {
    if (!this.ready) return;
    const rnd = Math.random, l = Math.hypot(vx, vz) || 1, ux = vx / l, uz = vz / l;
    for (let i = 0; i < n; i++) {
      const w = (rnd() - 0.5) * 1.5, s = 0.035 + 0.04 * rnd(), v = 0.8 + 1.6 * rnd(), x = -ux + -uz * w, z = -uz + ux * w;
      this.bits.push({ x: at.x - ux * 0.25 + (rnd() - 0.5) * 0.4, y: 0.05, z: at.z - uz * 0.25 + (rnd() - 0.5) * 0.4, vx: x * v, vy: 1.5 + 1.7 * rnd(), vz: z * v, drag: 0.4, fall: 10.7, t: 0, T: 0.7, a: 0.95, s0: s, s1: s, soft: 0, tint: CRUMB[i % 3] });
    }
    this.bits.push({ x: at.x - ux * 0.35, y: 0.1, z: at.z - uz * 0.35, vx: -ux * 0.5, vy: 0.3, vz: -uz * 0.5, drag: 2, fall: 0, t: 0, T: 0.5, a: 0.13 + 0.02 * n, s0: 0.3, s1: 0.75 + 0.1 * n, soft: 1, tint: DUST[n % 2] });
    if (this.bits.length > MAX) this.bits.splice(0, this.bits.length - MAX);
  }

  // Once a frame, with the time in seconds.
  step(t) {
    const dt = Math.min(0.05, Math.max(0, t - (this.last ?? t)));
    this.last = t;
    const B = (this.bits = this.bits.filter((b) => (b.t += dt) < b.T && b.y >= 0)), P = this.pos.array, L = this.look.array, C = this.tint.array;
    this.obj.visible = B.length > 0;
    if (!B.length) return;
    B.forEach((b, i) => {
      const f = Math.exp(-b.drag * dt), u = b.t / b.T, open = 1 - (1 - u) ** 2;
      b.vx *= f; b.vz *= f; b.vy = b.vy * f - b.fall * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const size = b.s0 + (b.s1 - b.s0) * open;
      P[i * 3] = b.x; P[i * 3 + 1] = b.soft ? Math.max(b.y, size * 0.3) : b.y; P[i * 3 + 2] = b.z;
      L[i * 4] = size; L[i * 4 + 1] = b.a * (b.soft ? Math.min(1, u * 9) * (1 - u) ** 1.5 : 1 - u * u * u); L[i * 4 + 2] = b.soft;
      C[i * 3] = b.tint[0]; C[i * 3 + 1] = b.tint[1]; C[i * 3 + 2] = b.tint[2];
    });
    this.obj.geometry.setDrawRange(0, B.length);
    this.pos.needsUpdate = this.look.needsUpdate = this.tint.needsUpdate = true;
  }
}
