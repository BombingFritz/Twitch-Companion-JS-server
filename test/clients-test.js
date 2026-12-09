// Name und Version der Verbraucher (docs/specs/verbraucher-kennung.md): Regeln, Lichter und Grenzen mit künstlicher Uhr,
// danach das Modul an einer echten Express-App. Ohne server.js, ohne Netzwerk nach außen.
'use strict';
const http = require('http'), express = require('express');
const { identify, maskInvalid, isClientPath, originKind, createClients } = require('../lib/clients');
const { createClientsModule } = require('../modules/clients');
const { createAccess } = require('../core/http');
const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const json = JSON.stringify;

// ── Regeln ──
check('N1 Gültige Angabe', json(identify({ client: 'spargelpoll', client_version: '1.1.0-beta.2+x' })) === '{"client":"spargelpoll","version":"1.1.0-beta.2+x"}');
check('N2 Ungültige Angaben zählen wie keine', [undefined, {}, { client: 'A' }, { client: 'x'.repeat(33) }, { client: '<b>' }, { client: 'a\n' }, { client: ['a', 'b'] }, { client_version: '1.0' }]
  .every(q => { const r = identify(q); return r.client === null && !r.version; }) && identify({ client: 'a', client_version: '1 0' }).version === null);
check('N3 Protokoll: ungültige Werte verborgen, gültige und andere Parameter unverändert',
  maskInvalid('/token?client=spargelpoll&client_version=1.0') === '/token?client=spargelpoll&client_version=1.0'
  && maskInvalid('/status?client=%3Cb%3E&x=1&client_version=%0A') === '/status?client=…&x=1&client_version=…'
  && maskInvalid('/status?client=%zz') === '/status?client=…' && maskInvalid('/a?myclient=%3C') === '/a?myclient=%3C');
check('N4 Pfade: Verbraucher ja, Webkonsole und Login nein', ['/token', '/Status/', '/api/topics/stream'].every(isClientPath)
  && !['/api/admin', '/API/Admin/overview', '/login', '/callback', '/TwitchCompanionAdmin/', '/'].some(isClientPath));
check('N5 Art der Herkunft', originKind(undefined) === 'none' && originKind('null') === 'null' && originKind('http://absolute') === 'listed');

// ── Lichter und Grenzen ──
{
  let time = 1000000;
  const c = createClients({ maxEntries: 5, silentMs: 60000, now: () => time });
  const light = name => c.overview().widgets.find(w => w.client === name);
  check('N6 Ohne Meldung grau', light('spargelpoll').level === 'off' && light('spargelpoll').last_seen === null);
  const a = c.request({ client: 'spargelpoll', version: '1.0', origin: 'null' }); a.done();
  const again = c.request({ client: 'spargelpoll', version: '1.0', origin: 'null' }); again.done();
  check('N7 Erste Meldung nur einmal, danach grün mit Version', a.first && !again.first && light('spargelpoll').level === 'ok' && light('spargelpoll').version === '1.0');
  time += 59999; const before = light('spargelpoll').level; time += 1;
  check('N8 Nach einer Minute Stille gelb, mit der nächsten Anfrage wieder grün', before === 'ok' && light('spargelpoll').level === 'warn'
    && (c.request({ client: 'spargelpoll', version: '1.1', origin: 'null' }).done(), light('spargelpoll').level === 'ok' && light('spargelpoll').version === '1.1'));
  let streaming = true;
  const s = c.request({ client: 'enigma', version: null, origin: 'null' }, () => streaming);
  time += 600000;
  const open = light('enigma');
  s.done(); streaming = false;
  const closed = light('enigma'); time += 60000;
  check('N9 Offener Strom hält grün; die Stille beginnt mit seinem Ende', open.level === 'ok' && open.open_streams === 1 && closed.level === 'ok' && closed.open_streams === 0 && light('enigma').level === 'warn', json([open, closed]));
  c.request({ client: 'streamdeck', version: null, origin: 'none' }).done(); time += 600000;
  check('N10 Wer den Server nicht laufend nutzt, wird nicht gelb', light('streamdeck').level === 'ok');
  for (let i = 0; i < 50; i += 1) { time += 1; c.request({ client: `junk${i}`, version: null, origin: 'null' }).done(); }
  check('N11 Höchstens maxEntries Einträge; bekannte Namen bleiben länger als unbekannte', c.overview().entries.length === 5
    && c.overview().entries.some(e => e.client === 'streamdeck'), json(c.overview().entries.map(e => e.client)));
}

// ── Modul an einer Express-App, mit HTTP-Protokoll und Herkunftsprüfung des Kerns ──
(async () => {
  const realLog = console.log, logs = []; console.log = (...a) => logs.push(a.join(' '));
  const app = express();
  const access = createAccess({ port: 1, corsOrigins: '', defaultOrigins: ['null'], loopbackAddresses: [], loopbackHostnames: [], logIfChanged: () => {} });
  app.use(access.requestLogger()); access.install(app);
  const mod = createClientsModule();
  app.use(mod.middleware);   // wie der Modul-Host: vor allen Routen
  mod.routes.widget(app);
  app.get('/status', (req, res) => res.json({ q: req.query.x || null }));
  app.get('/api/admin/overview', (req, res) => res.json({}));
  app.get('/api/topics/stream', (req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' }); res.write(': hallo\n\n'); });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const port = server.address().port;
  const get = (path, headers = {}) => new Promise((ok, fail) => http.get({ host: '127.0.0.1', port, path, headers, agent: false }, r => { let d = ''; r.on('data', x => d += x); r.on('end', () => ok({ status: r.statusCode, body: d })); }).on('error', fail));
  const entries = () => mod.overview().entries;
  const waitFor = async cond => { for (let i = 0; i < 200 && !cond(); i += 1) await new Promise(r => setTimeout(r, 10)); return cond(); };

  const plain = await get('/status?x=1'), named = await get('/status?x=1&client=wetten&client_version=0.8.0', { Origin: 'null' });
  await get('/status?client=wetten&client_version=0.8.0', { Origin: 'null' });
  check('N12 Antwort mit und ohne Angabe gleich; je Paar ein Eintrag mit Herkunft', plain.body === named.body && entries().length === 2
    && entries()[0].client === null && entries()[0].origin === 'none' && entries()[1].client === 'wetten' && entries()[1].version === '0.8.0' && entries()[1].origin === 'null', json(entries()));
  check('N13 Eine Protokollzeile beim ersten Mal, keine ohne Angabe', logs.filter(l => l.startsWith('[Verbraucher]')).join() === '[Verbraucher] wetten 0.8.0 meldet sich (Herkunft null)', logs.join(' | '));
  const bad = await get('/status?client=%3Cscript%3E&client_version=%0Ageheim');
  check('N14 Ungültige Angabe: Antwort wie sonst, kein Rohwert in Log oder Übersicht', bad.status === 200 && !/script|geheim/i.test(logs.join() + json(mod.overview())), logs.join(' | '));
  const count = entries().length;
  await get('/api/admin/overview?client=webkonsole');
  const foreign = await get('/status?client=fremd', { Origin: 'https://fremd.example' });
  check('N15 Webkonsole und abgelehnte fremde Herkunft erzeugen keinen Eintrag', foreign.status === 403 && entries().length === count, json(entries()));
  const checktalk = () => mod.overview().widgets.find(w => w.client === 'checktalk');
  const req = http.get({ host: '127.0.0.1', port, path: '/api/topics/stream?client=checktalk', agent: false }, r => r.resume()); req.on('error', () => {});
  const up = await waitFor(() => checktalk().open_streams === 1);
  req.destroy();
  check('N16 Ereignisstrom: zählt, solange er offen ist', up && await waitFor(() => checktalk().open_streams === 0) && checktalk().level === 'ok', json(checktalk()));

  server.close(); console.log = realLog;
  for (const x of results) console.log(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : '  -> ' + x.info}`);
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
