'use strict';

class OAuthStorageError extends Error {
  constructor() { super('OAuth storage is unavailable.'); this.code = 'OAUTH_STORAGE_UNAVAILABLE'; }
}

function createMemoryOAuthStore() {
  const namespaces = new Map();
  return {
    forNamespace(namespace) {
      if (!namespaces.has(namespace)) namespaces.set(namespace, new Map());
      const rows = namespaces.get(namespace);
      const key = (kind, digest) => `${kind}:${digest}`;
      const prune = (now) => { for (const [k, row] of rows) if (row.expiresAt <= now) rows.delete(k); };
      const pair = (tokens) => {
        rows.set(key('access', tokens.accessDigest), { expiresAt: tokens.accessExpires });
        rows.set(key('refresh', tokens.refreshDigest), { expiresAt: tokens.refreshExpires });
      };
      return {
        putCode(digest, challenge, expiresAt, now, limit) {
          prune(now);
          if ([...rows.keys()].filter((k) => k.startsWith('code:')).length >= limit) return false;
          rows.set(key('code', digest), { challenge, expiresAt }); return true;
        },
        takeCode(digest, now) {
          const k = key('code', digest), row = rows.get(k); rows.delete(k);
          return row && row.expiresAt > now ? row : null;
        },
        issuePair(tokens, now) { prune(now); pair(tokens); },
        hasAccess(digest, now) {
          const k = key('access', digest), row = rows.get(k);
          if (row && row.expiresAt > now) return true;
          rows.delete(k); return false;
        },
        rotateRefresh(digest, tokens, now) {
          const k = key('refresh', digest), row = rows.get(k); rows.delete(k);
          if (!row || row.expiresAt <= now) return false;
          prune(now); pair(tokens); return true;
        }
      };
    }
  };
}

function createPostgresOAuthStore({ connectionString, pool: suppliedPool } = {}) {
  let pool = suppliedPool;
  if (!pool) {
    let url;
    try {
      url = new URL(connectionString);
      if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) throw new Error();
      if (url.hash) throw new Error();
      // TLS policy is explicit and cannot be weakened by a connection-string parameter.
      for (const name of [...url.searchParams.keys()]) if (/^ssl/i.test(name)) url.searchParams.delete(name);
    } catch { throw new TypeError('AURALIS_OAUTH_DATABASE_URL must be a PostgreSQL connection URL.'); }
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: url.toString(), ssl: { rejectUnauthorized: true },
      max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000,
      statement_timeout: 5000, query_timeout: 7000, allowExitOnIdle: true });
    pool.on('error', () => {}); // Request paths return a fixed error; never log connection strings.
  }
  async function transaction(task) {
    let client;
    let failed = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const value = await task(client);
      await client.query('COMMIT'); return value;
    } catch {
      failed = true;
      if (client) { try { await client.query('ROLLBACK'); } catch {} }
      throw new OAuthStorageError();
    } finally { client?.release(failed); }
  }
  return {
    close: () => pool.end(),
    forNamespace(namespace) {
      const insertPair = async (client, tokens) => {
        await client.query(`INSERT INTO auralis_oauth_credentials_v1
          (namespace,kind,digest,expires_at,challenge) VALUES
          ($1,'access',$2,$3,NULL),($1,'refresh',$4,$5,NULL)`,
        [namespace,tokens.accessDigest,tokens.accessExpires,tokens.refreshDigest,tokens.refreshExpires]);
      };
      const prune = (client, now) => client.query(
        'DELETE FROM auralis_oauth_credentials_v1 WHERE namespace=$1 AND expires_at <= $2', [namespace,now]);
      return {
        putCode(digest, challenge, expiresAt, now, limit) {
          return transaction(async (c) => {
            await prune(c, now);
            const count = await c.query("SELECT count(*) AS count FROM auralis_oauth_credentials_v1 WHERE namespace=$1 AND kind='code'", [namespace]);
            if (Number(count.rows[0].count) >= limit) return false;
            await c.query("INSERT INTO auralis_oauth_credentials_v1 (namespace,kind,digest,expires_at,challenge) VALUES ($1,'code',$2,$3,$4)", [namespace,digest,expiresAt,challenge]);
            return true;
          });
        },
        takeCode(digest, now) {
          return transaction(async (c) => {
            const r = await c.query("DELETE FROM auralis_oauth_credentials_v1 WHERE namespace=$1 AND kind='code' AND digest=$2 RETURNING expires_at,challenge", [namespace,digest]);
            const row = r.rows[0];
            return row && Number(row.expires_at) > now ? { expiresAt: Number(row.expires_at), challenge: row.challenge } : null;
          });
        },
        issuePair(tokens, now) { return transaction(async (c) => { await prune(c, now); await insertPair(c, tokens); }); },
        async hasAccess(digest, now) {
          try {
            const r = await pool.query("SELECT 1 FROM auralis_oauth_credentials_v1 WHERE namespace=$1 AND kind='access' AND digest=$2 AND expires_at > $3", [namespace,digest,now]);
            return r.rows.length === 1;
          } catch { throw new OAuthStorageError(); }
        },
        rotateRefresh(digest, tokens, now) {
          return transaction(async (c) => {
            const r = await c.query("DELETE FROM auralis_oauth_credentials_v1 WHERE namespace=$1 AND kind='refresh' AND digest=$2 RETURNING expires_at", [namespace,digest]);
            if (!r.rows[0] || Number(r.rows[0].expires_at) <= now) return false;
            await prune(c, now); await insertPair(c, tokens); return true;
          });
        }
      };
    }
  };
}
module.exports = { createMemoryOAuthStore, createPostgresOAuthStore, OAuthStorageError };
