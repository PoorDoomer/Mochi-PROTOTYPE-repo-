# Isolated Webtor SDK host

Webtor's public `/embed` player requires the official SDK's `init → inject/check →
inited` verification. Merely framing its full resource website does not implement
that interface. The upstream SDK evaluates provider-supplied verification code.
It must **never** be loaded into Mochi's library/account origin.

These three static assets run on a separate origin with no accounts, API routes,
library or addon keys. SDK 0.2.19 is pinned by URL and SHA-384 SRI. Mochi sends only
the chosen torrent hash and exact filename/path after validating the iframe
origin, window and per-mount nonce. Status responses contain a fixed state enum,
not URLs or executable content. The host filters messages before the SDK sees
them, permitting provider events only from its actual `https://webtor.io` frame.

No torrent file index is converted to a sorted provider list position. The SDK
receives an explicit file/path; Webtor's inspected selection implementation
fails when that file is missing instead of falling back to another video. A
stream with no filename/path requires an explicit user selection before boot.

The host needs public access for guest playback in the public webapp. Keep
Mochi's existing CSP intact; `unsafe-eval` is confined to this separate origin.
Local/self-hosted users must host these assets on a different origin too, and
adapt the explicit parent allowlist and browser-player origin accordingly.

Preparation is bounded (20 seconds for SDK readiness, 90 seconds after Play).
Provider refusals, verification, Safari storage policy, unavailable peers and
codec limits can still prevent playback. This integration does not bypass them.
The fallback does not yet persist Webtor playback into Mochi's checkpoints;
direct HTTPS retains the main player; native apps use the on-device engine.

The operator gate is `MOCHI_WEBTOR_EMBED_ENABLED=true`; leave it off while the host
is private. Live WebKit testing returned **CSRF token mismatch** after its verified
Play screen because the provider's embedded session relies on cross-site cookies.
Mochi offers a first-party Webtor tab on Safari. The live provider already posts
both `_csrf` and `_sessionID`; adding those fields again does not fix its refusal.
Mochi cannot inspect its cross-origin error page or override its server-side CSRF
validation. A provider iframe's `load` event is not a successful connection: it
can also represent the error document. Only real playback feedback clears the
post-Play deadline. Failed sessions retain retry and a correctly scoped
first-party URL, including a manually selected file path. The first-party live
test reached the provider's anti-bot check, so playback is not certified there.
Neither that check nor CSRF protection is bypassed.

Inspected upstreams (2026-10-12):

- https://github.com/webtor-io/embed-sdk-js/blob/master/src/webtor/WebtorGenerator.js
- https://github.com/webtor-io/web-ui/blob/main/assets/src/js/app/embed/check.js
- https://github.com/webtor-io/web-ui/blob/main/jobs/scripts/embed.go

The SDK is MIT licensed and fetched from its public distribution; it is not
reimplemented, modified or bundled into the main application.
