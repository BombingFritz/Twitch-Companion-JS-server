// Kern: EventSub-Verbindung (ADR 0007, ADR 0027 Schritt 3d, erster Teil). Verbindung, Keepalive, Wiederverbindung,
// Entdopplung und Verteiler nach Ereignistyp. Welche Abos es gibt und wer auf welches Ereignis reagiert, melden
// server.js und später die Module an; der Kern kennt keine Funktion selbst.
//
// Regeln aus BUGS.md, die hier gelten:
// - Neue WebSockets nur über connect(): Nur das Ende der aktiven Verbindung löst einen Neuaufbau aus.
// - Bei session_reconnect bleibt die alte Verbindung offen, bis die neue ihr session_welcome hat.
'use strict';

// ctx: config (EVENTSUB_WS_URL, EVENTSUB_RECONNECT_DELAY_MS, EVENTSUB_KEEPALIVE_DEFAULT_S, EVENTSUB_KEEPALIVE_GRACE_MS,
//      EVENT_MESSAGE_ID_TTL_MS), WebSocket (Klasse aus 'ws'), twitchApi, getValidAccessToken,
//      onMessageTime(twitchIso, receivedAt) (optional: Twitch-Zeit jeder Nachricht, core/clock.js)
function createEventSub(ctx) {
  const c = ctx.config;
  const WebSocket = ctx.WebSocket;
  const welcomeSteps = [];         // { owner, run(sessionId) } in der Reihenfolge der Anmeldung
  const handlers = new Map();      // Ereignistyp -> [{ owner, fn(event, msg) }]
  const seenMessageIds = new Map();   // message_id -> Zeitstempel
  let activeWs = null;             // aktive Verbindung (die, deren Ende einen Neuaufbau auslöst)
  let reconnectTimer = null;       // geplanter Neuaufbau nach Verbindungsende

  // Nach jedem frischen session_welcome (nicht nach einem Reconnect), nacheinander: Abos, dann Ausgangsstände
  function afterWelcome(owner, run) {
    welcomeSteps.push({ owner, run });
  }

  // Empfänger je Ereignistyp; mehrere je Typ laufen nacheinander in der Reihenfolge der Anmeldung
  function on(type, owner, fn) {
    if (!handlers.has(type)) handlers.set(type, []);
    handlers.get(type).push({ owner, fn });
  }

  // EventSub-Abo über die gemeinsame Twitch-API (Drosselung, Token; ADR 0024)
  async function createSubscription(sessionId, type, version, condition) {
    await ctx.getValidAccessToken();
    return ctx.twitchApi.post('/eventsub/subscriptions',
      { type, version, condition, transport: { method: 'websocket', session_id: sessionId } },
      { headers: { 'Content-Type': 'application/json' } });
  }

  // Twitch kann dieselbe Benachrichtigung erneut zustellen (z. B. rund um Reconnects).
  // Jede Nachricht trägt eine eindeutige metadata.message_id.
  function isDuplicateMessage(messageId) {
    if (!messageId) return false;
    const cutoff = Date.now() - c.EVENT_MESSAGE_ID_TTL_MS;
    for (const [id, ts] of seenMessageIds) if (ts < cutoff) seenMessageIds.delete(id);
    if (seenMessageIds.has(messageId)) return true;
    seenMessageIds.set(messageId, Date.now());
    return false;
  }

  // Ein Fehler eines Empfängers oder Schritts hält die folgenden nicht auf (wie im Ereignisbus, core/events.js).
  // Bis Schritt 3d brach er die restlichen Empfänger derselben Nachricht bzw. die restlichen Abos ab.
  // Endet fn synchron, endet auch runIsolated synchron und gibt nichts zurück; nur wenn fn ein Promise liefert,
  // gibt runIsolated eines zurück. So bleibt die Reihenfolge wie vor dem Umbau (Befund B1, Abschlussreview ADR 0027).
  function runIsolated(owner, what, fn) {
    const fail = err => {
      let text;
      if (err && err.message !== undefined) text = err.message;
      else if (err && typeof err === 'object') { try { text = JSON.stringify(err); } catch { text = String(err); } }
      else text = String(err);
      console.error(`[EventSub] ${owner || '?'}: Fehler ${what}: ${text}`);
    };
    let result;
    try {
      result = fn();
    } catch (err) {
      fail(err);
      return undefined;
    }
    if (result && typeof result.then === 'function') return Promise.resolve(result).then(undefined, fail);
    return undefined;
  }

  // Empfänger einer Nachricht laufen nacheinander. Gewartet wird nur auf einen Empfänger, der ein Promise liefert.
  // Synchrone Empfänger laufen ohne Unterbrechung hintereinander, eine im selben Takt eintreffende Nachricht kann
  // also nicht zwischen sie geraten (B1). Beispiel: Ein eingehender Raid wird gezählt, bevor ein direkt folgender
  // ausgehender Raid die Stream-Erfassung schließt. Eine Warteschlange für ganze Nachrichten gibt es weiterhin nicht
  // (Entscheidung des Nutzers vom 29.11.2026, docs/ARCHITEKTUR.md, „Twitch und EventSub“).
  async function dispatch(msg) {
    const subType = msg.metadata.subscription_type;
    if (isDuplicateMessage(msg.metadata.message_id)) {
      console.log(`Doppelt zugestellte EventSub-Nachricht ignoriert (${subType}, ID: ${msg.metadata.message_id})`);
      return;
    }
    for (const h of handlers.get(subType) || []) {
      const pending = runIsolated(h.owner, `bei ${subType}`, () => h.fn(msg.payload.event, msg));
      if (pending) await pending;
    }
  }

  // Baut eine EventSub-Verbindung auf.
  // - Ohne URL: frische Verbindung, nach session_welcome laufen alle angemeldeten Schritte (Abos, Ausgangsstände).
  // - Mit reconnectUrl (aus session_reconnect): Twitch überträgt die bestehenden
  //   Subscriptions selbst auf die neue Session. Die alte Verbindung bleibt aktiv, bis die
  //   neue ihr session_welcome erhalten hat, und wird erst dann geschlossen. Ihr
  //   close-Ereignis löst dann keinen zusätzlichen Neuaufbau aus.
  function connect(reconnectUrl = null) {
    const isReconnect = Boolean(reconnectUrl);
    const ws = new WebSocket(isReconnect ? reconnectUrl : c.EVENTSUB_WS_URL);

    if (!isReconnect) {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      activeWs = ws;
    }

    // Keepalive: Twitch schickt spätestens alle keepalive_timeout_seconds eine Nachricht
    // (Ereignis oder session_keepalive). Bleibt jede Nachricht aus, ist die Verbindung still
    // abgebrochen (ohne close). Dann wird sie hart getrennt; das close-Ereignis löst für die
    // aktive Verbindung den üblichen Neuaufbau aus.
    let keepaliveTimer = null;
    let keepaliveTimeoutMs = null;   // erst nach session_welcome bekannt
    function armKeepalive() {
      if (keepaliveTimeoutMs === null) return;
      clearTimeout(keepaliveTimer);
      keepaliveTimer = setTimeout(() => {
        const seconds = Math.round(keepaliveTimeoutMs / 1000);
        if (ws === activeWs) {
          console.warn(`EventSub: seit ${seconds} s keine Nachricht (weder Ereignis noch Keepalive) – Verbindung gilt als abgebrochen und wird neu aufgebaut`);
        } else {
          console.warn(`EventSub: nicht aktive Verbindung seit ${seconds} s ohne Nachricht – wird geschlossen`);
        }
        ws.terminate();
      }, keepaliveTimeoutMs);
    }

    ws.on('message', async (data) => {
      const receivedAt = Date.now();   // vor dem Auswerten, für den Zeitversatz
      const msg = JSON.parse(data);
      const msgType = msg.metadata.message_type;
      if (ctx.onMessageTime && msg.metadata.message_timestamp) ctx.onMessageTime(msg.metadata.message_timestamp, receivedAt);

      if (msgType === 'session_welcome') {
        const keepaliveSeconds = msg.payload.session.keepalive_timeout_seconds || c.EVENTSUB_KEEPALIVE_DEFAULT_S;
        keepaliveTimeoutMs = keepaliveSeconds * 1000 + c.EVENTSUB_KEEPALIVE_GRACE_MS;
      }
      armKeepalive();   // jede Nachricht zählt als Lebenszeichen

      if (msgType === 'session_welcome') {
        const sessionId = msg.payload.session.id;

        if (isReconnect) {
          const oldWs = activeWs;
          activeWs = ws;
          console.log('EventSub-Reconnect abgeschlossen, Session:', sessionId, '– Subscriptions von Twitch übernommen');
          if (oldWs && oldWs !== ws) oldWs.close();
          return;
        }

        console.log('EventSub WebSocket verbunden, Session:', sessionId);
        for (const step of welcomeSteps) await runIsolated(step.owner, 'nach dem Welcome', () => step.run(sessionId));
      }

      if (msgType === 'notification') await dispatch(msg);

      if (msgType === 'session_reconnect') {
        const newUrl = msg.payload.session.reconnect_url;
        console.log('EventSub Reconnect angefordert – verbinde mit neuer URL, alte Verbindung bleibt bis zum Welcome offen...');
        connect(newUrl);
      }
    });

    ws.on('close', () => {
      clearTimeout(keepaliveTimer);
      // Nur das Ende der aktiven Verbindung löst einen Neuaufbau aus. Alte Verbindungen
      // nach einem Reconnect oder ein gescheiterter Reconnect-Versuch werden ignoriert;
      // im letzteren Fall bleibt die bisherige Verbindung aktiv.
      if (ws !== activeWs) {
        console.log('Vorherige EventSub-Verbindung geschlossen (kein Neuaufbau nötig)');
        return;
      }
      activeWs = null;
      if (reconnectTimer) return;
      console.log(`EventSub WebSocket geschlossen, reconnect in ${c.EVENTSUB_RECONNECT_DELAY_MS / 1000}s...`);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!activeWs) connect();
      }, c.EVENTSUB_RECONNECT_DELAY_MS);
    });

    ws.on('error', (err) => {
      console.error('EventSub WS Fehler:', err.message);
    });
  }

  return {
    connect, afterWelcome, on, createSubscription,
    hasConnection: () => activeWs !== null,                                          // auch während des Aufbaus
    isConnected: () => activeWs !== null && activeWs.readyState === WebSocket.OPEN,   // für /status und die Webkonsole
    eventTypes: () => [...handlers.keys()],
  };
}

module.exports = { createEventSub };
