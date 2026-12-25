// All data stays on the phone, as one JSON text in localStorage. A backup file holds the same JSON.
//
// exercises: { id, name, aliases, group, oneSided, load, brand?, step?, max?, empty?, setup?, since?, retired?, added? }
//   group    chest back shoulders biceps triceps forearms abs lowerback quads hamstrings calves hips
//   oneSided one arm or leg at a time
//   load     what the kg mean: total, plates (machine's empty weight not counted), side (per side),
//            added (bodyweight plus kg), assist (help from the machine)
//   step     smallest jump in kg, 2.5 if missing      max    heaviest weight the machine has
//   empty    empty weight of the machine, only shown  setup  machine settings: seat, cable height, grip
//   since    compare only with workouts from this day on (after a change in form)
//   retired  no longer used, never suggested          added  the day it was added in the app
// workouts:  { id, date 'YYYY-MM-DD', dateGuessed?, away?, sleep?, mg?, gs?, pre?, drinks?, entries, cardio?, note?, raw?, open? }
//   away true at another gym: the same kg mean something else there, so its weights are kept apart
//   mg caffeine from energy drinks, gs scoops of Gamer Supps, pre [{ name, scoops }], drinks free text
//   entries: { ex, sets, note?, raw? }              raw is the line as written in the old notes
//   sets:    { kg, reps } or { kg, left, right }; kg is null without extra weight
//            Reps are lists: [6] is a normal set, [6, 2, 1] a failure set with short rests in between.
//   cardio:  { kind: 'bike' | 'treadmill' | 'other', min?, level?, incline?, speed?, kcal?, note?, raw? }
//   open     { at }: the page the log writes to, with the time of the last change
// draft:     { ex, sets, note?, touched?, own?, rest?, at?, picked? } the exercise being filled in, so nothing is lost if the phone closes the app
//   touched  true when the user changed something, 'note' when it was only the note, 'saved' when it was only saved and that was undone
//   own      the numbers the user set, as 'set-field' ('0-kg'). The others are guesses and may still change. Without own, all were typed
//   rest     { n, at } how many rests the user started for it, and when the last one
//   at       since when it is open. Not there after only a short look at it
//   picked   when the user came to it from another exercise: a rest right after that belongs to the other one
// aside:     [a draft with page: { id, date, away? }] begun, then the user picked another exercise or the day was over.
//            Not in the workout before the user saves it
// backup:    { at, workouts } when the last backup file was made and how many workouts it held

const KEY = 'workout-tracker';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const empty = () => ({ app: 'workout-tracker', version: 1, exercises: [], workouts: [], draft: null, aside: [], backup: null });

export function load() {
  const text = localStorage.getItem(KEY);
  return { ...empty(), ...JSON.parse(text) }; // what an older version did not have yet starts empty
}

// Throws when the phone's storage is full. The caller has to show that.
export function save(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

// The rest timer has a text of its own: Undo must not turn it back, and it does not belong in a backup
const REST = 'workout-tracker-rest';
export function loadRest() {
  try { return JSON.parse(localStorage.getItem(REST)); } catch { return null; } // a damaged timer must not keep the app from opening
}
export function saveRest(timer) {
  try { localStorage.setItem(REST, JSON.stringify(timer)); } catch { /* no room left: it runs on, but only until the app closes */ }
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Checks a backup or import file. Throws an error with a text for the user.
export function read(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error('This is not a backup of this app.'); }
  if (file?.app !== 'workout-tracker') throw new Error('This is not a backup of this app.');
  if (file.version !== 1) throw new Error('This file comes from a newer version of the app.');
  const list = v => { if (!Array.isArray(v)) throw new Error('The file is damaged.'); return v; };
  const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const known = new Set(list(file.exercises).map(e => {
    if (typeof e?.id !== 'string' || typeof e.name !== 'string' || !e.name) throw new Error('The file is damaged: an exercise has no name.');
    list(e.aliases ?? []);
    return e.id;
  }));
  for (const w of list(file.workouts)) {
    const bad = why => new Error(`The file is damaged: ${w?.date ?? 'a workout'} ${why}.`);
    if (typeof w?.id !== 'string' || !DATE.test(w.date) || Number.isNaN(Date.parse(w.date))) throw bad('has no date');
    list(w.pre ?? []);
    list(w.cardio ?? []);
    for (const e of list(w.entries)) {
      if (!known.has(e?.ex)) throw bad('has an unknown exercise');
      for (const s of list(e.sets)) {
        if (s?.kg !== null && !num(s?.kg)) throw bad('has a wrong weight');
        for (const reps of s.reps ? [s.reps] : [s.left, s.right]) {
          if (!list(reps).length || !reps.every(num)) throw bad('has wrong reps');
        }
      }
    }
  }
  return { ...empty(), exercises: file.exercises, workouts: file.workouts };
}

// Adds the workouts of a file to what is here. On the same workout or exercise, what is here stays.
export function merge(mine, file) {
  const add = (a, b) => [...a, ...b.filter(x => !a.some(y => y.id === x.id))];
  return {
    ...mine,
    exercises: add(mine.exercises, file.exercises),
    workouts: add(mine.workouts, file.workouts).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export const toFile = ({ app, version, exercises, workouts }) =>
  JSON.stringify({ app, version, exercises, workouts: workouts.map(({ open, ...w }) => w) });
