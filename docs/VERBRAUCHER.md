# Verbraucher des Servers

Für alle, die ein Widget, Plugin oder eine Mod an diesen Server anbinden. Verbindlich sind allein die Specs in [docs/specs/](specs/).

## Regeln
- **Schnittstelle:** nur nutzen, was in einer Spec steht. Interne Dateien, Funktionen und Logzeilen des Servers können sich jederzeit ändern.
- **Bedarf:** Fehlt etwas, hier ein Issue nach der Vorlage „Serveranforderung“ anlegen, nicht im Widget umgehen.
- **Twitch:** Nur der Server fragt Twitch ([ADR 0023](adr/0023-nur-der-server-fragt-twitch.md)). Vorhandene direkte Aufrufe bleiben, neue kommen nicht dazu.
- **Token:** `/token` nicht neu verwenden. Der Server gibt den Twitch-Token künftig standardmäßig nicht mehr aus (403 mit `code: "token_disabled"`, [token-ausgabe.md](specs/token-ausgabe.md)). Ein Widget muss mit aktuellem Server ohne `/token` starten; nur der Ersatzweg für ältere Server darf ihn noch holen.
- **Zugriff:** nur vom eigenen PC und von erlaubter Herkunft ([ADR 0013](adr/0013-zugriffsschutz-token-und-herkunft.md)). Widgets erhalten nie ein Client-Secret.
- **Kennung:** `client` und `client_version` an jede Anfrage hängen ([verbraucher-kennung.md](specs/verbraucher-kennung.md)).
- **Meldungen:** Fehler und wichtige Hinweise mit `POST /api/widget/log` ins Server-Log schicken, Debug-Meldungen nur, wenn `GET /api/widget/settings` den Schalter meldet ([widget-meldungen.md](specs/widget-meldungen.md)).
- **Serverversion:** steht ab 1.4.0 in `GET /status`, Feld `version`.

## Wer was nutzt
Stand 05.12.2026, aus dem Code der Repositories gelesen.

Zuletzt gemeldete Versionen (Testlauf am 09.12.2026, im Stream am 15.12.2026 dieselben; `[Verbraucher] … meldet sich`): SpargelPoll 1.1.2, Wetten-Widget 0.8.4, CoinFlip 0.8.0, CheckTalk 0.3.1, Enigma 1.5.0, RimWorld-Mod 0.1.0. Die Endpunkte in der Tabelle sind für diese Versionen nicht neu gelesen.

`/token` neu gelesen am 27.12.2026: SpargelPoll und CoinFlip holen ihn nur im Ersatzweg für ältere Server, das Wetten-Widget ab 0.8.5 ebenso (bis 0.8.4 bei jedem Start).

| Verbraucher | Repository | `client` | Endpunkte | Fragt Twitch selbst |
|---|---|---|---|---|
| SpargelPoll 1.1.0 | `TwitchPoll` | `spargelpoll` | `/api/twitch/poll/current`, `/token` | nur an älteren Servern |
| Wetten-Widget 0.8.1 | `TwitchPredictionWidget` | `wetten` | `/api/twitch/prediction/current`, `/api/twitch/stream`, `/api/privacy/optouts`, `/token` | nur an älteren Servern |
| CoinFlip 0.6.0 | `CoinFlip` | `coinflip` | `/api/chat/stream`, `/api/chat/send`, `/api/privacy/optouts`, `/token` | nur an Servern ohne Chat-Brücke |
| CheckTalk 0.3.0 | `CheckTalk-Widget` | `checktalk` | `/api/topics`, `/api/topics/stream` | nein |
| Enigma 1.5.0 | `Uboat-Widget` | `enigma` | `/api/bdu/stream`, `/api/bdu/answer`, nur im Chat-Modus | nein |
| RimWorld-Mod | `TwitchCompanion_RimWorld` | `rimworld` | `/api/chat/stream`, `/api/chat/send`, `/api/chat/active`, `/api/twitch/channel`, `/api/twitch/prediction/current`, `/api/twitch/poll/start`, `/api/privacy/optouts`, `/api/kartei/rimworld` | nein |
| Stream-Deck-Plugin (geplant) | `TwitchCompanion_Streamdeck_Plugin` | `streamdeck` | `/api/deck`, `/api/topics/…` | nein |

Home Assistant bekommt Effekte vom Server ([effekt-queue.md](specs/effekt-queue.md)) und fragt ihn nie ab. Beim Betreiber ist das die Automation „Twitch Effekt Router“, beschrieben im Repository `HomeAssistant-Hasi-` (privat), `docs/server/UEBERSICHT.md`, Abschnitt 6. Stand dort 21.12.2026 (aus einem bereinigten Backup gelesen):
- nimmt nur `POST` an, derzeit ohne `local_only` (Umstellung geplant, #222)
- `follow`, `sub` und `gift` starten alle dasselbe Skript; bei `gift` geht `count` als Stärke mit, nicht `meta.giftCount`
- `topic_active`, `topic_done` und `topics_complete` bleiben ohne Wirkung ([FAHRPLAN.md](FAHRPLAN.md), Schritt 6)

Die Website der Stream-Kartei fragt den Server nicht ab.
