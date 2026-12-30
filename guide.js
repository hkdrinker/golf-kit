// Fixing the traced line: shows one close-up at a time and asks whether the ball is in the ring.
import { ballNear, drawTrace } from './tracer.js';

const ZOOM = 3.4, HANDLE = 96;          // handle: distance below the ring, on screen
/**
 * v: the video. jump(t) shows the picture at time t. o: { fps, frames, pictures() (frame numbers to start with), more(ns, near) (a good extra frame next to `near`, or null), first() (first frame after the strike), refind({ at, strike }, say) (looks for the strike again, true when found), gap(n) (frames to compare with), guess(n) (where the ball should be, 0 to 1), tracked(n), get(n), set(n, mark or null), curve(), tee, colour }.
 * Resolves when the golfer is done or leaves. Every answer is passed on with set() at once.
 */
export function guide(v, jump, o) {
  return new Promise(finish => {
    const el = document.createElement('div'); el.className = 'guide'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Fix the line');
    el.innerHTML = `<div class="gt"><button data-g="back">Back</button><div class="gp"></div><button data-g="close">Close</button></div><h2></h2><p></p>
      <div class="gv"><canvas></canvas><button data-g="zoom">Zoom out</button></div><input type="range" data-g="time" min="0" step="1" aria-label="Moment in the video"><div class="gm"><button data-g="earlier">◀ Earlier</button><button data-g="add">Add picture</button><button data-g="later">Later ▶</button></div><div class="gb"><button data-g="early">Not hit yet</button><button data-g="no"></button><button class="go" data-g="yes"></button></div>`;
    document.body.append(el);
    const $ = s => el.querySelector(s), b = k => $(`[data-g=${k}]`), cv = $('canvas'), g = cv.getContext('2d'), pic = document.createElement('canvas'), grab = document.createElement('canvas'), VW = v.videoWidth, VH = v.videoHeight;
    pic.width = VW; pic.height = VH;
    let pics = [], i = 0, mode = 'pic', at0 = null, spot = 0, note = '', ring = null, moved = false, out = false, view = { x: 0.5, y: 0.5 }, near = null, ready = false, turn = 0, drag = null, dpr = Math.min(3, devicePixelRatio || 1), W = 0, H = 0;
    const begin = () => { pics = o.pictures().map(n => ({ n, done: false })); i = 0; }, n = () => mode === 'pic' ? pics[i].n : spot, whole = () => out || mode === 'end' || mode === 'wait', fit = () => Math.min(W / VW, H / VH), scale = () => whole() ? fit() : W / VW * ZOOM;
    /** Where the top left corner of the video is, so that nothing beyond the edge of the video shows. */
    const corner = () => { const s = scale(), k = (c, size, room) => size * s <= room ? (room - size * s) / 2 : Math.max(room - size * s, Math.min(0, room / 2 - c * size * s)); return { s, x: k(view.x, VW, W), y: k(view.y, VH, H) }; };
    const toScreen = p => { const c = corner(); return { x: c.x + p.x * VW * c.s, y: c.y + p.y * VH * c.s }; }, toVideo = (x, y) => { const c = corner(); return { x: Math.max(0, Math.min(1, (x - c.x) / c.s / VW)), y: Math.max(0, Math.min(1, (y - c.y) / c.s / VH)) }; };
    const handle = () => { const p = toScreen(ring), up = p.y + HANDLE + 30 > H; return { x: Math.max(30, Math.min(W - 30, p.x)), y: p.y + (up ? -HANDLE : HANDLE), up }; };
    const paint = () => {
      const c = corner(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0c1210'; g.fillRect(0, 0, W, H); if (!ready) return; g.imageSmoothingQuality = 'high'; g.drawImage(pic, c.x, c.y, VW * c.s, VH * c.s);
      const line = (x, y, w, thin) => { const q = o.curve(), tee = { x: x + o.tee().x * w, y: y + o.tee().y * w * VH / VW }; if (!q) return; if (!thin) return drawTrace(g, q, q.T, tee, w, o.colour()); g.strokeStyle = o.colour(); g.lineWidth = 2; g.beginPath(); for (let k = 0; k <= 80; k++) { const p = q.pos(q.flight * (k / 80) ** 1.8); g[k ? 'lineTo' : 'moveTo'](tee.x + p.x * w, tee.y + p.y * w); } g.stroke(); };
      if (mode === 'end') return line(c.x, c.y, VW * c.s);
      if (mode === 'wait' || !ring) return;
      const p = toScreen(ring), h = handle();
      g.strokeStyle = '#ffe14a'; g.lineWidth = 3; g.shadowColor = '#000'; g.shadowBlur = 4; g.beginPath(); g.arc(p.x, p.y, out ? 13 : 24, 0, 7); g.stroke();
      if (moved && !out) {
        const d = h.up ? -1 : 1; g.beginPath(); g.moveTo(p.x, p.y + 24 * d); g.lineTo(h.x, h.y - 26 * d); g.stroke(); g.shadowBlur = 0; g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(h.x, h.y, 27, 0, 7); g.fill();
        g.strokeStyle = '#12201a'; g.lineWidth = 2.5; g.beginPath(); for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(h.x, h.y); g.lineTo(h.x + a * 14, h.y + e * 14); g.moveTo(h.x + a * 9 - e * 5, h.y + e * 9 - a * 5); g.lineTo(h.x + a * 14, h.y + e * 14); g.lineTo(h.x + a * 9 + e * 5, h.y + e * 9 + a * 5); } g.stroke();
      }
      g.shadowBlur = 0;
      if (!out && mode === 'pic') {          // the whole picture with the line so far, small, in a corner away from the ring
        const w = Math.min(84, W * 0.22), hh = w * VH / VW, x = p.x > W * 0.6 ? 10 : W - w - 10, y = 10; g.fillStyle = '#fff'; g.fillRect(x - 2, y - 2, w + 4, hh + 4); g.drawImage(pic, x, y, w, hh); g.save(); g.beginPath(); g.rect(x, y, w, hh); g.clip(); line(x, y, w, true); g.restore();
      }
    };
    const text = () => {
      const wait = mode === 'wait', T = {
        pic: [moved ? 'Is the ring on the ball now?' : 'Is the ball in the ring?', `${note}Picture ${i + 1} of ${pics.length}. ` + (out ? 'Tap the ball.' : moved ? 'If not, drag the yellow handle.' : 'If not, tap the ball.'), pics.some((p, k) => !p.done && k !== i) ? 'Yes, next' : 'Yes, finish', "Can't see it"],
        start: ['Where is the ball?', moved ? 'If the ring is off, drag the yellow handle.' : 'Tap the ball on the ground, before the hit.', 'Find my shot', 'Cancel'],
        when: ['When is the ball hit?', 'Slide, then use Earlier and Later. Stop at the last picture with the ball on the ground.', 'This is it', 'Cancel'],
        wait: ['Looking for your shot…', 'This takes a few seconds.', 'Find my shot', 'Cancel'],
        end: ['This is your new line', 'Not right yet? Add more pictures.', 'Show my line', 'Add 3 pictures'] }[mode];
      $('.gp').innerHTML = pics.map((p, k) => `<i${p.done && !(mode === 'pic' && k === i) ? ' class="on"' : mode === 'pic' && k === i ? ' class="now"' : ''}></i>`).join('');
      $('h2').textContent = T[0]; $('p').textContent = T[1]; b('yes').textContent = T[2]; b('no').textContent = T[3];
      $('.gm').hidden = mode !== 'pic' && mode !== 'when'; b('time').hidden = mode !== 'when'; b('time').max = o.frames - 2; if (mode === 'when') b('time').value = spot; b('add').hidden = b('early').hidden = mode !== 'pic';
      b('earlier').disabled = n() <= (mode === 'pic' ? o.first() : 0); b('later').disabled = n() >= o.frames - 2;
      b('close').disabled = wait; b('back').disabled = wait || mode === 'pic' && i === 0; b('no').disabled = b('early').disabled = wait || !ready; b('yes').disabled = wait || !ready || mode === 'start' && !moved;
      b('zoom').hidden = mode === 'end' || wait || mode === 'start' && !moved; b('zoom').textContent = out ? 'Zoom in' : 'Zoom out';
    };
    const size = () => { const r = $('.gv').getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(3, devicePixelRatio || 1); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); paint(); };
    const shot = () => pic.getContext('2d').drawImage(v, 0, 0, VW, VH);
    /** The part around the expected place, in grey, at most 1080 dots wide for the whole picture. */
    const grey = box => { const c = grab.getContext('2d', { willReadFrequently: true }); if (grab.width !== box.w || grab.height !== box.h) { grab.width = box.w; grab.height = box.h; } c.drawImage(v, box.x / box.k, box.y / box.k, box.w / box.k, box.h / box.k, 0, 0, box.w, box.h); const d = c.getImageData(0, 0, box.w, box.h).data, q = new Uint8Array(box.w * box.h); for (let a = 0, j = 0; j < q.length; a += 4, j++) q[j] = (d[a] * 77 + d[a + 1] * 150 + d[a + 2] * 29) >> 8; return q; };
    let chain = Promise.resolve();          // one seek at a time, so that quick taps never leave an older picture on the screen
    const to = (f, me) => chain = chain.then(() => me === turn ? jump((f + 0.5) / o.fps) : 0);
    async function open() {
      const me = ++turn, f = n(), m = mode === 'pic' && o.get(f); ready = false; near = null;
      if (mode === 'pic') { out = false; moved = !!m && !m.rough; ring = m ? { x: m.x, y: m.y } : o.guess(f); view = { ...ring }; }
      text(); await to(f, me); if (me !== turn) return; shot(); ready = true; text(); paint(); if (mode !== 'pic') return;
      // The pictures before and after show what moved, which is how the ball is told from the background.
      const k = Math.min(1, 1080 / VW), d = o.gap(f), box = { k, x: 0, y: 0, w: Math.round(VW * k), h: Math.round(VH * k) };
      if (f - d < 0 || f + d >= o.frames) return; const cur = grey(box); await to(f - d, me); if (me !== turn) return; const prev = grey(box); await to(f + d, me); if (me !== turn) return;
      near = { box, prev, cur, next: grey(box) };
      if (!m && mode === 'pic' && !moved && !out && !drag) { const c = centre(ring); if (c) { ring = c; paint(); } }          // put the first guess right on the ball where it can be seen
    }
    const centre = p => { if (!near) return null; const { box: q, prev, cur, next } = near, r = ballNear(prev, cur, next, q.w, q.h, p.x * q.w, p.y * q.h, q.w * 0.028); return r && { x: (r.x + 0.5) / q.w, y: (r.y + 0.5) / q.h }; };
    const show = m => { mode = m; note = ''; if (m === 'end') { turn++; out = false; } text(); paint(); };
    /** On to the next picture without an answer. */
    const step = () => { pics[i].done = true; note = ''; const k = pics.findIndex((p, k) => k > i && !p.done), q = k < 0 ? pics.findIndex(p => !p.done) : k; if (q < 0) return show('end'); i = q; open(); };
    /** One more picture, close to picture i or where the largest gap is. */
    const add = near => { const m = o.more(pics.map(p => p.n), near); if (m == null) return false; const now = pics[i]; pics.push({ n: m, done: false }); pics.sort((a, b) => a.n - b.n); i = pics.indexOf(now); return true; };
    /** The strike was wrong: look for it again from the ball that the golfer pointed at. */
    async function again(strike) {
      const me = ++turn; mode = 'wait'; text(); paint(); await chain; const ok = await o.refind({ at: at0, strike }, x => { if (me === turn) $('p').textContent = `This takes a few seconds. ${Math.round(x * 100)}%`; }); if (me !== turn) return;
      if (ok) { mode = 'pic'; begin(); if (!pics.length) return leave(true); note = 'Found it. '; open(); } else { mode = 'when'; out = false; ring = { ...at0 }; view = { ...ring }; moved = false; open(); }
    }
    const leave = done => { turn++; watchSize.disconnect(); removeEventListener('hashchange', gone); removeEventListener('keydown', key); el.remove(); finish(done); };
    const gone = () => leave(false), key = e => { if (e.key === 'Escape' && mode !== 'wait') leave(true); };
    const watchSize = new ResizeObserver(size); watchSize.observe($('.gv')); addEventListener('hashchange', gone); addEventListener('keydown', key);
    b('close').onclick = () => leave(true);
    b('back').onclick = () => { if (mode === 'end') mode = 'pic'; else if (mode === 'when') { mode = 'start'; out = true; moved = false; } else if (mode === 'start') mode = 'pic'; else if (i) i--; note = ''; open(); };
    b('zoom').onclick = () => { out = !out; view = { ...ring }; text(); paint(); };
    const shift = d => { const k = n() + d; if (k < (mode === 'pic' ? o.first() : 0) || k > o.frames - 2) return; if (mode === 'pic') { pics[i].n = k; pics[i].done = false; note = ''; } else spot = k; open(); };
    b('earlier').onclick = () => shift(-1); b('later').onclick = () => shift(1);
    b('time').oninput = () => { spot = +b('time').value; open(); };
    b('add').onclick = () => { note = add(pics[i].n) ? 'One picture added. ' : 'No room for more pictures here. '; text(); };
    b('early').onclick = () => { spot = n(); mode = 'start'; out = true; moved = false; ring = null; note = ''; text(); paint(); };
    b('no').onclick = () => {
      if (mode === 'pic') { o.set(n(), null); return step(); }
      if (mode === 'end') { let c = 0; while (c < 3 && add(null)) c++; if (!c) { $('p').textContent = 'There are no more pictures to add.'; return; } i = pics.findIndex(p => !p.done); mode = 'pic'; return open(); }
      mode = 'pic'; open();
    };
    b('yes').onclick = () => {
      if (mode === 'end') return leave(true); if (mode === 'start') { at0 = { ...ring }; return again(); } if (mode === 'when') return again(spot);
      if (moved) o.set(n(), { ...ring }); else { const c = centre(ring); if (c) o.set(n(), c); else if (!o.tracked(n()) && !o.get(n())) o.set(n(), { ...ring, rough: true }); }          // "yes" to a guess is good to know, but only roughly
      step();
    };
    const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.onpointerdown = e => { if (mode === 'end' || mode === 'wait' || mode === 'when' || !ready || drag) return; const p = at(e), h = moved && !out && handle(); drag = { id: e.pointerId, p, ring: ring && toScreen(ring), view: { ...view }, on: h && Math.hypot(h.x - p.x, h.y - p.y) < 42, far: false }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return; const p = at(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y; if (Math.hypot(dx, dy) > 9) drag.far = true;
      if (drag.on) { ring = toVideo(Math.max(0, Math.min(W, drag.ring.x + dx)), Math.max(0, Math.min(H, drag.ring.y + dy))); paint(); }
      else if (drag.far && !out) { const s = scale(), lim = (c, size, room) => { const m = Math.min(0.5, room / 2 / (size * s)); return Math.max(m, Math.min(1 - m, c)); }; view = { x: lim(drag.view.x, VW, W) - dx / (VW * s), y: lim(drag.view.y, VH, H) - dy / (VH * s) }; paint(); }
    };
    cv.onpointerup = cv.onpointercancel = e => {
      if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (d.on || d.far || e.type === 'pointercancel') return paint();
      ring = toVideo(d.p.x, d.p.y); if (out) { out = false; view = { ...ring }; } if (mode === 'pic') ring = centre(ring) || ring; moved = true; text(); paint();
    };
    begin(); text(); size(); open(); b('yes').focus({ preventScroll: true });
  });
}
