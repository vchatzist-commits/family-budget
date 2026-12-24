/** Ημερολογιακή ημέρα "ΕΕΕΕ-ΜΜ-ΗΗ", χωρίς ώρα. Η αλφαβητική σύγκριση είναι και χρονολογική. */
export type Day = string;
/** "ΕΕΕΕ-ΜΜ" */
export type Month = string;

const DAY_MS = 86_400_000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

const athens = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function todayInAthens(now: Date = new Date()): Day {
  const p = Object.fromEntries(athens.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function makeDay(y: number, m: number, d: number): Day {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

// Οι πράξεις γίνονται σε UTC, ώστε η θερινή ώρα να μη μετακινεί ημέρες.
const toNum = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / DAY_MS;
const fromNum = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export function isDay(s: unknown): s is Day {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toNum(s)) && fromNum(toNum(s)) === s;
}
export const isMonth = (s: unknown): s is Month => typeof s === 'string' && isDay(`${s}-01`);

export const addDays = (d: Day, n: number): Day => fromNum(toNum(d) + n);
/** Ημέρες από το a έως το b (χωρίς το b). */
export const daysBetween = (a: Day, b: Day): number => toNum(b) - toNum(a);
/** 0 = Κυριακή … 6 = Σάββατο */
export const weekday = (d: Day): number => (((toNum(d) + 4) % 7) + 7) % 7;
export const monthOf = (d: Day): Month => d.slice(0, 7);

export function addMonthsToMonth(m: Month, n: number): Month {
  const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + n;
  return `${pad(Math.floor(t / 12), 4)}-${pad((t % 12) + 1)}`;
}

/** Προσθέτει μήνες κρατώντας την ημέρα· αν δεν υπάρχει (31/02), παίρνει την τελευταία του μήνα. */
export function addMonths(d: Day, n: number): Day {
  const m = addMonthsToMonth(monthOf(d), n);
  const last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  return `${m}-${pad(Math.min(+d.slice(8, 10), last))}`;
}

export const formatDay = (d: Day): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

const MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος',
  'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
const MONTHS_GEN = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου',
  'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
const WEEKDAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];

export const formatMonth = (m: Month): string => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
export const formatMonthGen = (m: Month): string => `${MONTHS_GEN[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
export const weekdayName = (d: Day): string => WEEKDAYS[weekday(d)]!;
