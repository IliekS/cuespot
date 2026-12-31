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
check(off[off.length >> 1] < 15 && off[Math.floor(off.length * 0.95)] < 35, `positions: ${off[off.length >> 1].toFixed(0)} mm off in the middle, ${off[Math.floor(off.length * 0.95)].toFixed(0)} mm for the worst twentieth`);

{
  // A few looks at the same table, a potted ball, then another camera.
  const cam = Demo.broadcastCamera(1280, 720, view), balls = Demo.scatter(Demo.random(9), 0), full = Demo.render(cam, balls, { seed: 5 }), less = Demo.render(cam, balls.filter(b => b.colour !== 'three'), { seed: 6 });
  const other = { width: 1280, height: 720, data: new Uint8ClampedArray(1280 * 720 * 4).map((_, i) => i % 4 === 3 ? 255 : (i * 7919) % 90) };
  const w = S.createWatcher(); let r;
  for (let i = 1; i <= 8; i++) r = w.look(full, i * 700);
  check(r.main && r.locked && r.table.balls.length === 10, `a few looks make one steady table (${r.table && r.table.balls.length} balls, ${r.locked ? 'fixed' : 'not fixed'})`);
  for (let i = 9; i <= 14; i++) r = w.look(less, i * 700);
  check(r.table.balls.length === 9 && !r.table.balls.some(b => b.colour === 'three'), 'a potted ball goes');
  // A player in a dark shirt with a red and a white patch leans in over the near left, then goes.
  const at = r.table.balls.map(b => `${b.colour} ${b.x.toFixed()} ${b.y.toFixed()}`).join(), leaning = { ...less, data: less.data.slice() };
  for (let v = 330; v < 720; v++) for (let u = 330; u < 640; u++) if (Math.hypot(u - 440, (v - 640) * 0.6) < 150) { const k = 4 * (v * 1280 + u), c = Math.hypot(u - 480, v - 520) < 12 ? [200, 30, 40] : Math.hypot(u - 420, v - 480) < 12 ? [240, 240, 235] : [25, 25, 30]; for (let i = 0; i < 3; i++) leaning.data[k + i] = c[i]; }
  let same = true;
  for (let i = 15; i <= 24; i++) { r = w.look(leaning, i * 700); same = same && r.main && r.blocked && r.table.balls.map(b => `${b.colour} ${b.x.toFixed()} ${b.y.toFixed()}`).join() === at; }
  check(same, 'with a player over the table the last clear balls are kept');
  for (let i = 25; i <= 27; i++) r = w.look(less, i * 700);
  check(!r.blocked && r.table.balls.length === 9, 'and read again once the player has gone');
  r = w.look(other, 28 * 700);
  check(!r.main && r.table.balls.length === 9, 'another camera is ignored and the last table kept');
}
{
  // Against the far cushion, which is in shade, and then the 3 or the 4 without the other.
  const cam = Demo.broadcastCamera(1280, 720, view), names = S.COLOURS, row = names.map((colour, i) => ({ colour, x: 110 + i * 116, y: L - R - 1 }));
  const shade = img => { for (let v = 0; v < 720; v++) for (let u = 0; u < 1280; u++) { const [x, y] = cam.unproject(u + 0.5, v + 0.5, 0), k = 4 * (v * 1280 + u), d = img.data; if (y > L + 2 && y < L + 48 && x > 0 && x < W && Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]) < 45 && d[k] > 90 && d[k] < 190) for (let c = 0; c < 3; c++) d[k + c] *= 0.3; } return img; };
  const plain = S.calibrate(Demo.noseCorners(cam), 1280, 720), memory = {}, right = (r, all) => all.filter(t => r.balls.some(b => b.colour === t.colour && Math.hypot(b.x - t.x, b.y - t.y) < 60)).length;
  const a = S.detect(shade(Demo.render(cam, row, { seed: 3 })), plain, memory);
  check(right(a, row) === 10 && a.balls.length === 10, `${right(a, row)} of 10 balls against the far cushion, ${a.balls.length - right(a, row)} wrong`);
  for (const gone of ['three', 'four']) { const some = row.filter(b => b.colour !== gone), r = S.detect(shade(Demo.render(cam, some, { seed: 4 })), plain, memory); check(right(r, some) === 9 && r.balls.length === 9, `the ${gone === 'three' ? 4 : 3} keeps its number without the ${gone === 'three' ? 3 : 4}`); }
}
check(S.findTable({ width: 640, height: 360, data: new Uint8ClampedArray(640 * 360 * 4).fill(128) }) === null, 'a plain picture has no table');
process.exitCode = failed ? 1 : 0;
