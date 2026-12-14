# Mitarbeit

Der Twitch Companion JS server ist das Projekt eines einzelnen Streamers. Änderungen am Code macht der Betreiber selbst, zusammen mit KI-Assistenten. Beiträge von außen laufen über Issues.

## Etwas wird vom Server gebraucht (Widgets, Plugins, Mods)
- Lies zuerst [docs/VERBRAUCHER.md](docs/VERBRAUCHER.md): wer den Server nutzt, Regeln und Kennung für Verbraucher.
- Lege ein Issue mit der Vorlage **„Serveranforderung“** an. Verbraucher ändern in diesem Repository weder Code noch Doku.
- Schnittstellen gelten erst, wenn sie in einer Spec unter [docs/specs/](docs/specs/) stehen. Bestehende Schnittstellen ändern sich nur rückwärtskompatibel.

## Fehler melden
- Issue mit: was passiert ist, was erwartet war, Schritte zum Nachvollziehen, Server-Stand (Version aus `/status` oder Commit).
- **Keine** Tokens, Client-Secrets, Webhook-Adressen, privaten Netzwerkadressen oder Chat-Protokolle mit Namen. Platzhalter wie `<CLIENT_SECRET>` genügen.
- Sicherheitslücken nicht öffentlich, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Code ändern
Die Regeln für Änderungen stehen in [AGENTS.md](AGENTS.md); sie gelten für Menschen wie für KI-Assistenten. Kurz:
- Branch vom aktuellen `main`, kleine Schritte, Code, Tests und Doku im selben Pull Request
- vor dem Commit `npm run check` und die Tests der geänderten Bereiche; die volle Reihe (`npm test`) läuft in der CI
- Aufbau und Regeln für Module: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md)
- Pull Requests füllen die Vorlage vollständig aus; gemergt wird nur bei grüner CI

## Lizenz
Der Server steht unter der PolyForm Perimeter License 1.0.1 ([LICENSE.md](LICENSE.md)). Beiträge zu diesem Repository stehen unter derselben Lizenz.
