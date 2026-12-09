// Modul Chat-Brücke ohne Gesamtserver (Issue #157, Schritt 2; Spec docs/specs/chat-bruecke.md): Ereignisstrom, Filter, aktive Chatter,
// Kategorie, Versand, !privat, Raid und Endstand einer Abstimmung. Die reine Logik prüft test/chat-bridge-test.js.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createChatBridgeModule } = require('../../modules/chat-bridge');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  let loggedIn = true;
  const mod = createChatBridgeModule({
    ...h.ctx,
    loadTokens: () => (loggedIn ? h.tokens : null),
    loadBotConfig: () => ({ bot_login: 'MeinBot' }),
    senderOf: feature => (feature === 'rimworld' ? 'bot' : 'broadcaster'),
    excludedChatters: ['streamelements'],
    serverCommands: () => ['!soldbuch'],
  });
  const t = await h.mount(mod);
  const fremd = { 'x-test-fremd': '1' };

  // ── Anmeldung am Ereignisstrom ──
  check('CB1 Basismodul mit Chat-Funktionen rimworld und coinflip', mod.role === 'basis' && t.features.rimworld.sender === 'bot' && t.features.coinflip.name === 'CoinFlip', t.features);
  const denied = await t.get('/api/chat/stream?client=mod&commands=!a', fremd), invalid = await t.get('/api/chat/stream?client=mod');
  check('CB2 Fremder Aufrufer 403, Anmeldung ohne Befehle 400', denied.status === 403 && invalid.status === 400 && /commands oder prefixes/.test(invalid.json.error), [denied.status, invalid.body]);

  const rim = t.sse('/api/chat/stream?client=rimworld&commands=!coins,!Wette&prefixes=%23');
  const coin = t.sse('/api/chat/stream?client=coinflip&commands=!flip');
  await waitFor(() => rim.of('hello').length && coin.of('hello').length);
  const hello = rim.of('hello')[0];
  check('CB3 hello mit Version, Anmeldung und Bot', rim.status() === 200 && hello && hello.version === '0.0.0-test' && hello.client === 'rimworld'
    && hello.commands.join() === '!coins,!wette' && hello.prefixes.join() === '#' && hello.botLogin === 'MeinBot', hello);
  check('CB4 Verbinden im Log, zwei Verbraucher in der Übersicht', h.logs.some(l => l === '[Chat-Brücke] rimworld verbunden (!coins, !wette, #…; verbunden: 1)')
    && t.host.overviewFields().chat_bridge.clients.map(c => c.client).join() === 'rimworld,coinflip', h.logs.filter(l => l.includes('Chat-Brücke')));

  // ── Weiterleiten: Befehl, Präfix, Filter ──
  await t.chat('hallo zusammen', { user: 'anna' });
  await t.chat('!soldbuch Müller', { user: 'anna' });                       // Befehl des Servers
  await t.chat('!coins', { user: 'streamelements' });                       // ausgeschlossener Bot
  await t.chat('!coins', { user: 'meinbot' });                              // eigener Bot (loadBotConfig)
  await t.chat('!coins', { user: 'gast', source: '9999' });                 // geteilter Chat aus einem fremden Kanal
  await t.chat('!COINS bitte', { user: 'anna', mod: true });
  await t.chat('#rot', { user: 'bert' });
  await waitFor(() => rim.of('chat').length >= 2);
  const [c1, c2] = rim.of('chat');
  check('CB5 Nur passende Nachrichten, ohne Server-Befehle, Bots und fremden Kanal', rim.of('chat').length === 2 && c1.text === '!COINS bitte' && c2.text === '#rot'
    && coin.of('chat').length === 0, rim.of('chat'));
  check('CB6 Felder der Nachricht', c1.userLogin === 'anna' && c1.badges.moderator === true && c1.private === false && typeof c1.messageId === 'string' && !Number.isNaN(Date.parse(c1.at)), c1);

  // ── Aktive Chatter und Kategorie ──
  await t.chat('Moin', { broadcaster: true });
  const active = await t.get('/api/chat/active');
  const logins = active.json.chatters.map(c => c.login);
  check('CB7 Aktive Chatter: Schreiber, zuletzt aktiv vorn; ohne Broadcaster, Bots und fremden Kanal', active.status === 200 && logins.join() === 'bert,anna'
    && active.json.windowMinutes === 60 && active.json.chatters[1].moderator === true, active.json);
  check('CB8 Aktive Chatter und Kategorie nur lokal', (await t.get('/api/chat/active', fremd)).status === 403 && (await t.get('/api/twitch/channel', fremd)).status === 403);
  const unknown = (await t.get('/api/twitch/channel')).json;
  h.state.setCategory('UBOAT'); h.setLive(true);
  const known = (await t.get('/api/twitch/channel')).json;
  check('CB9 Kategorie: zuerst unbekannt, dann mit Zeitpunkten und live', unknown.category === null && unknown.live === false && unknown.updatedAt === null
    && known.category === 'UBOAT' && known.live === true && known.categoryChangedAt === known.updatedAt && !Number.isNaN(Date.parse(known.updatedAt)), [unknown, known]);

  // ── !privat ──
  const anna = rim.of('chat')[0].userId;
  h.state.setPrivate(anna, true);
  h.events.emit('privacy.changed', { userId: anna, login: 'anna', on: true });
  await waitFor(() => rim.of('privacy').length && coin.of('privacy').length);
  const p = rim.of('privacy')[0];
  check('CB10 privacy an alle Verbraucher, fällt aus den aktiven Chattern', p.userId === anna && p.userLogin === 'anna' && p.private === true
    && !(await t.get('/api/chat/active')).json.chatters.some(c => c.login === 'anna'), p);
  await t.chat('!coins', { user: 'anna' });
  await waitFor(() => rim.of('chat').length === 3);
  check('CB11 Private Zuschauer: Nachricht mit private=true, nicht wieder aktiv', rim.of('chat')[2].private === true
    && !(await t.get('/api/chat/active')).json.chatters.some(c => c.login === 'anna'), rim.of('chat')[2]);

  // ── Raid (Teil D) ──
  await t.eventsub('channel.raid', { from_broadcaster_user_id: h.tokens.broadcaster_id, from_broadcaster_user_login: 'kanal', to_broadcaster_user_id: '5', viewers: 3 });
  await t.eventsub('channel.raid', { from_broadcaster_user_id: '777', from_broadcaster_user_login: 'nachbar', from_broadcaster_user_name: 'Nachbar', to_broadcaster_user_id: h.tokens.broadcaster_id, viewers: 12 }, 'raid-1');
  await waitFor(() => rim.of('raid').length && coin.of('raid').length);
  const r = rim.of('raid')[0];
  check('CB12 Eingehender Raid an alle, ausgehender nicht', rim.of('raid').length === 1 && r.id === 'raid-1' && r.fromId === '777' && r.fromName === 'Nachbar' && r.viewers === 12
    && h.logs.includes('[Chat-Brücke] Raid von @nachbar an 2 Verbraucher gemeldet'), r);

  // ── Endstand einer Abstimmung (Teil C) ──
  h.events.emit('poll.result', { client: 'coinflip', status: 'completed', data: { pollId: 'p1' } });
  h.events.emit('poll.result', { client: 'fehlt', status: 'terminated', data: { pollId: 'p2' } });
  await waitFor(() => coin.of('poll_result').length);
  check('CB13 poll_result nur an den Auftraggeber; ohne Verbindung verworfen', coin.of('poll_result')[0].pollId === 'p1' && rim.of('poll_result').length === 0
    && h.logs.includes('[Abstimmung] Ergebnis an coinflip gemeldet (completed)') && h.logs.includes('[Abstimmung] Ergebnis für fehlt verworfen: nicht verbunden (terminated)'));

  // ── Versand ──
  const plain = await t.post('/api/chat/send', 'x', { 'Content-Type': 'text/plain' });
  const wrong = await t.post('/api/chat/send', { feature: 'raid', message: 'hi' });
  const empty = await t.post('/api/chat/send', { feature: 'coinflip', message: '   ' });
  const foreign = await t.post('/api/chat/send', { feature: 'coinflip', message: 'hi' }, fremd);
  check('CB14 Versand: 415 ohne JSON, 400 falsche Funktion oder leer, 403 fremd', plain.status === 415 && wrong.status === 400 && /rimworld, coinflip/.test(wrong.json.error)
    && empty.status === 400 && foreign.status === 403 && h.calls.chat.length === 0, [plain.status, wrong.body, empty.status, foreign.status]);
  const sent = await t.post('/api/chat/send', { feature: 'rimworld', message: ' Kolonie gerettet ' });
  const tooFast = await t.post('/api/chat/send', { feature: 'rimworld', message: 'nochmal' });
  const other = await t.post('/api/chat/send', { feature: 'coinflip', message: 'Kopf' });
  check('CB15 Versand mit Absender je Funktion; je Funktion höchstens eine Nachricht je Sekunde', sent.json.ok && sent.json.sent && sent.json.sender === 'bot'
    && tooFast.status === 429 && tooFast.json.retryAfterMs > 0 && tooFast.json.retryAfterMs <= 1000 && other.json.sender === 'broadcaster'
    && JSON.stringify(h.calls.chat.map(c => [c.text, c.feature])) === '[["Kolonie gerettet","rimworld"],["Kopf","coinflip"]]', [sent.json, tooFast.json, other.json, h.calls.chat]);
  h.setChatOk(false); loggedIn = false;
  const noLogin = await t.post('/api/chat/send', { feature: 'coinflip', message: 'x' });
  check('CB16 Ohne Anmeldung des Broadcasters 503', noLogin.status === 503 && noLogin.json.sent === false, noLogin.body);
  loggedIn = true;

  // ── Trennen ──
  coin.close();
  await waitFor(() => h.logs.includes('[Chat-Brücke] coinflip getrennt (verbunden: 1)'));
  check('CB17 Trennen: Log und Übersicht', t.host.overviewFields().chat_bridge.clients.map(c => c.client).join() === 'rimworld', t.host.overviewFields());
  rim.close();
  await waitFor(() => h.logs.includes('[Chat-Brücke] rimworld getrennt (verbunden: 0)'));
  await h.done();
})();
