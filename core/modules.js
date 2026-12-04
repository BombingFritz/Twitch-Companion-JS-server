// Kern: Anmeldung der Module (ADR 0027, Schritt 2, erweitert in 3d). Der Kern kennt keine Module, er ruft sie nur über diese Liste auf.
//
// Ein Modul ist ein Objekt mit diesen optionalen Teilen:
//   name                      Kurzname, z. B. 'topics'
//   routes: { widget(app), admin(app) }
//                             Endpunkte. 'widget' wird an der Stelle der Widget-Endpunkte eingehängt,
//                             'admin' erst nach dem Schutz der Webkonsole (app.use('/api/admin', …)).
//                             Auch als Liste von Funktionen: Teile, die server.js einzeln an ihrer Stelle einhängt (admin).
//   consoleCommands: [{ name, help: [Zeilen], handle(parts) }]
//                             Konsolenbefehle; die Hilfezeilen erscheinen in der Hilfe (core/console.js).
//   quiet: { paths, prefixes, getOnly, ignoreCase, debug() }   (Zwischenprüfung Z9, ersetzt isQuiet und pollPaths)
//                             Erfolgreiche Abrufe (Status unter 400) dieser Pfade erscheinen nicht im HTTP-Protokoll.
//                             paths: genaue Pfade; prefixes: Pfadanfänge; getOnly (Vorgabe true): nur GET;
//                             ignoreCase: Pfad ohne Groß-/Kleinschreibung vergleichen; debug(): eigener Testmodus des
//                             Moduls, dann doch im Protokoll; ohne debug gilt der Schalter "http debug on".
//                             Auch als Liste mehrerer Regeln (stats: Widgets und Webkonsole).
//   showsSilentEffects()      true: stille Effekte (z. B. Topics) erscheinen im Log (Testmodus)
//   overview()                Beitrag zu /api/admin/overview, unter dem Namen des Moduls
//   overviewFields()          ebenso, aber als Felder direkt in der Übersicht (z. B. stream, chat_results); seit Schritt 4, admin
//   statusFields()            Felder direkt in /status und in der Übersicht (z. B. whitelist_count); seit Schritt 4, admin
//                             Ein Fehler in einem dieser drei lässt nur den Teil des Moduls weg (Logzeile einmal je Text).
//   on: { '<ereignis>': fn }  Reaktion auf interne Ereignisse (core/events.js), z. B. 'stream.new', 'module.switched';
//                             beim Anmelden in den Ereignisbus eingetragen, Katalog in docs/ARCHITEKTUR.md
//   chatCommands: [{ name: '!befehl', modOnly, cooldownMs, handle(evt, args) }]   (seit 3d)
//                             Chat-Befehle: erstes Wort der Nachricht, ohne Groß-/Kleinschreibung, nur aus dem eigenen Kanal.
//                             modOnly: nur Mods und Broadcaster; cooldownMs: Abstand je Befehl für alle Zuschauer zusammen.
//                             Die Chat-Brücke leitet diese Befehle nicht an Verbraucher weiter (chatCommandNames).
//   eventsub: { afterWelcome: [fn(sessionId)], on: { '<typ>': fn(event, msg) } }   (seit 3d)
//                             Schritte nach jedem frischen EventSub-Welcome (eigene Abos, Ausgangsstand) und Empfänger
//                             je Ereignistyp; eingehängt in core/eventsub.js über mountEventSub.
//   effectTypes: { '<typ>': { silent, describe(meta, count) } }   (seit Schritt 4, effects)
//                             Effekttypen des Moduls für core/effects.js: still (Topics) und Text der Logzeile
//                             „Effekt ausgelöst: …“. Abgefragt über isSilentEffect und describeEffect.
//   start(), stop()           (seit Schritt 4, erstes Modul mit eigenem Timer: uboat)
//                             Timer, Dateibeobachtung und Verbindungen beginnen in start() und enden in stop().
//                             server.js ruft start() nach dem Anmelden auf, stop() beim Beenden und Neustart.
//   switchable: { name, offText }   (seit Schritt 4)
//                             Modul-Schalter unter dem Modulnamen (Konsole „<name> activate|deactivate“, Webkonsole,
//                             modules.json); offText: Hinweis beim Ausschalten. Weitergereicht an options.onSwitchable.
//   chatFeatures: { '<key>': { name, sender: 'bot'|'broadcaster', logPrefix } }   (seit Schritt 4)
//                             Chat-Funktionen für den Absender je Funktion (bot sender, Webkonsole) und das Log-Präfix
//                             beim Versand. Weitergereicht an options.onChatFeature.
//
// Übergang, solange server.js noch Bereiche enthält: server.js kann ein Modul an seiner alten Stelle einhängen
// (mountRoutes, helpLines, mountEventSub, handleChat, start mit Namen), damit Reihenfolge von Routen, Hilfe, Abos, Chat-Befehlen und Logzeilen gleich
// bleibt (Vertragstest). Ein so eingehängter Teil fehlt beim späteren Aufruf ohne Namen.
// Routen und EventSub werden je Phase genau einmal eingehängt, alle add() kommen davor (Zwischenprüfung Z5).
// Fehler in Konsolenbefehlen und Routen eines Moduls erscheinen mit Modulname im Log, Routen antworten 500 als JSON (Z4).
'use strict';
const { createEvents } = require('./events');

// options.events: gemeinsamer Ereignisbus aus core/events.js (server.js gibt ihn mit); ohne: ein eigener
// options.builtInCommands: Konsolenbefehle, die server.js selbst behandelt; ein Modul darf sie nicht noch einmal anmelden
// options.builtInChatCommands: ebenso für Chat-Befehle (z. B. !soldbuch, !raidstats)
// options.onSwitchable(key, { name, offText }), options.onChatFeature(key, { name, sender, logPrefix }): Anmeldung beim Kern
//   (server.js: state.addModule, chat.addFeature)
function createModuleHost(options = {}) {
  const modules = [];
  const builtIn = new Set(options.builtInCommands || []);
  const builtInChat = new Set((options.builtInChatCommands || []).map(c => String(c).toLowerCase()));
  const lastChatUse = new Map();   // '<modul>:<befehl>' -> Zeitpunkt der letzten Ausführung (cooldownMs)
  const chatCommandsOf = m => m.chatCommands || [];
  const events = options.events || createEvents();
  const placed = new Set();   // '<teil>:<modul>' schon an eigener Stelle eingehängt
  const closed = new Set();   // Teile, die schon ohne Namen eingehängt sind (Zwischenprüfung Z5)
  const placedSteps = new Set();   // '<modul>#<index>': einzelne Schritte nach dem Welcome, schon an eigener Stelle eingehängt
  const placedParts = new Set();   // '<phase>:<modul>#<index>': einzelne Teile der Routen, schon an eigener Stelle eingehängt
  const placedTypes = new Set();   // '<modul>@<typ>': Empfänger einzelner Ereignistypen, schon an eigener Stelle eingehängt

  // Module für einen Teil: mit Namen genau dieses (und merken), ohne Namen alle noch nicht eingehängten.
  // once: Einhängen ist einmalig (Routen, EventSub). Danach ist der Teil geschlossen: ein zweites Einhängen ohne Namen,
  // ein späteres Einhängen mit Namen und ein späteres add() werfen, statt ein Modul still doppelt oder gar nicht einzuhängen.
  function pick(part, name, once) {
    if (once && closed.has(part)) throw new Error(`${part} ist schon eingehängt${name ? ` – Modul ${name} kommt zu spät` : ''}`);
    if (name) {
      const m = modules.find(x => x.name === name);
      if (!m) throw new Error(`Modul ${name} ist nicht angemeldet`);
      if (once && placed.has(`${part}:${name}`)) throw new Error(`${part}: Modul ${name} ist schon eingehängt`);
      placed.add(`${part}:${name}`);
      return [m];
    }
    if (once) closed.add(part);
    return modules.filter(m => !placed.has(`${part}:${m.name}`));
  }

  // Fehler in einem Konsolenbefehl oder einer Route eines Moduls: Logzeile mit Modulname (Zwischenprüfung Z4)
  function report(name, what, err) {
    console.error(`[Module] ${name}: Fehler bei ${what}: ${err && err.message !== undefined ? err.message : String(err)}`);
  }

  function runHook(m, hook) {
    if (typeof m[hook] !== 'function') return;
    try {
      const result = m[hook]();
      if (result && typeof result.then === 'function') result.then(undefined, err => report(m.name, hook, err));
    } catch (err) {
      report(m.name, hook, err);
    }
  }

  // Beitrag eines Moduls zu Übersicht oder /status. Ein Fehler lässt nur diesen Teil weg; die Seite fragt alle paar Sekunden ab,
  // deshalb erscheint derselbe Fehler nur einmal, bis er weg ist oder sich ändert.
  const failedHooks = new Map();   // '<modul>:<haken>' -> letzter Fehlertext
  function contribution(m, hook) {
    if (typeof m[hook] !== 'function') return undefined;
    const key = `${m.name}:${hook}`;
    try {
      const value = m[hook]();
      failedHooks.delete(key);
      return value;
    } catch (err) {
      const text = err && err.message !== undefined ? err.message : String(err);
      if (failedHooks.get(key) !== text) { failedHooks.set(key, text); report(m.name, hook, err); }
      return undefined;
    }
  }

  // Hülle um app für die Routen eines Moduls: Die Routen landen wie bisher direkt in app (Reihenfolge, Vertragstest),
  // ihre Handler fangen aber Fehler ab. Antwort dann 500 mit kurzem JSON ohne Stack (Nutzer, 29.11.2026).
  const ROUTE_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all', 'use']);
  function guardHandler(name, fn) {
    // unverändert: Fehler-Middleware (4 Argumente) sowie Router und Unter-Apps (eigene handle-Funktion; Express erkennt
    // Unter-Apps an handle und set, eine Hülle würde das verdecken)
    if (typeof fn !== 'function' || fn.length === 4 || typeof fn.handle === 'function') return fn;
    return function guarded(req, res, next) {
      const fail = err => {
        report(name, `${req.method} ${req.path}`, err);
        if (!res.headersSent) res.status(500).json({ error: 'Interner Fehler', module: name });
      };
      try {
        const result = fn(req, res, next);
        if (result && typeof result.then === 'function') result.then(undefined, fail);
      } catch (err) {
        fail(err);
      }
    };
  }
  function guardedApp(app, name) {
    if (!app || (typeof app !== 'object' && typeof app !== 'function')) return app;   // z. B. Platzhalter in Tests
    return new Proxy(app, {
      get(target, prop) {
        const value = target[prop];
        if (!ROUTE_METHODS.has(prop) || typeof value !== 'function') return typeof value === 'function' ? value.bind(target) : value;
        return (...args) => value.apply(target, args.map(a => guardHandler(name, a)));
      },
    });
  }

  return {
    events,
    // Namen müssen eindeutig sein; overview() legt jedes Modul unter seinem Namen in /api/admin/overview ab,
    // der Name darf deshalb kein Feld der Übersicht sein, das server.js selbst noch setzt (z. B. stream).
    add(mod) {
      if (modules.some(m => m.name === mod.name)) throw new Error(`Modul ${mod.name} ist schon angemeldet`);
      if (closed.size) throw new Error(`Modul ${mod.name} kommt zu spät: ${[...closed].join(', ')} schon eingehängt – add() vor dem Einhängen aufrufen`);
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
      for (const hook of ['start', 'stop']) if (mod[hook] !== undefined && typeof mod[hook] !== 'function') throw new Error(`Modul ${mod.name}: ${hook} ist keine Funktion`);
      for (const old of ['isQuiet', 'pollPaths']) if (mod[old] !== undefined) throw new Error(`Modul ${mod.name}: ${old} gibt es nicht mehr, stattdessen quiet (Z9)`);
      for (const hook of ['overview', 'overviewFields', 'statusFields']) if (mod[hook] !== undefined && typeof mod[hook] !== 'function') throw new Error(`Modul ${mod.name}: ${hook} ist keine Funktion`);
      for (const q of mod.quiet === undefined ? [] : [].concat(mod.quiet)) {
        const listOk = v => v === undefined || (Array.isArray(v) && v.every(x => typeof x === 'string'));
        if (!q || typeof q !== 'object' || !listOk(q.paths) || !listOk(q.prefixes) || (q.debug !== undefined && typeof q.debug !== 'function')) {
          throw new Error(`Modul ${mod.name}: quiet braucht paths/prefixes als Liste von Pfaden und debug als Funktion`);
        }
      }
      for (const [type, t] of Object.entries(mod.effectTypes || {})) {
        if (!t || typeof t.describe !== 'function') throw new Error(`Modul ${mod.name}: Effekttyp ${type} braucht describe`);
        const other = modules.find(m => Object.hasOwn(m.effectTypes || {}, type));
        if (other) throw new Error(`Modul ${mod.name}: Effekttyp ${type} hat schon Modul ${other.name} angemeldet`);
      }
      if (mod.switchable && typeof mod.switchable.name !== 'string') throw new Error(`Modul ${mod.name}: switchable braucht einen Namen`);
      for (const [key, f] of Object.entries(mod.chatFeatures || {})) {
        if (!f || typeof f.name !== 'string') throw new Error(`Modul ${mod.name}: Chat-Funktion ${key} braucht einen Namen`);
      }
      // Schalter und Chat-Funktionen an den Kern (core/state.js, core/chat.js); der wirft bei doppelten Schlüsseln
      if (mod.switchable) {
        if (!options.onSwitchable) throw new Error(`Modul ${mod.name}: switchable, aber kein Modul-Schalter im Kern`);
        options.onSwitchable(mod.name, mod.switchable);
      }
      for (const [key, f] of Object.entries(mod.chatFeatures || {})) {
        if (!options.onChatFeature) throw new Error(`Modul ${mod.name}: chatFeatures, aber kein Chat-Versand im Kern`);
        options.onChatFeature(key, f);
      }
      modules.push(mod);
      for (const [event, fn] of Object.entries(mod.on || {})) events.on(event, mod.name, fn);
      return mod;
    },
    // parts (nur mit Namen): nur diese Teile der Routen (Index in der Liste), an ihrer bisherigen Stelle; die übrigen hängt ein
    // späterer Aufruf ein, wie bei den Schritten nach dem Welcome
    mountRoutes(app, phase, name, parts) {
      const partsOf = m => [].concat((m.routes || {})[phase] || []);
      if (name && parts) {
        if (closed.has(`routes-${phase}`)) throw new Error(`routes-${phase} ist schon eingehängt – Modul ${name} kommt zu spät`);
        const m = modules.find(x => x.name === name);
        if (!m) throw new Error(`Modul ${name} ist nicht angemeldet`);
        for (const i of parts) {
          const fn = partsOf(m)[i], key = `${phase}:${name}#${i}`;
          if (typeof fn !== 'function') throw new Error(`Modul ${name} hat keinen Routen-Teil ${i} (${phase})`);
          if (placedParts.has(key)) throw new Error(`routes-${phase}: Teil ${i} von Modul ${name} ist schon eingehängt`);
          placedParts.add(key);
          fn(guardedApp(app, m.name));
        }
        return;
      }
      for (const m of pick(`routes-${phase}`, name, true)) {
        partsOf(m).forEach((fn, i) => { if (typeof fn === 'function' && !placedParts.has(`${phase}:${m.name}#${i}`)) fn(guardedApp(app, m.name)); });
      }
    },
    // phase 'welcome': Schritte nach dem Welcome; 'handlers': Empfänger je Ereignistyp.
    // steps (nur mit Namen): bei 'welcome' nur diese Schritte des Moduls (Index in afterWelcome), bei 'handlers' nur die
    // Empfänger dieser Ereignistypen, jeweils an ihrer bisherigen Stelle (Übergang, z. B. erst die Abos, später der
    // Ausgangsstand; Statistik-Empfänger zwischen denen anderer Bereiche); die übrigen hängt ein späterer Aufruf ein.
    mountEventSub(eventsub, phase, name, steps) {
      if (phase === 'welcome' && name && steps) {
        if (closed.has('eventsub-welcome')) throw new Error(`eventsub-welcome ist schon eingehängt – Modul ${name} kommt zu spät`);
        const m = modules.find(x => x.name === name);
        if (!m) throw new Error(`Modul ${name} ist nicht angemeldet`);
        const all = (m.eventsub || {}).afterWelcome || [];
        for (const i of steps) {
          if (typeof all[i] !== 'function') throw new Error(`Modul ${name} hat keinen Schritt ${i} nach dem Welcome`);
          if (placedSteps.has(`${name}#${i}`)) throw new Error(`eventsub-welcome: Schritt ${i} von Modul ${name} ist schon eingehängt`);
          placedSteps.add(`${name}#${i}`);
          eventsub.afterWelcome(m.name, all[i]);
        }
        return;
      }
      if (phase === 'handlers' && name && steps) {
        if (closed.has('eventsub-handlers')) throw new Error(`eventsub-handlers ist schon eingehängt – Modul ${name} kommt zu spät`);
        const m = modules.find(x => x.name === name);
        if (!m) throw new Error(`Modul ${name} ist nicht angemeldet`);
        const all = (m.eventsub || {}).on || {};
        for (const type of steps) {
          if (typeof all[type] !== 'function') throw new Error(`Modul ${name} hat keinen Empfänger für ${type}`);
          if (placedTypes.has(`${name}@${type}`)) throw new Error(`eventsub-handlers: Empfänger ${type} von Modul ${name} ist schon eingehängt`);
          placedTypes.add(`${name}@${type}`);
          eventsub.on(type, m.name, all[type]);
        }
        return;
      }
      for (const m of pick(`eventsub-${phase}`, name, true)) {
        const es = m.eventsub || {};
        if (phase === 'welcome') (es.afterWelcome || []).forEach((fn, i) => { if (!placedSteps.has(`${m.name}#${i}`)) eventsub.afterWelcome(m.name, fn); });
        else for (const [type, fn] of Object.entries(es.on || {})) { if (!placedTypes.has(`${m.name}@${type}`)) eventsub.on(type, m.name, fn); }
      }
    },
    // Lebenszyklus (ADR 0027, Abschnitt 7): start() einmal je Modul, mit Namen an der bisherigen Stelle (Übergang),
    // ohne Namen die übrigen; stop() alle beim Beenden. Ein Fehler erscheint mit Modulname und hält die übrigen nicht auf.
    start(name) {
      for (const m of pick('start', name, true)) runHook(m, 'start');
    },
    stop() {
      for (const m of modules) runHook(m, 'stop');
    },
    // true, wenn ein Modul den Befehl übernommen hat
    handleConsole(cmd, parts) {
      for (const m of modules) {
        const command = (m.consoleCommands || []).find(c => c.name === cmd);
        if (command) {
          try {
            const result = command.handle(parts);
            if (result && typeof result.then === 'function') result.then(undefined, err => report(m.name, `Konsolenbefehl ${cmd}`, err));
          } catch (err) {
            report(m.name, `Konsolenbefehl ${cmd}`, err);
          }
          return true;
        }
      }
      return false;
    },
    // Chat-Nachricht an den passenden Befehl eines Moduls; true, wenn ein Modul den Befehl kennt.
    // opts.isMod(evt): Mod oder Broadcaster (für modOnly). Fehler im Befehl: Logzeile mit Modulname, die Kette läuft weiter.
    // name: nur dieses Modul, an seiner bisherigen Stelle in der Befehlskette von server.js (Übergang wie helpLines);
    // der Aufruf ohne Namen danach lässt es aus.
    async handleChat(evt, opts = {}, name) {
      if (!evt || !evt.message || typeof evt.message.text !== 'string') return false;
      if (evt.source_broadcaster_user_id && evt.source_broadcaster_user_id !== evt.broadcaster_user_id) return false;   // Shared Chat
      const words = evt.message.text.trim().split(/\s+/);
      const word = words[0].toLowerCase();
      for (const m of pick('chat', name)) {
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
    // true: erfolgreicher Abruf erscheint nicht im HTTP-Protokoll (Haken quiet); httpDebug: Schalter "http debug on"
    isQuiet(req, res, httpDebug = false) {
      if (res.statusCode >= 400) return false;
      return modules.flatMap(m => (m.quiet === undefined ? [] : [].concat(m.quiet))).some(q => {
        if (q.getOnly !== false && req.method !== 'GET') return false;
        const p = q.ignoreCase ? String(req.path).toLowerCase() : req.path;
        const hit = (q.paths || []).includes(p) || (q.prefixes || []).some(x => p.startsWith(x));
        if (!hit) return false;
        return typeof q.debug === 'function' ? !q.debug() : !httpDebug;
      });
    },
    silentEffectsVisible() {
      return modules.some(m => typeof m.showsSilentEffects === 'function' && m.showsSilentEffects());
    },
    // Effekttypen der Module (Haken effectTypes) für core/effects.js: still (kein Log, kein Event-Log, keine Statistik)
    // und Text der Logzeile; unbekannte Typen: nicht still, Text undefined (der Aufrufer nimmt dann die Metadaten)
    isSilentEffect(type) {
      return modules.some(m => Boolean((m.effectTypes || {})[type]?.silent));
    },
    describeEffect(type, meta, count) {
      const m = modules.find(x => Object.hasOwn(x.effectTypes || {}, type));
      return m ? m.effectTypes[type].describe(meta, count) : undefined;
    },
    overview() {
      const out = {};
      for (const m of modules) { const part = contribution(m, 'overview'); if (part !== undefined) out[m.name] = part; }
      return out;
    },
    // Felder direkt in der Übersicht bzw. in /status und Übersicht, alle Module zusammen
    overviewFields: () => Object.assign({}, ...modules.map(m => contribution(m, 'overviewFields'))),
    statusFields: () => Object.assign({}, ...modules.map(m => contribution(m, 'statusFields'))),
  };
}

module.exports = { createModuleHost };
