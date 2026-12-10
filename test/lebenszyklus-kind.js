// Kindprozess für test/lebenszyklus-test.js (Issue #157, Schritt 4; ADR 0027, Abschnitt 7): Die Module mit Ereignisströmen
// (Intro-Topics, BdU-Chat, Chat-Brücke, Webkonsole) und der Statistik-Dienst laufen mit offenen Verbindungen. Nach stop() muss der
// Prozess von selbst enden. Deshalb hier kein process.exit: Läuft danach noch ein Takt oder eine Verbindung, bleibt der Prozess
// stehen, und der Elterntest meldet das.
'use strict';
const { createHarness } = require('./modul-hilfe');
const { createStatsService } = require('../core/stats');
const { writeJsonAtomic, writeTextAtomic } = require('../core/store');
const { createLog } = require('../core/log');
const { createTopicsModule } = require('../modules/topics');
const { createBduModule } = require('../modules/bdu');
const { createChatBridgeModule } = require('../modules/chat-bridge');
const { createAdminModule } = require('../modules/admin');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const config = require('../core/config');   // nach createHarness: Arbeitsverzeichnis des Tests
  const stats = createStatsService({ config: { ...config, STATS_ENABLED: true }, writeJson: writeJsonAtomic, writeText: writeTextAtomic,
    isPrivate: () => false, anonName: 'anonymer Schlaumeier' });
  // Echtes Live-Log (core/log.js, ohne installConsole). Früherer Fehler (Neustart aus der Webkonsole, 10.12.2026): Das HTTP-Protokoll
  // schrieb seine Zeile „GET /api/admin/log/stream -> 200“ auch an die eben beendete Live-Log-Verbindung, „write after end“ beendete
  // den Prozess mit Exit 1 statt 75. Die Attrappe „protokoll“ unten schreibt wie das HTTP-Protokoll beim Ende jeder Antwort eine Zeile.
  const log = createLog({ redactions: [], redactedText: '<…>', privateAddressText: '<…>', bufferLines: 50, maxChars: 500,
    errorLogFile: 'error_log.json', errorLogMax: 10, writeJson: writeJsonAtomic });
  const logClients = log.clients;
  let nextLine = 1;
  const protokoll = { name: 'protokoll', middleware: (req, res, next) => {
    res.on('finish', () => { for (const r of logClients) log.writeEntry(r, { id: nextLine++, level: 'info', text: `[HTTP] ${req.method} ${req.path} -> ${res.statusCode}` }); });
    next();
  } };
  let host = null;
  const admin = createAdminModule({
    server: { version: '0.0.0-test', port: '0', startedAt: new Date().toISOString(), supervised: false, haConfigured: false },
    access: { adminPageGuard: () => (req, res, next) => next(), requireAdminWrite: h.ctx.requireAdminWrite, corsAllowAll: false, allowedOrigins: new Set() },
    adminJsonLimit: '1kb',
    log,
    errorLogMax: 10, state: h.state,
    chat: { botFeatures: () => [], chatSenderList: () => [], hasFeature: () => false, setChatSender: () => false },
    chatSenderValues: ['bot', 'broadcaster'],
    auth: { loadTokens: () => null, loadBotConfig: () => null, twitchApi: { stats: () => ({}) } },
    eventsubConnected: () => false, unhandledErrors: () => 0, clock: null,
    parts: { statusFields: () => host.statusFields(), overviewFields: () => host.overviewFields(), overview: () => host.overview() },
    beforeExit: () => {},
  });
  const topics = createTopicsModule({ ...h.ctx, effects: { schedule: () => {} }, deckPath: '/api/deck' });
  const a = await h.mount(admin, [protokoll, topics, createBduModule(h.ctx), createChatBridgeModule(h.ctx)]);
  host = a.host;
  host.start();
  stats.start();

  const streams = {
    topics: a.sse('/api/topics/stream'),
    bdu: a.sse('/api/bdu/stream'),
    chat: a.sse('/api/chat/stream?client=probe&commands=!probe'),
    log: a.sse('/api/admin/log/stream'),
  };
  const opened = await waitFor(() => streams.topics.of('state').length && streams.bdu.of('hello').length && streams.chat.of('hello').length && streams.log.of('hello').length);
  check('L1 Vier Ereignisströme offen (Topics, BdU, Chat-Brücke, Live-Log)', opened && logClients.size === 1 && host.overview().topics.clients === 1
    && host.statusFields().bdu_widget_connected === true && host.overviewFields().chat_bridge.clients.length === 1,
    Object.fromEntries(Object.entries(streams).map(([k, s]) => [k, s.status()])));

  host.stop();
  stats.stop();
  // Gleich danach senden die Module noch etwas, bevor die Verbindungen ganz zu sind (wie ein Ereignis während des Beendens)
  h.events.emit('stream.new');                                                          // Topics: neuer Stand an alle
  h.events.emit('privacy.changed', { userId: '1', login: 'x', name: 'x', on: false });  // Chat-Brücke: Ereignis an alle
  await a.chat('!BdU Funkspruch beim Beenden', { user: 'anna' });                      // BdU: Anfrage an das Widget
  const closed = await waitFor(() => Object.values(streams).every(s => s.ended()));
  check('L2 stop(): Der Server beendet alle Verbindungen, die Module zählen keine mehr', closed && logClients.size === 0 && host.overview().topics.clients === 0
    && host.statusFields().bdu_widget_connected === false && host.overviewFields().chat_bridge.clients.length === 0,
    Object.fromEntries(Object.entries(streams).map(([k, s]) => [k, s.ended()])));

  process.exitCode = h.finish() ? 0 : 1;
  console.log('ENDE-ERREICHT');   // ab hier darf nichts mehr laufen
})();
