// Kern: der eigene Kanal (ADR 0027, Issue #157 Schritt 3, Ziel Z3). Twitch-Kategorie und Chat-Abo standen bis hier in server.js.
// - Kategorie: Abo channel.update, Abruf beim Verbindungsaufbau, Stand in core/state.js, Kategorie der Stream-Session.
//   Module hängen an die Logzeile einen Hinweis an (Haken categoryNote, z. B. „ – UBOAT-Soldbuch aktiv“).
// - Chat: Abo channel.chat.message; jede Nachricht geht nach den EventSub-Empfängern der Module an deren Chat-Befehle.
// Zwei lesende Bereiche (Z13): Kategorie für UBOAT, Chat-Brücke und Statistik; Chat für alle Module mit Chat-Befehl oder Empfänger.
'use strict';

// Mod oder Broadcaster nach den Abzeichen der Nachricht (Chat-Befehle mit modOnly, !raidstats)
function isModOrBroadcaster(evt) {
  const badges = (evt && evt.badges) || [];
  return badges.some(b => b.set_id === 'moderator' || b.set_id === 'broadcaster');
}

// ctx: state (core/state.js: setCategory), session (core/stats.js: session.setCategory), twitch (twitchApi, getValidAccessToken,
//      loadTokens), createSubscription (core/eventsub.js), categoryNote() (Hinweise der Module, core/modules.js),
//      handleChat(evt, { isMod }) (Chat-Befehle der Module, core/modules.js)
function createChannel(ctx) {
  function setCategory(name, source) {
    if (!ctx.state.setCategory(name)) return;   // bestätigt wird sie auch ohne Änderung
    ctx.session.setCategory(name);
    console.log(`[Kategorie] Twitch-Kategorie: ${name || 'unbekannt'} (${source})${ctx.categoryNote()}`);
  }

  // Kategorie beim Verbindungsaufbau holen; danach hält channel.update sie aktuell.
  async function refreshCategory() {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      const res = await ctx.twitch.twitchApi.get(`/channels?broadcaster_id=${tokens.broadcaster_id}`);
      setCategory(res.data?.data?.[0]?.game_name || null, 'Abruf');
    } catch (err) {
      console.warn('[Kategorie] Abruf der Twitch-Kategorie gescheitert:', err.response?.data || err.message);
    }
  }

  async function subscribeToChat(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'channel.chat.message', '1', { broadcaster_user_id: tokens.broadcaster_id, user_id: tokens.broadcaster_id });
      console.log('Chat-Message-Subscription aktiv (für Mod-Befehle & Whitelist)');
    } catch (err) {
      console.error('Fehler beim Abonnieren von channel.chat.message:', err.response?.data || err.message);
    }
  }

  async function subscribeToChannelUpdate(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      await ctx.createSubscription(sessionId, 'channel.update', '2', { broadcaster_user_id: tokens.broadcaster_id });
      console.log('Channel-Update-Subscription aktiv (Kategorie für das UBOAT-Soldbuch)');
    } catch (err) {
      console.error('Fehler beim Abonnieren von channel.update:', err.response?.data || err.message);
    }
  }

  return {
    isModOrBroadcaster,
    // Nach jedem frischen session_welcome, vor den Schritten der Module: die Kategorie ist so bekannt, bevor die Statistik
    // den Stream-Status abgleicht.
    mountWelcome(eventsub) {
      eventsub.afterWelcome('chat', subscribeToChat);
      eventsub.afterWelcome('state', subscribeToChannelUpdate);
      eventsub.afterWelcome('state', () => refreshCategory());
    },
    // Nach den Empfängern der Module: erst laufen deren Empfänger von channel.chat.message, dann die Chat-Befehle.
    // Geprüft (Issue #157): Kein Empfänger hängt von einem anderen derselben Nachricht ab (Test B18 in admin-test chat-bruecke).
    mountHandlers(eventsub) {
      eventsub.on('channel.chat.message', 'chat', evt => ctx.handleChat(evt, { isMod: isModOrBroadcaster }));
      eventsub.on('channel.update', 'state', evt => setCategory(evt.category_name || null, 'channel.update'));
    },
  };
}

module.exports = { createChannel, isModOrBroadcaster };
