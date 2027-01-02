// Modul Webkonsole ohne Gesamtserver (Issue #157, Schritt 2; ADR 0018, Spec webkonsole.md): Basismodul, /status mit und ohne
// Anmeldung, Seite nur aus public/admin, Übersicht mit den Beiträgen der Module, Live-Log, Fehlerprotokoll, Modul-Schalter, Absender
// je Chat-Funktion, Token-Ausgabe an Widgets, Beenden und Neustart (process.exit ist im Test eine Attrappe). Schutz von /api/admin und Log selbst sind Kern
// (core/http.js, core/log.js) und hier Attrappen; den ganzen Weg prüft test/admin-test.js.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createAdminModule, ADMIN_PAGE_PATH } = require('../../modules/admin');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const now = Date.now();
  let tokens = { broadcaster_id: '1000', broadcaster_name: 'kanal', expires_at: now + 3600 * 1000 };
  const senders = { bdu: 'bot' };
  const logClients = new Set();
  const switched = [];
  h.events.on('module.switched', 'test', p => switched.push(p));
  let beforeExit = 0, host = null, tokenOutput = false, saveFails = false;
  const ctx = {
    server: { version: '9.9.9', port: '3000', startedAt: new Date(now).toISOString(), supervised: false, haConfigured: true },
    access: {
      adminPageGuard: (p, csp) => (req, res, next) => { res.set('Content-Security-Policy', csp); next(); },
      requireAdminWrite: h.ctx.requireAdminWrite, corsAllowAll: false, allowedOrigins: new Set(['http://absolute', 'null']),
    },
    adminJsonLimit: '16kb',
    log: { buffer: [{ id: 1, level: 'log', text: 'erste Zeile' }, { id: 2, level: 'warn', text: 'zweite Zeile' }], clients: logClients,
      errorLog: [{ id: 2, text: 'alt' }, { id: 5, text: 'neu' }], writeEntry: (res, e) => res.write(`id: ${e.id}\nevent: log\ndata: ${JSON.stringify(e)}\n\n`) },
    errorLogMax: 50,
    state: h.state,
    chat: {
      botFeatures: () => Object.keys(senders).filter(k => senders[k] === 'bot'),
      chatSenderList: () => Object.entries(senders).map(([feature, sender]) => ({ feature, sender })),
      hasFeature: f => Object.hasOwn(senders, f),
      setChatSender: (f, s) => { const changed = senders[f] !== s; senders[f] = s; return changed; },
    },
    chatSenderValues: ['bot', 'broadcaster'],
    auth: { loadTokens: () => tokens, loadBotConfig: () => ({ bot_id: '99', bot_login: 'derbdu' }), twitchApi: { stats: () => ({ queued: 0, last_minute: 3 }) },
      tokenOutputEnabled: () => tokenOutput,
      setTokenOutput: on => { if (saveFails) throw new Error('Platte voll'); const changed = tokenOutput !== on; tokenOutput = on; return changed; } },
    eventsubConnected: () => true,
    unhandledErrors: () => 0,
    clock: { current: () => ({ offsetMs: 1500, measuredAt: new Date(now).toISOString() }), level: ms => (Math.abs(ms) > 3000 ? 'warn' : 'ok') },
    parts: { statusFields: () => host.statusFields(), overviewFields: () => host.overviewFields(), overview: () => host.overview() },
    beforeExit: () => { beforeExit++; },
  };
  const probe = { name: 'probe', switchable: { name: 'Probe', offText: 'macht nichts' },
    statusFields: () => ({ probe_status: 1 }), overviewFields: () => ({ probe_field: 2 }), overview: () => ({ teil: 3 }) };
  const mod = createAdminModule(ctx);
  const a = await h.mount(mod, [probe]);
  host = a.host;
  check('A1 Basismodul, nicht abschaltbar', mod.role === 'basis' && !mod.switchable && a.host.roles().admin === 'basis' && !h.state.hasModule('admin'));

  let r = await a.get('/status');
  check('A2 /status angemeldet: Anmeldung, Laufzeit, Felder der Module, Version', r.status === 200 && r.json.authenticated === true && r.json.broadcaster_id === '1000'
    && r.json.token_valid === true && r.json.expires_in_minutes >= 59 && r.json.auto_refresh === true && r.json.eventsub_connected === true
    && JSON.stringify(r.json.allowed_origins) === '["http://absolute","null"]' && r.json.modules.probe === true && r.json.bot_configured === true && r.json.bot_login === 'derbdu'
    && JSON.stringify(r.json.bot_features) === '["bdu"]' && r.json.probe_status === 1 && r.json.pid === process.pid && r.json.version === '9.9.9' && !('probe_field' in r.json), r.json);
  tokens = null;
  r = await a.get('/status');
  check('A3 /status ohne Anmeldung: Hinweis, PID, Start, Version, sonst nichts', JSON.stringify(Object.keys(r.json)) === '["authenticated","message","pid","started_at","version"]'
    && r.json.authenticated === false && r.json.version === '9.9.9', r.json);
  tokens = { broadcaster_id: '1000', broadcaster_name: 'kanal', expires_at: now + 3600 * 1000 };

  // ── Seite: nur public/admin, mit CSP, Groß-/Kleinschreibung egal ──
  const page = await a.get(`${ADMIN_PAGE_PATH}/`);
  const lower = await a.get('/twitchcompanionadmin/admin.js');
  const escape = await a.get(`${ADMIN_PAGE_PATH}/..%2f..%2fserver.js`);
  const dot = await a.get(`${ADMIN_PAGE_PATH}/.env`);
  check('A4 Seite mit CSP; Klein geschrieben gleich; kein Weg aus dem Ordner, keine Punktdateien', page.status === 200 && /<html/i.test(page.body)
    && page.headers['content-security-policy'].includes("frame-ancestors 'none'") && lower.status === 200 && escape.status !== 200 && !escape.body.includes('createModuleHost')
    && dot.status === 404, [page.status, lower.status, escape.status, dot.status]);

  // ── Übersicht ──
  const o = (await a.get('/api/admin/overview')).json;
  check('A5 Übersicht: ohne broadcaster_id und Herkünfte; Version, Port als Zahl, Takt, Neustart, Webhook, Kategorie, Fehler, Twitch-API, Uhr, Absender',
    !('broadcaster_id' in o) && !('allowed_origins' in o) && o.authenticated === true && o.version === '9.9.9' && o.port === 3000 && o.poll_ms === 5000
    && o.can_restart === false && o.ha_webhook_configured === true && o.category === null && o.unhandled_errors === 0 && o.twitch_api.last_minute === 3
    && JSON.stringify(o.clock) === JSON.stringify({ offset_ms: 1500, measured_at: new Date(now).toISOString(), level: 'ok' })
    && JSON.stringify(o.chat_senders) === '[{"feature":"bdu","sender":"bot"}]', o);
  check('A6 Übersicht sammelt die Module ein: statusFields, overviewFields, overview unter dem Namen', o.probe_status === 1 && o.probe_field === 2
    && JSON.stringify(o.probe) === '{"teil":3}' && o.modules.probe === true, o);

  // ── Live-Log und Fehlerprotokoll ──
  const live = a.sse('/api/admin/log/stream');
  await waitFor(() => live.of('log').length === 2 && logClients.size === 1);
  check('A7 Live-Log: hello mit PID, danach der Puffer; Verbindung gemeldet', live.of('hello')[0].pid === process.pid && live.of('log').map(e => e.text).join() === 'erste Zeile,zweite Zeile'
    && logClients.size === 1, live.events);
  live.close();
  await waitFor(() => logClients.size === 0);
  check('A8 Live-Log getrennt: abgemeldet', logClients.size === 0);
  r = await a.get('/api/admin/log/errors');
  check('A9 Fehlerprotokoll: neueste zuerst, mit Grenze', JSON.stringify(r.json) === JSON.stringify({ entries: [{ id: 5, text: 'neu' }, { id: 2, text: 'alt' }], limit: 50 }), r.json);

  // ── Modul-Schalter und Absender ──
  const m1 = await a.post('/api/admin/modules', { module: 'admin', enabled: false });
  const m2 = await a.post('/api/admin/modules', { module: 'probe', enabled: 'nein' });
  const m3 = await a.post('/api/admin/modules', { module: 'probe', enabled: false }, { 'x-test-nur-lesen': '1' });
  r = await a.post('/api/admin/modules', { module: 'probe', enabled: false });
  check('A10 Modul-Schalter: unbekannt (auch Basismodul) 400, kein Wahrheitswert 400, nur lesen 403; aus mit Ereignis', m1.status === 400 && m2.status === 400 && m3.status === 403
    && r.status === 200 && r.json.changed === true && r.json.modules.probe === false && h.state.isEnabled('probe') === false
    && JSON.stringify(switched) === '[{"key":"probe","on":false,"changed":true}]', [m1.status, m2.status, m3.status, r.body]);
  const s1 = await a.post('/api/admin/chat/sender', { feature: 'raid', sender: 'bot' });
  const s2 = await a.post('/api/admin/chat/sender', { feature: 'bdu', sender: 'kanal' });
  const s3 = await a.post('/api/admin/chat/sender', { feature: 'bdu', sender: 'broadcaster' }, { 'x-test-nur-lesen': '1' });
  r = await a.post('/api/admin/chat/sender', { feature: 'bdu', sender: 'broadcaster' });
  check('A11 Absender: unbekannte Funktion 400, ungültiger Absender 400, nur lesen 403; umgestellt', s1.status === 400 && s2.status === 400 && s3.status === 403
    && r.status === 200 && r.json.changed === true && JSON.stringify(r.json.chat_senders) === '[{"feature":"bdu","sender":"broadcaster"}]', [s1.status, s2.status, s3.status, r.body]);

  // ── Token-Ausgabe an Widgets (ADR 0029) ──
  const TOKEN_OUTPUT = '/api/admin/token-output';
  const t1 = await a.post(TOKEN_OUTPUT, { enabled: 'true' });
  const t2 = await a.post(TOKEN_OUTPUT, { enabled: true }, { 'x-test-nur-lesen': '1' });
  saveFails = true;
  const t3 = await a.post(TOKEN_OUTPUT, { enabled: true });
  saveFails = false;
  const stillOff = tokenOutput === false;
  r = await a.post(TOKEN_OUTPUT, { enabled: true });
  const inOverview = (await a.get('/api/admin/overview')).json.token_output, inStatus = 'token_output' in (await a.get('/status')).json;
  check('A14 Token-Ausgabe: kein Wahrheitswert 400, nur lesen 403, Schreibfehler 500 ohne Umschalten; umgestellt, in der Übersicht, nicht in /status',
    t1.status === 400 && t2.status === 403 && t3.status === 500 && stillOff && JSON.stringify(r.json) === '{"ok":true,"changed":true,"token_output":{"enabled":true}}'
    && JSON.stringify(inOverview) === '{"enabled":true}' && !inStatus, [t1.status, t2.status, t3.status, r.body, inOverview, inStatus]);

  // ── Neustart und Beenden: process.exit nur als Attrappe ──
  const restart = await a.post('/api/admin/server/restart');
  check('A12 Neustart ohne AuthServer.cmd: 409, nichts beendet', restart.status === 409 && beforeExit === 0, restart.body);
  const exits = [];
  const realExit = process.exit;
  process.exit = code => { exits.push(code); };
  const ro = await a.post('/api/admin/server/shutdown', undefined, { 'x-test-nur-lesen': '1' });
  const stop = await a.post('/api/admin/server/shutdown');
  const twice = await a.post('/api/admin/server/shutdown');
  await waitFor(() => exits.length === 1, 2000);   // echte Frist: 300 ms für die Antwort an die Seite
  process.exit = realExit;
  check('A13 Beenden: nur lesen 403; Antwort mit PID, Dienste geordnet beendet, Exit-Code 0 nach der Antwort; zweites Mal 409', ro.status === 403
    && stop.status === 200 && stop.json.ok === true && stop.json.pid === process.pid && beforeExit === 1 && JSON.stringify(exits) === '[0]' && twice.status === 409
    && h.logs.includes(`[Webkonsole] Server wird beendet (PID ${process.pid}).`), [ro.status, stop.body, beforeExit, exits, twice.status]);
  await h.done();
})();
