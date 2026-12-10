# Isolated iOS tone candidate

Status: candidate deployed and owner-reported iPhone fixed-tone playback confirmed on 2026-12-11 (Asia/Shanghai); this document archives that bounded test; source version 0.1.2 includes the check and phone guidance.

Base: `24c391a833e286edf2e6e13f26e2eb2ca928f29b`.

Adds `auralis_ios_tone_check` and a dedicated resource URI
`ui://auralis-voice/ios-tone-check-v1.html`. The resource serves exactly the
existing cat-ear widget HTML. Existing speech tool, resource URIs, player
JavaScript, provider configuration and OAuth scope are unchanged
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

The fake checks do not establish real iOS playback. Subsequent live evidence:

- The existing authenticated Render MCP connection was restored and refreshed.
- The tone tool was called once; it returned `audio_ready`, `diagnostic: auralis-ios-tone-v1`, `billable: false`.
- Desktop browser UI showed a one-second rounded duration and completed play/replay.
- The owner reported that the same card was playable on iPhone but inaudible with silent mode enabled; after turning silent mode off, the owner explicitly heard it.
- No playback code was changed between those two phone observations. Exact OS/client versions and device audio events were not captured; the report is human audible evidence, not telemetry.
- A separate private voice service was also heard afterward. That service is not evidence that this generic deployment synthesized a paid human voice on iPhone.

For reuse, follow [the phone playback guide](IOS-PLAYBACK.md). No extra provider call is needed to replay the fixed tone. Do not invoke the paid speech tool as a fallback.

A new resource URI and new conversation are cache-isolation measures, not a
proven explanation or fix for previous iOS silence. This candidate keeps the
existing cat appearance; it does not apply the separate silver-fox cosmetic patch.

Deploying this branch over a release older than the base also includes that
release's upstream changes. Review that comparison separately before deployment.
Creating this branch does not authorize deployment, environment changes, a paid
generation, or any change to other voice services.
