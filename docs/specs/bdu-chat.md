# Spec: BdU-Chat (`!BdU`)

## Ziel
Zuschauer schicken dem KI-BdU im Chat einen Funkspruch und erhalten eine Antwort als Reply: vom Bot-Account „DerBdu“ ohne Präfix, ohne Bot vom Broadcaster als „FT vom BdU: …“ (ADR 0017). Die Antwort erzeugt das Enigma-Widget (Repository `BombingFritz/Uboat-Widget`, `docs/specs/chat-modus.md`); der Server erkennt, begrenzt und postet. Entscheidung: ADR 0014.

## Verhalten
### Erkennung
- `channel.chat.message`, Text beginnt mit `!bdu` (Groß-/Kleinschreibung egal) gefolgt von Leerzeichen und Text. Eigene Funktion `handleBduCommand(evt)`, Aufruf neben `handleChatCommand`.
- Text nach dem Befehl trimmen und auf `BDU_MAX_INPUT_CHARS` (200) kürzen. Leerer Text: ignorieren, nichts zählen.
- Nachrichten aus fremdem Shared-Chat-Kanal ignorieren (`source_broadcaster_user_id`, wie in `handleChatNotification`).

### Prüfreihenfolge (erste zutreffende Regel gilt)
0. **Modul deaktiviert** (Konsole `bdu deactivate` oder Webkonsole, gespeichert in `modules.json`, Nutzer 07.11.2026): ignorieren, nichts zählen, keine Ausgabe im Chat; Konsolenzeile „ignoriert – BdU-Chat deaktiviert“.
1. **Kein Widget verbunden** (keine offene Events-Verbindung): ignorieren. Nichts zählen, keine Warnung.
2. **Funkstille aktiv:** ignorieren, keine Ausgabe.
3. **Tagesobergrenze erreicht** (`BDU_DAILY_LIMIT` = 60 je Kalendertag in Ortszeit des Servers, 0 = aus): ignorieren. Bei einem Stream über Mitternacht beginnt der Zähler um 0:00 neu; das ist so gewollt (Nutzer, 04.11.2026).
4. **Globales Limit:** Seit der letzten angenommenen Anfrage sind weniger als `BDU_GLOBAL_COOLDOWN_MS` (3 min) vergangen → Verstoß.
5. **Nutzerlimit:** Der Nutzer (`chatter_user_id`) hat in den letzten `BDU_USER_WINDOW_MS` (30 min) schon `BDU_USER_MAX` (3) angenommene Anfragen → Verstoß.
6. Sonst: **annehmen.** Zeitpunkt für globales und Nutzerlimit speichern und den Tageszähler erhöhen, Anfrage `{id, text}` mit neuer `id` per Events an das Widget, Zuordnung `id → message_id` merken. Scheitert die Anfrage, nimmt der Server die Zählung zurück (siehe „Gescheiterte Anfrage“).

### Verstoß gegen ein Limit
- Liegt die letzte Warnung mindestens `BDU_WARNING_COOLDOWN_MS` (10 min) zurück: als Antwort auf die Chat-Nachricht „Funkverkehr einschränken, Feind peilt ein!“ posten.
- Sonst: keine Ausgabe.
- Keine Ausnahmen für Broadcaster oder Mods.

### Antwort des Widgets (`POST /api/bdu/answer`, JSON)
- `{id, status: "ok", text}`: Bekannte, noch offene `id` → Text, auf 500 Zeichen gekürzt (Twitch-Limit), per `POST /helix/chat/messages` mit `reply_parent_message_id` posten. Seit ADR 0017 über den Bot „DerBdu“, wenn eingerichtet (gilt auch für Warnung und Funkstille-Ansage), dann ohne Präfix (Nutzer, 07.11.2026: der Absender zeigt schon, wer spricht). Sendet der Broadcaster (kein Bot oder Rückfall), steht „FT vom BdU: “ davor; die Kürzung zählt das Präfix mit. Unbekannte oder abgelaufene `id`: verwerfen, loggen.
- `{id, status: "quota", error}`: **Funkstille** starten (siehe unten), nichts zur Anfrage posten. Antwort an das Widget: `{ok: true, silenceUntil}` (Zeitstempel in ms; beim Tageskontingent `null`).
- `{id, status: "error"}` (auch `ok` ohne Text): **gescheiterte Anfrage**, siehe unten.
- Kommt binnen `BDU_ANSWER_TIMEOUT_MS` (120 s; das Widget hält Anfragen bis zu 60 s für den Kaleu zurück) keine Antwort: Anfrage verwerfen, loggen, **gescheiterte Anfrage**. Eine spätere Antwort bekommt 404 und wird nicht gepostet.

### Gescheiterte Anfrage (Issue #99, seit 26.11.2026)
Vorher wurde bei `error` nichts gepostet, und die Anfrage zählte trotzdem. Im Stream vom 25.11.2026 bekam ein Zuschauer bei überlasteter KI („high demand“) deshalb gar keine Rückmeldung.

**Entscheidungen des Nutzers (26.11.2026):**
- Wortlaut „Funkspruch nicht durchgekommen, Störung im Äther. Später erneut funken!“ (`BDU_ERROR_TEXT`).
- Gilt für alle Fehler, auch für Zeitüberschreitung.
- Die Anfrage wird nicht angerechnet. Zurückgenommen werden:
  - der Eintrag im Nutzerlimit,
  - der Tageszähler (nur am selben Kalendertag),
  - das globale Limit, aber nur, wenn seitdem keine andere Anfrage angenommen wurde.

**Ablauf:**
- Die Störungsmeldung geht als Antwort auf die `!BdU`-Nachricht an den Chat, über denselben Absender wie die übrigen BdU-Zeilen, ohne Präfix (wie Warnung und Funkstille).
- **Gegen Dauerschleife** (von Claude festgelegt): höchstens eine Störungsmeldung je `BDU_ERROR_NOTICE_COOLDOWN_MS` (2 min). Weitere Fehler in dieser Zeit stehen nur im Log, werden aber ebenfalls nicht angerechnet.
- **Während einer Funkstille** keine Störungsmeldung.
- `quota` bleibt, wie es ist: Funkstille mit Ansage, keine Störungsmeldung.
- Wiederholungen bei Überlastung (HTTP 503 bzw. `UNAVAILABLE`) gehören ins Widget, nicht in den Server.

### Funkstille (betrifft nur den Chat)
- Auslöser: `status: "quota"` vom Widget.
- Dauer: 30 min (`BDU_SILENCE_MS`). Deutet der Fehlertext auf das Tageskontingent hin (z. B. „per day“), bis zum nächsten `stream.online` bzw. Neustart. Erkennung über den Fehlertext („per day“, „perday“, „daily“, „täglich“, Groß-/Kleinschreibung egal).
- Beim Start einmal posten: „BdU befiehlt Funkstille bis HH:MM Uhr – Meldungen werden nicht beantwortet.“ (Ortszeit des Servers; beim Tageskontingent „bis auf Weiteres“).
- Erneuter Auslöser direkt nach Ablauf: Funkstille verlängern, ohne neue Ansage.

### Server-Sent Events (`GET /api/bdu/stream`)
- Nur Loopback (Muster `/token`, ADR 0013), Herkunftsprüfung wie bei allen Browser-Anfragen.
- Beim Verbinden `retry: 5000` und Ereignis `hello` mit `{server, bduChat: true}` (das Widget wertet es nicht aus); danach Ereignis `request` mit `{id, text}`; Kommentarzeile alle 30 s gegen Verbindungsabbruch.
- Mehrere Verbindungen: Anfrage nur an die zuletzt verbundene.

### Verhalten des Widgets (Gegenstück, Stand Widget 1.3.0)
Festgelegt im Widget-Repository (`docs/specs/chat-modus.md`, ADR 0004 dort); hier nur, was für den Server zählt:
- Chat-Modus ist im Widget standardmäßig aus und steht seit 1.3.0 im eingeklappten Bereich „Für Streamer: Chat-Modus“. Server-Adresse dort, Standard `http://localhost:3000`.
- Vorrang des Kaleu: Das Widget beantwortet eine Chat-Anfrage frühestens 60 s nach dem letzten eigenen Funkspruch und nie während eines laufenden. Die Antwort kommt deshalb bis zu etwa 60 s plus KI-Zeit später; `BDU_ANSWER_TIMEOUT_MS` (120 s) deckt das ab.
- Es wartet höchstens eine Anfrage. Kommt eine zweite, solange eine wartet, antwortet das Widget sofort mit `{id, status: "error", error: "Warteschlange voll"}`. Mit dem globalen Limit (eine Anfrage je 3 min) kommt das praktisch nicht vor.
- Antworten haben höchstens 400 Zeichen, eine Zeile, ohne Markdown und ohne Absendernamen; die Kürzung auf 500 Zeichen im Server greift also nur mit Präfix im Rückfall.
- `status: "quota"` bei HTTP 429 bzw. `RESOURCE_EXHAUSTED` der KI, mit Fehlertext bis 300 Zeichen; daran unterscheidet der Server Minuten- und Tageskontingent. Der Widget-Hinweis empfiehlt Flash-Lite-Modelle wegen der kleinen kostenlosen Kontingente; zur Modellwahl gibt es seit 1.3.0 einen Benchmark im Widget-Repository.
- Chat-Anfragen und -Antworten erscheinen nicht im Widget und nicht in seinem Funkverlauf.

### Konstanten (oben in `modules/bdu/index.js`, bis Schritt 4 von ADR 0027 in `server.js`)
`BDU_MAX_INPUT_CHARS = 200`, `BDU_GLOBAL_COOLDOWN_MS = 3 min`, `BDU_USER_WINDOW_MS = 30 min`, `BDU_USER_MAX = 3`, `BDU_WARNING_COOLDOWN_MS = 10 min`, `BDU_ANSWER_TIMEOUT_MS = 120 s`, `BDU_SILENCE_MS = 30 min`, `BDU_ERROR_NOTICE_COOLDOWN_MS = 2 min`, `BDU_REPLY_PREFIX = 'FT vom BdU: '` (nur beim Versand als Broadcaster), Texte für Warnung, Störungsmeldung (`BDU_ERROR_TEXT`) und Funkstille.

### Zustand (RAM, ADR 0002)
Letzte angenommene Anfrage, angenommene Zeitpunkte je Nutzer, letzte Warnung, letzte Störungsmeldung, Funkstille bis, offene Anfragen `id → {message_id, Nutzer, angenommen, vorherige letzte Annahme, Kalendertag}`, verbundene Events-Clients.

### Status und Konsole
- `/status`: `bdu_widget_connected`, `bdu_silence_until`, `modules.bdu`.
- Konsole: `bdu show` (Schalter, Limits, Funkstille, offene Anfrage), `bdu silence off` (Funkstille beenden), `bdu activate` / `bdu deactivate` (Modul ein- bzw. ausschalten, bleibt nach Neustart; beim Deaktivieren werden offene Anfragen verworfen, eine späte Antwort des Widgets bekommt 404 und wird nicht gepostet; die Widget-Verbindung bleibt bestehen).

## Nicht-Ziele
- KI-Aufruf, Prompt oder Funkverlauf im Server.
- Absendernamen in der Antwort; Ausnahmen von den Limits.
- Persistenz der Limits über Neustarts.
- Home-Assistant-Effekte für BdU-Funksprüche (später über `scheduleEffect` denkbar).

## Akzeptanzkriterien
- `!BdU Feindkontakt` mit verbundenem Widget: genau eine Events-Nachricht; nach Antwort genau eine Chat-Nachricht als Reply (von DerBdu ohne Präfix, ohne Bot „FT vom BdU: …“ vom Broadcaster).
- Ohne verbundenes Widget: keine Ausgabe, und die nächste Anfrage nach dem Verbinden wird angenommen.
- Zweite Anfrage (anderer Nutzer) nach 2 min: keine Weiterleitung; Warnung, wenn seit 10 min keine Warnung kam.
- Vierte angenommene Anfrage eines Nutzers binnen 30 min: Verstoß.
- Zwei Verstöße binnen 10 min: höchstens eine Warnung.
- `status: "quota"`: eine Funkstille-Ansage; danach 30 min keine Weiterleitung und keine Warnungen.
- Antwort nach 120 s oder mit unbekannter `id`: kein Chat-Post.
- `status: "error"` oder keine Antwort binnen 120 s:
  - eine Störungsmeldung als Antwort auf die Nachricht, höchstens eine je 2 min, keine während der Funkstille
  - danach wird ein anderer Zuschauer sofort angenommen
  - derselbe Zuschauer darf mehr als dreimal hintereinander fragen
  - der Tageszähler bleibt unverändert
  - Test `test/bdu-test.js`
- Text über 200 Zeichen kommt gekürzt beim Widget an; Antwort über 500 Zeichen wird gekürzt gepostet.
- Aufruf von `/api/bdu/stream` oder `/api/bdu/answer` aus dem Netzwerk: 403.
- Tests ohne echten Twitch-Chat (Attrappen, eigenes Arbeitsverzeichnis, AGENTS.md).

## Berührte Funktionen/Dateien
Seit Schritt 4 von ADR 0027 alles in `modules/bdu/index.js`: Konstanten, Erkennung von `!bdu`, Helfer für Limits/Funkstille/Chat-Post, `GET /api/bdu/stream`, `POST /api/bdu/answer`, `express.json()`, `stream.online` (Funkstille Tageskontingent beenden), Konsolenbefehle. Seit Issue #157 hängt der Modul-Host es ein (Chat-Befehl, Routen, Hilfe, `stream.online`); `/status`-Felder und Startzeile meldet das Modul über Haken. Wo was im Code steht: `docs/ARCHITEKTUR.md`. Schnittstelle, Texte und Logzeilen unverändert.

## Status
umgesetzt, zusammen mit Enigma-Widget 1.2.0; Schnittstelle seitdem unverändert, mit Widget 1.3.0 vom Nutzer erprobt und am Code abgeglichen (08.11.2026). Test mit Attrappen (EventSub per lokalem WebSocket, Helix-Aufrufe protokolliert, steuerbare Uhr, eigenes Arbeitsverzeichnis): 35/35 Akzeptanzprüfungen; Ende-zu-Ende mit dem Widget im Headless-Chromium: 18/18. Mit echtem Twitch und im Livestream erprobt (03.11.2026; Abnahme unter Last in #56); seit 07.11.2026 auch über DerBdu (ADR 0017). Limits, Warnung und Funkstille unter Last noch nicht erreicht. Offene Feldfrage: `source_broadcaster_user_id` für Shared Chat ist wie bei `handleChatNotification` nicht gegen reale Events belegt [UNGEKLÄRT].
