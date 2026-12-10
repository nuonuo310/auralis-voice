'use strict';
const { makePcmWav } = require('./wav');
let calls = 0;
module.exports = {
  getCalls: () => calls,
  createAdapter: () => ({
    provider: 'test-local',
    async synthesize() {
      calls += 1;
      return { audio: makePcmWav(), mimeType: 'audio/wav', durationSeconds: 0.25 };
    }
  })
};
