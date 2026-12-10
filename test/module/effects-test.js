// Modul Effekte ohne Gesamtserver (Issue #157, Schritt 2; ADR 0027 Schritt 4): Abos, Follow-, Sub- und Gift-Effekte aus EventSub
// mit Entdoppelung, Sub-Ereignisse nur im Log, Endpunkte, Effekt-Modus über Webkonsole und Konsole, Felder für /status und Übersicht,
// Text der Logzeile je Effekttyp. Der Effektdienst selbst (Bündeln, Warteschlange, Home Assistant) ist eine Attrappe; ihn prüft kern-dienste-test.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createEffectsModule } = require('../../modules/effects');

(async () => {
  const h = createHarness();
  const { check } = h;
  const scheduled = [], counted = [];
  let mode = 'auto';
  const log = Array.from({ length: 7 }, (_, i) => ({ type: ['follow', 'sub', 'gift'][i % 3], userName: `nutzer${i}`, count: 1, ...(i % 3 === 2 ? { giftCount: 2 } : {}),
    ...(i === 6 ? { skippedManualTimeout: true } : {}), timestamp: new Date(Date.UTC(2026, 11, 1, 20, i)).toISOString() }));
  const effects = {
    schedule: (type, meta) => scheduled.push({ type, meta }),
    mode: () => mode,
    setMode: m => { mode = m; console.log(`Effekt-Modus geändert auf: ${m.toUpperCase()}`); },
    modes: ['auto', 'off'],
    queueLength: () => 2,
    eventLog: () => log,
  };
  const stats = { count: (name, n = 1) => counted.push(`${name}:${n}`) };
  const a = await h.mount(createEffectsModule({ ...h.ctx, effects, stats }));
  await a.welcome();

  const subs = h.calls.subscriptions;
  check('E1 Abos: drei Sub-Ereignisse, Chat-Ankündigungen (mit user_id), Follow Version 2 (mit moderator_user_id)',
    subs.map(s => `${s.type}@${s.version}`).join() === 'channel.subscribe@1,channel.subscription.gift@1,channel.subscription.message@1,channel.chat.notification@1,channel.follow@2'
    && JSON.stringify(subs[3].condition) === '{"broadcaster_user_id":"1000","user_id":"1000"}' && JSON.stringify(subs[4].condition) === '{"broadcaster_user_id":"1000","moderator_user_id":"1000"}'
    && h.logs.includes('Follow-Subscription aktiv') && h.logs.includes('channel.subscription.message-Subscription aktiv'), subs);

  // ── Follow: Effekt mit Name und ID, derselbe Nutzer binnen 60 s nur einmal ──
  const follow = (id, login) => ({ user_id: id, user_login: login, user_name: login, broadcaster_user_id: '1000', followed_at: new Date().toISOString() });
  await a.eventsub('channel.follow', follow('3001', 'anna'));
  await a.eventsub('channel.follow', follow('3001', 'anna'));
  await a.eventsub('channel.follow', follow('3002', 'bert'));
  check('E2 Follow: Effekt und Zähler; Wiederholung binnen 60 s übersprungen', JSON.stringify(scheduled) === JSON.stringify([
    { type: 'follow', meta: { userName: 'anna', userId: '3001' } }, { type: 'follow', meta: { userName: 'bert', userId: '3002' } }])
    && counted.join() === 'follows:1,follows:1' && h.logs.includes('Follow-Effekt für @anna übersprungen – innerhalb von 60s bereits ausgelöst'), [scheduled, counted]);

  // ── Chat-Ankündigungen: lösen Sub- und Gift-Effekte aus ──
  const notice = (type, login, extra = {}) => ({ broadcaster_user_id: '1000', chatter_user_id: login ? `4${[...login].reduce((s, ch) => s + ch.charCodeAt(0), 0)}` : null, chatter_user_login: login, chatter_user_name: login,
    chatter_is_anonymous: !login, notice_type: type, ...extra });
  scheduled.length = 0; counted.length = 0;
  await a.eventsub('channel.chat.notification', notice('sub', 'cora', { sub: { sub_tier: '1000', is_prime: false, is_gift: false } }));
  await a.eventsub('channel.chat.notification', notice('resub', 'cora', { resub: { sub_tier: '1000', cumulative_months: 8, is_gift: false } }));
  await a.eventsub('channel.chat.notification', notice('resub', 'dora', { resub: { is_prime: true, cumulative_months: 3, is_gift: false } }));
  await a.eventsub('channel.chat.notification', notice('sub', 'emil', { sub: { sub_tier: '1000', is_gift: true } }));
  check('E3 Sub und Resub: Effekt mit Name, Stufe bzw. Prime im Log; derselbe binnen 60 s einmal; Gift-Empfänger übersprungen',
    JSON.stringify(scheduled) === JSON.stringify([{ type: 'sub', meta: { userName: 'cora' } }, { type: 'sub', meta: { userName: 'dora' } }])
    && counted.join() === 'subs:1,subs:1' && h.logs.includes('Chat-Ankündigung (sub): @cora, Stufe 1')
    && h.logs.includes('Sub-Effekt für @cora übersprungen – innerhalb von 60s bereits ausgelöst') && h.logs.includes('Chat-Ankündigung (resub): @dora, Prime, 3 Monate insgesamt')
    && h.logs.includes('Chat-Ankündigung (sub) für @emil übersprungen – Gift-Empfänger'), [scheduled, counted]);

  scheduled.length = 0; counted.length = 0;
  await a.eventsub('channel.chat.notification', notice('community_sub_gift', 'fritz', { community_sub_gift: { id: 'cg1', total: 5, sub_tier: '1000' } }));
  await a.eventsub('channel.chat.notification', notice('sub_gift', 'fritz', { sub_gift: { community_gift_id: 'cg1', recipient_user_login: 'x' } }));
  await a.eventsub('channel.chat.notification', notice('sub_gift', null, { sub_gift: { community_gift_id: null, recipient_user_login: 'y' } }));
  check('E4 Gift-Bomb ein Effekt mit Anzahl; Einzelmeldungen der Bomb ignoriert; echtes Einzel-Gift (anonym) ein Effekt',
    JSON.stringify(scheduled) === JSON.stringify([{ type: 'gift', meta: { userName: 'fritz', giftCount: 5 } }, { type: 'gift', meta: { userName: 'anonym', giftCount: 1 } }])
    && counted.join() === 'gifts:5,gifts:1' && h.logs.includes('Chat-Ankündigung (Gift-Bomb): @fritz verschenkt 5 Sub(s)') && h.logs.includes('Chat-Ankündigung (Einzel-Gift): @anonym'), [scheduled, counted]);

  scheduled.length = 0;
  let mark = h.logs.length;
  await a.eventsub('channel.chat.notification', notice('raid', 'gast', { raid: { viewer_count: 3 } }));
  await a.eventsub('channel.chat.notification', notice('gift_paid_upgrade', 'gina'));
  await a.eventsub('channel.chat.notification', { ...notice('sub', 'hans', { sub: { sub_tier: '1000', is_gift: false } }), source_broadcaster_user_id: '4242' });
  check('E5 Raid-Ankündigung still, andere nur im Log, Shared Chat aus fremdem Kanal ignoriert', scheduled.length === 0
    && JSON.stringify(h.logsSince(mark)) === JSON.stringify(['Chat-Ankündigung (gift_paid_upgrade) von @gina – nicht ausgewertet']), h.logsSince(mark));

  // ── Sub-Ereignisse aus EventSub: nur protokolliert, kein Effekt ──
  mark = h.logs.length;
  await a.eventsub('channel.subscribe', { user_name: 'Anna', tier: '1000', is_gift: false });
  await a.eventsub('channel.subscription.gift', { user_name: null, user_login: null, tier: '2000', total: 3 });
  await a.eventsub('channel.subscription.message', { user_login: 'bert', tier: '3000', cumulative_months: 12, duration_months: 3 });
  check('E6 Sub-Ereignisse nur im Log mit Stufe, Anzahl und Monaten', scheduled.length === 0 && JSON.stringify(h.logsSince(mark)) === JSON.stringify([
    'Sub-Event (channel.subscribe): Anna – Stufe 1, nicht geschenkt', 'Sub-Event (channel.subscription.gift): anonym – verschenkt 3, Stufe 2',
    'Sub-Event (channel.subscription.message): bert – Stufe 3, 12 Monate insgesamt, für 3 Monate gekauft']), h.logsSince(mark));

  // ── Endpunkte für Widgets und Home Assistant ──
  let r = await a.get('/api/homeassistant/events');
  const m = await a.get('/api/effects/mode');
  check('E7 /api/homeassistant/events: letzter Effekt, Liste, Zählung je Typ; /api/effects/mode', r.status === 200 && r.json.lastEvent.userName === 'nutzer6'
    && r.json.recentEvents.length === 7 && JSON.stringify(r.json.counts) === '{"follow":3,"sub":2,"gift":2}' && r.json.totalLogged === 7
    && JSON.stringify(m.json) === '{"mode":"auto","queueLength":2}', [r.json.counts, m.json]);

  // ── Effekt-Modus: Webkonsole und Konsole ──
  const bad = await a.post('/api/admin/effects/mode', { mode: 'manual' });
  const ro = await a.post('/api/admin/effects/mode', { mode: 'off' }, { 'x-test-nur-lesen': '1' });
  r = await a.post('/api/admin/effects/mode', { mode: 'off' });
  check('E8 Webkonsole: ungültig 400, nur lesen 403, gültig gesetzt', bad.status === 400 && bad.json.error === 'Ungültiger Modus. Erlaubt: auto, off'
    && ro.status === 403 && r.status === 200 && JSON.stringify(r.json) === '{"ok":true,"mode":"off"}' && mode === 'off', [bad.status, ro.status, r.body]);
  mark = h.logs.length;
  a.console('effects mode auto');
  a.console('effects mode manual');
  a.console('effects show');
  a.console('effects');
  a.console('events show');
  a.console('events');
  const out = h.logsSince(mark);
  check('E9 Konsole: effects mode/show, Nutzung; events show mit den letzten 10', mode === 'auto' && out[0] === 'Effekt-Modus geändert auf: AUTO'
    && out[1] === 'Nutzung: effects mode <auto|off>' && out[2] === 'Effekt-Modus: AUTO | Queue-Länge: 2' && out[3] === 'Nutzung: effects mode <auto|off> | effects show'
    && out[4] === 'Letzte 7 Ereignisse:' && out[5].startsWith(' - [2026-12-01T20:00:00.000Z] follow: ') && out.includes('Nutzung: events show'), out);

  // ── Felder für /status und Übersicht, Text der Logzeile ──
  const st = a.host.statusFields(), ov = a.host.overviewFields().recent_effects;
  check('E10 /status: Modus und Warteschlange; Übersicht: letzte 5 Effekte, neuester zuerst, übersprungen markiert',
    JSON.stringify(st) === '{"effect_mode":"auto","effect_queue_length":2}' && ov.length === 5 && ov[0].userName === 'nutzer6' && ov[0].skipped === true
    && ov[4].userName === 'nutzer2' && ov[4].giftCount === 2 && ov[2].giftCount === null, [st, ov]);
  check('E11 Logzeile je Effekttyp: einzeln, gebündelt, Gift', a.host.describeEffect('follow', { userName: 'anna' }, 1) === '@anna'
    && a.host.describeEffect('follow', { userName: 'bert' }, 3) === '3 neue Follower, zuletzt @bert' && a.host.describeEffect('sub', { userName: 'cora' }, 2) === '2 neue Subs, zuletzt @cora'
    && a.host.describeEffect('gift', { userName: 'fritz', giftCount: 5 }, 1) === '@fritz verschenkt 5 Sub(s)' && !a.host.isSilentEffect('follow'));
  await h.done();
})();
