import 'temporal-polyfill/global'; // TC6: FullCalendar가 요구한다. 가장 먼저 불러온다
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
