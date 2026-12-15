// Einlesen der UBOAT-Spielstände (Issue #92): Rückfall beim Start, Mindestabstand, Datei ändert sich beim Lesen, Messung.
// Ohne Server: createUboatCrew mit kurzen Zeiten in einem eigenen Arbeitsverzeichnis, erzeugte Spielstände (test/uboat-fixture.js).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const fx = require('./uboat-fixture');
const { createUboatCrew } = require('../lib/uboat-crew');
const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (cond, ms = 5000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await sleep(20); return cond(); };

function setup(name) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  const savesDir = path.join(root, 'UBOAT', 'Saves');
  fs.mkdirSync(savesDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'UBOAT', 'Data Sheets'));
  fs.writeFileSync(path.join(root, 'UBOAT', 'Data Sheets', 'UBOAT - Locales.dat'), fx.buildLocales(fx.DEFAULT_LOCALES));
  const logs = [];
  const save = (file, crew, ageMs = 0) => {
    const f = path.join(savesDir, file);
    fs.writeFileSync(f, Buffer.isBuffer(crew) ? crew : fx.buildSave({ crew }));
    if (ageMs) fs.utimesSync(f, new Date(Date.now() - ageMs), new Date(Date.now() - ageMs));
  };
  const crew = opts => createUboatCrew({ savesDir, log: (level, msg) => logs.push(msg), settleMs: 50, pollMs: 60000, ...opts });
  return { root, savesDir, logs, save, crew, has: re => logs.some(l => re.test(l)) };
}
const BROKEN = Buffer.from('kein deflate');
const mitStufe = level => fx.DEFAULT_CREW.map(c => (c.name === 'Kormoran' ? { ...c, level } : c));

(async () => {
  // E1–E3: Rückfall beim Start
  {
    const t = setup('ub-rueck');
    t.save('Aelter.save', mitStufe(1), 7200e3); t.save('Alt.save', mitStufe(2), 3600e3); t.save('Neu.save', BROKEN);
    const c = t.crew({ fallbackMaxAgeMs: 24 * 3600e3 }); c.start();
    const s = c.getState();
    check('E1 Neuester nicht lesbar: der nächstältere gilt', s.source === 'Alt.save' && s.fallbackFrom === 'Neu.save' && t.has(/Rückfall: neuester Spielstand „Neu\.save“ nicht lesbar, es gilt „Alt\.save“/), t.logs.join(' | '));
    await sleep(300);
    check('E2 Der unveränderte neueste wird nicht dauernd neu versucht', t.logs.filter(l => /„Neu\.save“ nicht lesbar \(/.test(l)).length === 1, t.logs.join(' | '));
    t.save('Neu.save', mitStufe(3));
    await waitFor(() => c.getState().source === 'Neu.save');
    check('E3 Kommt der neueste lesbar nach, gilt er', c.getState().source === 'Neu.save' && c.getState().fallbackFrom === null && c.getState().crew.find(m => m.name === 'Kormoran').level === 3);
    c.stop();
  }
  // E4: zu alt für den Rückfall; ohne Einstellung gar kein Rückfall
  {
    const t = setup('ub-alt');
    t.save('Alt.save', mitStufe(2), 30 * 3600e3); t.save('Neu.save', BROKEN);
    const c = t.crew({ fallbackMaxAgeMs: 24 * 3600e3 }); c.start();
    const d = setup('ub-aus'); d.save('Alt.save', mitStufe(2), 3600e3); d.save('Neu.save', BROKEN);
    const off = d.crew({}); off.start();
    check('E4 Kein Rückfall auf Spielstände älter als die Grenze, keiner ohne Einstellung', c.getState().source === null && off.getState().source === null && !d.has(/Rückfall/), t.logs.join(' | '));
    c.stop(); off.stop();
  }
  // E5–E7: Mindestabstand; reload sofort
  {
    const t = setup('ub-abstand');
    t.save('A.save', mitStufe(1), 60e3);
    const c = t.crew({ minIntervalMs: 800 }); const started = Date.now(); c.start();
    t.save('B.save', mitStufe(2));
    await waitFor(() => t.has(/Neuer Spielstand „B\.save“ – gelesen wird um/), 3000);
    check('E5 Neuer Spielstand vor Ablauf des Abstands: noch nicht gelesen, einmal angekündigt', c.getState().source === 'A.save' && t.logs.filter(l => /gelesen wird um/.test(l)).length === 1, t.logs.join(' | '));
    await waitFor(() => c.getState().source === 'B.save', 3000);
    check('E6 Nach Ablauf automatisch gelesen', c.getState().source === 'B.save' && Date.now() - started >= 800);
    t.save('C.save', mitStufe(3));
    check('E7 uboat reload liest sofort, trotz Abstand', c.reload() === true && c.getState().source === 'C.save');
    c.stop();
  }
  // E8: Datei ändert sich beim Lesen
  {
    const t = setup('ub-lesen');
    t.save('A.save', mitStufe(1), 60e3);
    const c = t.crew({}); c.start();
    const file = path.join(t.savesDir, 'B.save');
    t.save('B.save', mitStufe(2));
    const realRead = fs.readFileSync; let grew = false;
    fs.readFileSync = function (f, ...rest) {
      const out = realRead.call(fs, f, ...rest);
      if (f === file && !grew) { grew = true; fs.appendFileSync(file, Buffer.alloc(10)); fs.writeFileSync(file, fx.buildSave({ crew: mitStufe(4) })); }   // Spiel schreibt weiter
      return out;
    };
    await waitFor(() => c.getState().source === 'B.save', 4000);
    fs.readFileSync = realRead;
    check('E8 Änderung beim Lesen: halber Stand verworfen, kein Fehler, danach der fertige gelesen', grew && t.has(/„B\.save“ änderte sich beim Lesen/) && !t.has(/nicht lesbar/)
      && c.getState().source === 'B.save' && c.getState().crew.find(m => m.name === 'Kormoran').level === 4 && c.getState().error === null, t.logs.join(' | '));
    c.stop();
  }
  // E10: Spieltexte fehlen (das Spiel löscht sie beim Start): einmal warnen, beim nächsten Spielstand wieder versuchen
  {
    const t = setup('ub-texte');
    const locales = path.join(t.root, 'UBOAT', 'Data Sheets', 'UBOAT - Locales.dat');
    fs.rmSync(locales);
    t.save('A.save', mitStufe(1), 60e3);
    const c = t.crew({}); c.start();
    t.save('B.save', mitStufe(2));
    await waitFor(() => c.getState().source === 'B.save');
    const warnings = t.logs.filter(l => l.startsWith('[UBOAT] Spieltexte nicht gefunden')).length;
    fs.writeFileSync(locales, fx.buildLocales(fx.DEFAULT_LOCALES));
    t.save('C.save', mitStufe(3));
    await waitFor(() => c.getState().source === 'C.save');
    check('E10 Spieltexte fehlen: einmal gewarnt, beim nächsten Spielstand wieder da', warnings === 1 && c.getState().textsMissing === false
      && t.has(/^\[UBOAT\] Spieltexte wieder gefunden/), t.logs.join(' | '));
    c.stop();
  }
  // E9: Messung
  {
    const t = setup('ub-mess');
    t.save('A.save', mitStufe(1));
    const c = t.crew({}); c.start();
    const m = c.getState().lastLoad;
    check('E9 Messung je Einlesen: Dauer aufgeteilt, Größe, Rechenzeit, Logzeile', m && [m.totalMs, m.readMs, m.parseMs, m.buildMs, m.cpuMs].every(Number.isInteger)
      && m.bytes === fs.statSync(path.join(t.savesDir, 'A.save')).size && m.totalMs >= m.parseMs && t.has(/^\[UBOAT\] Einlesen: \d+ ms blockiert \(lesen \d+, auswerten \d+, aufbereiten \d+ ms\), \d+,\d MB, Rechenzeit \d+ ms$/), JSON.stringify(m));
    c.stop();
  }
  for (const x of results) console.log(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : '  -> ' + x.info}`);
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
