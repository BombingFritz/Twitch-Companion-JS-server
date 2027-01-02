const express = require('express');
const axios = require('axios');
const http = require('http');
const WebSocket = require('ws');
// Kern (ADR 0027): Konfiguration, Speichern, Log, HTTP-Zugriffsschutz
const config = require('./core/config');
const { writeJsonAtomic, writeTextAtomic, appendTextFile } = require('./core/store');
const { createLog, redactedValues } = require('./core/log');
const { createAccess } = require('./core/http');
const { createAuth } = require('./core/auth');
const { createChat } = require('./core/chat');
const { createModuleHost } = require('./core/modules');
const { createConsole, CORE_COMMANDS } = require('./core/console');
const { createEvents } = require('./core/events');
const { createState } = require('./core/state');
const { createRejectionGuard } = require('./core/guard');
const { createEventSub } = require('./core/eventsub');
const { createClock } = require('./core/clock');
const { createStatsService } = require('./core/stats');
const { createEffects } = require('./core/effects');
const { createPrivacyNames } = require('./core/privacy-names');
const { createStreamLog } = require('./core/stream-log');
const { createChannel, isModOrBroadcaster } = require('./core/channel');
const { createStart } = require('./core/start');
const { formatDateDe } = require('./lib/format');
// Module (ADR 0027): melden Endpunkte, Konsolenbefehle und ihren Teil der Webkonsole über core/modules.js an
const { createTopicsModule } = require('./modules/topics');
const { createSubgoalModule } = require('./modules/subgoal');
const { createBduModule, BDU_QUESTION_LOG } = require('./modules/bdu');
const { createUboatModule } = require('./modules/uboat');
const { createWhitelistModule } = require('./modules/whitelist');
const { createPrivacyModule, PRIVACY_ANON_NAME } = require('./modules/privacy');
const { createKarteiModule } = require('./modules/kartei');
const { createPredictionsModule } = require('./modules/predictions');
const { createEffectsModule } = require('./modules/effects');
const { createChatBridgeModule } = require('./modules/chat-bridge');
const { createRaidModule } = require('./modules/raid');
const { createStatsModule } = require('./modules/stats');
const { createAdminModule, ADMIN_PAGE_PATH } = require('./modules/admin');
const { createClientsModule } = require('./modules/clients');
const { createDeckModule, DECK_PATH } = require('./modules/deck');
const { isCountedChatter } = require('./lib/stats');

const app = express();
const {
  SERVER_STARTED_AT,
  APP_VERSION,
  CLIENT_SECRET,
  PORT,
  HA_WEBHOOK_URL,
  CORS_ORIGINS,
  UBOAT_SAVES_DIR,
  STREAM_KARTEI_REPO,
  STREAM_KARTEI_TOKEN,
  ERROR_LOG_MAX_ENTRIES,
} = config;

// Laufzeitdateien und Konstanten stehen in core/config.js (Kern) bzw. in den Modulen; Übersicht in docs/DATENKATALOG.md.
// Reihenfolge der Anzeige der Modul-Schalter (Konsole, Webkonsole, modules.json); Namen und Hinweise melden die Module (switchable)
const MODULE_ORDER = ['bdu', 'uboat', 'topics', 'kartei'];
// Reihenfolge der Chat-Funktionen (bot sender, Webkonsole, chat_senders.json, Startzeile „Bot-Account: …“); Namen und Vorgaben
// melden die Module (chatFeatures)
const CHAT_FEATURE_ORDER = ['bdu', 'uboat', 'raid', 'whitelist', 'raidstats', 'privacy', 'prediction', 'poll', 'rimworld', 'coinflip'];
const { CHAT_SENDER_VALUES, ADMIN_JSON_LIMIT } = config;
// Chat-Befehle, die server.js selbst beantwortet: keine mehr (seit !raidstats in modules/raid). Der Modul-Host sperrt sie für
// Module, die Chat-Brücke gibt sie nicht weiter; die Befehle der Module kommen über moduleHost.chatCommandNames() dazu.
const SERVER_CHAT_COMMANDS = [];

// ═══════════════════════════════════════════════════════════════════
// STATISTIK UND LIVE-LOG (ADR 0019, ADR 0018); Log-Kern in core/log.js
// ═══════════════════════════════════════════════════════════════════

// Interner Ereignisbus (core/events.js): Erzeuger rufen events.emit, Module hören über ihr "on"; Katalog in ARCHITEKTUR.md
const events = createEvents();

// Gemeinsamer Stand (core/state.js): Modul-Schalter, Kategorie, !privat-Liste, Stream live
const state = createState({
  config,
  order: MODULE_ORDER,
  events,
  writeJson: writeJsonAtomic,
  isLive: () => stats.session.snapshot().status === 'live',   // stats entsteht erst danach, weil es die !privat-Liste braucht
});
const { isPrivateUser } = state;

// Statistik als Kerndienst (core/stats.js): Zähler, Stream-Ablauf samt stream_stats.json, Berichte.
// Vor dem Umhüllen von console, zählt die Fehler mit.
const stats = createStatsService({
  config,
  writeJson: writeJsonAtomic,
  writeText: writeTextAtomic,
  isPrivate: isPrivateUser,
  anonName: PRIVACY_ANON_NAME,
});
const { session: streamSession } = stats;   // Übergang: Kategorie der Stream-Session und Abschluss beim Beenden (server.js)

// Live-Log, Bereinigung, Fehlerprotokoll und logIfChanged (core/log.js); Fehler zählen in der Statistik mit.
// Achtung: logIfChanged gibt es erst ab hier (const, keine hochgezogene Funktion mehr). Code, der beim Laden
// weiter oben läuft, nutzt console.* direkt; Konsolenausgaben davor erscheinen nicht im Live-Log (wie bisher).
const log = createLog({
  redactions: redactedValues({ secrets: [CLIENT_SECRET, STREAM_KARTEI_TOKEN], webhookUrl: HA_WEBHOOK_URL, loopbackHostnames: config.LOOPBACK_HOSTNAMES }),
  redactedText: config.LOG_REDACTED,
  privateAddressText: config.LOG_PRIVATE_ADDRESS,
  bufferLines: config.ADMIN_LOG_BUFFER_LINES,
  maxChars: config.ADMIN_LOG_MAX_CHARS,
  errorLogFile: config.ERROR_LOG_FILE,
  errorLogMax: ERROR_LOG_MAX_ENTRIES,
  writeJson: writeJsonAtomic,
  onError: () => stats.count('errors'),
});
log.installConsole();
const { logIfChanged } = log;

// Unbehandelte asynchrone Fehler (core/guard.js, ADR 0027, Nachtrag, Abschnitt 10): loggen und zählen statt beenden
const rejectionGuard = createRejectionGuard({ sanitize: log.sanitize });
rejectionGuard.install();

// HTTP-Protokoll und Zugriffsschutz (core/http.js, ADR 0013): Herkunft, CORS, no-store, nur lokale Aufrufe.
// Welche erfolgreichen Abrufe still bleiben, melden die Module an (Haken quiet).
const access = createAccess({
  port: PORT,
  corsOrigins: CORS_ORIGINS,
  defaultOrigins: config.DEFAULT_CORS_ORIGINS,
  loopbackAddresses: config.LOOPBACK_ADDRESSES,
  loopbackHostnames: config.LOOPBACK_HOSTNAMES,
  logIfChanged,
});
app.use(access.requestLogger((req, res) => moduleHost.isQuiet(req, res, serverConsole.httpDebug())));
access.install(app);
const { isLocalWidgetRequest, requireAdminWrite } = access;

// ═══════════════════════════════════════════════════════════════════
// TOKENS, LOGIN, BOT-FREIGABE, TWITCH-ZUGRIFF (core/auth.js; ADR 0013, 0017, 0024, 0027)
// ═══════════════════════════════════════════════════════════════════

const auth = createAuth({
  config,
  http: axios,
  writeJson: writeJsonAtomic,
  logIfChanged,
  access,
  // Nach dem Broadcaster-Login: 'broadcaster.login' (z. B. dürfen Abstimmungen wieder bei Twitch starten, Teil C); EventSub verbinden, falls nötig
  onBroadcasterLogin: () => {
    events.emit('broadcaster.login');
    if (!eventsub.hasConnection()) eventsub.connect();
  },
  onBotAuthorized: () => chat.clearBotLastError(),
  botFeatureLabels: () => chat.botFeatureLabels(),
});
const { twitchApi, loadTokens, getValidAccessToken, loadBotConfig } = auth;

// Chat-Versand und Absender je Chat-Funktion (core/chat.js; ADR 0017, 0027): die Funktionen und Vorgaben kommen von hier
const chat = createChat({
  config,
  order: CHAT_FEATURE_ORDER,
  auth,
  onBotMessageSent: () => stats.count('bot_messages'),
});
const { sendChatMessage, sendShoutout, botFeatureLabels } = chat;

// Ergebniszeilen für Wette und Abstimmung (Schalter, chat_results.json): modules/predictions

// Raid-Statistik (raids.json, ADR 0012): Modul modules/raid (ADR 0027)

// Whitelist (ADR 0015): Modul modules/whitelist (ADR 0027)

// ═══════════════════════════════════════════════════════════════════
// MODULE (ADR 0027) – Anmeldung über core/modules.js; Topics ist das erste umgezogene Modul.
// Modul-Schalter (modules.json) und Umschalten liegen in core/state.js.
// ═══════════════════════════════════════════════════════════════════

// builtInCommands: die Konsolenbefehle des Kerns (core/console.js)
// onSwitchable, onChatFeature: Schalter und Chat-Funktionen der Module (Haken switchable, chatFeatures) an Stand und Chat-Versand
const moduleHost = createModuleHost({
  events,
  builtInCommands: CORE_COMMANDS,
  builtInChatCommands: SERVER_CHAT_COMMANDS,
  onSwitchable: (key, { name, offText }) => state.addModule(key, name, offText),
  onChatFeature: (key, feature) => chat.addFeature(key, feature),
});

// Effekte als Kerndienst (core/effects.js): Bündeln, Warteschlange, Effekt-Modus, events.json, Home Assistant.
// Nach dem Modul-Host, weil stille Effekte im Testmodus eines Moduls sichtbar werden (silentEffectsVisible).
const effects = createEffects({
  config,
  http: axios,
  webhookUrl: HA_WEBHOOK_URL,
  writeJson: writeJsonAtomic,
  stats,
  logIfChanged,
  // Still und Text der Logzeile je Effekttyp melden die Module an (Haken effectTypes); unbekannte Typen: Metadaten als Text
  silentTypes: { has: type => moduleHost.isSilentEffect(type) },
  silentVisible: moduleHost.silentEffectsVisible,
  describe: (type, meta, count) => moduleHost.describeEffect(type, meta, count) ?? JSON.stringify(meta),
});

// EventSub-Verbindung (core/eventsub.js); hier schon erzeugt, damit Module createSubscription direkt bekommen.
// Verbunden wird erst beim Start (eventsub.connect()), Abos und Empfänger meldet der Abschnitt EVENTSUB unten an.
// Zeitversatz der PC-Uhr gegenüber Twitch (core/clock.js, Issue #77): misst an der Twitch-Zeit jeder EventSub-Nachricht
const clock = createClock({ config });
const eventsub = createEventSub({ config, WebSocket, twitchApi, getValidAccessToken, onMessageTime: clock.sample });
// Eigener Kanal (core/channel.js, Issue #157 Schritt 3): Twitch-Kategorie und Chat-Abo. Den Hinweis zur Kategorie und die
// Chat-Befehle liefern die Module über den Modul-Host.
const channel = createChannel({
  state,
  session: streamSession,
  twitch: { twitchApi, getValidAccessToken, loadTokens },
  createSubscription: eventsub.createSubscription,
  categoryNote: moduleHost.categoryNote,
  handleChat: moduleHost.handleChat,
});

// Reihenfolge der Anmeldung = Reihenfolge, in der Routen, Abos, Empfänger, Hilfe und start() eingehängt werden (Issue #157).
// Name und Version der Widgets und Plugins (docs/specs/verbraucher-kennung.md); es hört über den Haken middleware bei allen Anfragen mit
moduleHost.add(createClientsModule({
  sanitize: log.sanitize,
  writeJson: writeJsonAtomic,
  isLocalWidgetRequest,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
}));
moduleHost.add(createTopicsModule({
  state,
  writeJson: writeJsonAtomic,
  effects,
  logIfChanged,
  isLocalWidgetRequest,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
  deckPath: DECK_PATH,   // still im HTTP-Protokoll wie die Topics-Endpunkte (Spec intro-topics.md)
}));
// Stream-Deck-Übersicht GET /api/deck (ADR 0020, Issue #157 Schritt 3)
moduleHost.add(createDeckModule({
  state,
  isLocalWidgetRequest,
  version: APP_VERSION,
}));
// Sub-Goal (ADR 0027, Schritt 3d, Pilot für EventSub-Anmeldung durch Module)
moduleHost.add(createSubgoalModule({
  twitch: { twitchApi, getValidAccessToken, loadTokens },   // nur der Twitch-Zugriff, nicht der ganze Auth-Dienst
  createSubscription: eventsub.createSubscription,
  writeJson: writeJsonAtomic,
  logIfChanged,
}));
// BdU-Chat (ADR 0027, Schritt 4)
moduleHost.add(createBduModule({
  state,
  sendChat: sendChatMessage,
  stats,
  isLocalWidgetRequest,
}));
// Login und Anzeigename der !privat-Zuschauer (core/privacy-names.js): Stream-Kartei blendet aus, UBOAT verknüpft nicht
const privacyNames = createPrivacyNames({
  state,
  twitch: { twitchApi, getValidAccessToken, loadTokens },
  cacheMs: config.PRIVACY_NAMES_CACHE_MS,
  logIfChanged,
});
// UBOAT-Soldbuch (ADR 0027, Schritt 4). Neue Spielstände und Zuordnungen meldet das Modul als 'uboat.crew'.
moduleHost.add(createUboatModule({
  state,
  sendChat: sendChatMessage,
  writeJson: writeJsonAtomic,
  logIfChanged,
  savesDir: UBOAT_SAVES_DIR,
  formatDate: formatDateDe,
  events,
  isPrivateLogin: privacyNames.isPrivateLogin,
}));
// Whitelist (ADR 0015, ADR 0027 Schritt 4); den Merker der Shoutouts dieser Session teilt es mit der Raid-Begrüßung (core/state.js)
moduleHost.add(createWhitelistModule({
  state,
  sendChat: sendChatMessage,
  sendShoutout,
  twitch: { twitchApi, getValidAccessToken },
  writeJson: writeJsonAtomic,
  formatDate: formatDateDe,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
}));
// !privat (ADR 0022, ADR 0027 Schritt 4). Die Liste liegt in core/state.js; wer auf das Umschalten reagiert, hört auf
// 'privacy.changed' (Katalog in docs/ARCHITEKTUR.md): Chat-Brücke (modules/chat-bridge), Namen der !privat-Zuschauer, Stream-Kartei,
// in dieser Reihenfolge wie bisher.
moduleHost.add(createPrivacyModule({
  state,
  events,
  stats,
  sendChat: sendChatMessage,
  isLocalWidgetRequest,
  privacyFile: config.PRIVACY_FILE,
}));
// Chat-Brücke (ADR 0025, ADR 0027 Schritt 4): hier angemeldet, damit sie 'privacy.changed' wie bisher als Erste bekommt.
// Den Endstand einer Abstimmung bekommt sie als 'poll.result' von modules/predictions.
moduleHost.add(createChatBridgeModule({
  state,
  isLocalWidgetRequest,
  version: APP_VERSION,
  loadTokens,
  loadBotConfig,
  sendChat: sendChatMessage,
  senderOf: chat.senderOf,
  excludedChatters: config.STATS_EXCLUDED_CHATTERS,
  isCountedChatter: evt => isCountedChatter(evt, config.STATS_EXCLUDED_CHATTERS),   // Regel der Statistik (lib/stats.js)
  serverCommands: () => [...SERVER_CHAT_COMMANDS, ...moduleHost.chatCommandNames()],
}));
privacyNames.listenTo(events);   // Namen merken bei 'privacy.changed': nach der Chat-Brücke, vor der Stream-Kartei
// Log je Stream neben dem Bericht (core/stream-log.js, Issue #238); ersetzt bei 'privacy.changed' den Namen in den gespeicherten Logs
const streamLog = createStreamLog({
  config,
  log,
  stats,
  writeText: writeTextAtomic,
  appendText: appendTextFile,
  privacyNames,
  anonName: PRIVACY_ANON_NAME,
  personalTexts: [BDU_QUESTION_LOG],
});
streamLog.listenTo(events);
// Stream-Kartei (ADR 0026, ADR 0027 Schritt 4): nach den Empfängern oben, damit 'privacy.changed' in der bisherigen Reihenfolge ankommt
moduleHost.add(createKarteiModule({
  state,
  http: axios,
  repo: STREAM_KARTEI_REPO,
  token: STREAM_KARTEI_TOKEN,
  privacyNames,
  logIfChanged,
  formatDate: formatDateDe,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
  isLocalWidgetRequest,   // POST /api/kartei/rimworld (Stufe 2, #98)
}));
// Wette und Abstimmung (Spec wetten-abstimmungen.md; Teil C der Chat-Brücke), ADR 0027 Schritt 4. Den Endstand einer Abstimmung
// für einen Verbraucher meldet es als 'poll.result'; zustellen kann nur die Chat-Brücke (modules/chat-bridge).
moduleHost.add(createPredictionsModule({
  state,
  events,
  twitch: { twitchApi, getValidAccessToken, loadTokens },
  createSubscription: eventsub.createSubscription,
  sendChat: sendChatMessage,
  senderOf: chat.senderOf,
  writeJson: writeJsonAtomic,
  logIfChanged,
  isLocalWidgetRequest,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
  clockOffset: clock.current,   // Zeitversatz für die Timer der Widgets (core/clock.js, Issue #77)
}));
// Follow-, Sub- und Gift-Effekte und die Bedienteile des Effektdienstes (ADR 0027 Schritt 4); der Dienst selbst ist core/effects.js
moduleHost.add(createEffectsModule({
  effects,
  stats,
  twitch: { getValidAccessToken, loadTokens },
  createSubscription: eventsub.createSubscription,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
}));
// Raid-Begrüßung, Shoutout nach dem Raid, Raid-Statistik und !raidstats (ADR 0012, ADR 0027 Schritt 4). Den Merker der Shoutouts
// teilt es mit der Whitelist (core/state.js).
moduleHost.add(createRaidModule({
  state,
  stats,
  twitch: { twitchApi, getValidAccessToken, loadTokens },
  createSubscription: eventsub.createSubscription,
  sendChat: sendChatMessage,
  sendShoutout,
  writeJson: writeJsonAtomic,
  isMod: isModOrBroadcaster,   // core/channel.js
}));
// Statistik: Bedienteile des Kerndienstes core/stats.js (ADR 0019, 0023, ADR 0027 Schritt 4)
moduleHost.add(createStatsModule({
  stats,
  events,
  twitch: { twitchApi, getValidAccessToken, loadTokens },
  createSubscription: eventsub.createSubscription,
  logIfChanged,
  excludedChatters: config.STATS_EXCLUDED_CHATTERS,
  reportShortSeconds: config.STREAM_REPORT_SHORT_SECONDS,
  requireAdminWrite,
  adminJsonLimit: ADMIN_JSON_LIMIT,
}));
// Webkonsole (ADR 0018, ADR 0027 Schritt 4): sammelt nur ein, was Kern und Module melden (parts)
moduleHost.add(createAdminModule({
  server: { version: APP_VERSION, port: PORT, startedAt: SERVER_STARTED_AT, supervised: config.SERVER_SUPERVISED, haConfigured: Boolean(HA_WEBHOOK_URL) },
  access,
  adminJsonLimit: ADMIN_JSON_LIMIT,
  log,
  errorLogMax: ERROR_LOG_MAX_ENTRIES,
  state,
  chat,
  chatSenderValues: CHAT_SENDER_VALUES,
  auth: { loadTokens, loadBotConfig, twitchApi, tokenOutputEnabled: auth.tokenOutputEnabled, setTokenOutput: auth.setTokenOutput },
  eventsubConnected: () => eventsub.isConnected(),
  unhandledErrors: () => rejectionGuard.stats(),
  clock,
  parts: { statusFields: moduleHost.statusFields, overviewFields: moduleHost.overviewFields, overview: moduleHost.overview },
  beforeExit: () => {
    streamSession.flush();
    moduleHost.stop();   // Timer und Dateibeobachtung der Module beenden (ADR 0027, Abschnitt 7)
    auth.stop();         // Prüftimer der Tokens
    stats.stop();        // Takt der Stream-Session
    clock.stop();        // Messtakt des Zeitversatzes
    effects.stop();      // wartende Einträge in events.json schreiben (Issue #179)
    streamLog.stop();    // Log des Streams ergänzen bzw. ablegen; zuletzt, wegen der Zeilen davor
  },
}));

// ═══════════════════════════════════════════════════════════════════
// ENDPOINTS
// ═══════════════════════════════════════════════════════════════════

// Endpunkte der Module für Widgets, Stream Deck und lokale Verbraucher, in der Reihenfolge der Anmeldung (zuerst die Verbraucher-
// Kennung, die bei allen Endpunkten mithört); danach Login und Token (core/auth.js)
moduleHost.mountRoutes(app, 'widget');
auth.routes(app);   // /login, /login-bot, /callback, /token

// ═══════════════════════════════════════════════════════════════════
// WEBKONSOLE – nur am Streaming-PC (ADR 0018, docs/specs/webkonsole.md)
// ═══════════════════════════════════════════════════════════════════

// Schutz für alles unter /api/admin (core/http.js), vor allen Endpunkten der Module
app.use('/api/admin', access.requireAdminApi);

// Endpunkte der Module für die Webkonsole (Seite, Übersicht, Einstellungen, Beenden und Neustart …)
moduleHost.mountRoutes(app, 'admin');

// ═══════════════════════════════════════════════════════════════════
// EVENTSUB – ANMELDUNG (core/eventsub.js): Verbindung, Keepalive, Wiederverbindung und Entdopplung liegen im Kern
// ═══════════════════════════════════════════════════════════════════

// Nach jedem frischen session_welcome: zuerst Chat-Abo, Kategorie-Abo und Abruf der Kategorie (core/channel.js), dann die
// Schritte der Module in der Reihenfolge ihrer Anmeldung.
channel.mountWelcome(eventsub);
moduleHost.mountEventSub(eventsub, 'welcome');

// Empfänger je Ereignistyp: zuerst die der Module in der Reihenfolge ihrer Anmeldung, danach Chat-Befehle und Kategorie
// (core/channel.js). Über Nachrichten hinweg gilt die Reihenfolge des Eintreffens (core/eventsub.js, Befund B1).
moduleHost.mountEventSub(eventsub, 'handlers');
channel.mountHandlers(eventsub);

// ═══════════════════════════════════════════════════════════════════
// KONSOLE (core/console.js): Befehle der Module und des Kerns (help, http, bot)
// ═══════════════════════════════════════════════════════════════════

const serverConsole = createConsole({
  moduleHost,
  chat,
  chatSenderValues: CHAT_SENDER_VALUES,
  auth,
  clock,
});

// ═══════════════════════════════════════════════════════════════════
// SERVER START (core/start.js): 127.0.0.1 und ::1, Startanzeige mit den Zeilen der Module (startLines), Dienste und Module starten,
// EventSub verbinden, Hilfe der Konsole
// ═══════════════════════════════════════════════════════════════════

createStart({
  app,
  http,
  port: PORT,
  host: config.SERVER_HOST,
  hostV6: config.SERVER_HOST_V6,
  adminPagePath: ADMIN_PAGE_PATH,
  effects,
  access,
  tokenOutputEnabled: auth.tokenOutputEnabled,
  haConfigured: Boolean(HA_WEBHOOK_URL),
  loadBotConfig,
  botFeatureLabels,
  startLines: moduleHost.startLines,
  loadTokens,
  // Zeitversatz alle 10 min (core/clock.js), Prüftimer der Tokens (core/auth.js), Takt der Statistik (core/stats.js),
  // Timer, Lebenszeichen und Dateibeobachtung der Module (ADR 0027, Abschnitt 7), Log je Stream (core/stream-log.js)
  services: [clock, auth, stats, moduleHost, streamLog],
  connect: () => eventsub.connect(),
  printHelp: () => serverConsole.printHelp(),
}).listen();