import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import * as A from './actions';
import * as E from './engine';
import * as F from './forecast';
import { emptyData, type Change, type Data, type Plan } from './types';
import { makeBackup, readBackup } from '../data/backup';
import { loadAll, openDb } from '../data/db';

// Φανταστικά δεδομένα. Έναρξη 02/11/2026, μισθός 1.500, ενοίκιο 300 κάθε 1η.
const run = (d: Data, ...c: Change[]) => A.applyChanges(d, c);
const plan = (p: Partial<Plan> = {}): Change => ({ store: 'plans', rec: {
  ...A.base('rent'), type: 'fixed', description: 'Ενοίκιο', categoryId: 'cat-5', amount: 30000, isEstimate: false,
  frequency: 'monthly', firstDate: '2026-12-01', endDate: null, count: null, settledCount: 0, ...p } });
function start(today = '2026-11-02'): Data {
  const d = run(emptyData(), ...A.setup(emptyData(), { today, dailyLimit: 5000, salaryMin: 150000, firstSalaryMonth: '2026-11',
    accounts: [{ name: 'Τράπεζα', type: 'available', openingBalance: 200000 }, { name: 'Κουμπαράς', type: 'savings', openingBalance: 100000 }] }));
  return run({ ...d, accounts: d.accounts.map((a, i) => ({ ...a, id: i ? 'sav' : 'bank' })) }, plan());
}
const spend = (amount: number, date: string, categoryId = 'cat-1'): Change => ({ store: 'transactions', rec: A.makeTx({ kind: 'expense', amount, date, accountId: 'bank', categoryId }) });
const settle = (d: Data, planId: string, index: number, date: string, amount: number) => {
  const p = d.plans.find((x) => x.id === planId)!;
  return run(d, ...A.settleOccurrence(d, { plan: p, index, date, amount }, { amount, date, accountId: 'bank' }));
};
const salary = (d: Data, month: string, date: string, amount = 150000) => run(d, ...A.confirmSalary(d, month, { amount, date, accountId: 'bank' }));
const month = (d: Data, m: string, today: string) => F.yearView(d, +m.slice(0, 4), today).months.find((x) => x.month === m)!;
const cell = (d: Data, m: string, line: string, today: string) => month(d, m, today).cells.find((c) => c.line === line)!;

describe('αυτόματη πρόβλεψη', () => {
  it('μισθός, πάγια, δόσεις και άλλα έσοδα στον μήνα τους', () => {
    const d = run(start(),
      plan({ id: 'inst', type: 'installment', count: 3, amount: 5000, categoryId: 'cat-6', firstDate: '2026-12-20' }),
      plan({ id: 'inc', type: 'income', categoryId: null, amount: 20000, frequency: 'quarterly', firstDate: '2027-01-10' }));
    const y = F.yearView(d, 2027, '2026-11-05');
    const row = (l: string) => y.months.map((m) => m.cells.find((c) => c.line === l)!.forecast);
    expect(row('cat-5')).toEqual(Array(12).fill(30000));
    expect(row('cat-6')).toEqual([5000, 5000, ...Array(10).fill(0)]);
    expect(row('income')).toEqual([20000, 0, 0, 20000, 0, 0, 20000, 0, 0, 20000, 0, 0]);
    expect(row('salary').reduce((a, b) => a + b)).toBe(14 * 150000);
    expect(y.forecast).toEqual({ income: 2180000, expenses: 370000, net: 1810000 });
  });
  it('η δική σου τιμή αντικαθιστά, δεν προστίθεται, και επιστρέφει στην αυτόματη', () => {
    let d = start();
    d = run(d, ...F.setForecast(d, '2027-02', 'cat-5', 35000));
    expect(cell(d, '2027-02', 'cat-5', '2026-11-05')).toMatchObject({ auto: 30000, own: 35000, forecast: 35000, expected: 35000 });
    d = run(d, ...F.setForecast(d, '2027-02', 'cat-5', null));
    expect(cell(d, '2027-02', 'cat-5', '2026-11-05')).toMatchObject({ own: null, forecast: 30000 });
  });
  it('μήνες πριν από την έναρξη: χωρίς στοιχεία και εκτός συνόλων', () => {
    const y = F.yearView(start(), 2026, '2026-11-05');
    expect(y.months.slice(0, 10).every((m) => m.state === 'none' && m.balance === null)).toBe(true);
    expect(y.forecast).toEqual({ income: 450000, expenses: 30000, net: 420000 });
  });
});

describe('πραγματικό, διαφορά, αναμενόμενο', () => {
  it('πρόσημα διαφοράς: θετικό = καλύτερα', () => {
    let d = salary(start(), '2026-11', '2026-11-13', 160000);
    d = run(d, ...F.setForecast(d, '2026-11', 'cat-1', 40000), spend(25000, '2026-11-14'));
    expect(cell(d, '2026-11', 'salary', '2026-11-20').diff).toBe(10000);
    expect(cell(d, '2026-11', 'cat-1', '2026-11-20')).toMatchObject({ diff: 15000, expected: 40000 });
    d = run(d, spend(20000, '2026-11-15'));
    expect(cell(d, '2026-11', 'cat-1', '2026-11-20')).toMatchObject({ actual: 45000, diff: -5000, expected: 45000 });
    // Ο μήνας τελείωσε: μετράει το πραγματικό.
    expect(cell(d, '2026-11', 'cat-1', '2026-12-02').expected).toBe(45000);
  });
  it('μεταφορές και διορθώσεις δεν είναι έσοδα ή έξοδα', () => {
    let d = start();
    const before = F.yearView(d, 2026, '2026-11-20');
    d = run(d, { store: 'transactions', rec: A.makeTx({ kind: 'transfer', amount: 50000, date: '2026-11-10', accountId: 'bank', toAccountId: 'sav' }) });
    expect(F.yearView(d, 2026, '2026-11-20')).toEqual(before);
    d = run(d, ...A.correctBalance(d, 'bank', 140000, '2026-11-10'));
    const after = F.yearView(d, 2026, '2026-11-20');
    expect(after.actual).toEqual(before.actual);
    expect(after.months[10]!.balance).toBe(before.months[10]!.balance! - 10000);
  });
  it('πληρωμή παγίου στον μήνα του μετράει μία φορά', () => {
    const d = start();
    const before = F.yearView(d, 2026, '2026-12-05').expected.expenses;
    const paid = settle(d, 'rent', 0, '2026-12-05', 30000);
    expect(F.yearView(paid, 2026, '2026-12-05').expected.expenses).toBe(before);
    expect(cell(paid, '2026-12', 'cat-5', '2026-12-05')).toMatchObject({ forecast: 30000, actual: 30000, expected: 30000, diff: 0 });
  });
  it('εκπρόθεσμο: περνά στον τρέχοντα μήνα και μετά την πληρωμή μένει μία φορά', () => {
    const d = start();
    const jan = '2027-01-10';
    expect(cell(d, '2027-01', 'cat-5', jan)).toMatchObject({ forecast: 30000, carried: 30000, expected: 60000 });
    const late = settle(d, 'rent', 0, jan, 30000);
    // Πληρώθηκε του Δεκεμβρίου, μένει ακόμα του Ιανουαρίου.
    expect(cell(late, '2027-01', 'cat-5', jan)).toMatchObject({ actual: 30000, carried: 0, expected: 60000 });
    expect(cell(settle(late, 'rent', 1, jan, 30000), '2027-01', 'cat-5', jan)).toMatchObject({ actual: 60000, expected: 60000 });
  });
  it('πρόωρη πληρωμή: δεν ξαναμετράει στον μήνα της', () => {
    const d = start();
    const today = '2026-12-28';
    const two = settle(settle(d, 'rent', 0, '2026-12-01', 30000), 'rent', 1, today, 30000);
    expect(cell(two, '2026-12', 'cat-5', today).expected).toBe(60000);
    expect(cell(two, '2027-01', 'cat-5', today)).toMatchObject({ forecast: 30000, expected: 0 });
    // Πλήρωσα του Ιανουαρίου αλλά χρωστάω ακόμα του Δεκεμβρίου.
    expect(cell(settle(d, 'rent', 1, today, 30000), '2026-12', 'cat-5', today).expected).toBe(60000);
  });
  it('πρόωρη πληρωμή με δική σου τιμή: δεν αλλάζει, ζητά έλεγχο ώσπου να την ξαναγράψεις', () => {
    let d = start();
    d = run(d, ...F.setForecast(d, '2027-01', 'cat-5', 35000));
    d.forecasts[0]!.updatedAt = '2026-01-01T00:00:00.000Z';
    d = settle(d, 'rent', 1, '2026-12-28', 30000);
    expect(cell(d, '2027-01', 'cat-5', '2026-12-28')).toMatchObject({ expected: 35000, check: true });
    d = run(d, ...F.setForecast(d, '2027-01', 'cat-5', 5000));
    expect(cell(d, '2027-01', 'cat-5', '2026-12-28')).toMatchObject({ expected: 5000, check: false });
  });
  it('μισθός που δεν επιβεβαιώθηκε στον μήνα του περνά στον τρέχοντα', () => {
    const d = start();
    expect(cell(d, '2026-12', 'salary', '2026-12-02')).toMatchObject({ carried: 150000, expected: 450000 });
    expect(cell(salary(d, '2026-11', '2026-12-02'), '2026-12', 'salary', '2026-12-02')).toMatchObject({ actual: 150000, expected: 450000 });
  });
  it('αναμενόμενο έτους = περασμένα πραγματικά + τρέχων + μελλοντικά', () => {
    let d = salary(start(), '2026-11', '2026-11-13');
    d = run(d, spend(70000, '2026-11-20'), ...F.setForecast(d, '2026-12', 'cat-1', 40000));
    const y = F.yearView(d, 2026, '2026-12-10');
    expect(y.expected).toEqual({ income: 450000, expenses: 70000 + 40000 + 30000, net: 310000 });
  });
});

describe('υπόλοιπα στο τέλος κάθε μήνα', () => {
  it('συνεχίζουν σωστά από μήνα σε μήνα και από έτος σε έτος', () => {
    let d = salary(start(), '2026-11', '2026-11-13');
    d = run(d, spend(20000, '2026-11-20'));
    const today = '2026-12-10';
    const y26 = F.yearView(d, 2026, today);
    expect(y26.months[10]!.balance).toBe(300000 + 150000 - 20000);
    expect(y26.months[11]!.balance).toBe(430000 + 300000 - 30000);
    const y27 = F.yearView(d, 2027, today);
    expect(y27.months[0]!.balance).toBe(700000 + 120000);
    expect(y27.months[11]!.balance).toBe(700000 + 12 * 120000 + 300000);
    expect(F.yearView(d, 2028, today).months[0]!.balance).toBe(700000 + 13 * 120000 + 300000);
    // Ό,τι έχει ήδη πληρωθεί μέσα στον μήνα δεν αλλάζει το αναμενόμενο τέλος του.
    expect(month(settle(d, 'rent', 0, today, 30000), '2026-12', today).balance).toBe(700000);
  });
});

describe('πάγωμα περασμένων μηνών', () => {
  it('αλλαγή ενοικίου δεν αλλάζει παλιές συγκρίσεις', () => {
    let d = start();
    const today = '2027-02-03';
    const ch = F.freezePastMonths(d, today);
    expect(ch.map((c) => c.rec.id)).toEqual(['frozen-2026-11', 'frozen-2026-12', 'frozen-2027-01']);
    d = run(d, ...ch);
    expect(F.freezePastMonths(d, today)).toEqual([]);
    d = run(d, plan({ amount: 50000 }));
    expect(cell(d, '2027-01', 'cat-5', today).forecast).toBe(30000);
    expect(cell(d, '2027-02', 'cat-5', today).forecast).toBe(50000);
    d = run(d, { store: 'plans', rec: A.touch(d.plans[0]!, { deletedAt: 'x' }) });
    expect(cell(d, '2027-01', 'cat-5', today).forecast).toBe(30000);
    // Κατηγορία χωρίς παγωμένη τιμή μένει 0, ακόμα κι αν προστεθεί αργότερα παλιό πάγιο.
    expect(cell(run(d, plan({ id: 'x', categoryId: 'cat-2' })), '2027-01', 'cat-2', today).forecast).toBe(0);
  });
});

describe('αντιγραφές και ελλείψεις', () => {
  it('στους επόμενους μήνες του έτους, με αναίρεση', () => {
    let d = start();
    d = run(d, ...F.setForecast(d, '2027-12', 'cat-1', 1));
    expect(F.ownLater(d, '2027-10', 'cat-1')).toBe(1);
    const ch = F.copyForward(d, '2027-10', 'cat-1', 40000);
    const after = run(d, ...ch);
    const row = (x: Data) => F.yearView(x, 2027, '2026-11-05').months.map((m) => m.cells.find((c) => c.line === 'cat-1')!.own);
    expect(row(after)).toEqual([...Array(9).fill(null), 40000, 40000, 40000]);
    expect(row(run(after, ...A.revert(d, ch)))).toEqual([...Array(11).fill(null), 1]);
  });
  it('από προηγούμενο έτος: μόνο δικές σου τιμές, όχι αρχειοθετημένες', () => {
    let d = start();
    d = run(d, ...F.copyForward(d, '2027-01', 'cat-1', 40000), ...F.setForecast(d, '2027-03', 'cat-2', 10000), ...F.setForecast(d, '2028-01', 'cat-1', 7));
    d = run(d, { store: 'categories', rec: A.touch(d.categories[1]!, { archived: true }) });
    const r = F.copyYear(d, 2027, 2028);
    expect(r.replaces).toBe(1);
    expect(r.changes).toHaveLength(12);
    d = run(d, ...r.changes);
    expect(cell(d, '2028-01', 'cat-1', '2026-11-05').own).toBe(40000);
    expect(cell(d, '2028-01', 'cat-5', '2026-11-05').own).toBeNull();
  });
  it('κενές κατηγορίες: το 0 που έγραψες μετράει ως εκτίμηση', () => {
    let d = start();
    d = run(d, ...F.copyForward(d, '2027-01', 'cat-2', 0), ...F.setForecast(d, '2027-01', 'cat-1', 100));
    const m = F.yearView(d, 2027, '2026-11-05').missing;
    expect(m).toContainEqual({ line: 'cat-1', months: 11 });
    expect(m.map((x) => x.line)).toEqual(['cat-1', 'cat-3', 'cat-4', 'cat-6']);
  });
});

describe('παλιά δεδομένα', () => {
  it('αντίγραφο της πρώτης έκδοσης ανοίγει κανονικά', () => {
    const d = start();
    const b = JSON.parse(makeBackup(d).text);
    delete b.data.forecasts; delete b.data.frozenMonths;
    expect(() => readBackup(JSON.stringify(b))).toThrow(/ελλιπές/);
    b.version = 1;
    const back = readBackup(JSON.stringify(b)).data;
    expect(back).toEqual(d);
    expect(E.balances(back)).toEqual(E.balances(d));
  });
  it('η βάση της πρώτης έκδοσης αναβαθμίζεται χωρίς απώλειες', async () => {
    const d = start();
    const old = ['accounts', 'categories', 'transactions', 'plans', 'salaryExpectations', 'holidays', 'cycles', 'settings'] as const;
    const v1 = await openDB('up', 1, { upgrade(x) { for (const s of old) x.createObjectStore(s, { keyPath: 'id' }); x.createObjectStore('meta'); } });
    for (const s of old) for (const r of d[s]) await v1.put(s, r);
    await v1.put('meta', { lastAccountId: 'bank' }, 'device');
    v1.close();
    const v2 = await openDb('up');
    const got = await loadAll(v2);
    for (const s of old) expect(new Set(got[s].map((r) => r.id))).toEqual(new Set(d[s].map((r) => r.id)));
    expect(E.balances(got)).toEqual(E.balances(d));
    expect(await v2.get('meta', 'device')).toEqual({ lastAccountId: 'bank' });
    v2.close();
  });
});

describe('14 μισθοί', () => {
  const y = (d: Data, year = 2027) => F.yearView(d, year, '2026-11-05').months.map((m) => m.cells.find((c) => c.line === 'salary')!.forecast / 150000);
  it('2 τον Δεκέμβριο, 1,5 τον Απρίλιο και τον Ιούλιο', () => {
    expect(y(start())).toEqual([1, 1, 1, 1.5, 1, 1, 1.5, 1, 1, 1, 1, 2]);
    expect(y(start()).reduce((a, b) => a + b)).toBe(14);
  });
  it('ποσό που ορίστηκε για τον μήνα είναι το σύνολο, δεν προστίθεται ξανά δώρο', () => {
    const d = run(start(), { store: 'salaryExpectations', rec: { ...A.base(), month: '2027-12', amount: 330000 } });
    expect(E.expectedSalary(d, '2027-12')).toEqual({ total: 330000, salary: 165000, bonus: 165000 });
    expect(E.splitSalary(100001, '2027-04')).toEqual({ total: 100001, bonus: 33334, salary: 66667 });
  });
  it('το δώρο μπαίνει ξεχωριστά: ίδιο αναμενόμενο, ίδιος κύκλος και όριο', () => {
    let d = salary(salary(start(), '2026-11', '2026-11-13'), '2026-12', '2026-12-15');
    const today = '2026-12-21';
    expect(cell(d, '2026-12', 'salary', today)).toMatchObject({ forecast: 300000, actual: 150000, expected: 300000 });
    const before = E.dailyStatus(d, today);
    expect(E.openBonuses(d, '2026-12')).toMatchObject([{ month: '2026-12', amount: 150000 }]);
    d = run(d, ...A.confirmBonus(d, '2026-12', { amount: 155000, date: today, accountId: 'bank' }));
    expect(cell(d, '2026-12', 'salary', today)).toMatchObject({ actual: 305000, expected: 305000, diff: 5000 });
    expect(cell(d, '2026-12', 'income', today).actual).toBe(0);
    const after = E.dailyStatus(d, today);
    expect(after.cycle).toEqual(before.cycle);
    expect(after.cycleAmount).toBe(before.cycleAmount);
    expect(E.openBonuses(d, '2026-12')).toEqual([]);
    expect(A.confirmBonus(d, '2026-12', { amount: 1, date: today, accountId: 'bank' })).toEqual([]);
    expect(readBackup(makeBackup(d).text).data).toEqual(d);
  });
  it('δώρο που καθυστερεί ή έρχεται νωρίτερα μετράει μία φορά', () => {
    const all = (d: Data, today: string) => F.yearView(d, 2027, today).expected.income;
    let d = salary(salary(start(), '2026-11', '2026-11-13'), '2026-12', '2026-12-15');
    d = run(d, ...A.confirmBonus(d, '2026-12', { amount: 150000, date: '2026-12-21', accountId: 'bank' }));
    for (const [m, day] of [['2027-01', '2027-01-15'], ['2027-02', '2027-02-15'], ['2027-03', '2027-03-12']] as const) d = salary(d, m, day);
    const early = run(d, ...A.confirmBonus(d, '2027-04', { amount: 75000, date: '2027-03-30', accountId: 'bank' }));
    expect(all(d, '2027-03-31')).toBe(14 * 150000);
    expect(all(early, '2027-03-31')).toBe(14 * 150000);
    const april = salary(d, '2027-04', '2027-04-15');
    expect(cell(april, '2027-05', 'salary', '2027-05-03')).toMatchObject({ carried: 75000, expected: 225000 });
    expect(all(run(april, ...A.confirmBonus(april, '2027-04', { amount: 75000, date: '2027-05-03', accountId: 'bank' })), '2027-05-03')).toBe(14 * 150000);
  });
  it('δώρο μήνα πριν από την έναρξη των μισθών δεν ζητείται', () => {
    const d = run(start(), ...[A.setSetting(start(), 'firstSalaryMonth', '2027-01')]);
    expect(E.openBonuses(d, '2027-03')).toEqual([]);
  });
});
