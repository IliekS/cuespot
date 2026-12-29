// Run with: node test/video.js
// Checks how frames in a row are turned into one steady table.
require('../src/camera.js'); require('../src/button.js'); require('../src/detect.js'); require('../src/tracker.js');
const fs = require('fs'), path = require('path'), S = globalThis.Snooker, { W, L, R } = S.TABLE;
let failed = 0;
const check = (ok, text) => { console.log((ok ? 'ok      ' : 'FAILED  ') + text); if (!ok) failed++; };
const reds = t => t.balls.filter(b => b.colour === 'red').length, has = (t, c) => t.balls.find(b => b.colour === c);

// A shadow looks like a blurred black ball, so once the black is potted a shadow elsewhere is not it.
for (const [far, text] of [[1300, 'a shadow far from where the black was is not taken for it'], [200, 'a blurred black close to where it was is followed']]) {
  const t = S.createTracker(), black = { colour: 'black', x: 889, y: 324 }, blur = { x: 889, y: 324 + far, like: { black: 1 } };
  let now = 0;
  for (let i = 0; i < 8; i++) t.update([black], () => 'clear', now += 60);
  const b = t.update([], () => 'clear', now += 130, () => [blur]).balls.find(b => b.colour === 'black');
  check(far > 1000 ? !b || b.y === 324 : b && b.y === blur.y, text);
}

// Tracker alone, on made-up balls.
{
  const all = [{ colour: 'red', x: 500, y: 500 }, { colour: 'red', x: 900, y: 900 }, { colour: 'blue', x: 889, y: 1784 }], t = S.createTracker(), never = () => 'hidden', always = () => 'clear';
  check(t.update(all, never).balls.length === 0, 'a ball seen once is not trusted yet');
  check(t.update(all, never).balls.length === 3, 'balls seen twice are shown');
  check(t.update(all.slice(1), never).balls.some(b => b.hidden && b.x === 500), 'a ball behind a player stays, marked hidden');
  check(!t.update(all, never).balls.some(b => b.hidden), 'it is normal again once seen');
  t.update(all.slice(1), always);
  check(t.update(all.slice(1), always).balls.length === 2, 'a potted ball goes when its place is empty cloth');
  // One look every 60 ms from here.
  const live = S.createTracker(), at = (x, y) => [all[1], { colour: 'blue', x, y }];
  let now = 0, r;
  const look = (balls, clear = always) => r = live.update(balls, clear, now += 60);
  for (let i = 0; i < 8; i++) look(at(889, 1784));
  const id = has(r, 'blue').id;
  let worst = 0, always1 = true;
  for (let i = 1; i <= 20; i++) { look(at(889, 1784 - 70 * i)); const b = has(r, 'blue'); always1 = always1 && !!b && b.id === id && b.moving && r.balls.length === 2; worst = Math.max(worst, b ? Math.abs(b.y - 1784 + 70 * i) : 999); }
  check(always1 && worst < 1, 'a rolling ball is followed on every look');
  look([all[1]]); look([all[1]]);
  check(!!has(r, 'blue'), 'a look or two without it does not make it vanish');
  look(at(889, 150)); look(at(889, 150));
  check(has(r, 'blue').y === 150 && r.balls.length === 2, 'and it is picked up again');
  for (let i = 0; i < 6; i++) look(at(889, 150));
  check(!has(r, 'blue').moving && !r.moving, 'it is at rest once it stops');
  for (let i = 1; i <= 30; i++) look(at(889 + 3 * i, 150));
  check(Math.abs(has(r, 'blue').x - 979) < 13, `slow rolling is followed too (${Math.abs(has(r, 'blue').x - 979).toFixed(0)} mm behind)`);
  for (let i = 0; i < 8; i++) look([all[1]]);
  check(!has(r, 'blue'), 'a ball rolling into a pocket goes');
  look([...at(300, 3000)]);
  check(!has(r, 'blue'), 'one stray sighting elsewhere is not enough');
  // A red passing close to another must not swap or duplicate it.
  const two = S.createTracker(); let n = 0, counts = [];
  for (let i = 0; i < 40; i++) { const q = two.update([{ colour: 'red', x: 900, y: 1000 }, { colour: 'red', x: 960, y: i < 8 ? 400 : 400 + 45 * (i - 8) }], always, n += 60); if (i > 6) counts.push(q.balls.length); }
  check(counts.every(c => c === 2), 'a red rolling past another leaves two reds');
}
{
  // The cue covers the place the white was struck from, so nothing there looks clear.
  const t = S.createTracker(), at = (colour, x, y) => ({ colour, x, y }), has = r => r.balls.find(b => b.colour === 'white');
  let now = 0, r;
  const see = (balls, dt = 60) => r = t.update(balls, () => 'hidden', now += dt);
  for (let i = 0; i < 6; i++) see([at('white', 900, 2800)]);
  see([at('white', 910, 2500)]); see([at('white', 920, 2200)]);
  check(has(r).y === 2200 && has(r).moving, 'a struck white is followed though the cue covers its old place');
  // Behind a hand, with something pale jumping about nearby, the white stays put.
  const u = S.createTracker(); now = 0;
  for (let i = 0; i < 6; i++) u.update([at('white', 900, 2800)], () => 'hidden', now += 60);
  for (const [x, y] of [[1000, 2900], [930, 2990], [1020, 2920]]) r = u.update([at('white', x, y)], () => 'hidden', now += 60);
  check(has(r).x === 900, 'something pale beside it is not taken for the white');
  // After a cut every red may lie elsewhere; with 15 in view none is hidden.
  const v = S.createTracker(), reds = d => Array.from({ length: 15 }, (_, i) => at('red', 200 + (i % 5) * 200 + d * (i % 3), 600 + Math.floor(i / 5) * 300 + d));
  now = 0;
  for (let i = 0; i < 6; i++) v.update(reds(0), () => 'hidden', now += 60);
  r = v.update(reds(120), () => 'hidden', now += 1500);
  check(r.balls.length === 15 && reds(120).every(b => r.balls.some(q => q.x === b.x && q.y === b.y)), 'after a cut all 15 reds take their new places');
}

const { readPng, dir } = require('./real.js'), still = n => readPng(path.join(dir, n + '.png'));
const names = fs.readdirSync(dir).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const corners = names.map(n => { const g = still(n), c = S.findTable(g); return [n, !!c && S.isMainView(c, g.width, g.height)]; });
check(corners.every(c => c[1]), `all ${names.length} main camera stills are accepted ${corners.filter(c => !c[1]).map(c => c[0])}`);

// The Wuhan final: end of one frame, a full rack, then the break.
{
  const w = S.createWatcher(), look = n => w.look(still(n));
  look('wuhanfinal-b');
  let r = look('wuhanfinal-b');
  check(r.main && r.table.balls.length === 8 && !r.table.shift, `end of the frame: ${r.table.balls.length} balls`);
  look('wuhanfinal-rack'); r = look('wuhanfinal-rack');
  check(reds(r.table) === 15 && r.table.balls.length === 22, `new frame: ${reds(r.table)} reds, ${r.table.balls.length} balls`);
  check(!!r.table.shift, 'the full rack calibrated it');
  const g = has(r.table, 'green'), s = S.spots('far').green;
  check(Math.hypot(g.x - s[0], g.y - s[1]) < 8, `the green is ${Math.hypot(g.x - s[0], g.y - s[1]).toFixed(1)} mm from its spot`);
  look('wuhanfinal-a'); look('wuhanfinal-a'); r = look('wuhanfinal-a');
  check(reds(r.table) === 15 && r.table.balls.length === 22, `after the break: ${reds(r.table)} reds, ${r.table.balls.length} balls`);
}

// One table position for the whole video.
{
  const w = S.createWatcher(), rackPic = still('wuhanfinal-rack'), b = still('wuhanfinal-b'), a = still('wuhanfinal-a');
  const far = (p, q) => Math.max(...p.map((c, i) => Math.hypot(c[0] - q[i][0], c[1] - q[i][1])));
  let r = w.look(rackPic); const fixed = r.table.corners;
  check(r.locked, 'a full rack fixes the table position at once');
  r = w.look(b);
  check(r.main && far(r.table.corners, fixed) === 0, 'later pictures do not move it');
  r = w.look(still('saudi2025-a'));
  check(!r.main && far(r.table.corners, fixed) === 0, 'a different camera view is ignored');
  w.look(rackPic); w.look(rackPic);
  const { width, height } = rackPic, moved = fixed.map(([x, y], i) => [(x + (i ? 0 : 6)) / width, y / height]);
  w.setCorners(moved); r = w.look(rackPic);
  check(r.main && r.byHand && Math.abs(r.table.corners[0][0] - fixed[0][0] - 6) < 0.01, 'a corner moved by hand is used');
  const g = has(r.table, 'green'), s = S.spots('far').green, off = g ? Math.hypot(g.x - s[0], g.y - s[1]) : 999;
  check(r.table.balls.length === 22 && off < 10, `the balls are kept and the rack still corrects them (green ${off.toFixed(1)} mm off)`);
  r = w.look(a);
  check(r.main && Math.abs(r.table.corners[0][0] - fixed[0][0] - 6) < 0.01, 'it stays where it was put');
  w.setCorners(null); r = w.look(a);
  check(r.main && !r.byHand && far(r.table.corners, fixed) < width * 0.005, 'finding the table again starts afresh');
  // Set by hand before anything was found, in a picture of another size.
  const h = S.createWatcher(moved); h.look(b); r = h.look(b);
  check(r.main && r.byHand && r.table.balls.length === 8, `corners set by hand from the start: ${r.table.balls.length} balls`);
}

// Quick looks, which only follow what changed, must agree with looking at everything.
{
  const pic = still('wuhanfinal-a'), { width, height } = pic, cam = S.calibrate(S.findTable(pic), width, height), memory = {};
  const first = S.detect(pic, cam, memory), blue = first.balls.find(b => b.colour === 'blue');
  let r = S.detect(pic, cam, memory);
  check(!r.full && r.changed === 0 && r.balls.length === first.balls.length, 'an unchanged picture needs no work');
  // Slide the blue 300 mm towards baulk, and paint cloth where it was.
  const [u, v] = cam.project(blue.x, blue.y, R), [u2, v2] = cam.project(blue.x, blue.y + 300, R), q = Math.ceil(cam.ballRadius(blue.x, blue.y) * 1.6), next = { width, height, data: pic.data.slice() };
  const at = (x, y) => 4 * (Math.round(y) * width + Math.round(x));
  for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) for (let c = 0; c < 3; c++) {
    next.data[at(u2 + x, v2 + y) + c] = pic.data[at(u + x, v + y) + c];
    next.data[at(u + x, v + y) + c] = pic.data[at(u + x + 3 * q, v + y) + c];
  }
  const t = performance.now(); r = S.detect(next, cam, memory); const ms = performance.now() - t, all = S.detect(next, cam);
  const b1 = r.balls.find(b => b.colour === 'blue'), b2 = all.balls.find(b => b.colour === 'blue');
  check(!r.full && b1 && b2 && Math.hypot(b1.x - b2.x, b1.y - b2.y) < 5 && b1.y > blue.y + 200, `a moved ball is followed by a quick look (${ms.toFixed(0)} ms)`);
  check(r.balls.length === first.balls.length, 'and the other balls stay as they were');
  const dim = { width, height, data: pic.data.map((x, i) => i % 4 === 3 ? x : x * 0.8) };
  check(S.detect(dim, cam, memory).full, 'a change of lighting makes it look at everything again');
}
// A potted ball must leave the table soon, also where the cloth is dark or a player stands.
{
  const t = S.createTracker(), roll = why => { let now = 0, r; for (let i = 0; i < 26; i++) r = t.update(i < 20 ? [{ colour: 'red', x: 900 + 60 * Math.max(0, i - 8), y: 900 - 60 * Math.max(0, i - 8) }] : [], why, now += 60); return ms => { while (ms > 0) { r = t.update([], why, now += 60); ms -= 60; } return r.balls.length; }; };
  let after = roll(() => 'gone');
  check(after(0) === 1 && after(400) === 0, 'a ball that is neither seen nor hidden goes');
  t.reset(); after = roll(() => 'hidden');
  check(after(600) === 1 && after(700) === 0, 'one that rolled into a pocket behind a player goes too');
  t.reset(); after = roll(() => 'there');
  check(after(3000) === 1, 'one that still shows its colour stays');

  // A real ball rolled into all six pockets, painted on real pictures. Once the green is
  // potted, no patch of cloth or shadow may be taken for it either.
  const count = (t, colour) => t.balls.filter(b => b.colour === colour).length;
  for (const [name, colour] of [['wuhanfinal-b', 'red'], ['worlds2026-a', 'red'], ['wuhan2026-a', 'green'], ['players2025-a', 'green']]) {
    const pic = still(name), { width: w, height: h } = pic, corners = S.findTable(pic), cam = S.calibrate(corners, w, h), all = S.detect(pic, cam).balls;
    const b = all.find(b => b.colour === colour && b.y > 400 && !all.some(o => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 200)), at = (x, y) => 4 * (Math.round(y) * w + Math.round(x));
    const [u, v] = cam.project(b.x, b.y, R), r = cam.ballRadius(b.x, b.y), q = Math.ceil(2 * r), side = b.x < W / 2 ? 2.2 * q : -2.2 * q, bare = { width: w, height: h, data: pic.data.slice() };
    for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) for (let c = 0; c < 3; c++) bare.data[at(u + x, v + y) + c] = pic.data[at(u + x + side, v + y) + c];
    const paint = (x, y) => {
      const [a, e] = cam.project(x, y, R), s = cam.ballRadius(x, y), f = { width: w, height: h, data: bare.data.slice() };
      for (let j = -Math.ceil(s); j <= s; j++) for (let i = -Math.ceil(s); i <= s; i++) if (i * i + j * j < s * s) for (let c = 0; c < 3; c++) f.data[at(a + i, e + j) + c] = pic.data[at(u + i * r / s, v + j * r / s) + c];
      return f;
    };
    const stays = [];
    for (const px of [-15, W + 15]) for (const py of [-15, L / 2, L + 15]) {
      const watcher = S.createWatcher(corners.map(([x, y]) => [x / w, y / h])), steps = Math.ceil(Math.hypot(px - b.x, py - b.y) / 170);
      let now = 0, last;
      for (let i = 0; i < 4; i++) watcher.look(pic, now += 150);
      for (let i = 1; i <= steps; i++) {
        const x = b.x + (px - b.x) * i / steps, y = b.y + (py - b.y) * i / steps;
        if (x > 5 && x < W - 5 && y > 5 && y < L - 5) watcher.look(paint(x, y), now += 100);
      }
      for (let i = 0; i < 10; i++) last = watcher.look(bare, now += 200);
      if (count(last.table, colour) >= count({ balls: all }, colour)) stays.push(`${px < 0 ? 'left' : 'right'} ${Math.round(py)}`);
    }
    check(!stays.length, `${name}: a ${colour} potted in any pocket is off the table within 2 s ${stays}`);
  }
}
// A fast ball is only a smear in the picture, but must be followed all the same.
{
  const pic = still('worlds2026-a'), { width: w, height: h } = pic, corners = S.findTable(pic), cam = S.calibrate(corners, w, h), all = S.detect(pic, cam).balls, at = (x, y) => 4 * (Math.floor(y) * w + Math.floor(x));
  for (const colour of ['red', 'brown', 'black']) {
    const free = (x, y, b) => x > 120 && x < W - 120 && y > 150 && y < L - 200 && !all.some(o => o !== b && Math.hypot(o.x - x, o.y - y) < 140);
    let best = { d: 0 };
    for (const b of all.filter(b => b.colour === colour && free(b.x, b.y, b))) for (let a = 0; a < 6.28; a += 0.26) { let d = 0; while (d < 1000 && free(b.x + d * Math.cos(a), b.y + d * Math.sin(a), b)) d += 20; if (d > best.d) best = { b, a, d }; }
    const { b, a, d } = best, [u, v] = cam.project(b.x, b.y, R), r = cam.ballRadius(b.x, b.y), bare = pic.data.slice(), q = Math.ceil(1.9 * r);
    const side = [3 * r, -3 * r].find(s => !all.some(o => { const [ou, ov] = cam.project(o.x, o.y, R); return o !== b && Math.hypot(ou - u - s, ov - v) < 2.5 * r; }));
    for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) for (let c = 0; c < 3; c++) bare[at(u + x, v + y) + c] = pic.data[at(u + x + side, v + y) + c];
    const watcher = S.createWatcher(corners.map(([x, y]) => [x / w, y / h]));
    let now = 0, looks = 0, found = 0, first;
    for (let i = 0; i < 4; i++) first = watcher.look(pic, now += 300);
    const id = first.table.balls.find(k => k.colour === colour && Math.hypot(k.x - b.x, k.y - b.y) < 30).id;
    // 3 mm per ms, seen every 80 ms by a camera whose shutter is open for 20.
    for (let s = 240; s < d; s += 240) {
      const sum = new Float32Array(w * h * 4), hits = new Uint8Array(w * h), data = bare.slice(), N = 14;
      for (let n = 0; n < N; n++) {
        const e = s + 60 * (n / (N - 1) - 0.5), [pu, pv] = cam.project(b.x + e * Math.cos(a), b.y + e * Math.sin(a), R), z = cam.ballRadius(b.x + e * Math.cos(a), b.y + e * Math.sin(a));
        for (let y = Math.floor(pv - z); y <= pv + z; y++) for (let x = Math.floor(pu - z); x <= pu + z; x++) {
          const i = x + 0.5 - pu, j = y + 0.5 - pv, k = at(x, y);
          if (i * i + j * j < z * z) { hits[k / 4]++; for (let c = 0; c < 3; c++) sum[k + c] += pic.data[at(u + i * r / z, v + j * r / z) + c]; }
        }
      }
      for (let k = 0; k < w * h; k++) if (hits[k]) for (let c = 0; c < 3; c++) data[4 * k + c] = (sum[4 * k + c] + bare[4 * k + c] * (N - hits[k])) / N;
      const k = watcher.look({ width: w, height: h, data }, now += 80).table.balls.find(k => k.id === id);
      looks++; if (k && Math.hypot(k.x - b.x - s * Math.cos(a), k.y - b.y - s * Math.sin(a)) < 45) found++;
    }
    check(looks > 1 && found === looks, `a fast, smeared ${colour} is followed (${found} of ${looks} looks)`);
  }
}
// YouTube's pause screen: a play button and a progress bar over the picture, whose share of
// it depends on the window. Nothing on the table may change, whatever the size.
{
  const draw = (pic, r, play) => {
    const { width: w, height: h } = pic, data = pic.data.slice(), k = r / 28, bar = h - 74 * k, knob = 0.45 * w;
    const paint = (x, y, colour, much) => { for (let c = 0; c < 3; c++) { const i = 4 * (y * w + x) + c; data[i] += (colour[c] - data[i]) * much; } };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5 - w / 2) / r, v = (y + 0.5 - h / 2) / r, d = Math.hypot(u, v) * r;
      if (d < r + 1) paint(x, y, [0, 0, 0], 0.3 * Math.min(1, (r + 1 - d) / 2));
      if (play ? u > -0.36 && Math.abs(v) < 0.585 * (0.46 - u) : Math.abs(v) < 0.48 && Math.abs(u) > 0.13 && Math.abs(u) < 0.36) paint(x, y, [255, 255, 255], 1);
      if (Math.hypot(x - knob, y - bar) < 6 * k || (Math.abs(y - bar) < 2 * k && x > 26 * k && x < knob)) paint(x, y, [255, 0, 51], 1);
      else if (Math.abs(y - bar) < 2 * k && x >= knob && x < w - 26 * k) paint(x, y, [255, 255, 255], 0.4);
    }
    return { width: w, height: h, data };
  };
  for (const name of ['wuhanfinal-b', 'worlds2026-a']) for (const css of [500, 900, 1700]) {
    const pic = still(name), r = 28 * pic.width / css, w = S.createWatcher();
    check(!S.liftButton(pic).button, `${name}: no button is seen where there is none`);
    let now = 0, a, b;
    for (let i = 0; i < 4; i++) a = w.look(pic, now += 400).table.balls;
    const paused = draw(pic, r, true), playing = draw(pic, r, false), found = S.liftButton(paused).button;
    check(found && Math.abs(found.r / r - 1) < 0.08, `a player ${css} wide: the play button is found and measured`);
    for (let i = 0; i < 30; i++) b = w.look(paused, now += 500, true).table.balls;
    const same = () => a.length === b.length && a.every(p => b.some(q => p.colour === q.colour && !q.hidden && Math.hypot(p.x - q.x, p.y - q.y) < 12));
    check(same(), `paused for 15 s, all ${a.length} balls stay where they were (${b.length} now)`);
    for (let i = 0; i < 6; i++) b = w.look(playing, now += 500).table.balls;
    check(same(), `and while the pause button fades after playing on (${b.length} now)`);
  }
  // A ball behind someone is not forgotten either, however long the pause.
  const t = S.createTracker(), ball = [{ colour: 'blue', x: 889, y: 1784 }];
  let now = 0;
  for (let i = 0; i < 4; i++) t.update(ball, () => 'hidden', now += 200);
  for (let i = 0; i < 60; i++) t.update([], () => 'hidden', now += 500, () => [], true);
  check(t.update([], () => 'hidden', now += 100).balls.length === 1, 'a hidden ball outlasts a long pause');
}
process.exitCode = failed ? 1 : 0;
