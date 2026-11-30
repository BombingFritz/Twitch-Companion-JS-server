# Spec: Stream-Kartei – Spieldaten auf einer öffentlichen Website

**Status:** vereinbart (Nutzer, 21.11.2026). Stufe 1 (UBOAT-Crew) ist auf `main` und real abgenommen (#84). Stufe 1b (Akte, Boot und Karriere, Issue #87): Umfang vom Nutzer am 22.11.2026 entschieden, umgesetzt im Branch `feature/kartei-uboat-akte`. RimWorld folgt als Stufe 2. ADR 0026.

## Ziel
Zuschauer sind im Spiel mit Figuren verknüpft: UBOAT-Crew über `!soldbuch` (Spec `uboat-personalakte.md`), RimWorld-Pawns über die Mod (`BombingFritz/TwitchCompanion_RimWorld`). Den jeweils letzten Stand dieser Figuren sollen Zuschauer jederzeit auf einer Website ansehen können, auch wenn Stream und Server aus sind. Die Seite nennt, von wann der Stand ist.

## Entscheidungen des Nutzers (21.11.2026)
- **Twitch-Namen** erscheinen nicht auf der Website. Die Namen im Spiel ähneln ihnen ohnehin. Spieldaten einer verknüpften Figur gelten nicht als persönliche Daten.
- **`!privat`:**
  - Wer `!privat` eingeschaltet hat, kann nicht mit einer Figur verknüpft werden.
  - Wer es später einschaltet, verschwindet sofort von der Website. Die Zuordnung bleibt gespeichert und gilt wieder, wenn er `!privat` ausschaltet.
- **UBOAT:** die ganze Crew mit Spieldaten; Gefallene in einer Ehrentafel.
- **Ort:** ein öffentliches Repository `BombingFritz/StreamKartei` mit GitHub Pages für beide Spiele.
  - Eine Startseite zur Auswahl des Spiels.
  - Je Spiel eine eigene Seite, die nur dieses Spiel zeigt.
  - Das Repository hat der Nutzer am 21.11.2026 angelegt; der Name `StreamKartei` gibt auch dem Modul den Namen „Stream-Kartei“.
- **Kosten:** keine laufenden Zusatzkosten.
- **Reihenfolge:** UBOAT zuerst.

## Von Claude festgelegt, nicht einzeln zur Wahl gestellt (mit der Spec vereinbart)
- Aufteilung:
  - Der Server veröffentlicht nur Daten (JSON nach festem Format).
  - Die Website ist ein eigener Verbraucher im Repository `StreamKartei` und baut nur die Darstellung.
- Daten in einem eigenen Zweig `data` mit genau einem, jeweils ersetzten Commit:
  - kein Pages-Build je Update,
  - keine wachsende Historie,
  - alte Stände, auch ausgeblendete `!privat`-Figuren, bleiben nicht im Zweig.
- Mindestabstand 10 min zwischen Veröffentlichungen; Ausnahme: Ausblenden nach `!privat` sofort.
- Namen der `!privat`-Zuschauer zum Ausblenden über Twitch nachschlagen; ohne Ergebnis nicht veröffentlichen (siehe unten).
- Modulname „Stream-Kartei“, Adressen, Feldnamen.

## Aufbau
```
Server (Streaming-PC) ──liest──> UBOAT-Spielstand (schon heute, lib/uboat-crew.js)
       │
       └─GitHub-API (Token nur für StreamKartei)──> Zweig „data“: index.json, uboat/crew.json
                                                         │
Website (GitHub Pages, Zweig „main“) ──fetch──> raw.githubusercontent.com/…/data/…
```
- Der Server nimmt von außen nichts an; er bleibt nur lokal erreichbar.
- Die Website lädt die Daten im Browser des Zuschauers von `https://raw.githubusercontent.com/BombingFritz/StreamKartei/data/<pfad>`. Dort erlaubt GitHub jede Herkunft (`Access-Control-Allow-Origin: *`). GitHub hält die Datei bis zu etwa 5 min im Cache.
- Ist der Server aus, bleibt der letzte veröffentlichte Stand stehen.

## Einrichtung (einmalig, Nutzer)
1. Öffentliches Repository `BombingFritz/StreamKartei` anlegen und Pages aus Zweig `main` einschalten. Beides ist seit 21.11.2026 erledigt; die Adresse ist `https://bombingfritz.github.io/StreamKartei/`. Den Zweig `data` legt der Server selbst an.
2. Fein abgestuftes Token (GitHub, „Fine-grained personal access token“) anlegen:
   - nur für das Repository `StreamKartei`
   - Recht „Contents: Read and write“, sonst nichts
   - Ablaufdatum höchstens 1 Jahr
3. In `.env`:
   - `STREAM_KARTEI_REPO=BombingFritz/StreamKartei`
   - `STREAM_KARTEI_TOKEN=<GITHUB_TOKEN>`
   - Ohne Token ist das Modul aus.
4. Neustart.

## Server: Veröffentlichen

### Wann
- Grundsatz: nur wenn sich der Inhalt geändert hat. Vergleich ohne `publishedAt`, über einen Hash.
- **Auslöser:**
  - Nach jedem erfolgreich eingelesenen Spielstand.
  - Wenn jemand `!privat` ein- oder ausschaltet.
  - Beim Start einmal: Der Server liest den veröffentlichten Stand und vergleicht ihn.
- **Abstand:** Mindestens `STREAM_KARTEI_MIN_GAP_MS` (10 min) zwischen zwei Veröffentlichungen. Ändert sich der Inhalt in der Zeit, geht der neueste Stand nach Ablauf raus.
- **Ausnahme `!privat`:** Ein Ausblenden nach `!privat` geht sofort raus, ohne auf den Abstand zu warten.
- **Unabhängig vom Stream:** Es läuft, solange der Server läuft und das Modul an ist, auch offline. Die Kategorie spielt keine Rolle; die Website zeigt immer den letzten Spielstand.

### Wie (GitHub-API, je Veröffentlichung etwa 5 Anfragen)
1. Stand des Zweigs lesen: `GET /repos/{repo}/git/ref/heads/data`. Fehlt der Zweig, wird er neu angelegt.
2. Baum mit den geänderten Dateien anlegen: `POST /git/trees`, mit `base_tree` des bisherigen Commits, damit die Dateien anderer Spiele bleiben.
3. Commit ohne Vorgänger anlegen: `POST /git/commits` mit `parents: []`.
4. Zweig darauf setzen: `PATCH /git/refs/heads/data` mit `force: true`, beim ersten Mal `POST /git/refs`.
- Anfragen gehen an `api.github.com`, nicht über `twitchApi` (ADR 0024 gilt nur für Twitch). Eigener kleiner Client, Zeitlimit 15 s.
- **Fehler:**
  - Netzwerkfehler oder 5xx: Der letzte Stand bleibt. Neuer Versuch beim nächsten Auslöser, spätestens nach 10 min.
  - 401 oder 403 (Token abgelaufen oder ohne Recht): einmal Warnung im Log und in der Webkonsole, keine Wiederholung bis zum Neustart.
- Das Token erscheint nie im Log und nie in `/api/admin/overview`. Es kommt in die Liste der Secrets, die das Live-Log entfernt.

### `!privat` beim Veröffentlichen
- `privacy_optouts.json` kennt nur Twitch-IDs. Zum Ausblenden schlägt der Server Login und Anzeigenamen nach:
  - über `twitchApi`, `GET /users?id=…`, bis zu 100 IDs je Anfrage
  - zwischengespeichert für 1 h im Arbeitsspeicher
- Eine Figur fehlt auf der Website, wenn sie zu einem `!privat`-Zuschauer gehört. Das gilt nach denselben Regeln wie bei `!soldbuch`:
  - Eintrag in `uboat_crew_map.json`,
  - oder Login bzw. Anzeigename gleich Name im Spiel nach Normalisierung.
  - Das gilt auch für die Ehrentafel.
- **Sicher im Zweifel:** Gibt es `!privat`-Zuschauer, aber ihre Namen sind nicht bekannt (Twitch nicht erreichbar, kein Zwischenstand), veröffentlicht der Server nicht. Er versucht es später erneut.
- **Verknüpfen gesperrt:** `uboat map <login> <Name>` lehnt einen Login ab, der zu einem `!privat`-Zuschauer gehört, mit Hinweis in der Konsole. Die Zuordnung prüft der Server über `GET /users?login=…`.

### Steuerung
- **Webkonsole, Reiter „Einstellungen“** (gemeinsamer Reiter für die Einstellungen aller Module, kein eigener Reiter):
  - Schalter „Stream-Kartei“
  - Repository
  - zuletzt veröffentlicht
  - letzter Fehler
  - Knopf „Jetzt veröffentlichen“: hält sich an den Abstand, nur wenn sich etwas geändert hat
- **Übersicht, Gruppe „Optionale Module“:** Karte und Licht „Stream-Kartei“.
- **Konsole:**
  - `kartei show`
  - `kartei publish`
  - `kartei activate|deactivate` (gespeichert in `modules.json`)
- Ohne `STREAM_KARTEI_TOKEN` ist das Modul aus; Karte und Licht zeigen „nicht eingerichtet“.

## Datenformat (Vertrag mit der Website)
Alle Zeitpunkte als ISO. `schemaVersion` steigt nur bei nicht rückwärtskompatiblen Änderungen. Neue Felder kommen ohne neue Version dazu; die Website ignoriert unbekannte Felder.

### `index.json` (für die Startseite)
```json
{ "schemaVersion": 1, "publishedAt": "…", "games": [ { "game": "uboat", "title": "UBOAT", "path": "uboat/crew.json", "savedAt": "…", "publishedAt": "…" } ] }
```

### `uboat/crew.json`
```json
{
  "schemaVersion": 1,
  "game": "uboat",
  "savedAt": "…",
  "publishedAt": "…",
  "gameVersion": "2026.1 Patch 21",
  "crew": [ { "name": "…", "typeLabel": "Offizier", "classLabel": "Funker", "level": 3, "experiencePoints": 479, "experiencePointsFromLastPatrol": 135,
              "born": "1915-03-02", "decorations": 1, "statusLabel": "an Bord", "woundLabel": null, "traits": ["Ängstlich"], "skills": ["Gutes Gehör"] } ],
  "fallen": [ { "name": "…", "typeLabel": "Matrose", "classLabel": null, "level": 0, "born": "…", "died": "…", "decorations": 0, "traits": [], "skills": [] } ]
}
```
- `savedAt`: Änderungszeit des gelesenen Spielstands. `publishedAt`: Zeitpunkt der Veröffentlichung.
- Weitere Felder seit Stufe 1b: siehe „Akte, Boot und Karriere“, „Feindfahrten je Person“ (`patrols`) und „Aktive Mods“ (`mods`).
- `crew`: alle mit Status an Bord oder in Reserve, Felder wie bei `/api/uboat/crew` (Spec `uboat-personalakte.md`).
- `traits` und `skills` enthalten nur, was im Spiel aufgedeckt ist (Feld `hidden`, Nutzer 22.11.2026). `traits` ist daher oft leer.
- `fallen`: alle mit Todesdatum, für die Ehrentafel.
- Sortierung: Kommandant, Offiziere, Matrosen; innerhalb nach Name.
- **Nicht enthalten:**
  - Twitch-Logins und -Namen, Zuordnungen
  - Dateiname und Ordner des Spielstands
  - interne Schlüssel (`type`, `characterClass`, `status`)
  - Figuren von `!privat`-Zuschauern
- Größe bei 29 Crewmitgliedern etwa 20 KB, mit Stufe 1b etwa 40 KB.

### Akte, Boot und Karriere (Stufe 1b, Issue #87)
Entscheidung des Nutzers (22.11.2026): alle fünf Bereiche auf die Website. Feldnamen und Einheiten hat Claude festgelegt. Alle Felder sind neu und rückwärtskompatibel; `schemaVersion` bleibt 1. Ein Feld, das der Spielstand nicht hergibt, ist `null` bzw. eine leere Liste.

**Je Eintrag in `crew` und `fallen` zusätzlich:**
```json
{ "background": "Eduard Helmig stammt aus einer Seefahrerfamilie …",
  "decorationNames": ["Eisernes Kreuz 2. Klasse", "U-Boot-Kriegsabzeichen"],
  "accomplishments": [ { "kind": "Sunk Ship Freighter", "text": "Versenkung von Frachter \"Samythian\"." } ] }
```
- `background`: Lebenslauf als deutscher Spieltext. Im Spielstand steht der Name bei der Anwerbung; eingesetzt wird der heutige Name. Nicht jede Figur hat einen (beobachtet: 24 von 29). Absätze als `\n`; die Kodierung `_x000D_` der Spieltexte entfernt der Server.
- `decorationNames`: Orden mit deutschem Namen, in der Reihenfolge des Spielstands. `decorations` bleibt die Anzahl.
- `accomplishments`: Leistungen in der Reihenfolge des Spielstands, ohne Datum.
  - `text`: deutscher Spieltext.
  - `kind`: Art zum Gruppieren, englischer Schlüssel des Spiels, z. B. `Sunk Ship Freighter`, `Sunk Ship Participation`, `Torpedo Course`, `Assignment Completed`, `Medical`. Weitere Arten sind möglich.

**Neu auf oberster Ebene:**
```json
{
  "boat": { "name": "U-68", "typeLabel": "Typ IXC", "commissioned": "1939-08-01", "tonnageSunk": 209034,
            "merchantShipsSunk": 29, "warshipsSunk": 2, "aircraftShotDown": 0 },
  "career": { "startDate": "1941-08-01", "currentPatrol": 3, "torpedoesFired": 51, "torpedoHits": 35, "farthestTorpedoHitM": 1555,
              "deckGunShots": 60, "deckGunHits": 42, "flakShots": 270, "flakHits": 134, "distanceTravelled": 17314,
              "fuelConsumedLitres": 89052, "maximumDepthM": 204, "hoursUnderWater": 61.3, "hoursAtSea": 1057.4, "casualties": 0 },
  "plaques": [ { "boat": "U-38", "port": "Hafen von Wilhelmshaven" } ],
  "sinkings": [ { "name": "Gilbert Stuart", "grt": 7775, "kindLabel": "Frachter", "cargoLabel": "Werkzeuge", "convoy": "Geleitzug 148",
                  "destination": "Liverpool", "patrol": 1, "date": "1941-08-07", "damagedOnly": false } ]
}
```
- `boat`: das Boot der Karriere, Werte aus dem Spielstand. `tonnageSunk` in BRT.
- `career`: Zahlen der Karriere.
  - `startDate`: Beginn der Karriere im Spiel. `currentPatrol`: Nummer des laufenden bzw. letzten Auftrags.
  - Längen in Metern (`…M`), Treibstoff in Litern, Zeiten in Stunden, eine Nachkommastelle.
  - `hoursAtSea`: Zeit auf See bis zum letzten Einlaufen, ohne die laufende Fahrt.
  - `distanceTravelled`: Einheit noch offen, vermutlich Kilometer oder Seemeilen [UNGEKLÄRT: mit der Anzeige im Spiel vergleichen]. Bis zur Klärung zeigt die Website die Zahl ohne Einheit oder gar nicht.
  - `casualties`: Zahl der Verluste der Karriere.
- `plaques`: Gedenktafeln mit Boot und Hafen [UNGEKLÄRT: Bedeutung im Spiel; beobachtet U-38 in Wilhelmshaven und U-68 in Brest].
- `sinkings`: versenkte (oder nur beschädigte) Schiffe in der Reihenfolge des Spielstands.
  - `kindLabel`: Schiffsart, abgeleitet aus den Leistungen der Crew; sonst `null`.
  - `cargoLabel`: Ladung. `convoy`: „Geleitzug <Nummer>“ oder `null` bei Einzelfahrern. `destination`: Zielhafen.
  - `patrol`: Nummer des Auftrags. `date`: Datum aus dem Ereignis zu Geleitzug oder Einzelfahrer, sonst `null`.
  - `name` und `grt` können `null` sein (beobachtet: ein Schiff ohne Namen).
- **`!privat`:** Die Akte einer Figur fehlt mit der Figur. Boot, Karriere, Gedenktafeln und Versenkungen gehören zu keinem Zuschauer und bleiben.
- **Auch in `/api/uboat/crew`:** Die Crew-Einträge haben dort dieselben neuen Felder (`background`, `decorationNames`, `accomplishments`).
- **Später:** Feindfahrten aus `patrol`, `date` und den Ereignissen zusammensetzen (Nutzer, 22.11.2026).

### Feindfahrten je Person und gesicherter Lebenslauf (Stufe 1c, Issue #87)
Entscheidungen des Nutzers (22.11.2026):
- Feindfahrten je Person sind „der wichtigste Datenpunkt zu den Matrosen“. Das Spiel zählt sie nicht je Person, also hält der Server sie nach.
- Lebensläufe sichern, bevor das Spiel sie löscht.
- Ältere Spielstände nachlesen ist erlaubt, aber erst nach Bestätigung durch den Nutzer übernehmen, damit sich keine Fehler einschleichen.
- Die Nummer der Feindfahrt ist `assignmentIndex` des Spielstands (bestätigt: der Stand vom 18.11.2026 ist die 3. Feindfahrt).

Beobachtet im Spielstand (Patch 21):
- Offiziere verlieren ihren Lebenslauf (`backgroundStory`); wer schon als Offizier hinzukam, etwa bei einem Neubeginn, hatte nie einen (Nutzer, 22.11.2026).
  - In den 19 Spielständen der U-68-Kampagne hatten fünf Figuren nie einen Lebenslauf, darunter der Kommandant und Offiziere, die seit Fahrt 1 an Bord sind. Die Matrosen haben ihren alle noch. Ein später angeworbener Offizier (Eduard Helmig) hat seinen im neuesten Stand noch.
  - Die erste Beobachtung „gelöscht nach den ersten Aufträgen“ (Alpaka, Lumpenhund) verglich nach Namen und verwechselte umbenannte Personen. Sie ist damit überholt.
- Das Spiel verwendet Lebenslauf-Vorlagen mehrfach; zwei Figuren können denselben Text haben (Nutzer bestätigt).
- „Auftrag abgeschlossen“ ist keine Feindfahrt: Der Kommandant bekam 2 je Fahrt, andere Offiziere 1. Matrosen bekommen keine Leistungen.
- `currentPatrolStartDate` ändert sich mit jedem Auslaufen. `lastDockTicks` liegt auf See nicht nach diesem Start, im Hafen nach der Rückkehr dahinter.

Von Claude festgelegt:
- **Kampagne:** `<startScenarioId>|<startDate>`, z. B. `U-68|1941-08-01`. Getrennter Verlauf je Kampagne.
- **Person statt Name** (Wunsch Nutzer 22.11.2026: „Umbenennungen sollten erkannt und mitverfolgt werden“; Figuren werden oft nach Zuschauern umbenannt, Namen auch weitergegeben):
  - Gleiche Person: gleicher Name und gleicher genauer Geburtszeitpunkt (`birthDateTicks`).
  - Umbenennung, feste Merkmale zuerst (Nutzer 22.11.2026: „Diese Eigenschaften sollten den stärksten Einfluss geben“):
    1. Pflicht: gleicher Geburtszeitpunkt. Er hat sich in keinem Spielstand geändert.
    2. Am stärksten zählt der gleiche Charakterzug (Seewolf, Ängstlich, Gesundheitsprobleme; aus `Locales/UI/CrewListUI`, auch verborgene).
    3. Danach zählt der gleiche Typ. Matrosen können Offiziere werden, der Typ ist also nicht Pflicht.
    4. Die Fähigkeiten wachsen mit der Zeit und entscheiden nur zwischen sonst gleichen Kandidaten (Ähnlichkeit nach Jaccard).
    - Ohne gleichen Charakterzug gilt eine Umbenennung nur bei gleichem Typ und zu mindestens 70 % gleichen Fähigkeiten. Einmal beobachtet: Der Kommandant bekam später einen Zug dazu.
    - Die besten Paare kommen zuerst, jede Person höchstens einmal.
  - Der Typ wird nachgeführt, die Charakterzüge auch.
  - Beobachtet in der U-68-Kampagne:
    - Nur drei Charakterzüge im Spiel. Mehrere Figuren teilen sich einen Geburtszeitpunkt, in jedem Spielstand teilen sich drei Paare sogar Geburtszeitpunkt und Zug (z. B. F4bi und Major Mac). Deshalb entscheiden danach Typ und Fähigkeiten.
    - Mit Typ und allen Eigenschaften sind die Figuren in jedem Spielstand eindeutig.
  - Grenze: Ändern sich Charakterzug, Typ und Fähigkeiten zugleich und fehlt jeder Spielstand dazwischen, entstehen zwei Personen.
  - Frühere Namen stehen nur im Verlauf und in der Vorschau, nicht auf der Website (sie können Zuschauernamen sein).
- **Feindfahrt gezählt,** wenn die Figur in einem Spielstand mit dieser Nummer auf See an Bord ist (Status „an Bord“, nicht gefallen). Spielstände im Hafen zählen nicht, weil dort die Besatzung für die nächste Fahrt wechseln kann. Die laufende Feindfahrt zählt mit.
  - Grenze: Gibt es zu einer Fahrt keinen Spielstand auf See mit der Figur an Bord, fehlt sie.
- **Lebenslauf:** Der erste gesehene bleibt gesichert. Fehlt er im Spielstand, gilt der gesicherte, mit dem heutigen Namen.
- **Datei** `uboat_crew_history.json` (Laufzeitdatei, nicht im Repository, DATENKATALOG):
  ```json
  { "version": 1, "campaigns": { "U-68|1941-08-01": {
      "patrols": { "1": "1941-08-05", "2": "1941-08-21", "3": "1941-10-21" },
      "persons": [ { "id": 2, "name": "Alpaka", "names": ["Erich Vossmann", "Alpaka"], "birth": "604187784010622523", "type": 1,
                     "traits": ["AnxiousPersonality"], "statuses": ["AnxiousPersonality", "Officer", "…"], "background": null, "patrols": [1, 2, 3] } ] } } }
  ```
  - Geschrieben nur bei Änderung; wenige KB.
- **Nachlesen:** `uboat nachlesen` liest alle Spielstände im Ordner, die zur Kampagne des gelesenen Stands gehören, nacheinander. Zwischen den Dateien gibt der Server die Ereignisschleife frei; je Datei dauert es etwa 1 s.
  - Die Kampagne wird dabei vom ältesten Spielstand an neu aufgebaut, damit Umbenennungen in zeitlicher Reihenfolge erkannt werden. Was der bisherige Verlauf darüber hinaus weiß, etwa aus gelöschten Spielständen, bleibt erhalten und wird nach denselben Regeln zugeordnet.
  - Die Vorschau zeigt jede Datei mit Fahrtnummer und „auf See“ bzw. „im Hafen“, dann je Person die Fahrten, frühere Namen und ob ein Lebenslauf dazukommt.
  - Vorschau am echten Ordner (22.11.2026, nur gelesen): 19 Spielstände; 17 Personen umbenannt erkannt, z. B. Erich Vossmann → Alpaka, Alpaka → F4bi, Helmut Behrens → Lumpenhund → Lumpenhund82, Binggeli → Binggeli4, Günter Thimm → CombatWombat. Vom Nutzer geprüft und übernommen: 26 Figuren ergänzt.
  - Grenze: Gelesen wird jede Datei der Kampagne, auch Sicherungen. Ein Mod-Backup (`U-boat Customizer - Backup.save`, nicht weitergespielt) brachte eine zweite Figur „Eduard Helmig“ mit anderem Geburtszeitpunkt in den Verlauf. Sie zählt keine Fahrt, weil sie nur im Hafen vorkommt, und erscheint nicht auf der Website, weil die nur die aktuelle Crew zeigt.
- **Kontrolle einer Person** (Wunsch Nutzer 22.11.2026: Die Vorschau zeigt den Lebenslauf nicht): `uboat verlauf <Name>` zeigt in der Konsole je passender Person
  - heutigen Namen, frühere Namen, Geburtsdatum, Typ und Status bzw. „nicht im aktuellen Spielstand“
  - Feindfahrten an Bord mit Nummern und Anzahl
  - den Lebenslauf, wie ihn Soldbuch und Website zeigen, mit Quelle („steht im Spielstand“ oder „gesichert, im Spielstand nicht mehr vorhanden“) oder „keiner“
  - Suche ohne Rücksicht auf Groß- und Kleinschreibung über heutige und frühere Namen, erst genau, sonst als Teil des Namens. Mehrere Treffer erscheinen alle, z. B. `uboat verlauf Alpaka` zeigt Alpaka und F4bi (früher Alpaka).
  - Solange eine Vorschau offen ist, liest der Befehl aus ihr und sagt das; sonst aus dem gespeicherten Verlauf. Er speichert nichts.
  - Nur in der Konsole (und damit im Live-Log der Webkonsole); frühere Namen gehen weiterhin nicht auf die Website.
- **Übergang:** Die erste Fassung (PR #90) führte die Datei nach Namen (`figures`). Solche Einträge werden übernommen; den Geburtszeitpunkt ergänzt der nächste Spielstand.
  - Erst `uboat nachlesen übernehmen` schreibt; `verwerfen` verwirft. Was seit der Vorschau aus neuen Spielständen dazukam, bleibt erhalten.
- **Ausgabe:** `patrols` je Eintrag in `crew` und `fallen` (Anzahl; `null` ohne Verlauf der Kampagne), auch in `/api/uboat/crew`. `background` nutzt den gesicherten Lebenslauf.

### Aktive Mods (Issue #87)
Wunsch des Nutzers (24.11.2026, über die Website-Session): „die Liste der aktiven Mods des Spielstands auslesen und unten anzeigen“. Das Spiel meldet beim Laden, wenn sie nicht zu den aktiven Mods passen.

Beobachtet im Spielstand:
- Die Liste steht im Kopf (`GameStateExtendedData`, Felder `ModIds` und `ModNames`), direkt hinter dem JSON zum Kommandanten. Es sind zwei Listen gleicher Länge in gleicher Reihenfolge: erst die IDs, dann die Namen.
- Gelesen in allen Spielständen der Kampagnen seit Mitte 2025 (geprüft bis Patch 21). In jedem Spielstand enthalten: das Spiel selbst (`uboat`) und das eingebaute Paket `custom-music`.
- IDs: `uboat`, DLC wie `uboat.dlc.type-ix`, Steam-Workshop-Mods als `steam:<Nummer>`, lokale Mods ohne Workshop (z. B. `Uboat-Smutje`). Außer bei `steam:` ist die ID zugleich der Name.
- Eine Version je Mod steht nicht darin. Manche Mod-Namen tragen die Spielversion selbst, z. B. „[2026.1] Shadow Zone“.
- Die Liste hält fest, welche Mods beim Speichern aktiv waren. Sie ändert sich, wenn Mods dazukommen (in der U-68-Kampagne von 8 auf 22).

Von Claude festgelegt:
- **Feld `mods`** oben in `uboat/crew.json`, rückwärtskompatibel (`schemaVersion` bleibt 1):
  ```json
  "mods": [
    { "id": "uboat", "name": "uboat", "kind": "game", "workshopId": null },
    { "id": "uboat.dlc.type-ix", "name": "uboat.dlc.type-ix", "kind": "dlc", "workshopId": null },
    { "id": "custom-music", "name": "custom-music", "kind": "other", "workshopId": null },
    { "id": "steam:3758192379", "name": "[2026.1] Shadow Zone", "kind": "workshop", "workshopId": "3758192379" }
  ]
  ```
  - Reihenfolge wie im Spielstand.
  - `kind`: `game` (das Spiel selbst), `dlc` (ID beginnt mit `uboat.dlc.`), `workshop` (ID `steam:<Nummer>`), `other` (alles andere, etwa eingebaute Pakete und lokale Mods).
  - `workshopId`: die Nummer im Steam Workshop als Zeichenkette, sonst `null`. Die Website kann daraus einen Link bilden (`https://steamcommunity.com/sharedfiles/filedetails/?id=<workshopId>`). Was sie zeigt oder ausblendet, entscheidet sie selbst.
  - `null`, wenn der Spielstand keine Liste hat oder sie nicht sicher lesbar ist. Bei zweifelhaften Daten lieber keine Liste als eine falsche: Länge, Anzahl, IDs und Namen müssen zusammenpassen, und `uboat` muss enthalten sein.
- Mod-Namen sind öffentliche Namen aus dem Steam Workshop oder lokale Ordnernamen. Sie gehören zu keinem Zuschauer, `!privat` betrifft sie nicht.
- Konsole: `uboat show` nennt die Mods des gelesenen Spielstands.
- Nicht in `/api/uboat/crew`, solange kein Widget sie braucht.

## Website (Verbraucher, Repository `StreamKartei`, eigene Session)
Nur als Anforderung an den Verbraucher; die Gestaltung liegt dort.
- **Startseite:** Spiele aus `index.json` mit „Stand vom …“, Auswahl führt auf die Seite des Spiels.
- **UBOAT-Seite:**
  - Crew an Bord und in Reserve, Suche nach Namen
  - Ehrentafel
  - Kopf mit „Spielstand vom …“ und „veröffentlicht …“
  - Ist der Stand älter als 7 Tage, ein Hinweis, dass länger nicht gespielt wurde
  - Stufe 1b: je Figur Lebenslauf, Orden und Leistungen; dazu Boot, Karriere und die Liste der Versenkungen
  - Unten die aktiven Mods aus `mods` (Wunsch Nutzer, 24.11.2026)
- Ohne Daten oder bei Ladefehler: freundlicher Hinweis statt leerer Seite.
- Keine Twitch-Anbindung, keine Cookies, kein Tracking.

## Stufe 2: RimWorld (Ausblick, eigenes Issue)
- Die Mod liefert ihre Pawn-Liste lokal an den Server, etwa `POST /api/kartei/rimworld` mit eigenem Format. Der Server veröffentlicht sie mit demselben Modul als `rimworld/pawns.json`.
- Das Token liegt nur beim Server.
- Die Mod sperrt das Verknüpfen von `!privat`-Zuschauern selbst; das Kennzeichen `private` hat sie aus der Chat-Brücke.
- Inhalt und Felder entscheiden Mod und Nutzer; dafür legt die Mod eine Serveranforderung an.

## Später möglich, nicht Teil dieses Entwurfs
- Daten zum U-Boot selbst: seit Stufe 1b in `boat`, `career` und `sinkings`. Feindfahrten als eigene Liste folgen später.
- `!soldbuch` antwortet mit einem Link auf die Website.
- **Ehrentafel über alle Spielstände** (Wunsch Nutzer, 21.11.2026, späteres Ziel):
  - Zusätzlich zu den Gefallenen des jetzigen Spielstands sammelt der Server alle Gefallenen fortlaufend, auch aus früheren Karrieren und Spielständen.
  - Dafür eine eigene kleine Laufzeitdatei mit `load…()`/`save…()`, Eintrag im DATENKATALOG.
  - Gleiche Person in mehreren Spielständen: Erkennung etwa an Name, Geburts- und Todesdatum [UNGEKLÄRT].
  - Veröffentlicht als eigene Liste, z. B. `uboat/memorial.json`. Eingetragen wird nur, was der Server selbst gesehen hat; ältere Spielstände ließen sich einmalig nachlesen.
- **Eigener Webhost:** Nicht nötig. GitHub Pages ist kostenlos. Eine eigene Adresse lässt sich später auf Pages legen; dann kostet nur die Domain. Durch das feste Datenformat bleibt ein Umzug einfach.

## Entschieden nach dem ersten Entwurf (Nutzer, 21.11.2026)
- **`!soldbuch` für `!privat`-Zuschauer** antwortet weiter wie bisher, weil sie selbst fragen. Die Website blendet sie trotzdem aus.
- **Namensgleichheit ohne Absicht:** Heißt eine Figur zufällig wie ein `!privat`-Zuschauer, fehlt sie ebenfalls. Das wird hingenommen.
- **Ehrentafel über alle Spielstände** ist ein späteres Ziel, siehe „Später möglich“.

## Ablauf des Tokens
- Ein fein abgestuftes Token hat ein Ablaufdatum, das der Nutzer beim Anlegen wählt.
- GitHub schickt bei Anfragen mit solchen Tokens den Antwort-Header `GitHub-Authentication-Token-Expiration` mit dem Ablaufzeitpunkt [bei der Umsetzung prüfen].
- Der Server merkt sich den Wert im Arbeitsspeicher.
- Ab 14 Tagen vor Ablauf zeigen die Webkonsole (Karte und Licht gelb) und `kartei show` eine Warnung.
- Fehlt der Header, gibt es nur die Warnung bei 401.

## Akzeptanzkriterien (Stufe 1)
- Mit Token und Repository legt der Server beim ersten Spielstand den Zweig `data` mit `index.json` und `uboat/crew.json` an. Die Website zeigt die Crew mit „Spielstand vom …“.
- Neuer Spielstand mit geänderter Crew: veröffentlicht frühestens 10 min nach der letzten Veröffentlichung. Unveränderter Inhalt: keine Veröffentlichung.
- Der Zweig `data` hat nach mehreren Veröffentlichungen genau einen Commit.
- Gefallene stehen in `fallen`, nicht in `crew`.
- Keine Twitch-Namen, keine Zuordnungen, kein Dateiname in den Daten.
- `!privat` eingeschaltet: Die Figur des Zuschauers fehlt beim nächsten Abruf (sofort veröffentlicht). Ausgeschaltet: Sie erscheint wieder, die Zuordnung ist erhalten.
- `!privat`-Namen nicht ermittelbar: keine Veröffentlichung, Hinweis im Log.
- `uboat map` für einen `!privat`-Zuschauer wird abgelehnt.
- Server aus: Die Website zeigt weiter den letzten Stand.
- Token falsch oder abgelaufen: eine Warnung, kein Absturz, sonst alles wie bisher. Ohne Token: Modul aus.
- Das Token steht nie im Log, nicht im Live-Log und nicht in der Webkonsole.
- Tests mit einer Attrappe der GitHub-API, keine Anfrage an GitHub im Test.

## Berührte Funktionen/Dateien
- Neu:
  - `lib/stream-kartei.js`: `buildUboatCrew`, `contentHash`, `uboatFiles`, `createKarteiScheduler`
  - `lib/github-publisher.js`: `createGithubPublisher` (`publish`, `readFile`, `tokenExpiresAt`), `parseExpiration`
  - `test/stream-kartei-test.js` (Modultest)
  - `test/kartei-test.js` (Server mit Attrappen, Szenarien `an` und `ohne`)
- `lib/uboat-crew.js`: Option `onLoad`, `normalizeName` exportiert.
- Stufe 1b (Issue #87):
  - `lib/uboat-save.js`: `characterDetails`, `career`, `list`, `object`, `findObject`, `locString`, `dateTime`, strenge Feldprüfung `fitsCode`; `parseLocales` mit `texts`, neu `localize`
  - `lib/uboat-crew.js`: `toMember` mit Akte, `toCareer`, `state.career`
  - `lib/stream-kartei.js`: `buildUboatCrew` mit Akte, `boat`, `career`, `plaques`, `sinkings`
  - `test/uboat-fixture.js` (Akte und Karriere wie im Spielstand), neu `test/uboat-akte-test.js`, `test/stream-kartei-test.js` F6
- Stufe 1c (Issue #87):
  - neu `lib/uboat-history.js` (`campaignKey`, `observe`, `preview`, `figureOf`, `normalize`)
  - `lib/uboat-save.js`: `patrolStart`, `atSea`, `dateTimeTicks`
  - `lib/uboat-crew.js`: Option `history`, `patrols`, gesicherter Lebenslauf, `rebuild`, `scanCampaignSaves`
  - `server.js`: `UBOAT_HISTORY_FILE`, `loadUboatHistory`/`saveUboatHistory`, `uboatHistoryScan`, `uboatHistoryApply`, Konsole `uboat nachlesen …`
  - Tests: neu `test/uboat-history-test.js`, `uboat-test` K4/K5, Fixture mit Fahrtstart und letztem Anlegen
  - Kontrolle einer Person: `lib/uboat-history.js` `findPersons`, `birthDate`; `lib/uboat-crew.js` `personDetails`; `server.js` `uboatHistoryShow`, Konsole `uboat verlauf <Name>`; Tests `uboat-history-test` S1–S6, `uboat-test` Szenario `verlauf` (H1–H12) und K6
- Aktive Mods: `lib/uboat-save.js` `modList`; `lib/uboat-crew.js` `toMods`, `state.mods`; `lib/stream-kartei.js` Feld `mods`; `server.js` `uboat show`; Fixture `mods`/`modsRaw`, `DEFAULT_MODS`; Tests `uboat-akte-test` M1–M8, `stream-kartei-test` F6/F6b
- Seit Schritt 4 von ADR 0027 (30.11.2026) in `modules/kartei/index.js`: Konstanten, Aufbau und Veröffentlichung, Takt, Webkonsole, Konsole, Startzeile, Schalter. Die Crew kommt über das Ereignis `uboat.crew` vom UBOAT-Modul, die Namen der `!privat`-Zuschauer aus `core/privacy-names.js`. Einzige Änderung im Verhalten: Auch `uboat unmap` stößt eine Veröffentlichung an; veröffentlicht wird weiter nur bei geändertem Inhalt und mit Abstand (Nutzer, 30.11.2026).
- Bis dahin `server.js`:
  - Konstanten `STREAM_KARTEI_*`, `ADMIN_KARTEI_PUBLISH_PATH`, Modul `kartei` in `MODULE_NAMES`
  - `buildKarteiData`, `karteiPrivateNames`, `karteiHiddenNames`, `requestKartei`, `isPrivateLogin`, `karteiOverview`, `printKarteiStatus`
  - Auslöser in `onLoad`, `handlePrivacyCommand`, `uboat map`, `switchModule`
  - `POST /api/admin/kartei/publish`, `kartei` in `/api/admin/overview`
  - Konsolenbefehle `kartei …`, Startanzeige
  - Token in der Bereinigung des Live-Logs
- `public/admin/admin.js`: Modul-Schalter mit Stand und Knopf, Karte und Licht „Stream-Kartei“.
- `.env.example`: `STREAM_KARTEI_REPO`, `STREAM_KARTEI_TOKEN`.
- Doku: DATENKATALOG, ARCHITEKTUR, Webkonsole-Spec, `uboat-personalakte.md` (Sperre in `uboat map`), CHANGELOG.
