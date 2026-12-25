// Rain, snow and blowing sand, all moved on the graphics card: a box of drops that travels with
// the lens and wraps round, so there is always weather in front of you and none is wasted.
import * as THREE from 'three';

const KINDS = {
  rain: { n: 4200, box: [46, 26, 46], vel: [2.2, -27, 1.2], swirl: 0, size: [0.013, 0.95], color: '#c6d6f4', alpha: 0.42, near: 2.2 },
  hail: { n: 2600, box: [44, 22, 44], vel: [1.1, -2.7, 0.5], swirl: 0.7, size: [0.055, 0], color: '#f3f8ff', alpha: 0.95, near: 1.2 },
  sand: { n: 1500, box: [52, 15, 52], vel: [13, -0.35, 2.5], swirl: 0.5, size: [0.018, 0.7], color: '#e6c48a', alpha: 0.34, near: 2 },
};

export class Weather {
  constructor(scene, U, kind) {
    this.scene = scene; const K = KINDS[kind]; this.group = new THREE.Group(); if (!K) return; const R = Math.random, n = K.n, S = new Float32Array(n * 4), g = new THREE.InstancedBufferGeometry();
    for (let i = 0; i < n * 4; i++) S[i] = R();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, -1, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('s', new THREE.InstancedBufferAttribute(S, 4)); g.instanceCount = n;
    const v = (a) => new THREE.Vector3(...a), uni = { uTime: U.uTime, uNight: U.uNight, box: { value: v(K.box) }, vel: { value: v(K.vel) }, size: { value: new THREE.Vector2(...K.size) }, tint: { value: new THREE.Color(K.color) }, uK: { value: new THREE.Vector3(K.alpha, K.swirl, K.near) } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 s; uniform vec3 box, vel, uK; uniform vec2 size; uniform float uTime; varying vec2 vQ; varying float vA;
        void main() {
          vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), c = cameraPosition + fwd * box.x * 0.34; c.y = box.y * 0.5 - 0.5;
          vec3 v = vel * (0.8 + 0.4 * s.w), p = mod(s.xyz * box + v * uTime - c + 0.5 * box, box) - 0.5 * box + c;
          p.x += sin(uTime * (0.6 + s.w) + s.x * 40.0) * uK.y; p.z += cos(uTime * (0.5 + s.y) + s.z * 40.0) * uK.y;
          vec3 eye = cameraPosition - p; float d = length(eye); vec3 along = size.y > 0.0 ? normalize(vel) : vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), side = size.y > 0.0 ? normalize(cross(along, eye)) : vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          float w = max(size.x * (0.6 + 0.8 * s.w), d * 0.0008), l = size.y > 0.0 ? size.y * (0.6 + 0.7 * s.w) : w * 2.0;
          p += side * position.x * w + along * position.y * l; vQ = vec2(position.x, position.y * 2.0); vA = uK.x * smoothstep(uK.z * 0.5, uK.z * 1.6, d) * (1.0 - smoothstep(box.x * 0.6, box.x * 0.86, d)) * min(1.0, size.x * 1.6 / w);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (p.y < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `uniform vec3 tint; uniform vec2 size; varying vec2 vQ; varying float vA; void main() { float k = size.y > 0.0 ? (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y) : 1.0 - smoothstep(0.35, 1.0, length(vQ)); gl_FragColor = vec4(tint, vA * k);
        #include <colorspace_fragment>
        }` }));
    m.frustumCulled = false; m.renderOrder = 7; this.group.add(m);
    if (kind === 'rain') this.splashes(U); if (kind === 'sand') this.dust(U);
    scene.add(this.group);
  }
  // Drops breaking on the turf: short-lived rings of light round where the lens is looking.
  splashes(U) {
    const n = 420, S = new Float32Array(n * 3), g = new THREE.InstancedBufferGeometry(); for (let i = 0; i < n * 3; i++) S[i] = Math.random();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.setAttribute('s', new THREE.InstancedBufferAttribute(S, 3)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 s; uniform float uTime; varying vec2 vQ; varying float vL; void main() { float t = uTime * (1.6 + s.z) + s.x * 31.0, n = floor(t); vL = fract(t); vec3 fwd = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]); vec2 c = cameraPosition.xz + normalize(fwd.xz + 1e-4) * 12.0, r = fract(vec2(s.x, s.y) + vec2(0.7548, 0.5698) * n); vec2 p = mod(r * 26.0 - c + 13.0, 26.0) - 13.0 + c; vQ = position.xz; float w = 0.05 + vL * 0.16; gl_Position = projectionMatrix * viewMatrix * vec4(p.x + position.x * w, 0.045, p.y + position.z * w, 1.0); }`,
      fragmentShader: 'varying vec2 vQ; varying float vL; void main() { float r = length(vQ), k = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r)) + (1.0 - smoothstep(0.0, 0.3, r)) * step(vL, 0.25); gl_FragColor = vec4(0.86, 0.92, 1.0, k * (1.0 - vL) * 0.5); }' }));
    m.frustumCulled = false; m.renderOrder = 3; this.group.add(m);
  }
  // Dust: sheets of it rolling low across the field, thin where the lens is among the players, and
  // great banks that go slowly round over the stands with the lamps behind them.
  dust(U) {
    const n = 58, far = 14, S = new Float32Array(n * 4), g = new THREE.InstancedBufferGeometry(); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) S[i * 4 + k] = Math.random(); if (i < far) S[i * 4] = (i + 0.6 * Math.random()) / far; S[i * 4 + 3] = i < far ? 1 : 0; }
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('s', new THREE.InstancedBufferAttribute(S, 4)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uNight: U.uNight, uNoise: U.uGrass }, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 s; uniform float uTime; varying vec2 vQ; varying float vA, vS;
        void main() {
          float z = fract(s.z * 17.0) - 0.5, a = s.x * 6.2832 + uTime * 0.018; vec3 at = vec3(mod(s.x * 180.0 + uTime * (3.0 + 3.0 * s.y), 180.0) - 40.0, 0.9 + s.z * 1.5, z * 76.0); vec2 size = vec2(17.0, 2.2 + s.y * 1.8);
          if (s.w > 0.5) { at = vec3(50.0 + cos(a) * (124.0 + 26.0 * s.z), 21.0 + 13.0 * s.y, sin(a) * (84.0 + 26.0 * s.z)); size = vec2(58.0, 13.0 + 6.0 * s.z); }
          vec4 mv = viewMatrix * vec4(at, 1.0); float d = -mv.z; mv.xy += position.xy * size; vQ = position.xy; vS = s.x * 9.0 + uTime * (s.w > 0.5 ? 0.008 : 0.02);
          vA = s.w > 0.5 ? smoothstep(50.0, 95.0, d) * 0.95 : 0.7 * smoothstep(18.0, 46.0, d); gl_Position = projectionMatrix * mv; if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: 'uniform sampler2D uNoise; uniform float uNight; varying vec2 vQ; varying float vA, vS; void main() { float a = texture2D(uNoise, vQ * vec2(0.34, 0.15) + vS).b, b = texture2D(uNoise, vQ * vec2(0.9, 0.4) - vS * 1.7).b, k = smoothstep(0.36, 0.62, a * 0.62 + b * 0.38) * smoothstep(1.0, 0.35, length(vQ)), lit = smoothstep(0.32, 0.7, b); gl_FragColor = vec4(mix(mix(vec3(0.72, 0.56, 0.35), vec3(0.93, 0.79, 0.55), lit), mix(vec3(0.33, 0.215, 0.125), vec3(0.74, 0.52, 0.31), lit), uNight), vA * k); }' }));
    m.frustumCulled = false; m.renderOrder = 5; this.group.add(m);
  }
  dispose() { this.scene.remove(this.group); this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
}
export const HAS_WEATHER = (k) => !!KINDS[k];
