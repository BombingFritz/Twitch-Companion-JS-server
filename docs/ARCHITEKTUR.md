# Architektur (heutiger Stand)

Wie der Server aufgebaut ist und wo was liegt. Diese Datei beschreibt nur den **heutigen Stand**: keine Daten, keine Issue-Nummern, keine Geschichte. Gründe stehen in den ADRs (`docs/adr/`), Änderungen im `CHANGELOG.md`, Schnittstellen in den Specs (`docs/specs/`). Der Stand bis 13.12.2026 mit allen Einzelheiten liegt in [archiv/ARCHITEKTUR-bis-2026-12-13.md](archiv/ARCHITEKTUR-bis-2026-12-13.md).

Laufzeit: Node.js, Express 5, `ws`, `axios`, `dotenv`, `cors`; Start mit `npm start` bzw. `AuthServer.cmd`.

## Wo Einzelheiten stehen

| Frage | Ort |
|---|---|
| Felder, Fehler und Verhalten eines Endpunkts, Ereignisstroms oder Chat-Befehls | Spec in `docs/specs/` (Zuordnung unten unter „Endpunkte“) |
| Was ein Modul anmeldet (Routen, Abos, Befehle, Schalter, Felder, Startzeilen) | `modules/<name>/vertrag.json` |
| Haken eines Moduls und ihre genaue Bedeutung | Kopfkommentar in `core/modules.js` |
| Konsolenbefehle | `help` in der Server-Konsole; je Modul in `vertrag.json` |
| Gespeicherte Dateien, Felder, Zweck, Aufbewahrung | `docs/DATENKATALOG.md` |
| Konstanten | `core/config.js` (Kern) bzw. oben in `modules/<name>/index.js` |
| Umgebungsvariablen mit Beispiel | `.env.example` |
| Regeln für ein einzelnes Modul | `modules/<name>/AGENTS.md` (heute `bdu`, `uboat`) |
| Funktionen einer Datei | die Datei selbst |

## 1. Datenfluss

```
Widget --GET /api/...--> Server --twitchApi (Drosselung, ADR 0024)--> Twitch Helix
Twitch --EventSub WebSocket--> core/eventsub.js --Empfänger der Module--> Module
Module --ctx.effects.schedule()--> core/effects.js (Bündeln, Warteschlange, Effekt-Modus) --POST--> HA_WEBHOOK_URL
Module --ctx.sendChat()--> core/chat.js --Bot DerBdu oder Broadcaster--> Helix /chat/messages (ADR 0017)
Chat "!befehl" --> core/channel.js --> Chat-Befehle der Module (modules/raid, privacy, bdu, uboat, …)
Chat "!BdU …" --> modules/bdu --SSE /api/bdu/stream--> Enigma-Widget (KI) --POST /api/bdu/answer--> Antwort im Chat
UBOAT-Saves-Ordner --nur lesen--> modules/uboat (RAM) --Ereignis uboat.crew--> modules/kartei --GitHub--> Stream-Kartei
modules/stats --solange live, alle 30 s--> Zuschauerzahl ; Leseendpunkte liefern den letzten Stand ohne Twitch-Anfrage (ADR 0023)
Verbraucher --SSE /api/chat/stream, POST /api/chat/send--> modules/chat-bridge (ADR 0025)
Browser am Streaming-PC --/TwitchCompanionAdmin, /api/admin/...--> modules/admin und Admin-Routen der Module (nur lokal, ADR 0018)
console.* --> core/log.js: Puffer --SSE--> Live-Log ; Fehler --> error_log.json
Webkonsole "Beenden"/"Neustart" --Exit 0 bzw. 75--> AuthServer.cmd (bei 75 Neustart im selben Fenster)
```

## 2. Aufbau (ADR 0027)

| Ort | Inhalt |
|---|---|
| `server.js` | setzt nur zusammen: Kern erzeugen, Module mit `moduleHost.add(…)` anmelden (je Modul nur der `ctx`, den es braucht), Routen und EventSub einhängen, starten. Keine eigenen Funktionen, Routen oder Empfänger (Architekturtest R13). Dazu die Reihenfolge der Schalter und Chat-Funktionen (`MODULE_ORDER`, `CHAT_FEATURE_ORDER`) |
| `core/` | Dienste, die mehrere Bereiche brauchen |
| `modules/<name>/` | je Funktionsbereich ein Modul, `create…Module(ctx)` |
| `lib/` | reine Logik ohne Express und Twitch |
| `public/admin/` | Seite der Webkonsole (`index.html`, `admin.js`, `admin.css`) |

### Kern (`core/`)

| Datei | Aufgabe |
|---|---|
| `config.js` | `.env`, Version, Startzeit und die Konstanten des Kerns |
| `auth.js` | Tokens des Broadcasters (Erneuerung vor Ablauf), Bot-Datei und App-Token, zentraler Twitch-Zugriff `twitchApi`, Notschalter der Token-Ausgabe (`token_output.json`, ADR 0029), Routen `/login`, `/login-bot`, `/callback`, `/token` |
| `chat.js` | Chat-Versand über Bot oder Broadcaster mit Rückfall, Absender je Chat-Funktion (`chat_senders.json`), Shoutout über Helix |
| `channel.js` | der eigene Kanal: Kategorie (Abo `channel.update`, Abruf nach dem Welcome, Logzeile mit Hinweisen der Module) und Chat-Abo `channel.chat.message`; verteilt Chat-Befehle an die Module nach deren EventSub-Empfängern; `isModOrBroadcaster` |
| `eventsub.js` | EventSub-Verbindung, Keepalive, Wiederverbindung, Entdoppelung, Schritte nach dem Welcome, Verteiler je Ereignistyp, `createSubscription` |
| `events.js` | interner Ereignisbus (Katalog unten) |
| `modules.js` | Modul-Host: Anmeldung, Haken, Einhängen von Routen und EventSub, Konsole, Chat-Befehle, Übersicht, `start`/`stop` |
| `state.js` | gemeinsamer Laufzeitstand, nur was mindestens zwei Bereiche brauchen: Modul-Schalter (`modules.json`), Kategorie, Shoutouts der Session, `!privat`-Liste, live ja/nein |
| `stats.js` | Statistik als Dienst `ctx.stats` (`count`, Stream-Ablauf, Berichte) |
| `effects.js` | Effekte als Dienst `ctx.effects` (`schedule`, Bündeln, Warteschlange, Effekt-Modus, Event-Log im Arbeitsspeicher, gebündelt nach `events.json`, `stop()` beim Beenden, Versand an Home Assistant) |
| `stream-log.js` | Log je Stream: lokaler Mitschnitt während des Streams, danach `stream_reports/<ID>.log`; `!privat` und Löschfrist (Spec `statistik.md`) |
| `privacy-names.js` | Login und Name der `!privat`-Zuschauer im Arbeitsspeicher (für Kartei, UBOAT und Stream-Log) |
| `log.js` | umhüllt `console.*`, `logIfChanged`, Bereinigung von Secrets, Live-Log-Puffer, Fehlerprotokoll |
| `http.js` | Zugriffsschutz (Herkunft, Loopback, Host), CORS, `Cache-Control: no-store`, HTTP-Protokoll, Schutz von `/api/admin` |
| `console.js` | Eingaben der Konsole an Module und Kernbefehle (`help`, `http debug`, `bot …`, `clock …`) |
| `clock.js` | Zeitversatz der PC-Uhr gegenüber Twitch |
| `guard.js` | fängt unbehandelte abgelehnte Promises ab, zählt sie, der Server läuft weiter |
| `start.js` | lauscht, Startanzeige (mit Zeilen der Module), startet Dienste und Module, verbindet EventSub |
| `store.js` | `writeJsonAtomic`, `writeTextAtomic`, `appendTextFile` (nur Mitschnitt des Stream-Logs); alle Laufzeitdateien laufen hierüber |

### Module (`modules/<name>/`)

Basismodule (`role: 'basis'`) sind immer geladen und nicht abschaltbar; alle übrigen sind Zusatzmodule und lassen sich weglassen.

| Modul | Rolle | Aufgabe | Spec / ADR |
|---|---|---|---|
| `admin` | Basis | Webkonsole: Seite, Übersicht, `/status`, Live-Log, Fehlerprotokoll, Modul-Schalter, Absender, Token-Ausgabe, Beenden und Neustart | `webkonsole.md`, `token-ausgabe.md`, ADR 0018 |
| `chat-bridge` | Basis | Chat-Brücke für Verbraucher: Ereignisstrom, Senden, aktive Chatter, Kanal, Raid-Ereignis, Endstand einer beauftragten Abstimmung | `chat-bruecke.md`, ADR 0025 |
| `clients` | Basis | Name und Version der Verbraucher, Meldungen der Widgets, Debug-Schalter je Widget | `verbraucher-kennung.md`, `widget-meldungen.md` |
| `bdu` | Zusatz | `!BdU` über das Enigma-Widget, Limits, Funkstille | `bdu-chat.md`, ADR 0014, 0017 |
| `deck` | Zusatz | `GET /api/deck` für das Stream-Deck-Plugin | `stream-deck.md`, ADR 0020 |
| `effects` | Zusatz | Follow-, Sub- und Gift-Effekte, Effekt-Modus und Event-Log nach außen | `effekt-queue.md`, `event-log.md`, ADR 0008 |
| `kartei` | Zusatz | Stream-Kartei: Crew (UBOAT) und Kolonie (RimWorld) auf GitHub veröffentlichen | `stream-kartei.md`, ADR 0026 |
| `predictions` | Zusatz | Stand von Wette und Abstimmung aus EventSub, Ergebniszeilen, Abstimmung im Auftrag eines Verbrauchers | `wetten-abstimmungen.md`, `chat-bruecke.md` Teil C, ADR 0023 |
| `privacy` | Zusatz | `!privat`, `$privat` | ADR 0022 |
| `raid` | Zusatz | Raid-Begrüßung (Warteschlange), Shoutout ab Schwelle, `raids.json`, `!raidstats` | `raid-begruessung.md`, ADR 0011, 0012 |
| `stats` | Zusatz | Bedienteile der Statistik: Stream-Ablauf aus EventSub, Zuschauerzahl, Berichte, Glückspilz | `statistik.md`, ADR 0019, 0023 |
| `subgoal` | Zusatz | Sub-Goal aus `channel.goal.*` | `sub-goal-counter.md` |
| `topics` | Zusatz | Intro-Topics | `intro-topics.md`, ADR 0020, 0021 |
| `uboat` | Zusatz | UBOAT-Soldbuch aus dem Spielstand | `uboat-personalakte.md`, ADR 0016 |
| `whitelist` | Zusatz | Shoutout für gelistete Streamer bei ihrer ersten Nachricht | `whitelist.md`, `shoutout-system.md`, ADR 0015 |

Ausgehende Raids gehören zur Statistik (Ende der Stream-Erfassung), eingehende zum Modul `raid`.

### Reine Logik (`lib/`)

| Bereich | Dateien |
|---|---|
| Twitch | `twitch-api.js` (Token-Speicher, Drosselung, Client), `live-state.js`, `prediction-state.js`, `poll-state.js`, `result-messages.js`, `consumer-polls.js` |
| Statistik | `stats.js`, `stream-session.js`, `stream-reports.js`, `privacy.js`, `log-privacy.js` |
| UBOAT und Kartei | `uboat-save.js` (Format, Diagnose mit `node lib/uboat-save.js <Kopie>`), `uboat-crew.js`, `uboat-history.js`, `stream-kartei.js`, `github-publisher.js` |
| Verbraucher | `chat-bridge.js`, `clients.js`, `widget-log.js`, `sse.js` (Ereignisströme, Lebenszeichen) |
| Sonstiges | `topics.js`, `recent.js` (Abklingzeiten, Entdoppelung), `format.js` (Datumsformat) |

### Haken eines Moduls

Ein Modul gibt ein Objekt mit optionalen Teilen zurück; maßgeblich ist der Kopfkommentar von `core/modules.js`. Überblick:
- **Nach außen:** `routes.widget`, `routes.admin`, `middleware`, `quiet` (still im HTTP-Protokoll)
- **Twitch:** `eventsub.afterWelcome` (Abos, Ausgangsstand), `eventsub.on` (Empfänger je Typ)
- **Bedienung:** `consoleCommands`, `chatCommands` (`modOnly`, `cooldownMs`), `switchable` (Modul-Schalter), `chatFeatures` (Absender je Funktion)
- **Anzeige:** `statusFields`, `overviewFields`, `overview`, `startLines`, `categoryNote`, `showsSilentEffects`
- **Sonstiges:** `on` (interne Ereignisse), `effectTypes`, `start()`/`stop()` (Timer, Dateibeobachtung, Verbindungen nur dazwischen), `role`

### Regeln des Modul-Hosts
- **Reihenfolge:** Alle Module werden angemeldet, bevor Routen und EventSub eingehängt werden. Die Reihenfolge der `add()`-Aufrufe ist die von Routen, Abos, Empfängern, Hilfe und `start()`.
- **Einmal einhängen:** Ein zweites Einhängen oder ein `add()` danach wirft.
- **Doppelte Namen** (Chat-Befehle, Effekttypen, Kernbefehle der Konsole) lehnt `add()` ab.
- **Fehler bleiben im Modul:** Ein Fehler in Route, Konsolenbefehl, Chat-Befehl, Empfänger, Übersicht, `start` oder `stop` erscheint als `[Module] <name>: Fehler bei …` im Log und Fehlerprotokoll. Eine Route antwortet dann 500 mit `{ "error": "Interner Fehler", "module": "<name>" }`, ohne Stack. Die übrigen Module laufen weiter.
- **Chat-Befehle:** Das erste Wort der Nachricht entscheidet, ohne Groß-/Kleinschreibung, nur aus dem eigenen Kanal. Abgewiesene Aufrufe erscheinen als `[<modul>] <befehl> von @<login> ignoriert – …`. Die Chat-Brücke leitet Befehle der Module nicht weiter.
- **Gespeicherte Schalter und Absender** (`modules.json`, `chat_senders.json`) liest der Kern einmal beim Start.

### Besitz des Zustands
- Jeder veränderliche Zustand hat genau einen Besitzer; andere Bereiche lesen und ändern ihn nur über dessen Funktionen.
- Was mindestens zwei Bereiche brauchen, liegt in `core/state.js` (Liste oben). Alles andere gehört dem Modul, dessen Aufgabe es ist, und liegt nur dort.
- Module rufen einander nicht auf. Daten zwischen Modulen laufen über interne Ereignisse.

### Interne Ereignisse

`core/events.js` ist der interne Ereignisbus. Erzeuger rufen `events.emit(name, daten)`, Module hören über ihren Haken `on`.
- **Fehler:** Jeder Empfänger läuft für sich; ein Fehler (auch ein abgelehntes Promise) erscheint als `[Module] <name>: Fehler bei Ereignis <ereignis>: …` und hält weder andere Empfänger noch den Aufrufer auf. `emit` wartet nicht.
- **Regeln** (ADR 0027): Ein Ereignis benachrichtigt; eine Anfrage mit Antwort ist ein Aufruf eines Kerndienstes. Ein Empfänger löst kein weiteres Ereignis aus. Ein neues Ereignis kommt nur mit einer Zeile in dieser Tabelle dazu; der Architekturtest prüft das in beide Richtungen.

| Ereignis | Erzeuger | Bedeutung, Daten | Empfänger |
|---|---|---|---|
| `stream.new` | `modules/stats` bei `stream.online` | Eine neue Stream-Session beginnt, keine Wiederaufnahme nach Unterbrechung. Ohne Daten. | `topics`: Intro-Topics von vorn |
| `broadcaster.login` | `server.js`, nach gespeichertem Broadcaster-Login (`core/auth.js`) | Neuer Token, ggf. neue Scopes. Ohne Daten. | `predictions`: Abstimmungen für Verbraucher dürfen wieder starten |
| `poll.result` | `modules/predictions`: Endstand einer von einem Verbraucher gestarteten Abstimmung | `{ client, status, data }`, `data` ist das Ereignis `poll_result`. Einmal je Auftrag. | `chat-bridge`: stellt es an diesen Verbraucher zu |
| `uboat.crew` | `modules/uboat`: nach jedem eingelesenen Spielstand und nach `uboat map`/`unmap` | `{ hasData, crew, map }`: Stand der Crew und Zuordnung Login → Name im Spiel | `kartei`: merkt den Stand, stößt eine Veröffentlichung an |
| `privacy.changed` | `modules/privacy`, `!privat` | `{ userId, login, name, on }`; die Liste in `core/state.js` ist schon geändert | In dieser Reihenfolge: `chat-bridge` (Ereignis `privacy` an Verbraucher), `core/privacy-names.js` (merkt Login und Namen), `core/stream-log.js` (ersetzt beim Einschalten den Namen in gespeicherten Logs), `kartei` (Veröffentlichung, beim Einschalten sofort) |
| `module.switched` | `core/state.js`, `switchModule` (Konsole, Webkonsole) | `{ key, on, changed }` | `topics` (aus- bzw. einblenden), `bdu` (offene Anfragen verwerfen), `uboat` (Hinweis ohne `UBOAT_SAVES_DIR`), `kartei` (Hinweis bzw. Veröffentlichung) |

## 3. Twitch und EventSub

- **Nur der Server fragt Twitch** (ADR 0023), und zwar nur über `twitchApi` mit der Drosselung aus ADR 0024. Leseendpunkte liefern den letzten Stand ohne eigene Anfrage; einzige Ausnahme ist `/api/twitch/subcounter`, das lädt, solange noch kein Stand da ist.
- **Abos:** Nach jedem frischen `session_welcome` laufen die Schritte von Kern und Modulen nacheinander in der Reihenfolge der Anmeldung (Abos anlegen, Ausgangsstände holen). Welche Typen ein Modul abonniert, steht in seiner `vertrag.json`.
- **Empfänger:** Je Ereignistyp laufen die Empfänger der Module in der Reihenfolge ihrer Anmeldung in `server.js`; danach verteilt `core/channel.js` Chat-Nachrichten an die Chat-Befehle der Module. Beispiel `channel.raid`: `chat-bridge`, dann `raid`, dann `stats`.
- **Ablauf je Nachricht:** Eine schon gesehene `metadata.message_id` wird verworfen. Synchrone Empfänger einer Nachricht laufen ohne Unterbrechung; gewartet wird nur auf einen Empfänger, der ein Promise liefert. Es gibt keine Warteschlange über Nachrichten hinweg (Entscheidung des Nutzers); gleichzeitig eintreffende Nachrichten können sich verschränken. Ein Fehler eines Schritts oder Empfängers hält die folgenden nicht auf.

### Verbindungsverwaltung (`core/eventsub.js`)
- Nur das Ende der aktiven Verbindung löst einen Neuaufbau aus; neue Verbindungen nur über `eventsub.connect()`.
- `session_reconnect`: Eine zweite Verbindung zur `reconnect_url` wird geöffnet, die alte bleibt bis zum `session_welcome` der neuen. Abos werden dabei nicht neu angelegt, Twitch überträgt sie. Scheitert die neue vor dem Welcome, bleibt die alte aktiv.
- Unerwartetes Ende der aktiven Verbindung: nach `EVENTSUB_RECONNECT_DELAY_MS` frische Verbindung mit neuen Abos; höchstens ein Neuaufbau ist geplant.
- Keepalive: Kommt länger als das Intervall aus dem Welcome plus `EVENTSUB_KEEPALIVE_GRACE_MS` nichts, wird die Verbindung hart getrennt.

### Effekt-Auslöser

| Effekt-Typ | Quelle |
|---|---|
| `follow` | `channel.follow`, je `user_id` höchstens einmal je 60 s |
| `sub` | `channel.chat.notification` mit `sub` oder `resub`, je Nutzer einmal je 60 s; ohne `is_gift` und ohne fremden geteilten Chat |
| `gift` | `community_sub_gift` (ein Effekt, `giftCount` = `total`) oder `sub_gift` ohne `community_gift_id` |
| `topic_active`, `topic_done`, `topics_complete` | Intro-Topics, still (kein Log, kein Event-Log, keine Statistik) |

Ein Raid löst keinen Effekt aus.

## 4. Zugriffsschutz und Endpunkte

Lesen ist GET, Ändern ist POST. Alle Antworten mit `Cache-Control: no-store`.

**Zugriffsschutz** (ADR 0013, 0018):
- Der Server lauscht nur auf `127.0.0.1` und `::1`; Home Assistant bekommt nur Webhooks.
- Browser-Anfragen mit `Origin` nur von erlaubten Herkünften, sonst 403, bevor ein Endpunkt etwas ausführt. Standard: `http://absolute`, `null` (Widgets per `file://`), dazu immer `http://localhost:<PORT>` und `http://127.0.0.1:<PORT>`; änderbar über `CORS_ORIGINS`. Anfragen ohne `Origin` (Stream Deck, Adresszeile) sind nicht betroffen.
- `/token` und die als „nur lokal“ markierten Endpunkte antworten nur auf Loopback-Adressen mit Host `localhost`, `127.0.0.1` oder `[::1]` (gegen DNS-Rebinding).
- `/token` gibt in der Vorgabe keinen Token aus, sondern antwortet 403 mit `code: "token_disabled"` (ADR 0029). Der Notschalter für ältere Widgets liegt nur in der Webkonsole; ist er an, warnt die Startanzeige.
- `/TwitchCompanionAdmin` und `/api/admin/…` sind nur lokal; ein gesetzter `Origin` muss dort genau `http://localhost:<PORT>` oder `http://127.0.0.1:<PORT>` sein.
- Widgets werden in OBS per `file:///…` eingebunden, nicht als „Lokale Datei“: Neuere OBS-Versionen sperren Anfragen von `http://absolute` an `localhost`.

**Endpunkte nach Besitzer** (Felder und Fehler: Spec):

| Besitzer | Endpunkte | Spec / ADR |
|---|---|---|
| `core/auth.js` | `/login`, `/login-bot`, `/callback`, `/token` | `bot-account.md`, `token-ausgabe.md`, ADR 0013, 0017, 0024 |
| `admin` | `/status`, `/TwitchCompanionAdmin`, `/api/admin/overview`, `/api/admin/log/stream`, `/api/admin/log/errors`, `POST /api/admin/modules`, `POST /api/admin/chat/sender`, `POST /api/admin/token-output`, `POST /api/admin/server/shutdown`, `POST /api/admin/server/restart` | `webkonsole.md`, `token-ausgabe.md` |
| `chat-bridge` | `/api/chat/stream`, `POST /api/chat/send`, `/api/chat/active`, `/api/twitch/channel` | `chat-bruecke.md` |
| `clients` | `POST /api/widget/log`, `/api/widget/settings`, `POST /api/admin/widgets/debug` | `verbraucher-kennung.md`, `widget-meldungen.md` |
| `bdu` | `/api/bdu/stream`, `POST /api/bdu/answer` | `bdu-chat.md` |
| `deck` | `/api/deck` | `stream-deck.md` |
| `effects` | `/api/homeassistant/events`, `/api/effects/mode`, `POST /api/admin/effects/mode` | `event-log.md`, `effekt-queue.md` |
| `kartei` | `POST /api/kartei/rimworld`, `POST /api/admin/kartei/publish` | `stream-kartei.md` |
| `predictions` | `/api/twitch/prediction/current`, `/api/twitch/poll/current`, `POST /api/twitch/poll/start`, `POST /api/admin/chat/results` | `wetten-abstimmungen.md`, `chat-bruecke.md` Teil C |
| `privacy` | `/api/privacy/optouts` | ADR 0022 |
| `stats` | `/api/twitch/stream`, `/api/stream/lucky`, `/api/admin/stats`, `/api/admin/reports`, `/api/admin/reports/<ID>`, `POST /api/admin/reports/delete`, `POST /api/admin/stream/close` | `statistik.md`, `wetten-abstimmungen.md` |
| `subgoal` | `/api/twitch/subcounter` | `sub-goal-counter.md` |
| `topics` | `/api/topics`, `/api/topics/stream`, `POST /api/topics/next\|back\|toggle\|reset`, `/api/admin/topics`, `POST /api/admin/topics`, `POST /api/admin/topics/action` | `intro-topics.md` |
| `uboat` | `/api/uboat/crew` | `uboat-personalakte.md` |
| `whitelist` | `/api/admin/whitelist`, `POST /api/admin/whitelist/add`, `POST /api/admin/whitelist/remove` | `whitelist.md` |

Ereignisströme (`/api/chat/stream`, `/api/bdu/stream`, `/api/topics/stream`, Live-Log) senden `retry: 5000` und ein Lebenszeichen alle 30 s; `stop()` beendet sie, geschrieben wird nur auf offene Verbindungen (`lib/sse.js`).

## 5. Laufzeitdateien

Alle Laufzeitdateien liegen im Arbeitsverzeichnis, werden atomar über `core/store.js` geschrieben (`<datei>.tmp`, dann umbenennen) und gehören nie ins Repository. Liste mit Feldern, Zweck und Aufbewahrung: `docs/DATENKATALOG.md`.

Nur gelesen: der neueste `*.save` in `UBOAT_SAVES_DIR` und die Spieltexte `..\Data Sheets\UBOAT - Locales.dat`. Außerhalb des PCs: der Zweig `data` des Repositorys der Stream-Kartei (Spec `stream-kartei.md`).

## 6. Home Assistant

`POST <HA_WEBHOOK_URL>`, JSON, ein Aufruf je Effekt. Ohne `HA_WEBHOOK_URL` kein Versand, Fehler nur im Log, keine Wiederholung. Die Payload bleibt unverändert (AGENTS.md):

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
| `gift` | `{userName, giftCount}`; anonymer Gifter: `userName` `anonym` |
| `topic_active`, `topic_done` | `{index, title, total}` |
| `topics_complete` | `{total}` |

`count` ist die Zahl gebündelter Ereignisse des Typs im Bündelungsfenster, `meta` stammt vom letzten. Die Zahl verschenkter Subs steht nur in `meta.giftCount`: Ein Gift-Bomb mit 5 Subs ergibt `count: 1` und `giftCount: 5`. Modus `off` verwirft wartende Effekte, ein laufender wird nicht abgebrochen.

Wie Home Assistant antwortet und welche Typen der Betreiber auswertet: `specs/effekt-queue.md` und `VERBRAUCHER.md`.

## 7. Konfiguration

Umgebungsvariablen (Vorlage `.env.example`): `CLIENT_ID`, `CLIENT_SECRET`, `REDIRECT_URI`, `PORT`, `SCOPES`, `HA_WEBHOOK_URL` (optional), `CORS_ORIGINS` (optional), `UBOAT_SAVES_DIR` (optional; leer = Soldbuch aus), `STREAM_KARTEI_REPO` und `STREAM_KARTEI_TOKEN` (optional, nur zusammen). `AuthServer.cmd` setzt `TWITCH_COMPANION_SUPERVISED=1`; nur dann ist der Neustart aus der Webkonsole möglich.

Konstanten stehen nicht inline, sondern in `core/config.js` (Kern) bzw. oben im Modul.

## 8. Absicherung durch Tests

- **Architekturtest** (`test/architektur-test.js`, ADR 0027): Module importieren keine anderen Module, der Kern keine Module, `lib/` weder Kern noch Module; niemand importiert `server.js`; keine Zyklen, nur feste Pfade; `axios`, `ws`, `http`, `https` lädt nur `server.js`; kein `import()`, `createRequire` oder `fetch()`; Schreibzugriffe nur über `core/store.js`; Katalog der internen Ereignisse vollständig; `server.js` nur Zusammensetzung (R13), Anmeldung der Module höchstens 300 Zeilen (R14).
- **Vertrag je Modul** (`test/modulvertrag-test.js`): vergleicht, was ein Modul anmeldet, mit `modules/<name>/vertrag.json`.
- **Vertragstest und Golden Master** (`test/vertrag-test.js`, `test/golden-test.js`): prüfen Kern und `server.js` gegen `test/vertrag/basis.json` bzw. `golden-basis.json` (Hilfe, Routen, Abos, Übersicht, Home-Assistant-Payloads, Startlog; beim Golden Master ein fester Ablauf mit allen ausgehenden Anfragen, Antworten, Laufzeitdateien und Logzeilen). Was ein Modul in seiner `vertrag.json` anmeldet, nehmen beide hin; Fehlendes und Geändertes melden sie.
- **Modultests** (`test/module/<name>-test.js`, Hilfe `test/modul-hilfe.js`): ein Modul allein im echten Modul-Host, Twitch über den echten Client mit Attrappe darunter.
- **Lebenszyklus** (`test/lebenszyklus-test.js`): Nach `stop()` endet der Prozess von selbst.
- `npm run check` prüft die Syntax aller projekteigenen JS-Dateien; `npm test` die ganze Reihe, auch in der CI.

Gewollte Änderungen nehmen die passende Vergleichsdatei im selben PR neu auf (Befehle in AGENTS.md, „Tests“).
