# Mochi engineering verification — 2026-10-11

Baseline: `042e10437fa1680a3df09567f3c2572fb54a7bcd`. See the [engineering assessment and changes](docs/audits/engineering-2026-10-11.md), [raw benchmark samples](docs/audits/engineering-benchmarks.json), [machine-readable verification](docs/audits/verification-2026-10-11.json) and [testing strategy](docs/testing.md).

| Check                                       | Result                                                         | Boundary                                                                                                                               |
| ------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript and production build             | Pass                                                           | Large lazy PDF/HLS chunks remain visible build warnings.                                                                               |
| Node regressions                            | **30 passed, 0 failed**                                        | Real handlers/SQLite, shared merge/validator, download I/O harness, credentials/network policy and actual seeded torrent bytes/ranges. |
| Full browser suite                          | **88 passed, 0 failed**, 5.1 minutes                           | Chromium at 1440px and 390px, real Worker → D1 → response; includes live providers.                                                    |
| Deterministic browser suite                 | **84 passed, 0 failed**, 5.5 minutes                           | QA fixtures only; other provider outbound calls rejected.                                                                              |
| Separate live-provider run                  | **4 passed, 0 failed**, 1.0 minute                             | Actual chapter images from MangaDex, MangaPill, Weeb Central and MangaFreak; DOI `10.1371/journal.pone.0280868` and its OA PDF.        |
| Accessibility/layout                        | **112 combinations, zero recorded axe violations or overflow** | 64 workspace + 32 file-reader + 16 active-search/sync-review theme/viewport combinations; screenshots inspected.                       |
| Dependency audit                            | **0 known advisories**                                         | All 757 dependencies, including development tools; not a proof of absence of unknown vulnerabilities.                                  |
| Schema generation                           | **No changes; nothing to migrate**                             | Repaired metadata for existing migration; no new SQL/data operation.                                                                   |
| Formatting and diff whitespace              | Pass                                                           | Changed/new source and documentation checked.                                                                                          |
| Linux Electron development/packaged runtime | Pass                                                           | Actual torrent → isolated child → protected loopback ranges → HTML5 video; isolation/IPC/fullscreen checks.                            |
| Android                                     | Debug build succeeds                                           | JDK 21 / SDK 36; native UI remains unverified in this no-KVM environment.                                                              |
| iOS                                         | Source generated                                               | Building/signing/device checks require macOS/Xcode.                                                                                    |

The final review fixed long-title wrapping and paired primary-button hover colors after scans exposed failures. All 14 affected browser stories also passed against a fresh Worker after final presentation corrections. Playwright now refuses to reuse a running QA server to prevent stale-build verification. EPUB chapter markup is scanned outside its script-free sandbox because asynchronous axe cannot execute there; the actual iframe title and isolation are checked separately. Automated scans do not replace human assistive-technology testing.

Node coverage reports **63.40% lines / 69.16% branches / 67.98% functions for instrumented imported modules and helpers**. This excludes a complete React/esbuild application denominator; it is not whole-project coverage. Browser stories provide separate behavioral evidence. The pinned GitHub workflow is added; its equivalent commands run locally, but the workflow itself has not run on GitHub.

## Performance proof

`npm run benchmark:compare` runs frozen benchmark-only references and current implementations with identical inputs, two warmups and ten samples. On Node 24.19 / Xeon Platinum 8573C / three reported cores:

| Metric                                | Before median | After median |
| ------------------------------------- | ------------: | -----------: |
| Merge 10,000 entries per device       |     760.49 ms |      9.74 ms |
| Queue 1,000 chapters while offline    |     542.37 ms |      3.26 ms |
| Queue persistence checkpoints         |         1,000 |            1 |
| Serialized queue characters per batch |   407,593,485 |      814,671 |

These isolate lookup/serialization, with memory-backed localStorage. They are not network/disk latency or complete reader performance. Raw samples, P95, smaller workload, conditions and limitations are linked above. Initial JS increased slightly: 280.09 → 281.91 kB, gzip 87.14 → 87.73 kB (rounded Vite output). No production dependency was added. Historical player/SQLite-query measurements remain separately documented in [performance.md](docs/audits/performance.md).

## Authorization, source and platform limits

The hosted owner dashboard remains account-authorized; guest reading remains available. Forum writes, private connections and cloud sync require sign-in. Production smoke checks verify guest denial and forged-header denial separately from trusted-transport unit tests. Provider-token fixtures verify storage/authorization/request contracts, not a real personal OAuth grant.

Cloud sync validates nested snapshots and atomically acknowledges one winner per revision. Its 900 KB metadata ceiling, timestamp arbitration and cross-store localStorage/IndexedDB atomicity remain limitations. Backups allow 10 MB metadata and optional 200 MB / 3,000 stored files; configured addon URLs may include access keys and backups must remain private. Provider vault credentials are excluded. Downloads remain device-local.

Tachiyomi/Mihon APKs require source-contract ports; four in-app manga ports are exercised live. Stremio HTTP compatibility is subject to codec/DRM/torrent/platform limits. Kindle DRM and direct Anna's Archive/Z-Library acquisitions remain unimplemented, explicitly labeled capabilities. Public-domain books, DRM-free files, OPDS and available OA papers have in-app readers.

This is an internal adversarial engineering review, not independent security certification or proof of universal fastest-reader/player performance. See [remaining debt and five engineering highlights](docs/audits/engineering-2026-10-11.md) and the [ranked ten-feature roadmap](docs/roadmap.md).
