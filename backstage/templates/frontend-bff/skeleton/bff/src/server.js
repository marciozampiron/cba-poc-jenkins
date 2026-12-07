import express from 'express';

const app = express();

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/hello', (_req, res) =>
  res.json({ message: 'Frontend conectado ao BFF com sucesso 🚀' }),
);

const server = app.listen(process.env.PORT || 3001, '0.0.0.0');

// Como PID 1 no container, o node ignora SIGTERM se nao houver handler, e o
// Kubernetes/Docker so mata o processo apos o timeout (10-30s por rollout).
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
