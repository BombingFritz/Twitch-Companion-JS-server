// Hilfe für Modultests ohne Gesamtserver (Issue #157, Schritt 2; Muster test/clients-test.js).
// Ein Modul läuft allein im echten Modul-Host (core/modules.js) an einer eigenen Express-App, mit echtem Ereignisbus und Stand
// (core/events.js, core/state.js) in einem eigenen Arbeitsverzeichnis. Twitch läuft über den echten Client mit derselben Drosselung
// wie im Betrieb (lib/twitch-api.js, Grenzen aus core/config.js); nur die HTTP-Schicht darunter ist eine Attrappe. Chat-Versand,
// Shoutout, Effekte und Zähler sind Attrappen, die mitschreiben. Kein Netzwerk nach außen, kein server.js.
//
// Ablauf in einem Test (test/module/<name>-test.js):
//   const h = createHarness();                       // vor dem Erzeugen des Moduls: wechselt ins Arbeitsverzeichnis
//   const t = await h.mount(createXModule({ ...h.ctx, eigenes: … }));
//   await t.chat('!befehl', { mod: true }); await t.eventsub('channel.raid', { … }); t.console('xyz list');
//   const r = await t.get('/api/…'); h.calls.chat …; h.logs …
//   h.check('A1 …', bedingung, info); … await h.done();   // gibt OK/FAIL aus und beendet den Prozess
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const express = require('express');
const { createModuleHost } = require('../core/modules');
const { createEvents } = require('../core/events');
const { createState } = require('../core/state');
const { writeJsonAtomic } = require('../core/store');
const { isCountedChatter } = require('../lib/stats');
const { createTwitchApi, createRateLimiter, HELIX_BASE } = require('../lib/twitch-api');

const BROADCASTER = { id: '1000', login: 'kanal' };

function createHarness() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'modultest-'));
  process.chdir(work);   // Module lesen und schreiben Laufzeitdateien relativ; nie die echten

  // Ausgaben mitschreiben; die Prüfergebnisse gehen am Ende über die echte Ausgabe
  const realLog = console.log;
  const logs = [];
  console.log = console.warn = console.error = console.info = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

  const events = createEvents();
  let live = false;
  const state = createState({
    config: { MODULES_FILE: path.join(work, 'modules.json'), PRIVACY_FILE: path.join(work, 'privacy.json') },
    events, writeJson: writeJsonAtomic, modules: {}, isLive: () => live,
  });

  // Twitch: Antworten je Methode und Pfadmuster; ohne passende Antwort eine leere Liste. Eine Antwort, die ein Error ist, wird geworfen.
  const tokens = { broadcaster_id: BROADCASTER.id, broadcaster_name: BROADCASTER.login, access_token: 'TOKEN-ATTRAPPE' };
  const calls = { chat: [], shoutouts: [], twitch: [], subscriptions: [], effects: [], counts: [] };
  const replies = [];
  async function answer(method, fullUrl, body) {
    const url = fullUrl.replace(HELIX_BASE, '');
    calls.twitch.push({ method, url, body });
    const r = replies.find(x => x.method === method && x.re.test(url));
    const v = r ? r.fn(url, body) : { data: [] };
    if (v instanceof Error) throw v;
    return { data: v, headers: {} };
  }
  const config = require('../core/config');   // erst hier: dotenv sucht die .env im Arbeitsverzeichnis und findet keine
  const getValidAccessToken = async () => tokens.access_token;
  const twitchApi = createTwitchApi({
    http: { get: url => answer('GET', url), delete: url => answer('DELETE', url), post: (url, data) => answer('POST', url, data), patch: (url, data) => answer('PATCH', url, data) },
    clientId: '<CLIENT_ID>', tokens: { getValidAccessToken, refresh: getValidAccessToken }, getAppToken: async () => 'APP-TOKEN-ATTRAPPE',
    limiter: createRateLimiter({ perSecond: config.TWITCH_API_PER_SECOND, perMinute: config.TWITCH_API_PER_MINUTE, burst: config.TWITCH_API_BURST, startupFree: config.TWITCH_API_STARTUP_FREE }),
    maxRetryWaitMs: config.TWITCH_API_MAX_RETRY_WAIT_MS,
    log: (message, level = 'log') => console[level](message),
  });
  const twitch = { twitchApi, getValidAccessToken, loadTokens: () => tokens };
  let chatOk = true;

  // Alles, was server.js Modulen üblicherweise mitgibt; ein Test ergänzt oder ersetzt Einzelnes
  const ctx = {
    state, events, twitch, twitchApi, loadTokens: twitch.loadTokens, getValidAccessToken: twitch.getValidAccessToken,
    writeJson: writeJsonAtomic,
    logIfChanged: (key, message, level = 'log') => console[level](message),
    createSubscription: async (sessionId, type, version, condition) => { calls.subscriptions.push({ sessionId, type, version: String(version), condition }); },
    sendChat: async (text, replyTo, feature) => { calls.chat.push({ text, replyTo, feature }); return chatOk; },
    sendShoutout: async (id, name) => { calls.shoutouts.push({ id, name }); return true; },
    effects: { schedule: (type, meta) => { calls.effects.push({ type, meta }); } },
    stats: { count: name => { calls.counts.push(name); } },
    // Ein Test simuliert einen fremden Aufrufer mit dem Kopf x-test-fremd
    isLocalWidgetRequest: req => !req.headers['x-test-fremd'],
    requireAdminWrite: (req, res, next) => (req.headers['x-test-nur-lesen'] ? res.status(403).json({ error: 'nur lesen' }) : next()),
    adminJsonLimit: '16kb',
    formatDate: d => new Date(d).toISOString().slice(0, 10),
    isMod: evt => (evt.badges || []).some(b => b.set_id === 'moderator' || b.set_id === 'broadcaster'),
    version: '0.0.0-test',
    loadBotConfig: () => null,
    senderOf: () => 'broadcaster',
    excludedChatters: [],
    isCountedChatter: evt => isCountedChatter(evt, []),   // Regel der Statistik wie in server.js
    serverCommands: () => [],
  };

  const results = [];
  const check = (name, cond, info = '') => results.push({ name, ok: Boolean(cond), info: typeof info === 'string' ? info : JSON.stringify(info) });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Auf das erwartete Ergebnis warten statt fester Pausen (AGENTS.md, Tests)
  const waitFor = async (cond, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await cond()) return true; await sleep(10); } return Boolean(await cond()); };
  const servers = [];

  // Chat-Nachricht wie von Twitch (channel.chat.message). user: Login; mod/broadcaster setzen die Abzeichen.
  let nextId = 1;
  function chatEvent(text, opts = {}) {
    const login = opts.user || 'zuschauer';
    const id = opts.id || (opts.broadcaster ? BROADCASTER.id : `2${String(login.length).padStart(3, '0')}${[...login].reduce((a, c) => a + c.charCodeAt(0), 0)}`);
    const badges = [...(opts.mod ? [{ set_id: 'moderator', id: '1', info: '' }] : []), ...(opts.broadcaster ? [{ set_id: 'broadcaster', id: '1', info: '' }] : [])];
    return {
      broadcaster_user_id: BROADCASTER.id, broadcaster_user_login: BROADCASTER.login, broadcaster_user_name: BROADCASTER.login,
      chatter_user_id: id, chatter_user_login: opts.broadcaster ? BROADCASTER.login : login, chatter_user_name: opts.broadcaster ? BROADCASTER.login : login,
      message_id: `nachricht-${nextId++}`, message: { text, fragments: [{ type: 'text', text }] }, badges,
      ...(opts.source ? { source_broadcaster_user_id: opts.source } : {}),
    };
  }

  // Modul anmelden wie in server.js: Routen (widget, dann admin), EventSub (Schritte nach dem Welcome, Empfänger).
  // extra: weitere Module davor (z. B. eines, das ein Ereignis auslöst), in dieser Reihenfolge.
  async function mount(mod, extra = []) {
    const features = {};
    const host = createModuleHost({
      events,
      onSwitchable: (key, { name, offText }) => state.addModule(key, name, offText),
      onChatFeature: (key, f) => { features[key] = f; },
    });
    for (const m of [...extra, mod]) host.add(m);
    const welcome = [], handlers = {};
    const registry = {
      afterWelcome: (owner, fn) => welcome.push(fn),
      on: (type, owner, fn) => { (handlers[type] = handlers[type] || []).push(fn); },
    };
    host.mountEventSub(registry, 'welcome');
    host.mountEventSub(registry, 'handlers');
    const app = express();
    host.mountRoutes(app, 'widget');
    host.mountRoutes(app, 'admin');
    const server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    servers.push(server);
    const port = server.address().port;

    function request(method, p, body, headers = {}) {
      return new Promise((ok, fail) => {
        const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
        const req = http.request({ host: '127.0.0.1', port, path: p, method, agent: false,
          headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } }, r => {
          let d = ''; r.setEncoding('utf8'); r.on('data', x => { d += x; });
          r.on('end', () => { let json = null; try { json = JSON.parse(d); } catch { /* kein JSON */ } ok({ status: r.statusCode, body: d, json, headers: r.headers }); });
        });
        req.on('error', fail);
        if (data) req.write(data);
        req.end();
      });
    }

    // Ereignisstrom (SSE): sammelt { event, data } bis close()
    function sse(p, headers = {}) {
      const got = [];
      let status = null, ended = false;
      const req = http.get({ host: '127.0.0.1', port, path: p, headers, agent: false }, r => {
        status = r.statusCode;
        let buf = ''; r.setEncoding('utf8');
        r.on('data', x => {
          buf += x;
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = /^event: (.*)$/m.exec(block), data = /^data: (.*)$/m.exec(block);
            if (ev) { let parsed = data ? data[1] : null; try { parsed = JSON.parse(parsed); } catch { /* Text */ } got.push({ event: ev[1], data: parsed }); }
          }
        });
        r.on('end', () => { ended = true; });   // der Server hat die Verbindung beendet
      });
      req.on('error', () => {});
      return { events: got, status: () => status, ended: () => ended, of: name => got.filter(e => e.event === name).map(e => e.data), close: () => req.destroy() };
    }

    // EventSub-Nachricht an die Empfänger, der Reihe nach wie core/eventsub.js; Fehler eines Empfängers wie dort nur im Log
    async function eventsub(type, event, messageId = `eventsub-${nextId++}`) {
      const msg = { metadata: { message_id: messageId, message_type: 'notification', subscription_type: type }, payload: { event } };
      for (const fn of handlers[type] || []) {
        try { await fn(event, msg); } catch (err) { console.error(`[Test] Fehler bei ${type}: ${err.message}`); }
      }
    }

    // Wie server.js: erst die Empfänger von channel.chat.message, danach die Chat-Befehle der Module
    async function chat(text, opts = {}) {
      const evt = chatEvent(text, opts);
      await eventsub('channel.chat.message', evt);
      return host.handleChat(evt, { isMod: ctx.isMod });
    }

    return {
      host, app, port, features,
      get: (p, headers) => request('GET', p, undefined, headers),
      post: (p, body, headers) => request('POST', p, body, headers),
      sse, eventsub, chat, chatEvent,
      welcome: async (sessionId = 'sitzung') => { for (const fn of welcome) await fn(sessionId); },
      console: line => { const parts = line.trim().split(/\s+/); return host.handleConsole(parts[0].toLowerCase(), parts); },
    };
  }

  // Ergebnis ausgeben, Server schließen und aufräumen, ohne den Prozess zu beenden (Test „Prozess endet nach stop() von selbst“)
  function finish() {
    for (const s of servers) s.close();
    console.log = console.warn = console.error = console.info = realLog;
    for (const x of results) realLog(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : `  -> ${x.info}`}`);
    process.chdir(os.tmpdir());
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* egal */ }
    return results.length > 0 && results.every(x => x.ok);
  }

  async function done() {
    process.exit(finish() ? 0 : 1);
  }

  return {
    work, ctx, state, events, calls, logs, tokens, BROADCASTER,
    reply: (method, re, fn) => { replies.unshift({ method, re, fn: typeof fn === 'function' ? fn : () => fn }); },
    setChatOk: v => { chatOk = v; },
    setLive: v => { live = v; },
    readJson: f => JSON.parse(fs.readFileSync(path.join(work, f), 'utf8')),
    writeJson: (f, v) => fs.writeFileSync(path.join(work, f), JSON.stringify(v)),
    logsSince: n => logs.slice(n),
    check, waitFor, sleep, mount, chatEvent, done, finish,
  };
}

module.exports = { createHarness, BROADCASTER };
