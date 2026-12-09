// Modul Whitelist ohne Gesamtserver (Issue #157, Schritt 2; ADR 0015): Pflege über Konsole und Webkonsole, Shoutout bei der ersten
// Chat-Nachricht je Stream mit Aktivitätsprüfung (aktiv, live, inaktiv, unklar), Prüfprotokoll, Merker gemeinsam mit der Raid-Begrüßung.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createWhitelistModule } = require('../../modules/whitelist');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const daysAgo = n => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
  h.reply('GET', /^\/users\?login=neu$/, { data: [{ id: '4242', login: 'neu' }] });
  h.reply('GET', /^\/users\?login=keiner$/, { data: [] });
  h.reply('GET', /^\/users\?login=kaputt$/, () => new Error('Twitch nicht erreichbar'));
  h.reply('GET', /^\/users\?id=4343$/, { data: [{ id: '4343', login: 'perid' }] });
  h.reply('GET', /^\/videos\?user_id=301&/, { data: [{ type: 'highlight', created_at: daysAgo(3) }, { type: 'archive', created_at: daysAgo(5) }] });
  h.reply('GET', /^\/channels\?broadcaster_id=301$/, { data: [{ game_name: 'Factorio' }] });
  h.reply('GET', /^\/streams\?user_id=302$/, { data: [{ started_at: daysAgo(0), game_name: 'Schach' }] });
  h.reply('GET', /^\/videos\?user_id=303&/, { data: [{ type: 'archive', created_at: daysAgo(50) }] });
  h.reply('GET', /^\/streams\?user_id=305$/, () => new Error('Zeitüberschreitung'));

  const t = await h.mount(createWhitelistModule(h.ctx));
  const list = () => h.readJson('whitelist.json');

  // ── Konsole ──
  t.console('whitelist list');
  check('W1 Leere Liste', h.logs.includes('Whitelist ist aktuell leer.'));
  t.console('whitelist add 301 aktiv');
  t.console('whitelist add @neu');
  t.console('whitelist add 4343');
  t.console('whitelist add @keiner');
  t.console('whitelist add @kaputt');
  await waitFor(() => list()['4343'] && h.logs.includes('Kein Twitch-Nutzer mit dem Namen @keiner gefunden') && h.logs.some(l => l.startsWith('Fehler beim Auflösen des Nutzernamens:')));
  check('W2 Hinzufügen per ID und Name, per @Name und per ID allein', JSON.stringify(list()) === '{"301":"aktiv","4242":"neu","4343":"perid"}'
    && h.logs.includes('@neu (ID: 4242) zur Whitelist hinzugefügt'), list());
  t.console('whitelist remove 4242');
  t.console('whitelist remove 4242');
  t.console('whitelist add');
  t.console('whitelist foo');
  check('W3 Entfernen, unbekannte ID, Nutzungshinweise', !list()['4242'] && h.logs.includes('@neu (ID: 4242) aus der Whitelist entfernt') && h.logs.includes('ID 4242 war nicht in der Whitelist')
    && h.logs.includes('Nutzung: whitelist add <id> <name> ODER whitelist add @<name>') && h.logs.includes('Unbekannter Whitelist-Befehl. Tippe "help" für eine Übersicht.'));
  const mark = h.logs.length;
  t.console('whitelist list');
  check('W4 Liste an der Konsole', h.logsSince(mark).join('|') === 'Aktuelle Whitelist:| - @aktiv (ID: 301)| - @perid (ID: 4343)', h.logsSince(mark));

  // ── Erste Chat-Nachricht je Stream ──
  for (const [id, name] of [['302', 'livestreamer'], ['303', 'schlaefer'], ['304', 'ohnevideo'], ['305', 'fehler'], ['306', 'schongeraidet']]) t.console(`whitelist add ${id} ${name}`);
  h.state.markShoutedOut('306');   // Raid-Begrüßung hat schon geshoutet
  check('W5 Anzahl in /status', t.host.statusFields().whitelist_count === 7, t.host.statusFields());
  const twitchBefore = h.calls.twitch.length;
  await t.chat('Hallo', { user: 'fremder', id: '900' });
  await t.chat('Hallo', { user: 'schongeraidet', id: '306' });
  check('W6 Nicht gelistet oder schon geshoutet: keine Prüfung', h.calls.twitch.length === twitchBefore && h.calls.chat.length === 0);

  await t.chat('Moin!', { user: 'aktiv', id: '301' });
  await t.chat('Na?', { user: 'ohnevideo', id: '304' });
  await t.chat('Hey', { user: 'aktiv', id: '301' });
  check('W7 Aktiv: Hinweis mit Spiel; unklar: ohne Spiel, trotzdem (Testphase); je Stream einmal', JSON.stringify(h.calls.chat.map(c => [c.text, c.feature])) === JSON.stringify([
    ['Welch netter Besuch! Wir begrüßen @aktiv! Dort gab es zuletzt Factorio. Lasst gern mal nen Follow da!', 'whitelist'],
    ['Welch netter Besuch! Wir begrüßen @ohnevideo! Lasst gern mal nen Follow da!', 'whitelist']]), h.calls.chat);
  await t.chat('Bin auch live', { user: 'livestreamer', id: '302' });
  await t.chat('Lange her', { user: 'schlaefer', id: '303' });
  await t.chat('Hm', { user: 'fehler', id: '305' });
  check('W8 Live oder inaktiv: kein Hinweis; API-Fehler zählt als unklar', h.calls.chat.length === 3 && /@fehler/.test(h.calls.chat[2].text)
    && h.logs.some(l => l.startsWith('Kein Shoutout für gelisteten Streamer @livestreamer – ist gerade selbst live (Schach)'))
    && h.logs.some(l => l.startsWith('Kein Shoutout für gelisteten Streamer @schlaefer – in den letzten 40 Tagen nicht aktiv')), h.calls.chat);
  const checks = h.readJson('whitelist_checks.json');
  check('W9 Prüfprotokoll nur mit Auffälligkeiten', JSON.stringify(checks.map(c => [c.userId, c.result, c.shoutout])) === '[["304","unklar",true],["302","live",false],["303","inaktiv",false],["305","unklar",true]]'
    && checks[1].game === 'Schach' && checks[3].error === 'Zeitüberschreitung' && !Number.isNaN(Date.parse(checks[0].timestamp)), checks);
  // echte Frist: Shoutout 2 s nach dem Hinweis
  await waitFor(() => h.calls.shoutouts.length === 3, 4000);
  check('W10 Shoutout nach dem Hinweis', h.calls.shoutouts.map(s => s.id).sort().join() === '301,304,305', h.calls.shoutouts);
  const shown = h.logs.length;
  t.console('whitelist checks');
  check('W11 Prüfprotokoll an der Konsole', h.logsSince(shown)[0] === 'Letzte 4 Auffälligkeiten bei Whitelist-Shoutouts:' && /@livestreamer \(ID: 302\): war selbst live/.test(h.logsSince(shown).join('|'))
    && /@fehler \(ID: 305\): Aktivität nicht feststellbar \(Shoutout trotzdem \(Testphase\), Fehler: Zeitüberschreitung\)/.test(h.logsSince(shown).join('|')), h.logsSince(shown));

  await t.eventsub('stream.online', { broadcaster_user_id: h.tokens.broadcaster_id, type: 'live' });
  check('W12 Neuer Stream: Merker für alle geleert (auch die der Raid-Begrüßung)', !h.state.wasShoutedOut('301') && !h.state.wasShoutedOut('306')
    && h.logs.includes('Stream gestartet – Whitelist-Shoutout-Tracking für diese Session zurückgesetzt'));

  // ── Webkonsole ──
  const get = (await t.get('/api/admin/whitelist')).json;
  check('W13 Liste in der Webkonsole, nach Namen sortiert', get.count === 7 && get.entries.map(e => e.name).join() === 'aktiv,fehler,livestreamer,ohnevideo,perid,schlaefer,schongeraidet', get);
  const add = p => t.post('/api/admin/whitelist/add', p);
  const [ok, dup, none, bad, down] = [await add({ user: '@Neu' }), await add({ user: 'neu' }), await add({ user: 'keiner' }), await add({ user: 'kein name!' }), await add({ user: 'kaputt' })];
  check('W14 Hinzufügen: ok, schon da 409, unbekannt 404, ungültig 400, Twitch-Fehler 502', ok.json.ok && ok.json.entry.id === '4242' && dup.status === 409
    && none.status === 404 && bad.status === 400 && down.status === 502, [ok.body, dup.status, none.status, bad.status, down.status]);
  const byId = await add({ user: '4343' });
  check('W15 Reine Ziffern sind eine ID', byId.status === 409 && /@perid/.test(byId.json.error), byId.body);
  const rm = p => t.post('/api/admin/whitelist/remove', p);
  const [gone, missing, invalid] = [await rm({ id: '4242' }), await rm({ id: '4242' }), await rm({ id: 'abc' })];
  const readOnly = await t.post('/api/admin/whitelist/remove', { id: '301' }, { 'x-test-nur-lesen': '1' });
  check('W16 Entfernen: ok, nicht vorhanden 404, ungültig 400, ohne Schreibrecht 403', gone.json.ok && missing.status === 404 && invalid.status === 400
    && readOnly.status === 403 && list()['301'] === 'aktiv' && !list()['4242'], [gone.body, missing.status, invalid.status, readOnly.status]);
  await h.done();
})();
