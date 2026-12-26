// Getting shaders ready before they are needed. The graphics driver takes a moment to build each
// one, and a picture drawn before it has finished freezes the page until it is: a second or more
// as the menu or a game opens, and again for every new Pokémon on the field. So whatever is new is
// handed to the driver first, and drawn once it says it is done.

// (Asking the driver how each shader compiled makes the page wait as well. That is only worth it
// when looking for a mistake in one: open the page with ?shaders.)
export function quietShaders(renderer) {
  renderer.debug.checkShaderErrors = /[?&]shaders\b/.test(location.search);
}

// Call this after a picture is drawn: what was built once stays. (three throws a shader away with the
// last thing that is drawn with it. As a highlight begins every figure is put up anew, and in between
// nobody was using the shaders of their eyes: they were built again on the spot, and the picture stood
// still for up to half a second.)
export function keepShaders(renderer) {
  for (const p of renderer.info.programs ?? []) if (!p.kept) { p.kept = true; p.usedTimes++; }
}

// Resolves when everything group is drawn with is ready, lit as it will be in the scene. (Like
// three's own compileAsync, but a material thrown away in the meantime does not hold it up, and
// nothing waits longer than five seconds.)
export function compileAhead(renderer, group, camera, scene = group) {
  // (With the graphics context lost there is nothing to prepare: it is all built when it is back.)
  let left = new Set(); const t0 = performance.now();
  try { left = renderer.compile(group, camera, scene); } catch { /* see above */ }
  return new Promise((done) => {
    const look = () => {
      for (const m of left) if (renderer.properties.get(m).currentProgram?.isReady() ?? true) left.delete(m);
      if (!left.size || performance.now() - t0 > 5000) done(); else setTimeout(look, 10);
    };
    look();
  });
}
