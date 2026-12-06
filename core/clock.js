// Kern: Zeitversatz der PC-Uhr gegenüber Twitch (Issue #77, Spec wetten-abstimmungen.md, „Zeitversatz“). Jede EventSub-Nachricht
// trägt die Twitch-Zeit (metadata.message_timestamp). Versatz = Twitch-Zeit minus Empfangszeit, positiv: die PC-Uhr geht nach.
// Die Laufzeit der Nachricht macht den Wert etwas kleiner; von mehreren Nachrichten gilt deshalb der größte.
'use strict';

// ctx: config (CLOCK_*), now() (nur für Tests)
function createClock(ctx) {
  const c = ctx.config;
  const now = ctx.now || Date.now;
  let value = null;              // { offsetMs, measuredAt (ISO) } der letzten Messung
  let collecting = null;         // Versätze der laufenden Messung
  let waiters = [];              // wartende clock sync
  let timer = null;
  const warned = new Set();      // 'hoch', 'unplausibel': je Serverlauf einmal (Nutzer, 19.11.2026)

  const level = offsetMs => (Math.abs(offsetMs) > c.CLOCK_IMPLAUSIBLE_MS ? 'bad' : Math.abs(offsetMs) > c.CLOCK_WARN_MS ? 'warn' : 'ok');

  function publish(offsetMs) {
    value = { offsetMs: Math.round(offsetMs), measuredAt: new Date(now()).toISOString() };
    const l = level(value.offsetMs);
    if (l === 'bad' && !warned.has('unplausibel')) {
      warned.add('unplausibel');
      console.error(`[Uhr] Warnung! Systemzeit weicht stark von Twitch-Serverzeit ab. Timer können dadurch asynchron laufen. Bitte Systemzeit synchronisieren! (${describe(value.offsetMs)})`);
    } else if (l === 'warn' && !warned.has('hoch') && !warned.has('unplausibel')) {
      warned.add('hoch');
      console.error(`[Uhr] Zeitversatz hoch, System-Uhrzeit synchronisieren: ${describe(value.offsetMs)}. Die Timer der Widgets gleichen das aus. Vor dem nächsten Stream die Windows-Uhr synchronisieren, danach "clock sync".`);
    }
    return value;
  }

  // Für jede EventSub-Nachricht: Twitch-Zeit (ISO) und Empfangszeit (ms). Die erste Nachricht gilt sofort (Start ohne Wartezeit).
  function sample(twitchIso, receivedAt) {
    const twitchMs = Date.parse(twitchIso);
    if (!Number.isFinite(twitchMs)) return;
    const offsetMs = twitchMs - receivedAt;
    if (value === null && !collecting) {
      console.log(`[Uhr] Versatz zu Twitch: ${describe(publish(offsetMs).offsetMs)}`);
      return;
    }
    if (!collecting) return;
    collecting.push(offsetMs);
    if (collecting.length < c.CLOCK_SAMPLES) return;
    const result = publish(Math.max(...collecting));
    collecting = null;
    waiters.splice(0).forEach(w => w.resolve(result));
  }

  // Neue Messung aus den nächsten CLOCK_SAMPLES Nachrichten. Ergebnis: die Messung, oder null ohne Nachricht binnen CLOCK_SYNC_TIMEOUT_MS
  function measure() {
    if (!collecting) collecting = [];
    return new Promise(resolve => {
      const w = { resolve: r => { clearTimeout(w.timeout); resolve(r); } };
      w.timeout = setTimeout(() => { waiters = waiters.filter(x => x !== w); if (!waiters.length) collecting = null; resolve(null); }, c.CLOCK_SYNC_TIMEOUT_MS);
      waiters.push(w);
    });
  }

  return {
    sample,
    measure,
    level,
    // null, solange noch nicht gemessen
    current: () => value,
    start() { if (!timer) timer = setInterval(() => { measure().catch(() => {}); }, c.CLOCK_MEASURE_INTERVAL_MS); },
    stop() { clearInterval(timer); timer = null; waiters.splice(0).forEach(w => { clearTimeout(w.timeout); w.resolve(null); }); collecting = null; },
  };
}

// Für Log und Konsole, z. B. „PC-Uhr geht 8,6 s nach“
function describe(offsetMs) {
  if (Math.abs(offsetMs) < 100) return 'PC-Uhr stimmt (unter 0,1 s)';
  const s = (Math.abs(offsetMs) / 1000).toFixed(1).replace('.', ',');
  return `PC-Uhr geht ${s} s ${offsetMs > 0 ? 'nach' : 'vor'}`;
}

module.exports = { createClock, describe };
