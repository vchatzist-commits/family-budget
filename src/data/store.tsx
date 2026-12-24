import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { applyChanges, revert } from '../domain/actions';
import { todayInAthens, type Day } from '../domain/dates';
import { freezePastMonths } from '../domain/forecast';
import { emptyData, type Change, type Data } from '../domain/types';
import { loadAll, loadMeta, openDb, replaceAll, saveMeta, writeChanges, type DB, type Meta } from './db';

interface Toast { text: string; undo?: () => void; error?: boolean }
interface Store {
  data: Data;
  meta: Meta;
  today: Day;
  /** Γράφει στη βάση και μετά ενημερώνει την οθόνη. false αν απέτυχε. */
  commit: (changes: Change[], message?: string, undoable?: boolean) => Promise<boolean>;
  replace: (data: Data, meta: Partial<Meta>) => Promise<boolean>;
  setMeta: (m: Partial<Meta>) => void;
  toast: Toast | null;
  notify: (t: Toast | null) => void;
  sheet: ReactNode;
  openSheet: (n: ReactNode) => void;
  closeSheet: () => void;
}
const Ctx = createContext<Store | null>(null);
export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('store');
  return s;
}

const SAVE_ERROR = 'Δεν αποθηκεύτηκε. Κλείσε και ξανάνοιξε την εφαρμογή και δοκίμασε πάλι.';
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('tameio') : null;

export function applyTheme(theme: Meta['theme']) {
  if (theme && theme !== 'auto') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const db = useRef<DB | null>(null);
  const [state, setState] = useState<{ data: Data; meta: Meta } | null>(null);
  const [failed, setFailed] = useState(false);
  const cur = useRef<{ data: Data; meta: Meta }>({ data: emptyData(), meta: {} });
  const [today, setToday] = useState(todayInAthens);
  const [toast, setToast] = useState<Toast | null>(null);
  const [sheet, setSheet] = useState<ReactNode>(null);

  const put = useCallback((p: Partial<{ data: Data; meta: Meta }>) => { cur.current = { ...cur.current, ...p }; setState(cur.current); }, []);

  useEffect(() => {
    let dead = false;
    (async () => {
      const d = await openDb();
      const [data, meta] = [await loadAll(d), await loadMeta(d)];
      if (dead) return d.close();
      db.current = d;
      applyTheme(meta.theme);
      put({ data, meta });
    })().catch(() => setFailed(true));
    // Αν είναι ανοιχτή και σε άλλη καρτέλα, οι αλλαγές φαίνονται και εδώ.
    const onMsg = async () => { if (db.current) put({ data: await loadAll(db.current) }); };
    channel?.addEventListener('message', onMsg);
    return () => { dead = true; channel?.removeEventListener('message', onMsg); };
  }, [put]);

  useEffect(() => {
    const tick = () => setToday(todayInAthens());
    const t = setInterval(tick, 30_000);
    const onTheme = () => applyTheme(cur.current.meta.theme);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    mq.addEventListener('change', onTheme);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); mq.removeEventListener('change', onTheme); };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo || toast.error ? 9000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const commit = useCallback(async (changes: Change[], message?: string, undoable = false): Promise<boolean> => {
    if (!db.current) return false;
    const before = cur.current.data;
    try {
      await writeChanges(db.current, changes);
    } catch {
      setToast({ text: SAVE_ERROR, error: true });
      return false;
    }
    put({ data: applyChanges(cur.current.data, changes) });
    channel?.postMessage(1);
    if (message) setToast({ text: message, undo: undoable ? () => { void commit(revert(before, changes), 'Έγινε αναίρεση'); } : undefined });
    return true;
  }, [put]);

  // Όταν αλλάζει ο μήνας, κρατιούνται οι προβλέψεις όσων τελείωσαν.
  const data = state?.data;
  useEffect(() => {
    const changes = data ? freezePastMonths(data, today) : [];
    if (changes.length) void commit(changes);
  }, [data, today, commit]);

  const setMeta = useCallback((m: Partial<Meta>) => {
    const meta = { ...cur.current.meta, ...m };
    put({ meta });
    if (db.current) void saveMeta(db.current, meta).catch(() => undefined);
  }, [put]);

  const replace = useCallback(async (data: Data, meta: Partial<Meta>) => {
    if (!db.current) return false;
    try { await replaceAll(db.current, data); } catch { setToast({ text: SAVE_ERROR, error: true }); return false; }
    put({ data });
    setMeta({ lastAccountId: undefined, ...meta });
    channel?.postMessage(1);
    return true;
  }, [put, setMeta]);

  // Σύγχρονα, μέσα στο πάτημα: αλλιώς το iPhone δεν ανοίγει το πληκτρολόγιο.
  const openSheet = useCallback((n: ReactNode) => flushSync(() => setSheet(n)), []);
  const closeSheet = useCallback(() => setSheet(null), []);

  const value = useMemo(() => state && { ...state, today, commit, replace, setMeta, toast, notify: setToast, sheet, openSheet, closeSheet },
    [state, today, commit, replace, setMeta, toast, sheet, openSheet, closeSheet]);

  if (failed) return <p className="fatal">Δεν ανοίγει ο χώρος αποθήκευσης της συσκευής. Αν είσαι σε ιδιωτική περιήγηση, άνοιξε την εφαρμογή κανονικά. Τα δεδομένα σου δεν πειράχτηκαν.</p>;
  if (!value) return null;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
