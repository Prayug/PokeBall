// The stadium: a 3D football ground in yards (x runs from the left end line at -10 to the right
// end line at 110, z across the field with the sidelines at ±26.65, y up). This class puts it
// together from the parts in arena/ and answers to the game: paint() for the two teams, setVenue()
// for the ground and the time of day, setWeather(), setBoard() and flashBoard() for the video
// boards, cheer() for the crowd, and update() every frame. The parts: the turf and its paint
// (turf.js), the sky, the floodlights and the light on the ground (light.js, looks.js), the stands
// (stands.js) and the people in them (crowd.js), the touchlines (sideline.js, reserves.js), the boards
// (board.js), the show after a big play (show.js), the weather (weather.js) and, round it all, the
// home team's venue (venue3d.js). Everything the game draws on top (players, ball, lines) shares
// this coordinate system. It is all decoration: a missing team, crest or picture never stops it.
import * as THREE from 'three';
import { buildVenue } from './venue3d.js';
import { downText, spotText } from './engine.js';
import { breakText } from './broadcast.js';
import { kitOf, luma, sidesOf } from './kits.js';
import { fitText } from './kitdraw.js';
import { PLAYERS } from './ratings.js';
import { EDGES, FONT, HALF_W, Shape, canvas, dispose, spot } from './arena/shape.js';
import { BODY, Lamps, Sky, arenaMaterial, lightUniforms, poolTexture } from './arena/light.js';
import { BUILD, lookFor } from './arena/looks.js';
import { Turf, grassTexture } from './arena/turf.js';
import { NAMES, RING_REPEAT, ROOF, WALL_REPEAT, banksOf, buildStands, frames, haloMaterial, ledMaterial, rename, ringStrips, stripMesh, trussRoof, wallStrips } from './arena/stands.js';
import { Crowd } from './arena/crowd.js';
import { Board, panel } from './arena/board.js';
import { Sideline } from './arena/sideline.js';
import { Reserves } from './arena/reserves.js';
import { Show } from './arena/show.js';
import { HAS_WEATHER, Weather } from './arena/weather.js';

export { FIELD_W, HALF_W } from './arena/shape.js';
const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const _v = new THREE.Vector3();

export class Stadium {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.root = new THREE.Group(); scene.add(this.root);
    this.teamsKey = ''; this.venueKey = ''; this.weather = null; this.night = 0; this.excite = 0; this.face = 1;
    this.venueInfo = { stadium: 'classic', time: 'day', roof: false };
    const U = (this.U = lightUniforms()); U.uGrass.value = grassTexture(renderer);
    this.scene.fog = new THREE.Fog('#cfe5f5', 120, 420);
    this.sky = new Sky(U, this.root);
    this.buildLights();
    this.turf = new Turf(U, renderer); this.root.add(this.turf.mesh);
    this.crowd = new Crowd(U, renderer); this.root.add(this.crowd.group); if (reduceMotion) this.crowd.uni.uMove.value = 0;
    this.solid = arenaMaterial(U); this.roofing = arenaMaterial(U, { hide: true });
    this.buildLeds(); this.buildRoofSign();
    this.board = new Board(U); this.root.add(this.board.ends, this.board.hung); this.boardCanvas = this.board.menuCanvas; this.boardTex = this.board.menuTex;
    this.sideline = new Sideline(U, this.solid); this.root.add(this.sideline.group);
    this.reserves = new Reserves(this.crowd.uni, renderer); this.root.add(this.reserves.group);
    this.show = new Show(U, this.crowd, reduceMotion); this.root.add(this.show.group);
    this.buildPosts();
  }

  // ---------- light ----------
  buildLights() {
    this.hemi = new THREE.HemisphereLight('#eef4ff', '#55714a', 1.1); this.scene.add(this.hemi);
    // The main light: the sun, or the banks on one side of the ground after dark. It is the only
    // one that casts shadows, and its shadow box follows the play (see follow()).
    const sun = new THREE.DirectionalLight('#fff6e8', 2.1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera; c.left = -34; c.right = 34; c.top = 34; c.bottom = -34; c.near = 1; c.far = 220;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
    this.sun = sun; this.sunOffset = new THREE.Vector3(-26, 58, 34); this.scene.add(sun, sun.target);
    // A cooler light from beyond the play, on the side away from the lens: it draws a bright edge
    // round heads and shoulders, which lifts the players off the grass (see fadePosts, which
    // knows where the lens is).
    const rim = new THREE.DirectionalLight('#dbe7ff', 0.75); this.scene.add(rim, rim.target); this.rim = rim; this.rimEl = 0.62;
  }

  // Keep the sharp part of the shadow map on the action.
  // (turn: for a shot from the other side the light comes round with the lens, so that it falls on
  // the faces it sees: see Stage.setReel. The ground has lamps on every side.)
  follow(x, z) {
    const o = this.sunOffset, a = this.turn ?? 0, c = Math.cos(a), s = Math.sin(a);
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x + o.x * c - o.z * s, o.y, z + o.x * s + o.z * c);
  }

  // ---------- the LED ring and the boards along the wall ----------
  buildLeds() {
    const U = this.U, strips = [[(this.bannerCanvas = canvas(2048, 64)[0]), wallStrips(), WALL_REPEAT, 0.42], [(this.ribbonCanvas = canvas(2048, 48)[0]), ringStrips(), RING_REPEAT, 1.5]];
    [this.wallLed, this.ringLed] = strips.map(([c, list, repeat, grow], i) => {
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8;
      const face = stripMesh(list, repeat, ledMaterial(U, t, { glow: i ? 1 : 0.9 })), halo = stripMesh(list.map((L) => ({ ...L, d: L.d - 0.12, grow: grow * (i ? 1 : 1.4) })), repeat, haloMaterial(U, t, i ? 1 : 0.8)); halo.renderOrder = 5;
      this.root.add(face, halo); return { t, face, halo, shift: 0 };
    });
    this.bannerTex = this.wallLed.t; this.ribbonTex = this.ringLed.t; this.turf.uni.uBoards.value = this.bannerTex; this.turf.uni.uBoardAt.value = WALL_REPEAT;
    // What the home screen repaints in its own colors (menu3d.js).
    this.ribbons = [this.ribbonTex]; this.walls = [{ material: { map: this.bannerTex } }]; this.glows = [];
  }

  // The home team's name across both roofs, for the shot from the air.
  buildRoofSign() {
    [this.roofCanvas] = canvas(1024, 64); const t = (this.roofTex = new THREE.CanvasTexture(this.roofCanvas)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const pos = [], uv = [], idx = []; for (const E of [EDGES[0], EDGES[4]]) { const n = pos.length / 3, P = (s, d) => spot(E, s, d, ROOF.y + 0.32 - (d - 8.5) * 0.114); pos.push(...P(E.len + 1, 17.6), ...P(-1, 17.6), ...P(-1, 9.7), ...P(E.len + 1, 9.7)); uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.roofSign = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); this.root.add(this.roofSign);
  }
  paintRoofSign(kit, name) {
    const x = this.roofCanvas.getContext('2d'); x.clearRect(0, 0, 1024, 64); x.font = FONT(800, 62); x.textAlign = 'center'; x.textBaseline = 'middle'; fitText(x, name, 980); x.lineJoin = 'round'; x.lineWidth = 7; x.strokeStyle = luma(kit.color) > 0.35 ? '#1a2230' : '#ffffff'; x.strokeText(name, 512, 36); x.fillStyle = kit.color; x.fillText(name, 512, 36); this.roofTex.needsUpdate = true;
  }

  // Paint the ground for this matchup: the end zones, the crest at midfield, the crowd's colors,
  // the flags and the boards. view: the way your camera faces along the field (+1 toward the
  // right end, 0 when nobody is yours); both wordmarks read upright from it, so your own end zone
  // is not upside down from behind your goal line, and the moon hangs where you can see it.
  // (snow: the visitors' change kit is a dark one.)
  paint(teams, view = 0, snow = false) {
    // The home screen's own two sides are always seen from the right, facing the left end.
    const menu = teams[0]?.abbr === 'PKB' && teams[1]?.abbr === 'PKB'; if (menu) view = -1;
    const key = teams.map((t) => t.abbr + t.color + t.name + JSON.stringify(kitOf(t))).join('|') + view + snow;
    // (The same two clubs can come back with other rosters.)
    const men = teams.map((t) => (t.roster ?? []).join()).join('|'); if (men !== this.menKey) { this.menKey = men; this.reserves.dress(teams); }
    if (key === this.teamsKey) return;
    this.teamsKey = key; this.teams = teams = sidesOf(teams, snow);
    const face = view < 0 ? -1 : 1, turned = face !== this.face; this.face = face;
    this.turf.paint(teams, view, () => this.teamsKey === key); this.sideline.dress(teams);
    this.dressed = ''; this.paintLeds(teams); rename([this.wallLed.face, this.wallLed.halo], menu ? NAMES.menu : NAMES.game); this.dress();
    if (turned && this.venue) this.applyLook();
  }
  dress() {
    const key = `${this.teamsKey}|${this.venueInfo.stadium}`; if (!this.teams || key === this.dressed) return; this.dressed = key;
    this.crowd.dress(this.teams, this.venueInfo.stadium); const home = kitOf(this.teams[0]); this.solid.userData.seat?.value.set(home.color); this.roofing.userData.seat?.value.set(home.color); this.U.uHome.value.set(home.color); this.U.uHome2.value.set(home.color2); this.U.uAway.value.set(kitOf(this.teams[1]).color); for (const P of this.posts) P.mats[1].color.set(home.color);
  }

  paintLeds(teams) {
    const K = teams.map((t) => kitOf(t)), up = (s) => String(s ?? '').toUpperCase(), wall = [[...panel(K[0].color), up(teams[0].name)], ['#0c1526', '#f3f6fa', 'POKEBALL'], [...panel(K[0].color2), `GO ${up(teams[0].abbr)}`], ['#c8102e', '#ffffff', 'GAME DAY'], [...panel(K[1].color), up(teams[1].name)], ['#0c1526', '#ffcf3f', 'POKEBALL']];
    this.paintRoofSign(K[0], up(teams[0].name)); this.paintWall(wall); this.paintRing([[...panel(K[0].color), up(teams[0].abbr)], ['#070b12', '#ffffff', 'POKEBALL'], [...panel(K[0].color2), up(teams[0].name)], ['#070b12', luma(K[0].color) > 0.12 ? K[0].color : '#ffffff', 'MAKE SOME NOISE'], [...panel(K[1].color), up(teams[1].abbr)], ['#070b12', '#ffcf3f', 'GAME DAY']]);
  }
  paintWall(segs) {
    const x = this.bannerCanvas.getContext('2d'), W = this.bannerCanvas.width, H = this.bannerCanvas.height, w = W / segs.length;
    segs.forEach(([bg, ink, text], i) => { x.fillStyle = bg; x.fillRect(i * w, 0, w, H); x.fillStyle = 'rgba(255,255,255,0.14)'; x.fillRect(i * w, 0, w, H * 0.14); x.fillStyle = ink; x.font = FONT(700, 44); x.textAlign = 'center'; x.textBaseline = 'middle'; fitText(x, text, w - 34); x.fillText(text, i * w + w / 2, H / 2 + 2); }); this.bannerTex.needsUpdate = true;
  }
  paintRing(segs) {
    const r = this.ribbonCanvas.getContext('2d'), W = this.ribbonCanvas.width, H = this.ribbonCanvas.height, w = W / segs.length; r.fillStyle = '#04070c'; r.fillRect(0, 0, W, H);
    segs.forEach(([bg, ink, text], i) => { r.fillStyle = bg; r.fillRect(i * w + 3, 3, w - 6, H - 6); r.fillStyle = ink; r.font = FONT(800, 38); r.textAlign = 'center'; r.textBaseline = 'middle'; fitText(r, text, w - 24); r.fillText(text, i * w + w / 2, H / 2 + 2); }); this.ribbonTex.needsUpdate = true;
  }

  // ---------- goalposts ----------
  buildPosts() {
    this.posts = [];
    const pylons = new Shape(); for (const x of [-10, 0, 100, 110]) for (const z of [-HALF_W, HALF_W]) pylons.box([x, 0.25, z], [0.14, 0.5, 0.14], '#ff7a1a');
    const P = pylons.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })); P.castShadow = true; this.root.add(P);
    for (const [x, s] of [[-10, -1], [110, 1]]) {
      // Each post has its own material, so the one between the lens and the play can fade (see
      // fadePosts) without the far one fading with it.
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, transparent: true, emissive: '#ffb400', emissiveIntensity: 0.1 }), g = new Shape(), Y = '#ffd23f', soft = new THREE.MeshLambertMaterial({ transparent: true }), pad = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 2.05, 14), soft);
      pad.position.set(x + s * 0.9, 1.03, 0); pad.castShadow = true; this.root.add(pad);
      g.bar([x + s * 0.9, 0, 0], [x + s * 0.9, 2.7, 0], 0.2, Y, 0, 12); g.bar([x + s * 0.9, 2.7, 0], [x + s * 0.62, 3.2, 0], 0.18, Y, 0, 10); g.bar([x + s * 0.62, 3.2, 0], [x, 3.33, 0], 0.16, Y, 0, 10);
      g.bar([x, 3.33, -3.18], [x, 3.33, 3.18], 0.14, Y, 0, 10);
      for (const z of [-3.08, 3.08]) { g.bar([x, 3.33, z], [x, 13.3, z], 0.11, Y, 0, 8); g.quad([x, 13.3, z], [x, 13.3, z + 0.7], [x, 13.02, z + 0.74], [x, 13.06, z], '#ff5a2a'); g.quad([x, 13.3, z], [x, 13.3, z + 0.7], [x, 13.02, z + 0.74], [x, 13.06, z], '#ff5a2a', 0, [-1, 0, 0]); }
      // (In this material the fourth part of a corner's color is how solid it is, not how it glows.)
      const m = g.mesh(mat), c = m.geometry.attributes.color; for (let i = 0; i < c.count; i++) c.setW(i, 1); m.castShadow = true; this.root.add(m); this.posts.push({ x, mats: [mat, soft], parts: [pad, m], fade: 1 });
    }
  }

  // A goalpost standing between the lens and the play (a snap inside your own 10, the camera back
  // over the end zone) would cut through the backfield: it fades away while it is in the way, and
  // comes back once the camera is past it. at: where the play is. One just short of it stays when
  // they kick at it (goal); so does one the lens looks out to beyond the play. One the lens backs out
  // through (under a high kick to you) was behind it until now: that is gone at once, or it would be
  // a slab across the whole picture for a moment.
  fadePosts(cam, look, dt, at = look, goal = false) {
    for (const P of this.posts ?? []) {
      const near = (cam.x - P.x) / (cam.x - at.x || 1e-6), want = near > 0 && near < (goal ? 0.8 : 1) ? 0 : 1;
      P.fade = !want && P.behind && Math.abs(cam.z) < 8 ? 0 : P.fade + (want - P.fade) * (1 - Math.exp(-dt * 8));
      P.behind = !goal && near <= 0;
      const op = P.fade > 0.99 ? 1 : P.fade < 0.02 ? 0 : P.fade;
      for (const m of P.mats) if (m.opacity !== op) { m.opacity = op; m.depthWrite = op === 1; }
      for (const m of P.parts) m.visible = op > 0;
    }
    // The haze belongs to the ground and its weather, and is thinner seen from high up (the shot
    // from the air), whatever changed while that was on.
    if (this.look) { const far = cam.y > 60 ? 2.2 : 1, F = this.scene.fog; F.near = this.look.fog[1] * far; F.far = this.look.fog[2] * far; }
    // The edge light stays beyond whatever the lens looks at.
    _v.set(look.x - cam.x, 0, look.z - cam.z); if (_v.lengthSq() > 1) this.aimRim(_v.x, _v.z);
    // Where the lens comes round to the dark side without a cut (see faceLight), the sky gives more.
    if (this.night > 0.9 && this.look) { const a = Math.min(1, Math.max(0, (Math.abs(this.unlit(cam, look, this.turn ?? 0)) - 1.25) / 0.9)); this.fill = (this.fill ?? 0) + (a - (this.fill ?? 0)) * (1 - Math.exp(-dt * 5)); this.hemi.intensity = this.look.hemi[2] * (1 + 0.7 * this.fill); }
  }
  // The Tactical lens (over) looks down from where a dome has things of its own: on a wide screen it
  // came to stand in the board that hangs over midfield, and all was gray; on an upright phone it has to
  // back off so far that it stands above the roof, and the ribs lay across the passer. Neither is there
  // for it, nor for any other lens above the roof or as high as the board and close to it (a deep pass
  // against you takes the one behind the play up there); and they come back with the next cut, not into
  // a picture that runs on. (The shot from the air that opens a game goes round under the roof, and the
  // board is its showpiece: field3d.js shuts the roof as it begins, and asks again after it.)
  openRoof(at = null, dt = 1, over = false) {
    if (!this.venueInfo.roof) return;
    const near = !!at && Math.abs(at.x - 50) < 25 && Math.abs(at.z) < 20;
    if (at && at.y > (over || near ? 23 : 38)) this.opened = true; else if (dt >= 1) this.opened = false;
    this.board.hung.visible = !this.opened; if (this.venue.ribs) this.venue.ribs.visible = !this.opened;
  }
  // How far round from behind the lens the main light stands, in radians (0: right behind it), if
  // it is turned by `turn` from its own place.
  unlit(cam, look, turn = 0) {
    const o = this.sunOffset, d = Math.atan2(o.z, o.x) + turn - Math.atan2(cam.z - look.z, cam.x - look.x);
    return Math.atan2(Math.sin(d), Math.cos(d));
  }
  // The ground has lamps on every side, and after dark a picture is lit from the side it is taken
  // from: at a cut to a shot that would look at everybody's dark side (a replay, the scorer, the
  // side-on camera) the main light comes round to it. Never while a shot is running, and never for
  // the camera you play with, which has it over its shoulder as it is.
  faceLight(cam, look) {
    const a = this.unlit(cam, look), most = 1.02;
    this.turn = this.night > 0.9 && Math.abs(a) > 1.3 ? Math.sign(a) * most - a : 0;
  }
  aimRim(x, z) { const l = Math.hypot(x, z) || 1, c = Math.cos(this.rimEl), a = 0.5; x /= l; z /= l; this.rim.position.set((x * Math.cos(a) - z * Math.sin(a)) * c, Math.sin(this.rimEl), (x * Math.sin(a) + z * Math.cos(a)) * c).multiplyScalar(60); }

  // ---------- the video boards ----------
  // run: how much of the clock the play under way has used (the game takes it off at the whistle).
  setBoard(g, now = 0, run = 0) { if (this.info) this.info.clock = this.info.quarter ? 0 : Math.max(0, Math.round((g?.clock ?? 0) - run)); this.board.set(g, now, this.info, this.teams); }
  // What is going on, read from the play every frame: where the ball is (the officials and the
  // chains move with it), who has it, how loud each side is about it, and who did the thing the
  // boards are about to show. los: the line of scrimmage, dir: the way the offense goes. real: the
  // game itself, when the play is a replay on a copy of it.
  watch(lp, los, dir, ball, real = lp?.g) {
    const g = lp?.g; if (!g) return; this.play = lp; this.reserves.ready(lp);
    // Once the next play is on, or a replay of the score, the boards and the lights are done with it.
    if (this.scoredOn && lp !== this.scoredOn && (lp.phase === 'live' || (g.seed ?? g.teams) !== (this.scoredOn.g.seed ?? this.scoredOn.g.teams))) { this.scoredOn = null; this.show.stop(); if (this.ringUntil) { this.ringUntil = 0; this.paintLeds(this.teams); } }
    // (At the whistle the game moves on to the next down; the chains and the noise belong to this one.)
    const over = lp.phase === 'dead'; if (!over || this.at?.lp !== lp) this.at = { lp, down: g.down, toGo: g.toGo };
    if (this.saying !== lp) { this.saying = lp; const d = lp.kick?.ko ? -1 : 1 - lp.o; this.crowd.say(d === 0 ? 1 : 0, d === 1 ? 1 : 0); }
    const o = lp.o, { down, toGo } = this.at, late = down >= 3 && !lp.kick, stake = lp.spot + toGo < 100 && !lp.kick ? los + dir * (toGo - 0.5) : null; // (under the yellow line, see setPlay in field3d.js)
    // The down, the distance and the spot are the scorebug's, in its words, and always of the same
    // moment. From the line-up to the whistle the boards rest, also behind the uprights at a field
    // goal; only under a kickoff or a punt, when the lens looks up at them, do they say what it is.
    const on = !over && real === g, B = lp.ball, K = on && (lp.kick?.ko || lp.kick?.punt) && !B.holder && B.state !== 'snap' ? lp.kick : null;
    this.info = { rest: on && !K && !this.reserves.quiet, has: real.final || real.phase === 'kickoff' ? -1 : real.poss, los, stake, ball,
      down: K ? (K.ko ? 'KICKOFF' : 'PUNT') : downText(real).toUpperCase(),
      where: (real !== g ? 'Replay' : K ? spotText(g, lp.spot, o) : real.phase === 'play' || real.phase === 'penalty' ? spotText(real) : '').toUpperCase() };
    // (The game is in the next quarter from the whistle on. The board stays with the one that has just
    // ended until its card is up, as the scorebug does; onBreak: the quarter that comes next.)
    if (this.onBreak && !real.final) Object.assign(this.info, { quarter: this.onBreak - 1, down: breakText(this.onBreak).toUpperCase(), where: '', has: -1 });
    // The home crowd is loudest when the visitors face a third down, and hushes for its own offense.
    const M = this.crowd.uni.uMood.value, live = lp.phase === 'live', ease = 0.03; const want = [o === 1 ? (late ? 0.52 : 0.2) : live ? 0.16 : 0.07, o === 0 ? (late ? 0.4 : 0.16) : live ? 0.14 : 0.07]; M.x += (want[0] - M.x) * ease; M.y += (want[1] - M.y) * ease;
    if (lp.kick && live && this.flashed !== lp) { this.flashed = lp; this.crowd.uni.uFlash.value = reduceMotion ? 0 : 1; }
  }
  flashBoard(text, team, now, secs = 3.5) { const i = team && this.teams ? this.teams.findIndex((t) => t.abbr === team.abbr) : -1, S = this.star && this.star.ti === i && now - this.star.at < 9000 ? this.star : null; this.board.show(text, this.teams?.[i] ?? team, now, secs, S); }

  // ---------- the venue and the time of day ----------
  setVenue(v) {
    const info = { stadium: BUILD[v?.stadium] ? v.stadium : 'classic', time: v?.time ?? 'day', roof: !!v?.roof || v?.stadium === 'dome' }, key = `${info.stadium}|${info.time}`;
    if (key === this.venueKey) return;
    const moved = !this.venue || this.venueInfo.stadium !== info.stadium; this.venueInfo = info; this.venueKey = key; if (moved) this.build();
    this.dress(); this.applyLook();
  }
  // The building and the country round it. What it replaces is thrown away.
  build() {
    const { stadium, roof } = this.venueInfo, B = BUILD[stadium];
    this.fresh = !!this.stands; // a new ground on a stage already running: its shaders are not ready (Stage.draw waits for them)
    if (this.stands) { this.root.remove(this.stands); this.stands.traverse((o) => o.geometry?.dispose()); dispose(this.lamps.group); this.venue.dispose?.(); dispose(this.venue.group); }
    this.venue = buildVenue(stadium, this.U, this.solid); this.root.add(this.venue.group);
    const V = this.venue, where = V.lamps ?? {}, S = buildStands(this.U, this.solid, this.roofing, { ...B, roof: (R, b) => { (V.roofing ?? trussRoof)(R, b); frames(R, b, where); this.board.frame(R, b, roof ? this.solid : null); } });
    this.stands = S.group; this.root.add(S.group); this.banks = banksOf(where); this.lamps = new Lamps(this.U, this.banks); this.root.add(this.lamps.group);
    this.board.hung.visible = roof; this.roofSign.visible = !V.roofing && !roof;
  }

  // Sky, fog and light from the time of day, the ground and the weather (looks.js).
  applyLook() {
    const L = (this.look = lookFor(this.venueInfo, this.weather?.kind)), U = this.U, f = this.face, T = this.turf.uni, rad = Math.PI / 180;
    this.night = L.night; for (const P of this.posts) P.mats[0].emissiveIntensity = 0.06 + 0.2 * L.night; U.uNight.value = L.night; U.uStand.value.set(...L.stand, 1); U.uTone.value.set(L.tone); U.uEmit.value = 0.25 + 0.9 * L.night; U.uLamp.value = L.lamp; this.beam = L.beam; U.uHaze.value = L.haze;
    this.sky.visible = !this.venueInfo.roof; this.sky.set(L, f); this.scene.fog.color.set(L.fog[0]); this.scene.fog.near = L.fog[1]; this.scene.fog.far = L.fog[2];
    this.hemi.color.set(L.hemi[0]); this.hemi.groundColor.set(L.hemi[1]); this.hemi.intensity = L.hemi[2]; this.sun.color.set(L.key.color); this.sun.intensity = L.key.k; this.rim.color.set(L.rim.color); this.rim.intensity = L.rim.k;
    const a = L.key.az * rad, e = L.key.el * rad, D = 92; this.sunOffset.set(Math.cos(a) * Math.cos(e) * f, Math.sin(e), Math.sin(a) * Math.cos(e) * f).multiplyScalar(D); this.aimRim(f, 0); this.follow(this.sun.target.position.x, this.sun.target.position.z);
    // By day the stands throw a shade over the near touchline; after dark the lamps leave pools.
    const { x: sx, y: sy, z: sz } = _v.copy(this.sunOffset).normalize(), step = (v, lo, hi) => { const k = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return k * k * (3 - 2 * k); };
    U.uSun.value.set(sx, sy, sz, this.venueInfo.roof || L.wet || L.snow ? 0 : 1); this.roofSign.material.color.setScalar(1 - 0.35 * L.night);
    const shade = this.venueInfo.roof || L.night > 0.9 || L.wet || L.snow ? null : (x, z) => { let k = 1; if (Math.abs(sz) > 0.05) { const t = ((sz > 0 ? 45 : -45) - z) / sz, X = x + sx * t; if (X > -16 && X < 116) k = Math.min(k, step(sy * t, 13.5, 18.5)); } if (Math.abs(sx) > 0.05) { const t = ((sx > 0 ? 141 : -41) - x) / sx, Z = z + sz * t; if (Math.abs(Z) < 27) k = Math.min(k, step(sy * t, 10, 14)); } const u = Math.max(Math.abs(z) - 24.5, Math.abs(x - 50) - 57) / 4; return 1 - (1 - (0.46 + 0.54 * k)) * Math.min(1, Math.max(0, u)); };
    U.uPool.value?.dispose(); U.uPool.value = poolTexture(this.banks ?? [], shade); this.lamps?.air.material.uniforms.tint.value.set(L.air ?? '#bcd3ff');
    const G = L.turf; T.uTurfA.value.set(G.a); T.uTurfB.value.set(G.b); T.uDry.value.set(G.dry); T.uInk.value.set(G.ink); T.uWear.value = G.wear; T.uGain.value = G.gain; T.uMowA.value.set(...G.mow); T.uMowB.value.set(...G.cross); T.uGlow.value = L.glowLines; T.uWet.value = L.wet; T.uSnow.value = U.uSnow.value = L.snow; T.uDrift.value.set(L.sand ?? 0, reduceMotion ? 0 : 1); T.uSpill.value = 0.42 * L.night;
    for (const S of [this.wallLed, this.ringLed]) S.face.material.uniforms.uLevel.value = (S === this.ringLed ? 1 : 0.92) * L.led;
    this.crowd.uni.uPhones.value = L.night > 0.9 ? 0.5 : L.night * 0.3; this.crowd.uni.uLit.value = L.night > 0.9 ? 1.5 : 1.05 + 0.2 * L.night;
    this.body = [L.bounce, L.edge].map(([c, k]) => new THREE.Color(c).multiplyScalar(k)); this.lightPlayers();
    this.venue?.look?.(L, f); this.reserves.light(L);
  }
  // (Every model shares these two, and the home screen has a stadium of its own.)
  lightPlayers() { if (this.body) { BODY.uBounce.value.copy(this.body[0]); BODY.uEdge.value.copy(this.body[1]); } }

  // ---------- weather ----------
  setWeather(kind, on = true) {
    const want = on ? kind : 'clear'; if (this.weather?.kind === want) return;
    this.weather?.obj?.dispose(); this.weather = { kind: want, obj: HAS_WEATHER(want) ? new Weather(this.scene, this.U, want) : null }; this.applyLook();
  }

  // ---------- per frame ----------
  update(t, dt, center) {
    const U = this.U; U.uTime.value = t; this.now = t; this.lightPlayers();
    this.excite = Math.max(0, this.excite - dt * 0.2);
    // On a slow machine (see setQuality) the air stays clear. For the show after a touchdown the
    // shafts come up to their full strength.
    const beam = this.beam ?? 0; U.uBeam.value = this.renderer.shadowMap.enabled ? beam + Math.max(0, this.night - beam) * U.uSweep.value : 0;
    const px = this.renderer.getPixelRatio(); this.sky.starUni.px.value = px; this.crowd.uni.uPx.value = px;
    if (!reduceMotion) { this.ringLed.shift = (t * 0.008) % 1; this.ringLed.face.material.uniforms.uShift.value = this.ringLed.halo.material.uniforms.uShift.value = this.ringLed.shift; }
    this.show.update(t, px); this.board.update(dt); this.board.uni.uHit.value = this.excite > 0.05 && !reduceMotion ? Math.max(0, this.excite - 0.35) * 0.6 : 0;
    this.crowd.uni.uFlash.value = Math.max(0, this.crowd.uni.uFlash.value - dt * 0.4); this.sideline.move(dt, false, this.info); this.reserves.update(dt);
    if (this.ringUntil && t > this.ringUntil) { this.ringUntil = 0; this.paintLeds(this.teams); }
    const N = this.turnedDown; if (N && t > N.t) { this.turnedDown = null; this.crowd.moment(0.55, N.side, N.x, N.z, t); }
    this.venue?.update(t, this.night, center);
  }

  // Over the line, but not for the officials: his side is up, sees the arm come down, and sinks
  // back into its seats; the other side has the last word.
  waveOff(side) {
    if (side !== 0 && side !== 1) return;
    const { x, z } = this.sun.target.position;
    this.cheer(0.62, side); this.turnedDown = { side: 1 - side, x, z, t: (this.now ?? 0) + 1.15 };
  }

  // k (0..1): how big the moment is. side: who it was good for (0 home, 1 away, nobody in
  // particular when left out). word: what the boards say; at: where, when the picture is not there
  // yet; stay: until the next game (it was won); play: the one it came from.
  cheer(k, side = null, who = null, { word = 'Touchdown', at = this.sun.target.position, stay = false, play = this.play } = {}) {
    side = side === 0 || side === 1 ? side : null; const t = this.now ?? 0; this.excite = Math.min(1, Math.max(this.excite, k)); this.crowd.moment(k, side, at.x, at.z, t);
    if (who != null && side != null) this.star = { id: who, ti: side, name: PLAYERS[who]?.name ?? '', at: performance.now() };
    if (k < 1 || !this.teams) return;
    // A touchdown. The ground is the home side's: for them everything goes up; for the visitors
    // the boards say so and their end goes wild.
    const T = this.teams[side ?? 0], kit = kitOf(T), name = String(this.teams[side ?? 0].name ?? '').toUpperCase(), one = panel(kit.color), two = panel(kit.color2);
    this.scoredOn = play; if (side !== 1) this.crowd.uni.uFlash.value = reduceMotion ? 0 : 1;
    if (word === 'Touchdown') this.crowd.uni.uSay.value.setComponent(side ?? 0, 2);
    this.show.start(t, { color: (T.own ?? T).color, color2: kit.color2, end: at.x > 50 ? 1 : -1, open: !this.venueInfo.roof, fire: side !== 1, secs: (side === 1 ? 4 : 7) + (stay ? 7 : 0) });
    const big = word.toUpperCase(), segs = [[...one, big], [...two, name], [...one, big], ['#070b12', '#ffffff', name], [...one, big], [...two, name]]; this.paintRing(segs); this.paintWall(segs); this.ringUntil = stay ? Infinity : t + (side === 1 ? 5 : 9);
  }
}
