import { body, json, safeUrl, readLimited, identity } from "./security.mjs";

function configuration(request, env) {
  if (!env.MOCHI_MEDIA_SERVICE_URL || !env.MOCHI_MEDIA_SERVICE_KEY) return null;
  const raw = new URL(env.MOCHI_MEDIA_SERVICE_URL);
  const local =
    env.DEV_AUTH === "true" &&
    new URL(request.url).hostname === "127.0.0.1" &&
    raw.protocol === "http:" &&
    raw.hostname === "127.0.0.1" &&
    !raw.username &&
    !raw.password;
  const url = local ? raw : safeUrl(raw.href);
  if (
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    env.MOCHI_MEDIA_SERVICE_KEY.length < 32
  )
    throw Error("The media service configuration is invalid.");
  return { url: url.origin, key: env.MOCHI_MEDIA_SERVICE_KEY, local };
}
export async function mediaRelay(request, env) {
  const path = new URL(request.url).pathname;
  const localMedia = path.startsWith("/api/playback-service/media/");
  if (
    !localMedia &&
    !["/api/playback-service", "/api/playback-service/session"].includes(path)
  )
    return null;
  const config = configuration(request, env);
  if (localMedia) {
    if (!config?.local)
      return json({ error: "Local media transport is unavailable." }, 404);
    if (!["GET", "HEAD"].includes(request.method))
      return json({ error: "Method not allowed." }, 405);
    const suffix = path.slice("/api/playback-service/media/".length),
      url = new URL(request.url);
    if (
      !/^[a-f0-9]{48}\/[a-z0-9.-]+$/.test(suffix) ||
      !url.searchParams.get("token")?.match(/^[a-f0-9]{64}$/)
    )
      throw Error("Invalid local media resource.");
    const response = await fetch(
      config.url + "/v1/media/" + suffix + url.search,
      {
        method: request.method,
        headers: {
          ...(request.headers.has("range")
            ? { Range: request.headers.get("range") }
            : {}),
          Origin: url.origin,
        },
        redirect: "manual",
        signal: request.signal,
      },
    );
    if (response.ok && request.method === "GET" && suffix.endsWith(".m3u8")) {
      const playlist = await readLimited(response, 3 * 1024 * 1024),
        headers = new Headers(response.headers);
      headers.delete("content-length");
      headers.delete("transfer-encoding");
      return new Response(
        playlist.replaceAll(
          config.url + "/v1/media/",
          url.origin + "/api/playback-service/media/",
        ),
        { status: response.status, headers },
      );
    }
    return response;
  }
  if (path === "/api/playback-service" && request.method === "GET")
    return json({
      configured: !!config,
      service: config ? "Mochi media" : null,
    });
  if (request.method !== "POST")
    return json({ error: "Method not allowed." }, 405);
  if (!config)
    return json(
      {
        error:
          "Mochi’s media service is not connected yet. A Node/FFmpeg server is required.",
      },
      503,
    );
  const p = await body(request);
  if (!["create", "status", "select", "audio", "delete"].includes(p.operation))
    throw Error("Unknown playback operation.");
  const payload =
    p.operation === "create"
      ? {
          infoHash: p.infoHash,
          fileIdx: p.fileIdx,
          filename: p.filename,
          supportedCodecs: p.supportedCodecs,
          forceHls: p.forceHls === true,
          id: p.id,
          token: p.token,
        }
      : {
          operation: p.operation,
          id: p.id,
          token: p.token,
          ...(p.operation === "status"
            ? { wait: p.wait === true, state: p.state }
            : {}),
          ...(p.operation === "select" ? { fileIdx: p.fileIdx } : {}),
          ...(p.operation === "audio" ? { audioIndex: p.audioIndex } : {}),
        };
  if (p.operation === "create") {
    const actor =
      identity(request, env)?.id ||
      "guest:" + (request.headers.get("cf-connecting-ip") || "shared");
    const hmac = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(config.key),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    payload.client = Array.from(
      new Uint8Array(
        await crypto.subtle.sign("HMAC", hmac, new TextEncoder().encode(actor)),
      ),
    )
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  const response = await fetch(
    config.url + (p.operation === "create" ? "/v1/sessions" : "/v1/session"),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.key,
      },
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    },
  );
  if (response.status >= 300 && response.status < 400)
    throw Error(
      "The media service redirected. Check its configured HTTPS origin.",
    );
  let data;
  try {
    data = JSON.parse(await readLimited(response, 3 * 1024 * 1024));
  } catch {
    throw Error("The media service returned an invalid response.");
  }
  if (!response.ok)
    return json(
      {
        error:
          typeof data.error === "string"
            ? data.error
            : "The media service is unavailable.",
      },
      [400, 403, 409, 429, 503].includes(response.status)
        ? response.status
        : 502,
    );
  for (const field of ["source", "hlsSource"])
    if (data[field]) {
      const url = new URL(data[field]);
      if (
        url.origin !== config.url ||
        url.username ||
        url.password ||
        !url.pathname.startsWith("/v1/media/")
      )
        throw Error("The media service returned an invalid playback origin.");
      if (config.local)
        data[field] =
          new URL(request.url).origin +
          "/api/playback-service/media/" +
          url.pathname.slice("/v1/media/".length) +
          url.search;
    }
  return json(data);
}
