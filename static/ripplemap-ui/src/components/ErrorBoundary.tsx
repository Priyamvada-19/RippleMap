import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { RippleMark } from './RippleMark';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error
          ? error.message
          : 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: unknown): void {
    console.error('[RippleMap] Unhandled UI error:', error);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="rm-shell"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          minHeight: '100vh',
        }}
      >
        <div
          className="rm-glass-hero"
          style={{ maxWidth: 560, width: '100%', textAlign: 'left' }}
          role="alert"
        >
          <div className="rm-flex-center" style={{ gap: 10, marginBottom: 14 }}>
            <RippleMark size={30} />
            <span className="rm-badge rm-badge-critical rm-mono">
              <AlertTriangle size={11} aria-hidden="true" />
              <span>UI RECOVERY</span>
            </span>
          </div>
          <h1
            className="rm-editorial-heading"
            style={{ fontSize: 28, marginBottom: 8 }}
          >
            RippleMap encountered an unexpected error
          </h1>
          <p
            className="rm-muted"
            style={{ fontSize: 13.5, lineHeight: 1.55, marginBottom: 14 }}
          >
            The interface caught a runtime error so you do not see a blank screen. You can retry rendering or reload the page.
          </p>
          {this.state.errorMessage && (
            <div
              className="rm-card-compact rm-mono"
              style={{
                fontSize: 12,
                color: '#F8D4CC',
                background: 'rgba(199, 121, 104, 0.2)',
                borderColor: 'rgba(214, 134, 116, 0.48)',
                marginBottom: 16,
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}
          <div className="rm-flex-center" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="rm-btn rm-btn-primary"
              onClick={this.handleReload}
            >
              <RefreshCw size={14} />
              <span>Retry Rendering</span>
            </button>
            <button
              type="button"
              className="rm-btn"
              onClick={() => window.location.reload()}
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
