import { useState } from 'react';
import { useStore } from '../data/store';
import * as A from '../domain/actions';
import { addDays, formatDay, formatMonth, type Day, type Month } from '../domain/dates';
import * as E from '../domain/engine';
import { formatMoney } from '../domain/money';
import type { Account, Category, Change, Frequency, Plan, PlanType, Transaction, TxKind } from '../domain/types';
import { AccountSelect, CardNote, CategoryChips, Confirm, DateInput, DebtToggle, ErrorText, Field, MoneyInput, Segmented, Sheet, useAccounts, useDefaultAccount, useMoney } from './kit';

const BAD_AMOUNT = 'Γράψε το ποσό, π.χ. 12,50.';

/* ---------- Κίνηση ---------- */

export function TxForm({ tx, kind: initial = 'expense' }: { tx?: Transaction; kind?: TxKind }) {
  const { data, today, commit, closeSheet } = useStore();
  const fallback = useDefaultAccount();
  const [kind, setKind] = useState<TxKind>(tx?.kind ?? initial);
  const money = useMoney(tx?.amount);
  const [categoryId, setCategory] = useState(tx?.categoryId ?? null);
  const [date, setDate] = useState<Day | ''>(tx?.date ?? today);
  const accounts = useAccounts(tx?.accountId);
  const [accountId, setAccount] = useState(tx?.accountId ?? fallback);
  const [toId, setTo] = useState(tx?.toAccountId ?? accounts.find((a) => a.type === 'savings')?.id ?? '');
  const [note, setNote] = useState(tx?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  if (tx?.kind === 'adjustment') return <AdjustmentView tx={tx} />;

  const save = async () => {
    if (money.cents === null) return setError(BAD_AMOUNT);
    if (!date) return setError('Διάλεξε ημερομηνία.');
    const input: A.TxInput = {
      kind, amount: money.cents, date, accountId, note: note.trim(), link: tx?.link ?? null,
      categoryId: kind === 'expense' ? categoryId : null,
      toAccountId: kind === 'transfer' ? toId : null,
    };
    const err = A.validateTx(data, input, today, tx?.id);
    if (err) return setError(err);
    const rec = tx ? A.touch(tx, input) : A.makeTx(input);
    if (await commit([{ store: 'transactions', rec }], tx ? 'Αποθηκεύτηκε' : `Καταχωρίστηκε: ${formatMoney(input.amount)}`)) {
      closeSheet();
    }
  };

  const title = tx ? 'Επεξεργασία κίνησης' : { expense: 'Νέο έξοδο', income: 'Νέο έσοδο', transfer: 'Μεταφορά', adjustment: '' }[kind];
  return (
    <Sheet title={title} onSubmit={save}>
      {!tx?.link && <Segmented label="Είδος" value={kind} onChange={(k) => { setKind(k); setError(null); }} options={[['expense', 'Έξοδο'], ['income', 'Έσοδο'], ['transfer', 'Μεταφορά']]} />}
      <MoneyInput m={money} big autoFocus={!tx} />
      {kind === 'expense' && <CategoryChips value={categoryId} onChange={setCategory} />}
      {kind !== 'transfer' && accounts.length > 1 && <div className="inline"><AccountSelect label={kind === 'expense' ? 'Από' : 'Σε'} value={accountId} onChange={setAccount} /></div>}
      {kind === 'transfer' && (
        <div className="two">
          <AccountSelect label="Από" value={accountId} onChange={setAccount} />
          <AccountSelect label="Προς" value={toId} onChange={setTo} />
        </div>
      )}
      {kind === 'transfer' && accounts.length < 2 && <p className="note">Για μεταφορά χρειάζεσαι δεύτερο λογαριασμό. Πρόσθεσέ τον από Ρυθμίσεις → Λογαριασμοί.</p>}
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Αποθήκευση</button>
      <Field label="Ημερομηνία"><DateInput label="Ημερομηνία" value={date} onChange={setDate} max={today} /></Field>
      <Field label="Σημείωση (προαιρετικά)"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
      {tx?.link?.type === 'plan' && <p className="muted">Συνδέεται με προγραμματισμένο ποσό. Αν τη διαγράψεις, θα ξαναφανεί ως ανοιχτό.</p>}
      {tx && <DeleteTx tx={tx} />}
    </Sheet>
  );
}

function DeleteTx({ tx }: { tx: Transaction }) {
  const { data, commit, closeSheet } = useStore();
  const [error, setError] = useState<string | null>(null);
  const del = async () => {
    const no = A.canDeleteTx(data, tx);
    if (no) return setError(no);
    if (await commit(A.deleteTx(data, tx), 'Η κίνηση διαγράφηκε', true)) closeSheet();
  };
  return <><ErrorText>{error}</ErrorText><button type="button" className="btn danger-quiet" onClick={del}>Διαγραφή</button></>;
}

function AdjustmentView({ tx }: { tx: Transaction }) {
  const name = useAccounts(tx.accountId).find((a) => a.id === tx.accountId)?.name;
  return (
    <Sheet title="Διόρθωση υπολοίπου">
      <p className="prose">Στις {formatDay(tx.date)} το υπόλοιπο «{name}» διορθώθηκε κατά <b>{formatMoney(tx.amount, { sign: true })}</b>. Δεν μετράει ως έσοδο ή έξοδο.</p>
      <DeleteTx tx={tx} />
    </Sheet>
  );
}

/* ---------- «Πληρώθηκε», «Μπήκε», μισθός ---------- */

export function SettleForm(p: { occ: E.Occurrence } | { salaryMonth: Month } | { bonus: E.Bonus }) {
  const { data, today, commit, closeSheet } = useStore();
  const occ = 'occ' in p ? p.occ : null;
  const month = 'salaryMonth' in p ? p.salaryMonth : null;
  const bonus = 'bonus' in p ? p.bonus : null;
  const income = !occ || occ.plan.type === 'income';
  const expected = occ ? occ.amount : bonus ? bonus.amount : E.expectedSalary(data, month!).salary;
  const money = useMoney(expected);
  const cyc = E.currentCycle(data, today);
  const [date, setDate] = useState<Day | ''>(month && cyc.salaryDue ? cyc.salaryExpected : today);
  const [accountId, setAccount] = useState(useDefaultAccount());
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (money.cents === null) return setError(BAD_AMOUNT);
    if (!date) return setError('Διάλεξε ημερομηνία.');
    const s = { amount: money.cents, date, accountId };
    const err = A.validateTx(data, {
      ...s, kind: income ? 'income' : 'expense', categoryId: occ?.plan.categoryId ?? null,
      link: occ ? { type: 'plan', planId: occ.plan.id, index: occ.index } : bonus ? { type: 'bonus', month: bonus.month } : { type: 'salary', month: month! },
    }, today);
    if (err) return setError(err);
    const changes = occ ? A.settleOccurrence(data, occ, s) : bonus ? A.confirmBonus(data, bonus.month, s) : A.confirmSalary(data, month!, s);
    if (await commit(changes, `${income ? 'Μπήκε' : 'Πληρώθηκε'}: ${formatMoney(s.amount)}`)) {
      closeSheet();
      if (month && E.pendingCloses(A.applyChanges(data, changes)).length) location.hash = '/kleisimo';
    }
  };

  return (
    <Sheet title={occ ? occ.plan.description : bonus ? `${bonus.name} ${bonus.month.slice(0, 4)}` : `Μισθός: ${formatMonth(month!)}`} onSubmit={save}>
      <p className="muted">{occ ? `${income ? 'Αναμενόταν' : 'Λήξη'} ${formatDay(occ.date)}` : bonus ? `Αναμενόμενο ${formatMonth(bonus.month)}` : `Αναμενόμενη ημέρα ${formatDay(cyc.salaryExpected)}`} · {occ?.plan.isEstimate ? 'εκτίμηση ' : ''}{formatMoney(expected)}</p>
      <Field label={income ? 'Πόσα μπήκαν πραγματικά;' : 'Πόσα πλήρωσες πραγματικά;'}><MoneyInput m={money} big autoFocus /></Field>
      <div className="two">
        <Field label={income ? 'Πότε μπήκαν;' : 'Πότε πληρώθηκε;'}><DateInput label="Ημερομηνία" value={date} onChange={setDate} max={today} /></Field>
        <AccountSelect value={accountId} onChange={setAccount} />
      </div>
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">{income ? 'Επιβεβαίωση' : 'Πληρώθηκε'}</button>
      <p className="muted">{occ ? (income ? 'Αν τελικά δεν μπήκε τίποτα, βάλε 0.' : 'Αν αυτή τη φορά δεν χρειαζόταν πληρωμή, βάλε 0.') : bonus ? 'Αν ήρθε μαζί με τον μισθό και το έχεις ήδη βάλει στο ποσό του μισθού, βάλε 0. Δεν αλλάζει τον κύκλο ή το ημερήσιο όριο.' : 'Με την επιβεβαίωση κλείνει ο τωρινός κύκλος και αρχίζει ο νέος, από την ημερομηνία που έβαλες.'}</p>
    </Sheet>
  );
}

/** Από πότε μετρά ο πρώτος κύκλος, και πόσα είχαν ξοδευτεί πριν από την εφαρμογή. */
export function FirstCycleForm() {
  const { data, commit, closeSheet } = useStore();
  const { startDate } = E.getConfig(data)!;
  const fc = E.firstCycle(data);
  const [date, setDate] = useState<Day | ''>(fc.asked ? fc.start : E.paydayBeforeStart(data));
  const money = useMoney(fc.asked ? fc.spent : null);
  const [error, setError] = useState<string | null>(null);
  const earlier = !!date && date < startDate;
  const save = async () => {
    if (!date) return setError('Διάλεξε ημερομηνία.');
    if (date > startDate) return setError(`Ξεκίνησες την εφαρμογή στις ${formatDay(startDate)}. Διάλεξε αυτή την ημέρα ή νωρίτερα.`);
    if (earlier && money.cents === null) return setError('Γράψε πόσα ξόδεψες, έστω περίπου. Αν δεν ξόδεψες τίποτα, βάλε 0.');
    if (await commit([A.setSetting(data, 'firstCycleStart', date), A.setSetting(data, 'firstCycleSpent', earlier ? money.cents! : 0)], 'Αποθηκεύτηκε')) closeSheet();
  };
  return (
    <Sheet title="Αρχή τρέχουσας περιόδου" onSubmit={save}>
      <Field label="Η περίοδος μετρά από"><DateInput label="Αρχή περιόδου" value={date} onChange={setDate} max={startDate} /></Field>
      {earlier && <Field label={`Όλα τα έξοδα από ${formatDay(date)} έως ${formatDay(addDays(startDate, -1))}`} hint="Μαζί με λογαριασμούς και δόσεις που πλήρωσες, χωρίς όσα έχεις περάσει ήδη εδώ. Μετράνε στο όριο, αλλά δεν αλλάζουν τα υπόλοιπα."><MoneyInput m={money} big autoFocus label="Έξοδα πριν από την εφαρμογή" /></Field>}
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Αποθήκευση</button>
    </Sheet>
  );
}

/* ---------- Πάγια, δόσεις, επαναλαμβανόμενα έσοδα ---------- */

export const FREQ: [Frequency, string][] = [['weekly', 'Κάθε εβδομάδα'], ['monthly', 'Κάθε μήνα'], ['bimonthly', 'Κάθε 2 μήνες'], ['quarterly', 'Κάθε 3 μήνες'], ['semiannual', 'Κάθε 6 μήνες'], ['annual', 'Κάθε χρόνο']];
const PLAN_TITLE: Record<PlanType, [string, string]> = { fixed: ['Νέο πάγιο', 'Πάγιο'], installment: ['Νέες δόσεις', 'Δόσεις'], income: ['Επαναλαμβανόμενο έσοδο', 'Επαναλαμβανόμενο έσοδο'] };

export function PlanForm({ plan, type }: { plan?: Plan; type: PlanType }) {
  const { data, today, commit, closeSheet, openSheet } = useStore();
  const locked = !!plan && A.planLocked(data, plan);
  const [description, setDescription] = useState(plan?.description ?? '');
  const money = useMoney(plan?.amount);
  const [isEstimate, setEstimate] = useState(plan?.isEstimate ?? false);
  const [categoryId, setCategory] = useState(plan?.categoryId ?? null);
  const [frequency, setFrequency] = useState<Frequency>(plan?.frequency ?? 'monthly');
  const [firstDate, setFirst] = useState<Day | ''>(plan?.firstDate ?? '');
  const [endDate, setEnd] = useState<Day | ''>(plan?.endDate ?? '');
  const [countText, setCount] = useState(plan?.count ? String(plan.count) : '');
  // null = αυτόματα η πρώτη που δεν έχει λήξει
  const [settled, setSettled] = useState<number | null>(plan?.settledCount ?? null);
  const [error, setError] = useState<string | null>(null);

  const inst = type === 'installment';
  const count = /^\d{1,3}$/.test(countText.trim()) ? Number(countText) : null;
  const dates: Day[] = [];
  if (firstDate) {
    for (let n = 0; n < 1000; n++) {
      const d = E.occurrenceDate({ frequency, firstDate }, n);
      if (inst ? n >= (count ?? 0) : d > addDays(today, 370) || (endDate && d > endDate)) break;
      dates.push(d);
    }
  }
  const auto = Math.max(0, dates.findIndex((d) => d >= today));
  const settledCount = settled ?? auto;
  const hasPast = !!dates[0] && dates[0] < today;
  // Στα πάγια αρκούν οι πρόσφατες και η επόμενη.
  const choices = dates.map((d, n) => ({ d, n })).filter(({ n }) => inst || (n <= auto + 1 && n >= auto - 24) || n === settledCount);

  const save = async () => {
    if (!description.trim()) return setError('Γράψε μια περιγραφή.');
    if (!money.cents) return setError(BAD_AMOUNT);
    if (type !== 'income' && !categoryId) return setError('Διάλεξε κατηγορία.');
    if (inst && !count) return setError('Γράψε πόσες είναι όλες οι δόσεις.');
    if (!firstDate) return setError('Διάλεξε την πρώτη ημερομηνία.');
    if (endDate && endDate < firstDate) return setError('Το τέλος πρέπει να είναι μετά την πρώτη ημερομηνία.');
    const lastPaid = Math.max(-1, ...E.live(data.transactions).flatMap((t) => (t.link?.type === 'plan' && t.link.planId === plan?.id ? [t.link.index] : [])));
    if (inst && count! <= lastPaid) return setError(`Έχει ήδη πληρωθεί η ${lastPaid + 1}η δόση. Το πλήθος δεν μπορεί να είναι μικρότερο.`);
    const f = {
      type, description: description.trim(), categoryId: type === 'income' ? null : categoryId, amount: money.cents,
      isEstimate: !inst && isEstimate, frequency, firstDate, endDate: inst ? null : endDate || null, count: inst ? count : null, settledCount,
    };
    const rec: Plan = plan ? A.touch(plan, f) : { ...A.base(), ...f };
    if (await commit([{ store: 'plans', rec }], 'Αποθηκεύτηκε')) closeSheet();
  };
  const remove = () => openSheet(
    <Confirm title={`Διαγραφή «${plan!.description}»;`} action="Διαγραφή" text="Δεν θα ξαναεμφανιστεί στα προγραμματισμένα, μαζί με όσα είναι απλήρωτα. Οι κινήσεις που έχουν ήδη καταχωριστεί μένουν." onYes={async () => {
      if (await commit([{ store: 'plans', rec: A.touch(plan!, { deletedAt: new Date().toISOString() }) }], 'Διαγράφηκε', true)) closeSheet();
    }} />);

  return (
    <Sheet title={PLAN_TITLE[type][plan ? 1 : 0]} onSubmit={save}>
      <Field label="Περιγραφή"><input value={description} data-autofocus={!plan || undefined} onChange={(e) => setDescription(e.target.value)} maxLength={80} placeholder={{ fixed: 'π.χ. Ρεύμα', installment: 'π.χ. Πλυντήριο', income: 'π.χ. Ενοίκιο' }[type]} /></Field>
      <div className="two">
        <Field label={inst ? 'Ποσό κάθε δόσης' : 'Ποσό'}><MoneyInput m={money} /></Field>
        {inst
          ? <Field label="Πλήθος δόσεων"><input inputMode="numeric" value={countText} onChange={(e) => { setCount(e.target.value); if (!locked) setSettled(null); }} /></Field>
          : <Field label="Το ποσό είναι"><select value={isEstimate ? 'e' : 'f'} onChange={(e) => setEstimate(e.target.value === 'e')}><option value="f">Σταθερό</option><option value="e">Εκτίμηση</option></select></Field>}
      </div>
      {type !== 'income' && <><span className="label">Κατηγορία</span><CategoryChips value={categoryId} onChange={setCategory} /></>}
      <fieldset disabled={locked}>
        <div className="two">
          <Field label="Συχνότητα"><select value={frequency} onChange={(e) => { setFrequency(e.target.value as Frequency); setSettled(null); }}>{FREQ.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
          <Field label={type === 'income' ? 'Πρώτη ημερομηνία' : inst ? 'Πρώτη δόση' : 'Πρώτη λήξη'}><DateInput label="Πρώτη ημερομηνία" value={firstDate} onChange={(d) => { setFirst(d); setSettled(null); }} /></Field>
        </div>
        {(hasPast || (inst && dates.length > 0)) && (
          <Field label={type === 'income' ? 'Επόμενη είσπραξη που περιμένω' : inst ? 'Επόμενη δόση που χρωστάω' : 'Επόμενη λήξη που χρωστάω'} hint="Οι προηγούμενες θεωρούνται τακτοποιημένες και δεν καταγράφονται ως κινήσεις.">
            <select value={settledCount} onChange={(e) => setSettled(Number(e.target.value))}>
              {choices.map(({ d, n }) => <option key={n} value={n}>{inst ? `${n + 1}η δόση, ` : ''}{formatDay(d)}</option>)}
            </select>
          </Field>
        )}
      </fieldset>
      {locked && <p className="muted">Οι ημερομηνίες κλείδωσαν, επειδή υπάρχουν ήδη πληρωμές. {inst ? '' : 'Αν άλλαξαν, βάλε τέλος εδώ και φτιάξε νέο.'}</p>}
      {!inst && <Field label="Τέλος (προαιρετικά)"><span className="with-clear"><DateInput label="Τέλος" value={endDate} onChange={setEnd} empty="Χωρίς τέλος" />{endDate && <button type="button" className="link" onClick={() => setEnd('')}>Καθαρισμός</button>}</span></Field>}
      {inst && (
        <details className="note"><summary>Χρεώνονται σε πιστωτική κάρτα;</summary>
          <p>Πάτα «Πληρώθηκε» όταν χρεωθεί η δόση και διάλεξε ως λογαριασμό την κάρτα. Μην περάσεις ξεχωριστά την αγορά. Όταν εξοφλείς την κάρτα, κάνε <b>Μεταφορά</b> προς αυτή, όχι έξοδο.</p>
          <p>Στο υπόλοιπο της κάρτας δεν πρέπει να υπάρχουν οι μελλοντικές δόσεις.</p>
        </details>
      )}
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Αποθήκευση</button>
      {plan && <button type="button" className="btn danger-quiet" onClick={remove}>Διαγραφή</button>}
    </Sheet>
  );
}

/* ---------- Λογαριασμοί και κατηγορίες ---------- */

export function AccountForm({ account }: { account?: Account }) {
  const { data, today, commit, closeSheet, openSheet } = useStore();
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState(account?.type ?? 'available');
  const money = useMoney(account?.openingBalance ?? null);
  const [debt, setDebt] = useState((account?.openingBalance ?? 0) < 0);
  const [error, setError] = useState<string | null>(null);
  const balance = account ? E.accountBalance(data, account.id) : 0;

  const save = async () => {
    if (!name.trim()) return setError('Γράψε ένα όνομα.');
    if (money.cents === null) return setError('Γράψε το υπόλοιπο. Αν είναι μηδέν, βάλε 0.');
    const f = { name: name.trim(), type, openingBalance: debt && money.cents ? -money.cents : money.cents };
    const rec: Account = account ? A.touch(account, f) : { ...A.base(), ...f, openingDate: today, archived: false };
    if (await commit([{ store: 'accounts', rec }], 'Αποθηκεύτηκε')) closeSheet();
  };
  const archive = async () => {
    if (!account!.archived && balance !== 0) return setError('Για να αρχειοθετηθεί πρέπει το υπόλοιπο να είναι 0. Κάνε πρώτα μεταφορά ή διόρθωση.');
    if (!account!.archived && E.live(data.accounts).filter((a) => !a.archived).length < 2) return setError('Χρειάζεται τουλάχιστον ένας ενεργός λογαριασμός.');
    if (await commit([{ store: 'accounts', rec: A.touch(account!, { archived: !account!.archived }) }], account!.archived ? 'Επανήλθε' : 'Αρχειοθετήθηκε', true)) closeSheet();
  };
  return (
    <Sheet title={account ? account.name : 'Νέος λογαριασμός'} onSubmit={save}>
      {account && !account.archived && (
        <div className="balance-row"><span>Υπόλοιπο τώρα<b>{formatMoney(balance)}</b></span>
          <button type="button" className="btn small" onClick={() => openSheet(<CorrectForm account={account} />)}>Διόρθωση υπολοίπου</button></div>
      )}
      <Field label="Όνομα"><input value={name} data-autofocus={!account || undefined} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="π.χ. Τράπεζα" /></Field>
      <Segmented label="Τύπος" value={type} onChange={setType} options={[['available', 'Διαθέσιμο'], ['savings', 'Αποταμίευση']]} />
      <Field label={account ? `Αρχικό υπόλοιπο (${formatDay(account.openingDate)})` : 'Υπόλοιπο τώρα'} hint={account && 'Άλλαξέ το μόνο αν το είχες γράψει λάθος στην αρχή. Αλλιώς χρησιμοποίησε τη «Διόρθωση υπολοίπου».'}><MoneyInput m={money} /></Field>
      <DebtToggle debt={debt} set={setDebt} />
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Αποθήκευση</button>
      {account && <button type="button" className="btn quiet" onClick={archive}>{account.archived ? 'Επαναφορά από το αρχείο' : 'Αρχειοθέτηση'}</button>}
    </Sheet>
  );
}

export function CorrectForm({ account }: { account: Account }) {
  const { data, today, commit, closeSheet } = useStore();
  const now = E.accountBalance(data, account.id);
  const money = useMoney(null);
  const [debt, setDebt] = useState(now < 0);
  const [error, setError] = useState<string | null>(null);
  const real = money.cents === null ? null : debt && money.cents ? -money.cents : money.cents;
  const save = async () => {
    if (real === null) return setError(BAD_AMOUNT);
    const changes = A.correctBalance(data, account.id, real, today);
    if (!changes.length || await commit(changes, 'Το υπόλοιπο διορθώθηκε')) closeSheet();
  };
  return (
    <Sheet title="Διόρθωση υπολοίπου" onSubmit={save}>
      <p className="prose">Η εφαρμογή δείχνει <b>{formatMoney(now)}</b> στον λογαριασμό «{account.name}». Τι δείχνει η τράπεζα;</p>
      <MoneyInput m={money} big autoFocus label="Πραγματικό υπόλοιπο" />
      <label className="check"><input type="checkbox" checked={debt} onChange={(e) => setDebt(e.target.checked)} /> Είναι χρέος (π.χ. πιστωτική κάρτα)</label>
      {debt && <CardNote />}
      {real !== null && <p className="muted">Διόρθωση: {formatMoney(real - now, { sign: true })}. Δεν μετράει ως έξοδο.</p>}
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Διόρθωση</button>
    </Sheet>
  );
}

export function CategoryForm({ category }: { category?: Category }) {
  const { data, commit, closeSheet } = useStore();
  const [name, setName] = useState(category?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const write = async (rec: Category, msg: string) => { if (await commit([{ store: 'categories', rec } as Change], msg)) closeSheet(); };
  const save = () => {
    const n = name.trim();
    if (!n) return setError('Γράψε ένα όνομα.');
    if (E.live(data.categories).some((c) => c.id !== category?.id && c.name.toLocaleLowerCase('el') === n.toLocaleLowerCase('el'))) return setError('Υπάρχει ήδη κατηγορία με αυτό το όνομα.');
    return write(category ? A.touch(category, { name: n }) : { ...A.base(), name: n, order: Math.max(-1, ...data.categories.map((c) => c.order)) + 1, archived: false }, 'Αποθηκεύτηκε');
  };
  const archive = () => {
    if (!category!.archived && E.live(data.categories).filter((c) => !c.archived).length < 2) return setError('Χρειάζεται τουλάχιστον μία ενεργή κατηγορία.');
    return write(A.touch(category!, { archived: !category!.archived }), category!.archived ? 'Επανήλθε' : 'Αρχειοθετήθηκε');
  };
  return (
    <Sheet title={category ? 'Κατηγορία' : 'Νέα κατηγορία'} onSubmit={save}>
      <Field label="Όνομα"><input value={name} data-autofocus onChange={(e) => setName(e.target.value)} maxLength={40} /></Field>
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Αποθήκευση</button>
      {category && <button type="button" className="btn quiet" onClick={archive}>{category.archived ? 'Επαναφορά από το αρχείο' : 'Αρχειοθέτηση'}</button>}
      {category && !category.archived && <p className="muted">Με την αρχειοθέτηση δεν εμφανίζεται σε νέα έξοδα. Οι παλιές κινήσεις δεν αλλάζουν.</p>}
    </Sheet>
  );
}
