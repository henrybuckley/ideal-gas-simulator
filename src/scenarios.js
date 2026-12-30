// Starting configurations. Positions are random (but repeatable); velocities
// follow a fixed rule, then are scaled so that the rms speed is exactly 1.
//
// Random positions matter: a regular lattice can collide so symmetrically that
// the motion never spreads to all directions.
(function (root) {
  'use strict';

  const WIDTH = 1.4;
  const HEIGHT = 1;
  const DEPTH = 1; // in three dimensions
  const HEAVY_RADIUS = { 2: 0.06, 3: 0.12 };
  // The fullest box that random placement can still fill quickly.
  const MAX_FILL = { 2: 0.4, 3: 0.3 };

  // speed(i, x) is for disk i at horizontal position x (0 to 1). Directions are
  // spread evenly, or all to the right if `aligned`.
  // Listed in this order on the page, which starts with the first.
  const scenarios = {
    one: {
      name: 'One very fast, the rest still',
      note: "All the energy starts in one disk. Watch it spread through collisions until the speed histogram settles onto the Maxwell–Boltzmann curve.",
      speed: (i) => (i === 0 ? 1 : 0),
      aligned: true,
    },
    single: {
      name: 'Same speed, all directions',
      note: "Every disk starts at the same speed, so the speed histogram is one tall bar. Within a few collisions per disk it spreads into the curve.",
      speed: () => 1,
    },
    beam: {
      name: 'Same speed, same direction',
      note: "The whole gas starts moving right together. Watch the horizontal velocity chart: the gas sloshes between the walls before it settles, so this one takes longer.",
      speed: () => 1,
      aligned: true,
    },
    two: {
      name: 'Half slow, half fast',
      note: "Two speeds mixed evenly through the box. The two bars of the speed histogram melt together into one curve.",
      speed: (i) => (i % 2 ? 1.4 : 0.2),
    },
    halves: {
      name: 'Fast on the left, slow on the right',
      note: "A hot half and a cold half. The hot side expands and squeezes the cold side, so in a crowded box the distance can fall and then rise again before it evens out.",
      speed: (i, x) => (x < 0.5 ? 1.4 : 0.2),
    },
    few: {
      name: '5% moving, the rest still',
      note: "Only one disk in twenty starts moving. The moving disks share their energy with the still ones until all of them follow the curve.",
      speed: (i) => (i % 20 ? 0 : 1),
    },
  };

  // Unit vector number i of n, evenly spread: steps round a circle, or in three
  // dimensions a spiral from pole to pole with equal area per point.
  function direction(i, n, dimensions) {
    if (dimensions === 2) {
      const angle = 2 * Math.PI * i / n;
      return [Math.cos(angle), Math.sin(angle), 0];
    }
    const up = 1 - (2 * i + 1) / n;
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const level = Math.sqrt(1 - up * up);
    return [level * Math.cos(angle), up, level * Math.sin(angle)];
  }

  // Small seeded generator (mulberry32), so a restart repeats the same run.
  function randomSource(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // n disks covering the fraction `fill` of the box, or n balls filling it. A
  // heavyMass above zero adds one large disk of that mass, at rest in the centre.
  // Placement by rejection slows sharply not far above MAX_FILL, and cannot get
  // past about 0.55 in two dimensions or 0.38 in three.
  function create(key, { n, fill, seed = 1, heavyMass = 0, dimensions = 2 }) {
    const random = randomSource(seed);
    const solid = dimensions === 3;
    const depth = solid ? DEPTH : 0;
    const radius = solid
      ? Math.cbrt(fill * WIDTH * HEIGHT * DEPTH / (n * 4 / 3 * Math.PI))
      : Math.sqrt(fill * WIDTH * HEIGHT / (n * Math.PI));
    const heavy = heavyMass
      ? { x: WIDTH / 2, y: HEIGHT / 2, z: depth / 2, radius: HEAVY_RADIUS[dimensions], mass: heavyMass }
      : null;
    const x = [];
    const y = [];
    const z = [];
    while (x.length < n) {
      const px = radius + random() * (WIDTH - 2 * radius);
      const py = radius + random() * (HEIGHT - 2 * radius);
      const pz = solid ? radius + random() * (depth - 2 * radius) : 0;
      let free = !heavy ||
        Math.hypot(px - heavy.x, py - heavy.y, pz - heavy.z) > radius + heavy.radius;
      for (let j = 0; j < x.length && free; j++) {
        free = (px - x[j]) ** 2 + (py - y[j]) ** 2 + (pz - z[j]) ** 2 > 4 * radius * radius;
      }
      if (free) {
        x.push(px);
        y.push(py);
        z.push(pz);
      }
    }
    const { speed, aligned } = scenarios[key];
    const speeds = x.map((px, i) => speed(i, px / WIDTH));
    const rms = Math.sqrt(speeds.reduce((sum, s) => sum + s * s, 0) / n);
    const v = speeds.map((s, i) =>
      (aligned ? [1, 0, 0] : direction(i, n, dimensions)).map((part) => s / rms * part));
    return {
      width: WIDTH,
      height: HEIGHT,
      depth,
      radius,
      heavy,
      x,
      y,
      z,
      vx: v.map((d) => d[0]),
      vy: v.map((d) => d[1]),
      vz: v.map((d) => d[2]),
    };
  }

  const api = { scenarios, create, MAX_FILL };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Scenarios = api;
})(globalThis);
