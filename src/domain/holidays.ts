import { addDays, addMonthsToMonth, makeDay, monthOf, weekday, type Day, type Month } from './dates';

/** Κυριακή του Ορθόδοξου Πάσχα (αλγόριθμος Meeus, Ιουλιανό → Γρηγοριανό). Ισχύει για 1900–2099. */
export function orthodoxEaster(year: number): Day {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const n = d + e + 114;
  return addDays(makeDay(year, Math.floor(n / 31), (n % 31) + 1), 13);
}

export interface Holiday { date: Day; name: string }

export function greekHolidays(year: number): Holiday[] {
  const easter = orthodoxEaster(year);
  return [
    { date: makeDay(year, 1, 1), name: 'Πρωτοχρονιά' },
    { date: makeDay(year, 1, 6), name: 'Θεοφάνια' },
    { date: addDays(easter, -48), name: 'Καθαρά Δευτέρα' },
    { date: makeDay(year, 3, 25), name: '25η Μαρτίου' },
    { date: addDays(easter, -2), name: 'Μεγάλη Παρασκευή' },
    { date: addDays(easter, 1), name: 'Δευτέρα του Πάσχα' },
    { date: makeDay(year, 5, 1), name: 'Πρωτομαγιά' },
    { date: addDays(easter, 50), name: 'Αγίου Πνεύματος' },
    { date: makeDay(year, 8, 15), name: 'Κοίμηση της Θεοτόκου' },
    { date: makeDay(year, 10, 28), name: '28η Οκτωβρίου' },
    { date: makeDay(year, 12, 25), name: 'Χριστούγεννα' },
    { date: makeDay(year, 12, 26), name: 'Σύναξη της Θεοτόκου' },
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Αλλαγές του χρήστη στο αυτόματο ημερολόγιο. */
export interface HolidayChange { date: Day; name: string; action: 'add' | 'remove' }

export function holidaysOf(year: number, changes: HolidayChange[] = []): Holiday[] {
  const removed = new Set(changes.filter((c) => c.action === 'remove').map((c) => c.date));
  const base = greekHolidays(year).filter((h) => !removed.has(h.date));
  const added = changes.filter((c) => c.action === 'add' && +c.date.slice(0, 4) === year && !base.some((h) => h.date === c.date));
  return [...base, ...added.map(({ date, name }) => ({ date, name }))].sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function isWorkday(d: Day, changes: HolidayChange[] = []): boolean {
  const w = weekday(d);
  return w !== 0 && w !== 6 && !holidaysOf(+d.slice(0, 4), changes).some((h) => h.date === d);
}

/** Στις 15, ή την τελευταία εργάσιμη πριν. */
export function salaryDate(month: Month, changes: HolidayChange[] = []): Day {
  let d: Day = `${month}-15`;
  while (!isWorkday(d, changes)) d = addDays(d, -1);
  return d;
}

/** Ο πρώτος μήνας του οποίου η αναμενόμενη ημέρα μισθού είναι μετά την ημέρα d. */
export function firstSalaryMonthAfter(d: Day, changes: HolidayChange[] = []): Month {
  const m = monthOf(d);
  return salaryDate(m, changes) > d ? m : addMonthsToMonth(m, 1);
}
