// How a set line is written:
//   Bench 60kg 8 7              two sets
//   One-arm curl 10kg 8 8 7 7   one side at a time: left, right, left, right
//   One-arm curl 10kg 8 7       one side at a time: two sets, same reps on both sides
//   One-arm curl 10kg 8/7       one set, left 8, right 7
//   Pull-ups +5kg 6 5           added weight; Pull-ups 6 5 is without
//   Leg curl 40kg 8+3+1         failure set with short rests, also written 8 3 1
//   Bench 60kg 8 55kg 9 2RIR    change of weight, and a remark at the end

const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, useGrouping: false });
export const num = n => numbers.format(n);

const reps = list => list.map(num).join('+');
export const isSided = set => 'left' in set;
export const repsOf = set => isSided(set) ? [set.left, set.right] : [set.reps];

export function setsText(sets, ex) {
  let out = '', kg;
  const slash = sets.length === 1 || !ex?.oneSided; // without it, the line would be read as separate sets
  for (const s of sets) {
    if (s.kg !== kg && (s.kg !== null || kg)) out += ` ${ex?.load === 'added' ? '+' : ''}${num(s.kg ?? 0)}kg`;
    kg = s.kg;
    if (!isSided(s)) out += ' ' + reps(s.reps);
    else out += ' ' + reps(s.left) + (slash ? '/' : ' ') + reps(s.right);
  }
  return out.trim();
}

export const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w).join(' ');

// What may stand between numbers: "8 und 7", "8-7", "60kg x 8", "60kg pro Seite 8", "8 7 @60kg"
const WORDS = 'und|dann|and|then|ct|x|reps?|wdh|pro seite';
const NUM = String.raw`\d+(?:[.,]\d+)?`;
const GAP = String.raw`(?:[\s,;:]|[-–]\s*(?=\d)|(?:@|mit|bei)\s*(?=\+?\s*${NUM}\s*kg)|(?:${WORDS})(?![a-z]))*`;
const LIST = String.raw`${NUM}(?:\+${NUM})*`;
const TOKEN = new RegExp(String.raw`^${GAP}(?:\+?\s*(${NUM})\s*kg(?![a-z])|\+\s*(${NUM})(?=\s+\d)|(\d)\s*x\s*(\d+)(?![\d.,]|\s*kg)|(${LIST})(?:\/(${LIST}))?(?![\w+/]|\s*rir))${GAP}`, 'i');
const SPLIT = new RegExp(String.raw`^(.*?)\s*((?:\+\s*)?(?!^\d+\s+[a-z]|\d+\s+(?!(?:${WORDS}|kg|rir)(?![a-z]))[a-z]\D*\d)\d.*)$`, 'is');
const value = s => parseFloat(s.replace(',', '.'));
const list = s => s.split('+').map(value);

// "Bench 60kg 8" -> ["Bench", "60kg 8"]. A number with a word after it still belongs to the name: "1 arm row 20kg 8"
export function split(text) {
  const m = text.match(SPLIT);
  return m ? [m[1].trim(), m[2].trim()] : [text.trim(), ''];
}

// "8 3 1" is one set to failure: at most half as many after the first short rest, then fewer again
function joinRests(found) {
  const out = [...found];
  for (let i = 0; i + 2 < out.length; i++) {
    const [x, y, z] = out.slice(i, i + 3).map(f => f.kg === out[i].kg && !f.b && f.a.length === 1 ? f.a[0] : NaN);
    if (y <= x / 2 && z < y) out.splice(i, 3, { kg: out[i].kg, a: [x, y, z] });
  }
  return out;
}

// Returns { sets, note, open }, or null when there is nothing to read. open: the last weight has no reps yet.
// isKg: whether the first number can be a weight when "kg" is missing.
export function parseSets(text, ex, isKg = n => n >= 10 || n % 1 > 0) {
  // ¹ is left, ² is right, in any order: "9² 8¹" -> "8 9"
  let rest = text.replace(/(\S+)([¹²])\s*(\S+)[¹²]/g, (_, a, mark, b) => mark === '²' ? `${b} ${a}` : `${a} ${b}`).replace(/[¹²]/g, '');
  let found = [], kg = null, pending = false, m;
  const last = /\d\s*kg\W*$/i.test(text), marked = /[¹²]/.test(text); // last: "8 7 60kg"
  const isWeight = n => {
    if (pending || ex?.load === 'added') return false; // right after a weight come reps, and for pull-ups a number without "kg" is always reps
    const more = /^\d/.test(rest);
    if (!found.length) return n > 30 || (more && !last && isKg(n));
    // Reps hardly rise from set to set, so a number far above them is the next weight
    const most = Math.max(...found.filter(f => f.kg === kg).map(f => f.a[0]));
    return n >= 0.4 * kg && (n % 1 ? n > most + 3 : n >= Math.max(10, most + 5) && (n > 30 || more));
  };
  while ((m = rest.match(TOKEN))) {
    rest = rest.slice(m[0].length);
    if (m[1] ?? m[2]) {
      if (!pending || !m[0].includes('+')) kg = value(m[1] ?? m[2]) || null; // "60kg + 20kg": the second one is the machine's own weight
      pending = true;
      continue;
    }
    if (m[3]) for (let i = 0; i < +m[3]; i++) found.push({ kg, a: [+m[4]] });
    else {
      const a = list(m[5]), n = a[0], lone = a.length === 1 && !m[6];
      if (lone && isWeight(n)) { kg = n; pending = true; continue; }
      if (lone && pending && n > 30 && n < 100 && n % 11 === 0) found.push({ kg, a: [n / 11] }, { kg, a: [n / 11] }); // "60kg 55"
      else found.push({ kg, a, b: m[6] ? list(m[6]) : null });
    }
    pending = false;
  }
  if (!found.length) return null;
  if (pending && found.every(f => f.kg === null)) { for (const f of found) f.kg = kg; pending = false; }
  const joined = joinRests(found), failure = joined.every(f => f.a.length > 1 && !f.b);
  if (!ex?.oneSided || failure) found = joined;
  // four or more numbers on a one-sided exercise go left, right, left, right; so do failure sets and numbers marked ¹ and ².
  // paired: an exercise for both arms where the user sometimes writes down each arm
  const pairs = found.length % 2 === 0 && found.every(f => !f.b) && (found.length >= 4 ? ex?.oneSided || ex?.paired : ex?.oneSided && (failure || marked));
  const sets = [];
  for (let i = 0; i < found.length; i++) {
    const f = found[i];
    if (pairs) sets.push({ kg: f.kg, left: f.a, right: found[++i].a });
    else if (f.b) sets.push({ kg: f.kg, left: f.a, right: f.b });
    else if (ex?.oneSided) sets.push({ kg: f.kg, left: f.a, right: [...f.a] });
    else sets.push({ kg: f.kg, reps: f.a });
  }
  return { sets, note: rest.trim(), open: pending };
}

// Exercises whose name or alias fits the typed words. fit: 4 the whole name, 3 its start, 2 its first word, 1 any word.
export function search(text, exercises) {
  const words = plain(text).split(' ').filter(Boolean);
  if (!words.length) return [];
  const query = words.join(' ');
  const fit = name => {
    const p = plain(name);
    if (p === query) return 4;
    if (p.startsWith(query)) return 3;
    const parts = p.split(' ');
    if (!words.every(w => parts.some(x => x.startsWith(w)))) return 0;
    return parts[0].startsWith(words[0]) ? 2 : 1;
  };
  return exercises
    .map(ex => ({ ex, fit: Math.max(fit(ex.name) * 1.5, ...(ex.aliases ?? []).map(fit)) }))
    .filter(h => h.fit)
    .sort((a, b) => (a.ex.retired ? 1 : 0) - (b.ex.retired ? 1 : 0) || b.fit - a.fit);
}
