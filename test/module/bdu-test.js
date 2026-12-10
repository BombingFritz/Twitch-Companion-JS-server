// Modul BdU-Chat ohne Gesamtserver (Issue #157, Schritt 2; ADR 0014, ADR 0017, Spec bdu-chat.md): Erkennung von !BdU, Widget-Verbindung,
// Weitergabe und Antwort, globales Limit mit Warnung, gescheiterte Anfrage zählt nicht (Issue #99), Funkstille (Minuten- und
// Tageskontingent), Ein/Aus, Konsole, /status-Felder. Die Fristen (3 min, 2 min, 120 s) laufen nicht ab: Jeder Ablauf, der eine frische
// Zählung braucht, bekommt eine eigene Instanz. Weitere Instanzen melden den Schalter 'bdu' nicht noch einmal an (er gehört der ersten).
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createBduModule } = require('../../modules/bdu');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const sent = [], counted = [];
  const ctx = { ...h.ctx,
    sendChat: async (text, replyTo, feature, opts) => { sent.push({ text, replyTo, feature, prefix: opts && opts.broadcasterPrefix }); return true; },
    stats: { count: name => counted.push(name) } };
  const instance = () => { const m = createBduModule(ctx); delete m.switchable; return h.mount(m); };

  const a = await h.mount(createBduModule(ctx));
  check('B1 Schalter BdU-Chat an; Chat-Funktion bdu mit Vorgabe Bot; Startzeile', h.state.isEnabled('bdu') === true && a.features.bdu.name === 'BdU-Chat' && a.features.bdu.sender === 'bot'
    && JSON.stringify(a.host.startLines()) === '["BdU-Chat: aktiviert"]', [a.features, a.host.startLines()]);

  await a.chat('!BdU Lage?', { user: 'anna' });
  check('B2 Ohne Widget: still ignoriert', sent.length === 0 && h.logs.includes('[BdU] !BdU von @anna ignoriert – kein Enigma-Widget verbunden'));

  const foreign = a.sse('/api/bdu/stream', { 'x-test-fremd': '1' });
  const widget = a.sse('/api/bdu/stream', { Origin: 'null' });
  await waitFor(() => widget.of('hello').length === 1 && foreign.status() === 403);
  check('B3 Widget verbindet: hello, Log mit Herkunft, /status-Feld; fremd 403', JSON.stringify(widget.of('hello')[0]) === '{"server":"twitch-companion-js-server","bduChat":true}'
    && foreign.status() === 403 && h.logs.includes('[BdU] Enigma-Widget verbunden (Herkunft: null, verbunden: 1)')
    && JSON.stringify(a.host.statusFields()) === '{"bdu_widget_connected":true,"bdu_silence_until":null}', a.host.statusFields());

  await a.chat('!BdU', { user: 'anna' });
  await a.chat('!BdU    ', { user: 'anna' });
  await a.chat('!BdU aus dem Nachbarkanal', { user: 'gast', source: '4242' });
  check('B4 Ohne Text und aus fremdem Kanal: nichts weitergereicht', widget.of('request').length === 0);

  // ── Annehmen, weiterreichen, Antwort posten ──
  const long = `Lage ${'x'.repeat(300)}`;
  const req1 = a.chatEvent(`!bdu ${long}`, { user: 'anna' });
  await a.eventsub('channel.chat.message', req1);
  await a.host.handleChat(req1, { isMod: h.ctx.isMod });
  await waitFor(() => widget.of('request').length === 1);
  const r1 = widget.of('request')[0];
  check('B5 Angenommen: Anfrage mit ID an das Widget, Text auf 200 Zeichen gekürzt, Tageszähler', /^bdu-\d+-1$/.test(r1.id) && r1.text === long.slice(0, 200)
    && h.logs.some(l => l.startsWith(`[BdU] !BdU von @anna angenommen (${r1.id}, heute 1/60): Lage xxx`)), r1);
  const wrong = await a.post('/api/bdu/answer', { id: r1.id, status: 'ok', text: 'x' }, { 'x-test-fremd': '1' });
  let r = await a.post('/api/bdu/answer', { id: r1.id, status: 'ok', text: '  Alles ruhig im Planquadrat.  ' });
  const again = await a.post('/api/bdu/answer', { id: r1.id, status: 'ok', text: 'nochmal' });
  check('B6 Antwort: gepostet als Antwort auf die Nachricht, Präfix nur für den Broadcaster, gezählt; zweite Antwort 404; fremd 403',
    wrong.status === 403 && r.status === 200 && r.json.ok === true && again.status === 404
    && JSON.stringify(sent) === JSON.stringify([{ text: 'Alles ruhig im Planquadrat.', replyTo: req1.message_id, feature: 'bdu', prefix: 'FT vom BdU: ' }])
    && counted.join() === 'enigma_answers' && h.logs.some(l => /^\[BdU\] Antwort an @anna gepostet \(\d+ s nach Annahme\)$/.test(l)), [wrong.status, r.status, again.status, sent]);

  // ── Globales Limit: Warnung einmal, danach still ──
  const req2 = a.chatEvent('!BdU Und jetzt?', { user: 'bert' });
  await a.eventsub('channel.chat.message', req2);
  await a.host.handleChat(req2, { isMod: h.ctx.isMod });
  await a.chat('!BdU Hallo?', { user: 'cora', mod: true });
  check('B7 Globales Limit (auch für Mods): Warnung einmal als Antwort, danach ohne Warnung', widget.of('request').length === 1 && sent.length === 2
    && sent[1].text === 'Funkverkehr einschränken, Feind peilt ein!' && sent[1].replyTo === req2.message_id && sent[1].prefix === ''
    && h.logs.some(l => /^\[BdU\] !BdU von @bert abgelehnt – globales Limit \(noch \d+ s\), Warnung gepostet$/.test(l))
    && h.logs.some(l => /^\[BdU\] !BdU von @cora abgelehnt – globales Limit \(noch \d+ s\), keine Warnung \(letzte vor \d+ s\)$/.test(l)), sent);

  // ── Fehler des Widgets (Issue #99): Störungsmeldung, Anfrage zählt nicht ──
  const b = await instance();
  const wb = b.sse('/api/bdu/stream');
  await waitFor(() => wb.of('hello').length === 1);
  const req3 = b.chatEvent('!BdU Kurs?', { user: 'dora' });
  await b.eventsub('channel.chat.message', req3);
  await b.host.handleChat(req3, { isMod: h.ctx.isMod });
  await waitFor(() => wb.of('request').length === 1);
  const before = sent.length;
  r = await b.post('/api/bdu/answer', { id: wb.of('request')[0].id, status: 'error', error: 'KI antwortet nicht' });
  check('B8 Fehler des Widgets: Störungsmeldung als Antwort, nicht angerechnet', r.status === 200 && sent.length === before + 1
    && sent[before].text === 'Funkspruch nicht durchgekommen, Störung im Äther. Später erneut funken!' && sent[before].replyTo === req3.message_id
    && h.logs.includes('[BdU] Widget meldet Fehler zur Anfrage von @dora: KI antwortet nicht') && h.logs.includes('[BdU] Anfrage von @dora nicht angerechnet; Störungsmeldung gepostet'), sent.slice(before));
  await b.chat('!BdU Kurs, zweiter Versuch?', { user: 'dora' });
  await waitFor(() => wb.of('request').length === 2);
  r = await b.post('/api/bdu/answer', { id: (wb.of('request')[1] || {}).id, status: 'error' });
  check('B9 Gleich danach wieder angenommen (globales Limit zurückgenommen, heute wieder 1); zweite Störung ohne Meldung (2 min)', wb.of('request').length === 2
    && h.logs.filter(l => l.startsWith('[BdU] !BdU von @dora angenommen (')).length === 2 && h.logs.filter(l => l.startsWith('[BdU] !BdU von @dora angenommen (')).every(l => l.includes('heute 1/60')) && sent.length === before + 1
    && h.logs.some(l => /^\[BdU\] Anfrage von @dora nicht angerechnet; keine Störungsmeldung \(letzte vor \d+ s\)$/.test(l)), wb.of('request'));

  // ── Funkstille: Minutenlimit ──
  const c = await instance();
  const wc = c.sse('/api/bdu/stream');
  await waitFor(() => wc.of('hello').length === 1);
  await c.chat('!BdU Meldung?', { user: 'emil' });
  await waitFor(() => wc.of('request').length === 1);
  r = await c.post('/api/bdu/answer', { id: wc.of('request')[0].id, status: 'quota', error: 'Rate limit per minute' });
  await waitFor(() => sent.some(s => s.text.startsWith('BdU befiehlt Funkstille bis ')));
  const silence = c.host.statusFields().bdu_silence_until;
  await c.chat('!BdU Noch da?', { user: 'emil' });
  check('B10 Minutenlimit: Funkstille 30 min, Ansage mit Uhrzeit, /status mit Zeitpunkt, Anfragen still ignoriert', r.json.ok === true && typeof r.json.silenceUntil === 'number'
    && Math.abs(r.json.silenceUntil - Date.now() - 30 * 60000) < 5000 && silence === new Date(r.json.silenceUntil).toISOString()
    && /^BdU befiehlt Funkstille bis \d\d:\d\d Uhr – Meldungen werden nicht beantwortet\.$/.test(sent[sent.length - 1].text)
    && h.logs.includes('[BdU] !BdU von @emil ignoriert – Funkstille') && wc.of('request').length === 1, [r.json, silence]);
  let mark = h.logs.length;
  c.console('bdu show');
  c.console('bdu silence off');
  c.console('bdu');
  const out = h.logsSince(mark);
  check('B11 Konsole: show mit Funkstille, silence off, Nutzung', out[0] === '[BdU] Modul: aktiviert' && /Widget verbunden: ja \(1\) \| Funkstille: bis \d\d:\d\d \| offene Anfragen: 0 \| heute angenommen: 1\/60/.test(out[1])
    && out[2] === '[BdU] Funkstille aufgehoben' && out[3] === 'Nutzung: bdu show | bdu silence off | bdu activate | bdu deactivate' && c.host.statusFields().bdu_silence_until === null, out);

  // ── Funkstille: Tageskontingent bis zum Streamstart ──
  const d = await instance();
  const wd = d.sse('/api/bdu/stream');
  await waitFor(() => wd.of('hello').length === 1);
  await d.chat('!BdU Tagesmeldung?', { user: 'fritz' });
  await waitFor(() => wd.of('request').length === 1);
  await d.post('/api/bdu/answer', { id: wd.of('request')[0].id, status: 'quota', error: 'requests per day exceeded' });
  await waitFor(() => sent.some(s => s.text === 'BdU befiehlt Funkstille bis auf Weiteres – Meldungen werden nicht beantwortet.'));
  const daily = d.host.statusFields().bdu_silence_until;
  await d.eventsub('stream.online', { id: 's1', type: 'live' });
  check('B12 Tageskontingent: Funkstille bis Streamstart, Streamstart hebt sie auf', daily === 'bis Streamstart' && d.host.statusFields().bdu_silence_until === null
    && h.logs.includes('[BdU] Stream gestartet – Funkstille (Tageskontingent) aufgehoben'), daily);

  // ── Ausschalten: offene Anfragen verfallen, !BdU wird ignoriert ──
  const e = await instance();   // eigene Instanz: in d läuft nach der Funkstille noch das globale Limit
  const we = e.sse('/api/bdu/stream');
  await waitFor(() => we.of('hello').length === 1);
  await e.chat('!BdU Nach dem Start?', { user: 'gina' });
  await waitFor(() => we.of('request').length === 1);
  a.console('bdu deactivate');
  r = await e.post('/api/bdu/answer', { id: we.of('request')[0].id, status: 'ok', text: 'zu spät' });
  await a.chat('!BdU Hallo?', { user: 'hans' });
  check('B13 Aus: offene Anfrage verworfen (Antwort 404), !BdU ignoriert', h.state.isEnabled('bdu') === false && r.status === 404
    && h.logs.includes('[BdU] Offene Anfragen verworfen') && h.logs.includes('[BdU] !BdU von @hans ignoriert – BdU-Chat deaktiviert') && !sent.some(s => s.text === 'zu spät'), r.status);
  a.console('bdu activate');

  widget.close();
  await waitFor(() => a.host.statusFields().bdu_widget_connected === false);
  check('B14 Widget getrennt: Log, /status-Feld', h.state.isEnabled('bdu') === true && a.host.statusFields().bdu_widget_connected === false
    && h.logs.includes('[BdU] Enigma-Widget getrennt (verbunden: 0)'));
  for (const w of [wb, wc, wd, we]) w.close();
  await h.done();
})();
