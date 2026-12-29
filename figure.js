// A 3D mannequin that shows what a swing check means: the mistake next to the right position. Drawn with WebGL, without any library, so it works offline.
// Metres. x points from the golfer to the ball, y up, z away from the target. The golfer is right-handed.

/* ---------- vectors ---------- */
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), mul = (a, k) => a.map(v => v * k), unit = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u), rad = Math.PI / 180;
/** Middle joint of an arm or leg with bones p and q long, bent towards the hint. */
function joint(a, b, p, q, hint) {
  const d = sub(b, a), l = Math.min(len(d), (p + q) * 0.9995), u = unit(d), x = (l * l + p * p - q * q) / (2 * l), h = Math.sqrt(Math.max(0, p * p - x * x)), n = unit(sub(hint, mul(u, dot(hint, u))));
  return add(add(a, u, x), n, h);
}

/* ---------- poses ---------- */
// hip: how far the hips have moved. yaw and turn: hips and shoulders turned back, in degrees. bend: upper body forward. tilt: upper body away from the target. knee: how much the back hip lifts. aim: which way the club points.
const POSE = {
  address: { hip: [0, 0, 0], yaw: 0, bend: 35, tilt: 5, turn: 0, knee: 0, hands: [0.27, 0.79, -0.03], aim: [0.6, -0.76, 0] },
  back: { hip: [0, 0, 0.01], yaw: 28, bend: 35, tilt: 2, turn: 58, knee: 0.01, hands: [0.2, 1.1, 0.42], aim: [-0.25, 0.95, 0.2] },
  top: { hip: [0, -0.02, 0.02], yaw: 45, bend: 35, tilt: 0, turn: 92, knee: 0.02, hands: [0, 1.43, 0.36], aim: [-0.2, 0.12, -0.97] },
  down: { hip: [-0.02, -0.01, -0.06], yaw: 0, bend: 35, tilt: 8, turn: 42, knee: 0, hands: [0.16, 0.98, 0.3], aim: [-0.35, 0.75, 0.55] },
  impact: { hip: [-0.02, 0, -0.1], yaw: -38, bend: 35, tilt: 14, turn: -14, knee: -0.02, hands: [0.27, 0.8, -0.1], aim: [0.6, -0.77, 0.05] },
};
const blend = (a, b, u) => ({ hip: mix(a.hip, b.hip, u), hands: mix(a.hands, b.hands, u), aim: unit(mix(a.aim, b.aim, u)), ...Object.fromEntries(['yaw', 'bend', 'tilt', 'turn', 'knee'].map(k => [k, a[k] + (b[k] - a[k]) * u])) });
const WAY = { address: ['address'], top: ['address', 'back', 'top'], impact: ['address', 'back', 'top', 'down', 'impact'] }, SHARE = { address: [0], top: [0, 0.5, 1], impact: [0, 0.3, 0.62, 0.84, 1] };
/** The pose at u from 0 (address) to 1 (the moment the check looks at), with the mistake growing on the way there. */
function poseAt(moment, u, change, stops = SHARE[moment]) {
  const names = WAY[moment]; let i = 0; while (i < names.length - 2 && u > stops[i + 1]) i++;
  const p = names.length < 2 ? { ...POSE.address } : blend(POSE[names[i]], POSE[names[i + 1]], Math.min(1, Math.max(0, (u - stops[i]) / (stops[i + 1] - stops[i]))));
  if (change) { const k = moment === 'address' ? 1 : moment === 'impact' ? Math.max(0, (u - 0.5) / 0.5) : u; for (const [n, v] of Object.entries(change)) p[n] = Array.isArray(v) ? add(p[n], v, k) : p[n] + v * k; }
  return p;
}
/** Places of all joints for a pose. */
function body(p) {
  const hip = add([-0.12, 0.865, 0], p.hip), y = p.yaw * rad, side = [-Math.sin(y), 0, Math.cos(y)], b = p.bend * rad, t = p.tilt * rad;
  const up = unit([Math.sin(b), Math.cos(b) * Math.cos(t), Math.cos(b) * Math.sin(t)]), ahead = unit(sub([1, 0, 0], mul(up, up[0]))), out = cross(ahead, up), s = p.turn * rad, across = add(mul(out, Math.cos(s)), ahead, -Math.sin(s)), chest = cross(up, across);
  const J = { hip, up, side, across, chest, neck: add(hip, up, 0.5) };
  J.hipR = add(add(hip, side, 0.095), [0, p.knee, 0]); J.hipL = add(add(hip, side, -0.095), [0, -p.knee * 0.5, 0]);
  J.anR = [0, 0.085, 0.2]; J.anL = [0, 0.085, -0.2];
  for (const k of ['R', 'L']) J['kn' + k] = joint(J['hip' + k], J['an' + k], 0.42, 0.41, [1, 0, k === 'R' ? 0.12 : -0.12]);
  J.shR = add(add(J.neck, across, 0.18), up, -0.03); J.shL = add(add(J.neck, across, -0.18), up, -0.03);
  const look = unit(add(up, [0.35, 0, 0])); J.head = add(add(J.neck, up, 0.1), look, 0.13); J.look = look;
  const far = Math.max(len(sub(p.hands, J.shL)), len(sub(p.hands, J.shR)) * 0.98), grip = far > 0.57 ? add(J.neck, unit(sub(p.hands, J.neck)), len(sub(p.hands, J.neck)) * 0.57 / far) : p.hands;       // the hands can't be further away than the arms are long
  J.hdL = add(grip, p.aim, -0.03); J.hdR = add(grip, p.aim, 0.05); J.club = add(grip, p.aim, 0.95); J.grip = add(grip, p.aim, -0.1);
  J.elL = joint(J.shL, J.hdL, 0.3, 0.275, add([0, -1, 0], across, -0.6)); J.elR = joint(J.shR, J.hdR, 0.3, 0.275, add([0, -1, 0], across, 0.5));
  return J;
}

/* ---------- what each check means ---------- */
// low and high: what the mistake looks like (made larger, so it is easy to see) and a few words for it. good: words for the right position. paint: the part of the body to look at. guide: the line that shows the difference.
export const HELP = {
  bend: { moment: 'address', view: 'behind', paint: 'torso', guide: 'spine', what: 'How far your upper body leans over the ball before you start. Lean from the hips, like closing a car door with your backside, and keep your back straight.', good: 'Lean from the hips',
    low: { you: 'Too upright', change: { bend: -21, hands: [-0.1, 0.06, 0] } }, high: { you: 'Bent over too far', change: { bend: 20, hands: [0.05, -0.12, 0], hip: [-0.03, 0, 0] } } },
  posture: { moment: 'impact', view: 'behind', paint: 'torso', guide: 'spine', what: 'Whether you keep the same forward lean from the start until you hit the ball. If the lean changes, the club no longer comes back to the same height.', good: 'Same lean as at the start',
    low: { you: 'Standing up', change: { bend: -25, hip: [0.08, 0.02, 0], hands: [-0.04, 0.05, 0] } }, high: { you: 'Dipping down', change: { bend: 19, hip: [-0.03, -0.02, 0], hands: [0.02, -0.08, 0] } } },
  hips: { moment: 'impact', view: 'behind', paint: 'pelvis', guide: 'back', what: 'Whether your backside stays back when you hit the ball. Imagine a wall touching it at the start: it should still touch at impact.', good: 'Backside stays on the wall',
    low: { you: 'Hips move too far back', change: { hip: [-0.13, -0.03, 0], bend: 9 } }, high: { you: 'Hips move to the ball', change: { hip: [0.16, 0.02, 0], bend: -13, hands: [0.02, 0.04, 0] } } },
  knee: { moment: 'top', view: 'behind', paint: 'legR', guide: 'legR', what: 'How much your back knee (right knee) bends or straightens as you turn back. It should stay soft, or straighten only a little.', good: 'Knee stays soft',
    low: { you: 'Knee bends more', change: { knee: -0.1, hip: [0.02, -0.05, 0.03], yaw: -22 } }, high: { you: 'Leg goes straight', change: { knee: 0.05, hip: [0.03, 0.05, -0.02] } } },
  headUp: { moment: 'impact', view: 'behind', paint: 'head', guide: 'height', what: 'Whether your head stays at the same height from the start until you hit the ball. A little lower is fine.', good: 'Head stays level',
    low: { you: 'Head drops', change: { bend: 15, hip: [-0.02, -0.07, 0], hands: [0, -0.06, 0] } }, high: { you: 'Head lifts up', change: { bend: -21, hip: [0.05, 0.04, 0], hands: [-0.02, 0.06, 0] } } },
  headIn: { moment: 'impact', view: 'behind', paint: 'head', guide: 'column', what: 'Whether your head moves closer to the ball or further from it before you hit. It should stay over the same spot.', good: 'Head stays over one spot',
    low: { you: 'Head pulls away', change: { bend: -13, hip: [-0.1, -0.01, 0] } }, high: { you: 'Head moves to the ball', change: { bend: 13, hip: [0.07, 0, 0], hands: [0.03, -0.03, 0] } } },
  tempo: { moment: 'impact', view: 'front', paint: 'club', guide: 'none', what: 'How long your backswing takes compared with your downswing. Good players take about three times as long going back as coming down.', good: 'Slow back, then through: 3 to 1',
    low: { you: 'Backswing too quick', ratio: 1.3 }, high: { you: 'Backswing too slow', ratio: 7 } },
  shift: { moment: 'impact', view: 'front', paint: 'pelvis', guide: 'hipline', what: 'How far your hips have moved towards the target when you hit the ball. A small move forward puts your weight on the front foot.', good: 'Hips a little forward',
    low: { you: 'Weight stays back', change: { hip: [0, -0.01, 0.17], tilt: 8 } }, high: { you: 'Hips slide too far', change: { hip: [0, -0.03, -0.13], tilt: 8 } } },
  sway: { moment: 'top', view: 'front', paint: 'pelvis', guide: 'hipline', what: 'Whether your hips slide sideways when you swing back. They should turn on the spot, like standing inside a barrel.', good: 'Hips turn on the spot',
    high: { you: 'Hips slide sideways', change: { hip: [0, -0.02, 0.17], yaw: -25, tilt: -3 } } },
  tilt: { moment: 'impact', view: 'front', paint: 'torso', guide: 'spine', what: 'How much your upper body leans away from the target when you hit the ball. Your chest should be slightly behind your hips.', good: 'Chest slightly behind the hips',
    low: { you: 'Chest too far forward', change: { tilt: -23 } }, high: { you: 'Leaning back', change: { tilt: 17, hip: [0, 0, 0.05] } } },
  headSide: { moment: 'impact', view: 'front', paint: 'head', guide: 'column', what: 'Whether your head moves sideways, away from the target or towards it, before you hit the ball. It should stay close to where it started.', good: 'Head stays behind the ball',
    low: { you: 'Head moves back', change: { tilt: 14, hip: [0, 0, 0.12] } }, high: { you: 'Head moves forward', change: { tilt: -20, hip: [0, 0, -0.08] } } },
  arm: { moment: 'top', view: 'front', paint: 'armL', guide: 'armL', what: 'How straight your left arm is at the top of the backswing. It does not need to be stiff, only long.', good: 'Left arm stays long',
    high: { you: 'Left arm folds', change: { hands: [0.02, -0.12, -0.17], turn: -12, aim: [0.05, 0.25, 0.1] } } },
};

/* ---------- drawing ---------- */
const VS = 'attribute vec3 p,n;uniform mat4 V;uniform vec3 X,Y,Z,O,S;uniform float F;varying vec3 N,W;void main(){vec3 q=p*S;W=O+X*q.x+Y*q.y+Z*q.z;vec3 m=n/S;N=X*m.x+Y*m.y+Z*m.z;if(F>0.5){W.xz-=W.y*vec2(-.25,.35);W.y=.004;}gl_Position=V*vec4(W,1.);}';
const FS = 'precision highp float;varying vec3 N,W;uniform vec3 C,E;uniform float F;void main(){if(F>0.5){float d=length(W.xz-vec2(.2,0.));vec3 g=mix(vec3(.17,.25,.21),vec3(.071,.098,.086),smoothstep(.45,1.05,d));gl_FragColor=vec4(F>1.5?g:g*.55,1.);return;}vec3 n=normalize(N),v=normalize(E-W),l=normalize(vec3(.35,.8,.45));float k=max(dot(n,l),0.),r=pow(1.-max(dot(n,v),0.),3.),s=pow(max(dot(n,normalize(l+v)),0.),32.);vec3 c=C*(.34+.2*(n.y*.5+.5)+.62*k)+vec3(.22)*s+r*.16*(C+.25);gl_FragColor=vec4(c,1.);}';
/** A shape turned round the y axis from a list of [height, radius], from y = 0 to 1. */
function lathe(profile, round = 22) {
  const v = [], f = [], m = profile.length;
  profile.forEach(([y, r], i) => { const a = profile[Math.max(0, i - 1)], b = profile[Math.min(m - 1, i + 1)], dy = b[0] - a[0], dr = b[1] - a[1], l = Math.hypot(dy, dr) || 1; for (let k = 0; k <= round; k++) { const t = k / round * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); v.push(c * r, y, s * r, c * dy / l, -dr / l, s * dy / l); } });
  for (let i = 0; i < m - 1; i++) for (let k = 0; k < round; k++) { const a = i * (round + 1) + k, b = a + round + 1; f.push(a, b, a + 1, a + 1, b, b + 1); }
  return { v, f };
}
const arc = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n)), ball = arc(14, u => [-Math.cos(u * Math.PI), Math.max(1e-3, Math.sin(u * Math.PI))]);
const limb = (a, m, b) => arc(18, u => { const cap = Math.min(1, Math.sqrt(Math.max(0, 1 - (1 - Math.min(u, 1 - u) / 0.09) ** 2)) + (Math.min(u, 1 - u) >= 0.09 ? 1 : 0)), r = u < 0.35 ? a + (m - a) * Math.sin(u / 0.35 * Math.PI / 2) : m + (b - m) * (1 - Math.cos((u - 0.35) / 0.65 * Math.PI)) / 2; return [u, Math.max(1e-3, r * cap)]; });
const SHAPES = { ball, thigh: limb(0.075, 0.082, 0.052), shin: limb(0.05, 0.058, 0.036), upper: limb(0.046, 0.05, 0.038), fore: limb(0.038, 0.043, 0.027), neck: limb(0.045, 0.045, 0.045), rod: [[0, 1e-3], [0, 1], [1, 1], [1, 1e-3]],
  trunk: [[0, 1e-3], [0.01, 0.55], [0.05, 0.7], [0.2, 0.72], [0.45, 0.86], [0.7, 1], [0.84, 0.97], [0.93, 0.78], [0.98, 0.45], [1, 1e-3]] };

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), WOOD = hex('#d9c7a6'), KNOT = hex('#a88f68'), METAL = hex('#c3ccd2'), SHOE = hex('#eef2ef');
const look = (eye, at, fov, aspect) => {
  const f = unit(sub(at, eye)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), k = 1 / Math.tan(fov / 2), n = 0.3, z = 12, m = [r, u, mul(f, -1)].map(a => [...a, -dot(a, eye)]), c = [k / aspect, k];
  const rows = [m[0].map(v => v * c[0]), m[1].map(v => v * c[1]), m[2].map((v, i) => v * (z + n) / (n - z) + (i === 3 ? 2 * z * n / (n - z) : 0)), m[2].map(v => -v)];
  return Float32Array.from([0, 1, 2, 3].flatMap(i => rows.map(q => q[i])));
};

/**
 * Shows the mistake on the left and the right position on the right, moving from address to the moment that counts. id is the check, way is 'low' or 'high', value is the measured number (used for tempo).
 * Drag to turn both figures. Returns a function that stops it, or null when 3D is not possible here.
 */
export function showFigure(box, id, way, { value = null, still = false } = {}) {
  const help = HELP[id], bad = help[way], C = document.createElement('canvas'), L = document.createElement('canvas'), gl = C.getContext('webgl', { antialias: true }); if (!gl || !bad) return null;
  C.className = 'fig'; L.className = 'fig lines'; box.append(C, L);
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }, prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { C.remove(); L.remove(); return null; }
  gl.useProgram(prog); const U = Object.fromEntries([...'VXYZOSFCE'].map(k => [k, gl.getUniformLocation(prog, k)])), ap = gl.getAttribLocation(prog, 'p'), an = gl.getAttribLocation(prog, 'n'); gl.enableVertexAttribArray(ap); gl.enableVertexAttribArray(an); gl.enable(gl.DEPTH_TEST); gl.enable(gl.SCISSOR_TEST);
  const mesh = Object.fromEntries(Object.entries(SHAPES).map(([k, p]) => { const { v, f } = lathe(p), a = gl.createBuffer(), b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, a); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(f), gl.STATIC_DRAW); return [k, { a, b, n: f.length }]; }));
  const put = (shape, O, [X, Y, Z], S, colour, flat = 0) => {
    const m = mesh[shape]; gl.bindBuffer(gl.ARRAY_BUFFER, m.a); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 24, 12); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.b);
    for (const [k, v] of [['X', X], ['Y', Y], ['Z', Z], ['O', O], ['S', S], ['C', colour]]) gl.uniform3fv(U[k], v); gl.uniform1f(U.F, flat); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  };
  const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], along = (a, b, hint = [0, 0, 1]) => { const Y = unit(sub(b, a)), X = unit(cross(Y, Math.abs(dot(Y, hint)) > 0.95 ? [1, 0, 0] : hint)); return [X, Y, cross(X, Y)]; };
  const draw = (J, colour, flat) => {
    const is = k => help.paint === k ? colour : WOOD, bone = (s, a, b, c) => put(s, a, along(a, b), [1, len(sub(b, a)), 1], c, flat), dotAt = (a, r, c) => put('ball', a, AXES, [r, r, r], c, flat), chest = [J.across, J.up, J.chest], pel = [J.side, [0, 1, 0], cross(J.side, [0, 1, 0])];
    for (const s of ['R', 'L']) {
      const leg = is('leg' + s), arm = is('arm' + s), foot = J['an' + s]; bone('thigh', J['hip' + s], J['kn' + s], leg); bone('shin', J['kn' + s], foot, leg); bone('upper', J['sh' + s], J['el' + s], arm); bone('fore', J['el' + s], J['hd' + s], arm);
      dotAt(J['kn' + s], 0.054, leg === WOOD ? KNOT : leg); dotAt(J['el' + s], 0.04, arm === WOOD ? KNOT : arm); dotAt(J['sh' + s], 0.06, arm === WOOD ? KNOT : arm); dotAt(J['hd' + s], 0.041, WOOD); dotAt(foot, 0.042, KNOT);
      put('ball', add(foot, [0.075, -0.045, 0]), AXES, [0.135, 0.042, 0.052], SHOE, flat);
    }
    put('ball', add(J.hip, [0, 0.01, 0]), pel, [0.165, 0.105, 0.125], is('pelvis'), flat);
    put('trunk', add(J.hip, J.up, 0.05), chest, [0.185, 0.475, 0.118], is('torso'), flat);
    bone('neck', add(J.neck, J.up, -0.03), add(J.neck, J.up, 0.13), KNOT);
    const face = unit(sub([1, -0.35, 0], mul(J.look, dot([1, -0.35, 0], J.look)))), h = [cross(J.look, face), J.look, face]; put('ball', J.head, h, [0.083, 0.122, 0.1], is('head'), flat); put('ball', add(add(J.head, J.look, 0.045), face, 0.085), h, [0.07, 0.012, 0.075], SHOE, flat);       // the peak of a cap shows which way the golfer looks
    const c = along(J.grip, J.club), k = help.paint === 'club' ? colour : METAL; put('rod', J.grip, c, [0.012, 0.28, 0.012], hex('#2b3531'), flat); put('rod', J.grip, c, [0.007, len(sub(J.club, J.grip)), 0.007], k, flat); put('ball', add(J.club, [0.03, 0, 0]), AXES, [0.05, 0.034, 0.018], k, flat);
  };

  const D = Math.min(2.5, devicePixelRatio || 1), RED = '#ff7a68', GREEN = '#5fd38d', at = help.view === 'behind' ? [0.24, 0.82, 0] : [0.2, 0.82, 0]; let spin = (help.view === 'behind' ? 90 : 0) + (help.view === 'behind' ? -24 : 22), lift = 9, raf = 0, dead = false, t0 = performance.now();
  const g = L.getContext('2d'), start = body(POSE.address), trail = [[], []];
  const frame = now => {
    if (dead) return; const w = C.clientWidth, h = C.clientHeight; if (!w) { raf = requestAnimationFrame(frame); return; }
    if (C.width !== Math.round(w * D)) { C.width = L.width = Math.round(w * D); C.height = L.height = Math.round(h * D); }
    const s = (now - t0) / 1000, W = C.width / 2, H = C.height, aspect = W / H, dist = Math.max(3.4, 2.62 / aspect), a = spin * rad, e = lift * rad, eye = add(at, [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], dist), view = look(eye, at, 32 * rad, aspect);
    const tempo = id === 'tempo', T = tempo ? 5 : help.moment === 'address' ? 4 : help.moment === 'top' ? 5 : 5.6, c = still ? T * 0.6 : s % T, ease = u => u * u * (3 - 2 * u);
    gl.clearColor(0.071, 0.098, 0.086, 1); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, L.width, L.height);
    [bad, null].forEach((fault, side) => {
      let u; const go = help.moment === 'top' ? 1.5 : 2;
      if (tempo) { const r = fault ? (value > 0 ? value : fault.ratio) : 3, down = 0.45, back = Math.min(3.4, down * r), q = c - 0.4; u = q < 0 ? 0 : q < back ? 0.62 * ease(q / back) : 0.62 + 0.38 * Math.min(1, (q - back) / down) ** 1.5; } else if (help.moment === 'address') u = 1; else u = c < 0.5 ? 0 : c < 0.5 + go ? ease((c - 0.5) / go) : c > T - 0.5 ? 1 - ease((c - T + 0.5) / 0.5) : 1;
      const p = poseAt(help.moment, u, help.moment === 'address' && fault && !still ? Object.fromEntries(Object.entries(fault.change).map(([k, v]) => { const q = ease(Math.min(1, Math.max(0, c < 3.4 ? (c - 0.4) / 0.8 : (4 - c) / 0.6))); return [k, Array.isArray(v) ? mul(v, q) : v * q]; })) : fault?.change), J = body(p), ink = fault ? RED : GREEN, x = side * W;
      gl.viewport(x, 0, W, H); gl.scissor(x, 0, W, H); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(U.V, false, view); gl.uniform3fv(U.E, eye);
      put('rod', [0.2, -0.001, 0], AXES, [1.05, 0.001, 1.05], WOOD, 2); draw(J, hex(ink), 1); gl.clear(gl.DEPTH_BUFFER_BIT); draw(J, hex(ink), 0); if (help.moment !== 'impact' || u < 0.99) put('ball', [0.87, 0.022, -0.03], AXES, [0.022, 0.022, 0.022], [1, 1, 1]);
      // Guide lines on top: white shows the start, colour shows now.
      const P = q => { const r = [0, 1, 3].map(i => view[i] * q[0] + view[4 + i] * q[1] + view[8 + i] * q[2] + view[12 + i]); return [x + (r[0] / r[2] * 0.5 + 0.5) * W, (0.5 - r[1] / r[2] * 0.5) * H]; };
      const line = (pts, col, dash) => { g.setLineDash(dash ? [5 * D, 5 * D] : []); g.lineWidth = (dash ? 1.6 : 2.6) * D; g.strokeStyle = col; g.lineCap = 'round'; g.beginPath(); pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...P(q))); g.stroke(); };
      const right = unit(cross(sub(at, eye), [0, 1, 0])), reach = (q, k) => [add(q, right, -k), add(q, right, k)], G = help.guide; g.save(); g.beginPath(); g.rect(x, 0, W, H); g.clip();
      const spine = (K, k = 0.95) => [K.hip, add(K.hip, K.up, k)], top = q => add(q.head, [0, 0.125, 0]);
      if (G === 'spine') { line(id === 'bend' ? [J.hip, add(J.hip, [0, 0.8, 0])] : id === 'tilt' ? [J.hip, add(J.hip, [0, 0.85, 0])] : spine(start), '#ffffffcc', true); line(spine(J), ink); }
      if (G === 'height') { line(reach(top(start), 0.42), '#ffffffcc', true); line(reach(top(J), 0.2), ink); }
      if (G === 'column') { line([[start.head[0], 0.02, start.head[2]], [start.head[0], 1.75, start.head[2]]], '#ffffffcc', true); const b = [J.head[0], 1.69, J.head[2]]; line([[start.head[0], 1.69, start.head[2]], b], ink); }
      if (G === 'back') { const X = start.hip[0] - 0.135, now = J.hip[0] - 0.135; line([[X, 0.02, 0], [X, 1.35, 0]], '#ffffffcc', true); line([[X, J.hip[1], 0], [now, J.hip[1], 0]], ink); }
      if (G === 'hipline') { line([[0, 0.02, start.hip[2]], [0, 1.2, start.hip[2]]], '#ffffffcc', true); line([[0, J.hip[1], start.hip[2]], [0, J.hip[1], J.hip[2]]], ink); }
      if (G === 'legR') line([J.hipR, J.knR, J.anR], ink); if (G === 'armL') line([J.shL, J.elL, J.hdL], ink);
      if (tempo) { const q = trail[side]; if (u <= 0.001) q.length = 0; else if (!q.length || u !== q.at(-1)[1]) q.push([J.club, u]); for (let i = 1; i < q.length; i++) line([q[i - 1][0], q[i][0]], q[i][1] <= 0.62 ? '#4db8ff' : '#ff7a1f'); }
      g.restore();
    });
    if (!still) raf = requestAnimationFrame(frame);
  };
  // Drag sideways to turn, up and down still scrolls the page.
  let from = null; L.onpointerdown = e => { from = [e.clientX, spin]; L.setPointerCapture(e.pointerId); }; L.onpointermove = e => { if (from) { spin = from[1] + (e.clientX - from[0]) * 0.6; if (still) frame(t0); } }; L.onpointerup = L.onpointercancel = () => { from = null; };
  raf = requestAnimationFrame(frame);
  return () => { dead = true; cancelAnimationFrame(raf); gl.getExtension('WEBGL_lose_context')?.loseContext(); C.remove(); L.remove(); };
}
