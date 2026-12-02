import React, { useEffect, useRef, useState, useMemo } from 'react';
import { apiClient } from '../../api/client';
import type { Ride } from '../../types';
import { ClockIcon } from '../common/Icons';
import { calculateFareBreakdown, type VehicleType } from '../../utils/fare.ts';
import { calculateRideDistance } from '../../utils/location.ts';

interface IncomingDispatchCardProps {
  ride: Ride;
  onAccepted: (ride: Ride) => void;
  onRejected: () => void;
}

const ACCEPTANCE_TIMEOUT_SEC = 30;

export const IncomingDispatchCard: React.FC<IncomingDispatchCardProps> = ({
  ride,
  onAccepted,
  onRejected,
}) => {
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number>(ACCEPTANCE_TIMEOUT_SEC);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current!);
          timerRef.current = null;
          apiClient.rejectRide(ride.id).catch(() => {});
          onRejected();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleAccept = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsProcessing(true);
    setErrorMessage(null);

    // Optimistically update parent immediately to eliminate action lag
    onAccepted({ ...ride, status: 'ACCEPTED' });

    try {
      const res = await apiClient.acceptRide(ride.id);
      const accepted = (res.data as any)?.ride ?? res.data;
      if (accepted) {
        onAccepted(accepted);
      }
    } catch (err: any) {
      if (err.statusCode === 409 || err.statusCode === 400) {
        if (!err.message?.toLowerCase().includes('already')) {
          setErrorMessage(err.message || 'Ride is no longer available.');
          setTimeout(() => onRejected(), 1200);
        }
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReject = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsProcessing(true);
    setErrorMessage(null);

    // Optimistically notify parent immediately so incoming card disappears without delay
    onRejected();

    try {
      await apiClient.rejectRide(ride.id);
    } catch {
      // Ignore background reject error
    } finally {
      setIsProcessing(false);
    }
  };

  const timerColor = countdown <= 10 ? 'var(--semantic-red)' : countdown <= 20 ? 'var(--semantic-amber)' : 'var(--accent-text)';
  const progressPct = (countdown / ACCEPTANCE_TIMEOUT_SEC) * 100;

  const distKm =
    ride.distanceKm ??
    calculateRideDistance(
      { lat: ride.pickupLat, lng: ride.pickupLng },
      { lat: ride.dropoffLat, lng: ride.dropoffLng },
      2
    );

  const estimatedFare = useMemo(() => {
    if (ride.fare?.totalFare != null) return ride.fare.totalFare;
    if (distKm != null && distKm > 0) {
      const vType = (ride.vehicleType as VehicleType) || (ride.driver?.vehicleType as VehicleType) || 'STANDARD';
      return calculateFareBreakdown(distKm, vType).totalFare;
    }
    return null;
  }, [ride.fare?.totalFare, distKm, ride.vehicleType, ride.driver?.vehicleType]);

  return (
    <div className="card dispatch-card">
      {/* Precision Timer Bar */}
      <div className="dispatch-timer-bar">
        <div
          className="dispatch-timer-fill"
          style={{ width: `${progressPct}%`, backgroundColor: timerColor }}
        />
      </div>

      <div className="card-header dispatch-header">
        <div className="dispatch-badge">
          <span className="status-dot status-dot-amber"></span>
          <span>Incoming dispatch</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span className="dispatch-distance text-xs font-medium tabular-nums text-muted">
            {distKm != null ? `${distKm.toFixed(1)} km corridor` : '—'}
          </span>
          <div className="dispatch-timer-pill tabular-nums" style={{ color: timerColor }}>
            <ClockIcon size={13} color="currentColor" />
            <span>{countdown}s</span>
          </div>
        </div>
      </div>

      {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

      {/* Route Summary */}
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

      {/* Fare & Trip Info */}
      <div className="dispatch-fare-preview">
        <div className="dispatch-fare-col">
          <span className="text-xs text-muted">Est. payout</span>
          <span className="dispatch-amount tabular-nums">
            {estimatedFare != null ? `₹${Math.round(estimatedFare)}` : '—'}
          </span>
        </div>
        <div className="dispatch-fare-col">
          <span className="text-xs text-muted">Distance</span>
          <span className="dispatch-amount tabular-nums text-secondary">
            {distKm != null ? `${distKm.toFixed(1)} km` : '—'}
          </span>
        </div>
        <div className="dispatch-fare-col">
          <span className="text-xs text-muted">Passenger</span>
          <span className="dispatch-passenger">{ride.passenger?.name ?? 'Passenger'}</span>
        </div>
      </div>

      {/* Accept / Reject */}
      <div className="dispatch-actions">
        <button
          id="dispatch-reject-btn"
          type="button"
          className="btn btn-danger btn-lg"
          onClick={handleReject}
          disabled={isProcessing}
        >
          {isProcessing ? '…' : 'Decline'}
        </button>
        <button
          id="dispatch-accept-btn"
          type="button"
          className="btn btn-success btn-lg"
          onClick={handleAccept}
          disabled={isProcessing}
        >
          {isProcessing ? 'Accepting…' : 'Accept dispatch'}
        </button>
      </div>
    </div>
  );
};
