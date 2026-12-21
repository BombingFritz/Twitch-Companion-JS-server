// Modul UBOAT-Soldbuch (!soldbuch, ADR 0016, docs/specs/uboat-personalakte.md); umgezogen nach ADR 0027, Schritt 4.
// Crew aus dem letzten Spielstand, Zuordnung Twitch-Login -> Name im Spiel, Verlauf je Kampagne (Stream-Kartei 1c).
// Formatlogik und Einlesen in lib/uboat-save.js, lib/uboat-crew.js und lib/uboat-history.js; hier Kategorie,
// Chat-Befehl, Dateien, Konsole und Anzeige.
'use strict';
const fs = require('fs');
const { createUboatCrew, normalizeName } = require('../../lib/uboat-crew');
const uboatHistoryLib = require('../../lib/uboat-history');
const { wasRecentlyTriggered } = require('../../lib/recent');

const UBOAT_CREW_MAP_FILE = './uboat_crew_map.json';       // Zuordnung Twitch-Login -> Name im Spiel (ADR 0016)
const UBOAT_HISTORY_FILE = './uboat_crew_history.json';    // Verlauf je Kampagne: gesicherte Lebensläufe, Feindfahrten je Person (Stream-Kartei 1c)
const UBOAT_COMMAND = '!soldbuch';                // Vergleich ohne Groß-/Kleinschreibung, "!Soldbuch" geht auch
const UBOAT_USER_COOLDOWN_MS = 60 * 1000;         // je Zuschauer höchstens eine Antwort pro Minute
const UBOAT_CATEGORY_NAMES = ['UBOAT'];           // Twitch-Kategorie, in der der Befehl antwortet (Name im Stream vom 11.11.2026 bestätigt)
const UBOAT_SAVE_SETTLE_MS = 3 * 1000;            // Spielstand erst lesen, wenn er so lange unverändert ist
const UBOAT_POLL_MS = 60 * 1000;                  // zusätzlich zur Dateibeobachtung
const UBOAT_MIN_LOAD_INTERVAL_MS = 3 * 60 * 1000; // neue Spielstände höchstens so oft lesen; jedes Einlesen hält den Server kurz an (Issue #92)
const UBOAT_FALLBACK_MAX_AGE_MS = 24 * 60 * 60 * 1000;   // Rückfall beim Start nur auf Spielstände, die höchstens so viel älter sind (Issue #92)
const UBOAT_KNOWN_GAME_VERSIONS = ['2026.1 Patch 21'];   // Parser daran erprobt; andere: Hinweis in der Konsole
const UBOAT_HIDDEN_SKILLS = ['Authority', 'Skipper'];    // in der Akte nicht nennen (Spielmechanik bzw. doppelt zum Typ)
const UBOAT_FRESH_MS = 60 * 60 * 1000;           // Spielstand höchstens so alt: "Der Eintrag ist aktuell." im Soldbuch
// Kein Soldbuch zum Namen: keine Antwort im Chat, nur Hinweis in der Konsole
const UBOAT_TEXT_UNAVAILABLE = 'Die Soldbücher sind gerade nicht verfügbar.';
const OFF = 'UBOAT-Soldbuch: aus (UBOAT_SAVES_DIR in .env setzen)';

// ctx: state (core/state.js: Schalter 'uboat', Kategorie), events (core/events.js: sendet 'uboat.crew'),
//      sendChat (core/chat.js: sendChatMessage), writeJson (writeJsonAtomic), logIfChanged, savesDir (UBOAT_SAVES_DIR aus der .env),
//      formatDate (Datum deutsch, aus server.js), isPrivateLogin(login) (core/privacy-names.js: true/false/null,
//      !privat-Zuschauer sind nicht verknüpfbar)
function createUboatModule(ctx) {
  const KEY = 'uboat';
  // %USERPROFILE% o. Ä. im Pfad aus der .env auflösen (dotenv tut das nicht)
  const savesDir = (ctx.savesDir || '').trim().replace(/%([^%]+)%/g, (m, v) => process.env[v] ?? m);
  const lastAnswerByUser = new Map();   // user_id -> Zeitpunkt der letzten Antwort

  // Verlauf je Kampagne (Stream-Kartei 1c): Lebensläufe, die das Spiel später löscht, und Feindfahrten je Person.
  // Geschrieben nur bei Änderung (neuer Lebenslauf, neue Feindfahrt), also selten.
  function loadHistory() {
    try { return uboatHistoryLib.normalize(JSON.parse(fs.readFileSync(UBOAT_HISTORY_FILE, 'utf8'))); }
    catch { return uboatHistoryLib.emptyHistory(); }
  }
  function saveHistory(h) {
    ctx.writeJson(UBOAT_HISTORY_FILE, h);
  }
  let history = loadHistory();
  let historyPreview = null;   // Nachlesen: Vorschau bis "uboat nachlesen übernehmen" (nur im Arbeitsspeicher)
  const historyAdapter = {
    observe(res) { if (uboatHistoryLib.observe(history, res)) saveHistory(history); },
    figure(key, name, birthTicks) { return uboatHistoryLib.figureOf(history, key, name, birthTicks); },
    rememberMods(key, list, savedAt) { if (uboatHistoryLib.rememberMods(history, key, list, savedAt)) saveHistory(history); },
    keptMods(key) { return uboatHistoryLib.keptMods(history, key); },
  };

  const crew = savesDir
    ? createUboatCrew({
      savesDir,
      knownGameVersions: UBOAT_KNOWN_GAME_VERSIONS,
      hiddenSkills: UBOAT_HIDDEN_SKILLS,
      settleMs: UBOAT_SAVE_SETTLE_MS,
      pollMs: UBOAT_POLL_MS,
      minIntervalMs: UBOAT_MIN_LOAD_INTERVAL_MS,
      fallbackMaxAgeMs: UBOAT_FALLBACK_MAX_AGE_MS,
      freshMs: UBOAT_FRESH_MS,
      onLoad: () => announceCrew(),   // neuer Spielstand, z. B. für die Stream-Kartei
      logIfChanged: ctx.logIfChanged,
      history: historyAdapter,
    })
    : null;

  function loadCrewMap() {
    try {
      const raw = JSON.parse(fs.readFileSync(UBOAT_CREW_MAP_FILE, 'utf8'));
      const map = {};
      for (const [login, name] of Object.entries(raw)) map[login.toLowerCase()] = String(name);
      return map;
    } catch {
      return {};
    }
  }

  function saveCrewMap(map) {
    ctx.writeJson(UBOAT_CREW_MAP_FILE, map);
  }

  // Stand der Crew für andere Bereiche (Katalog „Interne Ereignisse“ in docs/ARCHITEKTUR.md): nach jedem eingelesenen
  // Spielstand und jeder geänderten Zuordnung. Die Empfänger bekommen einen Stand und rufen das Modul nicht auf.
  function announceCrew() {
    ctx.events.emit('uboat.crew', { hasData: Boolean(crew && crew.hasData()), crew: crew ? crew.getState() : null, map: loadCrewMap() });
  }

  function isCategoryActive() {
    const category = ctx.state.category();
    return Boolean(category) && UBOAT_CATEGORY_NAMES.some(n => n.toLowerCase() === category.toLowerCase());
  }

  // Nachlesen alter Spielstände derselben Kampagne: erst Vorschau, gespeichert erst nach Bestätigung (Nutzer, 22.11.2026)
  async function historyScan() {
    if (!crew) { console.log(OFF); return; }
    if (!crew.getState().campaign) { console.log('[UBOAT] Kein Spielstand mit Kampagne gelesen – erst "uboat reload"'); return; }
    console.log(`[UBOAT] Nachlesen: Spielstände der Kampagne ${crew.getState().campaign} werden gelesen (je Datei etwa 1 s) …`);
    const scan = await crew.scanCampaignSaves();
    const pv = uboatHistoryLib.preview(history, scan.saves.map(s => s.res));
    historyPreview = { ...pv, campaign: scan.campaign, results: scan.saves.map(s => s.res) };
    console.log(`[UBOAT] Gelesen: ${scan.saves.length} Spielstände dieser Kampagne${scan.skipped.length ? `, ${scan.skipped.length} nicht lesbar` : ''}`);
    for (const s of scan.saves) {
      const k = s.res.career;
      console.log(`  ${ctx.formatDate(new Date(s.mtimeMs))}  ${s.name}  – Feindfahrt ${k.assignmentIndex}${k.atSea ? ', auf See' : ', im Hafen (zählt nicht)'}`);
    }
    const camp = pv.history.campaigns[scan.campaign] || { patrols: {}, persons: [] };
    console.log(`  Feindfahrten: ${Object.entries(camp.patrols).map(([n, d]) => `${n} (ab ${d || '?'})`).join(', ') || '–'}`);
    if (!pv.diff.length) { console.log('[UBOAT] Nichts Neues gegenüber dem Verlauf – nichts zu übernehmen'); historyPreview = null; return; }
    console.log('[UBOAT] Würde übernommen (Name [früher …]: Feindfahrten an Bord; + neu; L = Lebenslauf gesichert):');
    for (const d of pv.diff) {
      const former = d.names.filter(n => n !== d.name);
      console.log(`  ${d.name}${former.length ? ` [früher ${former.join(', ')}]` : ''}: ${d.patrols.join(', ') || '–'}${d.newPatrols.length ? ` (+${d.newPatrols.join(', ')})` : ''}${d.newBackground ? ' L' : ''}`);
    }
    console.log('[UBOAT] Prüfen und mit "uboat nachlesen übernehmen" speichern oder mit "uboat nachlesen verwerfen" verwerfen');
  }

  function historyApply() {
    if (!historyPreview) { console.log('[UBOAT] Keine Vorschau – erst "uboat nachlesen"'); return; }
    // Auf den aktuellen Verlauf anwenden: Was seit der Vorschau aus neuen Spielständen dazukam, bleibt erhalten
    history = uboatHistoryLib.preview(history, historyPreview.results).history;
    saveHistory(history);
    console.log(`[UBOAT] Nachlesen übernommen: ${historyPreview.diff.length} Figuren ergänzt`);
    historyPreview = null;
    if (crew) crew.rebuild();   // Crew mit Verlauf neu aufbauen; stößt die Stream-Kartei an
  }

  // Kontrolle einer Person: frühere Namen, Feindfahrten, Lebenslauf (Wunsch des Nutzers, 22.11.2026).
  // Liest aus der Vorschau, solange eine offen ist, sonst aus dem gespeicherten Verlauf. Nur lokal in der Konsole,
  // frühere Namen gehen nicht auf die Website.
  function historyShow(query) {
    if (!crew) { console.log(OFF); return; }
    const campaign = crew.getState().campaign;
    if (!campaign) { console.log('[UBOAT] Kein Spielstand mit Kampagne gelesen – erst "uboat reload"'); return; }
    const fromPreview = Boolean(historyPreview && historyPreview.campaign === campaign);
    const h = fromPreview ? historyPreview.history : history;
    const hits = uboatHistoryLib.findPersons(h, campaign, query, normalizeName);
    const where = fromPreview ? 'Vorschau, noch nicht übernommen' : 'gespeicherter Verlauf';
    if (!hits.length) { console.log(`[UBOAT] Verlauf: niemand mit Namen „${query}“ (${where}, Kampagne ${campaign})`); return; }
    console.log(`[UBOAT] Verlauf „${query}“ (${where}, Kampagne ${campaign}): ${hits.length} ${hits.length === 1 ? 'Person' : 'Personen'}`);
    for (const p of hits) {
      const d = crew.personDetails(p.name, p.birth, p.background);
      const former = p.names.filter(n => n !== p.name);
      const born = uboatHistoryLib.birthDate(p.birth);
      const head = [
        former.length ? `früher ${former.join(', ')}` : null,
        born ? `geboren ${ctx.formatDate(born)}` : null,
        d.member ? [d.member.typeLabel, d.member.statusLabel].filter(Boolean).join(', ') : 'nicht im aktuellen Spielstand',
      ].filter(Boolean).join('; ');
      console.log(`  ${p.name} – ${head}`);
      console.log(`    Feindfahrten an Bord: ${p.patrols.length ? `${p.patrols.join(', ')} (${p.patrols.length})` : 'keine'}`);
      const src = { save: 'steht im Spielstand', kept: 'gesichert, im Spielstand nicht mehr vorhanden' }[d.backgroundSource];
      if (!d.background) console.log('    Lebenslauf: keiner, weder im Spielstand noch im Verlauf (Offiziere haben im Spiel oft keinen)');
      else console.log(`    Lebenslauf (${src}): ${d.background.replace(/\s*\n\s*/g, ' / ')}`);
    }
  }

  // "!soldbuch": Soldbuch des eigenen Matrosen. Für alle Zuschauer, nur in der UBOAT-Kategorie.
  // Der Modul-Host erkennt den Befehl am ersten Wort; hier gilt zusätzlich die alte Regel (genau "!soldbuch" oder "!soldbuch " am Anfang).
  async function handleCommand(evt) {
    const text = (evt.message?.text || '').trim().toLowerCase();
    if (!(text === UBOAT_COMMAND || text.startsWith(UBOAT_COMMAND + ' '))) return;
    // Shared Chat: Nachrichten aus fremden Kanälen ignorieren
    if (evt.source_broadcaster_user_id && evt.source_broadcaster_user_id !== evt.broadcaster_user_id) return;

    const login = evt.chatter_user_login;
    if (!crew) {
      console.log(`[UBOAT] ${UBOAT_COMMAND} von @${login} ignoriert – UBOAT_SAVES_DIR nicht gesetzt`);
      return;
    }
    if (!ctx.state.isEnabled(KEY)) {
      console.log(`[UBOAT] ${UBOAT_COMMAND} von @${login} ignoriert – UBOAT-Soldbuch deaktiviert`);
      return;
    }
    if (!isCategoryActive()) {
      console.log(`[UBOAT] ${UBOAT_COMMAND} von @${login} ignoriert – Kategorie „${ctx.state.category() || 'unbekannt'}“`);
      return;
    }
    if (wasRecentlyTriggered(lastAnswerByUser, evt.chatter_user_id || login, UBOAT_USER_COOLDOWN_MS)) {
      console.log(`[UBOAT] ${UBOAT_COMMAND} von @${login} ignoriert – Cooldown (${UBOAT_USER_COOLDOWN_MS / 1000} s)`);
      return;
    }
    if (!crew.hasData()) {
      console.log(`[UBOAT] ${UBOAT_COMMAND} von @${login}: noch kein Spielstand eingelesen`);
      await ctx.sendChat(UBOAT_TEXT_UNAVAILABLE, evt.message_id, KEY);
      return;
    }
    const found = crew.findMember(login, evt.chatter_user_name, loadCrewMap());
    if (found && found.ambiguous) {
      console.warn(`[UBOAT] @${login} passt auf mehrere Crewmitglieder (${found.ambiguous.join(', ')}) – mit "uboat map ${login} <Name im Spiel>" festlegen`);
    }
    if (!found || !found.member) {
      console.log(`[UBOAT] Kein Soldbuch für @${login} (${evt.chatter_user_name || login}) – keine Antwort im Chat; ggf. "uboat map ${login} <Name im Spiel>"`);
      return;
    }
    console.log(`[UBOAT] Soldbuch für @${login}: ${found.member.name}`);
    await ctx.sendChat(crew.formatAkte(found.member), evt.message_id, KEY);
  }

  function printStatus() {
    if (!crew) {
      console.log(`UBOAT-Soldbuch: aus (UBOAT_SAVES_DIR in .env setzen); Schalter: ${ctx.state.stateLabel(KEY)}`);
      return;
    }
    console.log(`UBOAT-Soldbuch: ${ctx.state.stateLabel(KEY)}`);
    const s = crew.getState();
    const map = loadCrewMap();
    const mappedBy = {};
    for (const [login, name] of Object.entries(map)) mappedBy[name.toLowerCase()] = login;
    console.log(`UBOAT-Spielstände: ${savesDir}`);
    console.log(`Spielstand: ${s.source || 'keiner'}${s.savedAt ? ` (Stand ${crew.formatStand(s.savedAt)}, Spielversion ${s.gameVersion || 'unbekannt'})` : ''}${s.error ? ` – letzter Fehler: ${s.error}` : ''}`);
    if (s.fallbackFrom) console.log(`Rückfall: Der neueste Spielstand „${s.fallbackFrom}“ war beim Start nicht lesbar`);
    if (s.lastLoad) console.log(`Letztes Einlesen: ${crew.formatLoad(s.lastLoad)}`);
    console.log(`Kategorie: ${ctx.state.category() || 'unbekannt'} – Befehl ${isCategoryActive() ? 'aktiv' : 'inaktiv'}`);
    const modsFrom = s.modsProblem && s.mods ? `Mods, Liste vom ${crew.formatStand(s.modsSavedAt)}, nicht aus diesem Spielstand: ${s.modsProblem}` : 'Mods im Spielstand';
    if (s.mods) console.log(`${modsFrom} (${s.mods.length}, davon ${s.mods.filter(m => m.kind === 'workshop').length} aus dem Steam Workshop): ${s.mods.map(m => m.name).join(', ')}`);
    else if (s.source) console.log(`Mods im Spielstand: keine Liste (${s.modsProblem})`);
    console.log(`Crew (${s.crew.length}):`);
    s.crew.forEach(m => console.log(` - ${m.typeLabel.padEnd(10)} Stufe ${m.level}  ${m.name}${mappedBy[m.name.toLowerCase()] ? `  ← @${mappedBy[m.name.toLowerCase()]}` : ''}`));
    const crewNames = new Set(s.crew.map(m => m.name.toLowerCase()));
    const orphaned = Object.entries(map).filter(([, name]) => !crewNames.has(name.toLowerCase()));
    if (orphaned.length) console.log(`Zuordnungen ohne passendes Crewmitglied: ${orphaned.map(([l, n]) => `@${l} → ${n}`).join(', ')}`);
  }

  async function handleConsole(parts) {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'show') {
      printStatus();
      return;
    }
    if (sub === 'reload') {
      if (!crew) { console.log(OFF); return; }
      if (!crew.reload()) console.log('[UBOAT] Kein lesbarer Spielstand gefunden');
      return;
    }
    if (sub === 'map' && parts[2] && parts[3]) {
      const login = parts[2].replace(/^@/, '').toLowerCase();
      const name = parts.slice(3).join(' ');
      // !privat-Zuschauer sind nicht verknüpfbar (Stream-Kartei, Nutzer 21.11.2026)
      const isPrivate = await ctx.isPrivateLogin(login);
      if (isPrivate) { console.log(`[UBOAT] @${login} hat !privat eingeschaltet – keine Zuordnung gespeichert`); return; }
      const map = loadCrewMap();
      map[login] = name;
      saveCrewMap(map);
      const known = crew && crew.getState().crew.some(m => m.name.toLowerCase() === name.toLowerCase());
      console.log(`[UBOAT] @${login} → ${name} gespeichert${crew && !known ? ' (Hinweis: im gelesenen Spielstand gibt es kein Crewmitglied mit diesem Namen)' : ''}`
        + `${isPrivate === null ? ' (Hinweis: !privat ließ sich gerade nicht prüfen; die Website blendet !privat-Zuschauer trotzdem aus)' : ''}`);
      announceCrew();
      return;
    }
    if (sub === 'unmap' && parts[2]) {
      const login = parts[2].replace(/^@/, '').toLowerCase();
      const map = loadCrewMap();
      if (!(login in map)) { console.log(`[UBOAT] Für @${login} gibt es keine Zuordnung`); return; }
      delete map[login];
      saveCrewMap(map);
      console.log(`[UBOAT] Zuordnung für @${login} entfernt`);
      announceCrew();   // seit dem Umzug der Kartei (Nutzer, 30.11.2026): auch nach unmap eine Anfrage, veröffentlicht nur bei Änderung
      return;
    }
    if (sub === 'activate') {
      ctx.state.switchModule(KEY, true);
      return;
    }
    if (sub === 'deactivate') {
      ctx.state.switchModule(KEY, false);
      return;
    }
    if (sub === 'nachlesen') {
      const what = (parts[2] || '').toLowerCase();
      if (!what) { await historyScan(); return; }
      if (what === 'übernehmen' || what === 'uebernehmen') { historyApply(); return; }
      if (what === 'verwerfen') { console.log(historyPreview ? '[UBOAT] Vorschau verworfen' : '[UBOAT] Keine Vorschau'); historyPreview = null; return; }
    }
    if (sub === 'verlauf' && parts[2]) {
      historyShow(parts.slice(2).join(' '));
      return;
    }
    console.log('Nutzung: uboat show | uboat reload | uboat map <login> <Name im Spiel> | uboat unmap <login> | uboat nachlesen [übernehmen|verwerfen] | uboat verlauf <Name> | uboat activate | uboat deactivate');
  }

  // UBOAT-Crew aus dem letzten Spielstand (ADR 0016), z. B. für ein späteres Widget „Heute an Bord“
  function widgetRoutes(app) {
    app.get('/api/uboat/crew', (req, res) => {
      if (!crew) return res.json({ enabled: false, active: false, category: ctx.state.category(), crew: [] });
      const s = crew.getState();
      res.json({
        enabled: true,
        active: isCategoryActive(),
        category: ctx.state.category(),
        source: s.source,
        savedAt: s.savedAt ? new Date(s.savedAt).toISOString() : null,
        loadedAt: s.loadedAt ? new Date(s.loadedAt).toISOString() : null,
        gameVersion: s.gameVersion,
        crew: s.crew
      });
    });
  }

  return {
    name: KEY,
    switchable: { name: 'UBOAT-Soldbuch' },   // ausgeschaltet: !soldbuch wird ignoriert, der Spielstand wird weiter gelesen
    chatFeatures: { [KEY]: { name: 'UBOAT-Soldbuch', sender: 'bot', logPrefix: '[UBOAT] ' } },   // Vorgabe Bot (ADR 0017)
    routes: { widget: widgetRoutes },
    consoleCommands: [{
      name: 'uboat',
      help: [
        ' uboat show                 - UBOAT: gelesener Spielstand, Kategorie, Crew und Zuordnungen anzeigen',
        ' uboat reload               - UBOAT: neuesten Spielstand sofort einlesen',
        ' uboat map <login> <Name>   - UBOAT: Twitch-Login einem Crewmitglied (Name im Spiel) zuordnen',
        ' uboat nachlesen            - UBOAT: ältere Spielstände der Kampagne lesen (Feindfahrten, Lebensläufe), nur Vorschau',
        ' uboat nachlesen übernehmen - UBOAT: Vorschau in den Verlauf speichern (… verwerfen: Vorschau verwerfen)',
        ' uboat verlauf <Name>       - UBOAT: frühere Namen, Feindfahrten und Lebenslauf einer Person (aus der Vorschau, sonst dem Verlauf)',
        ' uboat unmap <login>        - UBOAT: Zuordnung entfernen',
        ' uboat activate|deactivate  - UBOAT-Soldbuch ein- bzw. ausschalten (bleibt nach Neustart)',
      ],
      handle: handleConsole,
    }],
    chatCommands: [{ name: UBOAT_COMMAND, handle: evt => handleCommand(evt) }],
    on: {
      'module.switched': ({ key, on }) => {
        if (key === KEY && on && !crew) {
          console.log('[UBOAT] Hinweis: UBOAT_SAVES_DIR ist nicht gesetzt – das Soldbuch antwortet erst, wenn der Ordner in der .env steht (Neustart nötig)');
        }
      },
    },
    // Lebenszyklus (ADR 0027, Abschnitt 7): Dateibeobachtung und Abfragetakt des Spielstands
    start: () => { if (crew) crew.start(); },
    stop: () => { if (crew) crew.stop(); },

    // Felder für /status und die Webkonsole
    statusFields: () => ({
      uboat_enabled: Boolean(crew),
      uboat_active: isCategoryActive(),
      uboat_save: crew ? crew.getState().source : null,
      uboat_saved_at: crew && crew.getState().savedAt ? new Date(crew.getState().savedAt).toISOString() : null,
    }),
    // Hinweis an der Logzeile der Kategorie (Haken categoryNote, core/channel.js)
    categoryNote: () => (crew ? ` – UBOAT-Soldbuch ${!ctx.state.isEnabled(KEY) ? 'deaktiviert' : isCategoryActive() ? 'aktiv' : 'inaktiv'}` : ''),
    // Zeile der Startanzeige (Haken startLines, core/start.js)
    startLines: () => [`UBOAT-Soldbuch: ${crew ? `an (Spielstände: ${savesDir})` : 'aus (UBOAT_SAVES_DIR in .env)'}${ctx.state.isEnabled(KEY) ? '' : ' – deaktiviert ("uboat activate" schaltet ein)'}`],
  };
}

module.exports = { createUboatModule, UBOAT_COMMAND };
