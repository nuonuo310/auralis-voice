# Isolated iOS tone candidate

Status: offline validated, not deployed; actual iOS playback is unverified.

Base: `24c391a833e286edf2e6e13f26e2eb2ca928f29b`.

Adds `auralis_ios_tone_check` and a dedicated resource URI
`ui://auralis-voice/ios-tone-check-v1.html`. The resource serves exactly the
existing cat-ear widget HTML. Existing speech tool, resource URIs, player
JavaScript, provider configuration, OAuth scope, and dependency lock are unchanged
relative to this base.

The new tool constructs a deterministic 0.8-second, 16 kHz mono PCM16 WAV
in memory (25,644 bytes). It invokes no provider, accepts no speech text, and
uses the existing private audio metadata transport. `generated: true` is the
existing player's schema field and means this tone was generated locally;
the visible description and result explicitly identify a free synthetic tone.
No user audio is uploaded or saved. Manual playback is required.

Validation:

- `npm ci --ignore-scripts --no-audit --no-fund`
- `npm test`: 82 passing tests, including authenticated MCP invocation,
  unauthorized rejection, deterministic repeat, valid non-silent WAV,
  private metadata delivery, identical original/test widget HTML, and zero
  provider calls for the tone. Existing provider tests use fakes.
- `node check-ios-tone.cjs`: six offline assertions using simulated DOM and
  AudioContext. Confirms no autoplay, resume/decode/start ordering, and rejection
  of missing metadata, invalid duration, or substituted audio URL.

These checks do not prove Safari/WebKit or ChatGPT iOS audio output. After a
separately authorized deployment, refresh the tool list, use a new conversation,
invoke only `auralis_ios_tone_check`, and manually play on the target iPhone.
Record audible output and displayed duration separately from waveform animation.
Do not invoke the paid speech tool as a fallback.

A new resource URI and new conversation are cache-isolation measures, not a
proven explanation or fix for previous iOS silence. This candidate keeps the
existing cat appearance; it does not apply the separate silver-fox cosmetic patch.

Deploying this branch over a release older than the base also includes that
release's upstream changes. Review that comparison separately before deployment.
Creating this branch does not authorize deployment, environment changes, a paid
generation, or any change to other voice services.
