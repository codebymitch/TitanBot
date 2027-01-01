import React from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';

function BrokenShieldGlitchIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path
        d="M18 3L6 8.2V17.4C6 25.1 11.1 31.8 18 34C24.9 31.8 30 25.1 30 17.4V8.2L18 3Z"
        fill="rgba(248, 113, 113, 0.14)"
        stroke="#F5C418"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 8.5L15 17.5H21L16.5 26.5"
        stroke="#F87171"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandedErrorPage({
  title = 'Something went wrong',
  description = 'An unexpected hiccup interrupted this screen. Your server configuration is safe—try refreshing or return home.',
  trace = 'ERR_DASHBOARD_RUNTIME',
  onRetry,
  onHome,
}) {
  const handleHome = () => {
    if (onHome) return onHome();
    window.location.assign('/');
  };

  const handleRetry = () => {
    if (onRetry) return onRetry();
    window.location.reload();
  };

  return (
    <div className="fa-error-screen" role="alert">
      <div className="fa-error-card">
        <div className="fa-error-icon">
          <BrokenShieldGlitchIcon />
        </div>
        <h1>{String(title || 'Something went wrong')}</h1>
        <p>{String(description || '')}</p>
        {trace ? <div className="fa-error-trace">{String(trace)}</div> : null}
        <div className="fa-error-actions">
          <button type="button" className="sapphire-blue-btn btn-3d" onClick={handleRetry}>
            <RotateCcw size={15} />
            <span>Try Again</span>
          </button>
          <button type="button" className="sapphire-ghost-btn" onClick={handleHome}>
            <ArrowLeft size={15} />
            <span>Return Home</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function NotFoundPage({ path = '', onHome }) {
  return (
    <BrandedErrorPage
      title="404 — Page Not Found"
      description="That route slipped into the void. Check the address or head back to the Fallen Angel home page."
      trace={path ? `404 • ${path}` : '404 • ROUTE_NOT_FOUND'}
      onRetry={() => window.history.back()}
      onHome={onHome}
    />
  );
}

export class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('FallenAngel UI boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const msg = String(this.state.error?.message || 'Unexpected render error').slice(0, 80);
      return (
        <BrandedErrorPage
          title="Something went wrong"
          description="A visual component crashed cleanly without affecting your Discord server. Hit Try Again to recover."
          trace={`TRACE • ${msg}`}
          onRetry={() => {
            this.setState({ hasError: false, error: null });
          }}
          onHome={() => {
            this.setState({ hasError: false, error: null });
            window.location.assign('/');
          }}
        />
      );
    }
    return this.props.children;
  }
}
