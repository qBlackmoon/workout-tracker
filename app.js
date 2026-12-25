import { isSided, num, plain, repsOf, setsText, split } from './notation.js';
import * as store from './store.js';
import * as S from './suggest.js';
import * as T from './timer.js';
import { CARDIO, dateText, dayText, exerciseForm, exerciseList, hitList, html, kgText, screens, setButtons, turn } from './view.js';

const main = document.getElementById('main'), toastBox = document.getElementById('toast'), dialog = document.getElementById('dialog'), restBar = document.getElementById('rest');
const HOURS = 36e5, DAYS = 24 * HOURS;

let data = store.load();
const VERSION = 30; // the same number as in sw.js
let news = false, newest, install; // a newer version is ready; this one is the newest, as far as known; Chrome's offer to install the app
const version = () => `Version ${VERSION}${newest && !news ? ', the newest' : ''}`;
let ui; // what is open on the screen right now; gone after a restart
const freshUi = () => ({ entry: null, split: null, set: null, cardio: null, day: dayFirst(), typed: '', search: '', edit: false, part: null });
let s;  // everything the screens need, worked out new for each drawing

const localDate = (at = new Date()) => new Date(at - at.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
// The screen and what it shows. The one for an exercise being done only exists while there is one
function route() {
  const [name, id] = location.hash.slice(1).split('/').map(decodeURIComponent);
  return [Object.hasOwn(screens, name) && (name !== 'doing' || data.draft) ? name : 'log', id];
}
const onLog = () => ['log', 'doing'].includes(route()[0]);

// --- Working out what to show ---

// The page the log writes to: the one going on, or one of today
const current = () => data.workouts.find(w => w.open) ?? data.workouts.findLast(w => w.date === localDate());
const isBare = w => !w.entries.length && !w.cardio?.length && !w.raw && !w.note && !dayText(w);
const saved = () => data.workouts.filter(w => !isBare(w));
const unsaved = () => [...data.aside, ...data.draft && begun(data.draft) ? [data.draft] : []]; // begun, but in no workout yet

// A new page starts with sleep and drinks when the user usually fills them in, until they close that part
let dayClosed;
function dayFirst() {
  const w = current();
  return route()[0] === 'log' && !data.draft && (!w || isBare(w)) && dayClosed !== localDate() && data.workouts.filter(x => x !== w).slice(-10).filter(dayText).length >= 5 && 'short';
}

function prepare() {
  const [screen, id] = route(), today = localDate(), day = S.dayNo(today), log = onLog(), open = current();
  const page = log ? open ?? { id: store.newId(), date: today, entries: [] } : data.workouts.find(w => w.id === id); // a new one is only kept once something is on it: place()
  const hist = S.past(data, log ? open : undefined);
  s = { data, ui, hist, today, day, open, log, page, ex: x => hist.byId.get(x), hits: [], width: Math.min(innerWidth, 640) - 50 };
  if (page) {
    hist.away = page.away;
    s.aside = data.aside.filter(e => e.page.id === page.id); // begun on this page
    s.ranked = S.nextOnes(hist, [...page.entries, ...s.aside].map(e => e.ex), S.dayNo(page.date));
    s.chance = S.chances(hist, s.ranked, day);
    if (ui.typed) s.hits = hits();
  }
  if (screen === 'log') {
    s.news = news;
    s.version = version();
    s.askRest = timer.secs && !timer.asked && globalThis.Notification?.permission === 'default'; // only those who use the rest timer
    s.install = matchMedia('(display-mode: standalone)').matches ? null : navigator.brave && /Android/.test(navigator.userAgent) ? 'brave' : install && 'button';
    s.backupDue = saved().length - (data.backup?.workouts ?? 0) >= 4 && Date.now() - (data.backup?.at ?? 0) > 14 * DAYS;
  } else if (screen === 'history') s.saved = saved().reverse();
  else if (screen === 'backup') {
    s.canShare = !!shareable();
    s.unsaved = unsaved();
  }
}

// An exercise with the sets the user will most likely do. All its numbers are guesses, so own is empty
function filled(id) {
  const ex = s.ex(id), blank = () => ex.oneSided ? { kg: null, left: [8], right: [8] } : { kg: null, reps: [8] };
  return { ex: id, own: [], sets: S.guessSets(ex, s.hist)?.sets ?? [blank(), blank()] };
}

const named = name => plain(name) && data.exercises.find(ex => S.isNamed(ex, plain(name)));
const capital = name => name.slice(0, 1).toUpperCase() + name.slice(1);

// What the typed text may mean: full lines to save, lines to pick, or a new exercise
function hits() {
  const text = ui.typed;
  const list = S.readLines(text, data.exercises, s.hist, s.chance)
    .map(l => ({ ...l, log: true, line: `${l.ex.name} ${setsText(l.sets, l.ex)}${l.note ? ', ' + l.note : ''}` }));
  for (const c of S.complete(text, data.exercises, s.hist, s.chance)) if (!list.some(l => l.line === c.line)) list.push(c);
  const [name] = split(text);
  if (name.length > 2 && !named(name)) list.push({ name: capital(name) });
  return list;
}

// --- Drawing ---

let shown, switchedAt = -Infinity;

function render() {
  prepare();
  const [screen, id] = route(), focused = main.contains(document.activeElement) && document.activeElement.id;
  if (shown && shown !== screen) {
    switchedAt = performance.now();
    scrollTo(0, 0);
  }
  shown = screen;
  main.innerHTML = screens[screen](s, id);
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  const tab = { doing: 'log', backup: 'history' }[screen] ?? screen;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash.slice(1) === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  drawRest();
}

// --- Rest timer ---

let timer = { ...T.fresh(), ...store.loadRest() }, ticking, awake;
const restFor = () => data.draft?.ex ?? s.open?.entries.at(-1)?.ex;

function drawRest() {
  if (!s.open && timer.from) { // nothing is going on (any more)
    timer.from = 0;
    store.saveRest(timer);
  }
  const { state, time } = T.show(timer, restFor(), Date.now());
  restBar.hidden = !s.open || (state === 'ready' && !s.log);
  restBar.className = state;
  restBar.querySelector('b').textContent = time;
  document.getElementById('rest-go').textContent = state === 'on' && timer.ex === restFor() ? 'Stop' : 'Start rest';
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

// With another app in front the page may not vibrate. Then Android shows a message, if the user allowed that
const messages = () => navigator.serviceWorker?.ready.then(worker => worker.getNotifications({ tag: 'rest' }));

function ring() {
  if (document.hidden && globalThis.Notification?.permission === 'granted') {
    const next = s.ex(timer.ex)?.name;
    navigator.serviceWorker?.ready.then(worker => worker.showNotification('Rest is over', { tag: 'rest', body: next, icon: 'icon-192.png', renotify: true }));
    return;
  }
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
  const now = Date.now(), { draft } = data;
  if (el.dataset.by) T.adjust(timer, restFor(), +el.dataset.by, now);
  else {
    T.press(timer, restFor(), now);
    // A rest comes after a set, so now the next one is up. Right after the last rest or after coming from another exercise no set can be
    // over, unless its reps were put right already
    const n = draft?.rest?.n ?? 0, done = draft && S.setsDone(draft);
    if (timer.from === now && draft && (done > n || now - Math.max(draft.rest?.at ?? 0, draft.picked ?? draft.at ?? 0) > 4.5e4)) {
      draft.rest = { n: Math.min(Math.max(done, n + 1), draft.sets.length), at: now };
      ui.set = null; // short rests belong to the next set now
      keep();
      render();
    }
  }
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
  if (text && saved) toast(text, () => { data = JSON.parse(before); watch(); keep(); render(); });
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
  const since = performance.now();
  toastBox.onclick = e => {
    if (performance.now() - since < 700) return; // it comes up where Save was: a second tap there must not undo it
    hideToast();
    switchedAt = performance.now(); // nor may a second tap here hit what is below
    if (e.target.closest('button')) undo();
  };
  toastTimer = setTimeout(hideToast, 6000);
}

// Asks with buttons. Resolves to the value of the button and the form, or to '' when closed.
let closedAt = -Infinity; // when the last dialog closed. A second tap must not hit what was behind it, also not the menu or the rest bar
addEventListener('click', e => {
  if (performance.now() - closedAt > 400) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

function ask(title, body, buttons) {
  dialog.innerHTML = html`<form method="dialog"><h2>${title}</h2>${body}
    <div class="actions">${buttons.map(([value, label, look]) => html`<button value="${value}" class="${look}" ${!value && 'formnovalidate'}>${label}</button>`)}</div></form>`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(done => dialog.addEventListener('close', () => {
    closedAt = performance.now();
    done({ value: dialog.returnValue, form: new FormData(dialog.firstChild) });
  }, { once: true }));
}

// --- The workout on the screen ---

// The one to change. A page of the log starts with the first thing the user puts on it
function place() {
  if (!data.workouts.includes(s.page)) {
    data.workouts.push(s.page);
    resort();
    navigator.storage?.persist?.();
  }
  if (s.log) s.page.open ??= {}; // keep() puts in the time
  return s.page;
}

const editorOf = el => el.closest('[data-target]');
function entryAt(el) {
  const { target } = editorOf(el).dataset;
  if (target !== 'draft') return place().entries[+target];
  if (data.draft.touched !== true) data.draft.touched = 'note' in el.dataset ? 'note' : true;
  return data.draft;
}

const toEntry = ({ ex, sets, note }) => ({ ex, sets, ...(note && { note }) });
// Not only looked at: something was changed or typed, a rest started, or it was open for over a minute
const begun = draft => !draft.own || draft.touched || draft.rest || Date.now() - draft.at > 6e4;

// Whether an exercise was only looked at depends on the time its own screen was open. So that time ends when the screen is left
function watch() {
  const { draft } = data, here = route()[0] === 'doing';
  if (!draft || begun(draft) || here === 'at' in draft) return;
  if (here) draft.at = Date.now(); else delete draft.at;
  keep();
}

// The exercise being done makes room, for another one or because the day is over. Once begun, it waits on the log
function putAside({ id, date, away }) {
  if (data.draft && begun(data.draft)) data.aside.push({ ...data.draft, page: { id, date, away } });
  data.draft = null;
}

// What waits for a page gets its new date and gym too, because the page may be gone before that is saved
const tellAside = w => { for (const { page } of data.aside) if (page.id === w.id) Object.assign(page, { date: w.date, away: w.away }); };

// The numbers after the one the user put right are guessed again. Not those they have set themselves, and not in other sets
// that are done: before the last rest, or with short rests in them
function guessOn(entry, { f, i, k }) {
  if (f !== 'kg') ui.set = +i; // the set the user is at
  if (!entry.own || +k) return;
  entry.own = [...new Set([...entry.own, `${i}-${f}`])];
  const done = entry.sets.flatMap((set, j) => j !== +i && (j < entry.rest?.n || repsOf(set).some(list => list.length > 1)) ? ['reps', 'left', 'right'].map(side => `${j}-${side}`) : []);
  entry.sets = S.follow(s.ex(entry.ex), s.hist, entry.sets, { i: +i, f, own: new Set([...entry.own, ...done]) });
}
const lineOf = e => `${s.ex(e.ex).name} ${setsText(e.sets, s.ex(e.ex))}`;

function log(entry) {
  const best = S.isBest(s.ex(entry.ex), entry.sets, s.hist, s.page), text = `${best ? 'New best' : 'Saved'}: ${lineOf(entry)}`, doing = route()[0] === 'doing';
  switchedAt = performance.now();
  if (entry === data.draft) entry.touched ||= 'saved'; // so after Undo it stays until the user says it was not done
  change(() => {
    const w = place();
    if (entry === data.draft) data.draft = null; else putAside(w); // a rest after a typed line belongs to that line
    w.entries.push(toEntry(entry));
    ui.typed = '';
  }, text);
  if (doing) leave(); else document.getElementById('next').scrollIntoView();
}

// Back to the log by one step in the browser's history, so the phone's back button does not lead to the exercise again
function leave() {
  switchedAt = performance.now();
  if (globalThis.navigation?.canGoBack) globalThis.history.back(); else location.replace('#log');
}

// An exercise was picked from the list or while typing. One already begun is gone on with, unless numbers were typed
function pick(entry) {
  if (s.log) return goOn(!entry.touched && [data.draft, ...s.aside].find(e => e?.ex === entry.ex) || { ...entry, at: Date.now() });
  ui.typed = '';
  ui.split = ui.set = null;
  switchedAt = performance.now();
  change(() => { ui.entry = place().entries.push(toEntry(entry)) - 1; });
  document.getElementById('close').scrollIntoView({ block: 'nearest' });
}

// To the screen of an exercise. One that was begun before waits on the log
function goOn(next) {
  ui.typed = '';
  ui.split = null;
  dayClosed = s.today;
  location.hash = 'doing';
  change(() => {
    const w = place(), { page, ...draft } = next;
    if (next === data.draft) return;
    putAside(w);
    data.aside = data.aside.filter(e => e !== next);
    data.draft = { ...draft, picked: Date.now() };
  });
}

// typed: what stands in the box on the log, maybe with numbers for it already
async function addExercise(name, typed) {
  const answer = ask('New exercise', exerciseForm(name), [['add', 'Add', 'primary'], ['', 'Cancel']]);
  dialog.querySelector('[name=name]').dispatchEvent(new Event('input', { bubbles: true })); // the first guess
  const { value, form } = await answer;
  if (!value) return;
  const ex = { id: store.newId(), name: form.get('name').trim(), aliases: [], group: form.get('group'), oneSided: form.has('oneSided'), load: form.get('load'), added: localDate() };
  if (!s.page) { // on the list of all exercises: on to its own page
    change(() => { data.exercises.push(ex); }, `Added ${ex.name}`);
    location.hash = `#exercises/${ex.id}`;
    return;
  }
  data.exercises.push(ex);
  prepare();
  const [short, sets] = split(typed), after = typed.slice(ex.name.length);
  const longer = ex.name.length > short.length && typed.toLowerCase().startsWith(ex.name.toLowerCase()) && /^(\s|$)/.test(after); // "Hack 2 30kg 8" is "Hack 2", not "Hack"
  const rest = longer ? after.trim() : sets;
  const lone = /^\+?\s*[\d.,]+\s*(kg)?$/i.test(rest) && (ex.load !== 'added' || /[+k.,]/i.test(rest)); // a number alone is the weight, but with body weight the reps
  const line = !lone && S.readAs(ex, rest, s.hist);
  const entry = line ? { ex: ex.id, sets: line.sets, note: line.note, touched: true } : filled(ex.id);
  if (lone) {
    for (const set of entry.sets) set.kg = number(rest);
    entry.touched = true;
    entry.own = ['0-kg'];
  }
  pick(entry);
}

// The form for it: all but the name is guessed from the name, as long as the user has not set it. No name can be there twice
dialog.addEventListener('input', ({ target: el }) => {
  if (el.name !== 'name') return void (el.dataset.own = true);
  const { group, load, oneSided } = el.form.elements, guess = S.guessExercise(el.value), twin = named(el.value);
  if (!group.dataset.own) group.value = guess.group ?? '';
  if (!load.dataset.own) load.value = guess.load;
  if (!oneSided.dataset.own) oneSided.checked = guess.oneSided;
  el.setCustomValidity(!el.value.trim() ? 'It needs a name.' : twin ? `You already have it: ${twin.name}.` : '');
});

// A typed line or a row below it
function take(hit) {
  if (!hit) return;
  if (hit.name) return addExercise(hit.name, ui.typed);
  const { ex } = hit, onlyName = !/\d/.test(ui.typed) || [ex.name, ...ex.aliases ?? []].some(a => plain(a).startsWith(plain(ui.typed))); // a name can hold a number too
  const entry = hit.log || (hit.sets.length && !onlyName) ? { ex: ex.id, sets: structuredClone(hit.sets), note: hit.note, touched: true } : filled(ex.id);
  if (hit.log && s.log) return log(entry);
  pick(entry);
}

// --- Buttons ---

const number = text => {
  const n = parseFloat(text.replace(',', '.').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

// What changes together: the following sets with the same weight, or both sides while they are equal. Not what the user set by itself
function along(entry, { f, i, k }) {
  const set = entry.sets[+i], own = key => entry.own?.includes(key);
  if (f !== 'kg') return f === 'left' && set.right[+k] === set.left[+k] && (+k || !own(`${i}-right`)) ? ['left', 'right'] : [f];
  const end = entry.sets.findIndex((other, j) => j > +i && (other.kg !== set.kg || own(`${j}-kg`)));
  return [...entry.sets.keys()].slice(+i, end < 0 ? undefined : end);
}
function setValue(entry, { f, i, k }, value, which = along(entry, { f, i, k })) {
  for (const x of which) {
    if (f === 'kg') entry.sets[x].kg = value || null;
    else entry.sets[+i][x][+k] = value;
  }
}

// Shows changed numbers without drawing the screen again, so typing and tapping are not disturbed
// from: the box the user changed. What moves along with it lights up for a moment
function showNumbers(editor, entry, typing, from) {
  for (const box of editor.querySelectorAll('.stepper')) {
    const { f, i, k } = box.dataset, input = box.querySelector('input'), set = entry?.sets[+i];
    if (!set || input === typing) continue;
    const text = f === 'kg' ? kgText(set.kg, s.ex(entry.ex)) : num(set[f][+k]);
    if (from && box !== from && input.value !== text) input.animate({ backgroundColor: ['var(--accent)', 'var(--bg)'], color: ['var(--on-accent)', 'var(--text)'] }, 700);
    input.value = text;
  }
  if (!entry) return;
  for (const hint of editor.querySelectorAll('[data-turn]')) hint.textContent = hint.className = turn(entry, +hint.dataset.turn);
  const buttons = editor.querySelector('.small');
  if (ui.set !== null && Math.min(ui.set, entry.sets.length - 1) !== +buttons.dataset.at) buttons.outerHTML = setButtons(s, entry, editor.dataset.target); // only then: a new button under the finger swallows the tap
}

const resort = () => data.workouts.sort((a, b) => a.date.localeCompare(b.date));

// One more line. The button for it stays under the finger, so a second tap does the same again and does not hit Save
function grow(el, work) {
  const { id } = el, { top } = el.getBoundingClientRect();
  change(() => work(entryAt(el)));
  scrollBy(0, document.getElementById(id).getBoundingClientRect().top - top);
}

let tapped = {}; // the number last changed with + or −, and what changes along: fixed while tapping on, so 50 45 can become 40 45
const actions = {
  step(el) {
    const entry = entryAt(el), box = el.closest('.stepper'), at = box.dataset, by = +el.dataset.by, set = entry.sets[+at.i], ex = s.ex(entry.ex);
    const now = at.f === 'kg' ? set.kg ?? 0 : set[at.f][+at.k];
    let next = at.f === 'kg' ? now + by : by > 0 ? Math.floor(now) + by : Math.ceil(now) + by;
    if (at.f === 'kg' && by > 0 && ex.max) next = Math.max(now, Math.min(next, ex.max));
    if (tapped.box !== box) tapped = { box, which: along(entry, at) };
    setValue(entry, at, Math.max(0, Math.round(next * 100) / 100), tapped.which);
    guessOn(entry, at);
    keep();
    showNumbers(editorOf(el), entry, null, box);
  },
  'set-more': el => grow(el, entry => {
    ui.set = entry.sets.length; // the new one
    const { sets } = entry, last = sets.at(-1), less = reps => [Math.max(1, Math.ceil(reps[0]) - 1)];
    sets.push(!last ? filled(entry.ex).sets[0] : isSided(last) ? { kg: last.kg, left: less(last.left), right: less(last.right) } : { kg: last.kg, reps: less(last.reps) });
  }),
  'set-less': el => change(() => {
    const entry = entryAt(el), { sets } = entry;
    sets.pop();
    if (entry.own) entry.own = entry.own.filter(x => parseInt(x) < sets.length);
    if (entry.rest) entry.rest.n = Math.min(entry.rest.n, sets.length);
    ui.split = null;
  }),
  rest: el => grow(el, ({ sets }) => { for (const list of repsOf(sets[el.dataset.i])) list.push(Math.max(1, Math.round(list.at(-1) / 3))); }),
  'rest-less': el => change(() => { // the lowest row, which one arm alone may have
    const lists = repsOf(entryAt(el).sets[el.dataset.i]), n = Math.max(...lists.map(list => list.length));
    for (const list of lists) if (n > 1 && list.length === n) list.pop();
  }),
  split(el) { ui.split = `${editorOf(el).dataset.target}-${entryAt(el).sets.length - 1}`; render(); },

  part(el) { ui.part = ui.part === el.dataset.part ? null : el.dataset.part; render(); },
  choose: el => pick(filled(el.dataset.ex)),
  'go-on': el => goOn(data.aside[el.dataset.i] ?? data.draft),
  hit: el => take(s.hits[+el.dataset.i]),
  new: () => addExercise(capital(split(ui.typed)[0] || ui.search), ui.typed),
  save: () => log(data.draft),
  discard() {
    change(() => { data.draft = null; }, begun(data.draft) && `${lineOf(data.draft)} was not saved`);
    leave();
  },
  leave,
  // Begun on an earlier day and never saved: done or not? Only the user knows
  late(el) {
    const e = data.aside[el.dataset.i], w = data.workouts.find(x => x.id === e.page.id) ?? { ...e.page, entries: [] }, done = 'done' in el.dataset;
    switchedAt = performance.now(); // the next one comes up in the same place
    change(() => {
      data.aside = data.aside.filter(x => x !== e);
      if (!done) return;
      w.entries.push(toEntry(e));
      if (!data.workouts.includes(w)) data.workouts.push(w);
      resort();
    }, `${lineOf(e)} ${done ? `is now in the workout from ${dateText(w.date)}` : 'was not saved'}`);
  },
  async tell(el) {
    timer.asked = true;
    store.saveRest(timer);
    if ('yes' in el.dataset) await Notification.requestPermission();
    render();
  },
  reload: () => location.reload(),
  async install() {
    install.prompt();
    await install.userChoice;
    install = null;
    render();
  },

  open(el) { ui.entry = +el.dataset.i; ui.split = ui.set = null; render(); document.getElementById('close').scrollIntoView({ block: 'nearest' }); },
  close() { ui.entry = null; ui.split = null; render(); },
  up: () => change(() => {
    const { entries } = place(), i = ui.entry;
    [entries[i - 1], entries[i]] = [entries[i], entries[i - 1]];
    ui.entry = i - 1;
  }),
  remove() {
    const text = `Removed ${lineOf(place().entries[ui.entry])}`;
    change(() => { place().entries.splice(ui.entry, 1); ui.entry = null; }, text);
  },

  day() {
    ui.day = !ui.day;
    dayClosed = s.today;
    render();
    if (!ui.day) document.getElementById('next')?.scrollIntoView();
  },
  'day-more'() { ui.day = true; render(); },
  'day-set': el => change(() => {
    const w = place(), { key, value } = el.dataset;
    if (w[key] === +value) delete w[key];
    else w[key] = +value;
  }),
  gs: () => change(() => {
    const w = place();
    if (w.gs === undefined) w.gs = S.usual(data.workouts, x => x.gs, S.dayNo(w.date))[0] ?? 1; else delete w.gs;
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

  'add-past': () => {
    const w = { id: store.newId(), date: s.today, entries: [] };
    change(() => { data.workouts.push(w); resort(); });
    location.hash = `#history/${w.id}`;
  },
  'delete-workout'() {
    const w = place();
    change(() => {
      data.workouts = data.workouts.filter(x => x !== w);
      data.aside = data.aside.filter(e => e.page.id !== w.id);
      if (w.open) data.draft = null;
    }, `Deleted the workout from ${dateText(w.date)}`);
    location.hash = '#history';
  },

  'delete-exercise'() {
    const ex = s.ex(route()[1]);
    change(() => { data.exercises = data.exercises.filter(x => x !== ex); }, `Deleted ${ex.name}`);
    location.hash = '#exercises';
  },
  edit() { ui.edit = !ui.edit; },
  async same() {
    const from = s.ex(route()[1]), to = s.ex(document.getElementById('same').value);
    if (!to) return;
    change(() => {
      for (const e of [...data.workouts.flatMap(w => w.entries), ...data.aside, data.draft]) if (e?.ex === from.id) e.ex = to.id;
      if (from.setup) to.setup = [...new Set([to.setup, from.setup])].filter(Boolean).join('; ');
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
    link.href = URL.createObjectURL(new Blob([backupText()], { type: 'application/json' }));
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

const backupText = () => store.toFile({ ...data, workouts: saved() });
const backedUp = () => change(() => { data.backup = { at: Date.now(), workouts: saved().length }; });

// As .txt, because phones only share a few kinds of files
function shareable() {
  if (!navigator.canShare) return null;
  const file = new File([backupText()], `workouts-${localDate()}.txt`, { type: 'text/plain' });
  return navigator.canShare({ files: [file] }) ? file : null;
}

async function loadFile(file) {
  let read;
  try { read = store.read(await file.text()); } catch (error) { return ask('This file does not work', html`<p>${error.message}</p>`, [['', 'OK', 'primary']]); }
  let next = read;
  if (saved().length || data.exercises.length) {
    const open = unsaved().map(e => s.ex(e.ex).name).join(', ');
    const { value } = await ask('Load this file?', html`<p>The file has ${read.workouts.length} workouts. You have ${saved().length} here.</p>
      ${open && html`<p>Not saved yet, and gone if you replace everything: <b>${open}</b>.</p>`}`,
      [['add', 'Add what is missing here', 'primary'], ['replace', 'Replace everything here', 'danger'], ['', 'Cancel']]);
    if (!value) return;
    if (value === 'add') next = store.merge(data, read);
  }
  const more = next === read ? read.workouts.length : next.workouts.length - data.workouts.length;
  change(() => {
    data = next;
    if (next === read) data.backup = { at: Date.now(), workouts: next.workouts.length }; // now the file holds everything that is here
  }, `${more} workouts loaded`);
  navigator.storage?.persist?.();
}

// --- Events ---

main.addEventListener('click', e => {
  if (performance.now() - switchedAt < 400) return e.preventDefault(); // a double tap must not hit what comes up in place of the first one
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
    const box = el.closest('.stepper');
    setValue(entry, box.dataset, n, el.along);
    guessOn(entry, box.dataset);
    showNumbers(editorOf(el), entry, el, box);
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
  } else if ('date' in d) {
    if (value) change(() => {
      const w = place();
      w.date = value;
      tellAside(w);
      if (w.open) endPage(w);
      delete w.dateGuessed;
      resort();
    });
  } else if ('away' in d) {
    change(() => {
      const w = place();
      if (el.checked) w.away = true; else delete w.away;
      tellAside(w);
      if (!w.open) return;
      prepare();
      // Picked before, no number changed and no set done yet: now the numbers of the other gym
      for (const e of [data.draft, ...s.aside]) if (e && e.touched !== true && !e.rest) e.sets = filled(e.ex).sets;
    });
  } else if ('preNew' in d) {
    if (!value.trim()) return;
    togglePre(place(), value.trim());
    keep();
    setTimeout(render, 250); // not at once: drawing now would swallow the tap that ended the typing
  } else if (d.ex && el.id.startsWith('ex-')) {
    const ex = s.ex(route()[1]), v = el.type === 'checkbox' ? el.checked : ['step', 'max'].includes(d.ex) ? number(value) : value.trim();
    const twin = d.ex === 'name' && !S.isNamed(ex, plain(v)) && named(v); // its own name in other letters is fine
    if (twin) toast(`You already have it: ${twin.name}. "Same as another" below joins the two.`);
    if (d.ex === 'name' && (!v || twin)) return void (el.value = ex.name);
    if (v) ex[d.ex] = v; else delete ex[d.ex];
    main.querySelector('h1').textContent = ex.name;
    keep();
  }
});

// A tapped number empties itself, so typing replaces it. Left empty, the old one comes back.
const shownEntry = el => {
  const { target } = editorOf(el).dataset;
  return target === 'draft' ? data.draft : s.page.entries[+target];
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
  watch();
  ui = { ...freshUi(), search: back ? ui.search : '' };
  render();
  main.focus({ preventScroll: true });
  scrollTo(0, back ? scrolls[was] ?? 0 : 0);
});

// The log stops writing to this page. What was begun and not saved waits on the log until the user says if it was done
function endPage(w) {
  putAside(w);
  delete w.open;
}

// Every day gets a page of its own. After midnight the last one goes on until nothing happened for 3 hours.
// True when it was closed now.
function closeOld() {
  const w = data.workouts.find(x => x.open);
  if (!w || w.date === localDate() || Date.now() - w.open.at < 3 * HOURS) return false;
  dialog.close();
  endPage(w);
  data.workouts = saved();
  keep();
  return true;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  awake = null; // the browser let the screen go when the app was left
  drawRest();
  messages()?.then(list => list.forEach(m => m.close()));
  checkVersion();
  if (closeOld() || s.today !== localDate()) { ui.day ||= dayFirst(); render(); }
});
addEventListener('storage', () => { hideToast(); data = store.load(); render(); }); // changed in another tab

// Asks for a newer version at every start and return, because an installed app is seldom opened anew. Without internet nobody knows if there is one
async function checkVersion() {
  try {
    const worker = await navigator.serviceWorker.register('sw.js');
    await worker.update();
    newest = !worker.installing && !worker.waiting;
  } catch { newest = false; }
  document.getElementById('version')?.replaceChildren(version()); // not render(): that could swallow a tap
}

// A new version of the app is loaded and waits for the next start. The log offers to show it now
navigator.serviceWorker?.addEventListener('controllerchange', () => { news = true; if (route()[0] === 'log' && !ui.typed) render(); });

// Chrome offers to install the app. The log shows a button for it
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; render(); });
addEventListener('appinstalled', () => { install = null; render(); });

globalThis.history.scrollRestoration = 'manual';
closeOld();
watch();
ui = freshUi();
render();
checkVersion();
