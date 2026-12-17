import { useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Addon } from "../core/types";
import { Modal } from "../components/ui";
import { TORRENTIO_CONFIGURE } from "../providers/stremio";
import {
  configuredTorrentio,
  torrentioSettings,
  torrentioEndpoint,
} from "../providers/torrentio";

const playbackServices = [
  ["realdebrid", "Real-Debrid"],
  ["torbox", "TorBox"],
  ["alldebrid", "AllDebrid"],
  ["premiumize", "Premiumize"],
  ["debridlink", "Debrid-Link"],
  ["easydebrid", "EasyDebrid"],
  ["offcloud", "Offcloud"],
  ["putio", "Put.io"],
  ["highway", "Highway"],
] as const;

export function TorrentioSetup({
  addon,
  onSave,
  onClose,
}: {
  addon?: Addon;
  onSave: (addon: Addon) => void;
  onClose: () => void;
}) {
  const [settings, setSettings] = useState(() => {
    try {
      return torrentioSettings(
        addon?.endpoint || "https://torrentio.strem.fun/manifest.json",
      );
    } catch {
      return new Map<string, string>();
    }
  });
  const [link, setLink] = useState(""),
    [error, setError] = useState("");
  const [service, setService] = useState<string>(
    () => playbackServices.find(([key]) => settings.has(key))?.[0] || "",
  );
  const change = (key: string, value: string) =>
    setSettings((old) => {
      const next = new Map(old);
      value ? next.set(key, value) : next.delete(key);
      return next;
    });
  return (
    <Modal title="Configure Torrentio in Mochi" onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          try {
            if (!link.trim() && service && !settings.get(service)?.trim())
              throw new Error(
                "Enter your streaming service key, or use direct streams without a service key.",
              );
            const next = configuredTorrentio(
              addon,
              link.trim() || torrentioEndpoint(settings),
            );
            onSave(next);
            onClose();
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <p>Save directly into Mochi. Safari does not need the Stremio app.</p>
        <label className="field-label">
          Streaming service
          <select
            aria-label="Torrentio playback service"
            value={service}
            onChange={(e) => {
              const value = e.target.value;
              setService(value);
              setSettings((old) => {
                const next = new Map(old);
                for (const [key] of playbackServices)
                  if (key !== value) next.delete(key);
                return next;
              });
              setError("");
            }}
          >
            <option value="">Direct streams · no service key</option>
            {playbackServices.map(([key, name]) => (
              <option key={key} value={key}>
                {name} · your account
              </option>
            ))}
          </select>
        </label>
        {service && (
          <label className="field-label">
            Streaming service key
            <input
              aria-label="Torrentio streaming service key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={1400}
              value={settings.get(service) || ""}
              onChange={(e) => {
                change(service, e.target.value.trim());
                setError("");
              }}
            />
          </label>
        )}
        <p className="small-note">
          Mochi’s web app is the reader; video plays in Mochi Desktop,
          Mochi for Android and Mochi for iOS. A supported streaming service
          can return HTTPS links for Mochi’s own player; it requires your own
          account and may require a paid plan. Configured links stay in local
          storage and are excluded from backups and sync. No account or key is
            bundled.
        </p>
        <label className="field-label">
          Stream order
          <select
            aria-label="Torrentio stream order"
            value={settings.get("sort") || "quality"}
            onChange={(e) => change("sort", e.target.value)}
          >
            <option value="quality">Quality, then availability</option>
            <option value="qualitysize">Quality, then size</option>
            <option value="seeders">Availability</option>
            <option value="size">Size</option>
          </select>
        </label>
        <label className="field-label">
          Results per quality (optional)
          <input
            aria-label="Torrentio result limit"
            type="number"
            min="1"
            max="999"
            value={settings.get("limit") || ""}
            onChange={(e) => change("limit", e.target.value)}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={(settings.get("qualityfilter") || "")
              .split(",")
              .includes("cam")}
            onChange={(e) => {
              const values = new Set(
                (settings.get("qualityfilter") || "")
                  .split(",")
                  .filter(Boolean),
              );
              for (const key of ["cam", "scr"])
                e.target.checked ? values.add(key) : values.delete(key);
              change("qualityfilter", [...values].join(","));
            }}
          />{" "}
          Hide camera recordings and screeners
        </label>
        <details className="guide-topic">
          <summary>
            Import an existing configuration or connect a streaming service
          </summary>
          <p>
            On Torrentio’s page, choose your settings and use{" "}
            <strong>Copy Link</strong>. Its Install button opens Stremio, so use
            the copied link here instead.
          </p>
          <a
            className="text-link"
            href={TORRENTIO_CONFIGURE}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open official settings <ExternalLink size={14} />
          </a>
          <label className="field-label">
            Copied Torrentio link
            <input
              aria-label="Copied Torrentio link"
              type="password"
              autoComplete="off"
              value={link}
              maxLength={4096}
              placeholder="https://…/manifest.json or stremio://…"
              onChange={(e) => {
                setLink(e.target.value);
                setError("");
              }}
            />
          </label>
          <p className="small-note">
            A copied link replaces the options above and preserves all its
            settings. Keep links private. Each device needs its own setup.
          </p>
        </details>
        <p className="small-note">
          Saving settings does not guarantee source availability; Mochi checks
          streams when you open a title in the Mochi apps.
          </p>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button className="button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" type="submit">
            Save in Mochi
          </button>
        </div>
      </form>
    </Modal>
  );
}
