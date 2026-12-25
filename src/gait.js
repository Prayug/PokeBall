// One leg through one stride, in angles. The pace of the legs (Animator.update) and the legs
// themselves (model3d.driveLimbs) both come from here, so that a planted foot stays where it was
// put down: it goes back under the body exactly as fast as the body passes over it.

const PI = Math.PI, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), smooth = (k) => k * k * (3 - 2 * k);

// Where in the stride a leg is (p: the gait, in radians): 0 as its foot lands ahead, 1 as it leaves
// the turf behind, 2 as it lands again. duty: the share of a stride the foot is planted, half of it
// at a walk and less in a run, where both feet are off the turf between two steps.
export function strideU(p, duty) {
  const u = ((((p - PI / 2) % (PI * 2)) + PI * 2) % (PI * 2)) / PI, d = duty * 2;
  return u < d ? u / d : 1 + (u - d) / (2 - d);
}

// How much of a run it is, from 0 at a walk: read off the share of the stride a foot is planted.
export const runOf = (duty) => clamp((0.5 - duty) / 0.16, 0, 1);

// What the legs have to do at a speed: pace (radians a second) times the sine of the reach (how far
// a planted leg swings either side of straight down). leg: how far the foot goes per radian, yards.
export const needOf = (speed, leg, duty) => (PI * duty * speed) / leg;

// The leg at a moment of its stride. hip: how far it is swung toward where he is going (radians,
// back is negative); knee: how far the knee is folded, give of that under his weight; plant: 1 while
// the foot carries him, 0 while it is on its way; flat: how much the sole is held level. deep: how
// far the knee bends under the landing of a run. drive: how far past the landing the knee is driven
// up in a run (a front leg just reaches).
const L = { hip: 0, give: 0, knee: 0, plant: 0, flat: 1 };
export function legAt(p, duty, reach, deep, drive = 1) {
  const u = strideU(p, duty), run = runOf(duty);
  if (u < 1) {
    // Planted. The knee bends as the weight comes over it, which keeps the hips level: on a stiff
    // leg they would rise and drop with every step.
    // (The heel comes up only as the foot unloads: lifted sooner it would whip the toes back over
    // the turf.)
    const x = 1 - 2 * u;
    L.hip = Math.asin(Math.sin(reach) * x); L.give = L.knee = (0.12 + deep * run) * (1 - x * x);
    L.plant = clamp((0.9 - Math.abs(x)) / 0.3, 0, 1); L.flat = 1 - 0.3 * clamp((u - 0.8) * 5, 0, 1);
  } else {
    // On its way. In a run the knee is driven up past where the foot will land, and the foot is
    // already coming back as it touches down.
    const s = u - 1, top = reach + (reach * 0.3 + 0.15) * run * drive, m = 1 - 0.26 * run;
    L.hip = s < m ? -reach + (reach + top) * smooth(s / m) : top + (reach - top) * ((s - m) / (1 - m)) ** 2;
    // (Toes up again as soon as the foot is off, or they would drag under him.)
    L.give = 0; L.knee = 0; L.plant = 0; L.flat = s < 0.15 ? 0.7 - s : 0.55 + 0.45 * smooth(clamp((s - 0.15) / 0.3, 0, 1));
  }
  // The knee folds to carry the foot through clear of the turf: from just before it leaves until it
  // is all the way forward, so it lands instead of dragging there.
  if (u > 0.9) L.knee += (0.9 * Math.min(1, reach / 0.35) + 0.8 * run) * Math.sin(PI * ((u - 0.9) / 1.1));
  return L;
}
