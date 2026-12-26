// What the light, the sky and the grass are like: by the time of day, then the ground it is in,
// then the weather. Directions are given as the player sees them: degrees to the right of
// straight up the field and above the horizon, so the low sun, the moon and the shadows fall the
// same way whichever end you attack. (Behind the play, a moon shows between 15 and 21 degrees to
// either side: nearer the middle is the big board with its lamps, further out the first mast.)
//   sky   overhead, halfway, at the horizon     glow  a brightening of it toward the sun
//   fog   color, where it starts and ends       hemi  from the sky, from the ground, how much
//   key   the one light that casts shadows      rim   a cooler one from behind the play
//   bounce, edge   on the players only: what the grass throws back up at them, a line of light along
//   their outline (lightBody in light.js)
//   stand how lit the front rows, the back rows and the country outside are after dark
//   tone  the color of the lamps' light on the ground   lamp, beam  how lit the lamps and the air
//   air   the color of the haze round the lamps and in their beams (a cold white unless given)
//   haze  how far the glare of the lamps spreads
//   wet, snow, sand   standing water, snow lying, sand running over the grass (turf.js)
const DAY = {
  night: 0, sky: ['#2a6dbf', '#73aee3', '#d3e6f3'], glow: { color: '#fff0cf', k: 0.42, size: 9, az: -84, el: 40 }, cloud: [0.62, '#ffffff'], fog: ['#bcd6ec', 100, 600],
  hemi: ['#dceaff', '#5b7a4d', 1.12], key: { color: '#fff0d6', k: 2.75, az: -128, el: 47 }, rim: { color: '#e3edff', k: 0.55 }, bounce: ['#e6f2cf', 0.45], edge: ['#eaf2ff', 0.4], stand: [1, 1, 1], tone: '#ffffff', lamp: 0.12, beam: 0, glowLines: 0, led: 0.85, stars: 0,
};
const DUSK = {
  night: 0.52, sky: ['#1b2458', '#7a4a86', '#ff9a52'], glow: { color: '#ffb35c', k: 0.85, size: 7, az: -33, el: 5 }, cloud: [0.6, '#c9698a'], fog: ['#c27a66', 120, 900],
  hemi: ['#c4b6e8', '#6a5f4c', 1.25], key: { color: '#ffb56e', k: 3.7, az: -104, el: 20 }, rim: { color: '#ff8f5c', k: 1.25 }, bounce: ['#d9d2ee', 0.55], edge: ['#ffc79a', 0.7], stand: [0.8, 0.5, 0.55], tone: '#ffe6cc', lamp: 0.8, beam: 0.35, glowLines: 0.3, led: 1, stars: 0.35,
  moon: { az: 19.5, el: 7.8, r: 1.1, color: '#fbe9d8', halo: 0.12 },
};
const NIGHT = {
  night: 1, sky: ['#020617', '#06123a', '#12306e'], glow: { color: '#2f62bd', k: 0.11, size: 3, az: 0, el: 2 }, cloud: [0.26, '#0e1c40'], fog: ['#122a5c', 70, 640],
  hemi: ['#8fb0f0', '#1d3a2a', 0.62], key: { color: '#f0f5ff', k: 2.95, az: -116, el: 50 }, rim: { color: '#8fbcff', k: 1.5 }, bounce: ['#dbe9e4', 0.6], edge: ['#cfe0ff', 0.8], stand: [0.62, 0.26, 0.16], tone: '#f4f6f2', lamp: 1, beam: 1, glowLines: 1, led: 1, stars: 1,
  moon: { az: 19, el: 7.8, r: 1.5, color: '#f4f2e8', halo: 0.34 },
};
const ROOFED = {
  night: 1, sky: ['#0b0e14', '#12161f', '#1a202c'], glow: null, cloud: [0, '#000000'], fog: ['#1b2433', 90, 520],
  hemi: ['#b9c8e8', '#2c4a38', 0.78], key: { color: '#fbfaff', k: 2.9, az: -112, el: 58 }, rim: { color: '#9cc4ff', k: 1.35 }, bounce: ['#e2ebe6', 0.55], edge: ['#dbe7ff', 0.7], stand: [0.5, 0.2, 0.3], tone: '#f1f5ff', lamp: 1, beam: 1, glowLines: 0.9, led: 1.1, stars: 0,
};
const GRASS = { a: '#2f6626', b: '#528c37', gain: 1, dry: '#8a8048', ink: '#eff3ec', wear: 0.8, mow: [1, 0, 5, 0.9], cross: [0, 1, 8.883, 0.32] };

const mixHex = (a, b, k) => { const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), p = n(a), q = n(b); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const mixAll = (L, list, k) => L.map((c, i) => mixHex(c, list[i], k));

export function lookFor({ stadium = 'classic', time = 'day', roof = false } = {}, weather = 'clear') {
  const base = roof ? ROOFED : time === 'night' ? NIGHT : time === 'dusk' ? DUSK : DAY, L = { ...base, turf: { ...GRASS }, wet: 0, snow: 0 }, dark = L.night > 0.9;
  if (stadium === 'seaside') {
    // Salt air: a clear bright sky, a band of light along the sea's edge, paler grass.
    L.sky = dark ? ['#030a1e', '#081c42', '#153d6c'] : time === 'dusk' ? ['#232a68', '#a5548a', '#ffb35e'] : ['#2380cf', '#6fbce8', '#dbf1f6'];
    L.fog = dark ? ['#123459', 110, 900] : time === 'dusk' ? ['#d18a6c', 170, 1200] : ['#c5e4f0', 220, 1300];
    Object.assign(L.turf, { a: '#3a7a2e', b: '#5fa33e', dry: '#a6935a', mow: [0.7071, 0.7071, 5, 0.85], cross: [0.7071, -0.7071, 5, 0.3] });
    if (dark) L.moon = { az: 15.8, el: 7.7, r: 1.4, color: '#fdf5dd', halo: 0.4 };
  } else if (stadium === 'mountain') {
    L.sky = dark ? ['#020717', '#08183c', '#1b3c70'] : time === 'dusk' ? ['#1e2a63', '#8a5a96', '#ffb27d'] : ['#1a5cb2', '#5fa3e0', '#cfe4f4'];
    L.fog = dark ? ['#162f5c', 90, 1300] : time === 'dusk' ? ['#c68c92', 200, 1900] : ['#b7d2ea', 260, 2300];
    Object.assign(L.turf, { a: time === 'dusk' ? '#2c6a38' : '#366632', b: time === 'dusk' ? '#4a8c46' : '#588a41', dry: '#8a8050', mow: [1, 0, 10, 0.95], cross: [0, 1, 5, 0] });
    L.hemi = [L.hemi[0], dark ? '#25404a' : '#6d8390', L.hemi[2] * 1.08];
    if (dark) { L.stars = 1.25; L.moon = { az: -21, el: 8.4, r: 1.2, color: '#eef4ff', halo: 0.36 }; }
  } else if (stadium === 'haunted') {
    // Violet mist, a moon far too large, and grass nobody has been kind to.
    L.sky = dark ? ['#04020c', '#130828', '#371c5c'] : ['#160a34', '#5a2a6e', '#e07a56']; L.fog = dark ? ['#2a1648', 70, 700] : ['#8a4a68', 50, 560];
    L.glow = { color: dark ? '#8a5cd6' : '#ff8a4a', k: dark ? 0.12 : 0.34, size: 4, az: -30, el: 6 }; L.cloud = [0.62, dark ? '#1f1138' : '#7a3656'];
    L.moon = { az: -18.6, el: 6.9, r: 3.2, color: dark ? '#f6efff' : '#ffdcb0', halo: dark ? 0.24 : 0.4 }; L.tone = '#e6dcff'; L.hemi = ['#a58ee6', '#2c2a3a', 0.72]; L.key = { ...L.key, color: dark ? '#efe9ff' : '#ffbd86', k: dark ? 2.75 : 2.7 }; L.rim = { color: '#a07cff', k: 1.7 }; L.bounce = ['#c3b6ee', 0.75]; L.edge = [dark ? '#c4adff' : '#ffb48c', 0.85];
    L.stand = [0.58, 0.24, dark ? 0.34 : 0.5]; L.beam *= 0.8; L.stars = 0.5;
    Object.assign(L.turf, { a: dark ? '#43683a' : '#3a7440', b: dark ? '#668b49' : '#5c9a4c', dry: '#8b7455', wear: 1, mow: [1, 0, 5, 0.7], cross: [0, 1, 5, 0] });
  } else if (stadium === 'dome') {
    L.beam = 0.55;
    Object.assign(L.turf, { a: '#316329', b: '#4f8839', dry: '#5a7a44', wear: 0.15, mow: [1, 0, 5, 1], cross: [0, 1, 5, 0] });
  }
  if (L.night > 0.3 && !dark) L.turf.gain = 2;
  // How far the lamps' light spreads in the air: on a clear night the masts glow, the sky stays dark.
  const clear = weather === 'clear' || weather === 'sun'; L.haze = roof || clear ? 0.3 : 1; if (clear && !roof) L.beam *= 0.6;
  if (roof) return L;
  if (weather === 'sun') {
    // Heat, to be told from any clear day at a glance: a hard light, few clouds, and by day a bleached
    // sky with a warm haze under it (a little darker than the sky, or the towers were cut out of
    // cardboard). The grass is only a little drier: scorched all over, it was mustard, and the yellow
    // line to gain was lost on it.
    L.key = { ...L.key, k: L.key.k * 1.12 }; L.cloud = [L.cloud[0] * 0.45, L.cloud[1]]; if (L.glow) L.glow = { ...L.glow, k: L.glow.k * 1.5 };
    if (!dark) L.tone = mixHex(L.tone, '#ffe9c2', 0.6);
    if (time === 'day') { L.turf.a = mixHex(L.turf.a, '#7d7a30', 0.14); L.turf.b = mixHex(L.turf.b, '#b3a650', 0.18); L.turf.wear = 1; L.key.color = mixHex(L.key.color, '#ffd27a', 0.35); L.sky = [mixHex(L.sky[0], '#4a8ac6', 0.6), '#cfe0df', '#fdebc2']; L.fog = ['#dfd0aa', 70, 640]; L.hemi = [mixHex(L.hemi[0], '#ffeec6', 0.4), L.hemi[1], L.hemi[2] * 0.85]; }
  }
  if (weather === 'rain') {
    L.sky = mixAll(L.sky, dark ? ['#05080f', '#0f1828', '#2a3d58'] : ['#4a5668', '#74818f', '#a3afb9'], 0.85); L.fog = [dark ? '#22344f' : time === 'dusk' ? '#7a6f7c' : '#9aa7b3', dark ? 40 : 60, dark ? 360 : 420]; L.cloud = [1, dark ? '#1a2536' : '#7d8894']; L.stars = 0; L.moon = null; L.glow = L.glow && { ...L.glow, k: L.glow.k * 0.35 };
    L.key = { ...L.key, k: L.key.k * (dark ? 0.9 : 0.55), color: dark ? '#e4eeff' : '#dde6f2' }; L.hemi = [mixHex(L.hemi[0], '#aebccc', 0.5), L.hemi[1], L.hemi[2] * 1.15]; L.wet = 1; L.beam = Math.max(L.beam, 0.3) * 1.12; L.lamp = Math.max(L.lamp, 0.85); L.night = Math.max(L.night, 0.3); if (!dark) L.stand = [0.95, 0.8, 0.8];
  }
  if (weather === 'hail') {
    // (At dusk it is the blue hour: no sun comes through these clouds, so the snow lies cold and white under the lamps.)
    const eve = time === 'dusk';
    L.sky = mixAll(L.sky, dark ? ['#0a1224', '#1c2c4c', '#4a648c'] : eve ? ['#2c3a58', '#5a6b90', '#a8a9c0'] : ['#7d90a8', '#a9bacb', '#d5dfe8'], eve ? 0.88 : 0.8); L.fog = [dark ? '#3a5178' : eve ? '#8088a6' : '#cdd8e2', dark ? 40 : 60, dark ? 400 : 460]; L.cloud = [1, dark ? '#2c3b58' : eve ? '#6f7b9a' : '#c0ccd8']; L.stars = 0; L.moon = null;
    L.hemi = [eve ? '#b9c9ee' : '#dbe8fb', dark ? '#5a6c88' : '#aebccc', L.hemi[2] * (eve ? 0.95 : 1.12)]; L.bounce = ['#e4ecfa', L.bounce[1] * 1.25]; L.key = { ...L.key, color: eve ? '#f1ece8' : L.key.color, k: L.key.k * (dark ? 0.88 : eve ? 0.74 : 0.62) }; if (eve) { L.turf.gain = 1.35; L.rim = { color: mixHex(L.rim.color, '#cfe0ff', 0.8), k: L.rim.k * 0.7 }; L.tone = mixHex(L.tone, '#f0f4ff', 0.75); } L.snow = 1; L.turf.a = mixHex(L.turf.a, '#56614a', 0.45); L.turf.b = mixHex(L.turf.b, '#6a7550', 0.45); L.beam = Math.max(L.beam, 0.25) * 1.1; L.lamp = Math.max(L.lamp, 0.8); L.night = Math.max(L.night, 0.25); if (!dark) L.stand = [1, 0.85, 0.85];
  }
  if (weather === 'sand') {
    // Dust in the air: the far end of the ground goes pale in it, brown low down where the lights
    // catch it, the sky still itself above. The grass keeps its green; the sand runs over it (turf.js).
    L.sky = dark ? ['#060a1a', '#2a2a3c', '#8a6440'] : mixAll(L.sky, ['#a08458', '#cdaa72', '#e8cf9e'], 0.75); L.fog = [dark ? '#7d6042' : time === 'dusk' ? '#c79663' : '#dfc596', 14, dark ? 200 : 220]; L.cloud = [0.4, dark ? '#3a322f' : '#d9bd8c']; L.stars *= 0.45; L.sand = 1;
    L.key = { ...L.key, color: mixHex(L.key.color, '#ffdca8', 0.45), k: L.key.k * 0.95 }; L.tone = mixHex(L.tone, '#fff0da', 0.7); L.hemi = [mixHex(L.hemi[0], '#e6c79a', 0.45), L.hemi[1], L.hemi[2]]; L.bounce = [mixHex(L.bounce[0], '#f0d3a4', 0.5), L.bounce[1]]; L.edge = [mixHex(L.edge[0], '#ffdcae', 0.5), L.edge[1]]; L.beam = Math.max(L.beam, 0.2) * 0.8; L.air = dark ? '#c88a4c' : '#e6bd82'; L.lamp *= dark ? 0.82 : 1; L.turf.a = mixHex(L.turf.a, '#8a7a4a', 0.08); L.turf.b = mixHex(L.turf.b, '#a08c56', 0.08); L.turf.wear = 1;
  }
  return L;
}

// What each ground is built of. seats take the home team's color everywhere.
export const BUILD = {
  classic: { concrete: ['#434c58', '#5f6975'], dark: '#1d242e', steel: '#8794a3', trim: '#36404d', lit: '#ffd9a0', facade: ['#7c8896', '#5c6775', '#3a4452'], roofTop: '#b7c2cd', under: '#66727f' },
  dome: { concrete: ['#363e4c', '#4c5666'], dark: '#161b25', steel: '#93a1b4', trim: '#2c3646', lit: '#cfe4ff', facade: ['#8390a2', '#667386', '#47546a'], roofTop: '#9aa8bb', under: '#1d2430' },
  mountain: { concrete: ['#4a4a4c', '#6b6a68'], dark: '#2a2320', steel: '#7a5638', trim: '#4a3526', lit: '#ffc27a', facade: ['#7a5a3e', '#8d8a86', '#4f3727'], roofTop: '#eef4fa', under: '#5a3f2a' },
  seaside: { concrete: ['#66717c', '#8b959d'], dark: '#25405a', steel: '#e8eef2', trim: '#2f6f96', lit: '#ffe3b0', facade: ['#e6ecef', '#c9d4da', '#3a7ba3'], roofTop: '#f4f7f8', under: '#b9c8d2' },
  haunted: { concrete: ['#3a3642', '#4f4a59'], dark: '#17131f', steel: '#3a3244', trim: '#2b2436', lit: '#9affb4', facade: ['#4a4456', '#3a3546', '#241f2e'], roofTop: '#2e2639', under: '#1a1522' },
};
