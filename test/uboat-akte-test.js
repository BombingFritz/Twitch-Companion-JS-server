// Stream-Kartei Stufe 1b (Issue #87, Spec docs/specs/stream-kartei.md „Akte, Boot und Karriere“):
// Lebenslauf, Orden, Leistungen, Boot, Karriere, Versenkungen aus einem erzeugten Spielstand (test/uboat-fixture.js).
// Kein Server, keine Netzwerkanfragen; eigenes Arbeitsverzeichnis.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const fx = require('./uboat-fixture');
const { parseSave, parseLocales } = require('../lib/uboat-save');
const { createUboatCrew } = require('../lib/uboat-crew');
const { buildUboatCrew } = require('../lib/stream-kartei');

let failed = 0;
function check(name, ok, detail) {
  if (ok) console.log(`OK   ${name}`);
  else { failed++; console.log(`FAIL ${name}${detail !== undefined ? ` – ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

function setup(dirName, saveOpts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${dirName}-`));
  const savesDir = path.join(root, 'UBOAT', 'Saves');
  fs.mkdirSync(savesDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'UBOAT', 'Data Sheets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'UBOAT', 'Data Sheets', 'UBOAT - Locales.dat'), fx.buildLocales(fx.DEFAULT_LOCALES));
  fs.writeFileSync(path.join(savesDir, 'Akte.save'), fx.buildSave(saveOpts));
  const logs = [];
  const crew = createUboatCrew({ savesDir, log: (level, msg) => logs.push(`${level} ${msg}`) });
  crew.reload();
  return { root, savesDir, crew, logs };
}

// --- Format: parseSave direkt ---
{
  const raw = fx.buildSave({ crew: fx.AKTE_CREW, career: fx.DEFAULT_CAREER });
  const res = parseSave(raw);
  const fritz = res.crew.find(c => c.name === 'Fritz Unsinkbar');
  const albatros = res.crew.find(c => c.name === 'Albatros');
  check('A1 Orden: eingebettet und als Verweis gelesen', JSON.stringify(fritz.decorationNames) === '["Iron Cross 2nd Class","U-boat War Badge"]'
    && JSON.stringify(albatros.decorationNames) === '["U-boat War Badge"]', { fritz: fritz.decorationNames, albatros: albatros.decorationNames });
  check('A2 Leistungen: 3 Stück mit Schlüssel, Argument und Ordensart', fritz.accomplishments.length === 3
    && fritz.accomplishments[0].key === 'UI/Accomplishments/Sunk Ship Freighter' && fritz.accomplishments[0].args[0] === 'Samythian'
    && fritz.accomplishments[0].awardType === 'Iron Cross' && fritz.accomplishments[0].points === 7, fritz.accomplishments);
  check('A3 Verschachteltes Argument: Verweis auf LocalizedString aufgelöst', fritz.accomplishments[1].args[1] && fritz.accomplishments[1].args[1].key === 'Entities/Freighter', fritz.accomplishments[1]);
  check('A4 Lebenslauf: Schlüssel und Name bei der Anwerbung', albatros.background && albatros.background.key === 'UI/RecruitmentUI/Backgrounds/Story 7'
    && albatros.background.args[0] === 'Hermann Herrmann', albatros.background);
  check('A5 Ohne Lebenslauf: null', fritz.background === null, fritz.background);
  const k = res.career;
  check('A6 Karriere trotz 33 Byte Präfix gelesen', k && k.startDate === '1941-08-01' && k.torpedoesFired === 12 && k.assignmentIndex === 2, k && { startDate: k.startDate, torpedoesFired: k.torpedoesFired });
  check('A7 DateTime-Struktur: Indienststellung', k && k.ships[0] && k.ships[0].commissioned === '1939-08-01', k && k.ships);
  check('A8 Versenkungen: 2, eine ohne Namen', k && k.sinkings.length === 2 && k.sinkings[0].name === 'Samythian' && k.sinkings[1].name === null, k && k.sinkings);
  check('A9 Ereignis mit Datum', k && k.events.length === 1 && k.events[0].date === '1941-08-08', k && k.events);
  const plain = parseSave(fx.buildSave({ crew: fx.DEFAULT_CREW }));
  check('A10 Spielstand ohne Karriere und ohne Akte: Crew wie bisher', plain.crew.length === 9 && plain.career === null
    && plain.crew.every(c => c.decorationNames.length === 0 && c.accomplishments.length === 0 && c.background === null), { career: plain.career, n: plain.crew.length });
}

// --- Deutsch und Ausgabe: uboat-crew + stream-kartei ---
{
  const { crew, logs, root } = setup('uboat-akte', { crew: fx.AKTE_CREW, career: fx.DEFAULT_CAREER });
  const st = crew.getState();
  const fritz = st.crew.find(m => m.name === 'Fritz Unsinkbar');
  const albatros = st.crew.find(m => m.name === 'Albatros');
  check('D1 Lebenslauf deutsch, heutiger Name statt Name bei der Anwerbung, ohne _x000D_', albatros.background === 'Albatros stammt aus Kiel und liest gern.', albatros.background);
  check('D2 Orden deutsch', JSON.stringify(fritz.decorationNames) === '["Eisernes Kreuz 2. Klasse","U-Boot-Kriegsabzeichen"]', fritz.decorationNames);
  check('D3 Leistungen deutsch mit Art', JSON.stringify(fritz.accomplishments) === JSON.stringify([
    { kind: 'Sunk Ship Freighter', text: 'Versenkung von Frachter "Samythian".' },
    { kind: 'Torpedo Course', text: 'Torpedo Ziellösung "Samythian" Frachter.' },
    { kind: 'Assignment Completed', text: 'Auftrag abgeschlossen.' },
  ]), fritz.accomplishments);
  const data = buildUboatCrew(st);
  check('D4 Boot: Typ deutsch ohne „(Player)“', JSON.stringify(data.boat) === JSON.stringify({ name: 'U-68', typeLabel: 'Typ IXC', commissioned: '1939-08-01', tonnageSunk: 15000, merchantShipsSunk: 2, warshipsSunk: 0, aircraftShotDown: 0 }), data.boat);
  const c = data.career;
  check('D5 Karriere: Meter gerundet, Stunden mit einer Stelle', c && c.farthestTorpedoHitM === 1555 && c.maximumDepthM === 204 && c.hoursUnderWater === 61.3
    && c.hoursAtSea === 100 && c.distanceTravelled === 4322 && c.fuelConsumedLitres === 9876 && c.currentPatrol === 2 && c.casualties === 0, c);
  check('D6 Gedenktafel: Hafen deutsch', JSON.stringify(data.plaques) === '[{"boat":"U-68","port":"Hafen von Brest"}]', data.plaques);
  check('D7 Versenkung: Art aus Leistungen, Ladung, Geleitzug, Ziel, Datum aus Ereignis', JSON.stringify(data.sinkings[0]) === JSON.stringify({
    name: 'Samythian', grt: 7783, kindLabel: 'Frachter', cargoLabel: 'Öl', convoy: 'Geleitzug 148', destination: 'Liverpool', patrol: 1, date: '1941-08-08', damagedOnly: false }), data.sinkings[0]);
  check('D8 Versenkung ohne Namen und ohne Ereignis: null-Felder, kein Geleitzug', JSON.stringify(data.sinkings[1]) === JSON.stringify({
    name: null, grt: null, kindLabel: null, cargoLabel: null, convoy: null, destination: null, patrol: 2, date: null, damagedOnly: false }), data.sinkings[1]);
  const crewOut = data.crew.find(m => m.name === 'Albatros');
  check('D9 crew.json: Akte je Figur', crewOut.background === 'Albatros stammt aus Kiel und liest gern.' && JSON.stringify(crewOut.decorationNames) === '["U-Boot-Kriegsabzeichen"]'
    && Array.isArray(crewOut.accomplishments) && crewOut.accomplishments.length === 0, crewOut);
  const fallen = data.fallen.find(m => m.name === 'Gefallener Gustav');
  check('D10 Ehrentafel: Akte-Felder vorhanden', fallen && fallen.background === null && Array.isArray(fallen.decorationNames) && Array.isArray(fallen.accomplishments), fallen);
  const json = JSON.stringify(data);
  check('D11 Name bei der Anwerbung erscheint nirgends', !json.includes('Hermann Herrmann'));
  check('D12 Keine englischen Schlüssel außer kind', !/UI\/Accomplishments|Items\/|Entities\//.test(json), json.match(/(UI\/Accomplishments|Items\/|Entities\/)[^"]*/g));
  const hidden = buildUboatCrew(st, { isHidden: m => m.name === 'Fritz Unsinkbar' });
  check('D13 !privat: Akte fehlt mit der Figur, Boot und Versenkungen bleiben', !JSON.stringify(hidden).includes('Eisernes Kreuz 2. Klasse')
    && !hidden.crew.some(m => m.name === 'Fritz Unsinkbar') && hidden.sinkings.length === 2 && hidden.boat && hidden.boat.name === 'U-68');
  check('D14 Keine Warnung beim Einlesen', !logs.some(l => l.startsWith('warn')), logs);
  const kormoran = st.crew.find(m => m.name === 'Kormoran');
  const albatrosOut = data.crew.find(m => m.name === 'Albatros');
  check('D15 Nicht aufgedeckter Charakterzug fehlt, Fähigkeit bleibt; aufgedeckter Zug bleibt', kormoran.traits.length === 0 && JSON.stringify(kormoran.skills) === '["Hart im Nehmen"]'
    && JSON.stringify(albatrosOut.traits) === '["Ängstlich"]', { traits: kormoran.traits, skills: kormoran.skills, albatros: albatrosOut.traits });
  check('D16 Soldbuch verrät den verborgenen Zug nicht', !/Ängstlich/.test(crew.formatAkte(kormoran)) && /Hart im Nehmen/.test(crew.formatAkte(kormoran)), crew.formatAkte(kormoran));
  fs.rmSync(root, { recursive: true, force: true });
}

// --- Schiffsart aus dem Bauplan (Issue #227) ---
{
  const kind = (category, className, embed = false) => ({ category, className, embed });
  const LIB = kind('Freighter', 'Liberty'), T2 = kind('Tanker', 'T2');
  // wie in der U-68-Kampagne: dasselbe Schiff in drei Feindfahrten, eine Versenkung ohne Namen, die meisten ohne Leistung der Crew
  const sinkings = [
    { name: 'SS A. J. Cassatt', group: 'Convoy #148', grt: 7177, patrol: 1, kind: LIB },
    { name: null, group: 'Convoy #148', grt: 0, patrol: 1, kind: kind('Destroyer', 'Tribal-Class') },
    { name: 'SS A. J. Cassatt', group: 'Convoy #250', grt: 7198, patrol: 2, kind: T2 },
    { name: 'Olynthus', group: 'Transport #8691', grt: 9777, patrol: 3, kind: kind('Tanker', 'Ol-Class', true) },
    { name: 'SS A. J. Cassatt', group: 'Convoy #452', grt: 7209, patrol: 3 },
    { name: 'Bear Paw', group: 'Convoy #452', grt: 10177, patrol: 3, kind: kind('Civilian Vessel', 'Passenger Ship') },
    { name: 'Samythian', group: 'Convoy #148', grt: 7783, patrol: 1 },
    { name: 'Gefallenen-Fund', group: 'Transport #1', grt: 900, patrol: 1 },
  ];
  // Leistungen: Kommandant zu „SS A. J. Cassatt“ (Frachter) und Samythian, ein Gefallener zu „Gefallenen-Fund“
  const crew = fx.AKTE_CREW.map(c => (c.name === 'Gefallener Gustav'
    ? { ...c, accomplishments: [{ key: 'UI/Accomplishments/Sunk Ship Freighter', args: ['Gefallenen-Fund'] }] }
    : c.name === 'Fritz Unsinkbar' ? { ...c, accomplishments: [...c.accomplishments, { key: 'UI/Accomplishments/Sunk Ship Freighter', args: ['SS A. J. Cassatt'] }] } : c));
  const career = { ...fx.DEFAULT_CAREER, assignmentIndex: 3, sinkings, events: [] };
  const raw = parseSave(fx.buildSave({ crew, career })).career.sinkings;
  check('S1 Art aus dem Bauplan: Verweis, geteilter Typ, eingebettet, ohne Bauplan null', JSON.stringify(raw.map(s => [s.category, s.className])) === JSON.stringify([
    ['Freighter', 'Liberty'], ['Destroyer', 'Tribal-Class'], ['Tanker', 'T2'], ['Tanker', 'Ol-Class'], [null, null], ['Civilian Vessel', 'Passenger Ship'], [null, null], [null, null]]), raw.map(s => [s.category, s.className]));
  const { crew: c, root } = setup('uboat-akte-art', { crew, career });
  const out = buildUboatCrew(c.getState()).sinkings.map(s => s.kindLabel);
  check('S2 kindLabel deutsch aus dem Bauplan, auch ohne Leistung und ohne Namen', out[0] === 'Frachter' && out[1] === 'Zerstörer' && out[3] === 'Tanker', out);
  check('S3 Gleicher Name in mehreren Feindfahrten: jede Versenkung mit eigener Art', out[2] === 'Tanker', out);
  check('S4 Ohne Bauplan, Name mehrfach versenkt: keine Art aus der Leistung (nicht eindeutig)', out[4] === null, out);
  check('S5 Ohne Bauplan, Name eindeutig: Art aus den Leistungen, auch eines Gefallenen', out[6] === 'Frachter' && out[7] === 'Frachter', out);
  check('S6 Kategorie ohne deutschen Spieltext: null statt englisch', out[5] === null, out);
  fs.rmSync(root, { recursive: true, force: true });
}

// --- Beschreibungen der Fähigkeiten und Charakterzüge (Issue #225) ---
{
  const loc = parseLocales(fx.buildLocales(fx.DEFAULT_LOCALES));
  check('B1 Beschreibung der Fähigkeit unter "<X> Description", nicht als eigene Fähigkeit', loc.skillDescriptions.get('Tough') === 'Er erhält einen zusätzlichen Gesundheitspunkt.'
    && !loc.skills.has('Tough Description') && loc.skills.get('Tough') === 'Hart im Nehmen', [...loc.skillDescriptions.keys()]);
  check('B2 Auszeichnungen der Spiel-Engine und _x000D_ entfernt, Leerzeichen nach schließendem Tag', loc.skillDescriptions.get('Sensitive Hearing') === 'Er hört besser.\n\n---\nBei Alarm: Weniger Lärm.',
    loc.skillDescriptions.get('Sensitive Hearing'));
  check('B3 Charakterzug: Name aus <b>…</b> wie bisher, Beschreibung dahinter', loc.traits.get('SeaWolf') === 'Seewolf' && loc.traitDescriptions.get('SeaWolf') === 'Ein echter Stoiker.'
    && loc.traitDescriptions.get('Weak') === 'Deutscher Text', [...loc.traitDescriptions]);
  const { savesDir, root } = setup('uboat-akte-beschreibung', { crew: fx.AKTE_CREW });
  // verborgene Fähigkeiten wie im Modul (UBOAT_HIDDEN_SKILLS)
  const crew = createUboatCrew({ savesDir, hiddenSkills: ['Authority', 'Skipper'], log: () => {} });
  crew.reload();
  const data = buildUboatCrew(crew.getState());
  check('B4 crew.json: Beschreibungen der vorkommenden Fähigkeiten, Schlüssel wie in skills; ohne Text kein Eintrag; Klasse und verborgene Fähigkeit fehlen',
    JSON.stringify(data.skillDescriptions) === JSON.stringify({ 'Gutes Gehör': 'Er hört besser.\n\n---\nBei Alarm: Weniger Lärm.', 'Hart im Nehmen': 'Er erhält einen zusätzlichen Gesundheitspunkt.' }), data.skillDescriptions);
  check('B5 Charakterzüge: nur aufgedeckte, auch aus der Ehrentafel (Seewolf), verborgene nicht', JSON.stringify(data.traitDescriptions) === JSON.stringify({
    'Gesundheitsprobleme': 'Deutscher Text', 'Ängstlich': 'Kann in Panik geraten.', 'Seewolf': 'Ein echter Stoiker.' }), data.traitDescriptions);
  const hidden = buildUboatCrew(crew.getState(), { isHidden: m => m.name === 'Kormoran' || m.name === 'Albatros' });
  check('B6 !privat: Beschreibung fehlt, wenn nur ausgeblendete Figuren sie hatten', !('Gutes Gehör' in hidden.skillDescriptions) && !('Hart im Nehmen' in hidden.skillDescriptions)
    && !('Ängstlich' in hidden.traitDescriptions), [hidden.skillDescriptions, hidden.traitDescriptions]);
  fs.rmSync(path.join(root, 'UBOAT', 'Data Sheets', 'UBOAT - Locales.dat'));
  crew.reload();
  const none = buildUboatCrew(crew.getState());
  check('B7 Ohne Spieltexte: beide Felder null', none.skillDescriptions === null && none.traitDescriptions === null, [none.skillDescriptions, none.traitDescriptions]);
  fs.rmSync(root, { recursive: true, force: true });
}

// --- Ohne Karriere: leere Listen, null ---
{
  const { crew, root } = setup('uboat-akte-ohne', { crew: fx.DEFAULT_CREW });
  const data = buildUboatCrew(crew.getState());
  check('O1 Ohne Karriere: boat/career null, plaques/sinkings leer', data.boat === null && data.career === null && data.plaques.length === 0 && data.sinkings.length === 0,
    { boat: data.boat, career: data.career });
  check('O2 Ohne Akte: Felder leer, Anzahl der Orden bleibt', data.crew.every(m => m.background === null && m.decorationNames.length === 0 && m.accomplishments.length === 0)
    && data.crew.find(m => m.name === 'Fritz Unsinkbar').decorations === 4);
  fs.rmSync(root, { recursive: true, force: true });
}

// --- Aktive Mods im Kopf des Spielstands (Nutzer, 24.11.2026) ---
{
  const res = parseSave(fx.buildSave({ crew: fx.DEFAULT_CREW, mods: fx.DEFAULT_MODS }));
  check('M1 Mods gelesen: IDs und Namen paarweise, Reihenfolge wie im Spielstand', JSON.stringify(res.mods) === JSON.stringify(fx.DEFAULT_MODS), res.mods);
  check('M2 Crew unverändert neben der Mod-Liste', res.crew.length === 9, res.crew.length);
  check('M3 Ohne Liste (ältere Spielstände): null', parseSave(fx.buildSave({ crew: fx.DEFAULT_CREW })).mods === null);
  // kaputte oder fremde Listen: lieber keine Mods als falsche
  const strList = list => { const items = list.map(s => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length]), b]); }); const body = Buffer.concat([Buffer.alloc(4), ...items]); body.writeInt32LE(list.length, 0); const head = Buffer.alloc(4); head.writeInt32LE(body.length); return Buffer.concat([head, body]); };
  const raw = (ids, names) => Buffer.concat([Buffer.from([0, 0, 0, 0]), strList(ids), strList(names)]);
  const readAll = modsRaw => parseSave(fx.buildSave({ crew: fx.DEFAULT_CREW, modsRaw }));
  const read = modsRaw => readAll(modsRaw).mods;
  check('M4a Gegenprobe: dieselbe Bauart mit gültiger Liste wird gelesen', JSON.stringify(read(raw(['uboat', 'steam:1'], ['uboat', 'Das Book']))) === '[{"id":"uboat","name":"uboat"},{"id":"steam:1","name":"Das Book"}]');
  check('M4 Ungleich lange Listen: null', read(raw(['uboat', 'steam:1'], ['uboat'])) === null);
  check('M5 Ohne das Spiel selbst ("uboat"): null', read(raw(['steam:1'], ['Das Book'])) === null);
  // Früherer Fehler (Issue #215): Eine einzige lokale Mod mit eigenem Namen verwarf die ganze Liste
  const local = parseSave(fx.buildSave({ crew: fx.DEFAULT_CREW, mods: fx.LOCAL_MODS }));
  check('M6 Lokale Mods, deren Name nicht die ID ist: Liste bleibt', JSON.stringify(local.mods) === JSON.stringify(fx.LOCAL_MODS) && local.modsProblem === null, local);
  check('M6b Namen gegen die IDs verschoben ("uboat" heißt anders): null', read(raw(['uboat', 'Uboat-Smutje'], ['Uboat-Smutje', 'uboat'])) === null);
  check('M6c ID doppelt: null', read(raw(['uboat', 'steam:1', 'steam:1'], ['uboat', 'A', 'B'])) === null);
  const broken = raw(['uboat', 'steam:1'], ['uboat', 'Das Book']); broken.writeInt32LE(99, 4);   // Byteangabe der ID-Liste falsch
  check('M7 Falsche Längenangabe: null', read(broken) === null);
  const problems = [raw(['uboat', 'steam:1'], ['uboat']), raw(['uboat', 'x'], ['x', 'uboat']), raw(['uboat', 'a', 'a'], ['uboat', 'A', 'B']), raw(['uboat', 'steam:1'], ['uboat', 'Das\nBook']), broken].map(x => readAll(x).modsProblem);
  check('M7b Der Grund wird genannt', JSON.stringify(problems) === JSON.stringify(['2 IDs, aber 1 Namen', 'IDs und Namen sind gegeneinander verschoben', 'IDs kommen mehrfach vor',
    '2 IDs gelesen, Namen dahinter nicht lesbar', '2 IDs gelesen, Namen dahinter nicht lesbar']), problems);
  const { crew, root } = setup('uboat-akte-mods', { crew: fx.DEFAULT_CREW, mods: fx.DEFAULT_MODS });
  const data = buildUboatCrew(crew.getState());
  check('M8 crew.json: Art und Workshop-Nummer je Mod', JSON.stringify(data.mods.map(m => [m.id, m.kind, m.workshopId])) === JSON.stringify([
    ['custom-music', 'other', null], ['uboat', 'game', null], ['uboat.dlc.type-ix', 'dlc', null], ['Uboat-Smutje', 'other', null],
    ['steam:3419126557', 'workshop', '3419126557'], ['steam:3768412570', 'workshop', '3768412570']]) && data.mods[5].name === '[2026.1] Type IX Flooding Fix', data.mods);
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} FEHLER` : '\nAlle Prüfungen bestanden');
process.exit(failed ? 1 : 0);
