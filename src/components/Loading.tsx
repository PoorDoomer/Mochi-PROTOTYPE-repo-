import { Mascot } from "./Mascot";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
export function Loading({ label }: { label?: string }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const text = label ?? t("A little world is taking shape…");
  return (
    <div className="loading-garden" role="status" aria-label={text}>
      <div className="mascot-loading" aria-hidden="true">
        <Mascot />
        <span className="mascot-loading-spark">✦</span>
      </div>
      <p dir="auto">{text}</p>
      <div className="skeleton-row">
        {[0, 1, 2, 3].map((i) => (
          <div className="skeleton-card" key={i} />
        ))}
      </div>
    </div>
  );
}
