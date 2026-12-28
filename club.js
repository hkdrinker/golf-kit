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
 * Possible club heads in one frame, best first: the far ends of thin lines that start at the hands.
 * T is the length of the torso in pixels. body is a list of [x1, y1, x2, y2, radius]: the line may cross it but not end in it.
 */
export function clubEnds(grey, back, W, H, hand, T, body, longest = 2.4 * T) {
  const step = Math.max(1, T / 140), far = longest, near = 0.1 * T, found = [], { lo, hi, noise } = back;
  const diff = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return -1; const i = y * W + x, g = grey[i]; return g > hi[i] ? g - hi[i] : g < lo[i] ? lo[i] - g : 0; };
  for (let a = 0; a < 360; a += 1.5) {
    const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
    let best = null;
    for (let o = -3; o <= 3; o++) {
      const ox = hand[0] - s * o * T * 0.035, oy = hand[1] + c * o * T * 0.035;
      let sum = 0;
      for (let r = near; r < far; r += step) {
        const x = ox + c * r, y = oy + s * r, m = diff(x, y); if (m < 0) break;
        if (body.some(b => inside(x, y, b))) continue;
        const w = T * 0.045 + r * 0.05, mid = Math.max(m, diff(x - s * step, y + c * step), diff(x + s * step, y - c * step));
        const side = Math.max(diff(x - s * w, y + c * w), diff(x + s * w, y - c * w));
        sum += Math.min(1, Math.max(0, (mid - 0.7 * side - 3) / (6 + 4 * noise[Math.round(y) * W + Math.round(x)]))) - 0.42;
        if (sum < -0.1 * T / step) break;
        if (!best || sum > best.sum) best = { sum, x, y, r };
      }
    }
    if (best && best.sum * step > 0.05 * T) found.push({ x: best.x, y: best.y, score: best.sum * step / T, a, r: best.r });
  }
  // An end part-way along a longer line is a point on the shaft, not the club head.
  const part = f => found.some(g => g.r > f.r + 0.08 * T && g.score > 0.55 * f.score && Math.abs((g.a - f.a + 540) % 360 - 180) < 7);
  const ends = found.filter(f => !part(f)).sort((p, q) => q.score - p.score);
  const keep = []; for (const f of ends) { if (keep.length >= 8) break; if (keep.every(k => Math.hypot(k.x - f.x, k.y - f.y) > 0.12 * T)) keep.push(f); }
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
 * pics are the frames in line with each other, hand is the hands at address and ground is the height of the feet. can(x, y) says whether a ball could be there.
 */
export function findBall(pics, times, W, H, m, T, hand, ground, can) {
  const down = m.impact - m.top, some = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.round(i * (a.length - 1) / (n - 1))]), pick = f => some(pics.filter((_, i) => f(times[i])), 9);
  const before = pick(t => t > m.address + down * 0.6 && t < m.impact - down * 0.15), after = pick(t => t > m.impact + down * 0.12); if (before.length < 4 || after.length < 3) return null;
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

/**
 * The club head in each frame, as {t, x, y} from 0 to 1, or without x and y where it was not seen. est: true means worked out, not seen.
 * shots: [{t, p, hand, grey}] with p and hand from 0 to 1. m has the times of address, top and impact, and behind: true when filmed from behind the ball. pause is called between frames so the screen can update.
 */
export async function followClub(shots, W, H, m, pause = () => {}) {
  if (shots.length < 8) return [];
  const down = m.impact - m.top, lift = Uint8Array.from({ length: 256 }, (_, i) => 255 * (i / 255) ** 0.55);      // brightens shadows, where a dark club would be lost
  const T = shots.map(({ p }) => Math.hypot((p.shL[0] + p.shR[0] - p.hipL[0] - p.hipR[0]) / 2 * W, (p.shL[1] + p.shR[1] - p.hipL[1] - p.hipR[1]) / 2 * H)).sort((a, b) => a - b)[shots.length >> 1];
  const lit = shots.map(s => s.grey.map(v => lift[v])), moved = lit.map(g => shake(lit[0], g, W, H)), pics = lit.map((g, i) => unshift(g, W, H, moved[i])), back = background(pics, W, H);
  const hands = shots.map((s, i) => [s.hand[0] * W - moved[i][0], s.hand[1] * H - moved[i][1]]), feet = shots.map(({ p }, i) => Math.max(p.anL[1], p.anR[1]) * H - moved[i][1]);
  const look = (i, longest) => ({ t: shots[i].t, hand: hands[i], ends: clubEnds(pics[i], back, W, H, hands[i], T, blobs(shots[i].p, W, H, T).map(([a, b, c, d, r]) => [a - moved[i][0], b - moved[i][1], c - moved[i][0], d - moved[i][1], r]), longest) });
  // At address the club head rests on the ground. Find the spot that most of those frames agree on.
  let start = null;
  if (m.address != null) {
    const early = shots.map((s, i) => i).filter(i => shots[i].t <= m.address + down * 0.05).map(i => look(i).ends.filter(e => e.y > feet[i] - 0.35 * T)), all = early.flat();
    for (const e of all) { const votes = early.map(l => Math.max(0, ...l.filter(q => Math.hypot(q.x - e.x, q.y - e.y) < 0.12 * T).map(q => q.score))), sum = votes.reduce((a, b) => a + b, 0); if (votes.filter(Boolean).length >= early.length * 0.4 && (!start || sum > start.sum)) start = { x: e.x, y: e.y, sum }; }
  }
  const i0 = shots.findIndex(s => s.t >= m.address), seen = start;
  if (m.address != null) {
    // Not seen, or not next to the ball: the ball shows where the club head was. Without a ball, follow the part of the shaft that is seen down to the ground.
    const h0 = hands[Math.max(0, i0)], ground = feet[Math.max(0, i0)] + 0.05 * T, k0 = Math.max(0, i0), p = shots[k0].p, face = Math.sign(p.toL[0] + p.toR[0] - p.heL[0] - p.heR[0]) || 1, toe = Math.max(face * p.toL[0], face * p.toR[0]) * W - face * moved[k0][0];
    const legs = [k0, shots.length - 1].flatMap(i => blobs(shots[i].p, W, H, T).map(([a, b, c, d, r]) => [a - moved[i][0], b - moved[i][1], c - moved[i][0], d - moved[i][1], r + 0.06 * T]));
    // The ball lies clear of the feet, and in front of the toes when filmed from behind.
    const can = (x, y) => Math.hypot(x - h0[0], y - h0[1]) > 0.8 * T && !legs.some(b => inside(x, y, b)) && (!m.behind || face * x > toe + 0.15 * T), ball = findBall(pics, shots.map(s => s.t), W, H, m, T, h0, ground, can);
    if (ball && (!start || Math.hypot(start.x - ball.x, start.y - ball.y) > 0.4 * T)) start = { x: ball.x, y: ball.y, est: true };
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
    const hit = shots.reduce((b, s, i) => Math.abs(s.t - m.impact) < Math.abs(shots[b].t - m.impact) ? i : b, 0), near = e => Math.hypot(e.x - start.x, e.y - start.y);
    linked.forEach((f, i) => {
      if (f.t <= m.address) f.ends = [{ x: start.x, y: start.y, score: 1, est: start.est }];
      else if (i === hit) { f.ends = f.ends.filter(e => near(e) < 0.7 * T).map(e => ({ ...e, score: e.score + 4 })); f.ends.push({ x: start.x, y: start.y, score: 4.6, est: start.est }); }       // the club always comes back to the ball, so this frame counts most
    });
  }
  const from = hands[Math.max(0, i0)], full = start ? Math.hypot(start.x - from[0], start.y - from[1]) : 0;
  for (const f of linked) {
    // Without a club head at address, a line that stops close to the hands is mostly a shaft whose far part is lost in the dark.
    if (!seen && m.address != null && f.t > m.impact + down * 0.05) f.ends = [];       // too dark near the ground to follow it past the ball
    if (!seen) f.ends = f.ends.filter(e => Math.hypot(e.x - f.hand[0], e.y - f.hand[1]) > 0.5 * T);
    // While the hands are where they were at address, before and at impact, the club points down and is about as long as at address.
    if (m.address != null && f.t <= m.impact && Math.hypot(f.hand[0] - from[0], f.hand[1] - from[1]) < 0.3 * T) f.ends = f.ends.filter(e => e.y > f.hand[1] && (seen || Math.hypot(e.x - f.hand[0], e.y - f.hand[1]) > 0.75 * full));
  }
  return linkEnds(linked, T, down).map((e, i) => e ? { t: shots[i].t, x: (e.x + moved[i][0]) / W, y: (e.y + moved[i][1]) / H, ...(e.est && { est: true }) } : { t: shots[i].t });
}
