// UBOAT-Crew: neuesten Spielstand einlesen, Ordner beobachten, Zuschauer zuordnen, Soldbuch formulieren.
// ADR 0016, Spec docs/specs/uboat-personalakte.md. Liest nur; schreibt nie in den Saves-Ordner.
'use strict';
const fs = require('fs');
const path = require('path');
const { parseSave, parseLocales, localize } = require('./uboat-save');
const { campaignKey } = require('./uboat-history');

const LOCALES_RELATIVE = path.join('..', 'Data Sheets', 'UBOAT - Locales.dat');
// Feld "status" der Personaldaten, Enum PlayableCharacterStatus im Spielcode: Reserve = 0, Onboard = 1, Deceased = 2
const STATUS_LABELS = { 0: 'in Reserve', 1: 'an Bord', 2: 'gefallen' };
// Zustände mit der Schnittstelle IWoundedStatus im Spielcode (Patch 21). Als Eintrag in "statuses" noch in keinem
// echten Spielstand gesehen [UNGEKLÄRT: Name im Spielstand beim ersten Verwundeten prüfen].
const WOUNDED_STATUS_LABELS = { Bleeding: 'verwundet', Treatment: 'verwundet', Hospitalization: 'im Krankenhaus' };

// "UI/Accomplishments/Sunk Ship Freighter" -> "Sunk Ship Freighter" (Art der Leistung, für Gruppierung auf der Website)
function accomplishmentKind(key) { return String(key || '').slice(String(key || '').lastIndexOf('/') + 1); }

function normalizeName(s) {
  return String(s || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

// "1941-03-12" -> "12.03.1941" ohne Zeitzonen-Umrechnung (Spielzeit-Datum, nicht formatDateDe aus server.js)
function formatIsoDateDe(iso) { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; }
const FALLBACK_TRIES = 3;   // beim Rückfall höchstens so viele ältere Spielstände versuchen

// Uhrzeit für Logzeilen, z. B. „23:05“
function clockDe(ms) { return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }

// Messung eines Einlesens (Issue #92) als Text für Log und Konsole
function formatLoad(m) {
  const mb = (m.bytes / 1048576).toFixed(1).replace('.', ',');
  return `${m.totalMs} ms blockiert (lesen ${m.readMs}, auswerten ${m.parseMs}, aufbereiten ${m.buildMs} ms), ${mb} MB, Rechenzeit ${m.cpuMs} ms`;
}

function formatStand(ms) {
  const d = new Date(ms);
  const date = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `${date} ${time} Uhr`;
}

// options: { savesDir, knownGameVersions, hiddenSkills, settleMs, pollMs, freshMs, minIntervalMs, fallbackMaxAgeMs, log(level, msg), logIfChanged(key, msg, level), onLoad(state), history }
// minIntervalMs (Issue #92): neue Spielstände frühestens so lange nach dem letzten Einlesen lesen; Start und reload() sofort
// fallbackMaxAgeMs (Issue #92): beim Start einen nächstälteren Spielstand nehmen, wenn der neueste nicht lesbar ist, aber nur
//   bis zu diesem Abstand zum neuesten (dessen Kampagne ist ja nicht lesbar); 0 = kein Rückfall
// onLoad: nach jedem erfolgreich eingelesenen Spielstand (Stream-Kartei, ADR 0026)
// history (optional, Stufe 1c): { observe(res), figure(campaignKey, name, birthTicks) -> {patrols, background},
//   rememberMods(campaignKey, list, savedAtMs), keptMods(campaignKey) -> {list, savedAt} | null } – Verlauf je Kampagne; die letzten beiden optional
// Aktive Mods des Spielstands (Stream-Kartei, Nutzer 24.11.2026). Art aus der ID: das Spiel selbst, DLC, Steam Workshop
// (ID "steam:<Nummer>") oder anderes (z. B. eingebaute Pakete wie custom-music, lokale Mods). Reihenfolge wie im Spielstand.
function toMods(list) {
  if (!Array.isArray(list)) return null;
  return list.map(({ id, name }) => {
    const ws = /^steam:(\d+)$/.exec(id);
    const kind = id === 'uboat' ? 'game' : /^uboat\.dlc\./.test(id) ? 'dlc' : ws ? 'workshop' : 'other';
    return { id, name, kind, workshopId: ws ? ws[1] : null };
  });
}

function createUboatCrew(options) {
  const { savesDir, knownGameVersions = [], hiddenSkills = [], settleMs = 3000, pollMs = 60000, freshMs = 60 * 60 * 1000, minIntervalMs = 0, fallbackMaxAgeMs = 0,
    onLoad = () => {}, history = null } = options;
  const log = options.log || ((level, msg) => (level === 'warn' ? console.warn : console.log)(msg));
  const logIfChanged = options.logIfChanged || ((key, msg, level) => log(level, msg));
  // modsSavedAt: Speicherzeit des Spielstands, aus dem die Mod-Liste stammt (älter als savedAt: gesicherte Liste der Kampagne, Issue #215)
  // modsProblem: warum die Liste dieses Spielstands nicht gilt, sonst null
  // descriptions: { skills: {Bezeichnung: Text}, traits: {…} } für die Fähigkeiten und Charakterzüge der gelesenen Figuren, Schlüssel wie
  //   in skills/traits; ohne Spieltexte null (Issue #225)
  // textsMissing: Spieltexte (Locales.dat) fehlten beim Einlesen, Bezeichnungen sind englisch (Stream-Kartei veröffentlicht dann nicht)
  // lastLoad: Messung des letzten Einlesens (Issue #92); fallbackFrom: neuester, nicht lesbarer Spielstand bei einem Rückfall
  const state = { source: null, savedAt: null, loadedAt: null, gameVersion: null, crew: [], career: null, descriptions: null, mods: null, modsSavedAt: null, modsProblem: null, campaign: null, error: null, textsMissing: false,
    lastLoad: null, fallbackFrom: null };
  let loadedKey = null, failedKey = null, observed = null, checkTimer = null, pollTimer = null, watcher = null;
  let lastReadAt = null, waitNoted = null;   // Mindestabstand: letztes vollständiges Lesen, angekündigter Spielstand
  let locales = null, lastParsed = null, localesMissing = false;
  const warnedVersions = new Set();

  // Die Mod „Auto Clearing Cache“ löscht „Data Sheets“ nach jedem Spielende, das Spiel legt den Ordner beim Start neu an
  // (Nutzer, 21.12.2026; Spec uboat-personalakte.md). Die Texte gibt es also nur, solange das Spiel läuft.
  // Fehlen sie, versucht load() es bei jedem neuen Spielstand erneut. Gewarnt wird einmal je Ausfall (announce: auch bei uboat reload).
  function loadLocales({ announce = false } = {}) {
    const file = path.join(savesDir, LOCALES_RELATIVE);
    try {
      locales = parseLocales(fs.readFileSync(file));
      if (localesMissing) log('log', '[UBOAT] Spieltexte wieder gefunden – Eigenschaften wieder in der Spielsprache');
      localesMissing = false;
    } catch {
      locales = { skills: new Map(), traits: new Map(), texts: new Map(), skillDescriptions: new Map(), traitDescriptions: new Map() };
      if (!localesMissing || announce) log('warn', `[UBOAT] Spieltexte nicht gefunden (${file}) – Eigenschaften werden englisch angezeigt; neuer Versuch bei jedem Spielstand (das Spiel legt sie beim Speichern wieder an)`);
      localesMissing = true;
    }
  }

  // Charakterzüge laut Spieltexten (Locales/UI/CrewListUI) je Figur mitgeben: festes Merkmal beim Erkennen von Umbenennungen
  function withTraitKeys(res) {
    if (!locales) loadLocales();
    const keys = [...locales.traits.keys()];
    if (keys.length) for (const c of res.crew) c.traitKeys = keys;
    return res;
  }

  // Beschreibungen sammeln, während toMember die Bezeichnungen vergibt (gleiche Bezeichnung: die erste gilt, wie in der Liste)
  const newDescriptions = () => ({ skills: {}, traits: {} });
  function note(target, label, text) { if (target && text && !(label in target)) target[label] = text; }
  function buildCrew(res, campKey) {
    const descs = newDescriptions();
    state.crew = res.crew.map(c => toMember(c, campKey, descs));
    state.descriptions = localesMissing ? null : descs;
  }

  function toMember(c, key = null, descs = null) {
    const kept = history && key ? history.figure(key, c.name, c.birthTicks) : { patrols: null, background: null };
    const classLabel = c.characterClass ? (locales.skills.get(c.characterClass) || c.characterClass) : null;
    const traits = [], skills = [];
    let woundLabel = null;
    const notRevealed = new Set(c.hiddenStatuses || []);
    for (const s of c.statuses) {
      if (WOUNDED_STATUS_LABELS[s]) { if (!woundLabel || s === 'Hospitalization') woundLabel = WOUNDED_STATUS_LABELS[s]; continue; }
      // Im Spiel noch nicht aufgedeckt (Charakterzüge): nicht verraten, weder im Soldbuch noch auf der Website
      if (notRevealed.has(s)) continue;
      if (hiddenSkills.includes(s) || s === c.characterClass) continue;
      if (locales.traits.has(s)) { const label = locales.traits.get(s); if (!traits.includes(label)) traits.push(label); note(descs && descs.traits, label, locales.traitDescriptions.get(s)); }
      else if (locales.skills.has(s)) { const label = locales.skills.get(s); if (!skills.includes(label)) skills.push(label); note(descs && descs.skills, label, locales.skillDescriptions.get(s)); }
    }
    return {
      name: c.name, type: c.type, typeLabel: c.typeLabel, characterClass: c.characterClass, classLabel,
      level: c.level, experiencePoints: c.experiencePoints, experiencePointsFromLastPatrol: c.experiencePointsFromLastPatrol,
      born: c.born, decorations: c.decorations, died: c.died, traits, skills, status: c.status, statusLabel: STATUS_LABELS[c.status] || null,
      wounded: Boolean(woundLabel), woundLabel,
      // Lebenslauf: Argument 0 ist der Name bei der Anwerbung; eingesetzt wird der heutige Name.
      // Hat das Spiel ihn gelöscht (nach den ersten Aufträgen), gilt der gesicherte aus dem Verlauf.
      background: localize(locales.texts, c.background || kept.background, { 0: c.name }),
      // Feindfahrten, in denen die Figur auf See an Bord war (Verlauf); null ohne Verlauf
      patrols: kept.patrols,
      decorationNames: (c.decorationNames || []).map(n => locales.texts.get(`Items/${n}`) || n),
      accomplishments: (c.accomplishments || []).map(a => ({ kind: accomplishmentKind(a.key), text: localize(locales.texts, a) || a.args.filter(x => typeof x === 'string').join(', ') || accomplishmentKind(a.key) })),
    };
  }

  // Karriere: Boot, Zahlen, Gedenktafeln, Versenkungen (deutsch). Ohne Karriere im Spielstand: null.
  function toCareer(k, crew) {
    if (!k) return null;
    const t = key => locales.texts.get(key) || null;
    const dates = new Map(k.events.filter(e => e.id && e.date).map(e => [e.id, e.date]));
    // Schiffsart: aus dem Bauplan der Versenkung (Issue #227). Nur wenn der nicht lesbar ist, aus den Leistungen der Crew
    // ("Versenkung von Frachter „X“" bzw. Argument Entities/<Art>), auch der Gefallenen; dann nur für Namen, die unter den
    // Versenkungen einmal vorkommen (beobachtet: „SS A. J. Cassatt“ in drei Feindfahrten). Das Spiel vergibt nicht für jede
    // Versenkung eine Leistung; ohne beides bleibt die Art leer.
    const nameCount = new Map();
    for (const s of k.sinkings) if (s.name) nameCount.set(s.name, (nameCount.get(s.name) || 0) + 1);
    const kinds = new Map();
    for (const c of crew) for (const a of c.accomplishments || []) {
      const name = typeof a.args[0] === 'string' ? a.args[0] : null;
      if (!name || kinds.has(name) || nameCount.get(name) !== 1) continue;
      const m = /^UI\/Accomplishments\/Sunk Ship (Freighter|Tanker|Destroyer|Corvette|Battleship|Submarine|Cruiser|Carrier|Frigate|Trawler|Sloop)$/.exec(a.key);
      const ent = a.args.find(x => x && typeof x === 'object' && /^Entities\//.test(x.key));
      const kind = m ? `Entities/${m[1]}` : ent ? ent.key : null;
      if (kind && t(kind)) kinds.set(name, t(kind));
    }
    const ship = k.ships[0] || null;
    const ticksToHours = v => (Number.isFinite(v) ? Math.round(v / 3.6e10 * 10) / 10 : null);
    return {
      boat: ship ? {
        name: ship.name, typeLabel: ship.type ? ship.type.replace(/\s*\(Player\)\s*$/, '').replace(/^Type /, 'Typ ') : null,
        commissioned: ship.commissioned, tonnageSunk: ship.tonnageSunk, merchantShipsSunk: ship.merchantShipsSunk,
        warshipsSunk: ship.warshipsSunk, aircraftShotDown: ship.aircraftShotDown,
      } : null,
      stats: {
        startDate: k.startDate, currentPatrol: k.assignmentIndex,
        torpedoesFired: k.torpedoesFired, torpedoHits: k.torpedoHits,
        farthestTorpedoHitM: Number.isFinite(k.farthestTorpedoHit) ? Math.round(k.farthestTorpedoHit) : null,
        deckGunShots: k.deckGunShots, deckGunHits: k.deckGunHits, flakShots: k.flakShots, flakHits: k.flakHits,
        distanceTravelled: Number.isFinite(k.distanceTravelled) ? Math.round(k.distanceTravelled) : null,
        fuelConsumedLitres: Number.isFinite(k.fuelConsumedLitres) ? Math.round(k.fuelConsumedLitres) : null,
        maximumDepthM: Number.isFinite(k.maximumDepth) ? Math.round(k.maximumDepth) : null,
        hoursUnderWater: ticksToHours(k.totalTimeUnderWaterTicks), hoursAtSea: ticksToHours(k.timeOnSeaTicks),
        casualties: k.casualties,
      },
      plaques: k.plaques.map(p => ({ boat: p.boat, port: t(`Entities/${p.port}`) || p.port })),
      sinkings: k.sinkings.map(s => {
        const convoy = /^Convoy #(\d+)/.exec(s.group || '');
        return {
          name: s.name || null, grt: s.grt || null, kindLabel: (s.category && t(`Entities/${s.category}`)) || (!s.category && s.name && kinds.get(s.name)) || null,
          cargoLabel: s.purpose ? (t(`Items/Cargo/${s.purpose}`) || s.purpose) : null,
          convoy: convoy ? `Geleitzug ${convoy[1]}` : null,
          destination: s.destination ? (t(s.destination.key) || null) : null,
          patrol: s.assignmentIndex || null, date: dates.get(s.group) || null, damagedOnly: Boolean(s.damagedOnly),
        };
      }),
    };
  }

  // Mods des Spielstands; gibt er keine sichere Liste her, gilt die letzte sicher gelesene derselben Kampagne (Issue #215)
  function loadMods(res, campKey, savedAt) {
    state.modsProblem = res.mods ? null : res.modsProblem;
    if (res.mods) {
      state.mods = toMods(res.mods); state.modsSavedAt = savedAt;
      if (history && history.rememberMods) { try { history.rememberMods(campKey, res.mods, savedAt); } catch (e) { log('warn', `[UBOAT] Mod-Liste nicht gesichert (${e.message})`); } }
      return;
    }
    const kept = history && history.keptMods ? history.keptMods(campKey) : null;
    state.mods = kept ? toMods(kept.list) : null; state.modsSavedAt = kept ? kept.savedAt : null;
    logIfChanged('uboat-mods', `[UBOAT] Keine Mod-Liste aus dem Spielstand: ${res.modsProblem} – ${kept ? `es gilt die Liste vom ${formatStand(kept.savedAt)}` : 'Mods unbekannt'}`, 'log');
  }

  function newestSave() {
    let best = null;
    let names;
    try { names = fs.readdirSync(savesDir); } catch (e) { return { error: e.message }; }
    for (const n of names) {
      if (!n.toLowerCase().endsWith('.save')) continue;
      try {
        const st = fs.statSync(path.join(savesDir, n));
        if (st.isFile() && (!best || st.mtimeMs > best.mtimeMs)) best = { file: path.join(savesDir, n), name: n, size: st.size, mtimeMs: st.mtimeMs };
      } catch { /* Datei gerade weg */ }
    }
    return best;
  }

  const keyOf = cand => `${cand.file}|${cand.size}|${cand.mtimeMs}`;
  const ms = n => Math.round(n);

  // Ergebnis: true = eingelesen, 'changed' = Datei änderte sich beim Lesen (neuer Versuch nach der Ruhezeit), false = nicht lesbar
  function load(cand) {
    const key = keyOf(cand);
    try {
      const t0 = performance.now(), cpu0 = process.cpuUsage();
      const raw = fs.readFileSync(cand.file);   // in einem Zug lesen, Datei ist danach geschlossen
      // Schrieb das Spiel währenddessen weiter, ist der Inhalt halb: verwerfen, ohne als Fehler zu zählen (Issue #92)
      let after = null;
      try { after = fs.statSync(cand.file); } catch { /* Datei gerade weg */ }
      if (!after || after.size !== cand.size || after.mtimeMs !== cand.mtimeMs || raw.length !== cand.size) {
        log('log', `[UBOAT] Spielstand „${cand.name}“ änderte sich beim Lesen – neuer Versuch nach der Ruhezeit`);
        observed = null; schedule(settleMs);
        return 'changed';
      }
      lastReadAt = Date.now();
      const t1 = performance.now();
      if (!locales || localesMissing) loadLocales();
      const res = withTraitKeys(parseSave(raw));
      const t2 = performance.now();
      // Verlauf (Stufe 1c): Lebensläufe sichern, Feindfahrten je Person nachhalten – vor dem Aufbau der Crew
      const campKey = campaignKey(res.career);
      if (history) { try { history.observe(res); } catch (e) { log('warn', `[UBOAT] Verlauf nicht aktualisiert (${e.message})`); } }
      lastParsed = { res, campKey };
      state.source = cand.name; state.savedAt = cand.mtimeMs; state.loadedAt = Date.now(); state.campaign = campKey;
      state.gameVersion = res.gameVersion; buildCrew(res, campKey); state.error = null; state.textsMissing = localesMissing;
      try { state.career = toCareer(res.career, res.crew); } catch (e) { state.career = null; log('warn', `[UBOAT] Karrieredaten nicht lesbar (${e.message}) – Crew bleibt`); }
      loadMods(res, campKey, cand.mtimeMs);
      loadedKey = key; failedKey = null; state.fallbackFrom = null;
      // Messung (Issue #92): So lange stand der Server still, aufgeteilt nach Lesen, Auswerten und Aufbereiten
      const t3 = performance.now(), cpu = process.cpuUsage(cpu0);
      state.lastLoad = { at: new Date().toISOString(), totalMs: ms(t3 - t0), readMs: ms(t1 - t0), parseMs: ms(t2 - t1), buildMs: ms(t3 - t2), bytes: raw.length, cpuMs: ms((cpu.user + cpu.system) / 1000) };
      log('log', `[UBOAT] Spielstand „${cand.name}“ eingelesen (Stand ${formatStand(cand.mtimeMs)}, ${state.crew.length} Crewmitglieder, Spielversion ${res.gameVersion || 'unbekannt'})`);
      log('log', `[UBOAT] Einlesen: ${formatLoad(state.lastLoad)}`);
      if (knownGameVersions.length && !knownGameVersions.includes(res.gameVersion) && !warnedVersions.has(res.gameVersion)) {
        warnedVersions.add(res.gameVersion);
        log('warn', `[UBOAT] Ungetestete Spielversion „${res.gameVersion || 'unbekannt'}“ – Daten bitte prüfen (uboat show)`);
      }
      try { onLoad(state); } catch (e) { log('warn', `[UBOAT] Folgeschritt nach dem Einlesen gescheitert: ${e.message}`); }
      return true;
    } catch (e) {
      if (failedKey !== key) log('warn', `[UBOAT] Spielstand „${cand.name}“ nicht lesbar (${e.message}) – letzter gültiger Stand bleibt`);
      failedKey = key; state.error = e.message;
      return false;
    }
  }

  // Liest erst, wenn Größe und Änderungszeit seit settleMs unverändert sind, und frühestens minIntervalMs nach dem letzten Lesen.
  function check() {
    checkTimer = null;
    const cand = newestSave();
    if (!cand || cand.error) { if (cand && cand.error) state.error = cand.error; return; }
    const key = keyOf(cand);
    if (key === loadedKey || key === failedKey) return;
    const now = Date.now();
    if (observed && observed.key === key && now - observed.since >= settleMs) {
      const wait = lastReadAt === null ? 0 : lastReadAt + minIntervalMs - now;
      if (wait > 0) {
        if (waitNoted !== key) { waitNoted = key; log('log', `[UBOAT] Neuer Spielstand „${cand.name}“ – gelesen wird um ${clockDe(now + wait)} Uhr (höchstens alle ${Math.round(minIntervalMs / 60000)} min)`); }
        schedule(wait);
        return;
      }
      observed = null; load(cand); return;
    }
    if (!observed || observed.key !== key) observed = { key, since: now };
    schedule(settleMs);
  }
  function schedule(ms) { if (!checkTimer) checkTimer = setTimeout(check, ms); }

  // Rückfall beim Start (Issue #92, Nutzer 02.12.2026): Ist der neueste Spielstand nicht lesbar, den nächstälteren nehmen, bis ein
  // neuer lesbarer kommt. Höchstens UBOAT_FALLBACK_TRIES Versuche, weil jeder den Server kurz anhält.
  function loadFallback(newest, newestResult) {
    let names = [];
    try { names = fs.readdirSync(savesDir).filter(n => n.toLowerCase().endsWith('.save') && n !== newest.name); } catch { return; }
    const older = [];
    for (const n of names) {
      try {
        const st = fs.statSync(path.join(savesDir, n));
        if (st.isFile() && st.mtimeMs < newest.mtimeMs && newest.mtimeMs - st.mtimeMs <= fallbackMaxAgeMs) older.push({ file: path.join(savesDir, n), name: n, size: st.size, mtimeMs: st.mtimeMs });
      } catch { /* Datei gerade weg */ }
    }
    older.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const cand of older.slice(0, FALLBACK_TRIES)) {
      if (load(cand) !== true) continue;
      if (newestResult === false) failedKey = keyOf(newest);   // erst ein geänderter neuester Stand wird wieder gelesen
      state.fallbackFrom = newest.name;
      log('warn', `[UBOAT] Rückfall: neuester Spielstand „${newest.name}“ nicht lesbar, es gilt „${cand.name}“ (Stand ${formatStand(cand.mtimeMs)}) bis zum nächsten lesbaren`);
      return;
    }
    if (older.length) log('warn', `[UBOAT] Kein Rückfall möglich: auch ältere Spielstände der letzten ${Math.round(fallbackMaxAgeMs / 3600000)} Std. nicht lesbar`);
  }

  return {
    start() {
      loadLocales({ announce: true });
      const cand = newestSave();
      if (cand && cand.error) log('warn', `[UBOAT] Saves-Ordner nicht lesbar: ${cand.error}`);
      else if (!cand) log('log', `[UBOAT] Noch kein Spielstand im Ordner`);
      else {
        const result = load(cand);   // beim Start sofort: das Spiel schreibt dann in der Regel nicht
        if (result !== true && fallbackMaxAgeMs) loadFallback(cand, result);
      }
      try { watcher = fs.watch(savesDir, () => schedule(settleMs)); watcher.on('error', () => {}); }
      catch (e) { log('warn', `[UBOAT] Ordner kann nicht beobachtet werden (${e.message}) – nur Abfrage alle ${Math.round(pollMs / 1000)} s`); }
      pollTimer = setInterval(check, pollMs);
    },
    stop() { if (watcher) watcher.close(); clearInterval(pollTimer); clearTimeout(checkTimer); },
    reload() { loadLocales({ announce: true }); const cand = newestSave(); if (!cand || cand.error) return false; loadedKey = null; failedKey = null; return load(cand); },
    getState() { return state; },

    // Crew aus dem zuletzt gelesenen Spielstand neu aufbauen, z. B. nach dem Übernehmen des Nachlesens (ohne neu zu lesen)
    rebuild() {
      if (!lastParsed) return false;
      buildCrew(lastParsed.res, lastParsed.campKey);
      try { onLoad(state); } catch (e) { log('warn', `[UBOAT] Folgeschritt nach dem Neuaufbau gescheitert: ${e.message}`); }
      return true;
    },

    // Nachlesen (Stufe 1c): alle Spielstände im Ordner, die zur Kampagne des gelesenen Stands gehören, nacheinander
    // lesen. Zwischen zwei Dateien gibt der Server die Ereignisschleife frei (je Datei etwa 1 s Rechenzeit).
    // Ergebnis: { campaign, saves: [{name, mtimeMs, res}], skipped: [{name, reason}] }, älteste zuerst.
    async scanCampaignSaves() {
      const campaign = state.campaign;
      if (!campaign) return { campaign: null, saves: [], skipped: [] };
      let names;
      try { names = fs.readdirSync(savesDir).filter(n => n.toLowerCase().endsWith('.save')); } catch (e) { return { campaign, saves: [], skipped: [{ name: savesDir, reason: e.message }] }; }
      const files = [];
      for (const n of names) { try { files.push({ name: n, mtimeMs: fs.statSync(path.join(savesDir, n)).mtimeMs }); } catch { /* weg */ } }
      files.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const saves = [], skipped = [];
      for (const f of files) {
        await new Promise(resolve => setImmediate(resolve));
        try {
          const res = withTraitKeys(parseSave(fs.readFileSync(path.join(savesDir, f.name))));
          if (campaignKey(res.career) === campaign) saves.push({ ...f, res });
        } catch (e) { skipped.push({ name: f.name, reason: e.message }); }
      }
      return { campaign, saves, skipped };
    },
    hasData() { return state.crew.length > 0; },
    formatLoad,

    // Konsole "uboat verlauf": Person des Verlaufs im zuletzt gelesenen Spielstand suchen (gleicher Name und, falls
    // bekannt, Geburtszeitpunkt) und den Lebenslauf so aufbereiten wie für Soldbuch und Website (heutiger Name eingesetzt).
    // Ergebnis: { member (wie in getState().crew) | null, backgroundSource: 'save' | 'kept' | null, background }
    personDetails(name, birthTicks, keptBackground) {
      if (!locales) loadLocales();
      const crew = lastParsed ? lastParsed.res.crew : [];
      const i = crew.findIndex(c => c.name === name && (!birthTicks || c.birthTicks === birthTicks));
      const c = i >= 0 ? crew[i] : null;
      const source = c && c.background ? 'save' : keptBackground ? 'kept' : null;
      const bg = source === 'save' ? c.background : keptBackground;
      return { member: c ? state.crew[i] || null : null, backgroundSource: source, background: bg ? localize(locales.texts, bg, { 0: name }) : null };
    },

    // map: { login: "Name im Spiel" }. Ergebnis: { member } | { ambiguous: [...] } | null
    findMember(login, displayName, map = {}) {
      const byNorm = key => state.crew.filter(m => normalizeName(m.name) === key);
      const mapped = map[String(login || '').toLowerCase()];
      const tries = [mapped, login, displayName].filter(Boolean).map(normalizeName).filter(Boolean);
      for (const key of tries) {
        const hits = byNorm(key);
        if (hits.length === 1) return { member: hits[0] };
        if (hits.length > 1) return { ambiguous: hits.map(h => h.name) };
      }
      return null;
    },

    // Soldbuch-Text. Stufe und EP nur für Offiziere und Kommandant (bei Matrosen im Spiel nicht aussagekräftig).
    // "Der Eintrag ist aktuell." nur, wenn der Spielstand höchstens freshMs alt ist; sonst kein Hinweis.
    formatAkte(m, now = Date.now()) {
      // Gefallene nicht als "an Bord"/"in Reserve"/"verwundet" führen; das Todesdatum folgt unten
      const where = m.died ? '' : [m.statusLabel, m.woundLabel].filter(Boolean).map(s => `, ${s}`).join('');
      const year = m.born ? `, Jahrgang ${m.born.slice(0, 4)}` : '';
      const details = [];
      if (m.type !== 0) {
        let xp = `Stufe ${m.level}, ${m.experiencePoints} EP`;
        if (m.experiencePointsFromLastPatrol > 0) xp += ` (+${m.experiencePointsFromLastPatrol} letzte Feindfahrt)`;
        details.push(xp);
      }
      if (m.decorations > 0) details.push(`${m.decorations} ${m.decorations === 1 ? 'Auszeichnung' : 'Auszeichnungen'}`);
      const head = `Soldbuch ${m.name}${year} – ${m.typeLabel}${m.classLabel ? ` (${m.classLabel})` : ''}${where}`;
      const parts = [head + (details.length ? `: ${details.join(', ')}` : '') + '.'];
      if (m.traits.length) parts.push(`Charakter: ${m.traits.join(', ')}.`);
      if (m.skills.length) parts.push(`Fähigkeiten: ${m.skills.join(', ')}.`);
      if (m.died) parts.push(`Gefallen am ${formatIsoDateDe(m.died)}.`);
      if (state.savedAt && now - state.savedAt <= freshMs) parts.push('Der Eintrag ist aktuell.');
      return parts.join(' ');
    },
    formatStand,
  };
}

module.exports = { createUboatCrew, normalizeName };
