'use strict';

const { makePcmWav } = require('./wav');

function createAdapter() {
  return {
    provider: 'test-local',
    async synthesize() {
      return {
        audio: makePcmWav(),
        mimeType: 'audio/wav',
        durationSeconds: 0.25
      };
    }
  };
}

module.exports = { createAdapter };
