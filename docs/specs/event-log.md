# Spec: Event-Log

## Ziel
Ausgelöste Effekte nachvollziehbar speichern und lokal abfragbar machen. Home Assistant fragt `/api/homeassistant/events` nicht ab und erreicht den Server nicht (nur auf dem eigenen PC erreichbar, ADR 0013, Nachtrag; Home Assistant läuft auf einem eigenen Gerät). Der Pfad bleibt aus Kompatibilität.

## Verhalten
- `appendEvent(type, payload)` hängt `{type, ...payload, timestamp}` an das Event-Log an und behält die letzten 200 Einträge.
- Speicherung (Issue #179): Das Event-Log liegt im Arbeitsspeicher; `events.json` wird nur beim Start gelesen. Geschrieben wird gebündelt, spätestens `EVENTLOG_SAVE_INTERVAL_MS` (30 s) nach dem ersten noch nicht gespeicherten Eintrag, und beim Beenden oder Neustart über die Webkonsole (`effects.stop()`). Nach `stop()` wird jeder weitere Eintrag sofort geschrieben. Bei Absturz oder geschlossenem Konsolenfenster fehlen in der Datei höchstens die Einträge der letzten 30 s. Webkonsole, Endpoint und Konsole lesen aus dem Arbeitsspeicher. Scheitert das Schreiben, z. B. weil die Datei gesperrt ist, läuft der Server weiter: einmalige Meldung `[Event-Log] …` (auch im Fehlerprotokoll), neuer Versuch nach 30 s, die Einträge bleiben im Arbeitsspeicher (Issue #237). Beim Beenden gibt es keinen neuen Versuch.
- Aufgerufen wird `appendEvent` von `triggerEffect`. Ältere Einträge können noch `skippedManualTimeout: true` tragen (früherer Modus `manual`); die Webkonsole zeigt sie als „nicht bestätigt“.
- `/api/homeassistant/events` liefert den letzten Eintrag, die letzten 20, Zähler je Typ und die Gesamtzahl.
- `events show` gibt die letzten 10 Einträge aus.

## Nicht-Ziele
- Kein Logging von Raids, Chat oder unbestätigten Rohereignissen.
- Keine unbegrenzte Historie.

## Akzeptanzkriterien
- Nach einem ausgelösten Effekt steht ein Eintrag mit `type`, `count`, Meta-Feldern und `timestamp` sofort im Event-Log und spätestens nach 30 s bzw. beim Beenden in `events.json`.
- Mehrere Effekte innerhalb von 30 s führen zu einem Schreibvorgang.
- `events.json` enthält nie mehr als 200 Einträge.
- `counts` zählt nur `follow`, `sub`, `gift` und schließt Einträge mit `skippedManualTimeout` ein.
- Ohne Datei antwortet der Endpoint mit `lastEvent: null` und `totalLogged: 0`.
- Auch ohne `HA_WEBHOOK_URL` werden Einträge geschrieben.

## Berührte Funktionen/Dateien
`core/effects.js` (`loadEventLog`, `saveEventLog`, `appendEvent`, `stop`), `triggerEffect`, `/api/homeassistant/events`, `rl.on('line')`; `events.json`
