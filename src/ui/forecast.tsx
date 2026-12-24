import { useMemo, useState } from 'react';
import { useStore } from '../data/store';
import { addMonthsToMonth, formatMonth, isMonth, monthOf, type Month } from '../domain/dates';
import { bonusName, getConfig } from '../domain/engine';
import * as F from '../domain/forecast';
import { formatMoney, formatPlain, type Cents } from '../domain/money';
import { Confirm, ErrorText, Icon, lowerFirst, Money, MoneyInput, Segmented, Sheet, useMoney } from './kit';
import { Page } from './screens';

const SHORT = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μάι', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
const YEARS_AHEAD = 5;
const STATE: Record<F.MonthState, string> = { none: 'χωρίς στοιχεία', past: 'ολοκληρώθηκε', current: 'τρέχων μήνας', future: 'πρόβλεψη' };
const netWord = (n: Cents) => (n < 0 ? 'Έλλειμμα' : 'Πλεόνασμα');

function useLineName() {
  const { data } = useStore();
  return (l: F.LineId) => (l === 'salary' ? 'Μισθός' : l === 'income' ? 'Άλλα έσοδα' : data.categories.find((c) => c.id === l)?.name ?? '');
}

export function Forecast({ sub }: { sub: string }) {
  const { data, today } = useStore();
  const first = +getConfig(data)!.startDate.slice(0, 4);
  const now = +today.slice(0, 4);
  const clamp = (y: number) => Math.min(Math.max(y, first), now + YEARS_AHEAD);
  if (isMonth(sub) && clamp(+sub.slice(0, 4)) === +sub.slice(0, 4)) return <MonthPage key={sub} month={sub} />;
  return <YearPage year={clamp(Number(sub) || now)} first={first} last={now + YEARS_AHEAD} />;
}

/* ---------- Έτος ---------- */

function YearPage({ year, first, last }: { year: number; first: number; last: number }) {
  const { data, today, commit, openSheet, closeSheet, notify } = useStore();
  const y = useMemo(() => F.yearView(data, year, today), [data, year, today]);
  const name = useLineName();
  const counted = y.months.filter((m) => m.state !== 'none');
  const net = y.expected.net;
  const copy = () => {
    const { changes, replaces } = F.copyYear(data, year - 1, year);
    if (!changes.length) return notify({ text: `Δεν υπάρχουν δικές σου τιμές στο ${year - 1}` });
    const go = async () => { if (await commit(changes, `Αντιγράφηκαν ${changes.length} τιμές`, true)) closeSheet(); };
    openSheet(<Confirm title={`Αντιγραφή από το ${year - 1};`} action="Αντιγραφή" danger={replaces > 0} onYes={go}
      text={<p>Θα αντιγραφούν {changes.length} δικές σου τιμές. Μισθός, πάγια και δόσεις υπολογίζονται ξανά.{replaces > 0 && <> <b>Θα αντικαταστήσουν {replaces} τιμές που έχεις ήδη βάλει στο {year}.</b></>}</p>} />);
  };
  return (
    <Page title="Πρόβλεψη" wide>
      <div className="yearnav">
        <NavLink to={year > first ? `${year - 1}` : null} icon="back" label="Προηγούμενο έτος" /><b>{year}</b>
        <NavLink to={year < last ? `${year + 1}` : null} icon="next" label="Επόμενο έτος" />
      </div>
      <section className={`hero${net < 0 ? ' over' : ''}`}>
        <h2>{y.months.at(-1)!.state === 'past' ? netWord(net) : `Αναμενόμενο ${netWord(net).toLowerCase()}`} έτους</h2>
        <p className="figure">{formatMoney(Math.abs(net))}</p>
        {counted.length < 12 && <p>Μετράει από {formatMonth(counted[0]!.month)}. Οι προηγούμενοι μήνες είναι χωρίς στοιχεία.</p>}
        <dl>
          <dt>Αναμενόμενα έσοδα</dt><dd>{formatMoney(y.expected.income)}</dd>
          <dt>Αναμενόμενα έξοδα</dt><dd>{formatMoney(y.expected.expenses)}</dd>
          <dt>Πρόβλεψη: {netWord(y.forecast.net).toLowerCase()}</dt><dd>{formatMoney(Math.abs(y.forecast.net))}</dd>
          <dt>Πραγματικό έως σήμερα: {netWord(y.actual.net).toLowerCase()}</dt><dd>{formatMoney(Math.abs(y.actual.net))}</dd>
        </dl>
      </section>
      {y.missing.length > 0 && (
        <div className="note"><b>Λείπουν εκτιμήσεις, άρα το έτος φαίνεται καλύτερο από ό,τι είναι.</b>
          <p>{y.missing.map((m) => `${name(m.line)} (${m.months === 1 ? '1 μήνας' : `${m.months} μήνες`})`).join(', ')}. Άνοιξε έναν μήνα και πάτησε την κατηγορία. Αν δεν περιμένεις έξοδο, βάλε 0.</p></div>
      )}
      <section className="card"><h2>Συνολικό υπόλοιπο στο τέλος κάθε μήνα</h2><BalanceChart y={y} /></section>
      <section className="card"><h2>Μήνες</h2>
        <ul className="rows">{y.months.map((m) => <li key={m.month}>{m.state === 'none'
          ? <div className="row-item"><span className="grow"><b>{formatMonth(m.month)}</b><small>{STATE.none}</small></span></div>
          : <a className="row-item" href={`#/provlepsi/${m.month}`}><span className="grow"><b>{formatMonth(m.month)}</b><small>{STATE[m.state]} · υπόλοιπο {formatMoney(m.balance!)}</small></span>
            <span className="net"><small className={m.expected.net < 0 ? 'late' : ''}>{netWord(m.expected.net)}</small><Money c={m.expected.net} tone={m.expected.net < 0} /></span><Icon name="next" /></a>}</li>)}</ul>
      </section>
      <YearTable y={y} />
      {year > first && <button className="btn" onClick={copy}>Αντιγραφή των τιμών μου από το {year - 1}</button>}
    </Page>
  );
}

const NavLink = ({ to, icon, label }: { to: string | null; icon: 'back' | 'next'; label: string }) =>
  to ? <a className="round" href={`#/provlepsi/${to}`} aria-label={label}><Icon name={icon} /></a> : <span className="round off" aria-hidden="true" />;

/** Στρογγυλά βήματα για τον άξονα. */
function axis(min: number, max: number): number[] {
  const raw = Math.max(max - min, 100) / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; ; v += step) { out.push(v); if (v >= max) return out; }
}
const short = (c: Cents) => {
  const e = c / 100;
  const t = Math.abs(e) >= 10000 ? `${String(+(Math.abs(e) / 1000).toFixed(1)).replace('.', ',')} χιλ.` : formatPlain(Math.abs(Math.round(e)) * 100).slice(0, -3);
  return `${e < 0 ? '−' : ''}${t}`;
};

function BalanceChart({ y }: { y: F.YearView }) {
  const pts = y.months.flatMap((m, i) => (m.balance === null ? [] : [{ i, m, v: m.balance }]));
  const nowAt = pts.find((p) => p.m.state === 'current');
  const [sel, setSel] = useState<number>((nowAt ?? pts.at(-1)!).i);
  const W = 360, H = 200, L = 54, R = 12, T = 12, B = 24;
  const ticks = axis(Math.min(0, ...pts.map((p) => p.v)), Math.max(0, ...pts.map((p) => p.v)));
  const lo = ticks[0]!, hi = ticks.at(-1)!;
  const X = (i: number) => L + ((W - L - R) * i) / 11;
  const Y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const path = (ps: typeof pts) => ps.map((p, n) => `${n ? 'L' : 'M'}${X(p.i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join('');
  const done = pts.filter((p) => p.m.state === 'past');
  const ahead = pts.filter((p) => p.m.state !== 'past');
  const cur = pts.find((p) => p.i === sel) ?? pts.at(-1)!;
  const move = (d: number) => { const n = pts.findIndex((p) => p.i === cur.i) + d; if (pts[n]) setSel(pts[n]!.i); };
  return (
    <div className="chart">
      <p className="readout" aria-live="polite"><b>{formatMoney(cur.v)}</b> τέλος {SHORT[cur.i]} {y.year} · {cur.m.state === 'past' ? 'πραγματικό' : 'αναμενόμενο'}{cur.m.expected.net < 0 && <span className="late"> · ▼ έλλειμμα {formatMoney(-cur.m.expected.net)}</span>}</p>
      <svg viewBox={`0 0 ${W} ${H}`} tabIndex={0} role="img" aria-label={`Υπόλοιπο ανά μήνα για το ${y.year}. Με τα βέλη αλλάζεις μήνα. Τα ίδια ποσά υπάρχουν στη λίστα μηνών.`}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1); }}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} className={t === 0 ? 'zero' : 'grid'} /><text x={L - 6} y={Y(t) + 3.5} textAnchor="end">{short(t)}</text></g>)}
        {SHORT.map((s, i) => <text key={s} x={X(i)} y={H - 6} textAnchor="middle" className={i === cur.i ? 'on' : ''}>{s[0]}</text>)}
        <line x1={X(cur.i)} x2={X(cur.i)} y1={T} y2={H - B} className="cross" />
        {done.length > 1 && <path d={path(done)} className="line" />}
        {ahead.length > 0 && <path d={path([...done.slice(-1), ...ahead])} className="line ahead" />}
        {pts.map((p) => p.m.expected.net < 0
          ? <path key={p.i} className="deficit" d={`M${X(p.i) - 6} ${Y(p.v) - 5}h12l-6 10z`} />
          : <circle key={p.i} cx={X(p.i)} cy={Y(p.v)} r={p.i === cur.i ? 5 : 4} className={p.m.state === 'past' ? 'dot' : 'dot open'} />)}
        {pts.map((p) => <rect key={p.i} x={X(p.i) - 13.5} y={0} width={27} height={H} fill="transparent" onPointerEnter={() => setSel(p.i)} onClick={() => setSel(p.i)} />)}
      </svg>
      <p className="legend"><span><i className="k" /> πραγματικό</span><span><i className="k dash" /> αναμενόμενο</span><span><em>▼</em> μήνας με έλλειμμα</span></p>
    </div>
  );
}

type View = 'expected' | 'forecast' | 'actual' | 'diff';
/** Πλήρης πίνακας, μόνο σε μεγάλη οθόνη. */
function YearTable({ y }: { y: F.YearView }) {
  const [view, setView] = useState<View>('forecast');
  const { openSheet } = useStore();
  const name = useLineName();
  // Το μέλλον δεν έχει ακόμα πραγματικό ή διαφορά.
  const shows = (m: F.MonthView) => m.state !== 'none' && (m.state !== 'future' || view === 'forecast' || view === 'expected');
  const net = (m: F.MonthView) => (view === 'diff' ? m.actual.net - m.forecast.net : m[view].net);
  const row = (l: F.LineId) => {
    const cells = y.months.map((m) => ({ m, c: m.cells.find((c) => c.line === l) }));
    const total = cells.reduce((a, { m, c }) => a + (c && shows(m) ? c[view] : 0), 0);
    return (
      <tr key={l}><th scope="row">{name(l)}</th>
        {cells.map(({ m, c }) => <td key={m.month}>{!c || !shows(m) ? '–' : view === 'forecast'
          ? <button className={c.own !== null ? 'own' : ''} aria-label={`${name(l)}, ${formatMonth(m.month)}: ${formatMoney(c.forecast)}`} onClick={() => openSheet(<ForecastForm month={m.month} c={c} />)}>{formatPlain(c.forecast)}</button>
          : <span className={view === 'diff' && c.diff < 0 ? 'late' : ''}>{formatPlain(c[view])}</span>}</td>)}
        <td className="sum">{formatPlain(total)}</td></tr>
    );
  };
  return (
    <section className="card year-table"><div className="card-head"><h2>Πίνακας έτους</h2>
      <Segmented label="Τι δείχνει ο πίνακας" value={view} onChange={setView} options={[['forecast', 'Πρόβλεψη'], ['actual', 'Πραγματικό'], ['diff', 'Διαφορά'], ['expected', 'Αναμενόμενο']]} /></div>
      <div className="scroll"><table>
        <thead><tr><th scope="col">Ποσά σε €</th>{SHORT.map((s, i) => <th scope="col" key={s}>{y.months[i]!.state === 'none' ? s : <a href={`#/provlepsi/${y.months[i]!.month}`}>{s}</a>}</th>)}<th scope="col">Έτος</th></tr></thead>
        <tbody>{y.lines.map(row)}
          <tr className="net-row"><th scope="row">{view === 'diff' ? 'Διαφορά αποτελέσματος' : 'Πλεόνασμα / έλλειμμα'}</th>{y.months.map((m) => <td key={m.month} className={shows(m) && net(m) < 0 ? 'late' : ''}>{shows(m) ? formatPlain(net(m)) : '–'}</td>)}<td className="sum">{formatPlain(y.months.reduce((a, m) => a + (shows(m) ? net(m) : 0), 0))}</td></tr>
        </tbody></table></div>
      <p className="muted">{view === 'forecast' ? 'Πάτησε ένα ποσό για να το αλλάξεις. Υπογραμμισμένα είναι όσα έχεις βάλει εσύ.' : view === 'diff' ? 'Θετικό σημαίνει καλύτερα από το αναμενόμενο.' : ''}</p>
    </section>
  );
}

/* ---------- Μήνας ---------- */

function MonthPage({ month }: { month: Month }) {
  const { data, today } = useStore();
  const year = +month.slice(0, 4);
  const y = useMemo(() => F.yearView(data, year, today), [data, year, today]);
  const m = y.months[+month.slice(5) - 1]!;
  const start = monthOf(getConfig(data)!.startDate);
  const prev = addMonthsToMonth(month, -1);
  const next = addMonthsToMonth(month, 1);
  const future = m.state === 'future';
  const group = (title: string, income: boolean) => {
    const f = income ? m.forecast.income : m.forecast.expenses;
    const a = income ? m.actual.income : m.actual.expenses;
    return (
      <section className="card"><h2>{title}</h2>
        <ul className="rows">{m.cells.filter((c) => F.isIncome(c.line) === income).map((c) => <CellRow key={c.line} c={c} month={month} future={future} />)}
          <li className="cell total"><b>Σύνολο</b><Trio f={f} a={a} d={income ? a - f : f - a} future={future} /></li></ul>
      </section>
    );
  };
  if (m.state === 'none') return <Page title={formatMonth(month)} back={`provlepsi/${year}`}><p className="empty">Χωρίς στοιχεία: ο μήνας είναι πριν από την έναρξη της εφαρμογής.</p></Page>;
  const net = m.expected.net;
  return (
    <Page title={formatMonth(month)} back={`provlepsi/${year}`}>
      <div className="monthnav">
        {prev >= start ? <a href={`#/provlepsi/${prev}`}>← {formatMonth(prev)}</a> : <span />}
        {+next.slice(0, 4) <= +today.slice(0, 4) + YEARS_AHEAD && <a href={`#/provlepsi/${next}`}>{formatMonth(next)} →</a>}
      </div>
      <section className={`hero${net < 0 ? ' over' : ''}`}>
        <h2>{m.state === 'past' ? netWord(net) : `Αναμενόμενο ${netWord(net).toLowerCase()}`}</h2>
        <p className="figure">{formatMoney(Math.abs(net))}</p>
        <dl>
          <dt>Πρόβλεψη: {netWord(m.forecast.net).toLowerCase()}</dt><dd>{formatMoney(Math.abs(m.forecast.net))}</dd>
          {!future && <><dt>Πραγματικό{m.state === 'current' ? ' έως σήμερα' : ''}: {netWord(m.actual.net).toLowerCase()}</dt><dd>{formatMoney(Math.abs(m.actual.net))}</dd></>}
          <dt>Συνολικό υπόλοιπο στο τέλος</dt><dd>{formatMoney(m.balance!)}</dd>
        </dl>
      </section>
      {group('Έσοδα', true)}
      {group('Έξοδα', false)}
      <p className="muted">Πάτησε μια γραμμή για να αλλάξεις την πρόβλεψη. {!future && 'Διαφορά με + σημαίνει καλύτερα από το αναμενόμενο.'}</p>
    </Page>
  );
}

const Trio = ({ f, a, d, future }: { f: Cents; a: Cents; d: Cents; future: boolean }) => (
  <span className="trio">
    <span><small>Πρόβλεψη</small><Money c={f} /></span>
    <span><small>Πραγματικό</small>{future && !a ? '–' : <Money c={a} />}</span>
    <span><small>Διαφορά</small>{future ? '–' : <Money c={d} sign tone />}</span>
  </span>
);

function CellRow({ c, month, future }: { c: F.Cell; month: Month; future: boolean }) {
  const { openSheet } = useStore();
  const name = useLineName();
  const tag = c.own !== null ? 'δική σου τιμή' : c.auto ? 'αυτόματα' : F.isIncome(c.line) ? '' : 'χωρίς εκτίμηση';
  return (
    <li><button className="cell" onClick={() => openSheet(<ForecastForm month={month} c={c} />)}>
      <span className="cell-head"><b>{name(c.line)}</b><small>{tag}</small></span>
      <Trio f={c.forecast} a={c.actual} d={c.diff} future={future} />
      {c.carried > 0 && <small className="late">{F.isIncome(c.line) ? 'Δεν μπήκαν ακόμα από προηγούμενο μήνα' : 'Εκπρόθεσμα από προηγούμενο μήνα'}: {formatMoney(c.carried)}. Μετράνε στο αναμενόμενο.</small>}
      {c.check && <small className="late">Κάτι αυτού του μήνα πληρώθηκε νωρίτερα. Έλεγξε αν η τιμή σου ισχύει ακόμα.</small>}
      {c.own === null && future && c.expected !== c.forecast && <small>Μέρος του έχει ήδη {F.isIncome(c.line) ? 'εισπραχθεί' : 'πληρωθεί'}. Μένουν {formatMoney(c.expected)}.</small>}
    </button></li>
  );
}

function ForecastForm({ month, c }: { month: Month; c: F.Cell }) {
  const { data, commit, closeSheet } = useStore();
  const name = useLineName();
  const m = useMoney(c.own ?? (c.auto || null));
  const [error, setError] = useState<string | null>(null);
  const december = month.endsWith('-12');
  const later = F.ownLater(data, month, c.line);
  const save = async (forward: boolean) => {
    if (m.cents === null) return setError('Γράψε το ποσό, π.χ. 250,00. Αν δεν περιμένεις τίποτα, βάλε 0.');
    const changes = forward ? F.copyForward(data, month, c.line, m.cents) : F.setForecast(data, month, c.line, m.cents);
    if (await commit(changes, forward ? `Αποθηκεύτηκε έως τον Δεκέμβριο ${month.slice(0, 4)}` : 'Αποθηκεύτηκε', forward)) closeSheet();
  };
  const reset = async () => { if (await commit(F.setForecast(data, month, c.line, null), 'Ισχύει η αυτόματη τιμή', true)) closeSheet(); };
  return (
    <Sheet title={`${name(c.line)}, ${formatMonth(month)}`} onSubmit={() => save(false)}>
      <MoneyInput m={m} big autoFocus label="Πρόβλεψη" />
      {c.auto > 0 && <p className="note">Αυτόματα από {c.line === 'salary' ? (bonusName(month) ? `μισθό και ${lowerFirst(bonusName(month)!)}` : 'τον μισθό') : c.line === 'income' ? 'τα επαναλαμβανόμενα έσοδα' : 'πάγια και δόσεις'}: <b>{formatMoney(c.auto)}</b>. Η δική σου τιμή τα αντικαθιστά, οπότε γράψε το συνολικό ποσό που περιμένεις.</p>}
      <ErrorText>{error}</ErrorText>
      <button className="btn primary">Αποθήκευση</button>
      {!december && <><button type="button" className="btn" onClick={() => save(true)}>Ίδιο ποσό έως τον Δεκέμβριο</button>
        {later > 0 && <p className="muted">Θα αντικαταστήσει {later === 1 ? '1 δική σου τιμή' : `${later} δικές σου τιμές`} στους επόμενους μήνες.</p>}</>}
      {c.own !== null && <button type="button" className="btn quiet" onClick={reset}>Επιστροφή στην αυτόματη τιμή ({formatMoney(c.auto)})</button>}
    </Sheet>
  );
}
