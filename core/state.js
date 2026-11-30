// Kern: gemeinsamer Laufzeitstand (ADR 0027, Schritt 3c, zweiter Teil; Nachtrag 27.11.2026, Abschnitt 4).
// Nur was mindestens zwei Bereiche lesen: Modul-Schalter, Twitch-Kategorie, Shoutouts der Session, !privat-Liste, Stream live.
// Welche Module schaltbar sind, geben server.js (modules, offTexts) und die Module (addModule) an; der Kern kennt keine Funktion selbst.
'use strict';
const fs = require('fs');

// ctx: config (MODULES_FILE, PRIVACY_FILE),
//      modules { key: Name } der schaltbaren Bereiche, die noch in server.js stehen; umgezogene Module melden sich
//      über addModule an (Haken switchable, core/modules.js),
//      order [key, …] Reihenfolge der Schalter in Konsole, Webkonsole und modules.json; nicht genannte stehen dahinter,
//      offTexts { key: Hinweis beim Ausschalten }, sonst „Befehle im Chat werden ignoriert“,
//      events (core/events.js) für 'module.switched', writeJson (writeJsonAtomic) für modules.json und die !privat-Liste,
//      isLive() – Stream läuft (Quelle: Stream-Session, lib/stream-session.js)
function createState(ctx) {
  const { config: c, events } = ctx;
  const names = { ...ctx.modules };
  const offTexts = { ...(ctx.offTexts || {}) };
  const order = ctx.order || [];

  // Schlüssel in der festen Reihenfolge, danach die übrigen in Anmeldereihenfolge
  function ordered(obj) {
    const keys = [...order.filter(k => Object.hasOwn(obj, k)), ...Object.keys(obj).filter(k => !order.includes(k))];
    return Object.fromEntries(keys.map(k => [k, obj[k]]));
  }

  // ── Modul-Schalter (modules.json) ──
  // Fehlende oder defekte Datei, fehlender Eintrag: Modul an (Verhalten wie vor Einführung der Schalter).
  // Gelesen wird einmal beim Start; später angemeldete Module nehmen ihren Eintrag aus diesem Stand.
  function readSwitchFile() {
    if (!fs.existsSync(c.MODULES_FILE)) return {};
    try {
      const data = JSON.parse(fs.readFileSync(c.MODULES_FILE, 'utf8'));
      return data && typeof data === 'object' ? data : {};
    } catch { return {}; /* defekte Datei: alle Module an */ }
  }
  const switchFile = readSwitchFile();
  const savedSwitch = k => (typeof switchFile[k] === 'boolean' ? switchFile[k] : true);

  function saveModuleSwitches(switches) {
    ctx.writeJson(c.MODULES_FILE, switches);
  }

  let moduleSwitches = ordered(Object.fromEntries(Object.keys(names).map(k => [k, savedSwitch(k)])));

  // Schaltbares Modul anmelden (beim Start, vor dem ersten Umschalten); doppelte Schlüssel werfen
  function addModule(key, name, offText) {
    if (Object.hasOwn(names, key)) throw new Error(`Modul-Schalter ${key} gibt es schon`);
    names[key] = name;
    if (offText) offTexts[key] = offText;
    moduleSwitches = ordered({ ...moduleSwitches, [key]: savedSwitch(key) });
  }

  function isEnabled(key) {
    return moduleSwitches[key];
  }

  function stateLabel(key) {
    return moduleSwitches[key] ? 'aktiviert' : `deaktiviert ("${key} activate" schaltet ein)`;
  }

  // Rückgabe: true, wenn sich etwas geändert hat
  function setModuleSwitch(key, on) {
    const name = names[key];
    if (moduleSwitches[key] === on) {
      console.log(`${name} ist bereits ${on ? 'aktiviert' : 'deaktiviert'}`);
      return false;
    }
    moduleSwitches = { ...moduleSwitches, [key]: on };
    saveModuleSwitches(moduleSwitches);
    console.log(`${name} ${on ? 'aktiviert' : `deaktiviert – ${offTexts[key] || 'Befehle im Chat werden ignoriert'}`} (gespeichert, gilt auch nach Neustart)`);
    return true;
  }

  // Für Konsole und Webkonsole. Die Folgen für das jeweilige Modul hängen an 'module.switched' (Katalog in ARCHITEKTUR.md).
  function switchModule(key, on) {
    const changed = setModuleSwitch(key, on);
    events.emit('module.switched', { key, on, changed });
    return changed;
  }

  // ── Twitch-Kategorie des eigenen Kanals ──
  let category = null;              // null = unbekannt
  let categoryChangedAt = null;     // wann sie sich zuletzt geändert hat (ISO), für /api/twitch/channel
  let categoryConfirmedAt = null;   // wann der Server sie zuletzt bestätigt hat (Abruf oder channel.update)

  // Rückgabe: true, wenn sich die Kategorie geändert hat; bestätigt wird sie in jedem Fall
  function setCategory(name) {
    categoryConfirmedAt = new Date().toISOString();
    if (name === category) return false;
    category = name;
    categoryChangedAt = categoryConfirmedAt;
    return true;
  }

  // ── Shoutouts dieser Stream-Session (Twitch-ID) ──
  // Raid-Shoutout und Whitelist-Shoutout teilen sich den Merker (docs/BUGS.md, 03.11.2026), deshalb im gemeinsamen Stand.
  // Nur im Arbeitsspeicher; geleert bei stream.online (modules/whitelist).
  const shoutedOut = new Set();

  // ── !privat-Liste: { "<userId>": "<ISO-Zeitpunkt>" } ──
  // Fehlt die Datei oder ist sie ungültig: leer
  function loadPrivacyOptouts() {
    if (!fs.existsSync(c.PRIVACY_FILE)) return {};
    try {
      const data = JSON.parse(fs.readFileSync(c.PRIVACY_FILE, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      console.warn(`[Privat] ${c.PRIVACY_FILE} ist unlesbar – niemand gilt als privat, bis die Datei repariert ist`);
      return {};
    }
  }

  const privacyOptouts = loadPrivacyOptouts();

  function isPrivateUser(userId) {
    return Object.hasOwn(privacyOptouts, String(userId));
  }

  // Nur im Arbeitsspeicher; gespeichert wird mit savePrivacyOptouts (wirft bei Fehler, der Aufrufer meldet ihn)
  function setPrivate(userId, on, at = Date.now()) {
    if (on) privacyOptouts[String(userId)] = new Date(at).toISOString();
    else delete privacyOptouts[String(userId)];
  }

  function savePrivacyOptouts() {
    ctx.writeJson(c.PRIVACY_FILE, privacyOptouts);
  }

  return {
    // Modul-Schalter
    isEnabled, stateLabel, switchModule, addModule,
    hasModule: key => Object.hasOwn(names, key),
    moduleSwitches: () => ({ ...moduleSwitches }),
    // Kategorie
    category: () => category,
    categoryChangedAt: () => categoryChangedAt,
    categoryConfirmedAt: () => categoryConfirmedAt,
    setCategory,
    // Shoutouts dieser Stream-Session
    wasShoutedOut: id => shoutedOut.has(id),
    markShoutedOut: id => { shoutedOut.add(id); },
    unmarkShoutedOut: id => { shoutedOut.delete(id); },
    clearShoutouts: () => { shoutedOut.clear(); },
    // !privat
    isPrivateUser, setPrivate, savePrivacyOptouts,
    privateUserIds: () => Object.keys(privacyOptouts),
    // Stream
    isLive: () => Boolean(ctx.isLive()),
  };
}

module.exports = { createState };
