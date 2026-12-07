# Spec: Meldungen der Widgets ins Server-Log

Stand: 07.12.2026, vom Nutzer vereinbart und umgesetzt. Issue: #100. Bezug: [verbraucher-kennung.md](verbraucher-kennung.md) (Name und Version), [webkonsole.md](webkonsole.md) (Live-Log, Fehlerprotokoll, Einstellungen), [ADR 0013](../adr/0013-zugriffsschutz-token-und-herkunft.md).

## Ziel
Widgets laufen als Browserquelle in OBS, ihre Browser-Konsole ist nicht einsehbar. Fehler und wichtige Hinweise sollen deshalb im Log des Servers stehen, Fehler zusätzlich im Fehlerprotokoll. Für die Fehlersuche lässt sich je Widget ein Schalter für Debug-Meldungen einschalten (Nutzer, 07.12.2026: für alle Widgets).

## Meldung senden: `POST /api/widget/log`
- Adresse mit der Kennung aus [verbraucher-kennung.md](verbraucher-kennung.md): `/api/widget/log?client=<name>&client_version=<version>`. Ohne gültigen `client`: 400, denn die Meldung ließe sich niemandem zuordnen.
- Inhalt als JSON: `{ "level": "error" | "warn" | "info" | "debug", "message": "<Text>" }`, höchstens 4 KB.
- Nur vom eigenen PC (`localhost`, `127.0.0.1`) und von erlaubter Herkunft, wie die übrigen Widget-Endpunkte. Sonst 403.
- Antwort: `{ ok: true, shown: true|false, debug: true|false }`. `shown: false` heißt: Debug-Meldung bei ausgeschaltetem Schalter, nicht gezeigt. `debug` ist der Stand des Schalters.
- Fehler: 400 bei ungültigem `client`, `level` oder leerem Text; 429 `{ error, retryAfterS, debug }` bei mehr als 20 Meldungen je Widget und Minute.

## Was der Server daraus macht
| Stufe | Konsole und Live-Log | Fehlerprotokoll |
|---|---|---|
| `error` | `[Widget <name>] <Text>` als Fehler | ja |
| `warn` | als Warnung | nein |
| `info` | normale Zeile | nein |
| `debug` | `[Widget <name>] Debug: <Text>`, nur mit eingeschaltetem Schalter | nein |

- **Text:** eine Zeile ohne Steuerzeichen, höchstens 300 Zeichen, sonst gekürzt mit „… (gekürzt)“. Tokens und Secrets entfernt der Server wie im Live-Log, auch im Konsolenfenster.
- **Menge:** höchstens 20 Meldungen je Widget und Minute (`WIDGET_LOG_PER_MINUTE`). Debug-Meldungen bei ausgeschaltetem Schalter zählen nicht. Darüber verwirft der Server und schreibt je Minute einmal `[Widget <name>] weitere Meldungen verworfen …`.
- Erfolgreiche Aufrufe erscheinen nicht zusätzlich als `[HTTP]`-Zeile.
- Das Widget schickt keine Zuschauernamen und entdoppelt gleiche Meldungen selbst.

## Debug-Schalter
- Je Widget aus der Liste „Empfohlene Namen“ in [verbraucher-kennung.md](verbraucher-kennung.md) ein Schalter, Vorgabe aus. Gilt auch nach einem Neustart.
- **Lesen:** `GET /api/widget/settings?client=<name>` → `{ client, debug }`; ohne gültigen `client` 400. Ein Widget fragt das beim Start und danach gelegentlich ab, z. B. jede Minute; den aktuellen Stand nennt auch jede Antwort von `POST /api/widget/log`.
- **Ändern:** Reiter „Einstellungen“ der Webkonsole, Karte „Debug-Meldungen der Widgets“ (`POST /api/admin/widgets/debug` `{ client, debug }`), oder Konsole `widgets debug <name|alle> on|off`.
- Gespeichert in `widget_debug.json`, geschrieben nur bei einer Änderung (`docs/DATENKATALOG.md`).
- Übersicht: `clients.widgets[].debug` in `/api/admin/overview`; `null` bei Namen außerhalb der Liste.

## Konsole
- `widgets show`: je Widget gemeldet oder nicht, Version, Debug-Schalter.
- `widgets debug <name|alle> on|off`

## Bisheriger Weg
`GET /widget-log/…` des Wetten-Widgets bleibt bei 404. Eine Anfrage, die etwas auslöst, soll kein GET sein (AGENTS.md); das Widget stellt auf `POST /api/widget/log` um.

## Akzeptanzkriterien (`test/widget-log-test.js`)
- Fehler mit Widget-Name in Konsole, Live-Log und Fehlerprotokoll; Warnung und Info nicht im Fehlerprotokoll.
- Debug-Meldung nur mit eingeschaltetem Schalter; Schalter über Webkonsole und Konsole, lesbar für das Widget, gilt nach einem Neustart.
- Ungültige Angaben 400, fremder Host oder fremde Herkunft 403, mehr als 20 je Minute 429 mit einer Zeile „verworfen“.
- Secrets entfernt, auch im Konsolenfenster.
- Rückwärtskompatibel: Fehlt der Endpunkt (älterer Server, 404), loggt das Widget weiter nur lokal.

## Umsetzung
Modul `modules/clients`, reine Logik (Text, Menge) in `lib/widget-log.js`.
