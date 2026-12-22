// When a scheduled browser task runs next. Plain ES module (no browser calls), so the tests run it under Node.
//
// A schedule: { every: 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly', time: 'HH:MM' (local), weekday: 0-6 (Sunday 0,
// weekly), day: 1-31 (monthly and yearly; a short month uses its last day), month: 1-12 (yearly), date: 'YYYY-MM-DD' (once) }.

export const EVERY = ['once', 'daily', 'weekly', 'monthly', 'yearly'];

const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();

function at(y, m, d, hh, mm) { return new Date(y, m, Math.min(d, daysIn(y, m)), hh, mm, 0, 0); }

/** Check a schedule; returns an error message or ''. */
export function invalid(s) {
  if (!s || !EVERY.includes(s.every)) return 'Pick how often: once, daily, weekly, monthly or yearly.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.time || ''))) return 'Give a time like 08:30.';
  if (s.every === 'weekly' && !(Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6)) return 'Pick a day of the week.';
  if ((s.every === 'monthly' || s.every === 'yearly') && !(Number.isInteger(s.day) && s.day >= 1 && s.day <= 31)) return 'Pick a day of the month (1-31).';
  if (s.every === 'yearly' && !(Number.isInteger(s.month) && s.month >= 1 && s.month <= 12)) return 'Pick a month.';
  if (s.every === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(String(s.date || ''))) return 'Pick a date.';
  return '';
}

/** The next time (ms since 1970) strictly after `now`, or null for a one-off that has passed. */
export function nextRun(s, now = Date.now()) {
  if (invalid(s)) return null;
  const [hh, mm] = s.time.split(':').map(Number);
  const n = new Date(now);
  let t;
  switch (s.every) {
    case 'once': { const [y, mo, d] = s.date.split('-').map(Number); t = at(y, mo - 1, d, hh, mm); return t.getTime() > now ? t.getTime() : null; }
    case 'daily': t = at(n.getFullYear(), n.getMonth(), n.getDate(), hh, mm); if (t.getTime() <= now) t = at(n.getFullYear(), n.getMonth(), n.getDate() + 1, hh, mm); return t.getTime();
    case 'weekly': {
      const ahead = (s.weekday - n.getDay() + 7) % 7;
      t = new Date(n.getFullYear(), n.getMonth(), n.getDate() + ahead, hh, mm);
      if (t.getTime() <= now) t = new Date(n.getFullYear(), n.getMonth(), n.getDate() + ahead + 7, hh, mm);
      return t.getTime();
    }
    case 'monthly': {
      for (let k = 0; k < 3; k++) { t = at(n.getFullYear(), n.getMonth() + k, s.day, hh, mm); if (t.getTime() > now) return t.getTime(); }
      return null;
    }
    case 'yearly': {
      for (let k = 0; k < 3; k++) { t = at(n.getFullYear() + k, s.month - 1, s.day, hh, mm); if (t.getTime() > now) return t.getTime(); }
      return null;
    }
  }
  return null;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** In words: "every Monday at 08:30". */
export function describeSchedule(s) {
  switch (s.every) {
    case 'once': return `once on ${s.date} at ${s.time}`;
    case 'daily': return `every day at ${s.time}`;
    case 'weekly': return `every ${DAYS[s.weekday]} at ${s.time}`;
    case 'monthly': return `on day ${s.day} of every month at ${s.time}`;
    case 'yearly': return `every year on ${MONTHS[s.month - 1]} ${s.day} at ${s.time}`;
    default: return '';
  }
}

/** A shortcut's name, as it is typed after the slash: lower case letters, digits and dashes. */
export function shortcutName(raw) {
  return String(raw || '').trim().replace(/^\/+/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
}

/** "/name more words" -> { name, rest }, or null when the text is not a slash command. */
export function parseSlash(text) {
  const m = /^\/([a-z0-9-]{1,32})(?:\s+([\s\S]*))?$/i.exec(String(text || '').trim());
  return m ? { name: m[1].toLowerCase(), rest: (m[2] || '').trim() } : null;
}
