import express from 'express';
import { log } from './motivacao.js';

// Separado do server.js para os testes subirem o app sem abrir a porta fixa.
export const app = express();

// Uma linha de log por requisicao, com uma frase de motivacao. O /health fica
// de fora: o Kubernetes chama a cada poucos segundos e afogaria o resto.
app.use((req, res, next) => {
  const inicio = process.hrtime.bigint();
  res.on('finish', () => {
    if (req.path === '/health') return;
    const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
    log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`, {
      comFrase: true,
    });
  });
  next();
});

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.get('/api/hello', (_req, res) =>
  res.json({ message: 'Frontend conectado ao BFF de ${{ values.name }} 🚀' }),
);
