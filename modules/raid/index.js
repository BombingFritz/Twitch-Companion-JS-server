// Modul Raid: Begrüßung eingehender Raids mit Shoutout, Raid-Statistik (raids.json, ADR 0012) und !raidstats.
// Umgezogen nach ADR 0027, Schritt 4. Ausgehende Raids und der Zähler „raids“ gehören zur Statistik (server.js, core/stats.js).
'use strict';
const fs = require('fs');

const RAID_FILE = './raids.json';
const RAIDSTATS_COMMAND = '!raidstats';
const RAIDSTATS_COOLDOWN_MS = 30 * 1000;
const RAID_GREETING_MIN_GAP_MS = 90 * 1000;
const RAID_SHOUTOUT_MIN_VIEWERS = 3;              // Shoutout nach einem Raid erst ab so vielen Zuschauern; später in den Einstellungen (OFFEN.md, Abschnitt 4)
const RAID_SHOUTOUT_DELAY_MS = 2000;              // Abstand zwischen Begrüßung und Shoutout
const RAID_YEARLY_FROM_YEAR = 2027;               // Raid-Statistik ab diesem Jahr je Kalenderjahr statt je Quartal (ADR 0012)

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ── Textbausteine für die Raid-Begrüßung (je 3 Zufallsvarianten) ──

function buildBaseMessage(fromName, viewers) {
  const bigAddon = viewers > 50 ? pick([
    ` Ach du lieber Himmel! - gleich so viele nette Leute!`,
    ` Oh wow, was für eine Menge!`,
    ` Das ist ja eine ganze Völkerwanderung!`
  ]) : '';

  const variants = [
    `Willkommen, ${viewers} Raider von @${fromName}!${bigAddon}`,
    `Ein herzliches Hallo an die ${viewers} Raider von @${fromName}!${bigAddon}`,
    `@${fromName} bringt ${viewers} Leute mit${bigAddon} — willkommen euch allen!`
  ];
  return pick(variants);
}

// game = null: Spiel unbekannt. Die Varianten brauchen dann unterschiedliche Fälle
// („es gab ein unbekanntes Spiel“, „lief ein unbekanntes Spiel“, „mit einem unbekannten Spiel“).
function buildGameMessage(game, durationStr) {
  const gameNomAkk = game || 'ein unbekanntes Spiel';
  const gameDativ = game || 'einem unbekannten Spiel';
  const variants = [
    `Dort gab es zuletzt ${gameNomAkk}${durationStr}.`,
    `Zuletzt lief bei ihnen ${gameNomAkk}${durationStr}.`,
    `Gerade kommt ihr von einer Session mit ${gameDativ}${durationStr}.`
  ];
  return pick(variants);
}

function buildRankRepeatMessage(countRank, fromName, count, periodWord) {
  const variants = [
    `Platz ${countRank} der treuesten Raider geht an @${fromName}, der schon zum ${count}. Mal raidet.`,
    `@${fromName} sichert sich Platz ${countRank} der häufigsten Raider – bereits der ${count}. Raid in diesem ${periodWord}!`,
    `Rang ${countRank} bei den treuesten Raidern: @${fromName}, mittlerweile zum ${count}. Mal hier!`
  ];
  return pick(variants);
}

function buildRepeatOnlyMessage(fromName, count, periodWord) {
  const variants = [
    `@${fromName} raidet schon zum ${count}. Mal in diesem ${periodWord}!`,
    `Schon der ${count}. Raid von @${fromName} in diesem ${periodWord}!`,
    `@${fromName} ist zum ${count}. Mal dabei – danke für die Treue!`
  ];
  return pick(variants);
}

function buildViewerRankMessage(viewerRank, fromName) {
  const variants = [
    `Außerdem Platz ${viewerRank} bei den insgesamt mitgebrachten Zuschauern!`,
    `Und auch Platz ${viewerRank} bei den meisten mitgebrachten Zuschauern insgesamt!`,
    `Zusätzlich Rang ${viewerRank} in der Gesamt-Zuschauer-Wertung!`
  ];
  return pick(variants);
}

function buildClosingMessage() {
  const variants = [
    `Vielen lieben Dank und hoffentlich mögt ihr Spargel!`,
    `Danke euch – und Spargel steht bei uns immer auf der Karte!`,
    `Fühlt euch willkommen, es gibt hier auch Spargel für alle!`
  ];
  return pick(variants);
}

// Zeitraum-Schlüssel der Raid-Statistik (ADR 0012):
// bis 2026 je Quartal (z. B. "2026-Q4"), ab RAID_YEARLY_FROM_YEAR je Kalenderjahr (z. B. "2027").
// Bestehende Quartalsdaten bleiben unter ihrem Schlüssel in raids.json erhalten.
function getPeriodKey(date) {
  const year = date.getFullYear();
  if (year >= RAID_YEARLY_FROM_YEAR) return `${year}`;
  const q = Math.floor(date.getMonth() / 3) + 1;
  return `${year}-Q${q}`;
}

// Wort für die Chat-Texte: "Quartal" oder "Jahr"
function getPeriodWord(pKey) {
  return pKey.includes('-Q') ? 'Quartal' : 'Jahr';
}

// ctx: state (core/state.js: Shoutouts der Session, gemeinsam mit modules/whitelist), stats (core/stats.js: Zähler „raids“),
//      twitch (twitchApi, getValidAccessToken, loadTokens), createSubscription (core/eventsub.js),
//      sendChat, sendShoutout (core/chat.js), writeJson (writeJsonAtomic), isMod(evt) (Mod oder Broadcaster)
function createRaidModule(ctx) {
  let lastRaidstatsCommandAt = 0;
  let lastRaidGreetingSentAt = 0;
  const raidQueue = [];
  let isProcessingQueue = false;

  // ── Raid-Statistik (raids.json) ──

  function loadRaidLog() {
    if (!fs.existsSync(RAID_FILE)) return {};
    try { return JSON.parse(fs.readFileSync(RAID_FILE, 'utf8')); } catch { return {}; }
  }

  function saveRaidLog(log) {
    ctx.writeJson(RAID_FILE, log);
  }

  function trackRaid(fromId, fromName, viewers) {
    const log = loadRaidLog();
    const pKey = getPeriodKey(new Date());
    if (!log[pKey]) log[pKey] = {};
    if (!log[pKey][fromId]) log[pKey][fromId] = { name: fromName, count: 0, totalViewers: 0 };

    log[pKey][fromId].count += 1;
    log[pKey][fromId].totalViewers += viewers;
    log[pKey][fromId].name = fromName;
    saveRaidLog(log);

    return { pKey, data: log[pKey][fromId] };
  }

  function getRanks(pKey, fromId) {
    const log = loadRaidLog();
    const entries = Object.entries(log[pKey] || {});

    const byCount = [...entries].sort((a, b) => b[1].count - a[1].count);
    const byViewers = [...entries].sort((a, b) => b[1].totalViewers - a[1].totalViewers);

    const countRank = byCount.findIndex(([id]) => id === fromId) + 1;
    const viewerRank = byViewers.findIndex(([id]) => id === fromId) + 1;

    return {
      countRank: countRank >= 1 && countRank <= 5 ? countRank : null,
      viewerRank: viewerRank >= 1 && viewerRank <= 3 ? viewerRank : null
    };
  }

  function getLeaderboardText() {
    const pKey = getPeriodKey(new Date());
    const log = loadRaidLog();
    const entries = Object.entries(log[pKey] || {});
    if (entries.length === 0) return `Noch keine Raids in ${pKey} erfasst.`;

    const byCount = [...entries].sort((a, b) => b[1].count - a[1].count).slice(0, 3);
    const byViewers = [...entries].sort((a, b) => b[1].totalViewers - a[1].totalViewers).slice(0, 3);

    const countList = byCount.map((e, i) => `${i + 1}. ${e[1].name} (${e[1].count}x)`).join(', ');
    const viewerList = byViewers.map((e, i) => `${i + 1}. ${e[1].name} (${e[1].totalViewers} Zuschauer)`).join(', ');

    return `Top Raider ${pKey} — Häufigkeit: ${countList} | Zuschauer: ${viewerList}`;
  }

  // ── !raidstats: Mods und Broadcaster, Abklingzeit für alle zusammen. Wie bisher prüft das Modul selbst (eigene Logzeilen);
  //    der Modul-Host erkennt den Befehl am ersten Wort, hier gilt zusätzlich die alte Regel (die ganze Nachricht ist "!raidstats").
  async function handleRaidstats(evt) {
    const text = (evt.message?.text || '').trim().toLowerCase();
    if (text !== RAIDSTATS_COMMAND) return;

    console.log(`!raidstats-Befehl erkannt von: ${evt.chatter_user_login} (Mod/Broadcaster: ${ctx.isMod(evt)})`);

    if (!ctx.isMod(evt)) {
      console.log('!raidstats ignoriert – Nutzer ist kein Mod/Broadcaster');
      return;
    }

    const now = Date.now();
    const sinceLast = now - lastRaidstatsCommandAt;
    if (sinceLast < RAIDSTATS_COOLDOWN_MS) {
      const remaining = Math.ceil((RAIDSTATS_COOLDOWN_MS - sinceLast) / 1000);
      console.log(`!raidstats im Cooldown – noch ${remaining}s zu warten, Befehl ignoriert`);
      return;
    }

    lastRaidstatsCommandAt = now;

    // Absender nach „Chat-Absender“ für raidstats (Vorgabe Broadcaster); Fehler meldet sendChat selbst
    if (await ctx.sendChat(getLeaderboardText(), null, 'raidstats')) console.log('Leaderboard auf !raidstats-Befehl gesendet');
  }

  // ── Warteschlange: Begrüßungen mit Mindestabstand ──

  function enqueueRaidEvent(evt) {
    console.log(`Raid-Event von @${evt.from_broadcaster_user_login} in Warteschlange eingereiht (Queue-Länge jetzt: ${raidQueue.length + 1})`);
    raidQueue.push(evt);
    processRaidQueue();
  }

  async function processRaidQueue() {
    if (isProcessingQueue) return;
    isProcessingQueue = true;

    while (raidQueue.length > 0) {
      const now = Date.now();
      const sinceLast = now - lastRaidGreetingSentAt;

      if (sinceLast < RAID_GREETING_MIN_GAP_MS) {
        const waitMs = RAID_GREETING_MIN_GAP_MS - sinceLast;
        console.log(`Warte ${Math.ceil(waitMs / 1000)}s vor nächster Raid-Begrüßung (Mindestabstand ${RAID_GREETING_MIN_GAP_MS / 1000}s)...`);
        await new Promise(r => setTimeout(r, waitMs));
      }

      const evt = raidQueue.shift();
      lastRaidGreetingSentAt = Date.now();

      try {
        await handleRaidEvent(evt);
      } catch (err) {
        console.error('Unerwarteter Fehler bei Raid-Verarbeitung aus der Queue:', err.message);
      }
    }

    isProcessingQueue = false;
  }

  async function handleRaidEvent(evt) {
    const fromId = evt.from_broadcaster_user_id;
    const fromName = evt.from_broadcaster_user_login;
    const viewers = evt.viewers;

    console.log('');
    console.log('=== RAID-EVENT WIRD VERARBEITET ===');
    console.log(' Von:', fromName, `(ID: ${fromId})`);
    console.log(' Mitgebrachte Viewer:', viewers);
    console.log(' Ziel-Broadcaster-ID:', evt.to_broadcaster_user_id);
    console.log(' Whitelist-ID zum Kopieren:', fromId);
    console.log(' Whitelist-Konsolenbefehl:', `whitelist add ${fromId} ${fromName}`);
    console.log(' Rohes Event-Objekt:', JSON.stringify(evt, null, 2));

    try {
      await ctx.twitch.getValidAccessToken();
    } catch (err) {
      console.error('Konnte Access-Token für Raid-Verarbeitung nicht laden:', err.message);
      return;
    }

    let game = null;   // null = unbekannt, Text dafür in buildGameMessage
    let durationStr = '';
    let startedAt = null;

    try {
      const [chanRes, streamRes] = await Promise.all([
        ctx.twitch.twitchApi.get(`/channels?broadcaster_id=${fromId}`),
        ctx.twitch.twitchApi.get(`/streams?user_id=${fromId}`)
      ]);

      game = chanRes.data.data[0]?.game_name || null;
      startedAt = streamRes.data.data[0]?.started_at || null;

      if (startedAt) {
        const ms = Date.now() - new Date(startedAt).getTime();
        const h = Math.floor(ms / 3600000);
        const m = Math.floor((ms % 3600000) / 60000);
        durationStr = h > 0 ? ` (${h}h ${m}min)` : ` (${m} Minuten)`;
      } else {
        console.warn(`Kein aktiver Stream-Datensatz für ${fromName} gefunden (evtl. bereits offline) – Streamdauer nicht verfügbar`);
      }

      console.log(' Ermitteltes Spiel:', game || 'unbekannt');
      console.log(' Stream gestartet um:', startedAt || 'unbekannt');
      console.log(' Berechnete Dauer:', durationStr || 'n/a');
    } catch (e) {
      console.error('Fehler beim Abrufen von Kanal-/Stream-Infos für Raid:', e.response?.data || e.message);
    }

    let pKey, data, countRank, viewerRank;
    try {
      const tracked = trackRaid(fromId, fromName, viewers);
      pKey = tracked.pKey;
      data = tracked.data;

      const ranks = getRanks(pKey, fromId);
      countRank = ranks.countRank;
      viewerRank = ranks.viewerRank;

      console.log(' Zeitraum-Key:', pKey);
      console.log(' Bisherige Raid-Anzahl in diesem Zeitraum:', data.count);
      console.log(' Bisherige Gesamt-Zuschauer in diesem Zeitraum:', data.totalViewers);
      console.log(' Rang nach Häufigkeit:', countRank ?? 'außerhalb Top 5');
      console.log(' Rang nach Zuschauern:', viewerRank ?? 'außerhalb Top 3');
    } catch (err) {
      console.error('Fehler beim Tracken/Rangberechnen des Raids:', err.message);
      data = { count: 1, totalViewers: viewers };
      countRank = null;
      viewerRank = null;
    }

    const msgParts = [
      buildBaseMessage(fromName, viewers),
      buildGameMessage(game, durationStr)
    ];

    const periodWord = getPeriodWord(pKey || getPeriodKey(new Date()));
    if (countRank && data.count >= 2) {
      msgParts.push(buildRankRepeatMessage(countRank, fromName, data.count, periodWord));
    } else if (data.count >= 2) {
      msgParts.push(buildRepeatOnlyMessage(fromName, data.count, periodWord));
    }

    if (viewerRank) {
      msgParts.push(buildViewerRankMessage(viewerRank, fromName));
    }

    msgParts.push(buildClosingMessage());

    const message = msgParts.join(' ');
    console.log(' Finale Chat-Nachricht:', message);

    // Absender nach „Chat-Absender“ für raid (core/chat.js, Vorgabe Broadcaster). Shoutout nur, wenn Twitch die Begrüßung angenommen hat.
    if (!(await ctx.sendChat(message, null, 'raid'))) {
      console.error(`Raid-Begrüßung für @${fromName} nicht gesendet – kein Shoutout`);
    } else {
      console.log(`Raid-Begrüßung erfolgreich gesendet für @${fromName}`);

      if (viewers >= RAID_SHOUTOUT_MIN_VIEWERS) {
        // Sofort als geshoutet merken, damit die erste Chat-Nachricht des Raiders (Whitelist)
        // keinen zweiten Shoutout versucht, den Twitch mit 429 ablehnt. Scheitert der
        // Raid-Shoutout, wird der Eintrag wieder entfernt.
        const alreadyMarked = ctx.state.wasShoutedOut(fromId);
        ctx.state.markShoutedOut(fromId);
        setTimeout(async () => {
          const ok = await ctx.sendShoutout(fromId, fromName);
          if (!ok && !alreadyMarked) ctx.state.unmarkShoutedOut(fromId);
        }, RAID_SHOUTOUT_DELAY_MS);
      } else {
        console.log(`Kein Shoutout – nur ${viewers} Viewer (Schwelle: ${RAID_SHOUTOUT_MIN_VIEWERS})`);
      }
    }

    console.log('=== RAID-EVENT VERARBEITUNG ABGESCHLOSSEN ===');
    console.log('');
  }

  // ── EventSub: Abo für eingehende Raids; ausgehende meldet die Statistik selbst an (server.js) ──

  async function subscribeToRaid(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'channel.raid', '1', { to_broadcaster_user_id: tokens.broadcaster_id });
      console.log('Raid-Subscription aktiv');
    } catch (err) {
      console.error('Fehler beim Abonnieren von channel.raid:', err.response?.data || err.message);
    }
  }

  // Eingehender Raid: zählen und in die Warteschlange; ausgehende Raids behandelt die Statistik (server.js)
  function onRaid(evt) {
    if (evt.from_broadcaster_user_id === ctx.twitch.loadTokens()?.broadcaster_id) return;
    ctx.stats.count('raids');
    enqueueRaidEvent(evt);
  }

  return {
    name: 'raid',
    // Absender je Funktion: beide Vorgabe Broadcaster
    chatFeatures: { raid: { name: 'Raid-Begrüßung' }, raidstats: { name: RAIDSTATS_COMMAND } },
    chatCommands: [{ name: RAIDSTATS_COMMAND, handle: evt => handleRaidstats(evt) }],
    eventsub: {
      afterWelcome: [subscribeToRaid],
      on: { 'channel.raid': onRaid },
    },
    // Übergang, solange /status in server.js steht: Länge der Warteschlange (raid_queue_length)
    queueLength: () => raidQueue.length,
  };
}

module.exports = { createRaidModule };
