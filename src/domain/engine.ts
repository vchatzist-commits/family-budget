import { addDays, addMonths, addMonthsToMonth, daysBetween, type Day, type Month } from './dates';
import { computeDaily, type DailyResult } from './daily';
import { salaryDate } from './holidays';
import type { Cents } from './money';
import type { CycleRec, Data, Frequency, Plan, SettingKey, Transaction } from './types';

export const live = <T extends { deletedAt: string | null }>(xs: T[]): T[] => xs.filter((x) => !x.deletedAt);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export interface Config { startDate: Day; firstSalaryMonth: Month; dailyLimit: Cents; salaryMin: Cents }

/** null όσο δεν έχει γίνει η αρχική ρύθμιση. */
export function getConfig(data: Data): Config | null {
  const get = (k: SettingKey) => live(data.settings).find((s) => s.id === k)?.value;
  const startDate = get('startDate');
  if (startDate === undefined) return null;
  return {
    startDate: String(startDate),
    firstSalaryMonth: String(get('firstSalaryMonth')),
    dailyLimit: Number(get('dailyLimit')),
    salaryMin: Number(get('salaryMin') ?? 0),
  };
}
const mustConfig = (data: Data): Config => {
  const c = getConfig(data);
  if (!c) throw new Error('Δεν έχει γίνει η αρχική ρύθμιση');
  return c;
};

/* ---------- Υπόλοιπα ---------- */

/** Πόσο αλλάζει μια κίνηση το υπόλοιπο ενός λογαριασμού. */
export function effectOn(tx: Transaction, accountId: string): Cents {
  let e = 0;
  if (tx.accountId === accountId) e += tx.kind === 'income' || tx.kind === 'adjustment' ? tx.amount : -tx.amount;
  if (tx.kind === 'transfer' && tx.toAccountId === accountId) e += tx.amount;
  return e;
}

/** Υπόλοιπο στο τέλος της ημέρας upTo (ή συνολικά). */
export function accountBalance(data: Data, accountId: string, upTo?: Day): Cents {
  const a = data.accounts.find((x) => x.id === accountId);
  if (!a || a.deletedAt || (upTo && a.openingDate > upTo)) return 0;
  return a.openingBalance + sum(live(data.transactions).filter((t) => !upTo || t.date <= upTo).map((t) => effectOn(t, accountId)));
}

export interface Balances { available: Cents; savings: Cents; total: Cents }
export function balances(data: Data, upTo?: Day): Balances {
  const of = (type: string) => sum(live(data.accounts).filter((a) => a.type === type).map((a) => accountBalance(data, a.id, upTo)));
  const available = of('available');
  const savings = of('savings');
  return { available, savings, total: available + savings };
}

/* ---------- Προγραμματισμένα ποσά ---------- */

const MONTH_STEP: Record<Exclude<Frequency, 'weekly'>, number> = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, annual: 12 };

/** Ημερομηνία της n-οστής επανάληψης. Υπολογίζεται πάντα από την πρώτη, ώστε η 31η να μη «γλιστρά». */
export function occurrenceDate(p: Pick<Plan, 'frequency' | 'firstDate'>, n: number): Day {
  return p.frequency === 'weekly' ? addDays(p.firstDate, 7 * n) : addMonths(p.firstDate, MONTH_STEP[p.frequency] * n);
}

export interface Occurrence { plan: Plan; index: number; date: Day; amount: Cents }

/** Υπάρχει η επανάληψη n σύμφωνα με το πλήθος και το τέλος; */
const exists = (p: Plan, n: number, date: Day) =>
  (p.count === null || n < p.count) && (p.endDate === null || date <= p.endDate);

export const occKey = (planId: string, index: number) => `${planId}:${index}`;

/** Οι κινήσεις που εξοφλούν επαναλήψεις, ανά κλειδί. */
export function settlements(data: Data): Map<string, Transaction> {
  const m = new Map<string, Transaction>();
  for (const t of live(data.transactions)) if (t.link?.type === 'plan') m.set(occKey(t.link.planId, t.link.index), t);
  return m;
}

/** Ανοιχτές επαναλήψεις ενός προγραμματισμένου έως και την ημέρα upTo. Με asOf: όπως ήταν στο τέλος εκείνης της ημέρας. */
export function openOccurrences(p: Plan, paid: Map<string, Transaction>, upTo: Day, asOf?: Day): Occurrence[] {
  const out: Occurrence[] = [];
  for (let n = p.settledCount; ; n++) {
    const date = occurrenceDate(p, n);
    if (date > upTo || !exists(p, n, date)) break;
    const tx = paid.get(occKey(p.id, n));
    if (!tx || (asOf && tx.date > asOf)) out.push({ plan: p, index: n, date, amount: p.amount });
  }
  return out;
}

/** Η επόμενη ανοιχτή επανάληψη, όσο μακριά κι αν είναι, ή null αν τελείωσαν. */
export function nextOpen(p: Plan, paid: Map<string, Transaction>): Occurrence | null {
  for (let n = p.settledCount; ; n++) {
    const date = occurrenceDate(p, n);
    if (!exists(p, n, date)) return null;
    if (!paid.has(occKey(p.id, n))) return { plan: p, index: n, date, amount: p.amount };
  }
}

const byDate = (a: Occurrence, b: Occurrence) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** Απλήρωτα πάγια και δόσεις που λήγουν έως και την ημέρα upTo, μαζί με τα εκπρόθεσμα. */
export function unpaidObligations(data: Data, upTo: Day, asOf?: Day): Occurrence[] {
  const paid = settlements(data);
  return live(data.plans).filter((p) => p.type !== 'income').flatMap((p) => openOccurrences(p, paid, upTo, asOf)).sort(byDate);
}

export function pendingIncomes(data: Data, upTo: Day): Occurrence[] {
  const paid = settlements(data);
  return live(data.plans).filter((p) => p.type === 'income').flatMap((p) => openOccurrences(p, paid, upTo)).sort(byDate);
}

export interface InstallmentStatus { paid: number; left: number; remaining: Cents; payoffDate: Day }
export function installmentStatus(data: Data, p: Plan): InstallmentStatus {
  const count = p.count ?? 0;
  const linked = [...settlements(data).values()].filter((t) => t.link?.type === 'plan' && t.link.planId === p.id && t.link.index >= p.settledCount).length;
  const paid = Math.min(count, p.settledCount + linked);
  return { paid, left: count - paid, remaining: (count - paid) * p.amount, payoffDate: occurrenceDate(p, Math.max(0, count - 1)) };
}

/* ---------- Μισθός και κύκλος ---------- */

export interface Salary { month: Month; tx: Transaction }
export function confirmedSalaries(data: Data): Salary[] {
  return live(data.transactions)
    .flatMap((tx) => (tx.link?.type === 'salary' ? [{ month: tx.link.month, tx }] : []))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** 14 μισθοί τον χρόνο: πόσοι επιπλέον μισθοί μπαίνουν σε ποιον μήνα. */
const BONUS: Record<string, { name: string; salaries: number }> = {
  '04': { name: 'Δώρο Πάσχα', salaries: 0.5 },
  '07': { name: 'Επίδομα αδείας', salaries: 0.5 },
  '12': { name: 'Δώρο Χριστουγέννων', salaries: 1 },
};
export const bonusName = (month: Month): string | null => BONUS[month.slice(5)]?.name ?? null;

export interface SalaryParts { total: Cents; salary: Cents; bonus: Cents }
/** Μοιράζει το σύνολο ενός μήνα σε μισθό και δώρο, με την αναλογία τους. */
export function splitSalary(total: Cents, month: Month): SalaryParts {
  const extra = BONUS[month.slice(5)]?.salaries ?? 0;
  const bonus = Math.round((total * extra) / (1 + extra));
  return { total, bonus, salary: total - bonus };
}
/** Αναμενόμενα για τον μήνα: ο ελάχιστος μισθός μαζί με το δώρο, εκτός αν έχει οριστεί μεγαλύτερο σύνολο. */
export function expectedSalary(data: Data, month: Month): SalaryParts {
  const o = live(data.salaryExpectations).find((s) => s.month === month);
  return splitSalary(Math.max(minSalaryTotal(data, month), o?.amount ?? 0), month);
}
export const minSalaryTotal = (data: Data, month: Month): Cents =>
  Math.round(mustConfig(data).salaryMin * (1 + (BONUS[month.slice(5)]?.salaries ?? 0)));

export interface Bonus { month: Month; name: string; amount: Cents; date: Day }
/** Δώρα που δεν έχουν επιβεβαιωθεί, έως και τον μήνα upTo. Η ημερομηνία είναι ενδεικτική: η ημέρα μισθού του μήνα. */
export function openBonuses(data: Data, upTo: Month): Bonus[] {
  const done = new Set(live(data.transactions).flatMap((t) => (t.link?.type === 'bonus' ? [t.link.month] : [])));
  const holidays = live(data.holidays);
  const out: Bonus[] = [];
  for (let month = mustConfig(data).firstSalaryMonth; month <= upTo; month = addMonthsToMonth(month, 1)) {
    const name = bonusName(month);
    const amount = name ? expectedSalary(data, month).bonus : 0;
    if (name && amount > 0 && !done.has(month)) out.push({ month, name, amount, date: salaryDate(month, holidays) });
  }
  return out;
}

/**
 * Ο πρώτος κύκλος μπορεί να μετρά από τον μισθό πριν από την έναρξη της εφαρμογής. Τα έξοδα εκείνων των ημερών
 * μπαίνουν ως ένα σύνολο: μετράνε στο όριο, όχι στα υπόλοιπα (έχουν ήδη αφαιρεθεί) ούτε στην πρόβλεψη.
 */
export function firstCycle(data: Data): { start: Day; spent: Cents; asked: boolean } {
  const { startDate } = mustConfig(data);
  const get = (k: SettingKey) => live(data.settings).find((s) => s.id === k)?.value;
  const start = get('firstCycleStart');
  const earlier = start !== undefined && String(start) < startDate;
  return { start: earlier ? String(start) : startDate, spent: earlier ? Number(get('firstCycleSpent') ?? 0) : 0, asked: start !== undefined };
}
/** Η αναμενόμενη ημέρα του τελευταίου μισθού πριν από την έναρξη της εφαρμογής. */
export const paydayBeforeStart = (data: Data): Day =>
  salaryDate(addMonthsToMonth(mustConfig(data).firstSalaryMonth, -1), live(data.holidays));

export interface Cycle {
  start: Day;
  /** Η ημέρα που αρχίζει ο επόμενος κύκλος. Αν ο μισθός καθυστερεί, η αυριανή. */
  next: Day;
  days: number;
  dayNumber: number;
  daysLeft: number;
  salaryMonth: Month;
  salaryExpected: Day;
  /** Έφτασε η αναμενόμενη ημέρα χωρίς επιβεβαίωση: ο κύκλος μεγαλώνει μία ημέρα τη φορά. */
  salaryDue: boolean;
}

export function currentCycle(data: Data, today: Day): Cycle {
  const cfg = mustConfig(data);
  const last = confirmedSalaries(data).at(-1);
  const start = last ? last.tx.date : firstCycle(data).start;
  const salaryMonth = last ? addMonthsToMonth(last.month, 1) : cfg.firstSalaryMonth;
  const salaryExpected = salaryDate(salaryMonth, live(data.holidays));
  const salaryDue = salaryExpected <= today;
  const next = salaryDue ? addDays(today, 1) : salaryExpected;
  return {
    start, next, salaryMonth, salaryExpected, salaryDue,
    days: daysBetween(start, next),
    dayNumber: daysBetween(start, today) + 1,
    daysLeft: daysBetween(today, next),
  };
}

export const isObligationPayment = (t: Transaction) => t.kind === 'expense' && t.link?.type === 'plan';

export interface DailyStatus extends DailyResult {
  cycle: Cycle;
  limit: Cents;
  spentBefore: Cents;
  spentToday: Cents;
  unpaid: Cents;
  paidToday: Cents;
  available: Cents;
  /** Διαθέσιμο τώρα, μείον τις απλήρωτες υποχρεώσεις έως τον μισθό. */
  moneyLeft: Cents;
  /** Το κύριο ποσό της αρχικής: moneyLeft ÷ ημέρες που απομένουν, μαζί με τη σημερινή. */
  perDay: Cents;
  /** Ό,τι μένει από το ποσό του κύκλου μετά και τα σημερινά έξοδα. */
  limitLeft: Cents;
  /** Όριο × ημέρες που πέρασαν − όλα τα έξοδα του κύκλου έως και σήμερα. Αρνητικό = έλλειμμα. */
  vsLimitToday: Cents;
  /** Πόσα θα περισσέψουν (ή θα λείψουν) την ημέρα του μισθού, αν τηρηθεί το όριο. */
  vsLimitAtEnd: Cents;
}

export function dailyStatus(data: Data, today: Day): DailyStatus {
  const limit = mustConfig(data).dailyLimit;
  const cycle = currentCycle(data, today);
  const expenses = live(data.transactions).filter((t) => t.kind === 'expense');
  const todays = expenses.filter((t) => t.date === today);
  const availableIds = new Set(live(data.accounts).filter((a) => a.type === 'available').map((a) => a.id));
  const total = (ts: Transaction[]) => sum(ts.map((t) => t.amount));
  const fromAvailable = (ts: Transaction[]) => ts.filter((t) => availableIds.has(t.accountId));
  const obligations = todays.filter(isObligationPayment);
  const spentToday = total(todays.filter((t) => !isObligationPayment(t)));
  const prior = confirmedSalaries(data).length ? 0 : firstCycle(data).spent;
  const spentBefore = prior + total(expenses.filter((t) => t.date >= cycle.start && t.date < today));
  const unpaid = sum(unpaidObligations(data, addDays(cycle.next, -1)).map((o) => o.amount));
  const paidToday = total(obligations);
  const r = computeDaily({
    limit, cycleDays: cycle.days, daysLeft: cycle.daysLeft, spentBefore, unpaid, paidToday,
    paidTodayFromAvailable: total(fromAvailable(obligations)),
    otherToday: spentToday,
    availableBeforeToday: balances(data).available + total(fromAvailable(todays)),
  });
  const { available } = balances(data);
  const moneyLeft = available - unpaid;
  const spent = spentBefore + total(todays);
  const limitLeft = r.cycleAmount - spent - unpaid;
  return {
    ...r, cycle, limit, spentBefore, spentToday, unpaid, paidToday, available, moneyLeft, limitLeft,
    perDay: Math.max(0, Math.floor(moneyLeft / Math.max(1, cycle.daysLeft))),
    vsLimitToday: limit * cycle.dayNumber - spent,
    vsLimitAtEnd: moneyLeft - Math.max(0, limitLeft),
  };
}

/** Ο λογαριασμός μισθοδοσίας: όποιον όρισε ο χρήστης, αλλιώς εκεί που μπήκε ο τελευταίος μισθός, αλλιώς ο πρώτος διαθέσιμος. */
export function salaryAccountId(data: Data): string {
  const active = live(data.accounts).filter((a) => !a.archived);
  const chosen = live(data.settings).find((s) => s.id === 'salaryAccountId')?.value;
  const last = confirmedSalaries(data).at(-1)?.tx.accountId;
  return (active.find((a) => a.id === chosen) ?? active.find((a) => a.id === last) ?? active.find((a) => a.type === 'available') ?? active[0])?.id ?? '';
}

/* ---------- Κλείσιμο κύκλου ---------- */

export interface ClosedCycle {
  rec: CycleRec;
  start: Day;
  end: Day;
  days: number;
  cycleAmount: Cents;
  expenses: Cents;
  unpaid: Cents;
  availableAtEnd: Cents;
  surplus: Cents;
  /** Περιορίστηκε το περίσσευμα από τα χρήματα που υπήρχαν; */
  cappedByMoney: boolean;
  moved: Cents;
  left: Cents;
}

export function closedCycle(data: Data, rec: CycleRec): ClosedCycle | null {
  const salaries = confirmedSalaries(data);
  const i = salaries.findIndex((s) => s.month === rec.month);
  if (i < 0) return null;
  const start = i === 0 ? firstCycle(data).start : salaries[i - 1]!.tx.date;
  const next = salaries[i]!.tx.date;
  const days = daysBetween(start, next);
  if (days <= 0) return null;
  const end = addDays(next, -1);
  const txs = live(data.transactions);
  const expenses = (i === 0 ? firstCycle(data).spent : 0) + sum(txs.filter((t) => t.kind === 'expense' && t.date >= start && t.date <= end).map((t) => t.amount));
  const unpaid = sum(unpaidObligations(data, end, end).map((o) => o.amount));
  const moves = txs.filter((t) => t.link?.type === 'cycleClose' && t.link.month === rec.month);
  const moved = sum(moves.map((t) => t.amount));
  const availableAtEnd = balances(data, end).available + sum(moves.filter((t) => t.date <= end).map((t) => t.amount));
  const cycleAmount = rec.limit * days;
  const byLimit = cycleAmount - expenses - unpaid;
  const byMoney = availableAtEnd - unpaid;
  const surplus = Math.max(0, Math.min(byLimit, byMoney));
  return {
    rec, start, end, days, cycleAmount, expenses, unpaid, availableAtEnd, surplus, moved,
    cappedByMoney: byMoney < byLimit && byLimit > 0,
    left: Math.max(0, surplus - moved),
  };
}

export const pendingCloses = (data: Data): ClosedCycle[] =>
  live(data.cycles).filter((c) => !c.decided).flatMap((c) => closedCycle(data, c) ?? []).sort((a, b) => (a.start < b.start ? -1 : 1));
