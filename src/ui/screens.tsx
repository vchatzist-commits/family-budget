import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '../data/store';
import * as A from '../domain/actions';
import { addDays, addMonths, daysBetween, formatDay, formatMonth, todayInAthens, weekdayName, type Day } from '../domain/dates';
import * as E from '../domain/engine';
import { formatMoney } from '../domain/money';
import type { Plan, Transaction } from '../domain/types';
import { FirstCycleForm, FREQ, PlanForm, SettleForm, TxForm } from './forms';
import { AccountSelect, DateInput, ErrorText, Field, Icon, Money, MoneyInput, useAccounts, useMoney } from './kit';

export const Page = ({ title, back, wide, children }: { title: string; back?: string; wide?: boolean; children: ReactNode }) => (
  <main className={`page${wide ? ' wide' : ''}`}>
    <div className="page-head">{back !== undefined && <a className="round" href={`#/${back}`} aria-label="Πίσω"><Icon name="back" /></a>}<h1>{title}</h1></div>
    {children}
  </main>
);
export const days = (n: number) => (n === 1 ? '1 ημέρα' : `${n} ημέρες`);

/* ---------- Αρχική ---------- */

export function Home() {
  const { data, today, openSheet } = useStore();
  const s = useMemo(() => E.dailyStatus(data, today), [data, today]);
  const b = E.balances(data);
  const { cycle } = s;
  const upcoming = E.unpaidObligations(data, addDays(cycle.next, 31)).slice(0, 5);
  const recent = sortTx(E.live(data.transactions)).slice(0, 5);
  const short = s.moneyLeft < 0;
  const today0 = s.spentToday + s.paidToday;
  return (
    <main className="page home">
      <div className="col">
        <section className={`hero${short ? ' over' : ''}`}>
          <h1>{short ? 'Λείπουν έως τον μισθό' : 'Απομένουν ανά ημέρα'}</h1>
          <p className="figure">{formatMoney(short ? -s.moneyLeft : s.perDay)}</p>
          <p>{short ? 'Τα διαθέσιμα χρήματα δεν φτάνουν για τις υποχρεώσεις.' : `${formatMoney(s.moneyLeft)} έως τον μισθό ÷ ${days(cycle.daysLeft)}`}</p>
          {today0 > 0 && <p>Σήμερα ξόδεψες {formatMoney(today0)}</p>}
          <div className="limits"><p>Με όριο {formatMoney(s.limit)} την ημέρα</p>
            <LimitRow label="Έως σήμερα" c={s.vsLimitToday} />
            <LimitRow label="Στον μισθό" c={s.vsLimitAtEnd} />
          </div>
          {s.overCommitted > 0 && <p className="warn">Οι υποχρεώσεις ξεπερνούν ό,τι απομένει από το ποσό του κύκλου κατά <b>{formatMoney(s.overCommitted)}</b>.</p>}
          {s.committed === 0 && s.limitPool < 0 && <p className="warn">Τα έξοδα έχουν ξεπεράσει το ποσό του κύκλου κατά <b>{formatMoney(-s.limitPool)}</b>.</p>}
          <Explain s={s} />
        </section>
        <button className="btn add" onClick={() => openSheet(<TxForm />)}><Icon name="plus" /> Προσθήκη εξόδου</button>
        <Notices s={s} />
        <section className="balances" aria-label="Υπόλοιπα">
          <div><span>Διαθέσιμο</span><Money c={b.available} /></div>
          <div><span>Αποταμίευση</span><Money c={b.savings} /></div>
          <div><span>Σύνολο</span><Money c={b.total} /></div>
        </section>
      </div>
      <div className="col">
        <section className="card salary">
          <div>
            <h2>{cycle.salaryDue ? 'Ο μισθός δεν έχει επιβεβαιωθεί' : `${days(cycle.daysLeft)} έως τον μισθό`}</h2>
            <p className="muted">{cycle.salaryDue ? 'Αναμενόταν ' : ''}{weekdayName(cycle.salaryExpected)} {formatDay(cycle.salaryExpected)} · {formatMoney(E.expectedSalary(data, cycle.salaryMonth).salary)}</p>
          </div>
          {!cycle.salaryDue && <button className="btn small" onClick={() => openSheet(<SettleForm salaryMonth={cycle.salaryMonth} />)}>Μπήκε</button>}
        </section>
        <section className="card">
          <h2>Επόμενες υποχρεώσεις</h2>
          {upcoming.length ? <ul className="rows">{upcoming.map((o) => <OccRow key={E.occKey(o.plan.id, o.index)} o={o} />)}</ul>
            : <p className="empty">{E.live(data.plans).length ? 'Καμία υποχρέωση τις επόμενες εβδομάδες.' : <>Δήλωσε λογαριασμούς, ενοίκιο και δόσεις, ώστε να δεσμεύονται από το ημερήσιο ποσό. <a href="#/ypoxreoseis">Προσθήκη υποχρεώσεων</a></>}</p>}
        </section>
        <section className="card">
          <h2>Τελευταίες κινήσεις</h2>
          {recent.length ? <ul className="rows">{recent.map((t) => <TxRow key={t.id} t={t} showDate />)}</ul> : <p className="empty">Δεν υπάρχουν κινήσεις ακόμα.</p>}
          {recent.length > 0 && <a className="more" href="#/kiniseis">Όλες οι κινήσεις</a>}
        </section>
      </div>
    </main>
  );
}

function LimitRow({ label, c }: { label: string; c: number }) {
  return <p className={`limit-row${c < 0 ? ' bad' : ''}`}><span>{label}</span><b>{c < 0 ? 'Έλλειμμα' : 'Πλεόνασμα'} {formatMoney(Math.abs(c))}</b></p>;
}

function Explain({ s }: { s: E.DailyStatus }) {
  const spent = s.spentBefore + s.spentToday + s.paidToday;
  return (
    <details>
      <summary>Πώς βγαίνει</summary>
      <dl>
        <dt>Διαθέσιμο τώρα</dt><dd>{formatMoney(s.available)}</dd>
        <dt>Υποχρεώσεις έως τον μισθό</dt><dd>{formatMoney(-s.unpaid)}</dd>
        <dt>Μένουν έως τον μισθό</dt><dd>{formatMoney(s.moneyLeft)}</dd>
        <dt>÷ {days(s.cycle.daysLeft)}, μαζί με τη σημερινή</dt><dd>{formatMoney(s.perDay)}</dd>
      </dl>
      <p className="sub">Έως σήμερα, βάσει ορίου</p>
      <dl>
        <dt>{formatMoney(s.limit)} × {days(s.cycle.dayNumber)}</dt><dd>{formatMoney(s.limit * s.cycle.dayNumber)}</dd>
        <dt>Όλα τα έξοδα από {formatDay(s.cycle.start)}</dt><dd>{formatMoney(-spent)}</dd>
      </dl>
      <p className="sub">Στον μισθό, αν τηρήσεις το όριο</p>
      <dl>
        <dt>Μένουν έως τον μισθό</dt><dd>{formatMoney(s.moneyLeft)}</dd>
        <dt>Μπορείς ακόμα να ξοδέψεις βάσει ορίου</dt><dd>{formatMoney(-Math.max(0, s.limitLeft))}</dd>
      </dl>
    </details>
  );
}

const BACKUP_DAYS = 7;
function Notices({ s }: { s: E.DailyStatus }) {
  const { data, meta, today, openSheet } = useStore();
  const closes = E.pendingCloses(data);
  const incomes = E.pendingIncomes(data, today);
  const bonuses = E.openBonuses(data, today.slice(0, 7)).filter((b) => b.date <= today);
  const since = meta.lastBackupAt ? todayInAthens(new Date(meta.lastBackupAt)) : E.getConfig(data)!.startDate;
  const age = daysBetween(since, today);
  return (
    <>
      {s.cycle.salaryDue && (
        <div className="notice strong"><p><b>Μπήκε ο μισθός;</b> Μέχρι να τον επιβεβαιώσεις δεν μετράει στο διαθέσιμο.</p>
          <button className="btn small" onClick={() => openSheet(<SettleForm salaryMonth={s.cycle.salaryMonth} />)}>Επιβεβαίωση</button></div>
      )}
      {closes.length > 0 && <div className="notice"><p><b>Έκλεισε ο κύκλος</b> {formatDay(closes[0]!.start)} – {formatDay(closes[0]!.end)}.</p><a className="btn small" href="#/kleisimo">Δες το περίσσευμα</a></div>}
      {!E.confirmedSalaries(data).length && !E.firstCycle(data).asked && E.paydayBeforeStart(data) < s.cycle.start && (
        <div className="notice"><p>Η περίοδος μετρά από {formatDay(s.cycle.start)}. Να μετρά από τον προηγούμενο μισθό, {formatDay(E.paydayBeforeStart(data))};</p>
          <button className="btn small" onClick={() => openSheet(<FirstCycleForm />)}>Ρύθμιση</button></div>
      )}
      {bonuses.map((b) => (
        <div className="notice" key={b.month}><p><b>{b.name}</b> {formatMoney(b.amount)}. Μπήκε;</p>
          <button className="btn small" onClick={() => openSheet(<SettleForm bonus={b} />)}>Επιβεβαίωση</button></div>
      ))}
      {incomes.map((o) => (
        <div className="notice" key={E.occKey(o.plan.id, o.index)}><p><b>{o.plan.description}</b> {formatMoney(o.amount)}, αναμενόταν {formatDay(o.date)}</p>
          <button className="btn small" onClick={() => openSheet(<SettleForm occ={o} />)}>Μπήκε</button></div>
      ))}
      {age >= BACKUP_DAYS && <div className="notice"><p>{meta.lastBackupAt ? `Πέρασαν ${days(age)} από το τελευταίο αντίγραφο.` : 'Δεν έχεις πάρει ακόμα αντίγραφο ασφαλείας.'}</p><a className="btn small" href="#/rythmiseis/antigrafo">Αντίγραφο</a></div>}
    </>
  );
}

function OccRow({ o }: { o: E.Occurrence }) {
  const { today, openSheet } = useStore();
  const late = o.date < today;
  const d = daysBetween(today, o.date);
  return (
    <li className="row-item">
      <div className="grow">
        <b>{o.plan.description}{o.plan.count ? ` (${o.index + 1}/${o.plan.count})` : ''}</b>
        <small className={late ? 'late' : ''}>{late ? `Εκπρόθεσμο από ${formatDay(o.date)}` : `${formatDay(o.date)} · ${d === 0 ? 'σήμερα' : d === 1 ? 'αύριο' : `σε ${days(d)}`}`}</small>
      </div>
      <span className="amount">{o.plan.isEstimate && <abbr title="εκτίμηση">≈ </abbr>}<Money c={o.amount} /></span>
      <button className="btn small" onClick={() => openSheet(<SettleForm occ={o} />)} aria-label={`Πληρώθηκε: ${o.plan.description}`}>Πληρώθηκε</button>
    </li>
  );
}

/* ---------- Κινήσεις ---------- */

const sortTx = (ts: Transaction[]) => [...ts].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('el').replace(/ς/g, 'σ');

function useTxText() {
  const { data } = useStore();
  const acc = new Map(data.accounts.map((a) => [a.id, a.name]));
  const cat = new Map(data.categories.map((c) => [c.id, c.name]));
  return (t: Transaction) => {
    const account = acc.get(t.accountId) ?? '';
    switch (t.kind) {
      case 'expense': return { title: cat.get(t.categoryId ?? '') ?? 'Έξοδο', sub: [t.note, account] };
      case 'income': return { title: t.note || 'Έσοδο', sub: ['Έσοδο', account] };
      case 'transfer': return { title: 'Μεταφορά', sub: [t.note, `${account} → ${acc.get(t.toAccountId ?? '') ?? ''}`] };
      case 'adjustment': return { title: 'Διόρθωση υπολοίπου', sub: [account] };
    }
  };
}

function TxRow({ t, showDate }: { t: Transaction; showDate?: boolean }) {
  const { openSheet } = useStore();
  const { title, sub } = useTxText()(t);
  const c = t.kind === 'expense' ? -t.amount : t.amount;
  return (
    <li>
      <button className="row-item" onClick={() => openSheet(<TxForm tx={t} />)}>
        <span className="grow"><b>{title}</b><small>{[showDate && formatDay(t.date), ...sub].filter(Boolean).join(' · ')}</small></span>
        <span className={`amount ${t.kind}`}><Money c={c} sign={t.kind === 'income' || t.kind === 'adjustment'} /></span>
      </button>
    </li>
  );
}

export function Transactions() {
  const { data, openSheet } = useStore();
  const [q, setQ] = useState('');
  const [from, setFrom] = useState<Day | ''>('');
  const [to, setTo] = useState<Day | ''>('');
  const [cat, setCat] = useState('');
  const [shown, setShown] = useState(100);
  const text = useTxText();
  const filtered = !!(q || from || to || cat);
  const needle = fold(q.trim());
  const all = sortTx(E.live(data.transactions)).filter((t) => {
    if ((from && t.date < from) || (to && t.date > to) || (cat && t.categoryId !== cat)) return false;
    if (!needle) return true;
    const x = text(t);
    return fold([x.title, ...x.sub, formatMoney(t.amount), formatDay(t.date)].join(' ')).includes(needle);
  });
  const groups = new Map<Day, Transaction[]>();
  for (const t of all.slice(0, shown)) groups.set(t.date, [...(groups.get(t.date) ?? []), t]);
  const spent = all.filter((t) => t.kind === 'expense').reduce((a, t) => a + t.amount, 0);
  return (
    <Page title="Κινήσεις">
      <div className="actions">
        <button className="btn primary" onClick={() => openSheet(<TxForm />)}>Έξοδο</button>
        <button className="btn" onClick={() => openSheet(<TxForm kind="income" />)}>Έσοδο</button>
        <button className="btn" onClick={() => openSheet(<TxForm kind="transfer" />)}>Μεταφορά</button>
      </div>
      <div className="filters">
        <input type="search" placeholder="Αναζήτηση" aria-label="Αναζήτηση" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Κατηγορία" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Όλες οι κατηγορίες</option>{E.live(data.categories).sort((a, b) => a.order - b.order).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <DateInput label="Από ημερομηνία" empty="Από" value={from} onChange={setFrom} />
        <DateInput label="Έως ημερομηνία" empty="Έως" value={to} onChange={setTo} />
      </div>
      {filtered && <p className="muted filter-sum">{all.length === 1 ? '1 κίνηση' : `${all.length} κινήσεις`}, έξοδα {formatMoney(spent)} <button className="link" onClick={() => { setQ(''); setFrom(''); setTo(''); setCat(''); }}>Καθαρισμός φίλτρων</button></p>}
      {[...groups].map(([d, ts]) => <section className="card" key={d}><h2 className="day">{weekdayName(d)} {formatDay(d)}</h2><ul className="rows">{ts.map((t) => <TxRow key={t.id} t={t} />)}</ul></section>)}
      {!all.length && <p className="empty">{filtered ? 'Καμία κίνηση δεν ταιριάζει με τα φίλτρα.' : 'Δεν υπάρχουν κινήσεις ακόμα. Πρόσθεσε το πρώτο σου έξοδο.'}</p>}
      {all.length > shown && <button className="btn quiet" onClick={() => setShown(shown + 200)}>Παλαιότερες</button>}
    </Page>
  );
}

/* ---------- Υποχρεώσεις ---------- */

export function PlanRow({ p }: { p: Plan }) {
  const { data, openSheet } = useStore();
  const next = E.nextOpen(p, E.settlements(data));
  const st = p.type === 'installment' ? E.installmentStatus(data, p) : null;
  return (
    <li className="plan">
      <button className="row-item" onClick={() => openSheet(<PlanForm plan={p} type={p.type} />)}>
        <span className="grow"><b>{p.description}</b><small>{FREQ.find(([f]) => f === p.frequency)![1]}{p.endDate ? ` έως ${formatDay(p.endDate)}` : ''} · {next ? `επόμενο ${formatDay(next.date)}` : 'ολοκληρώθηκε'}</small></span>
        <span className="amount">{p.isEstimate && <abbr title="εκτίμηση">≈ </abbr>}<Money c={p.amount} /></span>
      </button>
      {st && (
        <div className="progress">
          <div className="bar" aria-hidden="true"><i style={{ width: `${(100 * st.paid) / (p.count || 1)}%` }} /></div>
          <small>Πληρώθηκαν {st.paid} από {p.count}, μένουν {st.left} · υπόλοιπο {formatMoney(st.remaining)}{st.left > 0 && ` · εξόφληση ${formatDay(st.payoffDate)}`}</small>
        </div>
      )}
      {next && <button className="link" onClick={() => openSheet(<SettleForm occ={next} />)}>{p.type === 'income' ? 'Μπήκε' : 'Πληρώθηκε'} το επόμενο ({formatDay(next.date)})</button>}
    </li>
  );
}

export function Obligations() {
  const { data, today, openSheet } = useStore();
  const c = E.currentCycle(data, today);
  const due = E.unpaidObligations(data, addDays(c.next, -1));
  const of = (t: string) => E.live(data.plans).filter((p) => p.type === t).sort((a, b) => a.description.localeCompare(b.description, 'el'));
  return (
    <Page title="Υποχρεώσεις">
      <section className="card">
        <div className="card-head"><h2>Για πληρωμή έως τον μισθό</h2><Money c={due.reduce((a, o) => a + o.amount, 0)} /></div>
        {due.length ? <ul className="rows">{due.map((o) => <OccRow key={E.occKey(o.plan.id, o.index)} o={o} />)}</ul> : <p className="empty">Δεν χρωστάς κάτι έως τις {formatDay(addDays(c.next, -1))}.</p>}
      </section>
      <section className="card">
        <div className="card-head"><h2>Πάγια</h2><button className="btn small" onClick={() => openSheet(<PlanForm type="fixed" />)}>Νέο πάγιο</button></div>
        {of('fixed').length ? <ul className="rows">{of('fixed').map((p) => <PlanRow key={p.id} p={p} />)}</ul> : <p className="empty">Ενοίκιο, ρεύμα, νερό, συνδρομές.</p>}
      </section>
      <section className="card">
        <div className="card-head"><h2>Δόσεις</h2><button className="btn small" onClick={() => openSheet(<PlanForm type="installment" />)}>Νέες δόσεις</button></div>
        {of('installment').length ? <ul className="rows">{of('installment').map((p) => <PlanRow key={p.id} p={p} />)}</ul> : <p className="empty">Αγορές που πληρώνεις σε δόσεις.</p>}
      </section>
    </Page>
  );
}

/* ---------- Κλείσιμο κύκλου ---------- */

export function CloseCycle() {
  const { data } = useStore();
  const c = E.pendingCloses(data)[0];
  if (!c) return <Page title="Κλείσιμο κύκλου" back=""><p className="empty">Δεν υπάρχει κύκλος που περιμένει απόφαση.</p></Page>;
  return <CloseOne key={`${c.rec.id}-${c.left}`} c={c} />;
}

function CloseOne({ c }: { c: E.ClosedCycle }) {
  const { data, today, commit } = useStore();
  const savings = useAccounts().filter((a) => a.type === 'savings');
  const from = useAccounts().filter((a) => a.type === 'available').sort((a, b) => E.accountBalance(data, b.id) - E.accountBalance(data, a.id));
  const money = useMoney(c.left);
  const [fromId, setFrom] = useState(from[0]?.id ?? '');
  const [toId, setTo] = useState(savings[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const decide = async (amount: number | null) => {
    if (amount === null) return setError('Γράψε το ποσό, π.χ. 50,00.');
    if (amount > c.left) return setError(`Το περίσσευμα είναι ${formatMoney(c.left)}. Για μεγαλύτερο ποσό κάνε ξεχωριστή μεταφορά.`);
    if (amount > 0) {
      const err = A.validateTx(data, { kind: 'transfer', amount, date: today, accountId: fromId, toAccountId: toId }, today);
      if (err) return setError(err);
    }
    if (await commit(A.decideClose(c, amount, fromId, toId, today), amount ? `Μεταφέρθηκαν ${formatMoney(amount)} στην αποταμίευση` : 'Το ποσό έμεινε στο διαθέσιμο') && E.pendingCloses(data).length <= 1) location.hash = '/';
  };
  return (
    <Page title="Κλείσιμο κύκλου" back="">
      <p className="muted">{formatDay(c.start)} – {formatDay(c.end)}, {days(c.days)}</p>
      <section className="hero"><h2>Περίσσευμα</h2><p className="figure">{formatMoney(c.surplus)}</p>
        {c.cappedByMoney && <p className="warn">Βάσει ορίου θα ήταν περισσότερο, αλλά τόσα ήταν τα διαθέσιμα χρήματα πριν από τον νέο μισθό.</p>}
        <dl>
          <dt>Ποσό κύκλου</dt><dd>{formatMoney(c.cycleAmount)}</dd>
          <dt>Όλα τα έξοδα</dt><dd>{formatMoney(-c.expenses)}</dd>
          <dt>Έληξαν και μένουν απλήρωτες</dt><dd>{formatMoney(-c.unpaid)}</dd>
          {c.moved > 0 && <><dt>Έχουν ήδη μεταφερθεί</dt><dd>{formatMoney(-c.moved)}</dd></>}
        </dl>
      </section>
      {c.left > 0 ? (
        <section className="card form">
          <h2>Να πάει κάτι στην αποταμίευση;</h2>
          {savings.length ? (
            <>
              <Field label="Ποσό μεταφοράς" hint="Βάλε όλο το ποσό ή ένα μέρος του."><MoneyInput m={money} /></Field>
              <div className="two"><AccountSelect label="Από" type="available" value={fromId} onChange={setFrom} /><AccountSelect label="Προς" type="savings" value={toId} onChange={setTo} /></div>
              <ErrorText>{error}</ErrorText>
              <button className="btn primary" onClick={() => decide(money.cents)}>Μεταφορά{money.cents ? ` ${formatMoney(money.cents)}` : ''}</button>
            </>
          ) : <p className="note">Δεν έχεις λογαριασμό αποταμίευσης. <a href="#/rythmiseis/logariasmoi">Πρόσθεσε έναν</a> και γύρνα εδώ.</p>}
          <button className="btn quiet" onClick={() => decide(0)}>Να μείνει στο διαθέσιμο</button>
          <p className="muted">Ό,τι μείνει στο διαθέσιμο δεν αυξάνει το όριο του νέου κύκλου.</p>
        </section>
      ) : <button className="btn primary" onClick={() => decide(0)}>Εντάξει</button>}
    </Page>
  );
}

export const nextMonths = (start: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(`${start}-01`, i).slice(0, 7));
export { formatMonth };
