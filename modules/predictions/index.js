// Modul Wette und Abstimmung (Spec wetten-abstimmungen.md, ADR 0023; Abstimmung für Verbraucher: Spec chat-bruecke.md, Teil C,
// Issue #81). Stand aus EventSub für Widgets, Ergebniszeilen im Chat, Abstimmung im Auftrag eines lokalen Verbrauchers.
// Logik in lib/prediction-state.js, lib/poll-state.js, lib/result-messages.js, lib/consumer-polls.js. Umgezogen nach ADR 0027, Schritt 4.
'use strict';
const fs = require('fs');
const express = require('express');
const { createPredictionTracker, PREDICTION_EVENT_TYPES } = require('../../lib/prediction-state');
const { createPollTracker, POLL_EVENT_TYPES } = require('../../lib/poll-state');
const { predictionResultMessage, pollResultMessage, createResultAnnouncer } = require('../../lib/result-messages');
const consumerPolls = require('../../lib/consumer-polls');

const PREDICTION_PATH = '/api/twitch/prediction/current';  // letzter Stand der Wette aus EventSub (Spec wetten-abstimmungen.md)
const PREDICTION_RECHECK_MS = 5 * 60 * 1000;      // offene Wette ohne Ereignis so lange, dann einmal bei Twitch nachsehen
const POLL_PATH = '/api/twitch/poll/current';     // letzter Stand der Abstimmung aus EventSub (Spec wetten-abstimmungen.md)
const POLL_RECHECK_MS = 5 * 60 * 1000;            // laufende Abstimmung ohne Ereignis so lange, dann einmal bei Twitch nachsehen
// Abstimmung im Auftrag eines Verbrauchers (Spec chat-bruecke.md, Teil C, Issue #81); braucht channel:manage:polls in SCOPES
const POLL_START_PATH = '/api/twitch/poll/start';
const POLL_START_MIN_GAP_MS = 5000;               // höchstens ein Startversuch je 5 s, damit Wiederholungen Twitch nicht fluten
const POLL_REQUEST_MAX_AGE_MS = 2 * 60 * 60 * 1000;   // offene Aufträge ohne Endstand so lange merken (Abstimmung höchstens 30 min)
const POLL_START_JSON_LIMIT = '2kb';              // wie die Chat-Brücke: kurze Aufträge
// Ergebniszeilen über den Server (Spec wetten-abstimmungen.md, Schritt 3b): je Zeile ein Schalter, Vorgabe an
// (Nutzer, 14.11.2026). Aus nur, solange ein älteres Widget seine Zeile noch selbst sendet.
const CHAT_RESULTS_FILE = './chat_results.json';
const CHAT_RESULT_LINES = { prediction: 'Wett-Ergebnis', poll: 'Abstimmungs-Ergebnis' };
const RESULT_LOG_PREFIX = { prediction: '[Wette]', poll: '[Abstimmung]' };
const ADMIN_CHAT_RESULTS_PATH = '/api/admin/chat/results'; // Ergebniszeilen an/aus (Spec wetten-abstimmungen.md, Schritt 3b)
const LOCAL_ONLY = 'Nur für lokale Aufrufe über localhost oder 127.0.0.1';

// ctx: state (isPrivateUser), events (sendet 'poll.result', hört 'broadcaster.login'),
//      twitch (twitchApi, getValidAccessToken, loadTokens), createSubscription (core/eventsub.js),
//      sendChat (core/chat.js: sendChatMessage), senderOf (core/chat.js), writeJson (writeJsonAtomic), logIfChanged,
//      isLocalWidgetRequest, requireAdminWrite, adminJsonLimit, clockOffset() (core/clock.js: letzte Messung oder null)
function createPredictionsModule(ctx) {
  // ── Ergebniszeilen: Schalter je Zeile; fehlende oder defekte Datei, fehlender Eintrag: an ──
  function loadChatResults() {
    const switches = Object.fromEntries(Object.keys(CHAT_RESULT_LINES).map(k => [k, true]));
    if (!fs.existsSync(CHAT_RESULTS_FILE)) return switches;
    try {
      const data = JSON.parse(fs.readFileSync(CHAT_RESULTS_FILE, 'utf8'));
      for (const k of Object.keys(switches)) if (typeof data[k] === 'boolean') switches[k] = data[k];
    } catch { /* defekte Datei: Vorgabe (an) */ }
    return switches;
  }

  function saveChatResults(switches) {
    ctx.writeJson(CHAT_RESULTS_FILE, switches);
  }

  let chatResults = loadChatResults();

  function setChatResult(line, on, source) {
    if (chatResults[line] === on) return false;
    chatResults = { ...chatResults, [line]: on };
    saveChatResults(chatResults);
    console.log(`[Chat] ${source}: Ergebniszeile ${CHAT_RESULT_LINES[line]} ${on ? 'an – der Server schreibt das Ergebnis in den Chat' : 'aus – der Server schreibt kein Ergebnis mehr in den Chat'}`);
    return true;
  }

  function chatResultList() {
    return Object.keys(CHAT_RESULT_LINES).map(line => ({ line, name: CHAT_RESULT_LINES[line], enabled: chatResults[line] }));
  }

  // Einmal je Wette/Abstimmung, die dieser Prozess offen gesehen hat, auch verspätet über die Kontrolle;
  // gesendet nur mit eingeschaltetem Schalter, sonst nur ins Log
  async function announceResult(line, text) {
    if (!text) return;
    if (!chatResults[line]) {
      console.log(`${RESULT_LOG_PREFIX[line]} Ergebniszeile nicht gesendet, Schalter aus (results ${line} on): ${text}`);
      return;
    }
    if (await ctx.sendChat(text, null, line)) console.log(`${RESULT_LOG_PREFIX[line]} Ergebniszeile gesendet: ${text}`);
  }

  const predictionAnnouncer = createResultAnnouncer({
    idKey: 'predictionId', openStatuses: ['ACTIVE', 'LOCKED'], finalStatuses: ['RESOLVED', 'CANCELED'],
    onFinal: s => announceResult('prediction', predictionResultMessage(s, { isPrivate: ctx.state.isPrivateUser })),   // bei CANCELED keine Zeile
  });
  const pollAnnouncer = createResultAnnouncer({
    idKey: 'pollId', openStatuses: ['ACTIVE'], finalStatuses: ['COMPLETED', 'TERMINATED', 'ARCHIVED'],
    onFinal: s => announceResult('poll', pollResultMessage(s)),
  });

  // ── Abstimmung im Auftrag eines lokalen Verbrauchers (Teil C): Aufträge nur im Arbeitsspeicher; nach einem Neustart verloren ──
  const consumerPollRequests = consumerPolls.createPollRequests({ maxAgeMs: POLL_REQUEST_MAX_AGE_MS });
  let consumerPollLastStart = 0;
  let consumerPollScopeMissing = false;   // Twitch meldete fehlenden Scope; bis zur nächsten Anmeldung nicht erneut fragen

  // Endstand einmal als poll_result an die Verbindungen des startenden Verbrauchers; zustellen kann nur die Chat-Brücke
  function deliverConsumerPollResult(snapshot) {
    const client = consumerPollRequests.takeFinal(snapshot);
    if (!client) return;
    ctx.events.emit('poll.result', { client, status: snapshot.status, data: consumerPolls.resultEvent(snapshot) });
  }

  // ── Wette (Prediction): Stand aus EventSub, Endpunkt fragt Twitch nicht (ADR 0023, Spec wetten-abstimmungen.md) ──
  // Ausgangsstand einmal je Verbindung, Kontrolle nach PREDICTION_RECHECK_MS ohne Ereignis, solange die Wette offen ist.
  const predictionTracker = createPredictionTracker({
    fetchLatest: async () => {
      await ctx.twitch.getValidAccessToken();
      const res = await ctx.twitch.twitchApi.get(`/predictions?broadcaster_id=${ctx.twitch.loadTokens().broadcaster_id}&first=1`);
      return res.data?.data?.[0] || null;
    },
    recheckMs: PREDICTION_RECHECK_MS,
    onChange: s => {
      ctx.logIfChanged('prediction', s.status === 'WAITING'
        ? '[Wette] keine Wette bekannt – Status: WAITING'
        : `[Wette] „${s.title}“ – Status: ${s.status}`);
      predictionAnnouncer.observe(s);
    },
    // Einmal je Wette bzw. Abstimmung (Schlüssel mit ID, Titel wie „1“ wiederholen sich), nicht je verworfenem Stand (Issue #178)
    onStale: (_old, cur) => ctx.logIfChanged(`prediction-stale:${cur.predictionId}`, `[Wette] „${cur.title}“: älterer Zwischenstand verworfen – Twitch lieferte die Stände in anderer Reihenfolge`),
    onError: err => ctx.logIfChanged('prediction', `[Wette] Abruf bei Twitch gescheitert, letzter Stand bleibt: ${err.response?.data?.message || err.message}`, 'warn'),
  });

  // ── Abstimmung (Poll): wie die Wette, Stand aus channel.poll.*, Endpunkt fragt Twitch nicht ──
  const pollTracker = createPollTracker({
    fetchLatest: async () => {
      await ctx.twitch.getValidAccessToken();
      const res = await ctx.twitch.twitchApi.get(`/polls?broadcaster_id=${ctx.twitch.loadTokens().broadcaster_id}&first=1`);
      return res.data?.data?.[0] || null;
    },
    recheckMs: POLL_RECHECK_MS,
    onChange: s => {
      ctx.logIfChanged('poll', s.status === 'WAITING'
        ? '[Abstimmung] keine Abstimmung bekannt – Status: WAITING'
        : `[Abstimmung] „${s.title}“ – Status: ${s.status}`);
      pollAnnouncer.observe(s);
      deliverConsumerPollResult(s);
    },
    onStale: (_old, cur) => ctx.logIfChanged(`poll-stale:${cur.pollId}`, `[Abstimmung] „${cur.title}“: älterer Zwischenstand verworfen – Twitch lieferte die Stände in anderer Reihenfolge`),
    onError: err => ctx.logIfChanged('poll', `[Abstimmung] Abruf bei Twitch gescheitert, letzter Stand bleibt: ${err.response?.data?.message || err.message}`, 'warn'),
  });

  // Mehrere Abos derselben Bedingung; ein fehlendes bricht die übrigen nicht ab
  async function subscribeToTypes(sessionId, types) {
    const condition = { broadcaster_user_id: ctx.twitch.loadTokens().broadcaster_id };
    for (const type of types) {
      try {
        await ctx.createSubscription(sessionId, type, '1', condition);
        console.log(`${type}-Subscription aktiv`);
      } catch (err) {
        console.error(`Fehler beim Abonnieren von ${type}:`, err.response?.data || err.message);
      }
    }
  }

  function rejectPollStart(res, status, reason, error, extra = {}) {
    return res.status(status).json({ ok: false, reason, error, ...extra });
  }

  // Widgets und lokale Verbraucher; die Leseendpunkte fragen Twitch nicht (ADR 0023)
  // Zeitversatz für die Timer der Widgets (Issue #77): Twitch-Zeit minus PC-Zeit in ms, positiv: die PC-Uhr geht nach
  function withClock(snapshot) {
    const clock = ctx.clockOffset ? ctx.clockOffset() : null;
    return { ...snapshot, clockOffsetMs: clock ? clock.offsetMs : null, clockOffsetAt: clock ? clock.measuredAt : null };
  }

  function widgetRoutes(app) {
    app.get(PREDICTION_PATH, (req, res) => {
      res.json(withClock(predictionTracker.snapshot()));
    });

    app.get(POLL_PATH, (req, res) => {
      res.json(withClock(pollTracker.snapshot()));
    });

    app.post(POLL_START_PATH, express.json({ limit: POLL_START_JSON_LIMIT }), async (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, POLL_START_PATH)) return rejectPollStart(res, 403, 'forbidden', LOCAL_ONLY);
      if (!req.is('application/json')) return rejectPollStart(res, 415, 'invalid', 'Content-Type application/json erwartet');
      const start = consumerPolls.validateStart(req.body);
      if (start.error) return rejectPollStart(res, 400, 'invalid', start.error);
      const tokens = ctx.twitch.loadTokens();
      if (!tokens) return rejectPollStart(res, 503, 'not_logged_in', 'Broadcaster nicht angemeldet');
      if (consumerPollScopeMissing) return rejectPollStart(res, 403, 'missing_scope', 'Dem Broadcaster-Token fehlt channel:manage:polls (SCOPES ergänzen, /login neu)');
      const current = pollTracker.snapshot();
      const endsMs = Date.parse(current.endsAt);
      if (pollTracker.isOpen() && !(endsMs < Date.now())) {
        return rejectPollStart(res, 409, 'poll_active', 'Es läuft schon eine Abstimmung', { activePollId: current.pollId, endsAt: current.endsAt || null });
      }
      const since = Date.now() - consumerPollLastStart;
      if (since < POLL_START_MIN_GAP_MS) return rejectPollStart(res, 429, 'too_fast', 'höchstens ein Startversuch je 5 Sekunden', { retryAfterMs: POLL_START_MIN_GAP_MS - since });
      consumerPollLastStart = Date.now();
      try {
        await ctx.twitch.getValidAccessToken();
        const response = await ctx.twitch.twitchApi.post('/polls', consumerPolls.helixBody(tokens.broadcaster_id, start));
        const created = response.data?.data?.[0];
        if (!created || !created.id) return rejectPollStart(res, 502, 'twitch_error', 'Twitch hat keine Abstimmung zurückgegeben');
        consumerPollRequests.add(created.id, start.client);
        pollTracker.applyHelix(created);   // offen gesehen, auch wenn channel.poll.begin ausbleibt; Kontrolle läuft
        const s = pollTracker.snapshot();
        console.log(`[Abstimmung] ${start.client} startet „${start.title}“ (${start.choices.length} Optionen, ${start.durationS} s${start.channelPointsPerVote ? `, Zusatzstimme ${start.channelPointsPerVote} Kanalpunkte` : ''})`);
        res.json({ ok: true, pollId: created.id, startedAt: created.started_at || null, endsAt: s.pollId === created.id ? s.endsAt : null });
      } catch (err) {
        const c = consumerPolls.classifyCreateError(err);
        if (c.reason === 'missing_scope') consumerPollScopeMissing = true;
        console.warn(`[Abstimmung] Start für ${start.client} abgelehnt (${c.reason}): ${c.error}`);   // höchstens alle 5 s
        rejectPollStart(res, c.status, c.reason, c.error);
      }
    });
  }

  // Webkonsole: Ergebniszeilen an/aus; der Schutz app.use('/api/admin', …) liegt davor
  function adminRoutes(app) {
    app.post(ADMIN_CHAT_RESULTS_PATH, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const { line, enabled } = req.body || {};
      if (typeof line !== 'string' || !Object.hasOwn(CHAT_RESULT_LINES, line)) return res.status(400).json({ error: 'Unbekannte Ergebniszeile' });
      if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled muss true oder false sein' });
      const changed = setChatResult(line, enabled, 'Webkonsole');
      res.json({ ok: true, changed, chat_results: chatResultList() });
    });
  }

  function handleConsole(parts) {
    const line = (parts[1] || '').toLowerCase();
    const value = (parts[2] || '').toLowerCase();
    if (!line || line === 'show') {
      for (const { line: key, name, enabled } of chatResultList()) {
        console.log(`[Chat]   ${key.padEnd(10)} ${name}: ${enabled ? 'an (sendet der Server)' : 'aus'}, Absender ${ctx.senderOf(key) === 'bot' ? 'Bot' : 'Broadcaster'}`);
      }
      return;
    }
    if (!Object.hasOwn(CHAT_RESULT_LINES, line) || !['on', 'off'].includes(value)) {
      console.log(`Nutzung: results show | results <zeile> on|off – Zeilen: ${Object.keys(CHAT_RESULT_LINES).join(', ')}`);
      return;
    }
    if (!setChatResult(line, value === 'on', 'Konsole')) console.log(`[Chat] Ergebniszeile ${CHAT_RESULT_LINES[line]} ist schon ${value === 'on' ? 'an' : 'aus'}`);
  }

  return {
    name: 'predictions',
    // Vorgabe Broadcaster, Präfix vor den Logzeilen beim Versand
    chatFeatures: {
      prediction: { name: 'Wett-Ergebnis', logPrefix: '[Wette] ' },
      poll: { name: 'Abstimmungs-Ergebnis', logPrefix: '[Abstimmung] ' },
    },
    routes: { widget: widgetRoutes, admin: adminRoutes },
    quiet: { paths: [PREDICTION_PATH, POLL_PATH] },   // Widgets fragen im Takt ab: erfolgreiche Abrufe nur mit "http debug on" im Protokoll
    consoleCommands: [{
      name: 'results',
      help: [' results show | results <prediction|poll> on|off - Ergebniszeilen für Wette/Abstimmung über den Server'],
      handle: handleConsole,
    }],
    on: {
      // Neue Anmeldung des Broadcasters: Abstimmungen dürfen wieder bei Twitch starten (Teil C)
      'broadcaster.login': () => { consumerPollScopeMissing = false; },
    },
    eventsub: {
      // Reihenfolge wie bisher (server.js hängt die Schritte einzeln ein): 0 und 1 früh, 2 und 3 nach dem Sub-Goal
      afterWelcome: [
        sessionId => subscribeToTypes(sessionId, POLL_EVENT_TYPES),         // begin/progress/end für den Stand, end auch für die Statistik
        sessionId => subscribeToTypes(sessionId, PREDICTION_EVENT_TYPES),   // begin/progress/lock/end, end auch für die Statistik
        () => predictionTracker.refresh(),                                  // Ausgangsstand der Wette
        () => pollTracker.refresh(),                                        // und der Abstimmung
      ],
      on: {
        ...Object.fromEntries(POLL_EVENT_TYPES.map(type => [type, evt => pollTracker.handleEvent(type, evt)])),
        ...Object.fromEntries(PREDICTION_EVENT_TYPES.map(type => [type, evt => predictionTracker.handleEvent(type, evt)])),
      },
    },
    // Für /api/admin/overview: Ergebniszeilen an/aus
    overviewFields: () => ({ chat_results: chatResultList() }),
  };
}

module.exports = { createPredictionsModule, CHAT_RESULT_LINES };
