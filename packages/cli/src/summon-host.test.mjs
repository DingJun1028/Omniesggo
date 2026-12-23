import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSummonHost, summonEnv } from './summon-host.mjs';

test('explicit --host wins over VPS_HOST env', () => {
  assert.equal(resolveSummonHost('explicit.example', { VPS_HOST: 'env.example' }), 'explicit.example');
  const env = summonEnv({ VPS_HOST: 'env.example' }, { soul: 's', key: 'k', host: 'explicit.example', port: 8042 });
  assert.equal(env.OA_HOST, 'explicit.example');
});

test('environment-only host is delegated as OA_HOST', () => {
  assert.equal(resolveSummonHost(undefined, { VPS_HOST: 'env.example' }), 'env.example');
  const env = summonEnv({ VPS_HOST: 'env.example' }, { soul: 's', key: 'k', host: undefined, port: 8042 });
  assert.equal(env.OA_HOST, 'env.example');
});

test('unset host resolves to empty OA_HOST', () => {
  assert.equal(resolveSummonHost(undefined, {}), '');
  const env = summonEnv({}, { soul: 's', key: 'k', host: undefined, port: 8042 });
  assert.equal(env.OA_HOST, '');
});
