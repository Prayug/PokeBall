// The 3D game view. A three.js scene that draws the live play from the simulation in
// live.js: the stadium (stadium3d.js), a 3D figure for every Pokémon (figure3d.js) animated
// from what the simulation says it is doing (anim3d.js), a real 3D football, the line of
// scrimmage, the line to gain, play art and the football camera (camera3d.js).
//
// World coordinates are yards: x from the left end line (-10) to the right one (110), y up,
// z across the field. A live play's own frame (x downfield from the line, y across) maps to
// the world through world(): x_w = los + dir * x, z_w = dir * y.
import * as THREE from 'three';
import { bark, sfx, tickAudio } from './audio.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPRITE_INDEX } from './sprites3d.js';
import { PLAYERS } from './ratings.js';
import { TYPE_COLORS } from './types.js';
import { absSpot } from './engine.js';
import { Stadium, HALF_W } from './stadium3d.js';
import { CHANGE, sidesOf, venueOf } from './kits.js';
import { template, upgradeTemplate, makeFigure, disposeFigure, placeholder, rock, releaseLight, drawRelease, grown, flies } from './figure3d.js';
import { modelTemplate, makeModelFigure, disposeModelFigure, hasModel, releaseModels } from './model3d.js';
import { driveModel, bodyStyle, carryPoint } from './rigdrive.js';
import { Animator } from './anim3d.js';
import { CameraRig } from './camera3d.js';
import { bodyOf } from './body.js';
import { positionName } from './formations.js';
import { clockRun, flightAt, flightVel, SIDE as SIDE_W, isGun } from './live.js';
import { keepTrack } from './live/runs.js';
import { kickReach } from './live/kicks.js';
import { switchRanking } from './live/switching.js';
import { compileAhead, quietShaders } from './warm.js';
import { Turf } from './turf.js';

const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const RECEIVER_KEYS = ['WR1', 'WR2', 'WR3', 'TE', 'RB'];
export const ART_COLORS = ['#ffd23f', '#4fc3f7', '#ff7a59', '#c792ff', '#7fdc93'];
const LINE_SLOTS = new Set(['LT', 'LG', 'C', 'RG', 'RT', 'LE', 'DE', 'DT1', 'DT2']);
// Pre-snap stance by position: three-point on the lines, a crouch for backs and linebackers,
// a two-point for receivers, a backpedal-ready stance for the secondary.
const STANCE = { LT: 'line', LG: 'line', C: 'line', RG: 'line', RT: 'line', LE: 'line', DE: 'line', DT1: 'line', DT2: 'line',
  TE: 'line', QB: 'qb', RB: 'back', MLB: 'back', OLB: 'back', WR1: 'skill', WR2: 'skill', WR3: 'skill', CB1: 'db', CB2: 'db', CB3: 'db', FS: 'db', SS: 'db' };

// (Safari 15 has WebGL 2 but draws no round corners on a canvas: square ones there.)
if (typeof CanvasRenderingContext2D !== 'undefined') CanvasRenderingContext2D.prototype.roundRect ??= function (x, y, w, h) { this.rect(x, y, w, h); };

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    // (The ground, the stands and the crowd are drawn with shaders only WebGL 2 has. Without it the
    // flat field takes over.)
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
  } catch { return false; }
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4();
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export class Stage {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'stage';
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.ratio = this.maxRatio;
    r.setPixelRatio(this.ratio);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    quietShaders(r);
    this.renderer = r;
    this.el.appendChild(r.domElement);
    // (A graphics context lost and given back, after a driver restart or on a phone: three.js brings
    // everything back but the pictures drawn on the card itself.)
    r.domElement.addEventListener('webglcontextrestored', () => this.stadium?.reserves.again());
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.3, 1400);
    this.rig = new CameraRig(this.camera);
    this.stadium = new Stadium(this.scene, r);
    this.actors = new Map();
    this.fx = []; this.words = [];
    this.evSeen = 0;
    this.celebrate = 0;
    this.inset = 0; this.insetWant = 0;
    this.quality = 'auto';
    this.weatherFx = true;
    this.debug = false;      // position tags over everyone and the formation check
    this.showPips = true;    // team pips over heads
    this.showNames = false;  // name and position over your player all the time
    this.pace = { n: 0, slow: 0, late: 0, good: 0, wait: 2, raised: false }; // see autoScale
    this.buildOverlays();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
    this.last = performance.now();
  }

  // ---------- markers and play art ----------
  buildOverlays() {
    const S = this.scene;
    // Line of scrimmage (blue) and line to gain (yellow): thin glowing strips on the turf.
    // Bold enough to read from any camera, a little translucent so the yard lines show through.
    const lineGeo = new THREE.PlaneGeometry(0.34, HALF_W * 2 - 0.2);
    const lineMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false });
    this.losLine = new THREE.Mesh(lineGeo, lineMat('#4d8dff', 0.85));
    this.firstLine = new THREE.Mesh(lineGeo, lineMat('#ffd84a', 0.9));
    for (const l of [this.losLine, this.firstLine]) { l.rotation.x = -Math.PI / 2; l.position.y = 0.025; l.renderOrder = 2; S.add(l); }
    // The chain crew on the far sideline: the down box at the line of scrimmage (its number is
    // the down) and the stake at the line to gain.
    const pole = (h) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, h, 8), new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.6 })); m.position.y = h / 2; m.castShadow = true; return m; };
    this.downBox = new THREE.Group();
    this.downBox.add(pole(2.4));
    this.downTex = new THREE.CanvasTexture(document.createElement('canvas'));
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.5), [0, 1, 2, 3, 4, 5].map((i) => (i === 2 || i === 3 ? new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.6 }) : new THREE.MeshStandardMaterial({ color: '#ffffff', map: this.downTex, roughness: 0.6 }))));
    plate.position.y = 2.6; plate.castShadow = true; this.downBox.add(plate);
    this.stake = new THREE.Group();
    this.stake.add(pole(2.4));
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.6 }));
    flag.position.y = 2.5; this.stake.add(flag);
    for (const g of [this.downBox, this.stake]) { g.position.z = -(HALF_W + 1.6); S.add(g); }
    // Football
    this.ball = new THREE.Mesh(footballGeometry(), new THREE.MeshStandardMaterial({ map: footballTexture(), roughness: 0.5 }));
    this.ball.castShadow = true;
    this.ballSpin = 0;
    S.add(this.ball);
    // Selection ring under your player and a halo under the ball carrier.
    this.selRing = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.12, 48), new THREE.MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
    this.selRing.rotation.x = -Math.PI / 2; this.selRing.renderOrder = 3; S.add(this.selRing);
    this.selArrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 3), new THREE.MeshBasicMaterial({ color: '#ffe14d', fog: false }));
    this.selArrow.rotation.x = Math.PI; S.add(this.selArrow);
    // Player two's marker in a two-player game, in a second color.
    // The man the switch button would hand you next: a thin, turning ring in your colour.
    this.nextRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.04, 48, 1, 0, Math.PI * 2), new THREE.MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    this.nextRing.rotation.x = -Math.PI / 2; this.nextRing.renderOrder = 3; this.nextRing.visible = false; S.add(this.nextRing);
    this.selRing2 = new THREE.Mesh(this.selRing.geometry, new THREE.MeshBasicMaterial({ color: '#5fd4ff', transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
    this.selRing2.rotation.x = -Math.PI / 2; this.selRing2.renderOrder = 3; S.add(this.selRing2);
    this.selArrow2 = new THREE.Mesh(this.selArrow.geometry, new THREE.MeshBasicMaterial({ color: '#5fd4ff', fog: false }));
    this.selArrow2.rotation.x = Math.PI; S.add(this.selArrow2);
    this.carryRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.25, 48), new THREE.MeshBasicMaterial({ map: haloTexture(), color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
    this.carryRing.rotation.x = -Math.PI / 2; this.carryRing.renderOrder = 3; S.add(this.carryRing);
    // Landing spot of a pass and its flight path.
    this.target = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.85, 32), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false, fog: false }));
    this.target.rotation.x = -Math.PI / 2; this.target.position.y = 0.04; S.add(this.target);
    // Where a kickoff or a punt comes down. A unit ring (one yard across) scaled from about
    // three yards wide as it leaves the foot down to about a yard as the hang time runs out.
    // Onside kicks are a short hop, not a deep landing, so they draw nothing.
    this.kickRing = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 64), new THREE.MeshBasicMaterial({ color: '#ffb547', transparent: true, opacity: 0.9, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true }));
    this.kickRing.rotation.x = -Math.PI / 2; this.kickRing.position.y = 0.05; this.kickRing.renderOrder = 3; this.kickRing.visible = false; S.add(this.kickRing);
    this.arcPts = new Float32Array(41 * 3);
    const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.BufferAttribute(this.arcPts, 3));
    this.arc = new THREE.Line(ag, new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 0.6, gapSize: 0.45, transparent: true, opacity: 0.55, fog: false }));
    this.arc.frustumCulled = false; this.arc.visible = false; S.add(this.arc);
    // (The numbers over the receivers are the page's: see screens/targets.js.)
    // A "QB" tag over the quarterback before the snap, and a football over whoever carries it.
    this.qbMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTexture('QB'), depthTest: false, transparent: true, fog: false }));
    this.qbMark.renderOrder = 11; this.qbMark.visible = false; S.add(this.qbMark);
    this.ballMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTexture('ball'), depthTest: false, transparent: true, fog: false }));
    this.ballMark.renderOrder = 11; this.ballMark.visible = false; S.add(this.ballMark);
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, fog: false, transparent: true }));
    this.label.renderOrder = 11; this.label.visible = false; this.labelKey = '';
    S.add(this.label);
    this.art = new THREE.Group();
    S.add(this.art);
    // Developer overlay (debug mode only): collision circles, velocity, assignments, routes
    // and the ball's flight, all in one preallocated line buffer.
    this.dbgMax = 6000;
    this.dbgPos = new Float32Array(this.dbgMax * 3); this.dbgCol = new Float32Array(this.dbgMax * 3);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(this.dbgPos, 3));
    dg.setAttribute('color', new THREE.BufferAttribute(this.dbgCol, 3));
    this.dbgLines = new THREE.LineSegments(dg, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9, fog: false }));
    this.dbgLines.frustumCulled = false; this.dbgLines.renderOrder = 20; this.dbgLines.visible = false;
    S.add(this.dbgLines);
  }

  // The developer overlay for this frame.
  debugOverlay(lp) {
    const L = this.dbgLines;
    L.visible = !!this.debug && !!lp;
    if (!L.visible) return;
    const P = this.dbgPos, C = this.dbgCol;
    let n = 0;
    const seg = (x1, y1, z1, x2, y2, z2, col) => {
      if (n + 2 > this.dbgMax || !Number.isFinite(x1 + y1 + z1 + x2 + y2 + z2)) return;
      _c.set(col);
      P.set([x1, y1, z1, x2, y2, z2], n * 3);
      C.set([_c.r, _c.g, _c.b, _c.r, _c.g, _c.b], n * 3);
      n += 2;
    };
    const w1 = new THREE.Vector3(), w2 = new THREE.Vector3();
    const line = (a, b, col, h = 0.08) => { this.world(a.x, a.y, h, w1); this.world(b.x, b.y, h, w2); seg(w1.x, w1.y, w1.z, w2.x, w2.y, w2.z, col); };
    const CONTACT_COL = { APPROACHING: '#8fd3ff', ENGAGED: '#ffd23f', PUSHING: '#ff9b3d', SHEDDING: '#ff4d4d', DISENGAGED: '#c084fc' };
    for (const p of lp.players) {
      const a = this.actorOf(p);
      const cx = a ? (a.pos.x - this.los) * this.dir : p.x, cy = a ? a.pos.z * this.dir : p.y;
      const col = CONTACT_COL[p.contact] ?? (p.side === 'off' ? '#5eead4' : '#fca5a5');
      // Collision circle.
      for (let i = 0; i < 16; i++) {
        const t1 = (i / 16) * Math.PI * 2, t2 = ((i + 1) / 16) * Math.PI * 2;
        line({ x: cx + Math.cos(t1) * p.r, y: cy + Math.sin(t1) * p.r }, { x: cx + Math.cos(t2) * p.r, y: cy + Math.sin(t2) * p.r }, col, 0.06);
      }
      // Velocity (half a second ahead) and facing.
      line({ x: cx, y: cy }, { x: cx + p.vx * 0.5, y: cy + p.vy * 0.5 }, '#ffffff', 0.1);
      line({ x: cx, y: cy }, { x: cx + p.fx * p.r * 1.3, y: cy + p.fy * p.r * 1.3 }, '#facc15', 0.12);
      // Assignment: the man he is blocking, rushing, covering or chasing.
      const t = p.tgt ?? p.aim ?? p.pick ?? p.man;
      if (t && lp.phase === 'live') line({ x: cx, y: cy }, t, p.side === 'off' ? '#22d3ee' : '#f472b6', 0.14);
      // The rest of his route.
      if (p.route && p.role === 'route') {
        let prev = { x: cx, y: cy };
        for (let i = p.wp ?? 0; i < p.route.length; i++) { const w = p.route[i]; line(prev, w, '#a3e635', 0.05); prev = w; }
      }
    }
    // Ball flight.
    const F = lp.thrown;
    if (F && lp.ball.state === 'air') {
      let prev = flightAt(F, 0);
      for (let i = 1; i <= 24; i++) {
        const at = flightAt(F, (i / 24) * F.T);
        this.world(prev.x, prev.y, prev.z, w1); this.world(at.x, at.y, at.z, w2);
        seg(w1.x, w1.y, w1.z, w2.x, w2.y, w2.z, '#ffffff');
        prev = at;
      }
    }
    // Line of scrimmage spot for this play's result.
    if (lp.spotX != null) line({ x: lp.spotX, y: -SIDE_W }, { x: lp.spotX, y: SIDE_W }, '#ef4444', 0.05);
    L.geometry.setDrawRange(0, n);
    L.geometry.attributes.position.needsUpdate = true;
    L.geometry.attributes.color.needsUpdate = true;
  }

  // ---------- play ----------
  setPlay(lp) {
    if (lp !== this.lp) { this.evSeen = 0; this.celebrate = 0; this.releasePos = null; this.airOff = null; this.spike = this.spikeAt = null; this.prevHolder = undefined; this.clearFlags(); }
    this.lp = lp;
    if (!lp) return;
    const g = lp.g;
    // Your camera always faces the way your team attacks (behind the offense, or behind your
    // defense looking back at it), so the end-zone wordmarks are turned to read from there.
    this.stadium.paint(g.teams, lp.user == null ? 0 : lp.user === 0 ? 1 : -1);
    this.stadium.setVenue(venueOf(g));
    this.stadium.setWeather(g.weather, this.weatherFx);
    // (The rest of both teams too, so a substitute is there when he runs on.)
    for (const t of g.teams) for (const id of t.roster ?? []) if (!hasModel(id)) standIn(id);
    this.dir = lp.o === 0 ? 1 : -1;
    const los0 = this.los;
    this.los = absSpot(lp.o, lp.spot);
    // Whose side the camera stands on: behind your own team, so on defense (or receiving a
    // kick) it looks back at the offense coming toward you, Madden style. Watching the AI, or
    // two players on one screen, it stays behind the offense. When that side changes, or the
    // ball moves a long way (a score, a kick, a turnover), the camera cuts instead of flying
    // across the stadium.
    // A field goal or a try is always shot from behind the kicker, whichever side you are on:
    // the kick and the posts are the play, and from behind the defense they are a speck at
    // the far end of the field.
    const fgKick = lp.kick && !lp.kick.ko && !lp.kick.punt;
    const view = lp.user != null && !lp.p2 && lp.user === lp.d && !fgKick ? -this.dir : this.dir;
    if (this.view != null && (view !== this.view || Math.abs(this.los - los0) > 30)) this.snapNext = true;
    this.view = view;
    // (Kickoffs and extra points have no line to gain.)
    const toGo = !lp.kick?.ko && lp.kind !== 'xp' && lp.spot + g.toGo < 100 ? absSpot(lp.o, lp.spot + g.toGo) : null;
    this.losLine.position.x = this.los;
    this.firstLine.visible = toGo != null;
    if (toGo != null) this.firstLine.position.x = toGo;
    if (this.downShown !== g.down) {
      this.downShown = g.down;
      const c = this.downTex.image; c.width = 64; c.height = 64;
      const x = c.getContext('2d'); x.fillStyle = '#ff7a1a'; x.fillRect(0, 0, 64, 64);
      x.fillStyle = '#ffffff'; x.font = '800 52px "Barlow Condensed", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(g.down ?? 1), 32, 35);
      this.downTex.colorSpace = THREE.SRGBColorSpace; this.downTex.needsUpdate = true;
    }
    const stamp = performance.now();
    this.kit = teamKit(g.teams);
    for (const p of lp.players) this.actorFor(p, { ...g.teams[p.ti], color: this.kit[p.ti] }).seen = stamp;
    for (const [k, a] of this.actors) if (a.seen !== stamp) this.removeActor(k);
    // Another game: the last opponent's models are let go of.
    const squads = g.teams.map((t) => (t.roster ?? []).join()).join('|');
    if (this.squads && squads !== this.squads) { releaseModels(new Set([...g.teams.flatMap((t) => t.roster ?? []), ...lp.players.map((p) => p.id)])); this.shown = null; }
    this.squads = squads;
    for (const a of this.actors.values()) { a.act = null; if (this.gameState !== 'PLAY_RESULT') a.fallWant = 0; a.flash = 0; }
    this.prevPhase = lp.phase;
    this.drawArt();
  }

  world(x, y, h = 0, out = new THREE.Vector3()) { return out.set(this.los + this.dir * x, h, y * this.dir); }
  actorOf(p) { return p ? this.actors.get(`${p.ti}:${p.id}`) : null; }
  // The player drawn under a point on the screen (client pixels), among those `ok` accepts: the
  // nearest by his body's middle, within his drawn size (and a little slack for small ones).
  playerAt(cx, cy, ok = () => true) {
    const lp = this.lp, el = this.renderer.domElement;
    if (!lp) return null;
    const R = el.getBoundingClientRect();
    let best = null, bd = Infinity;
    for (const p of lp.players) {
      const a = this.actorOf(p);
      if (!a?.root.visible || !ok(p)) continue;
      const h = a.fig?.template.height ?? a.body.height ?? 2;
      _v.set(a.pos.x, h * 0.5, a.pos.z).project(this.camera);
      if (_v.z > 1) continue;
      const sx = R.left + (_v.x + 1) / 2 * R.width, sy = R.top + (1 - _v.y) / 2 * R.height;
      // His drawn half-height in pixels: the distance to the top of his head.
      _v2.set(a.pos.x, h, a.pos.z).project(this.camera);
      const half = Math.abs((1 - _v2.y) / 2 * R.height + R.top - sy);
      const d = Math.hypot(cx - sx, cy - sy);
      if (d < Math.max(half * 1.15, 22) && d < bd) { bd = d; best = p; }
    }
    return best;
  }

  actorFor(p, team) {
    const key = `${p.ti}:${p.id}`;
    const old = this.actors.get(key);
    if (old && old.color === team.color) {
      // The same Pokémon on the other side of the ball (they play both ways): his ring and pip
      // change with him, whole for the offense and dashed for the defense.
      if (old.side !== p.side) {
        old.side = p.side;
        old.base.geometry = p.side === 'off' ? BASE_OFF_GEO : BASE_DEF_GEO;
        old.ring.material.map?.dispose(); old.ring.material.map = pipTexture(p.side === 'off');
      }
      return old;
    }
    if (old) this.removeActor(key);
    const body = bodyOf(p.id);
    const root = new THREE.Group();
    // Team marks, kept small: a team-colored pip over the head (a diamond for the offense, a
    // chevron for the defense) and a contact shadow tinted with the team color. No rings
    // under everyone; only your player and the ball carrier get one.
    const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: pipTexture(p.side === 'off'), color: team.color, depthTest: false, transparent: true, fog: false }));
    ring.renderOrder = 9; ring.scale.set(0.42, 0.42, 1);
    const blob = new THREE.Mesh(BLOB_GEO, new THREE.MeshBasicMaterial({ map: blobTexture(), color: '#0b120d', transparent: true, depthWrite: false, opacity: 0.85 }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; blob.scale.setScalar(body.r * 1.5);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: slotTexture(p.slot, team.color), depthTest: false, transparent: true, fog: false }));
    tag.renderOrder = 12; tag.visible = false; tag.scale.set(1.3, 0.55, 1);
    // A thin team-colored ring on the turf: whole for the offense, broken into dashes for the
    // defense, so the two sides read apart even when their Pokémon share colors.
    const base = new THREE.Mesh(p.side === 'off' ? BASE_OFF_GEO : BASE_DEF_GEO, new THREE.MeshBasicMaterial({ color: team.color, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
    base.rotation.x = -Math.PI / 2; base.position.y = 0.035; base.renderOrder = 2; base.visible = false;
    this.scene.add(root, ring, blob, tag, base);
    const a = { key, id: p.id, root, ring, blob, tag, base, tagText: p.slot, side: p.side, body, color: team.color, fig: null, ph: null, version: -1,
      anim: null, yaw: p.side === 'off' ? Math.PI / 2 * this.dirOr(1) : -Math.PI / 2 * this.dirOr(1), yawInit: false, turn: 0,
      act: null, fallWant: 0, fallDir: null, flash: 0, flier: flies(p.id), seen: 0, pos: new THREE.Vector3() };
    a.anim = new Animator(null, (p.id * 0.618) % 1);
    this.actors.set(key, a);
    return a;
  }

  dirOr(d) { return this.dir ?? d; }

  removeActor(key) {
    const a = this.actors.get(key);
    if (!a) return;
    this.dropFigure(a);
    if (a.next) { if (this.warming === a.next) this.warming = null; disposeModelFigure(a.next.fig); }
    for (const o of [a.root, a.ring, a.blob, a.tag, a.base]) { this.scene.remove(o); o.material?.map?.dispose?.(); o.material?.dispose?.(); }
    this.actors.delete(key);
  }

  // Swap in the species' figure once it is built (or rebuilt with its back view).
  syncFigure(a) {
    // A real model when the species has one. Until it is here he is in his Poké Ball.
    const closed = () => { if (!a.fig && !a.ph) { a.ph = placeholder(); a.root.add(a.ph); } };
    if (hasModel(a.id)) {
      if (a.fig?.model) return;
      const M = modelTemplate(a.id);
      if (M.ready) {
        // Its shaders are made ready in the background first (warm.js).
        if (!a.next) {
          const n = a.next = { fig: makeModelFigure(M), ready: false };
          // (One that has been drawn on this ground has everything on the graphics card already.)
          if (this.compiled && this.shown?.has(M)) n.ready = n.drawn = true;
          else compileAhead(this.renderer, n.fig.group, this.camera, this.scene).then(() => { n.ready = true; });
        }
        if (!a.next.ready || !this.drawnAhead(a) || this.sealed || this.last < (a.outAt ?? 0)) return closed();
        const out = !!a.ph;
        this.dropFigure(a);
        a.fig = a.next.fig; a.next = null;
        a.root.add(a.fig.group);
        a.anim.setFigure(a.fig);
        a.anim.style = a.style = this.styleOf(a);
        a.version = -1;
        if (out) this.letOut(a);
        return;
      }
      // A download that drags on or fails brings out the figure built from his sprite, so there
      // is always a Pokémon to see. (Building those takes as long as loading the models does, so
      // not before it is needed.)
      a.asked ??= this.last;
      if (!M.failed && this.last - a.asked < (this.slow ? LATE / 6 : LATE)) return closed();
      if (!M.failed) this.slow = true; // (on a line this slow, no such patience with the next ones)
    }
    const T = standIn(a.id);
    const strip = bank.strips[a.id];
    if (strip && !T.hasBack) upgradeTemplate(a.id, strip);
    if (!T.ready) return closed();
    if (a.version === T.version) return;
    this.dropFigure(a);
    a.fig = makeFigure(T);
    a.fig.mesh.material = a.fig.mesh.material.clone();
    a.root.add(a.fig.group);
    a.anim.setFigure(a.fig);
    a.version = T.version;
  }


  // Drawn once while he is still in his ball, too small to see: the first time a model is drawn all
  // of it goes to the graphics card, and that is not to happen just as he comes out. One at a time.
  drawnAhead(a) {
    const n = a.next, g = n.fig.group;
    if (n.drawn) return true;
    if (n.at == null) {
      if (this.warming && this.warming !== n) return false;
      this.warming = n; n.at = this.pictures ?? 0; n.scale = g.scale.x;
      g.scale.setScalar(1e-3); a.root.add(g);
      return false;
    }
    if ((this.pictures ?? 0) === n.at) return false;
    a.root.remove(g); g.scale.setScalar(n.scale);
    this.warming = null;
    (this.shown ??= new Set()).add(n.fig.template);
    return n.drawn = true;
  }

  // Out of his Poké Ball: a flash of light, and he grows out of it.
  letOut(a) {
    if (reduceMotion) return;
    if (a.outAt) { sfx('release'); a.outAt = 0; }
    a.grow = 0;
    const h = a.fig.template.height, m = releaseLight();
    m.position.set(a.pos.x, h * 0.45, a.pos.z);
    this.addFx(m, 0.45, (u) => drawRelease(m, h, u), () => m.material.dispose());
    this.burst(a.pos, '#ffffff', 0.7);
  }

  // As a game opens everyone waits in his ball until the picture is on the field, and then they
  // come out one after another, from the middle of it outward.
  seal() { if (!reduceMotion) this.sealed = performance.now(); }
  unseal() {
    if (!this.sealed) return;
    this.sealed = 0;
    [...(this.lp?.players ?? [])].sort((p, q) => Math.abs(p.y) - Math.abs(q.y)).forEach((p, i) => { const a = this.actorOf(p); if (a && !a.fig) a.outAt = this.last + 150 + i * 42; });
  }

  // How much of the picture is ready to be looked at, 0 to 1: the stadium and everyone on the field.
  get loaded() {
    const P = this.lp?.players ?? [];
    let n = this.compiled ? 4 : 0;
    for (const p of P) { const a = this.actorOf(p); if (a?.fig || a?.next?.drawn) n++; }
    return P.length ? n / (P.length + 4) : 0;
  }

  // Is this stadium in the picture yet?
  get drawn() { return this.compiled === true && !this.stadium.fresh; }

  // The first picture waits for the stadium's shaders, and so does the first of a ground built
  // for a later game.
  draw() {
    if (this.compiled && this.stadium.fresh) { this.stadium.fresh = false; this.compiled = null; this.shown = null; }
    if (this.compiled) { this.renderer.render(this.scene, this.camera); this.pictures = (this.pictures ?? 0) + 1; return; }
    if (this.compiled == null) { this.compiled = false; compileAhead(this.renderer, this.scene, this.camera).then(() => { this.compiled = true; }); }
  }

  // How a species moves, from its model (rigdrive.bodyStyle).
  styleOf(a) { return bodyStyle(a.id, a.fig); }

  dropFigure(a) {
    if (a.ph) { a.root.remove(a.ph); a.ph = null; }
    if (!a.fig) return;
    if (a.fig.model) disposeModelFigure(a.fig);
    else { disposeFigure(a.fig); a.fig.mesh.material.dispose(); }
    a.fig = null;
  }

  // Which clip a model plays and how its skeleton is posed: see rigdrive.js.
  modelClip(a, s, dt) { driveModel(a.fig, a.anim, s, dt); }

  // ---------- pre-snap play art ----------
  drawArt() {
    const G = this.art;
    while (G.children.length) { const c = G.children.pop(); c.geometry.dispose(); c.material.dispose(); }
    const lp = this.lp;
    // Two players share the screen: the offense's routes would give the play away.
    if (!lp || lp.preview || lp.user == null || lp.p2) return;
    // (Nor is a kick a coverage: lines from man to man across the field would mean nothing.)
    if (lp.kick) return;
    const W = (x, y) => this.world(x, y, 0.05);
    // From the low cameras behind the play a stroke of one width would be a road at the lens and a
    // thread at the far end: it widens with distance, so it looks the same weight all the way.
    const x0 = this.world(0, 0).x, up = this.view ?? this.dir, back = up === this.dir ? 19 : 27, low = this.rig.mode === 'gameplay' || this.rig.mode === 'player';
    const wide = low ? (v) => clampN(Math.max(0.3, 1 + ((v.x - x0) * up) / back) ** 0.85, 0.45, 2) : null;
    // Every mark is a bright stroke on a dark edge, so it reads on the green from any camera.
    const add = (pts, width, color, opacity, end) => {
      G.add(ribbon(pts, width + 0.16, '#06140c', opacity * 0.55, end, 0.04, wide));
      G.add(ribbon(pts, width, color, opacity, end, 0, wide));
    };
    if (lp.user === lp.o) {
      if (lp.kind === 'pass') {
        RECEIVER_KEYS.forEach((k, i) => {
          const p = lp.off[k];
          if (!p) return;
          if (p.role === 'stalk' && p.assign) { add([W(p.home.x, p.home.y), W((p.home.x + p.assign.home.x) / 2, (p.home.y + p.assign.home.y) / 2)], 0.16, '#cfd8e3', 0.8, 'bar'); return; }
          if (p.role === 'passblock' || !p.route) { add([W(p.home.x, p.home.y), W(p.home.x - 1.4, p.home.y * 0.8)], 0.16, '#cfd8e3', 0.75, 'bar'); return; }
          const pts = [W(p.home.x, p.home.y)];
          for (const w of p.route) if (w.x != null) pts.push(W(w.x, w.y));
          if (pts.length > 1) add(pts, 0.3, ART_COLORS[i], 0.92, p.route[p.route.length - 1]?.stop ? 'bar' : 'arrow');
        });
      } else {
        // Run: the carrier's track (the one he runs, see live/runs.js), the pullers' paths and the
        // lead blockers'.
        const c = lp.carrier ?? lp.off.RB, hole = lp.holeY ?? 0;
        const track = c?.track ?? (lp.play.dir === 'sneak' ? [{ x: 3, y: 0 }] : null);
        if (c && track) add([W(c.home.x, c.home.y), ...track.map((w) => W(w.x, w.y))], 0.42, '#ffd23f', 0.92, 'arrow');
        if (lp.play.dir === 'read' && lp.off.QB) add([W(lp.off.QB.home.x, lp.off.QB.home.y), ...keepTrack(lp).map((w) => W(w.x, w.y))], 0.24, '#ffd23f', 0.6, 'arrow');
        for (const b of Object.values(lp.off)) {
          const to = b.assign ? W(Math.min(1.5, b.assign.home.x - 0.6), b.assign.home.y) : W(1.5, hole * 0.95);
          if (b.pull) add([W(b.home.x, b.home.y), ...b.pull.path.map((w) => W(w.x, w.y)), to], 0.2, '#ffffff', 0.85, 'bar');
          else if (b.role === 'lead') add([W(b.home.x, b.home.y), to], 0.2, '#ffffff', 0.85, 'bar');
        }
        for (const k of ['LT', 'LG', 'C', 'RG', 'RT', 'TE']) {
          const b = lp.off[k];
          if (!b?.assign || b.pull) continue;
          const d = b.assign;
          const to = { x: (b.home.x + d.home.x) / 2 + 0.3, y: (b.home.y + d.home.y) / 2 };
          add([W(b.home.x, b.home.y), W(to.x, to.y)], 0.16, '#cfd8e3', 0.8, 'bar');
        }
      }
    } else {
      // Defense: zones as soft discs, man assignments as thin lines, rushers as arrows.
      for (const p of Object.values(lp.def)) {
        if (p.zone) {
          const z = p.zone;
          const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: z.x >= 15 ? '#4fc3f7' : '#ffd23f', transparent: true, opacity: 0.2, depthWrite: false, fog: false }));
          disc.rotation.x = -Math.PI / 2; disc.position.copy(W(z.x, z.y)); disc.scale.set(z.r * 0.85, z.r * 0.6, 1); disc.position.y = 0.035;
          G.add(disc);
          add([W(p.home.x, p.home.y), W(z.x, z.y)], 0.16, z.x >= 15 ? '#4fc3f7' : '#ffd23f', 0.85, 'bar');
        } else if (p.man?.home && !lp.kick) {
          // (Covering a kick he goes where the ball does: nothing to draw.)
          add([W(p.home.x, p.home.y), W(p.man.home.x + 0.5, p.man.home.y)], 0.14, '#ff9d7a', 0.85, 'bar');
        } else if (p.role === 'rush') {
          const blitz = !LINE_SLOTS.has(p.slot);
          add([W(p.home.x, p.home.y), W(-2.5, p.home.y * 0.5)], blitz ? 0.3 : 0.18, blitz ? '#ff5a4f' : '#f0c4bd', blitz ? 0.95 : 0.75, 'arrow');
        }
      }
    }
  }

  // ---------- events ----------
  readEvents(lp, t) {
    if (!reduceMotion) (this.turf ??= new Turf(this.renderer, this.scene, this.camera)).step(t);
    while (this.evSeen < lp.events.length) {
      const e = lp.events[this.evSeen++];
      const a = this.actorOf(e.who), b = this.actorOf(e.other);
      switch (e.kind) {
        case 'snap': sfx('snap'); break;
        case 'throw':
          sfx('throw');
          // The ball leaves from where it is drawn right now: the passer's hand.
          if (a) { this.releasePos = this.ball.position.clone(); this.airOff = null; }
          break;
        case 'catch': case 'int':
          if (a) { a.act = { kind: 'secure', t0: t, dur: 0.45 }; a.flash = 0.5; this.burst(a.pos, e.kind === 'int' ? '#ff7a59' : '#ffffff', 0.8); }
          sfx('catch');
          // (The crowd's reaction, for whichever side it cheers, is the booth's: screens/booth.js.)
          if (e.kind === 'int') { this.stadium.cheer(0.7, e.who?.ti, e.who?.id); this.rig.shake = Math.max(this.rig.shake, 0.15); }
          break;
        case 'handoff': if (a) a.act = { kind: 'secure', t0: t, dur: 0.35 }; break;
        case 'broken':
          if (b) {
            const hard = e.how === 'truck' || /trucks/.test(e.text ?? '');
            b.act = { kind: 'whiff', t0: t, dur: hard ? 1.0 : 0.8 };
            b.fallDir = this.localDir(b, a ? b.pos.x - a.pos.x : 1, a ? b.pos.z - a.pos.z : 0, hard ? 1 : -1);
            b.flash = hard ? 0.5 : 0.2;
            if (hard) this.rig.shake = Math.max(this.rig.shake, 0.3);
            sfx(hard ? 'bighit' : /jukes|spins/.test(e.text ?? '') ? 'juke' : 'hit');
            if (a) this.burst(a.pos.clone().lerp(b.pos, 0.5), hard ? '#ffd23f' : '#ffffff', hard ? 1.1 : 0.7);
          }
          break;
        case 'contact':
          // The hit itself: the carrier is driven the way the tackler was moving into him.
          if (b) { const dx = a ? b.pos.x - a.pos.x : 1, dz = a ? b.pos.z - a.pos.z : 0; b.fallDir = this.localDir(b, dx, dz, 1); b.flash = 0.35; }
          // Both bodies take the hit, the lighter one more: a jolt back from the contact
          // (the tackler braces and gives a little, the carrier is rocked off balance).
          if (a && b) {
            const ma = a.body.kg ?? 60, mb = b.body.kg ?? 60, share = ma / (ma + mb);
            b.act = { kind: 'impact', t0: t, dur: 0.35, k: 0.5 + share };
            a.act = { kind: 'impact', t0: t, dur: 0.3, k: 0.3 + (1 - share) * 0.9, brace: true };
          }
          if (a && b) this.burst(b.pos.clone().lerp(a.pos, 0.4), '#ffffff', 0.8);
          this.rig.shake = Math.max(this.rig.shake, 0.12);
          sfx('hit');
          break;
        case 'bighit':
          // A tackler arriving with far more momentum than the carrier: a heavier jolt, the
          // crowd reacts. Follows the contact event of the same hit.
          if (a && b) this.burst(b.pos.clone().lerp(a.pos, 0.4), '#ffd23f', 1.2);
          if (b) b.flash = 0.55;
          this.rig.shake = Math.max(this.rig.shake, 0.28);
          this.stadium.cheer(0.45, e.who?.ti, e.who?.id);
          sfx('bighit');
          break;
        case 'oob':
          // A throw out of bounds: the ball skips off the turf past the line.
          this.dust(this.ball.position, 0.4, 0.4);
          break;
        case 'tackle': case 'sack':
          // The whistle: the pair is on the turf, and the turf takes the weight. Dust runs out from
          // under them, more of it and with a harder shake the heavier they are.
          if (a && b && e.kind === 'sack') this.burst(b.pos.clone().lerp(a.pos, 0.4), '#ff7a59', 1.1);
          if (a && b) {
            const kg = (a.body.kg ?? 60) + (b.body.kg ?? 60), dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, l = Math.hypot(dx, dz) || 1;
            this.turf?.land(b.pos.clone().lerp(a.pos, 0.35), kg, (dx / l) * 3, (dz / l) * 3);
            this.rig.shake = Math.max(this.rig.shake, clampN(Math.log(kg / 60) * 0.075, 0.04, 0.26));
            sfx(kg > 300 ? 'bighit' : 'hit');
          }
          this.rig.shake = Math.max(this.rig.shake, e.kind === 'sack' ? 0.22 : 0.1);
          if (e.kind === 'sack') { this.stadium.cheer(0.6, e.who?.ti, e.who?.id); sfx('bighit'); }
          break;
        case 'flag':
          // An official's yellow flag lands by the foul and stays down until the next play.
          sfx('whistle');
          this.dropFlag(a?.pos ?? this.ball.position);
          break;
        case 'incomplete': if (a) a.act = { kind: 'miss', t0: t, dur: 0.7 }; break;
        case 'typefx': this.typeFx(a, b, e.fx, e.type); break;
        case 'power':
          // A power changed the play: its name bursts over the player in his type colour.
          if (a && e.who?.power) {
            const col = e.who.power.color;
            this.burst(a.pos, col, 1.4); this.burst(a.pos, '#ffffff', 0.7);
            a.flash = Math.max(a.flash ?? 0, 0.5);
            this.floatText(a.pos, `${e.text.toUpperCase()}!`, col, 1.4);
            sfx('power');
          }
          break;
        case 'slip':
          if (a) { a.flash = 0.25; this.dust(a.pos, 0.5, 0.5); this.dust(a.pos, -0.5, 0.3); }
          break;
        default: break;
      }
    }
  }

  // A world direction as the [x, z] components in an actor's own frame.
  localDir(a, wx, wz, sign) {
    const l = Math.hypot(wx, wz) || 1;
    wx = (wx / l) * sign; wz = (wz / l) * sign;
    const c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    return [wx * c - wz * s, wx * s + wz * c];
  }

  // ---------- per frame ----------
  // alpha: how far the game loop is between the last two fixed simulation steps (0..1). Every
  // body and the ball are drawn at that point between their previous and current positions,
  // so motion is smooth at any frame rate without the renderer inventing any of it.
  frame(now = performance.now(), alpha = 1) {
    this.alpha = clampN(alpha, 0, 1);
    const dtRaw = (now - this.last) / 1000;
    // Animation keeps real time down to 10 frames a second, like the simulation does, so legs
    // and clips never fall behind the bodies they belong to on a slow device.
    const dt = Math.min(0.1, dtRaw);
    this.last = now;
    this.autoScale(dtRaw);
    // (Time spent in another tab is not time a model has taken.)
    if (dtRaw > 1) for (const a of this.actors.values()) if (a.asked != null) a.asked += dtRaw * 1000;
    const t = now / 1000;
    const lp = this.lp;
    this.updateFx(t, dt);
    tickAudio(dt);
    if (lp) {
      // (A replay runs on a copy of the game as it was before the play: the boards stay with the real one.)
      const again = lp.preview && lp.phase !== 'pre' && !lp.after?.final, g = again ? this.game ?? lp.g : (this.game = lp.g);
      this.stadium.watch(lp, this.los, this.dir, this.ball.position, g); this.stadium.setBoard(g, now, lp.preview ? 0 : clockRun(lp));
    }
    if (!lp) { this.kickRing.visible = false; this.stadium.update(t, dt, this.rig.look); this.chains(); if (this.blimp) this.blimpShot(now); this.draw(); return; }
    const pre = lp.phase === 'pre';
    // (Whatever happens, nobody plays football from inside a ball.)
    if (this.sealed && (!pre || now - this.sealed > 20000)) this.unseal();
    this.art.visible = pre;
    this.readEvents(lp, t);
    // Every dead ball gets the whistle, however it ended.
    if (lp.phase === 'dead' && this.whistled !== lp) { this.whistled = lp; sfx('whistle'); }
    // Over the line, and a score, are not always the same: the ground goes by what the officials
    // gave (lp.scored, see commitPlay in live3d.js). A ball they spot short gets a rise and a groan.
    // In a replay the stands rise again, and nothing goes up; but a touchdown the booth gives at the
    // end of its look (lp.given, see the replay in live3d.js) gets everything a touchdown gets.
    const over = lp.phase === 'dead', crossed = over && lp.end?.how === 'td', td = over && (lp.scored ?? crossed), won = td && !!lp.after?.final, show = td && (!lp.preview || won || !!lp.given);
    if ((td || (crossed && !lp.preview)) && !this.celebrate) {
      this.celebrate = t;
      const by = lp.carrier;
      if (show) this.stadium.cheer(1, by?.ti, by?.id, won && by ? { word: 'Victory', at: this.world(by.x, by.y), stay: true } : lp.scored === 'two' ? { word: 'Two points' } : undefined);
      else if (td) this.stadium.cheer(0.9, by?.ti); else this.stadium.waveOff(by?.ti);
    }
    // A beat after a big play the picture cuts to the one who made it (see heroShot), and for a
    // touchdown the confetti goes up.
    if (this.hero?.lp !== lp) {
      const star = !reduceMotion && lp.phase === 'dead' ? this.starOf(lp) : null;
      this.hero = star ? { lp, p: star, t0: t + (won ? -0.01 : td || lp.kick ? 0.55 : 0.35) } : null;
    }
    this.heroNow = !!this.hero && t > this.hero.t0;
    // (Once for a touchdown; the winners of a game stand in it for a while.)
    if (show && lp.carrier && t - this.celebrate > 0.55 && (this.partied !== lp || (won && t > this.partyAt && t - this.celebrate < 9))) { this.partied = lp; this.partyAt = t + 1.7; this.confetti(this.actorOf(lp.carrier)?.pos, lp.g.teams[lp.carrier.ti].color); }
    // The cadence clock: seconds since both teams were set. The quarterback's calls and the
    // line's reactions to them run off it (see Animator.apply).
    const cad0 = this.cadenceLp === lp ? this.cadence ?? 0 : 0;
    this.cadence = lp.phase === 'pre' && lp.set ? (this.cadenceLp === lp ? (this.cadence ?? 0) + dt : 0) : 0;
    this.cadenceLp = lp;
    // The quarterback's calls, on the beat the line dips to (see Animator): "Set!", then "Hut!".
    if (lp.phase === 'pre' && lp.set && !lp.preview && !lp.kick && this.cadence > 1) {
      const beat = Math.floor((this.cadence - 1) / 1.4), was = cad0 > 1 ? Math.floor((cad0 - 1) / 1.4) : -1;
      if (beat !== was) bark(beat === 0 ? 'set' : beat % 3 === 1 ? 'blue' : 'hut', 0.8);
    }
    let held = null;
    const obstacles = this.obstacles ?? (this.obstacles = []);
    obstacles.length = 0;
    for (const p of lp.players) {
      const a = this.actorOf(p);
      if (!a) continue;
      this.syncFigure(a);
      const k = this.alpha;
      this.world((p.px ?? p.x) + (p.x - (p.px ?? p.x)) * k, (p.py ?? p.y) + (p.y - (p.py ?? p.y)) * k, 0, a.pos);
      // Facing comes from the simulation (which turns each player at its own rate); the
      // renderer only interpolates it.
      const hero = this.heroNow && a.faceTo != null && p === this.hero.p;
      const want = hero ? a.faceTo : Math.atan2(p.fx * this.dir, p.fy * this.dir);
      if (!a.yawInit || reduceMotion) { a.yaw = want; a.yawInit = true; }
      const d = angDiff(a.yaw, want);
      const step = d * (1 - Math.exp(-dt * (hero ? 7 : 30)));
      a.yaw += step;
      a.turn = a.turn * 0.8 + (dt > 0 ? step / dt : 0) * 0.2;
      const s = this.situation(lp, p, a, t, crossed);
      // (Hit in the air, he is on the turf at once for the simulation: he is drawn falling to it.)
      a.drop = p.jump != null ? 0 : (a.drop ?? 0) + 12 * dt;
      s.jumpZ = a.up = Math.max(s.jumpZ, (a.up ?? 0) - a.drop * dt);
      const T = a.fig?.template;
      s.height = T?.height ?? a.body.height;
      s.shortLegs = T?.rig ? T.rig.legTop / T.px < 0.22 : false;
      if (a.fig) a.anim.update(dt, s);
      if (a.fig?.model) {
        // Where the ball is, relative to where the body faces: the head turns to follow it.
        const bp = this.ball.position;
        s.look = lp.ball.state === 'held' && lp.ball.holder === p ? 0 : angDiff(a.yaw, Math.atan2(bp.x - a.pos.x, bp.z - a.pos.z));
        this.modelClip(a, s, dt);
      }
      // Sprinting (the player you control, or the ball carrier): turf kicked up behind.
      if (s.sprint && a.anim.moving && (p === lp.control || p === lp.p2?.control || p === lp.carrier) && lp.phase === 'live') {
        a.dustT = (a.dustT ?? 0) - dt;
        if (a.dustT <= 0) { a.dustT = 0.07; this.dust(a.pos, p.vx * this.dir, p.vy * this.dir); }
      }
      a.root.position.copy(a.pos);
      // A lineman too wide for his spot is drawn smaller there (formations.js slotFit).
      const fit = p.fit ?? 1;
      if (a.grow < 1) a.grow = Math.min(1, a.grow + dt / 0.32);
      const size = fit * grown(a.grow ?? 1);
      if (a.root.scale.x !== size) a.root.scale.setScalar(size);
      a.root.rotation.y = a.yaw + (a.fig ? a.anim.yawOffset : 0);
      if (a.ph) a.ph.rotation.z = reduceMotion ? 0 : rock(t, a.id);
      // Flash on contact: a quick white glow.
      a.flash = Math.max(0, a.flash - dt * 2);
      if (a.fig && !a.fig.model) { const m = a.fig.mesh.material; m.emissive.setScalar(a.flash * 0.6); }
      // Team pip over the head, contact shadow on the turf, position tag in debug view.
      const lift = a.fig ? a.anim.lift : 0;
      const top = (a.fig?.template.height ?? a.body.height) * fit + Math.max(0, lift);
      a.ring.position.set(a.pos.x, top + 0.45, a.pos.z);
      const ps = clampN(this.camera.position.distanceTo(a.ring.position) * 0.011, 0.26, 0.6);
      a.ring.scale.set(ps, ps, 1);
      // Position labels: in the tactical view (where they read like a coaching diagram) and
      // in the debug view, named by what the formation has the player doing.
      const tactical = this.rig.mode === 'tactical';
      a.tag.visible = this.debug || (tactical && !(lp.phase === 'dead' && a.fallWant));
      if (a.tag.visible) {
        const name = positionName(lp, p);
        if (name !== a.tagText) { a.tagText = name; a.tag.material.map?.dispose(); a.tag.material.map = slotTexture(name, a.color); a.tag.material.needsUpdate = true; }
        a.tag.position.set(a.pos.x, top + 0.75, a.pos.z);
        const ts = clampN(this.camera.position.distanceTo(a.tag.position) * (tactical ? 0.022 : 0.013), 0.32, tactical ? 1.6 : 0.8);
        a.tag.scale.set(ts * 2.3, ts, 1);
      }
      // Team rings on the turf: before the snap, in the tactical view, or always if chosen.
      a.base.visible = !!a.fig && (pre || tactical || this.showPips) && !(lp.phase === 'dead' && a.fallWant) && lp.control !== p && lp.p2?.control !== p;
      if (a.base.visible) {
        // Its size on screen is capped: a disc on the turf right under the lens (the safety
        // nearest a camera behind the defense) would otherwise fill the bottom of the frame.
        a.base.position.set(a.pos.x, 0.035, a.pos.z);
        const cd = this.camera.position.distanceTo(a.base.position);
        a.base.scale.setScalar(Math.min(a.body.r * 1.55, cd * 0.05));
        a.base.material.opacity = (pre ? 0.6 : 0.4) * clampN((cd - 3) / 5, 0, 1);
      }
      a.blob.position.set(a.pos.x, 0.02, a.pos.z);
      const sh = 1 / (1 + lift * 0.9);
      a.blob.scale.setScalar(a.body.r * 1.6 * (0.7 + sh * 0.3));
      a.blob.material.opacity = 0.85 * sh;
      a.ring.visible = false;
      if (lp.ball.state === 'held' && lp.ball.holder === p) held = a;
      obstacles.push({ x: a.pos.x, z: a.pos.z, r: a.body.r, h: s.height + lift });
    }
    this.placeBall(lp, held, t, dt);
    this.debugOverlay(lp);
    // Camera: a wider lens while the player you control sprints.
    const kickWant = lp.phase === 'live' && lp.control?.sprinting ? 1 : 0;
    this.rig.kick = (this.rig.kick ?? 0) + (kickWant - (this.rig.kick ?? 0)) * (1 - Math.exp(-dt * 4));
    const fr = this.framing(lp);
    fr.inset = Math.min(0.45, this.inset / Math.max(1, this.el.clientHeight));
    fr.calm = reduceMotion;
    const cut = this.snapNext;
    this.rig.update(dt, fr, this.camera.aspect, obstacles, cut);
    this.snapNext = false;
    this.applyInset(reduceMotion ? 1 : 1 - Math.exp(-dt * 6));
    // (After the camera: a cut to a staged shot takes them with it, and they are sized for this lens.)
    this.markers(lp, now, dt);
    this.edgeMarks(lp, dt);
    if (this.blimp) this.blimpShot(now);
    if (cut && !this.reel) this.stadium.faceLight(this.camera.position, this.rig.look);
    // (Kicked at, they are what the picture is about: a short one sends the ball far on past them.)
    const goal = !!lp.kick && !lp.kick.ko && !lp.kick.punt;
    this.stadium.fadePosts(this.camera.position, this.rig.look, cut ? 1 : dt, goal ? this.camera.position : this.ball.position, goal);
    this.stadium.follow(this.rig.look.x, this.rig.look.z * 0.5);
    this.stadium.update(t, dt, this.rig.look);
    this.chains();
    this.prevPhase = lp.phase;
    const away = this.clearLens(fr, cut);
    for (const a of away) a.root.visible = a.blob.visible = false;
    this.draw();
    for (const a of away) a.root.visible = a.blob.visible = true;
  }

  // The establishing shot a broadcast opens and comes back from a break on: a slow arc high
  // over the stadium and whatever is around it, then a cut back to the game camera.
  establish(secs = 5) {
    if (!this.blimp) this.blimpFog = [this.scene.fog.near, this.scene.fog.far];
    this.blimp = { t0: performance.now(), secs }; this.stadium.reserves.quiet = true;
    // From up there the haze is thinner: the far hills and the water show.
    this.scene.fog.near = this.blimpFog[0] * 2.2; this.scene.fog.far = this.blimpFog[1] * 2.2;
  }
  endEstablish() {
    if (!this.blimp) return;
    this.blimp = null; this.snapNext = true; this.stadium.reserves.quiet = false;
    [this.scene.fog.near, this.scene.fog.far] = this.blimpFog;
  }
  blimpShot(now) {
    const k = reduceMotion ? 0.5 : (now - this.blimp.t0) / 1000 / this.blimp.secs;
    if (k >= 1 || (reduceMotion && now - this.blimp.t0 > this.blimp.secs * 1000)) { this.endEstablish(); return; }
    // Under a dome the shot stays inside, under the roof.
    const roof = this.stadium.venueInfo?.roof;
    const a = -2.35 + k * 0.7, h = roof ? 38 - k * 8 : 92 - k * 22, r = roof ? 0.42 : 1;
    // (The country round the ground is laid out for the way you attack: the shot turns with it.)
    const f = this.stadium.face ?? 1; this.camera.position.set(50 + f * Math.cos(a) * 205 * r, h, f * Math.sin(a) * 160 * r);
    this.camera.lookAt(50, 0, 0);
  }

  // What the animation layer needs to know about a player this frame. Everything here is read
  // from the simulation: the player's action state (p.act, set by live.js), its speed and
  // facing, its block, the throw and the tackle in progress. The renderer adds nothing that
  // did not happen in the game; it only adds the one-shot effects of events (a stumble after a
  // broken tackle, the miss after an incompletion).
  situation(lp, p, a, t, td) {
    const s = { speed: Math.hypot(p.vx, p.vy), top: p.top, mode: lp.phase, turn: a.turn, set: true, act: p.act, still: reduceMotion };
    // How fast he goes the way he faces: speeding up and braking show in his whole body.
    s.vf = p.vx * p.fx + p.vy * p.fy; s.vs = p.vx * p.fy - p.vy * p.fx;
    // The play's clock stops at the whistle; what was under way then (a follow-through) runs on.
    const now = lp.t + (lp.phase === 'dead' ? lp.tDead ?? 0 : 0);
    if (lp.phase === 'pre') {
      s.set = p.act === 'READY';
      s.stance = STANCE[p.slot] ?? 'skill';
      if (p.slot === 'QB' && !isGun(lp.formation)) s.stance = 'qbUnder';
      s.cad = this.cadence ?? 0; s.side = p.side;
      // Which way a lineman checks: toward the end of the line he is on.
      s.lookSide = Math.sign(p.y || (p.slot === 'C' ? 0 : 1));
    }
    s.engaged = !!p.eng && lp.phase === 'live';
    if (p.eng) {
      const o = this.actorOf(p.eng); s.pushSide = o ? Math.sign(this.lateralOf(a, o.pos)) : 0;
      // Losing the block: the pair is drifting back the way he faces from, so he leans back.
      s.pushBack = (p.vx * p.fx + p.vy * p.fy) < -0.25;
      s.shed = p.contact === 'SHEDDING';
      const S = p.shed ?? p.eng.shed;
      if (S) { s.shedMove = S.move; s.shedU = clampN(S.t / 0.24, 0, 1); s.shedder = !!p.shed; }
    }
    const holding = lp.ball.state === 'held' && lp.ball.holder === p && lp.phase !== 'pre';
    s.carrier = holding;
    s.qbHold = holding && p.slot === 'QB' && p.side === 'off' && lp.kind === 'pass' && !lp.carrierSet && lp.t > 0.25;
    s.hover = (a.flier || a.style === 'flyer') && a.style !== 'biped' && !(a.fallWant > 0);
    s.backpedal = p.act === 'BACKPEDAL';
    s.sprint = p.act === 'SPRINT' || (p.act === 'CARRY' && !!p.sprinting);
    // The throw: cocked through the windup, released at 0.45, follow-through after.
    if (p.side === 'off' && p.slot === 'QB') {
      const W = lp.windup, F = lp.thrown;
      if (W) s.throwU = clampN((lp.t - W.t0) / W.T, 0, 1) * 0.45;
      else if (F && now - F.t0 < 0.4) s.throwU = 0.45 + ((now - F.t0) / 0.4) * 0.55;
    }
    // Closing on the ball carrier: a defender within a couple of body lengths and coming at
    // him squares up, sinks and brings the arms out to wrap (it is the simulation's own pursuit;
    // this only shows it).
    const C = lp.carrier;
    if (lp.phase === 'live' && C && p.side !== C.side && p !== C && !p.eng && lp.ball.state === 'held') {
      const dx = C.x - p.x, dy = C.y - p.y, d = Math.hypot(dx, dy);
      const closing = d > 0.01 ? (p.vx * dx + p.vy * dy) / d : 0;
      if (d < 3.2 && closing > 1.5) s.wrap = clampN((3.2 - d) / 2.2, 0, 1);
      if (closing > 2.5) s.leap = clampN(1 - (d - C.r - p.r) / closing / 0.28, 0, 1);
    }
    // One-shot reactions to events.
    const A = a.act;
    if (A) {
      const u = (t - A.t0) / A.dur;
      if (u >= 1) a.act = null;
      else switch (A.kind) {
        case 'secure': s.carrier = true; s.reach = Math.max(0, 1 - u * 2); break;
        case 'miss': s.stun = Math.sin(u * Math.PI) * 0.6; break;
        case 'impact': s.hit = Math.sin(Math.min(1, u * 2.5) * Math.PI * 0.5) * (1 - u) * A.k; s.brace = !!A.brace; break;
        default: break;
      }
    }
    if (p.act === 'STUMBLE' || (A?.kind === 'whiff' && p.stun > 0)) {
      const u = 1 - clampN(p.stun / 0.9, 0, 1), k = u < 0.3 ? u / 0.3 : u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
      s.fall = k * (p.stunFall ? 1 : 0.42); s.fallDir = a.fallDir;
    }
    // Off his feet and back on them, all on the simulation's own clock: how far over he is
    // (p.fallU, then p.downed and the time since he hit the turf), which way his head goes (p.lie,
    // settled at contact so the pair comes down side by side and not in one heap), and how far up
    // again he has got (p.recover, before a snap as well as after the whistle).
    const T = lp.tackle, inT = T && (T.c === p || T.q === p), up = !p.downed && (p.recover ?? 0) > 0, down = p.downed || p.act === 'DOWN';
    const fu = down || up ? 1 : inT || lp.phase === 'dead' ? p.fallU ?? 0 : 0;
    a.fallWant = 0;
    // (Up again after the whistle he is out of the tackle: he dived and wrapped his arms round
    // nobody until the next play, flat on the turf.)
    if (fu > 0 || (inT && lp.phase !== 'dead')) {
      let L = p.lie;
      if (!L && T) { const o = T.c === p ? T.q : T.c, k = T.c === p ? 1 : -1, l = Math.hypot(p.x - o.x, p.y - o.y) || 1; L = { x: (k * (p.x - o.x)) / l, y: (k * (p.y - o.y)) / l, a: 1.42 }; }
      L ??= { x: p.fx, y: p.fy, a: 1.42 };
      // Stood up by the hit first, then over faster and faster, flat a moment before the whistle.
      const over = fu >= 1 ? 1 : fu < 0.18 ? 0 : Math.min(1, ((fu - 0.18) / 0.74) ** 1.9);
      s.fall = over; s.fallA = L.a ?? 1.42; s.fallSim = true; s.fallDir = this.localDir(a, L.x * this.dir, L.y * this.dir, 1);
      s.rise = up ? 1 - clampN(p.recover / 0.9, 0, 1) : null;
      s.flatT = p.flatT ?? (down ? 9 : 0); s.impact = T ? clampN((T.impact ?? 4) / 9, 0.3, 1) : 0.4;
      a.fallWant = over;
      if (T && T.q === p) {
        // The tackler: arms round him and driving, down after him, and still holding on.
        s.wrap = Math.max(s.wrap ?? 0, 1 - over); s.grab = 1; s.pounce = true; s.leap = down || up ? 0 : 1;
        if (T.dove && !down && !up) s.dive = Math.min(1, (lp.t - T.t0) / 0.2) * (1 - over);
      }
      s.carrier = s.carrier && !(up && p.recover < 0.2);
    }
    // A diving try for the ball or the carrier that missed.
    if (p.dive != null && p.dive > -0.6 && !inT) s.dive = clampN((0.3 - p.dive) / 0.5, 0, 1) * (p.dive > -0.3 ? 1 : (p.dive + 0.6) / 0.3);
    // Reaching for a pass that is about to arrive (the target, and a defender playing it).
    const F = lp.thrown;
    if (p.act === 'REACH' && F) { const left = F.t0 + F.T - lp.t; s.reach = clampN(1 - left / 0.5, 0, 1); s.reachHigh = lp.ball.z > p.h * 0.9 ? 0.35 : 0; }
    // The kick, on a clock that starts three tenths of a second before the foot meets the ball: the
    // plant and the backswing come first (gait of the run up, distance to the tee, or the time the
    // simulation kicks at, K.due).
    const KK = lp.kick;
    if (KK && p === lp.kicker) {
      const left = KK.kickedAt != null ? KK.kickedAt - now : KK.stage === 'set' && KK.due != null && !KK.fake ? KK.due - lp.t
        : KK.stage === 'approach' ? (Math.hypot(p.x - lp.ball.x, p.y - lp.ball.y) - kickReach(p)) / Math.max(1, s.speed) : 9;
      if (left < 0.3 && left > -0.6) s.kickU = (0.3 - left) / 0.9;
    }
    // The exchange on a run: the passer turns and holds it out, the back opens his arms for it.
    const X = lp.ball.xfer, Q = lp.off?.QB, back = lp.carrier;
    if (X && !X.snap && (X.from === p || X.to === p)) { s.mesh = 1; s.give = X.from === p; s.meshSide = this.sideOf(a, s.give ? X.to : X.from); }
    else if (lp.phase === 'live' && lp.kind === 'run' && !lp.carrierSet && !lp.qbRun && back && Q && back !== Q && (p === Q || p === back) && lp.ball.holder === Q && lp.play?.dir !== 'toss') {
      s.mesh = clampN((1.7 - (Math.hypot(back.x - Q.x, back.y - Q.y) - back.r - Q.r)) / 0.9, 0, 1); s.give = p === Q; s.meshSide = this.sideOf(a, s.give ? back : Q);
    }
    if (p.slot === 'C' && p.side === 'off' && lp.phase === 'live' && lp.t < 0.34) s.snapU = lp.t / 0.34;
    if (KK && !KK.punt && p === lp.holder && lp.phase === 'live' && !lp.carrierSet && (KK.kickedAt == null || lp.t - KK.kickedAt < 0.6)) { if (KK.stage === 'snap') s.reach = 0.4; else s.kneel = 1; }
    // Going up for the ball: lifted off the ground on the jump's arc, arms up.
    s.jumpZ = p.jump != null ? 4 * clampN(p.jump / p.jumpT, 0, 1) * (1 - clampN(p.jump / p.jumpT, 0, 1)) * p.jumpH : 0;
    if (p.act === 'JUMP') { s.reach = Math.max(s.reach ?? 0, clampN(p.jump / (p.jumpT * 0.4), 0, 1)); s.reachHigh = 0; }
    if (p.act === 'CATCH') s.reach = Math.max(s.reach ?? 0, 1 - (lp.t - (p.caughtAt ?? lp.t)) / 0.4);
    // (Which way a juke goes is known a step after it starts.)
    if (p.juke > 0) { s.juke = Math.sin(clampN(p.juke / 0.35, 0, 1) * Math.PI) * (p.jukeSide ?? 1); if (p.jukeSide || a.anim.mv.juke) { s.jukeU = 1 - p.juke / 0.35; s.jukeSide = p.jukeSide ?? 1; } }
    if (p.truck > 0) { s.truck = Math.sin(clampN(p.truck / 0.4, 0, 1) * Math.PI); s.truckU = 1 - p.truck / 0.4; }
    if (p.spin > 0) { s.spinU = 1 - p.spin / 0.45; s.spin = s.spinU * Math.PI * 2 * (p.spinDir ?? 1); }
    if (p.stun > 0 && !p.eng && p.act !== 'STUMBLE') s.stun = Math.max(s.stun ?? 0, Math.min(1, p.stun * 2));
    if (lp.phase === 'pre' && !up) a.fallDir = null;
    // After the whistle: what he is feeling, and for how long (see live/aftermath.js). An online
    // game sends no moods, only that a team is celebrating.
    if (lp.phase === 'dead') { s.mood = p.mood ?? (td && p.act === 'CELEBRATE' ? 'joy' : null); s.moodT = p.moodT ?? 0; s.hero = td && p === lp.carrier; }
    // The spike, once he is on his feet after a touchdown (the ball itself: placeBall). The man of
    // the game keeps his, and so does everybody when there is to be less motion.
    if (td && p === lp.carrier && lp.after && !lp.after.final && !reduceMotion) {
      if (this.spikeAt == null && t - this.celebrate > 0.5 && !down && !(p.recover > 0.1) && !(p.fallU > 0) && p.jump == null) this.spikeAt = t;
      const u = this.spikeAt == null ? 0 : (t - this.spikeAt) / 0.8;
      if (u > 0 && u < 1) { s.spikeU = u; s.mood = null; }
      if (this.spike || u >= 0.47) s.carrier = false;
    }
    return s;
  }

  // Which side of him another player is on: 1 to his left, -1 to his right.
  sideOf(a, q) { const o = this.actorOf(q); return o ? Math.sign(this.lateralOf(a, o.pos)) || 1 : 1; }
  lateralOf(a, pt) { const c = Math.cos(a.yaw), s = Math.sin(a.yaw); return (pt.x - a.pos.x) * c - (pt.z - a.pos.z) * s; }

  handHeight(a) { return a.fig ? a.fig.template.height * 0.85 : 1.8; }

  // The throwing hand of a rigged model, in world coordinates, and how far (0 to 1) it is a place
  // for the ball: 0 when there is none or it sits somewhere odd (a hand bone far from the body).
  handPoint(a, out) {
    const h = a.fig?.rig?.hands?.R ?? a.fig?.rig?.hands?.L;
    if (!h) return 0;
    a.fig.pivot.updateMatrixWorld(true);
    h.getWorldPosition(out);
    const T = a.fig.template;
    const off = Math.hypot(out.x - a.pos.x, out.z - a.pos.z);
    // (By and by at the edge of its reach: the ball would jump from there to his ear and back.)
    return clampN((Math.max(T.width, T.depth) * 0.9 + 0.4 - off) / 0.25, 0, 1) * clampN((out.y - 0.12) / 0.2, 0, 1) * clampN((T.height * 1.65 - out.y) / 0.2, 0, 1);
  }

  // A point on a model's body: fractions of its width (to its right), height and depth (forward).
  modelPoint(a, fx, fy, fz, out) {
    const T = a.fig.template;
    a.fig.pivot.updateMatrixWorld(true);
    return out.set(-fx * Math.max(0.3, T.width / 2), fy * T.height, fz * Math.max(0.3, T.depth / 2)).applyMatrix4(a.fig.pivot.matrixWorld);
  }

  // A point in a figure's bone space, in world coordinates.
  bonePoint(a, bone, x, y, z, out) {
    const f = a.fig;
    f.group.updateMatrixWorld(true);
    return out.set(x, y, z).applyMatrix4(f.bones[bone].matrixWorld);
  }

  // The ball. Its position is the simulation's (interpolated between steps): at the center
  // before the snap, in flight on its real arc, or loose and bouncing. When a model holds it,
  // it is pinned to that model's hand or arm (the attachment point), and it glides between
  // attachment points instead of popping.
  placeBall(lp, holder, t, dt) {
    const b = lp.ball, ball = this.ball, k = this.alpha;
    const orient = (yaw, pitch, spin) => ball.rotation.set(spin, yaw, pitch, 'YZX');
    // Into somebody else's hands, or out of them onto the tee: it glides over the last few inches
    // from where it was drawn instead of popping. (A pass has its own, airOff.)
    const at = holder ?? b.state;
    if (this.prevHolder !== at) { this.glide = this.prevHolder === undefined || !this.lastBall || b.state === 'air' ? 0 : 1; this.glideOff = null; this.prevHolder = at; }
    const simAt = (out) => this.world((b.px ?? b.x) + (b.x - (b.px ?? b.x)) * k, (b.py ?? b.y) + (b.y - (b.py ?? b.y)) * k, (b.pz ?? b.z) + (b.z - (b.pz ?? b.z)) * k, out);
    if (holder?.fig && b.state === 'held' && !b.xfer) {
      const T = holder.fig.template, A = T.rig, dz = (T.depth / (T.scale * (T.girth ?? 1))) * 0.5, M = holder.fig.model;
      const qbSet = lp.phase !== 'pre' && lp.kind === 'pass' && holder === this.actorOf(lp.off.QB) && !lp.carrierSet;
      if (lp.phase === 'pre') {
        // On the turf at the center's hands.
        this.world(0.05, 0, 0.17, ball.position);
        orient(Math.PI / 2, 0, 0);
      } else if (qbSet && M) {
        // In the throwing hand when the rig has one, else up by the ear.
        const near = this.handPoint(holder, _v);
        this.modelPoint(holder, 0.42, 0.78, 0.15, ball.position).lerp(_v, near);
        orient(holder.yaw - Math.PI / 2, 0.6, 0);
      } else if (M) {
        carryPoint(holder.fig, ball.position);
        // (On the turf with him it lies on the grass by his hand, not half under it.)
        ball.position.y = Math.max(ball.position.y, 0.15);
        orient(holder.yaw - Math.PI / 2, 0.35 * clampN((ball.position.y - 0.15) / 0.3, 0, 1), 0);
      } else if (qbSet) {
        this.bonePoint(holder, 'armR', A.armX * 0.35, A.width * 0.08, dz * 0.4, ball.position);
        orient(holder.yaw - Math.PI / 2, 0.6, 0);
      } else {
        this.bonePoint(holder, 'chest', A.armX * 0.75, -(A.shoulder - A.legTop) * 0.25, dz * 0.95, ball.position);
        orient(holder.yaw - Math.PI / 2, 0.35, 0);
      }
    } else {
      simAt(ball.position);
      const F = lp.thrown;
      if (b.state === 'air' && F) {
        // Out of the passer's hand: start exactly where the model's hand released it and blend
        // onto the simulated flight over the first part of the throw.
        const u = clampN((lp.t - F.t0) / F.T, 0, 1.2);
        if (this.releasePos) {
          if (!this.airOff) this.airOff = this.releasePos.clone().sub(ball.position);
          ball.position.addScaledVector(this.airOff, Math.max(0, 1 - u / 0.25));
        }
        this.ballSpin += dt * 26;
        const yaw = Math.atan2(-(F.ty - F.sy) * this.dir, (F.tx - F.sx) * this.dir);
        const v = flightVel(F, Math.min(lp.t - F.t0, F.T));
        orient(yaw, Math.atan2(v.vz, Math.hypot(v.vx, v.vy)) * 0.9, this.ballSpin);
      } else if (b.state === 'snap') {
        this.ballSpin += dt * 10;
        orient(Math.PI / 2 * this.dir, 0, this.ballSpin);
      } else if (b.state === 'loose') {
        // Tumbling end over end, until it is down on the turf and settles on its side.
        const sp = Math.hypot(b.vx ?? 0, b.vy ?? 0, b.vz ?? 0), end = ball.rotation.z;
        this.ballSpin += dt * sp * 3;
        ball.rotation.set(this.ballSpin, ball.rotation.y, ball.position.y < 0.2 ? end + (Math.round(end / Math.PI) * Math.PI - end) * Math.min(1, dt * 9) : end + dt * sp * 1.2);
      } else if (b.state === 'tee' || b.state === 'onside') {
        // On end, on the tee or under the holder's hand.
        orient(this.dir > 0 ? 0 : Math.PI, 1.42 * (1 - this.glide), 0);
        ball.position.y = Math.max(ball.position.y, 0.32);
      } else if (b.state === 'drop') orient(this.dir > 0 ? 0 : Math.PI, 0.3 * this.glide - 0.25, 0);
      else if (b.xfer) orient(holder ? holder.yaw - Math.PI / 2 : 0, 0.3, 0);
      if (ball.position.y < 0.15) ball.position.y = 0.15;
    }
    if (this.glide > 0) {
      this.glideOff ??= this.lastBall.clone().sub(ball.position);
      if (this.glideOff.length() < 2.5) ball.position.addScaledVector(this.glideOff, this.glide * this.glide * (3 - 2 * this.glide));
      this.glide = Math.max(0, this.glide - dt * 6);
    }
    // Spiked after a touchdown (see situation): out of the hand into the turf in front of him, up
    // again off the bounce, and it lies where it comes to rest until the next play. Only drawn: the
    // play is over, and in the simulation he still has it.
    if (!this.spike && this.spikeAt != null && t - this.spikeAt >= 0.8 * 0.47 && holder) {
      // (And off to the side of that hand: straight ahead it would roll under the lens.)
      const hand = !holder.fig?.rig?.quad && holder.fig?.rig?.hands?.R, way = holder.yaw - 1.4;
      this.spike = { p: this.lastBall.clone(), v: new THREE.Vector3(Math.sin(way) * 1.6, hand ? -9.5 : 3, Math.cos(way) * 1.6), yaw: way, pitch: 0.35 };
    }
    if (this.spike) {
      const S = this.spike, n = Math.ceil(dt / 0.012), h = dt / n;
      for (let i = 0; i < n; i++) {
        S.v.y -= 10.7 * h; S.p.addScaledVector(S.v, h);
        if (S.p.y > 0.17) { S.pitch += h * 11; continue; }
        S.p.y = 0.17;
        if (S.v.y < -1.5) { S.v.y *= -0.48; S.v.x *= 0.62; S.v.z *= 0.62; continue; }
        // (Settling on its side, rocking to a stop.)
        S.v.y = 0; S.v.x *= 1 - h * 3; S.v.z *= 1 - h * 3; S.pitch += (Math.round(S.pitch / Math.PI) * Math.PI - S.pitch) * Math.min(1, h * 9);
      }
      ball.position.copy(S.p); orient(S.yaw - Math.PI / 2, S.pitch, 0);
    }
    this.lastBall = (this.lastBall ?? new THREE.Vector3()).copy(ball.position);
    // In the air it is what everyone is watching: drawn a little larger the farther it is from
    // the lens (as broadcast graphics do), with a streak of light behind it.
    const flying = b.state === 'air' && lp.phase !== 'pre', far = this.camera.position.distanceTo(ball.position);
    const big = flying ? clampN(far / 26, 1, 2.6) : 1;
    ball.scale.setScalar(ball.scale.x + (big - ball.scale.x) * (1 - Math.exp(-dt * 9)));
    // (Up above the lights it would be a black dot on the night sky: it is lit from below.)
    ball.material.emissive.set('#c77a45'); ball.material.emissiveIntensity = flying ? clampN((ball.position.y - 3) / 14, 0, 0.75) : 0;
    this.drawTrail(flying, ball.position, far, dt);
    // Pass target and flight path, drawn from the same trajectory the simulation flies.
    const F = lp.thrown;
    const inAir = b.state === 'air' && !!F?.target;
    this.target.visible = inAir;
    this.arc.visible = inAir && !reduceMotion;
    if (inAir) {
      this.world(F.tx, F.ty, 0.04, this.target.position);
      for (let i = 0; i <= 40; i++) {
        const at = flightAt(F, (i / 40) * F.T);
        this.world(at.x, at.y, at.z, _v);
        this.arcPts.set([_v.x, _v.y, _v.z], i * 3);
      }
      this.arc.geometry.attributes.position.needsUpdate = true;
      this.arc.computeLineDistances();
    }
    // Kickoff and punt: the spot is already fixed when the foot hits the ball. This only draws it.
    const K = lp.kick, Fk = K?.F;
    const kickAir = !!(Fk && !K.onside && (K.ko || K.punt) && b.state === 'air' && K.stage === 'air');
    this.kickRing.visible = kickAir;
    if (kickAir) {
      const u = clampN((lp.t - Fk.t0) / Math.max(0.05, Fk.T), 0, 1);
      const ease = u * u * (3 - 2 * u);
      const radius = 1.5 + (0.5 - 1.5) * ease;
      this.world(Fk.tx, Fk.ty, 0.05, this.kickRing.position);
      this.kickRing.scale.set(radius, radius, 1);
      this.kickRing.material.opacity = 0.5 + 0.4 * (1 - ease);
    }
  }

  // The streak behind a ball in flight: a ribbon through where it has been over the last few
  // tenths of a second, turned to the lens, wide and bright at the ball and fading to nothing.
  drawTrail(on, at, far, dt) {
    const N = 14;
    if (!this.trail) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
      const col = new Float32Array(N * 8), ix = [];
      for (let i = 0; i < N; i++) { const k = (1 - i / (N - 1)) ** 1.6; for (const j of [0, 1]) col.set([1, 1, 1, k * 0.75], (i * 2 + j) * 4); if (i) ix.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); }
      g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setIndex(ix);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffe9b0', vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: false }));
      m.frustumCulled = false; m.renderOrder = 6; m.visible = false;
      this.scene.add(m);
      this.trail = { m, pts: [], w: 0 };
    }
    const T = this.trail;
    if (on) {
      if (!T.pts.length || T.pts[0].distanceTo(at) > 0.02) T.pts.unshift(at.clone());
      if (T.pts.length > N) T.pts.length = N;
    } else if (T.pts.length) T.pts.pop();
    T.m.visible = T.pts.length > 2 && !reduceMotion;
    if (!T.m.visible) { if (!on) T.pts.length = 0; return; }
    const P = T.m.geometry.attributes.position, w0 = clampN(far * 0.007, 0.1, 0.42);
    for (let i = 0; i < N; i++) {
      const p = T.pts[Math.min(i, T.pts.length - 1)], q = T.pts[Math.min(i + 1, T.pts.length - 1)], r = T.pts[Math.max(0, Math.min(i, T.pts.length - 1) - 1)];
      _v.subVectors(r, q).cross(_v2.subVectors(this.camera.position, p)).normalize().multiplyScalar(w0 * (1 - i / N));
      P.setXYZ(i * 2, p.x + _v.x, p.y + _v.y, p.z + _v.z); P.setXYZ(i * 2 + 1, p.x - _v.x, p.y - _v.y, p.z - _v.z);
    }
    P.needsUpdate = true;
  }

  // The man you control, when the play has taken the picture away from him (the deep end of the
  // field while a pass is in the air): an arrow at the edge, pointing at him, with his position.
  edgeMarks(lp, dt) {
    const E = this.edges ?? (this.edges = ['#ffe14d', '#5fd4ff'].map((color) => {
      const el = document.createElement('div');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .15s;color:${color};font-weight:700;font-size:13px;letter-spacing:.06em;line-height:1`;
      el.innerHTML = '<svg width="34" height="34" viewBox="-17 -17 34 34" style="position:absolute;left:-17px;top:-17px;overflow:visible"><path d="M15 0 L-6 -11 L-1 0 L-6 11 Z" fill="currentColor" stroke="#06140c" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke"/></svg><b style="position:absolute;transform:translate(-50%,-50%);text-shadow:0 0 3px #06140c,0 0 3px #06140c,0 1px 2px #06140c"></b>';
      this.el.appendChild(el);
      return { el, arrow: el.querySelector('path'), tag: el.querySelector('b'), away: 0, text: '' };
    }));
    const W = this.el.clientWidth, H = this.el.clientHeight, who = [lp.control, lp.p2?.control];
    for (let i = 0; i < 2; i++) {
      // (Not the passer once he has let it go: the next man you have is the one who catches it.)
      const e = E[i], a = who[i] && lp.phase === 'live' && !lp.preview && !(lp.thrown && who[i] === lp.off.QB) ? this.actorOf(who[i]) : null;
      let out = false, x = 0, y = 0;
      if (a) {
        this.camera.updateMatrixWorld();
        _v.set(a.pos.x, a.body.height * 0.5, a.pos.z).applyMatrix4(this.camera.matrixWorldInverse);
        // (Level with the lens or behind it he is out past the bottom of the picture.)
        if (_v.z > -1) { x = _v.x * 0.6; y = -3; out = true; }
        else { _v.applyMatrix4(this.camera.projectionMatrix); x = _v.x; y = _v.y; out = Math.abs(x) > 1.02 || Math.abs(y) > 1.05; }
      }
      e.away = out ? e.away + dt : 0;
      const show = e.away > 0.2;
      e.el.style.opacity = show ? 1 : 0;
      if (!show) continue;
      const px = clampN(x, -1, 1) * (W / 2 - 34), py = clampN(-y, -0.62, 0.66) * (H / 2), an = Math.atan2(-y * H / 2 - py, x * W / 2 - px);
      e.el.style.transform = `translate(${(W / 2 + px).toFixed(1)}px,${(H / 2 + py).toFixed(1)}px)`;
      e.arrow.setAttribute('transform', `rotate(${(an * 180 / Math.PI).toFixed(1)})`);
      const text = slotName(who[i], lp);
      if (e.text !== text) e.tag.textContent = e.text = text;
      e.tag.style.left = `${(-Math.cos(an) * 26).toFixed(1)}px`; e.tag.style.top = `${(-Math.sin(an) * 22).toFixed(1)}px`;
    }
  }

  // Selection ring, carrier halo, throw keys and the name over your player.
  markers(lp, now, dt) {
    const c = lp.control;
    const sel = c && lp.phase !== 'dead' && !lp.preview ? this.actorOf(c) : null;
    this.selRing.visible = this.selArrow.visible = !!sel;
    if (sel) {
      const k = 1 + Math.sin(now / 220) * 0.05;
      this.selRing.position.set(sel.pos.x, 0.045, sel.pos.z);
      this.selRing.scale.setScalar(sel.body.r * 1.75 * k);
      const h = (sel.fig?.template.height ?? 2) + (sel.fig ? sel.anim.lift : 0);
      // (Before the snap his name is there instead.)
      this.selArrow.visible = !(lp.phase === 'pre' && !lp.preview);
      this.selArrow.position.set(sel.pos.x, h + 0.75 + Math.sin(now / 180) * 0.1, sel.pos.z);
      this.selArrow.rotation.y += dt * 2.5;
    }
    // On defense (or covering a kick) during the play: who the switch button would hand you.
    let nx = null;
    if (sel && !lp.p2 && lp.phase === 'live' && !lp.preview && !c.carrier) {
      const best = switchRanking(lp).find((e) => e.p !== c)?.p;
      nx = best ? this.actorOf(best) : null;
    }
    this.nextRing.visible = !!nx;
    if (nx) {
      this.nextRing.position.set(nx.pos.x, 0.04, nx.pos.z);
      this.nextRing.scale.setScalar(nx.body.r * 1.6);
      this.nextRing.rotation.z += dt * 1.5;
    }
    const c2 = lp.p2?.control;
    const sel2 = c2 && lp.phase !== 'dead' && !lp.preview ? this.actorOf(c2) : null;
    this.selRing2.visible = this.selArrow2.visible = !!sel2;
    if (sel2) {
      const k = 1 + Math.sin(now / 220 + 1.5) * 0.05;
      this.selRing2.position.set(sel2.pos.x, 0.045, sel2.pos.z);
      this.selRing2.scale.setScalar(sel2.body.r * 1.75 * k);
      const h = (sel2.fig?.template.height ?? 2) + (sel2.fig ? sel2.anim.lift : 0);
      this.selArrow2.position.set(sel2.pos.x, h + 0.75 + Math.sin(now / 180 + 1.5) * 0.1, sel2.pos.z);
      this.selArrow2.rotation.y += dt * 2.5;
    }
    const holder = lp.ball.state === 'held' && lp.phase === 'live' ? this.actorOf(lp.ball.holder) : null;
    // (A highlight is a picture, not a play: no marks in it.)
    const showCarry = holder && this.reel?.lp !== lp && !(lp.kind === 'pass' && lp.ball.holder === lp.off.QB && !lp.thrown && lp.qbState !== 'run');
    this.carryRing.visible = !!showCarry;
    if (showCarry) { this.carryRing.position.set(holder.pos.x, 0.04, holder.pos.z); this.carryRing.scale.setScalar(holder.body.r * 1.35); this.carryRing.material.color.set(this.kit?.[lp.ball.holder.ti] ?? lp.g.teams[lp.ball.holder.ti].color).lerp(_c.set('#ffffff'), 0.55); }
    // The quarterback before the snap; the football over the carrier once the play is on.
    const top = (a) => (a.fig?.template.height ?? a.body.height) + Math.max(0, a.fig ? a.anim.lift : 0);
    const qbA = lp.phase === 'pre' ? this.actorOf(lp.off.QB) : null;
    this.qbMark.visible = !!qbA?.fig && sel !== qbA && sel2 !== qbA;
    if (this.qbMark.visible) {
      this.qbMark.position.set(qbA.pos.x, top(qbA) + 0.3, qbA.pos.z);
      const s = clampN(this.camera.position.distanceTo(this.qbMark.position) * 0.022, 0.5, 1.1);
      this.qbMark.scale.set(s * 1.5, s, 1);
    }
    // On defense it is over the passer too, once a fake would be over: from behind your own line
    // he is often out of sight behind theirs.
    const pocket = holder && !showCarry && !lp.preview && lp.user != null && lp.user !== lp.o && !lp.p2 && lp.t > 1.1;
    this.ballMark.visible = (!!showCarry || !!pocket) && holder !== sel;
    if (this.ballMark.visible) {
      this.ballMark.position.set(holder.pos.x, top(holder) + 0.6 + Math.sin(now / 200) * 0.06, holder.pos.z);
      const s = clampN(this.camera.position.distanceTo(this.ballMark.position) * 0.024, 0.55, 1.2);
      this.ballMark.scale.set(s * 1.5, s, 1);
    }
    // Powers: a spinning ring of light in his type colour under anyone in the zone.
    const auras = this.auras ?? (this.auras = []);
    // (Not in the staged shots, which carry no marks of the game.)
    const staged = !!this.frm?.hero || !!lp.after?.final;
    let n = 0;
    for (const p of lp.players) {
      const a = p.power && !staged ? this.actorOf(p) : null;
      if (!a?.root.visible) continue;
      let m = auras[n];
      if (!m) {
        m = new THREE.Mesh(AURA_GEO, new THREE.MeshBasicMaterial({ map: auraTexture(), transparent: true, depthWrite: false, depthTest: false, fog: false }));
        m.rotation.x = -Math.PI / 2; m.renderOrder = 4; this.scene.add(m);
        // And a bolt badge over his head.
        m.userData.bolt = new THREE.Sprite(new THREE.SpriteMaterial({ map: boltTexture(), depthTest: false, transparent: true, fog: false }));
        m.userData.bolt.renderOrder = 11; this.scene.add(m.userData.bolt);
        auras.push(m);
      }
      const k = reduceMotion ? 1 : 1 + 0.08 * Math.sin(now / 170 + n);
      m.visible = true;
      m.position.set(a.pos.x, 0.07, a.pos.z);
      m.scale.setScalar(Math.max(1.1, a.body.r * 2.6) * k);
      m.rotation.z = reduceMotion ? 0 : now / 650;
      m.material.color.set(p.power.color);
      m.material.opacity = 0.85 + 0.15 * Math.sin(now / 240 + n);
      const b = m.userData.bolt;
      b.visible = a !== sel;
      b.material.color.set(p.power.color).lerp(_c.set('#ffffff'), 0.25);
      b.position.set(a.pos.x, (a.fig?.template.height ?? a.body.height ?? 2) + 0.55 + (reduceMotion ? 0 : Math.sin(now / 260 + n) * 0.08), a.pos.z);
      const bs = clampN(this.camera.position.distanceTo(b.position) * 0.022, 0.4, 0.9);
      b.scale.set(bs, bs, 1);
      n++;
    }
    for (; n < auras.length; n++) { auras[n].visible = false; auras[n].userData.bolt.visible = false; }
    // Name and slot over your player before the snap, and over the ball carrier you control.
    const showName = sel && (lp.phase === 'pre' || this.showNames || (c.carrier && lp.phase === 'live'));
    this.label.visible = !!showName;
    if (showName) {
      const key = `${c.id}:${c.slot}`;
      if (key !== this.labelKey) {
        this.labelKey = key;
        this.label.material.map?.dispose();
        const { tex, aspect, share } = labelTexture(PLAYERS[c.id].name, slotName(c, lp));
        this.label.material.map = tex; this.label.material.needsUpdate = true; this.labelAspect = aspect; this.label.userData.share = share;
      }
      // Above his head, and above anyone standing between him and the camera. (Not above the men
      // behind him: raised over them it reads as their name.)
      let top = (sel.fig?.template.height ?? 2);
      const cx = this.camera.position.x, cz = this.camera.position.z, H = this.camera.position.y;
      const tx = sel.pos.x - cx, tz = sel.pos.z - cz, tl = Math.hypot(tx, tz) || 1;
      for (const o of this.actors.values()) {
        if (o === sel || !o.root.visible) continue;
        const ox = o.pos.x - cx, oz = o.pos.z - cz;
        const along = (ox * tx + oz * tz) / tl;
        if (along > tl - 0.5 || along < 1) continue;
        const across = Math.abs(ox * tz - oz * tx) / tl;
        // The height at his distance that lines up on screen with the top of this one.
        if (across < o.body.r + 1.4) top = Math.max(top, H + ((o.fig?.template.height ?? 2) + 0.2 - H) * tl / along);
      }
      const h = top + 0.62;
      this.label.position.set(sel.pos.x, h, sel.pos.z);
      const s = clampN(this.camera.position.distanceTo(this.label.position) * 0.028, 0.4, 1);
      this.label.scale.set(s * this.labelAspect, s, 1);
    }
  }

  // What the camera should frame this frame. The camera's state machine: each frame the play
  // decides which shot it is in, and the shot decides which players must be in view (their
  // feet and the tops of their heads, as world points), where the action is, and who the
  // player-focus view follows. The rig (camera3d.js) fits its lens to those points.
  //   PRE_SNAP     both teams' whole formation and the ball
  //   DROPBACK     the pocket, both lines and the receivers' routes
  //   PASS_FLIGHT  the ball, where it comes down, the target and the defenders near him
  //   CATCH        the catch point
  //   RUN          the ball carrier, where he is heading and everyone near him
  //   TACKLE       the pile
  //   POST_PLAY    held where the play ended through the result
  framing(lp) {
    const f = this.frm ?? (this.frm = { focus: new THREE.Vector3(), fwd: 1, pre: true, qb: new THREE.Vector3(), state: 'PRE_SNAP', pts: [], pool: [], control: null, controlDir: 1, ctl: new THREE.Vector3(), yaw: 0, star: null, starAt: new THREE.Vector3(), hero: null });
    const set = (st) => { if (f.state !== st) { f.state = st; f.since = lp.t; } this.rig.shot = st; };
    f.fwd = this.view ?? this.dir;
    // Behind your defense (or your return team) rather than the offense.
    f.defView = f.fwd !== this.dir;
    f.pts.length = 0;
    f.nBox = 0;
    f.tilt = 0; f.vx = f.vz = 0;
    let np = 0;
    const pt = (x, y, z) => { const v = f.pool[np] ?? (f.pool[np] = new THREE.Vector3()); np++; v.set(x, y, z); f.pts.push(v); return v; };
    // A player as two points: his feet and the top of his head, where he is drawn.
    const body = (p, clampX = null, clampZ = 99) => {
      const a = this.actorOf(p);
      if (!a) return;
      let x = a.pos.x;
      if (clampX != null) x = this.dir > 0 ? Math.min(x, clampX) : Math.max(x, clampX);
      const h = (a.fig?.template.height ?? a.body.height) * (p.fit ?? 1) + 0.3, z = clampN(a.pos.z, -clampZ, clampZ);
      pt(x, 0, z); pt(x, h, z);
    };
    const near = (c, R, clampX = null) => { for (const p of lp.players) if (Math.hypot(p.x - c.x, p.y - c.y) < R) body(p, clampX); };
    // Who the player-focus view follows: your Pokémon, else the ball carrier, else the passer.
    // With two players on one screen it follows the ball instead.
    const ctl = (lp.p2 ? null : lp.control) ?? (lp.carrierSet ? lp.carrier : null) ?? lp.ball.holder ?? lp.off.QB;
    const ca = this.actorOf(ctl);
    f.control = ca ? f.ctl.copy(ca.pos) : null;
    f.controlDir = ctl && ctl.side === 'def' ? -this.dir : this.dir;
    // The staged shots cut in and out, like a director's.
    const hero = this.heroShot(lp);
    if (!!hero !== !!f.hero && !(f.hero ? this.heroV.runOn : hero.easeIn)) this.snapNext = true;
    f.hero = hero;
    // (And nothing of the shot before one is held on to: a kick caught or downed without a return ends
    // seventy yards from where the last ordinary shot was.)
    if (hero) { f.held = null; f.pre = false; f.star = null; f.focus.copy(hero.look); f.shot = 'post'; pt(hero.look.x, 0, hero.look.z); set(lp.kick ? 'PASS_FLIGHT' : 'POST_PLAY'); return f; }
    if (this.gameState === 'PLAY_RESULT' && this.frmInit && f.held) {
      for (const v of f.held) pt(v.x, v.y, v.z);
      if (this.orbit?.lp === lp) f.yaw = this.orbitFor(lp, f.focus);
      f.pre = false; f.shot = 'post'; set('POST_PLAY'); return f;
    }
    this.frmInit = true;
    f.yaw = 0; f.star = null;
    // The man the shot is about: the lens rises to see him over anyone in the way (camera3d.js).
    const star = (p, share = 0.6) => { const a = this.actorOf(p); if (a) f.star = f.starAt.set(a.pos.x, (a.fig?.template.height ?? a.body.height) * share, a.pos.z); };
    f.pre = lp.phase === 'pre';
    const qb = this.actorOf(lp.off.QB);
    if (qb) f.qb.copy(qb.pos); else f.qb.copy(this.world(-5, 0));
    const b = lp.ball;
    const caught = lp.caught && lp.catchAt != null && lp.t - lp.catchAt < 0.7;
    const los = this.world(0, 0);
    if (f.pre) {
      // The box first: both lines, the quarterback, the backs, the linebackers and any
      // receiver or defender within a dozen yards of the ball across the field. The gameplay
      // and broadcast cameras frame these, so the Pokémon fill the screen; wide receivers
      // further out may sit at the edges. Then everyone (deep safeties counted at most a dozen
      // yards off the ball) for the tactical camera.
      // From behind your own defense the box is every defender (the deep ones counted at most
      // sixteen yards off the ball, so the lens sits behind the safeties, not among them) and
      // the offense inside the numbers. A kickoff frames the kicking unit and the return
      // team's front line; the deep returners come into the shot once the ball is in the air.
      // An upright phone has no width for the men split wide: it frames the middle of the field.
      // (With a pass of yours called it stands a little farther back, to see who you can throw to: the
      // men who still do not fit are numbered at the edges, see screens/targets.js.)
      const tall = this.camera.aspect < 1.1, aim = !f.defView && !lp.kick && !lp.preview && !lp.p2 && lp.kind === 'pass', in2 = tall ? (aim ? 12 : 9.5) : aim ? 16 : 12.5;
      const inBox = lp.kick?.ko ? (p) => (p.side === 'off' || p.x < 22) && (!tall || Math.abs(p.y) < 15)
        : f.defView ? (p) => p.side === 'def' && !tall || Math.abs(p.y) < in2
        : (p) => Math.abs(p.y) < in2 && (p.side === 'off' || p.x < 7.5);
      const deep = lp.kick?.ko ? null : f.defView ? 16 : 7.5;
      for (const p of lp.players) if (inBox(p)) body(p, p.side === 'def' && deep != null ? los.x + this.dir * deep : null);
      f.nBox = f.pts.length;
      for (const p of lp.players) if (!inBox(p)) body(p, p.side === 'def' ? los.x + this.dir * 11 : null);
      // Straight behind a passer under center a big back hides him, the ball and the snap: the lens
      // goes up as far as it takes to look over him.
      if (!f.defView && !lp.kick) {
        const at = (p) => p.home ?? p, Q = at(lp.off.QB);
        for (const p of lp.players) {
          if (p.side !== 'off' || at(p).x > Q.x - 2 || Math.abs(at(p).y - Q.y) > 1) continue;
          const a = this.actorOf(p);
          if (a) f.tilt = Math.max(f.tilt, 9 * clampN(((a.fig?.template.height ?? a.body.height) * (p.fit ?? 1) - 1.7) / 0.35, 0, 1));
        }
      }
      this.world(-2, 0, 0, f.focus);
      f.shot = 'pre';
      set('PRE_SNAP');
    } else if (lp.phase === 'dead') {
      const c = lp.carrier ?? lp.ball.holder;
      const at = c ? { x: lp.spotX ?? c.x, y: c.y } : { x: b.x, y: b.y };
      this.world(at.x, at.y, 0, f.focus);
      near(at, 4.5);
      pt(f.focus.x, 0, f.focus.z);
      // Down on the turf: the lens swings round to the clear side of the pile, with the stands
      // behind it, and looks over whoever is still in the way.
      if (c) { star(c, 0.35); if (lp.tackle || lp.end?.how === 'slide') f.yaw = this.orbitFor(lp, f.focus); }
      f.shot = 'post';
      set('POST_PLAY');
    } else if (lp.tackle) {
      const k = lp.tackle.c;
      this.world(k.x, k.y, 0, f.focus);
      near(k, 4.5);
      star(k, 0.5);
      f.yaw = this.orbitFor(lp, f.focus) * 0.5;
      f.shot = 'run';
      set('TACKLE');
    } else if (b.state === 'air' && lp.kick?.F) {
      // A kick in the air (a field goal has its own shot, see heroShot). A kickoff or a punt: the
      // ball, where it comes down, the returner under it and the cover men closing on him,
      // with the Pokémon you control in the shot whenever he is in the race for it.
      const K = lp.kick, T = K.F;
      const u = clampN((lp.t - T.t0) / T.T, 0, 1);
      const lead = 0.45 + u * 0.55;
      this.world(T.sx + (T.tx - T.sx) * lead, T.sy + (T.ty - T.sy) * lead, 0, f.focus);
      // Seen from behind the returner (your kick coming to you) the shot waits with him, like
      // a return camera, and the ball drops into it.
      const fromReturn = f.defView;
      // The kick cuts straight to the return camera (the lens before the kick stood among the
      // return team's front line, in front of the returner). Both ends look up more than a play
      // from scrimmage does: the ball hangs against the stands and the lights, and the man under
      // it stands at the bottom of the frame.
      if (fromReturn && f.state !== 'PASS_FLIGHT') this.snapNext = true;
      f.tilt = fromReturn ? -8 : -4;
      const ballIn = !fromReturn || Math.hypot(b.x - T.tx, b.y - T.ty) < 16;
      // And the twenty yards in front of him, where the coverage comes from and the return goes.
      if (fromReturn) { const up = this.world(T.tx - 16, T.ty * 0.6); pt(up.x, 0, up.z); }
      if (fromReturn) this.world(T.tx + (b.x - T.tx) * 0.25, T.ty, 0, f.focus);
      // (Low as it is, the lens sees a ball a dozen yards up anyway: counting it at that height
      // would only push it back over the stands. The ball is counted near the turf.)
      if (ballIn) { const bw = this.world(b.x, b.y, Math.min(b.z, 5)); pt(bw.x, bw.y, bw.z); }
      const land = this.world(T.tx, T.ty);
      pt(land.x, 0, land.z);
      near({ x: T.tx, y: T.ty }, fromReturn ? 6 : 9);
      if (K.returner) body(K.returner);
      // Your cover man: you are steering him, so he stays in the shot.
      const me = lp.p2 ? null : lp.control;
      if (me && me !== K.returner) body(me);
      f.shot = 'pass';
      set('PASS_FLIGHT');
    } else if (lp.kick && !lp.carrierSet && (b.state === 'loose' || b.state === 'onside')) {
      this.world(b.x, b.y, 0, f.focus);
      pt(f.focus.x, 0, f.focus.z);
      near(b, 8);
      f.shot = 'run';
      set('RUN');
    } else if (b.state === 'air' && lp.thrown) {
      const T = lp.thrown;
      const u = clampN((lp.t - T.t0) / T.T, 0, 1);
      this.world(T.sx + (T.tx - T.sx) * (0.35 + u * 0.65), T.sy + (T.ty - T.sy) * (0.35 + u * 0.65), 0, f.focus);
      // The ball, where it comes down, and the receiver and defenders around that spot. (A lens
      // this low can never fit a ball that is higher than it is in with them: it is counted near
      // the turf, and the lens tilts up as far as it takes to have it in the picture.)
      const bw = this.world(b.x, b.y, b.z), C = this.rig.cal.gameplay, L = this.rig.pos;
      const el = Math.atan2(bw.y - L.y, Math.max(4, Math.hypot(bw.x - L.x, bw.z - L.z))) * 180 / Math.PI;
      f.tilt = clampN(C.fov * 0.43 - C.pitch - (f.defView ? 4 : 0) - el, -10, 0);
      // From behind your own defense it is coming toward the lens, which waits for it behind the
      // spot it comes down on, with the man you are steering there in the shot.
      const me = lp.p2 ? null : lp.control;
      if (!f.defView) pt(bw.x, Math.min(bw.y, 2.2), bw.z);
      else if (me && Math.hypot(me.x - T.tx, me.y - T.ty) < 22) body(me);
      const land = this.world(T.tx, T.ty);
      pt(land.x, 0, land.z);
      near({ x: T.tx, y: T.ty }, 6);
      // The man it is thrown to, wherever he is: a pass never cuts to an empty patch of turf.
      if (T.target && Math.hypot(T.target.x - T.tx, T.target.y - T.ty) >= 6) body(T.target);
      if (u < 0.35 && !f.defView) body(lp.off.QB);
      f.shot = 'pass';
      set('PASS_FLIGHT');
    } else if (caught && lp.carrier) {
      const c = lp.carrier;
      this.world(c.x + c.vx * 0.2, c.y + c.vy * 0.2, 0, f.focus);
      near(c, 7);
      star(c);
      f.shot = 'run';
      set('CATCH');
    } else if (lp.carrierSet) {
      // Lead the carrier: where he will be in a moment, and everyone around him.
      const c = lp.carrier ?? lp.ball.holder;
      if (c) {
        // A kick return runs at full speed through a field of blockers and cover men: it
        // leads further and frames a wider ring, so the lanes opening ahead of him show.
        const ret = !!lp.kick;
        this.world(c.x + c.vx * (ret ? 0.7 : 0.5), c.y + c.vy * 0.35, 0, f.focus);
        // (From behind him, whoever he has left behind him is out of it, and would only push the lens
        // back: men close to it take up the most width.)
        if (ret || f.defView) near(c, ret ? 11 : 7);
        else for (const p of lp.players) if (Math.hypot(p.x - c.x, p.y - c.y) < (p.x < c.x - 1.6 ? 2.6 : 6.4)) body(p);
        star(c);
        f.vx = this.dir * c.vx; f.vz = this.dir * c.vy;
        const lead = this.world(c.x + c.vx * (ret ? 1.4 : 0.9), c.y + c.vy * 0.6);
        pt(lead.x, 0, lead.z);
        // Your own man chasing the play (a tackler you switched to) stays in the shot.
        const me = lp.p2 ? null : lp.control;
        if (me && me !== c && Math.hypot(me.x - c.x, me.y - c.y) < 22) body(me);
      } else { this.world(b.x, b.y, 0, f.focus); pt(f.focus.x, 0, f.focus.z); }
      f.shot = 'run';
      set('RUN');
    } else {
      // The pocket: the passer, both lines and the routes (the deep ones counted at most
      // eighteen yards out and the wide ones eighteen across, so the shot widens with them
      // without leaving the pocket).
      const q = lp.snapTo ?? lp.off.QB ?? b;
      this.world(Math.max(q.x, lp.kick ? -16 : -9) + 3, q.y * 0.4, 0, f.focus);
      // (A run has no use for the receivers out wide: it stays in on the line. And from behind
      // your own defense a deep route runs at the lens, which would back off up the stands to
      // keep it: it is counted a dozen yards out, and may run past. On an upright phone the widest
      // run off the sides, or everyone would be a speck; the throw buttons say who is open.)
      const wide = lp.kind === 'pass' ? 99 : 11, dx = f.defView ? 12 : 18, dz = this.camera.aspect < 1.1 ? (f.defView ? 9.5 : 12) : f.defView ? 14 : 18;
      for (const p of lp.players) {
        if (p.side === 'off' && Math.abs(p.y) < wide || Math.abs(p.y) < 9 && p.x < 8) body(p, los.x + this.dir * dx, dz);
      }
      // From behind your own defense the passer is the man to watch, over your line, and the man
      // you are steering stays in it as he drops into coverage.
      if (f.defView) { star(q); if (lp.control && !lp.p2) body(lp.control, los.x + this.dir * 17, 18); }
      f.shot = lp.kind === 'pass' ? 'pass' : 'run';
      set(lp.kind === 'pass' ? 'DROPBACK' : 'RUN');
    }
    // Remember the last live framing: the result holds on it.
    if (!f.pre) { f.held ??= []; f.held.length = f.pts.length; f.pts.forEach((v, i) => { f.held[i] = (f.held[i] && f.held[i] !== v ? f.held[i] : new THREE.Vector3()).copy(v); }); }
    return f;
  }

  // The one a big play belongs to, once he can be shown: the scorer; whoever got to the
  // quarterback or came away with the ball, if he is back on his feet while there is still time
  // to look at him before the result gives way to the next call.
  starOf(lp) {
    if (lp.preview || !lp.end) return null;
    // (A score is what the officials gave, see frame(): if they brought him down for it, once he is up.)
    const c = lp.carrier, given = lp.scored ?? lp.end.how === 'td';
    if (lp.end.how === 'td') return given ? c : null;
    if (!(lp.tDead > 0.25 && lp.tDead < (given ? 2.2 : 1.5))) return null;
    // (Whoever is celebrating for the lens, see live/aftermath.js.)
    const p = given ? c : lp.after ? lp.after.star : lp.end.how === 'sack' ? lp.end.tackler : lp.result?.turnover && c?.side === 'def' ? c : null, a = this.actorOf(p);
    return a && !p.downed && !(a.anim.fallK > 0.15) ? p : null;
  }

  // The staged shots, which stand where the picture is instead of fitting everyone in:
  //   a big play     low in front of the scorer (or of the one who made the sack or took the ball
  //                  away), the nearest corner of the stands and its lights behind him, drifting
  //                  round him as his team arrives
  //   a field goal   from behind the kicker, the lens closing in on the posts as the ball flies
  //   a kick to you  low behind your returner, looking up with him at the ball in the lights
  //   your own kick  a crane: up with the ball, downfield behind it, and down on the returner
  // Returns { pos, look, fov }, or null when the play is not in one. (easeIn: the lens moves into
  // it instead of cutting to it; runOn: it moves on into the next shot the same way.)
  heroShot(lp) {
    const H = this.heroV ?? (this.heroV = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40, at: new THREE.Vector3(), lp: null, a: 0, side: 1, runOn: false });
    if (this.reel?.lp === lp) return this.reelShot(H);
    if (this.rig.mode === 'tactical' || lp.preview) return null;
    H.steady = false;
    const K = lp.kick;
    const kicked = K?.F && (K.ko || K.punt) && lp.ball.state === 'air' && this.rig.mode !== 'broadcast';
    const ret = kicked && this.frm.defView ? this.actorOf(K.returner) : null;
    if (kicked && !this.frm.defView) {
      // Your own kick: the lens goes up with the ball and downfield behind it, over the men
      // running under it, and comes down with it on the returner.
      const T = K.F, D = this.dir, b = this.world(lp.ball.x, lp.ball.y, lp.ball.z ?? 0), land = this.world(T.tx, T.ty);
      const me = lp.p2 ? null : this.actorOf(lp.control), half = Math.tan((this.rig.cal.gameplay.fov * (this.camera.aspect < 1.1 ? 1.35 : 1) * Math.PI) / 360);
      const y = 4.4 + clampN((b.y - 4) * 0.6, 0, 16), dn = Math.atan(0.86 * half), up = Math.atan(0.8 * half);
      let lx = b.x - D * (12.5 + b.y * 0.36);
      // Your cover man stays in it, if he is in the race at all (the kicker himself is not).
      const run = me && lp.control !== lp.kicker && (land.x - me.pos.x) * D > -4 ? me : null;
      if (run) lx = D * Math.min(lx * D, run.pos.x * D - Math.max(6, y / Math.tan(dn + 0.2)));
      const start = this.world(T.sx, T.sy);
      H.pos.set(clampN(D * Math.max(lx * D, start.x * D - 13), -19, 119), y, start.z * 0.3 + (b.z * 0.6 + land.z * 0.1));
      H.fov = this.rig.cal.gameplay.fov;
      // Aimed between the ball at the top of the picture and the lowest man who has to be in it.
      const eb = Math.atan2(b.y - y, Math.max(3, Math.abs(b.x - H.pos.x))), low = run ? Math.min(Math.abs(run.pos.x - H.pos.x), Math.abs(land.x - H.pos.x)) : Math.abs(land.x - H.pos.x);
      const lo = eb - up, hi = -Math.atan2(y, Math.max(3, low)) + dn, el = lo > hi ? (lo + hi) / 2 : clampN(-0.1, lo, hi);
      const turn = Math.atan2((b.z + land.z) / 2 - H.pos.z, Math.max(8, Math.abs(land.x - H.pos.x)));
      H.look.set(H.pos.x + D * Math.cos(el) * Math.cos(turn) * 20, y + Math.sin(el) * 20, H.pos.z + Math.cos(el) * Math.sin(turn) * 20);
      H.runOn = true; H.easeIn = true;
      return H;
    }
    H.easeIn = false;
    if (ret) {
      // He and the spot it comes down on stand at the bottom of the frame; the lens tilts up
      // only as far as it takes to keep the ball in the picture, so it rises with the kick, and
      // comes down with it to the view the return is run from.
      const T = K.F, land = this.world(T.tx, T.ty), b = this.world(lp.ball.x, lp.ball.y, lp.ball.z ?? 0), D = this.dir, y = 3.1;
      H.at.set((land.x + ret.pos.x) / 2, 0, (land.z + ret.pos.z) / 2);
      H.fov = this.rig.cal.gameplay.fov;
      const half = Math.tan((H.fov * (this.camera.aspect < 1.1 ? 1.35 : 1) * Math.PI) / 360);
      // As close behind him as leaves room for a ball at the top of its flight over his head.
      let lx = 0, feet = 0, far = 0, most = 0, need = 0;
      for (let back = 10.5; back < 21; back += 0.5) {
        lx = clampN(H.at.x + D * (back + Math.hypot(land.x - ret.pos.x, land.z - ret.pos.z) * 0.7), -19, 119);
        // (Not in among the goalposts: just in front of them, or well behind.)
        const past = D > 0 ? lx - 108.6 : -8.6 - lx;
        if (past > 0 && past < 3.4) lx -= D * past;
        feet = Math.max(4, Math.min(Math.abs(lx - land.x), Math.abs(lx - ret.pos.x))); far = Math.max(3, Math.abs(lx - b.x));
        most = Math.atan(0.8 * half) - Math.atan(y / feet); need = Math.atan((b.y - y) / far) - Math.atan(0.78 * half);
        if (need <= most) break;
      }
      H.pos.set(lx, y, H.at.z * 0.94);
      const el = Math.min(most, Math.max(-0.16, need));
      const br = Math.atan2(ret.pos.z - H.pos.z, Math.abs(ret.pos.x - H.pos.x)), bb = Math.atan2(b.z - H.pos.z, far);
      const turn = clampN((br + bb) / 2, br - 0.3, br + 0.3);
      H.look.set(H.pos.x - D * Math.cos(el) * Math.cos(turn) * 20, y + Math.sin(el) * 20, H.pos.z + Math.cos(el) * Math.sin(turn) * 20);
      H.runOn = true;
      return H;
    }
    if (K?.F && !K.ko && !K.punt && !reduceMotion && !this.heroNow && (K.stage === 'air' || /^fg_/.test(lp.end?.how ?? ''))) {
      const T = K.F, u = clampN((lp.t - T.t0) / T.T, 0, 1), k = u * u * (3 - 2 * u);
      const from = this.world(T.sx, T.sy), post = from.x + this.dir * (lp.goalX + 10 - T.sx), far = Math.abs(post - from.x) + 9;
      // (Off to the side the kicker does not come up from, so he never stands in front of it.)
      const kp = this.actorOf(lp.kicker), side = H.kickLp === lp ? H.kickSide : (H.kickLp = lp, H.kickSide = kp && kp.pos.z < from.z ? 1 : -1);
      H.pos.set(from.x - this.dir * (9.5 - k * 2.5), 3.3 + k * 0.6, from.z + side * 3.4);
      // The ball where it is drawn, giving way to the posts as it reaches them.
      const b = this.world(lp.ball.x, lp.ball.y, Math.max(1.2, lp.ball.z ?? 1)), w = clampN((u - 0.45) / 0.4, 0, 1);
      H.look.set(b.x + (post - b.x) * w, b.y + (6 - b.y) * w, b.z * (1 - w));
      H.fov = 46 + (clampN((2 * Math.atan(11.5 / far)) / (Math.PI / 180), 17, 40) - 46) * k;
      H.runOn = false;
      return H;
    }
    if (lp.phase !== 'dead' || !this.heroNow || this.hero?.lp !== lp) return null;
    const c = this.actorOf(this.hero.p);
    if (!c) return null;
    const t = this.last / 1000 - this.hero.t0 + 0.55, h = c.fig?.template.height ?? c.body.height;
    const corner = () => Math.atan2((c.pos.z >= 0 ? 37 : -37) - H.at.z, (c.pos.x > 50 ? 124 : -24) - H.at.x);
    if (H.lp !== lp) {
      H.lp = lp; H.at.copy(c.pos);
      // (From the goalposts to the kicker it is a cut: he stands behind the lens that watched his kick.)
      if (K && !K.ko && !K.punt) this.snapNext = true;
      // Looking toward the corner, from whichever side of it the fewest bodies are in the way: right
      // in front of him, or anywhere in the picture and so near the lens that they fill it.
      let bc = Infinity;
      const R0 = 5.2 + h * 0.95, wide = Math.atan(Math.tan(0.35) * Math.max(0.6, this.camera.aspect));
      for (const off of [0, 0.35, -0.35, 0.75, -0.75, 1.15, -1.15, 1.6, -1.6, 2.1, -2.1, 2.6, -2.6]) {
        const a = corner() + off, hx = Math.cos(a), hz = Math.sin(a), px = c.pos.x - hx * R0, pz = c.pos.z - hz * R0;
        // (On the grass, and out of the goalposts.)
        if (off && (px < -20 || px > 120 || Math.abs(pz) > 28 || (Math.abs(pz) < 4.5 && (Math.abs(px - 110) < 2.4 || Math.abs(px + 10) < 2.4)))) continue;
        let cost = Math.abs(off) * 0.55;
        for (const o of this.actors.values()) {
          if (o === c || !o.root.visible) continue;
          const ox = o.pos.x - c.pos.x, oz = o.pos.z - c.pos.z, along = -(ox * hx + oz * hz), across = Math.abs(ox * hz - oz * hx), d = R0 - along;
          if (along < 0.3 || d < 0.3) continue;
          if (across < o.body.r + 0.7) cost += 1.4;
          else if (Math.atan2(across - o.body.r - 0.8, d) < wide) cost += Math.min(1.3, (2 * o.body.r) / d);
        }
        if (cost < bc) { bc = cost; H.a = a; H.side = off >= 0 ? 1 : -1; }
      }
    }
    H.at.lerp(c.pos, 0.2);
    // At the end of the game the lens goes back and up from him to his whole team while the final
    // card comes in, keeps them above it, and swings slowly to and fro for as long as it is up.
    const won = !!lp.after?.final, e = won ? clampN((t - 2.4) / 3.2, 0, 1) : 0, k = e * e * (3 - 2 * e), low = Math.min(0.45, this.inset / Math.max(1, this.el.clientHeight));
    const a = H.a + H.side * (won ? 0.45 * Math.sin(t * 0.15) : Math.min(0.5, t * 0.09)), R = Math.max(3.2, 5.4 - t * 0.5) + h * 0.95 + k * 4.5;
    H.fov = 40; H.runOn = false;
    H.pos.set(H.at.x - Math.cos(a) * R, 0.75 + h * 0.3 + Math.min(0.6, t * 0.12) + k * 0.5, H.at.z - Math.sin(a) * R);
    // (Then his feet stand just above the card, with the stands full behind them.)
    const y = h * 0.78 + 0.5;
    H.look.set(H.at.x, y + (Math.min(y, (0.92 - 2 * low) * R * Math.tan((H.fov * Math.PI) / 360)) - y) * k, H.at.z);
    // He plays to the camera.
    c.faceTo = Math.atan2(H.pos.x - c.pos.x, H.pos.z - c.pos.z);
    return H;
  }

  // A highlight (see reelOf in live3d.js) is shot the other way round: a lens down on the grass ahead
  // of the man it is about stays where it is and follows him, close up while he is far off, opening
  // as he comes. Where it stands is chosen here, once: everybody's way through the clip is known
  // (tape: [{ t, at: [[x, y]] }], in seconds from the moment itself), so it goes where nobody is
  // between it and him, or runs it over. face: ahead of him as the offense goes (1) or facing it (-1).
  setReel(R) {
    this.reel = null; this.stadium.turn = 0;
    const p = R?.lp.players[R.who], a = p && this.actorOf(p);
    if (!a || !R.tape.length) return;
    const near = R.tape.reduce((q, s) => (Math.abs(s.t) < Math.abs(q.t) ? s : q)), at = this.world(near.at[R.who][0], near.at[R.who][1], 0, new THREE.Vector3());
    const way = this.dir * R.face > 0 ? 0 : Math.PI, pos = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
    const wide = R.lp.players.map((q) => this.actorOf(q)?.body.r ?? 0.6);
    let best = Infinity;
    for (const turn of [0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2]) for (const back of [8, 10, 6.5]) {
      const x = at.x + Math.cos(way + turn) * back, z = at.z + Math.sin(way + turn) * back;
      // (On the grass, off the benches and out of the goalposts.)
      if (x < -21 || x > 121 || Math.abs(z) > 28.5 || Math.abs(z) < 4.5 && (Math.abs(x - 110) < 2.6 || Math.abs(x + 10) < 2.6)) continue;
      let cost = Math.abs(turn) + Math.abs(back - 8) * 0.12;
      for (const s of R.tape) {
        const w = Math.abs(s.t) < 0.8 ? 0.5 : 0.2;
        this.world(s.at[R.who][0], s.at[R.who][1], 0, to);
        const hx = to.x - x, hz = to.z - z, L = Math.hypot(hx, hz) || 1;
        if (L < 3.2) cost += w * 4;
        for (let i = 0; i < s.at.length; i++) {
          if (i === R.who) continue;
          this.world(s.at[i][0], s.at[i][1], 0, from);
          const ox = from.x - x, oz = from.z - z, along = (ox * hx + oz * hz) / L;
          if (Math.hypot(ox, oz) < wide[i] + 1.3) cost += w * 4;
          else if (along > 0.5 && along < L - 0.6 && Math.abs(ox * hz - oz * hx) / L < wide[i] + 0.25) cost += w * (along < 5 ? 2.4 : 1);
        }
      }
      if (cost < best) { best = cost; pos.set(x, 0, z); }
    }
    if (best === Infinity) return;
    // (The main light comes from over the lens's shoulder.)
    const o = this.stadium.sunOffset, sun = Math.atan2(o.z, o.x), lens = Math.atan2(pos.z - at.z, pos.x - at.x), off = Math.atan2(Math.sin(sun - lens), Math.cos(sun - lens));
    this.stadium.turn = clampN(off, -0.75, 0.75) - off;
    this.reel = { lp: R.lp, a, pos, look: null };
  }
  reelShot(H) {
    const R = this.reel, a = R.a, h = a.fig?.template.height ?? a.body.height, y = 0.95 + h * 0.2, d = Math.hypot(a.pos.x - R.pos.x, a.pos.z - R.pos.z);
    const want = _v.set(a.pos.x, h * 0.62 + Math.min(0.9, d * 0.03), a.pos.z);
    if (!R.look) R.look = want.clone(); else R.look.lerp(want, 1 - Math.exp(-(this.rig.dt ?? 0.016) * 11));
    H.pos.set(R.pos.x, y, R.pos.z); H.look.copy(R.look);
    H.fov = clampN((2 * Math.atan(h / (0.72 * Math.max(1, d)))) / (Math.PI / 180), 15, 46);
    H.steady = true; H.runOn = false; H.easeIn = false;
    return H;
  }

  // Nobody walks past right in front of the lens in a staged shot, filling the picture: whoever comes
  // that close is left out of it, from the cut on or from before he would come into view (never while
  // he is in it). cut: this frame begins the shot. Returns who is not to be drawn.
  clearLens(f, cut) {
    const out = this.unseen ?? (this.unseen = new Set());
    if (!f.hero || this.heroV.runOn || this.lp?.after?.final) { out.clear(); return out; }
    if (cut) out.clear();
    const star = this.reel?.lp === this.lp ? this.reel.a : this.actorOf(this.hero?.p), C = this.camera, lx = this.rig.look.x - C.position.x, lz = this.rig.look.z - C.position.z, L = Math.hypot(lx, lz) || 1;
    const wide = Math.atan(Math.tan((C.fov * Math.PI) / 360) * C.aspect);
    // (In the scorer's own shot nobody at all stands or walks between the lens and him: his team is
    // beside him and behind him.)
    const own = !!star && !this.reel && this.lp?.phase === 'dead';
    for (const a of this.actors.values()) {
      if (a === star || out.has(a) || !a.root.visible) continue;
      // (As wide as he is with his wings or his tail.)
      const ox = a.pos.x - C.position.x, oz = a.pos.z - C.position.z, d = Math.hypot(ox, oz), r = Math.max(a.body.r, a.body.foot?.side ?? 0);
      if (d > (own ? L - 0.9 + a.body.r * 0.3 : Math.min(r + 2.4, L - 1.2))) continue;
      const along = (ox * lx + oz * lz) / L, off = Math.abs(Math.atan2(ox * lz - oz * lx, along * L)) - Math.asin(Math.min(1, r / Math.max(r, d)));
      if (cut || off > wide) out.add(a);
    }
    return out;
  }

  // The down box and the stake are in the hands of the two men on the chains (arena/sideline.js),
  // who walk to the new spot and step back from a runner.
  chains() {
    const [box, stake] = this.stadium.sideline.crew;
    if (!stake) return;
    for (const [pole, man] of [[this.downBox, box.m], [this.stake, stake.m]]) { pole.position.x = man.position.x; pole.position.z = -(HALF_W + 1.6) + man.position.z; }
    this.stake.visible = stake.m.visible;
  }

  // Which way round a pile the lens swings once the man is down: the side with the fewest bodies
  // between it and him, and of two as clear the one that puts the nearer stands behind him.
  // (Chosen at the hit and looked at once more at the whistle, when everyone has arrived: it
  // changes its mind only for a clearly better side.)
  orbitFor(lp, at) {
    const dead = lp.phase === 'dead', O = this.orbit;
    if (O?.lp === lp && (O.dead || !dead)) return O.yaw;
    // (The simulation has chosen it, and clears the way: see pileView in live/aftermath.js.)
    const told = dead ? lp.after?.view?.yaw : lp.tackle?.yaw;
    if (told != null) { this.orbit = { lp, yaw: told, dead }; return told; }
    const s = this.view ?? this.dir;
    let yaw = 0, bc = Infinity;
    for (const y of [0.45, -0.45, 0.8, -0.8, 1.15, -1.15, 1.5, -1.5]) {
      const hx = s * Math.cos(y), hz = Math.sin(y);
      let c = Math.abs(y) * 0.6 - 0.6 * Math.sign(hz) * clampN(at.z / 10, -1, 1) - (O?.lp === lp && O.yaw === y ? 1 : 0);
      for (const o of this.actors.values()) {
        if (!o.root.visible) continue;
        const ox = o.pos.x - at.x, oz = o.pos.z - at.z, along = -(ox * hx + oz * hz);
        if (along < 0.6 || along > 13 || Math.abs(ox * hz - oz * hx) > o.body.r + 0.5) continue;
        c += (o.fig?.template.height ?? o.body.height) / (1 + along * 0.12);
      }
      if (c < bc) { bc = c; yaw = y; }
    }
    this.orbit = { lp, yaw, dead };
    return yaw;
  }

  // ---------- effects ----------
  updateFx(t, dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i], u = (t - f.t0) / f.dur;
      if (u >= 1) { this.scene.remove(f.obj); f.dispose?.(); this.fx.splice(i, 1); continue; }
      f.update(u, dt);
    }
  }

  addFx(obj, dur, update, dispose) {
    this.scene.add(obj); update(0, 0);
    this.fx.push({ obj, t0: performance.now() / 1000, dur, update, dispose });
    if (this.fx.length > 140) { const f = this.fx.shift(); this.scene.remove(f.obj); f.dispose?.(); }
  }

  // A penalty flag tossed onto the turf at pos: it flutters down, then lies there.
  dropFlag(pos) {
    if (!pos) return;
    const m = new THREE.Mesh(FLAG_GEO, new THREE.MeshBasicMaterial({ color: '#ffd23f', side: THREE.DoubleSide }));
    const x = pos.x + 0.8, z = pos.z + 0.6;
    m.position.set(x, reduceMotion ? 0.05 : 3, z);
    m.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI);
    this.scene.add(m);
    (this.flags ??= []).push(m);
    if (reduceMotion) return;
    const t0 = performance.now();
    const fall = () => {
      if (!m.parent) return;
      const u = Math.min(1, (performance.now() - t0) / 700);
      m.position.y = 0.05 + (1 - u) * (1 - u) * 3;
      m.rotation.z += 0.12 * (1 - u);
      if (u < 1) requestAnimationFrame(fall);
    };
    requestAnimationFrame(fall);
  }
  clearFlags() {
    for (const m of this.flags ?? []) { this.scene.remove(m); m.material.dispose(); }
    this.flags = [];
  }

  burst(pos, color, size) {
    if (!pos || reduceMotion) return;
    const ring = new THREE.Mesh(BURST_GEO, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, fog: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(pos.x, 0.06, pos.z);
    this.addFx(ring, 0.45, (u) => { const s = 0.6 + u * 2.4 * size; ring.scale.set(s, s, 1); ring.material.opacity = 0.75 * (1 - u); }, () => ring.material.dispose());
  }

  // Type theater: a contact where the typing showed. Super effective is a big burst in the
  // attacker's type colour with a shake; not very effective a small dull puff; no effect a pale
  // ripple. The game's own line for it floats up over the pair.
  typeFx(a, b, fx, type) {
    if (!a || !b) return;
    const at = b.pos.clone().lerp(a.pos, 0.4);
    const col = TYPE_COLORS[type] ?? '#ffffff';
    if (fx === 'se') {
      this.burst(at, col, 1.6); this.burst(at, '#ffffff', 0.9);
      b.flash = Math.max(b.flash ?? 0, 0.6);
      this.rig.shake = Math.max(this.rig.shake, 0.28);
      sfx('super');
    } else if (fx === 'nve') {
      this.burst(at, '#9aa3a0', 0.5);
      sfx('weak');
    } else {
      this.burst(at, '#dfe8ff', 0.9);
      sfx('immune');
    }
    this.floatText(at, { se: 'SUPER EFFECTIVE!', nve: 'not very effective...', immune: 'NO EFFECT' }[fx], fx === 'nve' ? '#c9d1ce' : col, fx === 'se' ? 1.6 : 1.1);
  }

  // A line of text that rises and fades over a spot on the field.
  floatText(pos, text, color, size = 1) {
    if (!pos) return;
    const tex = floatTexture(text, color);
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false }));
    m.renderOrder = 20;
    // Sized for the lens: the same share of the picture up close as from across the field, and
    // clear above the bodies it is about.
    // (No wider than the picture, which on an upright phone is little.)
    const C = this.camera, far = C.position.distanceTo(pos), room = 2 * far * Math.tan((C.fov * Math.PI) / 360) * C.aspect;
    const h = Math.min(0.9 * size * clampN(far / 20, 0.45, 1.3), (room * 0.8) / 6.6), y0 = 3 + h * 0.5;
    m.scale.set(h * 6, h, 1);
    const x0 = pos.x, z0 = pos.z;
    m.position.set(x0, y0, z0);
    const rise = reduceMotion ? 0 : 1.1;
    // Two at one spot (a tackle broken, and the next man's) would print over each other: the
    // older one makes room and moves up a line.
    const w = { x: x0, z: z0, up: 0, lift: 0, u: 0 }; for (const o of this.words) if (Math.hypot(o.x - x0, o.z - z0) < 8) o.up += h * 0.95;
    this.words.push(w);
    this.addFx(m, 1.05, (u) => {
      w.lift += (w.up - w.lift) * Math.min(1, (u - w.u) * 16); w.u = u;
      m.position.y = y0 + u * rise + w.lift;
      const pop = reduceMotion ? 1 : u < 0.12 ? 0.6 + (u / 0.12) * 0.5 : 1.1 - Math.min(0.1, (u - 0.12));
      m.scale.set(h * 6 * pop, h * pop, 1);
      // Whole, and clear of the scorebug and the badges at the top, wherever the lens has gone.
      _v2.set(x0, m.position.y, z0);
      const k = 2 * C.position.distanceTo(_v2) * Math.tan((C.fov * Math.PI) / 360), hw = (h * 6 * pop) / (k * C.aspect), hh = (h * pop) / k;
      _v2.project(C);
      const px = clampN(_v2.x, Math.min(0, hw - 0.96), Math.max(0, 0.96 - hw)), py = Math.min(_v2.y, 0.7 - hh);
      if (_v2.z < 1 && (px !== _v2.x || py !== _v2.y)) m.position.copy(_v2.set(px, py, _v2.z).unproject(C)); else { m.position.x = x0; m.position.z = z0; }
      m.material.opacity = u > 0.7 ? (1 - u) / 0.3 : 1;
    }, () => { m.material.dispose(); tex.dispose(); const i = this.words.indexOf(w); if (i >= 0) this.words.splice(i, 1); });
  }

  dust(pos, vx, vy) {
    if (!pos || reduceMotion) return;
    const m = new THREE.Mesh(DUST_GEO, new THREE.MeshBasicMaterial({ color: '#cfc3a4', transparent: true, depthWrite: false }));
    const l = Math.hypot(vx, vy) || 1, side = (Math.random() - 0.5) * 0.5;
    // Behind the feet, drifting back and up. World x is field x, world z is field y.
    const x0 = pos.x - (vx / l) * 0.5 + (vy / l) * side, z0 = pos.z - (vy / l) * 0.5 - (vx / l) * side;
    this.addFx(m, 0.5, (u) => {
      m.position.set(x0 - (vx / l) * u * 0.6, 0.12 + u * 0.45, z0 - (vy / l) * u * 0.6);
      m.scale.setScalar(0.7 + u * 1.6);
      m.material.opacity = 0.5 * (1 - u);
    }, () => m.material.dispose());
  }

  confetti(pos, color) {
    if (!pos || reduceMotion) return;
    const cols = [color, '#ffd23f', '#ffffff', '#4fc3f7', '#ff7a59'];
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(CONFETTI_GEO, new THREE.MeshBasicMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide, forceSinglePass: true, transparent: true }));
      const vx = (Math.random() - 0.5) * 9, vz = (Math.random() - 0.5) * 9, vy = 7 + Math.random() * 7, spin = (Math.random() - 0.5) * 20;
      const x0 = pos.x, z0 = pos.z;
      this.addFx(m, 2.4, (u) => {
        const tt = u * 2.4;
        m.position.set(x0 + vx * tt * 0.7, Math.max(0.05, 1 + vy * tt - 5 * tt * tt), z0 + vz * tt * 0.7);
        m.rotation.set(tt * spin, tt * spin * 0.7, 0);
        // (A scrap coming down right in front of the lens is not a sheet across the picture.)
        m.scale.setScalar(Math.min(1, m.position.distanceTo(this.camera.position) / 4) || 0.01);
        m.material.opacity = u > 0.75 ? (1 - u) * 4 : 1;
      }, () => m.material.dispose());
    }
  }

  // ---------- view ----------
  snapCamera() { this.snapNext = true; this.inset = this.insetWant; }
  // The game loop's play state (see app.js setState): the camera holds on the spot during
  // RESULT and the players stay down until NEXT_DOWN.
  setState(st) { this.gameState = st; }
  setInset(px) { this.insetWant = Math.max(0, px || 0); }
  // A panel over the right of the view (the menu): the picture slides left by half its width.
  setSideInset(px) { this.sideWant = Math.max(0, px || 0); }
  setCameraMode(m) { this.rig.setMode(m); if (this.lp?.phase === 'pre') this.drawArt(); }
  setWeatherFx(on) { this.weatherFx = on; if (this.lp) this.stadium.setWeather(this.lp.g.weather, on); }
  setQuality(q) { this.quality = q; this.applyRatio(q === 'high' ? this.maxRatio : q === 'low' ? Math.min(1, this.maxRatio) * 0.75 : this.ratio); this.renderer.shadowMap.enabled = q !== 'low'; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }

  // The call sheet covers the bottom of the view between plays: the camera frames the
  // formation in the part of the screen above it (see CameraRig.target), easing as the sheet
  // comes and goes.
  applyInset(k) {
    this.inset += (this.insetWant - this.inset) * k;
    this.side = (this.side ?? 0) + ((this.sideWant ?? 0) - (this.side ?? 0)) * k;
    if (this.side < 0.5 && !this.sideWant) this.side = 0;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (this.side && w && h) this.camera.setViewOffset(w, h, this.side / 2, 0, w, h);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }

  // Resolution scaling: drop the pixel ratio when most frames run long, raise it again when they
  // all arrive on time. (A 60 Hz screen never reports a frame shorter than 16.7 ms however
  // little work there was, so room to spare is told by frames being on time, not by how short
  // they are.) Frames are judged a second and a half at a time and by how many are late, so a
  // few long ones while models load do not cost the picture its sharpness for the whole game.
  // A step up that turns out to be too much is taken back, and the next try waits twice as long.
  autoScale(dtRaw) {
    if (this.quality !== 'auto' || !(dtRaw > 0) || dtRaw > 0.5) return;
    const P = this.pace;
    P.n++; P.sum = (P.sum ?? 0) + dtRaw;
    if (dtRaw > 0.0245) P.slow++;
    if (dtRaw > 0.0215) P.late++;
    if (P.n < 90) return;
    const slow = P.slow / P.n, late = P.late / P.n, mean = P.sum / P.n;
    P.n = P.slow = P.late = P.sum = 0;
    if (slow > 0.35) {
      P.good = 0;
      if (P.raised) { P.raised = false; P.wait = Math.min(32, P.wait * 2); }
      if (P.settled) return;
      (P.was ??= new Map()).set(this.ratio, mean);
      if (this.ratio > 0.6) this.applyRatio(Math.max(0.6, this.ratio * 0.85));
      // At the bottom and still slow: it is not the size of the picture (a phone saving power shows
      // thirty a second, whatever there is to draw). Back to the sharpest that was as fast.
      else { P.settled = true; this.applyRatio(Math.max(...[...P.was].filter(([, m]) => m <= mean * 1.1).map(([r]) => r))); }
    } else if (late < 0.08) {
      P.settled = false; P.was = null;
      if (this.ratio < this.maxRatio && ++P.good >= P.wait) { P.good = 0; P.raised = true; this.applyRatio(Math.min(this.maxRatio, this.ratio / 0.85)); }
    } else P.good = 0;
  }

  applyRatio(r) { this.ratio = r; this.renderer.setPixelRatio(r); this.resize(); }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Input from the screen arrows (up, right) to the play's own frame, for any camera.
  toPlayFrame(up, right) {
    const { up: U, right: R } = this.rig.groundAxes();
    const wx = U.x * up + R.x * right, wz = U.z * up + R.z * right;
    return { mx: wx * (this.dir ?? 1), my: wz * (this.dir ?? 1) };
  }

  dispose() {
    this.ro.disconnect();
    for (const k of [...this.actors.keys()]) this.removeActor(k);
    this.renderer.dispose();
  }
}

const _c = new THREE.Color();

// ---------- animated sprite strips, loaded on demand ----------
// build_sprites3d.py writes the strips into sprites3d/<chunk>.js next to the page, each a call
// to __pbSprites({id: [front, back]}). The figures read their back view from them.
const bank = { strips: {}, chunks: {} };
if (typeof window !== 'undefined') window.__pbSprites = (strips) => { Object.assign(bank.strips, strips); };
function loadChunk(c) {
  if (c == null || bank.chunks[c] || typeof document === 'undefined') return;
  bank.chunks[c] = 'loading';
  const s = document.createElement('script');
  s.src = `sprites3d/${c}.js`;
  s.async = true;
  s.onload = () => { bank.chunks[c] = 'ready'; };
  s.onerror = () => { bank.chunks[c] = 'failed'; };
  document.head.appendChild(s);
}

// How long a model may take before the figure built from the sprite stands in for it (ms).
const LATE = 6000;
// That figure (figure3d.js), for a species whose model is late, or missing.
function standIn(id) { const e = SPRITE_INDEX[id]; if (e) loadChunk(e[0]); return template(id); }

// ---------- shared geometry and textures ----------

// The two teams' marker colors. When the clubs' colors are close (two reds, a magenta and a
// red), the visitors switch to white, like an away jersey, so the sides never blur together.
// They sit on green turf, so a green (or a dark, dull one) is lifted to a shade that shows.
function onTurf(color) {
  const c = new THREE.Color(color), h = {};
  c.getHSL(h, THREE.SRGBColorSpace);
  const green = h.h > 0.22 && h.h < 0.47 && h.s > 0.2;
  if (green) c.setHSL(0.3, 0.85, 0.72, THREE.SRGBColorSpace);
  else if (h.l < 0.45) c.setHSL(h.h, h.s, 0.45, THREE.SRGBColorSpace);
  return `#${c.getHexString()}`;
}
const teamKit = (teams) => sidesOf(teams).map((t) => (t.color === CHANGE ? t.color : onTurf(t.color)));

// What a player on the field is called: his position, or the returner under a kick.
const slotName = (p, lp) => (lp?.kick?.returner === p ? (lp.kick.punt ? 'PR' : 'KR') : SLOT_LABEL[p.slot] ?? p.slot);
const SLOT_LABEL = { LE: 'DE', DT1: 'DT', DT2: 'DT', OLB: 'LB', MLB: 'LB', FS: 'S', SS: 'S', CB1: 'CB', CB2: 'CB', CB3: 'CB', WR1: 'WR', WR2: 'WR', WR3: 'WR' };
const BLOB_GEO = new THREE.PlaneGeometry(2, 2);
const BASE_OFF_GEO = new THREE.RingGeometry(0.86, 1, 40);
const BASE_DEF_GEO = (() => {
  // Eight dashes around the ring.
  const parts = [];
  for (let i = 0; i < 8; i++) parts.push(new THREE.RingGeometry(0.86, 1, 6, 1, (i / 8) * Math.PI * 2 + 0.12, Math.PI / 4 - 0.24));
  return mergeGeometries(parts);
})();
const BURST_GEO = new THREE.RingGeometry(0.5, 0.7, 32);
const FLAG_GEO = new THREE.PlaneGeometry(0.45, 0.45);
const DUST_GEO = new THREE.SphereGeometry(0.22, 7, 5);
const CONFETTI_GEO = new THREE.PlaneGeometry(0.22, 0.12);

let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.72)'); g.addColorStop(0.45, 'rgba(0,0,0,0.42)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

// A lightning bolt in a dark disc, drawn white so the sprite's colour tints it.
let boltTex = null;
function boltTexture() {
  if (boltTex) return boltTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(8,16,12,0.8)'; x.beginPath(); x.arc(32, 32, 29, 0, Math.PI * 2); x.fill();
  x.lineWidth = 3; x.strokeStyle = '#ffffff'; x.stroke();
  x.fillStyle = '#ffffff'; x.beginPath();
  x.moveTo(36, 8); x.lineTo(17, 36); x.lineTo(30, 36); x.lineTo(26, 56); x.lineTo(47, 26); x.lineTo(34, 26); x.closePath(); x.fill();
  boltTex = new THREE.CanvasTexture(c); boltTex.colorSpace = THREE.SRGBColorSpace;
  return boltTex;
}

// The power aura: six bright arcs over a soft glow, drawn white so the material tints it.
const AURA_GEO = new THREE.PlaneGeometry(2, 2);
let auraTex = null;
function auraTexture() {
  if (auraTex) return auraTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 28, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.6, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = '#ffffff'; x.lineWidth = 7; x.lineCap = 'round';
  for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(64, 64, 50, (i / 6) * Math.PI * 2, (i / 6) * Math.PI * 2 + 0.7); x.stroke(); }
  auraTex = new THREE.CanvasTexture(c); auraTex.colorSpace = THREE.SRGBColorSpace;
  return auraTex;
}

function haloTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 30, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function pipTexture(diamond) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.beginPath();
  if (diamond) { x.moveTo(32, 6); x.lineTo(56, 32); x.lineTo(32, 58); x.lineTo(8, 32); }
  else { x.moveTo(8, 14); x.lineTo(56, 14); x.lineTo(32, 52); }
  x.closePath();
  x.lineWidth = 7; x.strokeStyle = 'rgba(8,16,12,0.85)'; x.stroke();
  x.fillStyle = '#ffffff'; x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function slotTexture(slot, color) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 56;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(8,16,12,0.85)'; x.beginPath(); x.roundRect(4, 4, 120, 48, 8); x.fill();
  x.fillStyle = color; x.fillRect(4, 44, 120, 8);
  x.fillStyle = '#ffffff'; x.font = '700 32px "Barlow Condensed", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(SLOT_LABEL[slot] ?? slot, 64, 26, 112);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}


// The floating type-theater line: bold outlined text on a clear background.
function floatTexture(text, color) {
  const c = document.createElement('canvas'); c.width = 768; c.height = 128;
  const x = c.getContext('2d');
  x.font = 'italic 800 76px "Barlow Condensed", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineJoin = 'round'; x.lineWidth = 12; x.strokeStyle = 'rgba(8,14,12,0.9)';
  x.strokeText(text, 384, 66, 740);
  x.fillStyle = color; x.fillText(text, 384, 66, 740);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Small marker badges: 'QB' in gold, or a football.
function markTexture(kind) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(10,22,16,0.85)'; x.beginPath(); x.roundRect(6, 8, 84, 48, 12); x.fill();
  x.beginPath(); x.moveTo(40, 56); x.lineTo(48, 63); x.lineTo(56, 56); x.fill();
  if (kind === 'QB') {
    x.fillStyle = '#ffd23f'; x.font = '700 34px "Barlow Condensed", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('QB', 48, 33);
  } else {
    x.save(); x.translate(48, 32); x.rotate(-0.35);
    x.fillStyle = '#8a4b23'; x.beginPath(); x.ellipse(0, 0, 26, 15, 0, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#ffffff'; x.lineWidth = 3; x.beginPath(); x.moveTo(-11, 0); x.lineTo(11, 0); x.stroke();
    for (let i = -8; i <= 8; i += 4) { x.beginPath(); x.moveTo(i, -4); x.lineTo(i, 4); x.stroke(); }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function labelTexture(name, slot) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 64;
  const x = c.getContext('2d');
  x.font = '700 30px "Barlow Condensed", Arial, sans-serif';
  const text = `${name.toUpperCase()}  ·  ${slot}`;
  const w = Math.min(316, x.measureText(text).width + 28);
  x.fillStyle = 'rgba(10,22,16,0.82)';
  const x0 = (320 - w) / 2;
  x.beginPath(); x.roundRect(x0, 10, w, 44, 8); x.fill();
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 160, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, aspect: 5, share: w / 320 };
}

// A flat ribbon along points on the turf, with an arrowhead or a block at the end.
// (wide: how much wider than width it is at a point, if it is not the same all along.)
function ribbon(pts, width, color, opacity, end, below = 0, wide = null) {
  const pos = [];
  const push = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const side = (a, b) => { const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return { x: -dz / l, z: dx / l }; };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = side(a, b), h = (width / 2) * (wide?.(a) ?? 1), e = (width / 2) * (wide?.(b) ?? 1);
    const a1 = { x: a.x + n.x * h, y: a.y, z: a.z + n.z * h }, a2 = { x: a.x - n.x * h, y: a.y, z: a.z - n.z * h };
    const b1 = { x: b.x + n.x * e, y: b.y, z: b.z + n.z * e }, b2 = { x: b.x - n.x * e, y: b.y, z: b.z - n.z * e };
    push(a1, a2, b1); push(b1, a2, b2);
    // Round the joint
    if (i > 0) { const pn = side(pts[i - 1], a); push(a, { x: a.x + pn.x * h, y: a.y, z: a.z + pn.z * h }, a1); push(a, { x: a.x - pn.x * h, y: a.y, z: a.z - pn.z * h }, a2); }
  }
  const a = pts[pts.length - 2], b = pts[pts.length - 1], n = side(a, b);
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  width *= wide?.(b) ?? 1;
  if (end === 'arrow') {
    const s = width * 2.6;
    push({ x: b.x + n.x * s, y: b.y, z: b.z + n.z * s }, { x: b.x - n.x * s, y: b.y, z: b.z - n.z * s }, { x: b.x + ux * s * 1.6, y: b.y, z: b.z + uz * s * 1.6 });
  } else if (end === 'bar') {
    const s = width * 3.2, t = width * 0.9;
    const p1 = { x: b.x + n.x * s, y: b.y, z: b.z + n.z * s }, p2 = { x: b.x - n.x * s, y: b.y, z: b.z - n.z * s };
    const p3 = { x: p1.x + ux * t, y: b.y, z: p1.z + uz * t }, p4 = { x: p2.x + ux * t, y: b.y, z: p2.z + uz * t };
    push(p1, p2, p3); push(p3, p2, p4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // (In one pass: three.js draws see-through two-sided things twice, and looks their shader up again each time.)
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false }));
  m.renderOrder = 2;
  // An outline drawn just under its stroke.
  if (below) { m.position.y = -below * 0.25; m.renderOrder = 1; }
  return m;
}

// The football: a lathe-turned prolate spheroid, long axis along x.
export function footballGeometry() {
  const L = 0.31, R = 0.19, pts = [];
  for (let i = 0; i <= 16; i++) {
    const u = -1 + (2 * i) / 16;
    pts.push(new THREE.Vector2(Math.max(0.012, R * Math.pow(1 - u * u, 0.75)), u * L));
  }
  return new THREE.LatheGeometry(pts, 20).rotateZ(-Math.PI / 2);
}

export function footballTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#5a2a12'); gr.addColorStop(0.5, '#8a4520'); gr.addColorStop(1, '#5a2a12');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 64);
  x.fillStyle = '#f4efe6';
  for (const v of [9, 51]) x.fillRect(0, v, 128, 4);
  x.fillRect(30, 21, 4, 22);
  for (let k = 0; k < 7; k++) x.fillRect(26, 22 + k * 3, 12, 1.6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

void _v2; void _m;
