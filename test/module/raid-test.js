// Modul Raid ohne Gesamtserver (Issue #157, Schritt 2; ADR 0012): Abo, Begrüßung mit Spiel und Dauer, Zählen, Shoutout ab drei
// Zuschauern, Wiederholung im Zeitraum, Warteschlange mit Mindestabstand, !raidstats. Jede Instanz hat ihre eigene Warteschlange;
// raids.json im Arbeitsverzeichnis teilen sie, so wie nacheinander laufende Server.
'use strict';
const { createHarness } = require('../modul-hilfe');
const { createRaidModule } = require('../../modules/raid');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const startedAt = new Date(Date.now() - 65 * 60 * 1000).toISOString();
  h.reply('GET', /^\/channels\?broadcaster_id=777$/, { data: [{ game_name: 'UBOAT' }] });
  h.reply('GET', /^\/streams\?user_id=777$/, { data: [{ started_at: startedAt }] });
  h.reply('GET', /^\/channels\?broadcaster_id=888$/, () => new Error('Twitch nicht erreichbar'));
  const raid = (from, login, viewers) => ({ from_broadcaster_user_id: from, from_broadcaster_user_login: login, from_broadcaster_user_name: login,
    to_broadcaster_user_id: h.tokens.broadcaster_id, to_broadcaster_user_login: 'kanal', viewers });

  const a = await h.mount(createRaidModule(h.ctx));
  await a.welcome();
  check('R1 Abo channel.raid für eingehende Raids', JSON.stringify(h.calls.subscriptions) === JSON.stringify([{ sessionId: 'sitzung', type: 'channel.raid', version: '1', condition: { to_broadcaster_user_id: '1000' } }])
    && h.logs.includes('Raid-Subscription aktiv'), h.calls.subscriptions);
  check('R2 Chat-Funktionen raid und raidstats, Absender Broadcaster', a.features.raid.name === 'Raid-Begrüßung' && a.features.raidstats.name === '!raidstats' && !a.features.raid.sender);

  await a.eventsub('channel.raid', { ...raid('1000', 'kanal', 50), to_broadcaster_user_id: '5' });
  check('R3 Eigener ausgehender Raid: nicht gezählt, keine Begrüßung', h.calls.counts.length === 0 && h.calls.chat.length === 0);

  // Erster Raid: Begrüßung mit Spiel und Dauer, Shoutout nach 2 s
  await a.eventsub('channel.raid', raid('777', 'nachbar', 12));
  await waitFor(() => h.calls.chat.length === 1);
  const greet = h.calls.chat[0];
  check('R4 Gezählt und begrüßt: Name, Zuschauer, Spiel, Dauer; Funktion raid', h.calls.counts.join() === 'raids' && greet.feature === 'raid'
    && /@nachbar/.test(greet.text) && /\b12\b/.test(greet.text) && /UBOAT \(1h 5min\)/.test(greet.text) && !/Mal/.test(greet.text), greet);
  const file = h.readJson('raids.json'), period = Object.keys(file)[0];
  check('R5 raids.json: Zeitraum, Anzahl, Zuschauer', /^\d{4}(-Q[1-4])?$/.test(period) && JSON.stringify(file[period]['777']) === '{"name":"nachbar","count":1,"totalViewers":12}', file);
  check('R6 Sofort als geshoutet gemerkt (gegen den zweiten Shoutout der Whitelist)', h.state.wasShoutedOut('777') && h.calls.shoutouts.length === 0);

  // Zweiter Raid in derselben Instanz: wartet den Mindestabstand ab (90 s; hier nur der Beginn)
  await a.eventsub('channel.raid', raid('999', 'eilig', 4));
  check('R7 Warteschlange: zweiter Raid wartet, Länge in /status', h.logs.some(l => /^Warte (89|90)s vor nächster Raid-Begrüßung \(Mindestabstand 90s\)/.test(l))
    && a.host.statusFields().raid_queue_length === 1, a.host.statusFields());

  // Weitere Instanzen (wie nach einem Neustart) laufen parallel, damit die 2-s-Fristen gleichzeitig ablaufen
  const b = await h.mount(createRaidModule(h.ctx));
  await b.eventsub('channel.raid', raid('777', 'nachbar', 2));
  await waitFor(() => h.calls.chat.length === 2);
  const again = h.calls.chat[1].text;
  check('R8 Wiederholung im Zeitraum: zum 2. Mal, Rang; unter 3 Zuschauern kein Shoutout', /2\. (Mal|Raid)/.test(again) && /(Platz|Rang) 1/.test(again)
    && h.logs.includes('Kein Shoutout – nur 2 Viewer (Schwelle: 3)')
    && JSON.stringify(h.readJson('raids.json')[period]['777']) === '{"name":"nachbar","count":2,"totalViewers":14}', again);

  const failing = [];
  const c = await h.mount(createRaidModule({ ...h.ctx, sendShoutout: async (id, name) => { failing.push(id); return false; } }));
  await c.eventsub('channel.raid', raid('888', 'ohnespiel', 5));
  await waitFor(() => h.calls.chat.length === 3);
  check('R9 Twitch-Fehler bei Kanal und Stream: Begrüßung mit unbekanntem Spiel', /ein(em)? unbekannte[sn] Spiel/.test(h.calls.chat[2].text)
    && h.logs.some(l => l.startsWith('Fehler beim Abrufen von Kanal-/Stream-Infos für Raid:')), h.calls.chat[2]);

  h.setChatOk(false);
  const d = await h.mount(createRaidModule(h.ctx));
  await d.eventsub('channel.raid', raid('555', 'stumm', 40));
  await waitFor(() => h.logs.includes('Raid-Begrüßung für @stumm nicht gesendet – kein Shoutout'));
  h.setChatOk(true);

  // echte Frist: Shoutout 2 s nach der Begrüßung
  await waitFor(() => h.calls.shoutouts.length === 1 && failing.length === 1, 4000);
  check('R10 Shoutout nach der Begrüßung an den Raider', JSON.stringify(h.calls.shoutouts) === '[{"id":"777","name":"nachbar"}]', h.calls.shoutouts);
  check('R11 Gescheiterter Shoutout: Merker wieder frei; ohne Begrüßung kein Shoutout und kein Merker', failing.join() === '888' && !h.state.wasShoutedOut('888')
    && !h.state.wasShoutedOut('555') && h.state.wasShoutedOut('777'));

  // !raidstats: nur Mods und Broadcaster, nur die ganze Nachricht, 30 s Abklingzeit
  const before = h.calls.chat.length;
  await b.chat('!raidstats', { user: 'anna' });
  await b.chat('!raidstats bitte', { user: 'mona', mod: true });
  await b.chat('!RaidStats', { user: 'mona', mod: true });
  await b.chat('!raidstats', { broadcaster: true });
  const stats = h.calls.chat.slice(before);
  check('R12 !raidstats: Bestenliste für Mods, einmal je 30 s', stats.length === 1 && stats[0].feature === 'raidstats'
    && stats[0].text.startsWith(`Top Raider ${period} — Häufigkeit: 1. nachbar (2x)`) && stats[0].text.endsWith('Zuschauer: 1. stumm (40 Zuschauer), 2. nachbar (14 Zuschauer), 3. ohnespiel (5 Zuschauer)')
    && h.logs.includes('!raidstats ignoriert – Nutzer ist kein Mod/Broadcaster') && h.logs.some(l => /^!raidstats im Cooldown – noch (29|30)s/.test(l)), [stats, h.logs.filter(l => l.includes('raidstats'))]);
  await h.done();
})();
