import React, { useEffect, useState, useRef, useMemo } from 'react';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { DriverProfile } from '../../types';
import { StarIcon, MapPinIcon, RadioIcon, SearchIcon } from '../common/Icons';
import { UberMap } from '../map/UberMap';
import { searchPlaces, reverseGeocode, type GeocodingResult } from '../../utils/geocoding.ts';

const GPS_CHECKPOINTS = [
  { name: 'Connaught Place, Central Delhi', lat: 28.6315, lng: 77.2167 },
  { name: 'DLF Cyber City, Gurugram', lat: 28.4952, lng: 77.0895 },
  { name: 'Sector 18 Market, Noida', lat: 28.5708, lng: 77.326 },
  { name: 'Select Citywalk, Saket', lat: 28.5284, lng: 77.2185 },
  { name: 'IGI Airport T3, New Delhi', lat: 28.5562, lng: 77.1 },
  { name: 'India Gate, Central Delhi', lat: 28.6129, lng: 77.2295 },
];

export const DriverStatusCard: React.FC = () => {
  const { driver: ctxDriver, isAuthenticated, updateDriverProfile } = useAuth();
  const [profile, setProfile] = useState<DriverProfile | null>(ctxDriver);
  const [isAvailable, setIsAvailable] = useState<boolean>(ctxDriver?.isAvailable ?? true);
  const [currentLat, setCurrentLat] = useState<number>(ctxDriver?.currentLat ?? 28.6315);
  const [currentLng, setCurrentLng] = useState<number>(ctxDriver?.currentLng ?? 77.2167);

  const driverCoords = useMemo<[number, number]>(() => [currentLng, currentLat], [currentLng, currentLat]);

  // Location search and autocomplete state
  const [locationQuery, setLocationQuery] = useState<string>('Connaught Place, Central Delhi');
  const [suggestions, setSuggestions] = useState<GeocodingResult[]>([]);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'info' | 'success' | 'error' } | null>(null);
  const [isPeriodicEnabled, setIsPeriodicEnabled] = useState<boolean>(false);
  const [lastBroadcastAt, setLastBroadcastAt] = useState<Date | null>(null);
  const [broadcastCount, setBroadcastCount] = useState<number>(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    apiClient
      .getDriverProfile()
      .then((res) => {
        if (res.data) {
          const profileData: any =
            (res.data as any)?.profile?.driverProfile ??
            (res.data as any)?.driverProfile ??
            res.data;
          setProfile(profileData as DriverProfile);
          if (profileData.isAvailable !== undefined) setIsAvailable(profileData.isAvailable);
          if (profileData.currentLat) setCurrentLat(profileData.currentLat);
          if (profileData.currentLng) setCurrentLng(profileData.currentLng);
        }
      })
      .catch(() => {
        if (ctxDriver) {
          setProfile(ctxDriver);
          setIsAvailable(ctxDriver.isAvailable);
        }
      });
  }, [isAuthenticated, ctxDriver]);

  // Periodic Telemetry Simulation (can be toggled on/off)
  useEffect(() => {
    if (!isAuthenticated || !isAvailable || !isPeriodicEnabled) return;

    const timer = setInterval(() => {
      const deltaLat = (Math.random() * 0.0004 - 0.0002);
      const deltaLng = (Math.random() * 0.0004 - 0.0002);
      const nextLat = parseFloat((currentLat + deltaLat).toFixed(5));
      const nextLng = parseFloat((currentLng + deltaLng).toFixed(5));

      apiClient
        .updateDriverLocation(nextLat, nextLng)
        .then((res) => {
          setCurrentLat(nextLat);
          setCurrentLng(nextLng);
          setLastBroadcastAt(new Date());
          setBroadcastCount((c) => c + 1);
          if (res.data) {
            setProfile((prev) => (prev ? { ...prev, currentLat: nextLat, currentLng: nextLng } : null));
          }
          updateDriverProfile({ currentLat: nextLat, currentLng: nextLng });
        })
        .catch(() => {
          setCurrentLat(nextLat);
          setCurrentLng(nextLng);
          setLastBroadcastAt(new Date());
          updateDriverProfile({ currentLat: nextLat, currentLng: nextLng });
        });
    }, 8000);

    return () => clearInterval(timer);
  }, [isAuthenticated, isAvailable, isPeriodicEnabled, currentLat, currentLng, updateDriverProfile]);

  const displayProfile = profile ?? ctxDriver;

  const handleToggleAvailability = async () => {
    const nextState = !isAvailable;
    setIsUpdating(true);
    setStatusMessage(null);
    try {
      const res = await apiClient.updateDriverAvailability(nextState);
      setIsAvailable(nextState);
      if (res.data) {
        setProfile((prev) => (prev ? { ...prev, isAvailable: nextState } : null));
      }
      updateDriverProfile({ isAvailable: nextState });
      setStatusMessage({
        text: `Driver status updated: ${nextState ? 'Online (accepting dispatches)' : 'Offline'}`,
        type: 'success',
      });
    } catch (err: any) {
      if (err.statusCode === 401 || err.statusCode === 403) {
        setStatusMessage({ text: 'Driver authentication required to change status.', type: 'error' });
      } else {
        setIsAvailable(nextState);
        updateDriverProfile({ isAvailable: nextState });
        setStatusMessage({
          text: `Status set to ${nextState ? 'Online' : 'Offline'} (offline mode)`,
          type: 'info',
        });
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleUpdateLocation = async (lat: number, lng: number, placeName?: string) => {
    const cleanLat = parseFloat(lat.toFixed(5));
    const cleanLng = parseFloat(lng.toFixed(5));

    setCurrentLat(cleanLat);
    setCurrentLng(cleanLng);
    if (placeName) {
      setLocationQuery(placeName);
    }
    setIsUpdating(true);
    setStatusMessage(null);

    try {
      const res = await apiClient.updateDriverLocation(cleanLat, cleanLng);
      if (res.data) {
        setProfile((prev) => (prev ? { ...prev, currentLat: cleanLat, currentLng: cleanLng } : null));
      }
      updateDriverProfile({ currentLat: cleanLat, currentLng: cleanLng });
      setBroadcastCount((c) => c + 1);
      setLastBroadcastAt(new Date());
      setStatusMessage({
        text: placeName
          ? `Driver positioned at: ${placeName}`
          : `Coordinates broadcast: ${cleanLat.toFixed(4)}, ${cleanLng.toFixed(4)}`,
        type: 'success',
      });
    } catch (err: any) {
      if (err.statusCode === 401 || err.statusCode === 403) {
        setStatusMessage({ text: 'Authentication required to broadcast location.', type: 'error' });
      } else {
        updateDriverProfile({ currentLat: cleanLat, currentLng: cleanLng });
        setStatusMessage({
          text: `Position updated to (${cleanLat.toFixed(4)}, ${cleanLng.toFixed(4)}) (local preview)`,
          type: 'info',
        });
      }
    } finally {
      setIsUpdating(false);
    }
  };

  // Search input change with Photon auto-fill
  const handleLocationSearch = (val: string) => {
    setLocationQuery(val);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    if (val.trim().length >= 2) {
      searchTimeoutRef.current = setTimeout(async () => {
        try {
          const results = await searchPlaces(val, { lat: currentLat, lng: currentLng, limit: 5 });
          setSuggestions(results);
        } catch {
          setSuggestions([]);
        }
      }, 300);
    } else {
      setSuggestions([]);
    }
  };

  const handleSelectSuggestion = (item: GeocodingResult) => {
    const displayName = item.city ? `${item.name}, ${item.city}` : item.name;
    setLocationQuery(displayName);
    setSuggestions([]);
    handleUpdateLocation(item.lat, item.lng, displayName);
  };

  const handleMapPinChange = async (lat: number, lng: number) => {
    handleUpdateLocation(lat, lng);
    try {
      const addr = await reverseGeocode(lat, lng);
      if (addr) setLocationQuery(addr);
    } catch {}
  };

  const handleNudge = (deltaLat: number, deltaLng: number) => {
    handleUpdateLocation(currentLat + deltaLat, currentLng + deltaLng);
  };

  return (
    <div className="card driver-status-card">
      <div className="card-header">
        <div>
          <h2>Driver status &amp; telemetry</h2>
          <p className="text-muted">Manage dispatch readiness, search place to position driver, and live GPS pin</p>
        </div>
        <div className="status-toggle-box">
          <button
            type="button"
            className={`btn-periodic-toggle ${isPeriodicEnabled ? 'active' : ''}`}
            onClick={() => setIsPeriodicEnabled(!isPeriodicEnabled)}
            title="Toggle periodic background telemetry drift vs fixed manual demo placement"
          >
            <RadioIcon size={13} color={isPeriodicEnabled && isAvailable ? 'var(--accent-text)' : 'var(--text-muted)'} />
            <span>{isPeriodicEnabled ? 'Auto-drift (8s)' : 'Fixed manual GPS'}</span>
          </button>
          <button
            className={`btn-status-toggle ${isAvailable ? 'online' : 'offline'}`}
            onClick={handleToggleAvailability}
            disabled={isUpdating}
          >
            <span className="toggle-dot"></span>
            <span>{isUpdating ? '…' : isAvailable ? 'Online' : 'Offline'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className={`alert alert-${statusMessage.type === 'error' ? 'error' : statusMessage.type === 'success' ? 'success' : 'info'}`}>
          {statusMessage.text}
        </div>
      )}

      {/* Driver Telemetry Status Bar */}
      <div className="driver-telemetry-grid">
        <div className="telemetry-item">
          <span className="telemetry-label">Status</span>
          <span className={`telemetry-val font-medium ${isAvailable ? 'text-success' : 'text-danger'}`}>
            {isAvailable ? 'Ready for dispatches' : 'Unavailable'}
          </span>
        </div>

        <div className="telemetry-item">
          <span className="telemetry-label">Registration</span>
          <span className="telemetry-val font-medium tabular-nums">
            {displayProfile?.vehiclePlate ?? 'DL-01-AB-1234'} ({displayProfile?.vehicleType ?? 'STANDARD'})
          </span>
        </div>

        <div className="telemetry-item">
          <span className="telemetry-label">Rating</span>
          <span className="telemetry-val font-medium tabular-nums text-warning" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <StarIcon size={14} filled color="var(--semantic-amber)" />
            {displayProfile?.rating != null ? displayProfile.rating.toFixed(1) : '5.0'} / 5.0
          </span>
        </div>

        <div className="telemetry-item">
          <span className="telemetry-label">Coordinates</span>
          <span className="telemetry-val font-medium tabular-nums">
            {currentLat.toFixed(4)}, {currentLng.toFixed(4)}
          </span>
        </div>

        {displayProfile?.vehicleModel && (
          <div className="telemetry-item">
            <span className="telemetry-label">Model</span>
            <span className="telemetry-val font-medium">{displayProfile.vehicleModel}</span>
          </div>
        )}

        <div className="telemetry-item">
          <span className="telemetry-label">Broadcast pings</span>
          <span className="telemetry-val font-medium tabular-nums">
            <span className="text-success font-medium">
              {broadcastCount} updates {lastBroadcastAt ? '• active' : ''}
            </span>
          </span>
        </div>
      </div>

      {/* Location Auto-Fill Search Field */}
      <div style={{ marginBottom: '1rem', padding: '0.875rem', backgroundColor: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-control)', border: '1px solid var(--border-subtle)' }}>
        <label className="text-xs text-muted" style={{ display: 'block', marginBottom: '0.375rem', fontWeight: 500 }}>
          Search place to position driver (auto-fill):
        </label>
        <div className="input-with-coords autocomplete-wrapper" style={{ position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <input
                type="text"
                className="input input-sm"
                value={locationQuery}
                onChange={(e) => handleLocationSearch(e.target.value)}
                placeholder="Type a location name (e.g. Connaught Place, Cyber City, Saket)..."
                style={{ width: '100%', paddingLeft: '28px' }}
              />
              <span style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}>
                <SearchIcon size={14} />
              </span>
            </div>
            {isUpdating && <span className="text-xs text-muted">Updating…</span>}
          </div>

          {/* Autocomplete Dropdown */}
          {suggestions.length > 0 && (
            <ul className="autocomplete-dropdown" style={{ zIndex: 100 }}>
              {suggestions.map((item, idx) => (
                <li
                  key={idx}
                  className="autocomplete-item"
                  onClick={() => handleSelectSuggestion(item)}
                >
                  <span className="autocomplete-item-name">{item.name}</span>
                  <span className="autocomplete-item-desc">{item.description}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Quick Micro-Nudges for Proximity Demoing */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '0.625rem', flexWrap: 'wrap' }}>
          <span className="text-xs text-muted">Micro-Nudge (~500m):</span>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => handleNudge(0.005, 0)}>↑ North</button>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => handleNudge(-0.005, 0)}>↓ South</button>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => handleNudge(0, -0.005)}>← West</button>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => handleNudge(0, 0.005)}>→ East</button>
        </div>
      </div>

      {/* Interactive Driver Map Placement */}
      <div style={{ marginBottom: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
          <label className="section-label" style={{ margin: 0 }}>Driver Vehicle Position</label>
          <span className="text-xs text-muted">Drag car glyph or click anywhere on map</span>
        </div>
        <div style={{ height: '260px', width: '100%', borderRadius: 'var(--radius-control)', overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
          <UberMap
            center={driverCoords}
            driverCoords={driverCoords}
            zoom={13}
            draggableDriverPin={true}
            onDriverCoordsChange={([lng, lat]) => handleMapPinChange(lat, lng)}
            interactivePins={false}
          />
        </div>
      </div>

      {/* Preset Landmark Buttons */}
      <div className="gps-section">
        <label className="section-label">Quick Landmark Presets</label>
        <div className="gps-checkpoints-grid">
          {GPS_CHECKPOINTS.map((cp, idx) => (
            <button
              key={idx}
              className={`btn btn-sm ${currentLat === cp.lat && currentLng === cp.lng ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => handleUpdateLocation(cp.lat, cp.lng, cp.name)}
              disabled={isUpdating}
            >
              <MapPinIcon size={13} />
              <span>{cp.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
