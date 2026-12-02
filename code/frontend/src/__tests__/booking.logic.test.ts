import { describe, it } from 'node:test';
import assert from 'node:assert';
import { calculateFareBreakdown, FARE_RULES } from '../utils/fare.ts';
import { PRESET_ROUTES } from '../constants/routes.ts';

describe('Ride Booking Logic & Preset Corridors', () => {
  it('PRESET_ROUTES should define valid corridors with realistic coordinates', () => {
    assert.strictEqual(PRESET_ROUTES.length, 3);
    for (const preset of PRESET_ROUTES) {
      assert.ok(preset.name.length > 0);
      assert.ok(preset.pickupLat >= 28.0 && preset.pickupLat <= 29.0, 'Pickup latitude in Delhi NCR');
      assert.ok(preset.pickupLng >= 76.5 && preset.pickupLng <= 78.0, 'Pickup longitude in Delhi NCR');
      assert.ok(preset.dropoffLat >= 28.0 && preset.dropoffLat <= 29.0, 'Dropoff latitude in Delhi NCR');
      assert.ok(preset.dropoffLng >= 76.5 && preset.dropoffLng <= 78.0, 'Dropoff longitude in Delhi NCR');
    }
  });

  it('calculateFareBreakdown should correctly apply backend-aligned FARE_RULES for road distances', () => {
    const roadDistanceKm = 20.0;

    // Standard
    const standard = calculateFareBreakdown(roadDistanceKm, 'STANDARD');
    assert.strictEqual(standard.baseFare, FARE_RULES.STANDARD.baseFare); // 30
    assert.strictEqual(standard.distanceFare, 20.0 * 12);               // 240
    assert.strictEqual(standard.totalFare, 270);

    // Premium
    const premium = calculateFareBreakdown(roadDistanceKm, 'PREMIUM');
    assert.strictEqual(premium.baseFare, FARE_RULES.PREMIUM.baseFare);   // 60
    assert.strictEqual(premium.distanceFare, 20.0 * 20);               // 400
    assert.strictEqual(premium.totalFare, 460);

    // XL
    const xl = calculateFareBreakdown(roadDistanceKm, 'XL');
    assert.strictEqual(xl.baseFare, FARE_RULES.XL.baseFare);             // 50
    assert.strictEqual(xl.distanceFare, 20.0 * 16);                    // 320
    assert.strictEqual(xl.totalFare, 370);
  });
});
