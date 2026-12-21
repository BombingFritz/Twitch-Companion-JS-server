# Spec: UBOAT-Soldbuch (`!soldbuch`)

Dateiname aus der ersten Fassung („Personalakte“); Befehl seit 07.11.2026 `!soldbuch` (Wunsch Nutzer).

## Ziel
Zuschauer sind im Spiel UBOAT Crewmitglieder. Mit `!soldbuch` bekommt ein Zuschauer die wichtigsten Daten „seines“ Matrosen als Antwort im Chat. Datenquelle ist der neueste Spielstand des Spiels; der Server liest ihn nur. Entscheidung: ADR 0016. Später nutzt ein eigenes Widget („Heute an Bord“) dieselben Daten über `/api/uboat/crew`.

## Verhalten

### Einschalten
- Nur aktiv, wenn `UBOAT_SAVES_DIR` in der `.env` gesetzt ist (Ordner `…\AppData\LocalLow\Deep Water Studio\UBOAT\Saves`). Ohne Wert: kein Einlesen, Befehl und Endpoint melden „aus“.
- Deutsche Namen für Eigenschaften und Fähigkeiten kommen aus `<Saves>\..\Data Sheets\UBOAT - Locales.dat`. Fehlt die Datei, werden die englischen Schlüssel angezeigt.
  - Die Mod „Auto Clearing Cache“ (Steam Workshop 3735644604) löscht den Ordner „Data Sheets“ nach jedem Spielende; das Spiel legt ihn beim nächsten Start neu an (Nutzer, 21.12.2026; beobachtet: angelegt beim Start um 22:48 Uhr, nach dem Beenden wieder weg). Die Mod ist derzeit nötig, damit andere Mods richtig funktionieren. Solange sie aktiv ist, ist das normal: Die Spieltexte gibt es nur, während das Spiel läuft. Die erste Erklärung (Nutzer, 03.12.2026: das Spiel lösche die Dateien beim Start) ist damit überholt.
  - Fehlen sie, versucht der Server es bei jedem neuen Spielstand und bei `uboat reload` erneut. Er warnt einmal je Ausfall und meldet „Spieltexte wieder gefunden“, sobald sie zurück sind.
  - Folge: Startet der Server, während das Spiel geschlossen ist, hat er keine deutschen Texte. Die Stream-Kartei veröffentlicht dann nicht und behält den letzten Stand. Sobald das Spiel läuft und speichert, liest der Server den neuesten Spielstand mit Texten und veröffentlicht wieder.
  - Solange sie fehlen, veröffentlicht die Stream-Kartei die Crew nicht (Spec `stream-kartei.md`, „Wann“).

### Spielstand einlesen (`lib/uboat-crew.js`, Parser `lib/uboat-save.js`)
- Beim Start und bei jeder Änderung im Ordner (Dateibeobachtung, zusätzlich alle `UBOAT_POLL_MS` = 60 s) wird der neueste `*.save` nach Änderungszeit bestimmt.
- Gelesen wird erst, wenn Größe und Änderungszeit seit `UBOAT_SAVE_SETTLE_MS` (3 s) unverändert sind (Spiel schreibt fertig). Die Datei wird in einem Zug gelesen und sofort geschlossen; der Server schreibt nie in den Ordner.
- **Mindestabstand (Issue #92, Nutzer 23.11.2026):** Neue Spielstände liest der Server frühestens `UBOAT_MIN_LOAD_INTERVAL_MS` (3 min) nach dem letzten Einlesen, weil jedes Einlesen den Server kurz anhält. Die Konsole nennt einmal, wann gelesen wird. Start und `uboat reload` lesen sofort.
- **Prüfung nach dem Lesen (Issue #92):** Haben sich Größe oder Änderungszeit während des Lesens geändert, wird der Inhalt verworfen und nach der Ruhezeit neu gelesen. Das gilt nicht als Fehler und zählt nicht für den Mindestabstand.
- **Rückfall beim Start (Issue #92, Nutzer 02.12.2026):** Ist der neueste Spielstand beim Start nicht lesbar, gilt der nächstältere lesbare, bis ein neuer lesbarer kommt. Versucht werden höchstens drei, und nur solche, die höchstens `UBOAT_FALLBACK_MAX_AGE_MS` (24 h) älter sind als der neueste. Von Claude festgelegt: Die Kampagne des nicht lesbaren Stands ist unbekannt, die Altersgrenze soll verhindern, dass der Stand einer früheren Kampagne gilt. `uboat show` nennt den Rückfall.
- **Messung (Issue #92):** Nach jedem Einlesen eine Logzeile `[UBOAT] Einlesen: … ms blockiert (lesen …, auswerten …, aufbereiten … ms), … MB, Rechenzeit … ms`; den letzten Wert zeigt `uboat show`.
- Scheitert das Einlesen (halb geschriebene Datei, unbekanntes Format), bleibt der letzte gültige Stand erhalten; Hinweis in der Konsole.
- Spielversion aus dem Spielstand (z. B. „2026.1 Patch 21“). Nicht in `UBOAT_KNOWN_GAME_VERSIONS`: einlesen wie gewohnt, einmal Hinweis „ungetestete Spielversion“.
- Crew = Charaktere mit Eintrittsdatum und Typ Matrose (0), Offizier (1) oder Kommandant (2). Rekrutierungspool, Hafenpersonal, Alliierte und Passagiere zählen nicht dazu.
- Pro Person: Name, Geburtsdatum, Typ, Offiziersklasse, Stufe, Erfahrung gesamt und seit der letzten Feindfahrt, Anzahl Auszeichnungen, Todesdatum (falls gesetzt), Verwundung (siehe unten), Charakterzüge und Fähigkeiten (deutsch, nur Einträge mit Locale-Namen; interne Werte wie Move, Fatigue, Officer, Sailor entfallen dadurch; zusätzlich ausgeblendet: `UBOAT_HIDDEN_SKILLS`).

### Kategorie
- Der Befehl antwortet nur, wenn die Twitch-Kategorie in `UBOAT_CATEGORY_NAMES` steht (Vergleich ohne Groß-/Kleinschreibung).
- Kategorie beim `session_welcome` per `GET /helix/channels` holen, danach aktuell halten über EventSub `channel.update` v2 (`subscribeToChannelUpdate`, kein zusätzlicher Scope). Wechsel wird in der Konsole gemeldet.
- Unbekannte Kategorie (Abruf gescheitert): Befehl inaktiv.

### Befehl `!soldbuch` (`handleUboatCommand`)
- `channel.chat.message`, Text ist `!soldbuch` (Groß-/Kleinschreibung egal, also auch `!Soldbuch`; Text danach wird ignoriert, es gibt nur das eigene Soldbuch). `!personalakte` löst nicht mehr aus.
- Nachrichten aus fremdem Shared-Chat-Kanal ignorieren (wie `handleBduCommand`).
- Für alle Zuschauer, kein Mod-Check (wie `!BdU`).
- Modul aus (`UBOAT_SAVES_DIR` leer), per Konsole (`uboat deactivate`) oder Webkonsole deaktiviert (gespeichert in `modules.json`, Nutzer 07.11.2026) oder Kategorie nicht UBOAT: keine Ausgabe, nur Konsolenzeile. Deaktiviert liest der Server den Spielstand weiter ein, `/api/uboat/crew` bleibt aktuell.
- Je Nutzer höchstens eine Antwort je `UBOAT_USER_COOLDOWN_MS` (60 s); innerhalb des Cooldowns keine Ausgabe.
- Zuordnung Zuschauer → Crewmitglied, erste Regel mit Treffer gilt:
  1. Eintrag für `chatter_user_login` in `uboat_crew_map.json` → Name im Spiel.
  2. Login (`chatter_user_login`) gleich Name im Spiel nach Normalisierung.
  3. Anzeigename (`chatter_user_name`) gleich Name im Spiel nach Normalisierung.
  - Normalisierung: Kleinbuchstaben, ä→ae, ö→oe, ü→ue, ß→ss, alles außer a–z und 0–9 entfernen.
  - Passt eine Regel auf mehrere Crewmitglieder: kein Treffer, Hinweis in der Konsole. Kein ungefährer Abgleich.
- Antworten (als Reply auf die Nachricht, `reply_parent_message_id`, höchstens 500 Zeichen; über den Bot „DerBdu“, wenn eingerichtet, ADR 0017):
  - Treffer („Soldbuch“, Wunsch Nutzer 06.11.2026): `Soldbuch <Name>[, Jahrgang <JJJJ>] – <Typ>[ (<Klasse>)][, an Bord|, in Reserve][, verwundet|, im Krankenhaus][: <Details>].[ Charakter: <…>.][ Fähigkeiten: <…>.][ Gefallen am <TT.MM.JJJJ>.][ Der Eintrag ist aktuell.]` (Klammern = nur wenn vorhanden bzw. größer 0).
    - Jahrgang: Geburtsjahr aus `birthDateTicks` (Wunsch Nutzer 07.11.2026), bei allen Typen.
    - Details: bei Offizieren und Kommandant `Stufe <n>, <EP> EP[ (+<EP> letzte Feindfahrt)]`; bei Matrosen entfällt das (im Spielstand vom 04.11.2026 haben alle 22 Matrosen Stufe 0, nur zwei haben überhaupt EP). Dazu bei allen `<n> Auszeichnung(en)`, wenn größer 0.
    - „Der Eintrag ist aktuell.“ nur, wenn der gelesene Spielstand (Änderungszeit der Datei) höchstens `UBOAT_FRESH_MS` (60 min) alt ist; sonst kein Hinweis. Datum und Uhrzeit des Speicherns werden nicht genannt.
    - Beispiele: „Soldbuch Albatros, Jahrgang 1915 – Offizier (Funker), an Bord: Stufe 3, 479 EP (+135 letzte Feindfahrt), 1 Auszeichnung. Charakter: Ängstlich. Fähigkeiten: Spanischsprachig, Gutes Gehör, Erkennung von Schiffsschrauben. Der Eintrag ist aktuell.“ – „Soldbuch Kormoran, Jahrgang 1915 – Matrose, an Bord. Charakter: Ängstlich. Fähigkeiten: Hart im Nehmen.“
  - Aufenthalt aus dem Feld `status`, Enum `PlayableCharacterStatus` im Spielcode (Patch 21): 0 = Reserve („in Reserve“), 1 = Onboard („an Bord“), 2 = Deceased („gefallen“). Bei Gefallenen (Todesdatum gesetzt) entfallen Aufenthalt und Verwundung; es folgt „Gefallen am …“.
  - Verwundung aus der Liste `statuses`: Zustände, die im Spielcode die Schnittstelle `IWoundedStatus` tragen. `Bleeding` und `Treatment` → „verwundet“, `Hospitalization` → „im Krankenhaus“ (hat Vorrang). Diese Zustände erscheinen nie unter Charakter oder Fähigkeiten. In echten Spielständen bisher nicht beobachtet (niemand verwundet) [UNGEKLÄRT: Namen im Spielstand beim ersten Verwundeten prüfen].
  - Charakter = Charakterzüge aus `Locales/UI/CrewListUI` (z. B. Seewolf, Ängstlich, Gesundheitsprobleme); Fähigkeiten = Einträge aus `Locales/Skills`, ohne die zur Offiziersklasse gleichnamige Fähigkeit.
  - **Nur Aufgedecktes** (Wunsch Nutzer 22.11.2026, sonst Spoiler): Charakterzüge deckt das Spiel erst durch Ereignisse auf. Jeder Zustand hat im Spielstand das Feld `hidden`; ist es gesetzt, fehlt der Eintrag in Soldbuch, `/api/uboat/crew` und Stream-Kartei. Im Spielstand vom 18.11.2026 waren alle Charakterzüge noch verborgen, alle angezeigten Fähigkeiten nicht.
  - Kein Treffer (auch mehrdeutig): keine Antwort im Chat (Wunsch Nutzer 07.11.2026), nur Hinweis in der Konsole mit Login, Anzeigename und `uboat map`-Vorschlag.
  - Noch kein Spielstand gelesen: „Die Soldbücher sind gerade nicht verfügbar.“
  - Lebenslauf (Hintergrundgeschichte der Matrosen) wird nicht ausgegeben (Entscheidung Nutzer 07.11.2026).
- Typ: Matrose, Offizier, Kommandant. Klasse (nur Offiziere): deutscher Name aus den Locales (Leader → Befehlshaber, Engineer → Ingenieur, Radioman → Funker).

### Zuordnungsdatei `uboat_crew_map.json` (ADR 0001)
- `{ "<twitch_login>": "<Name im Spiel>" }`, Login in Kleinbuchstaben. `loadUboatCrewMap()`/`saveUboatCrewMap()`. Fehlt die Datei: leer. Laufzeitdatei, nicht im Repository.

### Endpoint `GET /api/uboat/crew`
`{enabled, active, category, source, savedAt, loadedAt, gameVersion, crew: [{name, type, typeLabel, characterClass, classLabel, level, experiencePoints, experiencePointsFromLastPatrol, born, decorations, died, traits, skills, status, statusLabel, wounded, woundLabel, background, decorationNames, accomplishments}]}` (`statusLabel`: „an Bord“, „in Reserve“, „gefallen“ oder `null`; `born`/`died`: `JJJJ-MM-TT` oder `null`; `woundLabel`: „verwundet“, „im Krankenhaus“ oder `null`). `active`: Kategorie ist UBOAT. Herkunftsprüfung wie alle Endpoints (ADR 0013); keine Twitch-Daten, kein Token.
- Seit Stream-Kartei Stufe 1b (Issue #87): `background` (Lebenslauf, deutsch, oder `null`), `decorationNames` (Orden, deutsch), `accomplishments` (`[{kind, text}]`). Bedeutung wie in Spec `stream-kartei.md`, Abschnitt „Akte, Boot und Karriere“. `!soldbuch` nutzt sie nicht. Boot und Karriere stehen nur in der Stream-Kartei.

### Status und Konsole
- `/status`: `uboat_enabled`, `uboat_active`, `uboat_save`, `uboat_saved_at`.
- `uboat show`: Ordner, gelesener Spielstand mit Zeit und Spielversion, Kategorie, aktive Mods des Spielstands (Spec `stream-kartei.md`, „Aktive Mods“), Crew mit Typ und Stufe, Zuordnungen.
- `uboat reload`: neuesten Spielstand sofort einlesen.
- `uboat map <login> <Name im Spiel>` / `uboat unmap <login>`: Zuordnung setzen bzw. entfernen.
  - Seit der Stream-Kartei (ADR 0026, Nutzer 21.11.2026) lehnt `uboat map` Zuschauer mit `!privat` ab, mit Hinweis in der Konsole.
  - Die Prüfung nutzt bekannte Namen oder `GET /users?login=`. Geht sie nicht, wird gespeichert, mit Hinweis.
  - `!soldbuch` antwortet `!privat`-Zuschauern weiter, weil sie selbst fragen.
- `uboat nachlesen [übernehmen|verwerfen]`: ältere Spielstände der Kampagne für Feindfahrten je Person und Lebensläufe nachlesen, erst als Vorschau (Spec `stream-kartei.md`, Stufe 1c).
- `uboat verlauf <Name>`: frühere Namen, Geburtsdatum, Feindfahrten und Lebenslauf einer Person zur Kontrolle; aus der offenen Vorschau, sonst aus dem Verlauf (Spec `stream-kartei.md`, „Kontrolle einer Person“).
- `uboat activate` / `uboat deactivate`: Soldbuch ein- bzw. ausschalten (bleibt nach Neustart, `/status` → `modules.uboat`). `uboat show` und die Kategorie-Meldung nennen den Schalter.

### Konstanten (oben in `modules/uboat/index.js`, bis Schritt 4 von ADR 0027 in `server.js`)
`UBOAT_COMMAND = '!soldbuch'`, `UBOAT_USER_COOLDOWN_MS = 60 s`, `UBOAT_CATEGORY_NAMES = ['UBOAT']`, `UBOAT_SAVE_SETTLE_MS = 3 s`, `UBOAT_POLL_MS = 60 s`, `UBOAT_MIN_LOAD_INTERVAL_MS = 3 min`, `UBOAT_FALLBACK_MAX_AGE_MS = 24 h`, `UBOAT_FRESH_MS = 60 min`, `UBOAT_CREW_MAP_FILE = 'uboat_crew_map.json'`, `UBOAT_HISTORY_FILE = 'uboat_crew_history.json'`, `UBOAT_KNOWN_GAME_VERSIONS = ['2026.1 Patch 21']`, `UBOAT_HIDDEN_SKILLS = ['Authority', 'Skipper']`, `UBOAT_TEXT_UNAVAILABLE`. In `lib/uboat-crew.js`: `STATUS_LABELS`, `WOUNDED_STATUS_LABELS` (Werte aus dem Spielcode).

## Nicht-Ziele (vorerst)
- Live-Daten aus dem laufenden Spiel (nur Stand des letzten Speicherns).
- Akten anderer Zuschauer abfragen.
- Schicht bzw. fester Posten, Art der Verwundung (siehe Offene Punkte).
- Lebenslauf der Matrosen.
- Widget „Heute an Bord“, Crew-Ereignisse über die Effekt-Queue, Stream-Bericht.
- Änderungen am Spiel oder an Spielständen.

## Offene Punkte
- `status` 0/1/2: im Spielcode bestätigt (Enum `PlayableCharacterStatus`, 07.11.2026); deckt sich mit der Angabe des Nutzers vom 06.11.2026.
- Fester Posten (Schichten wie „Frühschicht“ sind Rollen-Objekte im Spielstand, hängen vermutlich am Szenen-Charakter, nicht an den Personaldaten) [UNGEKLÄRT].
- Verwundung: Zustandsnamen `Bleeding`, `Treatment`, `Hospitalization` stammen aus den Klassennamen im Spielcode; ob der Spielstand genau diese Namen im Feld `name` führt, ist mit einem echten Verwundeten zu prüfen [UNGEKLÄRT]. Art der schweren Verletzung (Enum `SeriousInjuryType`: Rippenbruch, Beinbruch, Armbruch, Schusswunde) wird nicht gelesen.
- `fate`-Werte: noch nicht in einem Spielstand beobachtet [UNGEKLÄRT].
- Anzeige der Stufe: Spiel zeigt evtl. Sterne statt Zahl [UNGEKLÄRT].
- Twitch-Kategoriename des Spiels: angenommen „UBOAT“ [UNGEKLÄRT, beim ersten Stream in der Konsole prüfen].
- Das Feld `role` der Personaldaten wechselt zwischen Speicherständen (vermutlich gerade ausgeführte Aufgabe) und wird nicht angezeigt.

## Akzeptanzkriterien
- Parser liest einen Spielstand im Testformat: Crew vollständig, Fremdcharaktere ausgefiltert, Charakterzüge und Fähigkeiten deutsch, interne Werte ausgeblendet.
- `!soldbuch` (auch `!Soldbuch`) bei Kategorie UBOAT: genau eine Reply „Soldbuch <Name>, Jahrgang <JJJJ> – …“ mit Typ, „an Bord“ bzw. „in Reserve“; Stufe und EP nur bei Offizieren und Kommandant; keine Zeitangabe. `!personalakte` löst nicht aus.
- Verwundeter Zustand: „, verwundet“ bzw. „, im Krankenhaus“ hinter dem Aufenthalt; nicht bei Gefallenen.
- Spielstand höchstens 60 min alt: „Der Eintrag ist aktuell.“ am Ende; älter: kein Hinweis.
- Zuordnung über Datei, Login und Anzeigename (inkl. Groß-/Kleinschreibung, Leerzeichen, Umlaute); mehrdeutige Namen: kein Soldbuch.
- Unbekannter oder mehrdeutiger Nutzer: nichts im Chat, Hinweis in der Konsole.
- Andere Kategorie (auch nach `channel.update`): keine Ausgabe. Wechsel zurück zu UBOAT: Antwort.
- Zweiter Befehl desselben Nutzers binnen 60 s: keine Ausgabe.
- Neuer Spielstand im Ordner: nach Ruhezeit und Mindestabstand eingelesen, Akte zeigt neue Werte. Defekte Datei: alter Stand bleibt. Datei ändert sich beim Lesen: verworfen und neu gelesen. Neuester beim Start nicht lesbar: der nächstältere gilt (`test/uboat-einlesen-test.js`).
- Ohne `UBOAT_SAVES_DIR`: keine Ausgabe, `/api/uboat/crew` meldet `enabled: false`.
- Tests mit Attrappen in `test/`, kein echter Spielstand im Repository (Testdaten werden erzeugt).

## Berührte Funktionen/Dateien
- Neu: `lib/uboat-save.js` (Parser, ohne Twitch-Bezug), `lib/uboat-crew.js` (Einlesen, Beobachtung, Zuordnung, Text), `test/uboat-fixture.js`, `test/uboat-test.js`.
- Seit Schritt 4 von ADR 0027 in `modules/uboat/index.js`: Konstanten, `!soldbuch`, Zuordnungs- und Verlaufsdatei, `GET /api/uboat/crew`, Konsolenbefehle, Start und Ende der Dateibeobachtung (`start`/`stop`). Seit Issue #157 hängt der Modul-Host es ein; `/status`-Felder, Hinweis an der Logzeile der Kategorie und Startzeile meldet das Modul über Haken, den Stand für die Stream-Kartei sendet es als Ereignis `uboat.crew`. Wo was im Code steht: `docs/ARCHITEKTUR.md`. Schnittstelle, Texte und Logzeilen unverändert.
- Bis dahin `server.js`: Konstanten, `UBOAT_SAVES_DIR`, `subscribeToChannelUpdate`, `refreshChannelCategory`/`setCurrentCategory` (Kategorieabruf im `session_welcome`, `channel.update`), `handleUboatCommand`, `sendChatMessage` um optionale Reply-ID und `CHAT_MAX_CHARS` erweitert, `loadUboatCrewMap`/`saveUboatCrewMap`, `GET /api/uboat/crew`, `/status`, Startanzeige, Konsolenbefehle.
- `test/keepalive-test.js`: erwartet eine Subscription mehr (9 statt 8).

## Status
umgesetzt, veröffentlicht in Version 1.1.5 (PR #14, Modul-Schalter #15, Versand über DerBdu #16). Test mit Attrappen und erzeugten Spielständen: 41/41 (`test/uboat-test.js`, Szenarien `an` und `aus`), `npm test` ohne Fehler. Parser gegen echte Spielstände der Version 2026.1 Patch 21 erprobt (vier Spielstände vom 14.10. bis 04.11.2026, je 29 Crewmitglieder, Eigenschaftslisten vollständig, etwa 0,4 s je Spielstand); ein älterer Spielstand vom April 2026 (ältere Spielversion) liest 31 Personen, bei 3 bleiben die Eigenschaftslisten unvollständig. Mit echtem Twitch: Befehl wird erkannt (07.11.2026, damals noch ohne `UBOAT_SAVES_DIR` ignoriert); eine Soldbuch-Antwort im echten Chat und ein Stream in der Kategorie UBOAT stehen noch aus.
