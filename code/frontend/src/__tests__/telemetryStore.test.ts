import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import {
  TelemetryStore,
  calculateBearing,
  calculateProgressEta,
  STALE_TELEMETRY_THRESHOLD_MS,
} from '../utils/telemetryStore.ts';
import type { AuthoritativeDriverTelemetry } from '../types/telemetry.ts';

describe('Telemetry Store & Telemetry Mathematics (Phase 2)', () => {
  let store: TelemetryStore;

  beforeEach(() => {
    store = new TelemetryStore();
  });

  describe('Out-of-order & Sequence Ordering', () => {
    it('should accept valid sequential telemetry updates', () => {
      const u1: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6315,
        lng: 77.2167,
        updatedAt: '2026-11-21T10:00:00.000Z',
        sequenceNumber: 1,
        provenance: 'DEVICE_GPS',
      };
      const u2: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6320,
        lng: 77.2170,
        updatedAt: '2026-11-21T10:00:03.000Z',
        sequenceNumber: 2,
        provenance: 'DEVICE_GPS',
      };

      assert.strictEqual(store.addUpdate(u1), true);
      assert.strictEqual(store.addUpdate(u2), true);
      assert.strictEqual(store.getLatest()?.lat, 28.6320);
    });

    it('should drop out-of-order packet with an older timestamp', () => {
      const u1: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6315,
        lng: 77.2167,
        updatedAt: '2026-11-21T10:00:10.000Z',
        provenance: 'DEVICE_GPS',
      };
      const uOld: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6300,
        lng: 77.2150,
        updatedAt: '2026-11-21T10:00:05.000Z', // 5 seconds older
        provenance: 'DEVICE_GPS',
      };

      assert.strictEqual(store.addUpdate(u1), true);
      assert.strictEqual(store.addUpdate(uOld), false, 'Older timestamp should be dropped');
      assert.strictEqual(store.getLatest()?.lat, 28.6315);
    });

    it('should drop out-of-order packet with a lower sequence number', () => {
      const u1: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6315,
        lng: 77.2167,
        updatedAt: '2026-11-21T10:00:10.000Z',
        sequenceNumber: 10,
        provenance: 'DEVICE_GPS',
      };
      const uLateSeq: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6320,
        lng: 77.2170,
        updatedAt: '2026-11-21T10:00:12.000Z',
        sequenceNumber: 8, // Out of order sequence
        provenance: 'DEVICE_GPS',
      };

      assert.strictEqual(store.addUpdate(u1), true);
      assert.strictEqual(store.addUpdate(uLateSeq), false, 'Lower sequence number should be dropped');
      assert.strictEqual(store.getLatest()?.sequenceNumber, 10);
    });

    it('should strictly preserve telemetry provenance (SIMULATION vs DEVICE_GPS)', () => {
      const simUpdate: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6315,
        lng: 77.2167,
        updatedAt: '2026-11-21T10:00:00.000Z',
        provenance: 'SIMULATION',
      };

      store.addUpdate(simUpdate);
      assert.strictEqual(store.getLatest()?.provenance, 'SIMULATION');
      assert.notStrictEqual(store.getLatest()?.provenance, 'DEVICE_GPS');
    });
  });

  describe('Stale Signal Detection', () => {
    it('should flag telemetry as stale when elapsed time exceeds 30 seconds', () => {
      assert.strictEqual(STALE_TELEMETRY_THRESHOLD_MS, 30000);
      const baseTime = new Date('2026-11-21T10:00:00.000Z').getTime();
      const u: AuthoritativeDriverTelemetry = {
        driverId: 'drv-1',
        lat: 28.6315,
        lng: 77.2167,
        updatedAt: new Date(baseTime).toISOString(),
        provenance: 'DEVICE_GPS',
      };

      store.addUpdate(u);

      // Within threshold (10 seconds later)
      assert.strictEqual(store.isStale(baseTime + 10000), false);

      // Past threshold (35 seconds later)
      assert.strictEqual(store.isStale(baseTime + 35000), true);
    });
  });

  describe('Directional Bearing Angle Calculation', () => {
    it('should calculate accurate northward bearing (approx 0 degrees)', () => {
      const south: [number, number] = [77.2167, 28.6000];
      const north: [number, number] = [77.2167, 28.6500];
      const bearing = calculateBearing(south, north);
      assert.ok(Math.abs(bearing - 0) < 1.0 || Math.abs(bearing - 360) < 1.0);
    });

    it('should calculate accurate eastward bearing (approx 90 degrees)', () => {
      const west: [number, number] = [77.1000, 28.6000];
      const east: [number, number] = [77.2000, 28.6000];
      const bearing = calculateBearing(west, east);
      assert.ok(Math.abs(bearing - 90) < 1.0);
    });
  });

  describe('Road Progress ETA Calculation', () => {
    it('should compute remaining ETA proportional to road distance progress', () => {
      const totalDurationMin = 40;
      const totalDistanceKm = 20.0;

      // Halfway completed (10 km remaining)
      const etaHalf = calculateProgressEta(totalDurationMin, totalDistanceKm, 10.0);
      assert.strictEqual(etaHalf, 20);

      // 25% remaining (5 km remaining)
      const etaQuarter = calculateProgressEta(totalDurationMin, totalDistanceKm, 5.0);
      assert.strictEqual(etaQuarter, 10);

      // Minimum 1 minute guarantee
      const etaNear = calculateProgressEta(totalDurationMin, totalDistanceKm, 0.1);
      assert.strictEqual(etaNear, 1);
    });
  });
});
