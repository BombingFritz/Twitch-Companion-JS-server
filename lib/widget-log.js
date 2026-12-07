// Meldungen von Widgets für das Server-Log (Issue #100, docs/specs/widget-meldungen.md): Text säubern, Menge je Widget begrenzen.
// Reine Logik ohne Server; die Endpunkte stehen in modules/clients.
'use strict';

const LEVELS = ['debug', 'info', 'warn', 'error'];

// Eine Zeile ohne Steuerzeichen, höchstens maxChars Zeichen. Leer oder kein Text: null
function cleanMessage(message, maxChars) {
  if (typeof message !== 'string') return null;
  const text = message.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > maxChars ? `${text.slice(0, maxChars)} … (gekürzt)` : text;
}

// Höchstens perMinute Meldungen je Widget in einem festen Minutenfenster. firstDrop: erste verworfene Meldung im Fenster
function createRateLimit({ perMinute, maxKeys, now = Date.now }) {
  const windows = new Map();   // client -> { start, count }
  function take(client) {
    const t = now();
    let w = windows.get(client);
    if (!w || t - w.start >= 60000) {
      if (!w && windows.size >= maxKeys) {
        for (const [key, old] of windows) if (t - old.start >= 60000) windows.delete(key);
        if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);
      }
      w = { start: t, count: 0 };
      windows.set(client, w);
    }
    w.count += 1;
    if (w.count <= perMinute) return { ok: true };
    return { ok: false, firstDrop: w.count === perMinute + 1, retryAfterS: Math.ceil((w.start + 60000 - t) / 1000) };
  }
  return { take };
}

module.exports = { LEVELS, cleanMessage, createRateLimit };
