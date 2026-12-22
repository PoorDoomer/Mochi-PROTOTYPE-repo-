# Security policy

Never commit runtime data, OAuth credentials, owner setup codes or signing keys. Do not post vulnerability details in public forum threads. For a self-hosted fork, configure a private reporting contact before exposing a public backend. This distribution does not invent a security email address or claim an independent security certification.

Public deployments must set `MOCHI_PUBLIC_ORIGIN` to their HTTPS origin and run behind a TLS reverse proxy. Production community authentication can be delegated to an external OIDC identity service; keep its client secret, issuer configuration, `.env` files, SQLite databases, `integration-key` and `owner-setup.txt` only on the server and out of git. Prefer GitHub private vulnerability reporting (Security → Report a vulnerability) or a private fork security contact for disclosures. See `README.md` and the deployment guidance for the required origin and cookie settings.

Sign-in is supplied either by an external OIDC identity service or, for local and desktop deployments, by an HttpOnly SameSite=Strict session after scrypt password verification. Local servers strip incoming identity headers, accept only the exact loopback Host or the configured public HTTPS origin behind a TLS reverse proxy, and never listen on a LAN address. Admin authorization is enforced by the backend, not client preferences.

Untrusted source responses are bounded, timed out and HTTPS-only. Redirects are rejected. Local DNS resolution is validated and pinned to the connection. The hosted Worker runs in the hosting platform's network boundary. Manga images are restricted to known provider hosts and image paths, with a 12 MB streamed limit. The app does not execute addon/APK code.

EPUB markup is sanitized and placed in a script-free, network-free sandbox. Archives reject traversal and excessive inflation. Electron uses context isolation, sandboxing, no Node integration and a fixed, sender-validated bridge. External player launches use fixed executables and argument arrays without a shell. Android backups and cleartext networking are disabled.

Offline libraries are device-local; browser storage can be cleared or evicted. Public providers are external dependencies and may remove chapters or change endpoints. Read the dated audit for tested boundaries and remaining work.
