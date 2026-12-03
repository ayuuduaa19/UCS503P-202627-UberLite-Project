import React, { useEffect, useState, useRef, useMemo } from 'react';
import { apiClient } from '../../api/client';
import type { Ride, RideStatus, RideTrackingInfo } from '../../types';
import { CheckIcon, CarIcon, RefreshIcon, CloseIcon, StarIcon, PhoneIcon } from '../common/Icons';
import { UberMap } from '../map/UberMap';
import { TelemetryStore, calculateProgressEta, calculateBearing } from '../../utils/telemetryStore.ts';
import { fetchRouteGeometry } from '../../utils/routing.ts';

interface ActiveRideCardProps {
  ride: Ride;
  onRefresh: () => void;
  onRideUpdated?: (updatedRide: Ride) => void;
  onOpenFeedback: (rideId: string) => void;
}

const STATUS_STEPS: { status: RideStatus; label: string }[] = [
  { status: 'REQUESTED', label: 'Requested' },
  { status: 'MATCHED', label: 'Matched' },
  { status: 'ACCEPTED', label: 'Assigned' },
  { status: 'IN_PROGRESS', label: 'In transit' },
  { status: 'COMPLETED', label: 'Completed' },
];

export const ActiveRideCard: React.FC<ActiveRideCardProps> = ({
  ride,
  onRefresh,
  onRideUpdated,
  onOpenFeedback,
}) => {
  const [isMatching, setIsMatching] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'info' | 'error' | 'success' } | null>(null);
  const [trackingData, setTrackingData] = useState<RideTrackingInfo | null>(null);
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);
  const [isLoadingDrivers, setIsLoadingDrivers] = useState(false);
  const [assigningDriverId, setAssigningDriverId] = useState<string | null>(null);
  const [showDowngradeOptions, setShowDowngradeOptions] = useState(false);
  const [isSwitchingTier, setIsSwitchingTier] = useState(false);
  const [declinedDriverIds, setDeclinedDriverIds] = useState<string[]>(() => {
    try {
      const stored = sessionStorage.getItem(`declined_drivers_${ride.id}`);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [declineAlertModal, setDeclineAlertModal] = useState<{
    driverName: string;
    driverId?: string;
  } | null>(null);

  const prevRideRef = useRef<Ride>(ride);
  const lastAssignedDriverRef = useRef<{ id: string; name: string } | null>(
    ride.driver
      ? { id: ride.driver.id, name: ride.driver.user?.name || (ride.driver as any)?.name || 'Driver' }
      : null
  );

  // Detect if a matched driver declined the ride request
  useEffect(() => {
    const prev = prevRideRef.current;
    prevRideRef.current = ride;

    const wasAssigned = prev && (prev.status === 'MATCHED' || prev.driver != null || prev.driverId != null);
    const isNowRequestedWithoutDriver = ride.status === 'REQUESTED' && !ride.driver && !ride.driverId;

    if (prev && prev.id === ride.id && wasAssigned && isNowRequestedWithoutDriver) {
      const declinedId = prev.driverId || prev.driver?.id || lastAssignedDriverRef.current?.id;
      const declinedName =
        prev.driver?.user?.name ||
        (prev.driver as any)?.name ||
        lastAssignedDriverRef.current?.name ||
        'The driver';

      if (declinedId) {
        setDeclinedDriverIds((prevIds) => {
          if (prevIds.includes(declinedId)) return prevIds;
          const next = [...prevIds, declinedId];
          try {
            sessionStorage.setItem(`declined_drivers_${ride.id}`, JSON.stringify(next));
          } catch {}
          return next;
        });
      }

      setDeclineAlertModal({
        driverName: declinedName,
        driverId: declinedId,
      });

      lastAssignedDriverRef.current = null;
    } else if (ride.status === 'MATCHED' && ride.driver) {
      lastAssignedDriverRef.current = {
        id: ride.driver.id,
        name: ride.driver.user?.name || (ride.driver as any)?.name || 'Driver',
      };
    } else if (prev && prev.id === ride.id) {
      if (prev.status === 'MATCHED' && ride.status === 'ACCEPTED') {
        setMessage({ text: 'Driver accepted your trip! En route to pickup.', type: 'success' });
        setTimeout(() => setMessage(null), 4000);
      } else if (prev.status === 'ACCEPTED' && ride.status === 'IN_PROGRESS') {
        setMessage({ text: 'Trip started! En route to destination.', type: 'info' });
        setTimeout(() => setMessage(null), 4000);
      }
    }
  }, [ride]);

  // Clear stale waiting banner whenever the ride advances past MATCHED status
  useEffect(() => {
    if (ride.status !== 'MATCHED' && ride.status !== 'REQUESTED') {
      setMessage((prev) => (prev?.text?.includes('Waiting for driver confirmation') ? null : prev));
    }
  }, [ride.status]);

  // Phase 2 Telemetry & Routing State
  const telemetryStoreRef = useRef(new TelemetryStore());
  const [isStaleTelemetry, setIsStaleTelemetry] = useState<boolean>(false);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number>(ride.distanceKm || 10);
  const [routeDurationMin, setRouteDurationMin] = useState<number>(ride.durationMin || 20);

  const isTrackable = ['MATCHED', 'ACCEPTED', 'IN_PROGRESS'].includes(ride.status);

  // Determine active driver location from trackingData or ride.driver
  const driverLoc =
    trackingData?.driverCurrentLocation ||
    (ride.driver?.currentLat && ride.driver?.currentLng
      ? { lat: ride.driver.currentLat, lng: ride.driver.currentLng }
      : null);

  const targetDriverCoords: [number, number] | null = driverLoc
    ? [driverLoc.lng, driverLoc.lat]
    : null;

  const pickupCoords = useMemo<[number, number]>(() => [ride.pickupLng, ride.pickupLat], [ride.pickupLng, ride.pickupLat]);
  const dropoffCoords = useMemo<[number, number]>(() => [ride.dropoffLng, ride.dropoffLat], [ride.dropoffLng, ride.dropoffLat]);

  const activeNearbySupply = useMemo(() => {
    if (ride.driver || availableDrivers.length === 0) return undefined;
    return availableDrivers
      .filter((d: any) => d.currentLat != null && d.currentLng != null)
      .map((d: any) => ({
        approxLat: d.currentLat,
        approxLng: d.currentLng,
        vehicleType: d.vehicleType,
      }));
  }, [ride.driver, availableDrivers]);

  // Compute vehicle bearing smoothly when driver coordinates update
  const prevDriverCoordsRef = useRef<[number, number] | null>(null);
  const driverBearing = useMemo(() => {
    if (!targetDriverCoords) return 0;
    if (!prevDriverCoordsRef.current) {
      prevDriverCoordsRef.current = targetDriverCoords;
      return 0;
    }
    const prev = prevDriverCoordsRef.current;
    if (prev[0] === targetDriverCoords[0] && prev[1] === targetDriverCoords[1]) {
      return 0;
    }
    const b = calculateBearing(prev, targetDriverCoords);
    prevDriverCoordsRef.current = targetDriverCoords;
    return b;
  }, [targetDriverCoords]);

  // Poll Tracking Data
  useEffect(() => {
    if (!isTrackable) return;

    const fetchTracking = () => {
      apiClient
        .getRideTracking(ride.id)
        .then((res) => {
          if (res.data?.tracking) {
            const tr = res.data.tracking;
            setTrackingData(tr);

            if (tr.driverCurrentLocation) {
              telemetryStoreRef.current.addUpdate({
                driverId: ride.driver?.id || 'assigned-driver',
                lat: tr.driverCurrentLocation.lat,
                lng: tr.driverCurrentLocation.lng,
                updatedAt: tr.lastDriverLocationUpdate || new Date().toISOString(),
                provenance: 'DEVICE_GPS',
              });
              setIsStaleTelemetry(telemetryStoreRef.current.isStale());
            }
          }
        })
        .catch(() => {
          if (ride.driver?.currentLat && ride.driver?.currentLng) {
            const mockLoc = {
              lat: ride.driver.currentLat,
              lng: ride.driver.currentLng,
            };
            setTrackingData({
              driverDistanceToTargetKm: 2.1,
              estimatedArrivalMin: 5,
              targetType: ride.status === 'IN_PROGRESS' ? 'DROPOFF' : 'PICKUP',
              targetAddress: ride.status === 'IN_PROGRESS' ? ride.dropoffAddress : ride.pickupAddress,
              targetCoords: {
                lat: ride.status === 'IN_PROGRESS' ? ride.dropoffLat : ride.pickupLat,
                lng: ride.status === 'IN_PROGRESS' ? ride.dropoffLng : ride.pickupLng,
              },
              driverCurrentLocation: mockLoc,
              lastDriverLocationUpdate: ride.driver.updatedAt || new Date().toISOString(),
            });

            telemetryStoreRef.current.addUpdate({
              driverId: ride.driver.id || 'assigned-driver',
              lat: mockLoc.lat,
              lng: mockLoc.lng,
              updatedAt: ride.driver.updatedAt || new Date().toISOString(),
              provenance: 'SIMULATION',
            });
            setIsStaleTelemetry(telemetryStoreRef.current.isStale());
          }
        });
    };

    fetchTracking();
    const interval = setInterval(fetchTracking, 4000);
    return () => clearInterval(interval);
  }, [
    ride.id,
    ride.status,
    ride.driver,
    ride.pickupLat,
    ride.pickupLng,
    ride.dropoffLat,
    ride.dropoffLng,
    ride.pickupAddress,
    ride.dropoffAddress,
    isTrackable,
  ]);

  // Dynamic Route Switching based on Stage
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();

    let origin: [number, number];
    let destination: [number, number];

    if (ride.status === 'IN_PROGRESS') {
      // Stage 2: Driver Location ➔ Dropoff Address
      origin = driverLoc ? [driverLoc.lng, driverLoc.lat] : [ride.pickupLng, ride.pickupLat];
      destination = [ride.dropoffLng, ride.dropoffLat];
    } else if (['MATCHED', 'ACCEPTED'].includes(ride.status)) {
      // Stage 1: Driver Location ➔ Pickup Address
      origin = driverLoc ? [driverLoc.lng, driverLoc.lat] : [ride.pickupLng, ride.pickupLat];
      destination = [ride.pickupLng, ride.pickupLat];
    } else {
      // Pre-match / Requested: Full trip route
      origin = [ride.pickupLng, ride.pickupLat];
      destination = [ride.dropoffLng, ride.dropoffLat];
    }

    // Only fetch if origin and destination are distinct; otherwise clear stale route
    if (origin[0] !== destination[0] || origin[1] !== destination[1]) {
      fetchRouteGeometry(origin, destination, { signal: ctrl.signal })
        .then((res) => {
          if (active) {
            setRouteCoordinates(res.coordinates);
            setRouteDistanceKm(res.distanceKm);
            setRouteDurationMin(res.durationMin);
          }
        })
        .catch(() => {});
    } else {
      Promise.resolve().then(() => {
        if (active) {
          setRouteCoordinates([]);
        }
      });
    }

    return () => {
      active = false;
      ctrl.abort();
    };
  }, [ride.status, driverLoc?.lat, driverLoc?.lng, ride.pickupLat, ride.pickupLng, ride.dropoffLat, ride.dropoffLng]);

  // Compute Road Progress ETA
  const remainingDistanceKm = trackingData?.driverDistanceToTargetKm ?? null;
  const progressEtaMin =
    remainingDistanceKm != null && routeDistanceKm > 0
      ? calculateProgressEta(routeDurationMin, routeDistanceKm, remainingDistanceKm)
      : trackingData?.estimatedArrivalMin || Math.round(routeDurationMin);

  const getStepIndex = (status: RideStatus) => {
    return STATUS_STEPS.findIndex((s) => s.status === status);
  };

  const currentStepIdx = getStepIndex(ride.status);

  const lowerVehicleTiers: Array<'STANDARD' | 'PREMIUM'> =
    ride.vehicleType === 'XL'
      ? ['PREMIUM', 'STANDARD']
      : ride.vehicleType === 'PREMIUM'
        ? ['STANDARD']
        : [];

  const handleSwitchVehicleType = async (targetTier: 'STANDARD' | 'PREMIUM') => {
    setIsSwitchingTier(true);
    setMessage(null);
    try {
      const updateRes = await apiClient.updateRideVehicleType(ride.id, targetTier);
      const updatedRide = (updateRes.data as any)?.ride ?? updateRes.data;
      if (updatedRide) {
        onRideUpdated?.(updatedRide);
      }
      setShowDowngradeOptions(false);

      const matchRes = await apiClient.matchRide(ride.id, {
        maxRadiusKm: 100,
        vehicleType: targetTier,
      });
      const matchedRide = (matchRes.data as any)?.ride ?? matchRes.data;
      if (matchedRide?.driver) {
        lastAssignedDriverRef.current = {
          id: matchedRide.driver.id,
          name: matchedRide.driver.user?.name || matchedRide.driver.name || 'Driver',
        };
      }
      if (matchedRide) {
        onRideUpdated?.(matchedRide);
      }
      setMessage({
        text: `Switched to ${targetTier.toLowerCase()} cab and assigned a driver. Waiting for confirmation.`,
        type: 'success',
      });
      onRefresh();
    } catch (err: any) {
      setMessage({
        text: err.message || `Switched to ${targetTier.toLowerCase()}, but no ${targetTier.toLowerCase()} drivers are available yet.`,
        type: 'error',
      });
      onRefresh();
    } finally {
      setIsSwitchingTier(false);
    }
  };

  const handleTriggerMatch = async () => {
    setIsMatching(true);
    setShowDowngradeOptions(false);
    setMessage(null);
    try {
      const res = await apiClient.matchRide(ride.id, {
        maxRadiusKm: 100,
        vehicleType: ride.vehicleType,
      });
      if (res.data) {
        setMessage({ text: 'Driver assigned. Waiting for driver confirmation.', type: 'success' });
        setTimeout(() => {
          setMessage((prev) => (prev?.text?.includes('Waiting for driver confirmation') ? null : prev));
        }, 5000);
        const updated = (res.data as any)?.ride ?? res.data;
        if (updated?.driver) {
          lastAssignedDriverRef.current = {
            id: updated.driver.id,
            name: updated.driver.user?.name || updated.driver.name || 'Driver',
          };
        }
        onRideUpdated?.(updated);
        onRefresh();
      } else if (res.success) {
        setMessage({ text: 'Driver assigned. Waiting for driver confirmation.', type: 'success' });
        setTimeout(() => {
          setMessage((prev) => (prev?.text?.includes('Waiting for driver confirmation') ? null : prev));
        }, 5000);
        onRefresh();
      } else {
        setMessage({ text: 'Match dispatched. Refreshing status.', type: 'info' });
        onRefresh();
      }
    } catch (err: any) {
      if (lowerVehicleTiers.length > 0) {
        setShowDowngradeOptions(true);
      }
      setMessage({
        text: err.message || 'No drivers available at this moment.',
        type: 'error',
      });
    } finally {
      setIsMatching(false);
    }
  };

  // Fetch nearby available drivers when ride is REQUESTED and unassigned
  useEffect(() => {
    if (ride.status !== 'REQUESTED' || ride.driver) return;

    let isMounted = true;
    const fetchDrivers = () => {
      setIsLoadingDrivers(true);
      apiClient
        .getNearbyDrivers({
          pickupLat: ride.pickupLat,
          pickupLng: ride.pickupLng,
          maxRadiusKm: 100,
          vehicleType: ride.vehicleType,
        })
        .then((res) => {
          if (!isMounted) return;
          const list = res.data?.drivers || [];
          setAvailableDrivers(list);
        })
        .catch(() => {
          if (!isMounted) return;
          setAvailableDrivers([]);
        })
        .finally(() => {
          if (isMounted) setIsLoadingDrivers(false);
        });
    };

    fetchDrivers();
    const timer = setInterval(fetchDrivers, 5000);
    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, [ride.id, ride.status, ride.driver, ride.pickupLat, ride.pickupLng, ride.vehicleType]);

  const handleAssignDriver = async (driverId: string) => {
    setAssigningDriverId(driverId);
    setMessage(null);
    try {
      const chosen = availableDrivers.find((d: any) => (d.driverId || d.id) === driverId);
      const chosenName = chosen?.name || chosen?.user?.name || 'Driver';
      lastAssignedDriverRef.current = { id: driverId, name: chosenName };

      const res = await apiClient.assignRideDriver(ride.id, driverId);
      if (res.data) {
        setMessage({ text: 'Driver assigned successfully. Waiting for driver confirmation.', type: 'success' });
        setTimeout(() => {
          setMessage((prev) => (prev?.text?.includes('Waiting for driver confirmation') ? null : prev));
        }, 5000);
        const updated = (res.data as any)?.ride ?? res.data;
        onRideUpdated?.(updated);
        onRefresh();
      } else if (res.success) {
        setMessage({ text: 'Driver assigned successfully. Waiting for driver confirmation.', type: 'success' });
        setTimeout(() => {
          setMessage((prev) => (prev?.text?.includes('Waiting for driver confirmation') ? null : prev));
        }, 5000);
        onRefresh();
      }
    } catch (err: any) {
      setMessage({
        text: err.message || 'Failed to assign driver',
        type: 'error',
      });
    } finally {
      setAssigningDriverId(null);
    }
  };

  const handleCancelRide = async () => {
    setIsCancelling(true);
    setMessage(null);
    try {
      const res = await apiClient.cancelRide(ride.id);
      const updated = (res.data as any)?.ride ?? res.data ?? { ...ride, status: 'CANCELLED' as const };
      if (updated) {
        onRideUpdated?.(updated);
      }
      onRefresh();
    } catch (err: any) {
      setMessage({
        text: err.message || 'Failed to cancel ride',
        type: 'error',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const handleRefreshClick = async () => {
    setIsRefreshing(true);
    try {
      onRefresh();
    } finally {
      setTimeout(() => setIsRefreshing(false), 800);
    }
  };

  const isActiveStatus = ['REQUESTED', 'MATCHED', 'ACCEPTED', 'IN_PROGRESS'].includes(ride.status);

  return (
    <>
      {declineAlertModal && (
        <div className="modal-backdrop" style={{ zIndex: 1000 }}>
          <div className="modal-card" style={{ maxWidth: '420px', textAlign: 'center' }}>
            <div
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '50%',
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                color: 'var(--semantic-red, #dc2626)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 1rem',
              }}
            >
              <CloseIcon size={24} color="var(--semantic-red, #dc2626)" />
            </div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
              Ride Request Declined
            </h3>
            <p className="text-muted text-sm" style={{ marginBottom: '1.5rem', lineHeight: '1.5' }}>
              <strong>{declineAlertModal.driverName}</strong> has declined your ride request.
              <br />
              Please choose another available driver from the list below.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '0.625rem' }}
              onClick={() => setDeclineAlertModal(null)}
            >
              Select Another Driver
            </button>
          </div>
        </div>
      )}

      <div className="card active-ride-card">
      <div className="card-header">
        <div className="active-header-left">
          <span className="live-tag">
            {isActiveStatus && <span className="status-dot"></span>}
            {isActiveStatus ? 'Active' : 'Completed'}
          </span>
          <span className="ride-id-text text-muted text-xs tabular-nums">ID: {ride.id.slice(0, 8)}</span>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {['REQUESTED', 'MATCHED'].includes(ride.status) && (
            <button
              className="btn btn-xs btn-outline"
              onClick={handleCancelRide}
              disabled={isCancelling}
              style={{ color: 'var(--semantic-red)' }}
              title="Cancel Ride"
            >
              <CloseIcon size={12} />
              <span>{isCancelling ? 'Cancelling…' : 'Cancel'}</span>
            </button>
          )}
          <button
            className="btn btn-xs btn-outline"
            onClick={handleRefreshClick}
            disabled={isRefreshing}
          >
            <RefreshIcon size={12} />
            <span>{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {message && !(ride.status !== 'MATCHED' && message.text?.includes('Waiting for driver confirmation')) && (
        <div className={`alert alert-${message.type === 'error' ? 'error' : message.type === 'success' ? 'success' : 'info'}`}>
          {message.text}
        </div>
      )}

      {/* Ride Progress Stepper */}
      <div className="progress-stepper">
        {STATUS_STEPS.map((step, idx) => {
          const isDone = idx < currentStepIdx;
          const isCurrent = idx === currentStepIdx;
          return (
            <div
              key={step.status}
              className={`step-item ${isDone ? 'step-done' : ''} ${isCurrent ? 'step-current' : ''}`}
            >
              <div className="step-bubble">
                {isDone ? <CheckIcon size={12} /> : <span>{idx + 1}</span>}
              </div>
              <span className="step-label">{step.label}</span>
            </div>
          );
        })}
      </div>

      {/* Live Vector Dispatch Map */}
      <div className="active-ride-map-wrapper" style={{ marginTop: '0.75rem', marginBottom: '0.75rem' }}>
        <UberMap
          pickupCoords={pickupCoords}
          dropoffCoords={dropoffCoords}
          driverCoords={targetDriverCoords}
          driverBearing={driverBearing}
          routeCoordinates={routeCoordinates}
          interactivePins={false}
          nearbySupply={activeNearbySupply}
        />
      </div>

      {/* Locations Summary */}
      <div className="trip-route-summary">
        <div className="route-stop">
          <div className="waypoint-indicator" style={{ marginTop: '3px' }}>
            <span className="waypoint-ring"></span>
          </div>
          <div>
            <div className="stop-label text-muted">Pickup</div>
            <div className="stop-address">{ride.pickupAddress}</div>
          </div>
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

      {/* Ride Metrics */}
      {(ride.distanceKm || ride.durationMin) && (
        <div className="ride-metrics-strip">
          {ride.distanceKm && (
            <span className="metric-chip tabular-nums">{ride.distanceKm.toFixed(1)} km</span>
          )}
          {ride.durationMin && (
            <span className="metric-chip tabular-nums">~{Math.round(ride.durationMin)} min</span>
          )}
          {ride.fare && (
            <span className="metric-chip fare-chip tabular-nums">₹{Math.round(ride.fare.totalFare)}</span>
          )}
        </div>
      )}

      {/* Driver Info Card */}
      {ride.driver ? (
        <div className="driver-assigned-card">
          <div className="driver-info-avatar">
            <CarIcon size={18} />
          </div>
          <div className="driver-info-details">
            <div className="driver-name-row">
              <span className="font-medium text-sm">{ride.driver.user?.name || 'Assigned Driver'}</span>
              <span className="rating-pill tabular-nums">
                <StarIcon size={12} filled color="var(--semantic-amber)" />
                {ride.driver.rating != null ? ride.driver.rating.toFixed(1) : '5.0'}
              </span>
            </div>
            <div className="vehicle-details-row text-xs text-muted">
              <span>{ride.driver.vehicleModel}</span>
              <span>•</span>
              <span className="plate-badge tabular-nums">{ride.driver.vehiclePlate}</span>
              {ride.driver.vehicleColor && (
                <>
                  <span>•</span>
                  <span>{ride.driver.vehicleColor}</span>
                </>
              )}
            </div>
            {ride.driver.user?.phone && (
              <div className="driver-contact text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                <PhoneIcon size={12} />
                <span className="tabular-nums">{ride.driver.user.phone}</span>
              </div>
            )}
            {ride.status === 'MATCHED' && (
              <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="status-dot"></span>
                <span className="text-xs text-muted" style={{ fontWeight: 500 }}>
                  Ride request dispatched. Waiting for {ride.driver.user?.name || 'driver'} to accept…
                </span>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Live Ride Tracking Telemetry */}
      {isTrackable && trackingData && (
        <div className="ride-tracking-telemetry-box">
          <div className="tracking-header">
            <span className="live-telemetry-badge">
              <span className="status-dot"></span> Telemetry active
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {isStaleTelemetry ? (
                <span className="badge badge-warning" style={{ fontSize: '10px' }}>
                  Signal delayed (&gt;30s)
                </span>
              ) : (
                <span className="badge badge-subtle" style={{ fontSize: '10px' }}>
                  Live GPS
                </span>
              )}
              <span className="tracking-eta-pill tabular-nums">
                ETA {progressEtaMin} min ({remainingDistanceKm != null ? `${remainingDistanceKm.toFixed(1)} km to ` : ''}{trackingData.targetType === 'PICKUP' ? 'pickup' : 'destination'})
              </span>
            </div>
          </div>
          <div className="tracking-details-row text-xs text-muted">
            <span>
              Target: <strong className="text-secondary font-medium">{trackingData.targetType === 'PICKUP' ? 'Pickup waypoint' : 'Dropoff waypoint'}</strong>
            </span>
            <span style={{ margin: '0 6px' }}>•</span>
            <span>
              Driver GPS: <span className="tabular-nums font-medium text-secondary">{trackingData.driverCurrentLocation.lat.toFixed(4)}, {trackingData.driverCurrentLocation.lng.toFixed(4)}</span>
            </span>
          </div>
        </div>
      )}

      {!ride.driver && ride.status === 'REQUESTED' && (
        <div className="unassigned-dispatch-banner" style={{ padding: '1rem', border: '1px solid var(--border-subtle, #e5e7eb)', borderRadius: '10px' }}>
          {declinedDriverIds.length > 0 && (
            <div
              className="alert alert-error"
              style={{
                margin: '0 0 1rem 0',
                padding: '0.625rem 0.875rem',
                fontSize: '0.8125rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <CloseIcon size={14} color="var(--semantic-red, #dc2626)" />
              <span>
                A previously requested driver declined your trip. Please choose a different driver from the list below.
              </span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div>
              <div className="font-medium text-sm text-primary">Ride Requested</div>
              <div className="dispatch-text text-xs text-muted" style={{ marginTop: '2px' }}>
                Select a driver from the list below, or click Auto-match to assign the closest one.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                className="btn btn-sm btn-primary"
                onClick={handleTriggerMatch}
                disabled={isMatching}
              >
                {isMatching ? 'Matching…' : '⚡ Auto-match nearest'}
              </button>
              <button
                className="btn btn-sm btn-outline"
                onClick={handleCancelRide}
                disabled={isCancelling}
                style={{ color: 'var(--semantic-red)' }}
              >
                {isCancelling ? 'Cancelling…' : 'Cancel ride'}
              </button>
            </div>
          </div>

          {/* List of Available Nearby Drivers */}
          <div className="nearby-drivers-section" style={{ marginTop: '1rem', borderTop: '1px solid var(--border-subtle, #e5e7eb)', paddingTop: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <span className="text-xs font-semibold text-muted" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Available Drivers in Area ({availableDrivers.length})
              </span>
              {isLoadingDrivers && (
                <span className="text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <RefreshIcon size={11} /> Scanning…
                </span>
              )}
            </div>

            {availableDrivers.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {availableDrivers.map((d: any) => {
                  const dId = d.driverId || d.id;
                  const isThisAssigning = assigningDriverId === dId;
                  const isDeclined = declinedDriverIds.includes(dId);
                  return (
                    <div
                      key={dId}
                      className="driver-candidate-item"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.625rem 0.75rem',
                        backgroundColor: isDeclined ? 'var(--bg-subtle, #f9fafb)' : 'var(--bg-surface-elevated, #ffffff)',
                        border: isDeclined ? '1px dashed var(--border-subtle, #e5e7eb)' : '1px solid var(--border-subtle, #e5e7eb)',
                        borderRadius: '8px',
                        gap: '0.75rem',
                        opacity: isDeclined ? 0.65 : 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', minWidth: 0 }}>
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            backgroundColor: isDeclined ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-subtle, #f3f4f6)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <CarIcon size={16} color={isDeclined ? 'var(--semantic-red, #dc2626)' : 'currentColor'} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', flexWrap: 'wrap' }}>
                            <span className="font-medium text-sm text-primary" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {d.name || 'Available Driver'}
                            </span>
                            {isDeclined && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 600,
                                  color: 'var(--semantic-red, #dc2626)',
                                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                  border: '1px solid rgba(239, 68, 68, 0.25)',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                }}
                              >
                                Declined
                              </span>
                            )}
                            <span className="rating-pill tabular-nums" style={{ fontSize: '11px', padding: '1px 4px' }}>
                              <StarIcon size={10} filled color="var(--semantic-amber)" />
                              {d.rating != null ? d.rating.toFixed(1) : '5.0'}
                            </span>
                          </div>
                          <div className="text-xs text-muted" style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            <span>{d.vehicleModel || d.vehicleType}</span>
                            {d.vehiclePlate && (
                              <>
                                <span>•</span>
                                <span className="plate-badge tabular-nums" style={{ fontSize: '10px', padding: '0px 3px' }}>{d.vehiclePlate}</span>
                              </>
                            )}
                            <span>•</span>
                            <span className="tabular-nums font-medium text-secondary">
                              {d.distanceKm != null ? `${d.distanceKm.toFixed(1)} km away` : 'Nearby'}
                            </span>
                            {d.estimatedArrivalMin != null && <span>(~{Math.round(d.estimatedArrivalMin)} min)</span>}
                          </div>
                        </div>
                      </div>
                      <button
                        className={`btn btn-sm ${isDeclined ? 'btn-outline' : 'btn-primary'}`}
                        onClick={() => handleAssignDriver(dId)}
                        disabled={isThisAssigning || isMatching || isDeclined}
                        style={{
                          flexShrink: 0,
                          padding: '0.35rem 0.75rem',
                          fontSize: '12px',
                          ...(isDeclined ? { opacity: 0.6, cursor: 'not-allowed' } : {}),
                        }}
                        title={isDeclined ? 'This driver previously declined your request' : 'Select this driver'}
                      >
                        {isThisAssigning ? 'Assigning…' : isDeclined ? 'Declined' : 'Select'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-muted" style={{ padding: '0.75rem', textAlign: 'center', backgroundColor: 'var(--bg-subtle, #f9fafb)', borderRadius: '6px' }}>
                {isLoadingDrivers ? (
                  `Scanning area for active ${ride.vehicleType ? ride.vehicleType.toLowerCase() : ''} drivers…`
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'center' }}>
                    <span>
                      No online {ride.vehicleType ? ride.vehicleType.toLowerCase() : ''} drivers found nearby yet.
                    </span>
                    {lowerVehicleTiers.length > 0 && (
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                        {lowerVehicleTiers.map((tier) => (
                          <button
                            key={tier}
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => handleSwitchVehicleType(tier)}
                            disabled={isSwitchingTier || isMatching}
                          >
                            {isSwitchingTier ? 'Switching…' : `Switch to ${tier === 'PREMIUM' ? 'Premium' : 'Standard'} & Retry`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {showDowngradeOptions && availableDrivers.length > 0 && lowerVehicleTiers.length > 0 && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5rem' }}>
                {lowerVehicleTiers.map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    className="btn btn-xs btn-outline"
                    onClick={() => handleSwitchVehicleType(tier)}
                    disabled={isSwitchingTier || isMatching}
                  >
                    {isSwitchingTier ? 'Switching…' : `Switch to ${tier === 'PREMIUM' ? 'Premium' : 'Standard'} & Retry`}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Trip Completed & Rating Prompt */}
      {ride.status === 'COMPLETED' && (
        <div className="trip-completed-panel">
          <div className="completed-fare-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <span className="text-sm text-muted">Final Fare</span>
            <span className="text-lg font-semibold tabular-nums">₹{ride.fare?.totalFare ? Math.round(ride.fare.totalFare) : '—'}</span>
          </div>
          <button
            className="btn btn-primary btn-block"
            onClick={() => onOpenFeedback(ride.id)}
          >
            <StarIcon size={14} />
            <span>Rate trip</span>
          </button>
        </div>
      )}
    </div>
    </>
  );
};
