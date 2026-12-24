// The rest timer, without the screen. It goes by the clock, so it is still right after the phone slept or closed the app.
//
// lengths  seconds of rest for each exercise the user set them for, '' while there is none yet. All others have the STANDARD
// from     when the rest going on started, in ms, or 0. With it: its exercise ex, its length secs, and rang once it was over

const STANDARD = 180;

export const fresh = () => ({ lengths: {}, from: 0 });

const left = (t, now) => t.secs - (now - t.from) / 1000;
const running = (t, now) => t.from > 0 && left(t, now) > 0;
const lengthOf = (t, ex = '') => t.lengths[ex] ?? STANDARD;
const clock = secs => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

// on: a rest is going on. over: it ended up to 10 minutes ago. ready: the length of the next one
export function show(t, ex, now) {
  const secs = left(t, now);
  if (running(t, now)) return { state: 'on', time: clock(Math.ceil(secs)) };
  if (t.from && secs > -600) return { state: 'over', time: `+${clock(Math.floor(-secs))}` };
  return { state: 'ready', time: clock(lengthOf(t, ex)) };
}

// Stops the rest going on, or starts one. After a set of another exercise a new one starts right away
export function press(t, ex, now) {
  if (running(t, now) && t.ex === ex) {
    if (now - t.from > 600) t.from = 0; // a double tap must not stop it right away
  } else Object.assign(t, { from: now, ex, secs: lengthOf(t, ex), rang: false });
}

// More or less time for the rest going on, and from now on for its exercise. Without one: for the next rest
export function adjust(t, ex, by, now) {
  const on = running(t, now), secs = Math.min(900, Math.max(15, (on ? t.secs : lengthOf(t, ex)) + by));
  t.lengths[(on ? t.ex : ex) ?? ''] = secs;
  if (on) t.secs = secs; else t.from = 0;
}
