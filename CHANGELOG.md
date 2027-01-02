# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach [Semantic Versioning](https://semver.org/lang/de/). Version 1.0 fasst alles bis zum 05.11.2026 zusammen (exakte Zeitpunkte einzelner älterer Änderungen sind nicht belegt; Reihenfolge nach Doku-Stand 09.09.2026, 18.09.2026 und Code). Ab 1.0 erhält jede Version einen Git-Tag (`1.0`, `1.1`, `1.1.1`, …) und ein GitHub-Release.

## [Unreleased]

### Fixed
- Ein Schreibfehler bei `events.json`, z. B. weil OneDrive die Datei sperrt, beendet den Server nicht mehr (Issue #237, Punkt 1). Er steht einmal im Fehlerprotokoll, die Einträge bleiben im Arbeitsspeicher, und der Server versucht es nach 30 s erneut. Auch Beenden und Neustart aus der Webkonsole scheitern daran nicht mehr.
- Stream-Kartei: Versenkungen ohne Schiffsart (Issue #227). Die Art kommt jetzt aus dem Bauplan des versenkten Schiffs statt aus den Leistungen der Crew. In der U-68-Kampagne hatten 24 von 37 Versenkungen keine Art; gleiche Schiffsnamen in mehreren Feindfahrten bekamen dieselbe. Das Einlesen eines Spielstands dauert dadurch etwa 0,1 s länger.
- Stream-Kartei: Die aktiven UBOAT-Mods fehlten, sobald eine lokale Mod einen anderen Namen als ihre ID hatte (Issue #215). Die Liste wird jetzt wieder gelesen.

### Added
- `$privat` wirkt genau wie `!privat`, auch mit gemeinsamer Abklingzeit (Issue #242, Spec `privat.md`). Die Antwort im Chat nennt die Schreibweise, die der Zuschauer benutzt hat. Die Chat-Brücke gibt `$privat` nicht mehr an Verbraucher weiter.
- Log je Stream (Issue #238, Spec `statistik.md`): Der Server legt sein vollständiges Log als `stream_reports/<ID>.log` neben den Bericht. Während des Streams schreibt er lokal außerhalb des Projektordners mit, auch über einen Neustart hinweg. Nach 3 Monaten löscht er das Log, der Bericht bleibt. Bei `!privat` steht dort „Anonymer Zuschauer“ statt des Namens, auch rückwirkend, und die Texte der eigenen `!BdU`-Fragen entfallen.
- Stream-Kartei: Beschreibungen der Fähigkeiten und Charakterzüge aus dem Spiel, `skillDescriptions` und `traitDescriptions` in `uboat/crew.json` (Issue #225, Spec `stream-kartei.md`).
- Stream-Kartei: `modsSavedAt` in `uboat/crew.json` nennt den Spielstand, aus dem die Mod-Liste stammt (Issue #215, Spec `stream-kartei.md`, „Aktive Mods“). Gibt ein Spielstand keine sichere Liste her, gilt die letzte sicher gelesene derselben Kampagne; Log und `uboat show` nennen den Grund.

### Changed
- **Breaking Change für ältere Widgets:** `/token` gibt den Twitch-Token standardmäßig nicht mehr aus (Issue #57, ADR 0029, Spec `token-ausgabe.md`). Antwort: 403 mit `code: "token_disabled"`, dazu eine Warnung im Log je Herkunft und Widget.
  - **Betroffen:** das Wetten-Widget bis 0.8.4, es startet ohne Token nicht. Vor dem Update auf 0.8.5 oder neuer bringen. SpargelPoll und CoinFlip holen den Token nur an älteren Servern.
  - **Notschalter:** Webkonsole, Reiter „Einstellungen“, Karte „Token-Ausgabe an Widgets“. Wirkt sofort, auch im Stream, und bleibt nach einem Neustart erhalten (`token_output.json`). Eingeschaltet warnt die Startanzeige, und `/token` antwortet wie bisher.
  - **Neu für die Webkonsole:** `POST /api/admin/token-output`, Feld `token_output` in `/api/admin/overview`.
- Wer `!privat` nutzt, heißt überall „Anonymer Zuschauer“ statt „anonymer Schlaumeier“ (Nutzer, 31.12.2026: das alte Wort kann abwertend klingen; ADR 0022, Nachtrag). Betrifft Statistik, Berichte, `/api/stream/lucky`, die Antwort auf `!privat` und die Ergebniszeile der Wette („ein anonymer Zuschauer“). Schon gespeicherte Einträge werden nicht umgeschrieben. Wetten-Widget, CoinFlip und RimWorld-Mod haben eigene Texte.

### Documentation
- `/token` hat jetzt eine Spec (`docs/specs/token-ausgabe.md`). Neue Widgets verwenden `/token` nicht mehr.
- UBOAT: Die Spieltexte fehlen, solange das Spiel geschlossen ist, weil die Mod „Auto Clearing Cache“ sie nach jedem Spielende löscht (Spec `uboat-personalakte.md`, `modules/uboat/AGENTS.md`). Bisher hieß es, das Spiel lösche sie beim Start.
- Entwurf `docs/specs/uboat-seesack.md` für `!SeeSack` (Issue #226): Aussehens-Felder im Spielstand, Optionen in den Spieldaten, Entscheidungen des Nutzers, Entwurf für Katalog, Code, Chat und Spiel-Mod. Noch nicht umgesetzt.
- Abgleich mit dem Repository der Home-Assistant-Konfiguration (`HomeAssistant-Hasi-`, Stand 21.12.2026): Antwort von Home Assistant auf Webhooks und was als lokales Netz gilt (`effekt-queue.md`), `count` und `meta.giftCount` bei `gift` (`ARCHITEKTUR.md`), welche Typen die Automation auswertet (`VERBRAUCHER.md`), Gerät und offene Punkte der Anbindung (`KONTEXT.md`), wo Home Assistant Zuschauernamen speichert (`DATENKATALOG.md`), `/api/homeassistant/events` wird von Home Assistant nicht genutzt (`event-log.md`).

## [1.4.0] – 2026-12-17

**Nacharbeit zum Umbau nach ADR 0027:** Die Module sind unabhängig voneinander, `server.js` setzt nur noch zusammen, und jedes Modul hat einen eigenen Test. Neu sind Meldungen der Widgets ins Server-Log, die Messung des Uhrversatzes und die Kennung der Widgets mit Version.
- **Für Verbraucher:** Es kommt nur etwas hinzu: `POST /api/widget/log`, `GET /api/widget/settings`, `clockOffsetMs` und `clockOffsetAt` bei Wette und Abstimmung, `version` in `GET /status`. Endpunkte, Felder, Chat-Texte und Home-Assistant-Payloads bleiben sonst gleich.
- **Geprüft:** CI unter Linux und Windows. Neustart und Beenden aus der Webkonsole real am 11.12.2026. Stream am 15./16.12.2026 mit drei Neustarts im laufenden Stream, ohne Befund (#56, #104).
- **Bekannt, nicht in diesem Release behoben:** Die Stream-Kartei nennt die UBOAT-Mods nicht mehr (#215). Ein Sub ohne Chat-Ankündigung bekommt weder Effekt noch Zählung (ADR 0008, Nachtrag).

### Update von 1.3.0
- **Node.js 24 oder neuer** ist jetzt Voraussetzung (bisher 18). Vor dem Update `node -v` prüfen.
- Tag `1.4.0` holen, `npm ci`, Server neu starten. Keine Änderung an `.env`, keine neue Anmeldung bei Twitch.
- Zurück auf 1.3.0: Tag `1.3.0` holen, `npm ci`, Server neu starten. Die Laufzeitdateien passen zu beiden Ständen; `widget_debug.json` liest 1.3.0 nicht und lässt sie liegen.

### Added
- Meldungen der Widgets ins Server-Log (Issue #100, Spec `widget-meldungen.md`):
  - **`POST /api/widget/log`:** Fehler, Warnungen und Hinweise erscheinen als `[Widget <name>] …` in Konsole und Live-Log, Fehler auch im Fehlerprotokoll. Höchstens 20 je Widget und Minute, Secrets werden entfernt.
  - **Debug-Schalter je Widget:** im Reiter „Einstellungen“ und mit `widgets debug <name|alle> on|off`; Widgets lesen ihn über `GET /api/widget/settings`.
  - **Konsole:** `widgets show`.
- Zeitversatz der PC-Uhr gegenüber Twitch (Issue #77, Spec `wetten-abstimmungen.md`):
  - **Messung** an der Twitch-Zeit der EventSub-Nachrichten: beim Start mit der ersten Nachricht, danach alle 10 min.
  - **Für die Widgets:** `clockOffsetMs` und `clockOffsetAt` in `/api/twitch/prediction/current` und `/api/twitch/poll/current`. Positiv heißt: Die PC-Uhr geht nach.
  - **Hinweise:** über 3 s eine Fehlerzeile, über 20 s eine deutliche Warnung, je einmal je Serverlauf. Die Webkonsole zeigt den Versatz in der Karte Twitch.
  - **Konsole:** `clock show`, `clock sync`.
- Widgets und Plugins melden Name und Version (Issue #70, Spec `verbraucher-kennung.md`, Schritt 1):
  - **Angabe:** freiwillige Abfrageparameter `client` und `client_version` an jeder Anfrage. Ohne Angabe ändert sich nichts.
  - **Webkonsole:** Die Leiste „Widgets und Plugins“ zeigt je Widget ein Licht und die Version. Gelb heißt: seit einer Minute still.
  - **`GET /status`** nennt die Serverversion im Feld `version`.

### Changed
- **Nacharbeit zum Umbau nach ADR 0027** (Issue #157): Module sind unabhängig voneinander, `server.js` setzt nur noch zusammen. 14 von 16 Zielen erfüllt (Nachmessung `docs/archiv/nachmessung-adr-0027.md`). Für Widgets, Stream-Deck-Plugin und Home Assistant bleiben Endpunkte, Felder, Texte und Payloads gleich; Vertragstest und Golden Master ohne Abweichung.
  - **Einhängen und Rollen:** Module hängen sich in der Reihenfolge ihrer Anmeldung selbst ein, ohne Modulnamen in `server.js`. Basismodule (Chat-Brücke, Name und Version der Verbraucher, Webkonsole) sind immer geladen und nicht abschaltbar, Zusatzmodule lassen sich weglassen. Neuer Haken `middleware` für Module, die bei allen Anfragen mithören. Die Hilfe der Konsole nennt die Befehle in anderer Reihenfolge.
  - **`server.js` nur Zusammensetzung** (Ziel Z3, vom Nutzer neu gefasst, Nachtrag in ADR 0027): Start und Startanzeige in `core/start.js` (Zeilen der Module über den Haken `startLines`), Twitch-Kategorie und Chat-Abo in `core/channel.js` (Hinweis des UBOAT-Moduls über den Haken `categoryNote`), `GET /api/deck` als Zusatzmodul `modules/deck/`, Host-Adressen und weitere Konstanten in `core/config.js`, der Empfänger der `!privat`-Namen in `core/privacy-names.js`. `server.js` hat 458 statt 734 Zeilen.
  - **Takte und Verbindungen nur zwischen `start()` und `stop()`** (Ziel Z14): Die Lebenszeichen von Intro-Topics, BdU-Chat, Chat-Brücke und Live-Log laufen als ein Takt je Modul (`lib/sse.js`), der Statistik-Takt startet mit dem Server. Beim Beenden und Neustart aus der Webkonsole schließt der Server die offenen Verbindungen. **Für Widgets:** Ein Lebenszeichen kommt weiter alle 30 s, jetzt für alle Verbindungen gleichzeitig statt je Verbindung ab dem Verbinden.
- Event-Log (Issue #179): Die letzten Effekte liegen im Arbeitsspeicher. `events.json` wird nur beim Start gelesen und gebündelt geschrieben, höchstens alle 30 s (`EVENTLOG_SAVE_INTERVAL_MS`) und beim Beenden oder Neustart über die Webkonsole. Bisher las und schrieb der Server die Datei bei jedem Effekt, und die Übersicht der Webkonsole las sie alle 5 s (Projektordner in der Cloud). Bei Absturz oder geschlossenem Konsolenfenster fehlen in der Datei höchstens die Einträge der letzten 30 s.
- UBOAT-Spielstände einlesen (Issue #92):
  - **Rückfall beim Start:** Ist der neueste Spielstand nicht lesbar, gilt der nächstältere, bis ein neuer lesbarer kommt. Bisher hatte `!soldbuch` dann bis zum nächsten Autosave keine Daten.
  - **Höchstens alle 3 min:** Neue Spielstände liest der Server frühestens 3 min nach dem letzten Einlesen. Start und `uboat reload` bleiben sofort.
  - **Prüfung nach dem Lesen:** Ändert sich die Datei währenddessen, wird der halbe Stand verworfen und später neu gelesen, ohne Fehlermeldung.
  - **Messung:** Jedes Einlesen schreibt Dauer, Dateigröße und Rechenzeit ins Log, `uboat show` zeigt den letzten Wert. Im Stream blockiert es 1,25–1,45 s; ein eigener Thread ist nicht nötig (Entscheidung des Nutzers, 16.12.2026).
- `engines` in `package.json` von `node >=18` auf `>=24`: geprüft wird nur Node 24, Node 18 wird nicht mehr gepflegt. README angepasst.
- CI: zweiter Job unter Windows (`windows-latest`, Node 24) mit `npm ci`, `npm run check` und der vollen Testreihe. Damit prüft die CI auch `AuthServer.cmd` (Neustart über Exit 75, Beenden), das unter Linux übersprungen wird, und findet Fehler, die nur unter Windows auftreten. Der eigene Lauf am Streaming-PC vor jedem Release entfällt (`docs/RELEASE.md`).
- Lizenz (Issue #182): Der Server steht jetzt ausdrücklich unter der PolyForm Perimeter License 1.0.1 (`LICENSE.md`, Text unverändert, darüber die Zeile `Required Notice: Copyright BombingFritz …`). `package.json` und `package-lock.json` nennen `SEE LICENSE IN LICENSE.md` statt `ISC`, weil es für Perimeter keinen SPDX-Namen gibt. README mit Abschnitt „Lizenz“.

### Fixed
- Abstimmung und Wette (Issue #178): Ein verspätetes älteres `progress` oder eine nachhinkende Kontrollabfrage überschreibt keinen neueren Zwischenstand mehr. Bei derselben Abstimmung bzw. Wette und demselben Status wird ein Stand mit weniger Stimmen bzw. Kanalpunkten insgesamt verworfen; das Log meldet es einmal je Abstimmung bzw. Wette. `lib/live-state.js` (`progressOf`, `onStale`), Spec `wetten-abstimmungen.md`, Tests `poll-test` R1–R6, `prediction-test` R1–R3, Modultest P8b, Eintrag in `docs/BUGS.md`.
- Neustart und Beenden aus der Webkonsole stürzten seit #174 ab („write after end“, Exit 1 statt 75), weil das HTTP-Protokoll an die eben beendete Live-Log-Verbindung schrieb. Ereignisströme schreiben jetzt nur noch auf offene Verbindungen (`writeSse` in `lib/sse.js`: Live-Log, Topics, Chat-Brücke, BdU); der BdU-Chat nimmt nach `stop()` keine Anfragen mehr an. Tests `admin-test server-beenden` D15 und `server-neustart` E7 mit offenem Live-Log, `lebenszyklus-test` mit echtem Live-Log. Eintrag in `docs/BUGS.md`. Der Fehler kam in keinem Release vor.
- Stream-Kartei: Ist der Stand nach einem Neustart schon so auf der Website, steht das jetzt im Log („Stand unverändert gegenüber der Website – nichts hochgeladen“). Bisher endete „RimWorld-Stand angenommen … Veröffentlichung jetzt“ ohne weitere Zeile. Test T1b.
- Konsolenhilfe: `effects mode` und `help` stehen in derselben Spalte wie die übrigen Befehle.
- CHANGELOG: Vergleichslink für 1.3.0 ergänzt.

### Documentation
- Datenschutz (Issue #58): Die Felddiskussion ist entschieden, festgehalten in ADR 0028 und `docs/DATENKATALOG.md`. Personendaten bleiben, solange der Zuschauer in den letzten 18 Monaten aktiv war, danach werden sie als `archivierterNutzer<Nummer>` anonymisiert. `!privat` hält den Zuschauer künftig aus allen gespeicherten Daten und Statistiken, Alerts und der Payload an Home Assistant bleiben. Das Fehlerprotokoll behält Einträge 30 Tage. Noch nichts davon ist umgesetzt; der Server arbeitet wie bisher. Umsetzung in #205 (Aktivität und Archivierung), #206 (`!privat` in allen Daten), #207 (alles anonymisieren), #208 (Fehlerprotokoll). ADR 0022 hat einen Nachtrag.
- Neue Spec `privat.md` für `!privat` und `GET /api/privacy/optouts`, aus ADR 0022 und dem Code; bisher gab es für diesen Endpunkt keine Spec.
- Release-Checkliste (Issue #203): `docs/RELEASE.md` sagt, wie jeder Punkt geprüft wird (Tests, Testpraxis, Abhängigkeiten, Prüfung der Git-Historie auf Secrets und personenbezogene Daten, Doku, CHANGELOG und Version, Aufräumen nach dem Release). Die Issue-Vorlage „Release“ legt je Release ein Issue mit denselben Punkten zum Abhaken an. Die ganze Git-Historie ist einmalig geprüft (15.12.2026, bis `68c38ec`); künftig nur die Commits seit dem letzten Release.
- Doku und Tests: erfundene Namen statt Namen von Zuschauern bzw. ihrer UBOAT-Figuren (Ergebnis der Prüfung P7 aus Issue #203). Ältere Stände der Git-Historie bleiben unverändert.
- `docs/ARCHITEKTUR.md` entschlackt, von 111 KB auf 22 KB. Sie beschreibt nur noch den heutigen Stand (Datenfluss, Aufbau, Kern und Module mit je einer Zeile, Haken, Regeln, Ereigniskatalog, EventSub, Zugriffsschutz, Endpunkte nach Besitzer, Home Assistant, Konfiguration, Tests) und sagt, wo Einzelheiten stehen: Specs, `vertrag.json` je Modul, Datenkatalog, Code. Der vollständige alte Stand liegt in `docs/archiv/ARCHITEKTUR-bis-2026-12-13.md`. Messung vorher und nachher: `docs/archiv/benchmark-a.md`, `benchmark-b.md`.
- Inventur der offenen Punkte (11.12.2026): Alle Punkte aus `docs/OFFEN.md` stehen jetzt als GitHub-Issues (neu #178–#195), geordnet mit den Labels `prio: jetzt`, `prio: bald` und `wartet`. `OFFEN.md` liegt mit einer Zuordnungstabelle unter `docs/archiv/OFFEN-bis-2026-12-11.md`. Spec `bot-account.md`: Grundsatz, dass DerBdu die Channel-Emotes nutzt (Entwurf, #183).
- `SECURITY.md` (Sicherheitslücken privat über GitHub melden, schützenswerte Teile, unterstützte Stände) und `CONTRIBUTING.md` (Anforderungen über die Vorlage „Serveranforderung“, Fehler melden ohne Secrets, Regeln aus `AGENTS.md`, Lizenz der Beiträge), beide in der README verlinkt.
- Doku auf den Stand nach dem Umbau: README mit Abschnitt „Aufbau“ und den Funktionen seit dem 27.11.; AGENTS.md mit der Regel für `server.js` und der Schwelle von 300 Zeilen; Testlisten in den Modulregeln von BdU und UBOAT; sieben Ortsangaben in Specs korrigiert; Widget-Versionen in `KONTEXT.md` und `VERBRAUCHER.md`.
- Beobachtungen aus dem Stream am 15./16.12.2026 in Spec `statistik.md` (Vergleich mit Twitchs Stream-Übersicht) und ADR 0008 (Sub ohne Ankündigung ist bei Twitch ein neues Abonnement).

### Tests
- **Modultests ohne Gesamtserver** (Issue #157, Ziel Z7): `test/modul-hilfe.js` setzt ein Modul allein in den Modul-Host an eine eigene Express-App, mit echtem Twitch-Client und Drosselung über einer HTTP-Attrappe. Jedes Modul hat jetzt einen Test in `test/module/`, `npm test` nimmt jede Datei dort von selbst mit: Chat-Brücke, Raid, Whitelist, Wette und Abstimmung (P1–P21), Sub-Goal (S1–S12), `!privat` (V1–V7), Effekte (E1–E11), Statistik (T1–T12), Intro-Topics (O1–O18), BdU-Chat (B1–B14), Webkonsole (A1–A13), UBOAT-Soldbuch (U1–U16) und Stream-Kartei (K1–K14).
- **Vergleichsdatei je Modul** (Issue #157): `modules/<name>/vertrag.json` hält fest, was ein Modul anmeldet (Routen, Befehle, Abos, Effekttypen, Schalter, Chat-Funktionen, `/status`-Felder, Startzeilen, Kategorie-Hinweise); `test/modulvertrag-test.js` prüft es ohne Server. Vertragstest und Golden Master prüfen nur noch Kern und `server.js` gegen den heutigen Stand (`test/vertrag/basis.json`, `golden-basis.json`) statt gegen den Stand vor dem Umbau. Die Listen der erlaubten Abweichungen sind leer; eine gewollte Änderung nimmt die Vergleichsdatei im selben PR neu auf. Ein neues Modul ändert damit keine zentrale Testdatei mehr (Probe mit einem Wegwerf-Modul, 6 von 6 eingebauten Fehlern erkannt). Der Golden Master vergleicht die Zähler der Twitch-Anfragen nicht mehr, jede Anfrage selbst weiter, und beendet den Server vor dem Lesen der Laufzeitdateien über die Webkonsole.
- **Architekturtest:** R13 (`server.js` ohne eigene Funktion, Route oder Empfänger, kein aufbewahrtes Modul) und R14 (Anmeldung der Module höchstens 300 Zeilen, sonst den Nutzer fragen).
- Neu: `lebenszyklus-test` (nach `stop()` endet der Prozess von selbst), `kanal-test` (C1–C8), `uboat-einlesen-test` (E1–E10), `widget-log-test`, `admin-test uhr`, `kern-dienste-test` K15/K16 (Event-Log).
- `admin-test chat-bruecke` B18: Wer als erste Nachricht `!privat` schreibt, erscheint nicht als aktiver Chatter.
- `modules-test`: Prüfungen des benannten Einhängens (M22, M25, M28) entfallen, M12, M13, M19, M24 und M30 prüfen die Reihenfolge der Anmeldung; M32 prüft die Rollen.

## [1.3.0] – 2026-12-04

**Umbau nach ADR 0027:** Der Server ist in einen Kern (`core/`) und 13 Module (`modules/`) aufgeteilt. Neu ist außerdem die Stream-Kartei für RimWorld (#98).
- **Für Verbraucher unverändert:** Endpunkte, Felder, Chat-Texte und Home-Assistant-Payloads bleiben gleich, neue kommen nur hinzu.
- **Geprüft:** unabhängiges [Abschlussreview](docs/archiv/abschlussreview-adr-0027.md) gegen den Stand vor dem Umbau, Streams am 01. und 02.12.2026.
- **Nach diesen Streams geändert:** Module für Statistik und Webkonsole, Konsole im Kern, UBOAT-Spieltexte, Reihenfolge im EventSub-Verteiler, `ws` 8.23.1.

### Update von 1.2.0
- Tag `1.3.0` holen, `npm ci`, Server neu starten. Keine Änderung an `.env`, keine neue Anmeldung bei Twitch.
- Zurück auf 1.2.0: Tag `1.2.0` holen, `npm ci`, Server neu starten. Die Laufzeitdateien passen zu beiden Ständen.

### Security
- `ws` auf 8.23.1 aktualisiert (GHSA-37g9-w4hg-h9qr). Der Server nutzt `ws` nur für die Verbindung zu Twitch.

### Fixed
- EventSub: Synchrone Empfänger einer Nachricht laufen wieder ohne Unterbrechung, wie vor dem Umbau nach ADR 0027 (Befund B1 des Abschlussreviews).
  - **Bisher:** Der Verteiler in `core/eventsub.js` wartete nach jedem Empfänger, auch nach einem synchronen. Kamen zwei Nachrichten im selben Takt an, geriet die zweite zwischen die Empfänger der ersten. Folge: Ein eingehender Raid fehlte in der Stream-Statistik (`counters.raids`), wenn direkt danach ein ausgehender Raid kam. Betroffen waren nur Ereignistypen mit mehreren Empfängern: `channel.raid`, `channel.chat.message`, `stream.online`, `channel.poll.end`, `channel.prediction.end`.
  - **Jetzt:** Gewartet wird nur auf einen Empfänger, der ein Promise liefert. Eine Warteschlange für ganze Nachrichten gibt es weiterhin nicht (Entscheidung vom 29.11.2026).
  - **Tests:** `core-test` E5 (zwei Nachrichten im selben Takt) und E6 (Warten auf ein Promise bleibt).
- UBOAT-Spieltexte: Das Spiel löscht `Data Sheets\UBOAT - Locales.dat` beim Start und legt die Datei erst beim Speichern wieder an.
  - **Bisher:** Fehlte sie beim Serverstart, blieben die Bezeichnungen für den ganzen Lauf englisch. Die Stream-Kartei hätte sie so veröffentlicht.
  - **Jetzt:** Der Server versucht es bei jedem neuen Spielstand erneut. Solange die Spieltexte fehlen, veröffentlicht die Kartei die UBOAT-Crew nicht. Sind sie zurück, geht es sofort weiter.
- **Stream-Kartei:** Ein ausgelassener Versuch (fehlende Spieltexte, unbekannte `!privat`-Namen) zählt nicht mehr für den Abstand von 10 min.

### Added
- Stream-Kartei Stufe 2: RimWorld (Issue #98, Spec `stream-kartei.md`, „Stufe 2: RimWorld“):
  - **Neuer Endpunkt `POST /api/kartei/rimworld`** (nur lokal): Die RimWorld-Mod liefert den Stand der Kolonie. Der Server antwortet sofort mit `scheduled` oder `unchanged` und veröffentlicht `rimworld/pawns.json` und `rimworld/colony.json` im Zweig `data`.
  - **`!privat`:** Figuren von `!privat`-Zuschauern fehlen, nur über die Twitch-ID (`linkedUserId`, nie veröffentlicht). Beim Einschalten verschwinden sie sofort.
  - **Takt je Spiel:** UBOAT und RimWorld bremsen sich nicht aus. `index.json` behält bei jeder Veröffentlichung den Eintrag des anderen Spiels.
  - **Anzeige:** `kartei show` und die Übersicht (`kartei.rimworld`) zeigen den RimWorld-Stand.
  - **Vertragstest:** prüft die Reihenfolge jetzt auch, wenn Einträge hinzukommen.

### Changed
- Die Konsole ist Teil des Kerns (`core/console.js`, ADR 0027), ohne Änderung der Befehle. `server.js` verdrahtet nur noch Kern und Module.
- Die Webkonsole ist ein Modul (`modules/admin/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens. Damit sind alle Funktionsbereiche aus `server.js` umgezogen:
  - **Im Modul:** Seite, Übersicht, `/status`, Live-Log, Fehlerprotokoll, Modul-Schalter, Absender, Beenden und Neustart.
  - **Im Kern:** Der Schutz von `/api/admin` liegt in `core/http.js` und gilt für alle Module.
  - **Neue Haken `statusFields` und `overviewFields`:** Module liefern ihre Felder für `/status` und die Übersicht selbst. Ein Fehler in einem Modul lässt nur dessen Teil weg; bisher fiel die ganze Übersicht aus.
  - **Tests:** M29, M30. Die Szenarien der Webkonsole warten auf Ergebnisse statt fester Pausen (Z11).
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Die Bedienteile der Statistik sind ein Modul (`modules/stats/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:** Zuschauerzahl (`/api/twitch/stream`), Glückspilz (`/api/stream/lucky`), Statistik und Berichte der Webkonsole, Stream von Hand abschließen, Abos und Empfänger, die die Erfassung steuern.
  - **Unverändert im Kern:** Zähler, Stream-Ablauf und Berichte (`core/stats.js`).
  - **Modul-Host:** Empfänger einzelner Ereignistypen eines Moduls lassen sich an ihrer alten Stelle einhängen (`mountEventSub(…, 'handlers', name, typen)`). So bleibt die Reihenfolge zwischen Statistik, Raid, Chat-Befehlen und Wette gleich.
  - **Tests:** Die Szenarien `statistik`, `zuschauer` und `glueckspilz` warten auf Ergebnisse statt fester Pausen (Z11). Neuer Test M28.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Die Raid-Begrüßung ist ein Modul (`modules/raid/`, ADR 0027, Schritt 4), ohne Änderung der Texte und Logzeilen:
  - **Im Modul:** Warteschlange, Begrüßung, Shoutout nach dem Raid, Raid-Statistik (`raids.json`), `!raidstats`, Abo und Empfänger für eingehende Raids, Chat-Funktionen `raid` und `raidstats`.
  - **Bleibt in `server.js`:** ausgehende Raids (Ende der Stream-Erfassung) bei der Statistik. `server.js` beantwortet keinen Chat-Befehl mehr selbst, `SERVER_CHAT_COMMANDS` ist leer.
  - **Kleine Änderung:** `!raidstats` aus einem fremden Kanal im geteilten Chat (Shared Chat) wird jetzt ignoriert, wie alle Chat-Befehle der Module.
  - **Tests:** `jahr-test` wartet auf Ergebnisse statt fester Pausen (Z11). Der Architekturtest akzeptiert eine leere Liste `SERVER_CHAT_COMMANDS` (T16).
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Die Chat-Brücke ist ein Modul (`modules/chat-bridge/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:** `/api/chat/stream`, `POST /api/chat/send`, `/api/chat/active`, `/api/twitch/channel`, Weiterleitung, aktive Chatter, Meldungen zu `!privat`, Raid und Abstimmung, Chat-Funktionen `rimworld` und `coinflip`.
  - **Weiterleitung und Raid-Meldung** laufen als eigene EventSub-Empfänger vor denen von `server.js`. Ein Fehler darin hält die Chat-Befehle nicht mehr auf.
  - **Tests:** Das Szenario `chat-bruecke` wartet auf Ergebnisse statt fester Pausen (Z11).
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Modul-Host: Die Haken `isQuiet` und `pollPaths` sind zum Haken `quiet` zusammengelegt (ADR 0027, Zwischenprüfung Z9). Welche Abrufe still im HTTP-Protokoll bleiben, ändert sich nicht.
- Effekte sind ein Modul (`modules/effects/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:**
    - Follow-, Sub- und Gift-Effekte samt Abos, Empfängern und Entdoppelung je Nutzer
    - `GET /api/homeassistant/events`, `GET /api/effects/mode`, `POST /api/admin/effects/mode`
    - Konsole `events show`, `effects mode|show`
  - **Neuer Haken `effectTypes`:** Module melden ihre Effekttypen selbst an (Text der Logzeile, „still“). `describeEffect` und `SILENT_EFFECT_TYPES` entfallen in `server.js`; Topics meldet seine stillen Effekte selbst an.
  - **Unverändert:** Bündeln, Warteschlange, Effekt-Modus und Versand an Home Assistant bleiben im Kerndienst (`core/effects.js`). Die Payload `{type, count, meta, timestamp}` ist gleich.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Wette und Abstimmung sind ein Modul (`modules/predictions/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:**
    - Stand aus EventSub mit `GET /api/twitch/prediction/current` und `/api/twitch/poll/current`
    - Ergebniszeilen samt Schaltern (`chat_results.json`, `POST /api/admin/chat/results`, Konsole `results …`)
    - Abstimmung im Auftrag eines Verbrauchers (`POST /api/twitch/poll/start`), Abos und Ausgangsstände
  - **Neue interne Ereignisse:** `poll.result` (Endstand für die Chat-Brücke) und `broadcaster.login` (nach neuer Anmeldung dürfen Abstimmungen wieder starten).
  - **Modul-Host:** Schritte nach dem Welcome lassen sich einzeln an ihrer alten Stelle einhängen. Hilfezeilen ohne Namen kommen zuletzt, damit nichts doppelt erscheint.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Die Stream-Kartei ist ein Modul (`modules/kartei/`, ADR 0027, Schritt 4):
  - **Im Modul:** Veröffentlichung samt Takt, `POST /api/admin/kartei/publish`, Konsole `kartei …`, Teil `kartei` der Übersicht, Startzeile, Schalter und Konstanten.
  - **Neues internes Ereignis `uboat.crew`:** Das UBOAT-Modul meldet damit Crew und Zuordnung nach jedem Spielstand und jeder geänderten Zuordnung. Die Kartei merkt sich den Stand (Entscheidung des Nutzers, 30.11.2026).
  - **Kleine Änderung:** Auch `uboat unmap` stößt jetzt eine Veröffentlichung an. Veröffentlicht wird weiter nur bei geändertem Inhalt und mit 10 min Abstand.
  - **Neuer Kerndienst `core/privacy-names.js`:** Login und Anzeigename der `!privat`-Zuschauer. Kartei und `uboat map` nutzen ihn beide.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- `!privat` ist ein Modul (`modules/privacy/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:** Befehl `!privat` mit Abklingzeit, Anonymisieren von laufendem Stream und Berichten, Antwort im Chat, `GET /api/privacy/optouts` und die Konstanten.
  - **Neues internes Ereignis `privacy.changed`:** Chat-Brücke und Stream-Kartei reagieren darauf in der bisherigen Reihenfolge, statt direkt aufgerufen zu werden.
  - **Liste unverändert:** `privacy_optouts.json` gehört weiter `core/state.js`.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Whitelist ist ein Modul (`modules/whitelist/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:** Shoutout für gelistete Streamer samt Aktivitätsprüfung und Prüfprotokoll, `whitelist.json`, `whitelist_checks.json`, Konsole `whitelist …`, `/api/admin/whitelist…` und die Konstanten.
  - **Kern:** Die Shoutouts der Session liegen in `core/state.js`, `sendShoutout` in `core/chat.js`, weil Raid-Begrüßung und Whitelist beide sie nutzen.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Der Prüftimer der Tokens (Erneuerung vor Ablauf) läuft nur noch zwischen `auth.start()` und `auth.stop()` (ADR 0027, Abschnitt 7). Er startet mit den Modulen nach der Startanzeige und endet beim Beenden oder Neustart aus der Webkonsole. Für den Betrieb ändert sich nichts.
- UBOAT-Soldbuch ist ein Modul (`modules/uboat/`, ADR 0027, Schritt 4), ohne Änderung des Verhaltens:
  - **Im Modul:** `!soldbuch`, `GET /api/uboat/crew`, Konsole `uboat …`, Zuordnungs- und Verlaufsdatei, Konstanten `UBOAT_*`, Schalter und Chat-Funktion `uboat`.
  - **Lebenszyklus:** neue Haken `start()` und `stop()` am Modul-Host. Die Beobachtung des Spielstands beginnt wie bisher nach der Startanzeige und endet jetzt auch beim Beenden oder Neustart aus der Webkonsole.
  - **Übergang:** `/status`, die Kategorie-Logzeile, die Startzeile und die Stream-Kartei in `server.js` lesen über Funktionen des Moduls. Neue Spielstände und Zuordnungen stoßen die Kartei weiter an.
  - **Gemeinsame Logik:** `pruneOldEntries` und `wasRecentlyTriggered` liegen in `lib/recent.js`.
  - **Eigene Regeln für KI-Sessions:** `modules/uboat/AGENTS.md`.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master ohne neue Abweichung.
- Module melden ihren Schalter und ihre Chat-Funktionen selbst an (ADR 0027, Haken `switchable` und `chatFeatures`), ohne Änderung des Verhaltens:
  - **Was wegfällt:** `bdu` und `topics` stehen nicht mehr in `MODULE_NAMES`, `MODULE_OFF_TEXT`, `CHAT_FEATURES`, `CHAT_SENDER_DEFAULTS` und den Log-Präfixen in `server.js`.
  - **Reihenfolge:** `MODULE_ORDER` und `CHAT_FEATURE_ORDER` halten die bisherige Reihenfolge in Konsole, Webkonsole, `modules.json`, `chat_senders.json` und der Startzeile „Bot-Account: …“.
  - **Eigene Regeln für KI-Sessions:** neu `modules/bdu/AGENTS.md` (mit `CLAUDE.md`), wie in ADR 0027, Abschnitt 8, vorgesehen.
- BdU-Chat ist ein Modul (`modules/bdu/`, ADR 0027, Schritt 4, PR #124), ohne Änderung des Verhaltens:
  - **Im Modul:** `!bdu` mit Limits und Funkstille, `GET /api/bdu/stream`, `POST /api/bdu/answer`, Konsole `bdu …`, Konstanten `BDU_*` und der Zustand im Arbeitsspeicher.
  - **An der bisherigen Stelle:** `server.js` hängt Routen, Hilfezeilen, `!bdu` in der Chat-Kette und den Empfänger für `stream.online` mit Namen ein. Dafür kann `moduleHost.handleChat` jetzt auch ein einzelnes Modul aufrufen.
  - **`/status` und Webkonsole:** `bdu_widget_connected` und `bdu_silence_until` bleiben unverändert, die Werte kommen aus dem Modul.
  - **Vergleich mit `5e44516`:** Golden Master gleich. Der Vertragstest zeigt eine erlaubte Abweichung: `POST /api/bdu/answer` steht in der Routenliste jetzt vor `GET /api/privacy/optouts`; die Pfade überschneiden sich nicht.
- Effekte und Statistik sind Kerndienste (ADR 0027, zweiter Nachtrag, Befund Z7), ohne Änderung des Verhaltens:
  - **`core/effects.js`:** Bündeln, Warteschlange mit Mindestabstand, Effekt-Modus (`effect_mode.json`), `events.json` und Versand an Home Assistant. Module bekommen den Dienst als `ctx.effects`.
  - **`core/stats.js`:** Zähler, Stream-Ablauf samt `stream_stats.json` und Berichte. Module bekommen den Dienst als `ctx.stats`.
  - **Konstanten:** Die zugehörigen Konstanten (`EFFECT_*`, `STATS_ENABLED`, `STREAM_*`) liegen in `core/config.js`.
  - **Keine Lambda-Umwege mehr:** Intro-Topics bekommt `effects` und `requireAdminWrite` direkt, Sub-Goal `createSubscription` direkt und statt des ganzen Auth-Dienstes nur den Twitch-Zugriff.
  - **Vergleich mit `5e44516`:** Vertragstest und Golden Master zeigen keine Abweichung. Dateien, Payloads, Logzeilen und Endpunkte sind gleich.
- Härtung des Modul-Hosts (ADR 0027, zweiter Nachtrag, Befunde Z4 und Z5 der Zwischenprüfung). Für die heutigen Module ändert sich nichts.
  - **Einmal einhängen:** Routen und EventSub eines Moduls werden je Phase genau einmal eingehängt. Ein zweites Einhängen oder ein `add()` danach bricht den Start mit klarer Meldung ab, statt ein Modul still doppelt oder gar nicht einzuhängen.
  - **Fehler in Konsolenbefehlen:** Ein Fehler in einem Konsolenbefehl eines Moduls erscheint mit Modulname im Log, auch ein abgelehntes Promise.
  - **Fehler in Routen:** Ein Fehler in einer Route eines Moduls antwortet mit 500 und `{ "error": "Interner Fehler", "module": "<name>" }` ohne Stack und erscheint mit Modulname im Log.

### Tests
- Feste Wartezeiten ersetzt (ADR 0027, Z11, Teil 1): `k9-test`, `bdu-test`, `kartei-test`, `uboat-test`, `topics-test` und `modul-test` warten auf das erwartete Ergebnis statt auf feste Pausen. Das macht sie schneller und robuster auf langsamen Rechnern. Bewusst feste Pausen (Prüfung, dass etwas nicht geschieht) sind kommentiert.
- Feste Wartezeiten ersetzt (ADR 0027, Z11, Teil 2):
  - **`admin-test`:** In den Szenarien `privat`, `subgoal`, `wette`, `abstimmung`, `abstimmung-start`, `http-log` und `ergebnis` wartet der Test auf das Ergebnis.
  - **`shoutout-test` und `aktiv-test`:** Diese Tests warten ebenso auf das Ergebnis, `aktiv` braucht jetzt 4 statt rund 9 s.
  - **Neuer Helfer `deliver()`:** Er stellt eine EventSub-Nachricht zu und wartet, bis alle Empfänger durch sind.
  - **Prüfungen auf einen zweiten Shoutout:** Sie lesen zusätzlich die Logzeile, mit der die Whitelist einen Shoutout plant. So bleiben sie ohne die 2 s Wartezeit scharf.
  - **Bleiben fest:** echte Fristen (Abklingzeit von `!privat`, 5 s zwischen Abstimmungen) und Prüfungen, dass nichts geschieht.
- `test/modules-test.js`: Haken `quiet` (M27).
- `test/modules-test.js`: Haken `effectTypes` (M26).
- `test/modules-test.js`: Schritte nach dem Welcome einzeln einhängen (M25).
- Golden Master: Reine Tagesdaten werden beim Vergleich ersetzt. Die Attrappe „Video vor 3 Tagen“ machte die Logzeile „zuletzt aktiv am …“ abhängig vom Tag des Laufs; der Test schlug ab dem 30.11.2026 auch ohne Änderung an.
- `test/core-test.js`: Shoutouts der Session (Z8).
- `test/core-test.js`: Prüftimer der Tokens erst nach `start()` (A5).
- `test/modules-test.js`: Lebenszyklus `start`/`stop` mit Namen, ohne Namen, Fehlern und ungültigem Haken (M24).
- `test/core-test.js`: Schalter und Chat-Funktionen später anmelden, mit fester Reihenfolge und gespeichertem Wert (Z7, C7). `test/modules-test.js`: Weitergabe der Haken an den Kern (M23).
- Vertragstest: Eine geänderte Reihenfolge erscheint je vertauschtem Paar („`<a>` jetzt vor `<b>`“) statt nur als „andere Reihenfolge“. So deckt eine erlaubte Vertauschung keine späteren zu.
- `test/modules-test.js`: Chat-Befehl eines Moduls mit Namen an der alten Stelle der Kette, danach nicht doppelt (M22).
- Neuer Test `test/kern-dienste-test.js` für beide Kerndienste ohne Server. Er prüft den Vertrag aus ADR 0027, Abschnitt 5:
  - Bündeln und Mindestabstand
  - die unveränderte Payload
  - ohne Webhook und im Modus „aus“ geht nichts hinaus
  - stille Effekte, Fehler des Webhooks, Speichern des Modus
  - `count` bei abgeschalteter Statistik
- Architekturtest erweitert (Z6, Z8):
  - `http` und `https` nur in `server.js`
  - kein `import()`, kein `createRequire` und kein eingebautes `fetch()` in den Produktionsdateien
  - `SERVER_CHAT_COMMANDS` nennt genau die Chat-Befehle, die `server.js` selbst behandelt
- `test/keepalive-test.js` zählt die EventSub-Abos relativ statt fest 22 und 44 (Z3). Welche Abos es genau sind, prüft der Vertragstest. Ein neues Modul mit eigenem Abo bricht diesen Test damit nicht mehr.
- `test/modules-test.js`: neue Prüfungen für einmaliges Einhängen und für Fehler in Konsolenbefehlen und Routen von Modulen.
- Neuer Golden-Master-Test `test/golden-test.js` (ADR 0027, zweiter Nachtrag, Befund Z1 der Zwischenprüfung). Er spielt einen festen Ablauf mit Chat, Effekten, Raid, Wette, Abstimmung und Webkonsole ab. Verglichen werden die Inhalte mit dem Stand vor dem Umbau `5e44516`: Chat-Texte, Home-Assistant-Payloads, Antworten der Endpunkte, Laufzeitdateien, Logzeilen und grob der Abstand der Effekte. Er fängt damit auch geänderte Texte und Zeitkonstanten, die der Vertragstest nicht sieht. Ergebnis: gleich bis auf `unhandled_errors` (PR #113).

## [1.3.0-alpha.1] – 2026-11-29

**Vorabversion (Pre-Release)** zum Umbau nach ADR 0027, Schritte 1 bis 3: Kern in `core/`, die Module Intro-Topics und Sub-Goal. Sie ist als Rückfallpunkt für den weiteren Umbau gedacht. Für den Stream-Betrieb bleibt 1.2.0 die empfohlene Version, bis Stream-Prüfpunkt B (#104) bestanden ist.
- **Für Verbraucher unverändert:** Widgets, Stream-Deck-Plugin und Home Assistant. Endpunkte, Felder, Chat-Texte, Logzeilen, Konsolenbefehle und das Format der Laufzeitdateien sind gleich wie vor dem Umbau (Vertragstest und Golden Master der Zwischenprüfung). Einzige Ergänzung ist das Feld `unhandled_errors` in `/api/admin/overview`.
- **Abgenommen:** Starttests nach jedem Umbauschritt und ein Off-Stream-Test am 29.11.2026 (#104). Noch nicht im Stream geprüft sind Raids, Streamstart und -ende, Subs von Zuschauern und der mehrstündige Betrieb.

### Update von 1.2.0
- Tag `1.3.0-alpha.1` holen, `npm ci` (keine neuen Pakete), Server neu starten. Keine Änderung an `.env`, keine neue Anmeldung bei Twitch.
- Zurück auf 1.2.0: Tag `1.2.0` holen, `npm ci`, Server neu starten. Die Laufzeitdateien passen zu beiden Ständen.

### Changed
- Umbau nach ADR 0027, Schritt 3d, dritter Teil: Module können Chat-Befehle anmelden (`chatCommands`).
  - Erkannt wird das erste Wort, ohne Groß-/Kleinschreibung und nur aus dem eigenen Kanal. Optional gilt ein Befehl nur für Mods (`modOnly`) oder hat eine Abklingzeit (`cooldownMs`).
  - Aufgerufen werden sie am Ende der Chat-Kette. Ein Fehler im Befehl erscheint mit Modulname im Log.
  - Doppelte Befehle und Befehle, die `server.js` schon selbst behandelt, lehnt der Modul-Host beim Start ab.
  - Die Chat-Brücke leitet Befehle der Module wie die eigenen Befehle des Servers nicht an Verbraucher weiter.
  - Noch nutzt kein Modul einen Chat-Befehl; am Verhalten ändert sich nichts. Damit ist der Kern nach ADR 0027 vollständig.
- Umbau nach ADR 0027, Schritt 3d, zweiter Teil, ohne Änderung des Verhaltens: Module melden jetzt auch EventSub an (`eventsub`: Schritte nach dem Welcome und Empfänger je Ereignistyp) und still abgefragte Leseendpunkte (`pollPaths`).
  - **Sub-Goal** zieht als Pilot nach `modules/subgoal/`: Goal-Abos, Ausgangsstand, Ereignisse `channel.goal.*`, Stand bei Streamstart, `/api/twitch/subcounter`, Konsole `subgoal refresh|show` und Teil `subgoal` der Übersicht.
  - `server.js` hängt Route, Hilfezeilen und Schritte an der bisherigen Stelle ein. Der Vertragstest gegen `5e44516` bleibt ohne neue Abweichung.
  - Der Modul-Host lehnt doppelte Konsolenbefehle beim Anmelden ab, auch solche, die `server.js` noch selbst behandelt (`CONSOLE_COMMANDS_IN_SERVER`). Der Architekturtest prüft, dass diese Liste stimmt.
- Umbau nach ADR 0027, Schritt 3d, erster Teil, ohne Änderung des Verhaltens: Die EventSub-Verbindung liegt in `core/eventsub.js`. Dazu gehören:
  - Keepalive, Wiederverbindung und Entdopplung
  - Schritte nach dem Welcome (`afterWelcome`)
  - ein Verteiler je Ereignistyp (`on`)

  `server.js` meldet die 13 Abos, die 5 Abfragen des Ausgangsstands und die Empfänger in derselben Reihenfolge wie bisher an; der lange `if`-Block entfällt. Die Konstanten `EVENTSUB_*` und `EVENT_MESSAGE_ID_TTL_MS` liegen in `core/config.js`. Der Vertragstest bestätigt: Abo-Liste, Startlog, Routen und Home-Assistant-Payloads sind gleich wie bei `5e44516`.

  Geändert nur im Fehlerfall, in einem eigenen Commit: Wirft ein Empfänger, etwa ein Chat-Befehl, laufen die übrigen Empfänger derselben Nachricht weiter. Bisher brach ein Fehler zum Beispiel `!privat`, BdU, Soldbuch und Whitelist für diese Chat-Nachricht ab. Gleiches gilt für einen gescheiterten Schritt nach dem Welcome: Die übrigen Abos werden trotzdem angelegt. Der Fehler erscheint als `[EventSub] <Bereich>: Fehler bei <Typ>: …`.
- Atomar schreiben (ADR 0027, Nachtrag, Abschnitt 8; AGENTS.md): Alle Laufzeitdateien gehen jetzt über `core/store.js`, erst in `<datei>.tmp`, dann per Umbenennen. Bisher schrieben 15 Stellen direkt, sodass ein Absturz oder ein Sync von OneDrive mitten im Schreiben die Datei zerstören konnte:
  - `chat_results.json`, `raids.json`, `whitelist.json`, `whitelist_checks.json`, `subgoal_cache.json`, `events.json`, `effect_mode.json`
  - `uboat_crew_history.json`, `uboat_crew_map.json`
  - `bot.json`, `chat_senders.json`, `modules.json`, `topics.json`
  - die `.txt`-Berichte über das neue `writeTextAtomic`

  Das Format der Dateien bleibt gleich. Der Architekturtest lässt jetzt keine direkten Schreibzugriffe außerhalb von `core/store.js` mehr zu. `.gitignore` enthält `*.tmp`, damit eine liegen gebliebene Hilfsdatei wie `tokens.json.tmp` nie ins Repository gerät.
- Unbehandelte asynchrone Fehler (ADR 0027, Nachtrag, Abschnitt 10; Entscheidung des Nutzers: lieber Stabilität, wenn der Zustand erkennbar bleibt): Ein abgelehntes Promise, das niemand abfängt, beendet den Server nicht mehr. Bisher endete er dann, und `AuthServer.cmd` startete ihn nicht neu.
  - Jetzt erscheint `[Fehler] Unbehandelter asynchroner Fehler, der Server läuft weiter: …` mit Stack im Log und im Fehlerprotokoll.
  - Der Fehler wird gezählt. Gleicher Text direkt hintereinander wird nur einmal geloggt.
  - Die Karte „Server“ der Webkonsole zeigt Anzahl, Uhrzeit und Text des letzten Fehlers (`unhandled_errors` in `/api/admin/overview`, nicht in `/status`).
  - Synchrone Fehler außerhalb jedes Fängers beenden den Server weiter.
  - Neuer Kernteil `core/guard.js`.
- BdU-Chat (Issue #99, Spec `bdu-chat.md`, „Gescheiterte Anfrage“): Meldet das Enigma-Widget einen Fehler, etwa eine überlastete KI, oder antwortet es nicht binnen 120 s, postet der BdU als Antwort „Funkspruch nicht durchgekommen, Störung im Äther. Später erneut funken!“. Höchstens eine solche Meldung kommt je 2 min, keine während der Funkstille. Die Anfrage wird nicht angerechnet: Globales Limit, Nutzerlimit und Tageszähler werden zurückgenommen, der Zuschauer kann gleich erneut fragen. Vorher kam keine Rückmeldung, und die Anfrage zählte trotzdem (Teststream 25.11.2026).
- Umbau nach ADR 0027, Schritt 1, ohne Änderung des Verhaltens: Die Kern-Grundlagen liegen in `core/`:
  - `config.js`: `.env`, Version, Konstanten des Kerns
  - `store.js`: `writeJsonAtomic`
  - `log.js`: Live-Log, Bereinigung, Fehlerprotokoll, `logIfChanged`
  - `http.js`: Herkunftsprüfung, CORS, `no-store`, Prüfung auf lokale Aufrufe, HTTP-Protokoll

  `server.js` ist rund 190 Zeilen kürzer.
- Umbau nach ADR 0027, Schritt 2, ohne Änderung des Verhaltens: Module melden sich über `core/modules.js` an. Sie bringen mit:
  - Endpunkte für Widgets und Webkonsole
  - Konsolenbefehle mit Hilfezeilen
  - stille Abrufe im HTTP-Protokoll
  - ihren Teil der Übersicht
  - Reaktionen auf `stream.new` und `module.switched`

  Intro-Topics ist das erste Modul (`modules/topics/`). `server.js` ist rund 150 Zeilen kürzer.
- Umbau nach ADR 0027, Schritt 3a, ohne Änderung des Verhaltens: Login, Tokens, Bot-Freigabe, App-Token und der zentrale Twitch-Zugriff liegen in `core/auth.js`:
  - `/login`, `/login-bot`, `/callback`, `/token`
  - Erneuerung vor Ablauf
  - Konstanten in `core/config.js`

  `server.js` ist rund 240 Zeilen kürzer. Schritt 3 ist geteilt: 3b Chat-Versand, 3c gemeinsamer Stand und Ereignisse.
- Umbau nach ADR 0027, Schritt 3b, ohne Änderung des Verhaltens: Chat-Versand liegt in `core/chat.js`:
  - über den Bot oder als Broadcaster, mit Rückfall auf den Broadcaster
  - Kürzung und Prüfung von `is_sent`
  - Absender je Chat-Funktion samt `chat_senders.json`
  - Bot-Status

  Welche Funktionen es gibt, gibt `server.js` mit. `server.js` ist rund 100 Zeilen kürzer.
- Umbau nach ADR 0027, Schritt 3c, erster Teil: Der interne Ereignisbus liegt in `core/events.js`. `server.js` sendet `stream.new` und `module.switched` darüber, Module hören über ihr `on`.

  Fehlerbehebung dabei: Ein Empfänger, der ein abgelehntes Promise zurückgibt, beendet den Server nicht mehr. Der Fehler erscheint wie ein synchroner mit dem Modulnamen im Log und Fehlerprotokoll. Bisher fing `moduleHost.emit` nur synchrone Fehler; heute hört nur Topics mit synchronen Empfängern, im Betrieb ist das also noch nicht aufgetreten.

  Ein Empfänger, der keine Funktion ist, wird schon beim Anmelden abgelehnt. Die Ereignisse stehen jetzt in ARCHITEKTUR.md unter „Interne Ereignisse“.
- Umbau nach ADR 0027, Schritt 3c, zweiter Teil, ohne Änderung des Verhaltens: Der gemeinsame Stand liegt in `core/state.js`:
  - Modul-Schalter samt `modules.json`, Umschalten und Zustandstext
  - Twitch-Kategorie mit ihren Zeitpunkten
  - `!privat`-Liste samt `privacy_optouts.json`
  - `isLive()`

  Die Folgen eines Schalters für BdU, UBOAT und Stream-Kartei hängen jetzt an `module.switched`. Topics nutzt seinen Schalter über `ctx.state`. ARCHITEKTUR.md führt den Besitz aller Variablen auf oberster Ebene von `server.js`; es sind noch 23 statt 27.

### Documentation
- ADR 0027, zweiter Nachtrag (29.11.2026) nach einer unabhängigen Zwischenprüfung des Stands nach Schritt 3. Er hält fest:
  - Golden-Master-Test für die Dauer des Umbaus
  - Schritt 4 erst nach Stream-Prüfpunkt B
  - neue Reihenfolge für Schritt 4 nach gemessener Verflechtung (`bdu` zuerst, `admin` zuletzt)
  - Fehler in Routen der Module als JSON ohne Stack
  - vier Vorbereitungs-PRs

  Korrigiert: BUGS.md nennt `eventsub.connect()` statt `connectEventSub()`; `core/guard.js` nennt nicht mehr `/status`; ARCHITEKTUR.md zählt 34 statt 29 Variablen vor dem Umbau und führt die veränderlichen Konstanten mit Besitzer. Notiert sind die Reihenfolge der Empfänger und die Verschränkung gleichzeitiger EventSub-Nachrichten.
- ADR 0027: `server.js` wird schrittweise in einen Kern (`core/`) und Module (`modules/<name>/`) aufgeteilt, ohne das Verhalten zu ändern. Reihenfolge, Abhängigkeitsregeln und Umbauregeln stehen im ADR. Neue Funktionen warten, bis ihr Bereich umgezogen ist.
- ADR 0027, Nachtrag nach zwei Reviews des Umbaus. Er legt fest:
  - die Ist-Form der Modul-Anmeldung und Regeln für neue Haken
  - die Form von `ctx` und den Besitz des Zustands
  - den neuen Schritt 3d: `core/eventsub.js` mit Abo-Register und Chat-Befehlen, `subgoal` als Pilot
  - den Vertrag für Effekte und Statistik
  - Start und Stopp der Module
  - einen Architekturtest in der CI
  - eigene Regeln für komplexe Module

  Unbehandelte asynchrone Fehler sollen den Server künftig nicht mehr beenden, sondern protokolliert und angezeigt werden; das folgt als eigener PR.
- FAHRPLAN (vom Nutzer bestätigt, 27.11.2026): Neue Server-Schritte beginnen erst nach dem Umzug von Topics als Modul; Schritt 7 (Clip-Moment) wartet darauf. ARCHITEKTUR mit Abschnitt „Kern“, AGENTS.md mit den Regeln zur Aufteilung.

### Tests
- Neuer Test `test/core-test.js` (Kern: Speichern, Bereinigung, Log-Puffer, Fehlerprotokoll, Herkunfts- und Loopback-Prüfung; seit 3a Login und Bot-Datei, seit 3b Chat-Versand mit Rückfall, Kürzung und Absender, seit 3c gemeinsamer Stand: Schalter, Kategorie, `!privat`-Liste, defekte Dateien; seit 3d EventSub: Schritte nach dem Welcome, Verteiler, Entdopplung, Reconnect) und `test/modules-test.js` (Anmeldung der Module).
- Neuer Test `test/bdu-test.js` (Störungsmeldung, Abstand, Rücknahme aller Zähler, Zeitüberschreitung, Erfolg zählt weiter, Funkstille unverändert).
- Neuer Architekturtest `test/architektur-test.js` (ADR 0027, Nachtrag). Er prüft:
  - Module hängen nur am Kern, der Kern kennt keine Module, `lib/` hängt weder an Kern noch an Modulen.
  - Niemand importiert `server.js`, es gibt keine Zyklen, jedes `require` hat einen festen Pfad.
  - `axios` und `ws` lädt nur `server.js`.
  - Es kommen keine neuen direkten Schreibzugriffe außerhalb von `core/store.js` dazu (bekannt: 15).

  Er prüft sich vorher an Beispielen mit Verstößen selbst. Seit 3c prüft er auch den Katalog der internen Ereignisse in ARCHITEKTUR.md, in beide Richtungen.
- Neuer Vertragsschnappschuss `test/vertrag-test.js` (ADR 0027, Nachtrag, Abschnitt 1). Er vergleicht `help`, Routen, EventSub-Abos, die Felder der Übersicht, die Home-Assistant-Payloads und das Startlog mit dem Ausgangsstand des Umbaus `5e44516` (`test/vertrag/5e44516.json`). Abweichungen sind nur mit Eintrag in `ERLAUBT` zulässig, derzeit `unhandled_errors` (PR #113). Ergebnis der ersten Aufnahme: Bis einschließlich Schritt 3c und der kleinen PRs zeigt der Server nach außen dasselbe wie vor dem Umbau.
- `test/admin-test.js unbehandelt`: Ablehnungen ohne Fänger halten den Server nicht an, werden gezählt, gleicher Text erscheint nur einmal im Log, mit Stack, ohne Secret im Fehlerprotokoll; `/status` ohne neues Feld. Gegenprobe ohne Fänger: Der Testprozess bricht ab.
- `test/modules-test.js` seit 3d, dritter Teil: Chat-Befehle der Module (Anmeldung, erstes Wort, Argumente, Shared Chat, `modOnly`, Abklingzeit, Fehler im Befehl; M16 bis M18).
- `test/modules-test.js` seit 3d: Einhängen an eigener Stelle (Routen, Hilfe, EventSub-Schritte und Empfänger), `pollPaths`, ungültige Schritte, doppelte Konsolenbefehle. `test/architektur-test.js`: Twitch-Ereignistypen im `eventsub`-Block zählen nicht als interne Ereignisse (T12); die Liste `CONSOLE_COMMANDS_IN_SERVER` stimmt (R10).
- `test/modules-test.js`: gemeinsamer Ereignisbus, Empfänger ohne Funktion, asynchrone Empfänger (Reihenfolge, `emit` wartet nicht, abgelehnte Promises mit Modulname im Log, kein unbehandelter Fehler).
- `npm run check` (`scripts/check.js`) prüft jetzt die Syntax aller projekteigenen JS-Dateien statt nur `server.js`; die CI nutzt denselben Befehl.

## [1.2.0] – 2026-11-26

Abgenommen in zwei Teststreams am 24./25. und 25./26.11.2026, beide ohne Fehler des Servers (Issue #96). Die Nummer 1.2 war seit 1.1.5 für die Webkonsole vorgesehen. Gegenüber 1.1.5 kommen Funktionen dazu, ohne Breaking Change für Widgets, Plugins und Home Assistant. Ausnahmen: die entfernten Effekt-Adressen (Security) und der Effekt-Modus `manual` (Removed).

### Update von 1.1.5
- `main` bzw. den Tag `1.2.0` holen, `npm ci`, Server neu starten.
- `.env`: `channel:manage:polls` an `SCOPES` anhängen, danach einmal `http://localhost:<PORT>/login`. Nur nötig, wenn ein Verbraucher Abstimmungen starten soll (RimWorld-Mod); ohne den Scope läuft alles andere wie bisher.
- Optional: `STREAM_KARTEI_REPO` und `STREAM_KARTEI_TOKEN` für die Stream-Kartei (siehe `.env.example`); ohne beide Werte bleibt sie aus.
- Stream-Deck-Tasten auf `/api/effects/mode/:mode` oder `/api/effects/confirm` funktionieren nicht mehr; Effekte schaltet jetzt der Reiter „Einstellungen“ der Webkonsole (siehe Security).
- Ältere Widgets, die ihre Ergebniszeile selbst senden (Wetten-Widget vor 0.8.0, SpargelPoll vor 0.9.0): die Ergebniszeilen des Servers ausschalten (`results prediction off` bzw. `results poll off`), sonst stehen sie doppelt im Chat.
- Neue Laufzeitdateien entstehen von selbst (siehe `docs/DATENKATALOG.md`); keine gehört ins Repository.

### Added
- Chat-Brücke für lokale Verbraucher (Issue #74, ADR 0025, Spec `chat-bruecke.md`, Teil A), zuerst für die RimWorld-Mod und CoinFlip:
  - Ereignisstrom `GET /api/chat/stream`: angemeldete Befehle (`commands`) oder Präfixe (`prefixes`), Nachrichten aus dem eigenen Kanal mit Abzeichen und `!privat`-Kennzeichen, Ereignis `privacy` beim Umschalten. Ohne Bots, fremden geteilten Chat und die eigenen Befehle des Servers.
  - Senden über `POST /api/chat/send` mit den neuen Chat-Funktionen `rimworld` (Vorgabe Bot) und `coinflip` (Vorgabe Broadcaster), höchstens eine Nachricht je Sekunde und Funktion.
  - Nur lokal, ohne Token. Neu `lib/chat-bridge.js`.
  - Webkonsole: Karte und Licht „Chat-Brücke“ unter „Optionale Module“ zeigen, welcher Verbraucher seit wann verbunden ist (`chat_bridge` in `/api/admin/overview`).
- Aktive Chatter und Kategorie für lokale Verbraucher (Issue #79, Teil B der Spec `chat-bruecke.md`):
  - `GET /api/chat/active`: wer in den letzten 60 Minuten im eigenen Kanal geschrieben hat, mit Abzeichen. Ohne Broadcaster, Bots, fremden geteilten Chat und `!privat`; nur im Arbeitsspeicher, höchstens 2000 Einträge.
  - `GET /api/twitch/channel`: Kategorie mit Zeitpunkt der letzten Änderung, ob live. Fragt Twitch nicht.
  - Damit kann die RimWorld-Mod Coins an plaudernde Zuschauer geben und nur bei RimWorld reagieren.
- Abstimmung im Auftrag eines lokalen Verbrauchers (Issue #81, Teil C der Spec `chat-bruecke.md`):
  - `POST /api/twitch/poll/start` mit Titel, 2–5 Optionen, Dauer und optional Kanalpunkten je Zusatzstimme. Die Antwort nennt sofort die ID oder einen Grund (`poll_active`, `missing_scope`, `invalid`, …). Eine laufende Abstimmung bricht der Server nie ab.
  - Das Ergebnis kommt einmal als Ereignis `poll_result` im Strom `/api/chat/stream` an den startenden Verbraucher, mit Stimmen je Option und allen Gleichplatzierten. Die Ergebniszeile im Chat bleibt wie bisher.
  - **Neuer Scope `channel:manage:polls`** in `SCOPES`; danach einmal `/login`. Ohne den Scope läuft alles wie bisher.
  - Neu `lib/consumer-polls.js`.
- Stream-Kartei, Stufe 1 (Issue #84, ADR 0026, Spec `stream-kartei.md`): Der Server veröffentlicht den letzten Stand der UBOAT-Crew für eine öffentliche Website (Repository `StreamKartei`, GitHub Pages), auch wenn Stream und Server aus sind.
  - JSON im Zweig `data` (`index.json`, `uboat/crew.json`), immer genau ein Commit. Höchstens alle 10 Minuten und nur bei Änderung.
  - Ganze Crew, Gefallene als Ehrentafel. Keine Twitch-Namen, keine Zuordnungen.
  - `!privat`: Die Figur verschwindet sofort von der Website; `uboat map` lehnt `!privat`-Zuschauer ab.
  - Optional und standardmäßig aus: neu `STREAM_KARTEI_REPO` und `STREAM_KARTEI_TOKEN` (fein abgestuftes GitHub-Token nur für dieses Repository).
  - Webkonsole: Karte und Licht „Stream-Kartei“, Modul-Schalter mit „Jetzt veröffentlichen“, Warnung vor Ablauf des Tokens. Konsole: `kartei show|publish|activate|deactivate`.
  - Neu `lib/stream-kartei.js`, `lib/github-publisher.js`.
- UBOAT: Charakterzüge erscheinen nur noch, wenn das Spiel sie aufgedeckt hat (Feld `hidden` im Spielstand), in `!soldbuch`, `/api/uboat/crew` und der Stream-Kartei. Vorher verrieten sie Eigenschaften, die im Spiel erst später sichtbar werden.
- Stream-Kartei, Stufe 1b (Issue #87): `uboat/crew.json` enthält mehr aus dem Spielstand, rückwärtskompatibel (`schemaVersion` bleibt 1):
  - je Figur Lebenslauf (`background`), Orden mit deutschem Namen (`decorationNames`) und Leistungen (`accomplishments`), auch in `/api/uboat/crew`
  - Boot (`boat`), Karrierestatistik (`career`), Gedenktafeln (`plaques`) und versenkte Schiffe mit Ladung, Geleitzug, Ziel und Datum (`sinkings`)
  - `lib/uboat-save.js` liest dafür Listen, Verweise, Spieltexte mit Argumenten und Datumsstrukturen; deutsche Texte aus `UBOAT - Locales.dat`. Einlesen eines echten Spielstands etwa 0,8 s statt 0,6 s.
- Stream-Kartei, Stufe 1c (Issue #87): Feindfahrten je Person und gesicherte Lebensläufe.
  - Neue Laufzeitdatei `uboat_crew_history.json`: je Kampagne die Fahrten, in denen eine Figur auf See an Bord war, und der Lebenslauf, bevor das Spiel ihn löscht. Neu `lib/uboat-history.js`.
  - Umbenennungen werden erkannt; Fahrten und Lebenslauf gehen mit der Person. Feste Merkmale entscheiden: gleicher Geburtszeitpunkt ist Pflicht, dann zählen Charakterzug und Typ, die Fähigkeiten nur zum Feinentscheid. Einträge der ersten Fassung (nach Namen) werden übernommen.
  - `patrols` je Person in `uboat/crew.json` und `/api/uboat/crew`.
  - Konsole `uboat nachlesen`: ältere Spielstände der Kampagne als Vorschau; erst `uboat nachlesen übernehmen` speichert.
  - Konsole `uboat verlauf <Name>`: frühere Namen, Geburtsdatum, Feindfahrten und Lebenslauf einer Person zur Kontrolle, auch während einer offenen Vorschau. Sucht über heutige und frühere Namen.
- Stream-Kartei (Issue #87): aktive Mods des Spielstands als `mods` in `uboat/crew.json`, je Mod `id`, `name`, `kind` (Spiel, DLC, Steam Workshop, anderes) und `workshopId`. Gelesen aus dem Kopf des Spielstands; `null` bei Spielständen ohne Liste. `uboat show` nennt sie.
- Eingehende Raids an lokale Verbraucher (Issue #80, Teil D): Ereignis `raid` mit ID, Zeitpunkt, raidendem Kanal und Zuschauerzahl an alle verbundenen Verbraucher, genau einmal je Raid. Begrüßung und Statistik unverändert.
- Webkonsole, Stufe 1: Statusseite unter `http://localhost:<PORT>/TwitchCompanionAdmin`, nur am Streaming-PC und nur zum Ansehen. Hauptseite mit Server, Twitch, Effekten, Modulen, Bot, BdU-Chat, UBOAT, Whitelist und Sub-Goal, Aktualisierung alle 5 s, Anzeige „Server nicht erreichbar“ und Hinweis auf einen neuen Serverprozess. Die letzten Effekte zeigen bei älteren Einträgen auch das Datum. Reiter für Live-Log, Einstellungen, Whitelist und Statistik sind angelegt und folgen nach und nach. Neu: `public/admin/`, `GET /api/admin/overview` (strenge Herkunftsprüfung, keine Tokens), Zeile in der Startanzeige (ADR 0018, Spec `webkonsole.md`).
- Webkonsole, Stufe 2: Knöpfe „Server neu starten“ und „Server beenden“ in der Karte „Server“, je mit Rückfrage. Die Kopfzeile zeigt danach „Server beendet um HH:MM (PID …)“ oder „Neustart läuft …“ und warnt, wenn derselbe Prozess weiterläuft. Neu: `POST /api/admin/server/shutdown` und `/restart` (nur POST mit JSON und eigener Herkunft), `can_restart` in `/api/admin/overview`. `AuthServer.cmd` startet den Server bei Exit-Code 75 im selben Fenster neu; ohne das Skript ist der Neustart-Knopf ausgegraut (ADR 0018, Spec `webkonsole.md`).
- Webkonsole: Einklappbare Gruppe „Optionale Module“ mit HA-Effekte, UBOAT-Soldbuch, BdU-Chat und Sub-Goal; eingeklappt nur Name und Licht (grün, grau, rot). Die Karte „Module“ entfällt, ihre Angaben stehen in den einzelnen Karten. Die Karte „Whitelist“ entfällt, die Whitelist bekommt einen eigenen Reiter. Neu: `ha_webhook_configured` in `/api/admin/overview`, ohne die Adresse (ADR 0018, Spec `webkonsole.md`).
- Webkonsole, Stufe 3: Reiter „Live-Log“ zeigt alle Konsolenzeilen fortlaufend, mit Filter und „Nur Warnungen und Fehler“. Neu: Puffer der letzten 1000 Zeilen im Arbeitsspeicher und `GET /api/admin/log/stream` (Server-Sent Events). Secrets, Tokens, Webhook-Adresse und private Netzwerkadressen werden dort entfernt, das Konsolenfenster bleibt unverändert (ADR 0018, Spec `webkonsole.md`).
- Fehlerprotokoll: Die letzten 1000 Fehlermeldungen bleiben mit Uhrzeit in `error_log.json` erhalten, auch nach Beenden, Neustart oder Absturz. Anzeige über den Umschalter „Fehlerprotokoll“ im Reiter „Live-Log“. Neu: `GET /api/admin/log/errors` (ADR 0018, Spec `webkonsole.md`).
- Webkonsole, Stufe 5: Reiter „Whitelist“ zeigt alle Einträge mit Filter, nimmt Streamer per Name, `@Name` oder ID auf und entfernt sie mit Rückfrage. Neu: `GET /api/admin/whitelist`, `POST /api/admin/whitelist/add` und `/remove` (nur POST mit JSON und eigener Herkunft). Die Konsolenbefehle bleiben (ADR 0006, ADR 0018, Spec `webkonsole.md`).
- Webkonsole, Stufe 4 (Teil): Reiter „Einstellungen“ mit Schaltern für BdU-Chat und UBOAT-Soldbuch. Neu: `POST /api/admin/modules` (nur POST mit JSON und eigener Herkunft). Konsole und Webkonsole nutzen dafür `switchModule` (ADR 0018, Spec `webkonsole.md`).
- Webkonsole, Stufe 4 (Teil): Schalter An/Aus für die HA-Effekte im Reiter „Einstellungen“. Neu: `POST /api/admin/effects/mode` (ADR 0010, ADR 0018, Spec `webkonsole.md`).

- Statistik, Stufe 1: Modul `lib/stats.js` mit zentraler Kennzahlenliste und Reiter „Statistik“ mit den Zahlen der laufenden Server-Instanz (Laufzeit, Fehler, Effekte, Follows, Subs, verschenkte Subs, Chatnachrichten). Neu: `GET /api/admin/stats` (ADR 0019, Spec `statistik.md`).
- Statistik, Stufe 2: Stream-Ablauf in `lib/stream-session.js` mit Karte „Laufender oder letzter Stream“: Start, Dauer, Unterbrechungen, Zeit je Kategorie, Follows, Subs, verschenkte Subs, eingehende Raids, Chat, Botnachrichten, Shoutouts, Enigma-Antworten. Neu: EventSub `stream.offline` und ausgehende Raids, `stream_stats.json`. Die Kopfzeile meldet „Twitch nicht erreichbar“ (ADR 0019, Spec `statistik.md`).
- Statistik je Stream: Abstimmungen, abgegebene Stimmen, Wetten, Teilnahmen, Kanalpunkte in Abstimmungen und Wetten, verschiedene und aktivste Chatter. Shoutouts zählen über `channel.shoutout.create`, also auch von Hand gesendete. Neue Abos, kein neuer Scope (ADR 0019).
- Statistik, Stufe 3: Archiv je Stream in `stream_reports/` (`<Startzeit>.json` und lesbarer `.txt`-Bericht), Knopf „Streamlog beenden“ mit Rückfrage auf der Übersicht und im Reiter „Statistik“, neue Karte „Stream“ auf der Übersicht mit Abschlussmeldung, Link zum Bericht und Hinweisen bei auffälligen Berichten (kürzer als eine Stunde, abgebrochen, Server kam später dazu). Im Reiter „Statistik“ die Karten „Gesamt“ (Summe aller Berichte) und „Berichte“ mit Öffnen und Löschen. Neu: `lib/stream-reports.js`, `GET /api/admin/reports`, `GET /api/admin/reports/<ID>`, `POST /api/admin/reports/delete`, `POST /api/admin/stream/close`, Feld `stream` in `/api/admin/overview` (ADR 0019, Spec `statistik.md`).
- `!privat`: Zuschauer schalten selbst um, ob sie in der Stream-Statistik mit Namen erscheinen. Eingeschaltet werden sie als „anonymer Schlaumeier“ weitergezählt, auch rückwirkend im laufenden Stream und in allen Berichten; derselbe Befehl schaltet zurück, die Antwort im Chat sagt jeweils, was passiert ist. Neu: `privacy_optouts.json`, `lib/privacy.js`, `GET /api/privacy/optouts` für Widgets (nur lokal) (ADR 0022, Issue #44).
- Doku: Datenkatalog `docs/DATENKATALOG.md` (Entwurf) mit allen gespeicherten, im Arbeitsspeicher gehaltenen und weitergegebenen Daten, ihrem Zweck und Empfehlungen für Speichererlaubnis und -dauer als Grundlage für einstellbare Fristen und `!privat`.
- Intro-Topics (ADR 0020, 0021, Spec `intro-topics.md`): abhakbare Themenliste fürs Intro, angezeigt vom CheckTalk-Widget, bedient per Stream Deck, Konsole oder Webkonsole. Neu: `lib/topics.js`, `topics.json`, `GET /api/topics`, `GET /api/topics/stream` (Server-Sent Events), `POST /api/topics/next|back|toggle|reset` (nur lokal, JSON), `GET /api/deck`, `GET/POST /api/admin/topics`, `POST /api/admin/topics/action`, Konsolenbefehl `topics`, Modul-Schalter „Intro-Topics“, Reiter „Topics“ in der Webkonsole mit Liste und Anzeige-Einstellungen (Überschrift, Design, Hintergrund je Ausgabe). Effekte `topic_active`, `topic_done`, `topics_complete` gehen an Home Assistant, erscheinen aber in keinem Log, nicht im Event-Log und nicht in der Statistik; `topics debug on` macht sie zum Testen sichtbar. Eine neue Stream-Session setzt die Liste zurück.
- Intro-Topics: Design `clean` (nur Text, für hellen und dunklen Hintergrund) in der Webkonsole wählbar; Gegenstück im CheckTalk-Widget 0.3.0.
- Zuschauerzahl: Der Server fragt sie alle 30 s bei Twitch ab, solange der Stream läuft, und hält je Minute den höchsten Wert fest. Höchstwert, Schnitt und Verlauf je Viertelstunde stehen im Stream-Bericht, die aktuelle Zahl in der Übersicht. Neu: `GET /api/twitch/stream` für Widgets, gibt den letzten Stand aus, ohne Twitch erneut zu fragen (ADR 0023, Issue #44).
- Grundsatz: Nur der Server fragt Twitch; Widget-Endpunkte geben den letzten bekannten Stand mit Zeitstempel aus (ADR 0023, AGENTS.md). `/api/twitch/prediction/current` wird später entsprechend umgebaut.

### Planned
- Webkonsole: gemeinsamer Reiter für die Einstellungen aller Module und Plugins (Nutzer, 13.11.2026); der Reiter „Topics“ zieht dorthin um.
- Stream-Deck-Anbindung, weitere Schritte: Clip-Moment (`POST /api/clip/mark`) und eigenes Plugin, Fahrplan `docs/FAHRPLAN.md`, Spec `stream-deck.md`, ADR 0020.

### Security
- Der Server ist nur noch auf dem eigenen PC erreichbar: Er lauscht auf `127.0.0.1` und `::1` statt auf allen Netzwerkschnittstellen. Andere Geräte im Heimnetz erreichen weder `/token` noch die übrigen Endpunkte. Home Assistant ist nicht betroffen, es bekommt nur Webhooks. Startanzeige „nur auf diesem PC erreichbar“ (ADR 0013, Nachtrag; Issue #57). Neuer Test `test/bind-test.js`; `port-test` bildet einen zweiten Serverstart jetzt mit Bindung an `127.0.0.1` nach.
- Entfernt: `GET /api/effects/mode/:mode` und `GET /api/effects/confirm`. Sie änderten ohne Schutz den Zustand des Servers; Einbindungen ohne `Origin` konnten sie auslösen. Stream-Deck-Tasten auf diese Adressen funktionieren nicht mehr, Ersatz ist der Reiter „Einstellungen“. `GET /api/effects/mode` (nur lesen) und die Konsolenbefehle bleiben (ADR 0018).
- Login-CSRF geschlossen: `/login`, `/login-bot` und `/callback` nehmen nur noch Aufrufe vom eigenen Rechner an (wie `/token`). Der Broadcaster-Login trägt jetzt einen zufälligen, einmal gültigen `state`; `/callback` speichert nur mit gültigem `state`. Vorher konnte ein Gerät im Heimnetz einen Code für ein fremdes Konto an `/callback` schicken und `tokens.json` überschreiben (ADR 0013, Nachtrag 07.11.2026).
- Das HTTP-Protokoll in der Konsole zeigt `code` und `state` aus der URL nicht mehr.

### Removed
- Effekt-Modus `manual` samt Bestätigung. Es bleiben `auto` und `off`; ein gespeichertes `manual` gilt beim Start als `auto`. `/api/effects/mode` und `/api/admin/overview` liefern kein Feld zur wartenden Bestätigung mehr (ADR 0010).

### Changed
- Ergebniszeilen im Chat in der Vorgabe an (Wunsch des Nutzers nach dem Off-Stream-Test, 14.11.2026): Ohne `chat_results.json` schreibt der Server das Ergebnis von Wette und Abstimmung jetzt von sich aus in den Chat; eine vorhandene Datei bleibt, wie sie ist. Die Karte „Ergebniszeilen im Chat“ erklärt, was sie tut und wann man ausschaltet (nur für ältere Widgets, die selbst schreiben: Wetten-Widget vor 0.8.0, SpargelPoll vor 0.9.0). Neue Logzeilen beim Umschalten.
- Glückspilz des Abends (Issue #44, Spec `wetten-abstimmungen.md`, Schritt 4): Der Server summiert je Stream den Reingewinn der Top-Tipper aus aufgelösten Wetten (Auszahlungen minus alle Einsätze; abgebrochene Wetten zählen nicht). Glückspilz ist, wer den höchsten Reingewinn über 0 hat, bei Gleichstand alle. Er erscheint im Stream-Bericht, im Reiter „Statistik“ der Webkonsole und über den neuen Endpunkt `GET /api/stream/lucky` (nur Namen und Punkte). `!privat` anonymisiert auch diese Einträge, rückwirkend in allen Berichten. Neu in `stream_stats.json`: `bettors` und `bet_ids`.
- HTTP-Protokoll gestrafft (Off-Stream-Test vom 14.11.2026): Erfolgreiche Abrufe der Widget-Leseendpunkte (`/api/twitch/prediction/current`, `/api/twitch/poll/current`, `/api/twitch/stream`, `/api/twitch/subcounter`, `/api/privacy/optouts`, `/api/stream/lucky`) erscheinen nicht mehr in Konsole und Live-Log; vorher etwa eine Zeile je Sekunde. Fehler, abgelehnte Herkünfte und `/token` erscheinen weiter. Neuer Konsolenbefehl `http debug on|off` zeigt sie bis zum Neustart wieder.
- Ergebniszeilen für Wette und Abstimmung über den Server (Issue #50, Spec `wetten-abstimmungen.md`, Schritt 3b): Texte wörtlich wie im Wetten-Widget (Sieger, Quote, größter Gewinner, `!privat` als „ein anonymer Schlaumeier“) und in SpargelPoll (Sieger und Zweiter oder Gleichstand). Gesendet einmal je Wette bzw. Abstimmung, die der Server offen gesehen hat, auch verspätet nach der Kontrolle; nichts bei Abbruch oder für einen schon beendeten Ausgangsstand. Je Zeile ein Schalter, Vorgabe aus: Dann steht die Zeile nur im Log. Umschalten per `results <prediction|poll> on|off` oder in der Webkonsole (Karte „Ergebniszeilen im Chat“, `POST /api/admin/chat/results`), gespeichert in `chat_results.json`. Absender über „Chat-Absender“ (neu `prediction`, `poll`, Vorgabe Broadcaster). Neu `lib/result-messages.js`.
- Absender je Chat-Funktion einstellbar (Spec `bot-account.md`, ADR 0017 Nachtrag; Schritt 3a der Spec `wetten-abstimmungen.md`): BdU, Soldbuch, Raid- und Whitelist-Begrüßung, `!raidstats` und `!privat`-Antwort senden wahlweise über den Bot oder als Broadcaster. Umstellen per Konsole (`bot sender <funktion> bot|broadcaster`) oder in der Webkonsole (Reiter „Einstellungen“, Karte „Chat-Absender“, `POST /api/admin/chat/sender`); gespeichert in `chat_senders.json`. Die Vorgabe bleibt wie bisher. Die Übersicht liefert dazu `chat_senders`; `bot_features` folgt der Einstellung.
- Abstimmung über EventSub (Issue #50, ADR 0023, Spec `wetten-abstimmungen.md`, Schritt 2): neuer Endpunkt `GET /api/twitch/poll/current` mit dem letzten Stand aus `channel.poll.begin`, `.progress` und `.end` (`pollId`, `title`, `status`, `choices[]` mit Stimmen, Kanalpunkte- und Bits-Abstimmung, `startedAt`, `endsAt`, `endedAt`, `duration`, `updatedAt`). Er fragt Twitch nicht selbst. Ausgangsstand je Verbindung und Kontrolle wie bei der Wette; der gemeinsame Ablauf liegt jetzt in `lib/live-state.js`. 22 statt 20 EventSub-Abos.
- Drosselung mit Startfreibetrag (ADR 0024, Nachtrag; Vorgabe des Nutzers): Die ersten 300 Anfragen nach dem Start des Servers laufen ohne Zeitgrenze, danach gelten wieder 3 je Sekunde, Spitze 20 und 200 je Minute. Übergang bis zur geplanten automatischen Drosselung. Die Webkonsole liefert dazu `startup_used` und `startup_free` in `twitch_api`. Die Umgebungsvariable `TWITCH_COMPANION_NO_THROTTLE` entfällt; Tests nutzen dieselbe Drosselung wie der Betrieb.
- Wette über EventSub (Issue #50, ADR 0023, Spec `wetten-abstimmungen.md`, Schritt 1): `/api/twitch/prediction/current` fragt Twitch nicht mehr bei jedem Abruf, sondern gibt den letzten Stand aus `channel.prediction.begin`, `.progress`, `.lock` und `.end` aus. Der Stand liegt nur im Arbeitsspeicher. Ausgangsstand einmal je EventSub-Verbindung; solange eine Wette offen ist und 5 Minuten kein Ereignis kam, sieht der Server einmal bei Twitch nach (fängt ein verlorenes Ende ab). Bisherige Felder bleiben; neu `updatedAt` und `topPredictors[].userId`; Farben immer in Großbuchstaben. Kein HTTP 500 mehr. Neu `lib/prediction-state.js`. 20 statt 17 EventSub-Abos.
- Sub-Goal über EventSub (Issue #60, ADR 0023): Der Server abonniert `channel.goal.begin`, `channel.goal.progress` und `channel.goal.end` und führt den Stand aus diesen Ereignissen; Sub-Ereignisse lösen keine Abfrage von `/helix/goals` mehr aus (vorher bei einem Gift-Bomb mehrfach). Ausgangsstand einmal je EventSub-Verbindung. `/api/twitch/subcounter` unverändert; `status` jetzt `active`, `achieved` oder `ended`. 17 statt 14 EventSub-Abos.
- Raid-Shoutout-Schwelle als Konstante `RAID_SHOUTOUT_MIN_VIEWERS` (weiterhin 3), statt fest im Code; soll später in die Einstellungen.
- Alle Twitch-Anfragen des Servers laufen über `lib/twitch-api.js` (ADR 0024, Issue #50): gedrosselt auf im Schnitt 3 je Sekunde (Spitze 20 auf einmal, z. B. für die EventSub-Abos beim Verbinden) und höchstens 200 je Minute; bei 401 einmal Token erneuern und neu versuchen, bei 429 bis zum Reset warten. Der Token liegt im Arbeitsspeicher, `tokens.json` wird nur beim Start gelesen und atomar geschrieben; es läuft höchstens eine Erneuerung zur Zeit, und der Server erneuert 10 min vor Ablauf von sich aus. `/token` liefert zusätzlich `expires_at`. Die Webkonsole zeigt in der Karte „Twitch“ die Anfragen der letzten Minute und das Kontingent laut Twitch (`twitch_api` in `/api/admin/overview`).
- Genaueres Protokoll der Subs: Sub-Ereignisse nennen Stufe, „geschenkt“ bzw. „nicht geschenkt“, Monate und gekaufte Dauer; Sub- und Resub-Ankündigungen nennen Prime bzw. Stufe und Monate. Andere Chat-Ankündigungen des eigenen Kanals (z. B. `gift_paid_upgrade`) erscheinen als „nicht ausgewertet“. Effekte und Zählung bleiben unverändert (ADR 0008, Nachtrag).
- `BOT_LOGIN_STATE_TTL_MS` heißt jetzt `LOGIN_STATE_TTL_MS` und gilt für beide Logins.
- Raid-Begrüßung und `!raidstats` senden über `sendChatMessage` (Kürzung auf 500 Zeichen, Prüfung von `is_sent`). Der Raid-Shoutout folgt nur, wenn Twitch die Begrüßung angenommen hat.
- Aufgeräumt nach der Code-Prüfung: `BDU_CHAT_MAX_CHARS` entfernt (gleich `CHAT_MAX_CHARS`), `formatDateDe` in `lib/uboat-crew.js` heißt `formatIsoDateDe`, die UBOAT-Module exportieren nur noch, was `server.js` nutzt, das BdU-Nutzerlimit löscht abgelaufene Einträge.

### Tests
- `shoutout-test` (B2) und `uboat-test` (N2, N3) warten auf das Ergebnis statt eine feste Zeit; auf dem langsameren CI-Rechner waren die Spielräume (300 ms bzw. 1,5 s) zu knapp. Die Prüfung, dass vor Ablauf der Ruhezeit nichts gelesen wird (N1), bleibt unverändert.
- Neuer Test `test/twitch-api-test.js` (Drosselung mit künstlicher Uhr, eine Token-Erneuerung zur Zeit, 401/429, Ratelimit-Header, App-Token, fester Token); `admin-test` prüft `expires_at` in `/token` und `twitch_api` in der Übersicht. Alle Tests laufen mit der echten Drosselung; Tests, die direkt nach dem Verbinden prüfen, warten das Ende des Verbindungsaufbaus ab. `twitch-api-test` prüft den Startfreibetrag.
- GitHub Actions: `.github/workflows/test.yml` führt bei jedem Pull Request und jedem Push auf `main` `npm ci`, `node --check server.js` und `npm test` aus (Ubuntu, Node 24, Zeitzone Europe/Berlin, nur Leserechte, keine Secrets). Der Test von `AuthServer.cmd` läuft dort nicht, er braucht Windows. Lokal laufen vor jedem Commit nur noch `node --check` und die Tests der geänderten Bereiche; die volle Testreihe läuft in der CI, gemergt wird nur bei grünem Lauf (AGENTS.md).
- Neuer Test `test/admin-test.js` (Zugriffsschutz, Herkunft, keine Secrets, Pfade außerhalb von `public/admin`, `/status` unverändert).
- Neuer Test `test/admin-format-test.js` (Zeitangabe in der Effektliste, auch über Mitternacht; Lichter der optionalen Module).
- `test/admin-test.js`: Szenarien `server-beenden` und `server-neustart` (abgelehnte Aufrufe, Exit-Code, zweiter Auftrag).
- Neuer Test `test/authserver-test.js` (die Schleife in `AuthServer.cmd` startet nur bei Code 75 neu).
- `test/admin-test.js`: Szenario `live-log` (Zugriff, Live-Zeilen, Bereinigung, Begrenzung des Puffers), Szenarien `fehler-protokoll` und `fehler-defekt` (Erhalt über Läufe, nur Fehler, Bereinigung, Begrenzung, defekte Datei), Szenario `whitelist` (Zugriff, Eingaben, Twitch-Fehler, Hinzufügen, Entfernen), Szenario `module` (Zugriff, Eingaben, Schalten, Speichern), Szenario `effekte` (alte Adressen 404, Zugriff, Eingaben, Umschalten).
- `test/k3-test.js` prüft jetzt `auto` und `off` über Webkonsole und Konsole und dass `manual` abgelehnt wird. Szenario `effekte-alt` in `test/admin-test.js`.
- Neue Tests `test/stats-test.js` und `test/stream-session-test.js`, Szenario `statistik` in `test/admin-test.js`.
- Bot-Test: Prüfung des Quelltexts (A22) ersetzt durch Verhaltenstests, dass `!raidstats` und Raid-Begrüßung auch mit Bot vom Broadcaster kommen.

### Documentation
- Release-Vorbereitung 1.2.0 (24.11.2026):
  - ARCHITEKTUR nennt die Topics-Endpunkte der Webkonsole und alle POST-Endpunkte.
  - OFFEN ist auf den Stand gebracht; Erledigtes steht mit Beleg im Archiv.
  - `npm audit`: 0 Schwachstellen.
  - Checkliste für den Teststream: #96.
- Inventur (14.11.2026): OFFEN.md nach Kategorien gegliedert (Live-Abnahmen, Sicherheit und Datenschutz, technische Schuld, Entscheidungen, Ideen), erledigte und überholte Punkte wortgleich mit Beleg in `docs/archiv/OFFEN-bis-2026-11-14.md`. Neu festgehalten: Server künftig nur lokal erreichbar, Widget-Schlüssel als Nahziel, LAN-Zugang später nur mit Schlüssel, Abfrage-Automatik als Idee, Lizenz entschieden. `stream-bericht.md` verweist für Umgesetztes auf `statistik.md`; BUGS.md mit OBS-Diagnose.
- ADR 0023, Nachtrag: Das Wetten-Widget 0.7.0 holt die Zuschauerzahl beim Server. Datenkatalog: Ergebniszeilen von Wetten-Widget und SpargelPoll, die die Widgets bis zur Umstellung (Issue #50) selbst in den Chat senden, und welche Widgets `/api/twitch/stream` und `/api/privacy/optouts` nutzen. OFFEN: Zuschauerzahl wird erfasst (Issue #51).
- Arbeitsablauf zwischen Server und Verbrauchern (Widgets, Stream-Deck-Plugin, Home Assistant): AGENTS.md mit Zuständigkeit, Prüfung vor jeder Aufgabe, Umgang mit Issues, Schnittstellenregeln, Übergabe und Statusstufen sowie „Wo was steht“. Verbraucher melden Serverbedarf als Issue, die Server-Session ändert die Specs. Code, Tests und Doku im selben Pull Request. FAHRPLAN Regeln 1 und 4 entsprechend angepasst, neue Regel 6: Fahrplan nur nach Bestätigung durch den Nutzer ändern. Neu: Vorlagen `.github/ISSUE_TEMPLATE/serveranforderung.md` und `.github/pull_request_template.md`.
- ADR 0019 (Grundgerüst der Statistik). AGENTS.md: Produktausrichtung (Grundfunktion ohne Module, Home Assistant optional, Dateigrößen in der Cloud). Spec `effekt-queue.md`: Home Assistant auch ohne den Server auslösen.
- OFFEN: Ausbau der Webkonsole und spätere Module vorgemerkt (mehr Einstellungen, Soldbuch, Trennung von Modulen und Grundeinstellungen, Bot-Timer, Channel-Emotes, ESP32-Monitor, Chat-Auswertung).
- Neue Spec `statistik.md`: Ziele für Statistik und Endscreen, geprüfte Twitch-Angaben, offene Fragen. Noch kein Code.
- Konzept der Webkonsole: ADR 0018, Spec `webkonsole.md`, Nachträge in ADR 0006 und 0010, Vorgaben zum Streamlog in OFFEN. Noch kein Code.
- ADR 0013 (Nachtrag), ARCHITEKTUR, Spec `bot-account.md`, OFFEN (K1). Neuer Test `test/login-test.js`.
- Doku-Lücken aus der Code-Prüfung: KONTEXT mit eigenen Abschnitten zu DerBdu und UBOAT-Soldbuch; ARCHITEKTUR mit Zugriffsschutz-Funktionen, `armKeepalive`, `MODULE_NAMES`, `WHITELIST_CHECK_LABELS`; Status der Specs `bdu-chat`, `bot-account`, `uboat-personalakte` aktualisiert; README nennt Modul-Schalter und Login nur am Streaming-PC.
- Neue Übersicht `docs/adr/README.md`: ADRs nach Themen gruppiert, je ein Satz, Verweise und Herkunft, Anleitung für neue ADRs; Verweis in README und AGENTS.md.
- KONTEXT: Enigma-Widget steht ab 1.3.1 unter MIT (vorher CC-BY 4.0).
- KONTEXT: Widget-Tabelle mit Repositories und Ständen (SpargelPoll 0.8.2, CoinFlip 0.1.0, Enigma 1.3.0); Quelle „Genereller Kontext“ am 08.11.2026 abgeglichen.
- Abgleich mit Enigma-Widget 1.3.0 (Schnittstelle unverändert): Spec `bdu-chat.md` mit neuem Abschnitt „Verhalten des Widgets“, Einleitung nennt DerBdu statt nur „FT vom BdU“, `hello`-Ereignis beschrieben; OFFEN und KONTEXT nennen die aktuelle Widget-Version.

### Fixed
- Späte Twitch-Ereignisse überschrieben den neueren Stand (Live-Stream vom 17.11.2026): Ein „archived“ der vorigen Abstimmung, das eintraf, als die nächste schon lief, ersetzte für unter einer Sekunde den laufenden Stand am Endpunkt; nach dem Ende eines Sub-Goals setzte ein spätes Progress den Status wieder auf aktiv. Jetzt ersetzt ein Ereignis einer früher begonnenen Wette, Abstimmung oder eines früher begonnenen Ziels nie den neueren Stand, und ein beendetes Sub-Goal wird nicht wieder aktiv (`lib/live-state.js`, `handleGoalEvent`; Specs `wetten-abstimmungen.md`, `sub-goal-counter.md`). `subgoal_cache.json` merkt sich dafür zusätzlich `startedAt`.
- `/api/twitch/prediction/current`: `locksAt` und `endsAt` fehlten immer, weil der Server die nicht vorhandenen Twitch-Felder `locks_at`/`ends_at` las. Jetzt `locksAt` = Erstellung + Wettdauer, `endsAt` = Zeitpunkt der Auflösung bzw. des Abbruchs. Neu, abwärtskompatibel: `lockedAt`, `endedAt`, `predictionWindow`, `winningOutcomeId` (Sieger statt Raten nach den meisten Punkten) und je Ausgang `color` und `topPredictors`. `channelPoints` liest nur noch `channel_points`. Test `test/prediction-test.js` (Issue #38). Die Feldnamen stammen aus der Twitch-Doku; Bestätigung mit einer echten Wette steht aus.


## [1.1.5] – 2026-11-07

Versionsnummer nach Wahl des Nutzers: Version 1.2 bleibt der geplanten Webkonsole vorbehalten. Nach Semantic Versioning wären die neuen Funktionen eine Minor-Version (1.2); 1.1.2 bis 1.1.4 gibt es nicht.

### Added
- UBOAT-Soldbuch: Chat-Befehl `!soldbuch` (auch `!Soldbuch`) antwortet (als Reply) mit dem Soldbuch des eigenen Crewmitglieds aus dem neuesten UBOAT-Spielstand: Name mit Jahrgang, Typ, Offiziersklasse, Stufe und Erfahrung (nur Offiziere und Kommandant), Auszeichnungen, Charakterzüge und Fähigkeiten (deutsche Spielnamen), ggf. Todesdatum; „Der Eintrag ist aktuell.“, wenn der Spielstand höchstens 60 min alt ist (keine Zeitangabe). Dazu „an Bord“ bzw. „in Reserve“ (Feld `status`, Werte im Spielcode bestätigt) und „verwundet“ bzw. „im Krankenhaus“ (Zustände mit `IWoundedStatus` im Spielcode, noch nicht an einem echten Verwundeten erprobt). Kein passendes Crewmitglied: keine Chat-Antwort, nur Hinweis in der Konsole. Nur in der Twitch-Kategorie UBOAT, je Zuschauer einmal pro Minute. Zuordnung über den Namen (ohne Rücksicht auf Groß-/Kleinschreibung, Leerzeichen, Umlaute) oder `uboat_crew_map.json`. Der Server liest den Saves-Ordner nur (`UBOAT_SAVES_DIR`), erst nach 3 s Ruhe, und behält bei defekten Dateien den letzten gültigen Stand. Neu: `lib/uboat-save.js`, `lib/uboat-crew.js`, Endpoint `/api/uboat/crew`, Felder `uboat_*` in `/status`, Konsolenbefehle `uboat show|reload|map|unmap`, EventSub `channel.update` für die Kategorie (ADR 0016).

- Modul-Schalter: Konsolenbefehle `bdu activate|deactivate` und `uboat activate|deactivate` schalten BdU-Chat bzw. UBOAT-Soldbuch ein und aus. Der Zustand steht in `modules.json` und gilt auch nach einem Neustart (fehlt die Datei: beide an). Deaktiviert werden die Chat-Befehle still ignoriert (nur Konsolenzeile); beim Deaktivieren des BdU-Chats werden offene Anfragen verworfen. Anzeige in der Startmeldung, in `bdu show`/`uboat show` und in `/status` (`modules`).

- Bot-Account „DerBdu“: BdU-Antworten (inkl. Warnung und Funkstille-Ansage) und Soldbuch kommen vom Bot statt vom Broadcaster, gesendet mit App-Access-Token, damit Twitch das „Chat Bot“-Abzeichen zeigt. DerBdu postet BdU-Antworten ohne „FT vom BdU: “; das Präfix steht nur noch davor, wenn der Broadcaster sendet. Einmalige Freigabe über `/login-bot` (nur lokal); gespeichert werden nur ID und Name in `bot.json`, keine Bot-Tokens. Lehnt Twitch den Bot ab (z. B. fehlende Moderatorrolle), sendet der Broadcaster. Konsolenbefehle `bot show` und `bot remove`, Felder `bot_*` in `/status` (ADR 0017).

### Changed
- `sendChatMessage` kann als Reply posten und kürzt auf 500 Zeichen (`CHAT_MAX_CHARS`).
- Versionsnummer in `package.json`/`package-lock.json` auf 1.1.5.

### Fixed
- Tests: Unter Windows brachen alle älteren Tests beim Aufräumen mit `EPERM` ab, weil der Prozess noch im zu löschenden Arbeitsverzeichnis stand; sie wechseln jetzt vorher heraus.

### Documentation
- ADR 0016 (UBOAT-Crew aus dem Spielstand), Spec `uboat-personalakte.md`, ARCHITEKTUR, OFFEN, `.env.example`.
- Modul-Schalter in ARCHITEKTUR, Spec `bdu-chat.md` und `uboat-personalakte.md`.
- ADR 0017 (Bot-Account DerBdu), Spec `bot-account.md`, ARCHITEKTUR, OFFEN (inkl. Vorgaben zum Stream-Bericht).

## [1.1.1] – 2026-11-06

Wartungs-Version ohne Codeänderung am Server.

### Added
- Tests mit Attrappen im Repository (`test/`, `npm test`): K3, Shoutouts und Startanzeige, belegter Port, `/status`, EventSub-Keepalive, K9, Jahresbasis der Raid-Statistik, Aktivitätsprüfung und Hinweis beim Whitelist-Shoutout; kein Netzwerk, eigenes temporäres Arbeitsverzeichnis je Test.

### Changed
- Versionsnummer in `package.json`/`package-lock.json` auf 1.1.1 (der Tag `1.1` trägt dort noch 1.0.0).
- CHANGELOG nach Versionen aufgeteilt.

### Documentation
- AGENTS.md: `npm test` als Pflicht-Check vor jeder Auslieferung, Muster für neue Tests in `test/`.

## [1.1] – 2026-11-06

Enthält #10, #11 und #12.

### Added
- EventSub-Keepalive: Bleibt länger als `keepalive_timeout_seconds` plus 5 s jede Nachricht von Twitch aus, gilt die Verbindung als still abgebrochen, wird getrennt und neu aufgebaut (Konsolenhinweis). Vorher hätte der Server bis zum Neustart keine Ereignisse mehr erhalten.
- Whitelist-Shoutout nur an aktive Streamer: gerade live oder neuestes Video (Übertragung, Highlight, Upload) höchstens 40 Tage alt (`SHOUTOUT_ACTIVITY_WINDOW_DAYS`, ADR 0015). Testphase: bei unklarer Aktivität trotzdem Shoutout (`SHOUTOUT_ACTIVITY_STRICT = false`). Streamer, die beim Chatten selbst live sind, erhalten keinen Shoutout. Vor dem Shoutout der Chat-Hinweis „Welch netter Besuch! Wir begrüßen @<name>! Dort gab es zuletzt <Spiel>. Lasst gern mal nen Follow da!“ (ohne Datum). Auffälligkeiten (live, inaktiv, unklar) landen im Prüfprotokoll `whitelist_checks.json`, Konsolenbefehl `whitelist checks`. Raid-Shoutouts unverändert.

### Changed
- Raid-Statistik ab 2027 je Kalenderjahr statt je Quartal (`RAID_YEARLY_FROM_YEAR`, ADR 0012 geändert); Texte sagen dann „in diesem Jahr“. 2026 bleibt quartalsweise, bestehende Daten bleiben erhalten.

### Fixed
- `/status`: `bdu_silence_until` zeigt nach Ablauf einer Funkstille `null` statt der alten Uhrzeit (OFFEN.md K9).
- Konsolenhilfe nennt auch `whitelist add <id>` (Name wird aufgelöst).
- Raid-Begrüßung ohne Spielinfo: „ein unbekanntes Spiel“ bzw. „einem unbekannten Spiel“ je nach Satz statt immer „einem unbekannten Spiel“ (vorher grammatisch falsch in zwei von drei Varianten).

### Documentation
- AGENTS.md: Pflicht-Check vor dem Commit (`git diff --cached --stat`, Änderungen an mehreren Dateien ganz oder gar nicht).
- ADR 0015 (Aktivitätsprüfung, Chat-Hinweis und Prüfprotokoll beim Whitelist-Shoutout).

### Planned
- Stream-Bericht mit Clip-Kandidaten und Spielbewertung: Spec `docs/specs/stream-bericht.md` (Vorlage des Nutzers, mit Abgleich gegen Code und ADRs; Bericht in zwei Teilen: Stream-Dokumentation inkl. Raids, Follows, Subs, Gifts, Hype Trains, Watch-Serien, Top 10 der Chatter, Whitelist-Auffälligkeiten, Spielbewertung; Clip-Kandidaten; Abstimmung bevorzugt über zwei Kanalpunkte-Belohnungen), Eintrag in `docs/OFFEN.md`. Bot „DerBdu“ wird als normaler Bot geführt.

## [1.0] – 2026-11-05

In mehreren Livestreams (03.–05.11.2026) erprobter Stand.

### Added
- `/status` liefert `pid` und `started_at`, die Startanzeige nennt die Prozess-ID samt `taskkill`-Befehl. So ist erkennbar, welcher Prozess antwortet (05.11.2026).
- `AuthServer.cmd` (Windows-Start im eigenen Konsolenfenster, vom Stream-Deck-Skript genutzt, bisher nur lokal) im Repository, Titel und Banner mit neuem Namen; `.gitattributes` sorgt für CRLF-Zeilenenden. `.gitignore` schließt Token-Sicherungen (`*tokens*.json`) aus. README: Hinweis zu OneDrive und Git.
- BdU-Chat `!BdU <Text>` (ADR 0014, `docs/specs/bdu-chat.md`): Server prüft Limits (1 Anfrage je 3 min, 3 je Nutzer in 30 min, Warnung „Funkverkehr einschränken, Feind peilt ein!“ höchstens 1× je 10 min, Tagesobergrenze 60), reicht angenommene Anfragen per Server-Sent Events (`GET /api/bdu/stream`) an das Enigma-Widget weiter und postet dessen Antwort (`POST /api/bdu/answer`) als „FT vom BdU: …“ (Reply). Funkstille bei erschöpftem KI-Kontingent (30 min bzw. bis Streamstart) mit einmaliger Ansage. Beide Endpoints nur lokal. Konsole `bdu show`, `bdu silence off`; `/status` mit `bdu_widget_connected`, `bdu_silence_until`. Getestet mit Attrappen (35/35), Ende-zu-Ende mit dem Widget (18/18) und im Livestream (03.11.2026).
- OAuth2-Login (`/login`, `/callback`), Token-Speicher und Auto-Refresh mit 5-Minuten-Puffer, `/token`, `/status`.
- Predictions-API `/api/twitch/prediction/current`.
- EventSub-WebSocket mit `channel.raid`, `channel.chat.message`, `stream.online`, Auto-Reconnect nach 5 s.
- Raid-Begrüßung mit Warteschlange (90 s Abstand), Quartals-Statistik in `raids.json`, Textbausteine mit Zufallsvarianten.
- Mod-Befehl `!raidstats` mit 30 s Cooldown.
- Shoutouts über die Helix-API, automatisch bei Raids ab 3 Zuschauern.
- Whitelist mit Konsolenbefehlen und Auto-Shoutout bei der ersten Chat-Nachricht je Session.
- Sub-Goal-Counter (`/api/twitch/subcounter`, `subgoal_cache.json`, Konsolenbefehle `subgoal refresh|show`).
- Subscriptions `channel.subscribe`, `channel.subscription.gift`, `channel.subscription.message`, `channel.follow` (v2).
- Effekt-Queue mit Bündelung, Mindestabstand, Modi `auto`/`manual`/`off`, Home-Assistant-Webhook, Konsole `effects mode|show`.
- Event-Log (`events.json`, `/api/homeassistant/events`, `events show`).
- Logging-Entrauschung (`logIfChanged`, HTTP-Logger).
- Subscription `channel.chat.notification` mit `handleChatNotification`.
- Entdoppelung über `message_id`, Sub- und Follow-Zeitfenster.
- `package.json` mit `npm start`, `npm run check`, `engines.node >= 18`, dazu `package-lock.json`.
- Konstanten `EVENTSUB_WS_URL` und `EVENTSUB_RECONNECT_DELAY_MS`.
- `/token` liefert zusätzlich `client_id`, damit Widgets keine IDs selbst pflegen müssen.
- Umgebungsvariable `CORS_ORIGINS` (erlaubte Widget-Herkünfte, `*` als Notschalter), Anzeige in Startmeldung und `/status` (`allowed_origins`).
- `/token` loggt einmal je Herkunft, an welche Widget-Herkunft der Token ausgegeben wurde.

### Changed
- Shoutout-Ablehnungen „Kanal nicht live“ (400) und „Twitch-Wartezeit“ (429) als kurzer Hinweis statt als Fehlerausgabe; `sendShoutout` liefert `true`/`false`.
- Startanzeige: abgelaufener Token als „abgelaufen – wird beim ersten Zugriff automatisch erneuert“ statt negativer Minuten; neue Zeile, ob `HA_WEBHOOK_URL` eingetragen ist (ohne die Adresse).
- Alle Antworten mit `Cache-Control: no-store`, damit OBS-Browser-Sources keine alten Antworten (z. B. von `/token`) aus dem Cache verwenden.
- ADR 0003 präzisiert: Widgets dürfen mit dem Server-Token Helix direkt aufrufen.
- Shoutouts vom Chat-Befehl auf `POST /helix/chat/shoutouts` umgestellt.
- Sub- und Gift-Effekte werden nicht mehr von `channel.subscribe`, `channel.subscription.message` und `channel.subscription.gift` ausgelöst, sondern von `channel.chat.notification`. Ein Gift-Bomb erzeugt einen Effekt.
- Die frühen Sub-Events aktualisieren nur noch den Sub-Goal-Cache.
- Projekt umbenannt in „Twitch Companion JS server“ (README, Startmeldung, `package.json`).
- `.env.example` mit Erklärung jedes Scopes.
- Doku: `docs/KONTEXT.md` (Einordnung im Ökosystem), Arbeitsweise in AGENTS.md, Abgleich mit dem Gesamtkontext in OFFEN.md.

### Fixed
- Start bei belegtem Port bricht jetzt mit Fehlermeldung ab. Vorher meldete der zweite Start „Server läuft auf …“ und lief ohne HTTP-Teil, aber mit eigener EventSub-Verbindung weiter (Express 5 ruft den `listen`-Callback auch im Fehlerfall auf). Folge: zwei Server parallel, Widgets nur mit dem ersten verbunden (05.11.2026).
- Effekt-Modus `off` verwirft jetzt auch eine wartende Bestätigung im Modus `manual`. Vorher löste `/api/effects/confirm` den Effekt trotz `off` aus. Umschalten per HTTP und Konsole über die gemeinsame Funktion `setEffectMode()` (OFFEN.md K3, docs/BUGS.md).
- Kein zweiter Shoutout mehr für einen Raider, der danach im Chat schreibt und auf der Whitelist steht (Twitch lehnte mit 429 ab, Livestream 03.11.2026). Der Raid-Shoutout trägt den Raider in `shoutedOutThisSession` ein; scheitert er, darf die Whitelist es erneut versuchen.
- Falscher EventSub-Typ `channel.stream.online` durch `stream.online` ersetzt.
- Konsolenbefehle durch korrigierte Regex und bereinigte Escapes wieder erkannt.
- Log-Spam bei Polling reduziert.
- Doppelte und zu frühe Sub-/Gift-Effekte (siehe Changed).
- `session_reconnect`: neue Verbindung erhält Event-Handler, alte wird erst nach dem Welcome geschlossen, kein doppelter Neuaufbau mehr (siehe docs/BUGS.md).

### Security
- CORS nicht mehr für alle Herkünfte offen: Browser-Anfragen fremder Webseiten werden mit 403 abgelehnt. Vorher konnte jede im Browser des Streaming-PCs geöffnete Webseite den Access-Token über `localhost:3000/token` lesen.
- `/token` antwortet nur noch auf lokale Aufrufe über `localhost`/`127.0.0.1` (kein Abruf aus dem LAN, Schutz vor DNS-Rebinding). Siehe ADR 0013.
- Hinweis: Neuere OBS-Versionen sperren Widgets, die als „Lokale Datei“ eingebunden sind, den Zugriff auf `localhost`. Widgets per URL `file:///…` einbinden (docs/BUGS.md).

### Documentation
- `CLAUDE.md` importiert `AGENTS.md`, damit Claude Code die Regeln in jeder Sitzung lädt.
- BdU-Chat-Befehl `!BdU`: ADR 0014, `docs/specs/bdu-chat.md`, Eintrag in `docs/OFFEN.md`.
- Doku-Abgleich mit dem Code (Nov. 2026): ADR 0002 und 0007 zum EventSub-Reconnect präzisiert, Antwort von `POST /api/bdu/answer` bei `quota`, Erkennung des Tageskontingents („täglich“), Konsolenhilfe ohne `whitelist add <id>`, BdU-Chat in README und `.env.example`, neuer offener Punkt K9 (`bdu_silence_until` in `/status`).

### Planned
- Vorgemerkt in `docs/OFFEN.md` („Ausbau zur Plattform“): Server-Konsole im Browser, Sicherheitsprüfung, Auslieferung der Widgets als optionale Module, öffentliche Veröffentlichung für andere Streamer.

### Hinweis
- Die 40-Tage-Aktivitätsprüfung für Shoutouts existierte nur in einem anderen, nicht mehr auffindbaren Branch und ist in 1.0 nicht enthalten; in 1.1 neu umgesetzt (ADR 0015).

[Unreleased]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.2.0...HEAD
[1.4.0]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.3.0...1.4.0
[1.3.0]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.2.0...1.3.0
[1.2.0]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.1.5...1.2.0
[1.1.5]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.1.1...1.1.5
[1.1.1]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.1...1.1.1
[1.1]: https://github.com/BombingFritz/Twitch-Companion-JS-server/compare/1.0...1.1
[1.0]: https://github.com/BombingFritz/Twitch-Companion-JS-server/releases/tag/1.0
