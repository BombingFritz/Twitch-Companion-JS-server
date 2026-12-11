// Vertrag je Modul (Issue #157, Schritt 1c): erzeugt ein Modul ohne Server mit einem Platzhalter-ctx und liest aus, was es nach außen
// anmeldet. Verglichen wird mit modules/<name>/vertrag.json. So ändert ein neues Modul oder eine neue Funktion nur Dateien im eigenen
// Ordner; der zentrale Vertragstest (test/vertrag-test.js) lässt alles aus, was ein Modul anmeldet.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');

const TOKENS = { broadcaster_id: '4711', broadcaster_name: 'testkanal', access_token: 'TOKEN-ATTRAPPE' };

// Platzhalter für alles, was ein Modul aus ctx braucht: jede Eigenschaft und jeder Aufruf liefert wieder einen Platzhalter
function stub() {
  return new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' || k === Symbol.iterator ? undefined : k === 'length' ? 0 : stub()),
    apply: () => stub(),
  });
}

// Zahlen und Pfade ändern sich je Lauf
const normalize = line => String(line).replace(/\d+/g, '#');

// Ein Modul auslesen. dir: Ordner unter modules/. Ergebnis ist das, was in vertrag.json steht.
async function snapshotModule(root, dir) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'modulvertrag-'));
  const cwd = process.cwd();
  process.chdir(work);   // Module lesen beim Erzeugen eventuell Laufzeitdateien; nie die echten
  const subscriptions = [], logs = [];
  const keep = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  console.log = console.warn = console.error = console.info = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try {
    const twitch = { loadTokens: () => TOKENS, getValidAccessToken: async () => TOKENS.access_token,
      twitchApi: { get: async () => ({ data: { data: [] } }), post: async () => ({ data: { data: [] } }), patch: async () => ({ data: {} }), delete: async () => ({ data: {} }), stats: () => ({}) } };
    const fixed = {
      adminJsonLimit: '16kb', excludedChatters: [], savesDir: undefined, repo: undefined, token: undefined, twitch,
      loadTokens: twitch.loadTokens, getValidAccessToken: twitch.getValidAccessToken, twitchApi: twitch.twitchApi,
      createSubscription: async (sessionId, type, version, condition) => { subscriptions.push({ type, version: String(version), condition: Object.keys(condition || {}).sort() }); },
    };
    const ctx = new Proxy({}, { get: (t, k) => (Object.hasOwn(fixed, k) ? fixed[k] : stub()) });
    const exported = require(path.join(root, 'modules', dir, 'index.js'));
    const create = Object.values(exported).find(v => typeof v === 'function' && /^create\w+Module$/.test(v.name));
    if (!create) throw new Error(`modules/${dir}: keine Funktion create…Module`);
    const m = create(ctx);
    const routes = { widget: [], admin: [] };
    for (const phase of Object.keys(routes)) {
      const app = new Proxy({}, { get: (t, k) => (...a) => { if (typeof a[0] === 'string') routes[phase].push(`${String(k).toUpperCase()} ${a[0]}`); } });
      for (const fn of [].concat((m.routes || {})[phase] || [])) if (typeof fn === 'function') fn(app);
    }
    const es = m.eventsub || {};
    const welcomeStart = logs.length;
    for (const step of es.afterWelcome || []) {
      try { await Promise.race([Promise.resolve(step('sitzung')), new Promise(r => setTimeout(r, 2000))]); } catch { /* Platzhalter reichen nicht für alles */ }
    }
    const welcomeLog = logs.slice(welcomeStart).map(normalize);
    const keysOf = hook => { try { const v = typeof m[hook] === 'function' ? m[hook]() : undefined; return v && typeof v === 'object' ? Object.keys(v).sort() : []; } catch { return ['?']; } };
    return {
      name: m.name,
      role: m.role || 'zusatz',
      middleware: typeof m.middleware === 'function',
      routes,
      help: (m.consoleCommands || []).flatMap(c => c.help || []),
      consoleCommands: (m.consoleCommands || []).map(c => c.name),
      chatCommands: (m.chatCommands || []).map(c => ({ name: c.name, modOnly: Boolean(c.modOnly), cooldownMs: c.cooldownMs || 0 })),
      eventsub: Object.keys(es.on || {}).sort(),
      subscriptions: subscriptions.map(s => JSON.stringify(s)).sort().map(s => JSON.parse(s)),
      welcomeLog,
      events: Object.keys(m.on || {}).sort(),
      effectTypes: Object.entries(m.effectTypes || {}).map(([type, e]) => ({ type, silent: Boolean(e.silent) })).sort((a, b) => a.type.localeCompare(b.type)),
      switchable: m.switchable ? m.switchable.name : null,
      chatFeatures: Object.fromEntries(Object.entries(m.chatFeatures || {}).map(([k, f]) => [k, { name: f.name, sender: f.sender || 'broadcaster' }])),
      quiet: [].concat(m.quiet || []).map(q => ({ paths: q.paths || [], prefixes: q.prefixes || [], getOnly: q.getOnly !== false })),
      hooks: ['overview', 'overviewFields', 'statusFields', 'categoryNote', 'startLines', 'start', 'stop', 'showsSilentEffects'].filter(h => typeof m[h] === 'function'),
      statusFields: keysOf('statusFields'),
      overviewFields: keysOf('overviewFields'),
      // Zeilen der Startanzeige mit Platzhalter-ctx; die Vergleichstests nehmen neue Zeilen mit demselben Anfang („BdU-Chat:“) hin
      startLines: (() => {
        try { return [].concat(typeof m.startLines === 'function' ? m.startLines() || [] : []).map(l => normalize(typeof l === 'string' ? l : (l && l.text) || '')); } catch { return ['?']; }
      })(),
    };
  } finally {
    Object.assign(console, keep);
    process.chdir(cwd);
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* egal */ }
  }
}

function moduleDirs(root) {
  return fs.readdirSync(path.join(root, 'modules')).filter(d => fs.existsSync(path.join(root, 'modules', d, 'index.js'))).sort();
}

// Was Vertragstest und Golden Master als Zugang eines Moduls hinnehmen (Issue #157, Nachmessung 11.12.2026): neben Hilfe, Abos,
// Welcome-Zeilen und Feldern der Übersicht auch Modul-Schalter, Chat-Funktionen, /status-Felder, Startzeilen und Kategorie-Hinweise.
// Nur Zugänge: Fehlt etwas oder ändert es sich, melden die Tests das weiter.
function contractAdditions(root) {
  const dir = path.join(root, 'modules');
  const mods = moduleDirs(root).filter(d => fs.existsSync(path.join(dir, d, 'vertrag.json')))
    .map(d => JSON.parse(fs.readFileSync(path.join(dir, d, 'vertrag.json'), 'utf8')));
  const label = l => { const i = l.indexOf(':'); return i > 0 ? l.slice(0, i + 1) : null; };
  const switchKeys = new Set(mods.filter(m => m.switchable).map(m => m.name));
  const chatFeatures = new Set(mods.flatMap(m => Object.keys(m.chatFeatures || {})));
  const startLabels = [...new Set(mods.flatMap(m => (m.startLines || []).map(label)).filter(Boolean))];
  const fields = new Set(mods.flatMap(m => [m.name, ...m.statusFields, ...m.overviewFields]));
  const withNotes = mods.some(m => (m.hooks || []).includes('categoryNote'));
  return {
    mods,
    // Zeile der Startanzeige eines Moduls (Haken startLines); line wie im Test normalisiert (Ziffern als #)
    isStartLine: line => startLabels.some(p => normalize(line).startsWith(p)),
    // Zeile von „bot show“/„bot sender“ zu einer Chat-Funktion eines Moduls: „[Bot]   probe      Probe: Broadcaster“
    isChatFeatureLine: line => { const r = /^\[Bot\] {3}(\S+) +/.exec(line); return Boolean(r) && chatFeatures.has(r[1]); },
    // Eintrag eines Modul-Schalters („modules.probe=true“) oder einer Chat-Funktion („chat_senders[probe].…“, siehe keyChatSenders)
    isSwitchOrSender: text => { const s = / modules\.([\w-]+)=/.exec(` ${text}`); const c = /chat_senders\[([^\]]+)\]\./.exec(text);
      return Boolean((s && switchKeys.has(s[1])) || (c && chatFeatures.has(c[1]))); },
    isSwitchKey: key => switchKeys.has(key),
    isField: key => fields.has(key),
    // Kategorie-Hinweise: „[Kategorie] … (Abruf)“ fehlt und „[Kategorie] … (Abruf) – Probe da“ ist neu → ein angehängter Hinweis
    pairCategoryNotes: (diffs, section) => {
      if (!withNotes) return diffs;
      const pre = `${section}: `, gone = new Set();
      const missing = diffs.filter(d => d.startsWith(`${pre}fehlt [Kategorie] `));
      for (const added of diffs.filter(d => d.startsWith(`${pre}neu [Kategorie] `))) {
        const text = added.slice(`${pre}neu `.length);
        const match = missing.find(f => !gone.has(f) && text.startsWith(`${f.slice(`${pre}fehlt `.length)} – `));
        if (match) { gone.add(match); gone.add(added); }
      }
      return diffs.filter(d => !gone.has(d));
    },
  };
}

// chat_senders[3].feature="probe" → chat_senders[probe]…, damit eine neue Chat-Funktion die Nummern der übrigen nicht verschiebt
function keyChatSenders(lines) {
  const byIndex = {};
  for (const l of lines) { const r = /chat_senders\[(\d+)\]\.feature="([^"]*)"/.exec(l); if (r) byIndex[r[1]] = r[2]; }
  return lines.map(l => String(l).replace(/chat_senders\[(\d+)\]/g, (x, i) => (byIndex[i] ? `chat_senders[${byIndex[i]}]` : x)));
}

module.exports = { snapshotModule, moduleDirs, contractAdditions, keyChatSenders };
