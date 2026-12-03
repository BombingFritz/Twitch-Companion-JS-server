// Modul Statistik (ADR 0019, ADR 0023): Bedienteile der Stream-Statistik. Der Dienst selbst (Zähler, Stream-Ablauf samt
// stream_stats.json, Berichte) ist core/stats.js; hier stehen Zuschauerzahl, Glückspilz, Endpunkte der Webkonsole und die
// EventSub-Abos und -Empfänger, die die Erfassung steuern. Umgezogen nach ADR 0027, Schritt 4.
'use strict';
const express = require('express');
const { reportWarnings, isReportId } = require('../../lib/stream-reports');
const { isCountedChatter } = require('../../lib/stats');

const STREAM_VIEWERS_POLL_MS = 30 * 1000;         // Zuschauerzahl so oft bei Twitch abfragen, nur während der Stream läuft (ADR 0023)
const STREAM_VIEWERS_PATH = '/api/twitch/stream'; // letzter bekannter Stand für Widgets, ohne eigene Twitch-Abfrage (ADR 0023)
const STREAM_LUCKY_PATH = '/api/stream/lucky';    // Glückspilz des Abends aus der Stream-Statistik (Spec wetten-abstimmungen.md, Schritt 4)
const ADMIN_STATS_PATH = '/api/admin/stats';
const ADMIN_REPORTS_PATH = '/api/admin/reports';
const ADMIN_STREAM_CLOSE_PATH = '/api/admin/stream/close';

// ctx: stats (core/stats.js: count, snapshot, enabled, session, reports), events (core/events.js: 'stream.new'),
//      twitch (twitchApi, getValidAccessToken, loadTokens), createSubscription (core/eventsub.js), logIfChanged,
//      excludedChatters (Logins, die nicht als Chatter zählen), reportShortSeconds (Hinweis „kurzer Stream“ im Bericht),
//      requireAdminWrite, adminJsonLimit
function createStatsModule(ctx) {
  const { session, reports } = ctx.stats;
  const streamViewers = { live: false, viewers: null, updatedAt: null };
  let viewersTimer = null;

  // ── Zuschauerzahl (ADR 0023): Der Server fragt Twitch im festen Takt, Widgets bekommen nur den letzten Stand ──
  async function pollStreamViewers() {
    // Nur während der Erfassung live fragen; ohne Statistik immer, damit Widgets trotzdem eine Zahl bekommen
    if (ctx.stats.enabled && session.snapshot().status !== 'live') {
      if (streamViewers.live) Object.assign(streamViewers, { live: false, viewers: null, updatedAt: new Date().toISOString() });
      return;
    }
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      const res = await ctx.twitch.twitchApi.get(`/streams?user_id=${tokens.broadcaster_id}`);
      const live = res.data?.data?.[0];
      const isLive = Boolean(live && live.type === 'live');
      Object.assign(streamViewers, { live: isLive, viewers: isLive ? live.viewer_count : null, updatedAt: new Date().toISOString() });
      if (isLive) session.noteViewers(live.viewer_count);
      ctx.logIfChanged('stream-viewers', '[Zuschauer] Abfrage bei Twitch läuft');
    } catch (err) {
      ctx.logIfChanged('stream-viewers', `[Zuschauer] Abfrage bei Twitch gescheitert, letzter Stand bleibt: ${err.response?.data?.message || err.message}`, 'warn');
    }
  }

  function widgetRoutes(app) {
    app.get(STREAM_VIEWERS_PATH, (req, res) => {
      res.json({ live: streamViewers.live, viewers: streamViewers.viewers, updatedAt: streamViewers.updatedAt });
    });

    // Glückspilz des Abends (Spec wetten-abstimmungen.md, Schritt 4): Stand des erfassten Streams, ohne Twitch-Anfrage.
    // Nur Namen und Punkte, keine IDs; !privat erscheint als „anonymer Schlaumeier“.
    app.get(STREAM_LUCKY_PATH, (req, res) => {
      const s = session.snapshot();
      res.json({
        stream: s.status,
        startedAt: s.started_at,
        luckyBettors: s.lucky_bettors.map(b => ({ name: b.name, net: b.net, bets: b.bets })),
        bettors: s.bettors,
        predictions: (s.counters && s.counters.predictions) || 0,
      });
    });
  }

  // ── Webkonsole: Statistik, Berichte, Stream von Hand abschließen (der Schutz app.use('/api/admin', …) liegt davor) ──

  // Wurde der Bericht des letzten Streams gelöscht, keinen toten Link anbieten
  function withReportState(s) {
    if (!s || !s.report_id || reports.exists(s.report_id)) return s;
    return { ...s, report_id: null, report_deleted: true };
  }

  function statsWithReportState() {
    const snap = ctx.stats.snapshot();
    return { ...snap, stream: withReportState(snap.stream) };
  }

  // Für die Hauptseite: Stand der Stream-Erfassung, Abschlussmeldung und Hinweise (Feld stream der Übersicht)
  function overviewStream() {
    const s = withReportState(session.snapshot());
    return {
      status: s.status,
      started_at: s.started_at,
      ended_at: s.ended_at,
      closes_at: s.closes_at,
      close_reason: s.close_reason,
      report_id: s.report_id,
      report_deleted: Boolean(s.report_deleted),
      warnings: s.status === 'closed' ? reportWarnings(s, ctx.reportShortSeconds) : [],
      viewers: { current: streamViewers.live ? streamViewers.viewers : null, updated_at: streamViewers.updatedAt, peak: s.viewers.peak, average: s.viewers.average },
    };
  }

  function adminRoutes(app) {
    app.get(ADMIN_STATS_PATH, (req, res) => res.json(statsWithReportState()));

    app.get(ADMIN_REPORTS_PATH, (req, res) => res.json({ reports: reports.list(), totals: reports.totals() }));

    // Lesbarer Bericht, zum Öffnen im Browser
    app.get(`${ADMIN_REPORTS_PATH}/:id`, (req, res) => {
      if (!isReportId(req.params.id)) return res.status(400).json({ error: 'Ungültige Bericht-ID' });
      const text = reports.text(req.params.id);
      if (text === null) return res.status(404).json({ error: 'Bericht nicht gefunden' });
      res.set('X-Content-Type-Options', 'nosniff');
      res.type('text/plain; charset=utf-8').send(text);
    });

    app.post(`${ADMIN_REPORTS_PATH}/delete`, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const id = req.body && req.body.id;
      if (!isReportId(id)) return res.status(400).json({ error: 'Ungültige Bericht-ID' });
      if (!reports.remove(id)) return res.status(404).json({ error: 'Bericht nicht gefunden' });
      res.json({ ok: true, id });
    });

    app.post(ADMIN_STREAM_CLOSE_PATH, ctx.requireAdminWrite, (req, res) => {
      if (!session.closeManually()) return res.status(409).json({ error: 'Es wird gerade kein Stream erfasst' });
      res.json({ ok: true, stream: statsWithReportState().stream });
    });
  }

  // ── EventSub: Abos (Reihenfolge der Schritte wie bisher, server.js hängt sie einzeln ein) ──

  // Twitch erlaubt je Abo nur from_ oder to_broadcaster_user_id, deshalb ein zweites Abo. Ein Raid beendet die Stream-Erfassung (ADR 0019).
  async function subscribeToOutgoingRaid(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'channel.raid', '1', { from_broadcaster_user_id: tokens.broadcaster_id });
      console.log('Subscription für ausgehende Raids aktiv');
    } catch (err) {
      console.error('Fehler beim Abonnieren der ausgehenden Raids:', err.response?.data || err.message);
    }
  }

  async function subscribeToStreamOnline(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'stream.online', '1', { broadcaster_user_id: tokens.broadcaster_id });
      console.log('Stream-Online-Subscription aktiv (für Whitelist-Reset & Sub-Goal-Refresh)');
    } catch (err) {
      console.error('Fehler beim Abonnieren von stream.online:', err.response?.data || err.message);
    }
  }

  async function subscribeToStreamOffline(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'stream.offline', '1', { broadcaster_user_id: tokens.broadcaster_id });
      console.log('Stream-Offline-Subscription aktiv (für die Statistik)');
    } catch (err) {
      console.error('Fehler beim Abonnieren von stream.offline:', err.response?.data || err.message);
    }
  }

  // Nur für die Statistik: Fehlt ein Scope, steht das einmal im Fehlerprotokoll, der Rest läuft weiter.
  async function subscribeToShoutoutCreate(sessionId) {
    const { broadcaster_id: id } = ctx.twitch.loadTokens();
    const type = 'channel.shoutout.create';
    try {
      await ctx.createSubscription(sessionId, type, '1', { broadcaster_user_id: id, moderator_user_id: id });
      console.log(`${type}-Subscription aktiv (für die Statistik)`);
    } catch (err) {
      console.error(`Fehler beim Abonnieren von ${type}:`, err.response?.data || err.message);
    }
  }

  // Beim Verbinden: Ereignisse während einer Lücke könnten fehlen (ADR 0019).
  async function syncStreamWithTwitch() {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      const res = await ctx.twitch.twitchApi.get(`/streams?user_id=${tokens.broadcaster_id}`);
      const live = res.data?.data?.[0];
      session.reconcile(live && live.type === 'live' ? { id: live.id, startedAt: live.started_at } : null);
    } catch (err) {
      console.warn('[Statistik] Abgleich des Stream-Status gescheitert:', err.response?.data || err.message);
    }
  }

  // ── EventSub: Empfänger ──

  function recordPollEnd(evt) {
    if (evt.status !== 'completed' && evt.status !== 'terminated') return;   // „archived“ meldet dieselbe Abstimmung noch einmal
    const choices = evt.choices || [];
    ctx.stats.count('polls');
    ctx.stats.count('poll_votes', choices.reduce((sum, c) => sum + (c.votes || 0), 0));
    const perVote = evt.channel_points_voting?.amount_per_vote || 0;
    ctx.stats.count('channel_points', choices.reduce((sum, c) => sum + (c.channel_points_votes || 0), 0) * perVote);
  }

  function recordPredictionEnd(evt) {
    if (evt.status !== 'resolved') return;   // bei „canceled“ gibt Twitch die Punkte zurück
    const outcomes = evt.outcomes || [];
    ctx.stats.count('predictions');
    ctx.stats.count('prediction_users', outcomes.reduce((sum, o) => sum + (o.users || 0), 0));
    ctx.stats.count('channel_points', outcomes.reduce((sum, o) => sum + (o.channel_points || 0), 0));
    session.notePrediction(evt);   // Glückspilz des Abends (Spec wetten-abstimmungen.md, Schritt 4)
  }

  return {
    name: 'stats',
    routes: { widget: widgetRoutes, admin: adminRoutes },
    quiet: [
      { paths: [STREAM_VIEWERS_PATH, STREAM_LUCKY_PATH] },   // Widgets fragen im Takt ab: nur mit "http debug on" im Protokoll
      { paths: [ADMIN_STATS_PATH, ADMIN_REPORTS_PATH], debug: () => false },   // Webkonsole: immer still
    ],
    eventsub: {
      // Index: 0 ausgehende Raids, 1 stream.online, 2 stream.offline, 3 Shoutouts, 4 Abgleich mit Twitch; server.js hängt sie einzeln ein
      afterWelcome: [subscribeToOutgoingRaid, subscribeToStreamOnline, subscribeToStreamOffline, subscribeToShoutoutCreate, syncStreamWithTwitch],
      on: {
        // Ausgehender Raid beendet die Stream-Erfassung; eingehende begrüßt modules/raid
        'channel.raid': evt => {
          if (evt.from_broadcaster_user_id !== ctx.twitch.loadTokens()?.broadcaster_id) return;
          console.log(`Ausgehender Raid zu @${evt.to_broadcaster_user_login}`);
          session.onRaidOut();
        },
        // Chatnachrichten zählen (ohne Broadcaster, Bots und fremden geteilten Chat, ADR 0019), vor den Chat-Befehlen
        'channel.chat.message': evt => {
          if (!isCountedChatter(evt, ctx.excludedChatters)) return;
          ctx.stats.count('chat_messages');
          session.noteChatter(evt.chatter_user_id, evt.chatter_user_name || evt.chatter_user_login);
        },
        'channel.poll.end': evt => recordPollEnd(evt),
        'channel.prediction.end': evt => recordPredictionEnd(evt),
        'channel.shoutout.create': () => ctx.stats.count('shoutouts'),
        'stream.offline': () => {
          console.log('Twitch meldet: Stream ist offline');
          session.onOffline();
        },
        'stream.online': async onlineEvent => {
          if (!onlineEvent.type || onlineEvent.type === 'live') {
            const startedBefore = session.snapshot().started_at;
            session.onOnline({ id: onlineEvent.id, startedAt: onlineEvent.started_at });
            pollStreamViewers();   // erster Wert gleich zu Beginn, danach im festen Takt
            // Neue Stream-Session (nicht Wiederaufnahme nach Unterbrechung): Module beginnen von vorn, z. B. Intro-Topics
            if (session.snapshot().started_at !== startedBefore) ctx.events.emit('stream.new');
          }
          // danach setzt modules/whitelist die Shoutouts der Session zurück, modules/bdu hebt die Funkstille wegen Tageskontingent auf,
          // den Sub-Goal-Stand holt modules/subgoal (eigene Empfänger)
        },
      },
    },
    start() {
      if (!viewersTimer) {
        viewersTimer = setInterval(pollStreamViewers, STREAM_VIEWERS_POLL_MS);
        viewersTimer.unref();
      }
    },
    stop() {
      if (viewersTimer) { clearInterval(viewersTimer); viewersTimer = null; }
    },
    overviewFields: () => ({ stream: overviewStream() }),
  };
}

module.exports = { createStatsModule };
