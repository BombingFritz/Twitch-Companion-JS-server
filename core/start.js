// Kern: Start des Servers (ADR 0027, Issue #157 Schritt 3, Ziel Z3). Stand bis hier in server.js: Lauschen auf 127.0.0.1 und ::1,
// Abbruch bei belegtem Port, Startanzeige, Start der Dienste und Module, EventSub-Verbindung, Hilfe der Konsole.
// Was die Module zur Startanzeige beitragen, melden sie über den Haken startLines (core/modules.js).
// Texte und Reihenfolge der Ausgaben wie bisher (Vertragstest, Golden Master).
'use strict';

const RULE = '═════════════════════════════════════════════';

// ctx: app (Express), http (Node-Modul http, nur für den zweiten Zugang), port, host, hostV6 (core/config.js),
//      adminPagePath (modules/admin), effects (core/effects.js: mode), access (core/http.js: corsAllowAll, allowedOrigins),
//      tokenOutputEnabled() (core/auth.js), haConfigured, loadBotConfig, botFeatureLabels (core/chat.js), startLines() (Beiträge der Module),
//      loadTokens, services: [Dienste mit start(), der Reihe nach], connect() (EventSub), printHelp() (core/console.js)
function createStart(ctx) {
  const port = parseInt(ctx.port);

  // Zweiter Zugang über den IPv6-Loopback. Fehlt IPv6 oder ist ::1 belegt, läuft der Server über 127.0.0.1 weiter.
  function listenOnIpv6Loopback() {
    const v6 = ctx.http.createServer(ctx.app);
    v6.on('error', err => console.warn(`[Start] Kein Zugang über ${ctx.hostV6} (${err.code || err.message}); der Server ist über ${ctx.host} erreichbar.`));
    v6.listen(port, ctx.hostV6);
  }

  // Beitrag eines Moduls: Text für console.log oder { level: 'warn', text } für console.warn
  function printLine(line) {
    if (line && typeof line === 'object') console[line.level === 'warn' ? 'warn' : 'log'](line.text);
    else console.log(line);
  }

  function printBanner() {
    console.log('');
    console.log(RULE);
    console.log('Twitch Companion JS server');
    console.log(RULE);
    console.log(`Server läuft auf: http://localhost:${port} (nur auf diesem PC erreichbar)`);
    console.log(`Prozess-ID: ${process.pid} (zum Beenden: taskkill /PID ${process.pid} /F)`);
    console.log(`Login: http://localhost:${port}/login`);
    console.log(`Status: http://localhost:${port}/status`);
    console.log(`Webkonsole: http://localhost:${port}${ctx.adminPagePath}`);
    console.log(RULE);
    console.log(`Effekt-Modus beim Start: ${ctx.effects.mode().toUpperCase()}`);
    console.log(`Erlaubte Widget-Herkünfte: ${ctx.access.corsAllowAll ? '* (ALLE – Notschalter aktiv, unsicher!)' : [...ctx.access.allowedOrigins].join(', ')}`);
    // Nur wenn an (ADR 0029); aus ist die Vorgabe und braucht keine Zeile
    if (ctx.tokenOutputEnabled()) console.warn('Token-Ausgabe an Widgets: AN – Notschalter aktiv, unsicher! (ausschalten: Webkonsole, Einstellungen)');
    console.log(`Home-Assistant-Webhook: ${ctx.haConfigured ? 'eingetragen' : 'NICHT eingetragen – Effekte werden nur lokal geloggt (HA_WEBHOOK_URL in .env)'}`);
    const bot = ctx.loadBotConfig();
    console.log(`Bot-Account: ${bot ? `${bot.bot_name || bot.bot_login} (${ctx.botFeatureLabels()})` : `nicht eingerichtet – http://localhost:${port}/login-bot (vorher /mod DerBdu im Chat)`}`);
    ctx.startLines().forEach(printLine);
    console.log(RULE);
  }

  function printLoginAndConnect() {
    const tokens = ctx.loadTokens();
    if (tokens) {
      const expiresAt = tokens.expires_at || (tokens.obtained_at + tokens.expires_in * 1000);
      const remainingMinutes = Math.floor((expiresAt - Date.now()) / 1000 / 60);
      console.log(`Authentifiziert als: ${tokens.broadcaster_name || 'unbekannt'}`);
      console.log(remainingMinutes > 0
        ? `Token gültig für: ${remainingMinutes} Minuten`
        : 'Token abgelaufen – wird beim ersten Zugriff automatisch erneuert');
      console.log('Auto-Refresh: Aktiviert');
      ctx.connect();
    } else {
      console.log('Noch nicht authentifiziert!');
      console.log(` Öffne: http://localhost:${port}/login`);
    }
  }

  return {
    // Express 5 ruft den Rückruf auch bei einem Startfehler auf (z. B. Port belegt), dann mit `err`.
    // Ohne diese Prüfung liefe ein zweiter Server ohne HTTP-Teil, aber mit eigener EventSub-Verbindung
    // (doppelte Chat-Ausgaben, Widgets verbunden mit dem anderen Server).
    listen() {
      ctx.app.listen(port, ctx.host, err => {
        if (err) {
          if (err.code === 'EADDRINUSE') {
            console.error(`FEHLER: Port ${port} ist bereits belegt. Läuft der Server schon in einem anderen Fenster? Dieser Start wird abgebrochen, damit nicht zwei Server parallel laufen.`);
          } else {
            console.error(`FEHLER: Server konnte nicht starten: ${err.message}`);
          }
          process.exit(1);
          return;
        }
        listenOnIpv6Loopback();
        printBanner();
        // Nach der Startanzeige, damit z. B. „Spielstand … eingelesen“ nicht vor „Server läuft auf …“ steht (ADR 0027)
        for (const service of ctx.services) service.start();
        printLoginAndConnect();
        console.log(RULE);
        ctx.printHelp();
      });
    },
  };
}

module.exports = { createStart };
