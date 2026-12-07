import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { APP_DESCRIPTION, APP_NAME } from './config.js';
import './style.css';

function App() {
  const [message, setMessage] = useState('Carregando...');

  useEffect(() => {
    fetch('/api/hello')
      .then((res) => res.json())
      .then((body) => setMessage(body.message))
      .catch(() => setMessage('BFF indisponivel'));
  }, []);

  return (
    <main>
      <span>PLATFORM POC</span>
      <h1>{APP_NAME}</h1>
      <p>{APP_DESCRIPTION}</p>
      <section>{message}</section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
