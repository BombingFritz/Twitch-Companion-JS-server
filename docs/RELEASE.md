# Release vorbereiten

Feste Liste für jedes Release (Entscheidung des Nutzers, 13. und 15.12.2026, #203). Je Release legt die Vorlage „Release“ (`.github/ISSUE_TEMPLATE/release.md`) ein Issue mit denselben Punkten zum Abhaken an. Ergebnisse stehen dort als Kommentar, nicht in dieser Datei.

Diese Datei sagt, **wie** ein Punkt geprüft wird, die Vorlage **dass** er geprüft ist. Ändert sich ein Punkt, beide Dateien im selben PR anpassen.

## Ablauf
1. Release-Issue aus der Vorlage anlegen, Version und geplanten Termin eintragen.
2. Punkte unter „Vor dem Release“ abarbeiten. Was sich ohne die reale Abnahme prüfen lässt, darf früher erledigt werden; das Ergebnis gilt nur für den damals geprüften Stand.
3. Release-PR: Version und CHANGELOG (siehe unten). Gemergt wird nur vom Nutzer und nur bei grüner CI.
4. Tag und GitHub-Release legt der Nutzer an oder gibt sie ausdrücklich in Auftrag (AGENTS.md).
5. Punkte unter „Nach dem Release“, danach das Release-Issue schließen.

## Vor dem Release

### Tests
- **CI** auf dem letzten Stand von `main` grün. Beide Jobs führen die volle Reihe aus, Linux und Windows; unter Windows läuft auch `authserver-test` mit `AuthServer.cmd`. Ein eigener Lauf am Streaming-PC ist seit 1.4.0 nicht mehr nötig (Entscheidung des Nutzers, 17.12.2026).
- **Reale Abnahme im Stream:** offene Punkte mit Label `wartet` und die Checkliste des Live-Tests (zuletzt #56, #104). Nur Punkte, die seit dem letzten Release neu oder geändert sind. Im Release-Issue trennen: statisch geprüft, automatisch getestet, vom Nutzer bestätigt.

### Testpraxis (#59)
- CI-Läufe seit dem letzten Release zählen: wie viele rot, warum, und ob ein Fehler auf `main` gelandet ist (`gh api "repos/BombingFritz/Twitch-Companion-JS-server/actions/runs?branch=main&created=>=<Datum>&per_page=100"`, ebenso ohne `branch` für die PR-Läufe).
- Fehler, die erst im Betrieb auffielen (`docs/BUGS.md`, Kommentare im Live-Test-Issue): Gibt es jetzt einen Test dafür?
- Daraus entscheiden: Praxis beibehalten oder anpassen. Entscheidung im Release-Issue festhalten.

### Abhängigkeiten
- `npm audit`: 0 Schwachstellen, sonst bewerten und beheben oder begründet zurückstellen.
- Offene Dependabot-Meldungen und -PRs ansehen (`gh api "repos/BombingFritz/Twitch-Companion-JS-server/dependabot/alerts?state=open"`).
- `npm outdated`: neuere Versionen nur nennen. Ein Update ist ein eigener PR mit voller Testreihe, nicht Teil des Release-PRs.
- `engines` in `package.json` passt zur Node-Version der CI.

### Secrets und personenbezogene Daten in der Git-Historie (P7)
Treffer nennt die Session nur dem Nutzer, nicht in Issues, PRs oder im Repository. Im Release-Issue steht nur „geprüft, Bereich …, ohne Befund“ bzw. „Befund an den Nutzer“.

- **Bereich:** die Commits seit dem Tag des letzten Releases, dazu die Stände offener und seitdem geschlossener PRs (`refs/pull/*/head`; sie bleiben bei einem öffentlichen Repository sichtbar). Die ganze Historie wurde einmalig am 15.12.2026 geprüft, bis `main` `68c38ec` einschließlich aller PR-Stände; beim Release nach 1.3.0 beginnt der Bereich deshalb bei `68c38ec`, danach beim Tag des letzten Releases (`<Start>`).
- **Secrets** mit `gitleaks` (Freigabe des Nutzers zum Laden aus dem Internet, 15.12.2026). In einer Cloud-Session ist der Download von GitHub-Releases gesperrt; dann über den Go-Modul-Proxy:
  ```bash
  GOBIN=<Arbeitsordner> go install github.com/zricethezav/gitleaks/v8@latest
  git fetch origin '+refs/pull/*/head:refs/remotes/pr/*'
  <Arbeitsordner>/gitleaks git --log-opts="--all ^<Start>" --redact --no-banner .
  ```
  Jeden Treffer am Inhalt prüfen. Bekannte Fehlalarme: Schlüssel der UBOAT-Spieltexte in den Test-Attrappen (`key: 'UI/…'`).
- **Private Adressen und Webhook-IDs:** im Bereich nach `192.168.`, `10.`, `172.16.`–`172.31.` und `api/webhook/` suchen. Erlaubt sind die Platzhalter der Tests, die genau das Entfernen solcher Werte prüfen (`test/admin-test.js`).
- **Laufzeitdateien:** Kein Commit im Bereich fügt `.env`, `tokens.json`, `stream_reports/` oder eine andere Datei aus `docs/DATENKATALOG.md` hinzu (`git log --all ^<Start> --diff-filter=A --name-only`).
- **Zuschauernamen:** Ein Werkzeug findet sie nicht. Die Namen aus den Laufzeitdateien (Berichte, Whitelist, Raids, UBOAT-Crew und -Zuordnung) im Diff des Bereichs suchen (`git log --all ^<Start> -p`); das geht nur am Streaming-PC oder mit dessen Freigabe. Auch Issue- und PR-Texte des Bereichs ansehen. Erlaubt sind erfundene Namen und Platzhalter.
- **Bei einem Treffer:** Ein Secret wird bei Twitch bzw. GitHub erneuert. Einen Namen ersetzt ein PR durch einen Platzhalter, ohne ihn in Titel oder Beschreibung zu nennen. Die Historie umzuschreiben hilft bei einem öffentlichen Repository nicht mehr; eine Bereinigung (`git filter-repo`, Force-Push auf `main`) nur nach Entscheidung des Nutzers.

### Doku
- README: Funktionen, Voraussetzungen (Node-Version) und Links auf dem Stand.
- `docs/ARCHITEKTUR.md` beschreibt nur den heutigen Stand.
- Specs und `docs/DATENKATALOG.md` passen zum Code: neue Routen, Felder und Laufzeitdateien seit dem letzten Release (`git diff <letzter Tag>..origin/main --stat -- modules core lib`, `vertrag.json` je Modul).
- Gekennzeichnete Entwürfe (`[UNGEKLÄRT]`, „Entwurf“), die inzwischen entschieden sind, nachziehen.

### CHANGELOG und Version (direkt vor dem Release-PR)
- Abschnitt „Unreleased“ ordnen: zuerst „Update von <letzte Version>“ (Voraussetzungen, Schritte, Rückweg), dann je Art (`Added`, `Changed`, `Fixed`, `Documentation`, `Tests`) nur eine Überschrift, Einzelschritte eines Vorhabens zusammenfassen. Das geht schon vor der Versionsnummer; beim Release-PR kommen nur Überschrift mit Datum und der einleitende Absatz dazu.
- Oben im Abschnitt der Version ein kurzer Absatz wie bei 1.3.0: worum es geht, was sich für Verbraucher ändert, was geprüft ist. **Nötige Schritte für den Nutzer** (z. B. neue Node-Version, `npm install`, neue Scopes in der `.env`) dort zuerst.
- Version nach [Semantic Versioning](https://semver.org/lang/de/): neue Funktionen → Minor, nur Korrekturen → Patch, Entfernen oder Umdeuten einer Schnittstelle → Major (braucht ohnehin einen freigegebenen Migrationsplan).
- Version in `package.json` und `package-lock.json`, Vergleichslink am Ende des CHANGELOG.

## Nach dem Release
- **Übergabe:** Kommentar im Release-Issue mit Tag, Commit und Link zum GitHub-Release; Server-Issues, deren reale Abnahme jetzt abgeschlossen ist, schließen.
- **Aufräumen:** Veraltete Doku nach `docs/archiv/`, erledigte Issues schließen, `wartet`-Labels prüfen.
- **Leistung und Verbrauch:** die vier Benchmark-Aufgaben aus `docs/archiv/benchmark-a.md` als Messlatte, wenn sich Aufbau oder Doku deutlich geändert haben.
- **Diese Liste:** Was beim Release fehlte oder überflüssig war, hier und in der Vorlage anpassen.
