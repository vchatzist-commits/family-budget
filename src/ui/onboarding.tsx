import { useState } from 'react';
import { useStore } from '../data/store';
import * as A from '../domain/actions';
import { addDays, addMonthsToMonth, formatDay } from '../domain/dates';
import { firstSalaryMonthAfter, salaryDate } from '../domain/holidays';
import { formatMoney } from '../domain/money';
import type { Account } from '../domain/types';
import { DebtToggle, ErrorText, Field, Money, MoneyInput, Segmented, useMoney } from './kit';
import { RestoreButton } from './settings';

type Draft = Pick<Account, 'name' | 'type' | 'openingBalance'>;

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function Onboarding() {
  const { today, commit, data } = useStore();
  const [step, setStep] = useState(0);
  const [accounts, setAccounts] = useState<Draft[]>([]);
  const [adding, setAdding] = useState(true);
  const limit = useMoney(5000);
  const salary = useMoney();
  const next = firstSalaryMonthAfter(today);
  const prev = addMonthsToMonth(next, -1);
  // Αν ο προηγούμενος μισθός αναμενόταν μόλις τώρα, ίσως δεν έχει μπει ακόμα.
  const askPrev = salaryDate(prev) >= addDays(today, -10);
  const [month, setMonth] = useState(next);
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    if (!limit.cents) return setError('Γράψε το ημερήσιο όριο.');
    if (salary.cents === null) return setError('Γράψε το ελάχιστο ποσό του μισθού.');
    location.hash = '/';
    if (await commit(A.setup(data, { today, accounts, dailyLimit: limit.cents, salaryMin: salary.cents, firstSalaryMonth: month }))) {
      void navigator.storage?.persist?.();
    }
  };

  if (step === 0) {
    return (
      <main className="page setup">
        <h1>Ξεκίνα τον προϋπολογισμό σου</h1>
        {isIos && !installed && (
          <div className="note"><b>Πρώτα βάλε την εφαρμογή στην αρχική οθόνη.</b>
            <ol><li>Πάτησε το κουμπί κοινοποίησης του Safari.</li><li>Διάλεξε «Προσθήκη στην οθόνη Αφετηρίας».</li><li>Άνοιξέ την από το εικονίδιο «Ταμείο».</li></ol>
            Ό,τι γράψεις εδώ, στο Safari, δεν θα φαίνεται στο εικονίδιο.
          </div>
        )}
        <p>Χρειάζεσαι τα σημερινά υπόλοιπα των λογαριασμών και το ελάχιστο ποσό του μισθού σου. Θα πάρει περίπου 3 λεπτά.</p>
        <p className="muted">Τα δεδομένα μένουν μόνο σε αυτή τη συσκευή. Ο υπολογιστής σου θα έχει τα δικά του, ξεχωριστά.</p>
        <button className="btn primary" onClick={() => setStep(1)}>Έναρξη</button>
        <RestoreButton className="btn quiet" />
      </main>
    );
  }
  if (step === 1) {
    return (
      <main className="page setup">
        <p className="muted">Βήμα 1 από 2</p><h1>Οι λογαριασμοί σου</h1>
        <p>Βάλε το υπόλοιπο όπως είναι <b>αυτή τη στιγμή</b>. Μην περάσεις μετά έξοδα που έχουν ήδη αφαιρεθεί από αυτό.</p>
        {accounts.length > 0 && <section className="card"><ul className="rows">{accounts.map((a, i) => (
          <li className="row-item" key={i}><span className="grow"><b>{a.name}</b><small>{a.type === 'savings' ? 'Αποταμίευση' : 'Διαθέσιμο'}</small></span><Money c={a.openingBalance} /><button className="link" aria-label={`Αφαίρεση: ${a.name}`} onClick={() => { setAccounts(accounts.filter((_, j) => j !== i)); if (accounts.length === 1) setAdding(true); }}>Αφαίρεση</button></li>
        ))}</ul></section>}
        {adding ? <DraftForm first={!accounts.length} onAdd={(d) => { setAccounts([...accounts, d]); setAdding(false); }} onCancel={accounts.length ? () => setAdding(false) : undefined} />
          : <><button className="btn" onClick={() => setAdding(true)}>Προσθήκη κι άλλου λογαριασμού</button>
            <p className="muted">Π.χ. αποταμίευση, μετρητά ή πιστωτική κάρτα.</p>
            <button className="btn primary" onClick={() => (accounts.some((a) => a.type === 'available') ? (setError(null), setStep(2)) : setError('Χρειάζεται τουλάχιστον ένας λογαριασμός «Διαθέσιμο».'))}>Συνέχεια</button></>}
        <ErrorText>{error}</ErrorText>
      </main>
    );
  }
  return (
    <main className="page setup">
      <p className="muted">Βήμα 2 από 2</p><h1>Όριο και μισθός</h1>
      <section className="card form">
        <Field label="Ημερήσιο όριο για όλα τα έξοδα"><MoneyInput m={limit} /></Field>
        <Field label="Ελάχιστο ποσό μισθού" hint="Βάλε έναν κανονικό μισθό, χωρίς δώρα. Το πραγματικό ποσό το επιβεβαιώνεις όταν μπει."><MoneyInput m={salary} /></Field>
        {askPrev
          ? <Field label="Ποιος είναι ο επόμενος μισθός που περιμένεις;"><select value={month} onChange={(e) => setMonth(e.target.value)}><option value={prev}>Αυτός που αναμενόταν {formatDay(salaryDate(prev))}</option><option value={next}>Ο επόμενος, {formatDay(salaryDate(next))}</option></select></Field>
          : <p>Επόμενος μισθός: <b>{formatDay(salaryDate(next))}</b></p>}
        <p className="muted">Ο πρώτος κύκλος μετρά από σήμερα, {formatDay(today)}{limit.cents ? `, με ${formatMoney(limit.cents)} την ημέρα` : ''}.</p>
        <ErrorText>{error}</ErrorText>
        <button className="btn primary" onClick={finish}>Τέλος ρύθμισης</button>
        <button className="btn quiet" onClick={() => setStep(1)}>Πίσω</button>
      </section>
    </main>
  );
}

function DraftForm({ first, onAdd, onCancel }: { first: boolean; onAdd: (d: Draft) => void; onCancel?: () => void }) {
  const [name, setName] = useState(first ? 'Τράπεζα' : '');
  const [type, setType] = useState<Draft['type']>('available');
  const money = useMoney();
  const [debt, setDebt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="card form" noValidate onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return setError('Γράψε ένα όνομα.');
      if (money.cents === null) return setError('Γράψε το υπόλοιπο. Αν είναι μηδέν, βάλε 0.');
      onAdd({ name: name.trim(), type, openingBalance: debt && money.cents ? -money.cents : money.cents });
    }}>
      <Field label="Όνομα"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="π.χ. Κουμπαράς" /></Field>
      <Segmented label="Τύπος" value={type} onChange={setType} options={[['available', 'Διαθέσιμο'], ['savings', 'Αποταμίευση']]} />
      <Field label="Υπόλοιπο τώρα"><MoneyInput m={money} /></Field>
      <DebtToggle debt={debt} set={setDebt} />
      <ErrorText>{error}</ErrorText>
      <button className={`btn${first ? ' primary' : ''}`}>Προσθήκη λογαριασμού</button>
      {onCancel && <button type="button" className="btn quiet" onClick={onCancel}>Άκυρο</button>}
    </form>
  );
}
