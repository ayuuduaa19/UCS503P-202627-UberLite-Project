import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { UserIcon, CarIcon } from '../common/Icons';

interface NavbarProps {
  onOpenAuth: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenAuth }) => {
  const { user, driver, isAuthenticated, logout } = useAuth();
  const { currentPath, navigate } = useRouter();

  const isPassengerView = isAuthenticated && (currentPath.startsWith('/passenger') || currentPath === '/');
  const isDriverView = isAuthenticated && currentPath.startsWith('/driver');

  return (
    <header className="navbar">
      <div className="navbar-container">
        <div className="brand-section" onClick={() => navigate(isAuthenticated ? (user?.role === 'DRIVER' ? '/driver' : '/passenger') : '/login')}>
          <div className="brand-logo">
            <span className="brand-name">Uber<span className="brand-accent">Lite</span></span>
          </div>
          <span className="brand-tag">v1.0</span>
        </div>

        {isAuthenticated && (
          <nav className="nav-links">
            {user?.role === 'PASSENGER' && (
              <button
                className={`nav-item ${isPassengerView ? 'active' : ''}`}
                onClick={() => navigate('/passenger')}
              >
                <span className="nav-icon"><UserIcon size={15} /></span>
                <span className="nav-text-desktop">Passenger Area</span>
                <span className="nav-text-mobile">Passenger</span>
              </button>
            )}
            {user?.role === 'DRIVER' && (
              <button
                className={`nav-item ${isDriverView ? 'active' : ''}`}
                onClick={() => navigate('/driver')}
              >
                <span className="nav-icon"><CarIcon size={15} /></span>
                <span className="nav-text-desktop">Driver Area</span>
                <span className="nav-text-mobile">Driver</span>
              </button>
            )}
          </nav>
        )}

        <div className="nav-actions">
          {isAuthenticated && user ? (
            <div className="user-profile-widget">
              <div className="user-badge">
                <span className="user-avatar">{user.name.charAt(0).toUpperCase()}</span>
                <div className="user-meta">
                  <span className="user-name">{user.name}</span>
                  <span className={`user-role-pill role-${user.role.toLowerCase()}`}>
                    {user.role} {driver ? `★ ${driver.rating.toFixed(1)}` : ''}
                  </span>
                </div>
              </div>
              <button className="btn btn-sm btn-outline" onClick={logout}>
                Sign out
              </button>
            </div>
          ) : (
            <div className="auth-buttons">
              <button className="btn btn-sm btn-primary" onClick={onOpenAuth}>
                Sign in
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
