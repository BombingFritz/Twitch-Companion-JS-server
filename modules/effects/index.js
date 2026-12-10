// Modul Effekte (ADR 0027, Schritt 4): Follow-, Sub- und Gift-Effekte aus EventSub und die Bedienteile des Effektdienstes.
// Bündeln, Warteschlange, Effekt-Modus, events.json und der Versand an Home Assistant liegen im Kern (core/effects.js).
// Effekt-Typen und Metadaten bleiben wie bisher ('follow' mit userName/userId, 'sub' mit userName, 'gift' mit
// userName/giftCount), damit die Home-Assistant-Webhooks unverändert ankommen.
'use strict';
const express = require('express');
const { wasRecentlyTriggered } = require('../../lib/recent');

// Entdoppelung der Effekte; die der EventSub-Nachrichten liegt in core/eventsub.js
const SUB_DEDUPE_WINDOW_MS = 60 * 1000;           // Sicherheitsnetz: derselbe Nutzer nicht mehrfach als Sub-Effekt
const FOLLOW_DEDUPE_WINDOW_MS = 60 * 1000;        // Follow/Unfollow/Follow desselben Nutzers
// Protokoll der Sub-Ereignisse: Stufen lesbar, Ankündigungen, die anderswo ausgewertet werden, nicht als „nicht ausgewertet“ melden
const SUB_TIER_LABELS = { 1000: 'Stufe 1', 2000: 'Stufe 2', 3000: 'Stufe 3' };
const CHAT_NOTICES_HANDLED_ELSEWHERE = ['raid'];   // eingehende Raids kommen über channel.raid
const SUB_EVENT_TYPES = ['channel.subscribe', 'channel.subscription.gift', 'channel.subscription.message'];
const ADMIN_RECENT_EFFECTS = 5;                   // so viele letzte Effekte zeigt die Hauptseite der Webkonsole
const ADMIN_EFFECT_MODE_PATH = '/api/admin/effects/mode';

const subTierLabel = tier => SUB_TIER_LABELS[tier] || (tier ? `Stufe ${tier}` : null);

// Zusatzangaben für das Protokoll der EventSub-Sub-Ereignisse, z. B. „ – Stufe 1, nicht geschenkt“
function describeSubEvent(subType, evt) {
  const parts = [subTierLabel(evt.tier)];
  if (subType === 'channel.subscribe') parts.push(evt.is_gift ? 'geschenkt' : 'nicht geschenkt');
  if (subType === 'channel.subscription.gift') parts.unshift(`verschenkt ${evt.total || 1}`);
  if (subType === 'channel.subscription.message') {
    if (evt.cumulative_months) parts.push(`${evt.cumulative_months} Monate insgesamt`);
    if (evt.duration_months > 1) parts.push(`für ${evt.duration_months} Monate gekauft`);
  }
  const text = parts.filter(Boolean).join(', ');
  return text ? ` – ${text}` : '';
}

// Zusatzangaben aus der Chat-Ankündigung sub/resub, z. B. „, Prime“ oder „, Stufe 1, 8 Monate insgesamt“
function describeSubNotice(info) {
  if (!info) return '';
  const parts = [info.is_prime ? 'Prime' : subTierLabel(info.sub_tier)];
  if (info.cumulative_months) parts.push(`${info.cumulative_months} Monate insgesamt`);
  const text = parts.filter(Boolean).join(', ');
  return text ? `, ${text}` : '';
}

// ctx: effects (core/effects.js: schedule, mode, setMode, modes, queueLength, eventLog), stats (core/stats.js: count),
//      twitch (getValidAccessToken, loadTokens), createSubscription (core/eventsub.js), requireAdminWrite, adminJsonLimit
function createEffectsModule(ctx) {
  const recentSubByUser = new Map();     // user_id/login -> Zeitstempel des letzten Sub-Effekts
  const recentFollowByUser = new Map();

  // Wertet Chat-Ankündigungen aus und speist die Effekte ein – exakt dann, wenn Twitch die Meldung im Chat anzeigt
  function handleChatNotification(evt) {
    const noticeType = evt.notice_type;

    // Shared Chat: Ankündigungen aus anderen Kanälen nicht als eigene Subs werten
    if (evt.source_broadcaster_user_id && evt.source_broadcaster_user_id !== evt.broadcaster_user_id) return;

    const userName = evt.chatter_is_anonymous ? 'anonym' : (evt.chatter_user_login || evt.chatter_user_name);

    if (noticeType === 'sub' || noticeType === 'resub') {
      // Gifted Sub/Resub: der Effekt kommt über die Gift-Ankündigung des Schenkenden
      if ((evt.sub && evt.sub.is_gift) || (evt.resub && evt.resub.is_gift)) {
        console.log(`Chat-Ankündigung (${noticeType}) für @${userName} übersprungen – Gift-Empfänger`);
        return;
      }
      if (wasRecentlyTriggered(recentSubByUser, evt.chatter_user_id || userName, SUB_DEDUPE_WINDOW_MS)) {
        console.log(`Sub-Effekt für @${userName} übersprungen – innerhalb von ${SUB_DEDUPE_WINDOW_MS / 1000}s bereits ausgelöst`);
        return;
      }
      console.log(`Chat-Ankündigung (${noticeType}): @${userName}${describeSubNotice(evt[noticeType])}`);
      ctx.stats.count('subs');
      ctx.effects.schedule('sub', { userName });
      return;
    }

    // Gift-Bomb: EINE Kopfzeile pro Verschenk-Vorgang -> genau ein Gift-Effekt
    if (noticeType === 'community_sub_gift') {
      const total = (evt.community_sub_gift && evt.community_sub_gift.total) || 1;
      console.log(`Chat-Ankündigung (Gift-Bomb): @${userName} verschenkt ${total} Sub(s)`);
      ctx.stats.count('gifts', total);
      ctx.effects.schedule('gift', { userName, giftCount: total });
      return;
    }

    // Einzelne Gift-Meldungen: gehören sie zu einem Gift-Bomb (community_gift_id gesetzt),
    // werden sie ignoriert; echte Einzel-Gifts lösen selbst einen Gift-Effekt aus.
    if (noticeType === 'sub_gift') {
      if (evt.sub_gift && evt.sub_gift.community_gift_id) return;
      console.log(`Chat-Ankündigung (Einzel-Gift): @${userName}`);
      ctx.stats.count('gifts');
      ctx.effects.schedule('gift', { userName, giftCount: 1 });
      return;
    }

    // Nur protokollieren, damit sichtbar wird, was Twitch sonst noch meldet (z. B. gift_paid_upgrade)
    if (!CHAT_NOTICES_HANDLED_ELSEWHERE.includes(noticeType)) {
      console.log(`Chat-Ankündigung (${noticeType}) von @${userName} – nicht ausgewertet`);
    }
  }

  async function subscribeToSubscriptions(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      const condition = { broadcaster_user_id: tokens.broadcaster_id };
      for (const type of SUB_EVENT_TYPES) {
        await ctx.createSubscription(sessionId, type, '1', condition);
        console.log(`${type}-Subscription aktiv`);
      }
    } catch (err) {
      console.error('Fehler beim Abonnieren der Sub-Events:', err.response?.data || err.message);
    }
  }

  async function subscribeToChatNotifications(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'channel.chat.notification', '1', { broadcaster_user_id: tokens.broadcaster_id, user_id: tokens.broadcaster_id });
      console.log('Chat-Notification-Subscription aktiv (löst Sub-/Gift-Effekte aus, sobald die Meldung im Chat erscheint)');
    } catch (err) {
      console.error('Fehler beim Abonnieren von channel.chat.notification (ohne diese Subscription gibt es KEINE Sub-/Gift-Effekte!):', err.response?.data || err.message);
    }
  }

  async function subscribeToFollows(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'channel.follow', '2', { broadcaster_user_id: tokens.broadcaster_id, moderator_user_id: tokens.broadcaster_id });
      console.log('Follow-Subscription aktiv');
    } catch (err) {
      console.error('Fehler beim Abonnieren von channel.follow:', err.response?.data || err.message);
    }
  }

  function widgetRoutes(app) {
    app.get('/api/homeassistant/events', (req, res) => {
      const log = ctx.effects.eventLog();
      const last = log[log.length - 1] || null;

      res.json({
        lastEvent: last,
        recentEvents: log.slice(-20),
        counts: {
          follow: log.filter(e => e.type === 'follow').length,
          sub: log.filter(e => e.type === 'sub').length,
          gift: log.filter(e => e.type === 'gift').length
        },
        totalLogged: log.length
      });
    });

    // Aktuellen Modus + Queue-Status abfragen (z.B. für ein Status-Widget)
    app.get('/api/effects/mode', (req, res) => {
      res.json({
        mode: ctx.effects.mode(),
        queueLength: ctx.effects.queueLength()
      });
    });
  }

  // Webkonsole: Effekte an/aus; der Schutz app.use('/api/admin', …) liegt davor
  function adminRoutes(app) {
    app.post(ADMIN_EFFECT_MODE_PATH, ctx.requireAdminWrite, express.json({ limit: ctx.adminJsonLimit }), (req, res) => {
      const mode = req.body && req.body.mode;
      if (!ctx.effects.modes.includes(mode)) return res.status(400).json({ error: 'Ungültiger Modus. Erlaubt: auto, off' });
      ctx.effects.setMode(mode);
      res.json({ ok: true, mode });
    });
  }

  function handleEvents(parts) {
    const sub = parts[1] ? parts[1].toLowerCase() : '';
    if (sub === 'show') {
      const log = ctx.effects.eventLog();
      console.log(`Letzte ${Math.min(10, log.length)} Ereignisse:`);
      log.slice(-10).forEach(e => console.log(` - [${e.timestamp}] ${e.type}: ${JSON.stringify(e)}`));
      return;
    }
    console.log('Nutzung: events show');
  }

  function handleEffects(parts) {
    const sub = parts[1] ? parts[1].toLowerCase() : '';

    if (sub === 'mode') {
      const newMode = parts[2] ? parts[2].toLowerCase() : '';
      if (!ctx.effects.modes.includes(newMode)) {
        console.log('Nutzung: effects mode <auto|off>');
        return;
      }
      ctx.effects.setMode(newMode);
      return;
    }

    if (sub === 'show') {
      console.log(`Effekt-Modus: ${ctx.effects.mode().toUpperCase()} | Queue-Länge: ${ctx.effects.queueLength()}`);
      return;
    }

    console.log('Nutzung: effects mode <auto|off> | effects show');
  }

  return {
    name: 'effects',
    // Text der Logzeile „Effekt ausgelöst: …“ je Effekttyp (core/effects.js kennt die Typen nicht)
    effectTypes: {
      follow: { describe: (meta, count) => (count > 1 ? `${count} neue Follower, zuletzt @${meta.userName}` : `@${meta.userName}`) },
      sub: { describe: (meta, count) => (count > 1 ? `${count} neue Subs, zuletzt @${meta.userName}` : `@${meta.userName}`) },
      gift: { describe: meta => `@${meta.userName} verschenkt ${meta.giftCount || 1} Sub(s)` },
    },
    routes: { widget: widgetRoutes, admin: adminRoutes },
    // Felder für /status und die Webkonsole; die letzten Effekte nur für deren Hauptseite
    statusFields: () => ({ effect_mode: ctx.effects.mode(), effect_queue_length: ctx.effects.queueLength() }),
    overviewFields: () => ({
      recent_effects: ctx.effects.eventLog().slice(-ADMIN_RECENT_EFFECTS).reverse().map(e => ({
        type: e.type,
        count: e.count,
        userName: e.userName || null,
        giftCount: e.giftCount || null,
        skipped: Boolean(e.skippedManualTimeout),
        timestamp: e.timestamp
      })),
    }),
    consoleCommands: [
      { name: 'events', help: [' events show                - Letzte 10 Follow/Sub/Gift-Ereignisse anzeigen'], handle: handleEvents },
      {
        name: 'effects',
        help: [
          ' effects mode <auto|off>    - Effekte ein- bzw. ausschalten',
          ' effects show               - Aktuellen Effekt-Modus & Queue-Status anzeigen',
        ],
        handle: handleEffects,
      },
    ],
    eventsub: {
      afterWelcome: [subscribeToSubscriptions, subscribeToChatNotifications, subscribeToFollows],
      on: {
        'channel.follow': evt => {
          console.log(`Neuer Follow: @${evt.user_login}`);
          if (wasRecentlyTriggered(recentFollowByUser, evt.user_id, FOLLOW_DEDUPE_WINDOW_MS)) {
            console.log(`Follow-Effekt für @${evt.user_login} übersprungen – innerhalb von ${FOLLOW_DEDUPE_WINDOW_MS / 1000}s bereits ausgelöst`);
          } else {
            ctx.stats.count('follows');
            ctx.effects.schedule('follow', { userName: evt.user_login, userId: evt.user_id });
          }
        },
        'channel.chat.notification': evt => handleChatNotification(evt),
        // Diese Events treffen oft Sekunden VOR der Chat-Ankündigung ein. Sie werden nur protokolliert;
        // die Effekte löst die Chat-Ankündigung aus, den Sub-Goal-Stand liefern die Goal-Ereignisse (modules/subgoal).
        ...Object.fromEntries(SUB_EVENT_TYPES.map(subType => [subType, evt => {
          console.log(`Sub-Event (${subType}): ${evt.user_name || evt.user_login || 'anonym'}${describeSubEvent(subType, evt)}`);
        }])),
      },
    },
  };
}

module.exports = { createEffectsModule, ADMIN_EFFECT_MODE_PATH };
