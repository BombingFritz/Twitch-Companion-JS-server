// Modul Stream-Deck-Übersicht (ADR 0020, docs/specs/stream-deck.md): GET /api/deck für das Stream-Deck-Plugin.
// Stand bis Issue #157 (Schritt 3) in server.js. Die Tasten selbst gehören zu ihren Bereichen (Intro-Topics: modules/topics);
// hier steht nur die Übersicht. Der Clip-Moment (POST /api/clip/mark, Fahrplan-Schritt 7) kommt hier dazu, wenn er gebaut ist.
// Erfolgreiche Abrufe sind still wie die Topics-Endpunkte; die Regel dafür steht in modules/topics (Testmodus „topics debug“).
'use strict';

const DECK_PATH = '/api/deck';
const DECK_SERVER_NAME = 'twitch-companion-js-server';
const LOCAL_ONLY = 'Nur für lokale Aufrufe über localhost oder 127.0.0.1';

// ctx: state (core/state.js: isEnabled('topics'), isLive()), isLocalWidgetRequest (core/http.js), version (Serverversion)
function createDeckModule(ctx) {
  function widgetRoutes(app) {
    app.get(DECK_PATH, (req, res) => {
      if (!ctx.isLocalWidgetRequest(req, DECK_PATH)) return res.status(403).json({ ok: false, error: LOCAL_ONLY });
      res.json({
        server: DECK_SERVER_NAME,
        version: ctx.version,
        actions: {
          topics: { enabled: Boolean(ctx.state.isEnabled('topics')) },   // ohne Modul topics: false
          clip: { enabled: false, stream_live: ctx.state.isLive() },     // folgt mit Fahrplan-Schritt 7
        },
      });
    });
  }

  return {
    name: 'deck',
    routes: { widget: widgetRoutes },
  };
}

module.exports = { createDeckModule, DECK_PATH };
