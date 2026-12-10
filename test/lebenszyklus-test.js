// Lebenszyklus (ADR 0027, Abschnitt 7; Issue #157, Schritt 4, Ziel Z14): Takte und Verbindungen laufen nur zwischen start() und
// stop(). Teil 1 prüft lib/sse.js mit nachgebildeten Timern. Teil 2 startet test/lebenszyklus-kind.js: Module mit Ereignisströmen
// und der Statistik-Dienst mit offenen Verbindungen; nach stop() muss der Kindprozess von selbst enden, ohne process.exit.
'use strict';
const path = require('path');
const { spawn } = require('child_process');
const { createSsePinger } = require('../lib/sse');

const results = [];
const check = (name, cond, info = '') => results.push({ name, ok: Boolean(cond), info: typeof info === 'string' ? info : JSON.stringify(info) });
const END_WAIT_MS = 15000;   // echte Frist: so lange darf der Kindprozess für Aufbau, stop() und Ende brauchen

(async () => {
  // ── Teil 1: ein Takt je Bereich ──
  const timers = [];
  const fakeRes = () => ({ written: [], ended: false, write(x) { this.written.push(x); }, end() { this.ended = true; } });
  let open = [fakeRes(), fakeRes()];
  const pinger = createSsePinger({ targets: () => open, intervalMs: 30000,
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearTimer: t => { t.cleared = true; } });
  check('S1 Vor start(): kein Takt', timers.length === 0 && !pinger.running());
  pinger.start();
  pinger.start();
  timers[0].fn();
  check('S2 start(): genau ein Takt mit dem Abstand, Lebenszeichen an alle offenen Verbindungen', timers.length === 1 && timers[0].ms === 30000 && pinger.running()
    && open.every(r => r.written.join() === ': ping\n\n'), timers.map(t => t.ms));
  const all = [...open];
  open = [...open];
  const ends = all.map(r => { const end = r.end.bind(r); r.end = () => { end(); open = open.filter(x => x !== r); }; return r; });   // wie req.on('close')
  pinger.stop();
  check('S3 stop(): Takt angehalten, alle Verbindungen beendet (auch wenn das Schließen die Liste ändert)', timers[0].cleared && !pinger.running()
    && ends.every(r => r.ended) && open.length === 0);

  // ── Teil 2: Prozess endet nach stop() von selbst ──
  const child = spawn(process.execPath, [path.join(__dirname, 'lebenszyklus-kind.js')], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  const exited = await new Promise(resolve => {
    const timer = setTimeout(() => { child.kill(); resolve(null); }, END_WAIT_MS);
    child.on('exit', code => { clearTimeout(timer); resolve(code); });
  });
  const lines = out.split(/\r?\n/).filter(l => /^(OK|FAIL) /.test(l));
  check('L1–L2 im Kindprozess: Ströme offen, nach stop() vom Server beendet', lines.length === 2 && lines.every(l => l.startsWith('OK')), lines.join(' | ') || out.slice(0, 400));
  check('L3 Nach stop() endet der Prozess von selbst, ohne process.exit (kein Takt, keine Verbindung mehr)', exited === 0 && out.includes('ENDE-ERREICHT'),
    exited === null ? `nach ${END_WAIT_MS / 1000} s noch nicht beendet` : `Exit ${exited}`);

  for (const x of results) console.log(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : `  -> ${x.info}`}`);
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
