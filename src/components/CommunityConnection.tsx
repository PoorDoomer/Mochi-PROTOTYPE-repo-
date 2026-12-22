import { useState } from "react";
import { useApp } from "../core/Store";
import { api } from "../providers";
import { hostedOrigin, isMobile } from "../core/platform";
import {
  connectCommunity,
  sharedForum,
  type CommunitySession,
} from "../core/community";
import { translator } from "../core/i18n";

export function CommunityConnection() {
  const app = useApp(),
    t = translator(app.prefs.language),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [code, setCode] = useState("");
  const native = !!window.mochiDesktop || isMobile();
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!native && !app.user) return null;
  if (!native && location.origin !== hostedOrigin) return null;
  const hosted = sharedForum();
  if (native && !hosted && !hostedOrigin) return null;
  return (
    <section className="community-connection">
      <strong>
        {native
          ? hosted
            ? t("Shared Mochi community")
            : t("Local forum")
          : t("Connect desktop or mobile")}
      </strong>
      {native &&
        hosted &&
        (app.communityUser ? (
          <div className="row">
            {t("Connected as {name}", { name: app.communityUser.name })}
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  try {
                    await api("/pair/logout", { method: "POST", body: "{}" });
                  } finally {
                    connectCommunity(null);
                  }
                })
              }
            >
              {t("Disconnect")}
            </button>
          </div>
        ) : (
          <>
            <p>
              {t(
                "Read as a guest or sign in with your browser. Copy the one-time code back here to post. Your library stays on this device.",
              )}
            </p>
            {hostedOrigin && (
              <a
                className="button"
                href={hostedOrigin + "/auth/signin?return_to=/accounts"}
                target="_blank"
                rel="noreferrer"
              >
                {t("Get a code in your browser ↗")}
              </a>
            )}
            <form
              className="book-tools"
              onSubmit={(e) => {
                e.preventDefault();
                void perform(async () => {
                  const session = await api<CommunitySession>("/pair/redeem", {
                    method: "POST",
                    body: JSON.stringify({ code: code.trim() }),
                  });
                  connectCommunity(session);
                  setCode("");
                });
              }}
            >
              <input
                type="password"
                aria-label={t("One-time community code")}
                maxLength={40}
                placeholder={t("Paste one-time code")}
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button
                className="button primary"
                disabled={busy || !code.trim()}
              >
                {t("Connect")}
              </button>
            </form>
          </>
        ))}
      {!native && (
        <>
          <p>
            {t(
              "Use a private, single-use code to post in the same community from the Mochi app. It expires in five minutes. Never share this code.",
            )}
          </p>
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                const d = await api<{ code: string }>("/pair/code", {
                  method: "POST",
                  body: "{}",
                });
                setCode(d.code);
              })
            }
          >
            {code ? t("Create a new code") : t("Create connection code")}
          </button>
          {code && (
            <div className="book-tools">
              <input
                readOnly
                aria-label={t("Private connection code")}
                value={code}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="button"
                onClick={() =>
                  void perform(async () => {
                    await navigator.clipboard.writeText(code);
                    app.toast(t("Code copied. Paste it in the Mochi app."));
                  })
                }
              >
                {t("Copy code")}
              </button>
            </div>
          )}
        </>
      )}
      {native &&
        !!window.mochiDesktop &&
        !!hostedOrigin &&
        (!hosted || !app.communityUser) && (
          <button
            className="text-link"
            onClick={() => {
              localStorage.setItem("mochi.forum.local", String(hosted));
              connectCommunity(null);
            }}
          >
            {hosted
              ? t("Use this computer’s local forum")
              : t("Use shared community")}
          </button>
        )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
