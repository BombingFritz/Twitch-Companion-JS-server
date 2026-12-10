// Modul Chat-Brücke für lokale Verbraucher (Spec docs/specs/chat-bruecke.md, ADR 0025). Umgezogen nach ADR 0027, Schritt 4.
// Teil A (#74): Verbraucher melden Befehle oder Präfixe an, bekommen passende Chat-Nachrichten als Ereignis und senden über den Server.
// Teil B (#79): aktive Chatter und Kategorie. Teil C: Endstand einer Abstimmung (kommt als 'poll.result' von modules/predictions).
// Teil D (#80): eingehender Raid. Dazu 'privacy' bei !privat. Die reine Logik steht in lib/chat-bridge.js.
'use strict';
const express = require('express');
const chatBridge = require('../../lib/chat-bridge');
const { createSsePinger, writeSse } = require('../../lib/sse');

const CHAT_BRIDGE_STREAM_PATH = '/api/chat/stream';
const CHAT_BRIDGE_SEND_PATH = '/api/chat/send';
const CHAT_BRIDGE_MIN_GAP_MS = 1000;              // je Funktion höchstens eine Nachricht je Sekunde
const CHAT_BRIDGE_PING_MS = 30 * 1000;            // Lebenszeichen auf dem Ereignisstrom
const CHAT_BRIDGE_JSON_LIMIT = '2kb';             // eine Chat-Nachricht hat höchstens 500 Zeichen
// Aktive Chatter und Kategorie für lokale Verbraucher (Teil B, Issue #79)
const CHAT_ACTIVE_PATH = '/api/chat/active';
const CHAT_ACTIVE_WINDOW_MS = 60 * 60 * 1000;     // wer in dieser Zeit geschrieben hat, zählt als aktiv
const CHAT_ACTIVE_MAX = 2000;                     // Obergrenze der Liste im Arbeitsspeicher
const CHANNEL_INFO_PATH = '/api/twitch/channel';
const LOCAL_ONLY = 'Nur für lokale Aufrufe über localhost oder 127.0.0.1';

// Chat-Funktionen, die Verbraucher über POST /api/chat/send nutzen dürfen (Absender je Funktion; rimworld: Bot, Nutzer, 20.11.2026)
const CHAT_BRIDGE_FEATURES = {
  rimworld: { name: 'RimWorld', sender: 'bot', logPrefix: '[RimWorld] ' },
  coinflip: { name: 'CoinFlip', logPrefix: '[CoinFlip] ' },
};

// ctx: state (core/state.js: isPrivateUser, Kategorie, live), isLocalWidgetRequest, version (APP_VERSION für 'hello'),
//      loadTokens, loadBotConfig (core/auth.js), sendChat, senderOf (core/chat.js),
//      excludedChatters (Logins, die nicht als Chatter zählen), isCountedChatter(evt) (Regel der Statistik, ADR 0019),
//      serverCommands() (Chat-Befehle von server.js und den Modulen: gehen nicht an Verbraucher)
function createChatBridgeModule(ctx) {
  const clients = [];               // {res, client, commands, prefixes, connectedAt}
  const pinger = createSsePinger({ targets: () => clients.map(c => c.res), intervalMs: CHAT_BRIDGE_PING_MS });   // start()/stop()
  const lastSend = new Map();       // feature -> Zeitpunkt des letzten Versands
  const featureKeys = Object.keys(CHAT_BRIDGE_FEATURES);

  function excludedLogins() {
    const bot = ctx.loadBotConfig();
    return [...ctx.excludedChatters, ...(bot && bot.bot_login ? [String(bot.bot_login).toLowerCase()] : [])];
  }

  function writeEvent(client, event, data) {
    try { writeSse(client.res, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* Verbindung schon zu; close räumt auf */ }
  }

  function forwardChat(evt) {
    if (!clients.length) return;
    if (!chatBridge.isForwardable(evt, { excludedLogins: excludedLogins(), serverCommands: ctx.serverCommands() })) return;
    let payload = null;
    for (const client of clients) {
      if (!chatBridge.matches(client, evt.message.text)) continue;
      payload = payload || chatBridge.chatEvent(evt, { isPrivate: ctx.state.isPrivateUser });
      writeEvent(client, 'chat', payload);
    }
  }

  // Teil B: wer im eigenen Kanal schreibt (ohne Broadcaster, Bots, fremden geteilten Chat, !privat), für Coins in der RimWorld-Mod
  const activeChatters = chatBridge.createActiveChatters({ windowMs: CHAT_ACTIVE_WINDOW_MS, max: CHAT_ACTIVE_MAX });

  function noteActiveChatter(evt) {
    if (!ctx.isCountedChatter(evt)) return;
    if (excludedLogins().includes(String(evt.chatter_user_login || '').toLowerCase())) return;
    if (ctx.state.isPrivateUser(String(evt.chatter_user_id))) return;
    activeChatters.note(evt);
  }

  function notifyPrivacyChange(userId, userLogin, isPrivate) {
    if (isPrivate) activeChatters.remove(userId);   // Teil B: fällt sofort aus der Liste der aktiven Chatter
    const data = { userId: String(userId), userLogin: userLogin || null, private: Boolean(isPrivate), at: new Date().toISOString() };
    for (const client of clients) writeEvent(client, 'privacy', data);
  }

  // Teil D (#80): eingehender Raid an alle verbundenen Verbraucher; doppelte Zustellung filtert core/eventsub.js vorher (ADR 0009).
  // Das Abo channel.raid meldet die Raid-Begrüßung an; ausgehende Raids gehen nicht an Verbraucher.
  function notifyRaid(evt, msg) {
    if (evt.from_broadcaster_user_id === ctx.loadTokens()?.broadcaster_id) return;
    if (!clients.length) return;
    const data = chatBridge.raidEvent(evt, msg.metadata.message_id);
    for (const client of clients) writeEvent(client, 'raid', data);
    console.log(`[Chat-Brücke] Raid von @${data.fromLogin} an ${clients.length} Verbraucher gemeldet`);
  }

  // Teil C: Endstand einer Abstimmung im Auftrag eines Verbrauchers, an dessen Verbindungen
  function deliverPollResult({ client, status, data }) {
    const targets = clients.filter(c => c.client === client);
    for (const target of targets) writeEvent(target, 'poll_result', data);
    console.log(targets.length
      ? `[Abstimmung] Ergebnis an ${client} gemeldet (${status})`
      : `[Abstimmung] Ergebnis für ${client} verworfen: nicht verbunden (${status})`);
  }

  function widgetRoutes(app) {
    app.get(CHAT_ACTIVE_PATH, (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, CHAT_ACTIVE_PATH)) return res.status(403).json({ error: LOCAL_ONLY });
      res.json(activeChatters.snapshot());
    });

    app.get(CHANNEL_INFO_PATH, (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, CHANNEL_INFO_PATH)) return res.status(403).json({ error: LOCAL_ONLY });
      const s = ctx.state;
      res.json({ category: s.category(), categoryChangedAt: s.categoryChangedAt(), live: s.isLive(), updatedAt: s.categoryConfirmedAt() });
    });

    app.get(CHAT_BRIDGE_STREAM_PATH, (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, CHAT_BRIDGE_STREAM_PATH)) {
        return res.status(403).json({ error: LOCAL_ONLY });
      }
      const sub = chatBridge.parseSubscription(req.query);
      if (sub.error) return res.status(400).json({ error: sub.error });
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'Connection': 'keep-alive' });
      res.write('retry: 5000\n\n');
      const client = { res, ...sub, connectedAt: Date.now() };
      const bot = ctx.loadBotConfig();
      writeEvent(client, 'hello', { server: 'twitch-companion-js-server', version: ctx.version, client: sub.client, commands: sub.commands, prefixes: sub.prefixes, botLogin: bot ? bot.bot_login : null });
      clients.push(client);
      console.log(`[Chat-Brücke] ${sub.client} verbunden (${[...sub.commands, ...sub.prefixes.map(p => `${p}…`)].join(', ')}; verbunden: ${clients.length})`);
      req.on('close', () => {
        const i = clients.indexOf(client);
        if (i >= 0) clients.splice(i, 1);
        console.log(`[Chat-Brücke] ${sub.client} getrennt (verbunden: ${clients.length})`);
      });
    });

    app.post(CHAT_BRIDGE_SEND_PATH, express.json({ limit: CHAT_BRIDGE_JSON_LIMIT }), async (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, CHAT_BRIDGE_SEND_PATH)) {
        return res.status(403).json({ ok: false, sent: false, error: LOCAL_ONLY });
      }
      if (!req.is('application/json')) return res.status(415).json({ ok: false, sent: false, error: 'Content-Type application/json erwartet' });
      const { feature, message } = req.body || {};
      if (typeof feature !== 'string' || !featureKeys.includes(feature)) return res.status(400).json({ ok: false, sent: false, error: `feature muss eine von ${featureKeys.join(', ')} sein` });
      const text = typeof message === 'string' ? message.trim() : '';
      if (!text) return res.status(400).json({ ok: false, sent: false, error: 'message fehlt oder ist leer' });
      if (!ctx.loadTokens()) return res.status(503).json({ ok: false, sent: false, error: 'Broadcaster nicht angemeldet' });
      const since = Date.now() - (lastSend.get(feature) || 0);
      if (since < CHAT_BRIDGE_MIN_GAP_MS) {
        return res.status(429).json({ ok: false, sent: false, error: 'zu schnell, höchstens eine Nachricht je Sekunde', retryAfterMs: CHAT_BRIDGE_MIN_GAP_MS - since });
      }
      lastSend.set(feature, Date.now());
      const sender = ctx.senderOf(feature) === 'bot' && ctx.loadBotConfig() ? 'bot' : 'broadcaster';
      const sent = await ctx.sendChat(text, null, feature);
      res.json({ ok: true, sent: Boolean(sent), sender });
    });
  }

  return {
    name: 'chat-bridge',
    role: 'basis',   // Weg für Programme außerhalb des Servers (Mod, Widgets); immer geladen (Issue #157)
    chatFeatures: CHAT_BRIDGE_FEATURES,
    routes: { widget: widgetRoutes },
    quiet: { paths: [CHAT_ACTIVE_PATH, CHANNEL_INFO_PATH] },   // Widgets fragen im Takt ab: erfolgreiche Abrufe nur mit "http debug on" im Protokoll
    on: {
      'privacy.changed': ({ userId, login, on }) => notifyPrivacyChange(userId, login, on),   // Verbraucher löschen ggf. gespeicherte Daten
      'poll.result': deliverPollResult,
    },
    eventsub: {
      on: {
        // vor der Raid-Begrüßung: sofort, die Begrüßung wartet womöglich in der Warteschlange
        'channel.raid': notifyRaid,
        // vor den übrigen Empfängern, damit Verbraucher nicht auf die Chat-Befehle warten
        'channel.chat.message': evt => { forwardChat(evt); noteActiveChatter(evt); },
      },
    },
    // Wer gerade verbunden ist, für das Licht in der Webkonsole (Name und Version folgen mit #70)
    // Lebenszeichen auf allen Verbindungen; stop() beendet sie (ADR 0027, Abschnitt 7)
    start: () => pinger.start(),
    stop: () => pinger.stop(),
    overviewFields: () => ({ chat_bridge: { clients: clients.map(c => ({ client: c.client, connectedAt: new Date(c.connectedAt).toISOString() })) } }),
  };
}

module.exports = { createChatBridgeModule };
