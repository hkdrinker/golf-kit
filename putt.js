// Measures a putt from live camera pictures. Plain numbers only, so it can be tested without a phone. No picture is kept after the putt.
const BALL = 0.0427, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(...a);

/** Which way is down, seen by the back camera: [right, down, forward]. beta and gamma are the phone's tilt in degrees, wide = the phone is held sideways. */
export function downOf(beta, gamma, wide = false) {
  const b = beta * Math.PI / 180, g = gamma * Math.PI / 180, x = Math.cos(b) * Math.sin(g), y = Math.sin(b), z = Math.cos(b) * Math.cos(g);
  if (!wide) return [x, y, z];
  return x > 0 ? [-y, x, z] : [y, -x, z];
}
/** No tilt sensor: the tilt that fits the height of the phone above the floor. */
export function downFrom(height, o) {
  let best = null; for (let p = 1; p < 89; p += 0.25) { const a = p * Math.PI / 180, down = [0, Math.cos(a), Math.sin(a)], g = floor({ ...o, down }); if (g && (!best || Math.abs(g.height - height) < best.e)) best = { e: Math.abs(g.height - height), down }; }
  return best && best.e < height * 0.2 ? best.down : null;
}
/**
 * The floor as the camera sees it. w, h: size of the picture. ball and target: where they are in the picture. dist: metres between them.
 * Floor positions are metres from the ball: y towards the target, x to the right. Null when a point is not on the floor.
 */
export function floor({ w, h, ball, target, dist, down, lens = 0.78 }) {
  const f = lens * Math.max(w, h), ray = p => { const r = [p.x - w / 2, p.y - h / 2, f], t = dot(r, down); return t > f * 0.02 ? r.map(v => v / t) : null; }, B = ray(ball), T = ray(target); if (!B || !T) return null;
  const line = T.map((v, i) => v - B[i]), height = dist / len(line), along = line.map(v => v / len(line)), right = cross(down, along);
  return {
    height, dist, f, along, right, up: down.map(v => -v / len(down)), start: B.map(v => v * height),
    /** Degrees to the right of the line from ball to mark, for something far away. */
    angle(p) { const r = [p.x - w / 2, p.y - h / 2, f]; return Math.atan2(dot(r, right), dot(r, along)) * 180 / Math.PI; },
    from(p) { const r = ray(p); if (!r) return null; const d = r.map((v, i) => (v - B[i]) * height); return { x: dot(d, right), y: dot(d, along) }; },
    to(q) { const P = B.map((v, i) => v * height + right[i] * q.x + along[i] * q.y); return P[2] > 0.05 ? { x: P[0] / P[2] * f + w / 2, y: P[1] / P[2] * f + h / 2, r: f * BALL / 2 / P[2] } : null; }
  };
}

/** How much lighter a round spot is than what is around it. */
export function ballness(g, W, H, x, y, r) {
  const R = Math.ceil(r * 2.1), cx = Math.round(x), cy = Math.round(y); if (cx < R || cy < R || cx >= W - R || cy >= H - R) return 0;
  const a = Math.max(0.8, r * 0.75) ** 2, b = (r * 1.45 + 0.6) ** 2, c = (r * 2 + 1) ** 2; let s = 0, n = 0, o = 0, m = 0;
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = (cx + i - x) ** 2 + (cy + j - y) ** 2; if (d <= a) { s += g[(cy + j) * W + cx + i]; n++; } else if (d >= b && d <= c) { o += g[(cy + j) * W + cx + i]; m++; } }
  return n && m ? s / n - o / m : 0;
}
/** The ball closest to a tap: { x, y, light } or null. */
export function findBall(g, W, H, x, y, r, reach = 2.5) {
  let best = null; const step = Math.max(1, r * 0.35); for (let j = -reach * r; j <= reach * r; j += step) for (let i = -reach * r; i <= reach * r; i += step) { const v = ballness(g, W, H, x + i, y + j, r) - Math.hypot(i, j) / r * 1.5; if (!best || v > best.v) best = { v, x: x + i, y: y + j }; }
  if (!best || best.v < 14) return null;
  const c = middle(g, null, W, H, best.x, best.y, r, best.v); return { ...c, light: ballness(g, W, H, c.x, c.y, r) };
}
/** Middle of the light pixels around x, y. With `old` only what is lighter than in that earlier picture counts. */
function middle(g, old, W, H, x, y, r, light) {
  for (let k = 0; k < 2; k++) {
    const R = Math.ceil(r * 1.5) + 1, cx = Math.round(x), cy = Math.round(y); let edge = 0, m = 0, sx = 0, sy = 0, sw = 0; if (cx < R + 1 || cy < R + 1 || cx >= W - R - 1 || cy >= H - R - 1) return { x, y };
    if (!old) { for (let i = -R; i <= R; i++) for (const q of [(cy - R) * W + cx + i, (cy + R) * W + cx + i, (cy + i) * W + cx - R, (cy + i) * W + cx + R]) { edge += g[q]; m++; } edge /= m; }
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { if (i * i + j * j > R * R) continue; const q = (cy + j) * W + cx + i, v = g[q] - (old ? old[q] : edge) - light * 0.3; if (v > 0) { sx += i * v; sy += j * v; sw += v; } }
    if (!sw) break; x = cx + sx / sw; y = cy + sy / sw;
  }
  return { x, y };
}

/** Follows one ball after another. feed() a grey picture at a time; it calls on(state, data): 'place' (no ball), 'ready', 'rolling', 'putt' (data = the numbers), 'nothing' (the ball went, but was not seen rolling). */
export class PuttWatch {
  constructor(o, on) { Object.assign(this, { W: o.w, H: o.h, floor: o.floor, spot: { ...o.ball }, on, state: '' }); this.r = this.floor.to({ x: 0, y: 0 }).r; this.set('place'); }
  set(s, d) { if (s === this.state && !d) return; this.state = s; this.since = null; this.on(s, d); }
  feed(g, t) {
    const { W, H, r } = this;
    if (this.state === 'place') {
      const b = findBall(g, W, H, this.spot.x, this.spot.y, r, 4); if (!b) { this.since = null; return; }
      if (!this.since || Math.hypot(b.x - this.seen.x, b.y - this.seen.y) > Math.max(0.7, r * 0.15)) { this.since = t; this.seen = b; return; }
      if (t - this.since < 0.6) return;
      this.ball = b; this.keep(g); this.at = this.floor.from(b); this.set('ready'); return;
    }
    if (this.state === 'ready') {
      if (!this.gone(g)) { this.miss = 0; this.last = t; if (t - this.kept > 1) this.keep(g, t); return; }
      if (!this.miss++) this.left = this.last ?? t;
      if (this.miss < 1) return;
      this.path = []; this.lost = 0; this.start = t; this.state = 'maybe';
    }
    if (this.state === 'maybe' || this.state === 'rolling') {
      if (this.state === 'maybe' && !this.gone(g) && !this.path.length) { this.miss = 0; this.last = t; this.state = 'ready'; return; }          // a foot or the putter was in the way
      const p = this.look(g, t); if (p) { this.path.push(p); this.lost = 0; this.when = t; } else this.lost++;
      const P = this.path, far = P.length ? P.at(-1).s : 0;
      if (this.state === 'maybe' && P.length >= 4 && far > 0.1) this.set('rolling');
      const back = P.findLast(q => q.t < t - 0.6), stopped = back && P.length > 6 && far - back.s < 0.008 && P.length - P.indexOf(back) > 3;
      if (stopped || t - (this.when ?? this.start) > 0.5 || t - this.start > 15) { const res = this.state === 'rolling' ? measure(P, this.floor.dist, this.left, stopped, this.at) : null; const was = this.state; this.when = null; this.old = null; if (res) this.on('putt', res); else if (was === 'rolling' || t - this.start > 0.5) this.on('nothing'); this.state = ''; this.set('place'); }
    }
  }
  /** Remembers the picture just before the putt, to see later what has changed. Only this one picture is kept. */
  keep(g, t = 0) { this.old = g.slice(); this.kept = t; this.miss = 0; }
  gone(g) {
    const { x, y } = this.ball, R = Math.max(1, Math.round(this.r * 0.7)); let d = 0, n = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (i * i + j * j <= R * R) { const q = (Math.round(y) + j) * this.W + Math.round(x) + i; d += Math.abs(g[q] - this.old[q]); n++; }
    return d / n > this.ball.light * 0.4;
  }
  look(g, t) {
    const { W, H, floor, old, path } = this, a = path.at(-1), z = path.at(-2), dt = t - (a?.t ?? this.left), v = a && z ? Math.min(6, Math.max(0, (a.s - z.s) / (a.t - z.t || 1))) : null, base = a || { x: this.at.x, y: this.at.y };
    const dir = a && Math.hypot(a.x - this.at.x, a.y - this.at.y) > 0.08 ? Math.atan2(a.x - this.at.x, a.y - this.at.y) : 0, lo = v == null ? 0.02 : v * dt * 0.45 - 0.02, hi = v == null ? 6 * dt + 0.03 : v * dt * 1.3 + 0.03, side = v == null ? 0.35 : 0.12; let best = null;
    for (let s = lo; s <= hi; s += 0.012) for (let q = -Math.max(0.02, s * side); q <= Math.max(0.02, s * side) + 1e-6; q += 0.012) {
      const G = { x: base.x + Math.sin(dir) * s + Math.cos(dir) * q, y: base.y + Math.cos(dir) * s - Math.sin(dir) * q }, p = floor.to(G); if (!p || p.x < 4 || p.y < 4 || p.x > W - 5 || p.y > H - 5) continue;
      const k = Math.round(p.y) * W + Math.round(p.x), fresh = (g[k] - old[k] + g[k + 1] - old[k + 1] + g[k + W] - old[k + W]) / 3; if (fresh < this.ball.light * 0.3) continue;
      const w = Math.min(fresh, ballness(g, W, H, p.x, p.y, p.r)) - (v == null ? 0 : Math.abs(s - v * dt) / (0.05 + v * dt) * 6); if (!best || w > best.w) best = { w, ...p };
    }
    if (!best || best.w < this.ball.light * 0.35) return null;
    const c = middle(g, old, W, H, best.x, best.y, best.r, this.ball.light), q = floor.from(c); if (!q || Math.hypot(c.x - best.x, c.y - best.y) > best.r * 2 + 1) return null;
    return { t, x: q.x, y: q.y, s: (a?.s ?? 0) + Math.hypot(q.x - base.x, q.y - base.y) * (a && (q.y - base.y) * Math.cos(dir) + (q.x - base.x) * Math.sin(dir) < 0 ? -1 : 1) };
  }
}

/** Least squares: y = c0 + c1 t (+ c2 t²). */
function fit(p, n) {
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => p.reduce((a, q) => a + (j < n ? q.t ** (i + j) : q.y * q.t ** i), 0)));
  for (let i = 0; i < n; i++) for (let r = 0; r < n; r++) if (r !== i) { const k = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= k * A[i][c]; }
  return A.map((r, i) => r[n] / r[i]);
}
/** The numbers of one putt. path: [{ t, x, y, s }] in seconds and metres. */
export function measure(path, target, left, stopped, at = { x: 0, y: 0 }) {
  if (path.length < 4) return null; const t0 = path[0].t; let P = path.map(q => ({ ...q, t: q.t - t0, y0: q.y }));
  const moving = P.filter((q, i) => i < 5 || q.s < P.at(-1).s - 0.012), use = moving.length > 5 ? moving : P;
  const early = use.filter(q => q.s < 0.45).slice(0, 8), few = early.length > 2 ? early : use.slice(0, 4), [, v] = fit(few.map(q => ({ t: q.t, y: q.s })), 2); if (!(v > 0.15)) return null;
  // Rolling slows down evenly, so the end can be worked out when the ball leaves the picture.
  let slow = null, total = P.at(-1).s; const late = use.filter(q => q.s > total * 0.15), L = late.length > 6 ? late : use;
  if (L.length > 5 && L.at(-1).t - L[0].t > 0.35) { const [, b, c] = fit(L.map(q => ({ t: q.t, y: q.s })), 3), a = -2 * c, end = b - a * L.at(-1).t; if (a > 0.15 && a < 4) { slow = a; if (!stopped) total += Math.max(0, end) ** 2 / (2 * a); } }
  const line = use.filter(q => q.s > 0.04 && q.s < 0.8), l = line.length > 2 ? line : use, my = l.reduce((a, q) => a + q.y, at.y) / (l.length + 1), mx = l.reduce((a, q) => a + q.x, at.x) / (l.length + 1);
  let xy = (at.x - mx) * (at.y - my), yy = (at.y - my) ** 2; for (const q of l) { xy += (q.x - mx) * (q.y - my); yy += (q.y - my) ** 2; } const angle = Math.atan2(xy / yy, 1) * 180 / Math.PI, aim = Math.atan2(-at.x, target - at.y) * 180 / Math.PI;
  const i = P.findIndex(q => q.y0 >= target), miss = i > 0 ? P[i - 1].x + (P[i].x - P[i - 1].x) * (target - P[i - 1].y0) / (P[i].y0 - P[i - 1].y0 || 1) : null;
  return { speed: v, roll: stopped || slow ? total : null, seen: !!stopped, line: angle - aim, miss, past: stopped || slow ? total - (target - at.y) : null, slow, n: path.length, way: [at, ...use].map(({ x, y }) => ({ x, y })) };
}
