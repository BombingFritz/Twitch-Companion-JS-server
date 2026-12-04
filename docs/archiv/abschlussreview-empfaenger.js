// Abschlussreview ADR 0027: Listet je EventSub-Typ die Empfänger in Aufrufreihenfolge (Attrappen, kein Netz).
// Aufruf: node abschlussreview-empfaenger.js <server.js>
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os');
const { EventEmitter } = require('events');
const server = path.resolve(process.argv[2]);
const PORT = 45000 + Math.floor(Math.random() * 3000);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empf-'));
fs.writeFileSync(path.join(dir, '.env'), `CLIENT_ID=x\nCLIENT_SECRET=y\nREDIRECT_URI=http://localhost:${PORT}/callback\nPORT=${PORT}\n`);
fs.writeFileSync(path.join(dir, 'tokens.json'), JSON.stringify({ access_token: 'T', refresh_token: 'R', broadcaster_id: '4711', obtained_at: Date.now(), expires_in: 99999 }));
process.chdir(dir);
class WS extends EventEmitter { constructor() { super(); this.readyState = 1; } close() {} terminate() {} } WS.OPEN = 1;
const ax = { get: async () => ({ data: { data: [] } }), post: async () => ({ data: { data: [] } }), patch: async () => ({ data: {} }), delete: async () => ({ data: {} }) };
const orig = Module._load; const rl = new EventEmitter(); const reg = [];
Module._load = function (r, parent, ...a) {
  if (r === 'ws') return WS; if (r === 'axios') return ax; if (r === 'readline') return { createInterface: () => rl };
  const m = orig.call(this, r, parent, ...a);
  if (r === './core/eventsub') return { ...m, createEventSub: ctx => { const es = m.createEventSub(ctx); const on = es.on; es.on = (t, o, fn) => { reg.push([t, o, fn && fn.constructor.name === 'AsyncFunction' ? 'async' : 'sync']); return on(t, o, fn); }; return es; } };
  return m;
};
const real = console.log; console.log = console.warn = console.error = () => {};
require(server);
setTimeout(() => { const by = {}; for (const [t, o, k] of reg) (by[t] = by[t] || []).push(`${o}(${k})`); for (const t of Object.keys(by)) real(`${t}: ${by[t].join(' → ')}`); process.exit(0); }, 2000);
