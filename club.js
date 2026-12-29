// Follows the club head: compares each frame with the still background, then looks for a thin line running out from the hands.
// Works on plain arrays, so it can be tested without a phone. Small camera shake is corrected; a moving camera is not.

/** How far a frame has shifted against the reference frame, in pixels. Pixels that differ a lot (the golfer) count little. */
export function shake(ref, grey, W, H) {
  const pts = []; for (let y = 14; y < H - 14; y += 7) for (let x = 14; x < W - 14; x += 7) { const i = y * W + x; if (Math.abs(ref[i + 1] - ref[i - 1]) + Math.abs(ref[i + W] - ref[i - W]) > 24) pts.push(i); }
  if (pts.length < 40) return [0, 0];
  const cost = (dx, dy) => { let c = 0; const d = dy * W + dx; for (const i of pts) c += Math.min(30, Math.abs(grey[i + d] - ref[i])); return c; };
  let best = [0, 0, cost(0, 0)];
  for (const [step, reach] of [[2, 12], [1, 1]]) { const [bx, by] = best; for (let dy = -reach; dy <= reach; dy += step) for (let dx = -reach; dx <= reach; dx += step) { if (Math.abs(bx + dx) > 13 || Math.abs(by + dy) > 13) continue; const c = cost(bx + dx, by + dy); if (c < best[2]) best = [bx + dx, by + dy, c]; } }
  return [best[0], best[1]];
}
/** The same picture moved back by a shift, so all frames line up. */
export function unshift(grey, W, H, [dx, dy]) {
  if (!dx && !dy) return grey;
  const o = new Uint8Array(grey.length);
  for (let y = 0; y < H; y++) { const sy = Math.max(0, Math.min(H - 1, y + dy)); for (let x = 0; x < W; x++) o[y * W + x] = grey[sy * W + Math.max(0, Math.min(W - 1, x + dx))]; }
  return o;
}

/** The scene without the golfer: the middle grey value of each pixel over the swing, with the darkest and lightest value around it, so a tiny camera shake is ignored. noise is how much each pixel flickers. */
export function background(greys, W, H) {
  const pick = greys.length <= 25 ? greys : Array.from({ length: 25 }, (_, i) => greys[Math.floor((i + 0.5) / 25 * greys.length)]);
  const n = pick.length, half = n >> 1, size = W * H, m = new Uint8Array(size), noise = new Uint8Array(size), v = new Uint8Array(n);
  for (let i = 0; i < size; i++) { for (let k = 0; k < n; k++) v[k] = pick[k][i]; v.sort(); m[i] = v[half]; noise[i] = Math.min(40, (v[Math.floor(n * 0.75)] - v[n >> 2]) / 2); }
  const run = (src, f, d) => { const o = new Uint8Array(src); for (let i = d; i < size - d; i++) o[i] = f(src[i - d], src[i], src[i + d]); return o; };
  return { lo: run(run(m, Math.min, 1), Math.min, W), hi: run(run(m, Math.max, 1), Math.max, W), noise };
}

const inside = (x, y, [ax, ay, bx, by, r]) => { const dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return (x - ax - u * dx) ** 2 + (y - ay - u * dy) ** 2 < r * r; };

/**
 * Possible club heads in one frame, best first: the far ends of long thin lines that moved and pass near the hands.
 * The hands are only roughly known in dark clothes, so lines are looked for in the whole area around them, not only from them.
 * T is the length of the torso in pixels. body is a list of [x1, y1, x2, y2, radius]: the line may cross it but not end in it.
 */
export function clubEnds(grey, back, W, H, hand, T, body, longest = 2.4 * T) {
  const { lo, hi, noise } = back, far = longest + 0.5 * T, w = Math.max(3, Math.round(0.045 * T)), pts = [];
  const diff = i => { const g = grey[i]; return g > hi[i] ? g - hi[i] : g < lo[i] ? lo[i] - g : 0; };
  const x0 = Math.max(w, Math.floor(hand[0] - far)), x1 = Math.min(W - w - 1, Math.ceil(hand[0] + far)), y0 = Math.max(w, Math.floor(hand[1] - far)), y1 = Math.min(H - w - 1, Math.ceil(hand[1] + far)), k = Math.max(1, Math.round(w * 0.7)), sides = [w, w * W, k + k * W, k - k * W];
  // Points on something thin: changed here, but not on both sides of it.
  const thin = i => { const d = diff(i); if (d < 5) return 0; let best = 0; for (const s of sides) best = Math.max(best, d - 0.7 * Math.max(diff(i - s), diff(i + s))); return Math.min(1, Math.max(0, (best - 3) / (6 + 4 * noise[i]))); };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const v = thin(y * W + x); if (v > 0.35 && !body.some(b => inside(x, y, b))) pts.push([x - hand[0], y - hand[1], v]); }
  const every = Math.max(1, Math.ceil(pts.length / 5000)), some = pts.filter((_, i) => i % every === 0);
  // Each point votes for the lines through it.
  const A = 120, wide = 0.8 * T, B = Math.ceil(wide) + 1, votes = new Float32Array(A * B), cos = [], sin = []; for (let a = 0; a < A; a++) { cos[a] = Math.cos(a * Math.PI / A); sin[a] = Math.sin(a * Math.PI / A); }
  for (const [x, y, v] of some) for (let a = 0; a < A; a++) { const r = (x * cos[a] + y * sin[a] + wide) / 2; if (r >= 0 && r < B) votes[a * B + (r | 0)] += v; }
  const found = [];
  for (let round = 0; round < 14; round++) {
    let top = 0; for (let i = 1; i < votes.length; i++) if (votes[i] > votes[top]) top = i;
    if (votes[top] * every < 0.12 * T) break;
    const a = Math.floor(top / B), r = top % B;
    for (let da = -3; da <= 3; da++) for (let dr = -4; dr <= 4; dr++) { const flip = a + da < 0 || a + da >= A, aa = (a + da + A) % A, rr = (flip ? Math.round(wide) - r : r) + dr; if (rr >= 0 && rr < B) votes[aa * B + rr] = 0; }
    // Fit the line to the points on it, then find its best stretch.
    let nx = cos[a], ny = sin[a], c = r * 2 + 1 - wide;
    for (const near of [5, 3]) {
      let n = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0; for (const [x, y, v] of some) if (Math.abs(x * nx + y * ny - c) < near) { n += v; mx += v * x; my += v * y; xx += v * x * x; yy += v * y * y; xy += v * x * y; }
      if (n < 4) break; mx /= n; my /= n; const t = Math.atan2(2 * (xy / n - mx * my), xx / n - mx * mx - yy / n + my * my) / 2; let ux = -Math.sin(t), uy = Math.cos(t); if (ux * nx + uy * ny < 0) { ux = -ux; uy = -uy; }
      if (ux * nx + uy * ny < 0.97) break; nx = ux; ny = uy; c = mx * nx + my * ny;
    }
    let sum = 0, s0 = null, best = null, inBody = 0;
    for (let s = -far; s <= far; s++) {
      const x = hand[0] + c * nx - s * ny, y = hand[1] + c * ny + s * nx; if (x < w + 1 || y < w + 1 || x > W - w - 2 || y > H - w - 2) continue;
      if (body.some(b => inside(x, y, b))) { inBody++; continue; }
      const i = Math.round(y) * W + Math.round(x), v = Math.max(thin(i), thin(i + (Math.abs(nx) > Math.abs(ny) ? 1 : W)), thin(i - (Math.abs(nx) > Math.abs(ny) ? 1 : W))) - 0.42;
      if (sum <= 0) { sum = 0; s0 = s; inBody = 0; }
      sum += v; if (!best || sum > best.sum) best = { sum, a: s0, b: s, x0: hand[0] + c * nx - s0 * ny, y0: hand[1] + c * ny + s0 * nx, x, y };
    }
    if (!best || best.sum < 0.09 * T) continue;
    const e = [[best.x0, best.y0], [best.x, best.y]].sort((p, q) => Math.hypot(q[0] - hand[0], q[1] - hand[1]) - Math.hypot(p[0] - hand[0], p[1] - hand[1])), grip = Math.hypot(e[1][0] - hand[0], e[1][1] - hand[1]);
    if (grip > 0.6 * T && !body.some(([ax, ay, bx, by, q]) => inside(e[1][0], e[1][1], [ax, ay, bx, by, q + 0.35 * T]))) continue;       // the other end must be at the golfer
    // Edges of clothes and shadows end close to the body. A club head seldom does, so those count for little.
    const close = body.some(([ax, ay, bx, by, q]) => inside(e[0][0], e[0][1], [ax, ay, bx, by, q + 0.18 * T]));
    found.push({ x: e[0][0], y: e[0][1], score: (best.sum / T - 0.5 * Math.max(0, Math.abs(c) / T - 0.3)) * (close ? 0.25 : 1.6) });
  }
  found.sort((p, q) => q.score - p.score);
  const keep = []; for (const f of found) { if (keep.length >= 8) break; if (f.score > 0.15 && keep.every(k => Math.hypot(k.x - f.x, k.y - f.y) > 0.12 * T)) keep.push(f); }
  return keep;
}

/** Drops ends that stay in one place while the hands move: those belong to the background. */
export function dropFixed(frames, T) {
  return frames.map(f => ({ ...f, ends: f.ends.filter(e => frames.filter(g => Math.hypot(g.hand[0] - f.hand[0], g.hand[1] - f.hand[1]) > 0.35 * T && g.ends.some(q => Math.hypot(q.x - e.x, q.y - e.y) < 0.05 * T)).length < 4) }));
}

/** Picks one end per frame so that the whole path is smooth: the club head should carry on roughly as it was moving. frames: [{t, ends}]. down is the length of the downswing in seconds. */
export function linkEnds(frames, T, down) {
  const MISS = 0.08;
  let prev = [{ c: 0, last: null, vx: 0, vy: 0, path: null }];
  for (const f of frames) {
    const next = prev.map(p => ({ ...p, c: p.c + MISS, path: { e: null, up: p.path } }));          // not seen: remember where it was
    for (const e of f.ends) {
      const own = [];
      for (const p of prev) {
        let c = p.c - e.score, vx = 0, vy = 0;
        if (p.last) {
          const dt = Math.max(1e-6, (f.t - p.last.t) / down), dx = (e.x - p.last.x) / T, dy = (e.y - p.last.y) / T, d = Math.hypot(dx, dy); if (d / dt > 40) continue;
          const keep = Math.min(1, 0.05 / dt); vx = dx / dt; vy = dy / dt;
          c += 0.2 * d + 0.5 * Math.min(d + 0.1, Math.hypot(dx - p.vx * dt * keep, dy - p.vy * dt * keep));
        }
        own.push({ c, last: { x: e.x, y: e.y, t: f.t }, vx, vy, path: { e, up: p.path } });
      }
      own.sort((a, b) => a.c - b.c); next.push(...own.slice(0, 3));
    }
    prev = next.sort((a, b) => a.c - b.c).slice(0, 80);
  }
  const out = []; for (let q = prev[0]?.path; q; q = q.up) out.unshift(q.e);
  return out;
}

const blobs = (p, W, H, T) => {
  const P = k => [p[k][0] * W, p[k][1] * H], mid = (a, b) => [(P(a)[0] + P(b)[0]) / 2, (P(a)[1] + P(b)[1]) / 2], part = (a, b, r) => [...a, ...b, r * T], head = mid('earL', 'earR');
  return [part(mid('hipL', 'hipR'), mid('shL', 'shR'), 0.3), part(P('hipL'), P('hipR'), 0.22), part(P('shL'), P('shR'), 0.2), part(head, head, 0.36),
    ...['L', 'R'].flatMap(s => [part(P('hip' + s), P('kn' + s), 0.2), part(P('kn' + s), P('an' + s), 0.14), part(P('he' + s), P('to' + s), 0.12), part(P('sh' + s), P('el' + s), 0.13), part(P('el' + s), P('wr' + s), 0.1)])];
};
/**
 * Where the ball was: a small light spot near the ground that is there before impact and gone after it. Returns {x, y} in pixels or null.
 * pics are the frames in line with each other. quiet[0] says which times are before the downswing, quiet[1] which are at the end. hand is the hands at address and ground is the height of the feet. can(x, y) says whether a ball could be there.
 */
function findBall(pics, times, W, H, quiet, T, hand, ground, can) {
  const some = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.round(i * (a.length - 1) / (n - 1))]), pick = f => some(pics.filter((_, i) => f(times[i])), 9);
  const before = pick(quiet[0]), after = pick(quiet[1]); if (before.length < 4 || after.length < 3) return null;
  const x0 = Math.max(0, Math.round(hand[0] - 2.2 * T)), x1 = Math.min(W, Math.round(hand[0] + 2.2 * T)), y0 = Math.max(0, Math.round(ground - 0.45 * T)), y1 = Math.min(H, Math.round(ground + 0.45 * T)), w = x1 - x0, h = y1 - y0; if (w < 8 || h < 8) return null;
  const gone = new Float32Array(w * h), a = [], b = [], middle = v => { v.sort((p, q) => p - q); return v[v.length >> 1]; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y + y0) * W + x + x0; before.forEach((g, k) => { a[k] = g[i]; }); after.forEach((g, k) => { b[k] = g[i]; }); gone[y * w + x] = middle(a) - middle(b); }
  const done = new Uint8Array(w * h); let best = null;
  for (let s = 0; s < w * h; s++) {
    if (done[s] || gone[s] < 22) continue;
    const todo = [s]; let n = 0, sum = 0, sx = 0, sy = 0, l = w, r = 0, t = h, u = 0; done[s] = 1;
    while (todo.length) { const i = todo.pop(), x = i % w, y = (i - x) / w; n++; sum += gone[i]; sx += x; sy += y; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); u = Math.max(u, y); for (const [q, ok] of [[i - 1, x > 0], [i + 1, x < w - 1], [i - w, y > 0], [i + w, y < h - 1]]) if (ok && !done[q] && gone[q] >= 22) { done[q] = 1; todo.push(q); } }
    const bw = r - l + 1, bh = u - t + 1, size = Math.max(bw, bh); if (n < 4 || size > 0.14 * T || Math.min(bw, bh) < 0.5 * size || n < 0.5 * bw * bh || !can(sx / n + x0, sy / n + y0)) continue;
    const score = sum / n * Math.min(1, size / (0.04 * T)); if (!best || score > best.score) best = { x: sx / n + x0, y: sy / n + y0, score };
  }
  return best;
}

const lift = Uint8Array.from({ length: 256 }, (_, i) => 255 * (i / 255) ** 0.55);      // brightens shadows, where a dark club would be lost
const torso = (shots, W, H) => shots.map(({ p }) => Math.hypot((p.shL[0] + p.shR[0] - p.hipL[0] - p.hipR[0]) / 2 * W, (p.shL[1] + p.shR[1] - p.hipL[1] - p.hipR[1]) / 2 * H)).sort((a, b) => a - b)[shots.length >> 1];
/** The exact strike: {t, x, y} with the last time the ball is still there and its place from 0 to 1, or null when no ball leaves the picture (a practice swing, or a ball that can't be seen). */
export function findStrike(shots, W, H, m) {
  const down = m.impact - m.top, from = m.address ?? m.start, i0 = Math.max(0, shots.findIndex(s => s.t >= from)); if (shots.length < 12) return null;
  const T = torso(shots, W, H), p = shots[i0].p, lit = shots.map(s => s.grey.map(v => lift[v])), moved = lit.map(g => shake(lit[i0], g, W, H)), pics = lit.map((g, i) => unshift(g, W, H, moved[i]));
  const hand = [shots[i0].hand[0] * W, shots[i0].hand[1] * H], face = Math.sign(p.toL[0] + p.toR[0] - p.heL[0] - p.heR[0]) || 1, toe = Math.max(face * p.toL[0], face * p.toR[0]) * W, ground = Math.max(p.anL[1], p.anR[1]) * H + 0.05 * T;
  const legs = [i0, shots.length - 1].flatMap(i => blobs(shots[i].p, W, H, T).map(([a, b, c, d, r]) => [a - moved[i][0], b - moved[i][1], c - moved[i][0], d - moved[i][1], r + 0.06 * T]));
  // The ball lies clear of the feet, and in front of the toes when filmed from behind.
  const can = (x, y) => Math.hypot(x - hand[0], y - hand[1]) > 0.8 * T && !legs.some(b => inside(x, y, b)) && (!m.behind || face * x > toe + 0.15 * T), times = shots.map(s => s.t), last = times.at(-1);
  const ball = findBall(pics, times, W, H, [t => t >= from && t < m.top, t => t > Math.max(m.impact + down * 0.3, Math.min(last - down, times.at(-6)))], T, hand, ground, can); if (!ball) return null;
  const r = Math.max(1, Math.round(0.015 * T)), bright = pics.map(g => { let sum = 0, n = 0; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const v = g[(Math.round(ball.y) + y) * W + Math.round(ball.x) + x]; if (v != null) { sum += v; n++; } } return sum / n; });
  const mean = f => { const a = bright.filter((_, i) => f(times[i])); return a.reduce((x, y) => x + y, 0) / a.length; }, half = (mean(t => t >= from && t < m.top) + mean(t => t > last - down * 0.5)) / 2;
  let k = -1; bright.forEach((v, i) => { if (v > half) k = i; }); if (k < 0 || times[k] <= m.top || k === shots.length - 1) return null;
  return { t: times[k], x: (ball.x + moved[k][0]) / W, y: (ball.y + moved[k][1]) / H };
}

/** The middle of the club head, from the end of the shaft: the thick changed area next to it, no closer to the hands. Stays at the end when there is none. */
function headAt(grey, { lo, hi }, W, H, e, T, body, hand) {
  const r = Math.round(0.2 * T), w = Math.max(2, Math.round(0.022 * T)), x0 = Math.round(e.x), y0 = Math.round(e.y), on = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const i = y * W + x, g = grey[i]; return g > hi[i] + 7 || g < lo[i] - 7; };
  const thick = (x, y) => on(x, y) && on(x - w, y) && on(x + w, y) && on(x, y - w) && on(x, y + w), n = 2 * r + 1, mark = new Uint8Array(n * n); let best = null;
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r && thick(x0 + x, y0 + y) && !body.some(b => inside(x0 + x, y0 + y, b))) mark[(y + r) * n + x + r] = 1;
  for (let s = 0; s < n * n; s++) {
    if (mark[s] !== 1) continue;
    const todo = [s]; let c = 0, sx = 0, sy = 0, near = Infinity; mark[s] = 2;
    while (todo.length) { const i = todo.pop(), x = i % n, y = (i - x) / n; c++; sx += x - r; sy += y - r; near = Math.min(near, Math.hypot(x - r, y - r)); for (const [q, ok] of [[i - 1, x > 0], [i + 1, x < n - 1], [i - n, y > 0], [i + n, y < n - 1]]) if (ok && mark[q] === 1) { mark[q] = 2; todo.push(q); } }
    if (c >= Math.max(5, 0.0006 * T * T) && near < 0.09 * T && Math.hypot(x0 + sx / c - hand[0], y0 + sy / c - hand[1]) > Math.hypot(e.x - hand[0], e.y - hand[1]) - 0.1 * T && (!best || c > best.c)) best = { c, x: x0 + sx / c, y: y0 + sy / c };
  }
  return best && best.c < 0.05 * T * T ? { ...e, x: best.x, y: best.y } : e;
}

/**
 * The club head in each frame, as {t, x, y} from 0 to 1, or without x and y where it was not seen. est: true means worked out, not seen.
 * shots: [{t, p, hand, grey}] with p and hand from 0 to 1. m has the times of address, top and impact, behind: true when filmed from behind the ball, and ball: where findStrike saw it. The list also has address: the last moment the club was still, when that is seen. pause is called between frames so the screen can update.
 */
export async function followClub(shots, W, H, m, pause = () => {}) {
  if (shots.length < 8) return [];
  const down = m.impact - m.top;
  const T = torso(shots, W, H), lit = shots.map(s => s.grey.map(v => lift[v])), moved = lit.map(g => shake(lit[0], g, W, H)), pics = lit.map((g, i) => unshift(g, W, H, moved[i])), back = background(pics, W, H);
  const hands = shots.map((s, i) => [s.hand[0] * W - moved[i][0], s.hand[1] * H - moved[i][1]]), feet = shots.map(({ p }, i) => Math.max(p.anL[1], p.anR[1]) * H - moved[i][1]);
  const look = (i, longest) => ({ t: shots[i].t, hand: hands[i], ends: clubEnds(pics[i], back, W, H, hands[i], T, blobs(shots[i].p, W, H, T).map(([a, b, c, d, r]) => [a - moved[i][0], b - moved[i][1], c - moved[i][0], d - moved[i][1], r]), longest) });
  // At address the club head rests on the ground. Find the spot that most of those frames agree on.
  let start = null, early = [];
  if (m.address != null) {
    early = shots.map((s, i) => i).filter(i => shots[i].t <= m.address + down * 0.05).map(i => look(i).ends.filter(e => e.y > feet[i] - 0.35 * T));
    const all = early.flat();
    for (const e of all) { const votes = early.map(l => Math.max(0, ...l.filter(q => Math.hypot(q.x - e.x, q.y - e.y) < 0.12 * T).map(q => q.score))), sum = votes.reduce((a, b) => a + b, 0); if (votes.filter(Boolean).length >= early.length * 0.4 && (!start || sum > start.sum)) start = { x: e.x, y: e.y, sum }; }
  }
  const i0 = shots.findIndex(s => s.t >= m.address), seen = start, ball = m.ball ? { x: m.ball.x * W, y: m.ball.y * H } : null;
  if (m.address != null) {
    // Not seen, or not next to the ball: the ball shows where the club head was. Without a ball, follow the part of the shaft that is seen down to the ground.
    const h0 = hands[Math.max(0, i0)], ground = feet[Math.max(0, i0)] + 0.05 * T, p = shots[Math.max(0, i0)].p, face = Math.sign(p.toL[0] + p.toR[0] - p.heL[0] - p.heR[0]) || 1;
    if (ball && (!start || Math.hypot(start.x - ball.x, start.y - ball.y) > 1.2 * T)) start = { x: ball.x, y: ball.y, est: true };
    if (!start) {
      const drop = ground - h0[1], lines = shots.map((s, i) => i).filter(i => shots[i].t <= m.address + down * 0.05).flatMap(i => look(i).ends.map(e => [e.x - hands[i][0], e.y - hands[i][1]])).filter(([x, y]) => y > 0.15 * T && Math.abs(x) < 1.6 * y).map(([x, y]) => x / y).sort((a, b) => a - b);
      const slope = lines.length >= 3 ? lines[lines.length >> 1] : m.behind ? 0.85 * face : 0;
      start = { x: h0[0] + slope * drop, y: ground, est: true };
    }
  }
  const longest = start ? Math.min(2.4 * T, 1.4 * Math.hypot(start.x - hands[Math.max(0, i0)][0], start.y - hands[Math.max(0, i0)][1])) : 2.4 * T, frames = [];
  for (let i = 0; i < shots.length; i++) { frames.push(look(i, longest)); if (i % 4 === 3) await pause((i + 1) / shots.length); }
  const linked = dropFixed(frames, T);
  if (start) {
    const hit = shots.reduce((b, s, i) => Math.abs(s.t - m.impact) < Math.abs(shots[b].t - m.impact) ? i : b, 0), spot = ball || start, near = e => Math.hypot(e.x - spot.x, e.y - spot.y);
    linked.forEach((f, i) => {
      if (f.t <= m.address) f.ends = [{ x: start.x, y: start.y, score: 1, est: start.est }];
      else if (i === hit) { f.ends = f.ends.filter(e => near(e) < 0.7 * T).map(e => ({ ...e, score: e.score + 4 })); f.ends.push({ x: spot.x, y: spot.y, score: 4.6, est: !ball && start.est }); }       // the club always comes back to the ball, so this frame counts most
    });
  }
  const from = hands[Math.max(0, i0)], full = start ? Math.hypot(start.x - from[0], start.y - from[1]) : 0;
  linked.forEach((f, i) => {
    // With the hands above the shoulders, before impact, the club head is not below the hips.
    const { shL, shR, hipL, hipR } = shots[i].p; if (f.t < m.impact && shots[i].hand[1] < Math.min(shL[1], shR[1])) f.ends = f.ends.filter(e => e.y + moved[i][1] < (hipL[1] + hipR[1]) / 2 * H);
    // Without a club head at address, a line that stops close to the hands is mostly a shaft whose far part is lost in the dark.
    if (!seen && m.address != null && f.t > m.impact + down * 0.05) f.ends = [];       // too dark near the ground to follow it past the ball
    if (!seen) f.ends = f.ends.filter(e => Math.hypot(e.x - f.hand[0], e.y - f.hand[1]) > 0.5 * T);
    // While the hands are where they were at address, at the start and just before impact, the club points down and is about as long as at address. Halfway down the hands pass there too, with the club still up.
    if (m.address != null && (f.t < m.top || f.t > m.impact - down * 0.2) && f.t <= m.impact && Math.hypot(f.hand[0] - from[0], f.hand[1] - from[1]) < 0.3 * T) f.ends = f.ends.filter(e => e.y > f.hand[1] && (seen || Math.hypot(e.x - f.hand[0], e.y - f.hand[1]) > 0.75 * full));
  });
  const path = linkEnds(linked, T, down), bodies = i => blobs(shots[i].p, W, H, T).map(([a, b, c, d, r]) => [a - moved[i][0], b - moved[i][1], c - moved[i][0], d - moved[i][1], r]), mid = v => { v.sort((a, b) => a - b); return v[v.length >> 1]; };
  // From the end of the shaft to the middle of the club head.
  const heads = path.map((e, i) => e && !e.est && !(ball && e.x === ball.x && e.y === ball.y) ? headAt(pics[i], back, W, H, e, T, bodies(i), hands[i]) : e);
  let address = null;
  if (seen) {
    // The club can start to move before the arms do. Follow it from the still position, so that the line starts with the club.
    const ends = shots.map((s, i) => s.t <= m.address ? early[i].filter(e => Math.hypot(e.x - seen.x, e.y - seen.y) < 0.8 * T) : null), still = i => ends[i].some(e => Math.hypot(e.x - seen.x, e.y - seen.y) < 0.05 * T);
    let k = -1; ends.forEach((l, i) => { if (l && still(i)) k = i; });
    if (k >= 0) {
      const all = ends.map((l, i) => l && i <= k && still(i) ? headAt(pics[i], back, W, H, l.find(e => Math.hypot(e.x - seen.x, e.y - seen.y) < 0.05 * T), T, bodies(i), hands[i]) : null).filter(Boolean), rest = { x: mid(all.map(e => e.x)), y: mid(all.map(e => e.y)) };
      address = shots[k].t; let last = seen;
      ends.forEach((l, i) => { if (!l) return; if (i <= k) { heads[i] = rest; return; } const e = l.filter(q => Math.hypot(q.x - last.x, q.y - last.y) < 0.35 * T).sort((a, b) => b.score - a.score)[0]; heads[i] = e ? headAt(pics[i], back, W, H, e, T, bodies(i), hands[i]) : null; if (e) last = e; });
    }
  }
  const out = heads.map((e, i) => e ? { t: shots[i].t, x: (e.x + moved[i][0]) / W, y: (e.y + moved[i][1]) / H, ...(e.est && { est: true }) } : { t: shots[i].t });
  out.address = address; return out;
}
