// Ereignisströme (Server-Sent Events): ein Lebenszeichen-Takt je Bereich statt je Verbindung (ADR 0027, Abschnitt 7; Issue #157,
// Schritt 4). Der Takt beginnt mit start() und endet mit stop(); stop() beendet auch die offenen Verbindungen, damit der Prozess
// danach von selbst enden kann. Genutzt von Intro-Topics, BdU-Chat, Chat-Brücke und dem Live-Log der Webkonsole.
'use strict';

// targets(): die Antwortobjekte der offenen Verbindungen (z. B. clients.map(c => c.res)); intervalMs: Abstand der Lebenszeichen
function createSsePinger({ targets, intervalMs, setTimer = setInterval, clearTimer = clearInterval }) {
  let timer = null;
  return {
    start() {
      if (timer) return;
      timer = setTimer(() => { for (const res of targets()) res.write(': ping\n\n'); }, intervalMs);
    },
    stop() {
      if (timer) { clearTimer(timer); timer = null; }
      for (const res of [...targets()]) res.end();   // Kopie: das Schließen nimmt die Verbindung aus der Liste
    },
    running: () => timer !== null,
  };
}

module.exports = { createSsePinger };
