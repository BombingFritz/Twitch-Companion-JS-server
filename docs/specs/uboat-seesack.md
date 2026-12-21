# Spec: UBOAT – Aussehen der eigenen Figur per `!SeeSack`

**Status:** Entwurf (Issue #226). Erkundung und Entscheidungen des Nutzers vom 21.12.2026 stehen fest; Vertrag mit der Website und der Spiel-Mod ist noch nicht vereinbart. Noch nichts umgesetzt.

## Ziel
Zuschauer mit einer Figur in UBOAT ändern deren Aussehen im laufenden Spiel. Die Stream-Kartei zeigt je Merkmal die Optionen mit einem Zeichen; zusammen ergeben sie einen Code. Mit `!SeeSack CODE` im Chat bekommt die eigene Figur dieses Aussehen.

## Entscheidungen des Nutzers (21.12.2026)
- **Umsetzung im Spiel durch die Spiel-Mod** `TwitchCompanion_UBOAT` (Repository `BombingFritz/TwitchCompanion_UBOAT`), nicht durch Umschreiben des Spielstands. Der Server schreibt keine Spielstände und nichts in Ordner des Spiels.
- **Merkmale:** Kleidung (Mütze, Oberteil, Accessoire) und Haare (Frisur, Haarfarbe, Bart). Gesicht, Hautfarbe, Augenfarbe und Hose bleiben, wie sie sind.
- **Nur passend zur Rolle:** Erlaubt ist, was das Spiel der Rolle der Figur selbst geben würde. Wer befördert wird, bekommt mehr Auswahl.
- **Abstand:** einmal je Stream und Zuschauer.
- **Kosten:** keine. Ein Chatbefehl, keine Kanalpunkte, keine Beschränkung auf Abonnenten.

## Beobachtet (Patch 21, nur gelesen, 21.12.2026)
**Im Spielstand** (`PlayableCharacterData`) steht das Aussehen je Figur als Text: `cap`, `cloth`, `pants`, `accessory1`, `accessory2`, `hairstyle`, `beard`, `complexion`, `eyeMaterial`, dazu `hairColor` als Farbe (4 × float, RGBA) und das Gesicht als Pfad in `bodyModifiers` („Character/Faces/…“). Leere Texte kommen vor (`""` oder `null`), etwa bei `beard` und `accessory2`.

**In den Spieldaten** (`UBOAT_Data/Data Sheets/Crew.xlsx`):
- Blatt „Customization“: jedes Teil mit Kategorie, z. B. Caps (20), Clothes (45), Accessories (8), Hair (7), dazu Teile der Kategorie „Deprecated“.
- Blatt „Generation“: Wahrscheinlichkeit je Teil und Rolle beim Erzeugen einer Figur, z. B. „Officer's Cap“ nur für Offiziere, „Captain's Cap“ nur für den Kommandanten. Haarfarben stehen dort mit Farbwert, z. B. `Blonde[#B8A680]`.
- Deutsche Namen stehen in den Spieltexten (Blatt UI): „Bordmütze“, „Tellermütze“, „Schirmmütze Offiziere“, „Kampfanzug aus Denim“, „Mittelscheitel“, „Glatze“, „Rasiert“, „Bart“, „Blond“. Für „None“-Einträge gibt es keinen eigenen Text.

**Im Spiel** gibt es einen Charakterbildschirm, auf dem der Spieler das Aussehen von Offizieren ändern kann („Verändern Sie das Aussehen des Offiziers …“).

## Katalog (Entwurf, von Claude vorgeschlagen)
Feste Reihenfolge der Stellen im Code:

| Stelle | Schlüssel | Bezeichnung | Feld im Spielstand | Optionen (Patch 21) |
|---|---|---|---|---|
| 1 | `cap` | Mütze | `cap` | 20, eine davon „keine“ |
| 2 | `cloth` | Oberteil | `cloth` | 45 |
| 3 | `accessory` | Accessoire | `accessory1` | 8, eine davon „keins“ |
| 4 | `hair` | Frisur | `hairstyle` | 7 |
| 5 | `hairColor` | Haarfarbe | `hairColor` | 5 |
| 6 | `beard` | Bart | `beard` | 4 |

- **Zeichen je Option:** `A`–`Z`, danach `a`–`z`, dann `0`–`9`. Der Katalog legt die Zeichen einmal fest; neue Optionen kommen hinten dazu, bestehende behalten ihr Zeichen. Das Oberteil braucht mit 45 Optionen auch Kleinbuchstaben; dort zählt Groß- und Kleinschreibung.
- **Code:** vorn die Version des Katalogs als Ziffer, dann eine Stelle je Merkmal, z. B. `1ACB-DA`. `-` heißt „unverändert lassen“.
- **Quelle des Katalogs:** eine Datei im Repository, einmal aus den Spieldaten erzeugt (Name im Spiel, deutsche Bezeichnung, erlaubte Rollen). Der Server liest die Spieldaten nicht zur Laufzeit, damit sich die Zeichen bei einem Spiel-Update nicht verschieben.
- **Rollen:** je Option die Rollen, in deren Spalte im Blatt „Generation“ die Wahrscheinlichkeit größer als 0 ist: Matrose, Offizier, Kommandant.
- Teile der Kategorie „Deprecated“ und Teile nur für Nebenfiguren (`\Character\Other\…`) gehören nicht in den Katalog.

`[UNGEKLÄRT]`
1. Welche Spalten gelten für unsere Crew: „German Sailor“ oder „German Sailor Semi-Official“, „German Officer“ oder „German Officer Semi-Official“, für den Kommandanten „German Skipper Semi-Official“? Im Spiel prüfen, etwa daran, welche Mützen Matrosen tatsächlich tragen.
2. Bart: Das Spiel lässt Bärte auf Fahrt wachsen und rasiert sie bei längeren Pausen (`Beard`, `minimumBeardSize`, `ShaveBeardsDuringTimeSkip`). Ob ein gesetzter Bart bleibt oder vom Spiel überschrieben wird, muss die Mod zeigen. Sonst fällt das Merkmal Bart weg.
3. Was bedeutet ein leerer Wert (`""`, `null`) bei `beard` und `accessory1`: „keins“ oder „Vorgabe des Spiels“?
4. Ob das Spiel eine Haarfarbe außerhalb der fünf Farbwerte annimmt. Im Spielstand stehen leicht abweichende Werte; vorerst ordnet der Server einen Wert der nächstgelegenen Farbe zu.

## Daten für die Website (Entwurf, rückwärtskompatibel in `uboat/crew.json`)
```json
"appearance": {
  "version": 1,
  "slots": [
    { "key": "cap", "label": "Mütze", "options": [
      { "code": "A", "label": "keine", "roles": ["sailor", "officer", "skipper"] },
      { "code": "B", "label": "Bordmütze", "roles": ["sailor"] } ] }
  ]
}
```
- Je Eintrag in `crew`: `appearanceCode`, das heutige Aussehen als Code, z. B. `"1BcA-CA"`. Ein Wert, der nicht im Katalog steht, erscheint als `?` an seiner Stelle.
- Je Eintrag in `crew`: `role` (`sailor`, `officer`, `skipper`), damit der Baukasten nur erlaubte Optionen anbietet.
- Optional `appearancePending`: angefordert, aber noch nicht im Spielstand gesehen.
- Bezeichnungen deutsch aus den Spieltexten, keine Spielgrafiken. Ohne deutschen Text legt der Katalog eine Bezeichnung fest (z. B. „keine“).
- `!privat`: Figuren privater Zuschauer fehlen wie bisher, mit ihrem Code.
- Größe: Katalog etwa 5 KB, je Figur etwa 30 Byte.

## Chat (Entwurf)
- `!SeeSack CODE`, Groß- und Kleinschreibung des Befehls egal. Nur in der Kategorie UBOAT und nur während des Streams.
- Figur: die eigene, lebende über dieselbe Zuordnung wie `!soldbuch` (`uboat map`, sonst gleicher Name).
- Prüfung: Version, Länge, Zeichen, Rolle. Der Server antwortet kurz, z. B. „Seesack gepackt, die Mod zieht dich um.“ oder „Stelle 2 passt nicht zu deiner Rolle.“ Texte werden mit dem Nutzer festgelegt.
- Abstand: einmal je Stream und Zuschauer. Es zählt erst eine angenommene Änderung; ein ungültiger Code verbraucht nichts.
- Ist die Mod nicht verbunden: Antwort „gerade nicht möglich“, nichts verbraucht.
- `!SeeSack` ohne Code: Link zur Seite in der Kartei.
- Der Befehl geht nicht über die Chat-Brücke an Verbraucher weiter (wie `!soldbuch`).

## Server ↔ Spiel-Mod (Entwurf)
- Die Mod meldet sich an der Chat-Brücke an (`GET /api/chat/stream`, Spec `chat-bruecke.md`), `client=uboat`.
- Neues Ereignis `appearance` an Verbindungen mit `client=uboat`: `{ requestId, character: { name, birthTicks }, set: { cap: "Cap NCO", cloth: "Jacket 06", hairColor: "#B8A680" } }`. Es enthält nur die Merkmale, die sich ändern sollen, mit den Namen aus den Spieldaten. Der Geburtszeitpunkt macht die Figur eindeutig, auch bei gleichen Namen.
- Die Mod setzt die Werte im Haupt-Thread und meldet das Ergebnis: `POST /api/uboat/appearance/result` mit `{ requestId, ok, error }`. Der Server antwortet dann im Chat und zählt den Abstand.
- Kommt binnen 60 s keine Antwort, gilt die Änderung als gescheitert. Nichts wird verbraucht.

`[UNGEKLÄRT]` Darf die Mod HTTP-Anfragen an `127.0.0.1` stellen? Ihr Manifest nennt heute nur die Rechte `Reflection` und `IO`. Vor der Umsetzung in der Mod prüfen.

## Grenzen
- Nur die eigene, lebende Figur; Figuren in Reserve zählen mit, Gefallene nicht.
- Der Server merkt sich je Stream nur, wer schon geändert hat, im Arbeitsspeicher. Nach einem Neustart darf jeder erneut.
- Ohne verbundene Mod, ohne Spielstand oder ohne Zuordnung passiert nichts am Spiel.

## Akzeptanzkriterien (aus #226)
- [x] Merkmale und Optionen aus Spielstand und Spieldaten ermittelt und beschrieben
- [x] Weg der Änderung entschieden: Spiel-Mod, kein Schreiben in Spielstände
- [ ] Vertrag für Katalog, Code und Chatantworten mit Website und Mod vereinbart
- [ ] `!privat`: Figuren privater Zuschauer bleiben unsichtbar, auch mit ihrem Code
