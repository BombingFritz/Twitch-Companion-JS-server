// Nachmessung ADR 0027, Z13 (Module optional): je Zusatzmodul eine Kopie von server.js ohne dessen Anmeldeblock
// (moduleHost.add(create…Module({ … }))) neben das Original legen, mit Attrappen (ws, axios, readline) starten und prüfen:
// startet, /status 200, ein anderes Modul antwortet, keine Fehlerzeile. Gegenprobe: unverändertes server.js.
// Aufruf: node weglassen.js <repo-wurzel>            alle
//         node weglassen.js <server-datei> lauf        ein Lauf (intern)
'use strict';
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const { EventEmitter } = require('events');
const { spawnSync } = require('child_process');

if (process.argv[3] !== 'lauf') {
  const root = path.resolve(process.argv[2]);
  const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const blocks = [];
  const re = /^moduleHost\.add\(create(\w+)Module\(/gm;
  let m;
  while ((m = re.exec(src))) {
    let depth = 0, i = m.index, started = false;
    for (; i < src.length; i++) { if (src[i] === '(') { depth++; started = true; } else if (src[i] === ')') { depth--; if (started && depth === 0) break; } }
    const end = src.indexOf('\n', i) + 1;
    blocks.push({ name: m[1], start: m.index, end });
  }
  const runOne = (label, file) => {
    const r = spawnSync(process.execPath, [__filename, file, 'lauf'], { encoding: 'utf8', timeout: 60000, cwd: root });
    const line = (r.stdout || '').split('\n').find(l => l.startsWith('ERGEBNIS '));
    console.log(`${label} | ${line ? line.slice(9) : `ABBRUCH exit ${r.status}: ${(r.stderr || '').trim().split('\n').slice(-2).join(' / ').slice(0, 200)}`}`);
  };
  console.log(`Anmeldeblöcke: ${blocks.map(b => b.name).join(', ')}`);
  runOne('Gegenprobe (alle Module)', path.join(root, 'server.js'));
  for (const b of blocks) {
    const file = path.join(root, `server-ohne-${b.name}.js`);
    fs.writeFileSync(file, src.slice(0, b.start) + `// Nachmessung: ${b.name} weggelassen\n` + src.slice(b.end));
    try { runOne(`ohne ${b.name}`, file); } finally { fs.unlinkSync(file); }
  }
  process.exit(0);
}

const serverPath = path.resolve(process.argv[2]);
const PORT = 46000 + Math.floor(Math.random() * 1500);
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'weglassen-'));
fs.writeFileSync(path.join(workDir, '.env'), `CLIENT_ID=<CLIENT_ID>\nCLIENT_SECRET=GEHEIM-ATTRAPPE\nREDIRECT_URI=http://localhost:${PORT}/callback\nPORT=${PORT}\nSCOPES=chat:read\n`);
fs.writeFileSync(path.join(workDir, 'tokens.json'), JSON.stringify({ access_token: 'T', refresh_token: 'R', broadcaster_id: '4711', broadcaster_name: 'testkanal', obtained_at: Date.now(), expires_in: 99999, expires_at: Date.now() + 99999000 }));
process.chdir(workDir);
const sockets = [];
class FakeWS extends EventEmitter { constructor() { super(); this.readyState = 1; sockets.push(this); } close() {} terminate() {} }
FakeWS.OPEN = 1;
const fakeAxios = {
  post: async () => ({ data: { data: [{ is_sent: true }] } }),
  get: async url => ({ data: { data: url.includes('channels') ? [{ game_name: 'UBOAT' }] : [] } }),
  patch: async () => ({ data: { data: [] } }), delete: async () => ({ data: {} }),
};
const rl = new EventEmitter();
const orig = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'ws') return FakeWS;
  if (request === 'axios') return fakeAxios;
  if (request === 'readline') return { createInterface: () => rl };
  return orig.call(this, request, ...rest);
};
const logs = [];
console.log = console.info = console.warn = console.error = (...a) => logs.push(a.map(String).join(' '));
const realExit = process.exit;
const report = o => { process.stdout.write('ERGEBNIS ' + JSON.stringify(o) + '\n'); try { process.chdir(os.tmpdir()); fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* egal */ } realExit(0); };
process.on('uncaughtException', err => report({ startet: `NEIN (${String(err.message).slice(0, 120)})` }));
try { require(serverPath); } catch (err) { report({ startet: `NEIN beim Laden (${String(err.message).slice(0, 120)})` }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const req = p => new Promise(res => { const r = http.get({ host: '127.0.0.1', port: PORT, path: p }, x => { x.resume(); x.on('end', () => res(x.statusCode)); }); r.on('error', e => res(e.code)); });
(async () => {
  for (let i = 0; i < 200 && !logs.some(l => l.includes('Server läuft auf')); i++) await sleep(25);
  if (!logs.some(l => l.includes('Server läuft auf'))) return report({ startet: 'NEIN (keine Startanzeige)', letzte: logs.slice(-2) });
  sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'session_welcome', message_id: 'w' }, payload: { session: { id: 's', keepalive_timeout_seconds: 3600 } } }));
  await sleep(1500);
  rl.emit('line', 'help');
  await sleep(200);
  const status = await req('/status');
  const overview = await req('/api/admin/overview');
  const andere = await req('/api/chat/active');   // Basismodul Chat-Brücke
  // Hilfezeilen (beginnen mit Leerzeichen, z. B. „bot show … letzter Fehler“) zählen nicht
  const fehler = logs.filter(l => /Fehler|nicht angemeldet|TypeError|ReferenceError/.test(l) && !/^\s/.test(l) && !/Kein aktiver Sub-Goal/.test(l));
  report({ startet: 'ja', status, overview, chatBruecke: andere, fehlerzeilen: fehler.length, erste: fehler.slice(0, 2).map(l => l.slice(0, 140)) });
})();
