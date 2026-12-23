import { Component, type ReactNode } from "react";
import { translator } from "../core/i18n";

function savedLanguage() {
  try {
    const raw = localStorage.getItem("mochi.preferences");
    return raw ? (JSON.parse(raw) as { language?: string }).language : undefined;
  } catch {
    return undefined;
  }
}

export class ErrorBoundary extends Component<
  { children: ReactNode; language?: unknown; resetKey?: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: { resetKey?: string }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey)
      this.setState({ failed: false });
  }
  render() {
    const t = translator(this.props.language ?? savedLanguage());
    return this.state.failed ? (
      <div className="loading-garden" role="alert">
        <span className="mochi-orbit">✿</span>
        <h1>{t("A little bump in the journey")}</h1>
        <p>{t("Your library is still on this device. Reload to try again.")}</p>
        <button className="button primary" onClick={() => location.reload()}>
          {t("Reload Mochi")}
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
