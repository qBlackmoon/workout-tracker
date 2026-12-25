// Everything the app guesses, worked out from the user's own workouts. No storage, no screen, no network.
// The idea throughout: look at what the user did in situations like today's, recent ones first.
import { isSided, parseSets, plain, search, setsText, split } from './notation.js';

const LEGS = new Set(['quads', 'hamstrings', 'calves', 'hips']);
const UPPER = new Set(['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms']);

// Picked by replaying past workouts and counting how often the guesses were right.
export const TUNE = {
  kind: { tau: 300, uppers: 2, legs: 0.8, gap: 0.5, weekday: 0.7 },
  next: { tau: 40, often: 0.82, last: -0.68, beforeLast: 0.56, pair: 0.39, part: 0.8, partDone: -1.01, late: -1.21, early: -1.79 },
  reps: { entries: 8, older: 0.9, fade: 90, step: 0.5, weight: 0.4, form: 0.5 }, // what they mean: guessReps
};

export const dayNo = date => Math.round(Date.parse(date) / 864e5);
const weekday = no => (no + 4) % 7;
const sum = list => list.reduce((a, b) => a + b, 0);
const top = map => [...map].sort((a, b) => b[1] - a[1]);
const add = (map, key, k) => map.set(key, (map.get(key) ?? 0) + k);

export function kindOf(ids, byId) {
  let legs = 0, upper = 0;
  for (const id of ids) {
    const g = byId.get(id)?.group;
    if (LEGS.has(g)) legs++;
    else if (UPPER.has(g)) upper++;
  }
  return legs || upper ? (legs >= upper ? 'legs' : 'upper') : null;
}

// Workouts with exercises, oldest first, without the one going on (now). app.js also sets away here while a workout at another gym is on the screen
export function past(data, now) {
  const byId = new Map(data.exercises.map(e => [e.id, e]));
  const list = data.workouts.filter(w => w !== now && w.entries.length).map(w => {
    const ids = [...new Set(w.entries.map(e => e.ex))];
    return { date: w.date, day: dayNo(w.date), kind: kindOf(ids, byId) ?? 'upper', ids, entries: w.entries, away: w.away };
  });
  return { byId, list: list.sort((a, b) => a.day - b.day) };
}

// --- Legs or upper body? ---

function rhythm(list, end, day) {
  let uppers = 0, legs = null;
  for (let i = end - 1; i >= 0 && legs === null; i--) {
    if (list[i].kind === 'legs') legs = day - list[i].day;
    else uppers++;
  }
  return { uppers: Math.min(uppers, 4), legs: Math.min(legs ?? 12, 12), gap: Math.min(day - list[end - 1].day, 4), weekday: weekday(day) };
}

// How likely it gets a leg day
export function legsLikely({ list }, day) {
  const t = TUNE.kind, now = list.length && rhythm(list, list.length, day);
  let legs = 0.01, all = 0.02;
  for (let i = 1; i < list.length; i++) {
    const then = rhythm(list, i, list[i].day);
    const k = Math.exp(-(day - list[i].day) / t.tau - Math.abs(then.uppers - now.uppers) * t.uppers - Math.abs(then.legs - now.legs) * t.legs
      - Math.abs(then.gap - now.gap) * t.gap - (then.weekday !== now.weekday ? t.weekday : 0));
    all += k;
    if (list[i].kind === 'legs') legs += k;
  }
  return legs / all;
}

// --- The next exercise ---

// All exercises of this kind of day, the most likely next one first
function rankNext(hist, kind, done, day) {
  const { byId, list, away } = hist, t = TUNE.next, part = id => byId.get(id)?.group;
  const same = list.filter(w => w.kind === kind).slice(-50), n = same.length;
  if (!n) return [];
  const ks = same.map(w => Math.exp(-(day - w.day) / t.tau)), all = sum(ks) || 1;
  const size = sum(same.map((w, i) => ks[i] * w.ids.length)) / all;
  const seen = new Map(), after = new Map();
  const lastPart = done.length ? part(done.at(-1)) : null;
  let afterAll = 0;
  same.forEach((w, i) => {
    w.ids.forEach((id, j) => {
      const s = seen.get(id) ?? { k: 0, place: 0 };
      s.k += ks[i];
      s.place += ks[i] * (w.ids.length > 1 ? j / (w.ids.length - 1) : 0.5);
      seen.set(id, s);
      if (lastPart ? j && part(w.ids[j - 1]) === lastPart : !j) { add(after, part(id), Math.sqrt(ks[i])); afterAll += Math.sqrt(ks[i]); }
    });
  });
  const progress = done.length / Math.max(size, done.length + 1);
  const ranked = [];
  for (const [id, s] of seen) {
    if (done.includes(id) || byId.get(id)?.retired) continue;
    if (!away && !list.some(w => !w.away && w.ids.includes(id))) continue; // something only another gym has
    const often = s.k / all, place = s.place / s.k;
    let pair = 0;
    for (const d of done) {
      let both = 0, with_ = 0;
      same.forEach((w, i) => { if (w.ids.includes(d)) { with_ += Math.sqrt(ks[i]); if (w.ids.includes(id)) both += Math.sqrt(ks[i]); } });
      pair += Math.log((both + 2 * often) / (with_ + 2) / often);
    }
    const z = t.often * Math.log(often)
      + (same[n - 1].ids.includes(id) ? t.last : 0)
      + (same[n - 2]?.ids.includes(id) ? t.beforeLast : 0)
      + t.pair * pair / Math.sqrt(done.length || 1)
      + t.part * Math.log(((after.get(part(id)) ?? 0) + 0.3) / (afterAll + 3))
      + (done.some(d => part(d) === part(id)) ? t.partDone : 0)
      + t.late * Math.max(0, progress - place) + t.early * Math.max(0, place - progress);
    ranked.push({ id, z, often });
  }
  const weights = ranked.map(r => Math.exp(r.z)), total = sum(weights);
  ranked.forEach((r, i) => { r.p = weights[i] / total; });
  return ranked.sort((a, b) => b.z - a.z);
}

// The exercises to offer next, best first. done: today's so far. Before the first one it can still become
// a leg day or an upper body day, so both are mixed, the likelier one more
export function nextOnes(hist, done, day) {
  const kind = kindOf(done, hist.byId);
  if (kind) return rankNext(hist, kind, done, day);
  const legs = legsLikely(hist, day), mixed = new Map();
  for (const [of, share] of [['legs', legs], ['upper', 1 - legs]]) for (const { id, p, often } of rankNext(hist, of, done, day)) {
    const m = mixed.get(id) ?? { id, p: 0, often: 0 };
    mixed.set(id, { id, p: m.p + share * p, often: m.often + share * often });
  }
  return [...mixed.values()].sort((a, b) => b.p - a.p);
}

// How likely each exercise is while typing: from what fits now, and a little from everything lately
export function chances(hist, ranked, day) {
  const map = new Map();
  for (const w of hist.list.slice(-60)) for (const id of w.ids) add(map, id, Math.exp(-(day - w.day) / 40) / 100);
  for (const r of ranked) add(map, r.id, r.p + r.often / 2);
  return id => map.get(id) ?? 0;
}

// --- Weight and reps ---

const first = set => set.reps ? set.reps[0] : (set.left[0] + set.right[0]) / 2;
const of = (set, side) => (set[side] ?? set.reps)?.[0] ?? first(set);

// At another gym the same kg mean something else. Pull-ups are the same everywhere
const elsewhere = (ex, w) => !!w.away && ex.load !== 'added';
const entriesEver = (ex, { list }) => list.flatMap(w => w.entries.filter(e => e.ex === ex.id && e.sets.length)
  .map(e => ({ day: w.day, date: w.date, away: elsewhere(ex, w), sets: e.sets, note: e.note })));

// Earlier entries of one exercise to guess from, oldest first: from the own gym, or from other gyms while at one.
// After a change in form (since) only the newer ones. Where there are none, the others have to do.
export function entriesOf(ex, hist, everything = false) {
  const ever = entriesEver(ex, hist), here = ever.filter(e => e.away === !!hist.away), all = here.length ? here : ever;
  const fresh = ex.since && !everything ? all.filter(e => e.date >= ex.since) : all;
  return fresh.length ? fresh : all;
}

// How many reps of one weight are r reps of another. By strength() alone it would be more: but more weight is
// taken on good days, so only a part of that (TUNE.reps.weight) shows
function repsWith(kg, r, before, ex) {
  const from = load(before ?? 0, ex), to = load(kg ?? 0, ex);
  if (kg === before || !(from > 0 && to > 0)) return r;
  const all = 30 * (from / to * (1 + r / 30) - 1);
  return Math.min(2 * r, Math.max(r / 2, r + TUNE.reps.weight * (all - r)));
}

// The number that needs the fewest taps on average. wishes: [reps, how likely]. More than 3 off is typed, which is 3 taps
function fewestTaps(wishes) {
  const taps = n => sum(wishes.map(([r, k]) => k * Math.min(Math.abs(r - n), 3)));
  const near = wishes.flatMap(([r]) => [Math.floor(r), Math.ceil(r)]).map(n => Math.max(1, n)).sort((a, b) => a - b); // the best one is next to a wish
  return near.reduce((a, b) => (taps(b) < taps(a) - 1e-9 ? b : a));
}

// Fills in the reps where open(set number, side) says so, one after the other. Each of the last entries says what it would be
// today: its own reps, turned into today's weight. It counts less the older it is (older, for each entry since; after fade days a third)
// and the further its weight is away (step, for each step). From the second set on, half (form) of what today was better or worse
// before is added, and one rep less than the set before counts like one more entry
function guessReps(ex, seen, sets, open) {
  const t = TUNE.reps, lately = seen.slice(-t.entries);
  sets.forEach((s, i) => {
    const before = sets[i - 1];
    for (const side of s.reps ? ['reps'] : ['left', 'right']) {
      if (!open(i, side)) continue;
      const right = side === 'right', wishes = [];
      lately.forEach((e, j) => {
        const then = e.sets[i], b = e.sets[i - 1];
        if (!then) return;
        const far = Math.min(6, Math.abs((then.kg ?? 0) - (s.kg ?? 0)) / (ex.step ?? 2.5));
        let r = right ? s.left[0] + of(then, 'right') - of(then, 'left') : repsWith(s.kg, of(then, side), then.kg, ex);
        if (before && !right) r += t.form * (of(before, side) - repsWith(before.kg, of(b, side), b.kg, ex));
        wishes.push([r, t.older ** (lately.length - 1 - j) * Math.exp((e.day - lately.at(-1).day) / t.fade) * t.step ** far]);
      });
      if (right) wishes.push([s.left[0] + (before ? of(before, 'right') - of(before, 'left') : 0), 1]);
      else if (before) wishes.push([repsWith(s.kg, of(before, side), before.kg, ex) - 1, 1]);
      if (wishes.length) s[side] = [fewestTaps(wishes), ...s[side].slice(1)];
    }
  });
  return sets;
}

// After the user put a number right: the same sets with new guesses for the reps after it.
// at: { i: set number, f: 'kg' | 'reps' | 'left' | 'right', own: Set of 'i-f' the user has already put right, these stay }
export function follow(ex, hist, sets, at) {
  const place = { kg: 0, reps: 1, left: 1, right: 2 };
  return guessReps(ex, entriesOf(ex, hist), sets.map(s => ({ ...s })),
    (i, f) => (i > at.i || (i === at.i && place[f] > place[at.f])) && !at.own.has(`${i}-${f}`));
}

// sets: what the user will most likely do. goal: a small step up. Null when the exercise is new.
export function guessSets(ex, hist) {
  const seen = entriesOf(ex, hist);
  if (!seen.length) return null;
  const last = seen.at(-1);
  const often = new Map(), counts = new Map();
  seen.slice(-5).forEach((e, i, five) => {
    add(often, e.sets[0].kg, 1.6 ** (i - five.length));
    add(counts, e.sets.length, 1.3 ** (i - five.length));
  });
  const kg = top(often)[0][0], count = top(counts)[0][0];
  const sided = !!ex.oneSided;
  const sets = guessReps(ex, seen, Array.from({ length: count }, () => sided ? { kg, left: [1], right: [1] } : { kg, reps: [1] }), () => true);

  // The goal builds on the last time with the usual weight, or on the last time if that was heavier
  const above = last.sets.some(s => load(s.kg ?? 0, ex) > load(kg ?? 0, ex));
  const before = above ? last.sets : seen.findLast(e => e.sets[0].kg === kg).sets, from = before[0].kg;
  const heavier = (from ?? 0) + (ex.step ?? 2.5);
  // After how many reps the user normally adds weight. That is a habit, so here all workouts count
  const all = entriesOf(ex, hist, true);
  const ups = all.slice(1).flatMap((e, i) => (e.sets[0].kg ?? 0) > (all[i].sets[0].kg ?? 0) ? [first(all[i].sets[0])] : []).sort((a, b) => a - b);
  const ready = ups.length >= 3 ? Math.max(6, ups[ups.length >> 1]) : 8;
  const now = strength(before[0], ex);
  const reps = now === null ? 0 : Math.floor(30 * (now / load(heavier, ex) - 1)); // expected with the next weight
  // Three times in a row with enough reps, and no more weight: the user stays there on purpose
  const stays = seen.length > 2 && seen.slice(-3).every(e => e.sets[0].kg === from && first(e.sets[0]) >= ready);
  const up = !stays && ex.load !== 'assist' && (from !== null || ex.load === 'added') && !(heavier > ex.max) && first(before[0]) >= ready && reps >= 4
    && !before.some(s => s.kg > from);
  let goal;
  const set = (kg, count) => sided ? { kg, left: [count('left')], right: [count('right')] } : { kg, reps: [count('reps')] };
  if (up) {
    // If the next weight was already used lately, the goal builds on that
    const there = seen.findLast(e => e.sets[0].kg === heavier && last.day - e.day <= 60)?.sets ?? [];
    goal = sets.map((_, i) => set(heavier, side => Math.max(2, reps - i, there[i]?.kg === heavier ? Math.floor(of(there[i], side)) + (i ? 0 : 1) : 0)));
  } else {
    goal = (above ? before : sets).map((s, i) => {
      const b = before[i]?.kg === s.kg ? before[i] : s;
      return set(s.kg, side => Math.floor(Math.max(of(b, side), of(s, side))) + (i ? 0 : 1));
    });
  }
  return { sets, goal, up, last };
}

// shortcut: without the user's body weight 80 kg is assumed, only to compare pull-ups with and without extra weight
const BODY = 80;

const load = (kg, ex) => ex.load === 'added' ? BODY + kg : ex.load === 'assist' ? BODY - kg : kg + (ex.empty ?? 0);

// One number for how strong a set was: the weight for a single rep it stands for (Epley). Null when it cannot be told.
export function strength(set, ex) {
  if ((set.kg === null && ex.load !== 'added') || !first(set)) return null;
  return load(set.kg ?? 0, ex) * (1 + first(set) / 30);
}
// A day's sets, the strongest first. Compared one after the other, so 5 5 beats 5 4.
const power = (sets, ex) => sets.map(s => strength(s, ex)).filter(s => s !== null).sort((a, b) => b - a);
function beats(a, b) {
  const i = a.findIndex((p, i) => Math.abs(p - (b[i] ?? 0)) > 1e-9);
  return i >= 0 && a[i] > (b[i] ?? 0);
}

// What counts for comparing: only the own gym, and after a change in form (since) only what came after it
const counted = (ex, hist) => entriesEver(ex, hist).filter(e => !e.away && (!ex.since || e.date >= ex.since));

// The way an exercise went. percent: compared with the best day.
// stuck: no new best for a while, the last four times were no better than the four before, and the last one was weaker than the best.
// Not in the first times after a long pause: the strength has to come back first.
export function progress(ex, hist) {
  const points = counted(ex, hist).map(e => ({ ...e, power: power(e.sets, ex) })).filter(p => p.power.length);
  if (!points.length) return { points, record: null, stuck: false };
  const record = points.reduce((a, b) => (beats(b.power, a.power) ? b : a));
  for (const p of points) p.percent = 100 * p.power[0] / record.power[0];
  const since = points.length - 1 - points.indexOf(record), high = (...list) => Math.max(...list.map(p => p.power[0]));
  const pause = points.findLastIndex((p, i) => i && p.day - points[i - 1].day > 60), back = pause > 0 && points.length - pause < 4;
  return { points, record, since, stuck: !back && since >= 6 && points.at(-1).day - record.day >= 28
    && high(points.at(-1)) < high(record) - 1e-9 && high(...points.slice(-4)) <= high(...points.slice(-8, -4)) + 1e-9 };
}

// Were these sets of a workout better than everything before it?
export function isBest(ex, sets, hist, w) {
  if (elsewhere(ex, w)) return false;
  const before = counted(ex, hist).filter(e => e.date < w.date).map(e => power(e.sets, ex)).filter(p => p.length), now = power(sets, ex);
  return before.length > 0 && before.every(b => beats(now, b));
}

// --- Sleep, energy drinks, scoops ---

// The user's usual values, for buttons to tap
export function usual(workouts, value, day, count = 4) {
  const often = new Map();
  for (const w of workouts) for (const v of [value(w)].flat()) if (v !== undefined && v !== null) add(often, v, Math.exp(-Math.abs(day - dayNo(w.date)) / 45));
  return top(often).slice(0, count).map(([v]) => v);
}

// --- While typing ---

const digits = text => text.toLowerCase().replaceAll(',', '.').replace(/kg/g, ' ').replace(/^\s*\+\s*/, '').replace(/\s+/g, ' ').trimStart();

// The exercises meant by a typed name, best first. If the name fits several, the weight decides.
function likely(name, kg, exercises, hist, chance) {
  const near = ex => {
    if (!kg) return 1;
    const own = entriesOf(ex, hist).slice(-8).flatMap(e => e.sets.map(s => s.kg)).filter(Boolean);
    if (!own.length) return 0.3; // never done with a weight: fits better than one whose weights are far off
    return Math.max(0.05, ...own.map(o => Math.exp(-4 * Math.abs(Math.log(kg / o)))));
  };
  return search(name, exercises)
    .map(h => ({ ...h, score: (chance(h.ex.id) + 0.001) ** (kg ? 0.25 : 1) * near(h.ex) * 2 ** Math.min(h.fit, 4) * (h.ex.retired ? 0.3 : 1) }))
    .sort((a, b) => b.score - a.score);
}

export const isNamed = (ex, typed) => [ex.name, ...(ex.aliases ?? [])].some(a => plain(a) === typed);

// Reads a typed line. Some names fit several exercises, so this gives a list, the likeliest first.
// Empty when no exercise fits or the line is not finished yet.
export function readLines(text, exercises, hist, chance) {
  let [name, rest] = split(text);
  // "Pull-ups 8 wide 7" looks like a name with a number in it. When no exercise has it, the name ends before the first number
  if (!search(name, exercises).length) [, name, rest] = text.match(/^([^\d+]+?)\s*(\+?\s*\d.*)$/s) ?? [, name, rest];
  const typed = plain(name);
  const all = likely(name, parseSets(rest, {})?.sets[0].kg, exercises, hist, chance);
  const same = all.filter(h => isNamed(h.ex, typed));
  // a short name may still belong to an exercise that is no longer used, so then the others count too
  const sure = same.some(h => !h.ex.retired || plain(h.ex.name) === typed);
  return (sure ? same.filter(h => h.score > same[0].score / 10) : all.slice(0, 1)).map(h => readAs(h.ex, rest, hist)).filter(Boolean);
}

export function readAs(ex, text, hist) {
  const before = entriesEver(ex, hist).flatMap(e => e.sets), used = before.map(s => s.kg).filter(Boolean);
  const low = Math.max(10, used.length ? 0.7 * Math.min(...used) : 0);
  const read = parseSets(text, { ...ex, paired: before.some(isSided) }, n => n >= low || n % 1 > 0 || used.includes(n));
  if (!read || read.open) return null;
  if (/@|\d\s*kg/i.test(read.note) && read.sets.every(s => s.kg === null)) return null; // a weight was typed, but not where it can be read
  if (ex.load !== 'added' && read.sets[0].kg === null) { // only reps: the usual weight
    const kg = guessSets(ex, hist)?.sets[0].kg ?? null;
    if (read.sets.some(s => s.kg !== null) || (kg !== null && read.sets.length < 2)) return null; // "BP 1" is the start of a weight, not one rep
    for (const s of read.sets) s.kg = kg;
  }
  return { ex, sets: read.sets, note: read.note };
}

// Whole lines the user may be about to type
export function complete(text, exercises, hist, chance, count = 5) {
  const [name, rest] = split(text);
  if (!name) return [];
  const typed = digits(rest), kg = parseFloat(typed) || null, plus = rest.startsWith('+');
  const done = kg > 30 || (plus && kg >= 10) || (typed.includes(' ') && (kg >= 10 || kg % 1 > 0)); // the first number is a weight, typed completely
  const all = likely(name, done ? kg : null, exercises, hist, chance).filter(h => !plus || h.ex.load === 'added'), used = all.filter(h => !h.ex.retired);
  const hits = (used.length ? used : all).sort((a, b) => isNamed(b.ex, plain(name)) - isNamed(a.ex, plain(name))); // the whole name comes before a part of a longer one
  const out = [];
  const offer = (ex, sets) => {
    const line = `${ex.name} ${setsText(sets, ex)}`.trim();
    if (!out.some(o => o.line === line)) out.push({ ex, sets, line });
  };
  for (const [i, { ex }] of hits.slice(0, typed ? 3 : count).entries()) {
    const guess = guessSets(ex, hist);
    if (!typed) { offer(ex, guess?.sets ?? []); continue; }
    const earlier = entriesOf(ex, hist).slice(-15).reverse().map(e => e.sets);
    const fits = (guess ? [guess.sets, guess.goal, ...earlier] : []).filter(sets => digits(setsText(sets, ex)).startsWith(typed));
    for (const sets of fits.slice(0, hits.length > 1 ? 2 : 4)) offer(ex, sets);
    // numbers never used before: guess only what comes after them
    const read = !fits.length && !i && parseSets(rest, ex);
    if (read === null && done && guess) offer(ex, guess.sets.map(s => ({ ...s, kg })));
    if (read && !read.open && !read.note && guess && read.sets.length < guess.sets.length && (read.sets[0].kg !== null || ex.load === 'added')) {
      const s = read.sets.at(-1), less = r => [Math.max(1, Math.round(r[0]) - 1)];
      if (first(s) > 2) offer(ex, [...read.sets, s.reps ? { kg: s.kg, reps: less(s.reps) } : { kg: s.kg, left: less(s.left), right: less(s.right) }]);
    }
  }
  return out.slice(0, count);
}

// How many sets of the exercise being done are over: told by the rests, and by reps put right after the last one. Only a hint
export function setsDone({ rest, own = [] }) {
  let n = rest?.n ?? 0;
  while (own.some(x => parseInt(x) === n && !x.endsWith('kg'))) n++;
  return n;
}

// --- New exercises ---

const PARTS = [
  [/cal[fv]|wade|tibia/, 'calves'], [/leg curl|hamstring|rdl|deadlift|kreuzheben|good morning|nordic|beinbeuger/, 'hamstrings'],
  [/crunch|sit up|plank|leg raise|knee raise|beinheben|oblique|twist|wood ?chop|ab |abs|bauch/, 'abs'],
  [/leg press|leg ext|squat|bss|lunge|quad|bein|step up|kniebeug|ausfall/, 'quads'], [/addu|abdu|hip|glute/, 'hips'], [/back ext|lower back|hyper|ruckenstreck/, 'lowerback'],
  [/wrist|forearm|unterarm|farmer|reverse curl/, 'forearms'], [/tri[cz]ep|pushdown|ohte|overhead ext|skull|french press|jm press|close grip bench|kickback|dip/, 'triceps'],
  [/curl|bi[cz]ep/, 'biceps'],
  [/shoulder|(?<!iso |uni)lateral(?! pull)|raise|overhead|ohp|military|arnold|rear delt|reverse.*(fly|pec)|(fly|pec).*reverse|face pull|shrug|upright|handstand|pike|schulter|seitheben|frontheben/, 'shoulders'],
  [/bench|bp |fly|chest(?! support)|press|push up|pushup|crossover|brust|bankdr|liegest|fliegende|pec/, 'chest'], [/row|pull|lat |back|chin up|rudern|latzug|klimmz|muscle up|front lever/, 'back'],
];
const BODYWEIGHT = /pull up|pullup|chin up|dip|push up|pushup|plank|sit up|muscle up|leg raise|klimmz|liegest/;

// A first guess for a new exercise, which the user can correct. No group when the name does not tell
export function guessExercise(name) {
  const text = plain(name) + ' ';
  return {
    group: PARTS.find(([words]) => words.test(text))?.[1],
    load: /assist/.test(text) ? 'assist' : BODYWEIGHT.test(text) ? 'added' : 'total',
    oneSided: /one arm|one leg|1 arm|single|uni|iso|bulgarian|bss/.test(text),
  };
}
