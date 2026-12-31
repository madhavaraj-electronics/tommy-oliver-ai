import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { enforceHttpsInProduction } from './lib/security';
import App from './App.tsx';
import './index.css';

enforceHttpsInProduction();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
