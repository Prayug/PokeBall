// The video boards: one over each end stand (and the four-sided one hung from the roof of a
// dome), showing the score, the clock and the down, and filling with a team's colors, its words
// and the picture of whoever did it at the big moments. While a play is on they rest.
import * as THREE from 'three';
import { inkOn, kitOf, luma, shade } from '../kits.js';
import { fitText } from '../kitdraw.js';
import { logoDataUrl } from '../logos.js';
import { SPRITES } from '../sprites.js';
import { Cards, EDGES, FONT, Shape, canvas, spot } from './shape.js';

export const BOARD = { w: 35, h: 11.6, y: 20.1, d: 16.6 };
const W = 1024, H = 340, CLOCK = [352, 66, 320, 104]; // the picture, and the window in it where the clock runs

// A team's color as a lit panel, and the lettering that reads on it: a light color takes dark
// letters, and a middling one is let down a little so that the white ones stand out.
export function panel(color) {
  const l = luma(color); if (l > 0.3) return [color, '#10161c'];
  return [l > 0.17 ? shade(color, (0.17 / l) ** 0.42 - 1) : color, '#ffffff'];
}

export class Board {
  constructor(U) {
    this.U = U; [this.canvas, this.ctx] = canvas(W, H); [this.clock, this.clockCtx] = canvas(CLOCK[2], CLOCK[3]);
    // The home screen paints its own slides on this one (menu3d.js); a game never does.
    [this.menuCanvas] = canvas(512, 192); this.menuTex = tex(this.menuCanvas); this.tex = tex(this.canvas); this.clockTex = tex(this.clock);
    this.uni = { map: { value: this.menuTex }, clock: { value: this.clockTex }, uClock: { value: 0 }, uTime: U.uTime, uNight: U.uNight, uShow: U.uShow, uShowCol: U.uShowCol, uHit: { value: 0 }, uUp: { value: 1 }, uSize: { value: new THREE.Vector2(256, 96) } }; this.up = 1;
    this.face = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D map, clock; uniform float uClock, uTime, uNight, uHit, uUp; uniform vec2 uSize; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(map, vUv).rgb; vec2 q = (vec2(vUv.x, 1.0 - vUv.y) * vec2(${W}.0, ${H}.0) - vec2(${CLOCK[0]}.0, ${CLOCK[1]}.0)) / vec2(${CLOCK[2]}.0, ${CLOCK[3]}.0);
          if (uClock > 0.5 && q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) c = texture2D(clock, vec2(q.x, 1.0 - q.y)).rgb;
          // A sheen crosses the picture now and then, and the panels flare when something happens.
          float s = fract(vUv.x * 0.6 + vUv.y * 0.16 - uTime * 0.09); c += c * smoothstep(0.08, 0.0, abs(s - 0.5)) * 0.28; c *= 1.0 + uHit * 0.9;
          // Close enough, the lamps it is made of show.
          vec2 L = vUv * uSize, w = fwidth(L); float near = 1.0 - smoothstep(0.18, 0.5, max(w.x, w.y)); vec2 g = abs(fract(L) - 0.5); c *= mix(1.0, 1.25 * smoothstep(0.5, 0.3, max(g.x, g.y)), near);
          c *= mix(0.9, 1.28, uNight) * uUp; float over = max(max(c.r, c.g), c.b) - 1.0; c += max(over, 0.0) * 0.45;
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }` });
    this.haloMat = new THREE.ShaderMaterial({ uniforms: this.uni, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float uNight, uHit, uUp; varying vec2 vUv; void main() { vec2 o = max(max(-vUv, vUv - 1.0), 0.0) * vec2(3.0, 1.0); float d = length(o); vec3 c = textureLod(map, clamp(vUv, 0.08, 0.92), 6.0).rgb; gl_FragColor = vec4(c * (exp(-d * 3.4) * (1.0 - smoothstep(0.55, 0.95, d))) * (0.3 + 0.5 * uHit) * uNight * uUp, 1.0); }` });
    this.ends = new THREE.Group(); this.hung = new THREE.Group(); const K = new Cards(), G = new Cards();
    for (const E of [EDGES[2], EDGES[6]]) { const at = spot(E, E.len / 2, BOARD.d - 0.42, BOARD.y), ry = E.i === 2 ? -Math.PI / 2 : Math.PI / 2; K.card(at, BOARD.w, BOARD.h, ry); const out = spot(E, E.len / 2, BOARD.d - 0.8, BOARD.y); G.card(out, BOARD.w * 1.66, BOARD.h * 2.9, ry, [-0.33, -0.95, 1.33, 1.95]); }
    this.ends.add(new THREE.Mesh(K.geometry(), this.face), new THREE.Mesh(G.geometry(), this.haloMat)); this.ends.children[1].renderOrder = 5;
    const C = new Cards(); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, w = i % 2 ? 17 : 25, d = i % 2 ? 13.05 : 9.15; C.card([50 + Math.sin(a) * d, 32, Math.cos(a) * d], w, 8.3, a, [0, 0, 1, 1], 0.12); }
    this.hung.add(new THREE.Mesh(C.geometry(), this.face)); this.key = ''; this.tick = ''; this.flash = null; this.crests = new Map();
  }
  // The steel the boards sit in, drawn into the stands' own mesh; that of the hanging one (hung: what
  // it is made of) goes with that board, which a lens over the roof does not see (Stadium.openRoof).
  frame(S, { dark: D, steel: T }, hung) {
    for (const E of [EDGES[2], EDGES[6]]) {
      const c = spot(E, E.len / 2, BOARD.d, BOARD.y), hw = BOARD.w / 2, hh = BOARD.h / 2;
      S.box(c, [0.7, BOARD.h + 1.1, BOARD.w + 1.1], D); S.box([c[0], c[1] + hh + 0.85, 0], [1.1, 0.5, BOARD.w + 2.4], T); S.box([c[0], c[1] - hh - 0.8, 0], [1.1, 0.4, BOARD.w + 2.4], T);
      // Speakers hung down both sides, and a rail of small lamps along the top.
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) S.box([c[0] - E.nx * (0.25 + i * 0.05), c[1] + hh - 1 - i * 1.25, s * (hw + 1.9)], [1.1, 1.12, 1.7], i % 2 ? '#10141a' : '#171c24');
      for (let i = 0; i < 12; i++) S.box([c[0] - E.nx * 0.5, c[1] + hh + 1.3, (i - 5.5) * 2.9], [0.4, 0.3, 0.9], '#ffffff', 0, 1.3);
    }
    if (this.cage) { this.hung.remove(this.cage); this.cage.geometry.dispose(); this.cage = null; }
    if (hung) {
      const C = new Shape(); C.box([50, 32, 0], [24.6, 8.4, 16.8], D); C.box([50, 36.9, 0], [27.5, 0.7, 19.5], T); C.box([50, 27.2, 0], [25.6, 0.6, 17.6], T); C.box([50, 26.8, 0], [23, 0.2, 15], '#dfeaff', 0, 1.1);
      for (const x of [-10, 10]) for (const z of [-6.5, 6.5]) C.bar([50 + x, 37, z], [50 + x * 1.9, 58, z * 1.9], 0.16, T);
      this.cage = C.mesh(hung); this.hung.add(this.cage);
    }
  }

  crest(team) {
    const k = `${team?.abbr}|${team?.color}|${JSON.stringify(team?.kit ?? 0)}`; if (this.crests.has(k)) return this.crests.get(k);
    if (this.crests.size > 6) this.crests.clear();
    const img = new Image(), o = { img, ok: false }; this.crests.set(k, o); img.onload = () => { o.ok = true; this.key = ''; }; try { img.src = logoDataUrl(team, 256); } catch { /* the letters alone */ } return o;
  }
  portrait(id) {
    if (this.face_?.id === id) return this.face_; const img = new Image(), o = (this.face_ = { id, img, ok: false }); if (SPRITES[id]) { img.onload = () => { o.ok = true; this.key = ''; }; img.src = SPRITES[id]; } return o;
  }

  // The score, the clock and the down; or, for a few seconds, the big graphic. sides: the two teams
  // in the colors they are shown in (kits.js).
  set(g, now, info, sides = g?.teams) {
    if (!g?.teams) return;
    if (this.uni.map.value !== this.tex) { this.uni.map.value = this.tex; this.uni.uSize.value.set(W / 3, H / 3); }
    const fl = this.flash && this.flash.until > now ? this.flash : null, rest = !fl && !!info?.rest; this.uni.uClock.value = fl || rest ? 0 : 1; this.up = rest ? 0.45 : 1;
    const Q = info?.quarter ?? g.quarter, q = g.final ? 'FINAL' : Q <= 4 ? `Q${Q}` : 'OT', won = g.score[0] === g.score[1] ? null : g.teams[g.score[0] > g.score[1] ? 0 : 1], down = g.final ? (won ? `${won.abbr} WIN` : 'TIE GAME') : info?.down ?? '';
    const key = fl ? `F${fl.text}|${fl.color}|${fl.star?.id}` : rest ? `R${sides.map((t) => t.abbr + t.color).join()}` : `${sides.map((t) => t.abbr + t.color).join()}|${g.score}|${down}|${info?.has}|${info?.note ?? ''}|${info?.where ?? ''}|${Q}|${!!g.final}`;
    if (key !== this.key) { this.key = key; if (fl) this.big(fl); else if (rest) this.rest(sides); else this.score(g, down, info, sides); this.tex.needsUpdate = true; }
    const c = info?.clock ?? g.clock ?? 0, tick = `${q} ${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
    if (tick !== this.tick && !fl && !rest) {
      this.tick = tick; const x = this.clockCtx, [, , w, h] = CLOCK; x.fillStyle = '#04070c'; x.fillRect(0, 0, w, h); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#ffcf3f'; x.font = FONT(800, 96); const s = g.final ? 'FINAL' : tick.split(' ')[1]; fitText(x, s, w - 16); x.fillText(s, w / 2, h / 2 + 5); this.clockTex.needsUpdate = true;
    }
  }
  // The brightness comes and goes softly; what is shown changes at once.
  update(dt) { const u = this.uni.uUp; u.value += (this.up - u.value) * (1 - Math.exp(-dt * 5)); }
  // From the line-up to the whistle the scorebug has the numbers, and the upper edge of the picture
  // runs through the board: a score or a clock cut in half looked like a mistake, and lit up behind
  // the uprights it drew the eye from the play. So it is only each side's crest on its color then.
  rest([home, away]) {
    const x = this.ctx, w = W / 2 - 18; x.fillStyle = '#04070c'; x.fillRect(0, 0, W, H);
    for (const [x0, t] of [[12, away], [W / 2 + 6, home]]) { const kit = kitOf(t), c = this.crest(t.own ?? t), s = 262; x.fillStyle = panel(kit.color)[0]; x.fillRect(x0, 12, w, H - 24); x.fillStyle = kit.color2; x.fillRect(x0, H - 34, w, 22); if (c.ok) x.drawImage(c.img, x0 + (w - s) / 2, (H - 22 - s) / 2, s, s); }
  }
  score(g, down, info, sides = g.teams) {
    const x = this.ctx, [home, away] = sides; x.fillStyle = '#04070c'; x.fillRect(0, 0, W, H); x.textBaseline = 'middle';
    for (const [i, t, sc] of [[0, away, g.score[1]], [1, home, g.score[0]]]) {
      const x0 = i ? 684 : 12, kit = kitOf(t), [bg, ink] = panel(kit.color), w = 328; x.fillStyle = bg; x.fillRect(x0, 12, w, H - 24); const gr = x.createLinearGradient(0, 12, 0, H - 12); gr.addColorStop(0, 'rgba(255,255,255,0.2)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.34)'); x.fillStyle = gr; x.fillRect(x0, 12, w, H - 24); x.fillStyle = kit.color2; x.fillRect(x0, H - 78, w, 66);
      const c = this.crest(t.own ?? t); if (c.ok) x.drawImage(c.img, x0 + 12, 34, 142, 142); x.fillStyle = ink; x.textAlign = 'center'; x.font = FONT(800, 214); fitText(x, String(sc), 168); x.fillText(String(sc), x0 + 236, 138);
      x.fillStyle = inkOn(kit.color2); x.font = FONT(800, 50); const n = String(t.name ?? t.abbr ?? '').toUpperCase(); fitText(x, n, w - 40); x.fillText(n, x0 + w / 2, H - 43);
      if (info?.has === (i ? 0 : 1)) { x.fillStyle = '#ffcf3f'; const px = i ? x0 - 22 : x0 + w + 22, s = i ? 1 : -1; x.beginPath(); x.moveTo(px + s * 10, 98); x.lineTo(px - s * 14, 126); x.lineTo(px + s * 10, 154); x.closePath(); x.fill(); }
    }
    x.textAlign = 'center'; x.fillStyle = '#e8eef6'; x.font = FONT(700, 44); x.fillText(g.final ? '' : (info?.quarter ?? g.quarter) <= 4 ? ['', '1ST', '2ND', '3RD', '4TH'][info?.quarter ?? g.quarter] + ' QUARTER' : 'OVERTIME', W / 2, 38);
    x.fillStyle = '#ffffff'; x.font = FONT(800, 78); const loc = g.final ? '' : info?.where ?? ''; fitText(x, down, 306); x.fillText(down, W / 2, loc ? 220 : 248); x.font = FONT(700, 58); fitText(x, loc, 306); x.fillText(loc, W / 2, 290);
  }
  big({ text, color, kit, star }) {
    const x = this.ctx, two = kit?.color2 ?? shade(color, -0.5), pic = star ? this.portrait(star.id) : null, left = star ? 330 : 40; x.fillStyle = color; x.fillRect(0, 0, W, H); x.fillStyle = two; x.globalAlpha = 0.9;
    for (let i = -4; i < 20; i++) { x.beginPath(); x.moveTo(i * 96, H); x.lineTo(i * 96 + 34, H); x.lineTo(i * 96 + 34 + 110, 0); x.lineTo(i * 96 + 110, 0); x.fill(); } x.globalAlpha = 1;
    x.fillStyle = `rgba(4,7,12,${luma(color) > 0.5 ? 0.84 : 0.42})`; x.fillRect(0, 58, W, H - 116);
    if (pic?.ok) { x.save(); x.imageSmoothingEnabled = false; const k = Math.min(300 / pic.img.height, 300 / pic.img.width); x.drawImage(pic.img, 170 - (pic.img.width * k) / 2, H / 2 - (pic.img.height * k) / 2, pic.img.width * k, pic.img.height * k); x.restore(); }
    x.textAlign = 'center'; x.textBaseline = 'middle'; const cx = (left + W - 30) / 2, w = W - 30 - left; x.fillStyle = '#ffffff'; x.font = `italic ${FONT(800, 176)}`; fitText(x, text, w); x.fillText(text, cx, star?.name ? H / 2 - 24 : H / 2 + 6);
    if (star?.name) { x.fillStyle = '#ffcf3f'; x.font = FONT(700, 52); fitText(x, star.name.toUpperCase(), w); x.fillText(star.name.toUpperCase(), cx, H / 2 + 78); }
  }
  show(text, team, now, secs, star) { const kit = team ? kitOf(team) : null; this.flash = { text: String(text).toUpperCase(), color: kit?.color ?? '#c8102e', kit, star, until: now + secs * 1000, t0: now }; this.key = ''; }
}
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t; }
