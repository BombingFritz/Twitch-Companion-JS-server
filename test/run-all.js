// Führt alle Tests mit Attrappen nacheinander aus (npm test).
// Kein Netzwerk, kein Twitch, kein Home Assistant: ws, axios und readline werden in jedem Test ersetzt,
// jeder Test läuft in einem eigenen temporären Arbeitsverzeichnis mit Fake-.env und Fake-tokens.json.
// Die echten Laufzeitdateien im Projektordner werden nicht angefasst. Dauer: etwa 3–4 Minuten.
// Auswertung: Jeder Test gibt Zeilen "OK  …" oder "FAIL …" aus.
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const server = path.resolve(__dirname, '..', 'server.js');
const runs = [
  ['k3-test.js', []],
  ['shoutout-test.js', ['raid-ok']],
  ['shoutout-test.js', ['raid-fail']],
  ['shoutout-test.js', ['offline']],
  ['shoutout-test.js', ['start-ohne-ha']],
  ['port-test.js', []],
  ['bind-test.js', []],
  ['status-test.js', []],
  ['status-test.js', ['ohne-tokens']],
  ['keepalive-test.js', []],
  ['k9-test.js', []],
  ['bdu-test.js', []],
  ['jahr-test.js', ['2026-11-05T20:00:00', '2026-Q4', 'Quartal']],
  ['jahr-test.js', ['2026-12-31T23:59:00', '2026-Q4', 'Quartal']],
  ['jahr-test.js', ['2027-01-01T00:01:00', '2027', 'Jahr']],
  ['aktiv-test.js', ['aktiv']],
  ['aktiv-test.js', ['grammatik', '0.1']],
  ['aktiv-test.js', ['grammatik', '0.4']],
  ['aktiv-test.js', ['grammatik', '0.8']],
  ['uboat-test.js', ['an']],
  ['uboat-test.js', ['aus']],
  ['uboat-test.js', ['verlauf']],
  ['modul-test.js', ['schalten']],
  ['modul-test.js', ['gespeichert']],
  ['modul-test.js', ['defekt']],
  ['bot-test.js', ['ablauf']],
  ['bot-test.js', ['eingerichtet']],
  ['bot-test.js', ['ohne-bot']],
  ['bot-test.js', ['absender']],
  ['login-test.js', []],
  ['admin-test.js', ['ablauf']],
  ['admin-test.js', ['alle-herkuenfte']],
  ['admin-test.js', ['ohne-tokens']],
  ['admin-test.js', ['server-beenden']],
  ['admin-test.js', ['server-neustart']],
  ['admin-test.js', ['live-log']],
  ['admin-test.js', ['fehler-protokoll']],
  ['admin-test.js', ['fehler-defekt']],
  ['admin-test.js', ['whitelist']],
  ['admin-test.js', ['module']],
  ['admin-test.js', ['effekte']],
  ['admin-test.js', ['effekte-alt']],
  ['admin-test.js', ['statistik']],
  ['admin-test.js', ['privat']],
  ['admin-test.js', ['zuschauer']],
  ['admin-test.js', ['subgoal']],
  ['admin-test.js', ['wette']],
  ['admin-test.js', ['abstimmung']],
  ['admin-test.js', ['ergebnis']],
  ['admin-test.js', ['glueckspilz']],
  ['admin-test.js', ['http-log']],
  ['admin-test.js', ['chat-bruecke']],
  ['admin-test.js', ['abstimmung-start']],
  ['admin-test.js', ['unbehandelt']],
  ['admin-test.js', ['uhr']],
  ['admin-test.js', ['token-ausgabe']],
  ['admin-test.js', ['token-ausgabe-an']],
  ['admin-test.js', ['token-ausgabe-defekt']],
  ['stats-test.js', []],
  ['topics-lib-test.js', []],
  ['topics-test.js', []],
  ['stream-session-test.js', []],
  ['stream-reports-test.js', []],
  ['stream-log-test.js', []],
  ['twitch-api-test.js', []],
  ['admin-format-test.js', []],
  ['authserver-test.js', []],
  ['prediction-test.js', []],
  ['poll-test.js', []],
  ['result-messages-test.js', []],
  ['chat-bridge-test.js', []],
  ['consumer-polls-test.js', []],
  ['clients-test.js', []],
  ['widget-log-test.js', []],
  ['core-test.js', []],
  ['modules-test.js', []],
  ['kanal-test.js', []],   // core/channel.js: Kategorie und Chat-Abo (Issue #157, Schritt 3)
  ['lebenszyklus-test.js', []],   // Takte und Verbindungen nur zwischen start() und stop(); Prozess endet danach von selbst (Schritt 4)
  ['kern-dienste-test.js', []],
  ['architektur-test.js', []],
  ['vertrag-test.js', []],
  ['modulvertrag-test.js', []],
  ['golden-test.js', []],
  ['stream-kartei-test.js', []],
  ['uboat-akte-test.js', []],
  ['uboat-history-test.js', []],
  ['uboat-einlesen-test.js', []],
  ['kartei-test.js', ['an']],
  ['kartei-test.js', ['ohne']],
  ['kartei-test.js', ['rimworld']],
  ['kartei-test.js', ['texte']],
];
// Modultests ohne Gesamtserver (Issue #157, Schritt 2): jede Datei test/module/<modul>-test.js läuft ohne Eintrag hier mit
runs.push(...fs.readdirSync(path.join(__dirname, 'module')).filter(f => f.endsWith('-test.js')).sort().map(f => [path.join('module', f), []]));

let ok = 0, fail = 0;
const failures = [];
for (const [file, args] of runs) {
  const label = [file, ...args].join(' ');
  process.stdout.write(`▶ ${label} … `);
  const started = Date.now();
  const res = spawnSync(process.execPath, [path.join(__dirname, file), server, ...args], { encoding: 'utf8', timeout: 5 * 60 * 1000 });
  const lines = (res.stdout || '').split('\n');
  const okLines = lines.filter(l => l.startsWith('OK'));
  const failLines = lines.filter(l => l.startsWith('FAIL'));
  const crashed = res.status !== 0 || res.error || okLines.length + failLines.length === 0;
  ok += okLines.length;
  fail += failLines.length + (crashed ? 1 : 0);
  console.log(`${okLines.length} OK, ${failLines.length} FAIL${crashed ? ', ABBRUCH' : ''} (${Math.round((Date.now() - started) / 1000)} s)`);
  failLines.forEach(l => failures.push(`${label}: ${l}`));
  if (crashed) failures.push(`${label}: Abbruch (Exit ${res.status}${res.error ? ', ' + res.error.message : ''})\n${(res.stderr || '').trim().split('\n').slice(-5).join('\n')}`);
}

console.log(`\nErgebnis: ${ok} OK, ${fail} FAIL`);
if (failures.length) { console.log('\nFehlgeschlagen:'); failures.forEach(f => console.log(' - ' + f)); }
process.exit(fail === 0 ? 0 : 1);
