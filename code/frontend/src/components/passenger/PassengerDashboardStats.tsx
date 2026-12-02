import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { Ride } from '../../types';

export const PassengerDashboardStats: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const [rides, setRides] = useState<Ride[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    setIsLoading(true);
    apiClient
      .getPassengerRides()
      .then((res) => {
        const ridesList: Ride[] =
          (res.data as any)?.rides ?? (Array.isArray(res.data) ? res.data : []);
        setRides(ridesList);
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, [isAuthenticated]);

  const safeRides = Array.isArray(rides) ? rides : [];
  const completedRides = safeRides.filter((r) => r.status === 'COMPLETED');
  const totalSpend = completedRides.reduce(
    (sum, r) => sum + (r.fare?.totalFare ?? 0),
    0,
  );
  const activeRide = safeRides.find((r) => {
    if (!['REQUESTED', 'MATCHED', 'ACCEPTED', 'IN_PROGRESS'].includes(r.status)) return false;
    const isStale =
      r.createdAt && Date.now() - new Date(r.createdAt).getTime() > 2 * 60 * 60 * 1000;
    return !isStale;
  });

  return (
    <div className="dashboard-stats-banner">
      <div className="stats-welcome">
        <span className="stats-greeting">
          {isAuthenticated && user ? user.name : 'Passenger Overview'}
        </span>
        <span className="stats-subtitle text-muted">
          {isAuthenticated ? 'Ride management console and active bookings' : 'Sign in to access your ride records'}
        </span>
      </div>

      {isAuthenticated && (
        <div className="stats-metrics-row">
          <div className="stat-metric">
            <span className="stat-val tabular-nums">
              {isLoading ? '—' : completedRides.length}
            </span>
            <span className="stat-label">Total trips</span>
          </div>
          <div className="stat-metric">
            <span className="stat-val text-success tabular-nums">
              {isLoading ? '—' : `₹${Math.round(totalSpend)}`}
            </span>
            <span className="stat-label">Total spent</span>
          </div>
          <div className="stat-metric">
            <span className={`stat-val tabular-nums ${activeRide ? 'text-warning' : 'text-muted'}`}>
              {isLoading ? '—' : activeRide ? 'Active' : 'Standby'}
            </span>
            <span className="stat-label">Ride status</span>
          </div>
        </div>
      )}
    </div>
  );
};
