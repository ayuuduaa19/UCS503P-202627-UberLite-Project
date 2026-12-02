import { useAuth } from '../context/useAuth';
import { useRouter } from '../router/useRouter';
import { UserIcon, CarIcon, MapPinIcon, TagIcon } from './common/Icons';

export function PassengerDashboard() {
  const { user, logout } = useAuth();
  const { navigate } = useRouter();

  if (!user) return null;

  return (
    <div className="dashboard-container">
      <div className="dashboard-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div className="dashboard-title-group">
          <span className="brand-tag">Passenger Portal</span>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, marginTop: '4px' }}>{user.name}</h1>
          <p className="dashboard-subtitle text-muted text-sm">
            Passenger dashboard &bull; Manage your rides and transit requests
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

      <div className="passenger-grid">
        {/* Passenger Profile Card */}
        <div className="card dashboard-card">
          <div className="card-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 600 }}>
              <UserIcon size={16} />
              <span>Passenger profile</span>
            </h3>
          </div>
          <div className="card-body">
            <div className="info-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Full name</span>
                <span className="font-medium">{user.name}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Email</span>
                <span className="font-medium">{user.email}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Phone</span>
                <span className="font-medium tabular-nums">{user.phone || 'Not provided'}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Account role</span>
                <span className="brand-tag">{user.role}</span>
              </div>
              <div className="info-item" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                <span className="text-muted">Session</span>
                <span className="text-success font-medium">Authenticated</span>
              </div>
            </div>
          </div>
        </div>

        {/* Ride Quick Actions Card */}
        <div className="card dashboard-card">
          <div className="card-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 600 }}>
              <CarIcon size={16} />
              <span>Transit services</span>
            </h3>
          </div>
          <div className="card-body">
            <p className="card-desc text-muted text-sm" style={{ marginBottom: '1rem' }}>
              Request a ride, discover nearby drivers with proximity matching, and calculate transparent fares.
            </p>
            <div className="actions-list" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="action-feature-item" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <div className="sidebar-icon" style={{ marginTop: '2px' }}><MapPinIcon size={15} /></div>
                <div>
                  <strong className="text-sm">Proximity matching</strong>
                  <p className="text-muted text-xs">Matches with nearest available driver within 10 km corridor</p>
                </div>
              </div>
              <div className="action-feature-item" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <div className="sidebar-icon" style={{ marginTop: '2px' }}><TagIcon size={15} /></div>
                <div>
                  <strong className="text-sm">Fare estimation</strong>
                  <p className="text-muted text-xs">Formula: BaseFare + (Distance &times; RatePerKm)</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
