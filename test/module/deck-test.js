// Modul Stream-Deck-Übersicht ohne Gesamtserver (Issue #157, Schritt 3; ADR 0020, Spec stream-deck.md): GET /api/deck nur lokal,
// Serverversion, Schalter der Intro-Topics (auch ohne das Modul topics), Clip noch aus mit Stand des Streams.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createDeckModule, DECK_PATH } = require('../../modules/deck');

(async () => {
  const h = createHarness();
  const { check } = h;
  const a = await h.mount(createDeckModule(h.ctx));

  let r = await a.get(DECK_PATH);
  check('D1 Ohne Modul topics: Übersicht mit Version, Topics aus, Clip aus, Stream offline', r.status === 200 && DECK_PATH === '/api/deck'
    && JSON.stringify(r.json) === JSON.stringify({ server: 'twitch-companion-js-server', version: '0.0.0-test', actions: { topics: { enabled: false }, clip: { enabled: false, stream_live: false } } }), r.body);

  h.state.addModule('topics', 'Intro-Topics');   // wie die Anmeldung von modules/topics (Haken switchable)
  h.setLive(true);
  r = await a.get(DECK_PATH);
  check('D2 Topics angemeldet und an, Stream live', r.json.actions.topics.enabled === true && r.json.actions.clip.stream_live === true && r.json.actions.clip.enabled === false, r.json);

  h.state.switchModule('topics', false);
  r = await a.get(DECK_PATH);
  check('D3 Topics ausgeschaltet', r.json.actions.topics.enabled === false, r.json);

  const foreign = await a.get(DECK_PATH, { 'x-test-fremd': '1' });
  check('D4 Fremder Aufrufer: 403 mit Hinweis', foreign.status === 403 && foreign.json.ok === false && foreign.json.error === 'Nur für lokale Aufrufe über localhost oder 127.0.0.1', foreign.body);
  check('D5 Zusatzmodul ohne Schalter, nur dieser Endpunkt', a.host.roles().deck === 'zusatz' && !h.state.hasModule('deck'));
  await h.done();
})();
