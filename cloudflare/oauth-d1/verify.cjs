'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { Miniflare } = require('miniflare');
const { loadConfig } = require('../../src/config');
const { CALLBACK_URL } = require('../../src/oauth');
const { createD1OAuthStore } = require('../../src/oauth-d1-store');
const { createConfiguredServer } = require('../../src/server');

const workerOrigin = 'https://auralis-d1-fixture.invalid';
const secret = 'a'.repeat(64);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const config = {
  MINIMAX_API_KEY: 'fixture-key',
  MINIMAX_VOICE_ID: 'fixture-voice',
  MINIMAX_MODEL: 'fixture-model',
  AURALIS_PUBLIC_ORIGIN: 'https://auralis-app-fixture.invalid',
  AURALIS_OAUTH_CLIENT_ID: 'fixture-client',
  AURALIS_OAUTH_CLIENT_SECRET: 'fixture-secret-'.repeat(4),
  AURALIS_OAUTH_STORE: 'd1',
  AURALIS_OAUTH_D1_ORIGIN: workerOrigin,
  AURALIS_OAUTH_D1_SECRET: secret
};
const tone = { name: 'auralis_ios_tone_check', arguments: {} };

async function authorize(url) {
  const verifier = 'v'.repeat(64);
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: config.AURALIS_OAUTH_CLIENT_ID,
    redirect_uri: CALLBACK_URL,
    scope: 'voice:speak',
    resource: config.AURALIS_PUBLIC_ORIGIN + '/mcp',
    state: 'fixture-state',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  });
  const response = await fetch(url + '/oauth/authorize?' + query, { redirect: 'manual' });
  assert.equal(response.status, 302);
  return {
    grant_type: 'authorization_code',
    redirect_uri: CALLBACK_URL,
    code: new URL(response.headers.get('location')).searchParams.get('code'),
    code_verifier: verifier
  };
}

async function token(url, grant) {
  const response = await fetch(url + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.AURALIS_OAUTH_CLIENT_ID,
      client_secret: config.AURALIS_OAUTH_CLIENT_SECRET,
      ...grant
    })
  });
  return { status: response.status, body: await response.json() };
}

async function rpc(url, access, params) {
  const response = await fetch(url + '/mcp', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + access,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1,
      method: params ? 'tools/call' : 'tools/list',
      params: params || {}
    })
  });
  return { status: response.status, body: await response.json() };
}

async function expectTone(url, access) {
  const { status, body } = await rpc(url, access, tone);
  assert.equal(status, 200);
  assert.equal(body.result.structuredContent.diagnostic, 'auralis-ios-tone-v1');
  assert.equal(body.result.isError, undefined);
}

test('D1 requires an explicit HTTPS Worker origin and a separate shared key', () => {
  assert.equal(loadConfig(config).oauthStore.type, 'd1');
  assert.throws(() => loadConfig({ ...config, AURALIS_OAUTH_D1_ORIGIN: 'http://fixture.invalid' }), /HTTPS origin/);
  assert.throws(() => loadConfig({ ...config, AURALIS_OAUTH_D1_ORIGIN: workerOrigin + '/wrong' }), /HTTPS origin/);
  assert.throws(() => loadConfig({ ...config, AURALIS_OAUTH_D1_SECRET: 'short' }), /hexadecimal/);
  assert.throws(() => loadConfig({ ...config, AURALIS_OAUTH_DATABASE_URL: 'postgres://fixture.invalid/db' }), /postgres/);
  assert.throws(() => loadConfig({ ...config, AURALIS_OAUTH_STORE: 'memory' }), /D1 Worker settings/);
});

test('D1 Worker, configured OAuth server, and persisted database', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'auralis-d1-'));
  const options = {
    resourcePersistencePath: directory,
    logRequests: false,
    workers: [{ config: {
      name: 'auralis-d1-fixture',
      compatibilityDate: '2026-12-01',
      manifest: {
        mainModule: 'worker.mjs',
        modules: { 'worker.mjs': { type: 'esm', contents: await readFile(join(__dirname, 'worker.mjs'), 'utf8') } }
      },
      env: {
        OAUTH_DB: { type: 'd1', id: 'auralis-d1-fixture' },
        AURALIS_OAUTH_D1_SECRET: { type: 'text', value: secret }
      }
    } }]
  };
  let worker = new Miniflare(options);
  let server;
  let providerCalls = 0;
  const fetchImpl = async (url, init) => {
    if (url.origin === workerOrigin) {
      assert.equal(init.redirect, 'error');
      return worker.dispatchFetch(url, init);
    }
    providerCalls++;
    throw new Error('Unexpected outbound provider request');
  };
  async function startApp(env = config) {
    server = createConfiguredServer({ env, fetchImpl });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  async function stopApp() {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    server = null;
  }
  t.after(async () => {
    if (server) await stopApp();
    await worker.dispose();
    await rm(directory, { recursive: true, force: true });
  });

  const migration = await readFile(join(__dirname, 'migrations/0001_oauth_store.sql'), 'utf8');
  let db = await worker.getD1Database('OAUTH_DB');
  await db.batch(migration.split(';').filter((sql) => sql.trim()).map((sql) => db.prepare(sql)));

  await t.test('Worker rejects unauthenticated, unknown, and oversized requests', async () => {
    const url = workerOrigin + '/v1/oauth-store';
    const headers = { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' };
    const request = (body, changes = {}) => worker.dispatchFetch(url, { method: 'POST', headers, body, ...changes });
    assert.equal((await request('{}', { headers: {} })).status, 401);
    assert.equal((await request('{}', { headers: { ...headers, Authorization: 'Bearer ' + 'b'.repeat(64) } })).status, 401);
    assert.equal((await request(JSON.stringify({ namespace: digest('sandbox'), now: 0, operation: 'sql' }))).status, 400);
    assert.equal((await request(' '.repeat(2049))).status, 400);
  });

  await t.test('D1 enforces the code limit, expiration, one-time consumption, and refresh rollback', async () => {
    const store = createD1OAuthStore({ origin: workerOrigin, secret, fetchImpl }).forNamespace(digest('sandbox'));
    const challenge = 'c'.repeat(43);
    const issued = await Promise.all([
      store.putCode(digest('code-a'), challenge, 10, 0, 1),
      store.putCode(digest('code-b'), challenge, 10, 0, 1)
    ]);
    assert.deepEqual([...issued].sort(), [false, true]);
    const code = digest(issued[0] ? 'code-a' : 'code-b');
    const consumed = await Promise.all([store.takeCode(code, 1), store.takeCode(code, 1)]);
    assert.deepEqual(consumed.filter(Boolean), [{ expiresAt: 10, challenge }]);
    assert.equal(await store.putCode(digest('expired'), challenge, 10, 1, 1), true);
    assert.equal(await store.takeCode(digest('expired'), 10), null);
    const pair = {
      accessDigest: digest('access'),
      accessExpires: 100,
      refreshDigest: digest('refresh'),
      refreshExpires: 200
    };
    await store.issuePair(pair, 0);
    assert.equal(await store.hasAccess(pair.accessDigest, 100), false);
    const conflictingPair = { ...pair, refreshDigest: digest('rolled-back') };
    await assert.rejects(store.rotateRefresh(pair.refreshDigest, conflictingPair, 1), { code: 'OAUTH_STORAGE_UNAVAILABLE' });
    assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM auralis_oauth_credentials_v1 WHERE digest = ?')
      .bind(conflictingPair.refreshDigest).first('count'), 0);
    const nextPair = { ...pair, accessDigest: digest('next access'), refreshDigest: digest('next refresh') };
    assert.equal(await store.rotateRefresh(pair.refreshDigest, nextPair, 1), true);
    assert.equal(await store.rotateRefresh(nextPair.refreshDigest, { ...pair, accessExpires: 300, refreshExpires: 400 }, 200), false);
  });

  let url;
  let issued;
  let next;
  await t.test('app and Worker replacement preserve OAuth and the free tone', async () => {
    url = await startApp();
    const grant = await authorize(url);
    issued = await token(url, grant);
    assert.equal(issued.status, 200);
    assert.equal((await token(url, grant)).body.error, 'invalid_grant');
    await expectTone(url, issued.body.access_token);
    await stopApp();
    await worker.dispose();
    worker = new Miniflare(options);
    db = await worker.getD1Database('OAUTH_DB');
    url = await startApp();
    await expectTone(url, issued.body.access_token);
    const grantRefresh = { grant_type: 'refresh_token', refresh_token: issued.body.refresh_token };
    const refreshed = await Promise.all([token(url, grantRefresh), token(url, grantRefresh)]);
    assert.deepEqual(refreshed.map(({ status }) => status).sort(), [200, 400]);
    next = refreshed.find(({ status }) => status === 200).body;
    await expectTone(url, next.access_token);
    const rows = JSON.stringify((await db.prepare('SELECT * FROM auralis_oauth_credentials_v1').all()).results);
    for (const sensitive of [grant.code, issued.body.access_token, issued.body.refresh_token,
      next.access_token, next.refresh_token, secret, config.AURALIS_OAUTH_CLIENT_SECRET]) {
      assert.equal(rows.includes(sensitive), false);
    }
  });

  await t.test('configuration changes isolate tokens, and DB faults fail closed', async () => {
    assert.equal(providerCalls, 0);
    await stopApp();
    url = await startApp({ ...config,
      AURALIS_OAUTH_CLIENT_SECRET: 'different-oauth-secret-'.repeat(3) });
    assert.equal((await rpc(url, next.access_token)).status, 401);
    await stopApp();
    url = await startApp();
    await db.prepare('ALTER TABLE auralis_oauth_credentials_v1 RENAME TO fixture_offline').run();
    const rejected = await rpc(url, next.access_token, {
      name: 'speak_with_auralis', arguments: { text: 'fixture' }
    });
    assert.deepEqual(rejected, { status: 503, body: { error: 'temporarily_unavailable' } });
    assert.equal(providerCalls, 0);
  });
});
