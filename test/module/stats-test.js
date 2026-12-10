// Modul Statistik ohne Gesamtserver (Issue #157, Schritt 2; ADR 0019, ADR 0023): Abos, Abgleich beim Verbinden, Streamstart mit
// 'stream.new' und Zuschauerzahl, Zählen aus Chat, Abstimmung, Wette und Shoutout, Glückspilz, ausgehender Raid schließt ab, Berichte
// und Abschluss per Knopf in der Webkonsole. Mit dem echten Statistik-Dienst (core/stats.js) im Arbeitsverzeichnis des Tests.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createStatsService } = require('../../core/stats');
const { writeTextAtomic, writeJsonAtomic } = require('../../core/store');
const { createStatsModule } = require('../../modules/stats');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const config = require('../../core/config');   // nach createHarness: Arbeitsverzeichnis des Tests
  const stats = createStatsService({ config: { ...config, STATS_ENABLED: true }, writeJson: writeJsonAtomic, writeText: writeTextAtomic,
    isPrivate: id => h.state.isPrivateUser(id), anonName: 'anonymer Schlaumeier' });
  const metric = key => (stats.snapshot().stream.metrics.find(m => m.key === key) || {}).value;
  const newStreams = [];
  h.events.on('stream.new', 'test', () => newStreams.push(Date.now()));
  const a = await h.mount(createStatsModule({ ...h.ctx, stats, reportShortSeconds: config.STREAM_REPORT_SHORT_SECONDS }));
  await a.welcome();

  const subs = h.calls.subscriptions;
  check('T1 Abos: ausgehende Raids, stream.online, stream.offline, Shoutouts; Abgleich mit Twitch', subs.map(s => s.type).join() === 'channel.raid,stream.online,stream.offline,channel.shoutout.create'
    && JSON.stringify(subs[0].condition) === '{"from_broadcaster_user_id":"1000"}' && JSON.stringify(subs[3].condition) === '{"broadcaster_user_id":"1000","moderator_user_id":"1000"}'
    && h.calls.twitch.some(c => c.url === '/streams?user_id=1000') && h.logs.includes('Subscription für ausgehende Raids aktiv')
    && h.logs.includes('channel.shoutout.create-Subscription aktiv (für die Statistik)'), subs);

  let asked = h.calls.twitch.length;
  let r = await a.get('/api/twitch/stream');
  check('T2 Zuschauerzahl vor dem Stream: unbekannt, ohne Twitch-Anfrage', JSON.stringify(r.json) === '{"live":false,"viewers":null,"updatedAt":null}' && h.calls.twitch.length === asked, r.json);

  // ── Streamstart: Erfassung beginnt, 'stream.new' einmal, erste Zuschauerzahl ──
  const startedAt = new Date(Date.now() - 10 * 60000).toISOString();
  h.reply('GET', /^\/streams\?user_id=1000$/, { data: [{ id: 's1', type: 'live', viewer_count: 42, started_at: startedAt }] });
  await a.eventsub('stream.online', { id: 's1', type: 'live', started_at: startedAt, broadcaster_user_id: '1000' });
  await waitFor(async () => (await a.get('/api/twitch/stream')).json.live);
  r = await a.get('/api/twitch/stream');
  await a.eventsub('stream.online', { id: 's1', type: 'live', started_at: startedAt, broadcaster_user_id: '1000' });
  check('T3 Streamstart: live, Zuschauer 42 mit Zeitstempel, stream.new genau einmal', r.json.live === true && r.json.viewers === 42 && r.json.updatedAt
    && stats.session.snapshot().status === 'live' && newStreams.length === 1 && h.logs.includes('[Zuschauer] Abfrage bei Twitch läuft'), [r.json, newStreams.length]);

  // ── Zählen ──
  for (const opts of [{ user: 'anna' }, { user: 'bert' }, { user: 'anna' }, { broadcaster: true }, { user: 'gast', source: '4242' }]) {
    await a.eventsub('channel.chat.message', a.chatEvent('hallo', opts));
  }
  const pollEnd = status => ({ id: 'u1', status, channel_points_voting: { is_enabled: true, amount_per_vote: 100 },
    choices: [{ id: 'c1', title: 'A', votes: 3, channel_points_votes: 2 }, { id: 'c2', title: 'B', votes: 1, channel_points_votes: 0 }] });
  await a.eventsub('channel.poll.end', pollEnd('completed'));
  await a.eventsub('channel.poll.end', pollEnd('archived'));
  const predEnd = status => ({ id: 'w1', status, winning_outcome_id: 'o1', outcomes: [
    { id: 'o1', title: 'Ja', users: 2, channel_points: 300, top_predictors: [{ user_id: '3001', user_name: 'Anna', user_login: 'anna', channel_points_used: 200, channel_points_won: 266 },
      { user_id: '3002', user_name: 'Bert', user_login: 'bert', channel_points_used: 100, channel_points_won: 133 }] },
    { id: 'o2', title: 'Nein', users: 1, channel_points: 100, top_predictors: [{ user_id: '3003', user_name: 'Cora', user_login: 'cora', channel_points_used: 100, channel_points_won: 0 }] }] });
  await a.eventsub('channel.prediction.end', predEnd('resolved'));
  await a.eventsub('channel.prediction.end', { ...predEnd('canceled'), id: 'w2' });
  await a.eventsub('channel.shoutout.create', { to_broadcaster_user_id: '777' });
  check('T4 Chat ohne Broadcaster und fremden geteilten Chat; Abstimmung, Wette (ohne CANCELED, ohne archived), Shoutout',
    metric('chat_messages') === 3 && metric('polls') === 1 && metric('poll_votes') === 4 && metric('predictions') === 1 && metric('prediction_users') === 3
    && metric('channel_points') === 600 && metric('shoutouts') === 1, stats.snapshot().stream.metrics.filter(m => m.value));

  r = await a.get('/api/stream/lucky');
  check('T5 Glückspilz: Stand live, Name, Reingewinn, Wetten, ohne IDs', r.status === 200 && r.json.stream === 'live' && r.json.startedAt
    && r.json.luckyBettors.length === 1 && r.json.luckyBettors[0].name === 'Anna' && r.json.luckyBettors[0].net === 66 && r.json.luckyBettors[0].bets === 1
    && !JSON.stringify(r.json).includes('3001') && r.json.predictions === 1, r.json);

  // ── Raids: eingehender zählt hier nicht, ausgehender schließt die Erfassung ab ──
  await a.eventsub('channel.raid', { from_broadcaster_user_id: '777', from_broadcaster_user_login: 'nachbar', to_broadcaster_user_id: '1000', to_broadcaster_user_login: 'kanal', viewers: 5 });
  check('T6 Eingehender Raid: Erfassung läuft weiter', stats.session.snapshot().status === 'live');
  await a.eventsub('channel.raid', { from_broadcaster_user_id: '1000', from_broadcaster_user_login: 'kanal', to_broadcaster_user_id: '888', to_broadcaster_user_login: 'ziel', viewers: 40 });
  let ov = a.host.overviewFields().stream;
  check('T7 Ausgehender Raid: abgeschlossen (raid), Bericht, Hinweis kurzer Stream, Zuschauer in der Übersicht', h.logs.includes('Ausgehender Raid zu @ziel')
    && ov.status === 'closed' && ov.close_reason === 'raid' && /^\d{4}-\d{2}-\d{2}_\d{4}/.test(ov.report_id) && ov.report_deleted === false
    && ov.warnings.some(w => w.startsWith('kürzer als')) && ov.viewers.peak === 42, ov);

  // ── Berichte in der Webkonsole ──
  const id = ov.report_id;
  const list = await a.get('/api/admin/reports');
  const text = await a.get(`/api/admin/reports/${id}`);
  const badId = await a.get('/api/admin/reports/kein-bericht');
  const missing = await a.get('/api/admin/reports/2000-01-01_0000');
  check('T8 Berichte: Liste mit Summen, Text mit nosniff, ungültige ID 400, unbekannte 404', list.status === 200 && list.json.reports.length === 1 && list.json.totals
    && text.status === 200 && /^text\/plain/.test(text.headers['content-type']) && text.headers['x-content-type-options'] === 'nosniff' && text.body.includes('Anna')
    && badId.status === 400 && missing.status === 404, [list.json, text.status, badId.status, missing.status]);
  const delRo = await a.post('/api/admin/reports/delete', { id }, { 'x-test-nur-lesen': '1' });
  const delBad = await a.post('/api/admin/reports/delete', { id: '../x' });
  const delMissing = await a.post('/api/admin/reports/delete', { id: '2000-01-01_0000' });
  const del = await a.post('/api/admin/reports/delete', { id });
  ov = a.host.overviewFields().stream;
  const adminStats = (await a.get('/api/admin/stats')).json;
  check('T9 Bericht löschen: nur lesen 403, ungültig 400, unbekannt 404, gelöscht; danach kein toter Link', delRo.status === 403 && delBad.status === 400 && delMissing.status === 404
    && del.status === 200 && JSON.stringify(del.json) === JSON.stringify({ ok: true, id }) && ov.report_id === null && ov.report_deleted === true
    && adminStats.stream.report_id === null && adminStats.stream.report_deleted === true && adminStats.enabled === true, [delRo.status, delBad.status, delMissing.status, del.body, ov.report_id]);

  // ── Neuer Stream, offline, Abschluss per Knopf ──
  let close = await a.post('/api/admin/stream/close');
  check('T10 Knopf ohne laufende Erfassung: 409', close.status === 409, close.body);
  await a.eventsub('stream.online', { id: 's2', type: 'live', started_at: new Date().toISOString(), broadcaster_user_id: '1000' });
  await a.eventsub('stream.offline', { broadcaster_user_id: '1000' });
  const offline = stats.session.snapshot().status;
  const closeRo = await a.post('/api/admin/stream/close', undefined, { 'x-test-nur-lesen': '1' });
  close = await a.post('/api/admin/stream/close');
  check('T11 Zweiter Stream: stream.new, offline gemeldet; Knopf nur lesen 403, sonst abgeschlossen (knopf)', newStreams.length === 2 && offline === 'offline'
    && h.logs.includes('Twitch meldet: Stream ist offline') && closeRo.status === 403 && close.status === 200 && close.json.stream.status === 'closed'
    && close.json.stream.close_reason === 'knopf', [newStreams.length, offline, close.body]);

  // ── Zuschauerzahl scheitert: letzter Stand bleibt, Warnung ──
  h.reply('GET', /^\/streams\?user_id=1000$/, () => Object.assign(new Error('Bad Gateway'), { response: { status: 502, data: { message: 'Bad Gateway' } } }));
  await a.eventsub('stream.online', { id: 's3', type: 'live', started_at: new Date().toISOString(), broadcaster_user_id: '1000' });
  await waitFor(() => h.logs.includes('[Zuschauer] Abfrage bei Twitch gescheitert, letzter Stand bleibt: Bad Gateway'));
  r = await a.get('/api/twitch/stream');
  check('T12 Abfrage scheitert: Warnung, letzter Stand bleibt', r.json.live === true && r.json.viewers === 42
    && h.logs.includes('[Zuschauer] Abfrage bei Twitch gescheitert, letzter Stand bleibt: Bad Gateway'), r.json);
  a.host.stop();
  await h.done();
})();
