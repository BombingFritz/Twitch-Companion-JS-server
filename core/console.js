// Kern: Konsole des Servers (ADR 0027): nimmt Eingaben an, zeigt die Hilfe und verteilt die Befehle. Die meisten Befehle melden die
// Module an (Haken consoleCommands, core/modules.js); hier stehen nur die des Kerns: help, http (Testmodus des HTTP-Protokolls)
// und bot (Bot-Account und Absender je Chat-Funktion, Spec bot-account.md) sowie clock (Zeitversatz zu Twitch, Issue #77).
'use strict';
const readline = require('readline');
const { describe } = require('./clock');

// Befehle des Kerns; Module dürfen sie nicht noch einmal anmelden (createModuleHost, builtInCommands)
const CORE_COMMANDS = Object.freeze(['bot', 'clock', 'help', 'http']);

// ctx: moduleHost (handleConsole, helpLines), helpBefore und helpAfter (Module, deren Hilfezeilen vor bzw. nach denen des Kerns
//      stehen; die übrigen folgen danach), chat (core/chat.js), chatSenderValues, auth (loadBotConfig, removeBotConfig)
function createConsole(ctx) {
  const { moduleHost, chat, auth } = ctx;
  let httpDebug = false;   // "http debug on": auch erfolgreiche Abrufe der Widget-Leseendpunkte protokollieren (bis Neustart)

  function printHelp() {
    console.log('');
    console.log('Verfügbare Konsolenbefehle:');
    for (const name of ctx.helpBefore || []) moduleHost.helpLines(name).forEach(line => console.log(line));
    console.log(' http debug on|off          - Testmodus: auch erfolgreiche Widget-Abrufe im HTTP-Protokoll zeigen (bis Neustart)');
    console.log(' bot show                   - Bot-Account DerBdu: eingerichtet?, was er sendet, letzter Fehler');
    console.log(' bot remove                 - Bot-Account vergessen (danach sendet wieder der Broadcaster)');
    console.log(' bot sender [<f> bot|broadcaster] - Absender je Chat-Funktion zeigen bzw. umstellen');
    console.log(' clock show|sync            - Zeitversatz der PC-Uhr zu Twitch zeigen bzw. sofort neu messen');
    for (const name of ctx.helpAfter || []) moduleHost.helpLines(name).forEach(line => console.log(line));
    moduleHost.helpLines().forEach(line => console.log(line));   // übrige Module; mit Namen aufgerufene fehlen hier
    console.log(' help                      - Diese Hilfe anzeigen');
    console.log('');
  }

  function handleHttp(parts) {
    const sub = (parts[1] || '').toLowerCase();
    const value = (parts[2] || '').toLowerCase();
    if (sub === 'debug' && (value === 'on' || value === 'off')) {
      httpDebug = value === 'on';
      console.log(`[HTTP] Testmodus ${httpDebug ? 'an – auch erfolgreiche Widget-Abrufe erscheinen im Protokoll (bis "http debug off" oder Neustart)' : 'aus – erfolgreiche Widget-Abrufe erscheinen nicht im Protokoll, Fehler weiterhin'}`);
      return;
    }
    console.log('Nutzung: http debug on|off');
  }

  function handleBot(parts) {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'show') {
      chat.printBotStatus();
      return;
    }
    if (sub === 'remove') {
      if (!auth.loadBotConfig()) { console.log('[Bot] Es ist kein Bot-Account eingerichtet'); return; }
      auth.removeBotConfig();
      console.log('[Bot] Bot-Account vergessen – alle Nachrichten kommen wieder vom Broadcaster. Die Freigabe bei Twitch entziehst du als DerBdu unter twitch.tv → Einstellungen → Verbindungen.');
      return;
    }
    if (sub === 'sender') {
      const feature = (parts[2] || '').toLowerCase();
      const sender = (parts[3] || '').toLowerCase();
      if (!feature) {
        console.log('[Bot] Absender je Chat-Funktion:');
        chat.printChatSenders();
        return;
      }
      if (!chat.hasFeature(feature) || !ctx.chatSenderValues.includes(sender)) {
        console.log(`Nutzung: bot sender <funktion> bot|broadcaster – Funktionen: ${chat.featureKeys().join(', ')}`);
        return;
      }
      if (!chat.setChatSender(feature, sender, 'Konsole')) console.log(`[Bot] ${chat.featureName(feature)} sendet schon ${sender === 'bot' ? 'der Bot' : 'der Broadcaster'}`);
      return;
    }
    console.log('Nutzung: bot show | bot remove | bot sender [<funktion> bot|broadcaster]');
  }

  // Zeitversatz (core/clock.js): sync misst aus den nächsten Nachrichten von Twitch neu, z. B. nach dem Stellen der Windows-Uhr
  function handleClock(parts) {
    const sub = (parts[1] || '').toLowerCase();
    const clock = ctx.clock;
    const show = v => (v ? `${describe(v.offsetMs)} (${v.offsetMs} ms, gemessen ${new Date(v.measuredAt).toLocaleTimeString('de-DE')})` : 'noch nicht gemessen (keine Nachricht von Twitch)');
    if (sub === 'show') { console.log(`[Uhr] Versatz zu Twitch: ${show(clock.current())}`); return; }
    if (sub === 'sync') {
      console.log('[Uhr] Messe neu aus den nächsten Nachrichten von Twitch (bis zu 30 s) …');
      clock.measure().then(v => console.log(v ? `[Uhr] Neu gemessen: ${show(v)}` : '[Uhr] Keine Nachricht von Twitch – nicht gemessen, der bisherige Wert bleibt'));
      return;
    }
    console.log('Nutzung: clock show | clock sync');
  }

  const commands = new Map([['bot', handleBot], ['clock', handleClock], ['help', printHelp], ['http', handleHttp]]);
  // Die Sperrliste für Module und die Befehle hier dürfen nicht auseinanderlaufen, sonst wäre ein Befehl still tot
  if ([...commands.keys()].join() !== CORE_COMMANDS.join()) throw new Error('core/console.js: CORE_COMMANDS passt nicht zu den Befehlen');

  function handleLine(input) {
    const trimmed = input.trim();
    if (!trimmed) return;
    const parts = trimmed.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const own = commands.get(cmd);
    if (own) {
      // Ein Fehler hier (z. B. Datei gerade gesperrt) darf den Server nicht beenden; Befehle der Module fängt der Modul-Host ab
      try { own(parts); } catch (err) { console.error(`[Konsole] Fehler bei "${cmd}": ${err.message}`); }
      return;
    }
    if (moduleHost.handleConsole(cmd, parts)) return;   // Befehle der Module, z. B. "topics …"
    console.log(`Unbekannter Befehl "${trimmed}". Tippe "help" für eine Übersicht.`);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on('line', handleLine);

  return { printHelp, httpDebug: () => httpDebug };
}

module.exports = { createConsole, CORE_COMMANDS };
