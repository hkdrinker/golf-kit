// Metronome. Beats are booked ahead on the audio clock, so the rhythm stays even while the screen is busy.
export const MIN = 20, MAX = 240;
export const clampBpm = v => Math.min(MAX, Math.max(MIN, v));

export const metro = { bpm: 72, group: 4, volume: 0.8, playing: false, onBeat: null };
let ctx, out, timer, next = 0, beat = 0;

function click(t, strong) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = strong ? 1320 : 880;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(strong ? 1 : 0.55, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.1);
}
function book() {
  if (ctx.state !== 'running') { if (!document.hidden) ctx.resume().catch(() => {}); return; }
  if (next < ctx.currentTime) next = ctx.currentTime + 0.06;     // after a pause, carry on from now
  while (next < ctx.currentTime + 0.15) {
    const n = metro.group > 1 ? beat % metro.group : 0, strong = metro.group > 1 && n === metro.group - 1;
    click(next, strong);
    setTimeout(() => metro.playing && metro.onBeat?.(n), Math.max(0, (next - ctx.currentTime) * 1000));
    next += 60 / metro.bpm; beat++;
  }
}
export function setVolume(v) { metro.volume = v; if (out) out.gain.value = v; }
export async function start() {
  // Lets the sound play even when the iPhone's silent switch is on (Safari only).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older iOS */ }
  if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createGain(); out.connect(ctx.destination); }
  setVolume(metro.volume);
  await ctx.resume();
  beat = 0; next = ctx.currentTime + 0.1; metro.playing = true;
  clearInterval(timer); timer = setInterval(book, 25); book();
}
export function stop() {
  metro.playing = false; clearInterval(timer);
  ctx?.suspend();
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* older iOS */ }
}
