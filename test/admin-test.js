// Webkonsole Stufe 1 (ADR 0018, docs/specs/webkonsole.md): Seite und /api/admin/overview nur lokal, strenge Herkunft,
// keine Secrets, nichts außerhalb von public/admin abrufbar, /status unverändert.
// Stufe 2: Server beenden und neu starten (process.exit wird dabei nur aufgezeichnet).
// Attrappen: ws, axios, readline. Eigenes Arbeitsverzeichnis. Aufruf: node admin-test.js <server.js> [ablauf|alle-herkuenfte|ohne-tokens|server-beenden|server-neustart|live-log|fehler-protokoll|fehler-defekt|whitelist|module|effekte|effekte-alt|statistik|token-ausgabe|token-ausgabe-an|token-ausgabe-defekt|…]
// Nicht abgedeckt: Aufruf von einer fremden IP-Adresse (Test läuft über 127.0.0.1; geprüft wird der fremde Host-Header).
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const { EventEmitter } = require('events');
const serverPath = path.resolve(process.argv[2]);
const scenario = process.argv[3] || 'ablauf';
const PORT = 40300 + Math.floor(Math.random() * 250);
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-'));
const SECRETS = ['CLIENT-SECRET-ATTRAPPE', 'ACCESS-TOKEN-ATTRAPPE', 'REFRESH-TOKEN-ATTRAPPE'];
fs.writeFileSync(path.join(workDir, '.env'), `CLIENT_ID=<CLIENT_ID>\nCLIENT_SECRET=${SECRETS[0]}\nREDIRECT_URI=http://localhost:${PORT}/callback\nPORT=${PORT}\nSCOPES=chat:read\n`
  + (scenario === 'alle-herkuenfte' ? 'CORS_ORIGINS=*\nHA_WEBHOOK_URL=http://ha-attrappe.invalid/hook\n' : '')
  + (scenario === 'live-log' ? 'HA_WEBHOOK_URL=http://ha-attrappe.invalid:8123/api/webhook/geheime-webhook-id\n' : ''));
if (scenario !== 'ohne-tokens') {
  fs.writeFileSync(path.join(workDir, 'tokens.json'), JSON.stringify({ access_token: SECRETS[1], refresh_token: SECRETS[2], broadcaster_id: '4711', broadcaster_name: 'testkanal',
    obtained_at: Date.now(), expires_in: 99999, expires_at: Date.now() + (scenario === 'token-ausgabe-defekt' ? -1000 : 99999000) }));   // defekt: abgelaufen
}
const effects = ['eins', 'zwei', 'drei', 'vier', 'fuenf', 'sechs'].map((userName, i) => ({ type: 'follow', userName, userId: String(i), count: 1, timestamp: new Date(1000 + i).toISOString() }));
fs.writeFileSync(path.join(workDir, 'events.json'), JSON.stringify(effects));
fs.writeFileSync(path.join(workDir, 'subgoal_cache.json'), JSON.stringify({ current: 7, target: 10, title: 'Ziel', goalId: 'g', status: 'active', lastUpdated: 'x' }));
if (scenario === 'fehler-protokoll') fs.writeFileSync(path.join(workDir, 'error_log.json'), JSON.stringify([{ at: '2026-11-01T10:00:00.000Z', pid: 1, text: '[Test] Fehler aus einem früheren Lauf' }]));
if (scenario === 'whitelist') fs.writeFileSync(path.join(workDir, 'whitelist.json'), JSON.stringify({ 111: 'zeta', 222: 'Alpha' }));
if (scenario === 'effekte-alt') fs.writeFileSync(path.join(workDir, 'effect_mode.json'), JSON.stringify({ mode: 'manual' }));
if (scenario === 'token-ausgabe-an') fs.writeFileSync(path.join(workDir, 'token_output.json'), JSON.stringify({ enabled: true }));
if (scenario === 'token-ausgabe-defekt') fs.writeFileSync(path.join(workDir, 'token_output.json'), '{ "enabled": tru');
if (scenario === 'fehler-defekt') fs.writeFileSync(path.join(workDir, 'error_log.json'), '{ keine gültige Liste');
process.chdir(workDir);

const sockets = [];
class FakeWS extends EventEmitter { constructor() { super(); this.readyState = 1; sockets.push(this); } close() {} terminate() {} }
FakeWS.OPEN = 1;
const WHITELIST_USERS = { 'login=neuer_streamer': { id: '333', login: 'neuer_streamer' }, 'login=12345': { id: '777', login: '12345' }, 'id=444': { id: '444', login: 'per_id' }, 'login=zeta': { id: '111', login: 'zeta' } };
const subscribed = [];
const chatSent = [];   // an Twitch gesendete Chatnachrichten (Attrappe)
let fakeStream = null, fakeStreamRequests = 0, fakeGoalRequests = 0;   // Antwort und Zahl der Anfragen an helix/streams (Attrappe)
let fakePrediction = null, fakePredictionRequests = 0;                 // ebenso für helix/predictions
let fakePoll = null, fakePollRequests = 0;                             // und helix/polls
const pollCreates = []; let fakePollCreate = null;                     // POST helix/polls: Bodies und Antwort (Funktion, darf werfen)
let oauthRequests = 0;                                                 // Anfragen an oauth2/token (Erneuerung)
const fakeAxios = {
  post: async (url, body) => {
    if (url.includes('oauth2/token')) oauthRequests += 1;
    if (url.includes('helix/polls')) { pollCreates.push(body); if (fakePollCreate) return fakePollCreate(body); }
    if (url.includes('oauth2/token') && scenario === 'abstimmung-start') return { data: { access_token: SECRETS[1], refresh_token: SECRETS[2], expires_in: 99999 } };
    if (url.includes('helix/chat/messages')) chatSent.push(body);
    if (url.includes('eventsub/subscriptions')) subscribed.push(body.type === 'channel.raid' ? `channel.raid:${body.condition.from_broadcaster_user_id ? 'from' : 'to'}` : body.type);
    return { data: { data: [] } };
  },
  get: async url => {
    if (url.includes('helix/goals')) fakeGoalRequests += 1;
    if (url.includes('helix/predictions')) {
      fakePredictionRequests += 1;
      return { data: { data: fakePrediction ? [fakePrediction] : [] } };
    }
    if (url.includes('helix/polls')) {
      fakePollRequests += 1;
      return { data: { data: fakePoll ? [fakePoll] : [] } };
    }
    if (url.includes('helix/streams')) {
      fakeStreamRequests += 1;
      if (fakeStream) return { data: { data: [fakeStream] } };
    }
    if (url.includes('login=twitchfehler')) throw new Error('Twitch nicht erreichbar');
    const key = Object.keys(WHITELIST_USERS).find(k => url.endsWith(`?${k}`));
    return { data: { data: url.includes('helix/users') && key ? [WHITELIST_USERS[key]] : [] } };
  },
};
const orig = Module._load;
const rl = new EventEmitter();   // Konsole des Servers (Attrappe), für Konsolenbefehle in Szenarien
Module._load = function (r, ...a) { if (r === 'ws') return FakeWS; if (r === 'axios') return fakeAxios; if (r === 'readline') return { createInterface: () => rl }; return orig.call(this, r, ...a); };
const realLog = console.log, logs = [];
console.log = console.warn = console.error = (...a) => logs.push(a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
const realExit = process.exit.bind(process), exits = [];
if (scenario.startsWith('server-')) process.exit = code => { exits.push(code); };
if (scenario === 'server-neustart') process.env.TWITCH_COMPANION_SUPERVISED = '1';
else delete process.env.TWITCH_COMPANION_SUPERVISED;
require(serverPath);

const sleep = ms => new Promise(r => setTimeout(r, ms));
// EventSub-Nachricht zustellen und warten, bis alle Empfänger durch sind (ADR 0027, Z11): Der Empfänger in core/eventsub.js
// gibt ein Promise zurück, das erst nach dem letzten Empfänger erfüllt ist. Was ein Empfänger nur anstößt (Chat-Versand im
// Hintergrund, Timer, Ereignisstrom zum Verbraucher), erfasst das nicht; darauf wartet waitFor.
const deliver = (ws, msg) => Promise.all(ws.listeners('message').map(fn => fn(JSON.stringify(msg))));
// Zustellungen, die ein Szenario nicht einzeln abwartet: merken (track) und vor der Prüfung gemeinsam abwarten (settle)
const pending = []; const track = p => { pending.push(p); return p; }; const settle = () => Promise.all(pending.splice(0));
// EventSub-Verbindung aufbauen und warten, bis alle Abos und Abfragen danach durch sind; mit echter Drosselung
// (ADR 0024) ist eine feste Wartezeit unzuverlässig. Letzter Schritt nach session_welcome ist der Stream-Abgleich über helix/streams.
async function welcome() {
  const before = fakeStreamRequests;
  sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'session_welcome', message_id: 'w' }, payload: { session: { id: 's', keepalive_timeout_seconds: 3600 } } }));
  const end = Date.now() + 15000;
  while (fakeStreamRequests === before && Date.now() < end) await sleep(50);
  await sleep(50);
}
const request =(p, headers = {}, method = 'GET', body) => new Promise((res, rej) => {
  http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, r => {
    let d = ''; r.on('data', c => d += c); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: d }));
  }).on('error', rej).end(body);
});
const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const PAGE = '/TwitchCompanionAdmin';
const OVERVIEW = '/api/admin/overview';
const SHUTDOWN = '/api/admin/server/shutdown';
const RESTART = '/api/admin/server/restart';
const LOG_STREAM = '/api/admin/log/stream';
const ERROR_LOG = '/api/admin/log/errors';
const WHITELIST = '/api/admin/whitelist';
const MODULES = '/api/admin/modules';
const EFFECT_MODE = '/api/admin/effects/mode';
const TOKEN_OUTPUT = '/api/admin/token-output';
const STATS = '/api/admin/stats';
const EFFECT_CONFIRM = '/api/admin/effects/confirm';
const JSON_TYPE = { 'Content-Type': 'application/json' };
const EXIT_WAIT_MS = 500;
const OWN =[`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
const STATUS_KEYS = ['authenticated', 'broadcaster_id', 'broadcaster_name', 'token_valid', 'expires_in_seconds', 'expires_in_minutes', 'auto_refresh', 'eventsub_connected', 'raid_queue_length',
  'whitelist_count', 'effect_mode', 'effect_queue_length', 'allowed_origins', 'modules', 'bot_configured', 'bot_login', 'bot_features', 'bdu_widget_connected', 'bdu_silence_until',
  'uboat_enabled', 'uboat_active', 'uboat_save', 'uboat_saved_at', 'pid', 'started_at', 'version'];

async function ablauf() {
  let r = await request(`${PAGE}/`);
  check('A1 Seite lokal: mit Schutz-Headern', r.status === 200 && /text\/html/.test(r.headers['content-type']) && /Twitch Companion Admin/.test(r.body)
    && /frame-ancestors 'none'/.test(r.headers['content-security-policy'] || '') && r.headers['cache-control'] === 'no-store', JSON.stringify(r.headers));
  r = await request(PAGE);
  check('A2 Adresse ohne Schrägstrich führt zur Seite (relative Dateipfade)', r.status >= 301 && r.status <= 308 && r.headers.location === `${PAGE}/`, `${r.status} ${r.headers.location}`);
  r = await request(`${PAGE.toLowerCase()}/`);
  check('A2b Adresse in Kleinbuchstaben funktioniert', r.status === 200, String(r.status));
  r = await request('/admin/');
  check('A2c Alte Adresse /admin antwortet nicht mehr', r.status === 404, String(r.status));
  for (const [file, type] of [['admin.js', /javascript/], ['admin.css', /css/], ['favicon.svg', /svg/]]) {
    r = await request(`${PAGE}/${file}`);
    check(`A3 ${file} wird ausgeliefert`, r.status === 200 && type.test(r.headers['content-type']), `${r.status} ${r.headers['content-type']}`);
  }

  r = await request(`${PAGE}/`, { Host: 'example.com' });
  check('A4 Seite mit fremdem Host: 403', r.status === 403);
  r = await request(OVERVIEW, { Host: 'example.com' });
  check('A5 Overview mit fremdem Host: 403', r.status === 403);

  r = await request(OVERVIEW);
  const d = JSON.parse(r.body);
  check('A6 Overview lokal: Laufzeitwerte und Ergänzungen', r.status === 200 && d.authenticated === true && d.broadcaster_name === 'testkanal' && d.pid === process.pid
    && d.poll_ms === 5000 && d.port === PORT && /^\d+\.\d+\.\d+/.test(d.version) && 'category' in d && !('pending_confirmation' in d) && d.modules.bdu === true, r.body);
  check('A6b Overview ohne Webhook: ha_webhook_configured ist false', d.ha_webhook_configured === false, r.body);
  check('A7 Overview ohne allowed_origins und broadcaster_id', !('allowed_origins' in d) && !('broadcaster_id' in d));
  check('A8 Overview enthält keinen Token und kein Secret', !SECRETS.some(s => r.body.includes(s)) && !/access_token|refresh_token/.test(r.body));
  check('A9 Letzte Effekte: höchstens 5, neuester zuerst', d.recent_effects.length === 5 && d.recent_effects[0].userName === 'sechs' && d.recent_effects[4].userName === 'zwei', JSON.stringify(d.recent_effects));
  check('A10 Sub-Goal aus dem Cache', d.subgoal.current === 7 && d.subgoal.target === 10 && d.subgoal.title === 'Ziel' && !('goalId' in d.subgoal));

  for (const origin of OWN) {
    r = await request(OVERVIEW, { Origin: origin });
    check(`A11 Eigene Herkunft ${origin}: 200`, r.status === 200, String(r.status));
  }
  for (const origin of ['null', 'http://absolute', 'https://fremd.example']) {
    r = await request(OVERVIEW, { Origin: origin });
    check(`A12 Herkunft ${origin}: 403`, r.status === 403, String(r.status));
  }

  for (const p of ['/../.env', '/%2e%2e/.env', '/..%2f.env', '/%2e%2e%2ftokens.json', '/.env', '/../tokens.json', '/../server.js'].map(x => PAGE + x)) {
    r = await request(p);
    check(`A13 ${p} liefert keine Datei außerhalb`, r.status !== 200 && !SECRETS.some(s => r.body.includes(s)), `${r.status}`);
  }

  r = await request(OVERVIEW, {}, 'POST');
  check('A14 POST auf Overview ändert nichts: 404', r.status === 404, String(r.status));

  r = await request('/status');
  const s = JSON.parse(r.body);
  check('A15 /status behält genau seine Felder', JSON.stringify(Object.keys(s).sort()) === JSON.stringify([...STATUS_KEYS].sort()), Object.keys(s).join(','));

  check('A16 Erfolgreiche Abfragen fluten die Konsole nicht', !logs.some(l => /\[HTTP\] GET \/api\/admin\/overview -> 200/.test(l)));
  check('A17 Abgelehnte Abfragen stehen in der Konsole', logs.some(l => /\[HTTP\] GET \/api\/admin\/overview -> 403/.test(l)));
  check('A18 Startanzeige nennt die Webkonsole', logs.some(l => l.includes(`Webkonsole: http://localhost:${PORT}${PAGE}`)));

  // ADR 0024: /token nennt den Ablauf (nur mit eingeschalteter Ausgabe, ADR 0029), die Übersicht die Anfragen an Twitch
  await request(TOKEN_OUTPUT, { Origin: OWN[0], ...JSON_TYPE }, 'POST', JSON.stringify({ enabled: true }));
  r = await request('/token', { Host: `localhost:${PORT}` });
  const tok = JSON.parse(r.body);
  const fileExpires = JSON.parse(fs.readFileSync(path.join(workDir, 'tokens.json'), 'utf8')).expires_at;
  check('A19 /token liefert expires_at (ISO) zusätzlich zu den bisherigen Feldern', r.status === 200 && tok.access_token && tok.broadcaster_id === '4711' && tok.client_id
    && Date.parse(tok.expires_at) === fileExpires, r.body.replace(SECRETS[1], '<TOKEN>'));
  const api = JSON.parse((await request(OVERVIEW)).body).twitch_api;
  check('A20 Übersicht: Anfragen an Twitch mit Grenzen', api && api.per_minute === 200 && api.per_second === 3 && api.burst === 20 && api.startup_free === 300 && Number.isInteger(api.startup_used) && Number.isInteger(api.last_minute), JSON.stringify(api));
}

async function alleHerkuenfte() {
  let r = await request('/status', { Origin: 'https://fremd.example' });
  check('B1 CORS_ORIGINS=*: /status nimmt fremde Herkunft an (Vorbedingung)', r.status === 200, String(r.status));
  r = await request(OVERVIEW, { Origin: 'https://fremd.example' });
  check('B2 CORS_ORIGINS=*: Overview lehnt fremde Herkunft ab', r.status === 403, String(r.status));
  r = await request(OVERVIEW, { Origin: 'null' });
  check('B3 CORS_ORIGINS=*: Overview lehnt Herkunft null ab', r.status === 403, String(r.status));
  r = await request(SHUTDOWN, { Origin: 'https://fremd.example', ...JSON_TYPE }, 'POST', '{}');
  check('B4 CORS_ORIGINS=*: Beenden lehnt fremde Herkunft ab', r.status === 403, String(r.status));
  r = await request(OVERVIEW);
  check('B5 Mit Webhook: nur die Angabe, nicht die Adresse', JSON.parse(r.body).ha_webhook_configured === true && !r.body.includes('ha-attrappe'), r.body);
}

// Offene Live-Log-Verbindung: sammelt alle Ereignisse in events.
function openLogStream() {
  const stream = { events: [], status: null, ended: false, close: () => {} };
  const req = http.get({ host: '127.0.0.1', port: PORT, path: LOG_STREAM }, res => {
    stream.status = res.statusCode;
    stream.type = res.headers['content-type'];
    let rest = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      rest += chunk;
      const blocks = rest.split('\n\n');
      rest = blocks.pop();
      for (const block of blocks) {
        const event = (block.match(/^event: (.*)$/m) || [])[1];
        const data = (block.match(/^data: (.*)$/m) || [])[1];
        if (event) stream.events.push({ event, data: JSON.parse(data) });
      }
    });
    res.on('end', () => { stream.ended = true; });   // der Server hat die Verbindung beendet
  });
  req.on('error', () => {});
  stream.close = () => req.destroy();
  return stream;
}

async function liveLog() {
  const lines = s => s.events.filter(e => e.event === 'line').map(e => e.data);
  const findLine = (s, text) => lines(s).find(l => l.text.includes(text));
  let r = await request(LOG_STREAM, { Host: 'example.com' });
  check('G1 Live-Log mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await request(LOG_STREAM, { Origin: 'https://fremd.example' });
  check('G2 Live-Log von fremder Herkunft: 403', r.status === 403, String(r.status));

  console.log('[Test] Zeile vor der Verbindung');
  const stream = openLogStream();
  await waitFor(() => findLine(stream, 'Zeile vor der Verbindung'));
  check('G3 Ereignis-Strom', stream.status === 200 && /text\/event-stream/.test(stream.type), `${stream.status} ${stream.type}`);
  check('G4 Beginnt mit Prozess-ID', stream.events[0] && stream.events[0].event === 'hello' && stream.events[0].data.pid === process.pid, JSON.stringify(stream.events[0]));
  check('G5 Liefert Zeilen von vor der Verbindung', !!findLine(stream, 'Zeile vor der Verbindung') && !!findLine(stream, 'Webkonsole: http://localhost'));

  console.log('[Test] neue Zeile');
  console.warn('[Test] Warnzeile');
  console.error('[Test] Fehlerzeile', { code: 7 });
  await waitFor(() => findLine(stream, 'Fehlerzeile'));
  const fresh = findLine(stream, 'neue Zeile');
  check('G6 Neue Zeile kommt live an', fresh && fresh.level === 'info' && !Number.isNaN(Date.parse(fresh.at)), JSON.stringify(fresh));
  check('G7 Stufe warn', (findLine(stream, 'Warnzeile') || {}).level === 'warn');
  check('G8 Stufe error und Objekte als Text', (findLine(stream, 'Fehlerzeile') || {}).level === 'error' && findLine(stream, 'Fehlerzeile').text.includes('code: 7'));
  const ids = lines(stream).map(l => l.id);
  check('G9 Zeilen haben aufsteigende ids', ids.every((id, i) => i === 0 || id > ids[i - 1]), ids.join(','));

  console.log(`[Test] Secret ${SECRETS[0]}`);
  console.error('[Test] Antwort', { access_token: 'token-abc', refresh_token: 'token-def' });
  console.log('[Test] Kopf Authorization: Bearer token-ghi OAuth token-jkl');
  console.log('[Test] Link ?client_secret=wert-mno&x=1');
  console.error('[Test] Webhook http://ha-attrappe.invalid:8123/api/webhook/geheime-webhook-id');
  console.error('[Test] getaddrinfo ENOTFOUND ha-attrappe.invalid');
  console.error('[Test] Pfad /api/webhook/geheime-webhook-id');
  console.error('[Test] connect 192.168.1.5:8123 und 10.0.0.2 und 172.20.1.1 und öffentlich 172.15.1.1 und 127.0.0.1');
  await waitFor(() => findLine(stream, 'und öffentlich'));
  const all = lines(stream).map(l => l.text).join('\n');
  check('G10 Client-Secret nicht im Live-Log', !all.includes(SECRETS[0]) && all.includes('[Test] Secret <entfernt>'), all);
  check('G11 Tokens nicht im Live-Log', !/token-abc|token-def|token-ghi|token-jkl|wert-mno/.test(all), all);
  check('G12 Webhook-Adresse, Host und ID nicht im Live-Log', !/ha-attrappe|geheime-webhook-id/.test(all), all);
  const addresses = findLine(stream, 'connect ');
  check('G13 Private Adressen ersetzt, andere bleiben', addresses && !/192\.168|10\.0\.0\.2|172\.20/.test(addresses.text) && addresses.text.includes('172.15.1.1') && addresses.text.includes('127.0.0.1'), addresses && addresses.text);
  check('G14 Das Konsolenfenster bleibt unverändert', logs.some(l => l.includes(`[Test] Secret ${SECRETS[0]}`)));

  console.log(`[Test] lang ${'x'.repeat(5000)}`);
  console.log('[Test] mehrzeilig\nzweite Zeile');
  await waitFor(() => findLine(stream, 'mehrzeilig'));
  const long = findLine(stream, 'lang xxx');
  check('G15 Sehr lange Zeilen werden gekürzt', long && long.text.length < 4100 && long.text.endsWith('(gekürzt)'), long && long.text.length);
  check('G16 Zeilenumbrüche bleiben erhalten', (findLine(stream, 'mehrzeilig') || { text: '' }).text.includes('\nzweite Zeile'));

  const second = openLogStream();
  await waitFor(() => second.events.length > 0);
  stream.close();
  second.close();
  await sleep(100);   // bewusst fest: dass der Server das Trennen bemerkt hat, ist von außen nicht zu sehen
  for (let i = 0; i < 1010; i++) console.log(`[Test] Massenzeile ${i}`);
  console.log('[Test] nach dem Trennen');
  const third = openLogStream();
  await waitFor(() => findLine(third, 'nach dem Trennen'));
  const buffered = lines(third);
  check('G17 Puffer begrenzt auf 1000 Zeilen, älteste fallen weg', buffered.length === 1000 && !findLine(third, 'Massenzeile 0') && !!findLine(third, 'Massenzeile 1009'), String(buffered.length));
  check('G18 Getrennte Verbindungen stören nicht', !!findLine(third, 'nach dem Trennen'));
  third.close();
}

const readErrorFile = () => JSON.parse(fs.readFileSync(path.join(workDir, 'error_log.json'), 'utf8'));

async function fehlerProtokoll() {
  let r = await request(ERROR_LOG, { Host: 'example.com' });
  check('H1 Fehlerprotokoll mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await request(ERROR_LOG, { Origin: 'https://fremd.example' });
  check('H2 Fehlerprotokoll von fremder Herkunft: 403', r.status === 403, String(r.status));
  r = await request(ERROR_LOG, { Origin: OWN[0], ...JSON_TYPE }, 'POST', '{}');
  check('H3 POST ändert nichts: 404', r.status === 404, String(r.status));
  r = await request(ERROR_LOG);
  let d = JSON.parse(r.body);
  check('H4 Fehler aus einem früheren Lauf bleiben erhalten', r.status === 200 && d.limit === 1000 && d.entries.length === 1 && d.entries[0].text.includes('früheren Lauf'), r.body);

  console.log('[Test] nur Info');
  console.warn('[Test] nur Warnung');
  console.error('[Test] echter Fehler', { code: 42 });
  console.error(`[Test] Secret ${SECRETS[0]} an 192.168.1.5`);
  r = await request(ERROR_LOG);
  d = JSON.parse(r.body);
  check('H5 Neuester Fehler zuerst, mit Zeit und Prozess-ID', d.entries.length === 3 && d.entries[1].text.includes('echter Fehler') && d.entries[1].text.includes('code: 42') && !Number.isNaN(Date.parse(d.entries[1].at)) && d.entries[1].pid === process.pid, r.body);
  check('H6 Info und Warnungen nicht im Fehlerprotokoll', !/nur Info|nur Warnung/.test(r.body), r.body);
  const file = readErrorFile();
  check('H7 Sofort in der Datei, älteste zuerst', file.length === 3 && file[0].text.includes('früheren Lauf') && file[2].text.includes('Secret'), JSON.stringify(file));
  const raw = fs.readFileSync(path.join(workDir, 'error_log.json'), 'utf8');
  check('H8 Keine Secrets und privaten Adressen in der Datei', !raw.includes(SECRETS[0]) && !raw.includes('192.168.1.5') && raw.includes('<entfernt>') && raw.includes('<privat>'), raw);
  check('H9 Keine Hilfsdatei bleibt liegen', !fs.existsSync(path.join(workDir, 'error_log.json.tmp')));

  for (let i = 0; i < 1010; i++) console.error(`[Test] Massenfehler ${i}`);
  const full = readErrorFile();
  check('H10 Datei behält nur die letzten 1000 Fehler', full.length === 1000 && full[0].text === '[Test] Massenfehler 10' && full[999].text === '[Test] Massenfehler 1009', `${full.length} ${full[0].text}`);
  r = await request(ERROR_LOG);
  d = JSON.parse(r.body);
  check('H11 Abruf ebenso begrenzt', d.entries.length === 1000 && d.entries[0].text === '[Test] Massenfehler 1009', String(d.entries.length));
}

async function fehlerDefekt() {
  let r = await request(ERROR_LOG);
  check('I1 Defekte Datei: leere Liste, kein Absturz', r.status === 200 && JSON.parse(r.body).entries.length === 0, r.body);
  console.error('[Test] nach defekter Datei');
  check('I2 Der nächste Fehler schreibt eine gültige Datei', readErrorFile().length === 1);
}

async function whitelist() {
  const own = { Origin: OWN[0], ...JSON_TYPE };
  const file = () => JSON.parse(fs.readFileSync(path.join(workDir, 'whitelist.json'), 'utf8'));
  const post = (p, body, headers = own) => request(`${WHITELIST}/${p}`, headers, 'POST', typeof body === 'string' ? body : JSON.stringify(body));
  const before = JSON.stringify(file());

  let r = await request(WHITELIST);
  let d = JSON.parse(r.body);
  check('W1 Liste nach Namen sortiert, mit IDs', r.status === 200 && d.count === 2 && d.entries[0].name === 'Alpha' && d.entries[0].id === '222' && d.entries[1].name === 'zeta', r.body);
  r = await request(WHITELIST, { Host: 'example.com' });
  check('W2 Liste mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await request(WHITELIST, { Origin: 'null' });
  check('W3 Liste von Herkunft null: 403', r.status === 403, String(r.status));

  r = await post('add', { user: 'neuer_streamer' }, JSON_TYPE);
  check('W4 Hinzufügen ohne Herkunft: 403', r.status === 403, String(r.status));
  r = await post('add', { user: 'neuer_streamer' }, { Origin: 'https://fremd.example', ...JSON_TYPE });
  check('W5 Hinzufügen von fremder Herkunft: 403', r.status === 403, String(r.status));
  r = await post('add', '{"user":"neuer_streamer"}', { Origin: OWN[0], 'Content-Type': 'text/plain' });
  check('W6 Hinzufügen ohne JSON: 415', r.status === 415, String(r.status));
  r = await post('remove', { id: '111' }, JSON_TYPE);
  check('W7 Entfernen ohne Herkunft: 403', r.status === 403, String(r.status));
  r = await request(`${WHITELIST}/add`);
  check('W8 GET auf Hinzufügen: 404', r.status === 404, String(r.status));

  for (const user of ['', '   ', 'zwei worte', '../datei', 'x'.repeat(26), 5, null]) {
    r = await post('add', { user });
    check(`W9 Ungültige Eingabe ${JSON.stringify(user).slice(0, 12)}: 400`, r.status === 400, String(r.status));
  }
  r = await post('add', { user: 'gibtsnicht' });
  check('W10 Unbekanntes Konto: 404', r.status === 404 && JSON.parse(r.body).error.includes('gibtsnicht'), r.body);
  r = await post('add', { user: 'twitchfehler' });
  check('W11 Twitch-Fehler: 502', r.status === 502, String(r.status));
  r = await post('add', { user: 'zeta' });
  check('W12 Schon vorhanden: 409', r.status === 409, String(r.status));
  r = await post('add', '{kaputt');
  check('W13 Kaputtes JSON: 400', r.status === 400, String(r.status));
  r = await post('add', { user: 'x'.repeat(2000) });
  check('W14 Zu große Anfrage: 413', r.status === 413, String(r.status));
  check('W15 Fehlversuche ändern die Datei nicht', JSON.stringify(file()) === before, JSON.stringify(file()));

  r = await post('add', { user: '  @Neuer_Streamer ' });
  check('W16 Hinzufügen per @Name', r.status === 200 && JSON.parse(r.body).entry.id === '333' && file()['333'] === 'neuer_streamer', r.body);
  check('W17 Hinzufügen steht in der Konsole', logs.some(l => l.includes('@neuer_streamer (ID: 333) zur Whitelist hinzugefügt')));
  r = await post('add', { user: '444' });
  check('W18 Hinzufügen per ID', r.status === 200 && file()['444'] === 'per_id', r.body);
  r = await post('add', { user: '@12345' });
  check('W19 @ mit Ziffern ist ein Name', r.status === 200 && file()['777'] === '12345', r.body);

  for (const id of ['abc', '__proto__', '', 5]) {
    r = await post('remove', { id });
    check(`W20 Ungültige ID ${JSON.stringify(id)}: 400`, r.status === 400, String(r.status));
  }
  r = await post('remove', { id: '999' });
  check('W21 Unbekannte ID: 404', r.status === 404, String(r.status));
  r = await post('remove', { id: '111' });
  check('W22 Entfernen', r.status === 200 && !('111' in file()) && file()['222'] === 'Alpha', r.body);
  check('W23 Entfernen steht in der Konsole', logs.some(l => l.includes('@zeta (ID: 111) aus der Whitelist entfernt')));
  r = await request(OVERVIEW);
  check('W24 Die Übersicht kennt die neue Anzahl', JSON.parse(r.body).whitelist_count === 4, r.body.slice(0, 80));
}

async function module_() {
  const own = { Origin: OWN[0], ...JSON_TYPE };
  const post = (body, headers = own) => request(MODULES, headers, 'POST', typeof body === 'string' ? body : JSON.stringify(body));
  const modulesFile = path.join(workDir, 'modules.json');

  let r = await request(MODULES);
  check('M1 GET schaltet nicht: 404', r.status === 404, String(r.status));
  r = await post({ module: 'bdu', enabled: false }, JSON_TYPE);
  check('M2 POST ohne Herkunft: 403', r.status === 403, String(r.status));
  r = await post({ module: 'bdu', enabled: false }, { Origin: 'null', ...JSON_TYPE });
  check('M3 POST von Herkunft null: 403', r.status === 403, String(r.status));
  r = await post({ module: 'bdu', enabled: false }, { Origin: OWN[0], ...JSON_TYPE, Host: 'example.com' });
  check('M4 POST mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await post('{"module":"bdu","enabled":false}', { Origin: OWN[0], 'Content-Type': 'text/plain' });
  check('M5 POST ohne JSON: 415', r.status === 415, String(r.status));
  for (const body of [{ module: 'gibtsnicht', enabled: false }, { module: '__proto__', enabled: false }, { module: 5, enabled: false }, { enabled: false }]) {
    r = await post(body);
    check(`M6 Unbekanntes Modul ${JSON.stringify(body.module)}: 400`, r.status === 400, String(r.status));
  }
  for (const enabled of ['false', 0, null, undefined]) {
    r = await post({ module: 'bdu', enabled });
    check(`M7 enabled ${JSON.stringify(enabled)}: 400`, r.status === 400, String(r.status));
  }
  r = await post({ module: 'bdu', enabled: false, x: 'y'.repeat(2000) });
  check('M8 Zu große Anfrage: 413', r.status === 413, String(r.status));
  r = await post('{kaputt');
  check('M9 Kaputtes JSON: 400', r.status === 400, String(r.status));
  check('M10 Fehlversuche schreiben keine Datei', !fs.existsSync(modulesFile));

  r = await post({ module: 'bdu', enabled: false });
  let d = JSON.parse(r.body);
  check('M11 Ausschalten', r.status === 200 && d.ok === true && d.changed === true && d.modules.bdu === false && d.modules.uboat === true, r.body);
  check('M12 Gespeichert', JSON.parse(fs.readFileSync(modulesFile, 'utf8')).bdu === false);
  check('M13 Steht in der Konsole', logs.some(l => l.includes('BdU-Chat deaktiviert')));
  r = await request(OVERVIEW);
  check('M14 Übersicht kennt den neuen Stand', JSON.parse(r.body).modules.bdu === false, r.body.slice(0, 120));
  r = await post({ module: 'bdu', enabled: false });
  d = JSON.parse(r.body);
  check('M15 Nochmal ausschalten ändert nichts', r.status === 200 && d.changed === false, r.body);
  r = await post({ module: 'bdu', enabled: true });
  check('M16 Wieder einschalten', r.status === 200 && JSON.parse(r.body).modules.bdu === true, r.body);

  r = await post({ module: 'uboat', enabled: false });
  check('M17 UBOAT-Soldbuch ausschalten', r.status === 200 && JSON.parse(r.body).modules.uboat === false, r.body);
  r = await post({ module: 'uboat', enabled: true });
  check('M18 Einschalten ohne Ordner: Hinweis in der Konsole', r.status === 200 && logs.some(l => l.includes('UBOAT_SAVES_DIR ist nicht gesetzt')), r.body);
}

// Token-Ausgabe an Widgets (ADR 0029, Spec token-ausgabe.md). Kn = Akzeptanzkriterium n der Spec; K9 prüft der Nutzer in OBS.
const tokenFile = () => path.join(workDir, 'token_output.json');
const widgetToken = (query = '?client=wetten&client_version=0.8.4', headers = {}) => request(`/token${query}`, { Origin: 'null', Host: `localhost:${PORT}`, ...headers });
const tokenWarnings = () => logs.filter(l => l.startsWith('[Token] Ausgabe abgelehnt'));
const isDisabled = r => r.status === 403 && JSON.parse(r.body).code === 'token_disabled';

async function tokenAusgabe() {
  const own = { Origin: OWN[0], ...JSON_TYPE };
  const post = (body, headers = own) => request(TOKEN_OUTPUT, headers, 'POST', typeof body === 'string' ? body : JSON.stringify(body));
  const shown = async () => JSON.parse((await request(OVERVIEW)).body).token_output;

  // K1 bis K3: Vorgabe aus
  let r = await widgetToken();
  check('T1 K1 Ohne Datei: 403 mit token_disabled, nur error und code', isDisabled(r) && Object.keys(JSON.parse(r.body)).join() === 'error,code' && /Widget aktualisieren/.test(r.body), r.body);
  check('T2 K1 Antwort ohne Token und IDs, für das Widget lesbar (CORS)', !SECRETS.some(s => r.body.includes(s)) && !/4711|CLIENT_ID/.test(r.body) && r.headers['access-control-allow-origin'] === 'null', JSON.stringify(r.headers));
  r = await widgetToken('', { Host: 'example.com' });
  check('T3 K2 Fremder Host: Antwort wie bisher, ohne code', r.status === 403 && r.body === JSON.stringify({ error: 'Token nur für lokale Aufrufe über localhost oder 127.0.0.1' }), r.body);
  r = await widgetToken('', { Origin: 'https://fremd.example' });
  check('T4 K2 Fremde Herkunft: Antwort wie bisher, ohne code', r.status === 403 && r.body === JSON.stringify({ error: 'Herkunft nicht erlaubt', origin: 'https://fremd.example' }), r.body);
  await widgetToken();
  check('T5 K3 Zwei Abrufe desselben Widgets: eine Warnung mit Name, Hinweis und Ort des Schalters', tokenWarnings().length === 1 && tokenWarnings()[0].includes('null (wetten)')
    && /Widget aktualisieren/.test(tokenWarnings()[0]) && /Webkonsole, Einstellungen, „Token-Ausgabe an Widgets“/.test(tokenWarnings()[0]), tokenWarnings().join(' | '));
  await widgetToken('?client=coinflip&client_version=0.6.0');
  check('T6 K3 Anderes Widget gleicher Herkunft: eigene Warnung', tokenWarnings().length === 2 && tokenWarnings()[1].includes('(coinflip)'), tokenWarnings().join(' | '));
  await waitFor(() => logs.some(l => l.startsWith('[HTTP] GET /token?client=coinflip')));
  check('T7 HTTP-Protokoll zeigt die Ablehnung', logs.some(l => /^\[HTTP\] GET \/token\?client=wetten\S* -> 403/.test(l)), logs.filter(l => l.includes('/token')).join(' | '));
  const widget = JSON.parse((await request(OVERVIEW)).body).clients.widgets.find(w => w.client === 'wetten');
  check('T8 Webkonsole kennt Name und Version des abgewiesenen Widgets', widget && widget.version === '0.8.4', JSON.stringify(widget));
  check('T9 K5 Startanzeige ohne Zeile zum Schalter', !logs.some(l => l.startsWith('Token-Ausgabe an Widgets')));

  // K6 und K7: abgewiesene Umschaltungen
  r = await request(TOKEN_OUTPUT);
  check('T10 GET schaltet nicht: 404', r.status === 404, String(r.status));
  for (const origin of [undefined, 'null', 'http://absolute', 'https://fremd.example']) {
    r = await post({ enabled: true }, { ...(origin ? { Origin: origin } : {}), ...JSON_TYPE });
    check(`T11 K7 Umschalten mit Herkunft ${origin}: 403`, r.status === 403, String(r.status));
  }
  r = await post({ enabled: true }, { ...own, Host: 'example.com' });
  check('T12 Umschalten mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await post('{"enabled":true}', { Origin: OWN[0], 'Content-Type': 'text/plain' });
  check('T13 Umschalten ohne JSON: 415', r.status === 415, String(r.status));
  r = await post({ enabled: true, x: 'y'.repeat(2000) });
  check('T14 Zu großer Inhalt: 413', r.status === 413, String(r.status));
  for (const enabled of ['true', 1, null, undefined]) {
    r = await post({ enabled });
    check(`T15 K6 enabled ${JSON.stringify(enabled)}: 400`, r.status === 400, String(r.status));
  }
  check('T16 K7 Danach weiter aus, keine Datei', isDisabled(await widgetToken()) && (await shown()).enabled === false && !fs.existsSync(tokenFile()));

  // Speichern scheitert (an der Stelle der Datei liegt ein Ordner): 500, der Schalter bleibt aus
  fs.mkdirSync(tokenFile());
  r = await post({ enabled: true });
  check('T17 Schreibfehler: 500 mit Meldung, Schalter bleibt aus, Fehler im Log', r.status === 500 && /Speichern fehlgeschlagen/.test(JSON.parse(r.body).error) && isDisabled(await widgetToken())
    && (await shown()).enabled === false && logs.some(l => l.startsWith('[Webkonsole] Token-Ausgabe an Widgets nicht umgestellt')), r.body);
  fs.rmdirSync(tokenFile());

  // K4: an, aus, jeweils sofort
  r = await post({ enabled: true });
  check('T18 K4 Einschalten: Antwort, Datei, Übersicht, Logzeile', r.status === 200 && r.body === JSON.stringify({ ok: true, changed: true, token_output: { enabled: true } })
    && JSON.stringify(JSON.parse(fs.readFileSync(tokenFile(), 'utf8'))) === '{"enabled":true}' && (await shown()).enabled === true && logs.includes('[Webkonsole] Token-Ausgabe an Widgets: an'), r.body);
  r = await widgetToken();
  const tok = JSON.parse(r.body);
  check('T19 K4 Nächster Abruf ohne Neustart: die vier bisherigen Felder', r.status === 200 && Object.keys(tok).join() === 'access_token,broadcaster_id,client_id,expires_at' && tok.access_token === SECRETS[1]
    && tok.broadcaster_id === '4711' && !Number.isNaN(Date.parse(tok.expires_at)), Object.keys(tok).join());
  check('T20 Eingeschaltet: Logzeile wie bisher', logs.includes('[Token] Ausgabe an Widget-Herkunft: null (wetten)'));
  r = await widgetToken('', { Origin: 'https://fremd.example' });
  check('T21 Eingeschaltet: fremde Herkunft bleibt abgelehnt', r.status === 403 && !r.body.includes(SECRETS[1]), r.body);
  const all = (await request(OVERVIEW)).body;
  check('T22 K8 Weder Übersicht noch Log enthalten den Token', !SECRETS.some(s => all.includes(s)) && !logs.some(l => SECRETS.some(s => l.includes(s))));
  const before = fs.statSync(tokenFile()).mtimeMs;
  r = await post({ enabled: true });
  check('T23 Nochmal einschalten: changed false, Datei nicht neu geschrieben', JSON.parse(r.body).changed === false && fs.statSync(tokenFile()).mtimeMs === before, r.body);
  const warned = tokenWarnings().length;
  r = await post({ enabled: false });
  check('T24 K4 Ausschalten wirkt sofort und ist gespeichert', r.status === 200 && JSON.parse(r.body).token_output.enabled === false && isDisabled(await widgetToken())
    && JSON.parse(fs.readFileSync(tokenFile(), 'utf8')).enabled === false && logs.includes('[Webkonsole] Token-Ausgabe an Widgets: aus'), r.body);
  check('T25 K3 Keine zweite Warnung für dasselbe Widget nach dem Umschalten', tokenWarnings().length === warned, tokenWarnings().join(' | '));
  check('T26 /status ohne das Feld', !('token_output' in JSON.parse((await request('/status')).body)));
}

// K5: Datei aus einem früheren Lauf mit „an“
async function tokenAusgabeAn() {
  const r = await widgetToken();
  check('T30 K5 Schalter übersteht den Neustart: Token wird ausgegeben', r.status === 200 && JSON.parse(r.body).access_token === SECRETS[1], String(r.status));
  check('T31 K5 Startanzeige warnt', logs.filter(l => /^Token-Ausgabe an Widgets: AN .*unsicher/.test(l)).length === 1, logs.filter(l => l.includes('Token-Ausgabe')).join(' | '));
}

// K6: defekte Datei; der Token ist außerdem abgelaufen, für die Ablehnung darf der Server ihn nicht erneuern
async function tokenAusgabeDefekt() {
  const before = oauthRequests;
  const r = await widgetToken();
  check('T40 K6 Defekte Datei: aus, keine Zeile in der Startanzeige', isDisabled(r) && !logs.some(l => l.startsWith('Token-Ausgabe an Widgets')), r.body);
  check('T41 Abgelaufener Token wird für die Ablehnung nicht erneuert', oauthRequests === before, `${before} -> ${oauthRequests}`);
}

async function effekte() {
  const own = { Origin: OWN[0], ...JSON_TYPE };
  const post = (p, body, headers = own) => request(p, headers, 'POST', typeof body === 'string' ? body : JSON.stringify(body));
  const modeFile = path.join(workDir, 'effect_mode.json');

  for (const old of ['/api/effects/mode/off', '/api/effects/confirm']) {
    const res = await request(old);
    check(`N1 Alte Adresse ${old}: 404`, res.status === 404, String(res.status));
  }
  check('N2 Die alten Adressen ändern nichts', !fs.existsSync(modeFile));
  let r = await request('/api/effects/mode');
  check('N3 Lesen bleibt möglich', r.status === 200 && JSON.parse(r.body).mode === 'auto', r.body);

  r = await request(EFFECT_MODE);
  check('N4 GET schaltet nicht: 404', r.status === 404, String(r.status));
  r = await post(EFFECT_MODE, { mode: 'off' }, JSON_TYPE);
  check('N5 POST ohne Herkunft: 403', r.status === 403, String(r.status));
  r = await post(EFFECT_MODE, { mode: 'off' }, { Origin: 'http://absolute', ...JSON_TYPE });
  check('N6 POST von OBS-Herkunft: 403', r.status === 403, String(r.status));
  r = await post(EFFECT_MODE, { mode: 'off' }, { Origin: OWN[0], ...JSON_TYPE, Host: 'example.com' });
  check('N7 POST mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await post(EFFECT_MODE, '{"mode":"off"}', { Origin: OWN[0], 'Content-Type': 'text/plain' });
  check('N8 POST ohne JSON: 415', r.status === 415, String(r.status));
  for (const mode of ['manual', 'AUTO', 'irgendwas', 5, null, ['off']]) {
    r = await post(EFFECT_MODE, { mode });
    check(`N9 Ungültiger Modus ${JSON.stringify(mode)}: 400`, r.status === 400, String(r.status));
  }
  r = await post(EFFECT_CONFIRM, {});
  check('N10 Bestätigen gibt es nicht mehr: 404', r.status === 404, String(r.status));
  check('N11 Fehlversuche ändern den Modus nicht', !fs.existsSync(modeFile));

  for (const mode of ['off', 'auto']) {
    r = await post(EFFECT_MODE, { mode });
    const d = JSON.parse(r.body);
    check(`N12 Modus ${mode}`, r.status === 200 && d.ok === true && d.mode === mode && JSON.parse(fs.readFileSync(modeFile, 'utf8')).mode === mode, r.body);
  }
  check('N13 Wechsel steht in der Konsole', logs.some(l => l.includes('Effekt-Modus geändert auf: OFF')));
}

async function statistik() {
  let n = 0;
  await welcome();
  const send = (subType, event, id = `s${++n}`) => track(deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: id }, payload: { event } }));
  const chat = (login, id, extra = {}) => send('channel.chat.message', { chatter_user_id: id, chatter_user_login: login, chatter_user_name: login, broadcaster_user_id: '4711', message_id: `c${n}`, message: { text: 'hallo' }, badges: [], ...extra });
  const notice = (notice_type, extra) => send('channel.chat.notification', { notice_type, broadcaster_user_id: '4711', chatter_user_id: `u${n}`, chatter_user_login: `gast${n}`, chatter_user_name: `gast${n}`, ...extra });
  const values = async () => Object.fromEntries(JSON.parse((await request(STATS)).body).instance.metrics.map(m => [m.key, m.value]));

  let r = await request(STATS, { Host: 'example.com' });
  check('S1 Statistik mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await request(STATS, { Origin: 'null' });
  check('S2 Statistik von Herkunft null: 403', r.status === 403, String(r.status));
  r = await request(STATS);
  const first = JSON.parse(r.body);
  check('S3 Antwort mit Laufzeit und Kennzahlen', r.status === 200 && first.enabled === true && first.instance.uptime_seconds >= 0 && !Number.isNaN(Date.parse(first.instance.started_at)) && first.instance.metrics.length === 6, r.body);
  check('S4 Beginnt bei 0', first.instance.metrics.every(m => m.value === 0), r.body);

  send('channel.follow', { user_login: 'folgt', user_id: 'f1' }, 'doppelt');
  send('channel.follow', { user_login: 'folgt', user_id: 'f1' }, 'doppelt');
  send('channel.follow', { user_login: 'folgt', user_id: 'f1' });
  send('channel.follow', { user_login: 'folgt2', user_id: 'f2' });
  await settle();
  let v = await values();
  check('S5 Follows: doppelte Zustellung und Wiederholung zählen nicht', v.follows === 2, JSON.stringify(v));

  chat('zuschauer', 'z1');
  chat('zuschauer', 'z1');
  chat('testkanal', '4711');
  chat('NightBot', 'b1');
  chat('streamelements', 'b2');
  chat('derbdu', 'b3');
  chat('gast_anderswo', 'z2', { source_broadcaster_user_id: '999' });
  await settle();
  v = await values();
  check('S6 Chat: nur echte Zuschauer im eigenen Kanal', v.chat_messages === 2, JSON.stringify(v));

  notice('sub', { sub: { is_gift: false } });
  notice('resub', { resub: { is_gift: false } });
  notice('sub', { sub: { is_gift: true } });
  notice('community_sub_gift', { community_sub_gift: { total: 5 } });
  notice('sub_gift', { sub_gift: { community_gift_id: 'x' } });
  notice('sub_gift', { sub_gift: {} });
  await settle();
  v = await values();
  check('S7 Subs ohne Gift-Empfänger', v.subs === 2, JSON.stringify(v));
  check('S8 Gifts: Bomb nach Anzahl, Einzel-Gift dazu, Teil-Meldungen nicht', v.gifts === 6, JSON.stringify(v));

  console.warn('[Test] nur Warnung');
  console.error('[Test] echter Fehler');
  v = await values();
  check('S9 Fehler zählen, Warnungen nicht', v.errors === 1, JSON.stringify(v));

  await waitForAsync(async () => (await values()).effects >= 1, 8000);   // Effekte gebündelt, mit Abstand (echte Zeit)
  v = await values();
  check('S10 Ausgelöste Effekte zählen', v.effects >= 1, JSON.stringify(v));
  check('S11 Erfolgreiche Abrufe fluten die Konsole nicht', !logs.some(l => /\[HTTP\] GET \/api\/admin\/stats -> 200/.test(l)));
  check('S12 Abgelehnte Abrufe stehen in der Konsole', logs.some(l => /\[HTTP\] GET \/api\/admin\/stats -> 403/.test(l)));

  const stream = async () => JSON.parse((await request(STATS)).body).stream;
  const streamValues = async () => Object.fromEntries((await stream()).metrics.map(m => [m.key, m.value]));
  check('S13 Ohne Live-Ereignis kein Stream', (await stream()).status === 'none');
  check('S14 Abos für Offline und ausgehende Raids', subscribed.includes('stream.offline') && subscribed.some(s => s === 'channel.raid:from') && subscribed.some(s => s === 'channel.raid:to'), subscribed.join(','));
  send('stream.online', { id: 'st1', type: 'playlist', started_at: new Date().toISOString() });
  await settle();
  check('S15 Nur echte Live-Streams starten die Erfassung', (await stream()).status === 'none');
  send('stream.online', { id: 'st1', type: 'live', started_at: new Date().toISOString() });
  await settle();
  let st = await stream();
  check('S16 stream.online startet und schreibt sofort', st.status === 'live' && JSON.parse(fs.readFileSync(path.join(workDir, 'stream_stats.json'), 'utf8')).status === 'live', JSON.stringify(st));
  send('channel.follow', { user_login: 'folgt3', user_id: 'f3' });
  chat('zuschauer', 'z1');
  send('channel.raid', { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 1 });
  await settle();
  let sv = await streamValues();
  check('S17 Stream zählt Follows, Chat und eingehende Raids', sv.follows === 1 && sv.chat_messages === 1 && sv.raids === 1, JSON.stringify(sv));
  const instanceFollows = (await values()).follows;
  check('S18 Server-Instanz zählt weiter getrennt', instanceFollows === 3, String(instanceFollows));
  send('channel.poll.end', { id: 'p1', status: 'completed', choices: [{ votes: 3, channel_points_votes: 2 }, { votes: 4, channel_points_votes: 1 }], channel_points_voting: { is_enabled: true, amount_per_vote: 100 } });
  send('channel.poll.end', { id: 'p1', status: 'archived', choices: [{ votes: 3, channel_points_votes: 2 }], channel_points_voting: { is_enabled: true, amount_per_vote: 100 } });
  send('channel.poll.end', { id: 'p2', status: 'terminated', choices: [{ votes: 1, channel_points_votes: 0 }], channel_points_voting: { is_enabled: false, amount_per_vote: 0 } });
  send('channel.prediction.end', { id: 'w1', status: 'resolved', outcomes: [{ users: 2, channel_points: 500 }, { users: 3, channel_points: 700 }] });
  send('channel.prediction.end', { id: 'w2', status: 'canceled', outcomes: [{ users: 9, channel_points: 9000 }] });
  send('channel.shoutout.create', { to_broadcaster_user_login: 'freund' });
  await settle();
  sv = await streamValues();
  check('S17a Abstimmungen: archived zählt nicht doppelt', sv.polls === 2 && sv.poll_votes === 8, JSON.stringify(sv));
  check('S17b Wetten: abgebrochene zählen nicht', sv.predictions === 1 && sv.prediction_users === 5, JSON.stringify(sv));
  check('S17c Kanalpunkte aus Abstimmungen und Wetten', sv.channel_points === 1500, JSON.stringify(sv));
  check('S17d Shoutouts über das Twitch-Ereignis', sv.shoutouts === 1, JSON.stringify(sv));
  st = await stream();
  check('S17e Verschiedene und aktivste Chatter', st.unique_chatters === 1 && st.top_chatters[0].name === 'zuschauer' && st.top_chatters[0].count === 1, JSON.stringify(st.top_chatters));
  check('S17f Abos für Abstimmungen, Wetten und Shoutouts', ['channel.poll.end', 'channel.prediction.end', 'channel.shoutout.create'].every(t => subscribed.includes(t)), subscribed.join(','));

  send('stream.offline', { id: 'st1' });
  await settle();
  st = await stream();
  check('S19 Offline: Frist läuft', st.status === 'offline' && !!st.closes_at, JSON.stringify(st));
  const greetingsBefore = logs.filter(l => l.includes('in Warteschlange eingereiht')).length;
  send('channel.raid', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewers: 5 });
  await settle();
  st = await stream();
  check('S20 Ausgehender Raid schließt ab und begrüßt niemanden', st.status === 'closed' && st.close_reason === 'raid' && logs.filter(l => l.includes('in Warteschlange eingereiht')).length === greetingsBefore, JSON.stringify(st));
  sv = await streamValues();
  check('S21 Ausgehender Raid zählt nicht als Raid', sv.raids === 1, JSON.stringify(sv));

  // Stufe 3: Archiv, Bericht, Knopf
  const reportsDir = path.join(workDir, 'stream_reports');
  const files = fs.existsSync(reportsDir) ? fs.readdirSync(reportsDir) : [];
  check('S22 Nach dem Raid liegt der Bericht als .json und .txt vor', files.filter(f => f.endsWith('.json')).length === 1 && files.filter(f => f.endsWith('.txt')).length === 1, files.join(','));
  r = await request('/api/admin/reports');
  let d = JSON.parse(r.body);
  const reportId = st.report_id;
  check('S23 Berichtsliste und Gesamt', r.status === 200 && d.reports.length === 1 && d.reports[0].id === reportId && d.totals.streams === 1 && d.totals.metrics.find(m => m.key === 'follows').value === 1, r.body.slice(0, 300));
  check('S24 Kurzer Stream bekommt einen Hinweis', d.reports[0].warnings.some(w => w.includes('kürzer')), JSON.stringify(d.reports[0].warnings));
  r = await request(`/api/admin/reports/${reportId}`);
  check('S25 Bericht lesbar als Text', r.status === 200 && /text\/plain/.test(r.headers['content-type']) && r.body.includes('nach dem Raid') && r.body.includes('Follows: 1'), r.body.slice(0, 200));
  for (const bad of ['..%2F.env', '..%2F..%2Ftokens.json', 'kaputt']) {
    r = await request(`/api/admin/reports/${bad}`);
    check(`S26 Ungültige Bericht-ID ${bad}: 400`, r.status === 400 && !r.body.includes('ACCESS-TOKEN'), String(r.status));
  }
  r = await request('/api/admin/reports/2026-01-01_0000');
  check('S27 Unbekannter Bericht: 404', r.status === 404, String(r.status));
  r = await request('/api/admin/reports', { Host: 'example.com' });
  check('S28 Berichte mit fremdem Host: 403', r.status === 403, String(r.status));
  let ov = JSON.parse((await request(OVERVIEW)).body).stream;
  check('S29 Übersicht meldet den Abschluss mit Bericht und Hinweis', ov.status === 'closed' && ov.report_id === reportId && ov.close_reason === 'raid' && ov.warnings.length > 0, JSON.stringify(ov));

  const own = { Origin: OWN[0], ...JSON_TYPE };
  r = await request('/api/admin/stream/close', own, 'POST', '{}');
  check('S30 Knopf ohne laufenden Stream: 409', r.status === 409, String(r.status));
  send('stream.online', { id: 'st2', type: 'live', started_at: new Date().toISOString() });
  await settle();
  r = await request('/api/admin/stream/close', JSON_TYPE, 'POST', '{}');
  check('S31 Knopf ohne Herkunft: 403', r.status === 403 && (await stream()).status === 'live', String(r.status));
  r = await request('/api/admin/stream/close', own, 'POST', '{}');
  d = JSON.parse(r.body);
  check('S32 Knopf schließt ab und archiviert', r.status === 200 && d.stream.status === 'closed' && d.stream.close_reason === 'knopf' && !!d.stream.report_id && d.stream.report_id !== reportId, r.body.slice(0, 300));
  r = await request('/api/admin/reports');
  check('S33 Zwei Berichte, Gesamt zählt beide', JSON.parse(r.body).totals.streams === 2, r.body.slice(0, 200));

  r = await request('/api/admin/reports/delete', JSON_TYPE, 'POST', JSON.stringify({ id: reportId }));
  check('S34 Löschen ohne Herkunft: 403', r.status === 403, String(r.status));
  r = await request('/api/admin/reports/delete', own, 'POST', JSON.stringify({ id: '../tokens' }));
  check('S35 Löschen mit ungültiger ID: 400', r.status === 400 && fs.existsSync(path.join(workDir, 'tokens.json')), String(r.status));
  r = await request('/api/admin/reports/delete', own, 'POST', JSON.stringify({ id: reportId }));
  check('S36 Löschen entfernt den Bericht', r.status === 200 && !fs.existsSync(path.join(reportsDir, `${reportId}.json`)) && JSON.parse((await request('/api/admin/reports')).body).reports.length === 1, r.body);
  r = await request('/api/admin/reports/delete', own, 'POST', JSON.stringify({ id: reportId }));
  check('S37 Nochmal löschen: 404', r.status === 404, String(r.status));
  const lastId = d.stream.report_id;
  r = await request('/api/admin/reports/delete', own, 'POST', JSON.stringify({ id: lastId }));
  ov = JSON.parse((await request(OVERVIEW)).body).stream;
  st = await stream();
  check('S38 Bericht des letzten Streams gelöscht: kein toter Link, kein neuer Bericht', r.status === 200 && ov.report_id === null && ov.report_deleted === true
    && st.report_id === null && st.report_deleted === true && !fs.existsSync(path.join(reportsDir, `${lastId}.json`)), JSON.stringify(ov));

  // Protokoll der Sub-Ereignisse und nicht ausgewerteter Ankündigungen (nur Log, keine Zählung)
  const subsBefore = (await values()).subs;
  const logStart = logs.length;
  send('channel.subscribe', { user_name: 'boje_', tier: '1000', is_gift: false });
  send('channel.subscribe', { user_name: 'Wella0', tier: '1000', is_gift: true });
  send('channel.subscription.gift', { user_name: 'boje_', total: 2, tier: '1000' });
  send('channel.subscription.message', { user_name: 'QX_101', tier: '1000', cumulative_months: 8, duration_months: 6 });
  notice('resub', { resub: { is_gift: false, is_prime: true, sub_tier: '1000', cumulative_months: 26 } });
  notice('gift_paid_upgrade', { gift_paid_upgrade: { gifter_is_anonymous: true } });
  notice('raid', { raid: { viewer_count: 3 } });
  notice('shared_chat_sub', { source_broadcaster_user_id: '999', shared_chat_sub: { is_prime: false } });
  await settle();
  const newLogs = logs.slice(logStart);
  const has = text => newLogs.some(l => l.includes(text));
  check('S39 Sub-Ereignisse mit Stufe und Geschenk-Angabe', has('Sub-Event (channel.subscribe): boje_ – Stufe 1, nicht geschenkt') && has('Sub-Event (channel.subscribe): Wella0 – Stufe 1, geschenkt')
    && has('Sub-Event (channel.subscription.gift): boje_ – verschenkt 2, Stufe 1') && has('Sub-Event (channel.subscription.message): QX_101 – Stufe 1, 8 Monate insgesamt, für 6 Monate gekauft'), newLogs.join(' | '));
  check('S40 Resub-Ankündigung nennt Prime und Monate', newLogs.some(l => /Chat-Ankündigung \(resub\): @gast\d+, Prime, 26 Monate insgesamt/.test(l)), newLogs.join(' | '));
  check('S41 Nicht ausgewertete Ankündigung wird genannt, Raid und geteilter Chat nicht', newLogs.some(l => /Chat-Ankündigung \(gift_paid_upgrade\) von @gast\d+ – nicht ausgewertet/.test(l))
    && !has('(raid) von') && !has('shared_chat'), newLogs.join(' | '));
  check('S42 Nur protokolliert: Upgrade zählt nicht als Sub', (await values()).subs === subsBefore + 1, String((await values()).subs - subsBefore));
}

// !privat (ADR 0022): umschalten, anonymisieren (laufender Stream und Berichte), Liste für Widgets
async function privat() {
  let n = 0;
  await welcome();
  const send = (subType, event) => deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `p${++n}` }, payload: { event } });
  const chat = (login, id, text = 'hallo', extra = {}) => send('channel.chat.message', { chatter_user_id: id, chatter_user_login: login, chatter_user_name: login, broadcaster_user_id: '4711', message_id: `m${n}`, message: { text }, badges: [], ...extra });
  const stream = async () => JSON.parse((await request(STATS)).body).stream;
  const reportsDir = path.join(workDir, 'stream_reports');
  const optoutFile = path.join(workDir, 'privacy_optouts.json');
  const replies = () => chatSent.filter(b => /Privatmodus/.test(b.message));

  // Erster Stream mit Anna, nach dem Raid archiviert
  await send('stream.online', { id: 'st1', type: 'live', started_at: new Date(Date.now() - 60000).toISOString() });
  await chat('anna', 'z1'); await chat('anna', 'z1'); await chat('bert', 'z2');
  await send('channel.raid', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewers: 5 });
  // Zweiter Stream läuft
  await send('stream.online', { id: 'st2', type: 'live', started_at: new Date().toISOString() });
  await chat('anna', 'z1');

  await chat('anna', 'z1', '!PRIVAT');
  let st = await stream();
  const reportFiles = fs.existsSync(reportsDir) ? fs.readdirSync(reportsDir).filter(f => !f.endsWith('.log')) : [];   // Log je Stream: V12, V13
  const reportText = reportFiles.map(f => fs.readFileSync(path.join(reportsDir, f), 'utf8')).join('\n');
  check('V1 !privat schaltet ein, antwortet als Antwort auf die Nachricht', replies().length === 1 && /Privatmodus an/.test(replies()[0].message) && !!replies()[0].reply_parent_message_id, JSON.stringify(replies()));
  check('V2 ID mit Zeitpunkt gespeichert', fs.existsSync(optoutFile) && !!JSON.parse(fs.readFileSync(optoutFile, 'utf8')).z1);
  check('V3 Laufender Stream: kein Name mehr, anonym mitgezählt', !st.top_chatters.some(c => c.name === 'anna') && st.top_chatters.some(c => c.name === 'Anonymer Zuschauer' && c.count === 2), JSON.stringify(st.top_chatters));
  check('V4 Berichte rückwirkend anonymisiert (.json und .txt)', reportFiles.length === 2 && !/anna/.test(reportText) && reportText.includes('Anonymer Zuschauer') && reportText.includes('bert'), reportFiles.join(','));
  check('V4b stream_stats.json ohne Namen', !fs.readFileSync(path.join(workDir, 'stream_stats.json'), 'utf8').includes('anna'));

  let r = await request('/api/privacy/optouts');
  check('V5 Liste für Widgets', r.status === 200 && JSON.stringify(JSON.parse(r.body)) === '{"userIds":["z1"]}', r.body);
  r = await request('/api/privacy/optouts', { Origin: 'null' });
  check('V6 Widget mit Herkunft null (file:///) darf lesen', r.status === 200, String(r.status));
  r = await request('/api/privacy/optouts', { Host: 'example.com' });
  check('V7 Fremder Host: 403', r.status === 403, String(r.status));

  await chat('anna', 'z1', '!privat');
  check('V8 Gleich noch einmal: ignoriert (Abklingzeit)', replies().length === 1 && !!JSON.parse(fs.readFileSync(optoutFile, 'utf8')).z1);
  await chat('gast', 'z9', '!privat', { source_broadcaster_user_id: '999' });
  check('V9 Geteilter Chat aus fremdem Kanal: ignoriert', replies().length === 1 && !JSON.parse(fs.readFileSync(optoutFile, 'utf8')).z9);

  await sleep(10100);   // bewusst fest: Abklingzeit von !privat, 10 s je Zuschauer (echte Zeit)
  // Log je Stream (Issue #238): Der Mitschnitt läuft lokal, nicht bei den Berichten, und kennt den Namen nicht
  const localDir = require('../core/config').STREAM_LOG_LOCAL_DIR;
  const local = fs.existsSync(localDir) ? fs.readdirSync(localDir).map(f => fs.readFileSync(path.join(localDir, f), 'utf8')).join('\n') : '';
  check('V12 Mitschnitt des laufenden Streams: außerhalb des Arbeitsordners, !privat ohne Namen', !localDir.startsWith(workDir) && /Anonymer Zuschauer hat den Privatmodus eingeschaltet/.test(local) && !/anna/i.test(local), local.slice(-600));
  await chat('anna', 'z1', '!privat');
  await chat('anna', 'z1');
  st = await stream();
  r = await request('/api/privacy/optouts');
  check('V10 Zweites !privat schaltet aus und sagt es', replies().length === 2 && /Privatmodus aus/.test(replies()[1].message) && !JSON.parse(fs.readFileSync(optoutFile, 'utf8')).z1 && r.body === '{"userIds":[]}', r.body);
  check('V11 Danach wieder mit Namen, frühere Einträge bleiben anonym', st.top_chatters.some(c => c.name === 'anna' && c.count === 1) && st.top_chatters.some(c => c.name === 'Anonymer Zuschauer'), JSON.stringify(st.top_chatters));

  await send('channel.raid', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewers: 5 });
  const reportId = (await stream()).report_id;
  const logFile = path.join(reportsDir, `${reportId}.log`);
  for (let i = 0; i < 80 && !fs.existsSync(logFile); i++) await sleep(100);   // Takt des Stream-Logs: 5 s (echte Zeit)
  check('V13 Nach dem Raid liegt das Log beim Bericht', fs.existsSync(logFile) && fs.readFileSync(logFile, 'utf8').includes(`Bericht gespeichert: ${reportId}`), fs.readdirSync(reportsDir).join(','));
  r = await request(`/api/admin/reports/${reportId}`);
  check('V14 Der Bericht in der Webkonsole bleibt der Text, nicht das Log', r.status === 200 && !r.body.includes('Server-Log zum Stream'), String(r.status));
}

// Zuschauerzahl (ADR 0023): Der Server fragt Twitch, Widgets bekommen nur den letzten Stand
async function zuschauer() {
  await welcome();
  const send = (subType, event, id) => track(deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: id }, payload: { event } }));
  const VIEWERS = '/api/twitch/stream';

  let r = await request(VIEWERS);
  check('Z-A1 Vor dem Stream: nicht live, keine Zahl', r.status === 200 && r.body === '{"live":false,"viewers":null,"updatedAt":null}', r.body);

  const startedAt = new Date().toISOString();
  fakeStream = { id: 'st1', type: 'live', viewer_count: 42, started_at: startedAt };
  send('stream.online', { id: 'st1', type: 'live', started_at: startedAt }, 'z1');
  await settle();
  await waitForAsync(async () => JSON.parse((await request(VIEWERS)).body).live === true);   // erste Abfrage läuft im Hintergrund
  r = await request(VIEWERS);
  let d = JSON.parse(r.body);
  check('Z-A2 Streamstart: erste Abfrage sofort', d.live === true && d.viewers === 42 && !Number.isNaN(Date.parse(d.updatedAt)), r.body);

  const before = fakeStreamRequests;
  for (let i = 0; i < 5; i++) await request(VIEWERS);
  check('Z-A3 Widget-Abrufe fragen Twitch nicht erneut', fakeStreamRequests === before, `${fakeStreamRequests - before} zusätzliche Anfragen`);

  r = await request(VIEWERS, { Origin: 'null' });
  check('Z-A4 Widget per file:/// (Herkunft null) darf lesen', r.status === 200, String(r.status));
  r = await request(VIEWERS, { Origin: 'https://fremd.example' });
  check('Z-A5 Fremde Herkunft: 403', r.status === 403, String(r.status));

  const ov = JSON.parse((await request(OVERVIEW)).body).stream;
  check('Z-A6 Übersicht: aktuelle Zahl, Höchstwert, Schnitt', ov.viewers.current === 42 && ov.viewers.peak === 42 && ov.viewers.average === 42, JSON.stringify(ov.viewers));
  const st = JSON.parse((await request(STATS)).body).stream;
  check('Z-A7 Statistik: Minutenwerte', JSON.stringify(st.viewers) === '{"peak":42,"average":42,"minutes":1}', JSON.stringify(st.viewers));
  check('Z-A8 Keine Zeile je Abfrage in der Konsole', logs.filter(l => l.includes('[Zuschauer]')).length <= 1, logs.filter(l => l.includes('[Zuschauer]')).join(' | '));

  send('channel.raid', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewers: 5 }, 'z2');
  await settle();
  const reportsDir = path.join(workDir, 'stream_reports');
  const txt = fs.readdirSync(reportsDir).filter(f => f.endsWith('.txt')).map(f => fs.readFileSync(path.join(reportsDir, f), 'utf8')).join('\n');
  check('Z-A9 Bericht nennt die Zuschauer', txt.includes('Zuschauer: höchstens 42, im Schnitt 42 (1 Minute erfasst)'), txt);
  const json = fs.readdirSync(reportsDir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(reportsDir, f), 'utf8')))[0];
  check('Z-A10 Minutenverlauf im Bericht (.json)', JSON.stringify(json.state.viewers) === '[[0,42]]', JSON.stringify(json.state.viewers));
}

// Sub-Goal über EventSub (Issue #60): Stand aus channel.goal.*, keine Abfrage je Sub
async function subgoal() {
  await welcome();
  let n = 0;
  const send = (subType, event) => deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `g${++n}` }, payload: { event } });
  const counter = async () => JSON.parse((await request('/api/twitch/subcounter')).body);

  check('G1 Abos für channel.goal.begin, .progress und .end', ['channel.goal.begin', 'channel.goal.progress', 'channel.goal.end'].every(t => subscribed.includes(t)), subscribed.join(','));
  check('G2 Ausgangsstand einmal je Verbindung abgefragt', fakeGoalRequests === 1, String(fakeGoalRequests));

  await send('channel.subscribe', { user_name: 'Anna', tier: '1000', is_gift: false });
  await send('channel.subscription.gift', { user_name: 'Bert', total: 5, tier: '1000' });
  await send('channel.subscription.message', { user_name: 'Cora', tier: '1000', cumulative_months: 3 });
  check('G3 Sub-Ereignisse fragen das Sub-Goal nicht mehr ab', fakeGoalRequests === 1, String(fakeGoalRequests));

  await send('channel.goal.progress', { id: 'g1', type: 'subscription_count', description: 'Spargel', current_amount: 8, target_amount: 10 });
  let c = await counter();
  check('G4 Fortschritt aus dem Ereignis', c.current === 8 && c.target === 10 && c.title === 'Spargel' && c.goalId === 'g1' && c.status === 'active', JSON.stringify(c));

  await send('channel.goal.begin', { id: 'g1', type: 'subscription_count', description: 'Spargel', current_amount: 0, target_amount: 10 });
  await send('channel.goal.progress', { id: 'f1', type: 'follow', current_amount: 500, target_amount: 600 });
  c = await counter();
  check('G5 Verspätetes Begin desselben Ziels und Follow-Ziele ändern nichts', c.current === 8 && c.goalId === 'g1', JSON.stringify(c));

  await send('channel.goal.end', { id: 'g1', type: 'subscription_count', description: 'Spargel', current_amount: 10, target_amount: 10, is_achieved: true });
  c = await counter();
  check('G6 Ende: Stand und „erreicht“', c.current === 10 && c.status === 'achieved', JSON.stringify(c));
  check('G7 Insgesamt keine weitere Abfrage', fakeGoalRequests === 1, String(fakeGoalRequests));

  // Reihenfolge wie im Live-Stream vom 17.11.2026: Ende, danach noch ein progress des alten Ziels, dann ein neues Ziel
  await send('channel.goal.progress', { id: 'g1', type: 'subscription_count', description: 'Spargel', current_amount: 10, target_amount: 10, started_at: '2026-11-17T20:00:00Z' });
  c = await counter();
  check('G8 progress nach dem Ende: bleibt „erreicht“', c.goalId === 'g1' && c.status === 'achieved', JSON.stringify(c));
  await send('channel.goal.begin', { id: 'g2', type: 'subscription_count', description: 'Neues Ziel', current_amount: 10, target_amount: 90, started_at: '2026-11-18T01:00:00Z' });
  c = await counter();
  check('G9 Neues Ziel wird übernommen', c.goalId === 'g2' && c.status === 'active' && c.target === 90, JSON.stringify(c));
  await send('channel.goal.progress', { id: 'g1', type: 'subscription_count', description: 'Spargel', current_amount: 10, target_amount: 10, started_at: '2026-11-17T20:00:00Z' });
  await send('channel.goal.end', { id: 'g1', type: 'subscription_count', description: 'Spargel', current_amount: 10, target_amount: 10, is_achieved: true, started_at: '2026-11-17T20:00:00Z' });
  c = await counter();
  check('G10 Späte Ereignisse des alten Ziels ersetzen das neue nicht', c.goalId === 'g2' && c.status === 'active' && c.title === 'Neues Ziel', JSON.stringify(c));
}

// Wette über EventSub (Spec wetten-abstimmungen.md, Schritt 1): Endpunkt gibt den letzten Stand aus, fragt Twitch nicht
async function wette() {
  // Beim Verbinden läuft schon eine Wette (z. B. nach einem Neustart des Servers)
  fakePrediction = { id: 'w0', title: 'Alte Wette', status: 'LOCKED', prediction_window: 60, created_at: '2026-11-14T19:00:00Z', locked_at: '2026-11-14T19:01:00Z', ended_at: null, winning_outcome_id: null,
    outcomes: [{ id: 'a', title: 'Ja', users: 2, channel_points: 200, color: 'BLUE', top_predictors: null }, { id: 'b', title: 'Nein', users: 1, channel_points: 50, color: 'PINK', top_predictors: null }] };
  await welcome();
  let n = 0;
  const send = (subType, event) => deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `w${++n}` }, payload: { event } });
  const current = async () => JSON.parse((await request('/api/twitch/prediction/current')).body);
  const types = ['channel.prediction.begin', 'channel.prediction.progress', 'channel.prediction.lock', 'channel.prediction.end'];

  check('W1 Abos für channel.prediction.begin, .progress, .lock und .end', types.every(t => subscribed.includes(t)), subscribed.join(','));
  check('W2 Ausgangsstand einmal je Verbindung abgefragt', fakePredictionRequests === 1, String(fakePredictionRequests));
  let p = await current();
  check('W3 Gesperrte Wette nach dem Verbinden bekannt', p.predictionId === 'w0' && p.status === 'LOCKED' && !Number.isNaN(Date.parse(p.updatedAt)), JSON.stringify(p));

  const base = { id: 'w1', broadcaster_user_id: '4711', title: 'Taucht er rechtzeitig?', started_at: '2026-11-14T20:00:00Z' };
  const outs = (won = null) => [
    { id: 'x', title: 'Ja', color: 'blue', users: 3, channel_points: 3000, top_predictors: [{ user_id: '11', user_login: 'kalle', user_name: 'Kalle', channel_points_used: 2000, channel_points_won: won }] },
    { id: 'y', title: 'Nein', color: 'pink', users: 1, channel_points: 1000, top_predictors: null },
  ];
  await send('channel.prediction.begin', { ...base, outcomes: [{ id: 'x', title: 'Ja', color: 'blue' }, { id: 'y', title: 'Nein', color: 'pink' }], locks_at: '2026-11-14T20:02:00Z' });
  await send('channel.prediction.progress', { ...base, outcomes: outs(), locks_at: '2026-11-14T20:02:00Z' });
  p = await current();
  check('W4 begin/progress: ACTIVE mit Zahlen, locksAt, predictionWindow', p.predictionId === 'w1' && p.status === 'ACTIVE' && p.outcomes[0].users === 3 && p.outcomes[0].color === 'BLUE'
    && p.locksAt === '2026-11-14T20:02:00Z' && p.predictionWindow === 120 && p.outcomes[0].topPredictors[0].userId === '11', JSON.stringify(p));

  for (let i = 0; i < 10; i++) await current();
  check('W5 Widget-Abrufe fragen Twitch nicht', fakePredictionRequests === 1, String(fakePredictionRequests));
  const r = await request('/api/twitch/prediction/current', { Origin: 'https://fremd.example' });
  check('W6 Fremde Herkunft: 403', r.status === 403, String(r.status));

  await send('channel.prediction.lock', { ...base, outcomes: outs(), locked_at: '2026-11-14T20:02:00Z' });
  await send('channel.prediction.progress', { ...base, outcomes: outs(), locks_at: '2026-11-14T20:02:00Z' });
  p = await current();
  check('W7 lock, danach verspätetes progress: bleibt LOCKED', p.status === 'LOCKED' && p.lockedAt === '2026-11-14T20:02:00Z', JSON.stringify(p));

  await send('channel.prediction.end', { ...base, outcomes: outs(2666), status: 'resolved', winning_outcome_id: 'x', ended_at: '2026-11-14T20:30:00Z' });
  p = await current();
  check('W8 end: RESOLVED, Sieger, endedAt, echte Auszahlung', p.status === 'RESOLVED' && p.winningOutcomeId === 'x' && p.endedAt === '2026-11-14T20:30:00Z' && p.outcomes[0].topPredictors[0].channelPointsWon === 2666, JSON.stringify(p));
  // Statistik der Wetten (nur resolved zählt) prüft das Szenario statistik (S17b)
  check('W9a Abstimmungs-Endpunkt bleibt unberührt', JSON.parse((await request('/api/twitch/poll/current')).body).status === 'WAITING');
  check('W9 Kein HTTP-Fehler, nur Statuswechsel im Log', logs.filter(l => l.includes('[Wette]')).length <= 5 && !logs.some(l => l.includes('Prediction API Fehler')), logs.filter(l => l.includes('[Wette]')).join(' | '));
}

// Abstimmung über EventSub (Spec wetten-abstimmungen.md, Schritt 2): neuer Endpunkt mit letztem Stand
async function abstimmung() {
  // Beim Verbinden läuft schon eine Abstimmung
  fakePoll = { id: 'v0', title: 'Laufend', status: 'ACTIVE', duration: 120, started_at: '2026-11-14T19:00:00Z', ended_at: null,
    bits_voting_enabled: false, bits_per_vote: 0, channel_points_voting_enabled: false, channel_points_per_vote: 0,
    choices: [{ id: 'a', title: 'Ja', votes: 2, channel_points_votes: 0, bits_votes: 0 }, { id: 'b', title: 'Nein', votes: 1, channel_points_votes: 0, bits_votes: 0 }] };
  await welcome();
  let n = 0;
  const send = (subType, event) => deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `v${++n}` }, payload: { event } });
  const current = async () => JSON.parse((await request('/api/twitch/poll/current')).body);
  const types = ['channel.poll.begin', 'channel.poll.progress', 'channel.poll.end'];

  check('V1 Abos für channel.poll.begin, .progress und .end', types.every(t => subscribed.includes(t)), subscribed.join(','));
  check('V2 Ausgangsstand einmal je Verbindung abgefragt', fakePollRequests === 1, String(fakePollRequests));
  let p = await current();
  check('V3 Laufende Abstimmung nach dem Verbinden bekannt', p.pollId === 'v0' && p.status === 'ACTIVE' && p.endsAt === '2026-11-14T19:02:00.000Z' && !Number.isNaN(Date.parse(p.updatedAt)), JSON.stringify(p));

  const base = { id: 'v1', broadcaster_user_id: '4711', title: 'Längster Spargel?', started_at: '2026-11-14T20:00:00Z',
    bits_voting: { is_enabled: false, amount_per_vote: 0 }, channel_points_voting: { is_enabled: false, amount_per_vote: 0 } };
  const choices = (x, y) => [{ id: 'x', title: 'Weiß', votes: x, channel_points_votes: 0, bits_votes: 0 }, { id: 'y', title: 'Grün', votes: y, channel_points_votes: 0, bits_votes: 0 }];
  await send('channel.poll.begin', { ...base, choices: [{ id: 'x', title: 'Weiß' }, { id: 'y', title: 'Grün' }], ends_at: '2026-11-14T20:01:00Z' });
  await send('channel.poll.progress', { ...base, choices: choices(4, 3), ends_at: '2026-11-14T20:01:00Z' });
  p = await current();
  check('V4 begin/progress: ACTIVE mit Stimmen, endsAt, duration', p.pollId === 'v1' && p.status === 'ACTIVE' && p.choices[0].votes === 4 && p.choices[1].title === 'Grün'
    && p.endsAt === '2026-11-14T20:01:00Z' && p.duration === 60, JSON.stringify(p));
  for (let i = 0; i < 10; i++) await current();
  check('V5 Widget-Abrufe fragen Twitch nicht', fakePollRequests === 1, String(fakePollRequests));
  let r = await request('/api/twitch/poll/current', { Origin: 'null' });
  check('V6 Widget per file:/// (Herkunft null) darf lesen', r.status === 200, String(r.status));
  r = await request('/api/twitch/poll/current', { Origin: 'https://fremd.example' });
  check('V7 Fremde Herkunft: 403', r.status === 403, String(r.status));

  await send('channel.poll.end', { ...base, choices: choices(6, 3), status: 'completed', ended_at: '2026-11-14T20:01:00Z' });
  await send('channel.poll.end', { ...base, choices: choices(6, 3), status: 'archived', ended_at: '2026-11-14T20:01:00Z' });
  p = await current();
  check('V8 end: Endstand, endedAt; archived danach übernommen', p.status === 'ARCHIVED' && p.choices[0].votes === 6 && p.endedAt === '2026-11-14T20:01:00Z', JSON.stringify(p));
  check('V9 Nur Statuswechsel im Log', logs.filter(l => l.includes('[Abstimmung]')).length <= 5, logs.filter(l => l.includes('[Abstimmung]')).join(' | '));
}

// Ereignisstrom der Chat-Brücke wie ein Programm ohne Origin; sammelt die Ereignisse
const connect = query => new Promise((resolve, reject) => {
  const events = [];
  const req = http.get({ host: '127.0.0.1', port: PORT, path: `/api/chat/stream?${query}` }, res => {
    let buf = '';
    res.on('data', c => {
      buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: (\w+)$/m.exec(block), data = /^data: (.*)$/m.exec(block);
        if (ev && data) events.push({ event: ev[1], data: JSON.parse(data[1]) });
      }
    });
    resolve({ status: res.statusCode, events, close: () => req.destroy() });
  });
  req.on('error', reject);
});
const waitFor = async (cond, ms = 3000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await sleep(25); return cond(); };
// ebenso für Bedingungen, die selbst warten (z. B. eine Anfrage an den Server)
const waitForAsync = async (cond, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await cond()) return true; await sleep(25); } return cond(); };
const hasHello = c => c.events.some(e => e.event === 'hello');

// Chat-Brücke für lokale Verbraucher (Spec chat-bruecke.md, Teil A, Issue #74; Raid Teil D, #80)
async function chatBruecke() {
  await welcome();
  let n = 0;
  const chat = (login, id, text, extra = {}) => sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'notification', subscription_type: 'channel.chat.message', message_id: `cb${++n}` },
    payload: { event: { chatter_user_id: id, chatter_user_login: login, chatter_user_name: login, broadcaster_user_id: '4711', message_id: `m${n}`, message: { text }, badges: [], ...extra } } }));
  const chats = c => c.events.filter(e => e.event === 'chat').map(e => e.data.text);

  const rim = await connect('client=rimworld&prefixes=!,$');
  const coin = await connect('client=coinflip&commands=flip,!flip');
  await waitFor(() => hasHello(rim) && hasHello(coin));
  const hello = rim.events.find(e => e.event === 'hello');
  check('B1 Verbinden ohne Origin: hello mit Anmeldung', rim.status === 200 && hello && hello.data.client === 'rimworld' && JSON.stringify(hello.data.prefixes) === '["!","$"]' && hello.data.server === 'twitch-companion-js-server', JSON.stringify(rim.events));

  chat('kalle', '7', '$beer');
  chat('kalle', '7', '$beer 5');
  chat('kalle', '7', 'hallo zusammen');
  chat('anna', '8', '!bal');
  chat('anna', '8', 'FLIP');
  chat('anna', '8', '!BdU Lage?');
  chat('derbdu', '99', '!bal Antwort des Bots');
  chat('nightbot', '98', '!bal');
  chat('fremd', '55', '$beer', { source_broadcaster_user_id: '999' });
  chat('fritz', '4711', '!admin', { badges: [{ set_id: 'broadcaster' }] });
  // die letzte Nachricht geht an rim: dann sind alle davor verarbeitet (EventSub-Nachrichten der Reihe nach)
  await waitFor(() => chats(rim).includes('!admin') && chats(coin).length > 0);
  check('B2 Präfixe: $beer, $beer 5, !bal, !admin des Broadcasters; nicht Plaudern, Server-Befehle, Bots, fremder Chat',
    JSON.stringify(chats(rim)) === '["$beer","$beer 5","!bal","!admin"]', JSON.stringify(chats(rim)));
  check('B3 Zweite Verbindung bekommt nur ihre Befehle', JSON.stringify(chats(coin)) === '["FLIP"]', JSON.stringify(chats(coin)));
  const beer = rim.events.find(e => e.event === 'chat');
  const admin = rim.events.filter(e => e.event === 'chat').find(e => e.data.text === '!admin');
  check('B4 Felder und Abzeichen', beer.data.userId === '7' && beer.data.userLogin === 'kalle' && beer.data.messageId && beer.data.private === false && admin.data.badges.broadcaster === true, JSON.stringify(beer.data));

  chat('kalle', '7', '!privat');
  await waitFor(() => rim.events.some(e => e.event === 'privacy') && coin.events.some(e => e.event === 'privacy'));
  chat('kalle', '7', '$beer');
  await waitFor(() => chats(rim).length === 5);
  const privacy = rim.events.find(e => e.event === 'privacy');
  check('B5 !privat: Ereignis privacy an alle, Nachrichten danach mit private: true',
    privacy && privacy.data.userId === '7' && privacy.data.private === true && coin.events.some(e => e.event === 'privacy')
    && rim.events.filter(e => e.event === 'chat').pop().data.private === true, JSON.stringify(rim.events.slice(-2)));
  // $privat (Issue #242): trotz des angemeldeten Präfixes "$" nicht an die Mod, sonst antworten beide
  const dollarReplies = chatSent.length;
  chat('dora', '14', '$privat');
  await waitFor(() => chatSent.slice(dollarReplies).some(m => /Privatmodus an/.test(m.message)));
  chat('dora', '14', '$beer 2');
  await waitFor(() => chats(rim).includes('$beer 2'));
  check('B5a $privat: Ereignis privacy, Nachricht selbst nicht weitergereicht', rim.events.some(e => e.event === 'privacy' && e.data.userId === '14' && e.data.private === true)
    && !chats(rim).some(t => /privat/i.test(t)) && rim.events.filter(e => e.event === 'chat').pop().data.private === true, JSON.stringify(rim.events.slice(-3)));
  check('B6 Kein Nachrichtentext im Log, Verbinden protokolliert', logs.some(l => l.startsWith('[Chat-Brücke] rimworld verbunden')) && !logs.some(l => l.includes('$beer 5')));

  const send = (body, headers = JSON_TYPE) => request('/api/chat/send', headers, 'POST', JSON.stringify(body));
  const before = chatSent.length;
  let r = await send({ feature: 'rimworld', message: '  Kalle hat 120 Coins.  ' });
  let d = JSON.parse(r.body);
  check('B7 Senden: Antwort mit sent und Absender (ohne Bot: Broadcaster), Text gekürzt', r.status === 200 && d.ok === true && d.sent === true && d.sender === 'broadcaster'
    && chatSent.length === before + 1 && chatSent[chatSent.length - 1].message === 'Kalle hat 120 Coins.', r.body);
  r = await send({ feature: 'rimworld', message: 'zu schnell' });
  d = JSON.parse(r.body);
  check('B8 Zweite Nachricht binnen 1 s: 429 mit retryAfterMs, nichts gesendet', r.status === 429 && d.sent === false && d.retryAfterMs > 0 && chatSent.length === before + 1, r.body);
  r = await send({ feature: 'coinflip', message: 'Andere Funktion darf sofort' });
  check('B9 Abstand gilt je Funktion', r.status === 200 && JSON.parse(r.body).sent === true);
  const bad = [await send({ feature: 'bdu', message: 'x' }), await send({ feature: 'rimworld', message: '   ' }), await send({ message: 'x' })];
  check('B10 Unbekannte Funktion, leerer Text: 400', bad.every(x => x.status === 400), bad.map(x => x.status).join(','));
  r = await request('/api/chat/send', { 'Content-Type': 'text/plain' }, 'POST', 'x');
  check('B11 Ohne JSON: 415', r.status === 415, String(r.status));
  r = await send({ feature: 'rimworld', message: 'x' }, { ...JSON_TYPE, Origin: 'https://fremd.example' });
  check('B12 Fremde Herkunft: 403', r.status === 403, String(r.status));
  r = await request('/api/chat/stream?client=rimworld');
  check('B13 Ereignisstrom ohne Befehle und Präfixe: 400', r.status === 400, String(r.status));
  r = await request('/api/chat/stream?client=x&prefixes=!', { Host: 'example.com' });
  check('B14 Fremder Host: 403', r.status === 403, String(r.status));
  const ov = JSON.parse((await request(OVERVIEW)).body);
  check('B15 Chat-Absender: rimworld Vorgabe Bot, coinflip Broadcaster', ov.chat_senders.find(x => x.feature === 'rimworld').sender === 'bot' && ov.chat_senders.find(x => x.feature === 'coinflip').sender === 'broadcaster');
  check('B15a Übersicht nennt die verbundenen Verbraucher mit Zeitpunkt', JSON.stringify(ov.chat_bridge.clients.map(c => c.client)) === '["rimworld","coinflip"]' && ov.chat_bridge.clients.every(c => !Number.isNaN(Date.parse(c.connectedAt))), JSON.stringify(ov.chat_bridge));
  rim.close(); coin.close();
  await waitFor(() => logs.some(l => l.startsWith('[Chat-Brücke] rimworld getrennt')) && logs.some(l => l.startsWith('[Chat-Brücke] coinflip getrennt')));
  check('B16 Trennen wird protokolliert, Übersicht danach leer', logs.some(l => l.startsWith('[Chat-Brücke] rimworld getrennt')) && JSON.parse((await request(OVERVIEW)).body).chat_bridge.clients.length === 0);

  // Teil B: aktive Chatter und Kategorie (#79)
  const act = JSON.parse((await request('/api/chat/active')).body);
  const ids = act.chatters.map(c => c.id);
  check('B17 Aktive Chatter: anna (8) dabei; kalle (!privat), Broadcaster, Bots und fremder Chat nicht', ids.includes('8') && !ids.includes('7') && !ids.includes('4711') && !ids.includes('99') && !ids.includes('98') && !ids.includes('55')
    && act.windowMinutes === 60 && !Number.isNaN(Date.parse(act.updatedAt)), JSON.stringify(act));
  // Erste Nachricht ist !privat: nie in der Liste der aktiven Chatter, gleich in welcher Reihenfolge Chat-Brücke und Befehle laufen (Issue #157)
  const repliesBefore = chatSent.length;
  chat('neuling', '13', '!privat');
  await waitFor(() => chatSent.slice(repliesBefore).some(m => /Privatmodus an/.test(m.message)));
  const act18 = JSON.parse((await request('/api/chat/active')).body);
  check('B18 Erste Nachricht !privat: Zuschauer erscheint nicht als aktiver Chatter', !act18.chatters.some(c => c.id === '13'), JSON.stringify(act18.chatters.map(c => c.id)));
  chat('stille', '12', 'nur plaudern, kein Befehl', { badges: [{ set_id: 'vip' }] });
  let act2 = {};
  await waitForAsync(async () => { act2 = JSON.parse((await request('/api/chat/active')).body); return act2.chatters[0]?.id === '12'; });
  check('B18 Plaudern ohne Befehl zählt, zuletzt aktiv zuerst, Abzeichen', act2.chatters[0].id === '12' && act2.chatters[0].vip === true && act2.chatters[0].login === 'stille', JSON.stringify(act2.chatters[0]));
  sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'notification', subscription_type: 'channel.update', message_id: 'cu1' }, payload: { event: { broadcaster_user_id: '4711', category_name: 'RimWorld' } } }));
  await waitFor(() => logs.some(l => l.includes('Twitch-Kategorie: RimWorld (channel.update)')));
  const ch = JSON.parse((await request('/api/twitch/channel')).body);
  check('B19 Kategorie mit Zeitpunkt der Änderung', ch.category === 'RimWorld' && !Number.isNaN(Date.parse(ch.categoryChangedAt)) && ch.updatedAt === ch.categoryChangedAt && ch.live === false, JSON.stringify(ch));
  r = await request('/api/chat/active', { Origin: 'https://fremd.example' });
  check('B20 Fremde Herkunft: 403; Abrufe nicht im HTTP-Protokoll', r.status === 403 && !logs.some(l => l.startsWith('[HTTP] GET /api/chat/active -> 200')) && !logs.some(l => l.startsWith('[HTTP] GET /api/twitch/channel -> 200')), String(r.status));

  // Teil D (#80), am Ende, weil die Raid-Begrüßung danach selbst in den Chat schreibt.
  // Eingehender Raid doppelt zugestellt, ausgehender Raid: an beide Verbraucher genau eine Meldung.
  const rim2 = await connect('client=rimworld&prefixes=!');
  const coin2 = await connect('client=coinflip&commands=flip');
  await waitFor(() => hasHello(rim2) && hasHello(coin2));
  const raid = (id, event) => sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'notification', subscription_type: 'channel.raid', message_id: id }, payload: { event } }));
  const incoming = { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'Raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 12 };
  raid('raid-1', incoming);
  raid('raid-1', incoming);
  raid('raid-out', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewers: 5 });
  // der ausgehende Raid kommt zuletzt: ist er verarbeitet, kommt auch keine doppelte Meldung mehr
  await waitFor(() => rim2.events.some(e => e.event === 'raid') && coin2.events.some(e => e.event === 'raid')
    && logs.some(l => l.includes('Raid-Event von @raider in Warteschlange')) && logs.some(l => l.includes('Ausgehender Raid zu @freund')));
  const raids = c => c.events.filter(e => e.event === 'raid').map(e => e.data);
  const r1 = raids(rim2)[0] || {};
  check('B21 Eingehender Raid: genau eine Meldung mit ID, Zeitpunkt, Kanal und Zuschauern, an alle Verbraucher',
    raids(rim2).length === 1 && raids(coin2).length === 1 && r1.id === 'raid-1' && r1.fromId === '77' && r1.fromLogin === 'raider' && r1.fromName === 'Raider' && r1.viewers === 12 && !Number.isNaN(Date.parse(r1.at)),
    JSON.stringify(raids(rim2)));
  check('B22 Raid-Begrüßung läuft weiter, ausgehender Raid wird nicht gemeldet', logs.some(l => l.includes('Raid-Event von @raider in Warteschlange')) && logs.some(l => l.includes('Ausgehender Raid zu @freund')),
    logs.filter(l => /Raid/.test(l)).slice(-5).join(' | '));
  rim2.close(); coin2.close();
}

// Abstimmung im Auftrag eines Verbrauchers (Spec chat-bruecke.md, Teil C, Issue #81). Startversuche bei Twitch höchstens alle 5 s.
async function abstimmungStart() {
  await welcome();
  let n = 0;
  const send = (subType, event) => deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `ps${++n}` }, payload: { event } });
  const start = (body, headers = JSON_TYPE) => request('/api/twitch/poll/start', headers, 'POST', JSON.stringify(body));
  const created = (id, body) => ({ id, broadcaster_id: '4711', title: body.title, status: 'ACTIVE', duration: body.duration, started_at: new Date().toISOString(), ended_at: null,
    channel_points_voting_enabled: !!body.channel_points_voting_enabled, channel_points_per_vote: body.channel_points_per_vote || 0, bits_voting_enabled: false, bits_per_vote: 0,
    choices: body.choices.map((c, i) => ({ id: `${id}-c${i}`, title: c.title, votes: 0, channel_points_votes: 0, bits_votes: 0 })) });
  const twitchErr = (status, message) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: { status, message } } });
  const pollResults = c => c.events.filter(e => e.event === 'poll_result').map(e => e.data);
  const rim = await connect('client=rimworld&prefixes=!');
  const coin = await connect('client=coinflip&commands=flip');
  await waitFor(() => [rim, coin].every(c => c.events.some(e => e.event === 'hello')));
  const ask = { client: 'rimworld', title: 'Was kommt?', choices: ['Raid', 'Händler', 'Sonnenfinsternis'], durationS: 60 };

  let r = await start({ ...ask, choices: ['nur eine'] });
  const bad = [r, await start({ ...ask, title: 'x'.repeat(61) }), await start({ ...ask, durationS: 5 }), await start({ ...ask, client: undefined })];
  check('P1 Ungültige Anfragen: 400 invalid mit Grund, nichts bei Twitch', bad.every(x => x.status === 400 && JSON.parse(x.body).reason === 'invalid' && JSON.parse(x.body).ok === false) && pollCreates.length === 0, bad.map(x => x.body).join(' | '));
  r = await request('/api/twitch/poll/start', { 'Content-Type': 'text/plain' }, 'POST', 'x');
  const foreign = await start(ask, { ...JSON_TYPE, Origin: 'https://fremd.example' });
  check('P2 Ohne JSON 415, fremde Herkunft 403', r.status === 415 && foreign.status === 403 && pollCreates.length === 0, `${r.status} ${foreign.status}`);

  fakePollCreate = body => ({ data: { data: [created('np1', body)] } });
  r = await start({ ...ask, channelPointsPerVote: 3000 });
  let d = JSON.parse(r.body);
  const body1 = pollCreates[0] || {};
  check('P3 Start: läuft mit ID und Ende, Twitch bekommt Titel, Optionen, Dauer und 3000 Kanalpunkte je Zusatzstimme',
    r.status === 200 && d.ok === true && d.pollId === 'np1' && !Number.isNaN(Date.parse(d.endsAt)) && body1.broadcaster_id === '4711' && body1.duration === 60
    && body1.choices.length === 3 && body1.channel_points_voting_enabled === true && body1.channel_points_per_vote === 3000, `${r.body} ${JSON.stringify(body1)}`);
  const cur = JSON.parse((await request('/api/twitch/poll/current')).body);
  check('P4 Stand am Endpunkt sofort ACTIVE, ohne auf channel.poll.begin zu warten', cur.pollId === 'np1' && cur.status === 'ACTIVE' && cur.channelPointsVoting.amountPerVote === 3000, JSON.stringify(cur));
  r = await start(ask);
  d = JSON.parse(r.body);
  check('P5 Zweiter Start, während eine Abstimmung läuft: 409 poll_active, Twitch nicht gefragt', r.status === 409 && d.reason === 'poll_active' && d.activePollId === 'np1' && pollCreates.length === 1, r.body);

  const evtBase = { id: 'np1', broadcaster_user_id: '4711', title: 'Was kommt?', started_at: cur.startedAt };
  const evtChoices = votes => votes.map((v, i) => ({ id: `np1-c${i}`, title: ask.choices[i], votes: v, channel_points_votes: i === 1 ? 2 : 0, bits_votes: 0 }));
  await send('channel.poll.begin', { ...evtBase, choices: evtChoices([0, 0, 0]), ends_at: cur.endsAt });
  await send('channel.poll.progress', { ...evtBase, choices: evtChoices([1, 4, 2]), ends_at: cur.endsAt });
  const chatBefore = chatSent.length;
  await send('channel.poll.end', { ...evtBase, choices: evtChoices([2, 5, 5]), status: 'completed', ended_at: new Date().toISOString() });
  await waitFor(() => pollResults(rim).length > 0);
  await send('channel.poll.end', { ...evtBase, choices: evtChoices([2, 5, 5]), status: 'archived', ended_at: new Date().toISOString() });
  await waitFor(() => chatSent.length > chatBefore);
  await sleep(150);   // bewusst fest: geprüft wird, dass kein zweites poll_result über den Ereignisstrom nachkommt
  const res1 = pollResults(rim)[0] || {};
  check('P6 Ende: genau ein poll_result an den startenden Verbraucher, mit Stimmen und allen Gleichplatzierten',
    pollResults(rim).length === 1 && res1.pollId === 'np1' && res1.status === 'COMPLETED' && res1.totalVotes === 12 && res1.choices[1].channelPointsVotes === 2
    && JSON.stringify(res1.winners.map(w => w.title)) === '["Händler","Sonnenfinsternis"]', JSON.stringify(pollResults(rim)));
  check('P7 Andere Verbraucher bekommen kein Ergebnis; Ergebniszeile im Chat wie bisher', pollResults(coin).length === 0 && chatSent.slice(chatBefore).filter(m => /Die Umfrage "Was kommt\?" wurde beendet/.test(m.message)).length === 1,
    JSON.stringify(chatSent.slice(chatBefore)));

  r = await start(ask);
  d = JSON.parse(r.body);
  check('P8 Neuer Versuch binnen 5 s: 429 too_fast mit retryAfterMs', r.status === 429 && d.reason === 'too_fast' && d.retryAfterMs > 0 && pollCreates.length === 1, r.body);
  await sleep(d.retryAfterMs + 50);   // bewusst fest: Mindestabstand 5 s zwischen Startversuchen bei Twitch (echte Zeit)
  fakePollCreate = () => { throw twitchErr(400, "The broadcaster already has a poll that's running; you may not create another poll until the current poll completes."); };
  r = await start(ask);
  d = JSON.parse(r.body);
  check('P9 Fremde Abstimmung, die der Server nicht kannte: Twitch lehnt ab, 409 poll_active', r.status === 409 && d.reason === 'poll_active' && pollCreates.length === 2, r.body);

  await sleep(5050);   // bewusst fest: Mindestabstand 5 s zwischen Startversuchen bei Twitch (echte Zeit)
  fakePollCreate = body => ({ data: { data: [created('np2', body)] } });
  r = await start(ask);
  check('P10 Nächste Abstimmung startet', r.status === 200 && JSON.parse(r.body).pollId === 'np2', r.body);
  await send('channel.poll.end', { id: 'np2', broadcaster_user_id: '4711', title: 'Was kommt?', started_at: new Date().toISOString(), choices: evtChoices([1, 0, 0]).map(c => ({ ...c, id: c.id.replace('np1', 'np2') })), status: 'terminated', ended_at: new Date().toISOString() });
  await waitFor(() => pollResults(rim).length > 1);
  const res2 = pollResults(rim)[1] || {};
  check('P11 In Twitch abgebrochen: poll_result mit Status TERMINATED', res2.pollId === 'np2' && res2.status === 'TERMINATED' && res2.winners.length === 1 && res2.winners[0].title === 'Raid', JSON.stringify(res2));

  await sleep(5050);   // bewusst fest: Mindestabstand 5 s zwischen Startversuchen bei Twitch (echte Zeit)
  rim.close();
  await waitFor(() => logs.some(l => l.startsWith('[Chat-Brücke] rimworld getrennt')));
  fakePollCreate = body => ({ data: { data: [created('np3', body)] } });
  r = await start(ask);
  await send('channel.poll.end', { id: 'np3', broadcaster_user_id: '4711', title: 'Was kommt?', started_at: new Date().toISOString(), choices: evtChoices([0, 0, 0]), status: 'completed', ended_at: new Date().toISOString() });
  await waitFor(() => logs.some(l => l.startsWith('[Abstimmung] Ergebnis für rimworld verworfen: nicht verbunden')));
  check('P12 Verbraucher nicht mehr verbunden: Abstimmung läuft, Ergebnis verworfen, kein Fehler', r.status === 200 && logs.some(l => l.startsWith('[Abstimmung] Ergebnis für rimworld verworfen: nicht verbunden')) && pollResults(coin).length === 0);

  await sleep(5050);   // bewusst fest: Mindestabstand 5 s zwischen Startversuchen bei Twitch (echte Zeit)
  const createsBefore = pollCreates.length;
  fakePollCreate = () => { throw twitchErr(401, 'Missing scope: channel:manage:polls'); };
  r = await start(ask);
  d = JSON.parse(r.body);
  const r2 = await start(ask);
  const d2 = JSON.parse(r2.body);
  check('P13 Ohne Scope channel:manage:polls: 403 missing_scope mit Hinweis auf /login', r.status === 403 && d.reason === 'missing_scope' && /\/login/.test(d.error), r.body);
  check('P14 Danach sofort missing_scope, ohne Twitch erneut zu fragen', r2.status === 403 && d2.reason === 'missing_scope' && pollCreates.length === createsBefore + 2, `${r2.body} ${pollCreates.length - createsBefore}`);
  check('P15 Log nennt Verbraucher und Titel, keine Secrets', logs.some(l => l.startsWith('[Abstimmung] rimworld startet „Was kommt?“ (3 Optionen, 60 s, Zusatzstimme 3000 Kanalpunkte)'))
    && !logs.some(l => SECRETS.some(s => l.includes(s))));
  coin.close();
}

// HTTP-Protokoll gestrafft (15.11.2026): erfolgreiche Widget-Abrufe nur mit "http debug on", Fehler und /token immer
async function httpLog() {
  const QUIET = ['/api/twitch/prediction/current', '/api/twitch/poll/current', '/api/twitch/stream', '/api/twitch/subcounter', '/api/privacy/optouts', '/api/stream/lucky'];
  const httpLines = p => logs.filter(l => l.startsWith(`[HTTP] GET ${p} `));
  for (const p of QUIET) await request(p);
  await sleep(50);   // bewusst fest: geprüft wird, dass KEINE Zeile erscheint
  check('H1 Erfolgreiche Widget-Abrufe erscheinen nicht im Protokoll', QUIET.every(p => httpLines(p).length === 0), QUIET.map(p => `${p}:${httpLines(p).length}`).join(' '));
  await request('/api/twitch/poll/current', { Origin: 'https://fremd.example' });
  await waitFor(() => httpLines('/api/twitch/poll/current').some(l => l.includes('-> 403')));
  check('H2 Abgelehnte Herkunft (403) bleibt sichtbar', httpLines('/api/twitch/poll/current').some(l => l.includes('-> 403')), httpLines('/api/twitch/poll/current').join(' | '));
  await request('/token', { Host: `localhost:${PORT}` });
  await request('/status');
  await waitFor(() => httpLines('/token').length > 0 && httpLines('/status').length > 0);
  check('H3 /token und andere Endpunkte bleiben sichtbar', httpLines('/token').length === 1 && httpLines('/status').length === 1);
  rl.emit('line', 'http debug on');
  await request('/api/twitch/prediction/current');
  await waitFor(() => httpLines('/api/twitch/prediction/current').length > 0);
  check('H4 http debug on: Widget-Abrufe wieder im Protokoll', logs.some(l => l.startsWith('[HTTP] Testmodus an')) && httpLines('/api/twitch/prediction/current').length === 1);
  rl.emit('line', 'http debug off');
  await request('/api/twitch/stream');
  await sleep(50);   // bewusst fest: geprüft wird, dass KEINE Zeile erscheint
  check('H5 http debug off: wieder still', logs.some(l => l.startsWith('[HTTP] Testmodus aus')) && httpLines('/api/twitch/stream').length === 0);
  rl.emit('line', 'http irgendwas');
  rl.emit('line', 'help');
  await waitFor(() => logs.includes('Nutzung: http debug on|off') && logs.some(l => l.startsWith(' http debug on|off')));
  check('H6 Falsche Eingabe zeigt Nutzung, Hilfe nennt den Befehl', logs.includes('Nutzung: http debug on|off') && logs.some(l => l.startsWith(' http debug on|off')));
}

// Glückspilz des Abends (Spec wetten-abstimmungen.md, Schritt 4): Endpunkt, Statistik, Bericht
async function glueckspilz() {
  await welcome();
  let n = 0;
  const send = (subType, event) => track(deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `g${++n}` }, payload: { event } }));
  const LUCKY = '/api/stream/lucky';
  const lucky = async () => JSON.parse((await request(LUCKY)).body);
  const tp = (id, name, used, won) => ({ user_id: id, user_login: name.toLowerCase(), user_name: name, channel_points_used: used, channel_points_won: won });

  let l = await lucky();
  check('L1 Vor dem Stream: keiner, keine Tipper', l.stream === 'none' && l.luckyBettors.length === 0 && l.bettors === 0, JSON.stringify(l));
  send('stream.online', { id: 'st1', type: 'live', started_at: new Date().toISOString() });
  await settle();
  send('channel.prediction.end', { id: 'p1', status: 'resolved', winning_outcome_id: 'ja', outcomes: [
    { id: 'ja', title: 'Ja', users: 2, channel_points: 400, top_predictors: [tp('1', 'Anna', 300, 750), tp('2', 'Bert', 100, 250)] },
    { id: 'nein', title: 'Nein', users: 1, channel_points: 600, top_predictors: [tp('3', 'Cora', 600, 0)] },
  ] });
  send('channel.prediction.end', { id: 'p2', status: 'canceled', winning_outcome_id: null, outcomes: [{ id: 'x', channel_points: 9999, top_predictors: [tp('3', 'Cora', 9999, 0)] }] });
  await settle();
  l = await lucky();
  check('L2 Aufgelöste Wette: Anna Glückspilz mit +450, Abbruch zählt nicht', l.stream === 'live' && JSON.stringify(l.luckyBettors) === '[{"name":"Anna","net":450,"bets":1}]' && l.bettors === 3 && l.predictions === 1, JSON.stringify(l));
  check('L3 Keine IDs im Endpunkt', !JSON.stringify(l).includes('"1"') && !('userId' in l.luckyBettors[0]));
  let r = await request(LUCKY, { Origin: 'null' });
  check('L4 Widget per file:/// darf lesen, fremde Herkunft nicht', r.status === 200 && (await request(LUCKY, { Origin: 'https://fremd.example' })).status === 403);
  const st = JSON.parse((await request(STATS)).body).stream;
  check('L5 Statistik der Webkonsole: Glückspilz und Zahl der Tipper', st.lucky_bettors[0].name === 'Anna' && st.bettors === 3, JSON.stringify(st.lucky_bettors));
  send('channel.raid', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewers: 5 });
  await settle();
  const reportsDir = path.join(workDir, 'stream_reports');
  const txt = fs.readdirSync(reportsDir).filter(f => f.endsWith('.txt')).map(f => fs.readFileSync(path.join(reportsDir, f), 'utf8')).join('\n');
  check('L6 Bericht nach dem Raid nennt den Glückspilz', txt.includes('Glückspilz des Abends: Anna mit +450 Kanalpunkten Reingewinn aus 1 Wette'), txt);
}

// Ergebniszeilen über den Server (Spec wetten-abstimmungen.md, Schritt 3b)
async function ergebnis() {
  // Ausgangsstand: eine schon aufgelöste Wette (z. B. vor dem Neustart) darf nichts auslösen
  fakePrediction = { id: 'alt', title: 'Alte Wette', status: 'RESOLVED', winning_outcome_id: 'a', prediction_window: 60, created_at: '2026-11-14T18:00:00Z', locked_at: '2026-11-14T18:01:00Z', ended_at: '2026-11-14T18:05:00Z',
    outcomes: [{ id: 'a', title: 'Ja', users: 1, channel_points: 100, color: 'BLUE', top_predictors: [{ user_id: '5', user_login: 'x', user_name: 'X', channel_points_used: 100, channel_points_won: 100 }] }] };
  await welcome();
  let n = 0;
  const send = (subType, event) => deliver(sockets[0], { metadata: { message_type: 'notification', subscription_type: subType, message_id: `e${++n}` }, payload: { event } });
  const chat = (login, id, text) => send('channel.chat.message', { chatter_user_id: id, chatter_user_login: login, chatter_user_name: login, broadcaster_user_id: '4711', message_id: `m${n}`, message: { text }, badges: [] });
  const RESULTS = '/api/admin/chat/results';
  const set = (body, headers = { Origin: OWN[0], ...JSON_TYPE }) => request(RESULTS, headers, 'POST', JSON.stringify(body));
  const lines = re => chatSent.filter(b => re.test(b.message));
  const wette = id => {
    const base = { id, broadcaster_user_id: '4711', title: 'Versenkt er den Tanker?', started_at: '2026-11-14T20:00:00Z' };
    const outs = won => [
      { id: 'ja', title: 'Ja', color: 'blue', users: 2, channel_points: 42000, top_predictors: [{ user_id: '7', user_login: 'kaleun_kalle', user_name: 'Kaleun_Kalle', channel_points_used: 10000, channel_points_won: won }] },
      { id: 'nein', title: 'Nein', color: 'pink', users: 3, channel_points: 71000, top_predictors: null },
    ];
    return {
      begin: () => send('channel.prediction.begin', { ...base, outcomes: [{ id: 'ja', title: 'Ja', color: 'blue' }, { id: 'nein', title: 'Nein', color: 'pink' }], locks_at: '2026-11-14T20:01:00Z' }),
      lock: () => send('channel.prediction.lock', { ...base, outcomes: outs(null), locked_at: '2026-11-14T20:01:00Z' }),
      end: (status = 'resolved') => send('channel.prediction.end', { ...base, outcomes: outs(status === 'resolved' ? 26905 : 0), status, winning_outcome_id: status === 'resolved' ? 'ja' : null, ended_at: '2026-11-14T20:05:00Z' }),
    };
  };
  const TEXT = 'Die Vorhersage ist beendet! »Ja« gewinnt mit einer Quote von 2,69. Als größter Gewinner räumt Kaleun_Kalle 26.905 Kanalpunkte ab.';

  let ov = JSON.parse((await request(OVERVIEW)).body);
  check('E1 Übersicht: Ergebniszeilen in der Vorgabe an (Nutzer, 14.11.2026), Absender in der Liste', JSON.stringify(ov.chat_results.map(x => [x.line, x.enabled])) === '[["prediction",true],["poll",true]]'
    && ov.chat_senders.some(x => x.feature === 'prediction' && x.sender === 'broadcaster') && ov.chat_senders.some(x => x.feature === 'poll'), JSON.stringify(ov.chat_results));
  check('E2 Aufgelöste Wette aus dem Ausgangsstand: trotz Schalter an keine Zeile, kein Log-Eintrag', !logs.some(l => /Ergebniszeile (nicht )?gesendet/.test(l)) && lines(/Vorhersage/).length === 0);

  // Fall „aus“ (älteres Widget schreibt selbst): erst ausschalten
  await set({ line: 'prediction', enabled: false });
  let w = wette('w1'); await w.begin(); await w.lock(); await w.end();
  check('E3 Schalter aus: nichts im Chat, Text im Log', lines(/Vorhersage/).length === 0 && logs.some(l => l === `[Wette] Ergebniszeile nicht gesendet, Schalter aus (results prediction on): ${TEXT}`), logs.filter(l => l.includes('Ergebniszeile')).join(' | '));

  let r = await set({ line: 'prediction', enabled: true });
  check('E4 Einschalten per Webkonsole: gespeichert', r.status === 200 && JSON.parse(r.body).changed === true && JSON.parse(fs.readFileSync(path.join(workDir, 'chat_results.json'), 'utf8')).prediction === true, r.body);
  const bad = [await set({ line: 'gibtsnicht', enabled: true }), await set({ line: '__proto__', enabled: true }), await set({ line: 'poll', enabled: 'ja' }), await set({ line: 'poll', enabled: true }, { Origin: 'https://fremd.example', ...JSON_TYPE })];
  check('E5 Falsche Zeile oder Wert: 400; fremde Herkunft: 403', bad.slice(0, 3).every(x => x.status === 400) && bad[3].status === 403, bad.map(x => x.status).join(','));

  w = wette('w2'); await w.begin(); await w.end(); await waitFor(() => lines(/Vorhersage/).length > 0);
  let got = lines(/Vorhersage/);
  check('E6 Schalter an: Zeile wörtlich wie im Wetten-Widget, als Broadcaster', got.length === 1 && got[0].message === TEXT && got[0].sender_id === '4711', JSON.stringify(got));
  await w.end();   // ob eine Zeile kommt, entscheidet der Server sofort; gesendet wird danach
  check('E7 Ende doppelt gemeldet: nur eine Zeile', lines(/Vorhersage/).length === 1);
  w = wette('w3'); await w.begin(); await w.end('canceled');
  check('E8 Abgebrochene Wette: keine Zeile', lines(/Vorhersage/).length === 1);

  await chat('kaleun_kalle', '7', '!privat');
  w = wette('w4'); await w.begin(); await w.end(); await waitFor(() => lines(/Vorhersage/).length > 1);
  got = lines(/Vorhersage/);
  check('E9 !privat: größter Gewinner als „ein anonymer Zuschauer“', got.length === 2 && got[1].message.includes('räumt ein anonymer Zuschauer 26.905 Kanalpunkte ab.') && !got[1].message.includes('Kaleun'), JSON.stringify(got[1]));

  // Abstimmung
  await set({ line: 'poll', enabled: true });
  const pbase = { id: 'v1', broadcaster_user_id: '4711', title: 'Längster Spargel?', started_at: '2026-11-14T21:00:00Z',
    bits_voting: { is_enabled: false, amount_per_vote: 0 }, channel_points_voting: { is_enabled: false, amount_per_vote: 0 } };
  const choices = [{ id: 'x', title: 'Weiß', votes: 5 }, { id: 'y', title: 'Grün', votes: 3 }, { id: 'z', title: 'Lila', votes: 1 }];
  await send('channel.poll.begin', { ...pbase, choices: choices.map(({ id, title }) => ({ id, title })), ends_at: '2026-11-14T21:01:00Z' });
  await send('channel.poll.end', { ...pbase, choices, status: 'completed', ended_at: '2026-11-14T21:01:00Z' });
  await send('channel.poll.end', { ...pbase, choices, status: 'archived', ended_at: '2026-11-14T21:01:00Z' });
  await waitFor(() => lines(/Umfrage/).length > 0);
  got = lines(/Umfrage/);
  check('E10 Abstimmung: Zeile wörtlich wie SpargelPoll, nur einmal trotz archived',
    got.length === 1 && got[0].message === 'Die Umfrage "Längster Spargel?" wurde beendet und hier sind eure Ergebnisse. Den längsten Spargel hat "Weiß" mit 56 Prozent der Stimmen, gefolgt von "Grün" mit 33 Prozent der Stimmen.', JSON.stringify(got));
  ov = JSON.parse((await request(OVERVIEW)).body);
  check('E11 Übersicht zeigt beide Zeilen an', ov.chat_results.every(x => x.enabled === true), JSON.stringify(ov.chat_results));
  r = await set({ line: 'prediction', enabled: false });
  check('E12 Ausschalten: gespeichert, Log-Zeile', r.status === 200 && JSON.parse(fs.readFileSync(path.join(workDir, 'chat_results.json'), 'utf8')).prediction === false && logs.some(l => l === '[Chat] Webkonsole: Ergebniszeile Wett-Ergebnis aus – der Server schreibt kein Ergebnis mehr in den Chat'));
}

async function effekteAlt() {
  const r = await request(OVERVIEW);
  check('O1 Gespeichertes "manual" wird zu auto', JSON.parse(r.body).effect_mode === 'auto', r.body.slice(0, 200));
}

async function serverBeenden() {
  let r = await request(OVERVIEW);
  check('D1 Ohne AuthServer.cmd: can_restart ist false', JSON.parse(r.body).can_restart === false, r.body);
  r = await request(SHUTDOWN);
  check('D2 GET beendet nicht: 404', r.status === 404, String(r.status));
  r = await request(SHUTDOWN, JSON_TYPE, 'POST', '{}');
  check('D3 POST ohne Herkunft: 403', r.status === 403, String(r.status));
  for (const origin of ['null', 'http://absolute', 'https://fremd.example']) {
    r = await request(SHUTDOWN, { Origin: origin, ...JSON_TYPE }, 'POST', '{}');
    check(`D4 POST von Herkunft ${origin}: 403`, r.status === 403, String(r.status));
  }
  r = await request(SHUTDOWN, { Origin: OWN[0], ...JSON_TYPE, Host: 'example.com' }, 'POST', '{}');
  check('D5 POST mit fremdem Host: 403', r.status === 403, String(r.status));
  r = await request(SHUTDOWN, { Origin: OWN[0], 'Content-Type': 'text/plain' }, 'POST', '{}');
  check('D6 POST ohne JSON: 415', r.status === 415, String(r.status));
  r = await request(SHUTDOWN, { Origin: OWN[0] }, 'POST');
  check('D7 POST ohne Inhalt: 415', r.status === 415, String(r.status));
  r = await request(RESTART, { Origin: OWN[0], ...JSON_TYPE }, 'POST', '{}');
  check('D8 Neustart ohne AuthServer.cmd: 409', r.status === 409, String(r.status));
  await sleep(EXIT_WAIT_MS);   // bewusst fest: geprüft wird, dass der Server nicht bzw. genau einmal endet
  check('D9 Keine dieser Anfragen beendet den Server', exits.length === 0, JSON.stringify(exits));

  // Früherer Fehler (10.12.2026): Mit offenem Live-Log (die Webkonsole hält es immer offen) stürzte das Beenden ab, weil das HTTP-Protokoll
  // an die eben beendete Live-Log-Verbindung schrieb („write after end“). Ein Absturz beendet hier den Testprozess ohne FAIL-Zeilen.
  const live = openLogStream();
  await waitFor(() => live.events.some(e => e.event === 'hello'));
  r = await request(SHUTDOWN, { Origin: OWN[0], ...JSON_TYPE }, 'POST', '{}');
  const d = JSON.parse(r.body);
  check('D10 Beenden: Antwort mit Prozess-ID und Uhrzeit', r.status === 200 && d.ok === true && d.pid === process.pid && !Number.isNaN(Date.parse(d.at)), r.body);
  check('D11 Die Antwort kommt vor dem Ende', exits.length === 0, JSON.stringify(exits));
  r = await request(SHUTDOWN, { Origin: OWN[0], ...JSON_TYPE }, 'POST', '{}');
  check('D12 Zweiter Auftrag: 409', r.status === 409, String(r.status));
  await sleep(EXIT_WAIT_MS);   // bewusst fest: geprüft wird, dass der Server nicht bzw. genau einmal endet
  check('D13 Der Server endet genau einmal mit Code 0', JSON.stringify(exits) === '[0]', JSON.stringify(exits));
  check('D14 Das Ende steht in der Konsole', logs.some(l => l.includes(`[Webkonsole] Server wird beendet (PID ${process.pid})`)));
  check('D15 Offenes Live-Log: vom Server beendet, kein Absturz', live.ended, JSON.stringify({ ended: live.ended, events: live.events.length }));
}

async function serverNeustart() {
  let r = await request(OVERVIEW);
  check('E1 Mit AuthServer.cmd: can_restart ist true', JSON.parse(r.body).can_restart === true, r.body);
  r = await request(RESTART, JSON_TYPE, 'POST', '{}');
  check('E2 POST ohne Herkunft: 403', r.status === 403, String(r.status));
  const live = openLogStream();   // wie die Webkonsole; früherer Fehler siehe serverBeenden (D15)
  await waitFor(() => live.events.some(e => e.event === 'hello'));
  r = await request(RESTART, { Origin: OWN[1], ...JSON_TYPE }, 'POST', '{}');
  const d = JSON.parse(r.body);
  check('E3 Neustart: Antwort mit Prozess-ID und Uhrzeit', r.status === 200 && d.ok === true && d.pid === process.pid && !Number.isNaN(Date.parse(d.at)), r.body);
  r = await request(SHUTDOWN, { Origin: OWN[1], ...JSON_TYPE }, 'POST', '{}');
  check('E4 Beenden während des Neustarts: 409', r.status === 409, String(r.status));
  await sleep(EXIT_WAIT_MS);   // bewusst fest: geprüft wird, dass der Server nicht bzw. genau einmal endet
  check('E5 Der Server endet genau einmal mit Code 75', JSON.stringify(exits) === '[75]', JSON.stringify(exits));
  check('E6 Der Neustart steht in der Konsole', logs.some(l => l.includes(`[Webkonsole] Server wird neu gestartet (PID ${process.pid})`)));
  check('E7 Offenes Live-Log: vom Server beendet, kein Absturz, Exit-Code 75 bleibt', live.ended, JSON.stringify({ ended: live.ended, events: live.events.length }));
}

// Unbehandelte asynchrone Fehler (ADR 0027, Nachtrag, Abschnitt 10): Ohne Fänger hätte schon die erste Ablehnung
// diesen Testprozess beendet (Abbruch statt FAIL-Zeilen).
async function unbehandelt() {
  const overview = async () => JSON.parse((await request(OVERVIEW)).body);
  let d = await overview();
  check('U1 Ohne Fehler: Zähler 0, kein letzter Fehler', d.unhandled_errors && d.unhandled_errors.count === 0 && d.unhandled_errors.last_at === null && d.unhandled_errors.last_text === null, JSON.stringify(d.unhandled_errors));
  const before = logs.length;
  Promise.reject(new Error(`asynchron kaputt ${SECRETS[0]}`));
  Promise.reject(new Error(`asynchron kaputt ${SECRETS[0]}`));
  await waitFor(() => logs.slice(before).some(l => l.includes('Unbehandelter asynchroner Fehler')));
  for (let i = 0; i < 40 && (await overview()).unhandled_errors.count < 2; i++) await sleep(25);
  d = await overview();
  const lines = logs.slice(before).filter(l => l.includes('Unbehandelter asynchroner Fehler'));
  check('U2 Server läuft weiter, beide gezählt, letzter Fehler mit Zeit, Secret entfernt', d.pid === process.pid && d.unhandled_errors.count === 2 && !Number.isNaN(Date.parse(d.unhandled_errors.last_at))
    && d.unhandled_errors.last_text.startsWith('asynchron kaputt') && !d.unhandled_errors.last_text.includes(SECRETS[0]), JSON.stringify(d.unhandled_errors));
  check('U3 Gleicher Fehler direkt hintereinander nur einmal im Log, mit Stack', lines.length === 1 && lines[0].includes('der Server läuft weiter: Error: asynchron kaputt') && lines[0].includes('admin-test.js'), JSON.stringify(lines));
  const errors = JSON.parse((await request(ERROR_LOG)).body).entries;
  check('U4 Im Fehlerprotokoll, ohne Secret', errors.some(e => e.text.includes('Unbehandelter asynchroner Fehler')) && !JSON.stringify(errors).includes(SECRETS[0]), JSON.stringify(errors.slice(0, 2)));
  Promise.reject('ohne Fehlerobjekt');
  for (let i = 0; i < 40 && (await overview()).unhandled_errors.count < 3; i++) await sleep(25);
  d = await overview();
  const status = JSON.parse((await request('/status')).body);
  check('U5 Ablehnung ohne Fehlerobjekt: Text, neue Logzeile; /status ohne neues Feld (ADR 0018)', d.unhandled_errors.count === 3 && d.unhandled_errors.last_text === 'ohne Fehlerobjekt'
    && logs.slice(before).filter(l => l.includes('Unbehandelter asynchroner Fehler')).length === 2 && status.pid === process.pid && !('unhandled_errors' in status), JSON.stringify({ o: d.unhandled_errors, s: Object.keys(status) }));
}

// Zeitversatz zu Twitch (Issue #77, Spec wetten-abstimmungen.md): Messung aus message_timestamp, Felder für die Widgets,
// Hinweise je Serverlauf einmal, Konsole clock show|sync
async function uhr() {
  const stamp = (type, offsetMs) => ({ message_type: type, message_id: `uhr-${type}-${offsetMs}-${Math.random()}`, message_timestamp: new Date(Date.now() + offsetMs).toISOString() });
  const near = (v, ms) => typeof v === 'number' && Math.abs(v - ms) < 500;
  const errors = re => logs.filter(l => re.test(l)).length;
  let d = JSON.parse((await request(OVERVIEW)).body), pred = JSON.parse((await request('/api/twitch/prediction/current')).body);
  check('U1 Vor der ersten Nachricht: kein Wert statt 0', d.clock === null && pred.clockOffsetMs === null && pred.clockOffsetAt === null, JSON.stringify({ clock: d.clock, pred: pred.clockOffsetMs }));
  await deliver(sockets[0], { metadata: stamp('session_welcome', 8600), payload: { session: { id: 's', keepalive_timeout_seconds: 3600 } } });
  d = JSON.parse((await request(OVERVIEW)).body);
  pred = JSON.parse((await request('/api/twitch/prediction/current')).body);
  const poll = JSON.parse((await request('/api/twitch/poll/current')).body);
  check('U2 Erste Messung mit dem Welcome: PC-Uhr geht 8,6 s nach, für Wette, Abstimmung und Webkonsole', near(d.clock && d.clock.offset_ms, 8600) && d.clock.level === 'warn'
    && near(pred.clockOffsetMs, 8600) && near(poll.clockOffsetMs, 8600) && !Number.isNaN(Date.parse(pred.clockOffsetAt)), JSON.stringify({ clock: d.clock, pred: pred.clockOffsetMs, poll: poll.clockOffsetMs }));
  check('U3 Logzeile zur Messung und Hinweis über 3 s, einmal', logs.some(l => /^\[Uhr\] Versatz zu Twitch: PC-Uhr geht 8,\d s nach$/.test(l)) && errors(/^\[Uhr\] Zeitversatz hoch, System-Uhrzeit synchronisieren/) === 1, logs.filter(l => l.startsWith('[Uhr]')).join(' | '));
  rl.emit('line', 'clock sync');
  for (const ms of [24000, 25200, 24500]) await deliver(sockets[0], { metadata: stamp('session_keepalive', ms), payload: {} });
  await waitFor(() => logs.some(l => l.startsWith('[Uhr] Neu gemessen')));
  d = JSON.parse((await request(OVERVIEW)).body);
  check('U4 clock sync: drei Nachrichten, der größte Wert gilt; über 20 s rot und deutliche Warnung', near(d.clock.offset_ms, 25200) && d.clock.level === 'bad'
    && errors(/^\[Uhr\] Warnung! Systemzeit weicht stark von Twitch-Serverzeit ab\. Timer können dadurch asynchron laufen\. Bitte Systemzeit synchronisieren!/) === 1, JSON.stringify(d.clock));
  rl.emit('line', 'clock sync');
  for (const ms of [9000, 9100, 9050]) await deliver(sockets[0], { metadata: stamp('session_keepalive', ms), payload: {} });
  await waitFor(() => logs.filter(l => l.startsWith('[Uhr] Neu gemessen')).length === 2);
  for (const ms of [30000, 30000, 30000]) await deliver(sockets[0], { metadata: stamp('session_keepalive', ms), payload: {} });   // ohne Messung: zählt nicht
  rl.emit('line', 'clock show');
  await waitFor(() => logs.some(l => /^\[Uhr\] Versatz zu Twitch: PC-Uhr geht 9,1 s nach \(\d+ ms, gemessen/.test(l)));
  check('U5 Keine Wiederholung der Hinweise je Serverlauf; Nachrichten ohne laufende Messung ändern nichts; clock show', errors(/Zeitversatz hoch/) === 1 && errors(/Warnung! Systemzeit/) === 1
    && near(JSON.parse((await request(OVERVIEW)).body).clock.offset_ms, 9100), logs.filter(l => l.startsWith('[Uhr]')).join(' | '));
}

async function ohneTokens() {
  let r = await request(OVERVIEW);
  const d = JSON.parse(r.body);
  check('C1 Ohne Login: Overview antwortet mit dem, was der Server weiß', r.status === 200 && d.authenticated === false && d.pid === process.pid && !('token_valid' in d) && 'effect_mode' in d, r.body);
  r = await request('/status');
  const s = JSON.parse(r.body);
  check('C2 Ohne Login: /status wie bisher', s.authenticated === false && !!s.message && s.pid === process.pid && !('effect_mode' in s), r.body);
  r = await widgetToken();
  check('C3 Ohne Login, Token-Ausgabe aus: 403 token_disabled statt 401 (ADR 0029)', isDisabled(r), r.body);
  await request(TOKEN_OUTPUT, { Origin: OWN[0], ...JSON_TYPE }, 'POST', '{"enabled":true}');
  r = await widgetToken();
  check('C4 Ohne Login, Token-Ausgabe an: 401 mit Hinweis wie bisher', r.status === 401 && /login/.test(JSON.parse(r.body).hint) && !('code' in JSON.parse(r.body)), r.body);
}

(async () => {
  await waitFor(() => logs.some(l => l.startsWith(' help  ')), 10000);   // letzte Ausgabe beim Start
  if (scenario === 'alle-herkuenfte') await alleHerkuenfte();
  else if (scenario === 'ohne-tokens') await ohneTokens();
  else if (scenario === 'server-beenden') await serverBeenden();
  else if (scenario === 'server-neustart') await serverNeustart();
  else if (scenario === 'live-log') await liveLog();
  else if (scenario === 'fehler-protokoll') await fehlerProtokoll();
  else if (scenario === 'fehler-defekt') await fehlerDefekt();
  else if (scenario === 'whitelist') await whitelist();
  else if (scenario === 'module') await module_();
  else if (scenario === 'effekte') await effekte();
  else if (scenario === 'effekte-alt') await effekteAlt();
  else if (scenario === 'statistik') await statistik();
  else if (scenario === 'privat') await privat();
  else if (scenario === 'zuschauer') await zuschauer();
  else if (scenario === 'subgoal') await subgoal();
  else if (scenario === 'wette') await wette();
  else if (scenario === 'abstimmung') await abstimmung();
  else if (scenario === 'ergebnis') await ergebnis();
  else if (scenario === 'glueckspilz') await glueckspilz();
  else if (scenario === 'http-log') await httpLog();
  else if (scenario === 'chat-bruecke') await chatBruecke();
  else if (scenario === 'abstimmung-start') await abstimmungStart();
  else if (scenario === 'unbehandelt') await unbehandelt();
  else if (scenario === 'uhr') await uhr();
  else if (scenario === 'token-ausgabe') await tokenAusgabe();
  else if (scenario === 'token-ausgabe-an') await tokenAusgabeAn();
  else if (scenario === 'token-ausgabe-defekt') await tokenAusgabeDefekt();
  else await ablauf();

  console.log = realLog;
  for (const x of results) realLog(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : '  -> ' + x.info}`);
  fs.rmSync(require('../core/config').STREAM_LOG_LOCAL_DIR, { recursive: true, force: true });   // Mitschnitt dieses Arbeitsordners
  process.chdir(os.tmpdir());
  fs.rmSync(workDir, { recursive: true, force: true });
  realExit(results.every(x => x.ok) ? 0 : 1);
})();
