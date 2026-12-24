import { addDays, addMonthsToMonth, monthOf, type Day, type Month } from './dates';
import { balances, bonusName, confirmedSalaries, expectedSalary, getConfig, live, occKey, occurrenceDate, settlements, splitSalary } from './engine';
import type { Cents } from './money';
import type { Change, Data, ForecastRec, FrozenMonth, Transaction } from './types';
import { base, touch } from './actions';

/** Γραμμή του πίνακα: 'salary', 'income' (άλλα έσοδα) ή το id μιας κατηγορίας εξόδων. */
export type LineId = string;
export const isIncome = (l: LineId) => l === 'salary' || l === 'income';
export type MonthState = 'none' | 'past' | 'current' | 'future';

/** Προγραμματισμένο ποσό με τον μήνα που αναμένεται και, αν τακτοποιήθηκε, τον μήνα και το ποσό που πράγματι κινήθηκε. */
interface Item { line: LineId; part?: 'salary' | 'bonus'; due: Month; amount: Cents; paid: { month: Month; amount: Cents; at: string } | null }

export interface Cell {
  line: LineId;
  /** Αυτόματη τιμή (παγωμένη για περασμένους μήνες). */
  auto: Cents;
  own: Cents | null;
  forecast: Cents;
  actual: Cents;
  /** Θετικό = καλύτερα από το αναμενόμενο. */
  diff: Cents;
  expected: Cents;
  /** Εκπρόθεσμα προηγούμενων μηνών που προστέθηκαν στο αναμενόμενο. */
  carried: Cents;
  /** Πληρώθηκε νωρίτερα ποσό αυτού του μήνα, ενώ ισχύει δική σου τιμή γραμμένη πριν από την πληρωμή. */
  check: boolean;
}
export interface Totals { income: Cents; expenses: Cents; net: Cents }
export interface MonthView {
  month: Month;
  state: MonthState;
  cells: Cell[];
  forecast: Totals;
  actual: Totals;
  expected: Totals;
  /** Συνολικό υπόλοιπο στο τέλος του μήνα, πραγματικό ή αναμενόμενο. */
  balance: Cents | null;
}
export interface YearView {
  year: number;
  lines: LineId[];
  months: MonthView[];
  forecast: Totals;
  actual: Totals;
  expected: Totals;
  /** Κατηγορίες χωρίς καμία πρόβλεψη σε μήνες που απομένουν. */
  missing: { line: LineId; months: number }[];
}

const lastDay = (m: Month): Day => addDays(`${addMonthsToMonth(m, 1)}-01`, -1);
const key = (m: Month, l: LineId) => `${m}|${l}`;
const add = (map: Map<string, number>, k: string, n: number) => map.set(k, (map.get(k) ?? 0) + n);

export function monthState(data: Data, m: Month, today: Day): MonthState {
  const now = monthOf(today);
  if (m < monthOf(getConfig(data)!.startDate)) return 'none';
  return m < now ? 'past' : m === now ? 'current' : 'future';
}

/** Ο πιο μακρινός μήνας που έχει ήδη τακτοποιηθεί: μια πρόωρη πληρωμή μπορεί να αφορά ακόμα και το επόμενο έτος. */
function latestSettled(data: Data): Month {
  let max = '';
  const plans = new Map(live(data.plans).map((p) => [p.id, p]));
  for (const { link } of live(data.transactions)) {
    const p = link?.type === 'plan' ? plans.get(link.planId) : undefined;
    const m = link?.type === 'salary' || link?.type === 'bonus' ? link.month : link?.type === 'plan' && p ? monthOf(occurrenceDate(p, link.index)) : '';
    if (m > max) max = m;
  }
  return max;
}

function plannedItems(data: Data, upTo: Month): Item[] {
  const items: Item[] = [];
  const paid = settlements(data);
  for (const p of live(data.plans)) {
    for (let n = p.settledCount; ; n++) {
      const date = occurrenceDate(p, n);
      const tx = paid.get(occKey(p.id, n));
      if ((p.count !== null && n >= p.count) || (p.endDate !== null && date > p.endDate) || monthOf(date) > upTo) break;
      items.push({ line: p.type === 'income' ? 'income' : p.categoryId!, due: monthOf(date), amount: p.amount,
        paid: tx ? { month: monthOf(tx.date), amount: tx.amount, at: tx.createdAt } : null });
    }
  }
  const salaries = new Map(confirmedSalaries(data).map((s) => [s.month, s.tx]));
  const bonuses = new Map(live(data.transactions).flatMap((t) => (t.link?.type === 'bonus' ? [[t.link.month, t] as const] : [])));
  for (let m = getConfig(data)!.firstSalaryMonth; m <= upTo; m = addMonthsToMonth(m, 1)) {
    const e = expectedSalary(data, m);
    const push = (part: 'salary' | 'bonus', tx?: Transaction) =>
      items.push({ line: 'salary', part, due: m, amount: e[part], paid: tx ? { month: monthOf(tx.date), amount: tx.amount, at: tx.createdAt } : null });
    push('salary', salaries.get(m));
    if (bonusName(m)) push('bonus', bonuses.get(m));
  }
  return items;
}

function autoOf(items: Item[]): Map<string, Cents> {
  const m = new Map<string, Cents>();
  for (const i of items) add(m, key(i.due, i.line), i.amount);
  return m;
}

export const forecastId = (m: Month, l: LineId) => `fc-${m}-${l}`;

/**
 * Παγώνει τις αυτόματες προβλέψεις όσων μηνών τελείωσαν. Τρέχει στο άνοιγμα, πριν προλάβει να αλλάξει κάτι,
 * ώστε μια μεταγενέστερη αλλαγή π.χ. στο ενοίκιο να μην πειράζει τις παλιές συγκρίσεις.
 */
export function freezePastMonths(data: Data, today: Day): Change[] {
  const cfg = getConfig(data);
  if (!cfg) return [];
  const have = new Set(live(data.frozenMonths).map((f) => f.month));
  const now = monthOf(today);
  const todo: Month[] = [];
  for (let m = monthOf(cfg.startDate); m < now; m = addMonthsToMonth(m, 1)) if (!have.has(m)) todo.push(m);
  if (!todo.length) return [];
  const auto = autoOf(plannedItems(data, todo.at(-1)!));
  return todo.map((month) => {
    const values: Record<LineId, Cents> = {};
    for (const [k, v] of auto) if (k.startsWith(`${month}|`)) values[k.slice(8)] = v;
    return { store: 'frozenMonths', rec: { ...base(`frozen-${month}`), month, values } satisfies FrozenMonth };
  });
}

function monthViews(data: Data, from: Month, to: Month, today: Day): MonthView[] {
  const now = monthOf(today);
  const items = plannedItems(data, [to, now, latestSettled(data)].sort().at(-1)!);
  const auto = autoOf(items);
  const frozen = new Map(live(data.frozenMonths).map((f) => [f.month, f.values]));
  const own = new Map(live(data.forecasts).map((f) => [key(f.month, f.line), f]));

  const actual = new Map<string, Cents>();
  for (const t of live(data.transactions)) {
    if (t.kind === 'expense') add(actual, key(monthOf(t.date), t.categoryId!), t.amount);
    if (t.kind === 'income') add(actual, key(monthOf(t.date), t.link?.type === 'salary' || t.link?.type === 'bonus' ? 'salary' : 'income'), t.amount);
  }

  const paidEarly = new Map<string, Cents>();
  const earlyAt = new Map<string, string>();
  const overdue = new Map<string, Cents>();
  const paidForOther = new Map<string, Cents>();
  for (const i of items) {
    if (!i.paid) {
      // Ο μισθός που καθυστερεί μεταφέρεται με το ποσό που είχε προβλεφθεί για τον μήνα του.
      const mine = i.part ? own.get(key(i.due, i.line))?.amount : undefined;
      if (i.due < now) add(overdue, i.line, mine !== undefined ? splitSalary(mine, i.due)[i.part!] : i.amount);
      continue;
    }
    if (i.paid.month !== i.due) add(paidForOther, key(i.paid.month, i.line), i.paid.amount);
    if (i.paid.month < i.due) {
      const k = key(i.due, i.line);
      add(paidEarly, k, i.amount);
      if (i.paid.at > (earlyAt.get(k) ?? '')) earlyAt.set(k, i.paid.at);
    }
  }
  // Πληρωμές διαγραμμένων πάγιων δεν έχουν πια μήνα λήξης· μένουν απλώς στα πραγματικά.

  const lines = ['salary', 'income', ...live(data.categories).sort((a, b) => a.order - b.order).map((c) => c.id)];
  const cell = (m: Month, state: MonthState, line: LineId): Cell => {
    const k = key(m, line);
    const f = own.get(k);
    const a = (state === 'past' ? frozen.get(m)?.[line] ?? (frozen.has(m) ? 0 : auto.get(k)) : auto.get(k)) ?? 0;
    const forecast = f ? f.amount : a;
    const act = actual.get(k) ?? 0;
    const early = paidEarly.get(k) ?? 0;
    // Η αυτόματη τιμή χωρίς όσα πληρώθηκαν σε προηγούμενο μήνα. Η δική σου μένει όπως την έγραψες.
    const ahead = f ? f.amount : Math.max(0, a - early);
    const carried = state === 'current' ? overdue.get(line) ?? 0 : 0;
    let expected = 0;
    if (state === 'past') expected = act;
    if (state === 'future') expected = ahead;
    if (state === 'current') {
      // Πληρωμές για άλλους μήνες δεν «καλύπτουν» την πρόβλεψη αυτού του μήνα, αλλιώς θα χανόταν ό,τι μένει να πληρωθεί.
      const other = Math.min(act, paidForOther.get(k) ?? 0);
      expected = other + Math.max(ahead, act - other) + carried;
    }
    return {
      line, auto: a, own: f?.amount ?? null, forecast, actual: act, expected, carried,
      diff: isIncome(line) ? act - forecast : forecast - act,
      check: !!f && early > 0 && state !== 'past' && f.updatedAt < earlyAt.get(k)!,
    };
  };
  const totals = (cells: Cell[], f: 'forecast' | 'actual' | 'expected'): Totals => {
    let income = 0;
    let expenses = 0;
    for (const c of cells) if (isIncome(c.line)) income += c[f]; else expenses += c[f];
    return { income, expenses, net: income - expenses };
  };

  // Ξεκινά το αργότερο από τον τρέχοντα μήνα, ώστε τα μελλοντικά υπόλοιπα να αθροίζονται σωστά και σε επόμενα έτη.
  const out: MonthView[] = [];
  let running = 0;
  for (let m = from < now ? from : now; m <= to; m = addMonthsToMonth(m, 1)) {
    const state = monthState(data, m, today);
    const cells = state === 'none' ? [] : lines.map((l) => cell(m, state, l));
    const v = { month: m, state, cells, forecast: totals(cells, 'forecast'), actual: totals(cells, 'actual'), expected: totals(cells, 'expected') };
    let balance: Cents | null = null;
    if (state === 'past') balance = balances(data, lastDay(m)).total;
    if (state === 'current') balance = running = balances(data).total + v.expected.net - v.actual.net;
    if (state === 'future') balance = running = running + v.expected.net;
    if (m >= from) out.push({ ...v, balance });
  }
  return out;
}

const sumTotals = (xs: Totals[]): Totals => xs.reduce((a, b) => ({ income: a.income + b.income, expenses: a.expenses + b.expenses, net: a.net + b.net }), { income: 0, expenses: 0, net: 0 });

export function yearView(data: Data, year: number, today: Day): YearView {
  const months = monthViews(data, `${year}-01`, `${year}-12`, today);
  const active = new Set(live(data.categories).filter((c) => !c.archived).map((c) => c.id));
  const all = months.find((m) => m.cells.length)?.cells.map((c) => c.line) ?? [];
  const cellsOf = (l: LineId) => months.flatMap((m) => m.cells.filter((c) => c.line === l).map((c) => ({ ...c, state: m.state })));
  // Αρχειοθετημένη κατηγορία φαίνεται μόνο αν έχει ποσά μέσα στο έτος.
  const lines = all.filter((l) => isIncome(l) || active.has(l) || cellsOf(l).some((c) => c.forecast || c.actual || c.expected));
  const missing = lines.filter((l) => !isIncome(l) && active.has(l)).flatMap((line) => {
    const cs = cellsOf(line);
    if (cs.some((c) => c.auto > 0)) return [];
    const n = cs.filter((c) => c.state !== 'past' && c.own === null).length;
    return n ? [{ line, months: n }] : [];
  });
  for (const m of months) m.cells = m.cells.filter((c) => lines.includes(c.line));
  return {
    year, lines, months, missing,
    forecast: sumTotals(months.map((m) => m.forecast)), actual: sumTotals(months.map((m) => m.actual)), expected: sumTotals(months.map((m) => m.expected)),
  };
}

/* ---------- Αλλαγές ---------- */

export function setForecast(data: Data, month: Month, line: LineId, amount: Cents | null): Change[] {
  const old = data.forecasts.find((f) => f.id === forecastId(month, line));
  if (amount === null) return old && !old.deletedAt ? [{ store: 'forecasts', rec: touch(old, { deletedAt: new Date().toISOString() }) }] : [];
  const rec: ForecastRec = old ? touch(old, { amount, deletedAt: null }) : { ...base(forecastId(month, line)), month, line, amount };
  return [{ store: 'forecasts', rec }];
}

const laterMonths = (m: Month): Month[] => Array.from({ length: 12 - Number(m.slice(5)) }, (_, i) => addMonthsToMonth(m, i + 1));

/** Ίδια τιμή σε αυτόν και σε όλους τους επόμενους μήνες του έτους. */
export const copyForward = (data: Data, month: Month, line: LineId, amount: Cents): Change[] =>
  [month, ...laterMonths(month)].flatMap((m) => setForecast(data, m, line, amount));

/** Πόσες δικές σου τιμές στους επόμενους μήνες θα αντικαθιστούσε η αντιγραφή. */
export const ownLater = (data: Data, month: Month, line: LineId): number =>
  live(data.forecasts).filter((f) => f.line === line && laterMonths(month).includes(f.month)).length;

const ofYear = (data: Data, year: number) => live(data.forecasts).filter((f) => f.month.startsWith(`${year}-`));

/** Αντιγράφει μόνο τις δικές σου τιμές. Οι αυτόματες υπολογίζονται ξανά για το νέο έτος. */
export function copyYear(data: Data, from: number, to: number): { changes: Change[]; replaces: number } {
  const start = monthOf(getConfig(data)!.startDate);
  const active = new Set(live(data.categories).filter((c) => !c.archived).map((c) => c.id));
  const src = ofYear(data, from).map((f) => ({ ...f, month: `${to}${f.month.slice(4)}` })).filter((f) => f.month >= start && (isIncome(f.line) || active.has(f.line)));
  const existing = new Set(ofYear(data, to).map((f) => f.id));
  return { changes: src.flatMap((f) => setForecast(data, f.month, f.line, f.amount)), replaces: src.filter((f) => existing.has(forecastId(f.month, f.line))).length };
}
