// YouTube lays a round play or pause button over the middle of the picture. Its disc only
// darkens what lies behind it, so that is undone; its white symbol hides things for good.
(function (root) {
  'use strict';
  const S = root.Snooker, TURNS = 48;
  const median = a => a.sort((p, q) => p - q)[a.length >> 1];

  // The button's middle and size in pixels and how much light its disc lets through, or null.
  // Its size on screen is fixed, so its share of the picture depends on the window, the page
  // zoom and the browser: it is always measured, never assumed.
  function findButton({ data, width, height }) {
    const light = (x, y) => { const k = 4 * (Math.floor(y) * width + Math.floor(x)); return data[k] + data[k + 1] + data[k + 2]; };
    // How much darker it gets, going in across a circle, and how evenly all the way round.
    const rim = (u, v, r) => {
      const ratios = [];
      for (let a = 0; a < TURNS; a++) {
        const c = Math.cos(a * 2 * Math.PI / TURNS), s = Math.sin(a * 2 * Math.PI / TURNS), out = light(u + c * (r + 2.5), v + s * (r + 2.5));
        if (out > 75) ratios.push(light(u + c * (r - 2.5), v + s * (r - 2.5)) / out);
      }
      if (ratios.length < TURNS / 2) return null;
      const through = median(ratios), agree = ratios.filter(q => Math.abs(q - through) < 0.07).length / ratios.length;
      return through > 0.4 && through < 0.94 && agree > 0.65 ? { u, v, r, through, value: agree * (1 - through) } : null;
    };
    const rims = [];
    const most = Math.min(0.1 * width, height / 2 - 8);
    for (let r = Math.max(7, 0.008 * width); r < most; r++) rims.push(rim(width / 2, height / 2, r));
    // Other things can be round too, so try the clearest few until one has a symbol inside.
    for (const b of rims.filter(Boolean).sort((p, q) => q.value - p.value).slice(0, 8)) { const found = symbolIn(b); if (found) return found; }
    return null;

    function symbolIn(best) {
      const { u, v, r } = best, attempt = (u, v, r) => { const b = rim(u, v, r); if (b && b.value > best.value) best = b; };
      for (let dv = -2; dv <= 2; dv++) for (let du = -2; du <= 2; du++) for (let dr = -1.5; dr <= 1.5; dr += 0.5) attempt(u + du, v + dv, r + dr);
      // The symbol is brighter than anything seen through the disc can be. While the button
      // fades in or out both are weaker.
      const { through } = best, limit = through < 0.78 ? 255 * through + 8 : 510 * (1 - through);
      const symbol = [];
      let disc = 0;
      for (let y = Math.floor(best.v - best.r); y <= best.v + best.r; y++) for (let x = Math.floor(best.u - best.r); x <= best.u + best.r; x++) {
        const d = Math.hypot(x + 0.5 - best.u, y + 0.5 - best.v), k = 4 * (y * width + x);
        if (d > best.r) continue;
        disc++;
        if (d < 0.65 * best.r && Math.min(data[k], data[k + 1], data[k + 2]) > limit) symbol.push([x, y]);
      }
      const part = symbol.length / disc;
      return part > 0.04 && part < 0.45 ? { ...best, symbol } : null;
    }
  }

  // The progress bar shown along with the button: a thin line across the picture, red up to a
  // round knob. In a small window it crosses the table, where it would pass for red balls.
  function findBar({ data, width, height }, { v, r }) {
    const gap = Math.max(3, Math.round(r * 0.22)), at = (x, y) => 4 * (y * width + x), step = Math.max(1, width >> 8);
    const red = k => data[k] > 190 && data[k + 1] < 60 && data[k + 2] > data[k + 1] + 12 && data[k + 2] < 110;
    const light = k => data[k] + data[k + 1] + data[k + 2];
    const from = Math.floor(width * 0.1), to = Math.floor(width * 0.9);
    let best = null;
    for (let y = Math.ceil(v + r); y < height - gap - 1; y++) {
      let n = 0, all = 0;
      for (let x = from; x < to; x += step) {
        const k = at(x, y), up = at(x, y - gap), down = at(x, y + gap);
        all++;
        if ((red(k) && !red(up) && !red(down)) || light(k) > Math.max(light(up), light(down)) + 24) n++;
      }
      if (n > 0.7 * all && (!best || n > best.n)) best = { y, n };
    }
    if (!best) return null;
    let knob = -1;
    for (let x = 0, miss = 0; x < width && miss < width * 0.05; x++) if (red(at(x, best.y))) { knob = x; miss = 0; } else if (knob >= 0) miss++;
    return { y: best.y, half: Math.max(2, Math.ceil(r * 0.12)), knob, size: Math.ceil(r * 0.36) };
  }

  // The picture with the button taken off as far as possible. `covered` marks the pixels
  // where nothing can be known. A picture without a button is returned as it is.
  function liftButton(img) {
    const b = findButton(img);
    if (!b) return img;
    const { width, height } = img, data = img.data.slice(), covered = new Uint8Array(width * height), at = (x, y) => 4 * (Math.floor(y) * width + Math.floor(x));
    // The rim is soft, so measure how dark it is at each distance from the middle.
    const from = b.r - 4, ring = d => Array.from({ length: TURNS }, (_, a) => [b.u + d * Math.cos(a * 2 * Math.PI / TURNS), b.v + d * Math.sin(a * 2 * Math.PI / TURNS)]);
    const outside = ring(b.r + 4.5).map(([x, y]) => img.data[at(x, y) + 1]), dark = [];
    for (let d = from; d <= b.r + 4; d += 0.5) dark.push(Math.min(1, median(ring(d).map(([x, y], a) => img.data[at(x, y) + 1] / Math.max(1, outside[a])))));
    const through = median(dark.slice(0, 4)), cloth = [0, 1, 2].map(c => median(ring(b.r + 4.5).map(([x, y]) => img.data[at(x, y) + c])));
    for (let y = Math.floor(b.v - b.r - 4); y <= b.v + b.r + 4; y++) for (let x = Math.floor(b.u - b.r - 4); x <= b.u + b.r + 4; x++) {
      const d = Math.hypot(x + 0.5 - b.u, y + 0.5 - b.v), k = at(x, y);
      const t = d <= from ? through : dark[Math.min(dark.length - 1, Math.round((d - from) * 2))];
      if (d <= b.r + 4) for (let c = 0; c < 3; c++) data[k + c] = Math.min(255, img.data[k + c] / t);
    }
    const soft = Math.max(1, Math.round(b.r * 0.06));     // the symbol's edges are soft too
    for (const [x, y] of b.symbol) for (let j = -soft; j <= soft; j++) for (let i = -soft; i <= soft; i++) covered[(y + j) * width + x + i] = 1;
    // Cloth is the least surprising thing to put there; detect() does not look at it.
    for (let y = Math.floor(b.v - b.r); y <= b.v + b.r; y++) for (let x = Math.floor(b.u - b.r); x <= b.u + b.r; x++) if (covered[y * width + x]) for (let c = 0; c < 3; c++) data[at(x, y) + c] = cloth[c];
    const bar = findBar(img, b);
    if (bar) for (let y = Math.max(0, bar.y - bar.size); y <= Math.min(height - 1, bar.y + bar.size); y++) for (let x = 0; x < width; x++) {
      if (Math.abs(y - bar.y) > bar.half && (bar.knob < 0 || Math.hypot(x - bar.knob + bar.size * 0.8, y - bar.y) > bar.size * 1.25)) continue;
      const above = at(x, bar.y - bar.size - 2);
      covered[y * width + x] = 1;
      for (let c = 0; c < 3; c++) data[at(x, y) + c] = img.data[above + c];
    }
    return { width, height, data, covered, bar, button: { u: b.u, v: b.v, r: b.r, through } };
  }

  Object.assign(S, { liftButton });
})(globalThis);
