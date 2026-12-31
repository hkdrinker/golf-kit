import { METRICS, readPdf, stats, shotCount } from './trackman.js';
import { DEFAULT_TARGETS, FIXES, analyse, buildPlan, kind, targetFor } from './coach.js';
import { nameFor, sessionNote, roundNote, videoNote, puttNote, launchNote } from './vault.js';
import { metro, start as metroStart, stop as metroStop, setVolume, clampBpm, MIN, MAX } from './metronome.js';
import { APP, ANALYSIS, ANGLES, LEVEL, PHASES, findPhases, closeUp, analyseSwing, checkText, valueText, drawBody, drawPanel, PANEL, drawReport, steady, handAt, clubSeen } from './swing.js';
import { findStrike, followClub } from './club.js';
import { HELP, showFigure } from './figure.js';
import { POSE_CACHE, poseReady, getPose, tracker } from './pose.js';
import { traceShot, guessSlow, buildCurve, drawTrace, drawBanner } from './tracer.js';
import { guide } from './guide.js';
import { puttLive, shotLive, PUTT, LAUNCH, HIDDEN, callText } from './puttlive.js';
import { say } from './voice.js';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const p2 = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const today = () => isoDay(new Date());
const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const fd = s => { const [y, m, d] = String(s).split('-'); return MON[m - 1] ? `${d}-${MON[m - 1]}-${y.slice(2)}` : 'No date'; };
const fmt = (k, v) => v == null ? '–' : k === 'spin' ? Math.round(v).toLocaleString('en-GB') : v.toFixed(METRICS[k]?.dp ?? 1);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const wait = ms => new Promise(r => setTimeout(r, ms));
const CLUBS = ['Driver', '3W', '5W', '5H', '5i', '6i', '7i', '8i', '9i', 'PW', '56W', '60W'];
const options = (list, v) => list.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => e.hidden = true, 3200); }
/** Two taps to delete, so nothing disappears by accident. */
function confirmTap(btn, label) {
  if (btn.dataset.sure) return true;
  const old = btn.textContent; btn.dataset.sure = 1; btn.textContent = label;
  setTimeout(() => { delete btn.dataset.sure; btn.textContent = old; }, 4000);
  return false;
}

/* ---------- storage on this phone ---------- */
let dbp;
const open = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('golf-kit', 1);
  r.onupgradeneeded = () => { for (const s of ['sessions', 'videos', 'files', 'rounds', 'kv']) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function tx(stores, mode, fn) {
  const t = (await open()).transaction(stores, mode);
  const q = fn(t);
  return new Promise((ok, no) => { t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || new Error('Storage failed')); });
}
const all = s => tx([s], 'readonly', t => t.objectStore(s).getAll());
const get = (s, id) => tx([s], 'readonly', t => t.objectStore(s).get(id));
const put = (s, v) => tx([s], 'readwrite', t => t.objectStore(s).put(v));
const del = (stores, id) => tx(stores, 'readwrite', t => { stores.forEach(s => t.objectStore(s).delete(id)); });

const S = { sessions: [], videos: [], rounds: [], putts: [], putt: { calls: ['roll', 'line'], voice: true, ready: true, brief: false, long: 'm', speed: 'm/s', dist: 2 }, live: [], launch: { calls: ['carry', 'speed', 'dir'], voice: true, ready: true, brief: false, long: 'm', speed: 'mph', dist: 0.94, club: '7i', beside: false }, targets: { ...DEFAULT_TARGETS }, plan: { type: 'sim', focus: '' } };
async function load() {
  [S.sessions, S.videos, S.rounds] = await Promise.all([all('sessions'), all('videos'), all('rounds')]);
  const byDate = (a, b) => (b.date + b.id).localeCompare(a.date + a.id);
  S.sessions.sort(byDate); S.videos.sort(byDate); S.rounds.sort(byDate);
  Object.assign(S.targets, (await get('kv', 'targets'))?.v);
  Object.assign(S.plan, (await get('kv', 'plan'))?.v);
  S.putts = (await all('kv')).filter(r => r.id.startsWith('putts-')).sort((a, b) => b.id.localeCompare(a.id)); Object.assign(S.putt, (await get('kv', 'putt-set'))?.v);
  S.live = (await all('kv')).filter(r => r.id.startsWith('launch-2')).sort((a, b) => b.id.localeCompare(a.id)); Object.assign(S.launch, (await get('kv', 'launch-set'))?.v); if (!S.launch.other) S.launch.calls = S.launch.calls.filter(k => !HIDDEN[S.launch.beside ? 'side' : 'behind'].includes(k));
  S.height = (await get('kv', 'height'))?.v || null;
  const m = (await get('kv', 'metro'))?.v;
  if (m && !metro.playing) { metro.bpm = clampBpm(+m.bpm || 72); metro.group = +m.group || 1; metro.volume = m.volume ?? 0.8; S.step = +m.step || 1; S.unit = m.unit || 'bpm'; }
}
const issuesNow = () => analyse(S.sessions[0], S.targets);
const hasDriver = () => S.sessions.some(s => s.clubs.some(c => kind(c.club) === 'driver'));

/* ---------- screens ---------- */
const TABS = [['plan', 'Plan'], ['shots', 'Shots'], ['swings', 'Swings'], ['tracer', 'Tracer'], ['launch', 'Launch'], ['putt', 'Putting'], ['tempo', 'Tempo']];
let leave = null, turn = 0;
async function route() {
  const me = ++turn;
  leave?.(); leave = null;
  const [name, id] = (location.hash.slice(1) || 'plan').split('/');
  const tab = { video: 'swings', trace: 'tracer', session: 'shots', manual: 'shots', vault: 'shots' }[name] || name;
  $('#nav').innerHTML = TABS.map(([k, n]) => `<a href="#${k}"${k === tab ? ' aria-current="page"' : ''}>${n}</a>`).join('');
  const screens = { plan: planScreen, shots: shotsScreen, session: sessionScreen, manual: manualScreen, swings: () => libraryScreen('swing'), tracer: () => libraryScreen('shot'), video: videoScreen, trace: traceScreen, settings: settingsScreen, vault: vaultScreen, tempo: tempoScreen, putt: puttScreen, launch: launchScreen };
  await (screens[name] || planScreen)(id, () => me === turn);
  if (me === turn) scrollTo(0, 0);
}
const head = (title, back) => { $('#top').innerHTML = `${back ? `<a class="btn" href="#${back}" aria-label="Back">Back</a>` : ''}<h1>${esc(title)}</h1>${back ? '' : '<a class="btn" href="#settings">Settings</a>'}`; $('#top').style.fontSize = ''; document.querySelectorAll('#top .btn').forEach(b => b.style.textDecoration = 'none'); };

/* ---------- plan ---------- */
let clock = JSON.parse(localStorage.getItem('clock') || 'null') || { i: 0, left: null, end: 0, key: '' };
const keepClock = () => localStorage.setItem('clock', JSON.stringify(clock));
let wake = null;
const stayAwake = async on => { try { if (on) wake = await navigator.wakeLock?.request('screen'); else if (!metro.playing) { await wake?.release(); wake = null; } } catch { /* optional */ } };

function planScreen() {
  head('Next session');
  const issues = issuesNow(), last = S.sessions[0], top = issues[0];
  const clubs = last?.clubs || [];
  const auto = top?.clubs.find(c => c.n >= 5) || top?.clubs[0];
  const focus = clubs.find(c => c.club === S.plan.focus) || clubs.find(c => c.club === auto?.club);
  const plan = buildPlan({ type: S.plan.type, issues, focusClub: focus?.club, focusName: focus?.name, hasDriver: hasDriver() });
  const key = `${S.plan.type}|${focus?.club}|${top?.fix}`;
  if (clock.key !== key) clock = { i: 0, left: null, end: 0, key };
  clock.i = Math.min(clock.i, plan.blocks.length - 1);
  clock.left ??= plan.blocks[clock.i].m * 60;
  const lead = top?.clubs[0];
  const inSafari = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
  main.innerHTML = `${inSafari ? '<div class="empty" style="margin:0 0 14px"><h3>Put this on your Home Screen first</h3><p style="margin-top:6px">Tap Share, then Add to Home Screen, and open Golf Kit from its icon. Add your data there, because Safari and the icon can keep separate copies.</p></div>' : ''}
  <div class="seg" role="group" aria-label="Session type">${[['sim', 'Simulator'], ['range', 'Range'], ['course', 'Course']].map(([k, n]) => `<button data-type="${k}" aria-pressed="${S.plan.type === k}">${n}</button>`).join('')}</div>
  <section class="focus">${last ? `
    <span class="k">Main thing to fix, from ${fd(last.date)}</span><h2>${esc(plan.fix.title)}</h2>
    <p>${esc(plan.fix.why)}</p>
    ${lead ? `<p>Furthest off: ${esc(lead.name)}, ${lead.metric === 'sd' ? `carry spread ±${lead.value.toFixed(0)} m (target ±${targetFor(lead.club, 'sd', S.targets)[1]} m)` : `${METRICS[lead.metric].name.toLowerCase()} ${lead.value > 0 ? '+' : ''}${lead.value.toFixed(1)}° (target ${targetFor(lead.club, lead.metric, S.targets).join('° to ')}°)`}.</p>` : '<p>Every club is inside its targets. Work on the same strike every time.</p>'}
    <p class="say">Think: “${esc(plan.fix.thought)}”</p>` : `
    <h2>Start with your shot data</h2><p>Import a Trackman report and this plan will build itself around what your shots show. Until then it uses a general strike session.</p>`}
  </section>
  ${last ? '' : '<p style="margin-top:12px"><a class="btn go" href="#shots" style="text-decoration:none">Add shot data</a></p>'}
  ${S.plan.type !== 'course' && clubs.length ? `<label style="margin-top:14px">Focus club<select id="focus">${clubs.map(c => `<option value="${esc(c.club)}"${c === focus ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
  <h2>${esc(plan.title)}</h2>
  <div class="timer"><b id="time" role="timer"></b><button class="go" id="run"></button><button id="next">Next</button></div>
  <ol class="blocks" id="blocks">${plan.blocks.map(b => `<li><span class="m">${b.m} min</span><div><h3>${esc(b.t)}</h3><p>${esc(b.d)}</p></div></li>`).join('')}</ol>
  <button class="txt" id="reset">Restart timer</button>
  ${plan.notes.length ? `<h2>On the course</h2>${plan.notes.map(n => `<div class="item"><h3>${esc(n.t)}</h3><p>${esc(n.d)}</p></div>`).join('')}` : ''}
  ${issues.length > 1 && S.plan.type !== 'course' ? `<h2>Later</h2><p class="mute">One change at a time. These come next:</p>${issues.slice(1, 4).map(i => `<div class="item"><h3>${esc(FIXES[i.fix].title)}</h3><p class="mute">${i.clubs.map(c => esc(c.name)).join(', ')}</p></div>`).join('')}` : ''}
  ${S.plan.type === 'course' ? roundsHtml() : ''}
  <p class="mute" style="margin-top:24px">These are general drills for a right-handed golfer. Stop if anything hurts, and check big swing changes with a teaching pro.</p>`;

  const paint = () => {
    let l = clock.end ? Math.max(0, Math.ceil((clock.end - Date.now()) / 1000)) : clock.left;
    if (clock.end && !l) { clock.end = 0; clock.left = 0; keepClock(); stayAwake(false); toast('Time is up. Tap Next when you are ready.'); }
    $('#time').textContent = `${Math.floor(l / 60)}:${p2(l % 60)}`;
    $('#run').textContent = clock.end ? 'Pause' : 'Start';
    $('#next').disabled = clock.i >= plan.blocks.length - 1;
    [...$('#blocks').children].forEach((li, i) => { li.className = i < clock.i ? 'done' : i === clock.i ? 'on' : ''; });
  };
  const go = i => { clock.i = i; clock.left = plan.blocks[i].m * 60; if (clock.end) clock.end = Date.now() + clock.left * 1000; keepClock(); paint(); };
  $('#run').onclick = () => {
    if (clock.end) { clock.left = Math.max(0, Math.ceil((clock.end - Date.now()) / 1000)); clock.end = 0; stayAwake(false); }
    else { if (!clock.left) clock.left = plan.blocks[clock.i].m * 60; clock.end = Date.now() + clock.left * 1000; stayAwake(true); }
    keepClock(); paint();
  };
  $('#next').onclick = () => go(clock.i + 1);
  $('#reset').onclick = () => { clock.end = 0; go(0); stayAwake(false); };
  const save = async () => { await put('kv', { id: 'plan', v: S.plan }); planScreen(); };
  main.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { S.plan.type = b.dataset.type; save(); });
  if ($('#focus')) $('#focus').onchange = e => { S.plan.focus = e.target.value; save(); };
  if (S.plan.type === 'course') wireRounds();
  paint();
  leave?.();
  const iv = setInterval(paint, 500); leave = () => clearInterval(iv);
}

const ROUND = [['holes', 'Holes'], ['score', 'Score'], ['fairways', 'Fairways hit'], ['greens', 'Greens hit'], ['putts', 'Putts'], ['penalties', 'Penalties']];
const roundsHtml = () => `<h2>Rounds</h2><form id="round" class="stack"><div class="g2"><label>Date<input type="date" name="date" value="${today()}" required></label><label>Course<input name="course"></label></div>
  <div class="g3">${ROUND.map(([k, n]) => `<label>${n}<input name="${k}" inputmode="numeric" pattern="[0-9]*"${k === 'holes' ? ' value="18"' : ''}></label>`).join('')}</div>
  <label>What cost you the most shots?<textarea name="note" rows="2"></textarea></label><button class="go">Save round</button></form>
  ${S.rounds.map(r => `<div class="item"><div class="row"><h3 class="grow">${fd(r.date)}${r.course ? ', ' + esc(r.course) : ''}</h3><button class="txt bad" data-delround="${r.id}">Delete</button></div><p class="mute">${ROUND.filter(([k]) => r[k] != null).map(([k, n]) => `${n} ${r[k]}`).join(', ')}</p>${r.note ? `<p>${esc(r.note)}</p>` : ''}</div>`).join('')}`;
function wireRounds() {
  $('#round').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), r = { id: uid(), date: f.get('date') || today(), course: f.get('course').trim(), note: f.get('note').trim() };
    for (const [k] of ROUND) { const v = f.get(k).trim(); r[k] = /^\d+$/.test(v) ? +v : null; }
    if (r.score == null && !r.note) return toast('Enter a score or a note first.');
    await put('rounds', r); await load(); planScreen(); toast('Round saved on this phone.');
  };
  main.querySelectorAll('[data-delround]').forEach(b => b.onclick = async () => { if (!confirmTap(b, 'Tap again to delete')) return; await del(['rounds'], b.dataset.delround); await load(); planScreen(); });
}

/* ---------- shots ---------- */
let view = { club: '', metric: 'path' };
function clubTable(s) {
  const cell = (c, k, v, text) => { const t = targetFor(c.club, k, S.targets); const off = v != null && t && (v < t[0] || v > t[1]); return `<td>${off ? `<span class="off">${text} ▲</span>` : text}</td>`; };
  return `<table><thead><tr><th>Club</th><th>Shots</th><th>Carry m</th><th>Spread ± m</th><th>Path °</th><th>Face to path °</th></tr></thead><tbody>${s.clubs.map(c => { const q = stats(c); return `<tr><td>${esc(c.name)}</td><td>${shotCount(c)}</td><td>${fmt('carry', q.carry?.avg)}</td>${cell(c, 'sd', q.carry?.sd, q.carry?.sd == null ? '–' : q.carry.sd.toFixed(0))}${cell(c, 'path', q.path?.avg, fmt('path', q.path?.avg))}${cell(c, 'ftp', q.ftp?.avg, fmt('ftp', q.ftp?.avg))}</tr>`; }).join('')}</tbody></table><p class="mute" style="margin-top:8px">▲ outside your target. Spread is the standard deviation, the same as Consistency in Trackman.</p>`;
}
function shotsScreen() {
  head('Shots');
  const names = [...new Map(S.sessions.flatMap(s => s.clubs.map(c => [c.club, c.name])))];
  if (!names.some(([k]) => k === view.club)) view.club = names[0]?.[0] || '';
  const last = S.sessions[0];
  main.innerHTML = `<div class="stack"><label class="btn go">Import Trackman PDF<input type="file" id="pdf" accept="application/pdf,.pdf"></label><a class="btn" href="#manual" style="text-decoration:none">Type in averages</a><a class="btn" href="#vault" style="text-decoration:none">Save to vault${unsaved().length ? `, ${unsaved().length} new` : ''}</a></div>
  ${last ? `<h2>${fd(last.date)}</h2>${clubTable(last)}
    <h2>Every shot over time</h2><div class="g2"><label>Club<select id="vc">${names.map(([k, n]) => `<option value="${esc(k)}"${k === view.club ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    <label>Number<select id="vm">${Object.entries(METRICS).map(([k, m]) => `<option value="${k}"${k === view.metric ? ' selected' : ''}>${m.name}</option>`).join('')}</select></label></div>
    <svg class="chart" id="chart" role="img"></svg><p class="mute" id="tip" aria-live="polite"></p>
    <h2>Sessions</h2>${S.sessions.map(s => `<div class="item"><a class="row" href="#session/${s.id}" style="color:inherit;text-decoration:none"><span class="grow"><b>${fd(s.date)}</b><br><span class="mute">${s.clubs.map(c => `${esc(c.name)} ${shotCount(c)}`).join(', ')}</span></span><span aria-hidden="true">Open</span></a></div>`).join('')}`
    : `<div class="empty"><h3>No shots yet</h3><p style="margin-top:6px">In Trackman, save the session report as a PDF and keep it in the Files app. Then import it here. The app reads every club and shot on your phone.</p></div>`}`;
  $('#pdf').onchange = e => importPdf(e.target.files[0]);
  if (!last) return;
  $('#vc').onchange = e => { view.club = e.target.value; chart(); };
  $('#vm').onchange = e => { view.metric = e.target.value; chart(); };
  chart();
}
function chart() {
  const svg = $('#chart'), W = svg.clientWidth, H = 230, m = METRICS[view.metric], L = 44, R = 14, T = 14, B = 28;
  const ses = [...S.sessions].reverse().map(s => ({ s, c: s.clubs.find(c => c.club === view.club) })).filter(x => x.c).map(x => ({ ...x, q: stats(x.c)[view.metric], v: (x.c.shots || []).map(k => k[view.metric]).filter(Number.isFinite) })).filter(x => x.q).slice(-12);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!ses.length) { svg.innerHTML = `<text x="0" y="30">No ${esc(m.name.toLowerCase())} readings for this club.</text>`; $('#tip').textContent = ''; return; }
  const t = targetFor(view.club, view.metric, S.targets);
  const vals = ses.flatMap(x => [...x.v, x.q.avg]).concat(t || []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const raw = (hi - lo || 1) / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * p).find(k => k >= raw);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (hi === lo) hi += step;
  const X = i => L + (W - L - R) * (i + 0.5) / ses.length, Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B), jit = Math.min(26, (W - L - R) / ses.length * 0.28);
  const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const dp = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const every = Math.ceil(ses.length / Math.max(1, Math.floor((W - L - R) / 78)));
  svg.innerHTML = (t ? `<rect x="${L}" width="${W - L - R}" y="${Y(Math.min(hi, t[1]))}" height="${Math.max(0, Y(Math.max(lo, t[0])) - Y(Math.min(hi, t[1])))}" fill="#e3efe6"/>` : '')
    + ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#d5ddd8"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v.toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp })}</text>`).join('')
    + (ses.length > 1 ? `<polyline fill="none" stroke="#12201a" stroke-width="2" points="${ses.map((x, i) => `${X(i)},${Y(x.q.avg)}`).join(' ')}"/>` : '')
    + ses.map((x, i) => x.v.map((v, j) => `<circle cx="${X(i) + (((j * 7) % 11) / 10 - 0.5) * 2 * jit}" cy="${Y(v)}" r="4" fill="#2a78d6" fill-opacity=".55"/>`).join('')
      + `<line x1="${X(i) - jit - 5}" x2="${X(i) + jit + 5}" y1="${Y(x.q.avg)}" y2="${Y(x.q.avg)}" stroke="#12201a" stroke-width="3"/>`
      + (i % every === 0 ? `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${fd(x.s.date)}</text>` : '')
      + `<rect data-i="${i}" x="${X(i) - (W - L - R) / ses.length / 2}" width="${(W - L - R) / ses.length}" y="0" height="${H}" fill="transparent"/>`).join('');
  const tell = i => { const x = ses[i]; $('#tip').textContent = `${fd(x.s.date)}: average ${fmt(view.metric, x.q.avg)}${m.unit === '°' ? '°' : m.unit && ' ' + m.unit}${x.q.sd != null ? `, spread ±${fmt(view.metric, x.q.sd)}` : ''}, ${x.q.n} shots.${t ? ` Green band: target ${t[0]} to ${t[1]}${m.unit}.` : ''}`; };
  svg.setAttribute('aria-label', `${m.name} by session`);
  svg.querySelectorAll('[data-i]').forEach(r => r.addEventListener('pointerdown', () => tell(+r.dataset.i)));
  tell(ses.length - 1);
}
async function importPdf(file) {
  if (!file) return;
  toast('Reading the report…');
  let r;
  try { r = await readPdf(file); } catch (e) { console.error(e); return toast('That file could not be read as a PDF.'); }
  if (!r.clubs.length) return toast('No shot table found in this PDF. You can type in averages instead.');
  await reviewImport(r);
}
async function reviewImport(r) {
  $('#toast').hidden = true;
  head('Check import', 'shots');
  const n = r.clubs.reduce((a, c) => a + c.shots.length, 0);
  const sig = s => s.clubs.map(c => c.club + shotCount(c) + (stats(c).carry?.avg ?? 0).toFixed(2)).join('|');
  const draft = { id: uid(), date: r.date || today(), clubs: r.clubs };
  const same = S.sessions.some(s => s.date === draft.date && sig(s) === sig(draft));
  main.innerHTML = `<p><b>${n} shots, ${r.clubs.length} clubs.</b> ${r.warnings.length ? 'Some numbers need a look:' : 'The averages match the ones printed in the report.'}</p>
  ${r.warnings.map(w => `<p class="bad">${esc(w)}</p>`).join('')}${same ? '<p class="bad">You have already imported this report.</p>' : ''}
  <label>Session date<input type="date" id="d" value="${draft.date}"></label><div style="margin-top:16px">${clubTable(draft)}</div>
  <div class="row" style="margin-top:16px"><button class="go grow" id="ok">${same ? 'Save a second copy' : 'Save session'}</button><a class="btn" href="#shots" style="text-decoration:none" id="no">Cancel</a></div>`;
  $('#no').onclick = e => { e.preventDefault(); route(); };
  $('#top a').onclick = e => { e.preventDefault(); route(); };
  $('#ok').onclick = async () => { draft.date = $('#d').value || draft.date; await put('sessions', draft); await load(); route(); toast('Session saved on this phone.'); };
}
function sessionScreen(id) {
  const s = S.sessions.find(x => x.id === id);
  if (!s) return location.replace('#shots');
  head(fd(s.date), 'shots');
  main.innerHTML = `${clubTable(s)}${s.clubs.map(c => { const q = stats(c), ks = Object.keys(METRICS).filter(k => q[k]); return `<h2>${esc(c.name)}</h2><table><thead><tr><th>Number</th><th>Average</th><th>Spread ±</th></tr></thead><tbody>${ks.map(k => `<tr><td>${METRICS[k].name}${METRICS[k].unit ? ` (${METRICS[k].unit})` : ''}</td><td>${fmt(k, q[k].avg)}</td><td>${q[k].sd == null ? '–' : fmt(k, q[k].sd)}</td></tr>`).join('')}</tbody></table>`; }).join('')}
  <p style="margin-top:24px"><button class="bad" id="del">Delete session</button></p>`;
  $('#del').onclick = async e => { if (!confirmTap(e.target, 'Tap again to delete')) return; await del(['sessions'], id); await load(); location.hash = 'shots'; };
}
const MANUAL = ['carry', 'path', 'ftp', 'attack', 'speed', 'smash', 'face', 'loft', 'launch', 'spin'];
function manualScreen() {
  head('Type in averages', 'shots');
  main.innerHTML = `<form id="f" class="stack"><div class="g3"><label>Date<input type="date" name="date" value="${today()}"></label><label>Club<select name="club">${options(CLUBS, 'Driver')}</select></label><label>Shots<input name="n" inputmode="numeric" required></label></div>
  <div class="g2">${MANUAL.map(k => `<label>${METRICS[k].name}${METRICS[k].unit ? `, ${METRICS[k].unit}` : ''}<input name="${k}" inputmode="text" autocomplete="off"></label>`).join('')}<label>Carry spread, ± m<input name="sd" inputmode="decimal"></label></div>
  <p class="mute">Use a minus sign for left or downward values, for example -5.6. Clubs with the same date are kept in one session.</p><button class="go">Save</button></form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), num = k => { const v = String(f.get(k)).trim().replace(/[−–]/, '-').replace(',', '.'); return v === '' ? null : Number(v); };
    const n = num('n'), sd = num('sd'), v = {};
    for (const k of MANUAL) { const x = num(k); if (x == null) continue; if (!Number.isFinite(x)) return toast(`Check ${METRICS[k].name.toLowerCase()}.`); v[k] = x; }
    if (!Number.isInteger(n) || n < 1) return toast('Enter how many shots.');
    if (sd != null && !(sd >= 0)) return toast('Check carry spread.');
    if (!Object.keys(v).length) return toast('Enter at least one number.');
    const date = f.get('date') || today(), club = f.get('club');
    const s = S.sessions.find(x => x.date === date && x.manual) || { id: uid(), date, manual: true, clubs: [] };
    s.clubs = s.clubs.filter(c => c.club !== club).concat({ club, name: club, n, manual: v, manualSd: sd });
    await put('sessions', s); await load(); location.hash = 'shots'; toast('Saved on this phone.');
  };
}

/* ---------- video library ---------- */
function libraryScreen(type) {
  const swing = type === 'swing';
  head(swing ? 'Swings' : 'Shot tracer');
  const list = S.videos.filter(v => v.type === type);
  main.innerHTML = `<label class="btn go" style="width:100%">${swing ? 'Add swing videos' : 'Add a shot video'}<input type="file" id="add" accept="video/*"${swing ? ' multiple' : ''}></label>
  <div id="busy" hidden><p class="mute" style="margin:12px 0 6px">Saving to this phone…</p></div>
  ${list.length ? `<div class="lib">${list.map(v => `<a href="#${swing ? 'video' : 'trace'}/${v.id}"><span class="th" style="${v.thumb ? `background-image:url(${v.thumb})` : ''}"></span><b>${esc(v.club)}${swing ? ', ' + esc(ANGLES[v.angle].name.toLowerCase()) : ''}</b><span class="mute">${fd(v.date)}${swing && v.pose ? ', analysed' : ''}${!swing && v.trace?.saved ? ', traced' : ''}</span></a>`).join('')}</div>` : ''}
  <div class="empty"><h3>${swing ? 'How to film a swing' : 'How to film a shot'}</h3><p style="margin-top:6px">${swing
    ? 'Film with the iPhone Camera app in Slo-mo first, then tap Add swing videos and choose Photo Library. Do not use Take Video in that menu: iPhone only films at normal speed there. Put the phone on a tripod at hand height, with your whole body and the club in view. Stand it behind the ball looking at the target, or facing the ball looking at your chest. You choose which one after adding the video.'
    : 'Use the normal Video mode at 60 frames a second, on a tripod that does not move. Stand the phone behind the ball, looking at the target, with plenty of sky in view. Use a white ball. Keep filming until the ball lands.'}</p></div>`;
  $('#add').onchange = async e => {
    const files = [...e.target.files]; if (!files.length) return;
    $('#busy').hidden = false; let id;
    for (const f of files) {
      try { id = await saveVideo(f, type); }
      catch (x) { console.error(x); toast(x?.name === 'QuotaExceededError' ? 'Not enough space on the phone for this video.' : 'This video could not be saved.'); }
    }
    await load();
    if (id && files.length === 1) location.hash = `${swing ? 'video' : 'trace'}/${id}`; else route();
  };
}
async function saveVideo(file, type) {
  navigator.storage?.persist?.();
  const id = uid(), date = file.lastModified ? isoDay(new Date(file.lastModified)) : today();
  const thumb = await makeThumb(file);
  await tx(['videos', 'files'], 'readwrite', t => {
    t.objectStore('files').put({ id, blob: file, name: file.name || 'video.mov' });
    t.objectStore('videos').put({ id, type, date, club: '7i', angle: 'Down the line', note: '', marks: {}, shapes: [], trace: {}, thumb });
  });
  return id;
}
async function makeThumb(file) {
  const v = document.createElement('video'), url = URL.createObjectURL(file);
  try {
    v.muted = v.playsInline = true; v.preload = 'auto'; const seen = once(v, 'loadeddata', 6000); v.src = url; v.load();
    const primed = prime(v); await seen; await Promise.race([primed, wait(1500)]); v.pause();
    await seekTo(v, Math.min(0.2, v.duration / 2 || 0));
    const c = document.createElement('canvas'), s = 360 / Math.max(v.videoWidth, v.videoHeight);
    c.width = v.videoWidth * s; c.height = v.videoHeight * s;
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return ''; } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
/** iPhone may not load a frame until the video has been told to play once. */
const prime = async v => { try { await v.play(); v.pause(); } catch { /* the first tap on Play will do it */ } };
const once = (el, ev, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(ev + ' timed out')), ms); el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true }); });
/** Middle of the video frame that is on screen now. While playing, currentTime can be a frame or two away from it, and the lines would run apart from the golfer. */
const shownTime = (v, fps) => v.paused || v.shown == null || Math.abs(v.shown - v.currentTime) > 0.2 ? v.currentTime : v.shown + 0.5 / (fps || 30);
const watchFrames = v => { const f = (_, m) => { v.shown = m.mediaTime; v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback?.(f); };
async function seekTo(v, t) {
  t = Math.max(0, Math.min(t, (v.duration || 1e9) - 0.001));
  if (Math.abs(v.currentTime - t) > 0.0005) { const p = once(v, 'seeked', 2000).catch(() => {}); v.currentTime = t; await p; }
  await new Promise(r => { const k = setTimeout(r, 140); v.requestVideoFrameCallback?.(() => { clearTimeout(k); r(); }); });
}
/** Frames per second, measured by playing a moment at quarter speed. */
async function measureFps(v) {
  if (!v.requestVideoFrameCallback) return 0;
  const back = v.currentTime, ts = [];
  v.playbackRate = 0.25; v.currentTime = Math.min(v.duration * 0.3, 1);
  let on = true;
  const f = (_, m) => { ts.push(m.mediaTime); if (on) v.requestVideoFrameCallback(f); };
  v.requestVideoFrameCallback(f);
  try { await v.play(); } catch { return 0; }
  await wait(900); on = false; v.pause(); v.playbackRate = 1;
  const d = ts.slice(1).map((t, i) => t - ts[i]).filter(x => x > 0.002).sort((a, b) => a - b);
  await seekTo(v, back);
  if (d.length < 4) return 0;
  const fps = 1 / d[1];                                // skipped frames only make gaps longer, so trust the shortest
  return [24, 25, 30, 50, 60, 100, 120, 240].reduce((a, b) => Math.abs(Math.log(a / fps)) < Math.abs(Math.log(b / fps)) ? a : b);
}

/* ---------- player used by swings and tracer ---------- */
async function player(rec, { onPaint, speeds = [1, 0.5, 0.25, 0.1], alive }) {
  const f = await get('files', rec.id);
  if (!alive()) return null;
  if (!f) { main.innerHTML = '<div class="empty"><h3>The video is no longer on this phone</h3><p>iPhone may have cleared it, or it came from a backup without videos. Add the original again from Photos.</p></div>'; return null; }
  const url = URL.createObjectURL(f.blob);
  const box = document.createElement('div');
  box.innerHTML = `<div class="stage view"><video playsinline muted preload="auto"></video><canvas class="over"></canvas></div>
  <input class="scrub" type="range" min="0" max="1000" value="0" aria-label="Position in video">
  <div class="ctl"><button data-a="back" aria-label="One frame back">− frame</button><button class="go" data-a="play">Play</button><button data-a="fwd" aria-label="One frame forward">+ frame</button><button data-a="rate" aria-label="Playback speed">1×</button></div><div class="time"></div>`;
  main.prepend(box);
  const v = box.querySelector('video'), cv = box.querySelector('canvas'), bar = box.querySelector('.scrub'), q = a => box.querySelector(`[data-a=${a}]`);
  watchFrames(v);
  const P = { box, v, cv, file: f, fps: rec.fps || 30, stage: box.querySelector('.stage'), speed: 1 };
  let raf = 0, dead = false, dpr = Math.min(3, devicePixelRatio || 1);
  P.fit = () => {
    if (!v.videoWidth || dead) return;
    const r = v.getBoundingClientRect(), s = P.stage.getBoundingClientRect();
    cv.style.left = r.left - s.left + 'px'; cv.style.top = r.top - s.top + 'px'; cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); P.paint();
  };
  P.paint = () => { if (dead) return; const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); onPaint?.(g, cv.width, cv.height, shownTime(v, P.fps)); };
  const label = () => { box.querySelector('.time').textContent = `${v.currentTime.toFixed(2)} s of ${(v.duration || 0).toFixed(2)} s`; q('play').textContent = v.paused && !P.running ? 'Play' : 'Pause'; };
  P.sync = () => { bar.value = v.duration ? v.currentTime / v.duration * 1000 : 0; label(); P.paint(); };
  const loop = () => {
    if (dead) return;
    if (v.ended || v.paused) { P.running = false; P.sync(); return; }
    P.sync(); raf = requestAnimationFrame(loop);
  };
  P.play = async () => { if (v.ended || v.currentTime >= v.duration - 0.05) { v.currentTime = P.from || 0; } v.playbackRate = P.speed; try { await v.play(); } catch { return toast('The video could not play.'); } P.running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); };
  P.pause = () => { v.pause(); P.running = false; cancelAnimationFrame(raf); label(); };
  let want = null, seeking = false;
  P.seek = async t => { P.pause(); want = t; if (seeking) return; seeking = true; while (want != null && !dead) { const w = want; want = null; await seekTo(v, w); P.sync(); } seeking = false; };
  P.frame = () => Math.floor(v.currentTime * P.fps + 0.01);
  P.toFrame = n => P.seek((n + 0.5) / P.fps);
  q('play').onclick = () => P.running ? P.pause() : P.play();
  const at = () => want == null ? P.frame() : Math.floor(want * P.fps + 0.01);          // count quick taps that the video has not caught up with yet
  q('back').onclick = () => P.toFrame(Math.max(0, at() - 1));
  q('fwd').onclick = () => P.toFrame(Math.min(at() + 1, Math.floor(v.duration * P.fps) - 1));
  q('rate').onclick = () => { P.speed = speeds[(speeds.indexOf(P.speed) + 1) % speeds.length]; v.playbackRate = P.speed; q('rate').textContent = P.speed + '×'; };
  bar.oninput = () => P.seek(bar.value / 1000 * v.duration);
  const onSize = () => P.fit(); addEventListener('resize', onSize);
  leave = () => { dead = true; cancelAnimationFrame(raf); removeEventListener('resize', onSize); v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); };
  const ready = once(v, 'loadeddata', 8000);
  v.src = url; v.load(); const primed = prime(v);
  try { await ready; await Promise.race([primed, wait(1500)]); v.pause(); } catch { if (!v.videoWidth) { toast('This video format could not be opened.'); return P; } }
  if (dead) return null;
  P.fit();
  if (!rec.fps) { const f = await measureFps(v); if (dead) return null; if (f) { rec.fps = P.fps = f; put('videos', rec); } }
  await P.toFrame(0);
  return P;
}
async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
const videoFooter = (rec, club = true) => `<h2>Details</h2><div class="g2"><label>Date<input type="date" id="v-date" value="${rec.date}"></label>${club ? `<label>Club<select id="v-club">${options(CLUBS, rec.club)}</select></label>` : ''}</div><label style="margin-top:12px">Notes<textarea id="v-note" rows="2">${esc(rec.note)}</textarea></label>
  <div class="row" style="margin-top:14px"><button id="v-share">Share original</button><button class="bad" id="v-del">Delete video</button></div>`;
function wireFooter(rec, P, back) {
  const save = () => put('videos', rec);
  $('#v-date').onchange = e => { if (e.target.value) { rec.date = e.target.value; save(); } };
  if ($('#v-club')) $('#v-club').onchange = e => { rec.club = e.target.value; save(); };
  $('#v-note').oninput = e => { rec.note = e.target.value; save(); };
  $('#v-share').onclick = () => shareFile(new File([P.file.blob], P.file.name, { type: P.file.blob.type || 'video/quicktime' }));
  $('#v-del').onclick = async e => { if (!confirmTap(e.target, 'Tap again to delete')) return; await del(['videos', 'files'], rec.id); await load(); location.hash = back; };
}

/* ---------- swing review ---------- */
async function videoScreen(id, alive) {
  const rec = S.videos.find(v => v.id === id);
  if (!rec) return location.replace('#swings');
  head('Swing', 'swings');
  main.innerHTML = '';
  let tool = '', live = null, body = true;
  const panel = document.createElement('canvas'); panel.className = 'panel'; panel.hidden = true; let shown = null;
  const paint = (g, W, H, t) => {
    if (shown) { const w = Math.round(panel.clientWidth * Math.min(3, devicePixelRatio || 1)); if (w) { if (panel.width !== w) { panel.width = w; panel.height = Math.round(w * PANEL); } drawPanel(panel.getContext('2d'), rec, shown, t, 0, 0, w); } }
    if (rec.pose && body) drawBody(g, rec, t, 0, 0, W, H);
    g.lineWidth = Math.max(3, W * 0.006); g.lineCap = 'round'; g.font = `600 ${Math.round(W * 0.04)}px -apple-system,sans-serif`;
    for (const s of [...rec.shapes, live].filter(Boolean)) {
      const [x1, y1, x2, y2] = [s.x1 * W, s.y1 * H, s.x2 * W, s.y2 * H];
      for (const [c, w] of [['#0008', 1.8], ['#ffd93b', 1]]) {
        g.strokeStyle = c; g.lineWidth = Math.max(3, W * 0.006) * w; g.beginPath();
        if (s.k === 'line') { g.moveTo(x1, y1); g.lineTo(x2, y2); } else g.arc(x1, y1, Math.hypot(x2 - x1, y2 - y1), 0, 7);
        g.stroke();
      }
      if (s.k === 'line') { const a = Math.abs(Math.atan2(x2 - x1, y2 - y1) * 180 / Math.PI), t = `${Math.round(Math.min(a, 180 - a))}°`; g.lineWidth = 6; g.strokeStyle = '#000a'; g.fillStyle = '#fff'; g.strokeText(t, x2 + 10, y2); g.fillText(t, x2 + 10, y2); }
    }
  };
  const P = await player(rec, { onPaint: paint, alive });
  if (!P || !alive()) return;
  P.box.append(panel); const rest = document.createElement('div'); main.append(rest);
  const save = () => put('videos', rec);
  const draw = () => {
    const m = rec.marks, issues = issuesNow();
    const res = rec.pose ? analyseSwing(rec, S.height, issues) : null, f = res?.fix?.advice, old = res && !(rec.pose.app >= ANALYSIS); shown = res; panel.hidden = !res; P.box.classList.toggle('read', !!res); P.fit();
    rest.innerHTML = `
    <h2>Camera angle</h2><div class="seg" role="group" aria-label="Camera angle">${Object.entries(ANGLES).map(([a, n]) => `<button data-angle="${a}" aria-pressed="${a === rec.angle}">${n.name}</button>`).join('')}</div>
    <p class="mute" style="margin-top:10px">${ANGLES[rec.angle].how}</p>
    <div class="g2"><label>Club<select id="s-club">${options(CLUBS, rec.club)}</select></label><label>Your height, cm<input id="s-height" inputmode="numeric" value="${S.height ?? ''}"></label></div>
    <p style="margin-top:14px"><button class="${res && !old ? '' : 'go '}big" id="analyse">${res ? 'Analyse again' : 'Analyse swing'}</button></p>${old ? '<p class="note">This result was made by an older version of the app. Tap Analyse again before you make a coach video.</p>' : ''}
    ${res ? `${res.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}
    ${f ? `<section class="focus"><span class="k">Fix this first</span><h2>${esc(f.fix)}</h2><p>${esc(f.why)}</p>${res.fix.link ? '<p>Your latest shot data points the same way.</p>' : ''}<ol class="drills">${f.drills.map(d => `<li>${esc(d)}</li>`).join('')}</ol></section>` : res.seen ? '<section class="focus"><span class="k">Compared with good players</span><h2>Every measured check is in range</h2><p>Keep the drill from your session plan.</p></section>' : ''}
    ${res.strengths.length ? `<h2>Strong points</h2><p>${res.strengths.map(c => `${esc(c.name)}: ${valueText(c)}`).join('<br>')}</p>` : ''}
    <h2>You and good players</h2><p class="mute">Tap a card to see what it means and how to fix it.</p><div class="tiles">${res.checks.map(c => `<div class="tile ${c.level || ''}" data-help="${c.id}"><b>${esc(c.name)}</b><strong>${valueText(c)}</strong>${c.level ? `<span class="lv ${c.level}">${LEVEL[c.level].mark} ${LEVEL[c.level].word}</span>` : ''}<span class="rng">Good: ${checkText(c)}</span><button class="txt why" aria-label="Explain ${esc(c.name)}">What is this?</button>${m[c.at] != null ? `<button class="txt see" data-jump="${c.at}">See it</button>` : ''}</div>`).join('')}</div>
    <details><summary>Where the good-player ranges come from</summary>${res.checks.map(c => `<p><b>${esc(c.name)}.</b> ${c.basis}. ${esc(c.src)}.</p>`).join('')}<p>Tour data comes from 3D sensors or multi-camera systems. This app uses one phone camera, so treat small differences as normal. It does not measure hip turn, club face or club path.</p></details>
    <div class="row" style="margin-top:18px"><button class="go" id="coach">Make coach video</button><button id="report">Share report</button><button id="lines" aria-pressed="${body}">${body ? 'Hide lines' : 'Show lines'}</button></div>
    <h2>Club head path</h2><p class="mute">${rec.pose.club ? (clubSeen(rec) < 0.6 ? 'The club head was hard to see in parts of this video, so check the line. ' : '') + 'Blue is the backswing and orange is the downswing. A dashed line is worked out, not seen. If a point is wrong, pause there, tap Fix club head, then tap the club head in the video.' : 'Tap Analyse again to add the club head path to this swing.'}</p>
    ${rec.pose.club ? `<div class="row"><button id="fixclub" aria-pressed="${tool === 'club'}"${tool === 'club' ? ' class="go"' : ''}>${tool === 'club' ? 'Tap the club head' : 'Fix club head'}</button>${rec.clubFix?.length ? '<button id="undoclub">Undo last fix</button>' : ''}</div>` : ''}` : ''}
    <h2>Key positions</h2><p class="mute">${res ? 'The app found these. If one is off, tap it, move the video with the frame buttons, then tap Move here.' : 'Analyse swing finds these for you. You can also find each moment in the video and save it here.'}</p>
    ${PHASES.map(([k, n]) => `<div class="pos"><button data-phase="${k}"${m[k] != null ? '' : ' disabled'}>${n}${m[k] != null ? ` ${m[k].toFixed(2)} s` : ''}</button><button data-set="${k}">${m[k] != null ? 'Move here' : 'Set here'}</button></div>`).join('')}
    ${Object.keys(m).length ? '<button class="txt" id="clearmarks">Clear positions</button>' : ''}
    <p class="mute">Tempo is only right if the whole clip runs at one speed.</p>
    <h2>Draw</h2><div class="row"><button data-tool="line" aria-pressed="${tool === 'line'}"${tool === 'line' ? ' class="go"' : ''}>Line</button><button data-tool="circle" aria-pressed="${tool === 'circle'}"${tool === 'circle' ? ' class="go"' : ''}>Circle</button><button id="undo"${rec.shapes.length ? '' : ' disabled'}>Undo</button></div><p class="mute" style="margin-top:8px">${tool && tool !== 'club' ? `Drag on the video to draw a ${tool}.` : 'Lines show their angle from vertical.'}</p>
    ${videoFooter(rec, false)}`;
    wireFooter(rec, P, 'swings');
    $('#s-club').onchange = e => { rec.club = e.target.value; save(); draw(); };
    $('#s-height').onchange = async e => { const h = Math.round(Number(e.target.value)); if (!(h >= 100 && h <= 230)) { e.target.value = S.height ?? ''; return toast('Enter your height in cm, such as 170.'); } S.height = h; await put('kv', { id: 'height', v: h }); if (rec.pose) draw(); };
    $('#analyse').onclick = async () => { if (!S.height) { $('#s-height').focus(); return toast('Enter your height first. It turns the picture into centimetres.'); } if (await trackSwing(rec, P)) { await save(); P.seek(rec.marks.address ?? rec.marks.top); scrollTo({ top: 0, behavior: 'smooth' }); } if (alive()) { P.paint(); draw(); } };
    if (res) {
      $('#coach').onclick = () => coachVideo(rec, P, res);
      $('#report').onclick = async () => { const f = await reportFile(rec, res); if (f) shareFile(f); };
      if ($('#fixclub')) $('#fixclub').onclick = () => { tool = tool === 'club' ? '' : 'club'; body = true; P.pause(); draw(); if (tool) scrollTo({ top: 0, behavior: 'smooth' }); };
      if ($('#undoclub')) $('#undoclub').onclick = () => { rec.clubFix.pop(); save(); P.paint(); draw(); };
      $('#lines').onclick = () => { body = !body; P.paint(); draw(); };
    }
    P.stage.classList.toggle('view', !tool);
    rest.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { tool = tool === b.dataset.tool ? '' : b.dataset.tool; draw(); });
    $('#undo').onclick = () => { rec.shapes.pop(); save(); P.paint(); draw(); };
    rest.querySelectorAll('[data-phase]').forEach(b => b.onclick = () => { P.seek(m[b.dataset.phase]); scrollTo({ top: 0, behavior: 'smooth' }); });
    rest.querySelectorAll('[data-set]').forEach(b => b.onclick = async () => {
      const k = b.dataset.set, t = P.v.currentTime, order = PHASES.map(x => x[0]), i = order.indexOf(k);
      if (order.some((o, j) => m[o] != null && (j < i && m[o] >= t || j > i && m[o] <= t))) return toast('The positions must run in order: address, top, impact, finish.');
      m[k] = t; P.pause();
      if (rec.pose && rec.stills) rec.stills[k] = still(rec, P, t);
      await save(); if (alive()) draw();
    });
    if ($('#clearmarks')) $('#clearmarks').onclick = () => { rec.marks = {}; save(); draw(); };
    const jump = k => { P.seek(m[k]); scrollTo({ top: 0, behavior: 'smooth' }); }, help = id => { const c = shown?.checks.find(q => q.id === id); if (c) { P.pause(); explain(c, m[c.at] != null ? () => jump(c.at) : null); } };
    rest.querySelectorAll('[data-jump]').forEach(b => b.onclick = e => { e.stopPropagation(); jump(b.dataset.jump); });
    rest.querySelectorAll('[data-help]').forEach(b => b.onclick = () => help(b.dataset.help));
    panel.onclick = e => { const r = panel.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = ((e.clientY - r.top) / r.height - 0.2) / 0.4; if (y >= 0) help(shown?.checks[Math.floor(y) * 4 + Math.min(3, Math.floor(x * 4))]?.id); };       // the cards under the video, four in a row
    rest.querySelectorAll('[data-angle]').forEach(b => b.onclick = () => { rec.angle = b.dataset.angle; save(); draw(); });
  };
  const pos = e => { const r = P.cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  P.cv.onpointerdown = e => {
    if (!tool) return; const [x, y] = pos(e);
    if (tool === 'club') {
      const t = P.v.currentTime, m = rec.marks;
      if (t < (m.address ?? m.top) || t > m.impact + (m.impact - m.top) * 0.35) return toast('The path runs from address to just after impact. Move the video there first.');
      rec.clubFix = [...(rec.clubFix || []).filter(c => Math.abs(c.t - t) > 0.5 / P.fps), { t, x, y, fixed: true }]; tool = ''; save(); P.paint(); draw(); return;
    }
    P.cv.setPointerCapture(e.pointerId); live = { k: tool, x1: x, y1: y, x2: x, y2: y }; };
  P.cv.onpointermove = e => { if (!live) return; [live.x2, live.y2] = pos(e); P.paint(); };
  P.cv.onpointerup = P.cv.onpointercancel = () => { if (!live) return; if (Math.hypot(live.x2 - live.x1, live.y2 - live.y1) > 0.02) { rec.shapes.push(live); save(); } live = null; P.paint(); draw(); };
  draw();
}

/* ---------- body tracking for swings ---------- */
function workSheet(text) {
  const el = document.createElement('div'), w = { el, stop: false };
  el.className = 'sheet'; el.innerHTML = `<p id="say" role="status">${esc(text)}</p><div class="bar" style="width:240px"><i></i></div><button id="x">Cancel</button>`; document.body.append(el);
  el.querySelector('#x').onclick = () => { w.stop = true; };
  w.show = (t, part) => { if (t) el.querySelector('#say').textContent = t; el.querySelector('i').style.width = part * 100 + '%'; };
  return w;
}
/** Two passes: a quick look at the whole clip to find the swing, then a close look at the swing itself. */
async function trackSwing(rec, P) {
  P.pause();
  const w = workSheet('Getting body tracking ready…'), v = P.v; stayAwake(true);
  try {
    if (!await poseReady()) { w.show('Downloading body tracking, 24 MB. This happens once and needs internet.', 0); try { await getPose(); } catch { toast('Body tracking could not be downloaded. Connect to the internet once and try again.'); return false; } }
    const look = await tracker(), frames = new Map(), pics = new Map(), scan = async (ts, text, from, to, grey) => {
      for (const [i, t] of ts.entries()) { if (w.stop) return false; await seekTo(v, t); const f = look(v, v.currentTime, grey); if (f) { if (f.pic) pics.set(f.t, f.pic); frames.set(f.t, { t: f.t, p: f.p }); } w.show(i ? '' : text, from + (to - from) * (i + 1) / ts.length); if (i % 4 === 0) await wait(0); }
      return true;
    };
    const aspect = v.videoWidth / v.videoHeight, sorted = () => [...frames.values()].sort((a, b) => a.t - b.t), n = Math.round(Math.min(240, Math.max(60, v.duration / 0.12)));
    if (!await scan(Array.from({ length: n }, (_, i) => (i + 0.5) / n * v.duration), 'Looking for your swing…', 0, 0.5)) return false;
    const rough = findPhases(sorted(), aspect);
    if (!rough) { toast(frames.size < n * 0.3 ? 'Your body could not be seen clearly. Film with your whole body in view and good light.' : 'No full swing was found. Use a clip with one whole swing, from address to finish.'); return false; }
    if (!await scan(closeUp(rough, v.duration, P.fps), 'Measuring your swing…', 0.5, 0.88, true)) return false;
    const all = sorted(), down = rough.impact - rough.top, near = all.filter(f => f.t >= rough.start - down * 1.5 && f.t <= rough.end + down), behind = rec.angle === 'Down the line', [pic] = pics.values();
    const tidy = m => steady(near, aspect, { top: m.top, impact: m.impact }), first = findPhases(tidy(rough), aspect, rough) || rough;
    const strike = pic ? findStrike(near.filter(f => pics.has(f.t)).map(f => ({ t: f.t, p: f.p, hand: handAt(f.p), grey: pics.get(f.t).grey })), pic.W, pic.H, { ...first, behind }) : null;
    const found = strike ? findPhases(tidy({ top: first.top, impact: strike.t }), aspect, { ...first, impact: strike.t, hit: strike.t }) || first : first;
    const marks = Object.fromEntries(PHASES.filter(([k]) => found[k] != null).map(([k]) => [k, found[k]]));
    const d = marks.impact - marks.top, body = steady(all.filter(f => f.t >= rough.start - down * 1.5 && f.t <= Math.max(rough.end + down, (marks.finish ?? marks.impact) + 2.5)), aspect, marks);
    const shots = body.filter(f => pics.has(f.t) && f.t >= (marks.address ?? found.start ?? marks.top) - d * 0.8 && f.t <= marks.impact + d * 0.35).map(f => ({ t: f.t, p: f.p, hand: handAt(f.p), grey: pics.get(f.t).grey }));
    w.show('Following the club head…', 0.88);
    const club = pic ? await followClub(shots, pic.W, pic.H, { ...marks, behind, ball: strike }, async k => { w.show('', 0.88 + k * 0.1); await wait(0); }) : [];
    if (w.stop) return false;
    if (club.address != null && club.address < marks.address) marks.address = club.address;       // the club moves before the arms
    rec.pose = { aspect, frames: body.map(f => ({ t: f.t, p: Object.fromEntries(Object.entries(f.p).map(([k, q]) => [k, q.map(n => Math.round(n * 1e4) / 1e4)])) })), club, app: APP }; rec.clubFix = []; rec.stills = {};
    rec.marks = marks;
    for (const [k] of PHASES) if (rec.marks[k] != null) { await seekTo(v, rec.marks[k]); rec.stills[k] = still(rec, P, rec.marks[k]); }
    return true;
  } catch (e) { console.error(e); toast('The swing could not be analysed on this phone.'); return false; }
  finally { w.el.remove(); if (!clock.end) stayAwake(false); }
}
/** Explains one check: a 3D figure with the mistake next to the right position, what it means, and how to fix it. see is called to show the moment in the golfer's own video. */
function explain(c, see) {
  const help = HELP[c.id]; if (!help) return;
  const off = !!c.advice, goal = (c.goal[0] + c.goal[1]) / 2, way = c.advice ? (c.advice === c.low ? 'low' : 'high') : help.low && (!help.high || c.value != null && c.value < goal) ? 'low' : 'high', bad = help[way], back = document.activeElement;
  const el = document.createElement('div'); el.className = 'sheet help'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', c.name);
  el.innerHTML = `<div class="top"><h2>${esc(c.name)}</h2><button id="x">Close</button></div>
  <p class="score ${c.level || ''}"><strong>${valueText(c)}</strong> ${c.level ? `<span class="lv ${c.level}">${LEVEL[c.level].mark} ${LEVEL[c.level].word}</span>` : ''} <span>Good: ${checkText(c)}</span></p>
  <div class="cap"><span class="lv work">✕ ${esc(bad.you)}</span><span class="lv good">✓ ${esc(help.good)}</span></div>
  <div class="figs" role="img" aria-label="Left: ${esc(bad.you)}. Right: ${esc(help.good)}."></div>
  <p class="tip">Left is ${off ? 'your' : 'the common'} mistake, right is the goal. ${off ? '' : c.level === 'good' ? 'Your swing is fine here. ' : 'This was not measured in your video. '}${c.id === 'tempo' ? 'Blue is the backswing, orange is the downswing.' : 'The mistake is drawn larger than it is.'} Drag to turn the figures.</p>
  <h3>What it means</h3><p>${esc(help.what)}</p>
  ${off ? `<h3>What happens in your swing</h3><p>${esc(c.advice.why)}</p><h3>How to fix it: ${esc(c.advice.fix.replace(/^./, q => q.toLowerCase()))}</h3><ol class="drills">${c.advice.drills.map(d => `<li>${esc(d)}</li>`).join('')}</ol>` : c.level === 'good' ? '<h3>Your swing</h3><p>This is in the good range. Nothing to fix here.</p>' : ''}
  ${see ? '<button class="go big" id="see">See it in my video</button>' : ''}`;
  document.body.append(el); const box = el.querySelector('.figs'), stop = showFigure(box, c.id, way, { value: off ? c.value : null, still: matchMedia('(prefers-reduced-motion: reduce)').matches }); if (!stop) { box.remove(); el.querySelector('.tip').remove(); }
  const close = () => { stop?.(); el.remove(); removeEventListener('hashchange', close); removeEventListener('keydown', key); back?.focus?.({ preventScroll: true }); }, key = e => { if (e.key === 'Escape') close(); };
  addEventListener('hashchange', close); addEventListener('keydown', key); el.querySelector('#x').onclick = close; if (see) el.querySelector('#see').onclick = () => { close(); see(); }; el.querySelector('#x').focus({ preventScroll: true });
}
/** A small picture of the golfer with the body lines, for the report. */
function still(rec, P, t) {
  const v = P.v, pts = rec.pose.frames.flatMap(f => Object.values(f.p)), xs = pts.map(p => p[0] * v.videoWidth).sort((a, b) => a - b), ys = pts.map(p => p[1] * v.videoHeight).sort((a, b) => a - b), q = (a, k) => a[Math.floor((a.length - 1) * k)];
  const x0 = q(xs, 0.005), x1 = q(xs, 0.995), y0 = q(ys, 0.005), y1 = q(ys, 0.995), h = Math.min(v.videoHeight, Math.max((y1 - y0) * 1.25, (x1 - x0) * 1.2 * 4 / 3)), w = h * 3 / 4;
  const x = (x0 + x1 - w) / 2, y = Math.max(0, Math.min(v.videoHeight - h, (y0 + y1 - h) / 2)), c = document.createElement('canvas'), k = 640 / h; c.width = 480; c.height = 640;
  const g = c.getContext('2d'); g.fillStyle = '#1d2924'; g.fillRect(0, 0, 480, 640); g.drawImage(v, -x * k, -y * k, v.videoWidth * k, v.videoHeight * k);
  drawBody(g, rec, t, -x * k, -y * k, v.videoWidth * k, v.videoHeight * k, false);
  return c.toDataURL('image/jpeg', 0.8);
}
async function reportFile(rec, res, name = `golf-swing-report-${rec.date}`) {
  try {
    const pics = await Promise.all(PHASES.slice(0, 3).map(async ([k, n]) => { const src = rec.stills?.[k]; if (!src) return [n, null]; const i = new Image(); i.src = src; await i.decode(); return [n, i]; }));
    const b = await new Promise(ok => drawReport(rec, res, pics, fd(rec.date)).toBlob(ok, 'image/jpeg', 0.9));
    return new File([b], `${name}.jpg`, { type: 'image/jpeg' });
  } catch (e) { console.error(e); toast('The report could not be made.'); return null; }
}
/** The clip with body lines, club path and head circles, and a panel below so nothing covers the swing. */
function coachVideo(rec, P, res) {
  const v = P.v, m = rec.marks, s = Math.min(1, 1440 / Math.max(v.videoWidth, v.videoHeight)), vw = Math.round(v.videoWidth * s), vh = Math.round(v.videoHeight * s), W = Math.max(vw, Math.round(vh * 0.5)), ph = Math.round(W * PANEL), x = (W - vw) / 2;
  return recordVideo(P, { name: `golf-swing-${rec.date}`, width: W, height: vh + ph, from: Math.max(0, (m.address ?? m.top) - 0.5), end: (m.finish ?? m.impact) + 1.5,
    frame: (g, t) => { g.fillStyle = '#101815'; g.fillRect(0, 0, W, vh); g.drawImage(v, x, 0, vw, vh); drawBody(g, rec, t, x, 0, vw, vh); drawPanel(g, rec, res, t, 0, vh, W); } });
}

/* ---------- shot tracer ---------- */
const COLOURS = [['#ff2d1f', 'Red'], ['#ff5a1f', 'Orange'], ['#ffe14a', 'Yellow'], ['#ff3fa4', 'Pink'], ['#ffffff', 'White']];
const PLAYS = [[1, 'Normal'], [2, 'Slow, 2×'], [4, 'Slow, 4×'], [8, 'Slow, 8×']];
async function traceScreen(id, alive) {
  const rec = S.videos.find(v => v.id === id);
  if (!rec) return location.replace('#tracer');
  head('Trace shot', 'tracer');
  main.innerHTML = '';
  // Traces made before version 12 are kept in .old, and the line is worked out again from the video.
  if (rec.trace?.v !== 2) rec.trace = { v: 2, tee: null, impact: null, found: [], cam: null, slow: 0, pace: 1, dir: null, top: null, land: null, colour: COLOURS[0][0], banner: false, carry: '', ...(rec.trace?.tee ? { old: rec.trace } : {}) };
  const T = rec.trace, H = [['top', 'Top'], ['land', 'Landing']];
  T.marks ??= []; T.dir = null;          // T.dir: the Direction point of version 12, no longer used
  let mode = '', drag = null, curve = null, asp = 1, P = null, busy = false;
  const zero = () => (T.impact + 0.5) / (rec.fps || 30);          // video time of the last frame with the ball on the ground
  const rebuild = () => { curve = T.tee && T.cam ? buildCurve({ ...T, asp, club: rec.club, fps: rec.fps, clip: Math.max(0.1, P.v.duration - zero()) }) : null; P.paint(); };
  const shown = (p, tee, W, H) => ({ x: Math.max(W * 0.04, Math.min(W * 0.96, tee.x + p.x * W)), y: Math.max(W * 0.05, Math.min(H - W * 0.04, tee.y + p.y * W)) });
  const paint = (g, W, HH, t) => {
    if (!T.tee) return;
    const tee = { x: T.tee.x * W, y: T.tee.y * HH }, fixing = mode === 'fix';
    if (curve && mode !== 'ball') drawTrace(g, curve, fixing ? curve.T : t - zero(), tee, W, T.colour);
    if (T.banner && !fixing && mode !== 'ball') drawBanner(g, W, rec.club, T.carry, T.colour);
    if (mode === 'ball') { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(tee.x, tee.y, W * 0.022, 0, 7); g.stroke(); }
    if (fixing && curve) for (const [k, n] of H) {
      const { x, y } = shown(curve[k], tee, W, HH), right = x > W * 0.7;
      g.fillStyle = '#fff'; g.strokeStyle = '#12201a'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, W * 0.027, 0, 7); g.fill(); g.stroke();
      g.font = `600 ${Math.round(W * 0.042)}px -apple-system,sans-serif`; g.strokeStyle = '#000b'; g.lineWidth = 6; g.textAlign = right ? 'right' : 'left';
      const tx = x + (right ? -1 : 1) * W * 0.045; g.strokeText(n, tx, y + W * 0.014); g.fillText(n, tx, y + W * 0.014); g.textAlign = 'left';
    }
  };
  P = await player(rec, { onPaint: paint, speeds: [1, 0.5, 0.25], alive });
  if (!P || !alive()) return;
  asp = P.v.videoHeight / P.v.videoWidth;
  const loupe = document.createElement('canvas'); loupe.className = 'loupe'; loupe.width = loupe.height = 232; loupe.hidden = true; P.stage.append(loupe);
  const rest = document.createElement('div'); main.append(rest);
  const save = () => put('videos', rec);
  let run = 0;          // so that a tap on another button stops a video that is about to start
  const watch = async () => { const me = ++run; P.from = Math.max(0, zero() - 1.2); await P.seek(P.from); if (alive() && me === run) P.play(); };
  const handled = () => T.top || T.land || T.pace !== 1;

  const draw = () => {
    P.stage.classList.toggle('view', !mode);
    P.box.style.pointerEvents = busy ? 'none' : '';
    if (busy) { rest.innerHTML = '<h2>Finding your ball</h2><p class="mute">The app looks for the ball, the strike and the flight. Keep the app open.</p><div class="bar"><i></i></div>'; return; }
    if (mode === 'ball') {
      rest.innerHTML = `<h2>Touch the ball</h2><p>Move to a moment before the strike, then touch the ball on the ground. Slide your finger to line up the circle.</p><div class="row"><button class="go" id="search"${T.tee ? '' : ' disabled'}>Find the flight</button>${curve ? '<button id="stop">Cancel</button>' : ''}</div>${videoFooter(rec)}`;
    } else if (mode === 'fix') {
      rest.innerHTML = `<h2>Adjust the end</h2><p class="mute">For the part where the ball is out of sight. Drag Top or Landing on the video. The line stays a real ball flight, so it may not go exactly where you drag.</p>
      <label>Line speed<input type="range" id="pace" min="-1" max="1" step="0.05" value="${Math.log2(T.pace)}"></label><div class="row mute" style="justify-content:space-between"><span>Slower</span><span id="air">${curve.air.toFixed(1)} s in the air</span><span>Faster</span></div>
      <label style="margin-top:14px">How the video plays<select id="slow">${PLAYS.map(([v, n]) => `<option value="${v}"${v === T.slow ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <div class="row" style="margin-top:16px"><button class="go" id="done">Done</button><button id="undo"${handled() ? '' : ' disabled'}>Undo my changes</button>${T.marks.length ? '<button id="none">Remove my ball marks</button>' : ''}</div>
      <h2>Line starts at the wrong place or time?</h2><div class="row"><button id="ball">Touch the ball myself</button><button id="now">Ball leaves at this frame</button></div><p class="mute" style="margin-top:8px">For the second button, first move the video to the last frame with the ball on the ground.</p>`;
    } else {
      rest.innerHTML = `<div class="row" style="margin-top:14px"><button class="go" id="watch">Watch</button><button class="go" id="export">Make video</button><button id="fix">Fix the line</button><button id="adjust">Adjust the end</button></div>
      <p class="mute" style="margin-top:10px">${T.found.length || T.marks.length ? `The line follows your ball for the first ${(curve.seen).toFixed(1)} s${T.marks.length ? ', with your marks' : ''}. The rest is an estimate from the club.` : '<b>The ball could not be followed in the air.</b> This is a typical flight for the club. Tap Fix the line and show the app where the ball is.'}</p>
      <h2>Look</h2><div class="row" role="group" aria-label="Line colour">${COLOURS.map(([c, n]) => `<button class="sw" data-c="${c}" style="background:${c}" aria-label="${n}" aria-pressed="${T.colour === c}"></button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button id="banner" aria-pressed="${T.banner}">${T.banner ? 'Hide' : 'Show'} club and carry</button>${T.banner ? `<label class="grow">Carry, if you know it<input id="carry" maxlength="14" placeholder="for example 120 m" value="${esc(T.carry)}"></label>` : ''}</div>${videoFooter(rec)}`;
    }
    const on = (s, f) => { const e = rest.querySelector(s); if (e) e.onclick = f; };
    if (mode === '' || mode === 'ball') { wireFooter(rec, P, 'tracer'); $('#v-club').addEventListener('change', () => { rebuild(); draw(); }); }
    const go = m => { mode = m; draw(); P.paint(); };
    on('#watch', watch); on('#export', () => exportVideo(rec, P, curve, zero()));
    on('#fix', openGuide);
    on('#adjust', () => { run++; P.pause(); go('fix'); P.seek(Math.min(P.v.duration - 0.05, zero() + 1)); });
    on('#none', e => { if (!confirmTap(e.target, 'Tap again to remove')) return; T.marks = []; marked(); draw(); });
    on('#done', () => { save(); go(''); watch(); });
    on('#undo', () => { T.top = T.land = null; T.pace = 1; save(); rebuild(); draw(); });
    on('#ball', () => { go('ball'); P.seek(Math.max(0, zero() - 1)); }); on('#stop', () => { T.tee = keep; rebuild(); go(''); });
    if (mode === 'ball') keep ??= T.tee; else keep = null;
    on('#search', () => search({ at: T.tee }));
    on('#now', () => search({ at: T.tee, strike: P.frame() }));
    on('#banner', () => { T.banner = !T.banner; save(); P.paint(); draw(); });
    const c = rest.querySelector('#carry'); if (c) c.oninput = () => { T.carry = c.value; save(); P.paint(); };
    rest.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { T.colour = b.dataset.c; save(); P.paint(); draw(); });
    const pace = rest.querySelector('#pace'); if (pace) pace.oninput = () => { T.pace = 2 ** pace.value; rebuild(); $('#air').textContent = `${curve.air.toFixed(1)} s in the air`; rest.querySelector('#undo').disabled = !handled(); save(); };
    const sl = rest.querySelector('#slow'); if (sl) sl.onchange = () => { T.slow = +sl.value; T.setSlow = true; save(); rebuild(); draw(); };
  };
  let keep = null;
  /** Close-ups of a few pictures, one at a time, where the golfer shows the app the ball. */
  const openGuide = async () => {
    run++; P.pause(); const f = P.fps, slow = () => T.slow || 1, last = Math.floor(P.v.duration * f) - 1, y = asp;
    /** Pictures in which the ball should be easiest to see. In a short video they are closer together. */
    const room = () => Math.min(last - 1 - T.impact, Math.round(1.6 * slow() * f)), pictures = () => { const k = Math.min(1, room() / (0.9 * slow() * f)); return [...new Set([0.1, 0.2, 0.35, 0.55, 0.9].map(t => T.impact + Math.max(1, Math.round(t * k * slow() * f))))].filter(n => n < last); };
    /** The middle of the gap after picture `near`, or of the largest gap. Early gaps count more, because the ball is fastest there. The very first picture is left out: the ball is a blur. */
    const more = (ns, near) => { const a = [T.impact + 1, ...new Set(ns), T.impact + room() + 1].filter((n, i, q) => !i || n > q[i - 1]), gaps = a.slice(1).map((n, i) => ({ lo: a[i], hi: n, w: Math.sqrt(n - T.impact) - Math.sqrt(a[i] - T.impact) })).filter(q => q.hi - q.lo > 1).sort((p, q) => q.w - p.w), g = gaps.find(q => q.lo === near) || gaps[0]; return g ? Math.max(g.lo + 1, Math.min(g.hi - 1, T.impact + Math.round(((Math.sqrt(g.lo - T.impact) + Math.sqrt(g.hi - T.impact)) / 2) ** 2))) : null; };
    if (!pictures().length) return toast('The video ends too soon after the strike.');
    const guess = n => { const p = curve.pos(Math.min(curve.flight, curve.real((n - T.impact) / f))), k = q => Math.max(0.02, Math.min(0.98, q)); return { x: k(T.tee.x + p.x), y: k(T.tee.y + p.y / y) }; };
    // Compare with a picture in which the ball has clearly moved: the next one just after the strike, further away once the ball looks slow.
    const gap = n => { const a = guess(n); let d = 1; for (; d < 8 * slow(); d++) { const q = guess(n + d); if (Math.hypot(q.x - a.x, (q.y - a.y) * y) > 0.008) break; } return Math.max(1, Math.min(Math.round(d), n - T.impact, Math.round(0.2 * f * slow()))); };
    const ok = await guide(P.v, t => { P.pause(); return seekTo(P.v, t); }, { fps: f, frames: last + 1, pictures, more, first: () => T.impact + 1, gap, guess, tee: () => T.tee, colour: () => T.colour, curve: () => curve, get: n => T.marks.find(m => m.n === n), tracked: n => T.found.some(p => Math.abs(p.t * f + T.impact - n) < 1.5 * slow()),
      set: (n, m) => { T.marks = T.marks.filter(q => q.n !== n).concat(m ? [{ n, ...m }] : []); marked(); },
      refind: async (opt, say) => { const r = await find(opt, say); if (r) { use(r); T.marks = T.marks.filter(m => m.n > T.impact); marked(); } return !!r; } });
    if (!alive()) return; draw(); if (ok) watch();
  };
  /** After a change in the taps: work out the line again. */
  const marked = () => { T.marks.sort((a, b) => a.n - b.n); if (T.marks.length > 3 && !T.setSlow) T.slow = guessSlow({ ...T, asp, fps: P.fps, club: rec.club }); save(); rebuild(); };

  /** Runs the search. Null when nothing was found. */
  async function find(opt, say) {
    const v = P.v, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    // Like seekTo, but listens for the new picture before asking for it, so there is less waiting.
    const jump = t => new Promise(ok => { let k = setTimeout(ok, 1500); const end = () => { clearTimeout(k); ok(); }; if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(end); v.addEventListener('seeked', () => { clearTimeout(k); k = setTimeout(ok, v.requestVideoFrameCallback ? 140 : 0); }, { once: true }); v.currentTime = t; });
    const grab = async (n, width, b = { x: 0, y: 0, w: 1, h: 1 }) => {
      if (!alive()) throw new Error('left');
      const t = (n + 0.5) / P.fps; if (Math.abs(v.currentTime - t) > 0.0005) await jump(t);
      const W = Math.round(b.w * width), H = Math.round(b.h * width * asp); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      g.drawImage(v, b.x * v.videoWidth, b.y * v.videoHeight, b.w * v.videoWidth, b.h * v.videoHeight, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data, grey = new Uint8Array(W * H); for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      return { grey, W, H };
    };
    let r = null;
    try {
      await stayAwake(true);
      r = await traceShot(grab, { frames: Math.floor(v.duration * P.fps), fps: P.fps, w: v.videoWidth, h: v.videoHeight, club: rec.club }, { ...opt, say });
    } catch (e) { if (e.message !== 'left') console.error(e); } finally { stayAwake(false); }
    return r;
  }
  /** Takes over what the search found. */
  const use = r => { Object.assign(T, { tee: r.tee, impact: r.impact, found: r.found, cam: r.cam, top: null, land: null, pace: 1 }); T.slow = guessSlow({ ...T, asp, fps: P.fps, club: rec.club }); T.setSlow = false; T.saved = true; };
  async function search(opt = {}) {
    P.pause(); busy = true; draw();
    const r = await find(opt, x => { const i = rest.querySelector('.bar i'); if (i) i.style.width = x * 100 + '%'; });
    if (!alive()) return;
    busy = false;
    if (!r) { mode = 'ball'; T.tee = opt.at || keep || null; rebuild(); draw(); toast(opt.at ? 'The ball was not seen leaving. Move to the last frame with the ball on the ground, then try again.' : 'The ball was not found. Please touch it.'); if (opt.at && T.tee) manual(); return; }
    use(r);
    mode = ''; save(); rebuild(); draw(); await watch();
  }
  /** The search did not see the ball leave, so the golfer sets the moment. */
  const manual = () => { const b = rest.querySelector('#search'); rest.querySelector('p').textContent = 'Move to the last frame with the ball on the ground and touch the ball. Then tap the button.'; b.onclick = () => search({ at: T.tee, strike: P.frame() }); };

  /* touch: the ball, and the three points of the line */
  const pos = e => { const r = P.cv.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
  const magnify = p => {
    loupe.hidden = false; loupe.style.left = p.x < 0.5 ? 'auto' : '10px'; loupe.style.right = p.x < 0.5 ? '10px' : 'auto';
    const g = loupe.getContext('2d'), n = P.v.videoWidth * 0.11;
    g.fillStyle = '#000'; g.fillRect(0, 0, 232, 232);
    g.drawImage(P.v, p.x * P.v.videoWidth - n / 2, p.y * P.v.videoHeight - n / 2, n, n, 0, 0, 232, 232);
    g.strokeStyle = '#ff5a1f'; g.lineWidth = 3; g.beginPath(); g.arc(116, 116, 22, 0, 7); g.stroke();
  };
  let next = null;
  const apply = p => {
    if (drag === 'ball') { T.tee = p; P.paint(); return magnify(p); }
    const first = !next; next = p; if (first) requestAnimationFrame(() => { const q = next; next = null; T[lastDrag] = { x: q.x - T.tee.x, y: (q.y - T.tee.y) * asp }; rebuild(); });
  };
  let lastDrag = '';
  P.cv.onpointerdown = e => {
    const p = pos(e);
    if (mode === 'ball') drag = 'ball';
    else if (mode === 'fix' && curve) {
      const r = P.cv, tee = { x: T.tee.x * r.width, y: T.tee.y * r.height }, near = H.map(([k]) => { const q = shown(curve[k], tee, r.width, r.height); return [k, Math.hypot(q.x - p.x * r.width, q.y - p.y * r.height) / r.width]; }).sort((a, b) => a[1] - b[1])[0];
      if (near[1] > 0.12) return; drag = lastDrag = near[0];
    } else return;
    P.pause(); P.cv.setPointerCapture(e.pointerId); apply(p);
  };
  P.cv.onpointermove = e => { if (drag) apply(pos(e)); };
  P.cv.onpointerup = P.cv.onpointercancel = () => { if (!drag) return; const ball = drag === 'ball'; drag = null; loupe.hidden = true;
    if (ball) { const b = rest.querySelector('#search'); if (b) b.disabled = false; } else setTimeout(() => { if (mode === 'fix' && alive()) { save(); draw(); } }, 60); };
  rebuild(); draw();
  if (!T.cam) await search(); else { P.from = Math.max(0, zero() - 1.2); await P.seek(zero()); }
}

function exportVideo(rec, P, curve, zero) {
  const v = P.v, T = rec.trace, s = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight)), W = v.videoWidth * s, H = v.videoHeight * s;
  return recordVideo(P, { name: `golf-shot-${rec.date}`, width: W, height: H, from: Math.max(0, zero - 2), end: Math.min(v.duration, zero + (curve?.T || 0) + 1),
    frame: (g, t, w, h) => { g.drawImage(v, 0, 0, w, h); drawTrace(g, curve, t - zero, { x: T.tee.x * w, y: T.tee.y * h }, w, T.colour); if (T.banner) drawBanner(g, w, rec.club, T.carry, T.colour); } });
}
/** Plays the clip onto a canvas, with drawings on top, and records it on the phone. */
async function recordVideo(P, { name, width, height, from, end, frame: paint }) {
  const C = document.createElement('canvas');
  if (!window.MediaRecorder || !C.captureStream) return toast('This iPhone version cannot make the video. Use screen recording instead.');
  P.pause();
  const v = P.v; C.width = Math.round(width / 2) * 2; C.height = Math.round(height / 2) * 2;
  const g = C.getContext('2d'), sheet = document.createElement('div'); sheet.className = 'sheet';
  sheet.innerHTML = '<p>Making the video. Keep the app open.</p><button id="x">Cancel</button>'; sheet.prepend(C); document.body.append(sheet);
  let stop = false; sheet.querySelector('#x').onclick = () => { stop = true; };
  await seekTo(v, from);
  const frame = t => paint(g, t, C.width, C.height);
  frame(from);
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  let file = null;
  try {
    const chunks = [], mr = new MediaRecorder(C.captureStream(30), { mimeType: type, videoBitsPerSecond: 12e6 });
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(r => mr.onstop = r);
    mr.start(500); v.playbackRate = 1; await v.play();
    let over = 0, last = performance.now();
    await new Promise(ok => { 
      // Draw at the moment a new picture appears, with the time of that picture, so the lines never run a frame behind it.
      let at = null, live = true, drawn = 0; const shot = (now, m) => { if (!live) return; drawn = now; at = m.mediaTime + 0.5 / (P.fps || 30); if (!v.ended) frame(at); v.requestVideoFrameCallback(shot); }; v.requestVideoFrameCallback?.(shot);
      const f = now => { if (v.ended) over += (now - last) / 1000; last = now; const quiet = v.ended || now - drawn > 200, t = (quiet ? shownTime(v, P.fps) : at) + over; if (quiet) frame(t); if (stop || t >= end && (v.ended || t > end + 1)) { live = false; ok(); } else requestAnimationFrame(f); }; requestAnimationFrame(f); });
    v.pause(); mr.stop(); await done;
    const base = type.split(';')[0];
    if (!stop && chunks.length) file = new File(chunks, `${name}.${base.endsWith('mp4') ? 'mp4' : 'webm'}`, { type: base });
  } catch (e) { console.error(e); toast('The video could not be made on this phone.'); }
  if (!file) { v.pause(); sheet.remove(); return; }
  sheet.innerHTML = '<h2 style="margin:0">Your video is ready</h2><p>Tap Share, then Save Video to keep it in Photos.</p><div class="row"><button class="go" id="s">Share</button><button id="c">Close</button></div>';
  sheet.querySelector('#s').onclick = () => shareFile(file); sheet.querySelector('#c').onclick = () => sheet.remove();
}

/* ---------- vault: files go to the share sheet, and only when the button is tapped ---------- */
const VAULT_FOLDER = 'Your vault > Golf > App Sync';
// What a record looked like when it was last saved, so later edits show up as new.
const print = r => { const { vaultName, vaultPrint, vaultVideo, thumb, fps, pose, stills, ...rest } = r; return JSON.stringify(rest); };
const records = () => [...S.sessions.map(r => ({ r, store: 'sessions', type: 'session' })), ...S.rounds.map(r => ({ r, store: 'rounds', type: 'round' })), ...S.videos.map(r => ({ r, store: 'videos', type: 'video' })), ...S.putts.filter(r => r.putts.length).map(r => ({ r, store: 'kv', type: 'putts' })), ...S.live.filter(r => r.shots.length).map(r => ({ r, store: 'kv', type: 'launch' }))];
const unsaved = () => records().filter(x => x.r.vaultPrint !== print(x.r));
async function vaultScreen(_, alive) {
  head('Save to vault', 'shots');
  const todo = unsaved(), vids = S.videos.filter(v => !v.vaultVideo);
  const taken = new Set(records().map(x => x.r.vaultName?.toLowerCase()).filter(Boolean));
  for (const { r, type } of records()) if (!r.vaultName) { r.vaultName = nameFor(r, type, taken); taken.add(r.vaultName.toLowerCase()); }
  const files = new Map();
  for (const v of S.videos) { const f = await get('files', v.id); if (f) files.set(v.id, f); }
  if (!alive()) return;
  const ext = v => (files.get(v.id)?.name.match(/\.(mov|mp4|m4v|webm)$/i)?.[0] || '.mov').toLowerCase();
  const text = ({ r, type }) => type === 'session' ? sessionNote(r, S.targets) : type === 'round' ? roundNote(r, ROUND) : type === 'putts' ? puttNote(r) : type === 'launch' ? launchNote(r) : videoNote(r, r.vaultName + ext(r), r.pose ? analyseSwing(r, S.height, issuesNow()) : null);
  const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const mb = v => (files.get(v.id)?.blob.size || 0) / 1e6;
  main.innerHTML = `<p>Nothing is sent until you tap a button here. You need internet for this step.</p>
  <h2>1. Notes</h2>${todo.length ? `<p>${count(todo.length, 'note')} new or changed since the last save.</p>${todo.map(x => `<div class="item"><b>${esc(x.r.vaultName)}</b></div>`).join('')}<p style="margin-top:14px"><button class="go" id="notes">Save ${count(todo.length, 'note')} to vault</button></p>` : '<p>All notes are saved.</p>'}
  ${records().length > todo.length ? '<button class="txt" id="again">Save every note again</button>' : ''}
  <h2>2. Videos</h2>${vids.length ? `<p class="mute">Videos are large, so send them on Wi-Fi, one at a time.</p>${vids.map(v => `<div class="item row"><span class="grow"><b>${esc(v.vaultName)}</b><br><span class="mute">${mb(v) ? `${mb(v).toFixed(0)} MB` : 'No longer on this phone'}</span></span><button data-send="${v.id}"${mb(v) ? '' : ' disabled'}>Save</button></div>`).join('')}` : `<p>${S.videos.length ? 'All videos are saved.' : 'No videos yet.'}</p>`}
  <div class="empty"><h3>Where to save</h3><p style="margin-top:6px">When the share list opens, choose <b>Save to Files</b>, then Google Drive, then the App Sync folder inside your vault’s golf folder:</p><p><b>${esc(VAULT_FOLDER)}</b></p><p>Put videos in its <b>Videos</b> folder. If iPhone says a note already exists, choose Replace.</p></div>`;
  const pics = new Map();
  const drawn = async list => { for (const { r } of list) if (r.pose && !pics.has(r.id)) pics.set(r.id, await reportFile(r, analyseSwing(r, S.height, issuesNow()), `${r.vaultName} report`)); };
  await drawn(records()); if (!alive()) return;       // made beforehand, because iPhone only opens the share list straight after a tap
  const send = async list => {
    const reports = list.map(x => pics.get(x.r.id)).filter(Boolean);
    const make = type => [...list.map(x => new File([text(x)], `${x.r.vaultName}.md`, { type })), ...reports];
    const marks = list.map(x => print(x.r));
    const kind = ['text/markdown', 'text/plain'].find(t => navigator.canShare?.({ files: make(t) }));
    if (kind) { try { await navigator.share({ files: make(kind) }); } catch (e) { if (e.name !== 'AbortError') toast('The share list could not open. Try again.'); return; } }
    else for (const f of make('text/markdown')) { await shareFile(f); await wait(300); }
    for (const [i, x] of list.entries()) { x.r.vaultPrint = marks[i]; await put(x.store, x.r); }
    toast('Marked as saved. Check that the files are in Google Drive.'); if (alive()) route();
  };
  if ($('#notes')) $('#notes').onclick = () => send(todo);
  if ($('#again')) $('#again').onclick = () => send(records());
  main.querySelectorAll('[data-send]').forEach(b => b.onclick = async () => {
    const v = S.videos.find(x => x.id === b.dataset.send), f = files.get(v.id);
    if (!await shareFile(new File([f.blob], v.vaultName + ext(v), { type: f.blob.type || 'video/quicktime' }))) return;
    v.vaultVideo = true; await put('videos', v); toast('Marked as saved. Large files can take a while to reach Google Drive.'); if (alive()) route();
  });
}

/* ---------- putting ---------- */
const PUTT1 = { speed: 1.8, roll: 2.3, seen: true, line: -1.2, past: 0.3, miss: -0.04 }, SHOT1 = { speed: 47, carry: 128, launch: 18.4, height: 24, dir: 1.5, path: 3.2, face: 1.8, attack: -3.4, low: 0.06 };
/** Which numbers are called out, in which order and how. Used by Launch and Putting. */
const callPart = (u, items, ex, what) => `<h2>Call out after each ${what}</h2><p class="mute">Tap in the order you want to hear them. Two or three is best.</p>
  <div class="calls">${Object.entries(items).map(([k, m]) => `<button data-k="${k}" aria-pressed="${u.calls.includes(k)}"><i>${u.calls.indexOf(k) + 1 || ''}</i>${m.name}</button>`).join('')}</div>
  <p class="mute" style="margin-top:10px">You will hear: “${esc(callText(ex, u, items)) || 'nothing'}”</p>
  <div class="row"><button id="try">Hear it</button><button id="voice" aria-pressed="${u.voice}">Voice ${u.voice ? 'on' : 'off'}</button><button id="brief" aria-pressed="${u.brief}">${u.brief ? 'Short' : 'Full'} style</button><button id="ready" aria-pressed="${u.ready}">Say “Ready” ${u.ready ? 'on' : 'off'}</button></div>`;
function callBind(u, items, ex, again) {
  main.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const k = b.dataset.k; u.calls = u.calls.includes(k) ? u.calls.filter(x => x !== k) : [...u.calls, k]; again(); });
  for (const k of ['voice', 'brief', 'ready']) $(`#${k}`).onclick = () => { u[k] = !u[k]; again(); };
  for (const k of ['long', 'speed']) $(`#${k}`).onchange = e => { u[k] = e.target.value; again(); };
  $('#try').onclick = () => say(callText(ex, u, items) || 'Nothing chosen');
}
/** The record of today in a list of days, made when needed. */
const dayRec = (list, start, key) => { const id = `${start}-${today()}`; let r = list.find(x => x.id === id); if (!r) { r = { id, date: today(), [key]: [] }; list.unshift(r); } return r; };
function launchScreen() {
  head('Launch'); const u = S.launch, items = Object.fromEntries(Object.entries(LAUNCH).filter(([k]) => !HIDDEN[u.beside ? 'side' : 'behind'].includes(k))), keep = () => put('kv', { id: 'launch-set', v: u }), day = S.live[0], list = day?.shots || [], show = (k, p) => LAUNCH[k].show(p, u)?.replace(/ (m|yd|mph|m\/s)$/, '') || '–';
  const mean = (a, k) => { const v = a.map(p => p[k]).filter(x => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; }, clubs = [...new Set(list.map(p => p.club))], cols = u.beside ? [['launch', 'Launch'], ['attack', 'Attack'], ['low', 'Low point']] : [['dir', 'Start'], ['path', 'Path'], ['face', 'Face']];
  main.innerHTML = `<p>Measures each full shot with the camera and calls out the numbers. No video is saved.</p><button class="go big" id="start">Start live shots</button>
  <h2>Where is the phone?</h2><div class="row pick"><button id="behind" aria-pressed="${!u.beside}">Behind the ball</button><button id="beside" aria-pressed="${u.beside}">To the side</button></div>
  <ol class="steps" style="margin-top:14px">${(u.beside ? ['Lay the phone on its side on a stand, about 3 m from the ball and 35 cm high. It faces you from across the ball.', 'Move the phone until the ball is inside the blue box. Target to the right.', 'Gives attack angle, low point, ball speed, launch angle, height and carry.'] : ['Stand the phone upright, about 2.5 m behind the ball and 1.2 m high, pointing at the target.', 'Move the phone until the ball is inside the blue box.', 'Gives start direction, club path, face angle, ball speed, launch angle, height and carry. Path and face need about 10 m of visible flight.']).map(t => `<li class="on">${t}</li>`).join('')}</ol>
  <p class="mute">Use bright light and a white ball. Turn off Low Power Mode. Never put the phone in front of the ball.</p>
  ${callPart(u, items, SHOT1, 'shot')}
  <div class="g2" style="margin-top:14px"><label>Distance in<select id="long">${options(['m', 'yd'], u.long)}</select></label><label>Speed in<select id="speed">${options(['mph', 'm/s'], u.speed)}</select></label></div>
  ${list.length ? `<h2>${fd(day.date)}</h2><p>${list.length} shot${list.length === 1 ? '' : 's'}. Averages by club:</p>
  <table><thead><tr><th>Club</th><th>Shots</th><th>Carry (${u.long})</th><th>Speed (${u.speed})</th><th>Launch</th></tr></thead><tbody>${clubs.map(c => { const a = list.filter(p => p.club === c), m = { carry: mean(a, 'carry'), speed: mean(a, 'speed'), launch: mean(a, 'launch') }; return `<tr><td>${esc(c)}</td><td>${a.length}</td><td>${show('carry', m)}</td><td>${show('speed', m)}</td><td>${show('launch', m)}</td></tr>`; }).join('')}</tbody></table>
  <h2>Last shots, phone ${u.beside ? 'to the side' : 'behind'}</h2><table><thead><tr><th>Club</th><th>Carry</th>${cols.map(([, n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${list.filter(p => (p.view === 'side') === u.beside).slice(-20).reverse().map(p => `<tr><td>${esc(p.club)}</td><td>${show('carry', p)}</td>${cols.map(([k]) => `<td>${show(k, p)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <button class="txt bad" id="clear">Delete this day</button>` : ''}
  <p class="mute" style="margin-top:20px">All numbers are estimates from one camera. Carry and height use typical spin for the club. Path and face are worked out from the start and the bend of the ball, not from the club. Attack angle and low point come from three or four pictures of the club head, so they are left out when it is not clear.</p>`;
  const again = () => { keep(); const y = scrollY; launchScreen(); scrollTo(0, y); };
  $('#start').onclick = async () => {
    stayAwake(true); let rec = null;
    await shotLive(u, { keep, drop: () => { rec?.shots.pop(); if (rec) put('kv', rec); }, save: p => { rec = dayRec(S.live, 'launch', 'shots'); rec.shots.push(p); put('kv', rec); } });
    stayAwake(false); if (location.hash === '#launch') launchScreen();
  };
  // Each position has its own list of call-outs, because it measures different things.
  const move = side => { if (side !== u.beside) { const was = u.calls; u.beside = side; u.calls = u.other || (side ? ['carry', 'speed', 'attack'] : ['carry', 'speed', 'dir']); u.other = was; } again(); };
  $('#behind').onclick = () => move(false); $('#beside').onclick = () => move(true);
  callBind(u, items, SHOT1, again);
  if ($('#clear')) $('#clear').onclick = async e => { if (!confirmTap(e.target, 'Tap again to delete')) return; await del(['kv'], day.id); S.live.shift(); launchScreen(); };
}
function puttScreen() {
  head('Putting'); const u = S.putt, keep = () => put('kv', { id: 'putt-set', v: u }), mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const day = S.putts[0], list = day?.putts || [], avg = f => mean(list.map(f).filter(v => v != null)), spread = f => { const v = list.map(f).filter(x => x != null), m = mean(v); return v.length > 2 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1)) : null; };
  const off = avg(p => Math.abs(p.line)), sp = spread(p => p.roll), len = v => u.long === 'ft' ? `${(v / 0.3048).toFixed(1)} ft` : `${Math.round(v * 100)} cm`;
  main.innerHTML = `<p>Measures each putt with the camera and calls out the numbers. No video is saved.</p><button class="go big" id="start">Start live putting</button>
  <h2>Set up</h2><ol class="steps"><li class="on">Put the phone on a stand, 50 cm or higher. A chair or table is fine.</li><li class="on">Place it behind the ball or to the side. Ball and target must both be in the picture.</li><li class="on">Use a white ball on a darker floor, in good light.</li></ol>
  ${callPart(u, PUTT, PUTT1, 'putt')}
  <div class="g2" style="margin-top:14px"><label>Distance in<select id="long">${options(['m', 'ft'], u.long)}</select></label><label>Speed in<select id="speed">${options(['m/s', 'mph'], u.speed)}</select></label></div>
  ${day && list.length ? `<h2>${fd(day.date)}</h2><p>${list.length} putt${list.length === 1 ? '' : 's'}. On average ${off.toFixed(1)}° off line.${sp != null ? ` Roll distance varies by about ±${len(sp)}.` : ''}</p>
  <table><thead><tr><th>Target</th><th>Speed</th><th>Roll</th><th>Start line</th></tr></thead><tbody>${list.slice(-20).reverse().map(p => `<tr><td>${u.long === 'ft' ? `${(p.target / 0.3048).toFixed(1)} ft` : `${p.target} m`}</td><td>${PUTT.speed.show(p, u)}</td><td>${PUTT.roll.show(p, u) || '–'}</td><td>${PUTT.line.show(p, u)}</td></tr>`).join('')}</tbody></table>
  <button class="txt bad" id="clear">Delete this day</button>` : ''}
  <p class="mute" style="margin-top:20px">Numbers are estimates from one camera. “About” means that the ball left the picture, so the end was worked out from how it slowed down.</p>`;
  const again = () => { keep(); const y = scrollY; puttScreen(); scrollTo(0, y); };
  $('#start').onclick = async () => {
    stayAwake(true); let rec = null;
    await puttLive(u, { keep, drop: () => { rec?.putts.pop(); if (rec) put('kv', rec); }, save: p => { rec = dayRec(S.putts, 'putts', 'putts'); rec.putts.push(p); put('kv', rec); } });
    stayAwake(false); if (location.hash === '#putt') puttScreen();
  };
  callBind(u, PUTT, PUTT1, again);
  if ($('#clear')) $('#clear').onclick = async e => { if (!confirmTap(e.target, 'Tap again to delete')) return; await del(['kv'], day.id); S.putts.shift(); puttScreen(); };
}

/* ---------- metronome ---------- */
const STEPS = { bpm: [1, 2, 5, 10], sec: [0.01, 0.05, 0.1, 0.25] };
function tempoScreen() {
  head('Metronome');
  S.unit ??= 'bpm'; S.step ??= 1;
  if (!STEPS[S.unit].includes(S.step)) S.step = STEPS[S.unit][0];
  const sec = S.unit === 'sec', gap = () => 60 / metro.bpm;
  const save = () => put('kv', { id: 'metro', v: { bpm: metro.bpm, group: metro.group, volume: metro.volume, step: S.step, unit: S.unit } });
  const pick = (name, list, cur, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([v, n]) => `<button data-${name}="${v}" aria-pressed="${v === cur}">${n}</button>`).join('')}</div>`;
  main.innerHTML = `${pick('unit', [['bpm', 'Beats a minute'], ['sec', 'Seconds apart']], S.unit, 'How to set the speed')}
  <div class="tempo"><button id="down" aria-label="${sec ? 'Shorter gap' : 'Slower'}">−</button><label><input id="val" inputmode="decimal" autocomplete="off" aria-label="${sec ? 'Seconds between beats' : 'Beats a minute'}"><span id="other"></span></label><button id="up" aria-label="${sec ? 'Longer gap' : 'Faster'}">+</button></div>
  <button class="go big" id="toggle"></button>
  <div class="dots" id="dots" aria-hidden="true"></div>
  <h2>Change speed by</h2>${pick('step', STEPS[S.unit].map(v => [v, sec ? `${v} s` : v]), S.step, 'Step size')}
  <h2>High tone</h2>${pick('group', [[1, 'Off'], [2, 'Every 2'], [3, 'Every 3'], [4, 'Every 4']], metro.group, 'High tone')}
  <p class="mute" style="margin-top:10px">With Every 4, start back on beat 1, reach the top on beat 3 and hit on the high tone. That gives a backswing about twice as long as the downswing. Start slow and pick the speed that feels smooth.</p>
  <label style="margin-top:18px">Volume<input type="range" id="vol" min="0" max="1" step="0.05" value="${metro.volume}"></label>
  <p class="mute">Keep the app open while it plays. It carries on when you change tabs.</p>`;
  const val = $('#val');
  const paint = () => {
    if (document.activeElement !== val) val.value = sec ? gap().toFixed(2) : +metro.bpm.toFixed(1);
    $('#other').textContent = sec ? `${metro.bpm.toFixed(0)} beats a minute` : `${gap().toFixed(2)} seconds apart`;
    $('#toggle').textContent = metro.playing ? 'Stop' : 'Start';
    $('#dots').innerHTML = '<i></i>'.repeat(metro.group);
  };
  const set = v => { if (!Number.isFinite(v) || v <= 0) return false; metro.bpm = clampBpm(sec ? 60 / v : v); save(); paint(); return true; };
  const nudge = d => { val.blur(); const now = sec ? gap() : metro.bpm; set(+(Math.round((now + d * S.step) / S.step) * S.step).toFixed(2)); };
  const hold = (btn, d) => {                              // press and hold to keep changing
    let t, iv; const end = () => { clearTimeout(t); clearInterval(iv); };
    btn.onpointerdown = () => { nudge(d); t = setTimeout(() => iv = setInterval(() => nudge(d), 110), 450); };
    btn.onpointerup = btn.onpointerleave = btn.onpointercancel = end;
    btn.onclick = e => { if (e.detail === 0) nudge(d); };  // keyboard and VoiceOver
    return end;
  };
  const ends = [hold($('#down'), -1), hold($('#up'), 1)];
  val.onfocus = () => val.select();
  val.onchange = () => { const v = Number(val.value.replace(',', '.')); val.blur(); if (!set(v)) { toast('Enter a number.'); paint(); } else if (metro.bpm === MIN || metro.bpm === MAX) toast(`The range is ${MIN} to ${MAX} beats a minute.`); };
  val.onkeydown = e => { if (e.key === 'Enter') val.blur(); };
  $('#toggle').onclick = async () => {
    if (metro.playing) { metroStop(); if (!clock.end) stayAwake(false); }
    else { try { await metroStart(); stayAwake(true); } catch { toast('The sound could not start. Try again.'); } }
    paint();
  };
  $('#vol').oninput = e => { setVolume(+e.target.value); save(); };
  main.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => { S.unit = b.dataset.unit; S.step = STEPS[S.unit][0]; save(); tempoScreen(); });
  main.querySelectorAll('[data-step]').forEach(b => b.onclick = () => { S.step = +b.dataset.step; save(); tempoScreen(); });
  main.querySelectorAll('[data-group]').forEach(b => b.onclick = () => { metro.group = +b.dataset.group; save(); tempoScreen(); });
  metro.onBeat = n => { const d = $('#dots')?.children[n]; if (!d) return; [...$('#dots').children].forEach(x => x.className = ''); void d.offsetWidth; d.className = metro.group > 1 && n === metro.group - 1 ? 'on hi' : 'on'; };
  leave = () => { ends.forEach(f => f()); metro.onBeat = null; };
  paint();
}

/* ---------- settings ---------- */
const TARGETS = [['ftp', 'Face to path, ± °'], ['pathMin', 'Club path from, °'], ['pathMax', 'Club path to, °'], ['sdWood', 'Carry spread, driver and woods, ± m'], ['sdIron', 'Carry spread, irons, ± m'], ['sdWedge', 'Carry spread, wedges, ± m']];
async function offlineReady() { try { const reg = await navigator.serviceWorker?.getRegistration(); const ks = await caches.keys(); return !!reg?.active && ks.some(k => k.startsWith('golf-kit-') && k !== POSE_CACHE); } catch { return false; } }
async function settingsScreen(_, alive) {
  head('Settings', 'plan');
  const ok = await offlineReady(), pose = await poseReady(), est = await navigator.storage?.estimate?.().catch(() => null), kept = await navigator.storage?.persisted?.().catch(() => false);
  if (!alive()) return;
  main.innerHTML = `<div class="empty"><h3>${ok ? 'Ready to use without internet' : 'Not ready for offline use yet'}</h3><p style="margin-top:6px">${ok ? 'The whole app is saved on this phone. Test it once in Airplane Mode.' : 'Stay online and open the app again in a few seconds.'}</p></div>
  <div class="empty"><h3>${pose ? 'Body tracking is saved on this phone' : 'Body tracking is not on this phone yet'}</h3><p style="margin-top:6px">${pose ? 'Swing analysis works without internet.' : 'It is a one-time 24 MB download, then swing analysis works without internet.'}</p>${pose ? '' : '<button class="go" id="pose">Download now</button>'}</div>
  <h2>Storage</h2><p>${est ? `${(est.usage / 1e6).toLocaleString('en-GB', { maximumFractionDigits: 0 })} MB used, with room for about ${((est.quota - est.usage) / 1e9).toFixed(1)} GB. ` : ''}${kept ? 'iPhone has agreed to keep this data.' : 'iPhone may clear this data if the phone runs low on space.'} Keep your original videos in Photos.</p>
  <h2>Vault</h2><p class="mute">Send your notes and videos to your Obsidian vault, only when you choose.</p><a class="btn go" href="#vault" style="text-decoration:none">Save to vault</a>
  <h2>Backup</h2><p class="mute">Saves sessions, rounds, notes and drawings to one file. Videos are not included: share those one at a time from their own page.</p><div class="row"><button class="go" id="bk">Save backup</button><label class="btn">Restore backup<input type="file" id="rs" accept="application/json,.json"></label></div>
  <h2>Targets</h2><form id="t" class="stack">${TARGETS.map(([k, n]) => `<label>${n}<input name="${k}" value="${S.targets[k]}" inputmode="text"></label>`).join('')}<div class="row"><button class="go">Save targets</button></div></form>
  <h2>Camera check</h2><p class="mute">Measures how fast this phone can film inside the app. Needed for the launch monitor.</p><a class="btn go" href="check.html" style="text-decoration:none">Check the camera</a>
  <h2>Version</h2><p>Golf Kit version ${APP}. With internet on, the app updates itself when you open it.</p>
  <h2>Privacy</h2><p>Your videos and shot data stay on this phone. They leave it only when you tap Share or Save to vault yourself.</p>`;
  if ($('#pose')) $('#pose').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Downloading…'; try { await getPose(); } catch { toast('The download did not finish. Check your internet and try again.'); } if (alive()) route(); };
  $('#bk').onclick = async () => {
    const data = { app: 'golf-kit', version: 1, sessions: await all('sessions'), videos: await all('videos'), rounds: await all('rounds'), kv: await all('kv') };
    if (await shareFile(new File([JSON.stringify(data)], `golf-kit-backup-${today()}.json`, { type: 'application/json' }))) toast('Backup file made.');
  };
  $('#rs').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (d.app !== 'golf-kit') throw new Error('Wrong file');
      const safe = x => x && typeof x.id === 'string' && /^[\w-]+$/.test(x.id);
      await tx(['sessions', 'videos', 'rounds', 'kv'], 'readwrite', t => { for (const s of ['sessions', 'videos', 'rounds', 'kv']) (d[s] || []).filter(safe).forEach(x => t.objectStore(s).put(x)); });
      await load(); toast('Backup restored.'); route();
    } catch { toast('That is not a Golf Kit backup file.'); }
  };
  $('#t').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target), v = {};
    for (const [k, n] of TARGETS) { v[k] = Number(String(f.get(k)).replace(/[−–]/, '-')); if (!Number.isFinite(v[k]) || String(f.get(k)).trim() === '') return toast(`Check “${n}”.`); }
    if (v.pathMin >= v.pathMax || v.ftp <= 0) return toast('Check the path and face targets.');
    S.targets = v; await put('kv', { id: 'targets', v }); toast('Targets saved.');
  };
}

/* ---------- start ---------- */
addEventListener('hashchange', route);
addEventListener('unhandledrejection', e => { console.error(e.reason); toast('Something went wrong. Your saved data is safe.'); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && (clock.end || metro.playing)) stayAwake(true); });
if ('serviceWorker' in navigator) {
  // Update to a new version by itself: look for one each time the app is opened, and reload once nothing is running.
  const busy = () => document.querySelector('.sheet, .guide') || clock.end || metro.playing || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName), had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; const go = () => busy() ? setTimeout(go, 3000) : location.reload(); go(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy()) navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {}); });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(async () => { if (!await poseReady()) await getPose(); }).catch(console.warn);
try { await load(); await route(); } catch (e) { console.error(e); main.innerHTML = '<div class="empty"><h3>The app could not open its storage</h3><p>Turn off Private Browsing, or close and open the app again.</p></div>'; }
