// Stream-Kartei (ADR 0026, Spec docs/specs/stream-kartei.md): Datenformat für die öffentliche Website,
// Vergleich über einen Hash und Takt der Veröffentlichung. Kennt weder Express, Twitch noch GitHub.
'use strict';
const crypto = require('crypto');

const SCHEMA_VERSION = 1;
const UBOAT_PATH = 'uboat/crew.json';
const INDEX_PATH = 'index.json';
const TYPE_ORDER = { 2: 0, 1: 1, 0: 2 };   // Kommandant, Offiziere, Matrosen

const byRankAndName = (a, b) => (TYPE_ORDER[a.type] ?? 3) - (TYPE_ORDER[b.type] ?? 3) || String(a.name).localeCompare(String(b.name), 'de');
const toIso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

// state: getState() von lib/uboat-crew.js. isHidden(member): Figur eines !privat-Zuschauers.
// Ohne publishedAt; das setzt erst die Veröffentlichung. Keine Twitch-Namen, keine Zuordnungen, kein Dateiname.
function buildUboatCrew(state, { isHidden = () => false } = {}) {
  const visible = (state.crew || []).filter(m => !isHidden(m)).slice().sort(byRankAndName);
  // Akte (Stufe 1b): Lebenslauf, Orden mit Namen, Leistungen
  const akte = m => ({
    // Stufe 1c: Feindfahrten, in denen die Figur auf See an Bord war (Verlauf des Servers); null ohne Verlauf
    patrols: Number.isInteger(m.patrols) ? m.patrols : null,
    background: m.background || null,
    decorationNames: [...(m.decorationNames || [])],
    accomplishments: (m.accomplishments || []).map(a => ({ kind: a.kind || null, text: a.text })),
  });
  const crew = visible.filter(m => !m.died && m.status !== 2).map(m => ({
    name: m.name, typeLabel: m.typeLabel, classLabel: m.classLabel || null, level: m.level ?? null,
    experiencePoints: m.experiencePoints ?? null, experiencePointsFromLastPatrol: m.experiencePointsFromLastPatrol ?? null,
    born: m.born || null, decorations: m.decorations ?? 0, statusLabel: m.statusLabel || null, woundLabel: m.woundLabel || null,
    traits: [...(m.traits || [])], skills: [...(m.skills || [])], ...akte(m),
  }));
  const fallen = visible.filter(m => m.died || m.status === 2).map(m => ({
    name: m.name, typeLabel: m.typeLabel, classLabel: m.classLabel || null, level: m.level ?? null,
    born: m.born || null, died: m.died || null, decorations: m.decorations ?? 0,
    traits: [...(m.traits || [])], skills: [...(m.skills || [])], ...akte(m),
  }));
  const k = state.career || null;
  return {
    schemaVersion: SCHEMA_VERSION, game: 'uboat', savedAt: toIso(state.savedAt), gameVersion: state.gameVersion || null, crew, fallen,
    boat: k && k.boat ? { ...k.boat } : null,
    career: k && k.stats ? { ...k.stats } : null,
    plaques: k ? k.plaques.map(p => ({ ...p })) : [],
    sinkings: k ? k.sinkings.map(s => ({ ...s })) : [],
    // Aktive Mods beim Speichern, Reihenfolge wie im Spielstand; null ohne Liste. modsSavedAt: Spielstand, aus dem sie stammt;
    // ungleich savedAt, wenn der gelesene keine sichere Liste hatte und eine ältere derselben Kampagne gilt (Issue #215)
    mods: Array.isArray(state.mods) ? state.mods.map(m => ({ id: m.id, name: m.name, kind: m.kind, workshopId: m.workshopId || null })) : null,
    modsSavedAt: Array.isArray(state.mods) ? toIso(state.modsSavedAt) : null,
    // Beschreibungen aus dem Spiel (Issue #225), Schlüssel wie in skills/traits, nur was in crew oder fallen vorkommt; ohne Spieltexte null
    skillDescriptions: pickDescriptions(state.descriptions && state.descriptions.skills, [...crew, ...fallen].flatMap(m => m.skills)),
    traitDescriptions: pickDescriptions(state.descriptions && state.descriptions.traits, [...crew, ...fallen].flatMap(m => m.traits)),
  };
}

function pickDescriptions(all, labels) {
  if (!all) return null;
  const out = {};
  for (const label of labels) if (typeof all[label] === 'string' && !(label in out)) out[label] = all[label];
  return out;
}

// Hash über den Inhalt ohne publishedAt: Gleicher Spielstand ergibt gleichen Hash.
function contentHash(data) {
  const { publishedAt, ...rest } = data || {};
  return crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex');
}

function buildIndex(games, publishedAt) {
  return { schemaVersion: SCHEMA_VERSION, publishedAt, games };
}

// index.json mit mehreren Spielen (Stufe 2): Nur der Eintrag des Spiels wird ersetzt bzw. angehängt, die übrigen bleiben.
// existing: veröffentlichter Inhalt als Text oder Objekt; fehlt er oder ist er unbrauchbar, steht nur dieses Spiel drin.
function mergeIndex(existing, entry, publishedAt) {
  let parsed = existing;
  if (typeof existing === 'string') { try { parsed = JSON.parse(existing); } catch { parsed = null; } }
  const games = parsed && Array.isArray(parsed.games) ? parsed.games.filter(g => g && typeof g === 'object' && typeof g.game === 'string') : [];
  const i = games.findIndex(g => g.game === entry.game);
  const next = i >= 0 ? games.map((g, k) => (k === i ? entry : g)) : [...games, entry];
  return buildIndex(next, publishedAt);
}

// Dateien für den Zweig data: index.json und uboat/crew.json, je mit publishedAt.
// existingIndex: veröffentlichtes index.json; die Einträge anderer Spiele (RimWorld) bleiben stehen.
function uboatFiles(crewData, publishedAt, existingIndex = null) {
  const crew = { ...crewData, publishedAt };
  const index = mergeIndex(existingIndex, { game: 'uboat', title: 'UBOAT', path: UBOAT_PATH, savedAt: crewData.savedAt, publishedAt }, publishedAt);
  return { [INDEX_PATH]: `${JSON.stringify(index, null, 2)}\n`, [UBOAT_PATH]: `${JSON.stringify(crew, null, 2)}\n` };
}

// ── Stufe 2: RimWorld (Issue #98, Spec „Stufe 2: RimWorld“). Den Stand liefert die Mod; der Server prüft, blendet aus, entfernt linkedUserId.
const RIMWORLD_PAWNS_PATH = 'rimworld/pawns.json';
const RIMWORLD_COLONY_PATH = 'rimworld/colony.json';
const TWITCH_ID_PATTERN = /^\d+$/;
const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// Körper von POST /api/kartei/rimworld prüfen: null, wenn gültig, sonst Text des ersten Problems
function validateRimworld(body) {
  if (!isPlainObject(body)) return 'Körper muss ein Objekt { pawns, colony } sein';
  const { pawns, colony } = body;
  if (!isPlainObject(pawns)) return 'pawns fehlt';
  if (pawns.schemaVersion !== SCHEMA_VERSION) return `pawns.schemaVersion muss ${SCHEMA_VERSION} sein`;
  if (pawns.game !== 'rimworld') return 'pawns.game muss "rimworld" sein';
  for (const list of ['colonists', 'deceased']) {
    if (!Array.isArray(pawns[list])) return `pawns.${list} muss eine Liste sein`;
    for (let i = 0; i < pawns[list].length; i++) {
      const p = pawns[list][i];
      if (!isPlainObject(p)) return `pawns.${list}[${i}] muss ein Objekt sein`;
      if (typeof p.name !== 'string' || !p.name.trim()) return `pawns.${list}[${i}].name fehlt oder ist leer`;
      if (p.linkedUserId !== undefined && (typeof p.linkedUserId !== 'string' || !TWITCH_ID_PATTERN.test(p.linkedUserId))) {
        return `pawns.${list}[${i}].linkedUserId muss eine Twitch-ID aus Ziffern sein`;
      }
    }
  }
  if (!isPlainObject(colony)) return 'colony fehlt';
  if (colony.schemaVersion !== SCHEMA_VERSION) return `colony.schemaVersion muss ${SCHEMA_VERSION} sein`;
  if (colony.game !== 'rimworld') return 'colony.game muss "rimworld" sein';
  return null;
}

// Daten für die Website aus einem gültigen Körper: Figuren von !privat-Zuschauern fehlen (isHiddenId(linkedUserId)),
// linkedUserId fehlt überall; alle übrigen Felder unverändert, auch unbekannte. Ohne publishedAt.
function buildRimworld(body, { isHiddenId = () => false } = {}) {
  const visible = list => list
    .filter(p => !(typeof p.linkedUserId === 'string' && isHiddenId(p.linkedUserId)))
    .map(({ linkedUserId, ...rest }) => rest);
  const { publishedAt: _p, ...pawns } = body.pawns;
  const { publishedAt: _c, ...colony } = body.colony;
  return {
    pawns: { ...pawns, colonists: visible(pawns.colonists), deceased: visible(pawns.deceased) },
    colony,
  };
}

// Hash ohne publishedAt und generatedAt: Ein unverändert erneut gesendeter Stand löst nichts aus
function rimworldHash(data) {
  const strip = part => { const { publishedAt, generatedAt, ...rest } = part || {}; return rest; };
  return contentHash({ pawns: strip(data && data.pawns), colony: strip(data && data.colony) });
}

// savedAt für index.json: generatedAt der Mod, sonst der Empfang (receivedAt, ISO)
function rimworldSavedAt(data, receivedAt) {
  const ms = Date.parse(data && data.pawns && data.pawns.generatedAt);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : receivedAt;
}

// Dateien für den Zweig data: rimworld/pawns.json, rimworld/colony.json und index.json (nur der eigene Eintrag ersetzt)
function rimworldFiles(data, publishedAt, { existingIndex = null, receivedAt = publishedAt } = {}) {
  const entry = { game: 'rimworld', title: 'RimWorld', path: RIMWORLD_PAWNS_PATH, colonyPath: RIMWORLD_COLONY_PATH, savedAt: rimworldSavedAt(data, receivedAt), publishedAt };
  return {
    [INDEX_PATH]: `${JSON.stringify(mergeIndex(existingIndex, entry, publishedAt), null, 2)}\n`,
    [RIMWORLD_PAWNS_PATH]: `${JSON.stringify({ ...data.pawns, publishedAt }, null, 2)}\n`,
    [RIMWORLD_COLONY_PATH]: `${JSON.stringify({ ...data.colony, publishedAt }, null, 2)}\n`,
  };
}

// Takt (Spec „Wann“): höchstens alle minGapMs, nur bei geändertem Inhalt; urgent (Ausblenden nach !privat) sofort.
// build(): async -> {data} | {skip: Grund}. publish(data): async. readRemoteHash(): async -> Hash oder null.
// hashOf(data): Vergleichswert, Vorgabe contentHash (ohne publishedAt); RimWorld nimmt rimworldHash.
// label: Spiel in den Logzeilen ("[Kartei] RimWorld: …"); ohne label wie bisher (UBOAT).
// 401/403 sperren bis zum Neustart; andere Fehler: neuer Versuch nach minGapMs.
function createKarteiScheduler({ minGapMs, build, publish, readRemoteHash, hashOf = contentHash, label = '', isEnabled = () => true, onState = () => {},
  log = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  const prefix = label ? `[Kartei] ${label}: ` : '[Kartei] ';
  const st = { lastHash: undefined, lastPublishedAt: null, lastAttemptAt: null, lastError: null, authFailed: false, pending: false, running: false, lastSkip: null };
  let timer = null, again = false, againUrgent = false;

  const snapshot = () => ({ ...st, nextAllowedAt: st.lastAttemptAt !== null ? toIso(st.lastAttemptAt + minGapMs) : null });
  const changed = () => onState(snapshot());

  function schedule(delay) {
    if (timer) return;
    timer = setTimer(() => { timer = null; run(false); }, Math.max(0, delay));
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  async function run(urgent) {
    if (st.running) { again = true; againUrgent = againUrgent || urgent; return; }
    if (!isEnabled() || st.authFailed) { st.pending = false; changed(); return; }
    const wait = st.lastAttemptAt !== null ? st.lastAttemptAt + minGapMs - now() : 0;
    if (!urgent && wait > 0) { schedule(wait); return; }
    if (timer) { clearTimer(timer); timer = null; }
    st.running = true;
    try {
      const built = await build();
      if (built.skip) {
        st.lastSkip = built.skip;
        log('warn', `${prefix}Nicht veröffentlicht: ${built.skip} – neuer Versuch in ${Math.round(minGapMs / 60000)} min`);
        // kein Versuch bei GitHub: zählt nicht für den Abstand, damit ein Auslöser (z. B. Spielstand mit Spieltexten) gleich wirkt
        schedule(minGapMs);
        return;
      }
      st.lastSkip = null;
      const hash = hashOf(built.data);
      const firstCompare = st.lastHash === undefined && Boolean(readRemoteHash);
      if (firstCompare) {
        try { st.lastHash = await readRemoteHash(); } catch { st.lastHash = null; }
      }
      if (hash === st.lastHash) {
        st.pending = false;
        // Erster Vergleich nach dem Start: sagen, warum nichts hochgeladen wird; sonst endet „Veröffentlichung jetzt“ ohne Zeile
        if (firstCompare) log('log', `${prefix}Stand unverändert gegenüber der Website – nichts hochgeladen`);
        return;
      }
      st.lastAttemptAt = now();
      await publish(built.data);
      st.lastHash = hash;
      st.lastPublishedAt = toIso(now());
      st.lastError = null;
      st.pending = false;
    } catch (err) {
      const status = err && err.response && err.response.status;
      st.lastError = `${status ? `HTTP ${status}: ` : ''}${(err && err.response && err.response.data && err.response.data.message) || (err && err.message) || 'unbekannt'}`;
      st.lastAttemptAt = now();
      if (status === 401 || status === 403) {
        st.authFailed = true;
        log('warn', `${prefix}GitHub lehnt das Token ab (${st.lastError}). STREAM_KARTEI_TOKEN prüfen; bis zum Neustart kein neuer Versuch`);
      } else {
        log('warn', `${prefix}Veröffentlichung gescheitert (${st.lastError}) – neuer Versuch in ${Math.round(minGapMs / 60000)} min`);
        schedule(minGapMs);
      }
    } finally {
      st.running = false;
      changed();
      if (again) { const u = againUrgent; again = false; againUrgent = false; run(u); }
    }
  }

  return {
    // Etwas hat sich geändert: Spielstand, !privat. urgent: sofort, ohne Abstand.
    request({ urgent = false } = {}) { st.pending = true; changed(); return run(urgent); },
    snapshot,
    stop() { if (timer) { clearTimer(timer); timer = null; } },
  };
}

module.exports = {
  buildUboatCrew, contentHash, buildIndex, mergeIndex, uboatFiles, createKarteiScheduler,
  validateRimworld, buildRimworld, rimworldHash, rimworldFiles,
  UBOAT_PATH, INDEX_PATH, RIMWORLD_PAWNS_PATH, RIMWORLD_COLONY_PATH, SCHEMA_VERSION,
};
