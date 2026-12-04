// Kern: Anmeldung der Module (core/modules.js, ADR 0027, Schritt 2) und Ereignisbus (core/events.js, Schritt 3c). Reiner Modultest ohne Server.
const path = require('path');
const { createModuleHost } = require(path.join(__dirname, '..', 'core', 'modules'));
const { createEvents } = require(path.join(__dirname, '..', 'core', 'events'));

const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const calls = [];
const host = createModuleHost();
host.add({
  name: 'a',
  routes: { widget: app => calls.push(`a-widget:${app}`), admin: app => calls.push(`a-admin:${app}`) },
  consoleCommands: [{ name: 'eins', help: [' eins x', ' eins y'], handle: parts => calls.push(`eins:${parts.join(' ')}`) }],
  quiet: { paths: ['/still'] },
  showsSilentEffects: () => false,
  overview: () => ({ n: 1 }),
  on: { 'stream.new': () => calls.push('a-new'), 'module.switched': p => calls.push(`a-switch:${p.key}`) },
});
host.add({
  name: 'b',
  routes: { widget: app => calls.push(`b-widget:${app}`) },
  consoleCommands: [{ name: 'zwei', help: [' zwei'], handle: () => calls.push('zwei') }],
  showsSilentEffects: () => true,
});
host.add({ name: 'leer' });

host.mountRoutes('APP', 'widget');
host.mountRoutes('APP', 'admin');
check('M1 Endpunkte je Phase, in der Reihenfolge der Anmeldung', JSON.stringify(calls.splice(0)) === '["a-widget:APP","b-widget:APP","a-admin:APP"]');
check('M2 Konsole: passender Befehl übernommen, fremder nicht', host.handleConsole('eins', ['eins', 'show']) === true && host.handleConsole('drei', ['drei']) === false
  && JSON.stringify(calls.splice(0)) === '["eins:eins show"]');
check('M3 Hilfezeilen in Reihenfolge der Anmeldung', JSON.stringify(host.helpLines()) === '[" eins x"," eins y"," zwei"]');
const ok200 = { statusCode: 200 };
check('M4 still, wenn ein Modul es sagt', host.isQuiet({ method: 'GET', path: '/still' }, ok200) && !host.isQuiet({ method: 'GET', path: '/laut' }, ok200));
check('M5 stille Effekte sichtbar, wenn ein Modul im Testmodus ist', host.silentEffectsVisible() === true);
check('M6 Übersicht unter dem Namen des Moduls, ohne Module ohne Beitrag', JSON.stringify(host.overview()) === '{"a":{"n":1}}');
host.events.emit('stream.new');
host.events.emit('module.switched', { key: 'topics' });
host.events.emit('unbekannt');
check('M7 Ereignisse an die Module, die darauf hören', JSON.stringify(calls.splice(0)) === '["a-new","a-switch:topics"]');

// Gemeinsamer Bus: server.js gibt ihn mit, Erzeuger rufen events.emit
const events = createEvents();
const errHost = createModuleHost({ events });
errHost.add({ name: 'kaputt', on: { 'stream.new': () => { throw new Error('bumm'); } } });
errHost.add({ name: 'heil', on: { 'stream.new': () => calls.push('heil') } });
const realError = console.error; const errors = []; console.error = m => errors.push(m);
let threw = false;
try { events.emit('stream.new'); } catch { threw = true; }
console.error = realError;
check('M8 Fehler in einem Modul: übrige Module laufen, Aufrufer bekommt keine Ausnahme, Fehler im Log', !threw && calls.includes('heil')
  && errors.some(e => e.includes('[Module] kaputt: Fehler bei Ereignis stream.new: bumm')), JSON.stringify(errors));
let dup = false;
try { errHost.add({ name: 'heil' }); } catch { dup = true; }
check('M9 Doppelter Modulname wird abgelehnt', dup);
check('M10 Gemeinsamer Bus: Host nutzt den mitgegebenen', errHost.events === events && JSON.stringify(events.eventNames()) === '["stream.new"]');
let badHandler = false;
try { errHost.add({ name: 'falsch', on: { 'stream.new': 'keine Funktion' } }); } catch { badHandler = true; }
check('M11 Empfänger, der keine Funktion ist, wird beim Anmelden abgelehnt, nichts halb angemeldet', badHandler && JSON.stringify(events.eventNames()) === '["stream.new"]'
  && (() => { let again = false; try { errHost.add({ name: 'falsch' }); } catch { again = true; } return !again; })());

// Seit 3d: EventSub durch Module, Einhängen an alter Stelle, stille Leseendpunkte
const placeHost = createModuleHost();
const mounted = [];
const fakeEventSub = { afterWelcome: (owner, fn) => mounted.push(`welcome:${owner}:${fn.name || 'fn'}`), on: (type, owner) => mounted.push(`on:${owner}:${type}`) };
placeHost.add({ name: 'eins', routes: { widget: () => mounted.push('route:eins') }, quiet: { paths: ['/eins'] }, consoleCommands: [{ name: 'eins', help: [' eins'], handle() {} }],
  eventsub: { afterWelcome: [function aboEins() {}], on: { 'channel.x': () => {} } } });
placeHost.add({ name: 'zwei', routes: { widget: () => mounted.push('route:zwei') }, quiet: { paths: ['/zwei'] }, consoleCommands: [{ name: 'zwei', help: [' zwei'], handle() {} }],
  eventsub: { afterWelcome: [function aboZwei() {}, function standZwei() {}], on: { 'channel.y': () => {}, 'stream.online': () => {} } } });
placeHost.mountRoutes('APP', 'widget', 'zwei');
placeHost.mountEventSub(fakeEventSub, 'welcome', 'zwei');
placeHost.mountRoutes('APP', 'widget');
placeHost.mountEventSub(fakeEventSub, 'welcome');
placeHost.mountEventSub(fakeEventSub, 'handlers');
check('M12 Einhängen mit Namen an eigener Stelle, danach ohne Namen nur die übrigen; Schritte und Empfänger in Reihenfolge', JSON.stringify(mounted)
  === '["route:zwei","welcome:zwei:aboZwei","welcome:zwei:standZwei","route:eins","welcome:eins:aboEins","on:eins:channel.x","on:zwei:channel.y","on:zwei:stream.online"]', JSON.stringify(mounted));
const zweiHelp = placeHost.helpLines('zwei');
check('M13 Hilfezeilen an eigener Stelle, danach ohne Namen nur die übrigen; stille Leseendpunkte aller Module', JSON.stringify(zweiHelp) === '[" zwei"]'
  && JSON.stringify(placeHost.helpLines()) === '[" eins"]'
  && placeHost.isQuiet({ method: 'GET', path: '/eins' }, { statusCode: 200 }) && placeHost.isQuiet({ method: 'GET', path: '/zwei' }, { statusCode: 200 }));

// Haken quiet (Zwischenprüfung Z9, ersetzt isQuiet und pollPaths): GET-Leseendpunkte mit "http debug", eigene Regel mit eigenem Testmodus
let tasteDebug = false;
const quietHost = createModuleHost();
quietHost.add({ name: 'lesen', quiet: { paths: ['/api/stand'] } });
quietHost.add({ name: 'taste', quiet: { paths: ['/api/taste'], prefixes: ['/api/taste/'], getOnly: false, ignoreCase: true, debug: () => tasteDebug } });
const q = (method, p, status = 200, httpDebug = false) => quietHost.isQuiet({ method, path: p }, { statusCode: status }, httpDebug);
const quietBefore = [q('GET', '/api/stand'), q('POST', '/api/stand'), q('GET', '/api/stand', 404), q('GET', '/api/stand', 200, true),
  q('POST', '/API/Taste/next'), q('GET', '/api/taste'), q('GET', '/api/taste', 200, true), q('GET', '/api/tastex')];
tasteDebug = true;
const quietDebug = q('POST', '/api/taste/next');
const oldHook = refuseQuiet => { try { createModuleHost().add(refuseQuiet); return ''; } catch (err) { return err.message; } };
const oldIsQuiet = oldHook({ name: 'alt1', isQuiet: () => true });
const oldPoll = oldHook({ name: 'alt2', pollPaths: ['/x'] });
const badQuiet = oldHook({ name: 'alt3', quiet: { paths: '/x' } });
check('M27 quiet: nur GET und unter 400, "http debug" zeigt Leseendpunkte; eigene Regel mit Präfix, ohne Groß-/Kleinschreibung, eigenem Testmodus; alte Haken abgelehnt',
  JSON.stringify(quietBefore) === '[true,false,false,false,true,true,true,false]' && quietDebug === false
  && oldIsQuiet.includes('isQuiet gibt es nicht mehr') && oldPoll.includes('pollPaths gibt es nicht mehr') && badQuiet.includes('quiet braucht'),
  JSON.stringify({ quietBefore, quietDebug, oldIsQuiet, oldPoll, badQuiet }));
// frischer Host: placeHost ist schon eingehängt und würde jedes add() und Einhängen aus anderem Grund ablehnen (Z5)
const freshHost = createModuleHost();
const errorOf = fn => { try { fn(); return ''; } catch (err) { return err.message; } };
const badStep = errorOf(() => freshHost.add({ name: 'drei', eventsub: { afterWelcome: ['kein Schritt'] } }));
const unknown = errorOf(() => freshHost.mountRoutes('APP', 'widget', 'gibtsnicht'));
check('M14 Ungültiger Schritt beim Anmelden abgelehnt, unbekannter Modulname beim Einhängen ein Fehler', badStep.includes('keine Funktion')
  && unknown.includes('nicht angemeldet'), JSON.stringify({ badStep, unknown }));

// Zwischenprüfung Z5: Einhängen ist einmalig, add() nur davor. Sonst wären Routen oder Abos still doppelt oder gar nicht da.
const secondRoutes = errorOf(() => placeHost.mountRoutes('APP', 'widget'));
const lateNamed = errorOf(() => placeHost.mountEventSub(fakeEventSub, 'welcome', 'eins'));
const lateAdd = errorOf(() => placeHost.add({ name: 'spaet' }));
const onceHost = createModuleHost();
onceHost.add({ name: 'x', routes: { widget: () => {} } });
onceHost.mountRoutes('APP', 'widget', 'x');
const namedTwice = errorOf(() => onceHost.mountRoutes('APP', 'widget', 'x'));
const otherPart = errorOf(() => placeHost.mountRoutes('APP', 'admin'));
check('M19 Zweites Einhängen, Einhängen mit Namen danach und add() danach werfen; noch nicht eingehängte Teile bleiben offen',
  secondRoutes.includes('routes-widget ist schon eingehängt') && lateNamed.includes('Modul eins kommt zu spät') && lateAdd.includes('Modul spaet kommt zu spät')
  && namedTwice.includes('Modul x ist schon eingehängt') && otherPart === '' && JSON.stringify(placeHost.helpLines()) === '[" eins"]',
  JSON.stringify({ secondRoutes, lateNamed, lateAdd, namedTwice, otherPart }));

// Zwischenprüfung Z4: Fehler in Konsolenbefehlen und Routen eines Moduls mit Modulname im Log, Route antwortet 500 als JSON ohne Stack
const guardHost = createModuleHost();
const registered = {};
const fakeApp = {
  get(p, ...handlers) { registered[`GET ${p}`] = handlers; return this; },
  post(p, ...handlers) { registered[`POST ${p}`] = handlers; return this; },
  use(...args) { registered.use = args; return this; },
  locals: { kennung: 'app' },
};
guardHost.add({
  name: 'wackel',
  consoleCommands: [
    { name: 'sync', handle: () => { throw new Error('sync kaputt'); } },
    { name: 'spaet', handle: async () => { throw new Error('async kaputt'); } },
  ],
  routes: { widget: app => {
    app.get('/api/wackel/sync', () => { throw new Error('route kaputt'); });
    app.post('/api/wackel/async', async () => { throw new Error('async route kaputt'); });
    app.get('/api/wackel/gut', (req, res) => res.json({ ok: true, locals: app.locals.kennung }));
    const subApp = (req, res, next) => next(); subApp.handle = () => {}; subApp.set = () => {};
    app.use((err, req, res, next) => next(err), subApp);   // Fehler-Middleware und Unter-App bleiben unverändert
  } },
});
guardHost.mountRoutes(fakeApp, 'widget');
const fakeRes = () => { const r = { code: 200, body: null, headersSent: false }; r.status = c => { r.code = c; return r; }; r.json = b => { r.body = b; r.headersSent = true; return r; }; return r; };
const guardChecks = async () => {
  const guardLogs = []; const keepErr = console.error; console.error = m => guardLogs.push(m);
  let consoleThrew = false;
  let took = [];
  try { took = [guardHost.handleConsole('sync', ['sync']), guardHost.handleConsole('spaet', ['spaet'])]; } catch { consoleThrew = true; }
  const resSync = fakeRes(), resAsync = fakeRes(), resGood = fakeRes();
  let routeThrew = false;
  try {
    registered['GET /api/wackel/sync'][0]({ method: 'GET', path: '/api/wackel/sync' }, resSync, () => {});
    registered['POST /api/wackel/async'][0]({ method: 'POST', path: '/api/wackel/async' }, resAsync, () => {});
    registered['GET /api/wackel/gut'][0]({ method: 'GET', path: '/api/wackel/gut' }, resGood, () => {});
  } catch { routeThrew = true; }
  const until = Date.now() + 2000;
  while (Date.now() < until && guardLogs.length < 4) await new Promise(r => setTimeout(r, 5));
  console.error = keepErr;
  check('M20 Fehler im Konsolenbefehl eines Moduls (sync und async): Befehl gilt als übernommen, Logzeile mit Modulname, keine Ausnahme',
    !consoleThrew && JSON.stringify(took) === '[true,true]'
    && guardLogs.some(l => l.includes('[Module] wackel: Fehler bei Konsolenbefehl sync: sync kaputt'))
    && guardLogs.some(l => l.includes('[Module] wackel: Fehler bei Konsolenbefehl spaet: async kaputt')), JSON.stringify(guardLogs));
  const expected = '{"error":"Interner Fehler","module":"wackel"}';
  check('M21 Fehler in einer Route eines Moduls (sync und async): 500 mit JSON ohne Stack, Logzeile mit Modulname; heile Route, Fehler-Middleware und Unter-App unverändert',
    !routeThrew && resSync.code === 500 && JSON.stringify(resSync.body) === expected && resAsync.code === 500 && JSON.stringify(resAsync.body) === expected
    && guardLogs.some(l => l.includes('[Module] wackel: Fehler bei GET /api/wackel/sync: route kaputt'))
    && guardLogs.some(l => l.includes('[Module] wackel: Fehler bei POST /api/wackel/async: async route kaputt'))
    && resGood.code === 200 && JSON.stringify(resGood.body) === '{"ok":true,"locals":"app"}'
    && registered.use[0].length === 4 && typeof registered.use[1].handle === 'function', JSON.stringify({ resSync, resAsync, resGood, guardLogs }));
};
const cmdHost = createModuleHost({ builtInCommands: ['help', 'bot'] });
cmdHost.add({ name: 'a', consoleCommands: [{ name: 'aa', handle() {} }] });
const refuse = mod => { try { cmdHost.add(mod); return ''; } catch (err) { return err.message; } };
const twice = refuse({ name: 'b', consoleCommands: [{ name: 'aa', handle() {} }] });
const builtin = refuse({ name: 'c', consoleCommands: [{ name: 'bot', handle() {} }] });
check('M15 Doppelter Konsolenbefehl (anderes Modul oder server.js selbst) wird beim Anmelden abgelehnt', twice.includes('hat schon Modul a') && builtin.includes('behandelt server.js schon selbst'), JSON.stringify({ twice, builtin }));

// Haken switchable und chatFeatures (Schritt 4): an den Kern weitergereicht, ohne Kern-Anmeldung oder ohne Namen abgelehnt
const handedOver = [];
const coreHost = createModuleHost({ onSwitchable: (key, s) => handedOver.push(`schalter:${key}:${s.name}:${s.offText || '-'}`), onChatFeature: (key, f) => handedOver.push(`chat:${key}:${f.name}:${f.sender}:${f.logPrefix}`) });
coreHost.add({ name: 'funk', switchable: { name: 'Funk', offText: 'Funk ruht' }, chatFeatures: { funk: { name: 'Funk', sender: 'bot', logPrefix: '[Funk] ' } } });
const refuseCore = (host, mod) => { try { host.add(mod); return ''; } catch (err) { return err.message; } };
const noName = refuseCore(coreHost, { name: 'ohne', switchable: {} });
const noFeatureName = refuseCore(coreHost, { name: 'ohne2', chatFeatures: { x: {} } });
const noCore = refuseCore(createModuleHost(), { name: 'funk2', switchable: { name: 'Funk 2' } });
// Haken effectTypes (Schritt 4, effects): still und Text der Logzeile je Effekttyp; doppelt oder ohne describe abgelehnt
const effectHost = createModuleHost();
effectHost.add({ name: 'laut', effectTypes: { follow: { describe: (meta, count) => `${count}x @${meta.userName}` } } });
effectHost.add({ name: 'leise', effectTypes: { thema: { silent: true, describe: meta => `Thema ${meta.title}` } } });
const effectDup = refuseCore(effectHost, { name: 'doppelt', effectTypes: { follow: { describe: () => '' } } });
const effectNoText = refuseCore(effectHost, { name: 'ohne', effectTypes: { x: {} } });
check('M26 effectTypes: still nur für angemeldete stille Typen, Text vom Modul, unbekannt undefined; doppelt oder ohne describe abgelehnt',
  effectHost.isSilentEffect('thema') && !effectHost.isSilentEffect('follow') && !effectHost.isSilentEffect('unbekannt')
  && effectHost.describeEffect('follow', { userName: 'anna' }, 2) === '2x @anna' && effectHost.describeEffect('thema', { title: 'A' }) === 'Thema A'
  && effectHost.describeEffect('unbekannt', {}) === undefined && effectDup.includes('hat schon Modul laut') && effectNoText.includes('braucht describe'),
  JSON.stringify({ effectDup, effectNoText }));

// Einzelne Schritte nach dem Welcome an ihrer alten Stelle (Schritt 4, predictions): Abos früh, Ausgangsstand später
const welcomeOrder = [];
const welcomeEventSub = { afterWelcome: (owner, fn) => welcomeOrder.push(`${owner}:${fn.name || fn()}`), on() {} };
const stepHost = createModuleHost();
stepHost.add({ name: 'wette', eventsub: { afterWelcome: [() => 'abo', () => 'stand'] } });
stepHost.add({ name: 'andere', eventsub: { afterWelcome: [() => 'x'] } });
stepHost.mountEventSub(welcomeEventSub, 'welcome', 'wette', [0]);
welcomeOrder.push('server:mitte');
stepHost.mountEventSub(welcomeEventSub, 'welcome', 'wette', [1]);
let stepAgain = ''; try { stepHost.mountEventSub(welcomeEventSub, 'welcome', 'wette', [1]); } catch (err) { stepAgain = err.message; }
let stepMissing = ''; try { stepHost.mountEventSub(welcomeEventSub, 'welcome', 'wette', [5]); } catch (err) { stepMissing = err.message; }
stepHost.mountEventSub(welcomeEventSub, 'welcome');   // ohne Namen: nur noch die übrigen
check('M25 Schritte nach dem Welcome einzeln an der alten Stelle; ohne Namen danach nicht doppelt; doppelt oder fehlend wirft',
  JSON.stringify(welcomeOrder) === '["wette:abo","server:mitte","wette:stand","andere:x"]' && stepAgain.includes('schon eingehängt') && stepMissing.includes('keinen Schritt 5'),
  JSON.stringify({ welcomeOrder, stepAgain, stepMissing }));

// Empfänger einzelner Ereignistypen an ihrer alten Stelle (Schritt 4, stats): Statistik zwischen den Empfängern anderer Bereiche
const handlerOrder = [];
const handlerEventSub = { afterWelcome() {}, on: (type, owner) => handlerOrder.push(`${type}:${owner}`) };
const typeHost = createModuleHost();
typeHost.add({ name: 'zaehler', eventsub: { on: { 'a.ende': () => {}, 'b.chat': () => {}, 'c.rest': () => {} } } });
typeHost.add({ name: 'andere', eventsub: { on: { 'a.ende': () => {} } } });
typeHost.mountEventSub(handlerEventSub, 'handlers', 'zaehler', ['b.chat']);
handlerOrder.push('b.chat:server');
typeHost.mountEventSub(handlerEventSub, 'handlers', 'andere');
typeHost.mountEventSub(handlerEventSub, 'handlers', 'zaehler', ['a.ende']);
let typeAgain = ''; try { typeHost.mountEventSub(handlerEventSub, 'handlers', 'zaehler', ['a.ende']); } catch (err) { typeAgain = err.message; }
let typeMissing = ''; try { typeHost.mountEventSub(handlerEventSub, 'handlers', 'zaehler', ['x.fehlt']); } catch (err) { typeMissing = err.message; }
typeHost.mountEventSub(handlerEventSub, 'handlers');   // ohne Namen: nur noch die übrigen
let typeLate = ''; try { typeHost.mountEventSub(handlerEventSub, 'handlers', 'zaehler', ['c.rest']); } catch (err) { typeLate = err.message; }
check('M28 Empfänger einzelner Ereignistypen an der alten Stelle; ohne Namen danach nicht doppelt; doppelt, fehlend oder zu spät wirft',
  JSON.stringify(handlerOrder) === '["b.chat:zaehler","b.chat:server","a.ende:andere","a.ende:zaehler","c.rest:zaehler"]'
  && typeAgain.includes('schon eingehängt') && typeMissing.includes('keinen Empfänger für x.fehlt') && typeLate.includes('kommt zu spät'),
  JSON.stringify({ handlerOrder, typeAgain, typeMissing, typeLate }));

// Beiträge zu /status und Übersicht, Routen in Teilen, mehrere stille Regeln (Schritt 4, admin)
{
  const realError = console.error, errors = [];
  console.error = (...a) => errors.push(a.join(' '));
  const host = createModuleHost();
  const mounted = [];
  host.add({ name: 'eins', statusFields: () => ({ a_count: 1 }), overviewFields: () => ({ stream: 'live' }), overview: () => ({ x: 1 }),
    routes: { admin: [() => mounted.push('eins-0'), () => mounted.push('eins-1'), () => mounted.push('eins-2')] },
    quiet: [{ paths: ['/api/a'] }, { paths: ['/api/admin/b'], debug: () => false }] });
  host.add({ name: 'kaputt', statusFields: () => { throw new Error('defekt'); }, overview: () => { throw new Error('defekt'); }, routes: { admin: () => mounted.push('kaputt') } });
  host.add({ name: 'zwei', statusFields: () => ({ b_count: 2 }) });
  const status = [host.statusFields(), host.statusFields()], ov = host.overview(), ovFields = host.overviewFields();
  host.mountRoutes({}, 'admin', 'eins', [1]);
  mounted.push('server');
  let partAgain = ''; try { host.mountRoutes({}, 'admin', 'eins', [1]); } catch (err) { partAgain = err.message; }
  let partMissing = ''; try { host.mountRoutes({}, 'admin', 'eins', [7]); } catch (err) { partMissing = err.message; }
  host.mountRoutes({}, 'admin');   // ohne Namen: nur noch die übrigen Teile
  console.error = realError;
  const quietAt = (p, debug) => host.isQuiet({ method: 'GET', path: p }, { statusCode: 200 }, debug);
  check('M29 statusFields und overviewFields zusammengeführt; Fehler eines Moduls lässt nur dessen Teil weg, Logzeile einmal',
    JSON.stringify(status[1]) === '{"a_count":1,"b_count":2}' && JSON.stringify(ovFields) === '{"stream":"live"}' && JSON.stringify(ov) === '{"eins":{"x":1}}'
    && errors.filter(e => e.includes('kaputt') && e.includes('statusFields')).length === 1, JSON.stringify({ status, ov, ovFields, errors }));
  check('M30 Routen in Teilen an der alten Stelle, danach nicht doppelt; doppelt oder fehlend wirft; mehrere stille Regeln je Modul',
    mounted.join() === 'eins-1,server,eins-0,eins-2,kaputt' && partAgain.includes('schon eingehängt') && partMissing.includes('keinen Routen-Teil 7')
    && quietAt('/api/a', false) && !quietAt('/api/a', true) && quietAt('/api/admin/b', true) && !quietAt('/api/c', false), JSON.stringify({ mounted, partAgain, partMissing }));
}

// Konsole des Kerns (core/console.js): Befehle der Module, gesperrte Namen, Fehler beenden den Server nicht
{
  const readline = require('readline'), { EventEmitter } = require('events');
  const { createConsole, CORE_COMMANDS } = require(path.join(__dirname, '..', 'core', 'console'));
  const realCreate = readline.createInterface, realLog = console.log, realError = console.error, out = [], errors = [], rl = new EventEmitter();
  readline.createInterface = () => rl;
  const host = createModuleHost({ builtInCommands: CORE_COMMANDS });
  let moduleGot = null, blocked = '';
  host.add({ name: 'm', consoleCommands: [{ name: 'mein', help: [' mein show'], handle: parts => { moduleGot = parts.join(' '); } }] });
  try { host.add({ name: 'n', consoleCommands: [{ name: 'bot', handle() {} }] }); } catch (err) { blocked = err.message; }
  const con = createConsole({ moduleHost: host, chat: {}, chatSenderValues: [], auth: { loadBotConfig: () => ({}), removeBotConfig: () => { throw new Error('Datei gesperrt'); } } });
  console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => errors.push(a.join(' '));
  let crashed = false;
  try { for (const line of ['mein show', 'bot remove', 'http debug on', 'help', 'quatsch', '  ']) rl.emit('line', line); } catch { crashed = true; }
  console.log = realLog; console.error = realError; readline.createInterface = realCreate;
  check('M31 Konsole: Befehl ans Modul, Kernbefehle gesperrt, Fehler im Kernbefehl nur im Log, Testmodus, Hilfe, unbekannter Befehl',
    !crashed && moduleGot === 'mein show' && blocked.includes('bot') && errors.join().includes('Fehler bei "bot": Datei gesperrt') && con.httpDebug() === true
    && out.includes(' mein show') && out.some(l => l.startsWith('Unbekannter Befehl "quatsch"')), JSON.stringify({ crashed, moduleGot, blocked, errors }));
}

// Lebenszyklus start/stop (Schritt 4, erstes Modul mit eigenem Timer): mit Namen an der alten Stelle, ohne Namen die übrigen,
// danach geschlossen; stop für alle; Fehler mit Modulname, die übrigen laufen weiter
const lifeChecks = async () => {
  const life = [];
  const lifeHost = createModuleHost();
  lifeHost.add({ name: 'frueh', start: () => life.push('start:frueh'), stop: () => life.push('stop:frueh') });
  lifeHost.add({ name: 'kaputt', start: () => { throw new Error('bumm'); }, stop: () => Promise.reject(new Error('später')) });
  lifeHost.add({ name: 'ohne' });
  const lifeErrors = []; const keepLifeErr = console.error; console.error = m => lifeErrors.push(m);
  lifeHost.start('frueh');
  lifeHost.start();
  let lifeAgain = ''; try { lifeHost.start(); } catch (err) { lifeAgain = err.message; }
  lifeHost.stop();
  const badHook = refuseCore(createModuleHost(), { name: 'x', start: 'nein' });
  await new Promise(r => setImmediate(r));
  console.error = keepLifeErr;
  check('M24 start/stop: mit Namen zuerst, ohne Namen die übrigen und danach geschlossen; stop für alle; Fehler mit Modulname; kein Funktionswert abgelehnt',
    JSON.stringify(life) === '["start:frueh","stop:frueh"]' && lifeAgain.includes('schon eingehängt')
    && lifeErrors.includes('[Module] kaputt: Fehler bei start: bumm') && lifeErrors.includes('[Module] kaputt: Fehler bei stop: später') && badHook.includes('start ist keine Funktion'),
    JSON.stringify({ life, lifeAgain, lifeErrors, badHook }));
};
check('M23 switchable und chatFeatures: an den Kern weitergereicht; ohne Namen oder ohne Kern abgelehnt', JSON.stringify(handedOver) === '["schalter:funk:Funk:Funk ruht","chat:funk:Funk:bot:[Funk] "]'
  && noName.includes('switchable braucht einen Namen') && noFeatureName.includes('Chat-Funktion x braucht einen Namen') && noCore.includes('kein Modul-Schalter im Kern'), JSON.stringify({ handedOver, noName, noFeatureName, noCore }));

// Chat-Befehle der Module (3d)
const chatHost = createModuleHost({ builtInChatCommands: ['!BdU', '!raidstats'] });
const heard = [];
chatHost.add({ name: 'gruss', chatCommands: [
  { name: '!hallo', handle: (evt, args) => heard.push(`hallo:${evt.chatter_user_login}:${args.join('|')}`) },
  { name: '!nurmod', modOnly: true, handle: () => heard.push('nurmod') },
  { name: '!selten', cooldownMs: 60000, handle: () => heard.push('selten') },
  { name: '!kaputt', handle: () => { throw new Error('bumm'); } },
] });
const refuseChat = mod => { try { chatHost.add(mod); return ''; } catch (err) { return err.message; } };
const chatTwice = refuseChat({ name: 'zwei', chatCommands: [{ name: '!hallo', handle() {} }] });
const chatBuiltin = refuseChat({ name: 'drei', chatCommands: [{ name: '!bdu', handle() {} }] });
const chatBad = refuseChat({ name: 'vier', chatCommands: [{ name: '!Gross', handle() {} }] });
check('M16 Chat-Befehle: doppelt, von server.js schon belegt (ohne Groß-/Kleinschreibung) oder ungültig wird beim Anmelden abgelehnt', chatTwice.includes('hat schon Modul gruss')
  && chatBuiltin.includes('behandelt server.js schon selbst') && chatBad.includes('Kleinbuchstaben') && JSON.stringify(chatHost.chatCommandNames()) === '["!hallo","!nurmod","!selten","!kaputt"]', JSON.stringify({ chatTwice, chatBuiltin, chatBad }));
const chatChecks = async () => {
  const msg = (text, extra = {}) => ({ message: { text }, chatter_user_login: 'zuschauer', broadcaster_user_id: '1', ...extra });
  const chatLogs = []; const keepLog = console.log, keepErr = console.error; console.log = console.error = m => chatLogs.push(m);
  const isMod = evt => (evt.badges || []).some(b => b.set_id === 'moderator');
  const r1 = await chatHost.handleChat(msg('  !HALLO  du da '), { isMod });
  const r2 = await chatHost.handleChat(msg('!hallo'), { isMod });
  const r3 = await chatHost.handleChat(msg('hallo !hallo'), { isMod });
  const r4 = await chatHost.handleChat(msg('!hallo', { source_broadcaster_user_id: '2' }), { isMod });
  await chatHost.handleChat(msg('!nurmod'), { isMod });
  await chatHost.handleChat(msg('!nurmod', { badges: [{ set_id: 'moderator' }] }), { isMod });
  await chatHost.handleChat(msg('!selten'), { isMod });
  await chatHost.handleChat(msg('!selten'), { isMod });
  let threw = false; try { await chatHost.handleChat(msg('!kaputt'), { isMod }); } catch { threw = true; }
  console.log = keepLog; console.error = keepErr;
  check('M17 Chat-Befehl: erstes Wort ohne Groß-/Kleinschreibung, Argumente, nicht aus fremdem Kanal (Shared Chat)', r1 && r2 && !r3 && !r4
    && JSON.stringify(heard.slice(0, 2)) === '["hallo:zuschauer:du|da","hallo:zuschauer:"]', JSON.stringify({ heard, r3, r4 }));
  check('M18 modOnly, Abklingzeit und Fehler im Befehl: mit Logzeile, kein Abbruch', JSON.stringify(heard.slice(2)) === '["nurmod","selten"]' && !threw
    && chatLogs.some(l => l.includes('!nurmod von @zuschauer ignoriert – nur für Mods')) && chatLogs.some(l => l.includes('!selten von @zuschauer ignoriert – Abklingzeit'))
    && chatLogs.some(l => l.includes('[Module] gruss: Fehler bei Chat-Befehl !kaputt: bumm')), JSON.stringify({ heard, chatLogs }));

  // Mit Namen an der alten Stelle der Befehlskette (Übergang, z. B. !bdu): nur dieses Modul; ohne Namen danach nicht noch einmal
  const placedHost = createModuleHost();
  const placedHeard = [];
  placedHost.add({ name: 'frueh', chatCommands: [{ name: '!eins', handle: () => placedHeard.push('eins') }] });
  placedHost.add({ name: 'spaet', chatCommands: [{ name: '!zwei', handle: () => placedHeard.push('zwei') }] });
  const p1 = await placedHost.handleChat(msg('!eins'), {}, 'spaet');   // anderer Befehl: nicht zuständig
  const p2 = await placedHost.handleChat(msg('!zwei'), {}, 'spaet');
  const p3 = await placedHost.handleChat(msg('!zwei'), {});            // schon an eigener Stelle: Aufruf ohne Namen lässt es aus
  const p4 = await placedHost.handleChat(msg('!eins'), {});
  let unknown = ''; try { await placedHost.handleChat(msg('!eins'), {}, 'gibtsnicht'); } catch (err) { unknown = err.message; }
  check('M22 Chat-Befehl mit Modulnamen an der alten Stelle: nur dieses Modul, danach ohne Namen nicht doppelt; unbekannter Name wirft', !p1 && p2 && !p3 && p4
    && JSON.stringify(placedHeard) === '["zwei","eins"]' && unknown.includes('gibtsnicht'), JSON.stringify({ p1, p2, p3, p4, placedHeard, unknown }));
};

// Asynchrone Empfänger (ADR 0027, Nachtrag, Abschnitt 6): Ohne Fänger hätte ein abgelehntes Promise den Server beendet
(async () => {
  await chatChecks();   // nacheinander, alle ersetzen console.* vorübergehend
  await guardChecks();
  await lifeChecks();
  const bus = createEvents();
  const order = [];
  let unhandled = 0;
  const onUnhandled = () => { unhandled += 1; };
  process.on('unhandledRejection', onUnhandled);
  bus.on('stream.new', 'langsam', async () => { order.push('langsam-start'); await new Promise(r => setTimeout(r, 20)); order.push('langsam-ende'); });
  bus.on('stream.new', 'abgelehnt', async () => { order.push('abgelehnt'); throw new Error('später'); });
  bus.on('stream.new', 'promise', () => Promise.reject('ohne Error-Objekt'));
  bus.on('stream.new', 'objekt', () => Promise.reject({ status: 500 }));
  bus.on('stream.new', 'spaet', () => { bus.on('stream.new', 'nachzuegler', () => order.push('nachzuegler')); });
  bus.on('stream.new', 'sync', () => { order.push('sync'); });
  const asyncErrors = []; console.error = m => asyncErrors.push(m);
  let threwAsync = false;
  try { bus.emit('stream.new'); } catch { threwAsync = true; }
  const afterEmit = order.slice();
  // auf das Ergebnis warten statt fester Pause (AGENTS.md), danach eine Runde mehr, in der Node unbehandelte Ablehnungen meldet
  const until = Date.now() + 2000;
  while (Date.now() < until && !(order.includes('langsam-ende') && asyncErrors.length >= 3)) await new Promise(r => setTimeout(r, 5));
  await new Promise(r => setImmediate(r));
  console.error = realError;
  process.off('unhandledRejection', onUnhandled);
  check('E1 emit kehrt sofort zurück, alle Empfänger gestartet, in Reihenfolge der Anmeldung', !threwAsync
    && JSON.stringify(afterEmit) === '["langsam-start","abgelehnt","sync"]' && order.includes('langsam-ende'), JSON.stringify({ afterEmit, order }));
  check('E2 Abgelehntes Promise: mit Besitzer im Log, kein unbehandelter Fehler', unhandled === 0
    && asyncErrors.some(e => e.includes('[Module] abgelehnt: Fehler bei Ereignis stream.new: später'))
    && asyncErrors.some(e => e.includes('[Module] promise: Fehler bei Ereignis stream.new: ohne Error-Objekt'))
    && asyncErrors.some(e => e.includes('[Module] objekt: Fehler bei Ereignis stream.new: {"status":500}')), JSON.stringify({ unhandled, asyncErrors }));
  check('E3 Wer sich während emit anmeldet, hört erst ab dem nächsten Ereignis', !afterEmit.includes('nachzuegler')
    && (() => { bus.emit('stream.new'); return order.includes('nachzuegler'); })());

  for (const x of results) console.log(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : `  -> ${x.info}`}`);
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
