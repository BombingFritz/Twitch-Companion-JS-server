// core/channel.js ohne Server (Issue #157, Schritt 3): Twitch-Kategorie und Chat-Abo des eigenen Kanals, Haken categoryNote des
// Modul-Hosts. Attrappen für Stand, Stream-Session, Twitch und EventSub; der Modul-Host ist echt.
'use strict';
const { createChannel, isModOrBroadcaster } = require('../core/channel');
const { createModuleHost } = require('../core/modules');

const results = [];
const check = (name, cond, info = '') => results.push({ name, ok: Boolean(cond), info: typeof info === 'string' ? info : JSON.stringify(info) });
const realLog = console.log;
const logs = [];
console.log = console.warn = console.error = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

(async () => {
  check('C1 Mod oder Broadcaster nach Abzeichen', isModOrBroadcaster({ badges: [{ set_id: 'moderator' }] }) && isModOrBroadcaster({ badges: [{ set_id: 'broadcaster' }] })
    && !isModOrBroadcaster({ badges: [{ set_id: 'vip' }] }) && !isModOrBroadcaster({}) && !isModOrBroadcaster(null));

  // Modul-Host mit zwei Hinweisen und einem, der wirft
  const host = createModuleHost({});
  host.add({ name: 'eins', categoryNote: () => ' – eins aktiv' });
  host.add({ name: 'still', categoryNote: () => '' });
  host.add({ name: 'kaputt', categoryNote: () => { throw new Error('geht nicht'); } });
  host.add({ name: 'zahl', categoryNote: () => 42 });   // kein Text: wird weggelassen
  host.add({ name: 'zwei', categoryNote: () => ' – zwei inaktiv' });
  let bad = null;
  try { createModuleHost({}).add({ name: 'x', categoryNote: 'text' }); } catch (err) { bad = err.message; }
  check('C2 Haken categoryNote: Hinweise in Reihenfolge der Anmeldung, Fehler lässt nur diesen weg, kein Text als Haken',
    host.categoryNote() === ' – eins aktiv – zwei inaktiv' && logs.includes('[Module] kaputt: Fehler bei categoryNote: geht nicht') && bad === 'Modul x: categoryNote ist keine Funktion', [host.categoryNote(), bad]);

  let category = null, sessionCategory = 'alt';
  const state = { setCategory: name => { const changed = name !== category; category = name; return changed; } };
  const subs = [], chats = [];
  let channelReply = { data: { data: [{ game_name: 'UBOAT' }] } };
  const twitch = { getValidAccessToken: async () => 'TOKEN', loadTokens: () => ({ broadcaster_id: '1000' }),
    twitchApi: { get: async url => { if (channelReply instanceof Error) throw channelReply; subs.push(`GET ${url}`); return channelReply; } } };
  let failSub = null;
  const channel = createChannel({
    state, session: { setCategory: name => { sessionCategory = name; } }, twitch,
    createSubscription: async (sessionId, type, version, condition) => { if (failSub === type) throw Object.assign(new Error('Forbidden'), { response: { data: { message: 'missing scope' } } }); subs.push({ sessionId, type, version, condition }); },
    categoryNote: host.categoryNote,
    handleChat: async (evt, opts) => { chats.push({ evt, isMod: opts.isMod(evt) }); return true; },
  });

  // EventSub-Attrappe: Reihenfolge der Schritte und Empfänger
  const steps = [], handlers = [];
  const eventsub = { afterWelcome: (owner, fn) => steps.push({ owner, fn }), on: (type, owner, fn) => handlers.push({ type, owner, fn }) };
  channel.mountWelcome(eventsub);
  channel.mountHandlers(eventsub);
  check('C3 Eingehängt: drei Schritte nach dem Welcome (chat, state, state), Empfänger für Chat und Kategorie',
    steps.map(s => s.owner).join() === 'chat,state,state' && handlers.map(x => `${x.type}:${x.owner}`).join() === 'channel.chat.message:chat,channel.update:state');

  for (const s of steps) await s.fn('sitzung');
  check('C4 Nach dem Welcome: Chat-Abo, Kategorie-Abo, Abruf der Kategorie', JSON.stringify(subs) === JSON.stringify([
    { sessionId: 'sitzung', type: 'channel.chat.message', version: '1', condition: { broadcaster_user_id: '1000', user_id: '1000' } },
    { sessionId: 'sitzung', type: 'channel.update', version: '2', condition: { broadcaster_user_id: '1000' } },
    'GET /channels?broadcaster_id=1000']) && logs.includes('Chat-Message-Subscription aktiv (für Mod-Befehle & Whitelist)')
    && logs.includes('Channel-Update-Subscription aktiv (Kategorie für das UBOAT-Soldbuch)'), subs);
  check('C5 Kategorie aus dem Abruf: Stand, Stream-Session, Logzeile mit den Hinweisen der Module', category === 'UBOAT' && sessionCategory === 'UBOAT'
    && logs.includes('[Kategorie] Twitch-Kategorie: UBOAT (Abruf) – eins aktiv – zwei inaktiv'), logs.filter(l => l.startsWith('[Kategorie]')));

  const update = handlers.find(x => x.type === 'channel.update').fn;
  let mark = logs.length;
  update({ category_name: 'UBOAT' });
  update({ category_name: 'RimWorld' });
  update({ category_name: '' });
  const out = logs.slice(mark).filter(l => l.startsWith('[Kategorie]'));
  check('C6 channel.update: unverändert ohne Logzeile; geändert mit Quelle; leer heißt unbekannt', JSON.stringify(out) === JSON.stringify([
    '[Kategorie] Twitch-Kategorie: RimWorld (channel.update) – eins aktiv – zwei inaktiv', '[Kategorie] Twitch-Kategorie: unbekannt (channel.update) – eins aktiv – zwei inaktiv'])
    && category === null && sessionCategory === null, out);

  channelReply = Object.assign(new Error('Bad Gateway'), { response: { data: { message: 'Bad Gateway' } } });
  failSub = 'channel.update';
  mark = logs.length;
  for (const s of steps) await s.fn('sitzung-2');
  const errs = logs.slice(mark);
  check('C7 Fehler bei Abo und Abruf: Logzeilen, Stand bleibt', errs.some(l => l.startsWith('Fehler beim Abonnieren von channel.update:') && l.includes('missing scope'))
    && errs.some(l => l.startsWith('[Kategorie] Abruf der Twitch-Kategorie gescheitert:') && l.includes('Bad Gateway')) && category === null, errs);

  const chat = handlers.find(x => x.type === 'channel.chat.message').fn;
  await chat({ message: { text: '!raidstats' }, badges: [{ set_id: 'moderator' }] });
  await chat({ message: { text: '!soldbuch' }, badges: [] });
  check('C8 Chat-Nachricht an die Chat-Befehle der Module, mit Mod-Prüfung', chats.length === 2 && chats[0].isMod === true && chats[1].isMod === false
    && chats[0].evt.message.text === '!raidstats', chats.map(c => c.isMod));

  console.log = realLog;
  for (const x of results) realLog(`${x.ok ? 'OK  ' : 'FAIL'} ${x.name}${x.ok ? '' : `  -> ${x.info}`}`);
  process.exit(results.every(x => x.ok) ? 0 : 1);
})();
