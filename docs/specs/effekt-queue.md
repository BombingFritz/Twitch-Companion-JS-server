# Spec: Effekt-Queue

## Ziel
Follow-, Sub- und Gift-Ereignisse gebündelt und nacheinander als Home-Assistant-Webhook ausgeben.

## Verhalten
- Auslöser: siehe „Effekt-Auslöser“ in docs/ARCHITEKTUR.md.
- `scheduleEffect(type, meta)` bündelt Ereignisse desselben Typs. Der 2,5-s-Timer startet bei jedem Ereignis neu. Danach entsteht ein Job `{type, count, meta}`.
- `processEffectQueue` arbeitet Jobs sequenziell ab, mindestens 4 s nach dem vorherigen.
- `auto`: `triggerEffect` sofort. `off`: wartende Jobs werden verworfen (ohne Eintrag im Event-Log). Den früheren Modus `manual` gibt es nicht mehr (ADR 0010, Nachtrag 09.11.2026).
- Umgeschaltet wird nur über `setEffectMode(mode)`, sowohl von der Webkonsole (`POST /api/admin/effects/mode`, ADR 0018) als auch vom Konsolenbefehl `effects mode`.
- `triggerEffect` schreibt in `events.json` und sendet an `HA_WEBHOOK_URL`, falls gesetzt.
- Vor der Verarbeitung ignoriert der Server bereits gesehene `message_id`s.

## Antwort von Home Assistant
Laut Quellcode von Home Assistant 2026.12.3 (`homeassistant/components/webhook/__init__.py`, `homeassistant/util/network.py`; gelesen am 21.12.2026, nicht am echten System geprüft):
- HTTP 200 kommt auch bei unbekannter Webhook-ID, bei einem Fehler in der Automation und, wenn der Webhook `local_only` hat, bei einem Aufruf von außerhalb des lokalen Netzes. Nur eine nicht erlaubte Methode ergibt 405, `HEAD` immer 200.
- Als lokal zählen Loopback, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, IPv6 `fc00::/7` und Link-Local. Nicht lokal sind Tailscale-Adressen (100.64.0.0/10) und öffentliche IPv6-Adressen: Löst der Name in `HA_WEBHOOK_URL` auf eine solche Adresse auf, lehnt Home Assistant still ab. Sicher ist die LAN-IPv4-Adresse.
- Der Server erkennt solche Fehler also nicht. Bleiben Effekte aus, steht der Grund im Log von Home Assistant: ein abgelehnter Aufruf als Warnung „Received remote request for local webhook“. Eine unbekannte Webhook-ID meldet Home Assistant nur auf Stufe INFO, mit der Standardeinstellung erscheint sie nicht.

## Home Assistant auch ohne den Server auslösen
Home Assistant ist optional. Hooks lassen sich auch unabhängig vom Server auslösen. Beim Betreiber dieses Servers schickt eine Multi-Aktion auf dem Stream Deck einen Webhook an Home Assistant, der das WLED-Skript oder die Playlist startet; eine solche Multi-Aktion lässt sich um weitere Aktionen wie Hotkeys oder Batch-Dateien ergänzen. Das ist eine Möglichkeit von mehreren, jeder andere Weg, der den Webhook aufruft, geht genauso, auch ohne Stream Deck.

## Nicht-Ziele
- Keine Effekte für Raids.
- Kein Retry bei Webhook-Fehlern.

## Akzeptanzkriterien
- 5 Follows innerhalb von 2,5 s erzeugen genau einen Webhook mit `count: 5`.
- Zwei Jobs werden mit mindestens 4 s Abstand ausgelöst.
- Ein Gift-Bomb mit 3 Subs erzeugt genau einen Webhook mit `type: "gift"` und `meta.giftCount: 3`.
- Die `frühen` Events `channel.subscribe`, `channel.subscription.gift` und `channel.subscription.message` erzeugen keinen Webhook.
- Eine `sub`-Chat-Ankündigung mit `is_gift` erzeugt keinen Webhook.
- Andere Chat-Ankündigungen des eigenen Kanals (z. B. `gift_paid_upgrade`) erzeugen keinen Webhook, erscheinen aber im Protokoll als „nicht ausgewertet“ (außer `raid`). Ankündigungen aus fremden Kanälen erscheinen nicht (ADR 0008, Nachtrag).
- Im Modus `off` wird kein Webhook gesendet und die Queue ist danach leer.
- Der Modus bleibt nach einem Neustart erhalten.
- Das Webhook-Payload entspricht dem Schema in docs/ARCHITEKTUR.md.

## Berührte Funktionen/Dateien
`scheduleEffect`, `enqueueEffect`, `processEffectQueue`, `setEffectMode`, `triggerEffect`, `handleChatNotification`, `isDuplicateMessage`, `wasRecentlyTriggered`, `loadEffectMode`, `saveEffectMode`; `effect_mode.json`, `events.json`
