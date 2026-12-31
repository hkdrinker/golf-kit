// The live screen for putts and full shots: sets up the camera, follows each putt, shows the numbers and calls them out. Pictures are read in memory and dropped. No video is recorded.
import { ShotWatch } from './launch.js';
import { TYPICAL } from './tracer.js';
import { PuttWatch, floor, findBall, downOf, downFrom } from './putt.js';
import { say, hush, talking } from './voice.js';

const FT = 0.3048, side = v => v > 0 ? 'right' : 'left';
/** What can be shown and called out: name, text on the screen, spoken text. p = a putt, u = { long: 'm' | 'ft', speed: 'm/s' | 'mph' }. */
const small = (v, u) => u.long === 'ft' ? [Math.round(Math.abs(v) / 0.0254), 'in', 'inch'] : [Math.round(Math.abs(v) * 100), 'cm', 'centimetre'], many = (n, w) => `${n} ${w}${n === 1 ? '' : w === 'inch' ? 'es' : 's'}`;
const long = (v, u) => u.long === 'ft' ? [(v / FT).toFixed(1), 'ft', 'feet'] : [v.toFixed(2).replace(/0$/, ''), 'm', 'metres'];
export const PUTT = {
  roll: { name: 'Roll distance', show: (p, u) => p.roll == null ? null : `${p.seen ? '' : 'about '}${long(p.roll, u).slice(0, 2).join(' ')}`, say: (p, u) => p.roll == null ? 'Roll not measured' : `Rolled ${p.seen ? '' : 'about '}${(+long(p.roll, u)[0]).toFixed(1)} ${long(p.roll, u)[2]}`, brief: (p, u) => p.roll == null ? 'No roll' : (+long(p.roll, u)[0]).toFixed(1) },
  speed: { name: 'Ball speed', show: (p, u) => `${(u.speed === 'mph' ? p.speed * 2.237 : p.speed).toFixed(1)} ${u.speed}`, say: (p, u) => `Speed ${(u.speed === 'mph' ? p.speed * 2.237 : p.speed).toFixed(1)}`, brief: (p, u) => (u.speed === 'mph' ? p.speed * 2.237 : p.speed).toFixed(1) },
  line: { name: 'Start line', show: p => Math.abs(p.line) < 0.25 ? 'Straight' : `${Math.abs(p.line).toFixed(1)}° ${side(p.line)}`, say: p => Math.abs(p.line) < 0.25 ? 'Started straight' : `Started ${Math.abs(p.line).toFixed(1)} degrees ${side(p.line)}`, brief: p => Math.abs(p.line) < 0.25 ? 'Straight' : `${Math.abs(p.line).toFixed(1)} ${side(p.line)}` },
  past: { name: 'Past or short of the target', show: (p, u) => p.past == null ? null : `${small(p.past, u).slice(0, 2).join(' ')} ${p.past >= 0 ? 'past' : 'short'}`, say: (p, u) => p.past == null ? 'Distance not measured' : `${many(small(p.past, u)[0], small(p.past, u)[2])} ${p.past >= 0 ? 'past' : 'short'}`, brief: (p, u) => p.past == null ? '' : `${small(p.past, u)[0]} ${p.past >= 0 ? 'past' : 'short'}` },
  miss: { name: 'Left or right at the target', show: (p, u) => p.miss == null ? null : Math.abs(p.miss) < 0.01 ? 'On line' : `${small(p.miss, u).slice(0, 2).join(' ')} ${side(p.miss)}`, say: (p, u) => p.miss == null ? 'Did not reach the target' : Math.abs(p.miss) < 0.01 ? 'On line at the target' : `${many(small(p.miss, u)[0], small(p.miss, u)[2])} ${side(p.miss)} at the target`, brief: (p, u) => p.miss == null ? '' : `${small(p.miss, u)[0]} ${side(p.miss)}` }
};
const deg = (v, dp = 1) => Math.abs(v) < 0.25 ? 'straight' : `${Math.abs(v).toFixed(dp)}° ${side(v)}`, turn = (name, key) => ({ name, show: p => p[key] == null ? null : deg(p[key]).replace('straight', '0°'), say: p => p[key] == null ? `${name} not measured` : `${name} ${Math.abs(p[key]) < 0.25 ? 'straight' : `${Math.abs(p[key]).toFixed(1)} ${side(p[key])}`}`, brief: p => p[key] == null ? '' : Math.abs(p[key]) < 0.25 ? 'straight' : `${Math.abs(p[key]).toFixed(1)} ${side(p[key])}` });
const plain = (name, key, unit, spoken) => ({ name, show: (p, u) => p[key] == null ? null : `${unit(p[key], u)[0]}${unit(p[key], u)[1]}`, say: (p, u) => p[key] == null ? `${name} not measured` : `${name} ${unit(p[key], u)[0]}${spoken || ''}`, brief: (p, u) => p[key] == null ? '' : String(unit(p[key], u)[0]) });
const far = (v, u) => [Math.round(u.long === 'yd' ? v / 0.9144 : v), ` ${u.long}`], quick = (v, u) => u.speed === 'mph' ? [Math.round(v * 2.237), ' mph'] : [v.toFixed(1), ' m/s'];
const lowest = (p, u) => small(p.low, { long: u.long === 'yd' ? 'ft' : 'm' });
/** The same for a full shot. */
export const LAUNCH = { carry: plain('Carry', 'carry', far), speed: plain('Ball speed', 'speed', quick), launch: plain('Launch angle', 'launch', v => [v.toFixed(1), '°']), height: plain('Height', 'height', far), dir: turn('Start direction', 'dir'), path: turn('Club path', 'path'), face: turn('Face angle', 'face'),
  attack: { name: 'Attack angle', show: p => p.attack == null ? null : `${Math.abs(p.attack).toFixed(1)}° ${p.attack < 0 ? 'down' : 'up'}`, say: p => p.attack == null ? 'Attack angle not measured' : `Attack ${Math.abs(p.attack).toFixed(1)} ${p.attack < 0 ? 'down' : 'up'}`, brief: p => p.attack == null ? '' : `${Math.abs(p.attack).toFixed(1)} ${p.attack < 0 ? 'down' : 'up'}` },
  low: { name: 'Low point', show: (p, u) => p.low == null ? null : `${lowest(p, u).slice(0, 2).join(' ')} ${p.low >= 0 ? 'after' : 'before'}`, say: (p, u) => p.low == null ? 'Low point not measured' : `Low point ${many(lowest(p, u)[0], lowest(p, u)[2])} ${p.low >= 0 ? 'after' : 'before'} the ball`, brief: (p, u) => p.low == null ? '' : `${lowest(p, u)[0]} ${p.low >= 0 ? 'after' : 'before'}` } };
/** What can't be seen from where the phone stands. */
export const HIDDEN = { side: ['dir', 'path', 'face'], behind: ['attack', 'low'] };
export const callText = (p, set, items = PUTT) => set.calls.map(k => items[k]?.[set.brief ? 'brief' : 'say'](p, set)).filter(Boolean).join('. ');


/** What differs between the two uses of the screen. */
const PUTTING = {
  name: 'Putting', items: PUTT, cut: 768, small: 2.2, min: 0.3, max: 15, again: 'Tap your target', mark: 'The hole, a coin or any mark on the floor.', first: 'Ball and target must both be in the picture. Keep the phone still on a stand, at least 50 cm high.', low: 0.4, lowText: 'This is low: numbers are better from 50 cm or higher.',
  unit: set => [`Distance from ball to target (${set.long})`, set.long === 'ft' ? FT : 1, set.long === 'ft' ? 1 : 2, 'Type a distance between 0.3 and 15 metres.'], go: ['Ready. Putt now', 'Take your time. Practice swings are fine.'], roll: ['Rolling…', 'Following the ball.'], event: 'putt'
};
const SHOT = {
  name: 'Launch', items: LAUNCH, clubs: Object.keys(TYPICAL), cut: 1280, small: 4, min: 0.5, max: 1.5, again: 'Tap the end of the club', mark: 'Lay a club on the ground from the ball towards your target. Tap the end furthest from the ball. Take the club away after you tap Start.', low: 0.25, lowText: 'This is low. Higher is better.',
  first: 'Move the phone until the ball is inside the blue box, then tap the ball. Lay a club on the ground from the ball towards your target.', unit: () => ['Length of that club (cm)', 0.01, 0, 'Type a club length between 50 and 150 cm.'], go: ['Ready. Hit when you like', 'Practice swings are fine.'], roll: ['Measuring…', 'One moment.'], event: 'shot', ring: 30
};

/** Opens the live screen. set: the golfer's choices. save(putt), drop() (take the last putt away), keep() (the choices changed). Resolves when it is closed. */
export const shotLive = (set, hooks) => puttLive(set, hooks, SHOT);
export async function puttLive(set, { save, drop, keep }, kit = PUTTING) {
  if (set.voice) say(kit.name); else hush();
  // iPhone only asks about the camera and the tilt sensor straight after a tap.
  let down = null, tilt = null; const DO = window.DeviceOrientationEvent, allowed = DO?.requestPermission ? DO.requestPermission().catch(() => 'denied') : null;
  const el = document.createElement('div'); el.className = 'guide live'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', `Live ${kit.name.toLowerCase()}`);
  el.innerHTML = `<div class="gt"><button data-l="back">Back</button><div class="gp"><i></i><i></i><i></i><i></i></div><button data-l="close">Close</button></div><h2></h2><p></p>
    <div class="gv"><video muted playsinline></video><canvas></canvas></div>
    <label class="ask" hidden><span></span><input inputmode="decimal"></label>${kit.ring ? `<label class="ask club" hidden><span>Club</span><select>${kit.clubs.map(c => `<option${c === set.club ? ' selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}<div class="nums${kit.ring ? ' three' : ''}" hidden></div><div class="gb"><button data-l="no"></button><button class="go" data-l="yes"></button></div>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), b = k => $(`[data-l=${k}]`), v = $('video'), cv = $('canvas'), g = cv.getContext('2d'), ask = $('.ask'), field = $('.ask input'); let stream, step = 0, ball = null, target = null, fl = null, watch = null, grey = null, W = 0, H = 0, dead = false, note = '', height = null, count = 0, last = null, state = '', moved = 0, used = null, lost = false, aim = null, held = '', fps = 0, ring = [], finish;
  const done = new Promise(r => { finish = r; });
  const turn = e => { if (e.beta == null || !v.videoWidth) return; tilt = [e.beta, e.gamma]; const d = downOf(e.beta, e.gamma, v.videoWidth > v.videoHeight); down = down && step < 4 ? down.map((x, i) => x * 0.9 + d[i] * 0.1) : step < 4 ? d : down; if (step === 4 && used) { const c = d.reduce((a, x, i) => a + x * used[i], 0) / Math.hypot(...used); moved = c < Math.cos(1.5 * Math.PI / 180) ? moved + 1 : 0; if (moved > 30) { watch = null; moved = 0; note = 'The phone moved. '; if (set.voice) say('The phone moved. Please set it up again.'); go(1); } } };
  const close = () => { if (dead) return; dead = true; stream?.getTracks().forEach(t => t.stop()); v.srcObject = null; grey = watch = null; ring.forEach(q => { q.canvas.width = q.canvas.height = 0; }); ring = []; hush(); removeEventListener('deviceorientation', turn); removeEventListener('hashchange', close); document.removeEventListener('visibilitychange', hide); el.remove(); finish(); };
  const hide = () => { if (document.hidden) close(); };
  addEventListener('hashchange', close); document.addEventListener('visibilitychange', hide); b('close').onclick = close;

  /** Where the video is on the screen. */
  const box = () => { const r = $('.gv').getBoundingClientRect(), s = Math.min(r.width / (W || 1), r.height / (H || 1)); return { s, x: (r.width - W * s) / 2, y: (r.height - H * s) / 2, w: r.width, h: r.height }; };
  /** Full shots: the best place for the ball, worked out from which way is down in the picture. */
  const spot = () => {
    if (!kit.ring || !W) return null; const n = down ? Math.hypot(down[0], down[1]) : 0, d = n > 0.3 ? [down[0] / n, down[1] / n] : [0, 1], r = [d[1], -d[0]], wide = Math.abs(r[0]) * W + Math.abs(r[1]) * H, tall = Math.abs(d[0]) * W + Math.abs(d[1]) * H;
    const [fx, fy] = set.beside ? [0.36, 0.67] : [0.5, 0.83], a = (set.beside ? 0.07 : 0.15) * wide, b = (set.beside ? 0.1 : 0.06) * tall, at = (i, j) => ({ x: W / 2 + r[0] * ((fx - 0.5) * wide + i * a) + d[0] * ((fy - 0.5) * tall + j * b), y: H / 2 + r[1] * ((fx - 0.5) * wide + i * a) + d[1] * ((fy - 0.5) * tall + j * b) });
    return { box: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], in: p => { const x = p.x - at(0, 0).x, y = p.y - at(0, 0).y; return Math.abs(x * r[0] + y * r[1]) <= a && Math.abs(x * d[0] + y * d[1]) <= b; }, turned: set.beside ? wide > tall : wide < tall };
  };
  const paint = () => {
    const c = box(), d = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(c.w * d) || cv.height !== Math.round(c.h * d)) { cv.width = Math.round(c.w * d); cv.height = Math.round(c.h * d); } g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, c.w, c.h); if (!W) return;
    const P = p => [c.x + p.x * c.s, c.y + p.y * c.s], circle = (p, r, col) => { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(...P(p), Math.max(9, r * c.s + 4), 0, 7); g.stroke(); }; g.shadowColor = '#000'; g.shadowBlur = 4;
    const best = step === 1 && spot(); if (best) { g.strokeStyle = '#3b9dff'; g.lineWidth = 4; g.beginPath(); best.box.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p))); g.closePath(); g.stroke(); }
    if (ball && target) { g.strokeStyle = '#ffffffb0'; g.setLineDash([8, 7]); g.lineWidth = 2; g.beginPath(); g.moveTo(...P(ball)); g.lineTo(...P(target)); g.stroke(); g.setLineDash([]); }
    if (last?.way && fl) { g.strokeStyle = '#ff5a1f'; g.lineWidth = 4; g.beginPath(); last.way.forEach((q, i) => { const p = fl.to(q); if (p) g[i ? 'lineTo' : 'moveTo'](...P(p)); }); g.stroke(); }
    if (aim && ball) { g.strokeStyle = '#5fd38d'; g.lineWidth = 2; g.beginPath(); g.moveTo(...P(ball)); g.lineTo(...P(aim)); g.stroke(); circle(aim, 12, '#5fd38d'); }
    if (last?.dots) for (const q of last.dots) { g.fillStyle = '#ff5a1f'; g.beginPath(); g.arc(...P(q), 3.5, 0, 7); g.fill(); }
    if (ball) circle(ball, ball.r || 12, state === 'ready' && step === 4 ? '#5fd38d' : '#ffe14a'); if (target) { circle(target, 10, '#fff'); }
  };
  const text = () => {
    const way = step === 1 && kit.ring && down && spot(), hold = !way || way.turned ? '' : set.beside ? 'Turn the phone on its side. ' : 'Hold the phone upright. '; held = hold;
    const r = { 1: ['Tap the ball', `${hold}${note}${kit.first}`, 'Next', ''], 2: [kit.again, `${note}${kit.mark}`, 'Next', 'Ball again'], 3: [down || height ? 'Is this about right?' : 'How high is the phone?', note, 'Yes, start', 'Set up again'], 4: [{ place: lost ? 'Not measured. Try again' : 'Put a ball down', ready: kit.go[0], rolling: kit.roll[0] }[state] || 'Put a ball down', { place: `${last?.dim ? 'It is dark for the camera, so speed is less exact. ' : ''}Put it inside the ring and step away for a moment.`, ready: kit.go[1], rolling: kit.roll[1] }[state] || '', 'Finish', 'Delete last'] }[step] || ['Starting the camera…', 'Tap Allow when iPhone asks.', 'Next', ''];
    $('h2').textContent = r[0]; $('p').textContent = r[1]; b('yes').textContent = r[2]; b('no').textContent = r[3]; b('no').hidden = !r[3]; b('no').disabled = step === 4 && !last; b('back').disabled = step < 2 || step === 4; b('yes').disabled = !step || step === 1 && !ball || step === 2 && !target;
    [...$('.gp').children].forEach((e, i) => { e.className = i + 1 < step || step === 4 ? 'on' : i + 1 === step ? 'now' : ''; }); if (step === 4 && kit.ring && fps && fps < 50) $('p').textContent = `The camera gives only ${Math.round(fps)} pictures a second. Turn off Low Power Mode and use more light.`; if ($('.club')) $('.club').hidden = step !== 4;
    $('.nums').hidden = step !== 4; ask.hidden = step !== 2 && step !== 3;
  };
  const go = s => {
    step = s; if (s === 1) { ball = target = fl = last = aim = null; } if (s === 2) target = null;
    if (s === 2) { const [label, one, dp] = kit.unit(set); $('.ask span').textContent = label; field.value = +(set.dist / one).toFixed(dp); }
    if (s === 3) { $('.ask span').textContent = 'Phone height above the floor (cm)'; field.value = fl ? Math.round(fl.height * 100) : ''; note = !fl ? 'Measure from the floor to the camera and type it below.' : `The app thinks the phone is ${Math.round(fl.height * 100)} cm above the floor. If that is wrong, type the real height below. ${fl.height < kit.low ? kit.lowText : ''}`; if (kit.ring && fl) { const m = Math.hypot(...fl.start); note = `The app thinks the phone is ${Math.round(fl.height * 100)} cm high and ${m.toFixed(1)} m from the ball. If the height is wrong, type the real one below. ${m < 1.8 ? 'Move the phone further away for better numbers. ' : m > 4 ? 'Move the phone closer for better numbers. ' : ''}`; } if (kit.ring && !set.beside) note += ' Then tap your real target far away, if you can see it.'; }
    if (s === 4) { state = 'place'; count = 0; last = null; nums(); used = tilt && downOf(...tilt, W > H); watch = kit.ring ? shots() : new PuttWatch({ w: W, h: H, floor: fl, ball }, event); if (set.voice) say(set.ready ? 'Put a ball down' : ' '); }
    text(); note = ''; paint();
  };
  const nums = () => { $('.nums').innerHTML = last ? `<div class="tiles">${Object.keys(kit.items).filter(k => kit.items[k].show(last, set)).map(k => `<div class="tile"><b>${kit.items[k].name}</b><strong>${kit.items[k].show(last, set)}</strong></div>`).join('')}</div>` : `<div class="tiles"><div class="tile" style="grid-column:1/-1"><b>Your numbers appear here after each ${kit.event}</b></div></div>`; };
  const event = (s, d) => {
    if (dead) return; if (s === 'shot') { count++; const { way, dim, se, n, curve, ...d2 } = d; last = { ...d2, dots: way, dim }; lost = false; nums(); if (set.voice) say(callText(last, set, LAUNCH) || 'Done'); save({ t: Date.now(), club: set.club, view: set.beside ? 'side' : 'behind', ...d2 }); }
    else if (s === 'putt') { count++; const { speed, roll, seen, line, miss, past, way } = d; last = { speed, roll, seen, line, miss, past, way }; nums(); if (set.voice) say(callText(last, set) || 'Done'); save({ t: Date.now(), speed, roll, seen, line, miss, past, target: set.dist }); }
    else if (s === 'nothing') { if (set.voice) say('Not measured'); lost = true; } else if (s) { state = s; if (s !== 'place') lost = false; if (s === 'ready' && watch) { ball = { ...watch.ball, r: watch.r }; if (set.voice && set.ready && !talking()) say('Ready'); } }
    text(); paint();
  };

  /** Full shots: the last pictures stay on the graphics chip, and only the ones around a strike are read. */
  const shots = () => {
    const make = (w, h, o) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', o); }, small = make(8, 8, { willReadFrequently: true }), whole = make(W, H, { willReadFrequently: true });
    if (ring.length !== kit.ring) ring = Array.from({ length: kit.ring }, () => make(W, H, { alpha: false }));
    const luma = (q, w, h) => { const d = q.getImageData(0, 0, w, h).data, o = new Uint8Array(w * h); for (let i = 0, j = 0; j < o.length; i += 4, j++) o[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; return o; }, cost = [];
    const io = {
      patch(slot, x, y, half) { const a = performance.now(), n = half * 2 + 1; if (small.canvas.width !== n) small.canvas.width = small.canvas.height = n; small.fillRect(0, 0, n, n); small.drawImage(ring[slot].canvas, x - half, y - half, n, n, 0, 0, n, n); const o = luma(small, n, n); cost.push(performance.now() - a); if (cost.length === 12) { const m = cost.sort((p, q) => p - q)[6]; w.every = m > 9 ? 4 : m > 4 ? 2 : 1; cost.length = 0; } return o; },
      full(slot) { whole.drawImage(ring[slot].canvas, 0, 0); return luma(whole, W, H); }
    };
    const w = new ShotWatch({ w: W, h: H, floor: fl, ball, io, size: kit.ring - 2, club: set.club, beside: set.beside, aim: aim ? fl.angle(aim) : 0 }, event); return w;
  };
  if ($('.club')) $('.club select').onchange = e => { set.club = e.target.value; if (watch) watch.club = set.club; keep(); };

  cv.onclick = e => {
    const far = step === 3 && kit.ring && !set.beside; if (step !== 1 && step !== 2 && !far || !grey) return; const r = cv.getBoundingClientRect(), c = box(), p = { x: (e.clientX - r.left - c.x) / c.s, y: (e.clientY - r.top - c.y) / c.s }; if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) return;
    if (far) { if (fl && Math.abs(fl.angle(p)) < 25) aim = p; return paint(); }
    if (step === 1) { let best = null; for (let q = 3; q < W * 0.07; q *= 1.25) { const f = findBall(grey, W, H, p.x, p.y, q, Math.min(6, 26 / c.s / q)); if (f && (!best || f.light > best.light * 1.04)) best = { ...f, r: q }; } if (!best) { note = 'The ball does not stand out there. Try more light or a darker floor, then tap again. '; ball = null; } else { ball = best; const s = spot(); if (s && !s.in(ball)) note = 'The ball is outside the blue box. You can go on, but the numbers are better inside it. '; } }
    else target = p; text(); note = ''; paint();
  };
  b('back').onclick = () => go(step - 1);
  b('no').onclick = () => { if (step === 2 || step === 3) return go(1); if (step === 4 && last) { drop(); last = null; count--; nums(); text(); paint(); } };
  const number = () => { const n = Number(field.value.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  b('yes').onclick = () => {
    if (step === 4) return close(); if (step === 1) return go(2); field.blur();
    if (step === 2) {
      const n = number(), [, one, , bad] = kit.unit(set), m = n && n * one; if (!m || m < kit.min || m > kit.max) { note = `${bad} `; text(); note = ''; return; } set.dist = +m.toFixed(2); keep();
      fl = down && floor({ w: W, h: H, ball, target, dist: set.dist, down }); height = null; if (down && !fl) { note = 'That does not look like the floor. '; return go(1); } return go(3);
    }
    if (step === 3) {
      const cm = number(); if (!cm || cm < 5 || cm > 300) { note = 'Type the height in centimetres. '; text(); note = ''; return; }
      if (!fl || Math.abs(cm / 100 - fl.height) > 0.02) { const o = { w: W, h: H, ball, target, dist: set.dist }, d = downFrom(cm / 100, o); if (!d) { note = 'That height does not fit the picture. Check the height and the distance to the target. '; text(); note = ''; return; } fl = floor({ ...o, down: d }); }
      const r = fl.to({ x: 0, y: 0 }).r; if (r < kit.small) { note = 'The ball is too small in the picture. Move the phone closer. '; return go(1); } ball.r = r; go(4);
    }
  };

  text();
  try {
    if (await allowed !== 'denied') addEventListener('deviceorientation', turn);
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
    if (dead) { stream.getTracks().forEach(t => t.stop()); return done; }
    v.srcObject = stream; await v.play();
  } catch (e) { if (dead) return done; $('h2').textContent = e.name === 'NotAllowedError' ? 'The camera was not allowed' : 'The camera could not start'; $('p').textContent = 'Close this, tap Start again and choose Allow. If iPhone does not ask, close and reopen Golf Kit.'; return done; }
  const c = document.createElement('canvas'), q = c.getContext('2d', { willReadFrequently: true }); let clock = 0, beat = null, count2 = 0, seenN = 0, turn2 = 0;
  const frame = (now, m) => {
    if (dead) return; v.requestVideoFrameCallback(frame); if (!v.videoWidth) return;
    const k = Math.min(1, kit.cut / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (w !== W || h !== H) { const first = !W; W = c.width = w; H = c.height = h; grey = new Uint8Array(w * h); watch = null; go(1); if (!first) { note = 'The phone was turned. '; text(); note = ''; } }
    if (kit.ring) {          // time of this picture: from the camera if it tells, otherwise by counting pictures
      const n = m.presentedFrames; if (!beat || n < beat.n || now - beat.now > 6000) beat = beat && n > beat.n && now - beat.now > 6000 && n - beat.n > 30 ? { n, now, per: (now - beat.now) / (n - beat.n) } : { n, now, per: beat?.per }; const per = n - beat.n > 30 ? (now - beat.now) / (n - beat.n) : beat.per || 1000 / 60;
      const at = m.captureTime ?? (count2 += Math.max(1, n - seenN) * per); seenN = n; fps = 1000 / per; if (step === 4 && watch) { const slot = turn2++ % kit.ring; ring[slot].drawImage(v, 0, 0, W, H); watch.feed(slot, at / 1000); return; }
    }
    if (kit.ring && step === 1 && !(turn2++ % 12)) { const s = down && spot(), hold = !s || s.turned ? '' : 'x'; if (!!hold !== !!held) text(); paint(); }
    if (step === 3) return; q.drawImage(v, 0, 0, W, H); const d = q.getImageData(0, 0, W, H).data; for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    let t = (m.captureTime ?? now) / 1000; if (t <= clock) t = clock + 0.001; clock = t; watch?.feed(grey, t);
  };
  v.requestVideoFrameCallback(frame);
  return done;
}
