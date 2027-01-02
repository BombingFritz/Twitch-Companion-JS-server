// Kern: Konfiguration aus der .env und Konstanten des Kerns (ADR 0027), auch der Kerndienste Statistik und Effekte.
// Konstanten eines Moduls stehen in dessen Datei.
'use strict';
require('dotenv').config();
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');

const {
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI,
  PORT = 3000,
  SCOPES,
  HA_WEBHOOK_URL,
  CORS_ORIGINS,
  UBOAT_SAVES_DIR,
  STREAM_KARTEI_REPO,
  STREAM_KARTEI_TOKEN,
} = process.env;

module.exports = {
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI,
  PORT,
  SCOPES,
  HA_WEBHOOK_URL,
  CORS_ORIGINS,
  UBOAT_SAVES_DIR,
  STREAM_KARTEI_REPO,
  STREAM_KARTEI_TOKEN,

  APP_VERSION: require('../package.json').version,
  SERVER_STARTED_AT: new Date().toISOString(),   // für /status und Startanzeige (welcher Prozess antwortet?)

  // Zugriffsschutz (ADR 0013). Standard-Herkünfte für Widgets, wenn CORS_ORIGINS in der .env leer ist:
  // 'http://absolute' = OBS-Browser-Source mit "Lokale Datei", 'null' = Datei per file:// geöffnet.
  DEFAULT_CORS_ORIGINS: ['http://absolute', 'null'],
  LOOPBACK_ADDRESSES: ['127.0.0.1', '::1', '::ffff:127.0.0.1'],   // /token nur von diesem Rechner
  LOOPBACK_HOSTNAMES: ['localhost', '127.0.0.1', '[::1]'],        // erlaubte Host-Header für /token

  // Erreichbarkeit (Nutzer, 14.11.2026; ADR 0013, Nachtrag): nur auf diesem PC. Home Assistant bekommt nur Webhooks und fragt
  // nicht ab. IPv6-Loopback zusätzlich, weil manche Programme „localhost“ als ::1 auflösen. LAN später nur mit Schlüssel (#57).
  // Bis Issue #157 (Schritt 3) in server.js; genutzt von core/start.js.
  SERVER_HOST: '127.0.0.1',
  SERVER_HOST_V6: '::1',
  SERVER_SUPERVISED: process.env.TWITCH_COMPANION_SUPERVISED === '1',   // gesetzt von AuthServer.cmd (Neustart aus der Webkonsole)
  ADMIN_JSON_LIMIT: '1kb',                    // Aktionen der Webkonsole und lokaler Verbraucher senden nur kurze JSON-Objekte

  // Login, Tokens und Bot (ADR 0013, 0017, 0024)
  TOKEN_FILE: './tokens.json',
  TOKEN_OUTPUT_FILE: './token_output.json',   // Notschalter: /token gibt den Token an Widgets aus (ADR 0029), Vorgabe aus
  BOT_FILE: './bot.json',                     // nur ID und Name des Bots, keine Tokens
  BOT_SCOPES: 'user:bot user:write:chat',     // Freigabe durch das Bot-Konto über /login-bot
  LOGIN_STATE_TTL_MS: 10 * 60 * 1000,         // so lange gilt ein über /login oder /login-bot begonnener Login (state)
  APP_TOKEN_REFRESH_MARGIN_MS: 5 * 60 * 1000, // App-Access-Token so lange vor Ablauf neu holen
  TOKEN_REFRESH_BUFFER_MS: 5 * 60 * 1000,     // so kurz vor Ablauf erneuert eine Anfrage den Token selbst
  TOKEN_PROACTIVE_REFRESH_MS: 10 * 60 * 1000, // so lange vor Ablauf erneuert der Server den Token von sich aus
  TOKEN_PROACTIVE_RETRY_MS: 10 * 60 * 1000,   // nach einer gescheiterten Erneuerung erst so viel später wieder
  TOKEN_CHECK_INTERVAL_MS: 60 * 1000,

  // Chat-Versand (ADR 0017, Spec bot-account.md „Absender je Funktion“)
  CHAT_SENDERS_FILE: './chat_senders.json',   // Absender je Chat-Funktion: Bot oder Broadcaster
  CHAT_SENDER_VALUES: ['bot', 'broadcaster'],
  CHAT_MAX_CHARS: 500,                        // Twitch-Limit je Chat-Nachricht

  // EventSub (ADR 0007, core/eventsub.js)
  EVENTSUB_WS_URL: 'wss://eventsub.wss.twitch.tv/ws',
  EVENTSUB_RECONNECT_DELAY_MS: 5000,          // Neuaufbau nach unerwartetem Verbindungsende
  EVENTSUB_KEEPALIVE_DEFAULT_S: 10,           // falls session_welcome keinen keepalive_timeout_seconds liefert
  EVENTSUB_KEEPALIVE_GRACE_MS: 5000,          // Zuschlag auf das Keepalive-Intervall, bevor die Verbindung als tot gilt
  EVENT_MESSAGE_ID_TTL_MS: 10 * 60 * 1000,    // Twitch-Wiederzustellungen derselben Nachricht

  // Zeitversatz der PC-Uhr gegenüber Twitch (core/clock.js, Issue #77; Werte vom Nutzer, 19.11.2026)
  CLOCK_MEASURE_INTERVAL_MS: 10 * 60 * 1000,  // so oft neu messen
  CLOCK_SAMPLES: 3,                           // Nachrichten je Messung (Keepalive etwa alle 10 s); der größte Versatz gilt
  CLOCK_SYNC_TIMEOUT_MS: 60 * 1000,           // so lange wartet eine Messung auf Nachrichten von Twitch
  CLOCK_WARN_MS: 3000,                        // darüber: Fehlerzeile einmal je Serverlauf, Licht gelb
  CLOCK_IMPLAUSIBLE_MS: 20 * 1000,            // darüber: deutliche Warnung, Licht rot; Widgets gleichen nicht mehr aus

  // Gemeinsamer Stand (ADR 0027, core/state.js)
  MODULES_FILE: './modules.json',             // Modul-Schalter (… activate|deactivate), überdauert Neustarts
  PRIVACY_FILE: './privacy_optouts.json',     // !privat: User-IDs mit Zeitpunkt (docs/DATENKATALOG.md)
  PRIVACY_NAMES_CACHE_MS: 60 * 60 * 1000,     // Login und Anzeigename der !privat-Zuschauer so lange merken (core/privacy-names.js)

  // Twitch-API (ADR 0024, Issue #50): Vorgabe des Nutzers für alle Helix-Anfragen des Servers zusammen
  TWITCH_API_PER_SECOND: 3,                   // im Schnitt
  TWITCH_API_BURST: 20,                       // kurze Spitze, z. B. die EventSub-Abos binnen 10 s nach dem Welcome
  TWITCH_API_PER_MINUTE: 200,                 // hart, in jedem gleitenden 60-s-Fenster
  TWITCH_API_STARTUP_FREE: 300,               // so viele Anfragen nach dem Start ohne Zeitgrenze (Token, Abos, Ausgangsstände)
  TWITCH_API_MAX_RETRY_WAIT_MS: 60 * 1000,    // bei 429 höchstens so lange auf den Reset warten

  // Statistik und Stream-Ablauf (ADR 0019, core/stats.js)
  STATS_ENABLED: true,                         // false schaltet die ganze Statistik ab
  // Zählen nicht als Chatnachricht und nicht als aktive Chatter (Statistik und Chat-Brücke); später im Reiter „Whitelist“ bearbeitbar
  STATS_EXCLUDED_CHATTERS: ['nightbot', 'streamelements', 'derbdu'],
  STREAM_STATS_FILE: './stream_stats.json',    // laufender oder letzter Stream
  STREAM_REPORTS_DIR: './stream_reports',      // je abgeschlossenem Stream eine .json und eine .txt
  STREAM_CLOSE_GRACE_MS: 2 * 60 * 60 * 1000,   // so lange nach dem letzten Offline läuft die Erfassung weiter
  STREAM_SAVE_INTERVAL_MS: 30 * 1000,          // stream_stats.json höchstens so oft schreiben
  STREAM_HEARTBEAT_MS: 5 * 60 * 1000,          // auch ohne Änderung, solange live: Lebenszeichen für den Abgleich nach einem Absturz
  STREAM_TICK_MS: 5 * 1000,                    // so oft Frist und Speichern prüfen
  STREAM_MAX_CHATTERS: 1000,                   // Obergrenze je Stream, damit stream_stats.json klein bleibt
  STREAM_REPORT_SHORT_SECONDS: 60 * 60,        // kürzere Streams bekommen im Bericht einen Hinweis
  STREAM_TOP_CHATTERS: 5,                      // so viele aktivste Chatter werden angezeigt
  STREAM_RECONCILE_MIN_AGE_MS: 5 * 60 * 1000,  // jünger: „nicht live“ von Twitch ist vermutlich noch die alte Antwort
  STREAM_VIEWERS_MAX_MINUTES: 48 * 60,         // Obergrenze des Minutenverlaufs je Stream

  // Log je Stream bei den Berichten (core/stream-log.js, Issue #238)
  // Mitschnitt lokal, nicht im Projektordner (Cloud); je Projektordner ein eigener, damit Tests und zweite Installationen sich nicht treffen
  STREAM_LOG_LOCAL_DIR: path.join(os.tmpdir(), `twitch-companion-${createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12)}`),
  STREAM_LOG_INTERVAL_MS: 5 * 1000,            // so oft den Mitschnitt ergänzen; bei einem Absturz fehlen höchstens diese Zeilen
  STREAM_LOG_TAIL_MS: 5 * 60 * 1000,           // so lange nach dem Abschluss (z. B. Raid) weiter mitschreiben
  STREAM_LOG_KEEP_MONTHS: 3,                   // danach löscht der Server die .log, der Bericht bleibt (Nutzer, 29.12.2026)
  STREAM_LOG_MAX_BYTES: 5 * 1024 * 1024,       // Obergrenze je Stream, falls eine Fehlerschleife das Log flutet
  STREAM_LOG_MAX_PENDING: 20000,               // so viele Zeilen warten höchstens im Arbeitsspeicher
  STREAM_LOG_NAMES_RETRY_MS: 60 * 1000,        // Namen der !privat-Zuschauer höchstens so oft bei Twitch erfragen

  // Effekte (core/effects.js; Home Assistant nur über diesen Dienst, Payload {type, count, meta, timestamp})
  EVENTLOG_FILE: './events.json',              // letzte ausgelöste Effekte (Webkonsole, Konsole "events")
  EVENTLOG_MAX_ENTRIES: 200,                   // so viele bleiben in events.json
  EVENTLOG_SAVE_INTERVAL_MS: 30 * 1000,        // events.json höchstens so oft schreiben, dazu beim Beenden (Issue #179)
  EFFECT_MODE_FILE: './effect_mode.json',      // Effekt-Modus, überdauert Neustarts
  EFFECT_MODES: ['auto', 'off'],
  EFFECT_BURST_WINDOW_MS: 2500,                // gleiche Effekte so kurz hintereinander werden gebündelt (count > 1)
  EFFECT_MIN_GAP_MS: 4000,                     // Mindestabstand zwischen zwei ausgelösten Effekten

  // Log und Fehlerprotokoll (ADR 0018)
  ERROR_LOG_FILE: './error_log.json',     // letzte Fehlermeldungen, überdauert Beenden, Neustart und Absturz
  ERROR_LOG_MAX_ENTRIES: 1000,            // so viele Fehlermeldungen bleiben in error_log.json
  ADMIN_LOG_BUFFER_LINES: 1000,           // so viele Log-Zeilen hält der Server im Arbeitsspeicher
  ADMIN_LOG_MAX_CHARS: 4000,              // längere Log-Einträge werden im Live-Log gekürzt
  LOG_REDACTED: '<entfernt>',
  LOG_PRIVATE_ADDRESS: '<privat>',
};
