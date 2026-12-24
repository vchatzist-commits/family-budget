import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import * as A from './actions';
import * as E from './engine';
import { emptyData, type Change, type Data, type Plan } from './types';
import { makeBackup, readBackup } from '../data/backup';
import { loadAll, openDb, replaceAll, writeChanges } from '../data/db';
import { addDays } from './dates';

// Φανταστικά δεδομένα.
const run = (d: Data, ...c: Change[]) => A.applyChanges(d, c);
/** Έναρξη 16/11/2026 (Δευτέρα). Ο επόμενος μισθός είναι 15/12: κύκλος 29 ημερών. */
function start(opts: { today?: string; available?: number; savings?: number; month?: string } = {}): Data {
  const d = run(emptyData(), ...A.setup(emptyData(), {
    today: opts.today ?? '2026-11-16', dailyLimit: 5000, salaryMin: 150000, firstSalaryMonth: opts.month ?? '2026-12',
    accounts: [{ name: 'Τράπεζα', type: 'available', openingBalance: opts.available ?? 300000 }, { name: 'Κουμπαράς', type: 'savings', openingBalance: opts.savings ?? 100000 }],
  }));
  return { ...d, accounts: d.accounts.map((a, i) => ({ ...a, id: i ? 'sav' : 'bank' })) };
}
const plan = (p: Partial<Plan> = {}): Change => ({ store: 'plans', rec: {
  ...A.base('p1'), type: 'fixed', description: 'Ρεύμα', categoryId: 'cat-5', amount: 30000, isEstimate: false,
  frequency: 'monthly', firstDate: '2026-12-01', endDate: null, count: null, settledCount: 0, ...p } });
const spend = (amount: number, date: string, accountId = 'bank'): Change => ({ store: 'transactions', rec: A.makeTx({ kind: 'expense', amount, date, accountId, categoryId: 'cat-1' }) });
const pay = (d: Data, amount: number, date: string, accountId = 'bank') => run(d, ...A.settleOccurrence(d, E.unpaidObligations(d, '2027-12-31')[0]!, { amount, date, accountId }));

describe('υπόλοιπα', () => {
  it('η μεταφορά δεν αλλάζει σύνολο ούτε έξοδα', () => {
    const d = start();
    const after = run(d, { store: 'transactions', rec: A.makeTx({ kind: 'transfer', amount: 25000, date: '2026-11-20', accountId: 'bank', toAccountId: 'sav' }) });
    expect(E.balances(after)).toEqual({ available: 275000, savings: 125000, total: 400000 });
    expect(E.dailyStatus(after, '2026-11-21')).toMatchObject({ spentBefore: 0, spentToday: 0 });
  });
  it('η διόρθωση αλλάζει το υπόλοιπο, όχι τα έξοδα', () => {
    let d = start();
    d = run(d, ...A.correctBalance(d, 'bank', 280000, '2026-11-20'));
    expect(E.accountBalance(d, 'bank')).toBe(280000);
    expect(E.dailyStatus(d, '2026-11-20').spentToday).toBe(0);
    expect(A.correctBalance(d, 'bank', 280000, '2026-11-20')).toEqual([]);
  });
  it('πιστωτική: αγορά ή δόση είναι έξοδο, η εξόφληση της κάρτας όχι', () => {
    let d = start();
    d = run(d, { store: 'accounts', rec: { ...A.base('card'), name: 'Κάρτα', type: 'available', openingBalance: -10000, openingDate: '2026-11-16', archived: false } },
      plan({ type: 'installment', count: 6, amount: 5000, firstDate: '2026-11-20' }));
    const total = E.balances(d).total;
    d = pay(d, 5000, '2026-11-20', 'card');
    expect(E.accountBalance(d, 'card')).toBe(-15000);
    d = run(d, { store: 'transactions', rec: A.makeTx({ kind: 'transfer', amount: 15000, date: '2026-11-25', accountId: 'bank', toAccountId: 'card' }) });
    expect(E.accountBalance(d, 'card')).toBe(0);
    expect(E.balances(d).total).toBe(total - 5000);
    expect(E.dailyStatus(d, '2026-11-26').spentBefore).toBe(5000);
  });
});

describe('ημερήσιο όριο από πραγματικές εγγραφές', () => {
  // 30ήμερος κύκλος: έναρξη 15/11, επόμενος μισθός 15/12. 11η ημέρα: 25/11.
  const base = () => run(start({ today: '2026-11-15', available: 340000 }), plan(), spend(40000, '2026-11-18'));
  it('πρώτο παράδειγμα', () => {
    const s = E.dailyStatus(base(), '2026-11-25');
    expect(s.cycle).toMatchObject({ days: 30, dayNumber: 11, daysLeft: 20, salaryDue: false });
    expect(s.todayAmount).toBe(4000);
  });
  it('έξοδο 30', () => {
    const d = run(base(), spend(3000, '2026-11-25'));
    expect(E.dailyStatus(d, '2026-11-25').remainingToday).toBe(1000);
    expect(E.dailyStatus(d, '2026-11-26').todayAmount).toBe(4052);
  });
  it('πληρωμή παγίου: δεν μετράει δύο φορές', () => {
    const d = pay(base(), 30000, '2026-11-25');
    const s = E.dailyStatus(d, '2026-11-25');
    expect(s).toMatchObject({ unpaid: 0, paidToday: 30000, remainingToday: 4000 });
    expect(E.dailyStatus(d, '2026-11-26').todayAmount).toBe(4210);
    expect(E.balances(d).available).toBe(270000);
    // Δεύτερη προσπάθεια για την ίδια επανάληψη δεν κάνει τίποτα.
    const same = { plan: d.plans[0]!, index: 0, date: '2026-12-01', amount: 30000 };
    expect(A.settleOccurrence(d, same, { amount: 30000, date: '2026-11-25', accountId: 'bank' })).toEqual([]);
  });
  it('λίγα χρήματα: λείπουν 200', () => {
    let d = base();
    d = run(d, ...A.correctBalance(d, 'bank', 90000, '2026-11-24'));
    expect(E.dailyStatus(d, '2026-11-25')).toMatchObject({ todayAmount: 3000, moneyShort: 20000 });
  });
  it('πληρωμή παγίου από την αποταμίευση δεν μειώνει ψεύτικα το διαθέσιμο', () => {
    let d = base();
    d = run(d, ...A.correctBalance(d, 'bank', 90000, '2026-11-24'));
    d = pay(d, 30000, '2026-11-25', 'sav');
    // Μένουν 900 € διαθέσιμα και 800 € βάσει ορίου.
    expect(E.dailyStatus(d, '2026-11-25')).toMatchObject({ todayAmount: 4000, moneyShort: 0 });
  });
  it('έναρξη στη μέση: ο κύκλος μετρά από την ημέρα έναρξης', () => {
    expect(E.dailyStatus(start({ today: '2026-12-05' }), '2026-12-05')).toMatchObject({ cycleAmount: 50000, todayAmount: 5000 });
  });
});

describe('αρχική: ποσό ανά ημέρα βάσει χρημάτων και αποτέλεσμα βάσει ορίου', () => {
  // Κύκλος 22 ημερών, διαθέσιμο 2.000, υποχρέωση 20 πριν από τον μισθό.
  const base = () => run(start({ today: '2026-12-24', available: 200000, month: '2027-01' }), plan({ amount: 2000, firstDate: '2027-01-11' }));
  it('τα σημερινά έξοδα αφαιρούνται από το σύνολο πριν από τη διαίρεση', () => {
    const d = run(base(), spend(1500, '2026-12-24'));
    expect(E.dailyStatus(d, '2026-12-24')).toMatchObject({
      available: 198500, moneyLeft: 196500, perDay: 8931, // 1.965 ÷ 22 = 89,318
      vsLimitToday: 3500, // 1 × 50 − 15
      vsLimitAtEnd: 200000 - 22 * 5000,
    });
  });
  it('η τήρηση του ορίου δεν αλλάζει το τελικό, η υπέρβαση το μειώνει', () => {
    const end = (d: Data, t: string) => E.dailyStatus(d, t).vsLimitAtEnd;
    let d = run(base(), spend(5000, '2026-12-24'));
    expect(end(d, '2026-12-25')).toBe(90000);
    expect(E.dailyStatus(d, '2026-12-25').vsLimitToday).toBe(5000);
    d = run(d, spend(120000, '2026-12-25'));
    // Ξοδεύτηκαν 1.250 από τα 1.100 του κύκλου και μένει η υποχρέωση των 20.
    expect(E.dailyStatus(d, '2026-12-25')).toMatchObject({ vsLimitToday: 10000 - 125000, moneyLeft: 73000, vsLimitAtEnd: 73000 });
  });
  it('πληρωμή υποχρέωσης δεν αλλάζει το ποσό ανά ημέρα ούτε το τελικό', () => {
    const a = E.dailyStatus(base(), '2026-12-24');
    const b = E.dailyStatus(pay(base(), 2000, '2026-12-24'), '2026-12-24');
    expect([b.perDay, b.vsLimitAtEnd]).toEqual([a.perDay, a.vsLimitAtEnd]);
    expect(b.vsLimitToday).toBe(3000);
  });
  it('πρώτος κύκλος από τον προηγούμενο μισθό: μετρά στο όριο, όχι στα υπόλοιπα', () => {
    let d = run(base(), spend(1500, '2026-12-24'));
    const before = E.dailyStatus(d, '2026-12-24');
    expect(E.paydayBeforeStart(d)).toBe('2026-12-15');
    d = run(d, A.setSetting(d, 'firstCycleStart', '2026-12-15'), A.setSetting(d, 'firstCycleSpent', 40000));
    const s = E.dailyStatus(d, '2026-12-24');
    expect(s.cycle).toMatchObject({ start: '2026-12-15', days: 31, dayNumber: 10, daysLeft: 22 });
    expect(s).toMatchObject({ perDay: before.perDay, available: before.available, vsLimitToday: 10 * 5000 - 40000 - 1500 });
    // Κλείσιμο: 31 × 50 − 400 − 15 − 20 απλήρωτα
    d = run(d, ...A.confirmSalary(d, '2027-01', { amount: 150000, date: '2027-01-15', accountId: 'bank' }));
    expect(E.pendingCloses(d)[0]).toMatchObject({ start: '2026-12-15', days: 31, expenses: 41500, surplus: 155000 - 41500 - 2000 });
    // Ο επόμενος κύκλος δεν κουβαλά το παλιό σύνολο.
    expect(E.dailyStatus(d, '2027-01-16').spentBefore).toBe(0);
  });
  it('ελλείμματα', () => {
    let d = base();
    d = run(d, ...A.correctBalance(d, 'bank', 50000, '2026-12-24'));
    expect(E.dailyStatus(d, '2026-12-24').vsLimitAtEnd).toBe(50000 - 110000);
    d = run(d, ...A.correctBalance(d, 'bank', 1000, '2026-12-24'));
    expect(E.dailyStatus(d, '2026-12-24')).toMatchObject({ moneyLeft: -1000, perDay: 0 });
  });
});

describe('πάγια και δόσεις', () => {
  it('εκπρόθεσμα συνεχίζουν να μετράνε, όσα λήγουν μετά τον μισθό όχι', () => {
    const d = run(start(), plan({ firstDate: '2026-11-15', frequency: 'monthly' }));
    // Λήξεις 15/11 (εκπρόθεσμη) και 15/12, που είναι η ημέρα του επόμενου μισθού.
    expect(E.dailyStatus(d, '2026-11-20').unpaid).toBe(30000);
  });
  it('συχνότητες, τέλος, ημέρα 31', () => {
    const dates = (p: Partial<Plan>, upTo: string) => { const d = run(start(), plan(p)); return E.unpaidObligations(d, upTo).map((o) => o.date); };
    expect(dates({ firstDate: '2026-12-31' }, '2027-03-31')).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
    expect(dates({ frequency: 'weekly', endDate: '2026-12-15' }, '2027-03-31')).toEqual(['2026-12-01', '2026-12-08', '2026-12-15']);
    expect(dates({ frequency: 'bimonthly' }, '2027-04-30')).toEqual(['2026-12-01', '2027-02-01', '2027-04-01']);
    expect(dates({ frequency: 'quarterly' }, '2027-06-30')).toHaveLength(3);
    expect(dates({ frequency: 'semiannual' }, '2027-06-30')).toHaveLength(2);
    expect(dates({ frequency: 'annual' }, '2028-12-01')).toHaveLength(3);
  });
  it('δόσεις: πληρωμένες, υπόλοιπο, εξόφληση', () => {
    let d = run(start(), plan({ type: 'installment', count: 10, settledCount: 3, amount: 4000, firstDate: '2026-09-10' }));
    expect(E.installmentStatus(d, d.plans[0]!)).toEqual({ paid: 3, left: 7, remaining: 28000, payoffDate: '2027-06-10' });
    expect(E.nextOpen(d.plans[0]!, E.settlements(d))?.date).toBe('2026-12-10');
    d = pay(d, 4000, '2026-11-20');
    expect(E.installmentStatus(d, d.plans[0]!)).toMatchObject({ paid: 4, left: 6 });
    expect(E.dailyStatus(d, '2026-11-21').spentBefore).toBe(4000);
  });
  it('διαγραφή πληρωμής ξανανοίγει την υποχρέωση και η αναίρεση την κλείνει', () => {
    const d = pay(run(start(), plan()), 31000, '2026-11-20');
    const ch = A.deleteTx(d, d.transactions[0]!);
    const gone = run(d, ...ch);
    expect(E.dailyStatus(gone, '2026-11-20')).toMatchObject({ unpaid: 30000, paidToday: 0 });
    const back = run(gone, ...A.revert(d, ch));
    expect(E.dailyStatus(back, '2026-11-20')).toMatchObject({ unpaid: 0, paidToday: 31000 });
    // Και αν ξαναπληρωθεί αντί για αναίρεση, υπάρχει μία μόνο πληρωμή.
    expect(E.live(pay(gone, 32000, '2026-11-20').transactions)).toHaveLength(1);
  });
});

describe('μισθός και κύκλος', () => {
  it('χωρίς επιβεβαίωση δεν αλλάζει το υπόλοιπο και ο κύκλος μεγαλώνει κάθε μέρα', () => {
    const d = start();
    expect(E.balances(d, '2026-12-17').available).toBe(300000);
    expect(E.currentCycle(d, '2026-12-14')).toMatchObject({ days: 29, daysLeft: 1, salaryDue: false });
    expect(E.currentCycle(d, '2026-12-15')).toMatchObject({ days: 30, daysLeft: 1, salaryDue: true });
    expect(E.dailyStatus(d, '2026-12-17').cycleAmount).toBe(32 * 5000);
  });
  it('καθυστερημένη επιβεβαίωση: ο νέος κύκλος από την πραγματική ημερομηνία', () => {
    let d = run(start(), spend(2000, '2026-12-16'));
    d = run(d, ...A.confirmSalary(d, '2026-12', { amount: 160000, date: '2026-12-15', accountId: 'bank' }));
    expect(E.balances(d).available).toBe(300000 + 160000 - 2000);
    expect(E.currentCycle(d, '2026-12-17')).toMatchObject({ start: '2026-12-15', next: '2027-01-15', days: 31, dayNumber: 3 });
    expect(E.dailyStatus(d, '2026-12-17').spentBefore).toBe(2000);
    expect(A.confirmSalary(d, '2026-12', { amount: 1, date: '2026-12-15', accountId: 'bank' })).toEqual([]);
  });
  it('μεγαλύτερο αναμενόμενο ποσό για συγκεκριμένο μήνα', () => {
    const d = run(start(), { store: 'salaryExpectations', rec: { ...A.base(), month: '2027-06', amount: 200000 } });
    expect(E.expectedSalary(d, '2027-05').total).toBe(150000);
    expect(E.expectedSalary(d, '2027-06').total).toBe(200000);
  });
  it('λογαριασμός μισθοδοσίας: επιλογή, αλλιώς τελευταίος μισθός, αλλιώς πρώτος διαθέσιμος', () => {
    let d = start();
    expect(E.salaryAccountId(d)).toBe('bank');
    d = run(d, { store: 'accounts', rec: { ...A.base('b2'), name: 'Δεύτερη', type: 'available', openingBalance: 0, openingDate: '2026-11-16', archived: false } });
    d = run(d, ...A.confirmSalary(d, '2026-12', { amount: 1, date: '2026-12-15', accountId: 'b2' }));
    expect(E.salaryAccountId(d)).toBe('b2');
    d = run(d, A.setSetting(d, 'salaryAccountId', 'bank'));
    expect(E.salaryAccountId(d)).toBe('bank');
    d = run(d, { store: 'accounts', rec: A.touch(d.accounts[0]!, { archived: true }) });
    expect(E.salaryAccountId(d)).toBe('b2');
  });
  it('έλεγχοι ημερομηνιών', () => {
    let d = start();
    d = run(d, ...A.confirmSalary(d, '2026-12', { amount: 160000, date: '2026-12-15', accountId: 'bank' }));
    const t = { kind: 'income' as const, amount: 1, accountId: 'bank', link: { type: 'salary' as const, month: '2027-01' } };
    expect(A.validateTx(d, { ...t, date: '2026-12-15' }, '2027-01-20')).toMatch(/μετά/);
    expect(A.validateTx(d, { ...t, date: '2027-01-14' }, '2027-01-20')).toBeNull();
    expect(A.validateTx(d, { ...t, date: '2027-01-21' }, '2027-01-20')).toMatch(/μέλλον/);
    expect(A.validateTx(d, { kind: 'expense', amount: 100, date: '2026-11-15', accountId: 'bank', categoryId: 'cat-1' }, '2027-01-20')).toMatch(/αρχικό υπόλοιπο/);
    expect(A.validateTx(d, { kind: 'expense', amount: 0, date: '2026-12-15', accountId: 'bank', categoryId: 'cat-1' }, '2027-01-20')).toMatch(/μεγαλύτερο/);
  });
});

describe('κλείσιμο κύκλου', () => {
  const close = (d: Data) => run(d, ...A.confirmSalary(d, '2026-12', { amount: 160000, date: '2026-12-15', accountId: 'bank' }));
  it('περίσσευμα = ποσό κύκλου − έξοδα − απλήρωτες', () => {
    const d = close(run(start(), spend(50000, '2026-11-20'), plan()));
    expect(E.pendingCloses(d)[0]).toMatchObject({ start: '2026-11-16', end: '2026-12-14', days: 29, surplus: 145000 - 50000 - 30000, left: 65000 });
  });
  it('δεν ξεπερνά τα χρήματα πριν από τον νέο μισθό', () => {
    const d = close(run(start({ available: 60000 }), plan()));
    expect(E.pendingCloses(d)[0]).toMatchObject({ surplus: 30000, cappedByMoney: true });
  });
  it('ποτέ κάτω από 0', () => {
    expect(E.pendingCloses(close(run(start(), spend(200000, '2026-11-20'))))[0]!.surplus).toBe(0);
  });
  it('μερική μεταφορά: ίδιο σύνολο, ίδιο όριο νέου κύκλου', () => {
    const d = close(start());
    const c = E.pendingCloses(d)[0]!;
    const after = run(d, ...A.decideClose(c, 40000, 'bank', 'sav', '2026-12-15'));
    expect(E.balances(after).total).toBe(E.balances(d).total);
    expect(E.balances(after).savings).toBe(140000);
    expect(E.pendingCloses(after)).toEqual([]);
    expect(E.dailyStatus(after, '2026-12-15').cycleAmount).toBe(31 * 5000);
    expect(E.dailyStatus(run(d, ...A.decideClose(c, 0, 'bank', 'sav', '2026-12-15')), '2026-12-15').cycleAmount).toBe(31 * 5000);
  });
  it('αλλαγή ορίου δεν αλλάζει κλεισμένο κύκλο', () => {
    const d = close(start());
    expect(E.pendingCloses(run(d, A.setSetting(d, 'dailyLimit', 9000)))[0]!.cycleAmount).toBe(145000);
  });
  it('διαγραφή μισθού: ξανανοίγει ο κύκλος, μόνο για τον τελευταίο', () => {
    let d = close(start());
    const first = d.transactions[0]!;
    expect(E.currentCycle(run(d, ...A.deleteTx(d, first)), '2026-12-15').start).toBe('2026-11-16');
    expect(E.pendingCloses(run(d, ...A.deleteTx(d, first)))).toEqual([]);
    d = run(d, ...A.confirmSalary(d, '2027-01', { amount: 160000, date: '2027-01-15', accountId: 'bank' }));
    expect(A.canDeleteTx(d, first)).toMatch(/τελευταίος/);
  });
});

describe('αντίγραφο και βάση', () => {
  it('εξαγωγή, καθαρισμός, επαναφορά: ίδια δεδομένα και υπόλοιπα', async () => {
    let d = pay(run(start(), plan(), spend(1234, '2026-11-17')), 31000, '2026-11-20');
    d = run(d, ...A.confirmSalary(d, '2026-12', { amount: 160000, date: '2026-12-15', accountId: 'bank' }));
    d = run(d, ...A.deleteTx(d, d.transactions[0]!));
    const db = await openDb('t1');
    await writeChanges(db, (Object.keys(d) as (keyof Data)[]).flatMap((store) => d[store].map((rec) => ({ store, rec }) as Change)));
    const before = await loadAll(db);
    const { text, name } = makeBackup(before);
    expect(name).toMatch(/^antigrafo-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    await replaceAll(db, emptyData());
    expect((await loadAll(db)).accounts).toEqual([]);
    await replaceAll(db, readBackup(text).data);
    const after = await loadAll(db);
    expect(after).toEqual(before);
    expect(E.balances(after)).toEqual(E.balances(d));
    expect(E.dailyStatus(after, '2026-12-16')).toEqual(E.dailyStatus(d, '2026-12-16'));
    db.close();
    // Άνοιγμα ξανά, όπως μετά από ενημέρωση: τίποτα δεν χάνεται.
    const again = await openDb('t1');
    expect(await loadAll(again)).toEqual(before);
    again.close();
  });
  it('απορρίπτει χαλασμένα αρχεία', () => {
    const good = JSON.parse(makeBackup(start()).text);
    expect(() => readBackup('{')).toThrow(/διαβάζεται/);
    expect(() => readBackup('{"a":1}')).toThrow(/δεν είναι αντίγραφο/);
    expect(() => readBackup(JSON.stringify({ ...good, version: 99 }))).toThrow(/νεότερη/);
    good.data.accounts[0].openingBalance = 12.5;
    expect(() => readBackup(JSON.stringify(good))).toThrow(/κατεστραμμένο/);
  });
});

it('ιδιότητα: ό,τι μοιράζεται στις ημέρες δεν ξεπερνά ποτέ το ποσό του κύκλου', () => {
  let d = run(start(), plan());
  let total = 0;
  for (let day = '2026-11-16'; day < '2026-12-15'; day = addDays(day, 1)) {
    if (day === '2026-12-01') d = pay(d, 30000, day);
    const s = E.dailyStatus(d, day);
    expect(s.remainingToday).toBeGreaterThanOrEqual(0);
    d = run(d, spend(s.remainingToday, day));
    total += s.remainingToday;
  }
  expect(total + 30000).toBeLessThanOrEqual(145000);
  expect(total + 30000).toBeGreaterThan(145000 - 30);
});
