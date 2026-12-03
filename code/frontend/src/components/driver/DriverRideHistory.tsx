import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { Ride, RideHistoryFilterParams, RideEventPayload } from '../../types';
import { FilterIcon, RefreshIcon } from '../common/Icons';

interface DriverRideHistoryProps {
  onOpenAuth: () => void;
}

export const DriverRideHistory: React.FC<DriverRideHistoryProps> = ({ onOpenAuth }) => {
  const { isAuthenticated } = useAuth();
  const [rides, setRides] = useState<Ride[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [showFilters, setShowFilters] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState<RideHistoryFilterParams['sortBy']>('date');
  const [sortOrder, setSortOrder] = useState<RideHistoryFilterParams['sortOrder']>('desc');
  const [minFare, setMinFare] = useState('');
  const [maxFare, setMaxFare] = useState('');

  const sseRef = useRef<EventSource | null>(null);

  const buildFilters = useCallback((): RideHistoryFilterParams => {
    const f: RideHistoryFilterParams = {};
    if (searchText.trim()) f.search = searchText.trim();
    if (startDate) f.startDate = startDate;
    if (endDate) f.endDate = endDate;
    if (sortBy && sortBy !== 'date') f.sortBy = sortBy;
    if (sortOrder && sortOrder !== 'desc') f.sortOrder = sortOrder;
    if (minFare !== '') f.minFare = Number(minFare);
    if (maxFare !== '') f.maxFare = Number(maxFare);
    return f;
  }, [searchText, startDate, endDate, sortBy, sortOrder, minFare, maxFare]);

  const fetchData = useCallback(async () => {
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const filters = buildFilters();
      const res = await apiClient.getDriverRideHistory(filters);
      const ridesData: Ride[] = (res.data as any)?.rides ?? (Array.isArray(res.data) ? res.data : []);
      setRides(ridesData);
    } catch (err: any) {
      if (err.statusCode === 401) {
        onOpenAuth();
      }
      setErrorMessage(err.message || 'Failed to fetch driver records');
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, onOpenAuth, buildFilters]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchData();
    }
  }, [isAuthenticated, fetchData]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const handleRideEvent = (_payload: RideEventPayload) => {
      fetchData();
    };

    sseRef.current = apiClient.subscribeToDriverRideEvents(handleRideEvent);

    return () => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };
  }, [isAuthenticated, fetchData]);

  const clearFilters = () => {
    setSearchText('');
    setStartDate('');
    setEndDate('');
    setSortBy('date');
    setSortOrder('desc');
    setMinFare('');
    setMaxFare('');
  };

  const handleApplyFilters = () => {
    fetchData();
  };

  const handleClearFilters = () => {
    clearFilters();
    setTimeout(() => fetchData(), 0);
  };

  if (!isAuthenticated) {
    return (
      <div className="card history-card">
        <div className="card-header">
          <div>
            <h2>Driver trip history</h2>
            <p className="text-muted">Review completed trips, payouts, and passenger details</p>
          </div>
        </div>
        <div className="empty-state text-center empty-pad">
          <p className="text-muted text-sm">Sign in as a driver to view trip history.</p>
          <button className="btn btn-primary mt-3" onClick={onOpenAuth}>
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card history-card">
      <div className="card-header">
        <div>
          <h2>Trip history</h2>
          <p className="text-muted">Past dispatches and verified driver earnings</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            className={`btn btn-sm ${showFilters ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setShowFilters(!showFilters)}
          >
            <FilterIcon size={14} />
            <span>Filters</span>
          </button>
          <button className="btn btn-sm btn-outline" onClick={fetchData} disabled={isLoading}>
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

      {showFilters && (
        <div className="history-filter-bar">
          <div className="filter-row">
            <input
              type="text"
              className="filter-input"
              placeholder="Search route, passenger name…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ flex: 1 }}
            />
          </div>
          <div className="filter-row">
            <label className="filter-label">
              From
              <input
                type="date"
                className="filter-input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label className="filter-label">
              To
              <input
                type="date"
                className="filter-input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
            <label className="filter-label">
              Min ₹
              <input
                type="number"
                className="filter-input tabular-nums"
                placeholder="0"
                value={minFare}
                onChange={(e) => setMinFare(e.target.value)}
                style={{ width: '80px' }}
              />
            </label>
            <label className="filter-label">
              Max ₹
              <input
                type="number"
                className="filter-input tabular-nums"
                placeholder="Any"
                value={maxFare}
                onChange={(e) => setMaxFare(e.target.value)}
                style={{ width: '80px' }}
              />
            </label>
            <button className="btn btn-sm btn-primary" onClick={handleApplyFilters}>
              Apply
            </button>
            <button className="btn btn-sm btn-outline" onClick={handleClearFilters}>
              Clear
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="empty-pad text-center text-muted">Loading trip history…</div>
      ) : rides.length === 0 ? (
        <div className="empty-pad text-center text-muted">
          No trip history records found.
        </div>
      ) : (
        <div className="history-list">
          {rides.map((ride) => (
            <div key={ride.id} className="history-item">
              <div className="history-item-header">
                <div>
                  <span className="text-xs text-muted tabular-nums">
                    {ride.createdAt ? new Date(ride.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Recent'}
                  </span>
                  <span className="text-xs text-muted" style={{ margin: '0 6px' }}>•</span>
                  <span className="text-xs font-medium text-secondary">{ride.status}</span>
                </div>
                <div className="history-fare text-success tabular-nums">
                  ₹{ride.fare?.totalFare ? Math.round(ride.fare.totalFare) : '—'}
                </div>
              </div>

              <div className="text-sm">
                <div className="text-secondary" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span className="waypoint-ring" style={{ width: '6px', height: '6px' }}></span>
                  <span>{ride.pickupAddress}</span>
                </div>
                <div className="text-secondary" style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                  <span className="waypoint-square" style={{ width: '6px', height: '6px' }}></span>
                  <span>{ride.dropoffAddress}</span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                <span className="text-xs text-muted tabular-nums">
                  {ride.distanceKm ? `${ride.distanceKm.toFixed(1)} km` : ''} {ride.passenger ? `• Passenger: ${ride.passenger.name}` : ''}
                  {ride.fare && (
                    <>
                      {' • '}
                      <span
                        className="font-medium"
                        style={{
                          color:
                            ride.fare.paymentStatus === 'COMPLETED'
                              ? 'var(--semantic-green, #16a34a)'
                              : ride.fare.paymentStatus === 'FAILED'
                                ? 'var(--semantic-red, #dc2626)'
                                : 'var(--semantic-amber, #d97706)',
                        }}
                      >
                        {ride.fare.paymentStatus === 'COMPLETED' ? 'Paid' : ride.fare.paymentStatus === 'FAILED' ? 'Payment Failed' : 'Unpaid'}
                      </span>
                    </>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
