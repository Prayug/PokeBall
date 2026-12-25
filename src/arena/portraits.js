// Pictures of Pokémon taken from their own models, for the players who wait on the touchline
// (reserves.js): each is put in a small studio under the light of this ground and photographed
// twice, standing and cheering, and all of the pictures go on one sheet. A model takes a moment to
// get ready, so it is one at a time, and only between plays (see develop in reserves.js).
import * as THREE from 'three';
import { disposeModelFigure, driveLimbs, foldWings, groundFeet, hangArms, hasModel, makeModelFigure, modelTemplate, playClip, poseLimbs, resetLimbs } from '../model3d.js';
import { compileAhead } from '../warm.js';

export const ACROSS = 16;
// The lens looks down on him a little, and he looks past it to the left.
const TILT = 0.13, YAW = -0.72, UP = Math.cos(TILT), DOWN = Math.sin(TILT), _v = new THREE.Vector3(), _c = new THREE.Color();

export class Portraits {
  constructor(renderer) {
    this.renderer = renderer; this.size = Math.min(window.innerWidth, window.innerHeight) < 600 || renderer.capabilities.maxTextureSize < 4096 ? 144 : 256; this.job = null; this.coming = new Map();
    // The same kinds of light as on the field, and fog that never shows: with any other set three.js
    // would build every Pokémon's shaders a second time.
    const S = (this.scene = new THREE.Scene()); S.fog = new THREE.Fog('#000000', 1e4, 2e4);
    this.hemi = new THREE.HemisphereLight(); this.key = new THREE.DirectionalLight(); this.key.castShadow = true; this.rim = new THREE.DirectionalLight(); S.add(this.hemi, this.key, this.key.target, this.rim, this.rim.target);
    this.lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 120); this.lens.position.set(0, DOWN * 60, UP * 60); this.lens.lookAt(0, 0, 0);
  }
  // Room for this many men, two pictures each.
  room(men) {
    const down = Math.max(1, Math.ceil((men * 2) / ACROSS)); if (this.down === down) return; this.down = down; this.sheet?.dispose();
    const T = (this.sheet = new THREE.WebGLRenderTarget(ACROSS * this.size, down * this.size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
    // Drawn as if it were the screen, so the colors on the sheet are the finished ones.
    T.isXRRenderTarget = true; T.texture.colorSpace = THREE.SRGBColorSpace; T.texture.internalFormat = 'RGBA8'; T.scissorTest = true;
  }
  // The light of the ground (looks.js), from the side he looks to. True if it is not what it was.
  light(L) {
    const k = JSON.stringify([L.hemi, L.key, L.rim]); if (k === this.lit) return false; this.lit = k;
    this.hemi.color.set(L.hemi[0]); this.hemi.groundColor.set(L.hemi[1]); this.hemi.intensity = L.hemi[2]; this.key.color.set(L.key.color); this.key.intensity = L.key.k; this.rim.color.set(L.rim.color); this.rim.intensity = L.rim.k;
    const e = (L.key.el * Math.PI) / 180; this.key.position.set(-0.75 * Math.cos(e), Math.sin(e), 0.66 * Math.cos(e)).multiplyScalar(40); this.rim.position.set(18, 24, -30); return true;
  }

  // His model: send asks for it (a download first, and unpacking it once it has arrived) and says
  // whether it can be used; has only looks. (There is nothing to wait for if there is none.)
  send(id) { if (!hasModel(id)) return false; const T = modelTemplate(id); this.coming.set(id, T); return T.ready; }
  has(id) { const T = this.coming.get(id); return !hasModel(id) || !!(T?.ready || T?.failed); }
  // Another step toward this man's pictures. False while there is more to do, null if there is no
  // model of him to be had, and in the end how wide one picture is, in yards.
  take(id, cell) {
    if (this.job?.id !== id) { this.drop(); this.job = { id }; } const J = this.job;
    if (!J.fig) {
      const T = hasModel(id) ? modelTemplate(id) : null; if (!T || T.failed) { this.job = null; return null; } if (!T.ready) return false;
      J.fig = makeModelFigure(T); J.fig.group.rotation.y = YAW; compileAhead(this.renderer, J.fig.group, this.lens, this.scene).then(() => { J.ready = true; }); return false;
    }
    if (!J.ready) return false;
    // The same frame for both, so that he neither grows nor sinks from one to the other.
    const f = J.fig, B = [Infinity, -Infinity, Infinity, -Infinity]; this.scene.add(f.group);
    this.pose(f, 0); this.measure(f, B); this.pose(f, 1); this.measure(f, B); const side = Math.max(B[1] - B[0], B[3] - B[2]) * 1.07, L = this.lens;
    L.left = (B[0] + B[1] - side) / 2; L.right = L.left + side; L.bottom = B[2] - side * 0.02; L.top = L.bottom + side; L.updateProjectionMatrix();
    this.expose(cell * 2 + 1); this.pose(f, 0); this.expose(cell * 2); this.drop(); return side;
  }
  pose(f, glad) {
    const clip = playClip(f, glad ? 'glad' : 'idle', 0, 1), own = glad && clip === 'glad'; resetLimbs(f); f.mixer.update(own ? 0.45 : 0.3); hangArms(f, own ? 0 : 0.9); foldWings(f, own ? 0 : glad ? 0.3 : 0.85);
    driveLimbs(f, { phase: 0, run: 0, t: 3, flap: 0, weight: 1, look: 0, calm: 1, seed: 0.3 }); poseLimbs(f, glad && !own ? { reach: 0.86, lean: -0.14 } : {}); f.pivot.rotation.set(0, 0, 0); groundFeet(f, 0, 1);
  }
  // How far he reaches in the picture: left, right, down, up.
  measure(f, B) {
    f.group.updateMatrixWorld(true);
    f.root.traverse((o) => {
      if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 700));
      for (let i = 0; i < P.count; i += step) { _v.fromBufferAttribute(P, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, _v); _v.applyMatrix4(o.matrixWorld); const v = _v.y * UP - _v.z * DOWN; B[0] = Math.min(B[0], _v.x); B[1] = Math.max(B[1], _v.x); B[2] = Math.min(B[2], v); B[3] = Math.max(B[3], v); }
    });
  }
  expose(cell) {
    const r = this.renderer, T = this.sheet, n = this.size, x = (cell % ACROSS) * n, y = Math.floor(cell / ACROSS) * n, to = r.getRenderTarget(), a = r.getClearAlpha(), own = r.shadowMap.autoUpdate; r.getClearColor(_c);
    T.viewport.set(x, y, n, n); T.scissor.set(x, y, n, n); r.setRenderTarget(T); r.setClearColor('#000000', 0); r.shadowMap.autoUpdate = false; r.render(this.scene, this.lens);
    r.shadowMap.autoUpdate = own; r.setClearColor(_c, a); r.setRenderTarget(to);
  }
  // Other men: nothing asked for so far counts.
  clear() { this.drop(); this.coming.clear(); }
  drop() { const f = this.job?.fig; this.job = null; if (!f) return; f.root.traverse((o) => o.isSkinnedMesh && o.skeleton.dispose()); disposeModelFigure(f); }
}
