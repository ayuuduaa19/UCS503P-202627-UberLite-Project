import React, { useEffect, useRef, useState, useMemo } from 'react';
import { apiClient } from '../../api/client';
import type { Ride } from '../../types';
import { PhoneIcon } from '../common/Icons';
import { UberMap } from '../map/UberMap';
import { fetchRouteGeometry, sampleRoutePosition } from '../../utils/routing.ts';
import { calculateBearing } from '../../utils/telemetryStore.ts';
import { calculateFareBreakdown, type VehicleType } from '../../utils/fare.ts';
import { calculateRideDistance } from '../../utils/location.ts';

interface ActiveTripCardProps {
  ride: Ride;
  onTripUpdated: (updatedRide: Ride) => void;
  onTripCompleted: () => void;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const ActiveTripCard: React.FC<ActiveTripCardProps> = ({
  ride,
  onTripUpdated,
  onTripCompleted,
}) => {
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'info' | 'success' | 'error' } | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Driver Simulated Location along route (use actual driver position if available on dispatch)
  const getInitialDriverCoords = (): [number, number] => {
    if (ride.status === 'ACCEPTED' && ride.driver?.currentLng != null && ride.driver?.currentLat != null) {
      return [ride.driver.currentLng, ride.driver.currentLat];
    }
    return [ride.pickupLng, ride.pickupLat];
  };

  const [driverCoords, setDriverCoords] = useState<[number, number]>(getInitialDriverCoords);
  const [driverBearing, setDriverBearing] = useState<number>(45);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);
  const [tripRouteCoordinates, setTripRouteCoordinates] = useState<[number, number][]>([]);

  const pickupCoords = useMemo<[number, number]>(() => [ride.pickupLng, ride.pickupLat], [ride.pickupLng, ride.pickupLat]);
  const dropoffCoords = useMemo<[number, number]>(() => [ride.dropoffLng, ride.dropoffLat], [ride.dropoffLng, ride.dropoffLat]);

  useEffect(() => {
    if (ride.status === 'IN_PROGRESS') {
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [ride.status]);

  // Full trip route (Pickup -> Dropoff) used to sample simulated driver progress
  useEffect(() => {
    if (ride.status !== 'IN_PROGRESS') return;

    let active = true;
    const ctrl = new AbortController();
    const origin: [number, number] = [ride.pickupLng, ride.pickupLat];
    const destination: [number, number] = [ride.dropoffLng, ride.dropoffLat];

    if (origin[0] !== destination[0] || origin[1] !== destination[1]) {
      fetchRouteGeometry(origin, destination, { signal: ctrl.signal })
        .then((res) => {
          if (active) {
            setTripRouteCoordinates(res.coordinates);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      ctrl.abort();
    };
  }, [ride.status, ride.pickupLat, ride.pickupLng, ride.dropoffLat, ride.dropoffLng]);

  // Dynamic Route Fetching for Driver Cockpit:
  // When ACCEPTED: Driver Location -> Pickup
  // When IN_PROGRESS: Current Driver Location -> Dropoff
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    let origin: [number, number];
    let destination: [number, number];

    if (ride.status === 'ACCEPTED') {
      origin = (ride.driver?.currentLng != null && ride.driver?.currentLat != null)
        ? [ride.driver.currentLng, ride.driver.currentLat]
        : [ride.pickupLng, ride.pickupLat];
      destination = [ride.pickupLng, ride.pickupLat];
    } else {
      origin = driverCoords;
      destination = [ride.dropoffLng, ride.dropoffLat];
    }

    if (origin[0] !== destination[0] || origin[1] !== destination[1]) {
      fetchRouteGeometry(origin, destination, { signal: ctrl.signal })
        .then((res) => {
          if (active) {
            setRouteCoordinates(res.coordinates);
            if (res.coordinates.length >= 2) {
              setDriverBearing(calculateBearing(res.coordinates[0], res.coordinates[1]));
            }
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      ctrl.abort();
    };
  }, [ride.status, ride.pickupLat, ride.pickupLng, ride.dropoffLat, ride.dropoffLng, ride.driver?.currentLat, ride.driver?.currentLng, driverCoords]);

  // Simulation step progress along actual road network during trip
  useEffect(() => {
    if (ride.status !== 'IN_PROGRESS') return;

    let step = 0;
    const progressInterval = setInterval(() => {
      step += 1;
      const progressFraction = Math.min(step * 0.05, 0.95);
      const { coords, bearing } = sampleRoutePosition(
        tripRouteCoordinates,
        progressFraction,
        [ride.pickupLng, ride.pickupLat],
        [ride.dropoffLng, ride.dropoffLat]
      );

      setDriverCoords(coords);
      setDriverBearing(bearing);
      apiClient.updateDriverLocation(coords[1], coords[0]).catch(() => {});
    }, 6000);

    return () => clearInterval(progressInterval);
  }, [ride.status, tripRouteCoordinates, ride.pickupLat, ride.pickupLng, ride.dropoffLat, ride.dropoffLng]);

  const handleManualAdvance = (fraction: number) => {
    const { coords, bearing } = sampleRoutePosition(
      tripRouteCoordinates,
      fraction,
      [ride.pickupLng, ride.pickupLat],
      [ride.dropoffLng, ride.dropoffLat]
    );
    setDriverCoords(coords);
    setDriverBearing(bearing);
    apiClient.updateDriverLocation(coords[1], coords[0]).catch(() => {});
  };

  const handleStartTrip = async () => {
    setIsProcessing(true);
    setStatusMessage(null);

    // Optimistically update trip status immediately to eliminate lag
    setDriverCoords([ride.pickupLng, ride.pickupLat]);
    onTripUpdated({ ...ride, status: 'IN_PROGRESS' });
    setStatusMessage({ text: 'Trip started. Navigating to destination.', type: 'success' });

    try {
      const res = await apiClient.startRide(ride.id);
      const updated = (res.data as any)?.ride ?? res.data;
      if (updated) {
        onTripUpdated(updated);
      }
    } catch (err: any) {
      if (err.statusCode === 400 || err.statusCode === 409) {
        if (!err.message?.toLowerCase().includes('already') && !err.message?.includes('IN_PROGRESS')) {
          setStatusMessage({ text: err.message || 'Cannot start ride in current state.', type: 'error' });
          onTripUpdated(ride);
        }
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCompleteTrip = async () => {
    setIsProcessing(true);
    setStatusMessage(null);
    const durationFromTimer = Math.max(Math.ceil(elapsedSec / 60), 1);
    try {
      const res = await apiClient.completeRide(
        ride.id,
        ride.distanceKm ?? 20,
        ride.durationMin ?? durationFromTimer,
      );
      const updated = (res.data as any)?.ride ?? res.data ?? { ...ride, status: 'COMPLETED' as const };
      onTripUpdated(updated);
      const fareAmount = updated.fare?.totalFare ?? ride.fare?.totalFare;
      setStatusMessage({
        text: `Trip completed. Calculated fare: ₹${fareAmount != null ? Math.round(fareAmount) : '—'}`,
        type: 'success',
      });
      setTimeout(() => {
        onTripCompleted();
      }, 1800);
    } catch (err: any) {
      const isAlreadyCompleted =
        err.statusCode === 409 ||
        err.message?.includes('already been recorded') ||
        err.message?.includes('COMPLETED');

      if (isAlreadyCompleted) {
        onTripUpdated({ ...ride, status: 'COMPLETED' });
        setStatusMessage({ text: 'Trip completed. Final fare recorded.', type: 'success' });
        setTimeout(() => {
          onTripCompleted();
        }, 1500);
      } else if (err.statusCode === 400) {
        setStatusMessage({ text: err.message || 'Cannot complete ride in current state.', type: 'error' });
      } else {
        onTripUpdated({ ...ride, status: 'COMPLETED' });
        setStatusMessage({ text: 'Trip completed. Final fare recorded.', type: 'info' });
        setTimeout(() => {
          onTripCompleted();
        }, 1500);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const passenger = ride.passenger;
  const fare = ride.fare;
  const vehicleTypeLabel = ride.driver?.vehicleType ?? 'Standard';

  const estimatedPayout = useMemo(() => {
    if (fare?.totalFare != null) return fare.totalFare;
    if (ride.fare?.totalFare != null) return ride.fare.totalFare;
    const dist =
      ride.distanceKm ??
      calculateRideDistance(
        { lat: ride.pickupLat, lng: ride.pickupLng },
        { lat: ride.dropoffLat, lng: ride.dropoffLng },
        2
      );
    if (dist != null && dist > 0) {
      const vType = (ride.vehicleType as VehicleType) || (ride.driver?.vehicleType as VehicleType) || 'STANDARD';
      return calculateFareBreakdown(dist, vType).totalFare;
    }
    return null;
  }, [
    fare?.totalFare,
    ride.fare?.totalFare,
    ride.distanceKm,
    ride.pickupLat,
    ride.pickupLng,
    ride.dropoffLat,
    ride.dropoffLng,
    ride.vehicleType,
    ride.driver?.vehicleType,
  ]);

  return (
    <div className="card active-trip-card">
      <div className="card-header">
        <div className="active-header-left">
          <span className="live-tag">
            <span className="status-dot"></span>
            {ride.status === 'ACCEPTED' ? 'Dispatched' : ride.status === 'IN_PROGRESS' ? 'Trip in progress' : 'Trip completed'}
          </span>
          <span className="text-muted text-xs tabular-nums">Trip #{ride.id.slice(0, 8)}</span>
        </div>
        {ride.status === 'IN_PROGRESS' && (
          <div className="trip-timer-pill tabular-nums" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '10px', color: '#6b7280' }}>Elapsed:</span>
            <strong>{formatElapsed(elapsedSec)}</strong>
          </div>
        )}
      </div>

      {statusMessage && (
        <div className={`alert alert-${statusMessage.type === 'error' ? 'error' : statusMessage.type === 'success' ? 'success' : 'info'}`}>
          {statusMessage.text}
        </div>
      )}

      {/* Demo Fast-Forward (only when trip is in progress) */}
      {ride.status === 'IN_PROGRESS' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
          <span className="text-xs text-muted">Demo Nudge:</span>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            onClick={() => handleManualAdvance(0.5)}
            title="Advance vehicle halfway along the route"
          >
            50% Route
          </button>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            onClick={() => handleManualAdvance(0.95)}
            title="Advance vehicle to near destination"
          >
            Near Dropoff (95%)
          </button>
        </div>
      )}

      {/* Strictly 2D Driver Map View */}
      <div className="active-trip-map-wrapper" style={{ marginTop: '0.5rem', marginBottom: '0.75rem' }}>
        <UberMap
          pitch={0}
          bearing={0}
          enable3dBuildings={false}
          pickupCoords={pickupCoords}
          dropoffCoords={dropoffCoords}
          driverCoords={driverCoords}
          driverBearing={driverBearing}
          routeCoordinates={routeCoordinates}
          interactivePins={false}
        />
      </div>

      {/* Passenger Info Card */}
      {passenger && (
        <div className="passenger-info-card">
          <div className="passenger-avatar-initial">
            {passenger.name ? passenger.name[0].toUpperCase() : 'P'}
          </div>
          <div className="passenger-details">
            <div className="passenger-name font-medium">{passenger.name}</div>
            {passenger.phone && (
              <div className="passenger-phone text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <PhoneIcon size={12} />
                <span className="tabular-nums">{passenger.phone}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Route */}
      <div className="trip-route-summary">
        <div className="route-stop">
          <div className="waypoint-indicator" style={{ marginTop: '3px' }}>
            <span className="waypoint-ring"></span>
          </div>
          <div>
            <div className="stop-label text-muted">Pickup passenger</div>
            <div className="stop-address">{ride.pickupAddress}</div>
          </div>
        </div>
        <div className="route-connector">
          <span className="route-line-dot"></span>
          <span className="route-line-dot"></span>
        </div>
        <div className="route-stop">
          <div className="waypoint-indicator" style={{ marginTop: '3px' }}>
            <span className="waypoint-square"></span>
          </div>
          <div>
            <div className="stop-label text-muted">Destination</div>
            <div className="stop-address">{ride.dropoffAddress}</div>
          </div>
        </div>
      </div>

      {/* Trip Metrics */}
      <div className="trip-metrics-row">
        <div className="metric-box">
          <span className="metric-label">Distance</span>
          <span className="metric-val tabular-nums">{ride.distanceKm != null ? `${ride.distanceKm.toFixed(1)} km` : '—'}</span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Est. duration</span>
          <span className="metric-val tabular-nums">{ride.durationMin != null ? `~${Math.round(ride.durationMin)} min` : '—'}</span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Vehicle tier</span>
          <span className="metric-val">{vehicleTypeLabel}</span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Est. payout</span>
          <span className="metric-val text-success tabular-nums">
            {estimatedPayout != null ? `₹${Math.round(estimatedPayout)}` : '—'}
          </span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="trip-actions-row">
        {ride.status === 'ACCEPTED' && (
          <button
            id="start-trip-btn"
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={handleStartTrip}
            disabled={isProcessing}
          >
            {isProcessing ? 'Starting trip…' : 'Passenger on board — Start trip'}
          </button>
        )}

        {ride.status === 'IN_PROGRESS' && (
          <button
            id="complete-trip-btn"
            type="button"
            className="btn btn-success btn-lg btn-block"
            onClick={handleCompleteTrip}
            disabled={isProcessing}
          >
            {isProcessing ? 'Completing trip…' : 'Arrived at destination — Complete trip'}
          </button>
        )}

        {ride.status === 'COMPLETED' && (
          <div className="alert alert-success text-center">
            Trip completed. Total recorded fare: ₹{fare?.totalFare != null ? Math.round(fare.totalFare) : (ride.fare?.totalFare != null ? Math.round(ride.fare.totalFare) : '—')}
          </div>
        )}
      </div>
    </div>
  );
};
