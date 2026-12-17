# Local installation

Install Node.js 24+ and Git, clone Moshi, then run `npm ci`, `npm run build` and `npm start`. Open `http://127.0.0.1:8788`. The backend serves frontend and API together; a frontend-only Vite server does not provide the forum.

The first start generates `.mochi/owner-setup.txt`. Read it locally, choose **Sign in → Create account**, and enter its setup code to claim the owner dashboard. Never commit or share that file. Browsing and reading work as a guest; community writes need a local account.

SQLite, sessions, owner configuration and the integration encryption key persist under `.mochi/`. Stop the server before copying that complete directory for a consistent backup. Keep `.mochi/integration-key` with the database: encrypted connections cannot be restored without it. Test restoration separately. Imported books and offline files are in each browser's IndexedDB; also export an Accounts backup with files or keep originals.

For development, run `npm run build` then `node scripts/dev-worker.mjs` for the local Worker API on port 8787. `npm run dev` starts the hot-reloaded frontend. The QA Worker deliberately enables mock authentication and disposable credentials; never expose or deploy it publicly. `npm start` provides persistent local accounts.

If port 8788 is busy, stop the previous instance or set `MOCHI_PORT`. If an update looks stale, reload online so the service worker updates. Offline reading requires imported/downloaded content: saving metadata alone does not download a book.

The server binds to loopback. For other devices, follow [deployment](deployment.md) and use a trusted HTTPS backend with persistent storage and production authentication. Do not expose Electron's loopback API to the Internet.
