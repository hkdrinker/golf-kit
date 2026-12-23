// Reads a Trackman PDF report on the device. Columns are found from the report's
// own headings, so it still works when the tiles or their order change.
export const METRICS = {
  speed:  { name: 'Club speed',    unit: 'm/s', dp: 1, re: /^clubspeed/ },
  smash:  { name: 'Smash factor',  unit: '',    dp: 2, re: /^smash/ },
  attack: { name: 'Attack angle',  unit: '°',   dp: 1, re: /^attack/ },
  path:   { name: 'Club path',     unit: '°',   dp: 1, re: /^clubpath/ },
  face:   { name: 'Face angle',    unit: '°',   dp: 1, re: /^faceang/ },
  ftp:    { name: 'Face to path',  unit: '°',   dp: 1, re: /^faceto/ },
  loft:   { name: 'Dynamic loft',  unit: '°',   dp: 1, re: /^dyn/ },
  launch: { name: 'Launch angle',  unit: '°',   dp: 1, re: /^launchang/ },
  spin:   { name: 'Spin rate',     unit: 'rpm', dp: 0, re: /^spinrate/ },
  carry:  { name: 'Carry',         unit: 'm',   dp: 0, re: /^carry/ },
  land:   { name: 'Landing angle', unit: '°',   dp: 1, re: /^land/ },
  ball:   { name: 'Ball speed',    unit: 'm/s', dp: 1, re: /^ballspeed/ },
  total:  { name: 'Total',         unit: 'm',   dp: 0, re: /^total/ },
};

const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
const UNIT = /^(m\/s|mph|km\/h|deg|rpm|m|yds?|ft|cm|in|s|%)$/i;
const VALUE = /^(-|[-−–]?\d[\d,]*(\.\d+)?)$/;
const convert = (v, u) => {
  u = (u || '').toLowerCase();
  if (u === 'mph') return v * 0.44704;
  if (u === 'km/h') return v / 3.6;
  if (u.startsWith('yd')) return v * 0.9144;
  if (u === 'ft') return v * 0.3048;
  return v;
};

const toRows = items => {
  const rows = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - it.y) < 4) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  rows.forEach(r => r.items.sort((a, b) => a.x - b.x));
  return rows;
};

/** pages: [[{str,x,y,w}]] with y growing upwards. */
export function parseReport(pages) {
  const all = pages.flat().map(i => i.str).join(' ');
  const iso = all.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/), us = all.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/);
  const p2 = n => String(n).padStart(2, '0');
  const date = iso ? iso[0] : us ? `${us[3]}-${p2(us[1])}-${p2(us[2])}` : '';
  const clubs = [];
  const warnings = [];
  let cols = null, cur = null;

  for (const page of pages) {
    const rows = toRows(page.map(i => ({ ...i, str: i.str.trim() })).filter(i => i.str));
    rows.forEach((row, ri) => {
      const t = row.items;
      const units = t.filter(i => UNIT.test(i.str));
      if (units.length >= 4) {
        const c = units.map(u => ({ x: u.x + u.w / 2, unit: u.str, words: [] }));
        const gap = Math.min(...c.slice(1).map((u, i) => u.x - c[i].x));
        // headings: the lines just above the units
        const heads = [];
        let title = null;
        for (let k = ri - 1; k >= 0 && k >= ri - 6; k--) {
          const aligned = rows[k].items.filter(i => i.x + i.w / 2 > c[0].x - gap * 0.6);
          if (aligned.length && rows[k].y - row.y < 45) heads.unshift(...aligned);
          else { title = rows[k].items; break; }
        }
        // Some headings (smash factor) have no unit under them: give them their own column.
        for (const h of heads) {
          const hx = h.x + h.w / 2;
          if (!c.some(u => Math.abs(u.x - hx) < gap * 0.45)) c.push({ x: hx, unit: '', words: [] });
        }
        for (const h of heads) {
          const hx = h.x + h.w / 2;
          c.reduce((a, b) => Math.abs(a.x - hx) < Math.abs(b.x - hx) ? a : b).words.push(h.str);
        }
        c.forEach(u => { const n = norm(u.words.join('')); u.key = Object.keys(METRICS).find(k => METRICS[k].re.test(n)); });
        cols = c;
        cols.tol = gap * 0.6;
        const words = (title || []).map(i => i.str).join(' ').split(/\s+/).filter(Boolean);
        const code = words[0] || 'Club ' + (clubs.length + 1);
        cur = clubs.find(k => k.club === code);
        if (!cur) clubs.push(cur = { club: code, name: (words.slice(1).join(' ') || code).replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/^(\d+)(?=[A-Za-z])/, '$1 '), shots: [] });
        return;
      }
      if (!cols || !cur) return;
      const isShot = /^\d+\.$/.test(t[0].str), isAvg = /^average/i.test(t[0].str), isCon = /^consist/i.test(t[0].str);
      if (!isShot && !isAvg && !isCon) return;
      const rec = {};
      for (const i of t.slice(1)) {
        if (!VALUE.test(i.str) || i.str === '-') continue;
        const x = i.x + i.w / 2;
        const col = cols.reduce((a, b) => Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b);
        if (!col.key || Math.abs(col.x - x) > cols.tol) continue;
        rec[col.key] = convert(Number(i.str.replace(/,/g, '').replace(/[−–]/, '-')), col.unit);
      }
      if (isShot) cur.shots.push(rec);
      else if (isAvg) cur.reportAvg = rec;
    });
  }
  const kept = clubs.filter(c => c.shots.length);
  for (const c of kept) {
    // Compare our averages with the ones printed in the report.
    const s = stats(c);
    for (const k in c.reportAvg || {}) {
      const tol = Math.max(0.11, 0.6 * 10 ** -METRICS[k].dp, Math.abs(c.reportAvg[k]) * 0.002);
      if (s[k] && Math.abs(s[k].avg - c.reportAvg[k]) > tol) warnings.push(`${c.name}: ${METRICS[k].name.toLowerCase()} average differs from the report (${s[k].avg.toFixed(2)} vs ${c.reportAvg[k]})`);
    }
    delete c.reportAvg;
  }
  return { date, clubs: kept, warnings };
}

export async function readPdf(file) {
  const pdfjs = await import('./vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent();
    pages.push(tc.items.filter(i => i.str).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
  }
  await doc.destroy();
  return parseReport(pages);
}

/** Average and spread (standard deviation, as Trackman's "Consistency") per metric. */
export function stats(club) {
  const out = {};
  if (club.manual) { for (const k in club.manual) out[k] = { avg: club.manual[k], sd: k === 'carry' ? club.manualSd ?? null : null, n: club.n }; return out; }
  for (const k in METRICS) {
    const v = club.shots.map(s => s[k]).filter(Number.isFinite);
    if (!v.length) continue;
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    out[k] = { avg, sd: v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - avg) ** 2, 0) / v.length) : null, n: v.length };
  }
  return out;
}
export const shotCount = c => c.manual ? c.n : c.shots.length;
