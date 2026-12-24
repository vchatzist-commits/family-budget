// Δοκιμή της έτοιμης εφαρμογής (dist) σε browser, με φανταστικά ποσά. Τρέξε πρώτα: npm run build
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = '/family-budget/'; // σε υποφάκελο, όπως στο GitHub Pages
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname;
  try {
    if (!path.startsWith(BASE)) throw 0;
    const f = normalize(path.slice(BASE.length)) === '.' ? 'index.html' : normalize(path.slice(BASE.length));
    const body = await readFile(join('dist', f));
    r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(body);
  } catch { r.writeHead(404).end(); }
}).listen(0);
await new Promise((ok) => server.once('listening', ok));
const URL0 = `http://localhost:${server.address().port}${BASE}`;
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch();
const iphone = { ...devices['iPhone 13'], defaultBrowserType: undefined };

async function open(opts, day) {
  const ctx = await browser.newContext({ locale: 'el-GR', timezoneId: 'Europe/Athens', acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const outside = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (q) => { if (!q.url().startsWith(URL0) && !/^(blob|data):/.test(q.url())) outside.push(q.url()); });
  const at = (d) => page.clock.setFixedTime(new Date(`${d}T10:00:00+02:00`));
  await at(day);
  await page.goto(URL0);
  const t = {
    ctx, page, at, errors, outside,
    btn: (name, exact = true) => page.getByRole('button', { name, exact }),
    text: (s) => page.getByText(s).first().waitFor(),
    figure: async (s) => { await page.locator('.figure', { hasText: s }).waitFor(); },
    async noOverflow(where) { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `οριζόντια κύλιση: ${where}`); },
    async shot(n) { await page.waitForTimeout(100); await page.screenshot({ path: `screenshots/${n}.png`, fullPage: false }); await t.noOverflow(n); },
    async setup(bank = '3000') {
      await t.btn('Έναρξη').click();
      await page.getByLabel('Ποσό', { exact: true }).fill(bank);
      await t.btn('Προσθήκη λογαριασμού').click();
      await t.btn('Προσθήκη κι άλλου λογαριασμού').click();
      await page.getByLabel('Όνομα').fill('Κουμπαράς');
      await t.btn('Αποταμίευση').click();
      await page.getByLabel('Ποσό', { exact: true }).fill('1.000,00');
      await t.btn('Προσθήκη λογαριασμού').click();
      await t.btn('Συνέχεια').click();
      await page.getByLabel('Ποσό').nth(1).fill('1500');
      await t.btn('Τέλος ρύθμισης').click();
      await t.figure('50,00 €');
    },
    async expense(amount, cat) {
      await t.btn('Προσθήκη εξόδου').click();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('inputmode')), 'decimal');
      await page.getByLabel('Ποσό', { exact: true }).fill(amount);
      await t.btn(cat).click();
      await t.btn('Αποθήκευση').click();
      await page.locator('dialog').waitFor({ state: 'detached' });
    },
    async done() { assert.deepEqual(errors, []); assert.deepEqual(outside, [], 'αιτήματα σε τρίτους'); await ctx.close(); },
  };
  return t;
}

const scenarios = {
  async 'παραδείγματα, μισθός, κλείσιμο (iPhone)'() {
    const t = await open(iphone, '2026-11-15');
    const { page } = t;
    await page.getByText('Πρώτα βάλε την εφαρμογή').waitFor();
    await t.shot('01-enarxi');
    await t.setup('3400');
    // Πάγιο 300 € που λήγει 01/12
    await page.getByRole('link', { name: 'Υποχρεώσεις', exact: true }).click();
    await t.btn('Νέο πάγιο').click();
    await page.getByLabel('Περιγραφή').fill('Ενοίκιο');
    await page.getByLabel('Ποσό', { exact: true }).fill('300');
    await t.btn('Λογαριασμοί').click();
    await page.getByLabel('Πρώτη ημερομηνία').fill('2026-12-01');
    await t.shot('02-pagio');
    await t.btn('Αποθήκευση').click();
    await page.getByRole('link', { name: 'Αρχική' }).click();
    await t.figure('40,00 €');
    await t.at('2026-11-18'); await page.reload();
    await t.expense('400', 'Έκτακτα');
    await t.at('2026-11-25'); await page.reload();
    await t.figure('40,00 €');
    await t.expense('30', 'Σούπερ μάρκετ');
    await t.figure('10,00 €');
    await t.shot('03-arxiki');
    await t.at('2026-11-26'); await page.reload();
    await t.figure('40,52 €');
    // Διαγραφή και αναίρεση
    await page.getByRole('link', { name: 'Κινήσεις', exact: true }).click();
    await page.getByRole('button', { name: /Σούπερ μάρκετ/ }).click();
    await t.btn('Διαγραφή').click();
    await page.getByText('Η κίνηση διαγράφηκε').waitFor();
    assert.equal(await page.getByRole('button', { name: /Σούπερ μάρκετ/ }).count(), 0);
    await t.btn('Αναίρεση').click();
    await page.getByRole('button', { name: /Σούπερ μάρκετ/ }).waitFor();
    // Αναζήτηση χωρίς τόνους, φίλτρα
    await page.getByLabel('Αναζήτηση').fill('σουπερ');
    await t.text('1 κίνηση, έξοδα 30,00 €');
    await page.getByLabel('Αναζήτηση').fill('');
    await page.getByLabel('Έως ημερομηνία').fill('2026-11-20');
    await t.text('1 κίνηση, έξοδα 400,00 €');
    await t.shot('04-kiniseis');
    // Πληρωμή παγίου
    await page.getByRole('link', { name: 'Αρχική' }).click();
    await page.getByRole('button', { name: 'Πληρώθηκε: Ενοίκιο' }).first().click();
    await t.shot('05-plirothike');
    await t.btn('Πληρώθηκε').click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    await t.figure('40,52 €');
    await t.at('2026-12-15'); await page.reload();
    await t.text('Μπήκε ο μισθός;');
    await t.shot('06-misthos');
    await t.btn('Επιβεβαίωση').click();
    await page.getByLabel('Ποσό', { exact: true }).fill('1600');
    await page.locator('dialog').getByRole('button', { name: 'Επιβεβαίωση' }).click();
    await page.getByRole('heading', { name: 'Κλείσιμο κύκλου' }).waitFor();
    await t.figure('770,00 €');
    await t.shot('07-kleisimo');
    await page.getByLabel('Ποσό', { exact: true }).fill('200,5');
    await page.getByRole('button', { name: 'Μεταφορά 200,50 €' }).click();
    await t.figure('40,32 €'); // (31 × 50 − 300 ενοίκιο Ιανουαρίου) ÷ 31
    await page.locator('.balances', { hasText: '1.200,50 €' }).waitFor();
    await page.locator('.balances', { hasText: '5.270,00 €' }).waitFor();
    await t.done();
  },

  async 'χωρίς internet, αντίγραφο, επαναφορά (iPhone, σκούρο)'() {
    const t = await open({ ...iphone, colorScheme: 'dark' }, '2026-11-20');
    const { page, ctx } = t;
    await page.evaluate(() => navigator.serviceWorker.ready);
    await t.setup();
    await page.reload(); // τώρα την ελέγχει ο service worker
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    server.closeAllConnections();
    await ctx.setOffline(true);
    await page.reload();
    await t.expense('12.5', 'Καύσιμα');
    await t.figure('37,50 €');
    await page.reload();
    await t.figure('37,50 €');
    await t.expense('60', 'Δώρα');
    await t.text('Υπέρβαση σήμερα');
    await t.shot('08-yperbasi-offline');
    // Διπλό πάτημα στην αποθήκευση = μία κίνηση
    await t.btn('Προσθήκη εξόδου').click();
    await page.getByLabel('Ποσό', { exact: true }).fill('1');
    await t.btn('Προσωπικά').click();
    await page.evaluate(() => { const b = document.querySelector('dialog .btn.primary'); b.click(); b.click(); });
    await page.locator('dialog').waitFor({ state: 'detached' });
    await page.getByRole('link', { name: 'Κινήσεις', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: /Προσωπικά/ }).count(), 1);
    await page.goto(`${URL0}#/`);
    const before = await page.locator('.balances').innerText();
    await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: () => false }); });
    await page.goto(`${URL0}#/rythmiseis/antigrafo`);
    const dl = page.waitForEvent('download');
    await t.btn('Αποθήκευση αντιγράφου').click();
    const file = await dl;
    assert.match(file.suggestedFilename(), /^antigrafo-2026-11-20-\d{4}\.json$/);
    const body = await readFile(await file.path());
    await t.shot('09-antigrafo');
    await t.btn('Διαγραφή όλων των δεδομένων').click();
    await t.btn('Διαγραφή όλων').click();
    await t.btn('Έναρξη').waitFor();
    await page.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await t.text('Το αρχείο δεν είναι αντίγραφο');
    await page.locator('input[type=file]').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: body });
    await t.btn('Επαναφορά').click();
    await t.text('Υπέρβαση σήμερα');
    assert.equal(await page.locator('.balances').innerText(), before);
    await t.done();
  },

  async 'υπολογιστής, ρυθμίσεις, δόσεις'() {
    const t = await open({ viewport: { width: 1280, height: 800 } }, '2026-12-24');
    const { page } = t;
    await t.setup();
    await t.text('22 ημέρες έως τον μισθό');
    await page.goto(`${URL0}#/ypoxreoseis`);
    await t.btn('Νέες δόσεις').click();
    await page.getByLabel('Περιγραφή').fill('Πλυντήριο');
    await page.getByLabel('Ποσό', { exact: true }).fill('45,90');
    await page.getByLabel('Πλήθος δόσεων').fill('12');
    await t.btn('Έκτακτα').click();
    await page.getByLabel('Πρώτη ημερομηνία').fill('2026-08-31');
    await page.getByLabel('Επόμενη δόση που χρωστάω').selectOption({ label: '5η δόση, 31/12/2026' });
    await t.shot('10-doseis-desktop');
    await t.btn('Αποθήκευση').click();
    await t.text('Πληρώθηκαν 4 από 12, μένουν 8 · υπόλοιπο 367,20 € · εξόφληση 31/07/2027');
    await page.goto(`${URL0}#/rythmiseis/misthos`);
    for (const d of ['15/01/2027', '12/03/2027', '14/05/2027', '13/08/2027']) await t.text(d);
    await page.getByRole('button', { name: /Ιούνιος 2027/ }).click();
    await page.getByLabel('Ποσό', { exact: true }).fill('2000');
    await t.btn('Αποθήκευση').click();
    await page.getByRole('button', { name: /Ιούνιος 2027.*2.000,00 €/ }).waitFor();
    await page.goto(`${URL0}#/rythmiseis/argies`);
    await t.btn('Επόμενο έτος').click();
    await t.text('Δευτέρα 15/03/2027');
    await t.btn('Αφαίρεση: Καθαρά Δευτέρα').click();
    await page.goto(`${URL0}#/rythmiseis/misthos`);
    await t.text('Δευτέρα 15/03/2027');
    // Πιστωτική
    await page.goto(`${URL0}#/rythmiseis/logariasmoi`);
    await t.btn('Νέος λογαριασμός').click();
    await page.getByLabel('Όνομα').fill('Κάρτα');
    await page.getByLabel('Ποσό', { exact: true }).fill('200');
    await page.getByLabel(/Είναι χρέος/).check();
    await t.text('Μη συμπεριλάβεις μελλοντικές δόσεις');
    await t.shot('11-karta');
    await t.btn('Αποθήκευση').click();
    await page.getByRole('button', { name: /Κάρτα.*−200,00 €/ }).click();
    await t.btn('Διόρθωση υπολοίπου').click();
    await page.getByLabel('Πραγματικό υπόλοιπο').fill('250');
    await t.btn('Διόρθωση').click();
    await page.getByRole('button', { name: /Κάρτα.*−250,00 €/ }).waitFor();
    // Κατηγορίες
    await page.goto(`${URL0}#/rythmiseis/katigories`);
    await page.getByRole('button', { name: /Δώρα/ }).click();
    await t.btn('Αρχειοθέτηση').click();
    await t.text('Αρχειοθετημένες');
    await page.goto(`${URL0}#/`);
    await t.expense('1.234', 'Προσωπικά');
    await t.text('Ξόδεψες 1.234,00 €');
    await t.shot('12-desktop');
    // Υπενθύμιση αντιγράφου μετά από 7 ημέρες, εκπρόθεσμη δόση
    await t.at('2027-01-05'); await page.reload();
    await t.text('Δεν έχεις πάρει ακόμα αντίγραφο');
    await t.text('Εκπρόθεσμο από 31/12/2026');
    await t.done();
  },

  async 'μικρό iPhone, όλες οι οθόνες'() {
    const t = await open({ ...iphone, viewport: { width: 320, height: 568 } }, '2026-12-24');
    const { page } = t;
    await t.setup('123456,78');
    for (const r of ['', 'kiniseis', 'ypoxreoseis', 'rythmiseis', 'rythmiseis/misthos', 'rythmiseis/logariasmoi', 'rythmiseis/katigories', 'rythmiseis/argies', 'rythmiseis/antigrafo']) {
      await page.goto(`${URL0}#/${r}`); await page.waitForTimeout(60); await t.noOverflow(r);
    }
    await page.goto(`${URL0}#/`);
    await t.btn('Προσθήκη εξόδου').click();
    await t.shot('13-mikro-exodo');
    await t.done();
  },
};

const results = await Promise.allSettled(Object.entries(scenarios).map(async ([name, f]) => { try { await f(); console.log('ΟΚ     ', name); } catch (e) { console.log('ΑΠΟΤΥΧΙΑ', name, '\n', String(e.stack ?? e).slice(0, 1800)); throw e; } }));
await browser.close();
server.close();
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
