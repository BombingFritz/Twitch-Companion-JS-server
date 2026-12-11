# Spec: Bot-Account „DerBdu“

## Ziel
BdU-Antworten (inkl. Warnung und Funkstille-Ansage) und Soldbuch-Antworten erscheinen im Chat vom Bot-Konto „DerBdu“ mit „Chat Bot“-Abzeichen statt vom Broadcaster. Entscheidung: ADR 0017.

## Verhalten

### Einrichtung (einmalig, durch den Nutzer)
1. Im eigenen Chat: `/mod DerBdu`.
2. Ein Browserfenster öffnen, in dem bei Twitch „DerBdu“ angemeldet ist (z. B. privates Fenster), und `http://localhost:<PORT>/login-bot` aufrufen.
3. Twitch fragt nach der Freigabe `user:bot` und `user:write:chat`; bestätigen. Der Server speichert ID und Name des Bots in `bot.json` und meldet das in Browser und Konsole.

### `/login-bot` (GET)
- Nur lokal (Loopback-Adresse und Host `localhost`/`127.0.0.1`, wie `/token`, ADR 0013); sonst 403.
- Erzeugt einen zufälligen `state` (gültig `LOGIN_STATE_TTL_MS` = 10 min, im RAM, gemeinsam mit dem Broadcaster-Login seit ADR 0013 Nachtrag 07.11.2026) und leitet zu `https://id.twitch.tv/oauth2/authorize` weiter: `response_type=code`, `client_id`, `redirect_uri` = `REDIRECT_URI`, `scope` = `BOT_SCOPES` (`user:bot user:write:chat`), `force_verify=true`, `state`.

### `/callback` (bestehend, erweitert)
- Nur lokal; der `state` entscheidet zwischen Broadcaster-Login (`/login`) und Bot-Login (seit ADR 0013 Nachtrag 07.11.2026; vorher: ohne `state` Broadcaster-Login).
- Unbekannter, abgelaufener oder schon benutzter `state`: 400, nichts gespeichert, `tokens.json` unverändert.
- Mit `state` eines Bot-Logins (danach verbraucht): Code tauschen, `GET /helix/users` mit dem erhaltenen Token. Abgelehnt (400, nichts gespeichert), wenn
  - das Konto der Broadcaster ist (Hinweis: im Browser als DerBdu anmelden),
  - die erteilten Scopes nicht `user:bot` und `user:write:chat` enthalten.
- Sonst `bot.json` = `{bot_id, bot_login, bot_name, authorized_at}` schreiben (`saveBotConfig`). Das Bot-Token wird nicht gespeichert. `tokens.json` bleibt unverändert.

### App-Access-Token (`getAppAccessToken`)
- `POST https://id.twitch.tv/oauth2/token` mit `grant_type=client_credentials`. Nur im RAM, wiederverwendet bis 5 min vor Ablauf. Bei HTTP 401 vom Chat-Endpoint einmal neu holen und erneut senden.

### Senden (`sendChatMessage(text, replyToMessageId, feature)`)
- Kürzt auf `CHAT_MAX_CHARS` (500).
- Absender der Funktion `feature` ist der Bot (seit 14.11.2026 einstellbar, siehe „Absender je Funktion“; vorher fest `BOT_FEATURES` = `['bdu', 'uboat']`) und Bot eingerichtet: Senden mit App-Token, `sender_id` = Bot-ID, `broadcaster_id` = Broadcaster, ggf. `reply_parent_message_id`.
  - HTTP-Fehler (auch nach dem einen erneuten Versuch bei 401): Konsolenwarnung mit Status und Twitch-Meldung, dann Rückfall: Senden als Broadcaster. Bei 403 zusätzlich Hinweis „Ist DerBdu Moderator (/mod DerBdu) und ist die Freigabe noch gültig (/login-bot)?“.
  - Antwort `is_sent: false`: Konsolenwarnung mit `drop_reason`, kein Rückfall.
- Sonst: Senden als Broadcaster wie bisher (Raid-, Whitelist-Shoutouts und alle übrigen Nachrichten).
- `sendBduChatMessage` nutzt `sendChatMessage(…, 'bdu', {broadcasterPrefix})`; das Soldbuch `sendChatMessage(…, 'uboat')`.
- `options.broadcasterPrefix` steht nur vor dem Text, wenn der Broadcaster sendet. BdU-Antworten kommen von DerBdu also ohne „FT vom BdU: “ (Nutzer, 07.11.2026), im Rückfall mit. Gekürzt wird je Weg auf 500 Zeichen inklusive Präfix.

### Absender je Funktion (Nutzer, 14.11.2026; Issue #50, Spec `wetten-abstimmungen.md`, Schritt 3a)
- Je Chat-Funktion ist einstellbar, ob der Bot oder der Broadcaster sendet:
  - `bdu`: BdU-Chat
  - `uboat`: UBOAT-Soldbuch
  - `raid`: Raid-Begrüßung
  - `whitelist`: Whitelist-Begrüßung
  - `raidstats`: `!raidstats`
  - `privacy`: Antwort auf `!privat`
  - `prediction`: Wett-Ergebnis und `poll`: Abstimmungs-Ergebnis (seit Schritt 3b, Spec `wetten-abstimmungen.md`)
  - `rimworld`: RimWorld-Mod (Vorgabe Bot, Nutzer 20.11.2026) und `coinflip`: CoinFlip (Vorgabe Broadcaster), beide über die Chat-Brücke (Spec `chat-bruecke.md`, ADR 0025)
- Vorgabe wie bisher (`CHAT_SENDER_DEFAULTS`): BdU und Soldbuch über den Bot, alles andere als Broadcaster.
- Gespeichert in `chat_senders.json` (`{funktion: 'bot' | 'broadcaster'}`). Eine fehlende oder defekte Datei bzw. ein unbekannter Wert bedeutet: Vorgabe.
- „Bot“ wirkt nur, wenn ein Bot eingerichtet ist; sonst sendet der Broadcaster. Rückfall bei HTTP-Fehler wie oben.
- **Konsole:**
  - `bot sender` zeigt alle Funktionen mit Absender.
  - `bot sender <funktion> bot|broadcaster` stellt um und speichert.
- **Webkonsole:** Karte „Chat-Absender“ im Reiter „Einstellungen“, je Funktion eine Auswahl Broadcaster/Bot. Ohne eingerichteten Bot steht dort ein Hinweis, die Auswahl bleibt bedienbar.
- **`POST /api/admin/chat/sender`** `{feature, sender}`:
  - Zugriff wie die übrigen schreibenden Webkonsolen-Aufrufe: nur POST mit JSON und eigener Herkunft
  - Antwort `{ok, changed, chat_senders}`
  - Unbekannte Funktion oder unbekannter Absender: 400
- `/status` und `/api/admin/overview`: `bot_features` (Funktionen mit Absender Bot) wie bisher. Neu in der Übersicht ist `chat_senders` (`[{feature, name, sender}]`).
- Von Claude festgelegt, nicht einzeln zur Wahl gestellt:
  - Funktionsnamen und Dateiname
  - Konsolenbefehl unter `bot`
  - Wett- und Abstimmungs-Ergebnis erst mit 3b (seitdem in der Liste, Vorgabe Broadcaster)

### Channel-Emotes (Grundsatz, Nutzer 11.12.2026; Entwurf, Umsetzung in Issue #183)
DerBdu darf die Channel-Emotes von BombingFritz verwenden und soll das in Chat-Antworten tun, wo es passt. Welche Emotes es gibt, holt der Server selbst über die Twitch-API, statt sie fest im Code zu führen. Wo welche Emotes eingesetzt werden, ist noch nicht festgelegt [UNGEKLÄRT].

### Konsole und Status
- `bot show`: eingerichtet ja/nein, Name und ID, welche Funktionen über den Bot laufen, letzter Sendefehler, Einrichtungshinweis.
- `bot remove`: `bot.json` löschen; danach sendet wieder der Broadcaster. Die Freigabe bei Twitch bleibt bestehen (entziehen unter twitch.tv → Einstellungen → Verbindungen, angemeldet als DerBdu).
- Startanzeige: `Bot-Account: DerBdu (BdU-Chat, UBOAT-Soldbuch)` bzw. `Bot-Account: nicht eingerichtet – http://localhost:<PORT>/login-bot`.
- `/status`: `bot_configured`, `bot_login`, `bot_features`.

### Konstanten (heute in `core/config.js` und `core/chat.js`; die Vorgaben je Funktion melden die Module über `chatFeatures`, Stand siehe `docs/ARCHITEKTUR.md`)
`BOT_FILE = './bot.json'`, `BOT_SCOPES = 'user:bot user:write:chat'`, ~~`BOT_FEATURES = ['bdu', 'uboat']`~~ seit 14.11.2026 `CHAT_SENDERS_FILE = './chat_senders.json'`, `CHAT_FEATURES` (Namen), `CHAT_SENDER_DEFAULTS = {bdu: 'bot', uboat: 'bot'}`, `LOGIN_STATE_TTL_MS = 10 min`, `APP_TOKEN_REFRESH_MARGIN_MS = 5 min`.

## Nicht-Ziele (vorerst)
- ~~Umstellen per Konsole, welche Funktion über den Bot sendet (Wunsch Nutzer, später).~~ Umgesetzt mit „Absender je Funktion“ (14.11.2026).
- Flüstern, Empfangen von Chat über den Bot, eigene EventSub-Verbindung des Bots.
- Prüfen der Moderatorrolle per API (bräuchte zusätzlichen Scope beim Broadcaster); Fehler zeigt sich beim Senden.

## Akzeptanzkriterien
- Ohne `bot.json`: BdU und Soldbuch posten als Broadcaster (wie bisher); Startanzeige nennt `/login-bot`.
- `/login-bot` lokal: Weiterleitung mit Bot-Scopes, `force_verify` und `state`; mit fremdem Host: 403.
- `/callback` mit falschem `state`: 400, `bot.json` fehlt, `tokens.json` unverändert. Mit passendem `state` und Bot-Konto: `bot.json` geschrieben, `tokens.json` unverändert. Mit Broadcaster-Konto oder fehlenden Scopes: 400.
- Mit Bot: BdU-Antwort, BdU-Warnung und Soldbuch werden mit App-Token und `sender_id` = Bot gesendet, Antworten als Reply. Raid-Begrüßung, `!raidstats` und Whitelist-Hinweis bleiben beim Broadcaster (Test E4/E5 für `!raidstats` und Raid-Begrüßung; Whitelist-Hinweis nutzt denselben Weg ohne `feature`, kein eigener Test).
- App-Token wird für mehrere Nachrichten nur einmal geholt; nach 401 einmal neu.
- HTTP 403 vom Bot-Versand: Rückfall auf den Broadcaster, Warnung mit Moderator-Hinweis. `is_sent: false`: kein Rückfall.
- `bot remove`: Datei weg, nächste Nachricht vom Broadcaster. `/status` zeigt die Bot-Felder.
- Tests mit Attrappen (`test/bot-test.js`), kein echter Twitch-Aufruf.

## Status
umgesetzt, veröffentlicht in Version 1.1.5 (PR #16). Test mit Attrappen: 27/27 (`test/bot-test.js`, Szenarien `ablauf`, `eingerichtet` und `ohne-bot`). Mit echtem Twitch erprobt (07.11.2026): Freigabe über `/login-bot` und BdU-Antwort über DerBdu funktionieren. Noch offen: ob das Abzeichen „Chat Bot“ erscheint und wie sich Twitch ohne Moderatorrolle verhält [UNGEKLÄRT].
