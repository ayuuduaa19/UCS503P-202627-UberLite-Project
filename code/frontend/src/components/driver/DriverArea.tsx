import React, { useState, useEffect, useRef } from 'react';
import { DriverStatusCard } from './DriverStatusCard';
import { IncomingDispatchCard } from './IncomingDispatchCard';
import { ActiveTripCard } from './ActiveTripCard';
import { DriverRideHistory } from './DriverRideHistory';
import { DriverFeedbacksPanel } from './DriverFeedbacksPanel';
import { useRouter } from '../../context/RouterContext';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../api/client';
import type { Ride } from '../../types';
import { CarIcon, RefreshIcon } from '../common/Icons';

interface DriverAreaProps {
  onOpenAuth: () => void;
}

const POLL_INTERVAL_MS = 5000;

export const DriverArea: React.FC<DriverAreaProps> = ({ onOpenAuth }) => {
  const { activeTab } = useRouter();
  const { isAuthenticated } = useAuth();
  const [incomingRide, setIncomingRide] = useState<Ride | null>(null);
  const [activeTrip, setActiveTrip] = useState<Ride | null>(null);
  const [isPollError, setIsPollError] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastActionTimeRef = useRef<number>(0);
  const pendingActionRideIdRef = useRef<{ id: string; targetStatus: string } | null>(null);

  const pollDriverRides = async () => {
    if (!isAuthenticated) return;
    const isActionGracePeriod = Date.now() - lastActionTimeRef.current < 4000;

    try {
      const activeRes = await apiClient.getDriverActiveRide().catch(() => null);
      if (activeRes?.data?.ride) {
        const active = activeRes.data.ride;
        setIsPollError(false);

        if (isActionGracePeriod && pendingActionRideIdRef.current) {
          const { id: pendingId, targetStatus } = pendingActionRideIdRef.current;
          if (active.id === pendingId) {
            if (targetStatus === 'REJECTED' && active.status === 'MATCHED') {
              // Ignore stale MATCHED ride from server that driver already declined
              return;
            }
            if (targetStatus === 'ACCEPTED' && active.status === 'MATCHED') {
              // Driver accepted; don't revert to incoming card while server processes
              return;
            }
            if (targetStatus === 'IN_PROGRESS' && active.status === 'ACCEPTED') {
              // Driver started trip; don't revert to ACCEPTED while server processes
              return;
            }
            if (targetStatus === 'COMPLETED') {
              // Trip completed; don't restore old active ride
              setActiveTrip(null);
              return;
            }
          }
        }

        if (active.status === 'MATCHED') {
          setIncomingRide(active);
          setActiveTrip(null);
        } else {
          setIncomingRide(null);
          setActiveTrip(active);
        }
        return;
      }

      if (isActionGracePeriod && pendingActionRideIdRef.current?.targetStatus === 'COMPLETED') {
        setActiveTrip(null);
        setIncomingRide(null);
        return;
      }

      const res = await apiClient.getDriverRides();
      const rides: Ride[] = (res.data as any)?.rides ?? (Array.isArray(res.data) ? res.data : []);
      setIsPollError(false);

      if (isActionGracePeriod && pendingActionRideIdRef.current) {
        const { id: pendingId, targetStatus } = pendingActionRideIdRef.current;
        if (targetStatus === 'REJECTED') {
          const nonRejected = rides.filter((r) => r.id !== pendingId);
          const matched = nonRejected.find((r) => r.status === 'MATCHED');
          const inProgress = nonRejected.find((r) => r.status === 'ACCEPTED' || r.status === 'IN_PROGRESS');
          setIncomingRide(matched ?? null);
          setActiveTrip(inProgress ?? null);
          return;
        }
        if (targetStatus === 'ACCEPTED') {
          const rideInList = rides.find((r) => r.id === pendingId);
          const nonMatched = rides.filter((r) => r.id !== pendingId);
          const matched = nonMatched.find((r) => r.status === 'MATCHED');
          setIncomingRide(matched ?? null);
          setActiveTrip(rideInList ? { ...rideInList, status: 'ACCEPTED' } : activeTrip);
          return;
        }
        if (targetStatus === 'IN_PROGRESS') {
          const rideInList = rides.find((r) => r.id === pendingId);
          const matched = rides.find((r) => r.status === 'MATCHED' && r.id !== pendingId);
          setIncomingRide(matched ?? null);
          setActiveTrip(rideInList ? { ...rideInList, status: 'IN_PROGRESS' } : activeTrip);
          return;
        }
        if (targetStatus === 'COMPLETED') {
          const nonCompleted = rides.filter((r) => r.id !== pendingId);
          const matched = nonCompleted.find((r) => r.status === 'MATCHED');
          const inProgress = nonCompleted.find((r) => r.status === 'ACCEPTED' || r.status === 'IN_PROGRESS');
          setIncomingRide(matched ?? null);
          setActiveTrip(inProgress ?? null);
          return;
        }
      }

      const matched = rides.find((r) => r.status === 'MATCHED');
      const inProgress = rides.find((r) => r.status === 'ACCEPTED' || r.status === 'IN_PROGRESS');

      setIncomingRide(matched ?? null);
      setActiveTrip(inProgress ?? null);
    } catch {
      setIsPollError(true);
    }
  };

  const handleManualRefresh = async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await pollDriverRides();
      setLastRefreshedAt(new Date());
    } finally {
      setTimeout(() => {
        setIsManualRefreshing(false);
      }, 500);
    }
  };

  const stopPolling = () => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setIsPolling(false);
  };

  const startPolling = () => {
    stopPolling();
    setIsPolling(true);
    pollRef.current = setInterval(pollDriverRides, POLL_INTERVAL_MS);
  };

  useEffect(() => {
    if (isAuthenticated) {
      pollDriverRides();
      startPolling();
    } else {
      stopPolling();
      setIncomingRide(null);
      setActiveTrip(null);
    }
    return stopPolling;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  useEffect(() => {
    if (activeTab === 'history' || activeTab === 'feedbacks') {
      stopPolling();
    } else if (isAuthenticated) {
      startPolling();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isAuthenticated]);

  useEffect(() => stopPolling, []);

  const handleRideAccepted = (acceptedRide: Ride) => {
    lastActionTimeRef.current = Date.now();
    pendingActionRideIdRef.current = { id: acceptedRide.id, targetStatus: 'ACCEPTED' };
    setIncomingRide(null);
    setActiveTrip({ ...acceptedRide, status: 'ACCEPTED' });
  };

  const handleRideRejected = () => {
    lastActionTimeRef.current = Date.now();
    if (incomingRide) {
      pendingActionRideIdRef.current = { id: incomingRide.id, targetStatus: 'REJECTED' };
    }
    setIncomingRide(null);
  };

  const handleTripUpdated = (updated: Ride) => {
    lastActionTimeRef.current = Date.now();
    pendingActionRideIdRef.current = { id: updated.id, targetStatus: updated.status };
    setActiveTrip(updated);
  };

  const handleTripCompleted = () => {
    lastActionTimeRef.current = Date.now();
    if (activeTrip) {
      pendingActionRideIdRef.current = { id: activeTrip.id, targetStatus: 'COMPLETED' };
    }
    setActiveTrip(null);
    setTimeout(() => {
      pollDriverRides();
    }, 1500);
  };

  return (
    <div className="driver-area-container">
      {isAuthenticated && (
        <div className="driver-toolbar card">
          <div className="driver-toolbar-status">
            <span className="status-dot"></span>
            <span className="driver-toolbar-label">
              {activeTrip ? 'On active trip' : incomingRide ? 'Incoming dispatch pending' : 'Waiting for rides'}
            </span>
            {lastRefreshedAt && (
              <span className="text-muted text-xs">
                • Checked {lastRefreshedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </div>
          <button
            className="btn btn-outline btn-sm driver-refresh-btn"
            onClick={handleManualRefresh}
            disabled={isManualRefreshing}
            title="Check for new ride requests or updates"
          >
            <RefreshIcon size={14} className={isManualRefreshing ? 'spin-icon' : ''} />
            <span>{isManualRefreshing ? 'Checking…' : 'Refresh rides'}</span>
          </button>
        </div>
      )}

      {(activeTab === 'status' || !['active', 'history', 'feedbacks'].includes(activeTab)) && (
        <div className="driver-grid">
          <DriverStatusCard />

          {/* Polling / Error status banner */}
          {isPollError && isAuthenticated ? (
            <div className="alert alert-error" style={{ margin: '0.5rem 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Could not reach server to check for incoming dispatches. Retrying…</span>
              <button
                className="btn btn-outline btn-sm"
                onClick={handleManualRefresh}
                disabled={isManualRefreshing}
                style={{ background: 'transparent', borderColor: 'currentColor', marginLeft: '0.75rem' }}
              >
                <RefreshIcon size={13} className={isManualRefreshing ? 'spin-icon' : ''} />
                <span>Retry</span>
              </button>
            </div>
          ) : isPolling && isAuthenticated && !incomingRide && !activeTrip ? (
            <div className="polling-indicator text-xs text-muted" style={{ margin: '0.5rem 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="status-dot"></span>
                <span>Listening for incoming ride dispatches…</span>
              </div>
              <button
                className="btn btn-outline btn-xs"
                onClick={handleManualRefresh}
                disabled={isManualRefreshing}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                title="Check for new rides now"
              >
                <RefreshIcon size={12} className={isManualRefreshing ? 'spin-icon' : ''} />
                <span>{isManualRefreshing ? 'Checking…' : 'Check now'}</span>
              </button>
            </div>
          ) : null}

          {incomingRide && !activeTrip && (
            <IncomingDispatchCard
              ride={incomingRide}
              onAccepted={handleRideAccepted}
              onRejected={handleRideRejected}
            />
          )}

          {activeTrip && (
            <ActiveTripCard
              ride={activeTrip}
              onTripUpdated={handleTripUpdated}
              onTripCompleted={handleTripCompleted}
            />
          )}
        </div>
      )}

      {activeTab === 'active' && (
        <div className="driver-single-view">
          {!isAuthenticated ? (
            <div className="card text-center empty-pad">
              <h3>Sign in required</h3>
              <p className="text-muted text-sm mt-3">Please sign in as a driver to manage your trips.</p>
              <button className="btn btn-primary mt-3" onClick={onOpenAuth}>
                Sign in as driver
              </button>
            </div>
          ) : activeTrip ? (
            <ActiveTripCard
              ride={activeTrip}
              onTripUpdated={handleTripUpdated}
              onTripCompleted={handleTripCompleted}
            />
          ) : incomingRide ? (
            <IncomingDispatchCard
              ride={incomingRide}
              onAccepted={handleRideAccepted}
              onRejected={handleRideRejected}
            />
          ) : (
            <div className="card text-center empty-pad">
              <div className="empty-icon">
                <CarIcon size={20} />
              </div>
              <h3>No active trip</h3>
              <p className="text-muted text-sm">
                {isPollError
                  ? 'Unable to connect to server. Please check your network connection.'
                  : 'You are currently waiting for incoming dispatches.'}
              </p>
              <button
                className="btn btn-outline btn-sm"
                onClick={handleManualRefresh}
                disabled={isManualRefreshing}
                style={{ margin: '0.75rem auto 0', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshIcon size={14} className={isManualRefreshing ? 'spin-icon' : ''} />
                <span>{isManualRefreshing ? 'Checking…' : 'Check for new rides'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && <DriverRideHistory onOpenAuth={onOpenAuth} />}

      {activeTab === 'feedbacks' && <DriverFeedbacksPanel onOpenAuth={onOpenAuth} />}
    </div>
  );
};
