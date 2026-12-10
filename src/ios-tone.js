'use strict';

const RATE = 16000;
const BYTES_PER_SECOND = RATE * 2;
const MAX_BYTES = 60 * BYTES_PER_SECOND;

function providerError(code) {
  return Object.assign(new Error(code), { code });
}

function asWav(pcm) {
  if (pcm.length < BYTES_PER_SECOND / 5 || pcm.length > MAX_BYTES || pcm.length % 2 !== 0) {
    throw providerError('PROVIDER_INVALID_AUDIO');
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(BYTES_PER_SECOND, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return {
    audio: Buffer.concat([header, pcm]),
    mimeType: 'audio/wav',
    durationSeconds: pcm.length / BYTES_PER_SECOND
  };
}

function makeTestTone() {
  const frames = Math.round(RATE * 0.8);
  const pcm = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const frequency = i < frames / 2 ? 523.25 : 659.25;
    const envelope = Math.min(1, i / 400, (frames - i) / 400, Math.abs(i - frames / 2) / 400);
    pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * frequency * i / RATE) * 4500 * envelope), i * 2);
  }
  return asWav(pcm);
}

function makeIosToneResult() {
  const tone = makeTestTone();
  return {
    content: [{ type: 'text', text: '固定合成提示音，0.8 秒；未调用语音服务，不计费。请手动播放。' }],
    structuredContent: { status: 'audio_ready', diagnostic: 'auralis-ios-tone-v1', billable: false },
    _meta: {
      auralisPrivateAudio: {
        version: 1,
        record: {
          text: '固定合成提示音 · 非人声 · 不计费',
          source: 'fake-tone',
          // Existing widget schema: generated locally, never by a paid provider.
          generated: true,
          audioMimeType: tone.mimeType,
          durationSeconds: tone.durationSeconds,
          audioBase64: tone.audio.toString('base64')
        }
      }
    }
  };
}

module.exports = { makeIosToneResult };
