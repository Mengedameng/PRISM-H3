import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { authorizeIntegrationRequest } from '../lib/integration-auth.ts';

test('integration routes require the per-launch bearer token', () => {
  const previous = process.env.PRISM_H3_INTEGRATION_TOKEN;
  try {
    delete process.env.PRISM_H3_INTEGRATION_TOKEN;
    assert.equal(authorizeIntegrationRequest(new Request('http://127.0.0.1/integration'))?.status, 503);
    process.env.PRISM_H3_INTEGRATION_TOKEN = 'local-test-token';
    assert.equal(authorizeIntegrationRequest(new Request('http://127.0.0.1/integration'))?.status, 401);
    assert.equal(authorizeIntegrationRequest(new Request('http://127.0.0.1/integration', { headers: { authorization: 'Bearer wrong' } }))?.status, 401);
    assert.equal(authorizeIntegrationRequest(new Request('http://127.0.0.1/integration', { headers: { authorization: 'Bearer local-test-token' } })), null);
  } finally {
    if (previous === undefined) delete process.env.PRISM_H3_INTEGRATION_TOKEN;
    else process.env.PRISM_H3_INTEGRATION_TOKEN = previous;
  }
});

test('desktop runtime publishes and removes one scoped integration discovery file', () => {
  const source = readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  assert.match(source, /integration-bridge\.json/);
  assert.match(source, /PRISM_H3_INTEGRATION_TOKEN/);
  assert.match(source, /writeIntegrationDiscovery\(\)/);
  assert.match(source, /removeIntegrationDiscovery\(\)/);
  assert.match(source, /current\?\.pid === process\.pid && current\?\.token === integrationToken/);
  assert.match(source, /timingSafeEqual\(actual, expected\)/);
  assert.match(source, /startIntegrationProxy\(\)/);
  assert.match(source, /\["\/api\/integration\/v1\/generate", "\/api\/generate"\]/);
  assert.match(source, /baseUrl: integrationOrigin/);
});
