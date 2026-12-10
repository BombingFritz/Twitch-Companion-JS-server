// Modul Sub-Goal ohne Gesamtserver (Issue #157, Schritt 2; Spec sub-goal-counter.md, Issue #60): Abos, Ausgangsstand,
// Stand aus channel.goal.* mit späten und fremden Ereignissen, Endpunkt, Streamstart, Konsole, Übersicht, leerer und defekter Cache.
'use strict';
const fs = require('fs');
const { createHarness } = require('../modul-hilfe');
const { createSubgoalModule } = require('../../modules/subgoal');

(async () => {
  const h = createHarness();
  const { check } = h;
  const iso = ms => new Date(ms).toISOString();
  const t0 = Date.now() - 3600000;
  const goal = { id: 'g1', type: 'subscription', status: 'active', current_amount: 5, target_amount: 10, description: 'Ziel', created_at: iso(t0) };
  h.reply('GET', /^\/goals\?broadcaster_id=1000$/, { data: [{ id: 'f1', type: 'follower', status: 'active', current_amount: 90, target_amount: 100, description: 'Follower' }, goal] });
  const goalCalls = () => h.calls.twitch.filter(c => c.url.startsWith('/goals')).length;

  const a = await h.mount(createSubgoalModule(h.ctx));
  await a.welcome();
  check('S1 Abos begin, progress, end für den Kanal; Ausgangsstand vom Sub-Goal (nicht vom Follower-Ziel)',
    h.calls.subscriptions.map(s => s.type).join() === 'channel.goal.begin,channel.goal.progress,channel.goal.end'
    && h.calls.subscriptions.every(s => s.version === '1' && s.condition.broadcaster_user_id === '1000')
    && h.logs.includes('Goal-Subscriptions aktiv (Sub-Goal ohne Abfrage je Sub)') && h.logs.includes('Sub-Goal Cache aktualisiert: 5/10 (Ziel)')
    && h.readJson('subgoal_cache.json').goalId === 'g1' && h.readJson('subgoal_cache.json').startedAt === goal.created_at, h.calls.subscriptions);

  let asked = goalCalls();
  let r = await a.get('/api/twitch/subcounter');
  check('S2 Endpunkt aus dem Cache, ohne Twitch', r.status === 200 && r.json.current === 5 && r.json.target === 10 && r.json.title === 'Ziel' && r.json.goalId === 'g1'
    && r.json.status === 'active' && r.json.apiStatus === 'OK' && r.json.lastUpdated && goalCalls() === asked, r.json);

  const ev = (over = {}) => ({ id: 'g1', type: 'subscription', description: 'Ziel', current_amount: 6, target_amount: 10, started_at: iso(t0), ...over });
  await a.eventsub('channel.goal.progress', ev());
  await a.eventsub('channel.goal.progress', ev({ id: 'f1', type: 'follower', current_amount: 95 }));
  await a.eventsub('channel.goal.begin', ev({ current_amount: 0 }));
  check('S3 progress übernommen; Follower-Ziel und verspätetes begin desselben Ziels ändern nichts', h.readJson('subgoal_cache.json').current === 6
    && h.readJson('subgoal_cache.json').status === 'active' && h.logs.includes('Sub-Goal aktualisiert (progress): 6/10 (Ziel)') && goalCalls() === asked, h.readJson('subgoal_cache.json'));

  await a.eventsub('channel.goal.end', ev({ current_amount: 10, is_achieved: true }));
  await a.eventsub('channel.goal.progress', ev({ current_amount: 7 }));
  check('S4 Ende erreicht; späteres progress des beendeten Ziels ändert nichts (Live-Stream 17.11.2026)', h.readJson('subgoal_cache.json').current === 10
    && h.readJson('subgoal_cache.json').status === 'achieved' && h.logs.includes('Sub-Goal aktualisiert (end): 10/10 (Ziel), erreicht'), h.readJson('subgoal_cache.json'));

  await a.eventsub('channel.goal.progress', ev({ id: 'g0', current_amount: 3, started_at: iso(t0 - 60000) }));
  check('S5 Ereignis eines früher begonnenen Ziels ersetzt das neuere nicht', h.readJson('subgoal_cache.json').goalId === 'g1', h.readJson('subgoal_cache.json'));
  await a.eventsub('channel.goal.begin', ev({ id: 'g2', type: 'subscription_count', description: '', current_amount: 0, target_amount: 20, started_at: iso(t0 + 60000) }));
  r = await a.get('/api/twitch/subcounter');
  check('S6 Neues Ziel (subscription_count, ohne Beschreibung): aktiv, Titel = Typ', r.json.goalId === 'g2' && r.json.current === 0 && r.json.target === 20
    && r.json.title === 'subscription_count' && r.json.status === 'active', r.json);
  await a.eventsub('channel.goal.end', ev({ id: 'g2', type: 'subscription_count', description: '', current_amount: 4, target_amount: 20, is_achieved: false, started_at: iso(t0 + 60000) }));
  check('S7 Ende nicht erreicht: beendet', h.readJson('subgoal_cache.json').status === 'ended' && h.logs.includes('Sub-Goal aktualisiert (end): 4/20 (subscription_count), beendet'), [h.readJson('subgoal_cache.json'), h.logs.slice(-3)]);

  asked = goalCalls();
  await a.eventsub('stream.online', { broadcaster_user_id: '1000', started_at: iso(Date.now()) });
  check('S8 Streamstart: Stand neu bei Twitch geholt', goalCalls() === asked + 1 && h.readJson('subgoal_cache.json').goalId === 'g1', goalCalls() - asked);

  let mark = h.logs.length;
  await a.console('subgoal show');
  await a.console('subgoal refresh');
  await a.console('subgoal');
  await h.waitFor(() => goalCalls() === asked + 2 && h.logs.length > mark + 3);   // die Konsole wartet nicht auf den Abruf
  let out = h.logsSince(mark);
  check('S9 Konsole: show, refresh, Nutzung', out[0] && out[0].startsWith('Sub-Goal: 5 / 10 — "Ziel" (Stand: ') && out.includes('Lade Sub-Goal-Stand von Twitch...')
    && out.includes('Nutzung: subgoal refresh | subgoal show') && goalCalls() === asked + 2, out);
  const o = a.host.overview().subgoal;
  check('S10 Übersicht: Stand ohne goalId', o && o.current === 5 && o.target === 10 && o.title === 'Ziel' && o.status === 'active' && o.lastUpdated && !('goalId' in o), o);

  // Kein Sub-Goal bei Twitch, leerer Cache: Endpunkt fragt einmal nach, liefert null
  fs.unlinkSync('subgoal_cache.json');
  h.reply('GET', /^\/goals\?/, { data: [{ id: 'f1', type: 'follower', status: 'active', current_amount: 1, target_amount: 2 }] });
  asked = goalCalls();
  r = await a.get('/api/twitch/subcounter');
  check('S11 Leerer Cache: Endpunkt fragt Twitch, kein Sub-Goal → null, Warnung', r.status === 200 && r.json.current === null && r.json.goalId === null
    && goalCalls() === asked + 1 && h.logs.includes('Kein aktiver Sub-Goal bei Twitch gefunden.'), [goalCalls() - asked, h.logs.slice(-3)]);

  fs.writeFileSync('subgoal_cache.json', '{ kaputt');
  h.reply('GET', /^\/goals\?/, () => Object.assign(new Error('Bad Gateway'), { response: { status: 502, data: { message: 'Bad Gateway' } } }));
  r = await a.get('/api/twitch/subcounter');
  check('S12 Defekter Cache und Twitch-Fehler: 200 mit null, Fehler im Log', r.status === 200 && r.json.current === null && r.json.apiStatus === 'OK'
    && h.logs.some(l => l.startsWith('Fehler beim Aktualisieren des Sub-Goal-Cache:')), r.json);
  await h.done();
})();
