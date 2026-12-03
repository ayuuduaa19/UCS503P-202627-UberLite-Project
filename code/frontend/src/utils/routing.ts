import { calculateRideDistance, estimateTravelTimeMinutes } from './location.ts';
import { calculateBearing } from './telemetryStore.ts';

export interface RouteResult {
  coordinates: [number, number][]; // [lng, lat] GeoJSON LineString array
  distanceKm: number;              // Road distance in kilometers
  durationMin: number;             // Road network duration in minutes
  isApproximateFallback: boolean;  // True if fallback straight-line was used
}

export interface RouteCacheEntry {
  result: RouteResult;
  timestamp: number;
}

const DEFAULT_ROUTING_API_URL = 'https://routing.openstreetmap.de/routed-car/route/v1/driving';
const BACKUP_ROUTING_API_URL = 'https://router.project-osrm.org/route/v1/driving';
const DEFAULT_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function getRoutingApiUrl(): string {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ROUTING_API_URL) {
    return import.meta.env.VITE_ROUTING_API_URL;
  }
  return DEFAULT_ROUTING_API_URL;
}

export function getRoutingTimeoutMs(): number {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ROUTING_TIMEOUT_MS) {
    const parsed = Number(import.meta.env.VITE_ROUTING_TIMEOUT_MS);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_TIMEOUT_MS;
}

// In-memory cache for recent routes
const routeCache = new Map<string, RouteCacheEntry>();

export function getCacheKey(origin: [number, number], destination: [number, number]): string {
  // Key format: "lng1,lat1:lng2,lat2" rounded to 4 decimals (~11 meters precision)
  return `${origin[0].toFixed(4)},${origin[1].toFixed(4)}:${destination[0].toFixed(4)},${destination[1].toFixed(4)}`;
}

export function clearRouteCache(): void {
  routeCache.clear();
}

/**
 * Builds a fallback straight-line route result when the external road service is unavailable.
 */
export function buildFallbackRoute(
  origin: [number, number],
  destination: [number, number]
): RouteResult {
  // [lng, lat] -> calculate distance using lat, lng
  const distanceKm = calculateRideDistance(
    { lat: origin[1], lng: origin[0] },
    { lat: destination[1], lng: destination[0] }
  );
  const durationMin = estimateTravelTimeMinutes(distanceKm, 30, 1);

  return {
    coordinates: [origin, destination],
    distanceKm,
    durationMin,
    isApproximateFallback: true,
  };
}

let activeAbortController: AbortController | null = null;

/**
 * Fetches driving road geometry and metrics from OSRM with cancellation, caching, and fallback.
 * @param origin [longitude, latitude]
 * @param destination [longitude, latitude]
 * @param options optional signal or custom timeout
 */
export async function fetchRouteGeometry(
  origin: [number, number],
  destination: [number, number],
  options?: { signal?: AbortSignal; timeoutMs?: number; cancelPrevious?: boolean }
): Promise<RouteResult> {
  const cacheKey = getCacheKey(origin, destination);
  const now = Date.now();
  const cached = routeCache.get(cacheKey);

  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.result;
  }

  // Handle automatic cancellation of prior pending request only when explicitly requested
  let scopedAbortController: AbortController | null = null;
  if (options?.cancelPrevious === true) {
    if (activeAbortController) {
      activeAbortController.abort();
    }
    activeAbortController = new AbortController();
    scopedAbortController = activeAbortController;
  }

  const timeoutMs = options?.timeoutMs ?? getRoutingTimeoutMs();
  const localController = new AbortController();
  const timeoutId = setTimeout(() => localController.abort(), timeoutMs);

  // Link caller signal if provided
  if (options?.signal) {
    options.signal.addEventListener('abort', () => localController.abort(), { once: true });
  }
  if (scopedAbortController) {
    scopedAbortController.signal.addEventListener('abort', () => localController.abort(), { once: true });
  }

  const baseUrl = getRoutingApiUrl().replace(/\/$/, '');
  const url = `${baseUrl}/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?overview=full&geometries=geojson`;

  const tryFetchFromUrl = async (endpointUrl: string): Promise<RouteResult> => {
    const res = await fetch(endpointUrl, {
      signal: localController.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`OSRM routing HTTP error ${res.status}`);
    }

    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
      throw new Error(`OSRM routing failure: ${data.code || 'No route found'}`);
    }

    const route = data.routes[0];
    const distanceKm = parseFloat((route.distance / 1000).toFixed(2));
    const durationMin = Math.max(1, Math.round(route.duration / 60));
    const coordinates = (route.geometry?.coordinates as [number, number][]) || [origin, destination];

    return {
      coordinates,
      distanceKm,
      durationMin,
      isApproximateFallback: false,
    };
  };

  try {
    let result: RouteResult;
    try {
      result = await tryFetchFromUrl(url);
    } catch (primaryErr) {
      if (localController.signal.aborted) throw primaryErr;
      const backupBase = BACKUP_ROUTING_API_URL.replace(/\/$/, '');
      if (baseUrl !== backupBase) {
        const backupUrl = `${backupBase}/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?overview=full&geometries=geojson`;
        result = await tryFetchFromUrl(backupUrl);
      } else {
        throw primaryErr;
      }
    }

    clearTimeout(timeoutId);
    routeCache.set(cacheKey, { result, timestamp: now });
    return result;
  } catch (error) {
    clearTimeout(timeoutId);

    // If aborted specifically by a newer request, rethrow so callers know it was superseded
    if (localController.signal.aborted && options?.signal?.aborted) {
      throw error;
    }

    // Otherwise, gracefully return the approximate straight-line fallback
    const fallback = buildFallbackRoute(origin, destination);
    return fallback;
  }
}

/**
 * Creates a debounced route fetcher instance with in-flight cancellation.
 */
export function createDebouncedRouteFetcher(delayMs = 300) {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let abortCtrl: AbortController | null = null;

  return function debouncedFetch(
    origin: [number, number],
    destination: [number, number],
    onResult: (result: RouteResult) => void,
    onError?: (error: unknown) => void
  ) {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
    if (abortCtrl) {
      abortCtrl.abort();
    }

    abortCtrl = new AbortController();
    const currentSignal = abortCtrl.signal;

    timeoutId = setTimeout(async () => {
      try {
        const result = await fetchRouteGeometry(origin, destination, {
          signal: currentSignal,
          cancelPrevious: false,
        });
        if (!currentSignal.aborted) {
          onResult(result);
        }
      } catch (err: any) {
        if (!currentSignal.aborted && onError) {
          onError(err);
        }
      }
    }, delayMs);
  };
}

/**
 * Samples a position and bearing along a road polyline at a given progress fraction (0 to 1).
 * Traverses along the actual road network coordinates rather than a straight line.
 */
export function sampleRoutePosition(
  routeCoordinates: [number, number][],
  fraction: number,
  fallbackOrigin?: [number, number],
  fallbackDestination?: [number, number]
): { coords: [number, number]; bearing: number } {
  const clamped = Math.max(0, Math.min(1, fraction));

  if (!routeCoordinates || routeCoordinates.length === 0) {
    if (fallbackOrigin && fallbackDestination) {
      const lng = parseFloat((fallbackOrigin[0] + (fallbackDestination[0] - fallbackOrigin[0]) * clamped).toFixed(5));
      const lat = parseFloat((fallbackOrigin[1] + (fallbackDestination[1] - fallbackOrigin[1]) * clamped).toFixed(5));
      const bearing = calculateBearing(fallbackOrigin, fallbackDestination);
      return { coords: [lng, lat], bearing };
    }
    return { coords: fallbackOrigin || [0, 0], bearing: 0 };
  }

  if (routeCoordinates.length === 1) {
    return { coords: routeCoordinates[0], bearing: 0 };
  }

  if (clamped <= 0) {
    const bearing = calculateBearing(routeCoordinates[0], routeCoordinates[1]);
    return { coords: routeCoordinates[0], bearing };
  }

  if (clamped >= 1) {
    const lastIdx = routeCoordinates.length - 1;
    const bearing = calculateBearing(routeCoordinates[lastIdx - 1], routeCoordinates[lastIdx]);
    return { coords: routeCoordinates[lastIdx], bearing };
  }

  // Pre-calculate segment lengths along the road polyline
  const segmentDistances: number[] = [];
  let totalDistance = 0;
  for (let i = 0; i < routeCoordinates.length - 1; i++) {
    const d = calculateRideDistance(
      { lat: routeCoordinates[i][1], lng: routeCoordinates[i][0] },
      { lat: routeCoordinates[i + 1][1], lng: routeCoordinates[i + 1][0] }
    );
    segmentDistances.push(d);
    totalDistance += d;
  }

  if (totalDistance === 0) {
    return { coords: routeCoordinates[0], bearing: 0 };
  }

  const targetDistance = clamped * totalDistance;
  let accumulated = 0;

  for (let i = 0; i < segmentDistances.length; i++) {
    const segDist = segmentDistances[i];
    if (accumulated + segDist >= targetDistance || i === segmentDistances.length - 1) {
      const segFrac = segDist > 0 ? (targetDistance - accumulated) / segDist : 0;
      const p0 = routeCoordinates[i];
      const p1 = routeCoordinates[i + 1];
      const lng = parseFloat((p0[0] + (p1[0] - p0[0]) * segFrac).toFixed(5));
      const lat = parseFloat((p0[1] + (p1[1] - p0[1]) * segFrac).toFixed(5));
      const bearing = calculateBearing(p0, p1);
      return { coords: [lng, lat], bearing };
    }
    accumulated += segDist;
  }

  const last = routeCoordinates[routeCoordinates.length - 1];
  return { coords: last, bearing: 0 };
}
