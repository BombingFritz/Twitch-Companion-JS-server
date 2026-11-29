// Reine Logik: „schon kürzlich ausgelöst?“ je Schlüssel, z. B. Effekte je Zuschauer oder Abklingzeit eines Chat-Befehls.
// map: Map key -> Zeitstempel (ms); wird beim Aufruf von abgelaufenen Einträgen befreit.
'use strict';

function pruneOldEntries(map, maxAgeMs) {
  const cutoff = Date.now() - maxAgeMs;
  for (const [key, ts] of map) {
    if (ts < cutoff) map.delete(key);
  }
}

// Liefert true, wenn für diesen Schlüssel innerhalb des Zeitfensters schon etwas ausgelöst wurde; sonst merkt sie
// den Zeitpunkt und liefert false. Ohne Schlüssel (z. B. anonym) wird nie entdoppelt.
function wasRecentlyTriggered(map, key, windowMs) {
  if (!key) return false;
  pruneOldEntries(map, windowMs);
  const last = map.get(key);
  if (last && Date.now() - last < windowMs) return true;
  map.set(key, Date.now());
  return false;
}

module.exports = { pruneOldEntries, wasRecentlyTriggered };
