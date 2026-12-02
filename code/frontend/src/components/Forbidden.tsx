import { useAuth } from '../context/useAuth';
import { Link } from '../router/RouterContext';
import type { Role } from '../types/auth';
import { getDashboardRouteForRole } from '../utils/auth';

interface ForbiddenProps {
  attemptedRole?: Role;
  userRole?: Role;
}

export function Forbidden({ attemptedRole, userRole }: ForbiddenProps) {
  const { user } = useAuth();
  const effectiveRole = userRole || user?.role;
  const dashboardRoute = effectiveRole ? getDashboardRouteForRole(effectiveRole) : '/login';

  return (
    <div className="card forbidden-card text-center empty-pad" role="alert">
      <h2>Access restricted</h2>
      <p className="text-muted text-sm mt-3" style={{ maxWidth: '420px', margin: '0.75rem auto' }}>
        {effectiveRole === 'PASSENGER' && attemptedRole === 'DRIVER'
          ? 'Passenger accounts cannot access Driver console areas.'
          : effectiveRole === 'DRIVER' && attemptedRole === 'PASSENGER'
          ? 'Driver accounts cannot access Passenger portal areas.'
          : 'You do not have permission to view this section.'}
      </p>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', margin: '1rem 0' }}>
        <span className="text-xs text-muted">Current role:</span>
        <span className="brand-tag">
          {effectiveRole || 'Unauthenticated'}
        </span>
      </div>

      <div style={{ marginTop: '1.25rem' }}>
        <Link to={dashboardRoute} className="btn btn-primary btn-sm">
          Return to {effectiveRole === 'DRIVER' ? 'driver' : 'passenger'} dashboard
        </Link>
      </div>
    </div>
  );
}
