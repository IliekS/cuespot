// Plays a YouTube link and keeps the 2D table up to date beside it. A web page may not
// read an embedded YouTube video, so the page captures its own tab, cropped to the
// player, after the browser has asked for permission. Nothing is recorded or sent.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), app = window.SnookermapApp;
  const PAUSE = 30, WIDTH = 1280;     // ms between looks; widest picture used
  const ROLLING = 6;    // ms between looks while balls move, when more looks make the motion truer
  const SAME = 150;     // ms to wait for a new picture before looking at the same one again
  const STILL = 2000;   // ms without any change before a picture counts as paused
  const IDLE = 500;     // ms between looks at a paused picture, once the table has been placed
  const HOW = 'Pause on the main camera view, then drag the four corners to where the cushion edges meet.';
  const SEEK = 3000;    // ms after jumping to another moment while paused, in which balls may have gone
  const CUT = 30;       // average brightness change (0-255) that means another camera
  let stream = null, worker = null, session = 0, embedError = false, captionsOff = false, paused = false, moment = 0, jumped = -Infinity;
  let tracking = true, afresh = null;       // tracking: off while the user has stopped it; the tab stays shared
  let hand = null, rev = 0, nudge = null;   // corners set by hand for this video, as fractions of the picture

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
      s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, cursor: 'never' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' });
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

  function follow(s, mine) {
    const v = document.createElement('video'), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    const tiny = document.createElement('canvas'), tg = tiny.getContext('2d', { willReadFrequently: true });
    tiny.width = 96; tiny.height = 54;
    v.muted = true; v.srcObject = s; v.play();
    // Browsers keep old copies of worker files even when the page is reloaded.
    worker = new Worker('src/worker.js?' + Date.now());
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
    app.setFrame(v);
    const active = () => mine === session && stream === s;
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(arrived);
    app.say('Looking for the table…');
    const glance = () => { tg.drawImage(v, 0, 0, 96, 54); return tg.getImageData(0, 0, 96, 54).data; };
    const differ = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]); return d / (a.length / 2); };
    // One small ball rolling changes only a spot or two of the picture.
    const stirs = (a, b) => { for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 16) return true; return false; };
    // Do not wait for the next look: take the ball rings away as soon as the camera cuts.
    const cuts = setInterval(() => {
      if (!active()) return clearInterval(cuts);
      if (tracking && shown && v.videoWidth) app.setLive(differ(glance(), shown) < CUT);
    }, 100);

    const grab = () => {
      if (!active()) return;
      if (!tracking || !v.videoWidth || v.videoWidth < 200) return setTimeout(grab, PAUSE);
      if (v.requestVideoFrameCallback && !fresh && performance.now() - last < SAME) return setTimeout(grab, 4);
      // Keep searching a paused picture, but less often. Any change is still seen at once.
      const now = glance();
      const time = performance.now();
      if (!before || differ(now, before) >= 0.15 || stirs(now, before)) { before = now; still = time; }
      if (fixed && time - still > STILL && time - last < IDLE) return setTimeout(grab, PAUSE);
      const k = Math.min(1, WIDTH / v.videoWidth), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      g.drawImage(v, 0, 0, w, h);
      // A ball's speed is only right with the time the picture was taken, not when it is read.
      const at = Math.max(seen + 1, fresh && taken ? taken : time);
      asked = now; last = time; seen = at; fresh = false;
      const pixels = g.getImageData(0, 0, w, h).data.buffer;
      worker.postMessage({ id: ++id, time: at, pixels, width: w, height: h, paused: paused && time - jumped > SEEK }, [pixels]);
    };
    worker.onmessage = ({ data }) => {
      if (!active()) return;
      // Stopped, or the corners changed while this look was being made, or are being dragged now.
      if (!tracking || data.rev !== rev || app.dragging()) return setTimeout(grab, PAUSE);
      if (data.main) app.placed();
      fixed = data.locked;
      shown = data.main ? asked : null;
      app.setLive(!!data.main && differ(glance(), shown) < CUT);
      if (data.table) app.showTable(data.table, data.time);
      pause = data.main && data.moving ? ROLLING : PAUSE;
      if (!embedError) app.say(data.failed ? 'This picture could not be read: ' + data.failed : describe(data));
      setTimeout(grab, pause);
    };
    grab();
  }

  function describe({ main, moving, table, byHand }) {
    if (app.placing()) return byHand ? 'The corners do not match the table yet. Drag all four to where the cushion edges meet.' : HOW;
    if (!table) return 'Waiting for the main camera view of the table…';
    if (!table.balls.length) return 'Reading the table…';
    const reds = table.balls.filter(b => b.colour === 'red').length, count = `${reds} ${reds === 1 ? 'red' : 'reds'}, ${table.balls.length - reds} other balls.`;
    const exact = table.shift ? ' Calibrated from a full rack.' : ' Positions get more exact once a full rack has been shown.';
    return (main ? paused ? 'Paused. ' : moving ? 'Balls moving. ' : 'Up to date. ' : 'Another camera is on, so the last table is kept. ') + count + exact;
  }

  function stop() {
    session++;
    app.setLive(false); app.setFrame(null); nudge = afresh = null;
    setTracking(true); $('track').hidden = true;
    if (stream) { const s = stream; stream = null; s.getTracks().forEach(t => t.stop()); }
    if (worker) { worker.terminate(); worker = null; }
  }
  function close() { stop(); $('player').replaceChildren(); $('map').hidden = $('pause').hidden = true; }

  $('link').onsubmit = e => {
    e.preventDefault();
    if (location.protocol === 'file:') return app.say('YouTube links need the page to run from a local server. See the README.');
    const link = parseLink($('url').value);
    if (!link) return app.say('That is not a YouTube link. Paste the address of a match, such as https://www.youtube.com/watch?v=…');
    close(); hand = null; app.videoMode(true, link.id); play(link);
    app.say('Your browser will ask to share this tab. Choose Allow, so the table can be read from the video. The picture stays on your computer.');
    capture();
  };
  $('map').onclick = capture;
  app.onPicture = close;
  app.onCorners = corners => { hand = corners; if (nudge) nudge(); };
  $('byHand').onclick = () => { setTracking(true); app.placeCorners(); app.say(HOW); };
  $('refind').onclick = () => { setTracking(true); hand = null; app.forget(); app.say('Looking for the table…'); if (nudge) nudge(); };
  window.SnookerVideo = { parseLink, follow: s => { stream = s; follow(s, ++session); } };
})();
