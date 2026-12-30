// Run with: node test/motion.js
// Checks that balls move evenly on the page, although looks at the video come at uneven
// times and are a few mm off. Made-up shots go through the tracker as in a real match.
require('../src/camera.js'); require('../src/tracker.js'); require('../src/motion.js');
const S = globalThis.Snooker, { W, L, R } = S.TABLE;
let failed = 0;
const check = (ok, text) => { console.log((ok ? 'ok      ' : 'FAILED  ') + text); if (!ok) failed++; };

// A ball struck at 500 ms that slows down evenly and comes off the cushions.
const fold = (p, lo, hi) => { const s = hi - lo, q = (((p - lo) % (2 * s)) + 2 * s) % (2 * s); return lo + (q > s ? 2 * s - q : q); };
function shot(speed, angle) {
  const slow = 0.00025, end = speed / slow;       // mm per ms, and how much of that is lost each ms
  return { end: 500 + end, at(t) { const q = Math.max(0, Math.min(end, t - 500)), d = speed * q - slow * q * q / 2; return [fold(700 + d * Math.cos(angle), R, W - R), fold(900 + d * Math.sin(angle), R, L - R)]; } };
}

// How the ball is drawn 60 times a second. `make` turns looks into motion.
function run(speed, angle, seed, make) {
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, noise = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7 * 2.5;
  const s = shot(speed, angle), tracker = S.createTracker(), m = make(), looks = [];
  // Pictures come 30 times a second; each look takes 25 to 85 ms and the next one starts after it.
  for (let now = 0; now < s.end + 1500;) {
    const taken = Math.floor((now - 12) / 33.4) * 33.4, done = now + 25 + 60 * rnd() ** 2;
    // A 25 pictures a second video, captured 30 times a second: what shows may be 40 ms old.
    const [x, y] = s.at(Math.floor(taken / 40) * 40), still = taken < 500 || taken > s.end;
    looks.push({ taken, read: now, done, ball: { colour: 'white', x: x + (still ? 0 : noise()), y: y + (still ? 0 : noise()) } });
    now = Math.max(done + 6, taken + 33.4 + 12);
  }
  const drawn = [];
  let i = 0;
  for (let now = 0; now < s.end + 1200; now += 1000 / 60) {
    while (i < looks.length && looks[i].done <= now) { const q = looks[i++]; m.look(tracker.update([q.ball], () => 'clear', m.stamp(q)).balls, m.stamp(q), q.done); }
    const p = m.at(now); if (p) drawn.push([now, ...p]);
  }
  return { s, drawn };
}
// Uneven: how much the step from one drawn picture to the next changes, beyond what the ball itself does.
function judge({ s, drawn }) {
  let late = 0, best = Infinity;
  for (let d = 0; d < 400; d += 5) { const e = drawn.reduce((a, [t, x, y]) => { const [u, v] = s.at(t - d); return a + Math.hypot(x - u, y - v); }, 0); if (e < best) { best = e; late = d; } }
  const step = i => Math.hypot(drawn[i][1] - drawn[i - 1][1], drawn[i][2] - drawn[i - 1][2]);
  let n = 0, sum = 0, stalls = 0, jumps = 0, off = 0;
  for (let i = 2; i < drawn.length; i++) {
    const a = s.at(drawn[i][0] - late), b = s.at(drawn[i - 1][0] - late), want = Math.hypot(a[0] - b[0], a[1] - b[1]), got = step(i);
    off = Math.max(off, Math.hypot(drawn[i][1] - a[0], drawn[i][2] - a[1]));
    if (want < 0.5) continue;
    n++; sum += Math.abs(got - step(i - 1)); if (got < 0.3 * want) stalls++; if (got > 2 * want) jumps++;
  }
  const last = drawn[drawn.length - 1], end = s.at(1e9);
  return { late, uneven: sum / n, stalls: 100 * stalls / n, jumps: 100 * jumps / n, off, rest: Math.hypot(last[1] - end[0], last[2] - end[1]) };
}
const ours = () => { const m = S.createMotion(); return { stamp: q => q.taken, look: m.look, at(now) { return [...m.at(now).spots.values()][0]; } }; };
if (require.main !== module) { module.exports = { run, judge }; return; }

const all = [];
for (const speed of [0.3, 0.8, 1.6, 2.5]) {
  const got = [1, 2, 3, 4, 5, 6].map(i => judge(run(speed, 0.4 + i, i * 97, ours))), most = k => Math.max(...got.map(g => g[k])), mean = k => got.reduce((a, g) => a + g[k], 0) / got.length;
  all.push(...got);
  check(mean('stalls') < 3 && mean('jumps') < 3, `a ball struck at ${speed} m/s moves evenly: ${mean('stalls').toFixed(1)}% stalls, ${mean('jumps').toFixed(1)}% jumps, step changes ${mean('uneven').toFixed(2)} mm`);
  check(most('rest') < 6, `and stops where it lies (${most('rest').toFixed(1)} mm off)`);
}
check(Math.max(...all.map(g => g.late)) < 350, `it is shown ${Math.max(...all.map(g => g.late))} ms late at most`);
{
  const m = S.createMotion(), b = (x, id = 1) => [{ id, x, y: 500, seen: true }];
  for (let t = 0; t < 600; t += 60) m.look(b(500), t, t + 40);
  check(!m.at(900).busy, 'a table at rest needs no drawing');
  m.look(b(1700), 960, 1000);
  check(m.at(1001).spots.get(1)[0] === 1700, 'after a cut the ball is at its new place at once');
}
console.log(failed ? `${failed} FAILED` : 'all ok');
process.exitCode = failed ? 1 : 0;
