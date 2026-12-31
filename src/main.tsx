import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof (window as unknown as {AndroidApkBridge?: unknown}).AndroidApkBridge === 'undefined') {
  if (import.meta.env.PROD) {
    registerSW({immediate: true});
  } else if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
