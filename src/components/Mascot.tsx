import { useApp } from "../core/Store";
export function Mascot() {
  const { prefs } = useApp();
  if (prefs.mascotStyle === "cat")
    return (
      <img
        className="cat-sticker"
        src="/assets/sprouts-1.webp"
        width={70}
        height={70}
        alt=""
      />
    );
  return (
    <svg
      viewBox="0 0 150 120"
      role="img"
      aria-label={
        prefs.mascotStyle === "bunny" ? "Sakura bunny" : "Happy mochi"
      }
      className="custom-mascot"
    >
      <ellipse
        cx="75"
        cy="105"
        rx="48"
        ry="7"
        fill="currentColor"
        opacity=".1"
      />
      {prefs.mascotStyle === "bunny" && (
        <>
          <ellipse
            cx="54"
            cy="31"
            rx="12"
            ry="29"
            fill="#fff4ec"
            stroke="#b688a3"
            strokeWidth="2"
          />
          <ellipse
            cx="95"
            cy="31"
            rx="12"
            ry="29"
            fill="#fff4ec"
            stroke="#b688a3"
            strokeWidth="2"
          />
          <path
            d="M54 14v27m41-27v27"
            stroke="#edb8cd"
            strokeWidth="7"
            strokeLinecap="round"
          />
        </>
      )}
      <path
        d="M26 82Q20 43 75 42Q129 43 124 82Q120 106 75 104Q30 106 26 82Z"
        fill="#fff4ec"
        stroke="#b688a3"
        strokeWidth="2"
      />
      <path
        d="M49 71q6 8 12 0m28 0q6 8 12 0M66 83q9 8 18 0"
        fill="none"
        stroke="#735867"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <ellipse cx="43" cy="81" rx="9" ry="5" fill="#efbdcb" />
      <ellipse cx="108" cy="81" rx="9" ry="5" fill="#efbdcb" />
      <text x="111" y="48" fontSize="23" fill="#c683a5">
        ✿
      </text>
    </svg>
  );
}
