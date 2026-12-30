// The equilibrium prediction, and how far a set of speeds is from it.
//
// Speeds are in units of the root-mean-square speed, which collisions and walls
// leave unchanged (a heavy disk borrows a negligible share). The Maxwell-Boltzmann
// laws are then:
//                       two dimensions            three dimensions
//   speed               2 v exp(-v^2)             sqrt(54/pi) v^2 exp(-3v^2/2)
//   velocity component  exp(-vx^2) / sqrt(pi)     sqrt(3/(2 pi)) exp(-3vx^2/2)
(function (root) {
  'use strict';

  // Average distance for n speeds in equilibrium is noise / sqrt(n). A finite gas
  // keeps fluctuating around this level and does not go to zero. The constants
  // were found by random sampling at fixed total energy; independent speeds would
  // give 0.87 instead.
  const laws = {
    2: {
      speedDensity: (v) => 2 * v * Math.exp(-v * v),
      speedCdf: (v) => 1 - Math.exp(-v * v),
      componentDensity: (v) => Math.exp(-v * v) / Math.sqrt(Math.PI),
      expectedDistance: (n) => 0.73 / Math.sqrt(n),
    },
    3: {
      speedDensity: (v) => Math.sqrt(54 / Math.PI) * v * v * Math.exp(-1.5 * v * v),
      speedCdf: speedCdf3,
      componentDensity: (v) => Math.sqrt(1.5 / Math.PI) * Math.exp(-1.5 * v * v),
      expectedDistance: (n) => 0.71 / Math.sqrt(n),
    },
  };

  // The integral of the speed density has no closed form in three dimensions.
  // This series has only positive terms, so it loses no precision.
  function speedCdf3(v) {
    const a = 1.5 * v * v;
    if (a > 40) return 1;
    let term = 4 / 3 * a * Math.sqrt(a / Math.PI) * Math.exp(-a);
    let sum = 0;
    for (let k = 1; term > 1e-16 * sum; k++) {
      sum += term;
      term *= a / (k + 1.5);
    }
    return sum;
  }

  // Counts per bin, plus how many values fell outside [min, max).
  function histogram(values, min, max, bins) {
    const counts = new Float64Array(bins);
    let outside = 0;
    for (const v of values) {
      const k = Math.floor((v - min) / (max - min) * bins);
      if (k >= 0 && k < bins) counts[k]++;
      else outside++;
    }
    return { counts, outside };
  }

  // Kolmogorov-Smirnov distance: the largest gap between the fraction of disks
  // slower than v and the predicted fraction, over all v. Needs no binning.
  function distanceFromEquilibrium(speeds, dimensions) {
    const { speedCdf } = laws[dimensions];
    const sorted = Float64Array.from(speeds).sort();
    const n = sorted.length;
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const f = speedCdf(sorted[i]);
      worst = Math.max(worst, f - i / n, (i + 1) / n - f);
    }
    return worst;
  }

  const api = { laws, histogram, distanceFromEquilibrium };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Stats = api;
})(globalThis);
