// Modul Wette und Abstimmung ohne Gesamtserver (Issue #157, Schritt 2; Spec wetten-abstimmungen.md, chat-bruecke.md Teil C):
// Abos, Ausgangsstand, Stand aus EventSub ohne Twitch-Abfrage am Endpunkt, Zeitversatz, Ergebniszeilen einmal je Wette bzw.
// Abstimmung mit Schalter, Abstimmung im Auftrag eines lokalen Verbrauchers mit Ergebnis als Ereignis 'poll.result'.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createPredictionsModule } = require('../../modules/predictions');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const iso = ms => new Date(ms).toISOString();
  const t0 = Date.now() - 3600000;   // Ereignisse liegen in der Vergangenheit; ein späterer Start ersetzt sonst keinen früheren

  // Ausgangsstand nach einem Neustart: alte, schon aufgelöste Wette; keine Abstimmung
  h.reply('GET', /^\/predictions\?broadcaster_id=1000&first=1$/, { data: [{ id: 'alt', title: 'Alte Wette', status: 'RESOLVED', created_at: iso(t0 - 3600000),
    prediction_window: 60, ended_at: iso(t0 - 3000000), winning_outcome_id: 'h1',
    outcomes: [{ id: 'h1', title: 'Ja', users: 1, channel_points: 50, color: 'BLUE', top_predictors: [] }, { id: 'h2', title: 'Nein', users: 0, channel_points: 0, color: 'PINK', top_predictors: [] }] }] });
  const clock = { offsetMs: 1500, measuredAt: iso(t0) };
  const a = await h.mount(createPredictionsModule({ ...h.ctx, clockOffset: () => clock }));
  await a.welcome();

  const types = h.calls.subscriptions.map(s => s.type);
  check('P1 Abos: drei für Abstimmungen, vier für Wetten, Version 1, Kanal des Broadcasters',
    types.join() === 'channel.poll.begin,channel.poll.progress,channel.poll.end,channel.prediction.begin,channel.prediction.progress,channel.prediction.lock,channel.prediction.end'
    && h.calls.subscriptions.every(s => s.version === '1' && s.condition.broadcaster_user_id === '1000') && h.logs.includes('channel.prediction.end-Subscription aktiv'), types);
  check('P2 Chat-Funktionen prediction und poll, Absender Broadcaster', a.features.prediction.name === 'Wett-Ergebnis' && a.features.poll.name === 'Abstimmungs-Ergebnis'
    && !a.features.prediction.sender, a.features);

  const askedBefore = h.calls.twitch.length;
  let pred = (await a.get('/api/twitch/prediction/current')).json;
  const poll0 = (await a.get('/api/twitch/poll/current')).json;
  check('P3 Ausgangsstand: alte Wette RESOLVED ohne Ergebniszeile, keine Abstimmung (WAITING)', pred.status === 'RESOLVED' && pred.predictionId === 'alt'
    && poll0.status === 'WAITING' && h.calls.chat.length === 0 && h.logs.includes('[Abstimmung] keine Abstimmung bekannt – Status: WAITING'), [pred, poll0]);
  check('P4 Zeitversatz am Endpunkt (Issue #77), Endpunkte fragen Twitch nicht', pred.clockOffsetMs === 1500 && pred.clockOffsetAt === clock.measuredAt
    && poll0.clockOffsetMs === 1500 && h.calls.twitch.length === askedBefore, [pred.clockOffsetMs, h.calls.twitch.length - askedBefore]);

  // ── Wette aus EventSub: begin, lock, end; größter Gewinner auf der !privat-Liste ──
  const outcomes = won => [
    { id: 'o1', title: 'Ja', color: 'blue', users: 2, channel_points: 300, top_predictors: [
      { user_id: '3001', user_login: 'anna', user_name: 'Anna', channel_points_used: 200, channel_points_won: won ? 266 : null },
      { user_id: '3002', user_login: 'bert', user_name: 'Bert', channel_points_used: 100, channel_points_won: won ? 133 : null }] },
    { id: 'o2', title: 'Nein', color: 'pink', users: 1, channel_points: 100, top_predictors: [
      { user_id: '3003', user_login: 'cora', user_name: 'Cora', channel_points_used: 100, channel_points_won: won ? 0 : null }] },
  ];
  const w = { id: 'w1', title: 'Überlebt er?', started_at: iso(t0) };
  await a.eventsub('channel.prediction.begin', { ...w, outcomes: outcomes(false), locks_at: iso(t0 + 120000) });
  await a.eventsub('channel.prediction.lock', { ...w, outcomes: outcomes(false), locked_at: iso(t0 + 60000) });
  pred = (await a.get('/api/twitch/prediction/current')).json;
  check('P5 Wette aus EventSub: LOCKED, Fenster 120 s, Farben groß', pred.predictionId === 'w1' && pred.status === 'LOCKED' && pred.predictionWindow === 120
    && pred.outcomes[0].color === 'BLUE' && h.logs.includes('[Wette] „Überlebt er?“ – Status: LOCKED'), pred);
  h.state.setPrivate('3001', true);
  const end = { ...w, outcomes: outcomes(true), status: 'resolved', winning_outcome_id: 'o1', ended_at: iso(t0 + 90000) };
  await a.eventsub('channel.prediction.end', end);
  await waitFor(() => h.calls.chat.length === 1);
  check('P6 Ergebniszeile der Wette: Quote, größter Gewinner anonym (!privat), Funktion prediction',
    h.calls.chat.length === 1 && h.calls.chat[0].feature === 'prediction' && h.calls.chat[0].replyTo === null
    && h.calls.chat[0].text === 'Die Vorhersage ist beendet! »Ja« gewinnt mit einer Quote von 1,33. Als größter Gewinner räumt ein anonymer Schlaumeier 266 Kanalpunkte ab.'
    && h.logs.some(l => l.startsWith('[Wette] Ergebniszeile gesendet: Die Vorhersage ist beendet!')), h.calls.chat);
  await a.eventsub('channel.prediction.end', end);
  await a.eventsub('channel.prediction.begin', { id: 'w2', title: 'Abgesagt?', started_at: iso(t0 + 100000), outcomes: outcomes(false), locks_at: iso(t0 + 160000) });
  await a.eventsub('channel.prediction.end', { id: 'w2', title: 'Abgesagt?', started_at: iso(t0 + 100000), outcomes: outcomes(false), status: 'canceled', ended_at: iso(t0 + 110000) });
  check('P7 Kein zweites Mal je Wette, keine Zeile bei CANCELED', h.calls.chat.length === 1 && (await a.get('/api/twitch/prediction/current')).json.status === 'CANCELED', h.calls.chat);

  // ── Abstimmung aus EventSub: begin, progress, end, archived ──
  const choices = (white, green) => [{ id: 'c1', title: 'Weiß', votes: white, channel_points_votes: 0, bits_votes: 0 }, { id: 'c2', title: 'Grün', votes: green, channel_points_votes: 0, bits_votes: 0 }];
  const u = { id: 'u1', title: 'Längster Spargel?', started_at: iso(t0), channel_points_voting: { is_enabled: false, amount_per_vote: 0 }, bits_voting: { is_enabled: false, amount_per_vote: 0 } };
  await a.eventsub('channel.poll.begin', { ...u, choices: choices(0, 0), ends_at: iso(t0 + 60000) });
  await a.eventsub('channel.poll.progress', { ...u, choices: choices(3, 1), ends_at: iso(t0 + 60000) });
  await a.eventsub('channel.poll.end', { ...u, choices: choices(3, 1), status: 'completed', ended_at: iso(t0 + 60000) });
  await waitFor(() => h.calls.chat.length === 2);
  await a.eventsub('channel.poll.end', { ...u, choices: choices(3, 1), status: 'archived', ended_at: iso(t0 + 60000) });
  const pollNow = (await a.get('/api/twitch/poll/current')).json;
  check('P8 Ergebniszeile der Abstimmung einmal (archived danach ohne Zeile), Funktion poll', h.calls.chat.length === 2 && h.calls.chat[1].feature === 'poll'
    && h.calls.chat[1].text === 'Die Umfrage "Längster Spargel?" wurde beendet und hier sind eure Ergebnisse. Den längsten Spargel hat "Weiß" mit 75 Prozent der Stimmen, gefolgt von "Grün" mit 25 Prozent der Stimmen.'
    && pollNow.status === 'ARCHIVED' && pollNow.duration === 60, [h.calls.chat, pollNow.status]);

  // ── Issue #178: älterer Zwischenstand derselben Abstimmung kommt nach einem neueren ──
  // Die Attrappe von logIfChanged unterdrückt keine Wiederholungen; das tut im Betrieb core/log.js. Hier zählt der Text.
  const us = { ...u, id: 'uv', title: 'Vertauscht?', started_at: iso(t0 + 65000), ends_at: iso(t0 + 125000) };
  await a.eventsub('channel.poll.begin', { ...us, choices: choices(0, 0) });
  await a.eventsub('channel.poll.progress', { ...us, choices: choices(5, 2) });
  const markStale = h.logs.length;
  await a.eventsub('channel.poll.progress', { ...us, choices: choices(4, 2) });
  await a.eventsub('channel.poll.progress', { ...us, choices: choices(3, 2) });
  const staleNow = (await a.get('/api/twitch/poll/current')).json;
  const staleLogs = h.logsSince(markStale).filter(l => l.includes('älterer Zwischenstand verworfen'));
  check('P8b Älterer Zwischenstand: Endpunkt behält den neueren, Logzeile je verworfenem Stand', staleNow.pollId === 'uv' && staleNow.choices[0].votes === 5
    && staleLogs.length === 2 && staleLogs.every(l => l === '[Abstimmung] „Vertauscht?“: älterer Zwischenstand verworfen – Twitch lieferte die Stände in anderer Reihenfolge'), [staleNow.choices, staleLogs]);

  // ── Schalter der Ergebniszeilen: Konsole, Datei, Webkonsole, Übersicht ──
  let mark = h.logs.length;
  a.console('results poll off');
  a.console('results poll off');
  a.console('results show');
  a.console('results wette an');
  const out = h.logsSince(mark);
  check('P9 Konsole: Schalter aus, gespeichert, zweites Mal „schon aus“, Anzeige, Nutzung', JSON.stringify(h.readJson('chat_results.json')) === '{"prediction":true,"poll":false}'
    && out.includes('[Chat] Konsole: Ergebniszeile Abstimmungs-Ergebnis aus – der Server schreibt kein Ergebnis mehr in den Chat')
    && out.includes('[Chat] Ergebniszeile Abstimmungs-Ergebnis ist schon aus')
    && out.includes('[Chat]   prediction Wett-Ergebnis: an (sendet der Server), Absender Broadcaster') && out.includes('[Chat]   poll       Abstimmungs-Ergebnis: aus, Absender Broadcaster')
    && out.some(l => l.startsWith('Nutzung: results show | results <zeile> on|off')), out);
  await a.eventsub('channel.poll.begin', { ...u, id: 'u3', started_at: iso(t0 + 70000), choices: choices(0, 0), ends_at: iso(t0 + 130000) });
  await a.eventsub('channel.poll.end', { ...u, id: 'u3', started_at: iso(t0 + 70000), choices: choices(0, 2), status: 'completed', ended_at: iso(t0 + 130000) });
  check('P10 Schalter aus: keine Zeile im Chat, Text nur im Log', h.calls.chat.length === 2
    && h.logs.some(l => l.startsWith('[Abstimmung] Ergebniszeile nicht gesendet, Schalter aus (results poll on): Die Umfrage "Längster Spargel?"')), h.calls.chat.length);

  let r = await a.post('/api/admin/chat/results', { line: 'wette', enabled: true });
  const r2 = await a.post('/api/admin/chat/results', { line: 'poll', enabled: 'ja' });
  const r3 = await a.post('/api/admin/chat/results', { line: 'poll', enabled: true }, { 'x-test-nur-lesen': '1' });
  check('P11 Webkonsole: unbekannte Zeile 400, enabled kein Wahrheitswert 400, nur lesen 403', r.status === 400 && r2.status === 400 && r3.status === 403
    && h.readJson('chat_results.json').poll === false, [r.status, r2.status, r3.status]);
  r = await a.post('/api/admin/chat/results', { line: 'poll', enabled: true });
  check('P12 Webkonsole schaltet ein: changed, Liste, Datei, Übersicht', r.status === 200 && r.json.changed === true
    && JSON.stringify(r.json.chat_results) === JSON.stringify(a.host.overviewFields().chat_results) && a.host.overviewFields().chat_results.every(x => x.enabled)
    && h.readJson('chat_results.json').poll === true && h.logs.includes('[Chat] Webkonsole: Ergebniszeile Abstimmungs-Ergebnis an – der Server schreibt das Ergebnis in den Chat'), r.json);

  // ── Abstimmung im Auftrag eines Verbrauchers (Teil C) ──
  const start = { client: 'rimworld', title: 'Wohin?', choices: ['Nord', 'Süd'], durationS: 60 };
  const startedAt = iso(Date.now());
  h.reply('POST', /^\/polls$/, { data: [{ id: 'u2', title: 'Wohin?', status: 'ACTIVE', started_at: startedAt, duration: 60,
    choices: [{ id: 'n', title: 'Nord', votes: 0 }, { id: 's', title: 'Süd', votes: 0 }] }] });
  const foreign = await a.post('/api/twitch/poll/start', start, { 'x-test-fremd': '1' });
  const text = await a.post('/api/twitch/poll/start', 'kein json', { 'Content-Type': 'text/plain' });
  const invalid = await a.post('/api/twitch/poll/start', { ...start, choices: ['nur eine'] });
  check('P13 Start: fremd 403, kein JSON 415, ungültig 400; Twitch nicht gefragt', foreign.status === 403 && foreign.json.reason === 'forbidden'
    && text.status === 415 && invalid.status === 400 && invalid.json.reason === 'invalid' && /choices: 2 bis 5/.test(invalid.json.error)
    && !h.calls.twitch.some(c => c.method === 'POST'), [foreign.status, text.status, invalid.body]);

  const results = [];
  h.events.on('poll.result', 'test', p => results.push(p));
  r = await a.post('/api/twitch/poll/start', start);
  const sent = h.calls.twitch.find(c => c.method === 'POST' && c.url === '/polls');
  check('P14 Start: Helix-Body, Antwort mit pollId und endsAt, Logzeile', r.status === 200 && r.json.ok === true && r.json.pollId === 'u2' && r.json.startedAt === startedAt
    && r.json.endsAt === iso(Date.parse(startedAt) + 60000)
    && JSON.stringify(sent.body) === JSON.stringify({ broadcaster_id: '1000', title: 'Wohin?', choices: [{ title: 'Nord' }, { title: 'Süd' }], duration: 60 })
    && h.logs.includes('[Abstimmung] rimworld startet „Wohin?“ (2 Optionen, 60 s)'), [r.body, sent && sent.body]);
  const busy = await a.post('/api/twitch/poll/start', { ...start, client: 'anderer' });
  check('P15 Laufende Abstimmung: 409 mit activePollId und endsAt', busy.status === 409 && busy.json.reason === 'poll_active' && busy.json.activePollId === 'u2'
    && busy.json.endsAt === r.json.endsAt, busy.body);

  await a.eventsub('channel.poll.end', { id: 'u2', title: 'Wohin?', status: 'completed', started_at: startedAt, ended_at: iso(Date.now()),
    choices: [{ id: 'n', title: 'Nord', votes: 2, channel_points_votes: 1 }, { id: 's', title: 'Süd', votes: 2, channel_points_votes: 0 }] });
  await waitFor(() => results.length === 1 && h.calls.chat.length === 3);
  const res = results[0] || {};
  check('P16 Ende: poll.result einmal an den startenden Verbraucher, Gleichstand mit beiden Gewinnern; Ergebniszeile im Chat',
    results.length === 1 && res.client === 'rimworld' && res.status === 'COMPLETED' && res.data.pollId === 'u2' && res.data.totalVotes === 4
    && res.data.winners.map(x => x.id).join() === 'n,s' && res.data.choices[0].channelPointsVotes === 1
    && /Gleichstand! "Nord" mit 50 Prozent der Stimmen sowie "Süd" mit 50 Prozent/.test(h.calls.chat[2].text), [results, h.calls.chat[2]]);
  await a.eventsub('channel.poll.end', { id: 'u2', title: 'Wohin?', status: 'archived', started_at: startedAt, ended_at: iso(Date.now()), choices: [] });
  const fast = await a.post('/api/twitch/poll/start', start);
  check('P17 Kein zweites poll.result; neuer Start binnen 5 s: 429 mit retryAfterMs', results.length === 1 && fast.status === 429 && fast.json.reason === 'too_fast'
    && fast.json.retryAfterMs > 0 && fast.json.retryAfterMs <= 5000, [results.length, fast.body]);

  // Fehlender Scope: Twitch einmal fragen (mit dem üblichen einen Neuversuch nach 401), danach nicht mehr bis zur neuen Anmeldung
  const scope = await h.mount(createPredictionsModule(h.ctx));
  h.reply('POST', /^\/polls$/, () => Object.assign(new Error('Unauthorized'), { response: { status: 401, data: { message: 'Missing scope: channel:manage:polls' } } }));
  const postsBefore = h.calls.twitch.filter(c => c.method === 'POST').length;
  const s1 = await scope.post('/api/twitch/poll/start', start);
  const postsAfter = h.calls.twitch.filter(c => c.method === 'POST').length;
  const s2 = await scope.post('/api/twitch/poll/start', start);
  check('P18 Fehlender Scope: 403 missing_scope, Warnung; zweiter Versuch ohne Twitch', s1.status === 403 && s1.json.reason === 'missing_scope'
    && s2.status === 403 && s2.json.reason === 'missing_scope' && postsAfter > postsBefore && h.calls.twitch.filter(c => c.method === 'POST').length === postsAfter
    && h.logs.some(l => l.startsWith('[Abstimmung] Start für rimworld abgelehnt (missing_scope)')), [s1.body, s2.body, postsAfter - postsBefore]);
  h.events.emit('broadcaster.login', {});
  const s3 = await scope.post('/api/twitch/poll/start', start);
  check('P19 Neue Anmeldung hebt die Sperre auf (danach greift der Abstand von 5 s)', s3.status === 429 && s3.json.reason === 'too_fast', s3.body);

  const noLogin = await h.mount(createPredictionsModule({ ...h.ctx, twitch: { ...h.ctx.twitch, loadTokens: () => null } }));
  const n1 = await noLogin.post('/api/twitch/poll/start', start);
  const n2 = (await noLogin.get('/api/twitch/poll/current')).json;
  check('P20 Nicht angemeldet: 503 not_logged_in; ohne Messung clockOffsetMs null', n1.status === 503 && n1.json.reason === 'not_logged_in'
    && n2.status === 'WAITING' && n2.clockOffsetMs === null && n2.clockOffsetAt === null, [n1.body, n2]);

  // Abruf bei Twitch scheitert: letzter Stand bleibt, Warnung
  h.reply('GET', /^\/predictions\?/, () => Object.assign(new Error('Bad Gateway'), { response: { status: 502, data: { message: 'Bad Gateway' } } }));
  const broken = await h.mount(createPredictionsModule(h.ctx));
  await broken.welcome('sitzung-2');
  check('P21 Ausgangsstand scheitert: Warnung, Stand WAITING', (await broken.get('/api/twitch/prediction/current')).json.status === 'WAITING'
    && h.logs.includes('[Wette] Abruf bei Twitch gescheitert, letzter Stand bleibt: Bad Gateway'), h.logs.filter(l => l.startsWith('[Wette]')));
  await h.done();
})();
