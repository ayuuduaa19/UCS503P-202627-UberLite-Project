import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  searchPlaces,
  reverseGeocode,
  formatCoordinatesFallback,
  clearGeocodingCache,
  getPhotonApiUrl,
  getNominatimApiUrl,
  getNominatimUserAgent,
} from '../utils/geocoding.ts';
import { getMapStyleUrl } from '../utils/mapStyles.ts';

describe('Geocoding & Spatial Intelligence (Phase 3)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearGeocodingCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearGeocodingCache();
  });

  describe('Configuration Endpoints & Policies', () => {
    it('should return valid geocoding and reverse geocoding default URLs', () => {
      assert.ok(getPhotonApiUrl().includes('photon'));
      assert.ok(getNominatimApiUrl().includes('nominatim'));
      assert.ok(getNominatimUserAgent().includes('UberLite-App'));
    });

    it('getMapStyleUrl should support light and dark theme switching', () => {
      const lightStyle = getMapStyleUrl('light');
      const darkStyle = getMapStyleUrl('dark');
      assert.ok(lightStyle.includes('positron') || lightStyle.length > 0);
      assert.ok(darkStyle.includes('dark') || darkStyle.length > 0);
      assert.notStrictEqual(lightStyle, darkStyle);
    });
  });

  describe('Photon Autocomplete (searchPlaces)', () => {
    it('should return empty list for queries shorter than 2 characters without calling network', async () => {
      let fetchCalled = false;
      globalThis.fetch = async () => {
        fetchCalled = true;
        return {} as any;
      };

      const results = await searchPlaces('a');
      assert.strictEqual(results.length, 0);
      assert.strictEqual(fetchCalled, false);
    });

    it('should parse Photon GeoJSON FeatureCollection into compact GeocodingResult objects', async () => {
      const mockPhotonResponse = {
        features: [
          {
            geometry: { coordinates: [77.2185, 28.5284] },
            properties: {
              name: 'Select Citywalk',
              street: 'Press Enclave Marg',
              city: 'New Delhi',
              state: 'Delhi',
              country: 'India',
            },
          },
        ],
      };

      globalThis.fetch = async (input) => {
        const url = String(input);
        assert.ok(url.includes('Select%20Citywalk'));
        return {
          ok: true,
          status: 200,
          json: async () => mockPhotonResponse,
        } as any;
      };

      const results = await searchPlaces('Select Citywalk');
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].name, 'Select Citywalk');
      assert.strictEqual(results[0].lat, 28.5284);
      assert.strictEqual(results[0].lng, 77.2185);
      assert.ok(results[0].description.includes('New Delhi'));
    });

    it('should return cached autocomplete results on repeated queries without refetching', async () => {
      let callCount = 0;
      globalThis.fetch = async () => {
        callCount++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [77.1, 28.5] },
                properties: { name: 'Connaught Place' },
              },
            ],
          }),
        } as any;
      };

      const r1 = await searchPlaces('Connaught');
      const r2 = await searchPlaces('Connaught');

      assert.strictEqual(callCount, 1, 'Network fetch should only happen once');
      assert.strictEqual(r1.length, 1);
      assert.strictEqual(r2.length, 1);
      assert.strictEqual(r1[0].name, r2[0].name);
    });
  });

  describe('Nominatim Reverse Geocoding & Fair-Use Rate Limiting', () => {
    it('formatCoordinatesFallback should format coordinates into human-readable cardinal strings', () => {
      const formatted = formatCoordinatesFallback(28.6315, 77.2167);
      assert.strictEqual(formatted, '28.6315° N, 77.2167° E');

      const southWest = formatCoordinatesFallback(-33.8688, -151.2093);
      assert.strictEqual(southWest, '33.8688° S, 151.2093° W');
    });

    it('should send compliant User-Agent header in Nominatim request', async () => {
      let capturedHeaders: any = null;

      globalThis.fetch = async (_input, init) => {
        capturedHeaders = init?.headers;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            display_name: 'Connaught Place, New Delhi, Delhi, India',
          }),
        } as any;
      };

      const address = await reverseGeocode(28.6315, 77.2167);
      assert.ok(address.includes('Connaught Place'));
      assert.ok(capturedHeaders?.['User-Agent']?.includes('UberLite-App'));
    });

    it('should gracefully fallback to formatted coordinates on 429 Too Many Requests or network errors', async () => {
      globalThis.fetch = async () => {
        return {
          ok: false,
          status: 429,
          statusText: 'Too Many Requests',
        } as any;
      };

      const address = await reverseGeocode(28.4952, 77.0895);
      assert.strictEqual(address, '28.4952° N, 77.0895° E');
    });
  });
});
