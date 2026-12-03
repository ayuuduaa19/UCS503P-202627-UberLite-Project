import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, authorize } from '../middleware/auth.middleware';
import {
  getPassengerProfile,
  getPassengerRides,
  getPassengerRideHistory,
  streamPassengerRideEvents,
  getActiveRide,
  requestRide,
  getRideDetails,
  getRideTracking,
  matchRideWithDriver,
  assignRideDriver,
  updateRideVehicleType,
  getNearbyDrivers,
  estimateRideFare,
  estimateFare,
  submitRideFeedback,
  getRideFeedback,
  cancelRide,
  createPaymentOrder,
  verifyRazorpayPayment,
  recordPaymentFailure,
} from '../controllers/passenger.controller';

const router = Router();
router.use(authenticate, authorize(Role.PASSENGER));

router.get('/profile', getPassengerProfile);

// Real-time ride status synchronization stream (Task #42)
router.get('/rides/events', streamPassengerRideEvents);
router.get('/rides/:id/events', streamPassengerRideEvents);

// Ride history & active ride endpoints (Task #19 & #40 & #41)
router.get('/rides/history', getPassengerRideHistory);
router.get('/rides/active', getActiveRide);
router.get('/rides', getPassengerRides);
router.post('/rides', requestRide);
router.get('/rides/:id', getRideDetails);
router.patch('/rides/:id/cancel', cancelRide);
router.post('/rides/:id/cancel', cancelRide);
router.get('/rides/:id/track', getRideTracking);

// Feedback and rating endpoints (Task #20)
router.post('/rides/:id/feedback', submitRideFeedback);
router.post('/rides/:id/rate', submitRideFeedback);
router.get('/rides/:id/feedback', getRideFeedback);

// Location-based matching and nearby driver discovery endpoints
router.post('/rides/:id/match', matchRideWithDriver);
router.post('/rides/:id/assign', assignRideDriver);
router.patch('/rides/:id/vehicle-type', updateRideVehicleType);
router.post('/drivers/nearby', getNearbyDrivers);

// Fare estimation endpoints (task #17)
router.get('/rides/:id/fare/estimate', estimateRideFare);
router.post('/fare/estimate', estimateFare);
router.post('/rides/fare/estimate', estimateFare);

// Razorpay payment gateway endpoints
router.post('/rides/:id/payment/order', createPaymentOrder);
router.post('/rides/:id/payment/verify', verifyRazorpayPayment);
router.post('/rides/:id/payment/failure', recordPaymentFailure);

export default router;

