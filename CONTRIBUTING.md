# Contributing to Mochi

Use Node 24 or newer. Run `npm ci`, `npm run build`, `npm start`.
The local app lives at http://127.0.0.1:8788. Owner setup is in `.mochi/owner-setup.txt`.
Never commit `.mochi`, signing keys, tokens or `.env` files.

Keep domain logic in `src/core`, data adapters in `src/providers`, feature UI in
`src/features`, HTTP rules in `server`, and OS integration in the platform shells.
Use canonical IDs across providers. Avoid addon JavaScript execution in the client.
Declare remote resource shapes and limits; preserve config paths and query parameters.

Before a change: `npm run typecheck`, `npm run test:coverage`, `npm run build`,
`npm run test:e2e:deterministic`. Run `npm run test:e2e -- --grep @live` for actual
provider checks separately. See [testing strategy](docs/testing.md) for fixture,
coverage and native boundaries. Run affected stories against the local QA Worker. Test keyboard
navigation, loading/empty/error states, mobile widths, dark themes and reduced motion.
Use `shared/workspace.ts` for snapshot admission; keep browser persistence out of
shared contracts. Conditional writes must establish success from their own result,
not a later read. Add regressions for concurrent writes and cancellation races.

Include reproducible measurements for performance claims; `npm run benchmark:compare`
compares the current algorithms with frozen benchmark-only references. Keep benchmarks
out of production imports. Do not claim compatibility
with protocols or codecs that were not tested.

Third-party media and dependencies retain their licenses; consult THIRD_PARTY_NOTICES.
Application code is MIT. Public source is available from the website download.

After changing the schema, generate and review migration SQL and metadata. Do not
edit deployed SQL or apply destructive migrations as part of a refactor. The existing
hand-written `0002_workspace.sql` has matching journal/snapshot metadata; running
`npm run db:generate` on an unchanged schema must produce no new migration.
