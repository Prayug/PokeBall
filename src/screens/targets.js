// The men you can throw to, each under his number (or the gamepad's button for him): over his head
// while he is in the picture, and at the edge of it, on his side, while he is not. The picture
// follows the passer, so on most pass plays somebody runs out of it, above all on an upright phone:
// his number, and how open he is, are there to throw to all the same. A click or a tap on a number
// throws to him, like his key does (see bindTouch in live3d.js).
import { Vector3 } from 'three';
import { BIND } from '../controls.js';
import { ART_COLORS } from '../playbook.js';
import { RECEIVERS } from '../live.js';

const PAD = BIND.throw.pad.split(' ');
export const targetsHtml = () => `<div class="targets" id="targets" aria-hidden="true">${RECEIVERS.map((k, i) => `<i class="tgt" data-key="Digit${i + 1}" style="--rt:${ART_COLORS[i]}" hidden><b>${i + 1}</b></i>`).join('')}</div>`;

// Whether your quarterback still has somebody to pick: from the walk to the line until the ball is
// away or he runs with it. (Two players share the screen: numbers before the snap would tell the
// defense that a pass is coming.)
export const picking = (lp) => !!lp && !lp.preview && !lp.kick && lp.kind === 'pass' && (lp.p2 ? lp.phase !== 'pre' : lp.user === lp.o) && !lp.thrown && lp.qbState !== 'run' && lp.phase !== 'dead';

const v = new Vector3();
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// After the field has been drawn, so the numbers sit where this frame put the heads.
export function targetsFrame(root, stage, lp, { on = true, pad = false } = {}) {
  const els = root?.children;
  if (!els?.length) return;
  const show = on && picking(lp);
  if (!show) { if (root.dataset.on) { root.dataset.on = ''; for (const el of els) el.hidden = true; } return; }
  root.dataset.on = '1';
  const W = root.clientWidth, H = root.clientHeight, cam = stage.camera, live = lp.phase === 'live';
  const bug = document.getElementById('bcast');
  const list = [];
  RECEIVERS.forEach((k, i) => {
    const p = lp.off[k], a = p?.role === 'route' ? stage.actorOf(p) : null, el = els[i];
    if (el.hidden === !!a) el.hidden = !a;
    if (!a) return;
    const st = (live && p.openState ? p.openState : '').toLowerCase(), text = pad ? PAD[i] : String(i + 1);
    if (el.dataset.open !== st) el.dataset.open = st;
    if (el.firstChild.textContent !== text) { el.firstChild.textContent = text; el.classList.toggle('two', text.length > 1); }
    el.classList.toggle('look', live && lp.qbLook === p);
    v.set(a.pos.x, (a.fig?.template.height ?? a.body.height ?? 2) * (p.fit ?? 1) + 0.55, a.pos.z).applyMatrix4(cam.matrixWorldInverse);
    // (Level with the lens or behind it he is out past the side he is on.)
    const back = v.z > -1, side = Math.sign(v.x) || 1;
    v.applyMatrix4(cam.projectionMatrix);
    list.push({ el, x: back ? (side > 0 ? W * 2 : -W) : (v.x * 0.5 + 0.5) * W, y: back ? H * 0.55 : (0.5 - v.y * 0.5) * H, out: 0 });
  });
  if (!list.length) return;
  const s = list[0].el.offsetWidth || 32, m = s / 2 + 12;
  for (const t of list) t.out = t.x < s / 2 + 2 ? -1 : t.x > W - s / 2 - 2 ? 1 : 0;
  // Out of the picture: at the edge, level with him, clear of the scorebug and of the thumbs, and
  // under the next man if two are out on the same side.
  const top = (bug ? bug.offsetTop + bug.offsetHeight : 90) + s * 0.8, low = Math.max(top + s * 3, H * 0.6);
  for (const d of [-1, 1]) {
    const col = list.filter((t) => t.out === d).sort((a, b) => a.y - b.y);
    col.forEach((t, i) => { t.x = d < 0 ? m : W - m; t.y = clamp(t.y, top, low); if (i) t.y = Math.max(t.y, col[i - 1].y + s * 1.15); });
    for (let i = col.length - 1, y = low; i >= 0; i--, y -= s * 1.15) col[i].y = Math.min(col[i].y, y);
  }
  // In it: beside the name over your quarterback, not on it, and never on one another.
  const q = stage.label;
  if (q?.visible) {
    v.copy(q.position).applyMatrix4(cam.matrixWorldInverse);
    const px = (H / 2) * cam.projectionMatrix.elements[5] / Math.max(1, -v.z);
    v.applyMatrix4(cam.projectionMatrix);
    const cx = (v.x * 0.5 + 0.5) * W, cy = (0.5 - v.y * 0.5) * H, hw = q.scale.x * (q.userData.share ?? 1) * px / 2 + s / 2 + 3, hh = q.scale.y * px / 2 + s / 2;
    for (const t of list) if (!t.out && Math.abs(t.x - cx) < hw && Math.abs(t.y - cy) < hh) t.x = cx + (t.x < cx - 1 ? -hw : hw);
  }
  const inside = list.filter((t) => !t.out).sort((a, b) => a.x - b.x), gap = s * 1.05;
  for (let i = 1; i < inside.length; i++) {
    const a = inside[i - 1], b = inside[i], lack = gap - (b.x - a.x);
    if (lack > 0 && Math.abs(a.y - b.y) < s) { a.x -= lack / 2; b.x += lack / 2; }
  }
  for (const c of list) if (c.out) for (const t of inside) if (Math.abs(t.x - c.x) < gap && Math.abs(t.y - c.y) < s) t.x = c.x - c.out * gap;
  for (const t of list) {
    t.el.style.transform = `translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px)`;
    const cls = t.out < 0 ? 'l' : t.out > 0 ? 'r' : '';
    if (t.el.dataset.out !== cls) t.el.dataset.out = cls;
  }
}
