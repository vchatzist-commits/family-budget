import { formatDay, formatMonthGen, type Day, type Month } from './dates';
import { accountBalance, bonusName, confirmedSalaries, getConfig, live, occKey, settlements, type ClosedCycle, type Occurrence } from './engine';
import type { Cents } from './money';
import type { Account, Category, Change, CycleRec, Data, Link, Plan, Rec, Setting, SettingKey, Transaction } from './types';

/** Οι ενέργειες δεν αποθηκεύουν τίποτα: επιστρέφουν τις εγγραφές που πρέπει να γραφτούν μαζί. */

export const newId = (): string => crypto.randomUUID();
const nowIso = () => new Date().toISOString();
export const base = (id = newId()): Rec => ({ id, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null });
export const touch = <T extends Rec>(r: T, patch: Partial<T> = {}): T => ({ ...r, ...patch, updatedAt: nowIso() });

export const DEFAULT_CATEGORIES = ['Σούπερ μάρκετ', 'Δώρα', 'Καύσιμα', 'Προσωπικά', 'Λογαριασμοί', 'Έκτακτα'];

export const setSetting = (data: Data, id: SettingKey, value: string | number): Change => {
  const old = data.settings.find((s) => s.id === id);
  const rec: Setting = old ? touch(old, { value, deletedAt: null }) : { ...base(id), value };
  return { store: 'settings', rec };
};

export interface SetupInput {
  today: Day;
  accounts: Pick<Account, 'name' | 'type' | 'openingBalance'>[];
  dailyLimit: Cents;
  salaryMin: Cents;
  firstSalaryMonth: Month;
}
export function setup(data: Data, i: SetupInput): Change[] {
  return [
    setSetting(data, 'startDate', i.today),
    setSetting(data, 'dailyLimit', i.dailyLimit),
    setSetting(data, 'salaryMin', i.salaryMin),
    setSetting(data, 'firstSalaryMonth', i.firstSalaryMonth),
    ...i.accounts.map((a): Change => ({ store: 'accounts', rec: { ...base(), ...a, openingDate: i.today, archived: false } })),
    ...DEFAULT_CATEGORIES.map((name, order): Change => ({ store: 'categories', rec: { ...base(`cat-${order + 1}`), name, order, archived: false } satisfies Category })),
  ];
}

export type TxInput = Pick<Transaction, 'kind' | 'amount' | 'date' | 'accountId'> & Partial<Pick<Transaction, 'toAccountId' | 'categoryId' | 'note' | 'link'>>;

export function makeTx(i: TxInput, id?: string): Transaction {
  return { ...base(id), toAccountId: null, categoryId: null, note: '', link: null, source: 'manual', ...i };
}

/** Μήνυμα λάθους για τον χρήστη, ή null αν η κίνηση είναι σωστή. id: της κίνησης που επεξεργάζεται. */
export function validateTx(data: Data, t: TxInput, today: Day, id?: string): string | null {
  const linkedOrAdjust = t.link || t.kind === 'adjustment';
  if (!Number.isSafeInteger(t.amount)) return 'Το ποσό δεν διαβάζεται. Γράψε το π.χ. 12,50.';
  if (t.kind !== 'adjustment' && t.amount < 0) return 'Το ποσό δεν μπορεί να είναι αρνητικό.';
  if (t.amount === 0 && !linkedOrAdjust) return 'Βάλε ποσό μεγαλύτερο από 0.';
  if (t.date > today) return 'Η ημερομηνία δεν μπορεί να είναι στο μέλλον.';
  const account = live(data.accounts).find((a) => a.id === t.accountId);
  if (!account) return 'Διάλεξε λογαριασμό.';
  const involved = [account];
  if (t.kind === 'expense' && !t.categoryId) return 'Διάλεξε κατηγορία.';
  if (t.kind === 'transfer') {
    const to = live(data.accounts).find((a) => a.id === t.toAccountId);
    if (!to) return 'Διάλεξε σε ποιον λογαριασμό πάνε τα χρήματα.';
    if (to.id === account.id) return 'Διάλεξε δύο διαφορετικούς λογαριασμούς.';
    involved.push(to);
  }
  for (const a of involved) {
    if (t.date < a.openingDate) return `Ο λογαριασμός «${a.name}» ξεκινά στις ${formatDay(a.openingDate)}. Ό,τι έγινε πριν υπάρχει ήδη στο αρχικό υπόλοιπο.`;
  }
  if (t.link?.type === 'salary') {
    const { month } = t.link;
    const others = confirmedSalaries(data).filter((s) => s.tx.id !== id && s.month !== month);
    const prev = others.filter((s) => s.month < month).at(-1);
    const next = others.find((s) => s.month > month);
    if (prev && t.date <= prev.tx.date) return `Ο μισθός ${formatMonthGen(prev.month)} μπήκε στις ${formatDay(prev.tx.date)}. Η ημερομηνία πρέπει να είναι μετά.`;
    if (next && t.date >= next.tx.date) return `Ο μισθός ${formatMonthGen(next.month)} μπήκε στις ${formatDay(next.tx.date)}. Η ημερομηνία πρέπει να είναι πριν.`;
  }
  return null;
}

export const salaryTxId = (month: Month) => `salary-${month}`;
export const paymentTxId = (planId: string, index: number) => `pay-${planId}-${index}`;
const cycleId = (month: Month) => `cycle-${month}`;

interface Settle { amount: Cents; date: Day; accountId: string }

/** Επιβεβαίωση μισθού: το έσοδο και η εγγραφή κλεισίματος του κύκλου που τελείωσε, μαζί. */
export function confirmSalary(data: Data, month: Month, s: Settle): Change[] {
  const id = salaryTxId(month);
  if (live(data.transactions).some((t) => t.id === id)) return [];
  const link: Link = { type: 'salary', month };
  const cycle: CycleRec = { ...base(cycleId(month)), month, limit: getConfig(data)!.dailyLimit, decided: false };
  return [
    { store: 'transactions', rec: makeTx({ kind: 'income', ...s, note: `Μισθός ${formatMonthGen(month)}`, link }, id) },
    { store: 'cycles', rec: cycle },
  ];
}

/** Το δώρο είναι έσοδο που δεν αλλάζει τον κύκλο ή το ημερήσιο όριο. */
export function confirmBonus(data: Data, month: Month, s: Settle): Change[] {
  const id = `bonus-${month}`;
  if (live(data.transactions).some((t) => t.id === id)) return [];
  return [{ store: 'transactions', rec: makeTx({ kind: 'income', ...s, note: `${bonusName(month)} ${month.slice(0, 4)}`, link: { type: 'bonus', month } }, id) }];
}

/** «Πληρώθηκε» ή «Μπήκε». Το σταθερό αναγνωριστικό αποκλείει τη διπλή καταχώριση της ίδιας επανάληψης. */
export function settleOccurrence(data: Data, o: Occurrence, s: Settle): Change[] {
  if (settlements(data).has(occKey(o.plan.id, o.index))) return [];
  const income = o.plan.type === 'income';
  return [{
    store: 'transactions',
    rec: makeTx({
      kind: income ? 'income' : 'expense', ...s, note: o.plan.description,
      categoryId: income ? null : o.plan.categoryId,
      link: { type: 'plan', planId: o.plan.id, index: o.index },
    }, paymentTxId(o.plan.id, o.index)),
  }];
}

/** Μόνο ο τελευταίος μισθός διαγράφεται, αλλιώς θα ενώνονταν δύο κλεισμένοι κύκλοι. */
export function canDeleteTx(data: Data, t: Transaction): string | null {
  if (t.link?.type === 'salary' && confirmedSalaries(data).at(-1)?.tx.id !== t.id) {
    return 'Διαγράφεται μόνο ο τελευταίος μισθός. Μπορείς να διορθώσεις το ποσό ή την ημερομηνία.';
  }
  return null;
}

/** Για την αναίρεση αρκεί να ξαναγραφτούν οι παλιές εγγραφές (βλ. revert). */
export function deleteTx(data: Data, t: Transaction): Change[] {
  const deletedAt = nowIso();
  const out: Change[] = [{ store: 'transactions', rec: touch(t, { deletedAt }) }];
  if (t.link?.type === 'salary') {
    const c = data.cycles.find((x) => x.id === cycleId((t.link as { month: Month }).month));
    if (c) out.push({ store: 'cycles', rec: touch(c, { deletedAt }) });
  }
  return out;
}

/** Οι εγγραφές όπως ήταν πριν από τις αλλαγές, με νέο χρόνο αλλαγής. Όσες ήταν νέες σημειώνονται ως διαγραμμένες. */
export function revert(before: Data, changes: Change[]): Change[] {
  return changes.flatMap(({ store, rec }) => {
    const old = (before[store] as Rec[]).find((r) => r.id === rec.id);
    return [{ store, rec: old ? touch(old) : touch(rec as Rec, { deletedAt: nowIso() }) } as Change];
  });
}

export function correctBalance(data: Data, accountId: string, real: Cents, today: Day): Change[] {
  const diff = real - accountBalance(data, accountId);
  return diff === 0 ? [] : [{ store: 'transactions', rec: makeTx({ kind: 'adjustment', amount: diff, date: today, accountId, note: 'Διόρθωση υπολοίπου' }) }];
}

/** Απόφαση για το περίσσευμα. amount = 0 σημαίνει ότι μένει όλο στο διαθέσιμο. */
export function decideClose(c: ClosedCycle, amount: Cents, fromId: string, toId: string, today: Day): Change[] {
  const out: Change[] = [{ store: 'cycles', rec: touch(c.rec, { decided: true }) }];
  if (amount > 0) {
    out.push({ store: 'transactions', rec: makeTx({ kind: 'transfer', amount, date: today, accountId: fromId, toAccountId: toId, note: 'Περίσσευμα κύκλου', link: { type: 'cycleClose', month: c.rec.month } }) });
  }
  return out;
}

/** Οι ημερομηνίες κλειδώνουν μετά την πρώτη πληρωμή, για να μην αλλάξει αντιστοίχιση η πληρωμή. */
export const planLocked = (data: Data, p: Plan) => live(data.transactions).some((t) => t.link?.type === 'plan' && t.link.planId === p.id);

export function applyChanges(data: Data, changes: Change[]): Data {
  const out = { ...data } as Record<string, Rec[]>;
  for (const { store, rec } of changes) {
    const xs = out[store]!;
    out[store] = xs.some((r) => r.id === rec.id) ? xs.map((r) => (r.id === rec.id ? rec : r)) : [...xs, rec];
  }
  return out as unknown as Data;
}
