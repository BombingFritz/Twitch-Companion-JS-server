# AGENTS.md – Modul UBOAT-Soldbuch

Ergänzt die zentrale `AGENTS.md` im Hauptordner (ADR 0027, Nachtrag, Abschnitt 8). Bei einem Widerspruch gilt die zentrale.

## Wo was steht
- Verhalten, Texte, Akzeptanzkriterien: `docs/specs/uboat-personalakte.md`. Entscheidung: ADR 0016. Website mit dem Stand der Crew: ADR 0026, `docs/specs/stream-kartei.md`.
- Logik ohne Server in `lib/`:
  - `uboat-save.js`: Parser, Diagnose mit `node lib/uboat-save.js <Kopie des Spielstands>`
  - `uboat-crew.js`: Einlesen, Beobachten, Crew, Akte
  - `uboat-history.js`: Verlauf je Kampagne
- Tests:
  - mit Server: `test/uboat-test.js an|aus|verlauf`
  - ohne Server: `uboat-akte-test.js`, `uboat-history-test.js`
  - Stream-Kartei: `kartei-test.js an|ohne`, `stream-kartei-test.js`

## Laufzeitdateien
- `uboat_crew_map.json`: Login → Name im Spiel. Wird nur bei `uboat map`/`unmap` geschrieben.
- `uboat_crew_history.json`: Verlauf je Kampagne. Wird nur geschrieben, wenn ein neuer Lebenslauf oder eine neue Feindfahrt dazukommt. Die Datei wächst mit jeder Kampagne, und der Projektordner liegt in OneDrive: Größe im Auge behalten.
- Die Spielstände selbst liest der Server nur. Er schreibt nie in den Saves-Ordner.

## Grenzen
- `!privat`-Zuschauer sind nicht verknüpfbar (`uboat map` prüft das, Nutzer 21.11.2026). Frühere Namen aus dem Verlauf gehen nicht auf die Website, nur in die Konsole (`uboat verlauf`).
- Ausgeschaltet heißt nur: `!soldbuch` wird ignoriert. Der Spielstand wird weiter gelesen, die Stream-Kartei bleibt aktuell.
- Neue Spielstände und Zuordnungen meldet das Modul über das Ereignis `uboat.crew`. Die Stream-Kartei (`modules/kartei`) merkt sich diesen Stand.

## Stolperfallen
- **Einlesen blockiert die Ereignisschleife:** Parser und Auswertung laufen synchron. Deshalb höchstens alle 3 min (`UBOAT_MIN_LOAD_INTERVAL_MS`), und jedes Einlesen schreibt seine Dauer ins Log (Issue #92). Ob es in einen eigenen Thread wandert, entscheidet die Messung im Stream.
- **Halber Spielstand:** Ändert sich die Datei beim Lesen, wird der Inhalt verworfen. Schreibt das Spiel länger als die Ruhezeit nicht weiter, kann trotzdem ein halber Stand ankommen; er gilt dann als nicht lesbar, beim Start mit Rückfall auf den nächstälteren.
- **Spiel-Update:** Ein neues Format meldet „Ungetestete Spielversion“ oder „nicht lesbar“. Dann `UBOAT_KNOWN_GAME_VERSIONS` erst nach einer Diagnose mit einer Kopie des Spielstands erweitern.
- **Timer:** Dateibeobachtung und Abfragetakt laufen nur zwischen `start()` und `stop()` (ADR 0027, Abschnitt 7). `server.js` ruft `start('uboat')` an der alten Stelle nach der Startanzeige auf, damit die Logzeile „Spielstand … eingelesen“ dort bleibt.
- **Erkennung des Befehls:** Der Modul-Host erkennt `!soldbuch` am ersten Wort. Das Modul prüft zusätzlich die alte Regel (genau `!soldbuch` oder `!soldbuch ` am Anfang).
