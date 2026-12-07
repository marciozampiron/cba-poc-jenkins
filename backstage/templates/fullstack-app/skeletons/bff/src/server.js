import { app } from './app.js';
import { log } from './motivacao.js';

const port = Number(process.env.PORT || 3001);
const server = app.listen(port, '0.0.0.0', () => {
  log(`BFF de ${{ values.name }} no ar, ouvindo na porta ${port}`);
  log('Criado pelo golden path: repositório, esteira e deploy sem ticket.', {
    comFrase: true,
  });
});

// Mesmo sem trafego o log continua vivo: uma frase a cada N segundos
// (MOTIVACAO_INTERVALO_S; 0 desliga). unref() nao segura o processo aberto.
const intervalo = Number(process.env.MOTIVACAO_INTERVALO_S ?? 30);
if (intervalo > 0) {
  setInterval(() => log('Tudo certo por aqui.', { comFrase: true }), intervalo * 1000).unref();
}

// Como PID 1 no container, o node ignora SIGTERM se nao houver handler, e o
// Kubernetes so mata o processo apos o timeout, atrasando cada rollout.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    log(`Recebido ${signal}, encerrando com elegância. Até a próxima versão! 👋`);
    server.close(() => process.exit(0));
  });
}
