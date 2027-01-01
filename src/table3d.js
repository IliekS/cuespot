// The table in 3D, seen from behind the cue ball like in a snooker simulator. Drawn with
// WebGL directly. Positions are the same millimetres as everywhere else: x to the right
// and y away as the broadcast camera sees the table, and z up from the cloth. The table is
// modelled on the Strachan ones at tournaments: mahogany rails, pale leather over the pockets.
// For nine-ball it is a pool table with grey cloth and wood, black pockets and numbered balls.
(function () {
  'use strict';
  const { W, L, R, BAULK, D = 0, BLACK = 0 } = Snooker.TABLE, POOL = Snooker.GAME === '9ball';
  const MAX = 32;                       // balls drawn at most
  const EDGE = 50, RAIL = POOL ? 160 : 130, TOP = 42, NOSE = 37;   // cushion width, table edge, rail and nose height
  const COLOURS = POOL ? { white: [0.9, 0.86, 0.72], one: [0.88, 0.5, 0.012], two: [0.045, 0.34, 0.55], three: [0.62, 0.012, 0.02], four: [0.84, 0.23, 0.29], five: [0.115, 0.045, 0.24], six: [0.004, 0.19, 0.09], seven: [0.27, 0.07, 0.015], eight: [0.008, 0.008, 0.01], nine: [0.008, 0.008, 0.01], ten: [0.008, 0.008, 0.01] }
    : { red: [0.62, 0.012, 0.02], white: [0.9, 0.84, 0.66], yellow: [0.88, 0.53, 0.015], green: [0.004, 0.16, 0.09], brown: [0.22, 0.06, 0.018], blue: [0.012, 0.09, 0.56], pink: [0.86, 0.24, 0.31], black: [0.008, 0.008, 0.01] };
  const NAMES = Object.keys(COLOURS), USUAL = { ...COLOURS, two: [0.012, 0.055, 0.36], four: COLOURS.five, five: [0.78, 0.13, 0.012], nine: COLOURS.white, ten: COLOURS.white };   // see app.js
  // The official templates are not public. These are the figures usually given for match tables:
  // 3 1/2 inches between the jaws at the corners. In the middle 4 inches is usual, but that
  // looks too wide beside broadcast pictures seen from the same place; 92 mm fits them.
  // Pool: 4 inches at the corners, as the World Nineball Tour asks for. The middle ones open
  // from this to about 4 5/8 inches between the ends of the cushions.
  const CORNER = (POOL ? 101.6 : 88.9) / 2, MIDDLE = 92 / 2;   // pocket radii
  // Each hole is widest just where the jaws end, at the back of the cushions.
  const BACK = EDGE - CORNER / Math.SQRT2;                        // from the cushion lines to the middle of a corner pocket
  const POCKETS = [[-BACK, -BACK], [W + BACK, -BACK], [-BACK, L + BACK], [W + BACK, L + BACK], [-EDGE, L / 2], [W + EDGE, L / 2]];

  // --- Shaders ---------------------------------------------------------------

  const f = n => Number(n).toFixed(4);
  const CLOTH = POOL ? 'vec3(0.2, 0.268, 0.315)' : 'vec3(0.006, 0.142, 0.036)';
  const COMMON = `#version 300 es
    precision highp float; precision highp int;
    const float R = ${f(R)}, W = ${f(W)}, L = ${f(L)};
    const float LAMP = 1150.0;                       // height of the lamps
    const vec2 HALF = vec2(430.0, 470.0);            // half their size
    uniform mat4 uView; uniform vec3 uEye;
    uniform vec4 uBall[${MAX}];                      // x, y, how solid, colour
    uniform vec3 uColour[${NAMES.length}]; uniform int uCount;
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
  // Kinds of surface: 0 cloth, 1 cushion, 2 rails, 3 inside of a pocket and underside, 4 floor,
  // 5 legs, 6 leather, 7 net, 8 the panel under the rails, with the maker's name.
  const SOLID_FS = `${COMMON}
    in vec3 vPos, vNormal; flat in int vKind; out vec4 outColour;
    uniform vec2 uPocket[6]; uniform sampler2D uName;
    uniform float uFlip;    // 1 when baulk is the far end
    const vec3 BACK = vec3(0.006, 0.008, 0.012);     // the dark hall
    const vec3 CLOTH = ${CLOTH};
    const bool POOL = ${POOL};
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    float noise(vec2 p) { vec2 i = floor(p), u = fract(p); u = u * u * (3.0 - 2.0 * u);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
    float mark(float d, float half_) { float w = fwidth(d) + 0.3; return (1.0 - smoothstep(half_ - w * 0.5, half_ + w * 0.5, d)) * min(1.0, 2.0 * half_ / w); }
    void main() {
      vec3 n = normalize(vNormal), eye = normalize(uEye - vPos), c;
      float far = distance(uEye, vPos), hole = 1e6;
      if ((vKind == 2 || vKind > 5) && dot(n, eye) < 0.0) n = -n;
      vec2 mouth = uPocket[0];                       // the nearest pocket
      for (int i = 0; i < 6; i++) { float d = distance(vPos.xy, uPocket[i]) - (i < 4 ? ${f(CORNER)} : ${f(MIDDLE)}); if (d < hole) { hole = d; mouth = uPocket[i]; } }
      if ((vKind < 2 || (!POOL && vKind == 3 && vPos.z < -169.0)) && hole < 0.0) discard;
      if (vKind == 0) {
        float grain = noise(vPos.xy * 0.9) * 0.6 + noise(vPos.xy * vec2(0.23, 0.05)) * 0.4;
        c = CLOTH * (1.0 + (grain - 0.5) * 0.28 * exp(-far / 2200.0) + (noise(vPos.xy * 0.004) - 0.5) * 0.08);
        vec2 p = uFlip > 0.5 ? vec2(W - vPos.x, L - vPos.y) : vPos.xy;
        float line = mark(abs(p.y - ${f(BAULK)}), 1.8) * step(0.0, p.x) * step(p.x, W);
        vec2 q = p - vec2(W * 0.5, ${f(BAULK)});
        if (POOL) { if (q.y < 0.0 && p.y > 0.0) line = max(line, mark(abs(abs(q.x) - 183.0), 1.8)); }   // the break box
        else if (q.y < 0.0) line = max(line, mark(abs(length(q) - ${f(D)}), 1.8));
        c = mix(c, POOL ? vec3(0.8) : vec3(0.62, 0.68, 0.6), line * 0.75);
        float spot = min(min(length(q), length(vec2(abs(q.x) - ${f(D)}, q.y))), min(length(p - vec2(W, L) * 0.5), min(length(p - vec2(W * 0.5, L * 0.75)), length(p - vec2(W * 0.5, L - ${f(BLACK)})))));
        if (POOL) c = mix(c, vec3(0.8), mark(length(p - vec2(W * 0.5, L - ${f(BAULK)})), 6.0) * 0.8);   // the foot spot
        else c = mix(c, vec3(0.015), mark(spot, 5.0) * 0.8);
        // The cushions keep some light from the cloth beside them.
        float side = min(min(vPos.x, W - vPos.x), min(vPos.y, L - vPos.y));
        c *= lit(vPos, n, -1) * mix(0.42, 1.0, smoothstep(-25.0, 75.0, side)) * mix(0.35, 1.0, smoothstep(0.0, 34.0, hole));
        c += CLOTH * pow(1.0 - max(0.0, dot(n, eye)), 4.0) * 0.25;
      } else if (vKind == 1) {
        c = CLOTH * 1.12 * (1.0 + (noise((vPos.xy + vPos.z) * 0.9) - 0.5) * 0.25 * exp(-far / 2200.0)) * (n.z > 0.5 ? lit(vPos, n, -1) : (0.1 + 0.45 * lit(vPos, vec3(n.xy * 0.7, 0.7), -1)) * mix(0.55, 1.0, vPos.z / ${f(NOSE)}));
        c += CLOTH * pow(1.0 - abs(dot(n, eye)), 4.0) * 0.2;
        float back = max(max(-vPos.x, vPos.x - W), max(-vPos.y, vPos.y - L));
        c *= mix(0.25, 1.0, smoothstep(0.0, 3.5, ${f(EDGE)} - back));   // the groove where it meets the wood
      } else if (vKind == 2 || vKind == 8) {
        // Grain runs along each rail.
        bool along = vPos.x < -${f(EDGE)} + 1.0 || vPos.x > W + ${f(EDGE)} - 1.0;
        vec2 g = along ? vec2(vPos.y, vPos.x - vPos.z) : vec2(vPos.x, vPos.y - vPos.z);
        float ring = noise(vec2(g.x * 0.004, g.y * 0.11 + noise(g * vec2(0.003, 0.03)) * 4.0)), fine = noise(g * vec2(0.02, 0.9));
        c = mix(vec3(0.075, 0.007, 0.006), vec3(0.2, 0.022, 0.016), ring * 0.7 + fine * 0.3);
        if (POOL) c = mix(vec3(0.055, 0.052, 0.048), vec3(0.15, 0.14, 0.128), ring * 0.6 + fine * 0.4);
        float gloss = 0.045;
        if (POOL && vKind == 2 && n.z > 0.9) {       // the sights: every eighth of the length, a quarter of the width
          vec2 at = along ? vec2(abs(fract(vPos.y / L * 8.0 + 0.5) - 0.5) * L / 8.0, max(-vPos.x, vPos.x - W) - 100.0) : vec2(abs(fract(vPos.x / W * 4.0 + 0.5) - 0.5) * W / 4.0, max(-vPos.y, vPos.y - L) - 100.0);
          c = mix(c, vec3(0.75, 0.73, 0.66), mark(length(at), 6.0));
        }
        if (vKind == 8) {
          c = mix(vec3(0.05, 0.026, 0.017), vec3(0.1, 0.055, 0.036), ring * 0.7 + fine * 0.3); gloss = 0.02;
          float t = abs(n.y) > 0.5 ? (vPos.x - W * 0.5) * -sign(n.y) : (vPos.y - L * 0.5) * sign(n.x);
          if (abs(n.y) <= 0.5) t -= sign(t) * L * 0.25;         // the long sides carry it twice
          vec2 at = vec2(t / 340.0 + 0.5, (vPos.z + 148.0) / 85.0);
          float ink = texture(uName, clamp(at, 0.0, 1.0)).a;
          if (POOL) c = vec3(0.022, 0.021, 0.02) * (0.8 + 0.4 * ring);
          else if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) c = mix(c, vec3(0.5, 0.36, 0.17), ink * 0.85);
        }
        c *= mix(0.3 + 0.35 * max(0.0, dot(n, eye)), lit(vPos, n, -1), smoothstep(0.2, 0.9, n.z));
        if (vKind == 8) c *= mix(0.45, 1.0, smoothstep(-36.0, -70.0, vPos.z));   // the rail above shades it
        vec3 r = reflect(-eye, n);
        if (r.z > 0.02) {
          vec2 hit = vPos.xy + r.xy * (LAMP - vPos.z) / r.z; float glow = 0.0;
          for (int i = 0; i < 3; i++) { vec2 d = abs(hit - lamp(i)) - HALF; glow += 1.0 - smoothstep(-160.0, 200.0, max(d.x, d.y)); }
          c += glow * gloss * (0.3 + 0.7 * pow(1.0 - max(0.0, dot(n, eye)), 4.0)) * 1.6;
        }
      } else if (vKind == 6) {
        float pore = noise(vPos.xy * 0.55 + vPos.z * 0.4) * 0.6 + noise((vPos.xy + vPos.z) * 0.06) * 0.4;
        c = vec3(0.8, 0.5, 0.34) * (0.88 + 0.24 * pore);
        vec2 q = vPos.xy - mouth; float turn_ = atan(q.y, q.x);
        // A seam with its stitches runs round the skirt.
        float seam = abs(vPos.z + 4.0);
        c *= mix(0.55, 1.0, smoothstep(0.8, 2.6, seam));
        c = mix(c, vec3(0.75, 0.6, 0.45), step(0.45, fract(turn_ * 22.0)) * (1.0 - smoothstep(0.8, 1.6, abs(seam - 5.0))) * step(vPos.z, 30.0));
        if (POOL) c = vec3(0.02, 0.02, 0.022) * (0.8 + 0.4 * pore);
        float up = smoothstep(0.1, 0.9, n.z);
        c *= mix(0.2 + 0.42 * max(0.0, dot(n, eye)), lit(vPos, n, -1) * 0.95, up);
        c *= mix(0.3, 1.0, smoothstep(-1.0, 9.0, hole));
        vec3 h = normalize(eye + normalize(vec3(lamp(int(clamp(vPos.y / L * 3.0, 0.0, 2.0))), LAMP) - vPos));
        c += 0.06 * pow(max(0.0, dot(n, h)), 28.0);
      } else if (vKind == 3) {
        c = (POOL ? vec3(0.014) : vec3(0.05, 0.03, 0.02)) * smoothstep(-110.0, 42.0, vPos.z);
      } else if (vKind == 7) {
        // Knotted cord: see-through between two sets of slanting threads.
        vec2 q = vPos.xy - mouth; float a = atan(q.y, q.x) * 26.0 / 6.28318, z = vPos.z / 13.0;
        vec2 cell = abs(fract(vec2(a + z * 0.5, a - z * 0.5)) - 0.5);
        if (max(cell.x, cell.y) < 0.5 - mix(0.11, 0.2, clamp(far / 5000.0, 0.0, 1.0))) discard;
        c = vec3(0.5, 0.49, 0.45) * (0.25 + 0.3 * abs(dot(n, eye))) * mix(0.5, 1.0, smoothstep(-120.0, -190.0, vPos.z));
      } else if (vKind == 4) {
        vec2 d = abs(vPos.xy - vec2(W, L) * 0.5) - vec2(W, L) * 0.5;
        float out_ = length(max(d, 0.0));
        c = mix(BACK, vec3(0.007, 0.018, 0.12) * (0.86 + 0.28 * noise(vPos.xy * 0.02)) * (0.92 + 0.16 * noise(vPos.xy * 0.3)) * smoothstep(-150.0, 800.0, out_), exp(-out_ / 1900.0));
      } else {
        c = (POOL ? vec3(0.03, 0.029, 0.027) : vec3(0.075, 0.012, 0.009)) * (0.12 + 0.5 * pow(max(0.0, dot(n, eye)), 1.5)) * mix(0.35, 1.0, smoothstep(-170.0, -330.0, vPos.z));
      }
      outColour = vec4(film(c * 1.2), 1.0);
    }`;

  const BALL_VS = `${COMMON}
    layout(location=0) in vec3 aPos;
    out vec3 vN; flat out int vBall;
    void main() { vN = aPos; vBall = gl_InstanceID; gl_Position = uView * vec4(aPos * R + vec3(uBall[vBall].xy, R), 1.0); }`;
  const BALL_FS = `${COMMON}
    in vec3 vN; flat in int vBall; out vec4 outColour;
    uniform sampler2D uName;
    // The stripes of the 9 and 10 and the numbers in their white circles. They always face the viewer, as
    // the video does not show how a ball has turned.
    vec3 paint(vec3 own, vec3 n) {
      int id = int(uBall[vBall].w);
      if (id == 0) {           // the white has six red spots, set at a slant so that some always show
        vec3 a = abs(vec3(dot(n, vec3(2, 3, 6)), dot(n, vec3(3, -6, 2)), dot(n, vec3(6, 2, -3)))) / 7.0;
        float m = max(a.x, max(a.y, a.z)), off = sqrt(max(0.0, 1.0 - m * m)), soft = 0.01 + 0.7 * length(fwidth(n));
        return mix(own, vec3(0.6, 0.012, 0.02), 1.0 - smoothstep(0.2 - soft, 0.2 + soft, off));
      }
      vec3 d = normalize(vec3(normalize(uEye.xy - uBall[vBall].xy) * 0.94, 0.34)), side = normalize(cross(vec3(0, 0, 1), d));
      vec2 q = vec2(dot(n, side), dot(n, cross(d, side)));
      float w = 0.02 + fwidth(q.y);
      if (id > 8) own = mix(own, uColour[id == 9 ? 1 : 2], 1.0 - smoothstep(0.52 - w, 0.52 + w, abs(q.y)));
      if (dot(n, d) < 0.0) return own;
      float ink = texture(uName, vec2((float(id) - 0.5 + clamp(q.x / 0.92, -0.49, 0.49)) / 10.0, clamp(0.5 + q.y / 0.92, 0.0, 1.0))).a;
      return mix(own, mix(vec3(0.85, 0.83, 0.76), vec3(0.01), ink), 1.0 - smoothstep(0.44 - w, 0.44 + w, length(q)));
    }
    void main() {
      vec3 n = normalize(vN), p = n * R + vec3(uBall[vBall].xy, R), eye = normalize(uEye - p), own = uColour[int(uBall[vBall].w)];
      ${POOL ? 'own = paint(own, n);' : ''}
      vec3 cloth = ${CLOTH};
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
    const cushion = (at, s0, s1, jaw0, jaw1) => {
      const line = [...jaw0.map(([s, d]) => [s0 + s, d]), ...jaw1.map(([s, d]) => [s1 - s, d]).reverse()], N = jaw0.length - 1;
      // Each point with the way the cushion faces there.
      const faces = line.map((_, i) => { const a = line[i === N + 1 ? i : Math.max(0, i - 1)], b = line[i === N ? i : Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
      line.forEach((o, i) => o.push(...faces[i]));
      const base = at(0, 0), dir = (a, b) => { const p = at(a, -b); return [p[0] - base[0], p[1] - base[1]]; };
      for (let i = 0; i + 1 < line.length; i++) {
        const [p, q] = [line[i], line[i + 1]];
        // How far behind the nose, how high, and how much it faces up there.
        const shape = [[7, 0, -0.15], [1.5, NOSE - 8, -0.15], [0, NOSE - 3, 0.1], [1.2, NOSE - 0.6, 1], [4.5, NOSE + 0.6, 6]];
        // The undercut fades out along the jaw, so that its end stands flush with the pocket.
        const on = (o, [d, z], k = d * Math.min(1, 2 * (1 - o[1] / EDGE))) => [...at(o[0] - o[2] * k, Math.min(EDGE, o[1] + o[3] * k)), z], back = o => [...at(o[0], EDGE), TOP], up = [0, 0, 1];
        const face = (o, [, , z]) => { const [x, y] = dir(o[2], o[3]); return unit([x, y, z]); };
        for (let j = 0; j + 1 < shape.length; j++) { const a = shape[j], b = shape[j + 1]; quad(on(p, a), on(q, a), on(q, b), on(p, b), 1, [face(p, a), face(q, a), face(q, b), face(p, b)]); }
        const last = shape[shape.length - 1];
        quad(on(p, last), on(q, last), back(q), back(p), 1, [face(p, last), face(q, last), up, up]);
      }
    };
    // The jaws, from the back of the cushion to its nose: how far from the corner or from the
    // middle, and how deep. They curve in and then run straight into the pocket.
    // Those of a pool table are cut straight, with only the very corner rounded.
    const BEND = POOL ? 8 : 60, turnin = 45 * Math.PI / 180, slope = BEND * (1 - Math.cos(turnin)), foot = EDGE - 2 * BACK;
    const cornerJaw = [], middleJaw = [];
    for (let i = 0; i < 6; i++) cornerJaw.push([foot + (EDGE - slope) * i / 6, EDGE - (EDGE - slope) * i / 6]);
    for (let i = 0; i <= 12; i++) { const a = turnin * (1 - i / 12); cornerJaw.push([foot + EDGE - slope + BEND * (Math.sin(turnin) - Math.sin(a)), BEND * (1 - Math.cos(a))]); }
    for (let i = 0; i <= 18; i++) { const a = (1 - i / 18) * Math.PI / 2; middleJaw.push(POOL ? [MIDDLE + 13 * i / 18, EDGE * (1 - i / 18)] : [MIDDLE + 58 * (1 - Math.sin(a)), EDGE * (1 - Math.cos(a))]); }
    cushion((s, d) => [s, -d], 0, W, cornerJaw, cornerJaw);
    cushion((s, d) => [s, L + d], 0, W, cornerJaw, cornerJaw);
    for (const x of [d => -d, d => W + d]) {
      cushion((s, d) => [x(d), s], 0, L / 2, cornerJaw, middleJaw);
      cushion((s, d) => [x(d), s], L / 2, L, middleJaw, cornerJaw);
    }

    // A smooth surface through rows of points. Long faces decide the direction of the edges
    // they share with narrow ones, which keeps them flat and rounds only the edge.
    const sheet = (rows, kind, flip = 1) => {
      const n = rows.map(row => row.map(() => [0, 0, 0]));
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) {
        const u = sub(rows[i + 1][j + 1], rows[i][j]), v = sub(rows[i][j + 1], rows[i + 1][j]);
        const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) for (let k = 0; k < 3; k++) n[a][b][k] += flip * c[k];
      }
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++)
        quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1], kind, [n[i][j], n[i + 1][j], n[i + 1][j + 1], n[i][j + 1]].map(unit));
    };

    // Six mahogany rails with a rounded outer edge. They end under the leather.
    const OPEN = foot + 16, OPENM = MIDDLE + 7;            // half the room the pocket leathers take, from the cushion lines
    const edge = [[EDGE, TOP], [RAIL - 15, TOP], [RAIL - 7, TOP - 2], [RAIL - 2, TOP - 7], [RAIL, TOP - 15], [RAIL, -26], [RAIL - 3, -33], [RAIL - 14, -36]];
    const rail = (at, s0, s1, flip) => {
      sheet([s0, s1].map(s => edge.map(([d, z]) => [...at(s, d), z])), 2, flip);
      sheet([s0, s1].map(s => [[...at(s, EDGE), 0], [...at(s, EDGE), TOP]]), 1, flip);
      for (const s of [s0, s1]) quad([...at(s, EDGE), -34], [...at(s, RAIL - 5), -34], [...at(s, RAIL - 5), TOP - 8], [...at(s, EDGE), TOP - 1], 3);   // closes the ends
    };
    rail((s, d) => [s, -d], OPEN - 8, W - OPEN + 8, 1); rail((s, d) => [s, L + d], OPEN - 8, W - OPEN + 8, -1);
    for (const [s0, s1] of [[OPEN - 8, L / 2 - OPENM + 3], [L / 2 + OPENM - 3, L - OPEN + 8]]) { rail((s, d) => [-d, s], s0, s1, -1); rail((s, d) => [W + d, s], s0, s1, 1); }

    // The panel under the rails, and the underside.
    const ROUND = 88, IN = RAIL - 13, loop = [];
    for (const [cx, cy, a0] of [[W + IN - ROUND, L + IN - ROUND, 0], [-IN + ROUND, L + IN - ROUND, 1], [-IN + ROUND, -IN + ROUND, 2], [W + IN - ROUND, -IN + ROUND, 3]])
      for (let i = 0; i <= 8; i++) { const a = (a0 + i / 8) * Math.PI / 2; loop.push([cx + ROUND * Math.cos(a), cy + ROUND * Math.sin(a), Math.cos(a), Math.sin(a)]); }
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length], n = [p[2], p[3], 0], m = [q[2], q[3], 0];
      quad([p[0], p[1], -172], [q[0], q[1], -172], [q[0], q[1], -30], [p[0], p[1], -30], 8, [n, m, m, n]);
    });
    flat(-IN + 20, -IN + 20, W + IN - 20, L + IN - 20, -170, 3);

    for (const [x, y] of POCKETS) {
      const side = x < 0 ? -1 : 1, end = y < 0 ? -1 : y > L ? 1 : 0;   // which way is outwards
      const ex = side < 0 ? 0 : W, ey = end < 0 ? 0 : L;
      const [skirt, bulge] = end ? [-150, 6] : [-112, 6];
      // Is this point off the table's outline, with its rounded corners?
      const beyond = (u, v) => {
        const a = (u - ex) * side, b = end ? (v - ey) * end : Math.abs(v - y), far = RAIL + bulge, turn_ = end ? 92 : 24, wide = end ? far : OPENM;
        const p = a - (far - turn_), q = b - (wide - turn_);
        return p > 0 && q > 0 ? Math.hypot(p, q) > turn_ : a > far || (end ? b > far : false);
      };
      const past = (u, v) => end ? (u - ex) * side < -OPEN || (v - ey) * end < -OPEN : Math.abs(v - y) > OPENM;
      const reach = (a, out_) => { let r0 = 0, r1 = 400; for (let i = 0; i < 26; i++) { const r_ = (r0 + r1) / 2; if (out_(x + r_ * Math.cos(a), y + r_ * Math.sin(a))) r1 = r_; else r0 = r_; } return r0; };
      // From where the leather leaves the cushion on one side, round the back, to the other.
      const mid = end ? Math.atan2(end, side) : side < 0 ? Math.PI : 0, half = Math.PI / 2, hole = end ? CORNER : MIDDLE;
      // Its outer edge ends a little further round than its lip, along the back of the cushion.
      const wide = end ? (Math.PI * 0.75 - Math.atan2(EDGE - BACK, OPEN + BACK)) / half : 1;
      const column = a => {
        const b = mid + (a - mid) * wide, r1 = reach(b, past), r2 = reach(b, beyond), open = r1 < r2 - 0.01, q = Math.min(r1, r2);
        const lip = [x + hole * Math.cos(a), y + hole * Math.sin(a)], out_ = [x + q * Math.cos(b), y + q * Math.sin(b)];
        const far = Math.hypot(out_[0] - lip[0], out_[1] - lip[1]), to = [(out_[0] - lip[0]) / far, (out_[1] - lip[1]) / far], k = Math.min(1, far / 30);
        // Its cut ends go down inside the wood, but not where they would show beside the cushions.
        const tip = [(out_[0] - ex) * side, end ? (out_[1] - ey) * end : 0], low = open && Math.max(...tip) < RAIL - 40 ? TOP - 8 : -1e3;
        const put = (r_, z_, z = r_ < far - 2 ? z_ : Math.max(low, z_)) => [lip[0] + r_ * to[0], lip[1] + r_ * to[1], z];
        return { open, line: [put(0, TOP - 16), put(1.5 * k, TOP - 5), put(6 * k, TOP + 1), put(13 * k, TOP + 3), put(far - 14 * k, TOP + 3), put(far - 6 * k, TOP + 1), put(far - 1.5 * k, TOP - 4), put(far, TOP - 12), put(far + 1.5, -50), put(far - 3, skirt + 8), put(far - 8, skirt)] };
      };
      const N = 72;
      let run = [], was = null;
      for (let i = 0; i <= N; i++) {
        const angle = k => mid - half + 2 * half * k / N, c = column(angle(i));
        if (was !== null && c.open !== was) {        // a corner of the leather: put an edge exactly there
          let k0 = i - 1, k1 = i;
          for (let n = 0; n < 24; n++) { const k = (k0 + k1) / 2; if (column(angle(k)).open === was) k0 = k; else k1 = k; }
          run.push(column(angle(k0)).line); sheet(run, 6, 1); run = [column(angle(k1)).line];
        }
        run.push(c.line); was = c.open;
      }
      sheet(run, 6, 1);

      for (const e of [-1, 1]) {          // close the two ends of the leather
        const o = column(mid + e * half).line;
        for (let i = 1; i < 7; i++) quad(o[0], o[i], o[i + 1], o[0], 6);
      }

      // The wall reaches up to the leather behind the pocket, and only to the cloth between the jaws.
      const wall = (a0, a1, top) => {
        for (let i = 0; i < 36; i++) {
          const [p, q] = [i, i + 1].map(k => { const a = a0 + (a1 - a0) * k / 36; return [x + hole * Math.cos(a), y + hole * Math.sin(a)]; });
          quad([...q, POOL ? -172 : -110], [...p, POOL ? -172 : -110], [...p, top], [...q, top], 3);
        }
      };
      wall(mid - half, mid + half, TOP - 15); wall(mid + half, mid - half + 2 * Math.PI, 0);
      if (POOL) continue;           // its pockets are closed boxes
      // The net hangs from the leather and narrows to a rounded bottom.
      const sag = [[-104, 57], [-160, 58], [-215, 54], [-262, 45], [-292, 30], [-304, 8]];
      sheet(Array.from({ length: 33 }, (_, i) => { const a = i / 16 * Math.PI; return sag.map(([z, r_]) => [x + r_ * hole / 54 * Math.cos(a), y + r_ * hole / 54 * Math.sin(a), z]); }), 7, 1);
    }

    const FLOOR = -860;
    flat(-9000, -9000, W + 9000, L + 9000, FLOOR, 4);
    // Eight legs, or four for pool: a square block, a fluted column that narrows downwards, and a foot.
    for (const x of [70, W - 70]) for (const y of POOL ? [L * 0.16, L * 0.84] : [90, L * 0.36, L * 0.64, L - 90]) {
      const box = (h, z0, z1, kind) => { const c = [[-h, -h], [h, -h], [h, h], [-h, h]]; c.forEach((p, i) => { const q = c[(i + 1) % 4]; quad([x + p[0], y + p[1], z0], [x + q[0], y + q[1], z0], [x + q[0], y + q[1], z1], [x + p[0], y + p[1], z1], kind); }); };
      box(82, -300, -168, 5); box(66, FLOOR, -790, 5);
      flat(x - 66, y - 66, x + 66, y + 66, -790, 5); flat(x - 82, y - 82, x + 82, y + 82, -300, 5);
      const turned = [[-300, 62], [-318, 76], [-336, 66], [-350, 70], [-730, 50], [-744, 60], [-764, 62], [-790, 52]], M_ = 96;
      sheet(Array.from({ length: M_ + 1 }, (_, i) => {
        const a = i / M_ * 2 * Math.PI, dent = 4.5 * Math.max(0, Math.sin(a * 16));
        return turned.map(([z, r_]) => { const q = r_ - (z <= -350 && z >= -730 ? dent : 0); return [x + q * Math.cos(a), y + q * Math.sin(a), z]; });
      }), 5, 1);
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
    // The maker's name, as it stands on the panel under the rails. For pool, the numbers 1 to 10.
    function nameplate() {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = POOL ? 1280 : 1024; c.height = POOL ? 128 : 256;
      g.font = POOL ? '700 92px "Segoe UI", Arial, sans-serif' : '600 190px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
      if (POOL) for (let i = 0; i < 10; i++) g.fillText(String(i + 1), 128 * i + 64, 68, 96);
      else g.fillText('Strachan', 512, 132, 980);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    let usual = false, tinted = false;      // which set of balls, and the one the colours are of
    function build() {
      tinted = false;
      nameplate();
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
    const REST = 1500;           // ms all balls must lie still before the camera goes to it
    let waiting = 0, spot = null, fresh = true;   // timer, where the white was last seen to stop, go there at once
    let rolled = true;           // the white has moved, so face the balls again once it stops
    // cam is where the camera is now, goal where it glides to.
    const goal = { x: W / 2, y: L / 2, yaw: Math.PI / 2, pitch: 0.27, dist: 850, ahead: 1.1 }, cam = { ...goal };
    const white = () => balls.find(b => b.colour === 'white');

    function face(x, y) { const dx = x - goal.x, dy = y - goal.y; if (Math.hypot(dx, dy) > R) goal.yaw = Math.atan2(dy, dx); }
    // Towards the reds, or the nearest colour once they are gone. In pool the lowest
    // number is always the one to hit.
    function faceBalls() {
      const w = white(), others = balls.filter(b => b !== w), reds = others.filter(b => b.colour === 'red');
      if (reds.length) return face(reds.reduce((a, b) => a + b.x, 0) / reds.length, reds.reduce((a, b) => a + b.y, 0) / reds.length);
      const next = POOL ? others.sort((a, b) => NAMES.indexOf(a.colour) - NAMES.indexOf(b.colour))[0] : others.sort((a, b) => Math.hypot(a.x - goal.x, a.y - goal.y) - Math.hypot(b.x - goal.x, b.y - goal.y))[0];
      if (next) face(next.x, next.y); else goal.yaw = Math.PI / 2;
    }
    function setMode(next) {
      mode = next;
      if (mode === 'cue') { Object.assign(goal, { pitch: 0.27, dist: 850, ahead: 1.1 }); rolled = fresh = true; follow(); }
      else Object.assign(goal, { x: W / 2, y: L / 2, yaw: baulk === 'near' ? Math.PI / 2 : -Math.PI / 2, pitch: 0.68, dist: POOL ? 3700 : 4900, ahead: -0.18 });
      wake();
    }
    // The camera holds still during a shot, and only walks after the white once every ball
    // has rested for a while. One rolling out of sight may never be seen to stop.
    const rolling = () => balls.some(b => b.moving && (!b.hidden || b.colour === 'white'));
    function settle() {
      clearTimeout(waiting);
      waiting = setTimeout(() => {
        waiting = 0;
        const w = white();
        if (mode !== 'cue' || !w) return;
        if (rolling()) settle(); else { stand(w); wake(); }
      }, REST);
    }
    function follow() {
      if (mode !== 'cue') return;
      const w = white();
      if (!w) { clearTimeout(waiting); waiting = 0; spot = null; if (!balls.length) fresh = true; return; }
      if (fresh) { fresh = false; clearTimeout(waiting); waiting = 0; stand(w); if (!w.moving) return; }
      if (w.moving || !spot || Math.hypot(w.x - spot.x, w.y - spot.y) > 15) {
        spot = { x: w.x, y: w.y };
        settle();
      } else if (waiting && rolling()) settle();
      else if (!waiting) stand(w);   // the same place, measured a little better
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
      if (usual !== tinted) { tinted = usual; for (const { p, u } of [solid, ball]) { gl.useProgram(p); gl.uniform3fv(u('uColour'), new Float32Array(NAMES.flatMap(n => (usual && !(usual === 'pink' && n === 'four') ? USUAL : COLOURS)[n]))); } }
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
      update(list, end, set) {
        if (POOL && usual !== (set || false)) { usual = set || false; wake(); }
        const swap = end !== baulk;
        balls = list.map(b => ({ ...b, hidden: !!b.hidden })); baulk = end;
        if (swap && mode !== 'cue') setMode(mode);
        follow(); wake();
      },
    };
  }

  window.SnookerTable3D = createTable3D;
})();
