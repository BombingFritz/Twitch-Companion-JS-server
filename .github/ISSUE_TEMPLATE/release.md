---
name: Release
about: Checkliste für ein Release (Einzelheiten in docs/RELEASE.md)
title: 'Release <Version>'
labels: ''
---

<!-- Keine Secrets, Zuschauernamen oder privaten Adressen. Treffer der Prüfung P7 nur dem Nutzer nennen. -->

- **Version:** <!-- z. B. 1.4.0 -->
- **Geplant:** <!-- Datum, ggf. nach welchen Streams -->
- **Letztes Release:** <!-- Tag -->

## Vor dem Release
- [ ] **Tests:** CI auf `main` grün
- [ ] **Tests:** volle Reihe lokal unter Windows (`npm test`)
- [ ] **Tests:** reale Abnahme im Stream (Live-Test-Issue, Label `wartet`)
- [ ] **Testpraxis (#59):** CI-Läufe seit dem letzten Release ausgewertet, Fehler aus dem Betrieb mit Test? Entscheidung:
- [ ] **Abhängigkeiten:** `npm audit`, Dependabot, `npm outdated`, `engines`
- [ ] **P7, Historie:** Bereich: <!-- Start, z. B. Tag des letzten Releases; alle Refs einschließlich PR-Stände ab dort -->
  - [ ] Secrets (`gitleaks`)
  - [ ] private Adressen und Webhook-IDs
  - [ ] Laufzeitdateien
  - [ ] Zuschauernamen (am Streaming-PC)
- [ ] **Doku:** README, `docs/ARCHITEKTUR.md`, Specs, `docs/DATENKATALOG.md`
- [ ] **CHANGELOG** geordnet, nötige Schritte für den Nutzer oben
- [ ] **Version** in `package.json` und `package-lock.json`, Vergleichslink
- [ ] **Release-PR** gemergt (Nutzer, CI grün)
- [ ] **Tag und GitHub-Release** (Nutzer oder ausdrücklicher Auftrag)

## Nach dem Release
- [ ] Übergabe als Kommentar, erledigte Server-Issues geschlossen
- [ ] Veraltete Doku ins Archiv, erledigte Issues geschlossen, `wartet` geprüft
- [ ] Benchmark als Messlatte (falls Aufbau oder Doku deutlich geändert)
- [ ] `docs/RELEASE.md` und diese Vorlage angepasst, falls nötig
