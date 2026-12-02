import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RouterProvider, useRouter } from './context/RouterContext';
import { Layout } from './components/layout/Layout';
import { PassengerArea } from './components/passenger/PassengerArea';
import { DriverArea } from './components/driver/DriverArea';
import { AuthModal } from './components/auth/AuthModal';
import { AuthPage } from './components/auth/AuthPage';
import './App.css';

const MainAppContent: React.FC = () => {
  const { currentPath, navigate } = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const isAuthPage = currentPath === '/login' || currentPath === '/register';
  const isDriverArea = currentPath.startsWith('/driver');

  // Enforce authentication on every route:
  // If anyone accesses any page without login, redirect to /login
  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated) {
      if (!isAuthPage) {
        navigate('/login');
      }
    } else if (user) {
      // Authenticated users accessing login/register or root are redirected to their portal
      if (isAuthPage || currentPath === '/' || currentPath === '') {
        navigate(user.role === 'DRIVER' ? '/driver' : '/passenger');
      } else if (user.role === 'PASSENGER' && isDriverArea) {
        navigate('/passenger');
      } else if (user.role === 'DRIVER' && !isDriverArea) {
        navigate('/driver');
      }
    }
  }, [isAuthenticated, isLoading, user, isAuthPage, isDriverArea, currentPath, navigate]);

  if (isLoading) {
    return (
      <div className="auth-page-container" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
          <span className="status-dot"></span>
          <span>Verifying authentication…</span>
        </div>
      </div>
    );
  }

  // If unauthenticated, only render the AuthPage
  if (!isAuthenticated && !isAuthPage) {
    return (
      <Layout onOpenAuth={() => navigate('/login')}>
        <AuthPage initialMode="login" />
      </Layout>
    );
  }

  return (
    <Layout onOpenAuth={() => navigate('/login')}>
      {isAuthPage ? (
        <AuthPage initialMode={currentPath === '/register' ? 'register' : 'login'} />
      ) : isDriverArea ? (
        <DriverArea onOpenAuth={() => navigate('/login')} />
      ) : (
        <PassengerArea onOpenAuth={() => navigate('/login')} />
      )}

      <AuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />
    </Layout>
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('UberLite UI Error Boundary caught an error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '2rem', textAlign: 'center', maxWidth: '600px', margin: '4rem auto', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 600 }}>Something went wrong</h2>
          <p style={{ color: 'var(--text-muted)', margin: '1rem 0' }}>{this.state.error?.message || 'An unexpected rendering error occurred.'}</p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="btn btn-primary btn-sm"
          >
            Reload application
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RouterProvider>
          <MainAppContent />
        </RouterProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
