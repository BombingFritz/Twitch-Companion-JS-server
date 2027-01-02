// Kern (ADR 0027): core/log.js und core/http.js als Modultest, ohne Server. Eigenes Arbeitsverzeichnis.
const path = require('path'), fs = require('fs'), os = require('os');
const root = path.join(__dirname, '..');
const { createLog, redactedValues } = require(path.join(root, 'core', 'log'));
const { createAccess } = require(path.join(root, 'core', 'http'));
const { writeJsonAtomic } = require(path.join(root, 'core', 'store'));

const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-'));
process.chdir(dir);   // eigenes Arbeitsverzeichnis: core/config.js liest sonst die echte .env im Projektordner

// store
const file = path.join(dir, 'x.json');
writeJsonAtomic(file, { a: 1 });
check('S1 writeJsonAtomic schreibt, keine Hilfsdatei bleibt', JSON.parse(fs.readFileSync(file, 'utf8')).a === 1 && !fs.existsSync(`${file}.tmp`));
// Format wie früher mit fs.writeFileSync(f, JSON.stringify(d, null, 2), 'utf8'): zwei Leerzeichen, kein Zeilenende am Schluss
check('S2 Format der Laufzeitdateien unverändert', fs.readFileSync(file, 'utf8') === JSON.stringify({ a: 1 }, null, 2));
const { writeTextAtomic } = require(path.join(root, 'core', 'store'));
const txt = path.join(dir, 'bericht.txt');
writeTextAtomic(txt, 'Zeile 1\r\nÄußerung 2');
check('S3 writeTextAtomic: Text unverändert (auch Umlaute, Windows-Zeilenenden), keine Hilfsdatei', fs.readFileSync(txt, 'utf8') === 'Zeile 1\r\nÄußerung 2' && !fs.existsSync(`${txt}.tmp`));

// redactedValues
const r = redactedValues({ secrets: ['GEHEIM', undefined], webhookUrl: 'http://ha-host.invalid:8123/api/webhook/hook-id-123', loopbackHostnames: ['localhost'] });
check('R1 Secrets, Webhook-Adresse, Host und Webhook-ID werden entfernt, längste zuerst', r.includes('GEHEIM') && r.includes('ha-host.invalid:8123') && r.includes('hook-id-123')
  && r[0].length >= r[r.length - 1].length && !r.includes(undefined), JSON.stringify(r));
check('R2 Ohne Webhook-Adresse: nur Secrets', JSON.stringify(redactedValues({ secrets: ['A'] })) === '["A"]');

// createLog
let errors = 0;
const errorLogFile = path.join(dir, 'error_log.json');
const log = createLog({ redactions: ['GEHEIM'], redactedText: '<entfernt>', privateAddressText: '<privat>', bufferLines: 3, maxChars: 20,
  errorLogFile, errorLogMax: 2, writeJson: writeJsonAtomic, onError: () => { errors += 1; } });
const clean = log.sanitize('GEHEIM access_token=abc Bearer xyz 192.168.1.5 ghp_' + 'a'.repeat(24));
check('L1 Bereinigung: Secret, Token-Felder, Bearer, private Adresse, GitHub-Token', !clean.includes('GEHEIM') && !clean.includes('abc') && !clean.includes('xyz')
  && clean.includes('<privat>') && !clean.includes('ghp_'), clean);

const realLog = console.log, realErr = console.error, realWarn = console.warn, realInfo = console.info;
const seen = [];
console.log = console.info = console.warn = console.error = (...a) => seen.push(a.join(' '));
log.installConsole();
console.log('eins'); console.log('zwei'); console.log('drei'); console.log('vier ' + 'x'.repeat(30));
console.error('fehler 1'); console.error('fehler 2'); console.error('fehler 3');
log.logIfChanged('k', 'gleich'); log.logIfChanged('k', 'gleich'); log.logIfChanged('k', 'anders');
console.log = realLog; console.error = realErr; console.warn = realWarn; console.info = realInfo;

check('L2 Konsole unverändert durchgereicht', seen.includes('eins') && seen.includes('fehler 3'));
check('L3 Puffer begrenzt (3) und lange Zeilen gekürzt', log.buffer.length === 3 && log.buffer.every(e => e.text.length <= 20 + ' … (gekürzt)'.length), JSON.stringify(log.buffer.map(e => e.text)));
const saved = JSON.parse(fs.readFileSync(errorLogFile, 'utf8'));
check('L4 Fehlerprotokoll: nur Fehler, begrenzt auf 2, gespeichert, Zähler', saved.length === 2 && saved[1].text === 'fehler 3' && errors === 3, JSON.stringify(saved));
check('L5 logIfChanged: gleiche Nachricht je Schlüssel nur einmal', seen.filter(s => s === 'gleich').length === 1 && seen.includes('anders'));

// createAccess
const warnings = [];
const access = createAccess({ port: 3000, corsOrigins: '', defaultOrigins: ['null'], loopbackAddresses: ['127.0.0.1', '::1'], loopbackHostnames: ['localhost', '127.0.0.1', '[::1]'],
  logIfChanged: (k, m) => warnings.push(m) });
check('H1 Standard-Herkünfte und eigener Port erlaubt, fremde nicht, ohne Origin erlaubt', access.isAllowedOrigin('null') && access.isAllowedOrigin('http://localhost:3000')
  && !access.isAllowedOrigin('https://fremd.example') && access.isAllowedOrigin(undefined));
const req = (remoteAddress, host) => ({ socket: { remoteAddress }, headers: { host } });
check('H2 Lokal nur mit Loopback-Adresse und Loopback-Host (gegen DNS-Rebinding)', access.isLocalWidgetRequest(req('127.0.0.1', 'localhost:3000'), 'x')
  && access.isLocalWidgetRequest(req('::1', '[::1]:3000'), 'x') && !access.isLocalWidgetRequest(req('127.0.0.1', 'boese.example:3000'), 'x')
  && !access.isLocalWidgetRequest(req('192.0.2.7', 'localhost:3000'), 'x') && warnings.length === 2, warnings.join(' | '));
let status = null;
const res = { status(s) { status = s; return this; }, send() { return this; } };
check('H3 requireLocalRequest antwortet selbst mit 403', access.requireLocalRequest(req('192.0.2.7', 'localhost'), res, '/login') === false && status === 403);
const all = createAccess({ port: 3000, corsOrigins: '*', defaultOrigins: [], loopbackAddresses: [], loopbackHostnames: [], logIfChanged: () => {} });
check('H4 CORS_ORIGINS=*: jede Herkunft (Notschalter)', all.corsAllowAll && all.isAllowedOrigin('https://fremd.example'));
const listed = createAccess({ port: 4000, corsOrigins: 'http://a.example, http://b.example', defaultOrigins: ['null'], loopbackAddresses: [], loopbackHostnames: [], logIfChanged: () => {} });
check('H5 Eigene Liste ersetzt die Standard-Herkünfte', listed.isAllowedOrigin('http://b.example') && !listed.isAllowedOrigin('null') && listed.isAllowedOrigin('http://127.0.0.1:4000'));

// createAuth (Schritt 3a): ohne Tokens, Bot-Datei speichern, lesen, entfernen; ohne Server und ohne Netz
(async () => {
  const { createAuth } = require(path.join(root, 'core', 'auth'));
  const cfg = { ...require(path.join(root, 'core', 'config')), TOKEN_FILE: path.join(dir, 'tokens.json'), BOT_FILE: path.join(dir, 'bot.json'), TOKEN_OUTPUT_FILE: path.join(dir, 'token_output.json'), PORT: 3999, TOKEN_CHECK_INTERVAL_MS: 60 * 60 * 1000 };
  const auth = createAuth({ config: cfg, http: { post: async () => { throw new Error('kein Netz im Test'); }, get: async () => { throw new Error('kein Netz im Test'); } },
    writeJson: writeJsonAtomic, logIfChanged: () => {}, access, onBroadcasterLogin: () => {}, onBotAuthorized: () => {}, botFeatureLabels: () => 'nichts' });
  let msg = '';
  try { await auth.getValidAccessToken(); } catch (err) { msg = err.message; }
  check('A1 Ohne tokens.json: keine Tokens, Hinweis auf /login mit Port', auth.loadTokens() === null && msg.includes('http://localhost:3999/login'), msg);
  auth.saveBotConfig({ bot_id: '99', bot_login: 'derbdu' });
  const bot = auth.loadBotConfig();
  auth.removeBotConfig();
  check('A2 Bot-Datei speichern, lesen, entfernen', bot && bot.bot_id === '99' && auth.loadBotConfig() === null);
  fs.writeFileSync(cfg.BOT_FILE, '{ kaputt');
  check('A3 Defekte Bot-Datei: kein Bot', auth.loadBotConfig() === null);
  check('A4 Twitch-Zugriff und Endpunkte angelegt', typeof auth.twitchApi.get === 'function' && typeof auth.routes === 'function');

  // Token-Ausgabe an Widgets (ADR 0029): nur { "enabled": true } schaltet ein, alles andere ist aus
  const tokenOutputWith = text => {
    if (text === null) fs.rmSync(cfg.TOKEN_OUTPUT_FILE, { force: true }); else fs.writeFileSync(cfg.TOKEN_OUTPUT_FILE, text);
    return createAuth({ config: cfg, http: {}, writeJson: writeJsonAtomic, logIfChanged: () => {}, access }).tokenOutputEnabled();
  };
  const off = [null, '', '{ kaputt', 'null', 'true', '[]', '{}', '{"enabled":"true"}', '{"enabled":1}', '{"enabled":false}'].filter(t => tokenOutputWith(t) !== false);
  check('A6 Token-Ausgabe: fehlende, defekte oder falsche Datei ist aus, nur enabled true ist an', off.length === 0 && tokenOutputWith('{"enabled":true}') === true, JSON.stringify(off));

  // Prüftimer der Tokens nur zwischen start() und stop() (ADR 0027, Abschnitt 7): Token läuft in 1 min ab, Erneuerung scheitert
  const timerDir = fs.mkdtempSync(path.join(dir, 'timer-'));
  const timerCfg = { ...cfg, TOKEN_FILE: path.join(timerDir, 'tokens.json'), BOT_FILE: path.join(timerDir, 'bot.json'), TOKEN_CHECK_INTERVAL_MS: 20 };
  fs.writeFileSync(timerCfg.TOKEN_FILE, JSON.stringify({ access_token: 'A', refresh_token: 'R', broadcaster_id: '1', obtained_at: Date.now(), expires_in: 60, expires_at: Date.now() + 60 * 1000 }));
  let refreshTries = 0;
  const timerLogs = []; const keepTimerErr = console.error, keepTimerWarn = console.warn, keepTimerLog = console.log;
  console.error = console.warn = console.log = m => timerLogs.push(m);
  const timerAuth = createAuth({ config: timerCfg, http: { post: async () => { refreshTries += 1; throw new Error('kein Netz im Test'); }, get: async () => { throw new Error('kein Netz im Test'); } },
    writeJson: writeJsonAtomic, logIfChanged: () => {}, access, onBroadcasterLogin: () => {}, onBotAuthorized: () => {}, botFeatureLabels: () => 'nichts' });
  await new Promise(r => setTimeout(r, 100));
  const beforeStart = refreshTries;
  timerAuth.start(); timerAuth.start();   // doppelt: nur ein Timer
  const until = Date.now() + 2000;
  while (refreshTries === 0 && Date.now() < until) await new Promise(r => setTimeout(r, 10));
  await new Promise(r => setTimeout(r, 100));
  const afterStart = refreshTries;
  timerAuth.stop();
  console.error = keepTimerErr; console.warn = keepTimerWarn; console.log = keepTimerLog;
  check('A5 Prüftimer: vor start() keine Erneuerung, danach eine; nach gescheitertem Versuch Pause (TOKEN_PROACTIVE_RETRY_MS)', beforeStart === 0 && afterStart === 1, JSON.stringify({ beforeStart, afterStart }));

  // createChat (Schritt 3b): Absender je Funktion, Bot mit Rückfall auf den Broadcaster, Kürzung, is_sent:false
  const { createChat } = require(path.join(root, 'core', 'chat'));
  const posts = []; let botFails = false; let botMsgs = 0;
  const fakeAuth = {
    loadTokens: () => ({ broadcaster_id: '1' }),
    getValidAccessToken: async () => 'tok',
    loadBotConfig: () => ({ bot_id: '99', bot_login: 'derbdu' }),
    twitchApi: { post: async (url, body, opts) => {
      posts.push({ sender: body.sender_id, message: body.message, app: opts.auth === 'app', reply: body.reply_parent_message_id || null });
      if (opts.auth === 'app' && botFails) throw Object.assign(new Error('x'), { response: { status: 403, data: { message: 'user is not a moderator' } } });
      return { data: { data: [{ is_sent: !body.message.startsWith('BLOCK') }] } };
    } },
  };
  const chatCfg = { ...cfg, CHAT_SENDERS_FILE: path.join(dir, 'chat_senders.json') };
  const chat = createChat({ config: chatCfg, features: { bdu: 'BdU-Chat', raid: 'Raid-Begrüßung' }, defaults: { bdu: 'bot' }, logPrefixes: { bdu: '[BdU] ' }, auth: fakeAuth, onBotMessageSent: () => { botMsgs += 1; } });
  check('C1 Vorgaben: bdu Bot, raid Broadcaster', chat.senderOf('bdu') === 'bot' && chat.senderOf('raid') === 'broadcaster' && chat.botFeatureLabels() === 'BdU-Chat');
  let ok = await chat.sendChatMessage('Hallo', 'm1', 'bdu', { broadcasterPrefix: 'FT vom BdU: ' });
  check('C2 Bot sendet ohne Präfix als Antwort, zählt', ok && posts.length === 1 && posts[0].sender === '99' && posts[0].app && posts[0].message === 'Hallo' && posts[0].reply === 'm1' && botMsgs === 1, JSON.stringify(posts));
  botFails = true; posts.length = 0;
  ok = await chat.sendChatMessage('Hallo', null, 'bdu', { broadcasterPrefix: 'FT vom BdU: ' });
  check('C3 Bot-Fehler: Rückfall auf den Broadcaster mit Präfix', ok && posts.length === 2 && posts[1].sender === '1' && posts[1].message === 'FT vom BdU: Hallo', JSON.stringify(posts));
  posts.length = 0;
  ok = await chat.sendChatMessage('x'.repeat(600), null, 'raid');
  check('C4 Broadcaster, gekürzt auf 500 Zeichen', ok && posts[0].sender === '1' && posts[0].message.length === 500 && posts[0].message.endsWith('…'));
  posts.length = 0;
  ok = await chat.sendChatMessage('BLOCK das', null, 'raid');
  check('C5 is_sent:false: kein Erfolg, kein zweiter Versuch', ok === false && posts.length === 1);
  const changed = chat.setChatSender('raid', 'bot', 'Test');
  const saved = JSON.parse(fs.readFileSync(chatCfg.CHAT_SENDERS_FILE, 'utf8'));
  check('C6 Absender umstellen wird gespeichert', changed && saved.raid === 'bot' && chat.setChatSender('raid', 'bot', 'Test') === false);

  // Chat-Funktion eines Moduls später anmelden (Haken chatFeatures, Schritt 4): feste Reihenfolge, gespeicherter Absender, Präfix
  fs.writeFileSync(chatCfg.CHAT_SENDERS_FILE, JSON.stringify({ modul: 'broadcaster', raid: 'bot' }));
  const chat2 = createChat({ config: chatCfg, features: { raid: 'Raid-Begrüßung', poll: 'Abstimmung' }, defaults: {}, order: ['bdu', 'raid', 'modul', 'poll'], auth: fakeAuth, onBotMessageSent: () => {} });
  chat2.addFeature('modul', { name: 'Modul', sender: 'bot', logPrefix: '[Modul] ' });
  chat2.addFeature('bdu', { name: 'BdU-Chat', sender: 'bot', logPrefix: '[BdU] ' });
  let dupFeature = ''; try { chat2.addFeature('raid', { name: 'x' }); } catch (err) { dupFeature = err.message; }
  const order2 = chat2.chatSenderList().map(f => `${f.feature}:${f.sender}`).join(',');
  botFails = true; posts.length = 0;
  const failLogs = []; const keepWarnC = console.warn; console.warn = m => failLogs.push(m);
  await chat2.sendChatMessage('Hallo', null, 'bdu');
  console.warn = keepWarnC; botFails = false;
  check('C7 addFeature: Reihenfolge aus order, gespeicherter Absender vor der Vorgabe, Vorgabe sonst, Log-Präfix, doppelt wirft', order2 === 'bdu:bot,raid:bot,modul:broadcaster,poll:broadcaster'
    && chat2.hasFeature('modul') && chat2.featureName('bdu') === 'BdU-Chat' && JSON.stringify(chat2.featureKeys()) === '["bdu","raid","modul","poll"]'
    && dupFeature.includes('raid') && failLogs.some(l => l.startsWith('[BdU] Senden über den Bot')), JSON.stringify({ order2, dupFeature, failLogs }));

  // createState (Schritt 3c): Modul-Schalter, Kategorie, !privat-Liste, Stream live
  const { createState } = require(path.join(root, 'core', 'state'));
  const { createEvents } = require(path.join(root, 'core', 'events'));
  const stateCfg = { ...cfg, MODULES_FILE: path.join(dir, 'modules.json'), PRIVACY_FILE: path.join(dir, 'privacy_optouts.json') };
  fs.writeFileSync(stateCfg.MODULES_FILE, JSON.stringify({ b: false, fremd: false, a: 'kaputt' }));
  const bus = createEvents(); const switched = [];
  bus.on('module.switched', 'test', p => switched.push(p));
  let live = false;
  const stateLogs = []; const keepLog = console.log, keepWarn = console.warn;
  console.log = console.warn = (...a) => stateLogs.push(a.join(' '));
  const st = createState({ config: stateCfg, modules: { a: 'Modul A', b: 'Modul B' }, offTexts: { b: 'B ruht' }, events: bus, writeJson: writeJsonAtomic, isLive: () => live });
  const loaded = st.moduleSwitches();
  const ch1 = st.switchModule('b', true);
  const ch2 = st.switchModule('b', true);
  st.switchModule('a', false);
  console.log = keepLog; console.warn = keepWarn;
  const savedSwitches = JSON.parse(fs.readFileSync(stateCfg.MODULES_FILE, 'utf8'));
  check('Z1 Schalter laden: Reihenfolge der Module, ungültige Werte und fremde Einträge ignoriert', JSON.stringify(loaded) === '{"a":true,"b":false}', JSON.stringify(loaded));
  check('Z2 Umschalten: speichert, Logzeilen wie bisher, meldet module.switched auch ohne Änderung', ch1 === true && ch2 === false && JSON.stringify(savedSwitches) === '{"a":false,"b":true}'
    && stateLogs.includes('Modul B aktiviert (gespeichert, gilt auch nach Neustart)') && stateLogs.includes('Modul B ist bereits aktiviert')
    && stateLogs.includes('Modul A deaktiviert – Befehle im Chat werden ignoriert (gespeichert, gilt auch nach Neustart)')
    && JSON.stringify(switched) === '[{"key":"b","on":true,"changed":true},{"key":"b","on":true,"changed":false},{"key":"a","on":false,"changed":true}]', JSON.stringify({ stateLogs, switched }));
  check('Z3 Zustandstext und Abfrage', st.stateLabel('b') === 'aktiviert' && st.stateLabel('a') === 'deaktiviert ("a activate" schaltet ein)' && st.isEnabled('a') === false && st.isEnabled('b') === true);
  const before = st.categoryConfirmedAt();
  const c1 = st.setCategory('UBOAT'); const changedAt = st.categoryChangedAt();
  while (new Date().toISOString() === changedAt) await new Promise(r => setImmediate(r));   // bis die Uhr weiter ist
  const c2 = st.setCategory('UBOAT');
  check('Z4 Kategorie: Änderung gemeldet, Bestätigung ohne Änderung erneuert nur den Bestätigungszeitpunkt', before === null && c1 === true && c2 === false && st.category() === 'UBOAT'
    && st.categoryChangedAt() === changedAt && st.categoryConfirmedAt() > changedAt);
  st.setPrivate(42, true, Date.UTC(2026, 10, 28)); st.setPrivate('7', true); st.setPrivate('7', false);
  st.savePrivacyOptouts();
  const savedPrivacy = JSON.parse(fs.readFileSync(stateCfg.PRIVACY_FILE, 'utf8'));
  check('Z5 !privat: setzen, entfernen, speichern, Abfrage mit Zahl oder Text', st.isPrivateUser(42) && st.isPrivateUser('42') && !st.isPrivateUser('7')
    && JSON.stringify(st.privateUserIds()) === '["42"]' && savedPrivacy['42'] === '2026-11-28T00:00:00.000Z' && Object.keys(savedPrivacy).length === 1, JSON.stringify(savedPrivacy));
  fs.writeFileSync(stateCfg.PRIVACY_FILE, '{ kaputt'); fs.rmSync(stateCfg.MODULES_FILE);
  const warns = []; console.warn = m => warns.push(m);
  const st2 = createState({ config: stateCfg, modules: { a: 'Modul A' }, events: bus, writeJson: writeJsonAtomic, isLive: () => live });
  console.warn = keepWarn;
  live = true;
  check('Z6 Defekte !privat-Datei: niemand privat, Warnung; fehlende modules.json: alle an; Stream live aus der Quelle', st2.privateUserIds().length === 0
    && warns.some(w => w.includes('ist unlesbar – niemand gilt als privat')) && st2.isEnabled('a') === true && st2.isLive() === true && st.isLive() === true, JSON.stringify(warns));

  // Shoutouts dieser Session (Schritt 4): gemeinsamer Merker von Raid-Begrüßung und Whitelist
  st2.markShoutedOut('300'); st2.markShoutedOut('77'); st2.unmarkShoutedOut('77');
  const marked = st2.wasShoutedOut('300') && !st2.wasShoutedOut('77');
  st2.clearShoutouts();
  check('Z8 Shoutouts der Session: merken, zurücknehmen, leeren', marked && !st2.wasShoutedOut('300'));

  // Schalter eines Moduls später anmelden (Haken switchable, Schritt 4): feste Reihenfolge, gespeicherter Wert, eigener Hinweis
  fs.writeFileSync(stateCfg.MODULES_FILE, JSON.stringify({ spaet: false, a: true }));
  const st3 = createState({ config: stateCfg, modules: { a: 'Modul A', c: 'Modul C' }, order: ['spaet', 'a', 'neu', 'c'], events: bus, writeJson: writeJsonAtomic, isLive: () => live });
  st3.addModule('neu', 'Modul Neu', 'Neu ruht');
  st3.addModule('spaet', 'Modul Spät');
  let dupSwitch = ''; try { st3.addModule('a', 'x'); } catch (err) { dupSwitch = err.message; }
  const st3Logs = []; console.log = m => st3Logs.push(m);
  st3.switchModule('neu', false);
  console.log = keepLog;
  const saved3 = fs.readFileSync(stateCfg.MODULES_FILE, 'utf8');
  check('Z7 addModule: Reihenfolge aus order, gespeicherter Wert, sonst an; eigener Hinweis; doppelt wirft', JSON.stringify(st3.moduleSwitches()) === '{"spaet":false,"a":true,"neu":false,"c":true}'
    && saved3.replace(/\s/g, '') === '{"spaet":false,"a":true,"neu":false,"c":true}'
    && st3.hasModule('spaet') && !st3.hasModule('x') && dupSwitch.includes('a')
    && st3Logs.includes('Modul Neu deaktiviert – Neu ruht (gespeichert, gilt auch nach Neustart)'), JSON.stringify({ sw: st3.moduleSwitches(), saved3, dupSwitch, st3Logs }));

  // createEventSub (Schritt 3d): Schritte nach dem Welcome, Verteiler, Entdopplung, Reconnect ohne zweite Anmeldung
  const { createEventSub } = require(path.join(root, 'core', 'eventsub'));
  const { EventEmitter } = require('events');
  const wsList = [];
  class FakeWS extends EventEmitter { constructor(url) { super(); this.url = url; this.readyState = 1; wsList.push(this); } close() { this.readyState = 3; this.emit('close'); } terminate() { this.close(); } }
  FakeWS.OPEN = 1;
  const posted = [];
  const es = createEventSub({ config: cfg, WebSocket: FakeWS, getValidAccessToken: async () => 'tok', twitchApi: { post: async (url, body) => { posted.push(body); return {}; } } });
  const trail = [];
  es.afterWelcome('a', async sessionId => { await es.createSubscription(sessionId, 'x.eins', '1', { id: '1' }); trail.push('abo1'); });
  es.afterWelcome('b', async () => { await new Promise(r => setImmediate(r)); trail.push('stand'); });
  es.on('x.eins', 'a', async evt => { await new Promise(r => setImmediate(r)); trail.push(`a:${evt.n}`); });
  es.on('x.eins', 'b', evt => trail.push(`b:${evt.n}`));
  const esLogs = []; const keepEsLog = console.log; console.log = (...a) => esLogs.push(a.join(' '));
  const sendWs = (ws, type, payload, id, sub) => ws.emit('message', JSON.stringify({ metadata: { message_type: type, message_id: id, subscription_type: sub }, payload }));
  es.connect();
  sendWs(wsList[0], 'session_welcome', { session: { id: 's1', keepalive_timeout_seconds: 3600 } }, 'w1');
  const untilEs = async cond => { const end = Date.now() + 2000; while (!cond() && Date.now() < end) await new Promise(r => setTimeout(r, 5)); };
  await untilEs(() => trail.includes('stand'));
  sendWs(wsList[0], 'notification', { event: { n: 1 } }, 'm1', 'x.eins');
  sendWs(wsList[0], 'notification', { event: { n: 1 } }, 'm1', 'x.eins');   // doppelt zugestellt
  await untilEs(() => trail.includes('b:1'));
  check('E1 Nach dem Welcome: Schritte nacheinander, Abo mit Session und Websocket-Transport', JSON.stringify(trail.slice(0, 2)) === '["abo1","stand"]'
    && posted[0].type === 'x.eins' && posted[0].transport.session_id === 's1' && posted[0].transport.method === 'websocket' && es.isConnected(), JSON.stringify({ trail, posted }));
  check('E2 Verteiler: Empfänger je Typ nacheinander in Reihenfolge der Anmeldung, auch wenn der erste wartet; doppelte Nachricht nur einmal', JSON.stringify(trail.slice(2)) === '["a:1","b:1"]'
    && esLogs.some(l => l.includes('Doppelt zugestellte EventSub-Nachricht ignoriert (x.eins, ID: m1)')), JSON.stringify({ trail, esLogs }));
  sendWs(wsList[0], 'session_reconnect', { session: { reconnect_url: 'wss://neu.example/ws' } }, 'r1');
  sendWs(wsList[1], 'session_welcome', { session: { id: 's2', keepalive_timeout_seconds: 3600 } }, 'w2');
  await untilEs(() => esLogs.some(l => l.includes('Vorherige EventSub-Verbindung geschlossen')));
  console.log = keepEsLog;
  check('E3 Reconnect: neue Verbindung übernimmt, alte wird geschlossen ohne Neuaufbau, keine zweite Anmeldung der Abos', wsList.length === 2 && wsList[1].url === 'wss://neu.example/ws'
    && wsList[0].readyState === 3 && posted.length === 1 && es.isConnected() && esLogs.some(l => l.includes('EventSub-Reconnect abgeschlossen')), JSON.stringify({ n: wsList.length, posted: posted.length, esLogs }));
  for (const t of wsList) t.removeAllListeners('close');   // keine Zeitgeber über das Testende hinaus

  // Fehler je Empfänger und Schritt abgefangen (3d, zweiter Commit): die folgenden laufen weiter
  const ws2 = []; class FakeWS2 extends FakeWS { constructor(u) { super(u); ws2.push(this); } }
  const es2 = createEventSub({ config: cfg, WebSocket: FakeWS2, getValidAccessToken: async () => 'tok', twitchApi: { post: async () => ({}) } });
  const trail2 = [];
  es2.afterWelcome('kaputt', () => { throw new Error('Abo gescheitert'); });
  es2.afterWelcome('heil', async () => { trail2.push('zweiter Schritt'); });
  es2.on('x.zwei', 'sync', () => { throw new Error('sofort'); });
  es2.on('x.zwei', 'async', async () => { await new Promise(r => setImmediate(r)); throw new Error('später'); });
  es2.on('x.zwei', 'heil', () => trail2.push('dritter Empfänger'));
  const errs2 = []; const keepErr = console.error; console.error = m => errs2.push(m); console.log = () => {};
  es2.connect();
  sendWs(ws2[0], 'session_welcome', { session: { id: 't1', keepalive_timeout_seconds: 3600 } }, 'w');
  await untilEs(() => trail2.includes('zweiter Schritt'));
  sendWs(ws2[0], 'notification', { event: {} }, 'n1', 'x.zwei');
  await untilEs(() => trail2.includes('dritter Empfänger'));
  console.error = keepErr; console.log = keepEsLog;
  for (const t of ws2) t.removeAllListeners('close');
  check('E4 Fehler eines Schritts oder Empfängers (auch asynchron) hält die folgenden nicht auf, Logzeile mit Besitzer', JSON.stringify(trail2) === '["zweiter Schritt","dritter Empfänger"]'
    && errs2.includes('[EventSub] kaputt: Fehler nach dem Welcome: Abo gescheitert') && errs2.includes('[EventSub] sync: Fehler bei x.zwei: sofort')
    && errs2.includes('[EventSub] async: Fehler bei x.zwei: später'), JSON.stringify({ trail2, errs2 }));

  // Befund B1 (Abschlussreview ADR 0027): Zwei Nachrichten im selben Takt (ws liefert sie dann synchron hintereinander).
  // Synchrone Empfänger der ersten laufen ohne Unterbrechung, bevor die zweite drankommt; vorher geriet die zweite
  // zwischen sie, und ein eingehender Raid fehlte in der Statistik, wenn direkt danach ein ausgehender folgte.
  // Ein Empfänger, der ein Promise liefert, unterbricht wie bisher (E2); ein synchroner Fehler ebenfalls nicht.
  const ws3 = []; class FakeWS3 extends FakeWS { constructor(u) { super(u); ws3.push(this); } }
  const es3 = createEventSub({ config: cfg, WebSocket: FakeWS3, getValidAccessToken: async () => 'tok', twitchApi: { post: async () => ({}) } });
  const trail3 = [];
  es3.on('x.drei', 'erster', evt => { trail3.push(`erster:${evt.n}`); });
  es3.on('x.drei', 'kaputt', () => { throw new Error('sofort'); });
  es3.on('x.drei', 'dritter', evt => { trail3.push(`dritter:${evt.n}`); });
  es3.on('x.vier', 'warten', async evt => { trail3.push(`warten:${evt.n}`); await new Promise(r => setImmediate(r)); trail3.push(`gewartet:${evt.n}`); });
  es3.on('x.vier', 'danach', evt => { trail3.push(`danach:${evt.n}`); });
  console.error = () => {}; console.log = () => {};
  es3.connect();
  sendWs(ws3[0], 'session_welcome', { session: { id: 'u1', keepalive_timeout_seconds: 3600 } }, 'w');
  await untilEs(() => es3.isConnected());
  sendWs(ws3[0], 'notification', { event: { n: 1 } }, 'd1', 'x.drei');
  sendWs(ws3[0], 'notification', { event: { n: 2 } }, 'd2', 'x.drei');
  const syncTrail = trail3.slice();   // ohne await: alles, was im selben Takt geschah
  sendWs(ws3[0], 'notification', { event: { n: 1 } }, 'v1', 'x.vier');
  sendWs(ws3[0], 'notification', { event: { n: 2 } }, 'v2', 'x.vier');
  await untilEs(() => trail3.filter(x => x.startsWith('danach')).length === 2);
  console.error = keepErr; console.log = keepEsLog;
  for (const t of ws3) t.removeAllListeners('close');
  check('E5 Zwei Nachrichten im selben Takt: synchrone Empfänger der ersten laufen ohne Unterbrechung, auch nach einem Fehler (B1)',
    JSON.stringify(syncTrail) === '["erster:1","dritter:1","erster:2","dritter:2"]', JSON.stringify(syncTrail));
  check('E6 Ein Empfänger mit Promise unterbricht weiterhin: Der nächste Empfänger derselben Nachricht wartet auf ihn (wie E2)',
    trail3.indexOf('gewartet:1') < trail3.indexOf('danach:1') && trail3.indexOf('gewartet:2') < trail3.indexOf('danach:2'), JSON.stringify(trail3));

  for (const x of results) realLog(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : `  -> ${x.info}`}`);
  process.chdir(os.tmpdir());
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* egal */ }
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
