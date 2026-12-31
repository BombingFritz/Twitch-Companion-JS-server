# Spec: Statistik

**Status:** Ziele des Nutzers vom 09.11.2026, noch nicht vollständig. Grundgerüst und Reihenfolge sind abgestimmt (ADR 0019). Umsetzung in Stufen, siehe unten.

## Ziel
Der Reiter „Statistik“ der Webkonsole (Stufe 6, ADR 0018) trennt drei Bereiche. Zugleich entsteht eine Infrastruktur, aus der sich später ein Endscreen bauen lässt.

### 1. Aktuelle Server-Instanz
Was seit dem Einschalten des Servers passiert ist: Fehler, Effekte, Follows, Subs, Chatnachrichten, Laufzeit, API-Anfragen.

### 2. Laufender oder letzter Stream
Beginnt mit dem Streambeginn und endet mit dem Streamende. Die Werte bleiben danach stehen und springen erst mit dem nächsten Streambeginn auf 0.

Startzeit, Follows, Subs, Raids, Gifts, Hype Trains, Anzahl der Kandidaten für Clips (Enigma-Antworten, Hype Trains, Alarm-Taste, Stream-Deck-Marker, siehe `stream-bericht.md`), Botnachrichten, Anzahl wiederkehrender Chatter, Anzahl erster Chatter, Anzahl Shoutouts, Anzahl Abstimmungen, Anzahl Wetten, Menge der eingesetzten Kanalpunkte, Menge der abgegebenen Stimmen, Chatnachrichten insgesamt.

### 3. Global
Setzt sich aus den Berichten der einzelnen Streams zusammen und addiert sie auf.

### 2b. Endscreen (später)
Ein Widget, das zum Ende des Streams eingeblendet wird und die wichtigsten Zahlen des heutigen Streams zeigt, die Zuschauer interessieren könnten: wie sehr interagiert und unterstützt wurde, wann der Stream losging, wie lange er dauerte, wer am meisten interagiert hat, mit monetärem Support oder mit Chat- und Poll-Interaktion. Widgets erhalten nie Client-Secrets (AGENTS.md).

Der Endscreen wird schon gezeigt, bevor der Stream ganz zu Ende ist, er liest also die laufenden Werte. Er hat eine eigene, in OBS einbindbare Adresse und holt die Zahlen beim Server; auf die Daten der Webkonsole im Browser hat er keinen Zugriff. Später vorgemerkt: Aktualisieren im Sekundentakt, solange er in OBS sichtbar ist.

Für später gemerkt, nicht für den Anfang: eine kurze Textzusammenfassung.

## Vorgehen (Nutzer, 09.11.2026)
1. Zuerst das Grundgerüst überlegen: stabil, ausbaufähig, einfach zu untersuchen, zu ergänzen und wieder zu beschneiden.
2. Danach die Punkte einteilen: schnell und einfach umzusetzen, zu testen und zu untersuchen; mehr Arbeit, aber wenig Probleme; kompliziert oder heikel, kann Fehler auslösen oder anderes behindern.
3. Gemeinsam abwägen, dann umsetzen.

## Bezug zu anderen Vorhaben
- **Stream-Bericht und Streamlog** (`stream-bericht.md`, #186) brauchen denselben Ablauf von Streambeginn und Streamende, einschließlich der 2-Stunden-Regel, des Knopfs „Streamlog beenden“ und des Abschluss-Raids. Das soll nur einmal gebaut werden.
- **Raid-Statistik** (`raids.json`, `!raidstats`, ADR 0012) bleibt eigenständig.

## Geprüfte Twitch-Angaben (Twitch-Doku, 09.11.2026)
| Ereignis | Version | Scope | Für die Statistik |
|---|---|---|---|
| `stream.online`, `stream.offline` | 1 | keiner | Beginn und Ende |
| `channel.poll.begin/progress/end` | 1 | `channel:read:polls` | `choices[].votes`, `bits_votes`, `channel_points_votes` |
| `channel.prediction.begin/progress/lock/end` | 1 | `channel:read:predictions` | `outcomes[].users`, `outcomes[].channel_points` |
| `channel.shoutout.create`, `.receive` | 1 | `moderator:read:shoutouts` | Shoutouts |
| `channel.hype_train.begin/progress/end` | 2 | `channel:read:hype_train` | `level`, `total` |
| `channel.cheer` | 1 | `bits:read` | `bits` |
| `channel.channel_points_custom_reward_redemption.add` | 1 | `channel:read:redemptions` | eingelöste Belohnungen |

- `.env.example` enthält `channel:read:polls`, `channel:read:predictions` und `moderator:read:shoutouts`, nicht aber `channel:read:hype_train`, `bits:read` und `channel:read:redemptions`.
- `channel.chat.message` liefert kein Feld für eine erste Nachricht oder einen wiederkehrenden Chatter. IRC kannte `first-msg` und `returning-chatter`. Über EventSub muss der Server das selbst ermitteln.

## Festlegungen des Nutzers (09.11.2026)
- **API-Anfragen und erste oder wiederkehrende Chatter:** zurückgestellt. Gemini ruft das Enigma-Widget direkt auf, davon sieht der Server nichts; erste und wiederkehrende Chatter gäbe es nur über eine zusätzliche IRC-Verbindung.
- **Abstimmungen und Stimmen:** Twitch-Polls (auch das eigene Poll-Widget läuft darüber) und die noch zu bauende Spielbewertung per Kanalpunkte-Belohnungen (`stream-bericht.md`). Die Belohnungen legt der Nutzer noch an.
- **Kanalpunkte und monetärer Support:** jeweils alles zusammen, also auch eingelöste Belohnungen und Bits.
- **Ausnahmen:** Broadcaster und Bots zählen nicht bei Chatnachrichten und in Ranglisten. Vorbelegt sind Nightbot, StreamElements und DerBdu; das Feld „Genutzte Chat-Bots“ wird im Reiter „Whitelist“ bearbeitbar.
- **Alarm und Marker:** per zusätzlicher Aktion in der Stream-Deck-Multi-Aktion direkt an den Server, auch für Nutzer ohne Home Assistant.

## Verhalten Stufe 1
- `lib/stats.js`: `createStats({metrics, enabled, now, warn})` liefert `count(key, menge = 1)` und `snapshot()`. Die Kennzahlen stehen in `METRICS` (Schlüssel, Bezeichnung, Bereiche). `count` wirft nie; ein unbekannter Schlüssel wird einmal gewarnt und nicht gezählt. `STATS_ENABLED` in `core/config.js` schaltet alles ab.
- Bereich Server-Instanz, nur im Arbeitsspeicher, beginnt mit dem Prozess: Laufzeit, Fehler (`console.error`), ausgelöste Effekte (einer je ausgeführtem Job), Follows, Subs, verschenkte Subs, Chatnachrichten.
- Gezählt wird nach der Entdoppelung. Gift-Empfänger zählen nicht als Sub, ein Gift-Bomb zählt mit der Anzahl der Subs. Chatnachrichten ohne Broadcaster, `STATS_EXCLUDED_CHATTERS` und Nachrichten aus fremden Kanälen (Shared Chat).
- `GET /api/admin/stats`: `{enabled, instance: {started_at, uptime_seconds, metrics: [{key, label, value}]}}`. Zugriff wie alle `/api/admin/…`, erfolgreiche Abrufe erscheinen nicht im HTTP-Protokoll.
- Reiter „Statistik“: Karte „Diese Server-Instanz“, aktualisiert mit der Abfrage alle 5 s.
- Geprüft mit `test/stats-test.js` und dem Szenario `statistik` in `test/admin-test.js`, im Browser mit Attrappen; am echten Server noch nicht.

## Stream-Ablauf (Nutzer, 09.11.2026)
Gezählt wird von `stream.online` bis zum Ende der Erfassung, auch während der Stream kurz offline ist. Die Erfassung endet auf einem von drei Wegen:

| Ende | Wann | Als Streamende gilt |
|---|---|---|
| Raid zu einem anderen Kanal | sofort, automatisch erkannt | Zeitpunkt des Raids; war der Stream schon offline, das letzte Offline |
| Knopf „Streamlog beenden“ (Stufe 3) | sofort | Knopfdruck; war der Stream schon offline, das letzte Offline |
| Fallback | 2 Stunden nach dem letzten Offline ohne neues Live | das letzte Offline |

Sonderfälle: Der Server gleicht sich bei jeder frischen Verbindung einmal mit Twitch ab (`syncStreamWithTwitch`, seit Schritt 4 von ADR 0027 in `modules/stats/`). Twitchs Antwort kann einige Minuten alt sein, deshalb zählt ein bekanntes Ereignis mehr als die Abfrage.

| Gespeichert | Twitch meldet | Verhalten |
|---|---|---|
| live | live, bekannte Stream-ID | weiterzählen |
| live | live, neue ID, letztes Speichern binnen 2 Stunden | derselbe Stream |
| live | live, neue ID, länger her | alten Stream als abgebrochen abschließen, neuen mit „spät begonnen“ beginnen |
| live | nicht live | offline ab dem letzten Speichern, als abgebrochen markiert; Frist schon vorbei: sofort abschließen. In den ersten 5 Minuten eines Streams wird „nicht live“ ignoriert |
| offline | live, neue ID | derselbe Stream läuft weiter |
| offline | live, bekannte ID | bleibt offline (vermutlich alte Antwort) |
| kein Stream, abgeschlossen | live, neue ID | neuer Stream, „spät begonnen“ |
| abgeschlossen | live, bekannte ID | bleibt abgeschlossen (nach dem Raid läuft derselbe Stream noch) |

Twitch nicht erreichbar: keine Änderung am Ablauf, aber deutlicher Fehler in der Kopfzeile.

Abgebrochene Streams werden immer gespeichert, mit allem bis zum letzten Speichern (höchstens 30 s fehlen, ohne Änderung bis 5 Minuten). Ob sich das Ende aus der VOD-Länge nachtragen lässt, ist noch gegen die Twitch-Doku zu prüfen [UNGEKLÄRT]; Stufe 3 kennzeichnet solche Berichte nur mit dem Hinweis „abgebrochen, das Ende ist geschätzt“.

## Weitere Vorgaben (Nutzer, 09.11.2026)
- **Abschlussmeldung (Stufe 3):** Sichtbar, ob und wann der Streamlog erfolgreich abgeschlossen wurde, damit klar ist, dass der Knopf nicht mehr nötig ist, mit Link zur Logdatei. Den Link liefert der Server aus, weil Browser aus einer Webseite heraus keine lokalen Dateien öffnen.
- **Warnung bei ungewöhnlichen Berichten (Stufe 3):** Hinweis, wenn der letzte Bericht auffällig ist, etwa unter einer Stunde lang oder abgebrochen. Berichte lassen sich löschen. Eine feste Regel für kurze Streams gibt es nicht.
- **Tags und Kategorien:** Berichte können markiert werden (etwa „Frontpage-Promotion“, „Teststream“). Kategorien werden auch als Tags geführt. Tags sind nachträglich bearbeitbar, die Statistik lässt sich danach filtern. Das kommt später; `tags` und `categories` mit der Dauer je Kategorie sind von Anfang an im Stand enthalten.
- **Alarm „Stream läuft nach dem Raid weiter“:** Läuft der Stream 30 bis 3000 Sekunden nach dem Raid noch, droht ungewollte Aufzeichnung. Eigener Schritt nach Stufe 3. Twitchs Antworten können einige Minuten alt sein (nur Forenangaben, 1 bis 3, beim Offline bis etwa 5 Minuten), deshalb in Stufen: ab 30 Sekunden Banner, ab 2 Minuten Ton und optional Home-Assistant-Effekt. Grundfunktion ohne Module, quittierbar. Genauer wäre eine Abfrage von OBS selbst über dessen WebSocket-Schnittstelle [UNGEKLÄRT, vor dem Bau prüfen].

## Verhalten Stufe 2
- `lib/stream-session.js`: Zustände `none`, `live`, `offline`, `closed` wie oben, ohne Abhängigkeit von Twitch oder Dateien. `count` zählt nur bei `live` und `offline`.
- `stream_stats.json`, Schema-Version 1, atomar geschrieben: sofort bei Beginn, Offline und Abschluss, sonst höchstens alle 30 s bei Änderung und alle 5 Minuten als Lebenszeichen, solange live. Beim Beenden über die Webkonsole wird vorher gespeichert.
- Neue Ereignisse: `stream.offline`, `channel.raid` mit `from_broadcaster_user_id`. Ausgehende Raids werden nicht begrüßt und nicht als Raid gezählt.
- Stream-Kennzahlen: Follows, Subs, verschenkte Subs, eingehende Raids, Chatnachrichten, Botnachrichten (nur über den Bot gesendete), Shoutouts, Enigma-Antworten, Abstimmungen, abgegebene Stimmen, Wetten, Teilnahmen an Wetten, Kanalpunkte in Abstimmungen und Wetten, verschiedene Chatter und die aktivsten Chatter.
- Abstimmungen: `channel.poll.end` mit Status `completed` oder `terminated` (`archived` meldet dieselbe noch einmal). Stimmen sind die Summe von `choices[].votes`, Kanalpunkte `channel_points_votes` mal `amount_per_vote`.
- Wetten: `channel.prediction.end` mit Status `resolved`; bei `canceled` gibt Twitch die Punkte zurück. Teilnahmen sind die Summe von `outcomes[].users`, Kanalpunkte die von `outcomes[].channel_points`.
- Shoutouts: `channel.shoutout.create`, zählt damit auch von Hand gesendete des Broadcasters. Von Moderatoren gesendete zählen nicht, weil das Abo an den Broadcaster gebunden ist.
- Chatter: je Stream höchstens `STREAM_MAX_CHATTERS` (1000), danach kommen keine neuen dazu; Broadcaster und genutzte Chat-Bots zählen nicht. Zuschauer mit `!privat` stehen unter `anon-N` als „anonymer Schlaumeier“ ohne ID; mit dem Einschalten werden auch ihre früheren Einträge in `stream_stats.json` und allen Berichten so umgeschrieben (ADR 0022).
- Tipper (Glückspilz des Abends, Spec `wetten-abstimmungen.md`, Schritt 4): `bettors` je Twitch-ID mit Name, Reingewinn, Auszahlung, Einsatz und Zahl der Wetten aus aufgelösten Wetten, höchstens 1000; `!privat` wie bei den Chattern. Im Stand und im Bericht: `lucky_bettors` (höchster Reingewinn über 0, bei Gleichstand alle) und `bettors` (Anzahl).
- `GET /api/admin/stats` liefert zusätzlich `stream` mit `{status, started_at, ended_at, offline_at, closes_at, close_reason, aborted, late_start, duration_seconds, interruptions, interruption_seconds, categories, tags, unique_chatters, top_chatters, metrics}`.
- Reiter „Statistik“: Karte „Laufender oder letzter Stream“. Die Kopfzeile meldet „Twitch nicht erreichbar“, wenn EventSub länger als 20 s getrennt ist.
- Geprüft mit `test/stream-session-test.js` und dem Szenario `statistik`, im Browser mit Attrappen und am echten Stream vom 10.11.2026 (Zahlen stimmten mit Twitch überein; Abweichungen bei Chattern durch Broadcaster und Bots, bei Follows durch einen Follow vor dem Serverstart).
- Vergleich mit Twitchs Stream-Übersicht am 15./16.12.2026: Dauer, Zuschauer (höchstens 132 statt 131, Schnitt gleich) und Follows stimmen, Chatter 57 statt 60 (Broadcaster und Bots). **Subs** zählt die Ankündigungen `sub` und `resub`, also auch Verlängerungen; Twitchs „Neue Abonnements“ zählt nur neue Abonnements (`channel.subscribe`). Ein neues Abonnement ohne Ankündigung fehlt in **Subs** ([ADR 0008](../adr/0008-sub-gift-effekte-aus-chat-notification.md), Nachtrag).

## Verhalten Stufe 3
- **Archiv:** Beim Abschluss (Raid, Knopf, Frist, Serverstart) schreibt `lib/stream-reports.js` je Stream zwei Dateien nach `stream_reports/`: `<ID>.json` (Version 1: `{v, id, created_at, warnings, summary, state}`, atomar) und `<ID>.txt` (lesbarer Bericht, Windows-Zeilenenden). Die ID ist die Startzeit in Ortszeit des Servers, z. B. `2026-11-10_2113`. Derselbe Stream (gleiches `started_at`) überschreibt seinen Bericht; ein anderer Stream mit derselben Startminute bekommt `-2`, `-3` … angehängt.
- Die Bericht-ID steht danach als `report_id` in `stream_stats.json`. Scheitert das Schreiben, holt `ensureArchived()` es beim nächsten Serverstart nach; ein Fehler im Archiv bricht den Abschluss nicht ab.
- **Gesamt:** Es gibt keinen zweiten Zähler. Die Summe wird beim Lesen aus allen Berichten gebildet (Anzahl Streams, Gesamtdauer, alle Stream-Kennzahlen). Gelöschte Berichte fallen damit auch aus der Summe. Die Berichte werden zwischengespeichert, solange sich die Dateinamen im Ordner nicht ändern; auch von Hand gelöschte Berichte fallen so heraus. Unlesbare Dateien werden mit Warnung übergangen, fremde Dateinamen ignoriert.
- **Hinweise:** „abgebrochen, das Ende ist geschätzt“, „Server kam erst während des Streams dazu, frühere Ereignisse fehlen“ und „kürzer als 1 Std. 0 Min.“ (`STREAM_REPORT_SHORT_SECONDS`). Sie stehen im Bericht, in der Berichtsliste und nach dem Abschluss in der Übersicht.
- **Knopf „Streamlog beenden“:** auf der Übersicht (Karte „Stream“) und im Reiter „Statistik“, nur während der Erfassung (live oder offline in der Frist). Mit Rückfrage wie beim Beenden des Servers: „Ja, beenden“ ist kurz gesperrt, die Rückfrage verfällt von selbst. War der Stream schon offline, gilt das letzte Offline als Ende.
- **Abschlussmeldung:** Karte „Stream“ auf der Übersicht: „Streamlog läuft seit …“, „offline, Erfassung bis …“ oder „abgeschlossen um … Uhr, per Knopf/nach dem Raid/…“ mit Link „Bericht öffnen“ und den Hinweisen. Wurde der Bericht gelöscht, steht dort „gelöscht“ statt eines Links.
- **Berichte:** Reiter „Statistik“, Karten „Gesamt“ und „Berichte“ (neuester zuerst, mit Dauer, Grund, Hinweisen, „Bericht öffnen“ und „Löschen“ mit Rückfrage). Löschen entfernt `.json`, `.txt` und `.log` und lässt sich nicht rückgängig machen.
- Endpunkte (Zugriff wie alle `/api/admin/…`, ändernde nur per POST mit JSON und eigener Herkunft):
  - `GET /api/admin/reports` → `{reports: [{id, started_at, ended_at, duration_seconds, close_reason, aborted, warnings}], totals: {streams, duration_seconds, metrics}}`
  - `GET /api/admin/reports/<ID>` → Bericht als `text/plain`; ungültige ID 400, unbekannte 404.
  - `POST /api/admin/reports/delete` mit `{id}` → `{ok, id}`; 400 bzw. 404.
  - `POST /api/admin/stream/close` → `{ok, stream}`; 409, wenn gerade nichts erfasst wird.
  - `GET /api/admin/overview` enthält `stream: {status, started_at, ended_at, closes_at, close_reason, report_id, report_deleted, warnings}`; `GET /api/admin/stats` enthält im Bereich `stream` zusätzlich `report_id` (und `report_deleted`).
- Dateigröße: Ein Bericht ist einige KB groß (Chatter höchstens 1000), geschrieben wird nur einmal je Stream.
- Geprüft mit `test/stream-reports-test.js`, `test/stream-session-test.js` und dem Szenario `statistik`, im Browser mit Attrappen (auch Handybreite) und am echten Stream vom 11.11.2026 (Co-Stream mit geteiltem Chat): Abschluss nach dem Raid, Bericht gespeichert, der Stream vom 10.11. beim Start nachträglich archiviert. Gegen Twitchs Stream-Übersicht stimmten Dauer und neue Abonnements (Subs + verschenkte Subs); Abweichungen bei Follows und Chattern siehe #56.

## Log je Stream (Issue #238)
- **Datei:** `stream_reports/<ID>.log` neben dem Bericht, je Stream eine. Inhalt sind die Zeilen des Live-Logs, bereinigt wie dort (Spec [webkonsole.md](webkonsole.md), Stufe 3), je Zeile `JJJJ-MM-TT HH:MM:SS` in Ortszeit, Stufe (`INFO`, `WARNUNG`, `FEHLER`) und Text. Kein Endpunkt und keine Anzeige in der Webkonsole.
- **Umfang:** die Zeilen aus dem Puffer vor dem Stream (Serverstart, Abos; höchstens 1000), der ganze Stream und 5 Minuten nach dem Abschluss (`STREAM_LOG_TAIL_MS`), damit z. B. eine noch laufende Abstimmung dabei ist.
- **Während des Streams** schreibt `core/stream-log.js` alle 5 s in einen Mitschnitt im Temp-Ordner des Benutzers, nicht in den Projektordner: Der liegt in der Cloud, die eine wachsende Datei ständig neu hochladen würde. Beim Abschluss kommt der Stand neben den Bericht, 5 Minuten später die endgültige Fassung; danach wird der Mitschnitt gelöscht.
- **Neustart und Absturz:** Derselbe Stream schreibt im selben Mitschnitt weiter. Bei einem Absturz fehlen höchstens die Zeilen der letzten 5 s. Endet der Server vor der Ablage, holt der nächste Start sie nach.
- **Grenzen:** 5 MB je Stream (`STREAM_LOG_MAX_BYTES`), danach ein Hinweis und keine weiteren Zeilen. Ein Schreibfehler steht einmal im Fehlerprotokoll und stört nichts; die Zeilen warten im Arbeitsspeicher (höchstens 20.000) auf den nächsten Versuch. Gehen Zeilen verloren, nennt die Datei die Anzahl.
- **Aufbewahrung** (Nutzer, 29.12.2026): 3 Monate ab dem Tag in der ID (`STREAM_LOG_KEEP_MONTHS`). Der Server löscht ältere `.log` beim Start und nach jedem Stream; `.json` und `.txt` bleiben.
- **`!privat`** (Nutzer, 31.12.2026): Die Zeilen bleiben. Login und Anzeigename werden durch „Anonymer Zuschauer“ ersetzt (ganze Namen, ohne Groß-/Kleinschreibung), die Twitch-ID durch `<ID entfernt>`, der Text eigener `!BdU`-Fragen durch `<Text entfernt>`. Einschalten wirkt sofort im Mitschnitt und in allen gespeicherten Logs, Ausschalten nur für neue Zeilen. Kennt der Server den Namen eines `!privat`-Zuschauers nach einem Neustart noch nicht, fragt er Twitch und schreibt bis dahin nichts in die Datei. Grenze: Ein früherer, inzwischen geänderter Name und Umschreibungen in Texten anderer werden nicht erkannt.
- Ohne Statistik (`STATS_ENABLED = false`) gibt es kein Log je Stream.
- Geprüft mit `test/stream-log-test.js`, `test/stream-reports-test.js` und dem Szenario `privat`; am echten Stream noch nicht.

## Zuschauerzahl (13.11.2026, ADR 0023)
- Der Server fragt `GET /helix/streams` alle 30 s (`STREAM_VIEWERS_POLL_MS`), solange der Stream live erfasst wird, und sofort bei `stream.online`. Ohne Statistik (`STATS_ENABLED = false`) fragt er immer, damit Widgets eine Zahl bekommen.
- Verlauf: je Minute seit Start der höchste Wert, `viewers: [[Minute, Zahl], …]` in `stream_stats.json` und im Bericht, höchstens 2880 Minuten. Keine Zeile je Abfrage in Konsole oder Live-Log.
- Kennzahlen im Snapshot: `viewers: {peak, average, minutes}` (Durchschnitt über die erfassten Minuten); `null`, solange es keine Werte gibt. Nicht Teil der Gesamtsumme (lässt sich nicht addieren).
- Anzeige: Übersicht, Karte „Stream“ (aktuelle Zahl mit Stand, Höchstwert, Schnitt); Reiter „Statistik“, Karte „Laufender oder letzter Stream“; Textbericht mit Höchstwert, Schnitt und Verlauf je Viertelstunde.
- Widgets: `GET /api/twitch/stream` → `{live, viewers, updatedAt}`, letzter Stand ohne eigene Twitch-Anfrage.
- Geprüft mit `test/stream-session-test.js` (Z1–Z5), `test/stream-reports-test.js` (R22, R23) und dem Szenario `zuschauer`; am echten Stream noch nicht.

## Stufen
| Stufe | Inhalt | Stand |
|---|---|---|
| 1 | Grundgerüst `lib/stats.js`, Bereich Server-Instanz, Reiter „Statistik“ | umgesetzt, siehe oben |
| 2 | Stream-Ablauf und einfache Stream-Zahlen, `stream_stats.json` | umgesetzt, siehe oben |
| 3 | Archiv je Stream, Knopf „Streamlog beenden“, Abschlussmeldung mit Link, Warnung bei auffälligen Berichten, globale Summe | umgesetzt, siehe oben |
| 3b | Alarm „Stream läuft nach dem Raid weiter“ | offen |
| 4 | Hype Trains, Bits, eingelöste Kanalpunkte, Spielbewertung (neue Scopes, neuer Login), Ranglisten für den Support, Feld „Genutzte Chat-Bots“ | offen; Abstimmungen, Wetten, Stimmen, Shoutouts und Chatter sind umgesetzt |
| 5 | Endscreen | offen |
| 6 | Clip-Kandidaten mit Alarm und Marker | offen |
