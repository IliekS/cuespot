// Plays a YouTube link, or shows another tab or window that the user shares, and keeps the
// 2D table up to date beside it. A web page may not
// read an embedded YouTube video, so the page captures its own tab, cropped to the
// player, after the browser has asked for permission. Nothing is recorded or sent.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), app = window.SnookermapApp, POOL = Snooker.GAME === '9ball';
  const PAUSE = 30, WIDTH = 1280;     // ms between looks; widest picture used
  const ROLLING = 6;    // ms between looks while balls move, when more looks make the motion truer
  const SAME = 150;     // ms to wait for a new picture before looking at the same one again
  const STILL = 2000;   // ms without any change before a picture counts as paused
  const IDLE = 500;     // ms between looks at a paused picture, once the table has been placed
  const HOW = 'Pause on the main camera view, then drag the four corners to where the cushion edges meet.';
  const SEEK = 3000;    // ms after jumping to another moment while paused, in which balls may have gone
  const AGAIN = 5000;   // ms without the table before a shared page is searched for it, in case it was scrolled
  const MOVED = 2500;   // ms it must then be seen in another place
  const WHOLE = [0, 0, 1, 1];
  const CUT = 30;       // average brightness change (0-255) that means another camera
  let stream = null, worker = null, session = 0, embedError = false, captionsOff = false, paused = false, moment = 0, jumped = -Infinity;
  let tracking = true, afresh = null;       // tracking: off while the user has stopped it; the tab stays shared
  let shared = false, part = WHOLE;         // another tab or window, and the part of it with the table
  let hand = null, rev = 0, nudge = null, search = null;   // corners set by hand for this video, as fractions of the picture

  // Video id and start time from any usual form of YouTube link, or null.
  function parseLink(text) {
    text = text.trim();
    if (/^[\w-]{11}$/.test(text)) return { id: text, start: 0 };
    let url;
    try { url = new URL(/^https?:/i.test(text) ? text : 'https://' + text); } catch { return null; }
    const host = url.hostname.replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') id = url.pathname.split('/')[1];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = url.searchParams.get('v') || (url.pathname.match(/^\/(?:embed|live|shorts|v)\/([^/]+)/) || [])[1];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    const t = url.searchParams.get('t') || url.searchParams.get('start') || '', m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    return { id, start: m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0 };
  }

  function play({ id, start }) {
    const f = document.createElement('iframe');
    f.src = `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0&fs=0&enablejsapi=1&start=${start}&origin=${encodeURIComponent(location.origin)}`;
    f.title = 'YouTube video'; f.allow = 'autoplay; encrypted-media'; f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.onload = () => f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1 }), 'https://www.youtube.com');
    embedError = captionsOff = paused = false;
    $('player').replaceChildren(f);
  }

  addEventListener('message', e => {
    if (e.origin !== 'https://www.youtube.com' || typeof e.data !== 'string') return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    const now = m.event === 'onStateChange' ? m.info : m.info && m.info.playerState;
    if (typeof now === 'number') { paused = now === 2; $('pause').hidden = false; $('pause').textContent = now === 1 || now === 3 ? 'Pause' : 'Play'; }
    if (m.info && typeof m.info.currentTime === 'number') {
      if (paused && Math.abs(m.info.currentTime - moment) > 0.5) jumped = performance.now();
      moment = m.info.currentTime;
    }
    // Captions would cover the near end of the table. They only load once it plays.
    if (!captionsOff && now === 1) {
      captionsOff = true;
      const f = $('player').firstChild, off = () => f.isConnected && f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unloadModule', args: ['captions'] }), 'https://www.youtube.com');
      off(); setTimeout(off, 1500);
    }
    if (m.event !== 'onError') return;
    embedError = true;
    app.say(m.info === 101 || m.info === 150 ? 'The owner of this video does not allow it to play on other sites. Try another upload of the match.'
      : 'YouTube could not play this video. Check the link.');
  });

  // Pausing from outside the player keeps YouTube's own button off the table, unless its
  // controls were showing already.
  function toggle() {
    const f = $('player').firstChild;
    if (f) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: $('pause').textContent === 'Pause' ? 'pauseVideo' : 'playVideo', args: [] }), 'https://www.youtube.com');
  }
  $('pause').onclick = toggle;
  addEventListener('keydown', e => {
    if (e.key !== ' ' || $('pause').hidden || e.target.closest('input, button, select, textarea')) return;
    e.preventDefault(); toggle();
  });

  // Stopping keeps the last positions on the table and the permission to see the tab, so
  // that starting again needs no new question from the browser.
  function setTracking(on) {
    if (on === tracking) return;
    tracking = on;
    $('track').textContent = on ? 'Stop tracking' : 'Start tracking';
    if (on) { if (afresh) { afresh(); app.say('Reading the table…'); } }
    else { app.setLive(false); app.freeze(); app.say('Tracking stopped. The table keeps the last positions.'); }
  }
  $('track').onclick = () => setTracking(!tracking);

  // Must be called straight from a click or key press, or the browser refuses.
  async function capture() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia || !window.CropTarget)
      return app.say('The video plays, but mapping it needs Chrome or Edge on a computer.');
    const mine = ++session;
    let s;
    try {
      s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, width: { max: WIDTH }, height: { max: WIDTH * 9 / 16 }, cursor: 'never' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' });
    } catch (e) {
      $('map').hidden = false;
      return app.say(e.name === 'NotAllowedError' ? 'The 2D table needs permission to see this tab. Choose Map the table, then Allow.' : 'The browser could not share this tab: ' + e.message);
    }
    const track = s.getVideoTracks()[0];
    // Capture only the player, without the lines drawn over it. Before Chrome 132 it can
    // only be cropped, lines included, so there they are switched off.
    let clean = false;
    if (window.RestrictionTarget && track.restrictTo) {
      try { await track.restrictTo(await RestrictionTarget.fromElement($('player'))); clean = true; } catch { /* try cropping */ }
    }
    try { if (!clean) { await track.cropTo(await CropTarget.fromElement($('player'))); app.noLines(); } }
    catch {
      track.stop(); $('map').hidden = false;
      return app.say('That was a different tab or window. Choose Map the table, then share this tab.');
    }
    if (mine !== session) return track.stop();
    stream = s; $('map').hidden = true;
    track.onended = () => { if (stream === s) { stop(); $('map').hidden = false; app.say('Mapping stopped. The video still plays.'); } };
    follow(s, mine);
  }

  // Any other player: the user picks the tab or window it runs in. Its sound stays there.
  async function share() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia)
      return app.say('Sharing a video needs a browser on a computer, and the page opened from a local server. See the README.');
    let s;
    try {
      s = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser', frameRate: 30, width: { max: 2560 }, height: { max: 1440 }, cursor: 'never' }, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include', monitorTypeSurfaces: 'include' });
    } catch (e) {
      return app.say(e.name === 'NotAllowedError' ? 'Nothing was shared. Choose Share any video, then pick the tab or window that plays the match.' : 'The browser could not share that: ' + e.message);
    }
    watch(s);
  }
  function watch(s) {
    close(); hand = null; shared = true; paused = false; part = WHOLE;
    app.videoMode(true, 'stream');
    document.body.classList.add('shared');
    stream = s;
    s.getVideoTracks()[0].onended = () => { if (stream === s) { stop(); $('map').hidden = false; app.say('Sharing stopped. The table keeps the last positions.'); } };
    follow(s, ++session);
  }
  // Shows just that part of the shared picture, in its own shape.
  function frame(v) {
    const [x, y, w, h] = part;
    $('player').style.aspectRatio = `${w * v.videoWidth} / ${h * v.videoHeight}`;
    Object.assign(v.style, { width: 100 / w + '%', height: 100 / h + '%', left: -100 * x / w + '%', top: -100 * y / h + '%' });
    app.setFrame(v, part);
  }

  function follow(s, mine) {
    const v = document.createElement('video'), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    const tiny = document.createElement('canvas'), tg = tiny.getContext('2d', { willReadFrequently: false });   // or the whole picture is fetched from the graphics card each time
    tiny.width = 96; tiny.height = 54;
    v.muted = true; v.srcObject = s; v.play();
    // Browsers keep old copies of worker files even when the page is reloaded.
    worker = new Worker('src/worker.js?' + (POOL ? 'game=9ball&' : '') + Date.now());
    rev = 0;                    // a new worker counts from the start too
    worker.onerror = e => app.say('The table finder stopped: ' + e.message);
    let before = null, still = 0, last = 0, seen = 0, fixed = false, id = 0, asked = null, shown = null, pause = PAUSE;
    // When the picture now showing was taken, and whether it has been looked at.
    let taken = 0, fresh = true;
    const arrived = (now, about) => {
      if (!active()) return;
      const t = about && about.captureTime;
      taken = t && now - t >= 0 && now - t < 500 ? t : now; fresh = true;
      v.requestVideoFrameCallback(arrived);
    };
    nudge = () => { before = null; still = 0; worker.postMessage({ corners: hand, rev: ++rev }); };
    afresh = () => { before = shown = null; still = last = 0; worker.postMessage({ restart: true, rev: ++rev }); };
    if (hand) nudge();
    $('track').hidden = false;
    app.setFrame(v, part);
    if (shared) $('player').replaceChildren(v);
    const box = () => [part[0] * v.videoWidth, part[1] * v.videoHeight, part[2] * v.videoWidth, part[3] * v.videoHeight];
    // Searching a shared page: until the table has been seen in the same part twice.
    let seeking = shared, guess = null, guessed = 0, lost = performance.now(), size = '', dark = 0, since = performance.now();
    const active = () => mine === session && stream === s;
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(arrived);
    app.say('Looking for the table…');
    let glanced = 0, latest = null;
    const glance = () => { tg.drawImage(v, ...box(), 0, 0, 96, 54); glanced = performance.now(); return latest = tg.getImageData(0, 0, 96, 54).data; };
    const lately = () => latest && performance.now() - glanced < 100 ? latest : glance();   // each one takes time
    const differ = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]); return d / (a.length / 2); };
    // One small ball rolling changes only a spot or two of the picture.
    const stirs = (a, b) => { for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 16) return true; return false; };
    // Do not wait for the next look: take the ball rings away as soon as the camera cuts.
    const cuts = setInterval(() => {
      if (!active()) return clearInterval(cuts);
      if (tracking && shown && v.videoWidth) app.setLive(differ(lately(), shown) < CUT);
    }, 100);

    // Shares of the picture this close show the same thing.
    const near = (a, b) => a && b && a.every((q, i) => Math.abs(q - b[i]) < 0.03);
    function use(next) {
      part = next; before = shown = asked = latest = null; still = 0; fixed = seeking = false; lost = performance.now(); hand = null;
      app.forget(); frame(v);
      worker.postMessage({ corners: null, rev: ++rev });
    }
    // Hands the part `from` of the picture to the worker, w by h. Reading its pixels is slow, and
    // would hold up everything that moves on the page, so the worker does that where it can.
    function send(message, from, w, h) {
      Object.assign(message, { width: w, height: h });
      if (window.VideoFrame && window.OffscreenCanvas) {
        try { const picture = new VideoFrame(v); return worker.postMessage({ ...message, picture, from }, [picture]); } catch { /* the slow way */ }
      }
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      g.drawImage(v, ...from, 0, 0, w, h);
      const pixels = g.getImageData(0, 0, w, h).data.buffer;
      worker.postMessage({ ...message, pixels }, [pixels]);
    }
    function scan() {
      const k = Math.min(1, 1600 / v.videoWidth), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
      send({ scan: true }, [0, 0, v.videoWidth, v.videoHeight], w, h);
    }
    function scanned(found) {
      const now = performance.now();
      if (!found || !seeking && near(found, part)) { guess = null; if (!seeking) lost = now; }   // not to be seen, or where it was
      else if (!near(found, guess)) { guess = found; guessed = now; }
      // Another camera may show the table for a moment, so do not leave a known place at once.
      else if (seeking || now - guessed > MOVED) use(found);
      setTimeout(grab, seeking || guess ? 150 : PAUSE);
    }

    search = () => { since = performance.now(); use(WHOLE); seeking = true; guess = null; };

    const grab = () => {
      if (!active()) return;
      if (!tracking || !v.videoWidth || v.videoWidth < 200) return setTimeout(grab, PAUSE);
      if (shared) {
        // The window was resized or another tab was picked: what was known no longer holds.
        const now = v.videoWidth + 'x' + v.videoHeight;
        if (size !== now) { const first = !size; size = now; if (first) frame(v); else search(); }
        if (!hand && !app.placing() && (seeking || performance.now() - lost > AGAIN)) {
          if (seeking) {
            const seen = glance();
            dark = seen.every((q, i) => i % 4 === 3 || q < 12) ? dark + 1 : 0;
            app.say(dark > 20 ? 'The shared picture is black. Many paid services protect their video, and then it cannot be read here.'
              : 'Looking for the table… It must be seen from the main camera, with the whole table in view.' + (performance.now() - since > 12000 ? ' Making the player larger, or full screen, can help.' : ''));
          }
          return scan();
        }
      }
      if (v.requestVideoFrameCallback && !fresh && performance.now() - last < SAME) return setTimeout(grab, 4);
      // Keep searching a paused picture, but less often. Any change is still seen at once.
      const now = glance();
      const time = performance.now();
      if (!before || differ(now, before) >= 0.15 || stirs(now, before)) { before = now; still = time; }
      if (fixed && time - still > STILL && time - last < IDLE) return setTimeout(grab, PAUSE);
      const from = box(), k = Math.min(1, WIDTH / from[2]), w = Math.round(from[2] * k), h = Math.round(from[3] * k);
      // A ball's speed is only right with the time the picture was taken, not when it is read.
      // After a stall the picture is newer than the last one that was announced.
      const at = Math.max(seen + 1, fresh && taken && time - taken < 120 ? taken : time - 25);
      asked = now; last = time; seen = at; fresh = false;
      send({ id: ++id, time: at, paused: paused && time - jumped > SEEK }, from, w, h);
    };
    worker.onmessage = ({ data }) => {
      if (!active()) return;
      if (data.scan) return data.rev !== rev || !tracking || app.dragging() || app.placing() || hand ? setTimeout(grab, PAUSE) : scanned(data.part);
      if (data.main) lost = performance.now();
      // Stopped, or the corners changed while this look was being made, or are being dragged now.
      if (!tracking || data.rev !== rev || app.dragging()) return setTimeout(grab, PAUSE);
      if (data.main) app.placed();
      fixed = data.locked;
      shown = data.main ? asked : null;
      app.setLive(!!data.main && !data.blocked && differ(lately(), shown) < CUT);
      if (data.table) app.showTable(data.table, data.time);
      pause = data.main && data.moving ? ROLLING : PAUSE;
      if (!embedError) app.say(data.failed ? 'This picture could not be read: ' + data.failed : describe(data));
      setTimeout(grab, pause);
    };
    grab();
  }

  function describe({ main, moving, blocked, table, byHand }) {
    if (app.placing()) return byHand ? 'The corners do not match the table yet. Drag all four to where the cushion edges meet.' : HOW;
    if (!table) return 'Waiting for the main camera view of the table…';
    if (!table.balls.length) return blocked ? 'A player is over the table. Waiting until all of it is in view.' : 'Reading the table…';
    const reds = table.balls.filter(b => b.colour === 'red').length, numbered = table.balls.filter(b => b.colour !== 'white').length;
    const count = POOL ? `${numbered} numbered ${numbered === 1 ? 'ball' : 'balls'}${numbered < table.balls.length ? ' and the white' : ''}.`
      : `${reds} ${reds === 1 ? 'red' : 'reds'}, ${table.balls.length - reds} other balls.`;
    const exact = POOL ? '' : table.shift ? ' Calibrated from a full rack.' : ' Positions get more exact once a full rack has been shown.';
    return (blocked ? 'A player is over the table, so the last clear view is kept. ' : main ? paused ? 'Paused. ' : moving ? 'Balls moving. ' : 'Up to date. ' : 'Another camera is on, so the last table is kept. ') + count + exact;
  }

  function stop() {
    session++;
    app.setLive(false); app.setFrame(null); nudge = afresh = search = null;
    setTracking(true); $('track').hidden = true;
    shared = false; part = WHOLE;
    if (stream) { const s = stream; stream = null; s.getTracks().forEach(t => t.stop()); }
    if (worker) { worker.terminate(); worker = null; }
  }
  function close() {
    stop(); $('player').replaceChildren(); $('player').style.aspectRatio = ''; document.body.classList.remove('shared'); app.setFrame(null, WHOLE);
    $('map').hidden = $('pause').hidden = true;
  }

  $('link').onsubmit = e => {
    e.preventDefault();
    if (location.protocol === 'file:') return app.say('YouTube links need the page to run from a local server. See the README.');
    const link = parseLink($('url').value);
    if (!link) return app.say('Only YouTube links play inside this page. For any other site, start the match in another tab, then choose Share any video here and pick that tab.');
    close(); hand = null; app.videoMode(true, link.id); play(link);
    app.say('Your browser will ask to share this tab. Choose Allow, so the table can be read from the video. The picture stays on your computer.');
    capture();
  };
  $('map').onclick = () => document.body.classList.contains('shared') ? share() : capture();
  $('share').onclick = share;
  app.onPicture = close;
  app.onCorners = corners => { hand = corners; if (nudge) nudge(); };
  $('byHand').onclick = () => { setTracking(true); app.placeCorners(); app.say(HOW); };
  $('refind').onclick = () => { setTracking(true); hand = null; app.forget(); app.say('Looking for the table…'); if (shared && search) search(); else if (nudge) nudge(); };
  window.SnookerVideo = { parseLink, watch, follow: s => { stream = s; follow(s, ++session); } };
})();
