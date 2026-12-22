const json = {
  "application/json": {
    schema: { type: "object", additionalProperties: true },
  },
};
const response = (description) => ({ description, content: json });
const get = (summary, security = false) => ({
  summary,
  ...(security ? { security: [{ session: [] }] } : {}),
  responses: {
    200: response("Successful response"),
    401: response("Sign in required"),
    403: response("Insufficient role"),
  },
});
const post = (summary, properties, required = [], security = false) => ({
  ...get(summary, security),
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties,
          required,
          additionalProperties: false,
        },
      },
    },
  },
  responses: {
    ...get(summary, security).responses,
    201: response("Created"),
    400: response("Invalid request"),
    429: response("Rate limited"),
  },
});
const string = { type: "string" },
  boolean = { type: "boolean" };
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Mochi API",
    version: "4.0.0",
    description:
      "Shared API for the hosted web app and local Node / Electron runtime. Personal libraries and files are device-local. Local authentication endpoints are available only in the local runtime.",
    license: { name: "MIT", url: "https://opensource.org/licenses/MIT" },
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Discovery" },
    { name: "Community" },
    { name: "Administration" },
    { name: "Local authentication" },
  ],
  components: {
    securitySchemes: {
      communityDevice: {
        type: "http",
        scheme: "bearer",
        description:
          "Forum-only device grant. Kept out of URLs, backups and sync.",
      },
      session: {
        type: "apiKey",
        in: "cookie",
        name: "mochi_session",
        description:
          "Local runtime signed HttpOnly session. Hosted Sites uses its trusted sign-in session.",
      },
    },
  },
  paths: {
    "/api/discussions/change": {
      post: post(
        "Edit or delete your own comment in an unlocked room",
        {
          work: string,
          scope: string,
          id: string,
          action: { enum: ["edit", "delete"] },
          body: string,
          spoiler: boolean,
        },
        ["work", "scope", "id", "action"],
        true,
      ),
    },
    "/api/pair/code": {
      post: post(
        "Create a five-minute one-time community code on the signed-in site",
        {},
        [],
        true,
      ),
    },
    "/api/pair/redeem": {
      post: post(
        "Redeem a connection code for a forum-only grant",
        { code: string },
        ["code"],
      ),
    },
    "/api/pair/logout": {
      post: {
        ...post("Revoke the current device grant", {}),
        security: [{ communityDevice: [] }],
      },
    },
    "/api/anime-map": {
      get: {
        ...get("Resolve one exact MAL anime mapping to Kitsu"),
        parameters: [
          {
            name: "mal",
            in: "query",
            required: true,
            schema: { type: "string", pattern: "^[1-9][0-9]{0,8}$" },
          },
        ],
      },
    },
    "/api/stream-ids": {
      get: {
        ...get(
          "Resolve one MAL anime id to the IMDb id stream addons accept",
        ),
        parameters: [
          {
            name: "mal",
            in: "query",
            required: true,
            schema: { type: "string", pattern: "^[1-9][0-9]{0,8}$" },
          },
        ],
      },
    },
    "/api/catalogs": {
      get: {
        ...get("Browse or search public acquisition catalogs"),
        parameters: [
          {
            name: "source",
            in: "query",
            required: true,
            schema: {
              enum: [
                "standardebooks",
                "archive",
                "arxiv",
                "europepmc",
                "openalex",
              ],
            },
          },
          { name: "q", in: "query", schema: string },
        ],
      },
    },
    "/api/books/file": {
      get: {
        ...get(
          "Resolve and stream a public EPUB with signature and host validation",
        ),
        parameters: [
          {
            name: "source",
            in: "query",
            required: true,
            schema: { enum: ["standardebooks", "archive"] },
          },
          { name: "id", in: "query", required: true, schema: string },
        ],
      },
    },
    "/api/papers/fulltext": {
      get: {
        ...get("Read Europe PMC open-access full text"),
        parameters: [
          { name: "id", in: "query", required: true, schema: string },
        ],
      },
    },
    "/api/discussions": {
      get: {
        ...get("Read source-independent work / chapter / episode comments"),
        parameters: [
          {
            name: "work",
            in: "query",
            required: true,
            schema: { type: "string", maxLength: 300 },
          },
          {
            name: "scope",
            in: "query",
            schema: { type: "string", default: "work" },
          },
          { name: "cursor", in: "query", schema: string },
        ],
      },
      post: post(
        "Post a comment; atomically create one shared room if needed",
        {
          work: { type: "string", maxLength: 300 },
          scope: { type: "string", maxLength: 100 },
          title: string,
          body: { type: "string", minLength: 2, maxLength: 8000 },
          spoiler: boolean,
          requestId: {
            type: "string",
            format: "uuid",
            description: "Retain this ID when retrying the same comment.",
          },
        },
        ["work", "body"],
        true,
      ),
    },
    "/api/session": { get: get("Current signed-in user and owner role") },
    "/api/manga": {
      get: {
        ...get(
          "Manga source search, details, chapter lists and page manifests",
        ),
        parameters: [
          {
            name: "source",
            in: "query",
            schema: {
              enum: [
                "mangadex",
                "mangapill",
                "weebcentral",
                "mangafreak",
                "mangakatana",
                "mangak",
                "asura",
                "mangastarz",
                "mangalek",
                "azora",
                "3asq",
                "arabtoons",
                "mangarabi",
                "procomic",
                "mangatime",
                "teamx",
                "webtoonfr",
                "mangaskai",
                "poseidonscans",
                "sushiscan",
                "mangascantrad",
                "ganganonline",
                "inmanga",
                "mangaoni",
                "mangaworld",
                "tuttoanimemanga",
                "kiryuu",
              ],
            },
          },
          {
            name: "action",
            in: "query",
            schema: { enum: ["search", "details", "chapters", "pages"] },
          },
          { name: "id", in: "query", schema: string },
          { name: "q", in: "query", schema: string },
          { name: "language", in: "query", schema: string },
          {
            name: "offset",
            in: "query",
            schema: { type: "integer", minimum: 0, maximum: 9900 },
          },
          {
            name: "quality",
            in: "query",
            schema: { enum: ["saver", "original"] },
          },
        ],
      },
    },
    "/api/manga/image": {
      get: {
        summary: "Read a bounded image from installed manga source image hosts",
        parameters: [
          {
            name: "url",
            in: "query",
            required: true,
            schema: { type: "string", format: "uri" },
          },
          {
            name: "w",
            in: "query",
            schema: { type: "integer", minimum: 160, maximum: 1600 },
          },
          {
            name: "format",
            in: "query",
            schema: { enum: ["auto", "webp", "avif"] },
          },
        ],
        responses: {
          200: {
            description:
              "Page image (maximum 12 MB), optionally transcoded to WebP/AVIF",
            content: {
              "image/jpeg": { schema: { type: "string", format: "binary" } },
              "image/webp": { schema: { type: "string", format: "binary" } },
              "image/avif": { schema: { type: "string", format: "binary" } },
            },
          },
          400: response("Unavailable page or rejected source host"),
        },
      },
    },
    "/api/image-hash": {
      get: {
        summary: "Return the SHA-256 of the original source page bytes",
        parameters: [
          {
            name: "url",
            in: "query",
            required: true,
            schema: { type: "string", format: "uri" },
          },
        ],
        responses: {
          200: {
            description: "Original page SHA-256",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { sha256: { type: "string" } },
                },
              },
            },
          },
          400: response("Unavailable page or rejected source host"),
        },
      },
    },
    "/api/image-meta": {
      get: {
        summary:
          "Read and cache pixel dimensions for up to 16 installed source images",
        parameters: [
          {
            name: "url",
            in: "query",
            required: true,
            schema: { type: "string", format: "uri" },
            description:
              "Repeat to request a batch; one URL returns dimensions directly, several return { items }.",
          },
        ],
        responses: {
          200: {
            description:
              "Image dimensions, or ordered { items } for a repeated-url batch",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    width: { type: "integer" },
                    height: { type: "integer" },
                    type: { type: "string" },
                    items: {
                      type: "array",
                      maxItems: 16,
                      items: {
                        type: "object",
                        properties: {
                          url: { type: "string" },
                          width: { type: "integer" },
                          height: { type: "integer" },
                          type: { type: "string" },
                          error: { type: "string" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          400: response("Unavailable page, rejected source host or oversized batch"),
        },
      },
    },
    "/api/search": {
      get: {
        ...get("Search built-in metadata catalogs"),
        parameters: [
          {
            name: "kind",
            in: "query",
            required: true,
            schema: {
              enum: ["anime", "manga", "book", "movie", "series", "paper"],
            },
          },
          {
            name: "q",
            in: "query",
            required: true,
            schema: { type: "string", maxLength: 150 },
          },
          {
            name: "page",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 0, maximum: 100, default: 0 },
          },
        ],
      },
    },
    "/api/addons/manifest": {
      post: post(
        "Validate an HTTPS Stremio / Mochi addon manifest",
        { endpoint: { type: "string", format: "uri" } },
        ["endpoint"],
      ),
    },
    "/api/addons/resource": {
      post: post(
        "Read catalog, metadata, stream or subtitle resources",
        {
          endpoint: string,
          resource: { enum: ["catalog", "meta", "stream", "subtitles"] },
          type: string,
          id: string,
          extra: string,
        },
        ["endpoint", "resource", "type", "id"],
      ),
    },
    "/api/opds": {
      post: post(
        "Fetch a public HTTPS OPDS 1 Atom catalog",
        { endpoint: string },
        ["endpoint"],
      ),
    },
    "/api/subtitle": {
      post: post("Read a bounded HTTPS subtitle file", { url: string }, [
        "url",
      ]),
    },
    "/api/anilist": {
      post: post(
        "Import a public AniList anime profile snapshot",
        { username: string },
        ["username"],
      ),
    },
    "/api/forum": {
      get: get("List discussions (newest 100)"),
      post: post(
        "Create a discussion attached to canonical media identity",
        {
          title: string,
          body: string,
          category: string,
          mediaId: string,
          mediaTitle: string,
          spoiler: boolean,
        },
        ["title", "body"],
        true,
      ),
    },
    "/api/forum/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: string }],
      get: get("Read a discussion and replies"),
    },
    "/api/forum/{id}/replies": {
      parameters: [{ name: "id", in: "path", required: true, schema: string }],
      post: post(
        "Reply to an unlocked discussion",
        { body: string },
        ["body"],
        true,
      ),
    },
    "/api/forum/{id}/vote": {
      parameters: [{ name: "id", in: "path", required: true, schema: string }],
      post: post("Toggle your vote", {}, [], true),
    },
    "/api/forum/{id}/report": {
      parameters: [{ name: "id", in: "path", required: true, schema: string }],
      post: post(
        "Report a discussion to the owner",
        { reason: string },
        ["reason"],
        true,
      ),
    },
    "/api/community/settings": { get: get("Read forum availability") },
    "/api/health": {
      get: get("Liveness: service status, version, uptime and monitoring flag"),
    },
    "/api/health/ready": {
      get: get("Readiness: database reachability; 503 when degraded"),
    },
    "/api/admin/metrics": {
      get: get(
        "Owner: bounded request, latency, stream and job monitoring snapshot",
        true,
      ),
    },
    "/api/admin": {
      get: get("Owner dashboard counts and moderation queue", true),
    },
    "/api/admin/settings": {
      post: post(
        "Owner: change forum availability",
        { forumEnabled: boolean },
        ["forumEnabled"],
        true,
      ),
    },
    "/api/admin/moderate": {
      post: post(
        "Owner: lock, delete, resolve, suspend a member or delete a reply",
        {
          id: string,
          action: {
            enum: [
              "lock",
              "delete",
              "resolve",
              "ban",
              "unban",
              "delete-reply",
            ],
          },
          locked: boolean,
          reason: string,
        },
        ["id", "action"],
        true,
      ),
    },
    "/api/site-info": {
      get: get("Public site name, operator and contact details"),
    },
    "/api/admin/claim": {
      post: post(
        "Claim owner access with a deployment-issued one-time token",
        { token: string },
        ["token"],
        true,
      ),
    },
    "/api/local-auth/status": {
      get: get("Local only: check whether owner setup is complete"),
    },
    "/api/local-auth/setup": {
      post: post(
        "Local only: create the first owner; requires startup setup code",
        { name: string, email: string, password: string, setupCode: string },
        ["name", "email", "password", "setupCode"],
      ),
    },
    "/api/local-auth/login": {
      post: post(
        "Local only: sign in to the forum",
        { email: string, password: string },
        ["email", "password"],
      ),
    },
    "/api/local-auth/register": {
      post: post(
        "Local only: create an account after owner setup",
        { name: string, email: string, password: string },
        ["name", "email", "password"],
      ),
    },
    "/api/local-auth/logout": {
      post: post("Local only: invalidate the current session", {}, []),
    },
  },
};

Object.assign(openapi.paths, {
  "/api/sync": {
    get: get("Read your private workspace snapshot", true),
    post: post(
      "Save with compare-and-swap version; 409 returns conflicting snapshot",
      { version: { type: "integer" }, snapshot: { type: "object" } },
      ["version", "snapshot"],
      true,
    ),
  },
  "/api/connections": {
    get: get("List verified provider names, never credentials", true),
    post: post(
      "Verify and store encrypted credentials, or disconnect",
      {
        provider: { enum: ["mal", "anilist", "zotero", "opds"] },
        token: { type: "string" },
        library: { type: "string" },
        endpoint: { type: "string" },
        username: { type: "string" },
        password: { type: "string" },
        disconnect: { type: "boolean" },
      },
      ["provider"],
      true,
    ),
  },
  "/api/trackers/import": {
    post: post(
      "Import a connected tracker or Zotero library",
      { provider: { type: "string" } },
      ["provider"],
      true,
    ),
  },
  "/api/trackers/write": {
    post: post(
      "Write completed episode/chapter counts to AniList or MAL",
      {
        provider: { type: "string" },
        id: { type: "integer" },
        progress: { type: "integer" },
        status: { type: "string" },
        kind: { type: "string" },
      },
      ["provider", "id", "progress", "status"],
      true,
    ),
  },
  "/api/opds/v2": {
    post: post(
      "Fetch a bounded OPDS 1 or 2 catalog; credentials only to configured origin",
      { endpoint: { type: "string" } },
      ["endpoint"],
    ),
  },
  "/api/opds/file": {
    get: get("Stream EPUB/PDF/TXT/CBZ acquisition, bounded to 100 MB"),
  },
  "/api/manga/addon": {
    post: post(
      "Validate and install schema v1 HTTP manga manifest",
      { endpoint: { type: "string" } },
      ["endpoint"],
    ),
  },
  "/api/manga/custom": { get: get("Fetch a declared manga addon resource") },
  "/api/source-health": {
    post: post(
      "Check source reachability and timestamp",
      { endpoint: { type: "string" } },
      ["endpoint"],
    ),
  },
  "/api/books/public": {
    get: get("Search Gutenberg public-domain book editions"),
  },
  "/api/papers/doi": {
    get: get("Resolve DOI metadata and OpenAlex open-access PDF"),
  },
  "/api/papers/zotero": { get: get("Import a public Zotero user library") },
  "/api/forum/subscriptions": {
    get: get("List followed discussion IDs", true),
    post: post(
      "Follow or unfollow a discussion",
      { id: { type: "string" }, follow: { type: "boolean" } },
      ["id", "follow"],
      true,
    ),
  },
});

openapi.paths["/api/sync"].post.responses[409] = response(
  "Another device updated this workspace; response includes version and snapshot for review",
);
openapi.paths["/api/native-torrent/stream"] = {
  get: {
    summary:
      "Desktop-only capability-protected MP4/WebM byte stream; start through the owned Electron bridge",
    parameters: [
      {
        name: "token",
        in: "query",
        required: true,
        schema: { type: "string" },
      },
      {
        name: "index",
        in: "query",
        required: true,
        schema: { type: "integer", minimum: 0 },
      },
      {
        name: "Range",
        in: "header",
        schema: { type: "string" },
        example: "bytes=0-1023",
      },
    ],
    responses: {
      200: {
        description: "Video stream",
        content: {
          "video/mp4": { schema: { type: "string", format: "binary" } },
          "video/webm": { schema: { type: "string", format: "binary" } },
        },
      },
      206: { description: "Partial byte range" },
      403: { description: "Invalid capability or origin" },
      416: { description: "Invalid range" },
    },
  },
};
