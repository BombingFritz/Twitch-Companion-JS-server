// Architekturtest (ADR 0027, Nachtrag 27.11.2026, Abschnitt 8): prüft die Regeln für Abhängigkeiten und Schreibzugriffe
// in den Produktionsdateien (server.js, core/, lib/, modules/) sowie den Katalog der internen Ereignisse in docs/ARCHITEKTUR.md.
// Ohne Server, ohne weitere Pakete.
// Zuerst prüft er sich selbst an kleinen Beispielen (T…), dann den echten Stand (R…).
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const PRODUCTION = ['server.js', 'core', 'lib', 'modules'];

// axios und ws lädt nur die Zusammensetzung in server.js; alle anderen bekommen den Client über ctx (ADR 0024, 0027).
// Ebenso Nodes http/https (Zwischenprüfung Z6): http.request oder https.get wären ein Weg an twitchApi vorbei; server.js
// braucht http nur für http.createServer. Eine Ausnahme kommt nur mit Begründung im Kommentar dazu.
const EXTERNAL_ONLY_IN = {
  axios: ['server.js'], ws: ['server.js'],
  http: ['server.js'], 'node:http': ['server.js'], https: ['server.js'], 'node:https': ['server.js'],
};

// Wege, die der Import-Check nicht sieht (Zwischenprüfung Z6): dynamisches import(), createRequire, das eingebaute fetch.
// Gilt in allen Produktionsdateien; Netzwerk nur über den Client aus ctx, Laden nur über prüfbares require('…').
const HIDDEN_PATHS = [
  { re: /\bimport\s*\(/, what: 'import()' },
  { re: /\bcreateRequire\b/, what: 'createRequire' },
  { re: /(^|[^.\w])fetch\s*\(/m, what: 'fetch()' },
];

// Direkte Schreibzugriffe außerhalb von core/store.js (AGENTS.md: writeJsonAtomic). Seit 28.11.2026 keine mehr:
// Alle Laufzeitdateien gehen über writeJsonAtomic bzw. writeTextAtomic. Eine Ausnahme kommt nur mit Begründung hier dazu.
const KNOWN_WRITES = {};
const STORE_FILE = 'core/store.js';

// ── Prüfregeln (rein, ohne Dateisystem) ──
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map(line => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1')).join('\n');
}

function requiresOf(src) {
  const code = stripComments(src);
  const literal = [...code.matchAll(/\brequire\(\s*(['"])([^'"]+)\1\s*\)/g)].map(m => m[2]);
  const dynamic = [...code.matchAll(/\brequire\(\s*(?!['"])([^)]*)\)/g)].map(m => m[1].trim());
  return { literal, dynamic };
}

function resolveLocal(fromRel, spec, files) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  return [base, `${base}.js`, `${base}/index.js`].find(c => Object.prototype.hasOwnProperty.call(files, c)) || null;
}

function areaOf(rel) {
  if (rel === 'server.js') return { layer: 'server' };
  const [top, name] = rel.split('/');
  if (top === 'modules') return { layer: 'modules', module: name };
  return { layer: top };
}

function writesIn(src) {
  return (stripComments(src).match(/\b(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream)\s*\(/g) || []).length;
}

// files: { 'core/x.js': Quelltext }; Ergebnis: [{ rule, text }]
function checkArchitecture(files, options = {}) {
  const externalOnlyIn = options.externalOnlyIn || EXTERNAL_ONLY_IN;
  const knownWrites = options.knownWrites || KNOWN_WRITES;
  const out = [];
  const edges = {};
  for (const [rel, src] of Object.entries(files)) {
    const from = areaOf(rel);
    const { literal, dynamic } = requiresOf(src);
    edges[rel] = [];
    for (const d of dynamic) out.push({ rule: 'dynamisch', text: `${rel}: require(${d}) ist nicht prüfbar` });
    const code = stripComments(src);
    for (const h of HIDDEN_PATHS) if (h.re.test(code)) out.push({ rule: 'versteckt', text: `${rel}: ${h.what} – nicht prüfbar bzw. an twitchApi vorbei` });
    for (const spec of literal) {
      if (!spec.startsWith('.')) {
        const allowed = externalOnlyIn[spec];
        if (allowed && !allowed.includes(rel)) out.push({ rule: 'extern', text: `${rel}: lädt ${spec} (erlaubt nur in ${allowed.join(', ')})` });
        continue;
      }
      const target = resolveLocal(rel, spec, files);
      if (!target) continue;   // außerhalb der Produktionsdateien, z. B. ../package.json
      edges[rel].push(target);
      const to = areaOf(target);
      if (to.layer === 'server') out.push({ rule: 'import', text: `${rel}: importiert server.js` });
      else if (from.layer === 'modules' && to.layer === 'modules' && to.module !== from.module) out.push({ rule: 'import', text: `${rel}: importiert ein anderes Modul (${target})` });
      else if (from.layer === 'core' && to.layer === 'modules') out.push({ rule: 'import', text: `${rel}: Kern importiert ein Modul (${target})` });
      else if (from.layer === 'lib' && (to.layer === 'core' || to.layer === 'modules')) out.push({ rule: 'import', text: `${rel}: lib importiert ${to.layer} (${target})` });
    }
  }
  // Zyklen: Tiefensuche über die lokalen Importe
  const state = {};
  const stack = [];
  const visit = (node) => {
    state[node] = 'offen'; stack.push(node);
    for (const next of edges[node] || []) {
      if (state[next] === 'offen') out.push({ rule: 'zyklus', text: `Zyklus: ${[...stack.slice(stack.indexOf(next)), next].join(' -> ')}` });
      else if (!state[next]) visit(next);
    }
    stack.pop(); state[node] = 'fertig';
  };
  for (const node of Object.keys(edges).sort()) if (!state[node]) visit(node);
  // Schreibzugriffe
  for (const [rel, src] of Object.entries(files)) {
    if (rel === STORE_FILE) continue;
    const count = writesIn(src);
    const known = knownWrites[rel] || 0;
    if (count > known) out.push({ rule: 'schreiben', text: `${rel}: ${count} direkte Schreibzugriffe, bekannt ${known} – writeJsonAtomic aus core/store.js nutzen` });
    if (count < known) out.push({ rule: 'liste', text: `${rel}: nur noch ${count} direkte Schreibzugriffe, bekannt ${known} – KNOWN_WRITES in test/architektur-test.js herabsetzen` });
  }
  return out;
}

// ── Echte Dateien ──
function productionFiles() {
  const files = {};
  const add = (abs) => { files[path.relative(root, abs).split(path.sep).join('/')] = fs.readFileSync(abs, 'utf8'); };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.js')) add(full);
    }
  };
  for (const p of PRODUCTION) {
    const abs = path.join(root, p);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) walk(abs); else add(abs);
  }
  return files;
}

const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const rulesOf = v => v.map(x => x.rule).sort().join(',');

// Selbsttest
const clean = {
  'server.js': "const axios = require('axios'); const { a } = require('./core/a'); const m = require('./modules/m');",
  'core/a.js': "const l = require('../lib/l'); const p = require('../package.json');",
  'lib/l.js': "const fs = require('fs'); // require('../core/a') nur im Kommentar\nconst u = 'http://x.example'; /* require('../modules/m') */",
  'core/store.js': "fs.writeFileSync(t, j); fs.renameSync(t, f);",
  'modules/m/index.js': "const l = require('../../lib/l'); const h = require('./hilfe');",
  'modules/m/hilfe.js': "module.exports = {};",
};
check('T1 Sauberer Aufbau: kein Verstoß (Kommentare, URLs, package.json, eigene Moduldatei)', checkArchitecture(clean, { knownWrites: {} }).length === 0, JSON.stringify(checkArchitecture(clean, { knownWrites: {} })));
const bad = (extra, opts = {}) => checkArchitecture({ ...clean, ...extra }, { knownWrites: {}, ...opts });
check('T2 Modul importiert anderes Modul', rulesOf(bad({ 'modules/n/index.js': "require('../m')" })) === 'import');
check('T3 Kern importiert Modul', rulesOf(bad({ 'core/b.js': "require('../modules/m')" })) === 'import');
check('T4 lib importiert Kern', rulesOf(bad({ 'lib/k.js': "require('../core/a')" })) === 'import');
check('T5 Import von server.js', rulesOf(bad({ 'lib/k.js': "require('../server')" })) === 'import');
check('T6 Zyklus', rulesOf(bad({ 'lib/x.js': "require('./y')", 'lib/y.js': "require('./x')" })) === 'zyklus');
check('T7 Dynamisches require', rulesOf(bad({ 'lib/k.js': 'require(name)' })) === 'dynamisch');
check('T8 axios außerhalb von server.js', rulesOf(bad({ 'lib/k.js': "require('axios')" })) === 'extern');
check('T9 Neuer Schreibzugriff außerhalb von store.js', rulesOf(bad({ 'lib/k.js': 'fs.writeFileSync(f, d)' })) === 'schreiben');
check('T10 Bekannte Stelle umgestellt: Liste muss nachgezogen werden', rulesOf(bad({}, { knownWrites: { 'lib/l.js': 1 } })) === 'liste');
check('T13 Versteckte Wege: import(), createRequire, fetch(); http/https außerhalb von server.js', rulesOf(bad({
  'lib/a1.js': "const m = await import('./x');", 'lib/a2.js': "const { createRequire } = require('module');",
  'modules/m/n.js': 'const r = await fetch(url);', 'core/h.js': "const https = require('https'); https.request(o);", 'lib/a3.js': "require('node:http')",
})) === 'extern,extern,versteckt,versteckt,versteckt', rulesOf(bad({ 'lib/a1.js': "await import('./x')" })));
check('T14 Kein Fehlalarm: http(s) in server.js, Methode .fetch( eines Objekts, Wörter im Kommentar', checkArchitecture({ ...clean,
  'server.js': "const http = require('http'); const s = http.createServer(app);", 'lib/b.js': "const v = store.fetch(k); // import(x), fetch(y), createRequire\nconst prefetch = 1;" },
{ knownWrites: {} }).length === 0);

// Echter Stand
const files = productionFiles();
const found = checkArchitecture(files);
const by = rule => found.filter(v => v.rule === rule).map(v => v.text);
check('R1 Produktionsdateien gefunden', files['server.js'] && files['core/modules.js'] && Object.keys(files).length > 20, Object.keys(files).length);
check('R2 Module nur am Kern, Kern ohne Module, lib ohne Kern und Module, niemand importiert server.js', by('import').length === 0, by('import').join(' | '));
check('R3 Keine Zyklen', by('zyklus').length === 0, by('zyklus').join(' | '));
check('R4 Nur prüfbare require-Aufrufe', by('dynamisch').length === 0, by('dynamisch').join(' | '));
check('R5 axios, ws, http und https nur in server.js', by('extern').length === 0, by('extern').join(' | '));
check('R11 Kein import(), createRequire oder fetch() in den Produktionsdateien', by('versteckt').length === 0, by('versteckt').join(' | '));
check('R6 Keine neuen direkten Schreibzugriffe außerhalb von core/store.js', by('schreiben').length === 0, by('schreiben').join(' | '));
check('R7 Liste der bekannten Schreibzugriffe ist aktuell', by('liste').length === 0, by('liste').join(' | '));

// Ereigniskatalog (ADR 0027, Nachtrag, Abschnitt 6): gesendete und von Modulen gehörte Ereignisse stehen in ARCHITEKTUR.md
function eventUsage(sources) {
  const emitted = new Set(); const heard = new Set();
  for (const [rel, src] of Object.entries(sources)) {
    const code = stripComments(src);
    for (const m of code.matchAll(/\bevents\.emit\(\s*(['"])([^'"]+)\1/g)) emitted.add(m[2]);
    for (const m of code.matchAll(/\bevents\.on\(\s*(['"])([^'"]+)\1/g)) heard.add(m[2]);
    if (rel.startsWith('modules/')) {
      // Empfänger im on-Block: Schlüssel mit Punkt, dem eine Funktion folgt, z. B. 'stream.new': () => … oder 'x.y': async ({ key }) => …
      // Der Block eventsub: { … } enthält Twitch-Ereignistypen (z. B. 'stream.online'), keine internen Ereignisse: ausgelassen.
      for (const m of withoutBlock(code, 'eventsub').matchAll(/^\s*(['"])([a-z]+(?:\.[a-z]+)+)\1\s*:\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|\w+\s*=>)/gm)) heard.add(m[2]);
    }
  }
  return { emitted, heard };
}
// Entfernt jeden Block "<schlüssel>: { … }" samt Inhalt (Klammern gezählt; Klammern in Zeichenketten zählen mit, das genügt hier)
function withoutBlock(code, key) {
  let out = code;
  for (let at = out.search(new RegExp(`\\b${key}\\s*:\\s*\\{`)); at >= 0; at = out.search(new RegExp(`\\b${key}\\s*:\\s*\\{`))) {
    let i = out.indexOf('{', at), depth = 0;
    for (; i < out.length; i++) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}' && --depth === 0) break;
    }
    out = out.slice(0, at) + out.slice(i + 1);
  }
  return out;
}

function catalogEvents(md) {
  const start = md.indexOf('### Interne Ereignisse');
  if (start < 0) return null;
  const rest = md.slice(start + 1);
  const end = rest.search(/\n#{1,3} /);
  const section = end < 0 ? rest : rest.slice(0, end);
  return new Set([...section.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map(m => m[1]));
}
const sample = eventUsage({ 'server.js': "events.emit('a.b'); // events.emit('kommentar.x')", 'modules/m/index.js': "on: {\n  'c.d': () => {\n    x();\n  },\n  'e.f': async ({ key }) => {},\n  'g.h': p => p,\n},\nconst f = { 'datei.json': 1 };\n" });
check('T11 Ereignisse erkannt: gesendet, im on-Block gehört (mehrere Empfänger), Kommentare und andere Schlüssel nicht', JSON.stringify([...sample.emitted]) === '["a.b"]' && JSON.stringify([...sample.heard].sort()) === '["c.d","e.f","g.h"]', JSON.stringify({ e: [...sample.emitted], h: [...sample.heard] }));
const sample2 = eventUsage({ 'modules/m/index.js': "return {\n  eventsub: {\n    afterWelcome: [a],\n    on: {\n      'stream.online': () => x(),\n      'channel.goal.end': evt => y(evt),\n    },\n  },\n  on: {\n    'stream.new': () => {},\n  },\n};\n" });
check('T12 Twitch-Ereignistypen im eventsub-Block zählen nicht als interne Ereignisse', JSON.stringify([...sample2.heard]) === '["stream.new"]', JSON.stringify([...sample2.heard]));
const catalog = catalogEvents(fs.readFileSync(path.join(root, 'docs', 'ARCHITEKTUR.md'), 'utf8'));
const usage = eventUsage(files);
const missing = [...new Set([...usage.emitted, ...usage.heard])].filter(e => !catalog || !catalog.has(e));
const stale = catalog ? [...catalog].filter(e => !usage.emitted.has(e)) : [];
check('R8 Jedes gesendete und gehörte Ereignis steht im Katalog (ARCHITEKTUR.md, „Interne Ereignisse“)', catalog && usage.emitted.size > 0 && missing.length === 0, `fehlt: ${missing.join(', ')}`);
check('R9 Jedes Ereignis im Katalog wird auch gesendet', catalog && stale.length === 0, `nie gesendet: ${stale.join(', ')}`);

// Konsolenbefehle (ADR 0027, Nachtrag, Abschnitt 2): Seit core/console.js behandelt server.js keinen Befehl mehr selbst. Dass die
// Sperrliste für Module zu den Befehlen des Kerns passt, prüft core/console.js beim Start.
const serverSrc = stripComments(files['server.js']);
const handled = [...new Set([...serverSrc.matchAll(/^\s*if \(cmd === '([\w-]+)'\)/gm)].map(m => m[1]))].sort();
check('R10 server.js behandelt keinen Konsolenbefehl selbst; der Modul-Host bekommt die Sperrliste des Kerns', handled.length === 0 && /builtInCommands: CORE_COMMANDS/.test(serverSrc) && !/\breadline\b/.test(serverSrc), JSON.stringify(handled));

// Chat-Befehle in server.js (Zwischenprüfung Z8): SERVER_CHAT_COMMANDS sperrt sie für Module und schließt sie von der
// Chat-Brücke aus. Fehlt einer, könnte ein Modul ihn doppelt belegen und die Brücke ihn an Verbraucher weitergeben.
// Erkannt werden Vergleiche mit einem Befehl: === '!x', !== X_COMMAND, startsWith(X_COMMAND …).
function chatCommandUsage(src) {
  const code = stripComments(src);
  const constants = Object.fromEntries([...code.matchAll(/\bconst ([A-Z][A-Z0-9_]*) = '(![a-z0-9]+)'/g)].map(m => [m[1], m[2]]));
  const value = token => (token.startsWith("'") ? token.slice(1, -1) : constants[token]);
  const compared = [...code.matchAll(/(?:[!=]==\s*|\.startsWith\(\s*)('![a-z0-9]+'|[A-Z][A-Z0-9_]*_COMMAND(?!\w))/g)].map(m => value(m[1])).filter(Boolean);
  const listMatch = code.match(/const SERVER_CHAT_COMMANDS = \[([^\]]*)\]/);
  const listed = listMatch ? listMatch[1].split(',').map(t => t.trim()).filter(Boolean).map(value) : null;   // leere Liste: []
  return { handled: [...new Set(compared)].sort(), listed: listed && [...listed].sort() };
}
const chatSample = chatCommandUsage("const A_COMMAND = '!eins';\nconst SERVER_CHAT_COMMANDS = [A_COMMAND, '!zwei'];\nif (text !== '!zwei') return;\nif (lower === A_COMMAND || lower.startsWith(A_COMMAND + ' ')) x();\n// if (text === '!kommentar')\n");
check('T15 Chat-Befehle erkannt: Vergleich mit Text oder Konstante, startsWith, Liste mit Konstanten; Kommentare nicht', JSON.stringify(chatSample)
  === '{"handled":["!eins","!zwei"],"listed":["!eins","!zwei"]}', JSON.stringify(chatSample));
const chatUsage = chatCommandUsage(files['server.js']);
// Seit dem Umzug von !raidstats (modules/raid) behandelt server.js keinen Chat-Befehl mehr: dann ist die Liste leer.
// Dass die Erkennung selbst greift, prüft T15 am Beispiel.
const chatSampleEmpty = chatCommandUsage("const SERVER_CHAT_COMMANDS = [];\n");
check('T16 Leere Liste SERVER_CHAT_COMMANDS erkannt', JSON.stringify(chatSampleEmpty) === '{"handled":[],"listed":[]}', JSON.stringify(chatSampleEmpty));
check('R12 SERVER_CHAT_COMMANDS nennt genau die Chat-Befehle, die server.js selbst behandelt', chatUsage.listed
  && !chatUsage.listed.includes(undefined) && JSON.stringify(chatUsage.listed) === JSON.stringify(chatUsage.handled), JSON.stringify(chatUsage));

// server.js setzt nur zusammen (ADR 0027, Nachtrag „Z3 neu gefasst“, 10.12.2026): keine eigene Logik, kein Aufruf einzelner Module,
// und die Anmeldung der Module bleibt unter der Schwelle, ab der der Nutzer über Module entscheidet, die sich selbst anmelden.
const MODULE_REGISTRATION_LIMIT = 300;   // Zeilen; darüber den Nutzer fragen (Nutzer, 10.12.2026)
function compositionIssues(src) {
  const code = stripComments(src);
  const out = [];
  for (const m of code.matchAll(/\bfunction\b[^(]*\(/g)) out.push(`eigene Funktion: ${m[0].trim()}`);
  for (const m of code.matchAll(/\bapp\.(get|post|put|patch|delete|all)\s*\(/g)) out.push(`eigene Route: app.${m[1]}(`);
  for (const m of code.matchAll(/\bapp\.use\s*\(([^,)]*)/g)) if (!/^\s*(access\.|'\/api\/admin')/.test(m[1])) out.push(`eigene Middleware: app.use(${m[1].trim()}`);
  for (const m of code.matchAll(/\b(eventsub|events)\.(on|afterWelcome)\s*\(/g)) out.push(`eigener Empfänger: ${m[1]}.${m[2]}(`);
  for (const m of code.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*moduleHost\.add\s*\(/g)) out.push(`Modul aufbewahrt: ${m[1]}`);
  return out;
}
// Zeilen der Anmeldung: require-Zeilen der Module und jeder Block moduleHost.add(…) bis zur schließenden Klammer
function moduleRegistrationLines(src) {
  const lines = src.split('\n');
  let count = lines.filter(l => /require\(\s*['"]\.\/modules\//.test(l)).length;
  for (let i = 0; i < lines.length; i++) {
    const at = lines[i].indexOf('moduleHost.add(');
    if (at < 0) continue;
    let depth = 0, j = i, started = false;
    for (; j < lines.length; j++) {
      for (const ch of (j === i ? lines[j].slice(at) : lines[j])) {
        if (ch === '(') { depth += 1; started = true; } else if (ch === ')') depth -= 1;
      }
      if (started && depth <= 0) break;
    }
    count += j - i + 1;
    i = j;
  }
  return count;
}
const compSample = compositionIssues("const a = require('x'); // function im Kommentar\nfunction f() {}\nasync function g() {}\napp.get('/x', h);\napp.use(access.requestLogger(q));\napp.use('/api/admin', access.requireAdminApi);\napp.use(cors());\neventsub.on('t', 'o', fn);\nevents.on('e', 'o', fn);\nconst uboat = moduleHost.add(createX({}));\nmoduleHost.add(createY({}));\nconst z = () => 1;\n");
check('T17 Zusammensetzung erkannt: Funktionen, Routen, fremde Middleware, Empfänger, aufbewahrtes Modul; Kommentare, Kern-Middleware und Pfeilfunktionen nicht',
  JSON.stringify(compSample) === JSON.stringify(['eigene Funktion: function f(', 'eigene Funktion: function g(', 'eigene Route: app.get(', 'eigene Middleware: app.use(cors(', 'eigener Empfänger: eventsub.on(', 'eigener Empfänger: events.on(', 'Modul aufbewahrt: uboat']), JSON.stringify(compSample));
check('T18 Anmeldung gezählt: require der Module und mehrzeilige Blöcke', moduleRegistrationLines("const { a } = require('./modules/a');\nconst c = require('./core/c');\nmoduleHost.add(createA({\n  x: (y) => y,\n}));\nmoduleHost.add(createB({ z }));\nfoo();\n") === 5);
const comp = compositionIssues(files['server.js']);
check('R13 server.js setzt nur zusammen: keine eigene Funktion, Route oder Empfänger, kein aufbewahrtes Modul (Z3)', comp.length === 0, comp.join(' | '));
const registration = moduleRegistrationLines(files['server.js']);
check(`R14 Anmeldung der Module in server.js höchstens ${MODULE_REGISTRATION_LIMIT} Zeilen (jetzt ${registration})`, registration > 0 && registration <= MODULE_REGISTRATION_LIMIT,
  `${registration} Zeilen: Schwelle aus ADR 0027 (Nachtrag „Z3 neu gefasst“) erreicht – den Nutzer fragen, ob Module ab jetzt ihre Dienste selbst nennen und sich selbst anmelden (Issue #170)`);

for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.ok ? '' : `  -> ${r.info}`}`);
process.exit(results.every(r => r.ok) ? 0 : 1);
