import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { ToastProvider } from './context/ToastContext';
import { SessionProvider } from './context/SessionContext';
import { PwaUpdateBanner } from './components/layout/PwaUpdateBanner';
import { PWA_UPDATE_EVENT, registerPwaUpdater } from './lib/pwaUpdate';
import App from './App';
import './index.css';

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh: () => window.dispatchEvent(new Event(PWA_UPDATE_EVENT)),
});
registerPwaUpdater(() => updateServiceWorker(true));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PwaUpdateBanner />
    <HashRouter>
      <ToastProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </ToastProvider>
    </HashRouter>
  </StrictMode>,
);
