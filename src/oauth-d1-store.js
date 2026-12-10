'use strict';

const { OAuthStorageError } = require('./oauth-store');

const D1_OAUTH_PATH = '/v1/oauth-store';

function createD1OAuthStore({ origin, secret, fetchImpl = globalThis.fetch }) {
  const endpoint = new URL(D1_OAUTH_PATH, origin);

  async function request(namespace, operation, fields, isValid) {
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ namespace, operation, ...fields }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new OAuthStorageError();
      const payload = await response.json();
      if (!isValid(payload?.result)) throw new OAuthStorageError();
      return payload.result;
    } catch {
      throw new OAuthStorageError();
    }
  }

  const isBoolean = (result) => typeof result === 'boolean';
  const isCode = (result) => result === null || (
    Number.isSafeInteger(result?.expiresAt) && typeof result.challenge === 'string' &&
    /^[A-Za-z0-9_-]{43,128}$/.test(result.challenge)
  );

  return {
    forNamespace(namespace) {
      return {
        putCode(digest, challenge, expiresAt, now, limit) {
          return request(namespace, 'putCode', { digest, challenge, expiresAt, now, limit }, isBoolean);
        },
        takeCode(digest, now) {
          return request(namespace, 'takeCode', { digest, now }, isCode);
        },
        async issuePair(tokens, now) {
          await request(namespace, 'issuePair', { tokens, now }, (result) => result === true);
        },
        hasAccess(digest, now) {
          return request(namespace, 'hasAccess', { digest, now }, isBoolean);
        },
        rotateRefresh(digest, tokens, now) {
          return request(namespace, 'rotateRefresh', { digest, tokens, now }, isBoolean);
        }
      };
    }
  };
}

module.exports = { createD1OAuthStore };
