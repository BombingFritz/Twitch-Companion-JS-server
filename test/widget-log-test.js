// Meldungen der Widgets ins Server-Log und Debug-Schalter je Widget (Issue #100, docs/specs/widget-meldungen.md).
// Modul modules/clients an einer echten Express-App mit Herkunftsprüfung des Kerns, ohne server.js, eigenes Arbeitsverzeichnis.
'use strict';
const http = require('http'), express = require('express'), fs = require('fs'), os = require('os'), path = require('path');
const { cleanMessage, createRateLimit } = require('../lib/widget-log');
const { createClientsModule } = require('../modules/clients');
const { createAccess } = require('../core/http');
const { createLog } = require('../core/log');
const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });

// ── reine Logik ──
check('W1 Text: eine Zeile, ohne Steuerzeichen, gekürzt; leer oder kein Text: null', cleanMessage('  a\r\nb\tc\u0000d  ', 300) === 'a b c d'
  && cleanMessage('x'.repeat(305), 300) === `${'x'.repeat(300)} … (gekürzt)` && cleanMessage('   ', 300) === null && cleanMessage(42, 300) === null);
{
  let t = 0; const r = createRateLimit({ perMinute: 2, maxKeys: 2, now: () => t });
  const a = [r.take('a'), r.take('a'), r.take('a'), r.take('a')];
  t = 60000; const later = r.take('a');
  r.take('b'); r.take('c');
  check('W2 Menge je Widget und Minute begrenzt, erste verworfene markiert, neue Minute wieder frei, Zahl der Namen begrenzt',
    a[0].ok && a[1].ok && !a[2].ok && a[2].firstDrop && !a[3].firstDrop && a[2].retryAfterS === 60 && later.ok, JSON.stringify(a));
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-log-')); process.chdir(dir);
  const out = []; const real = { log: console.log, warn: console.warn, error: console.error };
  const log = createLog({ redactions: [], redactedText: '<entfernt>', privateAddressText: '<privat>', bufferLines: 100, maxChars: 4000, errorLogFile: './error_log.json', errorLogMax: 100, writeJson: (f, d) => fs.writeFileSync(f, JSON.stringify(d)) });
  for (const m of ['log', 'warn', 'error']) console[m] = (...a) => out.push(`${m} ${a.join(' ')}`);
  log.installConsole();
  const app = express();
  const access = createAccess({ port: 1, corsOrigins: '', defaultOrigins: ['null'], loopbackAddresses: ['127.0.0.1', '::ffff:127.0.0.1', '::1'], loopbackHostnames: ['127.0.0.1'], logIfChanged: () => {} });
  access.install(app);
  const writes = [];
  const mod = createClientsModule({ sanitize: log.sanitize, writeJson: (f, d) => { writes.push(f); fs.writeFileSync(f, JSON.stringify(d)); }, isLocalWidgetRequest: access.isLocalWidgetRequest,
    requireAdminWrite: (req, res, next) => next(), adminJsonLimit: '4kb' });
  app.use(mod.middleware); mod.routes.widget(app); mod.routes.admin(app);   // wie der Modul-Host: middleware vor den Routen
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const port = server.address().port;
  const call = (method, p, body, headers = {}) => new Promise((ok, fail) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, headers: { Host: '127.0.0.1', ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } },
      r => { let d = ''; r.on('data', x => d += x); r.on('end', () => ok({ status: r.statusCode, body: d ? JSON.parse(d) : null })); });
    req.on('error', fail); req.end(data);
  });
  const LOG = '/api/widget/log?client=coinflip&client_version=0.7.0';
  const lines = re => out.filter(l => re.test(l));

  let r = await call('POST', LOG, { level: 'error', message: 'Chat-Nachricht nicht gesendet (HTTP 403)' }, { Origin: 'null' });
  check('W3 Fehler: Zeile mit Widget-Name als Fehler, im Fehlerprotokoll', r.status === 200 && r.body.shown === true && r.body.debug === false
    && lines(/^error \[Widget coinflip\] Chat-Nachricht nicht gesendet \(HTTP 403\)$/).length === 1 && log.errorLog.some(e => e.text === '[Widget coinflip] Chat-Nachricht nicht gesendet (HTTP 403)'), JSON.stringify(r));
  await call('POST', LOG, { level: 'warn', message: 'Chat-Verbindung getrennt' });
  await call('POST', LOG, { level: 'info', message: 'Start 0.7.0' });
  check('W4 Warnung und Info: passende Stufe, nicht im Fehlerprotokoll', lines(/^warn \[Widget coinflip\] Chat-Verbindung getrennt$/).length === 1 && lines(/^log \[Widget coinflip\] Start 0\.7\.0$/).length === 1
    && log.errorLog.length === 1, out.join(' | '));
  r = await call('POST', LOG, { level: 'debug', message: 'Runde 3 beendet' });
  check('W5 Debug ohne Schalter: angenommen, nicht gezeigt', r.status === 200 && r.body.shown === false && !lines(/Runde 3/).length, JSON.stringify(r));
  await call('POST', LOG, { level: 'info', message: 'Token github_pat_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345 Bearer abc.def' });
  check('W6 Secrets werden auch im Konsolenfenster entfernt', lines(/Token <entfernt> Bearer <entfernt>/).length === 1 && !out.some(l => /github_pat_|abc\.def/.test(l)), out.slice(-1).join());
  const bad = [await call('POST', '/api/widget/log', { level: 'info', message: 'x' }), await call('POST', '/api/widget/log?client=%3Cx%3E', { level: 'info', message: 'x' }),
    await call('POST', LOG, { level: 'laut', message: 'x' }), await call('POST', LOG, { level: 'info', message: '  ' }), await call('POST', LOG, { level: 'info', message: 'x' }, { Host: 'example.com' }),
    await call('POST', LOG, { level: 'info', message: 'x' }, { Origin: 'https://fremd.example' })];
  check('W7 Ohne gültigen Namen, falsche Stufe, leerer Text: 400; fremder Host oder fremde Herkunft: 403', bad.map(b => b.status).join() === '400,400,400,400,403,403', bad.map(b => b.status).join());
  r = await call('POST', '/api/admin/widgets/debug', { client: 'coinflip', debug: true });
  const setting = await call('GET', '/api/widget/settings?client=coinflip');
  const dbg = await call('POST', LOG, { level: 'debug', message: 'Runde 4 beendet' });
  check('W8 Schalter über die Webkonsole: gespeichert, lesbar, Debug-Meldung erscheint', r.status === 200 && r.body.changed === true && JSON.parse(fs.readFileSync('widget_debug.json', 'utf8')).coinflip === true
    && setting.body.debug === true && dbg.body.shown === true && lines(/^log \[Widget coinflip\] Debug: Runde 4 beendet$/).length === 1
    && r.body.widgets.find(w => w.client === 'coinflip').debug === true, JSON.stringify({ r: r.body && r.body.changed, setting: setting.body, dbg: dbg.body }));
  const unknown = await call('POST', '/api/admin/widgets/debug', { client: 'mein-widget', debug: true });
  check('W9 Unbekanntes Widget: kein Schalter', unknown.status === 400 && mod.overview().widgets.every(w => w.client === 'mein-widget' ? w.debug === null : typeof w.debug === 'boolean'));
  for (let i = 0; i < 25; i += 1) await call('POST', '/api/widget/log?client=wetten', { level: 'info', message: `Meldung ${i}` });
  const over = await call('POST', '/api/widget/log?client=wetten', { level: 'info', message: 'noch eine' });
  check('W10 Mehr als 20 je Minute: 429, eine Zeile „verworfen“', over.status === 429 && lines(/\[Widget wetten\] Meldung/).length === 20 && lines(/^warn \[Widget wetten\] weitere Meldungen verworfen/).length === 1, String(over.status));
  const handle = mod.consoleCommands[0].handle;
  handle(['widgets', 'debug', 'alle', 'off']); handle(['widgets', 'show']);
  check('W11 Konsole: alle aus, show nennt die Widgets', JSON.stringify(JSON.parse(fs.readFileSync('widget_debug.json', 'utf8'))) === '{}' && lines(/^log \[Widget\] coinflip +CoinFlip: gemeldet, Version 0\.7\.0$/).length === 1, out.slice(-8).join(' | '));
  const again = createClientsModule({ writeJson: () => {} });
  handle(['widgets', 'debug', 'enigma', 'on']);
  check('W12 Nach Neustart gilt der gespeicherte Schalter', createClientsModule({ writeJson: () => {} }).overview().widgets.find(w => w.client === 'enigma').debug === true && again.overview().widgets.find(w => w.client === 'enigma').debug === false);

  server.close(); Object.assign(console, real);
  process.chdir(os.tmpdir()); fs.rmSync(dir, { recursive: true, force: true });
  for (const x of results) console.log(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : '  -> ' + x.info}`);
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
