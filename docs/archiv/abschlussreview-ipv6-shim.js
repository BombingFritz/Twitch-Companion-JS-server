// Abschlussreview ADR 0027. Nutzung: NODE_OPTIONS="--require <pfad>/abschlussreview-ipv6-shim.js" npm test
// Nur für diese Prüfumgebung ohne IPv6: listen auf ::1 bindet stattdessen 127.0.0.1 auf einem freien Port.
const net = require('net');
const orig = net.Server.prototype.listen;
net.Server.prototype.listen = function (...a) {
  if (a[1] === '::1') { a[0] = 0; a[1] = '127.0.0.1'; }
  return orig.apply(this, a);
};
