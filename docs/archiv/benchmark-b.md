# Benchmark B und Vergleich mit A (13./14.12.2026)

Messung nach dem Entschlacken von `docs/ARCHITEKTUR.md` (111 KB → 22 KB, PR #198). Rahmen wie bei A ([benchmark-a.md](benchmark-a.md)): frische lokale Sitzungen nacheinander, Opus 5.5, gleicher Prompt und gleicher Hintergrundsatz, keine Eingriffe.

- **Stand:** `main` `8b2fc18`.
- **Umfang:** `lesen`, `befehl`, `feld` je zwei Läufe. `modul` wurde nicht gemessen: Nach sechs Läufen war das Ergebnis klar (Entscheidung des Nutzers); der begonnene Lauf wurde abgebrochen.

## Ergebnisse je Lauf

| Lauf | Aufgabe | Neu | cache_read | Output | Werkzeugaufrufe | gelesene Dateien | Dauer | Erfolg |
|---|---|---|---|---|---|---|---|---|
| B1 | lesen | 116 246 | 2 212 751 | 14 186 | 42 | 16 | 2,2 min | ja |
| B2 | lesen | 79 890 | 2 400 302 | 13 463 | 42 | 16 | 2,1 min | ja |
| B3 | befehl | 112 500 | 4 915 304 | 22 016 | 63 | 11 | 7,3 min | ja |
| B4 | befehl | 130 176 | 4 163 745 | 22 871 | 64 | 18 | 7,8 min | ja |
| B5 | feld | 123 587 | 5 359 448 | 23 038 | 74 | 16 | 9,2 min | ja |
| B6 | feld | 117 879 | 4 549 666 | 21 330 | 68 | 16 | 8,6 min | ja |

## Vergleich der Mittelwerte

| Aufgabe | Neu A | Neu B | Änderung | Output A → B | Werkzeugaufrufe A → B | Dauer A → B |
|---|---|---|---|---|---|---|
| lesen | 109 070 | 98 068 | −10 % | 13 371 → 13 825 | 44 → 42 | 2,1 → 2,2 min |
| befehl | 124 308 | 121 338 | −2 % | 20 378 → 22 444 | 60 → 64 | 3,8 → 7,6 min |
| feld | 111 940 | 120 733 | +8 % | 21 363 → 22 184 | 66 → 71 | 5,1 → 8,9 min |
| zusammen | 115 106 | 113 380 | −1,5 % | | | |

Der Unterschied liegt innerhalb der Streuung zwischen zwei Läufen derselben Aufgabe (bis 18 % bei A, bis 31 % bei B).

## Warum kaum Ersparnis

Gemessen aus den Sitzungsprotokollen (`pflicht.js`, Zeichen der gelesenen Pflichtdateien):

1. **Fester Startkontext von rund 71 400 Token** in jeder Sitzung, bevor sie etwas liest: Anweisungen und Werkzeuge der App, `AGENTS.md` (über `CLAUDE.md`), Gedächtnis. Das sind etwa zwei Drittel von „Neu“; das Entschlacken ändert daran nichts.
2. **Die Sitzungen in A lasen `ARCHITEKTUR.md` nie ganz**, sondern nur 7 000–14 000 Zeichen um die passende Stelle, eine gar nicht. In B lasen sie die ganze neue Datei (22 900 Zeichen). Die tatsächlich gelesene Menge blieb also etwa gleich. Die Schätzung „35 000–40 000 Token Pflichtlektüre“ aus der Übergabe ging vom vollständigen Lesen aus.
3. **Die längere Dauer in B** kommt daher, dass vier der sechs B-Läufe die volle Testreihe lokal laufen ließen (je etwa 4 min), in A nur die `modul`-Läufe. Das ist eine Entscheidung der einzelnen Sitzung, keine Folge der Doku.

## Was das Entschlacken trotzdem gebracht hat
- Die Sitzungen sehen jetzt den ganzen Aufbau statt eines Ausschnitts, ohne veraltete Angaben (der frühere Abschnitt „Noch in `server.js`“ war falsch).
- B3 hat erkannt, dass Konsolenbefehle nicht mehr in `ARCHITEKTUR.md` stehen, und sie dort nicht nachgetragen. Die Datei wächst so nicht wieder mit jeder Funktion.
- Alle sechs B-Läufe haben ihre Aufgabe erfüllt, wie in A.

## Folgerungen
- Weitere Kürzungen der Doku lohnen sich für den Token-Verbrauch kaum. Der größte Anteil ist der feste Startkontext.
- Wer die Kosten senken will, setzt eher bei der Arbeitsweise an, z. B. ob eine Sitzung die volle Testreihe lokal laufen lässt (AGENTS.md: volle Reihe in der CI).
- Die vier Aufgaben bleiben als Messlatte für die Überprüfung bei jedem Release.

## Abweichungen
- Der abgebrochene `modul`-Lauf liegt als Git-Stash „benchmark B modul-1 abgebrochen“ im lokalen Repository; er ist nicht Teil der Auswertung.
- Drei Läufe (A5, B5, B6) schrieben ihren Bericht auf Englisch.
