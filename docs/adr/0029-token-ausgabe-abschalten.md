# ADR 0029: Token-Ausgabe an Widgets (`/token`) standardmäßig abschalten

**Status:** Akzeptiert (27.12.2026, Nutzer), noch nicht umgesetzt. Bis zur Umsetzung (Stufe 4) gibt `/token` den Token wie bisher aus. Bezug: #57, Punkt 3. Ändert ADR 0003 (Präzisierung) und ADR 0013 und führt ADR 0023 zu Ende. Vertrag: [token-ausgabe.md](../specs/token-ausgabe.md).
Vom Nutzer entschieden (27.12.2026): #57 vor #206; mit dem Wetten-Widget und diesem ADR beginnen; der Notschalter kommt in die Webkonsole und lässt sich im laufenden Stream umlegen; ein Stream ohne `GET /token` genügt als Beobachtung (Stufe 2). Diese Beobachtung ist der nächste große Stream; vorher keine größeren Änderungen am Server, Stufe 4 also erst danach.
Von Claude vorgeschlagen, vom Nutzer mit dem ganzen ADR freigegeben: alles Übrige unter „Entscheidung“ und „Migrationsplan“.

**Kontext:**
- `/token` gibt den Access-Token des Broadcasters an lokale Aufrufer mit erlaubter Herkunft heraus. Er darf unter anderem im Chat schreiben, Shoutouts geben und Abstimmungen verwalten.
- Die Widgets laufen per `file:///`, ihre Herkunft ist `null`. `null` senden auch abgeschottete iframes fremder Seiten (Restlücke aus ADR 0013). Unter den Endpunkten für Widgets ist `/token` der folgenreichste: Ein abgegriffener Token wirkt direkt bei Twitch, an den Grenzen und am Protokoll des Servers vorbei.
- Seit ADR 0023 und #50 holen die Widgets ihre Daten beim Server. Aus dem Code der Widgets gelesen (`main`, 27.12.2026):

| Verbraucher | Nutzt `/token` |
|---|---|
| Wetten-Widget 0.8.4 | **bei jedem Start**; startet ohne Token nicht, braucht ihn mit aktuellem Server aber nicht (BombingFritz/TwitchPredictionWidget#19) |
| SpargelPoll | nur im Ersatzweg für Server ohne `/api/twitch/poll/current` oder mit eigenem Chat-Versand |
| CoinFlip | nur im Ersatzweg für Server ohne Chat-Brücke |
| CheckTalk, Enigma, RimWorld-Mod | nein (laut [VERBRAUCHER.md](../VERBRAUCHER.md)) |

- Im Stream am 26./27.12.2026 holte nur das Wetten-Widget den Token (Server-Log).

**Entscheidung:**
- **Vorgabe aus:** `/token` gibt keinen Token mehr aus. Antwort: 403 mit `{ "error": "<Hinweis>", "code": "token_disabled" }`. Die Prüfung auf lokale Aufrufer (ADR 0013) bleibt davor. Der Server loggt die Ablehnung einmal je Verbraucher, mit dem Hinweis, das Widget zu aktualisieren.
- **Notschalter (Nutzer, 27.12.2026):** In der Webkonsole unter „Einstellungen“ lässt sich die Ausgabe für ältere Widgets wieder einschalten. Er wirkt sofort und ohne Neustart, also auch mitten im Stream. Der Schalter bleibt nach einem Neustart erhalten. Ist er an, nennt ihn die Startanzeige als unsicher, wie bei `CORS_ORIGINS=*`. Umschalten geht nur über die Webkonsole (ADR 0018), nicht über einen Endpunkt für Widgets.
- **Eingeschaltet** antwortet `/token` genau wie heute, mit denselben Feldern.
- **Keine neuen Nutzer:** Neue Widgets und neue Funktionen verwenden `/token` nicht. Fehlt ihnen etwas, bekommt der Server einen Endpunkt dafür.

**Migrationsplan:**

| Stufe | Was | Wo | Weiter, wenn |
|---|---|---|---|
| 1 | Wetten-Widget startet ohne Token | BombingFritz/TwitchPredictionWidget#19 | erledigt: 0.8.5 läuft in OBS (Nutzer, 27.12.2026) |
| 2 | Beobachten, Server unverändert | – | nächster großer Stream mit Wette und Abstimmung ohne eine Zeile `GET /token` im Server-Log |
| 3 | Dieses ADR freigeben, Spec für `/token` schreiben | Server | freigegeben (27.12.2026), Spec: [token-ausgabe.md](../specs/token-ausgabe.md) |
| 4 | Schalter einbauen, Vorgabe aus; Tests, Vergleichsdateien, Doku; erst nach Stufe 2 | Server, eigener PR | CI grün, vom Nutzer gemergt |
| 5 | Reale Prüfung: alle Widgets starten, Wette, Abstimmung und Münzwurf laufen | OBS (Nutzer) | bestätigt in #57 |
| 6 | Release mit Hinweis „Breaking Change“ und Mindestversion des Wetten-Widgets | Server | – |

- **Reihenfolge ist zwingend:** Stufe 4 vor Stufe 1 legt das Wetten-Widget still. Es meldet dann „Auth-Server nicht erreichbar“ und versucht es immer wieder.
- **Zurück:** Bis Stufe 3 ist nichts zurückzunehmen. Danach genügt der Notschalter; er wirkt sofort, das Wetten-Widget holt sich den Token beim nächsten Versuch.
- **Ältere Server mit neuen Widgets** laufen weiter: Dort gibt `/token` den Token wie bisher aus.
- **Später, eigene Entscheidung:** die Ersatzwege aus den Widgets und danach `/token` samt Schalter entfernen.

**Verworfene Alternativen:**
- **Schlüssel für `/token`:** bräuchte Konfiguration in jeder Browserquelle, und der Token läge weiter in den Widgets. Nicht ausgeben ist einfacher und sicherer.
- **Token mit weniger Rechten für Widgets:** bräuchte eine zweite Anmeldung bei Twitch für etwas, das kein Widget mehr braucht.
- **Notschalter in der `.env`:** bräuchte einen Neustart des Servers, im Stream unpraktisch.
- **`/token` sofort entfernen:** kein Rückweg, falls ein älteres Widget übersehen wurde.
- **Widgets vom Server ausliefern (#191):** schließt die Lücke durch `null` ganz, ist aber ein größerer Umbau. Bleibt möglich und wird durch diesen Schritt nicht ersetzt.

**Konsequenzen:**
- Eine fremde Seite mit Herkunft `null` käme nicht mehr an den Token.
- **Nicht gelöst:** Mit Herkunft `null` bleiben die übrigen Endpunkte für Widgets erreichbar, auch schreibende wie `/api/chat/send`, `/api/twitch/poll/start` und `/api/bdu/answer`. Dafür ist ein Schlüssel für schreibende Zugriffe vorgesehen (#57, eigenes ADR).
- Kein Schutz gegen Programme auf dem Streaming-PC selbst; sie können auch `tokens.json` lesen.
- Breaking Change für Widgets, die `/token` beim Start brauchen (Wetten-Widget bis einschließlich 0.8.4).
- Mit der Freigabe angepasst: Nachträge in ADR 0003 und 0013, `VERBRAUCHER.md`, `webkonsole.md`. Diese Doku beschreibt den heutigen Stand und folgt deshalb erst in Stufe 4: `ARCHITEKTUR.md` (bis auf den Verweis auf die Spec), `KONTEXT.md`, `DATENKATALOG.md`, README.

**Nachtrag (02.01.2027):** Stufe 4 ist umgesetzt, die Vorgabe ist aus. „Noch nicht umgesetzt“ im Status gilt damit nicht mehr.
- **Stufe 2 erledigt:** kein Abruf von `/token` in zwei großen Streams mit Wetten und Abstimmungen (29./30.12. und 30./31.12.2026, Server-Log).
- **Offen:** Stufe 5 (Prüfung in OBS durch den Nutzer) und Stufe 6 (Release mit „Breaking Change“ und Mindestversion 0.8.5 des Wetten-Widgets).