import '@/nimi/inject-bootstrap';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { initNimiShellForNativeRenderer } from '@/nimi/shell-bootstrap';
import { App } from './App';
import './styles.css';

initNimiShellForNativeRenderer();

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
