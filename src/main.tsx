import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';

// Remember campaign source for the enquiry form (first touch in this tab wins).
try {
  const params = new URLSearchParams(window.location.search);
  const utm: Record<string, string> = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach((k) => { const v = params.get(k); if (v) utm[k] = v.slice(0, 120); });
  if (Object.keys(utm).length && !sessionStorage.getItem('utm')) sessionStorage.setItem('utm', JSON.stringify(utm));
} catch { /* storage unavailable */ }

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
