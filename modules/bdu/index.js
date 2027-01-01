// Modul BdU-Chat (!BdU, ADR 0014, ADR 0017, docs/specs/bdu-chat.md); umgezogen nach ADR 0027, Schritt 4.
// Der Server erkennt "!BdU …", prüft Limits und Funkstille und postet die Antwort.
// Die Antwort selbst erzeugt das Enigma-Widget mit seiner KI und seinem Kontext.
'use strict';
const express = require('express');
const { createSsePinger, writeSse } = require('../../lib/sse');

const BDU_COMMAND = '!bdu';
const BDU_MAX_INPUT_CHARS = 200;                  // Text nach "!BdU" wird darauf gekürzt
const BDU_GLOBAL_COOLDOWN_MS = 3 * 60 * 1000;     // höchstens eine angenommene Anfrage je 3 Minuten
const BDU_USER_WINDOW_MS = 30 * 60 * 1000;        // je Nutzer ...
const BDU_USER_MAX = 3;                           // ... höchstens 3 angenommene Anfragen in 30 Minuten
const BDU_WARNING_COOLDOWN_MS = 10 * 60 * 1000;   // Warnung bei Limit-Verstoß höchstens einmal je 10 Minuten
const BDU_ANSWER_TIMEOUT_MS = 120 * 1000;         // Widget hält Anfragen bis 60 s für den Kaleu zurück
const BDU_SILENCE_MS = 30 * 60 * 1000;            // Funkstille nach erschöpftem KI-Kontingent (Minutenlimit)
const BDU_DAILY_LIMIT = 60;                       // angenommene Chat-Anfragen je Kalendertag (0 = keine Grenze)
const BDU_SSE_PING_MS = 30 * 1000;                // Lebenszeichen auf der Events-Verbindung
const BDU_ANSWER_JSON_LIMIT = '16kb';
const BDU_REPLY_PREFIX = 'FT vom BdU: ';         // nur wenn der Broadcaster sendet; DerBdu postet die Antwort ohne Präfix (ADR 0017)
const BDU_WARNING_TEXT = 'Funkverkehr einschränken, Feind peilt ein!';
// Fehler des Widgets oder keine Antwort binnen BDU_ANSWER_TIMEOUT_MS (Issue #99): Störungsmeldung, Anfrage nicht anrechnen
const BDU_ERROR_TEXT = 'Funkspruch nicht durchgekommen, Störung im Äther. Später erneut funken!';
const BDU_ERROR_NOTICE_COOLDOWN_MS = 2 * 60 * 1000;   // Störungsmeldung höchstens einmal je 2 Minuten (gestörte KI, viele Versuche)
const LOCAL_ONLY = 'Nur für lokale Aufrufe über localhost oder 127.0.0.1';

function formatClock(ts) {
  return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

// ctx: state (core/state.js, Modul-Schalter 'bdu'), sendChat (core/chat.js: sendChatMessage(text, replyTo, feature, opts)),
//      stats (core/stats.js: count), isLocalWidgetRequest
function createBduModule(ctx) {
  const KEY = 'bdu';                      // Schlüssel des Modul-Schalters und Chat-Funktion für den Absender
  const clients = [];                     // offene Events-Verbindungen der Widgets (zuletzt verbundenes erhält Anfragen)
  const pinger = createSsePinger({ targets: () => clients.map(c => c.res), intervalMs: BDU_SSE_PING_MS });   // start()/stop()
  const pending = new Map();              // id -> { messageId, userLogin, userKey, acceptedAt, prevLastAcceptedAt, dailyKey, timer }
  const acceptedByUser = new Map();       // user_id -> [Zeitpunkte angenommener Anfragen]
  let lastAcceptedAt = 0;
  let lastWarningAt = 0;
  let lastErrorNoticeAt = 0;
  let silenceUntil = 0;                   // 0 = keine Funkstille, Infinity = bis Streamstart
  let silenceEndedAt = 0;                 // Ende der letzten Funkstille (für Verlängerung ohne neue Ansage)
  let dailyKey = '';
  let dailyCount = 0;
  let requestCounter = 0;

  function isSilenceActive(now = Date.now()) {
    if (!silenceUntil) return false;
    if (now < silenceUntil) return true;
    silenceEndedAt = silenceUntil;
    silenceUntil = 0;
    console.log('[BdU] Funkstille beendet – Chat-Anfragen werden wieder angenommen');
    return false;
  }

  function dailyLimitReached(now = Date.now()) {
    if (!BDU_DAILY_LIMIT) return false;
    const key = new Date(now).toDateString();
    if (key !== dailyKey) { dailyKey = key; dailyCount = 0; }
    return dailyCount >= BDU_DAILY_LIMIT;
  }

  // Postet eine BdU-Nachricht (über den Bot, wenn eingerichtet; ADR 0017), optional als Antwort auf eine Chat-Nachricht.
  // broadcasterPrefix (z. B. "FT vom BdU: ") steht nur davor, wenn der Broadcaster sendet; DerBdu braucht keine Absenderangabe.
  async function sendMessage(text, replyToMessageId, broadcasterPrefix = '') {
    return ctx.sendChat(text, replyToMessageId || null, KEY, { broadcasterPrefix });
  }

  function dropPending() {
    for (const [id, p] of pending) { clearTimeout(p.timer); pending.delete(id); }
  }

  // Funkstille nach erschöpftem KI-Kontingent. Betrifft nur den Chat.
  function startSilence(errorText) {
    const now = Date.now();
    const daily = /per ?day|perday|daily|täglich/i.test(errorText);
    const until = daily ? Infinity : now + BDU_SILENCE_MS;
    const wasActive = isSilenceActive(now);
    // Direkt nach einer abgelaufenen Funkstille erneut ausgelöst: still verlängern, keine zweite Ansage
    const extendQuietly = wasActive || (silenceEndedAt && now - silenceEndedAt < BDU_SILENCE_MS);
    silenceUntil = Math.max(silenceUntil || 0, until);
    // Offene Anfragen verfallen
    dropPending();
    console.log(`[BdU] KI-Kontingent erschöpft (${daily ? 'Tageslimit' : 'Minutenlimit'}) – Funkstille ${daily ? 'bis zum nächsten Streamstart' : 'bis ' + formatClock(silenceUntil)}. Meldung: ${errorText || '-'}`);
    if (extendQuietly) {
      console.log('[BdU] Funkstille verlängert, keine erneute Ansage im Chat');
      return;
    }
    const text = daily
      ? 'BdU befiehlt Funkstille bis auf Weiteres – Meldungen werden nicht beantwortet.'
      : `BdU befiehlt Funkstille bis ${formatClock(silenceUntil)} Uhr – Meldungen werden nicht beantwortet.`;
    sendMessage(text);
  }

  // Anfrage gescheitert (Fehler des Widgets oder keine Antwort, Issue #99): nicht anrechnen, also globales Limit,
  // Nutzerlimit und Tageszähler zurücknehmen, und höchstens alle BDU_ERROR_NOTICE_COOLDOWN_MS eine Störungsmeldung posten.
  function failRequest(entry) {
    const times = acceptedByUser.get(entry.userKey);
    if (times) {
      const i = times.indexOf(entry.acceptedAt);
      if (i >= 0) times.splice(i, 1);
      if (!times.length) acceptedByUser.delete(entry.userKey);
    }
    if (lastAcceptedAt === entry.acceptedAt) lastAcceptedAt = entry.prevLastAcceptedAt;   // nur, wenn seitdem keine andere angenommen wurde
    if (dailyKey === entry.dailyKey && dailyCount > 0) dailyCount--;
    const now = Date.now();
    if (isSilenceActive(now)) {
      console.log(`[BdU] Anfrage von @${entry.userLogin} nicht angerechnet; keine Störungsmeldung während der Funkstille`);
      return;
    }
    if (now - lastErrorNoticeAt < BDU_ERROR_NOTICE_COOLDOWN_MS) {
      console.log(`[BdU] Anfrage von @${entry.userLogin} nicht angerechnet; keine Störungsmeldung (letzte vor ${Math.round((now - lastErrorNoticeAt) / 1000)} s)`);
      return;
    }
    lastErrorNoticeAt = now;
    console.log(`[BdU] Anfrage von @${entry.userLogin} nicht angerechnet; Störungsmeldung gepostet`);
    sendMessage(BDU_ERROR_TEXT, entry.messageId);
  }

  // Erkennt "!BdU <Text>" und reicht angenommene Anfragen an das Enigma-Widget weiter.
  // Limits gelten für alle Nutzer, ausdrücklich ohne Ausnahme für Mods und Broadcaster (ADR 0014).
  // Der Modul-Host erkennt den Befehl am ersten Wort; hier gilt zusätzlich die alte Regel (genau "!bdu" oder "!bdu " am Anfang).
  function handleCommand(evt) {
    const raw = (evt.message?.text || '').trim();
    const lower = raw.toLowerCase();
    if (!(lower === BDU_COMMAND || lower.startsWith(BDU_COMMAND + ' '))) return;

    // Shared Chat: Nachrichten aus fremden Kanälen ignorieren
    if (evt.source_broadcaster_user_id && evt.source_broadcaster_user_id !== evt.broadcaster_user_id) return;

    const text = raw.slice(BDU_COMMAND.length).trim().slice(0, BDU_MAX_INPUT_CHARS);
    if (!text) return;

    const login = evt.chatter_user_login || evt.chatter_user_name || 'unbekannt';
    const now = Date.now();

    // 0. Modul per Konsole deaktiviert: still ignorieren, nichts zählen
    if (!ctx.state.isEnabled(KEY)) {
      console.log(`[BdU] !BdU von @${login} ignoriert – BdU-Chat deaktiviert`);
      return;
    }
    // 1. Kein Widget verbunden: still ignorieren, nichts zählen
    if (clients.length === 0) {
      console.log(`[BdU] !BdU von @${login} ignoriert – kein Enigma-Widget verbunden`);
      return;
    }
    // 2. Funkstille
    if (isSilenceActive(now)) {
      console.log(`[BdU] !BdU von @${login} ignoriert – Funkstille`);
      return;
    }
    // 3. Tagesobergrenze
    if (dailyLimitReached(now)) {
      console.log(`[BdU] !BdU von @${login} ignoriert – Tagesobergrenze (${BDU_DAILY_LIMIT}) erreicht`);
      return;
    }
    // 4./5. Globales Limit und Nutzerlimit
    const userKey = evt.chatter_user_id || login;
    // Abgelaufene Zeitpunkte aller Nutzer entfernen und leere Einträge löschen, sonst wächst die Liste mit jedem Zuschauer
    for (const [key, times] of acceptedByUser) {
      const kept = times.filter(t => now - t < BDU_USER_WINDOW_MS);
      if (kept.length) acceptedByUser.set(key, kept); else acceptedByUser.delete(key);
    }
    const recent = acceptedByUser.get(userKey) || [];
    const globalBlocked = now - lastAcceptedAt < BDU_GLOBAL_COOLDOWN_MS;
    const userBlocked = recent.length >= BDU_USER_MAX;
    if (globalBlocked || userBlocked) {
      const reason = globalBlocked
        ? `globales Limit (noch ${Math.ceil((BDU_GLOBAL_COOLDOWN_MS - (now - lastAcceptedAt)) / 1000)} s)`
        : `Nutzerlimit (${BDU_USER_MAX} in ${BDU_USER_WINDOW_MS / 60000} min)`;
      if (now - lastWarningAt >= BDU_WARNING_COOLDOWN_MS) {
        lastWarningAt = now;
        console.log(`[BdU] !BdU von @${login} abgelehnt – ${reason}, Warnung gepostet`);
        sendMessage(BDU_WARNING_TEXT, evt.message_id);
      } else {
        console.log(`[BdU] !BdU von @${login} abgelehnt – ${reason}, keine Warnung (letzte vor ${Math.round((now - lastWarningAt) / 1000)} s)`);
      }
      return;
    }

    // 6. Annehmen: zählt sofort; scheitert die KI, nimmt failRequest die Zählung zurück (Issue #99)
    const prevLastAcceptedAt = lastAcceptedAt;
    lastAcceptedAt = now;
    recent.push(now);
    acceptedByUser.set(userKey, recent);
    dailyCount++;
    const id = `bdu-${now}-${++requestCounter}`;
    const entry = { messageId: evt.message_id, userLogin: login, userKey, acceptedAt: now, prevLastAcceptedAt, dailyKey };
    entry.timer = setTimeout(() => {
      if (pending.get(id) !== entry) return;
      pending.delete(id);
      console.log(`[BdU] Keine Antwort des Widgets binnen ${BDU_ANSWER_TIMEOUT_MS / 1000} s – Anfrage von @${login} verworfen`);
      failRequest(entry);
    }, BDU_ANSWER_TIMEOUT_MS);
    pending.set(id, entry);
    const client = clients[clients.length - 1];
    writeSse(client.res, `event: request\ndata: ${JSON.stringify({ id, text })}\n\n`);   // nicht auf eine schon beendete Verbindung (stop())
    console.log(`[BdU] !BdU von @${login} angenommen (${id}, heute ${dailyCount}${BDU_DAILY_LIMIT ? '/' + BDU_DAILY_LIMIT : ''}): ${text}`);
  }

  function printStatus() {
    const now = Date.now();
    const silence = isSilenceActive(now)
      ? (silenceUntil === Infinity ? 'bis Streamstart' : `bis ${formatClock(silenceUntil)}`)
      : 'nein';
    const nextFree = Math.max(0, Math.ceil((BDU_GLOBAL_COOLDOWN_MS - (now - lastAcceptedAt)) / 1000));
    dailyLimitReached(now);
    console.log(`[BdU] Modul: ${ctx.state.stateLabel(KEY)}`);
    console.log(`[BdU] Widget verbunden: ${clients.length > 0 ? 'ja (' + clients.length + ')' : 'nein'} | Funkstille: ${silence} | offene Anfragen: ${pending.size} | heute angenommen: ${dailyCount}${BDU_DAILY_LIMIT ? '/' + BDU_DAILY_LIMIT : ''} | nächste Annahme frühestens in ${nextFree} s`);
  }

  // Enigma-Widget: Events-Verbindung für Anfragen und Antwort auf eine Anfrage; nur lokal (Herkunft null oder ohne)
  function widgetRoutes(app) {
    app.get('/api/bdu/stream', (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, '/api/bdu/stream')) {
        return res.status(403).json({ error: LOCAL_ONLY });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'Connection': 'keep-alive'
      });
      res.write('retry: 5000\n\n');
      res.write(`event: hello\ndata: ${JSON.stringify({ server: 'twitch-companion-js-server', bduChat: true })}\n\n`);
      const client = { res, connectedAt: Date.now(), origin: req.headers.origin || '-' };
      clients.push(client);
      console.log(`[BdU] Enigma-Widget verbunden (Herkunft: ${client.origin}, verbunden: ${clients.length})`);
      req.on('close', () => {
        const i = clients.indexOf(client);
        if (i >= 0) clients.splice(i, 1);
        console.log(`[BdU] Enigma-Widget getrennt (verbunden: ${clients.length})`);
      });
    });

    app.post('/api/bdu/answer', express.json({ limit: BDU_ANSWER_JSON_LIMIT }), async (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, '/api/bdu/answer')) {
        return res.status(403).json({ error: LOCAL_ONLY });
      }
      const { id, status, text, error } = req.body || {};
      const entry = pending.get(id);
      if (!entry) {
        console.log(`[BdU] Antwort zu unbekannter oder abgelaufener Anfrage ${id} verworfen`);
        return res.status(404).json({ ok: false, error: 'Anfrage unbekannt oder abgelaufen' });
      }
      pending.delete(id);
      clearTimeout(entry.timer);

      if (status === 'ok' && typeof text === 'string' && text.trim()) {
        await sendMessage(text.trim(), entry.messageId, BDU_REPLY_PREFIX);
        ctx.stats.count('enigma_answers');
        console.log(`[BdU] Antwort an @${entry.userLogin} gepostet (${Math.round((Date.now() - entry.acceptedAt) / 1000)} s nach Annahme)`);
        return res.json({ ok: true });
      }
      if (status === 'quota') {
        startSilence(String(error || ''));
        return res.json({ ok: true, silenceUntil });
      }
      console.log(`[BdU] Widget meldet Fehler zur Anfrage von @${entry.userLogin}: ${error || status || 'unbekannt'}`);
      failRequest(entry);
      res.json({ ok: true });
    });
  }

  function handleConsole(parts) {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'show') {
      printStatus();
      return;
    }
    if (sub === 'silence' && (parts[2] || '').toLowerCase() === 'off') {
      silenceUntil = 0;
      silenceEndedAt = 0;
      console.log('[BdU] Funkstille aufgehoben');
      return;
    }
    if (sub === 'activate') {
      ctx.state.switchModule(KEY, true);
      return;
    }
    if (sub === 'deactivate') {
      ctx.state.switchModule(KEY, false);
      return;
    }
    console.log('Nutzung: bdu show | bdu silence off | bdu activate | bdu deactivate');
  }

  return {
    name: 'bdu',
    switchable: { name: 'BdU-Chat' },   // ausgeschaltet: !BdU wird ignoriert, offene Anfragen verfallen (Spec bdu-chat.md)
    chatFeatures: { [KEY]: { name: 'BdU-Chat', sender: 'bot', logPrefix: '[BdU] ' } },   // Vorgabe Bot (ADR 0017)
    routes: { widget: widgetRoutes },
    consoleCommands: [{
      name: 'bdu',
      help: [
        ' bdu show                   - BdU-Chat: Widget-Verbindung, Funkstille, Limits anzeigen',
        ' bdu silence off            - BdU-Chat: Funkstille sofort aufheben',
        ' bdu activate|deactivate    - BdU-Chat ein- bzw. ausschalten (bleibt nach Neustart)',
      ],
      handle: handleConsole,
    }],
    chatCommands: [{ name: BDU_COMMAND, handle: evt => handleCommand(evt) }],
    on: {
      'module.switched': ({ key, on, changed }) => {
        if (key === KEY && !on && changed && pending.size) {
          // Antworten auf bereits weitergereichte Anfragen nicht mehr posten
          dropPending();
          console.log('[BdU] Offene Anfragen verworfen');
        }
      },
    },
    eventsub: {
      on: {
        // Funkstille wegen Tageskontingent endet mit dem nächsten Streamstart
        'stream.online': () => {
          if (silenceUntil === Infinity) {
            silenceUntil = 0;
            console.log('[BdU] Stream gestartet – Funkstille (Tageskontingent) aufgehoben');
          }
        },
      },
    },
    // Zeile der Startanzeige (Haken startLines, core/start.js)
    startLines: () => [`BdU-Chat: ${ctx.state.stateLabel(KEY)}`],
    // Für /status und die Webkonsole (Felder bdu_widget_connected, bdu_silence_until; Spec bdu-chat.md).
    // isSilenceActive() räumt eine abgelaufene Funkstille ab, sonst stünde dort die alte Uhrzeit (K9).
    // Lebenszeichen auf allen Widget-Verbindungen; stop() beendet sie und verwirft offene Anfragen (ADR 0027, Abschnitt 7).
    // Die Liste wird gleich geleert: Sonst nähme !BdU bis zum Schließen noch Anfragen an und startete deren Frist (120 s).
    start: () => pinger.start(),
    stop: () => { pinger.stop(); clients.length = 0; dropPending(); },
    statusFields: () => ({
      bdu_widget_connected: clients.length > 0,
      bdu_silence_until: isSilenceActive() ? (silenceUntil === Infinity ? 'bis Streamstart' : new Date(silenceUntil).toISOString()) : null,
    }),
  };
}

// Logzeile mit dem Fragetext eines Zuschauers: Im gespeicherten Log entfällt der Text bei !privat (core/stream-log.js)
const BDU_QUESTION_LOG = /(?<head>\[BdU\] !BdU von @(?<login>\S+) angenommen \([^)]*\): )(?<text>.*)/;

module.exports = { createBduModule, BDU_COMMAND, BDU_QUESTION_LOG };
