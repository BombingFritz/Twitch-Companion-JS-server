// Modul Verbraucher (docs/specs/verbraucher-kennung.md, docs/specs/widget-meldungen.md): merkt sich, welche Widgets und Plugins
// in welcher Version den Server nutzen, nimmt ihre Meldungen ins Server-Log und hält je Widget den Schalter für Debug-Meldungen.
// Die Kennung liegt nur im Arbeitsspeicher (ADR 0002). Sie ist keine Anmeldung und gibt keine Rechte (ADR 0013).
'use strict';
const fs = require('fs');
const express = require('express');
const { identify, originKind, isClientPath, createClients, KNOWN_CLIENTS, knownClient } = require('../../lib/clients');
const { cleanMessage, createRateLimit, LEVELS } = require('../../lib/widget-log');

const CLIENT_MAX_ENTRIES = 50;              // so viele Paare aus Name und Version, damit sinnlose Werte den Speicher nicht füllen
const CLIENT_SILENT_MS = 60 * 1000;         // so lange ohne Anfrage und ohne Strom, bis ein laufend verbundenes Widget gelb wird
const ORIGIN_TEXT = { null: 'Herkunft null', none: 'ohne Herkunft', listed: 'eingetragene Herkunft' };
const WIDGET_LOG_PATH = '/api/widget/log';
const WIDGET_SETTINGS_PATH = '/api/widget/settings';
const ADMIN_WIDGET_DEBUG_PATH = '/api/admin/widgets/debug';
const WIDGET_DEBUG_FILE = './widget_debug.json';   // Debug-Meldungen je Widget an/aus (docs/DATENKATALOG.md)
const WIDGET_LOG_JSON_LIMIT = '4kb';
const WIDGET_LOG_MAX_CHARS = 300;           // längere Meldungen werden gekürzt
const WIDGET_LOG_PER_MINUTE = 20;           // je Widget; darüber verworfen, mit einer Zeile je Minute
const WIDGET_LOG_RATE_KEYS = 50;            // so viele Widget-Namen merkt sich die Mengenbegrenzung
const CONSOLE_METHOD = { error: 'error', warn: 'warn', info: 'log', debug: 'log' };

// ctx: sanitize (core/log.js: Secrets entfernen), writeJson (writeJsonAtomic), isLocalWidgetRequest, requireAdminWrite,
//      adminJsonLimit; maxEntries, silentMs und now nur für Tests
function createClientsModule(ctx = {}) {
  const { maxEntries = CLIENT_MAX_ENTRIES, silentMs = CLIENT_SILENT_MS, now } = ctx;
  const sanitize = ctx.sanitize || (text => text);
  const clients = createClients({ maxEntries, silentMs, now });
  const rate = createRateLimit({ perMinute: WIDGET_LOG_PER_MINUTE, maxKeys: WIDGET_LOG_RATE_KEYS, now });

  // Debug-Meldungen je Widget (Nutzer, 07.12.2026: für alle Widgets); fehlende oder defekte Datei: alle aus
  function loadDebug() {
    try {
      const raw = JSON.parse(fs.readFileSync(WIDGET_DEBUG_FILE, 'utf8'));
      return Object.fromEntries(KNOWN_CLIENTS.filter(k => raw[k.client] === true).map(k => [k.client, true]));
    } catch { return {}; }
  }
  let debug = loadDebug();
  function setDebug(client, on, source) {
    if (Boolean(debug[client]) === on) return false;
    debug = { ...debug };
    if (on) debug[client] = true; else delete debug[client];
    ctx.writeJson(WIDGET_DEBUG_FILE, debug);
    console.log(`[Widget ${client}] Debug-Meldungen ${on ? 'an' : 'aus'} (${source}, gilt auch nach Neustart)`);
    return true;
  }
  const debugOf = client => Boolean(debug[client]);

  // Hört bei jeder Anfrage eines Verbrauchers mit und reicht sie unverändert weiter
  function watch(req, res, next) {
    if (isClientPath(req.path)) {
      const who = { ...identify(req.query), origin: originKind(req.headers.origin) };
      const seen = clients.request(who, () => String(res.getHeader('Content-Type') || '').startsWith('text/event-stream'));
      res.on('close', seen.done);
      if (seen.first && who.client) console.log(`[Verbraucher] ${who.client}${who.version ? ` ${who.version}` : ''} meldet sich (${ORIGIN_TEXT[who.origin]})`);
    }
    next();
  }

  // Meldung eines Widgets ins Server-Log (Issue #100): Name aus der Kennung (#70), Stufe und Text im JSON
  function receiveLog(req, res) {
    if (ctx.isLocalWidgetRequest && !ctx.isLocalWidgetRequest(req, WIDGET_LOG_PATH)) return res.status(403).json({ error: 'Nur für lokale Aufrufe über localhost oder 127.0.0.1' });
    const { client } = identify(req.query);
    if (!client) return res.status(400).json({ error: 'client fehlt oder ist ungültig (Spec verbraucher-kennung.md)' });
    const { level, message } = req.body || {};
    if (!LEVELS.includes(level)) return res.status(400).json({ error: `level muss ${LEVELS.join(', ')} sein` });
    const text = cleanMessage(message, WIDGET_LOG_MAX_CHARS);
    if (!text) return res.status(400).json({ error: 'message fehlt' });
    const on = debugOf(client);
    if (level === 'debug' && !on) return res.json({ ok: true, shown: false, debug: on });
    const allowed = rate.take(client);
    if (!allowed.ok) {
      if (allowed.firstDrop) console.warn(`[Widget ${client}] weitere Meldungen verworfen (höchstens ${WIDGET_LOG_PER_MINUTE} je Minute)`);
      return res.status(429).json({ error: `höchstens ${WIDGET_LOG_PER_MINUTE} Meldungen je Minute`, retryAfterS: allowed.retryAfterS, debug: on });
    }
    console[CONSOLE_METHOD[level]](sanitize(`[Widget ${client}] ${level === 'debug' ? 'Debug: ' : ''}${text}`));
    return res.json({ ok: true, shown: true, debug: on });
  }

  function widgetRoutes(app) {
    app.post(WIDGET_LOG_PATH, express.json({ limit: WIDGET_LOG_JSON_LIMIT }), receiveLog);
    // Schalter für ein Widget lesen; ändern nur über die Webkonsole oder die Konsole
    app.get(WIDGET_SETTINGS_PATH, (req, res) => {
      const { client } = identify(req.query);
      if (!client) return res.status(400).json({ error: 'client fehlt oder ist ungültig (Spec verbraucher-kennung.md)' });
      res.json({ client, debug: debugOf(client) });
    });
  }

  function adminRoutes(app) {
    app.post(ADMIN_WIDGET_DEBUG_PATH, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const { client, debug: on } = req.body || {};
      if (typeof client !== 'string' || !knownClient(client)) return res.status(400).json({ error: 'Unbekanntes Widget' });
      if (typeof on !== 'boolean') return res.status(400).json({ error: 'debug muss true oder false sein' });
      const changed = setDebug(client, on, 'Webkonsole');
      res.json({ ok: true, changed, widgets: overview().widgets });
    });
  }

  function overview() {
    const o = clients.overview();
    // debug: null bei Namen außerhalb der Liste, dort gibt es keinen Schalter
    return { ...o, widgets: o.widgets.map(w => ({ ...w, debug: knownClient(w.client) ? debugOf(w.client) : null })) };
  }

  function handleConsole(parts) {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'show' || !sub) {
      for (const w of overview().widgets) {
        const state = { ok: 'gemeldet', warn: 'still', off: 'nicht gemeldet' }[w.level] || w.level;
        console.log(`[Widget] ${w.client.padEnd(12)} ${w.name}: ${state}${w.version ? `, Version ${w.version}` : ''}${w.debug ? ', Debug-Meldungen an' : ''}`);
      }
      return;
    }
    const name = (parts[2] || '').toLowerCase(), value = (parts[3] || '').toLowerCase();
    if (sub === 'debug' && (name === 'alle' || knownClient(name)) && (value === 'on' || value === 'off')) {
      const targets = name === 'alle' ? KNOWN_CLIENTS.map(k => k.client) : [name];
      const changed = targets.filter(c => setDebug(c, value === 'on', 'Konsole'));
      if (!changed.length) console.log(`[Widget] Debug-Meldungen ${name === 'alle' ? 'aller Widgets' : `von ${name}`} sind schon ${value === 'on' ? 'an' : 'aus'}`);
      return;
    }
    console.log(`Nutzung: widgets show | widgets debug <${KNOWN_CLIENTS.map(k => k.client).join('|')}|alle> on|off`);
  }

  return {
    name: 'clients',
    role: 'basis',
    middleware: watch,   // hört bei allen Anfragen mit, vor allen Routen (core/modules.js)
    routes: { widget: widgetRoutes, admin: adminRoutes },
    // Erfolgreiche Meldungen und Abfragen des Schalters nicht zusätzlich als [HTTP]-Zeile
    quiet: [{ paths: [WIDGET_SETTINGS_PATH] }, { paths: [WIDGET_LOG_PATH], getOnly: false }],
    consoleCommands: [{
      name: 'widgets',
      help: [
        ' widgets show               - Widgets und Plugins: gemeldet, Version, Debug-Meldungen',
        ' widgets debug <name|alle> on|off - Debug-Meldungen eines Widgets im Log zeigen (bleibt nach Neustart)',
      ],
      handle: handleConsole,
    }],
    overview,
  };
}

module.exports = { createClientsModule };
