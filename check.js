// Measures how many pictures a second this phone gives a web app: from the live camera, and from a chosen video.
const $ = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms)), lines = [];
const say = t => { lines.push(t); show(); }, show = now => { $('#out').replaceChildren(...[...lines, ...(now ? [now] : [])].map(t => { const p = document.createElement('p'); p.textContent = t; return p; })); $('#copy').disabled = !lines.length; };
const middle = a => a.sort((x, y) => x - y)[a.length >> 1];

/** Collects the time of every new picture for ms milliseconds. */
async function times(v, ms, each) {
  const t = []; let on = true;
  const f = (now, m) => { if (!on) return; t.push(m.mediaTime); each?.(m); v.requestVideoFrameCallback(f); };
  v.requestVideoFrameCallback(f); await wait(ms); on = false; return t;
}
const gaps = t => t.slice(1).map((x, i) => x - t[i]).filter(x => x > 0.0005);

$('#live').onclick = async () => {
  const b = $('#live'), v = $('#cam'); b.disabled = true; let s;
  try {
    if (!v.requestVideoFrameCallback) throw new Error('This phone needs a newer iOS version.');
    const seen = new Set();
    for (const [w, h, fps] of [[1280, 720, 240], [1280, 720, 120], [1280, 720, 60], [1920, 1080, 60]]) {
      show(`Trying ${fps} pictures a second…`); s?.getTracks().forEach(t => t.stop()); s = null;
      try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: fps } } }); } catch (e) { if (e.name === 'NotAllowedError') throw new Error('The camera was not allowed. Reload the page and tap Allow.'); say(`Asked for ${fps} at ${h}p: refused (${e.name}).`); continue; }
      const track = s.getVideoTracks()[0], most = track.getCapabilities?.().frameRate?.max; if (most && !seen.has('m')) { seen.add('m'); say(`The camera says its most is ${Math.round(most)} pictures a second.`); }
      v.hidden = false; v.srcObject = s; await v.play(); await wait(700);
      const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), work = []; c.width = 640; c.height = Math.round(640 * v.videoHeight / v.videoWidth);
      let shown = 0, first = 0, last = 0; await times(v, 1500, m => { first ||= m.presentedFrames; last = m.presentedFrames; shown++; });
      const t = await times(v, 1200, () => { const a = performance.now(); g.drawImage(v, 0, 0, c.width, c.height); g.getImageData(0, 0, c.width, c.height); work.push(performance.now() - a); });
      say(`Asked for ${fps} at ${h}p: got ${v.videoWidth}×${v.videoHeight}, ${Math.round((last - first) / 1.5)} pictures a second (the camera reports ${Math.round(track.getSettings().frameRate || 0)}). The app could use ${Math.round(t.length / 1.2)} of them, ${work.length ? middle(work).toFixed(1) : '?'} ms each.`);
    }
  } catch (e) { say(e.message); }
  s?.getTracks().forEach(t => t.stop()); v.srcObject = null; v.hidden = true; b.disabled = false; b.textContent = 'Start again'; show();
};

$('#file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return; const v = document.createElement('video'); v.muted = v.playsInline = true; v.style.cssText = 'width:100%;border-radius:10px'; show('Reading the video…');
  try {
    v.src = URL.createObjectURL(f); $('#file').after(v); await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('This video could not be opened.')); setTimeout(() => no(new Error('This video took too long to open.')), 20000); v.load(); });
    v.playbackRate = 0.1; const all = [];          // very slow, so that no picture is skipped. Three places, because iPhones play only the middle in slow motion.
    for (const part of [0.05, 0.45, 0.85]) { v.currentTime = v.duration * part; await wait(400); await v.play(); all.push(gaps(await times(v, 2200))); v.pause(); }
    const rate = all.map(g => g.length > 3 ? Math.round(1 / g.sort((a, b) => a - b)[Math.floor(g.length * 0.2)]) : '?');
    say(`Slo-mo video: ${v.videoWidth}×${v.videoHeight}, ${v.duration.toFixed(1)} s long, ${(f.size / 1e6).toFixed(1)} MB, ${f.type || 'unknown type'}. Pictures a second at the start, middle and end: ${rate.join(', ')}.`);
  } catch (x) { say(x.message); }
  URL.revokeObjectURL(v.src); v.remove(); e.target.value = ''; show();
};
$('#copy').onclick = async () => { const t = 'Golf Kit camera check\n' + lines.join('\n'); try { await navigator.clipboard.writeText(t); $('#copy').textContent = 'Copied'; } catch { $('#copy').textContent = 'Take a screenshot instead'; } };
