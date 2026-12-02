import React, { useState, useEffect, useRef, useMemo } from 'react';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { Ride, VehicleType } from '../../types';
import { calculateFareBreakdown } from '../../utils/fare.ts';
import { buildFallbackRoute, fetchRouteGeometry } from '../../utils/routing.ts';
import { PRESET_ROUTES } from '../../constants/routes.ts';
import { CarIcon, SedanIcon, VanIcon } from '../common/Icons';
import { UberMap } from '../map/UberMap';
import { searchPlaces, reverseGeocode, type GeocodingResult } from '../../utils/geocoding.ts';

export { PRESET_ROUTES };

export interface RideBookingCardProps {
  onRideCreated: (ride: Ride) => void;
  onOpenAuth: () => void;
}

export const RideBookingCard: React.FC<RideBookingCardProps> = ({ onRideCreated, onOpenAuth }) => {
  const { isAuthenticated } = useAuth();
  const [pickupAddress, setPickupAddress] = useState(PRESET_ROUTES[0].pickupAddress);
  const [pickupLat, setPickupLat] = useState<number>(PRESET_ROUTES[0].pickupLat);
  const [pickupLng, setPickupLng] = useState<number>(PRESET_ROUTES[0].pickupLng);

  const [dropoffAddress, setDropoffAddress] = useState(PRESET_ROUTES[0].dropoffAddress);
  const [dropoffLat, setDropoffLat] = useState<number>(PRESET_ROUTES[0].dropoffLat);
  const [dropoffLng, setDropoffLng] = useState<number>(PRESET_ROUTES[0].dropoffLng);

  const pickupCoords = useMemo<[number, number]>(() => [pickupLng, pickupLat], [pickupLng, pickupLat]);
  const dropoffCoords = useMemo<[number, number]>(() => [dropoffLng, dropoffLat], [dropoffLng, dropoffLat]);

  const [vehicleType, setVehicleType] = useState<VehicleType>('STANDARD');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Autocomplete Suggestions State
  const [pickupSuggestions, setPickupSuggestions] = useState<GeocodingResult[]>([]);
  const [dropoffSuggestions, setDropoffSuggestions] = useState<GeocodingResult[]>([]);
  const pickupSearchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropoffSearchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Privacy-Preserving Nearby Driver Radar State
  const [nearbySupply, setNearbySupply] = useState<Array<{ approxLat: number; approxLng: number; vehicleType?: string }>>([]);
  const [supplySummary, setSupplySummary] = useState<{ availableCount: number; estimatedPickupWaitMin: number } | null>(null);
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);

  // Road Routing & Fallback State
  const initialFallback = buildFallbackRoute(
    [PRESET_ROUTES[0].pickupLng, PRESET_ROUTES[0].pickupLat],
    [PRESET_ROUTES[0].dropoffLng, PRESET_ROUTES[0].dropoffLat]
  );
  const [roadDistanceKm, setRoadDistanceKm] = useState<number>(initialFallback.distanceKm);
  const [roadDurationMin, setRoadDurationMin] = useState<number>(initialFallback.durationMin);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>(initialFallback.coordinates);
  const [isApproximateFallback, setIsApproximateFallback] = useState<boolean>(false);

  // Debounced Route Fetching (300ms) with AbortController cancellation
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const result = await fetchRouteGeometry(
          [pickupLng, pickupLat],
          [dropoffLng, dropoffLat],
          { signal: ctrl.signal }
        );
        if (active) {
          setRoadDistanceKm(result.distanceKm);
          setRoadDurationMin(result.durationMin);
          setRouteCoordinates(result.coordinates);
          setIsApproximateFallback(result.isApproximateFallback);
        }
      } catch (err: any) {
        if (active && !ctrl.signal.aborted) {
          const fallback = buildFallbackRoute([pickupLng, pickupLat], [dropoffLng, dropoffLat]);
          setRoadDistanceKm(fallback.distanceKm);
          setRoadDurationMin(fallback.durationMin);
          setRouteCoordinates(fallback.coordinates);
          setIsApproximateFallback(true);
        }
      }
    }, 300);

    return () => {
      active = false;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [pickupLat, pickupLng, dropoffLat, dropoffLng]);

  // Query Privacy-Preserving Pre-Match Nearby Supply Radar
  useEffect(() => {
    apiClient
      .getNearbyDrivers({
        pickupLat,
        pickupLng,
        maxRadiusKm: 100,
        vehicleType,
      })
      .then((res) => {
        if (res.data?.summary) {
          setNearbySupply(res.data.summary.coarsePositions || []);
          setSupplySummary({
            availableCount: res.data.summary.availableCount,
            estimatedPickupWaitMin: res.data.summary.estimatedPickupWaitMin,
          });
        }
        if (res.data?.drivers) {
          setAvailableDrivers(res.data.drivers);
        }
      })
      .catch(() => {
        setAvailableDrivers([]);
      });
  }, [pickupLat, pickupLng, vehicleType]);

  // Handle Reverse Geocoding on Map Pin Drop
  const handlePickupPinChange = async ([lng, lat]: [number, number]) => {
    setPickupLng(lng);
    setPickupLat(lat);
    try {
      const addr = await reverseGeocode(lat, lng);
      if (addr) setPickupAddress(addr);
    } catch {}
  };

  const handleDropoffPinChange = async ([lng, lat]: [number, number]) => {
    setDropoffLng(lng);
    setDropoffLat(lat);
    try {
      const addr = await reverseGeocode(lat, lng);
      if (addr) setDropoffAddress(addr);
    } catch {}
  };

  // Handle Autocomplete Input for Pickup
  const handlePickupInputChange = (val: string) => {
    setPickupAddress(val);
    if (pickupSearchTimeout.current) clearTimeout(pickupSearchTimeout.current);

    if (val.trim().length >= 2) {
      pickupSearchTimeout.current = setTimeout(async () => {
        try {
          const results = await searchPlaces(val, { lat: pickupLat, lng: pickupLng });
          setPickupSuggestions(results);
        } catch {
          setPickupSuggestions([]);
        }
      }, 350);
    } else {
      setPickupSuggestions([]);
    }
  };

  // Handle Autocomplete Input for Dropoff
  const handleDropoffInputChange = (val: string) => {
    setDropoffAddress(val);
    if (dropoffSearchTimeout.current) clearTimeout(dropoffSearchTimeout.current);

    if (val.trim().length >= 2) {
      dropoffSearchTimeout.current = setTimeout(async () => {
        try {
          const results = await searchPlaces(val, { lat: dropoffLat, lng: dropoffLng });
          setDropoffSuggestions(results);
        } catch {
          setDropoffSuggestions([]);
        }
      }, 350);
    } else {
      setDropoffSuggestions([]);
    }
  };

  const handleSelectPickupSuggestion = (item: GeocodingResult) => {
    setPickupAddress(item.name);
    setPickupLat(parseFloat(item.lat.toFixed(5)));
    setPickupLng(parseFloat(item.lng.toFixed(5)));
    setPickupSuggestions([]);
  };

  const handleSelectDropoffSuggestion = (item: GeocodingResult) => {
    setDropoffAddress(item.name);
    setDropoffLat(parseFloat(item.lat.toFixed(5)));
    setDropoffLng(parseFloat(item.lng.toFixed(5)));
    setDropoffSuggestions([]);
  };

  // Compute live authoritative fare breakdown using road distance
  const fareBreakdown = calculateFareBreakdown(roadDistanceKm, vehicleType);

  const handleApplyPreset = (preset: typeof PRESET_ROUTES[0]) => {
    setPickupAddress(preset.pickupAddress);
    setPickupLat(preset.pickupLat);
    setPickupLng(preset.pickupLng);
    setDropoffAddress(preset.dropoffAddress);
    setDropoffLat(preset.dropoffLat);
    setDropoffLng(preset.dropoffLng);
    setPickupSuggestions([]);
    setDropoffSuggestions([]);
  };

  const handleBookRide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await apiClient.requestRide({
        pickupAddress,
        pickupLat,
        pickupLng,
        dropoffAddress,
        dropoffLat,
        dropoffLng,
        distanceKm: roadDistanceKm,
        durationMin: roadDurationMin,
        vehicleType,
      });

      const rideData = (res.data as any)?.ride ?? res.data;
      if (rideData) {
        onRideCreated(rideData);
      }
    } catch (err: any) {
      if (err.statusCode === 401) {
        onOpenAuth();
      }
      if (err.statusCode === 409) {
        setErrorMessage('You already have an active ride in progress. Complete or cancel your active ride before requesting a new one.');
      } else {
        setErrorMessage(err.message || 'Failed to request ride');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="card booking-card">
      <div className="card-header">
        <div className="card-title-group">
          <h2>Request a ride</h2>
          <p className="text-muted">Set pickup and destination waypoints</p>
        </div>
        <div className="preset-selector">
          <label className="text-xs text-muted">Corridor:</label>
          <select
            className="form-select-sm"
            aria-label="Preset Route Selector"
            onChange={(e) => {
              const selected = PRESET_ROUTES[Number(e.target.value)];
              if (selected) handleApplyPreset(selected);
            }}
          >
            {PRESET_ROUTES.map((p, idx) => (
              <option key={idx} value={idx}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <form onSubmit={handleBookRide} className="booking-form">
        {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

        {/* Nearby Drivers Privacy Radar Badge */}
        {supplySummary && supplySummary.availableCount > 0 && (
          <div
            className="badge badge-subtle"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              fontSize: '11px',
              width: 'fit-content',
            }}
          >
            <span className="status-dot"></span>
            <span>
              {supplySummary.availableCount} drivers active in area • ~{supplySummary.estimatedPickupWaitMin} min pickup
            </span>
          </div>
        )}

        {/* Nearby Drivers Active Preview */}
        {availableDrivers.length > 0 && (
          <div
            className="nearby-drivers-summary-row"
            style={{
              display: 'flex',
              gap: '6px',
              flexWrap: 'wrap',
              margin: '0.25rem 0 0.5rem 0',
            }}
          >
            {availableDrivers.map((d: any) => (
              <span
                key={d.driverId || d.id}
                className="badge badge-subtle"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11px',
                  padding: '3px 8px',
                }}
              >
                <CarIcon size={12} />
                <span className="font-medium text-secondary">{d.name}</span>
                <span className="text-muted">({d.vehicleModel || d.vehicleType})</span>
                <span className="tabular-nums font-medium text-primary">
                  {d.distanceKm != null ? `${d.distanceKm.toFixed(1)} km` : ''}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Interactive Map View */}
        <div className="booking-map-wrapper" style={{ marginBottom: '0.25rem' }}>
          <UberMap
            pickupCoords={pickupCoords}
            dropoffCoords={dropoffCoords}
            routeCoordinates={routeCoordinates}
            isApproximateFallback={isApproximateFallback}
            onPickupChange={handlePickupPinChange}
            onDropoffChange={handleDropoffPinChange}
            interactivePins={true}
            nearbySupply={nearbySupply}
          />
        </div>

        <div className="location-inputs-group">
          {/* Pickup Input with Autocomplete */}
          <div className="location-input-field">
            <div className="waypoint-indicator">
              <span className="waypoint-ring" title="Pickup waypoint"></span>
            </div>
            <div className="input-with-coords autocomplete-wrapper">
              <label>Pickup location</label>
              <input
                type="text"
                className="form-control"
                value={pickupAddress}
                onChange={(e) => handlePickupInputChange(e.target.value)}
                placeholder="Search or enter pickup address"
                required
              />
              {pickupSuggestions.length > 0 && (
                <ul className="autocomplete-dropdown">
                  {pickupSuggestions.map((item, idx) => (
                    <li
                      key={idx}
                      className="autocomplete-item"
                      onClick={() => handleSelectPickupSuggestion(item)}
                    >
                      <span className="autocomplete-item-name">{item.name}</span>
                      <span className="autocomplete-item-desc">{item.description}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="coords-preview tabular-nums">
                Lat: {pickupLat.toFixed(4)}, Lng: {pickupLng.toFixed(4)}
              </div>
            </div>
          </div>

          <div className="location-connector">
            <span className="corridor-line"></span>
          </div>

          {/* Destination Input with Autocomplete */}
          <div className="location-input-field">
            <div className="waypoint-indicator">
              <span className="waypoint-square" title="Destination waypoint"></span>
            </div>
            <div className="input-with-coords autocomplete-wrapper">
              <label>Destination</label>
              <input
                type="text"
                className="form-control"
                value={dropoffAddress}
                onChange={(e) => handleDropoffInputChange(e.target.value)}
                placeholder="Search or enter destination address"
                required
              />
              {dropoffSuggestions.length > 0 && (
                <ul className="autocomplete-dropdown">
                  {dropoffSuggestions.map((item, idx) => (
                    <li
                      key={idx}
                      className="autocomplete-item"
                      onClick={() => handleSelectDropoffSuggestion(item)}
                    >
                      <span className="autocomplete-item-name">{item.name}</span>
                      <span className="autocomplete-item-desc">{item.description}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="coords-preview tabular-nums">
                Lat: {dropoffLat.toFixed(4)}, Lng: {dropoffLng.toFixed(4)}
              </div>
            </div>
          </div>
        </div>

        {/* Vehicle Selection Section */}
        <div className="vehicle-selection-section">
          <label className="section-label">Vehicle tier</label>
          <div className="vehicle-cards-grid">
            <button
              type="button"
              className={`vehicle-card ${vehicleType === 'STANDARD' ? 'selected' : ''}`}
              onClick={() => setVehicleType('STANDARD')}
            >
              <div className="vehicle-icon"><CarIcon size={24} /></div>
              <div className="vehicle-name">Standard</div>
              <div className="vehicle-rate tabular-nums">₹30 base + ₹12/km</div>
              <div className="vehicle-price tabular-nums">₹{Math.round(calculateFareBreakdown(roadDistanceKm, 'STANDARD').totalFare)}</div>
            </button>

            <button
              type="button"
              className={`vehicle-card ${vehicleType === 'PREMIUM' ? 'selected' : ''}`}
              onClick={() => setVehicleType('PREMIUM')}
            >
              <div className="vehicle-icon"><SedanIcon size={24} /></div>
              <div className="vehicle-name">Premium</div>
              <div className="vehicle-rate tabular-nums">₹60 base + ₹20/km</div>
              <div className="vehicle-price tabular-nums">₹{Math.round(calculateFareBreakdown(roadDistanceKm, 'PREMIUM').totalFare)}</div>
            </button>

            <button
              type="button"
              className={`vehicle-card ${vehicleType === 'XL' ? 'selected' : ''}`}
              onClick={() => setVehicleType('XL')}
            >
              <div className="vehicle-icon"><VanIcon size={24} /></div>
              <div className="vehicle-name">Uber XL</div>
              <div className="vehicle-rate tabular-nums">₹50 base + ₹16/km</div>
              <div className="vehicle-price tabular-nums">₹{Math.round(calculateFareBreakdown(roadDistanceKm, 'XL').totalFare)}</div>
            </button>
          </div>
        </div>

        {/* Fare Summary Breakdown */}
        <div className="fare-summary-panel">
          <div className="fare-summary-row">
            <span>Trip distance</span>
            <div style={{ textAlign: 'right' }}>
              <span className="font-medium tabular-nums">{roadDistanceKm.toFixed(1)} km (~{roadDurationMin} min)</span>
              {isApproximateFallback ? (
                <div style={{ fontSize: '11px', color: '#b45309' }}>
                  Approximate direct distance (road service offline)
                </div>
              ) : (
                <div style={{ fontSize: '11px', color: 'var(--text-secondary, #6b7280)' }}>
                  OSRM road network estimate
                </div>
              )}
            </div>
          </div>
          <div className="fare-summary-row">
            <span>Base rate ({vehicleType.toLowerCase()})</span>
            <span className="tabular-nums">₹{fareBreakdown.baseFare}</span>
          </div>
          <div className="fare-summary-row">
            <span>Distance rate</span>
            <span className="tabular-nums">₹{Math.round(fareBreakdown.distanceFare)} (₹{calculateFareBreakdown(1, vehicleType).distanceFare}/km)</span>
          </div>
          <div className="fare-summary-divider"></div>
          <div className="fare-summary-total">
            <span>Estimated total</span>
            <span className="total-amount tabular-nums">₹{Math.round(fareBreakdown.totalFare)}</span>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted, #9ca3af)', marginTop: '6px', lineHeight: 1.4 }}>
            Preview based on road route. Final fare calculated authoritatively by backend on ride completion.
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={isLoading}>
          {isLoading ? 'Searching for drivers…' : 'Request ride'}
        </button>
      </form>
    </div>
  );
};
