// The page: screenshot with draggable corners on the left, the table in 2D or 3D on the right.
(function () {
  'use strict';
  const S = Snooker, { W, L, R, BAULK, D, BLACK, NOSE } = S.TABLE;
  const $ = id => document.getElementById(id);
  const photo = $('photo'), table = $('table'), pc = photo.getContext('2d'), tc = table.getContext('2d');
  const overlay = $('overlay');
  // Lines over the picture stay on or off until the button is pressed.
  let lines = true;
  function setLines(on) {
    lines = on;
    $('lines').textContent = on ? 'Hide table lines' : 'Show table lines';
    drawPhoto(); drawOverlay();
  }
  let ink = pc;                 // the canvas that lines are being drawn on
  // American nine-ball and ten-ball: a pool table, and balls known by their number.
  const POOL = S.GAME === '9ball', GOLD = '#f2b90f', SPOT = '#c8202a';
  const FILL = POOL ? { white: '#f5f1e3', one: GOLD, two: '#3f9fc4', three: '#cf1f23', four: '#ee8593', five: '#5f3f86', six: '#127a55', seven: '#8f4a1f', eight: '#17181b', nine: '#17181b', ten: '#17181b' }
    : { red: '#c4161c', white: '#f5f1e3', yellow: '#f0c419', green: '#0c5a45', brown: '#7a431d', blue: '#1f57c3', pink: '#ee8fa5', black: '#17181b' };
  const NAMES = Object.keys(FILL);
  // The usual set of pool balls has a purple 4, an orange 5 and a white 9 and 10 with their stripes. The
  // colours above are those of the set made for television.
  const TV = { ...FILL }, USUAL = { ...FILL, two: '#1c3f9e', four: '#5f3f86', five: '#e8691c', nine: '#f5f1e3', ten: '#f5f1e3' };
  const STRIPE = { nine: () => GOLD, ten: () => FILL.two };
  // A third set has an orange 5 as well, but a pink 4.
  function setBalls(usual) {
    usual = usual || false;
    if (!POOL || state.usual === usual) return;
    state.usual = usual; Object.assign(FILL, usual ? USUAL : TV, usual === 'pink' ? { four: TV.four } : {});
    for (const b of $('palette').children) if (b.dataset.colour !== 'white') paint(b);
  }
  const label = name => POOL && name !== 'white' ? String(NAMES.indexOf(name)) : name;
  document.body.classList.toggle('pool', POOL);
  document.querySelector(`nav a:nth-child(${POOL ? 1 : 2})`).setAttribute('aria-current', 'page');
  if (POOL) { document.title = 'CueSpot 9-ball and 10-ball'; $('flip').textContent = 'Swap head end'; $('palette').setAttribute('aria-label', 'Ball'); }

  // Ball x and y are in mm as the camera sees the table; `baulk` says which end is which.
  const state = { img: null, source: null, corners: null, cam: null, balls: [], baulk: 'near', picked: null, adding: null, edited: false, name: 'screenshot', shift: null, shiftFrom: '', view: null };
  let drag = null;

  const say = text => { const s = $('status'); if (s.textContent !== text) s.textContent = text; };

  function load(source, width, height, name) {
    if (document.body.classList.contains('video')) { app.onPicture(); app.videoMode(false); }
    // Very large pictures are slow and gain nothing: broadcast video is at most this wide.
    const k = Math.min(1, 1920 / width);
    const c = document.createElement('canvas');
    c.width = Math.round(width * k); c.height = Math.round(height * k);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0, c.width, c.height);
    Object.assign(state, { source: c, img: g.getImageData(0, 0, c.width, c.height), balls: [], picked: null, edited: false, name });
    photo.width = c.width; photo.height = c.height;
    $('stage').classList.add('loaded');
    $('lines').hidden = false;
    const seen = (S.findTop && S.findTop(state.img)) || S.findTable(state.img), found = seen && (S.repairCorners(seen, state.view, c.width) || seen);
    state.corners = found || [[0.33, 0.12], [0.67, 0.12], [0.8, 0.88], [0.2, 0.88]].map(([x, y]) => [x * c.width, y * c.height]);
    recalibrate();
    if (found) {
      state.baulk = S.findBaulk(state.img, state.cam).end;
      detect();
    } else {
      setLines(true);   // the corner handles are needed now
      draw();
      say('I could not find the table. Drag the four corner handles to where the cushion edges meet, then choose Detect again.');
    }
  }

  function openFile(file) {
    if (!file || !file.type.startsWith('image/')) return say('That file is not a picture. Open a PNG or JPEG screenshot.');
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); load(im, im.naturalWidth, im.naturalHeight, file.name.replace(/\.[^.]+$/, '')); };
    im.onerror = () => { URL.revokeObjectURL(url); say('That picture could not be opened. Try saving it as PNG.'); };
    im.src = url;
  }

  function recalibrate() {
    // Keep each ball over the same spot in the picture while the corners move.
    const pins = state.cam && state.balls.map(b => state.cam.project(b.x, b.y, R));
    const cam = S.calibrate(state.corners, photo.width, photo.height, { shift: state.shift });
    if (!cam) return;
    state.cam = cam;
    if (pins) state.balls.forEach((b, i) => { [b.x, b.y] = cam.unproject(...pins[i], R); });
  }

  function detect() {
    if (!state.cam) return;
    say('Finding balls…');
    draw();
    // Let the message appear before the heavy work starts.
    setTimeout(() => {
      if (!state.cam) return;      // a video was started meanwhile
      const res = S.detect(state.img, state.cam);
      setBalls(res.usual); state.balls = res.balls; state.picked = null; state.edited = false;
      draw();
      if (res.error) return say(res.error + ' Move the corner handles and choose Detect again.');
      const reds = state.balls.filter(b => b.colour === 'red').length, missing = S.COLOURS.filter(c => !state.balls.some(b => b.colour === c));
      const seen = S.COLOURS.length - missing.length, lost = missing.filter(c => c !== 'ten');      // nine-ball has no 10
      if (POOL) return say(`Found ${seen} ${seen === 1 ? 'ball' : 'balls'}.${lost.length ? ` Not seen: ${lost.map(label).join(', ')}.` : ''}${fitNote()}`);
      const list = reds + (reds === 1 ? ' red' : ' reds') + (missing.length ? `. Not seen: ${missing.join(', ')}.` : ' and all the colours.');
      say(`Found ${list}${fitNote()}`);
    }, 30);
  }

  // Uses the colours on their spots to correct the camera, for this picture and later ones.
  function calibrateFromSpots() {
    const plain = S.calibrate(state.corners, photo.width, photo.height);
    if (!plain) return;
    // Same picture positions, seen through the uncorrected camera.
    const balls = state.balls.map(b => { const [x, y] = plain.unproject(...state.cam.project(b.x, b.y, R), R); return { ...b, x, y }; });
    const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    const res = S.calibrateFromSpots(state.corners, plain, balls, state.baulk);
    if (res.error === 'missing') return say(`Not calibrated. At least five colours must be on their spots, and I could not match the ${list(res.missing)}. Use a picture from just after the balls are set up, and check that the baulk end is right.`);
    if (res.error) return say('Not calibrated. Some colours are close to their spots but not on them. Try another picture from just after the balls are set up.');
    state.shift = res.shift; state.shiftFrom = state.name;
    state.view = { corners: state.corners.map(p => p.slice()), width: photo.width };
    recalibrate(); draw();
    say(`Calibrated from ${res.reds ? `the full rack (${res.reds} reds and ${res.used.length} colours)` : `${res.used.length} colours. The reds were not in a full rack, so they were not used`}. The colours now sit within ${Math.max(1, Math.round(res.worst))} mm of their spots${res.left.length ? `, leaving out the ${list(res.left)}` : ''}.`);
  }

  function clearCalibration() {
    state.shift = null; state.shiftFrom = ''; state.view = null;
    recalibrate(); draw();
    say('Calibration cleared.');
  }

  const fitNote = () => state.cam.error > photo.width * 0.006
    ? ' The corners do not quite fit a ' + (POOL ? 'nine-foot pool' : 'snooker') + ' table, so check them, and check that the picture is not cropped.' : '';

  // --- Drawing -------------------------------------------------------------

  function draw() { drawPhoto(); drawTable(); syncButtons(); }

  function path(points) {
    ink.beginPath();
    points.forEach(([x, y, z], i) => { const p = state.cam.project(x, y, z || 0); i ? ink.lineTo(...p) : ink.moveTo(...p); });
    ink.stroke();
  }

  const px = () => photo.width / (photo.clientWidth || photo.width);   // picture pixels per screen pixel

  function drawPhoto() {
    if (!state.source) return;
    pc.drawImage(state.source, 0, 0);
    if (!state.cam || !lines) return;
    const s = px();
    drawMarks(pc, s);
    for (const [x, y] of state.corners) {
      pc.beginPath(); pc.arc(x, y, 7 * s, 0, 7);
      pc.lineWidth = 2 * s; pc.strokeStyle = '#000'; pc.stroke();
      pc.lineWidth = 1.2 * s; pc.strokeStyle = '#fff'; pc.stroke();
    }
    if (drag && drag.corner !== undefined) magnify(...state.corners[drag.corner], s);
  }

  // The same lines over the playing video. They stay when the picture cuts to
  // another camera; only the rings go, because the balls are not there then.
  function drawOverlay() {
    const g = overlay.getContext('2d'), scale = window.devicePixelRatio || 1, w = Math.round(overlay.clientWidth * scale), h = Math.round(overlay.clientHeight * scale);
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    const show = state.cam && lines && !$('lines').disabled;
    $('handles').hidden = !show;
    if (!show) return;
    [...$('handles').children].forEach((b, i) => { b.style.left = 100 * state.corners[i][0] / photo.width + '%'; b.style.top = 100 * state.corners[i][1] / photo.height + '%'; });
    g.setTransform(w / photo.width, 0, 0, h / photo.height, 0, 0);
    const s = photo.width / (overlay.clientWidth || photo.width);
    drawMarks(g, s, state.live || state.placing);
    const f = drag && drag.handle && frameBox();
    if (f) magnify(...state.corners[drag.corner], s, state.frame, f[2] / photo.width, f[0], f[1]);
  }

  // The part of the video that is mapped, in its own pixels: [x, y, width, height].
  function frameBox() {
    const v = state.frame, p = state.part;
    return v && v.videoWidth ? [p[0] * v.videoWidth, p[1] * v.videoHeight, p[2] * v.videoWidth, p[3] * v.videoHeight] : null;
  }

  // Table lines and a ring around each ball.
  function drawMarks(g, s, rings = true) {
    ink = g;
    drawLines(s);
    if (rings) for (const b of state.balls) {
      ink.globalAlpha = b.hidden ? 0.45 : 1;
      const [u, v] = state.cam.project(b.x, b.y, R), r = state.cam.ballRadius(b.x, b.y);
      ink.beginPath(); ink.arc(u, v, r + s, 0, 7);
      ink.lineWidth = (b === state.picked ? 4 : 2.5) * s; ink.strokeStyle = '#fff'; ink.stroke();
      ink.lineWidth = (b === state.picked ? 2.5 : 1.2) * s; ink.strokeStyle = FILL[b.colour]; ink.stroke();
    }
    ink.globalAlpha = 1;
  }

  // Table outline and markings, as predicted from the corners.
  function drawLines(s) {
    ink.lineWidth = 1.5 * s; ink.strokeStyle = 'rgba(255,255,255,.85)';
    const nose = [[0, L], [W, L], [W, 0], [0, 0]].map(([x, y], i) => state.shift ? [x + state.shift[i][0], y + state.shift[i][1], NOSE] : [x, y, NOSE]);
    path([...nose, nose[0]]);
    // Markings predicted from the corners. They should land on the real ones.
    ink.strokeStyle = 'rgba(255,220,80,.8)'; ink.lineWidth = s;
    const at = (x, y) => state.baulk === 'near' ? [x, y] : [W - x, L - y];
    path([at(0, BAULK), at(W, BAULK)]);
    if (POOL) {
      const [x, y] = at(W / 2, L - BAULK);   // the foot spot
      path([[x - 22, y], [x + 22, y]]); path([[x, y - 22], [x, y + 22]]);
      return;
    }
    path(Array.from({ length: 31 }, (_, i) => at(W / 2 + D * Math.cos(Math.PI * i / 30), BAULK - D * Math.sin(Math.PI * i / 30))));
    for (const [x, y] of [[W / 2, L / 2], [W / 2, L * 0.75], [W / 2, L - BLACK]].map(p => at(...p))) {
      path([[x - 22, y], [x + 22, y]]); path([[x, y - 22], [x, y + 22]]);
    }
  }

  // Close-up of the corner being dragged, kept away from the pointer.
  function magnify(x, y, s, source = state.source, k = 1, x0 = 0, y0 = 0) {
    const r = 62 * s, zoom = 5 * s, cx = Math.min(photo.width - r - 6 * s, Math.max(r + 6 * s, x + (x < photo.width / 2 ? 1 : -1) * 110 * s)), cy = Math.min(photo.height - r - 6 * s, Math.max(r + 6 * s, y));
    ink.save();
    ink.beginPath(); ink.arc(cx, cy, r, 0, 7); ink.clip();
    ink.fillStyle = '#000'; ink.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    ink.imageSmoothingEnabled = false;
    ink.drawImage(source, x0 + (x - r / zoom) * k, y0 + (y - r / zoom) * k, 2 * r / zoom * k, 2 * r / zoom * k, cx - r, cy - r, 2 * r, 2 * r);
    ink.strokeStyle = 'rgba(255,255,255,.9)'; ink.lineWidth = s;
    ink.beginPath(); ink.moveTo(cx - r, cy); ink.lineTo(cx + r, cy); ink.moveTo(cx, cy - r); ink.lineTo(cx, cy + r); ink.stroke();
    ink.restore();
    ink.beginPath(); ink.arc(cx, cy, r, 0, 7); ink.lineWidth = 2 * s; ink.strokeStyle = '#fff'; ink.stroke();
  }

  const RAIL = 130, FULL_W = W + 2 * RAIL, FULL_L = L + 2 * RAIL;
  const toMap = (x, y) => [x + RAIL, L - y + RAIL], fromMap = (u, v) => [u - RAIL, L + RAIL - v];

  // Enlarged, the 2D table lies on its side with the baulk end on the left.
  let wide = false;
  const lying = () => wide && !document.body.classList.contains('in3d');

  function drawTable() {
    const k = table.width / (lying() ? FULL_L : FULL_W);
    if (!lying()) tc.setTransform(k, 0, 0, k, 0, 0);
    else if (state.baulk === 'near') tc.setTransform(0, k, -k, 0, k * FULL_L, 0);
    else tc.setTransform(0, -k, k, 0, 0, k * FULL_W);
    tc.fillStyle = POOL ? '#4d4a46' : '#4b2a17'; tc.fillRect(0, 0, FULL_W, FULL_L);
    tc.fillStyle = POOL ? '#71838f' : '#0f5a35'; tc.fillRect(RAIL - 50, RAIL - 50, W + 100, L + 100);
    tc.fillStyle = POOL ? '#8ea2b0' : '#1b7d4a'; tc.fillRect(RAIL, RAIL, W, L);
    if (POOL) {      // the sights on the rails
      tc.fillStyle = '#e9e6dc';
      const dot = (x, y) => { tc.beginPath(); tc.arc(...toMap(x, y), 7, 0, 7); tc.fill(); };
      for (let i = 1; i < 4; i++) for (const y of [-92, L + 92]) dot(W * i / 4, y);
      for (let i = 1; i < 8; i++) if (i !== 4) for (const x of [-92, W + 92]) dot(x, L * i / 8);
    }
    tc.fillStyle = '#0c0d0c';
    for (const [x, y] of [[-22, -22], [W + 22, -22], [-42, L / 2], [W + 42, L / 2], [-22, L + 22], [W + 22, L + 22]]) {
      tc.beginPath(); tc.arc(...toMap(x, y), POOL ? y === L / 2 ? 52 : 54 : y === L / 2 ? 46 : 44.5, 0, 7); tc.fill();
    }
    const at = (x, y) => state.baulk === 'near' ? toMap(x, y) : toMap(W - x, L - y);
    tc.strokeStyle = 'rgba(255,255,255,.65)'; tc.lineWidth = 6;
    tc.beginPath(); tc.moveTo(...at(0, BAULK)); tc.lineTo(...at(W, BAULK)); tc.stroke();
    if (POOL) {      // the lines of the break box, and the foot spot
      for (const x of [W / 2 - 183, W / 2 + 183]) { tc.beginPath(); tc.moveTo(...at(x, 0)); tc.lineTo(...at(x, BAULK)); tc.stroke(); }
      tc.fillStyle = 'rgba(255,255,255,.65)'; tc.beginPath(); tc.arc(...at(W / 2, L - BAULK), 9, 0, 7); tc.fill();
    } else {
      tc.beginPath();
      for (let i = 0; i <= 40; i++) { const a = Math.PI * i / 40, p = at(W / 2 + D * Math.cos(a), BAULK - D * Math.sin(a)); i ? tc.lineTo(...p) : tc.moveTo(...p); }
      tc.stroke();
      tc.fillStyle = 'rgba(255,255,255,.65)';
      for (const p of [[W / 2 - D, BAULK], [W / 2, BAULK], [W / 2 + D, BAULK], [W / 2, L / 2], [W / 2, L * 0.75], [W / 2, L - BLACK]]) {
        tc.beginPath(); tc.arc(...at(...p), 9, 0, 7); tc.fill();
      }
    }
    for (const b of state.balls) {
      const [u, v] = toMap(...(glide ? glide(b) : [b.x, b.y]));
      tc.globalAlpha = b.hidden ? 0.45 : 1;
      tc.beginPath(); tc.arc(u, v, R, 0, 7);
      tc.fillStyle = FILL[b.colour]; tc.fill();
      if (POOL) drawNumber(b.colour, u, v);
      tc.lineWidth = 3; tc.strokeStyle = 'rgba(0,0,0,.55)'; tc.stroke();
      if (b === state.picked) { tc.beginPath(); tc.arc(u, v, R + 16, 0, 7); tc.lineWidth = 9; tc.strokeStyle = '#fff'; tc.stroke(); }
    }
    tc.globalAlpha = 1;
    if (view3d) view3d.update(state.balls.map(b => { const [x, y] = glide ? glide(b) : [b.x, b.y]; return { ...b, x, y }; }), state.baulk, state.usual);
  }

  // The number, upright however the table lies, the stripe of the 9 and the spots of the white.
  function drawNumber(name, u, v) {
    tc.save(); tc.translate(u, v);
    if (lying()) tc.rotate(state.baulk === 'near' ? -Math.PI / 2 : Math.PI / 2);
    if (name === 'white') {      // six spots, of which three can be seen at once
      tc.fillStyle = SPOT;
      for (const a of [-90, 30, 150]) { tc.beginPath(); tc.arc(0.52 * R * Math.cos(a * Math.PI / 180), 0.52 * R * Math.sin(a * Math.PI / 180), 0.2 * R, 0, 7); tc.fill(); }
      tc.restore(); tc.beginPath(); tc.arc(u, v, R, 0, 7);
      return;
    }
    if (STRIPE[name]) { tc.save(); tc.beginPath(); tc.arc(0, 0, R, 0, 7); tc.clip(); tc.fillStyle = STRIPE[name](); tc.fillRect(-R, -0.62 * R, 2 * R, 1.24 * R); tc.restore(); }
    tc.fillStyle = name === 'one' || name === 'nine' ? '#111' : '#fff'; tc.font = `700 ${(name === 'ten' ? 1.25 : 1.5) * R}px "Segoe UI", system-ui, sans-serif`; tc.textAlign = 'center'; tc.textBaseline = 'middle';
    tc.fillText(label(name), 0, 0.08 * R);
    tc.restore(); tc.beginPath(); tc.arc(u, v, R, 0, 7);
  }

  // The same balls in 3D. Made the first time it is asked for.
  let view3d = null;
  function setView(solid) {
    if (solid && !view3d) {
      try { view3d = SnookerTable3D($('table3d')); } catch (e) { console.error(e); }
      if (!view3d) { $('solid').disabled = true; $('solid').title = 'This browser cannot draw in 3D'; return say('This browser cannot draw the table in 3D. Check that hardware acceleration is on.'); }
      standAt('cue');
    }
    document.body.classList.toggle('in3d', solid);
    $('flat').setAttribute('aria-pressed', String(!solid)); $('solid').setAttribute('aria-pressed', String(solid));
    state.picked = state.adding = null;
    sizeTable(); draw(); drawOverlay();
    if (view3d) view3d.show(solid);
  }
  function standAt(mode) {
    view3d.setMode(mode);
    $('behind').setAttribute('aria-pressed', String(mode === 'cue')); $('whole').setAttribute('aria-pressed', String(mode !== 'cue'));
    $('hint3d').textContent = 'Drag to look around and scroll to zoom.' + (mode === 'cue' ? ' Click a ball to line it up.' : '');
  }

  // Between looks at a video, the balls move on steadily; see motion.js.
  let glide = null, moving = 0;       // glide: where to draw a ball, while a video plays
  const motion = S.createMotion();
  function halt() { state.playing = false; glide = null; motion.reset(); }
  let frame = 0;                      // the last screen refresh that was drawn for
  function animate(now = performance.now()) {
    moving = 0; frame = now;
    if (!state.playing) return;
    const { spots, busy } = motion.at(now);
    glide = b => spots.get(b.id) || [b.x, b.y]; drawTable();
    if (busy) moving = requestAnimationFrame(animate);
  }
  function glideTo(balls, time) {
    // Counted from the refresh too: the time shown must not run ahead of the next one.
    const now = performance.now();
    motion.look(balls, time, moving && now - frame < 50 ? Math.max(frame, time) : now);
    state.playing = true;
    if (!moving) animate();
  }

  function sizeTable() {
    const w = Math.max(200, table.clientWidth) * (window.devicePixelRatio || 1);
    table.width = Math.round(w); table.height = Math.round(lying() ? w * FULL_W / FULL_L : w * FULL_L / FULL_W);
    drawTable();
  }

  function setWide(on) {
    wide = on;
    document.body.classList.toggle('wide', on);
    $('wide').textContent = on ? 'Normal size' : 'Enlarge table';
    $('wide').setAttribute('aria-pressed', String(on));
    placeFloat(); sizeTable(); drawPhoto(); drawOverlay();
  }

  // The video over the enlarged table. Smaller than LEAST, balls start to be missed.
  const LEAST = 400, BAR = 28, EDGE = 8, float = $('float'), spot = { x: null, y: 64, w: 560 };
  const between = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
  function placeFloat() {
    if (!wide || !document.body.classList.contains('video')) { float.style.width = float.style.left = float.style.top = ''; return; }
    const W0 = document.documentElement.clientWidth, H0 = innerHeight, player = $('player');
    const shape = player.clientWidth ? player.clientHeight / player.clientWidth : 9 / 16;
    const most = Math.min(W0 - 2 * EDGE, (H0 - BAR - 2 * EDGE) / shape);
    const w = Math.min(most, Math.max(LEAST, spot.w)), h = BAR + w * shape;
    // It stays at the right until it is moved.
    const x = between(spot.x === null ? W0 : spot.x, EDGE, W0 - w - EDGE), y = between(spot.y, EDGE, H0 - h - EDGE);
    Object.assign(float.style, { width: w + 'px', left: x + 'px', top: y + 'px' });
    return { x, y, w };
  }
  function dragFloat(handle, change) {
    let from = null;
    const end = () => { from = null; float.classList.remove('moving'); };
    handle.onpointerdown = e => {
      if (e.button) return;
      from = { px: e.clientX, py: e.clientY, ...placeFloat() };
      handle.setPointerCapture(e.pointerId); float.classList.add('moving');
    };
    handle.onpointermove = e => { if (from) { change(from, e.clientX - from.px, e.clientY - from.py); Object.assign(spot, placeFloat()); } };
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = end;
  }
  dragFloat($('bar'), (from, dx, dy) => { spot.x = from.x + dx; spot.y = from.y + dy; });
  for (const grip of document.querySelectorAll('.grip')) dragFloat(grip, (from, dx) => {
    const left = grip.dataset.side === 'left', room = left ? from.x + from.w - EDGE : document.documentElement.clientWidth - EDGE - from.x;
    spot.w = between(from.w + (left ? -dx : dx), LEAST, room);
    spot.x = left ? from.x + from.w - spot.w : from.x;
  });
  $('bar').onkeydown = e => {
    const step = { ArrowLeft: [-20, 0, 0], ArrowRight: [20, 0, 0], ArrowUp: [0, -20, 0], ArrowDown: [0, 20, 0], '+': [0, 0, 40], '=': [0, 0, 40], '-': [0, 0, -40] }[e.key];
    if (!step || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const at = placeFloat();
    Object.assign(spot, { x: at.x + step[0], y: at.y + step[1], w: at.w + step[2] });
    Object.assign(spot, placeFloat());
  };
  // The divider between video and table. 2D and 3D each keep their own place, as a share of
  // the width, also for the next visit.
  const divider = $('divider'), halves = divider.parentElement;
  const sideOf = () => document.body.classList.contains('in3d') ? '--side3d' : '--side';
  function setSide(px) {
    const style = getComputedStyle(halves), room = halves.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    keepSide(sideOf(), px === null ? null : (100 * between(px, 260, room - 420) / room).toFixed(2) + '%');
    placeFloat(); sizeTable(); drawPhoto(); drawOverlay();
  }
  function keepSide(name, share) {
    if (share) halves.style.setProperty(name, share); else halves.style.removeProperty(name);
    try { if (share) localStorage.setItem('snookermap' + name, share); else localStorage.removeItem('snookermap' + name); } catch { /* not allowed here: it holds until the page is closed */ }
  }
  for (const name of ['--side', '--side3d']) {
    let share = null; try { share = localStorage.getItem('snookermap' + name); } catch { /* as above */ }
    if (/^\d+(\.\d+)?%$/.test(share)) halves.style.setProperty(name, share);
  }
  {
    const side = () => $('table').parentElement.clientWidth;
    let from = null, to = 0, due = 0;
    const apply = () => { due = 0; setSide(to); }, end = () => { if (due) { cancelAnimationFrame(due); apply(); } from = null; document.body.classList.remove('dividing'); };
    divider.onpointerdown = e => { if (e.button) return; from = { x: e.clientX, w: side() }; divider.setPointerCapture(e.pointerId); document.body.classList.add('dividing'); };
    divider.onpointermove = e => { if (!from) return; to = from.w + from.x - e.clientX; due = due || requestAnimationFrame(apply); };
    divider.onpointerup = divider.onpointercancel = divider.onlostpointercapture = end;
    divider.ondblclick = () => setSide(null);
    divider.onkeydown = e => {
      const step = { ArrowLeft: 20, ArrowRight: -20 }[e.key];
      if (!step && e.key !== 'Home' || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); setSide(step ? side() + step : null);
    };
  }
  // The player's shape changes when another part of a shared page is shown.
  new ResizeObserver(() => { placeFloat(); drawOverlay(); }).observe($('player'));

  function syncButtons() {
    const ready = !!state.cam;
    for (const id of ['detect', 'flip', 'spots', 'savePng', 'saveJson']) $(id).disabled = !ready;
    $('remove').disabled = !state.picked;
    $('unspot').hidden = !state.shift;
    $('calibration').textContent = state.shift
      ? `Calibrated from “${state.shiftFrom}”. Clear this before opening pictures from another broadcast.`
      : 'For exact positions, open a picture taken just after the referee has set up the balls, before the break, and calibrate. Later pictures from the same broadcast will use it.';
    for (const b of $('palette').children) {
      b.disabled = !ready;
      b.setAttribute('aria-pressed', String(b.dataset.colour === (state.picked ? state.picked.colour : state.adding)));
    }
    $('hint').textContent = state.picked ? `Pick a ${POOL ? 'number' : 'colour'} to change this ball, or drag it to move it.`
      : state.adding ? `Click either picture to add the ${label(state.adding)}${POOL ? '' : ' ball'}.` : `Drag a ball to move it. Pick a ${POOL ? 'number' : 'colour'} to add a ball.`;
  }

  // --- Editing -------------------------------------------------------------

  const clampBall = ([x, y]) => ({ x: Math.min(W - R, Math.max(R, x)), y: Math.min(L - R, Math.max(R, y)) });

  function pointer(canvas, e) {
    const b = canvas.getBoundingClientRect();
    return [(e.clientX - b.left) * canvas.width / b.width, (e.clientY - b.top) * canvas.height / b.height];
  }
  const photoSpot = e => state.cam.unproject(...pointer(photo, e), R);
  const tableSpot = e => {
    const k = (lying() ? FULL_L : FULL_W) / table.width, [u, v] = pointer(table, e).map(q => q * k);
    return !lying() ? fromMap(u, v) : state.baulk === 'near' ? fromMap(v, FULL_L - u) : fromMap(FULL_W - v, u);
  };

  function press(canvas, spot, e) {
    if (!state.cam || document.body.classList.contains('video')) return;
    if (canvas === photo && lines) {   // no dragging corners that cannot be seen
      const p = pointer(photo, e), i = state.corners.findIndex(c => Math.hypot(c[0] - p[0], c[1] - p[1]) < 14 * px());
      if (i >= 0) {
        drag = { corner: i, dx: state.corners[i][0] - p[0], dy: state.corners[i][1] - p[1], moved: false };
        canvas.setPointerCapture(e.pointerId); return drawPhoto();
      }
    }
    const [x, y] = spot(e);
    const hit = state.balls.map(b => ({ b, d: Math.hypot(b.x - x, b.y - y) })).sort((a, c) => a.d - c.d)[0];
    if (hit && hit.d < R * 1.6 && !state.adding) {
      state.picked = hit.b;
      drag = { ball: hit.b, dx: hit.b.x - x, dy: hit.b.y - y, spot };
      canvas.setPointerCapture(e.pointerId);
    } else if (state.adding && x > -R && x < W + R && y > -R && y < L + R) {
      state.balls.push({ colour: state.adding, ...clampBall([x, y]) });
      state.adding = null; state.edited = true;
    } else state.picked = null;
    draw();
  }

  function move(canvas, e) {
    if (!drag) return;
    if (drag.corner !== undefined) {
      const p = pointer(photo, e);
      state.corners[drag.corner] = [Math.min(photo.width, Math.max(0, p[0] + drag.dx)), Math.min(photo.height, Math.max(0, p[1] + drag.dy))];
      drag.moved = true;
      recalibrate();
    } else {
      const [x, y] = drag.spot(e);
      Object.assign(drag.ball, clampBall([x + drag.dx, y + drag.dy]));
      state.edited = true;
    }
    draw();
  }

  function release() {
    const d = drag; drag = null;
    if (!d) return;
    if (d.corner !== undefined && d.moved) {
      // Never throw away hand corrections without being asked.
      if (!state.edited) return detect();
      say('Corners moved. Your edits are kept; Detect again would replace them.' + fitNote());
    }
    draw();
  }

  for (const [canvas, spot] of [[photo, photoSpot], [table, tableSpot]]) {
    canvas.addEventListener('pointerdown', e => press(canvas, spot, e));
    canvas.addEventListener('pointermove', e => move(canvas, e));
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  function paint(b) {
    const c = b.dataset.colour;
    b.style.background = STRIPE[c] ? `linear-gradient(${FILL[c]} 22%, ${c === 'nine' ? '#b8860b' : FILL.two} 22% 78%, ${FILL[c]} 78%)` : FILL[c];
  }
  for (const colour of NAMES) {
    const b = document.createElement('button');
    b.dataset.colour = colour; b.title = label(colour); paint(b); b.setAttribute('aria-label', label(colour));
    if (POOL && colour !== 'white') b.textContent = label(colour);
    if (POOL && colour === 'white') b.style.background = ['50% 24%', '73% 63%', '27% 63%'].map(at => `radial-gradient(circle at ${at}, ${SPOT} 3px, transparent 3.6px)`).join() + ',' + FILL.white;
    b.onclick = () => {
      if (state.picked) { state.picked.colour = colour; state.edited = true; } else state.adding = state.adding === colour ? null : colour;
      draw();
    };
    $('palette').append(b);
  }

  // Corner handles over the video. They sit above the player, which cannot be drawn on.
  function setCorner(i, x, y) {
    state.corners = state.corners.map((c, k) => k === i ? [Math.min(photo.width, Math.max(0, x)), Math.min(photo.height, Math.max(0, y))] : c);
    recalibrate(); drawTable(); drawOverlay();
  }
  const sendCorners = () => app.onCorners(state.corners.map(([x, y]) => [x / photo.width, y / photo.height]));
  ['far left', 'far right', 'near right', 'near left'].forEach((name, i) => {
    const b = document.createElement('button');
    let keyed = 0;
    b.setAttribute('aria-label', `Table corner, ${name}. Move it with the arrow keys`);
    b.onpointerdown = e => {
      const p = pointer(overlay, e), k = photo.width / overlay.width, [x, y] = state.corners[i];
      drag = { handle: true, corner: i, dx: x - p[0] * k, dy: y - p[1] * k, k, moved: false };
      // The player would take the pointer as soon as it left the handle, so cover it.
      $('handles').classList.add('dragging'); drawOverlay();
    };
    b.onkeydown = e => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step) return;
      e.preventDefault();
      const s = photo.width / overlay.clientWidth * (e.shiftKey ? 10 : 1), [x, y] = state.corners[i];
      setCorner(i, x + step[0] * s, y + step[1] * s);
      clearTimeout(keyed); keyed = setTimeout(sendCorners, 400);
    };
    $('handles').append(b);
  });

  addEventListener('pointermove', e => {
    if (!drag || !drag.handle) return;
    if (!e.buttons) return dropHandle();   // released somewhere this page could not see
    const p = pointer(overlay, e);
    drag.moved = true;
    setCorner(drag.corner, p[0] * drag.k + drag.dx, p[1] * drag.k + drag.dy);
  });
  function dropHandle() {
    if (!drag || !drag.handle) return;
    const moved = drag.moved;
    drag = null; $('handles').classList.remove('dragging'); drawOverlay();
    if (moved) sendCorners();
  }
  for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, dropHandle);

  function removePicked() {
    if (!state.picked) return;
    state.balls = state.balls.filter(b => b !== state.picked);
    state.picked = null; state.edited = true; draw();
  }

  // --- Buttons, files and keyboard ------------------------------------------

  function save(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $('open').onclick = () => $('file').click();
  $('file').onchange = e => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; };
  $('remove').onclick = removePicked;
  $('detect').onclick = detect;
  $('lines').onclick = () => setLines(!lines);
  $('spots').onclick = calibrateFromSpots;
  $('unspot').onclick = clearCalibration;
  $('flat').onclick = () => setView(false);
  $('solid').onclick = () => setView(true);
  $('wide').onclick = () => setWide(!wide);
  $('behind').onclick = () => standAt('cue');
  $('whole').onclick = () => standAt('table');
  $('flip').onclick = () => { state.baulk = state.baulk === 'near' ? 'far' : 'near'; draw(); };
  $('savePng').onclick = () => {
    state.picked = null; draw();
    const done = b => save(b, `${state.name}-table.png`);
    if (document.body.classList.contains('in3d')) view3d.picture(done); else table.toBlob(done);
  };
  $('saveJson').onclick = () => {
    // Saved with x from the left cushion and y from the baulk cushion, looking up the table.
    const out = {
      units: 'mm', origin: `left end of the ${POOL ? 'head' : 'baulk'} cushion`, table: { width: W, length: L },
      image: { width: photo.width, height: photo.height }, corners: state.corners.map(c => c.map(v => Math.round(v * 10) / 10)), ...(POOL ? { headEnd: state.baulk } : { baulkEnd: state.baulk, calibrated: !!state.shift }),
      balls: state.balls.map(b => {
        const [x, y] = state.baulk === 'near' ? [b.x, b.y] : [W - b.x, L - b.y], [u, v] = state.cam.project(b.x, b.y, R);
        return { ...(POOL ? { ball: label(b.colour) } : { colour: b.colour }), x: Math.round(x), y: Math.round(y), pixel: [Math.round(u), Math.round(v)] };
      }),
    };
    save(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), `${state.name}-balls.json`);
  };
  $('example').onclick = () => {
    say('Drawing an example frame…');
    setTimeout(() => {
      const cam = SnookerDemo.broadcastCamera(1280, 720), rand = SnookerDemo.random((Math.random() * 1e9) | 0);
      const f = SnookerDemo.render(cam, SnookerDemo.scatter(rand, 10), {});
      const c = document.createElement('canvas'); c.width = f.width; c.height = f.height;
      c.getContext('2d').putImageData(new ImageData(f.data, f.width, f.height), 0, 0);
      state.shift = state.view = null;   // a calibration from real footage does not apply here
      load(c, c.width, c.height, 'example');
    }, 30);
  };
  addEventListener('paste', e => { const f = [...e.clipboardData.files][0]; if (f) openFile(f); });
  addEventListener('dragover', e => { e.preventDefault(); $('stage').classList.add('drag'); });
  addEventListener('dragleave', () => $('stage').classList.remove('drag'));
  addEventListener('drop', e => { e.preventDefault(); $('stage').classList.remove('drag'); openFile(e.dataTransfer.files[0]); });
  addEventListener('keydown', e => {
    if (e.key === 'Delete' || e.key === 'Backspace') removePicked();
    if (e.key === 'Escape') { state.picked = state.adding = null; draw(); }
  });
  addEventListener('resize', () => { placeFloat(); sizeTable(); drawPhoto(); drawOverlay(); });
  sizeTable(); syncButtons();

  // --- Used by video.js ------------------------------------------------------

  const app = window.SnookermapApp = {
    say,
    onPicture() {},
    onCorners() {},
    // part: the share of the video that is mapped, as fractions. Kept when left out.
    setFrame(video, part = state.part || [0, 0, 1, 1]) { state.frame = video; state.part = part; $('byHand').hidden = !video || !!state.cam; $('refind').hidden = !video || !state.cam; },
    dragging: () => !!(drag && drag.handle),
    placing: () => !!state.placing,
    placed() { if (state.placing) { state.placing = false; drawOverlay(); } },
    // Starts from a typical camera view, for videos where the table is not found.
    placeCorners() {
      const v = state.frame, f = frameBox();
      if (!f) return;
      const k = Math.min(1, 1280 / f[2]), w = photo.width = Math.round(f[2] * k), h = photo.height = Math.round(f[3] * k);
      state.corners = [[0.33, 0.25], [0.67, 0.25], [0.8, 0.85], [0.2, 0.85]].map(([x, y]) => [x * w, y * h]);
      state.placing = true; state.baulk = 'far'; setLines(true);
      recalibrate(); drawTable(); syncButtons(); app.setFrame(v); drawOverlay();
    },
    forget() {
      Object.assign(state, { balls: [], cam: null, shift: null, live: false, placing: false });
      drawTable(); syncButtons(); app.setFrame(state.frame); drawOverlay();
    },
    videoMode(on, name) {
      document.body.classList.toggle('video', on);
      Object.assign(state, { balls: [], cam: null, picked: null, adding: null, shift: null, shiftFrom: '', view: null });
      state.live = state.placing = false; halt(); drag = null; $('handles').classList.remove('dragging');
      $('lines').hidden = !on; $('lines').disabled = false; $('lines').title = '';
      if (on) { state.name = name; state.source = null; $('stage').classList.remove('loaded'); }
      placeFloat(); sizeTable(); syncButtons(); drawOverlay();
    },
    // Old browsers would capture the lines along with the video.
    noLines() { $('lines').disabled = true; $('lines').title = 'Lines over the video need Chrome or Edge 132 or newer'; drawOverlay(); },
    // Off while the picture shows something other than the table that was found.
    setLive(on) { if (state.live !== on) { state.live = on; drawOverlay(); } },
    // Balls caught rolling stay where they were last seen.
    freeze() { for (const b of state.balls) b.moving = false; halt(); drawTable(); },
    showTable({ balls, baulk, corners, shift, width, height, usual }, time) {
      setBalls(usual);
      if (!state.cam) setTimeout(() => app.setFrame(state.frame));
      if (photo.width !== width || photo.height !== height) { photo.width = width; photo.height = height; }
      Object.assign(state, { balls, baulk, corners, shift, cam: S.calibrate(corners, width, height, { shift }) });
      glideTo(balls, time); drawOverlay(); syncButtons();
    },
  };
})();
