import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { apiClient } from '../../api/client';
import type { VehicleType } from '../../types';
import { UserIcon, CarIcon } from '../common/Icons';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialMode }) => {
  const { login, register, isAuthenticated, user } = useAuth();
  const { currentPath, navigate, setActiveTab } = useRouter();

  const isRegisterRoute = initialMode === 'register' || currentPath === '/register';
  const [mode, setMode] = useState<'login' | 'register'>(isRegisterRoute ? 'register' : 'login');
  const [role, setRole] = useState<'PASSENGER' | 'DRIVER'>('PASSENGER');

  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('STANDARD');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [vehicleColor, setVehicleColor] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (currentPath === '/register') {
      setMode('register');
    } else if (currentPath === '/login') {
      setMode('login');
    }
  }, [currentPath]);

  // If already authenticated, redirect to appropriate portal
  useEffect(() => {
    if (isAuthenticated && user) {
      if (user.role === 'DRIVER') {
        navigate('/driver');
      } else {
        navigate('/passenger');
      }
    }
  }, [isAuthenticated, user, navigate]);

  const handleModeSwitch = (newMode: 'login' | 'register') => {
    setMode(newMode);
    setErrorMessage(null);
    navigate(newMode === 'login' ? '/login' : '/register');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);

    try {
      let resolvedRole: 'PASSENGER' | 'DRIVER' = role;
      if (mode === 'login') {
        await login(email, password);
        const stored = apiClient.getStoredUser();
        if (stored?.user?.role) {
          resolvedRole = stored.user.role as 'PASSENGER' | 'DRIVER';
        }
      } else {
        await register({
          email,
          password,
          name,
          phone: phone || undefined,
          role,
          licenseNumber: role === 'DRIVER' ? licenseNumber : undefined,
          vehicleType: role === 'DRIVER' ? vehicleType : undefined,
          vehicleModel: role === 'DRIVER' ? vehicleModel : undefined,
          vehiclePlate: role === 'DRIVER' ? vehiclePlate : undefined,
          vehicleColor: role === 'DRIVER' ? vehicleColor : undefined,
        });
      }

      if (resolvedRole === 'DRIVER') {
        navigate('/driver');
        setActiveTab('status');
      } else {
        navigate('/passenger');
        setActiveTab('book');
      }
    } catch (err: any) {
      const msg =
        (Array.isArray(err.details) && err.details[0]?.message) ||
        err.message ||
        'Authentication failed. Please check your credentials.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePresetFill = (presetRole: 'PASSENGER' | 'DRIVER') => {
    handleModeSwitch('login');
    setErrorMessage(null);
    if (presetRole === 'PASSENGER') {
      setEmail('alice.passenger@uberlite.local');
      setPassword('password123');
    } else {
      setEmail('rajesh.driver@uberlite.local');
      setPassword('password123');
    }
  };

  return (
    <div className="auth-page-container">
      <div className="auth-page-card card">
        <div className="auth-page-header">
          <div className="brand-tag">Authentication</div>
          <h2>{mode === 'login' ? 'Sign in to UberLite' : 'Create an account'}</h2>
          <p className="text-muted text-sm">
            {mode === 'login'
              ? 'Enter your credentials to access your dispatch console'
              : 'Register as a passenger or driver partner'}
          </p>
        </div>

        {/* Mode Segmented Switcher */}
        <div className="auth-tab-buttons" style={{ marginTop: '1rem', marginBottom: '1.25rem' }}>
          <button
            type="button"
            className={`auth-tab-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => handleModeSwitch('login')}
          >
            Sign in
          </button>
          <button
            type="button"
            className={`auth-tab-btn ${mode === 'register' ? 'active' : ''}`}
            onClick={() => handleModeSwitch('register')}
          >
            Create account
          </button>
        </div>

        {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

        <form onSubmit={handleSubmit} className="auth-form-body">
          {mode === 'register' && (
            <div className="role-toggle-group" style={{ marginBottom: '1rem' }}>
              <label className="section-label">Account type</label>
              <div className="role-buttons">
                <button
                  type="button"
                  className={`btn-role ${role === 'PASSENGER' ? 'active' : ''}`}
                  onClick={() => setRole('PASSENGER')}
                >
                  <UserIcon size={14} />
                  <span>Passenger</span>
                </button>
                <button
                  type="button"
                  className={`btn-role ${role === 'DRIVER' ? 'active' : ''}`}
                  onClick={() => setRole('DRIVER')}
                >
                  <CarIcon size={14} />
                  <span>Driver</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div className="form-group">
              <label>Full name</label>
              <input
                type="text"
                className="form-control"
                placeholder="Anshika Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="form-group">
            <label>Email address</label>
            <input
              type="email"
              className="form-control"
              placeholder="user@uberlite.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label>Password</label>
            <input
              type="password"
              className="form-control"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {mode === 'register' && (
            <div className="form-group">
              <label>Phone number (optional)</label>
              <input
                type="tel"
                className="form-control"
                placeholder="+91 9876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          )}

          {mode === 'register' && role === 'DRIVER' && (
            <div className="driver-register-extra" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.875rem', marginTop: '0.875rem' }}>
              <span className="section-label">Vehicle & license details</span>

              <div className="form-group">
                <label>Driving license number</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="DL-04-2023-0012345"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label>Vehicle tier</label>
                <select
                  className="form-control"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                >
                  <option value="STANDARD">Standard</option>
                  <option value="PREMIUM">Premium</option>
                  <option value="XL">Uber XL</option>
                </select>
              </div>

              <div className="form-group">
                <label>Vehicle model</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Hyundai Aura"
                  value={vehicleModel}
                  onChange={(e) => setVehicleModel(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label>License plate number</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="DL-01-AB-1234"
                  value={vehiclePlate}
                  onChange={(e) => setVehiclePlate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label>Vehicle color</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Silver Metallic"
                  value={vehicleColor}
                  onChange={(e) => setVehicleColor(e.target.value)}
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-block btn-lg"
            disabled={isLoading}
            style={{ marginTop: '0.75rem' }}
          >
            {isLoading ? 'Processing…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {mode === 'login' && (
          <div className="demo-credentials-box">
            <span className="text-xs text-muted">Quick test accounts:</span>
            <div className="demo-credentials-buttons">
              <button
                type="button"
                className="btn btn-xs btn-outline"
                onClick={() => handlePresetFill('PASSENGER')}
              >
                Alice (Passenger)
              </button>
              <button
                type="button"
                className="btn btn-xs btn-outline"
                onClick={() => handlePresetFill('DRIVER')}
              >
                Rajesh (Driver)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
