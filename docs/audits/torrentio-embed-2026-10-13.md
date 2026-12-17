# Torrentio blank browser-player repair

The existing fallback framed `https://webtor.io/{hash}` as though it were an
embeddable player. Its browser tests substituted a tiny HTML video for that full
website; they did not verify Webtor's actual initialization protocol. The official
SDK uses `/show` → `/embed` and a verification handshake. This mismatch and missing
loading/error feedback were confirmed implementation problems; the exact user's
film was not downloaded or reproduced on a physical iPhone.

The official 0.2.19 SDK evaluates provider verification code. A separate static
origin was built to isolate it from Mochi's library, accounts and addon keys. The
SDK URL is pinned by SRI; message handling validates origin, source window and
nonce. The service's exact file/path parameter is provided rather than remapping
numeric indices. Missing paths require explicit selection, including rejecting a
directory path that would otherwise trigger default-file selection. See
[the host's implementation and contract](../../integrations/webtor-player/README.md).

Real-service testing revealed an additional boundary: Chromium passed verification
and progressed through resource/stream preparation, while WebKit rejected the
subsequent form with **CSRF token mismatch**. The SDK initializing is not proof
that Safari can play this service. This cookie/session restriction is not bypassed.

Mochi now presents HTTPS setup first on Safari, with no automatically rendered
blank frame. Direct HTTPS addon results and the optional owned media server use
Mochi's main player. The SDK fallback is gated by the server's
`MOCHI_WEBTOR_EMBED_ENABLED` setting and stays off until the host has appropriate
public access. Its separate host currently remains private; publication access
approval is pending. The main webapp's existing public audience is preserved.

Retry, configuration and the optional first-party service tab sit above the
player. When the SDK is enabled, initialization has mascot feedback and a finite
deadline; unresponsive frames are removed for a recovery panel. Readiness is kept
distinct from decoded playback. Source replacement removes the old frame and
ignores late responses. Mobile sizing uses an explicit width to prevent WebKit's
aspect-ratio/min-height overflow. The main app's CSP retains `script-src 'self'`;
provider verification never runs there.

Verification:

- 75 Node tests passed, including guest API validation and inactive-host state.
- The final **100/100** browser stories passed on desktop/mobile Chromium,
  WebKit and Firefox, including inactive-host recovery and internal HTTPS setup.
- Dedicated WebKit stories passed actual pinned SDK execution with deterministic
  provider responses and original video decoding, failure/retry, forged readiness,
  stale selection and file-path validation. A mocked provider cannot reproduce
  Safari's live third-party cookie policy.
- Real SDK/service initialization was tested separately over the environment's
  normal HTTPS proxy, without bypassing provider checks or fetching the user's
  film. Live WebKit playback failed as described above; physical iPhone playback,
  arbitrary provider torrents and public peer availability are unverified.

The repair removes misleading blank-player behavior. It does not invent browser
BitTorrent support, a hosted transcoder, or a functioning provider account.
