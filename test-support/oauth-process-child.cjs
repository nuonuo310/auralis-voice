'use strict';
const { createConfiguredServer } = require('../src/server');
const { createPostgresOAuthStore } = require('../src/oauth-store');

(async () => {
  if (process.env.AURALIS_TEST_REJECT_UNTRUSTED === '1') {
    const store = createPostgresOAuthStore({ connectionString: process.env.AURALIS_OAUTH_DATABASE_URL });
    let rejected = false;
    try { await store.forNamespace('0'.repeat(64)).hasAccess('0'.repeat(64), Date.now()); }
    catch (error) { rejected = error.code === 'OAUTH_STORAGE_UNAVAILABLE'; }
    finally { await store.close(); }
    process.send?.({ type: 'trust-check', rejected });
    process.exit(rejected ? 0 : 1);
  }
  const server = createConfiguredServer({ env: process.env });
  server.listen(0, '127.0.0.1', () => process.send?.({ type: 'ready', port: server.address().port, pid: process.pid }));
  process.on('message', (message) => {
    if (message?.type === 'calls') process.send?.({ type: 'calls', calls: require('./counting-adapter.cjs').getCalls() });
  });
})().catch(() => {
  process.send?.({ type: 'failed' });
  process.exitCode = 1;
});
