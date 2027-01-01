# ADR 0028: Aufbewahrung nach Aktivität, Anonymisierung nach 18 Monaten, `!privat` in allen Daten

**Status:** Akzeptiert (15.12.2026), Umsetzung offen (#205–#208). Ergebnis der Felddiskussion #58; ergänzt ADR 0022 und ADR 0019.
Vom Nutzer entschieden (15.12.2026): Grundsatz, Zweck und Frist von 18 Monaten ohne Aktivität; was als Aktivität zählt; Anonymisierung als `archivierterNutzer<Nummer>`; `!privat` hält den Zuschauer sofort aus allen gespeicherten Daten und Statistiken, Alerts bleiben; Raider mit `!privat` nicht in der Raid-Statistik; Whitelist ausgenommen; Fehlerprotokoll nach Alter (30 Tage, höchstens 5000 Einträge); künftige Möglichkeit, alles zu anonymisieren; bis zur Umsetzung bleibt der heutige Modus.
Von Claude vorgeschlagen und vom Nutzer übernommen: die Liste der Aktivitäten, dieselbe Nummer in allen Dateien ohne Zuordnungstabelle, Payload an Home Assistant unverändert. Von Claude festgelegt, nicht einzeln zur Wahl gestellt: `!privat` wirkt auch in den neuen Bereichen rückwirkend wie in ADR 0022.

**Kontext:** Der Datenkatalog (Stand 12.11.2026) schlug feste Fristen je Datei vor, z. B. 30 Tage für das Prüfprotokoll der Whitelist und begrenzte Zeiträume für Raids. Für Raids, Whitelist und Langzeitstatistik ergibt eine kurze Frist keinen Sinn: Ihr Zweck ist gerade der lange Verlauf. `!privat` (ADR 0022) wirkte bisher nur in `stream_stats.json` und den Stream-Berichten; was es in anderen Dateien bewirkt, war offen.

**Entscheidung:**
- **Zweck:** eine nutzbare Gesamtstatistik für die Community, keine umfassenden Datenprofile einzelner Zuschauer. Die Chatregeln weisen darauf hin; das Opt-out über `!privat` ist jederzeit möglich.
- **Aufbewahrung nach Aktivität:** Personenbezogene Daten bleiben gespeichert, solange der Zuschauer innerhalb der letzten **18 Monate** aktiv war. Aktiv ist eine Chatnachricht, ein Follow, Sub, Gift, Raid oder eine Wette im eigenen Kanal. Dafür speichert der Server je Twitch-ID den Zeitpunkt der letzten Aktivität. Der Nutzer prüft später, ob die 18 Monate gut gewählt sind; die Frist wird eine Einstellung (#181).
- **Anonymisierung:** Nach Ablauf werden Name und ID in allen Dateien durch `archivierterNutzer<Nummer>` ersetzt, überall mit derselben Nummer, damit Summen und Ranglisten stimmen. Es gibt keine Zuordnungstabelle von Nummer zu ID; der Aktivitätseintrag wird gelöscht. Umsetzung: #205.
- **Ausgenommen:** `whitelist.json` (vom Streamer gepflegt, öffentliche Streamer) und die eigenen Daten des Streamers (Kategorie E im Datenkatalog).
- **`!privat` in allen Daten** (#206): Wer `!privat` einschaltet, erscheint sofort in keiner gespeicherten Statistik und keinem Verlauf mehr, auch nicht in Verbraucher-Statistiken (UBOAT, RimWorld, Stream-Kartei). Neu betroffen:
  - `events.json` und die letzten Effekte der Webkonsole: „anonymer Schlaumeier“, ohne ID.
  - `whitelist_checks.json`: Name und ID anonymisiert.
  - `uboat_crew_map.json`: Eine bestehende Zuordnung wird gelöscht (neue sind schon gesperrt, ADR 0026).
  - `raids.json`: Der Raider wird nicht mit Namen und ID gezählt, seine Raids und Zuschauer nur in den Summen; in `!raidstats` erscheint er nicht.
- **Alerts bleiben:** Lichteffekte und der Payload an Home Assistant (`{type, count, meta, timestamp}`, mit Namen) bleiben unverändert, ebenso Shoutouts. Ein Raider mit `!privat` wird weiter begrüßt, aber ohne Rang und ohne „zum x. Mal“.
- **Fehlerprotokoll:** `error_log.json` behält Einträge 30 Tage, höchstens 5000 (#208).
- **Alles anonymisieren:** Künftig lassen sich alle Personendaten jederzeit auf einmal anonymisieren, und die Langzeitstatistik bleibt anonymisiert nutzbar, ohne die Funktionen grundsätzlich einzuschränken (#207).
- **Übergang:** Bis zur Umsetzung bleibt der heutige Modus, auch um zu prüfen, ob die erhobenen Daten zutreffen.

**Verworfene Alternativen:**
- **Feste Fristen je Datei** (Vorschlag im Datenkatalog vom 12.11.2026): zerstören gerade den langen Verlauf, für den Raids, Whitelist und Statistik da sind.
- **Ein Jahr statt 18 Monate:** zunächst genannt, dann 18 Monate gewählt; wird später überprüft.
- **Name im Payload an Home Assistant bei `!privat` entfernen:** Der Alert soll bleiben, Home Assistant läuft lokal; außerdem wäre es eine Änderung des Payloads.
- **Raider mit `!privat` weiter zählen** (Raider als öffentliche Streamer, ADR 0022): widerspricht „keine Statistik“.
- **Fehlerprotokoll nur nach Anzahl:** sagt nichts darüber, wie lange Namen darin stehen.

**Konsequenzen:**
- Neue gespeicherte Daten: Zeitpunkt der letzten Aktivität je Twitch-ID (Eintrag im Datenkatalog mit #205).
- Archivierte Einträge lassen sich keiner Person mehr zuordnen; das ist gewollt und nicht umkehrbar.
- Raid-Begrüßung, `!raidstats`, Webkonsole und Stream-Bericht müssen anonyme und archivierte Einträge anzeigen können.
- Ablösung der Fristvorschläge in `docs/DATENKATALOG.md`; ADR 0022 bekommt einen Nachtrag mit Verweis hierher.

**Nachtrag (31.12.2026, Nutzer):** Statt „anonymer Schlaumeier“ heißt es „Anonymer Zuschauer“, siehe [ADR 0022](0022-privat-befehl.md), Nachtrag.
