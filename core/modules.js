// Kern: Anmeldung der Module (ADR 0027, Schritt 2, erweitert in 3d). Der Kern kennt keine Module, er ruft sie nur über diese Liste auf.
//
// Ein Modul ist ein Objekt mit diesen optionalen Teilen:
//   name                      Kurzname, z. B. 'topics'
//   routes: { widget(app), admin(app) }
//                             Endpunkte. 'widget' wird an der Stelle der Widget-Endpunkte eingehängt,
//                             'admin' erst nach dem Schutz der Webkonsole (app.use('/api/admin', …)).
//   consoleCommands: [{ name, help: [Zeilen], handle(parts) }]
//                             Konsolenbefehle; die Hilfezeilen erscheinen in printConsoleHelp.
//   isQuiet(req, res)         true: erfolgreicher Abruf erscheint nicht im HTTP-Protokoll
//   pollPaths: ['/pfad']      Leseendpunkte, die Widgets im Takt abfragen: erfolgreiche Abrufe nur mit "http debug on" im Protokoll
//   showsSilentEffects()      true: stille Effekte (z. B. Topics) erscheinen im Log (Testmodus)
//   overview()                Beitrag zu /api/admin/overview, unter dem Namen des Moduls
//   on: { '<ereignis>': fn }  Reaktion auf interne Ereignisse (core/events.js), z. B. 'stream.new', 'module.switched';
//                             beim Anmelden in den Ereignisbus eingetragen, Katalog in docs/ARCHITEKTUR.md
//   chatCommands: [{ name: '!befehl', modOnly, cooldownMs, handle(evt, args) }]   (seit 3d)
//                             Chat-Befehle: erstes Wort der Nachricht, ohne Groß-/Kleinschreibung, nur aus dem eigenen Kanal.
//                             modOnly: nur Mods und Broadcaster; cooldownMs: Abstand je Befehl für alle Zuschauer zusammen.
//                             Die Chat-Brücke leitet diese Befehle nicht an Verbraucher weiter (chatCommandNames).
//   eventsub: { afterWelcome: [fn(sessionId)], on: { '<typ>': fn(event, msg) } }   (seit 3d)
//                             Schritte nach jedem frischen EventSub-Welcome (eigene Abos, Ausgangsstand) und Empfänger
//                             je Ereignistyp; eingehängt in core/eventsub.js über mountEventSub.
//
// Übergang, solange server.js noch Bereiche enthält: server.js kann ein Modul an seiner alten Stelle einhängen
// (mountRoutes, helpLines, mountEventSub mit Namen), damit Reihenfolge von Routen, Hilfe, Abos und Logzeilen gleich
// bleibt (Vertragstest). Ein so eingehängter Teil fehlt beim späteren Aufruf ohne Namen.
'use strict';
const { createEvents } = require('./events');

// options.events: gemeinsamer Ereignisbus aus core/events.js (server.js gibt ihn mit); ohne: ein eigener
// options.builtInCommands: Konsolenbefehle, die server.js selbst behandelt; ein Modul darf sie nicht noch einmal anmelden
// options.builtInChatCommands: ebenso für Chat-Befehle (z. B. !bdu, !raidstats)
function createModuleHost(options = {}) {
  const modules = [];
  const builtIn = new Set(options.builtInCommands || []);
  const builtInChat = new Set((options.builtInChatCommands || []).map(c => String(c).toLowerCase()));
  const lastChatUse = new Map();   // '<modul>:<befehl>' -> Zeitpunkt der letzten Ausführung (cooldownMs)
  const chatCommandsOf = m => m.chatCommands || [];
  const events = options.events || createEvents();
  const placed = new Set();   // '<teil>:<modul>' schon an eigener Stelle eingehängt

  // Module für einen Teil: mit Namen genau dieses (und merken), ohne Namen alle noch nicht eingehängten
  function pick(part, name) {
    if (name) {
      const m = modules.find(x => x.name === name);
      if (!m) throw new Error(`Modul ${name} ist nicht angemeldet`);
      placed.add(`${part}:${name}`);
      return [m];
    }
    return modules.filter(m => !placed.has(`${part}:${m.name}`));
  }

  return {
    events,
    // Namen müssen eindeutig sein; overview() legt jedes Modul unter seinem Namen in /api/admin/overview ab,
    // der Name darf deshalb kein Feld der Übersicht sein, das server.js selbst noch setzt (z. B. stream).
    add(mod) {
      if (modules.some(m => m.name === mod.name)) throw new Error(`Modul ${mod.name} ist schon angemeldet`);
      // Doppelte Konsolenbefehle (ADR 0027, Nachtrag, Abschnitt 2): sonst wäre einer still tot
      for (const c of mod.consoleCommands || []) {
        if (builtIn.has(c.name)) throw new Error(`Modul ${mod.name}: Konsolenbefehl ${c.name} behandelt server.js schon selbst`);
        const other = modules.find(m => (m.consoleCommands || []).some(x => x.name === c.name));
        if (other) throw new Error(`Modul ${mod.name}: Konsolenbefehl ${c.name} hat schon Modul ${other.name} angemeldet`);
      }
      for (const c of chatCommandsOf(mod)) {
        if (typeof c.name !== 'string' || !/^\S+$/.test(c.name) || c.name !== c.name.toLowerCase()) throw new Error(`Modul ${mod.name}: Chat-Befehl ${c.name} muss ein Wort in Kleinbuchstaben sein`);
        if (typeof c.handle !== 'function') throw new Error(`Modul ${mod.name}: Chat-Befehl ${c.name} hat keine Funktion handle`);
        if (builtInChat.has(c.name)) throw new Error(`Modul ${mod.name}: Chat-Befehl ${c.name} behandelt server.js schon selbst`);
        const other = modules.find(m => chatCommandsOf(m).some(x => x.name === c.name));
        if (other) throw new Error(`Modul ${mod.name}: Chat-Befehl ${c.name} hat schon Modul ${other.name} angemeldet`);
      }
      for (const [event, fn] of Object.entries(mod.on || {})) {
        if (typeof fn !== 'function') throw new Error(`Modul ${mod.name}: Empfänger für Ereignis ${event} ist keine Funktion`);
      }
      const es = mod.eventsub || {};
      for (const fn of es.afterWelcome || []) if (typeof fn !== 'function') throw new Error(`Modul ${mod.name}: Schritt nach dem Welcome ist keine Funktion`);
      for (const [type, fn] of Object.entries(es.on || {})) if (typeof fn !== 'function') throw new Error(`Modul ${mod.name}: Empfänger für EventSub ${type} ist keine Funktion`);
      modules.push(mod);
      for (const [event, fn] of Object.entries(mod.on || {})) events.on(event, mod.name, fn);
      return mod;
    },
    mountRoutes(app, phase, name) {
      for (const m of pick(`routes-${phase}`, name)) if (m.routes && typeof m.routes[phase] === 'function') m.routes[phase](app);
    },
    // phase 'welcome': Schritte nach dem Welcome; 'handlers': Empfänger je Ereignistyp
    mountEventSub(eventsub, phase, name) {
      for (const m of pick(`eventsub-${phase}`, name)) {
        const es = m.eventsub || {};
        if (phase === 'welcome') for (const fn of es.afterWelcome || []) eventsub.afterWelcome(m.name, fn);
        else for (const [type, fn] of Object.entries(es.on || {})) eventsub.on(type, m.name, fn);
      }
    },
    // true, wenn ein Modul den Befehl übernommen hat
    handleConsole(cmd, parts) {
      for (const m of modules) {
        const command = (m.consoleCommands || []).find(c => c.name === cmd);
        if (command) {
          command.handle(parts);
          return true;
        }
      }
      return false;
    },
    // Chat-Nachricht an den passenden Befehl eines Moduls; true, wenn ein Modul den Befehl kennt.
    // opts.isMod(evt): Mod oder Broadcaster (für modOnly). Fehler im Befehl: Logzeile mit Modulname, die Kette läuft weiter.
    async handleChat(evt, opts = {}) {
      if (!evt || !evt.message || typeof evt.message.text !== 'string') return false;
      if (evt.source_broadcaster_user_id && evt.source_broadcaster_user_id !== evt.broadcaster_user_id) return false;   // Shared Chat
      const words = evt.message.text.trim().split(/\s+/);
      const word = words[0].toLowerCase();
      for (const m of modules) {
        const c = chatCommandsOf(m).find(x => x.name === word);
        if (!c) continue;
        const login = evt.chatter_user_login;
        if (c.modOnly && !(opts.isMod && opts.isMod(evt))) {
          console.log(`[${m.name}] ${word} von @${login} ignoriert – nur für Mods und den Broadcaster`);
          return true;
        }
        const key = `${m.name}:${c.name}`;
        const now = Date.now();
        if (c.cooldownMs && now - (lastChatUse.get(key) || 0) < c.cooldownMs) {
          console.log(`[${m.name}] ${word} von @${login} ignoriert – Abklingzeit, noch ${Math.ceil((c.cooldownMs - (now - lastChatUse.get(key))) / 1000)} s`);
          return true;
        }
        lastChatUse.set(key, now);
        try {
          await c.handle(evt, words.slice(1));
        } catch (err) {
          console.error(`[Module] ${m.name}: Fehler bei Chat-Befehl ${word}: ${err && err.message !== undefined ? err.message : String(err)}`);
        }
        return true;
      }
      return false;
    },
    chatCommandNames() {
      return modules.flatMap(m => chatCommandsOf(m).map(c => c.name));
    },
    helpLines(name) {
      return pick('help', name).flatMap(m => (m.consoleCommands || []).flatMap(c => c.help || []));
    },
    isQuiet(req, res) {
      return modules.some(m => typeof m.isQuiet === 'function' && m.isQuiet(req, res));
    },
    pollPaths() {
      return modules.flatMap(m => m.pollPaths || []);
    },
    silentEffectsVisible() {
      return modules.some(m => typeof m.showsSilentEffects === 'function' && m.showsSilentEffects());
    },
    overview() {
      const out = {};
      for (const m of modules) if (typeof m.overview === 'function') out[m.name] = m.overview();
      return out;
    },
  };
}

module.exports = { createModuleHost };
