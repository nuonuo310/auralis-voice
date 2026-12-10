'use strict';

const net = require('node:net');
const path = require('node:path');

const MINIMAX_TTS_URL = 'https://api.minimaxi.com/v1/t2a_v2';
const DEFAULT_PORT = 3000;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PLAYER_COLOR = '#D8CEF2';
const DEFAULT_PROVIDER = 'minimax';
const MIN_PUBLIC_TOKEN_LENGTH = 32;
const REQUIRED_KEYS = Object.freeze([
  'MINIMAX_API_KEY',
  'MINIMAX_VOICE_ID',
  'MINIMAX_MODEL'
]);
const OPTIONAL_KEYS = Object.freeze([
  'MINIMAX_GROUP_ID',
  'PUBLIC_V1_ACCESS_TOKEN',
  'AURALIS_PUBLIC_ORIGIN',
  'AURALIS_OAUTH_CLIENT_ID',
  'AURALIS_OAUTH_CLIENT_SECRET',
  'AURALIS_OAUTH_REDIRECT_URI',
  'AURALIS_OAUTH_STORE',
  'AURALIS_OAUTH_DATABASE_URL',
  'AURALIS_OAUTH_D1_ORIGIN',
  'AURALIS_OAUTH_D1_SECRET',
  'AURALIS_PLAYER_COLOR',
  'AURALIS_PROVIDER',
  'AURALIS_CUSTOM_ADAPTER_PATH'
]);

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
    this.code = 'CONFIG_INVALID';
  }
}

function parsePort(rawPort) {
  if (rawPort === undefined || rawPort === null || rawPort === '') {
    return DEFAULT_PORT;
  }

  if (typeof rawPort !== 'string' || !/^\d+$/.test(rawPort.trim())) {
    throw new ConfigError('PORT must be an integer between 1 and 65535.');
  }

  const port = Number(rawPort.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function resolveListenHost(env = {}) {
  return typeof env.HOST === 'string' && env.HOST.trim() !== ''
    ? env.HOST.trim()
    : DEFAULT_HOST;
}

function isLoopbackHost(host) {
  if (typeof host !== 'string') {
    return false;
  }

  let normalized = host.trim().toLowerCase();
  if (normalized === 'localhost' || normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') {
    return true;
  }
  if (normalized.startsWith('::ffff:')) {
    normalized = normalized.slice(7);
  }
  if (net.isIP(normalized) !== 4) {
    return false;
  }
  return Number(normalized.split('.')[0]) === 127;
}

function parseAccessToken(rawToken) {
  if (rawToken === undefined || rawToken === null || rawToken === '') {
    return null;
  }
  if (typeof rawToken !== 'string') {
    throw new ConfigError('PUBLIC_V1_ACCESS_TOKEN must be a string.');
  }

  const token = rawToken.trim();
  if (token === '') {
    return null;
  }
  if (/\s/u.test(token)) {
    throw new ConfigError('PUBLIC_V1_ACCESS_TOKEN must not contain whitespace.');
  }
  return token;
}

function parsePlayerColor(rawColor) {
  if (rawColor === undefined || rawColor === null || rawColor === '') {
    return DEFAULT_PLAYER_COLOR;
  }
  if (typeof rawColor !== 'string') {
    throw new ConfigError('AURALIS_PLAYER_COLOR must be a six-digit hex color.');
  }
  const color = rawColor.trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
    throw new ConfigError('AURALIS_PLAYER_COLOR must be a six-digit hex color such as #D8CEF2.');
  }
  return color.toUpperCase();
}

function parseProviderConfig(env) {
  const rawProvider = typeof env.AURALIS_PROVIDER === 'string'
    ? env.AURALIS_PROVIDER.trim().toLowerCase()
    : '';
  const provider = rawProvider || DEFAULT_PROVIDER;
  if (!['minimax', 'custom'].includes(provider)) {
    throw new ConfigError('AURALIS_PROVIDER must be either minimax or custom.');
  }

  if (provider === 'custom') {
    const adapterPath = typeof env.AURALIS_CUSTOM_ADAPTER_PATH === 'string'
      ? env.AURALIS_CUSTOM_ADAPTER_PATH.trim()
      : '';
    if (!adapterPath) {
      throw new ConfigError('AURALIS_CUSTOM_ADAPTER_PATH is required when AURALIS_PROVIDER=custom.');
    }
    if (!path.isAbsolute(adapterPath)) {
      throw new ConfigError('AURALIS_CUSTOM_ADAPTER_PATH must be an absolute server-side path.');
    }
    return Object.freeze({ provider, adapterPath });
  }

  return Object.freeze({ provider, adapterPath: null });
}

function parseOAuthConfig(env) {
  const keys = [
    'AURALIS_PUBLIC_ORIGIN',
    'AURALIS_OAUTH_CLIENT_ID',
    'AURALIS_OAUTH_CLIENT_SECRET'
  ];
  const present = keys.filter((key) => typeof env[key] === 'string' && env[key].trim() !== '');
  if (present.length === 0) return null;
  if (present.length !== keys.length) {
    throw new ConfigError(`OAuth MCP configuration must include: ${keys.join(', ')}.`);
  }

  const origin = env.AURALIS_PUBLIC_ORIGIN.trim();
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new ConfigError('AURALIS_PUBLIC_ORIGIN must be an exact HTTPS origin.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port
    || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.origin !== origin) {
    throw new ConfigError('AURALIS_PUBLIC_ORIGIN must be an exact HTTPS origin.');
  }

  const clientId = env.AURALIS_OAUTH_CLIENT_ID.trim();
  const clientSecret = env.AURALIS_OAUTH_CLIENT_SECRET.trim();
  const redirectUri = typeof env.AURALIS_OAUTH_REDIRECT_URI === 'string'
    && env.AURALIS_OAUTH_REDIRECT_URI.trim() !== ''
    ? env.AURALIS_OAUTH_REDIRECT_URI.trim()
    : 'https://chatgpt.com/connector_platform_oauth_redirect';
  if (clientId.length < 8 || clientId.length > 128 || /\s/u.test(clientId)) {
    throw new ConfigError('AURALIS_OAUTH_CLIENT_ID must be 8 to 128 non-whitespace characters.');
  }
  if (clientSecret.length < MIN_PUBLIC_TOKEN_LENGTH || /\s/u.test(clientSecret)) {
    throw new ConfigError(
      `AURALIS_OAUTH_CLIENT_SECRET must be at least ${MIN_PUBLIC_TOKEN_LENGTH} characters without whitespace.`
    );
  }
  let parsedRedirect;
  try {
    parsedRedirect = new URL(redirectUri);
  } catch {
    throw new ConfigError('AURALIS_OAUTH_REDIRECT_URI must be an exact ChatGPT OAuth redirect URI.');
  }
  const redirectPathAllowed = parsedRedirect.pathname === '/connector_platform_oauth_redirect'
    || /^\/connector\/oauth\/[A-Za-z0-9_-]+$/.test(parsedRedirect.pathname);
  if (parsedRedirect.protocol !== 'https:' || parsedRedirect.hostname !== 'chatgpt.com'
    || parsedRedirect.username || parsedRedirect.password || parsedRedirect.port
    || parsedRedirect.search || parsedRedirect.hash || !redirectPathAllowed
    || parsedRedirect.toString() !== redirectUri) {
    throw new ConfigError('AURALIS_OAUTH_REDIRECT_URI must be an exact ChatGPT OAuth redirect URI.');
  }
  return Object.freeze({ origin, clientId, clientSecret, redirectUri });
}

function parseOAuthStoreConfig(env, oauth) {
  const type = env.AURALIS_OAUTH_STORE?.trim() || 'memory';
  const databaseUrl = env.AURALIS_OAUTH_DATABASE_URL?.trim() || null;
  const d1Origin = env.AURALIS_OAUTH_D1_ORIGIN?.trim() || null;
  const d1Secret = env.AURALIS_OAUTH_D1_SECRET?.trim() || null;
  if (!['memory', 'postgres', 'd1'].includes(type)) {
    throw new ConfigError('AURALIS_OAUTH_STORE must be memory, postgres or d1.');
  }
  if (databaseUrl && type !== 'postgres') {
    throw new ConfigError('Set AURALIS_OAUTH_STORE=postgres to use AURALIS_OAUTH_DATABASE_URL.');
  }
  if ((d1Origin || d1Secret) && type !== 'd1') {
    throw new ConfigError('Set AURALIS_OAUTH_STORE=d1 to use the D1 Worker settings.');
  }
  if (type === 'memory') return Object.freeze({ type, databaseUrl: null });
  if (type === 'd1') {
    if (!oauth || !d1Origin || !d1Secret) {
      throw new ConfigError('D1 OAuth storage requires OAuth configuration, AURALIS_OAUTH_D1_ORIGIN and AURALIS_OAUTH_D1_SECRET.');
    }
    let origin;
    try { origin = new URL(d1Origin); } catch {
      throw new ConfigError('AURALIS_OAUTH_D1_ORIGIN must be an HTTPS origin.');
    }
    if (origin.protocol !== 'https:' || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) {
      throw new ConfigError('AURALIS_OAUTH_D1_ORIGIN must be an HTTPS origin.');
    }
    if (!/^[a-f0-9]{64}$/.test(d1Secret)) {
      throw new ConfigError('AURALIS_OAUTH_D1_SECRET must be 64 lowercase hexadecimal characters.');
    }
    return Object.freeze({ type, origin: origin.origin, secret: d1Secret });
  }
  if (!oauth || !databaseUrl) throw new ConfigError('PostgreSQL OAuth storage requires OAuth configuration and AURALIS_OAUTH_DATABASE_URL.');
  try {
    const url = new URL(databaseUrl);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1) || url.hash) throw new Error();
  } catch { throw new ConfigError('AURALIS_OAUTH_DATABASE_URL must be a PostgreSQL connection URL.'); }
  return Object.freeze({ type, databaseUrl });
}

function loadConfig(env = process.env) {
  if (!env || typeof env !== 'object') {
    throw new ConfigError('Server configuration is unavailable.');
  }

  const values = {};
  const providerConfig = parseProviderConfig(env);
  const fieldByKey = {
    MINIMAX_API_KEY: 'apiKey',
    MINIMAX_VOICE_ID: 'voiceId',
    MINIMAX_MODEL: 'model'
  };
  const missing = [];

  for (const key of providerConfig.provider === 'minimax' ? REQUIRED_KEYS : []) {
    const rawValue = env[key];
    if (typeof rawValue !== 'string' || rawValue.trim() === '') {
      missing.push(key);
      continue;
    }
    values[fieldByKey[key]] = rawValue.trim();
  }

  if (missing.length > 0) {
    throw new ConfigError(`Missing required server configuration: ${missing.join(', ')}.`);
  }

  const rawGroupId = env.MINIMAX_GROUP_ID;
  values.groupId = typeof rawGroupId === 'string' && rawGroupId.trim() !== ''
    ? rawGroupId.trim()
    : null;
  values.host = resolveListenHost(env);
  values.provider = providerConfig.provider;
  values.customAdapterPath = providerConfig.adapterPath;
  values.playerColor = parsePlayerColor(env.AURALIS_PLAYER_COLOR);
  values.accessToken = parseAccessToken(env.PUBLIC_V1_ACCESS_TOKEN);
  values.oauth = parseOAuthConfig(env);
  values.oauthStore = parseOAuthStoreConfig(env, values.oauth);
  if (!isLoopbackHost(values.host)
    && (values.accessToken === null || Array.from(values.accessToken).length < MIN_PUBLIC_TOKEN_LENGTH)) {
    throw new ConfigError(
      `PUBLIC_V1_ACCESS_TOKEN must be at least ${MIN_PUBLIC_TOKEN_LENGTH} characters when HOST is not loopback.`
    );
  }
  values.port = parsePort(env.PORT);
  return values;
}

module.exports = {
  ConfigError,
  DEFAULT_HOST,
  DEFAULT_PLAYER_COLOR,
  DEFAULT_PORT,
  DEFAULT_PROVIDER,
  MINIMAX_TTS_URL,
  MIN_PUBLIC_TOKEN_LENGTH,
  OPTIONAL_KEYS,
  REQUIRED_KEYS,
  isLoopbackHost,
  loadConfig,
  parseAccessToken,
  parseOAuthConfig,
  parsePlayerColor,
  parsePort,
  parseProviderConfig,
  resolveListenHost
};
