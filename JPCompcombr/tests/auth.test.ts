import test from 'node:test';
import assert from 'node:assert';
import * as http from 'http';
import { AddressInfo } from 'net';
import { createAuthHeaders } from '../auth';
import { reviewFile } from '../review';

// Servidor local que faz o papel do Entra ID (/tenant/...) e do Foundry (/foundry)
async function runReviews(expiresIn: number, tokenStatus = 200) {
  const received: (string | undefined)[] = [];
  const tokenRequests: URLSearchParams[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/tenant/oauth2/v2.0/token') {
        tokenRequests.push(new URLSearchParams(body));
        res.statusCode = tokenStatus;
        res.end(JSON.stringify(tokenStatus === 200
          ? { access_token: `t${tokenRequests.length}`, expires_in: expiresIn }
          : { error: 'invalid_client' }));
      } else {
        received.push(req.headers.authorization);
        res.end(JSON.stringify({ output: [] }));
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const agent = new http.Agent();
  const headers = createAuthHeaders(undefined, false, 'tenant', 'client', 's&=+', url);
  const results: string[] = [];
  try {
    for (const file of ['a.ts', 'b.ts']) {
      results.push(await reviewFile('diff', file, agent, headers, `${url}/foundry`, '100', '1', '', [], 'm', true, 'agente', '1'));
    }
  } finally {
    agent.destroy();
    server.close();
  }
  return { received, tokenRequests, results };
}

test('createAuthHeaders - mantém api-key e Bearer fixos quando só api_key é informado', async () => {
  assert.deepStrictEqual(await createAuthHeaders('k', false, undefined, undefined, undefined)(), { 'api-key': 'k' });
  assert.deepStrictEqual(await createAuthHeaders('k', true, undefined, undefined, undefined)(), { Authorization: 'Bearer k' });
});

test('createAuthHeaders - rejeita credenciais ausentes ou incompletas', () => {
  assert.throws(() => createAuthHeaders(undefined, true, undefined, undefined, undefined), /Informe api_key/);
  assert.throws(() => createAuthHeaders('k', true, 'tenant', undefined, 'secret'), /juntos/);
});

test('reviewFile - reaproveita o token enquanto ele é válido', async () => {
  const { received, tokenRequests } = await runReviews(3600);
  assert.deepStrictEqual(received, ['Bearer t1', 'Bearer t1']);
  assert.deepStrictEqual(Object.fromEntries(tokenRequests[0]), {
    grant_type: 'client_credentials',
    client_id: 'client',
    client_secret: 's&=+',
    scope: 'https://ai.azure.com/.default'
  });
});

test('reviewFile - renova o token perto da expiração', async () => {
  const { received } = await runReviews(60);
  assert.deepStrictEqual(received, ['Bearer t1', 'Bearer t2']);
});

test('reviewFile - não chama o Foundry quando o Entra ID recusa a credencial', async () => {
  const { received, results } = await runReviews(3600, 401);
  assert.deepStrictEqual(received, []);
  assert.ok(results.every(r => r.startsWith('Erro')));
});
