// Ereignisströme (Server-Sent Events): ein Lebenszeichen-Takt je Bereich statt je Verbindung (ADR 0027, Abschnitt 7; Issue #157,
// Schritt 4). Der Takt beginnt mit start() und endet mit stop(); stop() beendet auch die offenen Verbindungen, damit der Prozess
// danach von selbst enden kann. Genutzt von Intro-Topics, BdU-Chat, Chat-Brücke und dem Live-Log der Webkonsole.
'use strict';

// Schreibt nur auf eine noch offene Verbindung. Zwischen res.end() und dem Schließen steht eine Verbindung noch in der Liste ihres
// Bereichs; ein write() dort meldet „write after end“ als 'error'-Ereignis, das den Prozess beendet. Früherer Fehler (10.12.2026):
// Beim Neustart aus der Webkonsole schrieb das HTTP-Protokoll seine Zeile an das eben beendete Live-Log, Exit 1 statt 75.
function writeSse(res, text) {
  if (!res || res.writableEnded || res.destroyed) return false;
  res.write(text);
  return true;
}

// targets(): die Antwortobjekte der offenen Verbindungen (z. B. clients.map(c => c.res)); intervalMs: Abstand der Lebenszeichen
function createSsePinger({ targets, intervalMs, setTimer = setInterval, clearTimer = clearInterval }) {
  let timer = null;
  return {
    start() {
      if (timer) return;
      timer = setTimer(() => { for (const res of targets()) writeSse(res, ': ping\n\n'); }, intervalMs);
    },
    stop() {
      if (timer) { clearTimer(timer); timer = null; }
      for (const res of [...targets()]) res.end();   // Kopie: das Schließen nimmt die Verbindung aus der Liste
    },
    running: () => timer !== null,
  };
}

module.exports = { createSsePinger, writeSse };
