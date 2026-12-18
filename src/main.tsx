import React from 'react';
import ReactDOM from 'react-dom/client';
import './presentation/styles/tokens.css';
import './presentation/styles/base.css';
import './presentation/styles/app.css';
import { App } from './presentation/App';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Elemen #root tidak ditemukan di index.html.');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
