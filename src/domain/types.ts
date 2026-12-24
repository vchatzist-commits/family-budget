import type { Cents } from './money';
import type { Day, Month } from './dates';
import type { HolidayChange } from './holidays';

/** Κοινά πεδία κάθε εγγραφής, έτοιμα για συγχρονισμό (Φάση 3). */
export interface Rec {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Σήμανση διαγραφής: οι εγγραφές δεν σβήνονται φυσικά. */
  deletedAt: string | null;
}

export type AccountType = 'available' | 'savings';
export interface Account extends Rec {
  name: string;
  type: AccountType;
  openingBalance: Cents;
  openingDate: Day;
  archived: boolean;
}

export interface Category extends Rec { name: string; order: number; archived: boolean }

export type Link =
  /** Μισθός του μήνα */
  | { type: 'salary'; month: Month }
  /** Δώρο ή επίδομα του μήνα: μετρά ως μισθός στην πρόβλεψη, αλλά δεν αρχίζει κύκλο */
  | { type: 'bonus'; month: Month }
  /** Πληρωμή/είσπραξη της υπ' αριθμόν index επανάληψης ενός προγραμματισμένου ποσού */
  | { type: 'plan'; planId: string; index: number }
  /** Μεταφορά περισσεύματος του κύκλου που έκλεισε με τον μισθό του μήνα */
  | { type: 'cycleClose'; month: Month };

export type TxKind = 'expense' | 'income' | 'transfer' | 'adjustment';
export interface Transaction extends Rec {
  kind: TxKind;
  /** Πάντα ≥ 0, εκτός από τη διόρθωση, που έχει πρόσημο. */
  amount: Cents;
  date: Day;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  note: string;
  source: 'manual' | 'auto';
  link: Link | null;
}

export type Frequency = 'weekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual';
export type PlanType = 'fixed' | 'installment' | 'income';
/** Πάγιο, δόσεις ή επαναλαμβανόμενο έσοδο. */
export interface Plan extends Rec {
  type: PlanType;
  description: string;
  categoryId: string | null;
  amount: Cents;
  isEstimate: boolean;
  frequency: Frequency;
  firstDate: Day;
  endDate: Day | null;
  /** Πλήθος δόσεων, μόνο για δόσεις. */
  count: number | null;
  /** Πόσες από τις πρώτες επαναλήψεις είχαν τακτοποιηθεί πριν μπουν στην εφαρμογή. */
  settledCount: number;
}

export interface SalaryExpectation extends Rec { month: Month; amount: Cents }
export interface HolidayRec extends Rec, HolidayChange {}
/** Κύκλος που έκλεισε με την επιβεβαίωση του μισθού του μήνα. */
export interface CycleRec extends Rec { month: Month; limit: Cents; decided: boolean }

/** Δική σου πρόβλεψη: αντικαθιστά την αυτόματη. line: 'salary', 'income' ή id κατηγορίας. */
export interface ForecastRec extends Rec { month: Month; line: string; amount: Cents }
/** Αυτόματες προβλέψεις μήνα που τελείωσε, όπως ήταν τότε. */
export interface FrozenMonth extends Rec { month: Month; values: Record<string, Cents> }

export type SettingKey = 'startDate' | 'firstSalaryMonth' | 'dailyLimit' | 'salaryMin' | 'salaryAccountId' | 'firstCycleStart' | 'firstCycleSpent';
export interface Setting extends Rec { value: string | number }

export interface Data {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  plans: Plan[];
  salaryExpectations: SalaryExpectation[];
  holidays: HolidayRec[];
  cycles: CycleRec[];
  settings: Setting[];
  forecasts: ForecastRec[];
  frozenMonths: FrozenMonth[];
}
export type StoreName = keyof Data;
export const STORES: StoreName[] = ['accounts', 'categories', 'transactions', 'plans', 'salaryExpectations', 'holidays', 'cycles', 'settings', 'forecasts', 'frozenMonths'];
export const emptyData = (): Data => ({
  accounts: [], categories: [], transactions: [], plans: [], salaryExpectations: [], holidays: [], cycles: [], settings: [], forecasts: [], frozenMonths: [],
});

export type Change = { [S in StoreName]: { store: S; rec: Data[S][number] } }[StoreName];
