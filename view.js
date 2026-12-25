// Turns the data into HTML. Nothing in here changes data; app.js does that.
import { isSided, num, repsOf, search, setsText } from './notation.js';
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

const KIND = { upper: 'Upper body', legs: 'Legs' };
const PARTS = { chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', abs: 'Abs',
  lowerback: 'Lower back', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves', hips: 'Hips' };
// The buttons to look for an exercise by part of the body
const REGIONS = { Chest: ['chest'], Back: ['back', 'lowerback'], Shoulders: ['shoulders'], Arms: ['biceps', 'triceps', 'forearms'], Legs: ['quads', 'hamstrings', 'calves', 'hips'], Abs: ['abs'] };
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

// Does this set show a weight of its own?
const apart = (s, { sets, own }, target, i) => !i || sets[i].kg !== sets[i - 1].kg || s.ui.split === `${target}-${i}` || own?.includes(`${i}-kg`);

// A hint for those who use the rest timer
export function turn(entry, i) {
  const n = entry.rest && S.setsDone(entry);
  return i < n ? 'done' : i === n ? 'next' : '';
}

// Below the sets. A short rest belongs to the set the user is at: the one with the reps they changed last, or the next one after a rest
export function setButtons(s, entry, target) {
  const { sets, rest } = entry, last = sets.length - 1, at = Math.min(s.ui.set ?? rest?.n ?? last, last), set = sets[at], where = last > 0 && `, set ${at + 1}`;
  return html`<div class="small" data-at="${at}">
      <button type="button" data-do="set-more" id="${target}-more">+ Set</button>
      ${set && html`<button type="button" data-do="rest" data-i="${at}" id="${target}-rest">+ Short rest${where}</button>`}
      ${last > 0 && html`<button type="button" data-do="set-less" id="${target}-less">− Set</button>`}
      ${last > 0 && !apart(s, entry, target, last) && html`<button type="button" data-do="split" id="${target}-split">Other weight</button>`}
      ${set && repsOf(set).some(list => list.length > 1) && html`<button type="button" data-do="rest-less" data-i="${at}" id="${target}-rest-less">− Short rest${where}</button>`}
    </div>`;
}

// Weight and reps of one exercise. target: "draft", or the place in the list of the workout on screen.
function editor(s, entry, target) {
  const ex = s.ex(entry.ex), { sets } = entry;
  const lines = sets.map((set, i) => {
    const sides = isSided(set) ? ['left', 'right'] : ['reps'], sided = sides.length > 1;
    return html`${apart(s, entry, target, i) && html`<div class="line">
        <span class="label">${KG[ex.load] ?? KG.total}${i > 0 && html`<small>from set ${i + 1}</small>`}</span>
        ${stepper(`${target}-kg-${i}`, `${KG[ex.load] ?? KG.total}, set ${i + 1}`, kgText(set.kg, ex), ex.step ?? 2.5, { f: 'kg', i })}
      </div>`}
      ${Array.from({ length: Math.max(...repsOf(set).map(list => list.length)) }, (_, k) => html`<div class="line ${sided && 'sided'}">
        <span class="label">${k ? 'short rest' : html`Set ${i + 1} <small data-turn="${i}" class="${turn(entry, i)}">${turn(entry, i)}</small>`}</span>
        ${sides.map(f => html`<div class="side">${set[f][k] !== undefined && html`
          ${sided && html`<abbr title="${f}">${f === 'left' ? 'L' : 'R'}</abbr>`}
          ${stepper(`${target}-${f}-${i}-${k}`, `Reps${sided ? ' ' + f : ''}, set ${i + 1}${k ? ', after a short rest' : ''}`, num(set[f][k]), 1, { f, i, k })}`}
        </div>`)}
      </div>`)}`;
  });
  return html`<div class="editor" data-target="${target}">
    ${lines}
    ${setButtons(s, entry, target)}
    <label class="field inline">Note <input type="text" id="${target}-note" data-note autocomplete="off" value="${entry.note}"></label>
  </div>`;
}

const settings = ex => html`<label class="field">Settings <textarea id="setup" data-setup="${ex.id}" rows="1" autocomplete="off" placeholder="Seat, height, grip">${ex.setup}</textarea></label>`;

const stuckText = (p, ex) => `No new best for ${plural(p.since, 'workout')}. Best: ${setsText(p.record.sets, ex)} on ${dateText(p.record.date)}.`;

// What happened last time, and a goal
function facts(s, ex) {
  const g = S.guessSets(ex, s.hist), p = S.progress(ex, s.hist);
  if (!g) return html`<p class="why">${s.hist.list.some(w => w.ids.includes(ex.id)) ? 'No sets saved for it yet.' : 'Your first time with it.'}</p>`;
  const newest = s.hist.list.findLast(w => w.entries.some(e => e.ex === ex.id && e.sets.length)).date;
  return html`<dl>
      <dt>Last time</dt><dd>${setsText(g.last.sets, ex)} <small>${dateText(g.last.date)}${g.last.away ? ', another gym' : newest > g.last.date && ', your gym'}</small>${g.last.note && html`<small class="said">${g.last.note}</small>`}</dd>
      <dt>Goal</dt><dd>${setsText(g.goal, ex)}${g.up && !p.stuck && html` <small>ready for more weight</small>`}</dd>
    </dl>`;
}

// The exercises of a workout. A tap opens one to change it.
function entryList(s, w) {
  if (!w.entries.length) return html`<p class="empty">Nothing yet.</p>`;
  return html`<ul class="list">${w.entries.map((e, i) => {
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
      <span>${ex.name}${S.isBest(ex, e.sets, s.hist, w) && html` <b class="tag good">New best</b>`}${e.note && html`<small>${e.note}</small>`}</span>
      <span class="sets">${setsText(e.sets, ex)}</span></button></li>`;
  })}</ul>`;
}

// Without typed text: what may come next. With it: what it may mean
const typeBox = s => html`<form>
    <input id="type" type="text" enterkeyhint="done" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Type an exercise or a whole line" placeholder="Type it: Bench 60kg 8 7" value="${s.ui.typed}">
  </form>
  <div id="hits">${hitList(s)}</div>
  <button type="button" data-do="new" id="new">Add a new exercise</button>`;

export const hitList = s => html`${s.ui.typed ? html`<ul class="list">${s.hits.map((h, i) => html`<li><button type="button" class="row ${h.log && 'strong'}" data-do="hit" data-i="${i}">
  <span>${h.name ? html`New exercise: ${h.name}` : h.log ? html`${s.log ? 'Save' : 'Add'} ${h.line}` : h.line}</span></button></li>`)}</ul>` : s.log && s.data.exercises.length > 0 && offers(s)}`;

function lastDone(s, ex) {
  const last = s.hist.list.findLast(w => w.ids.includes(ex.id)), days = last && S.dayNo(s.page.date) - last.day;
  return !last ? 'Not done yet' : days < 1 ? 'Today' : days < 30 ? `${plural(days, 'day')} ago` : dateText(last.date);
}

// Days since these parts of the body had their turn, 0 for this page
function daysSince(s, groups) {
  const has = ids => ids.some(id => groups.includes(s.ex(id)?.group)), last = s.hist.list.findLast(w => has(w.ids));
  return has(s.page.entries.map(e => e.ex)) ? 0 : last && Math.max(0, S.dayNo(s.page.date) - last.day);
}

// The likeliest exercises, or all for one part of the body, each with the sets the user will probably do
function offers(s) {
  const { exercises, draft } = s.data, region = REGIONS[s.ui.part], here = [draft, ...s.aside, ...s.page.entries].map(e => e?.ex);
  const left = exercises.filter(ex => !ex.retired && !here.includes(ex.id));
  const fits = region ? left.filter(ex => region.includes(ex.group)).sort((a, b) => s.chance(b.id) - s.chance(a.id)) : s.ranked.map(r => s.ex(r.id)).filter(ex => left.includes(ex));
  const fresh = left.filter(ex => ex.added >= s.page.date && (!region || fits.includes(ex))).slice(-3); // just added, so it is probably next
  const list = [...new Set([...fresh, ...fits])].slice(0, region ? undefined : 6);
  const parts = Object.keys(REGIONS).filter(name => left.some(ex => REGIONS[name].includes(ex.group)));
  const ago = days => days !== undefined && html`<small>${days ? `${days} d` : 'today'}</small>`;
  return html`${parts.length > 0 && html`<div class="parts" role="group" aria-label="Part of the body, days since the last time">${parts.map(name => html`<button type="button" class="chip" id="part-${name}" data-do="part" data-part="${name}" aria-pressed="${yes(s.ui.part === name)}">${name}${ago(daysSince(s, REGIONS[name]))}</button>`)}</div>`}
    <ul class="list">${list.map(ex => html`<li><button type="button" class="row" id="offer-${ex.id}" data-do="choose" data-ex="${ex.id}">
      <span>${ex.name}<small>${lastDone(s, ex)}</small></span><span class="sets">${setsText(S.guessSets(ex, s.hist)?.sets ?? [], ex)}</span></button></li>`)}</ul>`;
}

// Sleep, energy drinks, scoops and the gym of a workout
function dayPart(s, w) {
  if (!s.ui.day) return html`<button type="button" class="row card" data-do="day" id="day"><span>${[w.away && 'Another gym', dayText(w)].filter(Boolean).join(' · ') || 'Add sleep, energy drinks, pre-workout'}</span>${GO}</button>`;
  const usual = value => S.usual(s.data.workouts, value, S.dayNo(w.date));
  const field = (key, label, values) => html`<fieldset><legend>${label}</legend><div class="chips even">
      ${values.map(v => html`<button type="button" class="chip" id="${key}-${v}" data-do="day-set" data-key="${key}" data-value="${v}" aria-pressed="${yes(w[key] === v)}">${num(v)}</button>`)}
      <input type="text" inputmode="decimal" autocomplete="off" id="day-${key}" data-day="${key}" placeholder="…" aria-label="${label}, other number" value="${w[key] === undefined || values.includes(w[key]) ? '' : num(w[key])}">
    </div></fieldset>`;
  const taken = w.pre ?? [], names = [...new Set([...usual(x => x.pre?.map(p => p.name)), ...taken.map(p => p.name)])];
  return html`<section class="card">
    ${field('sleep', 'Sleep, hours', [5, 6, 7, 8, 9, 10, 11])}
    ${field('mg', 'Energy drinks, mg caffeine', usual(x => x.mg).sort((a, b) => a - b))}
    <fieldset><legend>Pre-workout</legend><div class="chips">
      ${names.map(n => html`<button type="button" class="chip" data-do="pre" data-name="${n}" id="pre-${n}" aria-pressed="${yes(taken.some(p => p.name === n))}">${n}</button>`)}
      <button type="button" class="chip" data-do="gs" id="gs" aria-pressed="${yes(w.gs !== undefined)}">Gamer Supps</button>
      <input class="tiny" type="text" autocomplete="off" id="pre-new" data-pre-new placeholder="…" aria-label="Another pre-workout">
    </div>
    ${taken.map((p, i) => html`<label class="field inline">Scoops of ${p.name} <input type="text" inputmode="decimal" autocomplete="off" id="scoops-${i}" data-scoops="${i}" value="${p.scoops === null ? '' : num(p.scoops)}"></label>`)}
    ${w.gs !== undefined && html`<label class="field inline">Scoops of Gamer Supps <input type="text" inputmode="decimal" autocomplete="off" id="day-gs" data-day="gs" value="${num(w.gs)}"></label>`}</fieldset>
    ${s.ui.day !== 'short' && html`<label class="check"><input type="checkbox" id="away" data-away ${w.away && 'checked'}> At another gym: keep the weights apart</label>
    <label class="field inline">Note <input type="text" autocomplete="off" id="day-note" data-field="note" value="${w.note}"></label>
    ${w.drinks !== undefined && html`<label class="field inline">Drinks <input type="text" autocomplete="off" id="day-drinks" data-field="drinks" value="${w.drinks}"></label>`}`}
    <div class="actions"><button type="button" class="primary" data-do="day" id="day">Done</button>${s.ui.day === 'short' && html`<button type="button" data-do="day-more" id="day-more">Another gym, note</button>`}</div>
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

// --- The log: the page of today ---

const INSTALL = {
  button: () => html`<p>Then it has its own icon and opens without the browser around it.</p>
    <button type="button" class="primary" data-do="install" id="install">Install</button>`,
  // An address only Android understands: it opens this page in Chrome
  brave: () => html`<p>Brave can only make a shortcut, Chrome can install it. What you have logged here stays in Brave: save a backup first, then load it there.</p>
    <div class="actions"><a class="button" href="#backup">Backup</a><a class="button primary" href="intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end">Open in Chrome</a></div>`,
};

// An exercise that was begun and can be gone on with. i: its place among those put aside. Which set is next is told by the rests
const goOn = (s, e, i) => html`<button type="button" class="row card strong" id="go-${i ?? 'on'}" data-do="go-on" data-i="${i}">
  <span>Go on: ${s.ex(e.ex).name}<small>${e.rest && S.setsDone(e) < e.sets.length ? `Set ${S.setsDone(e) + 1} is next` : 'Not saved yet'}</small></span><span class="sets">${setsText(e.sets, s.ex(e.ex))}</span></button>`;

function log(s) {
  const { data, page, aside } = s;
  return html`<header><h1>${dateText(page.date)}</h1></header>
    ${s.news && html`<button type="button" class="row card strong" data-do="reload" id="news"><span>New version ready<small>Tap to use it. Everything you logged stays.</small></span>${GO}</button>`}
    ${data.aside.map((e, i) => !aside.includes(e) && html`<section class="card warn"><p>Not saved on ${dateText(e.page.date)}: <b>${s.ex(e.ex).name} ${setsText(e.sets, s.ex(e.ex))}</b></p>
      <div class="actions"><button type="button" data-do="late" data-i="${i}" data-done id="late-${i}">Save it</button><button type="button" class="danger" data-do="late" data-i="${i}" id="late-no-${i}">Don't save</button></div></section>`)}
    ${s.askRest && html`<section class="card"><p>Show a message when a rest is over and you are in another app?</p>
      <div class="actions"><button type="button" data-do="tell" data-yes id="tell-yes">Yes</button><button type="button" data-do="tell" id="tell-no">No</button></div></section>`}
    ${!page.entries.length && html`
      ${s.install && html`<section class="card"><h2>Get this as an app</h2>${INSTALL[s.install]()}</section>`}
      ${!data.exercises.length && html`<section class="card"><h2>Bring in your history</h2>
        <p>Load the file made from your notes. From it, the app guesses what you log next, with weights and reps.</p>${loadFile('primary')}</section>`}
      ${s.backupDue && html`<section class="card warn"><p>${data.backup ? `Your last backup is from ${dateText(new Date(data.backup.at).toISOString().slice(0, 10))}.` : 'You have no backup yet.'} Your workouts are only on this phone.</p><a class="button" href="#backup">Make a backup</a></section>`}`}
    ${dayPart(s, page)}
    ${data.draft && goOn(s, data.draft)}${data.aside.map((e, i) => aside.includes(e) && goOn(s, e, i))}
    <section class="card" id="next"><h2>Next exercise</h2>${typeBox(s)}</section>
    <section class="card"><h2>Done so far</h2>${entryList(s, page)}${cardioPart(s, page)}</section>
    <p><small id="version">${s.version}</small></p>`;
}

// The exercise being done right now
function doing(s) {
  const { draft } = s.data, ex = s.ex(draft.ex);
  return html`<button type="button" class="back" data-do="leave" id="leave">${BACK}Log</button>
    <header><h1><a href="#exercises/${ex.id}">${ex.name}</a></h1></header>
    <section class="card">
      ${facts(s, ex)}
      ${ex.setup && settings(ex)}
      ${editor(s, draft, 'draft')}
      ${!ex.setup && settings(ex)}
      <button type="button" class="primary save" data-do="save" id="save">Save</button>
      <button type="button" class="danger" data-do="discard" id="discard">Don't save</button>
    </section>`;
}

// --- History ---

function history(s, id) {
  if (id) return past(s, id);
  let before = '';
  return html`<header><h1>History</h1><p>${plural(s.saved.length, 'workout')}</p></header>
    <div class="actions"><button type="button" data-do="add-past" id="add-past">Add a past workout</button><a class="button" href="#backup">Backup</a></div>
    ${!s.saved.length && html`<p class="empty">Your workouts show up here.</p>`}
    ${s.saved.map(w => {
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
    <section class="card"><h2>Exercises</h2>${entryList(s, w)}</section>
    <section class="card"><h2>Add something</h2>${typeBox(s)}${cardioPart(s, w)}</section>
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
    <div class="actions"><button type="button" data-do="new" id="new">Add a new exercise</button></div>
    <label class="field card">Search <input type="search" id="search" data-search autocomplete="off" value="${s.ui.search}"></label>
    <div id="found">${exerciseList(s)}</div>`;
}

const select = (name, options, value) => html`<select data-ex="${name}" id="ex-${name}">${Object.entries(options).map(([v, text]) => html`<option value="${v}" ${v === value && 'selected'}>${text}</option>`)}</select>`;

function exercise(s, id) {
  const ex = s.ex(id);
  if (!ex) return html`${back('exercises', 'Exercises')}<p class="empty">This exercise is gone.</p>`;
  const p = S.progress(ex, s.hist), g = S.guessSets(ex, s.hist), { workouts, aside, draft } = s.data;
  const used = [...workouts.flatMap(w => w.entries), ...aside, draft].some(e => e?.ex === id);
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
    </details>
    ${!used && html`<button type="button" class="danger" data-do="delete-exercise" id="delete">Delete exercise</button>`}`;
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
      ${s.unsaved.length > 0 && html`<p class="note">Not in the copy, because it is not saved yet: ${s.unsaved.map(e => s.ex(e.ex).name).join(', ')}.</p>`}
      <div class="actions">${s.canShare && html`<button type="button" class="primary" data-do="share" id="share">Send a copy</button>`}
        <button type="button" class="${!s.canShare && 'primary'}" data-do="download" id="download">Save as a file</button></div>
    </section>
    <section class="card"><h2>Bring back a copy</h2><p>Loads a file made here, or the one made from your notes.</p><div class="actions">${loadFile('')}</div></section>`;
}

// --- Dialog for a new exercise ---

export const exerciseForm = name => html`<label class="field">Name <input type="text" name="name" autocomplete="off" value="${name}"></label>
  <label class="field">Body part <select name="group" required><option value="">Choose</option>${Object.entries(PARTS).map(([v, t]) => html`<option value="${v}">${t}</option>`)}</select></label>
  <label class="field">The kg mean <select name="load">${Object.entries(LOADS).map(([v, t]) => html`<option value="${v}">${t}</option>`)}</select></label>
  <label class="check"><input type="checkbox" name="oneSided"> One arm or leg at a time</label>`;

export const screens = { log, doing, history, exercises, backup };
