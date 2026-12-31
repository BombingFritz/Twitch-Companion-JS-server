// Kern: Log je Stream bei den Stream-Berichten (Issue #238, docs/specs/statistik.md). Schreibt die bereinigten Zeilen aus core/log.js
// mit, solange die Statistik einen Stream erfasst, und legt sie als stream_reports/<ID>.log neben den Bericht.
//
// - Mitschnitt während des Streams in einem lokalen Ordner außerhalb des Projekts, gebündelt angehängt: Der Projektordner liegt in der
//   Cloud, die würde eine wachsende Datei ständig neu hochladen. Nach Absturz oder Neustart geht es in derselben Datei weiter.
// - Abgelegt wird beim Abschluss und noch einmal nach STREAM_LOG_TAIL_MS, damit die letzten Meldungen (z. B. eine laufende Abstimmung)
//   dabei sind. Was beim Beenden liegen blieb, holt der nächste Start nach.
// - !privat (ADR 0028): Namen ersetzt lib/log-privacy.js, bevor etwas auf die Platte kommt, und rückwirkend in allen Dateien. Solange die
//   Namen der !privat-Zuschauer nicht bekannt sind, bleiben die Zeilen im Arbeitsspeicher.
// - Kein Fehler hier darf den Server oder das Log stören.
'use strict';
const fs = require('fs');
const path = require('path');
const { anonymizeLogText } = require('../lib/log-privacy');

const LEVELS = { info: 'INFO   ', warn: 'WARNUNG', error: 'FEHLER ' };
const pad = n => String(n).padStart(2, '0');

function formatLine(entry) {
  const d = new Date(entry.at);
  const at = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return `${at} ${LEVELS[entry.level] || LEVELS.info} ${entry.text}\r\n`;
}

// Mitternacht (Ortszeit) des Tages vor so vielen Monaten; am Monatsende der letzte Tag des Zielmonats
function monthsBefore(now, months) {
  const d = new Date(now);
  const target = new Date(d.getFullYear(), d.getMonth() - months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return target;
}

// ctx: config (STREAM_LOG_*), log (core/log.js: buffer, onLine, logIfChanged), stats (session.snapshot, reports), appendText,
//      writeText (core/store.js), privacyNames (core/privacy-names.js: privateNames, knownNames),
//      anonName (Name für !privat-Zuschauer), personalTexts (Zeilenmuster der Module mit freiem Text eines Zuschauers), now (nur Tests)
function createStreamLog(ctx) {
  const c = ctx.config;
  const { reports, session } = ctx.stats;
  const now = ctx.now || Date.now;
  const report = (what, err) => ctx.log.logIfChanged(`stream-log-${what}`, `[Stream-Log] ${what} gescheitert: ${err.message}`, 'error');

  let active = null;       // { startedAt, file, bytes, full, closeAt } des laufenden Mitschnitts
  let pending = [];        // Zeilen, die noch nicht im Mitschnitt stehen
  let dropped = 0;         // davon wegen der Obergrenze im Arbeitsspeicher verworfen
  let lastId = 0;          // letzte Zeile, die zu einem Mitschnitt gehört
  let timer = null;
  let namesAskedAt = 0;

  const localFile = startedAt => path.join(c.STREAM_LOG_LOCAL_DIR, `${Date.parse(startedAt)}.log`);
  const localFiles = () => (fs.existsSync(c.STREAM_LOG_LOCAL_DIR) ? fs.readdirSync(c.STREAM_LOG_LOCAL_DIR).filter(n => /^\d+\.log$/.test(n)) : []);
  const reportIdOf = startedMs => (reports.list().find(r => Date.parse(r.started_at) === startedMs) || {}).id || null;
  const clean = (text, people) => anonymizeLogText(text, people, ctx.anonName, ctx.personalTexts);

  ctx.log.onLine(entry => {
    if (!active) return;
    lastId = entry.id;
    pending.push(entry);
    if (pending.length > c.STREAM_LOG_MAX_PENDING) { pending.shift(); dropped += 1; }
  });

  // Fragt Twitch höchstens einmal je Minute; die Namen selbst merkt sich core/privacy-names.js
  function askForNames() {
    if (now() - namesAskedAt < c.STREAM_LOG_NAMES_RETRY_MS) return;
    namesAskedAt = now();
    ctx.privacyNames.privateNames().catch(() => {});
  }

  function begin(startedAt) {
    const file = localFile(startedAt);
    const exists = fs.existsSync(file);
    active = { startedAt, file, bytes: exists ? fs.statSync(file).size : 0, full: false, closeAt: null };
    // Zeilen vor dem Stream (Serverstart, Abos) aus dem Puffer; was schon zu einem früheren Mitschnitt gehört, nicht noch einmal
    pending = ctx.log.buffer.filter(e => e.id > lastId);
    if (pending.length) lastId = pending[pending.length - 1].id;
    if (!exists) append(`Server-Log zum Stream vom ${new Date(startedAt).toLocaleString('de-DE')}\r\n\r\n`);
  }

  function append(text) {
    ctx.appendText(active.file, text);
    active.bytes += Buffer.byteLength(text);
  }

  // Schreibt Wartendes in den Mitschnitt. false, wenn Zeilen liegen bleiben.
  function flush() {
    if (!active || (!pending.length && !dropped)) return true;
    if (active.full) { pending = []; dropped = 0; return true; }
    const people = ctx.privacyNames.knownNames();
    if (!people) { askForNames(); return false; }
    try {
      let text = pending.map(formatLine).join('');
      if (dropped) text = `… ${dropped} Zeilen fehlen (zu viele auf einmal)\r\n${text}`;
      text = clean(text, people);
      const full = active.bytes + Buffer.byteLength(text) > c.STREAM_LOG_MAX_BYTES;
      append(full ? `… Obergrenze von ${Math.round(c.STREAM_LOG_MAX_BYTES / 1024 / 1024)} MB erreicht, weitere Zeilen fehlen\r\n` : text);
      active.full = full;
      pending = [];
      dropped = 0;
      return true;
    } catch (err) {
      report('Schreiben des Mitschnitts', err);   // die Zeilen bleiben für den nächsten Versuch
      return false;
    }
  }

  // Beim Beenden bleibt keine Zeit für einen weiteren Versuch: wenigstens die Lücke im Mitschnitt nennen, ohne Namen
  function noteLost() {
    if (!active || active.full || !(pending.length + dropped)) return;
    try {
      append(`… ${pending.length + dropped} Zeilen fehlen (Namen der !privat-Zuschauer nicht abrufbar oder Schreibfehler)\r\n`);
    } catch (err) {
      report('Schreiben des Mitschnitts', err);
    }
    pending = [];
    dropped = 0;
  }

  // Legt einen Mitschnitt neben den Bericht. last: danach den Mitschnitt löschen.
  function store(startedMs, file, last) {
    try {
      if (!fs.existsSync(file)) return;
      const id = reportIdOf(startedMs);
      const snap = session.snapshot();
      // Bericht noch nicht gespeichert: Mitschnitt behalten, der nächste Start holt beides nach
      if (!id && Date.parse(snap.started_at) === startedMs && !snap.report_id) return;
      if (id) ctx.writeText(reports.logFile(id), fs.readFileSync(file, 'utf8'));
      if (last) fs.rmSync(file, { force: true });   // ohne Bericht (gelöscht) entfällt auch das Log
      if (id && last) console.log(`[Stream-Log] Log gespeichert: ${id}`);
    } catch (err) {
      report('Ablegen beim Bericht', err);
    }
  }

  function finish() {
    const done = active;
    if (!flush()) noteLost();
    active = null;
    pending = [];
    dropped = 0;
    store(Date.parse(done.startedAt), done.file, true);
    removeExpired();
  }

  // Nur die .log läuft ab, der Bericht bleibt (Entscheidung des Nutzers, 29.12.2026)
  function removeExpired() {
    try {
      const removed = reports.removeLogsBefore(monthsBefore(now(), c.STREAM_LOG_KEEP_MONTHS));
      if (removed) console.log(`[Stream-Log] ${removed} Logs gelöscht, älter als ${c.STREAM_LOG_KEEP_MONTHS} Monate`);
    } catch (err) {
      report('Löschen alter Logs', err);
    }
  }

  function tick() {
    try {
      const snap = session.snapshot();
      const counting = snap.status === 'live' || snap.status === 'offline';
      if (active && active.startedAt !== snap.started_at) finish();   // schon der nächste Stream
      if (!active && counting) begin(snap.started_at);
      if (!active) return;
      const written = flush();
      if (counting) return;
      if (active.closeAt === null) {
        active.closeAt = now() + c.STREAM_LOG_TAIL_MS;
        store(Date.parse(active.startedAt), active.file, false);
      } else if (written && now() >= active.closeAt) finish();   // wartet noch etwas (Namen, Schreibfehler), dann später
    } catch (err) {
      report('Mitschreiben', err);
    }
  }

  // Mitschnitte früherer Läufe ablegen; der des laufenden Streams geht in tick() weiter
  function recover() {
    try {
      const snap = session.snapshot();
      const current = snap.status === 'live' || snap.status === 'offline' ? Date.parse(snap.started_at) : null;
      for (const name of localFiles()) {
        const startedMs = Number(name.replace('.log', ''));
        if (startedMs !== current) store(startedMs, path.join(c.STREAM_LOG_LOCAL_DIR, name), true);
      }
    } catch (err) {
      report('Nachholen', err);
    }
  }

  // !privat eingeschaltet: auch der Mitschnitt und alle gespeicherten Logs. Was noch wartet, ersetzt flush().
  function anonymizeStored(person) {
    let changed = 0;
    const files = [...localFiles().map(n => path.join(c.STREAM_LOG_LOCAL_DIR, n)), ...reports.logFiles()];
    for (const file of files) {
      try {
        const before = fs.readFileSync(file, 'utf8');
        const after = clean(before, [person]);
        if (after === before) continue;
        ctx.writeText(file, after);
        changed += 1;
      } catch (err) {
        report(`Anonymisieren von ${path.basename(file)}`, err);
      }
    }
    if (changed) console.log(`[Stream-Log] !privat: ${changed} gespeicherte Logs anonymisiert`);
  }

  return {
    // Nach core/privacy-names.js anmelden, damit der Name dort schon bekannt ist (Katalog in docs/ARCHITEKTUR.md)
    listenTo(events) {
      events.on('privacy.changed', 'stream-log', ({ userId, login, name, on }) => { if (on) anonymizeStored({ id: userId, login, name }); });
    },
    start() {
      if (timer || !ctx.stats.enabled) return;
      recover();
      removeExpired();
      tick();   // läuft schon ein Stream, gleich weiterschreiben
      timer = setInterval(tick, c.STREAM_LOG_INTERVAL_MS);
    },
    // Beim Beenden und Neustart: Wartendes schreiben; ist der Stream schon zu Ende, gleich ablegen
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
      tick();
      if (active && active.closeAt !== null) finish();
      else if (!flush()) noteLost();
    },
  };
}

module.exports = { createStreamLog, formatLine, monthsBefore };
