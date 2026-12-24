import { openDB, type IDBPDatabase } from 'idb';
import { emptyData, STORES, type Change, type Data } from '../domain/types';

/**
 * Κανόνας: οι αναβαθμίσεις μόνο ΠΡΟΣΘΕΤΟΥΝ ή μετατρέπουν. Ποτέ deleteObjectStore/clear εδώ.
 * Για αλλαγή δομής αύξησε το DB_VERSION και πρόσθεσε νέο βήμα `if (oldVersion < N)`.
 */
export const DB_NAME = 'tameio';
const DB_VERSION = 2;
export type DB = IDBPDatabase;

export function openDb(name = DB_NAME): Promise<DB> {
  return openDB(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        for (const s of ['accounts', 'categories', 'transactions', 'plans', 'salaryExpectations', 'holidays', 'cycles', 'settings']) db.createObjectStore(s, { keyPath: 'id' });
        // Στοιχεία μόνο αυτής της συσκευής (τελευταίος λογαριασμός, τελευταίο αντίγραφο, θέμα). Δεν συγχρονίζονται.
        db.createObjectStore('meta');
      }
      if (oldVersion < 2) for (const s of ['forecasts', 'frozenMonths']) db.createObjectStore(s, { keyPath: 'id' });
    },
    blocking(_c, _b, event) { (event.target as IDBDatabase).close(); },
  });
}

export async function loadAll(db: DB): Promise<Data> {
  const tx = db.transaction(STORES);
  const data = emptyData();
  await Promise.all(STORES.map(async (s) => { (data as unknown as Record<string, unknown>)[s] = await tx.objectStore(s).getAll(); }));
  return data;
}

/** Όλες οι αλλαγές γράφονται μαζί, ή καμία. */
export async function writeChanges(db: DB, changes: Change[]): Promise<void> {
  const tx = db.transaction(STORES, 'readwrite');
  await Promise.all([...changes.map((c) => tx.objectStore(c.store).put(c.rec)), tx.done]);
}

/** Αντικαθιστά τα πάντα σε μία συναλλαγή: αν κάτι αποτύχει, μένουν τα παλιά. */
export async function replaceAll(db: DB, data: Data): Promise<void> {
  const tx = db.transaction(STORES, 'readwrite');
  const work: Promise<unknown>[] = [];
  for (const s of STORES) {
    const os = tx.objectStore(s);
    work.push(os.clear(), ...data[s].map((r) => os.put(r)));
  }
  await Promise.all([...work, tx.done]);
}

export interface Meta { lastAccountId?: string; lastBackupAt?: string; theme?: 'auto' | 'light' | 'dark' }
export const loadMeta = async (db: DB): Promise<Meta> => ((await db.get('meta', 'device')) as Meta | undefined) ?? {};
export const saveMeta = (db: DB, m: Meta) => db.put('meta', m, 'device');
