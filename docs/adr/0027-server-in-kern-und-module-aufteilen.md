# ADR 0027: Server in Kern und Module aufteilen

**Status:** Akzeptiert (27.11.2026). Folgt auf das Release 1.2.0; ergänzt 0024 (zentraler Twitch-Zugriff) und 0018 (Webkonsole).

**Vom Nutzer entschieden:**
- 24.11.2026: Nach dem Release 1.2.0 wird der Server in funktionelle Gruppen aufgeteilt. Ziele: Weiterentwicklung straffen, Fehlersuche und Entwicklung je Bereich trennen.
- 27.11.2026:
  - Kern in `core/`, Module in `modules/<name>/`; `lib/` bleibt für reine Logik.
  - Zuerst die Kern-Grundlagen ohne Verhalten, dann die Anmeldung mit Topics als erstem Modul.
  - Neue Funktionen warten, bis ihr Bereich umgezogen ist; Fehlerbehebungen gehen jederzeit.
  - Einstellungen der Module für den gemeinsamen Reiter kommen später als eigener Schritt, nicht im Umbau.

**Von Claude festgelegt, nicht einzeln zur Wahl gestellt:**
- Aufteilung des Kerns in Dateien
- Form der Anmeldung eines Moduls
- Liste und Schnitt der Module
- Regeln für Abhängigkeiten mit internem Ereignisbus
- Reihenfolge ab Schritt 3
- volle Testreihe je Schritt
- Release 1.3.0 nach dem Umbau

## Kontext
- **Größe:** `server.js` hat 4168 Zeilen (Stand `5e44516`). Darin liegen Konstanten, Laufzeitzustand, Express-Endpunkte, der EventSub-Empfang, Chat- und Konsolenbefehle, die Webkonsole und rund 15 Funktionsbereiche nebeneinander.
- **Ausgelagert ist nur reine Logik:** 17 Dateien in `lib/` ohne Express und ohne Twitch, etwa `twitch-api`, `live-state`, `chat-bridge`, `stream-session`, `uboat-save`.
- **Verflechtung über gemeinsame Hilfsfunktionen.** Sie werden aus fast allen Bereichen aufgerufen:

| Hilfsfunktion | Aufrufe in `server.js` |
|---|---|
| `loadTokens` | 32 |
| `getValidAccessToken` | 27 |
| `logIfChanged` | 25 |
| `twitchApi` | 23 |
| `streamSession` | 20 |
| `stats.count` | 17 |
| `currentCategory` | 17 |
| `moduleSwitches` | 13 |
| `sendChatMessage` | 10 |

  Diese Funktionen gehören in einen Kern, auf den die Bereiche zugreifen, statt sie über die ganze Datei verstreut zu nutzen.
- **Drei Stellen sammeln zentral für alle Bereiche:**
  - der `if (subType === …)`-Block im EventSub-Empfang (rund 200 Zeilen),
  - der Konsolen-Handler `rl.on('line')` mit `printConsoleHelp` (rund 370 Zeilen),
  - die Übersicht der Webkonsole (`/api/admin/overview`).

  Jede neue Funktion ändert alle drei Stellen. Deshalb kommen sich parallele Sessions in die Quere; AGENTS.md erlaubt deshalb nur eine schreibende Session für `server.js`.
- **Bisheriges Vorgehen** (OFFEN, technische Schuld): nur auslagern, wenn ein Bereich ohnehin angefasst wird. Das hat reine Logik nach `lib/` gebracht, die Datei aber in knapp zwei Wochen von rund 3300 (14.11.2026) auf rund 4170 Zeilen wachsen lassen.
- **Produktausrichtung** (AGENTS.md): Eine Grundfunktion läuft ohne Module, und Module hängen so wenig wie möglich voneinander ab. Fernziel P3 in OFFEN: Module lassen sich an- und abschalten, später vielleicht installieren.

## Entscheidung

### 1. Drei Schichten
- **`server.js` setzt nur zusammen:**
  - Konfiguration laden
  - den Kern erzeugen
  - die Module in fester Reihenfolge anmelden
  - den Server starten

  Ziel: unter 200 Zeilen. Am 10.12.2026 neu gefasst als prüfbare Regeln statt einer Zeilenzahl, siehe Nachtrag „Z3 neu gefasst“ am Ende.
- **Kern** (`core/`): was jede Funktion braucht und was ohne Module laufen muss.

| Datei | Inhalt |
|---|---|
| `core/config.js` | `.env`, Konstanten des Kerns |
| `core/store.js` | `writeJsonAtomic`, `load…`/`save…`-Hilfen für JSON-Dateien |
| `core/log.js` | `logIfChanged`, Bereinigung, Fehlerprotokoll, Puffer des Live-Logs |
| `core/http.js` | Express-App, Herkunftsprüfung, `isLocalWidgetRequest`, Admin-Schutz, HTTP-Protokoll |
| `core/auth.js` | Tokens, `/login`, `/callback`, `/token`, Bot-Freigabe |
| `core/eventsub.js` | Verbindung, Keepalive, Entdopplung, Abo-Liste und Verteiler nach Ereignistyp |
| `core/chat.js` | `sendChatMessage`, Bot-Absender, „Chat-Absender“ je Funktion |
| `core/console.js` | Befehlsliste und Hilfe |
| `core/state.js` | gemeinsamer Laufzeitstand: Kategorie, Stream live, `!privat`-Liste, Modul-Schalter |
| `core/events.js` | kleiner interner Ereignisbus (Node `EventEmitter`) |

  `lib/twitch-api.js` bleibt, wie es ist (ADR 0024).
- **Module** (`modules/<name>/index.js`): je Funktionsbereich ein Ordner. Ein Modul meldet beim Start an, was es braucht:

```js
module.exports = function create(ctx) {   // ctx: config, store, log, http, twitch, chat, state, events, effects, stats
  return {
    name: 'topics',
    switchable: true,                     // erscheint als Modul-Schalter
    routes(router) { … },                 // eigene Endpunkte
    eventsub: [{ type, version, condition, handle }],
    chatCommands: [{ match, handle }],
    consoleCommands: [{ name, help, handle }],
    overview() { … },                     // Beitrag zu /api/admin/overview
    on: { 'stream.online': …, 'category.changed': … },
  };
};
```

  Reine Logik bleibt in `lib/` und bleibt ohne Server testbar. Das Modul verbindet sie mit dem Kern.

### 2. Vorgeschlagene Module
Die Zeilenzahlen sind grob nach dem heutigen Stand geschätzt.

| Modul | Inhalt | etwa Zeilen |
|---|---|---|
| `effects` | Home-Assistant-Effekte, Warteschlange, `events.json`, Effekt-Modus | 250 |
| `raid` | Begrüßung, Raid-Log, Rangliste, `!raidstats`, Warteschlange, Raid-Shoutout | 400 |
| `whitelist` | Whitelist, Aktivitätsprüfung, Begrüßungs-Shoutout | 250 |
| `subgoal` | Sub-Goal über EventSub, `/api/twitch/subcounter` | 120 |
| `stats` | Statistik, Stream-Ablauf, Berichte, Zuschauer, Glückspilz | 300 |
| `predictions` | Wette und Abstimmung, Ergebniszeilen, Abstimmung für Verbraucher | 200 |
| `chat-bridge` | Chat-Brücke, aktive Chatter, Kanal-Infos | 200 |
| `privacy` | `!privat` | 80 |
| `bdu` | BdU-Chat | 250 |
| `uboat` | Soldbuch, Verlauf, Zuordnung | 300 |
| `kartei` | Stream-Kartei | 150 |
| `topics` | Intro-Topics, Stream-Deck-Endpunkte | 200 |
| `admin` | Webkonsole: Seite, Übersicht, Einstellungen, Server-Steuerung | 400 |

### 3. Regeln für Abhängigkeiten
- **Module hängen nur am Kern, nicht aneinander.**
  - Brauchen zwei Module dieselbe Information, liegt sie im Kern (`state`) oder kommt als Ereignis über `core/events.js`.
  - Beispiele für Ereignisse: `chat.message`, `raid.in`, `raid.out`, `stream.online`, `stream.offline`, `category.changed`, `privacy.changed`.
  - Ein abgeschaltetes Modul bricht so nichts anderes.
- **Der Kern kennt keine Module.**
  - Er ruft sie nur über die angemeldeten Listen auf: Abos, Befehle, Routen, Übersicht.
  - `effects` und `stats` sind Ausnahmen mit festem Platz in `ctx`, weil viele Module Effekte auslösen oder zählen. Ohne Home Assistant bleibt `effects` ein stiller Dienst.
- **Die Webkonsole sammelt nur ein:**
  - Jedes Modul liefert seinen Teil der Übersicht und seine Einstellungen selbst.
  - Der gemeinsame Einstellungs-Reiter (Nutzer, 13.11.2026) wird damit später einfacher.

### 4. Regeln für den Umbau
- **Schrittweise, je Bereich ein PR.** Nur verschieben und anschließen, ohne das Verhalten zu ändern. Kein neues Feature im selben PR.
- **Gleiches Verhalten nach außen:**
  - Endpunkte, Felder, Logzeilen, Konsolenbefehle und Laufzeitdateien bleiben gleich.
  - Die Tests prüfen viele Logzeilen wörtlich und sind damit das Sicherheitsnetz.
  - Tests ändern sich nur, wo ein Pfad oder Dateiname wechselt.
- **Volle Testreihe:** je Schritt lokal und in der CI, nicht nur gezielte Tests, weil sich beim Verschieben Nebenwirkungen zeigen können.
- **Reihenfolge:**
  1. Kern-Grundlagen ohne Verhalten: `config`, `store`, `log`, `http`
  2. Anmeldung von Konsolenbefehlen, Routen und EventSub-Abos, dazu `topics` als erstes Modul; es nutzt fast alle Arten der Anmeldung
  3. `auth`, `chat`, `state`, `events`
  4. die übrigen Module, die am wenigsten verflochtenen zuerst: `subgoal`, `kartei`, `uboat`, `bdu`, `chat-bridge`, `privacy`, `predictions`, `stats`, `whitelist`, `raid`, `effects`
  5. zuletzt `admin`
- **Nach dem Umbau** prüft ein Teststream den Gesamtstand, dann folgt das Release 1.3.0.
- **Während des Umbaus:**
  - Neue Funktionen kommen erst nach dem Umzug ihres Bereichs, dann gleich in das Modul. Das betrifft zum Beispiel #92, #93, #98 und #100.
  - Fehlerbehebungen gehen immer.
  - Einstellungen der Module werden im Umbau nicht neu angemeldet; der gemeinsame Einstellungs-Reiter folgt als eigener Schritt auf der neuen Struktur.
  - Je Kern-Schritt arbeitet nur eine Session am Server. Sind die Module getrennt, darf je Modul eine Session arbeiten.

## Verworfene Alternativen
- **Neu schreiben in einem Zug:** zu großes Risiko für den laufenden Streambetrieb; Fehler wären nicht mehr einem Schritt zuzuordnen.
- **Weiter wie bisher** (auslagern, wenn ohnehin angefasst): Die Datei wächst dabei schneller, als sie schrumpft (siehe Kontext).
- **Mehrere Prozesse oder Dienste je Modul:** mehr Betrieb, mehr Startprobleme und ein zweites EventSub-Kontingent, ohne Gewinn für einen lokalen Server.
- **Framework oder TypeScript einführen:** mehr Umbau als nötig. Die Trennung geht mit einfachen CommonJS-Modulen und bleibt mit dem heutigen Testgerüst (`Module._load`) kompatibel.
- **Nur Dateien nach Zeilen teilen, ohne Anmeldung:** Die drei zentralen Stellen (EventSub, Konsole, Übersicht) blieben, und jede neue Funktion müsste sie weiter anfassen.

## Konsequenzen
- **Mehr Dateien.** Dafür ist jeder Bereich für sich lesbar, und ein Fehler im Log (`[BdU]`, `[UBOAT]` …) führt in einen Ordner.
- **AGENTS.md ändert sich an zwei Stellen,** jeweils im PR, der die neue Form einführt. Bis dahin gelten die heutigen Konventionen:
  - Die Architekturkonventionen werden neu geschrieben: neues Modul statt „eigene `subscribeToXYZ` im `session_welcome`-Block“, Konsolenbefehl im Modul statt im `rl.on('line')`-Block.
  - Die Regel „nur eine schreibende Session für `server.js`“ gilt künftig für den Kern; Module können parallel bearbeitet werden.
- **ARCHITEKTUR.md** wird nach Kern und Modulen gegliedert.
- **Die Tests** bleiben als Verhaltenstests gültig. Neue Module bekommen eigene Tests nach dem Muster der heutigen.
- **Die Modul-Schalter** werden einheitlich: Jedes Modul mit `switchable` erscheint in Konsole und Webkonsole, ohne eigene Zeilen dort.
- **Grundlage für P3:** Module lassen sich später als optionale Bausteine ausliefern.

## Verworfen bei der Entscheidung (27.11.2026)
- **Alles unter `src/`:** zusätzliche Pfadänderungen in Tests und Doku ohne Gewinn.
- **Gleich ein Pilot-Modul:** Der erste PR wäre größer geworden; das Muster zeigt sich mit Topics in Schritt 2 früh genug.
- **Dringende Funktionen vorher noch in `server.js`:** Sie hätten später ein zweites Mal umziehen müssen.
- **Einstellungen gleich mit anmelden:** Das hätte den Umbau vergrößert und Verhalten geändert.

## Nachtrag 27.11.2026: Ist-Form der Anmeldung, `ctx` und Reihenfolge ab Schritt 3

**Anlass:** Zwei Reviews des Umbaus nach Schritt 3a (vom Nutzer eingebracht, 27.11.2026). Claude hat die Befunde E1 bis E17 am Code geprüft und bewertet; hier steht, was davon übernommen wird.

**Vom Nutzer entschieden (27.11.2026):**
- Bewertung der Befunde und dieser Nachtrag freigegeben.
- Unbehandelte asynchrone Fehler: lieber Stabilität, wenn der Zustand klar erkennbar ist und protokolliert wird (Abschnitt 10).
- Komplexe Module dürfen eigene Regeln für KI-Sessions haben (Anregung des Nutzers, Abschnitt 8).
- Die Abhängigkeitsregeln werden fest geprüft, nicht nur beschrieben (Abschnitt 8).

**Von Claude festgelegt, nicht einzeln zur Wahl gestellt:**
- Teilung von Schritt 3 in 3a bis 3d
- Form der Haken
- Regeln für `ctx` und Zustand
- eigener Architekturtest statt dependency-cruiser

### 1. Reihenfolge ab Schritt 3
Ersetzt Schritt 3 und den Anfang von Schritt 4 unter „Regeln für den Umbau“:
- **3a** `core/auth.js`: Tokens, Login, Bot-Freigabe, Twitch-Zugriff (PR #107)
- **3b** `core/chat.js`: Chat-Versand, Absender je Funktion (Branch `umbau/chat`)
- **3c** `core/state.js` und `core/events.js`: gemeinsamer Stand (Kategorie, Stream live, `!privat`-Liste, Modul-Schalter) und Ereignisbus
- **3d** `core/eventsub.js`: Verbindung, Keepalive, Entdopplung, Abo-Register und Verteiler nach Ereignistyp; dazu die Anmeldung von Chat-Befehlen. Pilot ist `subgoal` (EventSub-Abo und Endpunkt); es zieht damit aus Schritt 4 vor.
- **vor 3d:** ein Vertragsschnappschuss als Test, aufgenommen auf `5e44516` (Ausgangsstand des Umbaus). Er enthält:
  - Ausgabe von `help`
  - Routen mit Methode
  - Abo-Liste mit Typ, Version und Bedingung
  - Felder von `/api/admin/overview`
  - Home-Assistant-Payloads je Effekttyp

  Abweichungen davon nur, wo ein PR sie nennt.
- **Schritt 4** wie bisher, ohne `subgoal`: `kartei`, `uboat`, `bdu`, `chat-bridge`, `privacy`, `predictions`, `stats`, `whitelist`, `raid`, `effects`. Zuletzt `admin`.
- **Prüfpunkte im Stream:**
  - **B** nach 3d: Der Kern ist dann vollständig.
  - **C** nach `raid` und `effects`.
  - Danach, wie bisher, der Teststream vor dem Release 1.3.0.
- **`core/console.js`** entsteht, wenn im Konsolen-Handler nur noch Kernbefehle übrig sind. Bis dahin laufen die Befehle der Module über `core/modules.js`.

### 2. Ist-Form der Modul-Anmeldung
Ersetzt die Skizze unter „1. Drei Schichten“. Ein Modul exportiert `create…Module(ctx)` und gibt ein Objekt mit diesen Teilen zurück. Alle Teile sind freiwillig.

| Teil | seit | Zweck |
|---|---|---|
| `name` | 2 | Kurzname; Schlüssel in `/api/admin/overview` und Präfix für Fehlermeldungen des Modul-Hosts |
| `routes.widget(app)`, `routes.admin(app)` | 2 | Endpunkte. `widget` an der alten Stelle, `admin` nach dem Schutz der Webkonsole |
| `consoleCommands: [{ name, help, handle(parts) }]` | 2 | Konsolenbefehle mit Hilfezeilen |
| `overview()` | 2 | eigener Teil der Übersicht |
| `on: { '<ereignis>': fn }` | 2 | Reaktion auf interne Ereignisse (Abschnitt 6) |
| `isQuiet(req, res)` | 2 | erfolgreicher Abruf erscheint nicht im HTTP-Protokoll (Abfragen im Sekundentakt, z. B. Stream Deck) |
| `showsSilentEffects()` | 2 | Nur Topics. Wandert mit `effects` in den Effektdienst. |
| `eventsub: { afterWelcome: [schritt(sessionId)], on: { '<typ>': fn(event, msg) } }` | 3d | EventSub. Präzisiert bei der Umsetzung (`subgoal`, 29.11.2026): Statt einer Liste `{type, version, condition}` legt das Modul seine Abos in einem Schritt nach dem Welcome selbst an (`ctx.createSubscription`), mit seiner eigenen Logzeile, und holt dort seinen Ausgangsstand. Die Startlog-Zeilen bleiben so gleich (Vertragstest). |
| `chatCommands: [{ name, modOnly, cooldownMs, handle(evt, args) }]` | 3d, dritter PR | Chat-Befehle. Erstes Wort, ohne Groß-/Kleinschreibung, nur eigener Kanal. Der Aufruf kommt am Ende der Chat-Kette. Doppelte und von `server.js` belegte Befehle (`SERVER_CHAT_COMMANDS`) werden beim Anmelden abgelehnt. Die Chat-Brücke leitet sie nicht weiter. |
| `pollPaths: ['/pfad']` | 3d | Leseendpunkte, die Widgets im Takt abfragen. Erfolgreiche Abrufe erscheinen nur mit `http debug on` im Protokoll. Begründung: Der Schalter `http debug` liegt im Kern; ohne den Haken müsste jedes Modul mit solchen Endpunkten ihn kennen (`subgoal`, später `predictions`, `stats`, `privacy`). |
| `switchable` | zweites schaltbares Modul | Das Modul erscheint als Modul-Schalter. Seit 3c liegt der Schalter in `core/state.js`, nicht mehr in `server.js`. Präzisiert in 3c, 28.11.2026: Der Haken selbst kommt erst mit dem zweiten schaltbaren Modul. Bis dahin legt `MODULE_NAMES` in `server.js` die Schalter und ihre Reihenfolge fest (Konsole, Webkonsole, `modules.json`), und Topics nutzt seinen Schalter über `ctx.state`. Mit nur einem Modul würde der Haken die Reihenfolge gefährden, ohne etwas zu sparen. |
| `start()`, `stop()` | erstes Modul mit eigenem Timer | Lebenszyklus (Abschnitt 7) |

**Regeln:**
- **Neue Haken:** Ein neuer Haken kommt nur mit Begründung in diesem ADR dazu. Nutzt ihn nur ein Modul, steht dabei, warum er nicht in einen Kerndienst gehört.
- **Doppelte Anmeldungen:** `add()` bricht beim Start mit klarer Meldung ab bei:
  - doppelten Modulnamen
  - doppelten Konsolen- oder Chat-Befehlen
  - einem Modulbefehl, der einen eingebauten Befehl überdecken würde; die Liste der eingebauten Befehle gibt `server.js` mit

  Doppelte Routen prüft der Host nicht, weil Express sie ohne eigene Hülle nicht meldet. Die Pfade stehen in den Specs.
- **Gleiche Abos:** Melden zwei Module dasselbe Abo an (Typ, Version, Bedingung), legt der Verteiler es einmal an und ruft beide Handler auf. Die Abo-Liste bei Twitch bleibt so unverändert.
  Präzisiert in 3d (29.11.2026): Ein Typ, den mehrere Bereiche brauchen (`channel.chat.message`, `stream.online`), abonniert `server.js` bzw. später der Kern einmal. Module hören nur mit `eventsub.on` zu und legen dafür kein eigenes Abo an. Ein Zusammenfassen gleicher Abos kommt erst, wenn zwei Module wirklich dasselbe eigene Abo brauchen.
- **Übergang beim Einhängen** (3d): Solange `server.js` noch Bereiche enthält, hängt es ein Modul mit Namen an dessen bisheriger Stelle ein (`mountRoutes`, `helpLines`, `mountEventSub`). Reihenfolge von Routen, Hilfe, Abos und Logzeilen bleibt so gleich. Module ohne eigene Stelle kommen an die gemeinsame Stelle. Sind alle Bereiche umgezogen, entfallen die Namen.

### 3. `ctx`
- **Einmal gebaut:** `server.js` baut die Kerndienste einmal (Composition Root) und gibt jedem Modul nur die, die es nutzt. Das sind Objekte, keine losen Einzelfunktionen:
  - `config`, `store`, `log`, `access` (Herkunft, Admin-Schutz)
  - `twitch` (`twitchApi`), `chat`, `state`, `events`
  - `effects`, `stats`
- **Grenzen:**
  - Kein Modul bekommt Funktionen oder Zustand eines anderen Moduls.
  - Kein fester Höchstwert für die Breite von `ctx`. Braucht ein Modul viele Einzelwerte aus `server.js`, fehlt ein Kerndienst.
- **Zugriffe nach außen:**
  - Twitch nur über `ctx.twitch` (ADR 0024).
  - Home Assistant nur über `ctx.effects`.
  - Andere externe Dienste (z. B. die KI des BdU) laden ihren Client wie bisher selbst; die Tests ersetzen ihn weiter über `Module._load`.
- **Topics** stellt in 3c auf diese Form um: `ctx.state` statt `isEnabled`, `switchModule` und `stateLabel`.

### 4. Zustand
- **Besitzer:** Jede veränderliche Variable auf oberster Ebene von `server.js` (Stand 3b: 27) bekommt beim Umzug ihres Bereichs genau einen Besitzer: das Modul (privat) oder `core/state.js`.
- **`core/state.js`** hält nur, was mindestens zwei Bereiche lesen: Kategorie, Stream live, `!privat`-Liste, Modul-Schalter.
- **Zugriff:** Andere Bereiche lesen und ändern den Zustand nur über Funktionen seines Besitzers. Eine Änderung läuft über genau eine Funktion (Regel aus `BUGS.md`, Effekt-Modus).
- **Übersicht:** `ARCHITEKTUR.md` führt eine Tabelle mit Bereich, Stand des Umzugs, Besitz des Zustands und Test ohne Server.
- **Ort der Logik:** Reine Logik, die nur ein Modul nutzt, darf auch im Modulordner liegen, als eigene Datei und ohne Server testbar. Gemeinsam genutzte reine Logik bleibt in `lib/`.

### 5. Effekte und Statistik
Beide behalten ihren festen Platz in `ctx` (Abschnitt 3 des ADR). Der Vertrag gilt schon heute und bleibt beim Umzug von `effects` und `stats` gleich:
- **`ctx.effects.schedule(type, meta)`:**
  - kehrt sofort zurück und wirft nicht
  - bündelt und reiht ein wie bisher
  - Ohne `HA_WEBHOOK_URL` oder bei Effekt-Modus „aus“ geht nichts hinaus, ohne Fehler.
  - Die Payload `{type, count, meta, timestamp}` bleibt unverändert.
- **`ctx.stats.count(name)`** wirkt auch bei abgeschalteter Statistik und tut dann nichts.
- **Keine Voraussetzung:** Kein Modul setzt voraus, dass Home Assistant eingerichtet oder die Statistik an ist.

### 6. Interne Ereignisse
- **Fehler je Handler:** `core/events.js` (3c) fängt je Handler synchrone Fehler **und abgelehnte Promises** und loggt sie mit dem Modulnamen. Bisher fing `moduleHost.emit` nur synchrone Fehler. Ein abgelehntes Promise hätte den Server beendet, weil es keinen Fänger für `unhandledRejection` gibt. Ein Test sichert das ab.
- **Eigener Bus statt `EventEmitter`** (präzisiert die Dateitabelle oben, Schritt 3c):
  - Node-`EventEmitter` hält beim ersten Fehler eines Empfängers die übrigen an.
  - Abgelehnte Promises leitet er höchstens an ein `'error'`-Ereignis weiter.
  - `core/events.js` ist deshalb ein eigener Bus von rund 40 Zeilen.
- **Katalog:** `ARCHITEKTUR.md` bekommt einen Abschnitt „Interne Ereignisse“ mit Ereignis, Erzeuger, Bedeutung und Empfängern. Ein neues Ereignis kommt nur mit Eintrag dort.
- **Ereignis oder Aufruf:** Ein Ereignis benachrichtigt beliebig viele Empfänger. Eine Anfrage, die eine Antwort braucht, ist ein direkter Aufruf eines Kerndienstes.
- **Ketten:** Ein Handler löst kein weiteres Ereignis aus, außer der Katalog nennt die Kette und ihr Ende.

### 7. Lebenszyklus
- **Haken:** `start()` und `stop()` sind freiwillig.
  - Der Host ruft `start()` nach dem Anmelden aller Module auf, vor `listen`.
  - `stop()` ruft er beim Beenden und Neustart des Servers auf.
- **Timer:** Timer, Intervalle und offene Verbindungen (z. B. SSE) eines Moduls beginnen in `start()` und enden in `stop()`.
- **Einführung:** Kommt mit dem ersten Modul, das eigene Timer hat. Der Prüftimer der Tokens in `createAuth` zieht dann ebenfalls in `start()`.
- **„Deaktiviert“:** Für jedes schaltbare Modul legt seine Spec fest, was „deaktiviert“ heißt: neue Aktionen ablehnen, laufende beenden oder auslaufen lassen.
- **Später (P3):** Ein Test „Prozess endet nach `stop()` aller Module von selbst“ folgt mit dem An- und Abschalten von Modulen zur Laufzeit.

### 8. Absicherung
- **Architekturtest:** `test/architektur-test.js` gehört zur Testreihe. Ein Verstoß macht `npm test` und damit den CI-Lauf rot, und gemergt wird nur bei grünem Lauf. Der Test prüft:
  - `modules/*` importiert kein anderes Modul.
  - `core/*` importiert nichts aus `modules/`.
  - `lib/*` importiert nichts aus `core/` oder `modules/`.
  - Keine Datei importiert `server.js`.
  - Es gibt keine Zyklen.
  - `fs.writeFileSync` steht nur in `core/store.js`; bis zum eigenen Fehlerbehebungs-PR gilt eine Liste der bekannten Stellen, die nur schrumpfen darf.
  - `axios` steht nur an den vereinbarten Stellen.
- **Syntax:** `npm run check` prüft alle projekteigenen JS-Dateien, nicht nur `server.js`. Die CI nutzt diesen Befehl.
- **Regeln je Modul:** Ein komplexes Modul darf eigene Regeln für KI-Sessions in `modules/<name>/AGENTS.md` haben, dazu eine `CLAUDE.md` mit `@AGENTS.md` wie im Hauptordner. Claude Code liest diese Datei, sobald es dort arbeitet. Dafür gilt:
  - Kandidaten sind Module mit eigenen Stolperfallen, voraussichtlich `uboat` (Spielstand, Last, Autosave), `bdu` (KI, Abklingzeiten, Datenschutz) und `effects` (Warteschlange, Effekt-Modus). Dazu kommt der Kern-Teil `core/eventsub.js` (Wiederverbindung, Entdopplung).
  - Die Datei enthält nur, was nur für dieses Modul gilt: Stolperfallen (aus `BUGS.md` übernommen oder verlinkt), eigene Laufzeitdateien und Grenzen, Verweis auf die Spec. Sie wiederholt nichts aus der zentralen `AGENTS.md`, und bei einem Widerspruch gilt die zentrale.
  - Sie entsteht mit dem Umzug des Moduls, nicht vorher. Die zentrale `AGENTS.md` nennt in „Wo was steht“, dass es solche Dateien gibt.

### 9. Neue Funktionen während des Umbaus
Ergänzt „Während des Umbaus“:
- Sobald der Kern mit 3d steht, dürfen ganz neue Bereiche gleich als neues Modul entstehen.
- Erweiterungen bestehender Bereiche warten weiter auf deren Umzug.
- Eine Zeitbox gibt es nicht.

### Verworfen
- **dependency-cruiser oder madge als Werkzeug** (verworfen ist das Werkzeug, nicht die Prüfung):
  - Beide prüfen nur Importe. `writeFileSync` und `axios` prüfen sie nicht, dafür bräuchte es ohnehin einen eigenen Test.
  - dependency-cruiser bringt eigene Pakete mit, also mehr für `npm audit` (#57).
  - Alle Importe im Projekt sind einfache `require('./…')`, die ein kleiner Test sicher liest.
  - Werden die Regeln deutlich mehr, ist ein Wechsel auf dependency-cruiser leicht, die Regeln bleiben dieselben.
- **Fester Höchstwert für `ctx` (etwa 8):** Er zählt Einzelwerte, nicht die Kopplung.
- **Eigene Datei `docs/EREIGNISSE.md`:** ein weiterer Ort, der veralten kann. Ein Abschnitt in `ARCHITEKTUR.md` genügt.
- **`axios` und `ws` über `ctx`, damit die Tests gültig bleiben:** Unnötig, `Module._load` ersetzt sie für alle Dateien.
- **Atomares Schreiben erst beim Umzug jedes Bereichs:** Ein eigener Fehlerbehebungs-PR für alle Stellen macht den Architekturtest sofort streng.

### Konsequenzen
- **`AGENTS.md`:** Der Absatz „Umgezogene Bereiche“ wird um die Haken, `ctx` und die Ereignisregeln ergänzt, jeweils im PR, der sie einführt (3c, 3d).
- **Prüfpunkte B und C** stehen im Issue der Zwischentests (#104). Die Reihenfolge des Umbaus steht nur hier; `docs/FAHRPLAN.md` ordnet Arbeit über mehrere Repositories und bleibt unverändert.
- **Eigene kleine PRs vor 3d, jederzeit möglich:**
  - Prüfungen (Architekturtest, `check` für alle Dateien)
  - atomares Schreiben aller Laufzeitdateien (15 Stellen, auch die `.txt`-Berichte)
  - Vertragsschnappschuss
  - unbehandelte asynchrone Fehler abfangen und anzeigen (Abschnitt 10)
- **Abschluss:** Vor dem Release 1.3.0 prüft ein unabhängiges Abschlussreview den Umbau nach dem Prüfauftrag des Nutzers.

### 10. Unbehandelte asynchrone Fehler (Nutzer, 27.11.2026: „lieber Stabilität, falls der Zustand klar erkennbar ist und protokolliert wird“)
- **Abfangen statt Beenden:** Ein abgelehntes Promise, das niemand abfängt (`unhandledRejection`), beendet den Server nicht mehr. Heute endet er dann; `AuthServer.cmd` startet ihn nur nach einem Neustart aus der Webkonsole (Code 75) neu, nach einem Absturz nicht. Der Stream liefe also ohne Server weiter.
- **Erkennbar:**
  - Der Fehler kommt mit Meldung und Stack ins Fehlerprotokoll und ins Live-Log.
  - Die Übersicht der Webkonsole zeigt, wie viele solcher Fehler es seit dem Start gab und wann der letzte war (Karte „Server“). Das neue Feld `unhandled_errors` ist rückwärtskompatibel und steht in der Spec der Webkonsole.
  - Präzisiert bei der Umsetzung (`core/guard.js`, 28.11.2026):
    - Statt „die Konsole zeigt dasselbe bei `status`“: Einen Konsolenbefehl `status` gibt es nicht. `/status` bekommt nach ADR 0018 keine neuen Felder.
    - Gleiche Fehler direkt hintereinander erscheinen nur einmal im Log, werden aber alle gezählt. Verglichen wird der Fehlertext ohne Stack, weil derselbe Fehler oft aus verschiedenen Zeilen kommt.
- **Nicht für `uncaughtException`:** Ein synchroner Fehler außerhalb jedes Fängers beendet den Server weiter. Danach ist der Zustand nach der Node.js-Doku nicht mehr verlässlich.
- **Eigener kleiner PR:** Das ist eine Verhaltensänderung, kein Umzug, und hat einen eigenen Test. Der Fänger je Handler in `core/events.js` (Abschnitt 6) bleibt trotzdem: Er nennt das Modul.

## Nachtrag 29.11.2026: Zwischenprüfung nach Schritt 3

**Anlass:** Unabhängige Zwischenprüfung des Stands `b25be85` gegen `5e44516` (vom Nutzer beauftragt, Befunde Z1 bis Z13). Ergebnis: Das Verhalten ist unverändert (Golden Master des Prüfers). Das Hauptziel ist für den Code erreicht: Eine neue Funktion braucht 2 Zeilen in `server.js`. Für die Tests ist es noch nicht erreicht, und das Sicherheitsnetz fängt keine Texte und Zeitkonstanten. Bewertung der Befunde durch Claude, vom Nutzer freigegeben.

**Vom Nutzer entschieden (29.11.2026):**
- **Golden Master:** Ein Golden-Master-Test gegen `5e44516` kommt für die Dauer des Umbaus in die Testreihe. Er prüft Chat-Texte, HTTP-Antworten, Dateiinhalte und Home-Assistant-Payloads. Eine bewusste Änderung braucht einen Eintrag wie im Vertragstest.
- **Schritt 4 erst nach Stream-Prüfpunkt B.** Davor kommen nur Vorbereitungen ohne Umzug von Bereichen (siehe unten).
- **Fehler in Routen eines Moduls:** kurze JSON-Antwort ohne Stack, Logzeile mit Modulname. Eingebaute Routen bleiben vorerst, wie sie sind.
- **Keine Warteschlange** für gleichzeitig eintreffende EventSub-Nachrichten (Z2). Die leicht verschobene Verschränkung (nur Schlüsselreihenfolge, gleiche Werte) ist in ARCHITEKTUR.md festgehalten.
- **Neue Reihenfolge für Schritt 4**, nach gemessener Verflechtung statt Schätzung. Ersetzt die Liste in Abschnitt 1 dieses Nachtrags:
  1. `bdu`
  2. `uboat`
  3. `whitelist`
  4. `privacy`
  5. `kartei`
  6. `predictions`
  7. `effects`
  8. `chat-bridge`
  9. `raid`
  10. `stats`
  11. zuletzt `admin`

  Grund: Die kleinen Bereiche mit eigenem Chat-Befehl kommen zuerst, damit wird `chatCommands` produktiv. `kartei` hängt an `uboat` und `privacy`, gehört also hinter beide. `chat-bridge` kommt erst, wenn die Chat-Befehle der übrigen Bereiche über `chatCommands` laufen.

**Von Claude festgelegt, nicht einzeln zur Wahl gestellt:**
- **Vertragstest bleibt streng:** Während des Umbaus bleibt der Vertragstest streng gegen `5e44516`. Er leitet die erlaubten Abweichungen nicht aus den angemeldeten Modulen ab (zu Z3). Sonst fiele ein Fehler beim Umzug einer Route ins Modul nicht auf. Nach dem Umbau stellt er auf je eine Vergleichsdatei pro Modul um, damit parallele Sessions nicht dieselbe Datei ändern.
- **Ist-Form von `ctx` (zu Z7):** Bis 3d bekommen die Module lose Funktionen, teils als Lambda, weil die Funktion in `server.js` erst später definiert ist. `subgoal` bekommt außerdem `twitch: auth` als ganzes Objekt. Vor dem ersten Modul aus Schritt 4 kommen `effects` (`scheduleEffect`, Modus, Warteschlange) und `stats` (samt `streamSession`) als Dienste in den Kern, und die Lambda-Umwege entfallen.
- **Haken `switchable` und `chatFeatures`** (Absender je Chat-Funktion mit Log-Präfix) kommen mit dem ersten schaltbaren Modul aus Schritt 4, also mit `bdu` (zu Z8). Damit entfallen für umgezogene Module die Einträge in `MODULE_NAMES`, `MODULE_OFF_TEXT`, `CHAT_FEATURES` und `logPrefixes`.

**Vorbereitungen vor Stream-Prüfpunkt B**, je ein kleiner PR:
1. Doku: dieser Nachtrag, Korrekturen in BUGS.md und `core/guard.js` (Z10), Notizen zu Z2 und Z12, die veränderlichen Konstanten in „Besitz des Zustands“
2. Golden-Master-Test (Z1)
3. Härtung des Modul-Hosts, unterteilt in:
   - Nach dem ersten Einhängen ohne Namen ist ein Teil geschlossen; ein späteres `add()` und ein zweiter Aufruf ohne Namen werfen (Z5).
   - Fehler in Konsolenbefehlen und Routen der Module werden mit Modulname abgefangen (Z4).
   - `keepalive-test` zählt die Abos relativ statt fest (Z3).
   - Der Architekturtest verbietet zusätzlich `import(`, `createRequire`, `fetch(` und `http(s).request` (Z6).
   - Ein Test prüft `SERVER_CHAT_COMMANDS` (Z8).
4. Dienste `effects` und `stats` im Kern (Z7)

**Präzisiert bei der Umsetzung von Z7 (29.11.2026), von Claude festgelegt:**
- **Was in den Kern zieht:**
  - `core/effects.js`: Bündeln, Warteschlange, Effekt-Modus, `events.json` und der Versand an Home Assistant.
  - `core/stats.js`: Zähler, Stream-Ablauf samt `stream_stats.json` und Berichte; die reine Logik bleibt in `lib/`.
- **Was bleibt:** Routen, Konsolenbefehle und Teile der Übersicht zu Effekten und Statistik bleiben bis zu ihrem Modul in Schritt 4 in `server.js`. Die Module `effects` und `stats` aus Schritt 4 bekommen damit nur noch diese Bedienteile.
- **Der Kern kennt keine Bereiche:** Welche Effekte still sind (`SILENT_EFFECT_TYPES`) und wie ein Effekt im Log heißt (`describeEffect`), gibt `server.js` dem Effektdienst mit. Beides zieht mit seinem Bereich um.
- **Haken `showsSilentEffects`:** Er bleibt am Modul-Host. Der Effektdienst fragt ihn über `silentVisible` ab.
- **Lambda-Umwege entfallen:** `server.js` erzeugt den Effektdienst nach dem Modul-Host und die EventSub-Verbindung vor den Modulen. Topics bekommt `effects` und `requireAdminWrite` direkt, Sub-Goal `createSubscription` direkt. `twitch` ist nur noch der Twitch-Zugriff statt des ganzen Auth-Dienstes.
- **Begründung mit zwei lesenden Bereichen (Z13):**
  - Effekte lösen Follow, Sub und Gift sowie Intro-Topics aus.
  - Gezählt wird in Chat, Raid, Wette, Abstimmung, Bot-Versand, Log und Effekten.
- **Eine Lambda bleibt:** `isLive` in `core/state.js`, weil der Stand vor der Statistik entsteht. Die Statistik braucht ihrerseits die `!privat`-Liste aus dem Stand.

**Präzisiert bei der Umsetzung der Haken `switchable` und `chatFeatures` (29.11.2026):**
- **Einen PR zu spät:** Die Haken sollten mit `bdu` kommen (#124), kamen aber erst im PR danach, zusammen mit `modules/bdu/AGENTS.md` (Abschnitt 8). Beides hatte Claude beim Umzug von `bdu` übersehen.
- **Reihenfolge (Nutzer, 29.11.2026):** Schalter und Chat-Funktionen der Bereiche in `server.js` stehen fest, bevor die Module angemeldet sind. Damit die Reihenfolge in Konsole, Webkonsole, `modules.json`, `chat_senders.json` und in der Startzeile „Bot-Account: …“ gleich bleibt, nennt `server.js` sie in `MODULE_ORDER` und `CHAT_FEATURE_ORDER`. Namen, Hinweise, Vorgaben und Log-Präfixe kommen aus den Modulen. Verworfen: die neue Reihenfolge hinnehmen (Module hinter den übrigen).
- **Kern:** `state.addModule` und `chat.addFeature` nehmen später angemeldete Einträge auf. Doppelte Schlüssel werfen. Die Dateien liest der Kern weiter nur einmal beim Start.

**Präzisiert beim Umzug von `uboat` (29.11.2026), von Claude festgelegt:**
- **Lebenszyklus `start()`/`stop()` (Abschnitt 7):** Er kommt mit `uboat`, dem ersten Modul mit eigenem Timer (Dateibeobachtung und Abfragetakt des Spielstands).
  - Abweichend von „vor `listen`“ ruft `server.js` `moduleHost.start('uboat')` und `moduleHost.start()` nach der Startanzeige auf, wo bisher `uboatCrew.start()` stand. Sonst rückte die Logzeile „Spielstand … eingelesen“ vor „Server läuft auf …“, und der Vertragstest schlüge an. Das ändert sich, wenn die Startanzeige in den Kern zieht.
  - `moduleHost.stop()` läuft beim Beenden und Neustart aus der Webkonsole. Bisher endete die Dateibeobachtung erst mit dem Prozess.
  - Der Prüftimer der Tokens in `createAuth` folgte als eigener kleiner PR, weil er den Kern betrifft, nicht ein Modul. Er läuft seitdem zwischen `auth.start()` und `auth.stop()`; `server.js` ruft beide an denselben Stellen wie `moduleHost.start()` und `moduleHost.stop()` auf. Vorher begann er schon beim Erzeugen von `createAuth` und lief bis zum Ende des Prozesses. Der erste Prüfzeitpunkt verschiebt sich dadurch nur um die Dauer des Starts.
- **Stream-Kartei als Übergang:** Die Kartei steht noch in `server.js` und braucht Crew und Zuordnung. Bis zu ihrem Modul liest `server.js` sie über Funktionen des UBOAT-Moduls (`crewState`, `crewMap`), und das Modul meldet Änderungen über `ctx.onCrewChanged`. Wie die Kartei als Modul an die Daten kommt (Ereignis oder `ctx.state`), wird mit ihrem Umzug entschieden.
- **Gemeinsame reine Logik:** `pruneOldEntries` und `wasRecentlyTriggered` ziehen nach `lib/recent.js`, weil `server.js` (Effekte) und `uboat` (Abklingzeit) sie nutzen.
- **Routen an der alten Stelle:** `/api/uboat/crew` stand hinter den Topics-Routen. `server.js` hängt deshalb auch Topics mit Namen ein und den Aufruf ohne Namen danach, sonst hätte die Sperre aus Z5 gegriffen.

**Präzisiert beim Umzug von `whitelist` (30.11.2026), von Claude festgelegt:**
- **Shoutouts der Session in `core/state.js`:** Der Merker war in „Besitz des Zustands“ dem Modul `whitelist` zugedacht. Raid-Begrüßung und Whitelist lesen und ändern ihn aber beide (`docs/BUGS.md`, 03.11.2026: zwei Auslöser, ein Merker). Nach Abschnitt 4 gehört er damit in den gemeinsamen Stand. Geleert wird er weiter bei `stream.online`, durch `modules/whitelist` mit der bisherigen Logzeile.
- **`sendShoutout` in `core/chat.js`:** Die zwei nutzenden Bereiche (Z13) sind Raid-Begrüßung und Whitelist. Ein Shoutout ist eine Chat-Aktion von Twitch (`/chat/shoutouts`) und braucht nur, was der Chat-Dienst schon hat.
- **Kein Chat-Befehl, sondern ein Empfänger:** Die Whitelist reagiert auf jede Chat-Nachricht. Sie hört deshalb mit `eventsub.on('channel.chat.message')` zu, nach der Chat-Kette von `server.js`, und nicht über `chatCommands`. In der Kette stand sie zuletzt vor den Chat-Befehlen der Module, die heute keinen Befehl dort haben. An der Reihenfolge der Ausgaben ändert sich nichts.
- **Golden Master nebenbei:** Die Attrappe der Aktivitätsprüfung rechnet mit „Video vor 3 Tagen“. Die Logzeile „zuletzt aktiv am …“ hing deshalb am Tag des Laufs, und der Test schlug ab dem 30.11.2026 auch auf `main` an. Reine Tagesdaten werden beim Vergleich jetzt auf beiden Seiten ersetzt.

**Präzisiert beim Umzug von `privacy` (30.11.2026), von Claude festgelegt:**
- **Ereignis `privacy.changed` statt Rückruf:** Auf das Umschalten reagieren Chat-Brücke und Stream-Kartei, beide später eigene Module. Nach Abschnitt 6 benachrichtigt ein Ereignis beliebig viele Empfänger; ein Rückruf müsste beim Umzug beider Bereiche wieder umgebaut werden. Bis dahin hören sie in `server.js` zu, in der bisherigen Reihenfolge (erst Chat-Brücke, dann Kartei). Das Ereignis kommt nach dem Ändern der Liste und vor dem Speichern, wie die beiden Aufrufe bisher.
- **Liste bleibt im Kern:** Die `!privat`-Liste liegt weiter in `core/state.js`, weil Statistik, UBOAT, Kartei, Chat-Brücke und Widgets sie lesen. Das Modul ändert sie nur über `state.setPrivate` und `savePrivacyOptouts`.
- **`PRIVACY_ANON_NAME`:** Die Statistik braucht den Namen schon beim Start, vor den Modulen. `server.js` übernimmt ihn deshalb aus dem Export des Moduls und gibt ihn `createStatsService` mit; der Kern importiert weiter kein Modul.

**Entschieden beim Umzug von `kartei` (30.11.2026):**
- **Ereignis mit Daten (Nutzer):** Die Kartei bekommt Crew und Zuordnung über das Ereignis `uboat.crew` `{ hasData, crew, map }` und merkt sich den letzten Stand. Das Modul `uboat` sendet es nach jedem eingelesenen Spielstand und jeder geänderten Zuordnung.
  - Verworfen: gemeinsamer Stand in `core/state.js` mit eigenem UBOAT-Platz. Er bildet das heutige Verhalten genau nach, aber für RimWorld (Stufe 2, #98) käme ein zweiter Platz im Kern dazu.
  - Folge: Auch `uboat unmap` stößt jetzt eine Veröffentlichung an. Veröffentlicht wird weiter nur bei geändertem Inhalt und mit 10 min Abstand.
- **Namen der `!privat`-Zuschauer im Kern (von Claude festgelegt):** Der Zwischenspeicher mit Login und Anzeigename stand in der Kartei. `uboat map` braucht ihn ebenfalls, um `!privat`-Zuschauer nicht zu verknüpfen. Er liegt deshalb jetzt in `core/privacy-names.js` (zwei Bereiche, Z13). Gefüllt wird er wie bisher beim Umschalten (`privacy.changed`) und bei jeder Abfrage über Twitch. Die Merkzeit heißt jetzt `PRIVACY_NAMES_CACHE_MS` (`core/config.js`).
- **Reihenfolge bei `privacy.changed`:** wie bisher erst Chat-Brücke, dann Namen merken, dann Anfrage der Kartei. `server.js` meldet das Kartei-Modul dafür nach seinen beiden Empfängern an.
- **Übersicht:** Den Teil `kartei` liefert jetzt das Modul über `overview()`. In `/api/admin/overview` steht er dadurch am Ende; Felder und Werte bleiben gleich.

**Präzisiert beim Umzug von `predictions` (30.11.2026), von Claude festgelegt:**
- **Teil C gehört zu `predictions`:** Wie in „Besitz des Zustands“ vorgesehen, zieht die Abstimmung im Auftrag eines Verbrauchers (`POST /api/twitch/poll/start`) mit Wette und Abstimmung um, weil sie den Stand der Abstimmung braucht. Zustellen kann den Endstand nur die Chat-Brücke. Das Modul meldet ihn deshalb als Ereignis `poll.result`, die Chat-Brücke in `server.js` stellt zu und loggt wie bisher.
- **Ereignis `broadcaster.login`:** Bisher setzte der Rückruf `onBroadcasterLogin` in `server.js` den Merker „Scope fehlt“ direkt zurück. Jetzt sendet er das Ereignis, und das Modul setzt seinen Merker selbst zurück. Andere Bereiche können später ebenso zuhören.
- **Schritte nach dem Welcome einzeln einhängen:** Die Abos für Wette und Abstimmung stehen früh in der Reihenfolge, ihr Ausgangsstand erst nach dem Sub-Goal. `mountEventSub(eventsub, 'welcome', name, steps)` hängt deshalb einzelne Schritte an ihrer Stelle ein. Das ist ein Übergang wie die übrigen Namen und entfällt, wenn alle Abos und Ausgangsstände aus Modulen kommen.
- **Hilfezeilen:** Hilfezeilen werden erst beim Aufruf zugeordnet. Der Aufruf ohne Namen muss deshalb nach allen benannten stehen. `server.js` nennt dafür auch Topics beim Namen und ruft den unbenannten Teil zuletzt auf. Sonst stand `results` doppelt in der Hilfe; der Vertragstest hatte das gefunden.
- **Statistik bleibt:** `recordPollEnd`, `recordPredictionEnd` und `/api/stream/lucky` gehören zur Statistik und ziehen mit `stats` um.

**Präzisiert beim Umzug von `effects` (30.11.2026), von Claude festgelegt:**
- **Neuer Haken `effectTypes`:** `{ '<typ>': { silent, describe(meta, count) } }`. Nach dem Nachtrag zu Z7 ziehen der Text je Effekttyp (`describeEffect`) und die stillen Typen (`SILENT_EFFECT_TYPES`) mit ihren Bereichen um. Zwei Module nutzen den Haken: `effects` (Follow, Sub, Gift) und `topics` (stille Topic-Effekte). Der Effektdienst fragt über `moduleHost.isSilentEffect` und `moduleHost.describeEffect`; unbekannte Typen laufen wie bisher mit den Metadaten als Text. Doppelte Typen lehnt `add()` ab.
- **Was im Modul steht:** Follow-, Sub- und Gift-Effekte samt Abos, Empfängern und Entdoppelung je Nutzer, dazu die Bedienteile `GET /api/homeassistant/events`, `GET /api/effects/mode`, `POST /api/admin/effects/mode` und die Konsole `events`/`effects`.
- **Was in `server.js` bleibt:** die Felder `effect_mode`, `effect_queue_length` und `recent_effects` in Übersicht und `/status` sowie die Startzeile. Sie lesen direkt aus dem Kerndienst. Als Teil `effects` der Übersicht würden sie ihren Ort im Vertrag ändern.
- **Routen der Webkonsole:** `POST /api/admin/effects/mode` stand hinter den Admin-Routen von Topics. `server.js` hängt Topics deshalb mit Namen ein und den Aufruf ohne Namen danach, wie zuvor bei den Widget-Routen.
- **Noch offen aus der Zwischenprüfung:**
  - Z9: `isQuiet` und `pollPaths` zusammenlegen, laut Regel „wenn `effects` umzieht“.
  - Z11: feste Wartezeiten in den Tests beim Umzug des jeweiligen Bereichs ersetzen. Das ist bei keinem der Umzüge seit `bdu` geschehen. Claude hatte die Regel übersehen.
  - Beides kommt als eigener PR, nach Rücksprache mit dem Nutzer.

**Z9 umgesetzt (30.11.2026), von Claude festgelegt:** `isQuiet` und `pollPaths` sind ein Haken `quiet: { paths, prefixes, getOnly, ignoreCase, debug }`.
- Vorgabe: nur GET, sichtbar mit `http debug on`, wie bisher `pollPaths`.
- Mit `debug()` gilt der eigene Testmodus des Moduls (Intro-Topics, wie bisher `isQuiet`).
- Die alten Haken lehnt `add()` mit klarer Meldung ab.
- Die eigenen Regeln von `server.js` (Webkonsole, `HTTP_QUIET_WIDGET_PATHS`) bleiben in `isQuietRequest`, bis ihre Bereiche umziehen.

**Z11 nachgeholt, Teil 1 (30.11.2026):** In den eigenen Tests der umgezogenen Bereiche warten die Tests jetzt auf das erwartete Ergebnis statt fester Pausen: `k9-test`, `bdu-test`, `kartei-test`, `uboat-test`, `topics-test`, `modul-test`, rund 40 Stellen.
- **Was bleibt:**
  - die Warteschleifen selbst
  - die kurze Pause nach dem Ende des Verbindungsaufbaus (Muster `welcome()` in `admin-test`, AGENTS.md)
  - feste Pausen, die prüfen, dass etwas *nicht* geschieht. Auf Abwesenheit lässt sich nicht warten. Diese Stellen sind im Test kommentiert.
- **Teil 2 (30.11.2026), von Claude festgelegt:**
  - **Szenarien in `admin-test`:** `privat`, `subgoal`, `wette`, `abstimmung`, `abstimmung-start`, `http-log` und `ergebnis` warten auf das Ergebnis. `chat-bruecke` ist schon mit dem Umzug der Chat-Brücke umgestellt.
  - **Weitere Tests:** `shoutout-test` und `aktiv-test` (Whitelist) ebenso.
  - **Neuer Helfer `deliver()`:** Er stellt eine EventSub-Nachricht zu und wartet, bis alle Empfänger durch sind. Der Empfänger in `core/eventsub.js` gibt dafür ein Promise zurück. Was ein Empfänger nur anstößt, etwa einen Chat-Versand im Hintergrund oder einen Timer, erfasst `deliver()` nicht; darauf wartet `waitFor`.
  - **Prüfungen auf Abwesenheit:** Ein Whitelist-Shoutout kommt erst 2 s nach seiner Logzeile. Die Prüfungen „kein zweiter Shoutout“ lesen deshalb zusätzlich diese Zeile. Eine absichtlich kaputte Kopie des Servers (Raid merkt den Shoutout nicht) fällt weiter durch.
  - **Bleiben fest:** echte Fristen (Abklingzeit von `!privat` 10 s, Abstand zwischen Abstimmungen 5 s) und Pausen, die prüfen, dass nichts geschieht. Diese Stellen sind kommentiert.
  - **Noch mit festen Pausen:** die Szenarien der Bereiche, die noch nicht umgezogen sind: `live-log`, `statistik`, `zuschauer`, `glueckspilz`, `server-beenden`, `server-neustart`, `unbehandelt`, `ohne-tokens`. Sie folgen mit ihrem Umzug (`stats`, `admin`), nach der Regel Z11.

**Präzisiert beim Umzug von `chat-bridge` (30.11.2026), von Claude festgelegt:**
- **Was im Modul steht:** Teil A (Ereignisstrom, Senden), Teil B (aktive Chatter, Kategorie), die Zustellung aus Teil C und Teil D (Raid), dazu die Chat-Funktionen `rimworld` und `coinflip` (`chatFeatures`).
- **EventSub-Empfänger statt Aufrufen in der Kette:** Weiterleitung und aktive Chatter standen am Anfang des Chat-Empfängers von `server.js`, die Raid-Meldung im Raid-Empfänger. Das Modul hat dafür eigene Empfänger für `channel.chat.message` und `channel.raid`. `server.js` hängt sie vor seinen eigenen ein, die Reihenfolge der Logzeilen bleibt. Vorher lief die Raid-Meldung nach `stats.count('raids')`; der Zähler schreibt nichts ins Log. Ein Fehler in der Chat-Brücke hält die Chat-Befehle jetzt nicht mehr auf.
- **Abo `channel.raid`:** Es bleibt bei der Raid-Begrüßung. Die Chat-Brücke hört nur zu.
- **Reihenfolge bei `privacy.changed`:** `server.js` meldet das Modul an der Stelle des bisherigen Empfängers an, also vor `core/privacy-names.js` und `kartei`.
- **Was in `server.js` bleibt:** `chat_bridge` in der Übersicht über `clientList()`. Als Teil `chat-bridge` der Übersicht würde das Feld seinen Ort im Vertrag ändern. `isCountedChatter` und `STATS_EXCLUDED_CHATTERS` bleiben bei der Statistik; das Modul bekommt beide über `ctx`.
- **Z11:** Das Szenario `chat-bruecke` in `admin-test` wartet auf Ergebnisse statt fester Pausen.

**Übernommen als Regel oder später:** Jede neue Aufnahme in den Kern wird im PR mit zwei lesenden Bereichen begründet (Z13). Feste Wartezeiten in Tests werden beim Umzug des jeweiligen Bereichs ersetzt (Z11). `isQuiet` und `pollPaths` werden zusammengelegt, wenn `effects` umzieht (Z9).

**Präzisiert beim Umzug von `raid` (30.11.2026), von Claude festgelegt:**
- **Was im Modul steht:** Warteschlange und Begrüßung eingehender Raids, Shoutout nach dem Raid, Raid-Statistik (`raids.json`), `!raidstats`, das Abo `channel.raid` für eingehende Raids und die Chat-Funktionen `raid` und `raidstats`.
- **Ausgehende Raids bleiben bei der Statistik:** Das zweite Abo (`from_broadcaster_user_id`) und das Ende der Stream-Erfassung gehören zu `stats`. Der bisherige gemeinsame Empfänger ist deshalb geteilt: erst der Empfänger der Statistik in `server.js` (nur ausgehend), dann der des Moduls (nur eingehend). Den Zähler `raids` erhöht das Modul über `ctx.stats` vor dem Einreihen, wie bisher.
- **`!raidstats` prüft selbst:** Der Befehl nutzt nicht `modOnly` und `cooldownMs` des Modul-Hosts, weil deren Logzeilen anders lauten. Er prüft Mod-Status, Abklingzeit und „die ganze Nachricht ist `!raidstats`“ selbst, mit den bisherigen Zeilen. `server.js` hängt ihn an der bisherigen Stelle am Anfang der Chat-Kette ein. Neu: Wie alle Modulbefehle wird er aus einem fremden Kanal im geteilten Chat ignoriert.
- **`SERVER_CHAT_COMMANDS` bleibt als leere Liste:** Der Modul-Host und die Chat-Brücke lesen sie weiter. Der Architekturtest akzeptiert eine leere Liste (T16); die Erkennung selbst prüft T15.
- **Was in `server.js` bleibt:** `raid_queue_length` in `/status` über `queueLength()`, bis `/status` mit `admin` umzieht.
- **Z11:** `jahr-test` wartet auf Ergebnisse. `shoutout-test` und `aktiv-test` sind schon mit Z11 Teil 2 umgestellt.

**Präzisiert beim Umzug von `stats` (03.12.2026), von Claude festgelegt:**
- **Was im Modul steht:** die Bedienteile der Statistik. Das sind Zuschauerzahl samt Abfragetakt (`start()`/`stop()`), Glückspilz, Statistik und Berichte der Webkonsole, „Stream abschließen“ sowie die Abos und Empfänger, die die Erfassung steuern (ausgehender Raid, `stream.online`/`.offline`, Ende von Abstimmung und Wette, Shoutouts, Chatnachrichten). Zähler, Stream-Ablauf und Berichte bleiben im Kerndienst `core/stats.js` (Z7).
- **`stream.online` gehört zur Statistik:** Der Empfänger beginnt die Erfassung, stößt die erste Zuschauerabfrage an und sendet `stream.new`. Das Abo zieht mit. Whitelist, BdU und Sub-Goal hören weiter mit eigenen Empfängern danach zu.
- **Empfänger je Ereignistyp einhängen:** Die Empfänger der Statistik stehen zwischen denen anderer Bereiche. Ausgehender Raid und Chat-Zählung kommen vor Raid-Begrüßung und Chat-Befehlen, das Ende von Abstimmung und Wette nach `predictions`. `mountEventSub(eventsub, 'handlers', name, typen)` hängt deshalb einzelne Typen an ihrer Stelle ein, wie die Schritte nach dem Welcome. Das ist ein Übergang wie die übrigen Namen (Test M28).
- **Regel „zählt als Chatter“ in `lib/stats.js`:** `isCountedChatter(evt, excludedLogins)` nutzen die Statistik und die aktiven Chatter der Chat-Brücke. Die Liste `STATS_EXCLUDED_CHATTERS` steht deshalb in `core/config.js`.
- **Was in `server.js` bleibt:**
  - Feld `stream` der Übersicht über `overviewStream()`
  - die stille Abfrage der Webkonsole in `isQuietRequest` (liest `ADMIN_STATS_PATH`/`ADMIN_REPORTS_PATH` aus dem Modul)
  - die Kategorie der Stream-Session und der Abschluss beim Beenden über den Kerndienst
  - Das zieht mit `admin` um.
- **`HTTP_QUIET_WIDGET_PATHS` entfällt:** Die beiden letzten Leseendpunkte (`/api/twitch/stream`, `/api/stream/lucky`) meldet das Modul über `quiet` an.
- **Z11:** Die Szenarien `statistik`, `zuschauer` und `glueckspilz` in `admin-test` warten auf Ergebnisse. Neu ist `settle()` für Zustellungen, die ein Szenario nicht einzeln abwartet. Auf die gebündelten Effekte wartet der Test über den Zähler statt 3,5 s fest.

**Präzisiert beim Umzug von `admin` (04.12.2026), von Claude festgelegt:**
- **Admin-Schutz im Kern:** `requireAdminApi`, `requireAdminWrite` und der Schutz der Seite liegen in `core/http.js`. Hinge der Schutz am Modul `admin`, stünden die Admin-Endpunkte der übrigen Module ohne dieses Modul offen.
- **Neue Haken `statusFields` und `overviewFields`:** Sie ersetzen die Übergangslösungen, über die `server.js` Felder für `/status` und Übersicht aus sieben Modulen las. Die Felder bleiben an ihrer Stelle im Vertrag, also direkt in der Antwort statt unter dem Namen des Moduls.
- **Fehler bleiben beim Modul:** Wirft `overview`, `overviewFields` oder `statusFields`, fehlt nur der Teil dieses Moduls. Die Webkonsole fragt alle paar Sekunden ab, deshalb erscheint derselbe Fehler nur einmal im Log.
- **Routen in Teilen:** `routes.admin` darf eine Liste sein, `mountRoutes(app, phase, name, teile)` hängt einzelne Teile an ihrer alten Stelle ein. Das ist ein Übergang wie die übrigen Namen.
- **Was in `server.js` bleibt:**
  - Verdrahtung von Kern und Modulen, Start
  - die Konsolenbefehle `help`, `http` und `bot`; sie kommen mit `core/console.js`
  - Twitch-Kategorie und das Chat-Abo
  - `/api/deck` und die Startanzeige
- **Z11 abgeschlossen:** Auch die Szenarien der Webkonsole warten auf Ergebnisse. Fest sind nur noch echte Fristen und Prüfungen, dass etwas nicht oder genau einmal geschieht.

**`core/console.js` umgesetzt (04.12.2026), von Claude festgelegt:** Dort stehen das Verteilen der Eingaben, die Hilfe und die Kernbefehle `help`, `http` und `bot`.
- **Sperrliste:** `CORE_COMMANDS` geht an den Modul-Host. Passt sie nicht zu den Befehlen, startet der Server nicht. Das ersetzt den bisherigen Abgleich im Architekturtest (R10).
- **Fehler:** Ein Fehler in einem Kernbefehl steht im Log und beendet den Server nicht (Test M31).

**Release 1.3.0 (Nutzer, 04.12.2026):** Statt eines weiteren Teststreams genügt ein Offline-Test, weil seit dem letzten Stream wenig hinzugekommen ist.

**Nacharbeit nach der Nachprüfung (Nutzer, 08.12.2026, Issue #157):** Die Vergleichstests messen seit 09.12.2026 gegen den Stand nach Release 1.3.0 und den Funktionen danach statt gegen `5e44516`. Gewollte Änderungen nehmen die Vergleichsdatei neu auf, statt `ERLAUBT` wachsen zu lassen. Die Reihenfolge von Routen, Hilfe und Abos zählt nicht mehr; das ist die Voraussetzung, um das benannte Einhängen abzubauen (Schritt 1b). Von Claude festgelegt.

**Benanntes Einhängen abgebaut (Issue #157, Schritt 1b), von Claude festgelegt:** Routen, Abos, Empfänger, Hilfe und `start()` hängt der Modul-Host in der Reihenfolge der `add()`-Aufrufe ein; `server.js` nennt keine Modulnamen mehr. Geprüft wurde, ob Empfänger derselben Twitch-Nachricht voneinander abhängen: nein. Die Chat-Befehle laufen nach allen Empfängern der Module. Über Nachrichten hinweg gilt die Reihenfolge des Eintreffens (Befund B1).

**Basis- und Zusatzmodule (Nutzer, 09.12.2026, Issue #157, Schritt 1d):**
- **Basismodule** sind immer geladen und nicht abschaltbar: Chat-Brücke (`chat-bridge`), Name und Version der Verbraucher (`clients`), Webkonsole (`admin`). Die Chat-Brücke ist der Weg zum Chat für Programme außerhalb des Servers und wird damit für viele Verbraucher wichtig. Sie bleibt trotzdem ein Modul und zieht nicht in den Kern: Die Module im Server bekommen den Chat direkt vom Kern und hängen nicht von ihr ab.
- **Zusatzmodule** lassen sich weglassen oder abschalten. Das Ziel „Module weglassbar“ (Z13) gilt für sie.
- Von Claude festgelegt: Die Rolle steht im Modul (`role`, Vorgabe `zusatz`), der Modul-Host lehnt ein abschaltbares Basismodul ab. Module, die bei allen Anfragen mithören, nutzen den Haken `middleware`; der Host hängt ihn vor allen Widget-Routen ein. Damit zählt die Reihenfolge der Anmeldung nirgends mehr. Eine Rolle „früh“ oder „spät“ für die Reihenfolge gibt es bewusst nicht, weil kein Modul vom anderen abhängt.

**Vergleichsdatei je Modul (Issue #157, Schritt 1c), von Claude festgelegt:** Was ein Modul anmeldet, steht in `modules/<name>/vertrag.json` und wird ohne Server geprüft. Die zentralen Vergleichstests prüfen nur Kern und `server.js`; der Golden Master meldet weiter jede fehlende oder geänderte Zeile und jeden geänderten Wert, nimmt aber neue Zeilen, Abos und Felder hin, die ein Modul angemeldet hat. Damit ist Ziel Z2 für Testdateien erreicht: Die Probe mit einem neuen Modul änderte nur dessen Ordner und die Anmeldung in `server.js`.

**Z3 neu gefasst (Nutzer, 10.12.2026, Issue #157, Schritt 3):** Das Ziel aus Abschnitt 1 bleibt: `server.js` setzt nur zusammen. Statt „unter 200 Zeilen“ gelten drei prüfbare Regeln:
1. **Keine eigene Logik:** `server.js` deklariert keine Funktionen und hängt keine eigenen Routen oder Ereignisempfänger ein. Pfeilfunktionen sind nur erlaubt, um Dienste miteinander zu verbinden, etwa `isLive: () => stats.session.snapshot().status === 'live'`. Der Rückruf von `listen` gehört zum Start.
2. **Kein Aufruf einzelner Module:** Die Rückgabe von `moduleHost.add(…)` wird nicht aufbewahrt. Was ein Modul beim Start, in einer Logzeile oder in der Übersicht beitragen will, meldet es über einen Haken an.
3. **Ein neues Modul** braucht in `server.js` nur seine `require`-Zeile und seinen Anmeldeblock `moduleHost.add(create…Module({ … }))`.

Die Zeilenzahl wird weiter gemessen, aber nur zur Information. Nach Schritt 3 werden es voraussichtlich 400 bis 450 Zeilen sein: Aufbau des Kerns und Anmeldung der Module, jedes mit seinem eigenen `ctx`.
- **Grund:** Die Messung vom 10.12.2026 (612 Zeilen) zeigt, was nach Schritt 3 bleibt: Aufbau des Kerns (rund 135 Zeilen) und Anmeldung der Module (rund 170 Zeilen). Ein Modul bekommt in `ctx` nur, was es braucht (AGENTS.md), und das kostet Zeilen. Unter 200 käme man nur, wenn diese Verdrahtung in weitere Dateien wandert. Unabhängiger würden die Module dadurch nicht.
- **Verworfen:** unter 200 Zeilen durch `core/kern.js` (Aufbau des Kerns) und `modules/index.js` (Liste der Module). Das verschiebt die Verdrahtung nur, und man muss an einer Stelle mehr suchen.
- **Schwelle für mehr Module (Nutzer, 10.12.2026):** Mit jedem Modul wächst die Anmeldung um rund 12 Zeilen. Übersteigt sie 300 Zeilen, fragt Claude den Nutzer, ob Module ab dann ihre Dienste selbst nennen (etwa `needs: ['state', 'sendChat']`) und sich selbst anmelden. Dann bräuchte ein neues Modul keine Zeile mehr in `server.js`. Zur Erinnerung schlägt der Architekturtest ab dieser Schwelle mit dem Hinweis an, den Nutzer zu fragen. Das gilt auch, wenn vorher das Fernziel P3 (Module installieren) ansteht.
- **Prüfung:** Der Architekturtest prüft die drei Regeln, sobald Schritt 3 umgesetzt ist. Vorher schlüge er an: Kategorie, Chat-Abo, `/api/deck`, Hilfsfunktionen und Startanzeige stehen noch in `server.js`, und `server.js` ruft die Module UBOAT und Kartei direkt auf.
- **Umgesetzt mit Schritt 3 (Issue #157):**
  - Kategorie und Chat-Abo in `core/channel.js` mit Haken `categoryNote` (#169)
  - `/api/deck` als Modul `modules/deck/` (#171)
  - Startanzeige in `core/start.js` mit Haken `startLines`; dazu ziehen Host-Adressen, `SERVER_SUPERVISED` und `ADMIN_JSON_LIMIT` nach `core/config.js`, der Empfänger der `!privat`-Namen kommt als `listenTo` nach `core/privacy-names.js`, und die Altlast-Kommentare fallen weg
  - Der Architekturtest prüft Regel 1 und 2 (R13) sowie die Schwelle (R14, mit Hinweis auf #170). Regel 3 ist erfüllt, weil `server.js` keine Logik mehr enthält; ein eigener Test dafür fehlt.
  - `server.js` hat danach 458 Zeilen, davon 164 für die Anmeldung der Module.

**Lebenszyklus nachgezogen (Issue #157, Schritt 4, Ziel Z14), von Claude festgelegt:**
- **Ereignisströme:** Die Lebenszeichen der Ereignisströme von Intro-Topics, BdU-Chat, Chat-Brücke und Live-Log laufen jetzt als ein Takt je Modul zwischen `start()` und `stop()` (`lib/sse.js`). Bisher lief ein Takt je Verbindung ab dem Verbinden. `stop()` beendet die offenen Verbindungen; der BdU-Chat verwirft dazu offene Anfragen samt ihrer Fristen.
- **Statistik-Takt:** `core/stats.js` hat `start()`/`stop()` wie Uhr und Prüftimer der Tokens. `core/start.js` startet ihn, das Beenden stoppt ihn. Vorher lief er ab dem Erzeugen und war mit `unref()` vom Prozessende abgekoppelt; das `unref()` entfällt, damit ein vergessenes `stop()` auffällt.
- **Test aus Abschnitt 7 (vorgezogen):** `test/lebenszyklus-test.js` startet die Module mit Ereignisströmen und den Statistik-Dienst mit offenen Verbindungen in einem eigenen Prozess. Nach `stop()` muss dieser von selbst enden. Ein Test über alle Module folgt weiter mit dem An- und Abschalten zur Laufzeit (P3).
- **Korrektur (#175):** Das serverseitige Beenden der Verbindungen ließ den Neustart aus der Webkonsole abstürzen („write after end“, `docs/BUGS.md`, 10.12.2026). Geschrieben wird seitdem nur noch über `writeSse` auf offene Verbindungen.
- **Nicht umgestellt:** kurze Fristen, die ein Ereignis auslöst und die von selbst enden: Bündeln der Effekte, Warteschlange der Raids, verzögerte Shoutouts und das Ausblenden der Intro-Topics. Ebenfalls nicht umgestellt sind Keepalive und Wiederverbindung von EventSub; sie gehören zur Verbindung selbst.

**Nachmessung (11.12.2026, `docs/archiv/nachmessung-adr-0027.md`):** Nach #157 sind 13 von 16 Zielen erfüllt und 3 teilweise (Z2, Z6, Z8); keines ist mehr nicht erfüllt (07.12.: 9 / 3 / 4). Neu erfüllt: Z3, Z7 (55,5 %), Z13 (12 von 12 Zusatzmodulen weglassbar), Z14. Offen für Z2 und Z8: Vergleichstest und Golden Master nehmen Schalter, Chat-Funktionen, `/status`-Felder, Startzeilen und Kategorie-Hinweise neuer Module noch nicht hin (Abschnitt 3 und 5 dort).

**Befund der Nachmessung umgesetzt (11.12.2026):** Vertragstest und Golden Master nehmen Modul-Schalter, Chat-Funktionen, `/status`-Felder, Startzeilen und angehängte Kategorie-Hinweise hin, die ein Modul in `vertrag.json` anmeldet (`contractAdditions` in `test/modul-vertrag.js`). Die Probe mit einem Wegwerf-Modul mit allen Haken änderte danach nur Modulordner, Modultest und die Anmeldung in `server.js`. Damit ist Z2 erfüllt; Z8 ist auf die Anmeldung beschränkt, die Regel 3 von Z3 vorsieht.
