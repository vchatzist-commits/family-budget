import { isDay, isMonth, todayInAthens } from '../domain/dates';
import { emptyData, STORES, type Data } from '../domain/types';

export const BACKUP_FORMAT = 'tameio-backup';
export const BACKUP_VERSION = 3;
/** Πίνακες που δεν υπήρχαν σε παλιότερα αντίγραφα, με την έκδοση που προστέθηκαν. */
const ADDED_IN: Partial<Record<keyof Data, number>> = { forecasts: 2, frozenMonths: 2 };

export interface Backup { format: string; version: number; exportedAt: string; data: Data }

export function makeBackup(data: Data, now = new Date()): { name: string; text: string } {
  const b: Backup = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit' }).format(now).replace(':', '');
  return { name: `antigrafo-${todayInAthens(now)}-${time}.json`, text: JSON.stringify(b) };
}

type R = Record<string, unknown>;
const str = (v: unknown) => typeof v === 'string';
const int = (v: unknown) => Number.isSafeInteger(v);
const bool = (v: unknown) => typeof v === 'boolean';
const nul = (f: (v: unknown) => boolean) => (v: unknown) => v === null || f(v);
const oneOf = (...o: string[]) => (v: unknown) => o.includes(v as string);
const link = (v: unknown) => {
  const l = v as R;
  if (typeof v !== 'object' || !v) return false;
  return l.type === 'plan' ? str(l.planId) && int(l.index) : oneOf('salary', 'bonus', 'cycleClose')(l.type) && isMonth(l.month);
};

const SHAPE: Record<keyof Data, Record<string, (v: unknown) => boolean>> = {
  accounts: { name: str, type: oneOf('available', 'savings'), openingBalance: int, openingDate: isDay, archived: bool },
  categories: { name: str, order: int, archived: bool },
  transactions: {
    kind: oneOf('expense', 'income', 'transfer', 'adjustment'), amount: int, date: isDay, accountId: str,
    toAccountId: nul(str), categoryId: nul(str), note: str, source: oneOf('manual', 'auto'), link: nul(link),
  },
  plans: {
    type: oneOf('fixed', 'installment', 'income'), description: str, categoryId: nul(str), amount: int, isEstimate: bool,
    frequency: oneOf('weekly', 'monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'),
    firstDate: isDay, endDate: nul(isDay), count: nul(int), settledCount: int,
  },
  salaryExpectations: { month: isMonth, amount: int },
  holidays: { date: isDay, name: str, action: oneOf('add', 'remove') },
  cycles: { month: isMonth, limit: int, decided: bool },
  settings: { value: (v) => str(v) || int(v) },
  forecasts: { month: isMonth, line: str, amount: int },
  frozenMonths: { month: isMonth, values: (v) => typeof v === 'object' && !!v && Object.values(v).every(int) },
};
const COMMON = { id: str, createdAt: str, updatedAt: str, deletedAt: nul(str) };

/** Ελέγχει ολόκληρο το αρχείο πριν πειραχτεί οτιδήποτε. Πετάει Error με μήνυμα για τον χρήστη. */
export function readBackup(text: string): Backup {
  let b: Backup;
  try { b = JSON.parse(text) as Backup; } catch { throw new Error('Το αρχείο δεν διαβάζεται. Διάλεξε αρχείο που ξεκινά με «antigrafo-».'); }
  if (b?.format !== BACKUP_FORMAT || typeof b.data !== 'object' || !b.data) throw new Error('Το αρχείο δεν είναι αντίγραφο αυτής της εφαρμογής.');
  if (!int(b.version) || b.version > BACKUP_VERSION) throw new Error('Το αντίγραφο φτιάχτηκε από νεότερη έκδοση. Ενημέρωσε πρώτα την εφαρμογή.');
  if (!str(b.exportedAt) || Number.isNaN(Date.parse(b.exportedAt))) throw new Error('Το αντίγραφο είναι κατεστραμμένο (ημερομηνία).');
  const data = emptyData();
  for (const s of STORES) {
    const xs: unknown = b.data[s] ?? (b.version < (ADDED_IN[s] ?? 1) ? [] : undefined);
    if (!Array.isArray(xs)) throw new Error(`Το αντίγραφο είναι ελλιπές (${s}).`);
    const ids = new Set<string>();
    for (const r of xs as R[]) {
      const ok = r && typeof r === 'object' && Object.entries({ ...COMMON, ...SHAPE[s] }).every(([k, f]) => f(r[k]));
      if (!ok || ids.has(r.id as string)) throw new Error(`Το αντίγραφο είναι κατεστραμμένο (${s}).`);
      ids.add(r.id as string);
    }
    (data as unknown as Record<string, unknown>)[s] = xs;
  }
  if (!data.settings.some((x) => x.id === 'startDate')) throw new Error('Το αντίγραφο δεν περιέχει ρυθμίσεις.');
  return { ...b, version: BACKUP_VERSION, data };
}
