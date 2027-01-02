# Spec: Token-Ausgabe an Widgets (`/token`)

Stand: 02.01.2027. **Umgesetzt (ADR 0029, Stufe 4);** die Prüfung in OBS (Akzeptanzkriterium 9) steht aus. Issue: #57, Punkt 3. Gründe und Migrationsplan: [ADR 0029](../adr/0029-token-ausgabe-abschalten.md). Bezug: [ADR 0013](../adr/0013-zugriffsschutz-token-und-herkunft.md), [ADR 0018](../adr/0018-webkonsole-nur-lokal-mit-reitern.md), [webkonsole.md](webkonsole.md), [verbraucher-kennung.md](verbraucher-kennung.md).

## Ziel
Der Twitch-Token des Broadcasters verlässt den Server in der Vorgabe nicht. Für ältere Widgets lässt sich die Ausgabe in der Webkonsole vorübergehend wieder einschalten.

**Für Verbraucher:** Neue Widgets und neue Funktionen verwenden `/token` nicht. Fehlt etwas, eine Serveranforderung anlegen ([VERBRAUCHER.md](../VERBRAUCHER.md)).

## `GET /token`
- **Zugriff:** nur vom eigenen Rechner (Loopback-Adresse und Host `localhost`, `127.0.0.1` oder `[::1]`), ohne `Origin` oder mit erlaubter Herkunft. Diese Prüfungen kommen zuerst und antworten unabhängig vom Schalter gleich:

| Fehler | Antwort | Wann |
|---|---|---|
| 403 | `{ "error" }` | Aufruf aus dem Netzwerk oder mit fremdem Host |
| 403 | `{ "error", "origin" }` | Herkunft nicht erlaubt |

- **Kennung:** `client` und `client_version` wie überall, freiwillig.

### Ausgabe aus (Vorgabe)
Antwort immer 403, auch ohne Anmeldung bei Twitch. Der Server prüft oder erneuert dafür keinen Token.

```json
{ "error": "Der Server gibt keinen Twitch-Token mehr aus. Bitte das Widget aktualisieren.", "code": "token_disabled" }
```

- Verbraucher erkennen den Fall an `code`, nicht am Text. `code` gibt es nur bei dieser Antwort.
- **Log:** eine Warnung je Herkunft und bekanntem Verbraucher seit dem Serverstart (`[Token] Ausgabe abgelehnt für Widget-Herkunft: …`), mit dem Hinweis, das Widget zu aktualisieren, und dem Ort des Schalters. Die Zeile `[HTTP] GET /token … -> 403` erscheint wie jeder Fehler.
- Name und Version des Aufrufers werden wie bei jeder Anfrage erfasst; so ist in der Webkonsole zu sehen, welches Widget veraltet ist.

### Ausgabe an (Notschalter)
Antwort 200:

| Feld | Bedeutung |
|---|---|
| `access_token` | gültiger Access-Token des Broadcasters |
| `broadcaster_id` | Twitch-ID des Broadcasters |
| `client_id` | Client-ID der Twitch-Anwendung, kein Secret |
| `expires_at` | Ablauf des Tokens, ISO 8601 |

| Fehler | Antwort | Wann |
|---|---|---|
| 401 | `{ "error", "hint" }` | nicht bei Twitch angemeldet oder Erneuerung fehlgeschlagen |

Log: `[Token] Ausgabe an Widget-Herkunft: …`, einmal je Herkunft und bekanntem Verbraucher.

Das entspricht dem Verhalten vor ADR 0029, mit denselben Feldern und Fehlern.

## Der Schalter
Die Startanzeige nennt ihn als unsicher, solange er an ist, wie bei `CORS_ORIGINS=*`. Ist er aus, steht dort nichts dazu.

### Webkonsole
- Eigene Karte „Token-Ausgabe an Widgets“ im Reiter „Einstellungen“, Vorgabe aus. Sie erklärt, wozu der Schalter da ist (nur für ältere Widgets, die ohne Token nicht starten) und was er kostet (eine fremde Seite könnte den Token abgreifen).
- Eingeschaltet zeigt die Karte eine Warnung.
- Umschalten wirkt sofort, ohne Neustart und ohne Rückfrage, damit es im Stream schnell geht.
- Schlägt das Umschalten fehl, springt der Schalter zurück und die Meldung steht darunter in der Karte.
- Kein Konsolenbefehl und kein Endpunkt für Widgets: Der Schalter liegt nur in der Webkonsole (ADR 0029).

### `POST /api/admin/token-output`
- Inhalt `{ "enabled": true|false }`, Antwort `{ "ok": true, "changed": true|false, "token_output": { "enabled": true|false } }`.
- Zugriff und Fehler wie bei den übrigen ändernden Aktionen der Webkonsole: 403 ohne eigene Herkunft (auch bei Herkunft `null`), 415 ohne JSON, 413 bei zu großem Inhalt. 400, wenn `enabled` kein Wahrheitswert ist.
- Jede Änderung steht im Log: `[Webkonsole] Token-Ausgabe an Widgets: an` bzw. `aus`.

### `GET /api/admin/overview`
Feld `token_output` mit `{ "enabled": true|false }`. `/status` bekommt das Feld nicht.

### Speicherung
- Datei `token_output.json` mit `{ "enabled": true|false }`, geschrieben nur bei einer Änderung, überdauert Neustarts, keine Personendaten.
- Fehlt die Datei, ist sie defekt oder steht etwas anderes darin: aus.
- Lässt sich die Datei nicht schreiben, bleibt der Schalter, wie er war, und der Endpunkt antwortet mit 500.

## Was sich nicht geändert hat
- `/login`, `/login-bot` und `/callback`, die eigene Token-Erneuerung des Servers und alle übrigen Endpunkte.
- Mit Herkunft `null` bleiben die übrigen Endpunkte für Widgets erreichbar (ADR 0029, „Nicht gelöst“; #57).

## Akzeptanzkriterien
1. Ohne Datei: `GET /token` lokal mit Herkunft `null` antwortet 403 mit `code: "token_disabled"`, die Antwort enthält keinen Token und keine IDs.
2. Aufruf mit fremdem Host oder fremder Herkunft: Antwort wie vor ADR 0029, ohne `code`.
3. Zwei Abrufe desselben Widgets: eine Warnung im Log.
4. Einschalten über die Webkonsole: Der nächste Abruf liefert ohne Neustart dieselben vier Felder wie vor ADR 0029. Ausschalten wirkt ebenso sofort.
5. Der Schalter übersteht einen Neustart. Die Startanzeige warnt nur, wenn er an ist.
6. Defekte Datei oder `enabled` ohne Wahrheitswert: aus.
7. `POST /api/admin/token-output` mit Herkunft `null`, fremder Herkunft oder ohne `Origin`: 403, der Schalter bleibt, wie er war.
8. Weder Übersicht noch Log enthalten den Token.
9. In OBS (Nutzer): Alle Widgets starten mit abgeschalteter Ausgabe; Wette, Abstimmung und Münzwurf laufen.

## Stand der Abnahme
- Vorbedingung erfüllt: kein Abruf von `/token` in zwei großen Streams mit Wetten und Abstimmungen (29./30.12. und 30./31.12.2026, Server-Log; ADR 0029, Stufe 2).
- Kriterien 1–8: automatisch getestet (`test/admin-test.js`, Szenarien `token-ausgabe`, `token-ausgabe-an`, `token-ausgabe-defekt`, `ohne-tokens`; `test/core-test.js`; `test/module/admin-test.js`).
- Kriterium 9: offen, prüft der Nutzer in OBS.

## Festgelegt von
- **Nutzer (27.12.2026):** Vorgabe aus, Notschalter in der Webkonsole, im Stream umlegbar, bleibt nach Neustart erhalten, Hinweis in der Startanzeige, 403 mit Hinweis, keine neuen Nutzer (ADR 0029 freigegeben).
- **Claude, nicht einzeln zur Wahl gestellt:** Namen von Datei, Endpunkt und Feld, eigene Karte, keine Rückfrage, defekte Datei bedeutet aus, 500 bei Schreibfehler, 403 auch ohne Anmeldung bei Twitch.
