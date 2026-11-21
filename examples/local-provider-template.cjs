'use strict';

// Copy this file outside the repository, implement the TODO below, then set:
// AURALIS_PROVIDER=custom
// AURALIS_CUSTOM_ADAPTER_PATH=/absolute/path/to/your-adapter.cjs

class LocalProviderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'LocalProviderError';
    this.code = code;
  }
}

function createAdapter({ env }) {
  // Read local-model paths, ports or tokens only from the server environment.
  // Never accept model paths, credentials or provider URLs from request JSON.
  const localModelPath = env.LOCAL_TTS_MODEL_PATH;

  return {
    // Lowercase letters, digits, hyphen and underscore only; maximum 32 chars.
    provider: 'my-local-tts',

    async synthesize(text) {
      // TODO: call your local process or loopback service with `text`.
      // The adapter must return a complete 16 kHz, mono, PCM16 WAV Buffer.
      // Do not return a partial stream or a path to a temporary file.
      void text;
      void localModelPath;
      throw new LocalProviderError('ADAPTER_NOT_IMPLEMENTED', 'Implement the local provider first.');

      // Example shape after implementation:
      // return {
      //   audio: wavBuffer,
      //   mimeType: 'audio/wav',
      //   durationSeconds: durationInSeconds
      // };
    }
  };
}

module.exports = { createAdapter };
