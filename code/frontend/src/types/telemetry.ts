export type TelemetryProvenance = 'DEVICE_GPS' | 'SIMULATION';

export interface AuthoritativeDriverTelemetry {
  driverId: string;
  lat: number;
  lng: number;
  updatedAt: string;          // ISO 8601 server timestamp
  sequenceNumber?: number;    // Monotonically increasing sequence ID
  provenance: TelemetryProvenance;
  speedKmh?: number;
}

export interface InterpolatedMarkerState {
  currentLat: number;
  currentLng: number;
  bearing: number;            // 0-360 degrees
  isStale: boolean;           // True if updatedAt > 30s ago
  isInterpolating: boolean;
}
