// Finds the golfer's body in video frames, on the phone. The model and engine are files of this app, kept for offline use.
// The library tries to send usage statistics to Google. The Content-Security-Policy in index.html blocks that, so nothing leaves the phone.
export const POSE_CACHE = 'golf-kit-pose-1';
const DIR = 'vendor/pose/';
export const POSE_FILES = ['vision_bundle.mjs', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'pose_landmarker_full.task'].map(f => DIR + f);

const missing = async c => { const m = []; for (const f of POSE_FILES) if (!await c.match(f)) m.push(f); return m; };
export async function poseReady() { try { return !(await missing(await caches.open(POSE_CACHE))).length; } catch { return false; } }
let getting = null;
/** Downloads body tracking once (about 24 MB). Later app updates do not download it again. */
export function getPose() {
  return getting ??= (async () => { const c = await caches.open(POSE_CACHE); for (const f of await missing(c)) await c.add(f); })().finally(() => { getting = null; });
}

// The body points that are kept, in this order. L and R are the golfer's own left and right.
const KEEP = { nose: 0, earL: 7, earR: 8, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28, heL: 29, heR: 30, toL: 31, toR: 32 };

let engine = null;
async function load() {
  if (engine) return engine;
  const { PoseLandmarker } = await import('./vendor/pose/vision_bundle.mjs');
  const at = f => new URL(DIR + f, document.baseURI).href;
  const model = new Uint8Array(await (await fetch(at('pose_landmarker_full.task'))).arrayBuffer());
  return engine = await PoseLandmarker.createFromOptions(
    { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') },
    { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1 });
}
export async function tracker() {
  const e = await load(), c = document.createElement('canvas'), r4 = n => Math.round(n * 1e4) / 1e4;
  /** Body points in one video frame as [x, y, confidence] from 0 to 1, or null when nobody is found. With grey, also the picture itself in grey, for finding the club. */
  return (v, t, grey) => {
    const s = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, c.width, c.height);
    const l = e.detect(c).landmarks[0];
    if (!l) return null;
    const p = {}; for (const [k, i] of Object.entries(KEEP)) p[k] = [r4(l[i].x), r4(l[i].y), Math.round((l[i].visibility ?? 1) * 100) / 100];
    if (!grey) return { t, p };
    const d = g.getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(c.width * c.height); for (let i = 0; i < o.length; i++) o[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    return { t, p, pic: { grey: o, W: c.width, H: c.height } };
  };
}
