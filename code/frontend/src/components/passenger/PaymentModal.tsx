import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import type { Fare, PaymentOrderResponse, Ride } from '../../types';
import { loadRazorpayCheckout } from '../../utils/razorpay';
import { CheckIcon, CloseIcon } from '../common/Icons';

interface PaymentModalProps {
  rideId: string;
  isOpen: boolean;
  onClose: () => void;
  onPaymentSuccess: (rideId: string, fare?: Fare) => void;
  onProceedToFeedback?: (rideId: string) => void;
}

type SandboxMethod = 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET';

const SANDBOX_METHODS: Array<{ id: SandboxMethod; label: string; hint: string }> = [
  { id: 'UPI', label: 'UPI', hint: 'success@razorpay • Instant' },
  { id: 'CARD', label: 'Card', hint: 'Visa Test •••• 1111' },
  { id: 'NETBANKING', label: 'Netbanking', hint: 'Test Bank Redirect' },
  { id: 'WALLET', label: 'Wallet', hint: 'Test Wallet Balance' },
];

export const PaymentModal: React.FC<PaymentModalProps> = ({
  rideId,
  isOpen,
  onClose,
  onPaymentSuccess,
  onProceedToFeedback,
}) => {
  const [ride, setRide] = useState<Ride | null>(null);
  const [isLoadingRide, setIsLoadingRide] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [paidFare, setPaidFare] = useState<Fare | null>(null);
  const [sandboxOrder, setSandboxOrder] = useState<PaymentOrderResponse | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<SandboxMethod>('UPI');

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setIsLoadingRide(true);
    setErrorMessage(null);
    setPaidFare(null);
    setSandboxOrder(null);
    setSelectedMethod('UPI');

    apiClient
      .getRideDetails(rideId)
      .then((res) => {
        if (!active) return;
        const loaded = ((res.data as any)?.ride ?? res.data) as Ride | undefined;
        if (loaded) {
          setRide(loaded);
          if (loaded.fare?.paymentStatus === 'COMPLETED') {
            setPaidFare(loaded.fare);
          }
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setErrorMessage(err.message || 'Unable to load fare summary.');
      })
      .finally(() => {
        if (active) setIsLoadingRide(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, rideId]);

  if (!isOpen) return null;

  const fare = paidFare ?? ride?.fare ?? null;

  const formatMethodLabel = (method?: string | null) => {
    if (!method) return 'Gateway';
    if (method.startsWith('RAZORPAY_')) return method.replace('RAZORPAY_', 'Razorpay ');
    if (method.startsWith('SANDBOX_')) return method.replace('SANDBOX_', 'Test Gateway • ');
    return method;
  };

  const handlePayNow = async () => {
    setIsProcessing(true);
    setErrorMessage(null);

    try {
      const orderRes = await apiClient.createPaymentOrder(rideId);
      const order = orderRes.data;
      if (!order?.orderId || !order?.keyId) {
        throw new Error('Failed to initialize payment order.');
      }

      if (order.mode === 'SANDBOX' || order.keyId === 'rzp_test_sandbox') {
        setSandboxOrder(order);
        setIsProcessing(false);
        return;
      }

      const sdkReady = await loadRazorpayCheckout();
      if (!sdkReady || !window.Razorpay) {
        throw new Error('Unable to load Razorpay Checkout. Check your internet connection or ad blocker.');
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'UberLite',
        description: `Trip fare (${ride?.pickupAddress?.split(',')[0] || 'Pickup'} -> ${ride?.dropoffAddress?.split(',')[0] || 'Dropoff'})`,
        order_id: order.orderId,
        prefill: order.prefill,
        theme: { color: '#15370D' },
        handler: async (response) => {
          try {
            const verifyRes = await apiClient.verifyRazorpayPayment(rideId, response);
            const verifiedFare = verifyRes.data?.fare;
            setPaidFare(verifiedFare ?? ({ ...(order.fare || {}), paymentStatus: 'COMPLETED' } as Fare));
            onPaymentSuccess(rideId, verifiedFare);
          } catch (err: any) {
            setErrorMessage(err.message || 'Payment verification failed. Please contact support.');
          } finally {
            setIsProcessing(false);
          }
        },
        modal: {
          ondismiss: () => {
            setIsProcessing(false);
          },
        },
      });

      rzp.on('payment.failed', (failureRes) => {
        const reason = failureRes?.error?.description || 'Payment failed at Razorpay gateway.';
        apiClient
          .recordPaymentFailure(rideId, {
            razorpay_order_id: failureRes?.error?.metadata?.order_id || order.orderId,
            razorpay_payment_id: failureRes?.error?.metadata?.payment_id,
            reason,
          })
          .catch(() => {});
        setErrorMessage(reason);
        setIsProcessing(false);
      });

      rzp.open();
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not initiate payment.');
      setIsProcessing(false);
    }
  };

  const handleSandboxConfirm = async () => {
    if (!sandboxOrder?.sandboxToken) return;
    setIsProcessing(true);
    setErrorMessage(null);

    try {
      const paymentId = `pay_sandbox_${Date.now().toString(36)}`;
      const verifyRes = await apiClient.verifyRazorpayPayment(rideId, {
        razorpay_order_id: sandboxOrder.orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: sandboxOrder.sandboxToken,
        paymentMethod: selectedMethod,
      });
      const verifiedFare = verifyRes.data?.fare;
      setSandboxOrder(null);
      setPaidFare(
        verifiedFare ??
          ({
            ...(sandboxOrder.fare || {}),
            paymentStatus: 'COMPLETED',
            paymentMethod: `SANDBOX_${selectedMethod}`,
            razorpayPaymentId: paymentId,
          } as Fare)
      );
      onPaymentSuccess(rideId, verifiedFare);
    } catch (err: any) {
      setErrorMessage(err.message || 'Sandbox payment verification failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSandboxFail = async () => {
    if (!sandboxOrder) return;
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      await apiClient.recordPaymentFailure(rideId, {
        razorpay_order_id: sandboxOrder.orderId,
        reason: 'Simulated payment decline in Test Sandbox',
      });
      setSandboxOrder(null);
      setErrorMessage('Payment was declined (Test Failure). You can retry payment anytime.');
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to record payment failure.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-modal-title"
      >
        <div className="modal-header">
          <h3 id="payment-modal-title">
            {paidFare ? 'Payment confirmed' : sandboxOrder ? 'Test Checkout Gateway' : 'Complete trip payment'}
          </h3>
          <button className="btn-close" onClick={onClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </div>

        {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

        {isLoadingRide ? (
          <div className="empty-pad text-center text-muted text-sm">Loading fare summary...</div>
        ) : paidFare ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', padding: '1rem 0', textAlign: 'center' }}>
            <div className="empty-icon" style={{ color: 'var(--accent-text)' }}>
              <CheckIcon size={24} />
            </div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700 }} className="tabular-nums">
              ₹{Math.round(paidFare.totalFare)}
            </div>
            <p className="text-muted text-sm">
              Paid via <strong>{formatMethodLabel(paidFare.paymentMethod)}</strong>
            </p>
            {paidFare.razorpayPaymentId && (
              <div className="text-xs text-muted tabular-nums">
                Transaction ID: {paidFare.razorpayPaymentId}
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', width: '100%', marginTop: '0.75rem' }}>
              {onProceedToFeedback && (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => {
                    onClose();
                    onProceedToFeedback(rideId);
                  }}
                >
                  Rate your trip
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline btn-block"
                onClick={onClose}
              >
                Done
              </button>
            </div>
          </div>
        ) : sandboxOrder && fare ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 0.75rem', borderRadius: '8px', background: 'var(--bg-subtle, #f9fafb)', border: '1px solid var(--border-subtle, #e5e7eb)' }}>
              <div>
                <div className="text-xs text-muted">Order ID</div>
                <div className="text-xs font-medium tabular-nums">{sandboxOrder.orderId}</div>
              </div>
              <span className="badge badge-warning" style={{ fontSize: '11px' }}>Test Mode</span>
            </div>

            <div className="text-xs font-semibold text-muted" style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Choose payment method
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              {SANDBOX_METHODS.map((m) => {
                const isSelected = selectedMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMethod(m.id)}
                    style={{
                      textAlign: 'left',
                      padding: '0.625rem 0.75rem',
                      borderRadius: '8px',
                      border: isSelected ? '2px solid var(--accent-primary, #15370D)' : '1px solid var(--border-subtle, #e5e7eb)',
                      background: isSelected ? 'rgba(21, 55, 13, 0.06)' : 'var(--bg-surface, #ffffff)',
                      cursor: 'pointer',
                    }}
                  >
                    <div className="text-sm font-medium text-primary">{m.label}</div>
                    <div className="text-xs text-muted">{m.hint}</div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={handleSandboxFail}
                disabled={isProcessing}
                style={{ color: 'var(--semantic-red, #dc2626)' }}
              >
                Simulate Fail
              </button>
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={handleSandboxConfirm}
                disabled={isProcessing}
              >
                {isProcessing ? 'Verifying...' : `Confirm & Pay ₹${Math.round(fare.totalFare)}`}
              </button>
            </div>
          </div>
        ) : fare ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {ride && (
              <div className="text-xs text-muted" style={{ display: 'flex', flexDirection: 'column', gap: '4px', padding: '0.75rem', background: 'var(--bg-subtle, #f9fafb)', borderRadius: '8px' }}>
                <div><strong>From:</strong> {ride.pickupAddress}</div>
                <div><strong>To:</strong> {ride.dropoffAddress}</div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.875rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="text-muted">Base fare</span>
                <span className="tabular-nums">₹{fare.baseFare.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="text-muted">Distance fare</span>
                <span className="tabular-nums">₹{fare.distanceFare.toFixed(2)}</span>
              </div>
              {fare.surgeMultiplier > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-muted">Surge multiplier</span>
                  <span className="tabular-nums">{fare.surgeMultiplier.toFixed(1)}×</span>
                </div>
              )}
              <div style={{ borderTop: '1px solid var(--border-subtle, #e5e7eb)', paddingTop: '0.5rem', display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: '1rem' }}>
                <span>Total payable</span>
                <span className="tabular-nums">₹{Math.round(fare.totalFare)}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={onClose}
                disabled={isProcessing}
              >
                Pay later
              </button>
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={handlePayNow}
                disabled={isProcessing}
              >
                {isProcessing ? 'Starting Checkout...' : `Pay ₹${Math.round(fare.totalFare)}`}
              </button>
            </div>
          </div>
        ) : (
          <div className="empty-pad text-center text-muted text-sm">
            Fare details are not available for this ride yet.
          </div>
        )}
      </div>
    </div>
  );
};
