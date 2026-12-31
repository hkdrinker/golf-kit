// Shot tracer: finds the ball, the strike and the flight, and works out the whole flight. Plain arrays only, so it can be tested without a phone.
// Screen positions are relative to the ball on the ground and in picture widths. t is video time in seconds after the strike.

/** Typical ball speed (m/s), launch angle (degrees) and spin (rad/s) of an amateur. Only a starting point: the tracked ball decides where it is seen. */
export const TYPICAL = { Driver: [60, 13, 300], '3W': [56, 13, 390], '5W': [54, 14, 440], '5H': [52, 15, 470], '5i': [50, 16, 540], '6i': [48, 17.5, 600], '7i': [46, 19.5, 660], '8i': [43, 21.5, 730], '9i': [40, 24, 800], PW: [37, 27, 860], '56W': [32, 31, 920], '60W': [29, 34, 940] };
const STEP = 0.02;

/** Flight of a golf ball with drag and lift: positions every STEP seconds (0.02 unless given), in metres [forward, up, right], until it is back on the ground. */
export function fly(v, launch, side, curve, spin, STEP = 0.02) {
  const c = Math.cos(launch), p = [0, 0, 0], V = [v * c * Math.cos(side), v * Math.sin(launch), v * c * Math.sin(side)], out = [[0, 0, 0]];
  for (let n = 0; n < 700; n++) {
    const s = Math.hypot(...V), S = 0.02135 * spin / s, k = 0.01871 * s, cd = 0.23 + 0.35 * S, cl = Math.min(0.32, 0.75 * S ** 0.6), h = Math.hypot(V[0], V[2]) || 1;
    // Lift points up, at right angles to the flight. curve tilts it to one side, which bends the shot.
    const up = [-V[1] * V[0] / h / s, h / s, -V[1] * V[2] / h / s], right = [-V[2] / h, 0, V[0] / h], cu = Math.cos(curve), su = Math.sin(curve);
    for (let i = 0; i < 3; i++) V[i] += (k * s * (cl * (up[i] * cu + right[i] * su) - cd * V[i] / s) - (i === 1 ? 9.81 : 0)) * STEP;
    for (let i = 0; i < 3; i++) p[i] += V[i] * STEP;
    out.push([...p]);
    if (p[1] < 0 && n > 2) break;
  }
  return out;
}

// What is fitted: ball speed, launch, side, curve, distance and height of the phone, its lens, and the exact moment of the strike.
const SPREAD = [0.16, 0.09, 0.12, 0.2, 0.3, 0.35, 0.12, 0.4];
/** The flight as the phone sees it. cam: { x, y (ball from the middle of the picture), long (longest side) }, all in picture widths. */
function view(q, typ, cam, frame) {
  const path = fly(typ[0] * Math.exp(q[0]), Math.max(0.03, typ[1] * Math.PI / 180 + q[1]), q[2], q[3], typ[2]);
  const D = 3.2 * Math.exp(q[4]), h = Math.max(0.2, 1.15 + q[5]), F = 0.78 * cam.long * Math.exp(q[6]);
  const e = Math.atan(cam.y / F) - Math.atan(h / D), ce = Math.cos(e), se = Math.sin(e), z0 = D * ce - h * se, X = cam.x * z0 / F, T = (path.length - 1) * STEP;
  const at = s => {
    const u = Math.max(0, Math.min(T, s)) / STEP, i = Math.min(path.length - 2, Math.floor(u)), f = u - i, a = path[i], b = path[i + 1];
    const Z = D + a[0] + (b[0] - a[0]) * f, Y = a[1] + (b[1] - a[1]) * f - h, R = X + a[2] + (b[2] - a[2]) * f, z = Math.max(0.3, Z * ce + Y * se);
    return { x: F * R / z - cam.x, y: -F * (Y * ce - Z * se) / z - cam.y, near: Math.min(1, z0 / z) };
  };
  return { T, at, late: (q[7] - 0.5) * frame };
}
const highest = f => { let b = { y: 9 }; for (let i = 0; i <= 80; i++) { const s = f.T * (i / 80) ** 1.5, p = f.at(s); if (p.y < b.y) b = { ...p, s }; } return b; };

/** Solves a small set of equations (Gauss-Newton step). */
function solve(A, b) {
  const n = b.length; A = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}
export function fitView(T, slow) {
  const typ = TYPICAL[T.club] || TYPICAL['7i'], frame = 1 / (T.fps || 30), found = T.found || [], hand = T.top || T.land;
  let near = 0.03;                                               // how far off a tracked point may be: loose at first, so that the search does not get stuck
  const wrong = q => {
    const f = view(q, typ, T.cam, frame / slow), r = q.map((v, i) => v / (SPREAD[i] * (hand && i > 0 && i < 4 ? 2 : 1)));
    for (const p of found) { const g = f.at(p.t / slow + f.late), d = Math.hypot(g.x - p.x, g.y - p.y) / near, w = (p.w || 1) * (d > 3 ? Math.sqrt(3 / d) : 1); r.push(w * (g.x - p.x) / near, w * (g.y - p.y) / near); }
    if (hand) {
      const top = highest(f), end = f.at(f.T);
      if (T.top) r.push((top.x - T.top.x) / 0.01, (top.y - T.top.y) / 0.01);
      if (T.land) r.push((end.x - T.land.x) / 0.01, (end.y - T.land.y) / 0.01);
    }
    return r;
  };
  let q = SPREAD.map(() => 0), cost;
  for (near of found.length ? [0.03, 0.01, 0.004] : [0.004]) {
    let r = wrong(q), damp = 0.01; cost = r.reduce((a, v) => a + v * v, 0);
    for (let n = 0; n < 30; n++) {
      const J = q.map((v, i) => { const h = SPREAD[i] * 1e-3, p = [...q]; p[i] += h; return wrong(p).map((x, k) => (x - r[k]) / h); });
      const A = J.map((a, i) => J.map((b, j) => a.reduce((s, x, k) => s + x * b[k], 0) * (i === j ? 1 + damp : 1))), d = solve(A, J.map(a => -a.reduce((s, x, k) => s + x * r[k], 0)));
      const p = q.map((v, i) => v + Math.max(-2 * SPREAD[i], Math.min(2 * SPREAD[i], d[i]))), s = wrong(p), c = s.reduce((a, v) => a + v * v, 0);
      if (c < cost) { const done = cost - c < 1e-4 * cost; q = p; r = s; cost = c; damp = Math.max(1e-4, damp / 5); if (done) break; } else if ((damp *= 8) > 1e6) break;
    }
  }
  return { ...view(q, typ, T.cam, frame / slow), q, cost, slow };
}

/** Everything known about where the ball was, relative to the tee and in time order. Tracked points that disagree with the nearest tap are left out. */
export function pointsOf(T) {
  const a = T.asp, found = T.found || [], taps = (T.marks || []).map(m => ({ t: (m.n - T.impact) / (T.fps || 30), x: m.x - T.tee.x, y: (m.y - T.tee.y) * a, w: m.rough ? 0.5 : 1.6, rough: m.rough, tap: true })).filter(p => p.t > 0).sort((p, q) => p.t - q.t);
  if (!taps.length) return found;
  const bad = taps.map(p => { const i = found.findIndex(q => q.t >= p.t), q = found[i], o = found[i - 1]; if (i < 1) return i === 0 && Math.hypot(q.x - p.x, q.y - p.y) > 0.25 || i < 0 && found.length > 0 && p.t - found.at(-1).t < 0.1 && Math.hypot(found.at(-1).x - p.x, found.at(-1).y - p.y) > 0.05; const u = (p.t - o.t) / (q.t - o.t || 1); return Math.hypot(o.x + (q.x - o.x) * u - p.x, o.y + (q.y - o.y) * u - p.y) > 0.012; });
  // One tap that disagrees replaces the points around it. Two or more mean that the tracking went wrong there.
  const many = bad.filter(Boolean).length > 1, keep = found.filter(q => { let b = 0; taps.forEach((p, i) => { if (Math.abs(p.t - q.t) < Math.abs(taps[b].t - q.t)) b = i; }); return !(bad[b] && (many || Math.abs(taps[b].t - q.t) < 0.13 * (T.slow || 1))) && taps.every(p => Math.abs(p.t - q.t) > 0.001); });
  return [...keep, ...taps].sort((p, q) => p.t - q.t);
}

/** How many times slower than real life the video plays, judged from how fast the ball leaves. */
export function guessSlow(T) {
  if (T.fps >= 100) return 1;
  const found = pointsOf(T); if (found.length < 3) return 1;
  return [1, 4, 8].map(s => ({ s, c: fitView({ ...T, found, top: null, land: null }, s).cost + (s === 1 ? 0 : 6) })).sort((a, b) => a.c - b.c)[0].s;
}

/**
 * The whole flight. T: { cam, tee, impact, fps, club, found: [{t,x,y}], marks: [{n,x,y}] (frames where the golfer tapped the ball, 0 to 1 in the picture), slow, pace, clip (seconds of video after the strike), top, land (points moved by hand) }.
 * Where the ball was tracked or tapped the line follows it. Between those moments and after them it is the flight of a real ball.
 */
export function buildCurve(T) {
  if (!T.cam) return null;
  const slow = T.slow || 1, pace = T.pace || 1, all = pointsOf(T), taps = all.filter(p => p.tap);
  let pts = all, f = fitView({ ...T, found: pts }, slow);
  // Top or landing moved far away from the tracked ball means that the wrong thing was tracked. Taps always count.
  const auto = pts.filter(p => !p.tap);
  if ((T.top || T.land) && auto.length && auto.reduce((a, p) => { const g = f.at(p.t / slow + f.late); return a + Math.hypot(g.x - p.x, g.y - p.y); }, 0) / auto.length > 0.02) { pts = taps; f = fitView({ ...T, found: pts }, slow); }
  const top = highest(f), seen = pts.length ? Math.min(f.T, pts.at(-1).t / slow + f.late) : 0;
  const N = 200, len = [0], S = i => f.T * (i / N) ** 1.5; let a = f.at(0); for (let i = 1; i <= N; i++) { const b = f.at(S(i)); len.push(len[i - 1] + Math.hypot(b.x - a.x, b.y - a.y)); a = b; }
  const along = s => { const u = N * (Math.max(0, Math.min(f.T, s)) / f.T) ** (1 / 1.5), i = Math.min(N - 1, Math.floor(u)); return (len[i] + (len[i + 1] - len[i]) * (u - i)) / len[N]; };
  // What is left between the worked-out flight and the points is spread out as one smooth bend, so no single point can put a kink in the line.
  const off = [{ l: 0, x: 0, y: 0, e: 0.0005 }], add = (s, p, e, most) => { const g = f.at(s), x = p.x - g.x, y = p.y - g.y, k = Math.min(1, most / (Math.hypot(x, y) || 1)); off.push({ l: along(s), x: x * k, y: y * k, e }); };
  for (const p of pts) { const s = p.t / slow + f.late, g = f.at(s); if (s > 0 && (p.tap || Math.hypot(p.x - g.x, p.y - g.y) < 0.03)) add(s, p, p.rough ? 0.012 : p.tap ? 0.0025 : 0.004, 0.05); }
  if (T.top) add(top.s, T.top, 0.003, 0.04);
  if (T.land) add(f.T, T.land, 0.003, 0.04);
  const wide = l => Math.exp(-((l / 0.22) ** 2) / 2), K = off.map((p, i) => off.map((q, j) => 0.0025 * wide(p.l - q.l) + (i === j ? p.e ** 2 : 0))), kx = off.length > 1 ? solve(K, off.map(p => p.x)) : [0], ky = off.length > 1 ? solve(K, off.map(p => p.y)) : [0];
  const pos = s => { const g = f.at(s), l = along(s); let x = 0, y = 0; for (let i = 0; i < off.length; i++) { const k = 0.0025 * wide(l - off[i].l); x += k * kx[i]; y += k * ky[i]; } return { ...g, x: g.x + x, y: g.y + y }; };
  // Video time to flight time. After the clip ends, the rest plays at normal speed.
  const clip = T.clip ?? 1e9, stretch = s => s <= seen ? s : seen + (s - seen) * pace, real = t => stretch((t <= clip ? t / slow : clip / slow + t - clip) + f.late);
  const need = (f.T <= seen ? f.T : seen + (f.T - seen) / pace) - f.late, end = need * slow <= clip ? need * slow : clip + need - clip / slow;
  return { T: end, air: need, flight: f.T, seen, real, pos, top: highest({ T: f.T, at: pos }), land: pos(f.T), tracked: pts.length };
}

/* ---------- finding things in the video ---------- */

/** Small things that move in `cur` but are in neither neighbour frame. Grey images, one byte per pixel. Best first. */
export function movingSpots(prev, cur, next, W, H, { threshold = 14, most = 140 } = {}) {
  const mask = new Uint8Array(W * H), stack = [], spots = [], big = W * 0.05;
  for (let i = 0; i < mask.length; i++) { const a = cur[i] - prev[i], b = cur[i] - next[i]; if ((a > threshold && b > threshold) || (a < -threshold && b < -threshold)) mask[i] = 1; }
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s]) continue;
    let n = 0, sx = 0, sy = 0, sw = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    stack.push(s); mask[s] = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0, w = Math.abs(cur[i] - prev[i]);
      n++; sx += x * w; sy += y * w; sw += w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * W + X; if (X >= 0 && X < W && Y >= 0 && Y < H && mask[j]) { mask[j] = 0; stack.push(j); } }
    }
    const wide = x1 - x0 + 1, tall = y1 - y0 + 1; if (n > 1 && Math.max(wide, tall) < big) spots.push({ x: sx / sw, y: sy / sw, s: sw / Math.sqrt(n) * n / (wide * tall), n });
  }
  return spots.sort((a, b) => b.s - a.s).slice(0, most);
}

/**
 * The spots that best follow one ball leaving the ground. frames: [{ i, spots }], i = frames after the last one with the ball on the ground. tee in the same pixels.
 * At first a ball flies straight, so on screen it stays on one line from the tee and slows down: r = g t / (1 + k t).
 */
export function findFlight(frames, tee, W, fps) {
  const list = [];
  for (const f of frames) for (const p of f.spots) { const x = (p.x - tee.x) / W, y = (p.y - tee.y) / W, r = Math.hypot(x, y); if (y < -0.03 && Math.abs(x) < -y * 0.7) list.push({ i: f.i, t: f.i / fps, x, y, r, n: p.n, a: Math.atan2(x, -y) }); }
  const early = list.filter(p => p.i <= frames[0].i * 7), byFrame = new Map(); for (const p of list) byFrame.set(p.i, [...(byFrame.get(p.i) || []), p]);
  let best = null; const each = frames[0].i;
  const follow = (a, g, k, late) => {
    let q = 0, o = null; const hit = [], sin = Math.sin(a), cos = Math.cos(a);
    for (const [i, ps] of byFrame) {
      const t = i / fps - late; if (t <= 0) continue; const r = g * t / (1 + k * t), tol = 0.006 + 0.012 * r; let b = null, bd = tol, crowd = 0;
      for (const p of ps) { const along = p.x * sin - p.y * cos, d = Math.hypot((along - r) * 0.8, p.x * cos + p.y * sin); if (d < tol * 4) crowd++; if (d < bd) { bd = d; b = p; } }
      // A ball is there in nearly every picture and gets smaller bit by bit. Pieces of a club, a glove or clothes come and go, jump in size, and have others around them.
      if (b) { hit.push(b); q += (1 - 0.6 * bd / tol) * (o ? Math.exp(-0.7 * Math.max(0, Math.abs(Math.log(b.n / o.n)) - 0.35)) / Math.sqrt(Math.max(1, (i - o.i) / each)) : 0.5) / (1 + 0.4 * (crowd - 1)); o = b; }
    }
    return { q, hit };
  };
  for (let m = 0; m < early.length; m++) for (let n = 0; n < early.length; n++) {
    const p = early[m], s = early[n]; if (s.i <= p.i || s.r < p.r * 1.08 || Math.abs(s.a - p.a) > 0.03 + 0.004 / p.r) continue;
    for (const late of [0, 0.5, 1]) {
      const t1 = p.t - late / fps, t2 = s.t - late / fps; if (t1 <= 0) continue;
      const k = (p.r * t2 - s.r * t1) / (t1 * t2 * (s.r - p.r)), g = p.r * (1 + k * t1) / t1;
      if (!(k > 0.3 && k < 30) || g < 0.6 || g > 25 || g / k > 3) continue;          // not how a ball flies away from the phone
      const a = (p.a + 2 * s.a) / 3, c = follow(a, g, k, late / fps); if (!best || c.q > best.q) best = { ...c, a, g, k, late: late / fps };
    }
  }
  if (!best) return null;
  const run = []; for (const p of best.hit.sort((x, y) => x.i - y.i)) { if (run.length && (p.i - run.at(-1).i > 4 * frames[0].i || p.r < run.at(-1).r - 0.004)) break; run.push(p); }
  if (run.length < 6 || run[0].i > 5 * frames[0].i || best.q < 4) return null;
  return { points: run.map(({ i, t, x, y }) => ({ i, t, x, y })), q: best.q };
}

/** Follows the ball further, when it is a tiny slow speck. patches: [{ i, grey }] of one part of the picture (w × h at x0, y0). guess(t) says where the ball should be. Returns more points; lost is set when the ball is gone for good. */
export function followBall(patches, w, h, x0, y0, tee, W, fps, last, guess) {
  const out = [], med = new Uint8Array(12); let off = { x: 0, y: 0 }, lost = 0;
  for (let n = 0; n < patches.length && lost < 8; n++) {
    const { i, grey } = patches[n]; if (i <= last) continue;
    const near = patches.filter((_, m) => Math.abs(m - n) > 2 && Math.abs(m - n) <= 7).slice(0, 12).map(p => p.grey); if (near.length < 4) break;
    const g = guess(i / fps), cx = Math.round((g.x + off.x) * W + tee.x - x0), cy = Math.round((g.y + off.y) * W + tee.y - y0), R = Math.max(5, Math.round(W * 0.009)); let b = null, noise = 0, count = 0;
    if (cx < R + 2 || cy < R + 2 || cx > w - R - 3 || cy > h - R - 3) break;
    const diff = (x, y) => { const j = y * w + x; near.forEach((q, m) => { med[m] = q[j]; }); const s = med.subarray(0, near.length).sort(); return grey[j] - s[near.length >> 1]; }, d = new Map(), D = (x, y) => { const j = y * w + x; let v = d.get(j); if (v === undefined) d.set(j, v = diff(x, y)); return v; };
    for (let y = cy - R; y < cy + R; y++) for (let x = cx - R; x < cx + R; x++) { const v = Math.abs(D(x, y) + D(x + 1, y) + D(x, y + 1) + D(x + 1, y + 1)); noise += v; count++; if (!b || v > b.v) b = { v, x: x + 0.5, y: y + 0.5 }; }
    if (b.v < 24 || b.v < 5 * noise / count) { lost++; continue; }
    const p = { i, t: i / fps, x: (b.x + x0 - tee.x) / W, y: (b.y + y0 - tee.y) / W }; if (out.length + lost > 2 && Math.hypot(p.x - g.x - off.x, p.y - g.y - off.y) > 0.005 + 0.0015 * lost) { lost++; continue; }     // a ball does not jump about
    out.push(p); lost = 0; off = { x: off.x * 0.5 + (p.x - g.x) * 0.5, y: off.y * 0.5 + (p.y - g.y) * 0.5 };
  }
  out.lost = lost >= 8;
  return out;
}

/**
 * The ball near a place that was tapped: the clearest small thing within R pixels that is in this picture and not in the ones before and after it. Grey pictures of one part of the video, w wide.
 * Returns { x, y }, or null when nothing stands out clearly: then the tap itself is the better answer.
 */
export function ballNear(prev, cur, next, w, h, x, y, R) {
  const far = Math.ceil(R * 1.6), x0 = Math.max(1, Math.round(x) - far), x1 = Math.min(w - 2, Math.round(x) + far), y0 = Math.max(1, Math.round(y) - far), y1 = Math.min(h - 2, Math.round(y) + far), W = x1 - x0 + 1, H = y1 - y0 + 1; if (W < 5 || H < 5) return null;
  const d = new Float32Array(W * H), D = i => { const a = cur[i] - prev[i], b = cur[i] - next[i]; return a > 0 && b > 0 ? Math.min(a, b) : a < 0 && b < 0 ? Math.min(-a, -b) : 0; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (y0 + j) * w + x0 + i; d[j * W + i] = (D(k) * 2 + D(k - 1) + D(k + 1) + D(k - w) + D(k + w)) / 6; }
  const noise = [...d].sort((a, b) => a - b)[Math.floor(d.length * 0.8)], level = Math.max(5, noise * 3), seen = new Uint8Array(d.length), found = [];
  for (let s = 0; s < d.length; s++) {
    if (seen[s] || d[s] < level) continue;
    const stack = [s]; seen[s] = 1; let n = 0, sx = 0, sy = 0, sw = 0, top = 0, a0 = W, a1 = 0, b0 = H, b1 = 0;
    while (stack.length) { const q = stack.pop(), i = q % W, j = (q / W) | 0; n++; sx += i * d[q]; sy += j * d[q]; sw += d[q]; top = Math.max(top, d[q]); a0 = Math.min(a0, i); a1 = Math.max(a1, i); b0 = Math.min(b0, j); b1 = Math.max(b1, j); for (const [u, v] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { const t = v * W + u; if (u >= 0 && u < W && v >= 0 && v < H && !seen[t] && d[t] >= level) { seen[t] = 1; stack.push(t); } } }
    const long = Math.max(a1 - a0, b1 - b0) + 1, thin = Math.min(a1 - a0, b1 - b0) + 1; if (n < 2 || long > R * 1.5 || thin < long * 0.22 || a0 === 0 || b0 === 0 || a1 === W - 1 || b1 === H - 1) continue;          // a ball is small and round, a club is long
    const px = x0 + sx / sw, py = y0 + sy / sw, off = Math.hypot(px - x, py - y); if (off <= R) found.push({ x: px, y: py, s: top * (1 - 0.5 * off / R) });
  }
  found.sort((a, b) => b.s - a.s);
  return found.length && (found.length === 1 || found[0].s > found[1].s * 1.35) ? { x: found[0].x, y: found[0].y } : null;
}

/** Places where a small light round thing lies still and is then gone for good: the ball. pics: grey pictures over the whole clip, in order. Returns [{ x, y, r, from, to }], best first; it left between pictures from and to. */
export function ballsThatLeft(pics, W, H) {
  const N = pics.length, seen = [], top = Math.floor(H * 0.5), mid = (list, i) => { const v = list.map(p => p[i]).sort((a, b) => a - b); return v[v.length >> 1]; };
  for (let s = 1; s < N - 1; s++) {
    const A = pics.slice(Math.max(0, s - 5), s), B = pics.slice(s, s + 5), mask = new Uint8Array(W * H), up = new Int16Array(W * H), stack = [];
    for (let i = top * W; i < mask.length; i++) { if (Math.abs(pics[s - 1][i] - pics[s][i]) < 8 && Math.abs(A[0][i] - B.at(-1)[i]) < 8) continue; const d = mid(A, i) - mid(B, i); if (d > 16) { mask[i] = 1; up[i] = d; } }
    for (let q = top * W; q < mask.length; q++) {
      if (!mask[q]) continue; let n = 0, sx = 0, sy = 0, sw = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; stack.push(q); mask[q] = 0;
      while (stack.length) { const i = stack.pop(), x = i % W, y = (i / W) | 0; n++; sx += x * up[i]; sy += y * up[i]; sw += up[i]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const j of [i - 1, i + 1, i - W, i + W]) if (mask[j]) { mask[j] = 0; stack.push(j); } }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, size = Math.max(w, h); if (size < W * 0.007 || size > W * 0.05 || Math.min(w, h) < size * 0.5 || n < w * h * 0.5 || x0 < 3 || x1 > W - 4 || y1 > H - 4) continue;
      const x = sx / sw, y = sy / sw, r = size / 2, j = Math.round(y) * W + Math.round(x);
      // Lighter than the ground around it, and the ground looks the same all around once it is gone.
      const ring = Array.from({ length: 12 }, (_, k) => mid(A, Math.round(y + Math.sin(k * Math.PI / 6) * (r + 3)) * W + Math.round(x + Math.cos(k * Math.PI / 6) * (r + 3)))).sort((a, b) => a - b), ground = ring[6], light = mid(A, j) - ground, after = Math.abs(mid(B, j) - ground);
      if (light < 14 || after > light * 0.5) continue;
      const here = p => p[j] - ground > light * 0.6, spots = [j, ...[0, 1, 2, 3].map(k => Math.round(y + Math.sin(k * Math.PI / 2) * r * 0.5) * W + Math.round(x + Math.cos(k * Math.PI / 2) * r * 0.5))], base = spots.map(i => [mid(A, i), mid(B, i)]);
      // A ball does not change at all while it lies there, and nor does the empty ground afterwards. Clothes, shoes and shadows do.
      const still = (list, k) => list.reduce((a, p) => a + (spots.every((i, m) => Math.abs(p[i] - base[m][k]) < 5 + light * 0.15) ? 1 : 0), 0) / Math.max(7, list.length), before = still(pics.slice(Math.max(0, s - 10), s), 0), later = still(pics.slice(s, s + 14), 1);
      if (before < 0.4 || later < 0.5) continue;
      const e = { x, y, r, s, like: Math.min(1, size / W / 0.014) * Math.max(0.3, Math.min(1, light / (2.5 * (ring[10] - ring[1]) + 1))), score: Math.min(60, light) / 120 + before + 2 * later, from: s - 1, to: s };
      while (e.to < N - 1 && here(pics[e.to])) e.to++;          // near the end of a short video the change is noticed a little early
      for (let k = e.to - 1; k >= 0; k--) if (here(pics[k])) { e.from = k; break; }
      const same = seen.find(o => Math.hypot(o.x - x, o.y - y) < W * 0.012); if (!same) seen.push(e); else if (e.score > same.score) Object.assign(same, e);
    }
  }
  return seen.sort((a, b) => b.score - a.score).slice(0, 6);
}
/** Is the ball still on the ground? before and after are pictures with and without it. */
export function ballThere(pic, before, after, x, y, r, W) {
  let a = 0, b = 0; const R = Math.max(1, Math.round(r * 0.8)); for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { if (dx * dx + dy * dy > R * R) continue; const i = (Math.round(y) + dy) * W + Math.round(x) + dx; a += Math.abs(pic[i] - before[i]); b += Math.abs(pic[i] - after[i]); }
  return a < b;
}

/**
 * Does the whole search. grab(n, width, box) gives video frame n as a grey picture { grey, W, H } (box = part of the picture, 0 to 1). info: { frames, fps, w, h, club }.
 * at: { x, y } when the golfer pointed at the ball, strike: frame number when the golfer set the moment. say(part) reports progress from 0 to 1.
 * Returns { tee, impact, found, cam } or null when no ball was seen leaving.
 */
export async function traceShot(grab, info, { at = null, strike = null, say = () => {} } = {}) {
  const { frames, fps, w, h } = info, W1 = Math.min(480, w), cam = t => ({ x: t.x - 0.5, y: (t.y - 0.5) * h / w, long: Math.max(w, h) / w });
  let list = [];
  if (at && strike != null) list = [{ tee: at, impact: strike }];
  else {
    const n = Math.min(frames, Math.max(20, Math.min(36, Math.round(frames / fps * 3)))), pick = Array.from({ length: n }, (_, i) => Math.round(i * (frames - 1) / (n - 1))), pics = []; let H = 0;
    for (const f of pick) { const p = await grab(f, W1); H = p.H; pics.push(p.grey); say(0.5 * pics.length / n); }
    let balls = ballsThatLeft(pics, W1, H);
    if (at) { const near = balls.filter(b => Math.hypot(b.x / W1 - at.x, (b.y / H - at.y) * h / w) < 0.05); balls = near; }
    list = balls.map(b => ({ like: b.like, score: b.score, tee: { x: b.x / W1, y: b.y / H }, strike: async () => {
      let lo = pick[b.from], hi = pick[b.to], last;
      if (b.to > b.from + 3) lo = pick[b.to - 3];          // a club or foot hid the ball for a while
      // Halve the gap until the last picture with the ball is found.
      last = lo; while (hi - last > 1) { const f = (last + hi) >> 1, p = await grab(f, W1); if (ballThere(p.grey, pics[b.from], pics[Math.min(n - 1, b.to + 1)], b.x, b.y, b.r, W1)) last = f; else hi = f; }
      return last;
    } }));
  }
  say(0.6);
  let best = null;
  for (const [k, c] of list.entries()) {
    c.impact ??= await c.strike();
    const step = Math.max(1, Math.round(fps / 45)), W2 = Math.min(720, w);
    let r = null;
    for (const s of [step, step * 3]) {
      const many = Math.min(18, Math.floor((frames - 2 - c.impact) / s)); if (many < 5) break;
      const spots = []; let a = await grab(c.impact, W2), b = await grab(c.impact + s, W2);
      for (let i = 1; i <= many; i++) { const d = await grab(c.impact + (i + 1) * s, W2); spots.push({ i: i * s, spots: movingSpots(a.grey, b.grey, d.grey, W2, a.H) }); a = b; b = d; say(0.6 + 0.25 * (k + i / many) / list.length); }
      const q = findFlight(spots, { x: c.tee.x * W2, y: c.tee.y * a.H }, W2, fps); if (q && (!r || q.q > r.q)) r = { ...q, step: s }; if (r?.points.length >= 7) break;
    }
    if (r) r.q *= c.like ?? 1; if (r && (r.q > 1.8 || at) && (!best || r.q > best.q)) best = { ...c, ...r };
    if (best && (best.q > 6 || k > 2)) break;                  // a clear flight: no need to try the other places
  }
  // No flight seen: still start from a thing that looks just like a ball, or from where the golfer pointed.
  if (!best) { const c = at ? list[0] : list.find(c => c.like > 0.9 && c.score > 2.6); return c ? { tee: c.tee, impact: c.impact, found: [], cam: cam(c.tee) } : null; }
  // The ball is found. Follow it on, at full size, in the part of the picture where it should be.
  const out = { tee: best.tee, impact: best.impact, found: best.points, cam: cam(best.tee) };
  const T = { ...out, fps, club: info.club }; T.slow = guessSlow(T);
  const f = fitView(T, T.slow), guess = t => f.at(t / T.slow + f.late), s = best.step, start = best.points.at(-1).i, many = Math.min(48, Math.floor((frames - 1 - out.impact - start) / s));
  if (many > 8) {
    const ps = Array.from({ length: 12 }, (_, i) => guess((start + many * s * i / 11) / fps)), a = h / w, m = 0.05, x0 = Math.max(0, Math.min(...ps.map(p => p.x)) + out.tee.x - m), x1 = Math.min(1, Math.max(...ps.map(p => p.x)) + out.tee.x + m), y0 = Math.max(0, (Math.min(...ps.map(p => p.y)) - m) / a + out.tee.y), y1 = Math.min(1, (Math.max(...ps.map(p => p.y)) + m) / a + out.tee.y);
    if (x1 > x0 + 0.03 && y1 > y0 + 0.02) {
      const W3 = Math.min(1080, w), patches = []; let p, more = [];
      for (let i = Math.max(-6, -Math.floor(start / s)); i <= many; i++) {
        const n = start + i * s; p = await grab(out.impact + n, W3, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); patches.push({ i: n, grey: p.grey }); say(0.85 + 0.15 * Math.max(0, i) / many);
        if (i === many || i > 12 && i % 8 === 0) { more = followBall(patches, p.W, p.H, x0 * W3, y0 * W3 * a, { x: out.tee.x * W3, y: out.tee.y * W3 * a }, W3, fps, start, guess); if (more.lost) break; }
      }
      out.found = [...out.found, ...more];
    }
  }
  out.found = out.found.map(({ t, x, y }) => ({ t, x, y })); say(1);
  return out;
}

/* ---------- drawing ---------- */
/** Draws the flight up to video time t: a see-through ribbon, wide at the ball and thin far away. tee in canvas pixels, W = picture width in canvas pixels. */
export function drawTrace(g, curve, t, tee, W, colour = '#ff2d1f') {
  const end = Math.min(curve.flight, curve.real(t)); if (!(end > 0)) return;
  const N = 110, wide = W * 0.034, thin = W * 0.006, pts = [];
  for (let i = 0; i <= N; i++) { const p = curve.pos(end * (i / N) ** 1.8); pts.push({ x: tee.x + p.x * W, y: tee.y + p.y * W, w: Math.max(thin, wide * p.near ** 0.8) }); }
  const ribbon = grow => {
    const L = [], R = [];
    for (let i = 0; i <= N; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N, i + 1)], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, w = pts[i].w / 2 * grow, nx = -(b.y - a.y) / d * w, ny = (b.x - a.x) / d * w; L.push([pts[i].x + nx, pts[i].y + ny]); R.push([pts[i].x - nx, pts[i].y - ny]); }
    g.beginPath(); for (const [i, p] of [...L, ...R.reverse()].entries()) i ? g.lineTo(...p) : g.moveTo(...p); g.closePath(); g.fill();
  };
  g.save(); g.fillStyle = colour;
  g.globalAlpha = 0.16; ribbon(1.5); g.globalAlpha = 0.82; ribbon(1);
  const h = pts[N]; if (curve.real(t) < curve.flight) { g.globalAlpha = 0.35; g.beginPath(); g.arc(h.x, h.y, Math.max(W * 0.011, h.w * 0.6), 0, 7); g.fill(); g.globalAlpha = 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(h.x, h.y, Math.max(W * 0.0055, h.w * 0.32), 0, 7); g.fill(); }
  g.restore();
}
/** A small banner in the top corner: the club, and the carry typed by the golfer. */
export function drawBanner(g, W, club, carry, colour) {
  const u = W / 100; g.save(); g.textBaseline = 'middle';
  g.font = `700 ${4.6 * u}px -apple-system,sans-serif`; const a = g.measureText(club).width, b = carry ? g.measureText(carry).width + 5 * u : 0;
  g.fillStyle = '#101815e0'; g.beginPath(); g.roundRect(4 * u, 5 * u, a + 9 * u + b, 9 * u, 1.6 * u); g.fill();
  g.fillStyle = colour; g.fillRect(4 * u, 6.6 * u, 1.2 * u, 5.8 * u); g.fillStyle = '#fff'; g.fillText(club, 8 * u, 9.7 * u); if (carry) { g.fillStyle = '#ffffffb0'; g.fillText(carry, 8 * u + a + 4 * u, 9.7 * u); }
  g.restore();
}
