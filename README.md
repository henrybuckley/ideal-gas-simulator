# Ideal gas simulator

**Open it at <https://henrybuckley.github.io/ideal-gas-simulator/>**

Interactive visualization of a fixed number of small elastic disks in a closed
two-dimensional box, or balls in a three-dimensional one. They start with an
orderly set of velocities, and their collisions alone turn it into the Maxwell–Boltzmann distribution.
Open `index.html` in a browser. There is nothing to install or build.

The space bar plays and pauses. Changing the space, start, number of disks, area
filled or heavy disk restarts the run. Hover over a chart to read values.

Set **Space** to 3D for balls in a box one unit deep. Drag the box to turn it, or
click it and use the arrow keys. Everything below applies to both; "disk" also
means ball.

## What to look at

- **Speed**: the histogram settles onto `f(v) = 2v exp(-v²)`, or in 3D
  `f(v) = √(54/π) v² exp(-3v²/2)`, where very slow balls are rarer. Bars use the same
  colours as the disks, so this is also the colour key.
- **Horizontal velocity**: settles onto a bell curve. The "same direction" start
  shows up best here.
- **Distance from Maxwell–Boltzmann**: the largest gap between the actual and
  predicted fraction of disks slower than any given speed (the
  Kolmogorov–Smirnov distance). A finite gas keeps fluctuating, so it levels off
  near the dashed line, about `0.73 / √N` (`0.71 / √N` in 3D), and not at zero.

Time on that chart is counted in collisions per disk. A few are enough when the
gas starts out alike everywhere. The "same direction" and "fast on the left"
starts take longer, because the whole gas also sloshes from side to side.

With "fast on the left" in a crowded box, the distance can fall to the dashed
line and then rise again. That is real: the hot side expands, squeezes and heats
the cold side, and bounces back. Each region is close to Maxwell–Boltzmann by
then, but at its own temperature, and evening those out takes thousands of
collisions per disk.

Speeds are in units of the root-mean-square speed, which never changes because
collisions and walls conserve energy. In the box, one unit of length is its
height, and ×1.00 playback runs one unit of simulated time per second.

## Brownian motion

**Heavy disk** adds one large disk, at rest in the centre, and draws its path as
the others knock it about. Turn playback up to see it wander; "Moved" is
its straight-line distance from the start, in box heights.

On average it ends up with the same energy as any other disk, so a disk of mass M
moves about √M times slower. Mass also sets how long it remembers its direction:
at 10× the path is jagged, at 1000× it drifts in long smooth curves.

The charts and collision counts cover the light disks only. Area filled does not
count the heavy disk, which takes up another 0.8% of the box, or 0.5% in 3D. In 3D,
balls passing in front of the heavy one are drawn see-through.

## Layout

- `src/physics.js`: the collision engine, independent of the page
- `src/stats.js`: the predicted distributions and the distance measure
- `src/scenarios.js`: starting configurations; add an entry to add a start
- `src/view3d.js`: drawing and turning the 3D box
- `src/app.js`: drawing and controls
- `test/`: run with `npm test` (needs Node)

## Method

The engine is event-driven. Disks move in straight lines between collisions, so
each collision time is solved for exactly and the simulation jumps from one to
the next. Nothing overlaps, no collision is missed, and energy is conserved to
rounding error. A flat gas is a three-dimensional one with no motion in depth, so
both use the same code. The tests compare it with a brute-force simulation, the
predicted distribution, and the collision rate from kinetic theory, in both 2D
and 3D.

The box can be filled to 40% in 2D and 30% in 3D. Disks start at random places, and
beyond that it becomes hard to find room for the last ones.
