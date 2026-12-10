// Modul Stream-Kartei (ADR 0026, docs/specs/stream-kartei.md): letzter Stand der UBOAT-Crew und, seit Stufe 2 (#98), der
// RimWorld-Kolonie öffentlich im Zweig „data“ von STREAM_KARTEI_REPO. Format und Takt in lib/stream-kartei.js, GitHub in
// lib/github-publisher.js. Den RimWorld-Stand schickt die Mod (POST /api/kartei/rimworld); er liegt nur im Arbeitsspeicher.
// Umgezogen nach ADR 0027, Schritt 4. Die Crew kommt über das Ereignis 'uboat.crew' (modules/uboat), Module rufen einander nicht auf.
'use strict';
const express = require('express');
const kartei = require('../../lib/stream-kartei');
const { createGithubPublisher } = require('../../lib/github-publisher');
const { normalizeName } = require('../../lib/uboat-crew');   // Namen wie beim Soldbuch vergleichen

const STREAM_KARTEI_BRANCH = 'data';                         // Zweig mit genau einem Commit, verwaltet nur der Server
const STREAM_KARTEI_MIN_GAP_MS = 10 * 60 * 1000;            // höchstens eine Veröffentlichung je 10 min (Ausnahme: Ausblenden nach !privat)
const STREAM_KARTEI_EXPIRY_WARN_MS = 14 * 24 * 60 * 60 * 1000;   // so lange vor Ablauf des Tokens warnen
const STREAM_KARTEI_REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const ADMIN_KARTEI_PUBLISH_PATH = '/api/admin/kartei/publish';
const RIMWORLD_KARTEI_PATH = '/api/kartei/rimworld';          // Stand der RimWorld-Kolonie von der Mod (nur lokal)
const RIMWORLD_KARTEI_JSON_LIMIT = '256kb';
const LOCAL_ONLY = 'Nur für lokale Aufrufe über localhost oder 127.0.0.1';
const NOT_CONFIGURED = 'Stream-Kartei: nicht eingerichtet (STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN in .env)';

// ctx: state (Schalter 'kartei'), http (Client mit get/put/…, aus server.js; GitHub, nicht Twitch), repo und token
//      (STREAM_KARTEI_REPO, STREAM_KARTEI_TOKEN aus der .env), privacyNames (core/privacy-names.js), logIfChanged,
//      formatDate (Datum deutsch, aus server.js), requireAdminWrite, adminJsonLimit, isLocalWidgetRequest (core/http.js)
function createKarteiModule(ctx) {
  const KEY = 'kartei';
  const repo = (ctx.repo || '').trim();
  const token = (ctx.token || '').trim();
  const configured = Boolean(token) && STREAM_KARTEI_REPO_PATTERN.test(repo);
  const publisher = configured
    ? createGithubPublisher({ http: ctx.http, repo, token, branch: STREAM_KARTEI_BRANCH })
    : null;
  let crew = null;   // letzter Stand aus 'uboat.crew': { hasData, crew (Stand des Spielstands), map (Login -> Name im Spiel) }
  let rimworld = null;   // letzter Stand der Mod: { body (mit linkedUserId), receivedAt }; nur im Arbeitsspeicher (Spec „Stufe 2“)

  // Veröffentlichungen laufen nacheinander, nie gleichzeitig: Beide Spiele schreiben in denselben Zweig und dasselbe index.json
  let publishChain = Promise.resolve();
  function serialized(fn) {
    const run = publishChain.then(fn, fn);
    publishChain = run.catch(() => {});
    return run;
  }
  const readIndex = () => publisher.readFile(kartei.INDEX_PATH);

  // Figuren der !privat-Zuschauer: nach denselben Regeln wie !soldbuch (Zuordnungsdatei, Login, Anzeigename)
  function hiddenNames(privateNames) {
    const map = crew.map || {};
    const hidden = new Set();
    for (const { login, name } of privateNames) {
      for (const n of [login && map[login], login, name]) { const key = normalizeName(n); if (key) hidden.add(key); }
    }
    return hidden;
  }

  async function buildData() {
    if (!crew || !crew.hasData) return { skip: 'noch kein UBOAT-Spielstand gelesen' };
    // Ohne Spieltexte wären die Bezeichnungen englisch; die Website soll nicht zwischen den Sprachen springen
    if (crew.crew && crew.crew.textsMissing) return { skip: 'UBOAT-Spieltexte fehlen (Data Sheets, UBOAT - Locales.dat) – weiter nach dem nächsten Speichern im Spiel' };
    const privateNames = await ctx.privacyNames.privateNames();
    if (!privateNames) return { skip: 'Namen der !privat-Zuschauer nicht ermittelbar' };
    const hidden = hiddenNames(privateNames);
    return { data: kartei.buildUboatCrew(crew.crew, { isHidden: m => hidden.has(normalizeName(m.name)) }) };
  }

  function tokenExpiring() {
    const at = publisher && Date.parse(publisher.tokenExpiresAt());
    return Number.isFinite(at) && at - Date.now() <= STREAM_KARTEI_EXPIRY_WARN_MS;
  }

  function warnExpiry() {
    if (!tokenExpiring()) return;
    ctx.logIfChanged('kartei-expiry', `[Kartei] Das GitHub-Token läuft am ${ctx.formatDate(publisher.tokenExpiresAt())} ab – bei GitHub erneuern und STREAM_KARTEI_TOKEN in der .env ersetzen`, 'warn');
  }

  const scheduler = publisher
    ? kartei.createKarteiScheduler({
      minGapMs: STREAM_KARTEI_MIN_GAP_MS,
      isEnabled: () => ctx.state.isEnabled(KEY),
      build: buildData,
      readRemoteHash: async () => {
        const text = await publisher.readFile(kartei.UBOAT_PATH);
        return text ? kartei.contentHash(JSON.parse(text)) : null;
      },
      publish: data => serialized(async () => {
        // index.json: der UBOAT-Eintrag wird ersetzt, der von RimWorld bleibt
        const res = await publisher.publish(kartei.uboatFiles(data, new Date().toISOString(), await readIndex()), `Stream-Kartei: UBOAT-Crew, Spielstand ${data.savedAt}`);
        console.log(`[Kartei] UBOAT-Crew veröffentlicht (${data.crew.length} an Bord oder in Reserve, ${data.fallen.length} gefallen)${res.created ? ` – Zweig ${STREAM_KARTEI_BRANCH} angelegt` : ''}`);
        warnExpiry();
      }),
      log: (level, msg) => ctx.logIfChanged('kartei-state', msg, level),
    })
    : null;

  // ── Stufe 2: RimWorld (#98). Eigener Takt: Der Abstand gilt je Spiel. !privat nur über linkedUserId, nicht nach Namen. ──
  const buildRimworldData = () => kartei.buildRimworld(rimworld.body, { isHiddenId: id => ctx.state.isPrivateUser(id) });
  const rimworldCounts = body => `${body.pawns.colonists.length} Kolonisten, ${body.pawns.deceased.length} verstorben`;
  const rimworldScheduler = publisher
    ? kartei.createKarteiScheduler({
      minGapMs: STREAM_KARTEI_MIN_GAP_MS,
      label: 'RimWorld',
      hashOf: kartei.rimworldHash,
      isEnabled: () => ctx.state.isEnabled(KEY),
      build: async () => (rimworld ? { data: buildRimworldData() } : { skip: 'noch kein RimWorld-Stand empfangen' }),
      readRemoteHash: async () => {
        const [pawns, colony] = await Promise.all([publisher.readFile(kartei.RIMWORLD_PAWNS_PATH), publisher.readFile(kartei.RIMWORLD_COLONY_PATH)]);
        return pawns && colony ? kartei.rimworldHash({ pawns: JSON.parse(pawns), colony: JSON.parse(colony) }) : null;
      },
      publish: data => serialized(async () => {
        const files = kartei.rimworldFiles(data, new Date().toISOString(), { existingIndex: await readIndex(), receivedAt: rimworld.receivedAt });
        const res = await publisher.publish(files, `Stream-Kartei: RimWorld, Stand ${data.pawns.generatedAt || rimworld.receivedAt}`);
        console.log(`[Kartei] RimWorld veröffentlicht (${data.pawns.colonists.length} Kolonisten, ${data.pawns.deceased.length} verstorben)${res.created ? ` – Zweig ${STREAM_KARTEI_BRANCH} angelegt` : ''}`);
        warnExpiry();
      }),
      log: (level, msg) => ctx.logIfChanged('kartei-rimworld-state', msg, level),
    })
    : null;

  // UBOAT immer (ohne Spielstand meldet der Takt den Grund), RimWorld nur, wenn die Mod schon einen Stand geschickt hat
  function request(options) {
    if (scheduler) scheduler.request(options);
    if (rimworldScheduler && rimworld) rimworldScheduler.request(options);
  }

  // Gültiger Stand der Mod: merken, mit dem zuletzt veröffentlichten vergleichen, Veröffentlichung anstoßen. Antwortet sofort,
  // ohne auf GitHub zu warten; was dort passiert, steht im Log, in „kartei show“ und in der Übersicht.
  function acceptRimworld(body) {
    rimworld = { body, receivedAt: new Date().toISOString() };
    const s = rimworldScheduler.snapshot();
    if (typeof s.lastHash === 'string' && kartei.rimworldHash(buildRimworldData()) === s.lastHash) {
      console.log(`[Kartei] RimWorld-Stand angenommen (${rimworldCounts(body)}) – unverändert, nichts zu tun`);
      return { ok: true, status: 'unchanged' };
    }
    const now = Date.now();
    const at = s.lastAttemptAt !== null ? Math.max(now, s.lastAttemptAt + STREAM_KARTEI_MIN_GAP_MS) : now;
    console.log(`[Kartei] RimWorld-Stand angenommen (${rimworldCounts(body)}) – Veröffentlichung ${at <= now ? 'jetzt' : `um ${new Date(at).toLocaleTimeString('de-DE')}`}`);
    rimworldScheduler.request();
    return { ok: true, status: 'scheduled', nextPublishAt: new Date(at).toISOString() };
  }

  // POST /api/kartei/rimworld (Spec „Stufe 2: RimWorld“): nur lokal; eine fremde Herkunft weist schon der allgemeine Zugriffsschutz ab
  const rimworldJson = express.json({ limit: RIMWORLD_KARTEI_JSON_LIMIT });
  function widgetRoutes(app) {
    app.post(RIMWORLD_KARTEI_PATH, (req, res) => {
      const fail = (status, reason, error) => res.status(status).json({ ok: false, reason, error });
      if (!ctx.isLocalWidgetRequest(req, RIMWORLD_KARTEI_PATH)) return fail(403, 'forbidden', LOCAL_ONLY);
      if (!req.is('application/json')) return fail(415, 'invalid', 'Content-Type application/json erwartet');
      rimworldJson(req, res, err => {
        try {
          if (err) return err.type === 'entity.too.large' ? fail(413, 'invalid', 'höchstens 256 KB') : fail(400, 'invalid', 'kein gültiges JSON');
          if (!rimworldScheduler) return fail(503, 'not_configured', 'Stream-Kartei ist nicht eingerichtet (STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN in .env)');
          if (!ctx.state.isEnabled(KEY)) return fail(503, 'disabled', 'Stream-Kartei ist ausgeschaltet');
          const problem = kartei.validateRimworld(req.body);
          if (problem) return fail(400, 'invalid', problem);
          return res.json(acceptRimworld(req.body));
        } catch (e) {
          console.error(`[Kartei] RimWorld-Stand: Fehler bei der Annahme: ${e.message}`);
          if (!res.headersSent) res.status(500).json({ ok: false, reason: 'error', error: 'Interner Fehler' });
        }
      });
    });
  }

  function overview() {
    const s = scheduler ? scheduler.snapshot() : null;
    const r = rimworldScheduler ? rimworldScheduler.snapshot() : null;
    return {
      configured,
      repo: configured ? repo : null,
      site_url: configured ? `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/` : null,
      last_published_at: s ? s.lastPublishedAt : null,
      pending: s ? s.pending : false,
      last_error: s ? s.lastError : null,
      last_skip: s ? s.lastSkip : null,
      auth_failed: s ? s.authFailed : false,
      token_expires_at: publisher ? publisher.tokenExpiresAt() : null,
      token_expiring: tokenExpiring(),
      // Stufe 2: RimWorld-Stand der Mod (die Felder oben gelten für UBOAT)
      rimworld: {
        received_at: rimworld ? rimworld.receivedAt : null,
        last_published_at: r ? r.lastPublishedAt : null,
        pending: r ? r.pending : false,
        last_error: r ? r.lastError : null,
      },
    };
  }

  function printStatus() {
    const o = overview();
    if (!o.configured) { console.log(NOT_CONFIGURED); return; }
    console.log(`Stream-Kartei: ${ctx.state.stateLabel(KEY)}, Repository ${o.repo}, Website ${o.site_url}`);
    console.log(`Zuletzt veröffentlicht: ${o.last_published_at ? new Date(o.last_published_at).toLocaleString('de-DE') : 'in diesem Serverlauf noch nicht'}${o.pending ? ' – Änderung wartet' : ''}`);
    if (o.last_skip) console.log(`Zuletzt ausgelassen: ${o.last_skip}`);
    if (o.last_error) console.log(`Letzter Fehler: ${o.last_error}${o.auth_failed ? ' (Token abgelehnt, kein neuer Versuch bis zum Neustart)' : ''}`);
    const rw = o.rimworld;
    console.log(`RimWorld: ${rw.received_at ? `letzter Stand ${new Date(rw.received_at).toLocaleString('de-DE')}` : 'in diesem Serverlauf noch kein Stand von der Mod'}`
      + `${rw.last_published_at ? `, veröffentlicht ${new Date(rw.last_published_at).toLocaleString('de-DE')}` : ''}${rw.pending ? ' – Änderung wartet' : ''}${rw.last_error ? ` – letzter Fehler: ${rw.last_error}` : ''}`);
    if (o.token_expires_at) console.log(`Token läuft ab: ${ctx.formatDate(o.token_expires_at)}${o.token_expiring ? ' – bald erneuern!' : ''}`);
  }

  function handleConsole(parts) {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'show') { printStatus(); return; }
    if (sub === 'publish') {
      if (!scheduler) { console.log(NOT_CONFIGURED); return; }
      if (!ctx.state.isEnabled(KEY)) { console.log(`Stream-Kartei: ${ctx.state.stateLabel(KEY)}`); return; }
      console.log('[Kartei] Veröffentlichung angestoßen (nur bei geändertem Inhalt, frühestens 10 min nach der letzten)');
      request();
      return;
    }
    if (sub === 'activate') { ctx.state.switchModule(KEY, true); return; }
    if (sub === 'deactivate') { ctx.state.switchModule(KEY, false); return; }
    console.log('Nutzung: kartei show | kartei publish | kartei activate | kartei deactivate');
  }

  // Webkonsole: „Jetzt veröffentlichen“ (hält Abstand und Änderungsprüfung ein, ADR 0026); der Schutz app.use('/api/admin', …) liegt davor
  function adminRoutes(app) {
    app.post(ADMIN_KARTEI_PUBLISH_PATH, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      if (!scheduler) return res.status(409).json({ error: 'Stream-Kartei ist nicht eingerichtet (STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN in .env)' });
      if (!ctx.state.isEnabled(KEY)) return res.status(409).json({ error: 'Stream-Kartei ist ausgeschaltet' });
      request();
      res.json({ ok: true, kartei: overview() });
    });
  }

  return {
    name: KEY,
    switchable: { name: 'Stream-Kartei', offText: 'es wird nichts mehr hochgeladen, der letzte Stand bleibt online' },
    routes: { widget: widgetRoutes, admin: adminRoutes },
    consoleCommands: [{
      name: 'kartei',
      help: [
        ' kartei show|publish        - Stream-Kartei: Stand der Website bzw. jetzt veröffentlichen (nur bei Änderung, Abstand 10 min)',
        ' kartei activate|deactivate - Stream-Kartei ein- bzw. ausschalten (bleibt nach Neustart)',
      ],
      handle: handleConsole,
    }],
    overview,   // Teil „kartei“ von /api/admin/overview, ohne Token
    on: {
      // Neuer Spielstand oder geänderte Zuordnung (modules/uboat): letzten Stand merken, Veröffentlichung anstoßen
      'uboat.crew': payload => {
        crew = payload;
        request();
      },
      // !privat umgeschaltet: Ausblenden sofort, Wiedereinblenden im normalen Takt (die Namen merkt core/privacy-names.js)
      // RimWorld blendet nur über linkedUserId aus (Spec „Stufe 2“), ebenfalls sofort beim Einschalten
      'privacy.changed': ({ on }) => request({ urgent: on }),
      'module.switched': ({ key, on, changed }) => {
        if (key === KEY && on) {
          if (!configured) console.log('[Kartei] Hinweis: STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN sind nicht gesetzt – es wird nichts veröffentlicht (.env, Neustart nötig)');
          else if (changed) request();
        }
      },
    },
    // Zeile der Startanzeige (Haken startLines, core/start.js); ohne jede Einrichtung keine Zeile
    startLines: () => {
      if (configured) return [`Stream-Kartei: an (Repository ${repo}, Zweig ${STREAM_KARTEI_BRANCH})${ctx.state.isEnabled(KEY) ? '' : ' – deaktiviert ("kartei activate" schaltet ein)'}`];
      if (token || repo) return [{ level: 'warn', text: 'Stream-Kartei: aus – STREAM_KARTEI_REPO (Form Besitzer/Name) und STREAM_KARTEI_TOKEN müssen beide gesetzt sein' }];
      return [];
    },
  };
}

module.exports = { createKarteiModule, ADMIN_KARTEI_PUBLISH_PATH, RIMWORLD_KARTEI_PATH };
