// Turns the separate looks at a video into steady motion. The table is shown a moment late,
// so that there is nearly always a later look to move towards: what is drawn lies between
// two places where a ball was really seen, at the time the picture itself was taken.
(function (root) {
  'use strict';
  const S = root.Snooker;
  const JUMP = 900;     // mm between two looks: further than this is a cut, not a roll
  const LONGEST = 350;  // ms: never show the table later than this
  const FIRST = 150;    // ms: how late to begin with
  const EASE = 70;      // ms in which a correction is worked in
  const KEEP = 1000;    // ms of looks to remember

  function createMotion() {
    let tracks = new Map(), late = FIRST, wanted = FIRST, needs = [], rolling = false, clock = null, drawn = null, last = null;

    // A look as it is drawn: a little closer to the line between its neighbours, which takes
    // out the errors of measuring. `turn`: it was struck there or hit something, so leave it.
    function node(s, i) {
      const b = s[i], a = s[i - 1], c = s[i + 1];
      if (!a || !c) return { t: b.t, x: b.x, y: b.y, turn: true };
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, p = Math.hypot(ux, uy), q = Math.hypot(vx, vy);
      const before = p / (b.t - a.t), after = q / (c.t - b.t);
      const turn = p + q > 24 && (Math.max(before, after) > 2.5 * Math.min(before, after) || ux * vx + uy * vy < 0.85 * p * q);
      if (turn) return { t: b.t, x: b.x, y: b.y, turn };
      const k = (b.t - a.t) / (c.t - a.t);
      return { t: b.t, x: b.x + (a.x + (c.x - a.x) * k - b.x) / 2, y: b.y + (a.y + (c.y - a.y) * k - b.y) / 2, turn };
    }
    // Where the looks put a ball at time t.
    function path(s, t) {
      let i = s.length - 1;
      if (t >= s[i].t) return [s[i].x, s[i].y];
      while (i > 0 && s[i].t > t) i--;
      if (t <= s[i].t) return [s[i].x, s[i].y];
      const a = node(s, i), b = node(s, i + 1), h = b.t - a.t, k = (t - a.t) / h;
      const cx = b.x - a.x, cy = b.y - a.y, far = Math.hypot(cx, cy);
      // Through each look at an even speed, unless the ball turned there.
      const pass = (j, n) => {
        if (n.turn) return [cx, cy];
        const p = s[j - 1], q = s[j + 1], f = h / (q.t - p.t), x = (q.x - p.x) * f, y = (q.y - p.y) * f, l = Math.hypot(x, y), m = l > 1.5 * far ? 1.5 * far / l : 1;
        return [x * m, y * m];
      };
      const [ax, ay] = pass(i, a), [bx, by] = pass(i + 1, b), k2 = k * k, k3 = k2 * k;
      const at = (p, m, q, n) => (2 * k3 - 3 * k2 + 1) * p + (k3 - 2 * k2 + k) * m + (3 * k2 - 2 * k3) * q + (k3 - k2) * n;
      return [at(a.x, ax, b.x, bx), at(a.y, ay, b.y, by)];
    }
    const slack = (k, t) => Math.exp(-(t - k.since) / EASE);
    function place(k, t) { const [x, y] = path(k.s, t), e = slack(k, t); return [x + k.ex * e, y + k.ey * e]; }

    // balls: what the tracker says, seen in a picture taken at `time`; `now` is when that is known.
    function look(balls, time, now) {
      if (last !== null && time <= last) time = last + 1;
      // Late enough for all but the slowest of the last dozen looks to come in time. A table
      // at rest is looked at less often, which says nothing about how fast it can be.
      const rolls = balls.some(b => b.moving);
      if (rolls && rolling && now - last < 1000) {
        needs.push(now - last + 20); if (needs.length > 12) needs.shift();
        wanted = Math.min(LONGEST, needs.slice().sort((a, b) => b - a)[Math.min(1, needs.length - 1)]);
      }
      rolling = rolls;
      if (!at(now).busy) late = wanted;           // nobody sees the time change while nothing moves
      last = time;
      const t = advance(now), next = new Map();
      for (const b of balls) {
        const k = tracks.get(b.id);
        if (!k) { next.set(b.id, { s: [{ t: time, x: b.x, y: b.y }], ex: 0, ey: 0, since: t }); continue; }
        next.set(b.id, k);
        if (b.seen === false) continue;           // not seen this time: wait for where it comes out
        const end = k.s[k.s.length - 1], far = Math.hypot(b.x - end.x, b.y - end.y);
        if (far > JUMP) { Object.assign(k, { s: [{ t: time, x: b.x, y: b.y }], ex: 0, ey: 0 }); continue; }
        const was = place(k, t);
        k.s.push({ t: time, x: b.x, y: b.y });
        while (k.s.length > 4 && k.s[2].t < t - KEEP) k.s.shift();
        // The new look may change where the ball should be this moment. Work that in, no jump.
        const is = path(k.s, t);
        k.ex = was[0] - is[0]; k.ey = was[1] - is[1]; k.since = t;
      }
      tracks = next;
    }
    // The time of the picture shown at `now`. It runs a little fast or slow to stay `late`.
    function advance(now) {
      if (clock !== null) {
        const dt = Math.max(0, now - clock), miss = wanted - late;
        late += Math.max(-0.1 * dt, Math.min(0.25 * dt, miss));
      }
      clock = clock === null ? now : Math.max(clock, now);
      drawn = Math.max(drawn === null ? -Infinity : drawn, clock - late);
      return drawn;
    }
    // Where each ball is to be drawn at `now`, by id, and whether that still changes.
    function at(now) {
      const t = advance(now), spots = new Map();
      let busy = false;
      for (const [id, k] of tracks) {
        spots.set(id, place(k, t));
        const n = k.s.length, a = k.s[n - 2], b = k.s[n - 1];
        if ((a && t < b.t && Math.hypot(a.x - b.x, a.y - b.y) > 0.05) || Math.hypot(k.ex, k.ey) * slack(k, t) > 0.05 ||
          k.s.some((q, i) => i && q.t > t && Math.hypot(q.x - k.s[i - 1].x, q.y - k.s[i - 1].y) > 0.05)) busy = true;
      }
      return { spots, busy };
    }
    return {
      look, at,
      late: () => late,
      reset() { tracks = new Map(); late = wanted = FIRST; needs = []; rolling = false; clock = drawn = last = null; },
    };
  }
  S.createMotion = createMotion;
})(globalThis);
