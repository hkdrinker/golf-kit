// The live putting screen: sets up the camera, follows each putt, shows the numbers and calls them out. Pictures are read in memory and dropped. No video is recorded.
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
export const callText = (p, set) => set.calls.map(k => PUTT[k]?.[set.brief ? 'brief' : 'say'](p, set)).filter(Boolean).join('. ');

/** Opens the live screen. set: the golfer's choices. save(putt), drop() (take the last putt away), keep() (the choices changed). Resolves when it is closed. */
export async function puttLive(set, { save, drop, keep }) {
  if (set.voice) say('Putting'); else hush();
  // iPhone only asks about the camera and the tilt sensor straight after a tap.
  let down = null, tilt = null; const DO = window.DeviceOrientationEvent, allowed = DO?.requestPermission ? DO.requestPermission().catch(() => 'denied') : null;
  const el = document.createElement('div'); el.className = 'guide live'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Live putting');
  el.innerHTML = `<div class="gt"><button data-l="back">Back</button><div class="gp"><i></i><i></i><i></i><i></i></div><button data-l="close">Close</button></div><h2></h2><p></p>
    <div class="gv"><video muted playsinline></video><canvas></canvas></div>
    <label class="ask" hidden><span></span><input inputmode="decimal"></label><div class="nums" hidden></div><div class="gb"><button data-l="no"></button><button class="go" data-l="yes"></button></div>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), b = k => $(`[data-l=${k}]`), v = $('video'), cv = $('canvas'), g = cv.getContext('2d'), ask = $('.ask'), field = $('.ask input'); let stream, step = 0, ball = null, target = null, fl = null, watch = null, grey = null, W = 0, H = 0, dead = false, note = '', height = null, count = 0, last = null, state = '', moved = 0, used = null, lost = false, finish;
  const done = new Promise(r => { finish = r; });
  const turn = e => { if (e.beta == null) return; tilt = [e.beta, e.gamma]; const d = downOf(e.beta, e.gamma, v.videoWidth > v.videoHeight); down = down && step < 4 ? down.map((x, i) => x * 0.9 + d[i] * 0.1) : step < 4 ? d : down; if (step === 4 && used) { const c = d.reduce((a, x, i) => a + x * used[i], 0) / Math.hypot(...used); moved = c < Math.cos(1.5 * Math.PI / 180) ? moved + 1 : 0; if (moved > 30) { watch = null; moved = 0; note = 'The phone moved. '; if (set.voice) say('The phone moved. Please set it up again.'); go(1); } } };
  const close = () => { if (dead) return; dead = true; stream?.getTracks().forEach(t => t.stop()); v.srcObject = null; grey = watch = null; hush(); removeEventListener('deviceorientation', turn); removeEventListener('hashchange', close); document.removeEventListener('visibilitychange', hide); el.remove(); finish(); };
  const hide = () => { if (document.hidden) close(); };
  addEventListener('hashchange', close); document.addEventListener('visibilitychange', hide); b('close').onclick = close;

  /** Where the video is on the screen. */
  const box = () => { const r = $('.gv').getBoundingClientRect(), s = Math.min(r.width / (W || 1), r.height / (H || 1)); return { s, x: (r.width - W * s) / 2, y: (r.height - H * s) / 2, w: r.width, h: r.height }; };
  const paint = () => {
    const c = box(), d = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(c.w * d) || cv.height !== Math.round(c.h * d)) { cv.width = Math.round(c.w * d); cv.height = Math.round(c.h * d); } g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, c.w, c.h); if (!W) return;
    const P = p => [c.x + p.x * c.s, c.y + p.y * c.s], ring = (p, r, col) => { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(...P(p), Math.max(9, r * c.s + 4), 0, 7); g.stroke(); }; g.shadowColor = '#000'; g.shadowBlur = 4;
    if (ball && target) { g.strokeStyle = '#ffffffb0'; g.setLineDash([8, 7]); g.lineWidth = 2; g.beginPath(); g.moveTo(...P(ball)); g.lineTo(...P(target)); g.stroke(); g.setLineDash([]); }
    if (last?.way && fl) { g.strokeStyle = '#ff5a1f'; g.lineWidth = 4; g.beginPath(); last.way.forEach((q, i) => { const p = fl.to(q); if (p) g[i ? 'lineTo' : 'moveTo'](...P(p)); }); g.stroke(); }
    if (ball) ring(ball, ball.r || 12, state === 'ready' && step === 4 ? '#5fd38d' : '#ffe14a'); if (target) { ring(target, 10, '#fff'); }
  };
  const text = () => {
    const r = { 1: ['Tap the ball', `${note}Ball and target must both be in the picture. Keep the phone still on a stand, at least 50 cm high.`, 'Next', ''], 2: ['Tap your target', `${note}The hole, a coin or any mark on the floor.`, 'Next', 'Ball again'], 3: [down || height ? 'Is this about right?' : 'How high is the phone?', note, 'Yes, start', 'Set up again'], 4: [{ place: lost ? 'Not measured. Try again' : 'Put a ball down', ready: 'Ready. Putt now', rolling: 'Rolling…' }[state] || 'Put a ball down', { place: 'Put it inside the ring and step away for a moment.', ready: 'Take your time. Practice swings are fine.', rolling: 'Following the ball.' }[state] || '', 'Finish', 'Delete last'] }[step] || ['Starting the camera…', 'Tap Allow when iPhone asks.', 'Next', ''];
    $('h2').textContent = r[0]; $('p').textContent = r[1]; b('yes').textContent = r[2]; b('no').textContent = r[3]; b('no').hidden = !r[3]; b('no').disabled = step === 4 && !last; b('back').disabled = step < 2 || step === 4; b('yes').disabled = !step || step === 1 && !ball || step === 2 && !target;
    [...$('.gp').children].forEach((e, i) => { e.className = i + 1 < step || step === 4 ? 'on' : i + 1 === step ? 'now' : ''; }); $('.nums').hidden = step !== 4; ask.hidden = step !== 2 && step !== 3;
  };
  const go = s => {
    step = s; if (s === 1) { ball = target = fl = last = null; } if (s === 2) target = null;
    if (s === 2) { $('.ask span').textContent = `Distance from ball to target (${set.long})`; field.value = set.long === 'ft' ? (set.dist / FT).toFixed(1) : set.dist; }
    if (s === 3) { $('.ask span').textContent = 'Phone height above the floor (cm)'; field.value = fl ? Math.round(fl.height * 100) : ''; note = !fl ? 'Measure from the floor to the camera and type it below.' : `The app thinks the phone is ${Math.round(fl.height * 100)} cm above the floor. If that is wrong, type the real height below. ${fl.height < 0.4 ? 'This is low: numbers are better from 50 cm or higher.' : ''}`; }
    if (s === 4) { state = 'place'; count = 0; last = null; nums(); used = tilt && downOf(...tilt, W > H); watch = new PuttWatch({ w: W, h: H, floor: fl, ball }, event); if (set.voice) say(set.ready ? 'Put a ball down' : ' '); }
    text(); note = ''; paint();
  };
  const nums = () => { $('.nums').innerHTML = last ? `<div class="tiles">${Object.keys(PUTT).filter(k => PUTT[k].show(last, set)).map(k => `<div class="tile"><b>${PUTT[k].name}</b><strong>${PUTT[k].show(last, set)}</strong></div>`).join('')}</div>` : '<div class="tiles"><div class="tile" style="grid-column:1/-1"><b>Your numbers appear here after each putt</b></div></div>'; };
  const event = (s, d) => {
    if (dead) return; if (s === 'putt') { count++; const { speed, roll, seen, line, miss, past, way } = d; last = { speed, roll, seen, line, miss, past, way }; nums(); if (set.voice) say(callText(last, set) || 'Done'); save({ t: Date.now(), speed, roll, seen, line, miss, past, target: set.dist }); }
    else if (s === 'nothing') { if (set.voice) say('Not measured'); lost = true; } else if (s) { state = s; if (s !== 'place') lost = false; if (s === 'ready' && watch) { ball = { ...watch.ball, r: watch.r }; if (set.voice && set.ready && !talking()) say('Ready'); } }
    text(); paint();
  };

  cv.onclick = e => {
    if (step !== 1 && step !== 2 || !grey) return; const r = cv.getBoundingClientRect(), c = box(), p = { x: (e.clientX - r.left - c.x) / c.s, y: (e.clientY - r.top - c.y) / c.s }; if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) return;
    if (step === 1) { let best = null; for (let q = 3; q < W * 0.07; q *= 1.25) { const f = findBall(grey, W, H, p.x, p.y, q, Math.min(6, 26 / c.s / q)); if (f && (!best || f.light > best.light * 1.04)) best = { ...f, r: q }; } if (!best) { note = 'The ball does not stand out there. Try more light or a darker floor, then tap again. '; ball = null; } else ball = best; }
    else target = p; text(); note = ''; paint();
  };
  b('back').onclick = () => go(step - 1);
  b('no').onclick = () => { if (step === 2 || step === 3) return go(1); if (step === 4 && last) { drop(); last = null; count--; nums(); text(); paint(); } };
  const number = () => { const n = Number(field.value.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  b('yes').onclick = () => {
    if (step === 4) return close(); if (step === 1) return go(2); field.blur();
    if (step === 2) {
      const n = number(), m = n && (set.long === 'ft' ? n * FT : n); if (!m || m < 0.3 || m > 15) { note = 'Type a distance between 0.3 and 15 metres. '; text(); note = ''; return; } set.dist = +m.toFixed(2); keep();
      fl = down && floor({ w: W, h: H, ball, target, dist: set.dist, down }); height = null; if (down && !fl) { note = 'That does not look like the floor. '; return go(1); } return go(3);
    }
    if (step === 3) {
      const cm = number(); if (!cm || cm < 5 || cm > 300) { note = 'Type the height in centimetres. '; text(); note = ''; return; }
      if (!fl || Math.abs(cm / 100 - fl.height) > 0.02) { const o = { w: W, h: H, ball, target, dist: set.dist }, d = downFrom(cm / 100, o); if (!d) { note = 'That height does not fit the picture. Check the height and the distance to the target. '; text(); note = ''; return; } fl = floor({ ...o, down: d }); }
      const r = fl.to({ x: 0, y: 0 }).r; if (r < 2.2) { note = 'The ball is too small in the picture. Move the phone closer. '; return go(1); } ball.r = r; go(4);
    }
  };

  text();
  try {
    if (await allowed !== 'denied') addEventListener('deviceorientation', turn);
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
    if (dead) { stream.getTracks().forEach(t => t.stop()); return done; }
    v.srcObject = stream; await v.play();
  } catch (e) { if (dead) return done; $('h2').textContent = e.name === 'NotAllowedError' ? 'The camera was not allowed' : 'The camera could not start'; $('p').textContent = 'Close this, tap Start again and choose Allow. If iPhone does not ask, close and reopen Golf Kit.'; return done; }
  const c = document.createElement('canvas'), q = c.getContext('2d', { willReadFrequently: true }); let clock = 0;
  const frame = (now, m) => {
    if (dead) return; v.requestVideoFrameCallback(frame); if (!v.videoWidth) return;
    const k = Math.min(1, 768 / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (w !== W || h !== H) { const first = !W; W = c.width = w; H = c.height = h; grey = new Uint8Array(w * h); watch = null; go(1); if (!first) { note = 'The phone was turned. '; text(); note = ''; } }
    if (step === 3) return; q.drawImage(v, 0, 0, W, H); const d = q.getImageData(0, 0, W, H).data; for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    let t = (m.captureTime ?? now) / 1000; if (t <= clock) t = clock + 0.001; clock = t; watch?.feed(grey, t);
  };
  v.requestVideoFrameCallback(frame);
  return done;
}
