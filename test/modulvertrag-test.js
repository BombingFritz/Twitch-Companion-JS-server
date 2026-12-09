// Vertrag je Modul (Issue #157, Schritt 1c): vergleicht, was jedes Modul nach außen anmeldet, mit modules/<name>/vertrag.json.
// Ohne Server, mit Platzhalter-ctx (test/modul-vertrag.js). Eine gewollte Änderung nimmt die Datei des Moduls im selben PR neu auf.
// Aufruf: node test/modulvertrag-test.js <server.js>                      vergleichen
//         node test/modulvertrag-test.js <server.js> aufnehmen [<modul>]  Dateien schreiben (alle oder eines)
'use strict';
const fs = require('fs'), path = require('path');
const { snapshotModule, moduleDirs } = require('./modul-vertrag');

const root = path.dirname(path.resolve(process.argv[2] || path.join(__dirname, '..', 'server.js')));
const mode = process.argv[3] || 'vergleichen';
const only = process.argv[4];
const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });

function differences(base, now, prefix = '') {
  const out = [];
  for (const k of new Set([...Object.keys(base), ...Object.keys(now)])) {
    const p = prefix ? `${prefix}.${k}` : k;
    const a = base[k], b = now[k];
    if (Array.isArray(a) && Array.isArray(b)) {
      const sa = a.map(x => JSON.stringify(x)), sb = b.map(x => JSON.stringify(x));
      for (const x of sa) if (!sb.includes(x)) out.push(`${p}: fehlt ${x}`);
      for (const x of sb) if (!sa.includes(x)) out.push(`${p}: neu ${x}`);
    } else if (a && b && typeof a === 'object' && typeof b === 'object') out.push(...differences(a, b, p));
    else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${p}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  }
  return out;
}

(async () => {
  for (const dir of moduleDirs(root).filter(d => !only || d === only)) {
    const file = path.join(root, 'modules', dir, 'vertrag.json');
    let snap;
    try { snap = await snapshotModule(root, dir); } catch (err) { check(`${dir}: auslesen`, false, err.message); continue; }
    if (mode === 'aufnehmen') {
      fs.writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`);
      check(`${dir}: aufgenommen`, true);
      continue;
    }
    if (!fs.existsSync(file)) { check(`${dir}: vertrag.json vorhanden`, false, `neu aufnehmen: node test/modulvertrag-test.js server.js aufnehmen ${dir}`); continue; }
    const diffs = differences(JSON.parse(fs.readFileSync(file, 'utf8')), snap);
    check(`${dir}: wie in modules/${dir}/vertrag.json`, diffs.length === 0, diffs.slice(0, 10).join(' | '));
  }
  for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.ok ? '' : `  -> ${r.info}`}`);
  process.exit(results.every(r => r.ok) ? 0 : 1);
})();
