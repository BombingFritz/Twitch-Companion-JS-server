// Golden Master (ADR 0027, zweiter Nachtrag 29.11.2026, Befund Z1 der Zwischenprüfung): spielt einen festen Ablauf ab und
// vergleicht, was der Server dabei tut, mit test/vertrag/golden-basis.json (Stand vom 09.12.2026, Issue #157; bis dahin 5e44516).
// Festgehalten werden die Inhalte, nicht nur die Form (das macht test/vertrag-test.js):
//   - jede ausgehende Anfrage (Twitch, Home Assistant) mit Methode, Pfad und Body, also auch alle Chat-Texte
//   - die Antworten der Leseendpunkte (Status und Felder mit Werten)
//   - die Laufzeitdateien nach dem Beenden über die Webkonsole (Felder mit Werten, Berichte als Text)
//   - jede Logzeile
// Zeitstempel, Dauern, Prozess-ID, Port und die eigene Version werden normalisiert. Verglichen wird als Menge
// (Reihenfolge egal), weil gleichzeitige Abläufe je Lauf leicht anders verschränkt sind. Schlüsselreihenfolge in JSON zählt nicht.
// Was ein Modul selbst anmeldet (modules/<name>/vertrag.json), nimmt er als Zugang hin: Hilfezeilen, Zeilen nach dem Welcome, Abos,
// Felder der Übersicht und von /status, Modul-Schalter, Chat-Funktionen, Startzeilen, angehängte Kategorie-Hinweise; das prüfen
// test/modulvertrag-test.js und die Modultests (Issue #157). Fehlende oder geänderte Zeilen und Werte meldet er weiter.
// Eine gewollte Änderung nimmt die Vergleichsdatei im selben PR neu auf. ERLAUBT nur für Ausnahmen; ein Muster, das nichts mehr
// trifft, ist ein Fehler.
// Attrappen: ws, axios, readline; Math.random fest auf 0 (Textvarianten). Eigenes Arbeitsverzeichnis.
// Aufruf: node test/golden-test.js <server.js>                     vergleichen
//         node test/golden-test.js <server.js> aufnehmen <datei>   aufnehmen (test/vertrag/golden-basis.json)
'use strict';
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const { EventEmitter } = require('events');
const { contractAdditions, keyChatSenders } = require('./modul-vertrag');

const serverPath = path.resolve(process.argv[2]);
const mode = process.argv[3] || 'vergleichen';
const outFile = process.argv[4] && path.resolve(process.argv[4]);
const BASELINE = path.join(__dirname, 'vertrag', 'golden-basis.json');
let ownVersion = '';
try { ownVersion = JSON.parse(fs.readFileSync(path.join(path.dirname(serverPath), 'package.json'), 'utf8')).version; } catch { /* egal */ }

// Abweichungen von der Vergleichsdatei, die bewusst nicht neu aufgenommen werden: Muster und Grund. Im Normalfall leer.
const ERLAUBT = [];

const PORT = 41000 + Math.floor(Math.random() * 400);
Math.random = () => 0;   // Textvarianten (z. B. Raid-Begrüßung) immer gleich wählen
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golden-'));
const HA_URL = 'http://ha-attrappe.invalid/hook';
fs.writeFileSync(path.join(workDir, '.env'), `CLIENT_ID=<CLIENT_ID>\nCLIENT_SECRET=GEHEIM-ATTRAPPE\nREDIRECT_URI=http://localhost:${PORT}/callback\nPORT=${PORT}\nSCOPES=chat:read\nHA_WEBHOOK_URL=${HA_URL}\n`);
fs.writeFileSync(path.join(workDir, 'tokens.json'), JSON.stringify({ access_token: 'TOKEN-ATTRAPPE', refresh_token: 'REFRESH-ATTRAPPE', broadcaster_id: '4711', broadcaster_name: 'testkanal',
  obtained_at: Date.now(), expires_in: 99999, expires_at: Date.now() + 99999000 }));
fs.writeFileSync(path.join(workDir, 'whitelist.json'), JSON.stringify({ 300: 'freundin' }));
process.chdir(workDir);

const sockets = [];
class FakeWS extends EventEmitter { constructor() { super(); this.readyState = 1; sockets.push(this); } close() {} terminate() {} }
FakeWS.OPEN = 1;
const outgoing = [];
const haTimes = [];   // Zeitpunkte der Home-Assistant-Aufrufe (Abstand der Effekte)
let streamRequests = 0;
const USERS = { 77: { id: '77', login: 'raider', display_name: 'Raider', broadcaster_type: 'affiliate' }, 300: { id: '300', login: 'freundin', display_name: 'Freundin' } };
const fakeAxios = {
  post: async (url, body, cfg) => {
    outgoing.push({ m: 'POST', url, body, params: cfg && cfg.params });
    if (url.startsWith(HA_URL)) haTimes.push(Date.now());
    return { data: { data: [{ is_sent: true }] } };
  },
  get: async (url, cfg) => {
    outgoing.push({ m: 'GET', url, params: cfg && cfg.params });
    if (url.includes('helix/streams')) streamRequests += 1;
    if (url.includes('helix/channels')) return { data: { data: [{ broadcaster_id: '77', game_name: 'UBOAT', title: 'Auf Tauchfahrt' }] } };
    if (url.includes('helix/users')) {
      const id = Object.keys(USERS).find(k => url.includes(`id=${k}`) || url.includes(`login=${USERS[k].login}`));
      return { data: { data: id ? [USERS[id]] : [] } };
    }
    if (url.includes('helix/videos')) return { data: { data: [{ created_at: new Date(Date.now() - 3 * 86400000).toISOString(), type: 'archive' }] } };
    return { data: { data: [] } };
  },
  patch: async (url, body) => { outgoing.push({ m: 'PATCH', url, body }); return { data: { data: [] } }; },
  delete: async url => { outgoing.push({ m: 'DELETE', url }); return { data: {} }; },
};
const orig = Module._load;
const rl = new EventEmitter();
Module._load = function (request, ...rest) {
  if (request === 'ws') return FakeWS;
  if (request === 'axios') return fakeAxios;
  if (request === 'readline') return { createInterface: () => rl };
  return orig.call(this, request, ...rest);
};
const realLog = console.log, logs = [];
const realExit = process.exit.bind(process);
console.log = console.info = console.warn = console.error = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
require(serverPath);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (cond, ms) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await sleep(25); return cond(); };
// auf Ruhe warten: keine neue Logzeile und keine neue Anfrage seit quietMs (höchstens maxMs)
const settle = async (quietMs, maxMs) => {
  const end = Date.now() + maxMs;
  let last = logs.length + outgoing.length, since = Date.now();
  while (Date.now() < end) {
    await sleep(50);
    const now = logs.length + outgoing.length;
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= quietMs) return;
  }
};
const request = (p, headers = {}, method = 'GET', body) => new Promise((res, rej) => {
  http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, r => {
    let d = ''; r.on('data', c => { d += c; }); r.on('end', () => res({ status: r.statusCode, body: d }));
  }).on('error', rej).end(body);
});
let msgId = 0;
const notify = (subType, event, id) => sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'notification', subscription_type: subType, message_id: id || `g${++msgId}` }, payload: { event } }));
const chat = (login, id, text, extra = {}) => notify('channel.chat.message', { broadcaster_user_id: '4711', chatter_user_id: id, chatter_user_login: login, chatter_user_name: login,
  message_id: `cm${++msgId}`, message: { text }, badges: [], ...extra });
const MOD = { badges: [{ set_id: 'broadcaster', id: '1' }] };

function normalize(text) {
  let t = String(text).split(workDir).join('<arbeitsordner>').split(String(PORT)).join('<port>');
  if (ownVersion) t = t.split(ownVersion).join('<version>');
  return t
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<zeit>')
    .replace(/\d{4}-\d{2}-\d{2}_\d{4}(-\d+)?/g, '<bericht>')
    .replace(/\b\d{1,2}\.\d{1,2}\.(\d{2,4})?,?\s*\d{1,2}:\d{2}(:\d{2})?/g, '<datum>')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?( Uhr)?/g, '<uhr>')
    .replace(/\b\d{13}\b/g, '<ms>')
    .replace(/\(\d+ ?ms\)/g, '(#ms)')
    .replace(/\b\d+ (s|Min\.|Minuten|Std\.)\b/g, '# $1')
    .replace(/(Prozess-ID:|PID) \d+/g, '$1 #')
    .replace(/Session: \S+/g, 'Session: <id>')
    .replace(/\b20\d\d-Q[1-4]\b|\b20\d\d\b/g, '<periode>')
    .replace(/\/\/ tip: .*$/, '// tip: <dotenv>');
}

// JSON flach als "pfad=wert"-Zeilen, Schlüssel sortiert
function flatten(value, prefix = '', out = []) {
  if (Array.isArray(value)) { if (!value.length) out.push(`${prefix}=[]`); value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out)); return out; }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    if (!keys.length) out.push(`${prefix}={}`);
    for (const k of keys) {
      // Zeitraum als Schlüssel (raids.json: bis 2026 je Quartal, ab 2027 je Jahr) hängt am Tag des Laufs; die Regel selbst prüft jahr-test.js
      const name = /^20\d\d(-Q[1-4])?$/.test(k) ? '<periode>' : k;
      flatten(value[k], prefix ? `${prefix}.${name}` : name, out);
    }
    return out;
  }
  // Werte, die je Lauf schwanken (Prozess-ID, gemessene Dauern, Restlaufzeit des Tokens)
  if (/(^|\.)(pid|seconds|duration_seconds|uptime\w*|expires_in\w*|age_\w+)$/.test(prefix)) { out.push(`${prefix}=<laufwert>`); return out; }
  out.push(`${prefix}=${normalize(JSON.stringify(value))}`);
  return out;
}

function urlPath(url) {
  if (url.startsWith(HA_URL)) return '<home-assistant>';
  try { const u = new URL(url); return u.pathname + u.search; } catch { return url; }
}

async function record() {
  await waitFor(() => logs.some(l => l.includes('Server läuft auf')) && sockets.length > 0, 10000);
  const before = streamRequests;
  sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'session_welcome', message_id: 'w' }, payload: { session: { id: 'sitzung', keepalive_timeout_seconds: 3600 } } }));
  await waitFor(() => streamRequests > before, 20000);
  await settle(300, 5000);

  // Stream beginnt, Kategorie wechselt
  notify('stream.online', { id: 's1', broadcaster_user_id: '4711', type: 'live', started_at: new Date(Date.now() - 60000).toISOString() });
  notify('channel.update', { broadcaster_user_id: '4711', category_name: 'UBOAT', title: 'Test' });
  await settle(300, 5000);

  // Chat: Zuschauer, Befehle des Servers
  chat('zuschauer', '501', 'Moin zusammen');
  chat('freundin', '300', 'Hallo!');                      // Whitelist: Begrüßung mit Shoutout
  chat('zuschauer', '501', '!privat');
  chat('zuschauer', '501', '!privat');                     // in der Abklingzeit
  chat('zuschauer', '501', '!BdU Feindkontakt?');           // ohne Enigma-Widget
  chat('zuschauer', '501', '!soldbuch');                    // ohne Spielstand
  await settle(500, 8000);

  // Effekte und Ereignisse
  notify('channel.follow', { user_id: '601', user_login: 'folger', user_name: 'Folger', broadcaster_user_id: '4711' });
  notify('channel.follow', { user_id: '601', user_login: 'folger', user_name: 'Folger', broadcaster_user_id: '4711' });   // doppelt
  notify('channel.chat.notification', { notice_type: 'sub', chatter_user_id: '602', chatter_user_login: 'abonnent', chatter_user_name: 'Abonnent', broadcaster_user_id: '4711', sub: { sub_tier: '1000', is_gift: false, duration_months: 1 } });
  notify('channel.chat.notification', { notice_type: 'community_sub_gift', chatter_user_id: '603', chatter_user_login: 'schenker', chatter_user_name: 'Schenker', broadcaster_user_id: '4711', community_sub_gift: { id: 'cg1', total: 3, sub_tier: '1000' } });
  notify('channel.subscribe', { user_id: '602', user_login: 'abonnent', user_name: 'Abonnent', broadcaster_user_id: '4711', tier: '1000', is_gift: false });
  notify('channel.shoutout.create', { broadcaster_user_id: '4711', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'freund', viewer_count: 3 });
  notify('channel.raid', { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'Raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 5 }, 'r1');
  notify('channel.raid', { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'Raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 5 }, 'r1');   // doppelt zugestellt

  // Wette und Abstimmung mit Ergebniszeile
  const pBase = { id: 'w1', broadcaster_user_id: '4711', title: 'Taucht er rechtzeitig?', started_at: '2026-11-14T20:00:00Z' };
  const outs = won => [
    { id: 'x', title: 'Ja', color: 'blue', users: 3, channel_points: 3000, top_predictors: [{ user_id: '11', user_login: 'kalle', user_name: 'Kalle', channel_points_used: 2000, channel_points_won: won }] },
    { id: 'y', title: 'Nein', color: 'pink', users: 1, channel_points: 1000, top_predictors: null },
  ];
  notify('channel.prediction.begin', { ...pBase, outcomes: [{ id: 'x', title: 'Ja', color: 'blue' }, { id: 'y', title: 'Nein', color: 'pink' }], locks_at: '2026-11-14T20:02:00Z' });
  notify('channel.prediction.lock', { ...pBase, outcomes: outs(null), locked_at: '2026-11-14T20:02:00Z' });
  notify('channel.prediction.end', { ...pBase, outcomes: outs(2666), status: 'resolved', winning_outcome_id: 'x', ended_at: '2026-11-14T20:30:00Z' });
  const vBase = { id: 'v1', broadcaster_user_id: '4711', title: 'Längster Spargel?', started_at: '2026-11-14T20:00:00Z',
    bits_voting: { is_enabled: false, amount_per_vote: 0 }, channel_points_voting: { is_enabled: false, amount_per_vote: 0 } };
  const choices = (a, b) => [{ id: 'x', title: 'Weiß', votes: a, channel_points_votes: 0, bits_votes: 0 }, { id: 'y', title: 'Grün', votes: b, channel_points_votes: 0, bits_votes: 0 }];
  notify('channel.poll.begin', { ...vBase, choices: [{ id: 'x', title: 'Weiß' }, { id: 'y', title: 'Grün' }], ends_at: '2026-11-14T20:01:00Z' });
  notify('channel.poll.progress', { ...vBase, choices: choices(4, 3), ends_at: '2026-11-14T20:01:00Z' });
  notify('channel.poll.end', { ...vBase, choices: choices(5, 3), status: 'completed', ended_at: '2026-11-14T20:01:00Z' });

  // Bedienung: Intro-Topics, Konsole, Webkonsole
  const posts = [];   // Antworten der POST-Aufrufe, im Vergleich wie die Leseendpunkte
  const post = async (label, p, body, headers = {}) => { const r = await request(p, { 'Content-Type': 'application/json', ...headers }, 'POST', body); posts.push([label, r]); };
  await post('POST /api/topics/next #1', '/api/topics/next', '{}');
  await post('POST /api/topics/next #2', '/api/topics/next', '{}');
  for (const line of ['subgoal show', 'events show', 'effects show', 'bdu show', 'uboat show', 'bot show', 'bot sender', 'results show', 'whitelist list', 'topics show', 'kartei show', 'http debug on', 'http debug off', 'gibtsnicht']) {
    rl.emit('line', line);
  }
  const admin = { Origin: `http://localhost:${PORT}` };
  await post('POST /api/admin/modules aus', '/api/admin/modules', JSON.stringify({ module: 'bdu', enabled: false }), admin);
  await post('POST /api/admin/modules an', '/api/admin/modules', JSON.stringify({ module: 'bdu', enabled: true }), admin);
  await post('POST /api/admin/modules falsch', '/api/admin/modules', JSON.stringify({ key: 'bdu', enabled: true }), admin);

  // auf die Effekt-Warteschlange (Abstand EFFECT_MIN_GAP_MS) und die Raid-Begrüßung warten
  await waitFor(() => outgoing.filter(o => o.url.startsWith(HA_URL)).length >= 4, 40000);
  await settle(1500, 20000);
  // Rangliste nach dem Raid, damit ihr Text mit Eintrag geprüft wird
  chat('testkanal', '4711', '!raidstats', MOD);
  await settle(500, 5000);
  // Effekt-Modus erst jetzt umschalten: vorher würde er wartende Effekte je nach Zeitablauf verwerfen
  await post('POST /api/admin/effects/mode off', '/api/admin/effects/mode', JSON.stringify({ mode: 'off' }), admin);
  await post('POST /api/admin/effects/mode auto', '/api/admin/effects/mode', JSON.stringify({ mode: 'auto' }), admin);

  // Leseendpunkte am Ende
  const answers = {};
  for (const [label, r] of posts) {
    let lines;
    try { lines = flatten(JSON.parse(r.body)); } catch { lines = [normalize(r.body).slice(0, 300)]; }
    answers[label] = [`status=${r.status}`, ...lines];
  }
  // alle GET-Routen ohne Parameter und ohne Ereignisstrom (Stand 5e44516; neue Leseendpunkte brauchen Parameter)
  for (const p of ['/status', '/token', '/api/chat/active', '/api/twitch/stream', '/api/twitch/channel', '/api/privacy/optouts', '/api/twitch/prediction/current',
    '/api/twitch/poll/current', '/api/twitch/subcounter', '/api/homeassistant/events', '/api/effects/mode', '/api/topics', '/api/deck', '/api/uboat/crew',
    '/api/admin/overview', '/api/admin/log/errors', '/api/admin/stats', '/api/admin/reports', '/api/admin/whitelist', '/api/admin/topics']) {
    const r = await request(p);
    let lines;
    try { lines = flatten(JSON.parse(r.body)); } catch { lines = [normalize(r.body).slice(0, 300)]; }
    answers[`GET ${p}`] = [`status=${r.status}`, ...lines];
  }

  // Stream endet (der Bericht entsteht erst nach der Frist für Unterbrechungen, hier also nicht)
  notify('stream.offline', { broadcaster_user_id: '4711' });
  await settle(800, 8000);

  // Server beenden wie über die Webkonsole, erst danach die Dateien lesen: Manche Dateien schreibt der Server gebündelt und
  // spätestens beim Beenden (events.json, Issue #179). process.exit ist dabei nur eine Attrappe.
  const exits = [];
  let stop;
  process.exit = code => { exits.push(code); };
  try {
    stop = await request('/api/admin/server/shutdown', { ...admin, 'Content-Type': 'application/json' }, 'POST', '{}');
    await waitFor(() => exits.length > 0, 5000);
  } finally { process.exit = realExit; }
  if (stop.status !== 200 || JSON.stringify(exits) !== '[0]') throw new Error(`Beenden: ${stop.status} ${stop.body} ${JSON.stringify(exits)}`);

  const files = {};
  const readTree = (dir, base = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = base ? `${base}/${e.name}` : e.name;
      if (e.isDirectory()) { readTree(path.join(dir, e.name), rel); continue; }
      if (rel === '.env' || rel.endsWith('.tmp')) continue;
      const text = fs.readFileSync(path.join(dir, e.name), 'utf8');
      const key = normalize(rel);
      try { files[key] = flatten(JSON.parse(text)); } catch { files[key] = text.split(/\r?\n/).map(normalize); }
    }
  };
  readTree(workDir);

  return {
    outgoing: outgoing.map(o => normalize(`${o.m} ${urlPath(o.url)} ${o.params ? JSON.stringify(o.params) : ''} ${o.body !== undefined ? JSON.stringify(o.body) : ''}`.trim())).sort(),
    http: answers,
    files,
    // ohne [HTTP]-Zeilen: Gleiche Zeilen direkt hintereinander fasst das Protokoll zusammen, ob sie direkt folgen, hängt vom Zeitablauf ab.
    // Die Antworten selbst stehen unter http.
    logs: logs.filter(l => !l.startsWith('[HTTP]')).map(normalize).sort(),
    // kleinster Abstand zwischen zwei Home-Assistant-Effekten
    // grob, damit Rechenlast nichts ändert: hält die Warteschlange den Abstand von gut 4 s ein (EFFECT_MIN_GAP_MS)?
    timing: { haMinGap: haTimes.length > 1 ? (Math.min(...haTimes.slice(1).map((x, i) => x - haTimes[i])) >= 3500 ? 'mindestens 3,5 s' : 'unter 3,5 s') : null },
  };
}

// Reine Tagesdaten („26.11.<periode>“) hängen am Tag des Laufs, weil die Attrappen relativ zu jetzt rechnen
// (z. B. Video vor 3 Tagen); beim Vergleich auf beiden Seiten ersetzen, die Aufnahme bleibt unverändert.
const withoutDay = x => String(x).replace(/\b\d{1,2}\.\d{1,2}\.<periode>/g, '<tag>')
  // Zähler der Twitch-Anfragen in der Übersicht: Jede Anfrage selbst steht unter outgoing; der Zähler änderte sich mit jedem neuen Abo
  .replace(/(twitch_api\.(?:startup_used|last_minute|waited|queued))=\d+/g, '$1=#');

// Unterschiede als Multimengen je Abschnitt
function multisetDiff(name, a = [], b = [], out) {
  const count = list => list.map(withoutDay).reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  const ca = count(a), cb = count(b);
  for (const [x, n] of ca) for (let i = 0; i < n - (cb.get(x) || 0); i++) out.push(`${name}: fehlt ${x}`);
  for (const [x, n] of cb) for (let i = 0; i < n - (ca.get(x) || 0); i++) out.push(`${name}: neu ${x}`);
}
// Neu hinzugekommen und von einem Modul angemeldet (modules/<name>/vertrag.json): Hilfezeilen, Zeilen nach dem Welcome, Felder der
// Übersicht und von /status, Abos, Modul-Schalter, Chat-Funktionen, Startzeilen. Solche Zugänge meldet der Golden Master nicht, damit
// ein neues Modul keine zentrale Datei ändert (Issue #157, Schritt 1c; Schalter bis Startzeilen seit der Nachmessung 11.12.2026).
// Kategorie-Hinweise: siehe contractAdditions().pairCategoryNotes.
function moduleAddition(contracts) {
  const mods = contracts.mods;
  const digits = l => String(l).replace(/\d+/g, '#');
  const lines = new Set(mods.flatMap(m => [...m.help, ...m.welcomeLog]).map(digits));
  const subs = new Set(mods.flatMap(m => m.subscriptions.map(x => `${x.type}@${x.version}`)));
  return d => {
    let m = /^logs: neu (.*)$/.exec(d);
    if (m) return lines.has(digits(m[1])) || contracts.isStartLine(m[1]) || contracts.isChatFeatureLine(m[1]);
    m = /^outgoing: neu POST \/helix\/eventsub\/subscriptions +(\{.*\})$/.exec(d);   // neues Abo eines Moduls
    if (m) { try { const b = JSON.parse(m[1]); return subs.has(`${b.type}@${b.version}`); } catch { return false; } }
    m = /^files: neu modules\.json ([\w-]+)=/.exec(d);   // gespeicherter Stand eines Modul-Schalters
    if (m) return contracts.isSwitchKey(m[1]);
    if (!d.startsWith('http: neu ')) return false;
    if (contracts.isSwitchOrSender(d)) return true;
    m = /^http: neu GET (?:\/api\/admin\/overview|\/status) (.*)$/.exec(d);
    return Boolean(m) && contracts.isField(m[1].split(/[.=[]/)[0]);
  };
}

function differences(base, now) {
  const out = [];
  multisetDiff('outgoing', base.outgoing, now.outgoing, out);
  multisetDiff('logs', base.logs, now.logs, out);
  if (JSON.stringify(base.timing) !== JSON.stringify(now.timing)) out.push(`timing: ${JSON.stringify(base.timing)} -> ${JSON.stringify(now.timing)}`);
  for (const k of new Set([...Object.keys(base.http), ...Object.keys(now.http)])) {
    multisetDiff('http', keyChatSenders(base.http[k] || []).map(l => `${k} ${l}`), keyChatSenders(now.http[k] || []).map(l => `${k} ${l}`), out);
  }
  for (const k of new Set([...Object.keys(base.files), ...Object.keys(now.files)])) {
    multisetDiff('files', (base.files[k] || []).map(l => `${k} ${l}`), (now.files[k] || []).map(l => `${k} ${l}`), out);
  }
  return out;
}

(async () => {
  let snap;
  try { snap = await record(); } catch (err) { realLog(`FAIL Aufnahme: ${err.stack || err.message}`); process.exit(1); }
  console.log = realLog;
  const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
  const chatPosts = snap.outgoing.filter(o => o.includes('/chat/messages')).length;
  const haPosts = snap.outgoing.filter(o => o.includes('<home-assistant>')).length;
  check('G1 Ablauf vollständig: Chat-Nachrichten, Home-Assistant-Effekte, Leseendpunkte, Laufzeitdateien', chatPosts >= 4 && haPosts >= 4
    && Object.keys(snap.http).length >= 10 && Object.keys(snap.files).length >= 5, JSON.stringify({ chatPosts, haPosts, files: Object.keys(snap.files) }));
  if (mode === 'aufnehmen') {
    fs.writeFileSync(outFile, JSON.stringify(snap, null, 2));
    realLog(`Aufnahme geschrieben: ${outFile}`);
  } else {
    const base = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
    const contracts = contractAdditions(path.dirname(serverPath));
    const diffs = contracts.pairCategoryNotes(differences(base, snap), 'logs');
    const isModuleAddition = moduleAddition(contracts);
    const unexpected = diffs.filter(d => !ERLAUBT.some(e => e.muster.test(d)) && !isModuleAddition(d));
    const stale = ERLAUBT.filter(e => !diffs.some(d => e.muster.test(d))).map(e => String(e.muster));
    check('G2 Keine unerwartete Abweichung gegenüber test/vertrag/golden-basis.json (ausgehende Anfragen, Chat-Texte, Leseendpunkte, Laufzeitdateien, Logzeilen)', unexpected.length === 0, unexpected.slice(0, 12).join(' | '));
    check('G3 Jede erlaubte Abweichung tritt auch auf (Liste ERLAUBT ist aktuell)', stale.length === 0, stale.join(' | '));
  }
  for (const r of results) realLog(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.ok ? '' : `  -> ${r.info}`}`);
  process.chdir(os.tmpdir());
  try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* egal */ }
  process.exit(results.every(r => r.ok) ? 0 : 1);
})();
