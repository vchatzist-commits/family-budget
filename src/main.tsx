import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { StoreProvider, useStore } from './data/store';
import { getConfig } from './domain/engine';
import { Icon, ToastView, useHashRoute } from './ui/kit';
import { Onboarding } from './ui/onboarding';
import { Forecast } from './ui/forecast';
import { CloseCycle, Home, Obligations, Transactions } from './ui/screens';
import { Settings } from './ui/settings';
import './styles.css';

const TABS = [['', 'Αρχική', 'home'], ['kiniseis', 'Κινήσεις', 'list'], ['ypoxreoseis', 'Υποχρεώσεις', 'due'], ['provlepsi', 'Πρόβλεψη', 'trend'], ['rythmiseis', 'Ρυθμίσεις', 'gear']] as const;

let reload: ((r?: boolean) => Promise<void>) | undefined;
const updateReady = new EventTarget();
reload = registerSW({
  onNeedRefresh: () => updateReady.dispatchEvent(new Event('ready')),
  onRegisteredSW: (_url, reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) void reg?.update().catch(() => undefined); });
  },
});

function App() {
  const { data, sheet } = useStore();
  const route = useHashRoute();
  const [update, setUpdate] = useState(false);
  useEffect(() => { const f = () => setUpdate(true); updateReady.addEventListener('ready', f); return () => updateReady.removeEventListener('ready', f); }, []);
  const [top = '', sub = ''] = route.split('/');
  const ready = !!getConfig(data);
  const screen = !ready ? <Onboarding /> : top === 'kiniseis' ? <Transactions /> : top === 'ypoxreoseis' ? <Obligations /> : top === 'provlepsi' ? <Forecast sub={sub} /> : top === 'rythmiseis' ? <Settings sub={sub} /> : top === 'kleisimo' ? <CloseCycle /> : <Home />;
  return (
    <>
      {update && <div className="update">Υπάρχει νέα έκδοση. Τα δεδομένα σου μένουν. <button className="btn small" onClick={() => void reload?.(true)}>Ενημέρωση</button></div>}
      {screen}
      {ready && <nav className="tabs" aria-label="Κύριο μενού">{TABS.map(([to, text, icon]) => <a key={to} href={`#/${to}`} aria-current={top === to || (to === '' && top === 'kleisimo') ? 'page' : undefined}><Icon name={icon} />{text}</a>)}</nav>}
      <ToastView />
      {sheet}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><StoreProvider><App /></StoreProvider></StrictMode>);
