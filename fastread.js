// Worker for the camera check: reads the brightness of camera pictures directly, without drawing them first.
onmessage = async ({ data: { track, ms } }) => {
  try {
    if (!self.MediaStreamTrackProcessor) return postMessage({ no: 'not available on this iOS version' });
    const r = new MediaStreamTrackProcessor({ track }).readable.getReader(), work = [], at = []; let buf = null, kind = '', end = performance.now() + ms;
    while (performance.now() < end) {
      const { value: f, done } = await r.read(); if (done) break; const a = performance.now(), n = f.allocationSize(); if (!buf || buf.byteLength < n) buf = new ArrayBuffer(n);
      kind = `${f.format} ${f.codedWidth}×${f.codedHeight}`; await f.copyTo(buf); at.push(f.timestamp / 1e6); f.close(); work.push(performance.now() - a);
    }
    r.cancel().catch(() => {}); postMessage({ work, at, kind });
  } catch (e) { postMessage({ no: `${e.name}: ${e.message}` }); }
};
