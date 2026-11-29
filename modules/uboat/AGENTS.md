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
- Übergang, solange die Stream-Kartei in `server.js` steht:
  - Das Modul meldet neue Spielstände und Zuordnungen über `ctx.onCrewChanged`.
  - `server.js` liest den Stand über `crewState()` und `crewMap()`.
  - Zieht die Kartei um (ADR 0027, Schritt 4, nach `privacy`), wird das neu entschieden: Ereignis oder `ctx.state`, denn Module rufen einander nicht auf.

## Stolperfallen
- **Einlesen blockiert die Ereignisschleife:** Parser und Auswertung laufen synchron, etwa 0,4 bis 1 s je Spielstand. Mindestabstand von 3 min, Prüfung nach dem Lesen und Messung sind offen in Issue #92. Ändern am Einlesen nur nach diesem Issue.
- **Halber Spielstand:** Schreibt das Spiel während des Lesens, kann ein unvollständiger Stand ankommen. Die Ruhezeit (`UBOAT_SAVE_SETTLE_MS`) verringert das nur (#92).
- **Spiel-Update:** Ein neues Format meldet „Ungetestete Spielversion“ oder „nicht lesbar“. Dann `UBOAT_KNOWN_GAME_VERSIONS` erst nach einer Diagnose mit einer Kopie des Spielstands erweitern.
- **Timer:** Dateibeobachtung und Abfragetakt laufen nur zwischen `start()` und `stop()` (ADR 0027, Abschnitt 7). `server.js` ruft `start('uboat')` an der alten Stelle nach der Startanzeige auf, damit die Logzeile „Spielstand … eingelesen“ dort bleibt.
- **Erkennung des Befehls:** Der Modul-Host erkennt `!soldbuch` am ersten Wort. Das Modul prüft zusätzlich die alte Regel (genau `!soldbuch` oder `!soldbuch ` am Anfang).
