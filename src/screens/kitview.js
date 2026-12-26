// The picture on the kit page: your own ground, dressed in the kit you are choosing. It is the real
// stadium (stadium3d.js), built on a renderer of its own while the page is open. Nothing in it
// moves: every change takes one new still. The still outlives the stadium, which is thrown away
// when you leave, so coming back to an unchanged kit costs nothing.
import * as THREE from 'three';
import { S } from '../state.js';
import { STADIUMS, kitOf } from '../kits.js';
import { webglAvailable } from '../field3d.js';
import { Stadium } from '../stadium3d.js';
import { compileAhead, quietShaders } from '../warm.js';

// The lens, in yards: behind the middle of your end zone, over the heads of the people there. Its
// bottom edge lies on the end line (NEAR: how far down that is), whatever the shape of the box.
const EYE = [-38, 13, 0], NEAR = Math.atan(13 / 26.4), rad = Math.PI / 180;

let view = null, can = null, timer = 0, want = null, shown = null;
const still = typeof document !== 'undefined' ? document.createElement('canvas') : null;

class Ground {
  constructor() {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = S.quality !== 'low'; r.shadowMap.type = THREE.PCFSoftShadowMap; quietShaders(r);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(30, 1, 0.3, 1400);
    this.stadium = new Stadium(this.scene, r);
  }
  dress({ team, away, venue }) {
    const G = this.stadium;
    G.paint([team, away], 1); G.setVenue(venue); G.follow(20, 0);
    G.setBoard({ teams: [team, away], score: [0, 0], quarter: 1, clock: 720, poss: 0 });
  }
  take({ w, h, ratio }) {
    const r = this.renderer, c = this.camera, [x, y, z] = EYE;
    r.setPixelRatio(ratio); r.setSize(w, h, false);
    // As wide as the box is: the whole end zone on a phone, both stands on a desktop.
    c.aspect = w / h; const across = Math.min(92, Math.max(70, 50 + 11 * c.aspect)) * rad, tall = 2 * Math.atan(Math.tan(across / 2) / c.aspect);
    c.fov = tall / rad; c.position.set(x, y, z); c.lookAt(x + 10, y + 10 * Math.tan(tall / 2 - NEAR), z); c.updateProjectionMatrix();
    this.stadium.update(6, 0, c.position);
    r.render(this.scene, c);
    still.width = r.domElement.width; still.height = r.domElement.height;
    still.getContext('2d').drawImage(r.domElement, 0, 0);
  }
  // (The picture of the lamps is one for all stadiums, and keeps a note of every renderer that has drawn it:
  // let go of too, or none of them ever leaves the memory. Whoever draws it next takes it in afresh.)
  free() {
    this.scene.traverse((o) => { const m = o.material?.uniforms?.map?.value; if (m?.isCanvasTexture) m.dispose(); });
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}

// Shows the ground in host (a box on the page) and keeps it up to date. Asked after every change;
// a run of them (a color being dragged, a name being typed) is taken once it pauses. Without 3D the
// box goes, and the page has its flat end zone instead.
export function showGround(host, team, away, time) {
  if (!host) return;
  if (!(can ??= webglAvailable())) { host.remove(); return; }
  const kit = kitOf(team), w = host.clientWidth, h = host.clientHeight, ratio = S.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5); if (!w || !h) return;
  const key = JSON.stringify([team.name, team.abbr, kit, away.abbr, away.color, time, w, h, ratio]);
  // (Until the first picture is taken the window has the postcard of this stadium, from the page's own row
  // of them: its sky and its skyline, where there was an empty panel in the color of the team.)
  const card = shown?.name === team.name || host.querySelector('svg') ? null : document.querySelector(`[data-k="stadium"][data-v="${kit.stadium}"] svg`)?.cloneNode(true);
  if (card) { card.setAttribute('preserveAspectRatio', 'xMidYMax slice'); card.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;margin:0;border-radius:0'; host.prepend(card); }
  host.append(still); host.classList.toggle('on', shown?.name === team.name);
  if (key === shown?.key || key === want?.key) return;
  // (Without his roster: the men of the bench stay out of it.)
  want = { key, name: team.name, team: { name: team.name, abbr: team.abbr, color: team.color, kit }, away, w, h, ratio, venue: { stadium: kit.stadium, time, roof: !!STADIUMS[kit.stadium]?.roof } };
  clearTimeout(timer); timer = setTimeout(draw, view ? 140 : 40);
}
function draw() {
  const job = want; if (!job) return;
  try {
    // (Raising the ground and dressing it take a moment each: the page may breathe in between.)
    if (!view) { view = new Ground(); timer = setTimeout(draw, 20); return; }
    view.dress(job);
  } catch (e) { console.warn('kit view', e); can = false; closeGround(); document.getElementById('kit-view')?.remove(); return; }
  const V = view, take = () => {
    if (want !== job || view !== V) return;
    V.take(job); shown = job; document.getElementById('kit-view')?.classList.add('on');
  };
  // (Crests and the Pokémon in the stands are pictures too: they are in once they have loaded.)
  compileAhead(V.renderer, V.scene, V.camera).then(() => { take(); setTimeout(take, 350); setTimeout(take, 1200); });
}
// Off the page: the stadium and its place on the graphics card are given back.
export function closeGround() {
  clearTimeout(timer); want = null;
  view?.free(); view = null;
}
if (typeof window !== 'undefined') window.__pbGround = { get view() { return view; }, get still() { return still; } }; // for the browser tests
