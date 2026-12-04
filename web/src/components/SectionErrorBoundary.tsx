"use client";

import React from "react";

interface Props {
  title?: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

export default class SectionErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="card">
          {this.props.title && <h3>{this.props.title}</h3>}
          <div className="muted">This section could not be displayed right now.</div>
        </div>
      );
    }
    return this.props.children;
  }
}
