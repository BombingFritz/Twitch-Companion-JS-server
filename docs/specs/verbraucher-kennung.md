# Spec: Name und Version der Verbraucher

Stand: 05.12.2026, vereinbart, noch nicht umgesetzt. Issue: #70. Bezug: #57 (Widget-Schlüssel), #50 (Widgets über den Server), [ADR 0013](../adr/0013-zugriffsschutz-token-und-herkunft.md), [ADR 0018](../adr/0018-webkonsole-nur-lokal-mit-reitern.md), [ADR 0023](../adr/0023-nur-der-server-fragt-twitch.md), [chat-bruecke.md](chat-bruecke.md), [webkonsole.md](webkonsole.md).

## Ziel
Der Server weiß, welche Widgets und Plugins ihn gerade nutzen und in welcher Version. Die Webkonsole zeigt das an. Heute kommen alle OBS-Widgets mit Herkunft `null`, im Protokoll ist nicht zu erkennen, wer `/token` geholt hat.

Nicht Ziel: Authentifizierung oder Rechte. Die Angabe ändert nichts daran, wer was darf (ADR 0013).

## Entscheidungen

**Vom Nutzer entschieden (04. und 05.12.2026):**

| Nr. | Entscheidung |
|---|---|
| E1 | Ein Verbraucher meldet sich mit den Abfrageparametern `client` und `client_version` an jeder Anfrage. |
| E2 | Namen sind frei nach Regel, dazu gibt es eine Liste empfohlener Namen. |
| E3 | Wer sich seit dem Serverstart gemeldet hat, gilt als angemeldet. Verstummt ein Widget, das den Server laufend nutzt, wird sein Licht gelb (05.12.2026). |
| E4 | Die Meldungen liegen nur im Arbeitsspeicher (ADR 0002). |
| E5 | `GET /status` nennt die Serverversion im Feld `version`, auch ohne Anmeldung bei Twitch. |
| E6 | Hinweise, die von der Version eines Widgets abhängen, sind ein eigener späterer Schritt. |
| E7 | Alle Widgets und Plugins bekommen eine Statusanzeige mit Licht und Version. Der Aufbau der Übersicht bleibt sonst wie heute. |
| E8 | Erwartete Widgets, die sich nicht gemeldet haben, erscheinen rot. So ist vor Streambeginn zu sehen, ob alles da ist. |

**Von Claude festgelegt, nicht einzeln zur Wahl gestellt:**
- **Zwei Schritte:** Rot (E8) kommt erst, wenn die Widgets ihre Kennung senden. Sonst wären nach dem Server-Update alle noch nicht angepassten Widgets rot, obwohl sie laufen.
- **Gelb für alle laufend verbundenen Widgets,** also auch Enigma, CheckTalk, CoinFlip und die RimWorld-Mod. Gefragt war der Nutzer nur nach SpargelPoll und Wetten-Widget.
- **Stream-Deck-Plugin:** Erwartung „nicht genutzt“, weil es das Plugin noch nicht gibt. Der Entwurf sah „immer“ vor.
- Höchstens 50 Einträge, eine Minute bis Gelb, eine Minute Schonfrist nach dem Start

## Vertrag

### Angabe des Verbrauchers
Jede Anfrage eines Verbrauchers darf zwei Abfrageparameter tragen:
- `client`: Name, 1–32 Zeichen `a-z0-9_-`. Gleiche Regel und gleicher Name wie an der Chat-Brücke.
- `client_version`: Version, 1–32 Zeichen `0-9A-Za-z.+-`, empfohlen SemVer (`1.0.1`, `0.9.0-beta.2`).

Das gilt für alle Pfade, die Verbraucher aufrufen: `/token`, `/status`, `/api/…` samt SSE-Strömen und POST-Endpunkten. Ausgenommen sind `/api/admin/…`, die Webkonsole und der Login.

```
GET  /token?client=spargelpoll&client_version=1.1.0
GET  /api/topics/stream?client=checktalk&client_version=0.4.0
GET  /api/chat/stream?client=rimworld&client_version=0.2.0&commands=…
POST /api/topics/next?client=streamdeck&client_version=1.0.0
```

### Empfohlene Namen
| Verbraucher | `client` | Nutzt den Server | Erwartung (Schritt 2) |
|---|---|---|---|
| SpargelPoll (TwitchPoll) | `spargelpoll` | fragt alle 2–5 s | immer |
| Wetten-Widget (TwitchPredictionWidget) | `wetten` | fragt alle 2–10 s | immer |
| CoinFlip | `coinflip` | Strom der Chat-Brücke | immer |
| CheckTalk-Widget | `checktalk` | Strom der Intro-Topics | immer |
| Enigma (Uboat-Widget) | `enigma` | Strom des BdU-Chats, nur im Chat-Modus | bei Kategorie UBOAT |
| RimWorld-Mod | `rimworld` | Strom der Chat-Brücke | bei Kategorie RimWorld |
| Stream-Deck-Plugin | `streamdeck` | je Tastendruck | nicht genutzt, bis es das Plugin gibt |

`coinflip` und `rimworld` senden die beiden Verbraucher an der Chat-Brücke schon heute.

### Verhalten des Servers
- **Freiwillig:** Fehlt eine Angabe oder ist sie ungültig, antwortet der Server wie bisher, nie mit 400. Ausnahme bleibt `client` an der Chat-Brücke, der dort schon Pflicht ist.
- **Ungültige Werte** erscheinen weder im Protokoll noch in der Webkonsole. Auch die Zeile `[HTTP] …` ersetzt sie durch `…`, wie heute `code` und `state`.
- **Ohne gültige Angabe** gilt der Verbraucher als „unbekannt“, unterschieden nach Herkunft.
- **Erfassung** je Paar aus `client` und `client_version`: erste und letzte Meldung, Zahl der offenen SSE-Ströme. Abgelehnte Anfragen fremder Herkunft zählen nicht. Höchstens `CLIENT_MAX_ENTRIES` (50) Einträge; darüber fällt der am längsten nicht gesehene heraus, zuerst solche mit Namen außerhalb der Liste und ohne offenen Strom.
- **Protokoll:** eine Zeile, wenn ein Paar zum ersten Mal seit dem Start auftaucht: `[Verbraucher] spargelpoll 1.1.0 meldet sich (Herkunft null)`. Die Zeile `[Token] Ausgabe an Widget-Herkunft: …` nennt zusätzlich den Namen, falls angegeben.
- **Datenschutz:** nur Name, Version, Art der Herkunft und Zeitpunkte. Keine Adressen, keine Daten über Zuschauer.

### `GET /status`
Neues Feld `version` mit der Serverversion, z. B. `"1.4.0"`, auch ohne gespeicherte Tokens. Ein Widget kann damit eine Mindestversion prüfen. Fehlt das Feld, ist der Server älter.

ADR 0018 schloss neue Felder in `/status` aus, weil der Server damals aus dem Heimnetz erreichbar war. Seit 1.2.0 ist er das nicht mehr (Nachtrag im ADR).

### `GET /api/admin/overview`, Feld `clients`
```json
"clients": {
  "widgets": [
    { "client": "spargelpoll", "name": "SpargelPoll", "level": "ok", "version": "1.1.0", "last_seen": "…", "open_streams": 0 }
  ],
  "entries": [
    { "client": "spargelpoll", "version": "1.1.0", "origin": "null", "first_seen": "…", "last_seen": "…", "open_streams": 0 },
    { "client": null, "version": null, "origin": "none", "first_seen": "…", "last_seen": "…", "open_streams": 1 }
  ]
}
```
- `widgets`: je Name aus der Liste ein Eintrag, auch ohne Meldung, dazu jeder weitere gemeldete Name. Laufen mehrere Versionen, zählt die zuletzt gemeldete.
- `entries`: alle erfassten Paare, für die Fehlersuche.
- `origin`: `null`, `none` (ohne `Origin`) oder `listed` (eingetragene Herkunft). Zeiten als ISO 8601, ohne Meldung `null`.

| `level` | Licht | Bedeutung |
|---|---|---|
| `ok` | grün | hat sich seit dem Serverstart gemeldet |
| `warn` | gelb | nutzt den Server sonst laufend, hat aber seit mindestens einer Minute (`CLIENT_SILENT_MS`) keine Anfrage gestellt und keinen offenen Strom. Das Widget ist ausgefallen, oder OBS hat die Quelle abgeschaltet, weil sie nicht sichtbar ist. |
| `off` | grau | seit dem Serverstart nicht gemeldet |
| `bad` | rot | erst ab Schritt 2: erwartet, aber seit dem Serverstart nicht gemeldet |

Gelb gibt es nur für Namen aus der Liste, die den Server laufend nutzen, also nicht für das Stream-Deck-Plugin.

### Webkonsole
- Je Eintrag in `widgets` ein Licht mit Version, letzte Meldung als Tooltip. Die Stelle in der Übersicht stimmt die Umsetzung mit dem Nutzer ab, ohne bestehende Karten umzubauen.
- Die vorhandenen Lichter (BdU-Chat, Intro-Topics, Chat-Brücke) behalten ihre Bedeutung.

## Schritt 2: erwartete Widgets
Beginnt, wenn die Widgets ihre Kennung senden.
- **Erwartung je Name aus der Liste:** „immer“, „bei Kategorie …“ oder „nicht genutzt“, Vorgaben siehe Tabelle. „Nicht genutzt“ hat kein Licht.
- **Rot** erscheint frühestens eine Minute nach dem Serverstart, damit sich alle melden können. Bei „bei Kategorie …“ nur, solange die Twitch-Kategorie passt.
- **Einstellbar** im Reiter „Einstellungen“, gespeichert in einer eigenen kleinen JSON-Datei mit Eintrag in `docs/DATENKATALOG.md`. Geschrieben wird nur bei einer Änderung.
- **Grenze:** Der Server sieht nicht, ob OBS läuft.

## Was Verbraucher tun
- Kennung an jede Anfrage anhängen. Ein älterer Server übergeht sie, die Widgets können sich also vor oder nach dem Server-Update anpassen.
- Wer den Server nicht laufend nutzt, meldet sich beim Laden einmal, z. B. mit `GET /status?client=…&client_version=…`.

## Verworfene Wege
- **Kopfzeile `X-Companion-Client`:** `EventSource` kann keine eigenen Kopfzeilen senden. Bei `fetch` löst sie eine zusätzliche CORS-Vorabfrage aus.
- **Ein Parameter `client=name/version`:** bricht die Regel für `client` an der Chat-Brücke.
- **Eigener Anmeldeaufruf:** Nach einem Neustart des Servers fehlt die Anmeldung bis zum nächsten Aufruf.

## Akzeptanzkriterien
**Schritt 1**
1. Anfrage mit gültiger Angabe: Eintrag mit Name, Version und Herkunft; eine Protokollzeile beim ersten Mal, keine beim zweiten.
2. Anfrage ohne Angabe: Antwort unverändert, Eintrag „unbekannt“.
3. Ungültige Angabe (zu lang, Sonderzeichen, Zeilenumbruch, HTML): Antwort unverändert, kein Rohwert in Log oder Übersicht.
4. SSE-Strom: `open_streams` steigt beim Öffnen und sinkt beim Schließen.
5. Mehr als `CLIENT_MAX_ENTRIES` Paare: Die Zahl der Einträge bleibt begrenzt.
6. `/api/admin/…` und abgelehnte fremde Herkünfte erzeugen keinen Eintrag.
7. Chat-Brücke: `client` bleibt Pflicht wie bisher.
8. Lichter: ohne Meldung grau, nach einer Anfrage grün mit Version. Ein laufend verbundenes Widget wird nach einer Minute Stille gelb und mit der nächsten Anfrage wieder grün. Mit offenem Strom bleibt es grün.
9. `GET /status` enthält `version`, auch ohne Tokens.

**Schritt 2**

10. Erwartet und nicht gemeldet: rot, aber nicht in der ersten Minute. Bei „bei Kategorie …“ nur in der passenden Kategorie.
11. Die Einstellung übersteht einen Neustart.

## Umsetzung (Hinweise)
- Eigenes Modul nach ADR 0027, Regeln und Lichter als reine Logik in `lib/`. Die Erfassung läuft nach der Herkunftsprüfung in `core/http.js`.
- Mit Schritt 1 anzupassen: `webkonsole.md` (dort steht, dass `/status` unverändert bleibt) und `docs/ARCHITEKTUR.md`.

## Ausblick
Die Übersicht soll später nach Modulen geordnet sein (Nutzer, 04.12.2026). Das ist nicht Teil dieser Spec.
