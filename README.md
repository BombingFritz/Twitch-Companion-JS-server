# Twitch Companion JS server

Node.js/Express-Dienst für Twitch-OAuth2 mit automatischem Token-Refresh. Er hält eine EventSub-WebSocket-Verbindung und automatisiert Raid-Begrüßungen, Shoutouts, eine Whitelist sowie Licht-Effekte über einen Home-Assistant-Webhook. Browser-Widgets (z. B. OBS-Overlays) lesen Daten über HTTP-Endpoints dieses Servers und benötigen keine eigenen Twitch-Secrets.

## Setup

Hinweis: Liegt der Projektordner in OneDrive o. Ä., werden `.env` und `tokens.json` (Zugangsdaten) mit synchronisiert. Im Betrieb bisher ohne Probleme. Meldet Git Fehler (z. B. `index.lock`, beschädigtes Repository), den Klon außerhalb des Sync-Ordners neu anlegen und die Laufzeitdateien hineinkopieren.

1. Node.js installieren, mindestens Version 24. Nur damit laufen Tests und Betrieb; ältere Versionen werden nicht geprüft.
2. Abhängigkeiten installieren: `npm install` (liest `package.json` und `package-lock.json`).
3. `.env` anlegen: `cp .env.example .env`, Werte eintragen. `REDIRECT_URI` muss exakt der Twitch-Developer-Console entsprechen.
4. Syntax prüfen: `npm run check` (prüft alle projekteigenen JS-Dateien mit `node --check`). Optional alle Tests: `npm test` (Attrappen statt Twitch und Home Assistant, eigenes temporäres Verzeichnis, rührt die Laufzeitdateien nicht an; etwa 3 Minuten)
5. Starten: `npm start` (entspricht `node server.js`), unter Windows alternativ per Doppelklick auf `AuthServer.cmd` (eigenes Konsolenfenster, bleibt nach einem Absturz offen, nur so geht der Neustart aus der Webkonsole; so startet auch das Stream-Deck-Skript den Server)
6. Einmalig anmelden: `http://localhost:3000/login` im Browser öffnen.
7. Prüfen: `http://localhost:3000/TwitchCompanionAdmin` (Webkonsole) oder `http://localhost:3000/status`

## Aufbau

Kern und Module nach ADR 0027; Einzelheiten in [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

- `server.js` setzt nur zusammen: Kern erzeugen, Module anmelden, starten. Eigene Funktionen, Routen oder Empfänger gehören nicht hinein; das prüft der Architekturtest.
- `core/`: Dienste, die mehrere Bereiche brauchen, z. B. Konfiguration, Log, Zugriffsschutz, Login und Twitch-Zugriff, EventSub, Chat, Kategorie und Chat-Abo des eigenen Kanals, Effekte, Statistik, gemeinsamer Stand und Start.
- `modules/<name>/`: je Funktionsbereich ein Modul.
  - **Basismodule** sind immer geladen: Chat-Brücke, Name und Version der Verbraucher, Webkonsole.
  - **Zusatzmodule** lassen sich weglassen, einige auch per Schalter ein- und ausschalten.
  - Jedes Modul hat eine Vergleichsdatei `vertrag.json` und einen Test ohne Gesamtserver in `test/module/<name>-test.js`.
- `lib/`: reine Logik ohne Express und Twitch.
- `public/admin/`: Seite der Webkonsole.

## Features

- OAuth2 mit Auto-Refresh (Login nur am Streaming-PC). Den Twitch-Token gibt der Server standardmäßig nicht an Widgets aus; für ältere Widgets, die ohne Token nicht starten, gibt es einen Notschalter in der Webkonsole (`/token`, ADR 0029, Spec `docs/specs/token-ausgabe.md`)
- Wette, Abstimmung, Sub-Goal und Zuschauerzahl für Widgets: der Server führt den Stand über EventSub, die Widgets lesen den letzten Stand mit Zeitstempel, ohne selbst Twitch zu fragen (ADR 0023, 0024, Spec `docs/specs/wetten-abstimmungen.md`)
- Ergebniszeilen von Wette und Abstimmung im Chat, je Zeile abschaltbar (`results <prediction|poll> on|off` oder Webkonsole)
- Stream-Statistik: Ablauf, Zahlen und Zuschauerverlauf je Stream, Bericht und Server-Log je Stream in `stream_reports/` (das Log 3 Monate lang), Glückspilz des Abends aus den Wetten, Reiter „Statistik“ in der Webkonsole (ADR 0019, Spec `docs/specs/statistik.md`)
- Intro-Topics: abhakbare Themenliste fürs Intro, angezeigt vom CheckTalk-Widget, bedient per Stream Deck, Konsole (`topics`) oder Webkonsole (ADR 0020, 0021, Spec `docs/specs/intro-topics.md`); Übersicht für das Stream-Deck-Plugin unter `/api/deck` (Spec `docs/specs/stream-deck.md`)
- Zeitversatz der PC-Uhr gegenüber Twitch: Der Server misst ihn an den EventSub-Nachrichten, gibt ihn an die Widgets für Wette und Abstimmung weiter und warnt ab 3 s; Konsole `clock show|sync` (Issue #77)
- Widgets und Plugins melden Name und Version; die Webkonsole zeigt sie mit Licht in der Leiste „Widgets und Plugins“, Konsole `widgets show` (Spec `docs/specs/verbraucher-kennung.md`). Fehler und Hinweise der Widgets erscheinen im Server-Log, Debug-Meldungen je Widget schaltbar (Einstellungen oder `widgets debug <name|alle> on|off`, Spec `docs/specs/widget-meldungen.md`)
- Chat-Brücke für lokale Verbraucher wie die RimWorld-Mod und CoinFlip: Chatbefehle und eingehende Raids empfangen, Nachrichten senden, aktive Chatter und Kategorie lesen, Abstimmungen starten (ADR 0025, Spec `docs/specs/chat-bruecke.md`)
- Raid-Begrüßung mit Warteschlange, Quartals-Leaderboard, `!raidstats`
- Shoutouts über die Helix-API (Raid ab 3 Zuschauern, Whitelist nur an Streamer, die in den letzten 40 Tagen aktiv waren)
- Effekt-Queue, in der Webkonsole oder per Konsole ein- und ausschaltbar, mit optionalem Home-Assistant-Webhook (Hooks lassen sich zusätzlich selbst auslösen, z. B. per Stream-Deck-Multi-Aktion, siehe `docs/specs/effekt-queue.md`)
- Event-Log (Follow/Sub/Gift) und Konsolenbefehle
- BdU-Chat `!BdU <Text>`: Funksprüche aus dem Chat, beantwortet vom Enigma-Widget (KI), gepostet von DerBdu bzw. ohne Bot als „FT vom BdU: …“ (ADR 0014, 0017)
- UBOAT-Soldbuch `!soldbuch`: Zuschauer erhalten die Daten ihres Crewmitglieds aus dem neuesten UBOAT-Spielstand, nur in der Kategorie UBOAT (optional über `UBOAT_SAVES_DIR`, ADR 0016)
- Stream-Kartei: öffentliche Website mit der UBOAT-Crew (Soldbücher mit Lebenslauf, Orden, Leistungen und Feindfahrten je Person), Boot, Karriere, Versenkungen und Ehrentafel sowie dem Stand der RimWorld-Kolonie, den die Mod schickt; auch wenn Stream und Server aus sind (optional über `STREAM_KARTEI_REPO`/`STREAM_KARTEI_TOKEN`, ADR 0026, Spec `docs/specs/stream-kartei.md`). Feindfahrten je Person und Lebensläufe hält der Server selbst nach, auch über Umbenennungen; ältere Spielstände liest `uboat nachlesen` nach (erst Vorschau, dann `uboat nachlesen übernehmen`); `uboat verlauf <Name>` zeigt Feindfahrten, frühere Namen und Lebenslauf einer Person
- Bot-Account „DerBdu“: sendet BdU- und Soldbuch-Nachrichten mit „Chat Bot“-Abzeichen; einmalig `/mod DerBdu` und `http://localhost:3000/login-bot` als DerBdu. Der Absender ist je Chat-Funktion einstellbar (Bot oder Broadcaster, `bot sender` oder Webkonsole) (ADR 0017, Spec `docs/specs/bot-account.md`)
- `!privat` (oder `$privat`): Zuschauer erscheinen auf eigenen Wunsch in der Stream-Statistik nur noch als „Anonymer Zuschauer“, auch rückwirkend; derselbe Befehl schaltet zurück. Widgets erhalten die Liste über `/api/privacy/optouts` (ADR 0022)
- Modul-Schalter: BdU-Chat, UBOAT-Soldbuch, Intro-Topics und Stream-Kartei in der Webkonsole oder per Konsole ein- und ausschalten (`bdu|uboat|topics|kartei activate|deactivate`), bleibt nach Neustart erhalten
- Webkonsole `http://localhost:3000/TwitchCompanionAdmin`: nur am Streaming-PC. Übersicht mit Knöpfen zum Beenden und Neustarten des Servers und „Streamlog beenden“; Reiter Live-Log mit Fehlerprotokoll, Einstellungen (Effekte an/aus, Modul-Schalter, Chat-Absender, Ergebniszeilen, Token-Ausgabe), Whitelist, Statistik mit Stream-Berichten und Topics. Weitere Bereiche folgen (ADR 0018, 0019, Spec `docs/specs/webkonsole.md`)

## Dokumentation

- [AGENTS.md](AGENTS.md) – Regeln für KI-Assistenten (`CLAUDE.md` importiert sie für Claude Code)
- [docs/KONTEXT.md](docs/KONTEXT.md) – Einordnung im Stream-Ökosystem
- [docs/VERBRAUCHER.md](docs/VERBRAUCHER.md) – wer den Server nutzt, Regeln und Kennung für Widgets, Plugins und Mods
- [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md) – Ist-Zustand
- [docs/adr/](docs/adr/) – Architekturentscheidungen, nach Themen geordnet in [docs/adr/README.md](docs/adr/README.md)
- [docs/specs/](docs/specs/) – Feature-Specs
- [docs/DATENKATALOG.md](docs/DATENKATALOG.md) – welche Daten wozu gespeichert oder weitergegeben werden
- [docs/FAHRPLAN.md](docs/FAHRPLAN.md) – Reihenfolge über mehrere Repositories
- [docs/BUGS.md](docs/BUGS.md) – Fehlerhistorie
- [docs/RELEASE.md](docs/RELEASE.md) – Checkliste je Release, abgehakt im Issue aus der Vorlage „Release“
- [test/](test/) – Tests mit Attrappen, Start mit `npm test`; laufen auch automatisch bei jedem Pull Request (GitHub Actions)
- [Issues](https://github.com/BombingFritz/Twitch-Companion-JS-server/issues) – offene Punkte, geordnet mit den Labels `prio: jetzt`, `prio: bald` und `wartet` (frühere Liste: [docs/archiv/OFFEN-bis-2026-12-11.md](docs/archiv/OFFEN-bis-2026-12-11.md))
- [CHANGELOG.md](CHANGELOG.md)
- [CONTRIBUTING.md](CONTRIBUTING.md) – Mitarbeit, Anforderungen und Fehler melden
- [SECURITY.md](SECURITY.md) – Sicherheitslücken privat melden

## Lizenz

Der Server steht unter der **PolyForm Perimeter License 1.0.1** ([LICENSE.md](LICENSE.md)). Nutzen, ändern und weitergeben ist erlaubt, auch für eigene Streams. Nicht erlaubt ist, anderen ein Produkt anzubieten, das mit dem Server konkurriert, auch kostenlos. Das ist eine quelloffene, aber keine Open-Source-Lizenz. Wer Kopien weitergibt, gibt die Lizenz und die Zeile `Required Notice: …` oben in `LICENSE.md` mit.

Die Widgets und das Stream-Deck-Plugin sind eigenständige Projekte in eigenen Repositories unter der MIT-Lizenz. Die Abhängigkeiten in `package.json` stehen unter MIT, ISC oder BSD.
