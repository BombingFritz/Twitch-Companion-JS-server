# Abschlussreview der Modularisierung nach ADR 0027

| | |
|---|---|
| Vorher | `5e44516` |
| Nachher | `0801de2` (`main`, Merge von PR #145). Letzter Codestand `7a01811`. |
| Datum | 04.12.2026 |
| Art | Unabhängiges Review nach dem Prüfauftrag des Nutzers. Die Session hat den Umbau nicht durchgeführt. Sie hat nur gelesen und auf Wegwerf-Branches gearbeitet. |
| Umgebung | Linux-Container, Node 24 (`/opt/node24`), `TZ=Europe/Berlin`. Beide Stände liefen auf derselben Maschine. Es gab keinen Zugriff auf Twitch, Home Assistant, KI-Dienste oder Windows. |
| Beilagen in `docs/archiv/` | `abschlussreview-vergleich.js` (eigener Vertragsvergleich), `abschlussreview-fehlertoleranz.js` (eingeschleuste Fehler je Modul), `abschlussreview-empfaenger.js` (EventSub-Empfänger je Typ), `abschlussreview-abdeckung.js` (Funktionsabdeckung aus V8-Rohdaten), `abschlussreview-ipv6-shim.js` (nur für Umgebungen ohne IPv6, siehe Abschnitt 3). Die Skripte ändern nichts am Repository. Sie laufen gegen einen ausgecheckten Stand (`git worktree add <ordner> <commit>`, dort `npm ci`). |

Jeder Punkt ist einer von vier Ebenen zugeordnet:
- **Ziel:** was dokumentiert ist (ADR, Spec, AGENTS.md)
- **Code:** was im Code steht (Datei:Zeile)
- **Messung:** Befehl und Ausgabe
- **Schluss:** meine eigene Bewertung

Bewertet wird mit **erfüllt**, **teilweise erfüllt**, **nicht erfüllt** oder **nicht verifiziert**.

---

## 1. Antworten auf die Fragen des Nutzers

> „wie sieht es nun mit unseren Zielen aus, welche Schritte stehen noch aus? Haben wir bereits die angepeilten Ergebnisse nachweisbar erreicht?“

**Kurz:** Das Hauptziel ist teilweise erreicht. Es gibt einen Blocker: Eine kleine, unbeabsichtigte Verhaltensänderung (B1). Ein eingehender Raid kann in der Stream-Statistik fehlen, wenn direkt danach ein ausgehender Raid eintrifft.

Erreicht und belegt:
- Neue Funktionen lassen sich ohne Eingriff in den Kern als eigenes Modul bauen.
- Verbotene Abhängigkeiten gibt es nicht mehr.
- Veränderlicher Zustand oben in `server.js` ist weg.
- Alle Schreibvorgänge sind atomar.
- Ein Fehler in einem Modul reißt den Server nicht mehr mit.
- Die Tests sind grün und nicht langsamer.
- Der eigene Vergleich beider Stände findet außer B1 nur gewollte, dokumentierte Unterschiede (117 von 129).

Nicht erreicht:
- Verhalten nicht ganz unverändert: B1 (Reihenfolge im EventSub-Verteiler, Abschnitt 4.3).
- `server.js` hat 715 statt unter 200 Zeilen und enthält noch Fachlogik.
- Prüfungen ohne Serverstart: nur von 41 % auf 46 % gestiegen.
- Kein Modul hat einen eigenen Test ohne Server.
- Die Probe-Funktion macht die zentralen Vergleichstests rot. Wer ein Modul ergänzt, muss also weiter zentrale Testdateien anfassen.
- Kein Modul lässt sich weglassen, ohne `server.js` zu ändern.
- Der Commit-Anteil an `server.js` ist nicht messbar, weil es nach dem Umbau noch keine Commits gibt.

### 1.1 Ziele, Ergebnis, Nachweis, Status

| # | Ziel (Quelle) | Gemessenes Ergebnis | Nachweis | Status |
|---|---|---|---|---|
| Z1 | Verhalten unverändert, außer vereinbarten Änderungen (ADR 0027, Grundsatz „nur verschieben“) | 129 Unterschiede in 5 von 10 verglichenen Szenarien. 117 gehören zu sechs dokumentierten Änderungen. 12 gehören zu einer unbeabsichtigten Änderung der Reihenfolge im EventSub-Verteiler (B1): Ein eingehender Raid fehlt in `counters.raids`, wenn im selben Takt ein ausgehender Raid folgt. | Abschnitt 4, `abschlussreview-vergleich.js` | **teilweise erfüllt** (B1) |
| Z2 | Neue Funktion berührt nur ihr Modul (Prüfauftrag 6.1, wichtigster Test) | Probe-Modul „hello“: Code nur in `modules/hello/`, 2 Zeilen `server.js` (require und `add`), 1 Zeile `test/run-all.js`. Rot werden aber `vertrag-test` (5 Einträge nötig) und `golden-test` (1 Muster nötig). | Abschnitt 7.1 | **teilweise erfüllt** |
| Z3 | `server.js` nur Zusammensetzung, unter 200 Zeilen (ADR 0027) | 715 Zeilen. Darin: Kategorie, Chat-Abo, `/api/deck`, Mod-Prüfung, Datumsformat, Startanzeige. | `wc -l server.js`; `server.js:447–457`, `:596–640`, `:663–715` | **nicht erfüllt** |
| Z4 | Kein veränderlicher Zustand oben in `server.js` | 0 (vorher 34) | `grep -cE '^let ' server.js` | **erfüllt** |
| Z5 | Keine verbotenen Abhängigkeiten und Zyklen (ADR 0027 §8) | 0 Verstöße. dependency-cruiser: 55 Module, 83 Kanten. Architekturtest grün. | Abschnitt 5.3 | **erfüllt** |
| Z6 | `ctx` je Modul klein, etwa 8 (Prüfauftrag) | 8 von 13 Modulen ≤ 8. Darüber: admin 13, predictions 11, chat-bridge 10, kartei 10, stats 9. | Abschnitt 5.4 | **teilweise erfüllt** |
| Z7 | Deutlich mehr Prüfungen ohne Serverstart | 40,7 % → 46,0 % (422/1037 → 548/1192). Kein Modultest ohne Server. | `ohne-server.sh`, Abschnitt 6 Nr. 6 | **nicht erfüllt** |
| Z8 | Anteil der Commits an `server.js` nahe 0 | Nicht messbar: 0 Commits nach dem Umbau (gefordert mindestens 30). Feature-Stichprobe: Kartei Stufe 2 brauchte `server.js`, UBOAT-Texte nicht. | Abschnitt 6 Nr. 7 | **nicht verifiziert** |
| Z9 | Alle Laufzeitdateien atomar schreiben | 0 direkte `writeFileSync` außerhalb `core/store.js` (vorher 17) | Abschnitt 6 Nr. 9 | **erfüllt** |
| Z10 | Fehler eines Moduls isoliert (ADR 0027 §6, Z4) | 13/13 Module, je sync und async: Server lebt, anderes Modul arbeitet, Log nennt das Modul. Ausnahme: Timer-Rückrufe und `fs.watch` sind nicht abgesichert. | Abschnitt 5.6 | **erfüllt** (mit Ausnahme) |
| Z11 | Testreihe nicht langsamer, nicht weniger Prüfungen | 236 s → 222 s; 1037 → 1192 Prüfungen, 0 FAIL | Abschnitt 4.4 | **erfüllt** |
| Z12 | Ressourcen gleich (27 MB, 0 % CPU) | Mit Attrappen, je ein Lauf. RSS 67,8 → 70,0 MB, Heap 11,5 → 11,2 MB, CPU im Leerlauf 0,5 % → 0,5 %, Event-Loop p99 10,5 → 10,3 ms. Die Zahlen enthalten das Prüfgerüst und sind nicht mit den 27 MB im echten Betrieb vergleichbar. | Abschnitt 6 Nr. 12 | **erfüllt** (im Rahmen einer Einzelmessung) |
| Z13 | Modul optional, Grundfunktion läuft ohne Module (AGENTS.md, Produktausrichtung) | Ohne die Anmeldung eines Moduls startet der Server bei keinem der 13 Module: Er wirft „Modul X ist nicht angemeldet“. Abschaltbar zur Laufzeit sind nur 4 Module. | Abschnitt 5.5 | **nicht erfüllt** |
| Z14 | `start()`/`stop()` für Timer und Verbindungen (ADR 0027 §7) | Nur `stats` und `uboat`. SSE-Pings in topics, bdu, chat-bridge und admin sowie der Takt in `core/stats.js:54` laufen außerhalb. | Abschnitt 5.5 | **teilweise erfüllt** |
| Z15 | Doku passt zum Code (AGENTS.md, ADR 0027 §8) | Mehrere veraltete Stellen: ARCHITEKTUR, OFFEN, `modules/uboat/AGENTS.md`, `core/config.js` | Befunde W4–W6 | **teilweise erfüllt** |
| Z16 | Abdeckung nicht schlechter | Funktionsabdeckung 93,5 % (749/801) → 95,1 % (1055/1109) | Abschnitt 4.4 | **erfüllt** |

### 1.2 Was bis Release 1.3.0 aussteht

Reihenfolge nach Abhängigkeit. Ein Blocker liegt vor: B1 (unbeabsichtigte Änderung der Reihenfolge im EventSub-Verteiler). Der Nutzer entscheidet, ob er vor dem Release behoben wird. Der Aufwand ist klein. Alternativ nimmt der Nutzer B1 ausdrücklich als bekannte Abweichung an.

**Claude, jeweils als PR mit grüner CI:**
0. **B1 beheben**, wenn der Nutzer das entscheidet: `core/eventsub.js:71` und ein Regressionstest, siehe Befund B1. Sonst B1 in CHANGELOG und `docs/BUGS.md` als bekannte Abweichung eintragen.
1. **Sicherheitslücke in ws:** `npm audit fix` für `ws` 8.22.1, laut Audit „high“ (GHSA-37g9-w4hg-h9qr, DoS über Pong-Antworten). `ws` wird nur als Client zu Twitch genutzt (`core/eventsub.js:82`), das Risiko ist also gering. `docs/OFFEN.md` und Issue #57 verlangen den Audit aber vor jedem Release (Befund W1).
2. **Doku nachziehen:** veraltete Stellen aus W4–W6.
   - `docs/ARCHITEKTUR.md`: Liste „Erlaubt sind Stand 29.11.2026“ und Golden „nur `unhandled_errors`“
   - `docs/OFFEN.md` §3: „rund 4100 Zeilen“
   - `modules/uboat/AGENTS.md:25–26`
   - `core/config.js:2`
   Keine Codeänderung.
3. **CHANGELOG 1.3.0** gegen die bewussten Änderungen aus Abschnitt 3.2 abgleichen. Danach den Übergabekommentar in #104 schreiben, sobald gemergt ist.

**Nutzer:**
0. Über B1 entscheiden: vor 1.3.0 beheben (empfohlen, der Aufwand ist klein) oder als bekannte Abweichung annehmen.
1. PRs aus Punkt 0–3 mergen. Die CI muss grün sein; wegen der Actions-Störung am 04.12. den Lauf ansehen.
2. **Teststream** nach #104, Prüfpunkt C, mit den bisher nicht real geprüften Punkten:
   - Webkonsole: Reiter, Live-Log, Modul-Schalter, Absender
   - „Server neu starten“
   - `http debug off`, `bot sender`, `uboat show`
   - Statistik: Streamstart, Bericht nach ausgehendem Raid, Berichte in der Webkonsole
   - UBOAT „Spieltexte wieder gefunden“
   - `!privat` mit RimWorld-Mod
3. Unter Windows `npm test`, damit `authserver-test` mit seinen 26 Prüfungen läuft. Danach `AuthServer.cmd` starten, neu starten und beenden (Abschnitt 10).
4. Release und Tag freigeben.

### 1.3 Was danach offen bleibt (priorisiert)

1. **Benanntes Einhängen abbauen.**
   - Heute: `mountRoutes`, `mountEventSub`, `handleChat`, `helpLines` mit Modulnamen, 42 Aufrufe in `server.js`.
   - Folge: Module sind nicht optional (Z13), und jede neue Funktion braucht zentrale Testeinträge (Z2).
   - Empfehlung: Abschnitt 9, V1.
2. **Fachlogik aus `server.js` in Module:**
   - Kategorie und Chat-Abo nach `core/` oder in ein Modul `channel`
   - `/api/deck` nach `modules/deck`
   - Startanzeige: jedes Modul liefert seine Zeile selbst
   Ziel: unter 200 Zeilen (Z3).
3. **Modultests ohne Server.** Alle 13 Fabriken lassen sich schon heute mit einem Stub-`ctx` erzeugen (Abschnitt 5.5). Ein Test je Modul ist die billigste Verbesserung für Z7.
4. **`start()`/`stop()`** für SSE-Pings und den Statistik-Takt (Z14). Danach ein Test „Prozess endet nach `stop()` von selbst“ (ADR 0027 §7, P3).
5. **`ctx` von admin (13) und predictions (11) verkleinern** (Z6).
6. **Webkonsole:** `public/admin/admin.js` hat 1581 Zeilen und verdrahtet die Karten je Modul fest. Eine neue Moduleinstellung braucht dort weiter eine zentrale Änderung.
7. **Offene Issues ohne Bezug zum Umbau**, u. a. #93, #76, #92, #98 (reale Abnahme), #99, #100, #142, #137 (Stand der offenen Issues am 04.12.2026). Ihre Reihenfolge regelt `docs/FAHRPLAN.md`, sie ist nicht Teil dieses Reviews.
8. **`docs/OFFEN.md` §3:** feste Wartezeiten in Tests. Gezählt: `admin-test` 19, `bot-test` 16, `keepalive-test` 12 Stellen mit `setTimeout`/`sleep(`. Das sind Zählungen, ob sie nötig sind, wurde nicht geprüft.

---

## 2. Gesamtbewertung und Empfehlung zu 1.3.0

**Empfehlung:** **1.3.0 freigeben, sobald B1 behoben oder vom Nutzer ausdrücklich angenommen ist, W1 (`npm audit fix`) erledigt ist und der Teststream (#104, Prüfpunkt C) bestanden ist.** Sonst ist der Vergleich sauber: Alle anderen Unterschiede sind gewollt und dokumentiert, die Testreihe ist grün, und Fehlerisolierung und atomares Schreiben sind echte Verbesserungen für den Betrieb.

| Ebene | Was | Ergebnis |
|---|---|---|
| **Statisch geprüft** | Architekturregeln (dependency-cruiser mit eigenen Regeln, Architekturtest), `npm run check`, `npm audit`, Zählungen (Zeilen, `let`, Schreibzugriffe, ctx, Haken), Doku gegen Code | Regeln eingehalten. Ziele zu Größe, ctx, Optionalität und Doku teilweise verfehlt. ws-Schwachstelle offen. |
| **Automatisiert getestet** | `npm test` auf beiden Ständen; eigener Vergleich mit 11 Szenarien; Fehlertoleranz je Modul; Fehler-Übung F1–F5; Probe-Modul; Parallel-Merge | 1192 Prüfungen grün. Vergleich: 117 von 129 Unterschieden erklärt und gewollt, 12 = B1 (unbeabsichtigt). Fehlertoleranz 26/26. Fehler-Übung: 5/5 von Tests erkannt. Probe: Kern unverändert, zentrale Tests rot. |
| **Im echten Stream bestätigt** | Nur durch den Nutzer, siehe Hintergrund des Auftrags: Prüfpunkt C, RimWorld-Stream, Konsole `help`/`http debug on`/`bot show`, „Server beenden“, Kartei ohne UBOAT-Texte. | In diesem Review **nicht verifiziert**. Die offenen Punkte stehen in 1.2 und Abschnitt 10. |

**Schluss:**

Der Umbau hat Betriebssicherheit und Fehlersuche nachweisbar verbessert:
- Fehler bleiben im Modul.
- Schreibvorgänge sind atomar.
- Log-Präfixe nennen das Modul.
- Die Fehler-Übung findet jede Ursache in einer Datei.

Weiterentwicklung und Erweiterbarkeit im Code sind verbessert. Die Probe kam ohne Kernänderung aus, und der Kontextbedarf einer UBOAT-Änderung sank von 228,5 KB auf 38,9 KB.

Testbarkeit ist kaum verbessert: 46 % der Prüfungen laufen ohne Server, und es gibt keinen Modultest. Paralleles Arbeiten scheitert weiter an zentralen Testdateien (`test/run-all.js`, Vertrags- und Golden-Daten).

Nach der Entscheidungsregel des Auftrags gilt: **nur teilweise erreicht**. Die Probe-Funktion berührt zentrale Testdateien, und mehrere Zielzahlen sind verfehlt. Die Architekturziele allein hindern das Release 1.3.0 nicht. Das Release liefert keine neue Architektur aus, sondern einen Server mit gleichem Verhalten (abgesehen von B1) und besserer Fehlerisolierung. Was das Release hindert, ist B1, bis der Nutzer darüber entschieden hat.

---

## 3. Geprüfte Commits und Methoden

### 3.1 Umfang

- `git log --no-merges --oneline 5e44516..0801de2 | wc -l` → **53** Commits, davon 29 mit Änderungen an `server.js`.
- Merge-Commits wurden nicht einzeln geprüft. Geprüft wurde der Endstand `0801de2` gegen `5e44516`.
- `origin/main` stand beim Abschluss unverändert auf `0801de2` (`git fetch origin main`, `git log -1 origin/main`).

### 3.2 Bewusste Funktionsänderungen und Fehlerkorrekturen seit `5e44516`

Quelle: CHANGELOG und Commits. Die Spalte „Im Vergleich“ zeigt, ob mein Vergleich die Änderung als Abweichung sieht.

| Änderung | Quelle | Im Vergleich |
|---|---|---|
| Unbehandelte asynchrone Fehler werden gefangen (`core/guard.js`), Feld `unhandled_errors` in der Übersicht | PR #113, Spec Webkonsole | ja: Prozess endet nicht mehr bei abgelehntem Promise (vorher Exit 1), `error_log.json` wird geschrieben, Feld in der Übersicht |
| Laufzeitdateien atomar (`core/store.js`) | ADR 0027 | nicht sichtbar (gleiches Format) |
| EventSub-Empfänger isoliert, Routenfehler → 500 JSON mit Modulname | ADR 0027 Z4 | ja: Fehlertoleranzlauf (5.6). Im Vergleich ohne Unterschied, weil kein Empfänger wirft. |
| `!raidstats` aus fremdem Kanal (Shared Chat) wird ignoriert | Commit im Umbau, CHANGELOG | ja: Logzeilen „`!raidstats-Befehl erkannt von: fremd`“ und „`im Cooldown`“ fallen weg |
| `uboat unmap` stößt eine Kartei-Veröffentlichung an | CHANGELOG | nicht im Szenario |
| Fehler in einem Übersichtsteil lässt nur diesen Teil weg | ADR 0027 | nicht im Szenario |
| `stop()` beim Beenden und Neustart; Token-Prüftimer über `auth.start` | ADR 0027 §7 | nein: `beenden` und `neustart` identisch (Exit 0, gleiche Logs) |
| Stream-Kartei Stufe 2, RimWorld (`POST /api/kartei/rimworld`, `kartei.rimworld`) | Issue #98, PR 138/139, Spec `stream-kartei.md` | ja: neue Route, Zugriffsschutz-Logzeilen, `kartei.rimworld` in der Übersicht |
| UBOAT-Spieltexte bei fehlender `Locales.dat` | PR #141 | nicht im Szenario |
| BdU-Routenreihenfolge (`POST /api/bdu/answer` vor `GET /api/privacy/optouts`) | PR #124 | nein: Der eigene Vergleich prüft die Reihenfolge der Routen nur als Liste, und die Liste ist bis auf die neue Kartei-Route gleich. Siehe 4.5. |

### 3.3 Methoden

| Methode | Art | Ergebnis in |
|---|---|---|
| `npm ci`, `npm run check`, `npm test` auf beiden Ständen, Laufzeit mit `date +%s` | ausgeführt | 4.4 |
| Eigener Vertragsvergleich mit 11 Szenarien auf beiden Ständen (`abschlussreview-vergleich.js`) | ausgeführt | 4.1–4.3 |
| Neuaufnahme der Vergleichsdateien von `vertrag-test` und `golden-test` auf `5e44516` und Abgleich mit den eingecheckten Dateien | ausgeführt | 4.5 |
| Prüfung jedes `ERLAUBT`-Eintrags gegen Spec und PR | gelesen und ausgeführt | 4.5 |
| dependency-cruiser 17 mit eigenen Regeln (nicht aus dem Repo) | ausgeführt | 5.3 |
| Fehlertoleranz: je Modul sync/async Fehler eingeschleust (`abschlussreview-fehlertoleranz.js`) | ausgeführt (nur nachher) | 5.6 |
| Start ohne je ein Modul; Modulfabriken mit Stub-`ctx` | ausgeführt | 5.5 |
| Probe-Modul „hello“, Parallel-Merge, Fehler-Übung F1–F5, Analyse #93/#76/#92 | ausgeführt auf Wegwerf-Branches (nicht gepusht) | 7 |
| `npm audit` | ausgeführt | Befund W1 |
| ADR 0027 mit Nachträgen, AGENTS.md, ARCHITEKTUR.md, OFFEN.md, BUGS.md, DATENKATALOG.md, Specs, Workflows, Issues 56/59/104 | gelesen | 5, 8 |
| `public/admin/admin.js`, `public/*` (Webkonsole, Oberfläche) | nur gelesen, nicht im Browser bedient | 7, 8 |
| Wiedergabe anonymisierter Mitschnitte | **nicht geprüft**: keine Mitschnitte im Repository | 4.3 |
| Windows, `AuthServer.cmd`, `authserver-test` (26 Prüfungen) | **nicht geprüft**: kein Windows | 10 |
| Echtes Twitch, Home Assistant, KI-Dienst, OBS, Stream Deck | **nicht geprüft** (nach Auftrag verboten) | 10 |
| Abdeckung (Coverage) | ausgeführt: `NODE_V8_COVERAGE=<ordner> npm test` auf beiden Ständen, ausgewertet mit `abschlussreview-abdeckung.js` (Funktionsabdeckung über alle Kindprozesse) | 4.4 |

**Umgebungshinweis:** Im Container gibt es kein IPv6.
- Ohne Hilfe scheitern `vertrag-test` und `golden-test` mit `[Start] Kein Zugang über ::1 (EAFNOSUPPORT)` auf **beiden** Ständen gleich. Ursache ist die Umgebung, keine Regression.
- Ausgabe nachher ohne Hilfe: `golden-test.js: FAIL G2 … logs: neu [Start] Kein Zugang über ::1 (EAFNOSUPPORT)`.
- Alle Läufe unten verwenden deshalb `NODE_OPTIONS="--require abschlussreview-ipv6-shim.js"`. Die Hilfe biegt nur `listen('::1')` auf `127.0.0.1` mit freiem Port um.
- An Tests und Produktivcode wurde nichts geändert.

---

## 4. Vertragsvergleich und Regressionstests

### 4.1 Eigener Vergleich: Aufbau

`docs/archiv/abschlussreview-vergleich.js` ist unabhängig von `vertrag-test.js` und `golden-test.js` geschrieben, nutzt aber dieselbe Attrappen-Technik (`Module._load` für `ws`, `axios`, `readline`).

Jedes Szenario läuft in einem eigenen Kindprozess, einem eigenen temporären Ordner und auf einem freien Port, ohne Netzwerk. Verglichen wird als Multimenge. Die Reihenfolge zählt nur bei Listen namens `reihenfolge`. Normalisiert werden Zeitstempel, Dauern, Port und eigene Version; `Math.random` ist fest 0.

Zusätzlich zu den vorhandenen Tests prüft der Vergleich:
- Zugriffsschutz je Route: fremde Herkunft, Admin ohne Herkunft, Bereinigung von Geheimnissen in Antworten
- alle Konsolenbefehle aus `help`
- Chat-Befehle als Mod, als Zuschauer und aus fremdem Kanal; Abklingzeiten
- EventSub: Welcome, Keepalive-Zeitüberschreitung, `session_reconnect`, doppelte und verspätete Nachrichten, Abo-Liste mit Typ, Version und Bedingung
- Twitch 401 und 429; zusätzliche Twitch-Anfragen durch Widget-Abfragen
- Schreibvorgänge je Datei und Schlüssel der JSON-Dateien
- Effekt-Payload je Typ an die HA-Attrappe
- Start ohne Tokens, ohne HA, mit beschädigten Laufzeitdateien, bei belegtem Port; Beenden, Neustart, Module aus
- RSS, CPU und Event-Loop-Verzögerung nach dem Start

Aufruf:
```bash
node docs/archiv/abschlussreview-vergleich.js <vorher>/server.js <nachher>/server.js <ausgabeordner>
```

### 4.2 Ergebnis je Szenario

Befehl, mit IPv6-Hilfe wie in 3.3:
```bash
node abschlussreview-vergleich.js vorher/server.js nachher/server.js vergleich
```
Ausgabe: `Szenarien: voll, ohne-tokens, ohne-ha, defekte-dateien, module-aus, port-belegt, beenden, neustart, wiederverbindung, twitch-fehler, ressourcen` und `Unterschiede: 129`.

| Szenario | Was | Unterschiede | Status |
|---|---|---|---|
| `voll` | alle Routen in 5 Zugriffsarten (lokal, ohne Herkunft, fremde Herkunft, `null`-Herkunft, fremder Host), `help` und alle Konsolenbefehle, Chat als Mod, Zuschauer und fremder Kanal, Abklingzeit, Effekte je Typ samt HA-Payload, `auto`/`off`, Wette, Abstimmung, Raid doppelt, ausgehender Raid, Shoutout, Widget-Abfragen, Übersicht, Laufzeitdateien, Logs | 30: 27 gewollt, 3 aus B1 (siehe 4.3) | **teilweise erfüllt** (B1) |
| `ohne-ha` | wie `voll`, ohne `HA_WEBHOOK_URL` | 30, gleiches Muster | **teilweise erfüllt** (B1) |
| `defekte-dateien` | wie `voll`, mit kaputten JSON-Laufzeitdateien | 30, gleiches Muster | **teilweise erfüllt** (B1) |
| `module-aus` | wie `voll`, mit den vier schaltbaren Modulen aus (`modules.json`: bdu, uboat, topics, kartei) | 30, gleiches Muster | **teilweise erfüllt** (B1) |
| `ohne-tokens` | Start ohne `tokens.json` | 0 | **erfüllt** |
| `port-belegt` | Port belegt: Meldung und Exit-Code 1 | 0 | **erfüllt** |
| `beenden` | „Server beenden“ über die Webkonsole: Antwort, Logzeilen, Exit-Code 0 | 0 | **erfüllt** |
| `neustart` | „Server neu starten“ über die Webkonsole: Antwort, Logzeilen, Exit-Code | 0 | **erfüllt** |
| `wiederverbindung` | Reconnect, Abbruch, Keepalive, kaputte Nachricht | 9, alle aus dem Absturz des alten Stands an der kaputten Nachricht (#113). Ohne diesen Schritt wiederholt: 0. | **erfüllt** |
| `twitch-fehler` | 401 mit Token-Erneuerung, 429 | 0 | **erfüllt** |
| `ressourcen` | Messwerte, nicht verglichen | – | siehe Abschnitt 6 Nr. 12 |

In den Szenarien mit vollem Ablauf gleich auf beiden Ständen, ohne Unterschied:
- Abo-Liste: 22 Abos mit Typ, Version und Bedingung
- Hilfe und Konsolenbefehle
- Effekt-Payload `{type, count, meta, timestamp}` je Typ und Bündelung
- Zugriffsschutz aller alten Routen
- Geheimnisse: `GEHEIM-ATTRAPPE` aus der Attrappen-`.env` steht in keinem Ergebnis (`grep -c GEHEIM vergleich-*.json` → 0). Antworten speichert das Skript aber nur als Form, ohne Werte. Für Antwortinhalte ist das also **nicht verifiziert**; das prüft `admin-test`.
- Schlüssel aller Laufzeitdateien außer `counters.raids` (B1)
- Twitch-Anfragen

### 4.3 Einordnung der Unterschiede

Jeder der 30 Unterschiede je Szenario mit vollem Ablauf gehört zu genau einer Ursache:

| Ursache | Zeilen je Szenario | Einordnung | Beleg |
|---|---|---|---|
| Neue Route `POST /api/kartei/rimworld`: Routenliste, Antworten, 2 Zugriffsschutz-Logzeilen, `kartei.rimworld` in der Übersicht | 5 | **gewollt** | Issue #98, Spec `stream-kartei.md:311`, `ERLAUBT` |
| Übersicht als Ganzes: Form `fehlt`/`neu` je Zugriffsart. Gegengeprüft: Es unterscheiden sich nur `kartei.rimworld` und `unhandled_errors.*`, der Status bleibt 200. | 4 | **gewollt** | wie oben und PR #113 |
| `unhandled_errors` und abgelehntes Promise: vorher Exit 1, nachher Logzeile `[Fehler] Unbehandelter asynchroner Fehler, der Server läuft weiter`, `/status` 200 | 6 | **gewollt** | PR #113, `core/guard.js` |
| Schreibvorgänge: je Zieldatei eine `.tmp`-Datei zusätzlich, dazu `error_log.json` | 8 | **gewollt** | CHANGELOG „Atomar schreiben“, PR #113 |
| `!raidstats` aus fremdem Kanal (Shared Chat) ignoriert | 4 | **gewollt** | CHANGELOG, Zeile 38: „`!raidstats` aus einem fremden Kanal im geteilten Chat … wird jetzt ignoriert“ |
| `counters.raids` fehlt in `stream_stats.json` und im Streambericht (`.state` und `.summary`) | 3 | **unbeabsichtigt → B1** | siehe unten |

**B1 im Einzelnen.**

_Nachtrag: behoben in PR #147. Die verschobene Verschränkung stand bereits in `docs/ARCHITEKTUR.md`, Abschnitt 6, aber ohne diese Folge; siehe Befund B1._

Ablauf im Szenario: Der Vergleich sendet im selben Takt drei Raids, ohne Pause dazwischen:
1. einen eingehenden Raid
2. dessen doppelte Zustellung
3. einen ausgehenden Raid

Das Verhalten:
- **Vorher:** `server.js:2383–2392` zählt den eingehenden Raid synchron (`stats.count('raids')`), bevor die nächste Nachricht drankommt. Danach schließt der ausgehende Raid die Stream-Erfassung.
- **Nachher:** `core/eventsub.js:71` verteilt mit `for (const h of …) await runIsolated(…)`. Nach jedem Empfänger, auch einem synchronen, kommt die nächste Nachricht dran.
  - Für `channel.raid` sind drei Empfänger angemeldet: `chat-bridge → stats → raid`.
  - Der Empfänger von `raid` zählt den Raid (`modules/raid/index.js:360`). Er läuft erst, nachdem der ausgehende Raid die Erfassung schon geschlossen hat (`lib/stream-session.js:197`).
  - Dann zählt nichts mehr (`lib/stream-session.js:64`, gezählt wird nur bei `live`/`offline`).

Log nachher, Ausschnitt:
```
Ausgehender Raid zu @ziel
[Statistik] Stream-Erfassung abgeschlossen (raid)
Raid-Event von @raider in Warteschlange eingereiht (Queue-Länge jetzt: 1)
```

Gegenprobe, nur nachher:
- Mit einer Pause von 300 ms vor dem ausgehenden Raid (Variante des Skripts: `sed '423s|$| await settle(300, 3000);|'`, dann `lauf <nachher>/server.js voll`) zählt nachher `{"raids":"number"}` wie vorher.
- Mit einer Pause nach `stream.online` (`sed '420s|$| await settle(300, 3000);|'`) bleibt der Fehler. Er hängt also an der Reihenfolge von Raid und ausgehendem Raid, nicht am Streamstart.

Kann das im Betrieb auftreten?
- Ja, wenn zwei Nachrichten im selben Lese-Vorgang ankommen.
- `ws` liefert dann alle Nachrichten synchron hintereinander: `node_modules/ws/lib/websocket.js:682` `allowSynchronousEvents: true` für Clients.
- Bei echten Raids liegen eingehender und ausgehender Raid meist Sekunden auseinander. Die Folge im gemessenen Fall ist klein: ein Raid fehlt in der Statistik. Wie oft das vorkommt, wurde nicht gemessen.

Wo es noch auftreten kann:
- Ermittelt mit `abschlussreview-empfaenger.js`, Attrappen, nachher. Betroffen sind nur Typen mit mehreren Empfängern:
  ```
  channel.raid: chat-bridge → stats → raid
  channel.chat.message: chat-bridge → stats → chat(async) → whitelist
  stream.online: stats(async) → whitelist → bdu → subgoal
  channel.poll.end: predictions → stats
  channel.prediction.end: predictions → stats
  ```
- Effekte (`channel.follow`, `channel.chat.notification`, `channel.subscribe` …) haben je einen Empfänger und sind nicht betroffen.
- Ob es bei `channel.chat.message` und `stream.online` eine fachlich sichtbare Folge gibt (Whitelist-Shoutout, Statistik der Chatter), wurde **nicht untersucht**.

Weder `vertrag-test` noch `golden-test` decken das ab: Der Golden Master sendet die Raids mit Abstand.

**Szenario `wiederverbindung`, Wiederholung:** Mit dieser Variante des Skripts verglichen: `sed "s|      sock().emit('message', '{kaputt');|      /* ausgelassen */|"`, dann `lauf <stand>/server.js wiederverbindung` auf beiden Ständen. Ergebnis: `startlog`, `wsVerbindungen`, `reconnect`, `abbruch`, `keepalive` gleich.

**Wiedergabe von Ereignissen aus Mitschnitten:** **nicht verifiziert**. Im Repository liegen keine anonymisierten Mitschnitte. Der Vergleich nutzt künstliche Ereignisse nach den Twitch-Formaten der vorhandenen Tests.

### 4.4 Testreihe

Befehl:
```bash
NODE_OPTIONS="--require <shim>" npm test
```
Beide Stände liefen auf derselben Maschine, nacheinander.

| | Vorher `5e44516` | Nachher `0801de2` |
|---|---|---|
| Prüfungen | 1037 OK, 0 FAIL | 1192 OK, 0 FAIL |
| Laufzeit | 236 s | 222 s (zweiter Lauf ohne Shim: 221 s, 2 FAIL nur durch IPv6, s. o.) |
| `npm run check` | – | 89 Dateien, 0 Fehler (mit den Beilagen dieses Berichts 94). Erfasst alle projekteigenen JS-Dateien (`scripts/check.js`). |

- **1037 statt 1063:** Der Auftrag nennt 1063 Prüfungen. Die Differenz von 26 entspricht vermutlich `authserver-test`, das nur unter Windows prüft. Gemessen wurde das nicht. **[UNGEKLÄRT]**
- **CI:** Workflow „Tests“ auf `main` `0801de2`: `success`, gestartet 04.12.2026 01:15 UTC. Gelesen mit `gh api repos/…/actions/runs?branch=main`. Der Auftrag vermutete keinen Lauf wegen der Actions-Störung.
- **Abhängigkeitsprüfung in der CI:** ja, als `test/architektur-test.js` innerhalb von `npm test`. Workflow: `npm ci`, `npm run check`, `npm test` mit Node 24.
- **Abdeckung:** Funktionsabdeckung der projekteigenen Dateien, die die Tests laden, ohne `test/` und `scripts/`. Vorher: 749/801 = 93,5 % in 18 Dateien (`server.js` 325/353 = 92,1 %). Nachher: 1055/1109 = 95,1 % in 47 Dateien. Die Tests waren in beiden Läufen grün (1037 bzw. 1192 OK).
  - Niedrigste Werte nachher: `modules/raid/index.js` 27/33 = 81,8 %, `lib/twitch-api.js` 26/31 = 83,9 % (unverändert), `lib/topics.js` 86,2 %, `modules/topics/index.js` 87,1 %, `modules/uboat/index.js` 87,2 %, `core/effects.js` und `modules/subgoal/index.js` je 87,5 %.
  - Die Werte sind nur grob vergleichbar: Durch das Aufteilen gibt es mehr und kleinere Funktionen (801 → 1109).
  - Zeilen- und Zweigabdeckung: nicht gemessen.
- **Verhaltenstest je Eintrag in `docs/BUGS.md`:** Die Datei hat 12 Einträge.
  - Für fünf habe ich den Fehler nachgebaut, und jedes Mal wurde ein Test rot (Abschnitt 7.3): Raid-Shoutout, Grammatik, Reconnect, zweiter Server bzw. belegter Port, Entdopplung der Sub-Effekte.
  - Fünf sind mittelbar abgedeckt, nur gelesen: Shoutout über Helix (Golden), Abo-Typnamen (Vertrag), Konsolenbefehle (`admin-test`), Log-Spam (`logIfChanged` in `kern-dienste-test`), Effektmodus `manual` → `off` (`admin-test`).
  - Zwei sind im Server nicht testbar: `node_modules` fehlt, OBS-Sperre für lokale Dateien.
- **Bindung an Implementierungsdetails:** `vertrag-test` hält die Reihenfolge von Routen, Hilfe, Abos und Startlog fest. Diese Reihenfolge hat für Nutzer keine Bedeutung, ist aber der Grund für das benannte Einhängen (Abschnitt 9, V1).
- **Feste Wartezeiten:** siehe 1.3, Punkt 8. Flakiness wurde nicht gemessen: je Stand gab es nur einen vollständigen Lauf, beide ohne zufällige Fehler.

### 4.5 Prüfung der vorhandenen Vergleichstests und von `ERLAUBT`

- `test/vertrag/5e44516.json` und `test/golden-5e44516.json` habe ich auf `5e44516` neu aufgenommen. Inhaltlich sind sie gleich den eingecheckten Dateien.
  ```bash
  node test/vertrag-test.js <vorher>/server.js aufnehmen <datei>
  ```
- `ERLAUBT` in `test/vertrag-test.js:19–26`:

| Eintrag | Berechtigt? | Begründung |
|---|---|---|
| `overview: neues Feld unhandled_errors` | ja | Spec Webkonsole nennt das Feld (`grep -c unhandled_errors docs/specs/webkonsole.md` → 2); PR #113 |
| `routes: POST /api/bdu/answer jetzt vor GET /api/privacy/optouts` | ja | Pfade überschneiden sich nicht, also ist die Express-Reihenfolge ohne Wirkung. Folge des Modul-Einhängens, PR #124. |
| `routes: neu POST /api/kartei/rimworld` | ja | Spec `stream-kartei.md:311` beschreibt den Endpunkt (nur lokal); Issue #98 |
| `overview: neues Feld kartei.rimworld` | ja | Spec `stream-kartei.md:482`; Issue #98 |

- `ERLAUBT` in `test/golden-test.js:27–30`: zwei Muster, `unhandled_errors` und `kartei.rimworld`. Beide sind wie oben berechtigt.
- Golden-Test und Vertragstest werden rot, wenn ein erlaubter Eintrag nicht mehr auftritt. Das ist gelesen und in der Doku beschrieben (`docs/ARCHITEKTUR.md:134`).

---

## 5. Architektur

### 5.1 `server.js`

- **Ziel:** nur Zusammensetzung, unter 200 Zeilen (ADR 0027).
- **Code, 715 Zeilen:**
  - 13 × `moduleHost.add` (`server.js:245–386`)
  - 42 benannte Einhäng-Aufrufe, 6 ohne Namen
- **Noch Fachlogik:**
  - Twitch-Kategorie: `setCurrentCategory`, `refreshChannelCategory`, `subscribeToChannelUpdate`, ab `server.js:596`
  - Chat-Abo: `subscribeToChat`
  - `isModOrBroadcaster`, `formatDateDe`
  - `/api/deck`: `server.js:447–457`
  - Startanzeige: `server.js:663–715`
- **Direkte Aufrufe von Modulfunktionen** an den Modul-Haken vorbei:
  - `uboatModule.categoryNote()` (`:608`)
  - `uboatModule.startLine()` (`:690`)
  - `karteiModule.printStart()` (`:691`)
- **Leere Übergangsbehälter**, die nur noch der Vertrag braucht (`:60`, `:61`, `:76`, `:79`, `:107`): `MODULE_NAMES = {}`, `MODULE_OFF_TEXT = {}`, `CHAT_FEATURES = {}`, `CHAT_SENDER_DEFAULTS = {}`, `SERVER_CHAT_COMMANDS = []`.
- **Schluss: nicht erfüllt.** Der Rest ist überschaubar und in Abschnitt 9 benannt.

### 5.2 Kern und gemeinsamer Zustand

- `core/` enthält: auth, config, console, effects, events, eventsub, guard, modules, state, stats, store.
- `core/state.js` hat 152 Zeilen und fünf Belange: Modul-Schalter, Kategorie, Shoutout-Merker, `!privat`-Liste, isLive. Jeden davon lesen mindestens zwei Bereiche. **Kein Sammelbecken.**
- Jede frühere `let`-Variable oben in `server.js` (34 auf `5e44516`) hat einen Besitzer: Modul, Kerndienst oder `core/state.js`. Auf `0801de2` gilt `grep -cE '^let ' server.js` → 0.
- `core/modules.js` hat 361 Zeilen und ist mit dem benannten Einhängen die komplexeste neue Stelle (5.7).

### 5.3 Abhängigkeiten

- **Ziel:** ADR 0027 §8, `core/` nicht an `modules/`, `lib/` nicht an `core/` und `modules/`, niemand an `server.js`, keine Zyklen.
- **Messung** mit dependency-cruiser 17 und eigenen Regeln (`depcruise/regeln.js`: kein-zyklus, modul-an-modul, kern-an-modul, lib-an-kern-oder-modul, niemand-an-server, axios-ws-nur-server):
  ```
  nachher: ✔ no dependency violations found (55 modules, 83 dependencies cruised)
  vorher:  ✔ no dependency violations found (26 modules, 35 dependencies cruised)
  ```
  Gegenprobe mit absichtlichem Verstoß: Die Regel schlägt an.
- **Twitch nur über die Schicht:**
  - `axios` wird nur in `server.js:2` geladen und als `http` weitergereicht.
  - Direkte Token-Aufrufe stehen nur in der Schicht selbst: `core/auth.js:90`, `:136`, `:212` und `lib/twitch-api.js:45`.
  - GitHub-Veröffentlichung der Kartei: `lib/github-publisher.js:39`. Das ist kein Twitch, aber eine weitere externe Stelle.
  - Home Assistant nur in `core/effects.js:97`.
  - Ausnahmen außerhalb der Schichten: **0**.
- **Automatisch abgesichert** durch `test/architektur-test.js`, also durch die CI:
  - Importe (R2), Zyklen (R3), dynamisches `require` (R4)
  - `axios`/`ws`/`http` nur in `server.js` (R5)
  - Schreibzugriffe (R6, R7), versteckte Wege (R11)
  - Ereigniskatalog in beide Richtungen (R8, R9)
  - keine Konsolen- und Chat-Befehle in `server.js` (R10, R12)
- **Nur dokumentiert, nicht abgesichert:**
  - Größe von `server.js` und Modulen
  - Breite von `ctx`
  - Fachlogik in `server.js`
  - Nutzung der Haken
  - Abgleich der Doku mit dem Code
  - `npm audit`

### 5.4 Modulschnittstelle und `ctx`

**Haken:** `core/modules.js:1–40` dokumentiert 16 Haken. Genutzt von:

| Haken | Module |
|---|---|
| routes | 12 |
| consoleCommands | 8 |
| eventsub | 8 |
| quiet | 7 |
| chatFeatures | 7 |
| on | 6 |
| statusFields | 5 |
| overviewFields | 4 |
| chatCommands | 4 |
| switchable | 4 |
| overview | 3 (subgoal, topics, kartei) |
| effectTypes | 2 |
| start | 2 |
| stop | 2 |
| showsSilentEffects | **1** (topics) |

`showsSilentEffects` ist im Kommentar begründet (`core/modules.js:17`, Testmodus). Damit wird jeder Haken von mindestens zwei Modulen genutzt oder ist begründet: **erfüllt**.

Gezählt mit:
```bash
grep -lE "^\s{4}<haken>(:|\()" modules/*/index.js
```
`overview` bei kartei wurde von Hand nachgezählt.

**`ctx`-Breite:** Schlüssel, die `server.js` je `create…Module({…})` übergibt, mit einem Skript gezählt. Ein Schlüssel kann mehrere Funktionen bündeln, die Zahl ist also eine Untergrenze. Grenze laut Auftrag: etwa 8.

| Modul | ctx | Modul | ctx |
|---|---|---|---|
| admin | **13** | raid | 8 |
| predictions | **11** | whitelist | 8 |
| chat-bridge | **10** | topics | 8 (vorher 9) |
| kartei | **10** | uboat | 7 |
| stats | **9** | privacy | 6 |
| bdu | 4 | effects | 6 |
| subgoal | 4 | | |

- `ctx` wird je Modul einmal gebaut. Ein universeller Kontext existiert nicht.
- Zugriff auf fremden Zustand gibt es nur über `core/state.js` und die übergebenen Funktionen.
- Doppelte Anmeldungen werden erkannt (`core/modules.js:154–167`):
  - gleiche Modulnamen
  - gleiche Konsolen- und Chat-Befehle, auch gegen die Befehle des Kerns
  - späte Anmeldung nach dem Einhängen
- Doppelte Routen werden **nicht** erkannt: Express nimmt die erste. Gelesen, nicht gemessen.

### 5.5 Unabhängigkeit, Optionalität, Lebenszyklus

- **Server ohne ein Modul:** Je Modul ohne dessen `moduleHost.add` gestartet (`start-harness.js`). Bei allen 13 bricht der Start ab: `Modul <name> ist nicht angemeldet`, ausgelöst in `core/modules.js:77` über die benannten Einhäng-Aufrufe in `server.js`. **Nicht erfüllt.** Optional im Sinn von AGENTS.md („Grundfunktion läuft ohne alle Module“) ist heute keines.
- **Abschaltbar zur Laufzeit** (`switchable`): bdu, kartei, topics, uboat.
- **Ohne Serverstart erzeugbar:** Alle 13 Fabriken laufen mit einem Stub-`ctx` ohne Fehler. Die Voraussetzung für Modultests ist damit erfüllt, Tests gibt es aber keine.
- **`start()`/`stop()`:** nur stats und uboat (`modules/stats/index.js:245–251`, `modules/uboat/index.js:321–322`).
- **Außerhalb von `start`/`stop`:**
  - SSE-Pings: `modules/topics/index.js:96`, `modules/bdu/index.js:224`, `modules/chat-bridge/index.js:114`, `modules/admin/index.js:110`. Sie hängen an der einzelnen Verbindung und enden mit ihr.
  - Statistik-Takt: `core/stats.js:54`, mit `unref()`.
  - Abweichung von ADR 0027 §7: „Timer, Intervalle und offene Verbindungen (z. B. SSE) eines Moduls beginnen in `start()` und enden in `stop()`“.
  - **Teilweise erfüllt.** Das Szenario `beenden` prüft nur, dass der Server `process.exit(0)` aufruft. Das Skript fängt den Aufruf ab, und beide Stände verhalten sich gleich. Ob der Prozess ohne `process.exit` von selbst endet, weil alle Timer und Verbindungen geschlossen sind: **nicht verifiziert**.
- **Bedeutung von „deaktiviert“** je schaltbarem Modul: Laut ADR 0027 §7 legt die Spec das fest. Alle vier Specs erwähnen das Abschalten: `bdu-chat.md`, `intro-topics.md`, `uboat-personalakte.md`, `stream-kartei.md` (`grep -l "deaktiviert\|deactivate" docs/specs/*.md`). Ob sie jeweils festlegen, was mit Timern, Listenern, SSE, Abklingzeiten und Warteschlangen geschieht, habe ich nicht einzeln geprüft **[UNGEKLÄRT]**. Das Szenario `module-aus` startet mit den vier Modulen aus und zeigt dasselbe Verhalten wie vorher (bis auf die gewollten Unterschiede und B1). Abschalten zur Laufzeit: **nicht verifiziert**.
- **Event-Loop beim UBOAT-Spielstand:** Lesen und Entpacken laufen synchron: `lib/uboat-crew.js:174` und `:252` (`fs.readFileSync`), `lib/uboat-save.js:44` (`zlib.inflateRawSync`). Das ist unverändert gegenüber vorher, der Code ist nur verschoben. Ein großer Spielstand blockiert also den Event-Loop für die Dauer des Einlesens. Gemessen: **nicht**. Das Szenario `ressourcen` läuft ohne `UBOAT_SAVES_DIR`. Siehe Issue #92 („Last messen“).

### 5.6 Fehlertoleranz

Methode:
```bash
node abschlussreview-fehlertoleranz.js <nachher>/server.js
```
Je Modul und Art (sync/async) ein eigener Prozess. Eingeschleust wird über `Module._load` in alle EventSub-Empfänger, internen Ereignisse, Konsolen- und Chat-Befehle des Moduls und in eine zusätzliche Route `/__fehler/<modul>`. Danach werden `/status`, ein Endpunkt eines anderen Moduls und ein Konsolenbefehl eines anderen Moduls geprüft.

Ergebnis, Ausschnitt; vollständig: alle 26 Zeilen „ja | ja | n/0“:
```
Modul | Art | Server lebt | anderes Modul arbeitet | Logzeilen mit Modulname / ohne | ausgelöst
topics | async | ja | ja | 7/0 | route,ereignis:stream.new,konsole:topics,ereignis:module.switched
stats | sync | ja | ja | 12/0 | route,eventsub:stream.online,eventsub:channel.shoutout.create,…
admin | async | ja | ja | 1/0 | route
```

- **Erfüllt** für Routen, EventSub, interne Ereignisse, Konsolen- und Chat-Befehle.
- **Nicht abgesichert:** Rückrufe von Timern und `fs.watch` (UBOAT-Ordner). Ein Fehler dort landet bei `core/guard.js` (unhandledRejection) oder beendet bei synchronem Wurf den Prozess (uncaughtException). Gelesen, nicht eingeschleust.
- **Kaputtes JSON von EventSub:** `core/eventsub.js:113` `JSON.parse(data)` steht ohne `try` in einem `async`-Empfänger. Daraus wird ein abgelehntes Promise, das `core/guard.js` fängt und als `unhandled_errors` zählt. Der Server lebt weiter. Gelesen; vergleiche Vergleich, Szenario `wiederverbindung`: vorher Absturz mit `SyntaxError … at JSON.parse`, nachher Logzeile `[Fehler] Unbehandelter asynchroner Fehler, der Server läuft weiter` und `/status` 200.

Zu den Fällen im Auftrag:

| Fall | Ergebnis |
|---|---|
| HA nicht erreichbar | Szenario `ohne-ha`: gleich wie vorher, bis auf die gewollten Unterschiede. HA nicht erreichbar wurde nicht eigens eingeschleust; der Effektdienst fängt Fehler beim POST ab (`core/effects.js:97`, gelesen). |
| Beschädigte Laufzeitdateien | Szenario `defekte-dateien`: Kaputte JSON-Laufzeitdateien werden auf beiden Ständen gleich behandelt. Der Server startet, die Vorgaben gelten, es gibt keinen Unterschied außer den gewollten. |
| Ungültiger Bot-Token, Twitch 401/429 | Szenario `twitch-fehler`: 401 → eine Token-Erneuerung und ein neuer Versuch; 429 → warten. Beide Stände inhaltlich gleich. `lib/twitch-api.js` ist unverändert. Ein ungültiger Bot-Token wurde nicht eigens geprüft, nur durch `bot-test` (gelesen). |
| KI-Dienst ohne Antwort | Der Server ruft keine KI (ADR 0004 des Widgets). Er wartet auf die Antwort des Enigma-Widgets. Ohne Widget wird `!BdU` ignoriert (ADR 0014, laut `docs/OFFEN.md:91`). Die Zeitüberschreitung des Widgets wurde nicht eigens geprüft. |
| Fehlgeschlagene Kartei-Veröffentlichung | durch `kartei-test` abgedeckt (gelesen), nicht eigens eingeschleust |
| Beschädigter UBOAT-Spielstand | durch `uboat-test` abgedeckt (gelesen), nicht eigens eingeschleust |
| Unterbrochene Verbindungen | Szenario `wiederverbindung`, ohne die kaputte Nachricht wiederholt, weil der alte Stand daran abstürzt: `session_reconnect` (alte Verbindung bleibt bis zum Welcome, keine neuen Abos), Entdopplung über beide Verbindungen, Abbruch → Neuaufbau nach 5 s mit 22 Abos, Keepalive-Zeitüberschreitung → `terminate` und Neuaufbau. Auf beiden Ständen **gleich**. |

### 5.7 Wurde Komplexität nur verschoben?

- **EventSub-Verteiler:**
  - vorher 38 Verzweigungen (`if`/`case`/`?`/`&&`/`||`) in 150 Zeilen von `server.js`
  - nachher 12 in `core/eventsub.js` plus etwa 48 im Einhängen von `core/modules.js`
  - Gezählt mit `grep -cE` über die Abschnitte.
  - **Schluss:** Die fachliche Verzweigung liegt jetzt in den Modulen. Die neue Komplexität im Modul-Host stammt zum größten Teil aus dem benannten Einhängen (`placed`, `closed`, `placedSteps`, `placedParts`, `placedTypes`), also aus einer Übergangslösung für den Vertragstest. Sie ist verschoben, nicht beseitigt.
- **Effekt-Warteschlange:** `core/effects.js` hat dieselbe Logik wie vorher, nicht komplexer (gelesen).
- **Token-Refresh:** `lib/twitch-api.js` ist seit `5e44516` unverändert (`git diff 5e44516 0801de2 -- lib/twitch-api.js` → leer), einschließlich der gemeinsamen Einzelanfrage beim Refresh und 401/429.
- **`getAppAccessToken`** (`core/auth.js:85`) hat wie vorher keine gemeinsame Einzelanfrage. Unverändert, kein neuer Fehler, aber bei parallelen App-Token-Anfragen sind doppelte POSTs möglich (O1).
- **Indirektion:** Ereignisbus mit 6 Ereignissen, alle im Katalog; Architekturtest R8/R9. Unnötige Abstraktion ist mir nicht aufgefallen. Die Aufteilung in 13 Module mit 81–378 Zeilen ist nicht zu fein.

---

## 6. Vorher-Nachher-Tabelle (15 Messwerte)

| # | Messwert | Vorher `5e44516` (selbst gemessen) | Nachher `0801de2` | Ziel | Status |
|---|---|---|---|---|---|
| 1 | Zeilen `server.js` (`wc -l`) | 4168 | 715 | unter 200 | **nicht erfüllt** |
| 2 | Größtes Modul (`wc -l modules/*/*.js`) | – | raid 378; whitelist 355; uboat 337. Größte Datei insgesamt: `lib/uboat-save.js` 535, `core/modules.js` 361 | etwa unter 500 | **erfüllt** (`lib/uboat-save.js` ist kein Modul, reine Logik) |
| 3 | `let` oben in `server.js` (`grep -cE '^let '`) | 34 (Auftrag: 29 auf `8ffff86`) | 0 | 0 | **erfüllt** |
| 4 | Zyklen, verbotene Importe (dependency-cruiser) | 0 (26 Module) | 0 (55 Module) | 0 | **erfüllt** |
| 5 | Breite `ctx` je Modul | – (Topics laut Auftrag 9) | 4–13, fünf Module über 8 | ≤ etwa 8 | **teilweise erfüllt** |
| 6 | Prüfungen ohne Serverstart | 422/1037 = 40,7 % (Auftrag: 42 %, 448/1063) | 548/1192 = 46,0 % | deutlich höher | **nicht erfüllt** |
| 7 | Commits mit `server.js` | 26/60 = 43 % (vor dem Umbau) | 0 Commits nach dem Umbau. Im Umbau 29/53. | nahe 0, ≥ 30 Commits | **nicht verifiziert** (nicht messbar) |
| 8 | Dateien je Funktions-PR | Mittel 9,3 | Kartei Stufe 2: 13 Dateien inkl. `server.js`; UBOAT-Texte: 10 Dateien ohne `server.js` | kleiner, ein Ordner | **nicht erfüllt** (Stichprobe 2) |
| 9 | Nicht-atomare Schreibzugriffe | 17 (15 in `server.js`, 2 in `lib/stream-reports.js:119`, `:196`; Auftrag: 13 **[UNGEKLÄRT]**: andere Zählweise oder anderer Stand) | 0 | 0 | **erfüllt** |
| 10 | Twitch/HA außerhalb der Schicht | `axios.post` in `server.js:588`, `:1155` (HA), `:1353`, `:1399` | 0; Schicht: `core/auth.js`, `lib/twitch-api.js`, `core/effects.js` | 0, Ausnahmen genannt | **erfüllt** |
| 11 | Laufzeit `npm test` | 236 s | 222 s | nicht länger | **erfüllt** |
| 12 | RSS, CPU, Event-Loop nach Start | RSS 67,8 MB, Heap 11,5 MB, CPU 0,5 %, Event-Loop p50/p99/max 10,1/10,5/12,2 ms | RSS 70,0 MB, Heap 11,2 MB, CPU 0,5 %, Event-Loop 10,1/10,3/10,5 ms | gleich | **erfüllt** (Einzelmessung mit Attrappen, Szenario `ressourcen`; ohne Prüfgerüst nicht gemessen) |
| 13 | Externe Anfragen, Schreibvorgänge | Szenario `voll`: 27 Anfragen beim Start, insgesamt 54 an Twitch und 5 an HA; 10 Runden Widget-Abfragen → 10 × `GET /helix/goals` | gleich (27; 54; 5; 10 × `GET /helix/goals`). Schreibvorgänge je Zieldatei gleich, dazu je eine `.tmp`-Datei (atomar) und `error_log.json` (#113). | keine ungewollte Zunahme | **erfüllt**. Die Abfragen von `/helix/goals` durch Widgets gab es schon vorher (O9). |
| 14 | Kontext einer typischen KI-Änderung (UBOAT) | 228,5 KB (`server.js` 181,6 KB + lib) | 38,9 KB Code. Pflicht-Doku 96 → 146 KB, davon ARCHITEKTUR.md 104 KB. Gesamt etwa 325 → 185 KB. | Bruchteil | **teilweise erfüllt** (Code ja, Doku wuchs) |
| 15 | Komplexität kritischer Funktionen | EventSub 38 Verzweigungen | 12 Kern + etwa 48 Einhängen; Effekte und Token unverändert | nicht höher | **teilweise erfüllt** (verschoben, siehe 5.7) |

---

## 7. Erweiterbarkeit

### 7.1 Probe-Funktion „hello“ (wichtigster Test)

Branch `wegwerf/probe-hello`, lokal, nicht gepusht. Das Modul `modules/hello/index.js` hat:
- `GET /api/hello`
- Konsolenbefehl `hello`
- Chat-Befehl `!hello`
- EventSub-Abo `channel.cheer` mit eigenem Empfänger
- Test `test/hello-test.js` ohne Serverstart, mit Stub-`ctx`

| Datei | Änderung | Zentral? |
|---|---|---|
| `modules/hello/index.js` | neu | nein |
| `test/hello-test.js` | neu | nein |
| `server.js` | 2 Zeilen (laut `git diff --stat` 3 Einfügungen, davon eine Leerzeile): `require` und `moduleHost.add(createHelloModule({ twitch, createSubscription, sendChat }))` | Anmeldezeile wie erwartet |
| `test/run-all.js` | 1 Zeile | zentrale Liste |
| `test/vertrag-test.js` | **5 `ERLAUBT`-Einträge nötig**: help, Route, Abo, 2× Startlog | **zentral** |
| `test/golden-test.js` | **1 Muster nötig**: Abo-POST, Logzeilen, `chat_senders`, `twitch_api.startup_used` | **zentral** |

- **Kern und Modul-Host:** nicht geändert.
- **Fremder Code, den man verstehen musste:** `core/modules.js` (Haken), Signatur von `sendChatMessage(text, replyId, feature)` und Golden-Muster.
- **Schluss:** Im Produktivcode ist das Hauptziel **erfüllt**. In den Tests ist es **nicht erfüllt**: Jede neue Funktion macht zwei zentrale Vergleichstests rot und braucht dort Einträge. Nach der Entscheidungsregel ist das der wichtigste Befund (W2).

### 7.2 Drei Aufgaben auf beiden Ständen

Versuchsumsetzung nur für #93; die anderen beiden als Analyse.

| Issue | Vorher: Dateien | Nachher: Dateien | Bewertung |
|---|---|---|---|
| #93 Abklingzeit `!soldbuch`: teilweise vorhanden. `modules/uboat/index.js:14` `UBOAT_USER_COOLDOWN_MS = 60 * 1000` je Zuschauer; das Issue fordert 20 min und den Kartei-Link | `server.js` | `modules/uboat`: eine Konstante. Für den Link zur Kartei zusätzlich ein `ctx`-Feld in `server.js`. | besser; der Link verlangt `server.js` |
| #76 `!vorschlag` | `server.js`, `lib/topics.js` | `modules/topics`, `lib/topics.js`; `server.js` für `sendChat` im `ctx`; Spec; Test | besser, aber `ctx`-Erweiterung zentral |
| #92 UBOAT-Spielstand | `lib/uboat-crew.js`, `server.js` | `lib/uboat-crew.js`, `modules/uboat` | **besser**, ohne zentrale Datei |

Muster: Braucht ein Modul eine neue Fähigkeit des Kerns, muss `server.js` sie in `ctx` durchreichen. Das ist gewollt (ADR 0027: nur, was es braucht), aber es ist der häufigste Grund für zentrale Änderungen.

### 7.3 Fehler-Übung (Branch `wegwerf/fehler`)

Je ein Fehler aus `docs/BUGS.md` nachgebaut:

| Fehler | Nachbau | Test schlägt an | Geöffnete Dateien bis zur Ursache |
|---|---|---|---|
| F1 Raid-Shoutout ohne Merker | `modules/raid`: Eintrag in `shoutedOutThisSession` entfernt | `shoutout-test raid-ok` A1 FAIL | 1 (`modules/raid/index.js`) |
| F2 Grammatik „einem unbekannten Spiel“ | `buildGameMessage` fester Text | `aktiv-test grammatik` 0.1/0.4 FAIL | 1 |
| F3 Reconnect-Regel | alte Verbindung baut neu auf | `keepalive-test` 10/12, `core-test` E3 FAIL | 1 (`core/eventsub.js`) |
| F4 `listen`-Fehler ignoriert | Prüfung in `server.js:663–672` entfernt | `port-test` P1–P4 FAIL | 1 (`server.js`) |
| F5 Entdopplung aus | `message_id`-Prüfung in `core/eventsub.js` entfernt | `core-test` E2, `golden-test` FAIL | 1 |

- Der Golden Master fängt nur F5. Die gezielten Tests fangen alle fünf.
- Über das Log-Präfix ist die zuständige Datei in jedem Fall direkt zu finden.
- Die Zeit bis zur Ursache: **nicht gemessen**. Ich kannte die Ursache, weil ich die Fehler selbst eingebaut hatte.

### 7.4 Paralleles Arbeiten

- Zwei Branches in verschiedenen Modulen (`wegwerf/par-a`, `-b`), lokal gemergt.
- **Nachher:** Konflikt **nur in `test/run-all.js`**. Beide hängen einen Test am selben Listenende an.
- **Vorher:** Gegenprobe mit zwei Konstanten in `server.js` (Zeilen 238 und 247) ohne Konflikt gemergt, weil die Stellen weit genug auseinander liegen.
- **Schluss:** Code-Konflikte zwischen Modulen gibt es nicht mehr. Zentrale Listen wie `run-all.js`, `ERLAUBT` und die Vergleichsdateien bleiben Konfliktquellen. **Teilweise erfüllt.**

---

## 8. Befunde

Format: Kennung, Einstufung, Ort, Beleg.

### Blocker

- **B1 – Unbeabsichtigt geänderte Reihenfolge im EventSub-Verteiler, ein Raid fehlt in der Statistik**
  - Ort: `core/eventsub.js:71`. Vorher: `server.js:2383–2392` auf `5e44516`.
  - Befehl: `node abschlussreview-vergleich.js vorher/server.js nachher/server.js vergleich`
  - Ausgabe, je in `voll`, `ohne-ha`, `defekte-dateien`, `module-aus`:
    ```
    voll.dateien.stream_stats.json.counters.raids: fehlt (vorher "number")
    voll.dateien.stream_reports/<bericht>.json.state.counters.raids: fehlt (vorher "number")
    voll.dateien.stream_reports/<bericht>.json.summary.counters.raids: fehlt (vorher "number")
    ```
  - Ursache und Gegenprobe: Abschnitt 4.3.
  - **Korrektur (nach Abgabe des Berichts):** `docs/ARCHITEKTUR.md` (Abschnitt 6, „Bekannte Eigenschaften“) und ADR 0027 (Nachtrag 29.11.2026, Z2) hielten bereits fest, dass sich die Verschränkung gleichzeitig eintreffender Nachrichten seit Schritt 3d verschoben hatte. Damals hieß es: „nur Schlüsselreihenfolge, gleiche Werte“. Das habe ich im Review übersehen. Neu ist also nicht die Verschiebung selbst, sondern ihre Folge: der verlorene Raid.
  - **Stand:** behoben in PR #147. Danach zeigt der Vergleich 117 statt 129 Unterschiede, alle gewollt.
  - Einstufung nach der Entscheidungsregel: Die Ursache ist geklärt. Die Änderung ist aber nicht beabsichtigt und steht weder in `ERLAUBT` noch im CHANGELOG. Ihre Folgen für `channel.chat.message` und `stream.online` sind nicht vollständig untersucht. Deshalb **Blocker, bis der Nutzer entscheidet.**
  - **Vorschlag:** In `dispatch` jeden Empfänger synchron starten und nur auf echte Promises warten. Alternativ Nachrichten je Verbindung nacheinander abarbeiten, also eine Warteschlange: Nachricht n+1 erst nach allen Empfängern von n. Dazu ein Test, der eingehenden und ausgehenden Raid im selben Takt sendet und `counters.raids` prüft.
  - Sonst: B1 ausdrücklich als bekannte Abweichung in CHANGELOG und `docs/BUGS.md` aufnehmen.

### Wichtige Nacharbeit

- **W1 – ws mit bekannter Schwachstelle**
  - Ort: `package-lock.json`, `ws` 8.22.1
  - Befehl: `npm audit`
  - Ausgabe: `ws 8.0.0 - 8.22.2  Severity: high … GHSA-37g9-w4hg-h9qr … fix available via npm audit fix`
  - Vorher wie nachher, also keine Regression.
  - Nur Client zu Twitch (`core/eventsub.js:82`). Vor dem Release beheben, weil `docs/OFFEN.md` und #57 den Audit verlangen.
- **W2 – Neue Funktion macht zentrale Vergleichstests rot**
  - Ort: `test/vertrag-test.js:19`, `test/golden-test.js:27`
  - Beleg: Probe 7.1, 5 + 1 Einträge
  - Ursache: Die Tests vergleichen den ganzen Server gegen `5e44516`, auch die Reihenfolge. Lösung in Abschnitt 9, V1/V2.
- **W3 – Module nicht optional, benanntes Einhängen**
  - Ort: `server.js` (42 benannte Aufrufe), `core/modules.js:77`
  - Beleg: Start ohne ein Modul → `Modul <name> ist nicht angemeldet` bei 13/13
- **W4 – `docs/ARCHITEKTUR.md` an mehreren Stellen veraltet**
  - `:134` „Erlaubt sind Stand 29.11.2026“ listet nur 2 der 4 Einträge in `ERLAUBT`. Es fehlen die beiden Kartei-Einträge (#98).
  - `:154` „Stand 29.11.2026 nur `unhandled_errors`“. Im Golden stehen 2 Muster.
  - Befehle: `sed -n 134,137p docs/ARCHITEKTUR.md`; `grep -n "ERLAUBT" -A8 test/golden-test.js`
- **W5 – `modules/uboat/AGENTS.md:25–26` beschreibt eine entfallene Schnittstelle**
  - Dort steht: „Das Modul meldet neue Spielstände und Zuordnungen über `ctx.onCrewChanged`“ und „`server.js` liest den Stand über `crewState()` und `crewMap()`“.
  - Das gibt es nicht mehr: `grep -n "onCrewChanged\|crewState\|crewMap" server.js` → keine Treffer. Der Austausch läuft über das Ereignis `uboat.crew`.
  - Eine KI, die diese Datei liest, wird in die Irre geführt.
- **W6 – `docs/OFFEN.md:38` und `core/config.js:2` veraltet**
  - OFFEN: „`server.js` aufteilen: rund 4100 Zeilen“
  - config: „Funktionsbezogene Konstanten stehen noch in server.js und ziehen mit ihrem Modul um“
  - Beides ist erledigt.
- **W7 – `server.js` enthält noch Fachlogik (Z3)**
  - Orte: `server.js:447–457` (`/api/deck`), Kategorie und Chat-Abo ab `:596`, Startanzeige `:663–715`
  - Direkte Modulaufrufe: `:608`, `:690`, `:691`
- **W8 – Keine Modultests ohne Server (Z7)**
  - Beleg: `ohne-server.sh` → 46,0 %
  - Alle 13 Fabriken laufen mit Stub-`ctx`. Der Aufwand ist also gering.

### Spätere Optimierung

- **O1 – `getAppAccessToken` ohne gemeinsame Einzelanfrage** (`core/auth.js:85`). Wie vorher. Bei gleichzeitigen Aufrufen sind doppelte Token-POSTs möglich. Gemessen wurde das nicht.
- **O2 – `start()`/`stop()` nur in 2 Modulen**, SSE-Pings und Statistik-Takt außerhalb (Z14, 5.5).
- **O3 – Timer- und `fs.watch`-Rückrufe** sind nicht durch die Modul-Isolierung abgesichert (5.6).
- **O4 – `ctx` von admin (13), predictions (11), chat-bridge (10), kartei (10)** über dem Richtwert (5.4).
- **O5 – Webkonsole zentral:** `public/admin/admin.js` hat 1581 Zeilen und verdrahtet die Karten je Modul fest (`d.kartei`, `d.topics`, …).
- **O6 – Pflicht-Doku wächst:** `docs/ARCHITEKTUR.md` hat 103 749 Byte. Sie ist größer als der gesamte UBOAT-Code nach dem Umbau. Der Kontextgewinn aus dem Umbau schrumpft dadurch.
- **O7 – Doppelte Routen werden nicht erkannt** (5.4).
- **O8 – Feste Wartezeiten in Tests** (1.3, Punkt 8; `docs/OFFEN.md:42`).
- **O9 – Widget-Abfragen fragen Twitch, solange kein Sub-Ziel bekannt ist.** Vorher wie nachher, keine Regression.
  - Messung: 10 Runden Widget-Abfragen → 10 × `GET /helix/goals`, mit der Attrappe ohne Ziel.
  - Ursache: `modules/subgoal/index.js:59`. Laut `docs/specs/sub-goal-counter.md:15` ist das bei leerem Cache gewollt.
  - Folge: Ohne aktives Sub-Ziel fragt jeder Abruf von `/api/twitch/subcounter` Twitch. Das widerspricht dem Grundsatz in AGENTS.md: „Leseendpunkte … fragen Twitch nicht selbst“.
  - Vorschlag: „kein Ziel“ ebenfalls zwischenspeichern.

### Optional

- **P1 – Leere Übergangsbehälter** `server.js:60/61/76/79/107` entfernen, sobald der Vertragstest sie nicht mehr braucht.
- **P2 – `core/eventsub.js:113`:** `JSON.parse` mit eigenem `try` und eigener Logzeile statt über den globalen Guard.
- **P3 – Architekturtest erweitern:** höchstens N Zeilen `server.js`, `ctx`-Breite je Modul, kein direkter Modulaufruf in `server.js` (`<name>Module.`).
- **P4 – `npm audit --audit-level=high` in die CI** (Vorschlag für `.github/workflows/test.yml`).

---

## 9. Priorisierte Vorschläge

**V0 – B1 beheben (vor 1.3.0, nach Entscheidung des Nutzers).** Kleine Änderung in `core/eventsub.js:65–72` und ein Regressionstest; siehe B1. Er gehört zu V1: Die Reihenfolge der Empfänger je Nachricht und die Reihenfolge der Nachrichten selbst sollten ausdrücklich festgelegt und getestet sein, statt sich aus dem Einhängen zu ergeben.

**V1 – Benanntes Einhängen abbauen (Empfehlung: ja, nach 1.3.0, als eigener Schritt).**
- Die Reihenfolgeprüfung für Routen, Hilfe, Abos und Startlog im Vertragstest aufgeben. Sie sichert keine fachliche Eigenschaft:
  - Express-Routen mit unterschiedlichen Pfaden sind unabhängig.
  - Die Reihenfolge der Hilfe ist Kosmetik.
  - Die Reihenfolge der Abos ist für Twitch egal.
- Priorität bzw. feste Reihenfolge nur dort, wo die Reihenfolge der Empfänger fachlich zählt: etwa „Raid-Shoutout vor Whitelist-Shoutout“ (BUGS.md) oder Zählen vor dem Abschluss der Stream-Erfassung (B1). Dort ausdrücklich im Modul-Host als Reihenfolge der Anmeldung und mit eigenem Test.
- Danach entfallen `placed*`, `closed`, die 42 benannten Aufrufe und die leeren Behälter. Module werden optional (W3), `core/modules.js` wird kleiner (5.7).

**V2 – Vertragstest je Modul (Empfehlung: ja, aber erst nach V1).**
- Der heutige Gesamtvergleich gegen `5e44516` hat seinen Zweck erfüllt: Er hat das „nur verschieben“ abgesichert. Er wird aber mit jeder neuen Funktion rot (W2).
- Vorschlag:
  1. Je Modul eine Vergleichsdatei `test/vertrag/<modul>.json` mit Routen (Methode, Pfad, Schutz, Antwortfelder), Befehlen, Abos (Typ, Version, Bedingung) und Effekttypen.
  2. Erzeugt wird sie aus dem Modul selbst, ohne Server.
  3. Eine neue Funktion ändert dann nur die Datei ihres Moduls.
- Den Golden Master gegen `5e44516` nach dem Release einfrieren und durch einen kleineren Ablauf-Test der Kernpfade ersetzen: EventSub → Effekt → HA-Payload, Chat → Befehl → Antwort. Bewusst keine Logzeilen.
- **Nicht streichen**, bevor der Ersatz läuft.

**V3 – Doku nachziehen (vor 1.3.0):** W4, W5, W6.

**V4 – `npm audit fix` (vor 1.3.0):** W1.

**V5 – Modultests ohne Server:** ein Test je Modul mit Stub-`ctx` (W8). Zuerst die Module mit Chat- oder EventSub-Haken.

**V6 – `server.js` unter 200 Zeilen:** W7. Kategorie und Chat-Abo in den Kern (`core/channel.js`), `/api/deck` als Modul, Startanzeige über einen Haken `startLines()`.

**V7 – Lebenszyklus vervollständigen:** O2, mit dem Test aus ADR 0027 §7 P3.

**V8 – Absicherung in der CI erweitern:** P3, P4.

---

## 10. Ausstehende reale Abnahmen (nicht verifiziert)

Alle Punkte sind in diesem Review **nicht verifiziert**. Es gab weder Windows noch echte Dienste, und echte Zugriffe waren nach dem Auftrag verboten.

| Bereich | Was zu prüfen ist | Hinweis |
|---|---|---|
| Windows | `npm test` unter Windows, damit `authserver-test` mit 26 Prüfungen läuft | Die Linux-Läufe zählen sie nicht. |
| `AuthServer.cmd` | Start, „Server neu starten“ und „Server beenden“ aus der Webkonsole, Prozess endet, Konsolenfenster | Laut AGENTS.md lokal mit `npm test` |
| OBS | Widgets als Browser-Source mit URL, nicht „Lokale Datei“ (BUGS.md); SSE-Verbindungen nach Neustart | |
| Home Assistant | Payload `{type, count, meta, timestamp}` kommt an; Verhalten bei nicht erreichbarem HA | Im Vergleich nur gegen eine Attrappe |
| Stream Deck | `/api/deck` und Plugin-Befehle | `/api/deck` liegt noch in `server.js` (W7) |
| Mehrstündiger Betrieb | EventSub-Keepalive, `session_reconnect`, Netzabbruch, Token-Erneuerung, Speicher über Stunden | Teilweise bestätigt: Token-Erneuerung im RimWorld-Stream (Nutzer). Wiederverbindung nach echtem Netzabbruch: nicht verifiziert. |
| Webkonsole | Reiter, Live-Log, Modul-Schalter, Absender, `http debug off`, `bot sender`, `uboat show` | aus dem Hintergrund des Auftrags |
| Statistik | Streamstart, Bericht nach ausgehendem Raid, Berichte in der Webkonsole | Nach einer Korrektur von B1 auch die Raid-Zählung im Bericht ansehen |
| UBOAT | „Spieltexte wieder gefunden“ nach dem ersten Speichern; Last beim Einlesen großer Spielstände (#92) | |
| `!privat` | mit verbundener RimWorld-Mod | |
