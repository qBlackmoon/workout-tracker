// Turns the data into HTML. Nothing in here changes data; app.js does that.
import { isSided, num, search, setsText } from './notation.js';
import * as S from './suggest.js';

// --- HTML that escapes everything put into it ---

class Html { constructor(text) { this.text = text; } toString() { return this.text; } }
const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const put = v => v instanceof Html ? v.text
  : Array.isArray(v) ? v.map(put).join('')
  : v === null || v === undefined || v === false ? ''
  : String(v).replace(/[&<>"']/g, c => ESCAPE[c]);
export const html = (parts, ...values) => new Html(parts.reduce((out, part, i) => out + put(values[i - 1]) + part));

const yes = v => String(!!v); // for aria-pressed, which needs the word "false"
const icon = path => new Html(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`);
const LESS = icon('M5 12h14'), MORE = icon('M12 5v14M5 12h14'), BACK = icon('M15 5l-7 7 7 7'), GO = icon('M9 5l7 7-7 7');

// --- Words ---

export const KIND = { upper: 'Upper body', legs: 'Legs' };
const KIND_DAYS = { upper: 'upper body days', legs: 'leg days' };
const PARTS = { chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', abs: 'Abs',
  lowerback: 'Lower back', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves', hips: 'Hips' };
const LOADS = { total: 'Weight', plates: 'Plates only, without the machine\'s own weight', side: 'Weight per side', added: 'Extra weight on top of your body', assist: 'Help from the machine' };
const KG = { total: 'Weight in kg', plates: 'Plates in kg', side: 'Per side in kg', added: 'Extra kg', assist: 'Help in kg' };
export const CARDIO = { bike: 'Bike', treadmill: 'Treadmill', other: 'Other' };

const format = options => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
const short = format({ weekday: 'short', day: 'numeric', month: 'short' });
const long = format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const month = format({ month: 'long', year: 'numeric' });
const monthShort = format({ month: 'short', year: 'numeric' });
const thisYear = String(new Date().getFullYear());
export const dateText = date => (date.startsWith(thisYear) ? short : long).format(new Date(date)).replace(',', '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function dayText(w) {
  return [
    w.sleep !== undefined && `${num(w.sleep)} h sleep`,
    w.mg !== undefined && `${num(w.mg)} mg caffeine`,
    w.gs !== undefined && `${num(w.gs)} Gamer Supps`,
    ...(w.pre ?? []).map(p => (p.scoops ? `${num(p.scoops)} ` : '') + p.name),
    w.drinks,
  ].filter(Boolean).join(' · ');
}
const cardioText = c => [
  c.min !== undefined && `${num(c.min)} min`, c.level !== undefined && `level ${num(c.level)}`, c.incline !== undefined && `${num(c.incline)} %`,
  c.speed !== undefined && `${num(c.speed)} km/h`, c.kcal !== undefined && `${num(c.kcal)} kcal`, c.note,
].filter(Boolean).join(' · ');

const kindOf = (s, w) => KIND[S.kindOf(w.entries.map(e => e.ex), s.hist.byId)] ?? (w.cardio?.length ? 'Cardio' : 'Workout');

// --- Parts used on several screens ---

const back = (to, name) => html`<a class="back" href="#${to}">${BACK}${name}</a>`;

const stepper = (id, label, value, by, field) => html`<span class="stepper" role="group" aria-label="${label}" data-f="${field.f}" data-i="${field.i}" data-k="${field.k ?? 0}">
  <button type="button" id="${id}-less" data-do="step" data-by="${-by}" aria-label="Less">${LESS}</button>
  <input id="${id}" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" aria-label="${label}" value="${value}">
  <button type="button" id="${id}-more" data-do="step" data-by="${by}" aria-label="More">${MORE}</button>
</span>`;

export const kgText = (kg, ex) => kg !== null ? num(kg) : ex.load === 'added' ? '0' : '';

// Weight and reps of one exercise. target: "draft", or the place in the list of the workout or plan on screen.
function editor(s, entry, target) {
  const ex = s.ex(entry.ex), { sets } = entry;
  const lines = sets.map((set, i) => {
    const weight = i === 0 || set.kg !== sets[i - 1].kg || s.ui.split === `${target}-${i}`;
    const sides = isSided(set) ? ['left', 'right'] : ['reps'], sided = sides.length > 1;
    return html`${weight && html`<div class="line">
        <span class="label">${KG[ex.load] ?? KG.total}${i > 0 && html`<small>from set ${i + 1}</small>`}</span>
        ${stepper(`${target}-kg-${i}`, `${KG[ex.load] ?? KG.total}, set ${i + 1}`, kgText(set.kg, ex), ex.step ?? 2.5, { f: 'kg', i })}
      </div>`}
      ${set[sides[0]].map((_, k) => html`<div class="line ${sided && 'sided'}">
        <span class="label">${k ? 'after a short rest' : `Set ${i + 1}`}</span>
        ${sides.map(f => set[f][k] !== undefined && html`<div class="side">
          ${sided && html`<abbr title="${f}">${f === 'left' ? 'L' : 'R'}</abbr>`}
          ${stepper(`${target}-${f}-${i}-${k}`, `Reps${sided ? ' ' + f : ''}, set ${i + 1}${k ? ', after a short rest' : ''}`, num(set[f][k]), 1, { f, i, k })}
        </div>`)}
      </div>`)}`;
  });
  const last = sets.length - 1, rested = last >= 0 && (sets[last].reps ?? sets[last].left).length > 1;
  return html`<div class="editor" data-target="${target}">
    ${lines}
    <div class="small">
      <button type="button" data-do="set-more" id="${target}-more">+ Set</button>
      ${(last > 0 || rested) && html`<button type="button" data-do="set-less" id="${target}-less">− ${rested ? 'Short rest' : 'Set'}</button>`}
      ${last >= 0 && html`<button type="button" data-do="rest" id="${target}-rest">+ Short rest</button>`}
      ${last > 0 && sets[last].kg === sets[last - 1].kg && s.ui.split !== `${target}-${last}` && html`<button type="button" data-do="split" id="${target}-split">Other weight</button>`}
    </div>
    <label class="field inline">Note <input type="text" id="${target}-note" data-note autocomplete="off" value="${entry.note}"></label>
  </div>`;
}

const settings = ex => html`<label class="field inline">Settings <input type="text" id="setup" data-setup="${ex.id}" autocomplete="off" placeholder="Seat, cable height, grip" value="${ex.setup}"></label>`;

const stuckText = (p, ex) => `No new best for ${plural(p.since, 'workout')}. Best: ${setsText(p.record.sets, ex)} on ${dateText(p.record.date)}.`;

// Why this exercise, what happened last time, and a goal
function facts(s, ex, kind, plan) {
  const g = S.guessSets(ex, s.hist), p = S.progress(ex, s.hist), t = S.timesInLast(s.hist, kind, ex.id);
  if (!g) return html`<p class="why">${s.hist.list.some(w => w.ids.includes(ex.id)) ? 'No sets saved for it yet.' : 'Your first time with it.'}</p>`;
  const planned = plan?.own && plan.entries.some(e => e.ex === ex.id), newest = s.hist.list.findLast(w => w.entries.some(e => e.ex === ex.id && e.sets.length)).date;
  return html`<p class="why">${planned ? 'In your plan. ' : ''}${t.times ? `On ${t.times} of your last ${t.of} ${KIND_DAYS[kind]}.` : `Not on your last ${t.of} ${KIND_DAYS[kind]}.`}</p>
    <dl>
      <dt>Last time</dt><dd>${setsText(g.last.sets, ex)} <small>${dateText(g.last.date)}${g.last.away ? ', another gym' : newest > g.last.date && ', your gym'}</small></dd>
      <dt>Goal</dt><dd>${setsText(g.goal, ex)}${g.up && !p.stuck && html` <small>ready for more weight</small>`}</dd>
    </dl>
    ${p.stuck && !s.hist.away && html`<p class="note">${stuckText(p, ex)}</p>`}`;
}

// The exercises of a workout (w) or plan. A tap opens one to change it.
function entryList(s, entries, w, empty) {
  if (!entries.length) return empty && html`<p class="empty">${empty}</p>`;
  return html`<ul class="list">${entries.map((e, i) => {
    const ex = s.ex(e.ex);
    if (s.ui.entry === i) return html`<li class="open">
      <h3><a href="#exercises/${ex.id}">${ex.name}</a></h3>
      ${editor(s, e, i)}
      <div class="actions">
        <button type="button" class="primary" data-do="close" id="close">Done</button>
        ${i > 0 && html`<button type="button" data-do="up" id="up">Move up</button>`}
        <button type="button" class="danger" data-do="remove" id="remove">Remove</button>
      </div></li>`;
    return html`<li><button type="button" class="row" id="entry-${i}" data-do="open" data-i="${i}">
      <span>${ex.name}${w && S.isBest(ex, e.sets, s.hist, w) && html` <b class="tag good">New best</b>`}${e.note && html`<small>${e.note}</small>`}</span>
      <span class="sets">${setsText(e.sets, ex)}</span></button></li>`;
  })}</ul>`;
}

const typeBox = (s, hint = 'Or type it') => html`<form>
    <input id="type" type="text" enterkeyhint="done" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Type an exercise or a whole line" placeholder="${hint}: Bench 60kg 8 7" value="${s.ui.typed}">
  </form>
  <ul id="hits" class="list">${hitList(s)}</ul>`;

export const hitList = s => html`${s.hits.map((h, i) => html`<li><button type="button" class="row ${h.log && 'strong'}" data-do="hit" data-i="${i}">
  <span>${h.name ? html`New exercise: ${h.name}` : h.log ? html`${s.plan ? 'Save' : 'Add'} ${h.line}` : h.line}</span></button></li>`)}`;

const chips = s => s.next.ranked.length > 0 && html`<div class="chips scroll" role="group" aria-label="Likely next exercises">
  ${s.next.ranked.slice(0, 6).map(r => html`<button type="button" class="chip" id="chip-${r.id}" data-do="choose" data-ex="${r.id}" aria-pressed="${yes(s.draft?.ex === r.id)}">${s.ex(r.id).name}</button>`)}
</div>`;

// Sleep, energy drinks, scoops and the gym of a workout
function dayPart(s, w) {
  if (!s.ui.day) return html`<button type="button" class="row card" data-do="day" id="day"><span>${[w.away && 'Another gym', dayText(w)].filter(Boolean).join(' · ') || 'Add sleep, energy drinks, pre-workout'}</span>${GO}</button>`;
  const at = S.dayNo(w.date);
  const field = (key, label, unit) => {
    const values = S.usual(s.data.workouts, x => x[key], at).sort((a, b) => a - b);
    return html`<fieldset><legend>${label}</legend><div class="chips">
      ${values.map(v => html`<button type="button" class="chip" id="${key}-${v}" data-do="day-set" data-key="${key}" data-value="${v}" aria-pressed="${yes(w[key] === v)}">${num(v)}</button>`)}
      <input class="tiny" type="text" inputmode="decimal" autocomplete="off" id="day-${key}" data-day="${key}" placeholder="${unit}" aria-label="${label}, other number" value="${w[key] === undefined || values.includes(w[key]) ? '' : num(w[key])}">
    </div></fieldset>`;
  };
  const taken = w.pre ?? [], names = [...new Set([...S.usual(s.data.workouts, x => x.pre?.map(p => p.name), at), ...taken.map(p => p.name)])];
  return html`<section class="card">
    ${field('sleep', 'Sleep, hours', 'hours')}
    ${field('mg', 'Energy drinks, mg caffeine', 'mg')}
    ${field('gs', 'Gamer Supps, scoops', 'scoops')}
    <fieldset><legend>Pre-workout</legend><div class="chips">
      ${names.map(n => html`<button type="button" class="chip" data-do="pre" data-name="${n}" id="pre-${n}" aria-pressed="${yes(taken.some(p => p.name === n))}">${n}</button>`)}
      <input class="tiny wide" type="text" autocomplete="off" id="pre-new" data-pre-new placeholder="another one" aria-label="Another pre-workout">
    </div>
    ${taken.map((p, i) => html`<label class="field inline">Scoops of ${p.name} <input type="text" inputmode="decimal" autocomplete="off" id="scoops-${i}" data-scoops="${i}" value="${p.scoops === null ? '' : num(p.scoops)}"></label>`)}</fieldset>
    <label class="check"><input type="checkbox" id="away" data-away ${w.away && 'checked'}> At another gym: keep the weights apart</label>
    <label class="field inline">Note <input type="text" autocomplete="off" id="day-note" data-field="note" value="${w.note}"></label>
    ${w.drinks !== undefined && html`<label class="field inline">Drinks <input type="text" autocomplete="off" id="day-drinks" data-field="drinks" value="${w.drinks}"></label>`}
    <button type="button" class="primary" data-do="day" id="day">Done</button>
  </section>`;
}

const CARDIO_FIELDS = { bike: ['min', 'level', 'kcal'], treadmill: ['min', 'incline', 'speed', 'kcal'], other: ['min', 'kcal'] };
const CARDIO_LABEL = { min: 'Minutes', level: 'Level', incline: 'Incline in %', speed: 'Speed in km/h', kcal: 'kcal' };
function cardioPart(s, w) {
  return html`<ul class="list">${(w.cardio ?? []).map((c, i) => s.ui.cardio !== i
    ? html`<li><button type="button" class="row" id="cardio-${i}" data-do="cardio-open" data-i="${i}"><span>${CARDIO[c.kind] ?? 'Cardio'}</span><span class="sets">${cardioText(c)}</span></button></li>`
    : html`<li class="open"><div class="chips" role="group" aria-label="Kind of cardio">${Object.entries(CARDIO).map(([kind, name]) => html`<button type="button" class="chip" id="kind-${kind}" data-do="cardio-kind" data-kind="${kind}" aria-pressed="${yes(c.kind === kind)}">${name}</button>`)}</div>
      ${(CARDIO_FIELDS[c.kind] ?? CARDIO_FIELDS.other).map(f => html`<label class="field inline">${CARDIO_LABEL[f]} <input type="text" inputmode="decimal" autocomplete="off" id="c-${f}" data-cardio="${f}" value="${c[f] === undefined ? '' : num(c[f])}"></label>`)}
      <label class="field inline">Note <input type="text" autocomplete="off" id="c-note" data-cardio="note" value="${c.note}"></label>
      <div class="actions"><button type="button" class="primary" data-do="cardio-close" id="cardio-close">Done</button><button type="button" class="danger" data-do="cardio-remove" id="cardio-remove">Remove</button></div></li>`)}</ul>
    <button type="button" data-do="cardio-add" id="cardio-add">Add cardio</button>`;
}

const loadFile = look => html`<label class="button ${look}">Load a file<input type="file" data-file></label>`;

// --- Today ---

function kindWhy({ guess, kind }) {
  if (!guess || guess.sinceLegs === null || guess.sinceLegs === undefined) return '';
  const legs = guess.sinceLegs ? `Legs were ${plural(guess.sinceLegs, 'day')} ago` : 'You already trained legs today';
  return guess.uppers ? `${legs}, with ${plural(guess.uppers, 'upper body day')} since then.` : `${legs}${kind === 'upper' ? ', so upper body is next' : ''}.`;
}
const likeWhy = p => p.like && (p.ago === 1 ? `The same as on ${dateText(p.like)}.` : `Like ${dateText(p.like)}, because you ${p.ago === 2 ? 'switch between two' : 'rotate your'} workouts.`);

const planLines = (s, entries) => html`<ul class="lines">${entries.map(e => html`<li><span>${s.ex(e.ex).name}</span><span class="sets">${setsText(e.sets, s.ex(e.ex))}</span></li>`)}</ul>`;

function today(s) {
  if (s.open) return workout(s, s.open);
  if (!s.data.workouts.length && !s.data.exercises.length) return html`<h1>Workout tracker</h1>
    <section class="card"><h2>Bring in your history</h2>
      <p>Load the file made from your notes. From it, the app guesses your next workout, the weights and the reps.</p>
      <div class="actions">${loadFile('primary')}<button type="button" data-do="start">Start without it</button></div>
    </section>`;
  const p = s.plan, done = s.data.workouts.filter(w => w.date === s.today), other = p.kind === 'legs' ? 'upper' : 'legs';
  return html`<header><h1>Today</h1><p>${dateText(s.today)}</p></header>
    ${s.backupDue && html`<section class="card warn"><p>${s.data.backup ? `Your last backup is from ${dateText(new Date(s.data.backup.at).toISOString().slice(0, 10))}.` : 'You have no backup yet.'} Your workouts are only on this phone.</p><a class="button" href="#backup">Make a backup</a></section>`}
    ${done.map(w => html`<a class="row card" href="#history/${w.id}"><span><b>Done today: ${kindOf(s, w)}</b><small>${plural(w.entries.length, 'exercise')}</small></span>${GO}</a>`)}
    ${done.length && !s.ui.again ? html`<button type="button" data-do="again">Another workout today</button>` : html`<section class="card">
      <h2>${p.own && !p.entries.length ? 'Rest day' : KIND[p.kind]}${p.own && html` <b class="tag">Your plan</b>`}</h2>
      ${!p.own && html`<p class="why">${kindWhy(p)} ${p.entries.length > 0 && likeWhy(p)}</p>`}
      ${planLines(s, p.entries)}
      <div class="actions"><button type="button" class="primary" data-do="start" id="start">Start workout</button>
      <button type="button" data-do="switch" id="switch">${KIND[other]} instead</button></div>
    </section>`}`;
}

function workout(s, w) {
  const ex = s.draft && s.ex(s.draft.ex);
  return html`<header><h1>${KIND[s.next.kind]}</h1><p>${dateText(w.date)}</p></header>
    ${dayPart(s, w)}
    <section class="card" id="next">
      <h2>Next exercise</h2>
      ${chips(s)}
      ${typeBox(s)}
      ${ex && html`<h3><a href="#exercises/${ex.id}">${ex.name}</a></h3>
        ${facts(s, ex, s.next.kind, s.plan)}
        ${settings(ex)}
        ${editor(s, s.draft, 'draft')}
        <button type="button" class="primary save" data-do="save" id="save">Save</button>`}
    </section>
    <section class="card"><h2>Done so far</h2>
      ${entryList(s, w.entries, w, 'Nothing yet.')}
      ${cardioPart(s, w)}
    </section>
    <button type="button" data-do="finish" id="finish">Finish workout</button>`;
}

// --- Plan ---

const dayName = (s, date) => date === s.today ? `Today, ${dateText(date)}` : date === S.dateOf(s.day + 1) ? `Tomorrow, ${dateText(date)}` : dateText(date);

function plan(s, date) {
  if (date) return planDay(s, date);
  return html`<header><h1>Plan</h1></header>
    <p class="intro">Filled in from how you usually train. Tap a day to change it.</p>
    ${s.days.map(p => html`<a class="card day" href="#plan/${p.date}"><h2>${dayName(s, p.date)} <b class="tag">${p.own ? 'Your plan' : 'Guess'}</b></h2>
      <p>${p.own && !p.entries.length ? 'Rest day' : KIND[p.kind]}</p>${planLines(s, p.entries)}</a>`)}
    ${!s.days.length && html`<p class="empty">Once you have logged a few workouts, the coming days show up here.</p>`}
    <label class="field card">Plan another day <input type="date" data-plan-day min="${s.today}"></label>`;
}

function planDay(s, date) {
  const p = s.planDay;
  if (!p) return html`${back('plan', 'Plan')}<p class="empty">There is nothing left to plan for this day.</p>`;
  const other = p.kind === 'legs' ? 'upper' : 'legs';
  return html`${back('plan', 'Plan')}
    <header><h1>${dateText(date)}</h1><p>${p.own ? 'Your plan' : 'Guess'}</p></header>
    <section class="card"><h2>${p.own && !p.entries.length ? 'Rest day' : KIND[p.kind]}</h2>
      ${!p.own && html`<p class="why">${likeWhy(p)}</p>`}
      ${entryList(s, p.entries)}
    </section>
    <section class="card"><h2>Add an exercise</h2>${chips(s)}${typeBox(s)}</section>
    <div class="actions">
      ${s.rest.length > 0 && html`<button type="button" data-do="plan-fill" id="plan-fill">Fill in the rest</button>`}
      ${p.own ? html`<button type="button" data-do="plan-reset" id="plan-reset">Back to the guess</button>` : html`
        <button type="button" data-do="plan-keep" id="plan-keep">Keep as my plan</button>
        <button type="button" data-do="plan-switch" data-kind="${other}" id="plan-switch">${KIND[other]} instead</button>`}
      ${p.entries.length > 0 && html`<button type="button" data-do="plan-rest" id="plan-rest">Rest day</button>`}
    </div>`;
}

// --- History ---

function history(s, id) {
  if (id) return past(s, id);
  const saved = s.data.workouts.filter(w => !w.open).reverse();
  let before = '';
  return html`<header><h1>History</h1><p>${plural(saved.length, 'workout')}</p></header>
    <div class="actions"><button type="button" data-do="add-past" id="add-past">Add a past workout</button><a class="button" href="#backup">Backup</a></div>
    ${!saved.length && html`<p class="empty">Your workouts show up here.</p>`}
    ${saved.map(w => {
      const title = month.format(new Date(w.date)), head = title !== before && html`<h2 class="month">${title}</h2>`;
      before = title;
      return html`${head}<a class="row card" href="#history/${w.id}"><span><b>${dateText(w.date)}</b> ${kindOf(s, w)}${w.away && html` <b class="tag">Another gym</b>`}<small>${w.entries.map(e => s.ex(e.ex).name).join(', ') || (w.cardio ?? []).map(c => CARDIO[c.kind]).join(', ')}</small></span>${GO}</a>`;
    })}`;
}

function past(s, id) {
  const w = s.data.workouts.find(x => x.id === id);
  if (!w) return html`${back('history', 'History')}<p class="empty">This workout is gone.</p>`;
  const added = !w.entries.length && !w.cardio?.length; // just added: the date comes first
  const date = html`<label class="field card">Date <input type="date" data-date required max="${s.today}" value="${w.date}"></label>`;
  const lines = [w.raw, ...w.entries.map(e => e.raw), ...(w.cardio ?? []).map(c => c.raw)].filter(Boolean);
  return html`${back('history', 'History')}
    <header><h1>${dateText(w.date)}</h1><p>${kindOf(s, w)}</p></header>
    ${added && date}
    ${dayPart(s, w)}
    <section class="card"><h2>Exercises</h2>${entryList(s, w.entries, w, 'Nothing yet.')}</section>
    <section class="card"><h2>Add something</h2>${typeBox(s, 'Type it')}${cardioPart(s, w)}</section>
    ${!added && date}
    ${w.dateGuessed && html`<p class="note">Your notes had no date here, so this one is a guess.</p>`}
    ${lines.length > 0 && html`<details class="card"><summary>As written in your notes</summary>${lines.map(l => html`<p>${l}</p>`)}</details>`}
    <button type="button" class="danger" data-do="delete-workout" id="delete">Delete workout</button>`;
}

// --- Exercises ---

export function exerciseList(s) {
  const last = new Map();
  for (const w of s.hist.list) for (const e of w.entries) last.set(e.ex, { date: w.date, sets: e.sets, away: w.away });
  const at = ex => last.get(ex.id)?.date ?? '';
  const stuck = ex => { const p = S.progress(ex, s.hist); return p.stuck && s.day - p.points.at(-1).day < 60; };
  const rows = s.ui.search ? search(s.ui.search, s.data.exercises).map(h => h.ex) : [...s.data.exercises].sort((a, b) => (a.retired ? 1 : 0) - (b.retired ? 1 : 0) || at(b).localeCompare(at(a)) || a.name.localeCompare(b.name));
  if (!rows.length) return html`<p class="empty">${s.ui.search ? 'No exercise fits.' : 'Exercises show up here once you log them.'}</p>`;
  return html`<ul class="list card">${rows.map(ex => html`<li><a class="row" href="#exercises/${ex.id}">
    <span>${ex.name}${ex.retired ? html` <b class="tag">Not used any more</b>` : stuck(ex) && html` <b class="tag bad">No progress lately</b>`}
      <small>${at(ex) ? [setsText(last.get(ex.id).sets, ex), dateText(at(ex)), last.get(ex.id).away && 'another gym'].filter(Boolean).join(' · ') : 'Not done yet'}</small></span>${GO}</a></li>`)}</ul>`;
}

function exercises(s, id) {
  if (id) return exercise(s, id);
  return html`<header><h1>Exercises</h1></header>
    <label class="field card">Search <input type="search" id="search" data-search autocomplete="off" value="${s.ui.search}"></label>
    <div id="found">${exerciseList(s)}</div>`;
}

const select = (name, options, value) => html`<select data-ex="${name}" id="ex-${name}">${Object.entries(options).map(([v, text]) => html`<option value="${v}" ${v === value && 'selected'}>${text}</option>`)}</select>`;

function exercise(s, id) {
  const ex = s.ex(id);
  if (!ex) return html`${back('exercises', 'Exercises')}<p class="empty">This exercise is gone.</p>`;
  const p = S.progress(ex, s.hist), g = S.guessSets(ex, s.hist);
  const all = s.hist.list.flatMap(w => w.entries.filter(e => e.ex === id).map(e => ({ ...e, date: w.date, away: w.away }))).reverse();
  const number = (name, label, hint) => html`<label class="field inline">${label} <input type="text" inputmode="decimal" autocomplete="off" id="ex-${name}" data-ex="${name}" placeholder="${hint}" value="${ex[name] === undefined ? '' : num(ex[name])}"></label>`;
  return html`${back('exercises', 'Exercises')}
    <header><h1>${ex.name}</h1><p>${PARTS[ex.group]}</p></header>
    <section class="card"><h2>My machine settings</h2>${settings(ex)}</section>
    ${g && !g.last.away && html`<section class="card"><h2>Progress</h2>
      <dl><dt>Best</dt><dd>${p.record ? html`${setsText(p.record.sets, ex)} <small>${dateText(p.record.date)}</small>` : ex.since ? 'Nothing to compare since the change yet' : 'Unknown, the weights are missing'}</dd>
        <dt>Goal</dt><dd>${setsText(g.goal, ex)}${g.up && !p.stuck && html` <small>ready for more weight</small>`}</dd></dl>
      ${p.stuck && html`<p class="note">${stuckText(p, ex)}</p>`}
      ${ex.since && html`<p class="why">Counted from ${dateText(ex.since)}, when you changed how you do it.</p>`}
      ${chart(p.points, ex, s.width)}</section>`}
    <section class="card"><h2>All workouts</h2>${all.length ? html`<ul class="lines">${all.map(e => html`<li><span>${dateText(e.date)}${e.away && html` <small>another gym</small>`}</span><span class="sets">${setsText(e.sets, ex) || e.note}</span></li>`)}</ul>` : html`<p class="empty">Not done yet.</p>`}</section>
    <details class="card" ${s.ui.edit && 'open'}><summary data-do="edit">Change this exercise</summary>
      <label class="field">Name <input type="text" autocomplete="off" id="ex-name" data-ex="name" value="${ex.name}"></label>
      <label class="field">Body part ${select('group', PARTS, ex.group)}</label>
      <label class="field">The kg mean ${select('load', LOADS, ex.load)}</label>
      ${number('step', 'Smallest jump in kg', '2.5')}
      ${number('max', 'Heaviest weight in kg', 'none')}
      <label class="check"><input type="checkbox" data-ex="oneSided" id="ex-oneSided" ${ex.oneSided && 'checked'}> One arm or leg at a time</label>
      <label class="check"><input type="checkbox" data-ex="retired" id="ex-retired" ${ex.retired && 'checked'}> Not used any more, never suggest it</label>
      <label class="field">Compare only from <input type="date" data-ex="since" id="ex-since" max="${s.today}" value="${ex.since}"></label>
      <label class="field">Same as another <select id="same"><option value="">Choose</option>${s.data.exercises.filter(x => x !== ex).sort((a, b) => a.name.localeCompare(b.name)).map(x => html`<option value="${x.id}">${x.name}</option>`)}</select></label>
      <button type="button" data-do="same">Move all workouts there</button>
    </details>`;
}

// One line: the best set of each day, compared with the best day ever. The list of workouts below it holds the numbers.
function chart(points, ex, width) {
  if (points.length < 2) return '';
  const H = 170, left = 42, right = 14, top = 12, bottom = 26;
  const first = points[0].day, span = points.at(-1).day - first || 1;
  const low = Math.min(90, Math.floor(Math.min(...points.map(p => p.percent)) / 10) * 10);
  const x = p => +(left + (width - left - right) * (p.day - first) / span).toFixed(1);
  const y = percent => +(top + (H - top - bottom) * (100 - percent) / (100 - low)).toFixed(1);
  const marks = points.map(p => ({ x: x(p), y: y(p.percent), text: `${dateText(p.date)}: ${setsText(p.sets, ex)}, ${Math.round(p.percent)} %` }));
  const end = marks.at(-1);
  return html`<figure>
    <figcaption>Strength, your best day is 100 %</figcaption>
    <output id="read">${end.text}</output>
    <svg class="chart" data-chart="${JSON.stringify(marks)}" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" role="img" aria-label="Strength of ${ex.name} from ${dateText(points[0].date)} to ${dateText(points.at(-1).date)}. The list below has every workout.">
      ${[100, (100 + low) / 2, low].map(t => html`<line class="grid" x1="${left}" x2="${width - right}" y1="${y(t)}" y2="${y(t)}"/><text x="${left - 6}" y="${y(t) + 4}" text-anchor="end">${num(t)}</text>`)}
      <text x="${left}" y="${H - 6}">${monthShort.format(new Date(points[0].date))}</text>
      <text x="${width - right}" y="${H - 6}" text-anchor="end">${monthShort.format(new Date(points.at(-1).date))}</text>
      <polyline points="${marks.map(m => `${m.x},${m.y}`).join(' ')}"/>
      <line class="cross" id="cross" x1="${end.x}" x2="${end.x}" y1="${top}" y2="${H - bottom}"/>
      <circle id="dot" cx="${end.x}" cy="${end.y}" r="5"/>
    </svg></figure>`;
}

// --- Backup ---

function backup(s) {
  const b = s.data.backup;
  return html`${back('history', 'History')}
    <header><h1>Backup</h1></header>
    <section class="card"><h2>Save a copy</h2>
      <p>Your workouts are only on this phone, and clearing the browser's data deletes them. Keep a copy somewhere else, like your Google Drive.</p>
      <p>${b ? `Last copy: ${dateText(new Date(b.at).toISOString().slice(0, 10))}, ${plural(b.workouts, 'workout')}.` : 'No copy saved yet.'}</p>
      <div class="actions">${s.canShare && html`<button type="button" class="primary" data-do="share" id="share">Send a copy</button>`}
        <button type="button" class="${!s.canShare && 'primary'}" data-do="download" id="download">Save as a file</button></div>
    </section>
    <section class="card"><h2>Bring back a copy</h2><p>Loads a file made here, or the one made from your notes.</p><div class="actions">${loadFile('')}</div></section>`;
}

// --- Dialog for a new exercise ---

export const exerciseForm = (name, guess) => html`<label class="field">Name <input type="text" name="name" required autocomplete="off" value="${name}"></label>
  <label class="field">Body part <select name="group">${Object.entries(PARTS).map(([v, t]) => html`<option value="${v}" ${v === guess.group && 'selected'}>${t}</option>`)}</select></label>
  <label class="field">The kg mean <select name="load">${Object.entries(LOADS).map(([v, t]) => html`<option value="${v}" ${v === guess.load && 'selected'}>${t}</option>`)}</select></label>
  <label class="check"><input type="checkbox" name="oneSided" ${guess.oneSided && 'checked'}> One arm or leg at a time</label>`;

export const screens = { today, plan, history, exercises, backup };
