// Kerndienste Effekte und Statistik (core/effects.js, core/stats.js; ADR 0027, Abschnitt 5, zweiter Nachtrag Z7).
// Ohne Server: Attrappe für den HTTP-Client, eigenes Arbeitsverzeichnis, kurze Zeiten über eine Kopie von config.
// Prüft den Vertrag aus ADR 0027, Abschnitt 5. Das Verhalten im Server hält der Golden Master fest.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
// Erst ins eigene Arbeitsverzeichnis, dann laden: core/config.js liest beim Laden die .env des aktuellen Ordners
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kern-dienste-'));
process.chdir(dir);
fs.writeFileSync(path.join(dir, '.env'), 'CLIENT_ID=x\n');
const config = require(path.join(__dirname, '..', 'core', 'config'));
const { writeJsonAtomic, writeTextAtomic } = require(path.join(__dirname, '..', 'core', 'store'));
const { createEffects } = require(path.join(__dirname, '..', 'core', 'effects'));
const { createStatsService } = require(path.join(__dirname, '..', 'core', 'stats'));
if (config.HA_WEBHOOK_URL) throw new Error('Test darf keine echte .env lesen');
const results = []; const check = (name, cond, info = '') => results.push({ name, ok: !!cond, info });
const logs = []; const real = { log: console.log, error: console.error, warn: console.warn };
console.log = console.error = console.warn = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
const waitFor = async (cond, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end && !cond()) await new Promise(r => setTimeout(r, 5)); return cond(); };

const BURST = 30, GAP = 120;
const fast = { ...config, EFFECT_BURST_WINDOW_MS: BURST, EFFECT_MIN_GAP_MS: GAP, EVENTLOG_MAX_ENTRIES: 3 };

function makeEffects(extra = {}) {
  const sent = []; const counted = []; const changed = [];
  const http = { post: async (url, body) => { if (extra.failHttp) throw Object.assign(new Error('weg'), { response: { data: 'kaputt' } }); sent.push({ url, body, at: Date.now() }); return {}; } };
  const effects = createEffects({
    config: fast, http, webhookUrl: 'webhook', writeJson: writeJsonAtomic,
    stats: { count: k => counted.push(k) }, logIfChanged: (key, msg) => changed.push(`${key}:${msg}`),
    silentTypes: new Set(['leise']), silentVisible: () => !!extra.visible, describe: (type, meta, count) => `${type}/${count}`,
    ...extra.ctx,
  });
  return { effects, sent, counted, changed };
}

(async () => {
  // ── Effekte ──
  {
    const { effects, sent, counted } = makeEffects();
    let threw = false; const t0 = Date.now(); let returned;
    try { returned = [effects.schedule('follow', { userName: 'a' }), effects.schedule('follow', { userName: 'b' }), effects.schedule('follow', { userName: 'c' })]; } catch { threw = true; }
    const quick = Date.now() - t0 < BURST;
    effects.schedule('sub', { userName: 'd' });
    await waitFor(() => sent.length === 2);
    check('K1 schedule kehrt sofort zurück und wirft nicht; gleiche Effekte kurz hintereinander werden gebündelt', !threw && quick && returned.every(r => r === undefined)
      && sent.length === 2 && sent[0].body.type === 'follow' && sent[0].body.count === 3 && sent[0].body.meta.userName === 'c', JSON.stringify(sent));
    const b = sent[0].body;
    check('K2 Payload {type, count, meta, timestamp} unverändert, an die Webhook-Adresse', sent[0].url === 'webhook' && JSON.stringify(Object.keys(b)) === '["type","count","meta","timestamp"]'
      && !Number.isNaN(Date.parse(b.timestamp)), JSON.stringify(b));
    check('K3 Mindestabstand zwischen zwei Effekten', sent[1].at - sent[0].at >= GAP - 5, sent[1].at - sent[0].at);
    const log = effects.eventLog();
    check('K4 Ausgelöste Effekte: in events.json, gezählt, Logzeilen wie bisher', log.length === 2 && log[0].type === 'follow' && log[0].count === 3 && counted.join() === 'effects,effects'
      && logs.includes('Effekt eingereiht: follow (3x) - Queue-Länge jetzt: 1') && logs.includes('Effekt ausgelöst: follow (3x gebündelt) – follow/3'), JSON.stringify({ log, counted, logs }));
    for (const n of ['x', 'y', 'z']) effects.schedule(n, {});
    await waitFor(() => sent.length === 5, 3000);
    check('K5 events.json behält nur die letzten Einträge', JSON.stringify(effects.eventLog().map(e => e.type)) === '["x","y","z"]', JSON.stringify(effects.eventLog()));
  }
  {
    const { effects, sent, counted } = makeEffects({ ctx: { webhookUrl: undefined } });
    const before = logs.length;
    effects.schedule('follow', { userName: 'a' });
    await waitFor(() => logs.slice(before).some(l => l.startsWith('Effekt ausgelöst: follow')));
    check('K6 Ohne Webhook geht nichts hinaus, ohne Fehler; Effekt zählt und steht im Log', sent.length === 0 && counted.join() === 'effects'
      && !logs.slice(before).some(l => /Fehler/.test(l)), JSON.stringify(logs.slice(before)));
  }
  {
    fs.rmSync(config.EVENTLOG_FILE, { force: true });
    const { effects, sent, counted } = makeEffects();
    const before = logs.length;
    effects.schedule('leise', { n: 1 });
    await waitFor(() => sent.length === 1);
    const visible = makeEffects({ visible: true });
    visible.effects.schedule('leise', { n: 2 });
    await waitFor(() => visible.sent.length === 1);
    check('K7 Stille Effekte: gesendet, aber ohne Log, Zählung und events.json; im Testmodus im Log', sent.length === 1 && counted.length === 0 && effects.eventLog().length === 0
      && !logs.slice(before).some(l => l.includes('leise') && l.includes('{"n":1}')) && logs.slice(before).filter(l => l.startsWith('Effekt')).length === 2
      && logs.slice(before).some(l => l === 'Effekt ausgelöst: leise – leise/1'), JSON.stringify(logs.slice(before)));
  }
  {
    const { effects, sent, changed } = makeEffects({ failHttp: true });
    const before = logs.length;
    effects.schedule('follow', { userName: 'a' });
    effects.schedule('leise', {});
    await waitFor(() => changed.length === 1 && logs.slice(before).some(l => l.startsWith('Fehler beim Senden')), 3000);
    check('K8 Fehler des Webhooks: im Log (still nur einmal über logIfChanged), Warteschlange läuft weiter', sent.length === 0
      && logs.slice(before).includes('Fehler beim Senden an Home Assistant Webhook: kaputt') && changed[0].startsWith('topics-ha-error:'), JSON.stringify({ l: logs.slice(before), changed }));
  }
  {
    const { effects, sent } = makeEffects();
    effects.schedule('eins', {}); effects.schedule('zwei', {}); effects.schedule('drei', {});
    await waitFor(() => sent.length === 1);
    effects.setMode('off');
    await waitFor(() => logs.some(l => l.startsWith('[Effekt-Modus: OFF] Wartezeit vorbei')));
    const saved = JSON.parse(fs.readFileSync(config.EFFECT_MODE_FILE, 'utf8'));
    const again = makeEffects();
    check('K9 Modus off: wartende Effekte verworfen, Modus gespeichert und beim nächsten Start geladen', sent.length === 1 && effects.mode() === 'off' && effects.queueLength() === 0
      && saved.mode === 'off' && again.effects.mode() === 'off' && logs.includes('Effekt-Modus geändert auf: OFF'), JSON.stringify({ sent: sent.length, saved }));
    again.effects.schedule('vier', {});
    await waitFor(() => logs.some(l => l.startsWith('[Effekt-Modus: OFF] 1 wartende')));
    check('K10 Im Modus off geht nichts hinaus, ohne Fehler', again.sent.length === 0, again.sent.length);
    fs.writeFileSync(config.EFFECT_MODE_FILE, '{"mode":"manual"}');
    const legacy = makeEffects().effects.mode();
    fs.writeFileSync(config.EFFECT_MODE_FILE, 'kaputt');
    const broken = makeEffects().effects.mode();
    check('K11 Früheres "manual" und defekte Datei: auto', legacy === 'auto' && broken === 'auto' && JSON.stringify(effects.modes) === '["auto","off"]', JSON.stringify({ legacy, broken }));
  }
  {
    // Event-Log gebündelt (Issue #179): eigene Datei, damit Timer der Instanzen oben nicht hineinschreiben
    const SAVE = 400, file = 'events-gebuendelt.json';
    const writes = []; const t0 = Date.now();
    const writeJson = (f, data) => { if (f === file) writes.push({ at: Date.now() - t0, n: data.length }); writeJsonAtomic(f, data); };
    const cfg = { EVENTLOG_FILE: file, EVENTLOG_SAVE_INTERVAL_MS: SAVE, EVENTLOG_MAX_ENTRIES: 200 };
    const { effects, sent } = makeEffects({ ctx: { config: { ...fast, ...cfg }, writeJson } });
    for (const n of ['a', 'b', 'c']) effects.schedule(n, {});
    await waitFor(() => sent.length === 3);
    const beforeSave = writes.length;
    const inMemory = effects.eventLog().map(e => e.type).join();
    await waitFor(() => writes.length === 1, 2000);
    check('K15 Event-Log: mehrere Effekte kurz nacheinander, ein Schreibvorgang frühestens nach dem Intervall; die Liste steht sofort im Speicher',
      beforeSave === 0 && inMemory === 'a,b,c' && writes.length === 1 && writes[0].n === 3 && writes[0].at >= SAVE
      && JSON.parse(fs.readFileSync(file, 'utf8')).length === 3, JSON.stringify({ beforeSave, inMemory, writes }));
    effects.schedule('d', {});
    await waitFor(() => sent.length === 4);
    const pending = writes.length;
    effects.stop();
    const afterStop = writes.length;
    effects.schedule('e', {});
    await waitFor(() => sent.length === 5);
    const reloaded = makeEffects({ ctx: { config: { ...fast, ...cfg } } }).effects.eventLog().map(e => e.type).join();
    check('K16 stop() schreibt Wartendes sofort, danach jeder Eintrag sofort; der nächste Start liest die Datei',
      pending === 1 && afterStop === 2 && writes.length === 3 && reloaded === 'a,b,c,d,e', JSON.stringify({ pending, afterStop, writes, reloaded }));
  }

  {
    // Schreibfehler bei events.json, z. B. Datei gesperrt (Issue #237): Der Timer darf den Server nicht beenden, nichts geht verloren
    const SAVE = 60, file = 'events-gesperrt.json';
    const uncaught = []; const onUncaught = err => uncaught.push(err.message);
    process.on('uncaughtException', onUncaught);
    let locked = true, attempts = 0;
    const writeJson = (f, data) => { if (f === file) { attempts += 1; if (locked) throw new Error('EBUSY: gesperrt'); } writeJsonAtomic(f, data); };
    const cfg = { EVENTLOG_FILE: file, EVENTLOG_SAVE_INTERVAL_MS: SAVE, EVENTLOG_MAX_ENTRIES: 200 };
    const { effects, sent, changed } = makeEffects({ ctx: { config: { ...fast, ...cfg }, writeJson } });
    const reports = () => changed.filter(l => l.startsWith('event-log-write:'));
    effects.schedule('a', {});
    await waitFor(() => attempts >= 3);
    const whileLocked = { attempts, uncaught: uncaught.length, exists: fs.existsSync(file), inMemory: effects.eventLog().length, texts: new Set(reports()).size };
    locked = false;
    effects.schedule('b', {});
    await waitFor(() => sent.length === 2 && fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).length === 2);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')).map(e => e.type).join();
    check('K17 Schreibfehler bei events.json: kein Absturz, gemeldet mit gleichem Text, neuer Versuch schreibt alles nach',
      whileLocked.attempts >= 3 && whileLocked.uncaught === 0 && !whileLocked.exists && whileLocked.inMemory === 1 && whileLocked.texts === 1
      && reports()[0].includes('EBUSY') && saved === 'a,b' && reports().at(-1).includes('wieder gespeichert'), JSON.stringify({ whileLocked, saved, changed, uncaught }));

    locked = true;
    effects.schedule('c', {});
    await waitFor(() => sent.length === 3);
    let stopThrew = false;
    try { effects.stop(); } catch { stopThrew = true; }
    const afterStop = attempts;
    await new Promise(r => setTimeout(r, SAVE * 3));   // es geschieht nichts: nach stop() kein neuer Versuch über den Timer
    check('K18 stop() scheitert nicht am Schreibfehler und hinterlässt keinen Timer', !stopThrew && attempts === afterStop && uncaught.length === 0,
      JSON.stringify({ stopThrew, afterStop, attempts, uncaught }));
    process.off('uncaughtException', onUncaught);
  }

  // ── Statistik ──
  {
    const on = createStatsService({ config: { ...config, STREAM_TICK_MS: 60 * 60 * 1000 }, writeJson: writeJsonAtomic, writeText: writeTextAtomic, isPrivate: () => false, anonName: 'anonym' });
    on.count('follows'); on.count('unbekannt');
    const snap = on.snapshot();
    const follows = snap.instance.metrics.find(m => m.key === 'follows');
    check('K12 Statistik an: zählt, unbekannte Kennzahl nur mit Warnung, Stream-Ablauf und Berichte als Teil des Dienstes', on.enabled === true && follows.value === 1
      && logs.some(l => l.includes('Unbekannte Kennzahl „unbekannt“')) && typeof on.session.onOnline === 'function' && typeof on.reports.list === 'function'
      && snap.stream && snap.stream.status === 'none', JSON.stringify(snap.instance));
    const off = createStatsService({ config: { ...config, STATS_ENABLED: false, STREAM_TICK_MS: 60 * 60 * 1000 }, writeJson: writeJsonAtomic, writeText: writeTextAtomic, isPrivate: () => false, anonName: 'anonym' });
    let threw = false;
    try { off.count('follows'); off.count('unbekannt'); off.count('follows', -1); } catch { threw = true; }
    check('K13 Statistik aus: count wirkt und tut nichts, wirft nie', !threw && off.enabled === false && off.snapshot().instance.metrics.find(m => m.key === 'follows').value === 0);
    on.session.onOnline({ id: 's1', startedAt: new Date().toISOString() });
    on.session.flush();
    const file = JSON.parse(fs.readFileSync(config.STREAM_STATS_FILE, 'utf8'));
    check('K14 Stream-Ablauf schreibt stream_stats.json über den Dienst', file.status === 'live' && file.stream_ids.includes('s1'), JSON.stringify({ status: file.status, ids: file.stream_ids }));
  }

  Object.assign(console, real);
  for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.ok ? '' : `  -> ${r.info}`}`);
  process.chdir(os.tmpdir()); fs.rmSync(dir, { recursive: true, force: true });
  process.exit(results.every(r => r.ok) ? 0 : 1);
})();
