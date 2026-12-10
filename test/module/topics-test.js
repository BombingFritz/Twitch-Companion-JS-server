// Modul Intro-Topics ohne Gesamtserver (Issue #157, Schritt 2; ADR 0021, Spec intro-topics.md): Schalter, Lesen und Ereignisstrom nur
// lokal, Tasten mit Effekten, automatisches Ausblenden, Konsole mit Testmodus, Ein/Aus, Webkonsole, neuer Stream, defekte Datei.
// Die Regeln der Liste selbst prüft topics-lib-test, den Weg durch den ganzen Server topics-test.
'use strict';
const fs = require('fs');
const { createHarness } = require('../modul-hilfe');
const { createTopicsModule } = require('../../modules/topics');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  let failEffect = false;
  const ctx = { ...h.ctx, deckPath: '/api/deck',
    effects: { schedule: (type, meta) => { if (failEffect) throw new Error('Warteschlange voll'); h.calls.effects.push({ type, meta }); } } };
  const a = await h.mount(createTopicsModule(ctx));

  let r = await a.get('/api/topics');
  const foreign = await a.get('/api/topics', { 'x-test-fremd': '1' });
  check('O1 Schalter angemeldet und an; Stand mit Standardliste; fremd 403', h.state.isEnabled('topics') === true && r.status === 200
    && r.json.items.map(i => i.title).join() === 'Begrüßung,Neuigkeiten,Streamplan' && r.json.visible === false && r.json.enabled === true && foreign.status === 403, r.json);

  const sse = a.sse('/api/topics/stream');
  const sseForeign = a.sse('/api/topics/stream', { 'x-test-fremd': '1' });
  await waitFor(() => sse.of('state').length === 1 && sseForeign.status() === 403);
  check('O2 Ereignisstrom: Stand sofort, fremd 403, Zahl der Verbindungen', sse.status() === 200 && sse.of('state')[0].step === 0 && sseForeign.status() === 403
    && a.host.overview().topics.clients === 1, a.host.overview().topics);

  // ── Tasten wie das Stream-Deck: erster Druck zeigt an, weitere schalten weiter und lösen stille Effekte aus ──
  const bad = await a.post('/api/topics/weiter', {});
  const noJson = await a.post('/api/topics/next', 'x', { 'Content-Type': 'text/plain' });
  const fremd = await a.post('/api/topics/next', {}, { 'x-test-fremd': '1' });
  check('O3 Tasten: unbekannt 404, kein JSON 415, fremd 403', bad.status === 404 && noJson.status === 415 && fremd.status === 403 && h.calls.effects.length === 0,
    [bad.status, noJson.status, fremd.status]);
  r = await a.post('/api/topics/next', {});
  const shown = r.json.state;
  r = await a.post('/api/topics/NEXT', {});
  await waitFor(() => sse.of('state').length === 3);
  check('O4 Erster Druck zeigt an, zweiter aktiviert Thema 1 mit Effekt topic_active; Ereignisstrom folgt', shown.visible === true && shown.step === 0
    && r.json.ok === true && r.json.state.step === 1 && r.json.state.items[0].status === 'aktiv'
    && JSON.stringify(h.calls.effects) === JSON.stringify([{ type: 'topic_active', meta: { index: 0, title: 'Begrüßung', total: 3 } }]) && sse.of('state')[2].step === 1, [r.json, h.calls.effects]);
  check('O5 Topic-Effekte still, sichtbar nur im Testmodus', a.host.isSilentEffect('topic_active') && a.host.isSilentEffect('topics_complete') && !a.host.silentEffectsVisible()
    && a.host.describeEffect('topic_done', { index: 1, total: 3, title: 'Neuigkeiten' }) === 'Thema 2/3 „Neuigkeiten“');

  // ── Konsole und Testmodus ──
  let mark = h.logs.length;
  a.console('topics debug on');
  const visibleInDebug = a.host.silentEffectsVisible();
  a.console('topics next');
  a.console('topics show');
  a.console('topics debug off');
  a.console('topics quatsch');
  let out = h.logsSince(mark);
  check('O6 Konsole: Testmodus zeigt Effekte und Stand im Log, next, show mit Liste, Nutzung', visibleInDebug === true && a.host.silentEffectsVisible() === false
    && out[0].startsWith('[Topics] Testmodus an') && out.some(l => /^\[Topics\] Stand 2\/6, sichtbar, Revision \d+$/.test(l))
    && out.includes('[Topics] next: Thema 1/3 „Begrüßung“ (erledigt), sichtbar') && out.includes('[Topics] Modul: aktiviert, Testmodus: an, verbundene Widgets/Plugins: 1')
    && out.includes('  1. [x] Begrüßung') && out.includes('  2. [ ] Neuigkeiten') && out.includes('[Topics] Testmodus aus')
    && out[out.length - 1].startsWith('Nutzung: topics show'), out);

  // ── Ganze Liste: topics_complete, danach blendet die Liste nach 5 s selbst aus ──
  for (let i = 0; i < 4; i++) await a.post('/api/topics/next', {});
  r = await a.get('/api/topics');
  check('O7 Alle erledigt: Effekte der Reihe nach, topics_complete', r.json.complete === true && r.json.visible === true
    && h.calls.effects.map(e => e.type).join() === 'topic_active,topic_done,topic_active,topic_done,topic_active,topic_done,topics_complete', h.calls.effects.map(e => e.type));
  // echte Frist: automatisches Ausblenden nach TOPICS_AUTO_HIDE_MS (5 s)
  await waitFor(() => sse.of('state').some(s => s.complete && !s.visible), 7000);
  check('O8 Automatisch ausgeblendet (auto) und an den Ereignisstrom gemeldet', sse.of('state').some(s => s.complete && !s.visible && s.hide_reason === 'auto'),
    sse.of('state').slice(-2));

  // ── Aus und wieder an ──
  a.console('topics deactivate');
  const toldOff = await waitFor(() => sse.of('state').some(s => s.enabled === false));
  mark = h.logs.length;
  const off = await a.post('/api/topics/next', {});
  const offAdmin = await a.post('/api/admin/topics/action', { action: 'next' });
  a.console('topics next');
  check('O9 Aus: Ereignisstrom erfährt es, Tasten 503, Webkonsole 409, Konsole verweist auf activate', toldOff && h.state.isEnabled('topics') === false && off.status === 503
    && offAdmin.status === 409 && h.logsSince(mark).includes('Intro-Topics ist deaktiviert ("topics activate" schaltet ein)'), [off.status, offAdmin.status]);
  a.console('topics activate');
  const toldOn = await waitFor(() => sse.of('state').slice(-1)[0].enabled === true);
  check('O10 Wieder an, Ereignisstrom erfährt es', toldOn && h.state.isEnabled('topics') === true && (await a.get('/api/topics')).json.enabled === true);

  // ── Webkonsole ──
  r = await a.get('/api/admin/topics');
  check('O11 Webkonsole lesen: Liste, Anzeige, Stand, Testmodus, Verbindungen', r.status === 200 && r.json.items.length === 3 && r.json.display.title === 'Tagesthemen'
    && r.json.state.complete === true && r.json.debug === false && r.json.clients === 1, r.json);
  const empty = await a.post('/api/admin/topics', {});
  const badItems = await a.post('/api/admin/topics', { items: [] });
  const ro = await a.post('/api/admin/topics', { items: ['A'] }, { 'x-test-nur-lesen': '1' });
  const badDisplay = await a.post('/api/admin/topics', { display: { theme: 'bunt' } });
  check('O12 Speichern: leer 400, ungültige Liste 400, nur lesen 403, ungültiges Design 400; Datei unberührt', empty.status === 400 && badItems.status === 400
    && ro.status === 403 && badDisplay.status === 400 && !fs.existsSync('topics.json'), [empty.status, badItems.status, ro.status, badDisplay.status]);
  r = await a.post('/api/admin/topics', { items: ['Hallo', 'Plan'], display: { title: 'Heute', theme: 'clean' } });
  const saved = h.readJson('topics.json');
  check('O13 Speichern: Liste und Anzeige, Fortschritt von vorn, Datei, Log', r.status === 200 && r.json.state.total === 2 && r.json.state.step === 0
    && saved.items.map(i => i.title).join() === 'Hallo,Plan' && saved.display.theme === 'clean' && saved.display.title === 'Heute'
    && h.logs.includes('[Webkonsole] Intro-Topics: neue Liste mit 2 Themen gespeichert') && h.logs.includes('[Webkonsole] Intro-Topics: Anzeige-Einstellungen gespeichert'), [r.json, saved]);
  const actBad = await a.post('/api/admin/topics/action', { action: 'weiter' });
  await a.post('/api/admin/topics/action', { action: 'next' });
  r = await a.post('/api/admin/topics/action', { action: 'next' });
  check('O14 Bedienen aus der Webkonsole: unbekannt 400, next', actBad.status === 400 && r.status === 200 && r.json.state.step === 1, r.json);

  // ── Effekt scheitert, neuer Stream, Verbindung getrennt ──
  failEffect = true;
  await a.post('/api/topics/next', {});
  failEffect = false;
  check('O15 Effekt lässt sich nicht einreihen: Fehler im Log, Taste wirkt trotzdem', h.logs.includes('[Topics] Effekt konnte nicht eingereiht werden: Warteschlange voll')
    && (await a.get('/api/topics')).json.step === 2);
  h.events.emit('stream.new');
  r = await a.get('/api/topics');
  check('O16 Neuer Stream: von vorn und ausgeblendet', r.json.step === 0 && r.json.visible === false && h.logs.includes('[Topics] Neuer Stream – Intro-Topics zurückgesetzt'), r.json);
  sse.close();
  await waitFor(() => a.host.overview().topics.clients === 0);
  check('O17 Verbindung getrennt: Zahl sinkt; Übersicht', JSON.stringify(a.host.overview().topics) === JSON.stringify({ visible: false, step: 0, total: 2, complete: false, current: null, clients: 0 }),
    a.host.overview().topics);

  // Defekte Datei beim Start: Standardliste (eine zweite Instanz, nicht angemeldet, weil der Schalter schon belegt ist)
  fs.writeFileSync('topics.json', '{ kaputt');
  mark = h.logs.length;
  const fresh = createTopicsModule(ctx);
  check('O18 Defekte topics.json: Warnung, Standardliste', h.logsSince(mark).includes('[Topics] topics.json ist defekt – Standardliste wird verwendet')
    && fresh.overview().total === 3, h.logsSince(mark));
  await h.done();
})();
