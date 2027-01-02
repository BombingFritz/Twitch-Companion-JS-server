# Kontext: Einordnung im Stream-Ökosystem

Quelle: „Genereller Kontext Fritz, Okt. 2026“ (vom Nutzer gepflegtes Word-Dokument, am 08.11.2026 mit dem Stand von Server, Enigma- und Polling-Widget abgeglichen). Die Quelle ist eine lebendige Beschreibung und keine technische Spezifikation. Hier steht nur, was für diesen Server relevant ist. Bei Abweichungen gilt der Code (siehe AGENTS.md); Konflikte standen bis zur Inventur am 11.12.2026 in [archiv/OFFEN-bis-2026-12-11.md](archiv/OFFEN-bis-2026-12-11.md) bzw. dessen Vorgänger unter „Abgleich mit dem Gesamtkontext“.

## Ziel des Ökosystems

Der Twitch-Stream soll interaktiver, immersiver und unterhaltsamer werden: Zuschauer-Interaktion (Widgets, Abstimmungen, Spiele, Chat-Reaktionen), Show-Effekte (Licht, WLED, Matter, später physische Effekte) und Stream-Automatisierung (Shoutouts, Raid-Begrüßung, Sub-Goals, Status). Schwerpunkt sind unter anderem U-Boot-Simulationen. Langfristig soll daraus eine zentrale, erweiterbare Infrastruktur werden („Stream-OS“) statt einzelner Tools.

## Rolle dieses Servers

Der Server ist die zentrale Software-Schnittstelle zwischen Twitch, den OBS-Widgets und Home Assistant:

```
Twitch (EventSub / Helix)
  └─ Twitch Companion JS server
       ├─ OBS-Browser-Widgets   (holen Daten über HTTP)
       ├─ Effekt-Queue           (an / aus)
       ├─ Bot-Account „DerBdu“   (sendet BdU- und Soldbuch-Antworten im Chat)
       └─ Home-Assistant-Webhook ──> Scripts, Szenen, WLED, Matter
UBOAT-Spielstände ──nur lesen──> Server (Soldbuch)
Browser am Streaming-PC ──HTTP──> Server (Webkonsole, u. a. Effekte an/aus)
Stream Deck ──────> Home Assistant, OBS (direkt, nicht über den Server)
Arduino / ESP32 ──> Home Assistant (ESPHome, Serial, Webhook) bzw. USB-HID an den PC
```

Physische Eingaben (ESP32/ESPHome, Zugschnurcontroller) und Lichteffekte vom Stream Deck laufen direkt über Home Assistant. Sie berühren diesen Server nicht.

## Laufzeitmodell

| System | Betrieb | Bezug zum Server |
|---|---|---|
| Home Assistant | dauerhaft | Empfänger des Webhooks `HA_WEBHOOK_URL` |
| Streaming-PC | bei Arbeit oder Stream | Host des Servers |
| Dieser Server | vor dem Stream per Startskript | – |
| OBS | per Startskript, nach dem Server | Browser-Widgets pollen den Server |
| WLED-Controller | per Startskript | nur indirekt über Home Assistant |
| Stream Deck | bei Stream oder Arbeit | ruft Effekt-Endpoints auf |
| Spiel UBOAT | bei UBOAT-Streams | schreibt Spielstände, die der Server liest |

Startreihenfolge laut Kontext: zuerst der Server, danach mit zeitlichem Abstand OBS und der WLED-Controller. So initialisieren die OBS-Browser-Widgets zuverlässig. Den Server selbst startet `AuthServer.cmd` aus diesem Repository (Windows, eigenes Konsolenfenster im Projektordner). Die Gesamtreihenfolge mit den Wartezeiten steuert ein Skript auf dem Stream Deck: Es startet `AuthServer.cmd`, danach OBS und den WLED-Controller (Nutzer, 04.11.2026). Das Stream-Deck-Skript liegt nicht in diesem Repository; Wartezeiten [UNGEKLÄRT].

## Nachbarsysteme und Schnittstellen

### Home Assistant
- Empfängt Webhooks im Schema `{type, count, meta, timestamp}` (siehe ARCHITEKTUR.md, „Home Assistant“) und leitet sie an Scripts, WLED und Matter weiter.
- WLED wird über HA-Entities gesteuert, nicht direkt über die WLED-API. Der Server spricht deshalb nur Home Assistant an.
- Läuft auf einem eigenen Gerät im Heimnetz (Home Assistant OS), Fernzugriff nur über Tailscale, keine Home-Assistant-Cloud. Konfiguration und Doku: Repository `HomeAssistant-Hasi-` (privat), Licht- und Streaming-Teil in `docs/server/UEBERSICHT.md`, Abschnitt 6 (Stand 21.12.2026). Was die Automation auswertet: [VERBRAUCHER.md](VERBRAUCHER.md).
- Abgleich mit diesem Repository (21.12.2026): Eine ESPHome-Integration ist in Home Assistant nicht eingerichtet; die ESP32-Anbindung oben ist geplant, nicht in Betrieb. Wie die Stream-Deck-Multi-Aktion Home Assistant aufruft, ist [UNGEKLÄRT] (#222): Der einzige Webhook nimmt nur `POST` an, die eingebaute Stream-Deck-Aktion „Website“ sendet nur `GET` (ADR 0020), und laut Beschreibung dort startet dieser Webhook nur das Skript für `follow`, `sub` und `gift`, keine Playlist (anders als in `specs/effekt-queue.md`, „Home Assistant auch ohne den Server auslösen“).
- Geplant: aufwendigere Lichtszenen je Eventtyp, Nebelmaschine, Aktoren für Interaktions-Gags. Für den Server heißt das: neue `type`-Werte über den Effektdienst `effects.schedule()` (`core/effects.js`), das Schema bleibt gleich.

### OBS-Widgets
| Widget | Zweck | Status laut Kontext |
|---|---|---|
| Polling-Widget (SpargelPoll) | Abstimmungen mit Branding, Animation, Sound; Referenz für neue Widgets. Repository `BombingFritz/TwitchPoll` (öffentlich), Stand 1.1.2 (am Server gemeldet, 09.12.2026): Stand der Abstimmung über `/api/twitch/poll/current`, die Ergebniszeile sendet der Server | aktiv |
| Wetten-Widget | Wetten (Predictions) mit Quoten, Handelsschluss und Ergebnis. Repository `BombingFritz/TwitchPredictionWidget`, Stand 0.8.4 (gemeldet 09.12.2026): Stand über `/api/twitch/prediction/current`, die Ergebniszeile sendet der Server | aktiv |
| Coinflip-Widget | Entscheidungshilfe, auch bei Poll-Gleichstand. Repository `BombingFritz/CoinFlip` (privat), Stand 0.8.0 (gemeldet 09.12.2026), Chat über die Chat-Brücke des Servers | aktiv |
| Enigma-Widget | immersive Kommunikation für U-Boot-Streams; Repository `BombingFritz/Uboat-Widget` (öffentlich, MIT ab 1.3.1). Ab 1.2.0 Chat-Modus über den Server (`!BdU`, ADR 0014), Stand 1.5.0 (24.11.2026); funktioniert ohne Server, der Chat-Modus ist dort optional und eingeklappt | aktiv |
| Companion-Widget | Anzeige und Steuerung von Sub-Goals, Effekten, Server-Daten | geplant / in Arbeit |
| CheckTalk-Widget (Intro-Topics) | abhakbare Themenliste fürs Intro, Steuerung per Stream Deck über den Server; Repository `BombingFritz/CheckTalk-Widget` (MIT), Fahrplan in [FAHRPLAN.md](FAHRPLAN.md) | Widget 0.3.0, in OBS in Betrieb (Nutzer, 13.11.2026) |
| Spiel-Statistik-Widgets | spielbezogene Statistiken | angefangen |
| Flavor-KI-Widgets | thematische KI-Interaktion | Idee / angefangen |

Widget-Prinzipien laut Kontext:
- Widgets holen ihre Daten über die Endpunkte des Servers und fragen Twitch nicht selbst (ADR 0023). Den Twitch-Token gibt der Server standardmäßig nicht mehr aus; für ältere Widgets gibt es einen Notschalter in der Webkonsole (ADR 0029, Zugriffsschutz in ADR 0013).
- Twitch-Credentials liegen nie im Widget-Frontend.
- Flüchtiger Zustand darf im Widget liegen. Daten, die über einen Stream hinaus gelten oder korrigierbar sein sollen, kommen später persistent in den Server oder gezielt in den Browser-Speicher.

Welche Widgets welche Endpoints nutzen, steht in [VERBRAUCHER.md](VERBRAUCHER.md).

Weitere Verbraucher (keine OBS-Widgets):
- RimWorld-Mod: `BombingFritz/TwitchCompanion_RimWorld`, Stand 0.1.0; über die Chat-Brücke (ADR 0025).
- Website der Stream-Kartei: `BombingFritz/StreamKartei`; liest die Daten, die der Server veröffentlicht (ADR 0026).

### Bot-Account „DerBdu“
- Eigenes Twitch-Konto mit „Chat Bot“-Abzeichen und Moderatorrolle im Kanal. Es antwortet als BdU auf `!BdU` (Antwort vom Enigma-Widget) und gibt das Soldbuch aus. Raid- und Whitelist-Shoutouts kommen weiter vom Broadcaster (ADR 0017).
- Kein eigener Prozess: Der Server sendet im Namen des Bots. Lehnt Twitch den Bot ab, springt der Broadcaster ein.
- Einmalige Einrichtung: `/mod DerBdu` im Chat und `/login-bot` am Streaming-PC. Ein- und Ausschalten der Chat-Module im Reiter „Einstellungen“ der Webkonsole oder per Konsole (`bdu`/`uboat activate|deactivate`).
- Später denkbar: weitere Nachrichten über den Bot, Umstellung per Konsole, Bewertungen per Flüstern an den Bot (siehe #186).

### Spiel UBOAT (Soldbuch)
- Zuschauer sind im Spiel Crewmitglieder. Mit `!soldbuch` erhalten sie die Daten „ihres“ Matrosen aus dem neuesten Spielstand (ADR 0016).
- Der Server liest die Spielstände nur, nach dem Speichern und erst nach kurzer Ruhezeit; am Spiel und an den Spielständen ändert sich nichts. Antworten nur in der Twitch-Kategorie UBOAT.
- Zuordnung Twitch-Name ↔ Name im Spiel automatisch, abweichende Namen per Konsole (`uboat map`).
- Später geplant: Widget „Heute an Bord“ (Daten über `/api/uboat/crew`), Crew-Ereignisse als Effekte und im Stream-Bericht.

### Stream Deck
- Heute: OBS-Szenen und Overlays, Sounds, Videos, HA-Lichteffekte, Startskript, Werbung, Marker, Audio.
- Geplant (12.11.2026): eigenes Stream-Deck-Plugin für Server-Funktionen (Intro-Topics, Clip-Moment), Repository `BombingFritz/TwitchCompanion_Streamdeck_Plugin` (MIT), Schnittstelle in `specs/stream-deck.md`, ADR 0020, Fahrplan in [FAHRPLAN.md](FAHRPLAN.md). Bis dahin über ein fertiges HTTP-Plugin.
- Laut Kontext geplant: Widget-Zustände und Show-Abläufe steuern. Effekte an/aus laufen nicht über das Stream Deck, sondern über den Reiter „Einstellungen“ der Webkonsole (Nutzer, 08. und 09.11.2026, ADR 0010, ADR 0018).

## Leitlinien mit Bezug zum Server

- Neue Twitch-Events laufen über die zentrale Effekt-Queue (`effects.schedule`, `core/effects.js`) und bekommen klare `type`-Werte. Sie gehen nie direkt an Home Assistant (ADR 0004).
- Neue Hardware wird über Home Assistant angebunden, nicht über den Server.
- Lokale Kommunikation bevorzugen. Das LAN liegt hinter der Router-Firewall.
- Aktuelle Priorität: Standardisierung und Entwicklung über GitHub vor dem Ausbau neuer Features.

## Entwicklungsrichtungen mit Bezug zum Server

- ~~Shoutout-Branch (40-Tage-Prüfung) zusammenführen~~ – neu umgesetzt (ADR 0015).
- Companion-Widget: braucht Server-Daten zu Sub-Goal, Effekt-Modus, Queue und Events.
- Unterschiedliche WLED- und Matter-Effekte je Eventtyp (Server: `type`/`meta` liefern, Logik in Home Assistant).
- Persistente, korrigierbare Zustände über einzelne Streams hinaus.
- Stream-Daten, langfristige Daten und Testdaten besser trennen.
