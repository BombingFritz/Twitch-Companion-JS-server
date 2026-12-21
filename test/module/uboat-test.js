// Modul UBOAT-Soldbuch ohne Gesamtserver (Issue #157, Schritt 2; ADR 0016, Spec uboat-personalakte.md): Einlesen per Konsole mit
// Ereignis 'uboat.crew', Endpunkt, !soldbuch nur in der Kategorie UBOAT, Abklingzeit, Zuordnung mit !privat-Prüfung, Ein/Aus,
// Konsole, /status-Felder; ohne Saves-Ordner und ohne Spielstand. Spielstände erzeugt test/uboat-fixture.js im Arbeitsverzeichnis;
// Parser und Akte selbst prüfen uboat-akte-test und uboat-einlesen-test. Die Dateibeobachtung (start/stop) läuft hier nicht.
'use strict';
const fs = require('fs'), path = require('path');
const fx = require('../uboat-fixture');
const { createHarness } = require('../modul-hilfe');
const { createUboatModule } = require('../../modules/uboat');

(async () => {
  const h = createHarness();
  const { check } = h;
  const root = path.join(h.work, 'UBOAT');
  const savesDir = path.join(root, 'Saves');
  fs.mkdirSync(savesDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'Data Sheets'));
  fs.writeFileSync(path.join(root, 'Data Sheets', 'UBOAT - Locales.dat'), fx.buildLocales(fx.DEFAULT_LOCALES));
  fs.writeFileSync(path.join(savesDir, 'Versenkung.save'), fx.buildSave({ crew: fx.AKTE_CREW, career: fx.DEFAULT_CAREER }));
  const privateLogins = { geheim: true, unklar: null };
  const crewEvents = [];
  h.events.on('uboat.crew', 'test', p => crewEvents.push(p));
  const ctx = { ...h.ctx, savesDir, isPrivateLogin: async login => (login in privateLogins ? privateLogins[login] : false) };
  const instance = extra => { const m = createUboatModule({ ...ctx, ...extra }); delete m.switchable; return h.mount(m); };

  const mod = createUboatModule(ctx);
  const a = await h.mount(mod);
  check('U1 Schalter, Chat-Funktion mit Vorgabe Bot, Startzeile; vor dem Einlesen kein Spielstand', h.state.isEnabled('uboat') === true && a.features.uboat.sender === 'bot'
    && JSON.stringify(mod.startLines()) === JSON.stringify([`UBOAT-Soldbuch: an (Spielstände: ${savesDir})`]) && JSON.stringify(a.host.statusFields()) === '{"uboat_enabled":true,"uboat_active":false,"uboat_save":null,"uboat_saved_at":null}',
    [mod.startLines(), a.host.statusFields()]);

  await a.console('uboat reload');
  const st = a.host.statusFields();
  const ev = crewEvents[crewEvents.length - 1] || {};
  check('U2 uboat reload: eingelesen, Ereignis uboat.crew mit Crew und Zuordnungen, /status-Felder', h.logs.some(l => l.startsWith('[UBOAT] Spielstand „Versenkung.save“ eingelesen'))
    && ev.hasData === true && ev.crew && ev.crew.crew.some(m => m.name === 'Albatros') && JSON.stringify(ev.map) === '{}'
    && st.uboat_save === 'Versenkung.save' && /^\d{4}-\d\d-\d\dT/.test(st.uboat_saved_at), [crewEvents.length, st]);

  let r = await a.get('/api/uboat/crew');
  check('U3 Endpunkt: Crew, Quelle, Zeitstempel; inaktiv ohne Kategorie', r.json.enabled === true && r.json.active === false && r.json.category === null && r.json.source === 'Versenkung.save'
    && r.json.savedAt && r.json.loadedAt && r.json.gameVersion === '2026.1 Patch 21' && r.json.crew.some(m => m.name === 'Kormoran'), r.json);

  await a.chat('!soldbuch', { user: 'kormoran' });
  check('U4 Ohne Kategorie UBOAT: ignoriert', h.calls.chat.length === 0 && h.logs.includes('[UBOAT] !soldbuch von @kormoran ignoriert – Kategorie „unbekannt“'));
  h.state.setCategory('RimWorld');
  await a.chat('!soldbuch', { user: 'kormoran' });
  check('U5 Andere Kategorie: ignoriert, Hinweis in der Kategoriezeile', h.calls.chat.length === 0 && h.logs.includes('[UBOAT] !soldbuch von @kormoran ignoriert – Kategorie „RimWorld“')
    && mod.categoryNote() === ' – UBOAT-Soldbuch inaktiv');
  h.state.setCategory('uboat');

  const ask = a.chatEvent('!Soldbuch', { user: 'kormoran' });
  await a.eventsub('channel.chat.message', ask);
  await a.host.handleChat(ask, { isMod: h.ctx.isMod });
  await a.chat('!soldbuch', { user: 'kormoran' });
  check('U6 Kategorie UBOAT (Groß/Klein egal): Soldbuch als Antwort, Funktion uboat; zweites Mal binnen 60 s ignoriert', h.calls.chat.length === 1
    && h.calls.chat[0]?.replyTo === ask.message_id && h.calls.chat[0]?.feature === 'uboat' && h.calls.chat[0]?.text.includes('Kormoran')
    && h.logs.includes('[UBOAT] Soldbuch für @kormoran: Kormoran') && h.logs.includes('[UBOAT] !soldbuch von @kormoran ignoriert – Cooldown (60 s)')
    && mod.categoryNote() === ' – UBOAT-Soldbuch aktiv', h.calls.chat);

  await a.chat('!soldbuch', { user: 'niemand' });
  await a.chat('!soldbuch', { user: 'gast', source: '4242' });
  await a.chat('!soldbuchx', { user: 'anna' });
  check('U7 Unbekannter Name: keine Antwort, Hinweis auf uboat map; fremder Kanal und !soldbuchx ignoriert', h.calls.chat.length === 1
    && h.logs.includes('[UBOAT] Kein Soldbuch für @niemand (niemand) – keine Antwort im Chat; ggf. "uboat map niemand <Name im Spiel>"')
    && !h.logs.some(l => l.includes('@gast') || l.includes('@anna')), h.logs.filter(l => l.startsWith('[UBOAT]')).slice(-3));

  // ── Zuordnung: gespeichert, Ereignis, !privat nicht verknüpfbar ──
  let mark = h.logs.length;
  const before = crewEvents.length;
  await a.console('uboat map @Anna Albatros');
  await a.console('uboat map geheim Kormoran');
  await a.console('uboat map unklar Kormoran');
  await a.console('uboat map bert Unbekannter Name');
  let out = h.logsSince(mark);
  const map = h.readJson('uboat_crew_map.json');
  check('U8 uboat map: gespeichert (Login klein, ohne @), Ereignis; !privat abgelehnt; ungeprüft und unbekannter Name mit Hinweis',
    JSON.stringify(map) === '{"anna":"Albatros","unklar":"Kormoran","bert":"Unbekannter Name"}' && crewEvents.length === before + 3 && crewEvents[crewEvents.length - 1].map.anna === 'Albatros'
    && out.includes('[UBOAT] @anna → Albatros gespeichert') && out.includes('[UBOAT] @geheim hat !privat eingeschaltet – keine Zuordnung gespeichert')
    && out.some(l => l.startsWith('[UBOAT] @unklar → Kormoran gespeichert (Hinweis: !privat ließ sich gerade nicht prüfen'))
    && out.includes('[UBOAT] @bert → Unbekannter Name gespeichert (Hinweis: im gelesenen Spielstand gibt es kein Crewmitglied mit diesem Namen)'), [map, out]);
  await a.chat('!soldbuch', { user: 'anna' });
  check('U9 Zugeordneter Zuschauer bekommt das Soldbuch der Figur', h.calls.chat.length === 2 && h.logs.includes('[UBOAT] Soldbuch für @anna: Albatros'), h.calls.chat[1]);

  mark = h.logs.length;
  await a.console('uboat unmap bert');
  await a.console('uboat unmap bert');
  out = h.logsSince(mark);
  check('U10 uboat unmap: entfernt mit Ereignis, zweites Mal „keine Zuordnung“', !('bert' in h.readJson('uboat_crew_map.json')) && crewEvents.length === before + 4
    && out.includes('[UBOAT] Zuordnung für @bert entfernt') && out.includes('[UBOAT] Für @bert gibt es keine Zuordnung'), out);

  mark = h.logs.length;
  await a.console('uboat show');
  await a.console('uboat');
  out = h.logsSince(mark);
  check('U11 uboat show: Schalter, Ordner, Spielstand, Kategorie, Crew mit Zuordnung; Nutzung', out[0] === 'UBOAT-Soldbuch: aktiviert' && out[1] === `UBOAT-Spielstände: ${savesDir}`
    && out.some(l => l.startsWith('Spielstand: Versenkung.save (Stand ')) && out.includes('Kategorie: uboat – Befehl aktiv')
    && out.some(l => /^ - .*Albatros {2}← @anna$/.test(l)) && out[out.length - 1].startsWith('Nutzung: uboat show | uboat reload'), out);

  await a.console('uboat deactivate');
  await a.chat('!soldbuch', { user: 'cora' });
  check('U12 Aus: !soldbuch ignoriert, Spielstand bleibt gelesen', h.logs.includes('[UBOAT] !soldbuch von @cora ignoriert – UBOAT-Soldbuch deaktiviert')
    && mod.categoryNote() === ' – UBOAT-Soldbuch deaktiviert' && a.host.statusFields().uboat_save === 'Versenkung.save' && mod.startLines()[0].endsWith('– deaktiviert ("uboat activate" schaltet ein)'));
  await a.console('uboat activate');

  // ── Verlauf und Nachlesen (Stream-Kartei 1c): Kommandos ohne Vorschau ──
  mark = h.logs.length;
  await a.console('uboat nachlesen übernehmen');
  await a.console('uboat nachlesen verwerfen');
  await a.console('uboat verlauf Albatros');
  out = h.logsSince(mark);
  check('U13 Nachlesen ohne Vorschau, Verlauf einer Person aus dem gespeicherten Verlauf', out[0] === '[UBOAT] Keine Vorschau – erst "uboat nachlesen"' && out[1] === '[UBOAT] Keine Vorschau'
    && out.some(l => l.startsWith('[UBOAT] Verlauf „Albatros“ (gespeicherter Verlauf, Kampagne ')) && out.some(l => l.startsWith('    Lebenslauf (steht im Spielstand): ')), out);

  // ── Mod-Liste (Issue #215): gesichert je Kampagne, Rückfall bei unlesbarer Liste, auch nach einem Neustart ──
  {
    const dir = path.join(root, 'SavesMods');
    fs.mkdirSync(dir);
    const put = (name, opts, minutesAgo) => {
      const f = path.join(dir, name), t = new Date(Date.now() - minutesAgo * 60000);
      fs.writeFileSync(f, fx.buildSave({ crew: fx.AKTE_CREW, career: fx.DEFAULT_CAREER, ...opts })); fs.utimesSync(f, t, t);
      return fs.statSync(f).mtimeMs;
    };
    const lastCrew = () => crewEvents[crewEvents.length - 1].crew;
    const kept = () => h.readJson('uboat_crew_history.json').campaigns['U-68|1941-08-01'].mods;
    const good = put('Gut.save', { mods: fx.LOCAL_MODS }, 30);
    const b = await instance({ savesDir: dir });
    await b.console('uboat reload');
    let s = lastCrew();
    check('U17 Lesbare Liste: aktuell und im Verlauf gesichert', s.mods.length === fx.LOCAL_MODS.length && s.modsSavedAt === good && s.savedAt === good && s.modsProblem === null
      && JSON.stringify(kept().list) === JSON.stringify(fx.LOCAL_MODS), [s.mods, s.modsSavedAt]);

    const fileBefore = fs.readFileSync('uboat_crew_history.json', 'utf8');
    put('Gleich.save', { mods: fx.LOCAL_MODS }, 20);
    await b.console('uboat reload');
    check('U18 Gleiche Liste im nächsten Spielstand: Verlauf nicht neu geschrieben', fs.readFileSync('uboat_crew_history.json', 'utf8') === fileBefore);

    // Neustart: Die gesicherte Liste kommt aus der Datei
    put('Ohne.save', {}, 10);
    const c = await instance({ savesDir: dir });
    mark = h.logs.length;
    await c.console('uboat reload');
    await c.console('uboat show');
    s = lastCrew(); out = h.logsSince(mark);
    check('U19 Nach Neustart, Liste nicht lesbar: letzte derselben Kampagne mit ihrer Zeit, Grund im Log und in uboat show', s.source === 'Ohne.save' && s.mods.length === fx.LOCAL_MODS.length && s.modsSavedAt === good
      && s.modsSavedAt < s.savedAt && out.some(l => /^\[UBOAT\] Keine Mod-Liste aus dem Spielstand: keine Liste hinter dem Kopf gefunden – es gilt die Liste vom /.test(l))
      && out.some(l => /^Mods, Liste vom .* nicht aus diesem Spielstand: keine Liste hinter dem Kopf gefunden \(8, davon 2 aus dem Steam Workshop\): /.test(l)), out);

    put('Fremd.save', { career: { ...fx.DEFAULT_CAREER, scenario: 'U-96' } }, 5);
    mark = h.logs.length;
    await c.console('uboat reload');
    await c.console('uboat show');
    s = lastCrew(); out = h.logsSince(mark);
    check('U20 Andere Kampagne ohne Liste: null, kein Rückfall', s.campaign === 'U-96|1941-08-01' && s.mods === null && s.modsSavedAt === null
      && out.some(l => l.endsWith('keine Liste hinter dem Kopf gefunden – Mods unbekannt')) && out.includes('Mods im Spielstand: keine Liste (keine Liste hinter dem Kopf gefunden)'), out);
  }

  // ── Ohne Saves-Ordner ──
  const off = await instance({ savesDir: '' });
  mark = h.logs.length;
  await off.chat('!soldbuch', { user: 'dora' });
  await off.console('uboat reload');
  h.state.switchModule('uboat', true);
  out = h.logsSince(mark);
  r = await off.get('/api/uboat/crew');
  check('U14 Ohne UBOAT_SAVES_DIR: ignoriert, reload meldet aus, Endpunkt enabled false, Hinweis beim Einschalten, /status-Feld',
    out.includes('[UBOAT] !soldbuch von @dora ignoriert – UBOAT_SAVES_DIR nicht gesetzt') && out.includes('UBOAT-Soldbuch: aus (UBOAT_SAVES_DIR in .env setzen)')
    && out.some(l => l.startsWith('[UBOAT] Hinweis: UBOAT_SAVES_DIR ist nicht gesetzt')) && JSON.stringify(r.json) === '{"enabled":false,"active":false,"category":"uboat","crew":[]}'
    && off.host.statusFields().uboat_enabled === false, [out, r.json]);

  // ── Ordner ohne Spielstand ──
  const emptyDir = path.join(h.work, 'Leer');
  fs.mkdirSync(emptyDir);
  const empty = await instance({ savesDir: emptyDir });
  mark = h.logs.length;
  await empty.console('uboat reload');
  const ask2 = empty.chatEvent('!soldbuch', { user: 'emil' });
  await empty.eventsub('channel.chat.message', ask2);
  await empty.host.handleChat(ask2, { isMod: h.ctx.isMod });
  out = h.logsSince(mark);
  check('U15 Ohne Spielstand: reload meldet nichts Lesbares, !soldbuch antwortet „nicht verfügbar“', out.includes('[UBOAT] Kein lesbarer Spielstand gefunden')
    && h.calls.chat[h.calls.chat.length - 1]?.text === 'Die Soldbücher sind gerade nicht verfügbar.' && h.calls.chat[h.calls.chat.length - 1]?.replyTo === ask2.message_id, out);
  check('U16 Saves-Ordner nur gelesen', fs.readdirSync(savesDir).join() === 'Versenkung.save' && fs.readdirSync(emptyDir).length === 0);
  await h.done();
})();
