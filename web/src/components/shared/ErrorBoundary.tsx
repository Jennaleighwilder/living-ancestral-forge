"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  readonly children: ReactNode;
  readonly rawEvidence: unknown;
}

interface State {
  readonly failed: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // React reports the component stack; the evidence remains rendered below.
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="projection-fallback" role="alert">
          <h2>Rich view unavailable</h2>
          <p>The verified record is still available as raw evidence.</p>
          <pre>{JSON.stringify(this.props.rawEvidence, null, 2)}</pre>
        </section>
      );
    }
    return this.props.children;
  }
}
