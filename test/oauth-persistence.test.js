'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { createPostgresOAuthStore, createMemoryOAuthStore } = require('../src/oauth-store');
const { createVoiceServer } = require('../src/server');
const { loadConfig } = require('../src/config');
const { CALLBACK_URL } = require('../src/oauth');
const { makePcmWav } = require('../test-support/wav');
const config = { origin: 'https://fixture.example', clientId: 'fixture-client', clientSecret: 's'.repeat(48) };
const hash = (v) => createHash('sha256').update(v).digest('hex');

// Runs real PostgreSQL SQL in-process. This is not a managed-Postgres/TLS test.
async function database() {
  const db = new PGlite();
  await db.exec(fs.readFileSync(require('node:path').join(__dirname,'../migrations/001-oauth-store.sql'),'utf8'));
  let tail = Promise.resolve();
  const lock = async () => { let release; const previous=tail; tail=new Promise((r)=>{release=r;}); await previous; return release; };
  const pool = {
    async connect() { const release=await lock(); return { query: (s,p)=>db.query(s,p), release }; },
    async query(s,p) { const release=await lock(); try { return await db.query(s,p); } finally { release(); } },
    async end() {}
  };
  return { db, pool, store: () => createPostgresOAuthStore({ pool }) };
}
async function start(store, extra = {}) {
  let calls=0;
  const server=createVoiceServer({ adapter: { provider:'minimax', async synthesize(){calls++;return {audio:makePcmWav(),mimeType:'audio/wav',durationSeconds:0.25};} }, oauthConfig: { ...config, ...extra, store } });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  return { url:'http://127.0.0.1:'+server.address().port, calls:()=>calls, async close(){server.close();server.closeAllConnections();await once(server,'close');} };
}
async function code(server, selected=config) {
  const verifier='v'.repeat(64), u=new URL('/oauth/authorize',server.url);
  const args={response_type:'code',client_id:selected.clientId,redirect_uri:CALLBACK_URL,scope:'voice:speak',resource:selected.origin+'/mcp',state:'fixture-state',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'};
  Object.entries(args).forEach(([k,v])=>u.searchParams.set(k,v));
  const r=await fetch(u,{redirect:'manual'});assert.equal(r.status,302);
  return { code:new URL(r.headers.get('location')).searchParams.get('code'), verifier };
}
async function token(server, fields, selected=config) {
  const r=await fetch(server.url+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:selected.clientId,client_secret:selected.clientSecret,...fields})});
  return {status:r.status,body:await r.json()};
}
const exchange=(server,c)=>token(server,{grant_type:'authorization_code',code:c.code,redirect_uri:CALLBACK_URL,code_verifier:c.verifier});
const refresh=(server,t)=>token(server,{grant_type:'refresh_token',refresh_token:t});
async function rpc(server, access, method='tools/list', params={}) {
  const r=await fetch(server.url+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+access,Accept:'application/json, text/event-stream','content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  return {status:r.status,body:await r.json()};
}

test('Postgres-backed OAuth survives application runtime replacement; code/refresh single use and no plaintext storage', async()=>{
  const d=await database(); let first,second;
  try {
    first=await start(d.store()); const c=await code(first);
    await first.close(); first=null;
    second=await start(d.store());
    const issued=await exchange(second,c); assert.equal(issued.status,200);
    assert.equal((await exchange(second,c)).body.error,'invalid_grant');
    assert.equal((await rpc(second,issued.body.access_token)).status,200);
    await second.close(); second=await start(d.store());
    assert.equal((await rpc(second,issued.body.access_token)).status,200);
    const results=await Promise.all([refresh(second,issued.body.refresh_token),refresh(second,issued.body.refresh_token)]);
    assert.deepEqual(results.map(x=>x.status).sort(),[200,400]);
    const next=results.find(x=>x.status===200).body;
    assert.equal((await rpc(second,next.access_token)).status,200);
    const rows=JSON.stringify((await d.db.query('SELECT * FROM auralis_oauth_credentials_v1')).rows);
    for(const secret of [c.code,config.clientSecret,issued.body.access_token,issued.body.refresh_token,next.access_token,next.refresh_token]) assert.equal(rows.includes(secret),false);
    assert.equal(second.calls(),0);
  } finally {if(first)await first.close();if(second)await second.close();await d.db.close();}
});

test('namespace binds origin, client, redirect and secret; expiries and changed credentials remain closed', async()=>{
  const d=await database();let a,b;
  try {
    let clock=Date.now();a=await start(d.store(),{now:()=>clock});const issued=await exchange(a,await code(a));
    for (const changed of [{origin:'https://other.example'}, {clientId:'other-client'}, {redirectUri:'https://chatgpt.com/connector/oauth/fixture'}, {clientSecret:'z'.repeat(48)}]) {
      b=await start(d.store(),changed);
      assert.equal((await rpc(b,issued.body.access_token)).status,401);
      await b.close(); b=null;
    }
    b=await start(d.store(),{clientSecret:'z'.repeat(48)});
    const invalid=await token(b,{grant_type:'refresh_token',refresh_token:issued.body.refresh_token},{...config,clientSecret:'z'.repeat(48)});assert.equal(invalid.body.error,'invalid_grant');
    clock+=60*60*1000;assert.equal((await rpc(a,issued.body.access_token)).status,401);
    const fresh=await refresh(a,issued.body.refresh_token);assert.equal(fresh.status,200);
    clock+=30*24*60*60*1000;assert.equal((await refresh(a,fresh.body.refresh_token)).body.error,'invalid_grant');
  } finally {if(a)await a.close();if(b)await b.close();await d.db.close();}
});

test('database outage blocks MCP and OAuth without memory fallback, secret errors, or provider calls',async()=>{
  const d=await database();let a,b;
  try {
    a=await start(d.store());const issued=await exchange(a,await code(a));
    const secret='postgres://private:secret@private.invalid/db';
    const broken=createPostgresOAuthStore({pool:{async query(){throw Error(secret)},async connect(){throw Error(secret)},async end(){}}});
    b=await start(broken);
    const failed=await rpc(b,issued.body.access_token,'tools/call',{name:'speak_with_auralis',arguments:{text:'fixture'}});
    assert.equal(failed.status,503);assert.equal(failed.body.error,'temporarily_unavailable');assert.equal(b.calls(),0);
    const failedRefresh=await refresh(b,issued.body.refresh_token);assert.equal(failedRefresh.status,503);assert.equal(JSON.stringify(failedRefresh).includes(secret),false);
  } finally {if(a)await a.close();if(b)await b.close();await d.db.close();}
});

test('code limits, consumed and expired codes, and failed pair insert roll back in SQL',async()=>{
  const d=await database();
  try {
    const store=d.store().forNamespace('a'.repeat(64));
    assert.equal(await store.putCode(hash('one'),'challenge',1000,0,1),true);
    assert.equal(await store.putCode(hash('two'),'challenge',1000,0,1),false);
    assert.equal((await store.takeCode(hash('one'),1)).challenge,'challenge');
    assert.equal(await store.takeCode(hash('one'),1),null);
    await store.putCode(hash('old'),'challenge',5,0,1);assert.equal(await store.takeCode(hash('old'),5),null);
    const pair={accessDigest:hash('access'),accessExpires:1000,refreshDigest:hash('refresh'),refreshExpires:2000};
    await store.issuePair(pair,0);
    await assert.rejects(store.rotateRefresh(pair.refreshDigest,pair,1),{code:'OAUTH_STORAGE_UNAVAILABLE'});
    const next={...pair,accessDigest:hash('new-access'),refreshDigest:hash('new-refresh')};
    assert.equal(await store.rotateRefresh(pair.refreshDigest,next,1),true);
    assert.equal(await store.rotateRefresh(pair.refreshDigest,next,1),false);
  } finally {await d.db.close();}
});

test('default memory storage remains ephemeral, external storage needs an explicit configured choice',async()=>{
  const env={MINIMAX_API_KEY:'fixture',MINIMAX_VOICE_ID:'fixture',MINIMAX_MODEL:'fixture'};
  assert.equal(loadConfig(env).oauthStore.type,'memory');
  assert.throws(()=>loadConfig({...env,AURALIS_OAUTH_DATABASE_URL:'postgres://secret@fixture/db'}),/AURALIS_OAUTH_STORE/);
  assert.throws(()=>loadConfig({...env,AURALIS_OAUTH_STORE:'postgres',AURALIS_OAUTH_DATABASE_URL:'postgres://secret@fixture/db'}),/requires OAuth/);
  let a,b;
  try {a=await start(createMemoryOAuthStore());const issued=await exchange(a,await code(a));b=await start(createMemoryOAuthStore());assert.equal((await rpc(b,issued.body.access_token)).status,401);}
  finally{if(a)await a.close();if(b)await b.close();}
});

test('after app replacement six sequential fake syntheses work and seventh remains protected',async()=>{
  const d=await database();let a,b;
  try {
    a=await start(d.store());const issued=await exchange(a,await code(a));
    await a.close();a=null;b=await start(d.store());
    const params={name:'speak_with_auralis',arguments:{text:'fixture'}};
    for(let i=0;i<6;i++) {
      const r=await rpc(b,issued.body.access_token,'tools/call',params);
      assert.equal(r.status,200);assert.notEqual(r.body.result.isError,true);
      assert.equal(r.body.result.structuredContent.status,'audio_ready');
    }
    assert.equal(b.calls(),6);
    const seventh=await rpc(b,issued.body.access_token,'tools/call',params);
    assert.equal(seventh.body.result.isError,true);assert.equal(b.calls(),6);
  } finally {if(a)await a.close();if(b)await b.close();await d.db.close();}
});
