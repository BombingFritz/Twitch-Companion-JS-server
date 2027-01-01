'use strict';
// !privat im gespeicherten Log (Issue #238, ADR 0028; Entscheidung des Nutzers, 31.12.2026): Die Zeilen bleiben, Login, Anzeigename und
// Twitch-ID werden ersetzt. Freie Texte des Zuschauers (z. B. seine !BdU-Frage) entfallen, weil sie ihn verraten könnten.
// Reine Logik, ohne Dateien und Twitch.

const REMOVED_ID = '<ID entfernt>';
const REMOVED_TEXT = '<Text entfernt>';
const MIN_ID_LENGTH = 5;   // kürzere IDs gibt es kaum noch, und sie träfen auch gewöhnliche Zahlen (Dauer, Kanalpunkte)

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Ganze Namen ohne Groß-/Kleinschreibung, mit oder ohne @. Namen dürfen Buchstaben jeder Schrift, Ziffern und _ enthalten.
const namePattern = name => new RegExp(`@?(?<![\\p{L}\\p{N}_])${escape(name)}(?![\\p{L}\\p{N}_])`, 'giu');

// people: [{ id, login, name }]; personalTexts: RegExp mit den Gruppen head, login und text, je Zeile (z. B. BDU_QUESTION_LOG)
function anonymizeLogText(text, people, anonName, personalTexts = []) {
  if (!people.length) return text;
  const names = [...new Set(people.flatMap(p => [p.login, p.name]).filter(Boolean).map(n => String(n).toLowerCase()))];
  let out = text;
  for (const pattern of personalTexts) {
    out = out.replace(new RegExp(pattern.source, 'gm'), (...args) => {
      const { head, login } = args[args.length - 1];
      return names.includes(login.toLowerCase()) ? `${head}${REMOVED_TEXT}` : args[0];
    });
  }
  // Lange Namen zuerst; Funktion statt Text als Ersatz, damit „$“ nichts bedeutet
  for (const name of names.sort((a, b) => b.length - a.length)) out = out.replace(namePattern(name), () => anonName);
  for (const { id } of people) {
    if (id && String(id).length >= MIN_ID_LENGTH) out = out.replace(new RegExp(`(?<!\\d)${escape(String(id))}(?!\\d)`, 'g'), () => REMOVED_ID);
  }
  return out;
}

module.exports = { anonymizeLogText, REMOVED_ID, REMOVED_TEXT };
