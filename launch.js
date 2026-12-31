// Measures a full shot from a few live pictures: finds the ball in the air and works out the flight that fits. Plain arrays only, so it can be tested without a phone.
// The floor plan (floor() in putt.js) gives the scale: a club of known length lies on the ground from the ball towards the target.
import { fly, TYPICAL } from './tracer.js';
import { findBall } from './putt.js';

const RAD = Math.PI / 180, DT = 1 / 120;
/** Spin loft: the angle between the club's path and its loft at impact, in degrees. Typical amateur values, used only for path and face. */
const LOFT = { Driver: 15, '3W': 17, '5W': 19, '5H': 21, '5i': 22, '6i': 24, '7i': 26, '8i': 29, '9i': 33, PW: 38, '56W': 46, '60W': 50 };

/** Where the ball is in the picture, s seconds after the strike. q: [speed, launch, side, curve]. */
function shooter(q, spin, fl, w, h) {
  const path = fly(q[0], q[1], q[2], q[3], spin, DT), { f, start, along, right, up } = fl;
  return s => {
    const k = Math.max(0, s) / DT, i = Math.min(path.length - 2, Math.floor(k)), u = k - i, m = path[i].map((v, j) => v + (path[i + 1][j] - v) * u), P = start.map((v, j) => v + along[j] * m[0] + up[j] * m[1] + right[j] * m[2]);
    return P[2] > 0.1 ? { x: P[0] / P[2] * f + w / 2, y: P[1] / P[2] * f + h / 2, r: f * 0.02135 / P[2], z: P[2] } : null;
  };
}

/** Solves A x = b for a small symmetric A. Also returns the inverse of A, for the uncertainty. */
function invert(A) {
  const n = A.length, M = A.map((r, i) => [...r, ...r.map((_, j) => +(i === j))]);
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i] || 1e-12; for (let c = 0; c < 2 * n; c++) M[i][c] /= d; for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i]; if (k) for (let c = 0; c < 2 * n; c++) M[r][c] -= k * M[i][c]; } }
  return M.map(r => r.slice(n));
}

/**
 * The flight that fits the spots best. obs: [{ t, x, y }]. lo, hi: the strike happened between these times.
 * Returns { q: [speed, launch, side, curve], t0, se, miss (pixels) }.
 */
export function solve(obs, fl, w, h, club, beside, lo, hi, first) {
  const typ = TYPICAL[club] || TYPICAL['7i'], mean = [Math.log(typ[0] * 0.85), typ[1] * RAD, 0, 0, (lo + hi) / 2], sd = [0.45, 14 * RAD, (beside ? 4 : 12) * RAD, (beside ? 3 : 14) * RAD, (hi - lo) / 2 + 0.002];
  let p = first ? [Math.log(first[0]), first[1], first[2], 0, first[3]] : [...mean], lam = 0.01, best = null;
  const run = p => { const at = shooter([Math.exp(p[0]), p[1], p[2], p[3]], typ[2], fl, w, h), r = []; for (const o of obs) { const c = at(o.t - p[4]); r.push(c ? (c.x - o.x) / 1.2 : 50, c ? (c.y - o.y) / 1.2 : 50); } p.forEach((v, i) => r.push((v - mean[i]) / sd[i])); let e = 0; r.forEach((v, i) => { e += i < obs.length * 2 ? Math.min(v * v, 6 * Math.abs(v)) : v * v; }); return { r, e }; };
  const ok = p => p[0] > 1.4 && p[0] < 4.6 && Math.abs(p[1]) < 1.3 && Math.abs(p[2]) < 1 && Math.abs(p[3]) < 1.2;
  let cur = run(p), inv = null; const h0 = [0.004, 0.004, 0.004, 0.01, 0.0005];
  for (let n = 0; n < 14; n++) {
    const J = h0.map((d, i) => { const q = [...p]; q[i] += d; const a = run(q).r; return a.map((v, j) => (v - cur.r[j]) / d); }), wt = cur.r.map((v, i) => i < obs.length * 2 ? 1 / Math.max(1, Math.abs(v) / 3) : 1);
    const A = J.map(a => J.map(b => a.reduce((s, v, i) => s + v * b[i] * wt[i], 0))), g = J.map(a => a.reduce((s, v, i) => s + v * cur.r[i] * wt[i], 0)); inv = invert(A);
    let moved = false; for (let k = 0; k < 6; k++) { const I = invert(A.map((r, i) => r.map((v, j) => i === j ? v * (1 + lam) : v))), q = p.map((v, i) => v - I[i].reduce((s, a, j) => s + a * g[j], 0)); if (ok(q)) { const c = run(q); if (c.e < cur.e) { moved = cur.e - c.e > 1e-4; p = q; cur = c; lam = Math.max(1e-6, lam / 5); break; } } lam *= 6; }
    if (!moved) break;
  }
  const px = cur.r.slice(0, obs.length * 2).map(v => v * 1.2); best = Math.sqrt(px.reduce((a, v) => a + v * v, 0) / obs.length);
  return { q: [Math.exp(p[0]), p[1], p[2], p[3]], t0: p[4], se: inv.map((r, i) => Math.sqrt(Math.max(0, r[i])) * (i === 0 ? Math.exp(p[0]) : 1)), miss: best };
}

/** Things in `cur` that are in neither `prev` nor `next`: round spots, or thin streaks when the ball is blurred. */
export function flying(prev, cur, next, W, H, cut, most = 60) {
  const mask = new Uint8Array(W * H), stack = [], out = [], long = Math.max(W, H) * 0.2;
  for (let i = 0; i < mask.length; i++) { const a = cur[i] - prev[i], b = cur[i] - next[i]; if (a > cut && b > cut) mask[i] = 1; else if (a < -cut && b < -cut) mask[i] = 2; }
  for (let s = 0; s < mask.length; s++) {
    const m = mask[s]; if (!m) continue; let n = 0, sx = 0, sy = 0, sw = 0, xx = 0, yy = 0, xy = 0; stack.push(s); mask[s] = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0, w = Math.min(Math.abs(cur[i] - prev[i]), Math.abs(cur[i] - next[i])); n++; sx += x * w; sy += y * w; sw += w; xx += x * x * w; yy += y * y * w; xy += x * y * w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * W + X; if (X >= 0 && X < W && Y >= 0 && Y < H && mask[j] === m) { mask[j] = 0; stack.push(j); } }
    }
    if (n < 2) continue; const x = sx / sw, y = sy / sw, a = xx / sw - x * x, b = yy / sw - y * y, c = xy / sw - x * y, e = Math.sqrt(((a - b) / 2) ** 2 + c * c), L = 4 * Math.sqrt(Math.max(0.08, (a + b) / 2 + e)), T = 4 * Math.sqrt(Math.max(0.08, (a + b) / 2 - e));
    if (L < long) out.push({ x, y, n, L, T, dir: Math.atan2(2 * c, a - b) / 2, s: sw / n });
  }
  return out.sort((a, b) => b.s * Math.min(b.n, 60) ** 0.5 - a.s * Math.min(a.n, 60) ** 0.5).slice(0, most);
}

/**
 * One shot. pics: [{ t, g }] grey pictures from just before the strike. last: index of the last picture with the ball on the ground.
 * aim: degrees between the club on the ground and the real target. Returns the numbers, or null if the ball was not followed.
 */
export function measureShot(pics, last, { w, h, floor: fl, club = '7i', beside, aim = 0, gone = last + 1 }) {
  const typ = TYPICAL[club] || TYPICAL['7i'], lo = pics[last].t, hi = pics[gone].t, ball = fl.to({ x: 0, y: 0 }), F = [];
  for (let k = last + 1; k < pics.length - 1 && F.length < 18; k++) {
    const a = pics[Math.max(0, k - 2)].g, b = pics[Math.min(pics.length - 1, k + 2)].g, c = pics[k].g; let noise = 0, n = 0; for (let i = 7; i < c.length; i += 997) { noise += Math.min(20, Math.abs(c[i] - a[i])); n++; }
    F.push({ t: pics[k].t, spots: flying(a, c, b, w, h, Math.max(9, noise / n * 3.2)).filter(s => Math.hypot(s.x - ball.x, s.y - ball.y) > ball.r * 1.5) });
  }
  // Does a spot look like the ball at that place: not wider than the ball, and not longer than the blur of its speed.
  const like = (s, c, step) => s.T < c.r * 2.6 + 3 && s.L < c.r * 2.6 + 4 + step * 0.75 && s.L > c.r * 0.7;
  const score = (q, t0, tol) => {
    const at = shooter([q[0], q[1], q[2], q[3] || 0], typ[2], fl, w, h), hit = []; let seen = 0, sum = 0, gap = 0, n = 0;
    for (const f of F) {
      const c = at(f.t - t0); if (!c || c.x < 3 || c.y < 3 || c.x > w - 4 || c.y > h - 4) break; const c2 = at(f.t - t0 - 1 / 60), step = c2 ? Math.hypot(c.x - c2.x, c.y - c2.y) : 0; n++;
      let best = null; for (const s of f.spots) { const d = Math.hypot(s.x - c.x, s.y - c.y), lim = tol + step * 0.12; if (d < lim && like(s, c, step)) { const v = 1 - (d / lim) ** 2 * 0.7; if (!best || v > best.v) best = { v, t: f.t, x: s.x, y: s.y, r: c.r, L: s.L, s: s.s }; } }
      if (best) { hit.push(best); sum += best.v - gap * 0.35; gap = 0; seen = n; } else if (c.r > 1.2) gap++;          // a net or screen may stop the ball, so from behind what is missing at the end counts little
      if (gap > 4) break;
    }
    return { hit, seen: beside ? n : seen, sum: sum - (beside ? gap : Math.min(gap, 2)) * 0.35 };
  };
  // Try the line from the ball through every pair of spots.
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], G = 0.5 * 9.81, tries = [], early = F.slice(0, beside ? 5 : 7);
  const line = (list, t0) => {     // straight flight with a typical slowing down, from two or more spots
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0], ax = [fl.along, fl.up, fl.right], v0 = typ[0] * 0.9, wt = [1 / (v0 * 0.5) ** 2, 1 / (v0 * 0.3) ** 2, 1 / (v0 * (beside ? 0.07 : 0.2)) ** 2], m = [v0, v0 * Math.sin(typ[1] * RAD), 0]; wt.forEach((v, i) => { A[i][i] = v; B[i] = v * m[i]; });
    for (const s of list) { const T = s.t - t0, X = s.x - w / 2, Y = s.y - h / 2, z = fl.start[2] + v0 * T * fl.along[2], k = 1 / Math.max(0.3, z) ** 2 / 2.25; for (const row of [[fl.f, 0, -X], [0, fl.f, -Y]]) { const c = ax.map(a => dot(a, row) * T), d = -dot(fl.start, row) + dot(fl.up, row) * G * T * T * 0.4; for (let i = 0; i < 3; i++) { B[i] += k * c[i] * d; for (let j = 0; j < 3; j++) A[i][j] += k * c[i] * c[j]; } } }
    const I = invert(A), V = I.map(r => r[0] * B[0] + r[1] * B[1] + r[2] * B[2]), v = Math.hypot(...V); return v > 6 && v < 90 && V[0] > 0 ? [v, Math.asin(V[1] / v), Math.atan2(V[2], V[0]), 0] : null;
  };
  for (let a = 0; a < early.length; a++) for (let b = a + 1; b < Math.min(early.length, a + 4); b++) for (const s of early[a].spots) for (const z of early[b].spots) for (const u of [0.25, 0.75]) {
    const t0 = lo + (hi - lo) * u, q = line([{ t: early[a].t, ...s }, { t: early[b].t, ...z }], t0); if (!q || q[1] < -0.15 || q[1] > 1.2 || Math.abs(q[2]) > 0.7) continue;
    // quick look first: the two spots themselves must lie on that flight
    const V = [q[0] * Math.cos(q[1]) * Math.cos(q[2]), q[0] * Math.sin(q[1]), q[0] * Math.cos(q[1]) * Math.sin(q[2])]; let fine = true, r2 = 0; for (const [f, o] of [[early[a], s], [early[b], z]]) { const T = f.t - t0, P = fl.start.map((v, i) => v + (fl.along[i] * V[0] + fl.up[i] * (V[1] - G * T * 0.4) + fl.right[i] * V[2]) * T); if (P[2] < 0.1) { fine = false; break; } r2 = fl.f * 0.02135 / P[2]; const step = q[0] / 60 * fl.f / P[2]; if (Math.hypot(P[0] / P[2] * fl.f + w / 2 - o.x, P[1] / P[2] * fl.f + h / 2 - o.y) > 8 + step * 0.2 || o.T > r2 * 2.6 + 3 || o.L < r2 * 0.7) { fine = false; break; } }
    if (fine) tries.push({ q, t0 });
  }
  let top = []; for (const y of tries.slice(0, 4000)) { const s = score(y.q, y.t0, beside ? 14 : 9); if (s.hit.length > 1) top.push({ ...y, ...s }); }
  top.sort((a, b) => b.sum - a.sum); top = top.filter((y, i) => top.findIndex(z => Math.abs(z.q[0] - y.q[0]) < 1.5 && Math.abs(z.q[1] - y.q[1]) < 0.02 && Math.abs(z.q[2] - y.q[2]) < 0.02) === i).slice(0, 8);
  let best = null;
  for (const y of top) {
    let hit = y.hit, r = null; for (let n = 0; n < 3; n++) { r = solve(hit, fl, w, h, club, beside, lo - 0.002, hi + 0.002, r ? [r.q[0], r.q[1], r.q[2], r.t0] : [y.q[0], y.q[1], y.q[2], y.t0]); const s = score(r.q, r.t0, n ? 4 : 7); if (s.hit.length < 2) { r = null; break; } hit = s.hit; r.sum = s.sum; r.seen = s.seen; }
    if (r) { r.hit = hit; r.good = r.sum - r.miss * 0.15; if (!best || r.good > best.good) best = r; }
  }
  if (!best || best.hit.length < 3 && !(beside && best.seen <= 3 && best.hit.length === 2 && best.miss < 3) || best.hit.length < best.seen * 0.45 || best.miss > 5) return null;
  if (best.q[0] > typ[0] * 1.5 || best.q[1] < -0.14 || best.q[1] > (typ[1] + 25) * RAD || !beside && best.hit.length === 3 && best.miss > 2) return null;
  const { q, se, hit } = best, full = fly(q[0], q[1], q[2], q[3], typ[2]), deg = v => v / RAD, out = { speed: q[0], launch: deg(q[1]), carry: Math.hypot(full.at(-1)[0], full.at(-1)[2]), height: Math.max(...full.map(p => p[1])), dir: null, curve: null, face: null, path: null, n: hit.length, dim: hit.filter(o => o.L > o.r * 7).length > hit.length / 2, se: { speed: se[0], launch: deg(se[1]), dir: deg(se[2]), curve: deg(se[3]) }, way: hit.map(({ x, y }) => ({ x, y })) };
  if (se[0] > q[0] * 0.15) out.speed = out.carry = out.height = null; if (se[1] > 3 * RAD) out.launch = out.carry = out.height = null;
  if (!beside && se[2] < 2 * RAD) out.dir = deg(q[2]) - aim;
  // Spin tilts with the gap between face and path; the ball starts mostly where the face points. Only when the bend was really seen.
  if (out.dir != null && se[3] < 6 * RAD) { out.curve = deg(q[3]); const gap = Math.tan(q[3]) * (LOFT[club] || 26), share = LOFT[club] < 20 ? 0.15 : 0.25; out.face = out.dir + gap * share; out.path = out.dir - gap * (1 - share); }
  return out;
}

/**
 * Watches the ball on the ground and starts the measuring after a strike. io: patch(slot, x, y, half) and full(slot) give grey pictures from the last `size` ones.
 * Calls on(state, data): 'place', 'ready', 'shot' with the numbers, 'nothing'.
 */
export class ShotWatch {
  constructor(o, on) { Object.assign(this, o, { on, state: '', T: [], every: 1, n: 0 }); this.spot = { ...o.ball }; this.r = this.floor.to({ x: 0, y: 0 }).r; this.half = Math.ceil(this.r * 5) + 6; this.set('place'); }
  set(s, d) { this.state = s; this.since = this.clean = null; if (s !== 'hidden' && s !== 'flight') this.on(s, d); }
  patch(slot) { const x = Math.round((this.ball || this.spot).x), y = Math.round((this.ball || this.spot).y); return { x, y, g: this.io.patch(slot, x, y, this.half) }; }
  /** Mean change of the ball's own place (near) and of the ground around it (around), compared with an earlier patch. */
  change(p, q, a, b) { const n = this.half * 2 + 1, c = this.half; let d = 0, m = 0; for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) { const e = i * i + j * j; if (e < a * a || e > b * b) continue; const k = (c + j) * n + c + i; d += Math.abs(p.g[k] - q.g[k]); m++; } return d / m; }
  there(p) { return this.change(p, this.old, 0, Math.max(1, this.r * 0.7)) < this.ball.light * 0.4; }
  look(p) { const n = this.half * 2 + 1, b = findBall(p.g, n, n, this.half, this.half, this.r, 3); return b && { ...b, x: b.x + p.x - this.half, y: b.y + p.y - this.half }; }
  /** slot: where this picture is kept. t in seconds. */
  feed(slot, t) {
    this.n++; this.T.push({ slot, t }); if (this.T.length > this.size) this.T.shift(); const s = this.state;
    if (s === 'place') {
      if (this.n % 4) return; this.ball = null; const b = this.look(this.patch(slot)); if (!b) { this.since = null; return; }
      if (!this.since || Math.hypot(b.x - this.seen.x, b.y - this.seen.y) > Math.max(1, this.r * 0.15)) { this.since = t; this.seen = b; return; } if (t - this.since < 0.6) return;
      this.ball = b; this.old = this.base = this.patch(slot); this.kept = t; this.set('ready'); return;
    }
    if (s === 'ready') { if (this.n % this.every) return; const p = this.patch(slot); if (this.there(p)) { if (t - this.kept > 1) { this.old = p; this.kept = t; } return; } this.set('flight'); this.start = t; return; }
    if (s === 'flight') {
      if (t - this.start < 0.36) return; const p = this.patch(slot); if (this.there(p)) return this.back(t);
      const shot = this.measure(); if (shot) { this.on('shot', shot); this.set('place'); } else this.set('hidden'); return;
    }
    if (s === 'hidden') {          // the club head can hide the ball at address, so wait for it to come back
      if (this.n % 3) return; const p = this.patch(slot); if (this.there(p)) return this.back(t);
      if (this.change(p, this.base, this.r * 1.7, this.r * 4) > this.ball.light * 0.04 + 4) { this.clean = null; return; } this.clean ??= t; if (t - this.clean > 1.5) { this.on('nothing'); this.set('place'); }
    }
  }
  back(t) { this.state = 'ready'; this.kept = t; }
  measure() {
    const T = this.T; let i = T.findIndex(q => q.t >= this.start - 0.12); if (i < 0) return null; let last = -1; for (let k = i; k < T.length && T[k].t <= this.start; k++) if (this.there(this.patch(T[k].slot))) last = k; if (last < 0) last = Math.max(0, i - 1);
    const from = Math.max(0, last - 2), pics = T.slice(from, last + 21).map(q => ({ t: q.t, g: this.io.full(q.slot) })); if (pics.length < 6) return null;
    return measureShot(pics, last - from, { w: this.w, h: this.h, floor: this.floor, club: this.club, beside: this.beside, aim: this.aim || 0 });
  }
}
