// Everything the app guesses, worked out from the user's own workouts. No storage, no screen, no network.
// The idea throughout: look at what the user did in situations like today's, recent ones first.
import { isSided, parseSets, plain, search, setsText, split } from './notation.js';

const LEGS = new Set(['quads', 'hamstrings', 'calves', 'hips']);
const UPPER = new Set(['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms']);

// Picked by replaying past workouts and counting how often the guesses were right.
export const TUNE = {
  kind: { tau: 300, uppers: 2, legs: 0.8, gap: 0.5, weekday: 0.7 },
  day: { tau: 90, gap: 0.5, week: 0.3 },
  next: { tau: 40, often: 0.82, last: -0.68, beforeLast: 0.56, pair: 0.39, part: 0.8, partDone: -1.01, late: -1.21, early: -1.79, planned: 1, inPlan: 0.4 },
};

export const dayNo = date => Math.round(Date.parse(date) / 864e5);
export const dateOf = no => new Date(no * 864e5).toISOString().slice(0, 10);
const weekday = no => (no + 4) % 7;
const sum = list => list.reduce((a, b) => a + b, 0);
const mean = list => sum(list) / list.length;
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

// Finished workouts with exercises, oldest first. app.js also sets away here while a workout at another gym is on the screen
export function past(data) {
  const byId = new Map(data.exercises.map(e => [e.id, e]));
  const list = data.workouts.filter(w => !w.open && w.entries.length).map(w => {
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

export function guessKind({ list }, day) {
  if (!list.length) return { kind: 'upper', p: 0.5 };
  const t = TUNE.kind, now = rhythm(list, list.length, day);
  let legs = 0.01, all = 0.02;
  for (let i = 1; i < list.length; i++) {
    const then = rhythm(list, i, list[i].day);
    const k = Math.exp(-(day - list[i].day) / t.tau - Math.abs(then.uppers - now.uppers) * t.uppers - Math.abs(then.legs - now.legs) * t.legs
      - Math.abs(then.gap - now.gap) * t.gap - (then.weekday !== now.weekday ? t.weekday : 0));
    all += k;
    if (list[i].kind === 'legs') legs += k;
  }
  const p = legs / all;
  const lastLegs = list.findLast(w => w.kind === 'legs');
  return { kind: p >= 0.5 ? 'legs' : 'upper', p: Math.max(p, 1 - p), sinceLegs: lastLegs ? day - lastLegs.day : null, uppers: list.length - 1 - list.lastIndexOf(lastLegs) };
}

// --- A whole workout ---

// Repeats the user's own rotation: normally the workout before last of the same kind, as if switching between two.
// Another distance (every time the same, every third, every fourth) only wins when it clearly fits better lately.
// For the own gym only workouts done there count, so after days elsewhere it goes on with the ones from before.
export function guessWorkout({ byId, list, away }, kind) {
  const same = list.filter(w => w.kind === kind && (away || !w.away));
  if (!same.length) return { ids: [], like: null };
  const alike = (a, b) => 2 * a.filter(id => b.includes(id)).length / (a.length + b.length);
  const fit = ago => {
    const recent = same.slice(-12).map((w, i) => [same[same.length - Math.min(12, same.length) + i - ago], w]).filter(([then]) => then);
    return recent.length ? mean(recent.map(([then, w]) => alike(then.ids, w.ids))) : 0;
  };
  let ago = Math.min(2, same.length);
  for (const other of [1, 3, 4]) if (same.length > other + 3 && fit(other) > fit(ago) + 0.1) ago = other;
  const like = same.at(-ago);
  return { ids: like.ids.filter(id => !byId.get(id)?.retired && like.entries.some(e => e.ex === id && e.sets.length)), like, ago };
}

// --- The next exercise ---

// All exercises of this kind of day, the most likely next one first. plan: what is still planned for today.
export function rankNext(hist, kind, done, day, plan = []) {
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
      + t.late * Math.max(0, progress - place) + t.early * Math.max(0, place - progress)
      + (id === plan[0] ? t.planned : plan.includes(id) ? t.inPlan : 0);
    ranked.push({ id, z, often });
  }
  const weights = ranked.map(r => Math.exp(r.z)), total = sum(weights);
  ranked.forEach((r, i) => { r.p = weights[i] / total; });
  return ranked.sort((a, b) => b.z - a.z);
}

// What is left of today's plan. Something else for the same body part takes the place of the planned exercise.
export function planLeft(plan, done, byId) {
  const left = plan.filter(id => !done.includes(id));
  for (const d of done) {
    if (plan.includes(d)) continue;
    const i = left.findIndex(id => byId.get(id)?.group === byId.get(d)?.group);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
}

export function timesInLast({ list }, kind, id, of = 10) {
  const recent = list.filter(w => w.kind === kind).slice(-of);
  return { times: recent.filter(w => w.ids.includes(id)).length, of: recent.length };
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

// At another gym the same kg mean something else. Pull-ups are the same everywhere
const elsewhere = (ex, w) => !!w.away && ex.load !== 'added';
const entriesEver = (ex, { list }) => list.flatMap(w => w.entries.filter(e => e.ex === ex.id && e.sets.length)
  .map(e => ({ day: w.day, date: w.date, away: elsewhere(ex, w), sets: e.sets })));

// Earlier entries of one exercise to guess from, oldest first: from the own gym, or from other gyms while at one.
// After a change in form (since) only the newer ones. Where there are none, the others have to do.
export function entriesOf(ex, hist, everything = false) {
  const ever = entriesEver(ex, hist), here = ever.filter(e => e.away === !!hist.away), all = here.length ? here : ever;
  const fresh = ex.since && !everything ? all.filter(e => e.date >= ex.since) : all;
  return fresh.length ? fresh : all;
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
  const three = seen.filter(e => e.sets[0].kg === kg).slice(-3);
  const usual = (i, side) => {
    let reps = 0, all = 0;
    for (const e of three) {
      const s = e.sets[i], k = Math.exp((e.day - three.at(-1).day) / 30);
      if (s && s.kg === kg) { all += k; reps += k * (side && s[side] ? s[side][0] : first(s)); }
    }
    return all ? reps / all : null;
  };
  const sided = !!ex.oneSided;
  const left = [], right = [];
  for (let i = 0; i < count; i++) {
    const l = usual(i, 'left'), r = usual(i, 'right'), uneven = l !== null && Math.abs(l - r) >= 1;
    left.push(l === null ? Math.max(1, left[i - 1] - 1) : Math.max(1, Math.round(uneven ? l : (l + r) / 2)));
    right.push(l === null ? Math.max(1, right[i - 1] - 1) : Math.max(1, Math.round(uneven ? r : (l + r) / 2)));
  }
  const make = (weight, change) => left.map((r, i) => sided
    ? { kg: weight, left: [change(r, i)], right: [change(right[i], i)] }
    : { kg: weight, reps: [change(r, i)] });
  const sets = make(kg, r => r);

  // The goal builds on the last time with the usual weight, or on the last time if that was heavier
  const above = last.sets.some(s => load(s.kg ?? 0, ex) > load(kg ?? 0, ex));
  const before = above ? last.sets : three.at(-1).sets, from = before[0].kg;
  const heavier = (from ?? 0) + (ex.step ?? 2.5);
  // After how many reps the user normally adds weight. That is a habit, so here all workouts count
  const all = entriesOf(ex, hist, true);
  const ups = all.slice(1).flatMap((e, i) => (e.sets[0].kg ?? 0) > (all[i].sets[0].kg ?? 0) ? [first(all[i].sets[0])] : []).sort((a, b) => a - b);
  const ready = ups.length >= 3 ? Math.max(6, ups[ups.length >> 1]) : 8;
  const now = strength(before[0], ex);
  const reps = now === null ? 0 : Math.floor(30 * (now / load(heavier, ex) - 1)); // expected with the next weight
  const up = ex.load !== 'assist' && (from !== null || ex.load === 'added') && !(heavier > ex.max) && first(before[0]) >= ready && reps >= 4
    && !before.some(s => s.kg > from);
  let goal;
  const of = (s, side) => (s[side] ?? s.reps)?.[0] ?? first(s);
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
export function progress(ex, hist) {
  const points = counted(ex, hist).map(e => ({ ...e, power: power(e.sets, ex) })).filter(p => p.power.length);
  if (!points.length) return { points, record: null, stuck: false };
  const record = points.reduce((a, b) => (beats(b.power, a.power) ? b : a));
  for (const p of points) p.percent = 100 * p.power[0] / record.power[0];
  const since = points.length - 1 - points.indexOf(record), high = (...list) => Math.max(...list.map(p => p.power[0]));
  return { points, record, since, stuck: since >= 6 && points.at(-1).day - record.day >= 28
    && high(points.at(-1)) < high(record) - 1e-9 && high(...points.slice(-4)) <= high(...points.slice(-8, -4)) + 1e-9 };
}

// Were these sets of a workout better than everything before it?
export function isBest(ex, sets, hist, w) {
  if (elsewhere(ex, w)) return false;
  const before = counted(ex, hist).filter(e => e.date < w.date).map(e => power(e.sets, ex)).filter(p => p.length), now = power(sets, ex);
  return before.length > 0 && before.every(b => beats(now, b));
}

// --- The coming days ---

// How likely the user trains on a day, from the same weekday and the same rest before it
function trainChance(list, day, today) {
  const t = TUNE.day, trained = new Set(list.map(w => w.day));
  const state = d => {
    let gap = 1, week = 0;
    while (gap < 5 && !trained.has(d - gap)) gap++;
    for (let i = 1; i <= 7; i++) week += trained.has(d - i);
    return { gap, week };
  };
  const now = state(day);
  let yes = 0.02, all = 0.1;
  for (let d = list[0].day + 7; d < today; d++) {
    if (weekday(d) !== weekday(day)) continue;
    const then = state(d);
    const k = Math.exp(-(day - d) / t.tau - Math.abs(then.gap - now.gap) * t.gap - Math.abs(then.week - now.week) * t.week);
    all += k;
    if (trained.has(d)) yes += k;
  }
  return yes / all;
}

// Workouts for the next days. A saved plan always counts; other days are guessed as if the days before went as planned.
// Days with a workout are left out. also: a day to show in any case. before: the history up to that day.
export function forecast(hist, from, plans, also = 0, days = 8) {
  const list = [...hist.list], out = [], last = Math.max(from + days, also + 1, ...plans.map(p => dayNo(p.date) + 1));
  for (let day = from; day < last; day++) {
    if (list.some(w => w.day === day)) continue;
    const own = plans.some(p => dayNo(p.date) === day);
    if (!own && day !== also && (!list.length || day >= from + days || trainChance(list, day, from) < 0.5)) continue;
    const before = { byId: hist.byId, list: [...list] }, plan = planFor(before, plans, day);
    out.push({ ...plan, before });
    if (plan.entries.length) list.push({ date: plan.date, day, kind: plan.kind, ids: plan.entries.map(e => e.ex), entries: plan.entries });
  }
  return out;
}

// The plan for one day: the user's own, or a guess. kind: what the user wants instead of the guess.
export function planFor(hist, plans, day, kind) {
  // once the user has trained on that day, the plan is used up
  const own = !hist.list.some(w => w.day === day) && plans.find(p => dayNo(p.date) === day), guess = guessKind(hist, day);
  if (own && !kind) return { ...own, own: true, kind: kindOf(own.entries.map(e => e.ex), hist.byId) ?? guess.kind };
  const is = kind ?? guess.kind, { ids, like, ago } = guessWorkout(hist, is);
  return { date: dateOf(day), kind: is, guess: is === guess.kind ? guess : null, like: like?.date, ago, entries: ids.map(ex => ({ ex, sets: guessSets(hist.byId.get(ex), hist).sets })) };
}

// The exercises to offer next in a workout, best first. What the user planned themselves comes first.
export function nextOnes(hist, plan, done, day) {
  const ids = plan.entries.map(e => e.ex);
  const kind = kindOf(plan.own ? new Set([...ids, ...done]) : done, hist.byId) ?? plan.kind;
  const left = planLeft(plan.own || kind === plan.kind ? ids : guessWorkout(hist, kind).ids, done, hist.byId);
  const ranked = rankNext(hist, kind, done, day, left);
  if (!plan.own) return { kind, ranked };
  const planned = left.map(id => ranked.find(r => r.id === id) ?? { id, p: 0, often: 0 });
  return { kind, ranked: [...planned, ...ranked.filter(r => !left.includes(r.id))] };
}

// Fills up a list of exercises the user started: the rest of a usual workout, with weights and reps
export function fillUp(hist, done, day, kind) {
  const size = Math.round(mean(hist.list.filter(w => w.kind === kind).slice(-8).map(w => w.ids.length).concat(done.length ? [] : [5])));
  const plan = guessWorkout(hist, kind).ids, all = [...done];
  while (all.length < size) {
    const next = rankNext(hist, kind, all, day, planLeft(plan, all, hist.byId))[0];
    if (!next) break;
    all.push(next.id);
  }
  return all.slice(done.length).map(ex => ({ ex, sets: guessSets(hist.byId.get(ex), hist)?.sets ?? [] })).filter(e => e.sets.length);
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

const isNamed = (ex, typed) => [ex.name, ...(ex.aliases ?? [])].some(a => plain(a) === typed);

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

// --- New exercises ---

const PARTS = [
  [/calf|calves|wade/, 'calves'], [/leg curl|hamstring|rdl|deadlift|kreuzheben|good morning/, 'hamstrings'],
  [/leg press|leg ext|squat|bss|lunge|quad|bein|step up/, 'quads'], [/adduct|abduct|hip|glute/, 'hips'],
  [/crunch|sit up|plank|leg raise|oblique|ab |abs|bauch/, 'abs'], [/back ext|lower back|hyper/, 'lowerback'],
  [/wrist|forearm|reverse curl/, 'forearms'], [/tricep|pushdown|ohte|skull|kickback|dip/, 'triceps'],
  [/curl|bicep/, 'biceps'], [/shoulder|lateral|raise|overhead|military|rear delt|face pull|shrug|schulter/, 'shoulders'],
  [/bench|bp |fly|chest|press|push up|brust|pec/, 'chest'], [/row|pull|lat |back|chin up|rudern|latzug|muscle up/, 'back'],
];
const BODYWEIGHT = /pull up|pullup|chin up|dip|push up|pushup|plank|sit up|muscle up|leg raise/;

// A first guess for a new exercise, which the user can correct
export function guessExercise(name) {
  const text = plain(name) + ' ';
  return {
    group: PARTS.find(([words]) => words.test(text))?.[1] ?? 'chest',
    load: BODYWEIGHT.test(text) ? 'added' : 'total',
    oneSided: /one arm|one leg|1 arm|single|uni|iso|bulgarian|bss/.test(text),
  };
}
