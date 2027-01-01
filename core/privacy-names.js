// Kern: Login und Anzeigename der !privat-Zuschauer (ADR 0022, ADR 0026; ADR 0027, Schritt 4).
// Die Liste selbst (Twitch-IDs) liegt in core/state.js. Hier nur ein Zwischenspeicher der Namen im Arbeitsspeicher,
// weil die Stream-Kartei ihre Figuren ausblendet und das UBOAT-Soldbuch sie nicht verknüpft. Zwei Bereiche (Z13).
'use strict';

// ctx: state (privateUserIds, isPrivateUser), twitch (twitchApi, getValidAccessToken, loadTokens),
//      cacheMs (so lange gelten gemerkte Namen), logIfChanged
function createPrivacyNames(ctx) {
  const names = new Map();   // Twitch-ID -> {login, name, at}

  function remember(userId, login, name) {
    names.set(String(userId), { login: login ? String(login).toLowerCase() : null, name: name || null, at: Date.now() });
  }

  // Login und Anzeigename aller !privat-Zuschauer; null, wenn das gerade nicht geht (die Kartei veröffentlicht dann nicht)
  async function privateNames() {
    const ids = ctx.state.privateUserIds();
    const stale = ids.filter(id => { const e = names.get(id); return !e || Date.now() - e.at > ctx.cacheMs; });
    if (stale.length) {
      if (!ctx.twitch.loadTokens()) return null;
      try {
        await ctx.twitch.getValidAccessToken();
        for (let i = 0; i < stale.length; i += 100) {
          const chunk = stale.slice(i, i + 100);
          const res = await ctx.twitch.twitchApi.get(`/users?${chunk.map(id => `id=${encodeURIComponent(id)}`).join('&')}`);
          const found = new Map((res.data?.data || []).map(u => [String(u.id), u]));
          for (const id of chunk) { const u = found.get(id); remember(id, u ? u.login : null, u ? u.display_name : null); }   // gelöschte Konten: ohne Namen
        }
      } catch (err) {
        // Stream-Kartei und Stream-Log fragen so nach allen Namen
        ctx.logIfChanged('privacy-names', `[Privat] Namen der !privat-Zuschauer nicht abrufbar: ${err.response?.data?.message || err.message}`, 'warn');
        return null;
      }
    }
    return ids.map(id => names.get(id)).filter(Boolean);
  }

  // Dasselbe ohne Anfrage, mit ID; null, solange ein Name noch nie abgerufen wurde (core/stream-log.js)
  function knownNames() {
    const ids = ctx.state.privateUserIds();
    return ids.every(id => names.has(id)) ? ids.map(id => ({ id, ...names.get(id) })) : null;
  }

  // !privat-Zuschauer sind nicht verknüpfbar (Nutzer, 21.11.2026). true/false, null = unbekannt
  async function isPrivateLogin(login) {
    const ids = ctx.state.privateUserIds();
    if (!ids.length) return false;
    if (ids.some(id => (names.get(id) || {}).login === login)) return true;
    if (!ctx.twitch.loadTokens()) return null;
    try {
      await ctx.twitch.getValidAccessToken();
      const res = await ctx.twitch.twitchApi.get(`/users?login=${encodeURIComponent(login)}`);
      const user = res.data?.data?.[0];
      if (!user) return false;
      if (ctx.state.isPrivateUser(String(user.id))) { remember(user.id, user.login, user.display_name); return true; }
      return false;
    } catch {
      return null;
    }
  }

  // Namen merken, sobald ein Zuschauer !privat umschaltet. server.js ruft das an der Stelle auf, an der der Empfänger bisher stand:
  // nach der Chat-Brücke, vor der Stream-Kartei, die die Namen beim Veröffentlichen braucht (Katalog in docs/ARCHITEKTUR.md).
  function listenTo(events) {
    events.on('privacy.changed', 'privacy-names', ({ userId, login, name }) => remember(userId, login, name));
  }

  return { remember, privateNames, knownNames, isPrivateLogin, listenTo };
}

module.exports = { createPrivacyNames };
