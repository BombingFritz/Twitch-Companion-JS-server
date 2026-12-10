# Nachmessung der Modularisierung nach ADR 0027

| | |
|---|---|
| Bezug | [Abschlussreview vom 04.12.2026](abschlussreview-adr-0027.md), [Nachprüfung vom 07.12.2026](nachpruefung-adr-0027.md), Nacharbeit [#157](https://github.com/BombingFritz/Twitch-Companion-JS-server/issues/157) |
| Gemessener Stand | `main` `ce60597` (Merge von PR #175), 11.12.2026 |
| Seit der Nachprüfung | #157 Schritt 1a–1d (#158–#161), Schritt 2 Modultests (#162, #164–#167), Z3 neu gefasst (#168), Schritt 3 (#169, #171, #172), Doku (#173), Schritt 4 (#174) und dessen Korrektur (#175); dazu #163 |
| Art | Dieselben Messungen mit denselben Skripten aus `docs/archiv/`. Nur gelesen und gemessen. Die Probe mit einem Wegwerf-Modul ist danach wieder entfernt worden (Arbeitsbaum sauber). |
| Umgebung | **Windows 11 des Nutzers**, Node 24, lokal. Die beiden früheren Messungen liefen in einem Linux-Container; Zeiten sind deshalb nicht direkt vergleichbar. Kein Twitch, kein Home Assistant. |

---

## 1. Kurzantwort

**Von 16 Zielen sind jetzt 13 erfüllt und 3 teilweise; keines ist mehr nicht erfüllt.** Am 07.12. waren es 9 erfüllt, 3 teilweise und 4 nicht erfüllt.

| Neu erfüllt | Woran gemessen |
|---|---|
| Z3 `server.js` nur Zusammensetzung | Fassung vom 10.12.2026 (#168): keine eigene Funktion, Route oder Empfänger, kein aufbewahrtes Modul. Architekturtest R13 grün; 460 Zeilen (07.12.: 728) |
| Z7 Mehr Prüfungen ohne Serverstart | 55,5 % (816/1471); 07.12.: 46,9 %. Jedes Modul hat einen Test ohne Gesamtserver |
| Z13 Module optional | Alle **12 von 12** Zusatzmodulen lassen sich einzeln weglassen, der Server startet und antwortet; 07.12.: 0 von 14 |
| Z14 `start()`/`stop()` | Jeder Dauer-Takt beginnt in einem `start()`; `lebenszyklus-test` prüft, dass der Prozess nach `stop()` von selbst endet |

**Teilweise:**
- **Z2 Neue Funktion berührt nur ihr Modul:** gilt im Code. Die zentralen Vergleichsdateien bleiben nur unberührt, solange das neue Modul keinen Schalter, keine Chat-Funktion, kein `/status`-Feld, keine Startzeile und keinen Kategorie-Hinweis anmeldet (Abschnitt 3).
- **Z6 `ctx` je Modul etwa ≤ 8:** 10 von 15 Modulen. Unverändert zu groß: Webkonsole 14, Wette/Abstimmung 12, Chat-Brücke 10, Kartei 10, Statistik 9.
- **Z8 Wenig Änderungen an `server.js` je Funktion:** Funktionen in bestehenden Modulen ändern `server.js` nicht mehr. Ein neues Modul braucht dort weiter seine Anmeldung, das ist seit #168 gewollt (Regel 3). Ganz verschwindet das erst mit Modulen, die sich selbst anmelden (Schwelle 300 Zeilen, #170).

**Neu seit dem 07.12.:** Ein Fehler kam im Betrieb durch. Seit #174 stürzte der Neustart aus der Webkonsole ab. Der Nutzer hat das noch am selben Tag im Offline-Test gefunden, #175 behebt es, und Tests mit offenem Live-Log halten es fest (`docs/BUGS.md`, 10.12.2026). Real bestätigt ist die Behebung noch nicht (Abschnitt 6).

---

## 2. Ziele: 04.12., 07.12. und heute

| # | Ziel | 04.12. | 07.12. | 11.12.2026 (`ce60597`) | Status |
|---|---|---|---|---|---|
| Z1 | Verhalten unverändert, außer vereinbarten Änderungen | teilweise (B1) | erfüllt | Vertragstest und Golden Master in allen PRs von #157 ohne ungewollte Abweichung; gewollte Änderungen je PR neu aufgenommen. Ausnahme: Absturz beim Neustart (#174), behoben mit #175. Im Stream noch nicht bestätigt (#104) | **erfüllt** |
| Z2 | Neue Funktion berührt nur ihr Modul | teilweise | teilweise | Code: ja. Tests: nur bei Modulen ohne die fünf genannten Haken (Abschnitt 3) | **teilweise** (besser) |
| Z3 | `server.js` nur Zusammensetzung (seit 10.12.: drei Regeln statt „unter 200 Zeilen“) | 715 | 728 | R13 grün; 460 Zeilen, davon 165 Anmeldung der Module (R14, Schwelle 300) | **erfüllt** |
| Z4 | Kein veränderlicher Zustand oben in `server.js` | 0 | 0 | 0 `let`, 0 `function` | **erfüllt** |
| Z5 | Keine verbotenen Abhängigkeiten und Zyklen | 0 | 0 | Architekturtest R2, R3 grün; 56 Produktivdateien, 76 lokale `require` (eigene Zählung, nicht dependency-cruiser) | **erfüllt** |
| Z6 | `ctx` je Modul etwa ≤ 8 | 8 von 13 | 9 von 14 | 10 von 15 (neu: `deck` 3; `clients` jetzt 5) | **teilweise** |
| Z7 | Deutlich mehr Prüfungen ohne Serverstart | 46,0 % | 46,9 % | 55,5 % (816/1471) | **erfüllt** |
| Z8 | Wenig Änderungen an `server.js` je Funktion | nicht messbar | 3 von 4 | Funktionen in bestehenden Modulen: 0 Zeilen (#163, vorher schon #92). Neues Modul: 6 Zeilen Anmeldung (Probe) | **teilweise** |
| Z9 | Laufzeitdateien atomar | 0 Ausnahmen | 0 | 0 (R6, R7) | **erfüllt** |
| Z10 | Fehler eines Moduls isoliert | 26/26 | 28/28 | 30/30 (15 Module, je sync und async), alle Logzeilen mit Modulname | **erfüllt** |
| Z11 | Testreihe nicht langsamer, nicht weniger Prüfungen | 1192, 222 s | 1229, 212 s | 1471 OK, 0 FAIL, 229 s mit Abdeckungsmessung (anderer Rechner, siehe oben) | **erfüllt** |
| Z12 | Ressourcen gleich | erfüllt | nicht neu gemessen | nicht neu gemessen; geändert hat sich nur die Zahl der Takte (ein Lebenszeichen je Modul statt je Verbindung) | **erfüllt** (Stand 04.12.) |
| Z13 | Module optional | 0 von 13 | 0 von 14 | 12 von 12 Zusatzmodulen; auch ohne ein Basismodul startet der Server, dann fehlen dessen Endpunkte | **erfüllt** |
| Z14 | `start()`/`stop()` für Timer und Verbindungen | nur stats, uboat | dazu `core/clock.js` | alle Dauer-Takte in `start()`; SSE-Lebenszeichen von 4 Modulen, Statistik-Takt; `lebenszyklus-test` | **erfüllt** |
| Z15 | Doku passt zum Code | teilweise | erfüllt | README, AGENTS.md, Specs nachgezogen (#173). Offen: Inventur von `docs/OFFEN.md`, `docs/FAHRPLAN.md` ungeprüft | **erfüllt** |
| Z16 | Abdeckung nicht schlechter | 95,1 % | 95,3 % | 96,7 % (1176/1216 Funktionen, 56 Dateien) | **erfüllt** |

---

## 3. Probe: ein neues Modul

Wie am 09.12. (#161) ein Wegwerf-Modul `probe` angelegt, diesmal mit fast allen Haken: Endpunkt, Konsolen- und Chat-Befehl, EventSub-Abo und -Empfänger, internes Ereignis, Teil der Übersicht, dazu Schalter, Chat-Funktion, `/status`-Feld, Startzeile und Kategorie-Hinweis. Eigene `vertrag.json` und eigener Modultest.

| Geändert | Dateien |
|---|---|
| neu | `modules/probe/index.js`, `modules/probe/vertrag.json`, `test/module/probe-test.js` |
| `server.js` | 6 Zeilen: `require` und Anmeldeblock |
| `test/run-all.js` | nein (Modultests laufen von selbst mit) |
| Architekturtest, Modulvertrag, Modultest, `keepalive-test`, `admin-test module` | grün ohne Änderung |
| **Vertragstest, Golden Master** | **rot**: neue Startzeile, geänderte Kategorie-Zeile, `modules.probe` in `/status`, Übersicht und Antworten der Modul-Schalter, neuer Eintrag in `chat_senders`, Logzeile `[Bot] probe …`, `/status`-Feld `probe_follows` |

Gegenprobe: dasselbe Modul ohne Schalter, Chat-Funktion, `/status`-Feld, Startzeile und Kategorie-Hinweis → Vertragstest und Golden Master grün, keine zentrale Datei geändert.

Einordnung:
- Die Toleranz aus Schritt 1c deckt Hilfe, Abos, Zeilen nach dem Welcome und Felder der Übersicht ab. Die Haken `switchable`, `chatFeatures` und `statusFields` gab es damals schon. `startLines` und `categoryNote` kamen mit Schritt 3 dazu, ohne dass die Toleranz nachgezogen wurde.
- Von den 15 Modulen nutzen 4 einen Schalter, 7 eine Chat-Funktion und 5 `statusFields`. Ein neues Modul trifft also wahrscheinlich mindestens einen davon. Dann muss es `test/vertrag/basis.json` bzw. `golden-basis.json` im eigenen PR neu aufnehmen. Eine Liste erlaubter Abweichungen wächst dabei nicht mehr (`ERLAUBT` ist in beiden Tests leer), aber die zentralen Dateien ändern sich doch.

---

## 4. Messungen

| Messung | Befehl / Methode | Ergebnis |
|---|---|---|
| Testreihe | `NODE_V8_COVERAGE=… npm test` auf `ce60597` | 1471 OK, 0 FAIL, 229 s |
| Abdeckung | `abschlussreview-abdeckung.js` | 1176/1216 = 96,7 %. Am niedrigsten: `core/clock.js` 80,0 %, `lib/twitch-api.js` 83,9 %, `lib/topics.js` 86,2 %, `core/effects.js` und `core/start.js` je 87,5 % |
| Prüfungen ohne Serverstart | Testdateien ohne `require`/`spawn` von `server.js` (gleiche Regel wie am 07.12.) | 816/1471 = 55,5 % |
| Fehlertoleranz | `abschlussreview-fehlertoleranz.js`, Modulliste um `deck` ergänzt | 30/30 „Server lebt, anderes Modul arbeitet“, alle Logzeilen mit Modulname |
| Module weglassen | `nachmessung-weglassen.js` (neu): je Anmeldeblock eine Kopie von `server.js` ohne ihn, Start mit Attrappen, `/status`, Übersicht, Chat-Brücke; Gegenprobe mit allen Modulen | 12/12 Zusatzmodule: startet, `/status` 200, keine Fehlerzeile. Ohne `admin`: `/status` 404, ohne `chat-bridge`: deren Endpunkt 404, sonst gleich |
| Architektur | `architektur-test` | R2, R3, R6, R7, R13, R14 grün; Anmeldung 165 Zeilen |
| `ctx`-Breite | Schlüssel je `create…Module({…})` in `server.js` | siehe Z6 |
| Takte | `setInterval` in Kern und Modulen | 5 Stellen, alle in einem `start()`: `core/auth.js`, `core/clock.js`, `core/stats.js`, `modules/stats` (Zuschauerzahl), `lib/uboat-crew.js` (über `modules/uboat`); Lebenszeichen über `lib/sse.js` |
| Erlaubte Abweichungen | `ERLAUBT` in Vertragstest und Golden Master | beide leer (07.12.: 8 bzw. 7) |
| Sicherheit | `npm audit` | 0 Schwachstellen |
| CI | letzte 6 Läufe auf `main` | alle grün |

Nicht wiederholt:
- **Ressourcen (Z12):** Mit Attrappen ist der Unterschied zu klein, um ihn auf einem anderen Rechner sinnvoll mit dem 04.12. zu vergleichen.
- **dependency-cruiser:** nicht installiert. Der Architekturtest prüft dieselben Regeln.
- **Eigener Vertragsvergleich gegen `5e44516`:** seit 1a ersetzt durch Vertragstest und Golden Master gegen den heutigen Stand.

---

## 5. Empfehlung

1. **Vergleichstests: die übrigen Haken hinnehmen** (Z2, Z8).
   - Schalter, Chat-Funktionen, `/status`-Felder und Startzeilen, die ein Modul in seiner `vertrag.json` anmeldet, sollen Vertragstest und Golden Master hinnehmen, wie seit #161 schon Hilfe, Abos und Felder der Übersicht.
   - Für den Kategorie-Hinweis vergleicht der Golden Master die Zeile ohne die Hinweise der Module; die Hinweise prüfen die Modultests.
   - Klein und im Rahmen von #157.
2. **#157 danach schließen.** Alle Schritte sind umgesetzt, die Zahlen haben sich bewegt.
3. **`ctx`-Breite (Z6)** nicht eigens angehen. Die Webkonsole sammelt bewusst Beiträge aus Kern und Modulen ein. Bei Wette und Abstimmung lohnt ein Blick, wenn das Modul das nächste Mal wächst. Die Frage hängt mit #170 zusammen (Modul-Schnittstelle).
4. **#170** wie vereinbart bei der Schwelle von 300 Zeilen oder bei P3.

---

## 6. Nicht verifiziert

- **Neustart und Beenden aus der Webkonsole nach #175** im echten Betrieb: Widgets und Live-Log verbinden sich wieder neu.
- **Im echten Stream (#104):** Statistik ab Streamstart, eingehender Raid in der Statistik, Bericht nach ausgehendem Raid.
- **Ressourcen im echten Betrieb.**
- **Vergleichbarkeit der Testdauer:** Die Messungen liefen auf verschiedenen Rechnern.
