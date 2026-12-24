/** Όλα τα ποσά είναι ακέραια λεπτά του ευρώ. */
export type Cents = number;

const MAX: Cents = 99_999_999_999;

function group(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 123456 → "1.234,56 €" */
export function formatMoney(c: Cents, opts: { sign?: boolean } = {}): string {
  const sign = c < 0 ? '−' : opts.sign && c > 0 ? '+' : '';
  return `${sign}${formatPlain(Math.abs(c))} €`;
}

/** 123456 → "1.234,56" (για πεδία εισαγωγής) */
export function formatPlain(c: Cents): string {
  const abs = Math.abs(c);
  return `${c < 0 ? '-' : ''}${group(Math.floor(abs / 100))},${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Διαβάζει ποσό χωρίς πρόσημο. Δέχεται κόμμα ή τελεία ως υποδιαστολή.
 * Μία τελεία με ακριβώς τρία ψηφία μετά ("1.234") διαβάζεται ως χιλιάδες, όπως γράφεται στα ελληνικά.
 * Επιστρέφει null όταν το κείμενο δεν είναι ξεκάθαρο ποσό: δεν μαντεύουμε.
 */
export function parseMoney(text: string): Cents | null {
  const s = text.replace(/[\s€]/g, '');
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const thousands = (int: string, sep: string) =>
    new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(int) ? int.split(sep).join('') : null;

  let int: string | null;
  let dec = '';
  const dots = s.split('.').length - 1;
  const commas = s.split(',').length - 1;

  if (dots && commas) {
    const decSep = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const at = s.lastIndexOf(decSep);
    dec = s.slice(at + 1);
    int = thousands(s.slice(0, at), decSep === ',' ? '.' : ',');
  } else if (dots > 1) {
    int = thousands(s, '.');
  } else if (dots === 1 && /^[1-9]\d{0,2}\.\d{3}$/.test(s)) {
    int = s.replace('.', '');
  } else if (dots + commas === 1) {
    [int = '', dec = ''] = s.split(/[.,]/);
    if (int === '') int = '0';
  } else if (commas > 1) {
    return null;
  } else {
    int = s;
  }

  if (int === null || !/^\d+$/.test(int) || !/^\d{0,2}$/.test(dec)) return null;
  const cents = Number(int) * 100 + Number(dec.padEnd(2, '0'));
  return cents <= MAX ? cents : null;
}
