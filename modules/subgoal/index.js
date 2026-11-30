// Modul Sub-Goal (Spec docs/specs/sub-goal-counter.md, Issue #60, ADR 0023); umgezogen nach ADR 0027, Schritt 3d (Pilot).
// Stand des Sub-Goals aus den EventSub-Ereignissen channel.goal.*, Ausgangsstand je Verbindung und bei Streamstart per
// Abfrage, Widget-Endpunkt /api/twitch/subcounter, Konsole "subgoal …", Teil "subgoal" der Übersicht.
'use strict';
const fs = require('fs');

const SUBGOAL_FILE = './subgoal_cache.json';
const SUB_GOAL_TYPES = ['subscription', 'subscription_count'];   // Goal-Typen, die als Sub-Goal gelten (wie bisher bei der Abfrage)
const GOAL_EVENT_TYPES = ['channel.goal.begin', 'channel.goal.progress', 'channel.goal.end'];
const SUBCOUNTER_PATH = '/api/twitch/subcounter';
const EMPTY = { current: null, target: null, title: null, goalId: null, status: null, lastUpdated: null };

// ctx: twitch (twitchApi, getValidAccessToken, loadTokens), createSubscription(sessionId, typ, version, bedingung),
//      writeJson (writeJsonAtomic), logIfChanged
function createSubgoalModule(ctx) {
  function loadCache() {
    if (!fs.existsSync(SUBGOAL_FILE)) return { ...EMPTY };
    try { return JSON.parse(fs.readFileSync(SUBGOAL_FILE, 'utf8')); } catch {
      return { ...EMPTY };
    }
  }

  function saveCache(data) {
    ctx.writeJson(SUBGOAL_FILE, data);
  }

  // Sub-Goal aus den EventSub-Ereignissen channel.goal.begin/progress/end (Issue #60, ADR 0023): keine Abfrage je Sub mehr.
  // Twitch kann Begin nach Progress schicken; ein Begin zu einem Ziel, das schon bekannt ist, ändert deshalb nichts.
  // Späte Ereignisse (Live-Stream vom 17.11.2026): Nach dem Ende kam noch ein progress des alten Ziels. Ein beendetes Ziel
  // wird nicht wieder aktiv, und ein Ereignis eines früher begonnenen Ziels ersetzt kein neueres (startedAt im Cache).
  function handleGoalEvent(subType, evt) {
    if (!SUB_GOAL_TYPES.includes(evt.type)) return;
    const cached = loadCache();
    const isEnd = subType === 'channel.goal.end';
    if (cached.goalId === evt.id) {
      if (subType === 'channel.goal.begin') return;
      if (!isEnd && (cached.status === 'achieved' || cached.status === 'ended')) return;
    } else if (cached.goalId && Date.parse(evt.started_at) < Date.parse(cached.startedAt)) {
      return;
    }
    const status = isEnd ? (evt.is_achieved ? 'achieved' : 'ended') : 'active';
    const cache = {
      current: evt.current_amount,
      target: evt.target_amount,
      title: evt.description || evt.type,
      goalId: evt.id,
      status,
      startedAt: evt.started_at || (cached.goalId === evt.id ? cached.startedAt : null) || null,
      lastUpdated: new Date().toISOString(),
    };
    saveCache(cache);
    ctx.logIfChanged('subgoal', `Sub-Goal aktualisiert (${subType.replace('channel.goal.', '')}): ${cache.current}/${cache.target} (${cache.title})${status === 'active' ? '' : `, ${status === 'achieved' ? 'erreicht' : 'beendet'}`}`);
  }

  async function refreshCache() {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      const res = await ctx.twitch.twitchApi.get(`/goals?broadcaster_id=${tokens.broadcaster_id}`);
      const goals = res.data.data || [];
      const goal = goals.find(g => SUB_GOAL_TYPES.includes(g.type) && g.status === 'active')
                || goals.find(g => SUB_GOAL_TYPES.includes(g.type))
                || null;

      if (goal) {
        const cache = {
          current: goal.current_amount,
          target: goal.target_amount,
          title: goal.description || goal.type,
          goalId: goal.id,
          status: goal.status,
          startedAt: goal.created_at || null,   // für die Reihenfolge späterer Ereignisse (handleGoalEvent)
          lastUpdated: new Date().toISOString()
        };
        saveCache(cache);
        ctx.logIfChanged('subgoal', `Sub-Goal Cache aktualisiert: ${cache.current}/${cache.target} (${cache.title})`);
        return cache;
      }
      ctx.logIfChanged('subgoal', 'Kein aktiver Sub-Goal bei Twitch gefunden.', 'warn');
      return loadCache();
    } catch (err) {
      console.error('Fehler beim Aktualisieren des Sub-Goal-Cache:', err.response?.data || err.message);
      return loadCache();
    }
  }

  // Sub-Goal über EventSub (Issue #60); Scope channel:read:goals
  async function subscribe(sessionId) {
    try {
      await ctx.twitch.getValidAccessToken();
      const tokens = ctx.twitch.loadTokens();
      for (const type of GOAL_EVENT_TYPES) {
        await ctx.createSubscription(sessionId, type, '1', { broadcaster_user_id: tokens.broadcaster_id });
      }
      console.log('Goal-Subscriptions aktiv (Sub-Goal ohne Abfrage je Sub)');
    } catch (err) {
      console.error('Fehler beim Abonnieren der Goal-Ereignisse:', err.response?.data || err.message);
    }
  }

  function widgetRoutes(app) {
    app.get(SUBCOUNTER_PATH, async (req, res) => {
      try {
        let cache = loadCache();
        if (cache.current === null) {
          cache = await refreshCache();
        }

        ctx.logIfChanged('subcounter-endpoint', `SubCounter-Abfrage – Stand: ${cache.current}/${cache.target ?? '?'}`);

        res.json({
          current: cache.current,
          target: cache.target,
          title: cache.title,
          goalId: cache.goalId || null,
          status: cache.status || null,
          lastUpdated: cache.lastUpdated,
          apiStatus: 'OK'
        });
      } catch (err) {
        console.error('SubCounter API Fehler:', err.message);
        res.status(500).json({ error: 'Failed to fetch sub goal', apiStatus: 'ERROR', message: err.message });
      }
    });
  }

  async function handleConsole(parts) {
    const sub = parts[1] ? parts[1].toLowerCase() : '';
    if (sub === 'refresh') {
      console.log('Lade Sub-Goal-Stand von Twitch...');
      await refreshCache();
      return;
    }
    if (sub === 'show') {
      const c = loadCache();
      console.log(`Sub-Goal: ${c.current ?? '?'} / ${c.target ?? '?'} — "${c.title ?? 'kein Titel'}" (Stand: ${c.lastUpdated ?? 'nie geladen'})`);
      return;
    }
    console.log('Nutzung: subgoal refresh | subgoal show');
  }

  return {
    name: 'subgoal',
    routes: { widget: widgetRoutes },
    quiet: { paths: [SUBCOUNTER_PATH] },   // Widgets fragen im Takt ab: erfolgreiche Abrufe nur mit "http debug on" im Protokoll
    consoleCommands: [{
      name: 'subgoal',
      help: [
        ' subgoal refresh            - Sub-Goal-Stand jetzt von Twitch laden',
        ' subgoal show               - Aktuellen gecachten Sub-Goal-Stand anzeigen',
      ],
      handle: handleConsole,
    }],
    overview: () => {
      const { current, target, title, status, lastUpdated } = loadCache();
      return { current, target, title, status, lastUpdated };
    },
    eventsub: {
      // Ausgangsstand einmal je Verbindung, danach aus den Goal-Ereignissen
      afterWelcome: [subscribe, () => refreshCache()],
      on: {
        ...Object.fromEntries(GOAL_EVENT_TYPES.map(type => [type, evt => handleGoalEvent(type, evt)])),
        // Streamstart: Stand neu holen (nach den übrigen Folgen des Streamstarts in server.js)
        'stream.online': () => refreshCache(),
      },
    },
  };
}

module.exports = { createSubgoalModule, SUBCOUNTER_PATH };
