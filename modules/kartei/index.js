// Modul Stream-Kartei (ADR 0026, docs/specs/stream-kartei.md): letzter Stand der UBOAT-Crew öffentlich im Zweig „data“
// von STREAM_KARTEI_REPO. Format und Takt in lib/stream-kartei.js, GitHub in lib/github-publisher.js.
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
const NOT_CONFIGURED = 'Stream-Kartei: nicht eingerichtet (STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN in .env)';

// ctx: state (Schalter 'kartei'), http (Client mit get/put/…, aus server.js; GitHub, nicht Twitch), repo und token
//      (STREAM_KARTEI_REPO, STREAM_KARTEI_TOKEN aus der .env), privacyNames (core/privacy-names.js), logIfChanged,
//      formatDate (Datum deutsch, aus server.js), requireAdminWrite, adminJsonLimit
function createKarteiModule(ctx) {
  const KEY = 'kartei';
  const repo = (ctx.repo || '').trim();
  const token = (ctx.token || '').trim();
  const configured = Boolean(token) && STREAM_KARTEI_REPO_PATTERN.test(repo);
  const publisher = configured
    ? createGithubPublisher({ http: ctx.http, repo, token, branch: STREAM_KARTEI_BRANCH })
    : null;
  let crew = null;   // letzter Stand aus 'uboat.crew': { hasData, crew (Stand des Spielstands), map (Login -> Name im Spiel) }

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
      publish: async data => {
        const res = await publisher.publish(kartei.uboatFiles(data, new Date().toISOString()), `Stream-Kartei: UBOAT-Crew, Spielstand ${data.savedAt}`);
        console.log(`[Kartei] UBOAT-Crew veröffentlicht (${data.crew.length} an Bord oder in Reserve, ${data.fallen.length} gefallen)${res.created ? ` – Zweig ${STREAM_KARTEI_BRANCH} angelegt` : ''}`);
        warnExpiry();
      },
      log: (level, msg) => ctx.logIfChanged('kartei-state', msg, level),
    })
    : null;

  function request(options) {
    if (scheduler) scheduler.request(options);
  }

  function overview() {
    const s = scheduler ? scheduler.snapshot() : null;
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
    };
  }

  function printStatus() {
    const o = overview();
    if (!o.configured) { console.log(NOT_CONFIGURED); return; }
    console.log(`Stream-Kartei: ${ctx.state.stateLabel(KEY)}, Repository ${o.repo}, Website ${o.site_url}`);
    console.log(`Zuletzt veröffentlicht: ${o.last_published_at ? new Date(o.last_published_at).toLocaleString('de-DE') : 'in diesem Serverlauf noch nicht'}${o.pending ? ' – Änderung wartet' : ''}`);
    if (o.last_skip) console.log(`Zuletzt ausgelassen: ${o.last_skip}`);
    if (o.last_error) console.log(`Letzter Fehler: ${o.last_error}${o.auth_failed ? ' (Token abgelehnt, kein neuer Versuch bis zum Neustart)' : ''}`);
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
    routes: { admin: adminRoutes },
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
      'privacy.changed': ({ on }) => request({ urgent: on }),
      'module.switched': ({ key, on, changed }) => {
        if (key === KEY && on) {
          if (!configured) console.log('[Kartei] Hinweis: STREAM_KARTEI_REPO und STREAM_KARTEI_TOKEN sind nicht gesetzt – es wird nichts veröffentlicht (.env, Neustart nötig)');
          else if (changed) request();
        }
      },
    },
    // Startanzeige, an der bisherigen Stelle (server.js)
    printStart: () => {
      if (configured) console.log(`Stream-Kartei: an (Repository ${repo}, Zweig ${STREAM_KARTEI_BRANCH})${ctx.state.isEnabled(KEY) ? '' : ' – deaktiviert ("kartei activate" schaltet ein)'}`);
      else if (token || repo) console.warn('Stream-Kartei: aus – STREAM_KARTEI_REPO (Form Besitzer/Name) und STREAM_KARTEI_TOKEN müssen beide gesetzt sein');
    },
  };
}

module.exports = { createKarteiModule, ADMIN_KARTEI_PUBLISH_PATH };
