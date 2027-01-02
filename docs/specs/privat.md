# Spec: `!privat`

Stand: 02.01.2027. Beschreibt das heutige Verhalten nach [ADR 0022](../adr/0022-privat-befehl.md), aus dem Code nachgetragen, als die Doku vor Release 1.4.0 abgeglichen wurde. Code: `modules/privacy/index.js`, Liste in `core/state.js`. Die Ausweitung auf alle gespeicherten Daten nach [ADR 0028](../adr/0028-aufbewahrung-nach-aktivitaet.md) folgt in #206 und ändert diese Spec.

## Befehl im Chat
- `!privat` oder `$privat` als ganze Nachricht, Groß- und Kleinschreibung egal. Beide Schreibweisen wirken gleich (Issue #242); mit weiterem Text (`$privat bitte`) geschieht nichts. Überall sonst in der Doku steht `!privat` für beide. Jeder Zuschauer, kein Mod-Recht nötig.
- Schaltet um: Wer nicht auf der Liste steht, kommt darauf, und umgekehrt.
- Abklingzeit 10 s je Zuschauer (`PRIVACY_COMMAND_COOLDOWN_MS`). Sie gilt für beide Schreibweisen gemeinsam. Ein zweiter Befehl innerhalb dieser Zeit bleibt ohne Wirkung und ohne Antwort; im Log steht „ignoriert – kurz zuvor schon umgeschaltet“.
- Nachrichten aus fremden Kanälen im geteilten Chat werden nicht beachtet.
- Antwort als Antwort auf die Nachricht. Absender nach Chat-Funktion `privacy` (Vorgabe Broadcaster, umstellbar, Spec [bot-account.md](bot-account.md)). Sie nennt die Schreibweise, die der Zuschauer benutzt hat, hier `!privat`:
  - an: „Privatmodus an: In der Stream-Statistik erscheinst du ab jetzt und rückwirkend nur noch als „Anonymer Zuschauer“. Mit !privat schaltest du ihn wieder aus.“
  - aus: „Privatmodus aus: In der Stream-Statistik erscheinst du ab jetzt wieder mit Namen. Frühere Einträge bleiben anonym. Mit !privat schaltest du ihn wieder ein.“

## Wirkung
- **Einschalten:** Die User-ID kommt mit Zeitpunkt in `privacy_optouts.json` ([DATENKATALOG.md](../DATENKATALOG.md)). Die Einträge im laufenden Stream und in allen Berichten werden sofort anonymisiert (Spec [statistik.md](statistik.md), Abschnitt Chatter und Tipper). In den Logs je Stream steht statt des Namens „Anonymer Zuschauer“, die Texte seiner `!BdU`-Fragen entfallen (ebenda, „Log je Stream“).
- **Ausschalten:** Die ID wird entfernt, neue Einträge zählen wieder mit Namen. Frühere Einträge bleiben anonym.
- **Andere Bereiche** reagieren auf das interne Ereignis `privacy.changed` (Katalog in [ARCHITEKTUR.md](../ARCHITEKTUR.md)): Die Chat-Brücke meldet `privacy` an ihre Verbraucher, den Befehl selbst gibt sie in keiner Schreibweise weiter (Spec [chat-bruecke.md](chat-bruecke.md)), die Stream-Kartei veröffentlicht beim Einschalten sofort neu (Spec [stream-kartei.md](stream-kartei.md)), `uboat map` lehnt den Zuschauer ab (Spec [uboat-personalakte.md](uboat-personalakte.md)).
- Log: „[Privat] @<login> hat den Privatmodus eingeschaltet (anonymisiert: laufender Stream ja|nein, Berichte <Anzahl>)“ bzw. „… ausgeschaltet“. Kann die Liste nicht gespeichert werden, eine Fehlerzeile; die Umschaltung gilt bis zum Neustart.

## Endpunkt für Widgets: `GET /api/privacy/optouts`
- **Rechte und Herkunft:** nur vom eigenen PC, Verbindung über Loopback und Host `localhost` oder `127.0.0.1`; Herkunft wie bei den übrigen Widget-Endpunkten ([ADR 0013](../adr/0013-zugriffsschutz-token-und-herkunft.md)), also auch `null`. Sonst 403 mit `{ "error": "Nur für lokale Aufrufe über localhost oder 127.0.0.1" }`.
- **Antwort:** `{ "userIds": ["<Twitch-User-ID>", …] }`, die IDs aller Zuschauer mit `!privat`, als Zeichenketten, in beliebiger Reihenfolge. Leere Liste, wenn niemand den Modus nutzt.
- **Zeitstempel und Datenalter:** keine Zeitangabe. Die Liste ist immer der aktuelle Stand des Servers; Twitch wird nicht gefragt.
- **Bedeutung:** Widgets lassen diese Zuschauer selbst weg (z. B. das Wetten-Widget in Laufband und Ergebnis).
- **Protokoll:** Erfolgreiche Abrufe erscheinen nur mit `http debug on` im HTTP-Protokoll.

## Tests
`test/module/privacy-test.js` (V1–V11), Szenario `privat` in `test/admin-test.js`; Chat-Brücke im Szenario `chat-bruecke` von `test/admin-test.js` (B5, B5a, B18) und in `test/chat-bridge-test.js` (F4).
