// Modul !privat ohne Gesamtserver (Issue #157, Schritt 2; ADR 0022): Umschalten nur mit der ganzen Nachricht, Abklingzeit je
// Zuschauer, Shared Chat, Ereignis 'privacy.changed', Anonymisieren in Statistik und Berichten, Antwort im Chat, Liste für Widgets.
'use strict';
const fs = require('fs');
const { createHarness } = require('../modul-hilfe');
const { createPrivacyModule, PRIVACY_ANON_NAME } = require('../../modules/privacy');

(async () => {
  const h = createHarness();
  const { check } = h;
  const anonymized = { session: [], reports: [] };
  const stats = (reportsFail = false) => ({
    session: { anonymize: id => { anonymized.session.push(id); return id === '2004'; } },
    reports: { anonymize: (id, name) => { if (reportsFail) throw new Error('Berichte gesperrt'); anonymized.reports.push([id, name]); return 3; } },
  });
  const changes = [];
  h.events.on('privacy.changed', 'test', p => changes.push(p));
  const ctx = { ...h.ctx, stats: stats(), privacyFile: 'privacy.json' };

  const a = await h.mount(createPrivacyModule(ctx));
  check('V1 Chat-Funktion privacy, Absender Broadcaster', a.features.privacy && a.features.privacy.name === '!privat-Antwort' && !a.features.privacy.sender, a.features);

  const evt = a.chatEvent('!privat', { user: 'anna' });
  await a.eventsub('channel.chat.message', evt);
  await a.host.handleChat(evt, { isMod: h.ctx.isMod });
  const id = evt.chatter_user_id;
  check('V2 Einschalten: Liste, Datei, Ereignis, Anonymisieren, Antwort auf die Nachricht', h.state.isPrivateUser(id)
    && Object.keys(h.readJson('privacy.json')).join() === id
    && JSON.stringify(changes) === JSON.stringify([{ userId: id, login: 'anna', name: 'anna', on: true }])
    && anonymized.session.join() === id && JSON.stringify(anonymized.reports) === JSON.stringify([[id, PRIVACY_ANON_NAME]])
    && h.calls.chat.length === 1 && h.calls.chat[0].replyTo === evt.message_id && h.calls.chat[0].feature === 'privacy'
    && h.calls.chat[0].text.startsWith('Privatmodus an:') && h.calls.chat[0].text.includes(`„${PRIVACY_ANON_NAME}“`)
    && h.logs.includes('[Privat] @anna hat den Privatmodus eingeschaltet (anonymisiert: laufender Stream nein, Berichte 3)'), [changes, h.calls.chat, h.logs.slice(-2)]);

  await a.chat('!privat', { user: 'anna' });
  check('V3 Binnen 10 s nochmals: ignoriert, bleibt an', h.state.isPrivateUser(id) && h.calls.chat.length === 1 && changes.length === 1
    && h.logs.includes('[Privat] !privat von @anna ignoriert – kurz zuvor schon umgeschaltet'));

  await a.chat('!privat bitte', { user: 'bert' });
  await a.chat('!privat', { user: 'gast', source: '4242' });
  await a.chat('  !PRIVAT ', { user: 'cora' });
  const cora = a.chatEvent('x', { user: 'cora' }).chatter_user_id;
  check('V4 Nur die ganze Nachricht (Groß/Klein egal); Shared Chat aus anderem Kanal ignoriert', h.state.privateUserIds().sort().join() === [id, cora].sort().join()
    && changes.length === 2 && changes[1]?.login === 'cora' && h.calls.chat.length === 2, h.state.privateUserIds());

  // Ausschalten nach der Abklingzeit; eine neue Instanz hat keine Abklingzeit im Gedächtnis (wie nach einem Neustart)
  const b = await h.mount(createPrivacyModule(ctx));
  await b.chat('!privat', { user: 'anna' });
  check('V5 Ausschalten: Liste, Datei, Ereignis, kein Anonymisieren, Antwort', !h.state.isPrivateUser(id) && !(id in h.readJson('privacy.json'))
    && changes[2]?.on === false && changes[2]?.userId === id && anonymized.session.length === 2 && h.calls.chat[2].text.startsWith('Privatmodus aus:')
    && h.logs.includes('[Privat] @anna hat den Privatmodus ausgeschaltet'), [changes[2], h.calls.chat[2]]);

  let r = await a.get('/api/privacy/optouts');
  const foreign = await a.get('/api/privacy/optouts', { 'x-test-fremd': '1' });
  check('V6 Liste für Widgets: nur IDs, nur lokal', r.status === 200 && JSON.stringify(r.json) === JSON.stringify({ userIds: [cora] }) && foreign.status === 403, [r.body, foreign.status]);

  // Zweite Schreibweise $privat (Issue #242): gleiche Wirkung, gemeinsame Abklingzeit, Antwort nennt die benutzte Schreibweise
  const chatBefore = h.calls.chat.length, changesBefore = changes.length;
  await a.chat('$privat bitte', { user: 'erik' });
  await a.chat('$privat', { user: 'gast', source: '4242' });
  check('V8 $privat mit weiterem Text oder aus fremdem Kanal: ohne Wirkung', h.calls.chat.length === chatBefore && changes.length === changesBefore);
  const erik = a.chatEvent(' $PRIVAT ', { user: 'erik' });
  await a.host.handleChat(erik, { isMod: h.ctx.isMod });
  check('V9 $privat (Groß/Klein egal) schaltet ein wie !privat: Liste, Ereignis, Anonymisieren, Antwort mit $privat', h.state.isPrivateUser(erik.chatter_user_id)
    && erik.chatter_user_id in h.readJson('privacy.json')
    && JSON.stringify(changes.slice(changesBefore)) === JSON.stringify([{ userId: erik.chatter_user_id, login: 'erik', name: 'erik', on: true }])
    && anonymized.session.at(-1) === erik.chatter_user_id && anonymized.reports.at(-1)[0] === erik.chatter_user_id
    && h.calls.chat.length === chatBefore + 1 && h.calls.chat.at(-1).replyTo === erik.message_id
    && h.calls.chat.at(-1).text.endsWith('Mit $privat schaltest du ihn wieder aus.'), [changes.slice(changesBefore), h.calls.chat.at(-1)]);
  await a.chat('!privat', { user: 'erik' });
  check('V10 Gleich danach !privat: gemeinsame Abklingzeit, bleibt an', h.state.isPrivateUser(erik.chatter_user_id) && h.calls.chat.length === chatBefore + 1
    && h.logs.includes('[Privat] !privat von @erik ignoriert – kurz zuvor schon umgeschaltet'));
  const d = await h.mount(createPrivacyModule(ctx));   // ohne Abklingzeit im Gedächtnis
  await d.chat('!privat', { user: 'erik' });
  await d.chat('$privat', { user: 'erik' });
  check('V11 Mit $privat eingeschaltet, mit !privat ausgeschaltet; Abklingzeit gilt auch andersherum', !h.state.isPrivateUser(erik.chatter_user_id)
    && h.calls.chat.length === chatBefore + 2 && h.calls.chat.at(-1).text.endsWith('Mit !privat schaltest du ihn wieder ein.')
    && h.logs.includes('[Privat] $privat von @erik ignoriert – kurz zuvor schon umgeschaltet'), h.calls.chat.at(-1));

  // Fehler beim Speichern und bei den Berichten: gemeldet, Umschalten und Antwort trotzdem
  fs.unlinkSync('privacy.json');
  fs.mkdirSync('privacy.json');   // ein Ordner an der Stelle der Datei: Speichern scheitert
  const c = await h.mount(createPrivacyModule({ ...ctx, stats: stats(true) }));
  await c.chat('!privat', { user: 'dora', id: '2004' });
  check('V7 Speichern und Berichte scheitern: Fehler im Log, trotzdem an und beantwortet', h.state.isPrivateUser('2004')
    && h.logs.some(l => l.startsWith('[Privat] privacy.json konnte nicht gespeichert werden:'))
    && h.logs.includes('[Privat] Berichte konnten nicht anonymisiert werden: Berichte gesperrt')
    && h.logs.includes('[Privat] @dora hat den Privatmodus eingeschaltet (anonymisiert: laufender Stream ja, Berichte 0)')
    && h.calls.chat.length === chatBefore + 3, h.logs.slice(-4));
  await h.done();
})();
