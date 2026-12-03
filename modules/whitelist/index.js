// Modul Whitelist (ADR 0015): Shoutout für gelistete Streamer bei ihrer ersten Chat-Nachricht je Stream, mit Aktivitätsprüfung
// und Prüfprotokoll; Pflege über Konsole und Webkonsole. Umgezogen nach ADR 0027, Schritt 4.
'use strict';
const fs = require('fs');
const express = require('express');

const WHITELIST_FILE = './whitelist.json';
const WHITELIST_CHECKS_FILE = './whitelist_checks.json';   // Auffälligkeiten der Aktivitätsprüfung (ADR 0015), Quelle für den Stream-Bericht
const SHOUTOUT_ACTIVITY_WINDOW_DAYS = 40;         // Whitelist-Shoutout nur, wenn der Kanal in diesem Zeitraum aktiv war (ADR 0015)
const SHOUTOUT_ACTIVITY_STRICT = false;           // Testphase: Aktivität unklar (API-Fehler, kein Video) -> trotzdem Shoutout; später true
const WHITELIST_SHOUTOUT_DELAY_MS = 2000;         // Abstand zwischen Chat-Hinweis und Whitelist-Shoutout (wie beim Raid)
const WHITELIST_CHECKS_MAX = 500;                 // so viele Einträge behält whitelist_checks.json
const ADMIN_WHITELIST_PATH = '/api/admin/whitelist';
const TWITCH_LOGIN_PATTERN = /^[a-z0-9_]{1,25}$/;
const TWITCH_ID_PATTERN = /^\d{1,20}$/;

const WHITELIST_CHECK_LABELS = {
  live: 'war selbst live und hat hier gechattet – kein Shoutout',
  inaktiv: `in den letzten ${SHOUTOUT_ACTIVITY_WINDOW_DAYS} Tagen nicht aktiv – kein Shoutout`,
  unklar: 'Aktivität nicht feststellbar'
};

// Chat-Hinweis vor dem Whitelist-Shoutout (ADR 0015). Text vom Nutzer vorgegeben (05.11.2026);
// nennt nur das Spiel, kein Datum. Ohne bekanntes Spiel entfällt der mittlere Satz.
function buildShoutoutMessage(name, activity) {
  const gameSentence = activity.game ? ` Dort gab es zuletzt ${activity.game}.` : '';
  return `Welch netter Besuch! Wir begrüßen @${name}!${gameSentence} Lasst gern mal nen Follow da!`;
}

// Wie an der Konsole: "@name" ist immer ein Name, reine Ziffern ohne @ sind eine ID.
function parseInput(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  const login = text.startsWith('@') ? text.slice(1) : text;
  if (text === login && TWITCH_ID_PATTERN.test(text)) return { id: text };
  return TWITCH_LOGIN_PATTERN.test(login) ? { login } : null;
}

// ctx: state (core/state.js: Shoutouts der Session, gemeinsam mit der Raid-Begrüßung), sendChat (core/chat.js: sendChatMessage),
//      sendShoutout (core/chat.js), twitch (twitchApi, getValidAccessToken), writeJson (writeJsonAtomic),
//      formatDate (Datum deutsch, aus server.js), requireAdminWrite, adminJsonLimit
function createWhitelistModule(ctx) {
  const KEY = 'whitelist';   // Chat-Funktion für den Absender

  function load() {
    if (!fs.existsSync(WHITELIST_FILE)) return {};
    try { return JSON.parse(fs.readFileSync(WHITELIST_FILE, 'utf8')); } catch { return {}; }
  }

  function save(list) {
    ctx.writeJson(WHITELIST_FILE, list);
  }

  function add(userId, userName) {
    const list = load();
    list[userId] = userName;
    save(list);
    console.log(`@${userName} (ID: ${userId}) zur Whitelist hinzugefügt`);
  }

  function remove(userId) {
    const list = load();
    const name = list[userId];
    if (!list[userId]) {
      console.log(`ID ${userId} war nicht in der Whitelist`);
      return;
    }
    delete list[userId];
    save(list);
    console.log(`@${name} (ID: ${userId}) aus der Whitelist entfernt`);
  }

  function printList() {
    const entries = Object.entries(load());
    if (entries.length === 0) {
      console.log('Whitelist ist aktuell leer.');
      return;
    }
    console.log('Aktuelle Whitelist:');
    entries.forEach(([id, name]) => console.log(` - @${name} (ID: ${id})`));
  }

  // Prüfprotokoll der Whitelist-Shoutouts (ADR 0015): nur Auffälligkeiten (live beim Chatten,
  // nicht aktiv, nicht feststellbar). Grundlage, um die Whitelist zu überarbeiten, später Teil des Stream-Berichts.
  function loadChecks() {
    if (!fs.existsSync(WHITELIST_CHECKS_FILE)) return [];
    try { return JSON.parse(fs.readFileSync(WHITELIST_CHECKS_FILE, 'utf8')); } catch { return []; }
  }

  function saveChecks(list) {
    ctx.writeJson(WHITELIST_CHECKS_FILE, list);
  }

  function recordCheck(entry) {
    const list = loadChecks();
    list.push({ timestamp: new Date().toISOString(), ...entry });
    saveChecks(list.slice(-WHITELIST_CHECKS_MAX));
  }

  function printChecks(limit = 20) {
    const list = loadChecks().slice(-limit);
    if (list.length === 0) {
      console.log('Keine Auffälligkeiten bei Whitelist-Shoutouts erfasst.');
      return;
    }
    console.log(`Letzte ${list.length} Auffälligkeiten bei Whitelist-Shoutouts:`);
    list.forEach(e => {
      const details = [
        e.game ? `Spiel: ${e.game}` : null,
        e.lastActiveAt ? `zuletzt aktiv: ${ctx.formatDate(e.lastActiveAt)}` : null,
        e.result === 'unklar' ? (e.shoutout ? 'Shoutout trotzdem (Testphase)' : 'kein Shoutout') : null,
        e.error ? `Fehler: ${e.error}` : null
      ].filter(Boolean).join(', ');
      console.log(` - [${new Date(e.timestamp).toLocaleString('de-DE')}] @${e.userName} (ID: ${e.userId}): ${WHITELIST_CHECK_LABELS[e.result] || e.result}${details ? ' (' + details + ')' : ''}`);
    });
  }

  async function resolveUserByLogin(login) {
    const res = await ctx.twitch.twitchApi.get(`/users?login=${encodeURIComponent(login)}`);
    return res.data.data[0] || null;
  }

  async function resolveUserById(id) {
    const res = await ctx.twitch.twitchApi.get(`/users?id=${encodeURIComponent(id)}`);
    return res.data.data[0] || null;
  }

  // Prüft, ob ein Kanal in den letzten SHOUTOUT_ACTIVITY_WINDOW_DAYS Tagen aktiv war (ADR 0015).
  // Aktiv heißt: gerade live (/helix/streams) oder das neueste Video jeder Art (/helix/videos,
  // type=all: vergangene Übertragung, Highlight, Upload) ist jünger als das Zeitfenster.
  // Liefert { active: true | false | null (unklar, kein Video), lastActiveAt, lastLiveAt, source, game }.
  // lastLiveAt: Beginn der letzten gespeicherten Übertragung (nur aus type=archive, für den Chat-Text).
  // game: aktuelle Kategorie des Kanals (/helix/channels), bei Offline-Kanälen meist das zuletzt gestreamte Spiel.
  // Wirft bei einem API-Fehler.
  async function getChannelActivity(userId) {
    await ctx.twitch.getValidAccessToken();
    const id = encodeURIComponent(userId);
    const [streamRes, videoRes, channelRes] = await Promise.all([
      ctx.twitch.twitchApi.get(`/streams?user_id=${id}`),
      ctx.twitch.twitchApi.get(`/videos?user_id=${id}&type=all&sort=time&first=20`),
      ctx.twitch.twitchApi.get(`/channels?broadcaster_id=${id}`)
    ]);

    const channelGame = channelRes.data.data?.[0]?.game_name || null;
    const stream = streamRes.data.data?.[0];
    if (stream) {
      return { active: true, lastActiveAt: stream.started_at, lastLiveAt: stream.started_at, source: 'live', game: stream.game_name || channelGame };
    }

    const videos = videoRes.data.data || [];
    const newest = videos[0];
    const lastArchive = videos.find(v => v.type === 'archive');
    const lastLiveAt = lastArchive ? lastArchive.created_at : null;
    if (!newest) return { active: null, lastActiveAt: null, lastLiveAt: null, source: null, game: channelGame };

    const ageDays = (Date.now() - new Date(newest.created_at).getTime()) / (24 * 60 * 60 * 1000);
    return { active: ageDays <= SHOUTOUT_ACTIVITY_WINDOW_DAYS, lastActiveAt: newest.created_at, lastLiveAt, source: newest.type, game: channelGame };
  }

  // Erste Chat-Nachricht eines gelisteten Streamers je Stream-Session: prüfen, Hinweis im Chat, Shoutout
  async function handleChatMessage(evt) {
    const chatterId = evt.chatter_user_id;
    const chatterName = evt.chatter_user_login;

    const whitelist = load();
    if (!whitelist[chatterId]) return;
    if (ctx.state.wasShoutedOut(chatterId)) return;

    // Je Session nur einmal prüfen bzw. shouten, auch wenn die Prüfung negativ ausfällt
    ctx.state.markShoutedOut(chatterId);

    let activity;
    let checkError = null;
    try {
      activity = await getChannelActivity(chatterId);
    } catch (err) {
      checkError = err.response?.data?.message || err.message;
      console.error(`Aktivitätsprüfung für @${chatterName} fehlgeschlagen:`, err.response?.data || err.message);
      activity = { active: null, lastActiveAt: null, lastLiveAt: null, source: null, game: null };
    }
    const record = (result, shoutout) => recordCheck({
      userId: chatterId, userName: chatterName, result, shoutout,
      lastActiveAt: activity.lastActiveAt, lastLiveAt: activity.lastLiveAt, game: activity.game,
      ...(checkError ? { error: checkError } : {})
    });

    // Selbst live und gleichzeitig hier im Chat: kein Hinweis, kein Shoutout, aber festhalten (Nutzer, 05.11.2026)
    if (activity.source === 'live') {
      console.log(`Kein Shoutout für gelisteten Streamer @${chatterName} – ist gerade selbst live${activity.game ? ` (${activity.game})` : ''} und chattet hier; im Prüfprotokoll vermerkt`);
      record('live', false);
      return;
    }
    if (activity.active === false) {
      console.log(`Kein Shoutout für gelisteten Streamer @${chatterName} – in den letzten ${SHOUTOUT_ACTIVITY_WINDOW_DAYS} Tagen nicht aktiv (zuletzt aktiv am ${ctx.formatDate(activity.lastActiveAt)}); im Prüfprotokoll vermerkt`);
      record('inaktiv', false);
      return;
    }
    if (activity.active === null) {
      // Unklar: API-Fehler oder kein Video gefunden (VODs deaktiviert/abgelaufen, keine Highlights)
      if (SHOUTOUT_ACTIVITY_STRICT) {
        console.log(`Kein Shoutout für gelisteten Streamer @${chatterName} – Aktivität nicht feststellbar; im Prüfprotokoll vermerkt`);
        record('unklar', false);
        return;
      }
      console.log(`Aktivität von @${chatterName} nicht feststellbar – Shoutout trotzdem (Testphase, SHOUTOUT_ACTIVITY_STRICT = false); im Prüfprotokoll vermerkt`);
      record('unklar', true);
    } else {
      console.log(`Erstnachricht von gelistetem Streamer @${chatterName} (ID: ${chatterId}) erkannt (zuletzt aktiv am ${ctx.formatDate(activity.lastActiveAt)}) – sende Hinweis und Shoutout`);
    }

    // Wie beim Raid: erst die Chat-Nachricht (mit Spiel, soweit bekannt), dann der Shoutout
    await ctx.sendChat(buildShoutoutMessage(chatterName, activity), null, KEY);
    setTimeout(() => ctx.sendShoutout(chatterId, chatterName), WHITELIST_SHOUTOUT_DELAY_MS);
  }

  async function handleConsole(parts) {
    const sub = parts[1] ? parts[1].toLowerCase() : '';

    if (sub === 'list') {
      printList();
      return;
    }

    if (sub === 'checks') {
      printChecks();
      return;
    }

    if (sub === 'add') {
      const arg1 = parts[2];
      const arg2 = parts[3];

      if (!arg1) {
        console.log('Nutzung: whitelist add <id> <name> ODER whitelist add @<name>');
        return;
      }

      if (arg1.startsWith('@')) {
        const login = arg1.slice(1);
        console.log(`Löse Nutzername @${login} zu ID auf...`);
        try {
          const user = await resolveUserByLogin(login);
          if (!user) {
            console.log(`Kein Twitch-Nutzer mit dem Namen @${login} gefunden`);
            return;
          }
          add(user.id, user.login);
        } catch (err) {
          console.error('Fehler beim Auflösen des Nutzernamens:', err.response?.data || err.message);
        }
        return;
      }

      if (arg1 && arg2) {
        add(arg1, arg2);
        return;
      }

      if (arg1 && !arg2) {
        console.log(`Löse ID ${arg1} zu Nutzername auf...`);
        try {
          const user = await resolveUserById(arg1);
          if (!user) {
            console.log(`Kein Twitch-Nutzer mit der ID ${arg1} gefunden`);
            return;
          }
          add(user.id, user.login);
        } catch (err) {
          console.error('Fehler beim Auflösen der ID:', err.response?.data || err.message);
        }
        return;
      }

      return;
    }

    if (sub === 'remove') {
      const arg1 = parts[2];
      if (!arg1) {
        console.log('Nutzung: whitelist remove <id>');
        return;
      }
      remove(arg1);
      return;
    }

    console.log('Unbekannter Whitelist-Befehl. Tippe "help" für eine Übersicht.');
  }

  // Webkonsole, Reiter „Whitelist“; der Schutz app.use('/api/admin', …) liegt davor
  function adminRoutes(app) {
    app.get(ADMIN_WHITELIST_PATH, (req, res) => {
      const entries = Object.entries(load())
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }));
      res.json({ entries, count: entries.length });
    });

    app.post(`${ADMIN_WHITELIST_PATH}/add`, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), async (req, res) => {
      const target = parseInput(req.body && req.body.user);
      if (!target) return res.status(400).json({ error: 'Bitte einen Twitch-Namen oder eine ID eingeben' });
      let user;
      try {
        user = target.login ? await resolveUserByLogin(target.login) : await resolveUserById(target.id);
      } catch (err) {
        console.error('[Webkonsole] Whitelist: Twitch-Abfrage fehlgeschlagen:', err.response?.data || err.message);
        return res.status(502).json({ error: 'Twitch konnte nicht gefragt werden' });
      }
      if (!user) return res.status(404).json({ error: `Kein Twitch-Konto „${target.login || target.id}“ gefunden` });
      if (Object.hasOwn(load(), user.id)) return res.status(409).json({ error: `@${user.login} steht schon auf der Whitelist` });
      add(user.id, user.login);
      res.json({ ok: true, entry: { id: user.id, name: user.login } });
    });

    app.post(`${ADMIN_WHITELIST_PATH}/remove`, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const id = req.body && req.body.id;
      if (typeof id !== 'string' || !TWITCH_ID_PATTERN.test(id)) return res.status(400).json({ error: 'Ungültige ID' });
      if (!Object.hasOwn(load(), id)) return res.status(404).json({ error: 'Dieser Eintrag steht nicht auf der Whitelist' });
      remove(id);
      res.json({ ok: true, id });
    });
  }

  return {
    name: KEY,
    chatFeatures: { [KEY]: { name: 'Whitelist-Begrüßung' } },   // Vorgabe Broadcaster
    routes: { admin: adminRoutes },
    consoleCommands: [{
      name: 'whitelist',
      help: [
        ' whitelist add <id> <name>  - Nutzer per ID zur Whitelist hinzufügen',
        ' whitelist add <id>         - Nutzer per ID zur Whitelist hinzufügen (löst Namen automatisch auf)',
        ' whitelist add @<name>      - Nutzer per Namen zur Whitelist hinzufügen (löst ID automatisch auf)',
        ' whitelist remove <id>      - Nutzer per ID aus der Whitelist entfernen',
        ' whitelist list             - Aktuelle Whitelist anzeigen',
        ' whitelist checks           - Auffälligkeiten der Aktivitätsprüfung anzeigen (live beim Chatten, inaktiv, unklar)',
      ],
      handle: handleConsole,
    }],
    eventsub: {
      on: {
        'channel.chat.message': evt => handleChatMessage(evt),
        // Neue Session: gelistete Streamer bekommen wieder einen Shoutout (gilt auch für den Merker der Raid-Begrüßung)
        'stream.online': () => {
          ctx.state.clearShoutouts();
          console.log('Stream gestartet – Whitelist-Shoutout-Tracking für diese Session zurückgesetzt');
        },
      },
    },
    // Für /status und die Webkonsole (Feld whitelist_count)
    statusFields: () => ({ whitelist_count: Object.keys(load()).length }),
  };
}

module.exports = { createWhitelistModule, ADMIN_WHITELIST_PATH };
