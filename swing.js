// Measures a swing from the body points that pose.js finds, and compares it with good players. Right-handed golfer. No network, no AI.
import { kind } from './coach.js';

export const PHASES = [['address', 'Address'], ['top', 'Top'], ['impact', 'Impact'], ['finish', 'Finish']];
/** The version of the app, the same number as VERSION in sw.js, and the last version that changed how a swing is analysed. Results from before that are out of date. */
export const APP = 14, ANALYSIS = 11;
export const ANGLES = {
  'Down the line': { name: 'Behind the ball', how: 'Phone behind the ball, looking at the target. Measures posture, hips, back knee and head movement.' },
  'Face-on': { name: 'Facing the ball', how: 'Phone in front of you, looking at your chest. Measures side-to-side movement of hips and head, body tilt and left arm.' },
};
const IN = 2.54;

/* ---------- geometry, in units of video height ---------- */
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.min(a[2], b[2])];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };
/** How far a joint is bent, in degrees. 0 is straight. */
const bent = (a, b, c) => { const d = Math.abs(Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) * 180 / Math.PI; return 180 - Math.min(d, 360 - d); };
const wrist = p => { const a = p.wrL, b = p.wrR, u = a[2] + 0.02, v = b[2] + 0.02; return [(a[0] * u + b[0] * v) / (u + v), (a[1] * u + b[1] * v) / (u + v), Math.max(a[2], b[2])]; };

/** Adds the joints used for measuring. aspect is width / height. */
function body(f, aspect) {
  const p = {}; for (const k in f.p) p[k] = [f.p[k][0] * aspect, f.p[k][1], f.p[k][2]];
  return { t: f.t, p, hand: wrist(p), hip: mid(p.hipL, p.hipR), sh: mid(p.shL, p.shR), head: mid(p.earL, p.earR) };
}
const torso = bs => median(bs.map(b => dist(b.hip, b.sh))) || 0.2;

/**
 * Where the hands are in each body frame. Both hands hold one club, but in dark clothes one wrist is often placed wrongly.
 * So this picks the left wrist, the right wrist or their middle in every frame, whichever makes the shortest way through the swing.
 */
function handPath(bs) {
  const T = torso(bs), cost = [], from = [], picks = bs.map(b => dist(b.p.wrL, b.p.wrR) < 0.35 * T ? [b.hand] : [b.hand, b.p.wrL, b.p.wrR]);
  bs.forEach((b, i) => {
    cost[i] = []; from[i] = [];
    const apart = dist(b.p.wrL, b.p.wrR) / T, shoulder = b.sh, reach = q => Math.max(0, dist(q, shoulder) / T - 1.35);
    picks[i].forEach((q, k) => {
      const own = (k ? 0.03 : 0.25 * apart) + 0.1 * (1 - q[2]) + reach(q); if (!i) { cost[i][k] = own; return; }
      let best = 0, low = Infinity; picks[i - 1].forEach((u, j) => { const c = cost[i - 1][j] + dist(u, q) / T; if (c < low) { low = c; best = j; } });
      cost[i][k] = low + own; from[i][k] = best;
    });
  });
  const out = []; let k = cost.at(-1).indexOf(Math.min(...cost.at(-1))); for (let i = bs.length - 1; i >= 0; i--) { out[i] = picks[i][k]; k = from[i][k]; }
  return out;
}

/** Value at 0 of a curve (a parabola) through nearby points, ignoring points that jump out of line. n: [[time, value, weight]]. */
function curveAt(n, reach) {
  let trust = n.map(() => 1), fit = 0;
  for (let round = 0; round < 3; round++) {
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
    n.forEach(([t, y, c], i) => { const u = t / reach, w = (1 - Math.min(1, Math.abs(u)) ** 3) ** 3 * c * trust[i], q = u * u; s0 += w; s1 += w * u; s2 += w * q; s3 += w * q * u; s4 += w * q * q; y0 += w * y; y1 += w * y * u; y2 += w * y * q; });
    s2 += 1e-9; s4 += 1e-6 * s0 + 1e-9;
    const d = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2); if (Math.abs(d) < 1e-12) return s0 ? y0 / s0 : n[0][1];
    fit = (y0 * (s2 * s4 - s3 * s3) - s1 * (y1 * s4 - s3 * y2) + s2 * (y1 * s3 - s2 * y2)) / d;
    const g = (s0 * (y1 * s4 - y2 * s3) - y0 * (s1 * s4 - s3 * s2) + s2 * (s1 * y2 - s2 * y1)) / d, h = (s0 * (s2 * y2 - s3 * y1) - s1 * (s1 * y2 - s2 * y1) + y0 * (s1 * s3 - s2 * s2)) / d;
    const off = n.map(([t, y]) => { const u = t / reach; return Math.abs(y - fit - g * u - h * u * u); }), lim = 5 * median(off) + 1e-6;
    trust = off.map(o => o < lim ? (1 - (o / lim) ** 2) ** 2 : 0);
  }
  return fit;
}
/** Removes the shaking of points between frames by fitting a smooth curve through each point's movement. Arms get a shorter curve in the downswing, where they are fast. */
export function steady(frames, aspect, m) {
  const bs = frames.map(f => body(f, aspect)), T = torso(bs), down = Math.max(0.1, m.impact - m.top), path = handPath(bs);
  // A wrist far from the hands is a mistake: both hands are on the club.
  frames = frames.map((f, i) => { const p = { ...f.p }; for (const k of ['wrL', 'wrR']) if (dist(bs[i].p[k], path[i]) > 0.3 * T) p[k] = [path[i][0] / aspect, path[i][1], Math.min(p[k][2], 0.3)]; return { t: f.t, p }; });
  const out = frames.map(f => {
    const fast = f.t > m.top - down * 0.15 && f.t < m.impact + down * 0.6, p = {};
    for (const k in f.p) {
      const reach = down * (/^(el|wr)/.test(k) ? (fast ? 0.22 : 0.45) : fast ? 0.45 : 0.8);
      let r = reach, near; do { near = frames.filter(g => Math.abs(g.t - f.t) < r); r *= 1.4; } while (near.length < 7 && r < reach * 8);
      const fit = j => curveAt(near.map(g => [g.t - f.t, g.p[k][j], g.p[k][2] + 0.05]), r / 1.4);
      p[k] = [fit(0), fit(1), f.p[k][2]];
    }
    return { t: f.t, p };
  });
  // Standing still before the swing: hold the address position.
  const A = m.address != null ? out.reduce((a, b) => Math.abs(b.t - m.address) < Math.abs(a.t - m.address) ? b : a) : null;
  const same = f => Object.keys(f.p).every(k => Math.hypot((f.p[k][0] - A.p[k][0]) * aspect, f.p[k][1] - A.p[k][1]) < 0.12 * T);
  return A ? out.map(f => f.t < A.t && same(f) ? { t: f.t, p: A.p } : f) : out;
}
/** Middle of the hands, from 0 to 1. */
export const handAt = p => wrist(p);

/* ---------- find the swing ---------- */
/** Address, top, impact and finish times, or null when there is no swing. The fastest downswing wins, so practice swings are ignored. rough is an earlier, coarser answer for the same swing, with hit when the time of the strike is known. */
export function findPhases(frames, aspect, rough) {
  const bs = frames.map(f => body(f, aspect)); if (bs.length < 8) return null;
  const T = torso(bs), path = handPath(bs), t = bs.map(b => b.t), n = bs.length, hipY = i => median(bs.slice(Math.max(0, i - 2), i + 3).map(b => b.hip[1])), raw = path.map((h, i) => (hipY(i) - h[1]) / T);
  // The middle value over a short time, so that one bad frame does not make a top or a low point.
  const level = w => raw.map((_, i) => { let l = i, r = i; while (l > 0 && t[i] - t[l - 1] <= w) l--; while (r < n - 1 && t[r + 1] - t[i] <= w) r++; const k = Math.min(i - l, r - i); return median(raw.slice(i - k, i + k + 1)); });
  const down = rough ? rough.impact - rough.top : 0, near = x => t.reduce((b, v, k) => Math.abs(v - x) < Math.abs(t[b] - x) ? k : b, 0), most = (a, b) => { let k = a; for (let q = a; q <= b; q++) if (up[q] > up[k]) k = q; return k; };
  // The end of the backswing. Some golfers pause at the top, and then the downswing starts at the end of the pause.
  const turn = (i, j) => {
    const until = by => { let q = i; for (let k = i + 1; k < j; k++) if (up[k] > up[i] - by) q = k; return q; };
    let q = until(0.2), first = i; while (first > 0 && up[first - 1] > up[i] - 0.3) first--;
    if (t[q] - t[first] > (t[j] - t[q]) * 0.8) q = until(0.35);
    let top = q; for (let k = q - 1; k >= i && t[q] - t[k] < (t[j] - t[q]) * 0.45; k--) if (up[k] > up[top]) top = k;
    return top;
  };
  let best = null, up = rough ? level(down * 0.14) : raw;
  if (rough) {
    let j = near(rough.hit ?? rough.impact); if (rough.hit == null) for (let k = 0; k < n; k++) if (Math.abs(t[k] - rough.impact) < down * 0.5 && up[k] < up[j]) j = k;
    const from = Math.min(rough.top - down * 0.5, rough.hit != null ? rough.hit - (rough.hit - rough.start) * 0.35 : Infinity), i = most(near(from), near(t[j] - down * 0.15));       // with the strike known, a top that was found too late can be put right if (i >= j) return null;
    best = { i: turn(i, j), j, e: most(j, near(Math.max(rough.finish, t[j] + down))) };
  } else for (const round of [0, 1]) {
    if (round) { if (!best) return null; up = level((t[best.j] - t[best.i]) * 0.14); }
    // How long the hands stay high on each side of a low point: long for a real strike, short for a bad frame in the backswing.
    const calm = raw.map((_, i) => median(raw.slice(Math.max(0, i - 2), i + 3))), stay = (k, step) => { const s = k; while (k + step >= 0 && k + step < n && calm[k + step] > 0.3) k += step; return Math.abs(t[k] - t[s]); }, all = [];
    for (let j = 1; j < n; j++) {
      if (up[j] > 0.4 || up[j] > up[j - 1] || (j + 1 < n && up[j] > up[j + 1])) continue;       // a low point of the hands
      let i = j; for (let k = j - 1; k >= 0 && up[k] > up[i] - 0.3; k--) if (up[k] > up[i]) i = k;
      if (up[i] < 0.7) continue;                                                                   // hands never got high
      let e = j; for (let k = j + 1; k < n && up[k] > up[e] - 0.3; k++) if (up[k] > up[e]) e = k;
      if (up[e] < 0.6) continue;                                                                   // no follow-through
      const top = turn(i, j); all.push({ i: top, j, e, speed: (up[top] - up[j]) / (t[j] - t[top]), stay: Math.min(stay(i, -1), stay(e, 1)) });
    }
    const long = Math.max(...all.map(c => c.stay)) * 0.5; best = all.filter(c => c.stay >= long).sort((a, b) => b.speed - a.speed)[0] || null;
  }
  if (!best) return null;
  const { i, j, e } = best, move = (a, b) => dist(path[a], path[b]) / T;
  // Address: go back from the top to the last moment when shoulders and arms were still. Hands alone are not enough: from behind, they first move straight away from the camera.
  const arms = ['shL', 'shR', 'elL', 'elR', 'wrL', 'wrR'], shifted = (x, y) => arms.reduce((s, k) => s + dist(bs[x].p[k], bs[y].p[k]), 0) / 6 / T;
  // In dark clothes the points shake even when the golfer is still, so the stillest moment decides what counts as still.
  const wait = (t[j] - t[i]) * 0.3, still = []; for (let k = i - 1; k > 0; k--) { if (up[k] > 0.25) continue; let m = k - 1; while (m > 0 && t[k] - t[m] < wait) m--; if (t[k] - t[m] >= wait * 0.7) still.push([k, shifted(k, m)]); }
  const least = Math.min(...still.map(q => q[1])), calm = least < 0.045 ? 0.045 : least < 0.16 ? least * 1.3 : 0; let a = still.find(q => q[1] < calm)?.[0] ?? null;
  if (a != null) { const rest = a; while (a + 1 < i && shifted(a + 1, rest) < Math.max(0.05, least * 1.1)) a++; }
  // Impact: the hands come back to where they were at address. Without an address, use their lowest point.
  let im = j;
  if (a != null && rough?.hit == null) for (let k = i + 1; k < e && t[k] <= t[j] + (t[j] - t[i]) * 0.4; k++) if (up[k] < 0.35 && move(k, a) < move(im, a)) im = k;
  im = Math.max(im, j);
  // Finish: after impact, the first moment the hands are high and almost still.
  let fin = e;
  for (let k = im + 1; k < n - 1; k++) {
    let q = k + 1; while (q < n - 1 && t[q] - t[k] < (t[im] - t[i]) * 0.3) q++;
    if (up[k] > 0.6 && shifted(k, q) < 0.06) { fin = k; break; }
  }
  return { ...(a != null ? { address: t[a] } : {}), top: t[i], impact: t[im], finish: t[fin], start: a != null ? t[a] : t[0], end: Math.min(t[n - 1], t[fin]) };
}

/** Which moments to look at closely once the swing is roughly known. */
export function closeUp(m, duration, fps) {
  const out = [], down = m.impact - m.top, add = (a, b, n) => { const s = Math.max((b - a) / n, 1 / fps); for (let t = a; t < b; t += s) out.push(t); };
  add(Math.max(0, m.start - down * 0.8), m.top - down * 0.3, 55);
  add(m.top - down * 0.3, m.impact + down * 0.4, 60);
  add(m.impact + down * 0.4, Math.min(duration, m.end + down * 0.5), 25);
  return out.map(t => (Math.floor(t * fps) + 0.5) / fps).filter((t, i, a) => t < duration && t !== a[i - 1]);
}

/* ---------- checks for each camera angle ---------- */
const TOUR = 'Tour data', GUIDE = 'Coaching guide';
const isWood = club => ['driver', 'wood'].includes(kind(club));
const TEMPO = {
  id: 'tempo', name: 'Tempo', unit: ' to 1', dp: 1, at: 'impact', w: 3, basis: TOUR, src: 'SportsBox AI, 2026', links: ['spread'],
  range: c => isWood(c) ? [2.7, 5.1] : [2.9, 4.7], near: 0.6,
  low: { fix: 'Take more time going back', why: 'Your backswing is quick compared with your downswing, so there is little time to set up the strike.', drills: ['Metronome swings: set the Tempo tab to a slow beat, start on one beat and reach the top on a later one. 10 swings.', 'Pause at the top: hold for one second, then swing. 10 balls at half speed.', 'Feet together: swing at 70% with your feet touching. 10 balls.'] },
  high: { fix: 'Speed up a slow backswing', why: 'Your backswing is long and slow compared with your downswing, which makes the timing hard to repeat.', drills: ['Metronome swings: use the Tempo tab and keep the same count for every swing. 10 swings.', 'Three in a row: make three non-stop practice swings, then hit. 8 balls.', 'Shorter backswing: stop when your left arm is level with your shoulders. 10 balls.'] },
};
const HEAD_UP = { id: 'headUp', name: 'Head up or down', unit: ' cm', dp: 0, sign: true, at: 'impact', w: 3, basis: GUIDE, src: 'Largest movement from address to impact; ranges set by this app', links: ['spread'],
  range: () => [-8, 4], near: 4,
  low: { fix: 'Keep your height on the way down', why: 'Your head drops a lot before impact, so it is hard to find the ball at the same height each time.', drills: ['Brush the ground: practice swings that touch the same spot. 10 swings.', 'Head on the wall: forehead on a cushion against a wall, slow swings with no club. 10 times.', 'Smooth 80%: hit at 80% effort. 10 balls.'] },
  high: { fix: 'Keep your head down to impact', why: 'Your head rises before the strike, which leads to thin shots.', drills: ['See the tee: keep looking at the tee or mark until the ball has gone. 10 balls.', 'Chest to the ball: half swings with your chest pointing down at impact. 10 balls.', 'Backside on the wall: slow swings, keeping contact to impact. 10 swings.'] } };
const CHECKS = {
  'Down the line': [
    { id: 'bend', name: 'Forward bend at address', unit: '°', dp: 0, at: 'address', w: 3, basis: TOUR, src: 'SportsBox AI about 30°, GOLFTEC about 40°', links: [],
      range: () => [28, 42], near: 5,
      low: { fix: 'Bend more from the hips at address', why: 'Standing too upright leaves little room for the arms and makes the swing flat.', drills: ['Club on the spine: hold a club along your back, touching head, back and tailbone. Bend from the hips and keep all three touching. 10 times.', 'Backside to the wall: stand a hand’s width away and push your hips back until they touch. 10 times.', 'Mirror check: set up side-on to a mirror and match the good-player range. 5 times.'] },
      high: { fix: 'Stand a little taller at address', why: 'Too much bend pushes your weight to the toes, and the body then has to stand up during the swing.', drills: ['Chin up: set up with your chest proud and chin off your chest. 10 times.', 'Rock and settle: rock from toes to heels, then settle in the middle of your feet. Before every ball, 10 balls.', 'Arms hang: let your arms hang straight down, then grip the club there. 10 times.'] } },
    { id: 'posture', name: 'Bend change, address to impact', unit: '°', dp: 0, sign: true, at: 'impact', w: 5, basis: TOUR, src: 'SportsBox AI: about the same at both, ±6° allowed here', links: ['pathOut', 'spread'],
      range: () => [-6, 6], near: 5,
      low: { fix: 'Stay in your posture through impact', why: 'Your upper body stands up before the strike. The club then has to be saved by the hands, which hurts contact and direction.', drills: ['Backside on the wall: make slow swings with your backside touching a wall from start to impact. 10 swings.', 'Chest to the ball: hit half swings and feel your chest still pointing down at impact. 10 balls.', 'Freeze after impact: stop with hands at hip height and check that your bend has not changed. 8 balls.'] },
      high: { fix: 'Stop dipping into the ball', why: 'Your upper body bends further down on the way to the ball, so the low point of the swing moves around.', drills: ['Head on the wall: rest your forehead on a cushion against a wall and make slow swings with no club. 10 times.', 'Tall and turn: half swings, feeling the same height from start to finish. 10 balls.', 'Brush the ground: practice swings that touch the ground in the same spot. 10 swings.'] } },
    { id: 'hips', name: 'Hips towards the ball at impact', unit: ' cm', dp: 0, sign: true, at: 'impact', w: 5, basis: GUIDE, src: 'Good players keep the hips back; ranges set by this app', links: ['pathOut', 'spread'],
      range: () => [-8, 4], near: 4,
      low: { fix: 'Keep your weight centred', why: 'Your hips move well away from the ball, which can pull you onto your heels.', drills: ['Heel lift: hit half swings with your heels just off the ground. 8 balls.', 'Rock and settle: settle in the middle of your feet before every ball. 10 balls.', 'Hold the finish: keep your balance for three seconds. 10 balls.'] },
      high: { fix: 'Keep your hips back', why: 'Your hips move towards the ball, so the arms run out of room. That often sends the path to the right and makes the hands flip the face shut.', drills: ['Backside on the wall: touch the wall with both sides at address, the right at the top and the left at impact. 10 slow swings.', 'Bag behind you: hit half swings with your bag touching your backside, and keep contact. 10 balls.', 'Feet-back setup: hit half swings with your weight slightly towards your heels. 8 balls.'] } },
    { id: 'knee', name: 'Back knee change, address to top', unit: '°', dp: 0, sign: true, at: 'top', w: 2, basis: TOUR, src: 'GEARS, 61 Tour swings', links: [], flip: true,
      range: c => isWood(c) ? [-11, 12] : [-5, 12], near: 5,
      low: { fix: 'Don’t sink into the back knee', why: 'Your back knee bends more going back, which stops the hips turning.', drills: ['Hip turn drill: arms crossed on your chest, turn until your right pocket is behind you. 10 times.', 'Let the knee give: allow the right leg to straighten slightly as you turn. 10 slow swings.', 'Stop at the top and check the right knee. 8 swings.'] },
      high: { fix: 'Keep some flex in the back knee', why: 'Your back leg goes nearly straight, so you lose the push for the downswing.', drills: ['Ball between the knees: hold a small ball there to the top. 10 slow swings.', 'Stop at the top: check that the right knee is still soft. 8 swings.', 'Three-quarter swings: shorten the backswing until the knee stays flexed. 10 balls.'] } },
    HEAD_UP,
    { id: 'headIn', name: 'Head towards or away from the ball', unit: ' cm', dp: 0, sign: true, at: 'impact', w: 3, basis: GUIDE, src: 'Largest movement from address to impact; plus is towards the ball; ranges set by this app', links: ['spread'],
      range: () => [-5, 5], near: 4,
      low: { fix: 'Don’t pull your head back from the ball', why: 'Your head moves away from the ball before impact, which leads to toe strikes and thin shots.', drills: ['Rock and settle: settle in the middle of your feet before every ball. 10 balls.', 'Head near a wall: stand with the back of your head a hand’s width from a wall and swing slowly without touching it. 10 times.', 'Smooth 80%: hit at 80% effort and hold the finish. 10 balls.'] },
      high: { fix: 'Keep your head from moving in towards the ball', why: 'Your head moves towards the ball before impact, so your weight goes to the toes and strikes come off the heel.', drills: ['Head on the wall: forehead on a cushion against a wall, slow swings with no club. 10 times.', 'Weight in the heels: hit half swings with your toes light. 10 balls.', 'Backside on the wall: slow swings, keeping contact to impact. 10 swings.'] } },
    TEMPO],
  'Face-on': [
    { id: 'shift', name: 'Hips towards target at impact', unit: ' cm', dp: 0, sign: true, at: 'impact', w: 5, basis: TOUR, src: 'SportsBox AI and GEARS', links: ['attackShallow', 'spread'],
      range: c => isWood(c) ? [2.4 * IN, 6.2 * IN] : [3.2 * IN, 5.5 * IN], near: 3,
      low: { fix: 'Move onto your front foot', why: 'Your hips stay back, so the club reaches its lowest point too early. That causes heavy and thin shots.', drills: ['Step through: hit half swings and let your back foot step towards the target after impact. 10 balls.', 'Front-foot halves: start with 60% of your weight on the front foot and keep it there. 10 balls.', 'Bump the bag: put your bag just outside your front hip and touch it before you hit. 10 slow swings.'] },
      high: { fix: 'Turn more, slide less', why: 'Your hips slide a long way towards the target, so there is less turn and the arms get stuck behind.', drills: ['Wall by the front hip: stand about 10 cm from it and turn without leaning on it. 10 slow swings.', 'Left pocket back: feel your left pocket move behind you through impact. 10 balls.', 'Feet together: swing at 70% with your feet touching. 10 balls.'] } },
    { id: 'sway', name: 'Hips away from target going back', unit: ' cm', dp: 0, at: 'top', w: 3, basis: TOUR, src: 'SportsBox AI', links: ['attackShallow', 'spread'],
      range: c => isWood(c) ? [0, 2.8 * IN] : [0, 2 * IN], near: 3,
      high: { fix: 'Turn instead of swaying back', why: 'Your hips slide away from the target going back, and it is hard to return to the same place every time.', drills: ['Wall by the back hip: stand a few centimetres away and turn without touching it. 10 times.', 'Club across the hips: hold it there and turn it, without moving sideways. 10 times.', 'Weight inside the back foot: hit half swings feeling pressure on the inside of that foot. 10 balls.'] } },
    { id: 'tilt', name: 'Body tilt away from target at impact', unit: '°', dp: 0, at: 'impact', w: 4, basis: TOUR, src: 'GEARS, 61 Tour swings', links: ['attackShallow'],
      range: c => isWood(c) ? [14, 21] : [11, 17], near: 5,
      low: { fix: 'Keep your chest behind the hips', why: 'Your upper body moves over or past the hips, which makes the strike steep and weak.', drills: ['Hips first: start the downswing with the hips while your chest stays back. 10 slow swings.', 'Head behind the ball: feel your head stay behind the ball until it has gone. 10 balls.', 'Right hand low: at address, touch your right knee with your right hand to feel the tilt, then grip. 10 times.'] },
      high: { fix: 'Don’t hang back at impact', why: 'Your upper body leans well away from the target, so irons are hit on the way up.', drills: ['Front-foot halves: 60% of your weight forward from start to finish. 10 balls.', 'Finish on the front foot: hold it for three seconds with the back toe light. 10 balls.', 'Towel behind the ball: lay it 10 cm back and miss it. 10 balls.'] } },
    { id: 'headSide', name: 'Head side to side', unit: ' cm', dp: 0, sign: true, at: 'impact', w: 4, basis: GUIDE, src: 'Largest movement from address to impact; plus is towards the target; ranges set by this app', links: ['spread'],
      range: () => [-10, 3], near: 4,
      low: { fix: 'Keep your head steadier', why: 'Your head moves a long way from the target, so the low point of the swing moves with it.', drills: ['Shadow drill: stand with the sun or a light behind you and keep your head shadow on one spot. 10 swings.', 'Phone mirror: use the front camera and keep your head inside one area. 10 slow swings.', 'Feet together: swing at 70% with your feet touching. 10 balls.'] },
      high: { fix: 'Stay behind the ball', why: 'Your head moves past where it started before impact, which makes the strike steep and pushes power away.', drills: ['Head on a spot: look at the back of the ball until it has gone. 10 balls.', 'Hips first: start down with the hips while your chest stays back. 10 slow swings.', 'Feet together: swing at 70% with your feet touching. 10 balls.'] } },
    HEAD_UP,
    { id: 'arm', name: 'Left arm bend at the top', unit: '°', dp: 0, at: 'top', w: 2, basis: GUIDE, src: 'Ranges set by this app', links: [],
      range: () => [0, 25], near: 15,
      high: { fix: 'Turn more, lift less', why: 'Your left arm folds at the top, so the club travels a different distance each time.', drills: ['Shorter backswing: stop when your left arm is level with your shoulders. 10 balls.', 'Left arm only: slow half swings with a short club. 10 swings.', 'Chest to the back leg: keep turning your chest instead of lifting the arms. 10 slow swings.'] } },
    TEMPO],
};
export const checkText = c => { const r = c.goal.map(v => c.sign && v > 0 ? `+${v.toFixed(c.dp)}` : v.toFixed(c.dp)); return `${r[0]} to ${r[1]}${c.unit === ' to 1' ? '' : c.unit}`; };
export const valueText = c => c.value == null ? 'Not seen' : `${c.sign && +c.value.toFixed(c.dp) > 0 ? '+' : ''}${(+c.value.toFixed(c.dp) || 0).toFixed(c.dp)}${c.unit}`;

/* ---------- measure ---------- */
/** Body at a moment: the middle value of the nearest tracked frames, so one bad frame does not decide a number. */
function at(bs, t) {
  if (t == null) return null;
  const near = bs.map(b => [Math.abs(b.t - t), b]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]);
  if (!near.length) return null;
  const p = {}; for (const k in near[0].p) p[k] = [0, 1, 2].map(i => median(near.map(b => b.p[k][i])));
  return { p, hand: wrist(p), hip: mid(p.hipL, p.hipR), sh: mid(p.shL, p.shR), head: mid(p.earL, p.earR) };
}

/** All results for one swing video. height is in cm. */
export function analyseSwing(rec, height, issues = []) {
  const { frames, aspect } = rec.pose, m = rec.marks, bs = frames.map(f => body(f, aspect));
  const A = at(bs, m.address), top = at(bs, m.top), I = at(bs, m.impact), dtl = rec.angle === 'Down the line', v = {}, notes = []; let now = () => ({});       // now gives every measurement at one moment
  const deg = Math.PI / 180, down = m.impact - m.top;
  if (A) {
    const p = A.p, leg = (dist(p.hipL, p.knL) + dist(p.knL, p.anL) + dist(p.hipR, p.knR) + dist(p.knR, p.anR)) / 2, tor = dist(A.hip, A.sh);
    // Ankle to hip to shoulder is about 78% of a person's height (Winter, body segment lengths). From the front, the bent torso looks shorter.
    const cm = height ? height * (dtl ? 0.78 : 0.73) / (leg + tor) : null;
    const swing = bs.filter(b => b.t >= m.address && b.t <= m.impact), most = k => cm ? swing.map(b => now(b)[k]).reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0) : null;
    const wide = Math.abs(p.shL[0] - p.shR[0]) / tor;
    if (dtl ? wide > 0.75 : wide < 0.4) notes.push(`This looks filmed from the other angle. Check that “${ANGLES[rec.angle].name}” is right.`);
    if (dtl) {
      const face = Math.sign(p.toL[0] + p.toR[0] - p.heL[0] - p.heR[0]) || 1, lean = b => Math.atan2((b.sh[0] - b.hip[0]) * face, b.hip[1] - b.sh[1]) / deg, knee = b => bent(b.p.hipR, b.p.knR, b.p.anR);
      now = b => ({ bend: lean(b), posture: lean(b) - lean(A), knee: knee(A) - knee(b), ...(cm && { headUp: (A.head[1] - b.head[1]) * cm, hips: (b.hip[0] - A.hip[0]) * face * cm, headIn: (b.head[0] - A.head[0]) * face * cm }) });
      v.bend = now(A).bend;
      if (I) { v.posture = now(I).posture; v.hips = now(I).hips; v.headIn = most('headIn'); }
      if (top) v.knee = now(top).knee;
    } else {
      const target = Math.sign(p.anL[0] - p.anR[0]) || 1, x = (b, k) => (b[k][0] - A[k][0]) * target * cm;
      now = b => ({ tilt: Math.atan2((b.hip[0] - b.sh[0]) * target, b.hip[1] - b.sh[1]) / deg, arm: bent(b.p.shL, b.p.elL, b.p.wrL), ...(cm && { headUp: (A.head[1] - b.head[1]) * cm, shift: x(b, 'hip'), sway: Math.max(0, -x(b, 'hip')), headSide: x(b, 'head') }) });
      if (I) { v.shift = now(I).shift; v.headSide = most('headSide'); v.tilt = now(I).tilt; }
      if (cm && top) v.sway = Math.max(0, ...bs.filter(b => b.t >= m.address && b.t <= m.top).map(b => now(b).sway));
    }
    if (I) v.headUp = most('headUp');
    if (m.address < m.top && down > 0) v.tempo = (m.top - m.address) / down;
  } else notes.push('Address was not found. Pause the video just before the club moves and set Address below.');
  if (!dtl && top) v.arm = bent(top.p.shL, top.p.elL, top.p.wrL);
  if (!height) notes.push('Add your height to measure movement in centimetres.');
  if (down > 0 && down * rec.fps < 12) notes.push('The downswing has few frames, so impact and tempo are approximate. Film in Slo-mo for better results.');
  const linked = issues.slice(0, 2).map(i => i.fix);
  const checks = CHECKS[rec.angle].map(c => {
    const goal = c.range(rec.club), value = Number.isFinite(v[c.id]) ? v[c.id] : null, shown = value == null ? null : +value.toFixed(c.dp);
    const off = value == null ? 0 : shown < +goal[0].toFixed(c.dp) ? shown - goal[0] : shown > +goal[1].toFixed(c.dp) ? shown - goal[1] : 0;
    const level = value == null ? null : !off ? 'good' : Math.abs(off) <= c.near ? 'close' : 'work';
    const link = c.links.find(l => linked.includes(l)), advice = off ? (off < 0 ? c.low : c.high) : null;
    return { ...c, goal, value, level, advice, link, rank: off && advice ? c.w * (level === 'work' ? 2 : 1) + (link ? 2 : 0) : 0 };
  });
  const seen = checks.filter(c => c.level), good = seen.filter(c => c.level === 'good').sort((a, b) => b.w - a.w);
  return { checks, notes, strengths: good.slice(0, 2), fix: checks.filter(c => c.rank).sort((a, b) => b.rank - a.rank)[0] || null, good: good.length, seen: seen.length, live: t => now(at(bs, t)) };
}

/* ---------- drawing ---------- */
const BONES = [['shL', 'elL'], ['elL', 'wrL'], ['shR', 'elR'], ['elR', 'wrR'], ['shL', 'shR'], ['hipL', 'hipR'], ['hipL', 'knL'], ['knL', 'anL'], ['hipR', 'knR'], ['knR', 'anR'], ['heL', 'toL'], ['heR', 'toR']];
export const LEVEL = { good: { mark: '✓', word: 'Good', dark: '#5fd38d' }, close: { mark: '!', word: 'Close', dark: '#ffc94d' }, work: { mark: '✕', word: 'Work on', dark: '#ff8a7a' } };

function poseAt(frames, t) {
  let i = frames.findIndex(f => f.t >= t); if (i < 0) i = frames.length - 1;
  const b = frames[i], a = frames[Math.max(0, i - 1)], gap = b.t - a.t, u = gap ? Math.min(1, Math.max(0, (t - a.t) / gap)) : 0, p = {};
  for (const k in b.p) p[k] = [0, 1, 2].map(j => a.p[k][j] + (b.p[k][j] - a.p[k][j]) * u);
  return p;
}
/** Club head positions from address to just after impact, with gaps filled in relation to the hands. Points in a long gap get est: true and are drawn as a dashed line. */
function clubTrack(rec) {
  const { frames, aspect, club } = rec.pose, m = rec.marks, fixed = rec.clubFix || []; if (!club?.length && !fixed.length) return [];
  const hold = (m.impact - m.top) * 0.08, end = m.impact + (m.impact - m.top) * 0.12, from = m.address ?? -Infinity;
  const target = m.address != null ? Math.sign(poseAt(frames, m.address).anL[0] - poseAt(frames, m.address).anR[0]) || 1 : 1, behind = rec.angle === 'Down the line';
  const seen = [...(club || []).filter(c => c.x != null && !fixed.some(q => Math.abs(q.t - c.t) < hold)), ...fixed].filter(c => c.t >= from - 1e-3 && c.t <= end).sort((a, b) => a.t - b.t);
  const arm = c => { const h = wrist(poseAt(frames, c.t)), dx = (c.x - h[0]) * aspect, dy = c.y - h[1]; return { ...c, a: Math.atan2(dy, dx), r: Math.hypot(dx, dy) }; };
  const pts = seen.map(arm), out = [], gap = (m.impact - m.top) * 0.06;
  pts.forEach((c, i) => {
    const b = pts[i - 1];
    if (b && c.t - b.t > gap) {
      let turn = c.a - b.a; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      if (!behind && Math.abs(turn) > 1.6) { const way = target * (c.t <= m.top ? 1 : -1); if (turn * way < 0) turn += way * 2 * Math.PI; }       // from the front the club goes round in a known direction
      const est = c.t - b.t > (m.impact - m.top) * (c.t > m.top ? 0.2 : 0.35) || b.est || c.est, n = Math.min(24, Math.ceil((c.t - b.t) / gap));
      for (let k = 1; k < n; k++) {
        const u = k / n, t = b.t + (c.t - b.t) * u, h = wrist(poseAt(frames, t)), a = b.a + turn * u, r = b.r + (c.r - b.r) * u;
        // From behind, the club swings past the camera and looks short in between, so it goes straight across. From the front it goes round.
        const [dx, dy] = behind ? [Math.cos(b.a) * b.r * (1 - u) + Math.cos(c.a) * c.r * u, Math.sin(b.a) * b.r * (1 - u) + Math.sin(c.a) * c.r * u] : [Math.cos(a) * r, Math.sin(a) * r];
        out.push({ t, x: h[0] + dx / aspect, y: h[1] + dy, est });
      }
    }
    out.push(c);
  });
  return out.map((c, i, a) => c.fixed || !i || i === a.length - 1 ? c : { ...c, x: (a[i - 1].x + 2 * c.x + a[i + 1].x) / 4, y: (a[i - 1].y + 2 * c.y + a[i + 1].y) / 4 });
}
/** Share of the swing in which the club head was really seen. */
export const clubSeen = rec => { const c = (rec.pose?.club || []).filter(q => q.t >= (rec.marks.address ?? rec.marks.top) && q.t <= rec.marks.impact); return c.length ? c.filter(q => q.x != null && !q.est).length / c.length : 0; };
function drawClub(g, rec, t, P, lw) {
  const all = clubTrack(rec), pts = all.filter((c, i) => !i || c.t <= t + 1e-3), next = all[pts.length], last = pts.at(-1); if (all.length < 2) return;
  if (next && t > last.t) { const u = (t - last.t) / (next.t - last.t); pts.push({ t, x: last.x + (next.x - last.x) * u, y: last.y + (next.y - last.y) * u, est: next.est }); }       // keep up with the club between two measured points
  const m = rec.marks;
  for (const [from, to, colour] of [[-Infinity, m.top, '#4db8ff'], [m.top, Infinity, '#ff7a1f']]) {
    const span = pts.filter(c => c.t >= from && c.t <= to), parts = [];
    for (let i = 1; i < span.length; i++) { const est = !!(span[i].est || span[i - 1].est); if (parts.at(-1)?.est !== est) parts.push({ est, pts: [span[i - 1]] }); parts.at(-1).pts.push(span[i]); }
    for (const { est, pts: part } of parts) for (const [c, k] of est ? [[colour, 1.2]] : [['#0008', 3], [colour, 1.7]]) {
      g.setLineDash(est ? [lw * 2.5, lw * 2.5] : []); g.strokeStyle = c; g.lineWidth = lw * k; g.beginPath(); g.moveTo(...P([part[0].x, part[0].y]));
      for (let i = 1; i < part.length - 1; i++) g.quadraticCurveTo(...P([part[i].x, part[i].y]), ...P([(part[i].x + part[i + 1].x) / 2, (part[i].y + part[i + 1].y) / 2]));
      g.lineTo(...P([part.at(-1).x, part.at(-1).y])); g.stroke();
    }
    g.setLineDash([]);
  }
  if (t <= all.at(-1).t) { const c = pts.at(-1); g.fillStyle = c.t <= m.top ? '#4db8ff' : '#ff7a1f'; g.strokeStyle = '#fff'; g.lineWidth = lw; g.beginPath(); g.arc(...P([c.x, c.y]), lw * 2.6, 0, 7); g.fill(); g.stroke(); }
}
/** Head circles: white where the head was at address, for the whole video, and blue where it was at impact, from impact on. */
function drawHead(g, rec, t, P, lw, h) {
  const { frames, aspect } = rec.pose, m = rec.marks; if (!frames.length || m.address == null) return;
  const a = poseAt(frames, m.address), T = dist(...[mid(a.hipL, a.hipR), mid(a.shL, a.shR)].map(q => [q[0] * aspect, q[1]])), r = T * 0.32 * h;
  const ring = (at, colour) => { const p = poseAt(frames, at); for (const [c, k] of [['#0009', 2.4], [colour, 1.4]]) { g.strokeStyle = c; g.lineWidth = lw * k; g.beginPath(); g.arc(...P(mid(p.earL, p.earR)), r, 0, 7); g.stroke(); } };
  ring(m.address, '#ffffff'); if (m.impact != null && t >= m.impact - 1e-3) ring(m.impact, '#2f9bff');
}
/** Lines on the body, a dot on each joint, the path of the club head so far, and head movement. (x, y, w, h) is where the video sits on the canvas. */
export function drawBody(g, rec, t, x, y, w, h, path = true) {
  const { frames } = rec.pose, P = q => [x + q[0] * w, y + q[1] * h], lw = Math.max(2, h * 0.0045);
  if (path) { g.save(); drawHead(g, rec, t, P, lw, h); g.restore(); }
  if (!frames.length || t < frames[0].t - 0.1 || t > frames.at(-1).t + 0.1) return;      // only the swing itself is tracked
  const p = poseAt(frames, t);
  const line = pts => { for (const [c, k] of [['#0009', 2], ['#ffffff', 1]]) { g.strokeStyle = c; g.lineWidth = lw * k; g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(...P(q)) : g.moveTo(...P(q))); g.stroke(); } };
  g.save(); g.lineCap = g.lineJoin = 'round';
  if (path) drawClub(g, rec, t, P, lw);
  const seen = k => p[k][2] > 0.25;       // a hidden arm is a guess, so it is not drawn
  for (const [a, b] of BONES) if (seen(a) && seen(b)) line([p[a], p[b]]);
  line([mid(p.hipL, p.hipR), mid(p.shL, p.shR), mid(p.earL, p.earR)]);
  for (const k in p) if (seen(k) && !/nose|ear|he|to/.test(k)) { g.fillStyle = '#ffe14a'; g.strokeStyle = '#0009'; g.lineWidth = lw * 0.6; g.beginPath(); g.arc(...P(p[k]), lw * 1.5, 0, 7); g.fill(); g.stroke(); }
  g.restore();
}

const font = (s, b) => `${b || 400} ${Math.round(s)}px -apple-system,system-ui,"Helvetica Neue",Arial,sans-serif`;
export const SHORT = { bend: 'Forward bend', posture: 'Bend change', hips: 'Hips to ball', knee: 'Back knee', headUp: 'Head up/down', headIn: 'Head in/out', tempo: 'Tempo', shift: 'Hip shift', sway: 'Hip sway', tilt: 'Body tilt', headSide: 'Head side', arm: 'Left arm' };
/** The panel under the video: a line with the key positions, and a tile per check. A tile follows the swing live, then holds its result in green, yellow or red. */
export const PANEL = 0.52;      // height as a share of its width
export function drawPanel(g, rec, res, t, x, y, w) {
  const h = w * PANEL, m = rec.marks, pad = w * 0.03, gap = w * 0.016, now = t === Infinity ? {} : res.live(t), box = (a, b, c, d, r, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(a, b, c, d, r); g.fill(); };
  g.save(); g.setLineDash([]); g.fillStyle = '#0b100e'; g.fillRect(x, y, w, h); g.textBaseline = 'middle';
  // Timeline, from address to finish.
  const marks = PHASES.filter(([k]) => m[k] != null), a = m[marks[0]?.[0]] ?? 0, b = m[marks.at(-1)?.[0]] ?? 1, L = x + pad * 1.6, R = x + w - pad * 1.6, X = s => L + (R - L) * Math.min(1, Math.max(0, (s - a) / (b - a || 1))), ty = y + h * 0.13;
  box(L, ty - w * 0.004, R - L, w * 0.008, w * 0.004, '#33413a'); box(L, ty - w * 0.004, Math.max(w * 0.008, X(t) - L), w * 0.008, w * 0.004, '#ff7a1f');
  const names = marks.map(([k, name]) => { const on = t >= m[k] - 1e-3; g.font = font(w * 0.028, on ? 700 : 500); return { name, on, cx: X(m[k]), half: g.measureText(name).width / 2 }; }), space = w * 0.015;
  let edge = x + pad; for (const q of names) { q.tx = Math.max(edge + q.half, q.cx); edge = q.tx + q.half + space; }                    // keep the names apart,
  edge = x + w - pad; for (const q of names.reverse()) { q.tx = Math.min(edge - q.half, q.tx); edge = q.tx - q.half - space; }          // and inside the panel
  for (const { name, on, cx, tx } of names) {
    g.fillStyle = on ? '#ff7a1f' : '#5b6b63'; g.beginPath(); g.arc(cx, ty, w * 0.011, 0, 7); g.fill();
    g.font = font(w * 0.028, on ? 700 : 500); g.fillStyle = on ? '#fff' : '#9fb0a7'; g.textAlign = 'center'; g.fillText(name, tx, ty - h * 0.075);
  }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(X(t), ty, w * 0.016, 0, 7); g.fill();
  // Tiles, four in a row. The last one is the score.
  const tiles = [...res.checks, null], cols = 4, tw = (w - pad * 2 - gap * (cols - 1)) / cols, top = y + h * 0.215, th = (h - h * 0.215 - pad - gap) / 2, s = tw * 0.122;
  tiles.forEach((c, i) => {
    const tx = x + pad + (i % cols) * (tw + gap), yy = top + Math.floor(i / cols) * (th + gap), held = c ? m[c.at] != null && t >= m[c.at] - 1e-3 : t >= (m.finish ?? m.impact) - 1e-3;
    const colour = c && held && c.level ? LEVEL[c.level].dark : '#ffffff', value = c ? (held ? c.value : now[c.id]) ?? null : null;
    box(tx, yy, tw, th, tw * 0.07, '#18211d'); if (c && held && c.level) { g.strokeStyle = colour; g.lineWidth = Math.max(1, w * 0.0025); g.beginPath(); g.roundRect(tx, yy, tw, th, tw * 0.07); g.stroke(); }
    const text = (str, px, py, size, weight, fill, align = 'left') => { g.font = font(size, weight); g.fillStyle = fill; g.textAlign = align; g.fillText(str, px, py); };
    text(c ? SHORT[c.id] : 'Checks good', tx + tw / 2, yy + th * 0.17, s, 600, '#d5e0da', 'center');
    text(c ? (value == null ? '–' : valueText({ ...c, value }).replace(' to 1', ':1')) : held ? `${res.good} of ${res.seen}` : '–', tx + tw / 2, yy + th * 0.48, s * 1.9, 750, value == null && c ? '#7f8f87' : colour, 'center');
    if (c) text(held && c.level ? `${LEVEL[c.level].mark} ${LEVEL[c.level].word}` : value == null ? '' : 'Live', tx + tw / 2, yy + th * 0.72, s * 0.95, 700, held && c.level ? colour : '#9fb0a7', 'center');
    if (!c) text(`Golf Kit ${rec.pose.app ?? 'old'}`, tx + tw / 2, yy + th * 0.89, s * 0.95, 500, '#7f8f87', 'center');       // which version did this analysis
    if (c) text(checkText(c), tx + tw / 2, yy + th * 0.89, s * 0.95, 500, '#b9c8c0', 'center');
  });
  g.restore();
}

function wrap(g, text, x, y, w, lh) {
  let line = ''; for (const word of text.split(' ')) { const n = line ? `${line} ${word}` : word; if (g.measureText(n).width > w && line) { g.fillText(line, x, y); y += lh; line = word; } else line = n; }
  g.fillText(line, x, y); return y + lh;
}
/** One-page report as a picture. stills are loaded images for address, top and impact. */
export function drawReport(rec, res, stills, date) {
  const W = 1080, pad = 60, c = document.createElement('canvas'), g = c.getContext('2d');
  const paint = H => {
    c.width = W; c.height = H; g.fillStyle = '#101815'; g.fillRect(0, 0, W, H); g.textBaseline = 'top'; g.textAlign = 'left';
    let y = 56; const inner = W - pad * 2;
    g.fillStyle = '#fff'; g.font = font(64, 750); g.fillText('Swing report', pad, y);
    g.textAlign = 'right'; g.font = font(64, 750); g.fillStyle = '#ff7a1f'; g.fillText(`${res.good} of ${res.seen} good`, W - pad, y); g.textAlign = 'left'; y += 80;
    g.fillStyle = '#b6c4bc'; g.font = font(32); g.fillText(`${date}, ${rec.club}, ${ANGLES[rec.angle].name.toLowerCase()}`, pad, y); y += 66;
    const sw = (inner - 32) / 3, sh = sw * 4 / 3;
    stills.forEach(([name, img], i) => { const x = pad + i * (sw + 16); if (img) g.drawImage(img, x, y, sw, sh); else { g.fillStyle = '#1d2924'; g.fillRect(x, y, sw, sh); } g.fillStyle = '#b6c4bc'; g.font = font(28); g.fillText(name, x, y + sh + 10); }); y += sh + 72;
    drawPanel(g, rec, res, Infinity, pad - inner * 0.03, y - 10, inner * 1.06); g.textBaseline = 'top'; g.textAlign = 'left'; y += inner * 1.06 * PANEL;
    y += 24;
    const title = t => { g.fillStyle = '#ff7a1f'; g.font = font(30, 700); g.fillText(t, pad, y); y += 44; };
    if (res.strengths.length) { title(res.strengths.length > 1 ? 'Strong points' : 'Strong point'); g.fillStyle = '#fff'; g.font = font(32); for (const k of res.strengths) y = wrap(g, `${k.name}: ${valueText(k)}`, pad, y, inner, 42); y += 24; }
    if (res.fix) { const f = res.fix.advice; title('Fix this first'); g.fillStyle = '#fff'; g.font = font(42, 700); y = wrap(g, f.fix, pad, y, inner, 52); g.font = font(30); y = wrap(g, f.why, pad, y + 4, inner, 40) + 24; title('Drills'); g.fillStyle = '#fff'; g.font = font(30); f.drills.forEach((d, i) => { g.fillText(`${i + 1}.`, pad, y); y = wrap(g, d, pad + 44, y, inner - 44, 40) + 8; }); }
    else { title('Next step'); g.fillStyle = '#fff'; g.font = font(32); y = wrap(g, res.seen ? 'Every measured check is in range. Keep the drill from your session plan.' : 'Nothing could be measured. Film again with your whole body in view.', pad, y, inner, 42); }
    y += 20; g.fillStyle = '#8fa097'; g.font = font(24); return wrap(g, 'Measured from one phone camera, so treat numbers as estimates. Good-player ranges mix published Tour data and coaching guides; Golf Kit shows which.', pad, y, inner, 32) + 40;
  };
  paint(Math.ceil(paint(100))); return c;
}
