import { useEffect, useRef, useState } from 'react';
import { applyTheme, useStore } from '../data/store';
import { makeBackup, readBackup, type Backup } from '../data/backup';
import type { Meta } from '../data/db';
import * as A from '../domain/actions';
import { addMonthsToMonth, formatDay, formatMonth, todayInAthens, weekdayName, type Day, type Month } from '../domain/dates';
import * as E from '../domain/engine';
import { holidaysOf, salaryDate } from '../domain/holidays';
import { formatMoney } from '../domain/money';
import { emptyData, type Change, type Data } from '../domain/types';
import { AccountForm, CategoryForm, FirstCycleForm, PlanForm, SettleForm, TxForm } from './forms';
import { AccountSelect, Confirm, DateInput, ErrorText, Field, Icon, lowerFirst, Money, MoneyInput, Segmented, Sheet, useMoney } from './kit';
import { nextMonths, Page, PlanRow } from './screens';

export function Settings({ sub }: { sub: string }) {
  switch (sub) {
    case 'logariasmoi': return <Accounts />;
    case 'katigories': return <Categories />;
    case 'misthos': return <SalarySettings />;
    case 'argies': return <Holidays />;
    case 'antigrafo': return <BackupPage />;
    default: return <Index />;
  }
}

function Index() {
  const { data, meta, setMeta, openSheet } = useStore();
  const cfg = E.getConfig(data)!;
  const link = (to: string, title: string, sub: string) => (
    <li><a className="row-item" href={`#/rythmiseis/${to}`}><span className="grow"><b>{title}</b><small>{sub}</small></span><Icon name="next" /></a></li>
  );
  const last = meta.lastBackupAt;
  return (
    <Page title="Ρυθμίσεις">
      <section className="card"><ul className="rows">
        <li><button className="row-item" onClick={() => openSheet(<LimitForm />)}><span className="grow"><b>Ημερήσιο όριο</b><small>Για όλα τα έξοδα</small></span><Money c={cfg.dailyLimit} /></button></li>
        {!E.confirmedSalaries(data).length && <li><button className="row-item" onClick={() => openSheet(<FirstCycleForm />)}><span className="grow"><b>Αρχή τρέχουσας περιόδου</b><small>Από πότε μετρά το πλεόνασμα</small></span><span className="amount">{formatDay(E.firstCycle(data).start)}</span></button></li>}
        {link('misthos', 'Μισθός και άλλα έσοδα', `Ελάχιστο ${formatMoney(cfg.salaryMin)}`)}
        {link('logariasmoi', 'Λογαριασμοί', 'Υπόλοιπα, διορθώσεις, κάρτες')}
        {link('katigories', 'Κατηγορίες', 'Προσθήκη, μετονομασία, αρχείο')}
        {link('argies', 'Αργίες', 'Επηρεάζουν την ημέρα του μισθού')}
        {link('antigrafo', 'Αντίγραφο ασφαλείας', last ? `Τελευταίο ${formatDay(todayInAthens(new Date(last)))}` : 'Δεν έχει γίνει ακόμα')}
      </ul></section>
      <section className="card form"><h2>Εμφάνιση</h2>
        <Segmented label="Θέμα" value={meta.theme ?? 'auto'} options={[['auto', 'Αυτόματα'], ['light', 'Φωτεινό'], ['dark', 'Σκούρο']]} onChange={(theme: NonNullable<Meta['theme']>) => { setMeta({ theme }); applyTheme(theme); }} />
      </section>
      <p className="muted">Τα δεδομένα μένουν μόνο σε αυτή τη συσκευή. Κινητό και υπολογιστής έχουν ξεχωριστά δεδομένα.</p>
    </Page>
  );
}

function LimitForm() {
  const { data, commit, closeSheet } = useStore();
  const m = useMoney(E.getConfig(data)!.dailyLimit);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet title="Ημερήσιο όριο" onSubmit={async () => {
      if (!m.cents) return setError('Γράψε ποσό μεγαλύτερο από 0.');
      if (await commit([A.setSetting(data, 'dailyLimit', m.cents)], 'Το όριο άλλαξε')) closeSheet();
    }}>
      <MoneyInput m={m} big autoFocus label="Όριο ανά ημέρα" />
      <p className="muted">Ισχύει για ολόκληρο τον τρέχοντα κύκλο. Όσοι κύκλοι έκλεισαν δεν αλλάζουν.</p>
      <ErrorText>{error}</ErrorText><button className="btn primary">Αποθήκευση</button>
    </Sheet>
  );
}

function Accounts() {
  const { data, openSheet } = useStore();
  const all = E.live(data.accounts);
  const block = (title: string, xs: typeof all) => xs.length > 0 && (
    <section className="card"><h2>{title}</h2><ul className="rows">{xs.map((a) => (
      <li key={a.id}><button className="row-item" onClick={() => openSheet(<AccountForm account={a} />)}><span className="grow"><b>{a.name}</b>{a.id === E.salaryAccountId(data) && <small>Μισθοδοσίας</small>}</span><Money c={E.accountBalance(data, a.id)} /></button></li>
    ))}</ul></section>
  );
  return (
    <Page title="Λογαριασμοί" back="rythmiseis">
      {block('Διαθέσιμο', all.filter((a) => a.type === 'available' && !a.archived))}
      {block('Αποταμίευση', all.filter((a) => a.type === 'savings' && !a.archived))}
      {block('Αρχειοθετημένοι', all.filter((a) => a.archived))}
      {all.filter((a) => !a.archived).length > 1 && <button className="btn primary" onClick={() => openSheet(<TxForm kind="transfer" />)}>Μεταφορά μεταξύ λογαριασμών</button>}
      <button className="btn" onClick={() => openSheet(<AccountForm />)}>Νέος λογαριασμός</button>
      <p className="muted">Πάτησε έναν λογαριασμό για διόρθωση υπολοίπου ή αλλαγές.</p>
    </Page>
  );
}

function Categories() {
  const { data, openSheet } = useStore();
  const all = E.live(data.categories).sort((a, b) => a.order - b.order);
  const list = (xs: typeof all) => <ul className="rows">{xs.map((c) => <li key={c.id}><button className="row-item" onClick={() => openSheet(<CategoryForm category={c} />)}><span className="grow"><b>{c.name}</b></span><Icon name="next" /></button></li>)}</ul>;
  const archived = all.filter((c) => c.archived);
  return (
    <Page title="Κατηγορίες" back="rythmiseis">
      <section className="card">{list(all.filter((c) => !c.archived))}</section>
      <button className="btn" onClick={() => openSheet(<CategoryForm />)}>Νέα κατηγορία</button>
      {archived.length > 0 && <section className="card"><h2>Αρχειοθετημένες</h2>{list(archived)}</section>}
    </Page>
  );
}

function SalarySettings() {
  const { data, today, openSheet } = useStore();
  const cfg = E.getConfig(data)!;
  const c = E.currentCycle(data, today);
  const holidays = E.live(data.holidays);
  const bonuses = E.openBonuses(data, addMonthsToMonth(today.slice(0, 7), 12));
  const incomes = E.live(data.plans).filter((p) => p.type === 'income');
  return (
    <Page title="Μισθός και άλλα έσοδα" back="rythmiseis">
      <section className="card"><ul className="rows"><li>
        <button className="row-item" onClick={() => openSheet(<SalaryAmountForm />)}><span className="grow"><b>Ελάχιστο ποσό μισθού</b><small>Χρησιμοποιείται ως αναμενόμενο</small></span><Money c={cfg.salaryMin} /></button>
      </li><li>
        <button className="row-item" onClick={() => openSheet(<SalaryAccountForm />)}><span className="grow"><b>Λογαριασμός μισθοδοσίας</b><small>Προεπιλογή σε έξοδα, έσοδα και πληρωμές</small></span><span className="amount">{data.accounts.find((a) => a.id === E.salaryAccountId(data))?.name}</span></button>
      </li></ul></section>
      <section className="card"><div className="card-head"><h2>Άλλα επαναλαμβανόμενα έσοδα</h2><button className="btn small" onClick={() => openSheet(<PlanForm type="income" />)}>Νέο έσοδο</button></div>
        {incomes.length ? <ul className="rows">{incomes.map((p) => <PlanRow key={p.id} p={p} />)}</ul> : <p className="empty">Π.χ. ενοίκιο που εισπράττεις. Για έκτακτο έσοδο, πήγαινε στις Κινήσεις και πάτα «Έσοδο».</p>}
      </section>
      {bonuses.length > 0 && <section className="card"><h2>Δώρα και επίδομα αδείας</h2><p className="muted">Μαζί με τους 12 μισθούς κάνουν 14 τον χρόνο. Επιβεβαίωσέ τα όταν μπουν, ακόμα κι αν έρθουν νωρίτερα.</p>
        <ul className="rows">{bonuses.map((b) => <li className="row-item" key={b.month}><span className="grow"><b>{b.name}</b><small>{formatMonth(b.month)}</small></span><Money c={b.amount} /><button className="btn small" aria-label={`Μπήκε: ${b.name}`} onClick={() => openSheet(<SettleForm bonus={b} />)}>Μπήκε</button></li>)}</ul>
      </section>}
      <section className="card"><h2>Επόμενοι μισθοί</h2><p className="muted">Πάτησε έναν μήνα αν περιμένεις μεγαλύτερο ποσό.</p>
        <ul className="rows">{nextMonths(c.salaryMonth, 13).map((m) => {
          const d = salaryDate(m, holidays);
          return <li key={m}><button className="row-item" onClick={() => openSheet(<SalaryAmountForm month={m} />)}><span className="grow"><b>{formatMonth(m)}</b><small>{weekdayName(d)} {formatDay(d)}{E.bonusName(m) && `, μαζί με ${lowerFirst(E.bonusName(m)!)}`}</small></span><Money c={E.expectedSalary(data, m).total} /></button></li>;
        })}</ul>
      </section>
    </Page>
  );
}

function SalaryAccountForm() {
  const { data, commit, closeSheet } = useStore();
  const [id, setId] = useState(E.salaryAccountId(data));
  return (
    <Sheet title="Λογαριασμός μισθοδοσίας" onSubmit={async () => { if (await commit([A.setSetting(data, 'salaryAccountId', id)], 'Αποθηκεύτηκε')) closeSheet(); }}>
      <AccountSelect value={id} onChange={setId} />
      <p className="muted">Θα είναι προεπιλεγμένος σε κάθε νέο έξοδο. Μπορείς να διαλέξεις άλλον κάθε φορά.</p>
      <button className="btn primary">Αποθήκευση</button>
    </Sheet>
  );
}

function SalaryAmountForm({ month }: { month?: Month }) {
  const { data, commit, closeSheet } = useStore();
  const min = month ? E.minSalaryTotal(data, month) : E.getConfig(data)!.salaryMin;
  const old = month && data.salaryExpectations.find((s) => s.month === month);
  const active = old && !old.deletedAt;
  const m = useMoney(month ? E.expectedSalary(data, month).total : min);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (m.cents === null) return setError('Γράψε το ποσό, π.χ. 1.000,00.');
    if (month && m.cents < min) return setError(`Το ελάχιστο είναι ${formatMoney(min)}. Για μικρότερο ποσό άλλαξε το ελάχιστο.`);
    const change: Change = month
      ? { store: 'salaryExpectations', rec: old ? A.touch(old, { amount: m.cents, deletedAt: null }) : { ...A.base(`salaryexp-${month}`), month, amount: m.cents } }
      : A.setSetting(data, 'salaryMin', m.cents);
    if (await commit([change], 'Αποθηκεύτηκε')) closeSheet();
  };
  const reset = async () => { if (await commit([{ store: 'salaryExpectations', rec: A.touch(old as NonNullable<Exclude<typeof old, ''>>, { deletedAt: new Date().toISOString() }) }], 'Ισχύει το ελάχιστο')) closeSheet(); };
  return (
    <Sheet title={month ? `Μισθός ${formatMonth(month)}` : 'Ελάχιστο ποσό μισθού'} onSubmit={save}>
      <MoneyInput m={m} big autoFocus /><ErrorText>{error}</ErrorText>
      {month && E.bonusName(month) && <p className="note">Γράψε το σύνολο του μήνα: μισθός και {lowerFirst(E.bonusName(month)!)} μαζί.</p>}
      {!month && <p className="muted">Βάλε έναν κανονικό μισθό. Τα δώρα και το επίδομα αδείας υπολογίζονται από αυτόν.</p>}
      <button className="btn primary">Αποθήκευση</button>
      {active && <button type="button" className="btn quiet" onClick={reset}>Επιστροφή στο ελάχιστο</button>}
    </Sheet>
  );
}

function Holidays() {
  const { data, today, commit, openSheet } = useStore();
  const [year, setYear] = useState(+today.slice(0, 4));
  const changes = E.live(data.holidays);
  const list = holidaysOf(year, changes);
  const removed = changes.filter((h) => h.action === 'remove' && +h.date.slice(0, 4) === year);
  const drop = (date: Day, name: string) => {
    const old = data.holidays.find((h) => h.date === date);
    // Όσες πρόσθεσε ο χρήστης απλώς αναιρούνται· οι αυτόματες σημειώνονται ως αφαιρεμένες.
    const rec = old && !old.deletedAt && old.action === 'add' ? A.touch(old, { deletedAt: new Date().toISOString() })
      : old ? A.touch(old, { action: 'remove', name, deletedAt: null }) : { ...A.base(`holiday-${date}`), date, name, action: 'remove' as const };
    void commit([{ store: 'holidays', rec }], 'Η αργία αφαιρέθηκε');
  };
  return (
    <Page title="Αργίες" back="rythmiseis">
      <div className="yearnav"><button className="round" aria-label="Προηγούμενο έτος" onClick={() => setYear(year - 1)}><Icon name="back" /></button><b>{year}</b><button className="round" aria-label="Επόμενο έτος" onClick={() => setYear(year + 1)}><Icon name="next" /></button></div>
      <section className="card"><ul className="rows">{list.map((h) => (
        <li className="row-item" key={h.date}><span className="grow"><b>{h.name}</b><small>{weekdayName(h.date)} {formatDay(h.date)}</small></span><button className="link" onClick={() => drop(h.date, h.name)} aria-label={`Αφαίρεση: ${h.name}`}>Αφαίρεση</button></li>
      ))}</ul></section>
      <button className="btn" onClick={() => openSheet(<HolidayForm year={year} />)}>Προσθήκη αργίας</button>
      {removed.length > 0 && <section className="card"><h2>Αφαιρεμένες</h2><ul className="rows">{removed.map((h) => (
        <li className="row-item" key={h.id}><span className="grow"><b>{h.name}</b><small>{formatDay(h.date)}</small></span><button className="link" onClick={() => void commit([{ store: 'holidays', rec: A.touch(h, { deletedAt: new Date().toISOString() }) }], 'Η αργία επανήλθε')}>Επαναφορά</button></li>
      ))}</ul></section>}
    </Page>
  );
}

function HolidayForm({ year }: { year: number }) {
  const { data, commit, closeSheet } = useStore();
  const [name, setName] = useState('');
  const [date, setDate] = useState<Day | ''>('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim()) return setError('Γράψε ένα όνομα.');
    if (!date) return setError('Διάλεξε ημερομηνία.');
    if (holidaysOf(+date.slice(0, 4), E.live(data.holidays)).some((h) => h.date === date)) return setError('Η ημέρα είναι ήδη αργία.');
    const old = data.holidays.find((h) => h.date === date);
    const f = { date, name: name.trim(), action: 'add' as const };
    if (await commit([{ store: 'holidays', rec: old ? A.touch(old, { ...f, deletedAt: null }) : { ...A.base(`holiday-${date}`), ...f } }], 'Η αργία προστέθηκε')) closeSheet();
  };
  return (
    <Sheet title="Προσθήκη αργίας" onSubmit={save}>
      <Field label="Όνομα"><input data-autofocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="π.χ. Τοπική αργία" /></Field>
      <Field label="Ημερομηνία" hint="Ισχύει μόνο για τη συγκεκριμένη χρονιά."><DateInput label="Ημερομηνία" value={date} min={`${year}-01-01`} onChange={setDate} /></Field>
      <ErrorText>{error}</ErrorText><button className="btn primary">Προσθήκη</button>
    </Sheet>
  );
}

/* ---------- Αντίγραφο ---------- */

function summary(d: Data) {
  return <ul><li>{E.live(d.transactions).length} κινήσεις</li><li>{E.live(d.accounts).length} λογαριασμοί</li><li>Σύνολο {formatMoney(E.balances(d).total)}</li></ul>;
}

export function RestoreButton({ className = 'btn', onDone }: { className?: string; onDone?: () => void }) {
  const { data, replace, openSheet, closeSheet, notify } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    let b: Backup;
    try { b = readBackup(await f.text()); } catch (e) { return notify({ text: (e as Error).message, error: true }); }
    const at = new Date(b.exportedAt);
    const time = new Intl.DateTimeFormat('el', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hour12: false }).format(at);
    openSheet(
      <Confirm title="Επαναφορά αντιγράφου;" action="Επαναφορά" text={<><p>Αντίγραφο από {formatDay(todayInAthens(at))}, {time}:</p>{summary(b.data)}{E.getConfig(data) && <><p><b>Θα αντικαταστήσει όλα</b> όσα έχει τώρα η εφαρμογή:</p>{summary(data)}</>}</>}
        onYes={async () => { if (await replace(b.data, { lastBackupAt: b.exportedAt })) { closeSheet(); notify({ text: 'Τα δεδομένα επανήλθαν' }); onDone?.(); } }} />);
  };
  return (
    <>
      <button type="button" className={className} onClick={() => input.current!.click()}>Επαναφορά από αντίγραφο</button>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Αρχείο αντιγράφου" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </>
  );
}

function BackupPage() {
  const { data, meta, setMeta, notify, openSheet, closeSheet, replace } = useStore();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => { void navigator.storage?.persisted?.().then(setPersisted); }, []);
  const save = async () => {
    const { name, text } = makeBackup(data);
    const file = new File([text], name, { type: 'application/json' });
    const touch = matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) {
        if ((e as Error).name === 'AbortError') return notify({ text: 'Το αντίγραφο ακυρώθηκε' });
        return notify({ text: 'Δεν αποθηκεύτηκε το αντίγραφο. Δοκίμασε ξανά.', error: true });
      }
    } else {
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    setMeta({ lastBackupAt: new Date().toISOString() });
    notify({ text: 'Το αντίγραφο δημιουργήθηκε' });
  };
  const clear = () => openSheet(
    <Confirm title="Διαγραφή όλων των δεδομένων;" action="Διαγραφή όλων" text={<><p>Θα σβηστούν οριστικά από αυτή τη συσκευή:</p>{summary(data)}<p>Χωρίς αντίγραφο δεν επανέρχονται.</p></>}
      onYes={async () => { if (await replace(emptyData(), { lastBackupAt: undefined })) { closeSheet(); location.hash = '/'; } }} />);
  return (
    <Page title="Αντίγραφο ασφαλείας" back="rythmiseis">
      <section className="card form">
        <p>{meta.lastBackupAt ? `Τελευταίο αντίγραφο: ${formatDay(todayInAthens(new Date(meta.lastBackupAt)))}` : 'Δεν έχεις πάρει ακόμα αντίγραφο.'}</p>
        <button className="btn primary" onClick={save}>Αποθήκευση αντιγράφου</button>
        <p className="muted">Στο iPhone διάλεξε «Αποθήκευση στα Αρχεία» και μετά «iCloud Drive». Έλεγξε ότι το αρχείο υπάρχει στα Αρχεία. Δεν έχει κωδικό: όποιος το ανοίξει βλέπει τα ποσά.</p>
        <RestoreButton />
      </section>
      <div className="note"><b>Πριν σβήσεις το εικονίδιο από το iPhone, πάρε αντίγραφο.</b> Η διαγραφή του εικονιδίου μπορεί να σβήσει και όλα τα δεδομένα.</div>
      {persisted !== null && <p className="muted">Μόνιμη αποθήκευση: {persisted ? 'ενεργή' : 'δεν την έχει εγκρίνει ο browser, γι’ αυτό το αντίγραφο είναι ακόμα πιο σημαντικό'}.</p>}
      <button className="btn danger-quiet" onClick={clear}>Διαγραφή όλων των δεδομένων</button>
    </Page>
  );
}
