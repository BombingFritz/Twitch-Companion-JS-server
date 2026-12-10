// Kern: Statistik als Dienst (ADR 0019, ADR 0027, Abschnitt 5; zweiter Nachtrag, Befund Z7). Fasst zusammen, was
// server.js bisher einzeln zusammensteckte: Zähler (lib/stats.js), Stream-Ablauf (lib/stream-session.js) samt
// stream_stats.json und Berichte (lib/stream-reports.js). Module bekommen ihn als ctx.stats.
//
// Vertrag (ADR 0027, Abschnitt 5): count(name) wirkt auch bei abgeschalteter Statistik und tut dann nichts, wirft nie.
// Die reine Logik bleibt in lib/; hier stehen nur Datei, Takt und Verdrahtung.
'use strict';
const fs = require('fs');
const { createStats, streamMetricKeys, streamMetricDefs } = require('../lib/stats');
const { createStreamSession } = require('../lib/stream-session');
const { createStreamReports } = require('../lib/stream-reports');

// ctx: config (STATS_ENABLED, STREAM_*), writeJson, writeText (core/store.js),
//      isPrivate(userId) (!privat, core/state.js), anonName (Name für anonymisierte Zuschauer)
// Reihenfolge in server.js: vor dem Umhüllen von console (core/log.js), weil die Statistik die Fehler mitzählt.
function createStatsService(ctx) {
  const c = ctx.config;
  // console erst beim Aufruf auflösen: Ab installConsole landen die Zeilen auch im Live-Log
  const log = (message, level = 'log') => console[level](message);

  function loadStreamStats() {
    if (!fs.existsSync(c.STREAM_STATS_FILE)) return null;
    try { return JSON.parse(fs.readFileSync(c.STREAM_STATS_FILE, 'utf8')); } catch { return null; }
  }

  const reports = createStreamReports({
    dir: c.STREAM_REPORTS_DIR,
    metrics: streamMetricDefs(),
    shortSeconds: c.STREAM_REPORT_SHORT_SECONDS,
    writeJson: ctx.writeJson,
    writeText: ctx.writeText,
    log,
  });

  const session = createStreamSession({
    keys: streamMetricKeys(),
    enabled: c.STATS_ENABLED,
    load: loadStreamStats,
    save: data => ctx.writeJson(c.STREAM_STATS_FILE, data),
    onClose: closed => reports.archive(closed),
    log,
    graceMs: c.STREAM_CLOSE_GRACE_MS,
    saveIntervalMs: c.STREAM_SAVE_INTERVAL_MS,
    heartbeatMs: c.STREAM_HEARTBEAT_MS,
    reconcileMinAgeMs: c.STREAM_RECONCILE_MIN_AGE_MS,
    maxChatters: c.STREAM_MAX_CHATTERS,
    topChatters: c.STREAM_TOP_CHATTERS,
    isPrivate: ctx.isPrivate,
    anonName: ctx.anonName,
    maxViewerMinutes: c.STREAM_VIEWERS_MAX_MINUTES,
  });

  const counters = createStats({ enabled: c.STATS_ENABLED, stream: session });
  let tickTimer = null;   // Takt der Stream-Session (Speichern, Fristen, Zuschauerminuten); zwischen start() und stop()
  session.ensureArchived();   // z. B. wenn der Abschluss vor dem Speichern des Berichts endete

  return {
    enabled: c.STATS_ENABLED,
    count: counters.count,
    snapshot: counters.snapshot,
    session,    // Stream-Ablauf: onOnline, onOffline, noteChatter, snapshot, … (lib/stream-session.js)
    reports,    // abgeschlossene Streams: list, text, remove, anonymize, … (lib/stream-reports.js)
    // Lebenszyklus (ADR 0027, Abschnitt 7; Issue #157, Schritt 4): bis hier lief der Takt ab dem Erzeugen bis zum Ende des Prozesses
    start() { if (!tickTimer) tickTimer = setInterval(() => session.tick(), c.STREAM_TICK_MS); },   // ohne unref: stop() muss ihn beenden (lebenszyklus-test)
    stop() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } },
  };
}

module.exports = { createStatsService };
