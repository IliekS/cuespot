// The table in 3D, seen from behind the white like in a snooker simulator. Drawn with
// WebGL directly. Positions are the same millimetres as everywhere else: x to the right
// and y away as the broadcast camera sees the table, and z up from the cloth.
(function () {
  'use strict';
  const { W, L, R, BAULK, D, BLACK } = Snooker.TABLE;
  const MAX = 32;                       // balls drawn at most
  const EDGE = 50, RAIL = 130, TOP = 42, NOSE = 37;   // cushion width, table edge, rail and nose height
  const COLOURS = { red: [0.62, 0.012, 0.02], white: [0.9, 0.84, 0.66], yellow: [0.88, 0.53, 0.015], green: [0.004, 0.16, 0.09], brown: [0.22, 0.06, 0.018], blue: [0.012, 0.09, 0.56], pink: [0.86, 0.24, 0.31], black: [0.008, 0.008, 0.01] };
  const NAMES = Object.keys(COLOURS);
  const POCKETS = [[-22, -22], [W + 22, -22], [-22, L + 22], [W + 22, L + 22], [-42, L / 2], [W + 42, L / 2]];
  const HOLE = 54;                      // pocket radius

  // --- Shaders ---------------------------------------------------------------

  const f = n => Number(n).toFixed(4);
  const COMMON = `#version 300 es
    precision highp float; precision highp int;
    const float R = ${f(R)}, W = ${f(W)}, L = ${f(L)};
    const float LAMP = 1150.0;                       // height of the lamps
    const vec2 HALF = vec2(430.0, 470.0);            // half their size
    uniform mat4 uView; uniform vec3 uEye;
    uniform vec4 uBall[${MAX}];                      // x, y, how solid, colour
    uniform vec3 uColour[8]; uniform int uCount;
    vec2 lamp(int i) { return vec2(W * 0.5, L * (float(i) * 2.0 + 1.0) / 6.0); }
    vec3 film(vec3 c) { c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14); return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
    // Light reaching p on a surface facing n, less what the balls keep out.
    float lit(vec3 p, vec3 n, int self) {
      float sum = 0.0, open = 1.0;
      for (int i = 0; i < 3; i++) {
        vec3 to = vec3(lamp(i), LAMP) - p; float d2 = dot(to, to); vec3 dir = to / sqrt(d2);
        float e = max(0.0, dot(n, dir) * 0.9 + 0.1) * LAMP * LAMP / d2, seen = 1.0;
        if (e > 0.02) for (int k = 0; k < uCount; k++) {
          if (k == self) continue;
          vec3 oc = p - vec3(uBall[k].xy, R); float t = -dot(oc, dir);
          if (t < 0.0 || t > 420.0) continue;
          float gap = sqrt(max(0.0, dot(oc, oc) - t * t)) - R;
          seen *= 1.0 - uBall[k].z * (1.0 - smoothstep(-0.32, 0.32, gap / t));
        }
        sum += e * seen;
      }
      for (int k = 0; k < uCount; k++) {            // and the darkness right under a ball
        if (k == self) continue;
        vec3 to = vec3(uBall[k].xy, R) - p; float d2 = dot(to, to);
        if (d2 < 40000.0) open *= 1.0 - uBall[k].z * 0.75 * clamp(dot(n, to) / sqrt(d2) * 0.8 + 0.2, 0.0, 1.0) * R * R / max(d2, R * R);
      }
      return (sum * 0.62 + 0.2) * open;
    }
  `;

  const SOLID_VS = `${COMMON}
    layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal; layout(location=2) in float aKind;
    out vec3 vPos, vNormal; flat out int vKind;
    void main() { vPos = aPos; vNormal = aNormal; vKind = int(aKind + 0.5); gl_Position = uView * vec4(aPos, 1.0); }`;
  // Kinds of surface: 0 cloth, 1 cushion, 2 wood, 3 inside of a pocket, 4 floor, 5 legs.
  const SOLID_FS = `${COMMON}
    in vec3 vPos, vNormal; flat in int vKind; out vec4 outColour;
    uniform vec2 uPocket[6]; uniform float uFlip;    // 1 when baulk is the far end
    const vec3 BACK = vec3(0.006, 0.008, 0.012);     // the dark hall
    const vec3 CLOTH = vec3(0.006, 0.142, 0.036);
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    float noise(vec2 p) { vec2 i = floor(p), u = fract(p); u = u * u * (3.0 - 2.0 * u);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
    float mark(float d, float half_) { float w = fwidth(d) + 0.3; return (1.0 - smoothstep(half_ - w * 0.5, half_ + w * 0.5, d)) * min(1.0, 2.0 * half_ / w); }
    void main() {
      vec3 n = normalize(vNormal), eye = normalize(uEye - vPos), c;
      float far = distance(uEye, vPos), hole = 1e6;
      for (int i = 0; i < 6; i++) hole = min(hole, distance(vPos.xy, uPocket[i]));
      if (vKind < 3 && vPos.z > -1.0 && hole < ${f(HOLE)}) discard;
      if (vKind == 0) {
        float grain = noise(vPos.xy * 0.9) * 0.6 + noise(vPos.xy * vec2(0.23, 0.05)) * 0.4;
        c = CLOTH * (1.0 + (grain - 0.5) * 0.28 * exp(-far / 2200.0) + (noise(vPos.xy * 0.004) - 0.5) * 0.08);
        vec2 p = uFlip > 0.5 ? vec2(W - vPos.x, L - vPos.y) : vPos.xy;
        float line = mark(abs(p.y - ${f(BAULK)}), 1.8) * step(0.0, p.x) * step(p.x, W);
        vec2 q = p - vec2(W * 0.5, ${f(BAULK)});
        if (q.y < 0.0) line = max(line, mark(abs(length(q) - ${f(D)}), 1.8));
        c = mix(c, vec3(0.62, 0.68, 0.6), line * 0.75);
        float spot = min(min(length(q), length(vec2(abs(q.x) - ${f(D)}, q.y))), min(length(p - vec2(W, L) * 0.5), min(length(p - vec2(W * 0.5, L * 0.75)), length(p - vec2(W * 0.5, L - ${f(BLACK)})))));
        c = mix(c, vec3(0.015), mark(spot, 5.0) * 0.8);
        // The cushions keep some light from the cloth beside them.
        float side = min(min(vPos.x, W - vPos.x), min(vPos.y, L - vPos.y));
        c *= lit(vPos, n, -1) * mix(0.42, 1.0, smoothstep(-25.0, 75.0, side)) * mix(0.35, 1.0, smoothstep(${f(HOLE)}, ${f(HOLE + 34)}, hole));
        c += CLOTH * pow(1.0 - max(0.0, dot(n, eye)), 4.0) * 0.25;
      } else if (vKind == 1) {
        c = CLOTH * 1.12 * (1.0 + (noise((vPos.xy + vPos.z) * 0.9) - 0.5) * 0.25 * exp(-far / 2200.0)) * (n.z > 0.5 ? lit(vPos, n, -1) : (0.1 + 0.45 * lit(vPos, vec3(n.xy * 0.7, 0.7), -1)) * mix(0.55, 1.0, vPos.z / ${f(NOSE)}));
        c += CLOTH * pow(1.0 - abs(dot(n, eye)), 4.0) * 0.2;
      } else if (vKind == 2) {
        bool along = vPos.x < -${f(EDGE)} || vPos.x > W + ${f(EDGE)};
        vec2 g = along ? vPos.yx : vPos.xy;
        if (abs(n.z) < 0.5) g = vec2(vPos.x + vPos.y, vPos.z);
        float ring = noise(vec2(g.x * 0.006, g.y * 0.16 + noise(g * vec2(0.004, 0.03)) * 5.0)), fine = noise(g * vec2(0.03, 1.1));
        c = mix(vec3(0.085, 0.021, 0.008), vec3(0.2, 0.062, 0.022), ring * 0.75 + fine * 0.25);
        float gloss = 0.05;
        if (hole < ${f(HOLE + 24)} && n.z > 0.5) { c = vec3(0.022, 0.018, 0.015); gloss = 0.025; }   // leather round the pockets
        c *= n.z > 0.5 ? lit(vPos, n, -1) : 0.22 + 0.25 * max(0.0, dot(n, eye));
        vec3 r = reflect(-eye, n);
        if (r.z > 0.02) {
          vec2 hit = vPos.xy + r.xy * (LAMP - vPos.z) / r.z; float glow = 0.0;
          for (int i = 0; i < 3; i++) { vec2 d = abs(hit - lamp(i)) - HALF; glow += 1.0 - smoothstep(-160.0, 260.0, max(d.x, d.y)); }
          c += glow * gloss * (0.35 + 0.65 * pow(1.0 - max(0.0, dot(n, eye)), 4.0)) * 1.6;
        }
      } else if (vKind == 3) {
        c = vec3(0.02, 0.016, 0.013) * smoothstep(-90.0, 42.0, vPos.z);
      } else if (vKind == 4) {
        vec2 d = abs(vPos.xy - vec2(W, L) * 0.5) - vec2(W, L) * 0.5;
        float out_ = length(max(d, 0.0));
        c = mix(BACK, vec3(0.05, 0.062, 0.09) * (0.9 + 0.2 * noise(vPos.xy * 0.02)) * smoothstep(-150.0, 800.0, out_), exp(-out_ / 1900.0));
      } else {
        c = vec3(0.09, 0.026, 0.011) * (0.15 + 0.4 * max(0.0, dot(n, eye)));
      }
      outColour = vec4(film(c * 1.2), 1.0);
    }`;

  const BALL_VS = `${COMMON}
    layout(location=0) in vec3 aPos;
    out vec3 vN; flat out int vBall;
    void main() { vN = aPos; vBall = gl_InstanceID; gl_Position = uView * vec4(aPos * R + vec3(uBall[vBall].xy, R), 1.0); }`;
  const BALL_FS = `${COMMON}
    in vec3 vN; flat in int vBall; out vec4 outColour;
    void main() {
      vec3 n = normalize(vN), p = n * R + vec3(uBall[vBall].xy, R), eye = normalize(uEye - p), own = uColour[int(uBall[vBall].w)];
      vec3 cloth = vec3(0.006, 0.142, 0.036);
      float shade = lit(p, n, vBall);
      // Light thrown back by the cloth reaches the underside.
      vec3 c = own * (shade + cloth * 1.3 * (0.5 - 0.5 * n.z) * smoothstep(0.0, 1.1, 1.0 + n.z));
      // Polished: the lamps, the cloth and the other balls are mirrored in it.
      vec3 r = reflect(-eye, n), seen = vec3(0.012);
      float fresnel = 0.045 + 0.955 * pow(1.0 - max(0.0, dot(n, eye)), 5.0), near = 1e6;
      if (r.z > 0.02) {
        vec2 hit = p.xy + r.xy * (LAMP - p.z) / r.z;
        for (int i = 0; i < 3; i++) { vec2 d = abs(hit - lamp(i)) - HALF; seen += vec3(1.0, 0.97, 0.9) * 13.0 * (1.0 - smoothstep(-30.0, 30.0, max(d.x, d.y))); }
      } else if (r.z < -0.02) {
        vec2 hit = p.xy - r.xy * p.z / r.z;
        if (hit.x > 0.0 && hit.x < W && hit.y > 0.0 && hit.y < L) seen = cloth * 0.8 * smoothstep(0.0, 2.0, distance(hit, uBall[vBall].xy) / R);
      }
      for (int k = 0; k < uCount; k++) {
        if (k == vBall) continue;
        vec3 oc = p - vec3(uBall[k].xy, R); float b = dot(oc, r), h = b * b - dot(oc, oc) + R * R;
        if (h > 0.0 && b < 0.0 && -b - sqrt(h) < near) { near = -b - sqrt(h); vec3 m = normalize(oc + r * near); seen = uColour[int(uBall[k].w)] * (0.35 + 0.75 * max(0.0, m.z)); }
      }
      c = c * (1.0 - fresnel) + seen * fresnel;
      outColour = vec4(film(c * 1.2), uBall[vBall].z);
    }`;

  // --- Shapes ----------------------------------------------------------------

  // Everything but the balls, as triangles of [x, y, z, normal, kind].
  function tableMesh() {
    const out = [];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const unit = v => { const l = Math.hypot(...v) || 1; return v.map(q => q / l); };
    const quad = (a, b, c, d, kind, normals) => {
      const u = sub(b, a), v = sub(d, a), n = normals || Array(4).fill(unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]));
      for (const i of [0, 1, 2, 0, 2, 3]) out.push(...[a, b, c, d][i], ...n[i], kind);
    };
    const flat = (x0, y0, x1, y1, z, kind) => quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], kind);

    flat(-EDGE, -EDGE, W + EDGE, L + EDGE, 0, 0);

    // A cushion runs from s0 to s1; at(s, d) gives the point s along it, d behind its nose.
    // Its ends curve back into the pockets. in0 and in1: how far they reach round.
    const cushion = (at, s0, s1, in0, in1) => {
      const line = [], N = 10;
      for (let i = N; i >= 0; i--) { const a = i / N * Math.PI / 2; line.push([s0 - in0 * Math.sin(a), EDGE * (1 - Math.cos(a)), -Math.sin(a), Math.cos(a)]); }
      for (let i = 0; i <= N; i++) { const a = i / N * Math.PI / 2; line.push([s1 + in1 * Math.sin(a), EDGE * (1 - Math.cos(a)), Math.sin(a), Math.cos(a)]); }
      const base = at(0, 0), dir = (a, b) => { const p = at(a, -b); return [p[0] - base[0], p[1] - base[1]]; };
      for (let i = 0; i + 1 < line.length; i++) {
        const [p, q] = [line[i], line[i + 1]];
        const nose = o => [...at(o[0], o[1]), NOSE], foot = o => [...at(o[0] - o[2] * 7, o[1] + o[3] * 7), 0], back = o => [...at(o[0], EDGE), TOP];
        const face = o => { const [x, y] = dir(o[2], o[3]); return unit([x, y, -0.15]); }, up = [0, 0, 1];
        quad(foot(p), foot(q), nose(q), nose(p), 1, [face(p), face(q), face(q), face(p)]);
        quad(nose(p), nose(q), back(q), back(p), 1, [up, up, up, up]);
      }
    };
    const C = 100, CI = 50, M = 78, MI = 22;   // where the cushions end, from the corners and middle pockets
    cushion((s, d) => [s, -d], C, W - C, CI, CI);
    cushion((s, d) => [s, L + d], C, W - C, CI, CI);
    for (const x of [d => -d, d => W + d]) {
      cushion((s, d) => [x(d), s], C, L / 2 - M, CI, MI);
      cushion((s, d) => [x(d), s], L / 2 + M, L - C, MI, CI);
    }

    // Wooden rails with rounded corners.
    const ROUND = 70, corner = [];
    for (const [cx, cy, a0] of [[W + RAIL - ROUND, L + RAIL - ROUND, 0], [-RAIL + ROUND, L + RAIL - ROUND, 1], [-RAIL + ROUND, -RAIL + ROUND, 2], [W + RAIL - ROUND, -RAIL + ROUND, 3]])
      for (let i = 0; i <= 8; i++) { const a = (a0 + i / 8) * Math.PI / 2; corner.push([cx + ROUND * Math.cos(a), cy + ROUND * Math.sin(a), Math.cos(a), Math.sin(a)]); }
    const inner = ([x, y]) => [Math.min(W + EDGE, Math.max(-EDGE, x)), Math.min(L + EDGE, Math.max(-EDGE, y))];
    corner.forEach((p, i) => {
      const q = corner[(i + 1) % corner.length], n = [p[2], p[3], 0], m = [q[2], q[3], 0], up = [0, 0, 1];
      quad([p[0], p[1], TOP], [q[0], q[1], TOP], [...inner(q), TOP], [...inner(p), TOP], 2, [up, up, up, up]);
      quad([p[0], p[1], -230], [q[0], q[1], -230], [q[0], q[1], TOP], [p[0], p[1], TOP], 2, [n, m, m, n]);
    });

    for (const [x, y] of POCKETS) {
      for (let i = 0; i < 28; i++) {
        const a = i / 28 * 2 * Math.PI, b = (i + 1) / 28 * 2 * Math.PI, p = [x + HOLE * Math.cos(a), y + HOLE * Math.sin(a)], q = [x + HOLE * Math.cos(b), y + HOLE * Math.sin(b)];
        // Behind the pocket the wall reaches up to the rail, in front only to the cloth.
        const top = ([u, v]) => u < -EDGE + 2 || u > W + EDGE - 2 || v < -EDGE + 2 || v > L + EDGE - 2 ? TOP : 0;
        quad([...q, -140], [...p, -140], [...p, top(p)], [...q, top(q)], 3);
      }
      flat(x - HOLE, y - HOLE, x + HOLE, y + HOLE, -140, 3);
    }

    const FLOOR = -860;
    flat(-9000, -9000, W + 9000, L + 9000, FLOOR, 4);
    for (const x of [40, W - 40]) for (const y of [60, L * 0.36, L * 0.64, L - 60]) {
      const ring = [[-200, 62], [-330, 78], [-400, 48], [-700, 66], [-800, 44], [FLOOR, 58]];
      for (let k = 0; k + 1 < ring.length; k++) for (let i = 0; i < 16; i++) {
        const a = i / 8 * Math.PI, b = (i + 1) / 8 * Math.PI, at = ([z, r], t) => [x + r * Math.cos(t), y + r * Math.sin(t), z], n = t => [Math.cos(t), Math.sin(t), 0];
        quad(at(ring[k + 1], a), at(ring[k + 1], b), at(ring[k], b), at(ring[k], a), 5, [n(a), n(b), n(b), n(a)]);
      }
    }
    return new Float32Array(out);
  }

  function sphereMesh(rows = 28, cols = 44) {
    const out = [], at = (i, j) => { const a = i / rows * Math.PI, b = j / cols * 2 * Math.PI; return [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)]; };
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) out.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
    return new Float32Array(out);
  }

  // --- Camera ----------------------------------------------------------------

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const FOV = 40 * Math.PI / 180, NEAR = 25, FAR = 16000;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const turn = a => Math.atan2(Math.sin(a), Math.cos(a));       // angle as -pi..pi

  // Where the camera is and which way it looks. ahead: how far past the pivot it looks,
  // which puts the white low in the picture as when down on a shot. Looking down, it is less.
  function eyeOf(c) {
    const dir = [Math.cos(c.yaw), Math.sin(c.yaw)], flat = c.dist * Math.cos(c.pitch), ahead = c.ahead * c.dist * clamp(1.34 - 1.25 * c.pitch, 0, 1);
    const eye = [c.x - dir[0] * flat, c.y - dir[1] * flat, Math.max(95, R + c.dist * Math.sin(c.pitch))];
    const at = [c.x + dir[0] * ahead, c.y + dir[1] * ahead, R], v = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], l = Math.hypot(...v), fwd = v.map(q => q / l);
    const right = [Math.sin(c.yaw), -Math.cos(c.yaw), 0];
    return { eye, fwd, right, up: cross(right, fwd) };
  }
  function matrix({ eye, fwd, right, up }, aspect) {
    const t = 1 / Math.tan(FOV / 2), a = (FAR + NEAR) / (NEAR - FAR), b = 2 * FAR * NEAR / (NEAR - FAR), sx = t / aspect;
    const e = [dot(right, eye), dot(up, eye), dot(fwd, eye)], m = [];
    for (let i = 0; i < 3; i++) m.push(sx * right[i], t * up[i], -a * fwd[i], fwd[i]);
    m.push(-sx * e[0], -t * e[1], a * e[2] + b, -e[2]);
    return m;
  }

  // --- The view --------------------------------------------------------------

  // Returns null when this browser cannot draw in 3D.
  function createTable3D(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!gl) return null;
    let solid, ball, solidMesh, ballMesh, solidCount, ballCount, broken = false;

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
      const at = {};
      return { p, u: name => name in at ? at[name] : at[name] = gl.getUniformLocation(p, name) };
    }
    function mesh(data, sizes) {
      const vao = gl.createVertexArray(), stride = sizes.reduce((a, b) => a + b, 0) * 4;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      let off = 0;
      sizes.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, off); off += 4 * n; });
      return vao;
    }
    function build() {
      solid = program(SOLID_VS, SOLID_FS); ball = program(BALL_VS, BALL_FS);
      const a = tableMesh(), b = sphereMesh();
      solidMesh = mesh(a, [3, 3, 1]); solidCount = a.length / 7;
      ballMesh = mesh(b, [3]); ballCount = b.length / 3;
      for (const { p, u } of [solid, ball]) {
        gl.useProgram(p);
        gl.uniform3fv(u('uColour'), new Float32Array(NAMES.flatMap(n => COLOURS[n])));
        if (u('uPocket')) gl.uniform2fv(u('uPocket'), new Float32Array(POCKETS.flat()));
      }
      gl.enable(gl.DEPTH_TEST);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0.058, 0.07, 0.09, 1);
    }
    build();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); broken = true; });
    canvas.addEventListener('webglcontextrestored', () => { build(); broken = false; wake(); });

    let balls = [], baulk = 'near', shown = false, mode = 'cue', asked = 0, before = 0;
    const REST = 1500;           // ms the white must lie still before the camera goes to it
    let waiting = 0, spot = null, fresh = true;   // timer, where the white was last seen to stop, go there at once
    let rolled = true;           // the white has moved, so face the balls again once it stops
    // cam is where the camera is now, goal where it glides to.
    const goal = { x: W / 2, y: L / 2, yaw: Math.PI / 2, pitch: 0.27, dist: 850, ahead: 1.1 }, cam = { ...goal };
    const white = () => balls.find(b => b.colour === 'white');

    function face(x, y) { const dx = x - goal.x, dy = y - goal.y; if (Math.hypot(dx, dy) > R) goal.yaw = Math.atan2(dy, dx); }
    // Towards the reds, or the nearest colour once they are gone.
    function faceBalls() {
      const w = white(), others = balls.filter(b => b !== w), reds = others.filter(b => b.colour === 'red');
      if (reds.length) return face(reds.reduce((a, b) => a + b.x, 0) / reds.length, reds.reduce((a, b) => a + b.y, 0) / reds.length);
      const next = others.sort((a, b) => Math.hypot(a.x - goal.x, a.y - goal.y) - Math.hypot(b.x - goal.x, b.y - goal.y))[0];
      if (next) face(next.x, next.y); else goal.yaw = Math.PI / 2;
    }
    function setMode(next) {
      mode = next;
      if (mode === 'cue') { Object.assign(goal, { pitch: 0.27, dist: 850, ahead: 1.1 }); rolled = fresh = true; follow(); }
      else Object.assign(goal, { x: W / 2, y: L / 2, yaw: baulk === 'near' ? Math.PI / 2 : -Math.PI / 2, pitch: 0.68, dist: 4900, ahead: -0.18 });
      wake();
    }
    // The camera holds still while the white rolls, and only walks after it once the white
    // has rested for a while.
    function follow() {
      if (mode !== 'cue') return;
      const w = white();
      if (!w) { clearTimeout(waiting); waiting = 0; spot = null; if (!balls.length) fresh = true; return; }
      if (fresh) { fresh = false; clearTimeout(waiting); waiting = 0; stand(w); if (!w.moving) return; }
      if (w.moving || !spot || Math.hypot(w.x - spot.x, w.y - spot.y) > 15) {
        spot = { x: w.x, y: w.y };
        clearTimeout(waiting);
        waiting = setTimeout(() => { waiting = 0; const now = white(); if (mode === 'cue' && now && !now.moving) { stand(now); wake(); } }, REST);
      } else if (!waiting) stand(w);   // the same place, measured a little better
    }
    function stand(w) {
      if (Math.hypot(w.x - goal.x, w.y - goal.y) > 40) rolled = true;
      goal.x = w.x; goal.y = w.y; spot = { x: w.x, y: w.y };
      if (rolled && !w.moving) { rolled = false; faceBalls(); }
    }

    function glide(now) {
      const dt = Math.min(100, now - before); before = now;
      const k = 1 - Math.exp(-dt / 160);
      let far = 0;
      for (const [key, size] of [['x', 1], ['y', 1], ['dist', 1], ['pitch', 0.001], ['ahead', 0.001]]) { const d = goal[key] - cam[key]; cam[key] += d * k; far = Math.max(far, Math.abs(d) / size); }
      const d = turn(goal.yaw - cam.yaw); cam.yaw += d * k; far = Math.max(far, Math.abs(d) / 0.001);
      if (far < 0.5) { Object.assign(cam, goal); return false; }
      return true;
    }

    // Draws only when something changed, so a still table costs nothing.
    function wake() { if (shown && !asked) { before = performance.now() - 16; asked = requestAnimationFrame(frame); } }
    function frame(now) {
      asked = 0;
      if (!shown || broken) return;
      const more = glide(now);
      draw();
      if (more) asked = requestAnimationFrame(frame);
    }

    function draw() {
      const s = Math.min(2, window.devicePixelRatio || 1), w = Math.max(1, Math.round(canvas.clientWidth * s)), h = Math.max(1, Math.round(canvas.clientHeight * s));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const eye = eyeOf(cam), view = matrix(eye, w / h);
      // Solid balls first, then those hidden from the broadcast camera, which are see-through.
      const list = balls.slice(0, MAX).sort((a, b) => a.hidden - b.hidden), data = new Float32Array(4 * MAX), firm = list.filter(b => !b.hidden).length;
      list.forEach((b, i) => data.set([b.x, b.y, b.hidden ? 0.4 : 1, NAMES.indexOf(b.colour)], 4 * i));
      for (const { p, u } of [solid, ball]) {
        gl.useProgram(p);
        gl.uniformMatrix4fv(u('uView'), false, view); gl.uniform3fv(u('uEye'), eye.eye);
        gl.uniform4fv(u('uBall'), data); gl.uniform1i(u('uCount'), list.length);
        if (p === solid.p) { gl.uniform1f(u('uFlip'), baulk === 'far' ? 1 : 0); gl.bindVertexArray(solidMesh); gl.drawArrays(gl.TRIANGLES, 0, solidCount); }
      }
      gl.bindVertexArray(ballMesh);
      if (list.length > firm) gl.enable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, ballCount, list.length);
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    }

    // --- Mouse, touch and keyboard ---

    // The ball under the pointer, if any.
    function hit(e) {
      const b = canvas.getBoundingClientRect(), t = Math.tan(FOV / 2), u = (2 * (e.clientX - b.left) / b.width - 1) * t * b.width / b.height, v = (1 - 2 * (e.clientY - b.top) / b.height) * t;
      const { eye, fwd, right, up } = eyeOf(cam), ray = fwd.map((q, i) => q + u * right[i] + v * up[i]), l = Math.hypot(...ray);
      let best = null, near = Infinity;
      for (const q of balls) {
        const oc = [q.x - eye[0], q.y - eye[1], R - eye[2]], along = dot(oc, ray) / l, off = Math.sqrt(Math.max(0, dot(oc, oc) - along * along));
        if (along > 0 && along < near && off < R * 1.25) { best = q; near = along; }
      }
      return best;
    }
    const zoom = k => { goal.dist = clamp(goal.dist * k, 260, 6500); wake(); };
    const swing = (a, b) => { goal.yaw += a; goal.pitch = clamp(goal.pitch + b, 0.04, 1.55); wake(); };
    const down = new Map();
    let went = 0, apart = 0;
    canvas.addEventListener('pointerdown', e => { if (e.button) return; down.set(e.pointerId, [e.clientX, e.clientY]); went = down.size > 1 ? 99 : 0; apart = 0; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      const p = down.get(e.pointerId);
      if (!p) { canvas.style.cursor = mode === 'cue' && (hit(e) || {}).colour && hit(e).colour !== 'white' ? 'pointer' : 'grab'; return; }
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      went += Math.abs(dx) + Math.abs(dy); down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size === 2) {
        const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (apart) zoom(apart / d);
        apart = d;
      } else if (went > 4) { canvas.style.cursor = 'grabbing'; swing(-dx * 0.005, dy * 0.004); }
    });
    const lift = e => {
      if (!down.delete(e.pointerId)) return;
      canvas.style.cursor = 'grab'; apart = 0;
      const b = e.type === 'pointerup' && went <= 4 && mode === 'cue' && hit(e);
      if (b && b.colour !== 'white') { face(b.x, b.y); wake(); }
    };
    canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.0012)); }, { passive: false });
    canvas.addEventListener('keydown', e => {
      const act = { ArrowLeft: () => swing(0.06, 0), ArrowRight: () => swing(-0.06, 0), ArrowUp: () => swing(0, 0.05), ArrowDown: () => swing(0, -0.05), '+': () => zoom(0.88), '=': () => zoom(0.88), '-': () => zoom(1.14) }[e.key];
      if (act && !e.ctrlKey && !e.metaKey) { e.preventDefault(); act(); }
    });
    new ResizeObserver(wake).observe(canvas);

    return {
      setMode,
      // The picture is only there right after drawing it.
      picture(done) { draw(); canvas.toBlob(done); },
      show(on) { if (on && !shown) { shown = fresh = true; follow(); Object.assign(cam, goal); wake(); } else shown = on; },
      // list: balls with x, y, colour, moving and hidden.
      update(list, end) {
        const swap = end !== baulk;
        balls = list.map(b => ({ ...b, hidden: !!b.hidden })); baulk = end;
        if (swap && mode !== 'cue') setMode(mode);
        follow(); wake();
      },
    };
  }

  window.SnookerTable3D = createTable3D;
})();
