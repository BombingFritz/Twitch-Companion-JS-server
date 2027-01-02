# Spec: Webkonsole (`/TwitchCompanionAdmin`)

## Ziel
Eine Oberfläche im Browser des Streaming-PCs, mit der sich der Server ansehen und nach und nach bedienen lässt (früher P1, ADR 0018). Die erste Stufe ist eine reine Statusseite, die schon als Hauptseite mit Reitern aufgebaut ist.

## Stufen (je ein PR)
| Stufe | Inhalt | Stand |
|---|---|---|
| 1 | Hauptseite „Übersicht“ und Reiter-Gerüst, nur ansehen | umgesetzt |
| 2 | Knöpfe „Server beenden“ und „Server neu starten“ auf der Hauptseite (erste ändernde Aktion) | umgesetzt |
| 3 | Reiter „Live-Log“: Puffer im Server, Live-Anzeige per Server-Sent Events | umgesetzt, siehe unten |
| 4 | Reiter „Einstellungen“: Modul-Schalter, Effekte an/aus (GET-Endpoints entfallen), Bot-Zuordnung | Modul-Schalter und Effekte an/aus umgesetzt, siehe unten; Bot-Zuordnung offen |
| 5 | Reiter „Whitelist“: anzeigen, hinzufügen, entfernen | umgesetzt, siehe unten |
| 6 | Reiter „Statistik“ | Server-Instanz, laufender oder letzter Stream, Gesamt und Berichte umgesetzt, weitere Stufen in `statistik.md` |
| 7 | Reiter „Topics“: Intro-Topics bedienen, Liste und Anzeige bearbeiten (Spec `intro-topics.md`) | umgesetzt, siehe unten |

Der Knopf „Streamlog beenden“ sitzt auf der Hauptseite in der Karte „Stream“ und im Reiter „Statistik“ (Statistik Stufe 3, ADR 0019, Spec `statistik.md`). Die Reihenfolge der Stufen 2 bis 6 ist ein Vorschlag von Claude.

## Verhalten Stufe 1
### Aufruf
- `http://localhost:<PORT>/TwitchCompanionAdmin` im Browser des Streaming-PCs (Groß-/Kleinschreibung egal). Beim Start nennt die Konsole die Adresse.
- Aus dem Netzwerk oder mit fremdem Host: 403 (`requireLocalRequest`).

### Aufbau
- Kopfzeile: Name des Servers, Version aus `package.json`, Verbindungsanzeige („verbunden“ / „Server nicht erreichbar“ / „Twitch nicht erreichbar“, wenn EventSub länger als 20 s getrennt ist).
- Reiterleiste: „Übersicht“ aktiv; „Live-Log“, „Einstellungen“, „Whitelist“ und „Statistik“ sichtbar, aber ausgegraut, solange sie noch nicht gebaut sind.
- Der aktive Reiter steht in der Adresse (`/TwitchCompanionAdmin#uebersicht`), damit ein Neuladen ihn behält.
- Jeder Reiter ist ein Eintrag `{id, title, ready, render}` in einer Liste; ein neuer Reiter braucht nur einen neuen Eintrag und seine Render-Funktion.

### Inhalt der Übersicht
| Karte | Angezeigt | Quelle |
|---|---|---|
| Server | Prozess-ID, läuft seit, Port, unbehandelte asynchrone Fehler seit Start (grün „keine“, sonst gelb mit Anzahl, Uhrzeit und Text des letzten; der Server läuft dabei weiter, Details im Fehlerprotokoll) | `pid`, `started_at`, `unhandled_errors` |
| Stream | Streamlog läuft / offline mit Frist / abgeschlossen (Uhrzeit, Grund), Link zum Bericht oder „gelöscht“, Hinweise, Knopf „Streamlog beenden“ mit Rückfrage (Statistik Stufe 3) | `stream` |
| Twitch | Konto, Token gültig, EventSub verbunden, aktuelle Kategorie, Zeitversatz der PC-Uhr („Uhr“, gelb über 3 s, rot über 20 s, Spec `wetten-abstimmungen.md`) | Status, Kategorie aus `core/state.js`, `clock` |
| Bot | DerBdu eingerichtet, Funktionen über den Bot | `bot_*` |
| *Leiste „Widgets und Plugins“* | je Widget Licht, Name und Version, Grund als Tooltip | `clients` (Spec [verbraucher-kennung.md](verbraucher-kennung.md)) |
| *Gruppe „Optionale Module“:* | | |
| HA-Effekte | Webhook eingetragen, Effekte an/aus, Warteschlange, letzte 5 Effekte | `ha_webhook_configured`, Status, `events.json` |
| UBOAT-Soldbuch | Modul an oder aus, Kategorie aktiv, Spielstand und sein Stand | `modules`, `uboat_*` |
| BdU-Chat | Modul an oder aus, Enigma-Widget verbunden, Funkstille bis | `modules`, `bdu_*` |
| Sub-Goal | Stand, Ziel, Titel | `subgoal_cache.json` |

Die Whitelist hat keine Karte auf der Übersicht, sie bekommt den eigenen Reiter (Stufe 5).

### Gruppe „Optionale Module“
Die Zusatzfunktionen stehen unter einer eigenen, einklappbaren Überschrift. Beim ersten Aufruf ist die Gruppe aufgeklappt; der Zustand wird im Browser gespeichert (`localStorage`) und überlebt Neuladen. Fehlt der Speicher, bleibt sie aufgeklappt.

Eingeklappt steht dort je Modul nur der Name mit einem Licht (Grund als Tooltip); Sub-Goal zeigt nur den Namen:

| Modul | Grün (funktioniert) | Grau (nur nicht aktiv) | Rot (Fehler) |
|---|---|---|---|
| HA-Effekte | Webhook eingetragen, Effekte an | Effekte aus | kein Webhook eingetragen |
| UBOAT-Soldbuch | eingerichtet, eingeschaltet, Spielstand gelesen | nicht eingerichtet oder ausgeschaltet | eingerichtet und eingeschaltet, aber kein Spielstand gelesen |
| BdU-Chat | eingeschaltet, Enigma-Widget verbunden, keine Funkstille | ausgeschaltet, Widget nicht verbunden oder Funkstille | – |
| Intro-Topics | eingeschaltet, mindestens ein Widget oder Plugin verbunden | ausgeschaltet oder nichts verbunden | – |

Die Webhook-Adresse selbst erscheint nicht auf der Seite, `/api/admin/overview` meldet nur `ha_webhook_configured`.

Die letzten Effekte zeigen bei Einträgen von heute nur die Uhrzeit, bei älteren zusätzlich das Datum (Tag und Monat), weil `events.json` Einträge mehrerer Tage enthält.

Ohne Twitch-Login zeigt die Karte „Twitch“ einen Link auf `/login`, die übrigen Karten zeigen, was der Server ohne Login weiß.

### Aktualisierung
- Die Seite ruft alle `ADMIN_POLL_MS` (5 s) `GET /api/admin/overview` ab, nur solange der Tab sichtbar ist.
- Ist der Server nicht erreichbar: Anzeige „Server nicht erreichbar“, letzte Werte bleiben ausgegraut stehen, die Abfrage läuft weiter. Kommt der Server zurück und hat sich `pid` geändert, zeigt die Kopfzeile das kurz an.

### `GET /api/admin/overview`
- Antwort: Felder wie `/status` (ohne `allowed_origins`, ohne `broadcaster_id`), dazu `version`, `port`, `poll_ms`, `can_restart`, `ha_webhook_configured`, `category`, `recent_effects` (letzte 5), `subgoal`. Dazu kommt `unhandled_errors` (seit 28.11.2026, ADR 0027, Nachtrag, Abschnitt 10): `{ count, last_at, last_text }`, das sind die unbehandelten asynchronen Fehler seit dem Start. `last_at` (ISO) und `last_text` (bereinigt wie das Log) sind `null`, solange es keinen gab. Das Feld gibt es nur hier, nicht in `/status`.
- `/status` bekommt keine Felder der Webkonsole, nur `version` (Spec [verbraucher-kennung.md](verbraucher-kennung.md)); beide nutzen dieselben Hilfsfunktionen (`buildAuthStatus`, `buildRuntimeStatus`), damit die Werte nicht auseinanderlaufen.
- Erfolgreiche Abrufe erscheinen nicht im HTTP-Protokoll der Konsole, sonst stünde dort alle 5 s eine Zeile. Abgelehnte Abrufe erscheinen weiterhin.
- Ebenso seit 15.11.2026 die Leseendpunkte, die Widgets im Takt abfragen (Wette, Abstimmung, Zuschauer, Sub-Goal, Privat-Liste, Glückspilz). Im Off-Stream-Test vom 14.11.2026 waren das zusammen etwa eine Zeile je Sekunde, in einem Stream von 4–5 Stunden über 15.000 Zeilen in Konsole und Live-Log. Mit `http debug on` erscheinen sie bis zum Neustart wieder. `/token` und Antworten ab 400 erscheinen immer.

## Verhalten Stufe 2: Server beenden und neu starten
- Zwei Knöpfe in der Karte „Server“, je mit Rückfrage, damit ein Fehlklick im Stream nichts auslöst. Die Rückfrage nennt, dass wartende Effekte und Raid-Begrüßungen verloren gehen (sie liegen nur im Arbeitsspeicher). Der Bestätigungsknopf ist die ersten 500 ms gesperrt (`CONFIRM_LOCK_MS`), damit ein Doppelklick nicht gleich bestätigt; ohne Antwort schließt sich die Rückfrage nach 15 s (`CONFIRM_MS`).
- `POST /api/admin/server/shutdown` und `POST /api/admin/server/restart`, Antwort `{ok:true, pid, at}`. Der Server schreibt `[Webkonsole] Server wird beendet …` bzw. `… neu gestartet …` in die Konsole, antwortet und endet nach `ADMIN_EXIT_DELAY_MS` (300 ms). Ein zweiter Auftrag in dieser Zeit: 409. Die Anfrage braucht `Origin` wie in „Zugriffsschutz“ (sonst 403) und `Content-Type: application/json` mit Inhalt (sonst 415).
- Beenden: Exit-Code 0. Das Fenster von `AuthServer.cmd` bleibt mit `pause` offen und zeigt die letzten Zeilen.
- Neustart: Exit-Code `SERVER_RESTART_EXIT_CODE` (75). `AuthServer.cmd` setzt `TWITCH_COMPANION_SUPERVISED=1` und startet bei diesem Code im selben Fenster neu; bei jedem anderen Code greift `pause`. `/api/admin/overview` meldet `can_restart`; ohne das Skript ist der Knopf ausgegraut mit Hinweis darunter, und der Endpoint antwortet 409, statt den Server nur zu beenden.
- Anzeige nach dem Beenden: „Server beendet um HH:MM (PID …)“, statt des allgemeinen „Server nicht erreichbar“. Antwortet nach 5 s noch dieselbe Prozess-ID: Warnung „Server läuft noch“. Antwortet eine andere Prozess-ID, zeigt die Kopfzeile das an.
- Anzeige nach dem Neustart: „Neustart läuft“, bis eine neue Prozess-ID antwortet; kommt binnen 30 s keine, Warnung mit Hinweis auf das Konsolenfenster.
- Akzeptanzkriterien: POST ohne eigene Herkunft, GET und Aufruf aus dem Netzwerk beenden den Server nicht (403 bzw. 404); der Exit-Code stimmt; die Schleife in `AuthServer.cmd` startet nur bei Code 75 neu.

## Verhalten Stufe 3: Live-Log
- **Erfassung:** Alles, was über `console.log`, `info`, `warn` und `error` läuft, landet zusätzlich in einem Puffer im Arbeitsspeicher (`ADMIN_LOG_BUFFER_LINES`, 1000 Zeilen, älteste fallen weg). Das Konsolenfenster zeigt weiter genau dasselbe wie vorher. Der Puffer endet mit dem Prozess; erhalten bleiben Fehler (siehe „Fehlerprotokoll“) und während eines Streams alle Zeilen als `stream_reports/<ID>.log` (Spec [statistik.md](statistik.md), „Log je Stream“).
- **Bereinigung:** Bevor eine Zeile in den Puffer kommt, ersetzt `sanitizeLogText` das Client-Secret, die Webhook-Adresse samt Host und ID sowie Werte von `access_token`, `refresh_token`, `client_secret`, `Bearer` und `OAuth` durch `<entfernt>`, private IPv4-Adressen durch `<privat>`. Einträge über `ADMIN_LOG_MAX_CHARS` (4000 Zeichen) werden gekürzt.
- **`GET /api/admin/log/stream`:** Server-Sent Events mit `retry: 5000`, Ereignis `hello` `{pid, started_at}`, dann der ganze Puffer und danach jede neue Zeile als Ereignis `line` `{id, at, level: info|warn|error, text}`, Kommentar-Ping alle 30 s. Zugriff wie alle `/api/admin/…`.
- **Reiter:** Die Verbindung beginnt beim ersten Öffnen des Reiters und bleibt bestehen. Die Seite zeigt Uhrzeit mit Sekunden und Text, Warnungen und Fehler farbig, höchstens 2000 Zeilen (`LOG_MAX_LINES`). Texte nur per `textContent`.
- **Mitlaufen:** Die Anzeige läuft am Ende mit. Scrollt man hoch, bleibt sie stehen und ein Knopf „Zum neuesten Eintrag“ erscheint.
- **Filter:** Suchfeld und „Nur Warnungen und Fehler“, beides nur in der Seite.
- **Neustart:** Nach einem Verbindungsabbruch verbindet sich die Seite selbst neu und übernimmt nur Zeilen, die sie noch nicht hat. Bei einer neuen Prozess-ID erscheint eine Trennzeile, ältere Zeilen bleiben stehen, solange die Seite offen ist.
- **Akzeptanzkriterien:** Aufruf aus dem Netzwerk oder von fremder Herkunft: 403; neue Zeilen erscheinen ohne Neuladen; Secrets, Tokens und Webhook-Adresse stehen nie in der Antwort; das Konsolenfenster bleibt unverändert; der Puffer bleibt begrenzt.

### Fehlerprotokoll (Teil des Reiters „Live-Log“)
- Alle Zeilen aus `console.error` werden zusätzlich in `error_log.json` geschrieben: die letzten 1000 (`ERROR_LOG_MAX_ENTRIES`) mit Zeit und Prozess-ID, bereinigt wie der Live-Log. Warnungen und Infos gehören nicht dazu.
- Die Datei übersteht Beenden, Neustart und Absturz. Geschrieben wird sofort bei jedem Fehler, erst in `error_log.json.tmp` und dann per Umbenennen. Ist sie defekt, beginnt die Liste leer und der nächste Fehler schreibt eine gültige Datei.
- `GET /api/admin/log/errors`: `{entries: [{at, pid, text}] (neuester zuerst), limit}`. Zugriff wie alle `/api/admin/…`.
- Umschalter „Live“ / „Fehlerprotokoll“ über der Liste. Das Protokoll zeigt Datum mit Jahr und Uhrzeit mit Sekunden, neuester Eintrag oben; neue Fehler kommen oben dazu, solange die Ansicht offen ist. Das Suchfeld gilt auch hier.

## Verhalten Stufe 4: Einstellungen (Effekt-Modus und Modul-Schalter)
- Karte „HA-Effekte“ mit einem Schalter An/Aus und einem Hinweis, wenn kein Webhook eingetragen ist. Umschalten über `setEffectMode`, keine Rückfrage. Der frühere Modus „Manuell“ ist entfallen (ADR 0010, Nachtrag 09.11.2026).
- `POST /api/admin/effects/mode` mit `{mode: auto|off}`: `{ok:true, mode}`. 400 bei ungültigem Modus.
- `GET /api/effects/mode/:mode` und `GET /api/effects/confirm` sind entfernt (404), `GET /api/effects/mode` (nur lesen) bleibt. Stream-Deck-Tasten auf die alten Adressen funktionieren nicht mehr.
- Karte „Modul-Schalter“ mit je einem Schalter für BdU-Chat und UBOAT-Soldbuch, kurzer Beschreibung und Zustand. Die Wirkung ist dieselbe wie bei `bdu`/`uboat activate|deactivate` (`switchModule`); gespeichert in `modules.json`, gilt auch nach Neustart. Keine Rückfrage, weil jeder Schalter sofort rückgängig zu machen ist.
- Schlägt das Schalten fehl, springt der Schalter zurück und die Meldung steht darunter. Änderungen an der Konsole zeigt die Seite bei der nächsten Abfrage.
- Ist `UBOAT_SAVES_DIR` nicht gesetzt, nennt die Zeile das; der Schalter bleibt bedienbar.
- `POST /api/admin/modules` mit `{module: bdu|uboat, enabled: true|false}`: `{ok:true, changed, modules}`. 400 bei unbekanntem Modul oder wenn `enabled` kein Wahrheitswert ist; sonst dieselben Regeln wie die übrigen POST-Aktionen (403, 415, 413).
- **Karte „Chat-Brücke“** in der Übersicht, Gruppe „Optionale Module“ (20.11.2026, Spec `chat-bruecke.md`, ADR 0025): verbundene Verbraucher mit `client` und Uhrzeit, Licht grün bei mindestens einem, sonst nur nicht aktiv. Feld `chat_bridge` in `/api/admin/overview`.
- **Stream-Kartei** (21.11.2026, Spec `stream-kartei.md`, ADR 0026):
  - **Modul-Schalter** „Stream-Kartei“ im Reiter „Einstellungen“. Darunter der Stand:
    - Repository
    - zuletzt veröffentlicht, wartende Änderung
    - letzter Fehler oder Grund des Auslassens
    - Ablauf des Tokens
    - Knopf „Jetzt veröffentlichen“ (`POST /api/admin/kartei/publish`; nur bei Änderung, Abstand 10 min)
    - Ohne Einrichtung nur der Hinweis auf `.env`.
  - **Karte und Licht** in „Optionale Module“: Website-Link, Stand, Fehler, Token-Ablauf.
    - aus: nicht eingerichtet, ausgeschaltet oder noch nicht veröffentlicht
    - grün: veröffentlicht
    - gelb: Fehler oder Token läuft binnen 14 Tagen ab
    - rot: Token abgelehnt
  - Feld `kartei` in `/api/admin/overview`, ohne Token. Seit Stufe 2 (#98) mit `kartei.rimworld { received_at, last_published_at, pending, last_error }`; angezeigt wird es in der Webkonsole noch nicht.
- **Karte „Ergebniszeilen im Chat“** (14.11.2026, Spec `wetten-abstimmungen.md`, Schritt 3b): je ein Schalter für das Wett- und das Abstimmungs-Ergebnis, Vorgabe an (seit 14.11.2026). Die Karte erklärt, was die Zeile ist (das Ergebnis schreibt der Server einmal in den Chat, Absender unter „Chat-Absender“) und wann man ausschaltet (nur solange ein älteres Widget selbst schreibt: Wetten-Widget vor 0.8.0, SpargelPoll vor 0.9.0). Je Zeile steht kurz, was sie nennt. Wirkung wie `results <zeile> on|off`, gespeichert in `chat_results.json`, über `POST /api/admin/chat/results`. Steht vor „Chat-Absender“.
- **Karte „Debug-Meldungen der Widgets“** (07.12.2026, Spec `widget-meldungen.md`): je Widget aus der Liste ein Schalter, Vorgabe aus. Eingeschaltet schickt das Widget zusätzlich Einzelheiten zur Fehlersuche ins Live-Log.
- **Karte „Token-Ausgabe an Widgets“** (Spec `token-ausgabe.md`, ADR 0029): Notschalter für ältere Widgets, Vorgabe aus, wirkt sofort und ohne Rückfrage. Eingeschaltet zeigt die Karte eine Warnung. Endpunkt `POST /api/admin/token-output`, Feld `token_output` in der Übersicht.
- **Karte „Chat-Absender“** (14.11.2026, Spec `bot-account.md`, „Absender je Funktion“):
  - je Chat-Funktion eine Auswahl Broadcaster/Bot, Zeilen nach `chat_senders` aus der Übersicht
  - Ohne eingerichteten Bot steht dort ein Hinweis, die Auswahl bleibt bedienbar.
  - Wirkung wie `bot sender <funktion> bot|broadcaster`, gespeichert in `chat_senders.json`, über `POST /api/admin/chat/sender`
  - Schlägt das Umstellen fehl, zeigt die Auswahl danach wieder den Stand des Servers, die Meldung steht darunter.
  - Die Karte „Bot“ der Übersicht nennt unter „Sendet“ die Funktionen mit Absender Bot.

## Verhalten Stufe 5: Whitelist
- **Anzeige:** Liste aller Einträge mit `@Name` und ID, nach Namen sortiert, mit Anzahl und Filterfeld (Name oder ID, nur in der Seite). Die Liste wird beim Öffnen des Reiters geladen und erneut, wenn sich `whitelist_count` in der Übersicht ändert, also auch nach einer Änderung an der Konsole.
- **Hinzufügen:** Eingabe wie an der Konsole: `name`, `@name` oder eine reine Ziffernfolge als ID; `@` mit Ziffern ist immer ein Name. Der Server fragt Twitch nach dem Konto und speichert ID und Login (`addToWhitelist`). Das Ergebnis steht unter dem Feld.
- **Entfernen:** Knopf je Zeile mit Rückfrage in der Zeile, Bestätigung 500 ms gesperrt, schließt sich nach 15 s (`removeFromWhitelist`).
- `GET /api/admin/whitelist`: `{entries: [{id, name}], count}`.
- `POST /api/admin/whitelist/add` mit `{user}`: `{ok:true, entry:{id, name}}`. 400 bei ungültiger Eingabe, 404 wenn Twitch das Konto nicht kennt, 409 wenn es schon gelistet ist, 502 wenn Twitch nicht antwortet.
- `POST /api/admin/whitelist/remove` mit `{id}`: `{ok:true, id}`. 400 bei ungültiger ID, 404 wenn sie nicht gelistet ist.
- Für beide POST gelten eigene Herkunft und JSON wie in Stufe 2 (403, 415), Inhalt höchstens `ADMIN_JSON_LIMIT` (1 KB, sonst 413). Die Konsolenbefehle bleiben unverändert.

## Geplant: gemeinsamer Reiter für Modul- und Plugin-Einstellungen (Nutzer, 13.11.2026)
Die Einstellungen aller Module und Plugins kommen in einen gemeinsamen Reiter. Der Reiter „Topics“ (Stufe 7) ist ein Übergang: Bedienung und Einstellungen der Intro-Topics werden dorthin umziehen. Aufbau und Umsetzung macht der Nutzer bzw. eine andere Session [UNGEKLÄRT, wie der Reiter heißt und gegliedert ist]. Neue Einstellungen gehören in diesen Reiter; vor jeder Änderung den aktuellen Stand prüfen (AGENTS.md).

## Verhalten Stufe 7: Topics (ADR 0021)
- **Bedienung:** Modul, Sichtbarkeit, aktuelles Thema, verbundene Widgets/Plugins, Testmodus; Knöpfe „Zurück“, „Weiter“, „Ein/Aus“, „Zurücksetzen“ (`POST /api/admin/topics/action`); Vorschau der Liste mit Status.
- **Anzeige:** Überschrift, Design, Hintergrund horizontal und vertikal; „Anzeige speichern“ (`POST /api/admin/topics` mit `display`). Die Widgets übernehmen die Änderung sofort.
- **Themen:** 1 bis 10 Eingabefelder mit Hoch, Runter, Entfernen, „Thema hinzufügen“, „Liste speichern“ (`POST /api/admin/topics` mit `items`, setzt den Fortschritt zurück).
- **Aktualisierung:** Der Reiter lädt `GET /api/admin/topics` beim Öffnen und erneut, wenn sich `topics` oder der Modulschalter in der Übersicht ändert (Stream Deck, Konsole, Streamstart). Eingaben, die gerade bearbeitet werden, überschreibt er nicht.
- **Modul-Schalter:** „Intro-Topics“ im Reiter „Einstellungen“; Karte „Intro-Topics“ in der Gruppe „Optionale Module“.

## Zugriffsschutz (ADR 0018)
- `/TwitchCompanionAdmin` und `/api/admin/…`: nur lokal (`requireLocalRequest`).
- `/api/admin/…`: Ist `Origin` gesetzt, muss er `http://localhost:<PORT>` oder `http://127.0.0.1:<PORT>` sein, sonst 403. Gilt auch bei `CORS_ORIGINS=*`.
- Ab Stufe 2: ändernde Aktionen nur POST mit JSON und gesetzter eigener Herkunft.
- Die Seite ist nicht einbettbar: `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'`.
- Texte nur per `textContent` einsetzen.
- Dateien kommen aus `path.join(__dirname, 'public', 'admin')`, verwiesen wird mit relativen Pfaden (`admin.js`; die Adresse ohne `/` am Ende leitet weiter, der Pfad steht so nur in `ADMIN_PAGE_PATH`), versteckte Dateien werden nicht ausgeliefert. `__dirname` statt Arbeitsverzeichnis, weil die Tests in einem eigenen Ordner laufen.
- Keine Tokens, Secrets, Webhook-Adressen oder privaten Netzwerkadressen in Antworten oder auf der Seite.

## Konstanten (heute in `modules/admin/index.js` und `core/config.js`, Endpunkte der übrigen Bereiche in deren Modulen; Werte in den Dateien selbst)
`ADMIN_POLL_MS` wird der Seite über `/api/admin/overview` mitgegeben (`poll_ms`), damit der Wert nur an einer Stelle steht. `ADMIN_DIR`, `ADMIN_PAGE_PATH`, `ADMIN_OVERVIEW_PATH`, `ADMIN_RECENT_EFFECTS = 5`, `ADMIN_CSP`, `ADMIN_SHUTDOWN_PATH`, `ADMIN_RESTART_PATH`, `ADMIN_EXIT_DELAY_MS = 300`, `SERVER_RESTART_EXIT_CODE = 75`, `SERVER_SUPERVISED`, `ADMIN_LOG_STREAM_PATH`, `ADMIN_LOG_BUFFER_LINES = 1000`, `ADMIN_LOG_MAX_CHARS = 4000`, `ADMIN_LOG_PING_MS`, `LOG_REDACTED`, `LOG_PRIVATE_ADDRESS`, `ADMIN_ERROR_LOG_PATH`, `ERROR_LOG_MAX_ENTRIES = 1000`, `ERROR_LOG_FILE`, `ADMIN_WHITELIST_PATH`, `ADMIN_MODULES_PATH`, `ADMIN_EFFECT_MODE_PATH`, `ADMIN_EFFECT_CONFIRM_PATH`, `EFFECT_MODES`, `ADMIN_JSON_LIMIT = '1kb'`, `TWITCH_LOGIN_PATTERN`, `TWITCH_ID_PATTERN`.

## Nicht-Ziele Stufe 1
- Keine ändernden Aktionen, keine neuen POST-Endpoints.
- Keine Änderung an HA-Payload, Effekt-Queue, Konsolenbefehlen und Widget-Endpoints.
- Kein Zugriff vom Handy oder aus dem Heimnetz.
- Keine Auslieferung der OBS-Widgets (P3).
- Kein Live-Log, kein Live-Status des Streams.

## Akzeptanzkriterien Stufe 1
- `GET /TwitchCompanionAdmin` lokal liefert die Seite, die Übersicht zeigt die Werte des laufenden Servers.
- Dieselben Aufrufe aus dem Netzwerk oder mit fremdem Host: 403.
- `GET /api/admin/overview` mit `Origin: null`, `http://absolute` oder einer fremden Herkunft: 403, auch bei `CORS_ORIGINS=*`.
- Die Antwort enthält keinen Token und kein Secret.
- Dateien außerhalb von `public/admin` sind nicht abrufbar (z. B. `/TwitchCompanionAdmin/../.env`, `/TwitchCompanionAdmin/%2e%2e/tokens.json`).
- `/status` liefert weiterhin genau seine bisherigen Felder und `version`.
- Server gestoppt: Die Seite meldet „Server nicht erreichbar“ und erholt sich nach dem Neustart ohne Neuladen.
- Tests ohne echten Twitch-Chat und ohne Home Assistant (Attrappen, eigenes Arbeitsverzeichnis, AGENTS.md), neuer `test/admin-test.js` in `test/run-all.js`.

## Berührte Funktionen/Dateien
`server.js` (Middleware für Konsole, `GET /TwitchCompanionAdmin`, `GET /api/admin/overview`, Hilfsfunktion für die Statuswerte, Zeile in der Startanzeige), neu `public/admin/` (`index.html`, `admin.css`, `admin.js`), neu `test/admin-test.js`, `test/run-all.js`, Doku (ARCHITEKTUR, README, CHANGELOG, OFFEN).

## Status
Konzept vom Nutzer gebilligt (ADR 0018, 08.11.2026). Stufe 1 umgesetzt: Tests mit Attrappen (`test/admin-test.js`), Seite mit Attrappen im Browser geprüft (Anzeige, Server weg und zurück, schmale Breite). Vom Nutzer am echten Server mit echtem Twitch-Login gesehen (08.11.2026). Aufruf von einer fremden IP-Adresse ist nicht getestet (Test läuft über 127.0.0.1, geprüft wird der fremde Host-Header). Stufe 2 umgesetzt: Server-Endpoints mit Attrappen (`test/admin-test.js`, Szenarien `server-beenden` und `server-neustart`), die Schleife in `AuthServer.cmd` mit dem echten Skript und einem Ersatz für `server.js` (`test/authserver-test.js`), die Seite im Browser mit Attrappen (Rückfrage, echter Neustart des Prozesses über dieselbe Schleife, Beenden, Warnung „Server läuft noch“, „Neustart ausgeblieben“, schmale Breite). Vom Nutzer am echten Server getestet (08.11.2026). Gruppe „Optionale Module“ umgesetzt: Lichter im Test `test/admin-format-test.js`, Einklappen und Merken im Browser mit Attrappen. Stufe 3 umgesetzt: Server-Teil mit Attrappen (`test/admin-test.js`, Szenario `live-log`), Reiter im Browser mit Attrappen (Mitlaufen, Hochscrollen, Filter, echter Neustart des Prozesses, schmale Breite); am echten Server noch nicht geprüft. Fehlerprotokoll: Datei und Endpoint mit Attrappen (Szenarien `fehler-protokoll`, `fehler-defekt`), Umschalter im Browser mit Attrappen; ein echter Rechnerabsturz ist nicht getestet. Stufe 5 umgesetzt: Endpoints mit Attrappen (Szenario `whitelist`), Reiter im Browser mit Attrappen; vom Nutzer am echten Server mit echter Twitch-Abfrage getestet (09.11.2026). Stufe 4, Modul-Schalter umgesetzt: Endpoint mit Attrappen (Szenario `module`), Reiter im Browser mit Attrappen; vom Nutzer am echten Server getestet (09.11.2026, BdU-Chat aus und an, `!BdU` ignoriert bzw. beantwortet). Stufe 4, Effekt-Modus umgesetzt: Endpoints mit Attrappen (Szenario `effekte`, `test/k3-test.js`), Reiter im Browser mit Attrappen; am echten Server und mit Home Assistant noch nicht geprüft. Offen: Bot-Zuordnung aus Stufe 4, Stufe 6. Ziele der Statistik: Spec `statistik.md`. Stufe 7 (Topics) umgesetzt: Endpoints mit Attrappen (`test/topics-test.js`), Lichter in `test/admin-format-test.js`, Reiter im Browser mit Attrappen (Bedienen, Anzeige und Liste speichern); am echten Server noch nicht geprüft.
