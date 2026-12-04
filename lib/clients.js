// Verbraucher (Widgets, Plugins, Mod) mit Name und Version: Angabe prüfen, Meldungen merken, Lichter berechnen.
// Spec: docs/specs/verbraucher-kennung.md. Reine Logik ohne Server; die Anfragen liefert modules/clients.
'use strict';

const CLIENT_PATTERN = /^[a-z0-9_-]{1,32}$/;          // auch für client an der Chat-Brücke (lib/chat-bridge.js, lib/consumer-polls.js)
const VERSION_PATTERN = /^[0-9A-Za-z.+-]{1,32}$/;

// Empfohlene Namen aus der Spec. continuous: nutzt den Server laufend (regelmäßige Abfrage oder offener Strom), Stille fällt also auf
const KNOWN_CLIENTS = [
  { client: 'spargelpoll', name: 'SpargelPoll', continuous: true },
  { client: 'wetten', name: 'Wetten-Widget', continuous: true },
  { client: 'coinflip', name: 'CoinFlip', continuous: true },
  { client: 'checktalk', name: 'CheckTalk', continuous: true },
  { client: 'enigma', name: 'Enigma', continuous: true },
  { client: 'rimworld', name: 'RimWorld-Mod', continuous: true },
  { client: 'streamdeck', name: 'Stream-Deck-Plugin', continuous: false },
];
const knownClient = client => KNOWN_CLIENTS.find(k => k.client === client);

const valid = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : null);

// Angabe aus den Abfrageparametern; ungültige Werte zählen wie keine Angabe. Ohne Namen gilt auch die Version nicht.
function identify(query) {
  const client = valid(query && query.client, CLIENT_PATTERN);
  return { client, version: client && valid(query.client_version, VERSION_PATTERN) };
}

// Für das HTTP-Protokoll: ungültige Angaben in der URL durch „…“ ersetzen
function maskInvalid(url) {
  return url.replace(/([?&](client|client_version)=)([^&]*)/g, (all, start, key, raw) => {
    let value = null;
    try { value = decodeURIComponent(raw.replace(/\+/g, ' ')); } catch { /* keine gültige URL-Kodierung */ }
    return valid(value, key === 'client' ? CLIENT_PATTERN : VERSION_PATTERN) === null ? `${start}…` : all;
  });
}

// Art der Herkunft, ohne die Adresse selbst
function originKind(origin) {
  if (origin === undefined) return 'none';
  return origin === 'null' ? 'null' : 'listed';
}

// Pfade, die Verbraucher aufrufen; die Webkonsole und der Login gehören nicht dazu
function isClientPath(path) {
  const p = String(path).toLowerCase().replace(/\/+$/, '');
  if (p === '/api/admin' || p.startsWith('/api/admin/')) return false;
  return p === '/token' || p === '/status' || p.startsWith('/api/');
}

// maxEntries: so viele Paare aus Name und Version merkt sich der Server; silentMs: so lange Stille, bis ein laufend verbundenes
// Widget gelb wird; now: Uhr (für Tests)
function createClients({ maxEntries, silentMs, now = Date.now }) {
  const entries = new Map();   // '<client>/<version>' bzw. '?<herkunft>' -> Eintrag
  const openStreams = entry => [...entry.open].filter(isStream => isStream()).length;

  // Voll: erst Namen außerhalb der Liste, dann die am längsten nicht gesehenen. Offene Ströme bleiben, solange es geht.
  function evict() {
    const rank = e => [openStreams(e) ? 1 : 0, knownClient(e.client) ? 1 : 0, e.lastSeen];
    const [key] = [...entries].sort(([, a], [, b]) => {
      const x = rank(a), y = rank(b);
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    })[0];
    entries.delete(key);
  }

  // Eine Anfrage merken. isStream(): true, sobald die Antwort ein Ereignisstrom ist.
  // Ergebnis: first (Paar zum ersten Mal gesehen) und done(), aufzurufen, wenn die Verbindung endet.
  function request({ client, version, origin }, isStream = () => false) {
    const key = client ? `${client}/${version || ''}` : `?${origin}`;
    let entry = entries.get(key);
    const first = !entry;
    if (first) {
      if (entries.size >= maxEntries) evict();
      entry = { client, version, origin, firstSeen: now(), lastSeen: now(), open: new Set() };
      entries.set(key, entry);
    }
    entry.lastSeen = now();
    entry.origin = origin;
    entry.open.add(isStream);
    return {
      first,
      done() {
        if (isStream()) entry.lastSeen = now();   // die Stille beginnt mit dem Ende des Stroms
        entry.open.delete(isStream);
      },
    };
  }

  function widget({ client, name, continuous }) {
    const own = [...entries.values()].filter(e => e.client === client).sort((a, b) => b.lastSeen - a.lastSeen);
    if (!own.length) return { client, name, level: 'off', version: null, last_seen: null, open_streams: 0 };
    const open = own.reduce((sum, e) => sum + openStreams(e), 0);
    const silent = continuous && !open && now() - own[0].lastSeen >= silentMs;
    return { client, name, level: silent ? 'warn' : 'ok', version: own[0].version, last_seen: new Date(own[0].lastSeen).toISOString(), open_streams: open };
  }

  function overview() {
    const others = [...new Set([...entries.values()].map(e => e.client))].filter(c => c && !knownClient(c));
    return {
      widgets: [...KNOWN_CLIENTS, ...others.map(client => ({ client, name: client, continuous: false }))].map(widget),
      entries: [...entries.values()].map(e => ({
        client: e.client,
        version: e.version,
        origin: e.origin,
        first_seen: new Date(e.firstSeen).toISOString(),
        last_seen: new Date(e.lastSeen).toISOString(),
        open_streams: openStreams(e),
      })),
    };
  }

  return { request, overview };
}

module.exports = { CLIENT_PATTERN, KNOWN_CLIENTS, knownClient, identify, maskInvalid, originKind, isClientPath, createClients };
