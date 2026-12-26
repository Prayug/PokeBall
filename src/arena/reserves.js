// The players waiting their turn: everyone on a roster who is not in the play stands by his own
// team's bench, as tall as he is on the field, and jumps with the crowd when something happens.
// They are cards that turn to the lens, all drawn at once, with pictures of the models themselves
// (portraits.js), taken during the first plays of a game: a man takes his place once his is there.
// The small pictures from the menus stand in for the shot from the air before the kickoff, and where
// there is no model to be had. Each player keeps his own place on the touchline, so nobody shuffles
// about between plays; whoever goes in or comes off shrinks away or grows back in a moment.
import * as THREE from 'three';
import { SPRITES } from '../sprites.js';
import { bodyOf } from '../body.js';
import { DEF_SLOTS, OFF_SLOTS } from '../ratings.js';
import { FANS } from './crowd.js';
import { EDGES, canvas, rng } from './shape.js';
import { SHADE } from './light.js';
import { ACROSS, Portraits } from './portraits.js';

const CELL = 128, SIDE = 8, MAX = SIDE * SIDE;
const STEP = 0.08, AHEAD = 4; // one step of the work every so many seconds; models on their way at a time
const LATE = 60; // so many seconds without a new picture, and the small ones do after all

export class Reserves {
  constructor(uniforms, renderer) {
    this.studio = new Portraits(renderer); this.rest = 0; this.quiet = this.small = this.late = false; this.dry = 0;
    this.group = new THREE.Group(); this.gen = 0; this.men = []; this.moving = false;
    [this.canvas, this.ctx] = canvas(CELL * SIDE, CELL * SIDE); const t = (this.sheet = new THREE.CanvasTexture(this.canvas)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const g = (this.geometry = new THREE.InstancedBufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('at', (this.at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4))); g.setAttribute('who', (this.who = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4))); g.setAttribute('show', (this.up = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1))); g.instanceCount = 0;
    const uni = (this.uni = { ...uniforms, uMen: { value: t }, uPics: { value: null }, uDown: { value: 1 } });
    const card = new THREE.ShaderMaterial({
      uniforms: uni, fog: true, alphaToCoverage: true,
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute vec4 at, who; attribute float show; uniform float uDown; varying vec2 vUv; varying vec3 vLit; varying float vY, vPic; ${SHADE} ${FANS}
        void main() {
          // at: where he stands and how tall. who: his cell (and a half if there is a picture of his model), his side, where he is along the wall, a number of his own.
          float h = who.w, e = fervor(who.z, who.y), beat = abs(sin(uTime * (4.4 + h * 1.5) + h * 40.0));
          vec3 p = at.xyz; p.y += uMove * e * beat * 0.42; vec2 r = normalize(vec2(cameraPosition.z - p.z, p.x - cameraPosition.x) + 1e-5);
          // They look toward the field: the pictures face left, so on that side of the screen they are turned round.
          float flip = -p.z * r.y > 0.0 ? -1.0 : 1.0, breath = 1.0 + 0.014 * uMove * sin(uTime * (1.7 + h) + h * 60.0), lean = uMove * 0.03 * sin(uTime * (0.8 + h) + h * 21.0) * position.y;
          vec2 q = vec2(position.x + lean, position.y * breath) * at.w * show; p.xz += r * q.x; p.y += q.y;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition; if (show < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          float cell = floor(who.x); vPic = fract(who.x) * 2.0;
          // (Two pictures of each model: the second, arms up, for the top of a jump.)
          if (vPic > 0.5) { cell = cell * 2.0 + step(0.3, e * beat * uMove); vUv = vec2(mod(cell, ${ACROSS}.0) + 0.5 + position.x * flip, floor(cell / ${ACROSS}.0) + position.y) / vec2(${ACROSS}.0, uDown); }
          else vUv = vec2(mod(cell, ${SIDE}.0) + 0.5 + position.x * flip * 0.98, ${SIDE}.0 - floor(cell / ${SIDE}.0) - 1.0 + position.y * 0.98 + 0.01) / ${SIDE}.0;
          vY = position.y; vLit = arenaShade(at.xyz);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <fog_pars_fragment>
        uniform sampler2D uMen, uPics; uniform vec3 uShowCol; uniform float uNight, uShow; varying vec2 vUv; varying vec3 vLit; varying float vY, vPic;
        void main() {
          vec4 t = texture2D(uMen, vUv), q = texture2D(uPics, vUv); bool pic = vPic > 0.5; if (pic) t = q; float a = clamp((t.a - 0.5) * 2.4 + 0.5, 0.0, 1.0); if (a < 0.1) discard; vec3 c = t.rgb / max(t.a, 0.02);
          // The roof lamps catch heads and shoulders from above.
          float rim = clamp(t.a - texture2D(uMen, vUv + vec2(0.0, 0.0035)).a, 0.0, 1.0);
          vec3 light = vLit * mix(1.0, 1.35, uNight) * mix(0.72, 1.05, smoothstep(0.0, 0.7, vY)), lit = c * light + rim * light * mix(0.12, 0.5, uNight);
          // A picture of the model has all of its light in it already, and is as the screen shows it.
          if (pic) lit = mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, step(c, vec3(0.04045))) * min(vLit * mix(1.0, 1.25, uNight), 1.1);
          lit += lit * uShowCol * uShow * 0.6; gl_FragColor = vec4(lit, a);
          #include <tonemapping_fragment>
          if (pic) gl_FragColor.rgb = lit;
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    // The dark under each one's feet, which keeps him on the ground.
    const flat = new THREE.InstancedBufferGeometry(); flat.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); flat.setIndex([0, 2, 1, 0, 3, 2]); flat.setAttribute('at', this.at); flat.setAttribute('show', this.up); flat.instanceCount = 0; this.flat = flat;
    const dark = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'attribute vec4 at; attribute float show; varying vec2 vQ; void main() { vQ = position.xz; vec3 p = at.xyz + position * vec3(at.w * 0.4, 0.0, at.w * 0.26) * show; p.y = 0.03; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'varying vec2 vQ; void main() { gl_FragColor = vec4(0.0, 0.01, 0.02, 0.5 * (1.0 - smoothstep(0.25, 1.0, length(vQ)))); }' });
    for (const m of [new THREE.Mesh(flat, dark), new THREE.Mesh(g, card)]) { m.frustumCulled = false; this.group.add(m); }
    this.group.children[0].renderOrder = 1; this.group.visible = false;
  }

  // Both rosters, and a place on the touchline for each. The two units share theirs, since one of
  // them is always out on the field; the rest stand at the ends. In every unit the big ones have
  // the places behind and the small ones those in front, turn about, so that next to a man in his
  // own row there is always room for another.
  dress(teams) {
    const gen = ++this.gen, x = this.ctx, R = rng(909); x.clearRect(0, 0, this.canvas.width, this.canvas.height); this.men = []; this.lp = null; this.studio.clear(); this.turn = null; this.sent = 0; this.dry = 0; this.late = false;
    teams.forEach((t, ti) => {
      const first = t.starters ?? t.lineup ?? {}, ids = (t.roster ?? []).filter((id) => SPRITES[id]), unit = [OFF_SLOTS, DEF_SLOTS].map((S) => [...new Set(S.map((k) => first[k]))].filter((id) => ids.includes(id)));
      // (One who plays both ways stands there once.)
      unit[1] = unit[1].filter((id) => !unit[0].includes(id)); const rest = ids.filter((id) => !unit[0].includes(id) && !unit[1].includes(id));
      const n = 11 + rest.length, gap = Math.min(2.9, 43 / Math.max(1, n - 1)), mid = (n - 1) / 2, order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)), tall = (id) => bodyOf(id)?.height ?? 1.6;
      const line = (list, places, late) => {
        const by = [...list].sort((a, b) => tall(b) - tall(a)), at = places.slice(0, by.length), behind = at.filter((k) => k % 2 === 0), front = at.filter((k) => k % 2);
        const deep = behind.length; for (const [i, id] of by.entries()) {
          const back = i < deep, row = back ? behind : front, k = row.splice(Math.floor(R() * row.length), 1)[0]; if (this.men.length >= MAX) return;
          this.men.push({ id, ti, h: tall(id), cell: this.men.length, x: 50 + (k - mid) * gap + (R() - 0.5) * 0.4 + (late ? gap * 0.3 : 0), z: (ti ? 1 : -1) * ((back ? 32.9 : 31.3) + (R() - 0.5) * 0.3), seed: R(), show: 0, want: 0, pic: 0, none: false });
        }
      };
      unit.forEach((U, u) => line(U, order.slice(0, 11), u)); line(rest, order.slice(11), 0);
    });
    this.studio.room(this.men.length); this.uni.uPics.value = this.studio.sheet.texture; this.uni.uDown.value = this.studio.down;
    let left = this.men.length;
    for (const m of this.men) {
      const img = new Image(), done = () => { if (--left === 0 && gen === this.gen) { this.sheet.needsUpdate = true; this.write(); } };
      img.onload = () => {
        if (gen !== this.gen) return; const k = Math.min((CELL - 4) / img.width, (CELL - 3) / img.height), w = img.width * k, h = img.height * k, cx = (m.cell % SIDE) * CELL, cy = Math.floor(m.cell / SIDE) * CELL;
        // The card is a square as wide as the picture needs, so that he is exactly his own height.
        m.small = Math.min(m.h / ((h + 2) / CELL), m.h * 1.9); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(img, cx + (CELL - w) / 2, cy + CELL - 2 - h, w, h); done();
      };
      img.onerror = done; img.src = SPRITES[m.id];
    }
    this.geometry.instanceCount = this.flat.instanceCount = this.men.length; this.group.visible = this.men.length > 0; this.write();
  }
  write() {
    const ring = (x, z) => { const E = EDGES[z < 0 ? 0 : 4]; return E.at + (x - E.ax) * E.ux + (z - E.az) * E.uz; };
    this.men.forEach((m, i) => { const s = m.pic || (m.small ?? 0); this.at.setXYZW(i, m.x, 0.02 - m.pic * 0.02, m.z, s); this.who.setXYZW(i, m.cell + (m.pic ? 0.5 : 0), m.ti, ring(m.x, m.z), m.seed); this.up.setX(i, m.show); });
    this.at.needsUpdate = this.who.needsUpdate = this.up.needsUpdate = true;
  }

  // Who is to be seen there: whoever is not in the play, once there is a picture of his model. The
  // small ones are pixel art. From the air nobody can tell, but beside the field they stood like
  // stickers among solid people, so there the benches fill up over the first plays instead.
  due(m) { return m.here && (m.pic || m.none || this.small) ? 1 : 0; }
  // Whoever is in this play leaves the line, and so does anyone hurt.
  ready(lp) {
    if (lp === this.lp || !lp?.players) return; this.lp = lp;
    const on = [new Set(), new Set()]; for (const p of lp.players) on[p.ti]?.add(p.id);
    for (const m of this.men) { m.here = !on[m.ti].has(m.id) && !lp.g?.teams?.[m.ti]?.out?.[m.id]; m.want = this.due(m); }
    this.moving = true;
  }
  // The sheet of pictures is empty again (the graphics card lost it): the small ones do until they are
  // all taken once more.
  again() { for (const m of this.men) m.pic = 0; this.late = true; this.turn = null; this.studio.drop(); this.write(); }
  // The light has changed: new pictures of everybody. The old ones do until then.
  light(look) { if (this.studio.light(look)) for (const m of this.men) m.old = !!m.pic; }
  // The next pictures. Whoever is there now comes first. It is done where a frame that takes a little longer
  // is not seen: between two plays, and never under a shot from the air (quiet). The models of the
  // next few come in meanwhile, one more sent for at each step: unpacking one takes a moment, and
  // two in the same frame would show.
  develop(dt) {
    const lp = this.lp; if (this.quiet || lp?.phase !== 'pre' || !lp.preview || (this.rest -= dt) > 0) return; this.rest = STEP;
    const S = this.studio, left = this.men.filter((m) => !m.pic && !m.none), next = left.length ? [...left.filter((m) => m.here), ...left.filter((m) => !m.here)].slice(0, AHEAD) : this.men.filter((m) => m.old);
    if (!next.length) { this.rest = 1; return; }
    const cold = next.filter((m) => !S.has(m.id)); if (cold.length) S.send(cold[this.sent++ % cold.length].id);
    const m = this.men[this.turn] ?? next.find((q) => S.has(q.id)); if (!m) return;
    this.turn = m.cell; const side = S.take(m.id, m.cell); if (side === false) return;
    if (side) m.pic = side; else m.none = !m.pic; m.old = false; this.turn = null; this.dry = 0; m.want = this.due(m); this.moving = true; this.write();
  }
  update(dt) {
    this.develop(dt); if (!this.late && this.lp && (this.dry += dt) > LATE) this.late = this.men.some((m) => m.here && !m.pic && !m.none);
    // (At either end of the shot from the air the picture is cut, so nobody is seen to come or go.)
    const small = this.quiet || this.late; if (small !== this.small) { this.small = small; for (const m of this.men) { m.want = this.due(m); if (!this.late) m.show = m.want; } this.moving = true; }
    if (!this.moving) return; let busy = false;
    this.men.forEach((m, i) => { if (m.show !== m.want) { const d = m.want - m.show, s = Math.min(Math.abs(d), dt * 3.2); m.show += Math.sign(d) * s; busy ||= m.show !== m.want; } this.up.setX(i, m.show * (2 - m.show)); });
    this.up.needsUpdate = true; this.moving = busy;
  }
}
