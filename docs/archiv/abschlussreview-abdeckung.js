// Abschlussreview ADR 0027. Aufruf: NODE_V8_COVERAGE=<ordner> npm test; dann node abschlussreview-abdeckung.js <ordner> <repo-wurzel>
// Funktionsabdeckung aus NODE_V8_COVERAGE-Rohdaten (auch Kindprozesse): eine Funktion gilt als abgedeckt,
// wenn sie in irgendeinem Prozess mindestens einmal lief. Nur projekteigene Dateien ohne test/ und node_modules.
const fs = require('fs'), path = require('path');
const [dir, root] = process.argv.slice(2);
const fns = new Map();   // datei -> Map(start -> abgedeckt)
for (const f of fs.readdirSync(dir)) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const s of data.result) {
    if (!s.url.startsWith('file://')) continue;
    const file = decodeURIComponent(s.url.slice(7));
    if (!file.startsWith(root + '/') || /\/(test|node_modules|scripts)\//.test(file.slice(root.length))) continue;
    const rel = file.slice(root.length + 1);
    if (!fns.has(rel)) fns.set(rel, new Map());
    const m = fns.get(rel);
    for (const fn of s.functions) {
      if (!fn.functionName && fn.ranges[0].startOffset === 0) continue;   // Modul-Hülle
      const k = fn.ranges[0].startOffset + ':' + fn.ranges[0].endOffset;
      m.set(k, (m.get(k) || false) || fn.ranges[0].count > 0);
    }
  }
}
let t = 0, c = 0; const rows = [];
for (const [file, m] of fns) { const ft = m.size, fc = [...m.values()].filter(Boolean).length; t += ft; c += fc; rows.push([file, fc, ft]); }
rows.sort((a, b) => a[0].localeCompare(b[0]));
for (const [f, fc, ft] of rows) console.log(`${f}\t${fc}/${ft}\t${(100 * fc / ft).toFixed(1)} %`);
console.log(`GESAMT\t${c}/${t}\t${(100 * c / t).toFixed(1)} %\tDateien ${rows.length}`);
