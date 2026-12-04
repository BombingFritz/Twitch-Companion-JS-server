// Abschlussreview ADR 0027: eigener Vertragsvergleich (Golden Master) zwischen zwei Ständen des Servers.
// Unabhängig von test/vertrag-test.js und test/golden-test.js geschrieben; nutzt deren Technik (Attrappen über Module._load),
// prüft aber zusätzlich: Zugriffsschutz je Route (fremde Herkunft, Admin ohne Herkunft), alle Konsolenbefehle der Hilfe,
// Chat-Befehle als Mod, Zuschauer und aus fremdem Kanal, Abklingzeiten, Wiederverbindung und Keepalive von EventSub,
// Twitch 401/429, zusätzliche Twitch-Anfragen durch Widget-Abfragen, Schreibvorgänge je Datei, Start ohne Tokens,
// ohne Home Assistant, mit beschädigten Laufzeitdateien, bei belegtem Port, Beenden und Neustart, Fehler in Empfängern.
// Kein Netzwerk: ws, axios und readline sind Attrappen; jeder Lauf hat ein eigenes temporäres Arbeitsverzeichnis.
//
// Aufruf:  node abschlussreview-vergleich.js <vorher/server.js> <nachher/server.js> [ausgabeordner]
//          (intern: node abschlussreview-vergleich.js lauf <server.js> <szenario>)
'use strict';
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), net = require('net');
const { EventEmitter } = require('events');
const { spawnSync } = require('child_process');

const SCENARIOS = ['voll', 'ohne-tokens', 'ohne-ha', 'defekte-dateien', 'module-aus', 'port-belegt', 'beenden', 'neustart', 'wiederverbindung', 'twitch-fehler', 'ressourcen'];

if (process.argv[2] === 'lauf') runScenario(path.resolve(process.argv[3]), process.argv[4]);
else compare(path.resolve(process.argv[2]), path.resolve(process.argv[3]), path.resolve(process.argv[4] || '.'));

// ───────────────────────── Vergleich (Elternprozess) ─────────────────────────
function compare(before, after, outDir) {
  const result = { vorher: {}, nachher: {} };
  for (const s of SCENARIOS) {
    for (const [label, server] of [['vorher', before], ['nachher', after]]) {
      const res = spawnSync(process.execPath, [__filename, 'lauf', server, s], { encoding: 'utf8', timeout: 180000, env: { ...process.env, TZ: 'Europe/Berlin' } });
      const lines = (res.stdout || '').split('\n');
      const line = lines.find(l => l.startsWith('ERGEBNIS '));
      const partial = lines.find(l => l.startsWith('ZWISCHEN '));
      if (line) result[label][s] = JSON.parse(line.slice(9));
      else if (partial) result[label][s] = { ...JSON.parse(partial.slice(9)), unbehandelt: { prozessEndetMitExit: res.status, stderr: (res.stderr || '').trim().split('\n').filter(l => /Error|Attrappe/.test(l)).slice(0, 2) } };
      else result[label][s] = { abbruch: `Exit ${res.status}`, stderr: (res.stderr || '').slice(-2000), stdout: (res.stdout || '').slice(-2000) };
      if (s !== 'ressourcen' && s !== 'port-belegt' && s !== 'beenden' && s !== 'neustart') result[label][s].exit = res.status;
      else result[label][s].prozessExit = res.status;
    }
  }
  fs.writeFileSync(path.join(outDir, 'vergleich-vorher.json'), JSON.stringify(result.vorher, null, 2));
  fs.writeFileSync(path.join(outDir, 'vergleich-nachher.json'), JSON.stringify(result.nachher, null, 2));
  const diffs = [];
  for (const s of SCENARIOS) {
    if (s === 'ressourcen') continue;   // Messwerte, kein Vertrag
    diffObj(`${s}`, result.vorher[s], result.nachher[s], diffs);
  }
  console.log(`Szenarien: ${SCENARIOS.join(', ')}`);
  console.log(`Unterschiede: ${diffs.length}`);
  for (const d of diffs) console.log(' - ' + d);
  console.log('\nRessourcen (Messwerte, nicht verglichen):');
  console.log(' vorher ', JSON.stringify(result.vorher.ressourcen));
  console.log(' nachher', JSON.stringify(result.nachher.ressourcen));
}

// Listen als Multimenge, Objekte je Schlüssel, Reihenfolge nur bei Listen mit Schlüssel "reihenfolge"
function diffObj(prefix, a, b, out) {
  if (Array.isArray(a) && Array.isArray(b)) {
    const count = l => l.map(x => JSON.stringify(x)).reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    const ca = count(a), cb = count(b);
    for (const [x, n] of ca) for (let i = 0; i < n - (cb.get(x) || 0); i++) out.push(`${prefix}: fehlt ${x}`);
    for (const [x, n] of cb) for (let i = 0; i < n - (ca.get(x) || 0); i++) out.push(`${prefix}: neu ${x}`);
    if (prefix.endsWith('reihenfolge') && out.filter(d => d.startsWith(prefix)).length === 0 && JSON.stringify(a) !== JSON.stringify(b)) out.push(`${prefix}: andere Reihenfolge`);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in b)) out.push(`${prefix}.${k}: fehlt (vorher ${JSON.stringify(a[k]).slice(0, 200)})`);
      else if (!(k in a)) out.push(`${prefix}.${k}: neu (${JSON.stringify(b[k]).slice(0, 200)})`);
      else diffObj(`${prefix}.${k}`, a[k], b[k], out);
    }
    return;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${prefix}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
}

// ───────────────────────── Ein Lauf (Kindprozess) ─────────────────────────
function runScenario(serverPath, scenario) {
  const PORT = 42000 + Math.floor(Math.random() * 2000);
  Math.random = () => 0;
  let ownVersion = '';
  try { ownVersion = JSON.parse(fs.readFileSync(path.join(path.dirname(serverPath), 'package.json'), 'utf8')).version; } catch { /* egal */ }
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abschluss-'));
  const HA_URL = 'http://ha-attrappe.invalid/hook';
  const withHa = scenario !== 'ohne-ha';
  const withTokens = scenario !== 'ohne-tokens';
  fs.writeFileSync(path.join(workDir, '.env'), `CLIENT_ID=<CLIENT_ID>\nCLIENT_SECRET=GEHEIM-ATTRAPPE\nREDIRECT_URI=http://localhost:${PORT}/callback\nPORT=${PORT}\nSCOPES=chat:read\n${withHa ? `HA_WEBHOOK_URL=${HA_URL}\n` : ''}`);
  const expiresIn = scenario === 'twitch-fehler' ? 99999 : 99999;
  if (withTokens) fs.writeFileSync(path.join(workDir, 'tokens.json'), JSON.stringify({ access_token: 'TOKEN-ATTRAPPE', refresh_token: 'REFRESH-ATTRAPPE', broadcaster_id: '4711', broadcaster_name: 'testkanal', obtained_at: Date.now(), expires_in: expiresIn, expires_at: Date.now() + expiresIn * 1000 }));
  fs.writeFileSync(path.join(workDir, 'whitelist.json'), JSON.stringify({ 300: 'freundin' }));
  if (scenario === 'voll') fs.writeFileSync(path.join(workDir, 'bot.json'), JSON.stringify({ bot_id: '999', bot_login: 'derbdu', bot_name: 'DerBdu' }));
  if (scenario === 'defekte-dateien') {
    // beschädigte bzw. halb geschriebene Laufzeitdateien
    for (const f of ['modules.json', 'privacy_optouts.json', 'raids.json', 'events.json', 'effect_mode.json', 'stream_stats.json', 'chat_senders.json',
      'topics.json', 'subgoal.json', 'error_log.json', 'chat_results.json', 'whitelist_checks.json', 'uboat_crew_map.json', 'uboat_history.json']) {
      fs.writeFileSync(path.join(workDir, f), '{"halb": [1, 2');
    }
    fs.writeFileSync(path.join(workDir, 'whitelist.json'), '{"300": "freu');
    fs.writeFileSync(path.join(workDir, 'bot.json'), 'kaputt');
  }
  if (scenario === 'module-aus') fs.writeFileSync(path.join(workDir, 'modules.json'), JSON.stringify({ bdu: false, uboat: false, topics: false, kartei: false }));
  process.chdir(workDir);

  // Zähler: Schreibvorgänge je Datei (alle Wege über fs)
  const writes = {};
  const countWrite = f => { const k = path.basename(String(f)).replace(/\d{4}-\d{2}-\d{2}_\d{4}(-\d+)?/, '<bericht>'); writes[k] = (writes[k] || 0) + 1; };
  for (const fn of ['writeFileSync', 'appendFileSync', 'renameSync']) {
    const orig = fs[fn];
    fs[fn] = function (f, ...rest) { countWrite(fn === 'renameSync' ? rest[0] : f); return orig.call(this, f, ...rest); };
  }

  const sockets = [];
  class FakeWS extends EventEmitter {
    constructor(url) { super(); this.url = url; this.readyState = 1; this.closed = false; this.terminated = false; sockets.push(this); }
    close() { this.closed = true; this.readyState = 3; setImmediate(() => this.emit('close')); }
    terminate() { this.terminated = true; this.readyState = 3; setImmediate(() => this.emit('close')); }
  }
  FakeWS.OPEN = 1;
  const outgoing = [];
  const failNext = [];   // { match, status, headers }
  const USERS = { 77: { id: '77', login: 'raider', display_name: 'Raider', broadcaster_type: 'affiliate' }, 300: { id: '300', login: 'freundin', display_name: 'Freundin' } };
  const maybeFail = (url) => {
    const i = failNext.findIndex(f => url.includes(f.match));
    if (i < 0) return;
    const f = failNext.splice(i, 1)[0];
    const err = new Error(`Request failed with status code ${f.status}`);
    err.response = { status: f.status, data: { status: f.status, message: 'Attrappe' }, headers: f.headers || {} };
    throw err;
  };
  const fakeAxios = {
    post: async (url, body, cfg) => {
      outgoing.push({ m: 'POST', url, body: body instanceof URLSearchParams ? Object.fromEntries([...body.keys()].map(k => [k, '<wert>'])) : body });
      maybeFail(url);
      if (url.includes('oauth2/token')) return { data: { access_token: 'NEU-ATTRAPPE', refresh_token: 'REFRESH-ATTRAPPE', expires_in: 14000, scope: ['chat:read'] } };
      return { data: { data: [{ is_sent: true, id: 'x' }] }, headers: {} };
    },
    get: async (url, cfg) => {
      outgoing.push({ m: 'GET', url, params: cfg && cfg.params });
      maybeFail(url);
      if (url.includes('helix/channels')) return { data: { data: [{ broadcaster_id: '77', game_name: 'UBOAT', title: 'Auf Tauchfahrt' }] }, headers: {} };
      if (url.includes('helix/users')) {
        const id = Object.keys(USERS).find(k => url.includes(`id=${k}`) || url.includes(`login=${USERS[k].login}`) || JSON.stringify((cfg && cfg.params) || {}).includes(k));
        return { data: { data: id ? [USERS[id]] : [] }, headers: {} };
      }
      if (url.includes('helix/videos')) return { data: { data: [{ created_at: new Date(Date.now() - 3 * 86400000).toISOString(), type: 'archive' }] }, headers: {} };
      return { data: { data: [] }, headers: {} };
    },
    patch: async (url, body) => { outgoing.push({ m: 'PATCH', url, body }); maybeFail(url); return { data: { data: [] }, headers: {} }; },
    delete: async url => { outgoing.push({ m: 'DELETE', url }); maybeFail(url); return { data: {}, headers: {} }; },
  };
  const apps = [];
  const rl = new EventEmitter();
  const orig = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'ws') return FakeWS;
    if (request === 'axios') return fakeAxios;
    if (request === 'readline') return { createInterface: () => rl };
    if (request === 'express') {
      const real = orig.call(this, request, ...rest);
      const wrapped = function (...a) { const app = real(...a); apps.push(app); return app; };
      return Object.assign(wrapped, real);
    }
    return orig.call(this, request, ...rest);
  };
  const realLog = console.log;
  const logs = [];
  console.log = console.info = console.warn = console.error = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  let exitCode = null;
  const realExit = process.exit;
  const finish = out => { realLog('ERGEBNIS ' + JSON.stringify(out)); try { process.chdir(os.tmpdir()); fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* egal */ } realExit(0); };

  function normalize(text) {
    let t = String(text).split(workDir).join('<arbeitsordner>').split(String(PORT)).join('<port>');
    if (ownVersion) t = t.split(ownVersion).join('<version>');
    return t
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<zeit>')
      .replace(/\d{4}-\d{2}-\d{2}_\d{4}(-\d+)?/g, '<bericht>')
      .replace(/\b\d{1,2}\.\d{1,2}\.(\d{2,4})?,?\s*\d{1,2}:\d{2}(:\d{2})?/g, '<datum>')
      .replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, '<tag>')
      .replace(/\b\d{1,2}:\d{2}(:\d{2})?( Uhr)?/g, '<uhr>')
      .replace(/\b\d{13}\b/g, '<ms>')
      .replace(/\(\d+ ?ms\)/g, '(#ms)')
      .replace(/\b\d+ (s|Min\.|Minuten|Std\.)\b/g, '# $1')
      .replace(/(Prozess-ID:|PID|\/PID) \d+/g, '$1 #')
      .replace(/Session: \S+/g, 'Session: <id>')
      .replace(/\b20\d\d-Q[1-4]\b|\b20\d\d\b/g, '<periode>')
      .replace(/\/\/ tip: .*$/, '// tip: <dotenv>');
  }
  const shape = v => Array.isArray(v) ? (v.length ? [shape(v[0])] : []) : (v && typeof v === 'object') ? Object.fromEntries(Object.keys(v).sort().map(k => [k, shape(v[k])])) : (v === null ? 'null' : typeof v);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitFor = async (cond, ms) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await sleep(20); return cond(); };
  const settle = async (quietMs, maxMs) => {
    const end = Date.now() + maxMs; let last = logs.length + outgoing.length, since = Date.now();
    while (Date.now() < end) { await sleep(40); const n = logs.length + outgoing.length; if (n !== last) { last = n; since = Date.now(); } else if (Date.now() - since >= quietMs) return; }
  };
  const request = (p, headers = {}, method = 'GET', body, abortAfterHeaders = false) => new Promise((res) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, r => {
      if (abortAfterHeaders || String(r.headers['content-type'] || '').includes('text/event-stream')) { const out = { status: r.statusCode, body: '<ereignisstrom>', type: r.headers['content-type'] }; req.destroy(); return res(out); }
      let d = ''; r.on('data', c => { d += c; }); r.on('end', () => res({ status: r.statusCode, body: d }));
    });
    req.on('error', e => res({ status: 'fehler', body: e.code || e.message }));
    req.end(body);
  });
  const bodyShape = body => { try { return shape(JSON.parse(body)); } catch { return normalize(String(body)).slice(0, 120); } };
  let msgId = 0;
  const sock = () => sockets[sockets.length - 1];
  const send = (ws, obj) => ws.emit('message', JSON.stringify(obj));
  const notify = (subType, event, id, ws = sock()) => send(ws, { metadata: { message_type: 'notification', subscription_type: subType, message_id: id || `n${++msgId}` }, payload: { event } });
  const welcome = (ws = sock(), keepalive = 3600, id = 'sitzung') => send(ws, { metadata: { message_type: 'session_welcome', message_id: `w${++msgId}` }, payload: { session: { id, keepalive_timeout_seconds: keepalive } } });
  const chat = (login, id, text, extra = {}) => notify('channel.chat.message', { broadcaster_user_id: '4711', chatter_user_id: id, chatter_user_login: login, chatter_user_name: login, message_id: `cm${++msgId}`, message: { text }, badges: [], ...extra });
  const MOD = { badges: [{ set_id: 'moderator', id: '1' }] };
  const outgoingList = () => outgoing.map(o => normalize(`${o.m} ${o.url.startsWith(HA_URL) ? '<home-assistant>' : o.url.replace(/^https?:\/\/[^/]+/, '')}${o.params ? ' ' + JSON.stringify(o.params) : ''}${o.body !== undefined ? ' ' + JSON.stringify(o.body) : ''}`));
  const logsSince = i => logs.slice(i).filter(l => !l.startsWith('[HTTP]')).map(normalize);
  const routesOf = app => ((app.router && app.router.stack) || (app._router && app._router.stack) || []).filter(l => l.route)
    .map(l => `${Object.keys(l.route.methods).filter(m => l.route.methods[m]).map(m => m.toUpperCase()).sort().join(',')} ${l.route.path}`);

  // Port vorher belegen
  let blocker = null;
  const start = () => {
    process.exit = code => { exitCode = code; if (scenario === 'port-belegt' || scenario === 'beenden' || scenario === 'neustart') finish({ exitCode: code, logs: logs.filter(l => !l.startsWith('[HTTP]')).map(normalize).filter(l => /FEHLER|beendet|Neustart|neu gestartet|Beenden|Server/.test(l)) }); };
    try { require(serverPath); } catch (err) { finish({ ladefehler: normalize(err.message) }); }
  };
  if (scenario === 'port-belegt') { blocker = net.createServer().listen(PORT, '127.0.0.1', start); return; }
  start();

  (async () => {
    const out = {};
    await waitFor(() => logs.some(l => l.includes('Server läuft auf')), 10000);
    await settle(200, 3000);
    out.startlog = logs.filter(l => !l.startsWith('[HTTP]')).map(normalize);
    out.wsVerbindungen = sockets.length;

    if (scenario === 'ressourcen') {
      if (sockets.length) { welcome(); await settle(400, 15000); }
      if (global.gc) global.gc();
      const { monitorEventLoopDelay } = require('perf_hooks');
      const h = monitorEventLoopDelay({ resolution: 10 }); h.enable();
      const cpu0 = process.cpuUsage(); const t0 = Date.now();
      await sleep(5000);
      h.disable();
      const cpu = process.cpuUsage(cpu0); const dt = Date.now() - t0;
      const mu = process.memoryUsage();
      return finish({ rssMB: Math.round(mu.rss / 1048576 * 10) / 10, heapUsedMB: Math.round(mu.heapUsed / 1048576 * 10) / 10,
        cpuProzentLeerlauf: Math.round((cpu.user + cpu.system) / 1000 / dt * 1000) / 10, eventLoopP50ms: Math.round(h.percentile(50) / 1e5) / 10, eventLoopP99ms: Math.round(h.percentile(99) / 1e5) / 10,
        eventLoopMaxMs: Math.round(h.max / 1e5) / 10, schreibvorgaengeBeimStart: writes, anfragenBeimStart: outgoing.length });
    }

    if (scenario === 'beenden' || scenario === 'neustart') {
      const r = await request(`/api/admin/server/${scenario === 'beenden' ? 'shutdown' : 'restart'}`, { 'Content-Type': 'application/json', Origin: `http://localhost:${PORT}` }, 'POST', '{}');
      out.antwort = { status: r.status, body: bodyShape(r.body) };
      await waitFor(() => exitCode !== null, 5000);
      if (exitCode === null) return finish({ ...out, exitCode: 'kein Ende nach 5 s' });
      return;   // finish über process.exit
    }

    if (scenario === 'wiederverbindung') {
      if (!sockets.length) return finish({ ...out, fehler: 'keine Verbindung' });
      const first = sock();
      welcome(first, 3600, 'erste');
      await settle(300, 15000);
      const subsAfterFirst = outgoing.filter(o => o.url.includes('eventsub/subscriptions')).length;
      let i = logs.length;
      // 1. von Twitch angeforderter Reconnect: neue Verbindung, alte bleibt bis zum Welcome offen, keine neuen Abos
      send(first, { metadata: { message_type: 'session_reconnect', message_id: `r${++msgId}` }, payload: { session: { id: 'erste', reconnect_url: 'wss://reconnect.attrappe/ws' } } });
      await settle(200, 2000);
      const second = sock();
      out.reconnect = { neueVerbindung: second !== first, url: second.url, alteVorWelcomeGeschlossen: first.closed };
      // Ereignis über die alte Verbindung kommt noch an; dieselbe message_id über die neue wird entdoppelt
      notify('channel.follow', { user_id: '701', user_login: 'folger2', user_name: 'Folger2', broadcaster_user_id: '4711' }, 'dup-1', first);
      welcome(second, 3600, 'zweite');
      notify('channel.follow', { user_id: '701', user_login: 'folger2', user_name: 'Folger2', broadcaster_user_id: '4711' }, 'dup-1', second);
      await settle(300, 3000);
      out.reconnect.alteNachWelcomeGeschlossen = first.closed;
      out.reconnect.neueAbos = outgoing.filter(o => o.url.includes('eventsub/subscriptions')).length - subsAfterFirst;
      out.reconnect.logs = logsSince(i);
      // 2. aktive Verbindung bricht ab: Neuaufbau nach 5 s, frische Abos
      i = logs.length; const before = sockets.length;
      second.emit('close');
      await waitFor(() => sockets.length > before, 8000);
      welcome(sock(), 3600, 'dritte');
      await settle(300, 15000);
      out.abbruch = { neueVerbindungen: sockets.length - before, aboAnzahl: outgoing.filter(o => o.url.includes('eventsub/subscriptions')).length - subsAfterFirst, logs: logsSince(i) };
      // 3. stilles Ende: Keepalive 1 s, danach nichts -> terminate und Neuaufbau
      i = logs.length; const b2 = sockets.length; const silent = sock();
      welcome(silent, 1, 'vierte');
      await waitFor(() => silent.terminated, 9000);
      await waitFor(() => sockets.length > b2, 8000);
      out.keepalive = { beendet: silent.terminated, neueVerbindungen: sockets.length - b2, logs: logsSince(i).filter(l => /EventSub|Keepalive|Nachricht/.test(l)) };
      // 4. Ereignis eines Empfängers mit Fehler (kaputtes JSON) beendet den Server nicht
      i = logs.length;
      sock().emit('message', '{kaputt');
      await sleep(300);
      out.kaputteNachricht = { logs: logsSince(i).map(l => l.split('\n')[0]), status: (await request('/status')).status };
      return finish(out);
    }

    if (scenario === 'twitch-fehler') {
      if (sockets.length) { welcome(); await settle(300, 15000); }
      let i = logs.length; let o = outgoing.length;
      // 401 bei einer Helix-Anfrage: Token einmal erneuern, neuer Versuch
      failNext.push({ match: 'helix/streams', status: 401 });
      notify('stream.online', { id: 's1', broadcaster_user_id: '4711', type: 'live', started_at: new Date(Date.now() - 60000).toISOString() });
      await settle(500, 8000);
      out.f401 = { logs: logsSince(i), anfragen: outgoingList().slice(o) };
      // 429 mit Reset in 1 s: warten, einmal neu
      i = logs.length; o = outgoing.length;
      failNext.push({ match: 'helix/users', status: 429, headers: { 'ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1) } });
      notify('channel.raid', { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'Raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 5 }, 'r429');
      await settle(1500, 20000);
      out.f429 = { logs: logsSince(i), anfragen: outgoingList().slice(o) };
      // Chat-Versand scheitert (500): Fehler im Log, Server läuft
      i = logs.length; o = outgoing.length;
      failNext.push({ match: 'chat/messages', status: 500 });
      chat('testkanal', '4711', '!raidstats', MOD);
      await settle(500, 5000);
      out.chatFehler = { logs: logsSince(i), status: (await request('/status')).status };
      // Home Assistant nicht erreichbar
      i = logs.length;
      failNext.push({ match: 'ha-attrappe', status: 503 });
      notify('channel.follow', { user_id: '801', user_login: 'folger3', user_name: 'Folger3', broadcaster_user_id: '4711' });
      await waitFor(() => outgoing.some(x => x.url.startsWith(HA_URL)), 15000);
      await settle(500, 5000);
      out.haFehler = { logs: logsSince(i) };
      // Kartei-Veröffentlichung ohne Repo konfiguriert, per Webkonsole angestoßen
      i = logs.length;
      const r = await request('/api/admin/kartei/publish', { 'Content-Type': 'application/json', Origin: `http://localhost:${PORT}` }, 'POST', '{}');
      await settle(300, 3000);
      out.karteiOhneRepo = { status: r.status, body: bodyShape(r.body), logs: logsSince(i) };
      out.overviewFehlerFelder = (() => { try { return null; } catch { return null; } })();
      return finish(out);
    }

    // ── Szenarien voll, ohne-tokens, ohne-ha, defekte-dateien, module-aus ──
    if (sockets.length) { welcome(); await settle(300, 15000); }
    out.abos = outgoing.filter(o => o.url.includes('eventsub/subscriptions')).map(o => ({ type: o.body.type, version: String(o.body.version), condition: o.body.condition }));
    out.abosReihenfolge = out.abos.map(a => a.type);
    out.startAnfragen = outgoingList();
    out.startlogNachWelcome = logs.filter(l => !l.startsWith('[HTTP]')).map(normalize);

    // Routen und Zugriffsschutz
    out.routenReihenfolge = apps.flatMap(routesOf);
    out.routen = {};
    const sample = p => p.replace(':action', 'next').replace(':id', '<unbekannt>');
    const local = { Origin: `http://localhost:${PORT}`, 'Content-Type': 'application/json' };
    for (const r of out.routenReihenfolge) {
      const [method, p] = r.split(' ');
      if (/shutdown|restart/.test(p)) continue;   // eigene Szenarien
      if (method === 'GET' && /^\/(login|login-bot|callback)$/.test(p)) { const x = await request(sample(p)); out.routen[r] = { status: x.status }; continue; }
      const m = method.split(',')[0];
      const plain = await request(sample(p), m === 'POST' ? { 'Content-Type': 'application/json' } : {}, m, m === 'POST' ? '{}' : undefined);
      const foreign = await request(sample(p), { Origin: 'https://fremd.example', ...(m === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, m, m === 'POST' ? '{}' : undefined);
      const withOrigin = await request(sample(p), local, m, m === 'POST' ? '{}' : undefined);
      const nullOrigin = await request(sample(p), { Origin: 'null', ...(m === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, m, m === 'POST' ? '{}' : undefined);
      const badHost = await request(sample(p), { Host: 'boese.example' }, m, m === 'POST' ? '{}' : undefined);
      out.routen[r] = { ohneHerkunft: [plain.status, bodyShape(plain.body)], fremd: foreign.status, lokal: [withOrigin.status, bodyShape(withOrigin.body)], nullHerkunft: nullOrigin.status, fremderHost: badHost.status };
    }
    out.unbekannt = (await request('/gibt/es/nicht')).status;
    out.adminSeite = (await request('/TwitchCompanionAdmin')).status;
    out.adminSeiteFremd = (await request('/TwitchCompanionAdmin', { Host: 'boese.example' })).status;

    // Konsole: jeder Befehl der Hilfe und typische Varianten
    let i = logs.length;
    rl.emit('line', 'help');
    await sleep(50);
    out.hilfe = logsSince(i);
    out.konsole = {};
    const lines = ['help', 'whitelist list', 'whitelist checks', 'whitelist add neuling', 'whitelist remove neuling', 'subgoal show', 'events show', 'events', 'effects show', 'effects', 'effects off', 'effects auto',
      'bdu show', 'bdu deactivate', 'bdu activate', 'uboat show', 'uboat', 'uboat map', 'uboat unmap', 'kartei show', 'kartei publish', 'topics show', 'topics debug on', 'topics debug off', 'topics deactivate', 'topics activate',
      'results show', 'results off', 'results on', 'bot', 'bot show', 'bot sender', 'bot sender raid bot', 'bot sender raid broadcaster', 'bot sender gibts bot', 'http', 'http debug on', 'http debug off', 'http debug',
      'kartei deactivate', 'kartei activate', 'uboat deactivate', 'uboat activate', 'gibtsnicht', '', '   ', 'WHITELIST list', 'raidstats'];
    for (const l of lines) {
      i = logs.length;
      rl.emit('line', l);
      await settle(60, 1500);
      out.konsole[JSON.stringify(l)] = logsSince(i);
    }

    // Chat: Befehle als Zuschauer, Mod, Broadcaster, aus fremdem Kanal, Abklingzeiten
    out.chat = {};
    const chats = [
      ['zuschauer', '501', 'Moin zusammen'], ['freundin', '300', 'Hallo!'], ['freundin', '300', 'nochmal'],
      ['zuschauer', '501', '!privat'], ['zuschauer', '501', '!privat'], ['zuschauer', '501', '!PRIVAT'],
      ['zuschauer', '501', '!BdU Feindkontakt?'], ['zuschauer', '501', '!bdu'], ['zuschauer', '501', '!soldbuch'], ['zuschauer', '501', '!soldbuch Schmidt'],
      ['zuschauer', '501', '!raidstats'], ['mod', '502', '!raidstats', MOD], ['mod', '502', '!raidstats', MOD], ['mod', '502', '!raidstats extra', MOD],
      ['fremd', '503', '!privat', { source_broadcaster_user_id: '9999' }], ['fremd', '503', '!raidstats', { ...MOD, source_broadcaster_user_id: '9999' }],
      ['fremd', '503', '!soldbuch', { source_broadcaster_user_id: '9999' }], ['zuschauer', '501', '!unbekannt'], ['nightbot', '504', 'Spam'],
    ];
    for (const [login, id, text, extra] of chats) {
      i = logs.length; const o = outgoing.length;
      chat(login, id, text, extra);
      await settle(150, 4000);
      out.chat[`${login}: ${text}${extra && extra.source_broadcaster_user_id ? ' (fremder Kanal)' : ''}`] = { logs: logsSince(i), anfragen: outgoingList().slice(o) };
    }

    // Effekte: Follow (doppelt), Sub, Resub, Gift-Bomb, Bündelung, Modus off
    i = logs.length; let o = outgoing.length;
    notify('channel.follow', { user_id: '601', user_login: 'folger', user_name: 'Folger', broadcaster_user_id: '4711' });
    notify('channel.follow', { user_id: '601', user_login: 'folger', user_name: 'Folger', broadcaster_user_id: '4711' });
    notify('channel.follow', { user_id: '611', user_login: 'folgerb', user_name: 'FolgerB', broadcaster_user_id: '4711' });
    notify('channel.chat.notification', { notice_type: 'sub', chatter_user_id: '602', chatter_user_login: 'abonnent', chatter_user_name: 'Abonnent', broadcaster_user_id: '4711', sub: { sub_tier: '1000', is_gift: false, duration_months: 1 } });
    notify('channel.chat.notification', { notice_type: 'resub', chatter_user_id: '612', chatter_user_login: 'treu', chatter_user_name: 'Treu', broadcaster_user_id: '4711', resub: { sub_tier: '2000', is_gift: false, cumulative_months: 7 } });
    notify('channel.chat.notification', { notice_type: 'community_sub_gift', chatter_user_id: '603', chatter_user_login: 'schenker', chatter_user_name: 'Schenker', broadcaster_user_id: '4711', community_sub_gift: { id: 'cg1', total: 3, sub_tier: '1000' } });
    for (let k = 0; k < 3; k++) notify('channel.chat.notification', { notice_type: 'sub_gift', chatter_user_id: '603', chatter_user_login: 'schenker', chatter_user_name: 'Schenker', broadcaster_user_id: '4711', sub_gift: { community_gift_id: 'cg1', recipient_user_id: `9${k}`, sub_tier: '1000' } });
    notify('channel.chat.notification', { notice_type: 'sub', chatter_user_id: '604', chatter_user_login: 'fremdabo', chatter_user_name: 'FremdAbo', broadcaster_user_id: '4711', source_broadcaster_user_id: '9999', sub: { sub_tier: '1000' } });
    notify('channel.subscribe', { user_id: '602', user_login: 'abonnent', user_name: 'Abonnent', broadcaster_user_id: '4711', tier: '1000', is_gift: false });
    notify('channel.follow', { user_id: '601', user_login: 'folger', user_name: 'Folger', broadcaster_user_id: '4711' }, 'n-doppelt');
    notify('channel.follow', { user_id: '601', user_login: 'folger', user_name: 'Folger', broadcaster_user_id: '4711' }, 'n-doppelt');
    const haBefore = outgoing.filter(x => x.url.startsWith(HA_URL)).length;
    await waitFor(() => outgoing.filter(x => x.url.startsWith(HA_URL)).length >= haBefore + (withHa ? 4 : 0), withHa ? 40000 : 1000);
    await settle(1500, 30000);
    const haTimes = [];
    out.effekte = { logs: logsSince(i), ha: outgoing.slice(o).filter(x => x.url.startsWith(HA_URL)).map(x => ({ type: x.body.type, count: x.body.count, meta: shape(x.body.meta), felder: Object.keys(x.body).sort(), timestamp: typeof x.body.timestamp })) };
    out.effekteReihenfolge = out.effekte.ha.map(h => `${h.type}x${h.count}`);
    // Modus off: nichts an HA
    await request('/api/admin/effects/mode', local, 'POST', JSON.stringify({ mode: 'off' }));
    o = outgoing.length; i = logs.length;
    notify('channel.follow', { user_id: '621', user_login: 'leise', user_name: 'Leise', broadcaster_user_id: '4711' });
    await settle(500, 6000);
    out.effekteAus = { ha: outgoing.slice(o).filter(x => x.url.startsWith(HA_URL)).length, logs: logsSince(i) };
    await request('/api/admin/effects/mode', local, 'POST', JSON.stringify({ mode: 'auto' }));

    // Wette, Abstimmung, Raid (doppelt), Shoutout, Stream online/offline
    i = logs.length; o = outgoing.length;
    notify('stream.online', { id: 's1', broadcaster_user_id: '4711', type: 'live', started_at: new Date(Date.now() - 60000).toISOString() });
    notify('channel.update', { broadcaster_user_id: '4711', category_name: 'RimWorld', title: 'Test' });
    notify('channel.raid', { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'Raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 5 }, 'r1');
    notify('channel.raid', { from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', from_broadcaster_user_name: 'Raider', to_broadcaster_user_id: '4711', to_broadcaster_user_login: 'testkanal', viewers: 5 }, 'r1');
    notify('channel.raid', { from_broadcaster_user_id: '4711', from_broadcaster_user_login: 'testkanal', from_broadcaster_user_name: 'testkanal', to_broadcaster_user_id: '88', to_broadcaster_user_login: 'ziel', viewers: 9 }, 'r-out');
    await settle(1500, 25000);
    out.stream = { logs: logsSince(i), anfragen: outgoingList().slice(o) };

    // Widget-Abfragen dürfen Twitch nicht fragen (ADR 0023)
    o = outgoing.length;
    for (let k = 0; k < 10; k++) {
      for (const p of ['/api/twitch/stream', '/api/twitch/channel', '/api/twitch/subcounter', '/api/twitch/poll/current', '/api/twitch/prediction/current', '/api/chat/active', '/api/stream/lucky', '/api/privacy/optouts', '/api/uboat/crew', '/api/topics', '/api/deck', '/status', '/api/admin/overview']) await request(p);
    }
    out.widgetAbfragenTwitch = outgoing.slice(o).filter(x => !x.url.startsWith(HA_URL)).map(x => normalize(x.m + ' ' + x.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]));

    // Endstand
    const r = await request('/api/admin/overview');
    out.overview = bodyShape(r.body);
    const st = await request('/status');
    out.status = bodyShape(st.body);
    out.dateien = {};
    const readTree = (dir, base = '') => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const rel = base ? `${base}/${e.name}` : e.name;
        if (e.isDirectory()) { readTree(path.join(dir, e.name), rel); continue; }
        if (rel === '.env') continue;
        const text = fs.readFileSync(path.join(dir, e.name), 'utf8');
        try { out.dateien[normalize(rel)] = shape(JSON.parse(text)); } catch { out.dateien[normalize(rel)] = `<text, ${text.split('\n').length} Zeilen>`; }
      }
    };
    readTree(workDir);
    out.schreibvorgaenge = writes;
    out.anfragenGesamt = outgoing.reduce((m, x) => { const k = `${x.m} ${x.url.startsWith(HA_URL) ? '<home-assistant>' : x.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`; m[k] = (m[k] || 0) + 1; return m; }, {});
    out.alleLogs = logs.filter(l => !l.startsWith('[HTTP]')).map(normalize).sort();
    // zuletzt: unbehandeltes Promise. Der alte Stand beendet sich dabei; deshalb vorher den Stand ausgeben.
    realLog('ZWISCHEN ' + JSON.stringify(out));
    i = logs.length;
    Promise.reject(new Error('Attrappe: abgelehntes Promise'));
    await sleep(300);
    out.unbehandelt = { logs: logsSince(i).map(l => l.split('\n')[0]), status: (await request('/status')).status };
    finish(out);
  })().catch(err => finish({ fehler: err.stack }));
}
