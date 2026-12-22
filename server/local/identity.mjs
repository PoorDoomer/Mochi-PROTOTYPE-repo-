import { createHash } from "node:crypto";

const digest = (value) => createHash("sha256").update(value).digest("hex");
let oidcPromise;
const loadOidc = () => {
  oidcPromise ??= import("openid-client").catch((error) => {
    oidcPromise = undefined;
    throw error;
  });
  return oidcPromise;
};
const loopback = (hostname) =>
  hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1" || hostname === "[::1]";

export function parsePublicOrigin(value) {
  if (value === undefined || value === null || value === "") return null;
  const url = value instanceof URL ? new URL(value.href) : new URL(String(value));
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error(
      "MOCHI_PUBLIC_ORIGIN must be an origin only, such as https://mochi.example.com.",
    );
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && loopback(url.hostname))
  )
    throw Error(
      "MOCHI_PUBLIC_ORIGIN must use https:// (plain http:// is allowed only for loopback testing).",
    );
  return url;
}

export function parseIdentityConfig(env = {}, publicOrigin = null) {
  const issuerValue = env.MOCHI_IDENTITY_ISSUER;
  if (!issuerValue) return null;
  if (!publicOrigin)
    throw Error(
      "MOCHI_PUBLIC_ORIGIN is required when MOCHI_IDENTITY_ISSUER is configured.",
    );
  let issuer;
  try {
    issuer = new URL(issuerValue);
  } catch {
    throw Error("MOCHI_IDENTITY_ISSUER must be a valid issuer URL.");
  }
  if (
    issuer.username ||
    issuer.password ||
    issuer.search ||
    issuer.hash ||
    (issuer.protocol !== "https:" &&
      !(issuer.protocol === "http:" && loopback(issuer.hostname)))
  )
    throw Error(
      "MOCHI_IDENTITY_ISSUER must be an https URL (http loopback is allowed only for testing).",
    );
  const clientId =
    typeof env.MOCHI_IDENTITY_CLIENT_ID === "string"
      ? env.MOCHI_IDENTITY_CLIENT_ID.trim()
      : "";
  const clientSecret =
    typeof env.MOCHI_IDENTITY_CLIENT_SECRET === "string"
      ? env.MOCHI_IDENTITY_CLIENT_SECRET
      : "";
  if (!clientId || clientId.length > 512 || !clientSecret || clientSecret.length > 1024)
    throw Error(
      "MOCHI_IDENTITY_CLIENT_ID and MOCHI_IDENTITY_CLIENT_SECRET are required.",
    );
  const redirectValue =
    env.MOCHI_IDENTITY_REDIRECT_URI ||
    publicOrigin.origin + "/api/auth/identity/callback";
  let redirectUri;
  try {
    redirectUri = new URL(redirectValue);
  } catch {
    throw Error("MOCHI_IDENTITY_REDIRECT_URI must be a valid URL.");
  }
  if (
    redirectUri.origin !== publicOrigin.origin ||
    redirectUri.username ||
    redirectUri.password ||
    redirectUri.hash
  )
    throw Error(
      "MOCHI_IDENTITY_REDIRECT_URI must stay on the Mochi public origin.",
    );
  const ownerEmail =
    typeof env.MOCHI_IDENTITY_OWNER_EMAIL === "string"
      ? env.MOCHI_IDENTITY_OWNER_EMAIL.trim().toLowerCase()
      : "";
  if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))
    throw Error("MOCHI_IDENTITY_OWNER_EMAIL must be a valid email address.");
  const scopes =
    typeof env.MOCHI_IDENTITY_SCOPES === "string" && env.MOCHI_IDENTITY_SCOPES.trim()
      ? env.MOCHI_IDENTITY_SCOPES.trim()
      : "openid profile email";
  if (!scopes.split(/\s+/).includes("openid"))
    throw Error("MOCHI_IDENTITY_SCOPES must include openid.");
  return {
    issuer: issuer.href.replace(/\/+$/, ""),
    clientId,
    clientSecret,
    redirectUri: redirectUri.href,
    scopes,
    ownerEmail,
    allowInsecure: issuer.protocol === "http:",
  };
}

export function createIdentityClient(config) {
  let configurationPromise;
  async function configuration() {
    if (!configurationPromise) {
      const oidc = await loadOidc();
      const server = new URL(config.issuer);
      const auth = oidc.ClientSecretBasic(config.clientSecret);
      const discoveryOptions = config.allowInsecure
        ? { execute: [oidc.allowInsecureRequests] }
        : undefined;
      configurationPromise = oidc
        .discovery(server, config.clientId, undefined, auth, discoveryOptions)
        .catch((error) => {
          configurationPromise = undefined;
          throw error;
        });
    }
    return configurationPromise;
  }
  async function begin() {
    const oidc = await loadOidc();
    const client = await configuration();
    const verifier = oidc.randomPKCECodeVerifier();
    const challenge = await oidc.calculatePKCECodeChallenge(verifier);
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const url = oidc.buildAuthorizationUrl(client, {
      redirect_uri: config.redirectUri,
      scope: config.scopes,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      nonce,
    });
    return { url: url.href, state, nonce, verifier };
  }
  async function complete(currentUrl, transaction) {
    const oidc = await loadOidc();
    const client = await configuration();
    const tokens = await oidc.authorizationCodeGrant(client, currentUrl, {
      pkceCodeVerifier: transaction.verifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims?.sub)
      throw Error("The identity provider did not return a usable ID token.");
    let email = typeof claims.email === "string" ? claims.email : "";
    let name =
      typeof claims.name === "string"
        ? claims.name
        : typeof claims.preferred_username === "string"
          ? claims.preferred_username
          : "";
    let emailVerified = claims.email_verified === true;
    if (!email || !name) {
      const info = await oidc.fetchUserInfo(
        client,
        tokens.access_token,
        claims.sub,
      );
      if (!email && typeof info.email === "string") email = info.email;
      if (!name && typeof info.name === "string") name = info.name;
      if (info.email_verified === true) emailVerified = true;
    }
    return {
      subject: String(claims.sub),
      email: email.trim().toLowerCase(),
      name: name.trim(),
      emailVerified,
    };
  }
  return { begin, complete, configuration };
}

function stateCookie(secure, token, clear = false) {
  return `mochi_oidc=${token}; HttpOnly; SameSite=Lax; Path=/api/auth/identity; Max-Age=${
    clear ? 0 : 600
  }${secure ? "; Secure" : ""}`;
}

function cookieValue(request, name) {
  return (
    (request.headers.get("cookie") || "")
      .split(";")
      .map((value) => value.trim())
      .find((value) => value.startsWith(name + "="))
      ?.slice(name.length + 1) || ""
  );
}

function safeReturnTo(value, origin = null) {
  const fallback = "/community";
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/.test(value)
  )
    return fallback;
  if (!origin) return value;
  try {
    const resolved = new URL(value, origin.origin);
    if (resolved.origin !== origin.origin) return fallback;
    return resolved.pathname + resolved.search + resolved.hash;
  } catch {
    return fallback;
  }
}

export function createIdentityService({
  config,
  publicOrigin,
  db,
  auth,
  client = createIdentityClient(config),
}) {
  const secure = publicOrigin.protocol === "https:";
  db.exec(
    "CREATE TABLE IF NOT EXISTS identity_transactions(state TEXT PRIMARY KEY,verifier TEXT NOT NULL,nonce TEXT NOT NULL,return_to TEXT NOT NULL,expires INTEGER NOT NULL)",
  );
  const loginAttempts = new Map();
  function loginAllowed(key) {
    const now = Date.now();
    const recent = (loginAttempts.get(key) || []).filter(
      (stamp) => stamp > now - 60000,
    );
    if (recent.length >= 30) {
      loginAttempts.set(key, recent);
      return false;
    }
    recent.push(now);
    loginAttempts.set(key, recent);
    if (loginAttempts.size > 5000) {
      for (const [bucket, stamps] of loginAttempts)
        if (!stamps.some((stamp) => stamp > now - 60000))
          loginAttempts.delete(bucket);
    }
    return true;
  }
  const errorRedirect = () => {
    const response = new Response(null, {
      status: 302,
      headers: {
        Location: publicOrigin.origin + "/local-auth?error=identity",
        "Cache-Control": "no-store",
      },
    });
    response.headers.append("Set-Cookie", stateCookie(secure, "", true));
    return response;
  };
  async function login(request, context = {}) {
    const url = new URL(request.url);
    if (!loginAllowed(String(context.clientIp || "unknown")))
      return errorRedirect();
    const returnTo = safeReturnTo(url.searchParams.get("return_to"), publicOrigin);
    let transaction;
    try {
      transaction = await client.begin();
    } catch (error) {
      console.error("Identity sign-in start failed:", error?.message || error);
      return errorRedirect();
    }
    const now = Date.now();
    db.prepare("DELETE FROM identity_transactions WHERE expires<?").run(now);
    db.prepare(
      "INSERT INTO identity_transactions(state,verifier,nonce,return_to,expires) VALUES(?,?,?,?,?)",
    ).run(
      digest(transaction.state),
      transaction.verifier,
      transaction.nonce,
      returnTo,
      now + 600000,
    );
    const response = new Response(null, {
      status: 302,
      headers: {
        Location: transaction.url,
        "Cache-Control": "no-store",
      },
    });
    response.headers.append(
      "Set-Cookie",
      stateCookie(secure, transaction.state),
    );
    return response;
  }
  async function callback(request) {
    const url = new URL(request.url);
    const state = url.searchParams.get("state") || "";
    const cookieState = cookieValue(request, "mochi_oidc");
    if (
      !state ||
      state.length > 200 ||
      cookieState !== state ||
      url.searchParams.has("error")
    )
      return errorRedirect();
    const key = digest(state);
    const transaction = db
      .prepare(
        "SELECT verifier,nonce,return_to,expires FROM identity_transactions WHERE state=?",
      )
      .get(key);
    db.prepare("DELETE FROM identity_transactions WHERE state=?").run(key);
    if (!transaction || transaction.expires <= Date.now()) return errorRedirect();
    let profile;
    try {
      profile = await client.complete(url, {
        verifier: transaction.verifier,
        state,
        nonce: transaction.nonce,
      });
    } catch (error) {
      console.error("Identity callback failed:", error?.message || error);
      return errorRedirect();
    }
    let user;
    try {
      user = auth.upsertIdentityUser(profile);
    } catch (error) {
      console.error("Identity account mapping failed:", error?.message || error);
      return errorRedirect();
    }
    const session = auth.issueSession(user);
    const response = new Response(null, {
      status: 302,
      headers: {
        Location: new URL(transaction.return_to, publicOrigin.origin).href,
        "Cache-Control": "no-store",
      },
    });
    response.headers.append("Set-Cookie", session.cookie);
    response.headers.append("Set-Cookie", stateCookie(secure, "", true));
    return response;
  }
  return { login, callback, config };
}
