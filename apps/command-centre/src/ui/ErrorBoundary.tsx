import { Component, type ReactNode } from "react";

interface Props {
  /** Shown instead of the children after one of them failed to render. */
  readonly fallback: ReactNode;
  readonly children: ReactNode;
}

interface State {
  readonly failed: boolean;
}

/**
 * Replaces the interface with a fixed message when rendering fails. The
 * error itself is neither shown nor logged: it may quote data.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
