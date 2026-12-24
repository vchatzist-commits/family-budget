import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useStore } from '../data/store';
import { formatDay, type Day } from '../domain/dates';
import { formatMoney, formatPlain, parseMoney, type Cents } from '../domain/money';

const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  list: 'M4 6h16M4 12h16M4 18h10',
  due: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
  trend: 'M4 18l5-6 4 3 7-9M15 6h5v5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  plus: 'M12 5v14M5 12h14',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export function Money({ c, sign, tone }: { c: Cents; sign?: boolean; tone?: boolean }) {
  return <span className={`money${tone ? (c < 0 ? ' neg' : c > 0 ? ' pos' : '') : ''}`}>{formatMoney(c, { sign })}</span>;
}

/** Φύλλο που ανοίγει πάνω από την οθόνη. */
export function Sheet({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit?: () => unknown }) {
  const { closeSheet, toast } = useStore();
  const ref = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const id = useId();
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    (d.querySelector<HTMLElement>('[data-autofocus]') ?? d.querySelector<HTMLElement>('h2'))?.focus();
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current) return; // διπλό πάτημα
    busy.current = true;
    try { await onSubmit?.(); } finally { busy.current = false; }
  };
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); closeSheet(); }} onClick={(e) => e.target === ref.current && closeSheet()}>
      <form onSubmit={submit} noValidate>
        <header>
          <h2 id={id} tabIndex={-1}>{title}</h2>
          <button type="button" className="round" onClick={closeSheet} aria-label="Κλείσιμο"><Icon name="close" /></button>
        </header>
        {children}
        {/* Το κανονικό μήνυμα κρύβεται πίσω από το ανοιχτό φύλλο. */}
        <ErrorText>{toast?.error ? toast.text : null}</ErrorText>
      </form>
    </dialog>
  );
}

export function Confirm({ title, text, action, onYes, danger = true }: { title: string; text: ReactNode; action: string; onYes: () => unknown; danger?: boolean }) {
  const { closeSheet } = useStore();
  return (
    <Sheet title={title} onSubmit={async () => { await onYes(); }}>
      <div className="prose">{text}</div>
      <button className={`btn ${danger ? 'danger' : 'primary'}`}>{action}</button>
      <button type="button" className="btn quiet" onClick={closeSheet}>Άκυρο</button>
    </Sheet>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span className="label">{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

/** Κείμενο ποσού και η τιμή του σε λεπτά (null όταν δεν διαβάζεται). */
export function useMoney(initial?: Cents | null) {
  const [text, setText] = useState(initial === undefined || initial === null ? '' : formatPlain(Math.abs(initial)));
  return { text, setText, cents: parseMoney(text) };
}
export type MoneyState = ReturnType<typeof useMoney>;

export function MoneyInput({ m, big, autoFocus, label = 'Ποσό' }: { m: MoneyState; big?: boolean; autoFocus?: boolean; label?: string }) {
  const bad = m.text.trim() !== '' && m.cents === null;
  // Δείχνει πώς διαβάστηκε το ποσό μόνο όταν μπορεί να παρερμηνευτεί.
  const echo = m.cents !== null && /[.]/.test(m.text) && formatPlain(m.cents) !== m.text;
  return (
    <span className={`moneybox${big ? ' big' : ''}${bad ? ' bad' : ''}`}>
      <span className="row">
        <input inputMode="decimal" autoComplete="off" enterKeyHint="done" placeholder="0,00" aria-label={label} aria-invalid={bad} data-autofocus={autoFocus || undefined}
          value={m.text} onChange={(e) => m.setText(e.target.value)} onFocus={(e) => e.target.select()} />
        <span aria-hidden="true">€</span>
      </span>
      {bad && <small className="error">Δεν διαβάζεται ως ποσό. Γράψε π.χ. 12,50</small>}
      {echo && <small>= {formatMoney(m.cents!)}</small>}
    </span>
  );
}

/** Ποσό που μπορεί να είναι χρέος: το πληκτρολόγιο του iPhone δεν έχει «−». */
export function DebtToggle({ debt, set }: { debt: boolean; set: (v: boolean) => void }) {
  return (
    <>
      <label className="check"><input type="checkbox" checked={debt} onChange={(e) => set(e.target.checked)} /> Είναι χρέος (π.χ. πιστωτική κάρτα)</label>
      {debt && <CardNote />}
    </>
  );
}
export const CardNote = () => (
  <div className="note">
    <b>Πιστωτική με δόσεις;</b> Βάλε μόνο όσα έχουν ήδη χρεωθεί στην κάρτα και τα χρωστάς σήμερα. <b>Μη συμπεριλάβεις μελλοντικές δόσεις</b> που θα δηλώσεις στις «Δόσεις», αλλιώς θα μετρήσουν δύο φορές.
    <br />Παράδειγμα: η κάρτα δείχνει χρέος 500 €, από τα οποία 300 € είναι δόσεις που δεν έχουν χρεωθεί ακόμα. Βάλε 200 €.
  </div>
);

/** Ημερομηνία πάντα ως ΗΗ/ΜΜ/ΕΕΕΕ, με το ημερολόγιο της συσκευής από πίσω. */
export function DateInput({ value, onChange, max, min, label, empty }: { value: Day | ''; onChange: (d: Day | '') => void; max?: Day; min?: Day; label: string; empty?: string }) {
  return (
    <span className="datebox">
      <span aria-hidden="true">{value ? formatDay(value) : (empty ?? 'Διάλεξε')}</span>
      <input type="date" aria-label={label} value={value} max={max} min={min} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* παλιοί browsers: ανοίγει μόνο του */ } }} />
    </span>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function AccountSelect({ value, onChange, label = 'Λογαριασμός', type }: { value: string; onChange: (id: string) => void; label?: string; type?: 'available' | 'savings' }) {
  const accounts = useAccounts(value).filter((a) => !type || a.type === type);
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {!accounts.some((a) => a.id === value) && <option value="">Διάλεξε</option>}
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </Field>
  );
}
/** Ενεργοί λογαριασμοί, μαζί με όποιον χρησιμοποιείται ήδη. */
export function useAccounts(keep?: string) {
  return useStore().data.accounts.filter((a) => !a.deletedAt && (!a.archived || a.id === keep));
}
/** Ο λογαριασμός που χρησιμοποιήθηκε τελευταία, αλλιώς ο πρώτος διαθέσιμος. */
export function useDefaultAccount(): string {
  const { meta } = useStore();
  const accounts = useAccounts();
  return (accounts.find((a) => a.id === meta.lastAccountId) ?? accounts.find((a) => a.type === 'available') ?? accounts[0])?.id ?? '';
}
export function useCategories(keep?: string | null) {
  return useStore().data.categories.filter((c) => !c.deletedAt && (!c.archived || c.id === keep)).sort((a, b) => a.order - b.order);
}

export function CategoryChips({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  return (
    <div className="chips" role="group" aria-label="Κατηγορία">
      {useCategories(value).map((c) => <button type="button" key={c.id} aria-pressed={c.id === value} onClick={() => onChange(c.id)}>{c.name}</button>)}
    </div>
  );
}

export const ErrorText = ({ children }: { children: string | null }) => (children ? <p className="error" role="alert">{children}</p> : null);

export function ToastView() {
  const { toast, notify } = useStore();
  return (
    <div className="toast-area" role="status" aria-live="polite">
      {toast && (
        <div className={`toast${toast.error ? ' bad' : ''}`}>
          <span>{toast.text}</span>
          {toast.undo && <button onClick={() => { toast.undo!(); notify(null); }}>Αναίρεση</button>}
        </div>
      )}
    </div>
  );
}

export function useHashRoute(): string {
  const [h, set] = useState(() => location.hash.slice(2));
  useEffect(() => {
    const f = () => { set(location.hash.slice(2)); scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h;
}

export const lowerFirst = (s: string) => s.charAt(0).toLocaleLowerCase('el') + s.slice(1);
