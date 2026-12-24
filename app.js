import { isSided, num, plain, setsText, split } from './notation.js';
import * as store from './store.js';
import * as S from './suggest.js';
import * as T from './timer.js';
import { CARDIO, dateText, dayText, exerciseForm, exerciseList, hitList, html, kgText, screens } from './view.js';

const main = document.getElementById('main'), toastBox = document.getElementById('toast'), dialog = document.getElementById('dialog'), restBar = document.getElementById('rest');
const HOURS = 36e5, DAYS = 24 * HOURS;

let data = store.load();
let ui; // what is open on the screen right now; gone after a restart
const freshUi = () => ({ entry: null, split: null, cardio: null, day: false, typed: '', search: '', edit: false, kind: null, again: false });
let s;  // everything the screens need, worked out new for each drawing

const localDate = (at = new Date()) => new Date(at - at.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const route = () => location.hash.slice(1).split('/').map(decodeURIComponent);
const onToday = () => !(route()[0] in screens) || route()[0] === 'today';
const copy = structuredClone;

// --- Working out what to show ---

function prepare() {
  const [screen, id] = route(), hist = S.past(data), today = localDate(), day = S.dayNo(today);
  const open = data.workouts.find(w => w.open) ?? null;
  s = { data, ui, hist, today, day, open, ex: x => hist.byId.get(x), hits: [], next: { kind: 'upper', ranked: [] }, draft: null, width: Math.min(innerWidth, 640) - 50 };
  if (screen === 'plan') {
    const busy = open?.entries.length ? S.past({ ...data, workouts: data.workouts.map(w => w === open ? { ...w, open: undefined } : w) }) : hist;
    s.days = S.forecast(busy, day, data.plans, id ? S.dayNo(id) : 0);
    s.planDay = s.days.find(p => p.date === id);
    if (s.planDay) {
      const { before, kind, entries } = s.planDay, ids = entries.map(e => e.ex);
      s.next = S.nextOnes(before, s.planDay, ids, S.dayNo(id));
      s.rest = S.fillUp(before, ids, S.dayNo(id), kind);
    }
  } else if (screen === 'history') {
    const w = data.workouts.find(x => x.id === id);
    if (w) {
      hist.away = w.away;
      s.next = S.nextOnes(hist, { kind: S.kindOf(w.entries.map(e => e.ex), hist.byId) ?? 'upper', entries: [] }, w.entries.map(e => e.ex), S.dayNo(w.date));
    }
  } else if (screen === 'backup') {
    s.canShare = !!shareable();
  } else if (open) {
    const at = S.dayNo(open.date), done = open.entries.map(e => e.ex);
    hist.away = open.away;
    s.plan = S.planFor(hist, data.plans, at, open.open.kind);
    s.next = S.nextOnes(hist, s.plan, done, at);
    s.draft = data.draft ?? (s.next.ranked.length ? filled(s.next.ranked[0].id) : null);
  } else {
    s.plan = S.planFor(hist, data.plans, day, ui.kind);
    const since = data.backup ? data.workouts.length - data.backup.workouts : data.workouts.length;
    s.backupDue = since >= 4 && Date.now() - (data.backup?.at ?? 0) > 14 * DAYS;
  }
  s.chance = S.chances(hist, s.next.ranked, day);
  if (ui.typed) s.hits = hits();
}

const planned = id => s.plan?.own ? s.plan.entries.find(e => e.ex === id) : undefined;

// An exercise with the sets the user planned or will most likely do. Planned weights are for the own gym
function filled(id) {
  const plan = planned(id), guess = S.guessSets(s.ex(id), s.hist), sets = s.hist.away && guess?.last.away ? guess.sets : plan?.sets ?? guess?.sets;
  const blank = () => s.ex(id).oneSided ? { kg: null, left: [8], right: [8] } : { kg: null, reps: [8] };
  return { ex: id, sets: sets?.length ? copy(sets) : [blank(), blank()], ...(plan?.note && { note: plan.note }) };
}

// What the typed text may mean: full lines to save, lines to pick, or a new exercise
function hits() {
  const text = ui.typed;
  const list = S.readLines(text, data.exercises, s.hist, s.chance)
    .map(l => ({ ...l, log: true, line: `${l.ex.name} ${setsText(l.sets, l.ex)}${l.note ? ', ' + l.note : ''}` }));
  const [name, numbers] = split(text);
  for (const c of S.complete(text, data.exercises, s.hist, s.chance)) {
    if (!numbers && planned(c.ex.id)) { // only the name typed: what is planned for today comes before the guess
      const { sets, note } = filled(c.ex.id);
      Object.assign(c, { sets, note, line: `${c.ex.name} ${setsText(sets, c.ex)}` });
    }
    if (!list.some(l => l.line === c.line)) list.push(c);
  }
  const known = data.exercises.some(e => [e.name, ...e.aliases ?? []].some(a => plain(a) === plain(name)));
  if (name.length > 2 && !known) list.push({ name: name[0].toUpperCase() + name.slice(1) });
  return list;
}

// --- Drawing ---

function render() {
  prepare();
  const [screen, id] = route(), focused = main.contains(document.activeElement) && document.activeElement.id;
  main.innerHTML = (screens[screen] ?? screens.today)(s, id);
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash.slice(1) === (screens[screen] ? screen === 'backup' ? 'history' : screen : 'today')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  drawRest();
}

// --- Rest timer ---

let timer = { ...T.fresh(), ...store.loadRest() }, ticking, awake;
const restFor = () => s.draft?.ex ?? timer.ex;

function drawRest() {
  if (!s.open && timer.from) { // the workout is over, so the rest is, too
    timer.from = 0;
    store.saveRest(timer);
  }
  const { state, time } = T.show(timer, restFor(), Date.now());
  restBar.hidden = !s.open || (state === 'ready' && !onToday());
  restBar.className = state;
  restBar.querySelector('b').textContent = time;
  document.getElementById('rest-go').textContent = state === 'on' ? 'Stop' : 'Start rest';
  clearTimeout(ticking);
  if (state !== 'ready') ticking = setTimeout(drawRest, 250);
  // The screen stays on meanwhile, because a sleeping phone gives no signal
  if (state === 'on') awake ??= navigator.wakeLock?.request('screen').catch(() => null);
  else { awake?.then(lock => lock?.release()); awake = null; }
  if (state === 'over' && !timer.rang) {
    timer.rang = true;
    store.saveRest(timer);
    ring();
  }
}

function ring() {
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  const sound = new AudioContext();
  for (const at of [.1, .55, 1]) {
    const tone = new OscillatorNode(sound, { frequency: 880 });
    tone.connect(new GainNode(sound, { gain: .5 })).connect(sound.destination);
    tone.start(at);
    tone.stop(at + .25);
  }
  setTimeout(() => sound.close(), 3000);
}

restBar.addEventListener('click', e => {
  const el = e.target.closest('button');
  if (!el) return;
  if (el.dataset.by) T.adjust(timer, restFor(), +el.dataset.by, Date.now());
  else T.press(timer, restFor(), Date.now());
  store.saveRest(timer);
  drawRest();
});

// True when it worked
function keep() {
  hideToast(); // its Undo would take back this change too
  const open = data.workouts.find(w => w.open);
  if (open) open.open.at = Date.now();
  try {
    store.save(data);
    return true;
  } catch {
    toast('Not saved: the phone has no room left for this app. Save a backup now.');
    return false;
  }
}

// Changes the data, saves it, draws the screen. With a text, the user can undo it.
function change(work, text) {
  const before = text && JSON.stringify(data);
  work();
  const saved = keep();
  render();
  if (text && saved) toast(text, () => { data = JSON.parse(before); keep(); render(); });
}

let toastTimer;
function hideToast() {
  clearTimeout(toastTimer);
  toastBox.hidden = true;
  toastBox.textContent = '';
}
function toast(text, undo) {
  hideToast();
  toastBox.innerHTML = html`<p>${text}</p>${undo && html`<button type="button">Undo</button>`}`;
  toastBox.hidden = false;
  if (undo) toastBox.querySelector('button').onclick = undo;
  toastTimer = setTimeout(hideToast, 6000);
}

// Asks with buttons. Resolves to the value of the button and the form, or to '' when closed.
function ask(title, body, buttons) {
  dialog.innerHTML = html`<form method="dialog"><h2>${title}</h2>${body}
    <div class="actions">${buttons.map(([value, label, look]) => html`<button value="${value}" class="${look}" ${!value && 'formnovalidate'}>${label}</button>`)}</div></form>`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(done => dialog.addEventListener('close', () => done({ value: dialog.returnValue, form: new FormData(dialog.firstChild) }), { once: true }));
}

// --- The workout, past workout or plan on the screen ---

// write: a guessed plan becomes the user's own as soon as they change it
function place(write) {
  const [screen, id] = route();
  if (screen === 'history') return data.workouts.find(w => w.id === id);
  if (screen !== 'plan') return s.open;
  const own = data.plans.find(p => p.date === id);
  if (write && s.open?.date === id) s.open.open.kind = null; // the changed plan counts for the workout going on, too
  if (own || !write) return own ?? s.planDay;
  const plan = { id: store.newId(), date: id, entries: copy(s.planDay.entries) };
  data.plans.push(plan);
  return plan;
}

const editorOf = el => el.closest('[data-target]');
function entryAt(el) {
  const { target } = editorOf(el).dataset;
  if (target !== 'draft') return place(true).entries[+target];
  data.draft ??= s.draft;
  if (data.draft.touched !== true) data.draft.touched = 'note' in el.dataset ? 'note' : true;
  return data.draft;
}

const toEntry = ({ ex, sets, note }) => ({ ex, sets, ...(note && { note }) });
const lineOf = e => `${s.ex(e.ex).name} ${setsText(e.sets, s.ex(e.ex))}`;

let loggedAt = 0;
function log(entry) {
  const ex = s.ex(entry.ex), best = S.isBest(ex, entry.sets, s.hist, s.open);
  loggedAt = performance.now();
  change(() => {
    s.open.entries.push(toEntry(entry));
    // a typed line leaves another exercise alone that is filled in, but not saved yet
    if (entry === s.draft || !data.draft?.touched || data.draft.ex === entry.ex) data.draft = null;
    ui.typed = '';
    ui.split = null;
  }, `${best ? 'New best' : 'Saved'}: ${lineOf(entry)}`);
  document.getElementById('next').scrollIntoView();
}

// An exercise was picked from the buttons or while typing
function pick(entry) {
  const lost = onToday() && data.draft?.touched && `${lineOf(data.draft)} was not saved`;
  ui.typed = '';
  ui.split = null;
  change(() => {
    if (onToday()) data.draft = entry;
    else ui.entry = place(true).entries.push(toEntry(entry)) - 1;
  }, lost);
  if (ui.entry !== null) document.getElementById('close')?.scrollIntoView({ block: 'nearest' });
}

async function addExercise(name, typed) {
  const guess = S.guessExercise(name);
  const { value, form } = await ask('New exercise', exerciseForm(name, guess), [['add', 'Add', 'primary'], ['', 'Cancel']]);
  if (!value) return;
  const ex = { id: store.newId(), name: form.get('name').trim(), aliases: [], group: form.get('group'), oneSided: form.has('oneSided'), load: form.get('load') };
  data.exercises.push(ex);
  prepare();
  const [short, sets] = split(typed), after = typed.slice(ex.name.length);
  const longer = ex.name.length > short.length && typed.toLowerCase().startsWith(ex.name.toLowerCase()) && /^\s/.test(after); // "Hack 2 30kg 8" is "Hack 2", not "Hack"
  const rest = longer ? after.trim() : sets, line = S.readAs(ex, rest, s.hist);
  const entry = line ? { ex: ex.id, sets: line.sets, note: line.note, touched: true } : filled(ex.id);
  if (!line && /^\+?\s*[\d.,]+\s*kg$/i.test(rest)) { // only the weight was typed
    for (const set of entry.sets) set.kg = number(rest);
    entry.touched = true;
  }
  pick(entry);
}

// A typed line or a row below it
function take(hit) {
  if (!hit) return;
  if (hit.name) return addExercise(hit.name, ui.typed);
  const entry = hit.sets.length ? { ex: hit.ex.id, sets: copy(hit.sets), note: hit.note, touched: /\d/.test(ui.typed) } : filled(hit.ex.id);
  if (hit.log && onToday()) return log(entry);
  pick(entry);
}

const isEmpty = w => !w.entries.length && !w.cardio?.length;
const isBare = w => isEmpty(w) && !w.raw && !w.note && !dayText(w);

function closeWorkout(w, drop) {
  delete w.open;
  data.draft = null;
  if (drop) data.workouts = data.workouts.filter(x => x !== w);
}

// --- Buttons ---

const number = text => {
  const n = parseFloat(text.replace(',', '.').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

// What changes together: the following sets with the same weight, or both sides while they are equal
function along(entry, { f, i, k }) {
  const set = entry.sets[+i];
  if (f !== 'kg') return f === 'left' && set.right[+k] === set.left[+k] ? ['left', 'right'] : [f];
  const end = entry.sets.findIndex((other, j) => j > +i && other.kg !== set.kg);
  return [...entry.sets.keys()].slice(+i, end < 0 ? undefined : end);
}
function setValue(entry, { f, i, k }, value, which = along(entry, { f, i, k })) {
  for (const x of which) {
    if (f === 'kg') entry.sets[x].kg = value || null;
    else entry.sets[+i][x][+k] = value;
  }
}

// Shows changed numbers without drawing the screen again, so typing and tapping are not disturbed
function showNumbers(editor, entry, typing) {
  for (const box of editor.querySelectorAll('.stepper')) {
    const { f, i, k } = box.dataset, input = box.querySelector('input'), set = entry?.sets[+i];
    if (set && input !== typing) input.value = f === 'kg' ? kgText(set.kg, s.ex(entry.ex)) : num(set[f][+k]);
  }
}

const resort = () => data.workouts.sort((a, b) => a.date.localeCompare(b.date));

let tapped = {}; // the number last changed with + or −, and what changes along: fixed while tapping on, so 50 45 can become 40 45
const actions = {
  step(el) {
    const entry = entryAt(el), box = el.closest('.stepper'), at = box.dataset, by = +el.dataset.by, set = entry.sets[+at.i], ex = s.ex(entry.ex);
    const now = at.f === 'kg' ? set.kg ?? 0 : set[at.f][+at.k];
    let next = at.f === 'kg' ? now + by : by > 0 ? Math.floor(now) + by : Math.ceil(now) + by;
    if (at.f === 'kg' && by > 0 && ex.max) next = Math.max(now, Math.min(next, ex.max));
    if (tapped.box !== box) tapped = { box, which: along(entry, at) };
    setValue(entry, at, Math.max(0, Math.round(next * 100) / 100), tapped.which);
    keep();
    if (s.planDay && !s.planDay.own) render(); // it just became the user's own plan
    else showNumbers(editorOf(el), entry);
  },
  'set-more': el => change(() => {
    const { sets } = entryAt(el), last = sets.at(-1), ex = s.ex(entryAt(el).ex);
    const less = reps => [Math.max(1, Math.ceil(reps[0]) - 1)];
    sets.push(!last ? filled(ex.id).sets[0] : isSided(last) ? { kg: last.kg, left: less(last.left), right: less(last.right) } : { kg: last.kg, reps: less(last.reps) });
  }),
  'set-less': el => change(() => {
    const { sets } = entryAt(el), last = sets.at(-1), lists = isSided(last) ? [last.left, last.right] : [last.reps];
    if (lists[0].length > 1) lists.forEach(l => l.length > 1 && l.pop());
    else sets.pop();
    ui.split = null;
  }),
  rest: el => change(() => {
    const last = entryAt(el).sets.at(-1);
    for (const list of isSided(last) ? [last.left, last.right] : [last.reps]) list.push(Math.max(1, Math.round(list.at(-1) / 3)));
  }),
  split(el) { ui.split = `${editorOf(el).dataset.target}-${entryAt(el).sets.length - 1}`; render(); },

  start: () => change(() => {
    const { own, kind } = s.plan;
    data.workouts.push({ id: store.newId(), date: s.today, entries: [], open: { at: Date.now(), kind: own ? null : kind } });
    resort();
    ui = { ...freshUi(), day: true };
    navigator.storage?.persist?.();
  }),
  switch() { ui.kind = s.plan.kind === 'legs' ? 'upper' : 'legs'; render(); },
  again() { ui.again = true; render(); },
  choose: el => pick(filled(el.dataset.ex)),
  hit: el => take(s.hits[+el.dataset.i]),
  save() { if (performance.now() - loggedAt > 600) log(s.draft); }, // a double tap must not save the next guess too
  async finish() {
    const w = s.open, draft = data.draft?.touched ? data.draft : null;
    if (draft) {
      const { value } = await ask('Not saved yet', html`<p>${lineOf(draft)} is filled in, but not saved.</p>`, [['save', 'Save it and finish', 'primary'], ['drop', 'Finish without it'], ['', 'Back']]);
      if (!value) return;
      if (value === 'save') w.entries.push(toEntry(draft));
    }
    if (isEmpty(w)) {
      const { value } = await ask('Nothing logged yet', html`<p>Throw this workout away?</p>`, [['', 'Keep going', 'primary'], ['yes', 'Throw it away', 'danger']]);
      if (!value) return;
    }
    change(() => { closeWorkout(w, isEmpty(w)); ui = freshUi(); });
    if (data.workouts.includes(w)) location.hash = `#history/${w.id}`;
  },

  open(el) { ui.entry = +el.dataset.i; ui.split = null; render(); document.getElementById('close').scrollIntoView({ block: 'nearest' }); },
  close() { ui.entry = null; ui.split = null; render(); },
  up: () => change(() => {
    const { entries } = place(true), i = ui.entry;
    [entries[i - 1], entries[i]] = [entries[i], entries[i - 1]];
    ui.entry = i - 1;
  }),
  remove() {
    const text = `Removed ${lineOf(place().entries[ui.entry])}`;
    change(() => { place(true).entries.splice(ui.entry, 1); ui.entry = null; }, text);
  },

  day() {
    ui.day = !ui.day;
    render();
    if (!ui.day) document.getElementById('next')?.scrollIntoView();
  },
  'day-set': el => change(() => {
    const w = place(), { key, value } = el.dataset;
    if (w[key] === +value) delete w[key];
    else w[key] = +value;
  }),
  pre: el => change(() => togglePre(place(), el.dataset.name)),

  'cardio-add': () => change(() => {
    const w = place();
    w.cardio = [...w.cardio ?? [], likeLast()];
    ui.cardio = w.cardio.length - 1;
  }),
  'cardio-open'(el) { ui.cardio = +el.dataset.i; render(); },
  'cardio-close'() { ui.cardio = null; render(); },
  'cardio-kind'(el) {
    const { cardio } = place(), { kind } = el.dataset;
    if (cardio[ui.cardio].kind !== kind) change(() => { cardio[ui.cardio] = likeLast(kind); }, `Changed to ${CARDIO[kind]}`);
  },
  'cardio-remove'() {
    const w = place(), text = `Removed ${CARDIO[w.cardio[ui.cardio].kind]}`;
    change(() => { w.cardio.splice(ui.cardio, 1); if (!w.cardio.length) delete w.cardio; ui.cardio = null; }, text);
  },

  'plan-fill': () => change(() => place(true).entries.push(...s.rest)),
  'plan-keep': () => change(() => place(true)),
  'plan-reset': () => change(() => { data.plans = data.plans.filter(p => p !== place()); ui.entry = null; }, 'Your plan for this day is gone'),
  'plan-rest': () => change(() => { place(true).entries = []; ui.entry = null; }, 'Marked as a rest day'),
  'plan-switch': el => change(() => { place(true).entries = copy(S.planFor(s.hist, [], S.dayNo(route()[1]), el.dataset.kind).entries); }),

  'add-past': () => {
    const w = { id: store.newId(), date: s.today, entries: [] };
    change(() => { data.workouts.push(w); resort(); });
    location.hash = `#history/${w.id}`;
  },
  'delete-workout'() {
    const w = place();
    change(() => { data.workouts = data.workouts.filter(x => x !== w); }, `Deleted the workout from ${dateText(w.date)}`);
    location.hash = '#history';
  },

  edit() { ui.edit = !ui.edit; },
  async same() {
    const from = s.ex(route()[1]), to = s.ex(document.getElementById('same').value);
    if (!to) return;
    change(() => {
      for (const x of [...data.workouts, ...data.plans]) for (const e of x.entries) if (e.ex === from.id) e.ex = to.id;
      if (data.draft?.ex === from.id) data.draft = null;
      if (from.setup) to.setup ??= from.setup;
      to.aliases = [...new Set([...to.aliases ?? [], ...from.aliases ?? [], from.name.toLowerCase()])];
      data.exercises = data.exercises.filter(x => x !== from);
    }, `${from.name} is now part of ${to.name}`);
    location.hash = `#exercises/${to.id}`;
  },

  async share() {
    try {
      await navigator.share({ files: [shareable()], title: 'Workout backup' });
      backedUp();
    } catch (error) {
      if (error.name !== 'AbortError') toast('Sending did not work. Use "Save as a file" instead.');
    }
  },
  download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([store.toFile(data)], { type: 'application/json' }));
    link.download = `workouts-${localDate()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 6e4);
    backedUp();
  },
};

// Cardio with the numbers of the last time
function likeLast(want) {
  const last = data.workouts.flatMap(w => w.cardio ?? []).findLast(c => !want || c.kind === want) ?? { kind: want ?? 'bike' };
  const { kcal, note, raw, ...rest } = last;
  return rest;
}

function togglePre(w, name) {
  const pre = w.pre ?? [], rest = pre.filter(p => p.name !== name);
  w.pre = rest.length < pre.length ? rest : [...pre, { name, scoops: 1 }];
  if (!w.pre.length) delete w.pre;
}

const backedUp = () => change(() => { data.backup = { at: Date.now(), workouts: data.workouts.length }; });

// As .txt, because phones only share a few kinds of files
function shareable() {
  if (!navigator.canShare) return null;
  const file = new File([store.toFile(data)], `workouts-${localDate()}.txt`, { type: 'text/plain' });
  return navigator.canShare({ files: [file] }) ? file : null;
}

async function loadFile(file) {
  let read;
  try { read = store.read(await file.text()); } catch (error) { return ask('This file does not work', html`<p>${error.message}</p>`, [['', 'OK', 'primary']]); }
  const had = data.workouts.length;
  let next = read;
  if (had || data.exercises.length || data.plans.length) {
    const { value } = await ask('Load this file?', html`<p>The file has ${read.workouts.length} workouts. You have ${had} here.</p>`,
      [['add', 'Add what is missing here', 'primary'], ['replace', 'Replace everything here', 'danger'], ['', 'Cancel']]);
    if (!value) return;
    if (value === 'add') next = store.merge(data, read);
  }
  change(() => {
    data = next;
    if (next === read) data.backup = { at: Date.now(), workouts: next.workouts.length }; // now the file holds everything that is here
  }, `${next === read ? read.workouts.length : next.workouts.length - had} workouts loaded`);
  navigator.storage?.persist?.();
}

// --- Events ---

main.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (el) actions[el.dataset.do](el);
});

main.addEventListener('submit', e => {
  e.preventDefault();
  take(s.hits[0]);
});

// While typing: keep what is there, without drawing the screen again
main.addEventListener('input', e => {
  const el = e.target, { dataset: d, value } = el;
  if (el.id === 'type') {
    ui.typed = value;
    s.hits = value ? hits() : [];
    document.getElementById('hits').innerHTML = hitList(s);
    return;
  }
  if ('search' in d) {
    ui.search = value;
    document.getElementById('found').innerHTML = exerciseList(s);
    return;
  }
  if (el.closest('.stepper')) {
    const n = number(value) ?? number(el.placeholder) ?? 0; // erased again: back to the old number
    tapped = {};
    const entry = entryAt(el);
    setValue(entry, el.closest('.stepper').dataset, n, el.along);
    showNumbers(editorOf(el), entry, el);
  } else if ('note' in d) {
    const entry = entryAt(el);
    if (value.trim()) entry.note = value.trim(); else delete entry.note;
  } else if (d.setup) {
    const ex = s.ex(d.setup);
    if (value.trim()) ex.setup = value.trim(); else delete ex.setup;
  } else if (d.day) {
    const w = place(), n = number(value);
    if (n === null) delete w[d.day]; else w[d.day] = n;
    for (const chip of main.querySelectorAll(`[data-key="${d.day}"]`)) chip.setAttribute('aria-pressed', w[d.day] === +chip.dataset.value);
  } else if (d.scoops) {
    place().pre[+d.scoops].scoops = number(value);
  } else if (d.field) {
    if (value.trim()) place()[d.field] = value.trim(); else delete place()[d.field];
  } else if (d.cardio) {
    const c = place().cardio[ui.cardio], v = d.cardio === 'note' ? value.trim() || null : number(value);
    if (v === null) delete c[d.cardio]; else c[d.cardio] = v;
  } else return;
  keep();
});

main.addEventListener('change', e => {
  const el = e.target, { dataset: d, value } = el;
  if ('file' in d) {
    if (el.files[0]) loadFile(el.files[0]);
    el.value = '';
  } else if ('planDay' in d) {
    if (value >= s.today) location.hash = `#plan/${value}`;
  } else if ('date' in d) {
    if (value) change(() => { const w = place(); w.date = value; delete w.dateGuessed; resort(); });
  } else if ('away' in d) {
    change(() => {
      const w = place();
      if (el.checked) w.away = true; else delete w.away;
      if (!w.open || !data.draft || data.draft.touched === true) return;
      prepare();
      data.draft.sets = filled(data.draft.ex).sets; // picked before, no number changed yet: now the numbers of the other gym
    });
  } else if ('preNew' in d) {
    if (!value.trim()) return;
    togglePre(place(), value.trim());
    keep();
    setTimeout(render, 250); // not at once: drawing now would swallow the tap that ended the typing
  } else if (d.ex && el.id.startsWith('ex-')) {
    const ex = s.ex(route()[1]), v = el.type === 'checkbox' ? el.checked : ['step', 'max'].includes(d.ex) ? number(value) : value.trim();
    if (d.ex === 'name' && !v) return void (el.value = ex.name);
    if (v) ex[d.ex] = v; else delete ex[d.ex];
    main.querySelector('h1').textContent = ex.name;
    keep();
  }
});

// A tapped number empties itself, so typing replaces it. Left empty, the old one comes back.
const shownEntry = el => {
  const { target } = editorOf(el).dataset;
  return target === 'draft' ? data.draft ?? s.draft : place().entries[+target];
};
main.addEventListener('focusin', ({ target: el }) => {
  if (!el.matches('.stepper input')) return;
  el.along = along(shownEntry(el), el.closest('.stepper').dataset); // fixed now, because on the way to 12.5 it is 12 for a moment
  el.placeholder = el.value;
  el.value = '';
});
main.addEventListener('focusout', ({ target: el }) => {
  if (!el.matches('.stepper input')) return;
  el.placeholder = '';
  showNumbers(editorOf(el), shownEntry(el));
});

// Chart: a finger or mouse on it shows the closest day
for (const type of ['pointerdown', 'pointermove']) main.addEventListener(type, e => {
  const svg = e.target.closest('[data-chart]');
  if (!svg) return;
  const at = e.clientX - svg.getBoundingClientRect().left;
  const near = JSON.parse(svg.dataset.chart).reduce((a, b) => Math.abs(b.x - at) < Math.abs(a.x - at) ? b : a);
  const cross = document.getElementById('cross'), dot = document.getElementById('dot');
  cross.setAttribute('x1', near.x);
  cross.setAttribute('x2', near.x);
  dot.setAttribute('cx', near.x);
  dot.setAttribute('cy', near.y);
  document.getElementById('read').textContent = near.text;
});

const scrolls = {};
let was = location.hash;
addEventListener('hashchange', () => {
  dialog.close(); // its answer belongs to the screen that is gone
  scrolls[was] = scrollY;
  const back = was.startsWith(location.hash + '/'); // from one workout back to the list: stay at the same place
  was = location.hash;
  const left = data.workouts.filter(w => w.open || !isBare(w) || w.id === route()[1]);
  if (left.length < data.workouts.length) { data.workouts = left; keep(); } // "Add a past workout", then left empty
  const { search, kind, again } = ui;
  ui = { ...freshUi(), search: back ? search : '', kind, again };
  render();
  main.focus({ preventScroll: true });
  scrollTo(0, back ? scrolls[was] ?? 0 : 0);
});

// A workout that was never finished gets closed when nothing happened for 8 hours, so the next day starts fresh.
// True when that happened.
function closeOld() {
  const w = data.workouts.find(x => x.open);
  if (!w || Date.now() - w.open.at < 8 * HOURS) return false;
  dialog.close();
  if (data.draft?.touched) w.entries.push(toEntry(data.draft));
  const bare = isBare(w);
  closeWorkout(w, bare);
  if (keep() && !bare) toast(`The workout from ${dateText(w.date)} was still open. It is finished now.`);
  return true;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  awake = null; // the browser let the screen go when the app was left
  drawRest();
  if (closeOld() || s.today !== localDate()) render();
});
addEventListener('storage', () => { hideToast(); data = store.load(); render(); }); // changed in another tab

globalThis.history.scrollRestoration = 'manual';
ui = freshUi();
closeOld();
render();
navigator.serviceWorker?.register('sw.js');
