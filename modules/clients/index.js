// Modul Verbraucher (docs/specs/verbraucher-kennung.md): merkt sich, welche Widgets und Plugins in welcher Version den Server nutzen.
// Nur im Arbeitsspeicher (ADR 0002). Die Angabe ist keine Anmeldung und gibt keine Rechte (ADR 0013).
'use strict';
const { identify, originKind, isClientPath, createClients } = require('../../lib/clients');

const CLIENT_MAX_ENTRIES = 50;              // so viele Paare aus Name und Version, damit sinnlose Werte den Speicher nicht füllen
const CLIENT_SILENT_MS = 60 * 1000;         // so lange ohne Anfrage und ohne Strom, bis ein laufend verbundenes Widget gelb wird
const ORIGIN_TEXT = { null: 'Herkunft null', none: 'ohne Herkunft', listed: 'eingetragene Herkunft' };

// ctx: keine Abhängigkeiten; maxEntries, silentMs und now nur für Tests
function createClientsModule({ maxEntries = CLIENT_MAX_ENTRIES, silentMs = CLIENT_SILENT_MS, now } = {}) {
  const clients = createClients({ maxEntries, silentMs, now });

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

  return {
    name: 'clients',
    // Vor allen anderen Endpunkten einhängen, sonst sieht das Modul deren Anfragen nicht
    routes: { widget: app => app.use(watch) },
    overview: clients.overview,
  };
}

module.exports = { createClientsModule };
