// Event-driven dynamics of identical elastic disks (mass 1) in a closed box,
// with room for one larger, heavier disk among them. Given a depth, the box is
// three-dimensional and the disks are balls. A flat gas is the same thing with
// every z and vz zero, so nothing ever moves or collides in that direction.
//
// Between collisions a disk moves in a straight line, so the time of every
// collision can be solved for exactly. We jump from event to event instead of
// taking fixed steps: disks never overlap and no collision is missed.
//
// Each disk holds only its own earliest event: hitting another disk, hitting a
// wall, or crossing into the next cell of a grid that limits which neighbours
// need checking. If its partner is deflected first, the stored event is stale;
// that is detected when it comes up, and the disk looks for its next event then.
//
// The heavy disk can span many cells, so it stays out of the grid: every disk
// always checks it, and it always checks every disk.
//
// Plain script rather than an ES module, so index.html works straight from disk.
(function (root) {
  'use strict';

  // Event kinds below zero; zero and above is the index of the other disk.
  const WALL_X = -1;
  const WALL_Y = -2;
  const WALL_Z = -3;
  const CELL_X = -4;
  const CELL_Y = -5;
  const CELL_Z = -6;

  class Gas {
    // x, y, vx, vy: one entry per disk. Disks must start inside and not overlap.
    // heavy, if given, is { x, y, radius, mass } for a disk starting at rest. It
    // is stored last, at index n, and left out of n and `collisions`.
    // For three dimensions, also give depth, z and vz, and z for heavy.
    constructor({ width, height, depth = 0, radius, x, y, z, vx, vy, vz, heavy = null }) {
      const n = x.length;
      const dimensions = depth ? 3 : 2;
      if (!depth) z = vz = new Float64Array(n);
      const total = heavy ? n + 1 : n;
      Object.assign(this, { width, height, depth, dimensions, radius, n, total, heavy, time: 0 });
      this.collisions = 0;
      this.heavyCollisions = 0;
      this.x = Float64Array.from(heavy ? [...x, heavy.x] : x);
      this.y = Float64Array.from(heavy ? [...y, heavy.y] : y);
      this.z = Float64Array.from(heavy ? [...z, heavy.z || 0] : z);
      this.vx = Float64Array.from(heavy ? [...vx, 0] : vx);
      this.vy = Float64Array.from(heavy ? [...vy, 0] : vy);
      this.vz = Float64Array.from(heavy ? [...vz, 0] : vz);
      this.updated = new Float64Array(total); // time at which x, y, z were last valid
      this.hits = new Uint32Array(total); // velocity changes, to spot stale events

      // Cells at least one diameter wide, holding about one disk each.
      const spacing = depth ? Math.cbrt(width * height * depth / n) : Math.sqrt(width * height / n);
      const size = Math.max(2 * radius, spacing);
      this.nx = Math.max(1, Math.floor(width / size));
      this.ny = Math.max(1, Math.floor(height / size));
      this.nz = Math.max(1, Math.floor(depth / size));
      this.cellW = width / this.nx;
      this.cellH = height / this.ny;
      this.cellD = depth / this.nz;
      this.cx = new Int32Array(n);
      this.cy = new Int32Array(n);
      this.cz = new Int32Array(n);
      this.head = new Int32Array(this.nx * this.ny * this.nz).fill(-1);
      this.next = new Int32Array(n);
      this.prev = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        this.cx[i] = Math.min(this.nx - 1, Math.floor(x[i] / this.cellW));
        this.cy[i] = Math.min(this.ny - 1, Math.floor(y[i] / this.cellH));
        if (depth) this.cz[i] = Math.min(this.nz - 1, Math.floor(z[i] / this.cellD));
        this.link(i);
      }

      // Tournament tree: each node names the disk with the earlier event, so
      // the root, tree[1], is the next event overall.
      this.leaves = 1;
      while (this.leaves < total) this.leaves *= 2;
      this.eventTime = new Float64Array(this.leaves).fill(Infinity);
      this.eventKind = new Int32Array(total);
      this.eventHits = new Uint32Array(total);
      this.tree = new Int32Array(2 * this.leaves);
      for (let i = 0; i < this.leaves; i++) this.tree[this.leaves + i] = i;
      for (let k = this.leaves - 1; k >= 1; k--) this.tree[k] = this.tree[2 * k];
      for (let i = 0; i < total; i++) this.predict(i);
    }

    cellOf(i) {
      return (this.cz[i] * this.ny + this.cy[i]) * this.nx + this.cx[i];
    }

    link(i) {
      const c = this.cellOf(i);
      const first = this.head[c];
      this.prev[i] = -1;
      this.next[i] = first;
      if (first >= 0) this.prev[first] = i;
      this.head[c] = i;
    }

    unlink(i) {
      const before = this.prev[i];
      const after = this.next[i];
      if (before >= 0) this.next[before] = after;
      else this.head[this.cellOf(i)] = after;
      if (after >= 0) this.prev[after] = before;
    }

    // Bring disk i's stored position up to the current time.
    move(i) {
      const dt = this.time - this.updated[i];
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.z[i] += this.vz[i] * dt;
      this.updated[i] = this.time;
    }

    // Time until disks i and j touch, or Infinity. i's position must be current.
    timeToContact(i, j, reach) {
      const { x, y, z, vx, vy, vz } = this;
      const lag = this.time - this.updated[j];
      const dx = x[j] + vx[j] * lag - x[i];
      const dy = y[j] + vy[j] * lag - y[i];
      const dz = z[j] + vz[j] * lag - z[i];
      const dvx = vx[j] - vx[i];
      const dvy = vy[j] - vy[i];
      const dvz = vz[j] - vz[i];
      const b = dx * dvx + dy * dvy + dz * dvz;
      if (b >= 0) return Infinity; // moving apart
      // Solve |d + dv t| = reach, the sum of the radii, for the first contact.
      const a = dvx * dvx + dvy * dvy + dvz * dvz;
      const c = dx * dx + dy * dy + dz * dz - reach * reach;
      const disc = b * b - a * c;
      if (disc < 0) return Infinity; // will miss
      // c can be a hair below zero from rounding: collide at once.
      return c <= 0 ? 0 : c / (Math.sqrt(disc) - b);
    }

    // Find the earliest event for disk i, whose position must be current.
    predict(i) {
      const { x, y, z, vx, vy, vz, cx, cy, cz, nx, ny, nz, n } = this;
      const isHeavy = i === n;
      const radius = isHeavy ? this.heavy.radius : this.radius;
      let best = Infinity;
      let kind = WALL_X;

      // Leaving the cell, or hitting the wall when there is no further cell.
      const leave = (at, v, cell, cells, cellSize, size, wall, cross) => {
        if (v === 0) return;
        const edge = isHeavy || cell === (v > 0 ? cells - 1 : 0);
        const target = edge
          ? (v > 0 ? size - radius : radius)
          : (cell + (v > 0 ? 1 : 0)) * cellSize;
        const dt = Math.max(0, (target - at) / v);
        if (dt < best) {
          best = dt;
          kind = edge ? wall : cross;
        }
      };
      leave(x[i], vx[i], cx[i], nx, this.cellW, this.width, WALL_X, CELL_X);
      leave(y[i], vy[i], cy[i], ny, this.cellH, this.height, WALL_Y, CELL_Y);
      leave(z[i], vz[i], cz[i], nz, this.cellD, this.depth, WALL_Z, CELL_Z);

      const consider = (j, reach) => {
        const dt = this.timeToContact(i, j, reach);
        if (dt < best) {
          best = dt;
          kind = j;
        }
      };
      if (isHeavy) {
        for (let j = 0; j < n; j++) consider(j, radius + this.radius);
      } else {
        if (this.heavy) consider(n, radius + this.heavy.radius);
        const x1 = Math.min(nx - 1, cx[i] + 1);
        const y1 = Math.min(ny - 1, cy[i] + 1);
        const z1 = Math.min(nz - 1, cz[i] + 1);
        for (let gz = Math.max(0, cz[i] - 1); gz <= z1; gz++) {
          for (let gy = Math.max(0, cy[i] - 1); gy <= y1; gy++) {
            for (let gx = Math.max(0, cx[i] - 1); gx <= x1; gx++) {
              for (let j = this.head[(gz * ny + gy) * nx + gx]; j >= 0; j = this.next[j]) {
                if (j !== i) consider(j, 2 * radius);
              }
            }
          }
        }
      }

      this.eventTime[i] = this.time + best;
      this.eventKind[i] = kind;
      if (kind >= 0) this.eventHits[i] = this.hits[kind];

      const { tree, eventTime } = this;
      for (let k = (this.leaves + i) >> 1; k >= 1; k >>= 1) {
        const l = tree[2 * k];
        const r = tree[2 * k + 1];
        tree[k] = eventTime[r] < eventTime[l] ? r : l;
      }
    }

    // Exchange momentum along the line of centres. Between equal masses this swaps
    // the velocity components in that direction.
    collide(i, j) {
      const { x, y, z, vx, vy, vz } = this;
      const dx = x[j] - x[i];
      const dy = y[j] - y[i];
      const dz = z[j] - z[i];
      const k = ((vx[j] - vx[i]) * dx + (vy[j] - vy[i]) * dy + (vz[j] - vz[i]) * dz) /
        (dx * dx + dy * dy + dz * dz);
      const mi = this.mass(i);
      const mj = this.mass(j);
      const ki = 2 * mj / (mi + mj) * k;
      const kj = 2 * mi / (mi + mj) * k;
      vx[i] += ki * dx;
      vy[i] += ki * dy;
      vz[i] += ki * dz;
      vx[j] -= kj * dx;
      vy[j] -= kj * dy;
      vz[j] -= kj * dz;
      this.hits[i]++;
      this.hits[j]++;
      if (i === this.n || j === this.n) this.heavyCollisions++;
      else this.collisions++;
    }

    mass(i) {
      return i === this.n ? this.heavy.mass : 1;
    }

    processNext() {
      const i = this.tree[1];
      const kind = this.eventKind[i];
      this.time = this.eventTime[i];
      this.move(i);
      if (kind >= 0) {
        if (this.hits[kind] === this.eventHits[i]) {
          this.move(kind);
          this.collide(i, kind);
          this.predict(kind);
        }
      } else if (kind === WALL_X) {
        this.vx[i] = -this.vx[i];
        this.hits[i]++;
      } else if (kind === WALL_Y) {
        this.vy[i] = -this.vy[i];
        this.hits[i]++;
      } else if (kind === WALL_Z) {
        this.vz[i] = -this.vz[i];
        this.hits[i]++;
      } else {
        this.unlink(i);
        if (kind === CELL_X) this.cx[i] += this.vx[i] > 0 ? 1 : -1;
        else if (kind === CELL_Y) this.cy[i] += this.vy[i] > 0 ? 1 : -1;
        else this.cz[i] += this.vz[i] > 0 ? 1 : -1;
        this.link(i);
      }
      this.predict(i);
    }

    // Run to `end`, leaving every position current. shouldStop, if given, is
    // polled now and then and can cut the run short; returns the time reached.
    advanceTo(end, shouldStop) {
      let events = 0;
      let stopped = false;
      while (this.eventTime[this.tree[1]] <= end) {
        this.processNext();
        if (shouldStop && ++events % 256 === 0 && shouldStop()) {
          stopped = true;
          break;
        }
      }
      if (!stopped) this.time = Math.max(this.time, end);
      for (let i = 0; i < this.total; i++) this.move(i);
      return this.time;
    }

    squareSpeed(i) {
      return this.vx[i] ** 2 + this.vy[i] ** 2 + this.vz[i] ** 2;
    }

    // Speeds of the light disks.
    speeds() {
      return Float64Array.from({ length: this.n }, (_, i) => Math.sqrt(this.squareSpeed(i)));
    }

    // Total kinetic energy, heavy disk included. Conserved.
    energy() {
      let sum = 0;
      for (let i = 0; i < this.total; i++) {
        sum += this.mass(i) * this.squareSpeed(i) / 2;
      }
      return sum;
    }

    // Mean squared speed of the light disks. Conserved without a heavy disk.
    meanSquareSpeed() {
      let sum = 0;
      for (let i = 0; i < this.n; i++) sum += this.squareSpeed(i);
      return sum / this.n;
    }
  }

  const api = { Gas };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Physics = api;
})(globalThis);
