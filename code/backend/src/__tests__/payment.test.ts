import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PaymentStatus, RideStatus } from '@prisma/client';
import { paymentService } from '../services/payment.service';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

describe('Razorpay & Sandbox PaymentService', () => {
  const originalKeyId = process.env.RAZORPAY_KEY_ID;
  const originalKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const originalFetch = globalThis.fetch;
  const originalRideFindUnique = prisma.ride.findUnique;
  const originalFareUpdate = prisma.fare.update;

  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_key';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_unit_secret';
  });

  afterEach(() => {
    if (originalKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = originalKeyId;

    if (originalKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = originalKeySecret;

    globalThis.fetch = originalFetch;
    prisma.ride.findUnique = originalRideFindUnique;
    prisma.fare.update = originalFareUpdate;
  });

  it('verifySignature should validate genuine HMAC-SHA256 signatures and reject tampered ones', () => {
    const orderId = 'order_test_123';
    const paymentId = 'pay_test_456';
    const validSig = crypto
      .createHmac('sha256', 'rzp_test_unit_secret')
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    assert.strictEqual(paymentService.verifySignature(orderId, paymentId, validSig), true);
    assert.strictEqual(paymentService.verifySignature(orderId, paymentId, 'tampered_sig'), false);
    assert.strictEqual(
      paymentService.verifySignature('order_wrong', paymentId, validSig),
      false
    );
  });

  it('createOrder should fall back to SANDBOX mode and verify signed sandbox orders when Razorpay keys are absent', async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;

    let savedOrderId = '';
    let savedPaymentUpdate: any = null;

    prisma.ride.findUnique = (async () => ({
      id: 'ride-sbx-1',
      passengerId: 'passenger-1',
      status: RideStatus.COMPLETED,
      passenger: { id: 'passenger-1', name: 'Alice', email: 'alice@test.local', phone: '+919999999999' },
      fare: {
        id: 'fare-sbx-1',
        totalFare: 180,
        currency: 'INR',
        paymentStatus: PaymentStatus.PENDING,
        razorpayOrderId: savedOrderId || null,
      },
    })) as any;

    prisma.fare.update = (async ({ data }: any) => {
      if (data.razorpayOrderId) savedOrderId = data.razorpayOrderId;
      savedPaymentUpdate = { ...savedPaymentUpdate, ...data };
      return {
        id: 'fare-sbx-1',
        totalFare: 180,
        currency: 'INR',
        paymentStatus: PaymentStatus.PENDING,
        ...savedPaymentUpdate,
      };
    }) as any;

    const order = await paymentService.createOrder('ride-sbx-1', 'passenger-1');
    assert.strictEqual(order.mode, 'SANDBOX');
    assert.ok(order.orderId.startsWith('order_sandbox_'));
    assert.ok(order.sandboxToken);
    assert.strictEqual(order.amount, 18000);

    await assert.rejects(
      () =>
        paymentService.verifyPayment('ride-sbx-1', 'passenger-1', {
          razorpay_order_id: order.orderId,
          razorpay_payment_id: 'pay_sandbox_1',
          razorpay_signature: 'invalid_token',
          paymentMethod: 'UPI',
        }),
      (err: any) => err instanceof AppError && err.code === 'INVALID_SIGNATURE'
    );

    const verified = await paymentService.verifyPayment('ride-sbx-1', 'passenger-1', {
      razorpay_order_id: order.orderId,
      razorpay_payment_id: 'pay_sandbox_1',
      razorpay_signature: order.sandboxToken!,
      paymentMethod: 'CARD',
    });

    assert.strictEqual(verified.alreadyPaid, false);
    assert.strictEqual(savedPaymentUpdate.paymentStatus, PaymentStatus.COMPLETED);
    assert.strictEqual(savedPaymentUpdate.paymentMethod, 'SANDBOX_CARD');
    assert.strictEqual(savedPaymentUpdate.razorpayPaymentId, 'pay_sandbox_1');
  });

  it('createOrder should reject non-completed rides with 400', async () => {
    prisma.ride.findUnique = (async () => ({
      id: 'ride-1',
      passengerId: 'passenger-1',
      status: RideStatus.IN_PROGRESS,
      fare: { id: 'fare-1', totalFare: 150, paymentStatus: PaymentStatus.PENDING },
    })) as any;

    await assert.rejects(
      () => paymentService.createOrder('ride-1', 'passenger-1'),
      (err: any) => err instanceof AppError && err.statusCode === 400
    );
  });

  it('createOrder should create a Razorpay order in paise and persist razorpayOrderId', async () => {
    let capturedBody: any = null;
    let updatedFareData: any = null;

    prisma.ride.findUnique = (async () => ({
      id: '11111111-2222-3333-4444-555555555555',
      passengerId: 'passenger-1',
      status: RideStatus.COMPLETED,
      passenger: { id: 'passenger-1', name: 'Alice', email: 'alice@test.local', phone: '+919999999999' },
      fare: {
        id: 'fare-1',
        rideId: '11111111-2222-3333-4444-555555555555',
        totalFare: 126.5,
        currency: 'INR',
        paymentStatus: PaymentStatus.PENDING,
      },
    })) as any;

    prisma.fare.update = (async ({ data }: any) => {
      updatedFareData = data;
      return {
        id: 'fare-1',
        totalFare: 126.5,
        currency: 'INR',
        paymentStatus: PaymentStatus.PENDING,
        ...data,
      };
    }) as any;

    globalThis.fetch = (async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({
          id: 'order_rzp_mock_1',
          amount: capturedBody.amount,
          currency: 'INR',
          status: 'created',
        }),
      } as any;
    }) as any;

    const result = await paymentService.createOrder(
      '11111111-2222-3333-4444-555555555555',
      'passenger-1'
    );

    assert.strictEqual(result.mode, 'RAZORPAY');
    assert.strictEqual(capturedBody.amount, 12650);
    assert.strictEqual(capturedBody.currency, 'INR');
    assert.strictEqual(updatedFareData.razorpayOrderId, 'order_rzp_mock_1');
    assert.strictEqual(result.orderId, 'order_rzp_mock_1');
    assert.strictEqual(result.keyId, 'rzp_test_unit_key');
  });

  it('verifyPayment should reject mismatched order IDs and mark COMPLETED on valid signature', async () => {
    let savedUpdate: any = null;

    prisma.ride.findUnique = (async () => ({
      id: 'ride-1',
      passengerId: 'passenger-1',
      status: RideStatus.COMPLETED,
      fare: {
        id: 'fare-1',
        totalFare: 200,
        currency: 'INR',
        paymentStatus: PaymentStatus.PENDING,
        razorpayOrderId: 'order_server_real',
      },
    })) as any;

    prisma.fare.update = (async ({ data }: any) => {
      savedUpdate = data;
      return {
        id: 'fare-1',
        totalFare: 200,
        currency: 'INR',
        ...data,
      };
    }) as any;

    await assert.rejects(
      () =>
        paymentService.verifyPayment('ride-1', 'passenger-1', {
          razorpay_order_id: 'order_spoofed',
          razorpay_payment_id: 'pay_1',
          razorpay_signature: 'sig_1',
        }),
      (err: any) => err instanceof AppError && err.code === 'ORDER_MISMATCH'
    );

    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ id: 'pay_valid_1', method: 'upi' }),
    })) as any;

    const validSignature = crypto
      .createHmac('sha256', 'rzp_test_unit_secret')
      .update('order_server_real|pay_valid_1')
      .digest('hex');

    const verified = await paymentService.verifyPayment('ride-1', 'passenger-1', {
      razorpay_order_id: 'order_server_real',
      razorpay_payment_id: 'pay_valid_1',
      razorpay_signature: validSignature,
    });

    assert.strictEqual(verified.alreadyPaid, false);
    assert.strictEqual(savedUpdate.paymentStatus, PaymentStatus.COMPLETED);
    assert.strictEqual(savedUpdate.paymentMethod, 'RAZORPAY_UPI');
    assert.strictEqual(savedUpdate.razorpayPaymentId, 'pay_valid_1');
  });
});
