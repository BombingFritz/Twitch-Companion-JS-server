// Stream-Kartei Stufe 1c (Spec docs/specs/stream-kartei.md „Feindfahrten je Person und gesicherter Lebenslauf“):
// Verlauf je Kampagne aus erzeugten Spielständen (test/uboat-fixture.js). Kein Server, eigenes Arbeitsverzeichnis.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const fx = require('./uboat-fixture');
const { parseSave } = require('../lib/uboat-save');
const H = require('../lib/uboat-history');
const { createUboatCrew } = require('../lib/uboat-crew');
const { buildUboatCrew } = require('../lib/stream-kartei');

let failed = 0;
function check(name, ok, detail) {
  if (ok) console.log(`OK   ${name}`);
  else { failed++; console.log(`FAIL ${name}${detail !== undefined ? ` – ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const BG = { key: 'UI/RecruitmentUI/Backgrounds/Story 7', args: ['Hermann Herrmann'] };
// Crew in drei Lagen: Albatros erst in Reserve mit Lebenslauf, später an Bord ohne (das Spiel löscht ihn)
const crewAt = ({ albatrosOnBoard, albatrosBackground }) => fx.DEFAULT_CREW.map(c => (c.name === 'Albatros'
  ? { ...c, status: albatrosOnBoard ? 1 : 0, background: albatrosBackground ? BG : undefined }
  : c));
const career = (patrol, patrolStart, lastDock) => ({ ...fx.DEFAULT_CAREER, assignmentIndex: patrol, patrolStart, lastDock });

const saves = {
  p1See: fx.buildSave({ crew: crewAt({ albatrosOnBoard: false, albatrosBackground: true }), career: career(1, '1941-08-05') }),
  p1Hafen: fx.buildSave({ crew: crewAt({ albatrosOnBoard: true, albatrosBackground: true }), career: career(1, '1941-08-05', '1941-08-19') }),
  p2See: fx.buildSave({ crew: crewAt({ albatrosOnBoard: true, albatrosBackground: false }), career: career(2, '1941-08-21') }),
  fremd: fx.buildSave({ crew: crewAt({ albatrosOnBoard: true, albatrosBackground: false }), career: { ...career(5, '1942-01-10'), scenario: 'U-96', startDate: '1941-01-09' } }),
};

// --- Leser: Fahrtstart und "auf See" ---
{
  const k1 = parseSave(saves.p1See).career, kH = parseSave(saves.p1Hafen).career;
  check('L1 Fahrtstart gelesen, auf See (angelegt am Starttag)', k1.patrolStart === '1941-08-05' && k1.atSea === true, { patrolStart: k1.patrolStart, atSea: k1.atSea });
  check('L2 Im Hafen nach der Rückkehr: nicht auf See', kH.atSea === false, kH.atSea);
  check('L3 Kampagne: Szenario und Startdatum', H.campaignKey(k1) === 'U-68|1941-08-01', H.campaignKey(k1));
}

// --- Verlauf: observe ---
{
  const h = H.emptyHistory();
  const key = 'U-68|1941-08-01';
  check('V1 Erster Spielstand ändert den Verlauf', H.observe(h, parseSave(saves.p1See)) === true);
  check('V2 Gleicher Spielstand noch einmal: keine Änderung (kein Schreiben)', H.observe(h, parseSave(saves.p1See)) === false);
  const fritz1 = H.figureOf(h, key, 'Fritz Unsinkbar'), alp1 = H.figureOf(h, key, 'Albatros');
  check('V3 An Bord auf See: Feindfahrt 1 gezählt; in Reserve: nicht', fritz1.patrols === 1 && alp1.patrols === 0, { fritz1, alp1 });
  check('V4 Lebenslauf gesichert', alp1.background && alp1.background.key === BG.key && alp1.background.args[0] === 'Hermann Herrmann', alp1);
  H.observe(h, parseSave(saves.p1Hafen));
  check('V5 Im Hafen an Bord: zählt nicht', H.figureOf(h, key, 'Albatros').patrols === 0, H.figureOf(h, key, 'Albatros'));
  H.observe(h, parseSave(saves.p2See));
  const alp2 = H.figureOf(h, key, 'Albatros');
  check('V6 Feindfahrt 2 an Bord gezählt; gesicherter Lebenslauf bleibt, obwohl das Spiel ihn gelöscht hat', alp2.patrols === 1 && alp2.background && alp2.background.key === BG.key, alp2);
  check('V7 Feindfahrten der Kampagne mit Startdatum', JSON.stringify(h.campaigns[key].patrols) === '{"1":"1941-08-05","2":"1941-08-21"}', h.campaigns[key].patrols);
  check('V8 Gefallene zählen nicht', H.figureOf(h, key, 'Gefallener Gustav').patrols === 0);
  H.observe(h, parseSave(saves.fremd));
  check('V9 Andere Kampagne getrennt', H.figureOf(h, key, 'Fritz Unsinkbar').patrols === 2 && H.figureOf(h, 'U-96|1941-01-09', 'Fritz Unsinkbar').patrols === 1,
    { u68: H.figureOf(h, key, 'Fritz Unsinkbar'), u96: H.figureOf(h, 'U-96|1941-01-09', 'Fritz Unsinkbar') });
  check('V10 Ohne Verlauf der Kampagne: null', H.figureOf(h, 'U-1|1939-09-01', 'Fritz Unsinkbar').patrols === null);
  const round = H.normalize(JSON.parse(JSON.stringify(h)));
  check('V11 Speichern und Laden ergeben denselben Verlauf', JSON.stringify(round) === JSON.stringify(h));
  check('V12 Defekte Datei: leerer Verlauf', JSON.stringify(H.normalize({ campaigns: 'kaputt' })) === JSON.stringify(H.emptyHistory()) && JSON.stringify(H.normalize(null)) === JSON.stringify(H.emptyHistory()));
}

// --- Vorschau beim Nachlesen ---
{
  const h = H.emptyHistory();
  H.observe(h, parseSave(saves.p2See));
  const before = JSON.stringify(h);
  const pv = H.preview(h, [parseSave(saves.p1See), parseSave(saves.p1Hafen)]);
  check('P1 Vorschau ändert den Verlauf nicht', JSON.stringify(h) === before);
  const fritz = pv.diff.find(d => d.name === 'Fritz Unsinkbar'), alp = pv.diff.find(d => d.name === 'Albatros');
  check('P2 Vorschau: Feindfahrt 1 neu für Fritz, Lebenslauf neu für Albatros', fritz && JSON.stringify(fritz.newPatrols) === '[1]' && JSON.stringify(fritz.patrols) === '[1,2]'
    && alp && alp.newBackground === true && alp.newPatrols.length === 0, { fritz, alp });
  check('P3 Nichts Neues: leere Liste', H.preview(pv.history, [parseSave(saves.p1See)]).diff.length === 0);
}

// --- Umbenennungen (beobachtet in der U-68-Kampagne: Erich Vossmann -> Albatros, früheres Albatros -> F4xi, Bilge Matrose -> Offizier -> Bilge4) ---
{
  const key = 'U-68|1941-08-01';
  const vossmann = { name: 'Erich Vossmann', type: 1, cls: 'Radioman', born: '1913-04-02', statuses: ['AnxiousPersonality', 'Officer', 'Radioman', 'Spanish Speaker'] };
  const altAlbatros = { name: 'Albatros', type: 0, born: '1887-06-01', status: 0, statuses: ['SeaWolf', 'Sailor', 'Merchant'], background: BG };
  const bilge = { name: 'Bilge', type: 0, born: '1910-12-24', statuses: ['SeaWolf', 'Sailor', 'Merchant'] };
  const fritz = { name: 'Fritz Unsinkbar', type: 2, cls: 'Leader', born: '1910-05-01', statuses: ['Skipper', 'Leader'] };
  const s1 = fx.buildSave({ crew: [fritz, vossmann, altAlbatros, bilge], career: career(1, '1941-08-05') });
  // Fahrt 2: Bilge ist Offizier geworden (neue Fähigkeiten)
  const bilgeOff = { ...bilge, type: 1, cls: 'Leader', statuses: ['SeaWolf', 'Merchant', 'Officer', 'Leader'] };
  const s2 = fx.buildSave({ crew: [fritz, vossmann, altAlbatros, bilgeOff], career: career(2, '1941-08-21') });
  // Fahrt 3: Umbenennungen mit weitergegebenem Namen; Vossmann hat eine Fähigkeit dazubekommen
  const s3 = fx.buildSave({ crew: [fritz, { ...vossmann, name: 'Albatros', statuses: [...vossmann.statuses, 'Propeller Recognition'] },
    { ...altAlbatros, name: 'F4xi', background: undefined }, { ...bilgeOff, name: 'Bilge4' }], career: career(3, '1941-10-21') });
  const h = H.emptyHistory();
  for (const s of [s1, s2, s3]) H.observe(h, parseSave(s));
  const camp = h.campaigns[key];
  const byName = n => camp.persons.find(p => p.name === n);
  check('R1 Umbenennung erkannt, Fahrten bleiben: Albatros (früher Erich Vossmann) 3 Fahrten', byName('Albatros') && JSON.stringify(byName('Albatros').names) === '["Erich Vossmann","Albatros"]'
    && JSON.stringify(byName('Albatros').patrols) === '[1,2,3]', byName('Albatros'));
  check('R2 Weitergegebener Name: früheres Albatros heißt F4xi, Lebenslauf geht mit', byName('F4xi') && JSON.stringify(byName('F4xi').names) === '["Albatros","F4xi"]'
    && byName('F4xi').background && byName('F4xi').background.key === BG.key && byName('F4xi').patrols.length === 0, byName('F4xi'));
  check('R3 Matrose wird Offizier, dann umbenannt: eine Person', byName('Bilge4') && JSON.stringify(byName('Bilge4').names) === '["Bilge","Bilge4"]'
    && JSON.stringify(byName('Bilge4').patrols) === '[1,2,3]' && camp.persons.length === 4, camp.persons.map(p => p.names.join('>')));
  check('R4 figureOf über heutigen Namen', H.figureOf(h, key, 'Albatros').patrols === 3 && H.figureOf(h, key, 'F4xi').background !== null);
  // Reihenfolge beim Nachlesen: Der neueste Stand ist schon im Verlauf (Serverstart), danach kommen die älteren
  const late = H.emptyHistory();
  H.observe(late, parseSave(s3));
  const pv = H.preview(late, [s1, s2, s3].map(s => parseSave(s)));
  const lc = pv.history.campaigns[key];
  check('R5 Nachlesen baut die Kampagne in zeitlicher Reihenfolge neu auf: Ketten bleiben verbunden', lc.persons.length === 4
    && JSON.stringify(lc.persons.find(p => p.name === 'Albatros').names) === '["Erich Vossmann","Albatros"]' && lc.persons.find(p => p.name === 'Bilge4').patrols.length === 3,
    lc.persons.map(p => `${p.names.join('>')}[${p.patrols}]`));
  const alpDiff = pv.diff.find(d => d.name === 'Albatros');
  check('R6 Vorschau nennt frühere Namen und neue Fahrten', alpDiff && JSON.stringify(alpDiff.names) === '["Erich Vossmann","Albatros"]' && JSON.stringify(alpDiff.newPatrols) === '[1,2]', alpDiff);
  // Was nur der alte Verlauf kennt (Spielstand gelöscht), bleibt beim Nachlesen
  const known = H.emptyHistory();
  H.observe(known, parseSave(s1));
  const pv2 = H.preview(known, [parseSave(s3)]);
  const p2 = pv2.history.campaigns[key].persons;
  const alp2 = p2.find(p => p.name === 'Albatros');
  check('R7 Nachlesen ohne die alten Dateien: Verlauf bleibt, umbenannte Person wird verbunden', alp2 && JSON.stringify(alp2.names) === '["Erich Vossmann","Albatros"]'
    && JSON.stringify(alp2.patrols) === '[1,3]' && p2.find(p => p.name === 'F4xi').background !== null && !p2.some(p => p.name === 'Erich Vossmann'),
    p2.map(p => `${p.names.join('>')}[${p.patrols}]`));
  // Beförderung und Umbenennung ohne Zwischenstand: Geburtszeitpunkt und Charakterzug (Seewolf) bleiben -> eine Person
  check('R8 Beförderung und Umbenennung ohne Zwischenstand: über den Charakterzug verbunden', p2.length === 4
    && JSON.stringify(p2.find(p => p.name === 'Bilge4').names) === '["Bilge","Bilge4"]', p2.map(p => p.names.join('>')));
}

// --- Feste Merkmale entscheiden (Nutzer, 22.11.2026): Charakterzug vor Typ vor Fähigkeiten ---
{
  const key = 'U-68|1941-08-01';
  // Zwei Matrosen mit gleichem Geburtszeitpunkt; beide werden umbenannt
  const a = { name: 'Anton', type: 0, born: '1912-03-03', statuses: ['SeaWolf', 'Sailor', 'Tough'] };
  const b = { name: 'Bruno', type: 0, born: '1912-03-03', statuses: ['AnxiousPersonality', 'Sailor', 'Tough', 'Runner', 'DiverSkill', 'Merchant'] };
  const s1 = fx.buildSave({ crew: [a, b], career: career(1, '1941-08-05') });
  // Bruno verlässt das Boot; Anton heißt jetzt Antje und hat Fähigkeiten dazubekommen, die eher zu Bruno passen
  // (Ähnlichkeit aller Eigenschaften: zu Bruno 0,71, zu Anton 0,5). Der gleiche Charakterzug (Seewolf) entscheidet.
  const s2 = fx.buildSave({ crew: [{ ...a, name: 'Antje', statuses: ['SeaWolf', 'Sailor', 'Tough', 'Runner', 'DiverSkill', 'Merchant'] }], career: career(2, '1941-08-21') });
  const h = H.emptyHistory();
  H.observe(h, parseSave(s1)); H.observe(h, parseSave(s2));
  const ps = h.campaigns[key].persons;
  check('M1 Charakterzug schlägt Fähigkeiten: Anton -> Antje, nicht Bruno', ps.length === 2
    && JSON.stringify(ps.find(p => p.name === 'Antje').names) === '["Anton","Antje"]' && ps.some(p => JSON.stringify(p.names) === '["Bruno"]'),
    ps.map(p => p.names.join('>')));
  // Anderer Geburtszeitpunkt: nie dieselbe Person, auch bei gleichen Eigenschaften
  const s3 = fx.buildSave({ crew: [{ ...a, name: 'Fremder', born: '1915-01-01' }], career: career(2, '1941-08-21') });
  H.observe(h, parseSave(s3));
  check('M2 Anderer Geburtszeitpunkt: neue Person', h.campaigns[key].persons.length === 3 && h.campaigns[key].persons.some(p => JSON.stringify(p.names) === '["Fremder"]'));
  // Übergang: Datei der ersten Fassung (figures nach Namen) wird übernommen
  const old = H.normalize({ version: 1, campaigns: { [key]: { patrols: { 1: '1941-08-05' }, figures: { Anton: { background: BG, patrols: [1] } } } } });
  H.observe(old, parseSave(s1));
  const anton = old.campaigns[key].persons.find(p => p.name === 'Anton');
  check('M3 Erste Fassung (figures) übernommen, Geburtszeitpunkt ergänzt, Fahrten und Lebenslauf bleiben', anton && anton.birth && JSON.stringify(anton.patrols) === '[1]'
    && anton.background && anton.background.key === BG.key && old.campaigns[key].persons.length === 2, old.campaigns[key].persons);
}

// --- Mod-Liste je Kampagne (Issue #215) ---
{
  const key = 'U-68|1941-08-01', other = 'U-96|1941-01-09';
  const T1 = Date.parse('2026-12-14T20:00:00Z'), T2 = Date.parse('2026-12-15T20:00:00Z');
  const h = H.emptyHistory();
  check('K1 Ohne Kampagne im Verlauf: nichts gemerkt', H.rememberMods(h, key, fx.DEFAULT_MODS, T1) === false && H.keptMods(h, key) === null && H.keptMods(h, null) === null);
  H.observe(h, parseSave(saves.p1See)); H.observe(h, parseSave(saves.fremd));
  check('K2 Neue Liste zählt als Änderung, die gleiche aus einem neueren Spielstand nicht (kein Schreiben), die Zeit rückt vor',
    H.rememberMods(h, key, fx.DEFAULT_MODS, T1) === true && H.rememberMods(h, key, fx.DEFAULT_MODS, T2) === false && H.keptMods(h, key).savedAt === T2, H.keptMods(h, key));
  check('K3 Älterer Spielstand ersetzt keine neuere Liste', H.rememberMods(h, key, fx.LOCAL_MODS, T1) === false && H.keptMods(h, key).list.length === fx.DEFAULT_MODS.length);
  check('K4 Nur für dieselbe Kampagne', H.keptMods(h, other) === null);
  check('K5 Speichern und Laden, Beobachten und Nachlesen behalten die Liste', JSON.stringify(H.normalize(JSON.parse(JSON.stringify(h)))) === JSON.stringify(h)
    && JSON.stringify(H.keptMods(H.preview(h, [parseSave(saves.p2See)]).history, key)) === JSON.stringify(H.keptMods(h, key)));
  const bad = m => H.keptMods(H.normalize({ campaigns: { [key]: { persons: [], mods: m } } }), key);
  check('K6 Defekter Eintrag: keine Liste', [null, 'x', { savedAt: 'x', list: fx.DEFAULT_MODS }, { savedAt: '2026-12-14T20:00:00Z', list: [] }, { savedAt: '2026-12-14T20:00:00Z', list: [{ id: 1 }] }].every(m => bad(m) === null));
}

// --- Crew mit Verlauf: Ausgabe, Nachlesen über den Ordner ---
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uboat-verlauf-'));
  const savesDir = path.join(root, 'UBOAT', 'Saves');
  fs.mkdirSync(savesDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'UBOAT', 'Data Sheets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'UBOAT', 'Data Sheets', 'UBOAT - Locales.dat'), fx.buildLocales(fx.DEFAULT_LOCALES));
  const put = (name, buf, minutesAgo) => { const f = path.join(savesDir, name); fs.writeFileSync(f, buf); const t = new Date(Date.now() - minutesAgo * 60000); fs.utimesSync(f, t, t); };
  put('Alt.save', saves.p1See, 30);
  put('Fremd.save', saves.fremd, 20);
  put('Neu.save', saves.p2See, 1);
  let hist = H.emptyHistory(), writes = 0;
  const crew = createUboatCrew({ savesDir, log: () => {}, history: { observe: res => { if (H.observe(hist, res)) writes++; }, figure: (k, n) => H.figureOf(hist, k, n) } });
  crew.reload();
  let alp = crew.getState().crew.find(m => m.name === 'Albatros');
  check('C1 Neuester Stand ohne Lebenslauf, Verlauf leer: kein Lebenslauf, 1 Feindfahrt', alp.background === null && alp.patrols === 1 && writes === 1, { alp: { bg: alp.background, patrols: alp.patrols }, writes });
  const scan = await crew.scanCampaignSaves();
  check('C2 Nachlesen: nur Spielstände derselben Kampagne, älteste zuerst', JSON.stringify(scan.saves.map(s => s.name)) === '["Alt.save","Neu.save"]' && scan.campaign === 'U-68|1941-08-01', scan.saves.map(s => s.name));
  const pv = H.preview(hist, scan.saves.map(s => s.res));
  hist = pv.history;
  crew.rebuild();
  alp = crew.getState().crew.find(m => m.name === 'Albatros');
  check('C3 Nach dem Übernehmen: Lebenslauf aus altem Stand, mit heutigem Namen', alp.background === 'Albatros stammt aus Kiel und liest gern.', alp.background);
  const fritz = crew.getState().crew.find(m => m.name === 'Fritz Unsinkbar');
  check('C4 Feindfahrten je Person nach dem Nachlesen', fritz.patrols === 2 && alp.patrols === 1, { fritz: fritz.patrols, alp: alp.patrols });
  const data = buildUboatCrew(crew.getState());
  const out = data.crew.find(m => m.name === 'Fritz Unsinkbar');
  check('C5 crew.json: patrols je Person, auch in der Ehrentafel', out.patrols === 2 && data.fallen.every(m => 'patrols' in m), out);
  check('C6 Saves-Ordner unverändert (nur gelesen)', fs.readdirSync(savesDir).sort().join(',') === 'Alt.save,Fremd.save,Neu.save');
  const plain = createUboatCrew({ savesDir, log: () => {} });
  plain.reload();
  check('C7 Ohne Verlauf: patrols null', plain.getState().crew.every(m => m.patrols === null));

  // --- Konsole "uboat verlauf": Suche, Geburtsdatum, Lebenslauf mit Quelle ---
  const key = 'U-68|1941-08-01';
  const alpP = hist.campaigns[key].persons.find(p => p.name === 'Albatros');
  alpP.names = ['Erich Vossmann', 'Albatros'];
  check('S1 Suche über einen früheren Namen', H.findPersons(hist, key, 'erich vossmann').map(p => p.name).join() === 'Albatros');
  check('S2 Genaue Treffer vor Teilwörtern; Teilwort, wenn nichts genau passt; sonst leer',
    H.findPersons(hist, key, 'Hanspeter').length === 1 && H.findPersons(hist, key, 'Hans').length === 2 && H.findPersons(hist, key, 'Niemand').length === 0 && H.findPersons(hist, 'U-1|x', 'Albatros').length === 0);
  const kob = parseSave(saves.p2See).crew.find(c => c.name === 'Kormoran');
  check('S3 Geburtsdatum aus dem Geburtszeitpunkt', H.birthDate(kob.birthTicks) === kob.born && kob.born === '1911-02-14', { ticks: kob.birthTicks, born: kob.born, out: H.birthDate(kob.birthTicks) });
  check('S4 Unbekannter oder unsinniger Geburtszeitpunkt: null', H.birthDate(null) === null && H.birthDate('abc') === null && H.birthDate('0') === null);
  let det = crew.personDetails('Albatros', alpP.birth, alpP.background);
  check('S5 Lebenslauf nur im Verlauf: Quelle „gesichert“, heutiger Name', det.backgroundSource === 'kept' && det.background === 'Albatros stammt aus Kiel und liest gern.' && det.member && det.member.name === 'Albatros', det);
  det = crew.personDetails('Gibtsnicht', null, null);
  check('S6 Nicht im Spielstand, ohne Lebenslauf', det.member === null && det.backgroundSource === null && det.background === null, det);
  fs.rmSync(root, { recursive: true, force: true });
  console.log(failed ? `\n${failed} FEHLER` : '\nAlle Prüfungen bestanden');
  process.exit(failed ? 1 : 0);
})();
