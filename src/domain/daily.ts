import type { Cents } from './money';

export interface DailyInput {
  limit: Cents;
  cycleDays: number;
  /** Ημέρες που απομένουν, μαζί με τη σημερινή. */
  daysLeft: number;
  /** Όλα τα έξοδα του κύκλου έως και χθες. */
  spentBefore: Cents;
  /** Απλήρωτες υποχρεώσεις που λήγουν πριν από τον επόμενο μισθό, μαζί με τις εκπρόθεσμες. */
  unpaid: Cents;
  /** Υποχρεώσεις που πληρώθηκαν σήμερα, με τα πραγματικά ποσά. */
  paidToday: Cents;
  /** Όσα από τα paidToday έφυγαν από λογαριασμό «Διαθέσιμο». Αν λείπει, όλα. */
  paidTodayFromAvailable?: Cents;
  /** Σημερινά έξοδα εκτός από πληρωμές υποχρεώσεων. */
  otherToday: Cents;
  /** Διαθέσιμο πριν από όλα τα σημερινά έξοδα. */
  availableBeforeToday: Cents;
}

export interface DailyResult {
  cycleAmount: Cents;
  committed: Cents;
  /** Ό,τι μένει να μοιραστεί στις ημέρες, βάσει ορίου / βάσει χρημάτων. */
  limitPool: Cents;
  moneyPool: Cents;
  todayAmount: Cents;
  remainingToday: Cents;
  /** Πόσο ξεπερνούν οι υποχρεώσεις ό,τι απομένει από το ποσό του κύκλου. */
  overCommitted: Cents;
  /** Πόσα χρήματα λείπουν για να φτάσει το διαθέσιμο έως τον μισθό με το όριο. */
  moneyShort: Cents;
}

export function computeDaily(i: DailyInput): DailyResult {
  const cycleAmount = i.limit * i.cycleDays;
  const committed = i.unpaid + i.paidToday;
  const limitPool = cycleAmount - i.spentBefore - committed;
  // Πληρωμή υποχρέωσης από την αποταμίευση δεν μειώνει το διαθέσιμο, άρα δεν δεσμεύει χρήματα από αυτό.
  const moneyPool = i.availableBeforeToday - i.unpaid - (i.paidTodayFromAvailable ?? i.paidToday);
  const days = Math.max(1, i.daysLeft);
  const todayAmount = Math.max(0, Math.floor(Math.min(limitPool, moneyPool) / days));
  return {
    cycleAmount,
    committed,
    limitPool,
    moneyPool,
    todayAmount,
    remainingToday: todayAmount - i.otherToday,
    overCommitted: committed > 0 ? Math.max(0, -limitPool) : 0,
    moneyShort: moneyPool < limitPool ? Math.max(0, Math.max(limitPool, 0) - moneyPool) : 0,
  };
}
