'use strict';

// Explicit integration command, excluded from the default/offline test suite.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { randomBytes, createHash } = require('node:crypto');
const { Pool } = require('pg');
const { createPostgresOAuthStore } = require('../src/oauth-store');
const root = path.resolve(__dirname, '..');
const clientId = 'fixture-' + randomBytes(8).toString('hex');
const clientSecret = randomBytes(32).toString('hex');
const origin = 'https://fixture.example';
const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
const namespace = createHash('sha256').update(JSON.stringify([origin, clientId, redirect, clientSecret])).digest('hex');
const active = new Set();

async function start(databaseUrl, untrusted = false) {
  const env = {
    PATH: process.env.PATH,
    AURALIS_PROVIDER: 'custom',
    AURALIS_CUSTOM_ADAPTER_PATH: path.join(root, 'test-support/counting-adapter.cjs'),
    AURALIS_PUBLIC_ORIGIN: origin,
    AURALIS_OAUTH_CLIENT_ID: clientId,
    AURALIS_OAUTH_CLIENT_SECRET: clientSecret,
    AURALIS_OAUTH_STORE: 'postgres',
    AURALIS_OAUTH_DATABASE_URL: databaseUrl,
    AURALIS_TEST_REJECT_UNTRUSTED: untrusted ? '1' : '0'
  };
  if (!untrusted && process.env.NODE_EXTRA_CA_CERTS) env.NODE_EXTRA_CA_CERTS = process.env.NODE_EXTRA_CA_CERTS;
  const child = fork(path.join(root, 'test-support/oauth-process-child.cjs'), [], {
    env, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  active.add(child);
  child.once('exit', () => active.delete(child));
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('fixture process startup timeout')); }, 12000);
    child.once('message', (m) => { clearTimeout(timer); resolve(m); });
    child.once('error', () => { clearTimeout(timer); reject(new Error('fixture child failed')); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('fixture child exited before ready')); });
  });
  return { child, ...ready, url: ready.port ? `http://127.0.0.1:${ready.port}` : null };
}
async function kill(app) {
  if (app?.child.exitCode === null && app.child.signalCode === null) {
    const exited = once(app.child, 'exit'); app.child.kill('SIGKILL'); await exited;
  }
}
async function calls(app) {
  const reply = once(app.child, 'message'); app.child.send({ type: 'calls' });
  const [message] = await reply; assert.equal(message.type, 'calls'); return message.calls;
}
async function code(app) {
  const verifier = 'v'.repeat(64), url = new URL('/oauth/authorize', app.url);
  Object.entries({ response_type:'code', client_id:clientId, redirect_uri:redirect, scope:'voice:speak',
    resource:origin+'/mcp', state:'fixture', code_challenge:createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method:'S256' }).forEach(([k,v]) => url.searchParams.set(k,v));
  const r = await fetch(url, { redirect:'manual' }); assert.equal(r.status,302);
  return { code:new URL(r.headers.get('location')).searchParams.get('code'), verifier };
}
async function token(app, fields) {
  const r=await fetch(app.url+'/oauth/token', { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({ client_id:clientId, client_secret:clientSecret, ...fields }) });
  return {status:r.status, body:await r.json()};
}
const exchange=(app,c)=>token(app,{grant_type:'authorization_code', code:c.code, redirect_uri:redirect, code_verifier:c.verifier});
const refresh=(app,t)=>token(app,{grant_type:'refresh_token', refresh_token:t});
async function rpc(app, access, method='tools/list', params={}) {
  const r=await fetch(app.url+'/mcp', { method:'POST', headers:{ Authorization:'Bearer '+access,
    Accept:'application/json, text/event-stream','content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}) });
  return {status:r.status,body:await r.json()};
}

async function forcedRefreshRace(admin, connectionString) {
  const appName = 'auralis-race-' + clientId;
  const pool = new Pool({ connectionString, ssl: { rejectUnauthorized: true }, max: 2, application_name: appName });
  const warmed = await Promise.all([pool.connect(), pool.connect()]);
  warmed.forEach((client) => client.release());
  let arrived = 0, open, lockObserved = false;
  const barrier = new Promise((resolve) => { open = resolve; });
  const wrapped = {
    query: (...args) => pool.query(...args),
    end: () => pool.end(),
    async connect() {
      const client = await pool.connect();
      return {
        release: (failed) => client.release(failed),
        async query(sql, params) {
          if (sql.includes("kind='refresh' AND digest=$2 RETURNING")) {
            arrived += 1;
            if (arrived === 2) open();
            await barrier;
            const result = await client.query(sql, params);
            if (result.rows.length) {
              // Keep the winning transaction's row lock while the other client waits.
              await client.query('SELECT pg_sleep(0.1)');
              const blocked = await admin.query("SELECT count(*) AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'", [appName]);
              lockObserved = Number(blocked.rows[0].n) > 0;
            }
            return result;
          }
          return client.query(sql, params);
        }
      };
    }
  };
  const store = createPostgresOAuthStore({ pool: wrapped });
  const ns = createHash('sha256').update(clientId+'race').digest('hex');
  const bound = store.forNamespace(ns), now = Date.now();
  const pair = (tag) => ({accessDigest:createHash('sha256').update(tag+'access').digest('hex'),
    refreshDigest:createHash('sha256').update(tag+'refresh').digest('hex'),accessExpires:now+60000,refreshExpires:now+120000});
  const old = pair('old'), candidates = [pair('one'), pair('two')];
  try {
    await bound.issuePair(old, now);
    const race = await Promise.allSettled(candidates.map((next) => bound.rotateRefresh(old.refreshDigest, next, now)));
    assert.equal(lockObserved, true);
    assert.equal(race.filter((r) => r.status==='fulfilled' && r.value===true).length, 1);
    assert.equal(race.filter((r) => r.status==='rejected' && r.reason.code==='OAUTH_STORAGE_UNAVAILABLE').length, 1);
    const accepted = await Promise.all(candidates.map((next) => bound.hasAccess(next.accessDigest, now)));
    assert.equal(accepted.filter(Boolean).length,1);
    return { lockObserved, successes:1, serializationFailureClosed:true, replacementPairs:1 };
  } finally {
    await admin.query('DELETE FROM auralis_oauth_credentials_v1 WHERE namespace=$1',[ns]);
    await store.close();
  }
}

(async()=>{
  const raw=process.env.AURALIS_TEST_DATABASE_URL;
  if(process.env.AURALIS_TEST_DISPOSABLE_DATABASE!=='1' || !raw) throw new Error('Explicit disposable test database configuration is required.');
  const url=new URL(raw);
  if(!/^\/auralis_test_[A-Za-z0-9_]+$/.test(url.pathname)) throw new Error('Use a dedicated database named auralis_test_*.');
  for(const name of [...url.searchParams.keys()]) if(/^ssl/i.test(name)) url.searchParams.delete(name);
  const connectionString=url.toString();
  const admin=new Pool({connectionString,ssl:{rejectUnauthorized:true},max:2,connectionTimeoutMillis:5000,allowExitOnIdle:true});
  let renamed=false;
  try {
    await admin.query(fs.readFileSync(path.join(root,'migrations/001-oauth-store.sql'),'utf8'));
    const tls=await admin.query('SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()');
    assert.equal(tls.rows[0].ssl,true);
    const version=(await admin.query('SHOW server_version')).rows[0].server_version;
    if(process.env.NODE_EXTRA_CA_CERTS) {
      const insecure = new URL(connectionString); insecure.searchParams.set('sslmode','disable');
      const rejected=await start(insecure.toString(),true);assert.equal(rejected.rejected,true);
    }
    const forcedRace = await forcedRefreshRace(admin, connectionString);
    const first=await start(connectionString);assert.equal(first.type,'ready');
    const pending=await code(first);
    await kill(first);
    const second=await start(connectionString);assert.notEqual(first.pid,second.pid);
    const issued=await exchange(second,pending);assert.equal(issued.status,200);
    assert.equal((await exchange(second,pending)).body.error,'invalid_grant');
    await kill(second);
    const third=await start(connectionString);assert.notEqual(second.pid,third.pid);
    assert.equal((await rpc(third,issued.body.access_token)).status,200);
    const race=await Promise.all([refresh(third,issued.body.refresh_token),refresh(third,issued.body.refresh_token)]);
    assert.equal(race.filter(x=>x.status===200).length,1);
    assert.ok(race.every(x=>[200,400,503].includes(x.status)));
    const rotated=race.find(x=>x.status===200).body;
    assert.equal((await rpc(third,rotated.access_token)).status,200);
    const params={name:'speak_with_auralis',arguments:{text:'fixture'}};
    for(let i=0;i<6;i++) {
      const r=await rpc(third,rotated.access_token,'tools/call',params);
      assert.equal(r.status,200);assert.equal(r.body.result.structuredContent.status,'audio_ready');
    }
    assert.equal(await calls(third),6);
    const seventh=await rpc(third,rotated.access_token,'tools/call',params);
    assert.equal(seventh.body.result.structuredContent.code,'RATE_LIMITED');
    assert.equal(await calls(third),6);
    const rows=JSON.stringify((await admin.query('SELECT * FROM auralis_oauth_credentials_v1 WHERE namespace=$1',[namespace])).rows);
    for(const secret of [pending.code,clientSecret,issued.body.access_token,issued.body.refresh_token,rotated.access_token,rotated.refresh_token]) assert.equal(rows.includes(secret),false);
    await admin.query('ALTER TABLE auralis_oauth_credentials_v1 RENAME TO auralis_oauth_credentials_fixture_unavailable');renamed=true;
    const unavailable=await rpc(third,rotated.access_token,'tools/call',params);
    assert.equal(unavailable.status,503);assert.deepEqual(unavailable.body,{error:'temporarily_unavailable'});
    assert.equal(await calls(third),6);
    await admin.query('ALTER TABLE auralis_oauth_credentials_fixture_unavailable RENAME TO auralis_oauth_credentials_v1');renamed=false;
    assert.equal((await rpc(third,rotated.access_token)).status,200);
    await kill(third);
    console.log(JSON.stringify({status:'pass',database:'PostgreSQL '+version,tls:true,appProcessesReplaced:2,
      accessSurvivedProcessExit:true,authorizationCodeSurvivedProcessExit:true,refreshRaceStatuses:race.map(x=>x.status),forcedRefreshRace:forcedRace,
      sequentialFakeSyntheses:6,seventhBlocked:true,storageFailureStatus:503,plaintextCredentialsStored:false,
      realProviderCalls:0,externalVoiceRequests:0,renderRestartTested:false}));
  } finally {
    for(const child of [...active]) await kill({child});
    if(renamed) await admin.query('ALTER TABLE auralis_oauth_credentials_fixture_unavailable RENAME TO auralis_oauth_credentials_v1');
    await admin.query('DELETE FROM auralis_oauth_credentials_v1 WHERE namespace=$1',[namespace]);
    await admin.end();
  }
})().catch((error)=>{ console.error(JSON.stringify({status:'failed',name:error.name,code:error.code,assertion:error.code==='ERR_ASSERTION'?error.message:undefined,location:error.stack?.split('\n').find((line)=>line.includes('verify-postgres.cjs:'))?.trim()})); process.exitCode=1; });
