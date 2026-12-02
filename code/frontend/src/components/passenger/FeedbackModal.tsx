import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import type { Ride } from '../../types';
import { StarIcon, CheckIcon, CloseIcon } from '../common/Icons';

interface FeedbackModalProps {
  rideId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Terrible',
  2: 'Poor',
  3: 'Average',
  4: 'Very good',
  5: 'Excellent',
};

const MAX_COMMENT_LEN = 300;

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  rideId,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [, setRide] = useState<Ride | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    apiClient
      .getRideDetails(rideId)
      .then((res) => {
        if (res.data) setRide(res.data);
      })
      .catch(() => {});
  }, [isOpen, rideId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await apiClient.submitRideFeedback(rideId, rating, comment.trim() || undefined);
      setIsSubmitted(true);
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to submit feedback. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const displayRating = hoverRating || rating;

  if (isSubmitted) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal-card feedback-success-card text-center" onClick={(e) => e.stopPropagation()}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', padding: '1.5rem 0' }}>
            <div className="empty-icon" style={{ color: 'var(--accent-text)' }}>
              <CheckIcon size={24} />
            </div>
            <h3>Feedback submitted</h3>
            <p className="text-muted text-sm">Thank you for rating your trip experience.</p>
            <div className="feedback-submitted-stars" style={{ display: 'flex', gap: '4px' }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <StarIcon
                  key={s}
                  size={18}
                  filled={s <= rating}
                  color={s <= rating ? 'var(--semantic-amber)' : 'var(--text-muted)'}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-modal-title"
      >
        <div className="modal-header">
          <h3 id="feedback-modal-title">Rate your trip</h3>
          <button className="btn-close" onClick={onClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </div>

        {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0' }}>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  type="button"
                  key={star}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  onClick={() => setRating(star)}
                  style={{ background: 'none', border: 'none', padding: '4px' }}
                >
                  <StarIcon
                    size={28}
                    filled={star <= displayRating}
                    color={star <= displayRating ? 'var(--semantic-amber)' : 'var(--border-strong)'}
                  />
                </button>
              ))}
            </div>
            <span className="text-sm font-medium text-secondary">
              {RATING_LABELS[displayRating]}
            </span>
          </div>

          <div className="form-group">
            <label>Additional comments (optional)</label>
            <textarea
              className="form-control"
              rows={3}
              placeholder="Driver service, navigation, vehicle condition…"
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, MAX_COMMENT_LEN))}
            />
            <span className="text-xs text-muted tabular-nums" style={{ textAlign: 'right', display: 'block', marginTop: '2px' }}>
              {comment.length}/{MAX_COMMENT_LEN}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Submitting…' : 'Submit rating'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
