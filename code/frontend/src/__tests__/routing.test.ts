import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  fetchRouteGeometry,
  buildFallbackRoute,
  getCacheKey,
  clearRouteCache,
  createDebouncedRouteFetcher,
  getRoutingApiUrl,
  getRoutingTimeoutMs,
  sampleRoutePosition,
} from '../utils/routing.ts';

describe('Routing Service (OSRM & Fallback)', () => {
  const origin: [number, number] = [77.2167, 28.6315];       // Connaught Place [lng, lat]
  const destination: [number, number] = [77.0895, 28.4952];  // Cyber City [lng, lat]

  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearRouteCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearRouteCache();
  });

  it('configuration getters should return valid default values', () => {
    assert.ok(getRoutingApiUrl().length > 0);
    assert.ok(getRoutingTimeoutMs() > 0);
  });

  it('getCacheKey should format coordinate pairs with 4 decimal places', () => {
    const key = getCacheKey([77.216712, 28.631545], [77.089523, 28.495231]);
    assert.strictEqual(key, '77.2167,28.6315:77.0895,28.4952');
  });

  it('buildFallbackRoute should calculate geodesic distance and duration with isApproximateFallback true', () => {
    const fallback = buildFallbackRoute(origin, destination);
    assert.strictEqual(fallback.isApproximateFallback, true);
    assert.strictEqual(fallback.coordinates.length, 2);
    assert.deepStrictEqual(fallback.coordinates[0], origin);
    assert.deepStrictEqual(fallback.coordinates[1], destination);
    assert.ok(fallback.distanceKm > 10, 'Distance should be greater than 10km for CP to Cyber City');
    assert.ok(fallback.durationMin > 10, 'Duration should be estimated');
  });

  it('fetchRouteGeometry should parse successful OSRM response correctly', async () => {
    const mockOsmResponse = {
      code: 'Ok',
      routes: [
        {
          distance: 24500, // 24.5 km in meters
          duration: 1800,  // 30 min in seconds
          geometry: {
            type: 'LineString',
            coordinates: [
              [77.2167, 28.6315],
              [77.1500, 28.5500],
              [77.0895, 28.4952],
            ],
          },
        },
      ],
    };

    globalThis.fetch = async (input) => {
      const url = String(input);
      assert.ok(url.includes('77.2167,28.6315;77.0895,28.4952'));
      return {
        ok: true,
        status: 200,
        json: async () => mockOsmResponse,
      } as any;
    };

    const result = await fetchRouteGeometry(origin, destination);
    assert.strictEqual(result.isApproximateFallback, false);
    assert.strictEqual(result.distanceKm, 24.5);
    assert.strictEqual(result.durationMin, 30);
    assert.strictEqual(result.coordinates.length, 3);
  });

  it('fetchRouteGeometry should return cached result on second query without calling fetch', async () => {
    let fetchCount = 0;
    const mockOsmResponse = {
      code: 'Ok',
      routes: [
        {
          distance: 15000,
          duration: 1200,
          geometry: {
            type: 'LineString',
            coordinates: [origin, destination],
          },
        },
      ],
    };

    globalThis.fetch = async () => {
      fetchCount++;
      return {
        ok: true,
        status: 200,
        json: async () => mockOsmResponse,
      } as any;
    };

    const first = await fetchRouteGeometry(origin, destination);
    const second = await fetchRouteGeometry(origin, destination);

    assert.strictEqual(fetchCount, 1, 'Fetch should only be called once');
    assert.strictEqual(first.distanceKm, second.distanceKm);
    assert.strictEqual(second.isApproximateFallback, false);
  });

  it('fetchRouteGeometry should gracefully return approximate fallback when OSRM fails with HTTP error', async () => {
    globalThis.fetch = async () => {
      return {
        ok: false,
        status: 503,
        json: async () => ({ message: 'Service Unavailable' }),
      } as any;
    };

    const result = await fetchRouteGeometry(origin, destination);
    assert.strictEqual(result.isApproximateFallback, true);
    assert.ok(result.distanceKm > 0);
    assert.ok(result.durationMin > 0);
    assert.strictEqual(result.coordinates.length, 2);
  });

  it('fetchRouteGeometry should gracefully return approximate fallback on network exception', async () => {
    globalThis.fetch = async () => {
      throw new Error('Connection reset by peer');
    };

    const result = await fetchRouteGeometry(origin, destination);
    assert.strictEqual(result.isApproximateFallback, true);
    assert.ok(result.distanceKm > 0);
  });

  it('createDebouncedRouteFetcher should debounce rapid calls and execute with latest coordinates', async () => {
    const intermediateDest: [number, number] = [77.1000, 28.5562];
    let fetchedDest: [number, number] | null = null;

    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes('77.0895,28.4952')) {
        fetchedDest = destination;
      } else if (url.includes('77.1000,28.5562')) {
        fetchedDest = intermediateDest;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code: 'Ok',
          routes: [{ distance: 10000, duration: 600, geometry: { coordinates: [origin, destination] } }],
        }),
      } as any;
    };

    const debouncedFetcher = createDebouncedRouteFetcher(50);

    await new Promise<void>((resolve) => {
      debouncedFetcher(origin, intermediateDest, () => {});
      // Rapid second call within 10ms
      setTimeout(() => {
        debouncedFetcher(origin, destination, (res) => {
          assert.strictEqual(res.isApproximateFallback, false);
          assert.deepStrictEqual(fetchedDest, destination, 'Only the latest destination should be resolved');
          resolve();
        });
      }, 10);
    });
  });

  it('sampleRoutePosition should traverse along road network coordinates with correct bearing', () => {
    const route: [number, number][] = [
      [77.0, 28.0],
      [77.0, 28.5],
      [77.5, 28.5],
    ];

    // At fraction 0 -> start point
    const atStart = sampleRoutePosition(route, 0);
    assert.strictEqual(atStart.coords[0], 77.0);
    assert.strictEqual(atStart.coords[1], 28.0);
    assert.strictEqual(Math.round(atStart.bearing), 0); // Heading north

    // At fraction 1 -> end point
    const atEnd = sampleRoutePosition(route, 1);
    assert.strictEqual(atEnd.coords[0], 77.5);
    assert.strictEqual(atEnd.coords[1], 28.5);

    // At fraction 0.5 -> intermediate junction
    const atMid = sampleRoutePosition(route, 0.5);
    assert.ok(Math.abs(atMid.coords[0] - 77.0) < 0.05);
    assert.ok(Math.abs(atMid.coords[1] - 28.5) < 0.05);

    // Fallback when route is empty
    const fallback = sampleRoutePosition([], 0.5, [77.0, 28.0], [77.0, 29.0]);
    assert.strictEqual(fallback.coords[0], 77.0);
    assert.strictEqual(fallback.coords[1], 28.5);
    assert.strictEqual(Math.round(fallback.bearing), 0);
  });
});
