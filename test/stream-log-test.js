// Log je Stream bei den Berichten (Issue #238): core/stream-log.js und lib/log-privacy.js mit echtem Log-Kern, echter Statistik und
// echten Berichten, ohne Server. Uhr und Takt sind nachgebildet: tick() steht für einen Durchlauf von STREAM_LOG_INTERVAL_MS.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-log-'));
process.chdir(dir);
fs.writeFileSync(path.join(dir, '.env'), 'CLIENT_ID=x\n');
const core = name => require(path.join(__dirname, '..', 'core', name));
const config = core('config');
const { writeJsonAtomic, writeTextAtomic, appendTextFile } = core('store');
const { createLog } = core('log');
const { createStatsService } = core('stats');
const { createEvents } = core('events');
const { createPrivacyNames } = core('privacy-names');
const { createStreamLog, monthsBefore } = core('stream-log');
const { anonymizeLogText } = require('../lib/log-privacy');
const { BDU_QUESTION_LOG } = require('../modules/bdu');
if (config.HA_WEBHOOK_URL) throw new Error('Test darf keine echte .env lesen');

const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info: typeof info === 'string' ? info : JSON.stringify(info) });
const real = { log: console.log, warn: console.warn, error: console.error, setInterval: global.setInterval, clearInterval: global.clearInterval };
const localDir = path.join(dir, 'lokal'), reportsDir = path.join(dir, 'stream_reports');
const cfg = { ...config, STATS_ENABLED: true, STREAM_LOG_LOCAL_DIR: localDir, STREAM_LOG_MAX_BYTES: 200 * 1024 };
const read = f => fs.readFileSync(f, 'utf8');
const logs = () => (fs.existsSync(reportsDir) ? fs.readdirSync(reportsDir).filter(f => f.endsWith('.log')) : []);
const locals = () => (fs.existsSync(localDir) ? fs.readdirSync(localDir) : []);

// Ein Serverlauf. Mehrere nacheinander teilen sich die Dateien, wie nach einem Neustart.
let offset = 0;   // nachgebildete Uhr des Stream-Logs
function run({ config: extra = {}, privateIds = [], twitchUsers = null, appendText = appendTextFile } = {}) {
  Object.assign(console, { log: () => {}, warn: () => {}, error: () => {} });
  const ids = new Set(privateIds);
  const requests = [];
  const state = { privateUserIds: () => [...ids], isPrivateUser: id => ids.has(id) };
  const c = { ...cfg, ...extra };
  const stats = createStatsService({ config: c, writeJson: writeJsonAtomic, writeText: writeTextAtomic, isPrivate: id => ids.has(id), anonName: 'anonym' });
  const log = createLog({ redactions: ['GEHEIM'], redactedText: '<entfernt>', privateAddressText: '<privat>', bufferLines: 1000, maxChars: 4000,
    errorLogFile: './error_log.json', errorLogMax: 100, writeJson: writeJsonAtomic });
  log.installConsole();
  const events = createEvents();
  const users = { list: twitchUsers };
  const privacyNames = createPrivacyNames({ state, cacheMs: 60 * 60 * 1000, logIfChanged: log.logIfChanged, twitch: { loadTokens: () => ({}), getValidAccessToken: async () => 'x',
    twitchApi: { get: async url => { requests.push(url); if (!users.list) throw new Error('nicht erreichbar'); return { data: { data: users.list } }; } } } });
  privacyNames.listenTo(events);
  let tick = null, cleared = 0;
  const streamLog = createStreamLog({ config: c, log, stats, writeText: writeTextAtomic, appendText, privacyNames, anonName: 'Anonymer Zuschauer', personalTexts: [BDU_QUESTION_LOG], now: () => Date.now() + offset });
  streamLog.listenTo(events);
  const withFakeTimer = fn => {
    global.setInterval = f => { tick = f; return { nachgebildet: true }; };
    global.clearInterval = () => { cleared += 1; };
    try { fn(); } finally { global.setInterval = real.setInterval; global.clearInterval = real.clearInterval; }
  };
  return {
    stats, log, streamLog, events, requests, users,
    start: () => withFakeTimer(() => streamLog.start()),
    stop: () => withFakeTimer(() => streamLog.stop()),
    tick: () => tick(), cleared: () => cleared,
    setPrivate: (id, login, name) => { ids.add(id); events.emit('privacy.changed', { userId: id, login, name, on: true }); },
  };
}
const online = (r, id, startedAt) => r.stats.session.onOnline({ id, startedAt });
const settle = () => new Promise(resolve => setImmediate(resolve));   // Namen kommen über ein Promise

(async () => {
  // ── lib/log-privacy.js ──
  {
    const people = [{ id: '1234567', login: 'anna_x', name: 'Änna$1' }];
    const text = ['Neuer Follow: @anna_x', 'räumt ANNA_X 5 ab, annax und anna_xy nicht', 'Gruß an Änna$1!', 'Von: anna_x (ID: 1234567), 12345678 bleibt',
      '[BdU] !BdU von @anna_x angenommen (bdu-1-1, heute 1/60): ich wohne in Kiel', '[BdU] !BdU von @bert angenommen (bdu-1-2, heute 2/60): wo ist anna_x?'].join('\r\n');
    const out = anonymizeLogText(text, people, 'Anonymer Zuschauer', [BDU_QUESTION_LOG]).split('\r\n');
    check('A1 Login und Anzeigename ohne Groß-/Kleinschreibung ersetzt, mit und ohne @; ähnliche Namen bleiben', out[0] === 'Neuer Follow: Anonymer Zuschauer'
      && out[1] === 'räumt Anonymer Zuschauer 5 ab, annax und anna_xy nicht' && out[2] === 'Gruß an Anonymer Zuschauer!', out);
    check('A2 Twitch-ID ersetzt, längere Zahl bleibt', out[3] === 'Von: Anonymer Zuschauer (ID: <ID entfernt>), 12345678 bleibt', out[3]);
    check('A3 Text der eigenen !BdU-Frage entfällt, fremde Fragen bleiben ohne den Namen', out[4] === '[BdU] !BdU von Anonymer Zuschauer angenommen (bdu-1-1, heute 1/60): <Text entfernt>'
      && out[5] === '[BdU] !BdU von @bert angenommen (bdu-1-2, heute 2/60): wo ist Anonymer Zuschauer?', out.slice(4));
    check('A4 Niemand privat: unverändert', anonymizeLogText(text, [], 'x', [BDU_QUESTION_LOG]) === text);
    const day = (y, m, d) => monthsBefore(new Date(y, m - 1, d, 15), 3).toLocaleDateString('de-DE');
    check('A5 Drei Monate zurück, auch über Jahreswechsel und Monatsende', day(2026, 12, 31) === '30.9.2026' && day(2027, 1, 15) === '15.10.2026' && day(2027, 5, 31) === '28.2.2027',
      [day(2026, 12, 31), day(2027, 1, 15), day(2027, 5, 31)]);
  }

  // ── Ein Stream mit mehr Zeilen als der Puffer, Ablage und Nachlauf ──
  const start1 = new Date(Date.now() - 3600 * 1000).toISOString();
  let id1;
  {
    const r = run();
    console.log('vor dem Stream, Token GEHEIM');
    r.start();
    r.tick();
    check('B1 Ohne Stream wird nichts geschrieben', locals().length === 0 && logs().length === 0);
    online(r, 's1', start1);
    for (let block = 0; block < 5; block++) { for (let i = 0; i < 500; i++) console.log(`Zeile ${block * 500 + i}.`); r.tick(); }
    console.warn('Achtung'); console.error('Schlimm');
    r.tick();
    check('B2 Während des Streams nur der lokale Mitschnitt, nichts bei den Berichten', locals().length === 1 && logs().length === 0, [locals(), logs()]);
    r.stats.session.onRaidOut();
    r.tick();
    id1 = r.stats.reports.list()[0].id;
    check('B3 Nach dem Abschluss sofort beim Bericht, der Mitschnitt läuft noch weiter', logs().join() === `${id1}.log` && locals().length === 1, [logs(), locals()]);
    console.log('letzte Abstimmung');
    offset += cfg.STREAM_LOG_TAIL_MS + 1;
    r.tick();
    const text = read(path.join(reportsDir, `${id1}.log`));
    const numbers = [...text.matchAll(/INFO {4}Zeile (\d+)\./g)].map(m => +m[1]);
    check('B4 Vollständig: 2500 Zeilen in Reihenfolge und ohne Doppelte, dazu die Zeilen davor und der Nachlauf', numbers.length === 2500 && numbers.every((n, i) => n === i)
      && text.startsWith('Server-Log zum Stream vom ') && text.includes('vor dem Stream') && text.includes('letzte Abstimmung') && text.includes(`Bericht gespeichert: ${id1}`), [numbers.length, text.slice(0, 200)]);
    check('B5 Zeit und Stufe je Zeile, Secrets entfernt', /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d INFO {4}vor dem Stream, Token <entfernt>\r$/m.test(text)
      && / WARNUNG Achtung\r\n/.test(text) && / FEHLER {2}Schlimm\r\n/.test(text), text.slice(-400));
    check('B6 Danach ist der lokale Mitschnitt weg, und es wird nichts mehr geschrieben', (() => { console.log('später'); r.tick(); return locals().length === 0 && read(path.join(reportsDir, `${id1}.log`)) === text; })(), locals());

    // Zweiter Stream im selben Serverlauf: Zeilen des ersten stehen noch im Puffer
    const start2 = new Date(Date.now() - 1000 * 1000).toISOString();
    online(r, 's2', start2);
    r.tick();
    r.stats.session.closeManually();
    r.stop();
    const id2 = r.stats.reports.list().find(x => x.started_at === start2).id;
    const second = read(path.join(reportsDir, `${id2}.log`));
    check('B7 Nächster Stream im selben Lauf: ohne die Zeilen des vorigen; stop() nach dem Abschluss legt gleich ab', !second.includes('Zeile 2499.') && second.includes('später')
      && locals().length === 0 && r.cleared() === 1, second.slice(0, 300));
    r.stats.reports.remove(id2);
    check('B8 Bericht löschen löscht auch das Log', logs().join() === `${id1}.log`, logs());
  }

  // ── Neustart und Absturz während des Streams ──
  {
    const startedAt = new Date(Date.now() - 500 * 1000).toISOString();
    const a = run();
    a.start(); online(a, 's3', startedAt); console.log('erster Lauf'); a.tick();
    a.stats.session.flush();
    const b = run();   // kein stop(): wie nach einem Absturz
    console.log('zweiter Lauf startet'); b.start(); console.log('noch eine Zeile'); b.tick();
    const one = locals().length;
    b.stats.session.onRaidOut();
    b.tick();
    const c = run();   // Fenster im Nachlauf geschlossen
    c.start();
    const id = c.stats.reports.list().find(x => x.started_at === startedAt).id;
    const text = read(path.join(reportsDir, `${id}.log`));
    check('C1 Neustart im Stream: derselbe Mitschnitt geht weiter, nichts doppelt', one === 1 && ['erster Lauf', 'zweiter Lauf startet', 'noch eine Zeile'].every(x => text.split(x).length === 2)
      && text.split('Server-Log zum Stream').length === 2, text);
    check('C2 Im Nachlauf beendet: Der nächste Start räumt den Mitschnitt auf', locals().length === 0, locals());
    fs.writeFileSync(path.join(localDir, '1700000000000.log'), 'ohne Bericht');
    const d = run();
    d.start();
    check('C3 Mitschnitt ohne Bericht (gelöscht) wird entfernt', locals().length === 0 && logs().length === 2, [locals(), logs()]);
    d.stats.reports.remove(id);
  }

  // ── Schreibfehler ──
  {
    let locked = true;
    const r = run({ appendText: (f, t) => { if (locked) throw new Error('EBUSY: gesperrt'); appendTextFile(f, t); } });
    const startedAt = new Date(Date.now() - 400 * 1000).toISOString();
    r.start(); online(r, 's4', startedAt); console.log('während der Sperre'); r.tick(); r.tick(); r.tick();
    const errors = r.log.buffer.filter(e => e.level === 'error' && e.text.includes('[Stream-Log]') && e.text.includes('EBUSY'));
    locked = false;
    r.tick(); r.stats.session.closeManually(); r.stop();
    const id = r.stats.reports.list().find(x => x.started_at === startedAt).id;
    check('D1 Schreibfehler: Server läuft weiter, Meldung nur einmal je Schritt, Zeilen werden nachgeholt', errors.length >= 1 && errors.length <= 2 && new Set(errors.map(e => e.text)).size === errors.length
      && read(path.join(reportsDir, `${id}.log`)).includes('während der Sperre'), errors);
    r.stats.reports.remove(id);
  }
  {
    const r = run({ config: { STREAM_LOG_MAX_BYTES: 2000 } });
    const startedAt = new Date(Date.now() - 300 * 1000).toISOString();
    r.start(); online(r, 's5', startedAt); r.tick();
    for (let n = 0; n < 5; n++) { console.log('x'.repeat(900)); r.tick(); }
    r.stats.session.closeManually(); r.stop();
    const id = r.stats.reports.list().find(x => x.started_at === startedAt).id;
    const text = read(path.join(reportsDir, `${id}.log`));
    check('D2 Obergrenze je Datei: Hinweis am Ende, danach nichts mehr', text.length < 2300 && text.trimEnd().endsWith('erreicht, weitere Zeilen fehlen'), text.slice(-200));
    r.stats.reports.remove(id);
  }

  // ── !privat ──
  {
    const r = run();
    const startedAt = new Date(Date.now() - 200 * 1000).toISOString();
    fs.appendFileSync(path.join(reportsDir, `${id1}.log`), 'früher: @clara folgt\r\n');
    r.start(); online(r, 's6', startedAt);
    console.log('Neuer Follow: @clara'); console.log('[BdU] !BdU von @clara angenommen (bdu-9-1, heute 1/60): Geheimnis'); console.log('Follow von @bert');
    r.tick();
    const mid = read(path.join(localDir, locals()[0]));
    r.setPrivate('7654321', 'clara', 'Clara');
    const now1 = read(path.join(localDir, locals()[0])), old1 = read(path.join(reportsDir, `${id1}.log`));
    console.log('Raid von Clara (ID: 7654321)'); r.tick();
    r.stats.session.closeManually(); r.stop();
    const id = r.stats.reports.list().find(x => x.started_at === startedAt).id;
    const text = read(path.join(reportsDir, `${id}.log`));
    check('E1 Einschalten wirkt sofort im Mitschnitt und in früheren Logs, die Zeilen bleiben', mid.includes('@clara') && !/clara|Geheimnis/i.test(now1) && now1.includes('Neuer Follow: Anonymer Zuschauer')
      && now1.split('\r\n').length === mid.split('\r\n').length && !/clara/i.test(old1) && old1.includes('früher: Anonymer Zuschauer folgt'), now1);
    check('E2 Neue Zeilen danach anonym, andere Namen bleiben', !/clara|7654321/i.test(text) && text.includes('Raid von Anonymer Zuschauer (ID: <ID entfernt>)') && text.includes('@bert'), text);
    r.stats.reports.remove(id);
  }
  {
    // Schon vor dem Start privat: nur die ID ist bekannt. Bis Twitch den Namen nennt, kommt keine Zeile auf die Platte.
    const r = run({ privateIds: ['7654321'] });
    const startedAt = new Date(Date.now() - 100 * 1000).toISOString();
    r.start(); online(r, 's7', startedAt); console.log('Neuer Follow: @clara'); r.tick(); await settle();
    r.tick(); r.tick();
    const held = locals().map(f => read(path.join(localDir, f))).join('');
    const asked = r.requests.length;
    r.users.list = [{ id: '7654321', login: 'clara', display_name: 'Clara' }];
    offset += cfg.STREAM_LOG_NAMES_RETRY_MS + 1;
    r.tick(); await settle(); r.tick();
    const written = read(path.join(localDir, locals()[0]));
    check('E3 Namen noch unbekannt: Zeilen warten im Arbeitsspeicher, höchstens eine Anfrage je Minute', !held.includes('Follow') && asked === 1, { held, asked });
    check('E4 Namen bekannt: Wartendes anonym nachgeschrieben', written.includes('Neuer Follow: Anonymer Zuschauer') && !/clara/i.test(written) && r.requests.length === 2, written);
    r.stats.session.closeManually(); r.stop();
  }

  {
    // Beendet, bevor Twitch den Namen nennt: kein Name auf der Platte, aber ein Hinweis auf die Lücke
    const r = run({ privateIds: ['7654321'] });
    const startedAt = new Date(Date.now() - 50 * 1000).toISOString();
    r.start(); online(r, 's8', startedAt); console.log('Neuer Follow: @clara'); r.tick(); await settle();
    r.stop();
    const text = read(path.join(localDir, locals()[0]));
    check('E5 Beenden mit unbekanntem Namen: Lücke steht im Mitschnitt, der Name nicht', /… \d+ Zeilen fehlen \(Namen/.test(text) && !/clara/i.test(text), text);
  }

  // ── Frist ──
  {
    const d = new Date(), stamp = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}_2000`;
    const limit = monthsBefore(Date.now() + offset, 3), before = new Date(limit); before.setDate(before.getDate() - 1);
    for (const x of [limit, before]) for (const ext of ['log', 'txt']) fs.writeFileSync(path.join(reportsDir, `${stamp(x)}.${ext}`), 'x');
    fs.writeFileSync(path.join(reportsDir, 'notizen.log'), 'x');
    run().start();
    const left = fs.readdirSync(reportsDir);
    check('F1 Frist: Logs älter als 3 Monate gelöscht, jüngere, Berichte und fremde Dateien bleiben', !left.includes(`${stamp(before)}.log`) && left.includes(`${stamp(before)}.txt`)
      && left.includes(`${stamp(limit)}.log`) && left.includes('notizen.log') && left.includes(`${id1}.log`), [left, d]);
    const off = run({ config: { STATS_ENABLED: false } });
    off.start(); off.stop();
    check('F2 Statistik aus: kein Takt', off.cleared() === 0);
  }

  Object.assign(console, { log: real.log, warn: real.warn, error: real.error });
  for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.ok ? '' : `  -> ${r.info}`}`);
  process.exit(results.every(r => r.ok) ? 0 : 1);
})().catch(err => { Object.assign(console, { log: real.log, warn: real.warn, error: real.error }); console.log(`FAIL Testlauf abgebrochen  -> ${err.stack}`); process.exit(1); });
