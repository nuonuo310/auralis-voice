'use strict';

const path = require('node:path');

const PROVIDER_NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

class CustomAdapterError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CustomAdapterError';
    this.code = 'CONFIG_INVALID';
  }
}

function loadCustomAdapter(adapterPath, env = process.env) {
  if (typeof adapterPath !== 'string' || !path.isAbsolute(adapterPath)) {
    throw new CustomAdapterError('Custom adapter path must be absolute.');
  }

  let loaded;
  try {
    loaded = require(adapterPath);
  } catch {
    throw new CustomAdapterError('Custom adapter module could not be loaded.');
  }
  if (!loaded || typeof loaded.createAdapter !== 'function') {
    throw new CustomAdapterError('Custom adapter module must export createAdapter({ env }).');
  }

  let adapter;
  try {
    adapter = loaded.createAdapter({ env });
  } catch {
    throw new CustomAdapterError('Custom adapter could not be created.');
  }
  if (!adapter || typeof adapter.synthesize !== 'function'
    || typeof adapter.provider !== 'string' || !PROVIDER_NAME.test(adapter.provider)) {
    throw new CustomAdapterError(
      'Custom adapter must expose a safe provider name and synthesize(text, options).'
    );
  }

  return Object.freeze({
    provider: adapter.provider,
    synthesize(text, options) {
      return adapter.synthesize(text, options);
    }
  });
}

module.exports = {
  CustomAdapterError,
  PROVIDER_NAME,
  loadCustomAdapter
};
