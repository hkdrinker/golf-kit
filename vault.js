// Turns saved records into Obsidian notes. Nothing here sends anything: app.js hands the files to the share sheet.
import { METRICS, stats, shotCount } from './trackman.js';
import { ANGLES, LEVEL, checkText, valueText } from './swing.js';
import { FIXES, analyse } from './coach.js';

const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const parts = s => String(s).split('-');
const nice = s => { const [y, m, d] = parts(s); return `${d}-${MON[m - 1]}-${y.slice(2)}`; };
const short = s => nice(s).replace(/-/g, '');
const cell = s => String(s ?? '').replace(/[|\r\n]+/g, ' ').trim();
const safe = s => cell(s).replace(/[\\/:*?"<>#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const num = (k, v) => v == null ? '' : v.toFixed(METRICS[k].dp);
const yaml = o => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${typeof v === 'string' && k !== 'date' && k !== 'tags' ? JSON.stringify(v) : v}`).join('\n')}\n---\n`;
const table = (h, rows) => `| ${h.join(' | ')} |\n|${h.map(() => '---').join('|')}|\n${rows.map(r => `| ${r.map(cell).join(' | ')} |`).join('\n')}\n`;
const head = k => METRICS[k].name + (METRICS[k].unit ? ` (${METRICS[k].unit})` : '');
const foot = '\nRelated: [[Golf Improvement Plan]]\n';
const stamp = () => nice(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10));

/** A file name that no other record uses. Once given, a record keeps its name so a later save replaces the same note. */
export function nameFor(rec, type, taken) {
  if (rec.vaultName) return rec.vaultName;
  const what = type === 'session' ? 'Golf Session' : type === 'putts' ? 'Golf Putting' : type === 'launch' ? 'Golf Launch' : type === 'round' ? `Golf Round${rec.course ? ` (${safe(rec.course)})` : ''}` : `Golf ${rec.type === 'shot' ? 'Shot' : 'Swing'} (${safe(rec.club)})`;
  const base = `${what}_${short(rec.date)}`;
  let n = base, i = 2;
  while (taken.has(n.toLowerCase())) n = `${base} ${i++}`;
  return n;
}

export function sessionNote(s, targets) {
  const keys = Object.keys(METRICS).filter(k => s.clubs.some(c => stats(c)[k]));
  const issues = analyse(s, targets);
  let o = yaml({ title: `Golf Session ${nice(s.date)}`, type: 'golf-session', date: s.date, shots: s.clubs.reduce((a, c) => a + shotCount(c), 0), tags: '[golf, session]' });
  o += `\n# Golf Session ${nice(s.date)}\n\nSource: ${s.manual ? 'averages typed by hand' : 'Trackman report'}. Saved from Golf Kit on ${stamp()}.\n`;
  if (issues[0]) o += `\n**Main thing to fix:** ${FIXES[issues[0].fix].title}. ${FIXES[issues[0].fix].why}\n`;
  o += `\n## Averages\n${table(['Club', 'Shots', ...keys.map(head), 'Carry spread (± m)'], s.clubs.map(c => { const q = stats(c); return [c.name, shotCount(c), ...keys.map(k => num(k, q[k]?.avg)), q.carry?.sd == null ? '' : q.carry.sd.toFixed(1)]; }))}\nCarry spread is the standard deviation, the same as Consistency in Trackman.\n`;
  for (const c of s.clubs) if (c.shots?.length) {
    const ks = keys.filter(k => c.shots.some(x => x[k] != null));
    o += `\n## ${cell(c.name)}\n${table(['Shot', ...ks.map(head)], c.shots.map((x, i) => [i + 1, ...ks.map(k => k === 'carry' ? x[k]?.toFixed(1) ?? '' : num(k, x[k]))]))}`;
  }
  return o + foot;
}

export function roundNote(r, fields) {
  const rows = fields.filter(([k]) => r[k] != null);
  return yaml({ title: `Golf Round ${nice(r.date)}`, type: 'golf-round', date: r.date, course: r.course || '', ...(r.score != null ? { score: r.score } : {}), tags: '[golf, round]' })
    + `\n# Golf Round ${nice(r.date)}\n\n${r.course ? `Course: ${cell(r.course)}. ` : ''}Saved from Golf Kit on ${stamp()}.\n\n${rows.length ? table(['Item', 'Result'], rows.map(([k, n]) => [n, r[k]])) : ''}${r.note ? `\n## What cost the most shots\n${r.note}\n` : ''}${foot}`;
}

export function videoNote(v, videoFile, res) {
  const swing = v.type === 'swing', m = v.marks || {};
  let o = yaml({ title: `Golf ${swing ? 'Swing' : 'Shot'} ${nice(v.date)}`, type: swing ? 'golf-swing' : 'golf-shot', date: v.date, club: v.club, ...(swing ? { angle: v.angle } : {}), tags: `[golf, ${swing ? 'swing' : 'shot'}]` });
  o += `\n# Golf ${swing ? 'Swing' : 'Shot'} ${nice(v.date)}, ${cell(v.club)}\n\n${swing ? `Filmed ${ANGLES[v.angle].name.toLowerCase()}. ` : ''}Saved from Golf Kit on ${stamp()}.\n`;
  if (res) {
    const f = res.fix?.advice;
    if (f) o += `\n**Fix this first:** ${f.fix}. ${f.why}\n\n## Drills\n${f.drills.map((d, i) => `${i + 1}. ${d}`).join('\n')}\n`;
    if (res.strengths.length) o += `\n## Strong points\n${res.strengths.map(c => `- ${c.name}: ${valueText(c)}`).join('\n')}\n`;
    o += `\n## Compared with good players\n${table(['Check', 'You', 'Good players', 'Result', 'Basis'], res.checks.map(c => [c.name, valueText(c), checkText(c), c.level ? LEVEL[c.level].word : '', c.basis]))}\nMeasured from one phone camera, so treat numbers as estimates.\n\n![[${v.vaultName} report.jpg]]\n`;
  }
  if (v.note) o += `\n## Notes\n${v.note}\n`;
  if (Object.keys(m).length) o += `\n## Key positions\n${table(['Position', 'Time in video (s)'], ['address', 'top', 'impact', 'finish'].filter(k => m[k] != null).map(k => [k[0].toUpperCase() + k.slice(1), m[k].toFixed(2)]))}`;
  return o + `\n## Video\n![[${videoFile}]]\n` + foot;
}

export function puttNote(d) {
  return yaml({ title: `Golf Putting ${nice(d.date)}`, type: 'golf-putting', date: d.date, putts: d.putts.length, tags: '[golf, putting]' })
    + `\n# Golf Putting ${nice(d.date)}\n\nMeasured live with the phone camera, so treat the numbers as estimates. Saved from Golf Kit on ${stamp()}.\n\n${table(['Putt', 'Target (m)', 'Speed (m/s)', 'Roll (m)', 'Start line (°, minus = left)', 'Past target (cm)'], d.putts.map((p, i) => [i + 1, p.target, p.speed.toFixed(2), p.roll == null ? '' : `${p.seen ? '' : 'about '}${p.roll.toFixed(2)}`, p.line.toFixed(1), p.past == null ? '' : Math.round(p.past * 100)]))}${foot}`;
}

export function launchNote(d) {
  const n = (v, dp = 1) => v == null ? '' : v.toFixed(dp);
  return yaml({ title: `Golf Launch ${nice(d.date)}`, type: 'golf-launch', date: d.date, shots: d.shots.length, tags: '[golf, launch]' })
    + `\n# Golf Launch ${nice(d.date)}\n\nMeasured live with the phone camera, so treat the numbers as estimates. Saved from Golf Kit on ${stamp()}.\n\n${table(['Shot', 'Club', 'Phone', 'Carry (m)', 'Ball speed (m/s)', 'Launch (°)', 'Height (m)', 'Start (°, minus = left)', 'Path (°)', 'Face (°)', 'Attack (°, minus = down)', 'Low point (cm, plus = after ball)'], d.shots.map((p, i) => [i + 1, p.club, p.view, n(p.carry, 0), n(p.speed), n(p.launch), n(p.height, 0), n(p.dir), n(p.path), n(p.face), n(p.attack), p.low == null ? '' : n(p.low * 100, 0)]))}${foot}`;
}
