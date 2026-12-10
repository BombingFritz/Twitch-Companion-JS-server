# AGENTS.md – Modul BdU-Chat

Ergänzt die zentrale `AGENTS.md` im Hauptordner (ADR 0027, Nachtrag, Abschnitt 8). Bei einem Widerspruch gilt die zentrale.

## Wo was steht
- Schnittstelle, Limits, Texte, Akzeptanzkriterien: `docs/specs/bdu-chat.md`. Entscheidungen: ADR 0014 (Antwort über das Enigma-Widget), ADR 0017 (Versand über DerBdu).
- Gegenstück: Enigma-Widget im Repository `BombingFritz/Uboat-Widget` (Spec `chat-modus.md` dort). Wünsche an das Widget gehen dort als Issue hin, nicht als Änderung hier.
- Tests: ohne Server `test/module/bdu-test.js`, mit Server `test/bdu-test.js`; `/status`-Feld der Funkstille: `test/k9-test.js`.

## Grenzen
- Die KI, der Prompt und der Funkverlauf liegen im Widget. Der Server reicht nur angenommene Anfragen weiter und postet die Antwort. Kein KI-Aufruf und kein API-Schlüssel im Server.
- Limits gelten für alle, ausdrücklich auch für Mods und den Broadcaster.
- Zustand nur im Arbeitsspeicher, keine Laufzeitdatei: Limits, Tageszähler und Funkstille beginnen nach einem Neustart neu. Das ist gewollt (Spec, Nicht-Ziele).
- Chat-Anfragen enthalten Text von Zuschauern. Er geht nur an das lokale Widget und ins Konsolen-Log, nicht in Dateien oder Issues.

## Stolperfallen
- **Gescheiterte Anfrage zählt nicht** (Issue #99): Fehler des Widgets und fehlende Antwort nehmen globales Limit, Nutzerlimit und Tageszähler zurück (`failRequest`). Wer an den Zählern dreht, prüft beide Wege.
- **Funkstille vs. Störung:** `status: "quota"` startet die Funkstille (Minuten- oder Tageskontingent am Fehlertext erkannt), alles andere ist eine Störung. Während der Funkstille keine Störungsmeldung.
- **Widget trennt sich bei Szenenwechseln** (OBS lädt die Quelle neu). Dann wird `!BdU` still ignoriert; das ist kein Fehler.
- **„Kein Enigma-Widget verbunden“, aber der BdU antwortet trotzdem:** Meist läuft ein zweiter Server (docs/BUGS.md, 05.11.2026). Erst prüfen, ob noch ein Serverfenster offen ist.
- **Erkennung des Befehls:** Der Modul-Host erkennt `!bdu` am ersten Wort. Das Modul prüft zusätzlich die alte Regel (genau `!bdu` oder `!bdu ` am Anfang), damit sich das Verhalten beim Umzug nicht ändert. Nicht „vereinfachen“, ohne das in der Spec zu entscheiden.
