import { Mascot } from "./Mascot";
export function Loading({
  label = "A little world is taking shape…",
}: {
  label?: string;
}) {
  return (
    <div className="loading-garden" role="status" aria-label={label}>
      <div className="mascot-loading" aria-hidden="true">
        <Mascot />
        <span className="mascot-loading-spark">✦</span>
      </div>
      <p>{label}</p>
      <div className="skeleton-row">
        {[0, 1, 2, 3].map((i) => (
          <div className="skeleton-card" key={i} />
        ))}
      </div>
    </div>
  );
}
