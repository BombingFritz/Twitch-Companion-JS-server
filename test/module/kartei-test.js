// Modul Stream-Kartei ohne Gesamtserver (Issue #157, Schritt 2; ADR 0026, Spec stream-kartei.md): Crew aus dem Ereignis 'uboat.crew'
// (echtes UBOAT-Modul mit erzeugtem Spielstand daneben), Auslassen ohne !privat-Namen, Veröffentlichen in den Zweig data (GitHub-Attrappe),
// Ausblenden nach !privat sofort, RimWorld-Stand der Mod (Stufe 2, #98) mit eigenem Takt, Webkonsole, Konsole, Warnung vor Ablauf des
// Tokens, Neustart mit unverändertem Stand (#163), ohne Einrichtung. Takt und Format prüft stream-kartei-test, den ganzen Weg kartei-test.
'use strict';
const fs = require('fs'), path = require('path');
const fx = require('../uboat-fixture');
const { createHarness } = require('../modul-hilfe');
const { createUboatModule } = require('../../modules/uboat');
const { createKarteiModule } = require('../../modules/kartei');

(async () => {
  const h = createHarness();
  const { check, waitFor } = h;
  const root = path.join(h.work, 'UBOAT'), savesDir = path.join(root, 'Saves');
  fs.mkdirSync(savesDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'Data Sheets'));
  fs.writeFileSync(path.join(root, 'Data Sheets', 'UBOAT - Locales.dat'), fx.buildLocales(fx.DEFAULT_LOCALES));
  fs.writeFileSync(path.join(savesDir, 'Versenkung.save'), fx.buildSave({ crew: fx.AKTE_CREW, career: fx.DEFAULT_CAREER }));

  // GitHub-Attrappe: Zweig, Commits, Bäume als Dateilisten; Ablauf des Tokens in 5 Tagen im Kopf
  const TOKEN = 'github_pat_ATTRAPPE_modultest';
  const expires = new Date(Date.now() + 5 * 86400000);
  const EXPIRES_HEADER = `${expires.toISOString().slice(0, 10)} ${expires.toISOString().slice(11, 19)} UTC`;
  const gh = { ref: null, commits: {}, trees: {}, calls: [], n: 0 };
  const files = () => (gh.ref ? gh.trees[gh.commits[gh.ref].tree] : {});
  const json = f => (files()[f] ? JSON.parse(files()[f]) : null);
  const commits = () => gh.calls.filter(c => c.method === 'post' && c.url.endsWith('/git/commits')).length;
  const notFound = () => Object.assign(new Error('404'), { response: { status: 404, data: { message: 'Not Found' } } });
  const headers = { 'github-authentication-token-expiration': EXPIRES_HEADER };
  async function github(method, url, body, cfg) {
    gh.calls.push({ method, url, body, auth: cfg && cfg.headers && cfg.headers.Authorization });
    const p = url.replace('https://api.github.com/repos/besitzer/kartei', '');
    if (method === 'get' && p === '/git/ref/heads/data') { if (!gh.ref) throw notFound(); return { data: { object: { sha: gh.ref } }, headers: {} }; }
    if (method === 'get' && p.startsWith('/git/commits/')) return { data: { tree: { sha: gh.commits[p.split('/').pop()].tree } }, headers: {} };
    if (method === 'get' && p.startsWith('/contents/')) { const f = files()[p.slice(10).split('?')[0]]; if (!f) throw notFound(); return { data: { content: Buffer.from(f).toString('base64') }, headers: {} }; }
    if (method === 'post' && p === '/git/trees') {
      const sha = `t${++gh.n}`;
      gh.trees[sha] = { ...(body.base_tree ? gh.trees[body.base_tree] : {}), ...Object.fromEntries(body.tree.map(t => [t.path, t.content])) };
      return { data: { sha }, headers: {} };
    }
    if (method === 'post' && p === '/git/commits') { const sha = `c${++gh.n}`; gh.commits[sha] = { tree: body.tree, parents: body.parents }; return { data: { sha }, headers: {} }; }
    if (method === 'post' && p === '/git/refs') { gh.ref = body.sha; return { data: {}, headers }; }
    if (method === 'patch' && p === '/git/refs/heads/data') { gh.ref = body.sha; return { data: {}, headers }; }
    throw new Error(`unerwartet: ${method} ${p}`);
  }
  const http = { get: (u, c) => github('get', u, null, c), post: (u, b, c) => github('post', u, b, c), patch: (u, b, c) => github('patch', u, b, c) };
  let privateNames = null;   // null: !privat-Namen gerade nicht ermittelbar
  const ctx = { ...h.ctx, http, repo: 'besitzer/kartei', token: TOKEN, privacyNames: { privateNames: async () => privateNames } };

  const uboat = createUboatModule({ ...h.ctx, savesDir, isPrivateLogin: async () => false });
  const mod = createKarteiModule(ctx);
  const a = await h.mount(mod, [uboat]);
  let mark = h.logs.length;
  check('K1 Schalter, Startzeile mit Repository und Zweig (Haken startLines)', h.state.isEnabled('kartei') === true
    && JSON.stringify(a.host.startLines()) === JSON.stringify(['UBOAT-Soldbuch: an (Spielstände: ' + savesDir + ')', 'Stream-Kartei: an (Repository besitzer/kartei, Zweig data)']), a.host.startLines());

  a.console('kartei publish');
  await waitFor(() => a.host.overview().kartei.last_skip);
  check('K2 Ohne Spielstand: ausgelassen mit Grund, nichts an GitHub', a.host.overview().kartei.last_skip === 'noch kein UBOAT-Spielstand gelesen' && commits() === 0
    && h.logs.includes('[Kartei] Veröffentlichung angestoßen (nur bei geändertem Inhalt, frühestens 10 min nach der letzten)'), a.host.overview().kartei);

  await a.console('uboat reload');
  await waitFor(() => h.logs.some(l => l.includes('Namen der !privat-Zuschauer nicht ermittelbar')));
  check('K3 Spielstand da, !privat-Namen nicht ermittelbar: sicher im Zweifel, nichts veröffentlicht', commits() === 0
    && h.logs.includes('[Kartei] Nicht veröffentlicht: Namen der !privat-Zuschauer nicht ermittelbar – neuer Versuch in 10 min'));

  privateNames = [];
  a.console('kartei publish');
  await waitFor(() => h.logs.some(l => l.startsWith('[Kartei] UBOAT-Crew veröffentlicht')));
  const crew = json('uboat/crew.json'), index = json('index.json');
  check('K4 Veröffentlicht: Zweig angelegt mit index.json und uboat/crew.json, ein Commit ohne Vorgänger, Token nur im Kopf',
    crew && crew.crew.some(m => m.name === 'Albatros') && index?.games[0].path === 'uboat/crew.json' && commits() === 1 && JSON.stringify(gh.commits[gh.ref]?.parents) === '[]'
    && gh.calls.every(c => c.auth === `Bearer ${TOKEN}`) && h.logs.some(l => /^\[Kartei\] UBOAT-Crew veröffentlicht \(\d+ an Bord oder in Reserve, \d+ gefallen\) – Zweig data angelegt$/.test(l)),
    h.logs.filter(l => l.startsWith('[Kartei]')));
  const o = a.host.overview().kartei;
  check('K5 Übersicht: eingerichtet, Website, zuletzt veröffentlicht, Ablauf des Tokens bald, ohne Token; Warnung im Log', o.configured === true && o.repo === 'besitzer/kartei'
    && o.site_url === 'https://besitzer.github.io/kartei/' && o.last_published_at && o.last_error === null && o.token_expires_at && o.token_expiring === true
    && !JSON.stringify(a.host.overview()).includes(TOKEN) && h.logs.some(l => l.startsWith('[Kartei] Das GitHub-Token läuft am ')), o);

  // ── Zuordnung ändert sich binnen 10 min: wartet; !privat blendet sofort aus ──
  await a.console('uboat map anna Albatros');
  await waitFor(() => a.host.overview().kartei.pending);
  check('K6 Neue Zuordnung binnen 10 min: Änderung wartet, kein zweiter Commit', a.host.overview().kartei.pending === true && commits() === 1);
  privateNames = [{ login: 'anna', name: 'Anna' }];
  h.events.emit('privacy.changed', { userId: '3001', login: 'anna', name: 'Anna', on: true });
  await waitFor(() => commits() === 2);
  check('K7 !privat an: sofort veröffentlicht, Figur des Zuschauers ausgeblendet, weiter genau ein Commit im Zweig', commits() === 2 && json('uboat/crew.json') && !json('uboat/crew.json').crew.some(m => m.name === 'Albatros')
    && JSON.stringify(gh.commits[gh.ref]?.parents) === '[]', json('uboat/crew.json')?.crew.map(m => m.name));

  // ── RimWorld-Stand der Mod (Stufe 2) ──
  const rimPawn = (name, extra = {}) => ({ name, nameFirst: name, nameLast: 'Muster', skills: [{ name: 'Pflanzen', level: 3, passion: 'keine', disabled: false }], viewerLinked: false, ...extra });
  const rimBody = (generatedAt = '2026-12-02T10:00:00.000Z', extra = []) => ({
    pawns: { schemaVersion: 1, game: 'rimworld', gameVersion: '1.6', generatedAt,
      colonists: [rimPawn('Kiwi', { linkedUserId: '1000001', viewerLinked: true }), rimPawn('Rolf'), rimPawn('Geheim', { linkedUserId: '555', viewerLinked: true }), ...extra],
      deceased: [rimPawn('Alt')] },
    colony: { schemaVersion: 1, game: 'rimworld', generatedAt, colonists: 3 + extra.length, deceased: 1, colonyName: 'Spargelhof' },
  });
  const foreign = await a.post('/api/kartei/rimworld', rimBody(), { 'x-test-fremd': '1' });
  const text = await a.post('/api/kartei/rimworld', 'x', { 'Content-Type': 'text/plain' });
  const broken = await a.post('/api/kartei/rimworld', '{ kaputt');
  const invalid = await a.post('/api/kartei/rimworld', { pawns: {} });
  a.console('kartei deactivate');
  const disabled = await a.post('/api/kartei/rimworld', rimBody());
  a.console('kartei activate');
  check('K8 RimWorld: fremd 403, kein JSON 415, kaputt 400, ungültig 400, ausgeschaltet 503', foreign.status === 403 && text.status === 415 && broken.status === 400
    && invalid.status === 400 && invalid.json.reason === 'invalid' && disabled.status === 503 && disabled.json.reason === 'disabled', [foreign.status, text.status, broken.status, invalid.body, disabled.body]);

  h.state.setPrivate('555', true);
  let r = await a.post('/api/kartei/rimworld', rimBody());
  await waitFor(() => json('rimworld/pawns.json'));
  const pawns = json('rimworld/pawns.json') || { colonists: [] }, index2 = json('index.json') || { games: [] };
  check('K9 RimWorld angenommen: sofort veröffentlicht, !privat-Kolonist fehlt, index.json mit beiden Spielen, UBOAT unverändert',
    r.status === 200 && r.json.status === 'scheduled' && h.logs.includes('[Kartei] RimWorld-Stand angenommen (3 Kolonisten, 1 verstorben) – Veröffentlichung jetzt')
    && pawns.colonists.map(p => p.name).join() === 'Kiwi,Rolf' && json('rimworld/colony.json')?.colonyName === 'Spargelhof'
    && index2.games.map(g => g.game).join() === 'uboat,rimworld' && !json('uboat/crew.json')?.crew.some(m => m.name === 'Albatros'), [r.body, index2]);
  await waitFor(() => h.logs.some(l => l.startsWith('[Kartei] RimWorld veröffentlicht')));
  const rimCommits = commits();
  r = await a.post('/api/kartei/rimworld', rimBody('2026-12-02T11:00:00.000Z'));
  const changed = await a.post('/api/kartei/rimworld', rimBody('2026-12-02T11:00:00.000Z', [rimPawn('Neu')]));
  check('K10 Gleicher Inhalt mit neuem generatedAt: unchanged; geänderter binnen 10 min: scheduled mit Zeitpunkt, nichts hochgeladen', r.json.status === 'unchanged'
    && changed.json.status === 'scheduled' && Date.parse(changed.json.nextPublishAt) > Date.now() + 9 * 60000 && commits() === rimCommits
    && a.host.overview().kartei.rimworld.pending === true, [r.body, changed.body]);

  // ── Webkonsole und Konsole ──
  const ro = await a.post('/api/admin/kartei/publish', {}, { 'x-test-nur-lesen': '1' });
  r = await a.post('/api/admin/kartei/publish', {});
  check('K11 Webkonsole: nur lesen 403; „Jetzt veröffentlichen“ hält den Abstand ein, Antwort ohne Token', ro.status === 403 && r.status === 200 && r.json.ok === true
    && r.json.kartei.configured === true && !r.body.includes(TOKEN) && commits() === rimCommits, r.body);
  mark = h.logs.length;
  a.console('kartei show');
  a.console('kartei deactivate');
  a.console('kartei publish');
  const offAdmin = await a.post('/api/admin/kartei/publish', {});
  a.console('kartei activate');
  a.console('kartei');
  let out = h.logsSince(mark);
  check('K12 Konsole: show mit Repository, Website, RimWorld, Ablauf; ausgeschaltet keine Veröffentlichung (auch Webkonsole 409); Nutzung',
    out[0] === 'Stream-Kartei: aktiviert, Repository besitzer/kartei, Website https://besitzer.github.io/kartei/' && out.some(l => l.startsWith('Zuletzt veröffentlicht: '))
    && out.some(l => l.startsWith('RimWorld: letzter Stand ') && l.includes('– Änderung wartet')) && out.some(l => l.startsWith('Token läuft ab: ') && l.endsWith('– bald erneuern!'))
    && out.some(l => l.startsWith('Stream-Kartei: deaktiviert')) && offAdmin.status === 409 && out[out.length - 1] === 'Nutzung: kartei show | kartei publish | kartei activate | kartei deactivate', out);

  // ── Neustart: unveränderter Stand liegt schon auf der Website (#163) ──
  const restarted = createKarteiModule(ctx);
  delete restarted.switchable;   // der Schalter gehört der ersten Instanz
  const b = await h.mount(restarted);
  const before = commits();
  r = await b.post('/api/kartei/rimworld', rimBody('2026-12-02T12:00:00.000Z'));
  await waitFor(() => h.logs.includes('[Kartei] RimWorld: Stand unverändert gegenüber der Website – nichts hochgeladen'));
  check('K13 Neustart, Stand wie auf der Website: erst „jetzt“, dann Logzeile „unverändert“, kein Commit (#163)', r.json.status === 'scheduled'
    && h.logs.includes('[Kartei] RimWorld: Stand unverändert gegenüber der Website – nichts hochgeladen') && commits() === before, r.body);

  // ── Ohne Einrichtung ──
  const bare = createKarteiModule({ ...ctx, repo: '', token: '' });
  delete bare.switchable;
  const c = await h.mount(bare);
  const callsBefore = gh.calls.length;
  mark = h.logs.length;
  const bareLines = bare.startLines();
  const halfLines = createKarteiModule({ ...ctx, repo: 'ohne-schraegstrich' }).startLines();
  r = await c.post('/api/kartei/rimworld', rimBody());
  const adm = await c.post('/api/admin/kartei/publish', {});
  c.console('kartei publish');
  h.events.emit('module.switched', { key: 'kartei', on: true, changed: false });
  out = h.logsSince(mark);
  check('K14 Ohne Repository und Token: keine Startzeile, Warnung bei halber Einrichtung, RimWorld 503, Webkonsole 409, Konsole und Einschalten mit Hinweis, nichts an GitHub',
    r.status === 503 && r.json.reason === 'not_configured' && adm.status === 409 && bare.overview().configured === false && gh.calls.length === callsBefore
    && bareLines.length === 0 && JSON.stringify(halfLines) === JSON.stringify([{ level: 'warn', text: 'Stream-Kartei: aus – STREAM_KARTEI_REPO (Form Besitzer/Name) und STREAM_KARTEI_TOKEN müssen beide gesetzt sein' }])
    && out.includes('Stream-Kartei: nicht eingerichtet (STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN in .env)')
    && out.includes('[Kartei] Hinweis: STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN sind nicht gesetzt – es wird nichts veröffentlicht (.env, Neustart nötig)'), [r.body, adm.status, out]);
  await h.done();
})();
