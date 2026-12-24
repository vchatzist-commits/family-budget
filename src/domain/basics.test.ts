import { describe, expect, it } from 'vitest';
import { formatMoney, parseMoney } from './money';
import { addDays, addMonths, daysBetween, formatDay, isDay, todayInAthens, weekday } from './dates';
import { firstSalaryMonthAfter, greekHolidays, orthodoxEaster, salaryDate } from './holidays';
import { computeDaily } from './daily';

describe('ποσά', () => {
  it('μορφή 1.234,56 €', () => {
    expect(formatMoney(123456)).toBe('1.234,56 €');
    expect(formatMoney(-5)).toBe('−0,05 €');
    expect(formatMoney(123456789)).toBe('1.234.567,89 €');
  });
  it.each([
    ['12,5', 1250], ['12.5', 1250], ['12,50', 1250], ['12.50', 1250], ['7', 700], [',5', 50], ['5,', 500],
    ['1.234,56', 123456], ['1,234.56', 123456], ['1.234', 123400], ['0.29', 29], ['1.234.567', 123456700], [' 3,20 € ', 320],
  ])('διαβάζει %s', (s, c) => expect(parseMoney(s)).toBe(c));
  it.each(['', 'abc', '1,234', '12,345', '1.2.3', '1,2,3', '-5', '.', '0.123', '12.34,5', '99999999999'])(
    'δεν μαντεύει: %s', (s) => expect(parseMoney(s)).toBeNull());
});

describe('ημερομηνίες', () => {
  it('η ημέρα είναι της Αθήνας, όχι UTC', () => {
    expect(todayInAthens(new Date('2027-01-14T22:30:00Z'))).toBe('2027-01-15');
    expect(todayInAthens(new Date('2027-07-14T21:30:00Z'))).toBe('2027-07-15');
    expect(todayInAthens(new Date('2027-07-14T20:59:00Z'))).toBe('2027-07-14');
  });
  it('πράξεις και στις αλλαγές ώρας', () => {
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29');
    expect(daysBetween('2027-03-01', '2027-04-01')).toBe(31);
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29');
    expect(weekday('2027-05-15')).toBe(6);
    expect(formatDay('2027-03-05')).toBe('05/03/2027');
    expect(isDay('2027-02-30')).toBe(false);
  });
});

describe('αργίες και μισθός', () => {
  it('Ορθόδοξο Πάσχα', () => {
    expect([2024, 2025, 2026, 2027, 2028].map(orthodoxEaster)).toEqual(['2024-05-05', '2025-04-20', '2026-04-12', '2027-05-02', '2028-04-16']);
  });
  it('κινητές αργίες 2027', () => {
    const by = Object.fromEntries(greekHolidays(2027).map((h) => [h.name, h.date]));
    expect(by).toMatchObject({ 'Καθαρά Δευτέρα': '2027-03-15', 'Μεγάλη Παρασκευή': '2027-04-30', 'Δευτέρα του Πάσχα': '2027-05-03', 'Αγίου Πνεύματος': '2027-06-21' });
  });
  it('ημερομηνίες μισθού 2027', () => {
    const got = Array.from({ length: 12 }, (_, i) => salaryDate(`2027-${String(i + 1).padStart(2, '0')}`).slice(5));
    expect(got).toEqual(['01-15', '02-15', '03-12', '04-15', '05-14', '06-15', '07-15', '08-13', '09-15', '10-15', '11-15', '12-15']);
  });
  it('αλλαγές αργιών από τον χρήστη', () => {
    expect(salaryDate('2027-01', [{ date: '2027-01-15', name: 'Τοπική', action: 'add' }])).toBe('2027-01-14');
    expect(salaryDate('2027-03', [{ date: '2027-03-15', name: '', action: 'remove' }])).toBe('2027-03-15');
  });
  it('επόμενος μισθός μετά από μια ημέρα', () => {
    expect(firstSalaryMonthAfter('2027-03-11')).toBe('2027-03');
    expect(firstSalaryMonthAfter('2027-03-12')).toBe('2027-04');
    expect(firstSalaryMonthAfter('2027-12-20')).toBe('2028-01');
  });
});

describe('ημερήσιο όριο, παραδείγματα ενότητας 7', () => {
  const day = { limit: 5000, cycleDays: 30, daysLeft: 20, paidToday: 0, otherToday: 0, spentBefore: 40000, unpaid: 30000, availableBeforeToday: 300000 };
  it('400 / 3.000 / 300 → 40,00', () => expect(computeDaily(day)).toMatchObject({ todayAmount: 4000, moneyShort: 0, overCommitted: 0 }));
  it('600 / 3.000 / 300 → 30,00', () => expect(computeDaily({ ...day, spentBefore: 60000 }).todayAmount).toBe(3000));
  it('400 / 900 / 300 → 30,00 και λείπουν 200', () => expect(computeDaily({ ...day, availableBeforeToday: 90000 })).toMatchObject({ todayAmount: 3000, moneyShort: 20000 }));
  it('έξοδο 30 σήμερα → μένουν 10,00, αύριο 40,52', () => {
    expect(computeDaily({ ...day, otherToday: 3000 }).remainingToday).toBe(1000);
    expect(computeDaily({ ...day, daysLeft: 19, spentBefore: 43000, availableBeforeToday: 297000 }).todayAmount).toBe(4052);
  });
  it('πληρωμή υποχρέωσης 300 → μένουν 40,00, αύριο 42,10', () => {
    expect(computeDaily({ ...day, unpaid: 0, paidToday: 30000 }).remainingToday).toBe(4000);
    expect(computeDaily({ ...day, daysLeft: 19, spentBefore: 70000, unpaid: 0, availableBeforeToday: 270000 }).todayAmount).toBe(4210);
  });
  it('υπέρβαση και υποχρεώσεις πάνω από το ποσό του κύκλου', () => {
    expect(computeDaily({ ...day, otherToday: 5000 }).remainingToday).toBe(-1000);
    expect(computeDaily({ ...day, unpaid: 120000 })).toMatchObject({ todayAmount: 0, overCommitted: 10000 });
  });
});
