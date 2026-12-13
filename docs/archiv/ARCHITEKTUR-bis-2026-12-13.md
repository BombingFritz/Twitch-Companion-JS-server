# Architektur (Archiv, Stand 13.12.2026)

**Archiviert beim Entschlacken am 13.12.2026.** Unveränderter letzter Stand von `docs/ARCHITEKTUR.md` (`main` `160211d`), mit Historie, Funktionslisten je Datei, Endpunkt-Tabelle, Konsolenbefehlen und Konstanten. Geltend ist die neue Fassung von `docs/ARCHITEKTUR.md`; wo die gestrichenen Inhalte heute stehen, nennt dort der Abschnitt „Wo Einzelheiten stehen“. Verweise auf „Abschnitt …“ beziehen sich auf diese Datei.

---

## Architektur (Ist-Zustand bis 13.12.2026)

Hauptdatei `server.js`; das UBOAT-Soldbuch liegt als eigenes Modul in `lib/` (`uboat-save.js`: Spielstand-Format, `uboat-crew.js`: Einlesen, Beobachtung, Zuordnung, Text; ADR 0016); die Statistik in `lib/stats.js` (ADR 0019); die Intro-Topics in `lib/topics.js` und `modules/topics/` (ADR 0021); Kern und Modul-Anmeldung in `core/` (ADR 0027); die Webkonsole liegt in `public/admin/` (ADR 0018). Laufzeit: Node.js ≥ 18, Express 5, `ws`, `axios`, `dotenv`, `cors`, `readline`. Abhängigkeiten in `package.json`, Start mit `npm start`.

## 1. Datenfluss

```
Widget --GET /token, /api/...--> server.js --twitchApi (Drosselung 3/s im Schnitt, Spitze 20, 200/min; ADR 0024)--> Twitch Helix API
modules/stats --alle 30 s, solange live: GET /helix/streams--> streamViewers (RAM) + Minutenverlauf in stream_stats.json ; Widget --GET /api/twitch/stream--> letzter Stand, ohne Twitch-Anfrage (ADR 0023)
Twitch --EventSub WebSocket--> server.js
server.js, Module --effects.schedule()--> core/effects.js (Bündeln, Warteschlange, Effekt-Modus) --POST--> HA_WEBHOOK_URL
Chat "!raidstats" --> server.js --> Leaderboard in Twitch-Chat
Chat "!privat" --> modules/privacy --> core/state.js --> privacy_optouts.json; Chatter-Eintrag in stream_stats.json und stream_reports/ anonymisiert; Antwort im Chat ; Widget --GET /api/privacy/optouts (ADR 0022)
Chat "!BdU …" --> server.js --SSE /api/bdu/stream--> Enigma-Widget (KI) --POST /api/bdu/answer--> server.js --> Antwort im Chat von DerBdu (ohne Bot: "FT vom BdU: …" vom Broadcaster)
UBOAT-Saves-Ordner --nur lesen--> lib/uboat-crew.js (RAM) ; Chat "!soldbuch" --> server.js --> Soldbuch im Chat über Bot DerBdu (kein Treffer: nur Konsole) ; Widget --GET /api/uboat/crew
Bot-Nachrichten: server.js --App-Access-Token, sender_id = Bot--> Helix /chat/messages (Rückfall: Broadcaster-Token; ADR 0017)
Konsole (readline) --> server.js
Browser am Streaming-PC --GET /TwitchCompanionAdmin, /api/admin/overview--> server.js (nur lokal, ADR 0018)
console.log/info/warn/error --> Puffer (RAM, bereinigt) --SSE /api/admin/log/stream--> Reiter Live-Log (nur lokal, ADR 0018)
console.error --> error_log.json (bereinigt, letzte 1000) --GET /api/admin/log/errors--> Fehlerprotokoll im Reiter Live-Log
Browser am Streaming-PC --GET/POST /api/admin/whitelist…--> modules/whitelist --> whitelist.json (Name oder ID über Helix aufgelöst)
Browser am Streaming-PC --POST /api/admin/server/shutdown|restart--> server.js --Exit 0 oder 75--> AuthServer.cmd (bei 75 Neustart im selben Fenster)
```

## 2. Module und Funktionen

Aufteilung nach ADR 0027: Kern in `core/`, Funktionen ziehen nach und nach in `modules/<name>/`. Was noch nicht umgezogen ist, steht in `server.js`.

**Kern (`core/`), Stand Schritt 3c:**

| Datei | Inhalt |
|---|---|
| `core/config.js` | `.env` (`CLIENT_ID`, `CLIENT_SECRET`, `REDIRECT_URI`, `PORT`, `SCOPES`, `HA_WEBHOOK_URL`, `CORS_ORIGINS`, `UBOAT_SAVES_DIR`, `STREAM_KARTEI_*`), `APP_VERSION`, `SERVER_STARTED_AT` und die Konstanten des Kerns (Zugriffsschutz, Login, Tokens, Bot, Twitch-Drosselung, Statistik und Stream-Ablauf, Effekte, Log, Fehlerprotokoll; Abschnitt 7) |
| `core/auth.js` | `createAuth` (Schritt 3a): Tokens (`tokenStore` aus `lib/twitch-api.js`, `loadTokens`, `saveTokens`, `getValidAccessToken`, Erneuerung vor Ablauf; der Prüftimer dafür läuft seit Schritt 4 nur zwischen `start()` und `stop()`, `server.js` ruft beide zusammen mit denen der Module auf), Bot-Datei (`loadBotConfig`, `saveBotConfig`, `removeBotConfig`), App-Token (`getAppAccessToken`), zentraler Twitch-Zugriff `twitchApi` (ADR 0024) und `routes(app)` für `/login`, `/login-bot`, `/callback` (mit einmal gültigem `state`, Bot-Freigabe) und `/token`. Rückrufe aus `server.js`: `onBroadcasterLogin` (Scope-Merker der Abstimmungen zurücksetzen, EventSub verbinden), `onBotAuthorized` (letzten Bot-Fehler löschen), `botFeatureLabels` |
| `core/chat.js` | `createChat` (Schritt 3b): Shoutout `sendShoutout(id, name)` über `POST /helix/chat/shoutouts` (seit Schritt 4 hier, weil Raid-Begrüßung und Whitelist ihn nutzen), Chat-Versand `sendChatMessage(text, replyTo, feature, {broadcasterPrefix})` über den Bot (App-Token) oder als Broadcaster, Rückfall auf den Broadcaster bei HTTP-Fehler des Bots, Kürzung auf `CHAT_MAX_CHARS`, Prüfung von `is_sent`; Absender je Funktion (`senderOf`, `setChatSender`, `chatSenderList`, Datei `chat_senders.json`), `botFeatures`, `botFeatureLabels`, `printChatSenders`, `printBotStatus`, letzter Bot-Fehler (`clearBotLastError`). Aus `server.js` kommen `features` (`CHAT_FEATURES`), `order` (`CHAT_FEATURE_ORDER`), `defaults` (`CHAT_SENDER_DEFAULTS`), `logPrefixes` und `onBotMessageSent` (Statistik). Module melden ihre Funktionen mit `addFeature(key, { name, sender, logPrefix })` an (Haken `chatFeatures`, seit Schritt 4); dazu `hasFeature`, `featureName`, `featureKeys` |
| `core/store.js` | `writeJsonAtomic`, `writeTextAtomic`: erst in eine Hilfsdatei `<datei>.tmp`, dann umbenennen. Hält OneDrive die Datei fest, schreibt es sie direkt und entfernt die Hilfsdatei. Seit 28.11.2026 laufen alle Laufzeitdateien hierüber (JSON-Dateien und die `.txt`-Berichte); das Format ist unverändert. |
| `core/log.js` | `createLog` (`installConsole` umhüllt `console.log/info/warn/error`, `logIfChanged`, `sanitize`, `writeEntry`; Puffer `buffer`, Verbindungen `clients`, Fehlerprotokoll `errorLog`; `onError` zählt Fehler in der Statistik), `redactedValues` (Secrets, Webhook-Adresse samt Host und ID) |
| `core/http.js` | `createAccess` (`isAllowedOrigin`, `isLoopbackRequest`, `hasLoopbackHost`, `requireLocalRequest` mit eigener 403-Antwort, `isLocalWidgetRequest` ohne Antwort, `requestLogger(isQuiet)`, `install` für Herkunftsprüfung, CORS und `Cache-Control: no-store`; `corsAllowAll`, `allowedOrigins`) |
| `core/modules.js` | `createModuleHost({ events })`: Anmeldung der Module. `add(modul)` (trägt dessen `on` in den Ereignisbus ein, prüft Empfänger und Schritte), `mountRoutes(app, 'widget'\|'admin')`, `mountEventSub(eventsub, 'welcome'\|'handlers')` (seit 3d; seit Issue #157 ohne Modulnamen, in der Reihenfolge der Anmeldung), `handleConsole(cmd, parts)`, `handleChat(evt, { isMod })` und `chatCommandNames()` (seit 3d), `helpLines()`, `isQuiet(req, res, httpDebug)` (Haken `quiet`, Z9), `silentEffectsVisible()`, `overview()`, `start()` und `stop()` (seit Schritt 4), `categoryNote()` (Haken `categoryNote`, Hinweise zur Logzeile der Kategorie) und `startLines()` (Haken `startLines`, Zeilen der Startanzeige; beide Issue #157 Schritt 3), `events`. |
| `core/eventsub.js` | `createEventSub` (Schritt 3d, erster Teil): EventSub-Verbindung mit `connect(reconnectUrl)`, Keepalive, Wiederverbindung und Entdopplung der Nachrichten (`metadata.message_id`). Dazu `afterWelcome(besitzer, schritt)` für Abos und Ausgangsstände nach jedem frischen `session_welcome` (nacheinander, in der Reihenfolge der Anmeldung), `on(typ, besitzer, fn(event, msg))` als Verteiler je Ereignistyp (Empfänger nacheinander; synchrone ohne Unterbrechung, gewartet wird nur auf einen Empfänger, der ein Promise liefert), `createSubscription(session, typ, version, bedingung)` über `twitchApi`, `hasConnection()`, `isConnected()`. Ein Fehler eines Schritts oder Empfängers, auch asynchron, hält die folgenden nicht auf. Er erscheint als `[EventSub] <besitzer>: Fehler bei <typ>: …` bzw. `… Fehler nach dem Welcome: …`. Bis 3d brach er die übrigen Empfänger derselben Nachricht bzw. die restlichen Abos ab. Aus `server.js` kommen `WebSocket`, `twitchApi` und `getValidAccessToken`; Abos und Empfänger meldet `server.js` im Abschnitt „EVENTSUB – ANMELDUNG“ an |
| `core/events.js` | `createEvents` (Schritt 3c): interner Ereignisbus mit `on(ereignis, besitzer, fn)`, `emit(ereignis, daten)` und `eventNames()`. Fehler fängt er je Empfänger ab, auch abgelehnte Promises (Abschnitt „Interne Ereignisse“) |
| `core/guard.js` | `createRejectionGuard` (Nachtrag, Abschnitt 10): `install()` meldet sich für `unhandledRejection` an, `handle(grund)`, `stats()` → `{ count, last_at, last_text }`. Ein unbehandeltes abgelehntes Promise kommt als `[Fehler] Unbehandelter asynchroner Fehler, der Server läuft weiter: …` mit Stack ins Log und Fehlerprotokoll und wird gezählt. Gleicher Text direkt hintereinander wird nur einmal geloggt, aber gezählt. Der Server läuft weiter; `uncaughtException` beendet ihn wie bisher. Anzeige in der Webkonsole (Karte „Server“, `unhandled_errors` in `/api/admin/overview`, nicht in `/status`) |
| `core/state.js` | `createState` (Schritt 3c): gemeinsamer Laufzeitstand, nur was mindestens zwei Bereiche lesen. Inhalt:<br>• Modul-Schalter mit `isEnabled(key)`, `stateLabel(key)`, `switchModule(key, on)` (speichert `modules.json`, loggt, sendet `module.switched`) und `moduleSwitches()`<br>• Twitch-Kategorie mit `category()`, `categoryChangedAt()`, `categoryConfirmedAt()`, `setCategory(name)`<br>• Shoutouts dieser Stream-Session mit `wasShoutedOut`, `markShoutedOut`, `unmarkShoutedOut`, `clearShoutouts` (seit Schritt 4; Raid-Begrüßung und Whitelist teilen den Merker)<br>• `!privat`-Liste mit `isPrivateUser`, `setPrivate`, `savePrivacyOptouts` (über `writeJsonAtomic`), `privateUserIds()`<br>• `isLive()`<br>Aus `server.js` kommen `modules` (`MODULE_NAMES`), `order` (`MODULE_ORDER`, Reihenfolge der Schalter), `offTexts` (`MODULE_OFF_TEXT`), `events` und `isLive` (Stream-Session). Module melden ihren Schalter mit `addModule(key, name, offText)` an (Haken `switchable`, seit Schritt 4); dazu `hasModule` |
| `core/console.js` | `createConsole`: Eingaben der Konsole an Module und Kernbefehle (`help`, `http debug`, `bot …`, `clock show|sync`) verteilen, Hilfe; `CORE_COMMANDS` sperrt deren Namen für Module. Ein Fehler in einem Befehl beendet den Server nicht |
| `core/clock.js` | `createClock` (Issue #77): Zeitversatz der PC-Uhr gegenüber Twitch aus `metadata.message_timestamp` jeder EventSub-Nachricht (`sample`, über `onMessageTime` von `core/eventsub.js`). Erste Nachricht sofort, danach alle 10 min und mit `clock sync` (`measure`) aus drei Nachrichten, der größte Wert gilt. `current()`, `level()`, Hinweise über 3 s und über 20 s je Serverlauf einmal. Konstanten `CLOCK_*` in `core/config.js` |
| `core/start.js` | `createStart(ctx).listen()` (Issue #157, Schritt 3): lauscht auf `SERVER_HOST` (127.0.0.1) und `SERVER_HOST_V6` (::1, fehlt er, nur Warnung), bricht bei belegtem Port mit Exit 1 ab, schreibt die Startanzeige (Zeilen der Module über den Haken `startLines`, Text oder `{ level: 'warn', text }`), startet danach Uhr, Prüftimer der Tokens und die Module (`services`), verbindet EventSub, wenn Tokens da sind, und zeigt die Hilfe. Den Node-Teil `http` bekommt es aus `server.js` (Architekturtest R5). Host-Adressen, `SERVER_SUPERVISED` und `ADMIN_JSON_LIMIT` in `core/config.js` |
| `core/privacy-names.js` | `createPrivacyNames` (Schritt 4): Login und Anzeigename der `!privat`-Zuschauer im Arbeitsspeicher (höchstens `PRIVACY_NAMES_CACHE_MS` alt). `remember(id, login, name)`, `listenTo(events)` (Empfänger von `privacy.changed`; `server.js` hängt ihn nach der Chat-Brücke und vor der Stream-Kartei ein), `privateNames()` (fehlende über `GET /users?id=`, `null`, wenn das gerade nicht geht; für die Stream-Kartei) und `isPrivateLogin(login)` (true/false/null; `uboat map` verknüpft `!privat`-Zuschauer nicht). Im Kern, weil Kartei und UBOAT ihn beide nutzen (Z13) |
| `core/channel.js` | `createChannel` (Issue #157, Schritt 3): der eigene Kanal. Twitch-Kategorie (Abo `channel.update`, Abruf nach jedem frischen `session_welcome`, Stand in `core/state.js`, Kategorie der Stream-Session, Logzeile `[Kategorie] …` mit den Hinweisen der Module über `categoryNote`) und Chat-Abo `channel.chat.message`; jede Nachricht geht nach den EventSub-Empfängern der Module an deren Chat-Befehle (`handleChat`). `mountWelcome(eventsub)` vor, `mountHandlers(eventsub)` nach denen der Module. `isModOrBroadcaster(evt)` nach den Abzeichen (auch für `!raidstats`). Datumsformat `formatDateDe` in `lib/format.js` |
| `core/stats.js` | `createStatsService` (Zwischenprüfung Z7): Statistik als Dienst für `ctx.stats`. Inhalt:<br>• `count(name, menge)`: wirkt auch bei abgeschalteter Statistik und tut dann nichts, wirft nie<br>• `snapshot()`, `enabled`<br>• `session`: Stream-Ablauf aus `lib/stream-session.js` samt `stream_stats.json` und Takt `STREAM_TICK_MS`, der nur zwischen `start()` und `stop()` läuft (Issue #157, Schritt 4; `core/start.js` startet ihn, das Beenden aus der Webkonsole stoppt ihn)<br>• `reports`: Berichte aus `lib/stream-reports.js`<br>Beim Erzeugen holt er einen offenen Bericht nach (`ensureArchived`). Aus `server.js` kommen `isPrivate` (`!privat`-Liste) und `anonName`. Die reine Logik bleibt in `lib/` |
| `core/effects.js` | `createEffects` (Zwischenprüfung Z7): Effekte als Dienst für `ctx.effects`. Inhalt:<br>• `schedule(type, meta)`: kehrt sofort zurück, bündelt gleiche Effekte binnen `EFFECT_BURST_WINDOW_MS`<br>• Warteschlange mit Mindestabstand `EFFECT_MIN_GAP_MS`<br>• Versand an Home Assistant über den mitgegebenen Client, Payload `{type, count, meta, timestamp}`<br>• Effekt-Modus `mode()`, `setMode(mode)` (einziger Weg zum Umschalten), `modes`, Datei `effect_mode.json`<br>• `queueLength()`, Event-Log `eventLog()` mit `events.json` (höchstens `EVENTLOG_MAX_ENTRIES`)<br>Aus `server.js` kommen `http` (`axios`), `webhookUrl`, `stats`, `logIfChanged`, `silentTypes` (seit Schritt 4 `{ has: moduleHost.isSilentEffect }`), `silentVisible` (`moduleHost.silentEffectsVisible`) und `describe` (seit Schritt 4 `moduleHost.describeEffect`, sonst die Metadaten als Text). Die Typen der Bereiche kennt der Dienst nicht; die Module melden sie über den Haken `effectTypes` an |

`server.js` erzeugt Log und Zugriffsschutz in dieser Reihenfolge: Statistik (`core/stats.js`), dann `createLog` und `installConsole`, dann `requestLogger` und `install`. Den Effektdienst erzeugt es nach dem Modul-Host und vor den Modulen, die EventSub-Verbindung ebenfalls vor den Modulen. So bekommen Module `effects` und `eventsub.createSubscription` direkt, ohne Umweg über eine Lambda (Z7). Welche erfolgreichen Abrufe im HTTP-Protokoll still bleiben, melden die Module über den Haken `quiet` (seit Z9, vorher `isQuiet` und `pollPaths`).

**Module (`modules/<name>/`), Stand Schritt 3d:** Ein Modul ist eine Funktion `create…Module(ctx)`, die ein Objekt mit optionalen Teilen zurückgibt (Beschreibung oben in `core/modules.js`):
- `routes.widget(app)`: Endpunkte für Widgets und Stream Deck. Sie werden an der Stelle der früheren Widget-Endpunkte eingehängt.
- `routes.admin(app)`: Endpunkte der Webkonsole, erst nach dem Schutz `app.use('/api/admin', …)` eingehängt. Auch als Liste von Teilen, die `server.js` einzeln einhängt (`admin`).
- `consoleCommands`: Name, Hilfezeilen, `handle`. `core/console.js` verteilt die Eingaben über `handleConsole` und zeigt die Hilfezeilen an fester Stelle.
- `showsSilentEffects`, `overview`.
- `statusFields`, `overviewFields` (seit Schritt 4, `admin`): Felder direkt in `/status` und Übersicht bzw. nur in der Übersicht. Ein Fehler in diesen Haken oder in `overview` lässt nur den Teil des Moduls weg; dieselbe Fehlerzeile erscheint einmal.
- `effectTypes` (seit Schritt 4): `{ '<typ>': { silent, describe(meta, count) } }`. Effekttypen des Moduls für `core/effects.js`: still (kein Log, kein Event-Log, keine Statistik; Topics) und Text der Logzeile „Effekt ausgelöst: …“. Doppelte Typen lehnt `add()` ab. Genutzt von `effects` (Follow, Sub, Gift) und `topics`.
- `quiet` (Zwischenprüfung Z9, ersetzt `isQuiet` aus Schritt 2 und `pollPaths` aus 3d): `{ paths, prefixes, getOnly, ignoreCase, debug }`. Erfolgreiche Abrufe (Status unter 400) dieser Pfade erscheinen nicht im HTTP-Protokoll. Vorgabe: nur GET, sichtbar mit `http debug on`, wie die Pfade in `HTTP_QUIET_WIDGET_PATHS` (Leseendpunkte von Sub-Goal, `!privat`, Wette und Abstimmung). Mit `debug()` gilt stattdessen der Testmodus des Moduls (Intro-Topics: alle Methoden, Pfadanfänge, ohne Groß-/Kleinschreibung, sichtbar mit `topics debug on`). Die alten Haken lehnt `add()` ab.
- `on`: Empfänger für interne Ereignisse, z. B. `stream.new` und `module.switched` (Katalog unter „Interne Ereignisse“).
- `chatCommands` (seit 3d): `[{ name: '!befehl', modOnly, cooldownMs, handle(evt, args) }]`.
  - Wann: Das erste Wort der Nachricht entscheidet, ohne Groß-/Kleinschreibung, nur Nachrichten aus dem eigenen Kanal (kein Shared Chat).
  - `modOnly`: Der Befehl gilt nur für Mods und den Broadcaster.
  - `cooldownMs`: Abstand je Befehl, für alle Zuschauer zusammen.
  - Abgewiesene Aufrufe erscheinen als Logzeile `[<modul>] <befehl> von @<login> ignoriert – …`.
  - Reihenfolge: `server.js` ruft die Befehle der Module nach allen EventSub-Empfängern der Module auf (`moduleHost.handleChat`). Die Befehle haben verschiedene Wörter, ihre Reihenfolge zählt nicht.
  - Abgrenzung: Doppelte Befehle und Befehle, die `server.js` selbst behandelt (`SERVER_CHAT_COMMANDS`), lehnt `add()` ab. Die Chat-Brücke leitet Befehle der Module nicht an Verbraucher weiter.
- `eventsub` (seit 3d): `{ afterWelcome: [schritt(sessionId)], on: { '<typ>': fn(event, msg) } }`.
  - `afterWelcome`: Das Modul legt dort seine Abos selbst an (`ctx.createSubscription`) und holt seinen Ausgangsstand.
  - `on`: Empfänger für Twitch-Ereignisse. Je Typ laufen sie in der Reihenfolge der Anmeldung der Module (Issue #157); kein Empfänger hängt von einem anderen derselben Nachricht ab.
  - Ereignistypen, die mehrere Bereiche brauchen (`channel.chat.message`), abonniert der Kern bzw. `server.js` einmal.
- `start()`, `stop()` (seit Schritt 4, ADR 0027, Abschnitt 7): Timer, Dateibeobachtung und Verbindungen eines Moduls beginnen in `start()` und enden in `stop()`. Zuerst bei `uboat`, dazu `stats` (Zuschauerzahl). Seit Issue #157, Schritt 4, auch die Ereignisströme von `topics`, `bdu`, `chat-bridge` und `admin` (Live-Log): ein Lebenszeichen-Takt je Modul statt je Verbindung (`lib/sse.js`, `createSsePinger`); `stop()` beendet die offenen Verbindungen, `bdu` verwirft dazu offene Anfragen und leert seine Liste. Auf Ereignisströme schreiben alle Bereiche über `writeSse` (`lib/sse.js`), das beendete Verbindungen auslässt; sonst stürzte der Server beim Beenden ab (docs/BUGS.md, 10.12.2026). `test/lebenszyklus-test.js` prüft, dass der Prozess nach `stop()` von selbst endet.
  - `moduleHost.start()`: einmal für alle Module, danach ist `start` geschlossen. Abweichend vom ADR („vor `listen`“) ruft `core/start.js` es nach der Startanzeige auf.
  - `moduleHost.stop()`: alle Module, beim Beenden und Neustart aus der Webkonsole. Ein Fehler erscheint als `[Module] <name>: Fehler bei start|stop: …`.
- `switchable` (seit Schritt 4): `{ name, offText }`. Modul-Schalter unter dem Modulnamen; `add()` meldet ihn über `state.addModule` an. `offText` ist der Hinweis beim Ausschalten, sonst „Befehle im Chat werden ignoriert“.
- `chatFeatures` (seit Schritt 4): `{ '<key>': { name, sender, logPrefix } }`. Chat-Funktionen für den Absender je Funktion; `add()` meldet sie über `chat.addFeature` an. `sender` ist die Vorgabe (`bot` oder `broadcaster`), `logPrefix` steht vor den Logzeilen beim Versand.
  - Reihenfolge: Die Schalter und Funktionen der Bereiche in `server.js` stehen schon vor den Modulen fest. Damit Konsole, Webkonsole, `modules.json`, `chat_senders.json` und die Startzeile „Bot-Account: …“ gleich bleiben, legen `MODULE_ORDER` und `CHAT_FEATURE_ORDER` in `server.js` die Reihenfolge fest (Nutzer, 29.11.2026). Nicht genannte Schlüssel stehen dahinter.
  - Gespeicherte Werte: `modules.json` und `chat_senders.json` liest der Kern einmal beim Start; ein später angemeldetes Modul bekommt seinen gespeicherten Eintrag aus diesem Stand.

**Rollen (Issue #157, Nutzer 09.12.2026):** `role: 'basis'` für Basismodule, die immer geladen und nicht abschaltbar sind (`chat-bridge`, `clients`, `admin`); alle übrigen sind Zusatzmodule (`role` fehlt oder `'zusatz'`) und lassen sich weglassen oder abschalten. `moduleHost.roles()` nennt die Rolle je Modul. Ein Modul, das bei allen Anfragen mithört, meldet `middleware(req, res, next)` an; der Host hängt sie vor allen Widget-Routen ein (heute `clients`).

**Regeln des Modul-Hosts (Zwischenprüfung Z4, Z5):**
- **Reihenfolge:** Alle Module werden mit `add()` angemeldet, bevor `server.js` Routen oder EventSub einhängt. Die Reihenfolge der `add()`-Aufrufe ist die Reihenfolge von Routen, Abos, Empfängern, Hilfe und `start()`. Wo ein Modul angemeldet ist, zählt fachlich nicht (Issue #157).
- **Einmal einhängen:** Routen und EventSub werden je Phase genau einmal eingehängt. Danach wirft:
  - ein zweites Einhängen
  - ein weiteres `add()`

  Sonst wären Endpunkte oder Abos eines Moduls still doppelt oder fehlten ganz. Hilfezeilen sind davon ausgenommen, sie werden nur gelesen.
- **Fehler in Konsolenbefehlen:** Ein Fehler in einem Konsolenbefehl eines Moduls, auch ein abgelehntes Promise, erscheint als `[Module] <name>: Fehler bei Konsolenbefehl <befehl>: …`. Der Befehl gilt als übernommen.
- **Fehler in Routen:** Die Routen eines Moduls landen wie bisher direkt in `app`, die Reihenfolge bleibt also gleich. Ihre Handler sind aber umhüllt.
  - Ein Fehler, auch asynchron, antwortet mit 500 und `{ "error": "Interner Fehler", "module": "<name>" }`, ohne Stack (Nutzer, 29.11.2026).
  - Er erscheint als `[Module] <name>: Fehler bei <METHODE> <pfad>: …`.
  - Fehler-Middleware mit vier Argumenten bleibt unverändert.

| Modul | Inhalt |
|---|---|
| `modules/topics/` (ADR 0020, 0021) | `createTopicsModule`: Schalter `topics` mit eigenem Hinweis beim Ausschalten (`switchable`, seit Schritt 4), Datei `topics.json`, Ereignisse an Widgets und Plugin, Effekte über `ctx.effects.schedule`, `/api/topics`, `/api/topics/stream`, `POST /api/topics/:action`, `/api/admin/topics…`, Konsole `topics …`, Testmodus (still im HTTP-Protokoll, stille Effekte sichtbar), Teil `topics` der Übersicht; Konstanten `TOPICS_*`, `ADMIN_TOPICS_PATH`. `ctx`: `state` (Schalter `topics`), `effects`, `logIfChanged`, `isLocalWidgetRequest`, `requireAdminWrite`, `adminJsonLimit`, `deckPath`. Zustand und Regeln weiter in `lib/topics.js` |
| `modules/deck/` (ADR 0020, Spec `stream-deck.md`) | `createDeckModule` (Issue #157, Schritt 3): `GET /api/deck`, Übersicht für das Stream-Deck-Plugin `{server, version, actions: {topics: {enabled}, clip: {enabled, stream_live}}}`, nur lokal. Zusatzmodul ohne Schalter. Liest den Schalter `topics` und `isLive()` aus `core/state.js` (ohne Modul `topics`: `false`). Still im HTTP-Protokoll über die Regel von `modules/topics` (`ctx.deckPath`). Konstante `DECK_PATH`. `ctx`: `state`, `isLocalWidgetRequest`, `version` |
| `modules/subgoal/` (Spec `sub-goal-counter.md`, Issue #60) | `createSubgoalModule` (Schritt 3d, Pilot für EventSub). Inhalt:<br>• Datei `subgoal_cache.json`<br>• nach dem Welcome die Abos `channel.goal.begin`/`.progress`/`.end` (Logzeile „Goal-Subscriptions aktiv …“) und der Ausgangsstand per `GET /helix/goals`<br>• Empfänger für `channel.goal.*` (Reihenfolge späterer Ereignisse über `startedAt`) und `stream.online` (Stand neu holen)<br>• `GET /api/twitch/subcounter` (`quiet`), Konsole `subgoal refresh\|show`, Teil `subgoal` der Übersicht<br>• Konstanten `SUB_GOAL_TYPES`, `SUBCOUNTER_PATH`<br>`ctx`: `twitch` (nur `twitchApi`, `getValidAccessToken`, `loadTokens`, seit Z7 nicht mehr der ganze Auth-Dienst), `createSubscription` (direkt aus `core/eventsub.js`), `writeJson`, `logIfChanged`. |
| `modules/bdu/` (ADR 0014, 0017, Spec `bdu-chat.md`) | `createBduModule` (Schritt 4). Inhalt:<br>• Chat-Befehl `!bdu` mit Limits, Tagesobergrenze, Funkstille und Störungsmeldung (Issue #99); prüft zusätzlich die alte Regel „genau `!bdu` oder `!bdu ` am Anfang“<br>• `GET /api/bdu/stream` (Events an das Enigma-Widget), `POST /api/bdu/answer`<br>• Konsole `bdu show\|silence off\|activate\|deactivate`<br>• Empfänger `module.switched` (offene Anfragen verwerfen) und EventSub `stream.online` (Funkstille wegen Tageskontingent aufheben)<br>• `statusFields()` für die Felder `bdu_widget_connected` und `bdu_silence_until` in `/status` und `/api/admin/overview` (unverändert oben in der Antwort, kein eigener Teil `bdu`)<br>• Konstanten `BDU_*`, `formatClock`; Zustand nur im Arbeitsspeicher<br>`ctx`: `state` (Schalter `bdu`), `sendChat` (`sendChatMessage` aus `core/chat.js`, Funktion `bdu`), `stats`, `isLocalWidgetRequest`. Schalter und Chat-Funktion `bdu` (Vorgabe Bot, Präfix `[BdU] `) meldet das Modul selbst an (`switchable`, `chatFeatures`). Eigene Regeln für KI-Sessions: `modules/bdu/AGENTS.md` |
| `modules/uboat/` (ADR 0016, Spec `uboat-personalakte.md`) | `createUboatModule` (Schritt 4). Inhalt:<br>• Chat-Befehl `!soldbuch` (nur in der Kategorie UBOAT, Abklingzeit je Zuschauer über `lib/recent.js`); prüft zusätzlich die alte Regel „genau `!soldbuch` oder `!soldbuch ` am Anfang“<br>• Dateien `uboat_crew_map.json` und `uboat_crew_history.json`, Crew über `createUboatCrew` aus `lib/uboat-crew.js`, Verlauf über `lib/uboat-history.js`<br>• `GET /api/uboat/crew`, Konsole `uboat …` (show, reload, map, unmap, nachlesen, verlauf, activate, deactivate)<br>• Empfänger `module.switched` (Hinweis ohne `UBOAT_SAVES_DIR`)<br>• `start()`/`stop()`: Dateibeobachtung und Abfragetakt des Spielstands (erstes Modul mit eigenem Timer)<br>• Schalter und Chat-Funktion `uboat` (Vorgabe Bot, Präfix `[UBOAT] `) über `switchable` und `chatFeatures`<br>• Konstanten `UBOAT_*`<br>`ctx`: `state` (Schalter, Kategorie), `events` (sendet `uboat.crew` nach jedem Spielstand und jeder geänderten Zuordnung, seit dem Umzug der Kartei), `sendChat`, `writeJson`, `savesDir` (`UBOAT_SAVES_DIR`), `formatDate`, `isPrivateLogin` (aus `core/privacy-names.js`). `statusFields()` liefert `uboat_enabled`, `uboat_active`, `uboat_save`, `uboat_saved_at`; Haken `categoryNote()` (Hinweis an der Logzeile der Kategorie, `core/channel.js`) und `startLines()` (Zeile der Startanzeige, `core/start.js`). Eigene Regeln für KI-Sessions: `modules/uboat/AGENTS.md` |
| `modules/whitelist/` (ADR 0015) | `createWhitelistModule` (Schritt 4). Inhalt:<br>• Shoutout für gelistete Streamer bei ihrer ersten Chat-Nachricht je Stream-Session: Aktivitätsprüfung über Helix (`/streams`, `/videos`, `/channels`), Chat-Hinweis, nach 2 s Shoutout; Auffälligkeiten in `whitelist_checks.json`<br>• Datei `whitelist.json`, Konsole `whitelist add\|remove\|list\|checks`, `/api/admin/whitelist`, `…/add`, `…/remove`<br>• EventSub-Empfänger `channel.chat.message` (eigener Empfänger nach der Chat-Kette von `server.js`) und `stream.online` (Shoutouts der Session leeren, mit der bisherigen Logzeile)<br>• Chat-Funktion `whitelist` (Vorgabe Broadcaster) über `chatFeatures`; kein Modul-Schalter<br>• Konstanten `SHOUTOUT_ACTIVITY_*`, `WHITELIST_*`, `ADMIN_WHITELIST_PATH`, `TWITCH_LOGIN_PATTERN`, `TWITCH_ID_PATTERN`<br>`ctx`: `state` (Shoutouts der Session, gemeinsam mit der Raid-Begrüßung), `sendChat`, `sendShoutout` (beide `core/chat.js`), `twitch` (`twitchApi`, `getValidAccessToken`), `writeJson`, `formatDate`, `requireAdminWrite`, `adminJsonLimit`. `whitelist_count` über `statusFields`. |
| `modules/privacy/` (ADR 0022) | `createPrivacyModule` (Schritt 4). Inhalt:<br>• Chat-Befehl `!privat` (Abklingzeit 10 s je Zuschauer): schaltet in der Liste von `core/state.js` um, speichert sie, anonymisiert beim Einschalten den laufenden Stream und alle Berichte (`ctx.stats.session`, `ctx.stats.reports`), antwortet im Chat; prüft zusätzlich die alte Regel „die ganze Nachricht ist `!privat`“<br>• sendet `privacy.changed`, darauf reagieren Chat-Brücke und Stream-Kartei (Katalog „Interne Ereignisse“)<br>• `GET /api/privacy/optouts` (`quiet`: still im HTTP-Protokoll wie bisher)<br>• Chat-Funktion `privacy` (Vorgabe Broadcaster); kein Modul-Schalter<br>• Konstanten `PRIVACY_COMMAND`, `PRIVACY_ANON_NAME` (exportiert, `server.js` gibt ihn der Statistik), `PRIVACY_COMMAND_COOLDOWN_MS`, `PRIVACY_OPTOUTS_PATH`, Antworttexte<br>`ctx`: `state`, `events`, `stats`, `sendChat`, `isLocalWidgetRequest`, `privacyFile`. |
| `modules/kartei/` (ADR 0026, Spec `stream-kartei.md`) | `createKarteiModule` (Schritt 4). Inhalt:<br>• Veröffentlichung der UBOAT-Crew im Zweig `data` von `STREAM_KARTEI_REPO` über `lib/github-publisher.js` und den Takt aus `lib/stream-kartei.js` (höchstens alle 10 min, nur bei Änderung, Ausblenden nach `!privat` sofort)<br>• Daten aus `uboat.crew` (Nutzer, 30.11.2026: Ereignis mit Daten statt gemeinsamem Stand); die `!privat`-Figuren blendet es über `core/privacy-names.js` aus<br>• Empfänger `uboat.crew`, `privacy.changed` (Anfrage, beim Einschalten sofort) und `module.switched`<br>• `POST /api/admin/kartei/publish`, Konsole `kartei show\|publish\|activate\|deactivate`, Teil `kartei` der Übersicht (ohne Token), Startzeile über den Haken `startLines` (Warnung bei halber Einrichtung)<br>• Schalter `kartei` mit eigenem Hinweis (`switchable`)<br>• Stufe 2 (RimWorld, #98): `POST /api/kartei/rimworld` (nur lokal, Stand der Mod), eigener Takt je Spiel, `!privat` nur über `linkedUserId`, Stand nur im Arbeitsspeicher; Veröffentlichungen beider Spiele laufen nacheinander, `index.json` behält den Eintrag des anderen Spiels<br>• Konstanten `STREAM_KARTEI_*`, `ADMIN_KARTEI_PUBLISH_PATH`, `RIMWORLD_KARTEI_*`<br>`ctx`: `state`, `http` (`axios`, für GitHub), `repo`, `token`, `privacyNames`, `logIfChanged`, `formatDate`, `requireAdminWrite`, `adminJsonLimit`, `isLocalWidgetRequest`. Das Token bereinigt weiter das Live-Log (`core/log.js`) |
| `modules/predictions/` (Spec `wetten-abstimmungen.md`, Spec `chat-bruecke.md` Teil C, ADR 0023) | `createPredictionsModule` (Schritt 4). Inhalt:<br>• Stand von Wette und Abstimmung aus EventSub (`lib/prediction-state.js`, `lib/poll-state.js`) mit `GET /api/twitch/prediction/current` und `GET /api/twitch/poll/current` (`quiet`, still im HTTP-Protokoll)<br>• Ergebniszeilen im Chat (`lib/result-messages.js`) mit Schaltern in `chat_results.json`, `POST /api/admin/chat/results`, Konsole `results show\|<zeile> on\|off`<br>• Abstimmung im Auftrag eines Verbrauchers: `POST /api/twitch/poll/start` (`lib/consumer-polls.js`); den Endstand meldet es als `poll.result`, zustellen kann nur die Chat-Brücke; nach `broadcaster.login` darf es wieder starten<br>• Schritte nach dem Welcome: 0 und 1 die Abos `channel.poll.*` und `channel.prediction.*`, 2 und 3 die Ausgangsstände;<br>• Empfänger `channel.poll.*` und `channel.prediction.*`, vor denen der Statistik<br>• Chat-Funktionen `prediction` und `poll` (Vorgabe Broadcaster, Präfix `[Wette] `/`[Abstimmung] `)<br>`ctx`: `state`, `events`, `twitch` (`twitchApi`, `getValidAccessToken`, `loadTokens`), `createSubscription`, `sendChat`, `senderOf`, `writeJson`, `logIfChanged`, `isLocalWidgetRequest`, `requireAdminWrite`, `adminJsonLimit`. `chat_results` in der Übersicht über `overviewFields`. Bei der Statistik (`modules/stats/`): `recordPollEnd`, `recordPredictionEnd`, `/api/stream/lucky` |
| `modules/effects/` (ADR 0008, Bedienteile des Effektdienstes) | `createEffectsModule` (Schritt 4). Inhalt:<br>• Follow-, Sub- und Gift-Effekte: Abos `channel.subscribe`/`.subscription.gift`/`.subscription.message`, `channel.chat.notification`, `channel.follow`; Empfänger samt Entdoppelung je Nutzer und Protokollzusätzen; zählt `follows`, `subs`, `gifts`<br>• `effectTypes` für `follow`, `sub`, `gift` (Text der Logzeile)<br>• `GET /api/homeassistant/events`, `GET /api/effects/mode`, `POST /api/admin/effects/mode`, Konsole `events show`, `effects mode\|show`<br>• Konstanten `SUB_DEDUPE_WINDOW_MS`, `FOLLOW_DEDUPE_WINDOW_MS`, `SUB_TIER_LABELS`, `CHAT_NOTICES_HANDLED_ELSEWHERE`, `ADMIN_EFFECT_MODE_PATH`<br>`ctx`: `effects` (Kerndienst), `stats`, `twitch` (`getValidAccessToken`, `loadTokens`), `createSubscription`, `requireAdminWrite`, `adminJsonLimit`. `effect_mode` und `effect_queue_length` über `statusFields`, `recent_effects` über `overviewFields`; die Startzeile „Effekt-Modus beim Start“ schreibt `core/start.js` |
| `modules/chat-bridge/` (ADR 0025, Spec `chat-bruecke.md`) | `createChatBridgeModule` (Schritt 4). Inhalt:<br>• Teil A: `GET /api/chat/stream` (Ereignisstrom für Verbraucher mit `hello`, `chat`, `privacy`, `raid`, `poll_result`), `POST /api/chat/send` mit Mindestabstand je Funktion; Weiterleitung passender Chat-Nachrichten ohne Server- und Modulbefehle, Bots und fremden Chat<br>• Teil B: aktive Chatter (`GET /api/chat/active`) und Kategorie (`GET /api/twitch/channel`), beide `quiet`<br>• Teil C: stellt den Endstand einer Abstimmung aus `poll.result` zu; Teil D: meldet eingehende Raids<br>• Empfänger `privacy.changed` (Ereignis `privacy`, beim Einschalten aus den aktiven Chattern) und `poll.result`<br>• EventSub-Empfänger `channel.raid` und `channel.chat.message`, vor denen von `server.js`; das Abo `channel.raid` meldet weiter die Raid-Begrüßung an<br>• Chat-Funktionen `rimworld` (Vorgabe Bot, Präfix `[RimWorld] `) und `coinflip` (Vorgabe Broadcaster, Präfix `[CoinFlip] `) über `chatFeatures`; nur diese dürfen über `POST /api/chat/send` senden<br>• Konstanten `CHAT_BRIDGE_*`, `CHAT_ACTIVE_*`, `CHANNEL_INFO_PATH`; Zustand nur im Arbeitsspeicher<br>`ctx`: `state` (`isPrivateUser`, Kategorie, live), `isLocalWidgetRequest`, `version`, `loadTokens`, `loadBotConfig`, `sendChat`, `senderOf`, `excludedChatters` (`STATS_EXCLUDED_CHATTERS`), `isCountedChatter`, `serverCommands()` (`SERVER_CHAT_COMMANDS` und die Chat-Befehle der Module). `chat_bridge` in der Übersicht über `overviewFields`. `server.js` meldet das Modul vor den übrigen Empfängern von `privacy.changed` an. Logik weiter in `lib/chat-bridge.js` |
| `modules/raid/` (ADR 0011, 0012, Spec `raid-begruessung.md`) | `createRaidModule` (Schritt 4). Inhalt:<br>• Raid-Begrüßung: Warteschlange mit 90 s Mindestabstand (ADR 0011), Spiel und Streamdauer des Raiders über Helix, Textbausteine, danach Shoutout ab 3 Zuschauern (2 s nach der Begrüßung; merkt ihn sofort in den Shoutouts der Session, gemeinsam mit `modules/whitelist`)<br>• Raid-Statistik in `raids.json` je Quartal bzw. ab 2027 je Jahr (ADR 0012), Ränge, Chat-Befehl `!raidstats` (Mods und Broadcaster, 30 s Abklingzeit; prüft wie bisher selbst und schreibt die bisherigen Logzeilen)<br>• Abo `channel.raid` (`to_broadcaster_user_id`) und Empfänger für eingehende Raids, zählt `raids`<br>• Chat-Funktionen `raid` und `raidstats` (Vorgabe Broadcaster) über `chatFeatures`<br>• Konstanten `RAID_*`, `RAIDSTATS_*`; Warteschlange und Abklingzeiten nur im Arbeitsspeicher<br>`ctx`: `state` (Shoutouts der Session), `stats`, `twitch` (`twitchApi`, `getValidAccessToken`, `loadTokens`), `createSubscription`, `sendChat`, `sendShoutout`, `writeJson`, `isMod` (`isModOrBroadcaster`). `raid_queue_length` über `statusFields`. Ausgehende Raids (eigenes Abo, Ende der Stream-Erfassung) gehören zur Statistik (`modules/stats/`) |
| `modules/stats/` (ADR 0019, 0023, Spec `statistik.md`) | `createStatsModule` (Schritt 4), Bedienteile des Kerndienstes `core/stats.js`. Inhalt:<br>• Zuschauerzahl (ADR 0023): Abfrage bei Twitch alle 30 s zwischen `start()` und `stop()`, nur während der Erfassung; `GET /api/twitch/stream` und `GET /api/stream/lucky` (Glückspilz), beide `quiet`<br>• Webkonsole: `GET /api/admin/stats`, `GET /api/admin/reports`, `…/reports/:id`, `POST /api/admin/reports/delete`, `POST /api/admin/stream/close`<br>• Abos nach dem Welcome: ausgehende Raids, `stream.online`, `stream.offline`, `channel.shoutout.create`, Abgleich mit Twitch<br>• Empfänger: ausgehender Raid beendet die Erfassung, Chatnachrichten zählen (vor den Chat-Befehlen), Ende von Abstimmung und Wette, Shoutouts, `stream.offline`, `stream.online` (Erfassung, erste Zuschauerabfrage, sendet `stream.new`)<br>• Konstanten `STREAM_VIEWERS_*`, `STREAM_LUCKY_PATH`, `ADMIN_STATS_PATH`, `ADMIN_REPORTS_PATH`, `ADMIN_STREAM_CLOSE_PATH`; RAM `streamViewers`<br>`ctx`: `stats` (Kerndienst), `events`, `twitch` (`twitchApi`, `getValidAccessToken`, `loadTokens`), `createSubscription`, `logIfChanged`, `excludedChatters` (`STATS_EXCLUDED_CHATTERS`), `reportShortSeconds`, `requireAdminWrite`, `adminJsonLimit`. Feld `stream` der Übersicht über `overviewFields`. Abrufe der Webkonsole sind über `quiet` immer still |
| `modules/clients/` (Spec `verbraucher-kennung.md`, `widget-meldungen.md`) | `createClientsModule`: hört bei allen Anfragen von Verbrauchern mit (`watch`, vor den übrigen Endpunkten eingehängt) und merkt sich Name, Version, Herkunft und Ereignisströme im Arbeitsspeicher, Protokollzeile `[Verbraucher] …`. Meldungen der Widgets: `POST /api/widget/log` → `[Widget <name>] …` in Konsole, Live-Log und bei Fehlern im Fehlerprotokoll (Text und Menge über `lib/widget-log.js`). Debug-Schalter je Widget: `GET /api/widget/settings`, `POST /api/admin/widgets/debug`, Datei `widget_debug.json`, Konsole `widgets show|debug`. Teil `clients` der Übersicht. Regeln und Lichter in `lib/clients.js`; `core/http.js` und `core/auth.js` nutzen daraus die Prüfung der Angaben für ihre Logzeilen. `ctx`: `sanitize`, `writeJson`, `isLocalWidgetRequest`, `requireAdminWrite`, `adminJsonLimit` |
| `modules/admin/` (ADR 0018, Spec `webkonsole.md`) | `createAdminModule` (Schritt 4). Inhalt:<br>• Seite `/TwitchCompanionAdmin` (nur `public/admin`), `GET /api/admin/overview`, Live-Log, Fehlerprotokoll<br>• `POST /api/admin/modules`, `POST /api/admin/chat/sender`, Beenden und Neustart<br>• `GET /status`<br>• Die Webkonsole sammelt nur ein: Felder und Teile der übrigen Bereiche kommen über `statusFields`, `overviewFields` und `overview` der Module<br>• Konstanten `ADMIN_*`, `SERVER_RESTART_EXIT_CODE`; RAM `exitRequested`<br>`ctx`: `server` (Version, Port, Startzeit, über AuthServer.cmd gestartet, Home Assistant eingerichtet), `access` (`core/http.js`), `log`, `errorLogMax`, `state`, `chat`, `chatSenderValues`, `auth` (`loadTokens`, `loadBotConfig`, `twitchApi`), `eventsubConnected`, `unhandledErrors`, `parts`, `beforeExit` (Dienste und Module geordnet beenden), `adminJsonLimit`. Der Schutz von `/api/admin` (`requireAdminApi`, `requireAdminWrite`) liegt in `core/http.js`, nicht im Modul: Auch andere Module haben dort Endpunkte |

`/api/deck` (Stream-Deck-Übersicht) ist seit Issue #157, Schritt 3, das Modul `modules/deck/`; der Clip-Moment (Fahrplan-Schritt 7) kommt dort dazu.

**Absicherung der Regeln (ADR 0027, Nachtrag, Abschnitt 8):** `test/architektur-test.js` läuft in der Testreihe und damit in der CI. Er prüft in `server.js`, `core/`, `lib/` und `modules/`:
- Module importieren kein anderes Modul.
- Der Kern importiert keine Module.
- `lib/` importiert weder Kern noch Module.
- Niemand importiert `server.js`.
- Es gibt keine Zyklen.
- Jedes `require` hat einen festen Pfad.
- `axios`, `ws`, `http` und `https` lädt nur `server.js` (`http` nur für `http.createServer`).
- Es gibt kein `import()`, kein `createRequire` und kein eingebautes `fetch()` (Zwischenprüfung Z6). Das wären Wege am Import-Check und an `twitchApi` vorbei.
- `server.js` behandelt keinen Konsolenbefehl selbst; die des Kerns stehen in `core/console.js` (`CORE_COMMANDS`). `SERVER_CHAT_COMMANDS` nennt genau die Chat-Befehle, die `server.js` selbst behandelt (Z8). Seit dem Umzug von `!raidstats` ist `SERVER_CHAT_COMMANDS` leer. Sonst könnte ein Modul einen Befehl doppelt belegen oder die Chat-Brücke einen Serverbefehl an Verbraucher weitergeben.
- Jedes gesendete oder von einem Modul gehörte interne Ereignis steht im Katalog unter „Interne Ereignisse“, und jedes dort genannte wird gesendet.
- Außerhalb von `core/store.js` gibt es keine direkten Schreibzugriffe (`writeFileSync`, `writeFile`, `appendFile…`, `createWriteStream`). Seit 28.11.2026 ist die Liste der Ausnahmen (`KNOWN_WRITES` im Test) leer; vorher waren es 15 Altlasten.

`npm run check` (`scripts/check.js`) prüft die Syntax aller projekteigenen JS-Dateien. Die CI nutzt denselben Befehl.

**Vertragsschnappschuss (ADR 0027, Nachtrag, Abschnitt 1):** `test/vertrag-test.js` startet den Server mit Attrappen. Er vergleicht, was der Server nach außen zeigt, mit `test/vertrag/basis.json`. Bis zum 09.12.2026 war das der Ausgangsstand des Umbaus `5e44516`; seit Issue #157 ist es der Stand nach Release 1.3.0 und den Funktionen danach:
- Ausgabe von `help`
- Routen mit Methode
- EventSub-Abos mit Typ, Version und Bedingung
- Felder und Typen von `/api/admin/overview`
- Home-Assistant-Payloads für `follow`, `sub`, `gift` und `topic_active`
- das Startlog, mit normalisierten Zahlen, IDs und dem wechselnden Hinweis von dotenv

Die Reihenfolge zählt seit Issue #157 nicht mehr: Routen mit verschiedenen Pfaden sind unabhängig, Abos sind Twitch egal, die Hilfe ist Anzeige. Wo sie fachlich zählt (Empfänger einer Nachricht), prüfen das eigene Tests.

**Gewollte Änderung:** Vergleichsdatei im selben PR neu aufnehmen, `node test/vertrag-test.js server.js aufnehmen test/vertrag/basis.json`; der Diff der Datei zeigt die Änderung. `ERLAUBT` im Test bleibt für Ausnahmen und ist im Normalfall leer.

**Vertrag je Modul (Issue #157, Schritt 1c):** `test/modulvertrag-test.js` erzeugt jedes Modul ohne Server mit einem Platzhalter-`ctx` (`test/modul-vertrag.js`) und vergleicht, was es anmeldet, mit `modules/<name>/vertrag.json`: Rolle, `middleware`, Routen je Phase, Konsolen- und Chat-Befehle mit Hilfe, EventSub-Typen und Abos (Typ, Version, Felder der Bedingung), Zeilen nach dem Welcome, interne Ereignisse, Effekttypen, Schalter, Chat-Funktionen, stille Pfade, Haken, die Felder von `statusFields` und `overviewFields` und die Startzeilen. Ein neues Modul bringt seine Datei mit (`node test/modulvertrag-test.js server.js aufnehmen <name>`). Der Vertragstest lässt alles aus, was in diesen Dateien steht, und prüft nur Kern und `server.js`; der Golden Master nimmt neue Zeilen, Abos und Felder hin, die ein Modul angemeldet hat, und prüft alles Bestehende weiter. Seit der Nachmessung (11.12.2026) nehmen beide auch Modul-Schalter (Übersicht, `/status`, `modules.json`), Chat-Funktionen (`chat_senders`, `bot show`), `/status`-Felder, Startzeilen (gleicher Anfang wie in `vertrag.json`, z. B. „Probe:“) und an die Kategorie-Zeile angehängte Hinweise hin; Fehlendes und Geändertes melden sie weiter. Probe: Ein Wegwerf-Modul mit allen Haken änderte nur seinen Ordner, seinen Modultest und die Anmeldung in `server.js`; alle zentralen Tests blieben grün, und 6 eingebaute Fehler (geänderte Start-, Kategorie- und Bot-Zeilen, entfernter Schalter, nicht angemeldete Zeilen) wurden erkannt.

**Modultests ohne Server (Issue #157, Schritt 2):** `test/module/<name>-test.js` setzt ein Modul allein in den echten Modul-Host (`core/modules.js`), an eine eigene Express-App, mit echtem Ereignisbus und Stand (`core/events.js`, `core/state.js`) in einem eigenen Arbeitsverzeichnis (`test/modul-hilfe.js`). Twitch läuft über den echten Client mit der Drosselung des Betriebs, nur die HTTP-Schicht darunter ist eine Attrappe; Chat-Versand, Shoutout, Effekte und Zähler schreiben mit. Geprüft wird über die Haken wie in `server.js`: Routen, Chat-Nachrichten (erst EventSub-Empfänger, dann Chat-Befehle), EventSub, Konsole, interne Ereignisse. `test/run-all.js` nimmt jede Datei in `test/module/` von selbst mit.

**Golden Master (ADR 0027, zweiter Nachtrag, Befund Z1):** `test/golden-test.js` prüft die Inhalte, nicht nur die Form. Er spielt einen festen Ablauf ab:
- Stream beginnt, Kategorie wechselt
- Chat mit Whitelist-Begrüßung, `!privat`, `!BdU` und `!soldbuch`
- Follow (doppelt), Sub, Gift-Bomb, Shoutout, Raid (doppelt zugestellt), danach `!raidstats`
- Wette und Abstimmung bis zur Ergebniszeile
- Intro-Topics, 14 Konsolenbefehle, Modul-Schalter und Effekt-Modus über die Webkonsole
- Stream endet

Dabei vergleicht er mit `test/vertrag/golden-basis.json` (bis 09.12.2026 `5e44516`, Issue #157):
- jede ausgehende Anfrage samt Body, also alle Chat-Texte und Home-Assistant-Payloads
- die Antworten aller GET-Routen ohne Parameter und der POST-Aufrufe, mit Werten
- die Laufzeitdateien danach
- alle Logzeilen außer `[HTTP]`
- grob den Abstand der Effekte: mindestens 3,5 s

Verglichen wird als Menge, weil gleichzeitige Abläufe je Lauf leicht anders verschränkt sind. Zeitstempel, Dauern, Prozess-ID, Port, die eigene Version und Zeiträume (Quartal, Jahr) sind normalisiert, `Math.random` steht fest auf 0. Gewollte Änderungen nehmen die Vergleichsdatei im selben PR neu auf: `node test/golden-test.js server.js aufnehmen test/vertrag/golden-basis.json`.

Gegenprobe beim Einführen: Ein geänderter Ranglistentext, ein Effekt-Abstand von 1 statt 4 s, ein umbenanntes Feld in `/api/privacy/optouts` und ein geänderter Begrüßungstext werden je erkannt.

### Besitz des Zustands

Nach ADR 0027, Nachtrag, Abschnitt 4, bekommt jede veränderliche Variable auf oberster Ebene von `server.js` genau einen Besitzer. Andere Bereiche lesen und ändern sie nur über dessen Funktionen.
- **Vor dem Umbau** (`5e44516`): 34 Variablen. Korrigiert nach der Zwischenprüfung vom 29.11.2026; hier stand zuvor 29, das war der Stand nach Schritt 3a.
- **Nach Schritt 3b:** 27; `chatSenders` und `botLastError` liegen in `core/chat.js`.
- **Nach Schritt 3c:** 23.
- **Nach Schritt 3d, Teil 1:** 21.
- **Nach den Kerndiensten (Z7):** 18.
- **Nach dem Modul BdU-Chat (Schritt 4):** 10.
- **Nach dem Modul UBOAT-Soldbuch (Schritt 4):** 8. `uboatCrew` und `uboatSavesDir` waren Konstanten und liegen ebenfalls im Modul.
- **Nach dem Modul Wette und Abstimmung (Schritt 4):** 5, mit diesen Besitzern.

| Variable(n) | Besitzer | Stand |
|---|---|---|
| Modul-Schalter (bisher `moduleSwitches`), Kategorie (bisher `currentCategory`, `currentCategoryChangedAt`, `currentCategoryConfirmedAt`) | `core/state.js` | umgezogen (3c) |
| `eventSubWs`, `eventSubReconnectTimer` (jetzt `activeWs`, `reconnectTimer`) | `core/eventsub.js` | umgezogen (3d) |
| `httpDebug` | Kern, Konsole (`core/console.js`) | offen |
| `bduLastAcceptedAt`, `bduLastWarningAt`, `bduLastErrorNoticeAt`, `bduSilenceUntil`, `bduSilenceEndedAt`, `bduDailyKey`, `bduDailyCount`, `bduRequestCounter` (jetzt ohne Präfix `bdu`) | `modules/bdu/` | umgezogen (4) |
| `uboatHistory`, `uboatHistoryPreview` (jetzt `history`, `historyPreview`) | `modules/uboat/` | umgezogen (4) |
| `chatResults`, `consumerPollLastStart`, `consumerPollScopeMissing` | `modules/predictions/` | umgezogen (4) |
| `lastRaidstatsCommandAt`, `lastRaidGreetingSentAt`, `isProcessingQueue` | `modules/raid/` | umgezogen (4) |
| `effectMode`, `isProcessingEffectQueue`, `lastEffectSentAt` (jetzt `mode`, `isProcessing`, `lastSentAt`) | `core/effects.js` | umgezogen (Z7) |
| `adminExitRequested` (jetzt `exitRequested`) | `modules/admin/` | umgezogen (4) |

Die `!privat`-Liste (`privacyOptouts`) war eine Konstante mit veränderlichem Inhalt und liegt jetzt ebenfalls in `core/state.js`. Konstanten mit veränderlichem Inhalt (`Map`, `Set`, Listen, Objekte) ziehen mit ihrem Bereich um. Stand nach Schritt 3d (Zwischenprüfung 29.11.2026), ohne die Tracker aus `lib/`:

| Konstante(n) | Besitzer |
|---|---|
| `pendingBursts`, `effectQueue` (jetzt `queue`) | `core/effects.js` (umgezogen, Z7) |
| `chatBridgeClients`, `chatBridgeLastSend` (jetzt `clients`, `lastSend`) | `modules/chat-bridge/` (umgezogen, Schritt 4) |
| `raidQueue` | `modules/raid/` (umgezogen, Schritt 4) |
| `shoutedOutThisSession` (jetzt `wasShoutedOut`, `markShoutedOut`, `unmarkShoutedOut`, `clearShoutouts`) | `core/state.js` (Schritt 4, statt wie geplant Modul `whitelist`: Raid-Begrüßung und Whitelist lesen und ändern den Merker beide); geleert bei `stream.online` durch `modules/whitelist` |
| `lastPrivacyCommandByUser` (jetzt `lastCommandByUser`) | `modules/privacy/` (umgezogen, Schritt 4) |
| `bduClients`, `bduPending`, `bduAcceptedByUser` (jetzt `clients`, `pending`, `acceptedByUser`) | `modules/bdu/` (umgezogen, Schritt 4) |
| `karteiPrivacyNames` (jetzt `names`) | `core/privacy-names.js` (Schritt 4, statt wie geplant Modul `kartei`: Kartei und UBOAT nutzen die Namen der `!privat`-Zuschauer beide) |
| `uboatLastAnswerByUser` (jetzt `lastAnswerByUser`) | `modules/uboat/` (umgezogen, Schritt 4) |

### Interne Ereignisse (Stand 13.12.2026)

`core/events.js` (`createEvents`, Schritt 3c) ist der interne Ereignisbus.
- **Ablauf:** `server.js` erzeugt ihn und gibt ihn an `createModuleHost({ events })`. Erzeuger rufen `events.emit(name, daten)`. Module hören über ihr `on` und werden beim Anmelden eingetragen.
- **Fehler:** Jeder Empfänger läuft für sich. Ein synchroner Fehler oder ein abgelehntes Promise erscheint als `[Module] <name>: Fehler bei Ereignis <ereignis>: <text>` im Log und Fehlerprotokoll. Er hält weder die übrigen Empfänger noch den Aufrufer auf. `emit` wartet nicht auf asynchrone Empfänger.
- **Regeln** (ADR 0027, Nachtrag, Abschnitt 6):
  - Ein Ereignis benachrichtigt beliebig viele Empfänger. Eine Anfrage mit Antwort ist ein direkter Aufruf eines Kerndienstes.
  - Ein Empfänger löst kein weiteres Ereignis aus, außer diese Tabelle nennt die Kette und ihr Ende.
  - Ein neues Ereignis kommt nur mit einer Zeile hier dazu. Der Architekturtest prüft das: Jedes gesendete und jedes von einem Modul gehörte Ereignis steht hier, und jedes hier genannte wird gesendet.

| Ereignis | Erzeuger | Bedeutung, Daten | Empfänger |
|---|---|---|---|
| `stream.new` | `modules/stats`, EventSub `stream.online` | Eine neue Stream-Session beginnt, keine Wiederaufnahme nach Unterbrechung. Ohne Daten. | `topics`: Intro-Topics von vorn |
| `broadcaster.login` | `server.js`, Rückruf `onBroadcasterLogin` von `core/auth.js` nach gespeichertem Broadcaster-Login | Der Broadcaster hat sich neu angemeldet (neuer Token, ggf. neue Scopes). Ohne Daten. | `predictions`: Abstimmungen für Verbraucher dürfen wieder bei Twitch starten (Merker „Scope fehlt“ zurück) |
| `poll.result` | `modules/predictions`: Endstand einer Abstimmung, die ein Verbraucher gestartet hat (Teil C) | `{ client, status, data }`; `data` ist das Ereignis `poll_result` für den Verbraucher (`lib/consumer-polls.js`). Einmal je Auftrag. | `chat-bridge`: stellt es an die Verbindungen dieses Verbrauchers zu und loggt „Ergebnis an … gemeldet“ bzw. „… verworfen: nicht verbunden“ |
| `uboat.crew` | `modules/uboat`: nach jedem eingelesenen Spielstand (auch nach `uboat nachlesen übernehmen`) und nach `uboat map`/`unmap` | Stand der Crew für andere Bereiche: `{ hasData, crew, map }`. `crew` ist der Stand aus `lib/uboat-crew.js` (`getState()`), `map` die Zuordnung Login → Name im Spiel. Die Empfänger merken sich den Stand und rufen das Modul nicht auf. | `kartei`: merkt den Stand, stößt eine Veröffentlichung an (nur bei geändertem Inhalt, Abstand 10 min) |
| `privacy.changed` | `modules/privacy`, `!privat` im Chat | Ein Zuschauer hat den Privatmodus umgeschaltet: `{ userId, login, name, on }`. Die Liste in `core/state.js` ist dann schon geändert, gespeichert wird sie direkt danach. | In dieser Reihenfolge: `chat-bridge` (Ereignis `privacy` an die Verbraucher, beim Einschalten aus den aktiven Chattern); `core/privacy-names.js` merkt Login und Namen (`listenTo`, von `server.js` an dieser Stelle eingehängt); `kartei` stößt eine Veröffentlichung an, beim Einschalten sofort |
| `module.switched` | `core/state.js`, `switchModule` (Konsole, Webkonsole) | Ein Modul-Schalter wurde betätigt: `{ key, on, changed }`. `changed` ist `false`, wenn der Schalter schon so stand. | `topics`: blendet bei eigenem Schalter aus bzw. ein. `bdu`: verwirft beim Ausschalten offene Anfragen. `uboat`: gibt beim Einschalten ohne `UBOAT_SAVES_DIR` einen Hinweis. `kartei`: gibt ohne Repository und Token einen Hinweis bzw. stößt eine Veröffentlichung an |

**Noch in `server.js`:**

| Bereich | Funktionen / Zustand |
|---|---|
| Tokens und Twitch-API (ADR 0024) | in `core/auth.js` (siehe oben); `server.js` übernimmt `tokenStore`, `twitchApi`, `loadTokens`, `getValidAccessToken` und behält `createEventSubSubscription`. `lib/twitch-api.js`: `createTokenStore` (`get`, `set`, `expiresAt`, `refresh` – nur eine zur Zeit, `getValidAccessToken`), `createRateLimiter` (`acquire`, `stats`), `createTwitchApi` (`get`, `post`, `patch`, `delete`, `stats`). Alle Helix-Anfragen laufen über `twitchApi` |
| Zugriffsschutz (ADR 0013) | in `core/http.js` (siehe oben); dazu der Schutz der Webkonsole (`requireAdminApi`, `requireAdminWrite`, `adminPageGuard`) |
| Login (ADR 0013, 0017) | in `core/auth.js` (`createLoginState`, `takeLoginState`, RAM `pendingLogins`: state → Art, einmal gültig); nur lokal über `requireLocalRequest` aus `core/http.js` |
| Bot-Account (ADR 0017) | Datei, App-Token und Freigabe in `core/auth.js`; Versand über den Bot, Absender je Funktion und letzter Bot-Fehler in `core/chat.js`. In `server.js` nur `CHAT_FEATURES`, `CHAT_FEATURE_ORDER` und `CHAT_SENDER_DEFAULTS` der Bereiche, die noch hier stehen |
| Raid-Tracking | umgezogen nach `modules/raid/` (siehe oben): `loadRaidLog`, `saveRaidLog`, `getPeriodKey`, `getPeriodWord`, `trackRaid`, `getRanks`, `getLeaderboardText`, `pick` |
| Whitelist (ADR 0015) | umgezogen nach `modules/whitelist/` (siehe oben) |
| Letzter Stand aus EventSub | `lib/live-state.js` (`createLiveStateTracker`: Stand nur im Arbeitsspeicher, Ausgangsstand je Verbindung, Kontrolle nach `…_RECHECK_MS` ohne Ereignis, solange offen; ein früherer Zustand ersetzt nie einen späteren derselben ID; bei gleichem Status kein Stand mit kleinerem Fortschritt, `progressOf`, Meldung über `onStale` (#178); eine andere ID nur, wenn sie nicht früher begonnen hat, `startKey`) |
| Wette (Prediction) | umgezogen nach `modules/predictions/` (siehe oben). `lib/prediction-state.js` (`createPredictionTracker`, Felder aus `channel.prediction.*` und Helix) |
| Abstimmung (Poll) | umgezogen nach `modules/predictions/` (siehe oben). `lib/poll-state.js` (`createPollTracker`, Felder aus `channel.poll.*` und Helix) |
| Ergebniszeilen | umgezogen nach `modules/predictions/` (siehe oben). `lib/result-messages.js` (`predictionResultMessage`, `pollResultMessage`: Texte wie in den Widgets; `createResultAnnouncer`: einmal je ID, nur wenn vorher offen gesehen). |
| Sub-Goal | umgezogen nach `modules/subgoal/` (siehe oben) |
| Event-Log, Effekt-Modus | in `core/effects.js` (siehe oben); Konsole `events`/`effects` und die Endpunkte in `modules/effects/`. Übersicht und `/status` lesen `effect_mode`, `effect_queue_length` und `recent_effects` über die Haken des Moduls; die Startzeile „Effekt-Modus beim Start“ schreibt `core/start.js` |
| Modul-Schalter | in `core/state.js` (siehe oben). `server.js`: `MODULE_ORDER`, `MODULE_NAMES` und `MODULE_OFF_TEXT` (nur noch `kartei`), Kurznamen `switchModule` und `moduleStateLabel` aus `state`, Empfänger von `module.switched` für `kartei`. Abgefragt über `state.isEnabled` in der Stream-Kartei, der Webkonsole und den Modulen |
| Effekt-Queue | in `core/effects.js` (siehe oben). Follow, Sub und Gift lösen `modules/effects/` aus, die Topic-Effekte `modules/topics/`. Still und Text der Logzeile je Typ melden beide über `effectTypes` an (seit Schritt 4; vorher `describeEffect` und `SILENT_EFFECT_TYPES` in `server.js`) |
| Intro-Topics (ADR 0020, 0021) | umgezogen nach `modules/topics/` (siehe oben). `server.js`: `moduleHost` (Anmeldung); `DECK_PATH` kommt aus `modules/deck/` und geht als `ctx.deckPath` an Topics (still im HTTP-Protokoll). `lib/topics.js`: `createTopics` (`getState`, `getConfig`, `next`, `back`, `toggle`, `reset`, `setItems`, `setDisplay`, `notifyEnabledChanged`), `validateItems`, `validateDisplay` |
| Entdoppelung | Nachrichten (`message_id`) in `core/eventsub.js`. Effekte je Nutzer in `modules/effects/` (`recentSubByUser`, `recentFollowByUser`) mit `wasRecentlyTriggered` aus `lib/recent.js` (auch für die Abklingzeit von `!soldbuch`) |
| Logging | `logIfChanged` und HTTP-Protokoll aus dem Kern (`core/log.js`, `core/http.js`; unterdrückt direkt aufeinanderfolgende identische `[HTTP] …`-Zeilen). Abrufe der Webkonsole und Widget-Leseendpunkte melden die Module über `quiet`; die der Webkonsole sind immer still, die der Widgets (nur mit `http debug on` im Protokoll), `/token` und Antworten ab 400 immer sichtbar; RAM: `httpDebug` |
| Statistik (ADR 0019) | Dienst in `core/stats.js`, Bedienteile in `modules/stats/` (siehe oben). `server.js`: Kurzname `streamSession` (Kategorie der Stream-Session, Abschluss beim Beenden). `lib/stats.js` außerdem `isCountedChatter(evt, excludedLogins)` (auch für die aktiven Chatter von `chat-bridge`). `lib/stats.js`: `createStats` (`count`, `snapshot`), `streamMetricKeys`, zentrale Liste `METRICS`. `lib/stream-session.js`: `createStreamSession` (`onOnline`, `onOffline`, `onRaidOut`, `closeManually`, `ensureArchived`, `reconcile`, `setCategory`, `count`, `noteChatter`, `anonymize`, `noteViewers`, `tick`, `flush`, `snapshot`; Optionen `onClose` für das Archiv, `isPrivate` und `anonName` für `!privat`, `maxViewerMinutes`), `viewerSummary`. `lib/stream-reports.js`: `createStreamReports` (`archive`, `list`, `totals`, `text`, `remove`, `exists`, `anonymize`), `reportIdFor`, `reportWarnings`, `isReportId`, `CLOSE_REASONS`. Umgezogen nach `modules/stats/`: `recordPollEnd`, `recordPredictionEnd`, `overviewStream`, `withReportState`, `statsWithReportState`, `pollStreamViewers` (ADR 0023), Abos; RAM: `streamViewers` |
| `!privat` (ADR 0022) | Liste in `core/state.js`, Befehl und Endpunkt in `modules/privacy/` (siehe oben). `server.js`: Kurzname `isPrivateUser` aus `state`, Empfänger von `privacy.changed` für `core/privacy-names.js`. `lib/privacy.js`: `anonymizeChatter`, `freeAnonKey`, `isAnonKey` |
| Live-Log (ADR 0018) | in `core/log.js` (siehe oben); `modules/admin/` nutzt Puffer, Verbindungen und Fehlerprotokoll für `/api/admin/log/stream` und `/api/admin/log/errors` |
| EventSub | Verbindung in `core/eventsub.js` (siehe oben). `server.js`: Anmeldung der Schritte nach dem Welcome und der Empfänger (Abschnitt „EVENTSUB – ANMELDUNG“), Kurzname `createEventSubSubscription`, `subscribeToChat`, `subscribeToChannelUpdate`. Die Abos der Statistik (ausgehende Raids, `stream.online`, `stream.offline`, Shoutouts) seit Schritt 4 in `modules/stats/`. Follow, Sub und Gift samt Protokollzusätzen (`describeSubEvent`, `describeSubNotice`, ADR 0008) seit Schritt 4 in `modules/effects/`. Der Zeitgeber für die Keepalive-Überwachung (`armKeepalive`) liegt in `core/eventsub.js` |
| Chat | `isModOrBroadcaster` (auch für `modules/raid`), `formatDateDe`; Kurznamen `sendChatMessage` und `sendShoutout` aus `core/chat.js`. Eigene Chat-Befehle hat `server.js` nicht mehr (`SERVER_CHAT_COMMANDS` leer) |
| Kategorie | Wert und Zeitpunkte in `core/state.js` (siehe oben). Abo, Abruf beim `session_welcome` und `channel.update` in `core/channel.js` (Issue #157, Schritt 3); Logzeile mit den Hinweisen der Module (Haken `categoryNote`, z. B. Stand des Soldbuchs), Kategorie der Stream-Session |
| UBOAT-Soldbuch (ADR 0016) | umgezogen nach `modules/uboat/` (siehe oben). Startzeile über den Haken `startLines`. `lib/uboat-crew.js`: `createUboatCrew` (`start`, `stop`, `reload`, `getState`, `hasData`, `findMember`, `formatAkte`; Option `onLoad` nach jedem eingelesenen Spielstand), `normalizeName` (auch für die Stream-Kartei); intern `STATUS_LABELS`, `WOUNDED_STATUS_LABELS`; RAM: gelesener Spielstand und Crew. `lib/uboat-save.js`: `parseSave`, `parseLocales` (Aufruf `node lib/uboat-save.js <Spielstand> [Locales.dat]` zur Diagnose) |
| BdU-Chat (ADR 0014) | umgezogen nach `modules/bdu/` (siehe oben). Startzeile „BdU-Chat: …“ über den Haken `startLines` |
| Chat-Brücke (ADR 0025) | umgezogen nach `modules/chat-bridge/` (siehe oben). `lib/chat-bridge.js` (`parseSubscription`, `matches`, `isForwardable`, `chatEvent`, `raidEvent`, `createActiveChatters`). `server.js`: `SERVER_CHAT_COMMANDS` (Spec `chat-bruecke.md`) |
| Stream-Kartei (ADR 0026) | `lib/stream-kartei.js` (`buildUboatCrew`, `contentHash`, `uboatFiles`, `mergeIndex`, Stufe 2 `validateRimworld`, `buildRimworld`, `rimworldHash`, `rimworldFiles`, `createKarteiScheduler` mit `hashOf` und `label`: höchstens alle `STREAM_KARTEI_MIN_GAP_MS`, nur bei Änderung, dringend ohne Abstand, 401/403 sperren bis Neustart); `lib/github-publisher.js` (`createGithubPublisher`: `publish` ersetzt den Zweig `data` durch einen Commit ohne Vorgänger, `readFile`, `tokenExpiresAt`; eigener Client, `server.js` gibt `axios` mit, nicht `twitchApi`). Umgezogen nach `modules/kartei/` (siehe oben); Namen der `!privat`-Zuschauer in `core/privacy-names.js` |
| Raid | umgezogen nach `modules/raid/` (siehe oben): `enqueueRaidEvent`, `processRaidQueue`, `handleRaidEvent`, `build…Message`, `!raidstats`. Ausgehende Raids: `modules/stats/` |
| Sessions | Shoutouts der Session in `core/state.js`, die EventSub-Verbindung in `core/eventsub.js` |
| Konsole | umgezogen nach `core/console.js`: `createConsole` (Eingaben verteilen, Hilfe, Kernbefehle `help`, `http`, `bot`) |
| Status | umgezogen nach `modules/admin/` (`authStatus`, `runtimeStatus`, gemeinsam für `/status` und die Webkonsole) |
| Webkonsole (ADR 0018) | umgezogen nach `modules/admin/` (siehe oben), Schutz in `core/http.js`. Seite: `public/admin/` (`index.html`, `admin.js` mit Reiterliste `TABS`, `admin.css`) |

## 3. Persistierte Dateien (Arbeitsverzeichnis)

Alle Dateien schreibt der Server atomar über `core/store.js`: erst `<datei>.tmp`, dann umbenennen. Die Hilfsdateien sind in `.gitignore` (`*.tmp`).

Personenbezug, Zweck und empfohlene Aufbewahrung je Feld: `docs/DATENKATALOG.md`.

| Datei | Struktur |
|---|---|
| `tokens.json` | `{access_token, refresh_token, broadcaster_id, broadcaster_name, obtained_at, expires_in, expires_at}`; nur beim Start gelesen, danach im Arbeitsspeicher; geschrieben über `tokens.json.tmp` (ADR 0024) |
| `raids.json` | `{ "<Periode>": { "<raiderId>": {name, count, totalViewers} } }`, Periode bis 2026 je Quartal (z. B. `2026-Q4`), ab 2027 je Jahr (z. B. `2027`), ADR 0012 |
| `whitelist.json` | `{ "<userId>": "<userName>" }` |
| `subgoal_cache.json` | `{current, target, title, goalId, status, lastUpdated}` |
| `events.json` | Array, max. 200 Einträge: `{type, ...meta, count, timestamp[, skippedManualTimeout]}` |
| `effect_mode.json` | `{mode}` mit `auto` oder `off`; fehlt die Datei oder ist ungültig (auch das frühere `manual`): `auto` |
| `whitelist_checks.json` | Array, max. 500 Einträge: `{timestamp, userId, userName, result: live\|inaktiv\|unklar, shoutout, lastActiveAt, lastLiveAt, game, error?}` (ADR 0015) |
| `uboat_crew_map.json` | `{ "<twitch_login>": "<Name im Spiel>" }`, Login in Kleinbuchstaben (ADR 0016); fehlt die Datei: leer |
| `uboat_crew_history.json` | Verlauf je UBOAT-Kampagne (`"<Szenario>\|<Startdatum>"`): Startdatum je Feindfahrt, je Person (Umbenennungen über Geburtszeitpunkt, Typ und Eigenschaften erkannt) Namen, gesicherter Lebenslauf (Schlüssel und Argumente) und Nummern der Feindfahrten an Bord (Stream-Kartei 1c, `lib/uboat-history.js`); geschrieben nur bei Änderung; fehlt oder defekt: leer |
| `modules.json` | `{bdu, uboat, topics, kartei}` je `true`/`false` (Modul-Schalter); fehlt die Datei, ein Eintrag oder ist sie ungültig: Modul an. `kartei` wirkt nur mit `STREAM_KARTEI_REPO` und `STREAM_KARTEI_TOKEN` |
| `topics.json` | `{items: [{title}], display: {title, theme, background: {horizontal, vertikal}}, updated_at}` (Intro-Topics, ADR 0021); fehlt oder defekt: Standardwerte. Fortschritt und Sichtbarkeit nur im Arbeitsspeicher |
| `bot.json` | `{bot_id, bot_login, bot_name, authorized_at}` (ADR 0017), keine Tokens; fehlt die Datei: kein Bot, alles als Broadcaster |
| `chat_senders.json` | `{funktion: 'bot'|'broadcaster'}` je Chat-Funktion (Spec `bot-account.md`, „Absender je Funktion“); fehlt die Datei, ein Eintrag oder ist sie ungültig: Vorgabe (BdU und Soldbuch Bot, Rest Broadcaster) |
| `chat_results.json` | `{prediction, poll}` je `true`/`false` (Ergebniszeilen über den Server, Spec `wetten-abstimmungen.md`, Schritt 3b); fehlt die Datei, ein Eintrag oder ist sie ungültig: an |
| `widget_debug.json` | `{<client>: true}` je Widget mit eingeschalteten Debug-Meldungen (Spec `widget-meldungen.md`); nur Namen aus der Liste, geschrieben nur bei einer Änderung; fehlt oder defekt: alle aus |
| `stream_stats.json` | Laufender oder letzter Stream (ADR 0019): `{v, status: none/live/offline/closed, started_at, ended_at, offline_at, close_reason, aborted, late_start, stream_ids, segments[{start,end}], categories[{name,seconds}], tags, counters, chatters{id:{name,count}} (höchstens 1000), viewers[[Minute seit Start, Zuschauer]] (je Minute der höchste Wert, höchstens 2880), report_id, last_saved_at}`; fehlt die Datei, ist sie ungültig oder hat eine andere Version: leer. Höchstens alle 30 s geschrieben, über `stream_stats.json.tmp` |
| `stream_reports/<ID>.json` und `.txt` | Ein Bericht je abgeschlossenem Stream (ADR 0019), ID = Startzeit in Ortszeit, z. B. `2026-11-10_2113` (`-2` usw. bei gleicher Startminute). `.json`: `{v: 1, id, created_at, warnings, summary, state}`, `state` wie `stream_stats.json`; `.txt`: lesbarer Bericht, wird aus der `.json` neu erzeugt, falls er fehlt. Einmal je Stream geschrieben, gelöscht nur über die Webkonsole. Die Summe aller Streams wird beim Lesen gebildet. `!privat` schreibt betroffene Berichte neu (Chatter unter `anon-N` mit Name „anonymer Schlaumeier“) |
| `privacy_optouts.json` | `{ "<userId>": "<ISO-Zeitpunkt>" }` der Zuschauer mit `!privat` (ADR 0022); fehlt die Datei oder ist sie ungültig: leer. Geschrieben über `privacy_optouts.json.tmp` |
| `error_log.json` | Array, max. 1000 Einträge, älteste zuerst: `{at, pid, text}`, Text bereinigt (ADR 0018); fehlt die Datei oder ist sie ungültig: leer. Geschrieben über `error_log.json.tmp` |

Gelesen, nie geschrieben: der neueste `*.save` in `UBOAT_SAVES_DIR` und `..\Data Sheets\UBOAT - Locales.dat` (deutsche Namen). Das Spiel löscht „Data Sheets“ beim Start und legt es beim Speichern neu an; fehlen die Spieltexte, liest der Server sie bei jedem neuen Spielstand erneut (`state.textsMissing`, die Stream-Kartei veröffentlicht dann nicht).

Außerhalb des PCs (Stream-Kartei, ADR 0026): Zweig `data` von `STREAM_KARTEI_REPO` mit `index.json`, `uboat/crew.json` und seit Stufe 2 `rimworld/pawns.json`, `rimworld/colony.json` (Format: Spec `stream-kartei.md`), genau ein Commit, bei jeder Veröffentlichung ersetzt. Keine lokale Datei dafür.

## 4. HTTP-Endpoints

Alle GET außer:
- für Widgets, Programme und Stream Deck: `POST /api/bdu/answer` (ADR 0014), `POST /api/topics/…` (ADR 0020), `POST /api/chat/send` und `POST /api/twitch/poll/start` (ADR 0025)
- für die Webkonsole (ADR 0018, ADR 0019): `POST /api/admin/server/…`, `/whitelist/…`, `/modules`, `/kartei/publish`, `/effects/…`, `/chat/sender`, `/chat/results`, `/topics`, `/topics/action`, `/reports/delete` und `/stream/close`

 Alle Antworten mit `Cache-Control: no-store`.

Zugriffsschutz (ADR 0013):
- Der Server lauscht nur auf `127.0.0.1` und `::1` (`SERVER_HOST`, `SERVER_HOST_V6`; ADR 0013, Nachtrag 14.11.2026). Andere Geräte im Heimnetz erreichen ihn nicht; Home Assistant bekommt nur Webhooks.
- Browser-Anfragen mit `Origin`-Header werden nur von erlaubten Herkünften angenommen, sonst `403 {error, origin}`, bevor ein Endpoint etwas ausführt. Standard: `http://absolute` (OBS-Browser-Source mit „Lokale Datei“) und `null` (Datei per `file://`), dazu immer `http://localhost:<PORT>` und `http://127.0.0.1:<PORT>`. Änderbar über `CORS_ORIGINS`; `*` stellt das alte Verhalten (jede Herkunft) wieder her.
- Anfragen ohne `Origin` (Stream Deck, Home Assistant, Adresszeile des Browsers) sind nicht betroffen.
- OBS-Widgets werden per URL `file:///…` eingebunden (Herkunft `null`), nicht als „Lokale Datei“: Neuere OBS-Versionen sperren Anfragen von `http://absolute` an `localhost`, bevor sie den Server erreichen.
- `/token` antwortet nur auf Aufrufe vom selben Rechner (Loopback-Adresse) mit Host `localhost`, `127.0.0.1` oder `[::1]`, sonst `403`. Der Host-Check verhindert DNS-Rebinding.
- `/TwitchCompanionAdmin` und `/api/admin/…` sind ebenso nur lokal. Für `/api/admin/…` muss ein gesetzter `Origin` zusätzlich genau `http://localhost:<PORT>` oder `http://127.0.0.1:<PORT>` sein; `null`, `http://absolute` und `CORS_ORIGINS` (auch `*`) gelten dort nicht (ADR 0018).

| Pfad | Antwort | Fehler |
|---|---|---|
| `/login` | Redirect zu Twitch OAuth (`SCOPES`, `+` wird zu Leerzeichen; `state`) | 403 bei Aufruf aus dem Netzwerk oder fremdem Host |
| `/login-bot` | Redirect zu Twitch OAuth für das Bot-Konto (`BOT_SCOPES`, `force_verify`, `state`; ADR 0017) | 403 bei Aufruf aus dem Netzwerk oder fremdem Host |
| `/callback?code=&state=` | `state` von `/login`: tauscht Code gegen Tokens, schreibt `tokens.json`, startet EventSub falls nicht verbunden. `state` von `/login-bot`: schreibt nur `bot.json`. Jeder `state` gilt einmal, 10 min | 403 bei Aufruf aus dem Netzwerk oder fremdem Host; 400 ohne gültigen `state` (nichts gespeichert), ohne `code`, bei Bot-Login mit Broadcaster-Konto oder fehlenden Scopes; 500 bei Fehler |
| `/token` | `{access_token, broadcaster_id, client_id, expires_at}` (`expires_at` ISO-Zeit, seit ADR 0024; der Server erneuert 10 min vor Ablauf, Widgets holen sich danach einen neuen Token); loggt einmal je Herkunft und bekanntem Verbraucher `[Token] Ausgabe an Widget-Herkunft: …` | 401 `{error, hint}`; 403 bei Aufruf aus dem Netzwerk oder fremdem Host |
| `/status` | `{authenticated, broadcaster_id, broadcaster_name, token_valid, expires_in_seconds, expires_in_minutes, auto_refresh, eventsub_connected, raid_queue_length, whitelist_count, effect_mode, effect_queue_length, allowed_origins, modules, bot_configured, bot_login, bot_features, bdu_widget_connected, bdu_silence_until, uboat_enabled, uboat_active, uboat_save, uboat_saved_at, pid, started_at, version}` (`modules`: `{bdu, uboat}` Modul-Schalter; `bot_*`: Bot-Account laut `bot.json` und `BOT_FEATURES`; `uboat_enabled`: `UBOAT_SAVES_DIR` gesetzt; `uboat_active`: Kategorie ist UBOAT; `uboat_saved_at`: Änderungszeit des gelesenen Spielstands als ISO-Zeit oder `null`; `bdu_silence_until`: `null`, ISO-Zeit oder „bis Streamstart“; `pid`: Prozess-ID, `started_at`: Startzeit als ISO-Zeit, um bei mehreren Prozessen den antwortenden zu erkennen); ohne Tokens `{authenticated:false, message, pid, started_at}` | – |
| `/TwitchCompanionAdmin` | Webkonsole: statische Dateien aus `public/admin/` (leitet auf dieselbe Adresse mit `/` am Ende; Groß-/Kleinschreibung egal), mit `Content-Security-Policy` ohne Einbettung. Nur lokal | 403 bei Aufruf aus dem Netzwerk oder fremdem Host; 404 außerhalb von `public/admin` |
| `/api/admin/overview` | Felder von `/status` ohne `allowed_origins` und `broadcaster_id`, dazu `{version, port, poll_ms, can_restart (Start über AuthServer.cmd), ha_webhook_configured (nur ja/nein, nie die Adresse), category, recent_effects[{type, count, userName, giftCount, skipped, timestamp}] (letzte 5, neuester zuerst), subgoal{current, target, title, status, lastUpdated}, stream{status, started_at, ended_at, closes_at, close_reason, report_id, report_deleted, warnings, viewers}, twitch_api{last_minute, per_minute, per_second, burst, queued, waited, twitch{limit, remaining, reset_at, seen_at}}}`, `clients` (Name und Version der Verbraucher, Spec `verbraucher-kennung.md`); ohne Tokens `authenticated:false` und die Laufzeitwerte. Erfolgreiche Abrufe erscheinen nicht im HTTP-Protokoll | 403 bei Aufruf aus dem Netzwerk, fremdem Host oder fremder Herkunft |
| `/api/admin/log/stream` | Server-Sent Events für den Live-Log: `retry: 5000`, Ereignis `hello` `{pid, started_at}`, dann der Puffer und jede neue Zeile als `line` `{id, at, level: info/warn/error, text}`, Kommentar-Ping alle 30 s. Texte ohne Secrets, Tokens, Webhook-Adresse und private Adressen | 403 bei Aufruf aus dem Netzwerk, fremdem Host oder fremder Herkunft |
| `/api/admin/log/errors` | `{entries: [{at, pid, text}] (neuester zuerst, höchstens 1000), limit}` aus `error_log.json` | 403 bei Aufruf aus dem Netzwerk, fremdem Host oder fremder Herkunft |
| `/api/admin/stats` | `{enabled, instance: {started_at, uptime_seconds, metrics: [{key, label, value}]}, stream: {status, started_at, ended_at, offline_at, closes_at, close_reason, aborted, late_start, duration_seconds, interruptions, interruption_seconds, categories, tags, unique_chatters, top_chatters, metrics, report_id[, report_deleted]}}` (`report_id` ist `null`, wenn der Bericht gelöscht wurde). Erfolgreiche Abrufe erscheinen nicht im HTTP-Protokoll | 403 bei Aufruf aus dem Netzwerk, fremdem Host oder fremder Herkunft |
| `/api/admin/reports` | `{reports: [{id, started_at, ended_at, duration_seconds, close_reason, aborted, warnings}] (neuester zuerst), totals: {streams, duration_seconds, metrics: [{key, label, value}]}}` aus `stream_reports/`. Erfolgreiche Abrufe erscheinen nicht im HTTP-Protokoll | 403 bei Aufruf aus dem Netzwerk, fremdem Host oder fremder Herkunft |
| `/api/admin/reports/<ID>` | lesbarer Bericht als `text/plain` (`nosniff`) | 400 ungültige ID; 404 unbekannt; 403 wie oben |
| `POST /api/admin/reports/delete` | JSON `{id}`; löscht `.json` und `.txt`, `{ok:true, id}` | 403 und 415 wie die übrigen POST; 400 ungültige ID; 404 unbekannt; 413 zu groß |
| `POST /api/admin/stream/close` | schließt die Erfassung ab („Streamlog beenden“, Grund `knopf`) und archiviert; `{ok:true, stream}` | 403 und 415 wie die übrigen POST; 409 wenn gerade nichts erfasst wird |
| `/api/admin/whitelist` | `{entries: [{id, name}] (nach Namen), count}` | 403 bei Aufruf aus dem Netzwerk, fremdem Host oder fremder Herkunft |
| `POST /api/admin/whitelist/add` | JSON `{user}` (Name, `@Name` oder ID); `{ok:true, entry:{id, name}}` | 403 wie `POST /api/admin/server/…`; 415 ohne JSON; 400 ungültig; 404 Konto unbekannt; 409 schon gelistet; 413 zu groß; 502 Twitch nicht erreichbar |
| `POST /api/admin/whitelist/remove` | JSON `{id}`; `{ok:true, id}` | 403 und 415 wie oben; 400 ungültige ID; 404 nicht gelistet; 413 zu groß |
| `POST /api/admin/effects/mode` | JSON `{mode: auto/off}`; setzt den Modus, `{ok:true, mode}` | 403 und 415 wie die übrigen POST; 400 ungültiger Modus; 413 zu groß |
| `POST /api/admin/modules` | JSON `{module: bdu/uboat/topics/kartei, enabled: true/false}`; `{ok:true, changed, modules:{bdu, uboat, topics, kartei}}` | 403 und 415 wie die übrigen POST; 400 unbekanntes Modul oder kein Wahrheitswert; 413 zu groß |
| `POST /api/admin/kartei/publish` | JSON `{}`; stößt die Stream-Kartei an (nur bei geändertem Inhalt, Abstand 10 min) → `{ok:true, kartei}` (ADR 0026) | 403 und 415 wie die übrigen POST; 409 nicht eingerichtet oder ausgeschaltet |
| `POST /api/admin/chat/sender` | JSON `{feature, sender: bot/broadcaster}`; `{ok:true, changed, chat_senders:[{feature, name, sender}]}` (Spec `bot-account.md`) | 403 und 415 wie die übrigen POST; 400 bei unbekannter Funktion oder unbekanntem Absender |
| `POST /api/admin/chat/results` | JSON `{line: prediction/poll, enabled: true/false}`; `{ok:true, changed, chat_results:[{line, name, enabled}]}` (Spec `wetten-abstimmungen.md`, Schritt 3b) | 403 und 415 wie die übrigen POST; 400 bei unbekannter Zeile oder wenn `enabled` kein Wahrheitswert ist |
| `/api/admin/topics` | Intro-Topics für den Reiter „Topics“: Liste und Anzeige-Einstellungen (`topics.getConfig()`), `state`, `debug`, `clients` (verbundene Anzeigen); strenge Herkunft wie `/api/admin/overview` (ADR 0020, 0021) | 403 wie die übrigen Admin-Endpunkte |
| `POST /api/admin/topics` | JSON `{items?, display?}`: neue Liste und/oder Anzeige-Einstellungen speichern → `{ok:true, …config, state}` | 403 und 415 wie die übrigen POST; 400 ohne `items` und `display` oder bei ungültigen Werten |
| `POST /api/admin/topics/action` | JSON `{action: next/back/toggle/reset}`: bedienen wie die Stream-Deck-Tasten → `{ok:true, state}` | 403 und 415 wie die übrigen POST; 400 unbekannte Aktion; 409 Modul aus |
| `POST /api/admin/server/shutdown` | `{ok:true, pid, at}`, danach endet der Prozess nach 300 ms mit Exit-Code 0 | 403 aus dem Netzwerk, mit fremdem Host, ohne oder mit fremder Herkunft; 415 ohne JSON; 409 wenn er schon endet |
| `POST /api/admin/server/restart` | wie oben, Exit-Code 75; `AuthServer.cmd` startet neu | wie oben; zusätzlich 409 ohne `AuthServer.cmd` |
| `/api/twitch/prediction/current` | `{status:'WAITING'}` oder `{predictionId, title, status, outcomes[{id, title, channelPoints, users, color (BLUE/PINK), topPredictors[{userId, userName, userLogin, channelPointsUsed, channelPointsWon}]}], createdAt, locksAt, endsAt (= endedAt, bisheriger Name), lockedAt, endedAt, predictionWindow (s), winningOutcomeId, updatedAt}` (nicht gesetzte Zeitpunkte und Sieger `null`; Issue #38) für die letzte Prediction, auch bei anderem Status als ACTIVE/LOCKED. Letzter Stand aus EventSub, fragt Twitch nicht (ADR 0023, Spec `wetten-abstimmungen.md`); `channelPointsWon` steht erst nach dem Ende, vorher 0; dazu `clockOffsetMs`, `clockOffsetAt` (Zeitversatz, Spec `wetten-abstimmungen.md`) | keiner; ohne Stand `WAITING` |
| `/api/twitch/poll/current` | `{status:'WAITING'}` oder `{pollId, title, status (ACTIVE, COMPLETED, TERMINATED, ARCHIVED; aus Helix auch MODERATED, INVALID), choices[{id, title, votes, channelPointsVotes, bitsVotes}], channelPointsVoting{isEnabled, amountPerVote}, bitsVoting{isEnabled, amountPerVote}, startedAt, endsAt, endedAt, duration (s), updatedAt}` für die letzte Abstimmung. Letzter Stand aus EventSub, fragt Twitch nicht (ADR 0023, Spec `wetten-abstimmungen.md`, Schritt 2); dazu `clockOffsetMs`, `clockOffsetAt` | keiner; ohne Stand `WAITING` |
| `POST /api/twitch/poll/start` | JSON `{client, title (1–60), choices (2–5 zu je 1–25 Zeichen), durationS (15–1800), channelPointsPerVote?}` → `{ok, pollId, startedAt, endsAt}`; legt über Helix eine Twitch-Abstimmung an, Ergebnis als `poll_result` im Chat-Strom des `client`; Scope `channel:manage:polls`, nur lokal (ADR 0025, Spec `chat-bruecke.md`, Teil C) | `{ok:false, reason, error}`: 400 `invalid`, 403 `forbidden`/`missing_scope`/`not_eligible`, 409 `poll_active`, 415 ohne JSON, 429 `too_fast` (`retryAfterMs`, ein Versuch je 5 s), 502 `twitch_rejected`/`twitch_error`, 503 `not_logged_in` |
| `/api/twitch/stream` | `{live, viewers, updatedAt}`: letzter Stand der Zuschauerabfrage des Servers (alle 30 s, solange live), ohne eigene Twitch-Anfrage; vor dem ersten Stream `{live:false, viewers:null, updatedAt:null}` (ADR 0023) | – |
| `/api/stream/lucky` | `{stream, startedAt, luckyBettors: [{name, net, bets}], bettors, predictions}`: Glückspilz des Abends aus dem erfassten Stream (höchster Reingewinn über 0 aus aufgelösten Wetten, bei Gleichstand alle; `!privat` als „anonymer Schlaumeier“), nur Namen und Punkte, keine IDs; fragt Twitch nicht (Spec `wetten-abstimmungen.md`, Schritt 4) | – |
| `/api/twitch/subcounter` | `{current, target, title, goalId, status, lastUpdated, apiStatus:'OK'}`; lädt von Twitch, wenn `current` im Cache `null` ist | 500 `{error, apiStatus:'ERROR', message}` |
| `/api/homeassistant/events` | `{lastEvent, recentEvents (letzte 20), counts{follow,sub,gift}, totalLogged}`; seit 14.11.2026 nur noch vom eigenen PC erreichbar (Home Assistant nutzt den Endpunkt nicht) | – |
| `/api/effects/mode` | `{mode, queueLength}` | – |
| `/api/uboat/crew` | `{enabled, active, category, source, savedAt, loadedAt, gameVersion, crew[{name, type, typeLabel, characterClass, classLabel, level, experiencePoints, experiencePointsFromLastPatrol, born, decorations, died, traits, skills, status, statusLabel, wounded, woundLabel}]}` (`statusLabel`: „an Bord“, „in Reserve“, „gefallen“ oder `null`; `woundLabel`: „verwundet“, „im Krankenhaus“ oder `null`); ohne `UBOAT_SAVES_DIR` `{enabled:false, active:false, category, crew:[]}` (ADR 0016) | – |
| `/api/topics` | Zustand der Intro-Topics `{enabled, visible, hide_reason, step, total, current, complete, items[{title, status}], display, revision}`. Nur lokal | 403 bei Aufruf aus dem Netzwerk oder fremdem Host |
| `/api/topics/stream` | Server-Sent Events für CheckTalk-Widget und Stream-Deck-Plugin: `retry: 5000`, Ereignis `state` beim Verbinden und nach jeder Änderung, Ping alle 30 s. Nur lokal | 403 wie oben |
| `POST /api/topics/next\|back\|toggle\|reset` | Stream-Deck-Tasten, JSON (Body darf `{}` sein) → `{ok, state}`. Nur lokal, erfolgreiche Aufrufe ohne Log (ADR 0020, 0021) | 403, 404 unbekannte Aktion, 415 ohne JSON, 503 Modul aus |
| `/api/deck` | Übersicht für das Stream-Deck-Plugin `{server, version, actions: {topics: {enabled}, clip: {enabled, stream_live}}}`. Nur lokal | 403 wie oben |
| `/api/privacy/optouts` | `{userIds: [...]}` der Zuschauer mit `!privat`, damit Widgets sie weglassen (ADR 0022). Nur lokal (wie `/token`) | 403 bei Aufruf aus dem Netzwerk oder fremdem Host |
| `/api/bdu/stream` | Server-Sent Events für das Enigma-Widget: `retry: 5000`, Ereignis `hello`, Ereignis `request` mit `{id, text}`, Kommentar-Ping alle 30 s. Nur lokal (wie `/token`) | 403 bei Aufruf aus dem Netzwerk oder fremdem Host |
| `/api/chat/stream?client=&commands=&prefixes=` | Server-Sent Events, nur lokal (ADR 0025): `hello {server, version, client, commands, prefixes, botLogin}`, `chat {messageId, userId, userLogin, userName, text, at, badges{broadcaster, moderator, vip, subscriber}, private}` für passende Nachrichten aus dem eigenen Kanal (ohne Bots, fremden geteilten Chat und `SERVER_CHAT_COMMANDS`), `privacy {userId, userLogin, private, at}` beim Umschalten von `!privat`, `raid {id, at, fromId, fromLogin, fromName, viewers}` je eingehendem Raid an alle (Teil D), `poll_result {pollId, title, status, choices[{id, title, votes, channelPointsVotes}], totalVotes, winners[{id, title, votes}], startedAt, endedAt, at}` an den Verbraucher, der die Abstimmung gestartet hat (Teil C); unbekannte Ereignisse ignorieren; Lebenszeichen alle 30 s | 400 ohne gültige Anmeldung, 403 bei fremdem Host oder fremder Herkunft |
| `POST /api/kartei/rimworld` | Nur lokal (Stufe 2, #98): JSON `{pawns, colony}` der RimWorld-Mod, höchstens 256 KB → `{ok:true, status:'scheduled', nextPublishAt}` oder `{ok:true, status:'unchanged'}`; der Server antwortet sofort, veröffentlicht danach (Spec `stream-kartei.md`, „Stufe 2“) | 400/413/415 `{ok:false, reason:'invalid', error}`, 403 `forbidden` (nicht lokal; fremde Herkunft: allgemeiner Zugriffsschutz), 503 `disabled`/`not_configured` |
| `POST /api/chat/send` | JSON `{feature: rimworld/coinflip, message}` → `{ok, sent, sender}`; Absender nach „Chat-Absender“, höchstens eine Nachricht je Sekunde und Funktion (ADR 0025) | 400 unbekannte Funktion oder leerer Text, 403 fremder Host oder fremde Herkunft, 415 ohne JSON, 429 zu schnell (`retryAfterMs`), 503 ohne Anmeldung des Broadcasters |
| `/api/chat/active` | `{updatedAt, windowMinutes: 60, chatters: [{id, login, name, lastChatAt, moderator, vip, subscriber}]}`, zuletzt aktiv zuerst; wer in den letzten 60 min im eigenen Kanal geschrieben hat, ohne Broadcaster, Bots, fremden geteilten Chat und `!privat`; nur im Arbeitsspeicher, nur lokal (ADR 0025, Teil B) | 403 fremder Host oder fremde Herkunft |
| `/api/twitch/channel` | `{category, categoryChangedAt, live, updatedAt}`: Kategorie aus `channel.update` bzw. Abruf beim Verbinden, ohne eigene Twitch-Anfrage; nur lokal (ADR 0025, Teil B) | 403 fremder Host oder fremde Herkunft |
| `POST /api/bdu/answer` | JSON `{id, status: ok/quota/error, text?, error?}`; `ok` postet die Antwort als Reply (über DerBdu ohne Präfix, als Broadcaster mit „FT vom BdU: “), `quota` startet Funkstille; Antwort `{ok:true}`, bei `quota` `{ok:true, silenceUntil}` (Millisekunden-Zeitstempel; beim Tageskontingent `null`, weil intern `Infinity`). `ok` ohne Text wird wie `error` behandelt. `error` und keine Antwort binnen 120 s: Störungsmeldung als Reply (höchstens alle 2 min, nicht während der Funkstille), Anfrage nicht angerechnet (Issue #99). Nur lokal | 404 bei unbekannter/abgelaufener `id`; 403 wie oben |

## 5. Konsolenbefehle

| Befehl | Wirkung |
|---|---|
| `whitelist add <id> <name>` | Nutzer per ID und Name eintragen |
| `whitelist add <id>` | Name per API auflösen |
| `whitelist add @<name>` | ID per API auflösen |
| `whitelist remove <id>` | Eintrag entfernen |
| `whitelist list` | Whitelist anzeigen |
| `whitelist checks` | Letzte 20 Auffälligkeiten der Aktivitätsprüfung (live beim Chatten, inaktiv, unklar) |
| `subgoal refresh` | Sub-Goal von Twitch laden |
| `subgoal show` | Gecachten Stand anzeigen |
| `events show` | Letzte 10 Log-Einträge anzeigen |
| `effects mode <auto\|off>` | Effekte ein- bzw. ausschalten und speichern |
| `effects show` | Modus und Queue-Länge anzeigen |
| `bdu show` | BdU-Chat: Widget verbunden, Funkstille, offene Anfragen, Tageszähler, nächste mögliche Annahme |
| `bdu silence off` | BdU-Chat: Funkstille sofort aufheben |
| `bdu activate` / `bdu deactivate` | BdU-Chat ein- bzw. ausschalten, gespeichert in `modules.json`. Deaktiviert: `!BdU` wird still ignoriert (Konsolenzeile), offene Anfragen werden verworfen, späte Antworten des Widgets nicht gepostet; Widget-Verbindung bleibt |
| `uboat show` | UBOAT: Ordner, gelesener Spielstand mit Stand und Spielversion, Kategorie, aktive Mods des Spielstands, Crew mit Zuordnungen, Zuordnungen ohne passendes Crewmitglied |
| `uboat reload` | UBOAT: neuesten Spielstand sofort einlesen |
| `uboat map <login> <Name im Spiel>` | UBOAT: Zuordnung in `uboat_crew_map.json` setzen (Name darf Leerzeichen enthalten) |
| `uboat nachlesen` / `uboat nachlesen übernehmen` / `uboat nachlesen verwerfen` | UBOAT: ältere Spielstände der laufenden Kampagne nacheinander lesen und als Vorschau zeigen (Feindfahrten je Person, Lebensläufe); erst `übernehmen` schreibt `uboat_crew_history.json` (Stream-Kartei 1c) |
| `uboat verlauf <Name>` | UBOAT: frühere Namen, Geburtsdatum, Feindfahrten und Lebenslauf (mit Quelle) einer Person; aus der offenen Vorschau, sonst aus dem Verlauf; speichert nichts |
| `uboat unmap <login>` | UBOAT: Zuordnung entfernen |
| `kartei show` / `kartei publish` / `kartei activate` / `kartei deactivate` | Stream-Kartei (ADR 0026): Stand (Repository, Website, letzte Veröffentlichung, wartende Änderung, Fehler, Ablauf des Tokens; Zeile „RimWorld:“ mit letztem Stand der Mod und Veröffentlichung), Veröffentlichung anstoßen (nur bei Änderung, Abstand 10 min), ein- bzw. ausschalten (gespeichert in `modules.json`) |
| `uboat activate` / `uboat deactivate` | UBOAT-Soldbuch ein- bzw. ausschalten, gespeichert in `modules.json`. Deaktiviert: `!soldbuch` wird still ignoriert; der Spielstand wird weiter eingelesen, `/api/uboat/crew` bleibt aktuell. Ohne `UBOAT_SAVES_DIR` bleibt das Soldbuch trotz `activate` aus |
| `bot show` | Bot-Account: Name und ID, Funktionen über den Bot, letzter Sendefehler; ohne Bot Einrichtungshinweis |
| `bot remove` | `bot.json` löschen, danach sendet wieder der Broadcaster (Freigabe bei Twitch bleibt bis zum Entzug durch das Bot-Konto) |
| `bot sender` / `bot sender <funktion> bot\|broadcaster` | Absender je Chat-Funktion zeigen bzw. umstellen, gespeichert in `chat_senders.json`; „Bot“ wirkt nur mit eingerichtetem Bot |
| `results show` / `results <prediction\|poll> on\|off` | Ergebniszeilen für Wette und Abstimmung zeigen bzw. ein- und ausschalten, gespeichert in `chat_results.json`; aus: Zeile nur im Log |
| `help` | Befehlsübersicht (auch beim Start) |
| `topics show` | Intro-Topics: Modul, Testmodus, Verbindungen, Stand, Liste, Anzeige |
| `topics next` / `back` / `toggle` / `reset` | Intro-Topics bedienen wie die Stream-Deck-Tasten |
| `topics debug on` / `off` | Testmodus bis Neustart: Topic-Effekte, Tastendrücke und HTTP-Aufrufe erscheinen im Log; Event-Log und Statistik bleiben unberührt |
| `http debug on` / `off` | Testmodus bis Neustart: auch erfolgreiche Abrufe der Widget-Leseendpunkte (Wette, Abstimmung, Zuschauer, Sub-Goal, Privat-Liste, Glückspilz) erscheinen im HTTP-Protokoll; Fehler und `/token` erscheinen immer |
| `topics activate` / `topics deactivate` | Intro-Topics ein- bzw. ausschalten, gespeichert in `modules.json` |

Es gibt keinen Konsolenbefehl zum Bestätigen eines Effekts.

## 6. EventSub

Alle Subscriptions werden beim `session_welcome` einer frischen Verbindung angelegt, Reihenfolge wie unten (nicht nach `session_reconnect`, siehe „Verbindungsverwaltung“).

| Typ | Version | Condition | Verarbeitung |
|---|---|---|---|
| `channel.raid` | 1 | `to_broadcaster_user_id` | `modules/chat-bridge` (Ereignis `raid` an die Verbraucher), dann `modules/raid` (zählt `raids`, Begrüßung über die Warteschlange); Abo von `modules/raid` |
| `channel.raid` | 1 | `from_broadcaster_user_id` | `streamSession.onRaidOut` |
| `channel.chat.message` | 1 | `broadcaster_user_id`, `user_id` (je Broadcaster) | `modules/chat-bridge`, dann `!raidstats` (`modules/raid`), `!privat`, `!bdu` (`modules/bdu`), `!soldbuch` (`modules/uboat`), danach als eigener Empfänger `modules/whitelist` (Shoutout für gelistete Streamer) |
| `stream.online` | 1 | `broadcaster_user_id` | `streamSession.onOnline`; danach leert `modules/whitelist` die Shoutouts der Session, `modules/bdu` hebt eine Funkstille wegen Tageskontingent auf, `modules/subgoal` holt den Stand |
| `stream.offline` | 1 | `broadcaster_user_id` | `streamSession.onOffline` |
| `channel.poll.begin`, `.progress` | 1 | `broadcaster_user_id` | `modules/predictions` (`pollTracker.handleEvent`, Stand am Endpunkt); Scope `channel:read:polls` |
| `channel.poll.end` | 1 | `broadcaster_user_id` | `modules/predictions`, danach `recordPollEnd` (`modules/stats`) |
| `channel.prediction.begin`, `.progress`, `.lock` | 1 | `broadcaster_user_id` | `modules/predictions` (`predictionTracker.handleEvent`, Stand am Endpunkt); Scope `channel:read:predictions` |
| `channel.prediction.end` | 1 | `broadcaster_user_id` | `modules/predictions`, danach `recordPredictionEnd` (Statistik) |
| `channel.shoutout.create` | 1 | `broadcaster_user_id`, `moderator_user_id` (Broadcaster) | zählt `shoutouts` |
| `channel.subscribe` | 1 | `broadcaster_user_id` | nur Protokoll (Stufe, geschenkt); Sub-Goal kommt seit Issue #60 aus `channel.goal.*` |
| `channel.subscription.gift` | 1 | `broadcaster_user_id` | nur Protokoll |
| `channel.subscription.message` | 1 | `broadcaster_user_id` | nur Protokoll |
| `channel.chat.notification` | 1 | `broadcaster_user_id`, `user_id` (je Broadcaster) | `modules/effects` (`handleChatNotification`: Sub- und Gift-Effekte) |
| `channel.follow` | 2 | `broadcaster_user_id`, `moderator_user_id` (Broadcaster) | `modules/effects` (Follow-Effekt) |
| `channel.update` | 2 | `broadcaster_user_id` | `setCurrentCategory(category_name)`; kein Scope nötig |
| `channel.goal.begin`, `channel.goal.progress`, `channel.goal.end` | 1 | `broadcaster_user_id` | `modules/subgoal` (nur Typen in `SUB_GOAL_TYPES`); Scope `channel:read:goals` (Issue #60) |

Nach den Subscriptions holt `modules/subgoal` einmal den Ausgangsstand des Sub-Goals, `refreshChannelCategory()` die aktuelle Kategorie per `GET /helix/channels`, danach gleicht `syncStreamWithTwitch()` den Stream-Ablauf per `GET /helix/streams` ab (ADR 0019).
Für jede Notification gilt vorab: Eine bereits gesehene `metadata.message_id` wird ignoriert.

Seit Schritt 3d meldet `server.js` die Abos und Ausgangsstände mit `eventsub.afterWelcome` an, die Empfänger je Typ mit `eventsub.on`, beides in der Reihenfolge dieser Tabelle. Hat ein Typ mehrere Empfänger, laufen sie nacheinander, zum Beispiel bei `channel.poll.end` erst `modules/predictions`, dann die Statistik. Bei `channel.chat.message` kommt zuerst der Empfänger von `modules/chat-bridge` (weiterleiten, aktive Chatter), bei `channel.raid` ebenso vor der Raid-Begrüßung. Danach bleibt die Kette eine Funktion in fester Reihenfolge: Statistik, `!raidstats` (`modules/raid`), `!privat`, BdU, Soldbuch, Whitelist, zuletzt die Chat-Befehle der Module (`moduleHost.handleChat`). Der Vertragstest hält die Abo-Liste gegen `5e44516` fest.

Bekannte Eigenschaften, festgehalten nach der Zwischenprüfung vom 29.11.2026 (Z2, Z12):
- **Empfänger der Module laufen hinter den eingebauten.** Ein Empfänger eines Moduls sieht den Stand nach allen Empfängern von `server.js` für denselben Typ. Eine Angabe wie „vor X“ gibt es nicht, solange kein Bereich sie braucht.
- **Nachrichten werden nicht nacheinander abgearbeitet.** `ws.on('message')` ist asynchron ohne Warteschlange, gleichzeitig eintreffende Nachrichten laufen verschränkt, wie vor dem Umbau. Eine Warteschlange wäre eine Verhaltensänderung; der Nutzer hat am 29.11.2026 entschieden, vorerst keine einzuführen.
- **Synchrone Empfänger einer Nachricht laufen ohne Unterbrechung.** `ws` liefert Nachrichten, die zusammen ankommen, synchron hintereinander. Eine zweite Nachricht kommt erst dran, wenn ein Empfänger der ersten ein Promise liefert, wie vor dem Umbau.
  - Von 3d bis zum Abschlussreview wartete der Verteiler nach jedem Empfänger, auch nach einem synchronen. Damals fiel nur auf, dass der Zähler `shoutouts` in `stream_stats.json` an anderer Stelle stand.
  - Folge, gefunden im Abschlussreview (Befund B1, 04.12.2026): Ein eingehender Raid fehlte in `counters.raids`, wenn im selben Takt ein ausgehender Raid folgte. Der Empfänger von `modules/raid` lief erst nach dem Abschluss der Stream-Erfassung.
  - Seit der Korrektur wartet `core/eventsub.js` nur auf echte Promises. Tests: `core-test` E5 und E6.

### Verbindungsverwaltung (`core/eventsub.js`)

- Die aktive Verbindung (`activeWs`) ist die einzige, deren Ende einen Neuaufbau auslöst. Neue Verbindungen nur über `eventsub.connect()`.
- `session_reconnect`: `connect(reconnect_url)` öffnet eine zweite Verbindung. Die alte bleibt offen, bis die neue `session_welcome` erhält. Dann wird die neue aktiv und die alte geschlossen. Subscriptions werden dabei nicht neu angelegt, Twitch überträgt sie auf die neue Session.
- Scheitert die Reconnect-Verbindung vor dem Welcome, bleibt die alte aktiv.
- Unerwartetes Ende der aktiven Verbindung: nach `EVENTSUB_RECONNECT_DELAY_MS` frische Verbindung zu `EVENTSUB_WS_URL` mit neuen Subscriptions. Es ist höchstens ein Neuaufbau geplant (`reconnectTimer`); `/callback` während der Wartezeit ersetzt ihn.
- Keepalive: Jede Verbindung merkt sich nach `session_welcome` das Intervall `keepalive_timeout_seconds` (fehlt es: `EVENTSUB_KEEPALIVE_DEFAULT_S`). Jede Nachricht (Ereignis, `session_keepalive`, Reconnect) setzt die Frist neu. Kommt länger als Intervall plus `EVENTSUB_KEEPALIVE_GRACE_MS` nichts, wird die Verbindung hart getrennt (`terminate`). Bei der aktiven Verbindung folgt der übliche Neuaufbau, eine nicht aktive wird nur geschlossen.

### Effekt-Auslöser

| Effekt-Typ | Quelle |
|---|---|
| `follow` | `channel.follow`, pro `user_id` einmal je 60 s |
| `sub` | `channel.chat.notification` mit `notice_type` `sub` oder `resub`, pro Nutzer einmal je 60 s; Meldungen mit `is_gift` und Meldungen aus fremdem Shared-Chat-Kanal werden ignoriert |
| `gift` | `notice_type` `community_sub_gift` (ein Effekt, `giftCount` = `total`) oder `sub_gift` ohne `community_gift_id` (`giftCount` 1) |

## 7. Konstanten

Seit ADR 0027 stehen die Konstanten des Kerns in `core/config.js`: `DEFAULT_CORS_ORIGINS`, `LOOPBACK_ADDRESSES`, `LOOPBACK_HOSTNAMES`, `ERROR_LOG_FILE`, `ERROR_LOG_MAX_ENTRIES`, `ADMIN_LOG_BUFFER_LINES`, `ADMIN_LOG_MAX_CHARS`, `LOG_REDACTED`, `LOG_PRIVATE_ADDRESS`; seit Schritt 3a auch `TOKEN_FILE`, `BOT_FILE`, `BOT_SCOPES`, `LOGIN_STATE_TTL_MS`, `APP_TOKEN_REFRESH_MARGIN_MS`, `TOKEN_REFRESH_BUFFER_MS`, `TOKEN_PROACTIVE_REFRESH_MS`, `TOKEN_PROACTIVE_RETRY_MS`, `TOKEN_CHECK_INTERVAL_MS` und `TWITCH_API_*`; seit Schritt 3b `CHAT_SENDERS_FILE`, `CHAT_SENDER_VALUES` und `CHAT_MAX_CHARS`. Alle übrigen stehen weiter oben in `server.js` und ziehen mit ihrem Modul um.

| Name | Wert | Bedeutung |
|---|---|---|
| `SERVER_HOST` / `SERVER_HOST_V6` | `127.0.0.1` / `::1` | Der Server ist nur auf diesem PC erreichbar; fehlt IPv6, nur Hinweis in der Konsole (ADR 0013, Nachtrag) |
| `TWITCH_API_PER_SECOND` / `TWITCH_API_BURST` / `TWITCH_API_PER_MINUTE` | 3 / 20 / 200 | Drosselung aller Helix-Anfragen: im Schnitt 3 je Sekunde, Spitze 20 auf einmal, hart 200 je gleitender Minute (ADR 0024). Gilt auch in allen Tests |
| `TWITCH_API_STARTUP_FREE` | 300 | So viele Anfragen nach dem Start des Servers laufen ohne Zeitgrenze (einmal je Prozess), danach die Grenzen oben; Übergang bis zur automatischen Drosselung (ADR 0024, Nachtrag) |
| `TWITCH_API_MAX_RETRY_WAIT_MS` | 60000 | bei 429 höchstens so lange auf den Reset warten, dann einmal neu versuchen |
| `TOKEN_REFRESH_BUFFER_MS` / `TOKEN_PROACTIVE_REFRESH_MS` / `TOKEN_PROACTIVE_RETRY_MS` / `TOKEN_CHECK_INTERVAL_MS` | 5 min / 10 min / 10 min / 60 s | Anfrage erneuert selbst ab 5 min vor Ablauf; der Server erneuert von sich aus ab 10 min vor Ablauf, nach einem Fehlschlag erst 10 min später wieder; Prüftakt |
| `RAIDSTATS_COOLDOWN_MS` | 30000 | Abstand zwischen `!raidstats` |
| `PRIVACY_COMMAND` / `PRIVACY_ANON_NAME` / `PRIVACY_COMMAND_COOLDOWN_MS` | `!privat` / `anonymer Schlaumeier` / 10000 | Befehl, Anzeigename anonymisierter Chatter, Abklingzeit je Zuschauer (ADR 0022); in `modules/privacy/index.js`, `PRIVACY_ANON_NAME` von dort auch für die Statistik |
| `PRIVACY_FILE` / `PRIVACY_OPTOUTS_PATH` | `./privacy_optouts.json` / `/api/privacy/optouts` | Liste (`PRIVACY_FILE` in `core/config.js`) und Widget-Endpunkt (`modules/privacy/index.js`, wie die Antworttexte `PRIVACY_TEXT_ON` und `PRIVACY_TEXT_OFF`) |
| `MODULES_FILE` | `./modules.json` | Modul-Schalter, in `core/config.js` |
| `RAID_GREETING_MIN_GAP_MS` | 90000 | Abstand zwischen Raid-Begrüßungen |
| `RAID_SHOUTOUT_MIN_VIEWERS` | 3 | Shoutout nach einem Raid erst ab so vielen Zuschauern; soll später in die Einstellungen (#181) |
| `RAID_YEARLY_FROM_YEAR` | 2027 | Ab diesem Jahr Raid-Statistik je Kalenderjahr statt je Quartal |
| `SHOUTOUT_ACTIVITY_WINDOW_DAYS` | 40 | Whitelist-Shoutout nur bei Aktivität in diesem Zeitraum (ADR 0015); diese und die folgenden Whitelist-Konstanten in `modules/whitelist/index.js`, ebenso `ADMIN_WHITELIST_PATH`, `TWITCH_LOGIN_PATTERN` und `TWITCH_ID_PATTERN` |
| `SHOUTOUT_ACTIVITY_STRICT` | `false` | Testphase: bei unklarer Aktivität (kein Video, API-Fehler) trotzdem Shoutout; später `true` |
| `WHITELIST_SHOUTOUT_DELAY_MS` | 2000 | Abstand zwischen Chat-Hinweis und Whitelist-Shoutout |
| `WHITELIST_CHECKS_MAX` | 500 | Einträge in `whitelist_checks.json` |
| `WHITELIST_CHECK_LABELS` | Texte je Ergebnis (`live`, `inaktiv`, `unklar`) | Anzeige in `whitelist checks` |
| `MODULE_ORDER` / `MODULE_NAMES` | `['bdu', 'uboat', 'topics', 'kartei']` / `{}` (seit dem Umzug der Kartei melden alle schaltbaren Bereiche ihren Schalter selbst an) | Reihenfolge aller Schalter; Namen nur der schaltbaren Bereiche, die noch in `server.js` stehen (die Module melden ihre selbst an). Dateinamen der Laufzeitdateien stehen in Abschnitt 3 |
| `EFFECT_BURST_WINDOW_MS` | 2500 | Bündelungsfenster je Effekt-Typ, Timer startet bei jedem Ereignis neu |
| `EFFECT_MIN_GAP_MS` | 4000 | Abstand zwischen zwei Effekten |
| `EVENT_MESSAGE_ID_TTL_MS` | 600000 | Merkdauer von `message_id` (in `core/config.js`) |
| `SUB_DEDUPE_WINDOW_MS` | 60000 | Sub-Effekt pro Nutzer; wie `FOLLOW_DEDUPE_WINDOW_MS`, `SUB_TIER_LABELS`, `CHAT_NOTICES_HANDLED_ELSEWHERE` und `ADMIN_EFFECT_MODE_PATH` in `modules/effects/index.js` |
| `SUB_GOAL_TYPES` | `['subscription', 'subscription_count']` | Goal-Typen, die als Sub-Goal gelten (Abfrage und Goal-Ereignisse); in `modules/subgoal/index.js` |
| `SUB_TIER_LABELS` / `CHAT_NOTICES_HANDLED_ELSEWHERE` | `{1000: 'Stufe 1', …}` / `['raid']` | Protokoll der Sub-Ereignisse; Ankündigungen, die nicht als „nicht ausgewertet“ gemeldet werden |
| `FOLLOW_DEDUPE_WINDOW_MS` | 60000 | Follow-Effekt pro Nutzer |
| `EVENTSUB_WS_URL` | `wss://eventsub.wss.twitch.tv/ws` | Standard-URL für frische EventSub-Verbindungen (in `core/config.js`, wie die drei folgenden) |
| `EVENTSUB_RECONNECT_DELAY_MS` | 5000 | Wartezeit vor Neuaufbau nach Verbindungsende |
| `EVENTSUB_KEEPALIVE_DEFAULT_S` | 10 | Keepalive-Intervall, falls `session_welcome` keines liefert |
| `EVENTSUB_KEEPALIVE_GRACE_MS` | 5000 | Zuschlag, bevor eine stille Verbindung als abgebrochen gilt |
| `DEFAULT_CORS_ORIGINS` | `['http://absolute', 'null']` | Erlaubte Browser-Herkünfte, wenn `CORS_ORIGINS` leer ist |
| `LOOPBACK_ADDRESSES` | `127.0.0.1`, `::1`, `::ffff:127.0.0.1` | Erlaubte Absender-Adressen für `/token` |
| `LOOPBACK_HOSTNAMES` | `localhost`, `127.0.0.1`, `[::1]` | Erlaubte Host-Header für `/token` und die BdU-Endpoints |
| `ADMIN_DIR` | `public/admin` neben `server.js` | Einziger Ordner, den die Webkonsole ausliefert; diese und die folgenden Konstanten der Webkonsole in `modules/admin/index.js` |
| `ADMIN_PAGE_PATH` | `/TwitchCompanionAdmin` | Adresse der Webkonsole im Browser |
| `ADMIN_OVERVIEW_PATH` / `ADMIN_POLL_MS` / `ADMIN_RECENT_EFFECTS` | `/api/admin/overview` / 5000 / 5 | Datenquelle der Hauptseite, Abfrageabstand, Anzahl letzter Effekte |
| `ADMIN_CSP` | `default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` | Header der Webkonsole |
| `ADMIN_SHUTDOWN_PATH` / `ADMIN_RESTART_PATH` | `/api/admin/server/shutdown` / `/api/admin/server/restart` | Knöpfe der Webkonsole |
| `ADMIN_EXIT_DELAY_MS` | 300 | Zeit für die Antwort an die Seite, bevor der Prozess endet |
| `SERVER_RESTART_EXIT_CODE` | 75 | `AuthServer.cmd` startet nur bei diesem Code neu |
| `SERVER_SUPERVISED` | `TWITCH_COMPANION_SUPERVISED=1`, gesetzt von `AuthServer.cmd` | Neustart aus der Webkonsole möglich |
| `ADMIN_LOG_STREAM_PATH` / `ADMIN_LOG_PING_MS` | `/api/admin/log/stream` / 30000 | Live-Log-Verbindung und Lebenszeichen |
| `ADMIN_LOG_BUFFER_LINES` / `ADMIN_LOG_MAX_CHARS` | 1000 / 4000 | Größe des Log-Puffers, Kürzung langer Einträge |
| `LOG_REDACTED` / `LOG_PRIVATE_ADDRESS` | `<entfernt>` / `<privat>` | Platzhalter im Live-Log |
| `ADMIN_ERROR_LOG_PATH` / `ERROR_LOG_MAX_ENTRIES` | `/api/admin/log/errors` / 1000 | Fehlerprotokoll |
| `ADMIN_WHITELIST_PATH` / `ADMIN_MODULES_PATH` / `ADMIN_JSON_LIMIT` | `/api/admin/whitelist` / `/api/admin/modules` / `1kb` | Pfade der Webkonsole, Größe ihrer JSON-Anfragen |
| `ADMIN_STATS_PATH` / `STATS_ENABLED` | `/api/admin/stats` / `true` | Statistik der Webkonsole, Abschalten der ganzen Statistik |
| `STREAM_CLOSE_GRACE_MS` / `STREAM_SAVE_INTERVAL_MS` / `STREAM_HEARTBEAT_MS` / `STREAM_TICK_MS` / `STREAM_RECONCILE_MIN_AGE_MS` | 2 h / 30 s / 5 min / 5 s / 5 min | Frist nach Offline, Schreibabstand, Lebenszeichen, Prüftakt, Mindestalter für „nicht live“ beim Abgleich |
| `STREAM_MAX_CHATTERS` / `STREAM_TOP_CHATTERS` | 1000 / 5 | Obergrenze der Chatter je Stream, Länge der Anzeige |
| `STREAM_VIEWERS_POLL_MS` / `STREAM_VIEWERS_MAX_MINUTES` / `STREAM_VIEWERS_PATH` | 30000 / 2880 / `/api/twitch/stream` | Takt der Zuschauerabfrage, Obergrenze des Minutenverlaufs, Endpunkt für Widgets (ADR 0023) |
| `STREAM_LUCKY_PATH` | `/api/stream/lucky` | Glückspilz des Abends für Widgets (Spec `wetten-abstimmungen.md`, Schritt 4) |
| `STREAM_REPORTS_DIR` / `STREAM_REPORT_SHORT_SECONDS` | `./stream_reports` / 3600 | Ordner der Stream-Berichte, Grenze für den Hinweis „kürzer als …“ |
| `ADMIN_REPORTS_PATH` / `ADMIN_STREAM_CLOSE_PATH` | `/api/admin/reports` / `/api/admin/stream/close` | Berichte und Knopf „Streamlog beenden“ der Webkonsole |
| `STATS_EXCLUDED_CHATTERS` | `nightbot`, `streamelements`, `derbdu` | Zählen nicht als Chatnachricht und nicht als aktive Chatter (ADR 0019); seit Schritt 4 in `core/config.js` |
| `ADMIN_EFFECT_MODE_PATH` | `/api/admin/effects/mode` | Effekte an/aus in der Webkonsole |
| `EFFECT_MODES` | `auto`, `off` | Erlaubte Modi |
| `TWITCH_LOGIN_PATTERN` / `TWITCH_ID_PATTERN` | `^[a-z0-9_]{1,25}$` / `^\d{1,20}$` | Prüfung von Eingaben der Webkonsole |
| `APP_VERSION` | aus `package.json` | Anzeige in der Webkonsole |
| `BDU_COMMAND` | `!bdu` | Chat-Befehl (Groß-/Kleinschreibung egal); diese und die folgenden `BDU_*` in `modules/bdu/index.js` |
| `BDU_MAX_INPUT_CHARS` | 200 | Kürzung des Textes nach dem Befehl |
| `BDU_GLOBAL_COOLDOWN_MS` | 180000 | Abstand zwischen angenommenen Anfragen |
| `BDU_USER_WINDOW_MS` / `BDU_USER_MAX` | 1800000 / 3 | Anfragen je Nutzer im Zeitfenster |
| `BDU_WARNING_COOLDOWN_MS` | 600000 | Abstand zwischen Warnungen |
| `BDU_ANSWER_TIMEOUT_MS` | 120000 | Wartezeit auf die Antwort des Widgets |
| `BDU_SILENCE_MS` | 1800000 | Funkstille nach Minutenlimit der KI |
| `BDU_DAILY_LIMIT` | 60 | Angenommene Anfragen je Kalendertag (0 = aus) |
| `BDU_SSE_PING_MS` | 30000 | Lebenszeichen auf der Events-Verbindung |
| `BDU_REPLY_PREFIX` | `FT vom BdU: ` | Präfix (nur wenn der Broadcaster sendet, ADR 0017); Längengrenze über `CHAT_MAX_CHARS` |
| `BDU_WARNING_TEXT` | „Funkverkehr einschränken, Feind peilt ein!“ | Warnung bei Limit-Verstoß |
| `BDU_ERROR_TEXT` | „Funkspruch nicht durchgekommen, Störung im Äther. Später erneut funken!“ | Störungsmeldung bei Fehler des Widgets oder ohne Antwort binnen 120 s; die Anfrage wird nicht angerechnet (Issue #99) |
| `BDU_ERROR_NOTICE_COOLDOWN_MS` | 120000 | Abstand zwischen Störungsmeldungen |
| `CHAT_MAX_CHARS` | 500 | Twitch-Längengrenze in `sendChatMessage` |
| `BOT_SCOPES` | `user:bot user:write:chat` | Freigabe des Bot-Kontos über `/login-bot` (ADR 0017) |
| `STREAM_KARTEI_BRANCH`, `STREAM_KARTEI_MIN_GAP_MS`, `PRIVACY_NAMES_CACHE_MS` (bisher `STREAM_KARTEI_PRIVACY_CACHE_MS`), `STREAM_KARTEI_EXPIRY_WARN_MS` | `data`, 10 min, 1 h, 14 Tage | Stream-Kartei (ADR 0026): Zweig der Daten, Abstand der Veröffentlichungen, Merkzeit der `!privat`-Namen (in `core/config.js`), Warnung vor Ablauf des Tokens; die übrigen in `modules/kartei/index.js`, ebenso `STREAM_KARTEI_REPO_PATTERN` und `ADMIN_KARTEI_PUBLISH_PATH` |
| `CHAT_SENDERS_FILE` / `CHAT_FEATURE_ORDER` / `CHAT_SENDER_DEFAULTS` | `./chat_senders.json` / `bdu`, `uboat`, `raid`, `whitelist`, `raidstats`, `privacy`, `prediction`, `poll`, `rimworld`, `coinflip` / `{}` | Absender je Chat-Funktion (Spec `bot-account.md`): ohne Eintrag gilt die Vorgabe, sonst Broadcaster; ersetzt `BOT_FEATURES`. `CHAT_FEATURES` ist leer: Alle Chat-Funktionen melden ihre Module an, `bdu`, `uboat` und `rimworld` mit Vorgabe Bot, `raid`, `whitelist`, `raidstats`, `privacy`, `prediction`, `poll` und `coinflip` mit Vorgabe Broadcaster |
| `CHAT_RESULTS_FILE` / `CHAT_RESULT_LINES` | `./chat_results.json` / `prediction`, `poll` | Ergebniszeilen für Wette und Abstimmung über den Server, je Zeile an/aus, Vorgabe an seit 14.11.2026 (Spec `wetten-abstimmungen.md`, Schritt 3b); in `modules/predictions/index.js`, ebenso `PREDICTION_PATH`, `POLL_PATH`, `PREDICTION_RECHECK_MS`, `POLL_RECHECK_MS`, `POLL_START_*`, `POLL_REQUEST_MAX_AGE_MS` und `ADMIN_CHAT_RESULTS_PATH` |
| `LOGIN_STATE_TTL_MS` / `APP_TOKEN_REFRESH_MARGIN_MS` | 600000 / 300000 | Gültigkeit eines begonnenen Logins (`state`, Broadcaster und Bot); App-Token so lange vor Ablauf erneuern |
| `UBOAT_COMMAND` | `!soldbuch` | Chat-Befehl (Groß-/Kleinschreibung egal); diese und die folgenden `UBOAT_*` in `modules/uboat/index.js` |
| `UBOAT_USER_COOLDOWN_MS` | 60000 | Höchstens eine Antwort je Zuschauer |
| `UBOAT_CATEGORY_NAMES` | `['UBOAT']` | Kategorie, in der der Befehl antwortet [UNGEKLÄRT: Name bei Twitch prüfen] |
| `UBOAT_SAVE_SETTLE_MS` | 3000 | Spielstand erst lesen, wenn so lange unverändert |
| `UBOAT_POLL_MS` | 60000 | Abfrage des Ordners zusätzlich zur Dateibeobachtung |
| `UBOAT_MIN_LOAD_INTERVAL_MS` | 180000 | neue Spielstände höchstens so oft lesen (Issue #92) |
| `UBOAT_FALLBACK_MAX_AGE_MS` | 86400000 | Rückfall beim Start nur auf Spielstände, die höchstens so viel älter sind (Issue #92) |
| `UBOAT_KNOWN_GAME_VERSIONS` | `['2026.1 Patch 21']` | Erprobte Spielversionen; andere: Konsolenhinweis |
| `UBOAT_HIDDEN_SKILLS` | `['Authority', 'Skipper']` | Im Soldbuch nicht genannt |
| `UBOAT_FRESH_MS` | 3600000 | Spielstand höchstens so alt: „Der Eintrag ist aktuell.“ im Soldbuch |
| `UBOAT_TEXT_UNAVAILABLE` | „Die Soldbücher sind gerade nicht verfügbar.“ | Antwort, solange kein Spielstand gelesen ist; kein Treffer: keine Chat-Antwort, nur Konsole |
| Viewer-Schwelle Raid-Shoutout | 3 (inline, `viewers >= 3`) | |
| Shoutout-Verzögerung nach Begrüßung | 2000 ms (inline) | |
| Zusatztext Begrüßung | `viewers > 50` (inline) | |
| Rang-Grenzen | Top 5 Häufigkeit, Top 3 Zuschauer (inline) | |
| Token-Puffer | 5 Minuten vor Ablauf (inline) | |
| Event-Log-Länge | 200 (inline) | |
| `PORT` | Standard 3000 | |

## 8. Schnittstelle Home Assistant

`POST <HA_WEBHOOK_URL>`, JSON, ein Aufruf pro Effekt-Job. Ohne `HA_WEBHOOK_URL` kein Versand. Fehler werden geloggt, es gibt keinen Retry.

```json
{
  "type": "follow | sub | gift | topic_active | topic_done | topics_complete",
  "count": 1,
  "meta": { },
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

| `type` | `meta` |
|---|---|
| `follow` | `{userName, userId}` |
| `sub` | `{userName}` |
| `gift` | `{userName, giftCount}` |
| `topic_active` | `{index, title, total}` (Intro-Topics, still: kein Log, kein Event-Log, keine Statistik) |
| `topic_done` | `{index, title, total}` (still) |
| `topics_complete` | `{total}` (still) |

- `count`: Anzahl gebündelter Ereignisse des Typs im Bündelungsfenster.
- `meta`: Daten des letzten Ereignisses im Bündel.
- `userName` bei anonymem Gifter: `anonym`.
- Modus `off`: wartende Jobs werden verworfen, ein laufender Effekt wird nicht abgebrochen.

## 9. Umgebungsvariablen

`CLIENT_ID`, `CLIENT_SECRET`, `REDIRECT_URI`, `PORT`, `SCOPES`, `HA_WEBHOOK_URL`, `CORS_ORIGINS` (optional, kommagetrennt; leer = Standard, `*` = jede Herkunft), `UBOAT_SAVES_DIR` (optional; Saves-Ordner von UBOAT, `%VARIABLE%` wird aufgelöst; leer = UBOAT-Soldbuch aus), `STREAM_KARTEI_REPO` und `STREAM_KARTEI_TOKEN` (optional, nur zusammen; `Besitzer/Name` des Website-Repositorys und ein fein abgestuftes GitHub-Token nur dafür mit „Contents: Read and write“; leer = Stream-Kartei aus, ADR 0026). Vorlage: `.env.example`.
