export interface GeocodingResult {
  name: string;
  description: string;
  lat: number;
  lng: number;
  city?: string;
  country?: string;
}

export interface GeocodingCacheEntry<T> {
  data: T;
  timestamp: number;
}

const DEFAULT_PHOTON_URL = 'https://photon.komoot.io/api';
const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
const DEFAULT_USER_AGENT = 'UberLite-App/1.0 (contact: support@uberlite.local)';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function getPhotonApiUrl(): string {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GEOCODING_AUTOCOMPLETE_URL) {
    return import.meta.env.VITE_GEOCODING_AUTOCOMPLETE_URL;
  }
  return DEFAULT_PHOTON_URL;
}

export function getNominatimApiUrl(): string {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_REVERSE_GEOCODING_URL) {
    return import.meta.env.VITE_REVERSE_GEOCODING_URL;
  }
  return DEFAULT_NOMINATIM_URL;
}

export function getNominatimUserAgent(): string {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_NOMINATIM_USER_AGENT) {
    return import.meta.env.VITE_NOMINATIM_USER_AGENT;
  }
  return DEFAULT_USER_AGENT;
}

// In-memory caches
const searchCache = new Map<string, GeocodingCacheEntry<GeocodingResult[]>>();
const reverseCache = new Map<string, GeocodingCacheEntry<string>>();

export function clearGeocodingCache(): void {
  searchCache.clear();
  reverseCache.clear();
}

/**
 * Searches places using Photon API (search-as-you-type).
 * Photon is explicitly permitted for debounced user autocomplete queries.
 */
export async function searchPlaces(
  query: string,
  options?: {
    lat?: number;
    lng?: number;
    limit?: number;
    signal?: AbortSignal;
  }
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const biasLat = options?.lat ?? 28.6139; // Delhi center
  const biasLng = options?.lng ?? 77.2090;
  const limit = options?.limit ?? 5;
  const cacheKey = `${trimmed.toLowerCase()}:${biasLat.toFixed(2)},${biasLng.toFixed(2)}:${limit}`;

  const cached = searchCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const baseUrl = getPhotonApiUrl().replace(/\/$/, '');
  const url = `${baseUrl}/?q=${encodeURIComponent(trimmed)}&lat=${biasLat}&lon=${biasLng}&limit=${limit}`;

  try {
    const res = await fetch(url, {
      signal: options?.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`Photon autocomplete HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!data || !Array.isArray(data.features)) {
      return [];
    }

    const results: GeocodingResult[] = data.features.map((feature: any) => {
      const props = feature.properties || {};
      const coords = feature.geometry?.coordinates || [0, 0];

      const parts = [props.street, props.city, props.state, props.country].filter(Boolean);
      const description = parts.join(', ') || props.name || 'Location';

      return {
        name: props.name || props.street || description,
        description,
        lat: coords[1],
        lng: coords[0],
        city: props.city,
        country: props.country,
      };
    });

    searchCache.set(cacheKey, { data: results, timestamp: now });
    return results;
  } catch (err: any) {
    if (err.name === 'AbortError') throw err;
    return [];
  }
}

// Nominatim Rate Limiter (strictly limits requests to 1 per second per OSM Fair Use policy)
let lastNominatimCallTime = 0;

/**
 * Formats coordinates into a clean human-readable latitude/longitude string fallback
 */
export function formatCoordinatesFallback(lat: number, lng: number): string {
  const latStr = lat >= 0 ? `${lat.toFixed(4)}° N` : `${Math.abs(lat).toFixed(4)}° S`;
  const lngStr = lng >= 0 ? `${lng.toFixed(4)}° E` : `${Math.abs(lng).toFixed(4)}° W`;
  return `${latStr}, ${lngStr}`;
}

/**
 * Reverse-geocodes coordinates into an address using Nominatim.
 * Strictly rate-limited to <= 1 request/second and intended only for single-event drop release.
 * Gracefully falls back to coordinate strings on 429 or network errors.
 */
export async function reverseGeocode(
  lat: number,
  lng: number,
  options?: { signal?: AbortSignal }
): Promise<string> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = reverseCache.get(cacheKey);
  const now = Date.now();

  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  // Enforce minimum 1000ms delay between consecutive Nominatim requests
  const elapsed = now - lastNominatimCallTime;
  if (elapsed < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 1000 - elapsed));
  }
  lastNominatimCallTime = Date.now();

  const baseUrl = getNominatimApiUrl().replace(/\/$/, '');
  const url = `${baseUrl}?lat=${lat}&lon=${lng}&format=json&addressdetails=1`;

  try {
    const res = await fetch(url, {
      signal: options?.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': getNominatimUserAgent(),
      },
    });

    if (!res.ok) {
      throw new Error(`Nominatim reverse HTTP ${res.status}`);
    }

    const data = await res.json();
    const displayName = data.display_name;

    if (!displayName) {
      throw new Error('No display name in reverse geocode response');
    }

    // Format display name compactly (e.g. "Connaught Place, New Delhi, Delhi, India")
    const parts = displayName.split(',').map((p: string) => p.trim());
    const compactAddress = parts.slice(0, 4).join(', ');

    reverseCache.set(cacheKey, { data: compactAddress, timestamp: Date.now() });
    return compactAddress;
  } catch (err: any) {
    if (err.name === 'AbortError') throw err;
    // Quietly fallback to coordinate string representation
    return formatCoordinatesFallback(lat, lng);
  }
}
