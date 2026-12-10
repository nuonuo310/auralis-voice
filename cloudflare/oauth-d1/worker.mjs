const ROUTE = '/v1/oauth-store';
const TABLE = 'auralis_oauth_credentials_v1';
const encoder = new TextEncoder();

const isHex = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isTime = (value) => Number.isSafeInteger(value) && value >= 0;

function hasFields(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
}

function validTokens(tokens, now) {
  return hasFields(tokens, ['accessDigest', 'accessExpires', 'refreshDigest', 'refreshExpires']) &&
    isHex(tokens.accessDigest) && isHex(tokens.refreshDigest) &&
    isTime(tokens.accessExpires) && tokens.accessExpires > now &&
    isTime(tokens.refreshExpires) && tokens.refreshExpires > now;
}

function validRequest(value) {
  if (!isHex(value?.namespace) || !isTime(value.now)) return false;
  const common = ['namespace', 'operation', 'now'];
  switch (value.operation) {
    case 'putCode':
      return hasFields(value, [...common, 'digest', 'challenge', 'expiresAt', 'limit']) &&
        isHex(value.digest) && typeof value.challenge === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(value.challenge) &&
        isTime(value.expiresAt) && value.expiresAt > value.now &&
        Number.isSafeInteger(value.limit) && value.limit > 0;
    case 'takeCode':
    case 'hasAccess':
      return hasFields(value, [...common, 'digest']) && isHex(value.digest);
    case 'issuePair':
      return hasFields(value, [...common, 'tokens']) && validTokens(value.tokens, value.now);
    case 'rotateRefresh':
      return hasFields(value, [...common, 'tokens', 'digest']) && isHex(value.digest) &&
        validTokens(value.tokens, value.now);
    default:
      return false;
  }
}

async function readPayload(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(2048);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function operate(db, { namespace, operation, now, digest, challenge, expiresAt, limit, tokens }) {
  const statement = (sql, ...args) => db.prepare(sql).bind(...args);
  const prune = () => statement(`DELETE FROM ${TABLE} WHERE namespace = ? AND expires_at <= ?`, namespace, now);

  switch (operation) {
    case 'putCode': {
      const [, inserted] = await db.batch([
        prune(),
        statement(`INSERT INTO ${TABLE} (namespace, kind, digest, expires_at, challenge)
          SELECT ?, 'code', ?, ?, ?
          WHERE (SELECT COUNT(*) FROM ${TABLE} WHERE namespace = ? AND kind = 'code') < ?
          RETURNING kind`, namespace, digest, expiresAt, challenge, namespace, limit)
      ]);
      return inserted.results.length === 1;
    }
    case 'takeCode': {
      const row = await statement(`DELETE FROM ${TABLE}
        WHERE namespace = ? AND kind = 'code' AND digest = ?
        RETURNING expires_at AS expiresAt, challenge`, namespace, digest).first();
      return row && row.expiresAt > now ? row : null;
    }
    case 'issuePair':
      await db.batch([
        prune(),
        statement(`INSERT INTO ${TABLE} (namespace, kind, digest, expires_at)
          VALUES (?, 'access', ?, ?), (?, 'refresh', ?, ?)`,
        namespace, tokens.accessDigest, tokens.accessExpires,
        namespace, tokens.refreshDigest, tokens.refreshExpires)
      ]);
      return true;
    case 'hasAccess':
      return (await statement(`SELECT 1 FROM ${TABLE}
        WHERE namespace = ? AND kind = 'access' AND digest = ? AND expires_at > ?`,
      namespace, digest, now).first()) !== null;
    case 'rotateRefresh': {
      // The insert and consume share one transaction. The losing request inserts zero rows.
      const [inserted] = await db.batch([
        statement(`INSERT INTO ${TABLE} (namespace, kind, digest, expires_at)
          SELECT prior.namespace, next.kind, next.digest, next.expires_at
          FROM ${TABLE} AS prior
          CROSS JOIN (SELECT 'access' AS kind, ? AS digest, ? AS expires_at UNION ALL
            SELECT 'refresh', ?, ?) AS next
          WHERE prior.namespace = ? AND prior.kind = 'refresh' AND prior.digest = ? AND prior.expires_at > ?
          RETURNING kind`, tokens.accessDigest, tokens.accessExpires, tokens.refreshDigest, tokens.refreshExpires,
        namespace, digest, now),
        statement(`DELETE FROM ${TABLE} WHERE namespace = ? AND kind = 'refresh' AND digest = ?`,
          namespace, digest),
        prune()
      ]);
      return inserted.results.length === 2;
    }
  }
}

function reply(payload, status = 200) {
  return Response.json(payload, { status, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== ROUTE || url.search) return reply({ error: 'not_found' }, 404);
    if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
    if (!isHex(env.AURALIS_OAUTH_D1_SECRET)) return reply({ error: 'unavailable' }, 503);
    const supplied = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') || '')?.[1];
    if (!supplied || !crypto.subtle.timingSafeEqual(encoder.encode(supplied), encoder.encode(env.AURALIS_OAUTH_D1_SECRET))) {
      return reply({ error: 'unauthorized' }, 401);
    }
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply({ error: 'unsupported_media_type' }, 415);
    }
    const payload = await readPayload(request);
    if (!validRequest(payload)) return reply({ error: 'invalid_request' }, 400);
    try {
      return reply({ result: await operate(env.OAUTH_DB, payload) });
    } catch {
      return reply({ error: 'unavailable' }, 503);
    }
  }
};
