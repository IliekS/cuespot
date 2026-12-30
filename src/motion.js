// Turns the separate looks at a video into steady motion. Each look is a few mm off, and up to
// a picture of the video early or late, so a ball drawn from look to look would stutter.
// Instead the table is shown a moment late, and each ball where a smooth line through all the
// looks just before and after that moment has it. The line breaks where a ball was struck or
// hit something, so that it still turns sharply there.
(function (root) {
  'use strict';
  const S = root.Snooker;
  const JUMP = 900;     // mm between two looks: further than this is a cut, not a roll
  const REACH = 190;    // ms before and after a moment whose looks count for it
  const FIRST = 300, LONGEST = 480;   // ms: how late to begin with, and at most
  const EASE = 110;     // ms in which a correction is worked in
  const KEEP = 1200;    // ms of looks to remember
  const SIDE = 230;     // ms of looks on either side to tell whether a ball turned

  // The straight, even motion nearest to some looks: where at time t, and how fast.
  function line(s, t, weight) {
    let n = 0, a = 0, b = 0, x = 0, y = 0, u = 0, v = 0;
    for (const p of s) { const w = weight ? weight(p) : 1, d = p.t - t; n += w; a += w * d; b += w * d * d; x += w * p.x; y += w * p.y; u += w * d * p.x; v += w * d * p.y; }
    const det = n * b - a * a;
    if (!(n > 0)) return null;
    if (det < 1e-6 * n * n) return { x: x / n, y: y / n, vx: 0, vy: 0 };
    return { x: (b * x - a * u) / det, y: (b * y - a * v) / det, vx: (n * u - a * x) / det, vy: (n * v - a * y) / det };
  }

  // Where a ball was struck, bounced or was stopped: [{ t, x, y }].
  function turnsOf(s) {
    const found = [];
    for (let i = 1; i + 2 < s.length; i++) {
      const a = s.slice(Math.max(0, i - 4), i + 1).filter(p => s[i].t - p.t < SIDE), b = s.slice(i + 1, i + 6).filter(p => p.t - s[i + 1].t < SIDE);
      if (a.length < 2 || b.length < 2) continue;
      const mid = (s[i].t + s[i + 1].t) / 2, p = line(a, mid), q = line(b, mid), dx = q.vx - p.vx, dy = q.vy - p.vy, dv = Math.hypot(dx, dy);
      const fast = Math.max(Math.hypot(p.vx, p.vy), Math.hypot(q.vx, q.vy));
      if (dv < 0.12 + 0.35 * fast) continue;
      // Where the two motions meet.
      const off = Math.max(s[i - 1].t - mid, Math.min(s[Math.min(s.length - 1, i + 2)].t - mid, -((q.x - p.x) * dx + (q.y - p.y) * dy) / (dv * dv)));
      const gap = Math.hypot(q.x - p.x + dx * off, q.y - p.y + dy * off);
      found.push({ t: mid + off, x: (p.x + q.x + (p.vx + q.vx) * off) / 2, y: (p.y + q.y + (p.vy + q.vy) * off) / 2, worth: dv - 0.004 * gap });
    }
    // Neighbours see the same turn, less clearly.
    const kept = [];
    for (const f of found.sort((p, q) => q.worth - p.worth)) if (kept.every(k => Math.abs(k.t - f.t) > 140)) kept.push(f);
    return kept.sort((p, q) => p.t - q.t);
  }

  function createMotion() {
    let tracks = new Map(), late = FIRST, wanted = FIRST, lags = [], usual = 70, clock = null, drawn = null, last = null;

    // Where the looks put a ball at time t.
    function path(k, t) {
      const { s, turns } = k, end = s[s.length - 1];
      t = Math.min(t, end.t);
      let from = -Infinity, to = Infinity;
      const near = [];
      for (const q of turns) if (q.t <= t) { from = q.t; near[0] = q; } else { to = q.t; near[1] = q; break; }
      const part = s.filter(p => p.t >= from && p.t <= to);
      for (const q of near) if (q) part.push({ ...q, pin: true });
      // Wide enough for a few looks, also when they come slowly.
      const reach = Math.max(REACH, 2.3 * usual), weight = p => { const d = Math.abs(p.t - t) / reach; return d < 1 ? (1 - d ** 3) ** 3 * (p.pin ? 6 : 1) : 0; };
      const got = part.filter(p => Math.abs(p.t - t) < reach);
      if (got.length) { const l = line(got, t, weight); if (l) return [l.x, l.y]; }
      // A long time without looks: straight from the last to the next.
      let i = s.length - 1;
      while (i > 0 && s[i].t > t) i--;
      const a = s[i], b = s[i + 1];
      if (!b || t <= a.t) return [a.x, a.y];
      const f = (t - a.t) / (b.t - a.t);
      return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
    }
    // What is left of a correction: starts and ends gently.
    const slack = (k, t) => { const e = Math.max(0, t - k.since) / EASE * 2.5; return (1 + e) * Math.exp(-e); };
    function place(k, t) { const [x, y] = path(k, t), e = slack(k, t); return [x + k.ex * e, y + k.ey * e]; }

    // balls: what the tracker says, seen in a picture taken at `time`; `now` is when that is known.
    function look(balls, time, now) {
      if (last !== null && time <= last) time = last + 1;
      const busy = at(now).busy, rolls = balls.some(b => b.moving);
      // Late enough for the looks after a moment to be in when it is drawn.
      if (rolls || !lags.length) { lags.push(now - time); if (lags.length > 40) lags.shift(); }
      if (rolls && last !== null && time - last < 400) usual += (time - last - usual) * 0.1;
      wanted = Math.min(LONGEST, Math.max(REACH, 1.6 * usual) + lags.slice().sort((a, b) => a - b)[Math.floor(lags.length * 0.9)]);
      if (!busy) late = wanted;                   // nobody sees the time change while nothing moves
      const t = advance(now), next = new Map(), before = last;
      last = time;
      for (const b of balls) {
        const k = tracks.get(b.id), here = { t: time, x: b.x, y: b.y };
        if (!k) { next.set(b.id, { s: [here], turns: [], ex: 0, ey: 0, since: t }); continue; }
        next.set(b.id, k);
        if (b.seen === false) continue;           // not seen this time: wait for where it comes out
        const end = k.s[k.s.length - 1], far = Math.hypot(b.x - end.x, b.y - end.y);
        if (far > JUMP) { Object.assign(k, { s: [here], turns: [], ex: 0, ey: 0 }); continue; }
        const was = place(k, t);
        // A table at rest is looked at less often. The ball lay there until just now.
        if (!k.moving && before !== null && end.t >= before && time - end.t > 2 * usual) for (const d of [3, 2, 1]) if (time - d * usual > end.t) k.s.push({ t: time - d * usual, x: end.x, y: end.y });
        k.moving = !!b.moving;
        k.s.push(here);
        while (k.s.length > 4 && k.s[2].t < t - KEEP) k.s.shift();
        k.turns = Math.hypot(b.x - k.s[0].x, b.y - k.s[0].y) > 12 || k.s.some(p => Math.hypot(p.x - b.x, p.y - b.y) > 12) ? turnsOf(k.s) : [];
        // The new look may change where the ball should be this moment. Work that in, no jump.
        const is = path(k, t);
        k.ex = was[0] - is[0]; k.ey = was[1] - is[1]; k.since = t;
      }
      tracks = next;
    }
    // The time of the picture shown at `now`. It runs a little fast or slow to stay `late`.
    function advance(now) {
      if (clock !== null) {
        const dt = Math.max(0, now - clock), miss = wanted - late;
        late += Math.max(-0.05 * dt, Math.min(0.08 * dt, miss * dt / 400));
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
        const end = k.s[k.s.length - 1];
        if (Math.hypot(k.ex, k.ey) * slack(k, t) > 0.05 || (t < end.t && k.s.some(p => p.t > t - 2 * REACH && Math.hypot(p.x - end.x, p.y - end.y) > 0.05))) busy = true;
      }
      return { spots, busy };
    }
    return {
      look, at,
      late: () => late,
      reset() { tracks = new Map(); late = wanted = FIRST; lags = []; usual = 70; clock = drawn = last = null; },
    };
  }
  S.createMotion = createMotion;
})(globalThis);
