(function () {
  'use strict';

  const { Gas } = globalThis.Physics;
  const { scenarios, create, MAX_FILL } = globalThis.Scenarios;
  const Stats = globalThis.Stats;
  const View3d = globalThis.View3d;
  const $ = (id) => document.getElementById(id);

  const COMPUTE_MS = 10; // simulation budget per frame
  const MAX_HISTORY = 600; // points kept in the distance chart
  const MAX_PATH = 6000; // points kept in the heavy disk's path
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const INK = {
    text: color('--text'), muted: color('--muted'), line: color('--line'),
    axis: '#3a4357', disks: color('--disks'), theory: color('--theory'), heavy: color('--heavy'), panel: color('--panel'),
  };
  // One hue, dark to light, for slow to fast. Also colours the speed bars, so
  // that chart doubles as the key to the disks.
  const RAMP = [
    '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced',
    '#6aabf1', '#84b9f3', '#9dc8f7', '#b6d5f8', '#cce3fd',
  ];
  const RAMP_TOP = 2.3; // reaches the lightest step; keeps speed 1 off a step edge
  const shade = (speed) => Math.min(RAMP.length - 1, Math.floor(speed / RAMP_TOP * RAMP.length));

  // Bin widths are chosen so no starting speed sits on a bin edge.
  const speedHist = {
    canvas: $('speedChart'), min: 0, max: 3, bins: 25, ticks: [0, 1, 2, 3],
    density: (v) => law.speedDensity(v), values: () => speeds,
    axis: 'speed ÷ rms speed', name: 'Speed', fill: (mid) => RAMP[shade(mid)],
  };
  const vxHist = {
    canvas: $('vxChart'), min: -3, max: 3, bins: 25, ticks: [-3, -2, -1, 0, 1, 2, 3],
    density: (v) => law.componentDensity(v), values: () => gas.vx.subarray(0, gas.n),
    axis: 'velocity ÷ rms speed', name: 'Velocity', fill: () => INK.disks,
  };
  const histograms = [speedHist, vxHist];

  let gas, speeds, startEnergy, history, historyGap, lastAveraged;
  let law; // the predictions for two or three dimensions
  let noun; // what the page calls a particle: disk or ball
  const view = new View3d(RAMP, INK.heavy, color('--ground'));
  let grip = null; // where the pointer last was while turning the 3D box
  let path, pathGap; // where the heavy disk has been: { time, x, y, z }
  let distance = 0;
  let playing = false;
  let lastFrame = 0;
  let dirty = true;
  let hover = null; // { canvas, x, clientX, clientY }

  const perDisk = () => 2 * gas.collisions / gas.n;
  const rate = () => 10 ** Number($('rate').value);

  function load() {
    const dimensions = Number($('dimensions').value);
    law = Stats.laws[dimensions];
    noun = dimensions === 3 ? 'ball' : 'disk';
    gas = new Gas(create($('scenario').value, {
      dimensions,
      n: Number($('count').value),
      fill: Number($('fill').value) / 100,
      heavyMass: Number($('heavy').value),
    }));
    startEnergy = gas.energy();
    path = [];
    pathGap = 0;
    for (const el of document.querySelectorAll('.heavyOnly')) el.hidden = !gas.heavy;
    history = [];
    historyGap = 0.01;
    lastAveraged = 0;
    for (const h of histograms) h.shown = null;
    showNote();
    setPlaying(false);
    measure();
  }

  // What to watch for in this run, with "disk" read as "ball" in 3D.
  function showNote() {
    let text = scenarios[$('scenario').value].note || '';
    if (gas.heavy) {
      text += ' The heavy disk is knocked about by the others: turn playback speed up to see it wander, ' +
        'in a jagged path at 10× mass and in long smooth curves at 1000×.';
    }
    if (noun === 'ball') text = text.replace(/disk/g, 'ball');
    $('note').textContent = text.trim();
  }

  // Start again in two or three dimensions.
  function setDimensions() {
    const solid = $('dimensions').value === '3';
    for (const el of document.querySelectorAll('.only3d')) el.hidden = !solid;
    for (const el of document.querySelectorAll('[data-3d]')) {
      el.dataset.flat ??= el.textContent;
      el.textContent = solid ? el.dataset['3d'] : el.dataset.flat;
    }
    $('box').classList.toggle('turnable', solid);
    $('box').tabIndex = solid ? 0 : -1;
    $('box').setAttribute('aria-label', solid
      ? 'Animated view of balls bouncing in a closed box. Arrow keys turn it.'
      : 'Animated view of disks bouncing in a closed box');
    // The slider lowers its own value if it is now out of range.
    $('fill').max = 100 * MAX_FILL[$('dimensions').value];
    load();
  }

  function setPlaying(on) {
    playing = on;
    $('play').textContent = on ? 'Pause' : 'Play';
  }

  // Refresh everything derived from the current velocities.
  function measure() {
    speeds = gas.speeds();
    distance = Stats.distanceFromEquilibrium(speeds, gas.dimensions);

    // Averaging is exponential, with its memory measured in collisions per disk.
    const now = perDisk();
    const memory = Number($('smoothing').value);
    const weight = memory ? 1 - Math.exp(-(now - lastAveraged) / memory) : 1;
    lastAveraged = now;
    for (const h of histograms) {
      const fresh = Stats.histogram(h.values(), h.min, h.max, h.bins);
      h.outside = fresh.outside;
      h.shown = h.shown ? h.shown.map((c, k) => c + weight * (fresh.counts[k] - c)) : fresh.counts;
    }

    const last = history[history.length - 1];
    if (!last || now - last.at >= historyGap) history.push({ at: now, distance });
    if (history.length > MAX_HISTORY) {
      history = history.filter((_, k) => k % 2 === 0);
      historyGap = history[history.length - 1].at / history.length;
    }
    if (gas.heavy) recordPath();
    dirty = true;
  }

  function recordPath() {
    const last = path[path.length - 1];
    if (last && gas.time - last.time < pathGap) return;
    path.push({ time: gas.time, x: gas.x[gas.n], y: gas.y[gas.n], z: gas.z[gas.n] });
    if (path.length > MAX_PATH) {
      path = path.filter((_, k) => k % 2 === 0);
      pathGap = gas.time / path.length;
    }
  }

  // Size the canvas to its element and return a context in CSS pixels.
  function prepare(canvas) {
    const { clientWidth: w, clientHeight: h } = canvas;
    const ratio = devicePixelRatio || 1;
    const pw = Math.round(w * ratio);
    const ph = Math.round(h * ratio);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawBox() {
    const { ctx, w, h } = prepare($('box'));
    if (gas.dimensions === 3) {
      const project = view.draw(ctx, w, h, gas, (i) => shade(speeds[i]), INK);
      if (project && gas.heavy) drawPath(ctx, project);
      return;
    }
    const margin = 16;
    const scale = Math.min((w - 2 * margin) / gas.width, (h - 2 * margin) / gas.height);
    if (scale <= 0) return;
    const left = (w - gas.width * scale) / 2;
    const top = (h - gas.height * scale) / 2;
    ctx.strokeStyle = INK.muted;
    ctx.lineWidth = 2;
    ctx.strokeRect(left - 1, top - 1, gas.width * scale + 2, gas.height * scale + 2);

    const r = gas.radius * scale;
    const paths = RAMP.map(() => new Path2D());
    for (let i = 0; i < gas.n; i++) {
      const x = left + gas.x[i] * scale;
      const y = top + gas.y[i] * scale;
      const path = paths[shade(speeds[i])];
      path.moveTo(x + r, y);
      path.arc(x, y, r, 0, 2 * Math.PI);
    }
    paths.forEach((path, k) => {
      ctx.fillStyle = RAMP[k];
      ctx.fill(path);
    });
    if (!gas.heavy) return;
    const place = (x, y) => ({ x: left + x * scale, y: top + y * scale });
    const { x, y } = place(gas.x[gas.n], gas.y[gas.n]);
    ctx.fillStyle = INK.heavy;
    ctx.beginPath();
    ctx.arc(x, y, gas.heavy.radius * scale, 0, 2 * Math.PI);
    ctx.fill();
    drawPath(ctx, place);
  }

  // The heavy disk's path runs over everything, edged in dark so it shows on the
  // disk too. place(x, y, z) gives a point's position on the screen.
  function drawPath(ctx, place) {
    const { x, y } = place(gas.x[gas.n], gas.y[gas.n], gas.z[gas.n]);
    ctx.beginPath();
    for (const p of path) {
      const at = place(p.x, p.y, p.z);
      ctx.lineTo(at.x, at.y);
    }
    ctx.lineTo(x, y);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK.panel;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = INK.heavy;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = INK.text;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
  }

  // A round tick spacing that gives about four gridlines.
  function tickStep(max) {
    const raw = max / 4;
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].find((m) => m * power >= raw) * power;
  }

  // Gridlines, tick labels and axis title; returns data-to-pixel mappings.
  function drawFrame(ctx, w, h, { min, max, top, xTicks, yTicks, axis, format = String }) {
    const area = { left: 36, right: w - 10, top: 8, bottom: h - 34 };
    const px = (x) => area.left + (x - min) / (max - min) * (area.right - area.left);
    const py = (y) => area.bottom - y / top * (area.bottom - area.top);
    ctx.font = '11px system-ui, sans-serif';
    ctx.lineWidth = 1;
    ctx.fillStyle = INK.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const y of yTicks) {
      const at = Math.round(py(y)) + 0.5;
      ctx.strokeStyle = y === 0 ? INK.axis : INK.line;
      ctx.beginPath();
      ctx.moveTo(area.left, at);
      ctx.lineTo(area.right, at);
      ctx.stroke();
      ctx.fillText(format(y), area.left - 6, at);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const x of xTicks) ctx.fillText(String(x).replace('-', '−'), px(x), area.bottom + 14);
    ctx.fillText(axis, (area.left + area.right) / 2, h - 5);
    return { px, py, area };
  }

  const hoverOn = (canvas) => (hover && hover.canvas === canvas ? hover : null);

  function drawHistogram(chart) {
    const { ctx, w, h } = prepare(chart.canvas);
    const binWidth = (chart.max - chart.min) / chart.bins;
    const predicted = (x) => gas.n * binWidth * chart.density(x);
    let top = 0;
    for (let k = 0; k <= 60; k++) top = Math.max(top, predicted(chart.min + k / 60 * (chart.max - chart.min)));
    top = 1.1 * Math.max(1.15 * top, ...chart.shown);
    const step = Math.max(1, tickStep(top));
    const yTicks = [];
    for (let y = 0; y <= top; y += step) yTicks.push(y);
    const { px, py, area } = drawFrame(ctx, w, h, { ...chart, top, xTicks: chart.ticks, yTicks });

    const pointer = hoverOn(chart.canvas);
    const hovered = pointer ? Math.floor((pointer.x - area.left) / (area.right - area.left) * chart.bins) : -1;
    chart.shown.forEach((count, k) => {
      const from = chart.min + k * binWidth;
      const x0 = px(from) + 1;
      const x1 = px(from + binWidth) - 1;
      const height = area.bottom - py(count);
      if (height < 0.25) return;
      ctx.fillStyle = k === hovered ? INK.text : chart.fill(from + binWidth / 2);
      ctx.beginPath();
      const round = Math.min(3, height, (x1 - x0) / 2);
      ctx.roundRect(x0, area.bottom - height, x1 - x0, height, [round, round, 0, 0]);
      ctx.fill();
    });

    // A panel-coloured edge keeps the curve distinct where it crosses bars.
    ctx.beginPath();
    for (let k = 0; k <= 120; k++) {
      const x = chart.min + k / 120 * (chart.max - chart.min);
      ctx.lineTo(px(x), py(predicted(x)));
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK.panel;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = INK.theory;
    ctx.lineWidth = 2;
    ctx.stroke();

    if (chart.outside) {
      ctx.fillStyle = INK.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`${chart.outside} off the scale`, area.right, area.top + 10);
    }
    if (hovered >= 0 && hovered < chart.bins) {
      const from = chart.min + hovered * binWidth;
      const count = chart.shown[hovered];
      showTip(`${chart.name} ${from.toFixed(2)} to ${(from + binWidth).toFixed(2)}\n` +
        `${$('smoothing').value === '0' ? count : count.toFixed(1)} ${noun}s\n` +
        `${predicted(from + binWidth / 2).toFixed(1)} predicted`);
    }
  }

  function drawDistance() {
    const canvas = $('distanceChart');
    const { ctx, w, h } = prepare(canvas);
    const max = Math.max(5, perDisk());
    const step = tickStep(max);
    const xTicks = [];
    for (let x = 0; x <= max; x += step) xTicks.push(x);
    const { px, py, area } = drawFrame(ctx, w, h, {
      min: 0, max, top: 1, xTicks, yTicks: [0, 0.5, 1], axis: `collisions per ${noun}`,
    });

    const floor = law.expectedDistance(gas.n);
    ctx.strokeStyle = INK.muted;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(area.left, py(floor));
    ctx.lineTo(area.right, py(floor));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = INK.muted;
    ctx.textAlign = 'right';
    ctx.fillText(`dashed: typical in equilibrium, ${floor.toFixed(3)}`, area.right, area.top + 14);

    const points = [...history, { at: perDisk(), distance }];
    ctx.strokeStyle = INK.disks;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const p of points) ctx.lineTo(px(p.at), py(p.distance));
    ctx.stroke();
    const end = points[points.length - 1];
    dot(ctx, px(end.at), py(end.distance));

    const pointer = hoverOn(canvas);
    if (pointer && pointer.x >= area.left && pointer.x <= area.right) {
      const at = (pointer.x - area.left) / (area.right - area.left) * max;
      const near = points.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
      ctx.strokeStyle = INK.muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px(near.at), area.top);
      ctx.lineTo(px(near.at), area.bottom);
      ctx.stroke();
      dot(ctx, px(near.at), py(near.distance));
      showTip(`Distance ${near.distance.toFixed(3)}\n${near.at.toFixed(1)} collisions per ${noun}`);
    }
  }

  function dot(ctx, x, y) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 2 * Math.PI);
    ctx.fillStyle = INK.disks;
    ctx.fill();
    ctx.strokeStyle = INK.panel;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function showTip(text) {
    const tip = $('tip');
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = `${Math.max(8, hover.clientX - tip.offsetWidth - 14)}px`;
    tip.style.top = `${Math.max(8, hover.clientY - tip.offsetHeight - 10)}px`;
  }

  function draw() {
    $('tip').hidden = true;
    drawBox();
    histograms.forEach(drawHistogram);
    drawDistance();
    $('perDisk').textContent = perDisk().toFixed(1);
    $('collisions').textContent = gas.collisions.toLocaleString();
    $('distance').textContent = distance.toFixed(3);
    const error = Math.abs(gas.energy() / startEnergy - 1);
    $('energy').textContent = error ? error.toExponential(0) : '0';
    if (gas.heavy) {
      $('heavyHits').textContent = gas.heavyCollisions.toLocaleString();
      const { n, heavy } = gas;
      $('heavyMoved').textContent =
        Math.hypot(gas.x[n] - heavy.x, gas.y[n] - heavy.y, gas.z[n] - heavy.z).toFixed(3);
    }
    $('fillOut').textContent = `${$('fill').value}%`;
    $('rateOut').textContent = `×${rate().toFixed(2)}`;
  }

  function frame(now) {
    // Cap the step so returning to a hidden tab does not jump ahead.
    const elapsed = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (playing) {
      const deadline = performance.now() + COMPUTE_MS;
      gas.advanceTo(gas.time + elapsed * rate(), () => performance.now() > deadline);
      measure();
    }
    if (dirty) {
      dirty = false;
      draw();
    }
    requestAnimationFrame(frame);
  }

  for (const [key, { name }] of Object.entries(scenarios)) $('scenario').add(new Option(name, key));
  $('play').addEventListener('click', () => setPlaying(!playing));
  $('restart').addEventListener('click', load);
  for (const id of ['scenario', 'count', 'fill', 'heavy']) $(id).addEventListener('input', load);
  $('dimensions').addEventListener('input', setDimensions);
  $('rate').addEventListener('input', () => { dirty = true; });
  $('smoothing').addEventListener('input', () => {
    for (const h of histograms) h.shown = null;
    measure();
  });
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.target.closest('button, select')) return;
    e.preventDefault();
    setPlaying(!playing);
  });
  for (const id of ['speedChart', 'vxChart', 'distanceChart']) {
    $(id).addEventListener('pointermove', (e) => {
      hover = { canvas: $(id), x: e.offsetX, clientX: e.clientX, clientY: e.clientY };
      dirty = true;
    });
    $(id).addEventListener('pointerleave', () => {
      hover = null;
      dirty = true;
    });
  }
  addEventListener('resize', () => { dirty = true; });

  // Turning the three-dimensional box, by dragging or with the arrow keys.
  $('box').addEventListener('pointerdown', (e) => {
    if (gas.dimensions !== 3) return;
    grip = { x: e.clientX, y: e.clientY };
    $('box').setPointerCapture(e.pointerId);
  });
  $('box').addEventListener('pointermove', (e) => {
    if (!grip) return;
    view.turn((e.clientX - grip.x) * 0.008, (e.clientY - grip.y) * 0.008);
    grip = { x: e.clientX, y: e.clientY };
    dirty = true;
  });
  for (const type of ['pointerup', 'pointercancel']) $('box').addEventListener(type, () => { grip = null; });
  $('box').addEventListener('keydown', (e) => {
    const turn = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
    if (!turn || gas.dimensions !== 3) return;
    e.preventDefault();
    view.turn(...turn);
    dirty = true;
  });

  // A reload can restore the old choice, so read it and do not assume 2D.
  setDimensions();
  requestAnimationFrame(frame);
})();
