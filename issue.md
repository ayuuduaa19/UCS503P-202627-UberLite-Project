# UberLite — Core Application Logic Issues & Audit

This document tracks fundamental logic issues, concurrency vulnerabilities, and state-machine inconsistencies identified across the UberLite backend and frontend, organized in **decreasing severity**.

---

## 1. Critical Severity (Data Integrity, Concurrency & State Machine Breaches)

### 1.1 Unchecked Driver Availability Override During Active Rides
* **Files:** [`code/backend/src/services/driver.service.ts`](code/backend/src/services/driver.service.ts#L47-L75)
* **Endpoint:** `PUT /api/driver/availability`
* **Logic Flaw:** `updateAvailability` updates `isAvailable` without verifying whether the driver currently has an active ride in progress (`ACCEPTED` or `IN_PROGRESS`).
* **Impact:** A driver currently in transit with Passenger A can toggle their status to "available" (or their client may send an automated status ping). The matching algorithm (`findAvailableDrivers`) immediately queries `isAvailable: true` and assigns Passenger B to the same driver, creating conflicting simultaneous rides.
* **Recommended Fix:** Query `getActiveRideForDriver(userId)` in `updateAvailability`. If the driver currently has an active ride (`ACCEPTED` or `IN_PROGRESS`), reject the request with HTTP `409 Conflict`.

---

### 1.2 Missing Real-Time Event on Ride Completion
* **Files:** [`code/backend/src/services/fare.service.ts`](code/backend/src/services/fare.service.ts#L220-L295), [`code/backend/src/controllers/driver.controller.ts`](code/backend/src/controllers/driver.controller.ts#L389-L409)
* **Endpoint:** `PATCH /api/driver/rides/:id/complete`
* **Logic Flaw:** When a driver completes a ride, `driver.controller.ts` calls `fareService.completeFare()`. While `ride.service.ts` includes an event emission for completion, `fareService.completeFare()` **never invokes `realtimeService.emitRideUpdate()`**.
* **Impact:** Passengers subscribed to the real-time SSE stream (`/api/passenger/rides/events`) are never notified that the ride finished. Their UI remains stuck on "In transit" until a polling cycle triggers (4–5 seconds) or they manually refresh.
* **Recommended Fix:** Add `realtimeService.emitRideUpdate(completedRide, RideStatus.COMPLETED);` inside `fareService.completeFare()`.

---

### 1.3 Optimistic Error Masking & State Desynchronization on Driver Actions
* **Files:**
  - [`code/frontend/src/components/driver/IncomingDispatchCard.tsx`](code/frontend/src/components/driver/IncomingDispatchCard.tsx#L57-L66)
  - [`code/frontend/src/components/driver/ActiveTripCard.tsx`](code/frontend/src/components/driver/ActiveTripCard.tsx#L151-L160)
* **Logic Flaw:**
  - In `handleAccept`: If the network request fails with an unhandled error (e.g. HTTP 500, gateway timeout, socket reset), the `catch` block invokes `onAccepted({ ...ride, status: 'ACCEPTED' })`.
  - In `handleCompleteTrip`: If `completeRide` network call fails, the `catch` block invokes `onTripUpdated({ ...ride, status: 'COMPLETED' })` and notifies "Trip completed. Final fare recorded."
* **Impact:** The client fakes state progression when the backend database transaction never succeeded. When the driver attempts the subsequent action (such as starting a trip that the server still records as `MATCHED`), the backend rejects it with HTTP `400 Bad Request`, causing an unrecoverable corrupted client state.
* **Recommended Fix:** Only transition local UI state when receiving a verified 2xx response from the API. Display the error to the user on failure without mutating the active state.

---

## 2. High Severity (Business Logic Disconnects & Pricing/Matching Flaws)

### 2.1 Selected Vehicle Tier Dropped & Ignored by Backend (RESOLVED)
* **Status:** Resolved
* **Files:**
  - [`code/backend/prisma/schema.prisma`](code/backend/prisma/schema.prisma#L89-L90)
  - [`code/backend/src/validators/ride.validator.ts`](code/backend/src/validators/ride.validator.ts#L1-L38)
  - [`code/backend/src/services/ride.service.ts`](code/backend/src/services/ride.service.ts#L175-L177)
  - [`code/backend/src/services/matching.service.ts`](code/backend/src/services/matching.service.ts#L378-L405)
  - [`code/backend/src/services/fare.service.ts`](code/backend/src/services/fare.service.ts#L216)
  - [`code/frontend/src/types/index.ts`](code/frontend/src/types/index.ts#L85-L87)
  - [`code/frontend/src/components/passenger/RideBookingCard.tsx`](code/frontend/src/components/passenger/RideBookingCard.tsx#L226)
  - [`code/frontend/src/components/passenger/ActiveRideCard.tsx`](code/frontend/src/components/passenger/ActiveRideCard.tsx#L193-L196)
* **Resolution:**
  - Added `vehicleType VehicleType @default(STANDARD)` to `Ride` in Prisma schema and database.
  - Added `vehicleType` to `createRideSchema` validator and persisted it in `rideService.createRide`.
  - Updated `matchingService.matchDriverForRide` to prioritize candidate drivers matching the ride's `vehicleType` before falling back.
  - Updated `fareService.completeFare` to calculate fare according to the customer's booked `ride.vehicleType`.
  - Updated frontend `RideBookingCard` and `ActiveRideCard` to forward `vehicleType` to `apiClient.matchRide`.

---

### 2.2 Unawaited Fire-and-Forget Driver Match on Ride Creation
* **Files:** [`code/frontend/src/components/passenger/RideBookingCard.tsx`](code/frontend/src/components/passenger/RideBookingCard.tsx#L223-L228)
* **Logic Flaw:**
  ```ts
  const rideData = (res.data as any)?.ride ?? res.data;
  if (rideData) {
    // Kick off driver matching immediately upon booking
    apiClient.matchRide(rideData.id, { maxRadiusKm: 100 }).catch(() => {});
    onRideCreated(rideData);
  }
  ```
  `matchRide` is called as an unawaited fire-and-forget promise, discarding the returned match result (matched driver details and updated `MATCHED` ride).
* **Impact:** `onRideCreated` receives `rideData` which still has `status: 'REQUESTED'`. The passenger UI immediately switches into a "Searching for drivers" loading state and must wait for an asynchronous polling cycle (up to 5 seconds) to discover the driver assignment.
* **Recommended Fix:** Await `apiClient.matchRide()` and supply the resulting matched ride to `onRideCreated()`, or execute driver matching atomically in `POST /api/passenger/rides`.

---

### 2.3 Abandoned Rides on Driver Rejection or Acceptance Timeout
* **Files:** [`code/backend/src/services/ride.service.ts`](code/backend/src/services/ride.service.ts#L884-L942)
* **Endpoint:** `PATCH /api/driver/rides/:id/reject`
* **Logic Flaw:** When a driver rejects an assigned dispatch (or when the 30-second timer elapses in `IncomingDispatchCard`), `rideService.rejectRide` resets the ride status to `REQUESTED` and sets `driverId` to `null`.
* **Impact:** The backend does **not** trigger re-matching to the next nearest candidate driver. The ride remains indefinitely stalled in `REQUESTED` status unless the passenger manually triggers matching.
* **Recommended Fix:** When a ride is rejected, automatically invoke `matchingService.matchDriverForRide(rideId)` in the background with an exclusion for the driver who rejected the ride.

---

## 3. Medium Severity (Simulation, Telemetry & Calculation Nuances)

### 3.1 Hardcoded 20 km Fallback in Trip Completion
* **Files:** [`code/frontend/src/components/driver/ActiveTripCard.tsx`](code/frontend/src/components/driver/ActiveTripCard.tsx#L136-L140)
* **Logic Flaw:**
  ```ts
  const res = await apiClient.completeRide(
    ride.id,
    ride.distanceKm ?? 20,
    ride.durationMin ?? durationFromTimer,
  );
  ```
* **Impact:** If `ride.distanceKm` is not present in local state, it falls back to **20 km**, arbitrarily overcharging passengers on short rides.
* **Recommended Fix:** Compute the geodesic/road distance between pickup and dropoff if `ride.distanceKm` is null, or omit the parameter so the backend derives the authoritative distance from stored coordinates.

---

### 3.2 Teleportation & Straight-Line Off-Road Driver Simulation (RESOLVED)
* **Status:** Resolved
* **Files:**
  - [`code/frontend/src/utils/routing.ts`](code/frontend/src/utils/routing.ts#L215-L287)
  - [`code/frontend/src/components/driver/ActiveTripCard.tsx`](code/frontend/src/components/driver/ActiveTripCard.tsx#L32-L130)
  - [`code/frontend/src/__tests__/routing.test.ts`](code/frontend/src/__tests__/routing.test.ts#L178-L208)
* **Resolution:**
  - Implemented `sampleRoutePosition(routeCoordinates, fraction, fallbackOrigin, fallbackDest)` to traverse along the cumulative distance of actual road network segments (`routeCoordinates`), computing both exact coordinates and forward directional heading.
  - Initialized driver location in `ActiveTripCard` to the driver's actual registered coordinates (`ride.driver.currentLng`, `ride.driver.currentLat`) rather than immediately teleporting to pickup.
  - Fetches the dispatch navigation route (Driver Location ➔ Pickup) while in `ACCEPTED` status, and switches to the trip route (Pickup ➔ Dropoff) when the driver starts the trip.
  - Updated in-transit simulation and demo nudge controls to sample positions along `routeCoordinates` so the vehicle strictly adheres to street geometries.

---

### 3.3 `advanceRideStatus` Bypasses Fare Generation
* **Files:** [`code/backend/src/services/ride.service.ts`](code/backend/src/services/ride.service.ts#L1021-L1109)
* **Logic Flaw:** The internal helper `advanceRideStatus` advances `IN_PROGRESS → COMPLETED`, but does not create a corresponding record in the `fares` table (unlike `fareService.completeFare`).
* **Impact:** If a ride is completed through this pathway, `ride.fare` remains `null`. The passenger and driver history views display no fare, and `EvaluationService` reports a missing fare.
* **Recommended Fix:** Incorporate `fareService.calculateFareBreakdown` and `tx.fare.create` into `advanceRideStatus` upon `COMPLETED` transitions.

---

## 4. Low Severity (API Efficiency & Redundant Polling)

### 4.1 Duplicate Redundant Polling on Active Rides
* **Files:**
  - [`code/frontend/src/components/passenger/PassengerArea.tsx`](code/frontend/src/components/passenger/PassengerArea.tsx#L89)
  - [`code/frontend/src/components/passenger/ActiveRideCard.tsx`](code/frontend/src/components/passenger/ActiveRideCard.tsx#L120)
* **Logic Flaw:** `PassengerArea` polls `GET /api/passenger/rides/:id` every 5 seconds, while `ActiveRideCard` simultaneously polls `GET /api/passenger/rides/:id/track` every 4 seconds.
* **Impact:** Creates redundant HTTP traffic with overlapping payload data every 4–5 seconds per active client.
* **Recommended Fix:** Unify status and tracking queries into a single periodic request or leverage the existing SSE connection.
