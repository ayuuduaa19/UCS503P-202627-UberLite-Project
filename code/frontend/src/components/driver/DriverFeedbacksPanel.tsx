import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { Feedback } from '../../types';
import { StarIcon, RefreshIcon } from '../common/Icons';

interface DriverFeedbacksPanelProps {
  onOpenAuth: () => void;
}

export const DriverFeedbacksPanel: React.FC<DriverFeedbacksPanelProps> = ({ onOpenAuth }) => {
  const { isAuthenticated, driver } = useAuth();
  const [feedbacks, setFeedbacks] = useState<Feedback[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchFeedbacks = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.getDriverFeedbacks();
      if (res.data) {
        const list: Feedback[] =
          (res.data as any)?.feedbacks ?? (Array.isArray(res.data) ? res.data : []);
        setFeedbacks(list);
      }
    } catch (err: any) {
      if (err.statusCode === 401) {
        onOpenAuth();
      }
      setErrorMessage(err.message || 'Failed to load feedback');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchFeedbacks();
    } else {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  const safeFeedbacks = Array.isArray(feedbacks) ? feedbacks : [];
  const avgRating =
    safeFeedbacks.length > 0
      ? safeFeedbacks.reduce((sum, f) => sum + f.rating, 0) / safeFeedbacks.length
      : null;

  return (
    <div className="card feedbacks-card">
      <div className="card-header">
        <div>
          <h2>Passenger reviews</h2>
          <p className="text-muted">Verified trip ratings and comments from riders</p>
        </div>
        <button className="btn btn-sm btn-outline" onClick={fetchFeedbacks} disabled={isLoading}>
          <RefreshIcon size={14} />
          <span>Refresh</span>
        </button>
      </div>

      {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

      {/* Rating Overview Banner */}
      <div className="driver-rating-banner">
        <div className="big-rating-number tabular-nums">
          {avgRating !== null ? avgRating.toFixed(1) : driver?.rating?.toFixed(1) ?? '—'}
        </div>
        <div className="rating-stars-row">
          {[1, 2, 3, 4, 5].map((s) => (
            <StarIcon
              key={s}
              size={18}
              filled={s <= Math.round(avgRating ?? driver?.rating ?? 5)}
              color={s <= Math.round(avgRating ?? driver?.rating ?? 5) ? 'var(--semantic-amber)' : 'var(--border-strong)'}
            />
          ))}
        </div>
        <span className="text-xs text-muted tabular-nums">
          Based on {feedbacks.length} verified review{feedbacks.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Feedbacks List */}
      {isLoading ? (
        <div className="empty-pad text-center text-muted">
          Loading reviews…
        </div>
      ) : !isAuthenticated ? (
        <div className="empty-pad text-center">
          <p className="text-muted text-sm">Sign in as a driver to view passenger reviews.</p>
          <button className="btn btn-sm btn-primary mt-3" onClick={onOpenAuth}>
            Sign in
          </button>
        </div>
      ) : safeFeedbacks.length === 0 ? (
        <div className="empty-pad text-center text-muted">
          No passenger reviews recorded yet.
        </div>
      ) : (
        <div className="history-list">
          {safeFeedbacks.map((f) => (
            <div key={f.id} className="history-item">
              <div className="history-item-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <div style={{ display: 'flex', gap: '2px' }}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <StarIcon
                        key={star}
                        size={12}
                        filled={star <= f.rating}
                        color={star <= f.rating ? 'var(--semantic-amber)' : 'var(--border-strong)'}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-medium tabular-nums">{f.rating.toFixed(1)}</span>
                </div>
                <span className="text-xs text-muted tabular-nums">
                  {f.createdAt ? new Date(f.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Recent'}
                </span>
              </div>
              {f.comment && (
                <p className="text-sm text-secondary" style={{ fontStyle: 'normal' }}>
                  "{f.comment}"
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
