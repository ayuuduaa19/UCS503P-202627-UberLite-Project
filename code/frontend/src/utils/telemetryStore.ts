import type { AuthoritativeDriverTelemetry } from '../types/telemetry.ts';

export const STALE_TELEMETRY_THRESHOLD_MS = 30000; // 30 seconds

export class TelemetryStore {
  private latestUpdate: AuthoritativeDriverTelemetry | null = null;
  private history: AuthoritativeDriverTelemetry[] = [];
  private readonly maxHistorySize: number;

  constructor(maxHistorySize = 50) {
    this.maxHistorySize = maxHistorySize;
  }

  /**
   * Evaluates and records an authoritative telemetry update.
   * Discards stale or out-of-order packets.
   * @returns true if accepted, false if dropped as out-of-order
   */
  public addUpdate(update: AuthoritativeDriverTelemetry): boolean {
    if (!update || typeof update.lat !== 'number' || typeof update.lng !== 'number') {
      return false;
    }

    if (this.latestUpdate) {
      // 1. Sequence number check (if present)
      if (
        update.sequenceNumber !== undefined &&
        this.latestUpdate.sequenceNumber !== undefined
      ) {
        if (update.sequenceNumber <= this.latestUpdate.sequenceNumber) {
          return false;
        }
      }

      // 2. Timestamp check
      const prevTime = new Date(this.latestUpdate.updatedAt).getTime();
      const newTime = new Date(update.updatedAt).getTime();

      if (!isNaN(prevTime) && !isNaN(newTime) && newTime < prevTime) {
        return false;
      }
    }

    this.latestUpdate = { ...update };
    this.history.push(this.latestUpdate);

    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }

    return true;
  }

  public getLatest(): AuthoritativeDriverTelemetry | null {
    return this.latestUpdate ? { ...this.latestUpdate } : null;
  }

  public getPrevious(): AuthoritativeDriverTelemetry | null {
    if (this.history.length < 2) return null;
    return { ...this.history[this.history.length - 2] };
  }

  public getHistory(): AuthoritativeDriverTelemetry[] {
    return [...this.history];
  }

  public isStale(now = Date.now(), thresholdMs = STALE_TELEMETRY_THRESHOLD_MS): boolean {
    if (!this.latestUpdate) return true;
    const updateTime = new Date(this.latestUpdate.updatedAt).getTime();
    if (isNaN(updateTime)) return true;
    return now - updateTime > thresholdMs;
  }

  public clear(): void {
    this.latestUpdate = null;
    this.history = [];
  }
}

/**
 * Computes forward directional bearing in degrees (0 - 360) from coordinate A to B
 * @param from [longitude, latitude]
 * @param to [longitude, latitude]
 */
export function calculateBearing(from: [number, number], to: [number, number]): number {
  const [lng1, lat1] = from;
  const [lng2, lat2] = to;

  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;

  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  const θ = Math.atan2(y, x);

  return ((θ * 180) / Math.PI + 360) % 360;
}

/**
 * Calculates remaining estimated travel time based on road network progress
 * @param totalDurationMin Total road network duration for the full route
 * @param totalDistanceKm Total road network distance for the full route
 * @param remainingDistanceKm Current remaining distance from vehicle to target
 */
export function calculateProgressEta(
  totalDurationMin: number,
  totalDistanceKm: number,
  remainingDistanceKm: number
): number {
  if (totalDistanceKm <= 0 || remainingDistanceKm <= 0) return 1;
  const fractionRemaining = Math.min(1, Math.max(0, remainingDistanceKm / totalDistanceKm));
  return Math.max(1, Math.round(totalDurationMin * fractionRemaining));
}
