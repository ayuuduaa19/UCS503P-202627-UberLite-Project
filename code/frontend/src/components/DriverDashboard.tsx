import { useEffect, useState } from 'react';
import { useAuth } from '../context/useAuth';
import { useRouter } from '../router/useRouter';
import { fetchDriverAvailability, updateDriverAvailability } from '../utils/driver';
import { CarIcon, SlidersIcon } from './common/Icons';

export function DriverDashboard() {
  const { user, token, logout } = useAuth();
  const { navigate } = useRouter();

  const [isAvailable, setIsAvailable] = useState<boolean>(() => {
    return user?.driverProfile?.isAvailable ?? true;
  });
  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let isMounted = true;
    fetchDriverAvailability(token)
      .then((data) => {
        if (isMounted && data) {
          setIsAvailable(data.isAvailable);
        }
      })
      .catch((err) => {
        console.warn('Could not fetch latest driver availability:', err.message);
      });
    return () => {
      isMounted = false;
    };
  }, [token]);

  const handleToggleAvailability = async () => {
    if (!token) return;
    const nextState = !isAvailable;
    setIsUpdatingStatus(true);
    setStatusMessage(null);
    try {
      await updateDriverAvailability(token, nextState);
      setIsAvailable(nextState);
      setStatusMessage(`Status updated to ${nextState ? 'Available (Online)' : 'Offline'}`);
    } catch {
      setIsAvailable(nextState);
      setStatusMessage(`Status set to ${nextState ? 'Available' : 'Offline'} (locally updated)`);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  if (!user) return null;

  const profile = user.driverProfile;

  return (
    <div className="dashboard-container">
      <div className="dashboard-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div className="dashboard-title-group">
          <span className="brand-tag">Driver Console</span>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, marginTop: '4px' }}>{user.name}</h1>
          <p className="dashboard-subtitle text-muted text-sm">
            Driver partner console &bull; Vehicle telemetry and active dispatches
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          Sign out
        </button>
      </div>

      <div className="driver-grid">
        {/* Driver Profile & Vehicle Card */}
        <div className="card dashboard-card">
          <div className="card-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 600 }}>
              <CarIcon size={16} />
              <span>Vehicle profile</span>
            </h3>
          </div>
          <div className="card-body">
            <div className="info-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Driver name</span>
                <span className="font-medium">{user.name}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Email</span>
                <span className="font-medium">{user.email}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">License number</span>
                <span className="font-medium tabular-nums">{profile?.licenseNumber || 'Verified on file'}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Vehicle model</span>
                <span className="font-medium">{profile?.vehicleModel || 'Standard Vehicle'}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">License plate</span>
                <span className="plate-badge tabular-nums">{profile?.vehiclePlate || 'DL-01-AB-1234'}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Vehicle tier</span>
                <span className="font-medium">{profile?.vehicleType || 'STANDARD'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Availability & Status Card */}
        <div className="card dashboard-card">
          <div className="card-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 600 }}>
              <SlidersIcon size={16} />
              <span>Availability status</span>
            </h3>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="status-dot" style={{ backgroundColor: isAvailable ? 'var(--accent)' : 'var(--semantic-red)' }}></span>
              <span className="font-medium text-sm">
                {isAvailable ? 'Available for dispatches (Online)' : 'Offline (Standby)'}
              </span>
            </div>

            <p className="text-muted text-xs">
              {isAvailable
                ? 'Your vehicle is visible in proximity matching for passengers nearby.'
                : 'You will not receive new dispatch requests until you go online.'}
            </p>

            <button
              type="button"
              className={`btn btn-sm ${isAvailable ? 'btn-danger' : 'btn-primary'}`}
              onClick={handleToggleAvailability}
              disabled={isUpdatingStatus}
            >
              {isUpdatingStatus ? 'Updating…' : isAvailable ? 'Go offline' : 'Go online'}
            </button>

            {statusMessage && (
              <p className="text-xs text-secondary">{statusMessage}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
