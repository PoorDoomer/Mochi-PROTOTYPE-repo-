# Deploy Mochi for a shared community

The current public Sites deployment already supplies HTTPS, a Cloudflare Worker API, its D1 database, and trusted ChatGPT sign-in. It is a running web app, not just a static preview. Preserve the existing project and database when publishing updates.

## Required services

- An HTTPS origin serving `dist/client` and the Worker/API. API routes and SPA deep links must resolve on refresh. A static-only host cannot provide the shared forum, encrypted account connections or cloud metadata sync.
- Persistent D1 (hosted Worker) or SQLite (the Node backend). Apply the versioned migrations in `drizzle/`, including the shared-comments unique index. Back up the database and test restoration; never substitute disposable preview storage for the live community.
- Trusted hosted sign-in, or the local Node session implementation for self-hosting. Browsing, local libraries and reading work as guests; commenting, posting, reporting and sync require sign-in. Keep `DEV_AUTH` disabled in production. Keep the configured owner's account and backend authorization; hiding an admin navigation button does not secure an API.
- A strong server-only `INTEGRATION_KEY` for encrypted OPDS/tracker credentials. Keep it stable and backed up securely; replacing it without migrating the vault makes existing credentials unreadable. Never place it in frontend environment variables or downloadable source.
- Outbound HTTPS access to selected provider/catalog/image hosts. Some sources change domains, add challenges, restrict chapters, or fail. HTTP protocol compatibility does not guarantee perpetual availability. Monitor acquisition and reader errors, source latency, D1 usage and rate limits.

## Storage and operations

Guest libraries, downloaded files, reading settings and offline pages live in each browser's IndexedDB/local storage. A server does not automatically back them up. Cloud sync stores metadata, not downloaded EPUBs, PDFs or manga pages. Users should export a backup before clearing browser data. Shared comments and forum replies are server records and need database backups.

HTTPS is required for service-worker offline caching and modern fullscreen behavior. Visitors must first open the app online; only downloaded/imported content can then be read offline. Shared discussions and external catalogs require a network connection. A custom domain is optional; configure TLS, SPA routing and same-origin API requests if using one.

Before a larger public launch, configure database backups, error reporting, uptime checks, moderator coverage and an abuse-response process; review applicable content/source permissions and provider terms. Load-test representative reading sessions and comment workloads on the intended hosting limits. Browsers differ in storage quotas and native fullscreen support. The reader has a chrome-free fallback when native fullscreen is unavailable.

## Desktop and mobile community access

**Yes: the same public forum works in desktop and mobile web browsers.** Responsive navigation, reading comments, posting, spoiler reveals and community links are covered by browser tests. Visiting the same live HTTPS Mochi origin means both devices use the same D1 forum. No app-store installation is needed.

Native Mochi 4 apps default to the shared forum. Accounts opens the hosted site in the system browser. A signed-in user can create a five-minute single-use code for a forum-only session in the app. This session ends on disconnect or session storage loss and expires in seven days at most. Admin and library access remain separate. Desktop can switch to its own local SQLite forum. Set hostedOrigin in src/core/platform.ts to the trusted community when building a fork. To centralize a self-hosted community, point clients at one supported HTTPS backend and test authentication/origin policies. Do not expose an Electron loopback API to the public Internet.

Android/iOS projects and Electron sources remain in the repository. Browser verification is not certification of newly signed mobile or desktop packages; platform builds, signing, physical-device tests and distribution are separate release gates.
