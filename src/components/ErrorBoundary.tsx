import { Component, type ReactNode } from "react";
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="loading-garden" role="alert">
        <span className="mochi-orbit">✿</span>
        <h1>A little bump in the journey</h1>
        <p>Your library is still on this device. Reload to try again.</p>
        <button className="button primary" onClick={() => location.reload()}>
          Reload Mochi
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
