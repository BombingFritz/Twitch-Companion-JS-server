// Abschlussreview ADR 0027: Fehlertoleranz je Modul. Schleust in ein Modul synchrone und asynchrone Fehler ein
// (EventSub-Empfänger, Route, Konsolenbefehl, Chat-Befehl, interne Ereignisse) und prüft: Server antwortet weiter,
// ein anderes Modul arbeitet weiter, die Logzeile nennt das Modul. Attrappen wie im Vertragsvergleich, kein Netzwerk.
// Aufruf: node abschlussreview-fehlertoleranz.js <server.js>            alle Module
//         node abschlussreview-fehlertoleranz.js <server.js> <modul> <sync|async>   ein Lauf (intern)
'use strict';
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const { EventEmitter } = require('events');
const { spawnSync } = require('child_process');
// Nachprüfung 07.12.2026: clients ergänzt; Nachmessung 11.12.2026: deck ergänzt
const MODULES = ['clients', 'topics', 'deck', 'subgoal', 'bdu', 'uboat', 'whitelist', 'privacy', 'kartei', 'predictions', 'effects', 'chat-bridge', 'raid', 'stats', 'admin'];

if (!process.argv[3]) {
  const server = path.resolve(process.argv[2]);
  console.log('Modul | Art | Server lebt | anderes Modul arbeitet | Logzeilen mit Modulname / ohne | ausgelöst');
  for (const m of MODULES) for (const kind of ['sync', 'async']) {
    const r = spawnSync(process.execPath, [__filename, server, m, kind], { encoding: 'utf8', timeout: 90000 });
    const line = (r.stdout || '').split('\n').find(l => l.startsWith('ERGEBNIS '));
    if (!line) { console.log(`${m} | ${kind} | ABBRUCH exit ${r.status} | ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' / ').slice(0, 300)}`); continue; }
    const o = JSON.parse(line.slice(9));
    console.log(`${m} | ${kind} | ${o.alive} | ${o.otherWorks} | ${o.named}/${o.unnamed} | ${o.triggered.join(',')}${o.unnamedLines.length ? ' | ohne Namen: ' + o.unnamedLines.join(' ;; ').slice(0, 300) : ''}`);
  }
  process.exit(0);
}

const serverPath = path.resolve(process.argv[2]), target = process.argv[3], kind = process.argv[4];
const PORT = 44000 + Math.floor(Math.random() * 1500);
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fehlertoleranz-'));
fs.writeFileSync(path.join(workDir, '.env'), `CLIENT_ID=<CLIENT_ID>\nCLIENT_SECRET=GEHEIM-ATTRAPPE\nREDIRECT_URI=http://localhost:${PORT}/callback\nPORT=${PORT}\nSCOPES=chat:read\nHA_WEBHOOK_URL=http://ha-attrappe.invalid/hook\n`);
fs.writeFileSync(path.join(workDir, 'tokens.json'), JSON.stringify({ access_token: 'T', refresh_token: 'R', broadcaster_id: '4711', broadcaster_name: 'testkanal', obtained_at: Date.now(), expires_in: 99999, expires_at: Date.now() + 99999000 }));
process.chdir(workDir);
const MARK = `EINGESCHLEUST-${target}`;
const boom = () => { if (kind === 'sync') throw new Error(MARK); return Promise.reject(new Error(MARK)); };
const triggered = new Set();
const wrapFn = (label, fn) => function (...a) { triggered.add(label); return boom(); };

const sockets = [];
class FakeWS extends EventEmitter { constructor() { super(); this.readyState = 1; sockets.push(this); } close() {} terminate() {} }
FakeWS.OPEN = 1;
const outgoing = [];
const fakeAxios = {
  post: async (url, body) => { outgoing.push({ url, body }); return { data: { data: [{ is_sent: true }] } }; },
  get: async url => { outgoing.push({ url }); return { data: { data: url.includes('channels') ? [{ game_name: 'UBOAT' }] : [] } }; },
  patch: async () => ({ data: { data: [] } }), delete: async () => ({ data: {} }),
};
const rl = new EventEmitter();
const orig = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'ws') return FakeWS;
  if (request === 'axios') return fakeAxios;
  if (request === 'readline') return { createInterface: () => rl };
  const real = orig.call(this, request, parent, ...rest);
  if (request === `./modules/${target}` && parent && parent.filename === serverPath) {
    const key = Object.keys(real).find(k => /^create.*Module$/.test(k));
    return { ...real, [key]: ctx => {
      const mod = real[key](ctx);
      const es = mod.eventsub || {};
      if (es.on) for (const t of Object.keys(es.on)) es.on[t] = wrapFn(`eventsub:${t}`, es.on[t]);
      if (mod.on) for (const e of Object.keys(mod.on)) mod.on[e] = wrapFn(`ereignis:${e}`, mod.on[e]);
      for (const c of mod.consoleCommands || []) c.handle = wrapFn(`konsole:${c.name}`, c.handle);
      for (const c of mod.chatCommands || []) c.handle = wrapFn(`chat:${c.name}`, c.handle);
      // zusätzliche Route, eingehängt über die Hülle des Modul-Hosts
      const routes = mod.routes || (mod.routes = {});
      const extra = app => app.get(`/__fehler/${target}`, () => { triggered.add('route'); return boom(); });
      const w = routes.widget;
      if (!w) routes.widget = extra;
      else if (typeof w === 'function') routes.widget = app => { w(app); extra(app); };
      else routes.widget = [...w, extra];
      return mod;
    } };
  }
  return real;
};
const logs = [];
console.log = console.info = console.warn = console.error = (...a) => logs.push(a.map(String).join(' '));
let exited = null;
const realExit = process.exit;
process.on('exit', c => { if (exited === null) exited = c; });
const report = o => { process.stdout.write('ERGEBNIS ' + JSON.stringify(o) + '\n'); try { process.chdir(os.tmpdir()); fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* egal */ } realExit(0); };
process.on('uncaughtException', err => report({ alive: `NEIN (uncaughtException: ${String(err.message).slice(0, 80)})`, otherWorks: '-', named: 0, unnamed: 0, triggered: [...triggered], unnamedLines: [] }));
require(serverPath);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const req = (p, method = 'GET', body, headers = {}) => new Promise(res => {
  const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', ...headers } }, x => { let d = ''; x.on('data', c => { d += c; }); x.on('end', () => res(x.statusCode)); });
  r.on('error', e => res(e.code)); r.end(body);
});
let n = 0;
const notify = (type, event) => sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'notification', subscription_type: type, message_id: `f${++n}` }, payload: { event } }));
const chat = (text, mod) => notify('channel.chat.message', { broadcaster_user_id: '4711', chatter_user_id: '501', chatter_user_login: 'zuschauer', chatter_user_name: 'zuschauer', message_id: `c${++n}`, message: { text }, badges: mod ? [{ set_id: 'broadcaster' }] : [] });

(async () => {
  for (let i = 0; i < 200 && !logs.some(l => l.includes('Server läuft auf')); i++) await sleep(25);
  sockets[0].emit('message', JSON.stringify({ metadata: { message_type: 'session_welcome', message_id: 'w' }, payload: { session: { id: 's', keepalive_timeout_seconds: 3600 } } }));
  await sleep(1500);
  const start = logs.length;
  // alle Auslöser
  await req(`/__fehler/${target}`);
  for (const t of ['stream.online', 'channel.update', 'channel.follow', 'channel.chat.notification', 'channel.raid', 'channel.poll.begin', 'channel.poll.end', 'channel.prediction.begin', 'channel.prediction.end', 'channel.shoutout.create', 'channel.goal.progress', 'stream.offline', 'channel.subscribe']) {
    notify(t, { broadcaster_user_id: '4711', id: 'x1', type: t === 'stream.online' ? 'live' : 'subscription', started_at: new Date().toISOString(), user_id: '9', user_login: 'u', notice_type: 'sub', chatter_user_id: '9', chatter_user_login: 'u', sub: {}, from_broadcaster_user_id: '77', from_broadcaster_user_login: 'raider', to_broadcaster_user_id: '4711', viewers: 1, outcomes: [], choices: [], category_name: 'UBOAT' });
  }
  for (const c of ['!privat', '!bdu hallo', '!soldbuch', '!raidstats']) chat(c, true);
  chat('Hallo', false);
  for (const c of ['topics show', 'subgoal show', 'bdu show', 'uboat show', 'whitelist list', 'kartei show', 'results show', 'events show', 'effects show', 'bdu deactivate', 'bdu activate', 'topics deactivate', 'topics activate']) rl.emit('line', c);
  await sleep(2500);
  // lebt der Server, arbeitet ein anderes Modul weiter?
  const status = await req('/status');
  const otherPath = target === 'subgoal' ? '/api/chat/active' : '/api/twitch/subcounter';
  const otherWorks = (await req(otherPath)) === 200 && (rl.emit('line', target === 'subgoal' ? 'whitelist list' : 'subgoal show'), await sleep(300), logs.slice(-6).some(l => /Sub-Goal:|Whitelist/.test(l)));
  const errLines = logs.slice(start).filter(l => l.includes(MARK));
  const named = errLines.filter(l => l.includes(target) || l.includes(`[${target}]`)).length;
  const unnamedLines = errLines.filter(l => !(l.includes(target))).map(l => l.split('\n')[0].slice(0, 160));
  report({ alive: status === 200 && exited === null ? 'ja' : `NEIN (${status})`, otherWorks: otherWorks ? 'ja' : 'nein', named, unnamed: unnamedLines.length, triggered: [...triggered], unnamedLines });
})();
