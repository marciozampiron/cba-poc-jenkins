import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';

async function get(path) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('GET /health responde ok', async () => {
  const { status, body } = await get('/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok' });
});

test('GET /api/hello responde a mensagem do frontend', async () => {
  const { status, body } = await get('/api/hello');
  assert.equal(status, 200);
  assert.match(body.message, /BFF/);
});

test('cada requisicao gera uma linha de log com frase de motivacao', async () => {
  const linhas = [];
  const original = console.log;
  console.log = (linha) => linhas.push(linha);
  try {
    await get('/api/hello');
    await get('/health');
  } finally {
    console.log = original;
  }
  assert.equal(linhas.length, 1, 'o /health nao deve gerar log');
  assert.match(linhas[0], /GET \/api\/hello 200 [\d.]+ms \| \S/);
});

test('ha frases de motivacao para os logs', async () => {
  const { frases, motivacao } = await import('../src/motivacao.js');
  assert.ok(frases.length >= 5);
  assert.ok(frases.includes(motivacao()));
});
