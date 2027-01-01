// Follows the balls through a broadcast. Each look at the table may have balls moving,
// or hidden by a player; the tracker only changes the table when it is sure.
(function (root) {
  'use strict';
  const S = root.Snooker, { W, L, R } = S.TABLE;
  const SAME = 24;      // mm: closer than this is the same ball at rest
  const JITTER = 12;    // mm: a ball seen further than this from where it lay is rolling
  const CREEP = 4;      // mm: one that moved more than this in SURE ms has not stopped yet
  const SPEED = 8;      // mm per ms: faster than any shot, even a break
  const FADE = 900;     // ms: a ball out of sight this long is drawn faded; quick looks miss one now and then
  const LOST = 3000;    // ms: a ball that vanished in motion is picked up again this quickly
  const SURE = 250;     // ms: a ball is accepted or removed once at least two looks this far apart agree
  const GONE = 600;     // ms: the same, when its place is not plain cloth but nothing hides it either
  const POTTED = 1500;  // ms: the same, when it rolled at a pocket and out of sight
  const FORGET = 12000; // ms: a ball may stay hidden this long before it is dropped

  // True for the main camera behind the table. Close-ups and side views are lopsided.
  function isMainView(corners, width, height) {
    const [fl, fr, nr, nl] = corners, tall = nl[1] - fl[1], far = fr[0] - fl[0], near = nr[0] - nl[0];
    if (tall < height * (S.GAME === '9ball' ? 0.33 : 0.4) || far < width * 0.2 || far > width * 0.65 || near < far * 1.08 || near > width * 0.85) return false;
    if (Math.abs(fl[1] - fr[1]) > width * 0.015 || Math.abs(nl[1] - nr[1]) > width * 0.02) return false;
    const left = (fl[0] - nl[0]) / tall, right = (nr[0] - fr[0]) / tall;
    return left > 0.03 && right > 0.03 && Math.abs(left - right) < 0.12;
  }

  // The part of a shared page or window worth looking at, [x, y, width, height] as fractions:
  // the table as large as in a broadcast, without the menus, chat and adverts around it.
  // The whole picture when little would be left out, and null when no table shows.
  function tablePart(corners, width, height) {
    if (!corners) return null;
    if (S.GAME === '9ball' && S.isTopView(corners)) {
      const us = corners.map(c => c[0]), vs = corners.map(c => c[1]), w = (Math.max(...us) - Math.min(...us)) / 0.66, h = w * 9 / 16;
      const x0 = Math.max(0, (Math.max(...us) + Math.min(...us) - w) / 2), y0 = Math.max(0, (Math.max(...vs) + Math.min(...vs) - h) / 2), x1 = Math.min(width, x0 + w), y1 = Math.min(height, y0 + h);
      if (!(h > 60)) return null;
      return (x1 - x0) * (y1 - y0) > 0.7 * width * height ? [0, 0, 1, 1] : [x0 / width, y0 / height, (x1 - x0) / width, (y1 - y0) / height];
    }
    const far = (corners[0][1] + corners[1][1]) / 2, near = (corners[2][1] + corners[3][1]) / 2, h = (near - far) / 0.6, w = h * 16 / 9;
    const x = corners.reduce((a, c) => a + c[0], 0) / 4 - w / 2, y = far - 0.2 * h;
    if (!(h > 60) || !isMainView(corners.map(([u, v]) => [u - x, v - y]), w, h)) return null;
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(width, x + w), y1 = Math.min(height, y + h);
    if ((x1 - x0) * (y1 - y0) > 0.7 * width * height) return [0, 0, 1, 1];
    return [x0 / width, y0 / height, (x1 - x0) / width, (y1 - y0) / height];
  }

  function createTracker() {
    let known = [], fresh = [], lost = [], clock = 0, ids = 0, halted = false;
    const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // Furthest a ball can have rolled since it was last seen.
    const reach = since => SAME + Math.min(1500, SPEED * Math.max(0, clock - since));

    function follow(k, b) {
      const dt = clock - k.seen;
      if (k.moving) { k.trail.push({ t: clock, x: b.x, y: b.y }); if (k.trail.length > 40) k.trail.shift(); }
      // Half behind something, or in a picture that stands still, what is already known is better.
      if ((b.part || (halted && !k.moving)) && gap(k, b) < 1.6 * R) { k.seen = clock; k.gone = k.hidden = null; return; }
      if (gap(k.rest, b) > JITTER) {
        if (dt > 0) { k.vx = (b.x - k.x) / dt; k.vy = (b.y - k.y) / dt; }
        k.rest = { x: b.x, y: b.y }; k.moved = clock; k.moving = true; k.looks = 1; k.trail = [];
      } else if (k.moving && clock - k.moved >= SURE && !creeping(k, b)) { k.moving = false; k.vx = k.vy = 0; k.looks = 1; }
      // Follow a rolling ball closely; average the looks at one that lies still.
      const w = k.moving ? 1 : 1 / Math.min(6, ++k.looks);
      k.x += (b.x - k.x) * w; k.y += (b.y - k.y) * w;
      k.seen = clock; k.gone = k.hidden = null;
    }
    // Slow, but still rolling. Otherwise its last few cm would go in steps.
    function creeping(k, b) {
      const old = k.trail.filter(q => clock - q.t >= SURE).pop();
      return !old || gap(old, b) > CREEP;
    }
    const start = (b, moving) => ({ id: ++ids, colour: b.colour, x: b.x, y: b.y, rest: { x: b.x, y: b.y }, vx: 0, vy: 0, looks: 1, trail: [], seen: clock, moved: clock, moving, gone: null, hidden: null });

    // True for a ball that was last seen rolling straight at a pocket.
    function potting(k) {
      const speed = Math.hypot(k.vx, k.vy);
      if (!k.moving || !speed) return false;
      return [0, W].some(x => [0, L / 2, L].some(y => {
        const dx = x - k.x, dy = y - k.y, on = (dx * k.vx + dy * k.vy) / speed;
        return on > -R && Math.abs(dx * k.vy - dy * k.vx) / speed < 90;
      }));
    }

    // Three places in a line, well apart: a ball rolling on, not a hand or a cue.
    function straight(a, b, c) {
      const p = gap(a, b), q = gap(b, c);
      return p > R && q > R && ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (p * q) > 0.97;
    }

    // balls: what was seen. why(x, y, colour): why no such ball was seen there, as
    // 'clear' (plain cloth), 'gone', 'hidden' (behind something), 'covered' (by a button
    // laid over the picture) or 'there' (it shows after all).
    // now: time of the picture in ms. streaks(black): blurred patches that may be a fast ball.
    // paused: the video stands still, so a ball out of sight cannot have gone anywhere.
    function update(balls, why, now = clock + 1000, streaks = () => [], paused = false) {
      const passed = now - clock;
      clock = now; halted = paused;
      const seen = new Set(), used = new Set();
      const match = pairs => {
        for (const { b, k } of pairs.sort((p, q) => p.d - q.d)) if (!seen.has(k) && !used.has(b)) { seen.add(k); used.add(b); follow(k, b); }
      };
      // Balls that lie where they were come first, so that a passing ball cannot take their place.
      const pair = (list, far) => list.flatMap(b => known.filter(k => k.colour === b.colour && !seen.has(k)).map(k => ({ b, k, d: far(k, b) }))).filter(p => p.d < Infinity);
      match(pair(balls, (k, b) => gap(k, b) < SAME ? gap(k, b) : Infinity));
      // Then balls that left their place, nearest to where they were heading.
      const left = new Map(known.filter(k => !seen.has(k)).map(k => [k, why(k.x, k.y, k.colour)]));
      // With all 15 reds in view none can be hidden, so their old places need not be clear.
      const all = balls.filter(b => b.colour === 'red').length >= 15;
      match(pair(balls.filter(b => !used.has(b)), (k, b) => {
        const d = gap(k, b), dt = now - k.seen;
        if (d > reach(k.seen) || (left.get(k) !== 'clear' && d > 4 * R && !(all && k.colour === 'red'))) return Infinity;
        return Math.hypot(k.x + k.vx * dt - b.x, k.y + k.vy * dt - b.y);
      }));

      // A ball that left its place may be too blurred to be known by itself. A blurred black
      // looks just like a shadow, so it counts only close to where the black was.
      const away = known.filter(k => !seen.has(k) && (k.moving || left.get(k) === 'clear' || left.get(k) === 'gone'));
      if (away.length) match(streaks(away.some(k => k.colour === 'black')).flatMap(b => away.map(k => {
        const d = gap(k, b), dt = now - k.seen, miss = Math.hypot(k.x + k.vx * dt - b.x, k.y + k.vy * dt - b.y);
        const far = d < SAME || d > reach(k.seen) || !(b.like[k.colour] > 0.8) || (k.moving ? miss > 0.6 * d + 3 * R : (left.get(k) === 'gone' || k.colour === 'black') && d > 12 * R);
        return { b, k, d: far ? Infinity : miss + 1000 * (1 - b.like[k.colour]) };
      })).filter(p => p.d < Infinity));

      lost = lost.filter(k => now - k.seen < LOST);
      const next = [];
      for (const b of balls) {
        if (used.has(b)) continue;
        // One that vanished for a moment, too blurred to see, needs only two looks.
        const back = lost.filter(k => k.colour === b.colour).sort((p, q) => gap(p, b) - gap(q, b))[0];
        const was = fresh.filter(f => f.colour === b.colour && gap(f, b) < (back || b.colour !== 'red' ? reach(f.seen) : SAME / 2)).sort((p, q) => gap(p, b) - gap(q, b))[0];
        const f = { colour: b.colour, x: b.x, y: b.y, looks: was ? was.looks + 1 : 1, since: was ? was.since : now, first: was ? was.first : now, last: was, from: was ? was.from : b, seen: now };
        // Without that, it must first lie still, or for a colour be followed for as long.
        if (gap(f.from, b) > SAME / 2) { f.from = b; f.since = now; }
        // A struck white is followed at once, though the cue now covers the place it left.
        const old = b.colour === 'red' ? null : known.find(k => k.colour === b.colour);
        // In a paused picture the ball is still where it was, unless plain cloth shows there.
        if (paused && old && !old.moving && (left.get(old) || why(old.x, old.y, old.colour)) !== 'clear') continue;
        // Nor can one lying elsewhere be the ball under a button: that would have been seen rolling.
        if (old && left.get(old) === 'covered' && now - f.since >= SURE) continue;
        const shot = was && old && straight(was.last || old, was, b);
        if (was) was.last = null;
        if (now - f.since < SURE && !shot && !(back && f.looks > 1) && !(b.colour !== 'red' && f.looks > 3 && now - f.first >= SURE)) { next.push(f); continue; }
        // There is only one of each colour.
        if (b.colour !== 'red') known = known.filter(k => k.colour !== b.colour);
        const k = start(b, now - f.since < SURE);
        if (old) k.id = old.id;
        if (back) { lost.splice(lost.indexOf(back), 1); k.id = back.id; }
        if (k.moving && was && now > was.seen) { k.vx = (b.x - was.x) / (now - was.seen); k.vy = (b.y - was.y) / (now - was.seen); }
        known.push(k); seen.add(k);
      }
      fresh = next;
      known = known.filter(k => {
        if (seen.has(k)) return true;
        const drop = () => { lost.push(k); return false; };
        // Another ball is there now. Two that touch may only seem to overlap for a moment.
        const over = Math.min(...known.map(o => seen.has(o) ? gap(o, k) : Infinity));
        if (over < R) return drop();
        const reason = over < 1.4 * R ? 'clear' : left.get(k) || why(k.x, k.y, k.colour);
        if (reason === 'clear' || reason === 'gone') { k.gone ??= now; return now - k.gone < (reason === 'clear' ? SURE : GONE) || drop(); }
        k.gone = null;
        if (reason === 'covered') { k.seen = now; k.hidden = null; return true; }
        k.hidden ??= now;
        if (paused) { k.seen += passed; k.hidden += passed; return true; }
        // Rolling into a pocket behind a player, it will not come out again.
        if (reason === 'hidden' && now - k.seen > POTTED && potting(k)) return drop();
        return now - k.hidden < FORGET;
      });
      const reds = known.filter(k => k.colour === 'red').sort((a, b) => (a.hidden !== null) - (b.hidden !== null) || b.looks - a.looks);
      if (reds.length > 15) { const drop = new Set(reds.slice(15)); known = known.filter(k => !drop.has(k)); }
      return {
        balls: known.map(k => ({ id: k.id, colour: k.colour, x: k.x, y: k.y, seen: k.seen === now, moving: k.moving, hidden: k.hidden !== null && now - k.seen >= FADE })),
        moving: fresh.length > 0 || known.some(k => k.moving || k.gone !== null),
      };
    }
    // to(x, y): where a ball belongs after the table position has been corrected.
    function move(to) { for (const b of [...known, ...known.map(k => k.rest), ...fresh, ...lost]) [b.x, b.y] = to(b.x, b.y); }
    return { update, move, reset() { known = []; fresh = []; lost = []; } };
  }

  const AGREE = 0.01;   // sightings of the table this close (in picture widths) are the same view
  const LOCK = 5, SPAN = 3000;   // sightings that must agree, over this many ms, before the table position is fixed
  const STUCK = 60000;  // ms: a player never covers the table this long, so it must be something else
  const QUIET = 400;    // ms without changes before the whole table is checked carefully
  const CHECK = 10000;  // ms: longest time between such checks while things keep changing
  const ALIKE = [['one', 'five', 'seven', 'nine'], ['three', 'four', 'five', 'seven'], ['two', 'ten', 'eight', 'four']];     // balls one may take for another from above
  const middle = a => { a = a.slice().sort((p, q) => p - q); const h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };

  // Everything needed to turn a series of video frames into a table. The main camera does
  // not move during a match, so the table position is settled once and then kept. Corners
  // are held as fractions of the picture, because the player can change size.
  // In pool there may be a second camera, high above the table. It gets a table position of
  // its own, and both show the same balls.
  function createWatcher(hand) {
    const tracker = createTracker();
    let ends, sightings, corners, locked, byHand, best, memory, hue;      // of the camera that is on
    let rack = null, shift = null, last = null, clock = 0;
    const POOL = S.GAME === '9ball', views = {};
    let on = 'end', from = 'end';      // the camera that is on, and the one the table was last seen from
    let agreed = false;     // is known which way round the one above sees the table?
    let named = [];                    // the balls as last seen from the end, where they are told apart best
    const fresh = () => ({ ends: { near: 0, far: 0 }, sightings: [], corners: null, locked: false, byHand: false, best: 0, memory: null, hue: undefined });
    const keep = () => { views[on] = { ends, sightings, corners, locked, byHand, best, memory, hue }; };
    const load = name => { on = name; ({ ends, sightings, corners, locked, byHand, best, memory, hue } = views[name]); };
    const turnTo = name => { if (name === on) return; keep(); load(name); };
    const clear = () => { views.end = fresh(); views.top = fresh(); load('end'); from = 'end'; agreed = false; named = []; };
    clear();
    // What the last look saw, so that the next one can stick to what changed.
    let blocked = 0, seen = 0;     // for how long a player has covered part of the table
    let checked = 0, changed = 0, unchecked = false, rolling = false;
    const cams = new Map();
    const drift = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
    const inPixels = (c, w, h) => c.map(([x, y]) => [x * w, y * h]);
    function camera(w, h, s) {
      const key = JSON.stringify([corners, w, h, s]);
      if (!cams.has(key)) { if (cams.size > 5) cams.clear(); cams.set(key, S.calibrate(inPixels(corners, w, h), w, h, { shift: s })); }
      return cams.get(key);
    }

    // The rack shows exactly where things are, whatever the corners are.
    function useRack(w, h) {
      shift = null;
      const plain = rack && camera(w, h);
      if (!plain) return;
      const balls = rack.balls.map(b => { const [x, y] = plain.unproject(b.u * w, b.v * h, R); return { colour: b.colour, x, y }; });
      const k = S.calibrateFromSpots(inPixels(corners, w, h), plain, balls, rack.baulk);
      if (!k.error && k.reds >= 13) shift = k.shift;
    }

    // Changes the table position, keeping every ball at the same place in the picture.
    function place(next, w, h) {
      const old = corners && camera(w, h, shift);
      corners = next; best = 0; memory = null;
      useRack(w, h);
      const cam = camera(w, h, shift);
      if (old && cam) tracker.move((x, y) => cam.unproject(...old.project(x, y, R), R));
    }

    // Corners set by hand win over everything; null looks for the table afresh.
    function setCorners(next) {
      if (next) {
        if (POOL) { turnTo(S.isTopView(inPixels(next, 1280, 720)) ? 'top' : 'end'); if (on === 'top') agreed = false; }
        place(next, 1280, 720); locked = byHand = true; return;
      }
      tracker.reset(); clear();
      rack = shift = last = null;
    }

    // Until it is locked: the middle of the largest group of sightings that agree.
    function sight(img, now) {
      const { width, height } = img, above = on === 'top';
      let seen = above ? S.findTop(img) : S.findTable(img);
      if (!seen || !(above || isMainView(seen, width, height))) return false;
      if (above && corners && half(seen, corners, width)) seen = turned(seen);
      const at = seen.map(([u, v]) => [u / width, v / height]);
      sightings.push(at); at.time = now;
      if (sightings.length > 40) sightings.shift();
      let group = [];
      for (const s of sightings) { const g = sightings.filter(o => drift(o, s) < AGREE); if (g.length >= group.length) group = g; }
      const next = at.map((_, i) => [0, 1].map(k => middle(group.map(g => g[i][k]))));
      if (corners && drift(corners, next) > AGREE && from === on) { tracker.reset(); rack = null; }
      place(next, width, height);
      locked = group.length >= LOCK && now - group[0].time >= SPAN;
      return group.includes(at);
    }

    // The table the other way round.
    const turned = ([a, b, c, d]) => [c, d, a, b], around = (x, y) => [W - x, L - y];
    const half = (seen, known, width) => Math.abs(seen[0][0] / width - known[0][0]) > Math.abs(seen[2][0] / width - known[0][0]);

    // Which camera is on: one that is known already, or else one that is found now.
    function choose(img, now) {
      if (!POOL) return locked ? matches(img) : sight(img, now);
      for (const name of [on, on === 'end' ? 'top' : 'end']) if (views[name] && (turnTo(name), locked) && matches(img)) return true;
      for (const name of ['top', 'end']) if ((turnTo(name), !locked) && sight(img, now)) return true;
      turnTo(from);
      return false;
    }

    // From above it cannot be seen which end the other camera is behind. The balls tell, as most
    // lie where they were when that one was last on, and otherwise the head string does.
    // Returns true when the picture must be looked at again.
    function agree(balls) {
      const other = views[on === 'top' ? 'end' : 'top'];
      if (!other.corners || !last) return false;
      let turn = 0;
      if (from !== on) {
        const same = to => balls.filter(b => { const [x, y] = to(b.x, b.y); return last.balls.some(k => k.colour === b.colour && Math.hypot(k.x - x, k.y - y) < 60); }).length;
        turn = same(around) - same((x, y) => [x, y]);
      }
      if (Math.abs(turn) < 2) {
        const sure = e => Math.abs(e.near - e.far) > 2 ? Math.sign(e.near - e.far) : 0;
        turn = agreed ? 0 : -sure(ends) * sure(other.ends);
      }
      if (!turn) return false;
      agreed = true;
      if (turn < 0) return false;
      // The one above is turned round, and with it the balls if they were last seen from there.
      const flip = v => ({ corners: turned(v.corners), sightings: v.sightings.map(s => Object.assign(turned(s), { time: s.time })), ends: { near: v.ends.far, far: v.ends.near }, memory: null });
      if (on === 'top') { ({ corners, sightings, ends, memory } = flip({ corners, sightings, ends })); } else Object.assign(other, flip(other));
      if (from === 'top') { tracker.move(around); last = { ...last, balls: last.balls.map(b => { const [x, y] = around(b.x, b.y); return { ...b, x, y }; }) }; }
      return on === 'top';
    }

    // From above an orange and a brown ball look much the same, as do others. One that lies where
    // it was seen from the end of the table is the same ball.
    function nameAlike(balls) {
      const at = b => named.find(k => Math.hypot(k.x - b.x, k.y - b.y) < 0.9 * R), sure = balls.filter(b => { const k = at(b); return k && k.colour === b.colour; }).length;
      if (sure < 3 || 2 * sure < balls.length) return balls;
      const out = balls.map(b => { const k = at(b); return k && ALIKE.some(g => g.includes(k.colour) && g.includes(b.colour)) ? { ...b, colour: k.colour } : b; });
      return new Set(out.map(b => b.colour)).size === out.length ? out : balls;
    }

    // Once it is locked: does this picture show the table in that place?
    function matches(img) {
      const cam = camera(img.width, img.height), fit = cam ? S.tableFit(img, cam, hue) : 0;
      // In nine-ball a player in front costs more, but another camera scores next to nothing.
      if (fit < (S.GAME === '9ball' ? 0.2 : Math.max(0.45, 0.8 * best))) return false;
      best = Math.max(best, fit);
      return true;
    }

    // now: time of the picture in ms. paused: the video is known to stand still.
    function look(img, now = clock + 1000, paused = false) {
      clock = now;
      img = S.liftButton(img);
      const { width, height } = img, other = () => ({ main: false, locked, byHand, table: last });
      const was = { end: views.end.locked, top: views.top.locked }; was[on] = locked;
      if (!choose(img, now)) return other();
      const settled = was[on];
      if (from !== on) {      // the same balls, so what is known about them goes along
        const old = views[from].memory; memory = { ...(memory || {}) };
        if (old) for (const k of ['usual', 'pink', 'ten']) if (old[k] !== undefined) memory[k] = old[k];
      }
      const plain = camera(width, height);
      if (!plain) return other();
      if (Math.max(ends.near, ends.far) < 12) { const b = S.findBaulk(img, plain); if (b.sure) ends[b.end]++; }
      if (!memory) memory = {};
      memory.hold = blocked < STUCK;
      // Quick looks only follow what changes. Check everything once the table is quiet.
      if ((unchecked && now - changed > QUIET) || (now - checked > CHECK && !rolling)) memory.pixels = null;
      const both = agreed ? views[on === 'top' ? 'end' : 'top'].ends : { near: 0, far: 0 };
      const baulk = ends.far + both.far >= ends.near + both.near ? 'far' : 'near', found = S.detect(img, plain, memory);
      if (found.error) return other();
      if (POOL && !found.blocked && agree(found.balls)) return look(img, now, paused);
      if (found.blocked && from !== on && !agreed && last && last.balls.length) return other();
      hue = found.hue;
      // With a player over the table (told in nine-ball only) nothing is read: clothes look like
      // balls. The table stays as it was when all of it was last in view.
      const passed = Math.min(1000, now - seen); seen = now;
      if (found.blocked) {
        blocked += passed; rolling = false;
        last = { baulk, corners: inPixels(corners, width, height), shift, width, height, usual: last && last.usual, balls: last ? last.balls.map(b => ({ ...b, moving: false })) : [] };
        return { main: true, blocked: true, full: false, moving: false, locked, byHand, table: last };
      }
      if (!found.large) blocked = 0;
      if (found.full) { checked = now; unchecked = false; } else if (found.changed) { changed = now; unchecked = true; }
      // A full rack shows exactly where things are, so use every one that appears.
      if (found.full && found.balls.filter(q => q.colour === 'red').length >= 13) {
        const before = shift, k = S.calibrateFromSpots(inPixels(corners, width, height), plain, found.balls, baulk);
        if (!k.error && k.reds >= 13) {
          rack = { baulk, balls: found.balls.map(q => { const [u, v] = plain.project(q.x, q.y, R); return { colour: q.colour, u: u / width, v: v / height }; }) };
          shift = k.shift; locked = true;   // everything fits, so the corners are right
          if (!before) tracker.reset();
        }
      }
      if (locked && !settled) best = S.tableFit(img, plain);   // what a good match looks like from now on
      if (on === 'top') found.balls = nameAlike(found.balls);
      const cam = shift ? camera(width, height, shift) : plain;
      const move = (x, y) => cam.unproject(...plain.project(x, y, R), R);
      const { balls, moving } = tracker.update(found.balls.map(q => { const [x, y] = move(q.x, q.y); return { ...q, x, y }; }),
        (x, y, colour) => found.why(...plain.unproject(...cam.project(x, y, R), R), colour), now,
        black => found.streaks(black).map(q => { const [x, y] = move(q.x, q.y); return { ...q, x, y }; }), paused);
      rolling = moving; from = on;
      if (on === 'end') named = balls.filter(b => !b.moving).map(b => ({ ...b }));
      last = { balls, baulk, corners: inPixels(corners, width, height), shift, width, height, usual: found.usual };
      return { main: true, full: found.full, moving, locked, byHand, table: last };
    }
    // After a break the balls may be anywhere, but the table is still in the same place.
    function restart() { tracker.reset(); memory = last = null; keep(); for (const v of Object.values(views)) v.memory = null; named = []; }
    if (hand) setCorners(hand);
    return { look, setCorners, restart };
  }

  Object.assign(S, { isMainView, tablePart, createTracker, createWatcher });
})(globalThis);
