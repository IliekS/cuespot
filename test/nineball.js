// Run with: node test/nineball.js
// The nine-ball version on synthetic frames, where the truth is known exactly.
globalThis.Snooker = { GAME: '9ball' };
for (const f of ['camera', 'button', 'detect', 'detect9', 'tracker', 'demo']) require(`../src/${f}.js`);
const S = globalThis.Snooker, Demo = globalThis.SnookerDemo, { W, L, R } = S.TABLE;
let failed = 0;
const check = (ok, text) => { console.log((ok ? 'ok      ' : 'FAILED  ') + text); if (!ok) failed++; };
const view = { back: 3000, up: 3000, zoom: 1.6 }, WARM = [0.93, 0.81, 0.72];   // what a camera set to warm colours does to the whole picture
function tint(img, by) { for (let i = 0; i < img.data.length; i++) if (i % 4 < 3) img.data[i] *= by[i % 4]; return img; }

const off = [], corners = [];
let there = 0, found = 0, wrong = 0, ends = 0, frames = 0;
for (const [o, seeds, by] of [[view, 3], [{ back: 2600, up: 3000, zoom: 1.5 }, 2], [view, 3, WARM], [{ back: 3300, up: 3300, zoom: 1.3 }, 2]]) for (let seed = 1; seed <= seeds; seed++) {
  const truth = Demo.broadcastCamera(1280, 720, o), balls = Demo.scatter(Demo.random(seed + 40), 0), img = tint(Demo.render(truth, balls, { seed }), by || [1, 1, 1]), q = S.findTable(img);
  frames++;
  if (!q) { console.log('no table', JSON.stringify(o), seed); continue; }
  corners.push(...Demo.noseCorners(truth).map((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1])));
  const cam = S.calibrate(q, 1280, 720), r = S.detect(img, cam);
  ends += S.findBaulk(img, cam).end === 'near';
  there += balls.length;
  for (const b of r.balls) { const t = balls.find(t => t.colour === b.colour), d = t ? Math.hypot(t.x - b.x, t.y - b.y) : 1e9; if (d < 60) { found++; off.push(d); } else wrong++; }
}
off.sort((a, b) => a - b);
check(corners.length === 4 * frames && Math.max(...corners) < 8, `the table is found in all ${frames} frames, corners within ${Math.max(...corners).toFixed(1)} px`);
check(ends === frames, 'the head end is recognised');
check(found >= 0.97 * there && !wrong, `${found} of ${there} balls found with the right number, ${wrong} wrong`);
check(off[off.length >> 1] < 4 && off[Math.floor(off.length * 0.95)] < 12, `positions: ${off[off.length >> 1].toFixed(0)} mm off in the middle, ${off[Math.floor(off.length * 0.95)].toFixed(0)} mm for the worst twentieth`);

{
  // A few looks at the same table, a potted ball, then another camera.
  const cam = Demo.broadcastCamera(1280, 720, view), balls = Demo.scatter(Demo.random(12), 0), full = Demo.render(cam, balls, { seed: 5 }), less = Demo.render(cam, balls.filter(b => b.colour !== 'three'), { seed: 6 });
  const other = { width: 1280, height: 720, data: new Uint8ClampedArray(1280 * 720 * 4).map((_, i) => i % 4 === 3 ? 255 : (i * 7919) % 90) };
  const w = S.createWatcher(); let r;
  for (let i = 1; i <= 8; i++) r = w.look(full, i * 700);
  check(r.main && r.locked && r.table.balls.length === 11, `a few looks make one steady table (${r.table && r.table.balls.length} balls, ${r.locked ? 'fixed' : 'not fixed'})`);
  for (let i = 9; i <= 14; i++) r = w.look(less, i * 700);
  check(r.table.balls.length === 10 && !r.table.balls.some(b => b.colour === 'three'), 'a potted ball goes');
  // A player in a dark shirt with a red and a white patch leans in over the near left, then goes.
  const at = r.table.balls.map(b => `${b.colour} ${b.x.toFixed()} ${b.y.toFixed()}`).join(), leaning = { ...less, data: less.data.slice() };
  for (let v = 330; v < 720; v++) for (let u = 330; u < 640; u++) if (Math.hypot(u - 440, (v - 640) * 0.6) < 150) { const k = 4 * (v * 1280 + u), c = Math.hypot(u - 480, v - 520) < 12 ? [200, 30, 40] : Math.hypot(u - 420, v - 480) < 12 ? [240, 240, 235] : [25, 25, 30]; for (let i = 0; i < 3; i++) leaning.data[k + i] = c[i]; }
  let same = true;
  for (let i = 15; i <= 24; i++) { r = w.look(leaning, i * 700); same = same && r.main && r.blocked && r.table.balls.map(b => `${b.colour} ${b.x.toFixed()} ${b.y.toFixed()}`).join() === at; }
  check(same, 'with a player over the table the last clear balls are kept');
  for (let i = 25; i <= 27; i++) r = w.look(less, i * 700);
  check(!r.blocked && r.table.balls.length === 10, 'and read again once the player has gone');
  r = w.look(other, 28 * 700);
  check(!r.main && r.table.balls.length === 10, 'another camera is ignored and the last table kept');
}
{
  // Against the far cushion, which is in shade, and then the 3 or the 4 without the other.
  const cam = Demo.broadcastCamera(1280, 720, view), names = S.COLOURS, row = names.map((colour, i) => ({ colour, x: 114 + i * 104, y: L - R - 1 }));
  const shade = img => { for (let v = 0; v < 720; v++) for (let u = 0; u < 1280; u++) { const [x, y] = cam.unproject(u + 0.5, v + 0.5, 0), k = 4 * (v * 1280 + u), d = img.data; if (y > L + 2 && y < L + 48 && x > 0 && x < W && Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]) < 45 && d[k] > 90 && d[k] < 190) for (let c = 0; c < 3; c++) d[k + c] *= 0.3; } return img; };
  const plain = S.calibrate(Demo.noseCorners(cam), 1280, 720), memory = {}, right = (r, all) => all.filter(t => r.balls.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 60)).length;
  const a = S.detect(shade(Demo.render(cam, row, { seed: 3 })), plain, memory);
  check(right(a, row) === 11 && a.balls.length === 11, `${right(a, row)} of 11 balls against the far cushion, ${a.balls.length - right(a, row)} wrong`);
  for (const gone of ['three', 'four']) { const some = row.filter(b => b.colour !== gone), r = S.detect(shade(Demo.render(cam, some, { seed: 4 })), plain, memory); check(right(r, some) === 10 && r.balls.length === 10, `the ${gone === 'three' ? 4 : 3} keeps its number without the ${gone === 'three' ? 3 : 4}`); }
}
{
  // The white in front of the 8 near the far cushion, and other pairs that hide each other in part.
  const low = Demo.broadcastCamera(1280, 720, { back: 4000, up: 3000, zoom: 1.7 }), plain = S.calibrate(Demo.noseCorners(low), 1280, 720);
  const right = (r, all) => all.filter(t => r.balls.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 45)).length;
  const pairs = [['eight', 560, 2420], ['white', 575, 2362], ['nine', 300, 1700], ['one', 318, 1642], ['six', 900, 1500], ['five', 950, 1470], ['three', 700, 900], ['four', 700, 842]].map(([colour, x, y]) => ({ colour, x, y }));
  const a = S.detect(Demo.render(low, pairs, { seed: 8 }), plain, {});
  check(right(a, pairs) === 8 && a.balls.length === 8, `${right(a, pairs)} of 8 balls that partly hide each other, ${a.balls.length - right(a, pairs)} wrong`);
  // Light blue cloth and the usual set: a dark blue 2, a purple 4 and an orange 5.
  const rgb = { two: [16, 52, 150], four: [118, 88, 170], five: [236, 112, 34], seven: [118, 60, 30], nine: null };
  const blue = [['white', 640, 1300], ['one', 300, 2100], ['two', 900, 1900], ['three', 420, 1500], ['four', 1000, 1400], ['five', 250, 1100], ['six', 800, 2300], ['seven', 700, 1750], ['eight', 500, 2380], ['ten', 1050, 900]].map(([colour, x, y]) => ({ colour, x, y, ...(rgb[colour] ? { rgb: rgb[colour] } : {}) }));
  const c = S.detect(Demo.render(low, blue, { seed: 9, cloth: [60, 165, 215] }), plain, {});
  check(right(c, blue) === 10 && c.balls.length === 10 && c.usual === 'purple', `${right(c, blue)} of 10 balls of the usual set on light blue cloth, ${c.balls.length - right(c, blue)} wrong`);
  // The same in a sharpened picture, where a pale edge surrounds every ball, with a 6 that mirrors the cloth.
  const crisp = Demo.render(low, blue.map(b => b.colour === 'six' ? { ...b, rgb: [0, 98, 108] } : b), { seed: 9, cloth: [60, 165, 215] }), soft = Float32Array.from(crisp.data), F = 2;
  for (let v = F; v < 720 - F; v++) for (let u = F; u < 1280 - F; u++) for (let c = 0; c < 3; c++) {
    let sum = 0; for (let j = -F; j <= F; j++) for (let i = -F; i <= F; i++) sum += soft[4 * ((v + j) * 1280 + u + i) + c];
    const k = 4 * (v * 1280 + u) + c; crisp.data[k] = soft[k] + 0.8 * (soft[k] - sum / (2 * F + 1) ** 2);
  }
  const g = S.detect(crisp, plain, {});
  const near = blue.map(t => { const b = g.balls.find(b => b.colour === t.colour); return b ? Math.hypot(b.x - t.x, b.y - t.y) : 99; }).sort((p, q) => p - q);
  check(near[5] < 2.5 && near[8] < 6, `and their positions: ${near[5].toFixed(1)} mm off in the middle`);
  check(right(g, blue) === 10 && g.balls.length === 10, `${right(g, blue)} of 10 balls in a sharpened picture, ${g.balls.length - right(g, blue)} wrong`);
  // The third set has an orange 5 and a pink 4.
  const pink = blue.map(b => b.colour === 'four' ? { colour: 'four', x: b.x, y: b.y } : b), e = S.detect(Demo.render(low, pink, { seed: 10, cloth: [60, 165, 215] }), plain, {});
  check(right(e, pink) === 10 && e.balls.length === 10 && e.usual === 'pink', `${right(e, pink)} of 10 balls of the set with a pink 4 and an orange 5, ${e.balls.length - right(e, pink)} wrong`);
  // From one end the 10 is all white. It is known once its stripe has been seen, and not before.
  const turned = Demo.scatter(Demo.random(9), 0), front = Demo.broadcastCamera(1280, 720, view), flat = S.calibrate(Demo.noseCorners(front), 1280, 720), pic = Demo.render(front, turned, { seed: 5 }), first = S.detect(pic, flat, {}), later = S.detect(pic, flat, { ten: 4 });
  check(!first.balls.some(b => b.colour === 'ten') && right(later, turned) === 11 && later.balls.length === 11, `${right(later, turned)} of 11 balls with the 10 seen from its white end`);
  // The cue ball and its shadow are not the 10, and the 2 is not the 10 either.
  const few = blue.filter(b => ['white', 'two', 'nine'].includes(b.colour)), n = S.detect(Demo.render(low, few, { seed: 11, cloth: [60, 165, 215] }), plain, {});
  check(right(n, few) === few.length && n.balls.length === few.length, `no 10 is seen where there is none, ${n.balls.length - right(n, few)} wrong`);
}
{
  // A camera high above the table, which then lies on its side, either way round.
  const off = [], ends = []; let there = 0, hits = 0, wrong = 0;
  for (const turn of [1, -1]) for (const [seed, cloth] of [[3], [12, [60, 165, 215]]]) {
    const truth = Demo.topCamera(1280, 720, { turn }), balls = Demo.scatter(Demo.random(seed), 0), img = Demo.render(truth, balls, cloth ? { seed, cloth } : { seed }), q = S.findTop(img);
    there += balls.length; if (!q) continue;
    ends.push(...Demo.noseCorners(truth).map((p, i) => { const c = q[turn > 0 ? i : (i + 2) % 4]; return Math.hypot(p[0] - c[0], p[1] - c[1]); }));
    for (const b of S.detect(img, S.calibrate(q, 1280, 720)).balls) { const t = balls.find(t => t.colour === b.colour), [x, y] = turn > 0 ? [b.x, b.y] : [W - b.x, L - b.y], d = t ? Math.hypot(t.x - x, t.y - y) : 1e9; if (d < 30) { hits++; off.push(d); } else wrong++; }
  }
  off.sort((a, b) => a - b);
  check(ends.length === 16 && Math.max(...ends) < 2, `from above the table is found too, corners within ${Math.max(...ends).toFixed(1)} px`);
  check(hits >= 0.95 * there && !wrong && off[off.length - 1] < 10, `and ${hits} of ${there} balls on it, ${wrong} wrong, at most ${off[off.length - 1].toFixed(0)} mm off`);
  check(S.findTop(Demo.render(Demo.broadcastCamera(1280, 720, view), Demo.scatter(Demo.random(3), 0), { seed: 3 })) === null, 'the camera behind the table is not taken for one above it');
}
for (const turn of [1, -1]) {
  // The broadcast goes from one camera to the other and back: the balls stay where they are.
  const balls = Demo.scatter(Demo.random(12), 0), less = balls.filter(b => b.colour !== 'three'), low = Demo.broadcastCamera(1280, 720, view), high = Demo.topCamera(1280, 720, { turn });
  const w = S.createWatcher(), worst = (r, list) => Math.max(...list.map(t => { const b = r.table.balls.find(b => b.colour === t.colour); return b ? Math.hypot(b.x - t.x, b.y - t.y) : 1e9; }));
  let t = 0, r; const show = (cam, list, n) => { const img = Demo.render(cam, list, { seed: 5 }); for (let i = 0; i < n; i++) r = w.look(img, t += 700); };
  show(low, balls, 7); const a = worst(r, balls), base = r.table.baulk;
  show(high, balls, 2); const b = worst(r, balls), main = r.main && S.isTopView(r.table.corners), same = r.table.baulk === base;
  show(high, less, 6); const c = worst(r, less), gone = r.table.balls.length === less.length;
  show(low, less, 2); const d = worst(r, less);
  check(main && same && Math.max(a, b, c, d) < 20, `${turn > 0 ? 'to a camera above and back' : 'the same with that one the other way round'}: balls at most ${Math.max(a, b, c, d).toFixed(0)} mm off`);
  check(gone && !S.isTopView(r.table.corners) && r.table.balls.length === less.length, 'and one potted meanwhile is gone in both');
  // Seen from above first, it is turned to fit once the other camera shows.
  const v = S.createWatcher(); let q; t = 0;
  for (const cam of [high, low, high]) { const img = Demo.render(cam, balls, { seed: 7 }); for (let i = 0; i < 6; i++) q = v.look(img, t += 700); }
  check(q.main && worst(q, balls) < 20, `and when that camera comes first, ${worst(q, balls).toFixed(0)} mm`);
}
{
  // Far away on light blue cloth most of the 8 mirrors the cloth, and only its middle is black.
  const cam = Demo.broadcastCamera(1280, 720, { ...view, zoom: 1.1 }), list = [{ colour: 'eight', x: 490, y: 2070 }, { colour: 'white', x: 760, y: 1300 }, { colour: 'six', x: 900, y: 1900 }];
  const img = Demo.render(cam, list, { seed: 5, cloth: [60, 165, 215] }), [u, v] = cam.project(490, 2070, R), r = cam.ballRadius(490, 2070);
  for (let y = Math.floor(v - r); y <= v + r; y++) for (let x = Math.floor(u - r); x <= u + r; x++) { const d = Math.hypot(x + 0.5 - u, y + 0.5 - v) / r; if (d < 1) { const k = 4 * (y * 1280 + x), c = d < 0.58 ? [18, 22, 48] : [4, 50, 104]; for (let i = 0; i < 3; i++) img.data[k + i] = c[i]; } }
  const got = S.detect(img, cam).balls;
  check(got.length === 3 && list.every(t => got.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 20)), `an 8 that mirrors the cloth is found far away (${got.map(b => b.colour).join()})`);
}
{
  // The cue ball against a 9 or a 10 on light blue cloth: white next to white.
  const cam = Demo.broadcastCamera(1280, 720, { back: 4000, up: 3000, zoom: 1.7 }), plain = S.calibrate(Demo.noseCorners(cam), 1280, 720), fit = { nine: 0, ten: 0 }; let wrong = 0;
  for (const colour of ['nine', 'ten']) for (const k of [0, 2, 3, 5, 7, 9]) {
    const a = k * Math.PI / 6, list = [{ colour, x: 600, y: 1500 }, { colour: 'white', x: 600 + 2.02 * R * Math.cos(a), y: 1500 + 2.02 * R * Math.sin(a) }, { colour: 'six', x: 900, y: 1900 }];
    const got = S.detect(Demo.render(cam, list, { seed: 20 + k, cloth: [60, 165, 215] }), plain, {}).balls, ok = t => got.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 30);
    if (list.every(ok)) fit[colour]++; wrong += got.filter(b => !list.some(t => t.colour === b.colour)).length;
  }
  check(fit.nine + fit.ten === 12 && !wrong, `the cue ball touching the 9 is told apart in ${fit.nine} of 6 directions, the 10 in ${fit.ten}, ${wrong} wrong`);
}
{
  // The 1 with the dark ring of its number and shade below it, next to a 9 with a white stripe: only in the
  // set made for television the stripe is black, and the purple 4 and the orange 5 tell that it is not that one.
  const cam = Demo.broadcastCamera(1280, 720, { back: 4000, up: 3000, zoom: 1.7 }), plain = S.calibrate(Demo.noseCorners(cam), 1280, 720), cloth = [60, 165, 215];
  const list = [['one', 820, 620], ['nine', 420, 1500, [240, 238, 226]], ['white', 640, 1900], ['four', 900, 1400, [118, 88, 170]], ['five', 300, 1000, [236, 112, 34]], ['seven', 700, 1100, [118, 60, 30]]].map(([colour, x, y, rgb]) => ({ colour, x, y, ...(rgb ? { rgb } : {}) }));
  for (const both of [true, false]) {
    const some = both ? list : list.filter(b => b.colour !== 'nine'), img = Demo.render(cam, some, { seed: 31, cloth }), [u, v] = cam.project(820, 620, R), r = cam.ballRadius(820, 620);
    for (let y = Math.floor(v - r); y <= v + r; y++) for (let x = Math.floor(u - r); x <= u + r; x++) { const a = (x + 0.5 - u) / r, b = (y + 0.5 - v) / r, d = Math.hypot(a - 0.5, b - 0.25); if (Math.hypot(a, b) < 0.95 && (d < 0.4 && d > 0.2 || b > 0.62)) { const k = 4 * (y * 1280 + x); img.data[k] = 34; img.data[k + 1] = 28; img.data[k + 2] = 22; } }
    const got = S.detect(img, plain, {}).balls, ok = some.every(t => got.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 40));
    check(ok && got.length === some.length, `a 1 with a dark number is no 9, ${both ? 'next to the 9' : 'nor on its own'} (${got.map(b => b.colour).join()})`);
  }
}
for (const top of [false, true]) {
  // The 10 on light blue cloth: under the shade a player lays over the top of the picture, with a cue
  // ball that mirrors the cloth and so is white and blue as well, and with letters over the cloth.
  const cam = top ? Demo.topCamera(1280, 720, {}) : Demo.broadcastCamera(1280, 720, { back: 4000, up: 3000, zoom: 1.7 }), list = [['white', 640, 1000], ['ten', 420, 2250], ['two', 900, 2150], ['six', 300, 1300], ['eight', 850, 600]].map(([colour, x, y]) => ({ colour, x, y, ...(colour === 'two' ? { rgb: [16, 52, 150] } : {}) }));
  if (top) for (const b of list) if (b.colour === 'ten') b.x = 130;
  const img = Demo.render(cam, list, { seed: 6, cloth: [60, 165, 215] }), d = img.data, paint = (x, y, c) => { for (let i = 0; i < 3; i++) d[4 * (y * 1280 + x) + i] = c[i]; };
  const [u, v] = cam.project(640, 1000, R), r = cam.ballRadius(640, 1000);
  for (let y = Math.floor(v - r); y <= v + r; y++) for (let x = Math.floor(u - r); x <= u + r; x++) if (Math.hypot(x + 0.5 - u, y + 0.5 - v) < 0.97 * r && y + 0.5 - v > 0.4 * r) paint(x, y, [62, 104, 140]);
  const [a, b] = cam.project(950, 1300, 0).map(Math.round);
  for (let n = 0; n < 5; n++) for (let y = -9; y < 9; y++) for (let x = 0; x < 11; x++) if (x < 3 || x > 7 || Math.abs(y) < 2) paint(a + n * 15 + x, b + y, [250, 250, 250]);
  const rows = [0, W].flatMap(x => [0, L].map(y => cam.project(x, y, 0)[1])), from = Math.min(...rows), to = from + 0.3 * (Math.max(...rows) - from);
  for (let y = 0; y < 720; y++) { const k = Math.min(1, 0.3 + 0.7 * Math.max(0, (y - from) / (to - from))); for (let x = 0; x < 1280; x++) for (let i = 0; i < 3; i++) d[4 * (y * 1280 + x) + i] *= k; }
  const got = S.detect(img, cam).balls, hit = list.filter(t => got.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 25));
  check(hit.length === 5 && got.length === 5, `the 10 under a player's shade${top ? ', from above' : ''}: ${hit.length} of 5 balls right, ${got.length - hit.length} wrong (${got.map(b => b.colour).join()})`);
}
check(S.findTable({ width: 640, height: 360, data: new Uint8ClampedArray(640 * 360 * 4).fill(128) }) === null, 'a plain picture has no table');
process.exitCode = failed ? 1 : 0;
