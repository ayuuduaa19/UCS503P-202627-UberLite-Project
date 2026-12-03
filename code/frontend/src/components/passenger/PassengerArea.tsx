import React, { useState, useEffect, useRef } from 'react';
import { RideBookingCard } from './RideBookingCard';
import { ActiveRideCard } from './ActiveRideCard';
import { PassengerRideHistory } from './PassengerRideHistory';
import { FeedbackModal } from './FeedbackModal';
import { PaymentModal } from './PaymentModal';
import { PassengerDashboardStats } from './PassengerDashboardStats';
import { useRouter } from '../../context/RouterContext';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../api/client';
import type { Ride } from '../../types';
import { ActivityIcon } from '../common/Icons';

interface PassengerAreaProps {
  onOpenAuth: () => void;
}

const ACTIVE_STATUSES = new Set<string>(['REQUESTED', 'MATCHED', 'ACCEPTED', 'IN_PROGRESS']);
const POLL_INTERVAL_MS = 5000;

export const PassengerArea: React.FC<PassengerAreaProps> = ({ onOpenAuth }) => {
  const { activeTab, setActiveTab } = useRouter();
  const { isAuthenticated } = useAuth();
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [paymentRideId, setPaymentRideId] = useState<string | null>(null);
  const [feedbackRideId, setFeedbackRideId] = useState<string | null>(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState<number>(0);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchActiveRide = async () => {
    if (!isAuthenticated) return;
    try {
      const activeRes = await apiClient.getPassengerActiveRide().catch(() => null);
      if (activeRes?.data?.ride) {
        setActiveRide(activeRes.data.ride);
        return;
      }
      const res = await apiClient.getPassengerRides();
      const rides: Ride[] = (res.data as any)?.rides ?? (Array.isArray(res.data) ? res.data : []);
      const active = rides.find((r) => {
        if (!ACTIVE_STATUSES.has(r.status)) return false;
        const isStale =
          r.createdAt && Date.now() - new Date(r.createdAt).getTime() > 2 * 60 * 60 * 1000;
        return !isStale;
      });
      setActiveRide(active ?? null);
    } catch {
      // Ignore network error on initial load
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchActiveRide();
    } else {
      setActiveRide(null);
      stopPolling();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const refreshActiveRide = async (rideId: string) => {
    try {
      const res = await apiClient.getRideDetails(rideId);
      const updated = (res.data as any)?.ride ?? res.data;
      if (updated) {
        if (!ACTIVE_STATUSES.has(updated.status)) {
          stopPolling();
          setActiveRide(null);
          if (updated.status === 'COMPLETED') {
            if (updated.fare && updated.fare.paymentStatus !== 'COMPLETED') {
              setPaymentRideId(updated.id);
            } else {
              setFeedbackRideId(updated.id);
            }
          } else if (updated.status === 'CANCELLED') {
            setActiveTab('book');
            setSuccessBanner('Ride was cancelled.');
            setTimeout(() => setSuccessBanner(null), 5000);
          }
        } else {
          setActiveRide(updated as Ride);
        }
      }
    } catch {
      // Network error – keep polling silently
    }
  };

  const stopPolling = () => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const startPolling = (rideId: string) => {
    stopPolling();
    pollRef.current = setInterval(() => refreshActiveRide(rideId), POLL_INTERVAL_MS);
  };

  useEffect(() => {
    if (activeRide && ACTIVE_STATUSES.has(activeRide.status) && isAuthenticated) {
      startPolling(activeRide.id);
    } else {
      stopPolling();
    }
    return stopPolling;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRide?.id, activeRide?.status, isAuthenticated]);

  useEffect(() => stopPolling, []);

  const handleRideCreated = (ride: Ride) => {
    setActiveRide(ride);
    setActiveTab('active');
    const msg =
      ride.status === 'MATCHED'
        ? 'Driver matched. Your ride is confirmed.'
        : 'Ride requested. Please select an available driver from the list.';
    setSuccessBanner(msg);
    setTimeout(() => setSuccessBanner(null), 6000);
  };

  const handleRideUpdated = (updated: Ride) => {
    if (updated.status === 'CANCELLED') {
      stopPolling();
      setActiveRide(null);
      setActiveTab('book');
      setSuccessBanner('Ride was cancelled successfully.');
      setTimeout(() => setSuccessBanner(null), 5000);
      return;
    }
    if (!ACTIVE_STATUSES.has(updated.status)) {
      stopPolling();
      if (updated.status === 'COMPLETED') {
        if (updated.fare && updated.fare.paymentStatus !== 'COMPLETED') {
          setPaymentRideId(updated.id);
        } else {
          setFeedbackRideId(updated.id);
        }
      }
      setActiveRide(null);
      setActiveTab('book');
      return;
    }
    setActiveRide(updated);
  };

  const handleRefreshRide = () => {
    if (activeRide) {
      refreshActiveRide(activeRide.id);
    }
  };

  const handleFeedbackSuccess = () => {
    setFeedbackRideId(null);
    setActiveRide(null);
    setSuccessBanner('Thank you for rating your trip. Feedback recorded.');
    setTimeout(() => setSuccessBanner(null), 5000);
  };

  const handlePaymentSuccess = () => {
    setHistoryRefreshKey((prev) => prev + 1);
    setSuccessBanner('Payment verified via Razorpay!');
    setTimeout(() => setSuccessBanner(null), 5000);
  };

  return (
    <div className="passenger-area-container">
      {/* Dashboard Stats Banner */}
      <PassengerDashboardStats />

      {successBanner && (
        <div className="alert alert-success" style={{ marginBottom: '1rem' }}>
          {successBanner}
        </div>
      )}

      {/* Dynamic Tab Switch View */}
      {(activeTab === 'book' || !['active', 'history', 'fare'].includes(activeTab)) && (
        <div className="passenger-grid">
          <RideBookingCard onRideCreated={handleRideCreated} onOpenAuth={onOpenAuth} />
          {activeRide && (
            <ActiveRideCard
              ride={activeRide}
              onRefresh={handleRefreshRide}
              onRideUpdated={handleRideUpdated}
              onOpenFeedback={(id) => setFeedbackRideId(id)}
            />
          )}
        </div>
      )}

      {activeTab === 'active' && (
        <div className="passenger-single-view">
          {!isAuthenticated ? (
            <div className="card text-center empty-pad">
              <h3>Sign in required</h3>
              <p className="text-muted text-sm mt-3">Please sign in to view and track your active ride.</p>
              <button className="btn btn-primary mt-3" onClick={onOpenAuth}>
                Sign in
              </button>
            </div>
          ) : activeRide ? (
            <ActiveRideCard
              ride={activeRide}
              onRefresh={handleRefreshRide}
              onRideUpdated={handleRideUpdated}
              onOpenFeedback={(id) => setFeedbackRideId(id)}
            />
          ) : (
            <div className="card text-center empty-pad">
              <div className="empty-icon">
                <ActivityIcon size={20} />
              </div>
              <h3>No active ride</h3>
              <p className="text-muted text-sm">You do not have any in-progress trips right now.</p>
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <PassengerRideHistory
          onOpenFeedback={(id) => setFeedbackRideId(id)}
          onOpenPayment={(id) => setPaymentRideId(id)}
          onOpenAuth={onOpenAuth}
          refreshKey={historyRefreshKey}
        />
      )}

      {activeTab === 'fare' && (
        <div className="card fare-info-card">
          <div className="card-header">
            <div>
              <h2>Transparent fare rates</h2>
              <p className="text-muted">Standard calculation based on vehicle tier and transit distance</p>
            </div>
          </div>
          <div className="vehicle-cards-grid" style={{ marginTop: '0.5rem' }}>
            <div className="vehicle-card" style={{ cursor: 'default' }}>
              <div className="vehicle-name">Standard</div>
              <div className="text-xs text-muted tabular-nums">Base: ₹30</div>
              <div className="text-xs text-muted tabular-nums">Rate: ₹12 / km</div>
            </div>
            <div className="vehicle-card" style={{ cursor: 'default' }}>
              <div className="vehicle-name">Premium</div>
              <div className="text-xs text-muted tabular-nums">Base: ₹60</div>
              <div className="text-xs text-muted tabular-nums">Rate: ₹20 / km</div>
            </div>
            <div className="vehicle-card" style={{ cursor: 'default' }}>
              <div className="vehicle-name">Uber XL</div>
              <div className="text-xs text-muted tabular-nums">Base: ₹50</div>
              <div className="text-xs text-muted tabular-nums">Rate: ₹16 / km</div>
            </div>
          </div>
        </div>
      )}

      {/* Post-Ride Razorpay Payment Modal */}
      {paymentRideId && (
        <PaymentModal
          rideId={paymentRideId}
          isOpen={true}
          onClose={() => setPaymentRideId(null)}
          onPaymentSuccess={handlePaymentSuccess}
          onProceedToFeedback={(id) => setFeedbackRideId(id)}
        />
      )}

      {/* Post-Ride Feedback Modal */}
      {feedbackRideId && (
        <FeedbackModal
          rideId={feedbackRideId}
          isOpen={true}
          onClose={() => setFeedbackRideId(null)}
          onSuccess={handleFeedbackSuccess}
        />
      )}
    </div>
  );
};
