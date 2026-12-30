'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Gas } = require('../src/physics.js');
const Stats = require('../src/stats.js');
const { scenarios, create } = require('../src/scenarios.js');

const near = (actual, expected, tol, label) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: ${actual} vs ${expected} (tolerance ${tol})`);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Straightforward reference: check every pair and wall for the next event.
function bruteForce({ width, height, depth, radius, x, y, z, vx, vy, vz, heavy }, end) {
  const s = {
    x: [...x], y: [...y], z: [...z], vx: [...vx], vy: [...vy], vz: [...vz], collisions: 0,
  };
  const radii = x.map(() => radius);
  const masses = x.map(() => 1);
  if (heavy) {
    s.x.push(heavy.x); s.y.push(heavy.y); s.z.push(heavy.z);
    s.vx.push(0); s.vy.push(0); s.vz.push(0);
    radii.push(heavy.radius); masses.push(heavy.mass);
  }
  const n = s.x.length;
  let time = 0;
  for (;;) {
    let best = end - time;
    let hit = null;
    const consider = (dt, action) => {
      if (dt < best) { best = dt; hit = action; }
    };
    for (let i = 0; i < n; i++) {
      for (const [p, v, size] of [[s.x, s.vx, width], [s.y, s.vy, height], [s.z, s.vz, depth]]) {
        if (v[i] === 0) continue;
        consider(((v[i] > 0 ? size - radii[i] : radii[i]) - p[i]) / v[i], () => { v[i] = -v[i]; });
      }
      for (let j = i + 1; j < n; j++) {
        const d = [s.x[j] - s.x[i], s.y[j] - s.y[i], s.z[j] - s.z[i]];
        const u = [s.vx[j] - s.vx[i], s.vy[j] - s.vy[i], s.vz[j] - s.vz[i]];
        const b = dot(d, u);
        const a = dot(u, u);
        const disc = b * b - a * (dot(d, d) - (radii[i] + radii[j]) ** 2);
        if (b >= 0 || disc < 0) continue;
        consider((-b - Math.sqrt(disc)) / a, () => {
          const e = [s.x[j] - s.x[i], s.y[j] - s.y[i], s.z[j] - s.z[i]];
          const k = dot(u, e) / dot(e, e);
          const ki = 2 * k * masses[j] / (masses[i] + masses[j]);
          const kj = 2 * k * masses[i] / (masses[i] + masses[j]);
          s.vx[i] += ki * e[0]; s.vy[i] += ki * e[1]; s.vz[i] += ki * e[2];
          s.vx[j] -= kj * e[0]; s.vy[j] -= kj * e[1]; s.vz[j] -= kj * e[2];
          s.collisions++;
        });
      }
    }
    for (let i = 0; i < n; i++) {
      s.x[i] += s.vx[i] * best;
      s.y[i] += s.vy[i] * best;
      s.z[i] += s.vz[i] * best;
    }
    time += best;
    if (!hit) return s;
    hit();
  }
}

test('a head-on collision swaps velocities at the right moment', () => {
  const gas = new Gas({ width: 10, height: 10, radius: 0.5, x: [3, 6], y: [5, 5], vx: [1, 0], vy: [0, 0] });
  gas.advanceTo(1.99);
  assert.equal(gas.collisions, 0);
  gas.advanceTo(3);
  assert.equal(gas.collisions, 1);
  near(gas.x[0], 5, 1e-12, 'first disk stops at contact');
  near(gas.x[1], 7, 1e-12, 'second disk carries on');
});

test('an oblique collision conserves momentum and energy', () => {
  const gas = new Gas({ width: 10, height: 10, radius: 0.5, x: [3, 6], y: [5, 5.4], vx: [1, -0.5], vy: [0.1, 0] });
  gas.advanceTo(2.5);
  assert.equal(gas.collisions, 1);
  near(gas.vx[0] + gas.vx[1], 0.5, 1e-12, 'x momentum');
  near(gas.vy[0] + gas.vy[1], 0.1, 1e-12, 'y momentum');
  near(gas.meanSquareSpeed(), (1 + 0.01 + 0.25) / 2, 1e-12, 'energy');
});

test('agrees with a brute-force simulation', () => {
  // Chaos multiplies rounding differences, so compare short runs.
  const dilute = { n: 40, fill: 0.15, end: 0.5 };
  const dense = { n: 100, fill: 0.4, end: 0.12 };
  for (const key of Object.keys(scenarios)) for (const { n, fill, end } of [dilute, dense]) {
    const setup = create(key, { n, fill, seed: 7 });
    const reference = bruteForce(setup, end);
    const gas = new Gas(setup);
    gas.advanceTo(end);
    assert.ok(reference.collisions > 20, `${key}: only ${reference.collisions} collisions`);
    assert.equal(gas.collisions, reference.collisions, key);
    for (let i = 0; i < gas.n; i++) {
      near(gas.x[i], reference.x[i], 1e-6, `${key} x[${i}]`);
      near(gas.y[i], reference.y[i], 1e-6, `${key} y[${i}]`);
    }
  }
});

test('a gas with a heavy disk agrees with a brute-force simulation', () => {
  for (const { n, fill, end } of [{ n: 40, fill: 0.1, end: 0.8 }, { n: 100, fill: 0.35, end: 0.2 }]) {
    const setup = create('single', { n, fill, seed: 7, heavyMass: 10 });
    const reference = bruteForce(setup, end);
    const gas = new Gas(setup);
    gas.advanceTo(end);
    assert.ok(gas.heavyCollisions >= 3, `only ${gas.heavyCollisions} heavy collisions`);
    assert.equal(gas.collisions + gas.heavyCollisions, reference.collisions);
    for (let i = 0; i <= n; i++) {
      near(gas.x[i], reference.x[i], 1e-6, `x[${i}]`);
      near(gas.y[i], reference.y[i], 1e-6, `y[${i}]`);
    }
  }
});

test('a heavy disk takes an equal share of the energy and never overlaps', () => {
  const mass = 10;
  const gas = new Gas(create('single', { n: 300, fill: 0.1, heavyMass: mass }));
  const start = gas.energy();
  const { n, heavy } = gas;
  let share = 0;
  const samples = 4000;
  gas.advanceTo(2);
  for (let k = 0; k < samples; k++) {
    gas.advanceTo(gas.time + 0.05);
    share += mass * (gas.vx[n] ** 2 + gas.vy[n] ** 2) / 2 / samples;
    assert.ok(gas.x[n] > heavy.radius - 1e-9 && gas.x[n] < gas.width - heavy.radius + 1e-9, 'x inside');
    assert.ok(gas.y[n] > heavy.radius - 1e-9 && gas.y[n] < gas.height - heavy.radius + 1e-9, 'y inside');
    for (let i = 0; i < n; i++) {
      const gap = Math.hypot(gas.x[i] - gas.x[n], gas.y[i] - gas.y[n]) - gas.radius - heavy.radius;
      assert.ok(gap > -1e-9, `overlap: ${gap}`);
    }
  }
  near(share / (start / (n + 1)), 1, 0.15, 'heavy disk energy relative to an equal share');
  near(gas.energy() / start, 1, 1e-11, 'energy');
});

test('a dense gas keeps its energy, stays in the box and never overlaps', () => {
  const gas = new Gas(create('single', { n: 500, fill: 0.4 }));
  for (let step = 1; step <= 20; step++) {
    gas.advanceTo(step * 0.1);
    let closest = Infinity;
    for (let i = 0; i < gas.n; i++) {
      assert.ok(gas.x[i] > gas.radius - 1e-9 && gas.x[i] < gas.width - gas.radius + 1e-9, 'x inside');
      assert.ok(gas.y[i] > gas.radius - 1e-9 && gas.y[i] < gas.height - gas.radius + 1e-9, 'y inside');
      for (let j = 0; j < i; j++) {
        closest = Math.min(closest, Math.hypot(gas.x[i] - gas.x[j], gas.y[i] - gas.y[j]));
      }
    }
    assert.ok(closest > 2 * gas.radius - 1e-9, `overlap: ${closest} < ${2 * gas.radius}`);
  }
  assert.ok(gas.collisions > 10000);
  near(gas.meanSquareSpeed(), 1, 1e-11, 'energy');
});

test('every scenario relaxes to the Maxwell-Boltzmann distribution', () => {
  const n = 2000;
  for (const key of Object.keys(scenarios)) {
    const gas = new Gas(create(key, { n, fill: 0.1 }));
    const start = Stats.distanceFromEquilibrium(gas.speeds(), 2);
    assert.ok(start > 0.3, `${key} starts far from equilibrium: ${start}`);

    // Speeds settle within a few collisions, but the beam also sets the whole
    // gas sloshing from side to side, which takes until about t = 15 to fade.
    gas.advanceTo(15);
    // Average several moments: each alone scatters by about 26%.
    let mean = 0;
    let vx2 = 0;
    for (let k = 0; k < 20; k++) {
      gas.advanceTo(gas.time + 0.2);
      mean += Stats.distanceFromEquilibrium(gas.speeds(), 2) / 20;
      vx2 += gas.vx.reduce((sum, v) => sum + v * v, 0) / n / 20;
    }
    near(mean / Stats.laws[2].expectedDistance(n), 1, 0.25, `${key} distance relative to pure sampling noise`);
    near(vx2, 0.5, 0.03, `${key} energy shared equally between x and y`);
    near(gas.meanSquareSpeed(), 1, 1e-11, `${key} energy`);
  }
});

test('the equilibrium collision rate matches kinetic theory', () => {
  const n = 2000;
  const fill = 0.1;
  const gas = new Gas(create('single', { n, fill }));
  gas.advanceTo(1);
  const before = gas.collisions;
  gas.advanceTo(3);
  const rate = 2 * (gas.collisions - before) / n / 2;
  // Enskog: 2 sqrt(pi) n d g sqrt(kT/m), with kT/m = 1/2 at unit rms speed and
  // centres confined to the box less one radius on each side.
  const d = 2 * gas.radius;
  const density = n / ((gas.width - d) * (gas.height - d));
  const g = (1 - 7 * fill / 16) / (1 - fill) ** 2;
  const theory = 2 * Math.sqrt(Math.PI / 2) * density * d * g;
  near(rate / theory, 1, 0.03, 'collision rate relative to theory');
});

test('3D: agrees with a brute-force simulation, with and without a heavy ball', () => {
  for (const key of Object.keys(scenarios)) for (const heavyMass of [0, 10]) {
    for (const { n, fill, end } of [{ n: 60, fill: 0.1, end: 0.6 }, { n: 100, fill: 0.3, end: 0.2 }]) {
      const label = `${key}, heavy ${heavyMass}, fill ${fill}`;
      const setup = create(key, { n, fill, seed: 7, heavyMass, dimensions: 3 });
      const reference = bruteForce(setup, end);
      const gas = new Gas(setup);
      gas.advanceTo(end);
      assert.ok(reference.collisions > 20, `${label}: only ${reference.collisions} collisions`);
      assert.equal(gas.collisions + gas.heavyCollisions, reference.collisions, label);
      for (let i = 0; i < gas.total; i++) {
        for (const axis of ['x', 'y', 'z']) near(gas[axis][i], reference[axis][i], 1e-6, `${label} ${axis}[${i}]`);
      }
    }
  }
});

test('3D: a dense gas keeps its energy, stays in the box and never overlaps', () => {
  const gas = new Gas(create('single', { n: 500, fill: 0.3, dimensions: 3 }));
  const { radius } = gas;
  for (let step = 1; step <= 20; step++) {
    gas.advanceTo(step * 0.1);
    for (let i = 0; i < gas.n; i++) {
      for (const [axis, size] of [['x', gas.width], ['y', gas.height], ['z', gas.depth]]) {
        assert.ok(gas[axis][i] > radius - 1e-9 && gas[axis][i] < size - radius + 1e-9, `${axis} inside`);
      }
      for (let j = 0; j < i; j++) {
        const gap = Math.hypot(gas.x[i] - gas.x[j], gas.y[i] - gas.y[j], gas.z[i] - gas.z[j]) - 2 * radius;
        assert.ok(gap > -1e-9, `overlap: ${gap}`);
      }
    }
  }
  assert.ok(gas.collisions > 10000, `only ${gas.collisions} collisions`);
  near(gas.meanSquareSpeed(), 1, 1e-11, 'energy');
});

test('3D: the predicted laws are consistent', () => {
  const law = Stats.laws[3];
  const step = 1e-3;
  let total = 0;
  let square = 0;
  let component = 0;
  for (let v = step / 2; v < 6; v += step) {
    total += law.speedDensity(v) * step;
    square += v * v * law.speedDensity(v) * step;
    component += 2 * law.componentDensity(v) * step;
    near(law.speedCdf(v + step / 2), total, 1e-6, `fraction slower than ${v}`);
  }
  near(total, 1, 1e-6, 'speeds');
  near(square, 1, 1e-6, 'mean squared speed');
  near(component, 1, 1e-6, 'components');
});

test('3D: every scenario relaxes to the Maxwell-Boltzmann distribution', () => {
  const n = 2000;
  for (const key of Object.keys(scenarios)) {
    const gas = new Gas(create(key, { n, fill: 0.1, dimensions: 3 }));
    const start = Stats.distanceFromEquilibrium(gas.speeds(), 3);
    assert.ok(start > 0.3, `${key} starts far from equilibrium: ${start}`);
    gas.advanceTo(15);
    let mean = 0;
    const shares = { vx: 0, vy: 0, vz: 0 };
    for (let k = 0; k < 20; k++) {
      gas.advanceTo(gas.time + 0.2);
      mean += Stats.distanceFromEquilibrium(gas.speeds(), 3) / 20;
      for (const c of Object.keys(shares)) shares[c] += gas[c].reduce((sum, v) => sum + v * v, 0) / n / 20;
    }
    near(mean / Stats.laws[3].expectedDistance(n), 1, 0.25, `${key} distance relative to pure sampling noise`);
    for (const [c, share] of Object.entries(shares)) near(share, 1 / 3, 0.02, `${key} energy share of ${c}`);
    near(gas.meanSquareSpeed(), 1, 1e-11, `${key} energy`);
  }
});

test('3D: the equilibrium collision rate matches kinetic theory', () => {
  const n = 3000;
  const fill = 0.05;
  const gas = new Gas(create('single', { n, fill, dimensions: 3 }));
  gas.advanceTo(1);
  const before = gas.collisions;
  gas.advanceTo(4);
  const rate = 2 * (gas.collisions - before) / n / 3;
  // Enskog: 4 sqrt(pi) n d^2 g sqrt(kT/m), with kT/m = 1/3 at unit rms speed.
  const d = 2 * gas.radius;
  const sides = [gas.width - d, gas.height - d, gas.depth - d];
  const density = n / (sides[0] * sides[1] * sides[2]);
  // Next to a wall, no partner can reach the side of a ball that faces it. Averaged
  // over the ball's distance from the wall, that loses d/4 per unit of wall area.
  const reachable = 1 - d / 4 * sides.reduce((sum, side) => sum + 2 / side, 0);
  const g = (1 - fill / 2) / (1 - fill) ** 3;
  const theory = 4 * Math.sqrt(Math.PI / 3) * density * d * d * g * reachable;
  near(rate / theory, 1, 0.03, 'collision rate relative to theory');
});
