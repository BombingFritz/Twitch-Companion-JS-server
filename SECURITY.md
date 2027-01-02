# Sicherheit

## Sicherheitslücken melden

Bitte **kein öffentliches Issue** mit Einzelheiten zu einer Sicherheitslücke anlegen.

Melde sie stattdessen privat über GitHub: Reiter **Security** → **Report a vulnerability**. Die Meldung sehen nur du und der Betreiber des Repositorys.

Ist das Formular nicht verfügbar, lege ein Issue an, das nur um Kontakt bittet, ohne Einzelheiten zur Lücke.

Hilfreich in der Meldung:
- betroffener Teil (z. B. Endpunkt, Datei, Modul) und Server-Stand (Version aus `/status` oder Commit)
- Schritte zum Nachvollziehen und mögliche Folgen
- **keine** echten Tokens, Client-Secrets, Webhook-Adressen, privaten Netzwerkadressen oder Chat-Protokolle mit Namen; Platzhalter wie `<CLIENT_SECRET>` genügen

## Unterstützte Stände

Sicherheitskorrekturen gibt es nur für den aktuellen Stand von `main` bzw. das neueste Release.

## Was zum Server gehört

Der Server läuft auf dem Streaming-PC und lauscht nur auf `127.0.0.1` und `::1`. Besonders schützenswert sind:
- `/token` (gibt den Twitch-Zugang nur mit eingeschaltetem Notschalter an Widgets heraus, ADR 0029) und die Prüfung von Herkunft und Host (ADR 0013)
- die Webkonsole unter `/TwitchCompanionAdmin` und `/api/admin/…` (ADR 0018)
- die Laufzeitdateien im Arbeitsverzeichnis, vor allem `tokens.json` und `.env`

Widgets, das Stream-Deck-Plugin und die RimWorld-Mod sind eigene Repositories; Lücken dort bitte dort melden.

## Antwort

Das Projekt betreut eine Person in der Freizeit. Eine feste Antwortzeit gibt es nicht; Meldungen werden so bald wie möglich gelesen und, wenn nötig, zuerst behoben und erst danach öffentlich beschrieben.
