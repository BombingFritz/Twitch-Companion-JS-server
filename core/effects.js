// Kern: Effekte als Dienst (ADR 0027, Abschnitt 5; zweiter Nachtrag, Befund Z7). Bündeln, Warteschlange mit
// Mindestabstand, Effekt-Modus (effect_mode.json), Event-Log (events.json) und Versand an Home Assistant.
// Module bekommen ihn als ctx.effects. Lichtlogik gehört nicht hierher: Der Server liefert nur type und meta.
//
// Vertrag (ADR 0027, Abschnitt 5):
// - schedule(type, meta) kehrt sofort zurück und wirft nicht; gleiche Effekte kurz hintereinander werden gebündelt.
// - Ohne Webhook oder im Modus "off" geht nichts hinaus, ohne Fehler. Payload {type, count, meta, timestamp} unverändert.
// - Ein Wechsel des Modus läuft nur über setMode (Regel aus BUGS.md).
// - stop() beim Beenden schreibt wartende Einträge des Event-Logs (Issue #179).
'use strict';
const fs = require('fs');

// ctx: config (EFFECT_*, EVENTLOG_*), http (Client mit post, aus server.js), webhookUrl (HA_WEBHOOK_URL, optional),
//      writeJson (core/store.js), stats (count), logIfChanged,
//      silentTypes (Set: stille Effekte, kein Log, kein Event-Log, keine Statistik),
//      silentVisible() (true: stille Effekte trotzdem im Log, Testmodus eines Moduls),
//      describe(type, meta, count) (Text für die Logzeile; kennt die Typen der Bereiche)
function createEffects(ctx) {
  const c = ctx.config;
  const silentTypes = ctx.silentTypes || new Set();
  const silentVisible = ctx.silentVisible || (() => false);
  const describe = ctx.describe || ((type, meta) => JSON.stringify(meta));

  // ── Event-Log (events.json, Issue #179) ──
  // Die Liste lebt im Arbeitsspeicher; gelesen wird die Datei nur einmal beim Start. Geschrieben wird gebündelt: höchstens
  // EVENTLOG_SAVE_INTERVAL_MS nach dem ersten noch nicht gespeicherten Eintrag und beim Beenden (stop()). Bei einem Absturz
  // oder geschlossenem Konsolenfenster fehlen also höchstens die Einträge dieser Zeitspanne (Projektordner in der Cloud).
  function loadEventLog() {
    if (!fs.existsSync(c.EVENTLOG_FILE)) return [];
    try {
      const data = JSON.parse(fs.readFileSync(c.EVENTLOG_FILE, 'utf8'));
      return Array.isArray(data) ? data.slice(-c.EVENTLOG_MAX_ENTRIES) : [];
    } catch { return []; }
  }

  const entries = loadEventLog();
  let saveTimer = null;   // läuft, solange ungespeicherte Einträge warten
  let stopped = false;    // nach stop(): jeder neue Eintrag sofort in die Datei, kein Timer mehr

  let saveFailed = false; // letzter Schreibversuch gescheitert

  // Läuft im Timer und beim Beenden: Ein Schreibfehler (z. B. Datei gesperrt) darf den Server nicht beenden und das Beenden nicht
  // aufhalten (Issue #237). Die Einträge bleiben im Arbeitsspeicher, der nächste Versuch folgt nach EVENTLOG_SAVE_INTERVAL_MS.
  function saveEventLog() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    try {
      ctx.writeJson(c.EVENTLOG_FILE, entries);
      if (saveFailed) ctx.logIfChanged('event-log-write', `[Event-Log] ${c.EVENTLOG_FILE} wieder gespeichert`);
      saveFailed = false;
    } catch (err) {
      saveFailed = true;
      ctx.logIfChanged('event-log-write', `[Event-Log] ${c.EVENTLOG_FILE} konnte nicht geschrieben werden: ${err.message}`, 'error');
      if (!stopped) saveTimer = setTimeout(saveEventLog, c.EVENTLOG_SAVE_INTERVAL_MS);
    }
  }

  const eventLog = () => entries.slice();

  function appendEvent(type, payload) {
    const entry = { type, ...payload, timestamp: new Date().toISOString() };
    entries.push(entry);
    if (entries.length > c.EVENTLOG_MAX_ENTRIES) entries.splice(0, entries.length - c.EVENTLOG_MAX_ENTRIES);
    if (stopped) saveEventLog();
    else if (!saveTimer) saveTimer = setTimeout(saveEventLog, c.EVENTLOG_SAVE_INTERVAL_MS);
    return entry;
  }

  // Beim Beenden und Neustart (server.js, beforeExit): wartende Einträge sofort schreiben
  function stop() {
    stopped = true;
    if (saveTimer) saveEventLog();
  }

  // ── Effekt-Modus (Auto / Off) ──
  function loadMode() {
    if (!fs.existsSync(c.EFFECT_MODE_FILE)) return 'auto';
    try {
      const data = JSON.parse(fs.readFileSync(c.EFFECT_MODE_FILE, 'utf8'));
      return c.EFFECT_MODES.includes(data.mode) ? data.mode : 'auto';   // auch das frühere "manual" wird zu auto
    } catch { return 'auto'; }
  }

  let mode = loadMode();   // startet mit dem zuletzt gespeicherten Modus

  // Setzt den Effekt-Modus (Webkonsole und Konsole). Die Prüfung des Werts macht der Aufrufer (Fehlertext je Ort).
  function setMode(next) {
    mode = next;
    ctx.writeJson(c.EFFECT_MODE_FILE, { mode: next });
    console.log(`Effekt-Modus geändert auf: ${next.toUpperCase()}`);
  }

  // ── Bündeln und Warteschlange ──
  const pendingBursts = {};
  const queue = [];
  let isProcessing = false;
  let lastSentAt = 0;

  const isSilent = type => silentTypes.has(type);

  // Sammelt kurz aufeinanderfolgende Events desselben Typs (z. B. 5 Follower in 2 Sekunden) und meldet sie am Ende
  // als EINEN Job mit count > 1 an die Warteschlange, statt mehrfach denselben Effekt zu feuern.
  function schedule(type, meta) {
    if (!pendingBursts[type]) {
      pendingBursts[type] = { count: 0, sample: meta, timer: null };
    }
    const burst = pendingBursts[type];
    burst.count += 1;
    burst.sample = meta;
    if (burst.timer) clearTimeout(burst.timer);
    burst.timer = setTimeout(() => {
      const finished = pendingBursts[type];
      delete pendingBursts[type];
      enqueue(type, finished.count, finished.sample);
    }, c.EFFECT_BURST_WINDOW_MS);
  }

  function enqueue(type, count, meta) {
    queue.push({ type, count, meta, queuedAt: Date.now() });
    if (!isSilent(type) || silentVisible()) console.log(`Effekt eingereiht: ${type} (${count}x) - Queue-Länge jetzt: ${queue.length}`);
    processQueue();
  }

  async function trigger(job) {
    const { type, count, meta } = job;
    const silent = isSilent(type);
    if (!silent || silentVisible()) console.log(`Effekt ausgelöst: ${type}${count > 1 ? ` (${count}x gebündelt)` : ''} – ${describe(type, meta, count)}`);
    if (!silent) {
      ctx.stats.count('effects');
      appendEvent(type, { ...meta, count });
    }

    if (ctx.webhookUrl) {
      try {
        await ctx.http.post(ctx.webhookUrl, { type, count, meta, timestamp: new Date().toISOString() });
      } catch (err) {
        const detail = err.response?.data || err.message;
        // Stille Effekte: ein kaputter Webhook soll auffallen, aber nicht bei jedem Tastendruck erneut
        if (silent) ctx.logIfChanged('topics-ha-error', `Fehler beim Senden an Home Assistant Webhook (Intro-Topics): ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`, 'error');
        else console.error('Fehler beim Senden an Home Assistant Webhook:', detail);
      }
    }
  }

  // Arbeitet die Warteschlange strikt nacheinander ab, mit Mindestabstand zwischen zwei Effekten. Verhindert
  // Überlappungen bei Lichteffekten und respektiert den aktuell aktiven Modus (Auto/Off).
  async function processQueue() {
    if (isProcessing) return;
    isProcessing = true;

    while (queue.length > 0) {
      // Off-Check VOR dem Dequeue: verwirft wartende Jobs komplett, ein bereits laufender Effekt wird nicht abgebrochen.
      if (mode === 'off') {
        console.log(`[Effekt-Modus: OFF] ${queue.length} wartende Effekt(e) werden verworfen, Verarbeitung pausiert.`);
        queue.length = 0;
        break;
      }

      const sinceLast = Date.now() - lastSentAt;
      if (sinceLast < c.EFFECT_MIN_GAP_MS) {
        await new Promise(r => setTimeout(r, c.EFFECT_MIN_GAP_MS - sinceLast));
      }

      // Erneuter Check: falls während der Wartezeit auf OFF umgeschaltet wurde
      if (mode === 'off') {
        console.log(`[Effekt-Modus: OFF] Wartezeit vorbei, Modus wurde inzwischen auf OFF gesetzt – Warteschlange wird geleert.`);
        queue.length = 0;
        break;
      }

      const job = queue.shift();
      lastSentAt = Date.now();

      try {
        await trigger(job);
      } catch (err) {
        console.error('Fehler beim Auslösen des Effekts:', err.message);
      }
    }

    isProcessing = false;
  }

  return {
    schedule,
    mode: () => mode,
    setMode,
    modes: c.EFFECT_MODES,
    queueLength: () => queue.length,
    eventLog,
    stop,
  };
}

module.exports = { createEffects };
