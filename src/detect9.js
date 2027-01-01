// Finds the table and the balls in American nine-ball, in place of what detect.js does for
// snooker. The cloth may be grey, so it is known by being one even area and not by its hue.
// There is one ball of each kind, all on plain cloth, so each ball found gets the number
// that suits its colours best.
(function (root) {
  'use strict';
  const S = root.Snooker;
  if (S.GAME !== '9ball') return;
  const { W, L, R, NOSE, BAULK } = S.TABLE, { lineChoices } = S;
  const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], COLOURS = ['white', ...NUMBERS];
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const ramp = (v, a, b) => clamp01((v - a) / (b - a));

  // --- The table --------------------------------------------------------------

  // What the edges of the cloth in a picture are, in mm on the table. The bed ends where the
  // shadow of the cushion begins, right below its nose. At the near end the cushion hides the
  // bed, and as its top has the same colour, the first edge to be seen is the one between
  // cushion and rail.
  const UNDER = 1, RAIL = 54, EDGES = {
    left: { from: [-UNDER, 0, 0], to: [-UNDER, L, 0] }, right: { from: [W + UNDER, 0, 0], to: [W + UNDER, L, 0] },
    far: { from: [0, L + UNDER, 0], to: [W, L + UNDER, 0] }, near: { from: [0, -RAIL, 42], to: [W, -RAIL, 42] },
    string: { from: [0, L - BAULK, 0], to: [W, L - BAULK, 0] }, string2: { from: [0, BAULK, 0], to: [W, BAULK, 0] },
  };
  // The nose of the cushion itself: its lit top ends there, above the shadow.
  const NOSES = {
    left: { from: [0, 0, NOSE], to: [0, L, NOSE] }, right: { from: [W, 0, NOSE], to: [W, L, NOSE] }, far: { from: [0, L, NOSE], to: [W, L, NOSE] },
  };

  const SMALL = 640;        // width at which the table is looked for
  function shrink(img) {
    const k = Math.max(1, img.width / SMALL), w = Math.floor(img.width / k), h = Math.floor(img.height / k), out = new Float32Array(w * h * 3), { data, width } = img;
    const n = Math.max(1, Math.round(k));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * k), y0 = Math.floor(y * k);
      let r = 0, g = 0, b = 0, c = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = 4 * ((y0 + j) * width + x0 + i); if (p < data.length) { r += data[p]; g += data[p + 1]; b += data[p + 2]; c++; } }
      const o = 3 * (y * w + x); out[o] = r / c; out[o + 1] = g / c; out[o + 2] = b / c;
    }
    return { px: out, w, h, k };
  }

  // Even areas, largest first: neighbours belong together when their colours hardly differ.
  // Up and down also across a gap of two, as the white line at the head end would cut the bed.
  function evenAreas({ px, w, h }, least, strict = 1) {
    const label = new Int32Array(w * h), queue = new Int32Array(w * h), areas = [];
    const alike = (a, b) => {
      a *= 3; b *= 3;
      const step = strict * (2 + 0.02 * px[a + 1]);
      return Math.abs(px[a] - px[b]) < step && Math.abs(px[a + 1] - px[b + 1]) < step && Math.abs(px[a + 2] - px[b + 2]) < step;
    };
    let id = 0;
    for (let i = 0; i < w * h; i++) {
      if (label[i]) continue;
      let end = 1; id++; queue[0] = i; label[i] = id;
      for (let n = 0; n < end; n++) {
        const p = queue[n], x = p % w;
        if (x > 0 && !label[p - 1] && alike(p, p - 1)) { label[p - 1] = id; queue[end++] = p - 1; }
        if (x < w - 1 && !label[p + 1] && alike(p, p + 1)) { label[p + 1] = id; queue[end++] = p + 1; }
        if (p >= w && !label[p - w] && alike(p, p - w)) { label[p - w] = id; queue[end++] = p - w; }
        if (p + w < w * h && !label[p + w] && alike(p, p + w)) { label[p + w] = id; queue[end++] = p + w; }
        const up = p - 3 * w, down = p + 3 * w;
        if (up >= 0 && !label[up] && alike(p, up)) { label[up] = id; queue[end++] = up; }
        if (down < w * h && !label[down] && alike(p, down)) { label[down] = id; queue[end++] = down; }
      }
      if (end > least * w * h) areas.push({ id, n: end });
    }
    return { label, areas: areas.sort((a, b) => b.n - a.n).slice(0, 5) };
  }

  // The four cushion-nose corners, for a camera behind one end of the table.
  function findTable(img, least = 0.05) {
    const small = shrink(img), { w, h } = small;
    let best = null;
    // Rails may run into the cloth. Then the edges do not fit together well: once more, more strictly.
    for (const strict of [1, 0.6, 0.4]) {
      const { label, areas } = evenAreas(small, least * 0.6, strict);
      let top = null;
      for (const a of areas) { const t = outline(small, label, a.id); if (t && (!top || t.score > top.score)) top = t; }
      const cam = top && polish(img, top.cam);
      // The head string where it should be is the best sign that all of it is right.
      const off = cam ? (cam.error || 0) * 1280 / img.width : 0, score = cam ? top.score + (cam.used.includes('string') ? 2 : 0) - 3 * Math.max(0, off - 1) : 0;
      if (cam && (!best || score > best.score)) best = { score, cam, strict };
      if (best && best.score > 7 && off < 1.1) break;
    }
    if (!best || best.score < 4.5) return null;
    const cam = best.cam;
    findTable.last = { strict: best.strict, score: best.score, error: cam.error, used: cam.used.join(), noses: (cam.noses || []).join() };
    return [[0, L], [W, L], [W, 0], [0, 0]].map(([x, y]) => cam.project(x, y, NOSE));
  }

  // The corners for a camera high above the table, which then lies on its side. Of the two ways
  // round it can be, this takes the far end to be on the right. Null when there is no such view.
  function findTop(img) {
    const small = shrink(img), { px, w, h, k } = small, mid = [[], [], []];
    for (let y = Math.floor(h * 0.25); y < h * 0.75; y += 4) for (let x = Math.floor(w * 0.25); x < w * 0.75; x += 4) for (let c = 0; c < 3; c++) mid[c].push(px[3 * (y * w + x) + c]);
    const [r, g, b] = mid.map(a => a.sort((p, q) => p - q)[a.length >> 1]), all = r + g + b;
    if (all < 90) return null;
    // All of the cloth, on the cushions too: its colour, in light or in shade.
    const cloth = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) { const p = px[3 * i], q = px[3 * i + 1], s = px[3 * i + 2], sum = p + q + s || 1; cloth[i] = sum > 0.45 * all && sum < 1.4 * all && 2 * Math.hypot(p / sum - r / all, q / sum - g / all, s / sum - b / all) < 0.1 ? 1 : 0; }
    const queue = new Int32Array(w * h); let end = 0;
    for (let y = Math.floor(h * 0.4); y < h * 0.6; y += 3) for (let x = Math.floor(w * 0.4); x < w * 0.6; x += 3) if (cloth[y * w + x] === 1) { cloth[y * w + x] = 2; queue[end++] = y * w + x; }
    // The dark line under the noses, a few pixels wide, does not end it.
    for (let n = 0; n < end; n++) { const i = queue[n], x = i % w; for (const d of [1, 4, 7, 10]) for (const j of [x >= d ? i - d : -1, x < w - d ? i + d : -1, i - d * w, i + d * w]) if (j >= 0 && j < w * h && cloth[j] === 1) { cloth[j] = 2; queue[end++] = j; } }
    if (end < 0.12 * w * h) return null;
    const left = [], right = [], top = [], bottom = [];
    for (let y = 0; y < h; y++) { let a = 0, z = w - 1; while (a < w && cloth[y * w + a] !== 2) a++; while (z > a && cloth[y * w + z] !== 2) z--; if (z - a > 0.3 * w) { left.push([y, a]); right.push([y, z + 1]); } }
    for (let x = 0; x < w; x++) { let a = 0, z = h - 1; while (a < h && cloth[a * w + x] !== 2) a++; while (z > a && cloth[z * w + x] !== 2) z--; if (z - a > 0.2 * h) { top.push([x, a]); bottom.push([x, z + 1]); } }
    if (left.length < 0.25 * h || top.length < 0.3 * w) return null;
    const meet = (side, over) => { const y = (over.m * side.c + over.c) / (1 - over.m * side.m); return [(side.m * y + side.c) * k, y * k]; };
    const lines = [left, right, top, bottom].map(p => lineChoices(p, 1.3, 4).filter(l => Math.abs(l.m) < 0.05).map(l => ({ ...l, share: p.filter(([a, q]) => Math.abs(q - l.m * a - l.c) < 1.3).length / p.length })));
    // What ends there is the cloth, or the rails too where these are as grey as the cloth.
    const tries = [];
    for (const l of lines[0]) for (const r2 of lines[1]) for (const t of lines[2]) for (const u of lines[3]) {
      const q = [meet(r2, t), meet(r2, u), meet(l, u), meet(l, t)], ratio = (q[0][0] - q[3][0] + q[1][0] - q[2][0]) / (q[1][1] - q[0][1] + q[2][1] - q[3][1]);
      for (const out of [RAIL, 130, 150, 170, 190]) { const off = Math.abs(ratio / ((L + 2 * out) / (W + 2 * out)) - 1); if (off < (out > RAIL ? 0.03 : 0.07)) tries.push({ q, out, score: l.share + r2.share + t.share + u.share - 12 * off - (out > RAIL ? 0.3 : 0) }); }
    }
    tries.sort((a, z) => z.score - a.score);
    let best = null;
    for (const { q: ends, out, score: first } of [...tries.filter(t => t.out === RAIL).slice(0, 6), ...tries.filter(t => t.out > RAIL).slice(0, 8)]) {
      if (best && out > RAIL && best.out === RAIL && best.holes > 0.7) break;
      const rough = S.calibrate(ends, img.width, img.height, { shift: [[-out, out], [out, out], [out, -out], [-out, -out]] }); if (!rough || rough.error > 0.006 * img.width) continue;
      const q = noses(img, rough), cam = q && S.isTopView(q) && S.calibrate(q, img.width, img.height); if (!cam || cam.error > 0.004 * img.width) continue;
      const holes = pockets(small, cam.project), score = first + 2 * holes - 400 * cam.error / img.width;
      if (holes > 0.45 && (!best || score > best.score)) best = { q, out, score, holes, error: cam.error };
    }
    findTop.last = best || { tries: tries.length, left: left.length, top: top.length };
    return best && best.q;
  }

  // From above all four noses show: outwards the picture turns from the shadow on the bed to
  // the lit top of the cushion there.
  function noses(img, cam) {
    const { data, width, height } = img, sides = { left: [[0, 0], [0, L], [-1, 0]], right: [[W, 0], [W, L], [1, 0]], near: [[0, 0], [W, 0], [0, -1]], far: [[0, L], [W, L], [0, 1]] }, line = {};
    const light = (u, v) => { const x = Math.min(width - 2, Math.max(0, u - 0.5)), y = Math.min(height - 2, Math.max(0, v - 0.5)), a = Math.floor(x), b = Math.floor(y), p = x - a, q = y - b, i = 4 * (b * width + a), j = i + 4 * width, s = n => data[n] + data[n + 1] + data[n + 2]; return (s(i) * (1 - p) + s(i + 4) * p) * (1 - q) + (s(j) * (1 - p) + s(j + 4) * p) * q; };
    for (const [name, [from, to, [dx, dy]]] of Object.entries(sides)) {
      const pts = [], flat = name === 'left' || name === 'right', STEP = 2, N = 17;
      for (let i = 6; i <= 74; i++) {
        const f = i / 80; if (flat && Math.abs(f - 0.5) < 0.06) continue;
        const x = from[0] + (to[0] - from[0]) * f, y = from[1] + (to[1] - from[1]) * f, now = [];
        for (let d = -N; d <= N; d++) now.push(light(...cam.project(x + dx * d * STEP, y + dy * d * STEP, NOSE)));
        let top = 0, at = 0; for (let j = 2; j < now.length - 2; j++) { const s = now[j + 1] + now[j + 2] - now[j - 1] - now[j - 2]; if (s > top) { top = s; at = j; } }
        if (top < 0.1 * now[at] + 12) continue;
        const s = j => now[j + 1] + now[j + 2] - now[j - 1] - now[j - 2], p = at > 2 ? s(at - 1) : 0, q = at < now.length - 3 ? s(at + 1) : 0, bend = p - 2 * top + q, d = (at + (bend < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (p - q) / bend)) : 0) - N) * STEP;
        const [u, v] = cam.project(x + dx * d, y + dy * d, NOSE); pts.push(flat ? [u, v] : [v, u]);
      }
      const l = pts.length > 20 && S.robustLine(pts.sort((a, b) => a[0] - b[0]), width / 1280);
      if (!l || l.support * pts.length < 16) return null;
      // A wide lens bends the long ones a little. Then the line runs through the middle of it all.
      let m = l.m, c = l.c;
      for (let go = 0; go < 2; go++) {
        const use = pts.filter(([a, b]) => Math.abs(b - m * a - c) < width / 200), n = use.length, a = use.reduce((s, p) => s + p[0], 0) / n, b = use.reduce((s, p) => s + p[1], 0) / n;
        m = use.reduce((s, p) => s + (p[0] - a) * (p[1] - b), 0) / use.reduce((s, p) => s + (p[0] - a) ** 2, 0); c = b - m * a;
      }
      line[name] = { m, c };
    }
    // Left and right of the table are the lower and upper edges in the picture.
    const meet = (end, side) => { const v = (side.m * end.c + side.c) / (1 - side.m * end.m); return [end.m * v + end.c, v]; };
    return [meet(line.far, line.left), meet(line.far, line.right), meet(line.near, line.right), meet(line.near, line.left)];
  }

  function outline(small, label, id) {
    const { px, w, h, k } = small, left = [], right = [], top = [], bottom = [];
    for (let y = 0; y < h; y++) {
      let a = -1, b = -1;
      for (let x = 0; x < w; x++) if (label[y * w + x] === id) { if (a < 0) a = x; b = x; }
      if (a >= 0 && b - a > w * 0.1) { left.push([y, a]); right.push([y, b + 1]); }
    }
    for (let x = 0; x < w; x++) {
      let a = -1, b = -1;
      for (let y = 0; y < h; y++) if (label[y * w + x] === id) { if (a < 0) a = y; b = y; }
      if (a >= 0) { top.push([x, a]); bottom.push([x, b + 1]); }
    }
    if (left.length < 0.12 * h || top.length < 0.12 * w) return null;
    const meet = (side, end) => { const y = (end.m * side.c + end.c) / (1 - end.m * side.m); return [side.m * y + side.c, y]; };
    const [ls, rs, ts, bs] = [left, right, top, bottom].map(p => lineChoices(p, 1.5, 4)), tries = [];
    // From behind the table the sides mirror each other. One that is mostly hidden behind a
    // player can be placed with the slope of the other and the little of it that shows.
    const mirrored = (pts, m) => {
      const at = new Map(), out = [];
      for (const [a, b] of pts) { const c = Math.round(b - m * a); at.set(c, (at.get(c) || 0) + 1); }
      const hits = c => (at.get(c - 1) || 0) + (at.get(c) || 0) + (at.get(c + 1) || 0);
      for (const c of [...at.keys()].sort((p, q) => hits(q) - hits(p))) {
        if (hits(c) < pts.length * 0.08 || out.length > 1) break;
        if (out.every(o => Math.abs(o.c - c) > 3)) out.push({ m, c });
      }
      return out;
    };
    // Pale rails run into the cloth, and then the outline is that of the whole table. So also
    // take the first breaks met on the way out from the middle: the shadows under the cushions.
    const inL = [], inR = [], inB = [], first = (x, y, dx, dy) => { let n = 0; while (x >= 0 && y >= 0 && x < w && y < h && label[y * w + x] === id) { x += dx; y += dy; n++; } return n > 2 ? [x, y] : null; };
    left.forEach(([y, a], i) => { const m = (a + right[i][1]) >> 1, p = first(m, y, -1, 0), q = first(m, y, 1, 0); if (p) inL.push([y, p[0] + 1]); if (q) inR.push([y, q[0]]); });
    top.forEach(([x, a], i) => { const q = first(x, Math.round(a + 0.6 * (bottom[i][1] - a)), 0, 1); if (q) inB.push([x, q[1]]); });
    for (const [list, pts] of [[ls, inL], [rs, inR], [bs, inB]]) if (pts.length > 20) for (const l of lineChoices(pts, 1.5, 3)) if (list.every(o => Math.abs(o.c - l.c) + 100 * Math.abs(o.m - l.m) > 1.5)) list.push(l);
    // A pale near rail may hide the edge altogether. It is then a little above what was found.
    for (const b of bs.slice()) for (const up of [3, 6, 9, 12, 15, 18]) if (bs.every(o => Math.abs(o.c - b.c + up) > 2)) bs.push({ m: b.m, c: b.c - up, guess: true });
    const more = [rs.slice(0, 6).flatMap(q => mirrored(inL, -q.m).slice(0, 1)), ls.slice(0, 6).flatMap(q => mirrored(inR, -q.m).slice(0, 1))];
    ls.push(...more[0]); rs.push(...more[1]);
    const inside = (u, v) => { const x = Math.floor(u), y = Math.floor(v); return x >= 0 && y >= 0 && x < w && y < h ? label[y * w + x] === id : null; };
    // How much of an edge has the cloth on one side only.
    const support = (p, q, mid) => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      let nx = -(q[1] - p[1]) / len, ny = (q[0] - p[0]) / len, sum = 0, n = 0;
      if ((mid[0] - p[0]) * nx + (mid[1] - p[1]) * ny < 0) { nx = -nx; ny = -ny; }
      for (let i = 3; i <= 47; i++) {
        const f = i / 50, u = p[0] + (q[0] - p[0]) * f, v = p[1] + (q[1] - p[1]) * f, a = inside(u + 2.5 * nx, v + 2.5 * ny), b = inside(u - 2 * nx, v - 2 * ny);
        n++; 
        const cut = b && [-1, 0, 1].some(d => inside(u + d * nx, v + d * ny) === false);
        sum += a === null ? -0.5 : cut ? (a ? 0.9 : 0) : b ? -1.5 : a ? 1 : 0;
      }
      return sum / n;
    };
    for (const l of ls) for (const r of rs) for (const t of ts) for (const b of bs) {
      const q = [meet(l, t), meet(r, t), meet(r, b), meet(l, b)];
      if (!q.every(p => Number.isFinite(p[0] + p[1])) || q[1][0] - q[0][0] < w * 0.1 || q[2][0] - q[3][0] < w * 0.12 || q[3][1] - q[0][1] < h * 0.1) continue;
      if (Math.abs(t.m) > 0.08 || Math.abs(b.m) > 0.08 || q[2][0] - q[3][0] < 1.08 * (q[1][0] - q[0][0])) continue;
      const mid = [0, 1].map(c => (q[0][c] + q[1][c] + q[2][c] + q[3][c]) / 4);
      tries.push({ q, lines: { l, r, t, b }, score: q.reduce((a, p, i) => a + (i === 2 && b.guess ? 0.2 : support(p, q[(i + 1) % 4], mid)), 0) - 15 * Math.max(0, Math.abs(l.m + r.m) - 0.05) });
    }
    tries.sort((a, b) => b.score - a.score);
    // Without the camera yet: where the pockets would be if everything were at one height.
    tries.splice(2500);
    for (const t of tries) {
      const H = S.homography([[0, L], [W, L], [W, 0], [0, 0]], t.q);
      const flat = (x, y) => S.applyH(H, x, y).map(v => v * k);
      t.score += H ? pockets(small, flat) + 3 * edged(small, flat) : -9;
    }
    tries.sort((a, b) => b.score - a.score);
    let best = null;
    for (const t of tries.slice(0, 16)) {
      const rough = S.calibrate(t.q.map(p => p.map(v => v * k)), w * k, h * k); if (!rough) continue;
      const seen = (e, l, flat) => ({ ...EDGES[e], m: l.m, c: l.c * k, flat });
      const cam = S.fitLines(rough, [seen('left', t.lines.l, false), seen('right', t.lines.r, false), seen('far', t.lines.t, true), { ...seen('near', t.lines.b, true), weight: t.lines.b.guess ? 0.3 : 1 }]);
      if (!cam || cam.error > 0.005 * w * k) continue;
      const holes = pockets(small, cam.project);
      if (holes < 0.4) continue;
      t.score += -200 * cam.error / (w * k) + holes + 5 * edged(small, cam.project);
      if (!best || t.score > best.score) best = { score: t.score, cam };
    }
    return best;
  }

  // How far the pockets are where they should be: dark holes, with cloth in front and pale
  // cushion next to them, which a dark floor does not have. Up to 1.
  function pockets({ px, w, h, k }, project) {
    const luma = (x, y, z) => {
      const [u, v] = project(x, y, z), a = Math.floor(u / k), b = Math.floor(v / k);
      if (a < 0 || b < 0 || a >= w || b >= h) return null;
      const o = 3 * (b * w + a); return px[o] + px[o + 1] + px[o + 2];
    };
    const seen = [[0.5, 0.5], [0.3, 0.4], [0.7, 0.4], [0.3, 0.6], [0.7, 0.6]].map(([x, y]) => luma(x * W, y * L, 0) || 0).sort((a, b) => a - b), cloth = seen[2];
    if (cloth < 60) return 0;
    let sum = 0, n = 0;
    for (const [x, y, dx, dy] of [[0, L / 2, 1, 0], [W, L / 2, -1, 0], [0, L, 0.7, -0.7], [W, L, -0.7, -0.7], [0, 0, 0.7, 0.7], [W, 0, -0.7, 0.7]]) {
      const hole = [30, 45, 60, 75].flatMap(d => [luma(x - dx * d, y - dy * d, 0), luma(x - dx * d, y - dy * d, NOSE)]).filter(v => v !== null);
      // The near cushion hides the cloth right behind it.
      const front = (y ? [75, 105, 135, 165, 195, 225] : [190, 220, 250, 280]).map(d => luma(x + dx * d, y + dy * d, 0)).filter(v => v !== null);
      if (!hole.length || !front.length) continue;
      // The same distance out, further along the side.
      const beside = (y === L / 2 ? [-260, -200, 200, 260] : y ? [-300, -240] : [240, 300]).map(d => luma(x - Math.sign(dx) * 28, y + d, NOSE)).filter(v => v !== null).sort((a, b) => a - b);
      const dark = Math.min(...hole);
      n++; sum += (dark < 0.42 * cloth && (!beside.length || dark < 0.6 * beside[beside.length >> 1]) ? 1 : -0.3) - (front.filter(v => v < 0.4 * cloth).length > 1 ? 1 : 0);
    }
    return n > 3 ? sum / n : 0;
  }

  // How far there is cloth just inside the cushions and rail, not cloth, beyond them. Up to 1,
  // less for each edge that is elsewhere.
  function edged({ px, w, h, k }, project) {
    const at = (x, y, z) => { const [u, v] = project(x, y, z), a = Math.floor(u / k), b = Math.floor(v / k); return a < 0 || b < 0 || a >= w || b >= h ? -1 : 3 * (b * w + a); };
    const some = []; for (let i = 1; i < 8; i++) for (let j = 1; j < 10; j++) { const o = at(W * i / 8, L * j / 10, 0); if (o >= 0) some.push(o); }
    if (some.length < 30) return -1;
    const [r, g, b] = [0, 1, 2].map(c => { const a = some.map(o => px[o + c]).sort((p, q) => p - q); return a[a.length >> 1]; }), near = 0.045 * (r + g + b) + 3;
    const alike = o => Math.abs(px[o] - r) + Math.abs(px[o + 1] - g) + Math.abs(px[o + 2] - b) < near;
    let sum = 0;
    for (const [f, inner, outer] of [[(t, d) => [d, t * L], [30, 60, 90], [100, 130]], [(t, d) => [W - d, t * L], [30, 60, 90], [100, 130]], [(t, d) => [t * W, d], [110, 140, 170], [85, 115]]]) {
      let a = 0, n = 0, c = 0, m = 0;
      for (let i = 2; i < 29; i++) {
        const t = i / 30; if (Math.abs(t - 0.5) < 0.05) continue;
        for (const d of inner) { const o = at(...f(t, d), 0); if (o >= 0) { n++; a += alike(o); } }
        for (const d of outer) { const o = at(...f(t, -d), 40); if (o >= 0) { m++; c += alike(o); } }
      }
      sum += (n ? a / n : 0) - (m ? c / m : 0.5);
      // Further out than any rail there is no more cloth, or this is a line somewhere on it.
      let more = 0, some2 = 0;
      for (let i = 2; i < 29; i++) for (const d of [190, 230, 270, 310]) { const o = at(...f(i / 30, -d), 0); if (o >= 0) { some2++; more += alike(o); } }
      if (some2 > 20 && more > 0.35 * some2) return -1;
    }
    return sum / 3;
  }

  // How well a picture shows the table where the camera says it is, 0..1.
  function tableFit(img, cam) {
    const small = shrink(img);
    return clamp01(0.5 * pockets(small, cam.project) + 0.5 * edged(small, cam.project));
  }

  // Where the bed, the cushions and the head string really are in the full picture.
  function polish(img, cam) {
    const { data, width, height } = img, far = Math.max(4, Math.round(width / 180)), S2 = 2;
    const read = (u, v, o) => {
      const x = Math.min(width - 2, Math.max(0, u - 0.5)), y = Math.min(height - 2, Math.max(0, v - 0.5)), a = Math.floor(x), b = Math.floor(y), p = x - a, q = y - b, i = 4 * (b * width + a), j = i + 4 * width;
      for (let c = 0; c < 3; c++) o[c] = (data[i + c] * (1 - p) + data[i + 4 + c] * p) * (1 - q) + (data[j + c] * (1 - p) + data[j + 4 + c] * p) * q;
    };
    let fit = cam;
    for (let round = 0; round < 2; round++) {
      const lines = [], used = [];
      for (const name of ['left', 'right', 'far', 'near', 'string', 'string2']) {
        const e = EDGES[name], flat = name !== 'left' && name !== 'right', thin = name.startsWith('string'), pts = [];
        // Across the edge from the bed outwards, half a pixel at a time.
        const out = { left: [-1, 0], right: [1, 0], far: [0, -1], near: [0, 1] }[name] || [0, 1], N = far * S2, now = new Float64Array(3 * (2 * N + 1)), o = [0, 0, 0];
        for (let i = 2; i <= 78; i++) {
          const f = i / 80; if (!flat && Math.abs(f - 0.5) < 0.04) continue;
          const [u, v] = fit.project(...e.from.map((a, c) => a + (e.to[c] - a) * f));
          if (u < far + 2 || v < far + 2 || u > width - far - 2 || v > height - far - 2) continue;
          for (let d = -N; d <= N; d++) { read(u + out[0] * d / S2, v + out[1] * d / S2, o); for (let c = 0; c < 3; c++) now[3 * (d + N) + c] = o[c]; }
          const sum = d => now[3 * (d + N)] + now[3 * (d + N) + 1] + now[3 * (d + N) + 2];
          let best = 0, at = 0;
          if (thin) {
            for (let d = -N + 6; d <= N - 6; d++) { const s = sum(d) + (sum(d - 1) + sum(d + 1)) / 2 - sum(d - 6) - sum(d + 6); if (s > best) { best = s; at = d; } }
            if (best < 16) continue;
          } else {
            // The first clear step away from the colour of the bed, going outwards.
            const bed = [0, 1, 2].map(c => (now[c] + now[3 + c] + now[6 + c]) / 3), off = d => Math.hypot(...[0, 1, 2].map(c => now[3 * (d + N) + c] - bed[c]));
            let d = -N + 3; while (d <= N && off(d) < 16) d++;
            if (d > N) continue;
            // Half way up that step.
            let top = off(d), e2 = d; while (e2 < N && off(e2 + 1) > top + 0.5) top = off(++e2);
            let k = d; while (k > -N && off(k) > top / 2) k--; while (k < N && off(k + 1) < top / 2) k++;
            const a = off(k), b = off(k + 1); at = k + (b > a ? clamp01((top / 2 - a) / (b - a)) : 0.5);
          }
          const pu = u + out[0] * at / S2, pv = v + out[1] * at / S2;
          pts.push(flat ? [pu, pv] : [pv, pu]);
        }
        const l = pts.length > 14 && S.robustLine(pts, width / 1280 * (round ? 0.8 : 1.3));
        if (!l || l.support * pts.length < (thin ? 34 : 18)) continue;
        if (thin && used.includes('string')) continue;
        used.push(name); lines.push({ from: e.from, to: e.to, m: l.m, c: l.c, flat, weight: thin ? 1.5 : 1 });
      }
      if (!used.includes('left') || !used.includes('right') || lines.length < 4) { if (round) break; fit.used = fit.used || ['rough']; return fit; }
      const next = S.fitLines(fit, lines);
      if (!next || next.error > width * 0.0014) { fit.used = fit.used || ['rough']; break; }
      next.used = used; fit = next; fit.lines = lines;
    }
    if (!fit.lines) return fit;
    // Then by the noses, wherever these stand out from the shadow under them.
    for (let round = 0; round < 2; round++) {
      const sure = [], lines = fit.lines.map((old, i) => {
        const name = fit.used[i], e = NOSES[name]; if (!e) return old;
        const flat = name === 'far', out = { left: [-1, 0], right: [1, 0], far: [0, -1] }[name], N = far * S2, now = new Float64Array(2 * N + 1), o = [0, 0, 0], pts = [];
        for (let i = 3; i <= 77; i++) {
          const f = i / 80; if (!flat && Math.abs(f - 0.5) < 0.05) continue;
          const [u, v] = fit.project(...e.from.map((a, c) => a + (e.to[c] - a) * f));
          if (u < far + 2 || v < far + 2 || u > width - far - 2 || v > height - far - 2) continue;
          for (let d = -N; d <= N; d++) { read(u + out[0] * d / S2, v + out[1] * d / S2, o); now[d + N] = o[0] + o[1] + o[2]; }
          // The steepest way up from dark to light, going outwards, and half way up it.
          let best = 0, k = 0; for (let j = 2; j < 2 * N - 1; j++) { const s = now[j + 2] - now[j - 2]; if (s > best) { best = s; k = j; } }
          let a = k, b = k; while (a > 0 && now[a - 1] < now[a] - 1) a--; while (b < 2 * N && now[b + 1] > now[b] + 1) b++;
          if (now[b] - now[a] < 0.12 * now[b] + 8) continue;
          const half = (now[a] + now[b]) / 2; let j = a; while (now[j + 1] < half) j++;
          const at = j + (half - now[j]) / (now[j + 1] - now[j]) - N;
          const pu = u + out[0] * at / S2, pv = v + out[1] * at / S2; pts.push(flat ? [pu, pv] : [pv, pu]);
        }
        const l = pts.length > 24 && S.robustLine(pts, width / 1280 * 0.8);
        if (!l || l.support * pts.length < 24) return old;
        sure.push(name); return { from: e.from, to: e.to, m: l.m, c: l.c, flat, weight: 1.5 };
      });
      if (!sure.length) break;
      const next = S.fitLines(fit, lines);
      if (!next || next.error > width * 0.0014) break;
      next.used = fit.used; next.noses = sure; next.lines = fit.lines; fit = next;
    }
    return fit;
  }

  // --- The balls --------------------------------------------------------------

  // The even colour of the cloth, and how it changes over the table: six weights a channel.
  function fitCloth(img, cam) {
    const { data, width, height } = img, pts = [];
    for (let j = 0; j < 50; j++) for (let i = 0; i < 28; i++) {
      const x = W * (i + 0.5) / 28, y = L * (j + 0.5) / 50, [u, v] = cam.project(x, y, 0), a = Math.floor(u), b = Math.floor(v);
      if (a < 0 || b < 0 || a >= width || b >= height) continue;
      const k = 4 * (b * width + a); pts.push([x / W - 0.5, y / L - 0.5, data[k], data[k + 1], data[k + 2]]);
    }
    if (pts.length < 150) return null;
    const mid = c => { const a = pts.map(p => p[c]).sort((p, q) => p - q); return a[a.length >> 1]; }, base = [mid(2), mid(3), mid(4)];
    let use = pts.filter(p => Math.hypot(p[2] - base[0], p[3] - base[1], p[4] - base[2]) < 0.22 * Math.max(...base) + 8), coef = null;
    if (use.length < 0.35 * pts.length) return null;
    const terms = ([x, y]) => [1, x, y, x * x, x * y, y * y];
    for (let round = 0; round < 4; round++) {
      const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), B = [0, 1, 2].map(() => new Array(6).fill(0));
      for (const p of use) { const t = terms(p); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) A[i][j] += t[i] * t[j]; for (let c = 0; c < 3; c++) B[c][i] += t[i] * p[2 + c]; } }
      coef = B.map(b => S.solve(A, b));
      if (coef.some(c => !c)) return null;
      const off = p => { const t = terms(p); return Math.hypot(...coef.map((q, c) => q.reduce((a, v, i) => a + v * t[i], 0) - p[2 + c])); };
      const all = pts.map(p => [off(p), p]).filter(q => q[0] < 40), order = all.map(q => q[0]).sort((a, b) => a - b), cut = Math.max(6, 3 * order[order.length >> 1]);
      use = all.filter(q => q[0] < cut).map(q => q[1]);
      if (use.length < 100) return null;
    }
    return { base, coef };
  }

  // A player shows its title and controls over shade that gets darker towards the top and bottom
  // of the picture, much faster than light on a table does. So how bright the cloth is next to
  // what was worked out, for every row of the picture.
  function shade({ data, width }, { cam, x0, y0, w, h, zone, bx, by }, { coef: [r, g, b] }) {
    const most = cam.top ? 1 : 0.5 - 65 / L;      // from the end the far cushion has a shadow of its own
    const rows = new Float64Array(h).fill(NaN), step = Math.max(1, Math.round(w / 110)), down = Math.max(1, Math.round(h / 220)), is = (c, p, q) => c[0] + c[1] * p + c[2] * q + c[3] * p * p + c[4] * p * q + c[5] * q * q;
    for (let y = 0; y < h; y += down) {
      const all = []; let n = 0;
      for (let x = (y / down * 7) % step; x < w; x += step) {
        const i = y * w + x; if (zone[i] !== 1 || Math.abs(by[i]) > most) continue;
        const k = 4 * ((y + y0) * width + x + x0), a = is(r, bx[i], by[i]), c = is(g, bx[i], by[i]), d = is(b, bx[i], by[i]), sum = data[k] + data[k + 1] + data[k + 2], one = Math.max(1, a + c + d); n++;
        const p = data[k] / sum - a / one, q = data[k + 1] / sum - c / one, t = data[k + 2] / sum - d / one;
        if (sum > 0 && p * p + q * q + t * t < 0.0036) all.push(sum / one);
      }
      if (all.length > 9 && all.length > 0.5 * n) rows[y] = all.sort((a, b) => a - b)[all.length >> 1];
    }
    // Rows without enough cloth are like the nearest one that has it.
    const out = new Float64Array(h).fill(1), good = []; for (let y = 0; y < h; y++) if (rows[y] === rows[y]) good.push(y);
    if (good.length < 0.3 * h / down) return out;
    const even = good.map((_, j) => Math.min(1.15, Math.max(0.25, [-2, -1, 0, 1, 2].map(k => rows[good[Math.min(good.length - 1, Math.max(0, j + k))]]).sort((a, b) => a - b)[2])));
    for (let y = 0, j = 0; y < h; y++) {
      while (j < good.length - 1 && good[j + 1] <= y) j++;
      const next = Math.min(good.length - 1, j + 1), f = next > j ? clamp01((y - good[j]) / (good[next] - good[j])) : 0;
      out[y] = even[j] + f * (even[next] - even[j]);
    }
    return out;
  }

  // Tournament cloth is a cool grey. What it looks like in this picture tells how the camera
  // shifts colours: some make everything warmer. Other cloth says nothing about that.
  const GREY = [154, 173, 187];
  function balance([r, g, b]) {
    if (Math.max(r, g, b) - Math.min(r, g, b) > 0.32 * Math.max(r, g, b)) return [1, 1, 1];
    const k = (r + g + b) / (GREY[0] + GREY[1] + GREY[2]);
    return [GREY[0] * k / r, GREY[1] * k / g, GREY[2] * k / b];
  }

  // How well a pixel fits each ball, 0..1, by hue, saturation and brightness (1: like the
  // cloth). Measured on 20 matches from 2023 to 2026: the 2 may be light or dark
  // blue, and the 9 has a black or a white body.
  const near = (h, a, b, soft) => ramp(h, a - soft, a) * ramp(h, b + soft, b);
  const LIKE = {
    white: (h, s, v) => ramp(s, 0.34, 0.24) * ramp(v, 0.78, 0.98),
    one: (h, s, v) => Math.max(near(h, 40, 62, 3) * ramp(v, 0.56, 0.72), near(h, 34, 62, 3) * ramp(v, 1, 1.1)) * ramp(s, 0.4, 0.55),
    two: (h, s, v) => near(h, 181, 229, 3) * Math.max(ramp(s, 0.26, 0.36) * ramp(v, 0.6, 0.75), ramp(s, 0.42, 0.55) * ramp(v, 0.3, 0.42)),
    // The 3 or the 4. The top of a red ball may be as pale as a pink one, and a pink one as
    // strong as a red one in another broadcast, so which it is, is told from the whole ball.
    rosy: (h, s, v) => Math.max(near(h, -16, 9.5, 2.5) * ramp(s, 0.5, 0.58) * ramp(v, 0.42, 0.55), near(h, -24, 9.5, 2.5) * ramp(s, 0.22, 0.3) * ramp(v, 0.6, 0.76)),
    five: (h, s, v) => near(h, 233, 320, 4) * ramp(s, 0.18, 0.28) * near(v, 0.3, 0.95, 0.1),
    six: (h, s, v) => near(h, 100, 178, 3) * ramp(s, 0.34, 0.45) * ramp(v, 0.25, 0.36),
    // In the dark a 7 is as red as a 3, but no 3 is that dark.
    seven: (h, s, v) => Math.max(near(h, 12.5, 38, 2.5) * near(v, 0.36, 1, 0.1), near(h, 3, 38, 3) * near(v, 0.28, 0.6, 0.06)) * ramp(s, 0.32, 0.44),
    eight: (h, s, v) => ramp(v, 0.4, 0.3),
  };
  // On light blue cloth. The 2 is a deeper and darker blue than the cloth, but never as dark as
  // the 8, and all balls take on some of the blue, most of all the white and the dull 7.
  const ON_BLUE = {
    ...LIKE,
    white: (h, s, v) => (h < 25 || h > 280 ? ramp(s, 0.3, 0.2) : ramp(s, 0.56, 0.46)) * ramp(v, 0.7, 0.82),
    two: (h, s, v) => near(h, 204, 240, 4) * ramp(s, 0.7, 0.8) * near(v, 0.42, 0.68, 0.06),
    rosy: (h, s, v) => Math.max(LIKE.rosy(h, s, v), near(h, -44, -20, 5) * ramp(s, 0.22, 0.3) * ramp(v, 0.6, 0.76)) * ramp(h, 9, 6),
    five: (h, s, v) => Math.max(near(h, 218, 296, 6) * ramp(s, 0.18, 0.28) * ramp(s, 0.76, 0.66) * near(v, 0.5, 0.95, 0.07), near(h, 226, 300, 5) * ramp(s, 0.22, 0.32) * ramp(s, 0.8, 0.7) * near(v, 0.3, 0.95, 0.05)),
    seven: (h, s, v) => Math.max(LIKE.seven(h, s, v), near(h, 9, 30, 3) * ramp(s, 0.5, 0.6) * ramp(v, 0.65, 0.75), Math.max(near(h, -40, 20, 5), near(h, 300, 330, 10)) * near(s, 0.2, 0.62, 0.08) * near(v, 0.34, 0.56, 0.05)),
    // The cloth is mirrored in the lower half of the 6, which turns teal there.
    six: (h, s, v) => Math.max(LIKE.six(h, s, v), near(h, 130, 191, 4) * ramp(s, 0.6, 0.72) * near(v, 0.22, 0.68, 0.06)),
    eight: (h, s, v) => ramp(v, 0.4, 0.34) * (h > 130 && h < 188 && v > 0.2 ? ramp(s, 0.75, 0.6) : 1),
  };
  // Lit from above and seen from there, balls are brighter than from the end of the table.
  const FROM_TOP = {
    ...ON_BLUE,
    one: (h, s, v) => near(h, 43, 62, 3) * ramp(v, 0.56, 0.72) * ramp(s, 0.4, 0.55),
    two: (h, s, v) => Math.max(ON_BLUE.two(h, s, v), near(h, 202, 240, 2) * ramp(s, 0.8, 0.88) * near(v, 0.42, 0.79, 0.05)),
    seven: (h, s, v) => Math.max(ON_BLUE.seven(h, s, v), near(h, 12.5, 36, 2.5) * ramp(s, 0.32, 0.44) * ramp(v, 0.6, 0.7)),
  };
  const GOLD = (h, s, v) => near(h, 30, 62, 5) * ramp(s, 0.3, 0.42) * ramp(v, 0.45, 0.6);     // the stripe
  // The 10 is white with a dark blue stripe. Its white ends are seen in shade more than the cue ball is.
  const NAVY = (h, s, v) => near(h, 195, 225, 5) * ramp(s, 0.3, 0.42) * near(v, 0.27, 0.74, 0.07);
  const PALE = (h, s, v) => Math.max((h < 25 || h > 280 ? ramp(s, 0.24, 0.14) : ramp(s, 0.46, 0.36)) * ramp(v, 0.7, 0.82), near(h, 38, 150, 8) * ramp(s, 0.42, 0.34) * ramp(v, 0.42, 0.52));
  const KINDS = ['white', 'one', 'two', 'rosy', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], CLASSES = KINDS.slice(0, 8), N = CLASSES.length, GREY_TESTS = CLASSES.map(c => LIKE[c]), BLUE_TESTS = CLASSES.map(c => ON_BLUE[c]), TOP_TESTS = CLASSES.map(c => FROM_TOP[c]), FIVE = CLASSES.indexOf('five'), TWO = CLASSES.indexOf('two');

  // Points of a ball's disc, and of the ring just around it. The ring leaves out the
  // underside, where every ball has its shadow.
  const DISC = [], RING = [];
  for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (Math.hypot(a, b) <= 4.1) DISC.push([a * 0.22, b * 0.22]);
  for (let i = 0; i < 30; i++) { const a = Math.PI * (0.92 + 1.16 * i / 29 + (i % 2 ? 0.0 : 0)); RING.push([1.24 * Math.cos(a), 1.24 * Math.sin(a)]); }

  // Seen from above the shadow may be on any side, so all of the circle is looked at, and the
  // part that counts is the one with the most cloth beside it.
  const TURNS = 48, CIRCLE = [], ARC = 27; for (let i = 0; i < TURNS; i++) { const a = 2 * Math.PI * i / TURNS; CIRCLE.push([Math.cos(a), Math.sin(a)]); }
  const turn = new Float64Array(TURNS), count = new Float64Array(TURNS);
  function bestArc() {
    let sum = 0, n = 0, top = -1, at = 0;
    for (let i = 0; i < ARC; i++) { sum += turn[i]; n += count[i]; }
    for (let i = 0; i < TURNS; i++) { const s = n ? sum / n * Math.min(1, n / (0.6 * ARC)) : 0; if (s > top + 1e-9) { top = s; at = i; } const j = (i + ARC) % TURNS; sum += turn[j] - turn[i]; n += count[j] - count[i]; }
    return at;
  }

  // Two balls of these may be there: the 3 and the pink 4, the 7 and the orange 5.
  const PAIR = 0.12, SIDE = 0.65, OWN = 0.12;
  const TWICE = name => name === 'rosy' || name === 'seven' ? 2 : 1;
  const NONE = new Float64Array(N);
  const FRONT = []; for (let i = 0; i < 12; i++) { const a = Math.PI * (0.12 + 0.76 * i / 11); FRONT.push([1.9 * Math.cos(a), 1.9 * Math.sin(a)]); }

  // The outer edge, but not underneath, where every ball is in shade.
  const RIM = DISC.map(([a, b]) => Math.hypot(a, b) > 0.7 && b < 0.5);

  const CORE = DISC.map(([a, b]) => Math.hypot(a, b) < 0.6), CORES = CORE.filter(Boolean).length;
  // The outer part all around.
  const OUTER = DISC.map(([a, b]) => Math.hypot(a, b) > 0.66), OUTERS = OUTER.filter(Boolean).length;

  // What only depends on the camera: which pixels show the bed, and where balls can be.
  let kept = null;
  function viewOf(cam, width, height) {
    if (kept && kept.cam === cam && kept.width === width && kept.height === height) return kept;
    const at = [[0, 0], [W, 0], [0, L], [W, L]].flatMap(([x, y]) => [cam.project(x, y, 0), cam.project(x, y, 2 * R)]);
    const pad = 2 * cam.ballRadius(W / 2, 0), us = at.map(p => p[0]), vs = at.map(p => p[1]);
    const x0 = Math.max(0, Math.floor(Math.min(...us) - pad)), y0 = Math.max(0, Math.floor(Math.min(...vs) - pad)), x1 = Math.min(width, Math.ceil(Math.max(...us) + pad)), y1 = Math.min(height, Math.ceil(Math.max(...vs) + pad));
    const w = x1 - x0, h = y1 - y0;
    if (w < 60 || h < 40) return null;
    // zone: 0 outside, 1 on the bed, 2 a cushion or pocket, against which a ball may show.
    const zone = new Uint8Array(w * h), bx = new Float32Array(w * h), by = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, [p, q] = cam.unproject(x + x0 + 0.5, y + y0 + 0.5, 0), [, n] = cam.unproject(x + x0 + 0.5, y + y0 + 0.5, NOSE);
      bx[i] = Math.min(0.55, Math.max(-0.55, p / W - 0.5)); by[i] = Math.min(0.55, Math.max(-0.55, q / L - 0.5));
      if (n < 0) continue;                                           // behind the near cushion
      const mouth = Math.abs(q - L / 2) < 70 ? 12 : 0, corner = Math.min(p, W - p) + Math.min(q, L - q) < 95;
      if (p > mouth && p < W - mouth && q > 0 && q < L && !corner) zone[i] = 1;
      else if (p > -70 && p < W + 70 && q < L + 230) zone[i] = 2;
    }
    const spots = [], every = cam.top ? Math.max(3, Math.round(0.42 * cam.ballRadius(W / 2, L / 2))) : 3;
    for (let v = 0; v < h; v += every) for (let u = 0; u < w; u += every) {
      const [x, y] = cam.unproject(u + x0, v + y0, R);
      if (x < R - 14 || x > W - R + 14 || y < R - 18 || y > L - R + 18) continue;
      spots.push({ u, v, x, y, r: cam.ballRadius(x, y) });
    }
    return kept = { cam, width, height, x0, y0, w, h, zone, bx, by, spots, maps: CLASSES.map(() => new Float32Array(w * h)), sums: CLASSES.map(() => new Float32Array((w + 1) * (h + 1))), plain: new Uint8Array(w * h), glare: new Uint8Array(w * h), deep: new Uint8Array(w * h), gold: new Float32Array(w * h), navy: new Float32Array(w * h), pale: new Float32Array(w * h), skip: new Uint8Array(w * h) };
  }

  // Is a player over the table? Anything that is not cloth, comes in over a cushion and is too
  // large or too thick for a few balls. A cue by itself is too thin. Gives how large the largest
  // is, in balls, and whether a place lies on a hand or arm.
  const BODY = 11, HAND = 2.5;
  function reaching({ w, h, zone, bx, by, plain, skip, navy }, r) {
    const c = Math.max(2, Math.round(r / 3)), gw = Math.floor(w / c), gh = Math.floor(h / c), IN = 22;
    const cell = new Uint8Array(gw * gh);      // 0 off the bed, 1 cloth, 2 something else
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const m = (y * c + (c >> 1)) * w + x * c + (c >> 1);
      if (zone[m] !== 1 || Math.abs(bx[m]) > 0.5 - IN / W || Math.abs(by[m]) > 0.5 - IN / L) continue;
      let n = 0, other = 0;
      const side = Math.abs(bx[m]) > 0.5 - 90 / W;      // where a blue cushion in shade may show
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) { const k = (y * c + j) * w + x * c + i; if (!skip[k]) { n++; other += !plain[k] && !(side && navy[k] > 0.5); } }
      cell[y * gw + x] = n && other > 0.6 * n ? 2 : 1;
    }
    // How deep inside such an area each cell is. Off the bed it may go on.
    const deep = new Float32Array(gw * gh), at = (x, y) => x < 0 || y < 0 || x >= gw || y >= gh ? 99 : deep[y * gw + x];
    for (let i = 0; i < deep.length; i++) deep[i] = cell[i] === 1 ? 0 : 99;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x; if (deep[i]) deep[i] = Math.min(deep[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4); }
    for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) { const i = y * gw + x; if (deep[i]) deep[i] = Math.min(deep[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4); }
    const queue = [], hands = new Uint8Array(cell.length);
    let most = 0, thickest = 0;
    for (let s = 0; s < cell.length; s++) {
      if (cell[s] !== 2) continue;
      let edge = 0, thick = 0; queue.length = 0; queue.push(s); cell[s] = 3;
      for (let q = 0; q < queue.length; q++) {
        const i = queue[q], x = i % gw; thick = Math.max(thick, deep[i]);
        for (const j of [x ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw]) {
          if (j < 0 || j >= cell.length || !cell[j]) edge++;
          else if (cell[j] === 2) { cell[j] = 3; queue.push(j); }
        }
      }
      const size = queue.length * c * c / (Math.PI * r * r);
      if (edge <= 2) continue;
      if (size > most) { most = size; thickest = thick * c / r; }
      if (size > HAND && thick * c / r > 1.25) for (const i of queue) hands[i] = 1;
    }
    const onHand = (u, v, rad) => {
      let n = 0, on = 0;
      for (const [a, b] of DISC) { const x = Math.floor((u + a * rad) / c), y = Math.floor((v + b * rad) / c); if (x < 0 || y < 0 || x >= gw || y >= gh) continue; n++; on += hands[y * gw + x]; }
      return on > 0.6 * n;
    };
    return { size: most, thick: thickest, onHand };
  }

  function detect(img, cam, memory = {}) {
    const rosy = memory.rosy || (memory.rosy = {});
    const { data, width, height, covered } = img, view = viewOf(cam, width, height);
    if (!view) return { balls: [], error: 'The table is too small in this image.' };
    const cloth = fitCloth(img, cam);
    if (!cloth) return { balls: [], error: 'Could not find even cloth inside the corners.' };
    const { x0, y0, w, h, zone, bx, by, maps, plain, glare, skip, gold, navy, pale, deep } = view, wb = balance(cloth.base), bright = cloth.base[0] + cloth.base[1] + cloth.base[2] > 530 ? 1.08 : 1.13, [cr, cg, cb] = cloth.coef;
    const [tr, tg, tb] = cloth.base, blue = tb > tr * 1.8 && tb > 1.08 * tg && tg > 1.25 * tr, TESTS = blue ? cam.top ? TOP_TESTS : BLUE_TESTS : GREY_TESTS;
    for (const m of [...maps, plain, glare, gold, navy, pale, deep]) m.fill(0);
    // The hue of blue cloth. What it mirrors in a ball has the same one, a blue ball or stripe does not.
    const own = 60 * (tr - tg) / Math.max(1, tb - Math.min(tr, tg)) + 240;
    const veil = shade(img, view, cloth);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, k = 4 * ((y + y0) * width + x + x0);
      skip[i] = zone[i] ? 0 : 1;
      if (!zone[i]) continue;
      if (covered && covered[k >> 2]) { skip[i] = 1; continue; }
      const p = bx[i], q = by[i], pp = p * p, pq = p * q, qq = q * q, dim = veil[y];
      const a = dim * (cr[0] + cr[1] * p + cr[2] * q + cr[3] * pp + cr[4] * pq + cr[5] * qq), b = dim * (cg[0] + cg[1] * p + cg[2] * q + cg[3] * pp + cg[4] * pq + cg[5] * qq), c = dim * (cb[0] + cb[1] * p + cb[2] * q + cb[3] * pp + cb[4] * pq + cb[5] * qq);
      const r0 = data[k], g0 = data[k + 1], b0 = data[k + 2], sum = r0 + g0 + b0 || 1, all = Math.max(1, a + b + c);
      const dr = r0 / sum - a / all, dg = g0 / sum - b / all, db = b0 / sum - c / all, diff = 2 * Math.sqrt(dr * dr + dg * dg + db * db), light = sum / all;
      if (diff < 0.07 && light > 0.42 && light < bright) { plain[i] = 1; continue; }
      if (zone[i] === 2 && light < 0.6 && diff < 0.2) { skip[i] = 1; continue; }     // the dark side of a cushion, or a pocket
      const r = r0 * wb[0], g = g0 * wb[1], bl = b0 * wb[2], max = Math.max(r, g, bl), v = max / Math.max(a * wb[0], b * wb[1], c * wb[2]);
      const span = max - Math.min(r, g, bl), s = max ? span / max : 0;
      const h1 = !span ? 0 : max === r ? (60 * (g - bl) / span + 360) % 360 : max === g ? 60 * (bl - r) / span + 120 : 60 * (r - g) / span + 240, h2 = h1 > 325 ? h1 - 360 : h1, hue = h2;
      if (blue && zone[i] === 2 && v < 0.8 && s > 0.6 && hue > 194 && hue < 240) { skip[i] = navy[i] = 1; continue; }     // a blue cushion in shade looks like the 2
      gold[i] = blue ? Math.max(GOLD(hue, s, v) * ramp(s, 0.46, 0.56), near(hue, 26, 62, 3) * ramp(s, 0.5, 0.6) * ramp(v, 0.65, 0.8)) : GOLD(hue, s, v);
      navy[i] = cam.top && !blue && hue > 225 ? near(hue, 225, 232, 3) * NAVY(224, s, v) : NAVY(hue, s, v); pale[i] = PALE(hue, s, v);
      if (blue && hue > own + 4 && hue < 235 && s > 0.6 && v < 1) deep[i] = 1;
      // In a bright picture from above the blue of the 2 and the 10 is about as light as the cloth.
      const vivid = blue && cam.top ? near(hue, own + 9, 236, 2) * ramp(s, 0.7, 0.8) * near(v, 0.7, 0.96, 0.05) : 0;
      if (vivid > navy[i]) navy[i] = vivid;
      if (s < 0.3 && v > 1.12) glare[i] = 1;
      for (let c2 = 0; c2 < N; c2++) { const q = TESTS[c2](c2 === FIVE && hue < 0 ? hue + 360 : hue, s, v); if (q) maps[c2][i] = q; }
      if (vivid > maps[TWO][i]) maps[TWO][i] = vivid;
    }

    const over = reaching(view, cam.ballRadius(W / 2, L / 2));
    if (memory.hold && over.size > BODY) return { balls: [], hue: cloth.base, blocked: true, over };

    // Sums over boxes, to pass quickly over places without anything of a colour.
    const sums = maps.map((m, c) => { const s = view.sums[c]; for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += m[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row; } } return s; });
    const box = (s, u, v, r) => { const a = Math.max(0, Math.floor(u - r)), b = Math.min(w, Math.ceil(u + r)), c = Math.max(0, Math.floor(v - r)), d = Math.min(h, Math.ceil(v + r)); return s[d * (w + 1) + b] - s[c * (w + 1) + b] - s[d * (w + 1) + a] + s[c * (w + 1) + a]; };
    const I = name => CLASSES.indexOf(name === 'three' || name === 'four' ? 'rosy' : name), ONE = I('one'), EIGHT = I('eight'), WHITE = I('white');

    // Seen from above no ball is in front of a cushion.
    const farEdge = cam.top ? -1e6 : cam.project(W / 2, L, 0)[1] - y0;
    // Shares of the disc and of the ring around it that look like each class.
    function shares(u, v, r, whole) {
      const inside = new Float64Array(N), around = new Float64Array(N);
      const far = v < farEdge + 0.8 * r;     // against the far cushion
      let n = 0, m = 0, beyond = 0, bed = 0, cloth1 = 0, cloth2 = 0, shiny = 0, golden = 0, dark = 0, ends = 0, edge = 0, on = null, rim = 0, rims = 0, core = 0, blues = 0, tips = 0, t = -1;
      for (const [a, b] of DISC) {
        const x = Math.floor(u + a * r), y = Math.floor(v + b * r), i = y * w + x; t++;
        if (x < 0 || y < 0 || x >= w || y >= h || skip[i] === 1 || (skip[i] && !whole)) continue;
        if (RIM[t]) { rims++; rim += maps[EIGHT][i]; }
        if (CORE[t]) core += maps[EIGHT][i];
        n++; bed += zone[i] === 1; blues += deep[i]; if (OUTER[t]) tips += pale[i]; cloth1 += plain[i]; shiny += glare[i]; golden += gold[i]; dark += navy[i]; ends += pale[i]; for (let c = 0; c < N; c++) inside[c] += maps[c][i];
      }
      let ring = RING;
      if (cam.top) {
        for (let i = 0; i < TURNS; i++) { const x = Math.floor(u + CIRCLE[i][0] * 1.24 * r), y = Math.floor(v + CIRCLE[i][1] * 1.24 * r), j = y * w + x, on = x >= 0 && y >= 0 && x < w && y < h && !skip[j]; count[i] = on ? 1 : 0; turn[i] = on ? plain[j] : 0; }
        const from = bestArc(); ring = []; for (let i = 0; i < ARC; i++) { const [a, b] = CIRCLE[(from + i) % TURNS]; ring.push([1.24 * a, 1.24 * b]); }
      }
      for (const [a, b] of ring) {
        const x = Math.floor(u + a * r), y = Math.floor(v + b * r), i = y * w + x;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (skip[i] !== 2) beyond += navy[i];
        if (skip[i]) continue;
        if (zone[i] === 2 && !plain[i] && !maps.some(z => z[i] > 0.3)) continue;   // a cushion
        // A sharpened picture has a pale edge around every ball, right here: then look just past it.
        if (blue && !plain[i] && !maps.some((z, c) => c !== WHITE && z[i] > 0.5)) {
          const j = Math.floor(v + b * 1.2 * r) * w + Math.floor(u + a * 1.2 * r);
          if (plain[j] && !skip[j]) { m++; cloth2++; continue; }
        }
        if (far && zone[i] === 2) { if (!on) on = new Float64Array(N); for (let c = 0; c < N; c++) on[c] += maps[c][i]; edge++; continue; }
        m++; cloth2 += plain[i]; for (let c = 0; c < N; c++) around[c] += maps[c][i];
      }
      // There the ring lies on the cushion, which may be in shade or tinted by the ball. What
      // tells a ball from an arm is the cloth in front, beyond its shadow.
      if (far) for (const [a, b] of FRONT) {
        const x = Math.floor(u + a * r), y = Math.floor(v + b * r), i = y * w + x;
        if (x < 0 || y < 0 || x >= w || y >= h || skip[i]) continue;
        m++; cloth2 += plain[i];
      }
      for (let c = 0; c < N; c++) { inside[c] /= n || 1; around[c] /= m || 1; if (edge > 4) around[c] = Math.max(around[c], on[c] / edge); }
      return { inside, around, seen: n / DISC.length, bed: bed / DISC.length, open: m ? cloth2 / m : 1, wide: cloth2 / (far ? Math.max(m, 10) : RING.length), plain: n ? cloth1 / n : 1, shiny: n ? shiny / n : 0, gold: n ? golden / n : 0, navy: n ? dark / n : 0, pale: n ? ends / n : 0, beyond: beyond / RING.length, rim: rims ? rim / rims : 0, core: core / CORES, deep: n ? blues / n : 0, tips: tips / OUTERS };
    }
    // How well a disc is one certain ball, 0..1.
    function suits(q, name) {
      const { inside: a, around: b } = q;
      if (name === 'nine') {
        const body = Math.max(a[EIGHT], 0), gold = q.gold, pale = a[WHITE];
        const dark = Math.min(1, body + gold + 0.5 * Math.max(q.shiny, pale)), light = Math.min(1, pale + gold);
        const mix = (x, y) => ramp(Math.min(x, y), 0.06, 0.15);
        // The 1 has black too, but only in its number, and a little shade underneath.
        return Math.max(dark * mix(gold, 1) * Math.max(ramp(q.rim, 0.03, 0.1), ramp(body, 0.12, 0.22)), light * mix(gold, pale - 0.12)) - 0.6 * Math.max(b[EIGHT], b[ONE], pale > body ? b[WHITE] : 0);
      }
      // The 2 is as blue but has no more white than its number, which hardly reaches the edge, and the cue
      // ball has no blue.
      if (name === 'ten') return Math.min(1, 1.15 * (q.navy + q.pale)) * ramp(q.navy, 0.08, 0.17) * ramp(Math.max(q.pale, blue ? 1.15 * q.tips - 0.02 : 0), 0.14, 0.21) - 0.6 * Math.max(b[I('two')], b[WHITE]) - 2 * Math.max(0, q.gold - 0.04) - 2 * Math.max(0, a[EIGHT] - 0.35) - (blue ? 2.5 * Math.max(0, q.navy - 0.64) : 0) - 1.5 * Math.max(0, a[FIVE] - 0.1) - (0.4 + 1.6 * ramp(q.pale, 0.36, 0.26)) * Math.max(0, (q.beyond || 0) - 0.05);
      const c = I(name), own = a[c] + (c === WHITE ? 0 : Math.min(0.22, 0.8 * Math.max(q.shiny, a[WHITE]))) + (c === WHITE || c === EIGHT ? 0 : 0.35 * Math.min(0.3, a[EIGHT]));
      let s = Math.min(1, own) - 0.7 * b[c];
      // Blue cloth is mirrored in its edge, and in most of a small one far away. Only the middle is black
      // then. The 2 is dark just below, and the 4 and the 6 show their own colour somewhere.
      if (blue && name === 'eight') s = Math.max(s + ramp(a[EIGHT], 0.35, 0.45) * Math.min(0.2, 0.5 * q.navy), Math.min(0.7, s + (cam.top ? 0 : 1) * ramp(q.core || 0, 0.25, 0.4) * ramp(q.navy + a[EIGHT], 0.75, 0.95) * ramp(q.pale, 0.16, 0.08) * ramp(a[I('six')], 0.12, 0.04) * ramp(a[FIVE], 0.2, 0.12) * 0.35));
      if (name === 'one') s -= 4 * Math.max(0, q.rim - 0.03) + 2.5 * Math.max(0, a[EIGHT] - 0.06) + 1.5 * Math.max(0, a[WHITE] - 0.25);
      if (name === 'white') s -= 1.5 * Math.max(0, q.navy - 0.1) + (blue ? 2.5 * Math.max(0, q.gold - 0.06) : 0);
      if (name === 'two') s -= 1.5 * Math.max(0, q.pale - 0.15, blue ? q.tips - 0.1 : 0) + (blue && !cam.top ? 0.4 * ramp(q.core || 0, 0.35, 0.65) : 0);
      if (name === 'eight') s -= 2 * Math.max(0, q.gold - 0.05) + 0.6 * b[c];     // a sleeve or glove goes on beside it
      return s;
    }

    // Next to a pocket, where the hole may look like the 8 and its rim like the white.
    const mouth = b => Math.hypot(Math.min(b.x, W - b.x), b.y - L / 2) < 100 || Math.hypot(Math.min(b.x, W - b.x), Math.min(b.y, L - b.y)) < 110;
    // A ball can touch a cushion but not lie in it, except where a pocket opens.
    const held = ({ x, y }) => {
      if (Math.abs(y - L / 2) < 70 || (Math.min(x, W - x) < 100 && Math.min(y, L - y) < 100)) return { x, y };
      return { x: Math.min(W - R, Math.max(R, x)), y: Math.min(L - R, Math.max(R, y)) };
    };
    // On the table, as far as the measuring is right.
    const lies = (u, v) => { const [x, y] = cam.unproject(u + x0, v + y0, R); if (cam.top && Math.min(x, W - x) + Math.min(y, L - y) < 60) return false; return x > R - 16 && x < W - R + 16 && y > R - 12 && y < L - R + 20; };
    // What a disc shows is the same whichever ball is looked for there.
    const looked = new Map(), look = (p, i) => { let q = looked.get(i); if (!q) looked.set(i, q = shares(p.u, p.v, p.r)); return q; };
    const found = [];
    // A cue joins a ball to the player who holds it, but there is still cloth all around the ball.
    const apart = b => { if (b.v < farEdge + 1.5 * b.r) return false; const q = shares(b.u, b.v, b.r).open; return q > 0.85 || (q > 0.6 && round(b.u, b.v, b.r) > 0.72); };
    let halo = 0; const past = r => halo && Math.min(0.35, halo / r);      // how much further out the cloth starts around a ball, in its radius
    // Something round on open cloth can only be a ball, so its colour may fit less well.
    const MIN = 0.5, LEAST = 0.34, least = f => f.round > 0.82 && f.open > 0.8 ? LEAST : MIN;
    for (const name of KINDS) {
      const parts = name === 'nine' ? [ONE, EIGHT, WHITE] : name === 'ten' ? [I('two'), EIGHT, WHITE] : [I(name)], peaks = [];
      for (let i = 0; i < view.spots.length; i++) {
        const p = view.spots[i];
        const need = name === 'nine' ? 1.6 : name === 'ten' ? 0.8 : 1.5;
        let inBox = 0; for (const c of parts) inBox += box(sums[c], p.u, p.v, 0.8 * p.r);
        if (inBox < need * 0.45 * p.r * p.r) continue;
        const q = look(p, i), s = suits(q, name);
        if (s > MIN - 0.35) peaks.push({ ...p, s, key: cam.top ? s + 0.5 * Math.min(0.6, q.open) : s });
      }
      // From above there are six dark pockets in view, and no ball has less than some cloth around it.
      peaks.sort((a, b) => b.key - a.key);
      const tops = [];
      for (const p of peaks) if (tops.length < (cam.top ? 20 : 14) && (p.v >= farEdge || tops.filter(t => t.v < farEdge).length < 7) && tops.every(t => Math.hypot(t.u - p.u, t.v - p.v) > 0.9 * p.r)) tops.push(p);
      for (const t of tops) { const b = settle(t, name); if (b.s > LEAST && !found.some(f => f.name === name && Math.hypot(f.u - b.u, f.v - b.v) < 0.05 * b.r) && !(over.onHand(b.u, b.v, b.r) && !apart(b))) found.push({ ...b, name }); }
    }
    // Every ball exists once and no two are in one place, so the clearest ones choose first.
    // Clothes and shadows have the colour of a ball at times, but not its round outline.
    // In a sharpened picture a pale edge comes first.
    if (blue) {
      const clear = (f, k) => { let n = 0; for (const [a, b] of RING) { const i = Math.floor(f.v + b / 1.24 * k * f.r) * w + Math.floor(f.u + a / 1.24 * k * f.r); n += plain[i] || 0; } return n / RING.length; };
      const all = found.filter(f => f.s > 0.55 && clear(f, 1.45) > 0.85).map(f => clear(f, 1.14)).sort((a, b) => a - b);
      if (all.length > 2) memory.edge = memory.edge === undefined ? all[all.length >> 1] : memory.edge + 0.2 * (all[all.length >> 1] - memory.edge);
      if (memory.edge < 0.5) halo = 2.4;
    }
    for (const f of found) { centre(f); const q = shares(f.u, f.v, f.r); f.open = q.open; f.deep = q.deep; if (blue && f.name === 'ten') { const b = outlined(f); f.deep = shares(b.u, b.v, f.r).deep; } f.rank = f.s + 0.8 * f.round - (blue && f.name === 'two' && mouth(f) ? 0.2 : 0); }
    // The cue ball mirrors blue cloth below and then looks like the 10, as do white letters laid over the
    // picture. So one that shows the stripe itself comes first, and without any only the white end is seen.
    if (blue && found.some(f => f.name === 'ten' && f.deep > 0.15 && f.s > 0.55 && f.round > 0.75 && !mouth(f))) for (const f of found) if (f.name === 'ten') f.rank -= 0.6 * ramp(f.deep, 0.13, 0.08);
    found.sort((a, b) => b.rank - a.rank);
    const balls = [], taken = [];
    // On blue cloth a white ball and its shadow look like the 10, and the 10 and its shadow like
    // the 2 below it. With a real ball in front, the one behind would not fit that well.
    const whole = (q, n) => { const s = suits(q, n); return s > 0.55 && (n !== 'white' || q.navy < (s > 0.7 ? 0.07 : 0.03)); };      // and not the white end of a 10
    const shaded = (f, list) => !cam.top && (f.name === 'ten' || f.name === 'two') && list.some(b => {
      const n = b.name || b.colour;
      return (n === 'white' || n === 'nine' || (n === 'ten' && f.name === 'two')) && b.v < f.v && Math.hypot(b.u - f.u, b.v - f.v) < (n === 'ten' ? 1.1 : 1.4) * f.r && whole(shares(b.u, b.v, b.r, true), n);
    });
    const passed = [];
    for (const f of found.filter(f => f.name === 'ten' && shaded(f, found.filter(b => b.name !== 'ten' && b.s > 0.55 && b.round > Math.max(0.75, f.round - 0.04))))) { found.splice(found.indexOf(f), 1); passed.push(f); }
    // A ball lies on open cloth, or against other balls; what only looks like one is mostly part
    // of a player. So those in the open come first, then the ones that touch them.
    for (const touching of [false, true, true]) for (let f of found) {
      if (balls.filter(b => b.colour === f.name).length >= TWICE(f.name) || balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 1.75 * R)) continue;
      // Another ball right next to it pulled it over, so look for the middle again without that one.
      if (balls.some(b => Math.hypot(b.u - f.u, b.v - f.v) < 2.3 * f.r)) {
        f = { ...f }; centre(f);
        if (balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 1.75 * R)) continue;
      }
      // What is left of it without the balls already found.
      const q = shares(f.u, f.v, f.r);
      if (shaded(f, balls) || (f.name === 'ten' && f.round < 0.62)) continue;
      // The 8 can hardly be told from the shaded cushion behind it: only its lower part shows.
      const low = (f.name === 'eight' || (blue && f.name === 'two')) && f.v < farEdge && f.s > 0.8 && q.wide > 0.7 && !mouth(f);
      if (q.seen < (low ? 0.24 : f.y < 70 ? 0.36 : 0.45) || ((f.name === 'eight' || f.name === 'white' || (f.name === 'five' && f.s < 0.65) || (blue && f.name === 'two')) && mouth(f) && q.bed < 0.55) || (f.name === 'eight' && q.wide < 0.4) || suits(q, f.name) < least(f) || q.open < (touching && balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 2.5 * R) ? 0.25 : 0.5)) continue;
      if (strip(f)) continue;
      // In front of another ball it would hide that one, and not the other way round: else it
      // is the shadow of that ball.
      if (balls.some(b => b.v < f.v && Math.hypot(b.u - f.u, b.v - f.v) < 1.5 * f.r) && suits(shares(f.u, f.v, f.r, true), f.name) < MIN + 0.1) continue;
      // Part of a player has no such outline. A ball next to it in the picture hides some of it.
      const beside = balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 2.6 * R || Math.hypot(b.u - f.u, b.v - f.v) < 2.3 * f.r);
      if (!beside && !low && q.seen > 0.8 && f.round < 0.7) continue;
      const b = outlined(f);
      balls.push({ colour: f.name, ...held(b), u: b.u, v: b.v, r: f.r, score: f.s, round: f.round, part: q.seen < 0.6, strong: f.name === 'rosy' ? strength(b.u, b.v, f.r) : f.name === 'seven' ? light(b.u, b.v, f.r) : 0, seen: q.seen });
      taken.push(b);
      for (let y = Math.max(0, Math.floor(b.v - f.r)); y < Math.min(h, b.v + f.r); y++) for (let x = Math.max(0, Math.floor(b.u - f.r)); x < Math.min(w, b.u + f.r); x++) if (Math.hypot(x + 0.5 - b.u, y + 0.5 - b.v) < f.r) skip[y * w + x] = 2;
    }
    for (let i = 0; i < w * h; i++) if (skip[i] === 2) skip[i] = 0;
    yellows();
    together();
    for (const b of balls.filter(b => !b.sure && shaded({ name: b.colour, u: b.u, v: b.v, r: b.r }, balls) || (b.colour === 'ten' && b.score < 0.3 && b.seen > 0.9 && balls.some(d => d.colour === 'two' && Math.hypot(d.u - b.u, d.v - b.v) < 1.2 * b.r)))) balls.splice(balls.indexOf(b), 1);
    // The 10 seen from one end is all white. In a match where its stripe was seen before, that is
    // the only white ball left next to the cue ball and the 9.
    if (balls.some(b => b.colour === 'ten')) memory.ten = Math.min(6, (memory.ten || 0) + 1);
    else if (memory.ten > 2 && balls.some(b => b.colour === 'white') && balls.some(b => b.colour === 'nine')) {
      const f = found.find(f => f.name === 'white' && f.round > 0.88 && f.open > 0.9 && f.s > 0.42 && !mouth(f) && !balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 2.5 * R));
      if (f) { const b = outlined(f); balls.push({ colour: 'ten', ...held(b), u: b.u, v: b.v, r: f.r, score: f.s, round: f.round, part: false, strong: 0, seen: 1 }); }
    }
    // A 10 that was passed over as a cue ball, while the cue ball is somewhere else.
    if (blue && !balls.some(b => b.colour === 'ten') && balls.some(b => b.colour === 'white' && b.round > 0.75)) {
      const f = passed.find(f => f.s > 0.7 && f.round > 0.75 && f.open > 0.9 && !over.onHand(f.u, f.v, f.r) && !mouth(f) && !balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 2.2 * R));
      if (f) { const b = outlined(f); balls.push({ colour: 'ten', ...held(b), u: b.u, v: b.v, r: f.r, score: f.s, round: f.round, part: false, strong: 0, seen: 1 }); }
    }
    nameSet();
    stripes();
    nameRosy(balls.filter(b => b.colour === 'rosy'));
    exact();

    // The 1 may look like the 9 with its number and the shade below. When there are two yellow
    // balls, the one that suits the 1 better is the 1.
    function yellows() {
      const has = name => balls.some(b => b.colour === name);
      if (has('one') && has('nine')) return;
      const places = [];
      for (const f of found) {
        if ((f.name !== 'one' && f.name !== 'nine') || f.s < 0.55 || f.round < 0.78 || places.some(p => Math.hypot(p.u - f.u, p.v - f.v) < 1.2 * f.r)) continue;
        if (balls.some(b => b.colour !== 'one' && b.colour !== 'nine' && Math.hypot(b.x - f.x, b.y - f.y) < 1.75 * R)) continue;
        const q = shares(f.u, f.v, f.r);
        if (q.open < 0.5 || q.seen < (f.y > L - 90 ? 0.4 : 0.6) || q.gold < 0.2) continue;
        places.push({ ...f, one: suits(q, 'one') - suits(q, 'nine'), seen: q.seen });
      }
      if (places.length < 2) return;
      const two = places.slice(0, 2).sort((a, b) => b.one - a.one);
      if (two[0].one - two[1].one < 0.1) return;
      for (const b of balls.filter(b => b.colour === 'one' || b.colour === 'nine')) balls.splice(balls.indexOf(b), 1);
      two.forEach((f, i) => { const b = outlined(f); balls.push({ colour: i ? 'nine' : 'one', ...held(b), u: b.u, v: b.v, r: f.r, score: f.s, round: f.round, part: false, strong: 0, seen: f.seen }); });
    }

    // Balls that touch or overlap in the picture are judged together, as one that is chosen
    // first may have been pulled over by its neighbour or hold a part of it. What counts is how
    // well all of them explain what is seen, where the nearer ball hides the one behind it.
    function together() {
      const discs = balls.map(b => ({ name: b.colour, u: b.u, v: b.v, r: b.r, x: b.x, y: b.y, old: b })), REACH = 2.5;
      const near = (a, b, k = REACH) => a !== b && Math.hypot(a.u - b.u, a.v - b.v) < k * Math.max(a.r, b.r);
      const some = found.filter(f => !strip(f) && (!mouth(f) || f.name !== 'eight') && (f.name !== 'ten' || f.round > 0.62)).map(f => ({ name: f.name, u: f.u, v: f.v, r: f.r, x: f.x, y: f.y }));
      if (!discs.length) return;
      // What can be seen of one ball behind the ones in front.
      const sample = (d, all) => {
        const front = cam.top ? [] : all.filter(o => near(o, d, 2.3) && o.v > d.v), others = all.filter(o => near(o, d, 2.6)), inside = new Float64Array(N);
        const hidden = (x, y, list, k) => list.some(o => (x - o.u) ** 2 + (y - o.v) ** 2 < (k * o.r) ** 2);
        let n = 0, m = 0, cloth1 = 0, shiny = 0, golden = 0, dark = 0, ends = 0, rim = 0, rims = 0, tips = 0, free = 0, open = 0, beyond = 0, t = -1;
        for (const [a, b] of DISC) {
          const x = d.u + a * d.r, y = d.v + b * d.r, p = Math.floor(x), q = Math.floor(y), i = q * w + p; t++;
          if (p < 0 || q < 0 || p >= w || q >= h) continue;
          m++; if (skip[i] || hidden(x, y, front, 1)) continue;
          n++; cloth1 += plain[i]; shiny += glare[i]; golden += gold[i]; dark += navy[i]; ends += pale[i]; if (OUTER[t]) tips += pale[i]; if (RIM[t]) { rims++; rim += maps[EIGHT][i]; }
          for (let c = 0; c < N; c++) inside[c] += maps[c][i];
        }
        if (n < 0.28 * DISC.length) return null;
        for (const [a, b] of RING) {
          const x = d.u + a * d.r * (0.95 + past(d.r)), y = d.v + b * d.r * (0.95 + past(d.r)), p = Math.floor(x), q = Math.floor(y), i = q * w + p;
          if (p < 0 || q < 0 || p >= w || q >= h || hidden(x, y, others, 1.1)) continue;
          beyond += navy[Math.floor(d.v + b * d.r * 0.95) * w + Math.floor(d.u + a * d.r * 0.95)];      // right beside it, or a cushion further out counts too
          if (skip[i] || zone[i] === 2) continue;
          free++; open += plain[i];
        }
        for (let c = 0; c < N; c++) inside[c] /= n;
        return { inside, around: NONE, plain: cloth1 / n, shiny: shiny / n, gold: golden / n, navy: dark / n, pale: ends / n, tips: tips / OUTERS, beyond: beyond / RING.length, rim: rims ? rim / rims : 0, part: n / DISC.length, edge: (open - 0.7 * free) / RING.length };
      };
      // How well it fits, more for a ball of which more can be seen.
      const value = (q, name) => q ? q.part * (Math.min(1, suits(q, name)) - 0.45 - 2 * q.plain) + 0.5 * q.edge : 0;
      const worth = (d, all) => value(sample(d, all), d.name);
      // Whether a ball ends where it should on the left and right, wherever that can be seen.
      // One ball with its shadow is no two balls: the second one would be too wide for the shadow.
      const sides = (d, all) => {
        let sum = 0, n = 0;
        for (let i = 0; i < 16; i++) {
          const a = Math.PI * (i < 8 ? -0.05 + 0.33 * i / 7 : 0.72 + 0.33 * (i - 8) / 7), c = Math.cos(a), e = Math.sin(a);
          for (const [f, want] of [[0.78, 0], [0.9, 0], [1.18 + past(d.r), 1]]) {
            const x = d.u + c * f * d.r, y = d.v + e * f * d.r, p = Math.floor(x), q = Math.floor(y), k = q * w + p;
            if (p < 0 || q < 0 || p >= w || q >= h || skip[k] || zone[k] !== 1 || all.some(o => o !== d && (x - o.u) ** 2 + (y - o.v) ** 2 < 1.21 * o.r * o.r)) continue;
            if (want && !plain[k] && maps.some((m, c) => c !== EIGHT && m[k] > 0.4)) continue;     // yet another ball
            n++; sum += plain[k] === want ? 1 : 0;
          }
        }
        return n > 7 ? sum / n : 1;
      };
      // Something of a colour that no ball explains counts against it. Dark may be a shadow.
      const left = (list, all) => {
        let sum = 0;
        const u0 = Math.min(...list.map(d => d.u - 1.3 * d.r)), u1 = Math.max(...list.map(d => d.u + 1.3 * d.r)), v0 = Math.min(...list.map(d => d.v - 1.3 * d.r)), v1 = Math.max(...list.map(d => d.v + 1.3 * d.r)), r = list[0].r, step = Math.max(1, r / 4);
        for (let y = Math.max(0, v0); y < Math.min(h, v1); y += step) for (let x = Math.max(0, u0); x < Math.min(w, u1); x += step) {
          const i = Math.floor(y) * w + Math.floor(x); if (plain[i] || skip[i] || zone[i] !== 1) continue;
          let k = 0; for (; k < all.length; k++) { const o = all[k], a = x - o.u, b = y - o.v; if (a * a + b * b < 1.15 * o.r * o.r) break; }
          if (k < all.length) continue;
          let top = 0; for (let c = 0; c < N; c++) if (c !== EIGHT && maps[c][i] > top) top = maps[c][i];
          sum += Math.max(0.6 * top, 0.12 * maps[EIGHT][i]);
        }
        return sum * step * step / (Math.PI * r * r);
      };
      const clash = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1.8 * R;
      const legal = all => all.every((a, i) => all.every((b, j) => j <= i || !clash(a, b))) && all.every(a => all.filter(b => b.name === a.name).length <= TWICE(a.name));
      const total = (all, area) => all.reduce((s, d) => s + worth(d, all), 0) - left(area, all);
      const moved = (d, du, dv) => { const u = d.u + du, v = d.v + dv, [x, y] = cam.unproject(u + x0, v + y0, R); return { ...d, u, v, x, y }; };
      // Shifts each ball of a group for as long as that makes the group fit better.
      const shift = (all, group, area) => {
        let best = total(all, area);
        for (const step of [0.3, 0.12, 0.05]) for (let go = 0; go < 4; go++) {
          let any = false;
          for (let g = 0; g < group.length; g++) for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const d = group[g], e = moved(d, a * step * d.r, b * step * d.r); if (!lies(e.u, e.v)) continue;
            const next = all.map(o => o === d ? e : o); if (!legal(next)) continue;
            const s = total(next, area); if (s > best + 1e-4) { best = s; all = next; group[g] = e; any = true; }
          }
          if (!any) break;
        }
        return { all, s: best };
      };
      // Next to a ball another one of the same colour, or one it hides in part, may have been
      // passed over so far. So look again wherever something is left beside the balls.
      {
        const rest = (u, v, r) => { let n = 0; for (let k = 0; k < DISC.length; k += 3) { const x = u + DISC[k][0] * r, y = v + DISC[k][1] * r, i = Math.floor(y) * w + Math.floor(x); if (x >= 0 && y >= 0 && x < w && y < h && !plain[i] && !skip[i] && !discs.some(o => (x - o.u) ** 2 + (y - o.v) ** 2 < 1.1 * o.r * o.r)) n++; } return n / (DISC.length / 3); };
        const more = [];
        for (const p of view.spots) {
          if (!discs.some(d => near(p, d)) || rest(p.u, p.v, p.r) < 0.25 || over.onHand(p.u, p.v, p.r) || mouth(p)) continue;
          if (discs.some(d => Math.hypot(d.x - p.x, d.y - p.y) < 1.2 * R)) continue;
          const q = sample(p, discs);
          if (q) for (const name of KINDS) { const s = value(q, name); if (s > 0.1 && !strip({ ...p, name }) && (name !== 'ten' || round(p.u, p.v, p.r) > 0.62)) more.push({ name, u: p.u, v: p.v, r: p.r, x: p.x, y: p.y, s }); }
        }
        more.sort((a, b) => b.s - a.s);
        const kept = [];
        for (const m of more) if (kept.length < 24 && !kept.some(o => o.name === m.name && near(o, m, 0.8))) kept.push(m);
        some.push(...kept);
      }
      let list = discs;
      // What was worked out for a group holds until that group changes.
      const known = new Map();
      for (let go = 0; go < 9; go++) {
        let better = null;
        for (const f of some) {
          if (!list.some(d => near(f, d)) || list.some(d => d.name === f.name && Math.hypot(d.u - f.u, d.v - f.v) < 0.35 * d.r)) continue;
          if (shaded(f, list)) continue;
          // The balls it could take the place of, or push aside.
          const hit = list.filter(d => clash(d, f)), same = list.filter(d => d.name === f.name).length < TWICE(f.name) ? [] : list.filter(d => d.name === f.name && !hit.includes(d));
          // Without any of its stripe in sight a 10 does not take the place of the cue ball.
          if (blue && f.name === 'ten' && hit.some(d => d.name === 'white') && shares(f.u, f.v, f.r).deep < 0.1) continue;
          // One that is clearly a ball where it is stays there.
          if (same.length > 1 || same.some(d => worth(d, list) > 0.3)) continue;
          const around = list.filter(d => near(d, f, 3) || same.includes(d)), area = [...around, f], others = list.filter(d => !around.includes(d));
          const now = total(around, area), key = f.name + Math.round(f.u) + ',' + Math.round(f.v) + '|' + around.map(d => d.name + Math.round(d.u) + ',' + Math.round(d.v)).join();
          if (known.has(key)) { const k = known.get(key); if (k && (!better || k.gain > better.gain)) better = { gain: k.gain, list: [...others, ...k.all] }; continue; }
          let mine = null;
          for (const gone of hit.length ? [hit, []] : [[]]) {
            let start = [...around.filter(d => !gone.includes(d) && !same.includes(d)), f];
            if (!gone.length && hit.length) {        // both may be there, only too close to each other as measured
              if (hit.length > 1) continue;
              const d = hit[0], k = (1.95 * R - Math.hypot(d.x - f.x, d.y - f.y)) / 2, a = Math.atan2(d.y - f.y, d.x - f.x);
              const at = (o, s) => { const x = o.x + s * k * Math.cos(a), y = o.y + s * k * Math.sin(a), [u, v] = cam.project(x, y, R); return { ...o, x, y, u: u - x0, v: v - y0 }; };
              start = start.map(o => o === d ? at(d, 1) : o === f ? at(f, -1) : o);
            }
            if (!legal(start)) continue;
            const r = shift(start, start.filter(o => near(o, f) || Math.hypot(o.u - f.u, o.v - f.v) < f.r), area), gain = r.s - now;
            if (gain > (r.all.length > around.length ? 0.2 : 0.12) && (!mine || gain > mine.gain) && r.all.every(d => { const q = sample(d, r.all); return q && !strip(d) && q.plain < 0.2 && value(q, d.name) > 0.08 && (r.all.length <= around.length || r.all.length > 3 || sides(d, r.all) > 0.82); })) mine = { gain, all: r.all };
          }
          known.set(key, mine);
          if (mine && (!better || mine.gain > better.gain)) better = { gain: mine.gain, list: [...others, ...mine.all] };
        }
        if (!better) break;
        list = better.list;
      }
      // Blue of its own, not the cloth mirrored or in shade.
      const own = d => !blue || shares(d.u, d.v, d.r).deep > 0.13;
      // The cue ball against a 9 or a 10: white next to white, which easily passes for one ball, and
      // adding a ball at a time does not get there. So try the two of them together.
      if (!cam.top) for (const name of ['nine', 'ten']) {
        const seeds = list.filter(d => d.name === 'white' || d.name === name || (d.name === 'one' && name === 'nine') || (d.name === 'two' && name === 'ten'));
        for (const kind of ['white', name]) for (const f of found.filter(f => f.name === kind && f.s > 0.6 && f.round > 0.6 && !strip(f) && !mouth(f) && !over.onHand(f.u, f.v, f.r)).slice(0, 2)) if (!seeds.some(d => near(d, f, 0.8))) seeds.push({ name: f.name, u: f.u, v: f.v, r: f.r, x: f.x, y: f.y });
        let best = null;
        for (const d of seeds) {
          const tries = [];
          for (let k = 0; k < 12; k++) for (const [s, t] of [[0, 1], [-1, 0], [-0.5, 0.5]]) {
            const a = Math.PI * k / 6, at = (name, m) => { const x = d.x + m * 2 * R * Math.cos(a), y = d.y + m * 2 * R * Math.sin(a), [u, v] = cam.project(x, y, R); return { name, x, y, u: u - x0, v: v - y0, r: cam.ballRadius(x, y) }; };
            const pair = [at('white', s), at(name, t)];
            if (pair.some(p => !lies(p.u, p.v) || over.onHand(p.u, p.v, p.r) || mouth(p))) continue;
            // What they take the place of; a ball of that name elsewhere goes only if it is a poor one.
            const gone = list.filter(o => pair.some(p => clash(p, o) || p.name === o.name || (o.name === 'eight' && near(p, o, 1.2) && worth(o, list) < 0.3)));      // nor is their shadow an 8
            // A good one may have the wrong number: the 1 for the 9, the 2 or the 10 for each other.
            const far = gone.filter(o => !pair.some(p => near(p, o, 1.5)) && worth(o, list) > 0.3), other = { nine: 'one', ten: 'two', white: 'ten' };
            if (far.some(o => pair.some(p => p.name === other[o.name]) || list.some(b => b.name === other[o.name] && !pair.some(p => near(p, b, 1.5))))) continue;
            const named = far.map(o => ({ ...o, name: other[o.name], old: null }));
            if (named.some(o => worth(o, [...list.filter(b => !gone.includes(b)), ...named, ...pair]) < 0.1)) continue;
            const around = list.filter(o => gone.includes(o) || pair.some(p => near(p, o, 3))), rest = [...around.filter(o => !gone.includes(o)), ...named], all = [...rest, ...pair], area = [...around, ...pair];
            tries.push({ around, all, area, pair, s: total(all, area) - (around.length ? total(around, area) : -left(area, [])) });
          }
          tries.sort((a, b) => b.s - a.s);
          for (const t of tries.slice(0, 3)) {
            if (t.s < -0.5) break;
            const r = shift(t.all, t.pair, t.area), gain = r.s - (t.around.length ? total(t.around, t.area) : -left(t.area, []));
            if (gain > PAIR && (!best || gain > best.gain) && t.pair.every(d => { const q = sample(d, r.all); return q && !strip(d) && q.plain < 0.2 && value(q, d.name) > 0.05 && sides(d, r.all) > SIDE && (d.name !== 'ten' || own(d)); })) best = { gain, list: [...list.filter(o => !t.around.includes(o)), ...r.all] };
          }
        }
        if (best) list = best.list;
      }
      // The 1 and the 9 may have got each other's place, as may the 9 and the 8.
      for (const [p, q] of [['one', 'nine'], ['eight', 'nine'], ['two', 'ten']]) {
        const a = list.find(d => d.name === p), b = list.find(d => d.name === q); if (!a || !b) continue;
        const next = list.map(d => d === a ? { ...a, name: q, old: null } : d === b ? { ...b, name: p, old: null } : d), gain = next.reduce((s, d, i) => s + worth(d, next) - worth(list[i], list), 0);
        if (gain > 0.1) list = next;
      }
      // A 10 that shows both blue and white of its own next to the cue ball is not the shadow of that.
      for (const d of list) if (d.name === 'ten' && list.some(o => o.name === 'white' && o.v < d.v && near(o, d, 1.5))) { const q = sample(d, list); d.sure = q && Math.min(q.navy, q.pale) > OWN && value(q, 'ten') > 0.28 && own(d) && !list.some(o => o.name === 'white' && near(o, d, 1)); if (d.old) d.old.sure = d.sure; }
      if (list === discs) return;
      balls.splice(0, balls.length, ...list.map(d => {
        if (d.old && d.u === d.old.u && d.v === d.old.v) return d.old;
        const q = shares(d.u, d.v, d.r);
        return { colour: d.name, sure: d.sure, ...held(d), u: d.u, v: d.v, r: d.r, score: suits(q, d.name), round: round(d.u, d.v, d.r), part: worth(d, list) < 0.25, strong: d.name === 'rosy' ? strength(d.u, d.v, d.r) : d.name === 'seven' ? light(d.u, d.v, d.r) : 0, seen: q.seen };
      }));
    }

    // How strong and dark the colour of a ball is, without its highlights and number.
    function strength(u, v, r) {
      const all = [], most = Math.max(...cloth.base.map((c, i) => c * wb[i]));
      for (const [a, b] of DISC) {
        const x = Math.floor(u + a * r * 0.85), y = Math.floor(v + b * r * 0.85), i = y * w + x;
        if (x < 0 || y < 0 || x >= w || y >= h || skip[i] || maps[I('rosy')][i] < 0.3) continue;
        const k = 4 * ((y + y0) * width + x + x0), p = data[k] * wb[0], g = data[k + 1] * wb[1], c = data[k + 2] * wb[2];
        all.push(1 - Math.min(g, c) / Math.max(1, p) - p / most);
      }
      return all.sort((a, b) => a - b)[all.length >> 1] || 0;
    }
    // How bright a ball is next to the cloth, without its highlights and number.
    function light(u, v, r) {
      const all = [], most = Math.max(...cloth.base);
      for (const [a, b] of DISC) {
        const x = Math.floor(u + a * r * 0.8), y = Math.floor(v + b * r * 0.8), i = y * w + x;
        if (x < 0 || y < 0 || x >= w || y >= h || skip[i] || maps[I('seven')][i] < 0.3) continue;
        const k = 4 * ((y + y0) * width + x + x0), p = bx[i], q = by[i];
        all.push(Math.max(data[k], data[k + 1], data[k + 2]) / (cam.top ? cb[0] + cb[1] * p + cb[2] * q + cb[3] * p * p + cb[4] * p * q + cb[5] * q * q : most) / (cam.top ? veil[y] : 1));
      }
      return all.sort((a, b) => a - b)[all.length >> 1] || 0;
    }
    // The 1 has no stripe, so next to the 9 it is the one that shows more yellow. And black in a yellow
    // ball is only a stripe in the set made for television: in the others the 9 is white there, and what
    // is dark is the number of the 1, or shade.
    function stripes() {
      const one = balls.find(b => b.colour === 'one'), nine = balls.find(b => b.colour === 'nine'); if (!nine) return;
      const q = shares(nine.u, nine.v, nine.r), p = one && shares(one.u, one.v, one.r), white = memory.usual > 0, other = s => s.pale + (white ? 0 : s.inside[EIGHT]);
      // One ball taken for both of them: two that touch are further apart than that, even one behind the other.
      if (one && Math.hypot(one.u - nine.u, one.v - nine.v) < 0.95 * nine.r) { balls.splice(balls.indexOf(white && q.pale < 0.12 ? nine : one.score < nine.score ? one : nine), 1); return; }
      if (p ? q.gold > p.gold + 0.05 && other(p) > other(q) + 0.05 : white && q.gold > 0.5 && q.pale < 0.12) { nine.colour = 'one'; if (one) one.colour = 'nine'; }
      // The other yellow ball may have been passed over, as the name it got was taken.
      const rest = ['one', 'nine'].filter(n => !balls.some(b => b.colour === n));
      if (!white || rest.length !== 1) return;
      const f = found.find(f => {
        if ((f.name !== 'one' && f.name !== 'nine') || f.s < 0.55 || f.round < 0.78 || f.open < 0.6 || over.onHand(f.u, f.v, f.r) || mouth(f) || balls.some(b => Math.hypot(b.x - f.x, b.y - f.y) < 1.95 * R)) return false;
        const s = shares(f.u, f.v, f.r); return rest[0] === 'one' ? s.gold > 0.5 && s.pale < 0.12 : s.gold > 0.2 && s.pale > 0.2;
      });
      if (f) { const b = outlined(f); balls.push({ colour: rest[0], ...held(b), u: b.u, v: b.v, r: f.r, score: f.s, round: f.round, part: false, strong: 0, seen: 1 }); }
    }
    // Three sets of balls are in use. In the usual one the 4 is purple and the 5 orange, in the one
    // made for television the 4 is pink and the 5 purple, and in the third they are pink and
    // orange. The orange ball tells the second one apart, and a purple or pink ball the others.
    function nameSet() {
      const drop = b => balls.splice(balls.indexOf(b), 1), two = balls.filter(b => b.colour === 'seven').sort((a, b) => b.strong - a.strong);
      let orange = null;
      if (two.length === 2) {
        if (cam.top ? two.every(b => b.round > 0.78) : (blue && two.every(b => b.round > 0.78 && b.score > 0.5)) || two[0].strong - two[1].strong > 0.2 && two[0].strong > 0.7 && (blue || two.every(b => b.round > 0.85))) orange = two[0];
        else drop(two[0].score > two[1].score ? two[1] : two[0]);
      } else if (two.length && two[0].strong > 0.8 && (blue || memory.usual > 2) && (!cam.top || two[0].strong > 0.95)) orange = two[0];
      const pink = balls.filter(b => b.colour === 'rosy').length === 2;
      memory.usual = Math.max(-6, Math.min(6, (memory.usual || 0) + (orange ? 1 : 0) - (pink && !orange ? 1 : 0)));
      if (orange) orange.colour = 'five';
      if (!(memory.usual > 0)) return;
      const purple = balls.filter(b => b.colour === 'five' && b !== orange);
      if (purple.length || pink) memory.pink = Math.max(-6, Math.min(6, (memory.pink || 0) + (purple.length ? -1 : 1)));
      if (memory.pink > 0) {          // the rest is up to nameRosy, and nothing is purple
        for (const b of purple) if (balls.filter(b => b.colour === 'rosy').length > 1) drop(b); else Object.assign(b, { colour: 'rosy', strong: -9 });
        return;
      }
      for (const b of balls) if (b.colour === 'five' && b !== orange) b.colour = 'four';
      const reds = balls.filter(b => b.colour === 'rosy').sort((a, b) => b.score - a.score);
      if (reds[1]) drop(reds[1]);
      if (reds[0]) reds[0].colour = 'three';
    }
    // Side by side the red one is always the stronger and darker. That also tells what the two look like
    // in this video, for when only one of them is left or in sight.
    function nameRosy(two) {
      if (two.length === 2) {
        two.sort((a, b) => b.strong - a.strong);
        two[0].colour = 'three'; two[1].colour = 'four';
        if (two[0].strong - two[1].strong > 0.12 && Math.min(two[0].seen, two[1].seen) > 0.9) { const m = 0.5 * (two[0].strong + two[1].strong); rosy.split = rosy.split ? rosy.split + 0.2 * (m - rosy.split) : m; }
      } else if (two.length) two[0].colour = two[0].strong > (rosy.split || -0.52) ? 'three' : 'four';
    }

    // The upper outline against the cloth is sharp, while the underside fades into the shadow.
    // Moves a find to the middle of the ball when only a part of it had the colour looked for.
    function centre(f) {
      // Against the far cushion there is no cloth to tell it from.
      if (f.v < farEdge + 0.8 * f.r) { f.round = f.name === 'eight' || (blue && f.name === 'two') ? 0.2 + 0.6 * below(f.u, f.v, f.r) : 0.85; return; }
      f.round = round(f.u, f.v, f.r);
      let u = f.u, v = f.v, top = f.round;
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const p = f.u + i * f.r / 6, q = f.v + j * f.r / 6, s = round(p, q, f.r) - 0.005 * Math.hypot(i, j); if (s > top && lies(p, q)) { top = s; u = p; v = q; } }
      f.round = top;
      if (top < 0.8) return;
      const s = suits(shares(u, v, f.r * 1.02), f.name);
      if (s < LEAST) return;
      f.u = u; f.v = v; f.s = s; [f.x, f.y] = cam.unproject(u + x0, v + y0, R);
    }
    // How far a disc against the far cushion is that of a ball and not the shade under the
    // cushion: that goes on to both sides, while a ball has cloth beside its lower part.
    function below(u, v, r) {
      let sum = 0, n = 0;
      for (let i = 0; i < 16; i++) {
        const a = Math.PI * (i < 8 ? 0.02 + 0.32 * i / 7 : 0.66 + 0.32 * (i - 8) / 7), c = Math.cos(a), d = Math.sin(a);
        for (const [f, want] of [[0.7, 0], [0.88, 0], [1.2, 1], [1.4, 1]]) {
          const x = Math.floor(u + c * f * r), y = Math.floor(v + d * f * r), k = y * w + x;
          if (x < 0 || y < 0 || x >= w || y >= h || zone[k] !== 1) continue;
          n++; sum += plain[k] === want ? 1 : 0;
        }
      }
      return n > 16 ? sum / n : 0;
    }
    function round(u, v, r) {
        let sum = 0, n = 0; const more = past(r);
        if (cam.top) {
          for (let i = 0; i < TURNS; i++) {
            turn[i] = count[i] = 0;
            for (let j = 0; j < 4; j++) {
              const f = j < 2 ? 0.84 + 0.09 * j : 0.87 + 0.1 * j + more, x = Math.floor(u + CIRCLE[i][0] * f * r), y = Math.floor(v + CIRCLE[i][1] * f * r), k = y * w + x;
              if (x < 0 || y < 0 || x >= w || y >= h || skip[k]) continue;
              count[i] += 0.25; turn[i] += plain[k] === (j > 1 ? 1 : 0) ? 0.25 : 0;
            }
          }
          const from = bestArc(); let all = 0, m = 0;
          for (let i = 0; i < ARC; i++) { const j = (from + i) % TURNS; sum += turn[j]; n += count[j]; }
          for (let i = 0; i < TURNS; i++) { all += turn[i]; m += count[i]; }
          return n > 10 ? 0.75 * sum / n + 0.25 * Math.min(1, 0.15 + all / m) : 0;      // without the rest it could slide into the shadow
        }
        for (let i = 0; i < 28; i++) {
          const a = Math.PI * (0.95 + 1.1 * i / 27), c = Math.cos(a), d = Math.sin(a);
          for (const [f, want] of [[0.84, 0], [0.93, 0], [1.07 + more, 1], [1.17 + more, 1]]) {
            const x = Math.floor(u + c * f * r), y = Math.floor(v + d * f * r), k = y * w + x;
            if (x < 0 || y < 0 || x >= w || y >= h || skip[k]) continue;
            n++; sum += plain[k] === want ? 1 : 0;
          }
        }
        return n > 40 ? sum / n : 0;
    }
    function outlined(b) {
      const fits = (u, v) => round(u, v, b.r);
      const start = fits(b.u, b.v), good = []; let top = start;
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { const u = b.u + i * b.r / 32, v = b.v + j * b.r / 32, s = fits(u, v) - 0.0002 * Math.hypot(i, j); good.push([s, u, v]); if (s > top) top = s; }
      if (top < 0.8) return b;
      // The middle of all places that fit about equally well.
      const best = good.filter(g => g[0] > top - 0.012), u = best.reduce((a, g) => a + g[1], 0) / best.length, v = best.reduce((a, g) => a + g[2], 0) / best.length, [x, y] = cam.unproject(u + x0, v + y0, R);
      return { ...b, u, v, x, y };
    }

    // Where each ball is exactly. Along lines from its middle the colour changes most at its edge,
    // in a blurred or sharpened picture too, and the circle through these places is the ball. Not
    // from below, where the edge is lost in the shadow. How much larger than calculated balls look is
    // the same for all in one video, so that is told from all of them together.
    function exact() {
      const RAYS = 40, o = [0, 0, 0], read = (u, v) => {
        const x = u + x0 - 0.5, y = v + y0 - 0.5, a = Math.floor(x), b = Math.floor(y); if (a < 0 || b < 0 || a >= width - 1 || b >= height - 1) return false;
        const p = x - a, q = y - b, i = 4 * (b * width + a), j = i + 4 * width;
        for (let c = 0; c < 3; c++) o[c] = (data[i + c] * (1 - p) + data[i + 4 + c] * p) * (1 - q) + (data[j + c] * (1 - p) + data[j + 4 + c] * p) * q;
        return true;
      };
      const cells = (u, v) => Math.floor(v) * w + Math.floor(u), inside = (u, v) => u >= 0 && v >= 0 && u < w && v < h;
      const edges = (b, u, v, near = true) => {
        const out = [], step = Math.max(0.25, b.r / 40), from = (near ? cam.top ? 0.75 : 0.68 : 0.55) * b.r, count = Math.ceil((near ? cam.top ? 0.6 : 0.72 : 0.95) * b.r / step) + 1, line = new Float64Array(3 * count);
        for (let i = 0; i < RAYS; i++) {
          const a = cam.top ? 2 * Math.PI * i / RAYS : Math.PI * (0.9 + 1.2 * i / (RAYS - 1)), c = Math.cos(a), s = Math.sin(a);
          // Only where there is cloth or the far cushion beyond it, and no other ball.
          const eu = u + (cam.top ? 1.6 : 1.5) * b.r * c, ev = v + (cam.top ? 1.6 : 1.5) * b.r * s;
          if (!inside(eu, ev) || !(plain[cells(eu, ev)] || (zone[cells(eu, ev)] === 2 && ev < farEdge + 2)) || !zone[cells(u + b.r * c, v + b.r * s)]) continue;
          if (balls.some(d => d !== b && Math.hypot(d.u - u - 1.1 * b.r * c, d.v - v - 1.1 * b.r * s) < 1.25 * d.r)) continue;
          let ok = true;
          for (let k = 0; k < count && ok; k++) { ok = read(u + (from + k * step) * c, v + (from + k * step) * s); for (let t = 0; t < 3; t++) line[3 * k + t] = o[t]; }
          if (!ok) continue;
          const wide = Math.max(1, Math.round(0.6 / step)), change = k => Math.hypot(line[3 * (k + wide)] - line[3 * (k - wide)], line[3 * (k + wide) + 1] - line[3 * (k - wide) + 1], line[3 * (k + wide) + 2] - line[3 * (k - wide) + 2]);
          let top = 0, at = -1; for (let k = wide; k < count - wide; k++) { const d = change(k); if (d > top) { top = d; at = k; } }
          if (top < 18 || at <= wide || at >= count - wide - 1) continue;
          const p = change(at - 1), q = change(at + 1), bend = p - 2 * top + q;
          out.push([c, s, from + (at + (bend < 0 ? 0.5 * (p - q) / bend : 0)) * step]);
        }
        return out;
      };
      // Moves the middle, and with free the size too, until the circle goes through most edges.
      const fit = (e, r, grow, free) => {
        let du = 0, dv = 0, g = grow;
        for (let go = 0; go < 8; go++) {
          const off = e.map(([c, s, d]) => d - (du * c + dv * s + Math.sqrt(Math.max(0, (r + g) ** 2 - (du * s - dv * c) ** 2)))), size = off.map(Math.abs).sort((a, b) => a - b), soft = Math.max(0.15, 1.5 * size[size.length >> 1]), m = free ? 3 : 2;
          const A = Array.from({ length: m }, () => new Array(m).fill(0)), B = new Array(m).fill(0);
          e.forEach(([c, s], i) => { const k = 1 / (1 + (off[i] / soft) ** 2), t = free ? [c, s, 1] : [c, s]; for (let p = 0; p < m; p++) { B[p] += k * t[p] * off[i]; for (let q = 0; q < m; q++) A[p][q] += k * t[p] * t[q]; } });
          const d = S.solve(A, B); if (!d || d.some(x => !isFinite(x))) return null;
          du += d[0]; dv += d[1]; if (free) g += d[2];
          if (Math.hypot(...d) < 0.01) break;
        }
        const left = e.map(([c, s, d]) => Math.abs(d - (du * c + dv * s + Math.sqrt(Math.max(0, (r + g) ** 2 - (du * s - dv * c) ** 2))))).sort((a, b) => a - b);
        return { du, dv, g, left: left[left.length >> 1] };
      };
      // A soft shadow all around may have pulled a ball seen from above to one side. So start where
      // the colour changes most along a whole circle of its size.
      if (cam.top) for (const b of balls) {
        if (balls.some(d => d !== b && Math.hypot(d.u - b.u, d.v - b.v) < 2.8 * b.r)) continue;
        const sharp = (u, v) => {
          let sum = 0;
          for (let i = 0; i < TURNS; i += 2) {
            const [c, s] = CIRCLE[i]; if (!read(u + 0.86 * b.r * c, v + 0.86 * b.r * s)) return 0;
            const [p, q, t] = o; if (!read(u + 1.14 * b.r * c, v + 1.14 * b.r * s)) return 0;
            sum += Math.min(90, Math.hypot(o[0] - p, o[1] - q, o[2] - t));
          }
          return sum;
        };
        let top = 1.1 * sharp(b.u, b.v), at = null;
        for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const u = b.u + i * b.r / 8, v = b.v + j * b.r / 8, s = sharp(u, v); if (s > top && lies(u, v)) { top = s; at = [u, v]; } }
        if (at) { const [x, y] = cam.unproject(at[0] + x0, at[1] + y0, R); Object.assign(b, held({ x, y }), { u: at[0], v: at[1] }); }
      }
      const seen = balls.map(b => ({ b, e: edges(b, b.u, b.v) })), sizes = seen.filter(s => s.e.length > 30).map(s => [fit(s.e, s.b.r, 0, true), s.b.r]).filter(([f, r]) => f && f.left < 0.06 * r && Math.abs(f.g) < 0.3 * r).map(([f, r]) => f.g / r).sort((a, b) => a - b);
      if (sizes.length > 2) memory.grow = memory.grow === undefined ? sizes[sizes.length >> 1] : memory.grow + 0.15 * (sizes[sizes.length >> 1] - memory.grow);
      for (const { b, e } of seen) {
        // From above the start may be too far into the shadow on one side, so also try from further
        // in. A number may be in the way then, so the circle that fits best counts.
        const from = (rays, far) => {
          let u = b.u, v = b.v, left = 1;
          for (let go = 0; go < (cam.top ? 3 : 2); go++) {
            const f = rays.length < 12 ? null : fit(rays, b.r, (memory.grow || 0) * b.r, false);
            if (!f && rays.length < 12 && go) break;
            if (!f || f.left > 0.1 * b.r || Math.hypot(u + f.du - b.u, v + f.dv - b.v) > far * b.r) return null;
            u += f.du; v += f.dv; left = f.left / b.r - 0.001 * rays.length;
            if (go < (cam.top ? 2 : 1)) rays = edges(b, u, v, true);
          }
          return { u, v, left };
        };
        let to = from(e, 0.45);
        if (cam.top) { const other = from(edges(b, b.u, b.v, false), 0.75); if (other && (!to || other.left < to.left)) to = other; }
        if (!to) continue;
        const { u, v } = to, [x, y] = cam.unproject(u + x0, v + y0, R);
        Object.assign(b, held({ x, y }), { u, v });
      }
    }

    // Seen from above the shade under a cushion has the blue of the 2, but it goes on along the cushion.
    // Nor is one half under the cushion a ball: none is hidden there.
    function strip(f) {
      if (!cam.top || f.name !== 'two') return false;
      const end = Math.min(f.y, L - f.y) < 75, side = Math.min(f.x, W - f.x) < 75;
      if ((end || side) && shares(f.u, f.v, f.r, true).seen < 0.7) return true;
      return [[0, 1, side], [1, 0, end]].some(([a, b, on]) => on && [-1, 1].some(d => {
        let n = 0; for (const k of [1.5, 1.9, 2.3]) { const [u, v] = cam.project(f.x + a * d * k * 2 * R, f.y + b * d * k * 2 * R, R), i = Math.floor(v - y0) * w + Math.floor(u - x0); if (!plain[i] && (navy[i] > 0.5 || maps[I('two')][i] > 0.5)) n++; }
        return n > 1;
      }));
    }

    // The best place nearby, to a fraction of a pixel.
    function settle(p, name) {
      // All of a ball is inside the circle when there is cloth all around it.
      const good = (u, v) => { const q = shares(u, v, p.r * 1.02); return suits(q, name) + 0.35 * q.open - 0.5 * q.plain; };
      let best = { ...p, s: good(p.u, p.v) };
      for (const step of [2, 1, 0.5, 0.25]) for (let go = 0; go < 6; go++) {
        let top = best;
        for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const u = best.u + a * step, v = best.v + b * step, s = good(u, v); if (s > top.s + 1e-6 && lies(u, v)) top = { ...best, u, v, s }; }
        if (top === best) break;
        best = top;
      }
      const [x, y] = cam.unproject(best.u + x0, best.v + y0, R), q = shares(best.u, best.v, p.r);
      return { ...best, s: suits(shares(best.u, best.v, p.r * 1.02), name), x, y };
    }

    const why = (x, y, colour) => {
      const [u, v] = cam.project(x, y, R), r = cam.ballRadius(x, y);
      if (covered) { let n = 0; for (const [a, b] of DISC) if (covered[Math.floor(v + b * r) * width + Math.floor(u + a * r)]) n++; if (n > 0.4 * DISC.length) return 'covered'; }
      const q = shares(u - x0, v - y0, r);
      if (q.seen < 0.2) return 'hidden';
      const kind = memory.usual > 0 ? { four: memory.pink > 0 ? 'four' : 'five', five: 'seven' }[colour] || colour : colour;
      if (suits(q, kind) > (q.open > 0.8 && round(u - x0, v - y0, r) > 0.82 ? LEAST : MIN)) return 'there';
      if (q.plain > 0.75) return 'clear';
      return q.open > 0.6 ? 'gone' : 'hidden';
    };
    return { balls, usual: memory.usual > 0 && (memory.pink > 0 ? 'pink' : 'purple'), hue: cloth.base, full: true, changed: 0, why, streaks: () => [], cloth, over: over.size, large: over.size > BODY };
  }

  Object.assign(S, { findTable, findTop, tableFit, detect, COLOURS, NUMBERS });
})(globalThis);
