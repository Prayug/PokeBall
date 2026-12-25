// What the ground does when something big happens: the lights sweep and swell, every board and
// the LED ring fill with the scoring team's name and colors, flames go up in front of the end
// stand, rockets and long beams of light behind it. One show at a time, a few seconds long, never flickering
// (no more than two soft swells a second). With reduced motion the boards change and nothing moves.
import * as THREE from 'three';

const ROCKETS = 9, SPARKS = 150, TAIL = 4, JETS = 10, BEAMS = 8;

export class Show {
  constructor(U, crowd, reduced) {
    this.U = U; this.crowd = crowd; this.reduced = reduced; this.group = new THREE.Group(); this.t0 = -99; this.secs = 0; this.level = 0; this.big = false;
    // Rockets: a thread of light up from behind the stands, a flash, then a ball of falling sparks,
    // each one drawing a short tail behind it. p: which rocket, a number of the spark's own, and
    // how far down the tail (-1 for the flash).
    const n = ROCKETS * (SPARKS * TAIL + 1), D = new Float32Array(n * 3), P = new Float32Array(n * 3), g = new THREE.BufferGeometry(); let s = 99, at = 0; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let r = 0; r < ROCKETS; r++) {
      P.set([r, 0, -1], at++ * 3);
      for (let i = 0; i < SPARKS; i++) { const u = R() * 2 - 1, a = R() * Math.PI * 2, c = Math.sqrt(1 - u * u), k = 0.8 + 0.2 * R(), own = R(); for (let j = 0; j < TAIL; j++) { D.set([Math.cos(a) * c * k, u * k, Math.sin(a) * c * k], at * 3); P.set([r, own, j], at++ * 3); } }
    }
    g.setAttribute('position', new THREE.BufferAttribute(D, 3)); g.setAttribute('p', new THREE.BufferAttribute(P, 3));
    const v = (k) => Array.from({ length: k }, () => new THREE.Vector4(0, -99, 0, 0)); this.uni = { uTime: U.uTime, uT0: { value: -99 }, uFrom: { value: v(ROCKETS) }, uColA: { value: new THREE.Color() }, uColB: { value: new THREE.Color() }, uPx: { value: 1 }, uNight: U.uNight, uShow: U.uShow };
    const glow = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
    this.rockets = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uni, ...glow,
      vertexShader: /* glsl */`
        attribute vec3 p; uniform vec4 uFrom[${ROCKETS}]; uniform float uTime, uT0, uPx, uNight; uniform vec3 uColA, uColB; varying vec3 vC;
        void main() {
          vec4 F = uFrom[int(p.x + 0.5)]; float t = uTime - uT0 - F.w, rise = 0.85, a = 0.0, size = 0.0, most = 26.0; vec3 at = F.xyz; vC = vec3(1.0, 0.82, 0.5);
          if (p.z < 0.0) { float q = t - rise; a = q > 0.0 ? 0.5 * exp(-q * 5.0) : 0.0; size = 30.0; most = 420.0; vC = mix(uColA, vec3(1.0, 0.95, 0.85), 0.55); }
          else if (t > 0.0 && t < rise) { float k = t / rise - p.y * 0.2 - p.z * 0.02; at.y = mix(6.0, F.y, 1.0 - (1.0 - k) * (1.0 - k)); at.x += sin(k * 9.0) * 0.4; a = step(0.0, k) * (1.0 - p.y / 0.3) * step(p.y, 0.3); size = 0.5; }
          else if (t >= rise && t < rise + 3.0) {
            float q = max(0.0, t - rise - p.z * 0.075 * (0.4 + t - rise)), e = (1.0 - exp(-q * 2.4)) / 2.4; at += position * (36.0 + 12.0 * p.y) * e; at.y -= q * q * 2.1;
            a = exp(-q * 0.85) * (1.0 - smoothstep(2.0, 3.0, q)) * (0.8 + 0.6 * step(0.5, fract(p.y * 37.0 + q * 3.0)) * step(1.1, q)) * pow(0.55, p.z); size = 0.78 * (1.0 - 0.16 * p.z); vC = mix(mix(uColA, uColB, step(0.6, p.y)), vec3(1.0, 0.96, 0.86), exp(-q * 3.4));
          }
          vec4 mv = viewMatrix * vec4(at, 1.0); gl_PointSize = clamp(size * 900.0 / max(8.0, -mv.z), 1.6, most) * uPx; gl_Position = projectionMatrix * mv; vC *= a * mix(1.1, 2.1, uNight); if (a <= 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * (exp(-r * r * 6.0) + 0.25 * (1.0 - smoothstep(0.2, 1.0, r))) * (1.0 - smoothstep(0.85, 1.0, r)), 1.0); }' }));
    // Long beams of light from behind the stands, swinging slowly across the sky.
    const Q = new Float32Array(BEAMS * 4), b = new THREE.InstancedBufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); b.setIndex([0, 1, 2, 0, 2, 3]); this.beamAt = new THREE.InstancedBufferAttribute(Q, 4); b.setAttribute('a', this.beamAt); b.instanceCount = BEAMS;
    this.beams = new THREE.Mesh(b, new THREE.ShaderMaterial({ uniforms: this.uni, ...glow, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 a; uniform float uTime, uT0; varying vec2 vUv; varying float vI; void main() { float t = uTime - uT0; vec3 at = vec3(a.x, 4.0, a.y), d = normalize(vec3(0.42 * sin(t * 0.9 + a.z), 1.0, 0.5 * sin(t * 0.7 + a.z * 2.3))), s = normalize(cross(d, cameraPosition - at)); vUv = vec2(position.x, position.y); vI = a.w; vec3 p = at + d * position.y * 150.0 + s * position.x * (0.9 + 8.0 * position.y); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'uniform vec3 uColA, uColB; uniform float uShow, uNight; varying vec2 vUv; varying float vI; void main() { float x = 1.0 - vUv.x * vUv.x; gl_FragColor = vec4(mix(uColA, uColB, vI) * x * x * (1.0 - vUv.y) * (1.0 - vUv.y) * uShow * uNight * 0.62, 1.0); }' }));
    // Flames: cards that turn to the lens, burning upward from the ground by the wall.
    const J = new Float32Array(JETS * 4), h = new THREE.InstancedBufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); h.setIndex([0, 1, 2, 0, 2, 3]); this.jetAt = new THREE.InstancedBufferAttribute(J, 4); h.setAttribute('a', this.jetAt); h.instanceCount = JETS;
    this.jets = new THREE.Mesh(h, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uT0: this.uni.uT0, uNoise: U.uGrass }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 a; uniform float uTime, uT0; varying vec2 vUv; varying float vA, vS; void main() { float t = uTime - uT0 - a.w, k = mod(t, 1.35), on = step(0.0, t) * step(t, 4.0); vA = on * smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.45, 0.85, k)); vS = a.x * 0.13 + a.z * 0.37; float H = 8.5 * smoothstep(0.0, 0.22, k) * (1.0 - 0.35 * smoothstep(0.4, 0.9, k)); vec2 r = normalize(vec2(cameraPosition.z - a.z, a.x - cameraPosition.x)); vec3 p = a.xyz; p.xz += r * position.x * 3.4; p.y += position.y * H; vUv = vec2(position.x + 0.5, position.y); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (on * H < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `uniform sampler2D uNoise; uniform float uTime; varying vec2 vUv; varying float vA, vS; void main() { float n = texture2D(uNoise, vec2(vUv.x * 0.22 + vS, vUv.y * 0.42 - uTime * 1.5)).b * 0.6 + texture2D(uNoise, vec2(vUv.x * 0.5 - vS, vUv.y * 0.8 - uTime * 2.3)).b * 0.4; float w = mix(0.16, 0.42, vUv.y) , x = abs(vUv.x - 0.5 + (n - 0.5) * 0.34 * vUv.y) / w, k = smoothstep(1.0, 0.15, x) * smoothstep(1.0, 0.25, vUv.y + (0.5 - n) * 0.7) * vA; vec3 c = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.72, 0.26), k); gl_FragColor = vec4(c * k * 2.0, 1.0); }` }));
    for (const m of [this.rockets, this.jets, this.beams]) { m.frustumCulled = false; m.renderOrder = 6; m.visible = false; this.group.add(m); }
  }
  // color, color2: the team's. end: the end it happened at (+1 right, -1 left). open: no roof overhead.
  start(t, { color, color2, end = 1, open = true, secs = 6.5, fire = true }) {
    this.t0 = t; this.secs = secs; this.big = fire; const U = this.U; const c = U.uShowCol.value, top = () => Math.max(c.r, c.g, c.b);
    // (Black light is no light: a club in black is lit in its second color, or in white.)
    c.set(color); if (top() < 0.02) c.set(color2); if (top() < 0.02) c.set('#ffffff'); if (top() < 0.5) c.multiplyScalar(0.5 / top());
    this.uni.uT0.value = t; this.uni.uColA.value.copy(c).multiplyScalar(1.4); this.uni.uColB.value.set(color2).lerp(new THREE.Color('#fff2cf'), 0.55);
    if (this.reduced || !fire) return;
    // The rockets go up on an arc well behind that end, where the shot of the scorer, low and
    // looking up past him at the stands, has nothing but sky.
    this.uni.uFrom.value.forEach((v, i) => { const b = [-0.72, 0.5, -0.24, 0.9, 0.16, -1.0, 0.68, -0.5, 0.34][i], R = 112 + ((i * 7) % 5) * 7; v.set(50 + end * (45 + Math.cos(b) * R), 29 + ((i * 5) % 9) * 2.1, Math.sin(b) * R, 0.1 + i * 0.5); });
    for (let i = 0; i < JETS; i++) { const k = i - (JETS - 1) / 2; this.jetAt.setXYZW(i, 50 + end * 72.4, 0, k * 4.6 + Math.sign(k) * 1.5, (Math.abs(k) - 0.5) * 0.11); } this.jetAt.needsUpdate = true;
    for (let i = 0; i < BEAMS; i++) { const b = ((i + 0.5) / BEAMS - 0.5) * 2.5; this.beamAt.setXYZW(i, 50 + end * (38 + Math.cos(b) * 88), Math.sin(b) * 80, i * 1.7, i % 2 ? 0.85 : 0); } this.beamAt.needsUpdate = true;
    this.rockets.visible = this.beams.visible = open; this.jets.visible = true;
  }
  // Over early: the next play is on, or this one is being shown again.
  stop() { this.secs = 0; }
  update(t, px) {
    const e = t - this.t0, on = e >= 0 && e < this.secs, k = on ? Math.min(1, e * 3) * Math.min(1, (this.secs - e) / 1.6) : 0, U = this.U; this.uni.uPx.value = px;
    if (!on && !this.level) { this.rockets.visible = this.jets.visible = this.beams.visible = false; return 0; }
    this.level = k; U.uShow.value = this.reduced ? 0 : (this.big ? 0.8 : 0.4) * k * (0.72 + 0.28 * Math.sin(e * 7.5)); U.uPulse.value = this.reduced ? 1 : 1 + k * 0.22 * Math.sin(e * 7.5) * (this.big ? 1 : 0.5); U.uSweep.value = this.reduced ? 0 : k * (this.big ? 1 : 0.4);
    if (!on) { U.uShow.value = 0; U.uPulse.value = 1; U.uSweep.value = 0; } return k;
  }
}
