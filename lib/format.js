// Formate für Ausgaben in Konsole und Chat, ohne Express und Twitch. Stand bis Issue #157 (Schritt 3) in server.js.
'use strict';

// Datum deutsch, z. B. 07.12.2026 (UBOAT, Whitelist, Stream-Kartei)
function formatDateDe(iso) {
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

module.exports = { formatDateDe };
