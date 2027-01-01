// Modul !privat (ADR 0022): Zuschauer schalten selbst um, ob sie in der Statistik mit Namen erscheinen.
// An: bisherige Einträge im laufenden Stream und in allen Berichten werden anonymisiert,
// neue Nachrichten zählen als „Anonymer Zuschauer“. Aus: ab jetzt wieder mit Namen.
// Die Liste selbst liegt in core/state.js (privacy_optouts.json), weil viele Bereiche sie lesen. Umgezogen nach ADR 0027, Schritt 4.
'use strict';

const PRIVACY_COMMANDS = ['!privat', '$privat'];   // gleichwertig; '$' wie die Befehle der RimWorld-Mod (Issue #242)
const PRIVACY_ANON_NAME = 'Anonymer Zuschauer';   // auch für Statistik (core/stats.js) und Stream-Log (core/stream-log.js), server.js gibt ihn dort mit
const PRIVACY_COMMAND_COOLDOWN_MS = 10 * 1000;     // je Zuschauer, gegen versehentliches Doppelt-Umschalten
const PRIVACY_OPTOUTS_PATH = '/api/privacy/optouts';
// command: die Schreibweise, die der Zuschauer benutzt hat
const privacyTextOn = command => `Privatmodus an: In der Stream-Statistik erscheinst du ab jetzt und rückwirkend nur noch als „${PRIVACY_ANON_NAME}“. Mit ${command} schaltest du ihn wieder aus.`;
const privacyTextOff = command => `Privatmodus aus: In der Stream-Statistik erscheinst du ab jetzt wieder mit Namen. Frühere Einträge bleiben anonym. Mit ${command} schaltest du ihn wieder ein.`;
const LOCAL_ONLY = 'Nur für lokale Aufrufe über localhost oder 127.0.0.1';

// ctx: state (core/state.js: !privat-Liste), events (core/events.js: 'privacy.changed'), stats (core/stats.js: session, reports),
//      sendChat (core/chat.js: sendChatMessage), isLocalWidgetRequest, privacyFile (Dateiname für die Fehlermeldung)
function createPrivacyModule(ctx) {
  const KEY = 'privacy';   // Chat-Funktion für den Absender
  const lastCommandByUser = new Map();   // user_id -> Zeitpunkt

  // Der Modul-Host erkennt den Befehl am ersten Wort; hier gilt zusätzlich die alte Regel (die ganze Nachricht ist der Befehl).
  // Beide Schreibweisen laufen hier zusammen und teilen sich deshalb die Abklingzeit.
  async function handleCommand(evt) {
    const command = (evt.message?.text || '').trim().toLowerCase();
    if (!PRIVACY_COMMANDS.includes(command)) return;
    // Shared Chat: Zuschauer anderer Kanäle erfasst der Server ohnehin nicht
    if (evt.source_broadcaster_user_id && evt.source_broadcaster_user_id !== evt.broadcaster_user_id) return;
    const userId = String(evt.chatter_user_id || '');
    if (!userId) return;

    const now = Date.now();
    if (now - (lastCommandByUser.get(userId) || 0) < PRIVACY_COMMAND_COOLDOWN_MS) {
      console.log(`[Privat] ${command} von @${evt.chatter_user_login} ignoriert – kurz zuvor schon umgeschaltet`);
      return;
    }
    lastCommandByUser.set(userId, now);

    const turnOn = !ctx.state.isPrivateUser(userId);
    ctx.state.setPrivate(userId, turnOn, now);
    // Andere Bereiche reagieren selbst (Katalog in docs/ARCHITEKTUR.md): Chat-Brücke, Stream-Kartei
    ctx.events.emit('privacy.changed', { userId, login: evt.chatter_user_login, name: evt.chatter_user_name, on: turnOn });
    try {
      ctx.state.savePrivacyOptouts();
    } catch (err) {
      console.error(`[Privat] ${ctx.privacyFile} konnte nicht gespeichert werden: ${err.message}`);
    }

    if (turnOn) {
      const inStream = ctx.stats.session.anonymize(userId) ? 1 : 0;
      let reports = 0;
      try {
        reports = ctx.stats.reports.anonymize(userId, PRIVACY_ANON_NAME);
      } catch (err) {
        console.error(`[Privat] Berichte konnten nicht anonymisiert werden: ${err.message}`);
      }
      console.log(`[Privat] @${evt.chatter_user_login} hat den Privatmodus eingeschaltet (anonymisiert: laufender Stream ${inStream ? 'ja' : 'nein'}, Berichte ${reports})`);
    } else {
      console.log(`[Privat] @${evt.chatter_user_login} hat den Privatmodus ausgeschaltet`);
    }
    await ctx.sendChat(turnOn ? privacyTextOn(command) : privacyTextOff(command), evt.message_id, KEY);
  }

  // Liste für Widgets, damit sie ausgenommene Zuschauer weglassen (Issue #44). Nur lokal, wie /token
  function widgetRoutes(app) {
    app.get(PRIVACY_OPTOUTS_PATH, (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, PRIVACY_OPTOUTS_PATH)) {
        return res.status(403).json({ error: LOCAL_ONLY });
      }
      res.json({ userIds: ctx.state.privateUserIds() });
    });
  }

  return {
    name: KEY,
    chatFeatures: { [KEY]: { name: '!privat-Antwort' } },   // Vorgabe Broadcaster
    routes: { widget: widgetRoutes },
    quiet: { paths: [PRIVACY_OPTOUTS_PATH] },   // Widgets fragen im Takt ab: erfolgreiche Abrufe nur mit "http debug on" im Protokoll
    chatCommands: PRIVACY_COMMANDS.map(name => ({ name, handle: evt => handleCommand(evt) })),
  };
}

module.exports = { createPrivacyModule, PRIVACY_ANON_NAME };
