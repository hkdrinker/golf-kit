// Ball finding and flight-curve fitting. Works on plain arrays, so it can be tested without a phone.
// Screen position of a ball in flight, relative to the tee, with t = seconds after impact:
//   x = a t / (1 + k t)     y = (b t + c t^2) / (1 + k t)
// k says how fast the ball moves away from the camera (perspective).
const KS = [0, ...Array.from({ length: 45 }, (_, i) => 0.05 * 1.155 ** i)];

/** pts: [{t,x,y,w}] relative to the tee. Weighted least squares over a grid of k. */
export function fitFlight(pts, ks = KS) {
  let best = null;
  for (const k of ks) {
    let sxx = 0, sxy = 0, a11 = 0, a12 = 0, a22 = 0, r1 = 0, r2 = 0;
    for (const p of pts) {
      const w = p.w ?? 1, d = 1 + k * p.t, u = p.t / d, v = p.t * p.t / d;
      sxx += w * u * u; sxy += w * u * p.x;
      a11 += w * u * u; a12 += w * u * v; a22 += w * v * v; r1 += w * u * p.y; r2 += w * v * p.y;
    }
    const det = a11 * a22 - a12 * a12;
    if (!(sxx > 0) || Math.abs(det) < 1e-14) continue;
    const a = sxy / sxx, b = (r1 * a22 - r2 * a12) / det, c = (a11 * r2 - a12 * r1) / det;
    let err = 0;
    for (const p of pts) {
      const d = 1 + k * p.t;
      err += (p.w ?? 1) * ((a * p.t / d - p.x) ** 2 + ((b * p.t + c * p.t * p.t) / d - p.y) ** 2);
    }
    err *= 1 + 0.002 * k;
    if (!best || err < best.err) best = { a, b, c, k, err };
  }
  return best;
}
export const at = (m, t) => { const d = 1 + m.k * t; return { x: m.a * t / d, y: (m.b * t + m.c * t * t) / d }; };

/** Small things that move in `cur` but are in neither neighbour frame. Grey images, one byte per pixel. */
export function movingSpots(prev, cur, next, W, H, { threshold = 14, maxArea = 160 } = {}) {
  const mask = new Uint8Array(W * H), stack = [], spots = [];
  for (let i = 0; i < mask.length; i++) {
    const a = cur[i] - prev[i], b = cur[i] - next[i];
    if ((a > threshold && b > threshold) || (a < -threshold && b < -threshold)) mask[i] = 1;
  }
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s]) continue;
    let n = 0, sx = 0, sy = 0, sw = 0;
    stack.push(s); mask[s] = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0, w = Math.abs(cur[i] - prev[i]);
      n++; sx += x * w; sy += y * w; sw += w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X >= 0 && X < W && Y >= 0 && Y < H && mask[j]) { mask[j] = 0; stack.push(j); }
      }
    }
    if (n <= maxArea) spots.push({ x: sx / sw, y: sy / sw, s: sw / Math.sqrt(n), n });
  }
  return spots.sort((a, b) => b.s - a.s).slice(0, 40);
}

const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/**
 * frames: [{i, spots}] with i = frames after the one marked as impact. tee in the same pixels as spots.
 * Finds the set of spots that best follows one ball flight starting at the tee.
 */
export function findFlight(frames, tee, W, fps) {
  const list = frames.filter(f => f.i > 0).map(f => ({ i: f.i, s: f.spots.map(p => ({ x: (p.x - tee.x) / W, y: (p.y - tee.y) / W })) })).filter(f => f.s.length);
  if (list.length < 5) return null;
  const rand = rng(7), tol = 5 / W, coarse = KS.filter((_, i) => i % 3 === 0);
  const early = list.filter(f => f.i <= 14);
  let best = null;
  const collect = (m, dt, tl) => {
    const inl = [];
    for (const f of list) {
      const t = (f.i - dt) / fps;
      if (t <= 0) continue;
      const q = at(m, t);
      let g = null, gd = tl;
      for (const p of f.s) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < gd) { gd = d; g = p; } }
      if (g) inl.push({ i: f.i, t, x: g.x, y: g.y, d: gd });
    }
    return inl;
  };
  const quality = inl => inl.reduce((a, p) => a + 1 - 0.5 * p.d / tol, 0);
  for (const dt of [0, 0.35, 0.7]) for (let n = 0; n < 1300; n++) {
    const pick = [], used = new Set();
    for (let g = 0; g < 12 && pick.length < 3; g++) {
      const f = early[(rand() * early.length) | 0];
      if (!f || used.has(f.i)) continue;
      used.add(f.i);
      const p = f.s[(rand() * f.s.length) | 0];
      if (p.y > 0.01) continue;                       // the ball must go up from the tee
      pick.push({ t: (f.i - dt) / fps, x: p.x, y: p.y });
    }
    if (pick.length < 3) continue;
    const m = fitFlight(pick, coarse);
    if (!m || m.b >= 0 || Math.sqrt(m.err) > 3 * tol) continue;
    if (Math.hypot(m.a, m.b) / fps < 6 / W) continue;  // too slow for a golf ball
    const inl = collect(m, dt, tol), q = quality(inl);
    if (!best || q > best.q) best = { q, inl, dt, m };
  }
  if (!best || best.inl.length < 5) return null;
  for (let r = 0; r < 4; r++) {
    const m = fitFlight(best.inl);
    if (!m) break;
    const inl = collect(m, best.dt, tol);
    if (quality(inl) < best.q - 0.5) break;
    best = { ...best, m, inl, q: quality(inl) };
  }
  // Keep the unbroken run from impact; drop stray matches far beyond it.
  const run = [];
  for (const p of best.inl) { if (run.length && p.i - run.at(-1).i > 6) break; run.push(p); }
  if (run.length < 5 || run[0].i > 8) return null;
  return { points: run.map(p => ({ t: p.t, x: p.x, y: p.y })), dt: best.dt };
}

/**
 * Final curve through everything known. found/manual: [{t,x,y}] relative to tee.
 * anchors (manual points, apex, landing) are hit exactly.
 */
export function buildCurve({ found = [], manual = [], landing = null, apex = null }) {
  let anchors = [...manual, ...(apex ? [apex] : []), ...(landing ? [landing] : [])].sort((a, b) => a.t - b.t);
  if (!found.length && !anchors.length) return null;
  if (landing && !apex && found.length + manual.length < 2) {
    // Nothing but a landing spot: assume a typical height until the golfer moves it.
    apex = { t: landing.t * 0.5, x: landing.x * 0.5, y: Math.min(landing.y, 0) - Math.max(0.18, Math.abs(landing.x) * 0.25) };
    anchors = [...anchors, apex].sort((a, b) => a.t - b.t);
  }
  const pts = [...found.map(p => ({ ...p, w: 1 })), ...anchors.map(p => ({ ...p, w: Math.max(4, found.length) }))];
  if (pts.length < 2) return null;
  const m = fitFlight(pts);
  if (!m) return null;
  const T = landing ? landing.t : pts.reduce((a, p) => Math.max(a, p.t), 0);
  const fix = [{ t: 0, x: 0, y: 0 }, ...anchors.map(p => { const q = at(m, p.t); return { t: p.t, x: p.x - q.x, y: p.y - q.y }; })];
  const pos = t => {
    const q = at(m, t);
    let i = fix.findIndex(f => f.t >= t);
    if (i < 0) { const l = fix.at(-1); return { x: q.x + l.x, y: q.y + l.y }; }
    if (i === 0) return q;
    const a = fix[i - 1], b = fix[i];
    let u = (t - a.t) / (b.t - a.t || 1);
    u = u * u * (3 - 2 * u);
    return { x: q.x + a.x + (b.x - a.x) * u, y: q.y + a.y + (b.y - a.y) * u };
  };
  let topT = 0, topY = 0;
  for (let i = 1; i < 60; i++) { const p = pos(T * i / 60); if (p.y < topY) { topY = p.y; topT = T * i / 60; } }
  return { T, k: m.k, pos, top: { t: topT, ...pos(topT) } };
}

/** Draws the flight up to time t. tee in canvas pixels, W = image width in canvas pixels. */
export function drawTrace(g, curve, t, tee, W, colour = '#ff5a1f', scale = 1) {
  const end = Math.min(t, curve.T);
  if (end <= 0) return;
  const N = 90, base = Math.max(3, W * 0.007) * scale;
  const pts = [];
  for (let i = 0; i <= N; i++) { const s = end * (i / N) ** 1.6, p = curve.pos(s); pts.push({ x: tee.x + p.x * W, y: tee.y + p.y * W, w: Math.max(base * 0.45, base / (1 + curve.k * s * 0.35)) }); }
  g.save();
  g.lineCap = g.lineJoin = 'round';
  for (const [col, grow, alpha] of [['#000', 1.7, 0.28], [colour, 1, 1]]) {
    g.strokeStyle = col; g.globalAlpha = alpha;
    if (alpha < 1) { g.lineWidth = base * 0.7 * grow; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke(); continue; }
    for (let i = 1; i <= N; i++) { g.lineWidth = pts[i].w; g.beginPath(); g.moveTo(pts[i - 1].x, pts[i - 1].y); g.lineTo(pts[i].x, pts[i].y); g.stroke(); }
  }
  const h = pts[N];
  g.fillStyle = '#fff'; g.beginPath(); g.arc(h.x, h.y, Math.max(2, h.w * 0.8), 0, 7); g.fill();
  g.restore();
}
