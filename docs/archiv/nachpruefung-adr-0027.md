# Nachprüfung der Modularisierung nach ADR 0027

| | |
|---|---|
| Bezug | [Abschlussreview vom 04.12.2026](abschlussreview-adr-0027.md) auf `0801de2` (Ausgangsstand `5e44516`) |
| Geprüfter Stand | `main` `60a8eb8` (Merge von PR #154), 07.12.2026. Dazu der offene PR #155 als Stichprobe. |
| Seit dem Review | B1 behoben (#147), `ws` 8.23.1 und Doku (#148), Release 1.3.0 (#149), Verbraucher-Kennung (#150–#152), UBOAT-Einlesen (#153), Zeitversatz der Uhr (#154) |
| Art | Wiederholung derselben Messungen mit denselben Skripten aus `docs/archiv/`. Nur gelesen und gemessen; keine Änderung am Code. |
| Umgebung | Linux-Container, Node 24, `TZ=Europe/Berlin`, IPv6-Hilfe wie im ersten Review (Abschnitt 3 dort). Kein Twitch, kein Home Assistant, kein Windows. |

Fragen des Nutzers:
> „Wie viel der Ziele haben wir erreicht? Hat die Code-Optimierung wirklich vorweisbare Ergebnisse gezeitigt?“

---

## 1. Kurzantwort

**Ziele:** Von 16 Zielen sind **9 erfüllt, 3 teilweise und 4 nicht erfüllt**. Am 04.12. waren es 7 erfüllt, 5 teilweise, 3 nicht erfüllt und 1 nicht verifiziert.
- Neu erfüllt: Verhalten unverändert (Z1, B1 behoben) und Doku (Z15).
- Neu messbar und nicht erfüllt: Anteil der Funktionen, die `server.js` ändern (Z8).
- Leicht verschlechtert: `server.js` (715 → 728 Zeilen) und die Breite von `ctx` (admin 13 → 14, predictions 11 → 12).
- Die vier nicht erfüllten Ziele sind genau die, die den Umbau begründet haben: kleines `server.js` (Z3), mehr Tests ohne Server (Z7), wenig zentrale Änderungen (Z8), weglassbare Module (Z13).

**Vorweisbare Ergebnisse: ja, beim Betrieb und bei der Größe einer Änderung. Nein, noch nicht bei der Unabhängigkeit der Module.**

| Ergebnis | Beleg |
|---|---|
| Ein Fehler in einem Modul reißt den Server nicht mit | 28 von 28 eingeschleusten Fehlern (14 Module, je sync und async): Server lebt, anderes Modul arbeitet, Log nennt das Modul (Abschnitt 4) |
| Änderungen an der zentralen Datei sind viel kleiner | vor dem Umbau je Funktions-Commit im Mittel **43 geänderte Zeilen** in `server.js` (738 Zeilen in 17 Commits), danach **6** (25 Zeilen in 4 Funktionen), und zwar nur Verdrahtung, keine Fachlogik (Abschnitt 3) |
| Eine Funktion, die in ein Modul passt, bleibt dort | #92 (UBOAT-Einlesen): 2 Produktivdateien (`lib/uboat-crew.js`, `modules/uboat/index.js`), kein `server.js`, kein Vergleichstest |
| Schreiben ist atomar, Abhängigkeiten sauber | 0 direkte `writeFileSync` außerhalb von `core/store.js`; dependency-cruiser 58 Dateien, 91 Kanten, 0 Verstöße |
| Tests grün, nicht langsamer, Abdeckung gehalten | 1229 OK, 0 FAIL in 212 s (04.12.: 1192 in 222 s); Funktionsabdeckung 95,3 % (95,1 %); CI auf `main` grün; `npm audit` 0 |

| Nicht erreicht | Beleg |
|---|---|
| Jede neue Funktion ändert zentrale Dateien | `server.js` in 3 von 4 Funktionen; Vertrags- und Golden-Test in 3 von 4; `test/run-all.js` in 4 von 4. Vor dem Umbau änderten 13 von 17 Funktions-Commits `server.js`: Der **Anteil** ist gleich geblieben, nur die **Größe** ist gesunken. |
| Die Liste der erlaubten Abweichungen wächst mit jeder Funktion | `ERLAUBT` im Vertragstest 4 → 8 Einträge, im Golden-Test 2 → 7 Muster; mit PR #155 15 bzw. 8. Der Vergleich gegen `5e44516` wird zum Funktionsprotokoll. |
| Kein Modul lässt sich weglassen | Start ohne je ein Modul: bei 14 von 14 Abbruch „Modul X ist nicht angemeldet“ |
| Kaum mehr Tests ohne Server | 46,0 % → 46,9 % der Prüfungen. Erster Modultest ohne Gesamtserver: `test/clients-test.js` |
| Nacharbeit ist nicht eingeplant | Seit dem 04.12. kein Schritt an den Punkten aus Abschnitt 1.3 des Reviews. Sie stehen nur in `docs/OFFEN.md` §3, ohne Issue und ohne Eintrag im Fahrplan. |

**Schluss:** Der Umbau hat sich für Betriebssicherheit und Fehlersuche gelohnt, und eine Änderung ist heute kleiner und leichter zu prüfen. Die Abkopplung der Module ist aber auf halbem Weg stehen geblieben. Solange das benannte Einhängen und der Vergleich gegen `5e44516` bleiben, kostet jede neue Funktion zentrale Einträge, und dieser Aufwand wächst. Der günstigste Zeitpunkt für die Nacharbeit ist jetzt, nach dem Release und bevor weitere Funktionen dazukommen (Abschnitt 5).

---

## 2. Ziele: Stand 04.12. und heute

| # | Ziel | 04.12.2026 (`0801de2`) | 07.12.2026 (`60a8eb8`) | Status heute |
|---|---|---|---|---|
| Z1 | Verhalten unverändert, außer vereinbarten Änderungen | teilweise (B1) | B1 behoben (#147), Regressionstests `core-test` E5/E6 grün. Im Stream noch nicht bestätigt (#104). | **erfüllt** |
| Z2 | Neue Funktion berührt nur ihr Modul | teilweise (Probe „hello“) | Bestätigt an vier echten Funktionen: Produktivcode ja (Verdrahtung), Tests nein (Abschnitt 3) | **teilweise** |
| Z3 | `server.js` unter 200 Zeilen, nur Zusammensetzung | 715, nicht erfüllt | 728. Neu nur Verdrahtung (Uhr, Verbraucher-Kennung). Kategorie, Chat-Abo, `/api/deck`, Startanzeige weiter darin. | **nicht erfüllt** |
| Z4 | Kein veränderlicher Zustand oben in `server.js` | 0 | 0 (`grep -cE '^let ' server.js`) | **erfüllt** |
| Z5 | Keine verbotenen Abhängigkeiten und Zyklen | 0 (55 Dateien) | 0 (58 Dateien, 91 Kanten); Architekturtest grün | **erfüllt** |
| Z6 | `ctx` je Modul etwa ≤ 8 | 8 von 13 | 9 von 14; admin 14, predictions 12, chat-bridge 10, kartei 10, stats 9; clients 0 | **teilweise** (leicht schlechter) |
| Z7 | Deutlich mehr Prüfungen ohne Serverstart | 46,0 % | 46,9 % (577/1229) | **nicht erfüllt** |
| Z8 | Anteil der Funktionen mit Änderung an `server.js` nahe 0 | nicht messbar | 3 von 4 (75 %; vorher 13 von 17 = 76 %). Nur 4 Funktionen, also eine Tendenz, kein belastbarer Wert. | **nicht erfüllt** |
| Z9 | Laufzeitdateien atomar | 0 Ausnahmen | 0 Ausnahmen | **erfüllt** |
| Z10 | Fehler eines Moduls isoliert | 26/26 | 28/28, neues Modul `clients` eingeschlossen. Timer und `fs.watch` weiter nicht abgesichert. | **erfüllt** |
| Z11 | Testreihe nicht langsamer, nicht weniger Prüfungen | 1192, 222 s | 1229, 212 s (je ein Lauf) | **erfüllt** |
| Z12 | Ressourcen gleich | erfüllt (Einzelmessung) | nicht neu gemessen | **erfüllt** (Stand 04.12.) |
| Z13 | Module optional | 0 von 13 | 0 von 14 | **nicht erfüllt** |
| Z14 | `start()`/`stop()` für Timer und Verbindungen | nur stats, uboat | Module unverändert; der neue Kerndienst `core/clock.js` hat `start`/`stop` | **teilweise** |
| Z15 | Doku passt zum Code | teilweise (W4–W6) | W4–W6 behoben (#148). Neue Teile in ARCHITEKTUR. Kleinigkeit: `docs/OFFEN.md:42` nennt noch 715 Zeilen. | **erfüllt** |
| Z16 | Abdeckung nicht schlechter | 95,1 % | 95,3 % (1112/1167 Funktionen, 50 Dateien) | **erfüllt** |

---

## 3. Praxisprobe: die Funktionen seit dem Umbau

Die Probe „hello“ im ersten Review war künstlich. Seitdem sind vier echte Funktionen entstanden; sie zeigen, wie sich der Umbau im Alltag auswirkt.

| Funktion | Dateien gesamt | Produktivdateien | `server.js` | zentrale Tests |
|---|---|---|---|---|
| #70 Verbraucher-Kennung (`eb3f6b3`) | 21 | 10, davon neues Modul `clients` und `lib/clients.js`; `core/http.js`, `core/auth.js` für die Protokollzeilen | 5 Zeilen: `require`, `add`, benanntes Einhängen | Vertrag 1, Golden 2, `run-all` |
| #92 UBOAT-Einlesen (`e3093c2`) | 10 | 2, nur UBOAT | – | nur `run-all` |
| #77 Zeitversatz (`39b0765`) | 16 | 8, davon neuer Kerndienst `core/clock.js` | 12 Zeilen: Dienst anlegen, an EventSub, admin und predictions durchreichen, `start`/`stop` | Vertrag 3, Golden 3, `run-all` |
| #100 Widget-Meldungen (PR #155, offen) | 15 | 4 | 8 Zeilen: fünf neue `ctx`-Felder für `clients` | Vertrag 7, Golden 1, `run-all` |

Zum Vergleich die 17 Funktions-Commits zwischen 1.1.5 und `5e44516`: 13 davon änderten `server.js`, zusammen 738 Zeilen, einzelne bis 199 Zeilen (Stream-Kartei Stufe 1). Dort stand die Fachlogik.

Einordnung:
- **Besser:** In `server.js` landet nur noch Verdrahtung. Eine Änderung ist kleiner, besser zu lesen und kollidiert seltener.
- **Unverändert:** Die drei Gründe für zentrale Änderungen sind dieselben, die das Review vorhergesagt hat:
  1. Eine neue Fähigkeit des Kerns muss `server.js` per `ctx` durchreichen (#77, #155). Gewollt nach ADR 0027, aber der häufigste Grund.
  2. Ein neues Modul braucht seine Anmeldung und, wegen des benannten Einhängens, eine eigene Einhäng-Zeile (#70).
  3. Jede sichtbare Neuerung braucht Einträge in `ERLAUBT`, weil der Vergleich gegen den Stand vor dem Umbau läuft.
- Punkt 3 kostet mit jeder Funktion mehr: Die Listen werden länger, und eine erlaubte Abweichung, die wieder verschwindet, macht den Test rot.

Gemessen mit `git show --numstat` je Commit; Funktions-Commits vor dem Umbau ausgewählt nach Issue-Bezug oder Stufe im Titel und mindestens einer Produktivdatei.

---

## 4. Messungen

| Messung | Befehl / Methode | Ergebnis |
|---|---|---|
| Testreihe | `NODE_V8_COVERAGE=… npm test` im Arbeitsbaum von `60a8eb8` | 1229 OK, 0 FAIL, 212 s |
| Abdeckung | `abschlussreview-abdeckung.js` | 1112/1167 = 95,3 %; niedrigste: `core/clock.js` 80,0 %, `modules/raid` 81,8 %, `modules/topics` 87,1 %, `modules/uboat` 87,2 % |
| Prüfungen ohne Serverstart | Testdateien ohne `require`/`spawn` von `server.js` | 577/1229 = 46,9 % |
| Abhängigkeiten | dependency-cruiser 17, Regeln wie im Review | 0 Verstöße, 58 Dateien, 91 Kanten |
| Fehlertoleranz | `abschlussreview-fehlertoleranz.js`, Modulliste um `clients` ergänzt | 28/28 „Server lebt, anderes Modul arbeitet“, alle Logzeilen mit Modulname |
| Module weglassen | je Modul `moduleHost.add(…)` entfernt, Start mit Attrappen; Gegenprobe ohne Änderung startet | 14/14 Abbruch beim Laden |
| `ctx`-Breite | Schlüssel je `create…Module({…})` in `server.js`, gleiches Zählverfahren für beide Stände | siehe Z6 |
| Haken | `grep -lE "^\s{4}<haken>(:\|\()" modules/*/index.js` | unverändert bis auf `routes` 13 und `overview` 4 (neu `clients`; `kartei` von Hand gezählt, Kurzschreibweise) |
| Sicherheit | `npm audit` | 0 Schwachstellen |
| CI | `gh api …/actions/runs?branch=main` | `60a8eb8`, `9fb2aff`, `d95adf0`: success |

Nicht wiederholt:
- **Eigener Vertragsvergleich gegen `5e44516`:** Die neuen Funktionen erzeugen gewollte Abweichungen, der Vergleich trennt sie nicht von ungewollten. Für B1 gilt der Vergleich nach dem Fix vom 04.12. (`counters.raids` wie vorher) und `core-test` E5/E6.
- **Ressourcen (Z12), Probe „hello“, Parallel-Merge, Fehler-Übung:** am Code der Module nichts geändert, was das Ergebnis verschieben würde. Die echten Funktionen in Abschnitt 3 ersetzen die Probe.

---

## 5. Empfehlung

Reihenfolge nach Nutzen je Aufwand. Alle Punkte ändern nichts für Widgets und Home Assistant.

1. **Vergleichsbasis auf 1.3.0 setzen.** Vertrags- und Golden-Test vergleichen dann mit dem letzten Release statt mit `5e44516`, `ERLAUBT` beginnt leer. Der Zweck des Vergleichs mit dem alten Stand, den Umbau abzusichern, ist mit dem Release erfüllt. Klein, sofort wirksam, stoppt das Wachsen der Listen.
2. **Benanntes Einhängen abbauen** (Review, Abschnitt 9, V1): Module hängen sich in Anmeldereihenfolge selbst ein. Voraussetzung, damit Module weglassbar werden (Z13) und neue Module keine Einhäng-Zeile brauchen. Am besten mit Punkt 1 zusammen, weil die Vergleichstests die Reihenfolge festhalten.
3. **Modultests nach dem Muster von `test/clients-test.js`:** Modul mit Stub-`ctx` und eigener Express-App, ohne Gesamtserver. Ein Test je Modul (Z7).
4. **Kategorie, Chat-Abo, `/api/deck`, Startanzeige** aus `server.js` in Kern oder Module (Z3).
5. **`start()`/`stop()`** für SSE-Pings und den Statistik-Takt (Z14).

Damit die Nacharbeit nicht liegen bleibt: als eigenes Issue anlegen und in die Reihenfolge des Fahrplans aufnehmen. Beides nur nach Freigabe durch den Nutzer; `docs/FAHRPLAN.md` erst nach Bestätigung des Wortlauts.

Kleinigkeit: `docs/OFFEN.md:42` auf 728 Zeilen korrigieren oder ohne Zahl formulieren.

---

## 6. Nicht verifiziert

- Im echten Stream: Statistik ab Streamstart, eingehender Raid in der Statistik, Bericht nach ausgehendem Raid (#104). Erst damit ist B1 auch real bestätigt.
- Windows und `AuthServer.cmd`, `authserver-test`.
- Ressourcen im echten Betrieb.
- Ob die schnellere Folge von Funktionen seit dem Release (vier in drei Tagen) am Umbau liegt: nicht messbar, deshalb nicht als Ergebnis gewertet.
