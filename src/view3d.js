// Draws a three-dimensional gas as shaded balls in a box that can be turned.
(function (root) {
  'use strict';

  const FOG_STEPS = 8; // shades from near to far
  const LAYERS = 200; // depth sorting; thin layers are enough, and fast
  const STEEPEST = 1.4; // radians above or below level
  const VEIL = 0.15; // opacity of balls that would hide the heavy one

  class View {
    constructor(ramp, heavy, ground) {
      this.yaw = 0.5;
      this.pitch = 0.3;
      const shades = (hue, pixels) => Array.from({ length: FOG_STEPS }, (_, k) =>
        ball(hue, ground, 0.65 * (1 - k / (FOG_STEPS - 1)), pixels));
      this.sprites = ramp.map((hue) => shades(hue, 64));
      this.heavySprites = shades(heavy, 256);
    }

    turn(yaw, pitch) {
      this.yaw += yaw;
      this.pitch = Math.max(-STEEPEST, Math.min(STEEPEST, this.pitch + pitch));
    }

    // shadeOf(i) is ball i's place on the ramp. ink gives line colours. Returns
    // the function that places a point of the box on the screen, or null if there
    // is no room to draw.
    draw(ctx, w, h, gas, shadeOf, ink) {
      const { width, height, depth } = gas;
      const cy = Math.cos(this.yaw);
      const sy = Math.sin(this.yaw);
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      // The size on screen does not change as the box is turned from side to side.
      const across = Math.hypot(width, depth) / 2;
      const reach = Math.hypot(across, height / 2);
      const distance = 3 * reach;
      const tall = height / 2 * cp + across * Math.abs(sp);
      const closest = distance / (distance - across * cp - height / 2 * Math.abs(sp));
      const scale = Math.min((w / 2 - 12) / across, (h / 2 - 12) / tall) / closest;
      if (scale <= 0) return null;

      // Screen position, distance towards the viewer, and magnification.
      const project = (x, y, z) => {
        const bx = x - width / 2;
        const by = y - height / 2;
        const bz = z - depth / 2;
        const back = bz * cy - bx * sy;
        const near = by * sp + back * cp;
        const size = scale * distance / (distance - near);
        return {
          x: w / 2 + (bx * cy + bz * sy) * size,
          y: h / 2 - (by * cp - back * sp) * size,
          near,
          size,
        };
      };
      this.drawEdges(ctx, gas, project, distance, ink, false);

      const layers = Array.from({ length: LAYERS }, () => []);
      for (let i = 0; i < gas.total; i++) {
        const p = project(gas.x[i], gas.y[i], gas.z[i]);
        const isHeavy = i === gas.n;
        p.isHeavy = isHeavy;
        const at = Math.max(0, Math.min(0.999, (p.near / reach + 1) / 2));
        p.sprite = (isHeavy ? this.heavySprites : this.sprites[shadeOf(i)])[Math.floor(at * FOG_STEPS)];
        p.size *= 2 * (isHeavy ? gas.heavy.radius : gas.radius);
        layers[Math.floor(at * LAYERS)].push(p);
      }
      let heavy = null; // once drawn, whatever covers it is see-through
      for (const layer of layers) {
        for (const p of layer) {
          const covers = heavy &&
            Math.hypot(p.x - heavy.x, p.y - heavy.y) < (p.size + heavy.size) / 2;
          ctx.globalAlpha = covers ? VEIL : 1;
          ctx.drawImage(p.sprite, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          if (p.isHeavy) heavy = p;
        }
      }
      ctx.globalAlpha = 1;
      this.drawEdges(ctx, gas, project, distance, ink, true);
      return project;
    }

    // Edges of a face turned towards the viewer are in front of everything in
    // the box; the others are behind.
    drawEdges(ctx, { width, height, depth }, project, distance, ink, front) {
      const eye = [
        -Math.cos(this.pitch) * Math.sin(this.yaw) * distance + width / 2,
        Math.sin(this.pitch) * distance + height / 2,
        Math.cos(this.pitch) * Math.cos(this.yaw) * distance + depth / 2,
      ];
      const size = [width, height, depth];
      const seen = (axis, side) => (side ? eye[axis] > size[axis] : eye[axis] < 0);
      ctx.strokeStyle = front ? ink.muted : ink.axis;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let axis = 0; axis < 3; axis++) {
        const a = (axis + 1) % 3;
        const b = (axis + 2) % 3;
        for (const sa of [0, 1]) {
          for (const sb of [0, 1]) {
            if ((seen(a, sa) || seen(b, sb)) !== front) continue;
            const from = [0, 0, 0];
            from[a] = sa * size[a];
            from[b] = sb * size[b];
            const to = from.slice();
            to[axis] = size[axis];
            const p = project(...from);
            const q = project(...to);
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
          }
        }
      }
      ctx.stroke();
    }
  }

  // A ball lit from the upper left, faded towards the background by `fog`.
  function ball(hue, ground, fog, pixels) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = pixels;
    const ctx = canvas.getContext('2d');
    const c = pixels / 2;
    const light = ctx.createRadialGradient(0.7 * c, 0.6 * c, 0, c, c, c);
    light.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
    light.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    light.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    ctx.beginPath();
    ctx.arc(c, c, c - 1, 0, 2 * Math.PI);
    for (const [fill, alpha] of [[hue, 1], [light, 1], [ground, fog]]) {
      ctx.fillStyle = fill;
      ctx.globalAlpha = alpha;
      ctx.fill();
    }
    return canvas;
  }

  root.View3d = View;
})(globalThis);
