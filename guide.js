// Fixing the traced line: shows one close-up at a time and asks whether the ball is in the ring.
import { ballNear, drawTrace } from './tracer.js';

const ZOOM = 3.4, HANDLE = 96;          // handle: distance below the ring, on screen
/**
 * v: the video. jump(t) shows the picture at time t. o: { fps, frames, sets (lists of frame numbers), gap(n) (frames to compare with), guess(n) (where the ball should be, 0 to 1), tracked(n), get(n), set(n, mark or null), curve(), tee, colour }.
 * Resolves when the golfer is done or leaves. Every answer is passed on with set() at once.
 */
export function guide(v, jump, o) {
  return new Promise(finish => {
    const el = document.createElement('div'); el.className = 'guide'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Fix the line');
    el.innerHTML = `<div class="gt"><button data-g="back">Back</button><div class="gp"></div><button data-g="close">Close</button></div><h2></h2><p></p>
      <div class="gv"><canvas></canvas><button data-g="zoom">Zoom out</button></div><div class="gb"><button data-g="no"></button><button class="go" data-g="yes"></button></div>`;
    document.body.append(el);
    const $ = s => el.querySelector(s), b = k => $(`[data-g=${k}]`), cv = $('canvas'), g = cv.getContext('2d'), pic = document.createElement('canvas'), grab = document.createElement('canvas'), VW = v.videoWidth, VH = v.videoHeight;
    pic.width = VW; pic.height = VH;
    let set = 0, i = 0, ring = null, moved = false, out = false, view = { x: 0.5, y: 0.5 }, near = null, ready = false, turn = 0, drag = null, end = false, dpr = Math.min(3, devicePixelRatio || 1), W = 0, H = 0;
    const list = () => o.sets[set], n = () => list()[i], fit = () => Math.min(W / VW, H / VH), scale = () => out || end ? fit() : W / VW * ZOOM;
    /** Where the top left corner of the video is, so that nothing beyond the edge of the video shows. */
    const corner = () => { const s = scale(), k = (c, size, room) => size * s <= room ? (room - size * s) / 2 : Math.max(room - size * s, Math.min(0, room / 2 - c * size * s)); return { s, x: k(view.x, VW, W), y: k(view.y, VH, H) }; };
    const toScreen = p => { const c = corner(); return { x: c.x + p.x * VW * c.s, y: c.y + p.y * VH * c.s }; }, toVideo = (x, y) => { const c = corner(); return { x: Math.max(0, Math.min(1, (x - c.x) / c.s / VW)), y: Math.max(0, Math.min(1, (y - c.y) / c.s / VH)) }; };
    const handle = () => { const p = toScreen(ring), up = p.y + HANDLE + 30 > H; return { x: Math.max(30, Math.min(W - 30, p.x)), y: p.y + (up ? -HANDLE : HANDLE), up }; };
    const paint = () => {
      const c = corner(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0c1210'; g.fillRect(0, 0, W, H); if (!ready) return; g.imageSmoothingQuality = 'high'; g.drawImage(pic, c.x, c.y, VW * c.s, VH * c.s);
      const line = (x, y, w, thin) => { const q = o.curve(), tee = { x: x + o.tee().x * w, y: y + o.tee().y * w * VH / VW }; if (!q) return; if (!thin) return drawTrace(g, q, q.T, tee, w, o.colour()); g.strokeStyle = o.colour(); g.lineWidth = 2; g.beginPath(); for (let k = 0; k <= 80; k++) { const p = q.pos(q.flight * (k / 80) ** 1.8); g[k ? 'lineTo' : 'moveTo'](tee.x + p.x * w, tee.y + p.y * w); } g.stroke(); };
      if (end) return line(c.x, c.y, VW * c.s);
      const p = toScreen(ring), h = handle();
      g.strokeStyle = '#ffe14a'; g.lineWidth = 3; g.shadowColor = '#000'; g.shadowBlur = 4; g.beginPath(); g.arc(p.x, p.y, out ? 13 : 24, 0, 7); g.stroke();
      if (moved && !out) {
        const d = h.up ? -1 : 1; g.beginPath(); g.moveTo(p.x, p.y + 24 * d); g.lineTo(h.x, h.y - 26 * d); g.stroke(); g.shadowBlur = 0; g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(h.x, h.y, 27, 0, 7); g.fill();
        g.strokeStyle = '#12201a'; g.lineWidth = 2.5; g.beginPath(); for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(h.x, h.y); g.lineTo(h.x + a * 14, h.y + e * 14); g.moveTo(h.x + a * 9 - e * 5, h.y + e * 9 - a * 5); g.lineTo(h.x + a * 14, h.y + e * 14); g.lineTo(h.x + a * 9 + e * 5, h.y + e * 9 + a * 5); } g.stroke();
      }
      g.shadowBlur = 0;
      if (!out) {          // the whole picture with the line so far, small, in a corner away from the ring
        const w = Math.min(84, W * 0.22), hh = w * VH / VW, x = p.x > W * 0.6 ? 10 : W - w - 10, y = 10; g.fillStyle = '#fff'; g.fillRect(x - 2, y - 2, w + 4, hh + 4); g.drawImage(pic, x, y, w, hh); g.save(); g.beginPath(); g.rect(x, y, w, hh); g.clip(); line(x, y, w, true); g.restore();
      }
    };
    const text = () => {
      $('.gp').innerHTML = list().map((_, k) => `<i${k < i || end ? ' class="on"' : k === i ? ' class="now"' : ''}></i>`).join('');
      const more = o.sets[set + 1];
      $('h2').textContent = end ? 'This is your new line' : moved ? 'Is the ring on the ball now?' : 'Is the ball in the ring?';
      $('p').textContent = end ? (more ? 'Happy with it? If not, check a few more pictures.' : 'Tap Show my line to watch it in the video.') : `Picture ${i + 1} of ${list().length}. ` + (out ? 'Tap the ball.' : moved ? 'If not, drag the yellow handle.' : 'If not, tap the ball.');
      b('no').textContent = end ? 'Check more' : "Can't see it"; b('no').hidden = end && !more; b('yes').textContent = end ? 'Show my line' : i === list().length - 1 ? 'Yes, finish' : 'Yes, next'; b('back').disabled = i === 0 && !end; b('zoom').hidden = end; b('zoom').textContent = out ? 'Zoom in' : 'Zoom out';
    };
    const size = () => { const r = $('.gv').getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(3, devicePixelRatio || 1); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); paint(); };
    const shot = () => pic.getContext('2d').drawImage(v, 0, 0, VW, VH);
    /** The part around the expected place, in grey, at most 1080 dots wide for the whole picture. */
    const grey = box => { const c = grab.getContext('2d', { willReadFrequently: true }); if (grab.width !== box.w || grab.height !== box.h) { grab.width = box.w; grab.height = box.h; } c.drawImage(v, box.x / box.k, box.y / box.k, box.w / box.k, box.h / box.k, 0, 0, box.w, box.h); const d = c.getImageData(0, 0, box.w, box.h).data, q = new Uint8Array(box.w * box.h); for (let a = 0, j = 0; j < q.length; a += 4, j++) q[j] = (d[a] * 77 + d[a + 1] * 150 + d[a + 2] * 29) >> 8; return q; };
    async function open() {
      const me = ++turn, f = n(), m = o.get(f); end = out = false; moved = !!m && !m.rough; ready = false; near = null; ring = m ? { x: m.x, y: m.y } : o.guess(f); view = { ...ring }; b('yes').disabled = b('no').disabled = true; text(); paint();
      await jump((f + 0.5) / o.fps); if (me !== turn) return; shot(); ready = true; b('yes').disabled = b('no').disabled = false; paint();
      // The pictures before and after show what moved, which is how the ball is told from the background.
      const k = Math.min(1, 1080 / VW), d = o.gap(f), box = { k, x: 0, y: 0, w: Math.round(VW * k), h: Math.round(VH * k) };
      if (f - d < 0 || f + d >= o.frames) return; const cur = grey(box); await jump((f - d + 0.5) / o.fps); if (me !== turn) return; const prev = grey(box); await jump((f + d + 0.5) / o.fps); if (me !== turn) return;
      near = { box, prev, cur, next: grey(box) };
      if (!m && !moved && !out && !drag) { const c = centre(ring); if (c) { ring = c; paint(); } }          // put the first guess right on the ball where it can be seen
    }
    const centre = p => { if (!near) return null; const { box: q, prev, cur, next } = near, r = ballNear(prev, cur, next, q.w, q.h, p.x * q.w, p.y * q.h, q.w * 0.028); return r && { x: (r.x + 0.5) / q.w, y: (r.y + 0.5) / q.h }; };
    const step = () => { if (i < list().length - 1) { i++; open(); } else { turn++; end = true; out = false; text(); paint(); } };
    const leave = done => { turn++; watchSize.disconnect(); removeEventListener('hashchange', gone); removeEventListener('keydown', key); el.remove(); finish(done); };
    const gone = () => leave(false), key = e => { if (e.key === 'Escape') leave(true); };
    const watchSize = new ResizeObserver(size); watchSize.observe($('.gv')); addEventListener('hashchange', gone); addEventListener('keydown', key);
    b('close').onclick = () => leave(true);
    b('back').onclick = () => { if (end) end = false; else if (i) i--; open(); };
    b('zoom').onclick = () => { out = !out; view = { ...ring }; text(); paint(); };
    b('no').onclick = () => { if (end) { set++; i = 0; open(); return; } o.set(n(), null); step(); };
    b('yes').onclick = () => {
      if (end) return leave(true);
      if (moved) o.set(n(), { ...ring }); else { const c = centre(ring); if (c) o.set(n(), c); else if (!o.tracked(n()) && !o.get(n())) o.set(n(), { ...ring, rough: true }); }          // "yes" to a guess is good to know, but only roughly
      step();
    };
    const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.onpointerdown = e => { if (end || !ready || drag) return; const p = at(e), h = moved && !out && handle(); drag = { id: e.pointerId, p, ring: toScreen(ring), view: { ...view }, on: h && Math.hypot(h.x - p.x, h.y - p.y) < 42, far: false }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return; const p = at(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y; if (Math.hypot(dx, dy) > 9) drag.far = true;
      if (drag.on) { ring = toVideo(Math.max(0, Math.min(W, drag.ring.x + dx)), Math.max(0, Math.min(H, drag.ring.y + dy))); paint(); }
      else if (drag.far && !out) { const s = scale(), lim = (c, size, room) => { const m = Math.min(0.5, room / 2 / (size * s)); return Math.max(m, Math.min(1 - m, c)); }; view = { x: lim(drag.view.x, VW, W) - dx / (VW * s), y: lim(drag.view.y, VH, H) - dy / (VH * s) }; paint(); }
    };
    cv.onpointerup = cv.onpointercancel = e => {
      if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (d.on || d.far || e.type === 'pointercancel') return paint();
      ring = toVideo(d.p.x, d.p.y); if (out) { out = false; view = { ...ring }; } ring = centre(ring) || ring; moved = true; text(); paint();
    };
    text(); size(); open(); b('yes').focus({ preventScroll: true });
  });
}
