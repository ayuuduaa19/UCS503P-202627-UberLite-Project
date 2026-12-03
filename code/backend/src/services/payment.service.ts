import crypto from 'node:crypto';
import { PaymentStatus, RideStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import { AppError } from '../middleware/errorHandler';
import { VerifyRazorpayPaymentInput, RecordPaymentFailureInput } from '../validators/fare.validator';
import { concurrencyCoordinator } from '../utils/concurrency';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

interface RazorpayOrderApiResponse {
  id: string;
  amount: number;
  currency: string;
  receipt?: string;
  status?: string;
  error?: { description?: string };
}

interface RazorpayPaymentApiResponse {
  id: string;
  method?: string;
  status?: string;
}

/**
 * PaymentService integrates Razorpay Orders API and HMAC-SHA256 signature verification,
 * with an automatic built-in Sandbox Checkout fallback when Razorpay credentials
 * (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.
 */
export class PaymentService {
  private getCredentials(): { keyId: string; keySecret: string } {
    const keyId = (process.env.RAZORPAY_KEY_ID ?? config.razorpayKeyId ?? '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET ?? config.razorpayKeySecret ?? '').trim();
    return { keyId, keySecret };
  }

  private getSandboxSecret(): string {
    return (process.env.JWT_SECRET || config.jwtSecret || 'uberlite-sandbox-payment-secret').trim();
  }

  public isConfigured(): boolean {
    const { keyId, keySecret } = this.getCredentials();
    return Boolean(keyId && keySecret);
  }

  private getAuthHeader(): string {
    const { keyId, keySecret } = this.getCredentials();
    if (!keyId || !keySecret) {
      throw new AppError(
        'Razorpay payment gateway is not configured on the server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
        503,
        'PAYMENT_GATEWAY_UNCONFIGURED'
      );
    }
    return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  }

  private signSandboxOrder(orderId: string): string {
    return crypto
      .createHmac('sha256', this.getSandboxSecret())
      .update(`sandbox:${orderId}`)
      .digest('hex');
  }

  private timingSafeHexEqual(expectedHex: string, receivedHex: string): boolean {
    if (!expectedHex || !receivedHex) return false;
    const expectedBuffer = Buffer.from(expectedHex, 'utf8');
    const receivedBuffer = Buffer.from(receivedHex, 'utf8');
    if (expectedBuffer.length !== receivedBuffer.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
  }

  /**
   * Timing-safe HMAC-SHA256 verification of Razorpay Checkout signature:
   * HMAC_SHA256(orderId + "|" + paymentId, keySecret)
   */
  public verifySignature(orderId: string, paymentId: string, razorpaySignature: string): boolean {
    const { keySecret } = this.getCredentials();
    if (!keySecret || !orderId || !paymentId || !razorpaySignature) {
      return false;
    }

    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    return this.timingSafeHexEqual(expectedSignature, razorpaySignature);
  }

  private verifySandboxSignature(orderId: string, receivedToken: string): boolean {
    const expectedToken = this.signSandboxOrder(orderId);
    return this.timingSafeHexEqual(expectedToken, receivedToken);
  }

  private async fetchPaymentMethodLabel(paymentId: string): Promise<string> {
    try {
      const response = await fetch(`${RAZORPAY_API_BASE}/payments/${encodeURIComponent(paymentId)}`, {
        method: 'GET',
        headers: {
          Authorization: this.getAuthHeader(),
        },
      });
      if (!response.ok) return 'RAZORPAY';
      const data = (await response.json()) as RazorpayPaymentApiResponse;
      if (data?.method) {
        return `RAZORPAY_${data.method.toUpperCase()}`;
      }
      return 'RAZORPAY';
    } catch {
      return 'RAZORPAY';
    }
  }

  /**
   * Create a Razorpay order (or automatic Sandbox test order when keys are absent)
   * for a completed ride with an unpaid fare.
   */
  async createOrder(rideId: string, passengerUserId: string) {
    return concurrencyCoordinator.withLock(`payment:${rideId}`, async () => {
      const ride = await prisma.ride.findUnique({
        where: { id: rideId },
        include: {
          fare: true,
          passenger: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
            },
          },
        },
      });

      if (!ride) {
        throw new AppError('Ride not found', 404, 'NOT_FOUND');
      }

      if (ride.passengerId !== passengerUserId) {
        throw new AppError('Unauthorized: You can only pay for your own rides', 403, 'FORBIDDEN');
      }

      if (ride.status !== RideStatus.COMPLETED) {
        throw new AppError(
          `Payment can only be initiated for completed rides. Current status: ${ride.status}`,
          400,
          'INVALID_RIDE_STATUS'
        );
      }

      if (!ride.fare) {
        throw new AppError('Fare record not found for this ride', 404, 'FARE_NOT_FOUND');
      }

      if (ride.fare.paymentStatus === PaymentStatus.COMPLETED) {
        throw new AppError('Fare has already been paid for this ride', 409, 'ALREADY_PAID');
      }

      const amountPaise = Math.max(Math.round(ride.fare.totalFare * 100), 100);
      const currency = ride.fare.currency || 'INR';
      const prefill = {
        name: ride.passenger?.name || '',
        email: ride.passenger?.email || '',
        contact: ride.passenger?.phone || '',
      };

      // Sandbox fallback when Razorpay merchant keys are not configured
      if (!this.isConfigured()) {
        const sandboxOrderId = `order_sandbox_${crypto.randomBytes(8).toString('hex')}`;
        const updatedFare = await prisma.fare.update({
          where: { id: ride.fare.id },
          data: {
            razorpayOrderId: sandboxOrderId,
          },
        });

        return {
          mode: 'SANDBOX' as const,
          orderId: sandboxOrderId,
          amount: amountPaise,
          currency,
          keyId: 'rzp_test_sandbox',
          sandboxToken: this.signSandboxOrder(sandboxOrderId),
          rideId: ride.id,
          fare: updatedFare,
          prefill,
        };
      }

      const { keyId } = this.getCredentials();
      const authHeader = this.getAuthHeader();
      const receipt = `ride_${ride.id.replace(/-/g, '').slice(0, 24)}`;

      const rzpResponse = await fetch(`${RAZORPAY_API_BASE}/orders`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency,
          receipt,
          notes: {
            rideId: ride.id,
            passengerId: passengerUserId,
          },
        }),
      });

      const orderData = (await rzpResponse.json().catch(() => ({}))) as RazorpayOrderApiResponse;
      if (!rzpResponse.ok || !orderData?.id) {
        throw new AppError(
          orderData?.error?.description || 'Failed to create Razorpay payment order',
          502,
          'RAZORPAY_ORDER_FAILED'
        );
      }

      const updatedFare = await prisma.fare.update({
        where: { id: ride.fare.id },
        data: {
          razorpayOrderId: orderData.id,
        },
      });

      return {
        mode: 'RAZORPAY' as const,
        orderId: orderData.id,
        amount: orderData.amount,
        currency: orderData.currency,
        keyId,
        rideId: ride.id,
        fare: updatedFare,
        prefill,
      };
    });
  }

  /**
   * Verify a Razorpay or Sandbox Checkout response using the server-stored order ID
   * and mark the ride fare as COMPLETED.
   */
  async verifyPayment(
    rideId: string,
    passengerUserId: string,
    input: VerifyRazorpayPaymentInput
  ) {
    return concurrencyCoordinator.withLock(`payment:${rideId}`, async () => {
      const ride = await prisma.ride.findUnique({
        where: { id: rideId },
        include: {
          fare: true,
        },
      });

      if (!ride) {
        throw new AppError('Ride not found', 404, 'NOT_FOUND');
      }

      if (ride.passengerId !== passengerUserId) {
        throw new AppError('Unauthorized: You can only verify payment for your own rides', 403, 'FORBIDDEN');
      }

      if (ride.status !== RideStatus.COMPLETED) {
        throw new AppError(
          `Cannot verify payment for ride in status '${ride.status}'`,
          400,
          'INVALID_RIDE_STATUS'
        );
      }

      if (!ride.fare) {
        throw new AppError('Fare record not found for this ride', 404, 'FARE_NOT_FOUND');
      }

      if (ride.fare.paymentStatus === PaymentStatus.COMPLETED) {
        return {
          fare: ride.fare,
          alreadyPaid: true,
        };
      }

      // Always verify against the order ID generated and saved by our server
      const serverOrderId = ride.fare.razorpayOrderId;
      if (!serverOrderId || serverOrderId !== input.razorpay_order_id) {
        throw new AppError(
          'Payment order ID does not match the active order for this ride',
          400,
          'ORDER_MISMATCH'
        );
      }

      const isSandboxOrder = serverOrderId.startsWith('order_sandbox_');
      if (!isSandboxOrder && !this.isConfigured()) {
        throw new AppError(
          'Razorpay payment gateway is not configured on the server.',
          503,
          'PAYMENT_GATEWAY_UNCONFIGURED'
        );
      }

      const isValid = isSandboxOrder
        ? this.verifySandboxSignature(serverOrderId, input.razorpay_signature)
        : this.verifySignature(serverOrderId, input.razorpay_payment_id, input.razorpay_signature);

      if (!isValid) {
        await prisma.fare.update({
          where: { id: ride.fare.id },
          data: {
            paymentStatus: PaymentStatus.FAILED,
          },
        });
        throw new AppError('Invalid payment signature', 400, 'INVALID_SIGNATURE');
      }

      const paymentMethod = isSandboxOrder
        ? `SANDBOX_${(input.paymentMethod || 'UPI').toUpperCase()}`
        : await this.fetchPaymentMethodLabel(input.razorpay_payment_id);

      const updatedFare = await prisma.fare.update({
        where: { id: ride.fare.id },
        data: {
          paymentStatus: PaymentStatus.COMPLETED,
          paymentMethod,
          razorpayPaymentId: input.razorpay_payment_id,
        },
      });

      return {
        fare: updatedFare,
        alreadyPaid: false,
      };
    });
  }

  /**
   * Record a failed payment attempt so the passenger can retry.
   */
  async recordFailure(
    rideId: string,
    passengerUserId: string,
    input: RecordPaymentFailureInput
  ) {
    return concurrencyCoordinator.withLock(`payment:${rideId}`, async () => {
      const ride = await prisma.ride.findUnique({
        where: { id: rideId },
        include: { fare: true },
      });

      if (!ride) {
        throw new AppError('Ride not found', 404, 'NOT_FOUND');
      }

      if (ride.passengerId !== passengerUserId) {
        throw new AppError('Unauthorized', 403, 'FORBIDDEN');
      }

      if (!ride.fare) {
        throw new AppError('Fare record not found for this ride', 404, 'FARE_NOT_FOUND');
      }

      if (ride.fare.paymentStatus === PaymentStatus.COMPLETED) {
        return ride.fare;
      }

      return prisma.fare.update({
        where: { id: ride.fare.id },
        data: {
          paymentStatus: PaymentStatus.FAILED,
          ...(input.razorpay_payment_id ? { razorpayPaymentId: input.razorpay_payment_id } : {}),
        },
      });
    });
  }
}

export const paymentService = new PaymentService();
