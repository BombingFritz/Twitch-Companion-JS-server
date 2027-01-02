// Modul Webkonsole (ADR 0018, docs/specs/webkonsole.md): Seite, Übersicht, /status, Live-Log, Fehlerprotokoll, Modul-Schalter,
// Absender je Chat-Funktion, Token-Ausgabe an Widgets, Beenden und Neustart. Umgezogen nach ADR 0027, Schritt 4. Die Webkonsole sammelt nur ein: Felder und
// Teile der übrigen Bereiche liefern die Module selbst (Haken statusFields, overviewFields, overview). Der Schutz von /api/admin
// liegt im Kern (core/http.js), weil auch andere Module dort Endpunkte haben.
'use strict';
const express = require('express');
const path = require('path');
const { createSsePinger } = require('../../lib/sse');

const ADMIN_DIR = path.join(__dirname, '..', '..', 'public', 'admin');   // nur dieser Ordner wird ausgeliefert, nie der Server-Ordner
const ADMIN_PAGE_PATH = '/TwitchCompanionAdmin';  // Adresse der Webkonsole im Browser (Groß-/Kleinschreibung egal)
const ADMIN_CSP = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const ADMIN_OVERVIEW_PATH = '/api/admin/overview';
const ADMIN_POLL_MS = 5000;                       // so oft holt die Hauptseite neue Werte
const ADMIN_LOG_STREAM_PATH = '/api/admin/log/stream';
const ADMIN_LOG_PING_MS = 30 * 1000;              // Lebenszeichen auf der Live-Log-Verbindung
const ADMIN_ERROR_LOG_PATH = '/api/admin/log/errors';
const ADMIN_MODULES_PATH = '/api/admin/modules';
const ADMIN_CHAT_SENDER_PATH = '/api/admin/chat/sender';   // Absender je Chat-Funktion (Spec bot-account.md)
const ADMIN_TOKEN_OUTPUT_PATH = '/api/admin/token-output'; // Notschalter für /token (Spec token-ausgabe.md, ADR 0029)
const ADMIN_SHUTDOWN_PATH = '/api/admin/server/shutdown';
const ADMIN_RESTART_PATH = '/api/admin/server/restart';
const ADMIN_EXIT_DELAY_MS = 300;                  // Zeit für die Antwort an die Seite, bevor der Prozess endet
const SERVER_RESTART_EXIT_CODE = 75;              // AuthServer.cmd startet den Server nur bei diesem Code neu

// ctx: server { version, port, startedAt, supervised (gestartet über AuthServer.cmd), haConfigured },
//      access (core/http.js: adminPageGuard, requireAdminWrite, corsAllowAll, allowedOrigins), adminJsonLimit,
//      log (core/log.js: buffer, clients, errorLog, writeEntry), errorLogMax, state (core/state.js), chat (core/chat.js),
//      chatSenderValues, auth (loadTokens, loadBotConfig, twitchApi, tokenOutputEnabled, setTokenOutput), eventsubConnected(), unhandledErrors() (core/guard.js),
//      clock (core/clock.js: current, level),
//      parts { statusFields(), overviewFields(), overview() } (Beiträge aller Module, core/modules.js),
//      beforeExit() (Dienste und Module geordnet beenden)
function createAdminModule(ctx) {
  const { server, access, log, state, chat, auth, parts } = ctx;
  let exitRequested = false;
  const pinger = createSsePinger({ targets: () => [...log.clients], intervalMs: ADMIN_LOG_PING_MS });   // Live-Log, start()/stop()

  // Anmeldestand für /status und die Webkonsole (setzt vorhandene Tokens voraus)
  function authStatus(tokens) {
    const expiresAt = tokens.expires_at || (tokens.obtained_at + tokens.expires_in * 1000);
    const remainingSeconds = Math.floor((expiresAt - Date.now()) / 1000);
    return {
      authenticated: true,
      broadcaster_id: tokens.broadcaster_id,
      broadcaster_name: tokens.broadcaster_name,
      token_valid: remainingSeconds > 0,
      expires_in_seconds: remainingSeconds,
      expires_in_minutes: Math.floor(remainingSeconds / 60),
      auto_refresh: true
    };
  }

  // Laufzeitwerte für /status und die Webkonsole; die Felder der Module (statusFields) kommen dazu
  function runtimeStatus() {
    const bot = auth.loadBotConfig();
    return {
      eventsub_connected: ctx.eventsubConnected(),
      allowed_origins: access.corsAllowAll ? '*' : [...access.allowedOrigins],
      modules: state.moduleSwitches(),
      bot_configured: Boolean(bot),
      bot_login: bot?.bot_login || null,
      bot_features: chat.botFeatures(),
      ...parts.statusFields(),   // z. B. raid_queue_length, whitelist_count, effect_mode, uboat_save
      pid: process.pid,
      started_at: server.startedAt
    };
  }

  // Zeitversatz zu Twitch (Issue #77): offset_ms positiv = PC-Uhr geht nach; level ok, warn (> 3 s), bad (> 20 s)
  function clockStatus() {
    const v = ctx.clock ? ctx.clock.current() : null;
    return v ? { offset_ms: v.offsetMs, measured_at: v.measuredAt, level: ctx.clock.level(v.offsetMs) } : null;
  }

  // Nur für die Webkonsole; /status bekommt das Feld nicht (Spec token-ausgabe.md)
  function tokenOutputStatus() {
    return { enabled: auth.tokenOutputEnabled() };
  }

  function statusRoute(app) {
    app.get('/status', (req, res) => {
      const tokens = auth.loadTokens();
      if (!tokens) {
        return res.json({ authenticated: false, message: 'Keine Tokens vorhanden. Bitte login durchführen.', pid: process.pid, started_at: server.startedAt, version: server.version });
      }
      res.json({ ...authStatus(tokens), ...runtimeStatus(), version: server.version });
    });
  }

  function pageAndLogRoutes(app) {
    app.use(ADMIN_PAGE_PATH, access.adminPageGuard(ADMIN_PAGE_PATH, ADMIN_CSP), express.static(ADMIN_DIR, { dotfiles: 'ignore' }));

    app.get(ADMIN_OVERVIEW_PATH, (req, res) => {
      const tokens = auth.loadTokens();
      const { broadcaster_id, ...login } = tokens ? authStatus(tokens) : { authenticated: false };
      const { allowed_origins, ...runtime } = runtimeStatus();
      res.json({
        ...login,
        ...runtime,
        version: server.version,
        port: Number(server.port),
        poll_ms: ADMIN_POLL_MS,
        can_restart: server.supervised,
        ha_webhook_configured: server.haConfigured,
        category: state.category(),
        // Unbehandelte asynchrone Fehler seit Start (core/guard.js); nur hier, /status bekommt keine neuen Felder (ADR 0018)
        unhandled_errors: ctx.unhandledErrors(),
        twitch_api: auth.twitchApi.stats(),
        clock: clockStatus(),
        chat_senders: chat.chatSenderList(),
        token_output: tokenOutputStatus(),
        ...parts.overviewFields(),   // z. B. stream, chat_results, chat_bridge, recent_effects
        ...parts.overview(),         // je Modul unter seinem Namen, z. B. topics, subgoal, kartei
      });
    });

    // Liefert zuerst den Puffer, danach jede neue Zeile. Die Seite erkennt Doppelte an der id.
    app.get(ADMIN_LOG_STREAM_PATH, (req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'Connection': 'keep-alive'
      });
      res.write('retry: 5000\n\n');
      res.write(`event: hello\ndata: ${JSON.stringify({ pid: process.pid, started_at: server.startedAt })}\n\n`);
      log.buffer.forEach(entry => log.writeEntry(res, entry));
      log.clients.add(res);
      req.on('close', () => log.clients.delete(res));
    });

    app.get(ADMIN_ERROR_LOG_PATH, (req, res) => {
      res.json({ entries: [...log.errorLog].reverse(), limit: ctx.errorLogMax });
    });
  }

  function moduleSwitchRoute(app) {
    app.post(ADMIN_MODULES_PATH, access.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const { module: key, enabled } = req.body || {};
      if (typeof key !== 'string' || !state.hasModule(key)) return res.status(400).json({ error: 'Unbekanntes Modul' });
      if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled muss true oder false sein' });
      const changed = state.switchModule(key, enabled);
      res.json({ ok: true, changed, modules: state.moduleSwitches() });
    });
  }

  function chatSenderRoute(app) {
    app.post(ADMIN_CHAT_SENDER_PATH, access.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const { feature, sender } = req.body || {};
      if (typeof feature !== 'string' || !chat.hasFeature(feature)) return res.status(400).json({ error: 'Unbekannte Chat-Funktion' });
      if (!ctx.chatSenderValues.includes(sender)) return res.status(400).json({ error: 'sender muss bot oder broadcaster sein' });
      const changed = chat.setChatSender(feature, sender, 'Webkonsole');
      res.json({ ok: true, changed, chat_senders: chat.chatSenderList() });
    });
  }

  function tokenOutputRoute(app) {
    app.post(ADMIN_TOKEN_OUTPUT_PATH, access.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const { enabled } = req.body || {};
      if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled muss true oder false sein' });
      let changed;
      try {
        changed = auth.setTokenOutput(enabled, 'Webkonsole');
      } catch (err) {
        console.error(`[Webkonsole] Token-Ausgabe an Widgets nicht umgestellt, Speichern fehlgeschlagen: ${err.message}`);
        return res.status(500).json({ error: 'Speichern fehlgeschlagen, der Schalter bleibt unverändert' });
      }
      res.json({ ok: true, changed, token_output: tokenOutputStatus() });
    });
  }

  function endServer(res, exitCode, message) {
    if (exitRequested) return res.status(409).json({ error: 'Der Server wird bereits beendet' });
    exitRequested = true;
    console.log(`[Webkonsole] ${message} (PID ${process.pid}).`);
    res.json({ ok: true, pid: process.pid, at: new Date().toISOString() });
    ctx.beforeExit();
    setTimeout(() => process.exit(exitCode), ADMIN_EXIT_DELAY_MS);
  }

  function serverControlRoutes(app) {
    app.post(ADMIN_SHUTDOWN_PATH, access.requireAdminWrite, (req, res) => {
      endServer(res, 0, 'Server wird beendet');
    });

    app.post(ADMIN_RESTART_PATH, access.requireAdminWrite, (req, res) => {
      if (!server.supervised) return res.status(409).json({ error: 'Neustart geht nur beim Start über AuthServer.cmd' });
      endServer(res, SERVER_RESTART_EXIT_CODE, 'Server wird neu gestartet');
    });
  }

  return {
    name: 'admin',
    role: 'basis',   // Webkonsole, immer geladen (Issue #157)
    routes: {
      widget: statusRoute,
      // Teile, die server.js einzeln an ihrer bisherigen Stelle einhängt: 0 Seite, Übersicht, Log; 1 Modul-Schalter; 2 Absender; 3 Token-Ausgabe;
      // 4 Beenden und Neustart
      admin: [pageAndLogRoutes, moduleSwitchRoute, chatSenderRoute, tokenOutputRoute, serverControlRoutes],
    },
    // Die Webkonsole fragt alle paar Sekunden ab; erfolgreiche Abfragen würden die Konsole fluten (auch im Testmodus "http debug on")
    quiet: { paths: [ADMIN_OVERVIEW_PATH], debug: () => false },
    // Lebenszeichen auf den Live-Log-Verbindungen; stop() beendet sie (ADR 0027, Abschnitt 7)
    start: () => pinger.start(),
    stop: () => pinger.stop(),
  };
}

module.exports = { createAdminModule, ADMIN_PAGE_PATH };
