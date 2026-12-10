'use strict';

const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { getAuthorizationHeaders } = require('./tts-gate');
const { createMemoryOAuthStore } = require('./oauth-store');

const CALLBACK_URL = 'https://chatgpt.com/connector_platform_oauth_redirect';
const OAUTH_SCOPE = 'voice:speak';
const MAX_FORM_BYTES = 16 * 1024;
const AUTHORIZATION_CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PENDING_CODES = 256;

function sendJson(res, status, payload, headers = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(body);
}

function normalizeOrigin(origin) {
  if (typeof origin !== 'string' || origin.length > 2048) return null;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port
      || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.origin !== origin) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function normalizeRedirectUri(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    const supportedPath = parsed.pathname === '/connector_platform_oauth_redirect'
      || /^\/connector\/oauth\/[A-Za-z0-9_-]+$/.test(parsed.pathname);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'chatgpt.com'
      || parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash
      || !supportedPath || parsed.toString() !== value) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function safeEqual(left, right) {
  const leftDigest = createHash('sha256').update(String(left), 'utf8').digest();
  const rightDigest = createHash('sha256').update(String(right), 'utf8').digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

function tokenValue(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_FORM_BYTES) {
        settled = true;
        reject(new Error('form_too_large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject(new Error('form_unavailable'));
    });
  });
}

function parseBasicAuthorization(req) {
  const headers = getAuthorizationHeaders(req);
  if (headers.length !== 1 || !headers[0].startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(headers[0].slice(6), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    if (separator < 1) return null;
    return {
      clientId: decodeURIComponent(decoded.slice(0, separator)),
      clientSecret: decodeURIComponent(decoded.slice(separator + 1))
    };
  } catch {
    return null;
  }
}

function createOAuthRuntime({ origin, clientId, clientSecret, redirectUri = CALLBACK_URL, now = Date.now, store = createMemoryOAuthStore() } = {}) {
  const normalizedOrigin = normalizeOrigin(origin);
  const normalizedRedirectUri = normalizeRedirectUri(redirectUri);
  if (!normalizedOrigin) throw new TypeError('A valid HTTPS OAuth origin is required.');
  if (!normalizedRedirectUri) throw new TypeError('A valid ChatGPT OAuth redirect URI is required.');
  if (typeof clientId !== 'string' || clientId.length < 8 || clientId.length > 128 || /\s/u.test(clientId)) {
    throw new TypeError('A valid OAuth client ID is required.');
  }
  if (typeof clientSecret !== 'string' || clientSecret.length < 32 || /\s/u.test(clientSecret)) {
    throw new TypeError('A valid OAuth client secret is required.');
  }
  if (typeof now !== 'function') throw new TypeError('now must be a function.');

  const resource = `${normalizedOrigin}/mcp`;
  const resourceMetadataUrl = `${normalizedOrigin}/.well-known/oauth-protected-resource/mcp`;
  const namespace = createHash('sha256').update(JSON.stringify([
    normalizedOrigin, clientId, normalizedRedirectUri, clientSecret
  ])).digest('hex');
  const sessionStore = store.forNamespace(namespace);
  const digest = (token) => createHash('sha256').update(token).digest('hex');

  function newTokenPair() {
    const currentTime = now();
    const accessToken = tokenValue(32);
    const refreshToken = tokenValue(48);
    return {
      stored: { accessDigest: digest(accessToken), accessExpires: currentTime + ACCESS_TOKEN_TTL_MS,
        refreshDigest: digest(refreshToken), refreshExpires: currentTime + REFRESH_TOKEN_TTL_MS },
      response: { access_token: accessToken, token_type: 'Bearer',
        expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000), refresh_token: refreshToken, scope: OAUTH_SCOPE }
    };
  }

  function clientCredentials(req, form) {
    const basic = parseBasicAuthorization(req);
    return basic || {
      clientId: form.get('client_id'),
      clientSecret: form.get('client_secret')
    };
  }

  function challenge() {
    return `Bearer resource_metadata="${resourceMetadataUrl}", scope="${OAUTH_SCOPE}"`;
  }

  async function isAuthorized(req) {
    const headers = getAuthorizationHeaders(req);
    if (headers.length !== 1) return false;
    const match = /^Bearer ([^\s]+)$/i.exec(headers[0]);
    if (!match || match[1].length > 256) return false;
    return sessionStore.hasAccess(digest(match[1]), now());
  }

  async function handleToken(req, res) {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
      return;
    }
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/x-www-form-urlencoded')) {
      sendJson(res, 415, { error: 'invalid_request' });
      return;
    }

    let form;
    try {
      form = await readForm(req);
    } catch {
      sendJson(res, 400, { error: 'invalid_request' });
      return;
    }
    const suppliedClient = clientCredentials(req, form);
    if (!safeEqual(suppliedClient.clientId || '', clientId)
      || !safeEqual(suppliedClient.clientSecret || '', clientSecret)) {
      sendJson(res, 401, { error: 'invalid_client' });
      return;
    }

    const grantType = form.get('grant_type');
    if (grantType === 'authorization_code') {
      const code = form.get('code') || '';
      const record = await sessionStore.takeCode(digest(code), now());
      if (!record || record.expiresAt <= now()
        || form.get('redirect_uri') !== normalizedRedirectUri
        || suppliedClient.clientId !== clientId) {
        sendJson(res, 400, { error: 'invalid_grant' });
        return;
      }
      const verifier = form.get('code_verifier') || '';
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
        sendJson(res, 400, { error: 'invalid_grant' });
        return;
      }
      const challengeValue = createHash('sha256').update(verifier, 'ascii').digest('base64url');
      if (!safeEqual(challengeValue, record.challenge)) {
        sendJson(res, 400, { error: 'invalid_grant' });
        return;
      }
      const pair = newTokenPair();
      await sessionStore.issuePair(pair.stored, now());
      sendJson(res, 200, pair.response);
      return;
    }

    if (grantType === 'refresh_token') {
      const refreshToken = form.get('refresh_token') || '';
      const pair = newTokenPair();
      if (refreshToken.length > 256 || !await sessionStore.rotateRefresh(digest(refreshToken), pair.stored, now())) {
        sendJson(res, 400, { error: 'invalid_grant' });
        return;
      }
      sendJson(res, 200, pair.response);
      return;
    }

    sendJson(res, 400, { error: 'unsupported_grant_type' });
  }

  async function handleRequest(req, res, url) {
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
        return true;
      }
      const payload = {
        resource,
        authorization_servers: [normalizedOrigin],
        scopes_supported: [OAUTH_SCOPE],
        bearer_methods_supported: ['header']
      };
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end();
      } else {
        sendJson(res, 200, payload);
      }
      return true;
    }

    if (url.pathname === '/.well-known/oauth-authorization-server') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
        return true;
      }
      const payload = {
        issuer: normalizedOrigin,
        authorization_endpoint: `${normalizedOrigin}/oauth/authorize`,
        token_endpoint: `${normalizedOrigin}/oauth/token`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        scopes_supported: [OAUTH_SCOPE]
      };
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end();
      } else {
        sendJson(res, 200, payload);
      }
      return true;
    }

    if (url.pathname === '/oauth/authorize') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
        return true;
      }
      const scope = url.searchParams.get('scope') || '';
      const resourceParam = url.searchParams.get('resource');
      const state = url.searchParams.get('state') || '';
      const challengeValue = url.searchParams.get('code_challenge') || '';
      const valid = url.searchParams.get('response_type') === 'code'
        && url.searchParams.get('client_id') === clientId
        && url.searchParams.get('redirect_uri') === normalizedRedirectUri
        && url.searchParams.get('code_challenge_method') === 'S256'
        && /^[A-Za-z0-9_-]{43,128}$/.test(challengeValue)
        && scope.split(/\s+/u).includes(OAUTH_SCOPE)
        && state.length >= 1 && state.length <= 2048
        && (resourceParam === null || resourceParam === resource);
      if (!valid) {
        sendJson(res, 400, { error: 'invalid_request' });
        return true;
      }

      const code = tokenValue(32);
      if (!await sessionStore.putCode(digest(code), challengeValue, now() + AUTHORIZATION_CODE_TTL_MS, now(), MAX_PENDING_CODES)) {
        sendJson(res, 429, { error: 'temporarily_unavailable' });
        return true;
      }
      const redirect = new URL(normalizedRedirectUri);
      redirect.searchParams.set('code', code);
      redirect.searchParams.set('state', state);
      res.writeHead(302, {
        Location: redirect.toString(),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end();
      return true;
    }

    if (url.pathname === '/oauth/token') {
      await handleToken(req, res);
      return true;
    }

    return false;
  }

  async function handle(req, res, url) {
    try { return await handleRequest(req, res, url); }
    catch (error) {
      if (error?.code !== 'OAUTH_STORAGE_UNAVAILABLE') throw error;
      sendJson(res, 503, { error: 'temporarily_unavailable' }); return true;
    }
  }

  return Object.freeze({
    callbackUrl: normalizedRedirectUri,
    challenge,
    clientId,
    handle,
    isAuthorized,
    origin: normalizedOrigin,
    resource,
    resourceMetadataUrl
  });
}

module.exports = {
  ACCESS_TOKEN_TTL_MS,
  AUTHORIZATION_CODE_TTL_MS,
  CALLBACK_URL,
  OAUTH_SCOPE,
  REFRESH_TOKEN_TTL_MS,
  MAX_PENDING_CODES,
  createOAuthRuntime,
  normalizeOrigin,
  normalizeRedirectUri,
  safeEqual
};
