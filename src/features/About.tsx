import { useEffect, useState } from "react";
import { BookOpen, ShieldCheck } from "lucide-react";
import { api } from "../providers";
import { useApp } from "../core/Store";
interface SiteInfo {
  name: string;
  operator: string;
  contactEmail: string;
  abuseEmail: string;
  privacyUrl: string;
  termsUrl: string;
}
const fallback: SiteInfo = {
  name: "Mochi",
  operator: "",
  contactEmail: "",
  abuseEmail: "",
  privacyUrl: "",
  termsUrl: "",
};
export function About() {
  const app = useApp();
  const [info, setInfo] = useState<SiteInfo>(fallback);
  useEffect(() => {
    let active = true;
    api<SiteInfo>("/site-info")
      .then((value) => {
        if (active) setInfo({ ...fallback, ...value });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const contact = info.contactEmail;
  const abuse = info.abuseEmail || info.contactEmail;
  return (
    <>
      <div className="intro-banner">
        <div>
          <span className="eyebrow">ABOUT THIS GARDEN</span>
          <h2>
            {info.operator
              ? `Mochi, hosted by ${info.operator}.`
              : "Mochi is an open-source media home."}
          </h2>
          <p>
            A cozy reader for manga, books, research and films, built in the
            open and self-hostable by anyone.
          </p>
        </div>
        <BookOpen size={54} strokeWidth={1} />
      </div>
      <div className="settings-columns">
        <section className="settings-section">
          <h2>Open source & self-hosting</h2>
          <p>
            Mochi’s source code is available under the MIT licence. Anyone can
            run their own instance; this deployment may add its own domain,
            accounts and moderation rules.
          </p>
          <div className="guide-actions">
            <a className="button" href="/mochi-source.zip" download>
              Download source
            </a>
            <button
              className="button"
              onClick={() => app.navigate("/developers")}
            >
              Developer garden
            </button>
          </div>
        </section>
        <section className="settings-section">
          <h2>What stays on your device</h2>
          <p>
            Your library, reading progress, downloads, appearance and
            annotations stay in this browser or app unless you choose to use
            optional cloud sync. Downloads are never uploaded.
          </p>
          <p>
            With an account, the community server stores your display name,
            sign-in identifier, posts, comments, votes, reports and any synced
            workspace snapshot so it can serve them back to you and other
            readers.
          </p>
        </section>
        <section className="settings-section">
          <h2>Community & moderation</h2>
          <p>
            Reading is open to everyone. Posting, replying, voting and
            reporting require an account. The site owner can lock or remove
            discussions, remove individual replies and suspend accounts that
            break the community guidelines.
          </p>
          <p>
            Use the Report button on a discussion or comment to flag something
            for review. Never post private information or spoilers without a
            warning.
          </p>
        </section>
        <section className="settings-section">
          <h2>Privacy, abuse & contact</h2>
          {contact ? (
            <p>
              Questions about this deployment or your account:{" "}
              <a href={"mailto:" + contact}>{contact}</a>.
            </p>
          ) : (
            <p>
              This deployment has not published a general contact address yet.
            </p>
          )}
          {abuse ? (
            <p>
              Report abuse or request content removal:{" "}
              <a href={"mailto:" + abuse}>{abuse}</a>.
            </p>
          ) : (
            <p>
              For abuse reports, use the Report button in the community or
              contact the site operator once a contact address is published.
            </p>
          )}
          <div className="guide-actions">
            {info.privacyUrl && (
              <a
                className="button"
                href={info.privacyUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ShieldCheck size={16} /> Privacy policy
              </a>
            )}
            {info.termsUrl && (
              <a
                className="button"
                href={info.termsUrl}
                target="_blank"
                rel="noreferrer"
              >
                Terms of use
              </a>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
