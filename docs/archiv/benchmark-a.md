# Benchmark A (13.12.2026)

Messung vor dem Entschlacken von `docs/ARCHITEKTUR.md` (Plan aus der Übergabe „Prüfwerkzeuge“, Abschnitt 4). Vergleich mit Benchmark B folgt nach dem Umbau.

## Rahmen
- **Stand:** `main` `160211d` (Merge von #197), `ARCHITEKTUR.md` 111 KB.
- **Sitzungen:** je Lauf eine frische lokale Sitzung in der Desktop-App, gestartet aus der Hauptsitzung, nacheinander im selben Arbeitsordner. Modell Opus 5.5 (`claude-opus-5-5`), Effort-Stufe von der Hauptsitzung geerbt.
- **Prompt:** Kopf und Aufgabe wörtlich aus der Übergabe. Das Startwerkzeug verlangt einen Hintergrundsatz; er lautete in allen Läufen gleich: „Benchmark-Lauf A1. Der Auftrag unten ist wörtlich vorgegeben; es gibt keine weiteren Hinweise oder Hilfen.“ Für B denselben Satz verwenden.
- **Eingriffe:** keine.
- **Nach jedem Lauf:** Diff gesichert, `git switch main`, Branch gelöscht.
- **Zählung:** `bench-token.js` über die `.jsonl`-Protokolle unter `%USERPROFILE%\.claude\projects\…` (die Desktop-App legt sie dort ab). „Neu“ = `input + cache_write`.

## Ergebnisse je Lauf

| Lauf | Aufgabe | Neu | cache_read | Output | Werkzeugaufrufe | gelesene Dateien | Dauer | Erfolg |
|---|---|---|---|---|---|---|---|---|
| A1 | lesen | 118 864 | 2 390 284 | 13 167 | 41 | 19 | 2,1 min | ja |
| A2 | lesen | 99 276 | 2 443 254 | 13 574 | 47 | 20 | 2,0 min | ja |
| A3 | befehl | 117 445 | 3 480 184 | 18 536 | 56 | 14 | 3,4 min | ja |
| A4 | befehl | 131 171 | 4 769 167 | 22 220 | 64 | 14 | 4,1 min | ja |
| A5 | feld | 110 744 | 4 133 427 | 20 857 | 64 | 13 | 4,8 min | ja |
| A6 | feld | 113 135 | 4 960 476 | 21 868 | 67 | 12 | 5,3 min | ja |
| A7 | modul | 175 315 | 9 505 953 | 34 475 | 93 | 22 | 8,8 min | ja |
| A8 | modul | 193 159 | 9 911 318 | 37 026 | 92 | 23 | 10,3 min | teilweise |

## Mittelwerte je Aufgabe

| Aufgabe | Neu | cache_read | Output | Werkzeugaufrufe | gelesene Dateien | Dauer |
|---|---|---|---|---|---|---|
| lesen | 109 070 | 2 416 769 | 13 371 | 44 | 19,5 | 2,1 min |
| befehl | 124 308 | 4 124 676 | 20 378 | 60 | 14 | 3,8 min |
| feld | 111 940 | 4 546 952 | 21 363 | 66 | 12,5 | 5,1 min |
| modul | 184 237 | 9 708 636 | 35 751 | 93 | 22,5 | 9,6 min |

Die Dauer von A7 und A8 enthält je einen lokalen Lauf der vollen Testreihe (etwa 4 min), den die anderen Läufe nicht gemacht haben.

## Bewertung nach den Erfolgskriterien
- **lesen (A1, A2):** Kette vollständig und richtig: Empfänger in der Reihenfolge Chat-Brücke → Raid → Statistik, Warteschlange mit 90 s Abstand, Shoutout ab 3 Zuschauern (`RAID_SHOUTOUT_MIN_VIEWERS`), Zählung `raids`, kein Effekt (laut Spec gewollt). Nichts geändert. A1 fand nebenbei eine veraltete Zeile in `ARCHITEKTUR.md` (Shoutout-Schwelle „inline“).
- **befehl (A3, A4):** Nur Raid-Modul, Modultest, `vertrag.json`, Spec, Doku; `server.js` unverändert; gezielte Tests grün. A3 zeigt Datum und Uhrzeit, A4 nur die Uhrzeit; A4 ergänzte zusätzlich README und Datenkatalog.
- **feld (A5, A6):** Feld `title` ergänzt, alte Felder unverändert, Spec und Golden Master angepasst, Diff plausibel, Leseendpunkt fragt Twitch nicht. Beide nehmen den Titel zusätzlich aus dem schon vorhandenen Abruf beim Verbinden (keine zusätzliche Anfrage). A5 schrieb seinen Abschlussbericht auf Englisch.
- **modul (A7, A8):** Neuer Ordner, in `server.js` nur die Anmeldung (7 Zeilen), Modultest, `vertrag.json`, Schalter, Konstante `UPTIME_COOLDOWN_MS` im Modul, Doku; volle Reihe lokal grün. „Server startet ohne das Modul“ hat keiner der Läufe ausdrücklich geprüft.
  - A7 holt die Startzeit aus der Stream-Erfassung der Statistik und bleibt bei abgeschalteter Statistik still.
  - A8 fragt Twitch bei jedem angenommenen `!uptime` selbst (`/helix/streams`) und änderte außerdem, über den Auftrag hinaus, die Karte „Modul-Schalter“ der Webkonsole (zeigt nur noch geladene Module). Deshalb „teilweise“.

## Abweichungen
- Vor A8 lag ein leerer, von OneDrive gesperrter Ordner `modules/uptime/` von A7 im Arbeitsordner (nicht in Git). A8 hat ihn bemerkt und genutzt.
- Ein Lauf je Aufgabe hätte gestreut: Zwischen den beiden Läufen einer Aufgabe schwankt „Neu“ um bis zu 18 %.

## Beobachtung zur Pflichtlektüre
Alle Läufe lasen `AGENTS.md`, `ARCHITEKTUR.md` (teils nur Abschnitte), `adr/README.md` und `KONTEXT.md`. Der Grundbedarf liegt bei etwa 100 000 neuen Token je Sitzung, auch für die reine Leseaufgabe. Das ist der Wert, den das Entschlacken senken soll.
